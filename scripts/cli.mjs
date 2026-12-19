import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

export function fail(message, code = 1) {
    console.error(message);
    process.exit(code);
}

export function showHelp(usage, args = process.argv.slice(2)) {
    for (const arg of args) {
        if (arg === '--') break;
        if (arg === '--help' || arg === '-h') {
            console.log(usage);
            process.exit(0);
        }
    }
}

export function parseCli(usage, { strings = [], flags = [], min = 0, max = min, args = process.argv.slice(2) } = {}) {
    showHelp(usage, args);
    const invalid = message => fail(`${message}\n${usage}`, 2);
    const options = {};
    for (const name of strings) options[name] = { type: 'string' };
    for (const name of flags) options[name] = { type: 'boolean' };
    let parsed;
    try {
        parsed = parseArgs({ args, options, allowPositionals: true, tokens: true });
    } catch (error) {
        invalid(error.message);
    }
    const seen = new Set();
    for (const token of parsed.tokens) {
        if (token.kind !== 'option') continue;
        if (seen.has(token.name)) invalid(`Repeated option --${token.name}`);
        if (token.value?.trim() === '') invalid(`Missing value for --${token.name}`);
        seen.add(token.name);
    }
    const { values, positionals } = parsed;
    if (positionals.length < min || positionals.length > max || positionals.some(arg => !arg.trim())) {
        invalid('Missing or unexpected argument');
    }
    return { values, positionals, invalid };
}

export function resolveDependency(name) {
    try { return createRequire(import.meta.url).resolve(name); }
    catch (error) {
        if (error.code === 'MODULE_NOT_FOUND') fail(`Missing ${name}. Run npm ci from the repository root.`);
        throw error;
    }
}

export function readJson(file) {
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
        fail(`Cannot read JSON from ${file}: ${error.message}`);
    }
}

export function readEmulatorConfig(file) {
    const config = readJson(file);
    const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
    if (!isObject(config) || ('emulators' in config && !isObject(config.emulators))) {
        fail(`Invalid config ${file}: expected a JSON object with an optional emulators object`);
    }
    return config;
}

export function portOverride(name, min = 1, max = 65535) {
    const raw = process.env[name];
    if (!raw) return undefined;
    const port = Number(raw);
    if (!/^\d+$/.test(raw) || port < min || port > max) fail(`${name} must be an integer from ${min} to ${max}`);
    return port;
}

export function checkSlug(slug, invalid) {
    if (!/^[a-z0-9][a-z0-9_-]*$/i.test(slug)) invalid('Expected a course slug (letters, digits, hyphens or underscores)');
}

export function readCourse(file, { allowEmpty = false } = {}) {
    const course = readJson(file);
    const holes = course?.holes;
    if (!holes || typeof holes !== 'object' || Array.isArray(holes)
        || (!allowEmpty && !Object.keys(holes).length)
        || Object.values(holes).some(h => !h || typeof h !== 'object' || Array.isArray(h))) {
        fail(`Invalid course file ${file}: expected a holes object${allowEmpty ? '' : ' with at least one hole'}`);
    }
    return course;
}
