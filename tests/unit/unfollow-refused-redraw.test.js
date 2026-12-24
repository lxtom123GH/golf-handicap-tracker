import { readFileSync } from 'node:fs';
import { deleteApp, initializeApp } from 'firebase/app';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import { unfollowPlayer } from '../../src/social.js';

const path = (_, ...parts) => parts.join('/');
const pair = (peer, me = 'self') => [`users/${peer}/followers/${me}`, `users/${me}/following/${peer}`];
const button = (uid = 'peer') => document.querySelector(`#feed-following-list .unfollow-btn[data-uid="${uid}"]`);
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const rows = () => [...document.querySelectorAll('.unfollow-btn')].map(b => b.dataset.uid);
const noProfile = { exists: () => false };
let docs, pendingDeletes, writes, logs, readList, readProfile;
const readFeed = vi.fn(async () => ({ empty: true }));
const unavailable = new Error('unavailable');

// Firestore hides pending deletes locally and rolls them back before
// rejecting commit(). Keep the committed documents separate from that view.
async function submit(paths, batch) {
    const gate = Promise.withResolvers();
    writes.push({ paths, batch, ...gate });
    paths.forEach(p => pendingDeletes.add(p));
    try {
        await gate.promise;
        paths.forEach(p => docs.delete(p));
    } finally {
        paths.forEach(p => pendingDeletes.delete(p));
    }
}

vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    doc: (...args) => path(...args),
    collection: (...args) => path(...args),
    where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), query: ref => ref,
    getDocs: ref => ref === 'feed' ? readFeed() : readList(ref),
    getDoc: ref => readProfile(ref),
    deleteDoc: ref => submit([ref], false),
    writeBatch: () => {
        const paths = [];
        return { delete: ref => paths.push(ref), commit: () => submit(paths, true) };
    },
}));

function snapshot(prefix) {
    const visible = [...docs].filter(p => p.startsWith(prefix + '/') && !pendingDeletes.has(p));
    return { docs: visible.map(p => ({ id: p.split('/').pop() })), empty: !visible.length };
}

// Capture Firestore's local view when the query starts and control delivery.
function delayList() {
    const gate = Promise.withResolvers();
    readList.mockImplementationOnce(async prefix => {
        const view = snapshot(prefix);
        await gate.promise;
        return view;
    });
    return gate.resolve;
}

beforeEach(async () => {
    document.body.innerHTML = '<ul id="feed-following-list"></ul>';
    AppState.currentUser = { uid: 'self' };
    docs = new Set([...pair('other'), ...pair('peer'), ...pair('peer', 'next')]);
    pendingDeletes = new Set();
    writes = [];
    logs = ['error', 'warn', 'info', 'log', 'debug'].map(key =>
        vi.spyOn(console, key).mockImplementation(() => {}));
    readList = vi.fn(async prefix => snapshot(prefix));
    readProfile = vi.fn(async () => noProfile);
    await window.refreshSocialFeed();
});

afterEach(async () => {
    writes.forEach(w => w.resolve());
    await flush();
    vi.restoreAllMocks();
    AppState.currentUser = null;
    document.body.replaceChildren();
});

async function refuse(index = 0) {
    const denial = new Error('permission-denied');
    writes[index].reject(denial);
    await flush();
    const counts = logs.map(spy => spy.mock.calls.length);
    expect(logs[0].mock.calls.flat(), `error/warn/info/log/debug calls = ${counts}`).toContain(denial);
    expect(writes[index].paths.every(p => docs.has(p))).toBe(true);
}

function retry(uid = 'peer') {
    expect.soft(pair(uid).filter(p => docs.has(p)), 'stored pair').toEqual(pair(uid));
    expect(button(uid)?.textContent ?? '(missing)', 'live row').toMatch(/failed.*retry/i);
    expect(button(uid).disabled).toBe(false);
    expect(rows().filter(id => id === uid)).toHaveLength(1);
}

it('commits exactly the two paths together and refreshes after success', async () => {
    button().click();
    expect(writes).toMatchObject([{ paths: pair('peer'), batch: true }]);
    expect(readList).toHaveBeenCalledOnce();
    writes[0].resolve();
    await flush();
    expect([...docs]).toEqual([...pair('other'), ...pair('peer', 'next')]);
    expect(button()).toBeNull();
    expect(button('other').textContent).toBe('Unfollow');
});

