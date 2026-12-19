// @vitest-environment node
import { expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkError, checkHelp, run, workspace } from './cli-fixture.js';

const validate = 'validate-traced-holes';
const merge = 'merge-traced-holes';
it('explains the validator', () => checkHelp(validate, '<file.json>'));
it('explains merge defaults', () => checkHelp(merge, '--allow-new', ['-h']));

it.each([
    [validate, ['trace.json', 'extra'], 'file.json'],
    [merge, ['trace.json', '--into'], '--into'],
    [merge, ['trace.json', '--into', 'out.json', '--kind', 'tee'], '--kind'],
    [merge, ['trace.json', '--into', 'a', '--into', 'b'], '--into'],
    [merge, ['trace.json', '--into', 'out.json', '--kinds', 'green,'], '--kinds'],
])('rejects invalid %s arguments %j', (script, args, hint) => checkError(run(script, args), hint));

it('does not rewrite the target on a bad hole filter', () => {
    const dir = workspace();
    const dest = join(dir, 'out.json');
    writeFileSync(dest, '{ "holes": {} }');
    writeFileSync(join(dir, 'trace.json'), '{"holes":{"1":{}}}');
    checkError(run(merge, ['trace.json', '--into', dest, '--holes', '1,x'], dir), '--holes');
    expect(readFileSync(dest, 'utf8')).toBe('{ "holes": {} }');
});

it.each(['{', 'null', '{}', '{"holes":{}}'])('reports invalid trace data %s', text => {
    const dir = workspace();
    writeFileSync(join(dir, 'trace.json'), text);
    checkError(run(validate, ['trace.json'], dir), 'trace.json', 1);
});

it('names the missing target', () => {
    const dir = workspace();
    writeFileSync(join(dir, 'trace.json'), '{"holes":{"1":{}}}');
    checkError(run(merge, ['trace.json', '--into', 'missing.json'], dir), 'missing.json', 1);
});

it('merges the selected hole with the default kind', () => {
    const dir = workspace();
    const dest = join(dir, 'out.json');
    writeFileSync(dest, '{"holes":{"1":{},"2":{}}}');
    const hole = { features: { features: [{ properties: { golf: 'green' } }, { properties: { golf: 'tee' } }] } };
    writeFileSync(join(dir, 'trace.json'), JSON.stringify({ holes: { 1: hole, 2: hole } }));
    expect(run(merge, ['trace.json', '--into', dest, '--holes', '1'], dir).status).toBe(0);
    const { holes } = JSON.parse(readFileSync(dest));
    expect(holes[1].features.features.map(f => f.properties.golf)).toEqual(['green']);
    expect(holes[2]).toEqual({});
});
