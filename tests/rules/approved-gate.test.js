// @vitest-environment node
//
// THE APPROVED-ACCOUNT GATE — content writes need a real member.
//
// Firestore rules never checked users/{uid}.isApproved for content writes, so a
// just-registered (pending) account could create whs_rounds, spam pending cards
// to any player, and log shots, practice rounds, competitions, comp rounds,
// guests and video metadata. This file pins the gate: every content write named
// in the PR is denied to a pending account and to a legacy users doc with NO
// isApproved field (that lockout risk is documented in the PR body - someone
// with production access must count such users before this ships), and allowed
// to an approved account and to an admin. Registration itself (the users
// self-create, the preapproved-email auto-approval, profiles create) must keep
// working - that is tested here too.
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
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await db.doc('users/' + PENDING).set({ isApproved: false, email: 'p@test.local' });
        await db.doc('users/' + APPROVED).set({ isApproved: true });
        await db.doc('users/' + ADMIN).set({ isAdmin: true });
        await db.doc('users/' + LEGACY).set({ displayName: 'Legacy' });
    });
});

beforeEach(async () => { await testEnv.clearFirestore(); });
afterAll(async () => { await testEnv.cleanup(); });

const db = (uid) => testEnv.authenticatedContext(uid).firestore();

// Minimal payloads that satisfy each collection's other create conditions.
const probes = (uid) => ({
    'whs_rounds': () => ({ uid, course: 'Keperra', adjustedGross: 84, rating: 70.5, slope: 124 }),
    'pending_rounds': () => ({ markerUid: uid, playerUid: APPROVED, status: 'pending', adjustedGross: 84 }),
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
            if (coll === 'pending_rounds') await compSeed();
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
            if (coll === 'pending_rounds') await compSeed();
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

    it('allows an admin to create a round for another user', async () => {
        await assertSucceeds(db(ADMIN).collection('whs_rounds').add({
            uid: APPROVED, course: 'Keperra', adjustedGross: 84, rating: 70.5, slope: 124,
        }));
    });
});

describe('Registration paths still work', () => {
    it('a new account can create its own pending users doc', async () => {
        const uid = 'brandnew000000000000000000';
        await assertSucceeds(db(uid).collection('users').doc(uid).set({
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
