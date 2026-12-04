# updsettle-9881: a working update must not be called a failure

Card: kosmos#9881 (Ice Cream Kitty, found 2026-12-04 05:20 CST updating the Kosmos Cloud test box from 0.8.44 to
0.8.45 from its own Settings).

## Why
The overlay said "The update did not take. The installer could not be started. Kosmos is still on 0.8.45." after an
update that worked. `updateVerdict` (web/index.html) returns `failed` for any ended attempt of this press whose code
is not 0, before it looks at the version. An attempt ended with NO code (`code: null`: the installer child was
killed by a signal, or its spawn error fired) reads as "could not be started", even when the board came back on
another version, which shows the install ran.

## Change
- `updateVerdict`: an attempt of this press ended with NO exit code no longer outranks a board back on another
  version; that pair reads `done`.
- Why that pair is a working update (review 3, from the code): the only producer of a no-code record that can meet a
  changed version is the install-started marker (engine/update.js `readStartedRecord`). setup.sh starts the new board
  about 950 lines before it ends, and the shell removes the marker only after run-setup returns, so the NEW board's
  first status reads the marker as "interrupted" while the install is still finishing. The board then keeps that
  record for its life (`seedFromDisk` runs once).
- Kept: a REAL non-zero exit still outranks a changed version, as #553 pins.
- Test (web.update-verdict.test.js, mutation-checked): no code with a changed version is done, with and without a
  seen reboot; controls: same version still failed, a board not reached keeps the record, another press's record
  decides nothing.

## Rejected in review
- Round 1 (WARNING): plain done could hide an installer really stopped after starting the board. Rounds 1 and 2 added
  a `cut-off` verdict and sentence ("the update stopped before it finished"). Round 3 (BLOCKER) showed that sentence
  is false on the ordinary path above: every Mac or Linux update whose new board answers before setup.sh ends would
  read it. Removed. A real interruption cannot be told apart from a finishing install by this record; telling them
  apart needs the engine to stop caching the marker record, which is #9884.

## Not changed
- The engine's cached marker record (#9884): it misreports a finishing install as interrupted for the board's life.
  Only this overlay reads it today (review 1), so the overlay fix is enough for what a person sees.
- Windows' own sentences and the rollback arm (Windows writes no marker; its status record carries code 1).

## Weakest premise
That no other path pairs a no-code end with a changed version. Reviews 1 to 3 each traced every producer in
engine/update.js and found only the marker; a new producer added later would read as done.
