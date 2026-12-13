---
pre_challenge: true
method: challenge-loop
branch: holdevent-10951
diff_hash: 659d3c3060fb1b2c1a35d613396c9d0102af9104b30421cdf8662157ce45a1af
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T01:22:12Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 by the fleet's review-loop usage rule (Splinter: at most 8 rounds unless a BLOCKER is open). No BLOCKER was raised in any round; round 5 had no new finding, and the final-validation reds after it reopened the loop.
**Total findings:** 23 (0 BLOCKERs, 17 WARNINGs, 1 CONVENTION, 5 actioned NITs; further NITs listed below)
**Fixed:** 17 | **Deferred:** 6 (three to follow-up cards #10958, #10959, #10964) | **Asked (awaiting user):** 0

Rebased onto main c72ed0dea4 (conflicts with #9945 in install/kosmos's list one-liner and the #9203 fixture rows, both resolved by keeping both sides); validation on the rebased tree PASSED, 6949 tests, 0 fail, hash c20dc1daf209. CI then found one more expectation (engine/holdscreen-7184.test.js compares the served holdUntil exactly; pre-pr does not run it), now expecting kind; the 6 test files reading holdUntil pass. Before the rebase, final validation (6j) on 82e5426abe: type-check, lint-fix, test:pre-pr (6926 tests, 0 fail), build: PASSED, hash ca0d08727154; subdir audit rc 0. A run before it (on 19add342) failed on two reds the change caused (the #9203 printer-fixture guard and the phone parity suite); both fixed in 03f402f9f7 and recorded under iteration 5.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/tasks.js (hold-set record): an event hold's activity row named no event; the record wrote it as `until`, which both phrase renderers read as a time --> FIXED (0607901688): recorded as `untilEvent`, said as "waiting for <event>"
- [WARNING] engine/projectview.js: a project whose open tasks all wait on events reads as parked --> DEFERRED: a hold with no condition reads the same and holdstale nudges both alike; filed #10959 (Mona Lisa took it)
- [NIT] activity-row test for the event --> done in 0607901688
- [NIT] the CLIs echo the event as typed

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/tasks.js: a `]` in an event ends the agents' held mark early and can forge another mark (holdsOf reads the line's last mark) --> FIXED (d89faf3eca): no bracket of any kind after NFKC, no control or format character
- [WARNING] list rows print the event raw --> FIXED (d89faf3eca), with the bracket refusal
- [WARNING] web/index.html: the Wait-for select showed "Nothing in particular" for an event hold --> FIXED (d89faf3eca): a stored-only "An outside event" option; choosing nothing clears the event and keeps the hold (browser check arm)
- [WARNING] no holdsOf test with an event --> FIXED (d89faf3eca): an event form in projects.holdsof-9187
- [NIT] help line; Windows '' arm; ", and for" joining --> FIXED (d89faf3eca)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (projectview, #10959)
- [WARNING] no test for an invisible format character in an event --> FIXED (c2adea1194)
- [NIT] fixture event wording ("the PR merges") --> FIXED (c2adea1194)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (projectview, #10959)
- [WARNING] engine/projects.js instructions: a hold has one condition, so an event gives up #10496's date to ask again, and agents were never told of --until-event --> FIXED (19add342fa): the instructions name the flag and the choice; an event together with a date DEFERRED to #10958
- [NIT] parentheses refused with a message naming only brackets --> FIXED (19add342fa): the message names parentheses

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (projectview, #10959)
No new actionable findings. The final validation that followed found two reds the change caused:
- [WARNING] cli.task-listmarks-render-9203: the list printers read onHoldUntil.event, which no fixture set --> FIXED (03f402f9f7)
- [WARNING] ios.board-parity-7084: the phone's activity phrase did not know untilEvent --> FIXED (03f402f9f7); the 25 phone suites pass

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/TaskPageLogic.swift: the phone's hold line read the condition from its words, so an event showed nothing, or a task or a time --> FIXED (fe3e6a3703): it reads the stored event, "Waiting for: <event>."; clearing an event on the phone DEFERRED to #10964 (Save keeps it)
- [WARNING] engine/projects.js: the event sat unquoted in the agents' held mark, so a colon could pass for the person's hold --> FIXED (fe3e6a3703): quoted, a " folded to '
- [NIT] Safari shows a hidden <option> --> FIXED (fe3e6a3703): added and removed instead

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the instruction line written in 19add342fa)
**Duplicates of prior findings:** 1 (projectview, #10959)
- [WARNING] engine/projects.js: the instructions said an event hold is never asked about again; the posts nudge still reaches it --> FIXED (fd01cafb46)

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (projectview, #10959)
- [CONVENTION] engine/tasks.js, engine/holdstale.js: doc comments named only task and time --> FIXED (82e5426abe)
- [WARNING] install/kosmos vs tools/windows/kosmos-cli.js: the Mac CLI strips control characters from every value it sends (_task_check_json, before this change), Windows does not, so an event with one is accepted on the Mac and refused on Windows --> DEFERRED: the same split already holds for every field; recorded in the plan

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/tasks.js | BRANCH | event hold's activity row had no event | FIXED | 0607901688 |
| 2 | 1 | WARNING | engine/projectview.js | BRANCH | event holds read as parked | DEFERRED | #10959 |
| 3 | 2 | WARNING | engine/tasks.js | BRANCH | ] in an event forges marks | FIXED | d89faf3eca |
| 4 | 2 | WARNING | engine/tasklist.js | BRANCH | list rows print the event raw | FIXED | d89faf3eca |
| 5 | 2 | WARNING | web/index.html | BRANCH | select shows nothing for an event | FIXED | d89faf3eca |
| 6 | 2 | WARNING | engine/projects.holdsof-9187.test.js | BRANCH | no holdsOf event test | FIXED | d89faf3eca |
| 7 | 3 | WARNING | engine/holdevent-10951.test.js | BRANCH | no Cf arm | FIXED | c2adea1194 |
| 8 | 4 | WARNING | engine/projects.js | BRANCH | event gives up the ask-again date | FIXED | 19add342fa, #10958 |
| 9 | 5 | WARNING | cli.task-listmarks-render-9203.test.js | BRANCH | no event fixture | FIXED | 03f402f9f7 |
| 10 | 5 | WARNING | ios/Kosmos/TaskPageLogic.swift | BRANCH | phone phrase lacked untilEvent | FIXED | 03f402f9f7 |
| 11 | 6 | WARNING | ios/Kosmos/TaskPageLogic.swift | BRANCH | phone hold line guessed from words | FIXED | fe3e6a3703, #10964 |
| 12 | 6 | WARNING | engine/projects.js | BRANCH | event unquoted in held mark | FIXED | fe3e6a3703 |
| 13 | 7 | WARNING | engine/projects.js | SELF | "nobody is asked again" untrue | FIXED | fd01cafb46 |
| 14 | 8 | CONVENTION | engine/tasks.js | BRANCH | doc comments name no event | FIXED | 82e5426abe |
| 15 | 8 | WARNING | install/kosmos | BRANCH | Mac/Windows control-character split | DEFERRED | pre-existing for every field |

### NITs (non-blocking, across all iterations)
- The CLIs echo the event as typed, not as tidied (iterations 1, 3, 4, 8)
- "on hold for <event>" wording in list rows (iteration 8)
- Ps/Pe also covers the low-9 quotation marks, refused as "brackets" (iteration 8)
- A colon-safe quote only in the agents' held mark, not the list rows (iteration 7)
- Sample-mode hold words on the phone are not event-aware (iteration 7)
- A waitForFunction timeout in the browser check is swallowed; the next chk still catches it (iteration 4)
- --until-event help line wider than its neighbours (iteration 6)

### Strengths (across all iterations)
- The event is its own kind end to end (engine, page, phone, both CLIs, activity record), and its words are never read as a task or a time; tests use lookalike events to show it (iterations 6, 7, 8)
- holdstale: an unchecked condition never parks a hold and is never told as met, with a control arm (iterations 3, 4, 8)
- Write-time validation closes the forged-mark vector, with fullwidth and zero-width arms (iterations 6, 7)
- Restating the person's event is no change; a different one is refused 403; both arms tested (iterations 4, 8)
