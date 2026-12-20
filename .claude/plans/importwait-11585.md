# importwait-11585: Import existing agent never stays on Loading

Card: kosmos#11585. Built on marketphone-11471 (PR #11547); rebase onto main once that merges.

## What was wrong
The phone asked the board's two-phase scan again for about 2 seconds, then stopped. The board itself waits up to 12 s for
Documents, Downloads and Desktop (engine/discover.js TCC_GIVE_UP_MS). In between, a screen with no files kept its
loading mark for as long as it stayed open. An ask that failed after a partial, empty answer did the same.

## What changes
- `Market.scanWait`: four quick asks as the desktop makes, then one every 2 s: 30 s of waits, and the asks' own time on
  top. A board that is working answers whole before that ends.
- `Market.Scan.gaveUp`: when the asking ends without a whole answer, Try again is shown. A board that answered in part
  keeps its files on screen, under the words already used for folders that could not be read. One that never answered
  shows the failure, as before.
- Once the board has answered, two dropped asks in a row are forgiven (review round 1).
- One search at a time: Try again restarts the screen's own task, so leaving the screen ends it (review round 1).

## Decided
- No new words. Rejected: a "still looking" line. The loading mark says that, under the files found so far too (review
  round 3: it showed only while there were none), and the sentence at the end says the rest.
- No Try again when the board itself gave up on the folders (a whole answer with tccUnavailable). The board keeps that
  answer for 30 s (server.js SCAN_CACHE_MS), so the button would repeat the same sentence. Opening the screen again asks
  again. The desktop has no button there either.
- Rejected: asking for as long as the screen is open. Each ask makes the board scan again.
- The search loop is `Market.search`, beside its logic and driven by the tests with made-up answers (reviews 3 and 4 named
  it untested). Weakest point now: the screen's own wiring (`.task(id: tries)`, what it draws) has no test.
- Not tested on a phone or a simulator: no board in the UI tests holds its scan open.

## Tests
ios/LogicTests/market: the waits (they outlast the board's 12 s twice over, and they end), each ending, the dropped asks,
and the search loop itself, with leaving the screen during an ask and during a wait. Deliberate breaks each turn them red.
