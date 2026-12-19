// @vitest-environment node
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkError, checkHelp, run, workspace } from './cli-fixture.js';

const runner = 'run-emulator-tests';
const command = ['--only', 'firestore', '--', 'test'];
it('explains the runner and port overrides', () => checkHelp(runner, 'EMU_'));

it.each(['test:auth', 'test:offline', 'test:rules'])('%s accepts npm help after its preset', name => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
    const args = scripts[name].match(/"[^"]*"|\S+/g).slice(2).map(arg => arg.replaceAll('"', ''));
    checkHelp(runner, '--only', [...args, '--help'], { npm_lifecycle_event: name });
});

it.each([
    [[], '--only'],
    [['--config'], '--config'],
    [['--project', ...command], '--project'],
    [['--only', 'firestore,xyz', '--', 'test'], 'xyz'],
    [['--only', 'auth'], 'command'],
    [['--only', 'auth', '--', ' '], 'command'],
    [['--wrong'], '--wrong'],
    [['--only', 'firestore,firestore', '--', 'test'], 'firestore'],
])('reports bad runner arguments %j', (args, hint) => checkError(run(runner, args), hint));

it.each(['0', '65536', 'abc', '1.2'])('reports invalid pinned port %s', port => {
    checkError(run(runner, command, workspace(), { EMU_FIRESTORE_PORT: port }), 'EMU_FIRESTORE_PORT', 1);
});

it('checks every override before allocating any ports', () => {
    checkError(run(runner, ['--only', 'firestore,storage', '--', 'test'], workspace(),
        { EMU_STORAGE_PORT: '0' }), 'EMU_STORAGE_PORT', 1);
});

it('reports duplicate pinned ports', () => {
    checkError(run(runner, ['--only', 'firestore,storage', '--', 'test'], workspace(),
        { EMU_STORAGE_PORT: '12345', EMU_FIRESTORE_PORT: '12345' }), '12345', 1);
});

it.each([null, '{', '[]', '{"emulators":false}'])('checks config %j before port allocation', data => {
    const dir = workspace();
    const config = join(dir, 'fixture.json');
    if (data !== null) writeFileSync(config, data);
    checkError(run(runner, ['--config', config, ...command], dir), 'fixture.json', 1);
});
