# autoretry-9915: keep the hour's wait after a failed automatic update across the restart it causes

Card: kosmos#9915 (Angel; Splinter m9743 and his 12:41 message: start now, not rushed into the 18:00 pin).

## Finished looks like

A Mac board that comes back on its old version after a failed AUTOMATIC install does not start another one for
`AUTO_RETRY_AFTER` (an hour) from that attempt's start, whichever of the boot line and the first look reads the record
first. A record of an update that landed, no record, or a failure older than an hour installs as before.

## Measured case

Sandboxed served 0.8.45 board offered 0.8.46 whose versioned .sha256 was missing (kosmos#9881 run 1, 12-04 12:27):
9 installer runs in about 2 minutes, each stopping and restarting the board.

## Cause

`autoFailedAt` (engine/update.js) is in memory only. On a Mac a failed install ends the board's life (setup.sh's EXIT
trap puts the old board back), so the new process starts at 0 and installs on its first look.

## Change

- `seedAutoFailure()` in engine/update.js: once per board life, read `logs/install.auto` (kosmos#8421's record). A
  record naming a version that is neither the one running nor older than it is an automatic update that did not land:
  `autoFailedAt` = its `startedAt` (or now, with no usable or a future stamp).
- The boot line removes that record, so the same function also saves the backoff in its own file,
  `logs/install.auto.failed` (`{to, at}`, written with `store.saveFlushed`). A later board life in the same hour with
  no record (or a record over an hour old, or one that landed) reads it; a stamp over an hour old, naming a version
  that landed, unreadable, or later than now, is removed instead. A hold it applies is written to the board log once
  per board life, except while a live installer still runs (the boot line then says it is still installing) or
  automatic updates are off. It names the attempt, not a version, since the hold covers any version.
- The read waits until the install folder resolves, so a call before that does not use up the board life's one read.
- Called from `autoGatesBesidesOwner()` just before the backoff check, and at the top of `noteAutoUpdateAtBoot()` before
  it removes the record (the first look is async, so either may come first).
- `resetCache()` clears the once-flag (a new board life in tests).

## Tests

`engine/update-autoretry-9915.test.js` (14 tests): the measured case across a simulated restart (red before the
change); both boot orders; a third board life inside the hour after the record is gone (red with the stamp write
disabled); the stamp at 59 and 61 minutes and naming the running version; a record stamped in the future; a live
installer still running; controls (no record, a record of the update that landed); a record with no stamp; an expired record with a stale stamp; a first call before the folder resolves; a kept stamp from the future (the clock went back) is removed; after an install lands the new board removes the stamp; no hold line with automatic updates off. All 19
`engine/update*.test.js` files run, and `yarn test:pre-pr`.

## Known limits (deliberate)

- The hold is not keyed to a version: a failed 0.8.46 followed within the hour by a 0.8.47 offer still waits, as the
  in-memory `autoFailedAt` always did.
- Only failures that reached `noteAutoStart` (the installer launched) are carried. A refusal before launch does not stop
  the board, so its in-memory hour holds in that same board life; it is lost only if something else restarts the board.
- Versions that do not parse (a dev build, a record written with no offer) read as landed, as `sameVersion` reads
  them: no hold, the behaviour before this change.
- Mac only. On Windows `noteAutoStart` writes no record (#8421 left the Windows half to its card), so a swap that
  fails after the helper stopped the board, and is rolled back, still starts the next board with no hold. A download
  failure there happens with the board still running, so its in-memory hour holds. Read on the card (comment
  7421690603); proving and fixing it needs a Windows box.

## Not in this change (said on the card)

The installer pauses the board (setup.sh, "pausing Kosmos for the update") before it downloads and verifies, so a
failure that replaced nothing still restarts the board. Downloading first would spare that restart; it is a setup.sh
ordering change with its own risks, so it is a separate card if wanted.
