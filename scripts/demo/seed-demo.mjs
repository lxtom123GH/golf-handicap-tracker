import { spawnSync } from 'node:child_process';

const projectId = 'demo-golf-tracker';
const env = process.env;
function refuse() {
  console.error('DEMO REFUSED — require the fixed demo project and local emulators');
  process.exit(1);
}

// Check before starting the CLI and again inside emulators:exec.
if (!projectId.startsWith('demo-')) refuse();
for (const key of ['FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT', 'GCLOUD_PROJECT',
  'GOOGLE_CLOUD_PROJECT', 'VITE_FB_PROJECT_ID', 'VITE_FIREBASE_PROJECT_ID']) {
  if (env[key] !== undefined && env[key] !== projectId) refuse();
}
if (env.FIREBASE_CONFIG !== undefined) {
  try {
    if (JSON.parse(env.FIREBASE_CONFIG).projectId !== projectId) refuse();
  } catch { refuse(); }
}

if (process.argv.length === 2) {
  if (env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST) refuse();
  const result = spawnSync(process.execPath, [
    'scripts/run-emulator-tests.mjs', '--project', projectId, '--only', 'auth,firestore',
    '--', 'node scripts/demo/seed-demo.mjs --seed',
  ], {
    stdio: 'inherit',
    env: { ...env, CI: 'true', FIREBASE_CLI_DISABLE_USAGE: '1', npm_config_offline: 'true' },
  });
  process.exit(result.status ?? 1);
}

function loopback(host, port) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) refuse();
  if (host?.replace(/^http:\/\//, '') !== `127.0.0.1:${port}`) refuse();
  return Number(port);
}
if (process.argv.length !== 3 || process.argv[2] !== '--seed' || env.GCLOUD_PROJECT !== projectId) refuse();
const authPort = loopback(env.FIREBASE_AUTH_EMULATOR_HOST, env.EMU_AUTH_PORT);
const firestorePort = loopback(env.FIRESTORE_EMULATOR_HOST, env.EMU_FIRESTORE_PORT);

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInAnonymously,
} from 'firebase/auth';
import {
  connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, getFirestore,
  serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';

const apps = [];
async function member(role) {
  const app = initializeApp({ projectId, apiKey: 'demo-only' }, role);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://127.0.0.1:${authPort}`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', firestorePort);
  const { user } = role === 'stranger'
    ? await signInAnonymously(auth)
    : await createUserWithEmailAndPassword(auth, `${role}@example.test`, randomUUID());

  // Bootstrap only the three membership fixtures with emulator admin access.
  // Even the unrelated session has write eligibility, but no coach/admin role.
  const profile = await fetch(`http://127.0.0.1:${firestorePort}/v1/projects/${projectId}/databases/(default)/documents/users/${user.uid}`, {
    method: 'PATCH', redirect: 'error',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: {
      isApproved: { booleanValue: true }, isAdmin: { booleanValue: false },
      coachUid: { nullValue: null }, coaches: { arrayValue: { values: [] } },
    } }),
  });
  assert.ok(profile.ok, 'membership setup failed');
  return { uid: user.uid, db };
}

async function denied(request, label) {
  await assert.rejects(request, { code: 'permission-denied' }, label);
  console.log('PASS denied', label);
}

async function demo() {
  const owner = await member('owner');
  const marker = await member('marker');
  const stranger = await member('stranger');
  const pendingId = 'demo-card';
  const card = actor => doc(actor.db, 'pending_rounds', pendingId);
  const round = actor => doc(actor.db, 'whs_rounds', `attested_${owner.uid}_${pendingId}`);
  const score = { courseName: 'Demo Links', adjustedGross: 84 };
  await setDoc(card(marker), {
    ...score, playerUid: owner.uid, markerUid: marker.uid, status: 'pending',
  });
  const approval = writeBatch(owner.db);
  approval.update(card(owner), { status: 'approved' });
  approval.set(round(owner), {
    ...score, uid: owner.uid, attestedBy: marker.uid, pendingId,
    visibility: 'private', approvedAt: serverTimestamp(),
  });
  await approval.commit();

  for (const actor of [owner, marker]) {
    const snapshot = await getDocFromServer(card(actor));
    assert.equal(snapshot.get('status'), 'approved');
    assert.equal(snapshot.get('adjustedGross'), score.adjustedGross);
    console.log('PASS approved card, Demo Links 84 visible to', actor.db.app.name);
  }
  await denied(getDocFromServer(round(marker)), 'marker reading private handicap record');
  for (const ref of [card(stranger), round(stranger)]) {
    await denied(getDocFromServer(ref), `stranger reading ${ref.parent.id}`);
    await denied(updateDoc(ref, { adjustedGross: 80 }), `stranger editing ${ref.parent.id}`);
    await denied(deleteDoc(ref), `stranger deleting ${ref.parent.id}`);
  }
  const saved = await getDocFromServer(round(owner));
  assert.equal(saved.get('attestedBy'), marker.uid);
  assert.equal(saved.get('adjustedGross'), score.adjustedGross);
  console.log('PASS owner reads unchanged signed round, Demo Links 84');
}

try {
  await demo();
} catch (error) {
  console.error('FAIL isolation unverified', error.code ?? error.name);
  process.exitCode = 1;
} finally {
  await Promise.all(apps.map(deleteApp));
}
