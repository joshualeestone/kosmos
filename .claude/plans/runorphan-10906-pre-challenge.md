---
pre_challenge: true
method: challenge-loop
branch: runorphan-10906
diff_hash: 4b58ac305f5d1529f949cbea9878b6f838746f8328471329f826785b335dd895
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T06:38:40Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary: runorphan-10906 (kosmos#10906)

**Iterations:** 2, blind (Opus, Sonnet).
**Converged:** round 2 found no blocker and no warning; its one nit (a temp file) is fixed.

### Iteration 1 (Opus): 1 blocker, 3 warnings, 2 nits
- [BLOCKER] The test seam was unset before the watcher forks, so the blinded CONTROL arm could not blind. FIXED: QH_RUN_CALLER_BLIND and QH_RUN_GONE_BLIND kept (unexported) before the unset.
- [WARNING] Under GitHub Actions a test's queued-heavy.sh would now watch its starter while its command runs. FIXED: run-tests.sh exports QUEUED_HEAVY_NEEDS_CALLER=0; the #10196 and #10906 arms set it themselves.
- [WARNING] The watcher's KILL path left the qh-orphan temp file. FIXED.
- [WARNING] A TERM in the instant after the command ended reads rc 143. Accepted and stated: that caller is gone and reads no rc.
- [NIT] The reason was said only when the group was still alive. FIXED: said before that test.
- [NIT] The label's absence was asserted without its presence. FIXED (RL).

### Iteration 2 (Sonnet): 0 blockers, 0 warnings, 2 nits
- [NIT] A wrapper KILLed as its command's group ends leaves the loop without removing the temp file. FIXED (only once the wrapper is gone).
- [NIT] The export in run-tests.sh does not mask the GITHUB_ACTIONS arms, which set the variable empty. Confirmed fine.

## Validation
- tools/test-queued-heavy-4977.sh: 279 of 279 on the final code (bash -n on all three files clean).
- tools/test-sleep-control-guard-6710.sh: passes (CI's first run was red on it; the arms' stand-in now waits with perl select, not a bare sleep).
- The new look is what stops the run: blinded (QH_TEST_CALLER_BLIND=run), the orphaned turn runs on past two polls.
- The watch off (QUEUED_HEAVY_NEEDS_CALLER=0, every agent's own run): unchanged.
