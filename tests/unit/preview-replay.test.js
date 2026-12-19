// @vitest-environment node
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const run = promisify(execFile);
let cwd;
beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'preview-test-'));
    mkdirSync(join(cwd, 'channels'));
    for (const id of ['pr2-one', 'pr2-two', 'pr20-other']) writeFileSync(join(cwd, 'channels', id), '');
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const cleanup = env => run(process.execPath, [
    '--import', new URL('../fixtures/preview-cli.mjs', import.meta.url).href,
    resolve('scripts/delete-pr-preview.mjs'), '2',
], {
    cwd, timeout: 12000,
    env: { PATH: '', TMPDIR: cwd, TEMP: cwd, TMP: cwd, FIREBASE_PROJECT: 'demo-test', FIREBASE_SA_JSON: '{}', ...env },
});

it('finishes after a partial cleanup and a competing deletion from the same list', async () => {
    const first = cleanup({ PAUSE: '1' });
    try {
        await vi.waitFor(() => expect(existsSync(join(cwd, 'ready'))).toBe(true), { timeout: 4000 });
        await expect(cleanup({ INTERRUPT: '1' })).rejects.toMatchObject({ code: 71 });
        await cleanup();
        await cleanup();
    } finally {
        writeFileSync(join(cwd, 'resume'), '');
        await first;
    }
    expect(readdirSync(join(cwd, 'channels'))).toEqual(['pr20-other']);
}, 15000);

it('still fails when the channel remains after a failed deletion', async () => {
    await expect(cleanup({ FAIL: '1' })).rejects.toThrow(/delete unavailable/);
    expect(readdirSync(join(cwd, 'channels'))).toHaveLength(3);
});

it('requires a complete list before reporting success', async () => {
    await expect(cleanup({ INCOMPLETE: '1' })).rejects.toThrow(/channel list/i);
});
