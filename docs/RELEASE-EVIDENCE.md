Planned by Claude Opus 5.5 (fable). Executed by Codex.

# Check release evidence offline

Run from the repository root with Node 24 or newer. This synthetic example prints
`READY` and exits 0.

```sh
fixture=tests/fixtures/release-evidence
node scripts/check-release-evidence.mjs aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa \
  "$fixture/inventory.json" "$fixture/evidence.json"
```

For a real check, supply the expected full lowercase commit SHA from the
candidate checkout and two private JSON files. Keep the originals with the
reviewer. Use the fixture as a format example only.

1. Freeze the inventory independently of the results. Record the SHA, author
   ID and expected test count for each selected file. Include every unit and
   rules test file, plus `tests/oncourse.test.js`. Check the list against the
   candidate before running tests. The checker has no access to the checkout.
2. Supply one summary per suite with its own SHA and artifact ID. Use the
   complete runner result, including process exit, success, totals and each
   file's passes. Count pending tests as skipped. Each file must appear once
   and pass its expected count. Leave out aggregate rows and retries.
3. Record separate passing browser and offline-to-online reconnect checks.
   Include an approved review with an explicit independence declaration and a
   reviewer ID different from the author's. Each receipt needs that same SHA
   and a distinct artifact ID. Use stable IDs with letters, digits, dots,
   underscores or hyphens, starting with a letter or digit.

| Suite | Files | Required services |
|---|---|---|
| unit | `tests/unit/*.test.js` and `tests/oncourse.test.js` | None |
| firestore | `tests/rules/*.test.js` except `storage.test.js` | Firestore |
| storage | `tests/rules/storage.test.js`, eight cases | Firestore and Storage |

`HOLD` lists missing or inconsistent sections and exits 1. `HOLD input` means
the arguments or files could not be read as expected. A changed commit needs
fresh evidence even if the tree matches. `READY` means the submitted records
are consistent. Reviewers still need to verify the inventory, original
artifacts and reviewer independence before making a release decision.
