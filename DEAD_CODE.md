# Unimported exports in `src/`

At `20af408`, 47 of 540 exports in 93 modules had no importer in the repository.
The cleanup removes 44 exports, including one unused function, and leaves three
possible migration dependencies for review. No application behavior change is intended.

## Reproduce the audit

Run `node scripts/audit-exports.mjs` from the repository root. Commit `520ca98`
contains the scanner with the original source tree. It reports all 47 candidates.
After cleanup it reports three of 496 exports. For example, to check a particular
name against the original tree, run `git grep -nw isGpsWarm 20af408 --`.

The script parses tracked JS and MJS files with Vite's AST parser. It matches
named imports and re-exports by module path and original name. Tests count as
consumers. For namespace imports, literal dynamic imports and `vi.importActual`,
any mention of the name in the importing file counts as possible use. I checked
the matches that relied on this heuristic and searched tracked files for the
candidate names, including HTML and scripts. For example, `bindAddGuest` is
called via `binders` in `oncourse.js`, and `planIdFor` is imported through
`score-input.js` by `tests/unit/plan-id.test.js`.

The scanner flags two computed import paths. `tests/unit/bag-settings.test.js:19–20`
loads `bag-settings.js` for `bindBagSettings`. `scripts/export-hand-traces.mjs:82`
loads a package outside `src/`. Computed property names and callers outside the
checkout require manual review.

## Removed

- `src/oncourse.js:1021` defined `isGpsWarm`. The definition was the only match
  in the tree. The display and GPS updates read `_gpsWarm` directly.
- `src/whs.js:25` re-exported `roundDifferential`. Its callers import it directly
  from `differential.js`, including `coach.js`, `ui.js` and `ga-score-record.js`.
  The tested `expectedNineDifferential` re-export remains.

## Kept 42 bindings local

Only the export modifier was removed. Paths are relative to `src/`. Line numbers
show representative uses in the original module.

| Module | Former exports | Local use |
| --- | --- | --- |
| auth-google.js | `buildGoogleProvider` | 159, provider fallback |
| auth-reset.js | `sentMessage` | 62, 70, result messages |
| competitions.js | `setActiveCompetition` | 31, 97, 660, competition selection |
| course-data.js | `RATING_MIN`, `RATING_MAX`, `SLOPE_MIN`, `SLOPE_MAX` | 386–389, `isPlausibleRating` |
| dates.js | `toLocalDateString` | 42, `localToday` |
| diagnostics/recorder.js | `executingBuild` | 231, `createRecorder` |
| diagnostics/sanitize.js | `EVENT_TYPES`, `FIELDS`, `MAX_KEYS` | 106–115, `sanitizeEvent` |
| finish-holes.js | `MIN_HOLES_FOR_EIGHTEEN` | 59–60, minimum hole count |
| hole-mapper.js | `MAPPER_COLOURS` | 453, 470, map drawing |
| hole-overlay.js | `MEASURE_SLOP_PX` | 875, 1027, touch handling |
| imagery-notice.js | `QLD_IMAGERY_SOURCE_URL` | 49, source link |
| insights.js | `HANDICAP_BENCHMARKS` | 29, `benchmarksFor` |
| last-setup.js | `GPS_PICK_RADIUS_M` | 163, `nearestCourse` default |
| modules/card-render.js | `setClubGridOpen` | 390, 396, grid toggle and reset |
| modules/insights-render.js | `renderCategoryInsights` | 154, `initInsights` |
| modules/score-input.js | `refreshWizardFlow`, `applyLateShotDefaults`, `undoLoggedShot` | 200, 1087, 1472, wizard refresh, event listener and undo |
| persistence.js | `pruneRoundBackups`, `clearRoundState` | 85, 189, 351, backup and state cleanup |
| quick-log.js | `PUTT_M` | 70, `likelyClubIndex` default |
| shot-entry.js | `DEFAULT_SHOT_ENTRY` | 24, preference fallback |
| social.js | `unfollowPlayer` | 206, click handler |
| strategy.js | `STRATEGIES` | 69, 87–90, strategy lookup |
| ui.js | `injectVersionFromMeta`, `ensureScreensExist`, `initNavigation` | 262, 296, 300, tab setup |
| ui.js | `showAiBriefing`, `speakBriefing`, `renderOcPlayersList`, `renderPracticeSteps` | 449, 583, 832, 1044, briefing and rendering callbacks |
| update-watch.js | `VERSION_URL`, `POLL_MS`, `currentBuild`, `showUpdateToast` | 57, 138, 139, 97, update checks and notification |
| videos.js | `DEFAULT_QUOTA_BYTES`, `formatBytes` | 40, 54, 332, quota and size display |

## Retained for the owner-run migration

`src/index-history.js:2–5` documents a shared interface with
`scripts/migrate-index-history.mjs`, which is absent from this checkout.
`INDEX_HISTORY_MAX` (17) is read locally at line 58, `stableJson` (67) only calls
itself, and `planIndexHistoryMigration` (86) has no tracked caller. All three
remain exported because the migration's imports could not be checked.
