// ==========================================
// round-persistence.test.js
// F-13 / F-14 / F-15 — the localStorage round snapshot
// ==========================================
//
// These exercise the REAL state.js Proxy and the REAL persistence.js
// stateChange listener; only Firestore and the DOM-cache module are mocked.
// The whole point of F-13 is that the Proxy cannot see an in-place mutation,
// so a test that stubs AppState would assume the conclusion away.

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));

vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(),
    doc: vi.fn(), updateDoc: vi.fn(), getDoc: vi.fn(), getDocs: vi.fn(),
    writeBatch: vi.fn(), deleteDoc: vi.fn()
}));

vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));

vi.mock('../../src/ui.js', () => ({
    UI: { ocTeeSelect: null, ocAddedPlayersList: null, ocHoleEditorModal: null }
}));

vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));

vi.mock('../../src/whs.js', () => ({
    calculateDailyHandicap: vi.fn(() => 0),
    calculateHoleStableford: vi.fn(() => 0),
    convertStablefordToAGS: vi.fn(() => 0),
    scoringUnavailableReason: vi.fn(() => null)
}));

vi.mock('../../src/course-data.js', () => ({
    COURSE_DATA: {}, KEPERRA_GPS: {}, getStrokeIndex: vi.fn(() => null), isRatableTee: vi.fn(() => false), isPlausibleRating: vi.fn(() => false)
}));

import { AppState } from '../../src/state.js';
import { loadHole, bindHoleNav } from '../../src/oncourse.js';
import { forgetRoundInMemory, loadRoundState, saveRoundState } from '../../src/persistence.js';

const KEY = 'golf_round_state';
const snapshot = () => JSON.parse(localStorage.getItem(KEY) || 'null');

/** Put AppState into a mid-round shape, then bank a clean snapshot. */
function startRound(hole = 1, holes = 9) {
    AppState.currentUser = { uid: 'u1' };
    AppState.currentCoursePars = [4, 4, 3, 4, 5, 4, 3, 5, 4];
    AppState.currentRoundHoles = holes;
    AppState.currentRoundStartHole = 1;
    AppState.liveRoundGroups = [{ uid: 'u1', name: 'Alex', scores: {}, compStats: {}, simpleStats: {} }];
    AppState.currentHole = hole;
    AppState.activeRoundId = 'round_1000';
}

