// Every name src/ imports from a firebase/* package must exist in the matching
// demo fake, or the demo build would break (or silently lose a feature).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import * as fsFake from '../../src/demo/fake-firestore.js';
import * as authFake from '../../src/demo/fake-auth.js';
import * as fnFake from '../../src/demo/fake-functions.js';
import * as stFake from '../../src/demo/fake-storage.js';
import * as appFake from '../../src/demo/fake-app.js';
import * as acFake from '../../src/demo/fake-app-check.js';

const FAKES = {
    'firebase/firestore': fsFake, 'firebase/auth': authFake, 'firebase/functions': fnFake,
    'firebase/storage': stFake, 'firebase/app': appFake, 'firebase/app-check': acFake
};
const walk = d => readdirSync(d).flatMap(n => {
    const p = join(d, n);
    if (p.replace(/\\/g, '/').endsWith('src/demo')) return [];
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
});
const used = {};
const add = (mod, list) => {
    used[mod] ??= new Set();
    for (const n of list.split(',')) { const x = n.trim().split(/\s+as\s+|\s*:\s*/)[0].trim(); if (x) used[mod].add(x); }
};
for (const f of walk('src')) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](firebase\/[a-z-]+)['"]/g)) add(m[2], m[1]);
    for (const m of s.matchAll(/\{([^{}]*)\}\s*=\s*await\s+import\(\s*['"](firebase\/[a-z-]+)['"]\s*\)/g)) add(m[2], m[1]);
}

describe('demo fakes cover every Firebase name the app imports', () => {
    it('found imports to check', () => expect(Object.keys(used).length).toBeGreaterThan(3));
    for (const [mod, names] of Object.entries(used)) {
        it(`${mod}`, () => {
            expect(FAKES[mod], `no fake for ${mod}`).toBeDefined();
            const missing = [...names].filter(n => !(n in FAKES[mod]));
            expect(missing).toEqual([]);
        });
    }
});
