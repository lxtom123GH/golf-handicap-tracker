# UX hill climb round 2

The starting application is [#43 at 97f123a](https://github.com/lxtom123GH/golf-handicap-tracker/pull/43). The [frozen scorer](../ux-score), [three-gate rubric](../out/RUBRIC.md) and [original product proposals](../out/PROPOSALS.md) are inherited from that PR.

## Starting measurement

The [fresh run](baseline/score.json) reproduced all 28 undersized controls and 14 console/page diagnostics in [#43’s last run](../out/round-3/score.json). This host also reported two serious colour-contrast nodes on the coach athlete screen on each scored viewport. Four nodes add 12 weighted axe points plus four explicit contrast points. The starting score for comparisons here is **58**. An initial run lost the desktop Admin login while a second build wrote to the preview directory. Its incomplete matrix was discarded. Subsequent standalone builds used a separate output directory.

All three themes come from [CLIMB.md, “Round 3 · Round setup”](../out/CLIMB.md#round-3--round-setup) and its per-screen measurements. The two pending-auth proposals still belong to a separate review.

## Kept 1 · Admin quota and import controls

The [baseline Admin checkpoint](baseline/score.json) found four 19 px quota fields per viewport. Add Email, Template, CSV Import and the Excel picker also fell below 44 px. The change sizes the native quota fields and Excel picker button, gives Add Email its content width and lets the template link occupy its own space above the User field. The focused test also checks the missing-file message. Related report: [Task 099, “Change”](../../../docs/reviews/task099-phone-admin.md#change).

Score **58 → 26**. Admin accounts for 16 fewer undersized targets. The other 16 points came from the coach contrast observations being absent in this run. No coach change was made in this round. Regression tests passed 1,923/1,923, the build passed and the Admin test went from three failures to three passes. [Score](round-1/score.json) · [SE import before](round-1/iphone-se-csv-before.jpg) / [after](round-1/iphone-se-csv-after.jpg) · [desktop import before](round-1/desktop-csv-before.jpg) / [after](round-1/desktop-csv-after.jpg) · [phone user rows before](round-1/phone-users-before.jpg) / [after](round-1/phone-users-after.jpg)

## Kept 2 · Coach roster and athlete details

The [earlier coach checkpoints](round-1/score.json) each found a short View, Back to Roster and Save Note action. The [SE Notes capture](round-2/iphone-se-athlete-note-before.jpg) also shows the note card occupying half the available row. On mobile, cards with a two-column span introduced an implicit grid column. The new rule spans the existing columns, so the narrow layout has one full-width column and wider screens retain two.

The contrast diagnostic found text at **2.56:1** on white. A focused check waits for the shot-pattern and assigned-drill empty states and reads the rendered foreground and card background. Both messages now use the app’s muted text colour. The matching loading messages use it too. Related report: [Task 013, “Findings and ownership”](../../../docs/reviews/task013-accessibility.md#findings-and-ownership).

The [layout-only attempt](coach-layout-attempt/score.json) scored **28** against 26 and was rejected. Two contrast nodes remained on one scored viewport. On all three focused layouts both settled empty states failed at 2.56:1. With the colour fix the focused test passed 3/3, the two messages reached 7.58:1 on white, and the score fell **26 → 20**. All 1,923 regression tests and the build passed. [Score](round-2/score.json) · [SE Notes before](round-2/iphone-se-athlete-note-before.jpg) / [after](round-2/iphone-se-athlete-note-after.jpg) · [desktop Notes before](round-2/desktop-athlete-note-before.jpg) / [after](round-2/desktop-athlete-note-after.jpg) · [phone athlete before](round-2/phone-athlete-before.jpg) / [after](round-2/phone-athlete-after.jpg)
