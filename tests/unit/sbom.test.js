// @vitest-environment node
import { execSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('generates a CycloneDX JSON file with the locked Firebase SDK', () => {
    // Run in a fresh directory so a previous report cannot satisfy the test.
    const cwd = mkdtempSync('sbom-test-');
    try {
        for (const file of ['package.json', 'package-lock.json']) {
            copyFileSync(file, join(cwd, file));
        }
        execSync('npm run sbom', { cwd, stdio: 'pipe', timeout: 25_000 });

        const bom = JSON.parse(readFileSync(join(cwd, 'sbom.cdx.json'), 'utf8'));
        const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
        expect(bom.bomFormat).toBe('CycloneDX');
        expect(bom.components).toContainEqual(expect.objectContaining({
            name: 'firebase',
            version: lock.packages['node_modules/firebase'].version,
        }));
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
}, 30_000);
