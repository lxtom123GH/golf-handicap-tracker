import { afterEach, expect, it, vi } from 'vitest';
import { getDocs } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { aggregateShotPatterns } from '../../../analytics.js';
import { bindAiGenerator, generateAIResponse } from '../../../ai.js';

vi.mock('../../../firebase-config.js', () => ({ db: {}, functions: {} }));
vi.mock('../../../ui.js', () => ({ UI: {} }));
vi.mock('../../../state.js', () => ({ AppState: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_, name) => name,
    query: (name, ...filters) => ({ name, filters }),
    where: (...args) => args,
    orderBy: (...args) => args,
    limit: n => n,
    getDocs: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));

afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.resetAllMocks();
});

function shots(...records) {
    return { docs: records.map(record => ({ data: () => record })) };
}

it('combines club and date filters on cached shots and starts fresh for the next player', async () => {
    const now = Date.parse('2026-05-01T12:00:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const cutoff = now - 30 * 86400000;
    getDocs.mockResolvedValueOnce(shots(
        { club: 'Driver', timestamp: new Date(cutoff).toISOString(), missPattern: 'Left' },
        { club: 'Driver', timestamp: new Date(cutoff - 1).toISOString(), missPattern: 'Right' },
        { club: '7i', timestamp: new Date(now).toISOString(), missPattern: 'Short' },
    )).mockResolvedValueOnce(shots({ club: 'Putter', missPattern: 'On Target' }));
    document.body.innerHTML = '<div id="coach-shot-dispersion"></div>';
    const panel = document.getElementById('coach-shot-dispersion');
    const click = selector => panel.querySelector(selector).click();

    await aggregateShotPatterns('first');
    expect(panel.textContent).toContain('Result vs Target (3 shots)');
    click('[data-group="driver"]');
    expect(panel.textContent).toContain('Result vs Target (2 shots)');
    click('[data-days="30"]');
    expect(panel.textContent).toMatch(/Left\s*100%/);
    click('[data-group="wedges"]');
    expect(panel.textContent).toContain('No detailed shots');
    click('[data-group="irons"]');
    expect(panel.textContent).toMatch(/Short\s*100%/);
    expect(getDocs).toHaveBeenCalledOnce();

    await aggregateShotPatterns('second');
    expect(getDocs.mock.lastCall[0].filters).toContainEqual(['uid', '==', 'second']);
    expect(panel.textContent).toMatch(/On Target\s*100%/);
});

it('recovers from a lesson plan limit and regenerates for the same student only once', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getDocs.mockResolvedValue([]);
    const ask = vi.fn()
        .mockRejectedValueOnce({ code: 'functions/resource-exhausted' })
        .mockResolvedValueOnce({ data: { answer: '## Wedge practice' } });
    httpsCallable.mockReturnValue(ask);
    bindAiGenerator();
    bindAiGenerator();
    const button = document.getElementById('btn-regenerate-ai');
    const response = document.getElementById('ai-response-area');
    const error = document.getElementById('ai-error-area');

    const first = generateAIResponse('student', 'coach');
    expect(button.disabled).toBe(true);
    await first;
    expect(error.classList.contains('hidden')).toBe(false);
    expect(error.textContent).toMatch(/daily AI limit/i);
    expect(button.disabled).toBe(false);

    getDocs.mockClear();
    button.click();
    expect(button.disabled).toBe(true);
    expect(error.classList.contains('hidden')).toBe(true);
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(response.classList.contains('hidden')).toBe(false);
    expect(response.querySelector('h2').textContent).toBe('Wedge practice');
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.lastCall[0].prompt).toContain('Student Stats');
    expect(getDocs.mock.calls.map(([request]) => request.name)).toEqual(
        expect.arrayContaining(['whs_rounds', 'practice_rounds', 'shots']),
    );
    for (const [request] of getDocs.mock.calls) {
        expect(request.filters).toContainEqual(['uid', '==', 'student']);
    }
});
