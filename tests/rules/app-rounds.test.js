// @vitest-environment node
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteField, serverTimestamp } from 'firebase/firestore';
import { buildOnCourseRound } from '../../src/oncourse-round.js';
import { buildCsvRound } from '../../src/csv-rows.js';
import { approve, decline, listPendingForMe, proposeRound } from '../../src/pending-rounds.js';
import { saveRoundAudio, saveRoundSummary, toggleRoundCounting } from '../../src/round-edits.js';

// Switch the app's signed-in client while keeping the real Firestore SDK and writes.
const client = vi.hoisted(() => ({ auth: {}, db: null }));
vi.mock('../../src/firebase-config.js', () => client);
vi.mock('../../src/state.js', () => ({ AppState: client.auth }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

let env;
const player = 'player';
const partner = 'partner';
const host = 'host';
const guest = 'guest_partner';
const admin = 'admin';
const roundId = 'round123';

beforeAll(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-golf-tracker',
        firestore: {
            rules: readFileSync('firestore.rules', 'utf8'),
            host: '127.0.0.1',
            port: Number(process.env.EMU_FIRESTORE_PORT || 8080),
        },
    });
});
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx => {
        const db = ctx.firestore();
        for (const uid of [player, partner, host, admin]) {
            await db.doc('users/' + uid).set({ isApproved: true, isAdmin: uid === admin });
        }
        await db.doc('guests/' + guest).set({ ownerUid: host, displayName: 'Pat' });
    });
});

function signIn(uid) {
    client.auth.currentUser = { uid, displayName: uid };
    client.db = env.authenticatedContext(uid).firestore();
    return client.db;
}

function round(uid) {
    return buildOnCourseRound({
        p: { uid, dailyHandicap: 18 }, myUid: client.auth.currentUser.uid,
        holeScores: Array.from({ length: 18 }, (_, i) => ({ h: i + 1, par: 4, gross: 5, putts: 2 })),
        sideGameData: { sideGame: 'skins' }, courseName: 'Keperra',
        trackingMode: 'simple', roundDate: '2026-09-11', cr: 72, sr: 124, par: 72, pHoles: 18,
        adjustedGross: 90, counting: true, notCountingReason: null, totalGross: 90,
        totalStableford: 36, blockedReason: null, sumPutts: 36, sumGIR: 0, sumFwy: 10,
    });
}

async function propose(recipient = player) {
    signIn(host);
    return assertSucceeds(proposeRound({ playerUid: recipient, playerName: 'Sam', round: round(recipient) }));
}

it('saves an approved player\'s own on-course round without guest ownership', async () => {
    const ref = signIn(player).doc(`whs_rounds/${roundId}_${player}`);
    await assertSucceeds(ref.set(round(player)));
    expect((await ref.get()).data()).not.toHaveProperty('guestOwnerUid');
});

it('saves an owned guest\'s round under the guest uid', async () => {
    const ref = signIn(host).doc(`whs_rounds/${roundId}_${guest}`);
    await assertSucceeds(ref.set(round(guest)));
    expect((await ref.get()).data()).toMatchObject({ uid: guest, guestOwnerUid: host });
});

it('proposes a registered partner\'s on-course card', async () => {
    const id = await propose();
    const card = await client.db.doc('pending_rounds/' + id).get();
    expect(card.data()).toMatchObject({
        uid: player, playerUid: player, markerUid: host, status: 'pending', proposedAt: expect.anything(),
    });
});

it('writes the attested round and changes only the proposal status on approval', async () => {
    const id = await propose();
    const db = signIn(player);
    const ref = db.doc('pending_rounds/' + id);
    const pending = (await ref.get()).data();
    await assertSucceeds(approve({ ...pending, id }));
    const saved = await db.doc(`whs_rounds/attested_${player}_${id}`).get();
    expect(saved.data()).toMatchObject({
        uid: player, visibility: 'private', attestedBy: host, approvedAt: expect.anything(),
        holeScores: pending.holeScores, adjustedGross: 90, sideGame: 'skins',
    });
    expect((await ref.get()).data()).toEqual({ ...pending, status: 'approved' });
});

