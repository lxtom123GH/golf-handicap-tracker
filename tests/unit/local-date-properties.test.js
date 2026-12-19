import { describe, expect, it } from 'vitest';
import { parseLocalDate, toLocalDateString } from '../../src/dates.js';
import { checkCases } from './seeded-cases.js';

const pad = (n, width = 2) => String(n).padStart(width, '0');

describe('local calendar properties', () => {
    it('keeps the four digits of a year before 1000', () => {
        expect(toLocalDateString(parseLocalDate('0042-01-05'))).toBe('0042-01-05');
    });

    it('accepts leap day in year 0000', () => {
        expect(parseLocalDate('0000-02-29')).toBeInstanceOf(Date);
    });

    it('round-trips local days and keeps the canonical text stable', () => {
        checkCases(101, (int, i) => {
            // Sample real local days, including month ends and short years.
            const d = new Date(2000, 0, 1, 12);
            d.setFullYear(int(i % 4 === 0 ? 1000 : 10000), int(12), 1 + int(31));
            return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
        }, ([year, month, day]) => {
            const text = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
            const parsed = parseLocalDate(` \t${text}\n`);
            expect(parsed).toBeInstanceOf(Date);
            expect([parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate()])
                .toEqual([year, month, day]);
            const canonical = toLocalDateString(parsed);
            expect(canonical).toBe(text);
            expect(parseLocalDate(canonical).getTime()).toBe(parsed.getTime());
        });
    });

    it('rejects impossible days instead of rolling into the next month', () => {
        checkCases(102, int => {
            const year = int(10000);
            const month = 1 + int(12);
            const end = new Date(0);
            end.setUTCFullYear(year, month, 0);
            const day = end.getUTCDate() + 1 + int(3);
            return `${pad(year, 4)}-${pad(month)}-${day}`;
        }, text => expect(parseLocalDate(text)).toBeNull());
    });

    it('handles arbitrary text without throwing or silently dropping junk', () => {
        checkCases(103, (int, i) => {
            const noise = String.fromCharCode(...Array.from({ length: int(64) }, () => int(65536)));
            return i % 2 ? noise : `2026-01-01${noise}`;
        }, text => {
            const parsed = parseLocalDate(text);
            if (parsed !== null) expect(toLocalDateString(parsed)).toBe(text.trim());
        });
    });
});
