# earlywindow-12130: widen a repeating task's early window to 2 hours

Card: kosmos#12130 (feedback 01-01, Kosmos 0.8.87, Mac).

## Problem
A daily 06:45 task run at 06:14 counted for the day before's slot: it was marked late for that slot, today's slot read
missed, and the reviewer got a missed-run alert at 07:00. `earlyWindowFor` capped how early a run may answer the NEXT
slot at 30 minutes (kosmos#7413). Reproduced mid-month as well, so the cause is not the year end.

## Call
`EARLY_ANSWER_MS` goes from 30 minutes to 2 hours. The window is still `min(cap, gap / 4)`, so an hourly job keeps 15
minutes and two daily times 3 hours apart get 45 minutes. One constant, so `answeredSlot`, `firstUnanswered`,
`recordBy`, the nudge grace (`graceFor`) and the occurrences list move together and still agree.

Rejected:
- `gap / 4` with no cap (6 hours for a daily job, about 42 for weekly): a late run for yesterday recorded in the small
  hours would count for today instead, and a weekly job's run two days early would count as on time.
- Suppressing only the missed alert: the task detail would still say late and missed, so the two views disagree.
- 1 hour: the reported job runs 30 to 31 minutes early, so an hour leaves a thin margin for the next report.

Weakest premise: that 2 hours covers real early schedules. A job timed more than 2 hours before its deadline still reads
late for the day before.

Consequence, accepted: the record-by deadline for a late run is now the next slot less 2 hours (a daily 09:30 job:
record before 07:30am tomorrow, not 9am), because a record inside the window answers the next slot.

Review round 1 (Sonnet):
- WARNING, fixed (reworked in round 3): with no record-by time left, the "was that post the run?" line still offered
  to record the post, and a record made then answers the NEXT slot, marking it done. The window being 2 hours made
  that stretch 2 hours a day instead of 30 minutes.
- NIT, left: `lastRunLate` is stored when a run is recorded, so a task recorded late under the old window keeps saying
  "late" on its last-run line until its next run. It is one line per task and clears itself.
- NIT, done: "every N minutes" rules longer than 8 hours also widen (every 6 hours: 90 minutes; every 12: 2 hours). Pinned.

Review round 2 (Opus):
- WARNING, fixed by a test and accepted: a recovery run for an overdue daily job, made inside the 2 hours before the next
  slot, answers the NEXT slot; the one it recovers is recorded missed (skippedBefore) and the next slot is not nudged.
  That run did happen before the next deadline, so counting it there is the rule working, not a gap. Pinned both sides
  (07:30 answers 12-06, 06:59 answers 12-05 late) in the "#12130 review 2" test.
- NIT, left: for two times a minute apart, recordBy is always null, so runPostFor now never offers a post for those.
  Safer than offering one whose record answers the next slot.

Review round 3 (Sonnet):
- WARNING, fixed: round 1's fix made `runPostFor` return null, which also dropped the post itself, so the lines went
  back to saying the run was missed (the claim #10696 removed). Reverted. Instead the three lines that ask (repeatdue,
  missedtell, agentnudge) keep the post and, with no record-by time left, say it can no longer be recorded as that run
  and offer no record command. Tested on all three, with a control before the record-by time.
- WARNING, fixed: `kosmos task --how` told agents to record each run with more than 15 minutes left before the next;
  it now says 2 hours (or a quarter of the gap). It said 15 while the window was 30, so it was already behind.
  defaults.js's version-log entry 29 keeps its old wording: it is a dated record of what changed then.
- WARNING, fixed: repeatfix-10696's "110 minutes before tomorrow's slot" assertion could not fail while the gate
  existed; with the gate reverted, runPostFor's upper bound decides it again.

Review round 4 (Opus):
- WARNING, fixed: past the record-by time the holder's line (repeatdue, agentnudge) gave no next step, while the line
  with no post still said to run it and record it. Both now say a run recorded now counts for the next one, then "Run it
  now and record it with kosmos task ran <id> <n>." with no --note, so the post is still never offered as the run. The
  reviewer's line (missedtell) keeps its "Check whether it ran" ending. Control: the old code fails the new assertions.
- NIT, left: "counts for the next one" is also printed when recordBy is null because there is no next slot (nextAfter
  null) or for two times a minute apart. Rare; the second is already accepted above.
- NITs, left: one canRecord flag in missedtell's ternary; the #7413 test label; long lines.

## Tests
- New: taskrepeat.test.js "#12130: a daily 06:45 run recorded at 06:14 ...", on 2027-01-01 and 2026-12-15: answeredSlot,
  runIsLate, missedRuns and occurrences. Control: with the cap back at 30 minutes it fails (the 06:14 run answers the
  day before's slot); with 2 hours it passes.
- Updated to the 2-hour window: taskrepeat.test.js (#4787 slice 2 reviews 1 and 2, #7413), agentnudge.test.js (the
  record-by deadline), assignerslot-10944.test.js (the control run), repeatfix-10696.test.js (post windows, record-by
  times). Each boundary is pinned on both sides: 2 hours early answers today, 2 hours and a minute answers yesterday.
- The 37 test files naming taskrepeat or a repeat rule: 653 of 653 pass.
