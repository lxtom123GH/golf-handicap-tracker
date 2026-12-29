import { afterEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { loadRoundState } from '../../src/persistence.js';

const demo = 'demo-golf-tracker';
afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.doUnmock('../../src/firebase-config.js');
    vi.resetModules();
});

it.each([
    ['localhost', demo, '', false],
    ['localhost', 'another-project', '1', false],
    ['localhost.example', demo, '1', false],
    ['127.0.0.1', demo, '1', true],
    ['localhost', demo, '1', true]
])('requires explicit opt-in on a local demo client (%s, %s, %s)', async (hostname, projectId, flag, expected) => {
    localStorage.setItem('saveRepair', '1');
    vi.stubGlobal('location', { hostname, search: '?saveRepair=1' });
    vi.stubEnv('VITE_SAVE_REPAIR', flag);
    vi.doMock('../../src/firebase-config.js', () => ({ db: { app: { options: { projectId } } } }));
    expect((await import('../../src/save-mode.js')).saveRepair).toBe(expected);
});

it.each(['draft', 'waiting', 'refused'])('does not resubmit or erase a protected %s as an ordinary round', kind => {
    const snapshot = { activeRoundId: 'test', roundOwnerUid: 'alex', liveRoundGroups: [{ uid: 'alex', scores: { 1: 5 } }] };
    if (kind === 'draft') snapshot.draftUid = 'alex';
    const key = kind === 'draft' ? 'golf_draft_["test","alex","alex"]' : 'golf_sending_test_alex';
    const protectedCopy = JSON.stringify(kind === 'draft' ? snapshot : { snapshot, refused: kind === 'refused' });
    localStorage.setItem(key, protectedCopy);
    localStorage.setItem('golf_round_state', JSON.stringify(snapshot));
    expect(loadRoundState('alex')).toBe(false);
    expect(AppState.activeRoundId).toBeFalsy();
    expect(localStorage.getItem(key)).toBe(protectedCopy);
});
