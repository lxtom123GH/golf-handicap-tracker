# Final review · 13 December 2026

**PROVEN** · All twelve findings are **FIXED** in this pass, including the three MEDIUM ratings. This section supersedes the older stale-tab, per-field and golden conclusions. The older hide/reload checks missed submission before delivery of a close event, and the previous merge treated each hole's stats as one field. The two UI additions are on this branch after `39e8395` (`git log --oneline 39e8395..HEAD`). See [merge readiness and exact commands](MERGE_READINESS.md).

**PROVEN** · Compared the lane start `1876882` with `65bdf6b`. File lines below refer to the latter. Local evidence lives in `G="$HOME/.cache/golf-final-1212"`. Each row cites the failing check and the passing run. Focused pass counts include neighboring tests.

**PROVEN** · With the same three final regression files on both revisions, **25 of 91 failed before, all 91 passed after** (`final-1876882.log:1870–1871`, `final-65bdf6b.log:11–12`). To repeat, use `files=$(git diff --name-only 1876882..65bdf6b -- tests/unit)` and `node_modules/.bin/vitest run $files --maxWorkers=2 --testTimeout=120000 --hookTimeout=120000` on each installed checkout. In a disposable clone checked out at `1876882`, first bring over just the tests with `git restore --source=65bdf6b -- $files` (`unit-contrast.sh:1–13`).

| Review | PROVEN change | PROVEN regression evidence |
| --- | --- | --- |
| A1, B1 · closed Save | `028aedc` checks the explicit close before hydration and submission. A stale tab retires its in-memory card and stops before any WHS, competition, partner or backup write. A missing key alone still allows Save (`src/round-storage.js:1–10`, `src/persistence.js:173–175,277,425–438`, `src/oncourse.js:1991–1993`). | Repeated taps with either an empty key or a replacement card, lost-key control and stale hydration in `tests/unit/rejected-save.test.js:424–462`, `tests/unit/round-persistence.test.js:214–229`. Two failures → 68 passed (`red-close.log:366`, `green-close2.log:14`). |
| A2, B2 · same-hole stats | `9efef94` advances each statistic and competition rule separately, including zero, false and deleted flags (`src/round-tabs.js:19–27,39–74`). | Fairway, putts and GIR in different orders, competing writes and two rules in `tests/unit/round-persistence.test.js:292–323`. Four failures → 64 passed (`red-stats.log:252`, `green-stats.log:12`). |
| A3, B4 · pars | `a8186a5` merges pars by hole and carries them through Save, backup and locker exit (`src/round-tabs.js:29–37`, `src/persistence.js:198–227`, `src/oncourse.js:2300,2319–2334`). | Pars 3 and 5, two golfers, independent holes and changes before and after submission in `tests/unit/round-persistence.test.js:270–282`, `tests/unit/rejected-save.test.js:498–537`. Four failures → 79 passed (`red-par.log:253`, `green-par2.log:14`). |
| A3 · shot recovery | `e00b853`, `8d24083`, `65bdf6b` reconcile by shot ID. Moving holes keeps other chains in the recovery snapshot. Undo retains the deletion revision. Home preserves a later plan even on a different hole (`src/round-tabs.js:9–28,78–110`, `src/persistence.js:21–27,198–228,468`, `src/oncourse.js:355–365,2319–2334`). | Putt with and without notification, reload, independent shots, missed add and Undo, plan-only and navigation-only changes in `tests/unit/round-persistence.test.js:350–430`, `tests/unit/rejected-save.test.js:539–563`. Four, one and two failures → 146, 147 and 83 passed (`red-shots.log:311`, `green-shots2.log:22`, `red-tombstone.log:136`, `green-tombstone.log:22`, `red-plan-exit.log:167`, `green-plan-exit.log:12`). |
| A4 · live guests | `7869359` checks the UID before and after loading the delete handler, including a shared snapshot when Settings opened first. Start in the same tab refuses a guest while deletion is pending (`src/modules/event-binders.js:132–169,755–759`, `src/round-storage.js:12–18`). Ownership rules remain in force (`firestore.rules:42–47,387–388`). | Same name, live, starting, peer and pending cases in `tests/unit/quick-start.test.js:273–321`. Four failures → 71 passed (`red-pending-guest.log:61`, `green-guest.log:14`). “Kai deleted.” → three guest replays passed, including non-admin Save (`red-guest-e2e.log:79`, `green-guest-e2e.log:74`, `tests/e2e/replay/guests.bench.js:6–27`). |
| A5 MEDIUM, B3 HIGH · wizard | `16411c3` closes the overlay, tears down capture and restores navigation. Plan and Log validate the live shot, including after a pending capture (`src/oncourse.js:162–169`, `src/modules/score-input.js:981–995,1053,1305–1329`). | Real wizard, queued and delivered closure, late Log, Plan and auto-open in `tests/unit/rejected-save.test.js:464–496`. Two failures → 157 passed (`red-wizard.log:348`, `green-wizard.log:26`). |
| B5 MEDIUM · independent displays | `cab91da` checks storage once, then each tab's rendered Finish total and every hole in Review before navigating (`tests/e2e/replay/concurrency.bench.js:109–130`). | In the temporary control, blocking the scorer's storage event let both old assertions pass while Finish showed 36 instead of 37 (`control/tests/e2e/replay/concurrency.bench.js:95–140`, `red-replay-view2.log:70–80`). Normal delivery passed both tab scenarios (`green-replay-view.log:75`). |
| A6 MEDIUM, B6 HIGH · golden gate | `c58dd53` updates only the two Home references for Play Golf (`808610c`, `index.html:1710–1720`) and the phone scoring reference for Par (`dfd498c`, `src/oncourse.js:441`). Both controls now have explicit visibility checks on both phones (`tests/golden/journeys.spec.js:149–162`). | Two reproducible failures → 8/8 twice (`baseline-golden-repeat.log:241–244`, `green-golden.log:79`, `after-golden.log:79`). The version check, masks and 0.5% tolerance are intact (`tests/golden/journeys.spec.js:4–6,25–31`, `playwright.golden.config.js:5–8`, `git diff 1876882..65bdf6b -- tests/golden`). |

