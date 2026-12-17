import { beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import '../../src/social.js';
const consent = 'users/peer/followers/self', edge = 'users/self/following/peer';
const store = vi.hoisted(() => ({ docs: new Set(), refuse: false }));
vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
    const apply = paths => {
        if (paths.includes('users/peer/followers/self') && store.refuse) throw new Error('transient failure');
        paths.forEach(p => store.docs.delete(p));
    };
    return {
        doc: (_db, ...p) => p.join('/'), collection: (_db, ...p) => p.join('/'),
        getDocs: async () => ({ empty: !store.docs.has('users/self/following/peer'),
            docs: store.docs.has('users/self/following/peer') ? [{ id: 'peer' }] : [] }),
        getDoc: async () => ({ exists: () => true, data: () => ({ displayName: 'Test Partner' }) }),
        deleteDoc: async path => apply([path]),
        writeBatch: () => {
            const paths = [];
            return { delete: path => paths.push(path), commit: async () => apply(paths) };
        },
    };
});
beforeEach(async () => {
    document.body.innerHTML = '<ul id="feed-following-list"></ul>';
    AppState.currentUser = { uid: 'self' };
    store.docs = new Set([consent, edge]);
    store.refuse = false;
    await window.refreshSocialFeed();
});
it('keeps a retryable row after a refusal and clears it on a successful retry', async () => {
    store.refuse = true;
    const btn = document.querySelector('.unfollow-btn');
    btn.click();
    await vi.waitFor(() => expect(document.body.textContent).toMatch(/retry/i));
    expect(btn.isConnected).toBe(true);
    expect(btn.disabled).toBe(false);
    expect(store.docs).toEqual(new Set([consent, edge]));
    store.refuse = false;
    btn.click();
    await vi.waitFor(() => expect(document.body.textContent).toMatch(/not following anyone/i));
    expect(store.docs.size).toBe(0);
});
it('cleans up a stale row after consent was already removed', async () => {
    store.docs.delete(consent);
    document.querySelector('.unfollow-btn').click();
    await vi.waitFor(() => expect(document.body.textContent).toMatch(/not following anyone/i));
    expect(store.docs.size).toBe(0);
});
