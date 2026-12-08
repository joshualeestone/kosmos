# ownhome-10448: the Mac app tells another computer's page which computer the person sits at

Card: kosmos#10448 (the Mac side; Splinter 2026-12-07 23:20 CST). The Windows side is a named slice on the card.
Built on top of April's `thiscomputer-10445` (PR #10450), which adds the page's home rule this feeds.

## What was missing

The page names the person's own row from a value kept for the window (`kosmos-home-computer`), which only a switch
from this computer's own board filled in. A window in connect mode starts on Kosmos+ and never passes its own board,
so the far board could not say which row is the person's own.

## What changes

1. `homeComputerScript` (pure): when another computer's page commits and this computer has a Kosmos+ address of its
   own, the app writes that address into the window's storage. Only on another computer's page, and only an address
   of a Kosmos+ computer's shape, so the text cannot end its quotes.
2. The commit handler runs it, from the live address and the live mode.
3. Connect mode adds a mark (`kosmos-home-stays`). In run and both, a click on the home row comes home through the
   app (#6585). In connect mode nothing comes home, so an offline home must stay a plain row or it opens an error
   page. The page's new `computersHomeReturns` reads the mark at the two places that asked "does the Mac go home".
   Run and both take the mark away again, so a window that leaves connect mode gets its way home back.

## Tests

- Page: one test in April's file, run from the shipped functions (connect: named, not a link; control without the
  mark; another value; an online home; unreadable storage; Windows).
- App: `native-app.ownhome-10448.test.js` reads the wiring, and that the names the app writes are the names the page
  reads. Eleven rows in `--kosmos-app-mode-selftest`, which the bundle build runs.
- 19 mutants (13 of the Swift, 6 of the page), each red.

## Not done, and why

- Not compiled on the fleet Mac (Splinter's standing condition tonight). The mode self-test runs at the bundle
  build, not in a pull request's CI, so the Swift rows are first run at the next cut.
- Not seen in the app in connect mode. The card's "measured in the app" is still owed, at the next release.
- Timing: said at the commit and again at the finish. The page reads the value at every list, so between the two a
  list can show what a link carried, for one poll at most.

## Weakest premise

That a connect-mode Mac has a Kosmos+ address on disk at all. It does only if this install once ran a board with
Kosmos+ set up. A computer that only ever connected has none, is not in the list, and nothing is told.

## Review round 1 (Opus), fixed

- BLOCKER: the self-test's expected row total was not raised for the new rows, so the bundle build would have failed.
  Now 368 (357 plus 11), with both node pins moved, and a pin that the total names this card's rows.
- WARNING: the page keeps a link's kfrom AFTER a write made at the commit, so the app's word did not win as the
  comment claimed. Now said again at the finish (`tellHomeComputer`), and when the mode changes (the NIT below).
- NIT taken: a mode change with no new page left the old mark. The mode's didSet says it again.
- NIT taken: a Kosmos+ service name in the address file is never told.
- NIT taken, in words: the rule knows a Kosmos+ computer's page, not whose it is; the comment now says what that
  means (one host name, to a page the window already shows).

## Review round 2 (Sonnet, the whole diff over the parent branch): converged, no blocker or warning

NITs, not taken: two source pins are strict about comment placement; the address file is read on the main thread at
every commit and finish (a few bytes).
