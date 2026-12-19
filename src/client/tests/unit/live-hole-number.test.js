import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { liveHoleNumber } from '../../../live-hole-number.js';
import { AppState } from '../../../state.js';

vi.mock('../../../state.js', () => ({ AppState: {} }));
vi.mock('../../../course-data.js', () => ({
    COURSE_DATA: {
        Club: {
            West: { physicalHoles: [19, 20, 21, 22, 23, 24, 25, 26, 27] },
            North: { physicalHoles: [10, 11, 12, 13, 14, 15, 16, 17, 18] },
            Twice: { physicalHoles: [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
        },
    },
}));

beforeEach(() => {
    Object.assign(AppState, {
        currentRoundCourseName: 'Club', currentRoundTee: 'West', currentRoundHoles: 9, currentHole: 2,
    });
    document.body.innerHTML = '<select id="oc-tee-select"><option>North</option></select>';
});
afterEach(() => document.body.replaceChildren());

it('uses the restored tee ahead of the setup picker for live and review labels', () => {
    expect(liveHoleNumber()).toBe(20);
    expect(liveHoleNumber(9)).toBe(27);
    expect(AppState.currentHole).toBe(2);
});

it('uses the picker for a legacy round, then falls back to the round number without a picker', () => {
    AppState.currentRoundTee = null;
    expect(liveHoleNumber()).toBe(11);
    document.body.replaceChildren();
    expect(liveHoleNumber()).toBe(2);
});

it('distinguishes two passes over the same nine greens', () => {
    AppState.currentRoundTee = 'Twice';
    AppState.currentRoundHoles = 18;
    expect(liveHoleNumber(2)).toBe(2);
    expect(liveHoleNumber(11)).toBe(11);
});
