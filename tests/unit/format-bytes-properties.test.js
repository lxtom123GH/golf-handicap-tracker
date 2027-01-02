import { describe, expect, it, vi } from 'vitest';
import { formatBytes } from '../../src/videos.js';
import { checkCases } from './seeded-cases.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, storage: {}, auth: {}, functions: {} }));
vi.mock('../../src/modules/score-input.js', () => ({ showToast: vi.fn() }));

const MB = 2 ** 20;
const GB = 2 ** 30;

describe('video size display properties', () => {
    it('round-trips byte counts within half a display increment', () => {
        const edges = [0, 1, MB / 2 - 1, MB / 2, GB - 1, GB, GB + 1];
        checkCases(301, (int, i) => edges[i] ?? int(i % 2 ? GB : 16 * GB), bytes => {
            const label = formatBytes(bytes);
            expect(label).toMatch(bytes < GB ? /^\d+ MB$/ : /^\d+\.\d GB$/);
            const [value, unit] = label.split(' ');
            const displayed = Number(value) * (unit === 'MB' ? MB : GB);
            const increment = unit === 'MB' ? MB : GB / 10;
            expect(Math.abs(displayed - bytes)).toBeLessThanOrEqual(increment / 2);
        });
    });

    it('handles nonpositive and nonnumeric inputs without throwing', () => {
        checkCases(302, (int, i) => {
            const n = int(GB);
            return [-n, String(n), [n], { bytes: n }, null, NaN, Infinity][i % 7];
        }, input => expect(formatBytes(input)).toBe('0 MB'));
    });
});
