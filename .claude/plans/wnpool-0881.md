# wnpool-0881: record the 0.8.80 prod promote in the What's New pool

## Why
Prod serves 0.8.80 since 10:14 CST 12-29. The next cut's step 1b-ii stops while prod is newer than
the pool records, so the pool must record 0.8.80 before 0.8.81 is cut.

## What
`node tools/whats-new-pool.js build 0.8.81`, the documented step after a Mac prod promote
(docs/releasing.md, #5713). 0.8.80 showed no What's New, so it is recorded with nothing marked and
no note stamped. The tool changed one line of release/whats-new-pool.json and no other file.

## Not done, decided
- web/whats-new.json is unchanged: the build refuses 0.8.81 until the pool has highlights for it,
  which is the What's New owner's work for the next cut, not this record.
- No hand edit.

## Weakest premise
That the one changed line is the prod record the cut reads. Check: the diff names lastProd 0.8.80.
