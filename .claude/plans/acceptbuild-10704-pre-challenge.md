---
pre_challenge: true
method: challenge-loop
branch: acceptbuild-10704
diff_hash: 8eaf5e64c0730293b940a06a8173a52903df2ca4916d9b09f591c9891f3b77a6
validation: passed (tools/pre-pr.sh 19:34 CST 12-11 after the rebase onto main e03ae04b28 (clean, no conflicts): 637 test files and the gates, rc 0; focused after the rebase: its own tests and the guards 66 of 66, the task and repeat family 120 of 120, the iPhone task page logic suite 1241 of 1241)
subdir_audit: passed
timestamp: 2026-12-12T01:35:07Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (rounds 1 to 4 converged once; the browser check then found a phone overflow, so rounds 5 to 8 reviewed the fix and what followed)
**Converged:** Yes (round 8 found nothing new: its three WARNINGs restate deferred items)
**Total findings:** 46 (0 BLOCKERs, 24 WARNINGs, 0 CONVENTIONs, 22 NITs)
**Fixed:** 15 actionable plus most NITs | **Deferred:** 5 | **Asked (awaiting user):** 0

Validation is focused (Splinter 11-30: no whole-suite local run; CI runs the suite):
- tests that read check results, the gate, the task page or acceptBuilt: 261 of 261;
- the meta sweep (321 files, 8474 tests) on round 4's code: 0 fail;
- the Swift taskpage suite: PASS 1235/1235 (no Swift changed after it);
- the browser check render-acceptbuild-10704: run 3 passed 68 of 68 on round 5's code (runs 1 and 2 failed at 390 px and led to the phone fix); run 4 on this code is queued and the PR waits for it;
- the surface gate passes with five per-check trailers (four in 072c7a023f, one in this proof commit); without them it fails (both arms run);
- mutants: the watermark, the non-boolean guard, the same-words re-report, the refusal choice and the time comparison each fail their test when removed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/tasks.js — kept results let the next bare mark pass the done-when gate --> FIXED (6a914c0fb5)
- [WARNING] engine/tasks.js — files dropped, unstated --> FIXED (plan decision 6)
- [WARNING] web/index.html — focus lost after accept --> FIXED (6a914c0fb5)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasks.js setCheckResult — same words after an accept were a no-op --> FIXED (c8f7557670)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html — page counts disagreed with the gate --> FIXED (5f538b2a87)
- [WARNING] engine/tasks.js — kept commit reads as the next build's --> DEFERRED: the card asks to keep it; kosmos#10725
- [WARNING] server.js — holder reads an accept as not built --> DEFERRED: kosmos#10725
- [WARNING] ios TaskPageLogic — no iPhone control --> DEFERRED: kosmos#10724

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** at this point; the browser check then failed at 390 px (fix b3ed343612), so the loop resumed.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 new WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the phone CSS from b3ed343612)
- [WARNING] web/index.html — phone CSS applied to every task page and could squeeze under a long title --> FIXED (7e67b78689, has-accept, min-content, nowrap, long-title browser case)
- [WARNING] engine/tasks.js — a pre-accept replaced report picked the replaced-file refusal --> FIXED (7e67b78689, beforeAcceptOf)
- [NIT] engine/tasks.js — string comparison of times --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/tasks.js — buildAcceptedAt never cleared --> DEFERRED: on purpose, plan decision 6 (cfdda0fa1c)
- [WARNING] web/index.html — other browser checks might assert the note --> DEFERRED: measured, no other check opens a repeating task's head

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 new WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the page's replaced precedence from round 3)
- [WARNING] web/index.html — no still-on-this-page guard after the awaits --> FIXED (44c7d5606f)
- [WARNING] web/index.html — handler and paint tested closed differently --> FIXED (44c7d5606f)
- [WARNING] web/index.html — page let a replaced file win over the accept --> FIXED (44c7d5606f)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 3 (sticky stamp, other surfaces kosmos#10725, closedHow kosmos#10725)
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/tasks.js:1641 | BRANCH | kept results bypass the gate | FIXED | 6a914c0fb5 |
| 2 | 1 | WARNING | engine/tasks.js:988 | BRANCH | files dropped, unstated | FIXED | 6a914c0fb5 |
| 3 | 1 | WARNING | web/index.html:80777 | BRANCH | focus lost after accept | FIXED | 6a914c0fb5 |
| 4 | 2 | WARNING | engine/tasks.js:2385 | SELF | same-words re-report stayed stale | FIXED | c8f7557670 |
| 5 | 3 | WARNING | engine/tasks.js:170 | BRANCH | page counts disagree with the gate | FIXED | 5f538b2a87 |
| 6 | 3 | WARNING | engine/tasks.js:1666 | BRANCH | kept commit reads as the next build's | DEFERRED | card asks to keep it; kosmos#10725 |
| 7 | 3 | WARNING | server.js:31608 | BRANCH | holder reads accept as not built | DEFERRED | kosmos#10725 |
| 8 | 3 | WARNING | ios/Kosmos/TaskPageLogic.swift:578 | BRANCH | no iPhone control | DEFERRED | kosmos#10724 |
| 9 | 5 | WARNING | web/index.html:7065 | SELF | phone CSS on every task page | FIXED | 7e67b78689 |
| 10 | 5 | WARNING | engine/tasks.js:1293 | BRANCH | replaced refusal after an accept | FIXED | 7e67b78689 |
| 11 | 6 | WARNING | engine/tasks.js:1679 | BRANCH | stamp never cleared | DEFERRED | on purpose, plan |
| 12 | 6 | WARNING | web/index.html:79841 | BRANCH | other checks might read the note | DEFERRED | measured: none does |
| 13 | 7 | WARNING | web/index.html:80794 | BRANCH | no still-here guard | FIXED | 44c7d5606f |
| 14 | 7 | WARNING | web/index.html:80801 | BRANCH | closed tested differently | FIXED | 44c7d5606f |
| 15 | 7 | WARNING | web/index.html:77877 | SELF | replaced won over accept on the page | FIXED | 44c7d5606f |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] web/index.html — endsRuns reads closedAt while the button reads progress.closed (iteration 8)
- [NIT] engine/tasks.js — acceptedSaid reads any pre-accept report (iterations 6, 8)
- [NIT] engine/tasks.js — equal-millisecond report and accept read as before (iteration 8)

### Strengths (across all iterations)
- clearBuilt as a real control in the engine tests (all rounds)
- one route with a boolean-checked flag, refusals before any write (all rounds)
- build-accepted words in all three phrase tables (all rounds)
- the plan names its weakest premise and every deferral's card (rounds 3 to 8)
