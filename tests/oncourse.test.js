import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { AppState } from '../src/state.js';
import { bindHoleNav, loadHole, parForHolesPlayed } from '../src/oncourse.js';
import { quickLogReady, quickLogWanted, startNewShotInput } from '../src/modules/score-input.js';

vi.mock('../src/modules/score-input.js', () => ({
    refreshTrackButtonLabel: vi.fn(),
    quickLogWanted: vi.fn(),
    quickLogReady: vi.fn(),
    startNewShotInput: vi.fn(),
}));

vi.mock('../src/firebase-config.js', () => ({
    db: {},
    auth: {},
    functions: {}
}));

vi.mock('firebase/firestore', () => ({
    collection: vi.fn(),
    query: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    onSnapshot: vi.fn(),
    addDoc: vi.fn(),
    serverTimestamp: vi.fn(),
    setDoc: vi.fn(),
    doc: vi.fn(),
    updateDoc: vi.fn(),
    getDoc: vi.fn(),
    getDocs: vi.fn(),
    writeBatch: vi.fn(),
    deleteDoc: vi.fn()
}));

vi.mock('firebase/functions', () => ({
    httpsCallable: vi.fn()
}));

vi.mock('../src/ui.js', () => ({
    UI: {
        ocTeeSelect: null,
        ocAddedPlayersList: null
    }
}));

// Keep the real stroke-index validation and handicap arithmetic.
vi.mock('../src/course-data.js', async importOriginal => ({
    ...await importOriginal(),
    COURSE_DATA: {
        Test: { Blue: { strokeIndex: [4, 2, 3, 5, 6, 7, 8, 1, 9] } },
    },
}));

const select = selector => document.querySelector(selector);
const player = (uid, scores = {}, dailyHandicap = 0) => ({
    uid, name: uid, scores, dailyHandicap, simpleStats: {},
});

beforeEach(() => {
    document.body.innerHTML = `
        <div id="oc-hole-display"></div>
        <div id="oc-par-display"></div>
        <select id="oc-par-select"><option>3</option><option>4</option><option>5</option></select>
        <div id="oc-group-scores"></div>
        <button id="btn-oc-prev-hole"></button>
        <button id="btn-oc-next-hole"></button>
    `;
    Object.assign(AppState, {
        currentUser: { uid: 'me' },
        currentRoundCourseName: 'Test', currentRoundTee: 'Blue',
        currentCoursePars: [4, 4, 3, 4, 5, 4, 4, 5, 3],
        currentRoundHoles: 9, currentRoundStartHole: 1, currentHole: 1,
        currentTrackingMode: 'simple', currentHoleShots: [],
        liveRoundGroups: [player('me')],
    });
});

describe('On-course par', () => {
    it.each([[5, 72], [4, 71]])('uses the fifth hole par of %i on a par %i layout', (par, total) => {
        AppState.currentRoundHoles = 18;
        AppState.currentCoursePars = [
            4, 4, 3, 4, par, 4, 3, 5, 4,
            4, 4, 3, 4, 4, 5, 3, 4, 5,
        ];
        AppState.currentHole = 5;
        loadHole();

        expect(select('#oc-hole-display').textContent).toBe('Hole 5');
        expect(select('#oc-par-display').textContent).toBe(`Par ${par}`);
        expect(select('#oc-par-select').value).toBe(String(par));
        // A stale tee total must not override the per-hole pars.
        expect(parForHolesPlayed(70, 18)).toBe(total);
    });

    it('returns both par controls to four when the next hole has no recorded par', () => {
        AppState.currentCoursePars = [3];
        loadHole();
        expect(select('#oc-par-select').value).toBe('3');
        AppState.currentHole = 2;
        loadHole();
        expect(select('#oc-par-select').value).toBe('4');
        expect(select('#oc-par-display').textContent).toBe('Par 4');
    });

    it('counts each scored hole once for a nine spanning the end of an eighteen', () => {
        AppState.currentRoundHoles = 18;
        AppState.currentCoursePars = [...Array(9).fill(4), ...Array(9).fill(5)];
        expect(parForHolesPlayed(81, 9, [16, 17, 18, 1, 2, 3, 4, 5, 6, 16])).toBe(39);
    });
});

describe('Group score cards', () => {
    it('totals gross and Stableford in play order through the current hole for each player', () => {
        AppState.currentRoundStartHole = 8;
        AppState.liveRoundGroups = [
            player('guest', { 8: 5, 9: 5, 1: 4, 2: 3 }, 10),
            player('me', { 8: 6, 9: 3, 1: 4, 2: 4 }),
        ];
        bindHoleNav();
        loadHole();

        // Played 8, 9, 1. The guest receives two strokes on 8 (SI 1) and one elsewhere.
        const totals = () => [...document.querySelectorAll('.oc-card-total')].map(card =>
            [...card.querySelectorAll('.oc-card-num')].map(el => Number(el.textContent)));
        expect(select('.is-primary .oc-card-name').textContent).toBe('me');
        expect(totals()).toEqual([[14, 8], [13, 5]]);
        select('#btn-oc-prev-hole').click();
        expect(totals()).toEqual([[10, 5], [9, 3]]);
        select('.is-primary .btn-grid-plus').click();
        select('#btn-oc-next-hole').click();
        expect(totals()).toEqual([[14, 8], [14, 4]]);
    });

    it('keeps the first guest on the main card when the signed-in player sits out', () => {
        AppState.liveRoundGroups = [player('guest A'), player('guest B')];
        loadHole();
        expect(document.querySelectorAll('.is-primary')).toHaveLength(1);
        expect(select('.is-primary .oc-card-name').textContent).toBe('guest A');
        select('.is-primary .btn-grid-plus').click();
        expect(AppState.liveRoundGroups.map(p => p.scores)).toEqual([{ 1: 1 }, {}]);
    });
});

