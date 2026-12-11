---
pre_challenge: true
method: challenge-loop
branch: macrestart-10856
diff_hash: a8c825ab8ea6001c74279c03ee328aa76a6872be0eeef6888241085fcf141fbe
validation: passed (focused: web.macrestart-10856 10 tests and 11 related files, 148 of 148; Meta sign-in page tests 29 of 29; mutants 7 + 5 + 6 + 1, all killed. Stacked on calmreload-4347: rebased onto main and the hash recomputed once #4347 merges. tools/pre-pr.sh runs in the heavy slot after 13:30 before the PR)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T18:35:39Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 blind reviews (Opus, then Sonnet), one reviewer at a time.
**Converged:** Yes. Round 2 raised no BLOCKER; its warnings were taken.

Origin column: not looked up per finding, so every row counts as BRANCH, the fail-safe value.

#### Iteration 1 (Opus)
FIXED in 227e84de5e (and the #9901 fix in eb5d1e3172); details in .claude/plans/macrestart-10856.md.

#### Iteration 2 (Sonnet)
FIXED in the commit after it; converged.

### Final Ledger

| Round | Finding | Outcome |
|---|---|---|
| 1 | [BLOCKER] a focused box, an Undo, a scrolled thread or Settings left open held the window, which waits two hours on a hold: a Mac in daily use never updated | FIXED, the window holds only for updateShowsLoss (recovery code, sign-in code, action running) |
| 1 | [WARNING] typed words in a focused box moved from false to hold | FIXED with the above, pinned false |
| 1 | [WARNING] the What's New test asserted a state the real page cannot reach | FIXED, real-function tests (the #9901 fix) |
| 1 | [NIT] a menu under What's New unchecked | FIXED, updateShowsOver('whatsnew'), tested |
| 1 | [NIT] PBP, PBF, plusOrgLeave clear busy without a finally | KEPT, helpers never throw; a stuck flag means the two-hour question |
| 2 | [WARNING] an expired Meta sign-in code stays drawn and held the window two hours | FIXED, marked data-expired and skipped |
| 2 | [WARNING] no real-function test for typed words under What's New | FIXED |
| 2 | [NIT] other tipModalOpen covers untested beside What's New | FIXED, all six |
| 2 | [NIT] the plan's weakest premise missed the expired code | FIXED |
| 2 | [NIT] the stubbed What's New test still reads as a control | KEPT, labelled; the real tests are the proof |
