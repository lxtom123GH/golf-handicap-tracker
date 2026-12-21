import { expect, it, vi } from 'vitest';
import { AppState, mutateList, normalizeRoundDoc, normalizeUserDoc, normalizePracticeRound, normalizePracticePlan } from '../../src/state.js';

it('mutateList keeps earlier players when publishing an updated profile map', () => {
    const initial = AppState.profileUsersMap;
    const previous = { u1: 'Alex' };
    AppState.profileUsersMap = previous;
    const changed = vi.fn();
    window.addEventListener('stateChange', changed);
    try {
        mutateList('profileUsersMap', map => { map.u2 = 'Sam'; });

        expect(previous).toEqual({ u1: 'Alex' });
        expect(AppState.profileUsersMap).toEqual({ u1: 'Alex', u2: 'Sam' });
        expect(changed).toHaveBeenCalledTimes(1);
        const { detail } = changed.mock.calls[0][0];
        expect(detail.property).toBe('profileUsersMap');
        expect(detail.oldValue).toBe(previous);
        expect(detail.newValue).toBe(AppState.profileUsersMap);
    } finally {
        window.removeEventListener('stateChange', changed);
        AppState.profileUsersMap = initial;
    }
});

it('replaying profile updates keeps the last value per ID and leaves earlier snapshots intact', () => {
    const initial = AppState.profileUsersMap;
    try {
        for (const size of [1, 2, 3, 5]) {
            AppState.profileUsersMap = { existing: 'Member' };
            const updates = Array.from({ length: 12 }, (_, i) => ['u' + (i % size), 'Player ' + i]);
            const expected = { existing: 'Member', ...Object.fromEntries(updates) };
            for (let pass = 0; pass < 2; pass++) {
                for (const [id, name] of updates) {
                    const previous = Object.freeze(AppState.profileUsersMap);
                    mutateList('profileUsersMap', map => { map[id] = name; });
                    expect(AppState.profileUsersMap).not.toBe(previous);
                }
                expect(AppState.profileUsersMap).toEqual(expected);
            }
        }
    } finally {
        AppState.profileUsersMap = initial;
    }
});

it('normalising again preserves document values and ordered entries', () => {
    for (const score of [undefined, null, '72', NaN, Infinity, 0, 72]) {
        for (const userId of [null, 'u1', 'u2']) {
            const raw = Object.freeze({
                id: 'r1', userId, courseName: 'North', score, adjustedGross: score,
                holes: Object.freeze([9, 1, 2]), sideGame: 'bbb', bbbAwards: { 9: { bingo: 'u1' } },
                steps: Object.freeze(['Step 1: Aim', 'Step 2: Swing']), data: score
            });
            for (const normalize of [normalizeRoundDoc, normalizeUserDoc, normalizePracticeRound, normalizePracticePlan]) {
                const once = normalize(raw);
                expect(normalize(once)).toStrictEqual(once);
                expect(once.holes).toEqual([9, 1, 2]);
                expect(once.id).toBe('r1');
            }
        }
    }
});
