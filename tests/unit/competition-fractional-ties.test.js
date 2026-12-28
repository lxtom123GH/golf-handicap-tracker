import { beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { renderCompLeaderboard, renderRecentCompRounds } from '../../src/competitions.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

beforeEach(() => {
    UI.compLeaderboardHead = document.createElement('tr');
    UI.compLeaderboardTbody = document.createElement('tbody');
    UI.compRecentRoundsTbody = document.createElement('tbody');
    AppState.currentCompData = { rules: [] };
});

// Totals are compared exactly as stored: rounding them made real winners tie.
it.each([0.0000004, 0.00000000004, 0.00000000000001])('keeps a lead of %s in both tables', lead => {
    AppState.currentCompRounds = [['a', 'Ann', 1], ['b', 'Ben', 1 + lead], ['c', 'Cat', 1]]
        .map(([uid, playerName, totalPoints]) => ({ uid, playerName, totalPoints }));
    renderCompLeaderboard();
    renderRecentCompRounds();
    const cells = (body, columns) => [...body.rows].map(r => columns.map(i => r.cells[i].textContent));
    expect(cells(UI.compLeaderboardTbody, [0, 1, 2]))
        .toEqual([['1', 'Ben', String(1 + lead)], ['2', 'Ann', '1'], ['2', 'Cat', '1']]);
    expect(cells(UI.compRecentRoundsTbody, [1, 2]))
        .toEqual([['Ann', '1'], ['Ben', String(1 + lead)], ['Cat', '1']]);
});
