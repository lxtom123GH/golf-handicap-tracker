# Golf release gate

**HOLD · 19 December 2026.** This pack adds checks. It does not ship the
candidate below. Keep the demonstration on synthetic accounts. A passing PR
check alone cannot clear the hold.

Use [NIST SSDF 1.1, SP 800-218](https://csrc.nist.gov/pubs/sp/800/218/final)
to organise the decision. Following [ASD Secure by Design](https://www.cyber.gov.au/glossary/secure-design),
the team owns the outcome from design through recovery. The selected
[OWASP ASVS 5.0.0 business logic](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x11-V2-Validation-and-Business-Logic.md)
and [authorisation](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x17-V8-Authorization.md)
controls cover parts of Level 2, including its Level 1 prerequisites. No compliance claim.

## Set and check requirements · PO.4, PW.1, PW.8

The [promises](DESIGN_PROMISE.md) below refer to **candidate C**,
[`91ce1a3240d0b2ae93ba263b5c22c379dd9e0b8f`](https://github.com/lxtom123GH/golf-handicap-tracker/tree/91ce1a3240d0b2ae93ba263b5c22c379dd9e0b8f)
on draft #200. They do not describe the default branch. **Proved** means
demonstrated for the named cases on C. **Partly proved** leaves a material
path open for verification. **Not proved** means no direct result for that
claim. Test counts are suite totals, shared across rows.

| Promise | Named control and ASVS requirement | Evidence on C, relative to `tests/` | Status and limit |
| --- | --- | --- | --- |
| P1 Right golfer | Object authorisation 8.2.2 and trusted enforcement 8.3.1. Bind player UID and guest ownership. | R `rules/guests.test.js`, `rules/app-rounds.test.js` and U `unit/pending-rounds.test.js` | **Partly proved**. Stored ownership and admin import covered. Verify shared-device draft recovery separately. |
| P2 All-or-nothing approval | Transaction integrity 2.3.3. Re-read the proposal and commit the decision and signed record together. | R `rules/pending-rounds.test.js`, `rules/app-rounds.test.js` and U `unit/pending-rounds.test.js` | **Partly proved**. Online transaction, failed commit and retry covered. Require independent confirmation across all writers and client versions. |
| P3 No marker control | Function and object authorisation 8.2.1–2. Only the player decides. Exclude the marker from subsequent writes. | R `rules/pending-rounds.test.js` and `rules/app-rounds.test.js` | **Proved** for the player decision and signed-round update and delete denials with ordinary and admin markers. |
| P4 Awards stay put | Related-value validation 2.2.3 and field authorisation 8.2.3. Match winner to golfer and preserve signed results. | R `rules/app-rounds.test.js` and U `unit/pending-rounds.test.js` | **Proved** for direct, guest and proposed cards, signed edits and an 18-hole award map. No claim about historical migration. |
| P5 Private data and roles | Least privilege 8.2.1–3. Role checks, follower consent and Storage ownership. | R `rules/approved-gate.test.js`, `rules/firestore.test.js`, `rules/diagnostics.test.js`, `rules/storage.test.js` | **Partly proved**. Client rules covered. Privileged services, shared links and processor handling need separate review. |
| P6 Correct backend | Trusted service enforcement 8.3.1. Verify project, Auth domain and data destinations against the approved release configuration. | U `unit/e2e-demo-safety.test.js` checks local isolation only. **0** release-target checks. | **Not proved** for the release build. Another app's compatibility tests cannot establish Golf's boundary. |

### Reproduce the wave-32 evidence

Use a disposable checkout of C with Node 24, JDK 21 and `npm ci`. These are
prior local results, not new runs against an integrated release.

| Run | Command | Recorded outcome |
| --- | --- | --- |
| R | `npm run test:rules` | 284/284 on demo Firestore and Storage. Earlier regression set went from 25 failing to 280 passing. Expanded set went from 2 failing to 284 passing. |
| U | `npx vitest run tests/unit --pool=threads --maxWorkers=2` | 1,834/1,834 in 190 files including reruns. The seven-file focused run went from 29 failing to 88 passing. |

## Protect source and check components · PS.1, PW.4

The base is `20af408e88306f5cfea32bd9ec63dfa85d631ff3`. Its two lockfiles
match C and the checks commit `d73f062b315d0ab13ed4c6ff1ef135ea54cdc64f`.

- On the base, `npm audit --omit=dev` reported **4** findings at root and
  **29** in `functions/`. Both returned nonzero. Counts are per dependency
  tree and can change with the registry. Repeat both privately on the release
  SHA. Hold for remediation and documented owner disposition.
- On the checks commit, `gitleaks detect --no-git --no-banner --redact -s .`
  in a clean checkout returned **2** detections (exit 1). Both match previously
  reviewed, unchanged material. Wave-32 history triage identified no privileged
  credential. This is not proof of absence. Investigate any change privately.
- [PR checks](../../.github/workflows/security-gate.yml) scan PR commits with
  Gitleaks, compare both production audits to the PR base and run R on the
  merge candidate. New or more severe findings fail the comparison. Unchanged
  findings warn and still block release. A registry change affecting both
  sides may only warn. Never substitute this comparison for absolute audits.

**Local check of the workflow commit above.** `npm run test:unit -- --maxWorkers=2 --pool=threads`
passed 1,798/1,798. R passed 252/252. Gitleaks 8.30.1 found zero detections
in the PR commit range. Both audit comparisons warned without a regression.
These checks used the default branch's application code. They cannot replace
the results for C.

## Decision record

**Still required · PW.7, PO.4, PS.3.** Record the exact integrated SHA, date,
reviewer names, evidence links and decisions privately. Refresh on any change.

- [ ] **Claude-family reviewer** challenges the diff, tests and unresolved
  assumptions independently of Codex. Record the response to each concern.
- [ ] **Independent human security reviewer, to be named by Alex**, checks
  P1–P6, the rules and client pairing, both audits and scan triage.
- [ ] **Alex** confirms project and Auth settings, resolves gaps, records a
  compatible recovery release and signs the merge and release decisions separately.
  Record both **before merging** because the existing [production workflow](../../.github/workflows/deploy-production.yml)
  can ship a successful default-branch build automatically. This PR check
  does not enforce that decision.
  Keep signing online and request fresh per-player cards for older mixed awards
  pending that decision.

**Integration order.** Review #129, then #215, then #200. Leave duplicate
#172 out. Reconcile #207 and #147 separately before considering offline
approval. The pack itself can land independently. Repeat R and U on the
actual integrated SHA. Keep the hold for missing results or signatures.

**What was not tested.** No production access, deployed rules or settings,
full browser suite, real devices, offline reconnect, mixed-version rollout,
rollback drill or hosted check of this workflow. See [AI use](AI_USE.md)
and [incident response](AFTER_RELEASE.md) for RV.1–3.
