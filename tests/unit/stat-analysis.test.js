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
    query: vi.fn((name, ...filters) => ({ name, filters })),
    where: vi.fn((field, op, value) => ({ field, op, value })),
    getDocs: vi.fn(async () => ({
        forEach: (fn) => [{ roundId: "r1", uid: "me", penalty: 0 }]
            .forEach(d => fn({ data: () => d })),
    })),
}));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: { uid: 'me' } }, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('../../src/modules/event-binders.js');

import { AppState } from '../../src/state.js';
import { auth } from '../../src/firebase-config.js';
import { UI } from '../../src/ui.js';
import { getDocs } from 'firebase/firestore';
import { initOnCourse, runStatAnalysis } from '../../src/oncourse.js';

beforeEach(() => {
    document.body.innerHTML = `
        <div id="stat-analysis-modal" class="hidden"><div id="stat-analysis-results"></div></div>`;
    AppState.currentUser = { uid: 'me' };
    AppState.activeRoundId = 'r1';
    AppState.currentCoursePars = [4, 3, 5];
    AppState.liveRoundGroups = [{ uid: 'me', scores: { 1: 5, 2: 3, 3: 6 }, simpleStats: { 1: { putts: 2 } } }];
    callable.mockClear();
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

describe('round shot reads', () => {
    const shots = [
        { uid: 'me', roundId: 'r1', hole: 1, shotNumber: 1, club: 'Wedge' },
        { uid: 'partner', roundId: 'r1', hole: 1, shotNumber: 1, club: 'Driver' },
        { uid: 'me', roundId: 'other', hole: 1, shotNumber: 1, club: 'Hybrid' },
    ];

    beforeEach(() => {
        auth.currentUser.isAdmin = false;
        getDocs.mockImplementation(async ({ name, filters }) => {
            expect(name).toBe('shots');
            if (!auth.currentUser.isAdmin && !filters.some(f =>
                f.field === 'uid' && f.op === '==' && f.value === auth.currentUser.uid)) {
                throw new Error('permission-denied');
            }
            const rows = shots.filter(s => filters.every(f => f.op === '==' && s[f.field] === f.value));
            return { forEach: fn => rows.forEach(s => fn({ data: () => s })) };
        });
    });

    it('restricts Instant Analysis to the golfer and active round', async () => {
        await runStatAnalysis();
        expect(getDocs).toHaveBeenLastCalledWith({ name: 'shots', filters: expect.arrayContaining([
            { field: 'uid', op: '==', value: 'me' }, { field: 'roundId', op: '==', value: 'r1' },
        ]) });
        expect(callable).toHaveBeenCalledOnce();
    });

    it.each([false, true])('renders permitted shot histories on the Review Card (admin=%s)', async isAdmin => {
        auth.currentUser.isAdmin = isAdmin;
        AppState.currentRoundTee = 'Blue';
        AppState.liveRoundGroups = [
            ...AppState.liveRoundGroups, { uid: 'partner', name: 'Partner', scores: { 1: 4 } },
        ];
        UI.btnOcReviewRound = document.createElement('button');
        UI.reviewRoundModal = document.createElement('div');
        UI.reviewContent = document.createElement('div');
        initOnCourse();
        UI.btnOcReviewRound.click();
        await vi.waitFor(() => expect(UI.reviewContent.textContent).toContain('Wedge'));
        expect(UI.reviewContent.textContent.includes('Driver')).toBe(isAdmin);
        expect(UI.reviewContent.textContent).not.toContain('Hybrid');
    });
});
