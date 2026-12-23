# Round decisions

## Starting head

The original application revision was `12eb93c86fb3ae169f93d848cb71b83028f1aacf`. The scorer and rubric were committed at `9883ee6` before the first UI change. The baseline contains eight screen checkpoints on each scored viewport. Of 112 points, 98 were undersized controls and 14 were console or page diagnostics. The scorer retains error counts and omits message text. Counts refer to observations across screens, so a shared button can contribute more than once. [Baseline measurements](baseline/score.json) · [Rubric and open PR exclusions](RUBRIC.md)

## Round 1 · Account and navigation

Login, registration, pending logout and the signed-in navigation all reused undersized actions. Sizing those controls first helped multiple roles. Four new phone regression cases failed on the original UI and all four passed after the CSS change. The score fell from 112 to 77. All 35 points came from the target-size metric. **Kept.** [Baseline measurements](baseline/score.json) · [Round 1 measurements](round-1/score.json) · [Accessibility audit, Findings and ownership](../../../docs/reviews/task013-accessibility.md#findings-and-ownership)

## Round 2 · Coach shot filters

The athlete view contained nine 22 px-high filters, accounting for 18 of the remaining 63 target observations across the two scored widths. A separate populated fixture isolated the controls below the fold. It also showed the description starting 15 CSS pixels above the bottom of its heading. The target test failed on all three layouts. A second red check reproduced the heading overlap on all three. [Round 1 measurements, coach athlete screen](round-1/score.json) · [Phone detail before](round-1/phone-shot-filters.jpg) · [Golf UI style guide, Controls and states](../../../docs/UI-STYLE-GUIDE.md#controls-and-states)

The revised panel groups club and time choices, exposes the existing selections through `aria-pressed` and gives each button at least 44 × 44 CSS pixels. Phone users get two rows of three clubs and a row for dates. The test selects Irons, narrows the window until there are no matches, then widens it and verifies that the shot returns with Irons still selected.

The score fell from 77 to 59. All 18 points came from the nine filters on each scored viewport. All three focused coach cases and all 15 scored browser cases passed. The nine passing cases in the focused batch also include six account/navigation regressions. Its three failures were the new round-setup size test running on the pre-round-3 UI. **Kept.** [Round 2 measurements](round-2/score.json) · [Phone detail after](round-2/phone-shot-filters.jpg)

## Round 3 · Round setup

The setup screen accounted for 17 of the remaining 45 undersized observations across the scored widths. Both had short mode, hole-count and guest controls. The phone's location fixture also exposed short course-rating inputs, the rating explainer and the Daily Handicap override. The test chooses a custom course explicitly so every layout exercises all eleven controls. The golfer switches modes, changes the round length, opens and closes the ratings explanation, enters a par and override, and adds a synthetic guest. All three layouts reached the size assertion and failed it before the CSS change. [Round 2 measurements, player setup screen](round-2/score.json) · [Phone setup before](round-2/phone-setup.jpg) · [Phone scoring controls, Result](../../../docs/reviews/task100-scoring-targets.md#result)

The score fell from 59 to 42. The setup checkpoint has zero undersized controls on both scored layouts. All three setup cases and all 15 scorer cases passed. **Kept.** This uses the third and final keep. The 28 remaining target observations are in Admin (16), Handicap (6) and the coach roster/detail actions (6). [Round 3 measurements](round-3/score.json) · [Phone setup after](round-3/phone-setup.jpg)
