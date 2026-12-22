# wnpool-0871: record the 0.8.70 prod promote in the What's New pool

**Why.** Prod serves 0.8.70 since 16:49 CST 2026-12-21. docs/releasing.md (#5713) says the step after a Mac prod
promote is `node tools/whats-new-pool.js build <next version>` on a worktree off main, committed to main. Without it
the 0.8.71 cut's step 1b-ii stops, because prod would be newer than the pool records.

**What.** One command, its output committed unedited: `node tools/whats-new-pool.js build 0.8.71`. The pool has no
0.8.71 highlights yet, so the tool builds no window and leaves web/whats-new.json alone; it only records prod 0.8.70
in release/whats-new-pool.json (lastProd, the shown highlight, the shipped stamps).

**Not done.** No hand edit of either file. No 0.8.71 highlight is added here; owners add those through the pool.
