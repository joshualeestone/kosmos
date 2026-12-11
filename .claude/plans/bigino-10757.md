# bigino-10757: the fileline-9843 rename fixture compares exact file ids (kosmos#10757)

## Why
Windows shard 3 failed `engine/fileline-9843.test.js` "review 2: ... saved by rename" at its fixture check: a plain
`lstatSync(...).ino` is a Number (53 bits), NTFS ids are 64-bit, and the temp file and the file it replaced read as
the same id (58265320179413380 both sides). Same class as #7229, #9397 and #9440 item 2.

## Change (test only)
`before` and the after read both use `lstatSync(f, { bigint: true })`, so the fixture compares exact ids on every
platform. Nothing else in the test changes. The product reads no id here: engine/filewriters.js has no `.ino`, and owned()
decides "made" from birth time, so the id comparison is purely a fixture check and a test-only change is the fix.

Also fixed, the same class (review 1): engine/remote.test.js's "the key file was rewritten" guard compared a Number
ino before and after. Its danger is the reverse, a false GREEN: a regression that rewrote the key file by rename
could get a temp id rounding to the same Number on NTFS. Both reads now use bigint. The other plain-ino tests are not
exposed (posix-only, or one file compared with itself).

## Checks
- The file passes: 23 of 23 on macOS.
- Mutation: the save done in place instead of by rename makes the fixture check fail ("the save was by rename"), so
  the exact-id comparison still tells a rename from an in-place write.
- Not reproducible on this Mac (APFS ids fit in 53 bits); the Windows proof is the Windows CI shard.

## Weakest premise
That `bigint: true` gives NTFS's full 64-bit id on Windows runners. Node documents it, and #7229's projects.js
relies on it; not measured on a Windows box here.

## Merge
After the 0.8.57 cut (Splinter's after-the-cut list).

## Review round 1 (opus)
- WARNING remote.test.js:2262, same class, false green on Windows: FIXED (bigint both reads).
- NITs taken: the plan now says the product reads no id here. Left: the comment's wording.

## Review round 2 (sonnet): converged
- No new BLOCKER, WARNING or CONVENTION. NITs: three other plain-ino comparisons, none exposed (posix-only, a file
  against itself, or an equality that rounding can only help); the comment's wording (left).
- Noted, not built here (product code, outside this test-only card): engine/fileline.js:247's default same-file rule
  compares Number ino and dev. server.js:33232 passes projects.sameOpenedFile only when it has a stat, so the
  no-stat path uses the default. On Windows that weakens the "file swapped between lstat and open" check for two ids
  within the rounding step (8 at about 5.8e16). Written on the card for a follow-up slice.
