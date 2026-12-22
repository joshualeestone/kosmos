---
pre_challenge: true
method: challenge-loop
branch: tasklimits-11743
diff_hash: bb93f387165af1352b8f59176d2c8f23d1c0eb655ca5066c839e942bc56e91ea
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T23:48:03Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes (iteration 7 raised no new BLOCKER, WARNING or CONVENTION; its one WARNING repeats the iteration 5 trade-off, decided and recorded in the plan)
**Total findings:** 22 (1 BLOCKER, 7 WARNINGs, 0 CONVENTIONs, 14 NITs)
**Fixed:** 6 | **Deferred:** 2 (the decided trade-off, and the one-state test note recorded in the plan) | **Asked (awaiting user):** 0

Validation (validation-log helper) PASSED at hash bb93f387165a on the final head aa63d01bcc; subdir CLAUDE.md audit rc 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above (ITER_COMMITS was empty)
- [BLOCKER] engine/tasks.js:2545 - setDoneWhenCheck validates one check as a one-item list, so editing check 3 named "(check 1)" --> FIXED (016dc28f73: doneWhenProblem takes the first check's number; test for checks 3 and 2, control measured failing on that case only)
- [WARNING] engine/tasks.js:93 - comment claimed the place is counted "as the checks were given", false for the edit path --> FIXED (016dc28f73)
- [WARNING] engine/tasklist.statewords-11743.test.js:37 - one-state subtest passes on main --> DEFERRED: kept as a regression pin, stated in the plan
- [NIT] engine/tasklist.js:341 - string round-trip through moreLabels (fixed in iteration 6)
- [NIT] engine/tasklist.js:372 - every-list first word no longer the footer group (became iteration 5's WARNING)
- [NIT] engine/projects.js:3956 - count is after cleaning, `[...one].length` twice
- [NIT] engine/tasks.js:109 - done-when counts UTF-16 units, role counts characters (predates the branch)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (range citation, BRANCH by rule)
- [WARNING] engine/tasklist.js:340-345 - comment and test title claimed a one-state list keeps its own word first; the code sorts every word --> FIXED (23056d2f2c: claim deleted, comment trimmed, test retitled; the plan says why the output still holds)
- [NIT] engine/tasklist.js:335 - comment too long (fixed in 23056d2f2c)
- [NIT] engine/projects.js:3955 - count after cleaning
- [NIT] engine/tasks.js:111 - UTF-16 vs character counting

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above (the cited usage lines predate the loop)
- [WARNING] install/kosmos:9262, tools/windows/kosmos-cli.js:3324 - task done-when usage names no limit --> FIXED (7f44c2dcfc: "each check: up to 200 characters, one line" on both CLIs; limits-10148 row tied to DONE_CHECK_MAX, control against main's Mac CLI fails)
- [NIT] engine/limits-10148.test.js:53 - wrong edit command form in comment and plan (fixed in 7f44c2dcfc)
- [NIT] engine/projects.js:3955 - comment claimed counting matches the task refusals (claim deleted in 7f44c2dcfc)
- [NIT] engine/tasks.js:2547 - length checked before "is there a check N" (order predates the branch)
- [NIT] engine/projects.js:3956 - wording hand-copied rather than wasLong
- [NIT] engine/tasklist.js:338 - string round-trip

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (the cited listing lines predate the loop)
- [WARNING] install/kosmos:9114, tools/windows/kosmos-cli.js:185 - the `kosmos task` help listing's done-when line names no limit --> FIXED (771274a2ff: "(each check: up to 200 characters)" on both; own limits-10148 row, control with the previous Windows listing fails)
- [NIT] engine/projects.js:3956 - `[...one].length` twice
- [NIT] engine/tasklist.js:338 - string round-trip
- [NIT] plan - one-state note

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (engine/tasklist.js:377 blames to the branch's first commit 73ff02ea82, not a loop fix; install/kosmos:9077 predates the branch)
- [WARNING] engine/tasklist.js:377 - on --state every a row's first word no longer names its footer group --> DEFERRED as a decided trade-off: #11743 asks for one fixed order; recorded in the plan with what was rejected (a group column) and what would change it
- [WARNING] install/kosmos:9077, tools/windows/kosmos-cli.js:148 - help still said "each row naming its own" --> FIXED (313c3e89ab: "each row naming its states" on both; the code comment no longer says a row names its group)
- [NIT] engine/tasklist.js:340 - string round-trip
- [NIT] engine/tasklist.js:337 - --blocked reads "blocked, built" while every reads "built, held"
- [NIT] install/kosmos:9271 - the CLI refuses an empty check locally without "(check N)" (out of both cards)
- [NIT] engine/tasklist.statewords-11743.test.js:37 - one-state case passes on main

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (range citation, BRANCH by rule)
**Duplicates of prior findings:** 1 (the iteration 5 trade-off, DEFERRED)
- [WARNING] engine/tasklist.js:339-342 - rowStateWords re-splits moreLabels' joined string --> FIXED (aa63d01bcc: moreLabels returns its list; its only caller uses it directly)
- [NIT] engine/tasks.js:89 - defensive `first` guard
- [NIT] engine/projects.js:3955 - `[...one].length` twice
- [NIT] engine/tasks.js:94 - "(check N)" on a single-check list (intended)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the iteration 5 trade-off, DEFERRED; a script matching "#N  held" is the same consequence)
- [NIT] engine/limits-10148.test.js:130 - done-when usage not in COPIES (each CLI defines it once today)
- [NIT] install/kosmos:9114 - listing says "up to 200 characters", usage adds "one line"
- [NIT] engine/tasklist.statewords-11743.test.js:28 - the group-built half of the order test passes on main too; the held-group half fails on main in both orders
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/tasks.js:2545 | BRANCH | single-check edit named check 1 | FIXED | 016dc28f73 |
| 2 | 1 | WARNING | engine/tasks.js:93 | BRANCH | comment's "as given" claim false for the edit path | FIXED | 016dc28f73 |
| 3 | 1 | WARNING | engine/tasklist.statewords-11743.test.js:37 | BRANCH | one-state subtest passes on main | DEFERRED | regression pin, stated in the plan |
| 4 | 2 | WARNING | engine/tasklist.js:340-345 | BRANCH | unguarded own-word-first claim | FIXED | 23056d2f2c |
| 5 | 3 | WARNING | install/kosmos:9262 | BRANCH | done-when usage names no limit | FIXED | 7f44c2dcfc |
| 6 | 4 | WARNING | install/kosmos:9114 | BRANCH | help listing names no done-when limit | FIXED | 771274a2ff |
| 7 | 5 | WARNING | engine/tasklist.js:377 | BRANCH | every-list first word no longer the footer group | DEFERRED | decided trade-off, in the plan |
| 8 | 5 | WARNING | install/kosmos:9077 | BRANCH | --state every help over-promised | FIXED | 313c3e89ab |
| 9 | 6 | WARNING | engine/tasklist.js:339-342 | BRANCH | string round-trip through moreLabels | FIXED | aa63d01bcc |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- Done-when checks count UTF-16 units while a role counts characters (predates the branch; neither card asks).
- The role's "this one was N" counts after invisible characters are removed, the same as the limit.
- `[...one].length` is computed twice in cleanRoleHere.
- A check's length is refused before "there is no check N" on the edit path (order predates the branch).
- Both CLIs refuse an empty check locally without "(check N)".
- The done-when usage is not in limits-10148's COPIES list; each CLI defines it once today.
- The listing says "up to 200 characters"; the usage adds "one line".

### Strengths (across all iterations)
- The rule's opening words are unchanged, so the web New task form, the iPhone New task logic and its test, and the board's role passthrough all still match (iterations 1 to 7).
- Every new test was run against a control that fails on the case it covers (iterations 1, 3, 4).
- Both CLIs print rows through engine/tasklist.js, so one change covers Mac and Windows (iterations 3, 6, 7).
- The emoji role test tells characters from UTF-16 units (iterations 1, 3).
- The plan names its weakest premise and the trade-off it decided (iterations 4, 6, 7).
