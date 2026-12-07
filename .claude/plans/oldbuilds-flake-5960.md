# oldbuilds-flake-5960: the Windows arms of win32oldbuilds-5960.test.js wait for a hold to clear (kosmos#5960)

**Posture:** production

## Why

Angel counted `engine/win32oldbuilds-5960.test.js` red on 3 of 72 completed Windows runs on main since 12-05 02:54 UTC
(comment on kosmos#5960, run ids 47635368627, 47574832924, 47497288326):

- run 47635368627 (shard 1): "a node.exe running from inside an old build keeps it whole and is named; once it ends,
  the build goes" failed at `once nothing held it, the build was not removed` (actual `[]`): the test paused a fixed
  500 ms after the program ended, then swept once.
- runs 47574832924 and 47497288326 (shard 2): "a build whose folder was moved while its node.exe runs is still found
  held, and left whole" threw `EPERM: operation not permitted, rename` on the TEST'S OWN setup rename of a folder it had
  just written into (a fresh node.exe copy and two files).

Both are Windows, or a scanner, holding a just-closed or just-written file for a moment. Neither is a product failure:
the product already leaves a held build in place for a later sweep (engine/win32oldbuilds.js), and the real update's
move of ROOT into previous-* is not this setup rename.

## Change (test only)

1. `renameWhenFree(from, to)`: the setup rename retries on EPERM / EACCES / EBUSY every 200 ms, up to 15 s; any other
   error, or the deadline, throws as before.
2. `sweepUntilRemoved(work, opts, name)`: after the program ends, sweep every 250 ms until the build is gone from the
   update folder, both as `name` and as a `removing-<name>-<ms>` set-aside (a delete a brief hold interrupts is set aside
   and a later sweep removes it under that name), up to 15 s. The assertions: the build is gone, some sweep reported
   removing it (under either name), and no sweep removed anything else. A build that never becomes removable still fails
   the test; the message now carries the last sweep's whole result (held file, reason) for the next CI red.

Nothing outside the test file changes. The arms' own assertions (held while running, whole, named) are unchanged.

## Not done, on purpose

- No change to engine/win32oldbuilds.js: the product's behaviour on a held file is already "leave it, sweep later".
- No KNOWN_RED entry: the fix is the test, not a listing.

## Checks

- The test file 15 times in a row on the Windows box: 15 green (44 tests, 37 pass, 7 skipped off-Windows arms; both
  Windows arms run every time).
- Once with an 8.3 TEMP (runners use one): green.
- Policy tests: fixture-discipline, no-name-refs-3071, engine.reachable, windows-tests-1777, win32-separator-guard,
  windows-coupling-audit-1732: all green.
- Limit, stated: the flake did not reproduce on the box, so local green shows the change breaks nothing; CI over time is
  the real check.
