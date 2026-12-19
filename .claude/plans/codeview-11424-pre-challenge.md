---
pre_challenge: true
method: challenge-loop
branch: codeview-11424
diff_hash: 84c9027abb37c3d9acb561179993c2dce2ef33d2e4deb312679f70f303ee82c7
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T01:00:56Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7 (iteration 1 is the initial validation's own fix pass; blind reviewers ran iterations 2 to 7)
**Converged:** Yes (iteration 7 raised no NEW finding: its one warning repeats iteration 5's deferred hidden-tab finding)
**Total findings:** 32 (2 BLOCKERs, 13 WARNINGs, 0 CONVENTIONs, 17 NITs)
**Fixed:** 9 BLOCKER/WARNING, plus 4 NITs | **Deferred:** 6 | **Asked (awaiting user):** 0

This is a fresh loop on the real `origin/main...HEAD` diff, run after #11425 merged and this branch was rebased onto main
(the rebased change had the same patch-id as the head the earlier, pre-rebase loop reviewed). Validation ran on this Mac
through the shared heavy-run queue after every iteration that changed code.

### Per-Iteration Breakdown

The Self-generated count is recorded as 0 throughout: the Origin of each finding was recorded BRANCH (the fail-safe value)
rather than computed with the 6c-bis blame lookup at the time, so this field is not a measurement on this run.

#### Iteration 1
**Reviewer model:** none (initial validation, 6.0)
**New findings:** 1 BLOCKER
**Self-generated:** 0 (6.0's synthetic finding is BRANCH by instruction)
- [BLOCKER] initial-validation: the browser-check surface gate failed (six checks mapped to words this change touches; the per-check notes #11425's commits carried left this branch's range when #11425 was squash-merged) --> FIXED (7f837c972b: the six checks were run on the branch, all passed, and a commit names each with its reason; gate red without the notes)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] .claude/plans/codeview-11424.md:36 - Linux and validation numbers cited for c48ce6f1c6, a head before the review rounds and the rebase --> FIXED (8e7af952c2: marked as not evidence for this head)
- [WARNING] web/index.html frClaudeInView - a code step kept from before could make a seen Cancel line count as unseen --> FIXED (8e7af952c2: asks for the code step only while the box still shows it; unit test red without it)
- [WARNING] web/index.html frClaudeOwnCode - the mark has no time limit if no answer comes --> DEFERRED: a limit would drop a real answer from a slow board, and any reason on Claude's code step after a code is about Claude's sign-in; named in the plan's weakest part
- [NIT] frOtherOpenForm returns only the first open form (fixed in iteration 4 as a warning)
- [NIT] connect harness leaked FR_CLAUDE_OWN_CODE as a global --> FIXED 8e7af952c2
- [NIT] comment on 'used' overstated the hidden-tab case --> FIXED 8e7af952c2
- [NIT] plan line 3 said #11425 was not yet merged --> FIXED 8e7af952c2

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] web/index.html frClaudeOwnCode - consumes the mark when called --> DEFERRED: one caller (frRevealClaude), commented, and the unit test pins once per paint
- [WARNING] web/index.html frClaudeOwnCode - relies on the phase|reason key and a changed key for the refusal --> DEFERRED: the engine always paints signin-completing between a code and its refusal, so the key changes; the plan names a word-for-word repeat
- [WARNING] web/index.html frRevealClaudeLine - the kept code step is set after frHoldClaude --> DEFERRED: browser case 8a3 and its kept=false control go red if it is lost
- [NIT] frKeyedCollapse on a superseded press could use a note
- [NIT] source regexes on frConnSubmitCode are brittle (removed in iteration 4)
- [NIT] browser8a has no try/finally around its browser

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs; then 1 synthetic BLOCKER from 6g
**Self-generated:** 0
- [WARNING] web/index.html frConnSettle - connected, idle and a cancel never reach frPaintConnect, so the mark could outlive its sign-in --> FIXED (f99ff53e08: frConnSettle ends it; unit case red without it)
- [WARNING] server.connect.test.js - the receipt was tested on a hand-written copy --> FIXED (f99ff53e08: the test drives the real frConnSubmitCode with a stubbed fetch; both failed-send resets now checked, each red without its line)
- [WARNING] web/index.html frClaudeOwnCodeEnd - only the first open form counted --> FIXED (f99ff53e08: frInOtherOpenForm; two-form cases red with first-only)
- [NIT] typeof in frProviderPressed is not a load-order guard (comment)
- [NIT] frKeyedCollapse on the overtaken path exists mainly to reset aria-expanded
- [NIT] connect harness leaked FR_CLAUDE_OWED_CODE --> FIXED f99ff53e08
- [BLOCKER] iteration-4 validation: the surface gate named render-firstrun-connect-fires.js (frInOtherOpenForm reads fr-pane-5) --> FIXED (a425bc1cff: the check run on the branch, 4/4, and named with its reason; gate red without it)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] web/index.html frClaudeOwnCode - 'used' ends on a frame, so lasts longer in a hidden tab --> DEFERRED: nothing can be pressed in a hidden tab, and a later reveal only scrolls to the field the answer already showed; the plan names it
- [WARNING] web/index.html frClaudeOwnCode - the cursor check sees focus only --> DEFERRED: a press is caught by the click listener; hovering or reading is not working in that form
- [NIT] the kept-code ordering (as iteration 3)
- [NIT] test coverage of the mark's transitions (the reviewer did not read server.connect.test.js, which covers them)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] web/index.html frKeyedConnect - the overtaken arm had only a browser check --> FIXED (87e72992bf: unit test with a not-overtaken control; red without the guard)
- [WARNING] web/index.html frConnSubmitCode - a refusal painted before the receipt left the mark armed --> FIXED (87e72992bf: the paint count is taken at the press; red with the old receipt-time count)
- [NIT] the TDZ remark on typeof
- [NIT] 'used' is spent even when the cursor holds it back
- [NIT] a relaxed regex in web.provider-collapse.test.js is now nearly redundant

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs (1 duplicate of iteration 5's deferred hidden-tab finding), 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
**Converged** - no new actionable findings.
- [NIT] the answer test accepts any later reason change on the code step
- [NIT] querySelectorAll on every click and focus while the mark is set (returns early otherwise)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | (validation) | BRANCH | surface gate: six checks unnamed after #11425's squash | FIXED | 7f837c972b |
| 2 | 2 | WARNING | .claude/plans/codeview-11424.md:36 | BRANCH | Linux/validation numbers for an old head | FIXED | 8e7af952c2 |
| 3 | 2 | WARNING | web/index.html frClaudeInView | BRANCH | stale kept code step | FIXED | 8e7af952c2 |
| 4 | 2 | WARNING | web/index.html frClaudeOwnCode | BRANCH | no time limit on the mark | DEFERRED | real answers from a slow board; plan |
| 5 | 3 | WARNING | web/index.html frClaudeOwnCode | BRANCH | consuming call | DEFERRED | one caller, tested |
| 6 | 3 | WARNING | web/index.html frClaudeOwnCode | BRANCH | phase/reason key coupling | DEFERRED | completing always between |
| 7 | 3 | WARNING | web/index.html frRevealClaudeLine | BRANCH | assign-after-hold ordering | DEFERRED | 8a3 + control |
| 8 | 4 | WARNING | web/index.html frConnSettle | BRANCH | mark outlives connected/idle/cancel | FIXED | f99ff53e08 |
| 9 | 4 | WARNING | server.connect.test.js | BRANCH | receipt tested on a copy | FIXED | f99ff53e08 |
| 10 | 4 | WARNING | web/index.html frClaudeOwnCodeEnd | BRANCH | first open form only | FIXED | f99ff53e08 |
| 11 | 4 | BLOCKER | (validation) | BRANCH | surface gate: connect-fires unnamed | FIXED | a425bc1cff |
| 12 | 5 | WARNING | web/index.html frClaudeOwnCode | BRANCH | 'used' in a hidden tab | DEFERRED | no interaction while hidden; plan |
| 13 | 5 | WARNING | web/index.html frClaudeOwnCode | BRANCH | cursor = focus only | DEFERRED | press caught by click |
| 14 | 6 | WARNING | web/index.html frKeyedConnect | BRANCH | overtaken arm had no unit test | FIXED | 87e72992bf |
| 15 | 6 | WARNING | web/index.html frConnSubmitCode | BRANCH | refusal before receipt | FIXED | 87e72992bf |

### NITs (non-blocking, across all iterations)
- frOtherOpenForm first only (iteration 2; fixed in iteration 4)
- connect harness globals FR_CLAUDE_OWN_CODE (iteration 2, fixed) and FR_CLAUDE_OWED_CODE (iteration 4, fixed)
- 'used' hidden-tab comment (iteration 2, fixed); plan line 3 (iteration 2, fixed)
- a note on frKeyedCollapse for a superseded press (iterations 3 and 4)
- brittle source regexes on frConnSubmitCode (iteration 3; removed in iteration 4)
- browser8a without try/finally (iteration 3)
- the typeof/TDZ remark (iterations 4 and 6)
- the kept-code ordering (iteration 5); transitions coverage (iteration 5)
- 'used' spent when the cursor holds back (iteration 6); a nearly redundant relaxed regex (iteration 6)
- the answer test accepts a later reason change; querySelectorAll per click while marked (iteration 7)

### Strengths (across all iterations)
- Every behaviour change pairs a check with a control that goes the other way, and each was run red with its change taken out (iterations 2, 4, 6, 7).
- The mark's state machine ends on every exit traced: a provider press, a click or focus in any other open form, a failed or lost send, a paint past the code, and the sign-in settling (iterations 6, 7).
- The plan names its weakest parts and the reasons for each deferral (iterations 4, 6).
- frKeyedConnect's guard closes only a panel the call still owns (iterations 2, 7).