it('logs the cause of a refused unfollow and keeps retry on a later redraw', async () => {
    button().click();
    expect(writes).toHaveLength(1);
    await refuse();
    expect(logs[0]).toHaveBeenCalledOnce();
    expect(button().textContent).toMatch(/retry/i);
    await window.refreshSocialFeed();
    retry();
});

async function refuseDirect(index, ...calls) {
    const denial = new Error('permission-denied');
    writes[index].reject(denial);
    await Promise.all(calls.map(call => expect(call).rejects.toBe(denial)));
    await flush();
}

it.each(['before', 'after'])('recovers a direct unfollow with a redraw %s the commit', async when => {
    if (when === 'before') await window.refreshSocialFeed();
    await refuseDirect(0, unfollowPlayer('peer'));
    if (when === 'after') await window.refreshSocialFeed();
    expect(rows()).toEqual(['other', 'peer']);
    retry();
});

it('enables retry when a redraw lands during a refused direct unfollow', async () => {
    // A pre-write snapshot can replace the button while the delete is pending.
    const deliver = delayList();
    const redraw = window.refreshSocialFeed();
    await flush();
    const call = unfollowPlayer('peer');
    deliver();
    await redraw;
    expect(button().disabled).toBe(true);
    await refuseDirect(0, call);
    expect(rows()).toEqual(['other', 'peer']);
    expect(button('other').textContent).toBe('Unfollow');
    expect(button().disabled).toBe(false);
    retry();
});

it.each(['after', 'before'])('keeps the named retry when an earlier list load finishes %s direct refusal', async when => {
    readProfile.mockImplementation(async ref => ref === 'profiles/peer'
        ? { exists: () => true, data: () => ({ displayName: 'Sam Green' }) }
        : noProfile);
    await window.refreshSocialFeed();
    const name = () => button().closest('li').querySelector('span').textContent;
    expect(name()).toBe('Sam Green');

    // Start the query before the write, but capture its view during the delete.
    const list = Promise.withResolvers();
    readList.mockClear().mockReturnValueOnce(list.promise);
    const redraw = window.refreshSocialFeed();
    await flush();
    expect(readList).toHaveBeenCalledWith('users/self/following');
    const call = unfollowPlayer('peer');
    const hidden = snapshot('users/self/following');
    expect(hidden.docs).toEqual([{ id: 'other' }]);

    if (when === 'after') await refuseDirect(0, call);
    list.resolve(hidden);
    await redraw;
    if (when === 'before') {
        expect(rows()).toEqual(['other']);
        await refuseDirect(0, call);
    }
    expect.soft(readList).toHaveBeenCalledTimes(2);
    expect(rows()).toEqual(['other', 'peer']);
    expect(name()).toBe('Sam Green');
    retry();
});

it.each(['before', 'after'])('restores a direct unfollow hidden by a snapshot delivered %s refusal', async when => {
    const call = unfollowPlayer('peer');
    const deliver = delayList();
    const redraw = window.refreshSocialFeed();
    await flush();
    if (when === 'before') {
        deliver();
        await redraw;
        expect(rows()).toEqual(['other']);
    }
    await refuseDirect(0, call);
    if (when === 'after') {
        deliver();
        await redraw;
    }
    expect(rows()).toEqual(['other', 'peer']);
    retry();
});

it('recovers once for two direct callers sharing a refused commit', async () => {
    const first = unfollowPlayer('peer');
    const second = unfollowPlayer('peer');
    expect(writes).toMatchObject([{ batch: true, paths: pair('peer') }]);
    await window.refreshSocialFeed();
    expect(rows()).toEqual(['other']);
    readList.mockClear();
    await refuseDirect(0, first, second);
    expect(readList).toHaveBeenCalledOnce();
    retry();
});

it('recovers only the new account’s own direct refusal after an account switch', async () => {
    const previous = unfollowPlayer('peer');
    AppState.currentUser = { uid: 'next' };
    const current = unfollowPlayer('peer');
    await window.refreshSocialFeed();
    expect(rows()).toEqual([]);
    const empty = document.querySelector('#feed-following-list li');
    readList.mockClear();
    await refuseDirect(0, previous);
    expect(readList).not.toHaveBeenCalled();
    expect(document.querySelector('#feed-following-list li')).toBe(empty);
    expect(rows()).toEqual([]);
    await refuseDirect(1, current);
    expect(rows()).toEqual(['peer']);
    expect(button().disabled).toBe(false);
    expect(button().textContent).toMatch(/failed.*retry/i);
});

