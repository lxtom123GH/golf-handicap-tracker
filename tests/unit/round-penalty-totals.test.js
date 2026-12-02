import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    aiPayload: null,
    shotDocs: [],
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } }, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(),
    doc: vi.fn(), updateDoc: vi.fn(), getDoc: vi.fn(),
    getDocs: vi.fn(async () => ({
        forEach: (cb) => h.shotDocs.forEach(s => cb({ data: () => s })),
    })),
    writeBatch: vi.fn(), deleteDoc: vi.fn(),
}));
vi.mock('firebase/functions', () => ({
    httpsCallable: vi.fn(() => async (payload) => {
        h.aiPayload = payload;
        return { data: { answer: 'ok' } };
    }),
}));

import { where, getDocs } from 'firebase/firestore';
import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { runStatAnalysis, openFinishModal, loadHole } from '../../src/oncourse.js';

describe('REPRO: Penalties logged in shots are dropped by Finish Summary and Post-Round Stat Analysis', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        h.aiPayload = null;
        h.shotDocs = [
            { uid: 'u1', roundId: 'r1', hole: 1, shotNumber: 1, penalty: 'OB/Lost Ball', outcome: 'OB' },
            { uid: 'u1', roundId: 'r1', hole: 2, shotNumber: 1, penalty: 'Local Rule (Fairway Drop)', outcome: 'Fairway' },
            { uid: 'partner', roundId: 'r1', hole: 1, penalty: 'Hazard Drop' },
            { uid: 'u1', roundId: 'r1', hole: 3, planned: true, penalty: 'Hazard Drop' },
        ];
        document.body.innerHTML = `
            <div id="oc-finish-modal" class="hidden"></div>
            <select id="oc-finish-holes"><option value="9">9</option><option value="18">18</option></select>
            <div id="oc-finish-holes-warn"></div>
            <span id="sum-shots"></span><span id="sum-pts"></span><span id="sum-putts"></span>
            <span id="sum-fir"></span><span id="sum-gir"></span><span id="sum-pen"></span>
            <div id="stat-analysis-modal" class="hidden"></div>
            <div id="stat-analysis-results"></div>
            <div id="oc-group-scores"></div>
            <select id="oc-tee-select"><option value="Blue (Men)">Blue (Men)</option></select>
        `;
        UI.sumTotalShots = document.getElementById('sum-shots');
        UI.sumTotalPoints = document.getElementById('sum-pts');
        UI.sumTotalPutts = document.getElementById('sum-putts');
        UI.sumTotalFir = document.getElementById('sum-fir');
        UI.sumTotalGir = document.getElementById('sum-gir');
        UI.sumTotalPen = document.getElementById('sum-pen');
        UI.ocTeeSelect = document.getElementById('oc-tee-select');

        AppState.currentUser = { uid: 'u1' };
        AppState.activeRoundId = 'r1';
        AppState.currentRoundHoles = 9;
        AppState.currentRoundCourseName = 'Keperra – Old Course (9 holes)';
        AppState.currentRoundTee = 'Blue (Men)';
        AppState.currentCoursePars = [5, 4, 4, 3, 5, 3, 4, 3, 5];
        AppState.liveRoundGroups = [{
            uid: 'u1', name: 'Alex', dailyHandicap: 0, dailyHandicapHoles: 9,
            scores: { 1: 6, 2: 5, 3: 4 },
            simpleStats: { 1: { putts: 2 }, 2: { putts: 2 }, 3: { putts: 2 } },
            compStats: {},
        }];
    });

    it('runStatAnalysis must count penalties from round shots instead of always reporting 0', async () => {
        await runStatAnalysis();
        expect(h.aiPayload.penalties).toBe(3);
        expect(where).toHaveBeenCalledWith('uid', '==', 'u1');
    });

    it('Finish summary must retain penalties from earlier holes after moving to hole 3', async () => {
        AppState.currentHole = 1;
        loadHole();
        AppState.currentHoleShots = [h.shotDocs[0]];
        // Advance to hole 3 — loadHole clears currentHoleShots
        AppState.currentHole = 3;
        loadHole();

        openFinishModal();
        await vi.waitFor(() => expect(UI.sumTotalPen.textContent).toBe('3'));
        expect(where).toHaveBeenCalledWith('roundId', '==', 'r1');
        expect(where).toHaveBeenCalledWith('uid', '==', 'u1');
    });
    it('keeps Finish usable and marks penalties unavailable after a failed shot read', async () => {
        getDocs.mockRejectedValueOnce(new Error('offline'));
        openFinishModal();
        expect(document.getElementById('oc-finish-modal').classList.contains('hidden')).toBe(false);
        await vi.waitFor(() => expect(UI.sumTotalPen.textContent).toBe('Unavailable'));
    });
});
