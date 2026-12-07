---
pre_challenge: true
method: challenge-loop
branch: poolwait-10368
diff_hash: 8b3df35143c202f11e8a472fb4f0aacf6c42fd30e57470cfec06c029b194e794
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T16:57:44Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's standing review cap (Splinter 2026-10-22, restated 10-26: "past round 8 only an open BLOCKER continues"). Iteration 8 raised no BLOCKER.
**Total findings:** 46 (1 BLOCKER, 19 WARNINGs, 2 CONVENTIONs, 24 NITs)
**Fixed:** 33 | **Deferred:** 13 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [BLOCKER] tools/lib/pool-wait.sh:38 - every machine-claim holder exempt, so queued-heavy turns (the usual whole suite) were never refused --> FIXED (59cf9ffba4: only a release-labelled claim is exempt; tested with the real cut-guard.sh)
- [WARNING] tools/run-tests.sh:981 - comments named a writer script not in the repo --> FIXED (59cf9ffba4)
- [WARNING] tools.pool-wait-10368.test.js:72 - wiring checked only by regex --> FIXED (59cf9ffba4: applies decision moved into the lib and tested; later 5f8996a6b6 runs the block itself)
- [WARNING] tools/run-tests.sh:991 - canary exemption read the requested class, not a genuine canary --> FIXED (59cf9ffba4)
- [WARNING] tools/run-tests.sh:1036 - no second check on the KOSMOS_TESTS_IGNORE_SUITE wait path --> FIXED (59cf9ffba4)
- [CONVENTION] package.json:17 - no bash -n for the new lib --> FIXED (59cf9ffba4)
- [NIT] test 899 s boundary could flake --> FIXED (890 s)
- [NIT] exit 2 shared with usage errors --> DEFERRED: matches the existing light-side-turn refusal (exit 2, step aside), now said in the comment
- [NIT] plan said the override takes a logged reason --> FIXED
- [NIT] one 200-character comment line --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/lib/pool-wait.sh:27 - a future-stamped write stayed live --> FIXED (8954a2620c, with controls)
- [WARNING] tools/lib/pool-wait.sh:28 - kill -0 limits undocumented --> FIXED (8954a2620c)
- [NIT] header stated the writer's cadence as fact --> FIXED
- [NIT] no behavioural run of run-tests.sh --> DEFERRED then FIXED in iteration 3 (5f8996a6b6)
- [NIT] canary arm never forced both outcomes --> FIXED (throwaway repo pins both)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/lib/pool-wait.sh:60 - cut exemption rests on a best-effort claim --> FIXED in iteration 7 (43f87b9c90: tools/release.sh as an ancestor also counts)
- [WARNING] tools.pool-wait-10368.test.js:121 - no run of the block itself --> FIXED (5f8996a6b6: the block is extracted and run, as tools/test-light-side-4911.sh does)
- [NIT] header wording narrower than the check --> FIXED
- [NIT] unbounded field lengths --> FIXED (bounded)
- [NIT] canary $0 rule slightly wider than the queue's --> DEFERRED: a run cannot see the "bash" word; stated in the comment
- [NIT] pre-#4911 "release (not a cut)" label read as a cut --> FIXED (tested)
- [NIT] marker dir duplicated from cut-guard.sh --> FIXED (comment says keep identical)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/lib/pool-wait.sh:49 - no CI exemption --> FIXED (bca11c380a; the tests clear GITHUB_ACTIONS and pass with it set)
- [WARNING] tools/run-tests.sh:1001 - a queued-heavy turn is asked only after its own wait --> DEFERRED: intended (it would hold the Mac for 50 minutes); stated in the comment
- [NIT] inverted assertion messages --> FIXED
- [NIT] the override leaked into tests --> FIXED (unset beside the wait controls)
- [NIT] source-text pins brittle --> DEFERRED: they fail loudly and catch a moved check; the run-the-block test covers behaviour

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools.pool-wait-10368.test.js:117 - canary arm fails on the nightly Windows run (C:\ path) --> FIXED (cd31884ce6: POSIX path)
- [WARNING] tools/lib/pool-wait.sh - canary still delays the probe --> DEFERRED: kept on purpose (main's one local whole suite); residual stated in the comment and plan
- [NIT] pid 0 read as live --> FIXED (tested)
- [NIT] freshness setting unbounded --> FIXED
- [NIT] git fixture steps unchecked --> FIXED
- [NIT] override unset not pinned --> FIXED
- [NIT] cut described as not asked --> FIXED (asked, not refused)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the GITHUB_ACTIONS comment came from the iteration 4 fix)
- [WARNING] tools/run-tests.sh:992 - a relatively started canary loses the exemption --> DEFERRED: no canary job is scheduled on this Mac (launchctl and LaunchAgents searched); the queue already reads a relative start as heavy; comment now says so
- [WARNING] tools/lib/pool-wait.sh:49 - CI comment claimed the runner is never this Mac --> FIXED (1494841efd: kosmos-relay's runner is here; CI decides its own runs)
- [NIT] override line printed twice --> FIXED (once per run)
- [NIT] unset outside the shared list --> DEFERRED: intentional; pinned by test
- [NIT] post-wait refusals pinned by text only --> DEFERRED (as iteration 4)
- [NIT] pool as another user reads dead --> DEFERRED: documented fail-open

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/lib/pool-wait.sh:123 - a cut whose claim did not land would be aborted --> FIXED (43f87b9c90: tools/release.sh ancestor counts; KOSMOS_POOL_WAIT_WALK_STOP seam so the tests, which run inside a cut's suite, never see the real release.sh; verified under a stand-in release.sh)
- [WARNING] post-wait path not run --> DEFERRED: same function the run-the-block test executes; placement pinned and mutation-checked
- [CONVENTION] CLAUDE.md Test section silent on the refusal --> FIXED
- [NIT] claim read before the marker --> FIXED (marker first)
- [NIT] freshness control inherited by tests --> FIXED (unset)
- [NIT] once-only override untested --> FIXED (tested)
- [NIT] long comment lines --> FIXED (rewrapped)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the ancestor match came from the iteration 7 fix)
- [WARNING] tools/lib/pool-wait.sh:78 - the ancestor match reads any argv naming tools/release.sh --> DEFERRED past the cap: fails open (a suite runs that might have stepped aside), never blocks or aborts anything; follow-up noted on kosmos#10368 to match the command word only
- [WARNING] tools/run-tests.sh:991 - exit 2 reaching the validation helper and queued-heavy --> DEFERRED: both pass a non-zero status through; a refused suite recorded as not passed is the correct reading
- [WARNING] tools/lib/pool-wait.sh:26 - 900 s freshness looser than the 60 s cadence --> DEFERRED: tuning; KOSMOS_POOL_WAIT_FRESH_S sets it, and 900 s tolerates a stalled writer loop
- [NIT] source pins brittle --> DEFERRED (as iteration 4)
- [NIT] canary comment wrap --> DEFERRED: cosmetic
- [NIT] EPERM note --> DEFERRED: header already says another user's pool reads as dead
- Stopped: round cap reached with no open BLOCKER.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | tools/lib/pool-wait.sh:38 | BRANCH | any claim holder exempt | FIXED | 59cf9ffba4 |
| 2 | 1 | WARNING | tools/run-tests.sh:991 | BRANCH | canary requested, not genuine | FIXED | 59cf9ffba4 |
| 3 | 1 | WARNING | tools/run-tests.sh:1036 | BRANCH | no check after the non-queued wait | FIXED | 59cf9ffba4 |
| 4 | 2 | WARNING | tools/lib/pool-wait.sh:27 | BRANCH | future write stays live | FIXED | 8954a2620c |
| 5 | 3 | WARNING | tools.pool-wait-10368.test.js:121 | BRANCH | block never run | FIXED | 5f8996a6b6 |
| 6 | 4 | WARNING | tools/lib/pool-wait.sh:49 | BRANCH | no CI exemption | FIXED | bca11c380a |
| 7 | 5 | WARNING | tools.pool-wait-10368.test.js:117 | BRANCH | Windows nightly path | FIXED | cd31884ce6 |
| 8 | 6 | WARNING | tools/lib/pool-wait.sh:49 | SELF | CI comment wrong about this Mac | FIXED | 1494841efd |
| 9 | 7 | WARNING | tools/lib/pool-wait.sh:123 | BRANCH | cut aborted without its claim | FIXED | 43f87b9c90 |
| 10 | 8 | WARNING | tools/lib/pool-wait.sh:78 | SELF | ancestor match too wide | DEFERRED | fails open; follow-up on the card |
| 11 | 8 | WARNING | tools/run-tests.sh:991 | BRANCH | exit 2 to callers | DEFERRED | non-zero passes through, correct |
| 12 | 8 | WARNING | tools/lib/pool-wait.sh:26 | BRANCH | freshness window | DEFERRED | tunable |

### NITs (non-blocking, across all iterations)
- Source-text pins in the wiring test are brittle (iterations 4, 6, 8); kept as they catch a moved check.
- Canary comment wrap (iteration 8).

### Strengths (across all iterations)
- Fails open in every degenerate case: no lib, no marker, junk, dead or zero pid, stale or future write, zero or overlong count.
- Every refusal case has a control that flips one detail, and the claim cases use the real cut-guard.sh functions.
- The refusal comes before the turn is logged and before the EXIT trap, so a refused suite leaves nothing behind.
