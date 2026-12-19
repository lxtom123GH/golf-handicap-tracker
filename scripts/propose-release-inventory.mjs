// Planned by Claude Opus 5.5 (fable). Executed by Codex.
// See docs/RELEASE-EVIDENCE.md for the separate manual inventory review.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { only, inventoryFor } from './release-inventory.mjs';

const plan = 'Planned by Claude Opus 5.5 (fable). Executed by Codex.';
const git = (...args) => execFileSync('git', ['--no-lazy-fetch', '--no-replace-objects', ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function treeTests(sha) {
    if (git('cat-file', '-t', sha).trim() !== 'commit') throw Error('expected a commit');
    const paths = [];
    for (const entry of git('ls-tree', '--full-tree', '-rz', sha).split('\0')) {
        const file = entry.slice(entry.indexOf('\t') + 1);
        if (!/\.(test|spec)\.[cm]?[jt]sx?$/i.test(file)) continue;
        if (!/^100(644|755) blob /.test(entry)) throw Error('expected a regular file ' + file);
        paths.push(file);
    }
    return paths.sort();
}

function propose(sha, input) {
    if (!only(input, ['plan', 'sha', 'author', 'files']) || input.sha !== sha
        || !Array.isArray(input.files)) throw Error('expected classifications for this commit');
    const rows = new Map();
    for (const row of input.files) {
        if (!only(row, ['file', 'suite', 'tests']) || typeof row.file !== 'string'
            || typeof row.suite !== 'string') throw Error('invalid classification');
        if (rows.has(row.file)) throw Error('duplicate classification ' + row.file);
        rows.set(row.file, row);
    }

    const files = [];
    for (const file of treeTests(sha)) {
        const row = rows.get(file);
        if (!row) throw Error('unclassified test ' + file);
        if (row.suite === 'excluded') {
            if (/^tests\/(unit\/|rules\/|oncourse\.test\.js$)/.test(file) || 'tests' in row)
                throw Error('invalid exclusion ' + file);
        } else {
            files.push({ file, tests: row.tests });
        }
        rows.delete(file);
    }
    if (rows.size) throw Error('absent test ' + rows.keys().next().value);

    const inventory = { sha, author: input.author, files };
    const groups = inventoryFor(sha, inventory);
    if (!groups) throw Error('check suite coverage, paths, author and expected counts');
    for (const { file, suite } of input.files) {
        if (suite !== 'excluded' && !(Object.hasOwn(groups, suite) && groups[suite].has(file)))
            throw Error('wrong suite ' + file);
    }
    return { plan, status: 'PROPOSED', inventory };
}

try {
    const [sha, path, ...extra] = process.argv.slice(2);
    if (extra.length || !path || !/^[a-f0-9]{40}$/.test(sha)) throw Error('expected full SHA and classifications path');
    const proposal = propose(sha, JSON.parse(readFileSync(path, 'utf8')));
    console.log(JSON.stringify(proposal, null, 2));
} catch (error) {
    console.error('HOLD ' + (error.code || error instanceof SyntaxError ? 'input or local Git object' : error.message));
    process.exitCode = 1;
}
