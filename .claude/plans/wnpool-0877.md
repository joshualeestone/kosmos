# wnpool-0877: record prod 0.8.76 (Mac, Linux, Windows) in the What's New pool

## Why
0.8.76 serves on prod for Mac, Linux and Windows. Mac and Linux came from the promote that ended 11:31:06 CST 12-25
(site commit b93fcd2), Windows from its own promote. The served pointers name Mac tarball ba380cdafa4a, Linux
60e3f4b3379b and Windows zip dbeec234366a, and each download re-hashes to its pointer. The pool on main still says
lastProd and lastProdWin 0.8.75. Recording it now keeps the pool exact, so the 0.8.77 cut finds no gap.

## Change
Only `release/whats-new-pool.json`, written by `node tools/whats-new-pool.js build 0.8.77`:
- lastProd and lastProdWin: 0.8.75 -> 0.8.76

0.8.76 shipped with no What's New (KOSMOS_CUT_NO_WHATS_NEW, Mona Lisa's ruling, reason recorded at the cut), so no
highlight changes state and 0 notes are stamped. The build exits 3 because 0.8.77 has no highlights yet; that is
expected. web/whats-new.json is not rebuilt here. Linux prod is recorded through lastProd (the pool keeps no Linux stamp).

## Checks
- `node tools/whats-new-pool.js prod-check`: the pool records prod 0.8.76 and Windows prod 0.8.76, matching what prod serves
- the pool's own tests and `yarn test:pre-pr`
