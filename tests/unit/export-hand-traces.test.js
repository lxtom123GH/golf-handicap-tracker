// @vitest-environment node
import { afterEach, beforeEach, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

let cwd;
const exporter = resolve('scripts/export-hand-traces.mjs');
const initial = '{"holes":{"10":{}}}';
beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'trace-export-'));
    mkdirSync(join(cwd, 'public/courses'), { recursive: true });
    for (const suffix of ['.json', '.traced.json']) writeFileSync(join(cwd, 'public/courses/test' + suffix), initial);
    writeFileSync(join(cwd, 'admin.mjs'), `
        const users = process.env.TRACE_TEST_READS.split(',').map((outcome, i) => ({
            id: 'test-' + i,
            collection: () => ({ where: () => ({ get: async () => {
                if (outcome === 'fail') throw new Error('synthetic read failure');
                return { docs: outcome === 'empty' ? [] : [{ id: 'trace-10', data: () => ({
                    features: { meta: { physicalHole: 10 }, features: [] }
                }) }] };
            } }) }),
        }));
        export default { initializeApp() {}, firestore: () => ({ collection: () => ({ listDocuments: async () => users }) }) };
    `);
    writeFileSync(join(cwd, 'loader.mjs'), `
        export function resolve(specifier, context, next) {
            if (specifier.replaceAll('\\\\', '/').endsWith('/firebase-admin/lib/index.js'))
                return { url: new URL('./admin.mjs', import.meta.url).href, shortCircuit: true };
            return next(specifier, context);
        }
    `);
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));
function run(reads, write) {
    return spawnSync(process.execPath, ['--experimental-loader', pathToFileURL(join(cwd, 'loader.mjs')).href,
        exporter, '--course', 'test', '--emulator', ...(write ? ['--write'] : [])], {
        cwd, encoding: 'utf8', env: { ...process.env, TRACE_TEST_READS: reads },
    });
}
it.each(['ok,fail', 'fail'])('fails before writing any selection on %s', reads => {
    const res = run(reads, true);
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/incomplete/i);
    expect(res.stdout).not.toMatch(/no hand traces|wrote /);
    expect(readFileSync(join(cwd, 'public/courses/test.traced.json'), 'utf8')).toBe(initial);
});
it('reports a genuinely empty scan as successful', () => {
    const res = run('empty', false);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('no hand traces');
});
