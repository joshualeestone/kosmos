---
pre_challenge: true
method: challenge-loop
branch: launchhang2-11514
diff_hash: 00950e9daf58e3a0dee36da55a454dd83965646bcfe9d356b7cc4220595831e7
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T11:59:38Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round review cap (Splinter's standing rule of 2026-10-22: past 8 only with a BLOCKER). Round 8 raised no BLOCKER; its three WARNINGs were fixed in 0a1405862f, and the leftovers are on kosmos#11523.
**Total findings:** 13 WARNINGs, 0 BLOCKERs, 0 CONVENTIONs, plus NITs listed below
**Fixed:** 11 | **Deferred:** 1 (not reproduced) | **Asked (awaiting user):** 0

Final validation (validation_log_run_or_skip, run through queued-heavy at 05:57 CST on HEAD 0a1405862f): PASSED, pre-pr 77 test files and the gates; subdir audit rc 0. The 11 test files that read ios/tools/ui-sample.sh: 82 of 82 pass.

Self-generated counts below were not taken with the blame lookup; they are recorded as unknown rather than estimated.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** unknown (ITER_COMMITS empty, so 0 by construction)
- [WARNING] ios/tools/ui-sample.sh launch_only: comparing totals lets an allowance-stopped try cover a crashed try --> FIXED (d2223fca6c, per-try awk)
- [NIT] with_limit: inherited traps in the watchdog --> no change (bash resets traps in a subshell)
- [NIT] test fake: exec sleep --> FIXED (d2223fca6c)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** unknown
- [WARNING] ui-sample.sh perl walk: a nested failed node with no tries was skipped --> FIXED (b4fcc1babe)
- [WARNING] ios.ui-sample-relaunch-10478.test.js test 10 flaked once for the reviewer --> NOT REPRODUCED in 30 runs (6 serial, 24 parallel); watch CI
- [NIT] UI_SAMPLE_XCRESULT_LIMIT "00"; plan wording; watchdog pid --> FIXED (b4fcc1babe)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** unknown
- [WARNING] ui-sample.sh: comment and missing test for a failed node holding only messages --> FIXED (d9e5aff11c)
- [NIT] slice fixture assert --> FIXED (d9e5aff11c); [NIT] with_limit race --> no change

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** unknown
- [WARNING] test file: item 3 test lacked MAC_ONLY (perl) --> FIXED (3416526009)
- [NIT] watchdog comment claim; per-try check gated on the mark alone; LIMIT 3 s and a 15 s bound; activities-only hang test; header mention --> all FIXED (3416526009, 98ac791a6e)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** unknown
- [WARNING] ui-sample.sh launch_hung: a hung read cost the limit once per red test --> FIXED (18abafb617, remembered for the run, reads counted in a test)
- [WARNING] ui-sample.sh perl walk: failed-node rule also caught a test run once --> FIXED (18abafb617, only where tries were found)
- [NIT] awk anchored at column 1 --> FIXED (unanchored); [NIT] watchdog wording --> FIXED; [NIT] plan's mutant claim --> FIXED (evidence goes in the PR body)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** unknown
- [WARNING] ui-sample.sh launch_only: the per-try check ran only for allowance stops --> FIXED (c89f39c8a9, moved above the branch, new no-allowance test)
- [NIT] flag name claims a timeout --> FIXED (xcresult_gave_up); [NIT] killed try not stated --> FIXED (comment); [NIT] 15 s bound tied to the fake's 20 s --> FIXED (comment)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** unknown
- [WARNING] ui-sample.sh: bundles skipped for the rest of the run with no line saying so --> FIXED (3eac41cc21, said once, asserted once)
- [NIT] "anywhere below" overstated (no tries inside a try) --> FIXED; [NIT] with_limit race, stderr notice, test margin --> no change

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** unknown
- [WARNING] test file nest(): Test Case Run had no result, so the !$k guard was never exercised --> FIXED (0a1405862f)
- [WARNING] test file: allowed side of the loose-message rule untested --> FIXED (0a1405862f, LAUNCH and HANG beside tries)
- [WARNING] ui-sample.sh: gave-up flag not checked between bundles --> FIXED (0a1405862f, test counts the reads, with a control)
- [NIT] "signal" wording for status 128 or more --> FIXED
- [NIT] first run's relaunch decision still compares totals --> follow-up kosmos#11523
- [NIT] short rewrapped comment line; pid-reuse window --> follow-up kosmos#11523

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/tools/ui-sample.sh launch_only | BRANCH | totals let a stopped try cover a crash | FIXED | d2223fca6c |
| 2 | 2 | WARNING | ios/tools/ui-sample.sh perl walk | BRANCH | nested failed node skipped | FIXED | b4fcc1babe |
| 3 | 2 | WARNING | ios.ui-sample-relaunch-10478.test.js test 10 | BRANCH | one flake seen by reviewer | DEFERRED | not reproduced in 30 runs; watch CI |
| 4 | 3 | WARNING | ios/tools/ui-sample.sh perl walk | BRANCH | failed node holding only messages untested | FIXED | d9e5aff11c |
| 5 | 4 | WARNING | ios.ui-sample-relaunch-10478.test.js item 3 | BRANCH | no MAC_ONLY on a perl test | FIXED | 3416526009 |
| 6 | 5 | WARNING | ios/tools/ui-sample.sh launch_hung | BRANCH | limit paid once per red test | FIXED | 18abafb617 |
| 7 | 5 | WARNING | ios/tools/ui-sample.sh perl walk | BRANCH | failed-node rule too broad | FIXED | 18abafb617 |
| 8 | 6 | WARNING | ios/tools/ui-sample.sh launch_only | BRANCH | per-try check only for allowance stops | FIXED | c89f39c8a9 |
| 9 | 7 | WARNING | ios/tools/ui-sample.sh xcresult_gave_up | BRANCH | silent skip of bundles | FIXED | 3eac41cc21 |
| 10 | 8 | WARNING | ios.ui-sample-relaunch-10478.test.js nest() | BRANCH | !$k guard unexercised | FIXED | 0a1405862f |
| 11 | 8 | WARNING | ios.ui-sample-relaunch-10478.test.js item 2 | BRANCH | allowed loose messages untested | FIXED | 0a1405862f |
| 12 | 8 | WARNING | ios/tools/ui-sample.sh launch_hung loop | BRANCH | gave-up not checked between bundles | FIXED | 0a1405862f |

Origin is BRANCH for every row because the blame lookup was not run; that is the field's fail-safe value.

### Mutants (each undoes one change; each turned only its intended test red, tree clean after)
M1 item 1 check removed -> 14; M2 walk not descending -> 15; M3 old die handler -> 16; M4 no limit on tests read -> 17; M5 loose-message rule ignored -> 10, 15; M6 allowance pattern never matches -> 14; M7 said sticky across tries -> 14; M8 per-try rule removed -> 14; M9 failed-node exit removed -> 15; M10 no limit on activities read -> 17; M11 gate back on no bundle -> 14; M12 no remembered timeout -> 17; M13 lost rule removed -> 15; M14 lost rule for one-try tests -> 13; M15 per-try check behind allowance -> 14; M16 no gave-up check between bundles -> 17; M17 !$k dropped -> 15; M18 every loose message refused -> 15.

### Outstanding questions (ASKED)
None.

### NITs left (kosmos#11523)
- [NIT] ui-sample.sh launch_only: the first run's relaunch decision compares whole-log totals (costs at most one extra run) (iteration 8)
- [NIT] ui-sample.sh with_limit: pid-reuse window at the limit (iterations 4, 7, 8)
- [NIT] ui-sample.sh: short line left by a comment rewrap (iteration 8)

### Strengths (across all iterations)
- with_limit is bash 3.2 safe, keeps the shell-function xcrun under test, and fails toward the safe answer (iterations 5, 6, 8)
- the $^S die handler is tested in both directions with the old handler as a control (iterations 6, 7, 8)
- every item has a control that can come out the other way (iterations 5 to 8)
