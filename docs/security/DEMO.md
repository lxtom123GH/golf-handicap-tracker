# Who can see a marked round?

Run from this checkout with Node 22 or 24, Java 21 and the Firebase emulator
binaries available. Use a separate clone for concurrent runs. The existing
runner writes a temporary Firebase config in this checkout.

```sh
npm ci --no-audit
node --test scripts/demo/check-guard.mjs
npm run demo:security
```

The script pins `demo-golf-tracker`, starts fresh Auth and Firestore on
loopback and stops them on exit. Conflicting project IDs and inherited
emulator endpoints are refused. It needs no real login or project settings.
Show the PASS lines only. Keep debug files private.

## Presenter script

1. “The marker proposes 84 at Demo Links. The player signs it.” Two
   disposable email accounts use separate Firebase clients. A third,
   anonymous Auth session represents the stranger. Only the membership
   setup uses emulator admin access. All three have approved member
   profiles, with no coaching link or administrator role.
2. “Both people can read the approved scorecard.” Follow the two server
   reads of the same `pending_rounds` document. The marker can see the
   accepted score. A separate read of the player's private `whs_rounds`
   record by that marker must be denied. Marker status alone grants no
   access to the private record.
3. “Knowing the document ID is insufficient.” The stranger tries a read,
   edit and delete against each document. Only a rules permission denial
   counts. Finish with the owner's server read of the unchanged 84.

Expect ten PASS lines and exit zero. Any error, unexpected grant or missing
positive result blocks the claim. Use the three steps above as a walkthrough
only and say **isolation is unverified**. Never grant the marker extra
privileges to make the demo work.

## Release evidence and limits

Use [NIST SSDF](https://csrc.nist.gov/pubs/sp/800/218/final) PO.4 to set
the decision above and PW.8 to record the tested revision, command, outcome
and exceptions. This is a narrow example of data authorization under
[OWASP ASVS 5.0.0 V8.2.2](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x17-V8-Authorization.md)
within an L2 review. Following the [ASD joint Secure by Design guidance](https://www.cyber.gov.au/sites/default/files/2023-10/Principles-and-Approaches-for-Security-by-Design-and-Default-%28October-2023%29.pdf),
the team owns the access decision and reports limitations. No compliance claim.

This checks specific direct operations under the local rules. It says nothing
about every role, public or guest rounds, the phone UI, offline approval,
older clients or deployed policy. Recheck the chosen integration head.
Alex still needs to confirm the marker boundary and authorize any release
after independent human rules review. Record the reviewer's name and a
separate cross-family review of the exact head. AI feedback cannot sign off.
