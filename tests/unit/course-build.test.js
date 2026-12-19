// @vitest-environment node
import { beforeEach, afterEach, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const run = promisify(execFile);
const course = 'public/courses/ashgrove.json';
const traced = 'public/courses/ashgrove.traced.json';
const box = [153, -27.003, 153.001, -27];
const trace = (date = '2026-01-01', kind = 'green') => JSON.stringify({
    updatedAt: date, features: { meta: { physicalHole: 1 }, features: [{
        properties: { golf: kind }, geometry: { ring: box.map((lon, lat) => ({ lon, lat })) },
    }] },
});
let cwd;
const read = file => readFileSync(join(cwd, file), 'utf8');
const put = (file, data) => writeFileSync(join(cwd, file), data);
const json = file => JSON.parse(read(file));

function cli([script, ...args], env = {}) {
    return run(process.execPath, [
        '--import', new URL('../fixtures/course-build.mjs', import.meta.url).href, resolve('scripts', script + '.mjs'), ...args,
    ], { cwd, timeout: 12000, env: { ...process.env, TRACE: trace(), ...env } });
}

const merge = ['merge-traced-holes', traced, '--into', course];
const osm = ['fetch-osm-holes', 'ashgrove'];
const hand = ['export-hand-traces', '--course', 'ashgrove', '--emulator', '--write'];

beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'course-test-'));
    mkdirSync(join(cwd, 'public/courses'), { recursive: true });
    put(course, JSON.stringify({ holes: { 1: { bboxWGS84: box } } }));
    put(traced, JSON.stringify({ holes: { 1: { features: { features: [{ properties: { golf: 'green' } }] } } } }));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

it.each([merge, hand, osm].map(args => [args[0], args]))(
    '%s leaves the last complete JSON on interruption and can run twice', async (_, args) => {
        const target = args === hand ? traced : course;
        const before = read(target);
        await expect(cli(args, { STOP_AT: '.json' })).rejects.toMatchObject({ code: 71 });
        expect(read(target)).toBe(before);
        await cli(args);
        const result = json(target);
        await Promise.all([cli(args, { NEXT_DAY: '1' }), cli(args, { NEXT_DAY: '1' })]);
        expect(json(target)).toEqual(result);
    }, 20000);

it('will not publish an older hand trace over a newer export', async () => {
    await cli(hand, { TRACE: trace('2026-02-01', 'bunker') });
    await cli(hand);
    expect(json(traced).holes[1].features.features[0].properties.golf).toBe('bunker');
});

it('refuses an empty rebuild or a rebuild that would erase merged work', async () => {
    await cli(merge);
    const before = read(course);
    await expect(cli(osm, { EMPTY_OSM: '1' })).rejects.toThrow();
    await expect(cli(osm)).rejects.toThrow();
    expect(read(course)).toBe(before);
});

it('keeps existing kinds when the supplied trace contains only part of a selection', async () => {
    const original = json(course);
    original.holes[1].features = { features: [{ properties: { golf: 'bunker' } }] };
    put(course, JSON.stringify(original));
    await cli([...merge, '--kinds', 'green,bunker']);
    const features = json(course).holes[1].features.features;
    expect(features.map(f => f.properties.golf).sort()).toEqual(['bunker', 'green']);
});

it('does not replace a complete set of holes with a partial download', async () => {
    const original = json(course);
    original.holes[2] = original.holes[1];
    put(course, JSON.stringify(original));
    await expect(cli(osm)).rejects.toThrow();
    expect(json(course)).toEqual(original);
});
