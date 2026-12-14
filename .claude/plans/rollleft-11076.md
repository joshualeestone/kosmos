# rollleft-11076: a second Windows rollback after update, rollback, update

Card: kosmos#11076 (Homer's box, 0.8.60, 12-14).

## Finished looks like
- After update, rollback, update, a second rollback press runs: the leftover previous-<current> (a copy of the build
  in use) is cleared before the helper starts, so the helper's "previous-<v> is already there" refusal cannot happen.
- A previous-<current> that is not proved to be such a copy, or that a program holds, refuses the press with the
  reason and touches nothing.
- POST /api/update/rollback never answers ok:true for a rollback the preparation or the helper refused: it answers
  409 with the reason, and the single-flight is freed for a retry.

## Changes
- engine/win32oldbuilds.js: oldBuildOf(..., { sameVersion }) proves a copy of exactly the installed version.
- engine/win32update.js: clearLeftoverCopyOfCurrent in rollbackToPrevious, under the lock, before the kept rename.
- engine/update.js: beginRollback resolves with the first word (helperFirstWord polls the journal up to 8 s); the
  witness uses the helper's own reason; windowsJournalRead returns outcome, because, rollback.
- server.js: the rollback route awaits that word; a refusal is a 409 "Kosmos did not roll back: <reason>".

## Tests
- engine/win32update.test.js (6), engine/update.win32-rollback-11076.test.js (7), engine/win32oldbuilds-5960.test.js (1),
  web.whatsnew-rollback-9980.test.js (route order, updated), engine.reachable.test.js (two seams listed).

## Not here
- The live sequence on Windows: Homer, after merge. Then #9979.
- The forward path's blind rmSync of previous-<from> is left as it is (not this card).
