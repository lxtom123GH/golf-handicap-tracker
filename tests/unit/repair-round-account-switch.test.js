import '../helpers/enable-save-repair.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { forgetRoundInMemory, loadRoundState, presentRestoredRound } from '../../src/persistence.js';
import { loadHole } from '../../src/oncourse.js';

vi.mock('../../src/oncourse.js', () => ({ loadHole: vi.fn(), resumeGpsIfWasOn: vi.fn(), resumeGroupSave: vi.fn() }));

const key = 'golf_round_state';

beforeEach(() => {
    forgetRoundInMemory();
    localStorage.clear();
    document.body.classList.remove('round-active');
    loadHole.mockClear();
});

function bootAs(uid) {
    forgetRoundInMemory();
    AppState.currentUser = null;
    expect(loadRoundState()).toBe(true);
    AppState.currentUser = { uid };
    window.dispatchEvent(new Event('pagehide'));
    presentRestoredRound(uid);
}

it.each(['partner', 'other'])('starts a fresh session for %s on the same device', uid => {
    AppState.currentUser = { uid: 'scorer' };
    AppState.liveRoundGroups = [{ uid: 'scorer' }, { uid: 'partner' }];
    AppState.currentLiveCompId = 'comp_1';
    AppState.currentLiveCompRules = ['stableford'];
    AppState.currentShotData = { id: 'shot_1', roundId: 'round_1', uid: 'scorer' };
    AppState.currentHoleShots = [AppState.currentShotData];
    AppState.activeRoundId = 'round_1';
    const saved = localStorage.getItem(key);

    bootAs(uid);
    expect(AppState.activeRoundId).toBeNull();
    expect(AppState.liveRoundGroups).toEqual([]);
    expect(AppState.currentLiveCompId).toBeNull();
    expect(AppState.currentLiveCompRules).toEqual([]);
    expect(AppState.currentShotData).toEqual({});
    expect(AppState.currentHoleShots).toEqual([]);
    expect(loadHole).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe(saved);

    bootAs('scorer');
    expect(loadHole).toHaveBeenCalledOnce();
    expect(AppState.activeRoundId).toBe('round_1');
    expect(AppState.currentLiveCompId).toBe('comp_1');
    expect(AppState.currentShotData.id).toBe('shot_1');
});

it('resumes an earlier single-player snapshot for its listed player', () => {
    localStorage.setItem(key, JSON.stringify({
        activeRoundId: 'earlier', liveRoundGroups: [{ uid: 'scorer' }],
    }));
    bootAs('scorer');
    expect(loadHole).toHaveBeenCalledOnce();
    expect(AppState.activeRoundId).toBe('earlier');
});

it('retains the scorer when an earlier group round is resumed and saved again', () => {
    localStorage.setItem(key, JSON.stringify({
        activeRoundId: 'earlier', liveRoundGroups: [{ uid: 'scorer' }, { uid: 'partner' }],
    }));
    bootAs('scorer');
    expect(loadHole).toHaveBeenCalledOnce();
    AppState.currentHole = 2;
    bootAs('partner');
    expect(AppState.activeRoundId).toBeNull();
    bootAs('scorer');
    expect(AppState.currentHole).toBe(2);
    expect(AppState.activeRoundId).toBe('earlier');
});
