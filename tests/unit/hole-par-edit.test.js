import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(),
    doc: vi.fn(), updateDoc: vi.fn(), getDoc: vi.fn(), getDocs: vi.fn(),
    writeBatch: vi.fn(), deleteDoc: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/ui.js', () => ({
    UI: { ocTeeSelect: null, ocAddedPlayersList: null, ocHoleEditorModal: null },
}));
import { COURSE_DATA } from '../../src/course-data.js';
import { AppState } from '../../src/state.js';
import { loadHole, bindHoleNav } from '../../src/oncourse.js';
import '../../src/persistence.js';

describe('REPRO: Changing hole par via #oc-par-select mutates AppState in place and is lost on reload', () => {
    beforeEach(() => {
        localStorage.clear();
        document.body.innerHTML = `
            <div id="oc-hole-display"></div>
            <div id="oc-par-display"></div>
            <select id="oc-par-select">
                <option value="3">3</option>
                <option value="4" selected>4</option>
                <option value="5">5</option>
            </select>
            <div id="oc-group-scores"></div>
            <button id="btn-oc-prev-hole"></button>
            <button id="btn-oc-next-hole"></button>
        `;
        AppState.currentUser = { uid: 'u1' };
        AppState.currentRoundCourseName = 'Keperra – North Course (9 holes)';
        AppState.currentRoundTee = 'Blue (Men)';
        AppState.currentCoursePars = COURSE_DATA[AppState.currentRoundCourseName][AppState.currentRoundTee].pars;
        AppState.currentRoundHoles = 9;
        AppState.currentRoundStartHole = 1;
        AppState.liveRoundGroups = [{ uid: 'u1', name: 'Alex', dailyHandicap: 0, scores: { 1: 4 }, compStats: {}, simpleStats: {} }];
        AppState.currentHole = 1;
        AppState.activeRoundId = 'round_par_edit';
    });

    it('persists the updated hole par to localStorage and updates par-3 FW button visibility', () => {
        bindHoleNav();
        loadHole();

        expect(document.querySelector('.oc-card-total').textContent).toContain('Pts: 2');
        const parSelect = document.getElementById('oc-par-select');
        parSelect.value = '3';
        parSelect.dispatchEvent(new Event('change'));

        const saved = JSON.parse(localStorage.getItem('golf_round_state') || 'null');
        expect(saved.currentCoursePars[0]).toBe(3);
        expect(COURSE_DATA[AppState.currentRoundCourseName][AppState.currentRoundTee].pars[0]).toBe(4);
        expect(document.querySelector('.oc-card-total').textContent).toContain('Pts: 1');
        expect(document.querySelector('.mini-fw').classList.contains('hidden')).toBe(true);
    });
});
