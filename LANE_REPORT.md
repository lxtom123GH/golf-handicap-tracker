# Interrupted West nines · 12 December 2026

**PROVEN** · **18/18 sessions passed** in 3.4 minutes on `98566a0` with `npm run test:replay -- --workers=4` and no concurrent browser suite. The pair and foursome supplied **106 distinct event boundaries**. Eight interruptions per boundary across 16 sessions gave **848 interruptions**. With both uninterrupted controls the bench checked **954 events** and read back **54 saved cards** from the local Firestore emulator. See `matrix3.log` and `tests/e2e/replay/rounds.bench.js:17–101`.

**PROVEN** · The bench exposed a lost shot on restore, stale tabs rolling back scores, and a map shot missing from the emulator after a crash. The fixes and their individual regression tests are listed below. The final run includes all previously failing scenarios. One earlier run showed an extra guest. The cause remains unknown.

## Running the bench

**PROVEN** · Work started on `astra/golf-replay-1212` at `c2713c0`. Read the previous report with `git show c2713c0:LANE_REPORT.md`. The opt-in runner inherits the phone profile, localhost preview, demo-only Auth and Firestore emulators, external network blocks and refusal to reuse servers. See `package.json:19`, `playwright.replay.config.js:4–14`, `playwright.config.js:29–43,63–78,115–128` and `scripts/run-e2e-isolated.mjs:15–48`.

```sh
npm ci --no-audit --no-fund
npx playwright install chromium --only-shell
npm run test:replay -- --workers=4
REPLAY_AT=2 npm run test:replay -- -g 'pair kill'
node --input-type=module -e "import {rounds,events} from './tests/e2e/replay/rounds.js'; console.log(JSON.stringify(rounds.map(events),null,2))"
```

**PROVEN** · A run plays a whole nine with a new verified emulator account and owned guests. By default each interrupted run repeats one fault at **every** event, including Start, each input, advances, Finish and Save. `REPLAY_AT=2` isolates the crash at step 2 while checking the whole card. The Node command prints both complete JSON logs for inspection. Setup and opening the group sheet are driver actions. See `tests/e2e/replay/driver.js:5–70` and `rounds.bench.js:17–59` in that directory.

**PROVEN** · Edit the rows in `tests/e2e/replay/rounds.js:7–36` to change the scripts. Each row is a hole in playing order and each column is a golfer. Lines 38–98 expand the inputs into an event log with independent expected snapshots. Playwright attaches `events.json` to each run for reporters that retain attachments. The first mismatch stops that run and prints the step (from 1), action, player (from 0) when applicable, hole and assertion diff. `tests/unit/replay.test.js:4–33` pins the cards and first-error behavior.

**PROVEN** · The Detailed pair starts on hole 1, draws Actual on physical 19, uses Par, +, − and putts, and finishes on 38 and 37. The Simple foursome starts on 8, wraps through 9 to 1 and finishes on 36, 38, 38 and 36. The runner compares all players' score keys and putts before and after each interruption, checks the hole, map, shot chain and UI, then verifies the backup and one emulator document per golfer including every hole and total. The read-only queue check uses the installed Firestore SDK's IndexedDB mutation store. It verifies offline shot and round writes before and after interruption and checks for an empty round/shot queue online. See `tests/e2e/replay/rounds.bench.js:43–99`, `queue.js:5–43` and `src/firebase-config.js:85–90,105–118`. The app's live card remains in localStorage.

## Failures and repairs

**PROVEN** · Both controls passed on the original app. An earlier launcher exited before running tests. In the first three interrupted pair trials, the reader tab lost the score at step 2 and the reload and kill trials first detected the lost shot at step 3. Waiting for the restored hub before reading storage exposed the missing shot one event earlier. See `control{,2}.log`, `interrupt.log`, `before-fixes.log` and `tests/e2e/replay/interrupt.js:92–97`.

**PROVEN** · With the original app and bench at `6000886`, `npm run test:replay -- --workers=4 -g 'pair (reload|kill|two-tabs)|four two-tabs'` failed 4/4 at step 2. After `d1c45fd` and `29138c0`, the same four runs with `REPLAY_AT=2` passed. Four pair checks of the control and one interruption per reload, kill and offline run also passed (`queue-smoke.log`). The first full matrix at `8e1a151` with five workers passed **15/18**. The table gives the first divergence for each affected session in those runs.

