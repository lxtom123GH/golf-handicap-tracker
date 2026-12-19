import { afterEach, expect, it, vi } from 'vitest';
import { hasRoundBackup, markRoundBackupUnsynced, pruneRoundBackups, writeRoundBackup } from '../../src/persistence.js';

vi.mock('../../src/oncourse.js', () => ({ loadHole: vi.fn(), resumeGpsIfWasOn: vi.fn() }));
vi.mock('../../src/diagnostics/recorder.js', () => ({ releaseRecorderStorage: () => false }));

afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
});

it('prunes in numeric time order independently of insertion order and repeated pruning', () => {
    const times = [2, 10, 41, 100, 101, 1000, 1001];
    for (let offset = 0; offset < times.length; offset++) {
        for (const keep of [0, 1, 5, times.length]) {
            localStorage.clear();
            localStorage.setItem('golf_round_state', 'active');
            for (const time of [...times.slice(offset), ...times.slice(0, offset)]) {
                localStorage.setItem('round_backup_' + time, JSON.stringify({ roundId: 'r' + time }));
            }
            expect(pruneRoundBackups(keep)).toBe(times.length - keep);
            expect(pruneRoundBackups(keep)).toBe(0);
            expect(times.filter(time => hasRoundBackup('r' + time))).toEqual(times.slice(times.length - keep));
            expect(localStorage.getItem('golf_round_state')).toBe('active');
        }
    }
});

it('can still find and correct a backup alongside malformed JSON and repeated round IDs', () => {
    for (const bad of ['{', 'null', '[]', '"unfinished']) {
        localStorage.setItem('round_backup_1', bad);
        for (const time of [2, 3]) {
            localStorage.setItem('round_backup_' + time, JSON.stringify({ roundId: 'r', synced: true }));
        }
        expect(hasRoundBackup('r')).toBe(true);
        expect(hasRoundBackup('missing')).toBe(false);
        for (let i = 0; i < 2; i++) markRoundBackupUnsynced('round_backup_2');
        expect(JSON.parse(localStorage.getItem('round_backup_2')).synced).toBe(false);
        expect(JSON.parse(localStorage.getItem('round_backup_3')).synced).toBe(true);
        expect(localStorage.getItem('round_backup_1')).toBe(bad);
    }
});

it('keeps the last five writes distinct when the clock repeats a millisecond', () => {
    const clock = vi.spyOn(Date, 'now');
    const keys = [];
    for (let i = 0; i < 12; i++) {
        clock.mockReturnValue(1000 + Math.floor(i / 3));
        keys.push(writeRoundBackup({ roundId: 'r' + i, synced: true }));
    }
    markRoundBackupUnsynced(keys[8]);
    expect(localStorage.length).toBe(5);
    keys.forEach((key, i) => {
        const backup = JSON.parse(localStorage.getItem(key));
        expect(backup).toEqual(i < 7 ? null : { roundId: 'r' + i, synced: i !== 8 });
    });
});
