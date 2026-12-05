---
pre_challenge: true
method: challenge-loop
branch: launchprobe-9486
diff_hash: e9c4bb88f74caf834a37fc7609455f28b07c5253edcb993e569285427f2bb2fc
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T13:11:04Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 16: GET /api/status asks launchd's two fleet probes off the board's thread on a Mac.
Two blind rounds; round 2 found no bug.

#### Iteration 1: 2 SHOULD + 1 NIT, fixed in 225832b324
- [SHOULD] past the 1 s wait the route fell back to the blocking probes: it now gets the probes' could-not-look answers.
- [SHOULD] a kosmos#9745 'after' request could join a read begun before it: 'fresh' starts its own read.
- [NIT] the read now runs on every Mac poll, also on polls that return early: kept (off the thread).

#### Iteration 2: no bug

#### Before review (author)
- A 2 s keep of the answers was tried and dropped: the #1704 suites caught it serving an agent's old state to the next
  poll. Nothing is kept past a read; the answers are read into names per request with that request's world.

#### Controls run by the author (each turned a test red)
- no shared read · unbounded wait (now fails by timeout, not a hang) · a failed print-disabled read as empty
- the route back on the sync probe · past the wait returns null · fresh joins an old read · the route drops 'after'
