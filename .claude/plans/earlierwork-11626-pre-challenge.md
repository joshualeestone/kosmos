---
pre_challenge: true
method: challenge-loop
branch: earlierwork-11626
diff_hash: c62b9fd24c4ec3189f7d4cd93932d6737f54197730a2730c0ed03395d3a2b028
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T17:27:08Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 21 actionable (1 BLOCKER, 18 WARNINGs, 2 CONVENTIONs), plus NITs
**Fixed:** 15 | **Deferred:** 6 (stated residuals in the plan) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 5 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] server.js heardBy - a synchronous roster snapshot on the hand-out stack --> FIXED (793277b6: setImmediate and the caller's roster)
- [WARNING] engine/find.js - uncapped walk on every hand-out --> FIXED (793277b6: maxMs)
- [WARNING] server.js earlierWorkAfter - twins share a Files key --> FIXED (793277b6: shared-key check)
- [WARNING] server.earlierwork-11626.test.js - races and a same-name control --> FIXED (793277b6)
- [WARNING] server.js - on by default in every suite --> DEFERRED: the look runs on a later turn with the caller's roster and swallows every error; the repo-wide lints (790 tests) and pre-pr (559 tests) pass with it on
- [WARNING] engine/defaults.js - doctrine line broke the pin and the brief-size ceiling --> FIXED (reverted; decision in the plan)
- [CONVENTION] .claude/plans/earlierwork-11626.md - plan drift --> FIXED (793277b6)
- [NIT] surrogate cut, common verbs, then-chain comment --> fixed

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js - no concurrency cap on looks --> FIXED (5bb67d20: serial queue, max 4)
- [WARNING] server.js - does the line count as a message to answer --> DEFERRED: chat.deliver records only deliverystreak; stated in the plan
- [WARNING] engine/earlierwork.js safe() - names as words reaching the agent --> FIXED in part (5bb67d20: ; to ,) and the rest stated as a residual
- [NIT] archived label, safe() modified --> fixed

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] server.earlierwork-11626.test.js:79 - test 2 races its control file --> FIXED (97161fb3: control written first, queue-drain seam)
- [WARNING] server.earlierwork-11626.test.js:124 - twin negative has no same-roster control --> FIXED (97161fb3)
- [WARNING] server.earlierwork-11626.test.js - test 3 timing negative --> FIXED (97161fb3: earlierWorkIdleForTests)
- [NIT] queue wording, subfolder scoring, \p{M}, test-mode projects, parentheses comment

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js - a failed second line and the delivery streak --> DEFERRED: a stall needs three failures in a row and every line follows a placed hand-out; stated in the plan
- [WARNING] server.js - async deliver path untested --> FIXED (10c40946: async-path test)
- [WARNING] server.js - on by default in older suites --> duplicate of iteration 1, deferred
- [WARNING] server.js - exact-name membership narrower than /api/find --> DEFERRED: narrower, never wider; stated in the plan
- [NIT] no-reply note --> fixed (10c40946); header subfolder note --> fixed

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js:439 - the line through deliverAsync holds the pane's queue so the Assigner's next sync hand-out reads busy and takes its part back --> FIXED (89f95290: chat.deliverAutomatic)
- [WARNING] engine/find.js - a synchronous walk on every hand-out --> FIXED (89f95290: four folders deep, stated cost)
- [WARNING] engine/earlierwork.js:315 - a part matched on its parent task's words --> FIXED (89f95290: own words first)
- [NIT] &lt;&gt; entities, prefix rule example, name case

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved or deferred):** 4 (default-on in tests, line in a busy pane, names as prose, subfolder over-match)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | server.js heardBy | BRANCH | sync roster snapshot on the hand-out stack | FIXED | 793277b6 |
| 2 | 1 | WARNING | engine/find.js | BRANCH | uncapped walk | FIXED | 793277b6 |
| 3 | 1 | WARNING | server.js | BRANCH | twins share a Files key | FIXED | 793277b6 |
| 4 | 1 | WARNING | server test | BRANCH | races, same-name control | FIXED | 793277b6 |
| 5 | 1 | WARNING | server.js | BRANCH | on by default in suites | DEFERRED | suites pass with it on |
| 6 | 1 | WARNING | engine/defaults.js | BRANCH | pin and brief-size ceiling | FIXED | reverted |
| 7 | 1 | CONVENTION | plan | BRANCH | plan drift | FIXED | 793277b6 |
| 8 | 2 | WARNING | server.js | BRANCH | no concurrency cap | FIXED | 5bb67d20 |
| 9 | 2 | WARNING | server.js | BRANCH | counted as a message? | DEFERRED | deliverystreak only |
| 10 | 2 | WARNING | engine/earlierwork.js | BRANCH | names reach the agent | FIXED/DEFERRED | 5bb67d20 + residual |
| 11 | 3 | WARNING | server test:79 | SELF | test 2 race | FIXED | 97161fb3 |
| 12 | 3 | WARNING | server test:124 | SELF | twin control | FIXED | 97161fb3 |
| 13 | 3 | WARNING | server test | SELF | timing negative | FIXED | 97161fb3 |
| 14 | 4 | WARNING | server.js | BRANCH | delivery streak | DEFERRED | stated |
| 15 | 4 | WARNING | server.js | BRANCH | async path untested | FIXED | 10c40946 |
| 16 | 4 | WARNING | server.js | BRANCH | exact-name membership | DEFERRED | narrower, stated |
| 17 | 5 | WARNING | server.js:439 | SELF | async line holds pane queue | FIXED | 89f95290 |
| 18 | 5 | WARNING | engine/find.js | BRANCH | sync walk cost | FIXED | 89f95290 |
| 19 | 5 | WARNING | engine/earlierwork.js | SELF | part matched on parent words | FIXED | 89f95290 |
| 20 | 6 | CONVENTION | (none) | BRANCH | none | n/a | converged |

### NITs (non-blocking, across all iterations)
- subfolder scoring passes every file under a two-key folder (iterations 3, 6; stated in the plan and header)
- \p{M} splitting, test-mode projects (iteration 3)
- the prefix rule also matches plan/planet (iteration 5; header example widened)
- &lt;&gt; entities in names (iteration 5)
- tokenOnlyOnProject comment (iteration 6)

### Strengths (across all iterations)
- heardBy's answer and timing unchanged on sync and async paths; every error swallowed in the queued look
- scope never wider than kosmos find; fails closed when the roster is incomplete
- tests wait on the queue drain rather than sleeps, each negative with a control that can fail
- find.js additions are opt-in and clamp to the defaults; row keys unchanged
- perturbation checks: turning off the twin rule and widening the scope each failed the right test
