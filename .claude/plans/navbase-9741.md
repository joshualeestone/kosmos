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
- `docs/browser-checks/render-nav-badges-3216.js`: a new arm compares every label's text bottom (a Range over the
  label's text node) with Tasks shown and a Projects badge of 0, 9 and 99+, against the same measure with no badge,
  in light and dark, default and new look, 1440, 1000 and 700px (menu open, where labels are compared to their own
  tab's top). Without the fix it reds 16 arms; with it all pass.
- `docs/browser-checks/mobile-shots.js`: screens `nav-badge-9741-9` and `nav-badge-9741-99` for the design shots.

## Rejected

- `align-items: center` / `flex-start` on `.tabs`: stops the stretch but leaves a badged tab taller than its
  neighbours, so its gold underline (`margin-bottom: -15px` puts it on the header edge) would sit lower. Wrong.
- `position: absolute` badge (the phone menu's `.pnav-badge` style): changes the badge's horizontal layout and the
  #3216 check's inline contract.
- `vertical-align: text-top`/`baseline`: still contributes the box height in some looks; not one rule for all.

## Weakest premise

That the label's Range bottom is a faithful baseline proxy: it is, while all three labels share one font, size and
line-height, which holds for these tabs (the new look changes weight only on the lit tab, not size).
