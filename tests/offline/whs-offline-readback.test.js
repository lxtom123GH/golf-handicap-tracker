// ==========================================
// whs-offline-readback.test.js
// "The app said saved" must become exactly ONE correct round that a fresh
// session can read back.
// ==========================================
//
// Drives the REAL Firebase SDK against the REAL Firestore + Auth emulators,
// with the write issued exactly the way the app issues it (src/whs.js addRound:
// client-minted id via doc(collection(db,'whs_rounds')), fire-and-forget
// setDoc, the app's roundData field set) and the cache configured exactly like
// src/firebase-config.js (persistentLocalCache + persistentMultipleTabManager).
//
// Covers:
//   (a) an offline save whose write promise never settles lands as EXACTLY ONE
//       doc with the right adjustedGross/date/course, readable by a FRESH
//       session (new app instance, fresh sign-in) after reconnect;
//   (b) the same save issued twice with the same client id (double tap) still
//       produces one doc;
//   (c) a write the rules reject (adjustedGross 250 > the 200 cap in
//       firestore.rules) never lands — while the app-shaped save still
//       returned "saved" (true) with no synchronous error;
//   (d) a write queued by user A, then sign-out, then user B sign-in: the
//       queued write must not land under B, must not land at all, and B must
//       not be able to read it.
//
// HONEST LIMIT (node): the SDK cannot open a real IndexedDB in node, so
// initializeFirestore SILENTLY FALLS BACK TO MEMORY CACHE here ("Error using
// user provided cache. Falling back to memory cache" — visible in this
// suite's log). The never-settles-while-offline behaviour is unaffected
// (proven by firestore-offline.test.js), but the durable-queue-across-
// teardown part of (a) cannot be simulated in node —
// tests/e2e/whs-offline-readback.spec.js proves THAT with the real app build
// in Chromium (real IndexedDB persistence, a page reload as the fresh
// session).
//
// Needs the emulators: `npm run test:offline` (now also runs in CI).

import { describe, it, expect, afterAll } from 'vitest';
import { initializeApp, deleteApp } from 'firebase/app';
import {
    initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
    connectFirestoreEmulator, disableNetwork, enableNetwork, waitForPendingWrites,
    doc, collection, setDoc, getDocs, getDoc, query, where, serverTimestamp, terminate
} from 'firebase/firestore';
import {
    getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signOut,
    signInWithEmailAndPassword
} from 'firebase/auth';

const PROJECT_ID = 'demo-golf-tracker';
const FS_PORT = Number(process.env.EMU_FIRESTORE_PORT || 8080);
const AUTH_HOST = `http://127.0.0.1:${process.env.EMU_AUTH_PORT || 9099}`;
const PENDING = Symbol('pending');
const PASSWORD = 'offline-readback-password';

/** Resolve to PENDING if `p` has not settled within `ms`. */
function settledWithin(p, ms) {
    return Promise.race([
        p.then(() => 'resolved', e => `rejected:${e.code || e.message}`),
        new Promise(r => setTimeout(() => r(PENDING), ms))
    ]);
}

const sessions = [];

/**
 * One session: a fresh FirebaseApp whose Firestore is configured EXACTLY like
 * src/firebase-config.js (persistentLocalCache + multiple tab manager), plus
 * its own Auth instance. Every test gets its own sessions, so each starts
 * with an empty cache and a clean sign-in state.
 */
