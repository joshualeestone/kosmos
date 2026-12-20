---
pre_challenge: true
method: challenge-loop
branch: boardup-11590
diff_hash: e77c4cca29dbdb1c9a9ace8959e4304d40f3ad9a8337eac02d2fdd93b827dfd8
validation: passed
subdir_audit: passed
timestamp: 2026-12-20T11:40:37Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 blind reviews, each of the whole branch. All three approved; the last asked for no code change.
**Validation:** the full validation passed on d331027e00, the head the third review read. After review 2's fix the 26 checks
were run again: 26 of 26 at normal speed, 26 of 26 with every board made 3 s slower to start. Before it: 52 of 52 at normal
speed, 26 of 26 slowed, and the old 26 all failed slowed with ERR_CONNECTION_REFUSED.

#### Iteration 1 (1575197e72, sonnet)
- [MINOR] the plan and a comment said a stranger on the port is always caught; one that answers while the board is still
  starting is not --> FIXED (both say so; the old sleep had the same gap)
- [MINOR] the test of that line could not fail on it --> FIXED (rewritten; fails when the line is removed)
- [MINOR] the deadline test could see a timeout instead of a refusal --> FIXED (accepts both)
- [MINOR] the board is stopped but not waited for when the helper fails; kept: cosmetic, on a failed run only
- [NIT] the guard knows one way of writing a sleep; kept, named in the plan
- [NIT] four checks keep their own poll; kept, named in the plan

#### Iteration 2 (c28ae41d30, opus)
- [MINOR] one ask could hold the whole 60 s after the board had ended --> FIXED (10 s an ask, dropped when the board ends;
  two tests, each fails without its line)
- [NIT] the guard was not in tools/pre-pr-guards.txt --> FIXED
- [NIT] render-firstrun-wizard-flow leaves its temp folders when the board never answers; kept: a failed run only

#### Iteration 3 (d331027e00, sonnet)
- [MINOR] suspected: a board that takes over 10 s for one status answer is asked again, not waited for; kept: the page needs
  the same answer to load
- [NIT] the plan's measurements predate the 10 s limit; the runs after it are above
- [NIT] on Windows one assertion in the deadline test says nothing; kept: signals differ there
