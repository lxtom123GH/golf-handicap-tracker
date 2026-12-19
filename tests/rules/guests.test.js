// @vitest-environment node
//
// GUEST GOLFERS — the security rules.
//
// The product problem: you play with your dad and your brothers, they have no
// club membership and no account, and you want their cards to build a handicap.
// The obvious implementation — let a marker write a round whose uid is not
// theirs — hands every authenticated user the ability to write into anyone's
// handicap record. In a handicap system the record IS the product, so that
// cannot be the answer.
//
// A guest is a separate identity that YOU own. "Write a round for someone else"
// becomes "write a round for a player who belongs to me", which is checkable.
//
// Most of this file is the attacks, not the happy path. The one that matters
// most is `guests/<victim-uid>`: without the "guest_" prefix requirement anyone
// could create a guest document named after a real golfer, declare themselves
// its owner, and write rounds into that golfer's index. Firebase Auth uids are
// 28-character alphanumerics and never contain an underscore, so the prefix is
// what makes a guest id incapable of naming a real account.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';

let testEnv;

const HOST = 'hostuser000000000000000000';   // 26+ chars, no underscore: a real uid shape
const OTHER = 'otheruser00000000000000000';
const VICTIM = 'victimuser0000000000000000';
const GUEST = 'guest_brother_1';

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
        // Content writes now need an approved account; these are all approved.
        await db.doc('users/' + HOST).set({ isApproved: true });
        await db.doc('users/' + OTHER).set({ isApproved: true });
        await db.doc('users/' + VICTIM).set({ isApproved: true });
    });
});

afterAll(async () => { await testEnv.cleanup(); });

const db = (uid) => testEnv.authenticatedContext(uid).firestore();

/** Seed a guest owned by HOST, bypassing rules. */
async function seedGuest(guestId = GUEST, ownerUid = HOST) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().collection('guests').doc(guestId)
            .set({ ownerUid, displayName: 'Brother' });
    });
}

const round = (uid, extra = {}) => ({
    uid,
    course: 'Keperra',
    adjustedGross: 84,
    rating: 70.5,
    slope: 124,
    holesPlayed: 18,
    date: new Date(),
    ...extra,
});

describe('Guest golfers — creating the guest record', () => {
    it('lets a host create a guest they own', async () => {
        await assertSucceeds(
            db(HOST).collection('guests').doc(GUEST)
                .set({ ownerUid: HOST, displayName: 'Brother' })
        );
    });

    it('refuses a guest that names somebody else as owner', async () => {
        await assertFails(
            db(HOST).collection('guests').doc(GUEST)
                .set({ ownerUid: OTHER, displayName: 'Brother' })
        );
    });

    it('REFUSES a guest id that could name a real account', async () => {
        // The attack: create guests/<victim uid>, declare yourself the owner,
        // then write rounds under the victim's uid. The prefix closes it.
        await assertFails(
            db(HOST).collection('guests').doc(VICTIM)
                .set({ ownerUid: HOST, displayName: 'Not really a guest' })
        );
    });

    it('refuses a guest with no name, or an absurd one', async () => {
        await assertFails(
            db(HOST).collection('guests').doc(GUEST).set({ ownerUid: HOST, displayName: '' })
        );
        await assertFails(
            db(HOST).collection('guests').doc(GUEST)
                .set({ ownerUid: HOST, displayName: 'x'.repeat(61) })
        );
    });

    it('refuses an unauthenticated caller', async () => {
        const anon = testEnv.unauthenticatedContext().firestore();
        await assertFails(
            anon.collection('guests').doc(GUEST).set({ ownerUid: HOST, displayName: 'B' })
        );
    });

    it('lets the owner read and rename their guest, and nobody else read it', async () => {
        await seedGuest();
        await assertSucceeds(db(HOST).collection('guests').doc(GUEST).get());
        await assertSucceeds(
            db(HOST).collection('guests').doc(GUEST)
                .update({ displayName: 'Younger brother' })
        );
        await assertFails(db(OTHER).collection('guests').doc(GUEST).get());
    });

    it('refuses handing a guest to somebody else', async () => {
        await seedGuest();
        await assertFails(
            db(HOST).collection('guests').doc(GUEST).update({ ownerUid: OTHER })
        );
    });

    it('lets the owner delete their guest', async () => {
        await seedGuest();
        await assertSucceeds(db(HOST).collection('guests').doc(GUEST).delete());
    });
});

