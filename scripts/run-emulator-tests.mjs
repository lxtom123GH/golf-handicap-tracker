#!/usr/bin/env node
// P030 — per-run emulator port isolation.
//
// Wraps `firebase emulators:exec` so every test run gets its OWN ports instead
// of hardcoding defaults that collide across concurrent sessions/repos.
//
// Usage (from repo root):
//   node scripts/run-emulator-tests.mjs [--config firebase.json] \
//        [--project <pid>] --only firestore[,auth,...] -- <test command...>
//
// Port policy, per service in --only:
//   1. env override  EMU_<SVC>_PORT  (e.g. EMU_FIRESTORE_PORT=8091)
//   2. otherwise a freshly-picked free ephemeral port
// Chosen ports are preflight-checked; if one is held, this exits LOUDLY
// (banner + exit code 42) rather than letting the emulator fail opaquely and
// the test suite report meaningless failures.
//
// Exports to the test process: EMU_<SVC>_PORT for each service,
// FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST when applicable, so
// tests read ports from env (see tests reading EMU_FIRESTORE_PORT).
//
// A generated config (.firebase.emu-run.json, deleted afterwards) carries the
// chosen ports; the base config file is never modified.

import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:net';
import { writeFileSync, unlinkSync } from 'node:fs';
import { parseCli, portOverride, readEmulatorConfig, showHelp } from './cli.mjs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUN_ID = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const GEN_CFG = resolve(REPO, '.firebase.emu-run.json');
const SERVICES = ['firestore', 'auth', 'functions', 'storage', 'hosting', 'database', 'ui'];
const EXIT_PORT_HELD = 42;

const log = (...m) => console.log(`[P030 ${RUN_ID}]`, ...m);

function parseArgs(argv) {
  const usage = `Usage: node scripts/run-emulator-tests.mjs [--config firebase.json] [--project <id>] --only <services> -- <test command...>
Services (comma-separated): ${SERVICES.join(', ')}
Pin ports with EMU_<SERVICE>_PORT. A port already in use exits 42.
Example: --only firestore,auth --project demo-golf-tracker -- "npx vitest run tests/offline"`;
  const split = argv.indexOf('--');
  const cmd = split < 0 ? [] : argv.slice(split + 1);
  // npm appends user flags after the preset's quoted test command.
  if (['test:auth', 'test:offline', 'test:rules'].includes(process.env.npm_lifecycle_event)) {
    showHelp(usage, cmd.slice(1));
  }
  const { values, invalid } = parseCli(usage, {
    args: split < 0 ? argv : argv.slice(0, split), strings: ['config', 'project', 'only'],
  });
  if (!values.only) invalid('--only is required');
  if (!cmd[0]?.trim()) invalid('Test command required after "--"');
  const onlyList = values.only.split(',').map(s => s.trim());
  for (const s of onlyList) {
    if (!SERVICES.includes(s)) invalid(`Unknown service "${s}"`);
    if (onlyList.indexOf(s) !== onlyList.lastIndexOf(s)) invalid(`Repeated service "${s}"`);
  }
  return { config: resolve(REPO, values.config ?? 'firebase.json'), project: values.project, onlyList, cmd };
}

function tryListen(port) {
  return new Promise((res) => {
    const srv = createServer();
    srv.once('error', () => res(false));
    srv.listen({ host: '127.0.0.1', port }, () => srv.close(() => res(true)));
  });
}

function pickFreePort() {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.once('error', rej);
    srv.listen({ host: '127.0.0.1', port: 0 }, () => {
      const p = srv.address().port;
      srv.close(() => res(p));
    });
  });
}

