// ==========================================
// offline-manual-logs.test.js
// PRODUCT SWEEP 2026-09-10, SECOND PASS — F-9
// ==========================================
//
// The first sweep's cross-cutting root cause said every flow that awaits a
// Firestore write and puts the user-visible outcome after it needs the same
// treatment. PR #135 applied it to three on-course flows. The two a golfer
// runs in exactly the same low-signal places were left alone, and both are
// worse than the on-course save was, because both leave the submit button
// DISABLED reading "Saving…":
//
//   "Log a past round"   (Handicap tab)  — whs.js addRound
//   "Log a practice drill" (Practice tab) — practice.js
//
// Offline model, as documented in tests/unit/offline-writes.test.js and
// verified against a real emulator in tests/offline/firestore-offline.test.js:
// with the network down a write promise stays PENDING — it never resolves and
// never rejects. So an await on it is an await forever, no alert, no error.
// The player's natural response is to reload and type the card in again, and
// because addDoc mints a new id every time, that produced a DUPLICATE round on
// reconnect.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

let minted = 0;

vi.mock('../../src/firebase-config.js', () => ({
    db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {}
}));

vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ _path: name })),
    query: vi.fn((c) => c),
    where: vi.fn(),
    orderBy: vi.fn(),
    onSnapshot: vi.fn(),
    serverTimestamp: vi.fn(() => 'SERVER_TS'),
    // The client-minted form needs no network — that is the fix.
    doc: vi.fn((dbOrCollRef, col, id) => (typeof col === 'string'
        ? { _path: `${col}/${id}`, id }
        : { _path: `${dbOrCollRef?._path}/minted-${++minted}`, id: `minted-${minted}` })),
    getDoc: vi.fn(() => new Promise(() => { })),
    getDocs: vi.fn(async () => ({ forEach: () => { }, size: 0 })),
    // Writes never settle offline.
    addDoc: vi.fn(() => new Promise(() => { })),
    setDoc: vi.fn(() => new Promise(() => { })),
    updateDoc: vi.fn(() => new Promise(() => { })),
    deleteDoc: vi.fn(() => new Promise(() => { })),
    writeBatch: vi.fn(() => ({ delete: vi.fn(), commit: vi.fn(() => new Promise(() => { })) })),
    arrayUnion: vi.fn(), arrayRemove: vi.fn(), increment: vi.fn()
}));

vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('chart.js/auto', () => ({ default: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));

import { AppState } from '../../src/state.js';
import { auth } from '../../src/firebase-config.js';
import { addRound } from '../../src/whs.js';
import { setDoc, addDoc } from 'firebase/firestore';

/** A save must settle within a tick — never wait on the server ack. */
const settled = (promise, ms = 30) => {
    let done = null;
    promise.then(v => { done = { value: v }; }, e => { done = { error: e }; });
    return new Promise(r => setTimeout(() => r(done), ms));
};

describe('manual round inputs before queueing', () => {
    const save = ({ score = 88, rating = 72, slope = 124, ...options } = {}) =>
        addRound('Test course', rating, slope, score, null, false, options);

    beforeEach(() => {
        setDoc.mockClear();
        AppState.currentUser = { uid: 'u1' };
        AppState.viewingPlayerId = 'u1';
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 2, 1, 0, 5));
    });
    afterEach(() => {
        vi.useRealTimers();
        auth.currentUser = { uid: 'u1' };
        AppState.viewingPlayerId = null;
    });

    it.each([
        { holesPlayed: 9, rating: 35, score: 15, datePlayed: '2024-02-29' },
        { holesPlayed: 18, rating: 72, score: 50, datePlayed: '2026-03-01' },
        { holesPlayed: 18, rating: 72, score: 200, datePlayed: '2026-02-28' },
    ])('queues the entered values for %o', async ({ holesPlayed, rating, score, datePlayed }) => {
        expect(await save({ holesPlayed, rating, score, datePlayed })).toBe(true);
        expect(setDoc).toHaveBeenCalledTimes(1);
        const [year, month, day] = datePlayed.split('-').map(Number);
        expect(setDoc.mock.calls[0][1]).toMatchObject({
            uid: 'u1', holesPlayed, adjustedGross: score, date: new Date(year, month - 1, day),
        });
    });

    it.each([
        { score: 0 }, { score: -1 }, { score: 49 }, { score: 88.5 }, { score: 201 },
        { score: NaN }, { score: Infinity }, { score: '88' }, { score: null },
        { holesPlayed: 9, rating: 35, score: 14 },
        { holesPlayed: 9, rating: 25, score: 8 },
        { rating: NaN }, { rating: 0 }, { rating: 91 },
        { slope: Infinity }, { slope: 54 }, { slope: 155.1 }, { slope: 123.5 },
        ...[0, 8, 10, 17, 19, 9.5, '9', null].map(holesPlayed => ({ holesPlayed })),
        ...[null, '', '2025-02-29', '2026-02-30', '2026-2-01', '2026-03-02', '0000-01-01']
            .map(datePlayed => ({ datePlayed })),
    ])('leaves %o out of the queue', async input => {
        expect(await save(input)).toBe(false);
        expect(setDoc).not.toHaveBeenCalled();
    });

    it.each(['', '  ', ' u1', 'a/b', null, 42])('requires a player id, received %j', async uid => {
        auth.currentUser = { uid };
        AppState.currentUser = { uid };
        AppState.viewingPlayerId = uid;
        expect(await save()).toBe(false);
        expect(setDoc).not.toHaveBeenCalled();
    });

    it.each([
        ['u1', 'u2'], ['u2', 'u1'], [null, 'u1'],
    ])('checks the current player %s and the selected record %s', async (uid, viewed) => {
        auth.currentUser = uid ? { uid } : null;
        AppState.viewingPlayerId = viewed;
        expect(await save()).toBe(false);
        expect(setDoc).not.toHaveBeenCalled();
    });
});

describe('F-9 "Log a past round" does not hang offline', () => {
    beforeEach(() => {
        setDoc.mockClear();
        addDoc.mockClear();
        AppState.currentUser = { uid: 'u1' };
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it('resolves without waiting for the server ack', async () => {
        const outcome = await settled(addRound('Keperra', 34, 121, 45, null, false, { holesPlayed: 9, datePlayed: '2026-09-01' }));
        // Before the fix this was still null at 30 ms — and at any later time.
        expect(outcome).not.toBeNull();
        expect(outcome.value).toBe(true);
    });

    it('hands the document to the SDK, whose local queue is the durability', async () => {
        await settled(addRound('Keperra', 34, 121, 45, null, false, { holesPlayed: 9, datePlayed: '2026-09-01' }));
        expect(setDoc).toHaveBeenCalledTimes(1);
        expect(String(setDoc.mock.calls[0][0]._path)).toMatch(/^whs_rounds\//);
        expect(setDoc.mock.calls[0][1]).toMatchObject({ uid: 'u1', course: 'Keperra', holesPlayed: 9 });
    });

    it('uses a client-minted id, so a retry cannot duplicate the round', async () => {
        await settled(addRound('Keperra', 34, 121, 45, null, false, { holesPlayed: 9, datePlayed: '2026-09-01' }));
        // addDoc mints server-side and returns a NEW id every call — which is
        // how a re-typed card became a second round on reconnect.
        expect(addDoc).not.toHaveBeenCalled();
        expect(setDoc.mock.calls[0][0].id).toBeTruthy();
    });

    it('still resolves promptly when online', async () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
        const outcome = await settled(addRound('Keperra', 34, 121, 45, null, false, { holesPlayed: 18, datePlayed: '2026-09-01' }));
        expect(outcome.value).toBe(true);
    });

    it('still reports failure when the document cannot even be built', async () => {
        AppState.currentUser = null; // reading .uid throws inside the try
        const outcome = await settled(addRound('Keperra', 34, 121, 45));
        expect(outcome.value).toBe(false);
    });
});
