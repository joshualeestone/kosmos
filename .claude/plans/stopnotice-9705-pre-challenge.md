---
pre_challenge: true
method: challenge-loop
branch: stopnotice-9705
diff_hash: 7003db46d684f6424a33c4ca09f7cb3b8c07e9553082027eeb2a11f3b848c02b
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T23:26:46Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 rounds plus a final whole-branch read (9 blind reviewers in all).
**Converged:** No. Stopped after iteration 8 under the standing review-usage rule from the person this agent reports to (Splinter, 2026-10-22, restated 2026-10-26 m510): "A review loop stops at 8 rounds unless a BLOCKER is still open. Past 8, WARNINGs go to a follow-up card, not another round." No BLOCKER was raised in any iteration. Iteration 8's one regression was reverted, which changed the code after that read, so the rule's addendum (m642: the last round reads the whole branch with nothing settled) required one more whole-branch read of the final code: iteration 9, which also found no BLOCKER. Its WARNINGs, and the rest of iteration 8's, are on follow-up card #9737.
**Final validation (6j):** passed on HEAD 1549ab26c5, clean tree, 17:26 CST: tools/pre-pr.sh rc=0 (104 test files and its gates; 1714 pass, 0 fail, 7 skipped; both new test files ran, 66 tests). Also run by hand: the nine suites that load engine/phonenotify.js, all pass.
**Total findings:** 0 BLOCKERs across all iterations.
**Asked (awaiting user):** 0
**Reviewer models:** opus and sonnet alternating (1 opus, 2 sonnet, 3 opus, 4 sonnet, 5 opus, 6 sonnet, 7 opus, 8 sonnet, 9 opus).

### Per-Iteration Breakdown

#### Iteration 1 (opus)
**New findings:** 0 BLOCKER, 5 WARNING, 4 NIT
- [WARNING] a failed folder read counted as a stop --> FIXED: presenceByName({detail}) throws, the tick skips
- [WARNING] a name left out of a reading was read as gone --> FIXED: undecided is null and decides nothing
- [WARNING] a start that brought nothing back went unsaid --> FIXED: 90 s comeback watch
- [WARNING] the 180 s disruption window excused a later stop --> FIXED: came-back rule
- [WARNING] schtasks calls blocked the board's thread --> FIXED: taskEnabledAsync / startAsync
- [NIT] causes in words; needsyouack; say when the phone could not be told; stronger pins --> FIXED

#### Iteration 2 (sonnet)
**New findings:** 0 BLOCKER, 3 WARNING, 5 NIT
- [WARNING] an unknown task or failed start dropped the name for good --> FIXED: retried
- [WARNING] removing signal listeners at the first stop let a second signal kill the process mid-cleanup --> FIXED: listeners stay
- [WARNING] came-back by time could take an old supervisor as the return --> FIXED: by supervisor pid
- [NIT] comeback window from when the start returned --> FIXED; others recorded in the plan

#### Iteration 3 (opus)
**New findings:** 0 BLOCKER, 2 WARNING, 5 NIT, 1 CONVENTION
- [WARNING] (measured) retries spent the start budget: a 45 s stall read "started 3 times and keeps stopping" --> FIXED: own count, growing waits, only real starts count
- [WARNING] nothing forced the exit after a signal --> FIXED: exit backstop, as host-gone
- [NIT] one time per stop; phone id shape; test listener cleanup --> FIXED
- [CONVENTION] stale Tests section in the plan --> FIXED

#### Iteration 4 (sonnet)
**New findings:** 0 BLOCKER, 4 WARNING, 3 NIT
- [WARNING] board up mid-change, and a supervisor dying during a change, fooled the pid rule --> FIXED: unknown start at first reading; look again when the change is over
- [WARNING] an undecided presence was silent forever --> FIXED: said after 20 readings
- [WARNING] agents down when the board starts --> DEFERRED: logon trigger's (plan, #9737)
- [WARNING] other Kosmos flows ending agents --> CHECKED, nothing to change

#### Iteration 5 (opus, 11-sequence probe)
**New findings:** 0 BLOCKER, 4 WARNING (measured), 6 NIT
- [WARNING] a person's stop after our start sent a false not-back notice --> FIXED: not-back reads the task and change
- [WARNING] mid-change fix failed when the first reading was undecided --> FIXED: came back needs a seen arrival
- [WARNING] undecided ended in one log line --> FIXED: reads the task, tells the person
- [WARNING] undecided readings after a start reported not back --> FIXED: they hold the deadline
- [NIT] wording, first-down time, tick length, pid boundary and slow-start tests --> FIXED

#### Iteration 6 (sonnet, probe)
**New findings:** 0 BLOCKER, 3 WARNING, 3 NIT
- [WARNING] (measured) repeated changes ended in "nothing to do" with the agent down --> FIXED: told after 4 looks
- [WARNING] a change after our start excused not-back for good --> FIXED: rechecked
- [WARNING] (measured) "in a row" untrue --> FIXED: a down reading resets the count
- [NIT] one phone id per capped stop --> FIXED

#### Iteration 7 (opus, whole branch, 200,000-tick fuzz)
**New findings:** 0 BLOCKER, 4 WARNING, 4 NIT
- [WARNING] (measured) an arrival dated a tick late let the board start an agent during a person's restart --> FIXED: dated at the last down reading
- [WARNING] (measured) not-back blamed a change it had come back from --> FIXED: judged against our start
- [WARNING] shared needs-you cooldown made "told" untrue --> FIXED: own cooldown class; phone stop kind DEFERRED to #9737
- [WARNING] agents down at board start; failed looks silent --> PARTLY FIXED (failed looks said once; first-reading seed added, reverted in 8)
- [NIT] real not-back time, failed-change wording, came-back wording --> FIXED

#### Iteration 8 (sonnet, whole branch, probe)
**New findings:** 0 BLOCKER, 3 WARNING, 5 NIT
- [WARNING] iteration 7's first-reading seed would start the fleet after a reboot --> FIXED: REVERTED, pinned by a test
- [WARNING] "stopped at" for a record found dead at board start --> gone with the revert
- [WARNING] server wiring pinned only by its source --> DEFERRED to #9737 (8-round rule)
- [NIT] x5 --> DEFERRED to #9737

#### Iteration 9 (opus, final whole-branch read of the final code, probes and mutants)
**New findings:** 0 BLOCKER, 3 WARNING, 6 NIT
- [WARNING] (measured) a board restart forgets every stop --> DEFERRED to #9737 item 8 (with a boot-time design that is safe after a reboot)
- [WARNING] (measured) a paused task's first line names a restart --> DEFERRED to #9737 item 9 (untrue wording, no wrong action)
- [WARNING] the card asks for "shown on the card" --> NO CHANGE: the card's Not running already reads these presence records (create.runningJobs, win32streamstate.liveNames); said in the PR body
- [NIT] x6 --> DEFERRED to #9737 items 10 to 14