describe('Guest golfers — logging their rounds', () => {
    it.each([
        { visibility: 'private', guestOwnerUid: HOST },
        { visibility: 'public', guestOwnerUid: HOST, attestedBy: HOST },
        { visibility: 'public', attestedBy: HOST },
    ])('ignores legacy marker-supplied grants on a registered player’s round (%j)', async fields => {
        await testEnv.withSecurityRulesDisabled(async ctx => {
            await ctx.firestore().doc('whs_rounds/legacy').set(round(VICTIM, fields));
        });
        const forged = db(HOST).doc('whs_rounds/legacy');
        await assertFails(forged.get());
        await assertFails(db(HOST).collection('whs_rounds').where('guestOwnerUid', '==', HOST).get());
        await assertFails(forged.update({ notCounting: true }));
        await assertFails(forged.delete());
        const own = db(VICTIM).doc('whs_rounds/legacy');
        await assertSucceeds(own.get());
        await assertSucceeds(own.update({ notCounting: true }));
        await assertSucceeds(own.delete());
    });

    it('prevents attaching a guest grant to a registered player on create or update', async () => {
        const own = db(VICTIM).doc('whs_rounds/mine');
        await assertFails(own.set(round(VICTIM, { guestOwnerUid: HOST })));
        await assertSucceeds(own.set(round(VICTIM, { visibility: 'public' })));
        await assertSucceeds(db(OTHER).doc('whs_rounds/mine').get());
        await assertFails(own.update({ guestOwnerUid: HOST }));
    });

    it('lets the host log a round for a guest they own', async () => {
        await seedGuest();
        await assertSucceeds(
            db(HOST).collection('whs_rounds').add(round(GUEST, { guestOwnerUid: HOST }))
        );
    });

    it('refuses a guest round from somebody who does not own the guest', async () => {
        await seedGuest();                       // owned by HOST
        await assertFails(
            db(OTHER).collection('whs_rounds').add(round(GUEST, { guestOwnerUid: OTHER }))
        );
    });

    it('refuses a guest round that claims an owner it does not have', async () => {
        await seedGuest();
        await assertFails(
            db(OTHER).collection('whs_rounds').add(round(GUEST, { guestOwnerUid: HOST }))
        );
    });

    it('refuses a round for a guest that does not exist', async () => {
        await assertFails(
            db(HOST).collection('whs_rounds').add(round('guest_invented', { guestOwnerUid: HOST }))
        );
    });

    it('STILL refuses writing into a real golfer\'s record', async () => {
        // The original defect this whole design exists to avoid. Claiming the
        // guest-owner field must not buy you a write against a real uid.
        await assertFails(
            db(HOST).collection('whs_rounds').add(round(VICTIM, { guestOwnerUid: HOST }))
        );
        await assertFails(
            db(HOST).collection('whs_rounds').add(round(VICTIM))
        );
    });

    it('still applies the plausibility guard to a guest round', async () => {
        await seedGuest();
        await assertFails(
            db(HOST).collection('whs_rounds')
                .add(round(GUEST, { guestOwnerUid: HOST, adjustedGross: 900 }))
        );
        await assertFails(
            db(HOST).collection('whs_rounds')
                .add(round(GUEST, { guestOwnerUid: HOST, adjustedGross: 'eighty' }))
        );
    });

    it('lets the host list rounds for their guest', async () => {
        await seedGuest();
        const ref = await db(HOST).collection('whs_rounds').add(round(GUEST, { guestOwnerUid: HOST }));
        // A re-registered guest id can span hosts. Firestore must be able
        // to prove ownership for every result from the query constraints.
        const rounds = db(HOST).collection('whs_rounds').where('uid', '==', GUEST);
        await assertFails(rounds.get());
        const snap = await assertSucceeds(rounds.where('guestOwnerUid', '==', HOST).get());
        expect(snap.docs.map(d => d.id)).toEqual([ref.id]);
    });

    it('lets the host read back and correct their guest\'s rounds', async () => {
        await seedGuest();
        let id;
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const ref = await ctx.firestore().collection('whs_rounds')
                .add(round(GUEST, { guestOwnerUid: HOST }));
            id = ref.id;
        });
        await assertSucceeds(db(HOST).collection('whs_rounds').doc(id).get());
        await assertSucceeds(
            db(HOST).collection('whs_rounds').doc(id).update({ adjustedGross: 85 })
        );
        await assertSucceeds(db(HOST).collection('whs_rounds').doc(id).delete());
    });

    it('does not let anyone else read the guest\'s rounds', async () => {
        await seedGuest();
        let id;
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            const ref = await ctx.firestore().collection('whs_rounds')
                .add(round(GUEST, { guestOwnerUid: HOST }));
            id = ref.id;
        });
        await assertFails(db(OTHER).collection('whs_rounds').doc(id).get());
    });

    it('requires a verified guest for creation with guest ownership metadata', async () => {
        await assertFails(db(HOST).collection('whs_rounds').add(round(HOST, { guestOwnerUid: OTHER })));
    });

    it('keeps guest ownership immutable when correcting a round', async () => {
        const ref = await db(HOST).collection('whs_rounds').add(round(HOST));
        await assertFails(ref.update({ guestOwnerUid: OTHER }));
    });

    it.each(['get', 'update', 'delete'])('denies guest %s access on a legacy player record', async (op) => {
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().collection('whs_rounds').doc('legacy')
                .set(round(VICTIM, { guestOwnerUid: HOST, visibility: 'private' }));
        });
        const ref = db(HOST).collection('whs_rounds').doc('legacy');
        await assertFails(op === 'update' ? ref.update({ adjustedGross: 84 }) : ref[op]());
    });

    it('keeps the historical owner in charge of a removed guest\'s rounds', async () => {
        // deleteGuest (src/guests.js) deliberately keeps the rounds; the rules
        // must not orphan them. guestOwnerUid can only ever name the account
        // that created the round, so a deleted guest document cannot hand the
        // round to a different account.
        await seedGuest();
        const ref = await db(HOST).collection('whs_rounds').add(round(GUEST, { guestOwnerUid: HOST }));
        await db(HOST).doc(`guests/${GUEST}`).delete();
        await assertSucceeds(ref.get());
        await assertSucceeds(ref.update({ adjustedGross: 85 }));
        await assertSucceeds(ref.delete());
    });

    it('keeps the historical owner in charge even when the guest id is re-registered', async () => {
        // Another account re-creates guests/<id> after the removal; the live
        // guest document must not decide who may still touch the old rounds.
        await seedGuest();
        const id = db(HOST).collection('whs_rounds').doc().id;
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().collection('whs_rounds').doc(id)
                .set(round(GUEST, { guestOwnerUid: HOST }));
        });
        await db(HOST).doc(`guests/${GUEST}`).delete();
        await db(OTHER).doc(`guests/${GUEST}`).set({ ownerUid: OTHER, displayName: 'Reborn' });
        const orphan = db(HOST).collection('whs_rounds').doc(id);
        await assertSucceeds(orphan.get());
        await assertSucceeds(orphan.update({ adjustedGross: 86 }));
        await assertSucceeds(orphan.delete());
    });

    it('still refuses a removed guest\'s round to any other account', async () => {
        // guestOwnerUid can only ever name the round's creator, so another
        // account - even one that re-registers the freed guest id - cannot
        // read, update or delete the historical rounds.
        await seedGuest();
        const id = db(HOST).collection('whs_rounds').doc().id;
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().collection('whs_rounds').doc(id)
                .set(round(GUEST, { guestOwnerUid: HOST }));
        });
        await db(HOST).doc(`guests/${GUEST}`).delete();
        await db(OTHER).doc(`guests/${GUEST}`).set({ ownerUid: OTHER, displayName: 'Reborn' });
        await assertFails(db(OTHER).collection('whs_rounds')
            .where('uid', '==', GUEST).where('guestOwnerUid', '==', HOST).get());
        const stolen = db(OTHER).collection('whs_rounds').doc(id);
        await assertFails(stolen.get());
        await assertFails(stolen.update({ adjustedGross: 85 }));
        await assertFails(stolen.delete());
    });

    it('the host\'s OWN round still works exactly as before', async () => {
        // The regression guard: adding a route must not disturb the one that
        // every existing save depends on.
        await assertSucceeds(db(HOST).collection('whs_rounds').add(round(HOST)));
        await assertFails(db(HOST).collection('whs_rounds').add(round(OTHER)));
    });
});
