# Golf's security promise

**A marker proposes. The player decides.** A golfer should be able to accept a
card without giving the marker control of their handicap record. Alex owns the
release decision. These are design requirements for the [release gate](RELEASE_GATE.md),
not a statement about a deployed version.

## Who can see or change what?

| Data and sensitivity | Intended access |
| --- | --- |
| Identity, email, approvals and coach links (restricted) | Firebase Auth establishes identity. Players maintain their own profile. Admins manage roles and approvals. Approved members see a directory including display name and current index. Full user records are for the player, assigned coaches and admins. |
| Rounds, handicap history, shots and practice (private) | Players manage their records. Assigned coaches can review and add coaching notes. Admins can support players and import rounds. A host manages their guests separately and keeps their history after guest removal. A marker can see their proposal and its decision. |
| Shared scores and social activity (limited audience) | Signed-in users may see explicitly public ordinary rounds and public competitions. Private event scores are for authors, authorised event viewers and admins. Accepted followers see feed items, without general access to private rounds. |
| Location traces, audio diaries, swing video and diagnostics (sensitive) | Trace access is for the player and admins. Diary file access through Storage rules is owner-only. Video owners upload, assigned coaches and admins may view and annotate. Uploading diagnostics requires a specific enabled account. Treat download links and local drafts as private. |

## Where trust stops

The phone, browser, local storage, queued writes and imported scores are untrusted.
Golf's checked-in Firebase project is separate from the Roast family. Sign-in to
another app confers no Golf role. Check the actual project and Auth domain before
release. Firestore and Storage rules check client requests. Privileged Cloud
Functions must check callers independently. App Check alone cannot grant access.
Google sign-in and reCAPTCHA are external boundaries. AI features can send prompts,
round data, diary audio or swing video to Google Gemini through Functions. Model
output cannot authorise changes.

## What must never happen

1. **P1** A round is saved for the wrong player or transferred between hosts.
2. **P2** Approval leaves a signed round without its decision, or a decision without its round at commit time.
3. **P3** A marker signs for the player or can edit or delete the player's signed round, even as an admin.
4. **P4** A Bingo Bango Bongo award is assigned to another golfer on the card, or the signed award map changes.
5. **P5** A user grants themselves privileges or reads private records or media outside their role.
6. **P6** A release trusts another project's identity or sends Golf data to the wrong backend.

Scores remain self-reported. Signing preserves the recorded result. It cannot
verify events on the course. Players may later remove their own record.
