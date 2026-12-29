import '../helpers/enable-save-repair.js';
import { staged, mountSaveControls, nineScores } from '../helpers/save-transaction.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

let writeRound = () => Promise.resolve();

vi.mock('../../src/firebase-config.js', () => ({
    db: { app: { options: { projectId: 'demo-golf-tracker' } } }, auth: { currentUser: { uid: 'u1' } }, functions: {},
}));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ _path: name })),
    query: vi.fn((c) => c), where: vi.fn(), orderBy: vi.fn(), onSnapshot: vi.fn(),
    serverTimestamp: vi.fn(() => 'SERVER_TS'),
    doc: vi.fn((_db, col, id) => ({ _path: `${col}/${id}`, id })),
    getDoc: vi.fn(() => new Promise(() => {})),
    getDocs: vi.fn(async () => ({ forEach: () => {}, size: 0 })),
    addDoc: vi.fn(() => Promise.resolve({ id: 'comp-1' })),
    setDoc: vi.fn((...args) => writeRound(...args)),
    updateDoc: vi.fn(() => Promise.resolve()), deleteDoc: vi.fn(() => Promise.resolve()),
    writeBatch: vi.fn(() => ({ delete: vi.fn(), commit: vi.fn(() => Promise.resolve()) })),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));

import { AppState } from '../../src/state.js';
import { bindHoleNav, loadHole } from '../../src/oncourse.js';
import { computeMilestones } from '../../src/insights.js';

vi.mock('../../src/insights.js', async (original) => {
    const real = await original();
    return { ...real, computeMilestones: vi.fn(real.computeMilestones), computeTiger5: vi.fn(() => null) };
});

const settle = () => new Promise(r => setTimeout(r, 20));
const save = async () => { document.getElementById('btn-oc-save-whs').click(); await settle(); };
const heading = () => document.getElementById('locker-room-msg').textContent;
const box = () => document.getElementById('locker-milestones');
const shown = () => !box().classList.contains('hidden');
const golfer = (uid) => ({
    uid, name: uid, dailyHandicap: 7, dailyHandicapHoles: 9,
    scores: nineScores(4), compStats: {}, simpleStats: {},
});

let round = 0;
function startRound(players = [golfer('u1')]) {
    AppState.activeRoundId = null;
    AppState.currentUser = { uid: 'u1' };
    AppState.viewingPlayerId = 'u1';
    AppState.currentRounds = [];
    AppState.currentCoursePars = [4, 4, 4, 4, 5, 4, 3, 4, 3];
    AppState.currentRoundHoles = 9;
    AppState.currentRoundCourseName = 'Keperra – West Course (9 holes)';
    AppState.currentRoundTee = 'Blue (Men)';
    AppState.currentRoundRatings = { rating: 35, slope: 131, par: 35, counting: true };
    AppState.currentTrackingMode = 'simple';
    AppState.currentHoleShots = [];
    AppState.currentLiveCompId = null;
    AppState.liveRoundGroups = players;
    AppState.currentHole = 1;
    AppState.activeRoundId = `round_${++round}`;
}

describe('the milestone line agrees with the save heading', () => {
    beforeEach(() => {
        localStorage.clear();
        writeRound = () => Promise.resolve();
        computeMilestones.mockClear();
        AppState.activeRoundId = null;
        document.body.innerHTML = `
            <div id="oc-hole-display"></div><div id="oc-par-display"></div>
            <select id="oc-par-select"></select><div id="oc-group-scores"></div>
            <button id="btn-oc-prev-hole"></button><button id="btn-oc-next-hole"></button>
            <button id="btn-oc-finish"></button><button id="btn-oc-save-whs"></button>
            <select id="oc-finish-holes"><option value="9" selected>9</option></select>
            <div id="oncourse-hub"></div><div id="oncourse-setup"></div>
            <div id="oc-locker-room" class="hidden">
                <div id="locker-room-msg"></div>
                <p id="locker-room-err" class="hidden"></p>
                <p id="locker-room-note" class="hidden"></p>
                <div id="locker-milestones" class="hidden"></div>
            </div>`;
        mountSaveControls();
        staged.mockImplementation((path, data) => path.startsWith('whs_rounds/') ? writeRound({ _path: path }, data) : undefined);
        startRound();
        bindHoleNav();
        loadHole();
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it('is hidden while the write is pending and shown once it is confirmed', async () => {
        const answer = Promise.withResolvers();
        writeRound = () => answer.promise;
        await save();
        expect(heading()).toBe('Save pending');
        expect(box().textContent).toContain('on your record');
        expect(shown()).toBe(false);
        answer.resolve();
        await settle();
        expect(heading()).toBe('Round Saved Successfully');
        expect(shown()).toBe(true);
    });

    it('stays hidden when the write is refused', async () => {
        writeRound = () => Promise.reject({ code: 'permission-denied' });
        await save();
        expect(document.getElementById('oc-save-feedback').textContent).toMatch(/Save refused/);
        expect(document.getElementById('oc-locker-room').classList.contains('hidden')).toBe(true);
        expect(shown()).toBe(false);
    });

    it('waits for every write, not just the first', async () => {
        startRound([golfer('u1'), golfer('guest_dad')]);
        const mine = Promise.withResolvers();
        const guest = Promise.withResolvers();
        writeRound = (ref) => (ref._path.endsWith('_u1') ? mine : guest).promise;
        await save();
        mine.resolve();
        await settle();
        expect(shown()).toBe(false);
        guest.resolve();
        await settle();
        expect(shown()).toBe(true);
    });

    it('stays hidden when one row causes the transaction to be refused', async () => {
        startRound([golfer('u1'), golfer('guest_dad')]);
        writeRound = (ref) => (ref._path.endsWith('_u1') ? Promise.resolve() : Promise.reject({ code: 'permission-denied' }));
        await save();
        expect(document.getElementById('oc-save-feedback').textContent).toMatch(/Save refused/);
        expect(document.getElementById('oc-locker-room').classList.contains('hidden')).toBe(true);
        expect(shown()).toBe(false);
    });

    it('shows no empty box for a confirmed round with no milestone', async () => {
        computeMilestones.mockReturnValueOnce([]);
        await save();
        expect(heading()).toBe('Round Saved Successfully');
        expect(box().childElementCount).toBe(0);
        expect(shown()).toBe(false);
    });
});
