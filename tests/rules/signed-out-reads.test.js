// @vitest-environment node
// These four reads are open to any signed-in player, so isAuthenticated() is
// the only thing keeping signed-out visitors out. Every other read also needs
// a value from request.auth and fails without it.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';

let env;

beforeAll(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-golf-tracker',
        firestore: {
            host: '127.0.0.1', port: Number(process.env.EMU_FIRESTORE_PORT || 8080),
            rules: readFileSync('firestore.rules', 'utf8'),
        },
    });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
        await db.doc('users/member').set({ isApproved: true });
        await db.doc('users/owner').set({ isApproved: true });
        await db.doc('global_drills/drill').set({ steps: ['A'] });
        await db.doc('competitions/open').set({ name: 'Open', ownerId: 'owner', visibility: 'public', invitedUIDs: [] });
        await db.doc('comp_rounds/row').set({ uid: 'owner', compId: 'open', totalPoints: 30 });
        await db.doc('whs_rounds/round').set({ uid: 'owner', visibility: 'public', adjustedGross: 90 });
    });
}, 20_000);

afterAll(async () => { await env?.cleanup(); });

describe.each([
    ['global_drills/drill'],
    ['competitions/open'],
    ['comp_rounds/row'],
    ['whs_rounds/round'],
])('%s', (path) => {
    it('is readable by an unrelated signed-in player', async () => {
        await assertSucceeds(env.authenticatedContext('member').firestore().doc(path).get());
    });

    it('is refused to a signed-out visitor', async () => {
        await assertFails(env.unauthenticatedContext().firestore().doc(path).get());
    });
});

it.each([
    ['global_drills', null],
    ['competitions', ['visibility', '==', 'public']],
    ['comp_rounds', ['compId', '==', 'open']],
    ['whs_rounds', ['visibility', '==', 'public']],
])('refuses a signed-out list of %s', async (name, filter) => {
    const list = (context) => {
        const ref = context.firestore().collection(name);
        return (filter ? ref.where(...filter) : ref).get();
    };
    await assertSucceeds(list(env.authenticatedContext('member')));
    await assertFails(list(env.unauthenticatedContext()));
});
