import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { bindAdminInvite } from '../../src/admin.js';

const { saved, writeRound } = vi.hoisted(() => ({ saved: new Map(), writeRound: vi.fn() }));
let nextId = 0;

vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name,
    getDocs: async () => ['first', 'second'].map(id => ({ id, data: () => ({ isApproved: true, displayName: id }) })),
    addDoc: (collection, data) => writeRound(collection + '/' + nextId++, data),
    doc: (_db, collection, id) => collection + '/' + id,
    async runTransaction(_db, fn) {
        // Retry if a competing create won between read and commit.
        for (;;) {
            let pending;
            const result = await fn({
                get: async ref => {
                    const exists = saved.has(ref);
                    return { exists: () => exists };
                },
                set: (ref, data) => { pending = [ref, data]; },
            });
            if (pending && saved.has(pending[0])) continue;
            if (pending) await writeRound(...pending);
            return result;
        }
    },
    serverTimestamp: () => 'now',
}));

const header = 'date,course,holes,adjustedGross,courseRating,slopeRating,isCounting';
const plain = '2026-01-18,East Links,18,83,72,113,false';
let button, input, select, message;

beforeEach(async () => {
    vi.stubGlobal('crypto', webcrypto);
    saved.clear();
    writeRound.mockReset().mockImplementation((ref, data) => saved.set(ref, data));
    await mount();
});
afterEach(() => vi.unstubAllGlobals());

async function mount() {
    window.currentUserIsAdmin = true;
    document.body.innerHTML = '<select id="import-player-select"></select><input id="csv-file-input" type="file"><button id="btn-import-csv"></button><p id="import-msg"></p>';
    button = document.querySelector('button');
    input = document.querySelector('input');
    select = document.querySelector('select');
    message = document.querySelector('p');
    bindAdminInvite();
    await vi.waitFor(() => expect(select.value).toBe('first'));
}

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
    expect(writeRound).toHaveBeenCalledTimes(1);
    expect(writeRound).toHaveBeenCalledWith(expect.stringMatching(/^whs_rounds\//), expect.objectContaining({
        uid: 'first', course, holes: 18, adjustedGross: 83, rating: 72, slope: 113,
        notCounting: true, date: new Date('2026-01-18'), importedAt: 'now',
    }));
});

it('counts each malformed or mismatched row once and continues with the next round', async () => {
    await importCsv(plain + ',extra', plain.slice(0, -6),
        plain.replace('East Links', 'East" Links'), plain.replace('East Links', '"East"x'),
        plain.replace('East Links', '"East Links'), plain);
    expect(message.textContent).toContain('1 rounds added, 5 rows skipped');
    expect(writeRound).toHaveBeenCalledTimes(1);
});

it('claims the selected file and golfer until writes finish, then allows another import', async () => {
    const read = Promise.withResolvers();
    const write = Promise.withResolvers();
    const firstFile = vi.fn(() => read.promise);
    const secondFile = vi.fn(async () => [header, plain.replace('East', 'West')].join('\n'));
    writeRound.mockReturnValueOnce(write.promise);
    chooseFile(firstFile);
    button.click();
    button.click();
    select.value = 'second';
    chooseFile(secondFile);
    read.resolve([header, plain].join('\n'));
    await vi.waitFor(() => expect(writeRound).toHaveBeenCalled());
    button.click();
    write.resolve();
    await vi.waitFor(() => expect(message.textContent).toContain('Import complete'));
    expect(firstFile).toHaveBeenCalledTimes(1);
    expect(secondFile).not.toHaveBeenCalled();
    expect(writeRound.mock.calls.map(([, doc]) => doc.uid)).toEqual(['first']);
    message.textContent = '';
    button.click();
    await vi.waitFor(() => expect(message.textContent).toContain('Import complete'));
    expect(writeRound.mock.calls[1][1]).toMatchObject({ uid: 'second', course: 'West Links' });
});

it('reports a file read failure and accepts a replacement', async () => {
    chooseFile(async () => { throw new Error('File unavailable'); });
    button.click();
    await vi.waitFor(() => expect(message.textContent).toMatch(/could not read/i));
    expect(writeRound).not.toHaveBeenCalled();
    await importCsv(plain);
    expect(writeRound).toHaveBeenCalledTimes(1);
});

it('replays normalized rows across files without overwriting edits or collapsing distinct rounds', async () => {
    const west = plain.replace('East', 'West');
    await importCsv(plain, west, plain);
    const original = [...saved.values()][0];
    original.notCounting = false;
    await importCsv(west, plain.replace(',83,', ',83.0,'), plain);
    expect(saved.size).toBe(3);
    expect([...saved.values()][0]).toBe(original);
    expect(message.textContent).toContain('0 rounds added, 3 already imported');
    select.value = 'second';
    await importCsv(plain);
    expect(saved.size).toBe(4);
});

it('resumes after an interrupted write and reports the retry separately from invalid data', async () => {
    const rows = [plain, plain.replace('83', '84'), plain.replace('83', '85')];
    writeRound.mockImplementationOnce((ref, data) => saved.set(ref, data))
        .mockRejectedValueOnce(new Error('interrupted'));
    await importCsv(...rows);
    const summary = message.textContent;
    await importCsv(...rows);
    expect([...saved.values()].map(r => r.adjustedGross).sort()).toEqual([83, 84, 85]);
    expect(summary).toMatch(/1 failed.*retry/i);
    expect(message.textContent).toContain('1 rounds added, 2 already imported');
});

it('imports once across overlapping dashboards, including a lost acknowledgement', async () => {
    const read = Promise.withResolvers();
    chooseFile(() => read.promise);
    const first = { button, message };
    first.button.click();
    await mount();
    chooseFile(() => read.promise);
    writeRound.mockImplementationOnce((ref, data) => {
        saved.set(ref, data);
        throw new Error('lost acknowledgement');
    });
    button.click();
    read.resolve([header, plain].join('\n'));
    await vi.waitFor(() => expect([first.message, message].every(m => m.textContent.includes('Import complete'))).toBe(true));
    expect(saved.size).toBe(1);
    await importCsv(plain);
    expect(writeRound).toHaveBeenCalledTimes(1);
});

it('keeps invalid dates and non-finite scores out of the retry count', async () => {
    await importCsv(plain.replace('2026-01-18', 'bad-date'), plain.replace('83', 'Infinity'), plain);
    expect(message.textContent).toContain('1 rounds added, 2 rows skipped');
    expect(saved.size).toBe(1);
});
