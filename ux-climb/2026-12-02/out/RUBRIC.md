# Golf tracker polish rubric

## Correctness

Use demo-golf-tracker with the repository's private-port runner, dead proxy and synthetic personas. Check unit regressions, rules, auth, offline, acceptance and build. A failed role gate or recovery journey blocks a keep. Leave existing tests intact.

## Journeys and scoring

Use fresh Chromium contexts at 390×844, 375×667 and 1440×900. Score the first and last sizes. The SE is a separate layout floor. Follow the same steps for every revision. Count each failing axe node in each checkpoint (3 for serious/critical, 1 otherwise). Count confirmed AA colour-contrast nodes once more as the explicit contrast metric. Keep incomplete checks visible. Count each rendered enabled interactive target below 44 CSS pixels in either dimension, accepting its associated clickable label. Count document overflow on the 390px viewport, distinct console/page errors per journey, CLS session windows above 0.1 per journey (one point if exceeded), and a point for each failed journey step. Lower is better. Compare completed runs with identical step and checkpoint coverage. Keep raw component totals.

## Independent visual review

Use paired screenshots to judge whether the golfer can identify the main action, whether navigation and forms remain legible, and whether controls have enough room without hiding useful context. Check spacing and type at both sizes. Follow the white cards, green actions, native semantics and role colours in [the style guide](../../../docs/UI-STYLE-GUIDE.md). Preserve existing copy, permissions and stored data. Avoid decorative badges, gradients, numbering and new pill-shaped controls. Claude reviews hierarchy, the dot reviews typography. Gate 3 stays open for them.

## Reports and exclusions

The [accessibility audit, Findings and ownership](../../../docs/reviews/task013-accessibility.md#findings-and-ownership) establishes the target, reflow and contrast concerns. [States and copy, Tests and evidence](../../../docs/reviews/task018-states-and-copy.md#tests-and-evidence) covers state recovery. Reconfirm findings on the exact starting revision.

Open PRs at selection, all excluded from this lane's file edits:

| PR | Title |
|---|---|
| #41 | test: let Feed contrast and reflow checks reach the current error state |
| #40 | fix: keep concurrent scoring tabs from dropping a stroke |
| #39 | fix: record round owner and decide restore before hydration |
| #38 | fix: keep shot logging available for malformed hole maps |
| #33 | data(ashgrove): Blue tees on holes 13, 14 and 18 |
