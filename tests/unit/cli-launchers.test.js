// @vitest-environment node
import { expect, it } from 'vitest';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkError, checkHelp, run, workspace } from './cli-fixture.js';

it.each([
    ['dev-ux-emulators', '--iphone-se'],
    ['run-e2e', 'Playwright'],
    ['run-e2e-isolated', 'E2E_PORT_BASE'],
    ['tests/visual/compare-results', 'OUTPUT.json'],
    ['tests/visual/compare-selfcheck', 'Vitest'],
])('shows %s help before setup', (script, hint) => checkHelp(script, hint, ['--help'], { E2E_PORT_BASE: 'bad' }));

it('explains invalid UX flags', () => checkError(run('dev-ux-emulators', ['--unknown']), '--unknown'));
it('explains the isolated port range', () => {
    checkError(run('run-e2e-isolated', [], undefined, { E2E_PORT_BASE: 'bad' }), '1024', 1);
});
it('names a missing emulator config before launching Playwright', () => {
    checkError(run('run-e2e', [], undefined, { EMU_CONFIG: 'missing-demo.json' }), 'missing-demo.json', 1);
});
it.each(['EMU_AUTH_PORT', 'VITE_PREVIEW_PORT'])('explains invalid %s', name => {
    checkError(run('run-e2e', [], undefined, { [name]: 'abc' }), name, 1);
});
it.each(['run-e2e', 'tests/visual/compare-selfcheck', 'tests/visual/compare-results'])(
    'gives installation instructions for %s in a fresh checkout', script => {
        const dir = workspace();
        for (const name of ['scripts', 'tests/visual']) mkdirSync(join(dir, name), { recursive: true });
        const path = script.includes('/') ? script : 'scripts/' + script;
        for (const file of [path + '.mjs', 'scripts/cli.mjs', 'tests/visual/capture-contract.mjs']) {
            copyFileSync(file, join(dir, file));
        }
        const args = script.endsWith('results') ? ['a', 'b', 'out.json'] : [];
        checkError(run(join(dir, path).replaceAll('\\', '/'), args, dir), 'npm ci', 1);
    });

it('reports missing screenshot inputs', () => {
    checkError(run('tests/visual/compare-results', ['missing', 'after', 'out.json']), 'missing', 1);
});
it('requires all three comparison arguments', () => {
    checkError(run('tests/visual/compare-results', []), 'OUTPUT.json');
});
it('reports extra self-check arguments', () => {
    checkError(run('tests/visual/compare-selfcheck', ['extra']), 'Usage:');
});
it('functions start forwards flags directly to the same CLI as shell', () => {
    const { scripts } = JSON.parse(readFileSync('functions/package.json', 'utf8'));
    expect(scripts.start).toBe(scripts.shell);
});
