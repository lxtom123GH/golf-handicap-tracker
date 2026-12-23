// ==========================================================================
// whs-established-index.test.js
// The 54-hole minimum is for a FIRST index only (WHS Rule 5.2).
// ==========================================================================
//
// calculateIndex runs on every whs_rounds snapshot. With the 54-hole gate
// applied unconditionally, a player whose index rests on six nines who then
// marked one nine "not counting" (45 holes left) lost their index: the app
// showed none, while profiles/{uid} kept the old figure because a null index
// is never published. Once established, the index is recalculated from the
// scores available (five scores -> best 1, no adjustment).
//
// "Established" is read from persisted data: the index history
// (users/{uid}/private/handicap, or a legacy profiles/{uid}.indexHistory not
// yet migrated), which only updateUserHandicapIndexArray writes and only with
// a real index.
// A declared starting index (handicapIndex alone) does not count.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDoc, setDoc } from 'firebase/firestore';

const h = vi.hoisted(() => ({ profile: null, snapshotCb: null, updates: [], sets: [] }));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    doc: vi.fn((_db, ...path) => ({ _path: path.join('/') })),
    getDoc: vi.fn(async () => (h.profile
        ? { exists: () => true, data: () => h.profile }
        : { exists: () => false, data: () => ({}) })),
    setDoc: vi.fn(async (ref, data) => { h.sets.push(data); }),
    updateDoc: vi.fn(async (ref, data) => { h.updates.push(data); }),
    getDocs: vi.fn(), increment: vi.fn(), arrayUnion: vi.fn(), arrayRemove: vi.fn(),
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn((q, options, cb) => {
        h.metadata = options.includeMetadataChanges;
        h.snapshotCb = typeof options === 'function' ? options : cb;
        return () => {};
    }),
    addDoc: vi.fn(), serverTimestamp: vi.fn(), deleteDoc: vi.fn()
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));

const { calculateIndex, listenToWHSRounds } = await import('../../src/whs.js');
const { AppState } = await import('../../src/state.js');

// A nine on CR 36 / SR 113 with no prior index: (AGS − 36) doubled.
const nine = (id, ags, extra = {}) => ({ id, rating: 36, slope: 113, adjustedGross: ags, holesPlayed: 9, notCounting: false, ...extra });
// Six nines, differentials 20, 22, 24, 26, 28, 30; the best (a, 20) excluded.
const sixNinesOneExcluded = () => [
    nine('a', 46, { notCounting: true }), nine('b', 47), nine('c', 48),
    nine('d', 49), nine('e', 50), nine('f', 51)
];

async function fireSnapshot(rounds, { pending = false, cached = false, metadataOnly = false } = {}) {
    if (metadataOnly && !h.metadata) return;
    const snapshot = {
        metadata: { hasPendingWrites: pending, fromCache: cached },
        docChanges: () => metadataOnly ? [] : [{ type: 'modified' }],
        forEach: (fn) => rounds.forEach(r => fn({ id: r.id, data: () => ({ ...r }) })),
    };
    await h.snapshotCb(snapshot);
    await new Promise(r => setTimeout(r, 0)); // let the profile publish settle
}

describe('calculateIndex: the 54-hole gate is for a first index only', () => {
    it('not established: 45 counting holes give no index', () => {
        expect(calculateIndex(sixNinesOneExcluded()).index).toBeNull();
    });

    it('45 holes leave only two complete pairs, so no new index is manufactured', () => {
        const res = calculateIndex(sixNinesOneExcluded(), null, null, true);
        expect(res.index).toBeNull();expect(res.usedIds).toEqual([]);
    });

    it('established still needs three scores (the 5.2 table starts at 3)', () => {
        expect(calculateIndex([nine('a', 46), nine('b', 47)], null, null, true).index).toBeNull();
    });
});

