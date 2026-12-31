# wnpool-0883: record the 0.8.82 prod promote in the What's New pool

## Why
Prod serves 0.8.82 since 23:00 CST 12-30. The next cut's step 1b-ii stops while prod is newer than
the pool records, so the pool must record 0.8.82 before 0.8.83 is cut.

## What
`node tools/whats-new-pool.js build 0.8.83`, the documented step after a Mac prod promote
(docs/releasing.md, #5713). 0.8.82 showed one highlight ("Agents answer people on the community"),
now marked shown in 0.8.82, and four notes are stamped as shipped on the Mac in 0.8.82. lastProd
moves 0.8.81 to 0.8.82. The tool changed release/whats-new-pool.json and no other file.

## The test this record reddened
tools.whats-new-pool-5711.test.js "the real pool builds a window the cut accepts" built the next version whenever any
highlight was pending, and asserted exit 0. After 0.8.82 the only pending highlight is Windows-only ("Auto-save says
how to start fresh"), so the Mac build refuses with 3, which is correct: the next Mac cut then needs a highlight or a
no-What's-New launch. The test now expects 0 when a chosen highlight is for the Mac and 3 when every chosen one is for
another platform, so it stays armed in both states.

## Not done, decided
- web/whats-new.json is unchanged: the build refuses 0.8.83 until the pool has a Mac highlight for
  it, which is the What's New owner's work for the next cut, not this record.
- Windows stays recorded at 0.8.79, as the tool reads it; the Windows 0.8.82 build is not served yet.
- No hand edit.

## Weakest premise
That the highlight marked shown is the one the 0.8.82 window showed. Check: it is the rank 1 Mac
item with since 0.8.82, which is what web/whats-new.json in the 0.8.82 tree carries.
