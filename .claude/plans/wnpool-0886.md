# wnpool-0886: record the 0.8.85 prod promote in the What's New pool

Goal: after the 0.8.85 prod promote (pointers: Mac 19:24, Linux and Windows 19:25 CST 12-31), record it in release/whats-new-pool.json, so the 0.8.86 cut's step 1b-ii does not stop on a prod newer than the pool.

Steps (docs/releasing.md, #5713):
1. `node tools/whats-new-pool.js build 0.8.86` in a worktree off main. Windows prod is already 0.8.85, so the tool records lastProdWin itself (syncWithWinProd); no hand edit and no stamp step.
2. Commit release/whats-new-pool.json only; pre-pr; blind review rounds until one has no BLOCKER, WARNING or CONVENTION; proof; PR; merge pool.

Not done: no What's New text is written; the 0.8.86 list has no Mac highlight yet, which is the next cut's question.
