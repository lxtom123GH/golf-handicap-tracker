import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    shots: [],
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
    getDocs: vi.fn(async () => ({
        docs: h.shots.map(s => ({ data: () => s })),
    })),
}));

import { aggregateShotPatterns } from '../../src/analytics.js';

describe('REPRO: Coach Shot Dispersion includes abandoned planned:true shots in denominator, diluting percentages', () => {
    beforeEach(() => {
        h.shots = [
            // 5 real Driver shots, all Straight
            ...Array.from({ length: 5 }, () => ({ club: 'Driver', startLine: 'Straight', trajectory: 'Mid', shape: 'Straight', timestamp: new Date().toISOString() })),
            // 5 abandoned shot plans (never hit)
            ...Array.from({ length: 5 }, () => ({ club: 'Driver', planned: true, timestamp: new Date().toISOString() })),
        ];
        document.body.innerHTML = `<div id="coach-shot-dispersion"></div>`;
    });

    it('5 Straight shots + 5 unhit planned shots must report 100% Straight (5 shots), not 50% (10 shots)', async () => {
        await aggregateShotPatterns('u1');
        const text = document.getElementById('coach-shot-dispersion').textContent;
        expect(text).toContain('100%');
        expect(text).not.toContain('50%');
    });
});
