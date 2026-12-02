---
pre_challenge: true
method: challenge-loop
branch: oldbuilds-5960
diff_hash: e8ad80fd864b6342a7aba8f3399fe06d0589885878af0f6356d2b042fb62cf6a
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T01:48:32Z
iterations: 10
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9 (slice 1: 4, slice 2: 5; blind, alternating sonnet and opus, one reviewer at a time)
**Converged:** Yes (slice 1 at round 4, slice 2 at round 5: 0 BLOCKER, 0 WARNING in each final round)
**Total findings:** slice 1: 1 BLOCKER, 7 WARNING, 11 NIT; slice 2: 0 BLOCKER, 9 WARNING, 19 NIT
**Fixed:** every BLOCKER and WARNING, and most NITs | **Deferred:** NITs recorded in the plan | **Asked (awaiting user):** 0

Change under review: kosmos#5960. Old Windows builds are removed only when proved ours, after a lock probe of their
program images, renamed aside first, never the rollback copy, and retried at board start in a child process (slice 1);
Settings shows the space they use, with "Remove them" and the rollback copy's own armed press (slice 2). The full
record of every finding and fix, with the mutants run on each, is .claude/plans/oldbuilds-5960.md.

Validation: yarn test:pre-pr through queued-heavy, 12-01 19:48 CST: rc=0, 5462 tests, 0 fail. Hosted Windows runs on
the throwaway branch oldbuilds-5960-wdiag (never merged) for the Windows-only arms.

### Per-Iteration Breakdown

#### Iteration 1 (slice 1, sonnet)
0 BLOCKER, 3 WARNING, 4 NIT. A removing-* folder removed with no proof; a link among a build's entries not refused;
ownership asked once per sweep instead of per removal: all FIXED with arms and red mutants. The first hosted Windows run
disproved the plan's premise (a rename succeeds while a program runs from inside): FIXED by asking what runs first.

#### Iteration 2 (slice 1, opus)
1 BLOCKER, 3 WARNING, 1 NIT. BLOCKER: a process lookup by launch path cannot see a build moved after its program
started (the card's own case). FIXED: a lock probe of every .exe/.dll/.node replaced the lookup (and the PowerShell
splice and the board-thread freeze with it). Hosted Windows run: 270 tests, 0 fail.

#### Iteration 3 (slice 1, sonnet)
0 BLOCKER, 1 WARNING, 3 NIT. The start sweep froze the board's thread: FIXED, it runs in a child node process. The
rollback copy matched by real path too. Hosted Windows run: 273 tests, 0 fail.

#### Iteration 4 (slice 1, opus)
CONVERGED: 0 BLOCKER, 0 WARNING, 3 NIT (two fixed: rule 5 written down; the owner and in-flight gates tested).

#### Iteration 5 (slice 2, sonnet)
0 BLOCKER, 2 WARNING, 3 NIT. A cached answer outlived an update; a copy set aside read as "not removed": both FIXED.

#### Iteration 6 (slice 2, opus)
0 BLOCKER, 2 WARNING, 5 NIT. A pre-removal count shown after a removal; Roll back's sentence false when an older kept
build takes the copy's place: both FIXED (the state carries the current offer; the button names it).

#### Iteration 7 (slice 2, sonnet)
0 BLOCKER, 3 WARNING, 3 NIT. The arming's lapse wiped an outcome; a retry promised for the rollback copy that the start
sweep never makes; focus taken from a field: all FIXED.

#### Iteration 8 (slice 2, opus)
0 BLOCKER, 2 WARNING, 4 NIT. A failed read mid-removal ended the poll; "held" sentences claimed a cause the probe cannot
know: both FIXED; the start sweep now runs through the same child seam, marked running.

#### Iteration 9 (slice 2, sonnet)
CONVERGED: 0 BLOCKER, 0 WARNING, 3 NIT (recorded). The reviewer probed the production child path outside the harness.

#### Iteration 10 (after the PR: Homer's partly removed build, opus)
CONVERGED: 0 BLOCKER, 0 WARNING, 4 NIT. A build whose app\package.json is gone (Homer's previous-0.8.33) is now proved
ours and removed; on the review's probe the first version was narrowed so its app folder must still be there (an empty
folder, one with no app, or one whose app is a file is left, pinned by an arm). Contract text corrected.

CI fix 22:1x CST: the remove route no longer refuses for an account move (#6214 count); diff_hash refreshed.
