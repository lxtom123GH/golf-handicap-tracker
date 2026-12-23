import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    controllers: [],
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    doc: vi.fn(),
    getDoc: vi.fn(async () => ({ exists: () => false })),
    setDoc: vi.fn(async () => {}),
    deleteDoc: vi.fn(async () => {}),
    serverTimestamp: vi.fn(() => 'TS'),
}));
vi.mock('../../src/hole-overlay.js', () => ({
    loadCourseOverlay: vi.fn(async () => ({
        holes: {
            1: { tee: { lat: -27.4, lon: 152.9 }, green: { centre: { lat: -27.401, lon: 152.9 } } },
            2: { tee: { lat: -27.4, lon: 152.9 }, green: { centre: { lat: -27.402, lon: 152.9 } } },
        },
    })),
    mountHoleOverlay: vi.fn(() => {
        const ctl = {
            frame: { origin: [-27.4, 152.9], bearing: 0 },
            clear: vi.fn(),
            setPlan: vi.fn(),
            setCurves: vi.fn(),
            destroy: vi.fn(),
        };
        h.controllers.push(ctl);
        return ctl;
    }),
    curveCarryM: () => null,
}));

import { mountHolePlanCard } from '../../src/modules/hole-plan-card.js';
import { loadCourseOverlay } from '../../src/hole-overlay.js';

describe('REPRO: hole-plan-card.js re-mounts mountHoleOverlay without destroying the previous controller', () => {
    beforeEach(() => {
        h.controllers = [];
        document.body.innerHTML = `<div id="plan-root"></div>`;
    });

    it('switching holes must destroy the previous overlay controller instead of stacking listeners on the same canvas', async () => {
        const root = document.getElementById('plan-root');
        const card = mountHolePlanCard(root, { targetUid: 'u1', authorRole: 'self' });
        await vi.waitFor(() => expect(h.controllers).toHaveLength(1));
        const holeSel = root.querySelector('select[aria-label="Hole"], #plan-hole-select, select:nth-of-type(2)');
        holeSel.value = '2';
        holeSel.dispatchEvent(new Event('change'));
        await vi.waitFor(() => expect(h.controllers).toHaveLength(2));
        // Controller 1 must be destroyed before Controller 2 mounts on the same canvas!
        expect(h.controllers[0].destroy).toHaveBeenCalledTimes(1);
        card.destroy();
        expect(h.controllers[1].destroy).toHaveBeenCalledTimes(1);
    });

    it('does not mount a late course response after the card is destroyed', async () => {
        let finish;
        loadCourseOverlay.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        const card = mountHolePlanCard(document.getElementById('plan-root'), {targetUid: 'u1', authorRole: 'self'});
        card.destroy();
        finish({holes: {1: {}}});
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(h.controllers).toHaveLength(0);
    });
});
