import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    savedCompRounds: [],
    profiles: [],
    addDocImpl: null,
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ name })),
    query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), or: vi.fn(),
    onSnapshot: vi.fn(),
    getDocs: vi.fn(async () => ({
        forEach: (fn) => h.profiles.forEach(p => fn({ id: p.id, data: () => p })),
    })),
    addDoc: vi.fn(async (_col, payload) => {
        if (h.addDocImpl) return h.addDocImpl(payload);
        h.savedCompRounds.push(payload);
        return { id: `cr_${h.savedCompRounds.length}` };
    }),
    serverTimestamp: vi.fn(() => 'TS'),
    doc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(),
}));

import { AppState, mutateList } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { initCompetitions, _setCompDocsForTest } from '../../src/competitions.js';

describe('REPRO: Competition "Math: (Base - Handicap)" starting points option is ignored and double-tap duplicates comp_rounds', () => {
    beforeEach(() => {
        h.savedCompRounds = [];
        h.profiles = [];
        h.addDocImpl = null;
        vi.restoreAllMocks();
        document.body.innerHTML = `
            <select id="comp-select"></select>
            <table id="comp-lb"><thead id="comp-leaderboard-head"></thead><tbody id="comp-leaderboard-tbody"></tbody></table>
            <table><tbody id="comp-recent-rounds-tbody"></tbody></table>
            <form id="log-comp-round-form">
                <select id="comp-player-select"><option value="u1" selected>Alex</option></select>
                <input id="comp-score" value="90" />
                <input id="comp-date" value="2026-10-05" />
                <select id="comp-holes"><option value="18" selected>18</option></select>
                <div id="comp-dynamic-inputs"></div>
                <button type="submit">Log</button>
            </form>
        `;
        UI.compSelect = document.getElementById('comp-select');
        UI.compLeaderboardHead = document.getElementById('comp-leaderboard-head');
        UI.compLeaderboardTbody = document.getElementById('comp-leaderboard-tbody');
        UI.compRecentRoundsTbody = document.getElementById('comp-recent-rounds-tbody');
        UI.logCompRoundForm = document.getElementById('log-comp-round-form');

        AppState.currentUser = { uid: 'u1', displayName: 'Alex' };
        AppState.viewingPlayerId = 'u1';
        AppState.handicapIndex = '18.0';
        AppState.currentCompData = {
            id: 'comp1',
            name: 'Handicap League',
            ownerId: 'u1',
            invitedUIDs: ['u1'],
            rules: [],
            startingPoints: {
                round: { enabled: true, type: 'handicap_calculated', value: 36 },
                hole: { enabled: false, type: 'fixed', value: 0 },
            },
        };
        _setCompDocsForTest([AppState.currentCompData], 'comp1');
        initCompetitions();
    });

    it('handicap_calculated starting points (Base 36 - Handicap 18) must NOT blindly award raw 36', async () => {
        UI.logCompRoundForm.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.waitFor(() => expect(h.savedCompRounds.length).toBeGreaterThan(0));
        expect(h.savedCompRounds).toHaveLength(1);
        expect(h.savedCompRounds[0].totalPoints).toBe(18);
    });

    it('double-tapping submit on #log-comp-round-form must NOT create two duplicate comp_rounds', async () => {
        UI.logCompRoundForm.dispatchEvent(new Event('submit', { cancelable: true }));
        UI.logCompRoundForm.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.waitFor(() => expect(h.savedCompRounds.length).toBeGreaterThan(0));
        expect(h.savedCompRounds).toHaveLength(1);
    });

    const setRules = (startingPoints) => mutateList('currentCompData', comp => { comp.startingPoints = startingPoints; });
    const selectNine = () => document.querySelector('#comp-holes').add(new Option('9', '9', true, true));
    const submitAndRead = async () => {
        UI.logCompRoundForm.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.waitFor(() => expect(h.savedCompRounds).toHaveLength(1));
        return h.savedCompRounds[0].totalPoints;
    };

    // Cross-review 17 Dec #184 finding 1: this used to be (6 − 4) × 9 = 18,
    // the whole index taken off every hole. Index 4 over nine holes is a
    // 9-hole handicap of 2, allocated as one stroke on SI 1 and SI 2.
    it('uses the selected player index for per-hole points across nine holes', async () => {
        const select = document.querySelector('#comp-player-select');
        select.add(new Option('Player Two', 'u2'));
        select.value = 'u2';
        select.selectedOptions[0].dataset.handicapIndex = '4';
        setRules({hole: {enabled: true, type: 'handicap_calculated', value: 6}});
        selectNine();
        expect(await submitAndRead()).toBe(6 * 9 - 2);
    });

    it('per-hole base 2, index 18.0, 18 holes takes one stroke per hole (18 points, not -288)', async () => {
        setRules({hole: {enabled: true, type: 'handicap_calculated', value: 2}});
        expect(await submitAndRead()).toBe(18);
    });

    it('a nine-hole round subtracts half the index (finding 2)', async () => {
        selectNine();
        expect(await submitAndRead()).toBe(36 - 9);
    });

    it('subtracts a whole-number handicap, so points are never fractional (finding 3)', async () => {
        AppState.handicapIndex = '18.4';
        expect(await submitAndRead()).toBe(18);
    });

    it('for your own row the live index beats a lagging profile copy (finding 4)', async () => {
        document.querySelector('#comp-player-select option').dataset.handicapIndex = '25.0';
        expect(await submitAndRead()).toBe(18);
    });

    it("another viewed player's index is not applied to your own row", async () => {
        AppState.viewingPlayerId = 'someone-else';
        AppState.handicapIndex = '30.0';
        document.querySelector('#comp-player-select option').dataset.handicapIndex = '18.0';
        expect(await submitAndRead()).toBe(18);
    });

    it('fixed starting points ignore the handicap', async () => {
        AppState.handicapIndex = 'N/A';
        setRules({round: {enabled: true, type: 'fixed', value: 10}, hole: {enabled: true, type: 'fixed', value: 1}});
        selectNine();
        expect(await submitAndRead()).toBe(19);
    });

    it('alerts and saves nothing when a handicap rule has no index to use (finding 6)', async () => {
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        AppState.handicapIndex = 'N/A';
        UI.logCompRoundForm.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringMatching(/Handicap Index is required/)));
        await new Promise(r => setTimeout(r, 0));
        expect(h.savedCompRounds).toHaveLength(0);
    });

    it('the profile read puts each player index on their option (finding 6)', async () => {
        document.querySelector('#comp-player-select').innerHTML = '';
        h.profiles = [
            { id: 'u2', displayName: 'Sam', isApproved: true, handicapIndex: '12.3' },
            { id: 'u3', displayName: 'No Index', isApproved: true },
        ];
        initCompetitions();
        await vi.waitFor(() => expect(document.querySelectorAll('#comp-player-select option')).toHaveLength(2));
        const [sam, noIndex] = document.querySelectorAll('#comp-player-select option');
        expect(sam.dataset.handicapIndex).toBe('12.3');
        expect(noIndex.dataset.handicapIndex).toBeUndefined();
    });

    it('offline, the locked button says the round is queued to sync (finding 5)', async () => {
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        let settle;
        h.addDocImpl = (payload) => new Promise(resolve => { settle = () => { h.savedCompRounds.push(payload); resolve({ id: 'x' }); }; });
        const button = UI.logCompRoundForm.querySelector('button[type="submit"]');
        UI.logCompRoundForm.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.waitFor(() => expect(settle).toBeTypeOf('function'));
        expect(button.disabled).toBe(true);
        expect(button.textContent).toMatch(/will sync when you're back online/);
        settle();
        await vi.waitFor(() => expect(button.disabled).toBe(false));
        expect(button.textContent).toBe('Log');
        online.mockRestore();
    });
});
