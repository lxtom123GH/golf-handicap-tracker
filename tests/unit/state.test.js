import { expect, it, vi } from 'vitest';
import { AppState, mutateList } from '../../src/state.js';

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
