# wnpool-0889: record the 0.8.88 prod promote in the What's New pool

Goal: after the 0.8.88 prod promote (Mac and Linux, PROMOTE-DONE 20:47:56 CST 01-01, pointer commit 2d8892c9) and Windows prod 0.8.88 (latest-win.json read 20:49 CST), record both in release/whats-new-pool.json. The 0.8.89 cut would not stop without it: since kosmos#9779 prod-check passes when prod is one no-What's-New version past the pool, and says "the next build records it" (checked on origin/main's pool, rc 0). It is recorded now so that, if the next release also showed no What's New, nobody has to record a version by hand (docs/releasing.md: "two in a row leave one to record by hand").

Steps (docs/releasing.md, #5713):
1. `node tools/whats-new-pool.js build 0.8.89` in a worktree off main. 0.8.88 was cut with KOSMOS_CUT_NO_WHATS_NEW=1 and showed no What's New window on any platform. The build wrote the record itself: it said "The pool was already updated to record prod 0.8.88 and Windows prod 0.8.88", changing exactly lastProd and lastProdWin from 0.8.87 to 0.8.88, and stopped on "no highlight for mac". No hand edit.
2. `prod-check` now prints "the pool records prod 0.8.88; prod serves 0.8.88; the pool records Windows prod 0.8.88; Windows prod serves 0.8.88". (It exits 0 on main's pool too, so the exit code alone shows nothing; the printed record does.) Review round 1 rebuilt the pool from main's copy with the same command and got a byte-identical file.
3. Commit release/whats-new-pool.json and this plan; pre-pr; blind review rounds until one has no BLOCKER, WARNING or CONVENTION; proof; PR; merge pool.

Not done: no What's New text is written; the 0.8.89 list has no Mac highlight yet, which is the next cut's question (a Mac highlight, or KOSMOS_CUT_NO_WHATS_NEW=1 with its _WHY).