describe('F-13 score taps reach localStorage', () => {
    beforeEach(() => {
        localStorage.clear();
        document.body.innerHTML = `
            <div id="oc-hole-display"></div>
            <div id="oc-par-display"></div>
            <select id="oc-par-select"><option>3</option><option>4</option><option>5</option></select>
            <div id="oc-group-scores"></div>
            <button id="btn-oc-prev-hole"></button>
            <button id="btn-oc-next-hole"></button>
        `;
        AppState.activeRoundId = null;
        startRound();
    });

    it('only scores Par on request, per golfer, including on the final hole', () => {
        startRound(9);
        AppState.liveRoundGroups = [...AppState.liveRoundGroups,
            { uid: 'u2', name: 'Sam', scores: {}, simpleStats: {}, compStats: {} }];
        const cards = () => document.querySelectorAll('.compact-score-card');
        loadHole();
        expect(snapshot().liveRoundGroups.map(p => p.scores)).toEqual([{}, {}]);
        cards()[1].querySelector('.btn-grid-par').click();
        expect(snapshot().liveRoundGroups.map(p => p.scores)).toEqual([{}, { 9: 4 }]);
        cards()[0].querySelector('.putt-plus').click();
        cards()[0].querySelector('.putt-plus').click();
        cards()[0].querySelector('.btn-grid-par').click();
        expect(snapshot().liveRoundGroups[0].simpleStats[9]).toMatchObject({ gir: true, putts: 2 });
        cards()[0].querySelector('.btn-grid-plus').click();
        expect(snapshot().liveRoundGroups[0].scores[9]).toBe(5);
        expect(snapshot().liveRoundGroups[0].simpleStats[9].gir).toBe(false);
        cards()[0].querySelector('.btn-grid-par').click();
        cards()[0].querySelector('.btn-grid-minus').click();
        expect(snapshot().liveRoundGroups[0].scores).toEqual({ 9: 3 });
    });

    it.each([3, 5])('sets the actual hole par of %i', par => {
        AppState.currentCoursePars = [par];
        loadHole();
        document.querySelector('.btn-grid-par').click();
        expect(snapshot().liveRoundGroups[0].scores).toEqual({ 1: par });
    });

    it('persists a par edit from More and uses it for the next Par tap', () => {
        bindHoleNav();
        loadHole();
        const original = AppState.currentCoursePars;
        const select = document.getElementById('oc-par-select');
        expect(select.value).toBe('4');
        select.value = '5';
        select.dispatchEvent(new Event('change'));

        expect(document.getElementById('oc-par-display').textContent).toBe('Par 5');
        expect(snapshot().currentCoursePars[0]).toBe(5);
        expect(original[0]).toBe(4);
        expect(snapshot().liveRoundGroups[0].scores).toEqual({});
        const button = document.querySelector('.btn-grid-par');
        expect(button.getAttribute('aria-label')).toContain('set score to 5');
        button.click();
        expect(snapshot().liveRoundGroups[0].scores).toEqual({ 1: 5 });
    });

    it('updates each automatic GIR on a par edit and leaves manual calls and other holes alone', () => {
        AppState.liveRoundGroups = [...AppState.liveRoundGroups,
            { uid: 'u2', name: 'Sam', scores: { 1: 4, 2: 4 }, simpleStats: {
                1: { putts: 2, gir: true, girAuto: true }, 2: { putts: 2, gir: true, girAuto: true },
            } },
            { uid: 'u3', name: 'Pat', scores: { 1: 4 }, simpleStats: { 1: { gir: true } } }];
        bindHoleNav();
        loadHole();
        document.querySelector('.btn-grid-par').click();
        document.querySelector('.putt-plus').click();
        document.querySelector('.putt-plus').click();
        const before = AppState.liveRoundGroups;
        expect(before[0].simpleStats[1]).toEqual({ putts: 2, gir: true, girAuto: true });

        const select = document.getElementById('oc-par-select');
        select.value = '3';
        select.dispatchEvent(new Event('change'));
        const saved = snapshot().liveRoundGroups;
        for (const i of [0, 1]) {
            expect(saved[i].simpleStats[1]).toEqual({ putts: 2, gir: false, girAuto: true });
            expect(before[i].simpleStats[1].gir).toBe(true);
        }
        expect(saved[1].simpleStats[2]).toEqual({ putts: 2, gir: true, girAuto: true });
        expect(saved[2].simpleStats[1]).toEqual({ gir: true });
        expect(document.querySelector('.oc-card-gir').textContent).toBe('no GIR');
        expect(document.querySelector('.compact-score-card [role="status"]')).toBeNull();
    });

    it('persists a stroke added with the + button', () => {
        loadHole();
        document.querySelector('.btn-grid-plus').click();

        expect(AppState.liveRoundGroups[0].scores[1]).toBe(1);
        expect(snapshot().liveRoundGroups[0].scores[1]).toBe(1);
    });

    it('persists a late-start hole order so a resumed round keeps its route', () => {
        startRound(8, 9);
        AppState.currentRoundStartHole = 8;
        saveRoundState();
        expect(snapshot()).toMatchObject({ currentHole: 8, currentRoundHoles: 9, currentRoundStartHole: 8 });
    });

    it('persists a stroke removed with the − button', () => {
        loadHole();
        document.querySelector('.btn-grid-plus').click();
        document.querySelector('.btn-grid-plus').click();
        document.querySelector('.btn-grid-minus').click();

        expect(snapshot().liveRoundGroups[0].scores[1]).toBe(1);
    });

    it('persists fairway, GIR and putt taps', () => {
        loadHole();
        document.querySelector('.mini-stat:nth-child(1)').click(); // FW
        document.querySelector('.mini-stat:nth-child(2)').click(); // GIR
        document.querySelector('.putt-plus').click();

        const stats = snapshot().liveRoundGroups[0].simpleStats[1];
        expect(stats.fwy).toBe(true);
        expect(stats.gir).toBe(true);
        expect(stats.putts).toBe(1);
    });

    it('persists the FINAL hole, where Next opens the finish modal instead of incrementing', () => {
        startRound(9, 9);
        bindHoleNav();
        loadHole();
        document.querySelector('.btn-grid-plus').click();
        document.querySelector('.btn-grid-plus').click();

        // Nothing after this can rescue hole 9 — Next never increments here.
        expect(snapshot().liveRoundGroups[0].scores[9]).toBe(2);
    });

    it('saves on pagehide — the event a backgrounded phone actually fires', () => {
        loadHole();
        localStorage.removeItem(KEY);

        window.dispatchEvent(new Event('pagehide'));

        expect(snapshot().activeRoundId).toBe('round_1000');
    });

    it('does not roll back a score saved by another tab when this tab reloads', () => {
        loadHole();
        const other = snapshot();
        other.liveRoundGroups[0].scores = { 1: 4 };
        localStorage.setItem(KEY, JSON.stringify(other));
        window.dispatchEvent(new Event('pagehide'));
        expect(snapshot()).toEqual(other);
    });

    it('opening a copy in a fresh tab does not publish intermediate states', () => {
        forgetRoundInMemory(); // A fresh tab has no live state. The round is still open.
        const spy = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem');
        try {
            expect(loadRoundState()).toBe(true);
            expect(spy).not.toHaveBeenCalled();
        } finally { spy.mockRestore(); }
    });

    it('does not hydrate a stale copy published after an explicit close', () => {
        const saved = localStorage.getItem(KEY);
        AppState.activeRoundId = null;
        localStorage.setItem(KEY, saved);
        expect(loadRoundState()).toBe(false);
        expect(AppState.activeRoundId).toBeNull();
    });

    it('never republishes an unchanged snapshot even if this tab still reads its old value', () => {
        loadHole();
        const spy = vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem');
        try {
            window.dispatchEvent(new Event('pagehide'));
            expect(spy).not.toHaveBeenCalled();
        } finally { spy.mockRestore(); }
    });

    it('saves when the tab goes hidden', () => {
        loadHole();
        localStorage.removeItem(KEY);
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

        document.dispatchEvent(new Event('visibilitychange'));

        expect(snapshot().activeRoundId).toBe('round_1000');
        vi.restoreAllMocks();
    });
});

