# Golf Tracker incident and rollback runbook

**Hold releases and alert the service owner** if a round may belong to the wrong
player, approval looks incomplete, or a release disrupts play. Ask affected
players to keep their scorecards, pause submissions and approvals, and leave
local app data intact. Do not ask anyone to retry to reproduce the problem.

## Who decides

| Role | Decision or action |
| --- | --- |
| First responder | Open a private incident record, start the hold and contact the owner. |
| Service owner or named delegate | Lead the response. Approve containment, each rollback target and order, player notices, any separate data repair and reopening. |
| Release operator | Confirm the project and versions, run approved changes and record results. Stop on any mismatch. |
| Reviewer | Independently check the target and recovery evidence. Report any failed or missing check to the owner. |

Record names, decisions and times in UTC. The owner assigns a player contact
and sets the next update time. If neither owner nor delegate is available,
maintain the hold and escalate privately.

## Contain and preserve evidence

1. Pause merges and manual deployments. Have a repository administrator suspend
   **Deploy to Production** and check queued and running jobs. Let active changes
   settle and confirm what finished before starting another deployment.
   [The workflow](../.github/workflows/deploy-production.yml#L9-L36) can run
   after successful main CI or by manual dispatch.
2. Record the impact window, affected operations, last good and current commit
   SHAs, workflow run and job results, project, site, live Hosting version and
   both published ruleset IDs. Save available logs and release records before
   changes. Keep originals read-only in restricted storage. Record source,
   collector, time and handoffs. Share only redacted extracts.
3. A release hold does not stop existing clients. If impact continues, the owner
   directs the operator to pause affected operations using a verified maintenance
   procedure. If none is available, escalate to the platform administrator,
   keep players informed and treat containment as unconfirmed.

## Notify players

Send an owner-approved message through the established support channel as soon
as players need to act. Use individual contact for account-specific follow-up.
Record delivery, update at the promised time even if work continues, and send a
resolution notice with any remaining actions. Keep player details out of public
reports. Escalate questions about other notifications to the owner promptly.

> Since [time and zone], we've been investigating [impact]. Keep your scorecard,
> leave app data intact and pause [action] until we confirm recovery. Contact
> [support] privately for help. Our next update is due by [time and zone].

## Choose the rollback

[Hosting ships first](../.github/workflows/deploy-production.yml#L49-L54).
[A later job](../.github/workflows/deploy-production.yml#L63-L82) publishes
Firestore rules, indexes and Storage rules. Check each outcome separately.
If only Hosting changed, leave compatible rules in place. If both need to
change, rehearse the intermediate combination with current and cached clients
before choosing the order. If no safe order exists, keep the hold and prepare
a reviewed forward fix. Do not rerun the whole workflow as a rollback.

Match the known-good Hosting version or rules commit to the approved release
record. Stop if the target is missing or uncertain. Run the [recovery checks](#verify-recovery-and-reopen)
on the proposed combination before deploying. Neither rollback restores player
data, indexes or Functions.

### Redeploy a previous Hosting release

1. In the Firebase console, confirm the project and site with the reviewer.
   Open **Hosting → Release history** for the live channel.
2. Match the recorded version and time. Open that release's menu, choose
   **Roll back** and confirm the approved target.
3. Record the new release and verify its version ID equals the selected one.
   [Firebase Hosting](https://firebase.google.com/docs/hosting/manage-hosting-resources)
   serves the retained version under a new release. Check the rules separately.

### Restore rules from an approved commit

Use a clean, disposable checkout of the intended client revision with reviewed
dependencies. Confirm the [Firestore](../firebase.json#L5-L8) and
[Storage](../firebase.json#L84-L86) paths and [demo scripts](../package.json#L10-L12).
Set `EXPECTED_SHA` to the full commit SHA (40 lowercase hexadecimal characters)
from the approved release record for the last known-good rules. With the reviewer,
confirm that [`deploy_rules`](../.github/workflows/deploy-production.yml) succeeded
for that commit (`github.event.workflow_run.head_sha` after CI or `github.sha` for
manual dispatch). Stop if the commit is unavailable locally.

Run from the checkout root. For a single service, keep only its file in `files`
and its target in `--only`. Stop on any failure.

```bash
(
  set -eu
  test -z "$(git status --porcelain)"
  [[ ${EXPECTED_SHA:?} =~ ^[0-9a-f]{40}$ ]]
  sha=$(git rev-parse --verify --end-of-options "${EXPECTED_SHA}^{commit}")
  test "$sha" = "$EXPECTED_SHA"
  files=(firestore.rules storage.rules)
  for file in "${files[@]}"; do git cat-file -e "$sha:$file"; done
  git restore --source="$sha" --worktree -- "${files[@]}"
  git diff --exit-code "$sha" -- "${files[@]}"
  npm run test:unit -- --maxWorkers=2
  npm run test:rules
  npm run test:offline
)
```

Review the diff against the deployed sources. **Only the authorised operator**
may proceed after owner approval. Confirm `PROJECT_ID` against the release
record and use the tested checkout for the
[scoped deployment](https://firebase.google.com/docs/rules/manage-deploy).

```bash
node_modules/.bin/firebase deploy --project "${PROJECT_ID:?}" --only firestore:rules,storage
```

Allow for propagation. Record the published IDs and compare each published
source to the tested file. If only part succeeds, stop, record the actual
combination and return to the owner before any further change.

## Verify recovery and reopen

Use synthetic players and demo emulators. Read back from a fresh session after
sync. Record the tested SHA, file versions and results for each case.

- Save offline for A, switch to B and reconnect. Verify no round for B. Switch
  back to A and verify one round with the correct player ID, course, date and score.
- Have a marker propose a card for A. After approval, require exactly one matching
  round for A and an approved proposal. On a separate card, interrupt approval
  and reconnect. Allow only the complete result or a pending proposal with no
  new round. Retry in the demo and verify a single complete result.

**Evidence gap.** The [approval test](../tests/rules/app-rounds.test.js#L79-L99)
checks successful read-back. The [offline tests](../tests/offline/whs-offline-readback.test.js#L165-L275)
exercise saves, retries and account changes. Neither establishes all-or-nothing
approval under interruption. Record that check separately. A missing result
keeps the hold in place.

The reviewer confirms the active versions, recovery results and impact trend.
Account for reports from the incident window privately. Preserve unresolved cases
for separate owner-approved reconciliation. Before lifting the hold, reconcile
the next main release with the recovered state and check for stale queued runs.
The owner records the reopening decision, restores the normal release process,
sets a monitoring window and names who will reinstate the hold if symptoms recur.

## Post-incident review

Reconstruct the timeline and cause, compare expected and observed results, and
review player impact and communications. Assign an owner and due date to each
repair, regression test and rollback drill. Verify completion before closure.

Use [NIST SSDF SP 800-218](https://csrc.nist.gov/pubs/sp/800/218/final) to review
roles (PO.2), protected release archives (PS.3), tests (PW.8) and cause analysis
(RV.3). Check log completeness and protection against [OWASP ASVS 4.0.3 Level 2](https://github.com/OWASP/ASVS/blob/v4.0.3/4.0/en/0x15-V7-Error-Logging.md)
V7.1.4 and V7.3.3. Apply [ASD Secure by Design](https://www.cyber.gov.au/sites/default/files/2023-10/Principles-and-Approaches-for-Security-by-Design-and-Default-%28October-2023%29.pdf#page=10)
by owning recovery and explaining outcomes to players. ISM ref TBC.

These are review goals. Confirm contacts, release retention, commit provenance
and maintenance options before relying on them.
