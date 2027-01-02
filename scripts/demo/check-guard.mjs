import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

for (const [name, args, env] of [
  ['foreign project', [], { FIREBASE_PROJECT_ID: 'outside-demo' }],
  ['conflicting browser project', [], { VITE_FB_PROJECT_ID: 'outside-demo' }],
  ['direct seed without emulator hosts', ['--seed'], { GCLOUD_PROJECT: 'demo-golf-tracker' }],
  ['remote Firestore', ['--seed'], {
    GCLOUD_PROJECT: 'demo-golf-tracker',
    EMU_AUTH_PORT: '9099', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    EMU_FIRESTORE_PORT: '8080', FIRESTORE_EMULATOR_HOST: 'example.invalid:8080',
  }],
]) {
  test(`refuses ${name} before starting any service`, () => {
    // Deliberately omit PATH, accounts and the user's Firebase environment.
    const result = spawnSync(process.execPath, ['scripts/demo/seed-demo.mjs', ...args],
      { env, timeout: 3000, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /DEMO REFUSED/);
    assert.equal(result.stdout, '');
  });
}
