// @vitest-environment node
import '../helpers/enable-save-repair.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runTransaction, getDoc as getDocFromServer } from 'firebase/firestore/lite';
import { commitGroup, deliverCards } from '../../src/group-save.js';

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

it('rechecks the receipt before retrying a transaction lock conflict once', async () => {
    const conflict = { code: 'aborted' };
    runTransaction.mockRejectedValueOnce(conflict);
    tx.get.mockResolvedValueOnce(missing);
    expect(await commitGroup(request)).toMatchObject({ state: 'saved', earlier: false });
    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(getDocFromServer).toHaveBeenCalledExactlyOnceWith('users/alex/prefs/save_round_42');
    expect(getDocFromServer.mock.invocationCallOrder[0]).toBeLessThan(runTransaction.mock.invocationCallOrder[1]);
    expect(tx.set).toHaveBeenCalledTimes(3);
});

it('keeps a repeated conflict pending without an endless loop', async () => {
    runTransaction.mockRejectedValue({ code: 'aborted' });
    expect(await commitGroup(request)).toEqual({ state: 'pending' });
    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(getDocFromServer).toHaveBeenCalledTimes(2);
    expect(tx.set).not.toHaveBeenCalled();
});

describe('readable competition entries', () => {
    it.each([
        ['owner', 'alex', [], false, [true, true]],
        ['admin', 'organiser', [], true, [true, true]],
        ['public outsider', 'organiser', ['sam'], false, [true, false]],
        ['invited with owner', 'sam', ['alex'], false, [true, true]],
        ['invited with outsider', 'organiser', ['alex'], false, [true, false]],
        ['invited together', 'organiser', ['alex', 'sam'], false, [true, true]]
    ])('%s writes exactly the permitted rows', async (_, ownerId, invitedUIDs, isAdmin, expected) => {
        const docs = { 'competitions/cup': { ownerId, invitedUIDs }, 'users/alex': { isAdmin } };
        tx.get.mockImplementation(async path => ({ data: () => docs[path] }));
        const result = await commitGroup(request);
        expect(result.state).toBe('saved');
        expect(result.data.included.map(p => Boolean(p.entry))).toEqual(expected);
        expect(tx.set.mock.calls.filter(([path]) => path.startsWith('comp_rounds/')).map(([, row]) => row.uid))
            .toEqual(['alex', 'sam'].filter((_, i) => expected[i]));
    });

    it('leaves the group pending if the admin read is lost', async () => {
        tx.get.mockResolvedValueOnce({ data: () => ({ ownerId: 'org', invitedUIDs: [] }) })
            .mockRejectedValueOnce({ code: 'unavailable' });
        expect(await commitGroup(request)).toEqual({ state: 'pending' });
        expect(tx.set).not.toHaveBeenCalled();
    });
});

describe('identifying blocked direct writes after a refusal', () => {
    it.each(['guest', 'admin'])('names the player when the %s permission is gone', async mode => {
        const guest = mode === 'guest';
        const round = { adjustedGross: 45, uid: guest ? 'guest_sam' : 'sam' };
        if (guest) round.guestOwnerUid = request.scorer;
        const rows = [{ round: { uid: 'alex', adjustedGross: 44 }, name: 'Alex' }, { round, name: 'Sam' }];
        runTransaction.mockRejectedValueOnce(denied);
        getDocFromServer.mockImplementation(async path => {
            if (path === 'guests/guest_sam') throw denied;
            if (path === 'users/alex') return { data: () => ({ isAdmin: false }) };
            return missing;
        });
        expect(await commitGroup({ ...request, rows })).toMatchObject({ state: 'refused', blocked: ['Sam'] });
        expect(tx.set).not.toHaveBeenCalled();
    });
});

