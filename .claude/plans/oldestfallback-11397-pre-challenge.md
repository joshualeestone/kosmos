---
pre_challenge: true
method: challenge-loop
branch: oldestfallback-11397
diff_hash: 5102ded979fb4b4150d45ebbbb1962c50e05133b7d248e1ea32d5f96c94a5b16
validation: focused, local, on the branch rebuilt by hand onto main c268e368ef (tools/pre-pr.sh PASSED on 67d7252201: 67 test files and the gates, 532 tests, 0 fail; ios.ui-sample-oldest-9932.test.js 7/7; the workflow-reading tests 69/69 across 9 files; all four mutants still fail the new test). The full suite runs on the PR's CI.
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-18T09:34:01Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (two on the change, then one on each of two hand resolutions)
**Converged:** yes. The rounds on the resolutions found no blocker or major issue.
**Total actionable findings:** 0 BLOCKER, 0 MAJOR, 4 MINOR, 4 NIT
**Fixed:** 3 MINOR, 4 NIT | **Left, with reasons:** 1 MINOR | **Asked:** 0

Resolved by hand twice: #11440 changed the same header paragraph and the neighbouring test after this branch was cut (15 excused checks became 2), then its follow-up changed them again (2 became 1). Main's lines are kept each time, and this branch's changes are byte-identical to the earlier heads 88d5a84899 and 86e314f308 (63 changed lines).

Controls are four mutants, each failing only the new test:
- 18.6 put back as a fallback;
- the UI step's gate removed;
- a second download with no version;
- the iOS-17-5 runtime check removed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus

Fixed:
- **MINOR:** a download that exits 0 could draw on a newer runtime, so the UI step now requires `iOS-17-5` on the drawn line.
- **NIT:** the test requires exactly one download.
- **NIT:** the header now points at the "drawn:" line.

#### Iteration 2
**Reviewer model:** sonnet

Converged.
- **MINOR, fixed:** the drawn line now goes to the summary first.
- **NIT, fixed:** the wording.
- **MINOR, left and noted in the header:** an image with a runtime older than 17.5 would fail the check.

#### Iteration 3 (the hand resolution)
**Reviewer model:** opus

Converged.
- The diff sets are identical, and nothing of main's is lost.
- No stale comment, and the test passes 7 of 7.
- **NIT, fixed:** a hand-written time in the plan.

#### Iteration 4 (the second hand resolution)
**Reviewer model:** sonnet

The diff sets are identical (63 lines), and nothing of main's is lost. The test passes 7 of 7.
- **MINOR, fixed:** a historical line in the plan that read as current.
