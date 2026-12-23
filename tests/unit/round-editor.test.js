import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { forgetRoundInMemory, initializeAppRouting } from '../../src/persistence.js';
import { endRoundCleanup } from '../../src/oncourse.js';
import { bindStartRound } from '../../src/modules/event-binders.js';
import { UI } from '../../src/ui.js';

vi.mock('../../src/firebase-config.js', () => ({ auth: {}, db: {}, functions: {} }));

const key = 'golf_round_state';
const saved = JSON.stringify({
    activeRoundId: 'first', roundOwnerUid: 'me',
    liveRoundGroups: [{ uid: 'me', scores: { 1: 1 } }],
});

function mockEditor({ available = true, beforeGrant = () => {} } = {}) {
    const released = vi.fn();
    const request = vi.fn(async (_name, _options, useLock) => {
        if (!available) return useLock(null);
        beforeGrant();
        await useLock({});
        released();
    });
    vi.spyOn(window, 'navigator', 'get').mockReturnValue({ locks: { request } });
    return { request, released };
}

beforeEach(() => {
    AppState.currentUser = { uid: 'me' };
    localStorage.setItem(key, saved);
    document.body.innerHTML = `
        <div id="oncourse-setup">
            <div id="oc-round-in-use" class="hidden"><p role="status"></p><button></button></div>
            <input id="oc-stat-par" value="72">
        </div>
        <div id="oncourse-hub"></div>`;
});

afterEach(() => {
    forgetRoundInMemory();
    vi.restoreAllMocks();
    localStorage.clear();
});

it('keeps the second tab off the scorecard while another tab is scoring', async () => {
    const { request } = mockEditor({ available: false });
    await initializeAppRouting();
    expect(request).toHaveBeenCalledWith('golf_round_state:editor', { ifAvailable: true }, expect.any(Function));
    expect(AppState.activeRoundId).toBeNull();
    expect(document.querySelector('#oc-round-in-use.hidden')).toBeNull();
    expect(document.querySelector('[role=status]').textContent).toMatch(/scoring in another tab/i);
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(key)).toBe(saved);
});

it.each([false, true])('releases on end or abandon even if the slot was replaced (%s)', async replaced => {
    const { released } = mockEditor();
    await initializeAppRouting();
    expect(AppState.activeRoundId).toBe('first');
    expect(released).not.toHaveBeenCalled();
    const other = JSON.stringify({ activeRoundId: 'next' });
    if (replaced) localStorage.setItem(key, other);
    endRoundCleanup();
    await Promise.resolve();
    expect(released).toHaveBeenCalledOnce();
    expect(localStorage.getItem(key)).toBe(replaced ? other : null);
});

it('releases when the round ends while restore waits for the lock', async () => {
    const { released } = mockEditor({ beforeGrant: () => localStorage.removeItem(key) });
    await initializeAppRouting();
    expect(released).toHaveBeenCalledOnce();
    expect(AppState.activeRoundId).toBeNull();
});

it('releases on a cancelled replacement so the original scorer can resume', async () => {
    const { released, request } = mockEditor();
    UI.btnOcStart = document.createElement('button');
    UI.ocCourseSelect = { value: 'Custom Course' };
    UI.ocTeeSelect = { value: '' };
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await bindStartRound()();
    expect(request).toHaveBeenCalledWith('golf_round_state:editor', { ifAvailable: true }, expect.any(Function));
    expect(released).toHaveBeenCalledOnce();
    expect(AppState.activeRoundId).toBeNull();
    expect(localStorage.getItem(key)).toBe(saved);
});

it('refuses to edit in a browser without Web Locks and leaves the saved round alone', async () => {
    vi.spyOn(window, 'navigator', 'get').mockReturnValue({});
    await initializeAppRouting();
    expect(AppState.activeRoundId).toBeNull();
    expect(document.querySelector('#oc-round-in-use.hidden')).toBeNull();
    expect(document.querySelector('[role=status]').textContent)
        .toMatch(/can't safely open the scorecard.*update your browser/i);
    // Reloading cannot help, so there is no Resume button to offer.
    expect(document.querySelector('#oc-round-in-use button.hidden')).not.toBeNull();
    window.dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem(key)).toBe(saved);
});

it('refuses Start Round without Web Locks before asking to replace the saved round', async () => {
    vi.spyOn(window, 'navigator', 'get').mockReturnValue({});
    UI.btnOcStart = document.createElement('button');
    UI.ocCourseSelect = { value: 'Custom Course' };
    UI.ocTeeSelect = { value: '' };
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await bindStartRound()();
    expect(confirm).not.toHaveBeenCalled();
    expect(AppState.activeRoundId).toBeNull();
    expect(document.querySelector('[role=status]').textContent).toMatch(/update your browser/i);
    expect(localStorage.getItem(key)).toBe(saved);
});

it('keeps the way back to the saved round when the replacement is cancelled', async () => {
    mockEditor({ available: false });
    await initializeAppRouting();
    const notice = document.getElementById('oc-round-in-use');
    expect(notice.classList.contains('hidden')).toBe(false);

    // The other tab closed; Start Round is tapped instead of Resume.
    mockEditor();
    UI.btnOcStart = document.createElement('button');
    UI.ocCourseSelect = { value: 'Custom Course' };
    UI.ocTeeSelect = { value: '' };
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await bindStartRound()();
    expect(notice.classList.contains('hidden')).toBe(false);
    expect(localStorage.getItem(key)).toBe(saved);
});

it.each(['restored', 'started'])('clears the notice once a round is %s', async how => {
    mockEditor({ available: false });
    await initializeAppRouting();
    mockEditor();
    if (how === 'restored') await initializeAppRouting();
    else AppState.activeRoundId = 'next';
    expect(document.querySelector('#oc-round-in-use.hidden')).not.toBeNull();
});
