import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { renderCompLeaderboard } from '../../src/competitions.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

const board = () => [...UI.compLeaderboardTbody.rows]
    .map(r => [r.cells[0].textContent, r.cells[1].textContent, r.style.fontWeight]);

beforeEach(() => {
    UI.compLeaderboardHead = document.createElement('tr');
    UI.compLeaderboardTbody = document.createElement('tbody');
    AppState.currentCompData = { rules: [] };
    AppState.currentCompRounds = [['a', 'Ann', 10], ['b', 'Bob', 45], ['c', 'Cat', 45], ['d', 'Dee', 60]]
        .map(([uid, playerName, totalPoints]) => ({ uid, playerName, totalPoints }));
});
afterEach(() => {
    delete window.currentCompSortField;
    delete window.currentCompSortAsc;
});

it('gives players level on points the same rank and skips the next one', () => {
    renderCompLeaderboard();
    expect(board()).toEqual([['1', 'Dee', 'bold'], ['2', 'Bob', ''], ['2', 'Cat', ''], ['4', 'Ann', '']]);
});

it('keeps the points rank when the table is sorted by name', () => {
    window.currentCompSortField = 'name';
    window.currentCompSortAsc = true;
    renderCompLeaderboard();
    expect(board()).toEqual([['4', 'Ann', ''], ['2', 'Bob', ''], ['2', 'Cat', ''], ['1', 'Dee', 'bold']]);
});
