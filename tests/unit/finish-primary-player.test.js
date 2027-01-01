// Finish sums up the card you are marking, even when it is a guest's, and says so.
// Shipped index.html, real course data and real scoring code; only Firebase is stubbed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => name), where: vi.fn((field, op, value) => ({ field, op, value })),
    query: vi.fn((name, ...filters) => ({ name, filters })),
    getDocs: vi.fn(async () => ({ docs: [], forEach: () => {} })),
    getDoc: vi.fn(), addDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), writeBatch: vi.fn(),
    doc: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), serverTimestamp: vi.fn(), onSnapshot: vi.fn(() => () => {}),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));
vi.mock('../../src/auth-v2.js', () => ({ setupAuthUI: vi.fn() }));

const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html');
page.querySelectorAll('script').forEach(s => s.remove());
const $ = id => document.getElementById(id);
const wait = (ms = 20) => new Promise(r => setTimeout(r, ms));
const WEST = 'Keperra – West Course (9 holes)';
const WEST_48 = Object.fromEntries([6, 5, 5, 7, 6, 4, 5, 6, 4].map((s, i) => [i + 1, s]));
let AppState, COURSE_DATA, oc;

beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    Element.prototype.scrollIntoView = () => {};
    document.body.innerHTML = page.body.innerHTML;
    ({ AppState } = await import('../../src/state.js'));
    ({ COURSE_DATA } = await import('../../src/course-data.js'));
    AppState.currentUser = { uid: 'u1' };
});

const player = (uid, name, dailyHandicap, scores = WEST_48) =>
    ({ uid, name, dailyHandicap, dailyHandicapHoles: 9, scores, compStats: {}, simpleStats: {} });
const me = (dailyHandicap = 10, scores) => player('u1', 'Check', dailyHandicap, scores);

/** A scored West nine in play. */
async function round(players) {
    const t = COURSE_DATA[WEST]['Blue (Men)'];
    Object.assign(AppState, {
        currentRoundCourseName: WEST, currentRoundTee: 'Blue (Men)', currentCoursePars: [...t.pars], currentRoundHoles: 9,
        currentRoundRatings: { rating: t.rating, slope: t.slope, par: t.par, counting: true }, currentTrackingMode: 'detailed',
        currentHoleShots: [], currentRoundStartHole: 1, currentHole: 9, liveRoundGroups: players, activeRoundId: 'r1',
    });
    $('oc-stat-par').value = t.par;
    oc = await import('../../src/oncourse.js');
}
const shown = selector => {
    const el = document.querySelector(selector);
    return el && !el.classList.contains('hidden') ? el.textContent : null;
};
async function finish() {
    oc.openFinishModal();
    await wait();
    return { shots: $('sum-total-shots').textContent, points: $('sum-total-points').textContent,
        whose: shown('.sum-player-note'), reason: shown('.sum-points-note') };
}

describe('Finish sums up the primary card', () => {
    it.each([
        [null, '—', 'Gross only: no Daily Handicap.'],
        [10, '15', null],
    ])('guest Jim alone, Daily Handicap %s', async (dh, points, reason) => {
        await round([player('guest_1', 'Jim', dh)]);
        expect(await finish()).toEqual({ shots: '48', points, whose: 'Summary for Jim', reason });
    });

    it('is still yours, unnamed, when you are on the card in any position', async () => {
        await round([player('guest_1', 'Jim', null, { ...WEST_48, 9: 9 }), me()]);
        expect(await finish()).toEqual({ shots: '48', points: '15', whose: null, reason: null });
    });

    it('drops the name when the next round is your own', async () => {
        await round([player('guest_1', 'Jim', 10)]);
        expect((await finish()).whose).toBe('Summary for Jim');
        AppState.liveRoundGroups = [me()];
        expect((await finish()).whose).toBeNull();
    });
});
