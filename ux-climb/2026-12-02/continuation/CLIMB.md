# UX hill climb round 2

The starting application is [#43 at 97f123a](https://github.com/lxtom123GH/golf-handicap-tracker/pull/43). The [frozen scorer](../ux-score), [three-gate rubric](../out/RUBRIC.md) and [original product proposals](../out/PROPOSALS.md) are inherited from that PR.

## Starting measurement

The [fresh run](baseline/score.json) reproduced all 28 undersized controls and 14 console/page diagnostics in [#43’s last run](../out/round-3/score.json). This host also reported two serious colour-contrast nodes on the coach athlete screen on each scored viewport. Four nodes add 12 weighted axe points plus four explicit contrast points. The starting score for comparisons here is **58**. An initial run lost the desktop Admin login while a second build wrote to the preview directory. Its incomplete matrix was discarded. Subsequent standalone builds used a separate output directory.

All three themes come from [CLIMB.md, “Round 3 · Round setup”](../out/CLIMB.md#round-3--round-setup) and its per-screen measurements. The two pending-auth proposals still belong to a separate review.

## Kept 1 · Admin quota and import controls

The [baseline Admin checkpoint](baseline/score.json) found four 19 px quota fields per viewport. Add Email, Template, CSV Import and the Excel picker also fell below 44 px. The change sizes the native quota fields and Excel picker button, gives Add Email its content width and lets the template link occupy its own space above the User field. The focused test also checks the missing-file message. Related report: [Task 099, “Change”](../../../docs/reviews/task099-phone-admin.md#change).

Score **58 → 26**. Admin accounts for 16 fewer undersized targets. The other 16 points came from the coach contrast observations being absent in this run. No coach change was made in this round. Regression tests passed 1,923/1,923, the build passed and the Admin test went from three failures to three passes. [Score](round-1/score.json) · [SE import before](round-1/iphone-se-csv-before.jpg) / [after](round-1/iphone-se-csv-after.jpg) · [desktop import before](round-1/desktop-csv-before.jpg) / [after](round-1/desktop-csv-after.jpg) · [phone user rows before](round-1/phone-users-before.jpg) / [after](round-1/phone-users-after.jpg)

## Kept 2 · Coach roster and athlete details

The [earlier coach checkpoints](round-1/score.json) each found a short View, Back to Roster and Save Note action. The [SE Notes capture](round-2/iphone-se-athlete-note-before.jpg) also shows the note card occupying half the available row. On mobile, cards with a two-column span introduced an implicit grid column. The new rule spans the existing columns, so the narrow layout has one full-width column and wider screens retain two.

The contrast diagnostic found text at **2.56:1** on white. A focused check waits for the shot-pattern and assigned-drill empty states and reads the rendered foreground and card background. Both messages now use the app’s muted text colour. The matching loading messages use it too. Related report: [Task 013, “Findings and ownership”](../../../docs/reviews/task013-accessibility.md#findings-and-ownership).

The [layout-only attempt](coach-layout-attempt/score.json) scored **28** against 26 and was rejected. Two contrast nodes remained on one scored viewport. On all three focused layouts both settled empty states failed at 2.56:1. With the colour fix the focused test passed 3/3, the two messages reached 7.58:1 on white, and the score fell **26 → 20**. All 1,923 regression tests and the build passed. [Score](round-2/score.json) · [SE Notes before](round-2/iphone-se-athlete-note-before.jpg) / [after](round-2/iphone-se-athlete-note-after.jpg) · [desktop Notes before](round-2/desktop-athlete-note-before.jpg) / [after](round-2/desktop-athlete-note-after.jpg) · [phone athlete before](round-2/phone-athlete-before.jpg) / [after](round-2/phone-athlete-after.jpg)

## Kept 3 · Handicap player controls and explanation

The [Handicap checkpoint](round-2/score.json) found that the player selector, Manage My Coaches and the explanation beneath Why this index? were all shorter than 44 px. On SE the coach action sat directly beside the selector, clipping a synthetic email address. On small screens the selector and coach action now each get a row. The native summary keeps its disclosure marker and gains vertical padding. The focused case checks the selected golfer and opens and closes both the coach management panel and handicap explanation. Related report: [Golf UI style guide, “Controls and states”](../../../docs/UI-STYLE-GUIDE.md#controls-and-states).

Score **20 → 14**. The final matrix contains zero undersized controls, weighted axe violations, confirmed contrast failures, 390 px document overflows, counted layout shifts or dead ends. It retains all 14 distinct console/page diagnostics across the scored journeys. The three Handicap cases passed, and the final combined spec passed **9/9** on the first attempt. [Score](round-3/score.json) · [SE player bar before](round-3/iphone-se-player-bar-before.jpg) / [after](round-3/iphone-se-player-bar-after.jpg) · [desktop player bar before](round-3/desktop-player-bar-before.jpg) / [after](round-3/desktop-player-bar-after.jpg) · [SE handicap explanation before](round-3/iphone-se-handicap-help-before.jpg) / [after](round-3/iphone-se-handicap-help-after.jpg)

## The 14 remaining diagnostics

A separate traced replay of the unchanged journeys on the two scored viewports reproduced the counts below. The scorer counts distinct messages within each journey. Several blocked resource requests can produce the same message.

| Source | Phone | Desktop | Where it occurred |
| --- | ---: | ---: | --- |
| Browser request refused by the demo proxy | 5 | 5 | Once per persona, including the external font request |
| Local Auth emulator HTTP 400 | 1 | 1 | Player submits the scripted wrong password |
| Browser resource unavailable while offline | 1 | 1 | Player disconnects and reconnects |
| Total | 7 | 7 | All 30 replayed steps passed |

The four player-specific points came from scripted recovery. All 14 remain in the published score. To inspect this separately, rerun the frozen scoring command below with only `--project=phone --project=desktop`, add `--trace=on` and choose a separate output directory. Inspect console and network events locally. Only aggregate categories are recorded here.

## Verification and visual review

Each kept build and the starting head passed 1,691 unit, 184 rules, 14 auth, three offline, 29 acceptance and two on-course tests. Each complete scoring matrix passed 15 browser cases (45 steps, zero retries) across five roles and three layouts. The phone and desktop contribute to the total. SE is the separate layout floor. The full browser suite, native iOS, assistive technology and physical touch remain unverified.

Independent review is pending. Claude can compare the mobile card hierarchy and whether the next action stays visible. The dot can check legibility and spacing in the paired SE and desktop captures. Screens show synthetic accounts on local demo emulators.

### Reproduce

Use the locked dependencies and the same Java 21 emulator setup as the [first climb](../out/README.md#reproduce). Run from the repository root in Git Bash. Pick a free private port base.

```sh
export JAVA_HOME='C:/Program Files/Microsoft/jdk-21.0.10.7-hotspot'
export PATH="$JAVA_HOME/bin:$PATH"
export TMP=C:/Users/lxtom/AppData/Local/hermes/profiles/fable/cache/scratch/emu
export TEMP="$TMP" E2E_PORT_BASE=31739
lane=ux-climb/2026-12-02
stage=round-3
npx vitest run tests/unit --pool=threads --maxWorkers=2
npx vitest run tests/acceptance tests/oncourse.test.js --pool=threads --maxWorkers=2
npm run test:rules
npm run test:auth
npm run test:offline
npm run build -- --outDir ".git/build-$stage"
node scripts/run-e2e-isolated.mjs --config="$lane/ux-score/playwright.config.js" \
  --project=phone --project=iphone-se --project=desktop --workers=1 --retries=0 \
  --reporter=line --output=".git/matrix-$stage"
mkdir -p .git/evidence/ux-score
cp "$lane/ux-score/collect.py" .git/evidence/ux-score/
python .git/evidence/ux-score/collect.py ".git/matrix-$stage" "$stage"
node scripts/run-e2e-isolated.mjs --project=phone --project=iphone-se --project=desktop \
  --workers=2 --retries=1 --reporter=line tests/e2e/dashboard-touch-targets.spec.js
```

The collector accepts the four original stage names. Running a byte-identical copy under `.git/evidence` writes new output alongside that copy and preserves #43’s committed evidence. The paired component captures use the focused spec’s default phone profiles. The frozen phone screenshots use 390 × 844.
