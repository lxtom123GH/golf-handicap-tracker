# Offline Daily Handicap · 22 Dec 2026

On Course uses the signed-in golfer’s own calculation for preview and Start Round while viewing their record. This includes pending scores and a first index earned offline. Other players, a golfer viewing someone else’s record and golfers without a local calculation use their profiles.

When rounds come only from cache with no pending writes, a fresh published index wins. If the profile is also cached, missing an index or unreadable, the local calculation is the best available estimate. Neither cache proves freshness, and an offline delete can change the calculation while leaving no pending documents in the query. Cached rounds can be incomplete.

Open setup refreshes on a change of player, index or snapshot source, including confirmation without a redraw. A refused score changes future starts. Started and saved cards keep their original Daily Handicap and scoring. Only server-confirmed rounds can publish an index or history entry.

## Evidence

- Original reproduction on `ab55a066` failed 4 of 6 tests. The Keperra nine saved Daily Handicap 6, 21 points and adjusted gross 39. The fix gives 2, 18 and 38.
- After merging `841c841e`, all five new tests failed against an archive of `9cd2ff5d`. Cached 16.0 beat published 7.0, and switching to another record left 2 on screen while the card got 6. All 13 regressions now pass. Tests caught each of 23 guard mutations in a temporary copy.
- Unit tests passed 1,864 of 1,864 across 201 files, including both On Course tests. Both also passed separately. Acceptance passed 29 of 29. The production build passed with import and chunk size warnings.
- In a temporary copy, all seven offline tests and one additional SDK check passed against the Auth and Firestore emulators. With a Node memory cache, an offline add gave 7.0. After syncing, deleting it offline left no pending documents and a cached profile of 7.0. On Course used 16.0 and the profile returned to 16.0 after reconnect.
- The Keperra West Sunday journey passed three times on the Playwright phone project with isolated emulators. I found no cause for the one-off dash. The sequence and selection checks discard stale replies. The latest preview needs a usable index, category and ratings to show 10.

Player switches and stale cross-device data were simulated. No physical phone, live backend, deployment, rules suite, auth suite or full browser matrix was tested.

## Door and undo

Revert the PR to restore profile-only lookup. No rules, schema, migration or deployment changes are needed. Reverting leaves cards already started or saved as played.
