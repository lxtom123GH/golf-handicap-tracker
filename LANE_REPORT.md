# Review fixes · 12 December 2026

**PROVEN** · The nine findings reduce to six issues. Five needed changes. Both stale-tab reports were already covered at `81ff3d6`. The table cites committed tests. Local logs and temporary probes are under `G=~/.cache/golf-fix-1212`. Line references are at `edf109c` unless marked otherwise.

## Findings

| Review | Verdict | Reproduction and proof |
| --- | --- | --- |
| A1, B1 · stale tab | **ALREADY-FIXED** · PROVEN | `810b142` reconciles edits against the stored score. `b8b2a89` distinguishes an explicit close from a missing snapshot. See `src/persistence.js:180–225,286–298,409–446` and `src/round-tabs.js:5–42`. The navigation, hide and missing-key cases passed in both unit runs (`tests/unit/round-persistence.test.js:205–213,234–242,255–263,289–297`). The two-tab Save → Home → peer reload left no live card in both runs (`tests/e2e/replay/concurrency.bench.js:95–121`, `before-replay.log:87`, `after-replay.log:78`). |
| A2 · wizard on the wrong hole | **FIXED** · PROVEN · `41da80a` | Two tests failed. West 2 accepted a late swipe from physical 19, “Use plan” kept the first hole's line and a closed wizard could still mount (`red-map.log:128–148,201–220,256`). The wizard now releases the old controller and GPS subscription before fetching. It checks the current mount and hole, and reads the plan at tap time. See `src/modules/score-input.js:363–388,433–435,488–496,564–570,1306`, `tests/unit/wizard-refresh.test.js:130–171`. The new frame is 20. All 59 focused tests passed (`green-map.log:24`). |
| A3, B4 · local confirmation | **FIXED** · PROVEN · `e6a7dd8` | Six failures included a rejected update with the original plan still cached (`red-cache.log:440–447,497`). A cache hit now has to match the owner, round, hole, shot number, planned flag, frame and all Actual coordinates. A miss leaves the stroke and Undo available and warns about the backup. No server wait. See `src/modules/score-input.js:1639–1652,1692–1707`, `src/modules/play-mode.js:724–735` and `tests/unit/quick-log-save.test.js:82–102,165–199`. All 83 focused tests passed (`green-cache.log:14`). |
| A4, B2 · deleted guest | **FIXED** · PROVEN · `6cbc3db` | After Settings confirmed deletion, Home started four cards instead of three (`red-guest-e2e.log:74–93`). Three unit cases also failed (`red-guest-import.log:62`). Successful deletion removes the UID from the picker and idle roster, refreshes both replay cards and leaves live rounds alone. Replay rechecks eligibility after loading the binders. See `src/modules/event-binders.js:135–148`, `src/modules/quick-start.js:279–284,363`. The real Settings handler and same-session emulator journey passed (`tests/unit/quick-start.test.js:273–315`, `tests/e2e/replay/guests.bench.js:5–24`, `green-guest.log:12`, `green-guest-e2e.log:73`). |
| A5, B4 · replay evidence | **FIXED** · PROVEN · `edf109c` | The original comparison treated metadata alone, a plan, an altered bend and a different document as equal (`red-replay.log:6–17`). The independent script expects a logged West shot. The test checks a finite forward line from the tee before interruption, then compares its ID, full frame and exact points on recovery, in queued offline writes and in the emulator through Save. See `tests/e2e/replay/rounds.js:59–62,79–95`, `rounds.bench.js:48–78,98`, `queue.js:21–42` and `tests/unit/replay.test.js:4–34`. Eight unit checks and four replays targeting shot step 2 passed (`green-replay.log:8`, `green-replay-e2e.log:72–81`). |
| B3 · delayed Undo | **FIXED** · PROVEN · `17286cd` | Both confirmation outcomes lost Undo with the wizard open (`red-undo.log:6–9,52`). A completed save can now update the same hole's Undo stack while the map is detached. Map gestures still need a controller. The test closes the wizard and checks that one tap sends the original shot and reversal data exactly once (`src/modules/play-mode.js:634–650,694–695,722–735`, `tests/unit/play-mode-module.test.js:160–188`). All 75 focused tests passed (`green-undo.log:12`). |

