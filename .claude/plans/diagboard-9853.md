# diagboard-9853: the board's "Show diagnostic messages" switch

Card: kosmos#9853. Ruling: Josh on #9833 (12-03 4:34 PM), diagnostic messages off by default, the person's choice kept
through updates. Splinter's brief (12-03 21:13): a switch in the board's Settings, off by default, kept across
updates, #9539's line and the others like it behind it, wording from Mona Lisa's #9833 design (the iPhone's
"Diagnostics" section, "Show diagnostic messages").

## Finished looks like

- Settings, Diagnostics carries "Show diagnostic messages", drawn Off on a board that never set it, and hidden with a
  sentence when the setting cannot be read (never a confident Off for an unread value, #4025's rule).
- The value lives in the board's own settings (`/api/settings`, `showDiagnostics`, the store's merge keeps other keys),
  so an update keeps it. Only true or false is accepted.
- With it off, #9539's lost-reports sentence does not show; with it on it shows as before. #5949's `remembered` mark and
  `unreadable` sentence always show (review round 2: `remembered` says a reading is old, so hiding it would draw an old
  reading as current; that is the card's state, not a diagnostic).
- Display only: nothing recorded changes (the engine's lostReports, stateRead, counts and the diagnostics file are
  untouched).
- The card lists every line put behind the switch and every near one left out, with a reason each (done:
  issuecomment-7399939527).

## Changes

- `server.js`: GET and POST `/api/settings` carry `showDiagnostics` (boolean, false unless stored true).
- `web/index.html`: the switch row and note in the Diagnostics section; `DIAG_SHOW` and `diagShown()`; a read at load
  that reveals the switch (and again on each Settings open), a click that saves and draws what the board stored, on
  #4025's App icon switch's pattern; the one gate, on stateReason's #9539 branch, typeof-guarded so page tests that
  lift stateReason alone read the switch as off. Cards pick up a change on the board's next 5-second poll.
- Tests: `server.diagshow-9853.test.js` (new); `server.lostreports-roster-9539.test.js` gains an off arm and lifts with
  the switch on for its existing arms. The off arm fails with the gate removed (measured).
- `docs/browser-checks/render-diagshow-9853.js` (new, hermetic, file://), listed in `docs/browser-checks/gated.txt`.

## Weakest premise

That #9539's line is the only card line that is purely Kosmos's bookkeeping. The card lists every near line left showing
with its reason, so a missed one can be added in a line.
