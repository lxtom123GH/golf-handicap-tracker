// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let cwd;
const write = (name, text) => writeFileSync(join(cwd, name), text);
const read = name => readFileSync(join(cwd, name), 'utf8');
function run(script, args, setup = '') {
    write('setup.mjs', setup);
    const result = spawnSync(process.execPath, ['--import', './setup.mjs', resolve('scripts', script), ...args],
        { cwd, encoding: 'utf8', windowsHide: true, timeout: 5000 });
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
});

it('does not rewrite a skipped merge', () => {
    const result = merge(['--holes', '2']);
    expect(result.status, result.stderr).toBe(0);
    expect(read('course.json')).toBe(original);
    expect(result.stdout).not.toContain('wrote');
});

it.each([
    ['--holes'], ['--kinds'], ['--holes', 'one'], ['--holes', '--allow-new'],
])('rejects incomplete or invalid selections (%#) without touching the course', (...args) => {
    const result = merge(args);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/usage:/i);
    expect(read('course.json')).toBe(original);
});
