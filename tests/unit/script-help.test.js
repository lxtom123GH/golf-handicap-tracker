// @vitest-environment node
import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Fail at the first side effect even if a wrapper would otherwise exit 0.
const guard = 'data:text/javascript,' + encodeURIComponent(`
    import child from 'node:child_process';
    import fs from 'node:fs';
    import net from 'node:net';
    import { syncBuiltinESMExports } from 'node:module';
    const stop = () => process.exit(99);
    child.spawn = child.spawnSync = child.execFileSync = stop;
    fs.writeFileSync = fs.promises.writeFile = fs.promises.mkdir = stop;
    globalThis.fetch = net.Server.prototype.listen = stop;
    syncBuiltinESMExports();
`);

function checkHelp(script, args = []) {
    const result = spawnSync(process.execPath, ['--import', guard, resolve(script), ...args, '--help'], {
        encoding: 'utf8', timeout: 5000, env: { E2E_PORT_BASE: 'invalid' },
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(`Usage: node ${script}`);
    expect(result.stderr).toBe('');
}

const scripts = readdirSync('scripts').filter(name => name.endsWith('.mjs'));
it.each(scripts)('%s explains usage before doing work', name => {
    checkHelp(`scripts/${name}`);
});

// npm appends user flags after the preset options and quoted test command.
const commands = JSON.parse(readFileSync('package.json', 'utf8')).scripts;
it.each(['test:rules', 'test:offline', 'test:auth', 'ux:harness'])('%s accepts npm run ... -- --help', name => {
    const [, script, ...args] = commands[name].match(/"[^"]*"|\S+/g);
    checkHelp(script, args.map(arg => arg.replace(/^"|"$/g, '')));
});
