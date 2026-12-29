import '../helpers/enable-save-repair.js';
import { savedRound, drafts, staged } from '../helpers/save-transaction.js';
// Review says which length its adjusted score is for, and follows the 9/18 choice at Finish.
// Shipped index.html, real course data and the real save; only Firebase is stubbed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../src/firebase-config.js', () => ({ db: { app: { options: { projectId: 'demo-golf-tracker' } } }, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ path: name })), query: vi.fn(c => c), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
    onSnapshot: vi.fn(() => () => {}), serverTimestamp: vi.fn(() => 'TS'),
    doc: vi.fn((_db, col, id) => ({ path: col, id })),
    getDoc: vi.fn(async () => ({ exists: () => false })), getDocs: vi.fn(async () => ({ docs: [], forEach: () => {} })),
    addDoc: vi.fn(async () => ({ id: 'c' })), updateDoc: vi.fn(), deleteDoc: vi.fn(), writeBatch: vi.fn(),
    setDoc: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));
vi.mock('../../src/auth-v2.js', () => ({ setupAuthUI: vi.fn() }));

const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html');
page.querySelectorAll('script').forEach(s => s.remove());
const $ = id => document.getElementById(id);
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
const OLD = 'Keperra - Old (1-18)', WEST = 'Keperra – West Course (9 holes)';
let AppState, COURSE_DATA, oc;

beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    Element.prototype.scrollIntoView = () => {};
    window.alert = vi.fn();
    document.body.innerHTML = page.body.innerHTML;
    ({ AppState } = await import('../../src/state.js'));
    ({ COURSE_DATA } = await import('../../src/course-data.js'));
    await import('../../src/persistence.js');
    AppState.currentUser = { uid: 'u1' };
});

/** `counts` = how many holes each player scored, one over par on each. First is the golfer, the rest guests. */
async function start(counts, { reloaded = false, holes = 18, dailyHandicap = 5 } = {}) {
    const name = holes === 18 ? OLD : WEST;
    const t = COURSE_DATA[name]['Blue (Men)'];
    Object.assign(AppState, {
        currentRoundCourseName: name, currentRoundTee: 'Blue (Men)', currentCoursePars: [...t.pars], currentRoundHoles: holes,
        currentRoundRatings: { rating: t.rating, slope: t.slope, par: t.par, counting: true }, currentTrackingMode: 'simple',
        currentHoleShots: [], currentRoundStartHole: 1, currentHole: 1, currentRoundDate: '2026-12-28', activeRoundId: 'r1',
        liveRoundGroups: counts.map((n, i) => ({ uid: i ? `guest_${i}` : 'u1', name: `P${i}`, dailyHandicap, dailyHandicapHoles: holes,
            scores: Object.fromEntries(t.pars.slice(0, n).map((p, h) => [h + 1, p + 1])), compStats: {}, simpleStats: {} })),
    });
    $('oc-stat-par').value = reloaded ? '' : t.par;
    oc = await import('../../src/oncourse.js');
    oc.bindHoleNav(); oc.bindReviewModal(); oc.loadHole();
}

/** Open Review; the figure and the line that says which length it is for, per card. */
async function review() {
    $('btn-oc-review-round').click();
    await wait();
    return [...$('review-content').querySelectorAll('.card')].map(el => ({
        ags: el.querySelector(':scope > div:nth-child(2) > div:last-child').lastElementChild.textContent.trim(),
        length: el.querySelector('.review-ags-length')?.textContent.trim() ?? null,
    }));
}
const choose = v => { $('oc-finish-holes').value = v; $('oc-finish-holes').dispatchEvent(new Event('change')); };
const back = () => $('btn-oc-finish-close').click();
const card = (ags, holes) => ({ ags: String(ags), length: `Adjusted score: ${ags} if saved as ${holes} holes.` });
async function save() {
    $('btn-oc-save-whs').click();
    await wait();
    return AppState.liveRoundGroups.map(p => savedRound(p.uid)?.adjustedGross);
}

describe.each([['live', false], ['after a reload', true]])('Review says which length the adjusted score is for, %s', (_n, reloaded) => {
    it.each([[18, 9], [9, 18]])('a complete %i, selecting %i instead keeps the draft', async (holes, other) => {
        await start([holes], { reloaded, holes });
        // A blow-up hole, so the gross is not the adjusted score.
        AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({ ...p, scores: { ...p.scores, 1: 12 } }));
        const [own] = await review();
        expect(own).toEqual(card(own.ags, holes));
        oc.openFinishModal();
        expect(await review()).toEqual([own]);
        choose(String(other));
        const [changed] = await review(); // Finish still open
        expect(changed).toEqual(card(changed.ags, other));
        expect(changed.ags).not.toBe(own.ags);
        back();
        expect(await review()).toEqual([changed]); // cancelled: still the last choice
        oc.openFinishModal(); // opening Finish goes back to the default length
        expect(await review()).toEqual([own]);
        choose(String(other));
        expect(await save()).toEqual([undefined]);
        expect(staged).not.toHaveBeenCalled();
        expect(drafts()).toEqual(AppState.liveRoundGroups);
        expect($('locker-room-msg').textContent).toBe('Draft kept on this phone');
    });

    it.each([[18, 5], [18, 0], [18, -2], [9, 5]])('a complete %i left alone, Daily Handicap %i', async (holes, dailyHandicap) => {
        await start([holes], { reloaded, holes, dailyHandicap });
        const shown = await review();
        oc.openFinishModal();
        const [stored] = await save();
        expect(shown).toEqual([card(stored, holes)]);
    });

    it.each([['9'], ['18']])('only a complete partner 18 is saved past nine when you choose %s', async choice => {
        await start([18, 18, 14, 9], { reloaded });
        oc.openFinishModal();
        choose(choice);
        const shown = await review();
        const stored = await save();
        expect(stored).toEqual(choice === '9' ? [undefined, 90, undefined, 50] : [90, 90, undefined, undefined]);
        const omitted = choice === '9' ? [0, 2] : [2, 3];
        expect(drafts()).toEqual(expect.arrayContaining(omitted.map(i => AppState.liveRoundGroups[i])));
        expect(drafts()).toHaveLength(2);
        expect(shown).toEqual([card(choice === '9' ? 36 : 90, choice), card(stored[1], 18),
            card(90, 18), { ags: '—', length: null }]);
    });
});

it('a part-played card stays a dash whatever is chosen', async () => {
    await start([14]);
    oc.openFinishModal();
    for (const v of ['9', '18']) {
        choose(v);
        expect(await review()).toEqual([{ ags: '—', length: null }]);
    }
});

it('a gross-only card stays a dash whatever is chosen', async () => {
    await start([18], { dailyHandicap: null });
    oc.openFinishModal();
    for (const v of ['9', '18']) {
        choose(v);
        expect(await review()).toEqual([{ ags: '—', length: null }]);
    }
});

it('looking at Finish at the turn is not a choice: the finished 18 is still an 18', async () => {
    await start([9]);
    oc.openFinishModal();
    expect($('oc-finish-holes').value).toBe('9');
    back();
    await start([18]);
    const [shown] = await review();
    expect(shown).toEqual(card(shown.ags, 18));
});

it('a choice made in one round does not follow you into the next', async () => {
    await start([18]);
    oc.openFinishModal();
    choose('9');
    back();
    AppState.activeRoundId = 'r2';
    const [shown] = await review();
    expect(shown).toEqual(card(shown.ags, 18));
});
