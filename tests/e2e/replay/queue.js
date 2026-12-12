import { expect } from '@playwright/test';
import { PROJECT_ID, decodeValue } from '../helpers/emulator.js';
import { savedCard } from './rounds.js';

// Firestore's persistent SDK queue is distinct from the app's localStorage
// snapshot. Read only. Fail closed if an SDK upgrade moves the mutation store.
async function pending(page) {
    const batches = await page.evaluate(async project => {
        const request = req => new Promise((resolve, reject) => {
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        const databases = await indexedDB.databases();
        const matches = databases.filter(d => d.name.startsWith('firestore/') && d.name.endsWith(`/${project}/main`));
        if (matches.length !== 1) throw new Error(`Expected one Firestore cache for ${project}`);
        const db = await request(indexedDB.open(matches[0].name));
        try {
            return await request(db.transaction('mutations', 'readonly').objectStore('mutations').getAll());
        } finally { db.close(); }
    }, PROJECT_ID);
    return batches.flatMap(({ userId, mutations }) => mutations.map(({ update, delete: removed }) => {
        const path = (update?.name || removed).split('/documents/')[1];
        const data = update && decodeValue({ mapValue: update });
        // New Actual documents omit the flag. Preserve an explicit true.
        return { userId, path, data: path.startsWith('shots/') && data ? { planned: false, ...data } : data };
    })).filter(m => /^(whs_rounds|shots)\//.test(m.path));
}

export function checkQueue(page, { input, live, group, shot } = {}) {
    const userId = group?.[0].uid;
    const id = live?.activeRoundId;
    let want = [];
    if (input?.action === 'save') {
        want = group.map(p => ({
            userId, path: `whs_rounds/${id}_${p.uid}`, data: { uid: p.uid, ...savedCard(p) },
        }));
    } else if (input?.action === 'shot') {
        const { id: shotId, ...data } = shot;
        want = [{ userId, path: `shots/${shotId}`, data }];
    }
    return expect.poll(() => pending(page), { message: 'Firestore queue', timeout: 20_000 }).toMatchObject(want);
}