it('restores the hidden row on refusal and retries the correct pair', async () => {
    const old = button();
    old.click();
    expect(writes).toHaveLength(1);
    expect(old.disabled).toBe(true);
    await window.refreshSocialFeed();
    expect(old.isConnected).toBe(false);
    expect(button()).toBeNull();
    await refuse();
    expect(button('other').textContent).toBe('Unfollow');
    retry();
    button().click();
    expect(writes[1]).toMatchObject({ paths: pair('peer'), batch: true });
    writes[1].resolve();
    await flush();
    expect(button()).toBeNull();
    expect([...docs]).toEqual([...pair('other'), ...pair('peer', 'next')]);
    // A later follow of the same person starts clean.
    pair('peer').forEach(p => docs.add(p));
    await window.refreshSocialFeed();
    expect(button().textContent).toBe('Unfollow');
    expect(button().disabled).toBe(false);
});

it('clears a failed retry across sign-out but keeps it for the same account', async () => {
    button().click();
    await refuse();
    AppState.currentUser = { uid: 'self' };
    await window.refreshSocialFeed();
    retry();
    AppState.currentUser = null;
    AppState.currentUser = { uid: 'self' };
    await window.refreshSocialFeed();
    expect(button().textContent).toBe('Unfollow');
    expect(button().disabled).toBe(false);
});

it.each([
    ['next', false], [null, false], ['next', true],
])('does not label another session after switching to %s (brief return = %s)', async (uid, returned) => {
    button().click();
    if (returned) {
        AppState.currentUser = null;
        AppState.currentUser = { uid: 'self' };
        await window.refreshSocialFeed();
        expect(rows()).toEqual(['other']);
    }
    AppState.currentUser = uid ? { uid } : null;
    await window.refreshSocialFeed();
    const before = document.body.innerHTML;
    readList.mockClear();
    await refuse();
    expect(readList).not.toHaveBeenCalled();
    expect(document.body.innerHTML).toBe(before);
    expect(pair('peer', 'next').every(p => docs.has(p))).toBe(true);
    expect(pair('peer').every(p => docs.has(p))).toBe(true);
});

it.each(['succeeds', 'fails'])('restores a clean action when the returning account’s recheck %s', async result => {
    button().click();
    AppState.currentUser = null;
    AppState.currentUser = { uid: 'self' };
    await window.refreshSocialFeed();
    expect(rows()).toEqual(['other']);
    if (result === 'fails') readList.mockRejectedValueOnce(unavailable);
    await refuse();
    if (result === 'fails') expect(logs[0].mock.calls.flat()).toContain(unavailable);
    expect(rows()).toEqual(['other', 'peer']);
    expect(button().disabled).toBe(false);
    expect(button().textContent).toBe('Unfollow');
    button().click();
    expect(writes[1]).toMatchObject({ paths: pair('peer'), batch: true });
});

it.each([false, true])('shares a pending commit with a direct call (returning account = %s)', async returned => {
    const old = button();
    old.click();
    if (returned) {
        AppState.currentUser = null;
        AppState.currentUser = { uid: 'self' };
        await window.refreshSocialFeed();
        expect(rows()).toEqual(['other']);
    }
    old.dispatchEvent(new MouseEvent('click'));
    expect(writes).toHaveLength(1);
    const duplicate = unfollowPlayer('peer');
    const denial = new Error('permission-denied');
    const rejected = expect(duplicate).rejects.toBe(denial);
    writes.forEach(w => w.reject(denial));
    await rejected;
    await flush();
    expect(writes).toMatchObject([{ batch: true, paths: pair('peer') }]);
    expect(logs[0].mock.calls.flat()).toContain(denial);
    expect(pair('peer').every(p => docs.has(p))).toBe(true);
    expect(rows()).toEqual(['other', 'peer']);
    expect(button().disabled).toBe(false);
    if (returned) expect(button().textContent).toBe('Unfollow');
    else retry();
});

it.each(['next', null])('successful pending delete stays scoped after switching to %s', async uid => {
    button().click();
    AppState.currentUser = uid ? { uid } : null;
    if (uid) await window.refreshSocialFeed();
    const reads = readList.mock.calls.length;
    writes[0].resolve();
    await flush();
    expect(readList).toHaveBeenCalledTimes(reads);
    expect([...docs]).toEqual([...pair('other'), ...pair('peer', 'next')]);
    expect(button()?.textContent).toBe(uid ? 'Unfollow' : undefined);
    if (uid) expect(button().disabled).toBe(false);
    expect(button('other')).toBeNull();
});

