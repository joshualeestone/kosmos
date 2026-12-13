---
pre_challenge: true
method: challenge-loop
branch: runnits-10979
diff_hash: 20246c9e1b9699b749c6578e00736c33ffdb41152b9288e934b2a2bcf3246b91
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T18:49:43Z
iterations: 9
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9 (7 while stacked on runfile-10979, reviewed against origin/runfile-10979; then 2 after #10985 merged
and this branch was rebased onto main, reviewed against origin/main)
**Converged:** Yes (iteration 7 while stacked; iteration 9 on main)
**Total findings:** 16 (0 BLOCKERs, 12 WARNINGs, 4 CONVENTIONs, NITs listed below)
**Fixed:** 10 | **Deferred:** 5 | **Asked (awaiting user):** 0

The branch was built stacked on PR #10985. When #10985 merged (12-13 12:24 CST, main 13db9146a5) its 10 commits were
squashed into one (originals on origin at 1403bdfadf) and rebased onto main. Main had gained an older-board fallback
line in both CLIs and its test; the resolution keeps both that and this branch's cause sentences (the first review
on main confirmed it). After the rebase: 29 of 29 own tests, render-runfile-10979 passes, validation PASSED on hash
20246c9e1b96, subdir audit rc=0, merges clean onto main f232ebd936.

### Per-Iteration Breakdown

Iterations 1 to 7 (stacked): see the ledger below; models alternated sonnet / opus. Iteration 7 (sonnet) raised only
a duplicate of a deferred finding and converged.

#### Iteration 8 (opus, on main after the rebase)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] .claude/plans/runnits-10979.md:29-33 - the weakest-premise text said only a caller passing its own report time can reach the first-run clock case; a board whose clock is set back after the stamp reaches it through the normal route --> FIXED (commit cd0d13b942)
- [NIT] plan line 3 stale (stacked) --> FIXED in cd0d13b942
- [NIT] the cause is not in the run's history event --> recorded in the plan's "Not done here" (cd0d13b942)
- [NIT] prevRun === at edge; Mac why-glob scope (same as ledger 12)

#### Iteration 9 (sonnet)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Converged** - no new actionable findings.
- [NIT] prevRun >= at for the same-millisecond case; Mac why-glob scope; plan history claims

### Final Ledger

| # | Iter | Model | Cat | File | Origin | Description | Status | Resolution |
|---|------|-------|-----|------|--------|-------------|--------|------------|
| 1 | 1 | sonnet | WARNING | engine/tasks.js | BRANCH | prevRun of 0 treated as none | DEFERRED | pre-existing, a 1970 run cannot occur |
| 2 | 1 | sonnet | WARNING | engine/tasks.js | BRANCH | startAt duplicates since logic | FIXED | 4bbd994f68 |
| 3 | 1 | sonnet | WARNING | plan | BRANCH | weakest premise understated | FIXED | 4bbd994f68 |
| 4 | 1 | sonnet | CONVENTION | engine/taskguide.js | BRANCH | link/hidden claim unverified | DEFERRED | backed by resolveListedFile + #10985 server tests |
| 5 | 2 | opus | WARNING | cli test | SELF | third cause not asserted | FIXED | 26dd41783e |
| 6 | 2 | opus | CONVENTION | engine/tasks.js | SELF | review tags dropped | FIXED | 26dd41783e |
| 7 | 3 | sonnet | WARNING | both CLIs | BRANCH | all three causes printed always | FIXED | 91b1dc332b (why field) |
| 8 | 4 | opus | WARNING | engine test | SELF | why values not pinned | FIXED | 200992c0f7, c467f7577e (order test) |
| 9 | 4 | opus | WARNING | cli test | SELF | start sentence untested | FIXED | 200992c0f7 |
| 10 | 4 | opus | CONVENTION | both CLIs | BRANCH | "its page says so" | DEFERRED | page activity line names the file (web/index.html:81146) |
| 11 | 5 | sonnet | WARNING | engine/tasks.js | SELF | first-run clock check has no skew | FIXED | 112e7f2105 |
| 12 | 5 | sonnet | WARNING | install/kosmos | SELF | why glob not scoped to lastRunFile | DEFERRED | ran answer is one task; existing arms match the same way |
| 13 | 6 | opus | WARNING | both CLIs | SELF | fallback guesses start cause | FIXED | 63c7c4acc1, 7844b3146b (test anchor) |
| 14 | 7 | sonnet | WARNING | install/kosmos | SELF | same as 12 | duplicate of DEFERRED 12 | - |
| 15 | 8 | opus | WARNING | plan | BRANCH | clock case said unreachable through the route | FIXED | cd0d13b942 |
| 16 | 8 | opus | CONVENTION | plan | BRANCH | stale stacked line; cause not in history row | FIXED | cd0d13b942 |

Mutants (all red, all restored): N (startAt>at), O, P (Mac third cause), Q (Mac clock arm), R (engine clock->start),
S (ahead/clock order), U (first-run skew), V (Windows start fallback).

### NITs (non-blocking, across all iterations)
- stale test message, made-start control, plan wording, test list, ahead-first comment, Mac lastRunFile anchor (taken)
- prevRun === at gives a verdict on an empty window (iterations 8, 9; same-millisecond only)
- the Mac why-glob is not scoped to the lastRunFile object (ledger 12; measured, nothing else emits why on a repeating task)

### Strengths (across all iterations)
- The first-run window and its shut guard agree exactly, pinned by a start-inside-the-minute test (iteration 8)
- Each cause is pinned with a control, and "ahead" before "clock" is pinned by a both-hold test (iterations 4, 8, 9)
- Mac and Windows wording is identical, both name no cause for an unknown why, and the older-board line from main is kept (iterations 8, 9)
