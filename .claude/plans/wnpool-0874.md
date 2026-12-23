# wnpool-0874: record prod 0.8.73 (Mac, Linux, Windows) in the What's New pool

## Why
0.8.73 is served on prod for Mac, Linux and Windows (promote 13:48:38 CST 12-23, site commit 37c188b; Windows
kosmos-0.8.73-win-x64.zip and the kosmos-win-x64.zip alias both 641d117a77ee). The pool on main still says lastProd 0.8.72:
an offline build would offer the 0.8.73 lines again, and the 0.8.74 cut's step 1b-ii stops while prod is newer than
the pool records.

## Change
Only `release/whats-new-pool.json`, written by `node tools/whats-new-pool.js build 0.8.74`:
- lastProd and lastProdWin: 0.8.72 -> 0.8.73
- the three 0.8.73 highlights (Ask an agent how it is going, Presenting hides more, Unread counts come back after a
  chat): pending -> shown, shownIn 0.8.73, shipped mac 0.8.73; windows 0.8.73 on the two not tagged mac-only.

The build says it cannot make a 0.8.74 What's New yet (no highlights). That is expected: highlights for 0.8.74 come
with its freeze PR. web/whats-new.json is not rebuilt here. Linux prod is recorded through lastProd (the pool keeps no
Linux stamp).

## Checks
- `node tools/whats-new-pool.js prod-check`: the pool records prod 0.8.73 and Windows prod 0.8.73, matching what prod serves
- the pool's own tests (six files, 95 pass) and `yarn test:pre-pr`