describe('two live scorers', () => {
    beforeEach(() => {
        AppState.activeRoundId = null;
        localStorage.clear();
        document.body.innerHTML = '<div id="oc-group-scores"></div><p id="oc-score-change"></p>';
        startRound();
        loadHole();
    });

    it('a stale navigation cannot publish an old score before the storage event arrives', () => {
        const peer = snapshot();
        peer.liveRoundGroups[0].scores = { 1: 5 };
        localStorage.setItem(KEY, JSON.stringify(peer));
        AppState.currentHole = 2;
        expect(snapshot().liveRoundGroups[0].scores).toEqual({ 1: 5 });
        expect(AppState.liveRoundGroups[0].scores).toEqual({ 1: 5 });
    });

    it('repairs concurrent corrections to different pars without changing either cursor', () => {
        const peer = snapshot();
        AppState.currentCoursePars = [3, ...AppState.currentCoursePars.slice(1)];
        peer.currentCoursePars[1] = 5;
        peer.currentHole = 2;
        localStorage.setItem(KEY, JSON.stringify(peer));
        window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: JSON.stringify(peer) }));
        expect(AppState.currentCoursePars.slice(0, 2)).toEqual([3, 5]);
        expect(snapshot().currentCoursePars.slice(0, 2)).toEqual([3, 5]);
        expect(AppState.currentHole).toBe(1);
        expect(snapshot().currentHole).toBe(2);
    });

    it('repairs simultaneous writes on different holes even if neither read the other', () => {
        const peer = snapshot();
        document.querySelector('.btn-grid-par').click();
        peer.liveRoundGroups[0].scores = { 2: 3 };
        localStorage.setItem(KEY, JSON.stringify(peer));
        window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: JSON.stringify(peer) }));
        expect(snapshot().liveRoundGroups[0].scores).toEqual({ 1: 4, 2: 3 });
        expect(AppState.liveRoundGroups[0].scores).toEqual({ 1: 4, 2: 3 });
    });

    it.each([
        ['.mini-fw', { gir: true, putts: 2 }, { fwy: true }],
        ['.putt-plus', { fwy: false, gir: true }, { putts: 1 }],
        ['.mini-gir', { fwy: true, putts: 0 }, { gir: true }],
    ])('keeps independent statistics when %s beats the storage event', (button, remote, local) => {
        const peer = snapshot();
        peer.liveRoundGroups[0].simpleStats[1] = remote;
        localStorage.setItem(KEY, JSON.stringify(peer));
        document.querySelector(button).click();
        const expected = { ...remote, ...local };
        expect(snapshot().liveRoundGroups[0].simpleStats[1]).toEqual(expected);
        expect(AppState.liveRoundGroups[0].simpleStats[1]).toEqual(expected);
        expect(document.querySelector('.oc-putts-val').textContent).toContain(`${expected.putts} P`);
    });

    it('repairs racing stat writes, including a deleted auto flag and separate competition rules', () => {
        const player = AppState.liveRoundGroups[0];
        AppState.liveRoundGroups = [{ ...player, simpleStats: { 1: { fwy: true, fwyAuto: true } } }];
        const peer = snapshot();
        loadHole();
        document.querySelector('.mini-fw').click();
        AppState.liveRoundGroups = [{ ...AppState.liveRoundGroups[0], compStats: { 1: { Longest: 1 } } }];
        peer.liveRoundGroups[0].simpleStats[1].putts = 2;
        peer.liveRoundGroups[0].compStats[1] = { Nearest: 3 };
        localStorage.setItem(KEY, JSON.stringify(peer));
        window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: JSON.stringify(peer) }));
        for (const card of [snapshot(), AppState]) {
            expect(card.liveRoundGroups[0].simpleStats[1]).toEqual({ fwy: false, putts: 2 });
            expect(card.liveRoundGroups[0].compStats[1]).toEqual({ Longest: 1, Nearest: 3 });
        }
    });

    it('takes the last stored score on a tie and ignores delayed events and foreign rosters', () => {
        document.querySelector('.btn-grid-par').click();
        const stale = localStorage.getItem(KEY);
        const peer = snapshot();
        peer.liveRoundGroups[0].scores = { 1: 3 };
        localStorage.setItem(KEY, JSON.stringify(peer));
        window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: stale }));
        expect(document.querySelector('.oc-score-value').textContent).toBe('3');
        peer.liveRoundGroups[0].uid = 'stranger';
        localStorage.setItem(KEY, JSON.stringify(peer));
        window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: JSON.stringify(peer) }));
        expect(AppState.liveRoundGroups[0].uid).toBe('u1');
    });
});

