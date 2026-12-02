import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    savedCompRounds: [],
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ name })),
    query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), or: vi.fn(),
    onSnapshot: vi.fn(),
    getDocs: vi.fn(async () => ({ forEach: () => {} })),
    addDoc: vi.fn(async (_col, payload) => {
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

    it('uses the selected player index for per-hole points across nine holes', async () => {
        const select = document.querySelector('#comp-player-select');
        select.add(new Option('Player Two', 'u2'));
        select.value = 'u2';
        select.selectedOptions[0].dataset.handicapIndex = '4';
        mutateList('currentCompData', comp => {
            comp.startingPoints = {hole: {enabled: true, type: 'handicap_calculated', value: 6}};
        });
        document.querySelector('#comp-holes').add(new Option('9', '9', true, true));
        UI.logCompRoundForm.dispatchEvent(new Event('submit', { cancelable: true }));
        await vi.waitFor(() => expect(h.savedCompRounds).toHaveLength(1));
        expect(h.savedCompRounds[0].totalPoints).toBe(18);
    });
});
