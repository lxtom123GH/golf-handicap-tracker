import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    savedShots: [],
    nextId: 1,
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, col) => ({ col })),
    doc: vi.fn((colOrDb, ...rest) => {
        if (colOrDb?.col && rest.length === 0) return { id: `shot_${h.nextId++}` };
        return { id: rest[rest.length - 1] };
    }),
    setDoc: vi.fn(async (ref, payload) => { h.savedShots.push({ id: ref.id, ...payload }); }),
    updateDoc: vi.fn(async () => {}),
    deleteDoc: vi.fn(async () => {}),
    getDocs: vi.fn(async () => ({ docs: [] })),
    query: vi.fn(), where: vi.fn(), limit: vi.fn(),
}));
vi.mock('../../src/hole-overlay.js', () => ({
    courseSlugFor: () => null,
    loadCourseOverlay: vi.fn(async () => null),
    mountHoleOverlay: vi.fn(),
    curveCarryM: () => null,
}));
vi.mock('../../src/oncourse.js', () => ({
    loadHole: vi.fn(),
    getLastGpsFix: () => null,
    onGpsFix: () => () => {},
    isGpsWatchActive: () => false,
    collectGpsBiasSample: vi.fn(),
}));
vi.mock('../../src/modules/card-render.js', () => ({
    renderBagButtons: vi.fn(),
    shortClubLabel: (c) => c,
}));
vi.mock('../../src/modules/undo-card.js', () => ({
    showUndoCard: vi.fn(),
    dismissUndoCard: vi.fn(),
}));

import { AppState, mutateList } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { bindShotWizard } from '../../src/modules/event-binders.js';
import { startNewShotInput } from '../../src/modules/score-input.js';

describe('saving a shot from the wizard', () => {
    beforeEach(() => {
        h.savedShots = [];
        h.nextId = 1;
        document.body.innerHTML = `
            <div id="oncourse-wizard">
                <button id="btn-save-shot-final">Log Shot</button>
            </div>
        `;
        UI.btnSaveShotFinal = document.getElementById('btn-save-shot-final');
        AppState.currentUser = { uid: 'u1' };
        AppState.activeRoundId = 'r1';
        AppState.currentHole = 1;
        AppState.currentCoursePars = [4];
        AppState.currentHoleShots = [];
        AppState.liveRoundGroups = [{ uid: 'u1', name: 'Alex', scores: {}, simpleStats: {}, compStats: {} }];
        AppState.shotEntry = 'buttons';
    });

    it('two rapid taps on #btn-save-shot-final must save only 1 shot and add only 1 stroke', async () => {
        bindShotWizard();
        startNewShotInput();
        mutateList('currentShotData', shot => { shot.club = 'Putter'; });

        // Simulate a fast double-tap on the Log Shot button
        UI.btnSaveShotFinal.click();
        UI.btnSaveShotFinal.click();
        await vi.waitFor(() => expect(h.savedShots.length).toBeGreaterThan(0));

        expect(h.savedShots).toHaveLength(1);
        expect(AppState.liveRoundGroups[0].scores[1]).toBe(1);
        expect(AppState.liveRoundGroups[0].simpleStats[1].putts).toBe(1);

        startNewShotInput();
        mutateList('currentShotData', shot => { shot.club = 'Putter'; });
        UI.btnSaveShotFinal.click();
        await vi.waitFor(() => expect(h.savedShots).toHaveLength(2));
        expect(AppState.liveRoundGroups[0].simpleStats[1].putts).toBe(2);
    });
});
