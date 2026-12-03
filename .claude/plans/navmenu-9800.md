# navmenu-9800: the narrow top bar menu opens under its button

Card: kosmos#9800 (Josh 2026-12-03 08:23, via Splinter). Branch `navmenu-9800`, on main at the 0.8.43 pin c9f6bbdf43.

## Problem

Below 56rem the top bar folds Agents / Projects / Tasks into a menu button (#burger) at its far right. The open list
should drop under that button. It opened in the middle of the bar instead.

Measured on 0.8.43, on a throwaway board (mobile-shots.js --keep), with the menu open:

- At 520px: button x 454 to 498, list x 196 to 324.
- The list was 129px wide, centred in the header, at 520, 524 (dark), 700 and 896.

## Cause

`header > .tabs { justify-self: center }` (from e275a6bc99, 2026-08-22) still applies inside the narrow
`@media (max-width: 56rem)` block. The header is a grid. On an absolutely positioned grid child, `justify-self: center`
beats `left: 0; right: 0`, so the list shrinks to its content and centres.

## Change

1. **web/index.html, narrow block:** `.apphead .tabs` gets `justify-self: end; left: auto; right: 0`. The list keeps its
   shrink-to-fit width, and its right edge sits on the header's right edge, which is where the button ends. Nothing
   changes above 56rem, because the rule is inside the narrow block.
2. **docs/browser-checks/render-navmenu-anchor-9800.js (new):**
   - Over file://, it opens #burger at 360, 520, 700 and 895px, in light and dark.
   - It asserts the list's right edge is within 4px of the button's, its top is 0 to 28px below the button, and it
     stays inside the window.
   - In-page control: the old centring is forced back on, and the same assertion must fail.
   - SITE_COUNTS line added in browser-checks-reason-grep.test.js.
3. **docs/browser-checks/mobile-shots.js:**
   - New `narrow` size (520x800, desktop: mouse, no touch), so design shots can show a computer's narrow window.
   - phoneOnly screens are skipped only at desktop or tablet sizes over 896px, so `nav-menu` is shot at `narrow`.

## Proof

- **Before and after, at 520px:** list x 196 to 324 before, 391 to 496 after. The button is x 454 to 498.
- **Control by hand:** the new check run against origin/main's web/index.html exits 1 with 8 problems, one per width
  and theme. On the branch it exits 0.
- **Existing burger checks:** all 10 render checks that open #burger pass on the branch, none skipped.
- **Focused node tests:**
  - browser-checks meta tests, web.nonavy-9608, every-test-runs, no-name/no-brand: 40/40
  - tests touching mobile-shots: 91/91

## Weakest premise

The 2px at 520 and 524: the button there ends 2px past the header's right edge, so the list's edge sits 2px inside
the button's. I judged that within "a few px" and did not chase the button's own overhang.
