import { expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { onSnapshot } from 'firebase/firestore';
import { setActiveCompetition } from '../../src/competitions.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), onSnapshot: vi.fn(),
}));

it('renders finite scores and counts and preserves the exact document ID on the delete control', () => {
    AppState.currentUser = { uid: 'player' };
    UI.compSelect = document.createElement('select');
    const option = new Option('Club', 'club');
    option.dataset.rules = JSON.stringify([{ name: 'Birdies' }]);
    UI.compSelect.add(option);
    UI.compLeaderboardHead = document.createElement('thead');
    UI.compLeaderboardTbody = document.createElement('tbody');
    UI.compRecentRoundsTbody = document.createElement('tbody');

    setActiveCompetition('club');
    const id = 'Round "A" & B';
    const rows = [
        { id, totalPoints: 'unscored', count: 'unknown' },
        { id: 'second', totalPoints: '-1.5', count: '2' },
    ];
    onSnapshot.mock.calls[0][1](rows.map(row => ({
        id: row.id,
        data: () => ({ id: 'stored field', uid: 'player', playerName: 'Alex', totalPoints: row.totalPoints,
            ruleCounts: { Birdies: row.count } }),
    })));

    const recent = UI.compRecentRoundsTbody.rows[0];
    expect.soft(recent.cells[2].textContent).toBe('0');
    expect.soft(recent.cells[3].textContent).toBe('Birdies:0');
    expect.soft(recent.querySelector('button').dataset.id).toBe(id);
    const leader = UI.compLeaderboardTbody.rows[0];
    expect.soft(leader.cells[2].textContent).toBe('-1.5');
    expect.soft(leader.cells[4].textContent).toBe('2');
});
