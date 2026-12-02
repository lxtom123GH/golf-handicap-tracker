import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(),
    doc: vi.fn(), updateDoc: vi.fn(), getDoc: vi.fn(async () => ({ exists: () => false })), getDocs: vi.fn(),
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

describe('starting another round with the same setup', () => {
    beforeEach(() => {
        localStorage.clear();
        document.body.innerHTML = `
          <div id="oncourse-setup">
            <select id="oc-course-select">
              <option value="Virginia GC - Championship (1-18)" selected>Virginia GC - Championship (1-18)</option>
              <option value="Custom Course">Custom Course</option>
            </select>
            <select id="oc-tee-select">
              <option value="Blue (Men)" selected>Blue (Men)</option>
            </select>
            <input id="oc-custom-course-name" value="Test Links" />
            <input id="oc-stat-cr" value="73" />
            <input id="oc-stat-sr" value="121" />
            <input id="oc-stat-par" value="71" />
            <select id="oc-handicap-category"><option value="men" selected>Men</option></select>
            <select id="oc-player-select"><option value="u1" selected>Alex</option></select>
            <select id="oc-link-comp"><option value="" selected>None</option></select>
            <select id="oc-side-game"><option value="" selected>None</option></select>
            <input id="oc-round-date" value="2026-10-06" />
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

    it('Round 2 started from the already-selected dropdown must populate currentRoundCourseName and currentCoursePars', async () => {
        bindCourseSelect();
        const start = bindStartRound();

        // Round 1: user picks Virginia GC (unratable so quick-start does not save it)
        UI.ocCourseSelect.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(AppState.currentCoursePars[0]).toBe(5));
        document.getElementById('oc-stat-cr').value = '73';
        document.getElementById('oc-stat-sr').value = '121';
        document.getElementById('oc-stat-par').value = '71';
        await start();
        expect(AppState.currentRoundCourseName).toBe('Virginia GC - Championship (1-18)');
        expect(AppState.currentCoursePars[0]).toBe(5); // Hole 1 is Par 5

        // Round 1 ends -> back to setup (dropdowns still show Virginia GC / Blue / Par 71)
        endRoundCleanup();

        // Round 2: user immediately taps Start Round again
        await start();
        expect(AppState.currentRoundCourseName).toBe('Virginia GC - Championship (1-18)');
        expect(AppState.currentCoursePars[0]).toBe(5);
    });

    it('retains a custom course name and the manually entered total par', async () => {
        UI.ocCourseSelect.value = 'Custom Course';
        endRoundCleanup();
        await bindStartRound()();
        expect(AppState.currentRoundCourseName).toBe('Test Links');
        expect(AppState.currentRoundRatings.par).toBe(71);
    });
});
