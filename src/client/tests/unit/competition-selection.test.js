import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { onSnapshot } from 'firebase/firestore';
import { initCompetitions, setActiveCompetition } from '../../../competitions.js';
import { AppState } from '../../../state.js';
import { UI } from '../../../ui.js';

vi.mock('../../../firebase-config.js', () => ({ db: {}, auth: {} }));
vi.mock('../../../ui.js', () => ({ UI: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_, name) => name, where: vi.fn(), or: vi.fn(), orderBy: vi.fn(),
    query: name => name, onSnapshot: vi.fn(),
}));

const competitions = ['spring', 'summer'].map(id => ({
    id, data: () => ({ name: id, ownerId: 'player', rules: [{ name: 'Birdies', pts: 3 }] }),
}));
const result = playerName => ({
    id: 'card', data: () => ({ uid: 'player', playerName, totalPoints: 6, ruleCounts: { Birdies: 2 } }),
});

let publishList, rounds;
function select(id) {
    UI.compSelect.value = id;
    UI.compSelect.dispatchEvent(new Event('change'));
}

beforeEach(() => {
    document.body.innerHTML = '<div id="active-comp-view"></div><div id="comp-empty-state"></div>';
    Object.assign(UI, {
        compSelect: document.createElement('select'),
        compLeaderboardHead: document.createElement('thead'),
        compLeaderboardTbody: document.createElement('tbody'),
        compRecentRoundsTbody: document.createElement('tbody'),
    });
    AppState.currentUser = { uid: 'player' };
    rounds = [];
    onSnapshot.mockImplementation((collection, publish) => {
        if (collection === 'competitions') {
            publishList = docs => publish({ docs });
            return vi.fn();
        }
        const unsubscribe = vi.fn();
        rounds.push({ publish, unsubscribe });
        return unsubscribe;
    });
    initCompetitions();
    publishList(competitions);
    select('spring');
    rounds[0].publish([result('Sam')]);
});

afterEach(() => {
    setActiveCompetition(null);
    document.body.replaceChildren();
});

it('removes the previous scores and delete controls while the next competition loads', () => {
    expect(UI.compRecentRoundsTbody.querySelector('button')).toBeTruthy();
    select('summer');
    expect(rounds[0].unsubscribe).toHaveBeenCalledOnce();
    expect(AppState.currentCompRounds).toEqual([]);
    expect(UI.compLeaderboardHead.rows).toHaveLength(0);
    expect(UI.compLeaderboardTbody.rows).toHaveLength(0);
    expect(UI.compRecentRoundsTbody.rows).toHaveLength(0);
    rounds[1].publish([result('Kim')]);
    expect(UI.compLeaderboardTbody.textContent).toContain('Kim');
    expect(UI.compRecentRoundsTbody.textContent).toContain('Kim');
});

it('ignores a late snapshot after switching away and back to the same competition', () => {
    select('summer');
    select('spring');
    rounds[2].publish([]);
    rounds[0].publish([result('Old score')]);
    expect(AppState.currentCompRounds).toEqual([]);
    expect(UI.compRecentRoundsTbody.rows).toHaveLength(0);
    expect(document.getElementById('comp-empty-state').classList.contains('hidden')).toBe(false);
});

it('releases the listener and selection when leaving the competition', () => {
    setActiveCompetition(null);
    expect(rounds[0].unsubscribe).toHaveBeenCalledOnce();
    expect(AppState.currentCompData).toBeNull();
    expect(AppState.currentCompRounds).toEqual([]);
    expect(document.getElementById('active-comp-view').classList.contains('hidden')).toBe(true);
});

it('keeps the current scores and subscription when the list is reordered', () => {
    publishList([...competitions].reverse());
    expect(UI.compSelect.value).toBe('spring');
    expect(rounds).toHaveLength(1);
    expect(rounds[0].unsubscribe).not.toHaveBeenCalled();
    expect(UI.compLeaderboardTbody.textContent).toContain('Sam');
});
