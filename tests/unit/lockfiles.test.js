// @vitest-environment node
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkLockfile } from '../../scripts/check-lockfiles.mjs';

it.each(['.', 'functions'])('checks the committed npm files in %s', dir => {
    const read = file => JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
    checkLockfile(read('package.json'), read('package-lock.json'), dir);
});

function fixture() {
    const manifest = { dependencies: { app: '^1.0.0' }, devDependencies: { tool: '2.0.0' } };
    const integrity = 'sha512-' + Buffer.alloc(64).toString('base64');
    const packages = {
        '': structuredClone(manifest),
        'node_modules/app': { version: '1.0.1', integrity },
        'node_modules/tool': { version: '2.0.0', integrity },
        'node_modules/tool/node_modules/app': { version: '0.9.0', integrity },
    };
    return { manifest, lock: { lockfileVersion: 3, packages } };
}

it('rejects a changed dependency range even when the locked version still fits', () => {
    const { manifest, lock } = fixture();
    manifest.dependencies.app = '^1.0.1';
    expect(() => checkLockfile(manifest, lock, '.')).toThrow(/dependencies/);
});

it('rejects a removed development dependency left in the lockfile', () => {
    const { manifest, lock } = fixture();
    delete manifest.devDependencies;
    expect(() => checkLockfile(manifest, lock, '.')).toThrow(/devDependencies/);
});

it('rejects a missing direct package entry', () => {
    const { manifest, lock } = fixture();
    delete lock.packages['node_modules/app'];
    expect(() => checkLockfile(manifest, lock, '.')).toThrow(/node_modules\/app/);
});

it.each([undefined, '', 'sha512-YWJj'])('rejects nested integrity %j', integrity => {
    const { manifest, lock } = fixture();
    lock.packages['node_modules/tool/node_modules/app'].integrity = integrity;
    expect(() => checkLockfile(manifest, lock, 'functions')).toThrow(
        /functions\/package-lock.json.*node_modules\/tool\/node_modules\/app.*integrity/
    );
});
