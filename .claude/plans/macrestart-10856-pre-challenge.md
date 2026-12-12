---
pre_challenge: true
method: challenge-loop
branch: macrestart-10856
diff_hash: 2d4da9af2302478809aa9e906c5a6fd3eea44cd89deae7c4380f5eba9d2144cf
validation: passed (tools/pre-pr.sh 18:07 CST after the rebase onto main with #4347 merged: 572 test files and the gates, rc 0; focused after the rebase: 59 of 59 across the restart, What's New, reload, connect-restart and calmreload tests plus engine.reachable; earlier, on the #4347 base, 154 of 154 and the wider set 148 of 148; the expired-code mutant killed. Browser-check overrides in a6317ffd81: every flagged token is only read by script; render-reload-toast fixed for a break #4347 left on main (dark/stale failed on main too): passes on this branch and on main with the fix, light and dark; browser-check guards 145 of 145)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-12T01:24:21Z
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
