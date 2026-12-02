import { beforeEach, expect, it, vi } from 'vitest';
import { generateAIResponse, bindAiGenerator } from '../../src/ai.js';

const h = vi.hoisted(() => ({ rounds: [], coach: vi.fn() }));
vi.mock('../../src/firebase-config.js', () => ({ db: {}, functions: {} }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => h.coach }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, name) => name, where: vi.fn(),
    orderBy: (field, direction) => ({ field, direction }),
    query: (name, _filter, order) => ({ name, order }),
    getDocs: async ({ name, order }) => ({
        forEach: visit => {
            if (name === 'whs_rounds') {
                const rows = [...h.rounds];
                if (order?.field === 'date' && order.direction === 'desc') rows.sort((a, b) => b.date - a.date);
                rows.forEach((r, i) => visit({ id: `r-${i}`, data: () => r }));
            }
        },
    }),
}));

function round(day, holesPlayed, differential, extra = {}) {
    const rating = holesPlayed === 9 ? 36 : 72;
    return { date: new Date(2026, 10, day), holesPlayed, adjustedGross: rating + differential,
        rating, slope: 113, ...extra };
}

beforeEach(() => {
    bindAiGenerator();
    h.coach.mockReset().mockResolvedValue({ data: { answer: 'Lesson' } });
});

async function promptFor(rounds) {
    h.rounds = rounds;
    await generateAIResponse('player', 'coach');
    expect(h.coach).toHaveBeenCalledTimes(1);
    return h.coach.mock.calls[0][0].prompt;
}

it('compares completed scores when a golfer switches from eighteens to nines', async () => {
    const prompt = await promptFor([
        round(6, 9, 8), round(1, 18, 16), round(7, 9, 3), round(4, 9, 8),
        round(2, 18, 16), round(5, 9, 8), round(3, 9, 8),
    ]);
    expect(prompt).toContain('Recent Differentials (newest first): [16.0, 16.0, 16.0, 16.0]');
    expect(prompt).toContain('Trend: STABLE');
});

it('keeps an excluded card out of the pair and leaves an unmatched nine pending', async () => {
    const prompt = await promptFor([round(1, 9, 4), round(2, 9, 11, { notCounting: true }),
        round(3, 9, 7), round(4, 18, 15), round(5, 9, 6)]);
    expect(prompt).toContain('Recent Differentials (newest first): [15.0, 11.0]');
    expect(prompt).toContain('Trend: insufficient data');
});
