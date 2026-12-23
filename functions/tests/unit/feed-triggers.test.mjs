// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const entry = new URL('../../index.js', import.meta.url);
const source = readFileSync(entry, 'utf8');
const requireLocal = createRequire(entry);

function triggers(db) {
    const register = (_, handler) => handler;
    const modules = {
        'firebase-functions/v2/https': { onCall: vi.fn() },
        'firebase-functions/v2/firestore': {
            onDocumentCreated: register, onDocumentDeleted: register, onDocumentWritten: register,
        },
        '@google/genai': {},
        'firebase-admin': { initializeApp() {}, firestore: () => db },
        'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'server-time' } },
    };
    const exports = {};
    runInNewContext(source, {
        exports, console: { log() {} },
        require: name => name.startsWith('./') ? requireLocal(name) : modules[name],
    });
    return exports;
}

function round(visibility) {
    return {
        params: { roundId: 'round1' },
        data: { data: () => ({
            visibility, uid: 'author', course: 'Local', adjustedGross: 72,
            handicapDifferential: 0, date: '2026-12-01', notes: 'practice notes',
        }) },
    };
}

function feed({ following = [], accepted = [], entries = [] } = {}) {
    const commits = [];
    const filters = [];
    const acceptances = new Set(accepted.map(id => 'users/author/followers/' + id));
    let nextId = 0;
    const ref = path => ({
        collection: name => ref(path + '/' + name),
        doc: (id = 'auto-' + ++nextId) => ref(path + '/' + id),
        where(...args) { filters.push([path, ...args]); return this; },
        async get() {
            if (path === 'users/author') return { exists: true, data: () => ({ displayName: 'Sam' }) };
            if (path === 'following') {
                return { docs: following.map(id => ({ ref: { parent: { parent: { id } } } })) };
            }
            if (path === 'feed') return { docs: entries.map(ref => ({ ref })), empty: !entries.length };
            if (path.startsWith('users/author/followers/')) return { exists: acceptances.has(path) };
            throw new Error('Unexpected read at ' + path);
        },
        path,
    });
    const db = {
        collection: ref, collectionGroup: ref,
        batch() {
            const writes = [];
            return {
                set: (doc, data) => writes.push({ path: doc.path, data }),
                delete: doc => writes.push(doc),
                async commit() { commits.push(writes); },
            };
        },
    };
    return { ...triggers(db), commits, filters };
}

it.each(['private', undefined])('skips %s visibility before reading followers', async visibility => {
    const db = { collection: vi.fn(), collectionGroup: vi.fn() };
    await triggers(db).onRoundCreated(round(visibility));
    expect(db.collection).not.toHaveBeenCalled();
    expect(db.collectionGroup).not.toHaveBeenCalled();
});

it('publishes the round summary to accepted followers only, including a zero differential', async () => {
    const fn = feed({ following: ['waiting', 'friend'], accepted: ['friend'] });
    await fn.onRoundCreated(round('public'));
    expect(fn.filters).toEqual([['following', 'followedUid', '==', 'author']]);
    expect(fn.commits).toEqual([[{
        path: 'feed/auto-1',
        data: {
            actorUid: 'author', actorDisplayName: 'Sam', recipientUid: 'friend', type: 'round_logged',
            roundId: 'round1', courseName: 'Local', adjustedGrossScore: 72, handicapDifferential: 0,
            date: '2026-12-01', createdAt: 'server-time',
        },
    }]]);
});

it('does not commit an empty batch when no followers are accepted', async () => {
    const fn = feed({ following: ['waiting'] });
    await fn.onRoundCreated(round('public'));
    expect(fn.commits).toEqual([]);
});

it('cleans up only the deleted round and author, across the batch boundary', async () => {
    const entries = Array.from({ length: 451 }, (_, i) => 'feed/' + i);
    const fn = feed({ entries });
    await fn.onRoundDeleted(round('public'));
    expect(fn.filters).toEqual([
        ['feed', 'roundId', '==', 'round1'], ['feed', 'actorUid', '==', 'author'],
    ]);
    expect(fn.commits.map(batch => batch.length)).toEqual([450, 1]);
    expect(fn.commits.flat()).toEqual(entries);
});

function mirrors() {
    const writes = [];
    const ref = path => ({
        doc: id => ref(path + '/' + id),
        collection: name => ref(path + '/' + name),
        set: (data, options) => writes.push(['set', path, data, options]),
        delete: () => writes.push(['delete', path]),
    });
    return { ...triggers({ collection: ref }), writes };
}

it('mirrors acceptance and revocation once each on the follower side', async () => {
    const { onFollowerWritten, writes } = mirrors();
    const params = { followerId: 'friend', followedId: 'author' };
    for (const [before, after] of [[false, true], [true, true], [true, false], [false, false]]) {
        await onFollowerWritten({ params, data: { before: { exists: before }, after: { exists: after } } });
    }
    expect(writes).toEqual([
        ['set', 'users/friend/following/author', { followedUid: 'author', followedAt: 'server-time' }, { merge: true }],
        ['delete', 'users/friend/following/author'],
    ]);
});

it('merges directory fields without replacing the profile handicap or copying private fields', async () => {
    const { onUserWritten, writes } = mirrors();
    const params = { uid: 'author' };
    const after = { exists: true, data: () => ({
        displayName: 'Sam', email: 'sam@example.invalid', isAdmin: true, isApproved: true, isCoach: 'false',
    }) };
    await onUserWritten({ params, data: { after } });
    await onUserWritten({ params, data: { after: { exists: false } } });
    expect(writes).toEqual([
        ['set', 'profiles/author', { displayName: 'Sam', isCoach: false, isApproved: true }, { merge: true }],
    ]);
});
