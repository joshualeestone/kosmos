# winremove-10943: the #10943 tests run on Windows (kosmos#10913)

## Finished means
The nightly "windows rest" run is green again: its only failures since 12-13 (three #10943 tests) pass on a Windows runner, with no test skipped and nothing in the product changed.

## Cause (measured from run 49096692072)
1. server.default-removed-10943.test.js starts a board child with `node -e`, staged through fake-tmux.sh, a `#!/bin/sh` script Windows cannot run. Every pane read fails, safeRoster() is null, enumerateAgentsOnAccount is incomplete, and the DELETE route refuses with 400 "we could not check which agents are on this account". The second test fails the same way: its control removal is refused, and moveRunning is undefined.
2. engine/accounts.default-removed-10943.test.js review 2.3 makes the record unwritable with chmod 0o500 on the data folder. Windows ignores a folder's write bit, so the record is written and sticks is true.

## Change (tests only)
1. Both child spawns pass test-support/faketmux-win childArgs() (the preload the board-start tests already use, kosmos#8378). It does nothing off Windows.
2. A non-empty folder at the record's path, so the atomic rename onto it fails on every platform. Removed in finally.

## Rejected
- Skipping on win32: loses the route coverage on the platform that broke.
- Changing the product's fail-closed agent check: it is correct; the test's stand-in was the gap.

## Weakest premise
On Windows, renaming onto a non-empty folder fails (EPERM). Measured only by the branch's Windows run, which is the proof.

## Verify
Locally, both files: 11 of 11 pass. Windows: windows-rest dispatched on the branch (run 49237543889); all three tests must pass with 0 failures.
