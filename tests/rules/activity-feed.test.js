// @vitest-environment node
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';

let env;
let db;
let dom;
vi.mock('../../src/firebase-config.js', () => ({ get db() { return db; } }));
// Real reads against the emulator, with a hook to delay or fail one.
const server = vi.hoisted(() => ({ reads: 0, after: null }));
vi.mock('firebase/firestore', async (importOriginal) => {
    const real = await importOriginal();
    return { ...real, getDocsFromServer: async (q) => {
        server.reads++;
        const { after } = server;
        const result = await real.getDocsFromServer(q);
        if (after) await after();
        return result;
    } };
});
vi.mock('../../src/state.js', () => ({ AppState: { currentUser: { uid: 'alice' } } }));

beforeAll(async () => {
    env = await initializeTestEnvironment({
        projectId: 'demo-golf-tracker',
        firestore: {
            host: '127.0.0.1', port: Number(process.env.EMU_FIRESTORE_PORT),
            rules: readFileSync('firestore.rules', 'utf8'),
        },
    });
    dom = new JSDOM('<div id="feed-activity-list"></div>');
    vi.stubGlobal('document', dom.window.document);
    vi.stubGlobal('window', dom.window);
    await import('../../src/social.js');
}, 20_000);

afterAll(async () => {
    dom?.window.close();
    vi.unstubAllGlobals();
    await env?.cleanup();
});

const list = () => document.getElementById('feed-activity-list');
const names = () => [...list().querySelectorAll('strong')].map(el => el.textContent)
    .filter(name => name.startsWith('Round'));
const expected = Array.from({ length: 22 }, (_, i) => 'Round ' + String(21 - i).padStart(2, '0'));

beforeEach(async () => {
    server.after = null;
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async ctx => {
        const seed = ctx.firestore();
        const batch = seed.batch();
        batch.set(seed.doc('users/alice'), { isAdmin: false, isApproved: true });
        for (const uid of ['bob', 'carol', 'revoked']) {
            batch.set(seed.doc(`users/alice/following/${uid}`), { followedUid: uid });
            if (uid !== 'revoked') batch.set(seed.doc(`users/${uid}/followers/alice`), { acceptedAt: 'today' });
        }
        for (let i = 0; i < 22; i++) {
            const name = 'Round ' + String(i).padStart(2, '0');
            // Equal times span the page boundary. Firestore breaks ties by document ID.
            batch.set(seed.doc('feed/' + name), { actorUid: i % 2 ? 'bob' : 'carol',
                recipientUid: 'alice', courseName: name, createdAt: new Date(1000 * Math.floor(i / 4)) });
        }
        for (const [actorUid, recipientUid] of [['revoked', 'alice'], ['bob', 'someone-else']]) {
            batch.set(seed.collection('feed').doc(), { actorUid, recipientUid, courseName: 'Excluded', createdAt: new Date() });
        }
        await batch.commit();
    });
    db = env.authenticatedContext('alice').firestore();
    await window.refreshSocialFeed();
});

it('pages accepted players together in order and omits a revoked player', async () => {
    expect(names()).toEqual(expected.slice(0, 20));
    const more = list().querySelector('button');
    server.reads = 0;
    more.click();
    expect(more.disabled).toBe(true);
    more.click();
    await vi.waitFor(() => expect(names()).toEqual(expected));
    expect(server.reads).toBe(4); // one page: the following list, then three players
    expect(list().textContent).not.toContain('Excluded');
    expect(list().querySelector('button')).toBeNull();
});

it.each(['arrives', 'fails'])('ignores an older page that %s after a refresh', async (outcome) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    let finished = 0;
    server.after = async () => {
        await held;
        finished++;
        if (outcome === 'fails') throw new Error('network lost');
    };
    list().querySelector('button').click();
    await vi.waitFor(() => expect(server.reads).toBeGreaterThan(0));
    server.after = null;
    await window.refreshSocialFeed();
    expect(names()).toEqual(expected.slice(0, 20));
    release();
    await vi.waitFor(() => expect(finished).toBeGreaterThan(0));
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(names()).toEqual(expected.slice(0, 20));
    expect(list().querySelector('button').disabled).toBe(false);
    expect(list().querySelector('button').textContent).toBe('Load more');
});

it('keeps the cards and offers a retry when the next page fails', async () => {
    server.after = () => { throw new Error('network lost'); };
    const more = list().querySelector('button');
    more.click();
    await vi.waitFor(() => expect(more.textContent).toContain('try again'));
    expect(names()).toEqual(expected.slice(0, 20));
    server.after = null;
    more.click();
    await vi.waitFor(() => expect(names()).toEqual(expected));
});
