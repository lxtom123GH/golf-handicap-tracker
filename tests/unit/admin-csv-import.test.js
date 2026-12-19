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
        notCounting: true, date: new Date('2026-01-18'), importedAt: 'now',
    }));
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

async function submit(text, size = 512) {
    const file = { size, text: vi.fn(async () => text) };
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    button.click();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    return file;
}

it.each([
    ['  \n', /empty/i],
    [header, /no (rounds|data rows)/i],
    ['date,course\n2026-01-18,East', /header.*template/i],
    [header + ',course\n' + plain + ',West', /header.*template/i],
])('explains unusable CSV input %j before writing', async (text, reason) => {
    await submit(text);
    expect(message.textContent).toMatch(reason);
    expect(message.textContent).not.toMatch(/import complete/i);
    expect(addDoc).not.toHaveBeenCalled();
});

it('asks for a smaller file before reading a huge CSV into memory', async () => {
    const file = await submit(header + '\n' + plain, 1024 ** 3);
    expect(file.text).not.toHaveBeenCalled();
    expect(addDoc).not.toHaveBeenCalled();
    expect(message.textContent).toMatch(/split.*MiB/i);
});

it('skips unusable scores and dates without losing the following round', async () => {
    await submit([header, plain.replace('83', '83x'), plain.replace('72', 'Infinity'),
        plain.replace('113', '0'), plain.replace(',18,', ',nine,'),
        plain.replace('2026-01-18', '2026-02-30'), plain.replace('2026-01-18', 'unknown'), plain].join('\n'));
    expect(addDoc).toHaveBeenCalledTimes(1);
    expect(message.textContent).toContain('1 rounds added, 6 rows skipped');
});

it('still accepts Stableford columns without adjustedGross or holes', async () => {
    await submit('date,course,courseRating,slopeRating,stablefordPoints,dailyHandicap\n2026-01-18,East,72,113,35,10');
    expect(addDoc).toHaveBeenCalledWith('whs_rounds', expect.objectContaining({ adjustedGross: 83, holes: 18 }));
});

it('reports a partial save and stops at the first unconfirmed record', async () => {
    addDoc.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'));
    await submit([header, 'broken', plain, plain, plain].join('\n'));
    expect(addDoc).toHaveBeenCalledTimes(2);
    expect(message.textContent).toMatch(/stopped.*record 3.*1 rounds added.*1 rows skipped/i);
    expect(message.textContent).toMatch(/check.*before retrying/i);
    expect(message.textContent).not.toMatch(/import complete/i);
});