**PROVEN** · A separate Chromium check on `81ff3d6` blocked the reader's round storage events. The reader still displayed 3 when the scorer saw 5. Navigating the reader preserved 5. After Abandon, the reader's `pagehide` and reload both left the round key absent. See local `reader.bench.js:4–32`, `reader.log:70–72`. Both exits call `endRoundCleanup` (`src/oncourse.js:161–205,2322`, `src/modules/event-binders.js:973–993`).

**PROVEN** · Two manual Firestore emulator checks covered both document shapes. During replay, `EMU_FS_PORT=27860 node ~/.cache/golf-fix-1212/verify-shots.mjs` read nine different golfers' West tee shots. All nine had logical hole 1, physical 19, the line (0, 0) → (4.2, 128.3) and no `planned` field (`manual-shot-read.log:1–10`). A second browser check saved a plan, logged Actual and immediately opened the next wizard. In both runs the same document retained its intended line, gained an Actual ending at (4.1, 130.9) and changed from `planned: true` to `false`. Undo was disabled on return at `81ff3d6`. With the fix, Undo restored 0 and removed the document. See local `plan.bench.js:5–45`, `red-plan.log:78–88`, `plan.log:70–73`. To repeat these temporary browser probes, copy the matching script into `tests/e2e/replay/` and run `npm run test:replay -- plan.bench.js` or `npm run test:replay -- reader.bench.js`.

## Before and after

**PROVEN** · The starting tree was `81ff3d6`. I ran build, unit, emulator, replay and optional checks on `edf109c`, then the browser and golden suites with one more test-only change at `b2a530b` (`git log --oneline 81ff3d6..b2a530b`). I used `MISE_JAVA_VERSION=21.0.13.1+2.0.LTS` and private loopback ports. Counts below come from the logs, with pairs of line numbers in before/after order. See `suites.sh:1–29` for the commands. Its status echo lost failure exit codes, so I checked the Playwright summaries and `.last-run.json` directly.

| Command or suite | Before | After | PROVEN · local logs |
| --- | ---: | ---: | --- |
| `npm run build` | passed | passed | `{before,after}-build.log:68` |
| `npm run test:unit -- --maxWorkers=3 --testTimeout=120000 --hookTimeout=120000` | 1,783 passed | 1,800 passed | `{before,after}-unit.log:368–369` |
| `npm run test:acceptance` | 29 passed | 29 passed | `{before,after}-acceptance.log:12` |
| `npm run test:auth` / `npm run test:offline` / `npm run test:rules` | 14 / 3 / 184 passed | 14 / 3 / 184 passed | `{before,after}-auth.log:20`, `-offline.log:19`, `-rules.log:22/20` |
| `npm run test:replay -- --workers=4` | 25 passed | 26 passed | `before-replay.log:132`, `after-replay.log:125` |
| Full Playwright matrix | 342 passed, 38 skipped, 17 failed | 358 passed, 38 skipped, 1 failed | `before-e2e.log:1265–1284`, `after-e2e.log:622–625` |
| UX / GA / copy / visual capture | 10 / 2 / 2 / 2 passed | 10 / 2 / 2 / 2 passed | `optional.sh:4–19`, `{before,after}-ux.log:79`, `-{ga,copy,visual}.log:73` |
| Pinned golden journeys | 6 passed, 2 failed | 6 passed, 2 failed | `before-golden.log:249–252`, `after-golden.log:241–244` |

**PROVEN** · `node scripts/run-e2e-isolated.mjs --workers=4` ran the full browser matrix. The reviewers' 11 phone cases passed in both runs (`before-e2e.log:147–174,219–233`, `after-e2e.log:135–165,211–222`). Review A's 15-file Vitest selection also passed all 213 tests (`reviewer-units.log:34–35`). The 18 scripted rounds within the final replay covered 954 events and 848 interruptions (`awk '/passed [0-9]+ events/{e+=$4;i+=$6}END{print e,i}' after-replay.log`).

