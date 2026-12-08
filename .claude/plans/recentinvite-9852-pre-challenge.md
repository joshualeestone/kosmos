---
pre_challenge: true
method: challenge-loop
branch: recentinvite-9852
diff_hash: 0cd559198dace898f074666f06990b355b6787a2b5e921ff162cbfa3c58431a5
validation: local only (the twelve test files naming these routes, 219/219 on this Mac after the rebase onto main 7efd4d9148; mutation red: invite put back on the time bound, three tests red)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-08T15:41:25Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary
Five blind rounds, alternating Opus and Sonnet. Rounds 1 and 3 found MAJORs (both fixed, the first by an explicit
ruling from Splinter at 09:34); rounds 2, 4 and 5 found nothing above MINOR, and every MINOR in round 5 was fixed.
Each round's findings and decisions are in `.claude/plans/recentinvite-9852.md`. The last commit only rewraps one paragraph (a
word diff shows no word changed), so no round read it.

#### Iteration 1 (Opus)
MAJOR: the four routes contradict Splinter's 12-03 rule (what lets another party in asks a ten-minute code). Not put
back behind a fresh code (that is the wall Josh hit); the override is written where the 12-03 rule lives, and Splinter
confirmed it at 09:34. MAJOR: "one project, undone by removing" understated join and webhooks (outside posts reach
this computer's agents); said plainly now. MINOR fixed: a test for the now-empty pattern list.

#### Iteration 2 (Sonnet)
Ready. MINORs fixed: a stale "undone by removing"; own-code is not a named party.

#### Iteration 3 (Opus)
MAJOR: "the own code lets nobody in by itself" is false for an unsealed room. Kept off the bound, with the reason
written (same account only, whose holder can sign in fresh); the comment says what an unsealed room hands over. The
missing remove for an unsealed own computer predates this branch and is filed as kosmos#10498.

#### Iteration 4 (Sonnet)
Ready after wording: posts held by Kosmos until an Allow; why the bound protected nothing.

#### Iteration 5 (Opus)
Ready after one MINOR, fixed: the parenthetical named the wrong guard.

**Not measured:** no real window from another computer and no real gate; the same-account limit of the own code is
read from the board's code and comments, not from kosmos-relay today.
