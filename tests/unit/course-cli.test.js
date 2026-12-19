// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let cwd;
const write = (name, text) => writeFileSync(join(cwd, name), text);
const read = name => readFileSync(join(cwd, name), 'utf8');
function run(script, args, setup = '') {
    write('setup.mjs', setup);
    const result = spawnSync(process.execPath, ['--import', './setup.mjs', resolve('scripts', script), ...args],
        { cwd, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
    expect(result.error).toBeUndefined();
    return result;
}

const feature = golf => ({ properties: { golf }, geometry: {
    type: 'Polygon', coordinates: [[[1, 2], [2, 3], [3, 2], [1, 2]]],
} });
const course = (...features) => JSON.stringify({ holes: { 1: { features: { features } } } }, null, 2);
const original = course(feature('bunker'));
const merge = (args = [], setup) => run('merge-traced-holes.mjs', ['trace.json', '--into', 'course.json', ...args], setup);

beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'course-cli-'));
    write('course.json', original);
    write('trace.json', course(feature('green')));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

it('keeps an existing kind when only another selected kind has replacements', () => {
    const result = merge(['--kinds', 'green,bunker']);
    expect(result.status, result.stderr).toBe(0);
    const saved = JSON.parse(read('course.json')).holes[1];
    expect(saved.features.features.map(f => f.properties.golf)).toEqual(['bunker', 'green']);
    expect(saved.featuresSource.traced.kinds).toEqual(['green']);
}, 40_000);

it('does not rewrite a skipped merge', () => {
    const result = merge(['--holes', '2']);
    expect(result.status, result.stderr).toBe(0);
    expect(read('course.json')).toBe(original);
    expect(result.stdout).not.toContain('wrote');
}, 40_000);

it.each([
    ['--holes'], ['--kinds'], ['--holes', 'one'], ['--holes', '--allow-new'],
])('rejects incomplete or invalid selections (%#) without touching the course', (...args) => {
    const result = merge(args);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/usage:/i);
    expect(read('course.json')).toBe(original);
}, 40_000);

it.each([
    [undefined, /ENOENT/], ['', /empty/i], ['{"holes":', /JSON/i], ['{}', /holes/i],
    ['{"holes":{}}', /holes/i], ['{"holes":{"1":null}}', /hole 1/i],
    ['{"holes":{"1":{"fairwayLine":[null]}}}', /hole 1/i],
    [course({ properties: { golf: 'green' }, geometry: { type: 'Polygon', coordinates: [Array(201).fill([1, 2])] } }), /200/],
    [course({ properties: { golf: 'green' }, geometry: { type: 'Polygon', coordinates: [[]] } }), /hole 1/i],
])('names the bad input and leaves the target intact (%#)', (text, reason) => {
    if (text === undefined) rmSync(join(cwd, 'trace.json'));
    else write('trace.json', text);
    for (const result of [run('validate-traced-holes.mjs', ['trace.json']), merge()]) {
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain('trace.json');
        expect(result.stderr).toMatch(reason);
        expect(result.stderr).not.toMatch(/\n\s+at /);
    }
    expect(read('course.json')).toBe(original);
}, 70_000);

it('identifies a malformed destination before changing it', () => {
    const bad = '{"holes":[]}';
    write('course.json', bad);
    const result = merge(['--allow-new']);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/course.json.*holes/);
    expect(read('course.json')).toBe(bad);
}, 40_000);

it.each(['write', 'rename'])('keeps the old course after a failed %s and cleans up', failure => {
    const result = merge([], `
        import fs from 'node:fs';
        import { syncBuiltinESMExports } from 'node:module';
        const write = fs.writeFileSync;
        if ('${failure}' === 'write') {
            fs.writeFileSync = (file, text, opts) => {
                write(file, text.slice(0, 5), opts);
                throw new Error('ENOSPC');
            };
        } else {
            fs.renameSync = () => { throw new Error('EACCES'); };
        }
        syncBuiltinESMExports();
    `);
    expect(read('course.json')).toBe(original);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('course.json');
    expect(result.stderr).toContain(failure === 'write' ? 'ENOSPC' : 'EACCES');
    expect(readdirSync(cwd).sort()).toEqual(['course.json', 'setup.mjs', 'trace.json']);
}, 40_000);

it.each([
    ['empty', { elements: [] }, /no .*holes/i],
    ['interrupted', { remark: 'runtime error: timeout', elements: [] }, /timeout/i],
    ['offline', null, /offline/i],
])('leaves the existing course alone on an %s map response', (_, body, reason) => {
    mkdirSync(join(cwd, 'public/courses'), { recursive: true });
    const path = 'public/courses/ashgrove.json';
    write(path, original);
    const result = run('fetch-osm-holes.mjs', ['ashgrove'], `
        globalThis.setTimeout = fn => fn();
        globalThis.fetch = async () => {
            const body = ${JSON.stringify(body)};
            if (!body) throw new Error('offline');
            return { ok: true, json: async () => body };
        };
    `);
    expect(read(path)).toBe(original);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(reason);
    expect(result.stderr).toContain('ashgrove');
    expect(result.stderr).not.toMatch(/\n\s+at /);
}, 40_000);

it('writes a usable map after a transient network failure', () => {
    const result = run('fetch-osm-holes.mjs', ['ashgrove'], `
        globalThis.setTimeout = fn => fn();
        let attempts = 0;
        globalThis.fetch = async () => {
            if (!attempts++) throw new Error('temporary');
            return { ok: true, json: async () => ({ elements: [
                { type: 'way', id: 1, tags: { golf: 'hole', ref: '1' },
                  geometry: [{ lat: -27, lon: 153 }, { lat: -27.001, lon: 153 }] },
            ] }) };
        };
    `);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(read('public/courses/ashgrove.json')).holes[1].number).toBe(1);
}, 40_000);
