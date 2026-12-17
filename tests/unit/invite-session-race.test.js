import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    authCallback: null,
    inviteDeferreds: [],
}));

vi.mock('../../src/firebase-config.js', () => ({ db: {}, auth: { currentUser: null }, functions: {} }));
vi.mock('firebase/auth', () => ({
    onAuthStateChanged: vi.fn((_auth, cb) => { h.authCallback = cb; }),
    signInWithEmailAndPassword: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(),
    signOut: vi.fn(),
    updateProfile: vi.fn(),
    sendEmailVerification: vi.fn(),
    sendPasswordResetEmail: vi.fn(),
    reload: vi.fn(),
    GoogleAuthProvider: class {},
    signInWithPopup: vi.fn(),
    signInWithRedirect: vi.fn(),
    getRedirectResult: vi.fn(async () => null),
}));
vi.mock('firebase/firestore', () => ({
    doc: vi.fn((_db, col, id) => ({ col, id })),
    getDoc: vi.fn(async (ref) => {
        if (ref.col === 'users') {
            return {
                exists: () => true,
                data: () => ({ uid: 'u1', email: 'alex@example.com', displayName: 'Alex', isApproved: false, isAdmin: false, authProvider: 'google.com' }),
            };
        }
        if (ref.col === 'preapproved_emails') {
            return new Promise((resolve) => {
                h.inviteDeferreds.push(() => resolve({ exists: () => true }));
            });
        }
        return { exists: () => false };
    }),
    setDoc: vi.fn(async () => {}),
    updateDoc: vi.fn(async () => {}),
    serverTimestamp: vi.fn(() => 'TS'),
}));
vi.mock('../../src/persistence.js', () => ({
    presentRestoredRound: vi.fn(),
    forgetRoundInMemory: vi.fn(),
}));
vi.mock('../../src/admin.js', () => ({ bindAdminTools: vi.fn(), bindAdminInvite: vi.fn() }));
vi.mock('../../src/settings-account.js', () => ({ renderAccountInfo: vi.fn(), bindSettingsPasswordReset: vi.fn(), syncPasswordResetButton: vi.fn() }));

import { auth } from '../../src/firebase-config.js';
import { updateDoc } from 'firebase/firestore';

describe('invite promotion during a session change', () => {
    let UI;
    beforeEach(async () => {
        vi.resetModules();
        vi.clearAllMocks();
        ({ UI } = await import('../../src/ui.js'));
        h.authCallback = null;
        h.inviteDeferreds = [];
        document.body.innerHTML = `
            <div id="auth-overlay"></div>
            <div id="main-app" class="hidden"></div>
            <div id="auth-pending" class="hidden"></div>
            <div id="auth-error" class="hidden"></div>
            <div id="settings-account-info"></div>
        `;
        UI.authOverlay = document.getElementById('auth-overlay');
        UI.mainApp = document.getElementById('main-app');
        UI.authPending = document.getElementById('auth-pending');
        UI.authError = document.getElementById('auth-error');
    });

    it.each(['sign out', 'recheck'])('honours the newer gate after %s during invite lookup', async action => {
        const { setupAuthUI } = await import('../../src/auth-v2.js');
        const initCallback = vi.fn();
        setupAuthUI(initCallback);

        const user = {
            uid: 'u1',
            email: 'alex@example.com',
            emailVerified: true,
            displayName: 'Alex',
            getIdToken: vi.fn(async () => 'tok'),
        };
        auth.currentUser = user;

        // 1. User enters auth gate and suspends inside await promoteVerifiedInvite -> getDoc(preapproved_emails)
        const firstGate = h.authCallback(user);
        await vi.waitFor(() => expect(h.inviteDeferreds).toHaveLength(1));

        // A newer auth callback takes over during the invite read.
        if (action === 'sign out') {
            auth.currentUser = null;
            await h.authCallback(null);
        } else {
            const secondGate = h.authCallback(user);
            await vi.waitFor(() => expect(h.inviteDeferreds).toHaveLength(2));
            h.inviteDeferreds[1]();
            await secondGate;
        }

        // 3. Stale invite lookup now resolves
        h.inviteDeferreds[0]();
        await firstGate;

        const admissions = action === 'sign out' ? 0 : 1;
        expect(initCallback).toHaveBeenCalledTimes(admissions);
        expect(UI.mainApp.classList.contains('hidden')).toBe(admissions === 0);
        expect(updateDoc).toHaveBeenCalledTimes(admissions);
    });
});
