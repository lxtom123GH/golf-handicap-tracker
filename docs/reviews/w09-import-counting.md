# Wave 09 import review

## An excluded spreadsheet round enters the handicap record

On `main@12eb93c`, import the following CSV for a synthetic player using Admin.

```csv
date,course,holes,adjustedGross,courseRating,slopeRating,isCounting
2026-11-01,Test Course,18,82,72,120,FALSE
```

The Admin button reported one round added. Its Firestore payload contained `notCounting: false`, so the handicap calculator treated the round as eligible. Mixed-case `False` had the same result. An unrecognised flag such as `flase` also silently counted.

The regression in `tests/unit/admin-import-counting.test.js` exercises the import button and captures the proposed write. Before the fix, three cases failed and four passed.
