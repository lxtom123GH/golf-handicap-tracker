// @vitest-environment node
//
// MARKER-ATTESTED CARDS — the security rules.
//
// One player marks the card for the fourball; each player signs their own. The
// design exists so that `whs_rounds` NEVER has to allow a write for somebody
// else: approving writes the round under the approver's own credentials, and a
// pending card is a proposal carrying no handicap weight until then.
//
// So the tests that matter are about who may turn a proposal into a record. The
// single most important one is that a MARKER CANNOT APPROVE THEIR OWN PROPOSAL —
// without that, "attestation" is just a two-step way of writing into someone
// else's handicap record, and the whole design is theatre.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { vi } from 'vitest';
import { serverTimestamp } from 'firebase/firestore';
import { approve, listPendingForMe } from '../../src/pending-rounds.js';

// Exercise the app's actual transaction using the player's emulator credentials.
vi.mock('../../src/firebase-config.js', () => ({
    get db() { return playerDb; },
    auth: { currentUser: { get uid() { return PLAYER; } } },
}));

let testEnv;
let playerDb;

const MARKER = 'markeruser0000000000000000';
const PLAYER = 'playeruser0000000000000000';
const STRANGER = 'stranger00000000000000000';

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
    // Marking cards and writing rounds are approved-account actions.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await db.doc('users/' + MARKER).set({ isApproved: true });
        await db.doc('users/' + STRANGER).set({ isApproved: true });
        await db.doc('users/' + PLAYER).set({ isApproved: true });
    });
});
afterAll(async () => { await testEnv.cleanup(); });

const db = (uid) => testEnv.authenticatedContext(uid).firestore();

const card = (extra = {}) => ({
    uid: PLAYER,
    playerUid: PLAYER,
    playerName: 'Dad',
    markerUid: MARKER,
    markerName: 'Alex',
    status: 'pending',
    course: 'Keperra',
    adjustedGross: 84,
    rating: 70.5,
    slope: 124,
    holesPlayed: 18,
    ...extra,
});

async function seedPending(id = 'p1', extra = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().collection('pending_rounds').doc(id).set(card(extra));
    });
}

describe('Proposing a card', () => {
    it('lets a marker propose a card to another player', async () => {
        await assertSucceeds(db(MARKER).collection('pending_rounds').add(card()));
    });

    it('refuses a proposal that names somebody else as the marker', async () => {
        await assertFails(
            db(STRANGER).collection('pending_rounds').add(card())      // markerUid is MARKER
        );
    });

    it('refuses a card proposed to yourself', async () => {
        // Your own round is written directly; a self-proposal is a card you
        // would have to sign twice, and it would muddy the audit trail.
        await assertFails(
            db(MARKER).collection('pending_rounds').add(card({ playerUid: MARKER }))
        );
    });

    it('refuses a proposal that arrives already approved', async () => {
        await assertFails(
            db(MARKER).collection('pending_rounds').add(card({ status: 'approved' }))
        );
    });

    it('applies the same plausibility guard as a real round', async () => {
        await assertFails(
            db(MARKER).collection('pending_rounds').add(card({ adjustedGross: 900 }))
        );
        await assertFails(
            db(MARKER).collection('pending_rounds').add(card({ adjustedGross: 'eighty' }))
        );
    });
});

