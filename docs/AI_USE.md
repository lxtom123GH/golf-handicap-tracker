# How we use AI coding agents

These are the working rules for people and coding agents developing Golf
Handicap Tracker. The app’s player-facing AI features are outside their scope.

## From a task to a merge

1. **A maintainer sets the scope.** Each Codex lane works on one task on a
   separate branch. It follows [AGENTS.md](../AGENTS.md), checks for overlapping
   work and can propose code, tests and documentation in small local commits.
2. **The lane tests the change.** For a behaviour change, first reproduce the
   problem with a failing test, then make it pass. Run `npm run test:unit` and
   the relevant local emulator suites listed in [package.json, lines 10–13](../package.json#L10-L13).
   Record commands, counts, failures and anything left unverified in the handoff.
3. **Submit AI-assisted work only as a draft pull request (PR).** Claude
   reviews the diff and test evidence for missed cases. A maintainer checks each
   concern against the code and requests fixes and reruns as needed.
   [An earlier review](reviews/task101-15oct.md#L3-L13) shows how to reproduce
   a report and test the fix.
4. **Only human maintainers may mark a PR ready, approve it or merge it.**
   Review the final diff and require passing tests for that revision. Keep the
   PR in draft if required evidence is missing. Claude’s review is advisory.

For changes to round approval, require tests with two synthetic players and a
simulated failure. Verify that the round belongs to the intended player and
that saving it and marking the proposal approved succeed or fail together.
The [pending-round tests](../tests/unit/pending-rounds.test.js#L88-L182)
check ownership and the successful approval path. Those checks alone cannot
establish what persists after an interrupted approval.

## What agents may see

Give agents the task, relevant public source and documentation, and **synthetic
data only**. Use invented accounts, rounds and scores with local fixtures or
the `demo-golf-tracker` emulators. The same limit applies to prompts, logs,
screenshots and review attachments. Never supply real player or interview
data, production exports, credentials or tokens. If such material appears,
stop and notify the maintainer privately without copying it.

## What stays with people

Maintainers retain responsibility for accepting risk, deciding how to handle
and disclose sensitive reports, and authorising releases and rollbacks.
Agents must never bypass checks, merge, trigger deployments, access live
Firebase services or change production data. Treat a merge as a release
decision because [the deployment workflow](../.github/workflows/deploy-production.yml#L9-L36)
can deploy automatically after successful CI on a push to `main`.

## What the repository verifies

The [CI workflow](../.github/workflows/test.yml#L15-L169) defines tests for
pull requests targeting `main`. [Demo harness tests](../tests/unit/e2e-demo-safety.test.js#L23-L47)
check that helpers reject non-demo project IDs and non-local hosts. Neither
proves that every prompt used synthetic data, every PR began as a draft or a
human approved each merge. Maintainers must check those steps separately.

Use NIST SSDF SP 800-218 (PO, PS, PW and RV), OWASP ASVS 4.0.3 Level 2
and ASD Secure by Design as review references. This statement makes no
compliance claim. ISM ref TBC.
