# rollleft-11076: a second Windows rollback after update, rollback, update

Card: kosmos#11076 (Homer's box, 0.8.60, 12-14).

## Finished looks like
- After update, rollback, update, a second rollback press runs: the leftover previous-<current> (a copy of the build
  in use) is cleared before the helper starts, so the helper's "previous-<v> is already there" refusal cannot happen.
- A previous-<current> that is not proved to be such a copy, or that a program holds, refuses the press with the
  reason and a next step (move or delete that folder; or restart this computer) and touches nothing. Nothing sweeps
  such a folder on its own: it is not older than the build in use.
- POST /api/update/rollback answers 409 with the reason, and frees the single-flight for a retry, for a rollback the
  preparation refused, or that the helper refused in its journal (not-started, this press's token) within the 8 s
  wait. Still answered ok, and ended later by the witness (not this card): a helper that refuses after the wait (a
  slow start), or that ends without writing the journal (lock not taken, unreadable under it).
- The ok answer now comes only once the helper is past staged, as it stops this board, so it is often lost; the page
  already reads an unanswered press as "wait for the board" (#7207). A second press during the wait is answered
  already (rolling back) even if the first is then refused.

## Changes
- engine/win32oldbuilds.js: oldBuildOf(..., { sameVersion }) proves a copy of exactly the installed version.
- engine/win32update.js: clearLeftoverCopyOfCurrent in rollbackToPrevious, under the lock, before the kept rename. It
  sets the leftover aside (removing-previous-<v>-<stamp>); the next start's sweep removes it.
- engine/update.js: beginRollback resolves with the first word (helperFirstWord polls the journal up to 8 s, reading
  only the journal whose token rollbackToPrevious returned); the witness uses the helper's own reason, for the same
  token; windowsJournalRead returns outcome, because, rollback, token.
- engine/update.js, the forward Windows update too: its witness now gives a helper's own refusal ("the update did not
  start: <reason>") in place of "the update helper stopped before it could stop the board". It names no token, so it
  reads the journal begin() has just written, as before.
- server.js: the rollback route awaits that word; a refusal is a 409 "Kosmos did not roll back: <reason>".

## Tests
- engine/win32update.test.js (6), engine/update.win32-rollback-11076.test.js, engine/win32oldbuilds-5960.test.js (1),
  server.test.js (the route's 409 and its control), web.whatsnew-rollback-9980.test.js (route order, updated),
  engine.reachable.test.js (two seams listed).

## Not here
- The live sequence on Windows: Homer, after merge. Then #9979.
- The forward path's blind rmSync of previous-<from> is left as it is (not this card).
