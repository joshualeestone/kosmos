# winlast6-8378: the last red test files the Windows job does not select (kosmos#8378)

**Done means:** every test file the Windows job does not select passes on GitHub's Windows runner, skips with its reason, or has its own card.

**Measured first** (run 46425838072, main 92a094b458, each file alone, the way tools/windows-tests.js runs one): of the 1,597 unselected files, 1,590 pass and 7 fail. None was killed. Six of the passing files skip every test (measured, not judged).

| file | cause | what this branch does |
|---|---|---|
| engine/trust-lock-3088 | a real bug: mkdir of a lock being deleted answers EPERM | nothing; it is #9427 (PigeonPete) |
| engine/autobalance-scoped-8862, engine/automove-default-8846 | realHome '/' is the checkout's drive on Windows, the temp folder is on another | the temp folder's own root, as usagepoll-7152 already does |
| engine/backupstate-7746 | Windows moves a change time in steps of about 2 ms, and the test rewrote within one (run 46427483985: 100 of 120 rewrites straight after kept it, 0 of 120 after a 1 ms pause) | waits 50 ms, and asserts the ctime differs as a premise |
| engine/remote-servicekeys-6587 | a copied environment keeps Windows' spelling, Path | looks PATH up in any case there |
| ios.ui-sample-follow-9346 | /bin/bash, and xcodebuild is only on a Mac | skips five tests by skipOnWin32; the source test still runs |
| tools.browser-checks-home-3675 | planted HOME only; Windows reads USERPROFILE | plants both |

The four files with no Windows signal in their text get an ALSO / ALSO_ROOT line, pinned in windows-tests-1777.

**Rejected:** retrying or lengthening nothing in product code for backupstate. A rewrite in place, with the same size, the mtime set back, inside one 2 ms step of our own write is not a case a person or another program meets; the cost of closing it is a re-read of every state file on every write.

**Weakest premise:** each unselected file ran once there, so a flaky one could have passed. Nothing re-runs the other 1,590 on Windows after this.
