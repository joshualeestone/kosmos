# badgefollow-10934: App Store badge follow-ups (task 62 of Fleet Builders, from kosmos#10934 / PR #10955)

## Problem
Deferred from #10955's last review rounds:
1. Closing the badge with its X from the keyboard dropped the focus to the page's body (the start of the Tab order).
2. A selection left on the Tasks page kept its Close them bar unhidden, which hid the badge on every other page.
3. The narrow-window hide (max-width: 1159px) and the My Agents padding rule (min-width: 1160px) were not written as
   complements.
4. server.test.js's Play badge PNG check passed on any body starting with a replacement character.

## Change
1. web/index.html sbadgeClose: a close by key press (click detail 0) with the focus on the X moves it to what the
   screen already has: the open .dsec with the kbd-landed ring (#4961), else the shown page's focusable step heading,
   else on a screen with no tab its first control (Create's Back), else focusBoardHome (the lit tab). A pointer close,
   or a close with the focus elsewhere, moves nothing. Nothing on the page is given a tabindex, label or class to get
   there except the section's existing kbd-landed.
2. The :has() hide names #panel-tasks:not([hidden]), and is its own rule.
3. The hide is `not all and (min-width: 1160px), not all and (hover: hover)`, the mirror of the padding rule.
4. server.test.js reads the raw bytes.

## Not done here
- Trademark lines on the Settings store badges (copy).
- Round 8's coverage warning for the step-heading rung and its nits: task 62.
