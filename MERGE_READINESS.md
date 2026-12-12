# Golf tracker · Dot and Alex's merge review

**PROVEN locally** · All HIGH and MEDIUM findings have fixes and regression tests. On `65bdf6b`, 1,827 unit tests, 359 browser tests, 27 replays and 8 pinned golden journeys passed. The browser matrix skipped the same 38 cases as `1876882`. See [the evidence by finding](LANE_REPORT.md) for the complete results and emulator readbacks.

**PROVEN behavior** · A peer's explicit close stops Save and late shot writes even before the event arrives. Independent stats, par edits and confirmed shots survive the tested races. Both tabs render the corrected card. A non-admin host saved all nine holes for a protected guest (`tests/unit/rejected-save.test.js:424–563`, `tests/unit/round-persistence.test.js:270–430`, `tests/e2e/replay/concurrency.bench.js:95–132`, `tests/e2e/replay/guests.bench.js:6–27`).

**PROVEN scope** · Live reconciliation requires matching local rounds and rosters. Equal revisions take the stored value. Recovery retains saved shots and plans by ID. Only the last explicit close is recorded (`src/persistence.js:173–228,298–313`, `src/round-tabs.js:1–37,78–110`, `src/round-storage.js:1–18`). On separate devices the last server-accepted submission per golfer wins, including a late offline submission (`tests/e2e/replay/concurrency.bench.js:25–93`).

**PROVEN visual limit** · The separate zero-tolerance comparison still exits 1. Its last run matched 100/100 styles and 98/100 screenshots. Two Admin images differed in the selected import user. The same images appeared on opposite revisions in the first run. Two empty chart captures in the second run showed the plotted lines on the first and last runs ([comparison evidence](LANE_REPORT.md#full-verification)).

**GUESSED · NON-BLOCKING** · Ready for Dot and Alex to review the three refreshed Home and scoring references in `c58dd53`. The optional screenshots appear sensitive to fixture order and timing. Confirm hosted CI and handset chart rendering before release. Older clients, unavailable storage, guest deletion on another device and writes already in flight can bypass local coordination. Watch storage use as shot histories and submitted versions accumulate.

## Verify locally

**PROVEN commands** · Use a clean Git checkout with JDK 21, cached npm packages, Firebase emulators and Playwright Chromium and WebKit. Local versions were Node 26.14.0 and Temurin 21.0.13.1 (`node -v`, `java --version`). CI uses Node 24. For a cold cache use `npm ci` and the browser installation steps in `.github/workflows/test.yml:40–59,81–99`, setting the executable to its CI path.

```bash
set -e
export MISE_JAVA_VERSION=21.0.13.1+2.0.LTS
export GOLDEN_CHROME_EXECUTABLE="$HOME/.cache/golf-fix-1212/chrome-headless-shell-linux64/chrome-headless-shell"
out=$(mktemp -d)
npm ci --offline --no-audit
npm run build
npm run test:unit -- --maxWorkers=3 --testTimeout=120000 --hookTimeout=120000
TZ=UTC node_modules/.bin/vitest run $(git diff --name-only 39e8395...HEAD -- tests/unit) --pool=threads --maxWorkers=3 --testTimeout=120000 --hookTimeout=120000
for suite in acceptance auth offline rules; do npm run "test:$suite"; done
E2E_PORT_BASE=17100 node scripts/run-e2e-isolated.mjs --workers=4 --output="$out/e2e"
port=17600
for suite in golden ux ga copy visual; do
  workers=2
  if [[ $suite == golden || $suite == ux ]]; then workers=1; fi
  E2E_PORT_BASE=$port node scripts/run-e2e-isolated.mjs --config="playwright.$suite.config.js" --workers=$workers --output="$out/$suite"
  port=$((port + 50))
done
E2E_PORT_BASE=13600 npm run test:replay -- --workers=4 --output="$out/replay"
git diff --check 39e8395..HEAD
git diff --exit-code 1876882..HEAD -- docs/frozen public firebase.json firestore.rules storage.rules .github src/course-data.js
```
