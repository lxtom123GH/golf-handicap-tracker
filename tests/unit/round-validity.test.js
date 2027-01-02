import { expect, it } from 'vitest';
import { roundDifferential } from '../../src/differential.js';
import { countCountingHoles, isPerformanceRound, isValidRound } from '../../src/round-validity.js';

it('excludes a non-finite slope from both the differential and the counting holes', () => {
    const round = { adjustedGross: 85, rating: 72, slope: Infinity };
    expect(roundDifferential(round)).toBeNull();
    expect(countCountingHoles([round])).toBe(0);
    expect(isValidRound(round)).toBe(false);
});

it('returns a boolean when performance stats are absent', () => {
    expect(isPerformanceRound({})).toBe(false);
    expect(isPerformanceRound({ stats: null })).toBe(false);
    expect(isPerformanceRound({ stats: { putts: 30 } })).toBe(true);
});