function pidListeningOn(port) {
  try {
    const out = execSync('netstat -ano -p tcp', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    for (const line of out.split('\n')) {
      if (line.includes(`:${port} `) && /LISTENING/i.test(line)) {
        const parts = line.trim().split(/\s+/);
        return parts[parts.length - 1];
      }
    }
  } catch { /* best effort */ }
  return null;
}

async function allocatePorts(onlyList) {
  const ports = {};
  for (const svc of onlyList) {
    const port = portOverride(`EMU_${svc.toUpperCase()}_PORT`);
    if (!port) continue;
    if (Object.values(ports).includes(port)) throw new Error(`Port ${port} pinned for multiple services`);
    ports[svc] = port;
  }
  for (const svc of onlyList) {
    if (ports[svc]) continue;
    let port = await pickFreePort();
    while (Object.values(ports).includes(port)) port = await pickFreePort();
    ports[svc] = port;
  }
  // Preflight everything BEFORE starting anything. Loud failure beats a
  // confusing test failure (P030's whole point).
  const held = [];
  for (const [svc, port] of Object.entries(ports)) {
    if (!(await tryListen(port))) {
      held.push({ svc, port, pid: pidListeningOn(port) });
    }
  }
  if (held.length) {
    console.error('');
    console.error('======================================================================');
    console.error(`[P030 ${RUN_ID}] PORT-IN-USE — refusing to start (exit ${EXIT_PORT_HELD})`);
    for (const h of held) {
      console.error(`  ${h.svc.toUpperCase()} port ${h.port} is ALREADY HELD` +
        (h.pid ? ` by PID ${h.pid} (see: netstat -ano | findstr ${h.port})` : '') +
        `. Another emulator/dev server is probably running.`);
    }
    console.error(`  Fix: stop the other process, or pin different ports via env:`);
    for (const h of held) console.error(`       EMU_${h.svc.toUpperCase()}_PORT=<free port>`);
    console.error('  A pinned port must be free; auto-picked ports are re-checked.');
    console.error('  NOT starting the test suite — its failures would be meaningless.');
    console.error('======================================================================');
    console.error('');
    process.exit(EXIT_PORT_HELD);
  }
  return ports;
}

function generateConfig(cfg, onlyList, ports) {
  cfg.emulators = cfg.emulators || {};
  for (const svc of onlyList) {
    cfg.emulators[svc] = typeof cfg.emulators[svc] === 'object' && cfg.emulators[svc] !== null
      ? { ...cfg.emulators[svc], port: ports[svc] }
      : { port: ports[svc] };
  }
  // Never leave a stale hardcoded UI port in a generated run config.
  if (cfg.emulators.ui && typeof cfg.emulators.ui === 'object' && cfg.emulators.ui.enabled !== false) {
    cfg.emulators.ui.enabled = false; // UI off for CI-style runs; free ports stay free.
  }
  writeFileSync(GEN_CFG, JSON.stringify(cfg, null, 2));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { onlyList } = opts;
  const config = readEmulatorConfig(opts.config);
  const ports = await allocatePorts(onlyList);
  generateConfig(config, onlyList, ports);

  const portSummary = onlyList.map((s) => `${s}=${ports[s]}`).join(' ');
  log(`run ports: ${portSummary}  (base config: ${opts.config}${opts.project ? `, project ${opts.project}` : ''})`);

  const childEnv = { ...process.env };
  for (const [svc, port] of Object.entries(ports)) {
    childEnv[`EMU_${svc.toUpperCase()}_PORT`] = String(port);
  }
  if (ports.firestore) childEnv.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${ports.firestore}`;
  if (ports.auth) childEnv.FIREBASE_AUTH_EMULATOR_HOST = `http://127.0.0.1:${ports.auth}`;

  const innerCmd = opts.cmd.join(' ');
  const fbArgs = [
    'firebase', 'emulators:exec',
    '--config', GEN_CFG,
    ...(opts.project ? ['--project', opts.project] : []),
    '--only', onlyList.join(','),
    `"${innerCmd}"`,
  ];

  let code = 1;
  try {
    const child = spawn('npx', fbArgs, { cwd: REPO, stdio: 'inherit', shell: true, env: childEnv });
    code = await new Promise((res) => child.on('exit', res));
  } finally {
    try { unlinkSync(GEN_CFG); } catch { /* already gone */ }
  }
  log(`done, exit ${code}`);
  process.exit(code ?? 1);
}

main().catch((err) => {
  console.error(`[P030] runner error: ${err.message}`);
  process.exit(1);
});
