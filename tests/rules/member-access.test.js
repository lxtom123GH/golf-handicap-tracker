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
