# If a Golf security promise fails

**Alex owns intake, containment and the decision to resume.** Report privately
to Alex. If the repository's Security tab offers **Report a vulnerability**, use
that route. Otherwise use an established private channel with Alex. Keep personal
data, credentials, raw logs and reproduction details out of public issues and PRs.

## Triage and contain

1. Alex records time and timezone, affected promise, release SHA, Hosting release
   identifier, rules versions, client version, scope and a redacted symptom in a
   private incident record. Acknowledge the report and assess notification needs.
2. Freeze merges and manual releases. Check for in-flight releases. Ask affected users to pause the operation and preserve unsynced
   cards. Avoid clearing site data or repeatedly approving a card. Reproduce only
   with synthetic accounts on the demo emulators.
3. For a **client regression**, Alex selects the last known-good Hosting release
   from the private release record. First check its client against the current
   rules and Functions on the emulators, including queued writes. If compatible,
   Alex can use the [Firebase Hosting rollback procedure](https://firebase.google.com/docs/hosting/manage-hosting-resources)
   in the Golf project. Open **Hosting & Serverless → Hosting**, confirm the site,
   find that exact previous entry in **Release history**, then select **⋮ → Roll back**.
   Confirm the target and record the resulting release ID and time.
4. **Stop if the release is missing, incompatible or the issue involves access
   control.** Hosting rollback cannot revoke cached clients or undo data writes,
   rules or Functions. For emergency signing suspension, prepare a separate
   reviewed change in `firestore.rules`. Refuse new proposals, transitions to
   approved and creation of signed rounds. Preserve reads and ordinary personal
   scoring. Test each denial and retained operation locally. Only Alex may
   authorise a rules rollout. Treat it as one-way. Never restore weaker rules
   just to accommodate an older client.

## Fix and reopen

Use the [gate's commands](RELEASE_GATE.md) from a clean checkout of the fix.
Reproduce the reported case in a failing regression test first.

| Symptom | First rerun |
| --- | --- |
| Wrong golfer, partial approval, marker access or changed award | R and U, including a refused commit, retry and readback by each party |
| Unexpected profile, media or feed visibility | R, including the affected role and an unrelated account |
| Wrong backend or data destination | U and independent verification of the candidate's project, Auth domain and processor configuration |
| Dependency or secret report | Both absolute audits or the redacted scan and private history review. Alex revokes or rotates confirmed credentials at the issuer and checks exposure. |

Repeat the full gate on the final SHA. Reconcile affected records privately with
the player before any repair. Alex records root cause, preventive change, test
results, reviewer names and residual risk, then informs the reporter and affected
users. Keep the hold until Alex signs off. This is a runbook, not a record of a drill.
