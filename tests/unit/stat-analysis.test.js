// Decision 15 (2026-10-07): the locker room's "Mental Routine" tile read
// simpleStats[h].routines.pre, a key nothing writes (Simple's chip wrote
// simpleStats[h].routine; Detailed routines live on the shot docs), so it
// always said N/A. The tile and its mentalScore field are gone.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const callable = vi.fn(async () => ({ data: { answer: 'ok' } }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn(() => callable) }));
vi.mock('firebase/firestore', async (orig) => ({
    ...(await orig()),
    collection: vi.fn((_db, name) => name),
    query: vi.fn((collection, ...filters) => ({ collection, filters })),
    where: vi.fn((...args) => args),
    getDocs: vi.fn(async () => ({
        forEach: (fn) => [{ roundId: "r1", uid: "me", penalty: 0 }]
            .forEach(d => fn({ data: () => d })),
    })),
}));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'me' } }, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

import { AppState } from '../../src/state.js';
import { initOnCourse, runStatAnalysis } from '../../src/oncourse.js';
import { UI } from '../../src/ui.js';
import { getDocs } from 'firebase/firestore';

beforeEach(() => {
    document.body.innerHTML = `
        <div id="stat-analysis-modal" class="hidden"><div id="stat-analysis-results"></div></div>`;
    AppState.currentUser = { uid: 'me' };
    AppState.activeRoundId = 'r1';
    AppState.currentCoursePars = [4, 3, 5];
    AppState.liveRoundGroups = [{ uid: 'me', scores: { 1: 5, 2: 3, 3: 6 }, simpleStats: { 1: { putts: 2 } } }];
    callable.mockClear();
    getDocs.mockClear();
});

describe('round shot access for a player', () => {
    const expectOwnShotsQuery = () => expect(getDocs).toHaveBeenCalledWith({
        collection: 'shots',
        filters: expect.arrayContaining([['roundId', '==', 'r1'], ['uid', '==', 'me']]),
    });

    it('requests the signed-in player’s shots during analysis', async () => {
        await runStatAnalysis();
        expectOwnShotsQuery();
    });

    it('requests the signed-in player’s shots when opening Review Card', async () => {
        AppState.currentRoundTee = 'Blue';
        UI.btnOcReviewRound = document.createElement('button');
        UI.reviewRoundModal = document.createElement('div');
        UI.reviewContent = document.createElement('div');
        initOnCourse();
        UI.btnOcReviewRound.click();
        await vi.waitFor(() => expect(UI.reviewContent.textContent).toContain('View Shot History (1)'));
        expectOwnShotsQuery();
    });
});

describe('Instant Analysis (decision 15)', () => {
    it('has no always-N/A "Mental Routine" tile, and sends no mentalScore', async () => {
        await runStatAnalysis();
        const html = document.getElementById('stat-analysis-results').innerHTML;
        expect(html).toMatch(/FIR%/); // the panel rendered
        expect(html).not.toMatch(/Mental Routine/);
        expect(callable).toHaveBeenCalledTimes(1);
        expect('mentalScore' in callable.mock.calls[0][0]).toBe(false);
    });
});
