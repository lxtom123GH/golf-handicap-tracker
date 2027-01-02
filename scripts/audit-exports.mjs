// Run from the repository root. Reports candidates for review, never edits source.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseAst } from 'vite';

const files = execFileSync('git', ['ls-files', '-z', '*.js', '*.mjs'], { encoding: 'utf8' })
    .split('\0').filter(Boolean);
const sources = new Set(files.filter(file => file.startsWith('src/')));
const exportsFound = [];
const imports = new Map();
const unresolved = [];

function visit(node, callback) {
    if (!node?.type) return;
    callback(node);
    for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(child => visit(child, callback));
        else if (value?.type) visit(value, callback);
    }
}

for (const file of files) {
    const code = readFileSync(file, 'utf8');
    const ast = parseAst(code);
    const location = node => file + ':' + code.slice(0, node.start).split('\n').length;

    function record(source, names, node) {
        if (typeof source?.value !== 'string') {
            unresolved.push(location(node));
            return;
        }
        const path = source.value;
        if (!path.startsWith('.') && !path.startsWith('/')) return;
        const target = path.startsWith('/') ? path.slice(1) : join(dirname(file), path);
        const module = sources.has(target) ? target : target + '.js';
        if (!sources.has(module)) return;
        if (!imports.has(module)) imports.set(module, []);
        imports.get(module).push({ names, code });
    }

    function addExport(name, node) {
        if (!name) throw Error('Check export at ' + location(node));
        exportsFound.push({ file, name, at: location(node) });
    }

    visit(ast, node => {
        if (node.type === 'ExportNamedDeclaration') {
            if (sources.has(file)) {
                const decl = node.declaration;
                if (!decl) node.specifiers.forEach(s => addExport(s.exported.name, node));
                else if (decl.type === 'VariableDeclaration') {
                    decl.declarations.forEach(d => addExport(d.id.name, node));
                } else addExport(decl.id.name, node);
            }
            if (node.source) record(node.source, node.specifiers.map(s => s.local.name), node);
        }
        if (node.type === 'ExportDefaultDeclaration' && sources.has(file)) {
            addExport('default', node);
        }
        if (node.type === 'ExportAllDeclaration') throw Error('Check re-export at ' + location(node));
        if (node.type === 'ImportDeclaration') {
            const namespace = node.specifiers.some(s => s.type === 'ImportNamespaceSpecifier');
            record(node.source, namespace ? null : node.specifiers.map(s => s.imported?.name ?? 'default'), node);
        }
        if (node.type === 'ImportExpression') record(node.source, null, node);
        if (node.type === 'CallExpression' && node.callee.property?.name === 'importActual') {
            record(node.arguments[0], null, node);
        }
    });
}

let candidates = 0;
for (const { file, name, at } of exportsFound) {
    const readers = imports.get(file) ?? [];
    // For dynamic and namespace imports, consider any mention a possible use.
    if (readers.some(r => r.names ? r.names.includes(name) : r.code.includes(name))) continue;
    candidates++;
    console.log(at, name);
}
console.error(`${files.length} files, ${sources.size} src modules, ${exportsFound.length} exports, ${candidates} candidates`);
for (const at of unresolved) console.error('Review nonliteral import at', at);
