# importwait-11585: Import existing agent never stays on Loading

Card: kosmos#11585. Built on marketphone-11471 (PR #11547); rebase onto main once that merges.

## What was wrong
The phone asked the board's two-phase scan again for about 2 seconds, then stopped. The board itself waits up to 12 s for
Documents, Downloads and Desktop (engine/discover.js TCC_GIVE_UP_MS). In between, a screen with no files kept its
loading mark for as long as it stayed open. An ask that failed after a partial, empty answer did the same.

## What changes
- `Market.scanWait`: four quick asks as the desktop makes, then one every 2 s, for about 30 s. A board that is working
  answers whole well inside that.
- `Market.Scan.gaveUp`: when the asking ends without a whole answer, nothing found shows the failure and Try again; some
  files found stay, under the words already used for folders that could not be read.

## Decided
- No new words. Rejected: a "still looking" line. The loading mark says that, and the sentence at the end says the rest.
- Rejected: asking for as long as the screen is open. Each ask makes the board scan again, and it never waits past 12 s.
- Weakest point: one failed ask while nothing has been found ends the asking at once, with Try again. It did not ask
  again before either.
- Not tested on a phone or a simulator: no board in the UI tests holds its scan open.

## Tests
ios/LogicTests/market: the waits (they outlast 12 s twice over, and they end), and each ending. Four deliberate breaks
each turn them red: asking for ever, stopping early, keeping the loading mark, saying nothing about the folders.
