import { beforeEach, expect, it, vi } from 'vitest';
import { addDoc } from 'firebase/firestore';
import { bindAdminInvite } from '../../src/admin.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name,
    getDocs: async () => ['first', 'second'].map(id => ({ id, data: () => ({ isApproved: true, displayName: id }) })),
    addDoc: vi.fn(),
    serverTimestamp: () => 'now',
}));

const header = 'date,course,holes,adjustedGross,courseRating,slopeRating,isCounting';
const plain = '2026-01-18,East Links,18,83,72,113,false';
let button, input, select, message;

function expectedCsvDay(day) {
    const morning = new Date(day + 'T09:00:00Z');
    return morning.getTimezoneOffset() > 9 * 60 ? new Date(day + 'T12:00:00Z') : morning;
}

beforeEach(async () => {
    addDoc.mockReset();
    window.currentUserIsAdmin = true;
    document.body.innerHTML = '<select id="import-player-select"></select><input id="csv-file-input" type="file"><button id="btn-import-csv"></button><p id="import-msg"></p>';
    button = document.querySelector('button');
    input = document.querySelector('input');
    select = document.querySelector('select');
    message = document.querySelector('p');
    bindAdminInvite();
    await vi.waitFor(() => expect(select.value).toBe('first'));
});

function chooseFile(text) {
    Object.defineProperty(input, 'files', { configurable: true, value: [{ text }] });
}

async function importCsv(...rows) {
    chooseFile(async () => [header, ...rows, ''].join('\r\n'));
    button.click();
    await vi.waitFor(() => expect(message.textContent).toContain('Import complete'));
}

it.each([
    ['"East, Links"', 'East, Links'],
    ['"East ""Old"", Links"', 'East "Old", Links'],
    ['"East\r\nLinks"', 'East\r\nLinks'],
])('preserves every field when importing %s', async (field, course) => {
    await importCsv(`2026-01-18,${field},18,83,72,113,false`);
    expect(addDoc).toHaveBeenCalledTimes(1);
    expect(addDoc).toHaveBeenCalledWith('whs_rounds', expect.objectContaining({
        uid: 'first', course, holes: 18, adjustedGross: 83, rating: 72, slope: 113,
        notCounting: true, date: expectedCsvDay('2026-01-18'), importedAt: 'now',
    }));
});

it('skips impossible or ambiguous days and keeps the next leap-day round intact', async () => {
    await importCsv(...['2023-02-29', '2100-02-29', '2024-02-30', '03/04/2024', '2024-02-29']
        .map(day => `${day},"São João, 東京",18,83,72,113,true`));
    expect(message.textContent).toContain('1 rounds added, 4 rows skipped');
    expect(addDoc).toHaveBeenCalledTimes(1);
    expect(addDoc.mock.calls[0][1]).toMatchObject({
        date: expectedCsvDay('2024-02-29'), course: 'São João, 東京', importedAt: 'now',
    });
});

it('preserves the instant when an import supplies a time and offset', async () => {
    await importCsv(plain.replace('2026-01-18', '2026-01-01T00:30:00+11:00'));
    expect(addDoc.mock.calls[0][1].date.toISOString()).toBe('2025-12-31T13:30:00.000Z');
});

it.each([
    ['2024-4-3', expectedCsvDay('2024-04-03')],
    ['2024/04/03', expectedCsvDay('2024-04-03')],
    ['2024-04-03 10:00', new Date(2024, 3, 3, 10)],
    ['2024-04-03 9:00', new Date(2024, 3, 3, 9)],
    ['2024-04-03  10:15', new Date(2024, 3, 3, 10, 15)],
    ['2024/4/3   9:05:30+11:00', new Date('2024-04-02T22:05:30Z')],
])('imports the year-first date %s without guessing the month', async (value, expected) => {
    await importCsv(plain.replace('2026-01-18', value));
    expect(addDoc).toHaveBeenCalledTimes(1);
    expect(addDoc.mock.calls[0][1].date).toEqual(expected);
});

it('skips AM/PM, UTC and spaced offsets without writing any rounds', async () => {
    const times = ['9:00 AM', '10:00 PM', '10:00 UTC', '10:00 +11:00', '9:00 -0500'];
    await importCsv(...times.map(time => plain.replace('2026-01-18', `2024-04-03 ${time}`)));
    expect(message.textContent).toContain('0 rounds added, 5 rows skipped');
    expect(addDoc).not.toHaveBeenCalled();
});

it('rejects invalid calendar days, mixed separators and invalid times in year-first rows', async () => {
    const invalid = ['2023/02/29', '2024-4-31', '2024/04-03', '2024-02-30 10:00', '2024-04-03 10:60'];
    await importCsv(...invalid.map(value => plain.replace('2026-01-18', value)));
    expect(message.textContent).toContain('0 rounds added, 5 rows skipped');
    expect(addDoc).not.toHaveBeenCalled();
});

it('counts each malformed or mismatched row once and continues with the next round', async () => {
    await importCsv(plain + ',extra', plain.slice(0, -6),
        plain.replace('East Links', 'East" Links'), plain.replace('East Links', '"East"x'),
        plain.replace('East Links', '"East Links'), plain);
    expect(message.textContent).toContain('1 rounds added, 5 rows skipped');
    expect(addDoc).toHaveBeenCalledTimes(1);
});

it('claims the selected file and golfer until writes finish, then allows another import', async () => {
    const read = Promise.withResolvers();
    const write = Promise.withResolvers();
    const firstFile = vi.fn(() => read.promise);
    const secondFile = vi.fn(async () => [header, plain.replace('East', 'West')].join('\n'));
    addDoc.mockReturnValueOnce(write.promise);
    chooseFile(firstFile);
    button.click();
    button.click();
    select.value = 'second';
    chooseFile(secondFile);
    read.resolve([header, plain].join('\n'));
    await vi.waitFor(() => expect(addDoc).toHaveBeenCalled());
    button.click();
    write.resolve();
    await vi.waitFor(() => expect(message.textContent).toContain('Import complete'));
    expect(firstFile).toHaveBeenCalledTimes(1);
    expect(secondFile).not.toHaveBeenCalled();
    expect(addDoc.mock.calls.map(([, doc]) => doc.uid)).toEqual(['first']);
    message.textContent = '';
    button.click();
    await vi.waitFor(() => expect(message.textContent).toContain('Import complete'));
    expect(addDoc.mock.calls[1][1]).toMatchObject({ uid: 'second', course: 'West Links' });
});

it('reports a file read failure and accepts a replacement', async () => {
    chooseFile(async () => { throw new Error('File unavailable'); });
    button.click();
    await vi.waitFor(() => expect(message.textContent).toMatch(/could not read/i));
    expect(addDoc).not.toHaveBeenCalled();
    await importCsv(plain);
    expect(addDoc).toHaveBeenCalledTimes(1);
});
