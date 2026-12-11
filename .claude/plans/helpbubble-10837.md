# helpbubble-10837: the Need help? bubble keeps clear of the line above the message box (kosmos#10837)

Addresses #10837.

## Finished looks like
- On an agent's page, when the line above the message box explains why it cannot send (`#d-dmoff`), neither the floating bubble nor its "Need help?" covers any part of that line.
- The bubble still keeps clear of Send and other controls as before, and still stays wholly on screen in a short window.

## What the bug is
`asbLift` moves the bubble up only for CONTROLS (ASB_SEL), and only when a quarter of the control is covered. The notice line is plain text, so the bubble, already lifted to sit just above Send, landed on it. The "Need help?" nudge sits 8px above the bubble's bottom, to its left, and was never measured at all.

## Design
- `ASB_TEXT_SEL = '#d-dmoff, #d-busy, #d-say-msg'`: the agent page's lines at its message box (why it cannot send, that it is working, what a send did). Named by id, not by class: `.fmsg` is the page's form-message class everywhere (Settings, modals), and lifting over every one would walk the bubble up a page of them, which the controls-only rule was written to stop. Any overlap with one of these lifts; controls keep the quarter rule.
- The notice (`#d-dmoff`, a bordered box) is measured whole when it has text; the bare lines by their client rects (their text, and the working line's face), since each is as wide as its column and an empty message slot keeps 1em of height.
- `asbLift(el, follower)` measures the "Need help?" nudge with the bubble against those lines only (controls stay the bubble's alone, as before), and moves it with the bubble. `asbPaint` now sets the nudge's visibility before measuring (it was set after, so the first paint measured a hidden nudge).
- The short-window cap accounts for the nudge reaching higher than the bubble, only when the nudge has a box: below 40rem the stylesheet hides it while its hidden flag stays false, and counting its empty box there pinned every lift to 16px.
- The style read now comes after the cheap rectangle test, since this runs on the assistant's tick.

## Rejected
- Hiding the bubble while a notice shows: the notice is exactly when a new person may need help.
- Reserving space under every composer: changes every page's layout for a floating control that is often absent.

## Tests
- `docs/browser-checks/render-assistant-bubble-3034.js` B15n: on an agent page with the real long reason in `#d-dmoff` and the nudge up, neither box overlaps the notice and the bubble sits higher than over Send alone. Controls: the same notice empty does not lift; a form message elsewhere under the bubble does not lift; at 500 wide (nudge hidden by the stylesheet) the bubble still clears the notice and Send; with the notice gone the bubble returns; a short working line whose box but not its words runs under the bubble does not lift it, a long one does; on a 420px-high window with the notice and the nudge up, both stay wholly on screen. Control run: the same check against the unfixed page fails B15n. The existing B15/B17 steps keep Send reachable and the short window on screen.
