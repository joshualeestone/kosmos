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
   - It asserts the list's right edge is within 4px of the button's and within 1px of the header's right edge, its
     top is 0 to 28px below the button, and it stays inside the window.
   - The control must turn both edge rules red, each one by name.
   - In-page control: the old centring is forced back on, and the same assertion must fail.
   - Runs in Chromium and WebKit (`ENGINES`): the Mac app is a WKWebView, and Josh's 524px window was the Mac app.
   - Registered in docs/browser-checks/gated.txt so tools/browser-checks.sh runs it (tools.browser-checks-wired.test.js).
   - SITE_COUNTS line added in browser-checks-reason-grep.test.js.
3. **tools.mobile-shots-desktop.test.js:** plan-only tests for the narrow size, plus a sweep over every flagged
   screen (needsAppTabs / needsData screens left out, since they skip for another reason). A mutant restoring the
   first, looser skip rule reds 2 of them.
4. **docs/browser-checks/mobile-shots.js:**
   - New `narrow` size (520x800, desktop: mouse, no touch), so design shots can show a computer's narrow window.
   - A phone-only screen still skips every desktop size, unless it opts in with `narrowDesktop: true`. Only
     `nav-menu` does, so it is shot at `narrow`. The phone states (on-screen keyboard, the iPhone app header) are not.
   - Desktop-only screens skip anything under 960px, `narrow` included: the one-screen view starts at 960px.
   - Plan-only runs confirm it. At `narrow`: nav-menu is planned; cons-agents, room-keyboard-7196 and
     room-typing-7272 are skipped. At 1280: cons-agents is planned, nav-menu skipped.

## Proof

- **Before and after, at 520px:** list x 196 to 324 before, 391 to 496 after. The button is x 454 to 498. The widths
  differ (128px on the seeded board, with nav badges, against 105px over file:// with none); the fix does not size the
  list, it keeps its own width.
- **Control by hand:** the new check run against origin/main's web/index.html exits 1 with 32 problems (both edge
  rules at each width, theme and engine). On the branch it exits 0, with WebKit measuring the same as Chromium.
- **`narrow` size end to end:** `/design-shots` ran nav-menu at `narrow` and `iphone15`, light and dark, at b0d337502b
  (after the skip-rule changes): exit 0, 4 shots, 0 overflow, 0 errors. The first set (6ce69fed56) was approved by
  Mona Lisa; the retake shows the same.
- **CI-found, fixed:** the surface gate (#2518) matched the word "grid" in the new CSS comment against three checks;
  all three pass on the branch, overridden per check in ebdce9c404. browser-checks-indexed.test.js needed the README
  row (5f2e5b30b7); all 28 test files that read docs/browser-checks pass, 348/348.
- **Fallback, measured:** with justify-self forced to normal, `left: auto` alone keeps the list at x 391 to 496 at
  520px in both engines; the old `left: 0` stretches it to 24 to 496.
- **Existing burger checks:** all 10 render checks that open #burger pass on the branch, none skipped.
- **Focused node tests:**
  - mobile-shots-desktop, browser-checks-wired, reason-grep, teardown-guard, firstrun, every-test-runs, nonavy,
    no-name/no-brand: 63/63
  - earlier: the other tests touching mobile-shots, 91/91

## Weakest premise

The list is anchored to the header's right edge, not the button's. Below 40rem the button overhangs the header by
2px (`.burger { margin: -2px }`), so there the list ends 2px inside the button. The check pins the header edge to 1px
and allows 4px against the button; I judged 2px inside "a few px" of the card's ask. If the button's margin changes,
the list will not follow it.

Not done: `MSHOTS_COVER_CONTROL=spill` is refused when every size is a desktop one, which now includes `narrow`. Its
reason is about 1280px; nothing breaks, so it is left as it is.
