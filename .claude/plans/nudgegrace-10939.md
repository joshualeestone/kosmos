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
The assigner's view of open work (`tasks.js` hasOpenWork) is a separate path, not touched here.

## Weakest premise
That the report's early nudge came from this path. repeatdue cannot fire inside its grace by construction, so this is
the path that can; the report says only "about a minute before".
