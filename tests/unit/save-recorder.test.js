// @vitest-environment node
import '../helpers/enable-save-repair.js';
import { it, vi, expect } from 'vitest';
import { trackWrite } from '../../src/diagnostics/recorder.js';
import { commitGroup } from '../../src/group-save.js';

vi.mock('../../src/diagnostics/recorder.js', () => ({
    trackWrite: vi.fn((_kind, request) => request)
}));
vi.mock('../../src/firebase-config.js', () => ({
    db: { app: { options: { projectId: 'demo-golf-tracker' } } },
    auth: { currentUser: { uid: 'scorer' } }
}));
const commit = vi.hoisted(() => Promise.resolve({ state: 'saved' }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), runTransaction: () => commit }));
vi.mock('firebase/firestore/lite', () => ({
    doc: vi.fn(), runTransaction: () => commit, getFirestore: vi.fn(), connectFirestoreEmulator: vi.fn()
}));

it('records the actual transaction promise, before receipt recovery can change the reported outcome', async () => {
    await commitGroup({ game: 'game', scorer: 'scorer', rows: [{ round: { uid: 'scorer' } }] });
    expect(trackWrite).toHaveBeenCalledWith('round', commit);
});
