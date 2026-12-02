import { beforeEach, expect, it, vi } from 'vitest';
import { addDoc } from 'firebase/firestore';
import { bindAdminInvite } from '../../src/admin.js';
import { normalizeRoundDoc } from '../../src/state.js';
import { countCountingHoles } from '../../src/round-validity.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', async importOriginal => ({
    ...await importOriginal(),
    collection: (_db, name) => name,
    getDocs: async () => [{ id: 'golfer', data: () => ({ isApproved: true, displayName: 'Golfer' }) }],
    addDoc: vi.fn().mockResolvedValue({ id: 'round' }),
}));

beforeEach(async () => {
    addDoc.mockClear();
    window.currentUserIsAdmin = true;
    document.body.innerHTML = '<select id="import-player-select"></select><input type="file" id="csv-file-input"><button id="btn-import-csv"></button><p id="import-msg"></p>';
    bindAdminInvite();
    await vi.waitFor(() => expect(document.querySelector('select').value).toBe('golfer'));
});

async function importRow(fields) {
    const row = { date: '2026-01-18', course: 'Test Links', courseRating: 36, slopeRating: 113, ...fields };
    const csv = [Object.keys(row).join(','), Object.values(row).join(',')].join('\n');
    Object.defineProperty(document.querySelector('input'), 'files', { value: [{ text: async () => csv }] });
    document.querySelector('button').click();
    await vi.waitFor(() => expect(document.querySelector('#import-msg').textContent).toContain('Import complete'));
}

it('counts an imported nine as nine holes at the handicap calculation boundary', async () => {
    await importRow({ holes: 9, adjustedGross: 42 });
    const [[collection, round]] = addDoc.mock.calls;
    expect(collection).toBe('whs_rounds');
    expect(countCountingHoles([normalizeRoundDoc(round)])).toBe(9);
});

it.each([[9, 35, 18, 7, 42], [18, 71, 36, 7, 78]])(
    'converts Stableford points over %i holes with the supplied par', async (holes, par, stablefordPoints, dailyHandicap, expected) => {
        await importRow({ holes, par, stablefordPoints, dailyHandicap });
        expect(addDoc.mock.calls[0][1].adjustedGross).toBe(expected);
    });

it('skips a Stableford nine without a par instead of guessing its gross', async () => {
    await importRow({ holes: 9, stablefordPoints: 18, dailyHandicap: 4 });
    expect(addDoc).not.toHaveBeenCalled();
});

it('keeps the existing eighteen-hole default for files without a hole count', async () => {
    await importRow({ stablefordPoints: 36, dailyHandicap: 7 });
    const round = normalizeRoundDoc(addDoc.mock.calls[0][1]);
    expect(round.adjustedGross).toBe(79);
    expect(countCountingHoles([round])).toBe(18);
});

it.each(['7', '9oops'])('skips an unsupported hole count of %s', async holes => {
    await importRow({ holes, adjustedGross: 42 });
    expect(addDoc).not.toHaveBeenCalled();
});
