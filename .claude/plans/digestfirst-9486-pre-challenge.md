---
pre_challenge: true
method: challenge-loop
branch: digestfirst-9486
diff_hash: 9b06f9e4b234def1891d0ba89f6f47cc7a251273e8bbc3726eb625126389d3ad
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T12:41:42Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 12 (stacked on slice 8): the minute sweep takes the room digest's snapshot only when a post is
held. One blind round on this slice's own commits; no bug. NOTE: hashed against origin/main with slice 8 below it;
rebase onto main after slices 7 and 8 merge, and rehash.

#### Iteration 1: no bug; 2 NIT, kept as they are
- [NIT] anyHeld() runs twice a minute: kept, since one shared answer could be stale by the second flush (flushReleased
  takes posts before its first await).
- [NIT] the gate is pinned by source shape, not behaviour: the same as slice 8's pin; the premise has its own test.

#### Checked and found sound
- flushDigests with no held project calls nothing (no flushOnIdle, noteDigest, readReport, addressable): no tidying lost.
- safeKey round trip: every held file name matches anyHeld's pattern and reads back the same file.
- anyHeld counts posts in any project, so it can only answer true more often than needed.

#### Controls run by the author
- Removing the digest gate: the shape test fails.
- A due room added with nothing held: still tells nothing, because flushOnIdle also starts from held posts.
