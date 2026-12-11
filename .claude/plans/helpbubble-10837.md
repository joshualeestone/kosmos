# helpbubble-10837: the Need help? bubble keeps clear of the line above the message box (kosmos#10837)

Addresses #10837.

## Finished looks like
- On an agent's page, when the line above the message box explains why it cannot send (`#d-dmoff`), neither the floating bubble nor its "Need help?" covers any part of that line.
- The bubble still keeps clear of Send and other controls as before, and still stays wholly on screen in a short window.

## What the bug is
`asbLift` moves the bubble up only for CONTROLS (ASB_SEL), and only when a quarter of the control is covered. The notice line is plain text, so the bubble, already lifted to sit just above Send, landed on it. The "Need help?" nudge sits 8px above the bubble's bottom, to its left, and was never measured at all.

## Design
- `ASB_TEXT_SEL = '.dmoff, .dmbusy, .fmsg'`: the lines beside a message box that say why it cannot send or what a send did. Any overlap with one of these lifts (a covered part of a sentence is lost); controls keep the quarter rule. Empty lines have no height and are skipped.
- `asbLift(el, follower)` measures the nudge together with the bubble and moves it with the bubble, so a line either one covers lifts both. `asbPaint` now sets the nudge's visibility before measuring (it was set after, so the first paint measured a hidden nudge).
- The short-window cap accounts for the nudge's extra height above the bubble.

## Rejected
- Hiding the bubble while a notice shows: the notice is exactly when a new person may need help.
- Reserving space under every composer: changes every page's layout for a floating control that is often absent.

## Tests
- `docs/browser-checks/render-assistant-bubble-3034.js` B15n: on an agent page with the real long reason in `#d-dmoff` and the nudge up, neither box overlaps the line, and the line runs under the bubble's column (so the clearance comes from the lift). The existing B15/B17 steps keep Send reachable and the short window on screen.
