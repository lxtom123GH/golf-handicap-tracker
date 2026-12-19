// @vitest-environment node
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';

let env;
const member = { isApproved: true, isAdmin: false };
const accounts = {
    player: { ...member, coachUid: 'coach', coaches: ['assistant', 'pending'] },
    coach: member,
    assistant: member,
    pending: { isApproved: false, isAdmin: false },
    admin: { isAdmin: true },
    other: member,
};

beforeAll(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-golf-tracker',
        firestore: {
            host: '127.0.0.1',
            port: Number(process.env.EMU_FIRESTORE_PORT || 8080),
            rules: readFileSync('firestore.rules', 'utf8'),
        },
    });
}, 20_000);

afterAll(async () => { await env?.cleanup(); });

async function seed(records) {
    await env.withSecurityRulesDisabled(async ctx => {
        const db = ctx.firestore();
        const batch = db.batch();
        for (const [path, value] of Object.entries(records)) batch.set(db.doc(path), value);
        await batch.commit();
    });
}

beforeEach(async () => {
    await env.clearFirestore();
    await seed(Object.fromEntries(Object.entries(accounts).map(([uid, data]) => [`users/${uid}`, data])));
});

function client(uid) {
    return (uid === 'anonymous' ? env.unauthenticatedContext() : env.authenticatedContext(uid)).firestore();
}

const roles = [...Object.keys(accounts), 'anonymous'];
const personal = ['player', 'admin'];
const team = [...personal, 'coach', 'assistant', 'pending'];
const staff = ['coach', 'assistant', 'admin'];
const check = (allowed) => allowed ? assertSucceeds : assertFails;

describe.each([
    ['users/player/coachNotes', team, staff],
    ['users/player/assignedDrills', team, staff],
    ['users/player/prefs', personal, personal],
    ['users/player/practice_plans', personal, personal],
    ['global_drills', Object.keys(accounts), ['admin']],
])('%s', (collection, readers, writers) => {
    it.each(roles)('checks reads and writes as %s', async uid => {
        const path = `${collection}/existing`;
        await seed({ [path]: { note: 'first' } });
        const db = client(uid);
        const existing = db.doc(path);
        const write = check(writers.includes(uid));
        await check(readers.includes(uid))(existing.get());
        await write(db.doc(`${collection}/new`).set({ note: 'new' }));
        await write(existing.update({ note: 'second' }));
        await write(existing.delete());
    });
});

describe.each(['shots', 'practice_rounds'])('%s', collection => {
    it.each(roles)('checks player records as %s', async uid => {
        const path = `${collection}/one`;
        await seed({ [path]: { uid: 'player', hole: 1 } });
        const db = client(uid);
        const read = check(team.includes(uid));
        const write = check(personal.includes(uid));
        await read(db.doc(path).get());
        await read(db.collection(collection).where('uid', '==', 'player').get());
        await check(uid === 'player')(db.doc(`${collection}/new`).set({ uid: 'player' }));
        await write(db.doc(path).update({ hole: 2 }));
        await write(db.doc(path).delete());
    });
});

it.each(['prefs', 'practice_plans'])('checks an existing %s entry for a pending owner', async collection => {
    const path = `users/pending/${collection}/one`;
    await seed({ [path]: { note: 'first' } });
    const db = client('pending');
    await assertSucceeds(db.doc(path).get());
    await assertFails(db.doc(`users/pending/${collection}/new`).set({ note: 'new' }));
    await assertFails(db.doc(path).update({ note: 'edited' }));
    await assertFails(db.doc(path).delete());
});

it.each(roles)('checks trace edits and deletion as %s', async uid => {
    const path = 'users/player/holeTraces/one';
    const trace = { authorUid: 'player', features: { features: [1] } };
    await seed({ [path]: trace });
    const ref = client(uid).doc(path);
    await check(personal.includes(uid))(ref.get());
    await check(uid === 'player')(ref.update({ authorUid: uid, features: { features: [1, 2] } }));
    await check(personal.includes(uid))(ref.delete());
});