describe('listenToWHSRounds decides "established" from the stored profile', () => {
    beforeEach(() => {
        h.profile = null; h.snapshotCb = null; h.updates = []; h.sets = [];
        AppState.currentUser = { uid: 'u1' };
        AppState.viewingPlayerId = 'u1';
        AppState.handicapIndex = null;
        listenToWHSRounds();
    });

    const rounds = [90, 91, 92].map((adjustedGross, i) => ({
        id: `r${i}`, uid: 'u1', rating: 72, slope: 113, holesPlayed: 18, adjustedGross,
    }));
    const before = rounds.slice(1);
    const approval = [{ ...rounds[0], id: 'attested_u1_A', approvedAt: null }, ...before];
    function expectPublishedOnce() {
        expect(h.updates).toEqual([{ handicapIndex: '16.0' }]);
        expect(h.sets).toMatchObject([{ indexHistory: [{ index: '16.0' }] }]);
    }

    it('rolls back a refused offline approval on screen without publishing it', async () => {
        h.profile = { handicapIndex: '18.0' };
        await fireSnapshot(before);
        await fireSnapshot(approval, { pending: true, cached: true });
        expect(AppState.handicapIndex).toBe('16.0');
        await fireSnapshot(before);
        expect(AppState.handicapIndex).toBe('18.0');
        expect([h.updates, h.sets]).toEqual([[], []]);
    });

    it('publishes an offline approval once when approvedAt resolves', async () => {
        h.profile = {};
        await fireSnapshot(approval, { pending: true, cached: true });
        expect(AppState.handicapIndex).toBe('16.0');
        expect.soft([h.updates, h.sets]).toEqual([[], []]);
        await fireSnapshot([{ ...approval[0], approvedAt: new Date() }, ...before]);
        expectPublishedOnce();
    });

    it('publishes a plain offline round on metadata-only confirmation without redrawing', async () => {
        h.profile = {};
        await fireSnapshot(rounds, { pending: true, cached: true });
        const shown = AppState.currentRounds;
        await fireSnapshot(rounds, { pending: true, metadataOnly: true });
        expect(AppState.handicapIndex).toBe('16.0');
        expect.soft([h.updates, h.sets]).toEqual([[], []]);
        await fireSnapshot(rounds, { metadataOnly: true });
        expect(AppState.currentRounds).toBe(shown);
        expectPublishedOnce();
    });

    it('publishes a normal online result once after the initial cached view', async () => {
        h.profile = {};
        await fireSnapshot(rounds, { cached: true });
        expect.soft([h.updates, h.sets]).toEqual([[], []]);
        await fireSnapshot(rounds, { metadataOnly: true });
        expectPublishedOnce();
        const shown = AppState.currentRounds;
        await fireSnapshot(rounds, { cached: true, metadataOnly: true });
        await fireSnapshot(rounds, { metadataOnly: true });
        expect(AppState.currentRounds).toBe(shown);
        expectPublishedOnce();
    });

    it('withholds a pending edit even when the query is online', async () => {
        h.profile = {};
        await fireSnapshot([{ ...rounds[0], notCounting: true }, ...before]);
        await fireSnapshot(rounds, { pending: true });
        expect(AppState.handicapIndex).toBe('16.0');
        expect([h.updates, h.sets]).toEqual([[], []]);
    });

    it.each(['calculation', 'publication'])('drops a snapshot overtaken during %s', async phase => {
        h.profile = {};
        const gate = Promise.withResolvers();
        const read = { exists: () => true, data: () => ({}) };
        if (phase === 'publication') getDoc.mockResolvedValueOnce(read).mockResolvedValueOnce(read);
        getDoc.mockReturnValueOnce(gate.promise);
        const older = fireSnapshot(rounds);
        await new Promise(r => setTimeout(r, 0));
        await fireSnapshot(before);
        gate.resolve(read);
        await older;
        await new Promise(r => setTimeout(r, 0));
        expect.soft(AppState.handicapIndex).toBeNull();
        expect([h.updates, h.sets]).toEqual([[], []]);
    });

    it('a published indexHistory keeps the index after a nine is excluded', async () => {
        // Index first established at 20.0 from the six nines (doubled, no prior HI).
        h.profile = { handicapIndex: '20.0', indexHistory: [{ date: new Date().toISOString(), index: '20.0' }] };
        await fireSnapshot(sixNinesOneExcluded());
        // Fewer than three complete scores: retain the known index, publish nothing new.
        expect(AppState.handicapIndex).toBe('20.0');
        expect(h.updates).toEqual([]);expect(h.sets).toEqual([]);
    });

    it('no indexHistory: 45 holes give no index and nothing is published', async () => {
        h.profile = { displayName: 'New' };
        await fireSnapshot(sixNinesOneExcluded());
        expect(AppState.handicapIndex).toBeNull();
        expect(h.updates).toEqual([]);
        expect(h.sets).toEqual([]);
    });

    it('a declared starting index alone does not count as established', async () => {
        h.profile = { handicapIndex: '18.0', handicapIndexSource: 'declared' };
        await fireSnapshot(sixNinesOneExcluded());
        // No calculated index from 45 holes: the declared 18.0 stays the one in
        // use and on show (#261), and nothing is published over it.
        expect(AppState.handicapIndex).toBe('18.0');
        expect(h.updates).toEqual([]);
    });
});

