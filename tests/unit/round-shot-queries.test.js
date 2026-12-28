// Review and Stat Analysis may list only the golfer's own shots; the rules refuse the rest.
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
    oc.bindReviewModal();
}
async function review() {
    $('btn-oc-review-round').click();
    await wait();
    return [...$('review-content').querySelectorAll('.card')].map(el => ({
        shots: [...el.querySelectorAll('details > div > div')].map(d => d.textContent.trim()),
    }));
}

describe('shot reads ask only for what the golfer may see', () => {
    const shots = [
        { uid: 'u1', roundId: 'r1', hole: 1, shotNumber: 1, club: 'Wedge', outcome: 'Fairway', shape: 'Draw' },
        { uid: 'pat', roundId: 'r1', hole: 1, shotNumber: 1, club: 'Driver', outcome: 'Rough', shape: 'Fade' },
        { uid: 'u1', roundId: 'r0', hole: 1, shotNumber: 1, club: 'Hybrid', outcome: 'Green' },
    ];

    it.each([
        ['a golfer sees their own', false, [['H19 S1: Wedge → Fairway'], []]],
        ['an admin sees only their own', true, [['H19 S1: Wedge → Fairway'], []]],
    ])('Review: %s shot history for this round', async (_name, admin, expected) => {
        cloud.shots = shots;
        window.currentUserIsAdmin = admin;
        await round([me(), player('pat', 'Pat', 10)]);
        expect((await review()).map(c => c.shots)).toEqual(expected);
    });

    it('Stat Analysis finishes instead of hanging', async () => {
        cloud.shots = shots;
        await round([me()]);
        await oc.runStatAnalysis().catch(() => {}); // the refusal used to escape here
        expect($('stat-analysis-results').textContent).toContain('Primary Shape: Draw');
        expect(cloud.analysis).toMatchObject({ holesPlayed: 9, shotShapeTendency: 'Draw' });
    });
});
