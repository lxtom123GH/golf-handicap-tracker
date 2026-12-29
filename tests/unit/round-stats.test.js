// Cross-review 17 Dec (#187): "untracked" is not "zero" for putts, GIR and
// fairways — on the live save and in the coach averages.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { liveRoundStats, statsPer18 } from '../../src/round-stats.js';

let lastSetDoc = null;

vi.mock('../../src/firebase-config.js', () => ({
    db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {}
}));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ _path: name })),
    query: vi.fn((c) => c), where: vi.fn(), orderBy: vi.fn(), onSnapshot: vi.fn(),
    serverTimestamp: vi.fn(() => 'SERVER_TS'),
    doc: vi.fn((_db, col, id) => ({ _path: `${col}/${id}`, id })),
    getDoc: vi.fn(async () => ({ exists: () => false, data: () => ({}) })),
    getDocs: vi.fn(async () => ({ forEach: () => { }, size: 0 })),
    addDoc: vi.fn(async () => ({ id: 'r' })),
    setDoc: vi.fn(async (ref, data) => { lastSetDoc = { ref, data }; }),
    updateDoc: vi.fn(async () => { }), deleteDoc: vi.fn(async () => { }),
    writeBatch: vi.fn(() => ({ delete: vi.fn(), commit: vi.fn(async () => { }) }))
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));

const PARS = [4, 4, 3, 4, 5, 4, 3, 5, 4];
const parOf = (h) => PARS[h - 1] || 4;
const bogeys = () => Object.fromEntries(PARS.map((p, i) => [i + 1, p + 1]));

describe('liveRoundStats: null for a stat no hole recorded', () => {
    it('a scores-only Simple card saves null, not {0, 0, 0}', () => {
        expect(liveRoundStats({}, bogeys(), parOf)).toEqual({ putts: null, gir: null, fwy: null });
        expect(liveRoundStats(undefined, bogeys(), parOf)).toEqual({ putts: null, gir: null, fwy: null });
    });

    it("the hole editor's default putts 0 / GIR false prove nothing", () => {
        expect(liveRoundStats({ 3: { putts: 0, gir: false } }, bogeys(), parOf))
            .toEqual({ putts: null, gir: null, fwy: null });
    });

    it('tracked putts are summed and GIR is worked out from them, zero included', () => {
        const two = Object.fromEntries(PARS.map((_, i) => [i + 1, { putts: 2 }]));
        // Bogey with two putts: on in regulation + 1, never a GIR — a real 0.
        expect(liveRoundStats(two, bogeys(), parOf)).toEqual({ putts: 18, gir: 0, fwy: null });
    });

    it('a fairway answer (hit or miss) on a par 4/5 makes fairways tracked', () => {
        expect(liveRoundStats({ 1: { fwy: false } }, bogeys(), parOf).fwy).toBe(0);
        expect(liveRoundStats({ 1: { fwy: true }, 2: { fir: true } }, bogeys(), parOf).fwy).toBe(2);
        // Par 3: no fairway to answer.
        expect(liveRoundStats({ 3: { fwy: false } }, bogeys(), parOf).fwy).toBeNull();
    });

    it('a GIR marked as hit counts; one on an unplayed hole does not', () => {
        expect(liveRoundStats({ 1: { gir: true } }, bogeys(), parOf).gir).toBe(1);
        expect(liveRoundStats({ 1: { gir: true } }, {}, parOf).gir).toBeNull();
    });
});

