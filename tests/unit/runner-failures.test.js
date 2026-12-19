// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

let cwd;
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), 'golf-runner-')); });
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function launch(script, args, mock) {
    writeFileSync(join(cwd, 'mock.mjs'), `
        import processes from 'node:child_process';
        import net from 'node:net';
        import { EventEmitter } from 'node:events';
        import { syncBuiltinESMExports } from 'node:module';
        ${mock}
        syncBuiltinESMExports();
    `);
    const result = spawnSync(process.execPath, ['--import', './mock.mjs', script, ...args],
        { cwd, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
    expect(result.error).toBeUndefined();
    return result;
}

it.each([
    ['error', "new Error('ENOENT')", /Playwright.*ENOENT/],
    ['signal', "'SIGTERM'", /Playwright.*SIGTERM/],
    ['status', '7', /Playwright.*7/],
])('explains isolated Playwright %s and removes the temporary config', (key, value, reason) => {
    const result = launch(resolve('scripts/run-e2e-isolated.mjs'), [],
        `processes.spawnSync = () => ({ ${key}: ${value} });`);
    expect(result.status).toBe(key === 'status' ? 7 : 1);
    expect(result.stderr).toMatch(reason);
    expect(readdirSync(cwd)).toEqual(['mock.mjs']);
}, 40_000);

it.each([
    ["'error', new Error('ENOENT')", /runner error: .*ENOENT/],
    ["'exit', null, 'SIGTERM'", /runner error: .*SIGTERM/],
])('cleans up after an emulator subprocess failure (%s)', (event, reason) => {
    const script = join(cwd, 'scripts', 'run-emulator-tests.mjs');
    mkdirSync(join(cwd, 'scripts'));
    copyFileSync(resolve('scripts/run-emulator-tests.mjs'), script);
    writeFileSync(join(cwd, 'firebase.json'), '{}');
    const result = launch(script, ['--only', 'auth', '--', 'test'], `
        net.createServer = () => Object.assign(new EventEmitter(), {
            listen(options, ready) { ready(); }, address() { return { port: 19099 }; }, close(done) { done(); },
        });
        processes.spawn = () => {
            const child = new EventEmitter();
            queueMicrotask(() => child.emit(${event}));
            return child;
        };
    `);
    expect(result.status).toBe(1);
    expect(readdirSync(cwd)).not.toContain('.firebase.emu-run.json');
    expect(result.stderr).toMatch(reason);
    expect(result.stderr).not.toContain('Unhandled');
}, 40_000);
