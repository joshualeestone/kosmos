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
- With it off, #9539's lost-reports sentence and #5949's `remembered` mark/hover do not show; with it on they show as
  before. `unreadable` keeps its sentence (it is the only reason for a Can't tell).
- Display only: nothing recorded changes (the engine's lostReports, stateRead, counts and the diagnostics file are
  untouched).
- The card lists every line put behind the switch and every near one left out, with a reason each (done:
  issuecomment-7399939527).

## Changes

- `server.js`: GET and POST `/api/settings` carry `showDiagnostics` (boolean, false unless stored true).
- `web/index.html`: the switch row and note in the Diagnostics section; `DIAG_SHOW` and `diagShown()`; a read at load
  that reveals the switch; a click that saves and draws what the board stored; the two gates (stateReason's #9539
  branch and stateReadOf's `remembered`). Both gates are typeof-guarded so page tests that lift one function read
  the switch as off.
- Tests: `server.diagshow-9853.test.js` (new); `server.lostreports-roster-9539.test.js` and `web.stateread-5949.test.js`
  gain an off arm and lift with the switch on for their existing arms. Each off arm fails with its gate removed
  (measured).
- `docs/browser-checks/render-diagshow-9853.js` (new, hermetic, file://).

## Weakest premise

That `remembered` is a diagnostic rather than part of the card's state. Named on the card as the first to move back.