describe('statsPer18: what the coach averages', () => {
    it('drops the {0, 0, 0} older live rounds saved for untracked stats', () => {
        expect(statsPer18({ isLiveTracked: true, holesPlayed: 18, stats: { putts: 0, gir: 0, fwy: 0 } }))
            .toEqual({ putts: null, gir: null, fwy: null });
    });

    it('keeps real zeroes from the manual form', () => {
        expect(statsPer18({ holesPlayed: 18, stats: { putts: 0, gir: 0, fwy: 0 } }))
            .toEqual({ putts: 0, gir: 0, fwy: 0 });
        expect(statsPer18({ isLiveTracked: true, holesPlayed: 18, stats: { putts: 32, gir: 0, fwy: 0 } }))
            .toEqual({ putts: 32, gir: 0, fwy: 0 });
    });

    it('scales a nine to eighteen holes', () => {
        expect(statsPer18({ holesPlayed: 9, stats: { putts: 17, gir: 4, fwy: 3 } }))
            .toEqual({ putts: 34, gir: 8, fwy: 6 });
    });

    it("reads '6' as 6 and drops what is not a count", () => {
        expect(statsPer18({ stats: { putts: '30', gir: '6/18', fwy: '' } }))
            .toEqual({ putts: 30, gir: null, fwy: null });
        expect(statsPer18({})).toEqual({ putts: null, gir: null, fwy: null });
    });
});

describe('the On Course save writes null for untracked stats', () => {
    const roundDom = () => {
        document.body.innerHTML = `
            <div id="oncourse-wizard"></div><div id="oc-hole-display"></div>
            <div id="oc-par-display"></div><select id="oc-par-select"></select>
            <div id="oc-group-scores"></div><p id="oc-scoring-notice" class="hidden"></p>
            <button id="btn-oc-prev-hole"></button><button id="btn-oc-next-hole"></button>
            <button id="btn-oc-finish"></button><button id="btn-oc-save-whs"></button>
            <select id="oc-finish-holes"><option value="9" selected>9</option></select>
            <div id="oncourse-hub"></div><div id="oncourse-setup"></div>
            <div id="oc-finish-modal"></div><div id="oc-exit-bar"></div>
            <div id="oc-sub-nav"></div><div id="hole-jumper-container"></div>
            <div id="tab-oncourse"></div><div id="locker-milestones"></div>
            <div id="oc-locker-room" class="hidden">
                <div id="locker-room-msg"></div><div id="locker-room-err"></div>
                <p id="locker-room-note" class="hidden"></p>
            </div>`;
    };
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => { };

    beforeEach(() => { vi.resetModules(); localStorage.clear(); lastSetDoc = null; roundDom(); });
    afterEach(() => { vi.restoreAllMocks(); });

    async function saveNine(simpleStats) {
        const { AppState } = await import('../../src/state.js');
        AppState.currentUser = { uid: 'u1' };
        AppState.currentCoursePars = PARS;
        AppState.currentRoundHoles = 9;
        AppState.currentRoundCourseName = 'Keperra - Old Course (9 holes)';
        AppState.currentRoundTee = 'White (Men)';
        AppState.currentRoundRatings = { rating: 34, slope: 121, par: 36, counting: true };
        AppState.currentTrackingMode = 'simple';
        AppState.currentHoleShots = [];
        AppState.currentLiveCompId = null;
        AppState.currentRoundDate = '2026-09-11';
        AppState.currentHole = 1;
        AppState.activeRoundId = `round_${Date.now()}_${Math.random().toString(16).slice(2)}`;
        AppState.liveRoundGroups = [{ uid: 'u1', name: 'Alex', dailyHandicap: 7, scores: bogeys(), compStats: {}, simpleStats }];
        const { bindHoleNav, loadHole } = await import('../../src/oncourse.js');
        bindHoleNav();
        loadHole();
        document.getElementById('btn-oc-save-whs').click();
        await vi.waitFor(() => expect(lastSetDoc).toBeTruthy());
        return lastSetDoc.data;
    }

    it('scores only: stats and totalPutts are null', async () => {
        const saved = await saveNine({});
        expect(saved.stats).toEqual({ putts: null, gir: null, fwy: null });
        expect(saved.totalPutts).toBeNull();
        expect(saved.totalGross).toBe(45);
    });

    it('putts tracked on every hole: real totals, including a zero GIR', async () => {
        const saved = await saveNine(Object.fromEntries(PARS.map((_, i) => [i + 1, { putts: 2 }])));
        expect(saved.stats).toEqual({ putts: 18, gir: 0, fwy: null });
        expect(saved.totalPutts).toBe(18);
    });
});
