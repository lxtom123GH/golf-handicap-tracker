// Planned by Claude Opus 5.5 (fable). Executed by Codex.
// Usage and input format in docs/RELEASE-EVIDENCE.md.
import { readFileSync } from 'node:fs';

const services = { unit: [], firestore: ['firestore'], storage: ['firestore', 'storage'] };
const oncourseFile = 'tests/oncourse.test.js';
const storageFile = 'tests/rules/storage.test.js';
const id = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(value);
const only = (row, fields) => row && typeof row === 'object' && !Array.isArray(row)
    && Object.keys(row).every(key => fields.includes(key));

function inventoryFor(sha, inventory) {
    if (!/^[a-f0-9]{40}$/.test(sha) || /^0+$/.test(sha)
        || !only(inventory, ['plan', 'sha', 'author', 'files']) || inventory.sha !== sha
        || !id(inventory.author) || !Array.isArray(inventory.files)) return null;

    const groups = { unit: new Map(), firestore: new Map(), storage: new Map() };
    for (const row of inventory.files) {
        if (!only(row, ['file', 'tests']) || !Number.isSafeInteger(row.tests) || row.tests < 1) return null;
        const { file, tests } = row;
        if (typeof file !== 'string' || (file !== oncourseFile
            && !/^tests\/(unit|rules)\/[\w.-]+\.test\.js$/.test(file))) return null;
        const group = file === storageFile ? groups.storage
            : file.startsWith('tests/rules/') ? groups.firestore : groups.unit;
        if (group.has(file)) return null;
        group.set(file, tests);
    }
    if (!groups.unit.has(oncourseFile) || groups.unit.size < 2) return null;
    if (!groups.firestore.size || groups.storage.get(storageFile) !== 8) return null;
    return groups;
}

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
