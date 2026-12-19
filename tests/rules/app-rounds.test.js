// @vitest-environment node
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { serverTimestamp } from 'firebase/firestore';
import { buildOnCourseRound } from '../../src/oncourse-round.js';
import { buildCsvRound } from '../../src/csv-rows.js';
import { approve, decline, proposeRound } from '../../src/pending-rounds.js';
import { saveRoundAudio, saveRoundSummary, toggleRoundCounting } from '../../src/round-edits.js';

// Switch the app's signed-in client while keeping the real Firestore SDK and writes.
const client = vi.hoisted(() => ({ auth: {}, db: null }));
vi.mock('../../src/firebase-config.js', () => client);
vi.mock('../../src/state.js', () => ({ AppState: client.auth }));
vi.mock('../../src/ui.js', () => ({ UI: {} }));

let env;
const player = 'player';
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
        for (const uid of [player, host, admin]) {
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

async function propose() {
    signIn(host);
    return assertSucceeds(proposeRound({ playerUid: player, playerName: 'Sam', round: round(player) }));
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

const wins = uid => ({ 1: { bingo: uid }, 18: { bango: uid, bongo: uid } });
const game = uid => ({ sideGame: 'bbb', bbbAwards: wins(uid) });

it.each(['player', 'guest', 'proposal'])('checks award ownership on a %s card', async kind => {
    const uid = kind === 'guest' ? guest : player;
    const db = signIn(kind === 'player' ? player : host);
    const data = { ...round(uid), ...game(uid) };
    const swapped = { ...data, ...game(host) };
    if (kind === 'proposal') {
        const send = input => db.doc('pending_rounds/one').set({
            ...input, playerUid: player, markerUid: host, status: 'pending',
        });
        await assertFails(send(swapped));
        await assertSucceeds(send(data));
    } else {
        const ref = db.doc('whs_rounds/one');
        await assertFails(ref.set(swapped));
        await assertSucceeds(ref.set(data));
        await assertFails(ref.update({ 'bbbAwards.18.bongo': host }));
    }
});

async function signedGame(markerUid = host) {
    const marker = signIn(markerUid);
    const id = await proposeRound({ playerUid: player, round: { ...round(player), ...game(player) } });
    const db = signIn(player);
    const pending = await db.doc('pending_rounds/' + id).get();
    await approve({ ...pending.data(), id });
    const path = `whs_rounds/attested_${player}_${id}`;
    const ref = db.doc(path);
    expect((await ref.get()).data()).toMatchObject({ ...game(player), uid: player });
    return { ref, marker: marker.doc(path) };
}

describe.each([host, admin])('player record signed with marker %s', uid => {
    it.each(['update', 'delete'])('reserves %s for the player', async action => {
        const { ref, marker } = await signedGame(uid);
        await assertFails(action === 'update' ? marker.update({ notCounting: true }) : marker.delete());
        expect((await ref.get()).exists).toBe(true);
    });
});

it.each([
    { adjustedGross: 88 }, { holeScores: [] }, { 'bbbAwards.18.bongo': host },
    { bbbAwards: {} }, { sideGame: 'skins' }, { attestedBy: player },
])('keeps a signed card fixed during a player edit (%j)', async patch => {
    const { ref } = await signedGame();
    const before = (await ref.get()).data();
    await assertFails(ref.update(patch));
    expect((await ref.get()).data()).toEqual(before);
});

it('checks the proposed award map at signing', async () => {
    signIn(host);
    const id = await proposeRound({ playerUid: player, round: { ...round(player), ...game(player) } });
    const db = signIn(player);
    const proposal = db.doc('pending_rounds/' + id);
    const pending = (await proposal.get()).data();
    const signature = db.doc(`whs_rounds/attested_${player}_${id}`);
    const sign = bbbAwards => {
        const batch = db.batch();
        batch.set(signature, {
            ...round(player), sideGame: 'bbb', bbbAwards, pendingId: id,
            uid: player, visibility: 'private', attestedBy: host, attestedByName: host,
            approvedAt: serverTimestamp(),
        });
        batch.update(proposal, { status: 'approved' });
        return batch.commit();
    };
    await assertFails(sign(wins(host)));
    await assertFails(sign({ 1: { bingo: player } }));
    await assertSucceeds(approve({ ...pending, id }));
});

it('keeps historical signatures separate from guest permissions', async () => {
    const path = 'whs_rounds/legacy';
    await env.withSecurityRulesDisabled(async ctx => {
        await ctx.firestore().doc(path).set({
            uid: 'guest_legacy', adjustedGross: 82, guestOwnerUid: host, attestedBy: host,
            approvedAt: new Date(), visibility: 'public',
        });
    });
    const ref = signIn(host).doc(path);
    await assertFails(ref.update({ notCounting: true }));
    await assertFails(ref.delete());
    await assertFails(signIn(player).doc(path).get());
});

it('accepts a complete 18-hole award map through approval', async () => {
    const bbbAwards = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [
        i + 1, { bingo: player, bango: player, bongo: player },
    ]));
    signIn(host);
    const id = await proposeRound({ playerUid: player, round: { ...round(player), sideGame: 'bbb', bbbAwards } });
    const db = signIn(player);
    const proposal = await db.doc('pending_rounds/' + id).get();
    await assertSucceeds(approve({ ...proposal.data(), id }));
    const saved = await db.doc(`whs_rounds/attested_${player}_${id}`).get();
    expect(saved.data().bbbAwards).toEqual(bbbAwards);
});
