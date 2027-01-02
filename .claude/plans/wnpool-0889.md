# wnpool-0889: record the 0.8.88 prod promote in the What's New pool

Goal: after the 0.8.88 prod promote (Mac and Linux, PROMOTE-DONE 20:47:56 CST 01-01, pointer commit 2d8892c9) and Windows prod 0.8.88 (latest-win.json read 20:49 CST), record both in release/whats-new-pool.json, so the 0.8.89 cut's step 1b-ii does not stop on a prod newer than the pool.

Steps (docs/releasing.md, #5713):
1. `node tools/whats-new-pool.js build 0.8.89` in a worktree off main. 0.8.88 was cut with KOSMOS_CUT_NO_WHATS_NEW=1 and showed no What's New window on any platform. The build wrote the record itself: it said "The pool was already updated to record prod 0.8.88 and Windows prod 0.8.88", changing exactly lastProd and lastProdWin from 0.8.87 to 0.8.88, and stopped on "no highlight for mac". No hand edit.
2. `prod-check` exits 0: the pool records prod 0.8.88 and Windows prod 0.8.88, which is what both serve.
3. Commit release/whats-new-pool.json only; pre-pr; blind review rounds until one has no BLOCKER, WARNING or CONVENTION; proof; PR; merge pool.

Not done: no What's New text is written; the 0.8.89 list has no Mac highlight yet, which is the next cut's question (a Mac highlight, or KOSMOS_CUT_NO_WHATS_NEW=1 with its _WHY).
