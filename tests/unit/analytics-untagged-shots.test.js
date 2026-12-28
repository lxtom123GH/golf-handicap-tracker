import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ shots: [] }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
    getDocs: vi.fn(async () => ({ docs: h.shots.map(s => ({ data: () => s })) })),
}));

import { aggregateShotPatterns } from '../../src/analytics.js';

it('works out each shot pattern from the shots that recorded it, and says how many', async () => {
    h.shots = Array.from({ length: 10 }, (_, i) => ({
        club: '7 Iron',
        ...(i < 4 ? { startLine: 'Straight', shape: 'Draw' } : {}),
        ...(i < 2 ? { trajectory: i ? 'High' : 'Low' } : {}),
    }));
    document.body.innerHTML = '<div id="coach-shot-dispersion"></div>';
    await aggregateShotPatterns('u1');
    const [line, height, shape] = [...document.querySelectorAll('.stat-group')]
        .map(el => el.textContent.replace(/\s+/g, ' ').trim());
    expect(line).toBe('Start Line (4 shots) Left0% Straight100% Right0%');
    expect(height).toBe('Trajectory (2 shots) Low50% Medium0% High50%');
    expect(shape).toBe('Shot Shape (4 shots) Hook0% Draw100% Straight0% Fade0% Slice0%');
});
