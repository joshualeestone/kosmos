# wnpool-0884: record the 0.8.83 prod promote in the What's New pool

## Why
Prod serves 0.8.83 since 05:15 CST 12-31 (promote exit 0, pointer commit bb5d9c2, served bytes
re-hashed from outside at 05:16). The next cut's step 1b-ii stops while prod is newer than the pool
records, so the pool must record 0.8.83 before 0.8.84 is cut.

## What
`node tools/whats-new-pool.js build 0.8.84`, the documented step after a Mac prod promote
(docs/releasing.md, #5713). 0.8.83 showed one Mac highlight ("See your Claude account connectors"),
now marked shown in 0.8.83 and stamped as shipped on the Mac in 0.8.83. lastProd moves 0.8.82 to
0.8.83. The tool changed release/whats-new-pool.json and no other file.

## Not done, decided
- web/whats-new.json is unchanged: the build refuses 0.8.84 with "no highlight for mac", because no
  Mac highlight is pending for it yet. That is the What's New owner's work for the next cut (a new
  highlight, or a no-What's-New launch with its _WHY), not this record.
- No test change: tools.whats-new-pool-5711.test.js already expects exit 3 and the missing-platform
  message when a platform has no highlight (fixed in wnpool-0883); it passes 20 of 20 on this file.
- Windows stays recorded at 0.8.79, as the tool reads it.
- No hand edit.

## Weakest premise
That the highlight marked shown is the one the 0.8.83 window showed. Check: it is the only rank 1
Mac highlight with since 0.8.83, and it is the title web/whats-new.json on main carries for 0.8.83.
