---
pre_challenge: true
method: challenge-loop
branch: uisample-11523
diff_hash: be7a690a83182f1b08647825f32496916b1a953d23f7b6c17e0c70ed80fa9e4d
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T17:13:18Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes (iteration 3's two warnings were deferred with reasoning; no new actionable finding left open)
**Total findings:** 4 actionable (0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs) plus 8 NITs
**Fixed:** 2 | **Deferred:** 2 | **Asked (awaiting user):** 0

Note: stacked on launchhang2-11514 (PR #11524, unmerged). Reviewers were told to review only
origin/launchhang2-11514...HEAD. This hash is over origin/main...HEAD and goes stale at the rebase
onto main; the loop runs again then.

Measured: the new test fails with the old totals check restored (17/1). Each try-boundary rule is
pinned: dropping the close on a failed line fails the no-starts test, and splitting on a second
failed line instead fails the review-2 control. Relaunch, crashed, zero-ran and tally files pass.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/ui-sample.sh:805 -- with no started lines, all failures fold into one try --> FIXED (try split; superseded in iteration 2)
- [NIT] ui-sample.sh:818 -- name the from-the-top premise at the code --> fixed
- [NIT] test:548 -- killed and crashed told apart by position (informational)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING (two shapes, one root cause), 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the split from iteration 1's fix)
- [WARNING] ios/tools/ui-sample.sh:808 -- splitting on a second failed line pins the next try's error line on the previous try, refusing a real launch failure --> FIXED (37c5b98f85: a try ends at its own failed line or the next started; control added)
- [NIT] ui-sample.sh:802 -- premise comment on the wrong line --> fixed
- [NIT] ui-sample.sh:818 -- launch_only comment described the old boundary --> fixed
- [NIT] plan -- name the error-before-failed premise --> fixed

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ui-sample.sh:803 -- relies on xcodebuild printing a try's error lines before its failed line --> DEFERRED: XCTest's standard order (failures print during the test, the result line at its end); if it ever broke, the failure is the safe one (a launch failure stays red, never a red relaunched away). The raw xcodebuild log is not uploaded by CI, so it could not be checked against a real run.
- [WARNING] ui-sample.sh:802 -- reading from line 1 assumes no earlier lines for this test --> DEFERRED: same premise and same safe direction; #9811's earlier try runs only when no test started.
- [NIT] test:566 -- noStarts assertions are controls, not defect tests
- [NIT] ui-sample.sh:664 -- header rewrap churn
- [NIT] ui-sample.sh:800 -- an unreadable log also returns false (behaviour fine)
**Converged** -- no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/tools/ui-sample.sh:805 | BRANCH | no started lines fold failures | FIXED | superseded by #2 |
| 2 | 2 | WARNING | ios/tools/ui-sample.sh:808 | SELF | split pins next try's error line | FIXED | 37c5b98f85 |
| 3 | 3 | WARNING | ios/tools/ui-sample.sh:803 | BRANCH | error-before-failed premise | DEFERRED | XCTest order; safe direction |
| 4 | 3 | WARNING | ios/tools/ui-sample.sh:802 | BRANCH | from-top premise | DEFERRED | safe direction |

### Strengths (across all iterations)
- One try-by-try reader for both callers; the totals copy is gone (1, 2, 3)
- Controls aimed at both directions: never-relaunch and over-relaunch (1, 2, 3)
- Patterns anchored to the test name and its closing quote, so other tests' lines cannot leak in (2, 3)
