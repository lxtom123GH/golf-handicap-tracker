// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runTransaction, getDoc as getDocFromServer } from 'firebase/firestore/lite';
import { commitGroup } from '../../src/group-save.js';

vi.mock('../../src/firebase-config.js', () => ({
    db: { app: { options: { projectId: 'demo-golf-tracker' } } },
    auth: { currentUser: { uid: 'alex' } }
}));
vi.mock('firebase/firestore/lite', () => ({
    getFirestore: () => ({}), connectFirestoreEmulator: vi.fn(),
    doc: (_, ...parts) => parts.join('/'), runTransaction: vi.fn(),
    getDoc: vi.fn(), serverTimestamp: () => 'now'
}));
const request = {
    game: 'round_42', scorer: 'alex', attempt: 'first',
    rows: ['alex', 'sam'].map(uid => ({
        name: uid, round: { uid }, competition: { uid, compId: 'cup' }, proposal: uid !== 'alex'
    }))
};
const missing = { exists: () => false, data: () => undefined };
const denied = { code: 'permission-denied' };
const tx = { get: vi.fn(), set: vi.fn() };
beforeEach(() => {
    vi.resetAllMocks();
    runTransaction.mockImplementation((_, fn) => fn(tx));
    getDocFromServer.mockResolvedValue(missing);
    tx.get.mockResolvedValueOnce(missing);
});

describe('competition read', () => {
    it.each(['deleted', 'removed'])('keeps both results when %s', async reason => {
        if (reason === 'deleted') tx.get.mockResolvedValueOnce(missing);
        else tx.get.mockRejectedValueOnce(denied);
        const result = await commitGroup(request);
        expect(result.state).toBe('saved');
        expect(result.data.included.map(p => p.entry)).toEqual([null, null]);
        expect(tx.set.mock.calls.map(([path]) => path)).toEqual([
            'whs_rounds/round_42_alex', 'pending_rounds/round_42_alex_sam', 'users/alex/prefs/save_round_42'
        ]);
    });
    it('does not omit the cup on signal loss', async () => {
        tx.get.mockRejectedValueOnce({ code: 'unavailable' });
        expect(await commitGroup(request)).toEqual({ state: 'pending' });
        expect(tx.set).not.toHaveBeenCalled();
        expect(getDocFromServer).toHaveBeenCalledWith('users/alex/prefs/save_round_42');
    });
});

it('identifies an earlier receipt after an uncertain reply without rewriting results', async () => {
    tx.get.mockRejectedValueOnce(denied);
    runTransaction.mockRejectedValueOnce(denied);
    getDocFromServer.mockResolvedValueOnce({ exists: () => true, data: () => ({ attempt: 'other' }) });
    expect(await commitGroup(request)).toMatchObject({ state: 'saved', earlier: true });
    expect(tx.set).not.toHaveBeenCalled();
});

it('commits only the missing draft and never rewrites the original receipt or signs twice', async () => {
    const main = { included: [{ uid: 'alex' }] };
    const docs = new Map([['users/alex/prefs/save_round_42', main]]);
    tx.get.mockReset().mockImplementation(async key => ({ exists: () => docs.has(key), data: () => docs.get(key) }));
    tx.set.mockImplementation((key, data) => docs.set(key, data));
    const finished = { ...request, rows: request.rows.slice(1), snapshot: { draftUid: 'sam' } };
    expect(await commitGroup(finished)).toMatchObject({ state: 'saved', earlier: false });
    expect(await commitGroup(finished)).toMatchObject({ state: 'saved', earlier: true });
    expect(tx.set.mock.calls.map(([path]) => path)).toEqual([
        'pending_rounds/round_42_alex_sam', 'users/alex/prefs/save_round_42_draft_sam'
    ]);
    expect(docs.get('users/alex/prefs/save_round_42')).toBe(main);
});
