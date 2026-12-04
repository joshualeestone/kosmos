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
- Called from `autoGatesBesidesOwner()` just before the backoff check, and at the top of `noteAutoUpdateAtBoot()` before
  it removes the record (the first look is async, so either may come first).
- `resetCache()` clears the once-flag (a new board life in tests).

## Tests

`engine/update-autoretry-9915.test.js`: the measured case across a simulated restart (red before the change); both
boot orders; a failure over an hour old installs; controls (no record, a record of the update that landed); a record
with no stamp backs off from now. All 19 `engine/update*.test.js` files run.

## Not in this change (said on the card)

The installer pauses the board (setup.sh, "pausing Kosmos for the update") before it downloads and verifies, so a
failure that replaced nothing still restarts the board. Downloading first would spare that restart; it is a setup.sh
ordering change with its own risks, so it is a separate card if wanted.
