import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    rounds: [],
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ name })),
    query: vi.fn((col) => ({ col: col?.name })),
    where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
    doc: vi.fn((_db, col, id) => ({ col, id })),
    getDoc: vi.fn(async () => ({ exists: () => true, data: () => ({ handicapIndex: '18.0' }) })),
    getDocs: vi.fn(async (q) => {
        if (q?.col === 'users') {
            return {
                empty: false,
                docs: [{ id: 'a1', data: () => ({ displayName: 'Alice', email: 'a@example.com' }) }],
                forEach: (cb) => cb({ id: 'a1', data: () => ({ displayName: 'Alice', email: 'a@example.com' }) }),
            };
        }
        if (q?.col === 'whs_rounds') {
            return {
                empty: false,
                docs: h.rounds.map((r, i) => ({ id: `r${i}`, data: () => r })),
                forEach: (cb) => h.rounds.forEach((r, i) => cb({ id: `r${i}`, data: () => r })),
            };
        }
        return { empty: true, docs: [], forEach: () => {} };
    }),
    addDoc: vi.fn(), deleteDoc: vi.fn(), updateDoc: vi.fn(),
    arrayRemove: vi.fn(), serverTimestamp: vi.fn(),
}));
vi.mock('../../src/videos.js', () => ({ renderVideoLibrary: vi.fn() }));
vi.mock('../../src/analytics.js', () => ({ aggregateShotPatterns: vi.fn() }));
vi.mock('../../src/modules/intent-render.js', () => ({ renderIntentPanel: vi.fn() }));
vi.mock('../../src/modules/hole-plan-card.js', () => ({ mountHolePlanCard: vi.fn(() => ({ destroy: vi.fn() })) }));

import { AppState } from '../../src/state.js';
import { bindCoachDashboard } from '../../src/coach.js';

describe('REPRO: Coach dashboard drops rounds with 0 fairways or 0 GIR from athlete averages', () => {
    beforeEach(() => {
        h.rounds = [
            { uid: 'a1', course: 'Keperra', adjustedGross: 95, rating: 72, slope: 124, holesPlayed: 18, date: new Date('2026-10-02'), stats: { putts: 36, fwy: 0, gir: 0 } },
            { uid: 'a1', course: 'Keperra', adjustedGross: 88, rating: 72, slope: 124, holesPlayed: 18, date: new Date('2026-10-01'), stats: { putts: 34, fwy: '6', gir: 4 } },
            { uid: 'a1', course: 'Keperra', adjustedGross: 91, rating: 72, slope: 124, holesPlayed: 18, date: new Date('2026-09-30'), stats: { putts: null, fwy: '', gir: null } },
        ];
        document.body.innerHTML = `
            <button class="tab-btn" data-target="tab-coach">Coach</button>
            <div id="coach-roster-section"><div id="coach-roster-list"></div></div>
            <div id="coach-player-view" class="hidden">
                <div id="coach-view-name"></div>
                <div id="coach-view-hi"></div>
                <table><tbody id="coach-whs-tbody"></tbody></table>
                <div id="coach-stat-putts"></div>
                <div id="coach-stat-fwy"></div>
                <div id="coach-stat-gir"></div>
                <div id="coach-practice-list"></div>
                <div id="coach-notes-list"></div>
                <div id="coach-assigned-drills-list"></div>
                <div id="coach-videos-list"></div>
            </div>
        `;
        window.currentUserIsCoach = true;
        AppState.currentUser = { uid: 'coach1', isCoach: true };
    });

    it('average of [0, 6] fairways must be 3.0/14 and [0, 4] GIR must be 2.0/18 (not 6.0/14 and 4.0/18)', async () => {
        bindCoachDashboard();
        document.querySelector('[data-target="tab-coach"]').click();
        await vi.waitFor(() => expect(document.querySelector('#coach-roster-list .roster-card, #coach-roster-list > div')).toBeTruthy());

        // Open athlete card
        const card = document.querySelector('#coach-roster-list .roster-card, #coach-roster-list > div');
        card.click();
        await vi.waitFor(() => expect(document.getElementById('coach-stat-fwy').textContent).not.toBe(''));

        expect(document.getElementById('coach-stat-fwy').textContent).toBe('3.0/14');
        expect(document.getElementById('coach-stat-gir').textContent).toBe('2.0/18');
    });
});
