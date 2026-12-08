# Wave 09 lesson-plan review

## Switching from eighteens to nines produces a false improvement

Give a synthetic golfer two eighteen-hole differentials of 16, then four nine-hole components of 8 and one pending nine of 3. The Handicap chart has four completed differentials of 16. On `main@12eb93c`, generating a lesson instead sent recent differentials of `[3, 8, 8, 8, 8]` to the callable and reported a 9.7-stroke improvement. In another record, an explicitly excluded nine also appeared in the prompt.

The regression in `tests/unit/lesson-plan-rounds.test.js` captures the prompt built by the lesson generator. Both cases failed before the fix. The expected sequence comes from the app’s existing [Australian method transition](../GA-METHOD-DESIGN.md), which requires the chart and coach summaries to use completed scores.
