/**
 * @file fake-auth.js
 * @description DEMO BUILD ONLY. Stand-in for 'firebase/auth': always signed in as the demo golfer.
 */
import { DB_KEY } from './fake-firestore.js';

export const DEMO_UID = 'demo-golfer';
const unavailable = () => Promise.reject(Object.assign(new Error('Not available in the demo.'), { code: 'auth/operation-not-allowed' }));

export const demoUser = {
    uid: DEMO_UID, displayName: 'Demo Golfer', email: 'demo.golfer@example.invalid',
    emailVerified: true, providerData: [],
    getIdToken: async () => 'demo', reload: async () => {}
};
const auth = { currentUser: demoUser, demo: true };

export const getAuth = () => auth;
export const initializeAuth = () => auth;
export const browserLocalPersistence = {};
export const connectAuthEmulator = () => {};
export const onAuthStateChanged = (_auth, cb) => { Promise.resolve().then(() => cb(demoUser)); return () => {}; };
export const signOut = async () => { try { localStorage.removeItem(DB_KEY); } catch { /* ignore */ } location.reload(); };
export const createUserWithEmailAndPassword = unavailable;
export const signInWithEmailAndPassword = unavailable;
export const signInWithPopup = unavailable;
export const signInWithRedirect = unavailable;
export const linkWithCredential = unavailable;
export const sendPasswordResetEmail = unavailable;
export const sendEmailVerification = unavailable;
export const getRedirectResult = async () => null;
export const updateProfile = async () => {};
export const reload = async () => {};
export class GoogleAuthProvider { static credentialFromResult() { return null; } }
