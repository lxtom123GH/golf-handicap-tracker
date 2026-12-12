# Sunday nine

## Changes and evidence

### 1. Use the same hole on every map · `51d84ff`

**PROVEN** — The editor, shot wizard, live map, GPS and Big Numbers resolve the tee's physical hole. Scores keep their scorecard keys. West 1 opens club hole 19. Where a legacy tee is missing, the layout supplies the number only if its tees agree. See `src/play-mode.js:45–58`, `src/modules/event-binders.js:1064`, `src/modules/score-input.js:376`, `src/modules/play-mode.js:306` and `src/oncourse.js:50`.

**PROVEN** — `npx vitest run tests/unit/round-hole-mapper.test.js` exercises the editor handler on 162 layout, tee and hole combinations against the shipped geometry. On `39e8395` it found 18 correct, 36 wrong and 72 missed. The same check on `51d84ff` found **108/108 correct**, zero wrong and zero missed. The other 54 have no geometry and get no substitute. The test also checks a missing tee.

### 2. Keep West available after a failed download · `f4c03de`

**PROVEN** — `src/hole-overlay.js:20,42–64` imports the existing course file. On download failure West has **9/9** mapped holes, up from **0/9**. The next load retries. Other clubs still allow mapless play. The compact JSON measures 6,441 bytes with Node's `gzipSync(JSON.stringify(JSON.parse(readFileSync('public/courses/keperra.json'))))`. This measures the geometry file, not the app's transfer size. No aerial images or new holes were added.

**PROVEN** — `public/sw.js:26–41,126–140` validates cached and refreshed course responses. A 200 HTML page, malformed JSON or empty geometry cannot replace a valid course. `npx vitest run tests/unit/keperra-offline.test.js tests/unit/sw-course-refresh.test.js tests/unit/gps-course-greens.test.js tests/unit/round-hole-mapper.test.js` passed all 18 tests.

### 3. Play or resume from Home · `808610c`

**PROVEN** — PLAY GOLF uses the Handicap dashboard (`index.html:1707–1718`). It shows the latest eligible setup for the signed-in golfer, the group, tee, length, start hole and available map count. During a round, More → Home offers Resume round. The button returns to the live round without starting another one. See `src/modules/quick-start.js:76–85,109–162,268–313` and `src/oncourse.js:1719–1725`.

**PROVEN** — The original setup and Start path still check the roster, ratings, current account and an in-flight start. Missing or invalid stored starts default to hole 1. The category stays calculation-only (`src/handicap-category.js:1–19`). Home flags gross scoring when a category is missing and offers setup for a Daily Handicap. The original approval and ownership gates remain in `src/auth-v2.js:457–481` and `src/persistence.js:280–320`. The targeted quick-start, last-setup, start-guard, More sheet and contract suites passed 65 tests.

### 4. Set Par explicitly · `dfd498c`

**PROVEN** — Par sets only the chosen player's current score. Untouched holes stay absent from the saved scores. Plus and minus still adjust one stroke. All three actions use `mutateList`, refresh derived GIR and save the final hole (`src/oncourse.js:424–455`, `tests/unit/round-persistence.test.js`). The targeted persistence, fairway, order and contract tests passed 28/28.

**PROVEN** — A tap count using `PARS` and `SCORES` from `tests/e2e/keperra-west-round.spec.js:42–46` gives **77 → 51 taps**. The original uses 51 strokes, 18 putts and eight advances. Starting each hole with Par takes nine Par taps, 16 adjustments and the same 26 other taps. Setup and Finish are excluded. No player timing data.
