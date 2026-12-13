# assignerslot-10944: a repeating task whose slot an early run answered holds no work

Card: kosmos#10944 (found in review of #10939).

## The problem

The Assigner decides whether a repeating task holds work with `taskrepeat.waitingForNextRun`: the last run plus a
2-minute run grace. `missedRuns` answers a slot with a run up to the early window before it (15 minutes for an hourly
job). So an hourly run reported at 09:50 answers 10:00, nothing is owed until 11:00, yet from 10:00 the Assigner held
the agent busy, gave it no other work, and nobody nudged it. Up to an hour of an idle agent held as busy (from the slot to the next one; the card's 75 counts the next slot's grace, which is real work).

## The call

`taskrepeat.holdsNoWorkNow(t, now)`: true between runs (`waitingForNextRun`), or while the first unanswered slot
(`firstUnanswered`, the rule `missedRuns` uses) is still in the future. Asked by every place that decides whether a
repeating task is somebody's work now:

- `engine/assigner.js`: `hasOpenWork`, `busyHold`, `stallable`
- `hasOpenWork` and `failoverPick` take the step's `now` (both optional), and `pick` and failoverPick hand it to
  `busyHold`, so everything one step decides about a repeating task reads one instant.
- NOT changed: busyHold's callers with no clock in scope (whoMayGet, treeHeldBy, the tree checks they serve) keep the
  real clock, as they did with waitingForNextRun before this branch.
- `engine/agentnudge.js`: `openParts` (the Prompter). Its own `missedRuns` check already skipped an early-answered
  slot (#10939); asking the same helper first keeps the three callers on one rule.

`waitingForNextRun` keeps its answer: its own tests pin a 09:55 run as leaving 10:00 due, and other callers use it.

## Rejected

- Changing `waitingForNextRun` itself: its tests and other callers (repeat lines, the card's own wording) rely on its
  narrower meaning.
- Making the in-grace case (slot passed, inside the miss grace, not yet run) hold no work too: the run IS due then;
  the agent should do it, so it stays open work (Baron's #10939 test pins that) and simply is not nudged yet.

## Weakest premise

That holding the agent busy in that window is never wanted. If an agent needs the hour clear before a run, it now
gets other work there. The card's own suggestion carries the same premise.

## Tests

- `engine/assignerslot-10944.test.js` (8): the early window's exact edge; a daily rule (the second arm adds nothing there); holdsNoWorkNow's own answers (early window, outside it, a run before the
  rule was set, a one-off task); hasOpenWork and stallable on an early-answered slot, with a control that an unanswered
  slot keeps the agent busy; busyHold through assigner.whoMayGet (an early-answered slot leaves its subtask open to
  another member, an unanswered one does not). The Assigner tests pin the clock at 10:05.
- `engine/assigner.test.js`: step itself offers the holder of an early-answered hourly task other work (two steps
  around a slot at T0, so a step that read the real clock would give nothing), with a 20-minutes-early control.
- `engine/agentnudge.test.js`: Baron's #10939 round-4 pin flipped (the Assigner now agrees), with a control that a
  missed run still counts.
- Sweep: every test file naming hasOpenWork, openParts, stallable, busyHold, waitingForNextRun, holdsNoWorkNow or
  stalledParts passes: `grep -rlE "hasOpenWork|openParts|stallable|busyHold|waitingForNextRun|holdsNoWorkNow|stalledParts" --include='*.test.js' .`
  then `node --test` on each (22 files at the time of writing).
