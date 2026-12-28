// Review's adjusted score must not change when the round is reloaded.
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

/** A scored West nine in play. After a reload the setup form is blank, but the round is not. */
async function round(players, { reloaded = false } = {}) {
    const t = COURSE_DATA[WEST]['Blue (Men)'];
    Object.assign(AppState, {
        currentRoundCourseName: WEST, currentRoundTee: 'Blue (Men)', currentCoursePars: [...t.pars], currentRoundHoles: 9,
        currentRoundRatings: { rating: t.rating, slope: t.slope, par: t.par, counting: true }, currentTrackingMode: 'detailed',
        currentHoleShots: [], currentRoundStartHole: 1, currentHole: 9, liveRoundGroups: players, activeRoundId: 'r1',
    });
    $('oc-stat-par').value = reloaded ? '' : t.par;
    oc = await import('../../src/oncourse.js');
    oc.bindReviewModal();
}
async function review() {
    $('btn-oc-review-round').click();
    await wait();
    return [...$('review-content').querySelectorAll('.card')].map(el => ({
        ags: el.querySelector(':scope > div:nth-child(2) > div:last-child').lastElementChild.textContent.trim(),
    }));
}

describe('Review adjusted score', () => {
    // Worked by hand: 56 gross, with each hole capped at par + 2 + shots received.
    // DH 10 caps the 12 at 6. Scratch caps it at 5 and the 7 at 6. Plus 2 also gives a
    // shot back on indexes 8 and 9, so holes 7 and 8 lose one more each.
    const blowUp = { ...WEST_48, 9: 12 };

    it.each([[10, '50'], [0, '48'], [-2, '46']])('is the same before and after a reload, Daily Handicap %i', async (dh, ags) => {
        await round([me(dh, blowUp)]);
        expect((await review())[0].ags).toBe(ags);
        await round([me(dh, blowUp)], { reloaded: true });
        $('review-content').innerHTML = '';
        expect((await review())[0].ags).toBe(ags);
    });
});