**PROVEN** · Of the 17 baseline browser failures, 12 were update checks in a `git archive 81ff3d6` build stamped `local` (`vite.config.js:11–21`, `before-e2e.log:660–661,1265–1284`). The full `update-watch.spec.js` passed 15/15 in a Git checkout at the same revision (`before-update.log:86`). Two iPhone SE tests stopped on “Account Pending” (`before-e2e-results/{flight-recorder*,round-hole-order*}/error-context.md:31`). Both passed on the same code with `--workers=1 --project=iphone-se flight-recorder.spec.js:58 round-hole-order.spec.js:72` (`before-signup.log:70`). Why the app could not read the user documents remains unresolved.

**PROVEN** · The other three failures were the same Feed readiness check (`before-e2e.log:620–635,810–825,1080–1095`). The wait lets Feed finish before measuring contrast and reflow. With only the stale failure text corrected on the baseline, the check passed on all three profiles (`feed-probe.log:74`). I committed this one-line test repair separately at `b2a530b`. Both settled states still qualify. App copy and accessibility assertions are unchanged (`src/social.js:289,313`, `git show b2a530b -- tests/e2e/accessibility-reflow.spec.js`).

**PROVEN** · One test also failed in the final matrix. The iPhone SE late-start case stopped during sign-up, before entering a score (`after-e2e.log:379`, `after-e2e-results/round-hole-order-*/error-context.md:13–33`, `tests/e2e/round-hole-order.spec.js:16–28,72–77`). All three traces show repeated attempts to read the missing user document (`auth-logs.log:5–40`, `src/auth-v2.js:379–389,500–507`). Both sign-up cases passed with one worker on `b2a530b` (`after-signup.log:70–73`). The full West nine passed on WebKit (`after-e2e.log:434`).

**PROVEN** · The independent comparison `node tests/visual/compare-results.mjs $G/base-git/style-evidence $G/final-git/style-evidence $G/comparison.json` returned 1. All 100 computed-style captures and 98 of 100 screenshots matched. In both `player-a-tab-settings.png` pairs, the flight recorder showed different queue counts and a longer cloud status added 21 px (`style-compare.log:1`, `comparison.json:570–582,1270–1282`, `src/diagnostics/panel.js:26,80`, `src/diagnostics/cloud-upload.js:175–178`).

**PROVEN** · A fresh capture on each revision (`81ff3d6` and `b2a530b`) matched all **100/100 screenshots and 100/100 computed-style records** with zero pixel tolerance. See `repeat-visual.log:76`, `repeat-final-visual.log:73` and `repeat-compare.log:1`, from `node tests/visual/compare-results.mjs $G/repeat-git/style-evidence $G/verify-git/style-evidence $G/repeat-comparison.json`.

**PROVEN** · Both golden failures predate this work. With the CI-pinned Chrome Headless Shell 155.0.8059.39, all three mismatched images were **byte-identical before and after** (`sha256sum {before,after}-golden-results/*/*-actual.png`, `golden-sha.log:1–6`). The Home references for both phones lack the Play Golf card (`808610c`, `index.html:1710–1720`). The phone scoring reference lacks the Par shortcut (`dfd498c`, `src/oncourse.js:436`). See the expected and actual images in `after-golden-results/`, `after-golden.log:155–162,222–223`, `.github/workflows/test.yml:89–99` and `docs/reviews/task016-golden-paths.md:28`. I kept the reviewed references and pixel threshold unchanged.

**PROVEN** · Local `origin/main` was already an ancestor. Both `git merge-base HEAD origin/main` and `git rev-parse origin/main` returned `39e83951e29f424cd504600308c2c977b90e4173`. No merge was needed. `git diff --exit-code 81ff3d6..b2a530b -- docs/frozen tests/golden public firestore.rules storage.rules` passed. The mapless fallback remains at `src/modules/score-input.js:403–408`, also covered by `after-e2e.log:139`.

## Decisions for Alex

1. **GUESSED** · I recommend reviewing the existing Play Golf card and Par shortcut before refreshing just the three affected reference images. The CI screenshot check will likely stay red until the approved UI and references agree.
2. **GUESSED** · Keep the immediate score and Undo when local confirmation fails. If players need explicit recovery, consider a retry using the same shot ID to avoid double counting. A cache match alone cannot establish server acceptance.
3. **GUESSED** · Keep the normal one-worker setting for journeys sharing emulator state while investigating the intermittent sign-up failures. Keep the four-worker replay as a separate concurrency check.

