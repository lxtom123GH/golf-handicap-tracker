// @vitest-environment node
import { expect, it } from 'vitest';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkError, checkHelp, run, workspace } from './cli-fixture.js';

const preview = 'delete-pr-preview';
const traces = 'export-hand-traces';
it('explains preview cleanup', () => checkHelp(preview, '<prNumber>'));
it('explains the emulator dry run', () => checkHelp(traces, '--emulator'));

it.each([
    [preview, [], 'prNumber'],
    [preview, ['0'], 'prNumber'],
    [preview, ['42', 'extra'], 'prNumber'],
    [traces, ['--course', 'bad slug', '--emulator'], 'slug'],
    [traces, ['--course', '--write'], '--course'],
    [traces, ['--course', 'demo', '--key'], '--key'],
    [traces, ['--course', 'demo', '--dry-run', '--write'], '--dry-run'],
    [traces, ['--course', 'demo', '--emulator', '--key', 'file.json'], '--key'],
    [traces, ['--course', 'demo', '--writ'], '--writ'],
])('checks %s arguments before setup %j', (script, args, hint) => checkError(run(script, args), hint));

it('reports missing preview configuration concisely', () => {
    checkError(run(preview, ['42']), 'FIREBASE_SA_JSON', 1);
});
it('advises how to do a dry run', () => {
    checkError(run(traces, ['--course', 'demo']), '--emulator');
});
it('checks the local course before loading external tools', () => {
    checkError(run(traces, ['--course', 'demo', '--emulator']), 'demo.json', 1);
});

function course() {
    const dir = workspace();
    mkdirSync(join(dir, 'public/courses'), { recursive: true });
    writeFileSync(join(dir, 'public/courses/demo.json'), '{"holes":{"1":{}}}');
    return dir;
}

it('explains how to install the missing functions dependency', () => {
    checkError(run(traces, ['--course', 'demo', '--emulator'], course()), 'npm ci --prefix functions', 1);
});

function withSdk() {
    const dir = course();
    const sdk = join(dir, 'functions/node_modules/firebase-admin');
    mkdirSync(sdk, { recursive: true });
    writeFileSync(join(sdk, 'index.js'), `
        exports.initializeApp = () => {};
        const doc = { data: () => ({ features: { meta: { physicalHole: 1 }, features: [] } }) };
        const user = { collection: () => ({ where: () => ({ get: async () => {
            if (process.env.FAIL_QUERY) throw new Error('Fixture unavailable');
            return { docs: [doc] };
        } }) }) };
        exports.firestore = () => ({ collection: () => ({ listDocuments: async () => [user] }) });
    `);
    return dir;
}

it('reports failed reads instead of a successful empty export', () => {
    checkError(run(traces, ['--course', 'demo', '--emulator'], withSdk(), { FAIL_QUERY: '1' }), 'Fixture unavailable', 1);
});

it('includes file arguments in the suggested next commands', () => {
    const result = run(traces, ['--course', 'demo', '--emulator', '--write'], withSdk());
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/validate-traced-holes\.mjs .*demo\.traced\.json/);
    expect(result.stdout).toMatch(/merge-traced-holes\.mjs .*demo\.traced\.json.* --into .*demo\.json/);
});

it('runs the default dry run against a local SDK fixture without writing', () => {
    const dir = withSdk();
    const result = run(traces, ['--course', 'demo', '--emulator'], dir);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('1 hole(s) would merge');
    expect(existsSync(join(dir, 'public/courses/demo.traced.json'))).toBe(false);
});
