---
pre_challenge: true
method: challenge-loop
branch: closewhy-10147
diff_hash: b16960a27ae1ea758fc41c13246174b3d8067569f0c9e68bfb4078c98b46a569
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T23:46:09Z
iterations: 13
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 13
**Converged:** Yes (iteration 13 found no new BLOCKER, WARNING or CONVENTION)
**Total findings:** 17 actionable (0 BLOCKERs, 17 WARNINGs, 0 CONVENTIONs), plus NITs listed below
**Fixed:** 14 | **Deferred:** 3 | **Asked (awaiting user):** 0

Validation: the final gate passed on 5bc7edd13d (3152 node tests pass, 0 fail; validation PASSED hash b16960a27ae1;
subdir audit clean). Three intermediate runs were void, all from my own edits or commits landing while a queued run
started or ran (recorded "branch changed", and once a red in server.test.js #338 that passed alone and was caused by a
file swapped mid-run); each was re-run on the committed head.

Shape of the loop: iterations 1 to 6 hardened advice that told an agent to clear a built mark and close --not-run; each
found another record that clearing erases (a person's mark, a landed commit, delivered files, check reports, a
colleague's note). Iteration 7 replaced that advice with --replaced-by only. Iterations 8 to 12 were prose claims
about what a replaced close counts as (tallies count a built task as done, #8736); each was narrowed or deleted.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/tasks.js:1756-1762 - --not-run on a task already marked built is refused toward a plain close, which reads as done --> FIXED (a4b787cc10; later redesigned in 8643214c28)
- [NIT] engine/projects.js comment said built reads as done --> fixed in a4b787cc10
- [NIT] engine/tasks.test.js loose /never marked built/ --> anchored in a4b787cc10
- [NIT] usage strings lack the new wording

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasks.js:1761 - clear advice over the person's own mark sends the agent into a second refusal --> FIXED (23f2358e8b)
- [WARNING] engine/tasks.js:1764 - landed-commit-only case untested --> DEFERRED: the text claimed no more than the condition covered (superseded by 095d8e6a60)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] cli.task-8734.test.js:282-286 - the met-check arm could not fail (fixture not built) --> FIXED (595c06fb13)
- [WARNING] engine/tasks.js:1761 - over the person's mark the refusal still pointed only at a plain close --> FIXED (595c06fb13)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasks.js:1763-1767 - a closed task could get the clear advice --> DEFERRED: a control showed the advice is only on the open branch; a test pinning it added (11428f50c8)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasks.js:1765 - clear advice offered over a landed commit, which clearing erases --> FIXED (095d8e6a60; also the real project id in the advice)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasks.js:1766 - clear advice over another agent's mark erases their note --> FIXED (0bb556d75a)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/tasks.js:1765-1770 - clear advice over delivered files erases them --> FIXED by redesign (8643214c28): clearing is never advised; only --replaced-by
- [WARNING] engine/tasks.js:1586-1601 - clearing wipes check reports and the built note --> FIXED by the same redesign

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/tasks.js:1759-1762 - comment and plan claimed a replaced close keeps the whole record --> FIXED (2b15339902, claim deleted)
- [WARNING] engine/tasks.js:1759 - a built, unneeded, uncovered task still has no clean close --> DEFERRED: the plan's named weakest premise; agents are taught not to mark such a task built
- [WARNING] cli.task-8734.test.js - the test did not check the task ends closed --> FIXED (2b15339902)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasks.js:1759-1761 - comment, test title and plan said a replaced built task is "not done"; #8736 counts it done in tallies and the digest --> FIXED (dfe9c478cf, claims narrowed; plan says so)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/projects.js:4149 - taught "the board shows it as replaced or not run, not as done" --> FIXED (491acc9892, sentence deleted)

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (the help text predates the branch)
- [WARNING] install/kosmos:7509, tools/windows/kosmos-cli.js:160 - --replaced-by help said "closed, not done" --> FIXED (a353d35a76, "closed as replaced")
- duplicate of iteration 8's deferred no-clean-close gap

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasks.js:1759-1762 - the refusal names --replaced-by without saying a built task still counts as done --> FIXED (5bc7edd13d, clause added and pinned)

#### Iteration 13
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/tasks.js:1756 | BRANCH | built task refused toward plain close | FIXED | a4b787cc10, 8643214c28 |
| 2 | 2 | WARNING | engine/tasks.js:1761 | SELF | clear advice over the person's mark | FIXED | 23f2358e8b |
| 3 | 2 | WARNING | engine/tasks.js:1764 | BRANCH | landed-commit-only case untested | DEFERRED | text claimed no more than covered |
| 4 | 3 | WARNING | cli.task-8734.test.js:282 | SELF | met-check arm could not fail | FIXED | 595c06fb13 |
| 5 | 3 | WARNING | engine/tasks.js:1761 | SELF | person's mark pointed at plain close | FIXED | 595c06fb13 |
| 6 | 4 | WARNING | engine/tasks.js:1763 | SELF | closed task could get advice | DEFERRED | control: unreachable; pinned 11428f50c8 |
| 7 | 5 | WARNING | engine/tasks.js:1765 | SELF | advice over landed commit | FIXED | 095d8e6a60 |
| 8 | 6 | WARNING | engine/tasks.js:1766 | SELF | advice over a colleague's mark | FIXED | 0bb556d75a |
| 9 | 7 | WARNING | engine/tasks.js:1765 | SELF | advice over delivered files | FIXED | 8643214c28 |
| 10 | 7 | WARNING | engine/tasks.js:1586 | BRANCH | clearing wipes reports and note | FIXED | 8643214c28 |
| 11 | 8 | WARNING | engine/tasks.js:1759 | SELF | "keeps the whole record" | FIXED | 2b15339902 |
| 12 | 8 | WARNING | engine/tasks.js:1759 | BRANCH | no clean close for built, unneeded, uncovered | DEFERRED | plan's weakest premise |
| 13 | 8 | WARNING | cli.task-8734.test.js | SELF | not checked closed | FIXED | 2b15339902 |
| 14 | 9 | WARNING | engine/tasks.js:1759 | SELF | "not done" claims | FIXED | dfe9c478cf |
| 15 | 10 | WARNING | engine/projects.js:4149 | SELF | taught "not as done" | FIXED | 491acc9892 |
| 16 | 11 | WARNING | install/kosmos:7509 | BRANCH | help "closed, not done" | FIXED | a353d35a76 |
| 17 | 12 | WARNING | engine/tasks.js:1759 | SELF | refusal silent on tally | FIXED | 5bc7edd13d |

### NITs (non-blocking, across all iterations)
- [NIT] usage one-liners (install/kosmos:7745, kosmos-cli.js:2013) lack "older or newer" and "for example withdrawn" (iterations 1, 13)
- [NIT] the taught sentence is split across two array entries (iterations 2, 4, 6, 8, 12)
- [NIT] the advice hard-codes `kosmos` rather than the shown CLI name; siblings do the same (iterations 3, 4, 5, 6)
- [NIT] help lines are not pinned by a test (iterations 4, 5)
- [NIT] the taught placeholder is <other-number>, the help's <task-number> (iterations 5, 13)
- [NIT] "or with --replaced-by" could read as combining with --not-run; that combination is refused, a retry (iteration 13)
- [NIT] route tests run without an agent token; CLI tests cover the real path (iterations 7, 13)
- [NIT] one test holds several scenarios (iteration 6)

### Strengths (across all iterations)
- Both closing states already existed; the change teaches them rather than adding a third (iterations 1, 3)
- The advice is limited to a refusal caused only by a built mark; met checks, recorded runs and closed tasks get none, each arm tested (iterations 9, 12, 13)
- The test follows the advice end to end for an agent's and the person's mark (iterations 8 to 13)
- Mac and Windows help changed identically (all iterations)
- The plan names its weakest premise and what it leaves out (all iterations)
