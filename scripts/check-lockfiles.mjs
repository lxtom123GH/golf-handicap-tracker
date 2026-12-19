import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// npm ci checks the resolved tree. Also compare the declared ranges exactly,
// including changes that would still allow the same installed version.
export function checkLockfile(manifest, lock, dir) {
    const file = `${dir}/package-lock.json`;
    const root = lock.packages?.[''];
    assert(root, `${file}: missing root package`);
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
        const declared = manifest[field] ?? {};
        assert.deepEqual(root[field] ?? {}, declared, `${file}: ${field} differ from package.json`);
        if (field === 'peerDependencies') continue;
        for (const name of Object.keys(declared)) {
            assert(lock.packages[`node_modules/${name}`], `${file}: missing node_modules/${name}`);
        }
    }

    // Both projects use registry packages with a single SHA-512 digest.
    for (const [path, pkg] of Object.entries(lock.packages)) {
        if (path === '') continue;
        const { integrity } = pkg;
        const digest = typeof integrity === 'string' && integrity.startsWith('sha512-')
            ? Buffer.from(integrity.slice(7), 'base64') : null;
        assert(digest?.length === 64 && integrity === `sha512-${digest.toString('base64')}`,
            `${file}: ${path} needs a SHA-512 integrity value`);
    }
}

if (import.meta.main) {
    for (const dir of ['.', 'functions']) {
        const read = file => JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
        const lock = read('package-lock.json');
        checkLockfile(read('package.json'), lock, dir);
        console.log(`${dir}/package-lock.json: checked ${Object.keys(lock.packages).length - 1} packages`);
    }
}
