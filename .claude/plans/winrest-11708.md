# winrest-11708: the nightly Windows run of the unselected test files is red on one file

Card: kosmos#11708 (Mona Lisa, claimed 2026-12-22 04:34 CST).

## What was red

The 2026-12-22 nightly windows-rest run (51030223185, main c708205cf7) had one red file,
`engine/irreversiblehold-11627.test.js`, with three failing tests:

1. `#11627 a bare push is held only when the checkout is on main or master`: the `cd /work/other` arm expected
   `'/work/other'` and got `'D:\work\other'`.
2. `#11627 the settings file carries the hold only while it is on`, and
3. `#11627 the switch: off when never set, ...`: `Cannot read properties of null (reading 'hooks')`.

`engine/logstamp.test.js` was red once and green on its retry; the card records it as such and this branch leaves it.

## Why, per test (the card asks: a Windows bug, a test to fix, or a Mac-only arm)

1. **A test to fix.** `heldBecause` resolves a `cd` folder with `path.resolve`, which on Windows puts an absolute POSIX
   folder on the current drive. Git for Windows reads `/work/other` and `D:\work\other` as the same folder when the
   drive is D:, so the folder asked about is right; only the test's literal is Mac-shaped. The expected value is now
   `path.resolve('/work/other')`, which on a Mac is exactly `'/work/other'`, so the Mac assertion is unchanged.
2. and 3. **A test to fix.** The tests ask for the darwin settings text but leave the hook script paths at their
   defaults, which are this machine's own paths. On the Windows runner those are `D:\...` paths, and the darwin
   command form refuses them (`reporthook.unsafeForCommand`), so `settingsText` returns null, as it is meant to for a
   path that cannot ride in a command. The darwin calls now pass Mac-style script paths (`MAC`), and the hold-script
   assertion reads `MAC.holdScript`. The win32 arm still uses the real `HOLD_SCRIPT`, which it may.

No product file changes.

## Finished when

The windows-rest workflow, run on this branch, has no red file, and the next nightly run on main is green, which
closes the card (tools/windows-rest-card.js).

## Weakest premise

That Git for Windows treats a drive-less absolute path as the current drive. That is Windows path behaviour, not
something measured here; if a Windows agent's checkout were on a different drive from the folder named, the folder
asked about could differ. That would be a separate card about the product, not this test.
