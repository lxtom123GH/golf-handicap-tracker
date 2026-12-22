import { describe, it, expect, beforeEach, vi } from 'vitest';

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
import { bindCourseSelect, bindStartRound } from '../../src/modules/event-binders.js';

describe('starting consecutive rounds with the same course selection', () => {
    beforeEach(() => {
        localStorage.clear();
        document.body.innerHTML = `
          <div id="oncourse-setup">
            <select id="oc-course-select">
              <option value="Virginia GC - Championship (1-18)" selected>Virginia GC - Championship (1-18)</option>
              <option value="Custom Course">Custom Course</option>
            </select>
            <input id="oc-custom-course-name" value="Riverside Nine" />
            <select id="oc-tee-select">
              <option value="Blue (Men)" selected>Blue (Men)</option>
            </select>
            <input id="oc-stat-cr" value="73" />
            <input id="oc-stat-sr" value="121" />
            <input id="oc-stat-par" value="71" />
            <select id="oc-handicap-category"><option value="men" selected>Men</option></select>
            <select id="oc-player-select"><option value="u1" selected>Alex</option></select>
            <select id="oc-link-comp"><option value="" selected>None</option></select>
            <select id="oc-side-game"><option value="" selected>None</option></select>
            <input id="oc-round-date" value="2020-10-06" />
            <input id="oc-dh-override" value="12" />
            <button id="btn-oc-start">Start Round</button>
          </div>
          <div id="oncourse-hub" class="hidden"></div>
          <div id="oc-exit-bar" class="hidden"></div>
          <div id="oc-sub-nav" class="hidden"></div>
          <div id="hole-jumper-container" class="hidden"></div>
          <div id="oc-more-sheet" class="hidden"></div>
          <div id="oc-group-scores"></div>
        `;
        UI.ocCourseSelect = document.getElementById('oc-course-select');
        UI.ocTeeSelect = document.getElementById('oc-tee-select');
        UI.ocPlayerSelect = document.getElementById('oc-player-select');
        UI.ocLinkComp = document.getElementById('oc-link-comp');
        UI.btnOcStart = document.getElementById('btn-oc-start');

        AppState.currentUser = { uid: 'u1', displayName: 'Alex' };
        AppState.roundSelfOptOut = false;
    });

    it.each([
        ['oc-stat-par', '36'], ['oc-stat-par', '71.5'], ['oc-stat-par', '81'],
        ['oc-round-date', '2025-02-29'], ['oc-round-date', '2020-04-31'],
    ])('keeps setup open for %s value %s', async (id, value) => {
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        try {
            AppState.activeRoundId = null;
            AppState.currentRoundRatings = null;
            document.getElementById(id).value = value;
            await bindStartRound()();
            expect(AppState.activeRoundId).toBeNull();
            expect(AppState.currentRoundRatings).toBeNull();
            expect(alert).toHaveBeenCalledWith(expect.stringMatching(id === 'oc-stat-par' ? /par/i : /date/i));
        } finally {
            alert.mockRestore();
        }
    });

    it.each([
        ['Virginia GC - Championship (1-18)', 'Virginia GC - Championship (1-18)', 5],
        ['Custom Course', 'Riverside Nine', undefined],
    ])('starts a second round at %s with its name, ratings and hole pars', async (selection, name, firstPar) => {
        bindCourseSelect();
        const start = bindStartRound();

        UI.ocCourseSelect.value = selection;
        UI.ocCourseSelect.dispatchEvent(new Event('change'));
        await vi.dynamicImportSettled();
        document.getElementById('oc-stat-cr').value = '73';
        document.getElementById('oc-stat-sr').value = '121';
        document.getElementById('oc-stat-par').value = '71';
        await start();
        expect(AppState.currentRoundCourseName).toBe(name);
        expect(AppState.currentCoursePars[0]).toBe(firstPar);
        endRoundCleanup();

        await start();
        expect(AppState.currentRoundCourseName).toBe(name);
        expect(AppState.currentCoursePars[0]).toBe(firstPar);
        expect(AppState.currentRoundRatings).toMatchObject({ rating: 73, slope: 121, par: 71 });
    });
});
