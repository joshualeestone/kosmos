# inoexact-9365: the 5165 W6 control compares exact ids on both sides

Card: kosmos#9365 (filed by Baron Draxum 23:2x CST 11-28 while merging #9364; Splinter handed it back 23:38).

## Measured
- Red once on PR #9364's windows shard 1 (run 46227262507, job 141235008777): "CONTROL: a different real file read
  as the same one", true !== false. The PR touched neither this test nor engine/projects.js.
- engine/projects.download.win32-5165.test.js W6 compares `found.st` (a path stat, which on Windows carries the exact
  BigInt id, `inoExact`) with a PLAIN `fs.fstatSync(fd)`, which does not. sameOpenedFile then skips the exact-id
  branch (#7229) and compares Number(ino), which two NTFS files can share (#7229 measured 19 pairs in 2000 files).
- Every product caller wraps the opened stat with projects.exactOpenedStat (filepreview.js x2, server.js 6922 and
  7070), so the product is not affected: only the test compared mixed stats.

## Change (test only)
- The two opened-file reads in W6 take `projects.exactOpenedStat(fs.fstatSync(fd), fd)`, as the product does.

## Decided, not missed
- engine/bigint-ino.win32-7229.test.js:75 compares number ids on purpose (it shows the bug), and :253 compares a file
  with itself (always the same): both left.
- No local red check: exact ids are taken only on win32 (EXACT_IDS), so a Mac cannot produce the collision. The
  exact-vs-number behaviour itself is pinned deterministically in bigint-ino.win32-7229. The witness is the Windows
  job, which runs this file on every PR.
- Weakest premise: that the red was this precision collision, not something else in the control. Reasoned from the
  code and #7229's measurement; not reproduced.