describe('Signing a card — who decides', () => {
    it('lets the player approve their own card', async () => {
        await seedPending();
        await assertSucceeds(
            db(PLAYER).collection('pending_rounds').doc('p1').update({ status: 'approved' })
        );
    });

    it('lets the player decline it', async () => {
        await seedPending();
        await assertSucceeds(
            db(PLAYER).collection('pending_rounds').doc('p1').update({ status: 'declined' })
        );
    });

    it('keeps the score fixed while signing and the decision final', async () => {
        await seedPending();
        const ref = db(PLAYER).doc('pending_rounds/p1');
        await assertFails(ref.update({ status: 'approved', adjustedGross: 91 }));
        await assertSucceeds(ref.update({ status: 'approved' }));
        await assertFails(ref.update({ status: 'declined' }));
    });

    it('REFUSES the marker approving their own proposal', async () => {
        // The test this whole design exists for. If a marker can sign the card
        // they wrote, "attestation" is a two-step way of writing into someone
        // else's handicap record.
        await seedPending();
        await assertFails(
            db(MARKER).collection('pending_rounds').doc('p1').update({ status: 'approved' })
        );
    });

    it('refuses a stranger approving it', async () => {
        await seedPending();
        await assertFails(
            db(STRANGER).collection('pending_rounds').doc('p1').update({ status: 'approved' })
        );
    });

    it('refuses reassigning a card to a different player while signing it', async () => {
        await seedPending();
        await assertFails(
            db(PLAYER).collection('pending_rounds').doc('p1')
                .update({ status: 'approved', playerUid: STRANGER })
        );
    });

    it('refuses rewriting who marked it', async () => {
        await seedPending();
        await assertFails(
            db(PLAYER).collection('pending_rounds').doc('p1')
                .update({ status: 'approved', markerUid: PLAYER })
        );
    });

    it('refuses a status that is neither approved nor declined', async () => {
        await seedPending();
        await assertFails(
            db(PLAYER).collection('pending_rounds').doc('p1').update({ status: 'whatever' })
        );
    });
});

describe('Atomic approval and retries', () => {
    const path = `whs_rounds/attested_${PLAYER}_p1`;
    beforeEach(() => { playerDb = db(PLAYER); });

    function signedRound(extra = {}) {
        const { playerUid, playerName, markerUid, markerName, status, ...score } = card(extra);
        return {
            ...score, attestedBy: markerUid, attestedByName: markerName, approvedAt: serverTimestamp(),
            pendingId: 'p1', visibility: 'private',
        };
    }

    function signWith(round) {
        const batch = playerDb.batch();
        batch.set(playerDb.doc(path), round);
        batch.update(playerDb.doc('pending_rounds/p1'), { status: 'approved' });
        return batch.commit();
    }

    it('requires a matching approval in the same commit, even for the player', async () => {
        await seedPending();
        await assertFails(playerDb.doc(path).set(signedRound()));
        await assertFails(signWith(signedRound({ adjustedGross: 91 })));
        expect((await playerDb.doc('pending_rounds/p1').get()).data().status).toBe('pending');
        expect((await playerDb.collection('whs_rounds').where('uid', '==', PLAYER).get()).empty).toBe(true);
        await assertSucceeds(signWith(signedRound()));
    });

    it.each([
        ['rating', 72], ['slope', 113], ['holesPlayed', 9], ['course', 'Elsewhere'],
        ['date', new Date('2026-01-02')], ['holeScores', [{ gross: 5 }]],
    ])('refuses to attest a different %s even with the same gross score', async (field, value) => {
        const original = { date: new Date('2026-01-01'), holeScores: [{ gross: 4 }] };
        await seedPending('p1', original);
        await assertFails(signWith(signedRound({ ...original, [field]: value })));
        expect((await playerDb.doc('pending_rounds/p1').get()).data().status).toBe('pending');
        await assertSucceeds(signWith(signedRound(original)));
    });

    it('preserves missing fields on older cards and rejects omitted or added values', async () => {
        await seedPending();
        const { slope, ...withoutSlope } = signedRound();
        await assertFails(signWith(withoutSlope));
        await assertFails(signWith(signedRound({ date: null })));
        await approve((await listPendingForMe())[0]);
        const saved = (await playerDb.doc(path).get()).data();
        expect(saved.slope).toBe(slope);
        expect(saved).not.toHaveProperty('date');
    });

    it('ignores a private round owned by someone else at the legacy ID', async () => {
        await seedPending();
        const legacyPath = `whs_rounds/p1_${PLAYER}`;
        const other = db(STRANGER).doc(legacyPath);
        const privateRound = { uid: STRANGER, adjustedGross: 90, visibility: 'private' };
        await other.set(privateRound);
        await assertFails(playerDb.doc(legacyPath).get());
        await assertFails(playerDb.doc(path).get()); // No direct reads of missing rounds.
        await approve((await listPendingForMe())[0]);
        expect((await playerDb.doc(path).get()).data()).toMatchObject({ uid: PLAYER, adjustedGross: 84 });
        expect((await other.get()).data()).toEqual(privateRound);
    });

    it('saves a private card once and protects it when the marker reuses the ID', async () => {
        const proposal = db(MARKER).doc('pending_rounds/p1');
        await seedPending('p1', { guestOwnerUid: MARKER, visibility: 'public', date: new Date() });
        await approve((await listPendingForMe())[0]);
        expect((await proposal.get()).data().status).toBe('approved');
        const ref = playerDb.doc(path);
        const first = (await ref.get()).data();
        expect(first).toMatchObject({ uid: PLAYER, adjustedGross: 84, attestedBy: MARKER, visibility: 'private' });
        expect(first).not.toHaveProperty('guestOwnerUid');
        await assertFails(db(MARKER).doc(path).get());

        await proposal.delete();
        await proposal.set(card({ adjustedGross: 91 }));
        await expect(approve((await listPendingForMe())[0])).rejects.toThrow(/different round/i);
        await assertFails(ref.set({ ...first, adjustedGross: 91, approvedAt: serverTimestamp() }));
        await assertFails(ref.update({ adjustedGross: 91 }));
        expect((await ref.get()).data()).toEqual(first);
        expect((await proposal.get()).data().status).toBe('pending');
        await assertSucceeds(ref.update({ notCounting: true }));
    });

    it('finishes a pre-upgrade partial approval without duplicating or changing the original', async () => {
        await seedPending();
        await testEnv.withSecurityRulesDisabled(async ctx => {
            const { playerUid, playerName, markerUid, markerName, status, ...score } = card();
            await ctx.firestore().doc(`whs_rounds/p1_${PLAYER}`).set({
                ...score, attestedBy: markerUid, attestedByName: markerName, approvedAt: new Date(),
            });
        });
        await approve((await listPendingForMe())[0]);
        const rounds = await playerDb.collection('whs_rounds').where('uid', '==', PLAYER).get();
        expect(rounds.docs.map(d => d.id)).toEqual([`p1_${PLAYER}`]);
        expect((await playerDb.doc('pending_rounds/p1').get()).data().status).toBe('approved');
    });
});

