import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ shots: [] }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(),
    getDocs: vi.fn(async () => ({ docs: h.shots.map(s => ({ data: () => s })) })),
}));

import { aggregateShotPatterns } from '../../src/analytics.js';

const groups = async shots => {
    h.shots = shots;
    document.body.innerHTML = '<div id="coach-shot-dispersion"></div>';
    await aggregateShotPatterns('u1');
    return [...document.querySelectorAll('.stat-group')].map(el => el.textContent.replace(/\s+/g, ' ').trim());
};

it('says a pattern has no data instead of showing 0% for every outcome', async () => {
    expect(await groups([{ club: 'Putter' }])).toEqual([
        'Start Line (0 shots) Not recorded for these shots.',
        'Trajectory (0 shots) Not recorded for these shots.',
        'Shot Shape (0 shots) Not recorded for these shots.',
    ]);
});

it('keeps the figures of a recorded pattern beside an empty one, and counts one shot as "1 shot"', async () => {
    const [line, height, shape, miss] = await groups([{ club: '7 Iron', trajectory: 'High', missPattern: 'Long' }]);
    expect(line).toBe('Start Line (0 shots) Not recorded for these shots.');
    expect(height).toBe('Trajectory (1 shot) Low0% Medium0% High100%');
    expect(shape).toBe('Shot Shape (0 shots) Not recorded for these shots.');
    expect(miss).toContain('Result vs Target (1 shot)');
});
