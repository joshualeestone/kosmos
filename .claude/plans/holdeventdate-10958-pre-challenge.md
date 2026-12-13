---
pre_challenge: true
method: challenge-loop
branch: holdeventdate-10958
diff_hash: 4da1af5cabe5e4405c59cdc77b1dea853b1c4e591e87f0f977a6f51cce0f49d2
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T14:23:59Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 21 (1 BLOCKER, 7 WARNINGs, 1 CONVENTION, 12 NITs, plus 1 synthetic validation BLOCKER)
**Fixed:** 13 | **Deferred:** 3 | **Asked (awaiting user):** 0

Validation 1 (baseline, before iteration 1's fixes) failed one test, the #1720 web browser-check gate
(tools.shell-shard-4317 running it): the web/index.html change had no browser-check change. Fixed in iteration 1 by
extending docs/browser-checks/render-holduntil-7184.js (78 checks pass; removing the page's date sentence turns the new
check red in both themes). Validations 2 to 6 each passed 6993 of 7018 (25 skipped, 0 failed).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs (+1 synthetic validation BLOCKER)
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [BLOCKER] engine/holdstale.js:226 - the new-date command (--until alone) replaced the pair and dropped the event --> FIXED (747db64d0a): the command gives --until-event too; for several tasks the line says to add it
- [WARNING] engine/holdstale.js:113 - the record's `met` makes an older iPhone say the event happened; the comment claimed otherwise --> FIXED (747db64d0a): the record carries the date as askAt, never met; engine, web and iPhone renderers read askAt
- [WARNING] engine/holdeventdate-10958.test.js:254 - the again() clause was unasserted --> FIXED (747db64d0a)
- [BLOCKER] initial-validation: #1720 browser-check gate (web/ change with no check) --> FIXED (747db64d0a, aeae9b888e): render-holduntil-7184 covers the pair line, the select, and Save keeping the pair
- [NIT] install/kosmos:9101 - sed missed an escaped quote in the event --> fixed (747db64d0a)
- [NIT] engine/projects.js:4216 - held mark did not say the date passed --> fixed (747db64d0a, with a test)
- [NIT] .claude/plans:17 - page wording quoted wrong --> fixed

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (a code line from iteration 1, fixed as code)
- [WARNING] engine/holdstale.js:231 - stored event words inside a suggested shell command could carry $( ) or a backtick --> FIXED (35f401f5f5): a placeholder, with a test feeding $(date)
- [NIT] engine/holdstale.js:204 - two 80-character caps from different functions
- [NIT] install/kosmos:8738 - --suggest --until untested
- [NIT] ios/Kosmos/TaskPageLogic.swift:1157 - phone and page date helpers differ (as for time holds)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/holdstale.js:20 - header and parking comment said an event hold is never parked --> FIXED (3bc7235e46)
- [NIT] engine/tasks.js:2140 - a pair with a past date got "nothing to wait for" --> fixed (3bc7235e46): "the date to ask again has already passed", pinned by a test
- [NIT] engine/holdstale.js:253 - the older-phone fallback line is also inaccurate --> fixed (comment says so)
- [NIT] engine/projects.js:4217 - "asked again" vs "asked about again" --> fixed
- [NIT] install/kosmos:8321 - help line did not mention the date passing (both CLIs) --> fixed
- [NIT] ios/Kosmos/TaskPageView.swift:1372 - sample-mode holdUntil predates this change; left

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/kosmos-cli.js:2590 - a second --until beside --until-event untested in both CLIs --> FIXED (490263c320): both refuse it (one condition) and send nothing; pinned in both CLI tests, a Windows mutation goes red
- [CONVENTION] docs/browser-checks/render-holduntil-7184.js:204 - confirm the browser-check trailer --> DEFERRED: none is needed; the gate is satisfied by the changed browser check and passed in validations 2 to 6
- [NIT] engine/holdstale.js:107 - owed item's met holds a date for the pair
- [NIT] install/kosmos:9102 - sed depends on key order

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos:9103 - "it asks you again" is false when the holder is not the owner --> FIXED (98ae901c28): "Kosmos asks its owner again", both CLIs and tests
- [NIT] web/index.html:83053 - page line lacked "on" --> fixed (web, iPhone, Swift test, browser check)
- [NIT] engine/tasks.js:2096 - 400 refusals on the pair's date keep time-hold wording; left
- [NIT] ios/Kosmos/TaskPageLogic.swift:1002 - an older phone's form drops the event when its time is changed --> documented in the plan as a known limit
- [NIT] install/kosmos:9102 - key-order dependency --> comment added

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (older iPhone form, iteration 5)
- [WARNING] ios/Kosmos/TaskPageLogic.swift:998 - older iPhone form drops the event --> DEFERRED (duplicate of iteration 5): a shipped app cannot be changed by this PR; recorded in the plan as a known limit
- [NIT] install/kosmos:8737 - loop variables not declared local
- [NIT] install/kosmos:8743 - --until-task with --until and --until-event gets the generic refusal
- [NIT] ios/Kosmos/TaskPageView.swift:1372 - sample-mode preview
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 0 | BLOCKER | initial-validation | BRANCH | #1720 browser-check gate | FIXED | 747db64d0a, aeae9b888e |
| 2 | 1 | BLOCKER | engine/holdstale.js:226 | BRANCH | new-date command dropped the event | FIXED | 747db64d0a |
| 3 | 1 | WARNING | engine/holdstale.js:113 | BRANCH | record met read as event happened | FIXED | 747db64d0a |
| 4 | 1 | WARNING | engine/holdeventdate-10958.test.js:254 | BRANCH | again() unasserted | FIXED | 747db64d0a |
| 5 | 2 | WARNING | engine/holdstale.js:231 | SELF | stored words in a shell command | FIXED | 35f401f5f5 |
| 6 | 3 | WARNING | engine/holdstale.js:20 | BRANCH | stale header comment | FIXED | 3bc7235e46 |
| 7 | 4 | WARNING | tools/windows/kosmos-cli.js:2590 | BRANCH | second --until untested | FIXED | 490263c320 |
| 8 | 4 | CONVENTION | docs/browser-checks/render-holduntil-7184.js:204 | BRANCH | trailer | DEFERRED | gate satisfied by the check |
| 9 | 5 | WARNING | install/kosmos:9103 | BRANCH | "asks you" wrong recipient | FIXED | 98ae901c28 |
| 10 | 6 | WARNING | ios/Kosmos/TaskPageLogic.swift:998 | BRANCH | older phone form | DEFERRED | shipped app; plan records it |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- Two 80-character caps from different functions (iteration 2)
- --suggest --until untested (iteration 2)
- Phone and page date helpers differ, as for time holds (iteration 2)
- iPhone sample-mode holdUntil (iterations 3, 6)
- Owed item's met holds a date for the pair (iteration 4)
- 400 refusals on the pair's date keep time-hold wording (iteration 5)
- Loop variables not local in install/kosmos (iteration 6)
- --until-task with --until and --until-event gets the generic refusal (iteration 6)

### Strengths (across all iterations)
- holdUntilOf checks each part of the pair by calling itself, so no rule is copied (iterations 1 to 6)
- The restate check treats the pair as one unit in both directions (iterations 1, 3, 5)
- The date-passed record never carries met, so no reader says the event happened (iterations 2, 4, 5, 6)
- Every copy (engine, page, iPhone, both CLIs) changed together, with parity fixtures and a browser check (iterations 1, 3, 5)
