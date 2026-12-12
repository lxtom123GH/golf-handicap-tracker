# Sunday nine · 12 December 2026

## Changes and evidence

### 1. Use the same hole on every map · `51d84ff`

**PROVEN** — The editor, shot wizard, live map, GPS and Big Numbers resolve the tee's physical hole. Scores keep their scorecard keys. West 1 opens club hole 19. Where a legacy tee is missing, the layout supplies the number only if its tees agree. See `src/play-mode.js:45–58`, `src/modules/event-binders.js:1064`, `src/modules/score-input.js:376`, `src/modules/play-mode.js:306` and `src/oncourse.js:50`.

**PROVEN** — `npx vitest run tests/unit/round-hole-mapper.test.js` exercises the editor handler on 162 layout, tee and hole combinations against the shipped geometry. On `39e8395` it found 18 correct, 36 wrong and 72 missed. The same check on `51d84ff` found **108/108 correct**, zero wrong and zero missed. The other 54 have no geometry and get no substitute. The test also checks a missing tee.

### 2. Keep West available after a failed download · `f4c03de`

**PROVEN** — `src/hole-overlay.js:20,42–64` imports the existing course file. On download failure West has **9/9** mapped holes, up from **0/9**. The next load retries. Other clubs still allow mapless play. The compact JSON measures 6,441 bytes with Node's `gzipSync(JSON.stringify(JSON.parse(readFileSync('public/courses/keperra.json'))))`. The app’s transfer size was not measured. No aerial images or new holes were added.

**PROVEN** — `public/sw.js:26–41,126–140` validates cached and refreshed course responses. A 200 HTML page, malformed JSON or empty geometry cannot replace a valid course. `npx vitest run tests/unit/keperra-offline.test.js tests/unit/sw-course-refresh.test.js tests/unit/gps-course-greens.test.js tests/unit/round-hole-mapper.test.js` passed all 18 tests.

### 3. Play or resume from Home · `808610c`

**PROVEN** — PLAY GOLF uses the Handicap dashboard (`index.html:1707–1718`). It shows the latest eligible setup for the signed-in golfer, the group, tee, length, start hole and available map count. During a round, More → Home offers Resume round. The button returns to the live round without starting another one. See `src/modules/quick-start.js:76–85,109–162,268–313` and `src/oncourse.js:1709–1713`.

**PROVEN** — The original setup and Start path still check the roster, ratings, current account and an in-flight start. Missing or invalid stored starts default to hole 1 (`src/last-setup.js:59–60,124`, `tests/unit/quick-start.test.js:123–147`). The category stays calculation-only (`src/handicap-category.js:1–19`). Home flags gross scoring when a category is missing and offers setup for a Daily Handicap. The original approval and ownership gates remain in `src/auth-v2.js:457–481` and `src/persistence.js:280–320`. The targeted quick-start, last-setup, start-guard, More sheet and contract suites passed 65 tests.

### 4. Set Par explicitly · `dfd498c`

**PROVEN** — Par sets only the chosen player's current score. Untouched holes stay absent from the saved scores. Plus and minus still adjust one stroke. All three actions use `mutateList`, refresh derived GIR and save the final hole (`src/oncourse.js:424–455`, `tests/unit/round-persistence.test.js:74–101`). The targeted persistence, fairway, order and contract tests passed 28/28.

**PROVEN** — A tap count using `PARS` and `SCORES` from `tests/e2e/keperra-west-round.spec.js:42–46` gives **77 → 51 taps**. The original uses 51 strokes, 18 putts and eight advances. Starting each hole with Par takes nine Par taps, 16 adjustments and the same 26 other taps. Setup and Finish are excluded. No player timing data.

### 5. Keep incomplete nines out of pairing · `089ad21`

**PROVEN** — Finish explains the exclusion and saves it per golfer (`src/oncourse.js:597,2011–2021,2097–2103`). Past hole-by-hole entries also retain the actual holes and gross (`src/app-v4.js:602–610`, `src/whs.js:809–815`). History shows the exclusion without an Include action (`src/ui.js:362–366,393–431`). The existing rules for 18s are unchanged.

**PROVEN** — On `39e8395` a synthetic rated nine with zero, one or eight positive hole scores paired with a full nine in **3/3** cases. Now **0/3** pair, even with no exclusion flag on an old card. Two completed nines still pair. See `tests/unit/ga-pairing.test.js:21–29`, `tests/unit/unscorable-tee.test.js:191–206`, `src/finish-holes.js:46–58`, `src/round-validity.js:14–15` and `src/differential.js:10`. Totals-only records give no evidence of which holes were played and retain their prior treatment.

## Verification

**PROVEN** — Baseline `39e8395` and changed build `8b897dd` used the same worktree dependencies from `npm ci --no-audit --no-fund`. The full browser runs overlapped in separate directories, using different local ports and the offline `demo-golf-tracker` project. The changed browser run used a clean `git checkout-index` copy. Both `dist/version.json` files matched their source commits. `git diff 39e8395..HEAD -- src/auth-v2.js src/persistence.js src/state.js firestore.rules` is empty.

