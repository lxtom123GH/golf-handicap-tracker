# Sunday nine

## Changes and evidence

### 1. Use the same hole on every map · `51d84ff`

**PROVEN** — The editor, shot wizard, live map, GPS and Big Numbers resolve the tee's physical hole. Scores keep their scorecard keys. West 1 opens club hole 19. Where a legacy tee is missing, the layout supplies the number only if its tees agree. See `src/play-mode.js:45–58`, `src/modules/event-binders.js:1064`, `src/modules/score-input.js:376`, `src/modules/play-mode.js:306` and `src/oncourse.js:50`.

**PROVEN** — `npx vitest run tests/unit/round-hole-mapper.test.js` exercises the editor handler on 162 layout, tee and hole combinations against the shipped geometry. On `39e8395` it found 18 correct, 36 wrong and 72 missed. The same check on `51d84ff` found **108/108 correct**, zero wrong and zero missed. The other 54 have no geometry and get no substitute. The test also checks a missing tee.