it('checks the handicap document separately from its siblings', async () => {
    const db = client('admin');
    const history = { indexHistory: [] };
    const handicap = db.doc('users/player/private/handicap');
    await assertSucceeds(handicap.set(history));
    await assertSucceeds(handicap.update({ indexHistory: [1] }));
    await assertSucceeds(handicap.delete());
    const sibling = db.doc('users/player/private/other');
    await assertFails(sibling.set(history));
    await assertFails(sibling.get());
});

describe('feed and follows', () => {
    it('checks a feed entry before, during and after a follow', async () => {
        const path = 'feed/one';
        await seed({ [path]: { actorUid: 'player', type: 'round_logged' } });
        const player = client('player');
        const fan = client('other');
        const consent = player.doc('users/player/followers/other');
        await assertSucceeds(player.doc(path).get());
        await assertSucceeds(client('admin').doc(path).get());
        await assertFails(client('anonymous').doc(path).get());
        await assertFails(fan.doc(path).get());
        await assertSucceeds(consent.set({ followerUid: 'other' }));
        await assertSucceeds(fan.doc('users/other/following/player').set({ followedUid: 'player' }));
        await assertSucceeds(fan.doc(path).get());
        await assertSucceeds(consent.delete());
        await assertFails(fan.doc(path).get({ source: 'server' }));
    });

    it.each(['player', 'admin'])('checks feed writes as %s', async uid => {
        const entry = { actorUid: 'player', type: 'round_logged' };
        await seed({ 'feed/one': entry });
        const db = client(uid);
        await assertFails(db.doc('feed/new').set(entry));
        await assertFails(db.doc('feed/one').update({ type: 'updated' }));
        await assertFails(db.doc('feed/one').delete());
    });

    it('checks the requester, followed player and stored identifiers', async () => {
        const fan = client('other');
        const request = fan.doc('users/player/followRequests/other');
        await assertFails(fan.doc('users/other/followRequests/other').set({ requesterUid: 'other' }));
        await assertFails(request.set({ requesterUid: 'coach' }));
        await assertFails(client('coach').doc(request.path).set({ requesterUid: 'other' }));
        await assertSucceeds(request.set({ requesterUid: 'other' }));

        const following = fan.doc('users/other/following/player');
        await assertFails(following.set({ followedUid: 'player' }));
        await assertSucceeds(client('player').doc('users/player/followers/other').set({ followerUid: 'other' }));
        await assertFails(following.set({ followedUid: 'coach' }));
        await assertFails(client('coach').doc(following.path).set({ followedUid: 'player' }));
        await assertSucceeds(following.set({ followedUid: 'player' }));
    });

    describe.each([
        ['users/player/followRequests/other', ['player', 'other', 'admin']],
        ['users/player/followers/other', ['player', 'other', 'admin']],
        ['users/other/following/player', ['other', 'admin']],
    ])('%s', (path, participants) => {
        it.each(['player', 'other', 'coach', 'admin', 'anonymous'])('checks an existing entry as %s', async uid => {
            await seed({ [path]: { createdAt: 1 } });
            const ref = client(uid).doc(path);
            const access = check(participants.includes(uid));
            await access(ref.get());
            await assertFails(ref.update({ createdAt: 2 }));
            await access(ref.delete());
        });
    });
});

it.each(['player', 'coach', 'other', 'admin', 'anonymous'])('checks competition edits as %s', async uid => {
    const cup = { ownerId: 'coach', invitedUIDs: ['player'], visibility: 'private' };
    await seed({
        'competitions/cup': cup,
        'competitions/second': cup,
        'comp_rounds/one': { compId: 'cup', uid: 'player', totalPoints: 30 },
    });
    const db = client(uid);
    const row = db.doc('comp_rounds/one');
    await assertFails(row.update({ compId: 'second' }));
    await check(personal.includes(uid))(row.update({ totalPoints: 32 }));
    await check(['player', 'coach', 'admin'].includes(uid))(row.delete());
    const manage = check(['coach', 'admin'].includes(uid));
    const competition = db.doc('competitions/cup');
    await manage(competition.update({ name: 'Summer Cup' }));
    await manage(competition.delete());
});