describe('Seeing a card', () => {
    it('is visible to the player and to the marker, and to nobody else', async () => {
        await seedPending();
        await assertSucceeds(db(PLAYER).collection('pending_rounds').doc('p1').get());
        // The marker needs to know whether it was accepted.
        await assertSucceeds(db(MARKER).collection('pending_rounds').doc('p1').get());
        await assertFails(db(STRANGER).collection('pending_rounds').doc('p1').get());
    });

    it('can be cleared away by either party once settled', async () => {
        await seedPending('p1');
        await seedPending('p2');
        await assertSucceeds(db(PLAYER).collection('pending_rounds').doc('p1').delete());
        await assertSucceeds(db(MARKER).collection('pending_rounds').doc('p2').delete());
    });

    it('cannot be deleted by a stranger', async () => {
        await seedPending();
        await assertFails(db(STRANGER).collection('pending_rounds').doc('p1').delete());
    });
});

describe('The handicap record itself is untouched by any of this', () => {
    it('a marker still cannot write the player\'s round directly', async () => {
        // The whole point: pending_rounds exists so whs_rounds never has to
        // allow this. If this ever starts passing, the design has been undone.
        await assertFails(
            db(MARKER).collection('whs_rounds').add({
                uid: PLAYER, course: 'Keperra', adjustedGross: 84,
                rating: 70.5, slope: 124, holesPlayed: 18, date: new Date(),
            })
        );
    });

    it('the player writing their OWN round still works', async () => {
        await assertSucceeds(
            db(PLAYER).collection('whs_rounds').add({
                uid: PLAYER, course: 'Keperra', adjustedGross: 84,
                rating: 70.5, slope: 124, holesPlayed: 18, date: new Date(),
            })
        );
    });

    it('refuses a marker reserving another player\'s attested round id', async () => {
        await assertFails(db(MARKER).doc(`whs_rounds/attested_${PLAYER}_x`).set({
            uid: MARKER, adjustedGross: 84,
        }));
    });

    it('requires approval for the player’s attested round', async () => {
        await assertFails(db(PLAYER).doc(`whs_rounds/attested_${PLAYER}_x`).set({
            uid: PLAYER, adjustedGross: 84, attestedBy: MARKER,
        }));
    });

    it('refuses re-attesting OVER an existing round when a marker reuses a proposal id', async () => {
        // A marker may delete an approved proposal and recreate it under the
        // same document id with different scores. The player approving that
        // replacement must not overwrite the round they already signed:
        // approvedAt only ever changes on a create, never an update.
        const destination = `attested_${PLAYER}_p1`;
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await ctx.firestore().collection('pending_rounds').doc('p1').set(card());
            await ctx.firestore().doc(`whs_rounds/${destination}`).set({
                uid: PLAYER, course: 'Keperra', adjustedGross: 84, rating: 70.5,
                slope: 124, holesPlayed: 18, visibility: 'private',
                attestedBy: MARKER, attestedByName: 'Alex',
                approvedAt: new Date('2026-12-01'),
            });
        });
        const overwrite = db(PLAYER).doc(`whs_rounds/${destination}`);
        await assertFails(overwrite.set({
            uid: PLAYER, course: 'Keperra', adjustedGross: 91, rating: 70.5,
            slope: 124, holesPlayed: 18, visibility: 'private',
            attestedBy: MARKER, attestedByName: 'Alex', approvedAt: new Date(),
        }));
        // Counting preferences remain editable on an older signed round.
        await assertSucceeds(overwrite.update({ notCounting: true }));
        await assertFails(overwrite.update({ adjustedGross: 85 }));
    });
});