## Emulator readback and independent checks

**PROVEN** · With storage events held back in Chromium, a peer saving after Abandon created one WHS document before the fix and zero after. A peer putt left zero confirmed shots after reload before and one with its original ID and line after. The stored hole changed from par 4, fairway 0 to par 5, fairway 1, with gross 4 and one putt in both runs (`card.bench.js:6–40,58–86`, `red-card.log:70–81`, `green-card.log:70–79`).

**PROVEN** · Checking only after Log missed the wizard bug in the first probe (`red-card.log:74–75`). Checking before the tap and allowing the write to settle reproduced a visible wizard and a shot containing only UID and timestamp. The fixed tab restored Settings before Log and stored no shot (`wizard.bench.js:28–48`, `red-wizard-view.log:70–77`, `green-wizard-view.log:70–74`). To repeat either local probe in a disposable checkout, run `cp "$G"/{card,wizard}.bench.js tests/e2e/replay/`, then `E2E_PORT_BASE=16630 npm run test:replay -- card.bench.js wizard.bench.js --workers=1`.

**PROVEN** · During the final replay, `EMU_FS_PORT=21680 node "$G/check-guest.mjs"` verified that Kai's owner was a non-admin, the owner UID matched, the nine holes equaled the winning score version and the gross sum was 35 (`check-guest.mjs:1–12`, `after-guest-read.log:1–15`, `after-replay.log:85`).

**PROVEN** · I visually reviewed the three replacement images. Each matched both original captures byte for byte. For each `profile` and `name` in `git diff --name-only 1876882..65bdf6b -- tests/golden/baselines`, I used `cmp "tests/golden/baselines/$profile/$name.png" "$G/$run/journeys-five-stable-synthetic-screens-$profile/$name-actual.png"` with `run=before-golden-results` and `run=baseline-golden-repeat-results` and the name without its extension. The cached Chrome archive matched the CI SHA-256 (`sha256sum ~/.cache/golf-fix-1212/golden-chrome.zip`, `.github/workflows/test.yml:89–99`).

## Full verification

**PROVEN** · The table gives completed runs, with log lines in before/after order. Commands are in [MERGE_READINESS.md](MERGE_READINESS.md) and local `suites.sh`. Separate Git checkouts used private emulator ports. Interrupted baseline jobs and two web server startup failures were rerun on the same revision (`before.status`, `startup-visual.log:5`, `startup-replay.log:9`). The first baseline golden run also timed out on the phone nine. A full rerun passed that case and reproduced only the screenshot failures (`before-golden.log:68–84,261–265`, `baseline-golden-repeat.log:68–77,241–244`).

