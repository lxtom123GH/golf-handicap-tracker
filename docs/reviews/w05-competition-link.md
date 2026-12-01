# Wave 05 competition review

## A competition update unlinks a round during setup

On main `12eb93c`, a phone golfer picked Club Cup and its Birdie scoring rule before starting an Ashgrove round. A second cup arrived from the local emulator while setup was open. After the second cup appeared in the picker, the golfer tapped Start. The saved scorecard had a null `currentLiveCompId` and no competition rules. The independent retry produced the same result. Finishing a card with a null competition ID bypasses the competition result write.

The competition listener rebuilds the On Course options for every snapshot. Restoring a still-available selection carries its latest rules into Start. Changing or removing its regulars refreshes Quick Add. An unrelated update keeps the golfer's checked players. Archiving the linked cup still makes it unavailable for a new round.

The focused phone regression reads the persisted scorecard after the live snapshot and Start. The three unit cases exercise the real selector and Quick Add handlers. Baseline V8 unit profiling observed calls to 3 of 19 named functions in `src/competitions.js`; this is a function count from Node's runtime profiles, not line coverage. Issue #51 concerns displayed rank after sorting and operates on an already saved result.