describe('A settled card stays settled (issue #194, hole a)', () => {
    it('refuses flipping an approved card back to declined, or re-approving it', async () => {
        // The whs round written at approval keeps counting; the marker must
        // still be able to see their card was accepted.
        await seedPending();
        await assertSucceeds(
            db(PLAYER).collection('pending_rounds').doc('p1').update({ status: 'approved' })
        );
        await assertFails(
            db(PLAYER).collection('pending_rounds').doc('p1').update({ status: 'declined' })
        );
        await assertFails(
            db(PLAYER).collection('pending_rounds').doc('p1').update({ status: 'approved' })
        );
    });

    it('refuses rewriting the card while signing it', async () => {
        await seedPending();
        await assertFails(
            db(PLAYER).collection('pending_rounds').doc('p1')
                .update({ status: 'approved', adjustedGross: 70 })
        );
    });
});

describe('A proposal carries no access grants (issue #194, hole b)', () => {
    // No client write path sends these: the on-course card writer's payload
    // (src/oncourse.js) holds scoring fields only. Ownership, visibility and
    // document identity are decided by the approver and the rules at signing.
    it.each([
        ['guestOwnerUid', MARKER],
        ['visibility', 'public'],
        ['roundId', 'round_123'],
    ])('refuses a proposal carrying %s', async (field, value) => {
        await assertFails(db(MARKER).collection('pending_rounds').add(card({ [field]: value })));
    });

    it.each([
        ['guestOwnerUid', MARKER],
        ['visibility', 'public'],
    ])('refuses %s even on an otherwise plausible card', async (field, value) => {
        await assertFails(
            db(MARKER).collection('pending_rounds').add(card({
                [field]: value, rating: 70.5, slope: 124, holesPlayed: 18,
            }))
        );
    });
});
