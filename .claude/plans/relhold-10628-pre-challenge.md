---
pre_challenge: true
method: challenge-loop
branch: relhold-10628
diff_hash: 570d0124c2c55f0640166eb195b1c31de1bbbf654bf5d45e5e5db1e4bd81948c
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T01:00:51Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 30 (3 BLOCKERs, 21 WARNINGs, 0 CONVENTIONs, plus NITs below)
**Fixed:** 21 | **Deferred:** 9 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 6 WARNINGs, 2 NITs
**Self-generated:** 0
- [BLOCKER] tools/lib/cut-guard.sh _kosmos_suite_waiters_ahead: held waiters kept their places and counted as ahead of the announced run, which then waited behind the runs it held (reproduced) --> FIXED (641360688b): the announced run has no waiter ahead; test 10b
- [WARNING] cut-guard.sh: a run holding the machine claim was held by an announcement --> FIXED (641360688b): claim holder exempt; test 3b
- [WARNING] queued-heavy.sh --announce: default 180 min above the queue bound; no owner liveness --> FIXED in part (641360688b, later 50 min); liveness DEFERRED to slice 2 (exit trap)
- [WARNING] queued-heavy.sh --announce: check-then-write not locked --> FIXED (641360688b): no-clobber lock
- [WARNING] queued-heavy.sh --where: an older lib miscounts a light waiter --> FIXED (641360688b): requires a lib that knows announcements
- [WARNING] test 14: grep could match the previous arm's label file --> FIXED (641360688b)
- [WARNING] test cleanup left grandchildren on interrupt --> FIXED (641360688b): killtree
- [NIT] refusal overstated the start; offered every waiter the end command --> FIXED
- [NIT] unread fourth line in the file --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 3 NITs
**Self-generated:** 2 of the above (the --where fallback text and the lock race, both in iteration 1's fix)
- [WARNING] queued-heavy.sh --where fallback printed a stray "1" --> FIXED (ba1a22d01c)
- [WARNING] cut-guard.sh: --where from inside the announced run read 0 ahead for every waiter --> FIXED (ba1a22d01c): unset KOSMOS_ANNOUNCED_RUN; test
- [WARNING] queued-heavy.sh: stale-lock takeover not atomic --> DEFERRED: needs a crashed announcer first and costs one write, no wedge; stated in the code
- [WARNING] test: live-lock refusal (exit 5) untested --> FIXED (ba1a22d01c): QUEUED_HEAVY_ANNOUNCE_LOCK_TRIES arm
- [NIT] plan disagreed with code (four lines, 180 min, dash) --> FIXED
- [NIT] header said only an older lib does not hold --> FIXED
- [NIT] two clocks (date +%s vs _kosmos_now_epoch) --> noted

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 4 NITs
**Self-generated:** 0
- [BLOCKER] queued-heavy.sh _qh_beside_blocker: a capped run (relay CI, 900 s) went beside an announced promote once its cap ran out (reproduced) --> FIXED (9114615d91): live announcement blocks the beside path; test 10c; mutant M8 red
- [WARNING] no living owner tied to an announcement --> DEFERRED (duplicate of iteration 1, slice 2)
- [WARNING] refusal did not name the recovery command --> FIXED (9114615d91)
- [WARNING] several queued steps of the announced run each read none ahead --> DEFERRED: same protection as two queue-time-tied waiters before; stated in plan and header
- [NIT] --where called read only --> FIXED
- [NIT] date fallback duplicated; EPERM on kill -0; older wrapper misreads --announce --> noted

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 2 NITs
**Self-generated:** 0
- [WARNING] run-tests.sh --only is not held --> DEFERRED: #4929 gives --only no queue wait by design, one test file; stated in header and plan
- [WARNING] --announce claimed a hold an old installed lib would not enforce --> FIXED (76697a5115): warning when QUEUED_HEAVY_LIB lacks the check; test 3d both arms
- [WARNING] --where finds only queued-heavy runs --> FIXED (76697a5115): stated in the comment and plan
- [WARNING] KOSMOS_TESTS_IGNORE_SUITE runs give up at 1200 s --> FIXED (76697a5115): stated in plan
- [WARNING] no living owner --> DEFERRED (duplicate)
- [NIT] header did not mention the announced run's own steps --> FIXED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 3 NITs
**Self-generated:** 1 of the above (the "lapses before the runs it holds give up" comment, iteration 1's fix)
- [WARNING] queued-heavy.sh header overclaimed what the default keeps; 90 min exceeds relay CI's 60-min job limit --> FIXED (8396162c90): default 50 min, comment corrected
- [WARNING] browser-checks.sh / test-install.sh started directly are not held --> DEFERRED: they gate on the machine claim only; stated in header and plan
- [WARNING] slice-1 rollout: the promote must carry KOSMOS_ANNOUNCED_RUN inline --> FIXED (8396162c90): stated in plan
- [WARNING] test 10c fixed sleep 6 --> FIXED (8396162c90): waits on the wrapper's cap line
- [WARNING] test 14 waiters ordered by sleeps --> FIXED (8396162c90): waits on markers
- [NIT] claim-holder exemption wider than "a cut's own steps" --> FIXED (comment says why)
- [NIT] reused lock pid needs manual remove; fallback lib warning --> noted

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs (3 raised, all duplicates of deferred ledger entries: no living owner, env-label identification, fail-open malformed file), 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
**Converged** -- no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | tools/lib/cut-guard.sh | BRANCH | held waiters hold the announced run | FIXED | 641360688b |
| 2 | 1 | WARNING | tools/lib/cut-guard.sh | BRANCH | claim holder held | FIXED | 641360688b |
| 3 | 1 | WARNING | tools/queued-heavy.sh | BRANCH | default above bound / no liveness | FIXED/DEFERRED | 641360688b, 8396162c90; slice 2 |
| 4 | 1 | WARNING | tools/queued-heavy.sh | BRANCH | announce not locked | FIXED | 641360688b |
| 5 | 1 | WARNING | tools/queued-heavy.sh | BRANCH | --where on an older lib | FIXED | 641360688b |
| 6 | 1 | WARNING | tools/test-relhold-10628.sh | BRANCH | test 14 label match | FIXED | 641360688b |
| 7 | 1 | WARNING | tools/test-relhold-10628.sh | BRANCH | cleanup grandchildren | FIXED | 641360688b |
| 8 | 2 | WARNING | tools/queued-heavy.sh | SELF | --where stray "1" | FIXED | ba1a22d01c |
| 9 | 2 | WARNING | tools/lib/cut-guard.sh | BRANCH | --where inside announced run | FIXED | ba1a22d01c |
| 10 | 2 | WARNING | tools/queued-heavy.sh | SELF | stale-lock race | DEFERRED | one lost write, stated |
| 11 | 2 | WARNING | tools/test-relhold-10628.sh | BRANCH | exit 5 untested | FIXED | ba1a22d01c |
| 12 | 3 | BLOCKER | tools/queued-heavy.sh | BRANCH | capped run goes beside | FIXED | 9114615d91 |
| 13 | 3 | WARNING | tools/lib/cut-guard.sh | BRANCH | refusal lacks end command | FIXED | 9114615d91 |
| 14 | 3 | WARNING | tools/lib/cut-guard.sh | BRANCH | announced steps' order | DEFERRED | stated |
| 15 | 4 | WARNING | tools/run-tests.sh | BRANCH | --only not held | DEFERRED | #4929, stated |
| 16 | 4 | WARNING | tools/queued-heavy.sh | BRANCH | old installed lib | FIXED | 76697a5115 |
| 17 | 4 | WARNING | tools/queued-heavy.sh | BRANCH | --where scope | FIXED | 76697a5115 |
| 18 | 4 | WARNING | tools/lib/cut-guard.sh | BRANCH | ignore-suite 1200 s | FIXED | 76697a5115 |
| 19 | 5 | WARNING | tools/queued-heavy.sh | SELF | default comment overclaims | FIXED | 8396162c90 |
| 20 | 5 | WARNING | tools/browser-checks.sh | BRANCH | direct bc/install not held | DEFERRED | stated |
| 21 | 5 | WARNING | plan | BRANCH | rollout env inline | FIXED | 8396162c90 |
| 22 | 5 | WARNING | tools/test-relhold-10628.sh | BRANCH | fixed sleep in 10c | FIXED | 8396162c90 |
| 23 | 5 | WARNING | tools/test-relhold-10628.sh | BRANCH | waiter ordering sleeps | FIXED | 8396162c90 |

### NITs (non-blocking, across all iterations)
- epoch formatting duplicated instead of _kosmos_epoch_hhmm (iterations 3, 4)
- kill -0 EPERM on a multi-user marker dir (iteration 3)
- an older wrapper reads --announce as a label (iteration 3)
- reused lock pid needs a manual remove (iteration 5)
- --announce lib warning ignores QH_LIB_FALLBACK (iteration 5)
- --where could say "held by announcement" on the waiting line (iteration 6)
- the test asserts no exact arm count (iteration 6)
- the --announce verb shares a word with QUEUED_HEAVY_ANNOUNCE (iteration 6)

### Strengths (across all iterations)
- The hold is an ordinary "not clear" inside the existing check functions, so held waiters keep their marker, rank and starve order, and start in queue order with no withdraw (iterations 3, 5, 6)
- Fail-open everywhere: expired, malformed or unreadable announcements hold nothing; callers guarded by command -v (iterations 2, 5)
- The test runs in a private marker dir and HOME with a deadline on every wrapper call and a control for every hold arm; mutants M1 to M8 each turn it red (all iterations)
