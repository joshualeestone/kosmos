# wnpool-0883: record the 0.8.82 prod promote in the What's New pool

## Why
Prod serves 0.8.82 since 23:00 CST 12-30. The next cut's step 1b-ii stops while prod is newer than
the pool records, so the pool must record 0.8.82 before 0.8.83 is cut.

## What
`node tools/whats-new-pool.js build 0.8.83`, the documented step after a Mac prod promote
(docs/releasing.md, #5713). 0.8.82 showed one Mac highlight ("Auto-save restarts agents for you"),
now marked shown in 0.8.82, and four items (the shown highlight and three notes-only items) are stamped as shipped on the Mac in 0.8.82. lastProd
moves 0.8.81 to 0.8.82. The tool changed release/whats-new-pool.json and no other file.

## The test this record reddened
tools.whats-new-pool-5711.test.js "the real pool builds a window the cut accepts" built the next version whenever any
highlight was pending, and asserted exit 0. After 0.8.82 the only pending highlight is Windows-only ("Auto-save says
how to start fresh"). The build writes one file for both platforms and refuses (exit 3, "no highlight for mac") when a
platform would have none, which is correct: the next cut then needs a highlight or a no-What's-New launch. The test
now uses the module's own countsByPlatform: 0 when every platform has a highlight, otherwise exit 3 AND that
refusal's message for the missing platform (a bare 3 is shared with other refusals; this one is in build's final
batch, after every early-return refusal, so its message also shows those passed). Challenge round 1 (sonnet): 0 BLOCKER, 3 WARNING (the
Mac-only check, the bare 3, the wrong highlight title in this plan), 2 NIT; all fixed.

## Not done, decided
- web/whats-new.json is unchanged: the build refuses 0.8.83 until the pool has a Mac highlight for
  it, which is the What's New owner's work for the next cut, not this record.
- Windows stays recorded at 0.8.79, as the tool reads it; the Windows 0.8.82 build is not served yet.
- No hand edit.

## Weakest premise
That the highlight marked shown is the one the 0.8.82 window showed. Check: it is the rank 1 Mac
item with since 0.8.82, which is what web/whats-new.json in the 0.8.82 tree carries.
