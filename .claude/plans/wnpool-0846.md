# wnpool-0846: record prod 0.8.45 (Mac, Linux and Windows) in the What's New pool

## Why
0.8.45 reached prod on 2026-12-04: Mac and Linux at 05:17 CST, Windows at about 05:30 (Splinter re-hashed both). The
pool still recorded 0.8.44 for both, so `node tools/whats-new-pool.js prod-check` exits 3 on main and the next cut
(0.8.46) refuses at step 1b-ii.

Finished when: `node tools/whats-new-pool.js prod-check` on main exits 0, for Mac (0.8.45) and Windows (0.8.45).

## What was run, on origin/main 8ae08b2a18, with the tool, not by hand
```
$ node tools/whats-new-pool.js prod-check   (before)
prod serves 0.8.45 but the pool records 0.8.44 ... (exit 3)
$ node tools/whats-new-pool.js shown 0.8.45 --promoted --from-history --ref=3c6149d3f18de6e31ff57706679624f9092be314
3 highlight(s) marked shown in prod 0.8.45 (read from git history at 3c6149d3f18d...); 3 note(s) stamped as shipped in 0.8.45
$ node tools/whats-new-pool.js prod-check
Windows prod serves 0.8.45 but the pool records Windows prod 0.8.44 ... (exit 3)
$ node tools/whats-new-pool.js build 0.8.46 --out=<scratch file, discarded>   (records Windows prod from the site)
the pool cannot make a What's New for 0.8.46: it has no highlights ... (The pool was already updated to record
Windows prod 0.8.45 ...) 0 Windows-only highlight(s) marked shown there ...; 2 note(s) stamped as shipped in 0.8.45
on Windows (and 299 older note(s) marked as shipped before the stamps began)   (exit 3, expected: nothing is pending)
$ node tools/whats-new-pool.js prod-check   (after)
the pool records prod 0.8.45; prod serves 0.8.45; the pool records Windows prod 0.8.45; Windows prod serves 0.8.45   (exit 0)
```
3c6149d3f18d is the cut's frozen commit (the version bump), the commit both the Mac and the Windows build name in
their manifests.

## What changed in release/whats-new-pool.json
- lastProd 0.8.44 to 0.8.45; lastProdWin 0.8.44 to 0.8.45.
- The three 0.8.45 highlights: pending to shown, shownIn 0.8.45, shipped mac 0.8.45. The two that are not Mac only
  are also stamped shipped windows 0.8.45; the third (notifications, Mac only) is not.
- This is Windows' first stamp (kosmos#9829), so the tool set stampsFloor.windows to 0.8.44 and marked the 299 older
  notes that Windows carried as windows "before-stamps". That is the tool's own first-stamp step, the same one the
  Mac had at 0.8.42; none of it was typed.
- web/whats-new.json is untouched: the build run wrote to a scratch file that is not committed, and there is no
  pending highlight for 0.8.46 yet.

## Rejected
- Editing the two version fields by hand: the tool refuses nothing then, and the stamps would be missing.
- `stamp 0.8.45 --platform=windows`: it refuses until Windows prod is recorded ("record it first"), and only build's
  sync records it.

## Weakest premise
The 299 "before-stamps" marks rest on the tool's reading of which notes Windows carried before 0.8.45; I read the
counts (255 both, 37 Windows only, 7 with a Mac stamp of 0.8.43) and not each note.

## What would change my mind
A note marked windows "before-stamps" that Windows never carried, or a Windows-only highlight in 0.8.45's window
that is still pending.
