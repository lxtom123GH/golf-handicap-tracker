import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { renderCompLeaderboard } from '../../src/competitions.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

const rounds = [['b', 'Bob', 0.5], ['b', 'Bob', 0.1], ['a', 'Ann', 0.6000000000000001], ['c', 'Cat', 0.59]];
const board = () => [...UI.compLeaderboardTbody.rows]
    .map(r => [0, 1, 2].map(i => r.cells[i].textContent));

beforeEach(() => {
    UI.compLeaderboardHead = document.createElement('tr');
    UI.compLeaderboardTbody = document.createElement('tbody');
    AppState.currentCompData = { rules: [] };
    AppState.currentCompRounds = rounds.map(([uid, playerName, totalPoints]) => ({ uid, playerName, totalPoints }));
});
afterEach(() => {
    delete window.currentCompSortField;
    delete window.currentCompSortAsc;
});

it.each([[false, ['Bob', 'Ann', 'Cat']], [true, ['Cat', 'Bob', 'Ann']]])(
    'ties totals that differ only by decimal rounding (ascending: %s)', (asc, order) => {
        window.currentCompSortAsc = asc;
        renderCompLeaderboard();
        const rows = { Ann: ['1', 'Ann', '0.6'], Bob: ['1', 'Bob', '0.6'], Cat: ['3', 'Cat', '0.59'] };
        expect(board()).toEqual(order.map(name => rows[name]));
        // Display only: the stored scores keep every digit they were saved with.
        expect(AppState.currentCompRounds.map(r => r.totalPoints)).toEqual(rounds.map(r => r[2]));
    });

it('keeps apart totals that really differ, and shows sums that cancel as 0', () => {
    AppState.currentCompRounds = [['a', 'Ann', 1], ['b', 'Ben', 1.0000004], ['c', 'Cat', 0.1 + 0.2 - 0.3]]
        .map(([uid, playerName, totalPoints]) => ({ uid, playerName, totalPoints }));
    renderCompLeaderboard();
    expect(board()).toEqual([['1', 'Ben', '1.0000004'], ['2', 'Ann', '1'], ['3', 'Cat', '0']]);
});
