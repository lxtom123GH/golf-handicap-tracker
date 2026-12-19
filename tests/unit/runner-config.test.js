// @vitest-environment node
import { it, expect, vi, onTestFinished } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const run = promisify(execFile);
it.each(['run-emulator-tests', 'run-e2e-isolated'])(
    '%s keeps its own config through a concurrent crash and retry', async script => {
        const cwd = mkdtempSync(join(tmpdir(), 'runner-test-'));
        onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
        let entry = resolve('scripts', script + '.mjs');
        const flags = [];
        if (script === 'run-emulator-tests') {
            mkdirSync(join(cwd, 'scripts'));
            const copy = join(cwd, 'scripts', script + '.mjs');
            copyFileSync(entry, copy);
            entry = copy;
            writeFileSync(join(cwd, 'firebase.json'), '{}');
            flags.push('--only', 'firestore', '--project', 'demo-golf-tracker', '--', 'fixture');
        }
        const start = env => run(process.execPath, [
            '--import', new URL('../fixtures/runner-child.mjs', import.meta.url).href, entry, ...flags,
        ], { cwd, timeout: 12000, env: { E2E_PORT_BASE: '30000', EMU_FIRESTORE_PORT: '38080', ...env } });
        const first = start({ PAUSE: '1', E2E_PORT_BASE: '20000', EMU_FIRESTORE_PORT: '28080' });
        try {
            await vi.waitFor(() => expect(existsSync(join(cwd, 'ready'))).toBe(true), { timeout: 4000 });
            await expect(start({ CRASH: '1' })).rejects.toMatchObject({ code: 71 });
            await start({});
            await start({});
        } finally {
            writeFileSync(join(cwd, 'resume'), '');
            await first;
        }
    }, 15000);
