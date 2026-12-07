---
pre_challenge: true
method: challenge-loop
branch: wnhl-0852
diff_hash: 2922f0ee06e8989d8d917b9cf3fcad46eda2a7f0fbde7623fb2d0f148e5e1007
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T21:06:14Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (Opus, Sonnet, Opus, Sonnet; each blind)
**Converged:** Yes. Round 4 raised no NEW finding: its two WARNINGs are the plan's named weakest premise (#10402 and #10398 must be on main before the freeze) and the "under 500 MB" figure, which is Splinter's ruling from Mona's measured series (claude-msg 14:45 CST); the rest were NITs already decided in the plan.
**Total findings:** 23 (0 BLOCKER, 9 WARNING, 1 CONVENTION, 13 NIT)
**Fixed:** 9 | **Deferred or decided:** 14 | **Asked (awaiting user):** 0

Final validation (6j) on 578b4b22f9 with a clean tree: PASSED, 4658 tests, typescript stack, hash 2922f0ee06e8. pre-pr PASSED on the same commit (555 test files and the gates). The data change was checked by rebuilding: every round ran tools/whats-new-pool.js build 0.8.52 --offline on a copy of the pool and found web/whats-new.json byte-identical; engine/whatsnew.js problems() returns none.

### Per-Iteration Breakdown
- Iteration 1 (opus): 5 findings. [WARNING] line 196 should be mac-tagged: DECIDED, kept untagged (Linux boards had the bug and only untagged lines show on Linux). [WARNING] #10402 and #10398 open: the plan's weakest premise. [WARNING] line 195 compared a pre-restart read with a post-restart read: FIXED (reworded). [NIT] line 196 undersold the bug: FIXED. [NIT] "downloaded" vs "installed": DECIDED, kept.
- Iteration 2 (sonnet): 7 findings. [WARNING] line 195 promised a number from a short series: FIXED with Splinter's wording, then his measured "under 500 MB". [WARNING] line 196 "certain lengths" vague: FIXED. [WARNING] open PRs: as above. [NIT] line 197 "button to turn them on": FIXED. [NIT] line 198 idle conditions, [NIT] line 199 limits: DECIDED, left out of the text. [NIT] Windows sees line 196: DECIDED as in iteration 1.
- Iteration 3 (opus): 6 findings. [WARNING] open PRs: as above. [WARNING] mac tags filter by the board's platform, so a Mac viewing a Windows or Linux board misses lines 197 and 198: DECIDED, recorded in the plan as an accepted residual (both describe the Mac app and must name it). [CONVENTION] plan line 6 carried the retracted number unmarked: FIXED (marked SUPERSEDED). [NIT] "A computer that grew": FIXED to "A Kosmos that grew". [NIT] line 197 "button" loose in one state: FIXED ("and what to do next"). [NIT] line 199 limits: DECIDED.
- Iteration 4 (sonnet): 5 findings, none NEW. [WARNING] open PRs; [WARNING] the 500 MB figure is one Mac over 40 minutes (the plan says it comes out if Mona's series leaves the band); [NIT] stale numbers in the superseded plan line; [NIT] Windows sees line 196; [NIT] line 198 simplification. All already decided.

### Weakest premise
That #10402 and #10398 are on main before the 0.8.52 freeze. If either misses, its line comes out of the pool and the file is built again before the freeze.
