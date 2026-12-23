import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ name })),
    doc: vi.fn(() => ({ id: 'p1' })),
    setDoc: vi.fn(async () => {}),
    getDocs: vi.fn(async () => ({ forEach: () => {} })),
    getDoc: vi.fn(async () => ({ exists: () => false })),
    onSnapshot: vi.fn(() => () => {}),
    query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    deleteDoc: vi.fn(), updateDoc: vi.fn(), addDoc: vi.fn(),
    serverTimestamp: vi.fn(), arrayUnion: vi.fn(), arrayRemove: vi.fn(),
}));
vi.mock('../../src/modules/score-input.js', () => ({ showToast: vi.fn() }));
vi.mock('../../src/ui.js', () => ({
    UI: {},
    bindPracticeCaddyUI: vi.fn(),
}));

import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { initPractice } from '../../src/practice.js';
import { localToday } from '../../src/dates.js';
import { setDoc } from 'firebase/firestore';

describe('REPRO: Practice form reset wipes required #drill-date to empty, blocking a second drill save', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <select id="practice-drill-select"></select>
            <div id="log-practice-container" class="hidden">
                <form id="log-practice-form">
                    <input type="date" id="drill-date" required />
                    <div id="practice-dynamic-inputs"></div>
                    <span id="drill-live-total">0</span>
                    <button type="submit" id="btn-save-practice">Save Practice Session</button>
                </form>
            </div>
        `;
        UI.practiceSelect = document.getElementById('practice-drill-select');
        UI.logPracticeContainer = document.getElementById('log-practice-container');
        UI.logPracticeForm = document.getElementById('log-practice-form');
        UI.drillLiveTotalEl = document.getElementById('drill-live-total');
        UI.btnSavePractice = document.getElementById('btn-save-practice');
        AppState.currentUser = { uid: 'u1', displayName: 'Alex' };
    });

    it('after saving a drill and selecting a second drill, required #drill-date must still have a valid date', async () => {
        initPractice();
        const dateEl = document.getElementById('drill-date');
        expect(dateEl.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);

        // Select and save Drill 1
        dateEl.value = '2024-01-15';
        UI.practiceSelect.value = 'bunker_game';
        UI.practiceSelect.dispatchEvent(new Event('change'));
        document.getElementById('drill-input-holed').value = '2';
        document.getElementById('drill-input-holed').dispatchEvent(new Event('input'));
        UI.logPracticeForm.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(setDoc).toHaveBeenCalledTimes(1);

        // Select Drill 2 — date field should remain valid so form.checkValidity() passes!
        UI.practiceSelect.value = 'bunker_game';
        UI.practiceSelect.dispatchEvent(new Event('change'));
        expect(dateEl.value).toBe(localToday());
        expect(dateEl.checkValidity()).toBe(true);
    });
});
