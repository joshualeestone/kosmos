# wnpool-0873: record prod 0.8.72 (Mac, Linux, Windows) in the What's New pool

## Why
0.8.72 is served on prod for Mac and Linux (16:00:52 CST 12-22, pointer commit 053096f) and Windows (16:04, edeb96b96f4e).
The pool still says lastProd 0.8.71, so the next build would offer the 0.8.72 lines again.

## Change
Only `release/whats-new-pool.json`, written by `node tools/whats-new-pool.js build 0.8.73`:
- lastProd and lastProdWin: 0.8.71 -> 0.8.72
- the three 0.8.72 highlights (Talk mode, Presenting, Agents can ask before they publish or pay): pending -> shown,
  shownIn 0.8.72, shipped mac 0.8.72; windows 0.8.72 on the two that are not Mac-only (Talk mode is tagged mac).

The build says it cannot make a 0.8.73 What's New yet (no highlights). That is expected: highlights for 0.8.73 come
with its freeze PR. web/whats-new.json is not rebuilt here.

## Checks
- `node tools/whats-new-pool.js prod-check`
- the pool's own tests and `yarn test:pre-pr`