it('shows an enabled retry on the right row after a redraw during commit', async () => {
    // A read started before commit can still deliver a row while pending.
    const deliver = delayList();
    const redraw = window.refreshSocialFeed();
    await flush();
    const original = button();
    original.click();
    original.click();
    expect(writes).toHaveLength(1);
    expect(original.disabled).toBe(true);
    deliver();
    await redraw;
    expect(original.isConnected).toBe(false);
    expect(button().textContent).toBe('Unfollow');
    expect.soft(button().disabled).toBe(true);
    button().click();
    button().dispatchEvent(new MouseEvent('click'));
    expect(writes).toHaveLength(1);

    await refuse();
    expect(button('other').textContent).toBe('Unfollow');
    retry();
});

it.each(['before', 'after'])('enables retry if a pre-click read finishes %s failed recovery', async when => {
    const deliver = delayList();
    const earlier = window.refreshSocialFeed();
    await flush();
    button().click();
    if (when === 'before') {
        deliver();
        await earlier;
    }
    readList.mockRejectedValueOnce(unavailable);
    await refuse();
    expect(logs[0].mock.calls.flat()).toContain(unavailable);
    if (when === 'after') {
        deliver();
        await earlier;
    }
    expect(rows()).toEqual(['other', 'peer']);
    retry();
});

it.each([false, true])('restores a hidden retry if recovery fails (last row = %s)', async last => {
    if (last) pair('other').forEach(p => docs.delete(p));
    button().click();
    await window.refreshSocialFeed();
    expect(rows()).toEqual(last ? [] : ['other']);
    readList.mockRejectedValueOnce(unavailable);
    await refuse();
    expect(logs[0].mock.calls.flat()).toContain(unavailable);
    retry();
    expect(document.body.textContent).not.toMatch(/not following anyone/i);
});

it.each(['other', 'peer'])('keeps the whole list and retry if profile %s fails', async uid => {
    button().click();
    await refuse();
    readProfile.mockImplementation(async ref => {
        if (ref === 'profiles/' + uid) throw unavailable;
        return noProfile;
    });
    await window.refreshSocialFeed();
    expect(logs[0].mock.calls.flat()).toContain(unavailable);
    expect(rows()).toEqual(['other', 'peer']);
    retry();
});

it('logs a profile failure on the single recovery after three pending redraws', async () => {
    button().click();
    for (let i = 0; i < 3; i++) {
        await window.refreshSocialFeed();
        expect(rows()).toEqual(['other']);
    }
    readList.mockClear();
    readProfile.mockRejectedValueOnce(unavailable);
    await refuse();
    expect(readList).toHaveBeenCalledOnce();
    expect(logs[0].mock.calls.flat()).toContain(unavailable);
    expect(rows()).toEqual(['other', 'peer']);
    retry();
});

it('ignores detached and synthetic duplicate clicks', async () => {
    const old = button();
    await window.refreshSocialFeed();
    old.click();
    expect(writes).toHaveLength(0);
    button().click();
    button().dispatchEvent(new MouseEvent('click'));
    expect(writes).toHaveLength(1);
    await refuse();
    retry();
});

it('ignores a reattached button from the previous session', () => {
    const old = button();
    AppState.currentUser = { uid: 'next' };
    document.body.append(old);
    old.click();
    expect(writes).toHaveLength(0);
});

it('restores the last row twice and refreshes activity only on success', async () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="feed-activity-list"></div>');
    pair('other').forEach(p => docs.delete(p));
    await window.refreshSocialFeed();
    readFeed.mockClear();
    for (let i = 0; i < 2; i++) {
        button().click();
        await window.refreshSocialFeed();
        expect(rows()).toEqual([]);
        await refuse(i);
        retry();
    }
    expect(readFeed).toHaveBeenCalledTimes(2);
    readFeed.mockClear();
    button().click();
    expect(writes).toMatchObject(Array(3).fill({ batch: true, paths: pair('peer') }));
    writes[2].resolve();
    await flush();
    expect([...docs]).toEqual(pair('peer', 'next'));
    expect(rows()).toEqual([]);
    expect(readFeed).toHaveBeenCalledOnce();
});

