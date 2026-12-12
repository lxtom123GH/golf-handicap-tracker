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
