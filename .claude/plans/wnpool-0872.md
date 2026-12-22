# wnpool-0872: record prod 0.8.71 (Mac and Windows) in the What's New pool

## Why
0.8.71 was promoted to prod at 11:10 CST 12-22 (Mac and Linux), and Windows prod serves 0.8.71 too
(Homer, the same hour). docs/releasing.md ("after a Mac prod promote") says to run
`node tools/whats-new-pool.js build <next>` and commit the pool. Without it the 0.8.72 cut's step 1b-ii
stops, because prod is newer than the pool records (the 0.8.71 cut stopped that way at 00:35 12-22 for Windows).

## Change
Only `release/whats-new-pool.json`, exactly as `node tools/whats-new-pool.js build 0.8.72` wrote it:
- `lastProd` 0.8.70 -> 0.8.71 and `lastProdWin` 0.8.70 -> 0.8.71;
- 0.8.71's one highlight ("Kosmos+ teams say why", since 0.8.71) from pending to shown, shownIn 0.8.71,
  shipped mac 0.8.71 and windows 0.8.71.
`web/whats-new.json` is not changed: the build refused to write a 0.8.72 What's New because the pool has no
0.8.72 highlights yet. That refusal is expected and is not this card's to fix; highlights arrive with 0.8.72's PRs.

## Checks
- `node tools/whats-new-pool.js prod-check` before: "prod serves 0.8.71 but the pool records 0.8.70" (red).
- After: "the pool records prod 0.8.71; prod serves 0.8.71; the pool records Windows prod 0.8.71; Windows prod serves 0.8.71".

## Weakest premise
That Windows prod really serves 0.8.71 now: the tool read it live at 11:13, but Homer's Windows promote was
started minutes earlier; if it were rolled back, lastProdWin would be ahead of what Windows serves.
