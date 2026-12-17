import { beforeEach, it, expect, vi } from 'vitest';
import { onAuthStateChanged } from 'firebase/auth';
import { getDoc, updateDoc } from 'firebase/firestore';
import { auth } from '../../src/firebase-config.js';
import { UI } from '../../src/ui.js';

vi.mock('../../src/firebase-config.js', () => ({ auth: {}, db: {}, functions: {} }));
vi.mock('firebase/auth', async original => ({
    ...await original(), onAuthStateChanged: vi.fn(), getRedirectResult: vi.fn(async () => null),
}));
vi.mock('firebase/firestore', async original => ({
    ...await original(), doc: (_db, collection) => collection, getDoc: vi.fn(), updateDoc: vi.fn(),
}));
vi.mock('../../src/ui.js', () => ({ UI: {}, switchTab: vi.fn() }));
vi.mock('../../src/persistence.js', () => ({ presentRestoredRound: vi.fn() }));

let ready;
let check;
let user;
beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    ready = vi.fn();
    for (const key of ['authOverlay', 'mainApp', 'authPending', 'authError']) {
        UI[key] = document.createElement('div');
    }
    user = { uid: 'golfer', email: 'golfer@example.org', emailVerified: true,
        getIdToken: vi.fn(async () => 'verified') };
    auth.currentUser = user;
    const { setupAuthUI } = await import('../../src/auth-v2.js');
    setupAuthUI(ready);
    check = onAuthStateChanged.mock.calls[0][1];
});

it('bootstraps a verified golfer once when a newer check finishes first', async () => {
    const firstLookup = Promise.withResolvers();
    const lookupStarted = Promise.withResolvers();
    const approvedInvite = { exists: () => true };
    let lookups = 0;
    getDoc.mockImplementation(async collection => {
        if (collection === 'users') return { exists: () => true, data: () => ({ isApproved: false }) };
        if (++lookups === 1) {
            lookupStarted.resolve();
            return firstLookup.promise;
        }
        return approvedInvite;
    });
    const older = check(user);
    await lookupStarted.promise;
    await check(user);
    expect(ready).toHaveBeenCalledOnce();
    firstLookup.resolve(approvedInvite);
    await older;
    expect(ready).toHaveBeenCalledOnce();
    expect(updateDoc).toHaveBeenCalledExactlyOnceWith('users', { isApproved: true });
});

it('keeps the login form visible when an old pending-status lookup finishes after logout', async () => {
    const lookupStarted = Promise.withResolvers();
    const invite = Promise.withResolvers();
    getDoc.mockImplementation(async collection => {
        if (collection === 'users') return { exists: () => true, data: () => ({ isApproved: false }) };
        lookupStarted.resolve();
        return invite.promise;
    });
    const older = check(user);
    await lookupStarted.promise;
    auth.currentUser = null;
    await check(null);
    invite.resolve({ exists: () => false });
    await older;
    expect(UI.authOverlay.classList.contains('hidden')).toBe(false);
    expect(UI.authPending.classList.contains('hidden')).toBe(true);
    expect(UI.mainApp.classList.contains('hidden')).toBe(true);
    expect(updateDoc).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
});
