import { describe, expect, it } from 'vitest';
import {
    computeClubTendencies, computeDrillImpact, computeMilestones, computePuttDiagnostics,
    computeStrategyComparison, overallMissBias,
} from '../../src/insights.js';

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

    it.each([
        [1, 5, null],
        [5, 1, null],
        [2, 4, null],
        [3, 3, null],
        [5, 5, null],
        [6, 2, null],
        [2, 6, null],
        [6, 3, 'stroke'],
        [3, 6, 'stroke'],
    ])('shows percentages for %i line and %i read tags but needs three of each and six of one for advice', (lines, reads, verdict) => {
        const shots = [
            ...Array(lines).fill({ ...line, puttLine: 'Off Line' }),
            ...Array(reads).fill(read),
        ];
        expect(computePuttDiagnostics(shots)).toEqual({
            taps: lines + reads, onLinePct: 0, goodReadPct: 100, verdict,
            lineOn: 0, lineN: lines, readGood: reads, readN: reads,
        });
    });

    it('counts distinct tagged putts while each percentage uses its own observations', () => {
        const five = [both, both, line, read, { ...line, puttLine: 'Off Line' }];
        expect(computePuttDiagnostics([...five, null, { club: 'Putter' }])).toBeNull();
        expect(computePuttDiagnostics([...five, { ...read, puttRead: 'Misread' }])).toEqual({
            taps: 6, onLinePct: 75, goodReadPct: 75, verdict: null,
            lineOn: 3, lineN: 4, readGood: 3, readN: 4,
        });
    });

    it('reports read-only taps without implying an observed stroke', () => {
        expect(computePuttDiagnostics(Array(6).fill(read))).toEqual({
            taps: 6, onLinePct: null, goodReadPct: 100, verdict: null,
            lineOn: 0, lineN: 0, readGood: 6, readN: 6,
        });
    });
});

it('requires five played shots with a club before reporting a tendency', () => {
    const fade = { club: '7i', shape: 'Fade', startLine: 'Right' };
    const shots = [null, {}, { ...fade, planned: true }, ...Array(4).fill(fade)];
    expect(computeClubTendencies(shots)).toEqual([]);
    expect(computeClubTendencies([...shots, { club: '7i', startLine: 'Straight' }])).toMatchObject([
        { club: '7i', count: 5, straightPct: 20, topMiss: 'Right', lines: { Right: 4, Straight: 1 } },
    ]);
});

describe('round samples', () => {
    const completed = new Date(2026, 6, 10, 12).getTime();
    const timestamp = days => ({ toDate: () => new Date(completed + days * 86400000) });
    const nine = (days, putts) => ({
        holesPlayed: 9, date: timestamp(days), stats: { putts, gir: 2, fwy: 3 },
    });

    it('uses the closest eligible rounds and puts a round at drill completion in the after group', () => {
        const rounds = [
            nine(5, 23), nine(-3, 19), null, nine(-4, 21), nine(0, 14),
            { ...nine(2, 15), totalStableford: 17 }, nine(-6, 22),
            { ...nine(-1, 10), notCounting: true }, { date: timestamp(1) }, nine(-2, 0),
        ];
        expect(computeDrillImpact(rounds, completed, 2)).toEqual({
            before: { rounds: 2, putts: 40, gir: 4, fwy: 6, stableford: null },
            after: { rounds: 2, putts: 29, gir: 4, fwy: 6, stableford: 34 },
        });
    });

    it('averages strategy metrics over their own samples and scales nines to eighteen', () => {
        const rounds = [
            nine(0, 15), { date: timestamp(1), totalStableford: 36 },
            { ...nine(2, 18), totalStableford: 16 }, { date: timestamp(3), stats: {} },
            null, { totalStableford: 1 }, { ...nine(1, 25), notCounting: true },
        ];
        const [row] = computeStrategyComparison(rounds, [{ name: 'July', start: '2026-07-01' }]);
        expect(row).toMatchObject({ rounds: 4, putts: 33, stableford: 34, tiger5: null, tiger5Rounds: 0 });
    });

    it('compares nine-hole points only against other nines without awarding missing gross or stats', () => {
        const prior = [
            { holesPlayed: 18, totalStableford: 40 },
            { ...nine(-2, 17), totalGross: 47, totalStableford: 15 },
            { holesPlayed: 9 },
        ];
        const current = { holesPlayed: 9, totalStableford: 18 };
        expect(computeMilestones(current, prior)).toEqual([expect.stringContaining('18 points')]);
        expect(computeMilestones({ ...current, totalStableford: 0 }, prior)).toEqual([]);
    });
});
