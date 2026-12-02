import { describe, it, expect } from 'vitest';
import { computeMatchPlay, computeNassau } from '../../src/side-games.js';

describe('REPRO: Match play decided on the final hole prints invalid "1&0" / "2&0" instead of "1 UP" / "2 UP"', () => {
    const SI9 = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const mk = (uid, name, scores) => ({ uid, name, dailyHandicap: 0, scores });

    it('winning on hole 9 after being all square thru 8 should read "1 UP", not "1&0"', () => {
        const a = mk('a', 'Alice', { 1: 4, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 3 });
        const b = mk('b', 'Bob',   { 1: 4, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 4 });
        const r = computeMatchPlay(a, b, 9, SI9);
        expect(r.statusText).toBe('Alice wins 1 UP');
    });

    it('dormie 1 UP winning hole 9 to finish 2 UP should read "2 UP", not "2&0"', () => {
        const a = mk('a', 'Alice', { 1: 3, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 3 });
        const b = mk('b', 'Bob',   { 1: 4, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 9: 4 });
        const r = computeNassau(a, b, 9, SI9);
        expect(r.front.statusText).toBe('Alice wins 2 UP');
    });
});
