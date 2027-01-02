import '../helpers/enable-save-repair.js';
import { savedRound, drafts, staged } from '../helpers/save-transaction.js';
// Review may show an adjusted score only when it is the one Save would store.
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
const NOTE = 'No adjusted score yet: it depends on the holes you confirm at Finish.';
let AppState, COURSE_DATA, course;

beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    Element.prototype.scrollIntoView = () => {};
    window.alert = vi.fn();
    document.body.innerHTML = page.body.innerHTML;
    ({ AppState } = await import('../../src/state.js'));
    ({ COURSE_DATA } = await import('../../src/course-data.js'));
    course = 'Keperra - Old (1-18)';
    await import('../../src/persistence.js');
    AppState.currentUser = { uid: 'u1' };
});

/** `counts` = how many holes each player scored, one over par on each. First is the golfer, the rest guests. */
async function show(counts, { reloaded, holes = 18, dailyHandicap = 5, choice }) {
    const name = holes === 18 ? course : 'Keperra – West Course (9 holes)';
    const t = COURSE_DATA[name]['Blue (Men)'];
    Object.assign(AppState, {
        currentRoundCourseName: name, currentRoundTee: 'Blue (Men)', currentCoursePars: [...t.pars], currentRoundHoles: holes,
        currentRoundRatings: { rating: t.rating, slope: t.slope, par: t.par, counting: true }, currentTrackingMode: 'simple',
        currentHoleShots: [], currentRoundStartHole: 1, currentHole: 1, currentRoundDate: '2026-12-28', activeRoundId: 'r1',
        liveRoundGroups: counts.map((n, i) => ({ uid: i ? `guest_${i}` : 'u1', name: `P${i}`, dailyHandicap, dailyHandicapHoles: holes,
            scores: Object.fromEntries(t.pars.slice(0, n).map((p, h) => [h + 1, p + 1])), compStats: {}, simpleStats: {} })),
    });
    $('oc-stat-par').value = reloaded ? '' : t.par;
    const oc = await import('../../src/oncourse.js');
    oc.bindHoleNav(); oc.bindReviewModal(); oc.loadHole();
    $('btn-oc-review-round').click();
    await wait();
    const cards = [...$('review-content').querySelectorAll('.card')].map(el => ({
        ags: el.querySelector(':scope > div:nth-child(2) > div:last-child').lastElementChild.textContent.trim(),
        note: el.querySelector('.review-ags-note')?.textContent ?? null,
    }));
    oc.openFinishModal();
    if (choice) $('oc-finish-holes').value = choice;
    $('btn-oc-save-whs').click();
    await wait();
    const planned = AppState.liveRoundGroups.filter(p => {
        const n = Object.keys(p.scores).length;
        const selected = Number($('oc-finish-holes').value);
        return n !== (p.uid !== 'u1' && n > 9 ? 18 : selected);
    });
    expect(drafts()).toHaveLength(planned.length);
    expect(drafts()).toEqual(expect.arrayContaining(planned));
    for (const p of planned) expect(savedRound(p.uid)).toBeUndefined();
    if (planned.length === counts.length) expect(staged).not.toHaveBeenCalled();
    return { cards, stored: AppState.liveRoundGroups.map(p => savedRound(p.uid)?.adjustedGross) };
}

describe.each([['before a reload', false], ['after a reload', true]])('Review adjusted score %s', (_n, reloaded) => {
    it.each([[1], [9], [13], [14], [17]])('%i of 18 holes: a dash and the reason', async n => {
        const { cards } = await show([n], { reloaded });
        expect(cards).toEqual([{ ags: '—', note: NOTE }]);
    });

    it('7 of a nine: a dash and the reason', async () => {
        expect((await show([7], { reloaded, holes: 9 })).cards).toEqual([{ ags: '—', note: NOTE }]);
    });

    it.each([[18, 5], [18, 0], [18, -2], [9, 5]])('a complete %i, Daily Handicap %i: exactly what Save stores', async (holes, dailyHandicap) => {
        const { cards, stored } = await show([holes], { reloaded, holes, dailyHandicap });
        expect(cards).toEqual([{ ags: String(stored[0]), note: null }]);
    });

    it('a complete 18 with 9 picked on the open Finish screen: the nine-hole figure, labelled, until it is put back', async () => {
        await show([18], { reloaded });
        const oc = await import('../../src/oncourse.js');
        const ags = async () => {
            $('btn-oc-review-round').click();
            await wait();
            const card = document.querySelector('#review-content > .card');
            return [card.querySelector(':scope > div:nth-child(2) > div:last-child').lastElementChild.textContent.trim(),
                ...[...card.querySelectorAll(':scope > p')].map(p => p.textContent.trim())];
        };
        oc.openFinishModal();
        $('oc-finish-holes').value = '9';
        expect(await ags()).toEqual(['36', 'Adjusted score: 36 if saved as 9 holes.']);
        $('oc-finish-holes').value = '18';
        expect(await ags()).toEqual(['90', 'Adjusted score: 90 if saved as 18 holes.']);
    });

    // Save treats a partner with more than nine scores as an 18 whichever is chosen.
    it.each([['9'], ['18']])('only the complete 18 is sent past nine when you choose %s; one with 9 does not', async choice => {
        const { cards, stored } = await show([9, 18, 14, 9], { reloaded, choice });
        expect(stored[1]).toBe(90);
        expect(stored[2]).toBeUndefined();
        expect(cards.map(c => c.ags)).toEqual(['—', String(stored[1]), '90', '—']);
    });
});
