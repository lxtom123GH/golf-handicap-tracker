import { describe, expect, it, vi } from 'vitest';
import { formatHandicap, roundHandicap } from '../../src/handicap-decimal.js';
import { parseDeclaredIndex } from '../../src/whs.js';
import { checkCases } from './seeded-cases.js';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({}));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

describe('declared handicap properties', () => {
    it('round-trips through one decimal with ties toward positive infinity', () => {
        const edges = [-1000, -55, -5, -1, 0, 5, 55, 5400];
        checkCases(201, (int, i) => edges[i] ?? int(6401) - 1000, hundredths => {
            // Integer arithmetic keeps the oracle independent of decimal.js.
            const expected = Math.floor((hundredths + 5) / 10) / 10;
            const value = hundredths / 100;
            const text = formatHandicap(value);
            expect(text).toBe(expected.toFixed(1));
            expect(parseDeclaredIndex(text)).toBe(expected);
            expect(roundHandicap(value)).toBe(expected);
        });
    });

    it('canonicalizes signed and comma declarations idempotently', () => {
        checkCases(202, int => {
            const sign = ['', '+', '-'][int(3)];
            const magnitude = 1 + int(sign ? 1000 : 5400);
            const whole = Math.floor(magnitude / 100);
            const fraction = String(magnitude % 100).padStart(2, '0');
            const separator = int(2) ? ',' : '.';
            const text = ` \t${sign}${whole || ''}${separator}${fraction} `;
            return { text, value: (sign ? -magnitude : magnitude) / 100 };
        }, ({ text, value }) => {
            const parsed = parseDeclaredIndex(text);
            expect(parsed).toBe(value);
            const canonical = formatHandicap(parsed);
            expect(formatHandicap(parseDeclaredIndex(canonical))).toBe(canonical);
            expect(formatHandicap(canonical)).toBe(canonical);
        });
    });

    it('rejects a decimal too large to represent', () => {
        expect(parseDeclaredIndex('9'.repeat(309))).toBeNaN();
    });

    it('rejects trailing junk even after a valid numeric prefix', () => {
        const suffixes = ['abc', '%', 'e2', '.0', ',1', '+', '\0', ' 2', '９'];
        checkCases(204, int => {
            const suffix = suffixes[int(suffixes.length)];
            return `${int(54)}.${int(10)}${suffix}`;
        }, text => expect(parseDeclaredIndex(text)).toBeNaN());
    });

    it('returns a finite value or NaN for arbitrary prompt text without throwing', () => {
        checkCases(203, (int, i) => {
            if (i % 8 === 0) return '9'.repeat(300 + int(200));
            const chars = '0123456789+-,. eE\t\n\0∞−９';
            return Array.from({ length: int(48) }, () => chars[int(chars.length)]).join('');
        }, text => {
            const parsed = parseDeclaredIndex(text);
            expect(Number.isFinite(parsed) || Number.isNaN(parsed)).toBe(true);
        });
    });
});
