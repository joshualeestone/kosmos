# duetell-9436: a passed due date is told to the task's holder once (kosmos#9436 item 2, slice 2)

Stacked on duepast-9436 (slice 1: the passed date shows on the row, the task page, task show and --all rows), whose
engine/localstamp.js dayPassed it uses. It merges after slice 1.

## The card
Feedback 2026-11-29: an agent held a task, waiting on the person, scoped to a date window that closed that day, and
nothing told it. Ask: when a task's time window ends, surface it on the card and to its holder, the way a met hold
already tells its owner (engine/holdstale.js). Slice 1 did the card; this does the holder.

## Finished looks like
- Within a minute of a board tick after local midnight, the holder of an open part of an open task whose due date has
  passed gets one line typed into its session: the task, the date, its state (open / on hold / on hold waiting on the
  person), and what to do (close it, or say on it why it stays; only the person moves the date). Once per date: the
  task stores duePassedTold { date, at, who, reached }, so a restart does not repeat it; a new date is told when it
  passes.
- Not told: a closed task, today's or a later date, no date, a paused or archived project, a holder switched off in
  the project, a task nobody holds, a task its holder marked built (review 2: nothing left for it to do), a repeating task (its runs are repeatdue.js's, and the person's repeat refuses an
  agent's close), and a date more than RECENT_DAYS (3) days gone (review 1: no burst of lines about long-gone dates on
  the first board to run this; slice 1 still shows them). A holder off the project is held, not spent.
- The task's history says "Its due date, <date>, passed; <name> was told" (or "Kosmos could not reach <name>"), word
  for word the same on the page, in the CLI (engine/taskactphrase.test.js parity) and on the iPhone task page
  (ios/Kosmos/TaskPageLogic.swift, ios/LogicTests/taskpage), and the row is not activity
  (tasks.lastActivityOf), so a quiet task keeps reading as quiet.
- The board runs it every minute, with the Prompter on or off (the Prompter says nothing about due dates).

## Decisions
- A held task is told: the reported case was held, and a hold stops Kosmos handing the work out, not its owner learning
  a fact about it. Rejected: skipping holds as repeatdue does (that would miss the exact report).
- A hold waiting on the person tells the agent to tell the person, since the answer is theirs.
- The delivery loop is copied from taskwake.sweep, as each tell module copies the last (the file's stated convention);
  a shared loop is a refactor of four modules, not this card.
- One holder per date (the first idle one), as the wake and repeat tells do: one close answers the task.
- Closing is named only on a task the holder alone holds and the person did not hold (review 3, holdstale.js's
  closeText rule from kosmos#8140, sharing its othersBelow): otherwise the line asks the holder to ask the person. A
  built mark spares only the holders it covers (tasks.builtFor, kosmos#9177).
- Three days, not one: a board that was off over a weekend still tells a Friday date on Monday. Rejected: one
  combined line per holder for old dates (a second line shape for a one-time upgrade case).
- Weakest premise: that once per date is enough. A holder told while busy with something else may forget; slice 1's
  visible "passed" on its own lists is the backstop.

## Tests
engine/duepasttell-9436.test.js (12): told once with the words and the stored mark, never again after a fresh memory;
the not-told cases beside a live control; held and held-for-person words; a moved date told again; held-not-spent
cases; the ask-the-person cases and a built mark per holder (review 3); the recent-days window; the shared per-minute and hourly limits; three tries then not reached; not activity; the
server tick names every shared gate and has no Prompter skip. Perturbed: the date check, the window, the repeat skip, the
once check, the switched-off filter and the closed filter each fail tests.
