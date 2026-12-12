# nudgegrace-10939: the Prompter's due-run nudge waits out the miss grace

## Why (kosmos#10939, split from #10936 ask 2)
A person's agent was told its scheduled run "has not been reported" about a minute before its own timer for the run
was due. `engine/agentnudge.js` `openParts` counts a repeating task as open work from the moment its slot passes
(`waitingForNextRun` ends at the slot). `engine/repeatdue.js` `owed`, the board's missed count and the missed-run tell all
wait out the miss grace (`taskrepeat.missedRuns`: the smaller of 15 minutes and a quarter of the period).

## Change
`openParts`: a repeating task with a due slot is skipped while `taskrepeat.missedRuns(t, now)` finds nothing missed,
so the Prompter's nudge and `repeatdue` agree on when a run is owed. A task with no slot to name (a run stamped in the
future) is unchanged: open work with the plain line.

## Tests
- New `#10939` test: a daily slot a minute ago is not open work (and repeatdue owes nothing); twenty minutes ago it is,
  with the due-run line (and repeatdue owes it). Mutant (the gate removed) fails it.
- Two `#4787` fixtures moved past the grace: the daily deadline case (slot 20 minutes ago, not 2) and the
  "exactly one outstanding" case (a daily slot, since an hourly slot sits inside its grace for the first quarter of
  each hour). They pin the same things as before.
- 15 test files that reach the nudge or repeating tasks: 307 pass.

## Not changed
The grace length itself (the report asked for 15 to 30 minutes; the shared rule gives 15 for hourly and daily jobs).
The assigner's view of open work (`engine/assigner.js` hasOpenWork) is a separate path, not touched here.

## Weakest premise
That the report's early nudge came from this path. repeatdue cannot fire inside its grace by construction, so this is
the path that can; the report says only "about a minute before".

## Review round 1
- WARNING, fixed: openParts mixed the caller's `now` with `Date.now()` (waitingForNextRun, dueSlot, latestAtOrBefore);
  all three now take `now`, so one clock decides due and missed.
- WARNING, fixed: the comment above openParts said it uses the Assigner's rule; for a repeating task inside its miss
  grace it no longer does. The comment says so, and the #10939 test pins the Assigner's side (hasOpenWork true in the
  grace), so the comment describes something a test guards.
- WARNING, deferred (correct as is): a run reported early answers its slot, so the next nudge waits for the next slot
  plus its grace. That is the shared rule, and it removes a false nudge that existed before.

## Review round 2
- WARNING, fixed: the gate asked missedRuns whether a run was owed, but the line still named the latest slot, which can
  itself be inside its grace ("Its scheduled run (5pm), and earlier ones, has not been reported" at 5:05pm). The line now
  names missedRuns' lastAt and says "earlier ones" from its count, as repeatdue.owed does. A fixed-clock test pins it
  and checks the nudge and repeatdue name the same run; a mutant (the old latest-slot naming) fails it.
- WARNING, fixed: the new "a minute ago" fixture misreads in the repeated fall-back hour; the test checks its own slot
  first and skips that hour, as the #4787 fixture's comment warns.
- NITs: recordBy and whenWords take the caller's now too; a stale assertion message corrected.

## Review round 3
- WARNING, fixed: the "one outstanding run" fixture stepped back 24 hours for yesterday's slot; on a spring-forward
  day that lands an hour early, outside the early window, and reads as two missed runs. Yesterday's slot now comes from
  the calendar. Measured on 2027-03-14 (Chicago): the old fixture gives dueEarlier true, the new one does not.
- WARNING, fixed: the fall-back skip returned as a pass; it now calls t.skip with its reason.
- NIT, fixed: the fixed-clock test assumes a zone a whole number of hours off UTC; elsewhere it skips with a reason
  (measured under Asia/Kolkata: skipped 1, fail 0).

## Review round 4
- WARNING, fixed: the comment above openParts named only the grace case. A slot answered by an early run (up to 15
  minutes before it) also has no missed run, so the nudge waits for the next slot plus its grace, while the Assigner
  (whose due rule has no early window) counts the agent busy meanwhile. The comment names both cases and the #10939
  fixed-clock test pins the early one on both sides. The Assigner's gap predates this branch; it is a follow-up card.
- WARNING, recorded: realStalls (the person's check-in) reads openParts too, so it also leaves out a run in its grace
  or answered early. That is intended: it agrees with repeatdue and the missed count.
- NITs fixed: no dead lastAt fallback (skip as repeatdue.owed does); one clock in the gap test.

## Review round 5
- WARNING, fixed: the comment said the agent "is given no other work" in those windows; no test pins that, so the
  phrase is deleted. What stays is what the tests pin: not nudged, and hasOpenWork true. The Assigner side is #10944.

## Review round 6
- WARNING, fixed: the early-answered case asked hasOpenWork at the real clock while the rest of the test ran at a fixed
  one, so the Assigner arm could pass for an unrelated reason. That assertion now runs under a mocked Date at the
  test's clock (the pattern in repeatfix-10696.test.js).
- NIT, fixed: the file header names the repeating-task case beside kosmos#9513.
- NIT, left: repeatfix-10696.test.js's comment on why it pins the clock is now partly stale; the pin is harmless and the
  file is outside this change.

## Review round 7
- WARNING, fixed by deletion: the header clause added in round 6 ("likewise" neither's lane) contradicted the Assigner,
  which counts the task as open work. The clause is gone; the header is as on main.
- NIT, fixed: "on both sides" dropped from the comment above openParts (the early case pins one side plus the Assigner).
