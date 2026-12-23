import { describe, it, expect } from 'vitest';
import { computeCategoryInsights } from '../../src/insights.js';

describe('REPRO: computeCategoryInsights reports 0% GIR and 0% FIR when putts-only manual rounds have null gir/fwy', () => {
    it('must not treat unlogged (null) gir/fwy as 0% and flag them as Biggest opportunity', () => {
        // Manual round logging (src/app-v4.js:562-565) stores { putts: 32, fwy: null, gir: null }
        const rounds = [
            { id: '1', holesPlayed: 18, notCounting: false, stats: { putts: 32, fwy: null, gir: null } },
            { id: '2', holesPlayed: 18, notCounting: false, stats: { putts: 33, fwy: null, gir: null } },
            { id: '3', holesPlayed: 18, notCounting: false, stats: { putts: 31, fwy: null, gir: null } },
        ];

        const insights = computeCategoryInsights(rounds, 15);
        const gir = insights.categories.find(c => c.key === 'approach');
        const fir = insights.categories.find(c => c.key === 'driving');

        // Unlogged stats should be null/omitted, NOT 0%!
        expect(gir.yours).toBeNull();
        expect(fir.yours).toBeNull();
        expect(insights.focus.key).toBe('putting');
    });
    it('averages each category over the rounds that recorded it, including zero', () => {
        const rounds = [
            { holesPlayed: 9, stats: { putts: 15, gir: 0, fwy: 0 } },
            { holesPlayed: 18, stats: { putts: 30, gir: 9, fwy: null } },
            { holesPlayed: 18, stats: { putts: 30, gir: null, fwy: '9' } },
        ];
        const { categories } = computeCategoryInsights(rounds, 15);
        expect(categories.find(c => c.key === 'approach').yours).toBe(25);
        expect(categories.find(c => c.key === 'driving').yours).toBe(25);
    });
});
