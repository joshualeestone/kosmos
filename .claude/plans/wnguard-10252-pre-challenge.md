---
pre_challenge: true
method: challenge-loop
branch: wnguard-10252
diff_hash: 951b9e193c55c63c2fbb72871da1baae16b762b843997093661f3cc34a3e8c27
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T12:51:32Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes (iteration 5 returned no BLOCKER, WARNING or CONVENTION)
**Total findings:** 9 actionable (1 BLOCKER, 8 WARNINGs, 0 CONVENTIONs), plus NITs
**Fixed:** 8 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs
- [BLOCKER] tools/release.sh (end of the cut) - the new call sat inside the steps 9 to 11 block that release-step8-rerun.sh must mirror byte for byte; the parity test went red, and pre-pr does not run shell tests --> FIXED (commit c582565): the call moved into the EXIT trap
- [WARNING] tools/release-step8-rerun.sh - a rerun with no reason in its environment said none was given --> FIXED (commit c582565)
- [WARNING] tools/release.sh - the line was not the last one printed; the wall-time lines came after it --> FIXED (commit c582565)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs
- [WARNING] tools/release.sh (EXIT trap) - no check ran the trap --> FIXED (commit ef1f3c4): the test evals the real trap line with stand-ins for a finished cut, a failed cut and a cut that stopped early
- [WARNING] tools/release-step8-rerun.sh - the rerun's own words were labelled "Reason given at the cut" --> FIXED (commit ef1f3c4)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs
- [WARNING] tools/release-step8-rerun.sh - the rerun pointed at the cut's log for the reason, and a failed cut's log never held it --> FIXED (commit ef00a17): the reason is printed at step 1b-ii
- [WARNING] tools/lib/whats-new-optout.sh - the reason was recorded only in a finished cut's last line; the not-known line dropped it --> FIXED (commit ef00a17)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs
- [WARNING] tools/whats-new-check.js - its refusals advised the opt-out without the reason a Mac cut now needs --> FIXED (commit 89b317c)
- [WARNING] tools/release-step8-rerun.sh - the rerun's last line has no check that runs it --> DEFERRED: tried; every run in test-release-step8-rerun.sh stops at the after-deploy test seam, before step 9, so the line cannot be reached there without a new seam. The call's place and its words are pinned by text checks, and the function it calls is run in every branch.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File | Description | Status | Resolution |
|---|------|----------|------|-------------|--------|------------|
| 1 | 1 | BLOCKER | tools/release.sh | call inside the mirrored steps 9 to 11 block | FIXED | c582565 |
| 2 | 1 | WARNING | tools/release-step8-rerun.sh | rerun said no reason was given | FIXED | c582565 |
| 3 | 1 | WARNING | tools/release.sh | line was not last | FIXED | c582565 |
| 4 | 2 | WARNING | tools/release.sh | trap not run by any check | FIXED | ef1f3c4 |
| 5 | 2 | WARNING | tools/release-step8-rerun.sh | rerun's words labelled as the reason | FIXED | ef1f3c4 |
| 6 | 3 | WARNING | tools/release-step8-rerun.sh | pointer to a log that lacked the reason | FIXED | ef00a17 |
| 7 | 3 | WARNING | tools/lib/whats-new-optout.sh | reason not on record early | FIXED | ef00a17 |
| 8 | 4 | WARNING | tools/whats-new-check.js | advice without the reason | FIXED | 89b317c |
| 9 | 4 | WARNING | tools/release-step8-rerun.sh | rerun's last line not run by a check | DEFERRED | test seam stops before it; text checks pin it |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] the rerun is given the failed cut's log and could read the reason line itself (iteration 5)
- [NIT] a kept build cut before this change has no reason line in its log (iteration 5)
- [NIT] docs/releasing.md: for a rerun the line carries the pointer, not the reason (iteration 5)
- [NIT] tools/whats-new-check.js: the note line for a platform with no highlights does not name the reason (iteration 5)
- [NIT] wrappers outside this repository that set the opt-out are refused until they give a reason; intended (iteration 5)
- [NIT] the Windows build takes the bare opt-out; by design, said in the plan (iteration 1)

### Strengths (across all iterations)
- [STRENGTH] The last line is decided by the shipped tree's own check, not by the switch: exit 3 says no window, any other failure says not known, never "shows".
- [STRENGTH] The refusal comes before the cut marks itself or claims the machine, shown by order and by running it.
- [STRENGTH] The trap call cannot change the exit code, runs only for a finished cut, and nothing prints after it; run under bash 3.2 by two reviewers.
- [STRENGTH] A reason with quotes, backticks, a dollar sign or a newline prints as given, on one line.
- [STRENGTH] Validation on the final tree: yarn test:pre-pr PASSED (80 test files and the gates); subdir audit rc 0; the three shell tests pass (50 checks; ALL PASS; all passed).

## 2026-12-08: rebased onto main

Parked by the pool (did not rebase cleanly). The one conflict was package.json test:shell, resolved by hand as main's line plus this branch's one entry (bash tools/test-whats-new-optout-10252.sh). Re-reviewed 1 blind round (sonnet): no BLOCKER; its WARNING (the branch was behind a newer main) is answered by rebasing again, clean. Tests: test-whats-new-optout-10252.sh 50/50, tools.cut-home-2724 11/11, tools.release-gate 72/72.
