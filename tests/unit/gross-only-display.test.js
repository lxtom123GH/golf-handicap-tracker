// A card with no Daily Handicap, or a tee with no stroke index, has no Stableford
// points and no adjusted score. Review and Finish must show a dash, not 0 and 53.
// Shipped index.html, real course data and real scoring code; only Firebase is stubbed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createWebLocks } from '../../tests/helpers/web-locks.js';

const w = vi.hoisted(() => ({ whs: null, comp: null }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ _path: name })),
    query: vi.fn(c => c), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), onSnapshot: vi.fn(() => () => {}),
    serverTimestamp: vi.fn(() => 'TS'),
    doc: vi.fn((a, col, id) => (typeof col === 'string' ? { _path: `${col}/${id}`, id } : { _path: `${a?._path}/new`, id: 'new' })),
    getDoc: vi.fn(async () => ({ exists: () => true, data: () => ({ handicapIndex: 18 }) })),
    getDocs: vi.fn(async () => ({ forEach: () => {}, docs: [], size: 0 })),
    addDoc: vi.fn(async (ref, data) => { if (ref._path === 'comp_rounds') w.comp = data; return { id: 'c' }; }),
    setDoc: vi.fn(async (ref, data) => { if (ref._path.startsWith('whs_rounds')) w.whs = data; }),
    updateDoc: vi.fn(async () => {}), deleteDoc: vi.fn(async () => {}),
    writeBatch: vi.fn(() => ({ delete: vi.fn(), commit: vi.fn(async () => {}) })),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));
vi.mock('../../src/auth-v2.js', () => ({ setupAuthUI: vi.fn() }));

const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html');
page.querySelectorAll('script').forEach(s => s.remove());
const $ = id => document.getElementById(id);
const wait = (ms = 40) => new Promise(r => setTimeout(r, ms));
let AppState, COURSE_DATA;
// Each test loads a fresh app: drop the last one's window listeners and its round lock,
// or the next test hears two apps, or is refused Start and passes for the wrong reason.
const heard = [];
const listen = window.addEventListener.bind(window);
window.addEventListener = (...a) => { heard.push(a); listen(...a); };

beforeEach(async () => {
    heard.splice(0).forEach(a => window.removeEventListener(...a));
    Object.defineProperty(navigator, 'locks', { configurable: true, value: createWebLocks() });
    vi.resetModules();
    localStorage.clear();
    w.whs = w.comp = null;
    Element.prototype.scrollIntoView = () => {};
    window.alert = vi.fn(); window.confirm = vi.fn(() => true);
    document.body.innerHTML = page.body.innerHTML;
    ({ AppState } = await import('../../src/state.js'));
    ({ COURSE_DATA } = await import('../../src/course-data.js'));
    AppState.currentUser = { uid: 'u1', displayName: 'Check' };
    AppState.viewingPlayerId = 'u1';
});

/** Put a scored card in play the way Start Round leaves it. `scores` = {hole: gross}. */
async function card({ course, tee = 'Blue (Men)', dailyHandicap, scores, start = 1, comp = null, partners = [] }) {
    const t = COURSE_DATA[course][tee];
    Object.assign(AppState, {
        currentRoundCourseName: course, currentRoundTee: tee, currentCoursePars: [...t.pars], currentRoundHoles: t.pars.length,
        currentRoundRatings: { rating: t.rating, slope: t.slope, par: t.par, counting: true }, currentTrackingMode: 'simple',
        currentHoleShots: [], currentLiveCompId: comp, currentLiveCompRules: [], currentRoundDate: '2026-12-28',
        currentRoundStartHole: start, currentHole: start,
        liveRoundGroups: [{ uid: 'u1', name: 'Check', dailyHandicap, dailyHandicapHoles: t.pars.length, scores, compStats: {}, simpleStats: {} },
            ...partners.map((p, i) => ({ uid: `guest_${i}`, name: `Partner ${i}`, dailyHandicapHoles: t.pars.length, compStats: {}, simpleStats: {}, ...p }))],
    });
    AppState.activeRoundId = 'round_check';
    $('oc-stat-par').value = t.par; // filled at setup, read by Review
    const oc = await import('../../src/oncourse.js');
    oc.bindHoleNav(); oc.bindReviewModal(); oc.loadHole();
    return oc;
}
async function finishAndSave(oc) {
    oc.openFinishModal();
    $('btn-oc-save-whs').click();
    await wait();
}
const WEST = 'Keperra – West Course (9 holes)';
const HERITAGE = 'Virginia GC - Heritage Nine (19-27)'; // publishes no stroke index
const NO_DH = 'Gross only: no Daily Handicap.';
const NO_SI = 'Gross only: this tee has no stroke index.';
const from = (first, list) => Object.fromEntries(list.map((s, i) => [first + i, s]));
const WEST_48 = from(1, [6, 5, 5, 7, 6, 4, 5, 6, 4]);

