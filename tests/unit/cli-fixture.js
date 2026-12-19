import { afterEach, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dirs = [];
export function workspace() {
    const dir = mkdtempSync(join(tmpdir(), 'golf-cli-'));
    dirs.push(dir);
    return dir;
}
afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));

// These probes must stop before starting another command or fetching data.
const guard = `
    import child from 'node:child_process';
    import net from 'node:net';
    import { syncBuiltinESMExports } from 'node:module';
    const stop = () => process.exit(99);
    globalThis.fetch = net.createServer = net.Socket.prototype.connect = child.spawn = child.spawnSync = child.execFileSync = stop;
    syncBuiltinESMExports();
`;

export function run(script, args, cwd = workspace(), env = {}) {
    const path = script.includes('/') ? script : 'scripts/' + script;
    const result = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(guard),
        resolve(path + '.mjs'), ...args], {
        cwd, encoding: 'utf8', timeout: 5000, windowsHide: true,
        env: { SystemRoot: process.env.SystemRoot, TEMP: cwd, TMP: cwd, ...env },
    });
    expect(result.error).toBeUndefined();
    return result;
}

export function checkHelp(script, hint, args = ['--help'], env) {
    const result = run(script, args, workspace(), env);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Usage: node ' + (script.includes('/') ? '' : 'scripts/') + script + '.mjs');
    expect(result.stdout).toContain(hint);
}

export function checkError(result, hint, code = 2) {
    expect(result.status, result.stderr).toBe(code);
    expect(result.stderr).toContain(hint);
    if (code === 2) expect(result.stderr).toContain('Usage:');
    expect(result.stderr).not.toMatch(/\n\s+at /);
}
