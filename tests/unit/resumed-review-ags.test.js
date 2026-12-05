import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
    onSnapshot: vi.fn(), addDoc: vi.fn(), serverTimestamp: vi.fn(), setDoc: vi.fn(),
    doc: vi.fn(), updateDoc: vi.fn(), getDoc: vi.fn(),
    getDocs: vi.fn(async () => ({ forEach: () => {} })),
    writeBatch: vi.fn(), deleteDoc: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));

import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { COURSE_DATA } from '../../src/course-data.js';
import { initOnCourse } from '../../src/oncourse.js';

describe('REPRO: Review Card modal computes NaN AGS on a resumed round and displays raw Gross instead of capped AGS', () => {
    beforeEach(() => {
        localStorage.clear();
        document.body.innerHTML = `
            <select id="oc-tee-select"><option value=""></option></select>
            <input id="oc-stat-par" value="" />
            <button id="btn-oc-review-round">Review</button>
            <div id="review-round-modal" class="hidden"></div>
            <div id="review-content"></div>
            <div id="oc-more-sheet" class="hidden"></div>
        `;
        UI.btnOcReviewRound = document.getElementById('btn-oc-review-round');
        UI.reviewRoundModal = document.getElementById('review-round-modal');
        UI.reviewContent = document.getElementById('review-content');
        UI.ocTeeSelect = document.getElementById('oc-tee-select');

        const tee = COURSE_DATA['Keperra – Old Course (9 holes)']['Blue (Men)'];
        // Resumed 9-hole round: setup DOM inputs (#oc-stat-par, #oc-tee-select) reset to "" after reload,
        // while AppState restored the round from localStorage.
        AppState.currentUser = { uid: 'u1' };
        AppState.activeRoundId = 'round_resumed_1';
        AppState.currentRoundHoles = 9;
        AppState.currentRoundCourseName = 'Keperra – Old Course (9 holes)';
        AppState.currentRoundTee = 'Blue (Men)';
        AppState.currentRoundRatings = { rating: tee.rating, slope: tee.slope, par: tee.par, counting: true };
        AppState.currentCoursePars = [...tee.pars];
        // Scratch (DH 0) golfer makes par on holes 1-8 and a 12 (blow-up) on hole 9 (par 5).
        // Total gross = 31 + 12 = 43.
        // Stableford: 8*2 + 0 = 16 pts.
        // True WHS AGS = 36 + 0 - (16 - 18) = 38 (capped net double bogey on hole 9), NOT 43!
        AppState.liveRoundGroups = [{
            uid: 'u1',
            name: 'Alex',
            dailyHandicap: 0,
            dailyHandicapHoles: 9,
            scores: { 1: 5, 2: 4, 3: 4, 4: 3, 5: 5, 6: 3, 7: 4, 8: 3, 9: 12 },
            simpleStats: {},
            compStats: {},
        }];
    });

    it('shows unavailable points and AGS when the tee has no stroke index', async () => {
        AppState.currentRoundCourseName = 'Custom';
        initOnCourse();
        UI.btnOcReviewRound.click();
        await vi.waitFor(() => expect(UI.reviewContent.textContent).toMatch(/Gross\s*43/));
        expect(UI.reviewContent.textContent).toMatch(/Pts\s*—/);
        expect(UI.reviewContent.textContent).toMatch(/AGS\s*—/);
    });

    it('Review Card should show WHS-capped AGS (38), not raw totalGross (43), after reload', async () => {
        initOnCourse();
        UI.btnOcReviewRound.click();
        await vi.waitFor(() => expect(UI.reviewContent.textContent).toMatch(/Gross\s*43/));

        const text = UI.reviewContent.textContent;
        // AGS cell should be 38, not 43
        expect(text).toMatch(/AGS\s*38/);
        expect(text).not.toMatch(/AGS\s*43/);
    });
});
