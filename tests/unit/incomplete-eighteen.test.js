// A new On Course save as 18 holes with a hole not scored stays in History and out of the
// unofficial estimate. Shipped index.html, real course data and the real save, approval,
// History row and index; only Firebase is stubbed.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const cloud = vi.hoisted(() => ({ whs: {}, pending: [], updates: [], auth: { currentUser: { uid: 'u1' } } }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: cloud.auth, functions: {} }));
vi.mock('firebase/firestore', () => {
    const put = (ref, data) => { if (ref.path === 'whs_rounds') cloud.whs[data.uid] = { ...data, id: ref.id }; };
    return {
        collection: vi.fn((_db, name) => ({ path: name })), query: vi.fn(c => c), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
        onSnapshot: vi.fn(() => () => {}), serverTimestamp: vi.fn(() => 'TS'), deleteField: vi.fn(), increment: vi.fn(),
        arrayUnion: vi.fn(), arrayRemove: vi.fn(),
        doc: vi.fn((_db, col, id) => ({ path: col, id })),
        getDoc: vi.fn(async () => ({ exists: () => false })), getDocs: vi.fn(async () => ({ docs: [], forEach: () => {} })),
        addDoc: vi.fn(async (ref, data) => { if (ref.path === 'pending_rounds') cloud.pending.push({ ...data, id: 'card1' }); return { id: 'card1' }; }),
        updateDoc: vi.fn(async (ref, data) => { cloud.updates.push({ ref, data }); }), deleteDoc: vi.fn(),
        setDoc: vi.fn(async (ref, data) => put(ref, data)),
        writeBatch: vi.fn(() => ({ set: put, update: vi.fn(), delete: vi.fn(), commit: vi.fn(async () => {}) })),
    };
});
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/notifications.js', () => ({ initNotifications: vi.fn() }));
vi.mock('../../src/auth-v2.js', () => ({ setupAuthUI: vi.fn() }));

const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html');
page.querySelectorAll('script').forEach(s => s.remove());
const $ = id => document.getElementById(id);
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
const COURSE = 'Keperra - Old (1-18)';
const reason = n => `Only ${n} of 18 holes have a score, so this round is saved in History but not counted in this app's unofficial estimate. The official Golf Australia handicap is what counts.`;
let AppState, COURSE_DATA, oc;

beforeEach(async () => {
    vi.resetModules();
    localStorage.clear();
    Object.assign(cloud, { whs: {}, pending: [], updates: [] });
    cloud.auth.currentUser = { uid: 'u1' };
    Element.prototype.scrollIntoView = () => {};
    window.alert = vi.fn();
    window.confirm = vi.fn(() => true);
    window.currentUserIsAdmin = false;
    document.body.innerHTML = page.body.innerHTML;
    ({ AppState } = await import('../../src/state.js'));
    ({ COURSE_DATA } = await import('../../src/course-data.js'));
    AppState.currentUser = { uid: 'u1' };
});

/** `players` = [uid, name, holes scored]; one over par on each. Returns the open Finish screen's warning. */
async function play(players, { choice = '18', dailyHandicap = 0 } = {}) {
    const t = COURSE_DATA[COURSE]['Blue (Men)'];
    Object.assign(AppState, {
        currentRoundCourseName: COURSE, currentRoundTee: 'Blue (Men)', currentCoursePars: [...t.pars], currentRoundHoles: 18,
        currentRoundRatings: { rating: t.rating, slope: t.slope, par: t.par, counting: true }, currentTrackingMode: 'simple',
        currentHoleShots: [], currentRoundStartHole: 1, currentHole: 1, currentRoundDate: '2026-12-28', activeRoundId: 'r1',
        liveRoundGroups: players.map(([uid, name, n]) => ({ uid, name, dailyHandicap, dailyHandicapHoles: 18, compStats: {},
            scores: Object.fromEntries(t.pars.slice(0, n).map((p, h) => [h + 1, p + 1])),
            simpleStats: Object.fromEntries(t.pars.slice(0, n).map((_p, h) => [h + 1, { putts: 2 }])) })),
    });
    oc = await import('../../src/oncourse.js');
    oc.bindHoleNav(); oc.bindReviewModal(); oc.loadHole();
    oc.openFinishModal();
    $('oc-finish-holes').value = choice;
    $('oc-finish-holes').dispatchEvent(new Event('change'));
    return $('oc-finish-holes-warn').textContent;
}
async function save() {
    $('btn-oc-save-whs').click();
    await wait();
}

