// @vitest-environment node
import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const merger = fileURLToPath(new URL('../../merge-traced-holes.mjs', import.meta.url));
const line = [0, 1, 2].map(i => ({ lat: i / 1000, lon: 0, widthM: 30 }));
const feature = (golf, id) => ({ type: 'Feature', properties: { golf, id } });
const collection = (...features) => ({ type: 'FeatureCollection', features });
const bunker = feature('bunker', 'keep');
const existing = {
    tee: { lat: 0, lon: 0 }, green: { centre: { lat: 0.003, lon: 0 } },
    line, axisBearing: 0, features: collection(feature('green', 'old'), bunker),
};
const traced = {
    tee: { lat: 1, lon: 1 }, green: { centre: { lat: 1.003, lon: 1 } },
    line: [], axisBearing: 45, fairwayLine: line,
    features: collection(feature('green', 'new'), feature('rough', 'ignore')),
};

function merge(holes, ...options) {
    const dir = mkdtempSync(join(tmpdir(), 'merge-holes-'));
    try {
        const course = join(dir, 'course.json');
        const trace = join(dir, 'trace.json');
        writeFileSync(course, JSON.stringify({
            holes: { 1: existing, 2: existing }, source: { attribution: 'base' }, attributions: ['base'],
        }));
        writeFileSync(trace, JSON.stringify({
            holes, source: { provider: 'test', attribution: 'overlay', tracedAt: '2026-01-01' },
        }));
        execFileSync(process.execPath, [merger, trace, '--into', course, ...options]);
        return JSON.parse(readFileSync(course, 'utf8'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

it('replaces only selected greens and retains course anchors, other features and attribution', () => {
    const course = merge({ 1: traced, 2: traced, 3: traced }, '--holes', '1,3');
    expect(course.holes[1]).toMatchObject({
        ...existing,
        features: collection(bunker, {
            type: 'Feature',
            properties: { golf: 'green', id: 'new', source: 'test', tracedAt: '2026-01-01' },
        }),
    });
    expect(course.holes[1]).not.toHaveProperty('fairwayLine');
    expect(course.holes[2]).toEqual(existing);
    expect(course.holes[3]).toBeUndefined();
    expect(course.attributions).toEqual(['base', 'overlay']);
});

it('merges a requested fairway line without replacing polygon features', () => {
    const { holes } = merge({ 1: traced }, '--kinds', 'fairwayLine');
    expect(holes[1]).toMatchObject({ ...existing, fairwayLine: line });
    expect(holes[1].featuresSource.traced.kinds).toEqual(['fairwayLine']);
});

it('does not create a skipped hole when --allow-new finds no selected features', () => {
    const { holes } = merge({ 3: traced }, '--allow-new', '--kinds', 'bunker');
    expect(holes).toEqual({ 1: existing, 2: existing });
});

it('applies the same feature selection to new holes as to existing holes', () => {
    const { holes } = merge({ 3: traced }, '--allow-new', '--kinds', 'green');
    expect(holes[3].tee).toEqual(traced.tee);
    expect(holes[3].features.features.map(f => f.properties.golf)).toEqual(['green']);
    expect(holes[3]).not.toHaveProperty('fairwayLine');
});
