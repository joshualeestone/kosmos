# wnpool-0847: record prod 0.8.46 (Mac, Linux and Windows) in the What's New pool

## Why
0.8.46 reached prod on 2026-12-04: Mac and Linux at 12:01 CST, Windows at about 12:17 (Splinter re-hashed all three
from full downloads). The pool still recorded 0.8.45 for both, so `node tools/whats-new-pool.js prod-check` exits 3
on main and the next cut (0.8.47, pinned for 18:00 today) refuses at step 1b-ii.

Finished when: `node tools/whats-new-pool.js prod-check` on main exits 0, for Mac (0.8.46) and Windows (0.8.46).

## What was run, on origin/main ea3d8012c2, with the tool, not by hand
```
$ node tools/whats-new-pool.js prod-check   (before)
prod serves 0.8.46 but the pool records 0.8.45 ... (exit 3)
$ node tools/whats-new-pool.js shown 0.8.46 --promoted --from-history --ref=56adba3d929fef4c2ef9c3467f61a757537d89f5
3 highlight(s) marked shown in prod 0.8.46 (read from git history at 56adba3d929f...); 3 note(s) stamped as shipped in 0.8.46
$ node tools/whats-new-pool.js build 0.8.47 --out=<scratch file, discarded>   (records Windows prod from the site)
the pool cannot make a What's New for 0.8.47: it has no highlights ... (The pool was already updated to record
Windows prod 0.8.46 ...)   (exit 3, expected: nothing is pending)
$ node tools/whats-new-pool.js prod-check   (after)
the pool records prod 0.8.46; prod serves 0.8.46; the pool records Windows prod 0.8.46; Windows prod serves 0.8.46   (exit 0)
```
56adba3d929f is the cut's frozen commit (the version bump), the commit both the Mac and the Windows build name in
their manifests.

## What changed in release/whats-new-pool.json
- lastProd 0.8.45 to 0.8.46; lastProdWin 0.8.45 to 0.8.46.
- The three 0.8.46 highlights ("Update from your other computers, no code", "Diagnostic messages are off unless you
  ask", "A tidier file viewer and a louder message sound"): pending to shown, shownIn 0.8.46, shipped mac 0.8.46 and
  windows 0.8.46. None of the three is tagged for one platform.
- Nothing else. No first-stamp step this time: both platforms already have a stamps floor (mac 0.8.42, windows
  0.8.44), and the floors are unchanged.
- web/whats-new.json is untouched: the build run wrote to a scratch file that is not committed. 0.8.47 is cut with
  no What's New window (Splinter, Fleet Builders m9710), so nothing is pending for it.

## Rejected
- Editing the two version fields by hand: the stamps would be missing and the tool checks nothing then.
- Waiting for the 0.8.47 cut to record it: the cut's step 1b-ii is read-only and refuses on exit 3.

## Weakest premise
That the three titles in web/whats-new.json at 56adba3d929f are what both platforms showed. Splinter read three lines
in the served Mac and Windows builds; I did not compare their words with the pool's titles one by one.

## What would change my mind
A served 0.8.46 build whose What's New holds a line that is still pending in the pool, or a pool entry marked shown
in 0.8.46 that no served build shows.
