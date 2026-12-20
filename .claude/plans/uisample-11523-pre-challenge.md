---
pre_challenge: true
method: challenge-loop
branch: uisample-11523
diff_hash: c99716baa1fd36c733a81b4aa2bbeb68ddfceb4a4b136e50f5e1e4424addbc01
validation: passed
subdir_audit: passed
timestamp: 2026-12-20T00:47:25Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary (re-run after rebasing onto main)

Re-run after #11524 merged (main a824f3b173). Rebased with `git rebase --onto origin/main origin/launchhang2-11514`; the rebased change was byte for byte the pre-rebase one. Iteration 8 is the review-loop cap; its two WARNINGs were deferred as below, so no NEW finding was open at 6d.

**Iterations:** 8
**Converged:** Yes
**Total findings:** 12 (0 BLOCKERs, 11 WARNINGs, 0 CONVENTIONs counted separately, 1 plan NIT fixed; plus NITs)
**Fixed:** 9 | **Deferred:** 3 | **Asked (awaiting user):** 0

### Validation on the final head (d45e021b33)
- all nine ios.ui-sample*.test.js files: 71 of 71 pass
- control: with the allowance-line try boundary removed, the relaunch test fails (17 pass, 1 fail, at the stopThenFailedNoStarts arm)
- validation_log_run_or_skip rc 0; subdir audit rc 0; worktree clean

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] ios/tools/ui-sample.sh:808 - try boundary relies on unmeasured line order --> FIXED in plan (ef742512f8): searched run 49083655211, no raw xcodebuild error lines are kept; later made order-free (iteration 3)
- [NIT] plan rewrap wording; [NIT] plan "unmerged" stale (fixed ef742512f8); [NIT] crashed-last-try asymmetry (predates the branch)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] ui-sample.sh:807 - a refusal on the order premise is silent --> FIXED 7b3416c35c: the relaunch loop prints one line naming the test
- [WARNING] ui-sample.sh:802 - from-the-top read depends on the same premise --> DEFERRED: duplicate of the order concern, resolved in iteration 3

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] ui-sample.sh:809 - order dependence can switch off #10478 and print a false reason --> FIXED 893aa0e2f3: a try ends at the next started, a second failed, or an error line after it failed and carried one; refusal line only on exit 1; lineAfter arm

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] ui-sample.sh:803 - no-started crash-then-launch shape unpinned --> FIXED 202f844b96 (arm added); expectation corrected in iteration 6 after the test measured it refused

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the order-free claim in the plan)
- [WARNING] ui-sample.sh:808 - allowance line does not end a try, so a no-started launch hang is refused --> FIXED c6dd74d3b4: same boundary as an error line; stopThenFailedNoStarts arm; comments say exit 1
- [WARNING] plan:16 - from-the-top premise reasoned not measured --> DEFERRED: named as the weakest premise; a killed try has no result line and cannot count as failed

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (comment wording)
- [WARNING] ui-sample.sh:822 - comment says an allowance-stopped try counts as failed --> FIXED d019008afa: claim deleted
- [WARNING] crashThenLaunch accepted cost --> FIXED d019008afa: measured refused, arm pinned as refused, plan corrected

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (the stale safe-direction plan sentence)
- [WARNING] plan - stale "safe direction" sentence; no-starts shapes relaunch by accident --> FIXED d45e021b33: sentence removed, no-starts behaviour recorded as decided (hosted logs print a started line before every try); tcl renamed tcl_rc

#### Iteration 8 (cap)
**Reviewer model:** sonnet
**New findings after dedup:** 0
**Self-generated:** 0
- [WARNING] ui-sample.sh:804-810 - a stray error line in a no-started log can credit the wrong try --> DEFERRED: duplicate of iteration 7's decided no-starts ambiguity (same function, same class)
- [WARNING] ui-sample.sh:802 - from-the-top premise stated as fact in a comment --> DEFERRED: duplicate of iteration 5's deferred premise; failure direction is a refused relaunch
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/tools/ui-sample.sh:808 | BRANCH | order premise unmeasured | FIXED | ef742512f8, 893aa0e2f3 |
| 2 | 2 | WARNING | ios/tools/ui-sample.sh:807 | BRANCH | silent refusal | FIXED | 7b3416c35c |
| 3 | 2 | WARNING | ios/tools/ui-sample.sh:802 | BRANCH | from-top premise | DEFERRED | named weakest premise |
| 4 | 3 | WARNING | ios/tools/ui-sample.sh:809 | BRANCH | order dependence | FIXED | 893aa0e2f3 |
| 5 | 4 | WARNING | ios/tools/ui-sample.sh:803 | BRANCH | crashThenLaunch unpinned | FIXED | 202f844b96, d019008afa |
| 6 | 5 | WARNING | ios/tools/ui-sample.sh:808 | BRANCH | allowance line boundary | FIXED | c6dd74d3b4 |
| 7 | 6 | WARNING | ios/tools/ui-sample.sh:822 | SELF | allowance counts as failed claim | FIXED | d019008afa (deleted) |
| 8 | 7 | WARNING | .claude/plans/uisample-11523.md | SELF | stale safe-direction sentence | FIXED | d45e021b33 (deleted) |
| 9 | 8 | WARNING | ios/tools/ui-sample.sh:804 | BRANCH | stray error line, no starts | DEFERRED | dup of #8 decision |

### NITs (non-blocking)
- [NIT] ui-sample.sh:845 - tries_carried_lines runs twice per red test (kept: the FAIL summary calls launch_only alone)
- [NIT] ui-sample.sh:667 - one-word comment move
- [NIT] test file - one test carries many arms

### Strengths
- One try-by-try function replaces the totals comparison, used by both the relaunch decision and the FAIL summary
- Each new arm fails when its rule is removed (measured by controls in iterations 2, 3, 5, 6)
- BSD awk portable; refusal line only on exit 1; no em dashes
