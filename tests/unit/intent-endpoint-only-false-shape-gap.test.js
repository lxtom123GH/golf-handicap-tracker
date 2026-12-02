import { describe, it, expect } from 'vitest';
import server from '../../functions/lib/intent.js';
import { summariseClub } from '../../src/intent-analysis.js';

const endpoint = (longM = 0) => ({
    club: 'Driver', lineIntended: [[0, 0], [0, 100], [0, 200]],
    actualEndpointOnly: true, lineActual: null,
    derived: { startLine: null, shape: null, finishOffset: { longM, rightM: 0 } },
});

describe('Practice Caddy with endpoint-only GPS finishes', () => {
    it('has no shape verdict for on-target finishes', () => {
        const shots = Array.from({ length: 5 }, () => endpoint());
        expect(server.summariseShots(shots).basis).toEqual([]);
        expect(summariseClub(shots).sentence).toMatch(/both flight lines/);
        expect(server.intentPromptSection(shots)).toBe('');
    });

    it('describes an observed distance gap without inventing a flight', () => {
        const shots = Array.from({ length: 5 }, () => endpoint(-20));
        const prompt = server.intentPromptSection(shots);
        expect(prompt).toContain('20 m short of plan');
        expect(prompt).not.toMatch(/swing it it|5 shots with both lines/);
    });

    it('compares shapes only for shots whose flight was observed', () => {
        const curve = [[0, 0], [25, 100], [0, 200]];
        const observed = { club: 'Driver', lineIntended: curve, lineActual: curve };
        const shots = [...Array.from({ length: 5 }, () => endpoint()), observed];
        expect(server.summariseShots(shots).basis).toEqual([]);
        expect(summariseClub(shots).sentence).not.toContain('You plan to');
    });
});
