---
pre_challenge: true
method: challenge-loop
branch: launchprobe-9486
diff_hash: 5d49ef5241ea1d03c5d0d086b485017ebd2761772e5dcb532f9524a0545c1f33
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

#### After CI (12-05): Windows shard 4 failed two #668 tests in server.socket-split.test.js. readLaunchProbes built print-disabled's arguments with process.getuid(), which is absent on Windows; the throw rejected the whole read, so launchctl list's answer was lost too (the synchronous probes keep them apart). Each question is now asked on its own. New test removes process.getuid; it fails on the old read (control) and passes now. #1704 suites and server.socket-split pass locally.
