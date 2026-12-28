// Finish and Stat Analysis total the penalties from every hole, not just the last one.
// Shipped index.html, real course data and real scoring code; only Firebase is stubbed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const cloud = vi.hoisted(() => ({ shots: [], refuse: false, analysis: null }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => name), where: vi.fn((field, op, value) => ({ field, op, value })),
    query: vi.fn((name, ...filters) => ({ name, filters })),
    // As firestore.rules has it: a golfer may list only their own shots; an admin, anyone's.
    getDocs: vi.fn(async ({ name, filters }) => {
        const own = filters.some(f => f.field === 'uid' && f.value === 'u1');
        if (cloud.refuse || (name === 'shots' && !own && !window.currentUserIsAdmin)) throw new Error('permission-denied');
        const rows = cloud.shots.filter(s => filters.every(f => s[f.field] === f.value));
        return { docs: rows.map(s => ({ data: () => s })), forEach: fn => rows.forEach(s => fn({ data: () => s })) };
    }),
    getDoc: vi.fn(), addDoc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), writeBatch: vi.fn(),
    doc: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), serverTimestamp: vi.fn(), onSnapshot: vi.fn(() => () => {}),
}));
vi.mock('firebase/functions', () => ({
    httpsCallable: vi.fn(() => async payload => { cloud.analysis = payload; return { data: { answer: 'ok' } }; }),
}));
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
    Object.assign(cloud, { shots: [], refuse: false, analysis: null });
    window.currentUserIsAdmin = false;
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
async function finish() {
    oc.openFinishModal();
    await wait();
}

describe('penalties cover the whole round', () => {
    const shot = (hole, penalty, more) => ({ uid: 'u1', roundId: 'r1', hole, shotNumber: 1, penalty, ...more });
    beforeEach(() => {
        cloud.shots = [shot(1, 'OB/Lost Ball'), shot(2, 'Local Rule (Fairway Drop)'), shot(3, null),
            shot(4, 'Hazard Drop', { uid: 'pat' }), shot(5, 'Hazard Drop', { roundId: 'r0' }), shot(6, 'Hazard Drop', { planned: true })];
    });

    it('Finish keeps penalties from earlier holes, in strokes', async () => {
        await round([me()]);
        await finish();
        expect($('sum-total-pen').textContent).toBe('3');
    });

    it('Stat Analysis reads the same figure', async () => {
        await round([me()]);
        await oc.runStatAnalysis();
        expect(cloud.analysis.penalties).toBe(3);
    });

    it('shows none as 0, and a dash when the shots cannot be read', async () => {
        cloud.shots = [];
        await round([me()]);
        await finish();
        expect($('sum-total-pen').textContent).toBe('0');
        cloud.refuse = true;
        await finish();
        expect($('sum-total-shots').textContent).toBe('48');
        expect($('sum-total-pen').textContent).toBe('—');
    });

    it('never puts your penalties on a guest\'s summary', async () => {
        await round([player('guest_1', 'Jim', 10)]);
        await finish();
        expect($('sum-total-pen').textContent).toBe('—');
    });
});