it('does not blame a partner after a lost permission check', async () => {
    const rows = [{ name: 'Sam', round: { uid: 'sam', adjustedGross: 40 } }];
    runTransaction.mockRejectedValueOnce(denied);
    getDocFromServer.mockResolvedValueOnce(missing).mockRejectedValueOnce({ code: 'unavailable' });
    expect(await commitGroup({ ...request, rows })).toMatchObject({ state: 'refused', blocked: [], blockedIds: [] });
});

it('keeps a lost individual reply pending even after another player was refused', async () => {
    runTransaction.mockRejectedValueOnce(denied).mockRejectedValueOnce(denied)
        .mockRejectedValueOnce({ code: 'unavailable' });
    const refused = vi.fn();
    expect(await deliverCards(request, refused)).toEqual({ state: 'pending' });
    expect(refused).toHaveBeenCalledExactlyOnceWith(0);
    expect(runTransaction).toHaveBeenCalledTimes(3);
    expect(getDocFromServer).toHaveBeenCalledTimes(3);
});

it.each([0, 1])('catches a difference on split receipt %i without writing either card again', async index => {
    const docs = new Map();
    const read = async path => ({ exists: () => docs.has(path), data: () => docs.get(path) });
    tx.get.mockReset().mockImplementation(read);
    getDocFromServer.mockImplementation(read);
    tx.set.mockImplementation((path, row) => docs.set(path, row));
    for (const row of request.rows) await commitGroup({ ...request, rows: [row] });
    tx.set.mockClear();
    const rows = request.rows.map((row, i) => i === index
        ? { ...row, round: { ...row.round, totalGross: 45 } } : row);
    const result = await deliverCards({ ...request, rows }, vi.fn());
    expect(result).toMatchObject({ state: 'saved', different: true });
    expect(result.data.included.filter(p => p.mismatch === 'different').map(p => p.uid))
        .toEqual([rows[index].round.uid]);
    expect(tx.set).not.toHaveBeenCalled();
});

it.each([
    ['stats', { gir: 1, fwy: 2, putts: 14 }],
    ['bbbAwards', { 3: { bingo: 'alex' } }],
    ['dailyHandicap', 9],
    ['date', new Date(2026, 5, 1)],
    ['courseName', 'East'],
    ['par', 36]
])('detects a changed %s even with identical holes and competition counts', async (key, value) => {
    const docs = new Map([['competitions/cup', { ownerId: 'alex' }]]);
    const read = async path => ({ exists: () => docs.has(path), data: () => docs.get(path) });
    tx.get.mockReset().mockImplementation(read);
    getDocFromServer.mockImplementation(read);
    tx.set.mockImplementation((path, row) => docs.set(path, row));
    await commitGroup(request);
    tx.set.mockClear();
    const rows = request.rows.map((row, i) => i ? row : { ...row, round: { ...row.round, [key]: value } });
    const result = await deliverCards({ ...request, rows, attempt: 'later' }, vi.fn());
    expect(result.different).toBe(true);
    expect(result.data.included.map(p => p.mismatch)).toEqual(['different', undefined]);
    expect(tx.set).not.toHaveBeenCalled();
});

it('never calls an unreadable card saved when the other copy differs', async () => {
    const docs = new Map([['competitions/cup', { ownerId: 'alex' }]]);
    const read = async path => ({ exists: () => docs.has(path), data: () => docs.get(path) });
    tx.get.mockReset().mockImplementation(read);
    tx.set.mockImplementation((path, row) => docs.set(path, row));
    await commitGroup(request);
    tx.set.mockClear();
    getDocFromServer.mockImplementation(path => path.startsWith('pending_rounds/') ? Promise.reject(denied) : read(path));
    const rows = request.rows.map((row, i) => i ? { ...row, round: { ...row.round, totalGross: 45 } } : row);
    const result = await deliverCards({ ...request, rows, attempt: 'other' }, vi.fn());
    expect(result.data.included.map(p => p.mismatch)).toEqual([undefined, 'unknown']);
    expect(tx.set).not.toHaveBeenCalled();
});
