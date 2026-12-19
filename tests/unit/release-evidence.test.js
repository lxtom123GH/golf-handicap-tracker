// @vitest-environment node
// Planned by Claude Opus 5.5 (fable). Executed by Codex.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';

const dir = mkdtempSync(join(tmpdir(), 'release-evidence-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fixture = name => JSON.parse(readFileSync(`tests/fixtures/release-evidence/${name}.json`, 'utf8'));
const stale = 'b'.repeat(40);

function check(change = () => {}) {
    const inventory = fixture('inventory');
    const evidence = fixture('evidence');
    const input = { sha: inventory.sha, inventory, evidence };
    change(input);
    const paths = ['inventory', 'evidence'].map(key => {
        const path = join(dir, key + '.json');
        writeFileSync(path, JSON.stringify(input[key]));
        return path;
    });
    const result = spawnSync(process.execPath, ['scripts/check-release-evidence.mjs', input.sha, ...paths],
        { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    return [result.status, result.stdout.trim()];
}

it('accepts a complete synthetic candidate', () => {
    expect(check()).toEqual([0, 'READY']);
});

it('reports every outstanding requirement for a Firestore-only rules run', () => {
    expect(check(({ evidence }) => {
        evidence.runs.pop();
        delete evidence.browser;
        delete evidence.reconnect;
        delete evidence.review;
    })).toEqual([1, 'HOLD storage browser reconnect review']);
});

it.each([
    ['a stale bundle', input => { input.sha = stale; }],
    ['a stale inventory', ({ inventory }) => { inventory.sha = stale; }],
    ['a stale suite', ({ evidence }) => { evidence.runs[0].sha = stale; }],
    ['a short SHA', input => { input.sha = 'aaaaaaa'; }],
    ['a non-passing browser check', ({ evidence }) => { evidence.browser.status = 'partial'; }],
    ['a non-passing reconnect check', ({ evidence }) => { evidence.reconnect.status = 'skipped'; }],
    ['Firestore alone for Storage', ({ evidence }) => { evidence.runs[2].services = ['firestore']; }],
    ['an extra aggregate', ({ evidence }) => { evidence.total = 24; }],
    ['a missing suite', ({ evidence }) => { evidence.runs.shift(); }],
    ['an invalid extra suite', ({ evidence }) => { evidence.runs.push({ suite: ['unit'] }); }],
    ['a unit inventory missing oncourse', ({ inventory, evidence }) => {
        inventory.files.splice(1, 1);
        const unit = evidence.runs[0];
        unit.files.pop();
        unit.passed = unit.total = 3;
    }],
    ['a repeated summary', ({ evidence }) => { evidence.runs.push(evidence.runs[0]); }],
    ['a duplicate inventory row', ({ inventory }) => { inventory.files.push(inventory.files[0]); }],
    ['an omitted file with matching totals', ({ evidence }) => {
        const run = evidence.runs[1];
        run.files.pop();
        run.total = run.passed = 7;
    }],
    ['a duplicate file hiding an omission', ({ evidence }) => {
        const run = evidence.runs[1];
        run.files[1] = run.files[0];
        run.total = run.passed = 14;
    }],
    ['redistributed passes', ({ evidence }) => {
        const files = evidence.runs[0].files;
        files[0].passed--;
        files[1].passed++;
    }],
    ['a rules subtotal including Storage', ({ evidence }) => {
        evidence.runs[1].total = evidence.runs[1].passed = 19;
    }],
    ['Storage counted twice', ({ evidence }) => {
        const [, firestore, storage] = evidence.runs;
        firestore.files.push(storage.files[0]);
        firestore.total = firestore.passed = 19;
    }],
    ['a reduced Storage inventory', ({ inventory, evidence }) => {
        const run = evidence.runs[2];
        inventory.files.at(-1).tests = run.total = run.passed = run.files[0].passed = 7;
    }],
    ['a missing class of tests', ({ inventory, evidence }) => {
        inventory.files.pop();
        evidence.runs.pop();
    }],
    ['reused evidence', ({ evidence }) => { evidence.reconnect.artifact = evidence.browser.artifact; }],
    ['a blank receipt', ({ evidence }) => { evidence.browser.artifact = ' '; }],
    ['a declined review', ({ evidence }) => { evidence.review.status = 'declined'; }],
    ['a self-review', ({ inventory, evidence }) => { evidence.review.reviewer = inventory.author.toUpperCase(); }],
    ['unconfirmed independence', ({ evidence }) => { delete evidence.review.independent; }],
    ['malformed input', input => { input.inventory = null; }],
])('holds for %s', (_, change) => {
    expect(check(change)).toEqual([1, expect.stringMatching(/^HOLD /)]);
});

it.each(['browser', 'reconnect', 'review'])('requires separate current %s evidence', key => {
    expect(check(({ evidence }) => { delete evidence[key]; })).toEqual([1, 'HOLD ' + key]);
    expect(check(({ evidence }) => { evidence[key].sha = stale; })).toEqual([1, 'HOLD ' + key]);
});

it.each([
    ['failed', 1], ['skipped', 1], ['todo', 1], ['exit', 1], ['success', false],
    ['passed', 4], ['total', '5'], ['failed', undefined],
])('rejects incomplete run metadata for %s = %s', (field, value) => {
    expect(check(({ evidence }) => { evidence.runs[0][field] = value; })).toEqual([1, 'HOLD unit']);
});
