# Offline Daily Handicap · 22 Dec 2026

On Course now uses the signed-in golfer’s own WHS calculation for the preview and Start Round, including a first index earned offline. Other players and golfers without a current local calculation use their profiles. Only confirmed rounds can publish an index or history entry.

A refusal refreshes open setup and future starts. A round already started keeps its Daily Handicap for scoring and saving. Saved cards stay unchanged.

## Evidence

- Test-only commit `87e3662` on main `ab55a066` failed 4 of 6 tests. The header showed 7.0 while setup used 16.0. The Keperra nine saved Daily Handicap 6, 21 points and adjusted gross 39. The fix gives 2, 18 and 38.
- All 8 regression tests passed on the branch, including two extra race tests. The full unit run passed 1,853 tests across 200 files, including both On Course tests. Both also passed separately. Acceptance passed 29 of 29. The production build passed with import and chunk size warnings.
- Tests used simulated Firestore snapshots and inspected the save payload. No emulator, device, live sync or deployment check was run.

## Door and undo

The client change is reversible. Revert the PR to restore profile-only lookup. No rules, schema, migration or deployment changes are needed. Reverting leaves cards already started or saved as played.
