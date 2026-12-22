# Local UX harness — task 011

A disposable, synthetic golf app for phone UX work. It uses the existing guarded
private-port Playwright launcher, local Auth/Firestore emulators and a built Vite
preview. It is not a production sign-in, deployment or hot-reload development
server. No Functions emulator or paid AI call is needed.

## Prerequisites

Use a fresh checkout without GitHub tokens, cloud keys or signed-in tools. Install
the exact lockfile dependencies with `npm ci`; install Playwright Chromium through
its official installer (`npx playwright install chromium`) and the Java runtime
required by the pinned Firebase tools. These setup steps need package-network
access. Test execution itself only needs loopback access and the downloaded
emulator/browser runtimes. No `firebase login` is needed.

## Interactive walkthrough

Run from the repository root.

```
npm run dev:emu
```

This starts the guarded emulator/preview servers on private ports and opens five
separate fresh browser contexts at Pixel 7 size, using en-AU and Brisbane time. After setup, keep the terminal
open and use the windows for a walkthrough. Ctrl+C stops the session and its
servers. Fixtures are disposable; no user profile/session is exported. The
harness does not remove the emulator warning. Do not use real credentials or click paid AI
features.

Headless check (captures the same five home screens, verifies fixtures and exits):

```
npm run dev:emu -- --check
npm run dev:emu -- --check --iphone-se
```

For a held 375×667 session, use `npm run dev:emu -- --iphone-se`. The default
interactive command needs a desktop/display and installed full Chromium. The
verified cloud runs used `--check` with installed Chrome Headless Shell; a headed
interactive window was not verified in that environment. `iphone-se` is a
Chromium layout profile, not an iOS/WebKit certification.

The default ports are 39099 for Auth, 38080 for Firestore, 34300 for preview,
34400 for the hub and 34500 for logging. If a port is busy, set
`E2E_PORT_BASE` before running. The [isolated runner](../scripts/run-e2e-isolated.mjs)
accepts an integer from 1024 to 55000 and defaults to 30000. Do not open the normal app
hosting URL or a PR preview for these checks.

## Fixtures and assertions

| Persona | Fixture | Verification |
|---|---|---|
| Test Player A |26 fictional historical rounds:9 nines,17 eighteens |Read back all26 records and display a numeric app index |
| Test Player B |Approved, zero rounds |Read back zero records |
| Test Pending C |Email verified, not approved |Pending visible, app hidden, approval stillfalse |
| Test Coach D |Approved coach linked to A |Coach roster actually shows Test Player A |
| Test Admin E |Approved admin |Admin tab visible |

Addresses are generated under `example.invalid`; the fixed fixture password is
only for these throwaway emulator accounts. Never reuse it for a real account.
Dates, course names and scores are invented. These fixtures exercise UX states;
they are not independent WHS/GA arithmetic conformance examples.

Sources: `tests/e2e/helpers/ux-fixtures.js` and
`tests/e2e/local-ux-harness.spec.js`. Account creation uses the real app UI and the
existing emulator-only verification helpers. Coach/admin flags and round records
are fixture writes through the loopback-only demo emulator helper. No production
permission logic is bypassed or modified by the app itself.

## Evidence and reuse

The test saves five `<persona>-home.png` files, Player A's handicap view and a non-identifying fixture
summary under its `test-results/.../ux-personas/` directory. A normal Playwright
run may clear previous test results: copy selected evidence before rerunning.
Never publish browser storage state, auth traces, raw emulator logs or real data.
The committed [acceptance report](reviews/task011-local-harness.md) includes
reviewed synthetic captures and exact verification results.

The existing harness guards remain authoritative: a fixed `demo-` project,
loopback-only emulator hosts, no server reuse, no Functions, dead proxy and
Chromium external-host denial. Each manually created persona context explicitly
keeps the dead proxy. Existing safety tests plus new launcher/fixture tests pin
those constraints.

## Screenshot runs

Both harnesses are available. Use `npm run dev:emu` for the five-persona
walkthrough above or add `-- --check` for a headless run on one layout.
For signed-out, pending, player, coach and admin screenshots on both layouts,
run `npm run ux:harness`. Its [Playwright configuration](../playwright.ux.config.js)
selects [a separate spec](../tests/e2e/ux-harness.spec.js) that creates
`docs/ux-harness-screenshots/` at run time. Git ignores that directory.