describe('the real save', () => {
    // The adjusted scores are the ones stored before the policy (754cf02); it does not touch them.
    it.each([[9, 81], [10, 82], [13, 85], [14, 86], [17, 89]])('%i holes saved as 18: kept with its scores and stats, not counted', async (n, ags) => {
        expect(await play([['u1', 'Alex', n]])).toBe(`You scored ${n} holes but chose 18. This round will be saved in History but not counted in this app's unofficial estimate. The official Golf Australia handicap is what counts.`);
        await save();
        const d = cloud.whs.u1;
        expect(d).toMatchObject({ holesPlayed: 18, notCounting: true, notCountingReason: reason(n), adjustedGross: ags });
        expect(d.holeScores).toHaveLength(n);
        expect(d.stats.putts).toBe(2 * n);
        expect($('locker-room-note').textContent).toContain(reason(n));
    });

    it('one blank hole in the middle is an incomplete 18 too', async () => {
        await play([['u1', 'Alex', 18]]);
        AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({ ...p, scores: { ...p.scores, 7: 0 } }));
        await save();
        expect(cloud.whs.u1).toMatchObject({ notCounting: true, notCountingReason: reason(17) });
    });

    it('18 of 18 still counts, with no warning', async () => {
        expect(await play([['u1', 'Alex', 18]])).toBe('');
        await save();
        expect(cloud.whs.u1).toMatchObject({ holesPlayed: 18, notCounting: false, notCountingReason: null, adjustedGross: 90 });
    });

    it('a chosen nine keeps its own reason', async () => {
        expect(await play([['u1', 'Alex', 9]], { choice: '9' })).toBe("Nine holes off an 18-hole tee won't count in your index.");
        await save();
        expect(cloud.whs.u1).toMatchObject({ holesPlayed: 9, notCounting: true });
        expect(cloud.whs.u1.notCountingReason).toMatch(/^Nine holes off an 18-hole tee/);
    });

    it('a guest saved as 18 for playing past nine, and a partner\'s approved card, follow the same rule', async () => {
        const warn = await play([['u1', 'Alex', 9], ['guest_1', 'Gus', 15], ['pal', 'Pat', 16], ['guest_2', 'Full', 18]], { choice: '9' });
        expect(warn).toBe("Nine holes off an 18-hole tee won't count in your index. Also saved but not counted, with fewer than 18 holes scored: Gus, Pat.");
        await save();
        expect(cloud.whs.guest_1).toMatchObject({ holesPlayed: 18, notCounting: true, notCountingReason: reason(15) });
        expect(cloud.whs.guest_2).toMatchObject({ holesPlayed: 18, notCounting: false, notCountingReason: null });
        // Pat has an account: the card is proposed, and Pat's approval writes it.
        expect(cloud.whs.pal).toBeUndefined();
        expect(cloud.pending[0]).toMatchObject({ playerUid: 'pal', notCounting: true, notCountingReason: reason(16) });
        cloud.auth.currentUser = { uid: 'pal' };
        const { approve } = await import('../../src/pending-rounds.js');
        await approve(cloud.pending[0]);
        expect(cloud.whs.pal).toMatchObject({ uid: 'pal', holesPlayed: 18, notCounting: true, notCountingReason: reason(16) });
        expect(cloud.whs.pal.holeScores).toHaveLength(16);
    });

    it('a card that also cannot be scored says both, and History shows the missing holes', async () => {
        await play([['u1', 'Alex', 15]], { dailyHandicap: null });
        await save();
        expect(cloud.whs.u1.notCountingReason).toMatch(/^Only 15 of 18 holes have a score.*No Daily Handicap is available/);
        const { appExcludedReason } = await import('../../src/round-validity.js');
        expect(appExcludedReason(cloud.whs.u1)).toBe(reason(15).slice(0, -1));
    });
});

