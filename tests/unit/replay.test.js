import { expect, it } from 'vitest';
import { events, replay, rounds, savedCard, shots, teeDrawing } from '../e2e/replay/rounds.js';

const logged = {
    id: 's1', roundId: 'r1', uid: 'me', hole: 1, shotNumber: 1,
    lineFrame: { courseSlug: 'keperra', physicalHole: 19, origin: { lat: -27, lon: 153 }, bearing: 1 },
    lineActual: [{ x: 0, y: 0 }, { x: 2, y: 85 }, { x: 5, y: 160 }],
};

it.each([
    ['metadata alone', { lineActual: undefined }],
    ['a plan', { planned: true }],
    ['a changed midpoint', { lineActual: [logged.lineActual[0], { x: 3, y: 85 }, logged.lineActual[2]] }],
    ['a different document', { _id: 's2' }],
])('distinguishes a recovered shot from %s', (_, patch) => {
    expect(shots([{ ...logged, ...patch }])).not.toEqual(shots([logged]));
});

it('rejects missing, malformed and stationary lines before using any drawing as the recovery reference', () => {
    const tee = { x: 0, y: 0 };
    for (const lineActual of [undefined, [], [tee], [tee, tee], [tee, { x: NaN, y: 42 }]]) {
        expect(() => teeDrawing({ ...logged, lineActual })).toThrow('Invalid Actual');
    }
    expect(teeDrawing(logged).lineActual).toEqual(logged.lineActual);
    expect(shots([{ ...logged, _id: 's1', planned: false }])).toEqual(shots([logged]));
});

it('keeps each intermediate input independent, including shots, corrections and unplayed holes', () => {
    const log = events(rounds[0]);
    expect(log[0].expected.players[0].scores).toEqual({});
    expect(log[1].expected.shots).toEqual([{ hole: 1, shotNumber: 1, planned: false,
        lineFrame: { courseSlug: 'keperra', physicalHole: 19 } }]);
    expect(log[1].expected.players[0].scores).toEqual({ 1: 1 });
    expect(log[2].expected.players[0].scores).toEqual({ 1: 4 });
    expect(log[3].expected.players[0].scores).toEqual({ 1: 5 });
    const cards = log.at(-1).expected.players.map(savedCard);
    expect(cards.map(c => c.holeScores.map(h => h.gross))).toEqual([
        [5, 4, 3, 5, 5, 4, 3, 5, 4], [4, 5, 4, 5, 5, 5, 2, 4, 3],
    ]);
    expect(cards[0]).toMatchObject({ totalGross: 38, totalPutts: 2 });
});

it('keys four complete cards by course hole even after the turn', () => {
    const log = events(rounds[1]);
    expect(log.filter(e => e.action === 'next').map(e => e.hole)).toEqual([9, 1, 2, 3, 4, 5, 6, 7]);
    const cards = log.at(-1).expected.players.map(savedCard);
    expect(cards.map(c => c.totalGross)).toEqual([36, 38, 38, 36]);
    for (const card of cards) expect(card.holeScores).toHaveLength(9);
});

it('stops at the first divergent event and includes the assertion diff', async () => {
    const steps = [];
    await expect(replay(events(rounds[0]), ({ step }) => {
        steps.push(step);
        if (step >= 2) throw new Error('gross expected 1, received 0');
    })).rejects.toThrow(/First divergence at .*"step":2,"action":"shot".*\ngross expected 1, received 0/);
    expect(steps).toEqual([1, 2]);
});
