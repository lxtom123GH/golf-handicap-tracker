import { expect, it, vi } from 'vitest';
import { calculateIndex } from '../../src/whs.js';
import { gaScoreRecord } from '../../src/ga-score-record.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {} }));
vi.mock('../../src/ga-score-record.js', { spy: true });

const full = id => ({ id, slope: 113, rating: 72, adjustedGross: 102, holesPlayed: 18 });
const nine = id => ({ ...full(id), rating: 36, adjustedGross: 51, holesPlayed: 9 });
const cards = Array.from({ length: 20 }, (_, i) => full('r' + i));

// The best differentials tie. Preserve the order of the IDs and every explainer
// field as well as the displayed index, including at the 19/20 score boundary.
it.each([
    { name: 'twenty plus an expired nine', rows: [...cards, nine('old')], low: 10, capped: true, of: 20 },
    { name: 'no low index', rows: cards, low: null, capped: false, of: 20 },
    { name: 'excluded nine completes a pair', rows: [
        ...cards.slice(0, 19), { ...nine('excluded'), notCounting: true }, nine('old')
    ], low: 10, capped: true, of: 19, pending: 1 },
    { name: 'invalid nine leaves a pending score', rows: [
        ...cards.slice(0, 19), { ...nine('bad'), slope: Infinity }, nine('old')
    ], low: 10, capped: false, of: 19, pending: 1 }
])('preserves index bytes for $name', ({ rows, low, capped, of, pending = 0 }) => {
    const scoresUsed = of === 20 ? 8 : 7;
    const expected = {
        index: capped ? '15.0' : '30.0',
        usedIds: cards.slice(0, scoresUsed).map(r => r.id),
        details: {
            pendingNines: pending, scoresUsed, of, adj: 0, lowHI: low,
            softCapped: capped, hardCapped: capped, preCap: 30
        }
    };
    expect(JSON.stringify(calculateIndex(rows, low))).toBe(JSON.stringify(expected));
});

it.each([10, null])('builds a long score record once with low index %s', low => {
    gaScoreRecord.mockClear();
    calculateIndex([...cards, { ...full('extra'), notCounting: true }], low);
    expect(gaScoreRecord).toHaveBeenCalledTimes(1);
});
