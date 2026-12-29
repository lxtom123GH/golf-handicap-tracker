import '../helpers/enable-save-repair.js';
import { writes, nineScores, staged, mountSaveControls } from '../helpers/save-transaction.js';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDoc, setDoc } from 'firebase/firestore';
import { AppState, normalizeRoundDoc } from '../../src/state.js';
import { bindHoleNav, endRoundCleanup, loadHole } from '../../src/oncourse.js';
import { bindOcSubNav } from '../../src/modules/event-binders.js';
import { forgetRoundInMemory, loadRoundState, presentRestoredRound } from '../../src/persistence.js';

vi.mock('../../src/firebase-config.js', () => ({ db: { app: { options: { projectId: 'demo-golf-tracker' } } }, auth: { currentUser: { uid: 'me' } }, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('firebase/firestore', async importOriginal => ({
    ...await importOriginal(),
    doc: (_db, collection, id) => collection + '/' + id,
    collection: (_db, name) => name,
    addDoc: vi.fn(async () => ({ id: 'proposal' })),
    setDoc: vi.fn(() => new Promise(() => {})), // Offline writes never acknowledge.
}));

const chip = (key, index) => document.querySelectorAll(`[data-award="${key}"] .bbb-chip`)[index];
const pressed = () => [...document.querySelectorAll('.bbb-chip[aria-pressed="true"]')].map(b => b.textContent);
const snapshot = () => JSON.parse(localStorage.getItem('golf_round_state'));
let roundNumber = 0;

describe('Bingo Bango Bongo on the group scorecard', () => {
    beforeEach(() => {
        AppState.activeRoundId = null;
        localStorage.clear();
        setDoc.mockClear();
        addDoc.mockClear();
        document.body.className = '';
        document.head.innerHTML = '';
        document.body.innerHTML = `
            <div id="oncourse-setup"></div><div id="oncourse-hub"><div id="oc-group-scores"></div></div>
            <div id="oc-more-sheet" class="oc-more-sheet"><div id="oc-sub-nav" class="hidden">
                <button class="oc-sub-btn" data-sub="hub"></button>
                <button class="oc-sub-btn" data-sub="leaderboard"></button>
            </div></div>
            <div id="oc-leaderboard" class="hidden">
                <table><tbody id="oc-leaderboard-tbody"></tbody></table>
                <div id="oc-side-game-panel" class="card hidden"></div>
            </div>
            <select id="oc-finish-holes"><option>9</option></select>
            <button id="btn-oc-save-whs"></button>`;
        mountSaveControls();
        AppState.currentUser = { uid: 'me' };
        AppState.currentRoundCourseName = 'Keperra – North Course (9 holes)';
        AppState.currentRoundTee = 'White (Men)';
        AppState.currentRoundRatings = { rating: 36, slope: 127, par: 36, counting: true };
        AppState.currentCoursePars = [4, 5, 3, 5, 4, 4, 4, 3, 4];
        AppState.currentRoundHoles = 9;
        AppState.currentRoundStartHole = 1;
        AppState.currentHole = 1;
        AppState.liveRoundGroups = ['Alex', 'Robert', 'Jon', 'Will'].map((name, i) => ({
            uid: i ? 'guest_' + i : 'me', name, scores: { 1: 4 }, dailyHandicap: null, simpleStats: {}, compStats: {},
        }));
        AppState.currentSideGame = 'bbb';
        AppState.bbbAwards = {};
        AppState.activeRoundId = 'round_' + ++roundNumber;
    });

    it('shows 48px targets on the open map sheet and lets More return to scoring', async () => {
        document.head.innerHTML = `<style>${readFileSync('src/style.css', 'utf8')}</style>`;
        document.body.className = 'round-active play-mode';
        bindOcSubNav();
        presentRestoredRound('me');
        const awards = document.querySelector('.bbb-awards');
        expect(getComputedStyle(awards).display).toBe('none');
        document.body.classList.add('play-sheet-open');
        expect(getComputedStyle(awards).display).toBe('grid');
        const style = getComputedStyle(chip('bingo', 0));
        expect(style.minHeight).toBe('48px');
        expect(style.minWidth).toBe('48px');
        document.querySelector('[data-sub="leaderboard"]').click();
        await vi.dynamicImportSettled();
        const board = document.getElementById('oc-leaderboard');
        const menu = document.getElementById('oc-more-sheet');
        expect(board.classList.contains('hidden')).toBe(false);
        expect(menu.classList.contains('hidden')).toBe(true);
        expect(Number(getComputedStyle(board).zIndex)).toBeLessThan(Number(getComputedStyle(menu).zIndex));
        document.querySelector('[data-sub="hub"]').click();
        await vi.dynamicImportSettled();
        expect(board.classList.contains('hidden')).toBe(true);
    });

    it('selects, replaces and clears one winner per row independently of scores or handicaps', () => {
        AppState.currentRoundTee = 'No stroke index';
        loadHole();
        expect(document.querySelectorAll('.bbb-chip')).toHaveLength(12);
        expect(pressed()).toEqual([]);
        const players = AppState.liveRoundGroups;
        chip('bingo', 0).click();
        chip('bingo', 1).click();
        chip('bango', 1).click();
        chip('bongo', 2).click();
        expect(pressed()).toEqual(['Robert', 'Robert', 'Jon']);
        expect(document.querySelector('.bbb-leader').textContent).toMatch(/Robert\s+2 pts/);
        chip('bango', 1).click();
        expect(pressed()).toEqual(['Robert', 'Jon']);
        expect(snapshot().bbbAwards[1].bango).toBeNull();
        expect(document.querySelectorAll('.bbb-leader')).toHaveLength(2);
        const cells = document.querySelectorAll('.bbb-breakdown tbody tr:first-child td');
        expect([...cells].map(c => c.textContent)).toEqual(['Robert', '—', 'Jon']);
        expect(AppState.liveRoundGroups).toBe(players);
        expect(players.map(p => p.scores)).toEqual(Array(4).fill({ 1: 4 }));
    });

    it('rehydrates the last tap on the final hole and keeps earlier holes separate', () => {
        loadHole();
        chip('bango', 2).click();
        AppState.currentHole = 9;
        loadHole();
        expect(pressed()).toEqual([]);
        document.querySelector('.btn-grid-plus').click();
        chip('bongo', 3).click();
        forgetRoundInMemory();
        AppState.currentSideGame = null;
        expect(AppState.bbbAwards).toBeUndefined();
        expect(loadRoundState()).toBe(true);
        presentRestoredRound('me');
        expect(document.getElementById('oc-sub-nav').classList.contains('hidden')).toBe(false);
        expect(AppState.liveRoundGroups[0].scores[9]).toBe(1);
        expect(pressed()).toEqual(['Will']);
        AppState.currentHole = 1;
        loadHole();
        expect(pressed()).toEqual(['Jon']);
        endRoundCleanup();
        expect(AppState.bbbAwards).toBeUndefined();
    });

    async function submit() {
        if (AppState.currentRoundHoles === 9) {
            AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({ ...p, scores: nineScores(4) }));
        }
        staged.mockImplementation(() => new Promise(() => {}));
        document.getElementById('btn-oc-save-whs').click();
        await vi.waitFor(() => expect(staged).toHaveBeenCalled());
        expect(document.getElementById('locker-room-msg').textContent).toBe('Save pending');
    }

    it('queues only each player’s wins while retaining the local group backup', async () => {
        bindHoleNav();
        loadHole();
        chip('bingo', 1).click();
        chip('bango', 0).click();
        await submit();
        const expected = { me: { 1: { bango: 'me' } }, guest_1: { 1: { bingo: 'guest_1' } } };
        expect(writes('whs_rounds')).toHaveLength(4);
        for (const [path, card] of writes('whs_rounds')) {
            expect(path).toBe('whs_rounds/' + AppState.activeRoundId + '_me' + (card.uid === 'me' ? '' : '_' + card.uid));
            expect(card).toMatchObject({ sideGame: 'bbb', totalGross: 36, adjustedGross: 36, totalStableford: null });
            expect(card.bbbAwards).toEqual(expected[card.uid] ?? {});
        }
        const key = Object.keys(localStorage).find(k => k.startsWith('round_backup_'));
        const backup = JSON.parse(localStorage.getItem(key));
        expect(backup.sideGame).toBe('bbb');
        expect(backup.bbbAwards).toEqual({ 1: { bingo: 'guest_1', bango: 'me' } });
    });

    it('also limits a registered partner’s proposal to their own awards', async () => {
        AppState.liveRoundGroups = AppState.liveRoundGroups.map((p, i) => i === 1 ? { ...p, uid: 'partner' } : p);
        bindHoleNav();
        loadHole();
        chip('bingo', 0).click();
        chip('bango', 1).click();
        chip('bongo', 1).click();
        await submit();
        expect(writes('pending_rounds')).toHaveLength(1);
        const [path, proposal] = writes('pending_rounds')[0];
        expect(path).toBe('pending_rounds/' + AppState.activeRoundId + '_me_partner');
        expect(proposal.uid).toBe('partner');
        expect(proposal.bbbAwards).toEqual({ 1: { bango: 'partner', bongo: 'partner' } });
    });

    it('keeps awards keyed by course hole through 10..18 then 1..9', async () => {
        AppState.currentRoundCourseName = 'Test eighteen';
        AppState.currentCoursePars = Array(18).fill(4);
        AppState.currentRoundRatings = { rating: 72, slope: 127, par: 72, counting: true };
        AppState.currentRoundHoles = 18;
        AppState.currentRoundStartHole = AppState.currentHole = 10;
        const order = [10, 11, 12, 13, 14, 15, 16, 17, 18, 1, 2, 3, 4, 5, 6, 7, 8, 9];
        AppState.liveRoundGroups = AppState.liveRoundGroups.map(p => ({
            ...p, scores: Object.fromEntries(order.map(h => [h, 4])),
        }));
        document.getElementById('oc-finish-holes').innerHTML = '<option>18</option>';
        document.body.insertAdjacentHTML('beforeend', '<button id="btn-oc-next-hole"></button>');
        bindHoleNav();
        loadHole();
        for (const h of order) {
            expect(AppState.currentHole).toBe(h);
            chip('bingo', h > 9 ? 0 : 1).click();
            if (h !== 9) document.getElementById('btn-oc-next-hole').click();
        }
        expect([...document.querySelectorAll('.bbb-breakdown tbody th')].map(th => Number(th.textContent))).toEqual(order);
        await submit();
        const cards = Object.fromEntries(writes('whs_rounds').map(([, c]) => [c.uid, c]));
        expect(cards.me.holesPlayed).toBe(18);
        expect(cards.me.bbbAwards).toEqual(Object.fromEntries(order.slice(0, 9).map(h => [h, { bingo: 'me' }])));
        expect(cards.guest_1.bbbAwards).toEqual(Object.fromEntries(order.slice(9).map(h => [h, { bingo: 'guest_1' }])));
    });

    it('normalises legacy group maps without copying foreign, cleared or unknown awards', async () => {
        const raw = { userId: 'me', sideGame: 'bbb', bbbAwards: {
            10: { bingo: 'me', bango: 'partner', bongo: null, extra: 'me' }, 12: { bingo: 'partner' }, 19: { bingo: 'me' },
        } };
        const card = normalizeRoundDoc(raw);
        expect(card.sideGame).toBe('bbb');
        expect(card.bbbAwards).toEqual({ 10: { bingo: 'me' } });
        expect(raw.bbbAwards[10].bango).toBe('partner');
        expect(normalizeRoundDoc({ ...raw, userId: null }).bbbAwards).toEqual({});
        expect(normalizeRoundDoc({ ...raw, sideGame: 'other' })).not.toHaveProperty('bbbAwards');
    });

    it.each([null, 'skins', 'matchplay', 'nassau'])('closes More for %s too', async game => {
        AppState.currentSideGame = game;
        bindOcSubNav();
        for (const sub of ['leaderboard', 'hub']) {
            const menu = document.getElementById('oc-more-sheet');
            menu.classList.remove('hidden');
            document.querySelector('[data-sub="' + sub + '"]').click();
            await vi.dynamicImportSettled();
            expect(menu.classList.contains('hidden')).toBe(true);
        }
    });

    it.each([null, 'skins'])('adds no chips or saved game fields for %s', async game => {
        AppState.currentSideGame = game;
        AppState.bbbAwards = undefined;
        bindHoleNav();
        loadHole();
        expect(document.querySelector('.bbb-awards')).toBeNull();
        expect(document.querySelector('.bbb-standing')).toBeNull();
        expect(snapshot()).not.toHaveProperty('bbbAwards');
        await submit();
        expect(writes('whs_rounds')[0][1]).not.toHaveProperty('bbbAwards');
        expect(writes('whs_rounds')[0][1]).not.toHaveProperty('sideGame');
    });
});
