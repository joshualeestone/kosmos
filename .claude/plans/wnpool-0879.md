# wnpool-0879: record prod 0.8.78 (Mac, Linux, Windows) in the What's New pool

## Why
0.8.78 serves on prod for Mac, Linux and Windows. Mac and Linux came from the promote that ended 10:11:30 CST 12-27,
Windows from its own promote at 10:11. The served pointers name Mac tarball ea8675cd4d6a, Linux 4b73b0184beb and
Windows zip acbd172bad44, and each download re-hashes to its pointer. The pool on main still says lastProd and
lastProdWin 0.8.77. Recording it now keeps the pool exact, so the 0.8.79 cut finds no gap.

## Change
Only `release/whats-new-pool.json`, written by `node tools/whats-new-pool.js build 0.8.79`:
- lastProd and lastProdWin: 0.8.77 -> 0.8.78
- "Memory warnings come in time" (since 0.8.78): pending -> shown, shownIn 0.8.78, shipped mac and windows 0.8.78

0.8.78 shipped one highlight, the one above (web/whats-new.json on main names 0.8.78 with that single title). The
build exits 3 because 0.8.79 has no highlights yet; that is expected (Mona Lisa's provisional 0.8.79 ruling is no
What's New). web/whats-new.json is not rebuilt here. Linux prod is recorded through lastProd.

## Checks
- `node tools/whats-new-pool.js prod-check`: the pool records prod 0.8.78 and Windows prod 0.8.78, matching what prod serves
- the six whats-new-pool test files: 95/95
- `yarn test:pre-pr`
