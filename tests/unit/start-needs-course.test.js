import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(),
    doc: vi.fn(), updateDoc: vi.fn(), getDoc: vi.fn(), getDocs: vi.fn(),
    writeBatch: vi.fn(), deleteDoc: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/wakelock.js', () => ({ applyRememberedWakeLock: vi.fn(async () => null) }));
vi.mock('../../src/modules/card-render.js', () => ({
    renderHoleJumper: vi.fn(),
    updateLiveLeaderboard: vi.fn(),
}));

import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { endRoundCleanup } from '../../src/oncourse.js';
import { bindCourseSelect, bindSetupToggles, bindStartRound } from '../../src/modules/event-binders.js';

// Real course data: switching 9 -> 18 clears the course but leaves the old
// tee list and the old par, rating and slope in the form.
const WEST = 'Keperra – West Course (9 holes)';
const FULL = 'Ashgrove GC';
const KEY = 'golf_round_state';
const el = (id) => document.getElementById(id);
const pick = async (course) => {
    el('oc-course-select').value = course;
    el('oc-course-select').dispatchEvent(new Event('change'));
    await vi.dynamicImportSettled();
};

describe('Start Round needs a course and tee', () => {
    let start;

    beforeEach(async () => {
        localStorage.clear();
        document.body.innerHTML = `
          <div id="oncourse-setup">
            <button id="btn-round-9"></button><button id="btn-round-18"></button>
            <select id="oc-course-select">
              <option value="">-- Select Course --</option>
              <option value="${WEST}">West</option>
              <option value="${FULL}">Ashgrove</option>
              <option value="Custom Course">Custom</option>
            </select>
            <div id="oc-custom-course-group" class="hidden"><input id="oc-custom-course-name"></div>
            <select id="oc-tee-select"><option value="">-- Select Course First --</option></select>
            <input id="oc-stat-par"><input id="oc-stat-cr"><input id="oc-stat-sr">
            <select id="oc-start-hole"><option value="1">1</option></select>
            <input id="oc-round-date" value="2020-10-06"><input id="oc-dh-override">
          </div>
          <div id="oncourse-hub" class="hidden"></div>
          <div id="oc-group-scores"></div>
          <button id="btn-oc-start"></button>`;
        UI.btnRound9 = el('btn-round-9');
        UI.btnRound18 = el('btn-round-18');
        UI.ocCourseSelect = el('oc-course-select');
        UI.ocTeeSelect = el('oc-tee-select');
        UI.btnOcStart = el('btn-oc-start');
        UI.ocPlayerSelect = null;
        UI.ocLinkComp = null;
        AppState.currentUser = { uid: 'u1', displayName: 'Golfer' };
        AppState.roundSelfOptOut = false;
        AppState.currentRoundHoles = 9;
        globalThis.alert = vi.fn();
        globalThis.confirm = vi.fn(() => true);
        bindSetupToggles();
        bindCourseSelect();
        start = bindStartRound();
    });

    afterEach(() => { endRoundCleanup(); });

    it('stops after a nine is switched to 18, and leaves the saved round alone', async () => {
        await pick(WEST);
        el('btn-round-18').click();
        await vi.dynamicImportSettled();
        expect(el('oc-course-select').value).toBe('');
        expect(el('oc-tee-select').value).not.toBe(''); // the stale tee that let it through
        const other = JSON.stringify({ activeRoundId: 'round_other', roundOwnerUid: 'u1', liveRoundGroups: [] });
        localStorage.setItem(KEY, other);

        await start();

        expect(AppState.activeRoundId).toBeNull();
        expect(localStorage.getItem(KEY)).toBe(other);
        expect(localStorage.getItem('golf.lastSetup.u1')).toBeNull();
        expect(confirm).not.toHaveBeenCalled();
        expect(alert).toHaveBeenCalledExactlyOnceWith('Choose a course and tee for your 18-hole round.');

        // Doing what the message says works.
        await pick(FULL);
        await start();
        expect(AppState.currentRoundCourseName).toBe(FULL);
        expect(AppState.currentRoundHoles).toBe(18);
        expect(AppState.activeRoundId).toMatch(/^round_\d+$/);
    });

    it('names the missing length when an 18 is switched to nine', async () => {
        el('btn-round-18').click();
        await pick(FULL);
        el('btn-round-9').click();
        await start();
        expect(AppState.activeRoundId).toBeNull();
        expect(alert).toHaveBeenCalledExactlyOnceWith('Choose a course and tee for your 9-hole round.');
    });

    it('stops when a listed course has no tee chosen', async () => {
        await pick(WEST);
        el('oc-tee-select').innerHTML = '<option value="">-- Select Tee --</option>';
        await start();
        expect(AppState.activeRoundId).toBeNull();
        expect(alert).toHaveBeenCalledExactlyOnceWith('Choose a tee for this course.');
    });

    it('starts a chosen nine and tee', async () => {
        await pick(WEST);
        await start();
        expect(alert).not.toHaveBeenCalled();
        expect(AppState.activeRoundId).toMatch(/^round_\d+$/);
        expect(AppState.currentRoundCourseName).toBe(WEST);
        expect(AppState.currentRoundTee).toBe('Blue (Men)');
        expect(AppState.currentRoundHoles).toBe(9);
    });

    it.each([['Riverside', 'Riverside'], ['', 'Custom Course']])(
        'starts a custom course named "%s" with no preset tee', async (typed, saved) => {
            await pick('Custom Course');
            el('oc-custom-course-name').value = typed;
            el('oc-stat-par').value = '72';
            el('oc-stat-cr').value = '71';
            el('oc-stat-sr').value = '120';
            expect(el('oc-tee-select').value).toBe('');
            await start();
            expect(alert).not.toHaveBeenCalled();
            expect(AppState.activeRoundId).toMatch(/^round_\d+$/);
            expect(AppState.currentRoundCourseName).toBe(saved);
            expect(AppState.currentRoundRatings).toMatchObject({ rating: 71, slope: 120, par: 72 });
        });
});
