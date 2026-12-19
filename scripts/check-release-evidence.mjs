// Planned by Claude Opus 5.5 (fable). Executed by Codex.
// Usage and input format in docs/RELEASE-EVIDENCE.md.
import { readFileSync } from 'node:fs';
import { id, only, inventoryFor } from './release-inventory.mjs';

const services = { unit: [], firestore: ['firestore'], storage: ['firestore', 'storage'] };

function complete(run, expected) {
    if (!only(run, ['suite', 'services', 'sha', 'artifact', 'exit', 'success', 'total', 'passed',
        'failed', 'skipped', 'todo', 'files'])) return false;
    const required = services[run.suite];
    if (!Array.isArray(run.services) || required.length !== run.services.length
        || !required.every(name => run.services.includes(name))) return false;
    if (run.exit !== 0 || run.success !== true || run.failed !== 0 || run.skipped !== 0
        || run.todo !== 0 || !Array.isArray(run.files)) return false;

    const remaining = new Map(expected);
    let total = 0;
    for (const row of run.files) {
        if (!only(row, ['file', 'passed']) || !remaining.has(row.file)
            || remaining.get(row.file) !== row.passed) return false;
        remaining.delete(row.file);
        total += row.passed;
    }
    return remaining.size === 0 && Number.isSafeInteger(total) && total === run.total && total === run.passed;
}

function missing(sha, inventory, evidence) {
    const expected = inventoryFor(sha, inventory);
    if (!expected) return ['inventory'];
    if (!only(evidence, ['plan', 'runs', 'browser', 'reconnect', 'review'])
        || !Array.isArray(evidence.runs)
        || evidence.runs.some(run => !Object.keys(services).includes(run?.suite))) {
        return ['evidence'];
    }

    const artifacts = new Set();
    function current(row) {
        if (row?.sha !== sha || !id(row.artifact) || artifacts.has(row.artifact)) return false;
        artifacts.add(row.artifact);
        return true;
    }

    const gaps = [];
    for (const [suite, files] of Object.entries(expected)) {
        const matches = evidence.runs.filter(run => run.suite === suite);
        if (matches.length !== 1 || !current(matches[0]) || !complete(matches[0], files)) gaps.push(suite);
    }
    const fields = ['sha', 'artifact', 'status'];
    for (const name of ['browser', 'reconnect']) {
        const check = evidence[name];
        if (!current(check) || !only(check, fields) || check.status !== 'passed') gaps.push(name);
    }
    const review = evidence.review;
    if (!current(review) || !only(review, [...fields, 'reviewer', 'independent'])
        || review.status !== 'approved' || review.independent !== true || !id(review.reviewer)
        || review.reviewer.toLowerCase() === inventory.author.toLowerCase()) gaps.push('review');
    return gaps;
}

function main(args) {
    if (args.length !== 3) return ['input'];
    const [sha, inventory, evidence] = args;
    const read = path => JSON.parse(readFileSync(path, 'utf8'));
    try {
        return missing(sha, read(inventory), read(evidence));
    } catch {
        return ['input'];
    }
}

const gaps = main(process.argv.slice(2));
console.log(gaps.length ? 'HOLD ' + gaps.join(' ') : 'READY');
process.exitCode = gaps.length ? 1 : 0;
