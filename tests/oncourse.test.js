import { describe, it, expect, beforeEach, vi } from 'vitest';

import { AppState } from '../src/state.js';
import { bindHoleNav, loadHole, parForHolesPlayed } from '../src/oncourse.js';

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
