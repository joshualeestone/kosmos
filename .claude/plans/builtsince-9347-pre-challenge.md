---
pre_challenge: true
method: challenge-loop
branch: builtsince-9347
diff_hash: 01030efb2e062e57b752e156594f209f4d1667c6dfb8010d579db106ac57e6a1
validation: failed (one contention red in tools/test-queued-heavy-4977.sh, green alone 224/224; see below)
subdir_audit: passed
timestamp: 2026-11-29T01:45:44Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes (iteration 5 raised NITs only)
**Total findings:** 12 actionable (1 BLOCKER, 8 WARNINGs, 0 CONVENTIONs beyond the plan check) plus NITs
**Fixed:** 6 | **Deferred:** 6 | **Asked (awaiting user):** 0

Validation, stated as it ran: per-iteration focused tests (the files that assert on the built row: engine/tasklist.*,
server.builtwaiting-8934, server.tasks-builtseen-7875, server.tasks-mine-built-9177, cli.task-list-*,
cli.task-listmarks-*), green each round (65, 74, 81, 37 tests). One full validation at convergence, through
queued-heavy on this Mac, 17:51-19:33 CST: node 31,491 pass / 0 fail / 593 skipped; shell shards 1, 3, 4 all
passed; shard 2 red on ONE arm of tools/test-queued-heavy-4977.sh (#9139, two queued turns 4 s out of order:
"turns at 19:29:43 and 19:29:39"), 223 OK, 1 BAD. That file does not touch engine/tasklist.js. Rerun alone at
19:4x: 224 OK, the same #9139 arm OK, rc 0. Read as contention on a loaded Mac, not this change. The subdir
audit passed (rc 0). PR CI runs the full suite again.

Red check: with engine/tasklist.js reverted to origin/main, the new and updated tests failed 7 of 21; restored, green.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] server.builtwaiting-8934.test.js:242 - its --all built-row assertions were not updated and failed --> FIXED (e0ec4c63fc): exact minute asserted; every test naming the wording (17 files, 223 tests) run, only this one was red
- [WARNING] engine/tasklist.js:74 - builtWaitWords sat between compactLines and its JSDoc --> FIXED (e0ec4c63fc)
- [NIT] one-project vs --all rows differ on an unreadable builtAt (comment it) --> addressed later
- [NIT] unstamp copied into three CLI tests
- [NIT] "since" twice on one row

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above (builtWaitWords, written in iteration 1's commit range)
- [WARNING] engine/tasklist.js:101 - builtWaitWords called all of waitsWords, so hold / foreign-mark words could leak into a one-project row --> FIXED (d6082c381c): builtWaitPhrase shared, tests for onHold and builtForCaller
- [WARNING] engine/tasklist.js:98 - builtAt parsed twice, indirect gate --> FIXED (d6082c381c) by the same refactor
- [NIT] plan file misdescribed which tests use unstamp --> FIXED (d6082c381c)
- [NIT] unstamp duplicated; 15-minute window could flake

#### Iteration 3
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasklist.builtsince-9347.test.js:33 - the test locked in "waits on a review" for builtForCaller false, the wording #9177 removed --> FIXED (41657fc882): builtWaitWords prints nothing for it, test and plan corrected
- [NIT] engine/tasklist.js:8 - file header did not mention the new words --> FIXED (41657fc882)
- [NIT] the two views differ on an unreadable builtAt; [NIT] unstamp duplicated

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tasklist.js:103 - the two views' different gate is not explained --> FIXED (8f89e8d694): the comment says they differ on purpose and the test pins both (raised as a NIT in iterations 1-3)
- [WARNING] engine/tasklist.js:90 - a 'person' mark reads "waits on the person since T  (not seen by the person since built)" --> DEFERRED: both clauses are true and say different things (what it waits on, whether it was seen); no consumer parses the row
- [WARNING] cli.task-list-*.test.js - unstamp duplicated; 15-minute window could flake on a loaded Mac --> FIXED in part (8f89e8d694): window widened to 60 minutes; DEFERRED the shared helper (test isolation; three copies of six lines)
- [NIT] builtSinceWords exported for tests only; [NIT] commit subjects use --

#### Iteration 5
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 2 (the views' difference, now commented; unstamp)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | server.builtwaiting-8934.test.js:242 | BRANCH | stale built-row assertions | FIXED | e0ec4c63fc |
| 2 | 1 | WARNING | engine/tasklist.js:74 | SELF | helper split a JSDoc from its function | FIXED | e0ec4c63fc |
| 3 | 2 | WARNING | engine/tasklist.js:101 | SELF | full waitsWords on a one-project row | FIXED | d6082c381c |
| 4 | 2 | WARNING | engine/tasklist.js:98 | SELF | builtAt parsed twice | FIXED | d6082c381c |
| 5 | 3 | WARNING | engine/tasklist.builtsince-9347.test.js:33 | SELF | test enshrined #9177's removed wording | FIXED | 41657fc882 |
| 6 | 4 | WARNING | engine/tasklist.js:103 | SELF | views' difference unexplained | FIXED | 8f89e8d694 |
| 7 | 4 | WARNING | engine/tasklist.js:90 | BRANCH | "the person" twice on a person mark | DEFERRED | both clauses true, no parser |
| 8 | 4 | WARNING | cli.task-list-*.test.js:37 | SELF | unstamp duplicated / 15-min window | FIXED in part | 8f89e8d694 (60 min); copies kept |

### NITs (non-blocking, across all iterations)
- unstamp copied into three CLI test files (iterations 1-5)
- "since" appears twice on a built row (iteration 1)
- builtSinceWords exported only for its test (iteration 4)
- next-8576's two regex checks could pin the exact minute (iteration 5)
- whenWords uses plain Date.parse, so an impossible date rolls over; existing behaviour (iteration 5)
- the long grouped list still says only [built]; matches the card (iteration 5)

### Strengths (across all iterations)
- One renderer for both CLIs (Mac via `node tasklist.js`, Windows by require), so they cannot print differently (1, 3, 5)
- builtWaitPhrase is shared by both list forms, so they cannot disagree on what a mark waits on (3, 5)
- Time-zone-safe fixtures with a CONTROL on the local minute; unreadable builtAt values all covered (2, 4, 5)
- The real-board CLI tests check the board's own minute is from this run before comparing exactly (1, 3)
- The plan measured the card before building and names its weakest premise (1, 2)
