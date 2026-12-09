# winrestore-9689: the backup restore test's failed-write arm runs on Windows

Part of kosmos#9689 (the nightly windows-rest run on main, 12-09 run 48278539799, shard 4).

## Finished looks like
engine/backupboard-10517.test.js passes on Windows with the arm "a finish that stopped before the rooms' list landed"
still proving what it says: the rooms' list write fails, the finish stops there and says so, and a second finish from
the same text points the rooms home.

## Cause
The arm made the new Kosmos's data folder read-only (chmod 0o500) so the list could not be written. Windows ignores a
folder's mode bits, so the write landed, `because` was undefined, and the match failed (both tries, 8 s).

## Decision
The store refuses the one write instead: the test swaps `store.saveFlushed` (restoreworld calls it through the module
object, `store.saveFlushed(to, got.text)`) for one that throws EACCES on projects.json, and puts it back in a finally.
It counts the refusals and requires exactly one, so a change that stops writing the list there cannot pass vacuously.
Rejected: skipOnWin32 (finishBoard runs on Windows, so the arm is owed there); a directory in the list's place
(finishBoard sees something there and skips the write, a different branch).

**Weakest premise:** a refused rename/write through the store stands in for every way the disk can refuse; the
read-only-folder case on a Mac is no longer exercised by this arm. finishBoard's catch does not look at the error, so
the cause of the failure does not change its path.

## Checks
- node --test engine/backupboard-10517.test.js: 33 of 33 pass (Mac).
- Control: restoreworld changed to carry on after a failed list write: this arm, and only it, goes red (32 pass, 1 fail).
- The PR's own windows job does not select this file (it runs in windows-rest); the next nightly run shows it.