// Each registered player in the group gets a proposal for the same outing.
async function groupCard() {
    const id = await propose();
    const partnerId = await proposeRound({ playerUid: partner, playerName: 'Pat', round: round(partner) });
    const db = signIn(player);
    const pending = (await db.doc('pending_rounds/' + id).get()).data();
    return { card: { ...pending, id }, partnerId };
}

// A fresh reader sees every player's stored documents, including unexpected IDs.
async function storedCards() {
    const db = env.authenticatedContext(admin).firestore();
    async function read(name) {
        const snapshot = await db.collection(name).get({ source: 'server' });
        return Object.fromEntries(snapshot.docs.map(doc => [doc.id, doc.data()]));
    }
    return { proposals: await read('pending_rounds'), rounds: await read('whs_rounds') };
}

it('leaves the group unchanged when a second session has already declined the card', async () => {
    const { card, partnerId } = await groupCard();
    const otherSession = env.authenticatedContext(player).firestore();
    await otherSession.doc('pending_rounds/' + card.id).update({ status: 'declined' });
    const before = await storedCards();
    expect(before.proposals[card.id].status).toBe('declined');
    expect(before.proposals[partnerId].status).toBe('pending');
    expect(before.rounds).toEqual({});

    await assertFails(approve(card));
    expect(await storedCards()).toEqual(before);
});

it('keeps the card pending on a round write failure and saves exactly once on retry', async () => {
    const { card, partnerId } = await groupCard();
    const destination = `attested_${player}_${card.id}`;
    const fixture = client.db.doc('whs_rounds/' + destination);
    await fixture.set({ uid: player, adjustedGross: 85, approvedAt: new Date('2026-09-01') });
    const before = await storedCards();
    expect(before.proposals[card.id].status).toBe('pending');
    expect(before.proposals[partnerId]).toMatchObject({ playerUid: partner, status: 'pending' });

    await assertFails(approve(card));
    expect(await storedCards()).toEqual(before);

    // Clear only the temporary fixture and retry the same reviewed card.
    await fixture.delete();
    await assertSucceeds(approve(card));
    const saved = await storedCards();
    expect(saved.proposals).toEqual({
        ...before.proposals,
        [card.id]: { ...before.proposals[card.id], status: 'approved' },
    });
    expect(Object.keys(saved.rounds)).toEqual([destination]);
    expect(saved.rounds[destination]).toMatchObject({
        uid: player, attestedBy: host, approvedAt: expect.anything(),
        adjustedGross: card.adjustedGross, holeScores: card.holeScores,
    });

    await assertFails(approve(card));
    expect(await storedCards()).toEqual(saved);
});

it('imports a CSV round for another player as admin', async () => {
    const db = signIn(admin);
    const payload = buildCsvRound(player, { course: 'Keperra', date: '2026-09-11', isCounting: 'true' },
        { rating: 72, slope: 124, adjustedGross: 90, holes: 18 }, serverTimestamp());
    const ref = await assertSucceeds(db.collection('whs_rounds').add(payload));
    expect((await ref.get()).data()).toMatchObject({ uid: player, importedAt: expect.anything() });
});

it('lets the owner edit notCounting alone', async () => {
    const ref = signIn(player).doc(`whs_rounds/${roundId}_${player}`);
    await assertSucceeds(ref.set(round(player)));
    await assertSucceeds(toggleRoundCounting(ref, false));
    expect((await ref.get()).data()).toMatchObject({ uid: player, notCounting: true });
});

it('declines a proposed card changing only its status', async () => {
    const id = await propose();
    const ref = signIn(player).doc('pending_rounds/' + id);
    const pending = (await ref.get()).data();
    expect(pending.status).toBe('pending');
    await assertSucceeds(decline(id));
    expect((await ref.get()).data()).toEqual({ ...pending, status: 'declined' });
});

