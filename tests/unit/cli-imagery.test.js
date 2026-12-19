// @vitest-environment node
import { expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkError, checkHelp, run, workspace } from './cli-fixture.js';

const context = 'fetch-course-context-imagery';
const imagery = 'fetch-hole-imagery';
const osm = 'fetch-osm-holes';

it.each([[context, '--pad'], [imagery, '--force'], [osm, 'virginia']])(
    'explains %s', (script, hint) => checkHelp(script, hint));

it.each([
    [context, ['bad slug'], 'slug'],
    [imagery, ['bad slug'], 'slug'],
    [context, ['demo', '--px', '1.5'], '--px'],
    [context, ['demo', '--pad', 'NaN'], '--pad'],
    [context, ['demo', '--px'], '--px'],
    [imagery, ['demo', '--froce'], '--froce'],
    [imagery, ['demo', '0'], 'hole'],
    [osm, ['ashgrove', 'unknown'], 'unknown'],
])('checks all %s arguments before I/O %j', (script, args, hint) => checkError(run(script, args), hint));

it.each([context, imagery])('names the missing course for %s', script => {
    checkError(run(script, ['missing']), 'missing.json', 1);
});

function fixture() {
    const dir = workspace();
    mkdirSync(join(dir, 'public/courses'), { recursive: true });
    const path = join(dir, 'public/courses/demo.json');
    const data = JSON.stringify({ holes: { 1: { imagery: {} }, 2: {} } }, null, 2);
    writeFileSync(path, data);
    return { dir, path, data };
}

it('counts missing holes and bounds as batch failures without rewriting a no-op', () => {
    const { dir, path, data } = fixture();
    const result = run(imagery, ['demo', '2', '3'], dir);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('FAILED holes: 2, 3');
    expect(readFileSync(path, 'utf8')).toBe(data);
});

it('already downloaded imagery is a successful no-op', () => {
    const { dir, path, data } = fixture();
    const result = run(imagery, ['demo', '1'], dir);
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('course file updated');
    expect(readFileSync(path, 'utf8')).toBe(data);
});
