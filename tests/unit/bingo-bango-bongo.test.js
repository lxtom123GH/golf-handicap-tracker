import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setDoc } from 'firebase/firestore';
import { AppState } from '../../src/state.js';
import { bindHoleNav, endRoundCleanup, loadHole } from '../../src/oncourse.js';
import { bindOcSubNav } from '../../src/modules/event-binders.js';
import { forgetRoundInMemory, loadRoundState, presentRestoredRound } from '../../src/persistence.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'me' } }, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('firebase/firestore', async importOriginal => ({
    ...await importOriginal(),
    doc: (_db, collection, id) => collection + '/' + id,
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
        AppState.currentUser = { uid: 'me' };
        AppState.currentRoundCourseName = 'Keperra – North Course (9 holes)';
        AppState.currentRoundTee = 'White (Men)';
        AppState.currentRoundRatings = { rating: 36, slope: 127, par: 36, counting: true };
        AppState.currentCoursePars = [4, 5, 3, 5, 4, 4, 4, 3, 4];
        AppState.currentRoundHoles = 9;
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

    it('includes awards in each queued card and the backup before a server reply', () => {
        bindHoleNav();
        loadHole();
        chip('bingo', 1).click();
        document.getElementById('btn-oc-save-whs').click();
        const expected = { sideGame: 'bbb', bbbAwards: { 1: { bingo: 'guest_1' } } };
        expect(setDoc).toHaveBeenCalledTimes(4);
        for (const [path, card] of setDoc.mock.calls) {
            expect(path).toBe('whs_rounds/' + AppState.activeRoundId + '_' + card.uid);
            expect(card).toMatchObject({ ...expected, totalGross: 4, adjustedGross: 4, totalStableford: null });
        }
        const key = Object.keys(localStorage).find(k => k.startsWith('round_backup_'));
        expect(JSON.parse(localStorage.getItem(key))).toMatchObject(expected);
    });

    it.each([null, 'skins'])('adds no chips or saved game fields for %s', game => {
        AppState.currentSideGame = game;
        AppState.bbbAwards = undefined;
        bindHoleNav();
        loadHole();
        expect(document.querySelector('.bbb-awards')).toBeNull();
        expect(document.querySelector('.bbb-standing')).toBeNull();
        expect(snapshot()).not.toHaveProperty('bbbAwards');
        document.getElementById('btn-oc-save-whs').click();
        expect(setDoc.mock.calls[0][1]).not.toHaveProperty('bbbAwards');
        expect(setDoc.mock.calls[0][1]).not.toHaveProperty('sideGame');
    });
});