/** What the golfer reads on each Review card, and on Finish. */
async function screens(options) {
    const oc = await card(options);
    $('btn-oc-review-round').click();
    await wait();
    const cards = [...$('review-content').querySelectorAll('.card')].map(el => {
        const [gross, pts, ags] = [...el.querySelectorAll(':scope > div:nth-child(2) > div')].map(d => d.lastElementChild.textContent.trim());
        return { gross, pts, ags, reason: el.querySelector('.review-gross-only')?.textContent ?? null,
            holePts: [...el.querySelectorAll('tbody tr')].map(r => r.children[4].textContent.trim()).join(' ').trim() };
    });
    oc.openFinishModal();
    const note = document.querySelector('.sum-points-note');
    return { oc, cards, shots: $('sum-total-shots').textContent.trim(), finish: $('sum-total-points').textContent.trim(),
        finishReason: note && !note.classList.contains('hidden') ? note.textContent : null };
}

describe('gross-only card on Review and Finish', () => {
    it.each([['null', null], ['missing', undefined]])('shows a dash and the reason, not points or an adjusted score (Daily Handicap %s)', async (_n, dailyHandicap) => {
        const s = await screens({ course: WEST, dailyHandicap, scores: WEST_48 });
        expect(s.cards).toEqual([{ gross: '48', pts: '—', ags: '—', reason: NO_DH, holePts: '' }]);
        expect(s).toMatchObject({ shots: '48', finish: '—', finishReason: NO_DH });
    });

    it('does the same when the tee has no stroke index', async () => {
        const s = await screens({ course: HERITAGE, dailyHandicap: 10, scores: WEST_48 });
        expect(s.cards).toEqual([{ gross: '48', pts: '—', ags: '—', reason: NO_SI, holePts: '' }]);
        expect(s).toMatchObject({ shots: '48', finish: '—', finishReason: NO_SI });
    });

    it('judges each partner card on its own handicap', async () => {
        const scored = { gross: '48', pts: '15', ags: '48', reason: null, holePts: '1 3 2 0 2 3 1 1 2' };
        const blank = { gross: '48', pts: '—', ags: '—', reason: NO_DH, holePts: '' };
        const mine = await screens({ course: WEST, dailyHandicap: 10, scores: WEST_48, partners: [{ dailyHandicap: null, scores: WEST_48 }] });
        expect(mine.cards).toEqual([scored, blank]);
        expect(mine).toMatchObject({ finish: '15', finishReason: null });
    });

    it('clears the Finish reason when the next round can be scored', async () => {
        const { oc, finishReason } = await screens({ course: WEST, dailyHandicap: null, scores: WEST_48 });
        expect(finishReason).toBe(NO_DH); // on screen first, so clearing it means something
        AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({ ...p, dailyHandicap: 10 }));
        oc.openFinishModal();
        expect($('sum-total-points').textContent).toBe('15');
        const visible = [...document.querySelectorAll('.sum-points-note')].filter(n => !n.classList.contains('hidden'));
        expect(visible).toHaveLength(0);
        expect(document.querySelectorAll('.sum-points-note')).toHaveLength(1);
    });
});

describe('controls: these pass before and after the change', () => {
    // Worked by hand for 48 on par 35: AGS = 35 + DH - (points - 18).
    it.each([[10, '15', '48'], [0, '6', '47'], [-2, '6', '45']])('Daily Handicap %i shows real figures', async (dailyHandicap, pts, ags) => {
        const s = await screens({ course: WEST, dailyHandicap, scores: WEST_48 });
        expect(s.cards[0]).toMatchObject({ gross: '48', pts, ags, reason: null });
        expect(s).toMatchObject({ finish: pts, finishReason: null });
    });

    it('a gross-only card still stores its gross, no points, and is excluded', async () => {
        const { oc } = await screens({ course: WEST, dailyHandicap: null, scores: WEST_48 });
        await finishAndSave(oc);
        expect(w.whs).toMatchObject({ totalGross: 48, adjustedGross: 48, totalStableford: null, notCounting: true });
    });
});
