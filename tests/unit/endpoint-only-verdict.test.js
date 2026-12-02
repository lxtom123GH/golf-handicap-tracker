import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { summariseShots, intentPromptSection } = require('../../functions/lib/intent.js');

describe('REPRO: Endpoint-only GPS shots fabricate a false shape gap and emit garbled "swing it it" text', () => {
    it('on-target endpoint-only shots (no observed shape) must not report a shape gap or "swing it it"', () => {
        const shots = Array.from({ length: 5 }, (_, i) => ({
            club: 'Driver',
            lineIntended: [[0, 0], [0, 100], [0, 200]],
            lineActual: null,
            actualEndpointOnly: true,
            derived: {
                startLine: null,
                shape: null,
                carryM: 200,
                finishOffset: { longM: 0, rightM: 0 },
            },
            timestamp: `2026-10-0${i + 1}T00:00:00Z`,
        }));

        const { basis } = summariseShots(shots);
        const prompt = intentPromptSection(shots);

        expect(basis.find(b => b.gapType === 'shape')).toBeUndefined();
        expect(prompt).not.toContain('swing it it');
        for (const shot of shots) shot.derived.finishOffset.longM = -15;
        expect(summariseShots(shots).basis[0]?.gapType).toBe('distance');
        expect(intentPromptSection(shots)).not.toContain('swing it it');
    });
});
