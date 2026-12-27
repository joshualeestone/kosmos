---
pre_challenge: true
method: challenge-loop
branch: flakykeep-11890
diff_hash: d0d43984197fe9deac559d663f055b46a3e9d874de9c212378556020b69850fa
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T09:40:48Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 9 (0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 8 NITs)
**Fixed:** 1 WARNING and 3 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: validation-log PASSED (pre-pr: 79 test files and the gates, 624 tests, 623 pass, 1 skipped, 0 fail; hash 2eba8bd7134b). Before the loop: the new test 7/7 (8/8 after iteration 1), its control on main's script refused ("flaky_keep was not found"), the rm control (script without the rm line) failed the new case, the 16 JS test files reading the iOS workflows or ui-sample.sh 122/122, test-ci-ios-route-8993 and test-ui-flaky-words-9726 passed, tools.shell-shard-4317 and tools.node-platform-10135 37/37 after test:shell changed.

### After the rebase onto 464370be50 (Baron's turn, #11888 merged)

The rebase was clean. #11888 changed ui-sample.sh's count line near this branch's hunks, so the diff's context moved and the hash changed. The changed lines did not: a -U0 comparison of the 119 added and removed lines before and after the rebase is identical. The new test passed again, and validation-log PASSED on the rebased head (624 tests, 0 fail, hash d0d43984197f; the audit passed). So this proof is restamped, not reviewed again.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [WARNING] tools/test-ui-flaky-keep-11890.sh:1 - nothing runs the test; test:shell is a hand-written list --> FIXED (4e0f396ae1, added after test-ui-flaky-words-9726.sh)
- [NIT] ios/tools/ui-sample.sh:994 - cp -R without clearing an earlier kept folder --> FIXED (4e0f396ae1, rm -rf "${k:?}" first, plus a test case whose control fails without it)
- [NIT] tools/test-ui-flaky-keep-11890.sh:32 - comment claimed a check that did not exist --> FIXED (4e0f396ae1, claim deleted)
- [NIT] ios/tools/ui-sample.sh:41 - header described only the red case --> FIXED (4e0f396ae1)
- [NIT] ios/tools/ui-sample.sh:986 - TIMED OUT then passed and KILLED ONCE checks keep no bundle (outside the card)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] .github/workflows/ios.yml:866 - the red glob ui-result* also matches the flaky copies (harmless: a job turned red later uploads them too)
- [NIT] ios/tools/ui-sample.sh:988 - bundle size per flaky green run (the plan's named weakest premise; retention 7 days)
- [NIT] ios/tools/ui-sample.sh:667,916 - try1 and launch1 messages could say they are not in the flaky upload

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/test-ui-flaky-keep-11890.sh:1 | BRANCH | test not in test:shell | FIXED | 4e0f396ae1 |

### NITs (non-blocking, across all iterations)
- [NIT] ios/tools/ui-sample.sh:994 - rm before cp (iteration 1), fixed
- [NIT] tools/test-ui-flaky-keep-11890.sh:32 - unchecked claim in a comment (iteration 1), fixed
- [NIT] ios/tools/ui-sample.sh:41 - header (iteration 1), fixed
- [NIT] ios/tools/ui-sample.sh:986 - TIMED OUT and KILLED ONCE cases keep no bundle (iteration 1)
- [NIT] .github/workflows/ios.yml:866 - red glob overlap (iteration 2)
- [NIT] ios/tools/ui-sample.sh:988 - bundle size (iteration 2)
- [NIT] ios/tools/ui-sample.sh:667,916 - try1/launch1 messages (iteration 2)

### Strengths (across all iterations)
- success() is the right condition; continue-on-error plus if-no-files-found: ignore keep a run with nothing to keep green (iteration 1)
- the wildcard path keeps each .xcresult folder named in the zip; artifact names cannot collide (iteration 1)
- flaky_keep is safe under set -u, runs after the PASS line, always returns 0 (iterations 1, 2)
- the test lifts the real function, checks the green path calls it, and its checks can fail (iterations 1, 2)
