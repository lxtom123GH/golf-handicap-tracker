import { describe, it, expect } from 'vitest';
import { competitionHandicap, competitionStartingPoints } from '../../src/competition-starting-points.js';
import { strokesReceived } from '../../src/stroke-allocation.js';

const calc = (value) => ({ enabled: true, type: 'handicap_calculated', value });

describe('competitionHandicap (cross-review 17 Dec #184)', () => {
    it('rounds the index to a whole number, ties toward +infinity', () => {
        expect(competitionHandicap('18.4')).toBe(18);
        expect(competitionHandicap('18.5')).toBe(19);
        expect(competitionHandicap('-1.5')).toBe(-1); // +1.5 plays off +1
    });

    it('halves the index for nine holes before rounding', () => {
        expect(competitionHandicap('18.0', 9)).toBe(9);
        expect(competitionHandicap('17.0', 9)).toBe(9); // 8.5 rounds up
        expect(competitionHandicap('-2.4', 9)).toBe(-1);
    });

    it('unknown is not scratch', () => {
        for (const v of [null, undefined, '', 'N/A']) expect(competitionHandicap(v)).toBeNull();
    });
});

describe('competitionStartingPoints', () => {
    it('round rule: base minus the handicap once', () => {
        expect(competitionStartingPoints({ round: calc(36) }, '18.0', 18).points).toBe(18);
        expect(competitionStartingPoints({ round: calc(36) }, '18.0', 9).points).toBe(27);
    });

    it('hole rule: base minus the strokes received on each hole by stroke index', () => {
        // 22 strokes over 18 holes: 2 on SI 1-4, 1 on the rest.
        const expected = Array.from({ length: 18 }, (_, i) => 2 - strokesReceived(22, i + 1, 18))
            .reduce((a, b) => a + b, 0);
        expect(expected).toBe(36 - 22);
        expect(competitionStartingPoints({ hole: calc(2) }, '22.0', 18)).toEqual({ points: 14, handicap: 22 });
    });

    it('hole rule for a plus handicap gives strokes back', () => {
        expect(competitionStartingPoints({ hole: calc(2) }, '-3.0', 18)).toEqual({ points: 39, handicap: -3 });
    });

    it('a fractional per-hole base stays exact', () => {
        expect(competitionStartingPoints({ hole: calc(0.1) }, '0', 18).points).toBe(0.1 * 18);
    });

    it('fixed rules are unchanged and need no index', () => {
        const sp = { round: { enabled: true, type: 'fixed', value: 10 }, hole: { enabled: true, type: 'fixed', value: 2 } };
        expect(competitionStartingPoints(sp, null, 9)).toEqual({ points: 28, handicap: null });
    });

    it('a handicap rule without an index cannot be scored', () => {
        expect(competitionStartingPoints({ hole: calc(2) }, 'N/A', 18)).toEqual({ points: null, handicap: null });
    });

    it('disabled rules add nothing', () => {
        expect(competitionStartingPoints({ round: { ...calc(36), enabled: false } }, null, 18).points).toBe(0);
        expect(competitionStartingPoints({}, null, 18).points).toBe(0);
    });
});
