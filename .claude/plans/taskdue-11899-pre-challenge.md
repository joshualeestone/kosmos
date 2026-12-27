---
pre_challenge: true
method: challenge-loop
branch: taskdue-11899
diff_hash: 7edb1892347e53faeb010aaa141edf5c9ef8f33d5ee7fb2a17d9ba2a96ecef6b
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T17:48:39Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 under the standing usage rule from the PM (Splinter, 10-22 and 10-26,
kept in .claude/rules/must-follow.md: "at most 8 rounds unless a BLOCKER is open"). No BLOCKER was open: iteration 8
found one WARNING and no BLOCKER.
**Total findings (actionable):** 1 BLOCKER, 16 WARNINGs, 0 CONVENTIONs; plus about 30 NITs
**Fixed:** 17 actionable plus most cheap NITs | **Deferred:** 0 actionable | **Asked:** 0

Two commits after the last blind review, said plainly: cdd4c71 (iteration 8's fix: an agent switched off after its
ask is held) and a2ef2b2 (validation 1 was red on one-derivation.test.js #4183: the asked-agent card filter spelled the
exact-name permit by hand; now projects.heldExactly). Neither had a blind round. Each has a test that a mutation reds.

6.0 note: the initial validation was not run through the helper before iteration 1, because full kosmos suites run
only through the machine queue (queued-heavy.sh). The targeted files and their neighbours were green before the loop;
the full pre-PR sequence ran at the end through the queue: run 1 red (#4183, fixed in a2ef2b2), run 2 green
(2225 tests, 2216 pass, 0 fail; audit 0).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above (no loop commit yet)
- [WARNING] server.js route: an ask stored under the project's spelling, not the running agent's name --> FIXED (369e9b5)
- [WARNING] server.js route: --due accepted with --no-reply --> FIXED (369e9b5, refused before recording)
- [WARNING] tests: the sweep's answered wiring untested --> FIXED (369e9b5, askAnswered named, exported, driven by a real reply)
- [NIT] askedWords did not strip quote and backslash --> fixed; [NIT] "a reminder" in the due refusal --> fixed

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 9 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/reminders.js addAsk: a message over 300 characters lost all its words in the ask --> FIXED (8508f30, cut to the limit, surrogate-safe)
- [WARNING] server.js: an agent with no card stored under a spelling nothing matches --> FIXED (8508f30)
- [NIT] built and reviewed rows did not answer an ask --> fixed; [NIT] helpers inserted between a doc and its function --> fixed; [NIT] typed line ran words into "Answer it" --> fixed; [NIT] pasted test header --> fixed; [NIT] no --due help line --> fixed

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/reminders.js sweep doc: said only MAX_PENDING bounds lines --> FIXED (5cfe2bb)
- [WARNING] tests: CLI edge branches (date form, --due twice, --due=, after --) untested --> FIXED (5cfe2bb)
- [WARNING] server.js: a stopped agent refused as if it did not exist --> FIXED (5cfe2bb, key-form names held for the sweep)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js: --due got around the #10598 pair limit --> FIXED (77b5f10)
- [WARNING] server.js: an agent switched off in the project still asked --> FIXED (77b5f10)
- [WARNING] server.js: the delivered line never said the due time --> FIXED (77b5f10, "Answer by <time>")
- [NIT] part-closed did not answer --> fixed; [NIT] stray non-ours cards --> fixed; [NIT] 30-day refusal wording --> fixed

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/reminders.js: answered asks held cap slots for up to 30 days, so one asker could block others --> FIXED (192cb97, per-asker cap 5, answered asks pruned at a cap)
- [NIT] kept lines carried a stale "Answer by" --> fixed

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/reminders.js sweep: asks fired for paused or archived projects --> FIXED (0cc39bf, held or no longer owed)
- [WARNING] engine/reminders.js: the asker's words typed unframed inside a Kosmos line --> FIXED (0cc39bf, quoted, quotes stripped)
- [NIT] no test for closed answering --> fixed

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the sweep doc line, blame 5cfe2bb)
- [WARNING] engine/reminders.js:342 sweep doc claimed the hourly limit counted an ask --> FIXED (7425a15, claim deleted; only the tested caps named)
- [WARNING] server.js: an ask dropped as answered left no trace --> FIXED (7425a15, board log line, askDropLines tested)
- [NIT] plan wording on archived tasks and the "someone" bucket --> fixed in the plan

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js askPlace: an agent switched off after its ask was set still got the line --> FIXED (cdd4c71, held; no blind round after it)
- [NIT] answered asks show in remind list until due or a cap (accepted, in the plan)
- [NIT] tick wiring checked by source pins, not by running the tick (accepted)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.js (route asks) | BRANCH | ask stored under project spelling | FIXED | 369e9b5 |
| 2 | 1 | WARNING | server.js (route due) | BRANCH | --due with --no-reply accepted | FIXED | 369e9b5 |
| 3 | 1 | WARNING | cli.task-message-due-11899.test.js | BRANCH | answered wiring untested | FIXED | 369e9b5 |
| 4 | 2 | BLOCKER | engine/reminders.js (addAsk) | BRANCH | long message lost its words | FIXED | 8508f30 |
| 5 | 2 | WARNING | server.js (route asks) | BRANCH | no-card agent stored unmatched | FIXED | 8508f30 |
| 6 | 3 | WARNING | engine/reminders.js (sweep doc) | BRANCH | doc named only MAX_PENDING | FIXED | 5cfe2bb |
| 7 | 3 | WARNING | cli.task-message-due-11899.test.js | BRANCH | CLI edge branches untested | FIXED | 5cfe2bb |
| 8 | 3 | WARNING | server.js (route asks) | BRANCH | stopped agent refused wrongly | FIXED | 5cfe2bb |
| 9 | 4 | WARNING | server.js (route asks) | BRANCH | pair limit bypass | FIXED | 77b5f10 |
| 10 | 4 | WARNING | server.js (route asks) | BRANCH | switched-off agent asked | FIXED | 77b5f10 |
| 11 | 4 | WARNING | server.js (delivery) | BRANCH | due time not in delivered line | FIXED | 77b5f10 |
| 12 | 5 | WARNING | engine/reminders.js (addAsk) | BRANCH | answered asks hold slots 30 days | FIXED | 192cb97 |
| 13 | 6 | WARNING | engine/reminders.js (sweep) | BRANCH | paused/archived projects nudged | FIXED | 0cc39bf |
| 14 | 6 | WARNING | engine/reminders.js (addAsk) | BRANCH | words unframed in Kosmos line | FIXED | 0cc39bf |
| 15 | 7 | WARNING | engine/reminders.js:342 | SELF | doc claimed hourly limit counted asks | FIXED | 7425a15 (claim deleted) |
| 16 | 7 | WARNING | server.js (sweep tick) | BRANCH | dropped asks left no trace | FIXED | 7425a15 |
| 17 | 8 | WARNING | server.js (askPlace) | BRANCH | switched off after ask still typed | FIXED | cdd4c71 |
| 18 | val | BLOCKER | server.js (route asks) | BRANCH | final-validation: one-derivation #4183 red | FIXED | a2ef2b2 |