describe('overlapping WHS snapshots', () => {
    const roundsAt = gross => ['a', 'b', 'c'].map(id => ({
        id, rating: 72, slope: 113, adjustedGross: gross, holesPlayed: 18,
    }));
    const missing = { exists: () => false };

    beforeEach(() => {
        h.profile = null;
        h.sets = [];
        h.updates = [];
        setDoc.mockClear();
        AppState.currentUser = { uid: 'u1' };
        view('u1');
    });

    function view(uid) {
        AppState.viewingPlayerId = uid;
        listenToWHSRounds();
    }

    async function pauseSnapshot(gross, phase) {
        const started = Promise.withResolvers();
        const read = Promise.withResolvers();
        if (phase === 'publication') {
            // Let the calculation read history and profile before pausing the publisher.
            getDoc.mockResolvedValueOnce(missing).mockResolvedValueOnce(missing);
        }
        getDoc.mockImplementationOnce(() => {
            started.resolve();
            return read.promise;
        });
        const pending = fireSnapshot(roundsAt(gross));
        await started.promise;
        return () => {
            read.resolve(missing);
            return pending;
        };
    }

    it('keeps the updated scores when an older calculation finishes last', async () => {
        const resume = await pauseSnapshot(92, 'calculation');
        await fireSnapshot(roundsAt(82));
        expect(AppState.handicapIndex).toBe('8.0');

        await resume();
        expect(AppState.currentRounds.map(r => r.adjustedGross)).toEqual([82, 82, 82]);
        expect(AppState.handicapIndex).toBe('8.0');
        expect(h.sets.filter(write => write.handicapIndex)).toEqual([{ handicapIndex: '8.0' }]);
    });

    it('drops an older publication still reading history when a correction arrives', async () => {
        const resume = await pauseSnapshot(92, 'publication');
        expect(AppState.handicapIndex).toBe('18.0');
        await fireSnapshot(roundsAt(82));

        await resume();
        expect(h.sets.filter(write => write.handicapIndex)).toEqual([{ handicapIndex: '8.0' }]);
        expect(h.sets.flatMap(write => write.indexHistory || []).map(entry => entry.index)).toEqual(['8.0']);
    });

    it.each(['calculation', 'publication', 'previous listener'])(
        'publishes only my correction after switching players with a delayed %s', async phase => {
            const finishOlder = await pauseSnapshot(92, phase);
            if (phase === 'previous listener') {
                view('another-athlete');
                view('u1');
            }
            const finishCorrection = await pauseSnapshot(82, 'publication');
            expect(AppState.handicapIndex).toBe('8.0');
            view('another-athlete');
            await fireSnapshot(roundsAt(90));
            await finishCorrection();
            await finishOlder();

            expect(AppState.handicapIndex).toBe('16.0');
            expect(AppState.currentRounds.map(r => r.adjustedGross)).toEqual([90, 90, 90]);
            expect(setDoc.mock.calls.map(([ref, data]) => [ref._path, data])).toMatchObject([
                ['users/u1/private/handicap', { indexHistory: [{ index: '8.0' }] }],
                ['profiles/u1', { handicapIndex: '8.0' }],
            ]);
            expect(h.updates).toEqual([]);
        });

    it.each([0, 1, 2, 3])('publishes only my correction when switching players during read %i', async read => {
        const finishOlder = await pauseSnapshot(92, 'publication');
        view('another-athlete');
        view('u1');

        // Calculation and publication each read history first, then profile.
        if (read % 2 === 1) getDoc.mockResolvedValueOnce(missing);
        const finishCorrection = await pauseSnapshot(82, read < 2 ? 'calculation' : 'publication');
        view('another-athlete');
        await fireSnapshot(roundsAt(90), { cached: true });
        const shown = AppState.currentRounds;
        await finishCorrection();
        await finishOlder();

        expect(AppState.currentRounds).toBe(shown);
        expect(AppState.handicapIndex).toBe('16.0');
        expect(AppState.handicapRoundsCacheOnly).toBe(true);
        expect(setDoc.mock.calls.map(([ref, data]) => [ref._path, data])).toMatchObject([
            ['users/u1/private/handicap', { indexHistory: [{ index: '8.0' }] }],
            ['profiles/u1', { handicapIndex: '8.0' }],
        ]);
        expect(h.updates).toEqual([]);
    });

    it('drops my pending calculation after switching players if the signed-in golfer changes', async () => {
        const resume = await pauseSnapshot(82, 'calculation');
        view('another-athlete');
        AppState.currentUser = { uid: 'u2' };
        await resume();
        expect([h.updates, h.sets]).toEqual([[], []]);
    });

    it('does not publish a student’s pending calculation after switching players', async () => {
        view('student');
        const resume = await pauseSnapshot(82, 'calculation');
        view('another-athlete');
        await resume();
        expect([h.updates, h.sets]).toEqual([[], []]);
    });

    it('ignores a callback delivered after its listener stopped, before reading history', async () => {
        const stopped = h.snapshotCb;
        view('another-athlete');
        await fireSnapshot(roundsAt(90));

        getDoc.mockClear();
        h.snapshotCb = stopped;
        await fireSnapshot(roundsAt(82));

        expect(getDoc).not.toHaveBeenCalled();
        expect(AppState.handicapIndex).toBe('16.0');
        expect([h.updates, h.sets]).toEqual([[], []]);
    });

    it('drops my pending publication when a new listener has my corrected rounds', async () => {
        const resume = await pauseSnapshot(92, 'publication');
        view('another-athlete');
        view('u1');
        await fireSnapshot(roundsAt(82));
        await resume();

        expect(h.sets.filter(write => write.handicapIndex)).toEqual([{ handicapIndex: '8.0' }]);
        expect(h.sets.flatMap(write => write.indexHistory || []).map(entry => entry.index)).toEqual(['8.0']);
    });

    it('drops my pending publication when the signed-in golfer changes', async () => {
        const resume = await pauseSnapshot(82, 'publication');
        AppState.currentUser = { uid: 'u2' };
        await resume();
        expect([h.updates, h.sets]).toEqual([[], []]);
    });

    it('ignores an earlier listener after switching away and back to the same player', async () => {
        const resume = await pauseSnapshot(92, 'calculation');
        view('another-athlete');
        view('u1');
        await fireSnapshot(roundsAt(82));
        await resume();
        expect(AppState.handicapIndex).toBe('8.0');
        expect(h.sets.filter(write => write.handicapIndex)).toEqual([{ handicapIndex: '8.0' }]);
    });
});
