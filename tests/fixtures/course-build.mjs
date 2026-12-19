// Loaded only in the synthetic CLI subprocess. No requests leave this process.
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';

const { STOP_AT, PAUSE_FETCH, EMPTY_OSM, IMAGE = 'photo' } = process.env;
if (process.env.NEXT_DAY) {
    const now = Date.now() + 86400000;
    globalThis.Date = class extends Date { constructor() { super(now); } };
}
const write = fs.writeFileSync;
function interrupt(path, data) {
    if (STOP_AT && String(path).includes(STOP_AT)) {
        write(path, data.slice(0, Math.floor(data.length / 2)));
        process.exit(71);
    }
}
fs.writeFileSync = (path, data, options) => {
    interrupt(path, data);
    return write(path, data, options);
};
const writeAsync = fs.promises.writeFile;
fs.promises.writeFile = async (path, data, options) => {
    interrupt(path, data);
    return writeAsync(path, data, options);
};
syncBuiltinESMExports();

// Skip the rate-limit delay between synthetic downloads.
const delay = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms) => delay(fn, ms === 1200 ? 0 : ms);
globalThis.fetch = async url => {
    if (PAUSE_FETCH && !fs.existsSync('ready')) {
        write('ready', '');
        while (!fs.existsSync('continue')) await new Promise(resolve => setTimeout(resolve, 10));
    }
    const elements = EMPTY_OSM ? [] : [{
        id: 7, type: 'way', tags: { golf: 'hole', ref: '1' },
        geometry: [{ lat: -27, lon: 153 }, { lat: -27.003, lon: 153.001 }],
    }];
    const meta = { href: 'fixture', width: 400, height: 300, extent: { xmin: 1, ymin: 2, xmax: 3, ymax: 4 } };
    return {
        ok: true, json: async () => url.includes('overpass') ? { elements } : meta,
        arrayBuffer: async () => Buffer.from(IMAGE),
    };
};

// Stand in for the optional functions installation on every platform.
registerHooks({
    resolve(specifier, context, next) {
        if (!specifier.replaceAll('\\', '/').endsWith('firebase-admin/lib/index.js')) return next(specifier, context);
        const fake = `
            const data = JSON.parse(process.env.TRACE);
            const query = { where: () => query, get: () => Promise.resolve({ docs: [{ data: () => data }] }) };
            const users = { listDocuments: async () => [{ collection: () => query }] };
            export default { initializeApp() {}, firestore: () => ({ collection: () => users }) };
        `;
        return { url: 'data:text/javascript,' + encodeURIComponent(fake), shortCircuit: true };
    },
});