it.each(roles)('checks private and public round records as %s', async uid => {
    const record = { uid: 'player', adjustedGross: 80 };
    await seed({
        'whs_rounds/one': { ...record, visibility: 'private' },
        'whs_rounds/two': { ...record, visibility: 'public' },
    });
    const db = client(uid);
    await check(team.includes(uid))(db.doc('whs_rounds/one').get());
    const shared = db.doc('whs_rounds/two');
    await check(uid !== 'anonymous')(shared.get());
    const write = check(personal.includes(uid));
    await write(shared.update({ adjustedGross: 200 }));
    await write(shared.delete());
});

it('checks guest and proposed cards from an admin account', async () => {
    await seed({
        'guests/guest_one': { ownerUid: 'player', displayName: 'Guest' },
        'pending_rounds/one': { markerUid: 'other', playerUid: 'player', status: 'pending', adjustedGross: 85 },
    });
    const db = client('admin');
    const guest = db.doc('guests/guest_one');
    await assertSucceeds(guest.get());
    await assertFails(guest.update({ displayName: 'Pat' }));
    await assertFails(guest.delete());
    const card = db.doc('pending_rounds/one');
    await assertSucceeds(card.get());
    await assertFails(card.update({ status: 'approved' }));
    await assertFails(card.delete());
});

it.each(['player', 'admin'])('checks existing daily counters as %s', async uid => {
    const path = 'quotas/player/daily/2026-01-01';
    await seed({ [path]: { count: 3 } });
    const ref = client(uid).doc(path);
    await check(uid === 'player')(ref.get());
    await assertFails(ref.update({ count: 0 }));
    await assertFails(ref.delete());
});

it('checks individual and collection operations on invitations', async () => {
    const path = 'preapproved_emails/player@example.org';
    await seed({ [path]: { addedAt: 1 } });
    const withEmail = uid => env.authenticatedContext(uid, {
        email: `${uid}@example.org`, email_verified: true,
    }).firestore();
    const player = withEmail('player').doc(path);
    const admin = withEmail('admin');
    await assertSucceeds(player.get());
    await assertFails(player.update({ addedAt: 2 }));
    await assertFails(player.delete());
    await assertFails(admin.doc(path).get());
    await assertSucceeds(admin.collection('preapproved_emails').get());
    await assertSucceeds(admin.doc(path).update({ addedAt: 2 }));
    await assertSucceeds(admin.doc(path).delete());
});

it('checks a change of author on an existing hole plan', async () => {
    const path = 'users/player/holePlans/one';
    await seed({ [path]: { authorUid: 'player', line: [1, 2], note: '' } });
    const coach = client('assistant').doc(path);
    await assertFails(coach.update({ note: 'New line' }));
    await assertSucceeds(coach.update({ authorUid: 'assistant', note: 'x'.repeat(200) }));
    await assertFails(coach.update({ line: [1] }));
    await assertFails(client('pending').doc(path).update({ authorUid: 'pending' }));
    await assertFails(client('admin').doc(path).update({ authorUid: 'admin' }));
    await assertSucceeds(client('player').doc(path).update({ authorUid: 'player', note: 'Updated' }));
});

it('compares video metadata with the recording size and path format', async () => {
    const videos = client('player').collection('videos');
    const clip = { uid: 'player', path: 'videos/player/clip.mp4', bytes: 100 * 1024 * 1024 - 1 };
    for (const bytes of [0, '10', clip.bytes + 1]) {
        await assertFails(videos.add({ ...clip, bytes }));
    }
    await assertFails(videos.add({ ...clip, path: 'videos/player/round/clip.mp4' }));
    const ref = await assertSucceeds(videos.add(clip));
    await assertFails(client('assistant').doc(ref.path).delete());
    const admin = client('admin').doc(ref.path);
    await assertSucceeds(admin.get());
    await assertFails(admin.update({ bytes: 1 }));
    await assertSucceeds(admin.update({ annotations: [] }));
    await assertSucceeds(admin.delete());
});
