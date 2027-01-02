// @vitest-environment node
import { expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { scriptFixture } from './script-fixture.js';

function runnerFixture() {
    const fixture = scriptFixture(['firebase.json', 'tests/e2e/helpers/e2e-safety.js', 'src/emulator-project.js']);
    fixture.write('stub.mjs', `
        import child from 'node:child_process';
        import { syncBuiltinESMExports } from 'node:module';
        for (const key of ['spawn', 'spawnSync']) {
            const original = child[key];
            child[key] = (exe, ...args) => {
                if (exe !== process.execPath) throw Error('Expected local Node CLI');
                return original(exe, ...args);
            };
        }
        if (process.platform !== 'win32') child.execSync = () => process.exit(99);
        syncBuiltinESMExports();
    `);
    return fixture;
}

it.each(['run-e2e.mjs', 'run-e2e-isolated.mjs'])('%s finds Playwright and its config from another cwd', script => {
    const { run, path, write } = runnerFixture();
    write('node_modules/@playwright/test/package.json', '{"exports":{"./cli":"./fixture.cjs"}}');
    write('node_modules/@playwright/test/fixture.cjs', `
        const fs = require('node:fs');
        const config = process.env.EMU_CONFIG;
        if (config) fs.readFileSync(config);
        console.log(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), config }));
        process.exitCode = 7;
    `);
    const result = run(script, ['--grep', 'one case']);
    expect(result.status, result.stderr).toBe(7);
    const report = JSON.parse(result.stdout.split('\n').find(line => line.startsWith('{')));
    expect(report.cwd).toBe(path());
    expect(report.args).toEqual(['test', '--grep', 'one case']);
    if (script === 'run-e2e-isolated.mjs') {
        expect(report.config).toContain(path());
        expect(existsSync(report.config)).toBe(false);
    }
});

it('passes the config and command as separate arguments to the installed Firebase CLI', () => {
    const { run, path, write } = runnerFixture();
    write('node_modules/firebase-tools/package.json', '{"bin":{"firebase":"./fixture.cjs"}}');
    write('node_modules/firebase-tools/fixture.cjs', `
        const args = process.argv.slice(2);
        const config = args[args.indexOf('--config') + 1];
        const port = JSON.parse(require('node:fs').readFileSync(config)).emulators.firestore.port;
        console.log(JSON.stringify({ args, config, port, host: process.env.FIRESTORE_EMULATOR_HOST }));
        process.exitCode = 7;
    `);
    write('.firebase.emu-run.json', 'other run');
    const result = run('run-emulator-tests.mjs', [
        '--only', 'firestore', '--project', 'demo-golf-tracker', '--', 'node "one case.js"',
    ]);
    expect(result.status, result.stderr).toBe(7);
    const { args, config, port, host } = JSON.parse(result.stdout.split('\n').find(line => line.startsWith('{')));
    expect(args).toEqual(['emulators:exec', '--config', config, '--project', 'demo-golf-tracker',
        '--only', 'firestore', 'node "one case.js"']);
    expect(host).toBe(`127.0.0.1:${port}`);
    expect(existsSync(config)).toBe(false);
    expect(readFileSync(path('.firebase.emu-run.json'), 'utf8')).toBe('other run');
});

it('reports a held port without requiring a Windows shell', async () => {
    const { run } = runnerFixture();
    const server = createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const result = run('run-emulator-tests.mjs', ['--only', 'auth', '--', 'fixture'], {
            EMU_AUTH_PORT: String(server.address().port),
        });
        expect(result.status, result.stderr).toBe(42);
        expect(result.stderr).toContain('EMU_AUTH_PORT=<free port>');
    } finally {
        server.close();
    }
});

it('uses a shell for the preview workflow npx shim only on Windows', () => {
    const { run, path, write } = runnerFixture();
    write('stub.mjs', `
        import child from 'node:child_process';
        import { syncBuiltinESMExports } from 'node:module';
        child.execFileSync = (exe, args, options) => {
            console.log(JSON.stringify({ exe, shell: options.shell }));
            return '{"result":{"channels":[]}}';
        };
        syncBuiltinESMExports();
    `);
    const result = run('delete-pr-preview.mjs', ['42'], {
        TMPDIR: path(), TEMP: path(), TMP: path(), FIREBASE_SA_JSON: '{}', FIREBASE_PROJECT: 'demo-golf-tracker',
    });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout.split('\n')[0])).toEqual({ exe: 'npx', shell: process.platform === 'win32' });
});
