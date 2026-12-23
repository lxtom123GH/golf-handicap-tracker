# Handicap publication after a score correction

On main `12eb93c`, two snapshots for the same player can complete in reverse order. The unit reproduction uses three 18-hole scores on a 72-rated, 113-slope course. Correcting the scores from 92 to 82 changes the calculated index from 18.0 to 8.0. Holding the older private-history read until after the correction restores the three 92s on screen. Holding the publisher's read instead issues a profile write of 18.0 after the write of 8.0. Switching players and returning before an earlier read completes also reproduces the stale result.

The tests run the app's round listener against synthetic Firestore snapshots and inspect its outgoing writes. They cover overlapping callbacks in one running client. Cross-device publication and previously stored history were outside this reproduction.

Run `npx vitest run tests/unit/whs-established-index.test.js --maxWorkers=2`. The original three cases failed against the listener at `39e8395`. By `aa0c238b`, main already discarded superseded reads and awaited publication. The test now pauses the publisher while the correction arrives and waits for both callbacks to finish.
