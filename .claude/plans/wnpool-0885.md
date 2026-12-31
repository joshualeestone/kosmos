# wnpool-0885: record the 0.8.84 prod promote in the What's New pool

Goal: after the 0.8.84 prod promote (12:08 CST 12-31), record it in release/whats-new-pool.json, so the 0.8.85 cut's step 1b-ii does not stop on a prod newer than the pool.

Steps (docs/releasing.md, #5713):
1. `node tools/whats-new-pool.js build 0.8.85` in a worktree off main.
2. The tool asks for one hand edit when Windows prod skipped versions: set lastProdWin to 0.8.84 after checking that no Windows version in between showed Windows-only lines (none was released: 0.8.80 to 0.8.83 win zips answer 404, 0.8.79 answers 200).
3. `node tools/whats-new-pool.js stamp 0.8.84 --platform=windows --ref=ec41e51dbb97c7663414c5aa4ba4617116d66610`.
4. Commit release/whats-new-pool.json only; pre-pr; one blind review round; proof; PR; merge pool.

Not done: no What's New text is written; the 0.8.85 list has no Mac highlight yet, which is the next cut's question.
