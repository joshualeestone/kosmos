# wnpool-0888: record the 0.8.87 prod promote in the What's New pool

Goal: after the 0.8.87 prod promote (Mac and Linux, pointer commit 6068aaf6, pointer commit 14:36 CST, promote run ended 14:44 CST 01-01), record it in release/whats-new-pool.json, so the 0.8.88 cut's step 1b-ii does not stop on a prod newer than the pool.

Steps (docs/releasing.md, #5713):
1. `node tools/whats-new-pool.js build 0.8.88` in a worktree off main. It refused: prod is 0.8.87 but the pool records 0.8.85. 0.8.86 never reached Mac or Linux prod (the site's history goes from the 0.8.85 promote to the 0.8.87 staging commit), and 0.8.87 showed no What's New window, so, as the tool says: `shown 0.8.87 --promoted --none`, then `stamp 0.8.87 --platform=mac --ref=5c1c15cfc3` (0 notes to stamp), then `build 0.8.88` again. `shown` is what writes lastProd; the build then writes nothing.
2. Windows prod went to 0.8.87 at 14:46 CST (Homer), a minute after the first commit; review round 1 caught it. Windows 0.8.86 and 0.8.87 both carried the 0.8.83 web/whats-new.json with no `also` line, so no Windows-only line was shown. As the tool says: `lastProdWin` set to 0.8.87 by hand, then `stamp 0.8.87 --platform=windows --ref=5c1c15cfc3` (0 notes). `prod-check` then exits 0.
3. Commit release/whats-new-pool.json only; pre-pr; blind review rounds until one has no BLOCKER, WARNING or CONVENTION; proof; PR; merge pool.

Not done: no What's New text is written; the 0.8.88 list has no Mac highlight yet ("no highlight for mac"), which is the next cut's question: step 1b-ii still stops the 0.8.88 cut until a Mac highlight is built, or the cut runs with KOSMOS_CUT_NO_WHATS_NEW=1 and its _WHY.
