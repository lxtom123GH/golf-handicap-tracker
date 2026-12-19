# UI accessibility audit

**19 December 2026 · baseline `20af408` · local fixtures only**

The highest-impact failures were in **Log a past round**. Opening the dialog left focus on the covered launcher. The bottom navigation could still receive a pointer click, and the generated hole scores had no accessible names. These issues appeared at both tested sizes.

## Scope and results

Playwright drove headless Edge 159 at 375 × 667 and 1280 × 720 CSS pixels. Each size covered sign-in, Handicap with empty history, Settings, Practice, Insights, On Course setup and the open past-round dialog with a synthetic back nine. The fixture uses the shipped HTML and stylesheet, builds the real setup and past-round handlers in memory with Vite, substitutes local startup modules and intercepts browser requests. It selects sections through the app's tab state. External fonts, service workers and live data are absent.

| Check | Baseline | After changes |
| --- | --- | --- |
| Initial browser regressions | 0 of 16 passed | 16 of 16 passed |
| Additional setup focus checks | 0 of 2 passed at `4a84ad2` | 2 of 2 passed |
| axe-core 4.13.0 | 34 rule findings across 14 scans | 0 reported violations across 14 scans |
| Generated scores | 9 unnamed fields per size | 9 named fields per size, using physical holes 10–18 |
| Score metadata | 9 low-contrast lines per size | 0 flagged at either size |

A rule finding counts a rule once per screen and viewport, regardless of the number of affected elements. The scan uses the WCAG A and AA tags through 2.2 and axe best practices. The 34 findings include repeated landmark reports. The browser tests also exercise behavior that a static scan cannot infer.

## Findings and fixes

| Priority | Area | Evidence and resolution |
| --- | --- | --- |
| High | Keyboard order and modal focus | Enter now opens a native modal above the bottom navigation. Focus starts on Close. Tab reaches Course, Shift+Tab returns to Close, and the page behind cannot take focus. Escape, Close and backdrop dismissal return keyboard focus to the launcher. Unit checks cover restoring the prior player on cancellation and closing on save. |
| High | Focus behind navigation | A second keyboard pass found six setup controls intersecting the bottom bar on the phone and three on desktop, including the course selector at both widths. Scroll padding now reserves space for the bar and safe area. Tests check each stop from Simple to Log a past round. |
| High | Labels and roles | Each score has a wrapping label naming its physical hole, strokes, par and stroke index. The two setup button groups now expose tracking mode and round length with synchronized pressed states. Space and Enter switch each pair in both directions. |
| High | Focus visibility | The form focus rule removed the common 3 px outline on inputs and selects. Removing the override restores it. The sign-in order was already Email → Password → Login → Register → Forgot password → Google. Tests now check this order and each outline, plus the setup course selector. |
| High | Contrast | Par and stroke index changed from `#94a3b8` to `#475569` on white, from 2.56:1 to 7.58:1 using sRGB relative luminance. Scrolling the grid into view before scanning was essential to reproduce this failure. |
| Medium | Touch targets | Score boxes measured 31 × 35 on the phone and 62 × 35 on desktop. Three columns on narrow screens and nine on wider screens keep each tested input at least 44 × 44 without horizontal dialog scrolling. The 15 px high recovery link and the return link now have 44 px minimum heights. This is a comfort target. Small boxes alone do not establish a WCAG target-size failure. |
| Medium | Reduced motion | The existing media query shortened fades and transitions and disabled CSS smooth scrolling. Five explicit smooth scroll calls overrode that preference. They now read it at call time for the hole jumper, round hub, summary, added player and strategy section. Both motion preferences have unit coverage on the strategy path. |
| Medium | Headings and landmarks | Each of the six non-modal screens now exposes one main landmark and one level-one heading. Sign-in and setup previously started at level two. My Bag skipped from level two to four. The Handicap actions header now has text available to screen readers. |

## Reproduce

From the repository root with Node, locked dependencies and a Playwright-compatible Chromium executable available, run the following. Set `GOLDEN_CHROME_EXECUTABLE` to an existing browser executable to override Playwright's default.

```sh
npm ci --no-audit --no-fund
node --test --test-concurrency=1 --test-reporter=spec tests/a11y/audit.mjs
npm run test:unit -- --maxWorkers=2 --testTimeout=30000 --hookTimeout=30000
npm run build
```

The browser command runs 18 checks and prints violations and incomplete results for every state. For a baseline comparison use the same `tests/a11y/` directory with the application at `20af408`. The fixture needs no running server.

An additional keyboard walkthrough at both widths reached Logout, the section buttons, play settings and the setup form in DOM order. Inside the dialog, Tab followed the nine scores in order and each focused input received a hit at its center. The inputs measured about 99 × 44 on the phone and 58 × 44 on desktop. A Shift+Tab check under emulated forced colors retained a solid 3 px outline.

## Remaining verification

- The final run left 68 contrast node occurrences for manual inspection across repeated screens, including gradient headers, translucent navigation and scrolled dialog content. The empty history table also produced one incomplete data-cell check per size. These counts include duplicates across states. A zero-violation scan cannot certify conformance.
- Edge exposed two keyboard stops on the date control. The outer input had no computed outline on one of them. Check the browser's internal date segment indicator on a device before judging visibility there.
- Some Practice controls still measured 19–21 px high and Settings checkbox boxes measured 22 px. Check the full clickable label areas, spacing and comfort on touch hardware. Check text enlargement, visible focus against map imagery and contrast in outdoor light.
- Verify speech, reading order and modal boundaries with VoiceOver, TalkBack and a desktop screen reader. Repeat the journeys in WebKit and Firefox, including with a software keyboard open.
- This sample excludes populated account data, registration flows, role-specific screens, full round play, maps and other dialogs. Confirm tab switching, saving, reloading and alternate entry modes in the separate emulator-backed journeys.
