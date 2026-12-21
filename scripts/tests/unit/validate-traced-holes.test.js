// @vitest-environment node
import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const validator = fileURLToPath(new URL('../../validate-traced-holes.mjs', import.meta.url));

// A ~150 m par three with a roughly 22 m wide green centred on the pin.
const green = [
    [-0.0001, 0], [-0.00007, 0.00007], [0, 0.0001], [0.00007, 0.00007],
    [0.0001, 0], [0.00007, -0.00007], [0, -0.0001], [-0.00007, -0.00007],
    [-0.0001, 0],
];

function validate(ring, extraFeatures = []) {
    const hole = {
        par: 3, tee: { lat: -0.00135, lon: 0, source: 'osm' },
        green: { centre: { lat: 0, lon: 0 } },
        bboxWGS84: [-0.001, -0.002, 0.001, 0.001],
        features: {
            source: { provider: 'synthetic' },
            features: [{
                properties: { golf: 'green' },
                geometry: { type: 'Polygon', coordinates: [ring] },
            }, ...extraFeatures],
        },
    };
    const dir = mkdtempSync(join(tmpdir(), 'validate-hole-'));
    try {
        const file = join(dir, 'trace.json');
        writeFileSync(file, JSON.stringify({ holes: { 7: hole } }));
        return spawnSync(process.execPath, [validator, file], { encoding: 'utf8' });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

it('accepts a closed green and an in-corridor bunker landmark', () => {
    const result = validate(green, [{
        properties: { golf: 'bunker' },
        geometry: { type: 'Point', coordinates: [0.0002, 0] },
    }]);
    expect(result.status, result.stderr).toBe(0);
});

it.each([
    ['open longitude', [0, 0]],
    ['open latitude', [-0.0001, 0.00001]],
])('rejects a green with an %s even when its depth and area pass', (_, last) => {
    const result = validate([...green.slice(0, -1), last]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('hole 7: green: not a closed polygon');
});

it.each([
    ['missing ring', null],
    ['missing longitude', [null, 0.00007]],
    ['missing latitude', [0.00007]],
])('reports a %s against the hole instead of evaluating invalid geometry', (_, point) => {
    const ring = point && green.with(3, point);
    const result = validate(ring);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('hole 7: green: not a closed polygon');
});

it('reports a crossing even for a closed polygon', () => {
    const result = validate(green.with(2, green[4]).with(4, green[2]));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('hole 7: green: polygon self-intersects');
});