| First divergence | Evidence and fix |
| --- | --- |
| Pair reload and kill, step 2. The current shot list lost shot 1 on physical 19. | `d1c45fd` keeps shots matching the approved golfer, round and hole on first render, then clears on navigation. See `src/oncourse.js:341–355` and `tests/unit/storage-resilience.test.js:119–132`. |
| Second tab, step 2. The second tab erased a stroke on hole 1 for the pair and a Par of 4 on hole 8 for the foursome. | `29138c0` stops writes during hydration and checks for a newer snapshot on hide. See `src/persistence.js:10–16,217–242,359–373` and `tests/unit/round-persistence.test.js:205–224`. |
| Full matrix, second tab. Pair step 25 lost Sam's 5 on hole 5. Foursome step 4 rolled Sam's 5 back to 4 on hole 8. | A diagnostic rerun passed the pair and caught the foursome’s peer writing its old 3 twice after a 4 on hole 9, step 10 (`diag/tabprobe.log:140–189`). `5a89303` skips unchanged hide writes even when the peer still reads the old value. Missing-key recovery and quota retries remain. See `src/persistence.js:182–208,347–353` and `tests/unit/round-persistence.test.js:225–244`. |
| Full matrix, pair kill, step 2. The local score and shot survived, but the emulator returned no shot within 10 seconds. | `259603b` waits for a cache-only read before confirming the map shot. The stroke is immediate and the cloud write remains asynchronous. Cache failure keeps Undo and warns the golfer. The driver now waits for the logged message as well as the drawing tool disarming. See `src/modules/score-input.js:1453,1659–1671`, `src/modules/play-mode.js:716–736`, `tests/unit/quick-log-save.test.js:79–101` and `tests/e2e/replay/driver.js:54–65`. |

**GUESSED** · The renderer likely crashed before the local transaction finished. The readback cannot establish the exact instant.

**PROVEN** · The installed SDK schedules writes and cache reads on the same async queue (`node_modules/@firebase/firestore/dist/common-091f2944.esm.js:18532–18549,18666–18669`).

**PROVEN** · The second matrix (`2b4a32c`, five workers) passed **16/18** including every previously failing scenario. Both failures occurred in the worker runs. The pair timed out waiting 15 s for the new worker after Sam’s + on hole 6, step 29. The foursome had five players at Start on hole 8, step 1, before the first worker change. `98566a0` adds checks for each guest added and the emulator guest list, and reports the controller URL and state on timeout. The deadline remains 15 s. See `matrix2.log`, `tests/e2e/replay/driver.js:21–32` and `interrupt.js:64–72`.

**PROVEN** · After the final matrix, `REPLAY_AT=29 npm run test:replay -- -g worker --workers=3 --repeat-each=3` passed **6/6** with new accounts (`workers-recheck.log`). Each trial included guest setup, a worker change at step 29 and all checks through Save. These runs are separate from the 848 interruptions above.

**GUESSED** · Heavy concurrent I/O could explain the activation timeout. The extra guest’s origin remains unknown. Neither failure establishes a defect in the service worker or guest code.

## Verification

**PROVEN** · The Chromium phone profile runs the interruptions defined in `tests/e2e/replay/interrupt.js:3–97` and `rounds.bench.js:29–64`. Each cell gives boundaries passed over boundaries attempted in one continuous session. Checks after a reload wait for the approved round screen. At Save, the reload, kill, offline and quota runs all check queued cards offline before reconnecting.

| Scenario | Pair | Four | Interruption |
| --- | ---: | ---: | --- |
| `kill` | 45/45 | 61/61 | Chromium renderer crash via CDP and a new page in the same context |
| `offline` | 45/45 | 61/61 | Network off, reload served by the worker, reconnect |
| `two-tabs` | 45/45 | 61/61 | Same account in a second tab, reloaded after the scorer's next actions |
| `reload` | 45/45 | 61/61 | Browser reload |
| `worker` | 45/45 | 61/61 | New script URL in the same scope, wait for the new active controller |
| `gps-timeout` | 45/45 | 61/61 | Error code 3 on the cold GPS watch, verify retry remains possible |
| `gps-denied` | 45/45 | 61/61 | Error code 1, verify stop and retry the watch for the next fault |
| `quota` | 45/45 | 61/61 | Fail the first live write. At Finish simulate a missing key and hide. At Save reject every backup write and verify the warning |
| `control` | 45/45 | 61/61 | Same inputs without interruptions |

