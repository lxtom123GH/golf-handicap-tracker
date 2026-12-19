// @vitest-environment node
// Planned by Claude Opus 5.5 (fable). Executed by Codex.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, expect, it } from 'vitest';

const cwd = mkdtempSync(join(tmpdir(), 'inventory-'));
afterAll(() => rmSync(cwd, { recursive: true, force: true }));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const file = name => join(cwd, name);
const write = (name, data) => writeFileSync(file(name), JSON.stringify(data));
const script = (name, ...args) => spawnSync(process.execPath, [resolve('scripts', name + '.mjs'), ...args],
    { cwd, encoding: 'utf8' });
const fixture = name => readFileSync('tests/fixtures/release-evidence/' + name + '.json', 'utf8');
const expected = JSON.parse(fixture('inventory'));
const outside = { file: 'tests/browser/example.spec.js', suite: 'excluded' };
const rows = expected.files.map((row, i) => ({
    ...row, suite: ['unit', 'unit', 'firestore', 'firestore', 'storage'][i],
})).concat(outside);

function add(path) {
    mkdirSync(dirname(file(path)), { recursive: true });
    writeFileSync(file(path), '// Synthetic test placeholder\n');
    git('add', '--', path);
}

// Construct inert fixture objects without relying on a configured Git identity in CI.
function candidate(message) {
    const person = 'Fixture <fixture@example.invalid> 1700000000 +0000';
    const input = `tree ${git('write-tree')}\nauthor ${person}\ncommitter ${person}\n\n${message}\n`;
    return execFileSync('git', ['hash-object', '-w', '-t', 'commit', '--stdin'],
        { cwd, input, encoding: 'utf8' }).trim();
}

git('init', '-q', '--object-format=sha1');
for (const row of rows) add(row.file);
const tree = git('write-tree');
const sha = candidate('Synthetic candidate');
const other = candidate('Different candidate');
const noFirestore = rows.filter(row => row.suite !== 'firestore');
git('rm', '--cached', '--', ...rows.filter(row => row.suite === 'firestore').map(row => row.file));
const incomplete = candidate('No Firestore suite');
const renamed = 'tests/unit/renamed.test.js';
renameSync(file(rows[0].file), file(renamed));
git('add', '-A');
const moved = candidate('Rename');
add('tests/unit/nested/new.spec.ts');
const added = candidate('Add test');

function propose(files = rows, candidate = sha, pin = candidate) {
    write('classes.json', { sha: pin, author: expected.author, files });
    return script('propose-release-inventory', candidate, 'classes.json');
}

it('uses the pinned tree despite a changed index and produces stable, sorted expected counts', () => {
    const result = propose();
    expect(result.status).toBe(0);
    expect(propose([...rows].reverse()).stdout).toBe(result.stdout);
    const files = [...expected.files].sort((a, b) => a.file < b.file ? -1 : 1);
    expect(JSON.parse(result.stdout)).toEqual({
        plan: expected.plan, status: 'PROPOSED', inventory: { sha, author: expected.author, files },
    });
});

it('requires the renamed path and rejects a new unclassified test', () => {
    const updated = rows.with(0, { ...rows[0], file: renamed });
    expect(propose(updated, moved).status).toBe(0);
    expect(propose(rows, moved)).toMatchObject({
        status: 1, stdout: '', stderr: expect.stringContaining(renamed),
    });
    expect(propose(updated, added)).toMatchObject({
        status: 1, stdout: '', stderr: expect.stringContaining('nested/new.spec.ts'),
    });
});

it.each([
    ['duplicate', [...rows, rows[0]]],
    ['omitted suite in classifications', noFirestore],
    ['omitted suite in both tree and classifications', noFirestore, incomplete, incomplete],
    ['wrong suite', rows.with(2, { ...rows[2], suite: 'unit' })],
    ['excluded unit', rows.with(0, { file: rows[0].file, suite: 'excluded' })],
    ['unclassified outside file', rows.slice(0, -1)],
    ['stale path', [...rows, { ...rows[0], file: renamed }]],
    ['submitted results', rows.with(0, { ...rows[0], passed: 3 })],
    ['missing expected count', rows.with(0, { ...rows[0], tests: undefined })],
    ['different commit with identical tree', rows, other],
    ['tree instead of commit', rows, tree, tree],
    ['short SHA', rows, sha.slice(0, 8), sha.slice(0, 8)],
])('refuses %s without printing a partial proposal', (_, files, candidate = sha, pin = sha) => {
    expect(propose(files, candidate, pin)).toMatchObject({
        status: 1, stdout: '', stderr: expect.stringMatching(/^HOLD /),
    });
});

it('holds until the inventory is selected separately and complete evidence is supplied', () => {
    const proposal = JSON.parse(propose().stdout);
    const evidence = JSON.parse(fixture('evidence').replaceAll(expected.sha, sha));
    function check(inventory, summary) {
        write('inventory.json', inventory);
        write('summary.json', summary);
        const result = script('check-release-evidence', sha, 'inventory.json', 'summary.json');
        return [result.status, result.stdout.trim()];
    }
    expect(check(proposal, evidence)).toEqual([1, 'HOLD inventory']);
    expect(check(proposal.inventory, {})).toEqual([1, 'HOLD evidence']);
    expect(check(proposal.inventory, { ...evidence, review: undefined })).toEqual([1, 'HOLD review']);
    expect(check(proposal.inventory, evidence)).toEqual([0, 'READY']);
});
