// @vitest-environment node
import { expect, it } from 'vitest';
import { snapToPlayable } from '../../../gps-bias.js';

// A straight northward hole makes the x coordinate the lateral offset in metres.
const tee = { lat: -27, lon: 153 };
const centre = { lat: -26.997, lon: 153 };
const hole = { tee, green: { centre }, line: [tee, centre] };

it('leaves fixes in the schematic fairway and its 8 m buffer alone', () => {
    expect(snapToPlayable([15, 100], hole)).toEqual({ xy: [15, 100], snapped: false, distM: 0 });
    expect(snapToPlayable([27, 100], hole)).toEqual({ xy: [27, 100], snapped: false, distM: 8 });
});

it('snaps at exactly 40 m of correction but leaves a fix beyond that limit alone', () => {
    const edge = snapToPlayable([-67, 100], hole);
    expect(edge.snapped).toBe(true);
    expect(edge.distM).toBe(40);
    expect(edge.xy[0]).toBeCloseTo(-27);
    expect(edge.xy[1]).toBeCloseTo(100);
    const outside = snapToPlayable([-67.1, 100], hole);
    expect(outside.snapped).toBe(false);
    expect(outside.xy).toEqual([-67.1, 100]);
    expect(outside.distM).toBeCloseTo(40.1);
});

it('prefers the measured fairway width to the schematic strip', () => {
    const fairwayLine = hole.line.map(p => ({ ...p, widthM: 20 }));
    const result = snapToPlayable([25, 100], { ...hole, fairwayLine });
    expect(result.snapped).toBe(true);
    expect(result.xy[0]).toBeCloseTo(18);
    expect(result.distM).toBeCloseTo(7);
});

it('does not infer a corridor from a single line point', () => {
    const fix = [32, 100];
    expect(snapToPlayable(fix, { ...hole, line: [tee] }))
        .toEqual({ xy: fix, snapped: false, distM: Infinity });
});
