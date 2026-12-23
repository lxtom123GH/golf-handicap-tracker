import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppState } from '../../src/state.js';
import '../../src/social.js';

const commit = vi.hoisted(() => vi.fn());
vi.mock('../../src/firebase-config.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
    collection: (_db, ...parts) => parts.join('/'),
    doc: (_db, ...parts) => parts.join('/'),
    getDocs: async () => ({ empty: false, docs: [{ id: 'other' }, { id: 'peer' }] }),
    getDoc: async () => ({ exists: () => false }),
    writeBatch: () => ({ delete: vi.fn(), commit }),
}));

const peer = () => document.querySelector('#feed-following-list .unfollow-btn[data-uid="peer"]');
let pending, refusal;

beforeEach(async () => {
    document.body.innerHTML = '<ul id="feed-following-list"></ul>';
    AppState.currentUser = { uid: 'self' };
    pending = Promise.withResolvers();
    commit.mockReset().mockReturnValueOnce(pending.promise);
    refusal = new Error('permission-denied');
    await window.refreshSocialFeed();
});

afterEach(() => vi.restoreAllMocks());

async function refuse() {
    pending.reject(refusal);
    // Let the async click handler finish before inspecting either button.
    await new Promise(resolve => setTimeout(resolve, 0));
}

it('logs the cause of a refused unfollow', async () => {
    const logs = ['error', 'warn', 'info', 'log', 'debug'].map(key =>
        vi.spyOn(console, key).mockImplementation(() => {}));
    peer().click();
    expect(commit).toHaveBeenCalledOnce();
    await refuse();
    expect(peer().textContent).toMatch(/retry/i);
    const counts = logs.map(spy => spy.mock.calls.length);
    expect(logs[0].mock.calls.flat(), `error/warn/info/log/debug calls = ${counts}`).toContain(refusal);
});

it('shows an enabled retry on the right row after a redraw during commit', async () => {
    const original = peer();
    original.click();
    expect(commit).toHaveBeenCalledOnce();
    expect(original.disabled).toBe(true);
    await window.refreshSocialFeed();
    expect(original.isConnected).toBe(false);
    expect(peer().textContent).toBe('Unfollow');

    await refuse();
    expect(document.querySelector('[data-uid="other"]').textContent).toBe('Unfollow');
    expect(peer().disabled).toBe(false);
    expect(peer().textContent, `Detached button: ${original.textContent}`).toMatch(/failed.*retry/i);
});
