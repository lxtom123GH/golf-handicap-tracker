/**
 * Marker-attested cards — the client half.
 *
 * The security half is in tests/rules/pending-rounds.test.js, against a live
 * emulator. What matters here is the ONE line that makes the flow safe: on
 * approval the round's `uid` comes from the signed-in user and never from the
 * proposal. A pending document is written by somebody else, so treating any
 * field in it as authoritative about whose record this is would hand a marker
 * the write the whole design exists to deny them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/firebase-config.js', () => ({
    db: {},
    auth: { currentUser: { uid: 'playeruser0000000000000000', displayName: 'Dad' } },
    functions: {},
}));

const addDocMock = vi.fn(async () => ({ id: 'pending-1' }));
const setDocMock = vi.fn(async () => { });
const updateDocMock = vi.fn(async () => { });
const deleteDocMock = vi.fn(async () => { });
const getDocsMock = vi.fn(async () => ({ docs: [] }));

// Keep staged writes invisible until the transaction commits.
const stored = new Map();
const commit = vi.fn();
const transact = vi.fn(async (_db, fn) => {
    const staged = new Map();
    const result = await fn({
        get: async ref => ({ data: () => stored.get(ref._path) }),
        set(ref, data) {
            setDocMock(ref, data);
            staged.set(ref._path, data);
        },
        update(ref, data) {
            updateDocMock(ref, data);
            staged.set(ref._path, { ...stored.get(ref._path), ...data });
        },
    });
    commit();
    staged.forEach((data, key) => stored.set(key, data));
    return result;
});

vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ _path: name })),
    doc: vi.fn((_db, coll, id) => ({ _path: `${coll}/${id}`, id })),
    addDoc: (...a) => addDocMock(...a),
    setDoc: (...a) => setDocMock(...a),
    updateDoc: (...a) => updateDocMock(...a),
    deleteDoc: (...a) => deleteDocMock(...a),
    getDocs: (...a) => getDocsMock(...a),
    query: vi.fn((base, ...filters) => ({
        c: base.c ?? base, filters: [...(base.filters ?? []), ...filters],
    })),
    where: vi.fn((...args) => args),
    documentId: () => '__name__',
    orderBy: field => ['orderBy', field],
    startAt: id => ['startAt', id],
    endAt: id => ['endAt', id],
    getDocsFromServer: async ({ c, filters }) => {
        expect(c._path).toBe('whs_rounds');
        const id = filters[2][1];
        expect(id).toEqual(expect.any(String));
        expect(filters).toEqual([
            ['uid', '==', ME], ['orderBy', '__name__'], ['startAt', id], ['endAt', id],
        ]);
        const ref = { _path: `whs_rounds/${id}` };
        return { docs: stored.get(ref._path)?.uid === ME ? [{ id, ref }] : [] };
    },
    runTransaction: (...args) => transact(...args),
    serverTimestamp: vi.fn(() => 'SERVER_TS'),
}));

import {
    PENDING, APPROVED, DECLINED, proposeRound, listPendingForMe, approve, decline, dismiss, renderPendingCards
} from '../../src/pending-rounds.js';

const ME = 'playeruser0000000000000000';
const MARKER = 'markeruser0000000000000000';

beforeEach(() => {
    stored.clear(); commit.mockClear(); transact.mockClear();
    addDocMock.mockClear(); setDocMock.mockClear();
    updateDocMock.mockClear(); deleteDocMock.mockClear(); getDocsMock.mockClear();
});

const round = (extra = {}) => ({
    roundId: 'round_123', course: 'Keperra', adjustedGross: 84,
    rating: 70.5, slope: 124, holesPlayed: 18, ...extra,
});

describe('proposing a card', () => {
    it('names the signed-in user as the marker and the other player as the owner', async () => {
        const id = await proposeRound({ playerUid: MARKER, playerName: 'Alex', round: round() });
        expect(id).toBe('pending-1');
        const [ref, data] = addDocMock.mock.calls[0];
        expect(ref._path).toBe('pending_rounds');
        expect(data.markerUid).toBe(ME);
        expect(data.playerUid).toBe(MARKER);
        expect(data.status).toBe(PENDING);
        expect(data.adjustedGross).toBe(84);
    });

    it('refuses to propose a card to yourself', async () => {
        // Your own round is written directly; a self-proposal is a card you
        // would have to sign twice.
        expect(await proposeRound({ playerUid: ME, round: round() })).toBeNull();
        expect(addDocMock).not.toHaveBeenCalled();
    });

    it('refuses when nobody is signed in', async () => {
        const cfg = await import('../../src/firebase-config.js');
        const saved = cfg.auth.currentUser;
        cfg.auth.currentUser = null;
        try {
            await expect(proposeRound({ playerUid: MARKER, round: round() }))
                .rejects.toThrow(/sign in/i);
            expect(addDocMock).not.toHaveBeenCalled();
        } finally {
            cfg.auth.currentUser = saved;
        }
    });
});

describe('approving a card', () => {
    const pending = (extra = {}) => ({
        id: 'pending-1', playerUid: ME, playerName: 'Dad',
        markerUid: MARKER, markerName: 'Alex', status: PENDING,
        proposedAt: 'SERVER_TS', ...round(), ...extra,
    });
    const proposal = 'pending_rounds/pending-1';
    const destination = `whs_rounds/attested_${ME}_pending-1`;
    beforeEach(() => { stored.set(proposal, pending()); });

    it('writes the round under YOUR uid, never the one in the document', async () => {
        // The line the whole design rests on. A pending document was written by
        // somebody else, so nothing in it decides whose record this becomes.
        const forged = pending({ uid: 'someone-else-entirely' });
        stored.set(proposal, forged);
        await approve(forged);
        const [, data] = setDocMock.mock.calls[0];
        expect(data.uid).toBe(ME);
        expect(data).not.toHaveProperty('sideGame');
        expect(data).not.toHaveProperty('bbbAwards');
    });

    function review(card) {
        stored.set(proposal, card);
        return approve(card);
    }

    it('compares the reviewed award owners before writing', async () => {
        const reviewed = pending({ sideGame: 'bbb', bbbAwards: { 1: { bingo: ME } } });
        stored.set(proposal, { ...reviewed, bbbAwards: { 1: { bingo: MARKER } } });
        await expect(approve(reviewed)).rejects.toThrow(/card has changed/i);
        expect(setDocMock).not.toHaveBeenCalled();
        expect(updateDocMock).not.toHaveBeenCalled();
    });

    it('checks award ownership when resuming a partial approval', async () => {
        const reviewed = pending({ sideGame: 'bbb', bbbAwards: { 1: { bingo: ME } } });
        stored.set(proposal, reviewed);
        stored.set(destination, {
            ...round(), uid: ME, attestedBy: MARKER, attestedByName: 'Alex', approvedAt: 'SERVER_TS',
            sideGame: 'bbb', bbbAwards: { 1: { bingo: MARKER } },
        });
        await expect(approve(reviewed)).rejects.toThrow(/different round/i);
        expect(updateDocMock).not.toHaveBeenCalled();
    });

    it.each([
        { 10: { bingo: MARKER } },
        { 10: { bingo: ME, bongo: MARKER } },
    ])('asks for a fresh card when award owners differ (%j)', async bbbAwards => {
        await expect(review(pending({ sideGame: 'bbb', bbbAwards }))).rejects.toThrow(/new card/i);
        expect(setDocMock).not.toHaveBeenCalled();
        expect(updateDocMock).not.toHaveBeenCalled();
    });

    it('keeps side-game results while dropping marker-supplied identity and sharing fields', async () => {
        // Merged behaviour: the allowlist owns the scoring fields, cardSideGame
        // owns the side game, and nothing the marker wrote about who may see
        // the round or where it lands survives approval.
        await review(pending({
            guestOwnerUid: MARKER, visibility: 'public', roundId: 'round_123', extraField: true,
            sideGame: 'bbb', bbbAwards: { 3: { bingo: ME } },
        }));
        const [, data] = setDocMock.mock.calls[0];
        expect(data.sideGame).toBe('bbb');
        expect(data.bbbAwards).toEqual({ 3: { bingo: ME } });
        expect(data.visibility).toBe('private');
        expect(String(setDocMock.mock.calls[0][0].id)).toBe(`attested_${ME}_pending-1`);
        for (const field of ['guestOwnerUid', 'roundId', 'extraField']) {
            expect(data).not.toHaveProperty(field);
        }
    });

    it('passes a non-BBB side game through by name only', async () => {
        await review(pending({ sideGame: 'nassau' }));
        const [, data] = setDocMock.mock.calls[0];
        expect(data.sideGame).toBe('nassau');
        expect(data).not.toHaveProperty('bbbAwards');
    });

    it('approves only the reviewed scoring fields and uses the actual proposal ID', async () => {
        document.body.innerHTML = '<section id="pending-cards"><div id="pending-cards-list"></div></section>';
        getDocsMock.mockResolvedValueOnce({ docs: [{
            id: 'pending-1',
            data: () => pending({ id: 'embedded-id', guestOwnerUid: 'unused', visibility: 'public',
                totalGross: 90, extraField: true }),
        }] });
        stored.set(proposal, pending({ totalGross: 90 }));
        await renderPendingCards();
        expect.soft(document.querySelector('#pending-cards-list').textContent).toContain('84 adjusted strokes');
        document.querySelector('#pending-cards-list button').click();
        await vi.waitFor(() => expect(updateDocMock).toHaveBeenCalled());
        const [ref, data] = setDocMock.mock.calls[0];
        expect.soft(ref.id).toBe(`attested_${ME}_pending-1`);
        expect.soft(data).toMatchObject({ adjustedGross: 84, totalGross: 90, visibility: 'private', course: 'Keperra' });
        for (const field of ['guestOwnerUid', 'roundId', 'extraField']) expect.soft(data).not.toHaveProperty(field);
        expect.soft(updateDocMock.mock.calls[0][0].id).toBe('pending-1');
    });

    it('keeps the provenance of who marked it', async () => {
        await approve(pending());
        const [, data] = setDocMock.mock.calls[0];
        expect(data.attestedBy).toBe(MARKER);
        expect(data.attestedByName).toBe('Alex');
    });

    it('accepts scoring data without accepting access grants or a write destination', async () => {
        const stats = { putts: 31, gir: 8, fwy: 6 };
        const date = new Date('2026-01-01');
        getDocsMock.mockResolvedValueOnce({ docs: [{
            id: 'actual-card',
            data: () => pending({
                id: 'other-card', roundId: 'round_1', guestOwnerUid: MARKER,
                visibility: 'public', audioUrl: 'other', aiSummary: {}, stats, date,
            }),
        }] });
        const [card] = await listPendingForMe();
        stored.set('pending_rounds/actual-card', { ...card, id: 'other-card' });
        await approve(card);
        const [ref, data] = setDocMock.mock.calls[0];
        expect(ref.id).toBe(`attested_${ME}_actual-card`);
        expect(updateDocMock.mock.calls[0][0].id).toBe('actual-card');
        expect(data).toMatchObject({ uid: ME, adjustedGross: 84, date, stats, visibility: 'private', pendingId: 'actual-card' });
        for (const key of ['guestOwnerUid', 'roundId', 'audioUrl', 'aiSummary']) {
            expect(data).not.toHaveProperty(key);
        }
    });

    it('does not carry the proposal\'s own bookkeeping into the round', async () => {
        await approve(pending());
        const [, data] = setDocMock.mock.calls[0];
        for (const field of ['playerUid', 'markerUid', 'status', 'proposedAt', 'id', 'playerName']) {
            expect(data[field]).toBeUndefined();
        }
    });

    it('marks the proposal approved once the round is written', async () => {
        await approve(pending());
        expect(setDocMock).toHaveBeenCalledTimes(1);
        const [ref, data] = updateDocMock.mock.calls[0];
        expect(String(ref._path)).toBe('pending_rounds/pending-1');
        expect(data.status).toBe(APPROVED);
    });

    it('commits both writes together and can retry after a failed commit', async () => {
        commit.mockImplementationOnce(() => { throw new Error('interrupted'); });
        await expect(approve(pending())).rejects.toThrow('interrupted');
        expect(stored.has(destination)).toBe(false);
        expect(stored.get(proposal).status).toBe(PENDING);
        await expect(approve(pending())).resolves.toBe(true);
        expect(transact).toHaveBeenCalledTimes(2);
        expect(stored.get(destination)).toMatchObject({ uid: ME, adjustedGross: 84, approvedAt: 'SERVER_TS' });
        expect(stored.get(proposal).status).toBe(APPROVED);
    });

    it.each([
        [`whs_rounds/round_123_${ME}`, 'round_123'],
        [`whs_rounds/pending-1_${ME}`, undefined],
        [`whs_rounds/123_${ME}`, 123],
        [destination, 'round_123'],
    ])('finishes a partial approval at %s without writing a second score', async (path, roundId) => {
        const card = pending({ roundId, holeScores: [{ h: 1, gross: 4 }], date: new Date(123) });
        stored.set(proposal, card);
        const saved = {
            ...round({ roundId }), uid: ME, attestedBy: MARKER, attestedByName: 'Alex',
            approvedAt: 'SERVER_TS', holeScores: [{ gross: 4, h: 1 }], date: new Date(123),
        };
        stored.set(path, saved);
        await approve(card);
        expect(setDocMock).not.toHaveBeenCalled();
        expect(stored.size).toBe(2);
        expect(stored.get(path)).toBe(saved);
        expect(stored.get(proposal).status).toBe(APPROVED);
    });

    it('leaves an unrelated live round at the legacy path alone', async () => {
        const live = { uid: ME, adjustedGross: 72 };
        stored.set(`whs_rounds/round_123_${ME}`, live);
        await approve(pending());
        expect(stored.get(`whs_rounds/round_123_${ME}`)).toBe(live);
        expect(stored.get(destination).adjustedGross).toBe(84);
    });

    it('does not treat a newer proposal with identical scores as an interrupted signature', async () => {
        const replacement = pending({ proposedAt: new Date(200) });
        stored.set(proposal, replacement);
        stored.set(destination, {
            ...round(), uid: ME, attestedBy: MARKER, attestedByName: 'Alex', approvedAt: new Date(100),
        });
        await expect(approve(replacement)).rejects.toThrow(/different round/i);
        expect(setDocMock).not.toHaveBeenCalled();
        expect(updateDocMock).not.toHaveBeenCalled();
    });

    it.each([{ adjustedGross: 91 }, { markerUid: 'different' }, { course: 'Another course' }])(
        'refuses to replace a signed round after the marker reuses the proposal ID (%j)', async change => {
            await approve(pending());
            const first = stored.get(destination);
            stored.delete(proposal);
            const replacement = pending(change);
            stored.set(proposal, replacement);
            await expect(approve(replacement)).rejects.toThrow(/different round/i);
            expect(stored.get(destination)).toBe(first);
            expect(first.adjustedGross).toBe(84);
            expect(stored.get(proposal).status).toBe(PENDING);
            expect(setDocMock).toHaveBeenCalledTimes(1);
        });

    it.each([{ status: DECLINED }, { status: APPROVED }, { playerUid: MARKER },
        { proposedAt: 'NEW' }, { adjustedGross: 91 }])('rejects a stale card (%j)', async change => {
        stored.set(proposal, pending(change));
        await expect(approve(pending())).rejects.toThrow(/card has changed/i);
        expect(setDocMock).not.toHaveBeenCalled();
        expect(updateDocMock).not.toHaveBeenCalled();
    });

    it('refuses a card that is not yours, without writing anything', async () => {
        await expect(approve(pending({ playerUid: MARKER })))
            .rejects.toThrow('That card belongs to another player. Choose a card addressed to you.');
        expect(setDocMock).not.toHaveBeenCalled();
        expect(updateDocMock).not.toHaveBeenCalled();
    });

    it('refuses when nobody is signed in', async () => {
        const cfg = await import('../../src/firebase-config.js');
        const saved = cfg.auth.currentUser;
        cfg.auth.currentUser = null;
        try {
            await expect(approve(pending())).rejects.toThrow(/sign in/i);
            expect(setDocMock).not.toHaveBeenCalled();
        } finally {
            cfg.auth.currentUser = saved;
        }
    });
});

describe('declining and clearing', () => {
    it('declining marks the card without writing a round', async () => {
        await decline('pending-1');
        expect(setDocMock).not.toHaveBeenCalled();
        expect(updateDocMock.mock.calls[0][1].status).toBe(DECLINED);
    });

    it('dismissing removes the proposal', async () => {
        await dismiss('pending-1');
        expect(String(deleteDocMock.mock.calls[0][0]._path)).toBe('pending_rounds/pending-1');
    });
});

describe('listing', () => {
    it('returns the cards waiting for you', async () => {
        getDocsMock.mockResolvedValueOnce({
            docs: [{ id: 'p1', data: () => ({ playerName: 'Dad', adjustedGross: 84 }) }]
        });
        const out = await listPendingForMe();
        expect(out).toEqual([{ id: 'p1', playerName: 'Dad', adjustedGross: 84 }]);
    });

    it('returns nothing when signed out, rather than querying', async () => {
        const cfg = await import('../../src/firebase-config.js');
        const saved = cfg.auth.currentUser;
        cfg.auth.currentUser = null;
        try {
            expect(await listPendingForMe()).toEqual([]);
            expect(getDocsMock).not.toHaveBeenCalled();
        } finally {
            cfg.auth.currentUser = saved;
        }
    });
});