describe('History', () => {
    it('shows the reason, offers no Include, and refuses one by any other route', async () => {
        await play([['u1', 'Alex', 15]]);
        await save();
        AppState.viewingPlayerId = 'u1';
        AppState.currentRounds = [{ ...cloud.whs.u1, date: new Date('2026-12-28') }];
        (await import('../../src/ui.js')).renderRoundsHistory(AppState.currentRounds, []);
        const row = $('history-tbody').querySelector('tr');
        expect(row.textContent).toContain('87');
        expect(row.querySelector('.round-excluded-why').textContent).toBe(`Can't count: ${reason(15).slice(0, -1)}`);
        expect(row.querySelector('.toggle-count-btn')).toBeNull();
        cloud.updates = [];
        await window.toggleCountingRules(cloud.whs.u1.id);
        expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('Only 15 of 18 holes'));
        expect(cloud.updates).toEqual([]);
    });
});

describe('the estimate', () => {
    const full = (i, over = 30, extra = {}) => ({ id: `h${i}`, slope: 113, rating: 72, adjustedGross: 72 + over, holesPlayed: 18, notCounting: false, ...extra });
    const nineteen = Array.from({ length: 19 }, (_, i) => full(i));

    it.each([[12], [15]])('a new %i-hole save as the 20th round does not bring the caps in', async n => {
        await play([['u1', 'Alex', n]]);
        await save();
        const { calculateIndex } = await import('../../src/whs.js');
        const before = calculateIndex(nineteen, 10, null, true);
        expect(before.index).toBe('30.0');
        expect(calculateIndex([cloud.whs.u1, ...nineteen], 10, null, true)).toEqual(before);
    });

    it('a round kept out by the old 14-hole rule keeps its place in the record', async () => {
        const { calculateIndex } = await import('../../src/whs.js');
        const old = full('old', 30, { notCounting: true, notCountingReason: 'Only 12 holes scored: an 18-hole score needs at least 14 holes played, so this round is saved but not counted in your index.' });
        expect(calculateIndex([old, ...nineteen], 10, null, true).index).toBe('15.0');
    });

    it('a stored 15-hole round that counts keeps counting, with the same index', async () => {
        const { calculateIndex } = await import('../../src/whs.js');
        const { appExcludedReason } = await import('../../src/round-validity.js');
        const stored = full('stored', 8, { notCountingReason: null, holeScores: Array.from({ length: 15 }, (_, i) => ({ h: i + 1, par: 4, gross: 5, putts: 2 })) });
        const { index, usedIds } = calculateIndex([stored, full(1, 20), full(2, 21)], null, null, true);
        expect(index).toBe('6.0');
        expect(usedIds).toEqual(['hstored']);
        expect(appExcludedReason(stored)).toBeNull();
    });
});

describe('Review', () => {
    it('says a part-scored card shown as an 18 would not count, and says nothing on a full one', async () => {
        await play([['u1', 'Alex', 18], ['guest_1', 'Gus', 14]]);
        $('btn-oc-review-round').click();
        await wait();
        const [mine, guest] = $('review-content').querySelectorAll('.card');
        expect(mine.querySelector('.review-incomplete')).toBeNull();
        expect(guest.querySelector('.review-ags-length').textContent).toBe('Adjusted score: 86 if saved as 18 holes.');
        expect(guest.querySelector('.review-incomplete').textContent)
            .toBe("Only 14 of 18 holes have a score: it would be saved in History but not counted in this app's unofficial estimate.");
    });
});