it('stores a manual addRound entry without guest ownership', async () => {
    const db = signIn(player);
    vi.stubGlobal('window', {}); // whs.js registers browser actions on import
    try {
        const { addRound } = await import('../../src/whs.js');
        expect(await addRound('Keperra', 72, 124, 90, null, false, { datePlayed: '2026-09-11' })).toBe(true);
        // addRound returns as soon as the offline-capable write is queued.
        await db.waitForPendingWrites();
        const saved = await db.collection('whs_rounds').where('uid', '==', player).get({ source: 'server' });
        expect(saved.size).toBe(1);
        const data = saved.docs[0].data();
        expect(data).toMatchObject({ uid: player, course: 'Keperra', adjustedGross: 90, createdAt: expect.anything() });
        expect(data).not.toHaveProperty('guestOwnerUid');
    } finally {
        vi.unstubAllGlobals();
    }
});

async function guestRound() {
    const ref = signIn(host).doc(`whs_rounds/${roundId}_${guest}`);
    await assertSucceeds(ref.set(round(guest)));
    return ref;
}

async function attestedRound() {
    const id = await propose();
    const db = signIn(player);
    const pending = await db.doc('pending_rounds/' + id).get();
    await assertSucceeds(approve({ ...pending.data(), id }));
    return db.doc(`whs_rounds/attested_${player}_${id}`);
}

const fromServer = async ref => (await ref.get({ source: 'server' })).data();
async function savedIds(db, uid) {
    const saved = await db.collection('whs_rounds').where('uid', '==', uid).get({ source: 'server' });
    return saved.docs.map(d => d.id);
}

async function onCourseRound() {
    const ref = signIn(player).doc(`whs_rounds/${roundId}_${player}`);
    await assertSucceeds(ref.set(round(player)));
    return ref;
}

