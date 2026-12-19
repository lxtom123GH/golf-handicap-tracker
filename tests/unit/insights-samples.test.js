import { describe, expect, it } from 'vitest';
import { computePuttDiagnostics, overallMissBias } from '../../src/insights.js';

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

describe('putts tagged for line, read or both', () => {
    const line = { club: 'Putter', puttLine: 'On Line' };
    const read = { club: 'Putter', puttRead: 'Good Read' };
    const both = { ...line, ...read };

    it('counts distinct tagged putts while each percentage uses its own observations', () => {
        const five = [both, both, line, read, { ...line, puttLine: 'Off Line' }];
        expect(computePuttDiagnostics([...five, null, { club: 'Putter' }])).toBeNull();
        expect(computePuttDiagnostics([...five, { ...read, puttRead: 'Misread' }])).toEqual({
            taps: 6, onLinePct: 75, goodReadPct: 75, verdict: null,
        });
    });

    it('reports read-only taps without implying an observed stroke', () => {
        expect(computePuttDiagnostics(Array(6).fill(read))).toEqual({
            taps: 6, onLinePct: null, goodReadPct: 100, verdict: null,
        });
    });
});
