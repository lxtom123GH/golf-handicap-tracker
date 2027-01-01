import { beforeEach, expect, it, vi } from 'vitest';
import { addDoc, setDoc } from 'firebase/firestore';
import { AppState } from '../../src/state.js';
import { bindHoleNav } from '../../src/oncourse.js';

vi.mock('../../src/firebase-config.js', () => ({
    db: {}, auth: { currentUser: { uid: 'alex' } }, functions: {},
}));
vi.mock('firebase/firestore', async importOriginal => ({
    ...await importOriginal(),
    collection: (_db, name) => name,
    doc: (_db, name, id) => name + '/' + id,
    setDoc: vi.fn(),
    addDoc: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));

const message = () => document.getElementById('oc-locker-room').textContent;
const error = code => Object.assign(new Error(code), { code });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
let round = 0;

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    document.body.innerHTML = `
        <button id="btn-oc-save-whs"></button>
        <div id="oc-locker-room">
            <h2 id="locker-room-msg"></h2>
            <p id="locker-room-err"></p>
            <p id="locker-room-note"></p>
        </div>`;
    Object.assign(AppState, {
        currentUser: { uid: 'alex' }, activeRoundId: 'round_' + ++round,
        currentRoundCourseName: 'Keperra – West Course (9 holes)', currentRoundTee: 'Blue (Men)',
        currentRoundRatings: { rating: 35, slope: 131, par: 35, counting: true },
        currentCoursePars: [4, 4, 3, 4, 4, 4, 3, 5, 4], currentRoundHoles: 9,
        currentLiveCompId: 'cup', currentLiveCompRules: [],
        liveRoundGroups: ['Alex', 'Bob', 'Cara'].map(name => ({
            name, uid: name.toLowerCase(), scores: { 1: 5 }, dailyHandicap: 7,
        })),
    });
    bindHoleNav();
});

it('separates a rules refusal from later creates replayed against already stored IDs', async () => {
    // The emulator stores Cara's card, but the SDK replays its create after
    // Bob's refusal. The ID exists. That alone cannot verify its contents.
    setDoc.mockResolvedValue(undefined);
    addDoc.mockResolvedValueOnce({ id: 'alex-cup' })
        .mockRejectedValueOnce(error('permission-denied'))
        .mockRejectedValue(error('already-exists'));
    document.getElementById('btn-oc-save-whs').click();
    await settle();

    expect(addDoc.mock.calls.map(([col, data]) => [col, data.uid])).toEqual([
        ['comp_rounds', 'alex'], ['pending_rounds', 'bob'], ['comp_rounds', 'bob'],
        ['pending_rounds', 'cara'], ['comp_rounds', 'cara'],
    ]);
    expect(message()).not.toMatch(/could not save [^.]*Cara|sent to them|Round NOT saved/i);
    expect(message()).toContain("Alex's round saved");
    expect(message()).toContain("Alex's competition card saved");
    expect(message()).toContain("Bob's card for approval (refused)");
    expect(message()).toContain("Bob's competition card not confirmed");
    expect(message()).toContain("Cara's card for approval not confirmed");
    expect(message()).toContain("Cara's competition card not confirmed");
    expect(message()).toMatch(/do not save.*again/i);
});

it('only reports a proposal sent on its own acknowledgement, independently of competition results', async () => {
    const bob = Promise.withResolvers();
    setDoc.mockRejectedValue(error('permission-denied'));
    addDoc.mockImplementation(async (col, data) => {
        if (col === 'pending_rounds' && data.uid === 'bob') return bob.promise;
        if (col === 'pending_rounds') throw error('unavailable');
        return { id: data.uid };
    });
    document.getElementById('btn-oc-save-whs').click();
    await settle();
    expect(message()).not.toMatch(/sent to them/);
    expect(message()).toContain("Alex's round (refused)");
    expect(message()).toContain("Bob's competition card saved");
    expect(message()).toContain("Bob's card for approval not confirmed");
    bob.resolve({ id: 'bob-card' });
    await settle();
    expect(message()).toContain("Bob's card saved and sent to them to approve");
    expect(message()).toContain("Cara's card for approval not confirmed");
    expect(message()).not.toContain("Bob's card for approval not confirmed");
});
