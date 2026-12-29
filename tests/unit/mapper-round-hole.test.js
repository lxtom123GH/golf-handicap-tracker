import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    mountedArgs: null,
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), doc: vi.fn(), getDoc: vi.fn(async () => ({ exists: () => false })),
    setDoc: vi.fn(), deleteDoc: vi.fn(), getDocs: vi.fn(), query: vi.fn(), where: vi.fn(),
}));
vi.mock('../../src/hole-overlay.js', () => ({
    courseSlugFor: () => 'keperra',
    loadCourseOverlay: vi.fn(async () => ({
        holes: {
            1: { tee: { lat: -27.4, lon: 152.9 }, green: { centre: { lat: -27.401, lon: 152.9 } } },
            19: {},
            10: { tee: { lat: -27.41, lon: 152.95 }, green: { centre: { lat: -27.411, lon: 152.95 } } },
        },
    })),
}));
vi.mock('../../src/hole-mapper.js', () => ({
    MAPPER_KINDS: ['green'],
    MAPPER_LIMITS: { maxFeatures: 12, maxVertices: 40 },
    mountHoleMapper: vi.fn((args) => {
        h.mountedArgs = args;
        return { destroy: vi.fn() };
    }),
}));

import { AppState } from '../../src/state.js';
import { bindHoleMapper } from '../../src/modules/event-binders.js';

describe('REPRO: "Map this hole" opens physical Hole 1 instead of physical Hole 10 on Keperra North', () => {
    beforeEach(() => {
        h.mountedArgs = null;
        document.body.innerHTML = `
            <button id="btn-oc-map-hole">Map this hole</button>
            <div id="oc-more-sheet"></div>
            <div id="hole-mapper" class="hidden">
                <canvas id="mapper-canvas"></canvas>
            </div>
        `;
        document.getElementById('hole-mapper').scrollIntoView = vi.fn();
        AppState.currentUser = { uid: 'u1' };
        AppState.currentRoundCourseName = 'Keperra – North Course (9 holes)';
        AppState.currentRoundTee = 'Blue (Men)';
        AppState.currentHole = 1; // Hole 1 of North Course is physical Hole 10!
    });

    it.each([['North', 10], ['West', 19], ['Old', 1]])('opens the physical first hole of %s', async (course, physical) => {
        AppState.currentRoundCourseName = `Keperra – ${course} Course (9 holes)`;
        bindHoleMapper();
        document.getElementById('btn-oc-map-hole').click();
        await vi.waitFor(() => expect(h.mountedArgs).not.toBeNull());

        expect(h.mountedArgs.holeNumber).toBe(physical);
    });
});
