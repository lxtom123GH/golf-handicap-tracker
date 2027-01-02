import '../helpers/enable-save-repair.js';
// Finish lists the holes with no score. It informs only: the choice, the save and the
// existing warning are untouched. Shipped index.html and real course data; Firebase is stubbed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const cloud = vi.hoisted(() => ({ writes: 0 }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), doc: vi.fn(() => ({})),
    onSnapshot: vi.fn(() => () => {}), serverTimestamp: vi.fn(), getDoc: vi.fn(async () => ({ exists: () => false })),
    getDocs: vi.fn(async () => ({ docs: [], forEach: () => {} })), updateDoc: vi.fn(), deleteDoc: vi.fn(), writeBatch: vi.fn(),
    addDoc: vi.fn(async () => { cloud.writes++; }), setDoc: vi.fn(async () => { cloud.writes++; }),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));
vi.mock('../../src/auth-v2.js', () => ({ setupAuthUI: vi.fn() }));

const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html');
page.querySelectorAll('script').forEach(s => s.remove());
const $ = id => document.getElementById(id);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const scores = holes => Object.fromEntries(holes.map(h => [h, 5]));
const without = (...gaps) => range(1, 18).filter(h => !gaps.includes(h));
const OLD = 'Keperra - Old (1-18)', WEST18 = 'Keperra - West (19-9)', WEST9 = 'Keperra – West Course (9 holes)';
const END = 'Go back to add a score, or keep a draft.';
let AppState, COURSE_DATA, oc, unscoredHoles;

beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    cloud.writes = 0;
    Element.prototype.scrollIntoView = () => {};
    document.body.innerHTML = page.body.innerHTML;
    ({ AppState } = await import('../../src/state.js'));
    ({ COURSE_DATA } = await import('../../src/course-data.js'));
    ({ unscoredHoles } = await import('../../src/finish-holes.js'));
    oc = await import('../../src/oncourse.js');
    AppState.currentUser = { uid: 'u1' };
});

describe('unscoredHoles', () => {
    const on = (holes, chosen, { roundHoles = 18, startHole = 1 } = {}) => unscoredHoles(scores(holes), { roundHoles, startHole, chosen });

    it('18 of 18: every hole with no score, blank or zero', () => {
        expect(on(without(12, 15), 18)).toEqual([12, 15]);
        expect(unscoredHoles({ ...scores(range(1, 18)), 4: 0 }, { roundHoles: 18, startHole: 1, chosen: 18 })).toEqual([4]);
        expect(on(range(1, 18), 18)).toEqual([]);
    });
    it('is in play order from the start hole', () => {
        expect(on(without(2, 9, 10, 17), 18, { startHole: 10 })).toEqual([10, 17, 2, 9]);
    });
    it('a nine never invents holes 10 to 18', () => {
        for (const chosen of [9, 18]) expect(on([1, 2, 3, 4, 5, 6, 8], chosen, { roundHoles: 9 })).toEqual([7, 9]);
    });
    it('nine chosen on an 18: nothing once nine are scored', () => {
        expect(on(range(1, 9), 9)).toEqual([]);
        expect(on(range(3, 14), 9)).toEqual([]);
    });
    it('nine chosen on an 18: the gaps of the nine that was played, else unknown', () => {
        expect(on([1, 2, 3, 5, 6, 7, 8, 9], 9)).toEqual([4]);
        expect(on(range(10, 17), 9)).toEqual([18]);
        expect(on(range(10, 17), 9, { startHole: 10 })).toEqual([18]);
        expect(on([...range(1, 7), 10], 9)).toBeNull();
        // Start on 5: the first nine in play order is 5 to 13.
        expect(on(range(5, 12), 9, { startHole: 5 })).toEqual([13]);
        expect(on([], 9)).toBeNull();
    });
});

/** Open Finish on a round in play and return the list's lines. */
function finish(course, players, { startHole = 1 } = {}) {
    const t = COURSE_DATA[course]['Blue (Men)'] || Object.values(COURSE_DATA[course])[0];
    Object.assign(AppState, {
        currentRoundCourseName: course, currentRoundTee: Object.keys(COURSE_DATA[course]).find(k => COURSE_DATA[course][k] === t),
        currentCoursePars: [...t.pars], currentRoundHoles: t.pars.length, currentTrackingMode: 'simple', currentHoleShots: [],
        currentRoundRatings: { rating: t.rating, slope: t.slope, par: t.par, counting: true },
        currentRoundStartHole: startHole, currentHole: startHole, activeRoundId: 'r1',
        liveRoundGroups: players.map(([uid, name, holes]) => ({ uid, name, dailyHandicap: 10, dailyHandicapHoles: t.pars.length,
            scores: scores(holes), compStats: {}, simpleStats: {} })),
    });
    oc.openFinishModal();
    return lines();
}
const lines = () => ($('oc-finish-unscored').classList.contains('hidden') ? [] : [...$('oc-finish-unscored').children].map(e => e.textContent));
const choose = v => { $('oc-finish-holes').value = v; $('oc-finish-holes').dispatchEvent(new Event('change')); };

