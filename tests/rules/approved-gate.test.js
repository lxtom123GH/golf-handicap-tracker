// @vitest-environment node
// Use otherwise valid payloads so a denied write tests the account gate.
// The same writes must still work for members and admins.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';

let testEnv;

const PENDING = 'pendinggate000000000000000';
const APPROVED = 'approvedgate00000000000000';
const ADMIN = 'admingate00000000000000000';
const LEGACY = 'legacygate0000000000000000';    // users doc without isApproved

beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: 'demo-golf-tracker',
        firestore: {
            rules: readFileSync(resolve(__dirname, '../../firestore.rules'), 'utf8'),
            host: '127.0.0.1',
            port: Number(process.env.EMU_FIRESTORE_PORT || 8080)
        },
    });
});

beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await db.doc('users/' + PENDING).set({ isApproved: false, email: 'p@test.local' });
        await db.doc('users/' + APPROVED).set({ isApproved: true });
        await db.doc('users/' + ADMIN).set({ isAdmin: true });
        await db.doc('users/' + LEGACY).set({ displayName: 'Legacy' });
    });
});

afterAll(async () => { await testEnv.cleanup(); });

const db = (uid) => testEnv.authenticatedContext(uid).firestore();

// Minimal payloads that satisfy each collection's other create conditions.
const probes = (uid) => ({
    'whs_rounds': () => ({ uid, course: 'Keperra', adjustedGross: 84, rating: 70.5, slope: 124 }),
    'pending_rounds': () => ({ markerUid: uid, playerUid: uid === APPROVED ? ADMIN : APPROVED, status: 'pending', adjustedGross: 84 }),
    'shots': () => ({ uid, hole: 1 }),
    'practice_rounds': () => ({ uid, course: 'Keperra' }),
    'competitions': () => ({ ownerId: uid, name: 'Cup', visibility: 'private', invitedUIDs: [] }),
    'videos': () => ({ uid, bytes: 1000, path: `videos/${uid}/v.mp4` }),
});

const compSeed = async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().collection('competitions').doc('c1')
            .set({ ownerId: APPROVED, visibility: 'public', invitedUIDs: [] });
    });
};

describe('A pending account is denied every content write', () => {
    for (const [coll, payload] of Object.entries(probes(PENDING))) {
        it(`denies ${coll} create`, async () => {
            await assertFails(db(PENDING).collection(coll).add(payload()));
        });
    }

    it('denies comp_rounds create', async () => {
        await compSeed();
        await assertFails(db(PENDING).collection('comp_rounds').add({ uid: PENDING, compId: 'c1', totalPoints: 1 }));
    });

    it('denies guest create and update', async () => {
        await assertFails(db(PENDING).collection('guests').doc('guest_x').set({ ownerUid: PENDING, displayName: 'Bro' }));
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().collection('guests').doc('guest_x').set({ ownerUid: PENDING, displayName: 'Bro' });
        });
        await assertFails(db(PENDING).collection('guests').doc('guest_x').update({ displayName: 'Renamed' }));
    });
});

describe('A legacy users doc with NO isApproved field is denied the same writes', () => {
    for (const [coll, payload] of Object.entries(probes(LEGACY))) {
        it(`denies ${coll} create`, async () => {
            await assertFails(db(LEGACY).collection(coll).add(payload()));
        });
    }

    it('denies comp_rounds create', async () => {
        await compSeed();
        await assertFails(db(LEGACY).collection('comp_rounds').add({ uid: LEGACY, compId: 'c1', totalPoints: 1 }));
    });

    it('denies guest create and update', async () => {
        await assertFails(db(LEGACY).collection('guests').doc('guest_y').set({ ownerUid: LEGACY, displayName: 'Bro' }));
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().collection('guests').doc('guest_y').set({ ownerUid: LEGACY, displayName: 'Bro' });
        });
        await assertFails(db(LEGACY).collection('guests').doc('guest_y').update({ displayName: 'Renamed' }));
    });
});

describe('Approved accounts and admins keep their content writes', () => {
    for (const [coll, payload] of Object.entries(probes(APPROVED))) {
        it(`allows ${coll} create`, async () => {
            await assertSucceeds(db(APPROVED).collection(coll).add(payload()));
        });
    }

    it('allows comp_rounds create for a participant row', async () => {
        await compSeed();
        await assertSucceeds(db(APPROVED).collection('comp_rounds').add({ uid: APPROVED, compId: 'c1', totalPoints: 3 }));
    });

    it('allows guest create and update', async () => {
        await assertSucceeds(db(APPROVED).collection('guests').doc('guest_ok').set({ ownerUid: APPROVED, displayName: 'Bro' }));
        await assertSucceeds(db(APPROVED).collection('guests').doc('guest_ok').update({ displayName: 'Renamed' }));
    });

    it('allows an admin without isApproved to create their own content', async () => {
        const client = db(ADMIN);
        for (const [coll, payload] of Object.entries(probes(ADMIN))) {
            await assertSucceeds(client.collection(coll).add(payload()));
        }
        await compSeed();
        await assertSucceeds(client.collection('comp_rounds').add({ uid: ADMIN, compId: 'c1' }));
        await assertSucceeds(client.doc('guests/guest_admin').set({ ownerUid: ADMIN, displayName: 'Guest' }));
    });

    it('allows an admin to create a round for another user', async () => {
        await assertSucceeds(db(ADMIN).collection('whs_rounds').add({
            uid: APPROVED, course: 'Keperra', adjustedGross: 84, rating: 70.5, slope: 124,
        }));
    });
});

