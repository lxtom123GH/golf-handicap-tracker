# How AI contributed

Codex (GPT family) read prior review notes, checked the candidate source and
test names, drafted this pack and wrote the PR checks. It ran local tests and
scans. The release table distinguishes earlier candidate runs from this PR's
checks. No model observed the deployed service.

- **Evidence before changes.** For a behaviour change, reproduce the failure
  first, make the fix and record both results on identified revisions. Use
  synthetic accounts. Keep private findings, credentials and player data out
  of public review material.
- **Independent challenge.** Request a Claude-family review of the exact diff,
  role boundaries, evidence and remaining gaps. Record disagreements and how
  a human resolved them. A second model's agreement is still advice.
- **Owner gate.** An independent human reviews the security-sensitive changes.
  Alex alone decides whether to merge and separately whether to release. A
  label, passing CI or AI assessment grants neither permission. See the
  [open sign-offs](RELEASE_GATE.md#decision-record).