---

# West nine concurrency · 12 December 2026

**PROVEN** · **25/25 replays passed with four workers** on `f00795a` (`final-25.log:196,26631`). Before the fixes, an offline save could silently replace an online card, active tabs lost scores, overlapping Add handlers created two guests and an outgoing worker could restart during handoff. The reproductions below separate these defects from the unverified triggers of the two historical incidents. Base `33fcdef` on `astra/golf-concurrency-1212`. Read the previous report with `git show 33fcdef:LANE_REPORT.md`.

## Which score counts

**PROVEN** · Between devices the last **server-accepted card per golfer** wins, including a queued offline save. The winner supplies all holes and totals together. Each direct live submission retains its hole scores and putts under a unique key in the same WHS document. Both open lockers distinguish “This save” from “Another save” with the changed values. The scoring record keeps the comparison after reload. Identical scores stay quiet. See `src/oncourse.js:1870–1904,2211–2222`, `src/score-versions.js:1–26` and `src/ui.js:382,407`.

**PROVEN** · The two Chromium contexts sign in separately as the same golfer. The replay copies the live localStorage snapshot once to start from the same real West nine. The contexts then have independent caches, workers and queues. Both tap on hole 9 from par 3, one to 4 and one to 2. The online case submits both together and checks both screens against the emulator winner. Offline, 2 queues first with no server card, 4 lands, then 2 wins on reconnect. Both backups, drained queues, one matching document, both versions and reloaded history are checked. See `tests/e2e/replay/concurrency.bench.js:8–93` and `queue.js:5–43`.

**PROVEN** · Tabs sharing storage reconcile changes per golfer, hole and field for matching round IDs and rosters. Local edits advance the revision. Equal revisions take the value actually in storage. A surviving tab repairs missing independent edits. The scorer sees the peer's change and keeps their own position. Corrections to 4 and back to 3, simultaneous edits to holes 8 and 9, Save, Home and peer reload are covered in `tests/e2e/replay/concurrency.bench.js:95–121`. The tie and delayed event are forced in `tests/unit/round-persistence.test.js:256–287`.

| Fix and proof | Before | After |
| --- | --- | --- |
| **PROVEN** · `581ba6f`, `44bdbb2` · Version direct writes and watch server confirmations until cleanup or another Save. | `33fcdef:src/oncourse.js:2166–2183` replaced the document. Both callers reported success. Neither retained the other card in WHS. Both replays failed with zero versions, winners 4 and 2 (`before-devices.log:80–150`). | 2/2 passed at two workers (`after-devices.log:85`). The write and history tests went from two failures to passing (`before-versions.log`, `after-versions.log`, `tests/unit/rejected-save.test.js:396–410`, `tests/unit/rounds-history.test.js:226–244`). |
| **PROVEN** · `810b142` · Re-read storage on edits and peer notifications. Apply via `mutateList`. | The old hide guard left active edits unprotected (`33fcdef:src/persistence.js:162–188,350–373`). The peer showed 3 instead of 4. Three unit failures covered navigation, independent holes and equal revisions (`before-tabs.log:91–95`, `before-live.log:103–162`). | `src/round-tabs.js:1–42`, `src/persistence.js:180–212,391–420`. Focused suite 48/48 (`after-live.log`). |
| **PROVEN** · `b8b2a89` · Mark an explicit close and retire the same card in peers. Preserve missing-key recovery. | A hide restored a closed card (`before-close.log:33`). | 6/6 tab replays at three workers (`tabs-debug.log:2842`). See `src/persistence.js:185,220–225,286–298,409–415`, `tests/unit/round-persistence.test.js:289–297`. |
| **PROVEN** · `4ebf983` · Reconcile immediately before calculating Save totals. | A peer had written 5 but Save sent 4 before the event arrived (`before-save-edge.log:37–53`). | 50/50 focused checks (`after-save-edge.log`, `src/oncourse.js:1980–1987`, `tests/unit/rejected-save.test.js:412–422`). |
| **PROVEN** · `f00795a` · Home warns and leaves the live copy intact if a peer edited it after Save. | Home erased the peer's new 4 (`before-late.log:77–78`). | Both tab scenarios passed 3/3 each at three workers. The peer could still save the 4 and see the previous 3 (`after-late.log`, `src/oncourse.js:2309–2323`, `tests/e2e/replay/concurrency.bench.js:123–145`). |

