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
const batchUpdateMock = vi.fn();
const batchCommitMock = vi.fn(async () => {});
const writeBatchMock = vi.fn(() => ({
    set: setDocMock,
    update: batchUpdateMock,
    commit: batchCommitMock,
}));
const deleteDocMock = vi.fn(async () => { });
const getDocsMock = vi.fn(async () => ({ docs: [] }));

vi.mock('firebase/firestore', () => ({
    collection: vi.fn((_db, name) => ({ _path: name })),
    doc: vi.fn((_db, coll, id) => ({ _path: `${coll}/${id}`, id })),
    addDoc: (...a) => addDocMock(...a),
    writeBatch: (...a) => writeBatchMock(...a),
    updateDoc: (...a) => updateDocMock(...a),
    deleteDoc: (...a) => deleteDocMock(...a),
    getDocs: (...a) => getDocsMock(...a),
    query: vi.fn((c) => c),
    where: vi.fn(),
    serverTimestamp: vi.fn(() => 'SERVER_TS'),
}));

import {
    PENDING, APPROVED, DECLINED, proposeRound, listPendingForMe, approve, decline, dismiss, renderPendingCards
} from '../../src/pending-rounds.js';

const ME = 'playeruser0000000000000000';
const MARKER = 'markeruser0000000000000000';