it.each(['list', 'profile'])('keeps retry if refusal arrives during the %s read', async phase => {
    button().click();
    const gate = Promise.withResolvers();
    const hidden = snapshot('users/self/following');
    if (phase === 'list') readList.mockReturnValueOnce(gate.promise);
    else readProfile.mockReturnValueOnce(gate.promise);
    const redraw = window.refreshSocialFeed();
    await flush();
    expect(button()?.disabled).toBe(true);
    await refuse();
    gate.resolve(phase === 'list' ? hidden : noProfile);
    await redraw;
    expect(rows()).toEqual(['other', 'peer']);
    expect(button('other').textContent).toBe('Unfollow');
    retry();
});

it('discards an empty list and a delayed profile across two refusals', async () => {
    button('other').click();
    button().click();
    expect(snapshot('users/self/following').empty).toBe(true);
    const deliver = delayList();
    const stale = window.refreshSocialFeed();
    await flush();
    const slow = Promise.withResolvers();
    readProfile.mockReturnValueOnce(slow.promise);
    await refuse();
    await refuse(1);
    deliver();
    await stale;
    slow.resolve(noProfile);
    await flush();
    expect(rows()).toEqual(['other', 'peer']);
    retry('other');
    retry();
});

it.each([
    ['other', true], ['peer', true], ['other', false],
])('preserves the complete list if a newer query fails during profile %s (retry = %s)', async (uid, failed) => {
    if (failed) {
        button().click();
        await refuse();
        retry();
    }
    const original = [button('other'), button()];
    const slow = Promise.withResolvers();
    readProfile.mockClear();
    readProfile.mockImplementation(async ref => ref === 'profiles/' + uid ? slow.promise : noProfile);
    const stale = window.refreshSocialFeed();
    await flush();
    expect(readProfile).toHaveBeenCalledWith('profiles/' + uid);
    readList.mockRejectedValueOnce(unavailable);
    await window.refreshSocialFeed();
    expect(logs[0].mock.calls.flat()).toContain(unavailable);
    slow.resolve(noProfile);
    await stale;
    expect(rows()).toEqual(['other', 'peer']);
    expect(button('other')).toBe(original[0]);
    expect(button()).toBe(original[1]);
    if (failed) retry();
    else expect(writes).toHaveLength(0);
});

it('keeps both retries when the second recovery fails during the first profile read', async () => {
    button().click();
    button('other').click();
    await window.refreshSocialFeed();
    expect(rows()).toEqual([]);
    const slow = Promise.withResolvers();
    readProfile.mockClear();
    readProfile.mockReturnValueOnce(slow.promise);
    await refuse();
    expect(readProfile).toHaveBeenLastCalledWith('profiles/peer');
    readList.mockRejectedValueOnce(unavailable);
    await refuse(1);
    expect(logs[0].mock.calls.flat()).toContain(unavailable);
    slow.resolve(noProfile);
    await flush();
    expect(rows().sort()).toEqual(['other', 'peer']);
    retry('other');
    retry();
});

it('never appends an obsolete profile while a newer list is outstanding', async () => {
    const original = button('other');
    const slow = Promise.withResolvers();
    readProfile.mockReturnValueOnce(slow.promise);
    const stale = window.refreshSocialFeed();
    await flush();
    expect(rows()).toEqual(['other', 'peer']);
    expect(button('other')).toBe(original);
    pair('other').forEach(p => docs.delete(p));
    const deliver = delayList();
    const fresh = window.refreshSocialFeed();
    await flush();
    slow.resolve(noProfile);
    await stale;
    expect(rows()).toEqual(['other', 'peer']);
    expect(button('other')).toBe(original);
    deliver();
    await fresh;
    expect(rows()).toEqual(['peer']);
});

it('discards a pre-click snapshot stalled on the removed player’s profile across success', async () => {
    const deliver = delayList();
    const stale = window.refreshSocialFeed();
    await flush();
    button('other').click();
    expect(snapshot('users/self/following').docs).toEqual([{ id: 'peer' }]);
    const slow = Promise.withResolvers();
    readProfile.mockReturnValueOnce(slow.promise);
    deliver();
    await flush();
    expect(readProfile).toHaveBeenLastCalledWith('profiles/other');
    writes[0].resolve();
    await flush();
    expect(rows()).toEqual(['peer']);
    slow.resolve(noProfile);
    await stale;
    expect(rows()).toEqual(['peer']);
});

it('ignores a late pending snapshot while rollback is still reading', async () => {
    button().click();
    const deliver = delayList();
    const stale = window.refreshSocialFeed();
    await flush();
    const recovery = Promise.withResolvers();
    readList.mockReturnValueOnce(recovery.promise);
    await refuse();
    deliver();
    await stale;
    expect.soft(rows()).toEqual(['other', 'peer']);
    recovery.resolve(snapshot('users/self/following'));
    await flush();
    retry();
});

