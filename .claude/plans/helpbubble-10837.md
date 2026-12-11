# helpbubble-10837: the Need help? bubble keeps clear of the line above the message box (kosmos#10837)

Addresses #10837.

## Finished looks like
- On an agent's page, when the line above the message box explains why it cannot send (`#d-dmoff`), neither the floating bubble nor its "Need help?" covers any part of that line.
- The bubble still keeps clear of Send and other controls as before, and still stays wholly on screen in a short window.

## What the bug is
`asbLift` moves the bubble up only for CONTROLS (ASB_SEL), and only when a quarter of the control is covered. The notice line is plain text, so the bubble, already lifted to sit just above Send, landed on it. The "Need help?" nudge sits 8px above the bubble's bottom, to its left, and was never measured at all.

## Design
- `ASB_TEXT_SEL = '#d-dmoff, #d-busy'`: the agent page's lines just above its message box (why it cannot send; that it is working, or must sign in again), the band the bubble is lifted into when it clears Send. The line under the box (`#d-say-msg`) is left out: the card is about the line above, and the bubble sits above the box there. Named by id, not by class: `.fmsg` is the page's form-message class everywhere (Settings, modals), and lifting over every one would walk the bubble up a page of them, which the controls-only rule was written to stop. Any overlap with one of these lifts; controls keep the quarter rule.
- The notice (`#d-dmoff`, a bordered box) is measured whole when it has text; the bare lines by their client rects (their text, and the working line's face), since each is as wide as its column and an empty message slot keeps 1em of height.
- `asbLift(el, follower)` measures the "Need help?" nudge with the bubble against those lines only (controls stay the bubble's alone, as before), and moves it with the bubble. `asbPaint` now sets the nudge's visibility before measuring (it was set after, so the first paint measured a hidden nudge).
- The short-window cap accounts for the nudge reaching higher than the bubble (a guard: today's nudge is 42px against the bubble's 52px and sits 8px above its bottom, so it never reaches higher and the term is 0; the browser check tests the bubble's cap, not this term), only when the nudge has a box: below 40rem the stylesheet hides it while its hidden flag stays false, and counting its empty box there pinned every lift to 16px.
- The style read now comes after the cheap rectangle test, since this runs on the assistant's tick.

## Decided
- The bubble follows these lines as they come and go (the working line each turn), on the next tick, as it already follows Send. Deliberate: a line it covers is the worse outcome.
- Deferred (pre-existing): `asbLift` stops after three passes without re-checking the last; a chain of a control, a line and another control could still leave one covered. Unchanged by this card and not seen on the agent page.
- Looked at (review round 7): a bubble lifted above the notice sits at the foot of the thread, and the existing control rule can lift it further over a link or button there (a quarter covered), up to the three passes. That is the bubble's own rule for controls, unchanged here; this card only adds the lines it must not cover. The "Replying to" strip between the notice and the box is protected by its close button's quarter rule, as before.
- The plan file keeps this repo's `<branch>.md` naming, as the other plans here do.

## Rejected
- Hiding the bubble while a notice shows: the notice is exactly when a new person may need help.
- Reserving space under every composer: changes every page's layout for a floating control that is often absent.

## Tests
- `docs/browser-checks/render-assistant-bubble-3034.js` B15n: every arm first measures its line against the bubble and the nudge where they sat over Send alone (so it proves the line was in the way), then after the paint. Arms: the notice with the long reason (cleared by a lift); CONTROL the notice empty (in the way, no lift); a short working line whose box but not words is in the way (no lift); a long one (lift); CONTROL a form message elsewhere under the bubble (no lift); a 300px-high window with the notice (fourteen reasons) scrolled to the top, where the cap decides (on that page the notice is laid out at a fixed place from the top, below a short window, so it must be scrolled up) (both stay on screen); 500 wide with the nudge hidden by the stylesheet (lift above 16px, clear of the notice and Send); back to where it sat. Control run: the same check against the unfixed page fails B15n. The existing B15/B17 steps keep Send reachable and the short window on screen.
