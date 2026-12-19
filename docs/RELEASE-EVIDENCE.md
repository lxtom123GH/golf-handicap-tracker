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

## Propose an inventory before collecting results

From a local repository with the candidate commit and trees already present,
use Git with `--no-lazy-fetch` support. Supply a private classification file
pinned to the same full SHA. This example shows synthetic entries.

```json
{
  "plan": "Planned by Claude Opus 5.5 (fable). Executed by Codex.",
  "sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "author": "example-author",
  "files": [
    { "file": "tests/unit/example.test.js", "suite": "unit", "tests": 3 },
    { "file": "tests/oncourse.test.js", "suite": "unit", "tests": 2 },
    { "file": "tests/rules/example.test.js", "suite": "firestore", "tests": 7 },
    { "file": "tests/rules/storage.test.js", "suite": "storage", "tests": 8 },
    { "file": "tests/browser/example.spec.js", "suite": "excluded" }
  ]
}
```

List each tracked `.test` or `.spec` JS/TS file exactly once, including
JSX, TSX and module variants. Use the suites above and supply positive
**expected** counts from independent inspection. Use `excluded` without a
count for other tests outside the three suites. Files under `tests/unit/`
and `tests/rules/` and the oncourse file cannot be excluded. If a new path
in these suites falls outside the checker's format, resolve that mismatch
before proceeding.

```sh
node scripts/propose-release-inventory.mjs "$sha" "$private/classes.json" \
  > "$private/proposal.json"
```

The command reads paths from the pinned tree, ignoring the working directory,
index and replacement objects. It prints a sorted `PROPOSED` document or
exits 1 with `HOLD` on stderr. No tests run and no pass counts are generated.

Have an independent reviewer compare the proposal and classifications with
the tree, runner selection, exclusions and expected counts. After explicit
approval, save only the nested `inventory` object as a separate private file
and retain the approval with the originals. The checker rejects the whole
proposal. Supply the approved inventory and separately collected evidence
to the checker as above. The proposal supplies no review receipt.
