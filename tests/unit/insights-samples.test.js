import { describe, expect, it } from 'vitest';
import { overallMissBias } from '../../src/insights.js';

describe('approach miss sample', () => {
    const shots = (count, missPattern, club = '7i') =>
        Array.from({ length: count }, () => ({ club, missPattern }));

    it.each(['Driver', 'Putter'])('an on-target %s cannot unlock an aim hint after nine approaches', club => {
        const nine = [...shots(3, 'Left'), ...shots(6, 'On Target')];
        expect(overallMissBias([...nine, ...shots(1, 'On Target', club)])).toBeNull();
    });

    it('counts hits and misses over the same clubs when calculating the percentage', () => {
        const result = overallMissBias([
            ...shots(3, 'Short', 'Sand Wedge'), ...shots(7, 'On Target', '3 Wood'),
            ...shots(2, 'On Target', 'Driver'), ...shots(2, 'Right', 'Putter'),
            null, { club: '7i' }, ...shots(2, 'Unseen'),
        ]);
        expect(result).toEqual({ pattern: 'Short', n: 10, pct: 30 });
    });

    it('needs three matching misses even with ten observed finishes', () => {
        expect(overallMissBias(shots(10, 'On Target'))).toBeNull();
        expect(overallMissBias([...shots(2, 'Right'), ...shots(8, 'On Target')])).toBeNull();
    });
});