beforeEach(() => {
    addDocMock.mockClear(); setDocMock.mockClear();
    updateDocMock.mockClear(); deleteDocMock.mockClear(); getDocsMock.mockClear();
    writeBatchMock.mockClear(); batchUpdateMock.mockClear(); batchCommitMock.mockClear();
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

    it('writes the round under YOUR uid, never the one in the document', async () => {
        // The line the whole design rests on. A pending document was written by
        // somebody else, so nothing in it decides whose record this becomes.
        await approve(pending({ uid: 'someone-else-entirely' }));
        const [, data] = setDocMock.mock.calls[0];
        expect(data.uid).toBe(ME);
        expect(data).not.toHaveProperty('sideGame');
        expect(data).not.toHaveProperty('bbbAwards');
    });

    it('projects an older group proposal onto the approver’s own BBB wins', async () => {
        await approve(pending({ uid: MARKER, sideGame: 'bbb', bbbAwards: { 10: { bingo: ME, bongo: MARKER } } }));
        expect(setDocMock.mock.calls[0][1].sideGame).toBe('bbb');
        expect(setDocMock.mock.calls[0][1].bbbAwards).toEqual({ 10: { bingo: ME } });
    });

    it('keeps side-game results while dropping marker-supplied identity and sharing fields', async () => {
        // Merged behaviour: the allowlist owns the scoring fields, cardSideGame
        // owns the side game, and nothing the marker wrote about who may see
        // the round or where it lands survives approval.
        await approve(pending({
            guestOwnerUid: MARKER, visibility: 'public', roundId: 'round_123', extraField: true,
            sideGame: 'bbb', bbbAwards: { 3: { bingo: ME, bango: MARKER } },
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
        await approve(pending({ sideGame: 'nassau' }));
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
        await renderPendingCards();
        expect.soft(document.querySelector('#pending-cards-list').textContent).toContain('84 adjusted strokes');
        document.querySelector('#pending-cards-list button').click();
        await vi.waitFor(() => expect(batchCommitMock).toHaveBeenCalled());
        const [ref, data] = setDocMock.mock.calls[0];
        expect.soft(ref.id).toBe(`attested_${ME}_pending-1`);
        expect.soft(data).toMatchObject({ adjustedGross: 84, totalGross: 90, visibility: 'private', course: 'Keperra' });
        for (const field of ['guestOwnerUid', 'roundId', 'extraField']) expect.soft(data).not.toHaveProperty(field);
        expect.soft(batchUpdateMock.mock.calls[0][0].id).toBe('pending-1');
    });

    it('keeps the provenance of who marked it', async () => {
        await approve(pending());
        const [, data] = setDocMock.mock.calls[0];
        expect(data.attestedBy).toBe(MARKER);
        expect(data.attestedByName).toBe('Alex');
    });

    it('does not carry the proposal\'s own bookkeeping into the round', async () => {
        await approve(pending());
        const [, data] = setDocMock.mock.calls[0];
        for (const field of ['playerUid', 'markerUid', 'status', 'proposedAt', 'id', 'playerName']) {
            expect(data[field]).toBeUndefined();
        }
    });

    it('commits the round and proposal status together', async () => {
        await approve(pending());
        expect(setDocMock).toHaveBeenCalledTimes(1);
        const [ref, data] = batchUpdateMock.mock.calls[0];
        expect(String(ref._path)).toBe('pending_rounds/pending-1');
        expect(data).toEqual({ status: APPROVED });
        expect(batchCommitMock).toHaveBeenCalledTimes(1);
        expect(updateDocMock).not.toHaveBeenCalled();
    });

    it('surfaces failed commits and retries with the same round ID', async () => {
        batchCommitMock.mockRejectedValueOnce(new Error('Temporary save failure'));
        await expect(approve(pending())).rejects.toThrow('Temporary save failure');
        await expect(approve(pending())).resolves.toBe(true);
        expect(setDocMock.mock.calls.map(([ref]) => ref.id))
            .toEqual([`attested_${ME}_pending-1`, `attested_${ME}_pending-1`]);
        expect(batchUpdateMock).toHaveBeenCalledTimes(2);
        expect(batchCommitMock).toHaveBeenCalledTimes(2);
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

describe('after tapping Approve', () => {
    const flush = () => new Promise(r => setTimeout(r, 0));
    async function mountOneCard() {
        document.body.innerHTML = '<section id="pending-cards" class="hidden"><div id="pending-cards-list"></div></section>';
        getDocsMock.mockResolvedValueOnce({ docs: [{
            id: 'pending-1',
            data: () => ({ playerUid: ME, markerUid: MARKER, markerName: 'Alex', status: PENDING, ...round() }),
        }] });
        await renderPendingCards();
        return document.querySelector('#pending-cards-list button');
    }

    it('clears the approved card even when the list cannot be read again', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => { });
        try {
            const yes = await mountOneCard();
            getDocsMock.mockRejectedValueOnce(Object.assign(new Error('unavailable'), { code: 'unavailable' }));
            yes.click();
            await vi.waitFor(() => expect(getDocsMock).toHaveBeenCalledTimes(2));
            await flush();
            const list = document.getElementById('pending-cards-list');
            expect(list.textContent).not.toMatch(/waiting to sync/i);
            expect(list.querySelectorAll('button')).toHaveLength(0);
            expect(document.getElementById('pending-cards').classList.contains('hidden')).toBe(true);
        } finally { warn.mockRestore(); }
    });

    it('keeps B waiting when A syncs, then lets the player retry B after refusal', async () => {
        const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            document.body.innerHTML = '<section id="pending-cards"><div id="pending-cards-list"></div></section>';
            getDocsMock.mockResolvedValueOnce({ docs: ['A', 'B'].map(id => ({
                id, data: () => round({ playerUid: ME, course: id }),
            })) });
            await renderPendingCards();
            const a = Promise.withResolvers(), b = Promise.withResolvers();
            batchCommitMock.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
            const panel = document.getElementById('pending-cards');
            const [yesA, , yesB, noB] = panel.querySelectorAll('button');
            yesA.click();
            yesB.click();
            a.resolve();
            await flush(); // the local pending query now omits both cards
            expect.soft(panel.classList.contains('hidden')).toBe(false);
            expect.soft(panel.textContent).toContain('Waiting to sync…');
            expect(yesA.isConnected).toBe(false);
            expect(yesB.disabled && noB.disabled).toBe(true);
            b.reject(new Error('refused'));
            await flush();
            expect(alertSpy).toHaveBeenCalledOnce();
            expect(panel.contains(yesB) && panel.contains(noB)).toBe(true);
            expect(yesB.textContent).toBe('Approve');
            expect(yesB.disabled || noB.disabled).toBe(false);
            yesB.click();
            await flush();
            expect(batchUpdateMock.mock.calls[2][0].id).toBe('B');
        } finally { alertSpy.mockRestore(); error.mockRestore(); }
    });

    it('puts Approve back without blaming the connection when the commit fails', async () => {
        const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => { });
        const error = vi.spyOn(console, 'error').mockImplementation(() => { });
        try {
            batchCommitMock.mockRejectedValueOnce(new Error('unexpected'));
            const yes = await mountOneCard();
            yes.click();
            await vi.waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
            expect(alertSpy).toHaveBeenCalledWith('Could not finish approving that card. Check your scoring record before trying Approve again.');
            expect(yes.textContent).toBe('Approve');
            expect(yes.disabled).toBe(false);
        } finally { alertSpy.mockRestore(); error.mockRestore(); }
    });
});

describe('declining and clearing', () => {
    it('declining marks the card without writing a round', async () => {
        await decline('pending-1');
        expect(setDocMock).not.toHaveBeenCalled();
        expect(updateDocMock.mock.calls[0][1]).toEqual({ status: DECLINED });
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
