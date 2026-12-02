import { beforeEach, expect, it, vi } from 'vitest';
import { addDoc } from 'firebase/firestore';
import { bindAdminInvite } from '../../src/admin.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name,
    getDocs: async () => ({
        forEach: visit => visit({ id: 'player', data: () => ({ isApproved: true, displayName: 'Player' }) }),
    }),
    addDoc: vi.fn(), serverTimestamp: vi.fn(),
}));

beforeEach(async () => {
    vi.clearAllMocks();
    window.currentUserIsAdmin = true;
    document.body.innerHTML = `
        <select id="import-player-select"></select><input type="file" id="csv-file-input">
        <button id="btn-import-csv"></button><div id="import-msg"></div>`;
    bindAdminInvite();
    await vi.waitFor(() => expect(document.querySelector('select').value).toBe('player'));
});

async function importFlag(flag) {
    const header = 'date,course,holes,adjustedGross,courseRating,slopeRating';
    const round = '2026-11-01,Test Course,18,82,72,120';
    const csv = flag === undefined ? `${header}\n${round}` : `${header},isCounting\n${round},${flag}`;
    Object.defineProperty(document.querySelector('input'), 'files', {
        value: [{ text: async () => csv }],
    });
    document.querySelector('button').click();
    const message = document.querySelector('#import-msg');
    await vi.waitFor(() => expect(message.textContent).toContain('Import complete'));
    return message.textContent;
}

it.each([
    ['FALSE', true], ['False', true], ['false', true], ['TRUE', false], ['true', false],
    [undefined, false],
])('imports isCounting=%s with notCounting=%s', async (flag, expected) => {
    await importFlag(flag);
    expect(addDoc).toHaveBeenCalledExactlyOnceWith('whs_rounds', expect.objectContaining({
        uid: 'player', notCounting: expected,
    }));
});

it('skips an unrecognised flag instead of counting the score', async () => {
    const message = await importFlag('flase');
    expect(addDoc).not.toHaveBeenCalled();
    expect(message).toContain('1 rows skipped');
});
