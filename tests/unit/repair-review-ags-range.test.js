import '../helpers/enable-save-repair.js';
import { savedRound, drafts, staged } from '../helpers/save-transaction.js';
// Review never shows an adjusted score the database refuses: firestore.rules takes 1 to 200.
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

/** The golfer's card: the same gross on every hole. */
async function start({ holes, dailyHandicap, gross, reloaded }) {
    const name = holes === 18 ? OLD : WEST;
    const t = COURSE_DATA[name]['Blue (Men)'];
    Object.assign(AppState, {
        currentRoundCourseName: name, currentRoundTee: 'Blue (Men)', currentCoursePars: [...t.pars], currentRoundHoles: holes,
        currentRoundRatings: { rating: t.rating, slope: t.slope, par: t.par, counting: true }, currentTrackingMode: 'simple',
        currentHoleShots: [], currentRoundStartHole: 1, currentHole: 1, currentRoundDate: '2026-12-28', activeRoundId: 'r1',
        liveRoundGroups: [{ uid: 'u1', name: 'Check', dailyHandicap, dailyHandicapHoles: holes,
            scores: Object.fromEntries(t.pars.map((_p, h) => [h + 1, gross])), compStats: {}, simpleStats: {} }],
    });
    $('oc-stat-par').value = reloaded ? '' : t.par;
    oc = await import('../../src/oncourse.js');
    oc.bindHoleNav(); oc.bindReviewModal(); oc.loadHole();
}

/** Open Review: the figure and every line under it. */
async function review() {
    $('btn-oc-review-round').click();
    await wait();
    const card = $('review-content').querySelector('.card');
    return [card.querySelector(':scope > div:nth-child(2) > div:last-child').lastElementChild.textContent.trim(),
        ...[...card.querySelectorAll(':scope > p')].map(p => p.textContent.trim())];
}
const choose = v => { $('oc-finish-holes').value = v; $('oc-finish-holes').dispatchEvent(new Event('change')); };
const shown = (ags, holes) => [String(ags), `Adjusted score: ${ags} if saved as ${holes} holes.`];
const refused = holes => ['—', `No adjusted score if saved as ${holes} holes: it must be from 1 to 200.`];

describe.each([['live', false], ['after a reload', true]])('Review and the range the database takes, %s', (_n, reloaded) => {
    it.each([
        // Calculated: 54 off scratch saved as a nine comes to 0.
        ['Keperra Old + North, 3s, DH 0, saved as 9', { holes: 18, dailyHandicap: 0, gross: 3 }, 54, 9, 0],
        // Fallback: the nine has no 18-hole stroke index, so Save keeps the gross.
        ['Keperra West, 23s, DH 10, saved as 18', { holes: 9, dailyHandicap: 10, gross: 23 }, 63, 18, 207],
    ])('%s: a dash and why, and Save retains the mismatched card as a draft', async (_name, round, own, other, sent) => {
        await start({ ...round, reloaded });
        expect(await review()).toEqual(shown(own, round.holes));
        oc.openFinishModal();
        choose(String(other));
        expect(await review()).toEqual(refused(other)); // Finish still open
        $('btn-oc-finish-close').click();
        expect(await review()).toEqual(refused(other));
        oc.openFinishModal();
        expect(await review()).toEqual(shown(own, round.holes)); // back to the default length
        choose(String(other));
        $('btn-oc-save-whs').click();
        await wait();
        expect(sent < 1 || sent > 200).toBe(true);
        expect(staged).not.toHaveBeenCalled();
        expect(drafts()).toEqual(AppState.liveRoundGroups);
        expect($('locker-room-msg').textContent).toBe('Draft kept on this phone');
    });

    it.each([[198, 22], [207, 23]])('West saved as 18, gross %i: only a figure up to 200 is shown', async (total, gross) => {
        await start({ holes: 9, dailyHandicap: 10, gross, reloaded });
        oc.openFinishModal();
        choose('18');
        expect(await review()).toEqual(total <= 200 ? shown(total, 18) : refused(18));
    });

    // One hole moves the total on to each edge of the range.
    it.each([[200, 24], [201, 25]])('West saved as 18, exactly %i', async (total, first) => {
        await start({ holes: 9, dailyHandicap: 10, gross: 22, reloaded });
        AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({ ...p, scores: { ...p.scores, 1: first } }));
        oc.openFinishModal();
        choose('18');
        expect(await review()).toEqual(total <= 200 ? shown(total, 18) : refused(18));
    });

    it.each([[0, 3], [1, 4]])('Old + North saved as 9, exactly %i', async (total, first) => {
        await start({ holes: 18, dailyHandicap: 0, gross: 3, reloaded });
        AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({ ...p, scores: { ...p.scores, 1: first } }));
        oc.openFinishModal();
        choose('9');
        expect(await review()).toEqual(total >= 1 ? shown(total, 9) : refused(9));
    });
});
