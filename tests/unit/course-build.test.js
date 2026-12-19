// @vitest-environment node
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const hole = ['fetch-hole-imagery', 'ashgrove', '1'];
const context = ['fetch-course-context-imagery', 'ashgrove'];

beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'course-test-'));
    mkdirSync(join(cwd, 'public/courses'), { recursive: true });
    put(course, JSON.stringify({ holes: { 1: { bboxWGS84: box } } }));
    put(traced, JSON.stringify({ holes: { 1: { features: { features: [{ properties: { golf: 'green' } }] } } } }));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

it.each([merge, hand, osm, hole, context].map(args => [args[0], args]))(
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

it.each([hole, context].map(args => [args[0], args]))(
    '%s never exposes a partial replacement photo', async (_, args) => {
        await cli(args);
        const photo = 'public' + (json(course).contextImagery ?? json(course).holes[1].imagery).url;
        await expect(cli([...args, '--force'], { STOP_AT: '.jpg', IMAGE: 'replacement' }))
            .rejects.toMatchObject({ code: 71 });
        expect(read(photo)).toBe('photo');
        await expect(cli([...args, '--force'], { STOP_AT: '.json', IMAGE: 'replacement' }))
            .rejects.toMatchObject({ code: 71 });
        expect(read(photo)).toBe('photo');
        await cli([...args, '--force'], { IMAGE: 'replacement' });
        const updated = json(course).contextImagery ?? json(course).holes[1].imagery;
        expect(read('public' + updated.url)).toBe('replacement');
    }, 15000);

it('retains a trace and context added while a hole download was in flight', async () => {
    const pending = cli(hole, { PAUSE_FETCH: '1' });
    try {
        await vi.waitFor(() => expect(existsSync(join(cwd, 'ready'))).toBe(true), { timeout: 5000 });
        await cli(merge);
        await cli(context);
    } finally {
        put('continue', '');
        await pending;
    }
    const result = json(course);
    expect(result.holes[1].imagery).toBeDefined();
    expect(result.contextImagery).toBeDefined();
    expect(result.holes[1].features.features).toHaveLength(1);
}, 15000);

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

it('recovers a missing photo even when the course still references it', async () => {
    await cli(hole);
    const photo = 'public' + json(course).holes[1].imagery.url;
    rmSync(join(cwd, photo));
    await cli(hole);
    expect(read(photo)).toBe('photo');
}, 10000);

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

it.each([hole, context].map(args => [args[0], args]))(
    '%s rejects a photo for coordinates replaced during the fetch', async (_, args) => {
        const pending = cli(args, { PAUSE_FETCH: '1' });
        const stopped = expect(pending).rejects.toThrow();
        try {
            await vi.waitFor(() => expect(existsSync(join(cwd, 'ready'))).toBe(true), { timeout: 5000 });
            const moved = json(course);
            moved.holes[1].bboxWGS84[0] = 152;
            put(course, JSON.stringify(moved));
        } finally {
            put('continue', '');
            await stopped;
        }
        expect(json(course).holes[1].bboxWGS84[0]).toBe(152);
    }, 15000);