it.each(['success', 'account switch'])('discards stale profile reads after %s', async event => {
    const original = button('other');
    const gate = Promise.withResolvers();
    readProfile.mockClear();
    readProfile.mockReturnValueOnce(gate.promise);
    const stale = window.refreshSocialFeed();
    await flush();
    expect(readProfile).toHaveBeenCalledWith('profiles/other');
    original.click();
    expect(snapshot('users/self/following').docs).toEqual([{ id: 'peer' }]);
    expect(button('other')).toBe(original);
    expect(original.disabled).toBe(true);
    if (event === 'success') {
        writes[0].resolve();
        await flush();
    } else {
        AppState.currentUser = { uid: 'next' };
        await window.refreshSocialFeed();
        await refuse();
    }
    const current = button();
    expect(current.textContent).toBe('Unfollow');
    expect(rows()).toEqual(['peer']);
    gate.resolve(noProfile);
    await stale;
    expect(rows()).toEqual(['peer']);
    expect(button()).toBe(current);
});

it('discards a stale list snapshot after success', async () => {
    const deliver = delayList();
    const stale = window.refreshSocialFeed();
    await flush();
    button().click();
    writes[0].resolve();
    await flush();
    expect(rows()).toEqual(['other']);
    deliver();
    await stale;
    expect(rows()).toEqual(['other']);
});

it('discards a profile read across sign-out even without another refresh', async () => {
    const gate = Promise.withResolvers();
    readProfile.mockReturnValueOnce(gate.promise);
    const stale = window.refreshSocialFeed();
    await flush();
    AppState.currentUser = null;
    AppState.currentUser = { uid: 'self' };
    gate.resolve(noProfile);
    await stale;
    expect(rows()).toEqual([]);
});

it('restores retry if a refresh already saw the pending local delete', async () => {
    // Use real offline SDK reads for the redraw. Only the acknowledgement
    // and rollback are simulated, by returning to the unchanged store.
    const sdk = await vi.importActual('firebase/firestore');
    const app = initializeApp({ projectId: 'demo-golf-tracker' }, 'unfollow-offline');
    const db = sdk.getFirestore(app);
    try {
        await sdk.disableNetwork(db);
        const local = prefix => sdk.getDocs(sdk.collection(db, prefix));
        const seed = sdk.writeBatch(db);
        for (const p of docs) seed.set(sdk.doc(db, p), { active: true });
        void seed.commit(); // These promises cannot settle offline.
        expect((await local('users/self/following')).size).toBe(2);
        button().click();
        const pending = sdk.writeBatch(db);
        for (const p of writes[0].paths) pending.delete(sdk.doc(db, p));
        void pending.commit();
        const view = await local('users/self/following');
        expect(view.docs.map(d => d.id)).toEqual(['other']);
        readList.mockResolvedValueOnce(view);
        await window.refreshSocialFeed();
        await refuse();
        retry();
    } finally {
        await sdk.terminate(db);
        await deleteApp(app);
    }
});

it('keeps both retries on reverse-order refusals', async () => {
    button('other').click();
    button().click();
    await refuse(1);
    await refuse(0);
    retry('other');
    retry();
    await window.refreshSocialFeed();
    retry('other');
    retry();
});

it.each([true, false])('keeps retry when the other unfollow succeeds (refused first = %s)', async first => {
    button().click();
    button('other').click();
    if (first) await refuse();
    writes[1].resolve();
    await flush();
    if (!first) await refuse();
    expect(button('other')).toBeNull();
    retry();
});

// Static contract only. No Firestore emulator required.
it('permits the authenticated follower to delete both paths in firestore.rules', () => {
    const rules = readFileSync('firestore.rules', 'utf8');
    expect(rules).toMatch(/function isAuthenticated\(\)\s*\{\s*return request.auth != null;/);
    for (const [match, condition] of [
        ['/users/{userId}/following/{followedId}', 'request.auth.uid == userId || isAdmin()'],
        ['/users/{followedId}/followers/{followerId}',
            'request.auth.uid == followedId || request.auth.uid == followerId || isAdmin()'],
    ]) {
        const block = rules.split('match ' + match + ' {')[1].split('\n    }')[0];
        expect(block).toContain(`allow delete: if isAuthenticated() && (${condition});`);
    }
});