### Unit tests

**PROVEN** — All tests passed across the main runs and targeted reruns. Files that did not start are counted once after a successful rerun.

| Build | Full run | Rerun | Unique passing tests |
| --- | --- | --- | --- |
| Before | 1,437 passed, 2 discovery timeouts, 19 worker startup failures | 20 files, 281 passed | **1,718 in 183 files** |
| After | 1,656 passed, 4 worker startup failures | 4 files, 80 passed | **1,736 in 185 files** |

**PROVEN** — Ran `npm run test:unit -- --testTimeout=120000 --hookTimeout=120000 --exclude="scratch/**"` with `--pool=threads --maxWorkers=2` before and `--maxWorkers=1` after. The baseline also used `--exclude="tests/unit/round-hole-mapper.test.js"` to keep the comparison to the original tests. Retried affected files with `npx vitest run`. The four files rerun after the change were `ga-rounding`, `insights`, `my-bag` and `play-mode-v2`. An earlier baseline run had three failures and 28 worker errors. A supplemental VM pool attempt produced additional failures and was stopped. The table uses the isolated runs. Local logs are in `%TEMP%\golf-play-{base-thread,base-last,after-unit,after-4}.log`.

### Browser tests and stored results

**PROVEN** — Ran `npm run test:e2e -- --config=playwright.sunday.local.js` on both production builds. The initial default baseline attempt timed out at server startup. The temporary config imported `playwright.config.js` and only extended its two web-server startup timeouts to 600,000 ms. Both full runs kept one worker, zero retries, the configured projects and all assertions. See the local logs `%TEMP%\golf-play-base-e2e.log` and `%TEMP%\golf-play-after-e2e.log`.

| Build | Passed | Failed | Skipped | Total |
| --- | ---: | ---: | ---: | ---: |
| Before | 340 | 10 | 38 | 388 |
| After | 353 | 6 | 38 | 397 |

**PROVEN** — On the original build, three Feed assertions failed. The seven other failures were West GPS, the UX persona harness, offline admission and flight-unseen on phone, one-tap logging and social directory on iPhone SE, and Play again on desktop. All seven passed on the changed build. These runs do not establish why those results varied.

**PROVEN** — `npm run test:e2e -- --config=playwright.sunday.local.js --last-failed` reran all six failures on the changed build. Tempo, the cached practice plan and the admin screenshot passed on retry. **Three Feed checks still fail** on phone, iPhone SE and desktop. `tests/e2e/accessibility-reflow.spec.js:54` expects “Error loading activity” or “Follow some players”. `src/social.js:313` displays “Could not load recent activity.” The assertion stops the rest of that audit on both builds. I left the unrelated Feed code and assertion unchanged. See `%TEMP%\golf-play-after-retry.log`.

**PROVEN** — All nine new checks passed. On phone, 375 × 667 Chromium and desktop, blocked course downloads still showed the West map. After a reload Home replayed hole 8 (club hole 26) with the guest, then resumed the same round with its score. Firestore emulator readback confirmed the excluded live eight-hole card held eight scores totalling 32, and the partial manual card kept five strokes on hole 8. See `tests/e2e/sunday-nine.spec.js:29–115`. The full West journey passed on both phone sizes and WebKit, including offline recovery. The stored card had 51 strokes, 18 putts, 16 Stableford points and adjusted gross 47. The differential was 10.4 (`tests/e2e/keperra-west-round.spec.js:82,234–258`).

**PROVEN** — `npm run build` passed with the Vite large-chunk warning. Searching the JavaScript listed in `dist/offline-shell.json` for the tee and green-centre coordinates of each West hole found 0/9 before and 9/9 after. `git diff 39e8395..HEAD --check` passed.

## Limits and decisions

**PROVEN** — An empty gross-only card with no stroke index or no Daily Handicap has a zero adjusted gross. The existing Firestore rule requires a positive value (`firestore.rules:386–391`). The app retains its local backup and refusal handling (`src/oncourse.js:1858,2056–2059,2236`). An empty rated card was checked using a mocked write (`tests/unit/unscorable-tee.test.js:191–206`). The confirmed emulator readbacks cover actual scored cards. No rules were changed.

**PROVEN** — Testing used browser profiles and emulator accounts (`playwright.config.js`, `tests/e2e/helpers/emulator.js`). No physical handset, real round, family group or second-device production sync was available. No data on time saved, field GPS accuracy or on-course usability.

### What Alex must decide

1. **GUESSED** — Keep incomplete nines outside pairing until an Australian rules review establishes the correct treatment of eight holes, including whether to revisit historical cards. I recommend retaining this interim guard so an unsupported score cannot change a completed pair.
2. **GUESSED** — Decide whether unscored, gross-only rounds need cloud history. I recommend keeping the existing positive-score rule and treating those as local backups pending a separate data design.
3. **GUESSED** — Decide when to field-test this build. I recommend a real West nine with a mid-round offline reopen, reconnect and second-device score check before wider use. Include a player who uses Par and one who scores stroke by stroke.
