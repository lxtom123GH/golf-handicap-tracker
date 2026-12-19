// @vitest-environment node
import { describe, expect, it } from 'vitest';
import intent from '../../functions/lib/intent.js';

const { summariseShots, intentPromptSection } = intent;
const straight = [[0, 0], [0, 100]];
const group = (club, fields) => Array.from({ length: 5 }, () => ({
    club, lineIntended: straight, ...fields,
}));

function gpsFinishes(longM) {
    return group('7 Iron', {
        actualEndpointOnly: true,
        lineActual: null,
        derived: { finishOffset: { longM, rightM: 0 } },
    });
}

describe('practice plan gap selection', () => {
    it('keeps on-target GPS finishes in the summary without suggesting a shape drill', () => {
        const shots = gpsFinishes(0);
        const { clubs, basis } = summariseShots(shots);
        expect(clubs[0]).toMatchObject({ n: 5, startAngleGapDeg: null, finish: { meanLongM: 0 } });
        expect(basis).toEqual([]);
        expect(intentPromptSection(shots)).toBe('');
    });

    it.each([[-10, 'short of'], [10, 'past']])('reports a GPS distance gap of %i m without guessing the flight', (longM, direction) => {
        const shots = gpsFinishes(longM);
        expect(summariseShots(shots).basis).toEqual([
            { club: '7 Iron', gapType: 'distance', gapValue: 10, unit: 'm' },
        ]);
        const prompt = intentPromptSection(shots);
        expect(prompt).toContain(`Gap: distance, 10 m ${direction} plan.`);
        expect(prompt).not.toContain('start centre');
        expect(prompt).not.toContain('both lines');
    });

    it('applies the distance threshold before rounding for display', () => {
        const shots = group('Wedge', { lineActual: [[0, 0], [0, 109.9]] });
        expect(summariseShots(shots).basis).toEqual([]);
    });

    it('ranks by multiples of each threshold and keeps one lesson per club', () => {
        const shots = [
            ...group('Wedge', { lineActual: [[0, 0], [0, 115]] }),
            ...group('5 Iron', { lineActual: [[0, 0], [0, 30], [6, 60], [0, 100]] }),
            ...group('Driver', { lineActual: [[0, 0], [-20, 120]] }),
        ];
        const ranked = [
            { club: 'Driver', gapType: 'start line', gapValue: 9.5, unit: 'deg' },
            { club: 'Wedge', gapType: 'distance', gapValue: 15, unit: 'm' },
            { club: '5 Iron', gapType: 'shape', gapValue: 1, unit: '' },
        ];
        expect(summariseShots(shots).basis).toEqual(ranked.slice(0, 2));
        expect(summariseShots(shots, { maxClubs: 3 }).basis).toEqual(ranked);
        const prompt = intentPromptSection(shots, { maxClubs: 1 });
        expect(prompt).toContain('9.5° left of plan');
        expect(prompt).not.toMatch(/Wedge|5 Iron/);
    });
});
