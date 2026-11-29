# cursorino-9397: the usage cursor compares the exact file id on Windows (kosmos#9397)

## Finished looks like
On Windows the day cursor treats a transcript replaced by another file of the same size, seam and mtime as a new
file even when the two number ids collide, and engine/usage-cursor-5759's replacement arm cannot go red for that.

## Measured
- Probe run 46296520090 (windows-latest, never merged): the arm passed 25 of 25, but its file ids passed 2^53 within a
  few runs and the number id rounds (exact 47287796087701881 read as 47287796087701880). kosmos#7229 measured 19
  colliding pairs in 2000 files. So the one red was most likely a collision, and the product had the same gap.
- Probe runs 46296828678 and 46297327420 (the final code): with the fix, 3 of 3 green, the new arm making a real
  collision; with usage.js reverted, that arm fails ("the exact id").

## Change
- engine/usage.js: the cursor's same-file test uses projects.exactOpenedStatAsync's exact id and volume serial on
  Windows (number stat elsewhere). A failed exact read (-1n) falls back to the number id (review 1).
- engine/usage-cursor-5759.test.js: a Windows-only arm that MAKES a colliding pair and shows a replacement rebuilds.
- test-support/colliding-ino.js: the #7229 finder, moved there unchanged; engine/bigint-ino.win32-7229.test.js uses it.

## Rejected
- Skipping the arm on Windows: its claim was false there and the product had the gap.

## Weakest premise
That the single red was this collision; the mechanism is shown, the failure itself was not re-caught (0 of 25).
