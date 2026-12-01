# Wave 05 CSV import review

## Imported nines counted as eighteen holes

On main `12eb93c`, the Admin CSV importer accepted a par-35 nine with 18 Stableford points and a Daily Handicap of 7. The local Firestore emulator stored an adjusted gross of 60. The same card entered through the app's Stableford converter scores 42. The import also recorded the length only in the numeric `holes` field. At the handicap listener, `normalizeRoundDoc` and `countCountingHoles` counted it as 18 holes. That can establish a first index too early and bypass nine-hole pairing.

The phone journey imports for a different, selected golfer and reads the resulting document back. Both baseline attempts produced 60 and lacked `holesPlayed`. The fixed journey stored 42 and nine holes for that golfer. The unit controls cover direct gross entry, explicit and default eighteens, and unsupported hole counts. A Stableford nine requires a supplied par. The existing 18-hole par default remains 72.

The correction applies when an admin creates a new round. The historical compatibility behaviour for ambiguous legacy documents is pinned by `tests/unit/bl-4-13-hygiene.test.js`. An audit of old records would be a separate owner decision. See also `docs/GA-METHOD-DESIGN.md`, “Calculation checklist,” for the downstream treatment of nine-hole components.