it('a peer that missed the close event cannot resurrect an explicitly closed card on hide', () => {
    localStorage.clear();
    AppState.activeRoundId = null;
    startRound();
    localStorage.removeItem(KEY);
    localStorage.setItem('golf_last_closed_round', AppState.activeRoundId);
    window.dispatchEvent(new Event('pagehide'));
    expect(snapshot()).toBeNull();
});

describe('recovering confirmed shots across tabs', () => {
    const shot = (id, hole, shotNumber = 1) => ({
        id, uid: 'u1', roundId: 'round_1000', hole, shotNumber,
        lineActual: [{ x: 0, y: 0 }, { x: 7, y: 90 }],
    });
    const publish = (peer, notify = true) => {
        const newValue = JSON.stringify(peer);
        localStorage.setItem(KEY, newValue);
        if (notify) window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue }));
    };
    beforeEach(() => {
        AppState.activeRoundId = null;
        AppState.currentHoleShots = [];
        localStorage.clear();
        document.body.innerHTML = '<div id="oc-group-scores"></div>';
        startRound();
        loadHole();
    });

    it.each([true, false])('a putt preserves the peer’s full shot before reload (notified %s)', notify => {
        const drive = shot('tee', 1);
        publish({ ...snapshot(), currentHoleShots: [drive] }, notify);
        document.querySelector('.putt-plus').click();
        expect(snapshot().currentHoleShots).toEqual([drive]);
        expect(AppState.currentHoleShots).toEqual([drive]);
        forgetRoundInMemory();
        expect(loadRoundState()).toBe(true);
        expect(AppState.currentHoleShots).toEqual([drive]);
        expect(AppState.liveRoundGroups[0].simpleStats[1].putts).toBe(1);
    });

    it('repairs independent shots and keeps a later Undo when a stale tab writes', () => {
        const peer = snapshot();
        const tee = shot('tee', 1);
        const approach = shot('iron', 1, 2);
        AppState.currentHoleShots = [tee];
        publish({ ...peer, currentHoleShots: [approach] });
        expect(snapshot().currentHoleShots).toEqual([tee, approach]);
        const stale = snapshot();
        AppState.currentHoleShots = [tee];
        publish(stale);
        expect(snapshot().currentHoleShots).toEqual([tee]);
        expect(AppState.currentHoleShots).toEqual([tee]);
    });

    it('keeps the deletion revision when the peer missed both the shot and its Undo', () => {
        const before = snapshot();
        AppState.currentHoleShots = [shot('tee', 1)];
        const stale = snapshot();
        AppState.currentHoleShots = [];
        const afterUndo = snapshot();
        // Resume a tab from before the shot, then deliver the two disk writes out of order.
        publish(before, false);
        loadRoundState();
        publish(afterUndo);
        document.querySelector('.putt-plus').click();
        publish(stale);
        expect(snapshot().currentHoleShots).toEqual([]);
        expect(AppState.currentHoleShots).toEqual([]);
    });

    it('separates two holes on a racing write and restores both after reload', () => {
        const peer = snapshot();
        const drive = shot('first', 1);
        const next = shot('second', 2);
        AppState.currentHoleShots = [drive];
        publish({ ...peer, currentHole: 2, currentHoleShots: [next] });
        expect(snapshot().currentHole).toBe(2);
        expect(snapshot().currentHoleShots).toEqual([next]);
        expect(AppState.currentHoleShots).toEqual([drive]);
        document.querySelector('.putt-plus').click();
        forgetRoundInMemory();
        loadRoundState();
        for (const expected of [drive, next, drive]) {
            AppState.currentHole = expected.hole;
            loadHole();
            expect(AppState.currentHoleShots).toEqual([expected]);
            expect(snapshot().currentHoleShots).toEqual([expected]);
        }
    });
});
