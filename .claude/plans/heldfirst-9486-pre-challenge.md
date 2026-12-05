---
pre_challenge: true
method: challenge-loop
branch: heldfirst-9486
diff_hash: 4e5cc3aa2de60b7a762dc7b4c4ec74484cb43e95efd13b7177ff5fa8eb2b286f
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T11:15:28Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 8: the minute sweep reads the board for roomhold.flushReleased only when a post is held.
Stacked on lazynudge-9486 (slice 7); diff_hash is against origin/main and includes slice 7 until it merges.
Two blind rounds; round 2 found nothing.

#### Iteration 1: 1 SHOULD, 2 NIT, fixed in f87916cbed
- [SHOULD] anyHeld sat between flushReleased's doc comment and flushReleased, so the doc read as anyHeld's: moved above it.
- [NIT] the stale .cap / .paused / input-note tidying now waits while nothing is held: said in the comment.
- [NIT] the check ran outside the try, so a throw would skip the timer's later blocks: moved inside, pinned.

#### Iteration 2: no findings
- throw null lands in an empty catch with no binding; flushDigests, limitqueue and sayHeldInput each have their own try.
- inputProjects, capProjects and pausedProjects all filter through heldIn; the #5805 path skips a member with no heldProjects.
- .told.json and .digest.json cannot match the held-file pattern (safeKey strips dots).
- Both new tests fail without the change; the unlistable-dir test removes its stand-in file in a finally.

#### Controls run by the author
- Counting every .json file as held: the told-records test fails.
- Treating an unlistable directory as empty: the unlistable test fails.
- Moving the check outside the try: the server pin fails.
