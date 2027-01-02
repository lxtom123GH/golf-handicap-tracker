import '../helpers/enable-save-repair.js';
import { staged, mountSaveControls } from '../helpers/save-transaction.js';
import { beforeEach, expect, it, vi } from 'vitest';
import { getDoc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { auth } from '../../src/firebase-config.js';
import { AppState, mutateList } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { listenToWHSRounds } from '../../src/whs.js';
import { getPlayerHandicap } from '../../src/oncourse.js';
import { bindCourseSelect, bindStartRound, updateDhPreview } from '../../src/modules/event-binders.js';
import { setPlayerHandicapCategory } from '../../src/handicap-category.js';

vi.mock('../../src/firebase-config.js', () => ({ db: { app: { options: { projectId: 'demo-golf-tracker' } } }, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), onSnapshot: vi.fn(),
    serverTimestamp: vi.fn(), doc: (_db, ...path) => path.join('/'), getDoc: vi.fn(), updateDoc: vi.fn(), setDoc: vi.fn(async () => {}),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('../../src/oncourse.js', async importOriginal => ({
    ...await importOriginal(), loadHole: vi.fn(), startGpsForRound: vi.fn(),
}));

const baseline = [90, 91, 92]; // best differential 18 minus 2 = 16.0
const offline = [80, ...baseline]; // best differential 8 minus 1 = 7.0

function snapshot(scores, pending = false, { cached = pending, change = 'modified' } = {}) {
    const callback = onSnapshot.mock.lastCall[2];
    return callback({
        metadata: { hasPendingWrites: pending, fromCache: cached },
        docChanges: () => change ? [{ type: change }] : [],
        forEach: visit => scores.forEach(adjustedGross => visit({
            id: String(adjustedGross),
            data: () => ({ uid: AppState.viewingPlayerId, rating: 72, slope: 113, holesPlayed: 18, adjustedGross }),
        })),
    });
}

function signIn(uid) {
    auth.currentUser = uid ? { uid } : null;
    AppState.currentUser = auth.currentUser;
    AppState.viewingPlayerId = uid;
    listenToWHSRounds();
}

beforeEach(async () => {
    vi.clearAllMocks();
    getDoc.mockImplementation(async path => {
        if (path === 'users/me/private/handicap') {
            return { exists: () => true, data: () => ({ indexHistory: [{ index: '16.0', date: '2026-12-01' }] }) };
        }
        const index = { 'profiles/me': '16.0', 'profiles/partner': '24.0' }[path];
        return { exists: () => !!index, data: () => ({ handicapIndex: index }) };
    });
    document.body.innerHTML = `
        <input id="oc-course-select" value="Keperra – Old Course (9 holes)">
        <input id="oc-tee-select" value="White (Men)">
        <input id="oc-handicap-category" value="men">
        <span id="oc-dh-value"></span><input id="oc-dh-override">
        <div id="oncourse-setup"></div><div id="oncourse-hub"></div>
        <button id="btn-oc-save-whs"></button><div id="oc-locker-room"></div>`;
    UI.ocCourseSelect = document.getElementById('oc-course-select');
    UI.ocTeeSelect = document.getElementById('oc-tee-select');
    UI.btnOcStart = document.createElement('button');
    document.body.className = '';
    AppState.liveRoundGroups = [];
    AppState.currentTrackingMode = 'simple';
    AppState.activeRoundId = null;
    signIn('me');
    await vi.dynamicImportSettled();
});

it('uses the offline header index for my preview and start, and the published profile for my partner', async () => {
    const partner = { uid: 'partner', name: 'Partner', scores: {} };
    setPlayerHandicapCategory(partner, 'men');
    AppState.liveRoundGroups = [partner];
    await snapshot(offline, true);
    expect(AppState.handicapIndex).toBe('7.0');
    await updateDhPreview();
    expect.soft(document.getElementById('oc-dh-value').textContent).toBe('2');
    await bindStartRound()();
    expect(AppState.liveRoundGroups).toMatchObject([
        { uid: 'me', handicapIndex: 7, dailyHandicap: 2 },
        { uid: 'partner', handicapIndex: 24, dailyHandicap: 10 },
    ]);
});

it('gives a new player their first Daily Handicap offline without publishing it', async () => {
    signIn('new');
    await snapshot(baseline, true);
    expect(AppState.handicapIndex).toBe('16.0');
    await bindStartRound()();
    expect(AppState.liveRoundGroups[0].dailyHandicap).toBe(6);
    expect(setDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
});

it('restores the next setup after refusal while the started card saves its original scoring', async () => {
    await snapshot(offline, true);
    await bindStartRound()();
    await snapshot(baseline);
    expect(AppState.handicapIndex).toBe('16.0');
    await updateDhPreview();
    expect(document.getElementById('oc-dh-value').textContent).toBe('6');
    expect(updateDoc).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();

    // Four over on SI 4, par elsewhere. DH 2 caps hole one at 7, DH 6 at 8.
    const scores = { 1: 9, 2: 4, 3: 4, 4: 3, 5: 5, 6: 3, 7: 4, 8: 3, 9: 5 };
    mutateList('liveRoundGroups', list => { list[0] = { ...list[0], scores }; });
    mountSaveControls();
    document.getElementById('btn-oc-save-whs').click();
    await vi.waitFor(() => expect(staged).toHaveBeenCalled());
    expect(staged).toHaveBeenCalledWith(expect.stringMatching(/^whs_rounds\//), expect.objectContaining({
        dailyHandicap: 2, totalStableford: 18, adjustedGross: 38,
    }));
});

it('does not reuse the local result after sign-out or an account switch', async () => {
    await snapshot(offline, true);
    auth.currentUser = null; // Firebase signed out before the app's listener ran.
    expect(await getPlayerHandicap('me')).toBe(16);
    signIn(null);
    expect(await getPlayerHandicap('me')).toBe(16);
    signIn('partner');
    expect(await getPlayerHandicap('partner')).toBe(24);
    expect(await getPlayerHandicap('me')).toBe(16);
    signIn('me');
    expect(await getPlayerHandicap('me')).toBe(16);
});

it('never takes a viewed partner’s local calculation for either card', async () => {
    AppState.viewingPlayerId = 'partner';
    listenToWHSRounds();
    await snapshot(offline, true);
    expect(await getPlayerHandicap('partner')).toBe(24);
    expect(await getPlayerHandicap('me')).toBe(16);
    AppState.viewingPlayerId = 'me'; // before the listener rebinds
    expect(await getPlayerHandicap('me')).toBe(16);
    AppState.viewingPlayerId = 'partner';
    auth.currentUser = { uid: 'partner' };
    expect(await getPlayerHandicap('partner')).toBe(24);
    // The new account is still looking at the previous session's snapshot.
    auth.currentUser = AppState.currentUser = { uid: 'partner' };
    expect(await getPlayerHandicap('partner')).toBe(24);
});

it('refreshes an open setup on an offline addition and its refusal', async () => {
    bindCourseSelect();
    await snapshot(baseline);
    await updateDhPreview();
    const preview = document.getElementById('oc-dh-override');
    expect(preview.value).toBe('6');
    await snapshot(offline, true);
    await vi.waitFor(() => expect(preview.value).toBe('2'));
    await snapshot(baseline);
    await vi.waitFor(() => expect(preview.value).toBe('6'));
});

it('drops a delayed profile preview and clears a first index if the third round is refused', async () => {
    signIn('new');
    bindCourseSelect();
    await snapshot(baseline.slice(1));
    await vi.dynamicImportSettled();
    getDoc.mockClear();
    const read = Promise.withResolvers();
    getDoc.mockReturnValueOnce(read.promise);
    const earlier = updateDhPreview();
    await vi.waitFor(() => expect(getDoc.mock.lastCall).toEqual(['profiles/new']));
    await snapshot(baseline, true);
    const preview = document.getElementById('oc-dh-override');
    await vi.waitFor(() => expect(preview.value).toBe('6'));
    read.resolve({ exists: () => false });
    await earlier;
    expect(preview.value).toBe('6');
    await snapshot(baseline.slice(1));
    await vi.waitFor(() => expect(preview.value).toBe(''));
    await bindStartRound()();
    expect(AppState.liveRoundGroups[0].dailyHandicap).toBeNull();
    expect(setDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
});

it('abandons a pending start when the account changes during partner lookup', async () => {
    await snapshot(offline, true);
    AppState.liveRoundGroups = [{ uid: 'partner', name: 'Partner', scores: {} }];
    const read = Promise.withResolvers();
    getDoc.mockReturnValueOnce(read.promise);
    const start = bindStartRound()();
    await vi.waitFor(() => expect(getDoc.mock.lastCall).toEqual(['profiles/partner']));
    signIn('partner');
    read.resolve({ exists: () => true, data: () => ({ handicapIndex: '24.0' }) });
    await start;
    expect(AppState.activeRoundId).toBeNull();
});

function profile(index, fromCache = false) {
    return { exists: () => true, data: () => ({ handicapIndex: index }), metadata: { fromCache } };
}

it('prefers published 7.0 to cache-only 16.0 until metadata confirms the rounds without a redraw', async () => {
    const read = getDoc.getMockImplementation();
    getDoc.mockImplementation(path => path === 'profiles/me' ? profile('7.0') : read(path));
    bindCourseSelect();
    await snapshot(baseline, false, { cached: true });
    const rounds = AppState.currentRounds;
    expect(AppState.handicapIndex).toBe('16.0');
    expect.soft(await getPlayerHandicap('me')).toBe(7);
    await updateDhPreview();
    const preview = document.getElementById('oc-dh-value');
    expect(preview.textContent).toBe('2');
    expect(updateDoc).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();

    const delayed = Promise.withResolvers();
    getDoc.mockReturnValueOnce(delayed.promise);
    const lookup = getPlayerHandicap('me');
    await snapshot(baseline, false, { change: null });
    delayed.resolve(profile('7.0'));
    expect(await lookup).toBe(16);
    expect(AppState.currentRounds).toBe(rounds);
    expect(await getPlayerHandicap('me')).toBe(16);
    await vi.waitFor(() => expect(preview.textContent).toBe('6'));
    await bindStartRound()();
    expect(AppState.liveRoundGroups[0]).toMatchObject({ handicapIndex: 16, dailyHandicap: 6 });
});

it('uses the latest profile at start if confirmed rounds revert to cache-only metadata', async () => {
    await snapshot(baseline);
    await snapshot(baseline, false, { cached: true, change: null });
    getDoc.mockResolvedValue(profile('7.0'));
    await bindStartRound()();
    expect(AppState.liveRoundGroups[0]).toMatchObject({ handicapIndex: 7, dailyHandicap: 2 });
});

it('uses a pending add, then the remaining rounds after an offline delete until a fresh profile is available', async () => {
    await snapshot(baseline, false, { cached: true });
    await snapshot(offline, true, { change: 'added' });
    await vi.dynamicImportSettled();
    getDoc.mockClear();
    expect(await getPlayerHandicap('me')).toBe(7);
    expect(getDoc).not.toHaveBeenCalled();

    // A removed document is no longer in the query's set of pending writes.
    await snapshot(baseline, false, { cached: true, change: 'removed' });
    await vi.dynamicImportSettled();
    getDoc.mockResolvedValueOnce(profile('7.0', true));
    expect(await getPlayerHandicap('me')).toBe(16);
    getDoc.mockRejectedValueOnce(new Error('offline'));
    expect(await getPlayerHandicap('me')).toBe(16);
    getDoc.mockResolvedValue(profile('7.0'));
    expect(await getPlayerHandicap('me')).toBe(7);
    expect(updateDoc).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();
});

it('refreshes my setup when viewing a partner and stops refreshing once my card starts', async () => {
    bindCourseSelect();
    await snapshot(offline, true);
    await updateDhPreview();
    const preview = document.getElementById('oc-dh-value');
    expect(preview.textContent).toBe('2');
    listenToWHSRounds(); // reselecting myself doesn't invalidate my pending calculation
    expect(await getPlayerHandicap('me')).toBe(7);

    AppState.viewingPlayerId = 'partner';
    listenToWHSRounds();
    await vi.dynamicImportSettled();
    expect.soft(preview.textContent).toBe('6');
    const delayed = Promise.withResolvers();
    getDoc.mockReturnValueOnce(delayed.promise);
    const oldSession = updateDhPreview();
    await vi.dynamicImportSettled();
    await bindStartRound()();
    expect(AppState.liveRoundGroups[0]).toMatchObject({ handicapIndex: 16, dailyHandicap: 6 });

    getDoc.mockClear();
    AppState.viewingPlayerId = 'me';
    await vi.dynamicImportSettled();
    expect(getDoc).not.toHaveBeenCalled();
    signIn('partner');
    delayed.resolve(profile('7.0'));
    await oldSession;
    expect(preview.textContent).toBe('6');
});

it('uses my profile across a quick view switch until my own listener catches up', async () => {
    const course = UI.ocCourseSelect.value;
    UI.ocCourseSelect.value = '';
    bindCourseSelect();
    await snapshot(offline, true);
    getDoc.mockClear();
    AppState.viewingPlayerId = 'partner';
    await vi.dynamicImportSettled();
    expect(getDoc).not.toHaveBeenCalled();
    // The old listener has not been replaced yet.
    expect(await getPlayerHandicap('me')).toBe(16);
    listenToWHSRounds();
    UI.ocCourseSelect.value = course;
    const delayed = Promise.withResolvers();
    getDoc.mockReturnValueOnce(delayed.promise);
    const earlier = updateDhPreview();
    await vi.dynamicImportSettled();
    AppState.viewingPlayerId = 'me';
    listenToWHSRounds();
    expect(await getPlayerHandicap('me')).toBe(16);
    await vi.dynamicImportSettled();
    const preview = document.getElementById('oc-dh-value');
    delayed.resolve(profile('7.0'));
    await earlier;
    expect(preview.textContent).toBe('6');
    // Same header number as before the switch, but the calculation is ours again.
    await snapshot(offline, true);
    await vi.dynamicImportSettled();
    expect(preview.textContent).toBe('2');
});