### NITs (non-blocking, across all iterations)
- The CLIs accept a narrower date form than dueOf (uppercase T and Z, no space); the board re-checks every value (iterations 1, 3, 6).
- The ask names the project by id, the task line by its name (iteration 5).
- The task guide does not mention --due (iteration 5).
- Callers nobody can identify ask as "someone" and share one per-asker cap (iterations 6, 7; in the plan).
- The answered check runs before the cheap gates in the sweep (iteration 3).
- A row with a corrupt ask is kept as an ordinary reminder (iteration 3).
- Answered asks show in remind list until due or a cap (iterations 2, 8; in the plan).
- The tick's wiring is checked by source pins, not by running the tick (iterations 5, 6, 8).
- The CLIs' "does not know --due yet" line for an older board has no test (iteration 3; in the plan).

### Strengths (across all iterations)
- Builds on the existing reminders store, sweep, gates, retries and remind list rather than a new mechanism (1, 5).
- due is checked whole before anything is recorded; later refusals are said in the answer and leave the message recorded (1 to 8).
- Asks have their own caps and never use up an agent's own reminders (1, 3, 5).
- The two CLIs parse --due identically and are driven against a real board (1, 3, 7, 8).
- Unreadable records fail toward reminding, never toward silently dropping (1, 6, 8).
