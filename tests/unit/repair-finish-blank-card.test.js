import '../helpers/enable-save-repair.js';
// Finish must not invite you to save a card on which somebody has no scores at all.
// Shipped index.html and real course data; Firebase is stubbed.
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
const OLD = 'Keperra - Old (1-18)', WEST9 = 'Keperra – West Course (9 holes)';
const END = 'Go back to add a score, or keep a draft.';
let AppState, COURSE_DATA, oc;

beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    cloud.writes = 0;
    Element.prototype.scrollIntoView = () => {};
    document.body.innerHTML = page.body.innerHTML;
    ({ AppState } = await import('../../src/state.js'));
    ({ COURSE_DATA } = await import('../../src/course-data.js'));
    oc = await import('../../src/oncourse.js');
    AppState.currentUser = { uid: 'u1' };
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

describe('a card with no scores at all', () => {
    it.each([
        ['yours', WEST9, [['u1', 'Check', []]], ['No scores entered.']],
        ['only zeros', WEST9, [['u1', 'Check', []]], ['No scores entered.'], { 1: 0, 2: 0 }],
        ['a guest alone', WEST9, [['g1', 'Jim', []]], ['Jim: no scores entered.']],
        ['a partner, yours complete', OLD, [['u1', 'Check', range(1, 18)], ['g1', 'Kim', []]], ['Kim: no scores entered.']],
        ['yours, a partner part-played', OLD, [['u1', 'Check', []], ['g1', 'Sam', without(9)]], ['No scores entered.', 'Sam: no score for hole 9.']],
    ])('%s: the neutral list only, whichever length is chosen', (_n, course, players, expected, zeros) => {
        finish(course, players);
        if (zeros) { AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({ ...p, scores: zeros })); oc.openFinishModal(); }
        expect(lines()).toEqual(expected);
        expect($('oc-save-plan').textContent).toContain('Draft on this phone only');
        expect($('oc-save-plan').textContent).toContain(players.at(-1)[1]);
        const before = $('oc-finish-holes').value;
        choose('18');
        expect(lines()).toEqual(expected);
        choose(before);
        expect(lines()).toEqual(expected);
        expect($('btn-oc-save-whs').disabled).toBe(false);
        expect(cloud.writes).toBe(0);
    });

    it('the invitation is back once everybody has a score', () => {
        expect(finish(WEST9, [['u1', 'Check', without(2, ...range(10, 18))], ['g1', 'Jim', []]])).not.toContain(END);
        AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => (p.uid === 'g1' ? { ...p, scores: { 1: 5 } } : p));
        oc.openFinishModal();
        expect(lines()).toEqual(['No score for hole 20.', 'Jim: no score for holes 20, 21, 22, 23, 24, 25, 26 and 27.', END]);
    });
});

it('the list element carries no style but the wrap a long name needs', () => {
    expect(['', 'overflow-wrap:anywhere;']).toContain($('oc-finish-unscored').getAttribute('style') ?? '');
});
