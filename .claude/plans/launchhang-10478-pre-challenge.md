---
pre_challenge: true
method: challenge-loop
branch: launchhang-10478
diff_hash: 0a3ab244fb42d5a475125953da5a61980e661326ba4d52db782a1f441cfc542d
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T06:42:16Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round review cap, Splinter's standing usage rule (past 8 only with a BLOCKER). Round 8 found no BLOCKER; its WARNING and NITs are on the follow-up card kosmos#11514.
**Total findings:** 22 actionable (0 BLOCKERs, 19 WARNINGs, 3 CONVENTIONs) plus NITs
**Fixed:** 20 | **Deferred:** 2 (to kosmos#11514) | **Asked (awaiting user):** 0

Every reviewer read only (no builds, no runs on this Mac). After each fix: the relaunch test file run, a mutant per new
rule restoring from a copy (each turned its own arm red), and the helper run against the real 12-13 result bundle of
run 49083655211 (yes for the hung test, no for a passing and a missing test). Final validation: pre-pr PASSED (77 test
files and the gates), hash 0a3ab244fb42.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/ui-sample.sh:697 - a stop under any "Launch" counted, even a later relaunch mid-test --> FIXED (70186e9cd3: only the first step after setup)
- [WARNING] ios/tools/ui-sample.sh:695 - a hang in run 1 and launch failures in run 2 returned false --> FIXED (70186e9cd3: a launch-words-only bundle is consistent)
- [WARNING] ios.ui-sample-relaunch-10478.test.js:324 - fixtures missed in+out, nesting, stopped=2 in=1 --> FIXED (70186e9cd3)
- [WARNING] ios.ui-sample-relaunch-10478.test.js:262 - fake xcrun ignored --path; two-bundle loop untested --> FIXED (70186e9cd3)
- [WARNING] .claude/plans/launchhang-10478.md:29 - plan claimed a real-data test not in the repo --> FIXED (70186e9cd3: stated as a one-off hand check)
- [CONVENTION] ios/tools/ui-sample.sh:722 - stale launch_only comment --> FIXED (70186e9cd3)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 2 of the above
- [WARNING] ios/tools/ui-sample.sh:702 - a stop under "Wait for ... to idle" and two hangs with no timeout counted --> FIXED (c220ec7ff5: direct child of Launch only; a real launch timeout required)
- [WARNING] ios/tools/ui-sample.sh:702-717 - in/out summed across tries --> FIXED (c220ec7ff5: per try)
- [WARNING] ios.ui-sample-relaunch-10478.test.js:83 - fake ignored --test-id --> FIXED (c220ec7ff5)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] ios/tools/ui-sample.sh:706 - background-assertion-only bundle counted as a timeout --> FIXED (7164f6d076: exit 7)
- [WARNING] ios/tools/ui-sample.sh:700 - two allowance messages in one try read red --> FIXED (7164f6d076: named as a conservative read)
- [WARNING] ios/tools/ui-sample.sh:679 - unreadable first bundle decides false --> FIXED (7164f6d076: named as a conservative read)
- [WARNING] ios/tools/ui-sample.sh:712 - a launch in Set Up reads red --> FIXED (7164f6d076: named as a conservative read)
- [CONVENTION] .claude/plans/launchhang-10478.md:15 - plan rule summary behind the code --> FIXED (7164f6d076)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/ui-sample.sh:747 - log error lines unread on the allowance branch --> FIXED (72fcc0f29c: a non-launch error line is a real red)
- [NIT] ios/tools/ui-sample.sh:679 - no time limit on xcresulttool --> DEFERRED to kosmos#11514 (alarm exec would bypass the tests' fake xcrun)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 2 of the above
- [WARNING] ios/tools/ui-sample.sh:733 - comment said per-try pairing, code counts --> FIXED (48437ca321: comment exact)
- [WARNING] ios/tools/ui-sample.sh:686 - accepted risk not stated --> FIXED (48437ca321)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios.ui-sample-relaunch-10478.test.js:337 - "no message" control could not fail for its rule --> FIXED (8415d1bffb)
- [WARNING] ios.ui-sample-relaunch-10478.test.js:336 - "failed check" control could not fail for its rule --> FIXED (8415d1bffb)
- [WARNING] ios.ui-sample-relaunch-10478.test.js:362 - "only one inside" control shadowed by the timeout rule --> FIXED (8415d1bffb)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios.ui-sample-relaunch-10478.test.js:391 - relaunch-bundle failed-check control shadowed by the log check --> FIXED (c470d3c4dc)
- [CONVENTION] ios/tools/ui-sample.sh:692 - no apostrophe guard note on the single-quoted perl --> FIXED (c470d3c4dc)

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/tools/ui-sample.sh:760 - with no relaunch bundle, a failed try with no error line can be labelled APP DID NOT LAUNCH (a label, never a rerun; stays red) --> DEFERRED to kosmos#11514 (8-round cap, not a BLOCKER)
- [NIT] ios/tools/ui-sample.sh:705 - Repetitions nested under "Test Case Run" would turn the feature off (safe) --> kosmos#11514
- [NIT] ios/tools/ui-sample.sh:697 - `$SIG{__DIE__}` without `$^S` --> kosmos#11514
- [NIT] ios/tools/ui-sample.sh:671 - uneven comment wrap

### Outstanding questions (ASKED)
None.

### NITs (non-blocking, across all iterations)
- [NIT] launch_words repeated as a literal in perl (iteration 2) --> fixed, passed in as an argument
- [NIT] unused `$so`, `$a` shadowing sort (iteration 2) --> fixed
- [NIT] xcrun could read the callers' here-document stdin (iteration 2) --> fixed with </dev/null
- [NIT] first-match-only Test Case (iteration 7) --> fixed, every copy judged
- [NIT] eval inside the die handler misleading (iteration 6) --> fixed, eval removed

### Strengths (across all iterations)
- Every unknown path out of launch_hung is false, the safe answer (a real red): unreadable bundles, missing tests, perl dies, unknown exit codes.
- Tests with no allowance stop keep the #10483 rule exactly.
- The fake xcrun matches the script's argument positions and refuses a wrong test id; each control meets every rule but the one it names.