| Suite | Before | After | PROVEN · local logs |
| --- | ---: | ---: | --- |
| Build | passed | passed | `{before,after}-build.log:68` |
| Unit, 187 files | 1,800 | 1,827 | `{before,after}-unit.log:368–369` |
| Changed unit files in UTC, 18 files | 278 | 305 | `baseline-utc.log:40–41`, `utc.log:40–41` |
| Acceptance | 29 | 29 | `{before,after}-acceptance.log:12` |
| Auth / offline / rules | 14 / 3 / 184 | 14 / 3 / 184 | `{before,after}-auth.log:20`, `{before,after}-offline.log:19`, `before-rules.log:19`, `after-rules.log:20` |
| Full Playwright matrix | 359 passed, 38 skipped | 359 passed, 38 skipped | `{before,after}-e2e.log:579–580`, including the WebKit round at `after-e2e.log:429` |
| Four-worker replay | 26 | 27 | `before-replay.log:125`, `after-replay.log:126` |
| Pinned golden journeys | 5 passed, 3 failed, then 6 passed, 2 failed | 8 passed | baseline logs above, `after-golden.log:79` |
| UX / GA / copy / visual capture | 10 / 2 / 2 / 2 | 10 / 2 / 2 / 2 | `{before,after}-ux.log:79`, `{before,after}-{ga,copy,visual}.log:73` |

**PROVEN** · Both replays included 18 scripted rounds, 954 events and 848 interruptions (`awk '/passed [0-9]+ events/{e+=$4;i+=$6;n++} END{print n,e,i}' "$G/after-replay.log"`, also run on `before-replay.log`). The same browser tests were skipped on both revisions. Compare the names with `grep '^  - ' "$G/after-e2e.log" | sed -E 's/^ *- +[0-9]+ //' | sort` and the same command for `before-e2e.log`.

**PROVEN** · The optional zero-tolerance comparison `node tests/visual/compare-results.mjs "$G/before-extra/style-evidence" "$G/after-extra/style-evidence" "$G/comparison.json"` returned 1. All 100 computed-style records and 93 screenshots matched (`compare.log:1`). Four Settings captures differed in recorder counts and cloud status. The two phone Admin captures selected different import users. The SE Admin capture showed a different approval checkbox for the other profile's pending user (`comparison.json:136,570,682,724,808,836,1270`, corresponding PNGs, `src/diagnostics/panel.js:26,80`, `src/diagnostics/cloud-upload.js:175–178`, `src/admin.js:155–168`, `tests/visual/style-census.spec.js:167–175`).

**PROVEN** · A fresh pair of captures matched all 100 style records and 97 screenshots. One Settings screen differed again. The fixed build showed axes without the handicap line in two images, although those same screens matched on the first run (`repeat-comparison.json:444,682,1284`, `node "$G/canvas.cjs"`). Reproduce the comparison with `node tests/visual/compare-results.mjs "$G/repeat-before/style-evidence" "$G/repeat-after/style-evidence" "$G/repeat-comparison.json"` (`repeat-compare.log:1`).

**PROVEN** · With other suites stopped, both charts rendered. All 100 styles and 98 screenshots matched. The comparator still returned 1 for the phone Admin import selection in two images. The exact images traded places between revisions compared with the first run (`quiet-comparison.json:724–737,836–849`, `comparison.json:724–737,836–849`). Each new image matched the opposite revision's first capture byte for byte. Commands for the final comparison and cross-check follow.

```bash
G="$HOME/.cache/golf-final-1212"
node tests/visual/compare-results.mjs "$G/before/style-evidence" "$G/after/style-evidence" "$G/quiet-comparison.json"
for name in admin-e-tab-admin admin-pending-before-approval; do
  cmp "$G/before/style-evidence/phone/$name.png" "$G/after-extra/style-evidence/phone/$name.png"
  cmp "$G/after/style-evidence/phone/$name.png" "$G/before-extra/style-evidence/phone/$name.png"
done
```

**GUESSED · NON-BLOCKING** · The optional captures appear sensitive to fixture order and render timing. The differences changed between runs and the required pinned journeys passed twice. Check chart rendering on a handset before release. The precise cause of the empty chart captures remains unverified.

**PROVEN** · Both `git merge-base HEAD origin/main` and `git rev-parse origin/main` returned `39e83951e29f424cd504600308c2c977b90e4173` locally. `git diff --check 39e8395..65bdf6b` and `git diff --exit-code 1876882..65bdf6b -- docs/frozen public firebase.json firestore.rules storage.rules .github src/course-data.js` passed.

---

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