describe('Registered players sharing a scorecard', () => {
    it('saves each on-course entry under its own player', async () => {
        const db = signIn(partner);
        const path = `whs_rounds/${roundId}_${player}`;
        const entry = round(player);
        await assertSucceeds(db.doc(`whs_rounds/${roundId}_${partner}`).set(round(partner)));
        await assertFails(db.doc(path).set(entry));

        const own = signIn(player).doc(path);
        await assertSucceeds(own.set(entry));
        expect(await fromServer(own)).toMatchObject({ uid: player, adjustedGross: 90 });
    });

    it.each([
        [partner, onCourseRound],
        [partner, attestedRound],
        [host, attestedRound],
    ])('keeps edits and removal with the player when %s has the ID of %s', async (uid, createRound) => {
        const own = await createRound();
        const before = await fromServer(own);
        expect(before).toMatchObject({ uid: player, notCounting: false });
        const other = signIn(uid).doc(own.path);
        await assertFails(other.update({ adjustedGross: 89 }));
        await assertFails(toggleRoundCounting(other, false));
        await assertFails(other.set({ ...before, uid }));
        await assertFails(other.delete());
        expect(await fromServer(own)).toEqual(before);
        await assertSucceeds(own.update({ adjustedGross: 89 }));
        await assertSucceeds(own.delete());
    });

    it('keeps the marker’s submitted scores and leaves the decision to the player', async () => {
        const id = await propose();
        const proposal = client.db.doc('pending_rounds/' + id);
        const before = await fromServer(proposal);
        await assertFails(proposal.update({ adjustedGross: 89 }));
        await assertFails(proposal.update({ status: 'declined' }));
        expect(await fromServer(proposal)).toEqual(before);
        signIn(player);
        await assertSucceeds(decline(id));
        expect(await fromServer(proposal)).toEqual({ ...before, status: 'declined' });
    });

    it.each([
        ['change', { uid: partner }],
        ['add', { note: 'Played nine' }],
        ['remove', { holeScores: deleteField() }],
    ])('preserves the card on approval with an extra field operation (%s)', async (_, patch) => {
        const id = await propose();
        const ref = signIn(player).doc('pending_rounds/' + id);
        const before = await fromServer(ref);
        expect(before).toMatchObject({ uid: player, status: 'pending', holeScores: expect.any(Array) });
        expect(before).not.toHaveProperty('note');
        await assertFails(ref.update({ status: 'approved', ...patch }));
        expect(await fromServer(ref)).toEqual(before);
        await assertSucceeds(approve({ ...before, id }));
        expect(await fromServer(ref)).toEqual({ ...before, status: 'approved' });
    });

    it.each([partner, host])('leaves both records unchanged for an approval batch from %s', async uid => {
        const id = await propose();
        const proposal = client.db.doc('pending_rounds/' + id);
        const before = await fromServer(proposal);
        const db = signIn(uid);
        const destination = db.doc(`whs_rounds/attested_${uid}_${id}`);
        const entry = { ...round(uid), attestedBy: host, approvedAt: serverTimestamp() };
        const batch = db.batch();
        batch.set(destination, entry);
        batch.update(db.doc(proposal.path), { status: 'approved' });
        await assertFails(batch.commit());
        expect(await fromServer(proposal)).toEqual(before);
        expect(await savedIds(db, uid)).toEqual([]);
        await assertSucceeds(destination.set(entry));
    });

    it('refreshes pending IDs when the same client switches players', async () => {
        const firstId = await propose();
        const secondId = await propose(partner);
        const first = signIn(player);
        const [cached] = await listPendingForMe();
        expect(cached.id).toBe(firstId);

        const second = signIn(partner);
        const cards = await listPendingForMe();
        expect(cards.map(c => c.id)).toEqual([secondId]);
        await expect(approve(cached)).rejects.toThrow(/another player/i);
        await assertFails(second.doc('pending_rounds/' + firstId).update({ status: 'approved' }));
        await assertSucceeds(approve(cards[0]));

        expect(await savedIds(second, partner)).toEqual([`attested_${partner}_${secondId}`]);
        expect(await savedIds(first, player)).toEqual([]);
        expect(await fromServer(first.doc('pending_rounds/' + firstId))).toMatchObject({ status: 'pending' });
        signIn(player);
        expect((await listPendingForMe()).map(c => c.id)).toEqual([firstId]);
    });
});

// Exercise the app's writes independently of which rows the UI offers for editing.
it.each([
    ['host editing a guest round', guestRound, 'guestOwnerUid'],
    ['player editing an attested round', attestedRound, 'approvedAt'],
])('%s can patch fields but cannot remove provenance', async (_, createRound, protectedKey) => {
    const ref = await createRound();
    const original = (await ref.get()).data();
    expect(original[protectedKey]).toBeDefined();
    expect(original.notCounting).toBe(false);
    await assertSucceeds(toggleRoundCounting(ref, original.notCounting));
    const excluded = (await ref.get()).data();
    expect(excluded).toEqual({ ...original, notCounting: true });
    await assertSucceeds(toggleRoundCounting(ref, excluded.notCounting));
    expect((await ref.get()).data()).toEqual(original);

    const audioUrl = 'https://example.com/diary.webm';
    const aiSummary = 'Steady putting';
    await assertSucceeds(saveRoundAudio(ref, audioUrl));
    expect((await ref.get()).data()).toEqual({ ...original, audioUrl });
    await assertSucceeds(saveRoundSummary(ref, aiSummary));
    const edited = (await ref.get()).data();
    expect(edited).toEqual({ ...original, audioUrl, aiSummary });

    const rewrite = { ...edited };
    delete rewrite[protectedKey];
    await assertFails(ref.set(rewrite));
    expect((await ref.get()).data()).toEqual(edited);
});
