// @vitest-environment node
import { expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { scripts } = require('../../package.json');

it.each(Object.entries(scripts))('npm run %s has local targets', (_, command) => {
    expect(command).toMatch(/^(node scripts\/\S+\.mjs|vite|vitest)\b/);
    for (const [target] of command.matchAll(/(?:scripts\/|tests\/|playwright\.)[\w./-]+/g)) {
        expect(existsSync(target), target).toBe(true);
    }
    for (const [tool] of command.matchAll(/\b(?:vite|vitest)\b/g)) {
        const manifest = require.resolve(`${tool}/package.json`);
        expect(existsSync(resolve(dirname(manifest), require(manifest).bin[tool])), tool).toBe(true);
    }
});

it('resolves the browser and emulator runners and their checked-in inputs', () => {
    expect(existsSync(require.resolve('@playwright/test/cli'))).toBe(true);
    const manifest = require.resolve('firebase-tools/package.json');
    expect(existsSync(resolve(dirname(manifest), require(manifest).bin.firebase))).toBe(true);
    for (const file of ['firebase.json', 'firebase.ci.json', 'firestore.rules', 'firestore.indexes.json',
        'playwright.config.js', 'tests/e2e/ux-harness.spec.js']) {
        expect(existsSync(file), file).toBe(true);
    }
});

it('keeps script, spec and documentation references current', () => {
    for (const name of readdirSync('scripts').filter(file => file.endsWith('.mjs'))) {
        const source = readFileSync(`scripts/${name}`, 'utf8');
        for (const [file] of source.matchAll(/(?:scripts|tests|docs)\/[\w./-]+\.(?:m?js|md)\b/g)) {
            expect(existsSync(file), `${name} references ${file}`).toBe(true);
        }
    }
});