**PROVEN** · Manual readback during the final run used `EMU_FS_PORT=28810 node --input-type=module` with `findDocs('whs_rounds', 'courseName', course)` from `tests/e2e/helpers/emulator.js:266` and `tests/e2e/replay/rounds.js:3`. Both device cards retained 4 and 2, with a winning 2 and total 34. The late tab edit retained 3 and 4, with a winning 4 and total 36. These three were gross-only. Across **58/58 cards**, `holeScores` matched `scoreVersions[lastScoreWrite]` and the gross sum matched `totalGross` (`final-schema.log:1–4`, `all-schema.log:1–4`).

## Worker handoff

**PROVEN** · The old step-1 failure still had plain `/sw.js` activated after 15 s (`/tmp/replay-verify.log:97–114`). With the original app, four Playwright workers, temporary CDP tracing and some overlapping diagnostic load on separate ports, 16/18 sessions passed. Pair Save step 45 and foursome Par step 46 failed. Both new workers reached installed in 144 ms and 508 ms respectively. Both outgoing workers stopped, immediately restarted and retained control. See `before-matrix.log:114–235` and `traces.log:3725–3734,3875–3883`.

**PROVEN** · Step 1 has a real timing race in Chromium. At four workers, alternate attempts added a 1.1 s burst of local manifest fetches every 2 ms. Quiet controls passed 6/6. Five of six busy starts still timed out at **65 s**. Only those five showed the outgoing worker restarting (`race.log:74–308`, `race-traces.log`, repeats 1, 3, 5 for pair and 3, 5 for four). The committed stress test at the original **15 s** deadline failed 5/6 before the fix, including all three pairs. All five failures recorded restarts. The single pass missed the race (`before-busy.log:76–112,284–290`, `tests/e2e/replay/handoff.bench.js:7–34`).

**PROVEN** · `457e0ea` keeps shell validation and the immediate handoff. After two seconds it requests activation once more if this script URL is still waiting. All eight stress attempts after the change recorded restarts and passed. The traces show the old worker stopping again, becoming redundant and the candidate activating (`after-busy-before-guests.log:82–111`). The timer test failed before and all 47 worker tests passed after (`before-sw.log:10`, `after-sw.log`). See `public/sw.js:96–110`, `tests/unit/sw-first-install.test.js:118–135` and the unchanged `tests/e2e/replay/interrupt.js:64–72`.

**GUESSED** · The original step-1 incident was likely the same race. Its trace does not identify the initiating request. A browser could suspend the waiting worker before the timer fires. A single retry cannot guarantee activation under continuous load.

## Fifth golfer

**PROVEN** · The historical failure had a fifth, distinct UID at Start, before any worker injection. See `~/.cache/golfreplay/matrix2.log:146–167`, the corresponding `matrix2-results/replay-rounds.bench.js-four-worker-phone/error-context.md:15–35,65` and `tests/e2e/replay/rounds.bench.js:40–60`. Ordinary setup with unchanged guest code produced **zero extras in 96 starts**. Temporary probes ran 12 repeats per script at five workers with eight handoffs, then 36 each at six workers with one handoff. That is 48 starts per roster and 192 Add clicks, separate from complete rounds (`probe.js`, `starts-probe.js`, `probe.log:141`, `starts.log:293`, `grep 'PROBE click' {probe,starts}-traces.log | wc -l`).

**PROVEN** · Disabling Add blocked future taps but a second handler receiving the same click could still issue an independent create. Binding twice yielded two writes from one click (`before-guest.log:42`). Injecting re-entry while Jo's write was pending gave two Jos in 4/4 attempts (`after-busy-before-guests.log:114–127,246–251`). `e32c44c` checks the disabled state on entry. All four injected setups then passed, including player names and owned guest IDs. A later intentional namesake still gets a fresh ID (`after-concurrency.log:125`, `after-guest.log`, `src/modules/event-binders.js:40–52,84–85`, `src/guests.js:48–78`, `tests/unit/guests.test.js:162–179`, `tests/e2e/replay/guests.bench.js:6–24`, `driver.js:21–32`).

