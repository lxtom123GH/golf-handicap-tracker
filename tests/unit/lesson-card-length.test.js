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

const base = { adjustedGross: 42, rating: 36, slope: 113, date: '2026-09-01' };
const nine = { ...base, holesPlayed: 9, stats: { putts: 15, gir: 9, fwy: 7 },
    holeScores: [3, 3, 4, 4, 4, 4, 4, 5, 5].map(par => ({ par })) };

it('reports a perfect nine with its seven fairway opportunities', async () => {
    data.whs_rounds = [nine];
    const text = await prompt();
    expect(text).toMatch(/GIR: 9\/9/);
    expect(text).toMatch(/Fairways hit: 7\/7/i);
    expect(text).toMatch(/Putts: 15 over 9 holes/);
});
it('combines measured holes and identifies fairway counts with unknown opportunities', async () => {
    data.whs_rounds = [nine, { ...base, holesPlayed: 18, course: 'Unknown tee', stats: { putts: 32, gir: 0, fwy: 5 } }];
    const text = await prompt();
    expect(text).toMatch(/GIR: 9\/27/);
    expect(text).toMatch(/Fairways hit: 7\/7.*5 hits.*unknown/i);
    expect(text).toMatch(/Putts: 47 over 27 holes/);
});