describe('Hole navigation', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
        document.body.classList.remove('active-wizard-mode');
    });

    it('keeps shots through score changes and a cancelled skip, then clears them on moving on', () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
        bindHoleNav();
        loadHole();
        AppState.currentHoleShots = [{ id: 'drive', hole: 1 }];
        select('.btn-grid-plus').click();
        select('.btn-grid-minus').click();
        select('#btn-oc-next-hole').click();
        expect(confirm).toHaveBeenCalledOnce();
        expect(AppState.currentHole).toBe(1);
        expect(AppState.currentHoleShots).toEqual([{ id: 'drive', hole: 1 }]);

        select('#btn-oc-next-hole').click();
        expect(AppState.currentHole).toBe(2);
        expect(AppState.currentHoleShots).toEqual([]);
        expect(startNewShotInput).not.toHaveBeenCalled();
    });

    it('accepts a guest score and only prompts to finish on the last blank hole in play order', () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
        AppState.currentRoundStartHole = 3;
        AppState.liveRoundGroups = [player('me'), player('guest', { 1: 4 })];
        bindHoleNav();
        loadHole();
        select('#btn-oc-next-hole').click();
        expect(confirm).not.toHaveBeenCalled();
        expect(AppState.currentHole).toBe(2);
        select('#btn-oc-next-hole').click();
        expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/hole 2.*finish/i));
        expect(AppState.currentHole).toBe(2);
    });

    it('only navigates once for a sideways swipe on the hub after rebinding', () => {
        document.body.insertAdjacentHTML('beforeend',
            '<div id="oncourse-hub"><button><span>Score</span></button></div>');
        AppState.liveRoundGroups = [player('me', { 1: 4, 2: 5 })];
        bindHoleNav();
        bindHoleNav();
        loadHole();
        const hub = select('#oncourse-hub');
        function swipe(target, dx, dy) {
            target.dispatchEvent(new TouchEvent('touchstart', {
                bubbles: true, touches: [{ clientX: 150, clientY: 150 }],
            }));
            target.dispatchEvent(new TouchEvent('touchend', {
                bubbles: true, changedTouches: [{ clientX: 150 + dx, clientY: 150 + dy }],
            }));
        }
        swipe(hub.querySelector('span'), -100, 0);
        swipe(hub, -69, 0);
        swipe(hub, -100, 61);
        expect(AppState.currentHole).toBe(1);
        swipe(hub, -100, 10);
        expect(AppState.currentHole).toBe(2);
        swipe(hub, 100, 0);
        expect(AppState.currentHole).toBe(1);
    });

    it('opens the wizard once on the next detailed hole when map logging is off', () => {
        AppState.currentTrackingMode = 'detailed';
        AppState.liveRoundGroups = [player('me', { 1: 4 })];
        quickLogWanted.mockReturnValueOnce(false);
        bindHoleNav();
        bindHoleNav();
        loadHole();
        select('#btn-oc-next-hole').click();
        expect(AppState.currentHole).toBe(2);
        expect(startNewShotInput).toHaveBeenCalledOnce();
        expect(quickLogReady).not.toHaveBeenCalled();
    });

    it.each([
        ['the new hole has no map', false, () => {}, 1],
        ['the map is ready', true, () => {}, 0],
        ['the player went back', false, () => select('#btn-oc-prev-hole').click(), 0],
        ['a shot was logged', false, () => { AppState.currentHoleShots = [{ id: 'drive', hole: 2 }]; }, 0],
        ['the wizard is already open', false, () => document.body.classList.add('active-wizard-mode'), 0],
    ])('handles a delayed map check when %s', async (_, mapped, whileWaiting, expectedOpens) => {
        AppState.currentTrackingMode = 'detailed';
        AppState.liveRoundGroups = [player('me', { 1: 4 })];
        const map = Promise.withResolvers();
        quickLogWanted.mockReturnValueOnce(true);
        quickLogReady.mockReturnValueOnce(map.promise);
        bindHoleNav();
        loadHole();
        select('#btn-oc-next-hole').click();
        await vi.waitFor(() => expect(quickLogReady).toHaveBeenCalledOnce());
        expect(AppState.currentHole).toBe(2);
        expect(startNewShotInput).not.toHaveBeenCalled();

        whileWaiting();
        map.resolve(mapped);
        // Let the navigation handler consume the map result before checking for no calls.
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(startNewShotInput).toHaveBeenCalledTimes(expectedOpens);
    });
});
