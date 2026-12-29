import { webcrypto } from 'node:crypto';
import { beforeEach, vi } from 'vitest';

// Capture actual transaction paths and payloads. Per-write gates allow a
// test to hold the entire commit pending or reject it on a particular row.
export const staged = vi.fn();
const missing = { exists: () => false, data: () => undefined };
export const readCompetition = vi.fn();
vi.mock('firebase/firestore/lite', () => ({
    getFirestore: () => ({}), connectFirestoreEmulator: vi.fn(),
    serverTimestamp: () => 'SERVER_TS',
    doc: (_db, ...parts) => parts.join('/'),
    getDoc: vi.fn(async () => missing),
    runTransaction: vi.fn(async (_, callback) => {
        const writes = [];
        const result = await callback({
            get: async path => path.startsWith('competitions/')
                ? { data: () => readCompetition(path) } : missing,
            set: (path, row) => writes.push([path, row])
        });
        await Promise.all(writes.map(([path, row]) => staged(path, row)));
        return result;
    })
}));

export const writes = collection => staged.mock.calls.filter(([path]) => path.startsWith(collection + '/'));
export const savedRound = uid => writes('whs_rounds').find(([, r]) => r.uid === uid)?.[1];
export const drafts = () => Object.keys(localStorage).filter(k => k.startsWith('golf_draft_'))
    .map(k => JSON.parse(localStorage.getItem(k)).liveRoundGroups[0]);
export const nineScores = gross => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [i + 1, gross]));

beforeEach(() => {
    staged.mockReset();
    readCompetition.mockReset().mockReturnValue({ ownerId: 'u1', invitedUIDs: [] });
    if (!crypto.subtle) vi.stubGlobal('crypto', webcrypto);
});

export function mountSaveControls() {
    const controls = ['oc-save-feedback', 'oc-finish-modal', 'oc-exit-bar', 'oc-sub-nav', 'tab-oncourse',
        'locker-room-msg', 'locker-room-note', 'locker-milestones', 'btn-post-home', 'btn-post-retry',
        'btn-post-audio', 'btn-post-analyze'];
    for (const id of controls) {
        if (document.getElementById(id)) continue;
        const el = document.createElement(id.startsWith('btn-') ? 'button' : 'div');
        el.id = id;
        document.body.append(el);
    }
    document.body.insertAdjacentHTML('beforeend', '<div class="tabs-container"></div>');
}
