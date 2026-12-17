// Fails if a built bundle could reach the live Firebase project (demo) or
// contains demo code (production). Usage: node scripts/check-demo-bundle.mjs [demo|prod]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const mode = process.argv[2] || 'demo';
const walk = d => readdirSync(d).flatMap(n => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
});

const FORBIDDEN_DEMO = [
    'firestore.googleapis.com', 'identitytoolkit.googleapis.com', 'securetoken.googleapis.com',
    'firebaseinstallations.googleapis.com', 'cloudfunctions.net', 'AIzaSy', 'firebaseapp.com'
];
// The app's own storage-URL validator (never a network call) mentions these two
// strings; strip exactly those, then scan for the rest.
const ALLOWED_SNIPPETS = [
    /"https:\/\/firebasestorage\.googleapis\.com"/g,
    /\/v0\/b\/golf-handicap-tracker-b677c\.firebasestorage\.app\/o\//g
];
const FORBIDDEN_AFTER_STRIP = ['firebasestorage.googleapis.com', 'golf-handicap-tracker-b677c'];

const dir = mode === 'prod' ? 'dist' : 'demo-site/public';
const bad = [];
for (const file of walk(dir).filter(f => /\.(js|html|json|css)$/.test(f))) {
    let text = readFileSync(file, 'utf8');
    if (mode === 'prod') { if (text.includes('golfDemo:db')) bad.push(`${file}: contains demo code`); continue; }
    for (const re of ALLOWED_SNIPPETS) text = text.replace(re, '');
    for (const needle of [...FORBIDDEN_DEMO, ...FORBIDDEN_AFTER_STRIP]) {
        if (text.includes(needle)) bad.push(`${file}: contains ${needle}`);
    }
}
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log(`check-demo-bundle (${mode}): clean`);
