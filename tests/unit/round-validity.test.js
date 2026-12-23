import { describe, expect, it } from 'vitest';
import { appExcludedReason, countCountingHoles, countCountingRounds, isCountingRound, isValidRound } from '../../src/round-validity.js';
import { gaScoreRecord } from '../../src/ga-score-record.js';
import { normalizeRoundDoc } from '../../src/state.js';

const nine = { id: 'nine', rating: 36, slope: 113, adjustedGross: 34, holesPlayed: 9 };

describe('counting rounds and pairing use the same eligible scores', () => {
    it('does not credit nine holes for a slope the differential cannot use', () => {
        const invalid = { ...nine, slope: Infinity };
        expect(gaScoreRecord([invalid]).pending).toEqual([]);
        expect(isValidRound(invalid)).toBe(false);
        expect(countCountingHoles([invalid])).toBe(0);
    });

    it.each([0, 8, 13, '9'])('does not promote an explicit unsupported length (%j) to an 18', holesPlayed => {
        const raw = { ...nine, holesPlayed };
        const normalized = normalizeRoundDoc(raw);
        expect(countCountingRounds([raw, normalized])).toBe(0);
        expect(countCountingHoles([raw, normalized])).toBe(0);
        expect(gaScoreRecord([normalized]).completed).toEqual([]);
        expect(appExcludedReason(normalized)).toMatch(/holes/i);
    });

    it('retains the legacy 18 fallback for a missing length', () => {
        const old = { rating: 72, slope: 113, adjustedGross: 73 };
        expect(countCountingHoles([old, normalizeRoundDoc(old)])).toBe(36);
    });

    it('a saved exclusion reason keeps a DNF from pairing even if the flag is missing', () => {
        const dnf = { ...nine, id: 'short', notCountingReason: 'Only 6 holes scored.' };
        expect(isCountingRound(dnf)).toBe(false);
        expect(normalizeRoundDoc(dnf).notCounting).toBe(true);
        expect(gaScoreRecord([dnf, nine]).pending).toEqual(['nine']);
    });

    it('pairs two equal under-par nines around an excluded score', () => {
        const rounds = [{ ...nine, id: 'new', notCountingReason: ' ' }, { ...nine, notCounting: true }, nine];
        expect(countCountingHoles(rounds)).toBe(18);
        expect(gaScoreRecord(rounds).completed).toMatchObject([{ ids: ['nine', 'new'], diff: -4 }]);
    });
});
