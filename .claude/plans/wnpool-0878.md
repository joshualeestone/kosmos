# wnpool-0878: record prod 0.8.77 (Mac, Linux, Windows) in the What's New pool

## Why
0.8.77 serves on prod for Mac, Linux and Windows. Mac and Linux came from the promote that ended 10:08:24 CST 12-26
(site commit ae38ed3), Windows from its own promote. The served pointers name Mac tarball e0bc372351e8, Linux
dfee47275a4c and Windows zip dac708d0378f, and each download re-hashes to its pointer. The pool on main still says
lastProd and lastProdWin 0.8.76. Recording it now keeps the pool exact, so the 0.8.78 cut finds no gap.

## Change
Only `release/whats-new-pool.json`, written by `node tools/whats-new-pool.js build 0.8.78`:
- lastProd and lastProdWin: 0.8.76 -> 0.8.77

0.8.77 shipped with no What's New (KOSMOS_CUT_NO_WHATS_NEW, Mona Lisa's ruling, reason recorded at the cut), so no
highlight changes state and 0 notes are stamped. The build exits 3 because 0.8.78 has no highlights yet; that is
expected. web/whats-new.json is not rebuilt here. Linux prod is recorded through lastProd (the pool keeps no Linux stamp).

## Checks
- `node tools/whats-new-pool.js prod-check`: the pool records prod 0.8.77 and Windows prod 0.8.77, matching what prod serves
- the pool's own tests and `yarn test:pre-pr`