async function newSession(name) {
    const app = initializeApp({ projectId: PROJECT_ID, apiKey: 'emulator' }, name);
    const db = initializeFirestore(app, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
    connectFirestoreEmulator(db, '127.0.0.1', FS_PORT);
    const auth = getAuth(app);
    connectAuthEmulator(auth, AUTH_HOST, { updateHostInConfig: false });
    const session = { app, db, auth };
    sessions.push(session);
    return session;
}

async function createUser({ auth }, email) {
    const cred = await createUserWithEmailAndPassword(auth, email, PASSWORD);
    return { uid: cred.user.uid, email };
}

/**
 * The app-shaped round write (src/whs.js addRound): mint the id client-side,
 * hand the write over fire-and-forget, return "saved" immediately. `ref`
 * lets a caller force the SAME client id twice (double tap).
 */
function addRoundLikeTheApp(db, uid, { adjustedGross, course, date, ref } = {}) {
    const roundRef = ref || doc(collection(db, 'whs_rounds'));
    const roundData = {
        uid,
        course,
        rating: 70.5,
        slope: 124,
        adjustedGross,
        date: date || serverTimestamp(),
        createdAt: serverTimestamp(),
        notCounting: false,
        holesPlayed: 18,
        visibility: 'private'
    };
    // Same shape as the app: NOT awaited. Under the persistent cache an
    // offline write promise never settles, so awaiting it would hang the
    // caller; the app (and this replica) report "saved" the moment the write
    // is issued and only console.error on a later rejection.
    const promise = setDoc(roundRef, roundData);
    promise.catch(e => console.error('Cloud Save Fail (addRound):', e));
    return { ref: roundRef, returnedTrue: true, promise };
}

/** Fresh-session readback: query whs_rounds where uid == user. */
async function readBack(db, uid) {
    const snaps = await getDocs(query(collection(db, 'whs_rounds'), where('uid', '==', uid)));
    return snaps.docs.map(d => ({ id: d.id, ...d.data() }));
}

/** REST admin read (Bearer owner): what the SERVER actually has. */
async function serverRoundCount(uid) {
    const res = await fetch(`http://127.0.0.1:${FS_PORT}/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify({
            structuredQuery: {
                from: [{ collectionId: 'whs_rounds' }],
                where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: uid } } },
            },
        }),
    });
    if (!res.ok) throw new Error(`runQuery failed: ${res.status} ${await res.text()}`);
    return (await res.json()).filter(row => row.document).length;
}

afterAll(async () => {
    for (const { app, db } of sessions.splice(0)) {
        await terminate(db).catch(() => { });
        await deleteApp(app).catch(() => { });
    }
});

describe('offline save -> exactly one readable round', () => {
    it('(a) offline save: the write promise never settles, and after reconnect a FRESH session reads exactly ONE correct round', async () => {
        const s1 = await newSession('rb-a-1');
        const user = await createUser(s1, `rb-a-${Date.now()}@test.local`);

        const played = new Date(2026, 11, 5); // local midnight, like parseLocalDate
        await disableNetwork(s1.db);
        // The app-shaped save returns "saved" immediately (the UI shows its
        // toast) while the underlying write promise does NOT settle while
        // offline — no resolve, no reject.
        const save = addRoundLikeTheApp(s1.db, user.uid, {
            adjustedGross: 88, course: 'Keperra - Old - Yellow (Men)', date: played,
        });
        expect(save.returnedTrue).toBe(true);
        expect(await settledWithin(save.promise, 3000)).toBe(PENDING);

        // Reconnect and let the queued write reach the emulator.
        await enableNetwork(s1.db);
        await waitForPendingWrites(s1.db);

        // Tear the session down; a FRESH session (new app, fresh sign-in)
        // reads the round back.
        await terminate(s1.db);
        const s2 = await newSession('rb-a-2');
        await signInWithEmailAndPassword(s2.auth, user.email, PASSWORD);

        const rounds = await readBack(s2.db, user.uid);
        expect(rounds).toHaveLength(1);
        const r = rounds[0];
        expect(r.adjustedGross).toBe(88);
        expect(r.course).toBe('Keperra - Old - Yellow (Men)');
        expect(r.uid).toBe(user.uid);
        expect(r.date.toDate().getTime()).toBe(played.getTime());
        expect(await serverRoundCount(user.uid)).toBe(1);
    }, 60000);

    it('(b) the same save issued twice with the same client id (double tap) still lands as ONE doc', async () => {
        const s1 = await newSession('rb-b-1');
        const user = await createUser(s1, `rb-b-${Date.now()}@test.local`);

        await disableNetwork(s1.db);
        const sharedRef = doc(collection(s1.db, 'whs_rounds')); // one client id...
        // ...two taps of the same save (the UI disables the submit button,
        // but the contract that makes a double tap safe is the idempotent id).
        addRoundLikeTheApp(s1.db, user.uid, { adjustedGross: 91, course: 'Double Tap Park', ref: sharedRef });
        addRoundLikeTheApp(s1.db, user.uid, { adjustedGross: 91, course: 'Double Tap Park', ref: sharedRef });

        await enableNetwork(s1.db);
        await waitForPendingWrites(s1.db);

        const s2 = await newSession('rb-b-2');
        await signInWithEmailAndPassword(s2.auth, user.email, PASSWORD);
        const rounds = await readBack(s2.db, user.uid);
        expect(rounds).toHaveLength(1);
        expect(rounds[0].adjustedGross).toBe(91);
        expect(rounds[0].course).toBe('Double Tap Park');
        expect(await serverRoundCount(user.uid)).toBe(1);
    }, 60000);

    it('(c) a write the rules reject (adjustedGross 250) reports "saved", then lands NOWHERE — zero docs after reconnect', async () => {
        const s1 = await newSession('rb-c-1');
        const user = await createUser(s1, `rb-c-${Date.now()}@test.local`);

        // The app-shaped save answers "saved" (true) synchronously and shows
        // no error — exactly what the golfer sees.
        const save = addRoundLikeTheApp(s1.db, user.uid, { adjustedGross: 250, course: 'Card Wreck GC' });
        expect(save.returnedTrue).toBe(true);

        // Rules cap adjustedGross at 200 (firestore.rules, whs_rounds create).
        // The same write issued through the awaited SDK path is REJECTED by
        // the rules — and in the app the fire-and-forget rejection surfaces
        // only as console.error ("Cloud Save Fail (addRound)"): the UI already
        // said saved and never walks it back. THIS IS THE GAP.
        const outcome = await settledWithin(setDoc(save.ref, { uid: user.uid, adjustedGross: 250 }), 15000);
        expect(outcome).toMatch(/^rejected:(permission-denied|invalid-argument)/);

        const s2 = await newSession('rb-c-2');
        await signInWithEmailAndPassword(s2.auth, user.email, PASSWORD);
        expect(await readBack(s2.db, user.uid)).toHaveLength(0);
        expect(await serverRoundCount(user.uid)).toBe(0);
        await expect(getDoc(doc(s2.db, 'whs_rounds', save.ref.id)))
            .rejects.toMatchObject({ code: 'permission-denied' });
    }, 60000);

    it('(d) a write queued by user A must not land after A signs out and B signs in — and B cannot read it', async () => {
        const s1 = await newSession('rb-d-1');
        const emailA = `rb-d-a-${Date.now()}@test.local`;
        const emailB = `rb-d-b-${Date.now()}@test.local`;
        const userA = await createUser(s1, emailA);

        // A goes offline and queues a round under A's uid.
        await disableNetwork(s1.db);
        const save = addRoundLikeTheApp(s1.db, userA.uid, { adjustedGross: 84, course: 'Crossed Accounts GC' });

        // A signs out; B signs in on the SAME session while the write is
        // still queued. Whatever credential rides the queued write on
        // reconnect, the rules refuse it (uid A vs auth B, or no auth).
        await signOut(s1.auth);
        const userB = await createUser(s1, emailB);
        await enableNetwork(s1.db);
        await waitForPendingWrites(s1.db).catch(() => { });
        // Give a would-be sync ample time to be refused.
        await new Promise(r => setTimeout(r, 1500));

        // The queued write never landed — not under B, not at all.
        const s2 = await newSession('rb-d-2');
        await signInWithEmailAndPassword(s2.auth, emailB, PASSWORD);
        await expect(readBack(s2.db, userB.uid)).resolves.toHaveLength(0);
        // B cannot read A's round id...
        await expect(getDoc(doc(s2.db, 'whs_rounds', save.ref.id)))
            .rejects.toMatchObject({ code: 'permission-denied' });
        // ...and the server has nothing under either account.
        expect(await serverRoundCount(userA.uid)).toBe(0);
        expect(await serverRoundCount(userB.uid)).toBe(0);
    }, 60000);
});
