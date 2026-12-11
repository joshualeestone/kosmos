---
pre_challenge: true
method: challenge-loop
branch: acceptbuild-10704
diff_hash: df1b075ef4f8a5a45f0ded4df88735005b7e1829a9bb40f50c435f253dea61af
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T04:10:24Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 21 (0 BLOCKERs, 10 WARNINGs, 0 CONVENTIONs, 11 NITs)
**Fixed:** 8 actionable plus 9 NITs | **Deferred:** 2 | **Asked (awaiting user):** 0

Validation is focused (Splinter 11-30: no whole-suite local run; CI runs the suite):
- the tests that read check results, the gate or the task page: 250 of 250;
- this card's engine and route tests: 13 of 13; the page count tests: 7 of 7;
- the Swift taskpage suite: PASS 1235/1235 (before the loop; the loop changed no Swift);
- the meta sweep (320 files, 8471 tests): 1 fail, tools.shell-shard-4317, which is the browser-check surface gate on this branch. It passes with the per-check trailers in the proof commit; without them it fails (both arms run).
- Mutant runs: the checkCounts watermark, the non-boolean accept guard and the same-words re-report each fail their test when removed.
- The browser check render-acceptbuild-10704 is queued on the machine queue and not yet run. The PR waits for it.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/tasks.js acceptBuilt and setBuilt — check results kept after an accept let the next run's bare mark pass the done-when gate --> FIXED (6a914c0fb5: buildAcceptedAt, checkCounts)
- [WARNING] engine/tasks.js withoutBuilt — the delivered files go with the mark, unstated --> FIXED (stated in the doc comment and plan decision 6)
- [WARNING] web/index.html accept handler — focus lost when the button hides --> FIXED (focus to tk-back)
- [NIT] web/index.html — the "one human verb" comment --> FIXED
- [NIT] web/index.html — handler comment overstated --> FIXED
- [NIT] server.js — non-boolean accept fell through to a mark --> FIXED (400, test, mutant)
- [NIT] engine/tasks.js — no-op returned task null --> FIXED
- [NIT] browser check — no dark phone pass --> FIXED
- [NIT] browser check — the no-agent note branch was uncovered --> FIXED

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the watermark from iteration 1 met setCheckResult's no-op)
- [WARNING] engine/tasks.js setCheckResult — the same words re-reported after an accept were a no-op, so the check stayed stale --> FIXED (c8f7557670, test with the same words, mutant)
- [NIT] engine/tasks.js — overlong doc line --> FIXED
- [NIT] plan — refusal wording differed from the code --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html tkCheckCount — page counts disagreed with the gate after an accept --> FIXED (5f538b2a87: counted apart and said on the row and line; refusal says why; web.acceptbuild-10704.test.js)
- [WARNING] engine/tasks.js — kept commit reads as the next build's change --> DEFERRED: the card asks to keep the commit; the line is follow-up kosmos#10725
- [WARNING] server.js holder re-sync — the holder reads an accept as not built --> FIXED by follow-up card kosmos#10725 and plan decision 7 (scope)
- [WARNING] ios TaskPageLogic — no iPhone control --> FIXED by follow-up card kosmos#10724 and plan decision 7 (scope)
- [NIT] server.js — notPerson mapped to 400 --> FIXED (403, test)
- [NIT] engine/tasks.js — no test for a report with no time --> FIXED (test)
- [NIT] browser check — scroll only checked after the press --> FIXED
- [NIT] server test — a test name claimed more than it proves --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 (CLI counts, deferred to kosmos#10725 in plan decision 7; the no-time test, which exists in engine/acceptbuild-10704.test.js)
- [NIT] web/index.html — the changed:false message paints from local state before the reload (pjReload repaints)
- [NIT] server.js — a non-screen caller sending a non-boolean accept gets 400 before 403 (harmless)
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/tasks.js:1641 | BRANCH | kept results bypass the done-when gate | FIXED | 6a914c0fb5 |
| 2 | 1 | WARNING | engine/tasks.js:988 | BRANCH | files dropped, unstated | FIXED | 6a914c0fb5 |
| 3 | 1 | WARNING | web/index.html:80777 | BRANCH | focus lost after accept | FIXED | 6a914c0fb5 |
| 4 | 2 | WARNING | engine/tasks.js:2385 | SELF | same-words re-report stayed stale | FIXED | c8f7557670 |
| 5 | 3 | WARNING | engine/tasks.js:170 | BRANCH | page counts disagree with the gate | FIXED | 5f538b2a87 |
| 6 | 3 | WARNING | engine/tasks.js:1666 | BRANCH | kept commit reads as the next build's | DEFERRED | card asks to keep it; kosmos#10725 |
| 7 | 3 | WARNING | server.js:31608 | BRANCH | holder reads accept as not built | FIXED | scoped to kosmos#10725, plan decision 7 |
| 8 | 3 | WARNING | ios/Kosmos/TaskPageLogic.swift:578 | BRANCH | no iPhone control | FIXED | scoped to kosmos#10724, plan decision 7 |
| 9 | 4 | WARNING | tools/windows/kosmos-cli.js:1948 | BRANCH | CLI counts not mirrored | DEFERRED | duplicate of 7/8 scope, kosmos#10725 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] web/index.html — changed:false message before the repaint (iteration 4)
- [NIT] server.js — 400 before 403 for a non-screen non-boolean accept (iteration 4)

### Strengths (across all iterations)
- clearBuilt as a real control in the engine tests, so the keeps can fail (iterations 1, 3)
- one route with a boolean-checked flag, refusals before any write (iterations 1, 3, 4)
- build-accepted words in all three phrase tables, kept out of the progress and agent-only sets (iterations 1 to 4)
- a plan file naming its weakest premise and rejected options (iterations 1 to 4)