describe('the list on Finish', () => {
    it('names everyone but the golfer, in card order, and says it once', () => {
        const players = kim => [['u1', 'Check', without(12, 15, 16)], ['g1', 'Sam', without(9)], ['g2', 'Jo', range(1, 18)], ['g3', 'Kim', kim]];
        // Kim is blank: neutral wording only, no invitation to save.
        expect(finish(OLD, players([]))).toEqual(['No score for holes 12, 15 and 16.', 'Sam: no score for hole 9.', 'Kim: no scores entered.']);
        expect(finish(OLD, players(without(3)))).toEqual(['No score for holes 12, 15 and 16.', 'Sam: no score for hole 9.', 'Kim: no score for hole 3.', END]);
    });
    it('a complete card shows nothing', () => {
        expect(finish(WEST9, [['u1', 'Check', range(1, 9)]])).toEqual([]);
    });
    it('your own blank card, and a guest-only card', () => {
        expect(finish(WEST9, [['u1', 'Check', []]])).toEqual(['No scores entered.']);
        expect(finish(WEST9, [['g1', 'Jim', range(1, 8)]])).toEqual(['Jim: no score for hole 27.', END]);
    });
    it('uses the numbers on the tee signs, and Sandgate twice round does not repeat one', () => {
        expect(finish(WEST18, [['u1', 'Check', without(2, 10)]])[0]).toBe('No score for holes 20 and 1.');
        expect(finish('Sandgate GC (1-18)', [['u1', 'Check', without(2, 11)]])[0]).toBe('No score for holes 2 and 11.');
    });
    it('lists in play order when the round started on 10', () => {
        expect(finish(OLD, [['u1', 'Check', without(2, 17)]], { startHole: 10 })[0]).toBe('No score for holes 17 and 2.');
    });
    it('follows the 9/18 choice, using the hole count Save uses for a partner', () => {
        const players = [['u1', 'Check', range(1, 9)], ['g1', 'Sam', range(1, 17)]];
        expect(finish(OLD, players)).toEqual(['Sam: no score for hole 18.', END]);
        choose('18');
        expect(lines()).toEqual(['No score for holes 10, 11, 12, 13, 14, 15, 16, 17 and 18.', 'Sam: no score for hole 18.', END]);
        choose('9');
        expect(lines()).toEqual(['Sam: no score for hole 18.', END]);
    });
    it('gives no hole numbers when the nine is unclear', () => {
        expect(finish(OLD, [['u1', 'Check', [...range(1, 7), 10]]])).toEqual(['Some holes have no score.', END]);
    });
    it('refreshes after a hole edit, without touching the choice', () => {
        expect(finish(OLD, [['u1', 'Check', without(12)]])[0]).toBe('No score for hole 12.');
        oc.openHoleEditor(12);
        window.adjustEditorField('score', 4);
        oc.saveHoleEdits();
        expect(lines()).toEqual([]);
        expect($('oc-finish-holes').value).toBe('18');
    });
    it('shows a name as text, never markup', () => {
        const name = '<img src=x onerror=alert(1)>';
        expect(finish(WEST9, [['g1', name, range(1, 8)]])[0]).toBe(`${name}: no score for hole 27.`);
        expect($('oc-finish-unscored').querySelector('img')).toBeNull();
    });
    it('leaves the old warning, the Save button and the cloud alone, and copes without its element', () => {
        finish(OLD, [['u1', 'Check', range(1, 8)]]);
        expect($('oc-finish-holes-warn').textContent).toBe("You scored 8 holes but chose 9. Nine holes off an 18-hole tee won't count in your index.");
        expect($('btn-oc-save-whs').disabled).toBe(false);
        expect(cloud.writes).toBe(0);
        $('oc-finish-unscored').remove();
        expect(() => oc.openFinishModal()).not.toThrow();
    });
});
