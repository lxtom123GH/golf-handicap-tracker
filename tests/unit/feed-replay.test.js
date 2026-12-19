// @vitest-environment node
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const entry = new URL('../../functions/index.js', import.meta.url);
const source = readFileSync(entry, 'utf8');
const requireFunction = createRequire(entry);

function fixture(count = 1) {
    const docs = new Map();
    let sequence = 0, commits = 0, interruptAt;
    function sameTime(t) { return this.seconds === t.seconds; }
    const time = seconds => ({ seconds, nanoseconds: 0, isEqual: sameTime });
    const ref = path => ({
        path,
        collection: name => ref(path + '/' + name),
        doc: (id = ++sequence) => ref(path + '/' + id),
        where() { return this; },
        async get() {
            if (path === 'feed') return { docs: feed().map(([key]) => snapshot(key)) };
            return snapshot(path);
        },
        set(data, opts) {
            const tx = batch();
            tx.set(this, data, opts);
            tx.commit();
        },
        delete: () => docs.delete(path),
    });
    const feed = () => [...docs].filter(([path]) => path.startsWith('feed/'));
    function snapshot(path) {
        const data = docs.get(path);
        return { ref: ref(path), exists: !!data, data: () => data, createTime: time(data?.generation ?? 1) };
    }
    const followers = Array.from({ length: count }, (_, i) => {
        const id = 'player' + i;
        docs.set('users/author/followers/' + id, {});
        return { ref: { parent: { parent: { id } } } };
    });
    function batch() {
        const pending = [];
        return {
            get: r => r.get(),
            set: ({ path }, data, opts) => pending.push(() =>
                docs.set(path, opts?.merge ? { ...docs.get(path), ...data } : data)),
            delete: r => pending.push(() => r.delete()),
            commit() {
                if (++commits === interruptAt) throw new Error('interrupted');
                pending.forEach(write => write());
            },
        };
    }
    const db = {
        collection: ref, batch,
        collectionGroup: () => ({ where: () => ({ get: async () => ({ docs: followers }) }) }),
        async runTransaction(fn) { const tx = batch(); await fn(tx); tx.commit(); },
    };
    const bind = (_, fn) => fn;
    const mocks = {
        'firebase-functions/v2/https': { onCall: bind },
        'firebase-functions/v2/firestore': { onDocumentWritten: bind, onDocumentCreated: bind, onDocumentDeleted: bind },
        'firebase-admin': { initializeApp() {}, firestore: () => db },
        'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => ++sequence } },
        '@google/genai': {},
    };
    const handlers = {};
    runInNewContext(source, { exports: handlers, console: { log() {} }, require: n => mocks[n] || requireFunction(n) });
    const round = 'whs_rounds/round';
    docs.set(round, { uid: 'author', visibility: 'public', course: 'Links' });
    const event = () => ({ params: { roundId: 'round' }, data: snapshot(round) });
    return { ...handlers, event, docs, feed, round, snapshot, interrupt: n => { interruptAt = commits + n; } };
}

it('keeps one feed item and its original ordering across overlapping and repeated deliveries', async () => {
    const f = fixture(2);
    const publish = () => f.onRoundCreated(f.event());
    await Promise.all([publish(), publish()]);
    const before = f.feed();
    await publish();
    expect(f.feed().map(([, d]) => d.recipientUid).sort()).toEqual(['player0', 'player1']);
    expect(f.feed()).toEqual(before);
});

it('resumes fan-out and cleanup after the first chunk and ignores late creates', async () => {
    const f = fixture(451);
    const event = f.event();
    f.interrupt(2);
    await expect(f.onRoundCreated(event)).rejects.toThrow('interrupted');
    expect(f.feed()).toHaveLength(450);
    await f.onRoundCreated(event);
    expect(f.feed()).toHaveLength(451);
    f.docs.delete(f.round);
    f.interrupt(2);
    await expect(f.onRoundDeleted(event)).rejects.toThrow('interrupted');
    await Promise.all([f.onRoundDeleted(event), f.onRoundDeleted(event)]);
    await f.onRoundCreated(event);
    expect(f.feed()).toEqual([]);
});

it('keeps a replacement round through delayed cleanup of its predecessor', async () => {
    const f = fixture();
    const old = f.event();
    await f.onRoundCreated(old);
    f.docs.set(f.round, { uid: 'author', visibility: 'public', course: 'New', generation: 2 });
    await f.onRoundCreated(f.event());
    await f.onRoundDeleted(old);
    await f.onRoundCreated(old);
    expect(f.feed().map(([, d]) => d.courseName)).toEqual(['New']);
});
