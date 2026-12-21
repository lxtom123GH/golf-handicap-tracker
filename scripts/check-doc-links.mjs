// Offline check for the single-line link and command forms used in this repository.
// Check file targets only. Fragments and external URLs are outside this check.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const docs = ['README.md', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md',
    ...readdirSync(join(root, 'docs'), { recursive: true })
        .filter(name => name.endsWith('.md')).map(name => join('docs', name))];
let links = 0, scriptsUsed = 0, paths = 0;

function existsFrom(base, target) {
    const path = resolve(root, base, target);
    return (path === root || path.startsWith(root + sep)) && existsSync(path);
}

for (const file of docs) {
    const lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/);
    let fenced = false;
    lines.forEach((line, i) => {
        const fail = target => {
            console.error(`${file}:${i + 1}: ${target}`);
            process.exitCode = 1;
        };
        // Inline links/images, reference definitions and @file imports.
        if (/^\s*```/.test(line)) fenced = !fenced;
        const prose = fenced ? '' : line.replace(/`[^`]*`/g, '');
        const targets = /(?:\]\(\s*|^\s*\[[^\]]+\]:\s*|^@)(?:<([^>]+)>|([^\s)]+))/g;
        for (const [, quoted, bare] of prose.matchAll(targets)) {
            const url = quoted ?? bare;
            if (/^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(url)) continue;
            links++;
            try {
                const path = decodeURIComponent(url.split(/[?#]/)[0]);
                if (!existsFrom(dirname(file), path)) fail(url);
            } catch {
                fail(url);
            }
        }
        for (const [, name] of line.matchAll(/\bnpm run ([\w:-]+)/g)) {
            scriptsUsed++;
            if (!Object.hasOwn(scripts, name)) fail(`npm run ${name}`);
        }
        // Source and test paths in prose and shell examples start at the repo root.
        const files = /(?:^|[\s`(=])((?:scripts|src|public|tests)\/[\w./-]+|playwright(?:\.\w+)?\.config\.js)/g;
        for (const [, path] of line.matchAll(files)) {
            paths++;
            if (!existsFrom('.', path.replace(/\.$/, ''))) fail(path);
        }
    });
}
console.log(`Checked ${docs.length} documents, ${links} local links/imports, ${scriptsUsed} npm script references and ${paths} repo paths.`);
