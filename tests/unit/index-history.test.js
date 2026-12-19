import { describe, expect, it } from 'vitest';
import { mergeIndexHistories, planIndexHistoryMigration, stableJson } from '../../src/index-history.js';

const early = { date: '2026-03-01', index: '12.0' };
const late = { date: '2026-03-02', index: '11.4' };
const profile = (...indexHistory) => ({ indexHistory });

describe('merged handicap history', () => {
    it('deduplicates date/index pairs but retains corrections at the same instant in input order', () => {
        const corrected = { ...early, index: '11.9' };
        const stored = Object.freeze([late, early]);
        const legacy = Object.freeze([{ ...early }, corrected]);
        expect(mergeIndexHistories(stored, legacy)).toEqual([early, corrected, late]);
    });

    it('retains unreadable dates before dated entries and ignores malformed lists and values', () => {
        const missing = { index: '13.2' };
        const invalid = { date: 'unknown', index: '13.1' };
        expect(mergeIndexHistories(null, {}, [late, null, missing, 42], [invalid, early]))
            .toEqual([missing, invalid, early, late]);
    });

    it('keeps the newest 50 distinct publications across both sources', () => {
        const entries = Array.from({ length: 51 }, (_, i) => ({
            date: new Date(Date.UTC(2026, 0, i + 1)).toISOString(), index: '8.5',
        }));
        // The newest entry replaces the oldest even though the list length stays the same.
        const stored = profile(...entries.slice(0, 50));
        expect(planIndexHistoryMigration(profile(entries[50], entries[49]), stored)).toEqual({
            action: 'merge-and-strip', history: entries.slice(1), legacyCount: 2, privateCount: 50,
        });
    });
});

describe('handicap history migration plan', () => {
    it('copies legacy history chronologically, then does nothing on a second run', () => {
        const plan = planIndexHistoryMigration(profile(late, early), null);
        expect(plan).toEqual({
            action: 'copy-and-strip', history: [early, late], legacyCount: 2, privateCount: 0,
        });
        expect(planIndexHistoryMigration({}, { indexHistory: plan.history })).toEqual({
            action: 'none', history: null, legacyCount: 0, privateCount: 2,
        });
    });

    it('leaves private entries alone when the profile is missing', () => {
        expect(planIndexHistoryMigration(null, profile(late))).toEqual({
            action: 'none', history: null, legacyCount: 0, privateCount: 1,
        });
    });

    it.each([[null], [[]], [[early]]])('strips a redundant field without rewriting private history (%j)', legacy => {
        expect(planIndexHistoryMigration({ indexHistory: legacy }, profile(early, late))).toMatchObject({
            action: 'strip', history: null, privateCount: 2,
        });
    });

    it('adds older publications without replacing the newer private index', () => {
        expect(planIndexHistoryMigration(profile(early), profile(late))).toEqual({
            action: 'merge-and-strip', history: [early, late], legacyCount: 1, privateCount: 1,
        });
    });

    it('compares maps by content and timestamps by instant, preserving history order', () => {
        const stamp = { toDate: () => new Date('2026-03-01T10:00:00+10:00') };
        const entry = { index: '12.0', date: stamp, reason: null };
        const equivalent = { date: '2026-03-01T00:00:00.000Z', reason: null, index: '12.0' };
        expect(stableJson([entry, late])).toBe(stableJson([equivalent, late]));
        expect(stableJson([entry, late])).not.toBe(stableJson([late, equivalent]));
    });
});
