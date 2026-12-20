# wnpool-0869: record the 0.8.68 prod promote in the What's New pool

## Why
0.8.68 was promoted to prod (Mac and Linux) at 03:35 CST 12-20. The documented next step after a Mac prod
promote (docs/releasing.md, #5713) is `node tools/whats-new-pool.js build <next>`. Splinter asked for it at
03:36, right after the promote, because the same step slipped after an earlier promote: the 0.8.69 cut's step
1b-ii stops while prod is newer than the pool records.

## What
- Run `node tools/whats-new-pool.js build 0.8.69` on current main. It read prod 0.8.68, marked its two
  highlights shown and stamped them shipped in 0.8.68. Windows prod is still 0.8.67 and the pool already
  records it.
- The pool has no 0.8.69 highlights yet, so the tool builds no window: `web/whats-new.json` is unchanged.
  Highlights for 0.8.69 are added later by whoever writes them.
- Commit exactly one file, `release/whats-new-pool.json` (the tool's output, no hand edit).

## Checks
- `yarn test:pre-pr`.

## Out of scope
Any code change, and any 0.8.69 highlight. The window that shows What's New is unchanged.