**GUESSED** · Re-entry could explain the old extra player. The original evidence identifies neither a duplicate binding nor the guest's name. The injected click does not measure the frequency of real taps.

## Verification and limits

**PROVEN** · The inputs are fixed scripts. The Detailed pair starts West on 1 with Sam. The Simple four start on 8 with Sam, Jo and Lee. Fresh emulator identities vary. Scheduling is deliberately uncontrolled. See `tests/e2e/replay/rounds.js:3–36`, `playwright.replay.config.js:4–15`, `playwright.config.js:29–43,63–78,115–128` and `scripts/run-e2e-isolated.mjs:15–48`. Unless qualified, logs and temporary probes are local under `~/.cache/golf-concurrency/`. The following commands use private ports, run one browser suite at a time and suppress crash dumps.

```sh
export MISE_JAVA_VERSION=21.0.13.1+2.0.LTS
ulimit -c 0
npm run test:unit -- --maxWorkers=3 --testTimeout=120000 --hookTimeout=120000
E2E_PORT_BASE=20730 npm run test:replay -- --workers=4
E2E_PORT_BASE=21130 node scripts/run-e2e-isolated.mjs --project=phone sw-install-validation.spec.js abandon-round.spec.js sunday-nine.spec.js keperra-west-round.spec.js quick-start.spec.js offline-admission.spec.js
npm run test:replay -- --workers=4 --repeat-each=4 -g 'busy worker|foursome setup'
npm run test:replay -- --workers=4 --repeat-each=4 -g 'two devices|two scoring tabs|foursome setup'
npm run test:replay -- --workers=3 --repeat-each=3 -g 'leaving the locker|two scoring tabs'
```

**PROVEN** · Unit results rose from 1,770 to **1,783 passing in 187 files** (`before-unit.log:368–369`, `edge-unit.log:368–369`). The four-worker device, scoring-tab and guest repeat passed **16/16** (`after-concurrency.log:66–125`). The earlier complete run passed 24/24 before the late-edit case (`full.log:123`).

**PROVEN** · The final matrix included seven new cases and all 18 original sessions. The latter checked 954 events and 848 interruptions including 45 pair and 61 foursome worker changes (`grep -E 'passed [0-9]+ events' final-25.log`, `tests/e2e/replay/rounds.bench.js:17–101`). Both additional busy starts recorded restarts (`final-25.log:3151–3157`). The phone checks passed **13/13** for abandon, West, offline admission, quick start, Sunday nines and both rejected shell updates (`verified-ui.log:67–83`).

**PROVEN** · Startup failures were excluded from replay counts. A diagnostic copy lost its generated config during overlapping launches. Other attempts exited before tests, including an occupied Firestore port. Isolated reruns succeeded (`fixed.log:116,256`, `retry-probe.log:125`, `verified.log`, `final-25.log`). A separate local server setting every asset to `no-store` timed out on cold install. The `no-cache` control activated (`trial/cold.mjs:6–31`, `cold-no-store.log`, `cold-no-cache.log`). This is outside the measured handoff with a completed install. Hosting explicitly assigns `no-store` to `/version.json` (`firebase.json:39–43`).

**PROVEN** · No remaining local test blocker. The tests cover Chromium, one build with changing worker URLs, the demo emulators and a one-time copy of a live card. They leave physical devices, mixed builds and production unverified. Devices reconcile on Save. There is no cross-device live merge or version archive for shot chains, competition submissions or partner approvals. Each direct submission adds a hole array to the document. No legacy backfill is performed (`src/oncourse.js:2190–2237,2267–2298`, `tests/e2e/replay/concurrency.bench.js:24–93`). `git diff --check 33fcdef..f00795a` passed. The diff for auth, Firebase config, rules and the worker assertion is empty.

## Decisions for Alex

1. **GUESSED** · Confirm whether the last server-accepted card should remain official when an older offline edit arrives late. If that requires approval, keep one scorer per golfer until a review flow exists.
2. **GUESSED** · Decide how long to retain submitted scores. Repeated submissions grow the document and older clients using a replacement write could erase the version map.
3. **GUESSED** · Keep the 15 s check and repeat the busy Start test before releases. Verify a real build change and an offline return on a handset before wider rollout.
