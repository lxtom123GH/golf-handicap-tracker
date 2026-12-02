import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    nextId: 1,
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, col) => ({ col })),
    doc: vi.fn((colOrDb, ...rest) => (colOrDb?.col && rest.length === 0 ? { id: `s_${h.nextId++}` } : { id: rest[rest.length - 1] })),
    setDoc: vi.fn(async () => {}), updateDoc: vi.fn(async () => {}), deleteDoc: vi.fn(async () => {}),
    getDocs: vi.fn(async () => ({ docs: [], forEach: () => {} })),
    query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), getDoc: vi.fn(), writeBatch: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../src/hole-overlay.js', () => ({
    courseSlugFor: () => null,
    loadCourseOverlay: vi.fn(async () => null),
    mountHoleOverlay: vi.fn(),
    curveCarryM: () => null,
}));
vi.mock('../../src/modules/card-render.js', () => ({
    renderBagButtons: vi.fn(),
    shortClubLabel: (c) => c,
    updateLiveLeaderboard: vi.fn(),
    renderDetailedReview: vi.fn(),
    renderHoleJumper: vi.fn(),
}));
vi.mock('../../src/modules/undo-card.js', () => ({
    showUndoCard: vi.fn(),
    dismissUndoCard: vi.fn(),
}));

import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { initOnCourse, loadHole } from '../../src/oncourse.js';
import { startNewShotInput, saveShotData } from '../../src/modules/score-input.js';

describe('stroke numbering after a penalty', () => {
    beforeEach(() => {
        h.nextId = 1;
        document.body.innerHTML = `
            <div id="oncourse-wizard" class="hidden"><div id="wizard-title"></div></div>
            <div id="penalty-modal" class="hidden">
                <button class="penalty-opt" data-type="local_rule">Local Rule (+2)</button>
                <button class="penalty-opt" data-type="ob_lost">OB (+1)</button>
            </div>
            <div id="oc-group-scores"></div>
        `;
        UI.penaltyModal = document.getElementById('penalty-modal');
        AppState.currentUser = { uid: 'u1' };
        AppState.activeRoundId = 'r1';
        AppState.currentHole = 1;
        AppState.currentCoursePars = [4];
        AppState.currentHoleShots = [];
        AppState.liveRoundGroups = [{ uid: 'u1', name: 'Alex', scores: {}, simpleStats: {}, compStats: {} }];
        AppState.shotEntry = 'buttons';
    });

    it.each([['local_rule', 4], ['ob_lost', 3]])('counts penalty strokes after %s', async (type, afterPenalty) => {
        initOnCourse();
        loadHole(); // Hole 1 is already loaded when the golfer starts playing it
        startNewShotInput(); // Shot 1
        expect(AppState.currentShotData.shotNumber).toBe(1);

        document.querySelector(`[data-type="${type}"]`).click();
        await vi.waitFor(() => expect(AppState.currentShotData.shotNumber).toBe(afterPenalty));

        await saveShotData();
        startNewShotInput();
        expect(AppState.currentShotData.shotNumber).toBe(afterPenalty + 1);
    });
});
