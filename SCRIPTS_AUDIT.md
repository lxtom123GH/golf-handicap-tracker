# Script audit

This audit covers the 12 top-level `scripts/*.mjs` files and all 12 commands
in the root `package.json`. All npm targets resolve with the root development
dependencies installed, so the command names and definitions are unchanged.

Use `node scripts/<name>.mjs --help` or `npm run <name> -- --help` from the
checkout. The Node wrappers handle `-h` and `--help` before starting work,
including flags appended by npm after preset arguments. For the emulator
runner, put a child command's own flags inside its quoted command string.
Vite and Vitest supply their own help.

## Root npm commands

| Command | Entry point and inputs |
| --- | --- |
| `dev`, `build`, `preview` | Local Vite CLI. Build creates `dist/` for preview. |
| `test`, `test:unit` | Vitest runs `tests/unit` and `tests/oncourse.test.js`. |
| `test:acceptance` | Vitest runs `tests/acceptance` with two workers. |
| `test:rules` | `run-emulator-tests.mjs` runs `tests/rules` with Firestore and Storage. |
| `test:offline` | Same runner for `tests/offline` with Firestore and Auth. |
| `test:auth` | Same runner for `tests/auth` with Auth. |
| `test:e2e` | `run-e2e.mjs` uses `playwright.config.js` and `tests/e2e`. |
| `ux:harness` | `run-e2e-isolated.mjs` uses `playwright.ux.config.js` and `tests/e2e/ux-harness.spec.js`. |
| `dev:emu` | `dev-ux-emulators.mjs` selects `tests/e2e/local-ux-harness.spec.js` via the isolated runner. See [local UX instructions](docs/LOCAL-UX-HARNESS.md). |

The Playwright wrappers now resolve the package's CLI export and start it
from the checkout. The isolated runner writes its config next to the rules
and indexes. Choose distinct `E2E_PORT_BASE` values for concurrent runs.
Browser runs require the relevant Playwright browser binaries. Emulator
runs require the local Firebase CLI and the runtimes for the selected services.

The emulator test wrapper uses the installed `firebase-tools` binary via
Node. The config path and quoted command each reach the CLI as one argument,
including when the checkout path contains spaces. Relative `--config` paths
resolve from the checkout. Both runners that generate Firebase configs
include the process ID in the filename and clean up after the child exits.
A held service port still gives exit 42. Only Windows uses the optional
`netstat` PID lookup.

## Other scripts

Implicit course paths now refer to this checkout's `public/courses/` even
when invoked from another directory. Explicit trace, merge target and key
filenames remain relative to the calling directory.

| Script | Inputs, outputs and prerequisites |
| --- | --- |
| `fetch-osm-holes.mjs` | Queries Overpass for supported slugs and replaces each base course JSON. Review the diff before keeping a refresh. |
| `fetch-hole-imagery.mjs` | Reads hole bounding boxes, downloads Queensland aerials to `imagery/` and updates course JSON. Use `--force` to refresh existing entries. |
| `fetch-course-context-imagery.mjs` | Uses the union of hole bounds to write a course-wide JPEG and update the course JSON. |
| `export-hand-traces.mjs` | Resolves `firebase-admin` from the separate Functions dependencies. For a local preview use `--course keperra --emulator` with the demo Firestore emulator on loopback, port `EMU_FIRESTORE_PORT` or 8080. Adding `--write` writes a trace file. Without `--emulator`, writes involve a production read and are owner-only. |
| `strip-identity.mjs` | Library imported by the exporter. Its direct help describes the in-place function. |
| `validate-traced-holes.mjs` | Reads an explicitly supplied trace file and reports geometric and provenance problems. |
| `merge-traced-holes.mjs` | After validation and human review, copies selected features into the existing `--into` file in place. Defaults to greens on existing holes. |
| `delete-pr-preview.mjs` | Closed-PR workflow utility. The workflow skips the local dependency install and uses `npx` with Firebase Tools 15. Only Windows needs the command shell for the shim. |

The `*.traced.json` examples refer to generated inputs. The checkout ships
the base course files. Removed stale pointers to a seed script and tracing
brief and corrected the export preview example.

## Repeat the offline checks

```sh
node_modules/.bin/vitest run tests/unit/script-*.test.js --maxWorkers=2
npm run test:unit -- --maxWorkers=2
```

The focused tests check package paths, help output, course writes, runner
arguments, exit status and config cleanup. They use temporary checkouts,
synthetic responses, stub CLIs and a loopback port. Linux checks do not
exercise Windows shims, remote providers, the real Admin SDK, Firebase
services, browser journeys or channel deletion.
