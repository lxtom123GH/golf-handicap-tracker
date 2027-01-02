import { afterEach, expect, it, vi } from 'vitest';
import { hasRoundBackup, initializeAppRouting, markRoundSaved } from '../../persistence.js';
import { loadHole, resumeGpsIfWasOn } from '../../oncourse.js';
import { nextShotNumber } from '../../round-shot-number.js';
import { AppState } from '../../state.js';

vi.mock('../../oncourse.js', () => ({ loadHole: vi.fn(), resumeGpsIfWasOn: vi.fn() }));
vi.mock('../../diagnostics/recorder.js', () => ({ releaseRecorderStorage: vi.fn() }));

afterEach(() => {
    AppState.activeRoundId = null;
    localStorage.clear();
});

it('uses the saved marker even after the backup itself was pruned', () => {
    markRoundSaved('round_100');
    expect(hasRoundBackup('round_100')).toBe(true);
    expect(hasRoundBackup('round_101')).toBe(false);
});

it('uses timestamps only for legacy backups and skips damaged records', () => {
    localStorage.setItem('round_backup_150', JSON.stringify({ synced: false }));
    localStorage.setItem('round_backup_200', JSON.stringify({ roundId: 'round_175' }));
    localStorage.setItem('round_backup_250', '{');
    expect(hasRoundBackup('round_100')).toBe(true);
    expect(hasRoundBackup('round_175')).toBe(true);
    expect(hasRoundBackup('round_160')).toBe(false);
});

it.each([
    [5, [{ shotNumber: 2 }], 6],
    [2, [{ shotNumber: 4 }, { shotNumber: 1 }], 5],
    [0, [{}, { hole: 8 }], 3],
])('resumes from score %i and logged strokes %j before presenting the round', (score, shots, next) => {
    localStorage.setItem('golf_round_state', JSON.stringify({
        activeRoundId: 'round_100', currentHole: 8,
        liveRoundGroups: [{ uid: 'partner', scores: { 8: 9 } }, { uid: 'me', scores: { 8: score } }],
        currentHoleShots: [...shots, { hole: 7, shotNumber: 9 }, { planned: true, shotNumber: 8 }],
    }));
    AppState.currentUser = { uid: 'me' };
    initializeAppRouting();
    expect(nextShotNumber()).toBe(next);
    expect(loadHole).not.toHaveBeenCalled();
    expect(resumeGpsIfWasOn).not.toHaveBeenCalled();
});
