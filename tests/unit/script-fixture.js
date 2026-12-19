import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { onTestFinished } from 'vitest';

// Exercise real Node resolution from a different working directory, including
// paths with spaces. Only fixture files and stub packages live in this tree.
export function scriptFixture(files) {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'script test ')));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    const root = join(cwd, 'checkout');
    const path = (...parts) => join(root, ...parts);
    for (const file of ['package.json', 'scripts', ...files]) {
        cpSync(file, path(file), { recursive: true });
    }
    function write(file, contents) {
        mkdirSync(dirname(path(file)), { recursive: true });
        writeFileSync(path(file), contents);
    }
    function run(script, args, env = {}) {
        return spawnSync(process.execPath, ['--import', './checkout/stub.mjs', path('scripts', script), ...args], {
            cwd, env, encoding: 'utf8', timeout: 5000,
        });
    }
    return { path, write, run };
}
