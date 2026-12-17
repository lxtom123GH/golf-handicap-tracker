import { beforeEach, expect, it, vi } from 'vitest';
import { generateAIResponse } from '../../src/ai.js';
import { UI } from '../../src/ui.js';

const data = vi.hoisted(() => ({ whs_rounds: [], practice_rounds: [], shots: [], ask: vi.fn() }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, functions: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => data.ask }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name, where: vi.fn(), query: name => name,
    getDocs: async name => ({ forEach: fn => data[name].forEach((row, i) => fn({ id: row.id ?? String(i), data: () => row })) }),
}));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
beforeEach(() => {
    data.whs_rounds = []; data.practice_rounds = []; data.shots = [];
    data.ask.mockReset().mockResolvedValue({ data: { answer: 'Test plan' } });
    UI.aiModalOverlay = document.createElement('div');
    document.body.innerHTML = ['ai-loading', 'ai-response-area', 'ai-response-content', 'ai-error-area', 'ai-error-msg', 'btn-regenerate-ai']
        .map(id => `<div id="${id}"></div>`).join('');
});
async function prompt() {
    await generateAIResponse('test-player', 'coach');
    expect(data.ask).toHaveBeenCalledTimes(1);
    return data.ask.mock.calls[0][0].prompt;
}

it('uses the newest six dated drills with document ID breaking ties', async () => {
    data.practice_rounds = [
        { id: 'z', drillName: 'Tie Z', date: new Date('2026-11-07') },
        ...Array.from({ length: 6 }, (_, i) => ({ id: String(i), drillName: 'Day ' + (i + 1),
            date: { toDate: () => new Date(2026, 10, i + 1) } })),
        { id: 'a', drillName: 'Tie A', date: new Date('2026-11-07') },
        { id: 'missing', drillName: 'Undated' },
    ];
    const text = await prompt();
    expect(text).toMatch(/Tie A.*Tie Z.*Day 6.*Day 5.*Day 4.*Day 3/);
    expect(text).not.toMatch(/Day [12]|Undated/);
});
