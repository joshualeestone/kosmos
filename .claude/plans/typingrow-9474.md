# #9474: the working row hides the bottom of the newest message

Card: https://github.com/joshualeestone/kosmos/issues/9474 (Josh 11-30 09:11 CST). Never ask for Josh's screenshot.

## Measured (hosted macOS, the real page with fetch stubbed, Chromium and WebKit, six window sizes; branch m9474-never-merge)
- Not reproduced in 96 ordinary cases (a send, then the row).
- REPRODUCED 6 of 32 when the message lands and the row shows in ONE frame: `__wasOnFloor` false, 32 px off the floor, the newest
  message 30 px hidden. Cause: the pin's scroll event is dispatched before holdFloorOnResize's ResizeObserver, reads the box
  already 32 px shorter, records "scrolled away", and the observer then leaves the person there.
- First fix (ignore a scroll while the height differs from the observer's) REJECTED: in WebKit it moved people reading back (8 of
  96), since a height can change with no observer call.

## Change
- A scroll in a box that has just shrunk is judged by the height it had, that one event only. 0 of 96 after, reading back and
  120 px up included.
- `web.resize-floor.test.js`: the race (red on main's page), and two controls. `render-dm-sendjump-4639` J8: the real page.
- The room's list uses the same function, so it gets the same fix; the room was not reproduced separately.
- Weakest premise: that this is what Josh saw. It matches the words and the intermittence; his screen was not measured.

## Review round 1 (12:22 CST 11-30): 0 BLOCKER, 2 MAJOR (both tests), 2 MINOR, 3 NIT; the code's logic held
- Fixed: the stale-height control could not fail; no test scrolled up in the very frame of a shrink; growth untested; J8 did not
  assert the list shrank. Each of three mutants of the handler is now caught by its own test.
- Found while fixing: kosmos#6629's comment in the room code describes this race, worked around there; this removes it.
- Residual, accepted: one scroll event can be misjudged by a stale height; the next corrects it, and at most a later resize moves
  that person down by less than the shrink.
