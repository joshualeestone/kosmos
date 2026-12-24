# wnpool-0876: record prod 0.8.75 (Mac, Linux, Windows) in the What's New pool

## Why
0.8.75 serves on prod for Mac, Linux and Windows. Mac and Linux came from the promote that ended 09:59:30 CST 12-24
(site commit 0a18dc0), Windows from its own promote. The served pointers name Mac tarball cf10f146bc0b, Linux
21223fe15ec0 and Windows zip 179c85c47bd0, and each download re-hashes to its pointer. The pool on main still says
lastProd and lastProdWin 0.8.74. Recording it now keeps the pool exact, so the 0.8.76 cut finds no gap.

## Change
Only `release/whats-new-pool.json`, written by `node tools/whats-new-pool.js build 0.8.76`:
- lastProd and lastProdWin: 0.8.74 -> 0.8.75

0.8.75 shipped with no What's New (KOSMOS_CUT_NO_WHATS_NEW, Mona Lisa's ruling, reason recorded at the cut), so no
highlight changes state and 0 notes are stamped. The build exits 3 because 0.8.76 has no highlights yet; that is
expected, as 0.8.76's highlights come with its own freeze. web/whats-new.json is not rebuilt here. Linux prod is
recorded through lastProd (the pool keeps no Linux stamp).

## Checks
- `node tools/whats-new-pool.js prod-check`: the pool records prod 0.8.75 and Windows prod 0.8.75, matching what prod serves
- the pool's own tests and `yarn test:pre-pr`
