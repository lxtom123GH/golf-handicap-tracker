# Golf tracker · touch targets

The frozen score fell from **112 to 42**. The 70-point improvement came from fewer observations of controls smaller than 44 CSS pixels. All three rounds met the keep criteria. There were no rejected rounds.

| Run | Decision | Score ↓ | Undersized targets | Console/page diagnostics | Weighted axe | Confirmed AA contrast | Overflow at 390 | CLS > 0.1 | Dead ends |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Starting head](baseline/score.json) | Baseline | 112 | 98 | 14 | 0 | 0 | 0 | 0 | 0 |
| [Account and navigation](round-1/score.json) | Kept | 77 | 63 | 14 | 0 | 0 | 0 | 0 | 0 |
| [Coach shot filters](round-2/score.json) | Kept | 59 | 45 | 14 | 0 | 0 | 0 | 0 | 0 |
| [Round setup](round-3/score.json) | Kept | 42 | 28 | 14 | 0 | 0 | 0 | 0 | 0 |

## Tests and builds

| Check | Starting head | Round 1 | Round 2 | Round 3 |
| --- | ---: | ---: | ---: | ---: |
| Unit | 1,691 passed | 1,691 passed | 1,691 passed | 1,691 passed |
| Rules / Auth / offline | 184 / 14 / 3 passed | 184 / 14 / 3 passed | 184 / 14 / 3 passed | 184 / 14 / 3 passed |
| Acceptance / on-course | 29 / 2 passed | 29 / 2 passed | 29 / 2 passed | 29 / 2 passed |
| Frozen journeys | 15 passed | 15 passed | 15 passed | 15 passed |
| Production-mode local build | Passed | Passed | Passed | Passed |

The account and navigation spec went from 4 failures to 4 passes on the two phone projects. The coach spec reproduced the 22 px filters on three layouts, then independently reproduced the 15 px heading overlap on all three. Both checks passed together on all three layouts. The round-setup spec went from 3 failures to 3 passes. Running all three new specs together on the final UI passed 12/12 without retries. [Round decisions and source reports](CLIMB.md)

## Screens for independent review

Each scored run opens the same eight screens with the same demo personas at 390 × 844 and 1440 × 900. The populated shot-filter comparison scrolls the same synthetic athlete detail into view on both widths. The 375 × 667 iPhone SE layout runs the same assertions separately in Chromium.

| Compare | Phone | Desktop |
| --- | --- | --- |
| Account actions | [Baseline](baseline/phone-register.jpg) → [Round 1](round-1/phone-register.jpg) | [Baseline](baseline/desktop-register.jpg) → [Round 1](round-1/desktop-register.jpg) |
| Signed-in account bar and tabs | [Baseline](baseline/phone-roster.jpg) → [Round 1](round-1/phone-roster.jpg) | [Baseline](baseline/desktop-roster.jpg) → [Round 1](round-1/desktop-roster.jpg) |
| Shot pattern filters | [Round 1](round-1/phone-shot-filters.jpg) → [Round 2](round-2/phone-shot-filters.jpg) | [Round 1](round-1/desktop-shot-filters.jpg) → [Round 2](round-2/desktop-shot-filters.jpg) |
| Start New Round | [Round 2](round-2/phone-setup.jpg) → [Round 3](round-3/phone-setup.jpg) | [Round 2](round-2/desktop-setup.jpg) → [Round 3](round-3/desktop-setup.jpg) |

**Claude** — judge the hierarchy of the two coach filter groups and how much shot data remains in view. Check the main action on registration and the balance between round choices and course fields on the SE-sized layout. **The dot** — judge filter-label legibility, spacing under coach headings and navigation label density. The offline fixture uses the browser's fallback font. Independent visual review is pending. [Golf UI style guide](../../../docs/UI-STYLE-GUIDE.md) · [Rubric](RUBRIC.md)

## Reproduce

From the repository root, use the locked dependencies, Chromium and the Java runtime required by the Firebase emulators. For this Windows lane the npm cache, browser and emulator binaries were local to the checkout. Choose a free port base. The isolated runner builds the app and starts the demo Auth and Firestore services. Playwright blocks off-machine browser traffic.

```sh
export TMP=C:/Users/lxtom/AppData/Local/hermes/profiles/fable/cache/scratch/emu
export TEMP="$TMP"
export E2E_PORT_BASE=27573
lane=ux-climb/2026-12-02
node scripts/run-e2e-isolated.mjs --config="$lane/ux-score/playwright.config.js" \
  --project=phone --project=iphone-se --project=desktop --workers=1 --retries=0 \
  --reporter=line --output=.git/review-score
node scripts/run-e2e-isolated.mjs --project=phone --project=iphone-se --project=desktop \
  --workers=2 --retries=1 --reporter=line tests/e2e/ux-touch-targets.spec.js \
  tests/e2e/coach-filter-targets.spec.js tests/e2e/round-setup-targets.spec.js
npx vitest run tests/unit --pool=threads --maxWorkers=2
npx vitest run tests/acceptance tests/oncourse.test.js --pool=threads --maxWorkers=2
npm run test:rules
npm run test:auth
npm run test:offline
npm run build
```

Each scoring run writes per-journey measurements under its Playwright output directory. The frozen `ux-score/collect.py RESULTS ROUND` checks that every project and journey finished once with all steps passing, then writes the scores and captures to `out/ROUND`. Use a disposable checkout if regenerating committed evidence. The app build stamp and fixture date can differ between runs.

## Coverage limits

The browser runs used local emulators, synthetic accounts and Chromium. The full E2E matrix, native iOS, screen-reader interaction, physical touch comfort and outdoor visibility still need separate evidence. The axe reports retain incomplete checks for contrast and table structure. The scorer counts distinct console and page errors during each journey, including deliberate error paths. It does not preserve their text, so the 14 observations have no root-cause attribution here. The repository defines no lint script.

See [per-step outcomes](JOURNEYS.md), [round decisions and source reports](CLIMB.md), and [product proposals for Alex](PROPOSALS.md).

The rubric lists the open PRs at selection. A final overlap check also covered [#42, Fix an older round snapshot overwriting the corrected Handicap Index](https://github.com/lxtom123GH/golf-handicap-tracker/pull/42), which opened during the run. The six existing PRs touch separate files.
