# navbase-9741: one baseline for every top-nav label, badge or not

Card: joshualeestone/kosmos#9741 (Josh 12-02 17:23: "Projects is a little bit higher up on a baseline than Tasks").

## Cause (measured)

`.navbadge` is an inline-flex box 1.15rem tall with `vertical-align: middle`. Inside a tab's line it makes the line
box taller (38px tab became 40.9px), and the `.tabs` row is a flex row with the default `align-items: stretch`, so
every tab grows to that height. A badged tab's label stays on its own line's baseline while the other tabs' labels,
in their now-taller boxes, drop: measured, with Tasks shown and a Projects badge of 9 or 99+, Agents and Tasks sat at
34.45 and Projects at 33.00 (the 1.45px Josh saw), in light and dark, both looks, 1440 and 1000px.

## Change

- `web/index.html` `.navbadge`: `margin-block: -.5rem`. Equal negative block margins leave the badge drawn exactly
  where it was (its middle does not move) but take it out of the line-height calculation, so the tab keeps its
  38px height and every label stays at 33.00.
- `docs/browser-checks/render-nav-badges-3216.js`: a new arm with Tasks shown and badges of 0, 9, 99+ and both (Agents 9
  with Projects 99+), against the same measure with no badge, in light and dark, default and new look, 1440, 1000 and
  700px (menu open). In the header row the bug moves labels (34.45 against 33.00), so the arm compares each label's
  text bottom (a Range over its text node); in the menu column labels do not move but a badged tab grows (42.9px
  against 40), so every arm also holds each tab's height to its no-badge height. A sanity arm asserts the expected
  layout and that every label is drawn, so a missed menu click (zero-size boxes agreeing with zeros) cannot pass.
  Badge 0 is hidden, so it re-measures the control. Without the fix 36 arms red (24 row, 12 column); removing the
  menu click reds the sanity arm.
- `docs/browser-checks/mobile-shots.js`: screens `nav-badge-9741-9` and `nav-badge-9741-99` (`notInApp`, since the app
  hides the top nav), which wait for the menu to open and for the badge to be drawn, or fail the shot.

## Rejected

- `align-items: center` / `flex-start` on `.tabs`: stops the stretch but leaves a badged tab taller than its
  neighbours, so its gold underline (`margin-bottom: -15px` puts it on the header edge) would sit lower. Wrong.
- `position: absolute` badge (the phone menu's `.pnav-badge` style): changes the badge's horizontal layout and the
  #3216 check's inline contract.
- `vertical-align: text-top`/`baseline`: still contributes the box height in some looks; not one rule for all.

## Weakest premise

That the label's Range bottom is a faithful baseline proxy: it is, while all three labels share one font, size and
line-height, which holds for these tabs (the new look changes weight only on the lit tab, not size).
