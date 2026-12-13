# msgrefwk-10974 (kosmos#10974)

## Finished looks like
render-msgref-4631's real-WebKit arms (R12, C3) pass every time on a loaded machine, without a retry, and still fail when the menu truly does not open.

## Cause (measured)
WebKit delivers a scroll's event at its next rendering frame. paintRoom ends with room.scrollIntoView(), and the page closes this menu on any scroll (`window` capture scroll listener -> msgMenuClose). Instrumented run on a quiet machine: the late scroll event at 296 ms called msgMenuClose, the real right-click's mousedown came at 305 ms, the menu opened at 312 ms. On a busy machine the scroll event lands after the open and closes the menu: `{"open":false}`. Not the product: a person cannot right-click within a frame of a scroll the page made itself.

## Change (docs/browser-checks/render-msgref-4631.js, WebKit section only)
- settle(page): before each real right-click, wait until a whole animation frame passes with no scroll event after the last one (caps: 120 frames, 5 s).
- until(page, fn): wait for what the step is about (the menu shown, a copy made), 3 s cap, instead of a fixed 150 ms; only a timeout is swallowed.
- twoFrames(page): after the menu shows, two more frames before it is read, so a menu that opens and then closes fails (2 s cap).
- The R12 control waits for its right-click to reach the page (a contextmenu counter), then two frames, and fails if it never arrived.
- The page counts scroll events; R12 and C3 report `scrolled` since the click, so a future red says whether a scroll closed the menu.

## Measured
- Forced race (a probe: a page scroll set inside an animation-frame callback, so its event waits for the next frame, then the real right-click at once), 10 runs each: without settle, the menu was not open in 10 of 10 (events: contextmenu at 276, the late scroll at 285); with settle, 0 of 10 (scroll at 279, contextmenu at 298).
- The menu truly not opening in WebKit (the page's contextmenu handler made to return in WebKit, from a saved copy, restored): the fixed check fails R12 and C3 with `"scrolled":0`.
- The fixed check on this branch: 69 pass.
- Load alone (4 original and 4 fixed copies at once, 5 rounds) did not reproduce it here (0 of 20 either way); the forced race is the proof, the CI reds the symptom.

## Review 1 (opus, blind)
- No blocker. The cause and settle() read correct (scroll steps run before animation-frame callbacks in a rendering update).
- WARNING taken: C3's reds are not explained by paintRoom's scroll (by C3 it was delivered long before). C3's cause is NOT measured; settle() before C3 covers a pending scroll of any origin, and `scrolled` will name it if it comes back.
- WARNING taken: two frames after the menu shows, then read, so a menu that opens and then closes fails.
- WARNING taken: the R12 control waits for its contextmenu to reach the page (a counter), then two frames, and fails if it never arrived.
- NIT taken: settle() ends after 5 s whatever the frames do.
- Mutation for the control (WebKit opens its menu over the person's own selection, from a saved copy, restored): R12 CONTROL fails {"kept":false,"arrived":true}.

## Review 2 (sonnet, blind, whole branch)
- No blocker. WARNING taken: twoFrames gets a 2 s cap like settle's 5 s. Kept (noted by the reviewer as acceptable): after settle's cap the click goes ahead, and `scrolled` names a scroll that closes the menu.
- NITs taken: the plan's Change section; settle ends once; until swallows only a timeout.

## Review 3 (opus, blind, whole branch): converged
- No blocker, no warning.
- NIT taken: settle's comment and this plan said "two frames with no scroll"; it ends one scroll-free frame after the last scroll's frame, which is what a pending scroll needs. Wording corrected.
- NIT kept: settle's and twoFrames' timers are not cleared after an early end (harmless).