it('denies content before the account document exists', async () => {
    const uid = 'unregistered';
    await assertFails(db(uid).collection('shots').add(probes(uid).shots()));
});

describe('Existing content also needs approval', () => {
    for (const uid of [PENDING, APPROVED, ADMIN]) {
        it(`checks edits and deletions for ${uid}`, async () => {
            const check = uid === PENDING ? assertFails : assertSucceeds;
            const client = db(uid);
            const records = {
                ...probes(uid),
                pending_rounds: { markerUid: LEGACY, playerUid: uid, status: 'pending' },
                comp_rounds: { uid, compId: 'c1' },
                guests: { ownerUid: uid, displayName: 'Old' },
            };
            await compSeed();
            for (const [coll, payload] of Object.entries(records)) {
                const path = coll + '/guest_existing';
                await testEnv.withSecurityRulesDisabled(ctx =>
                    ctx.firestore().doc(path).set(typeof payload === 'function' ? payload() : payload));
                const changes = {
                    pending_rounds: { status: 'declined' },
                    videos: { annotations: [] },
                    guests: { displayName: 'New' },
                };
                await check(client.doc(path).update(changes[coll] ?? { note: 'Edited' }));
                await check(client.doc(path).delete());
            }
        });
    }
});

describe('Member subcollections', () => {
    it('lets an admin revoke a legacy member without an approvalRevoked field', async () => {
        await assertSucceeds(db(ADMIN).doc(`users/${APPROVED}`)
            .update({ isApproved: false, approvalRevoked: true }));
    });

    it('lets a revoked player remove an accepted follower and withdraw social connections', async () => {
        const admin = db(ADMIN).doc(`users/${PENDING}`);
        await assertSucceeds(admin.update({ isApproved: true, approvalRevoked: false }));
        const player = db(PENDING);
        const follower = player.doc(`users/${PENDING}/followers/${APPROVED}`);
        await assertSucceeds(follower.set({ followerUid: APPROVED }));
        await assertSucceeds(db(APPROVED).doc(`users/${APPROVED}/following/${PENDING}`)
            .set({ followedUid: PENDING }));

        const request = player.doc(`users/${APPROVED}/followRequests/${PENDING}`);
        await assertSucceeds(request.set({ requesterUid: PENDING }));
        await assertSucceeds(db(APPROVED).doc(`users/${APPROVED}/followers/${PENDING}`)
            .set({ followerUid: PENDING }));
        const following = player.doc(`users/${PENDING}/following/${APPROVED}`);
        await assertSucceeds(following.set({ followedUid: APPROVED }));

        await assertSucceeds(admin.update({ isApproved: false, approvalRevoked: true }));
        await assertSucceeds(follower.delete());
        await assertSucceeds(request.delete());
        await assertSucceeds(following.delete());
    });

    for (const uid of [PENDING, APPROVED, ADMIN]) {
        it(`checks plans, private history and social requests for ${uid}`, async () => {
            const check = uid === PENDING ? assertFails : assertSucceeds;
            const client = db(uid);
            await check(client.doc(`users/${uid}/practice_plans/x`).set({ goal: 'Putting' }));
            await check(client.doc(`users/${uid}/private/handicap`).set({ indexHistory: [] }));
            await check(client.doc(`users/${uid}/holePlans/x`).set({ authorUid: uid, line: [1, 2], note: '' }));
            await check(client.doc(`users/${LEGACY}/followRequests/${uid}`).set({ requesterUid: uid }));
        });
    }
});

describe('Registration paths still work', () => {
    it('a new account can create its own pending users doc', async () => {
        const uid = 'brandnew000000000000000000';
        await assertSucceeds(testEnv.authenticatedContext(uid, { email: 'n@test.local' }).firestore().doc('users/' + uid).set({
            uid, email: 'n@test.local', displayName: 'New', isApproved: false,
            isAdmin: false, isCoach: false, coaches: [], authProvider: 'password',
        }));
    });

    it('a preapproved verified email can still auto-approve itself', async () => {
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().collection('preapproved_emails').doc('invited@test.local').set({ addedAt: 1 });
        });
        const ctx = testEnv.authenticatedContext('invited000000000000000000', {
            email: 'invited@test.local',
            email_verified: true,
        });
        const ref = ctx.firestore().collection('users').doc('invited000000000000000000');
        await assertSucceeds(ref.set({
            uid: 'invited000000000000000000', email: 'invited@test.local',
            displayName: 'Invited', isApproved: true, isAdmin: false, isCoach: false,
            coaches: [], authProvider: 'password',
        }));
    });

    it('a pending account can still create a bare profile projection', async () => {
        // profiles create stays open to the owner (flags unset); approved-only
        // READS are unchanged - this only proves registration is not blocked.
        await assertSucceeds(db(PENDING).collection('profiles').doc(PENDING).set({
            displayName: 'Pending Person',
        }));
    });
});
