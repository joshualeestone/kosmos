# wnpool-0857: record the 0.8.56 prod promote in the What's New pool

## Why
0.8.56 was promoted to prod at 20:27 CST 12-10. The documented next step after a Mac prod promote
(docs/releasing.md, #5713) is `node tools/whats-new-pool.js build <next>`, which reads prod, marks the
highlights prod users have now been shown, stamps them as shipped, and rebuilds the next list. It was not
run after 0.8.56, so `release/whats-new-pool.json` still says lastProd 0.8.55. The 0.8.57 cut (08:30 CST
12-11) stops at step 1b-ii while prod is newer than the pool records.

## What
- Run `node tools/whats-new-pool.js build 0.8.57` on current main.
- Commit exactly the two files it writes: `release/whats-new-pool.json`, `web/whats-new.json`.
- No hand edit. Model: commit 94c2d1a13a (the same step for 0.8.55).

## Checks
- whats-new tool tests (tools.whats-new-*.test.js), `node tools/whats-new-check.js 0.8.57`, `yarn test:pre-pr`.
- Expected result: lastProd and lastProdWin 0.8.56; the 0.8.56 highlight marked shown/shipped in 0.8.56;
  0.8.57 list = the pending highlights (one: "Now available on iPhone").

## Out of scope
New highlight text for 0.8.57 (Angel drafts it on her own branch on top of this one).