**PROVEN** · `npm run test:unit -- --maxWorkers=3 --testTimeout=120000 --hookTimeout=120000` passed 1,761 tests in 186 files before and 1,770 in 187 files after. The regression tests for shot retention, the stale tab, redundant writes and local shot confirmation each failed before their fixes. A final `npx vitest run --maxWorkers=3 tests/unit/{contracts,e2e-demo-safety,replay,storage-resilience,round-persistence,quick-log-save}.test.js` on `98566a0` passed 57/57 (`recheck-unit.log`).

**PROVEN** · The disk quota on `/tmp` prevented an earlier run from starting tests. I used Java 21, Chromium headless shell 149 and `TMPDIR=$HOME/.cache/golfreplay`, switching temporary browser and Java files to a private directory under `/dev/shm` for the isolated reruns. I used `ulimit -c 0` during crash testing to avoid core dumps.

**PROVEN** · `node scripts/run-e2e-isolated.mjs --project=phone keperra-west-round.spec.js sunday-nine.spec.js mapless-shot.spec.js one-tap-logging.spec.js offline-admission.spec.js` passed **11/11 before** and **11/11 after** in isolation (`E2E_PORT_BASE=35000` after). These include mapless scoring, one-tap Undo and three offline admission refusals. Both launchers ran `npm run build` with Vite’s large-chunk warning.

**PROVEN** · An intervening phone run alongside the second matrix passed **9/11** on a `git checkout-index` copy with matching source (`diff -qr`, stamp `local`, `E2E_PORT_BASE=33000`). West GPS showed 351 m instead of 383 m. The one-tap check saw 0 instead of 1 and the screenshot said “GPS lost” with a prompt to draw. See `tests/e2e/keperra-west-round.spec.js:76,147`, `tests/e2e/one-tap-logging.spec.js:175–176`, `src/modules/play-mode.js:625–627` and `src/quick-log.js:85–89`. Neither test was changed.

**PROVEN** · Local evidence under `~/.cache/golfreplay/` includes `west-events.json`, `{before,final}-unit.log`, `before-{shot,tabs,race,ack}.log`, `before-ui.log`, `ui/after-ui.log`, `regression/test-results/`, `recheck-ui.log`, `{before,after}-fixes.log`, `diag/tabprobe.log` and `matrix{1,2,3}.log`.

**PROVEN** · `git diff c2713c0..98566a0 --check` passed. The diff for `src/auth-v2.js src/state.js src/firebase-config.js public/sw.js firestore.rules` is empty. Scoring still uses `mutateList` (`src/oncourse.js:447–458`, `src/modules/score-input.js:1403–1413`). Approval and ownership checks remain at `src/auth-v2.js:400–417,478–482` and `src/persistence.js:300–321`.

## Limits and decisions for Alex

**PROVEN** · Only local demo accounts and the browser profile were exercised. The worker installs the same build under a changed URL. GPS and quota errors are injected. The second tab reads the round and reloads after changes. Simultaneous edits, a real handset, field GPS, a device with all storage exhausted, a different deployed build and production sync remain unverified. For a shot or a Save, the crash follows the shot confirmation or the observed queued save. There is no guarantee for a kill during an unfinished input. See `driver.js:35–70`, `interrupt.js:5–96` and `rounds.bench.js:40–64` under `tests/e2e/replay/`. No outstanding blocker for the local bench.

1. **GUESSED** · Keep one scorer per round until Alex decides how to resolve conflicting edits from two active tabs.
2. **GUESSED** · Run the full matrix before releases and use `REPLAY_AT` for focused checks while editing. Recheck the queue reader when upgrading the Firestore SDK.
3. **GUESSED** · Field-test a West nine with a real phone, a partner, a dead zone and a reopen before wider rollout.
