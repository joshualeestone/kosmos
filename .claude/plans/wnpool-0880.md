# wnpool-0880: record prod 0.8.79 (Mac, Linux, Windows) in the What's New pool

## Why
0.8.79 serves on prod for Mac, Linux and Windows. Mac and Linux came from the promote that ended 10:37:37 CST 12-28,
Windows from Homer's promote right after it. The served pointers name Mac tarball 11392e06fc40, Linux 78d5c7cd18bf and
Windows zip 7f8a23597fe0, and the Mac and Linux downloads re-hash to their pointers. The pool on main still says
lastProd and lastProdWin 0.8.78. Recording it keeps the pool exact.

## Change
Only `release/whats-new-pool.json`, written by `node tools/whats-new-pool.js build 0.8.80`:
- lastProd and lastProdWin: 0.8.78 -> 0.8.79

0.8.79 shipped no What's New (Mona Lisa's ruling; the cut ran with KOSMOS_CUT_NO_WHATS_NEW and its reason), so no item
is marked shown or stamped. The build exits 3 because 0.8.80 has no highlights yet; that is expected. web/whats-new.json
is not rebuilt here. Linux prod is recorded through lastProd.

## What this does not do
The next cut does not need it: prod-check passes on the old pool too, because a one-version gap with no What's New is
allowed ("nothing to record before this cut; the next build records"). This makes the record now instead of leaving it
to the next build.

## Checks
- `node tools/whats-new-pool.js prod-check`: exits 0 and reads "the pool records prod 0.8.79 ... Windows prod 0.8.79"
- the six whats-new-pool test files: 95/95
- `yarn test:pre-pr`: 735 tests, 734 pass, 1 skipped, 0 fail
