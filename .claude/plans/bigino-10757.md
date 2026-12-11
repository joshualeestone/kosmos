# bigino-10757: the fileline-9843 rename fixture compares exact file ids (kosmos#10757)

## Why
Windows shard 3 failed `engine/fileline-9843.test.js` "review 2: ... saved by rename" at its fixture check: a plain
`lstatSync(...).ino` is a Number (53 bits), NTFS ids are 64-bit, and the temp file and the file it replaced read as
the same id (58265320179413380 both sides). Same class as #7229, #9397 and #9440 item 2.

## Change (test only)
`before` and the after read both use `lstatSync(f, { bigint: true })`, so the fixture compares exact ids on every
platform. Nothing else in the test changes. The product already compares exact ids on Windows (projects.js
exactPathStat, #7229), as the card reads; not re-measured here.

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
