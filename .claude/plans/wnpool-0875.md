# wnpool-0875: record prod 0.8.74 (Mac, Linux, Windows) in the What's New pool

## Why
0.8.74 is served on prod for Mac, Linux and Windows (promote ended 22:25:02 CST 12-23, site commit 2d4e2b5; Mac
tarball 114c4fe5cddd, Linux bf73395c0d89, Windows zip c347b97040e7, all read from the served pointers). The pool on
main still says lastProd and lastProdWin 0.8.73. The 0.8.75 cut's step 1b-ii stops while prod is newer than the pool
records, so this has to land before that freeze.

## Change
Only `release/whats-new-pool.json`, written by `node tools/whats-new-pool.js build 0.8.75`:
- lastProd and lastProdWin: 0.8.73 -> 0.8.74

0.8.74 shipped with no What's New (KOSMOS_CUT_NO_WHATS_NEW, reason recorded at the cut), so no highlight changes
state: none was chosen for 0.8.74. The build says it cannot make a 0.8.75 What's New yet (no highlights). That is
expected: 0.8.75's highlights come with its own freeze PR. web/whats-new.json is not rebuilt here. Linux prod is
recorded through lastProd (the pool keeps no Linux stamp).

## Checks
- `node tools/whats-new-pool.js prod-check`: the pool records prod 0.8.74 and Windows prod 0.8.74, matching what prod serves
- the pool's own tests and `yarn test:pre-pr`
