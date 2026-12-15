---
pre_challenge: true
method: challenge-loop
branch: qlabel-11183
diff_hash: d80b20e02fcf1735b09f132479ce0cea6dabdf6859540433bc1fad1df3b0bfee
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T22:15:00Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes. Iteration 2 (whole branch) found nothing new to act on.
**Total findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Fixed:** 1 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/projects.js:1126: a fresh `working --project` report ties a screen read to its project (status.js rule 3, #763), so the member counted in needsYou but not needsYouQuestions: a red project pill over a calm row (#5688) --> FIXED (4ac2b2d87e): isOwnQuestion counts askingQuestion; a projects test with the fresh report asserts needsYou 2 and needsYouQuestions 1, and fails under the old predicate (mutant run)
- [NIT] web/index.html stateCopyOf: the "byte-identical to cardStOf" comment no longer held --> FIXED (4ac2b2d87e): one combined predicate, as cardStOf
- [NIT] ios BoardLogic.swift / Android AgentsLogic.kt statusWord: a current Mac sends cardWord, so the word change is for consistency; the pill is what changes

#### Iteration 2 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/status.js askingQuestionOf: a hook needs_you report beside a visible question form reads calm --> DEFERRED: the screen shows one prompt at a time, and while the form is up the PermissionRequest hook's report is about that same AskUserQuestion; a different technical prompt would replace the form on screen, and claudeQuestionMenuUp would be false
- [NIT] cardlabel reasonOf 'question' is the same sentence as a reported question (unhedged in kosmos report show)
- [NIT] the untied projects test depends on the #763 tie rule (it is a premise guard)
- [NIT] keep askingQuestion out of the held checks
**Converged.**

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/projects.js:1126 | BRANCH | tied question-form member counted as Issue | FIXED | 4ac2b2d87e |
| 2 | 2 | WARNING | engine/status.js askingQuestionOf | BRANCH | hook report beside the form reads calm | DEFERRED | one prompt on screen at a time |

### Measured
- Tests: web.question-pill-11183 (9), engine/projects.test (173), fixture-discipline (20), web.approval-pill-6091 (11), cardlabel-5959 (7), web.project-question-6483 (9), web.heldcount-7916 (4), server.statusword-7004 (6), server.todayreason-7030 (10), waitwhy-8991 (5), render-talk-goldencard-2519 (35): all pass.
- Browser check render-needsyou-dealarm-2808 passes, and fails with the page's cardStOf clause removed.
- iOS LogicTests: 3370 of 3370 pass with the new checks. Android AgentsLogicTest runs in CI.
- Mutants, each caught: askingQuestionOf always false; each cardlabel line; the page's stateCopyOf line; the cardStOf clause; the projects member carry; isOwnQuestion's new clause.
- Validation passed at diff hash d80b20e02fcf.

### NITs (non-blocking)
- statusWord on the phones is consistency only while the Mac sends cardWord (iteration 1)
- reasonOf's question sentence is unhedged in kosmos report show (iteration 2)

### Strengths
- A separate field rather than stateReportedBy, so the Recommender and #2808's provenance rule are untouched (both iterations)
- askingQuestionOf requires four facts at once, with a control for each excluded case (both iterations)
