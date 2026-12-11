# kosmos#10696 part 3: a repeating task can be marked built and carry on repeating

Card: "A repeating task can be marked built and carry on repeating. Today a job with a one-off build part and a
daily upkeep part has to be split in two." Parts 1 and 2 are PR #10702.

## The call
On a repeating task, a built mark covers its one-off part: it waits for the person to check, as any built task does.
The runs go on: a due run is still the holder's work.

- `tasks.setBuilt` no longer refuses a repeating task.
- `tasks.setRepeat` no longer takes a built mark off (the person's or an agent's), and no longer refuses an agent
  over the person's mark: nothing of theirs is taken off now. The `opts.out.droppedBuilt` report and the server's
  re-sync for a dropped mark (#9176 review 5/6) go with it, since nothing is dropped.
- The Assigner (`hasOpenWork`, `busyHold`) and the Prompter (`agentnudge.openParts`) do not treat a holder as freed
  by the mark while a run of that repeating task is due. Between runs `waitingForNextRun` frees them, as before.
- The Prompter's line for such a task is the run's: no "already marked built" line beside it.
- `kosmos task --how` (engine/taskguide.js) says it; the doctrine block itself no longer carried the old sentence.
- Closing still ends both: the mark goes and the repeat stops (unchanged).

## Rejected
- Changing `tasks.builtFor` itself: it is also read for due-date tells (duepasttell), status counts (projects.js) and
  lists. There the mark should still mean "the build is done". Only the two run-work readers change.
- A separate "upkeep" flag or a second task kind: the card asks for one task, and the mark already means "waits for
  the person".

## Reverses
#4787 review 3 and 4 and #9176 review 5 and 6 (review calls, not rulings by Josh; searched the cards and memory).
The card is from user feedback (0.8.55 reports), so the newer ask wins. Their tests are rewritten to the new rule.

## Weakest premise
That a built repeating task should stay in the "built" list group (waiting for the person) while it keeps running.
The person sees it under Built until they close it, and its due and missed lines still show on its page. If that
reads wrong in use, the fix is to list it as open with a "build waits for you" note: a page change only.

## Review 1 calls
- A repeating subtask never closes with its parent, whoever set its rule (closesWithParent): a parent's close must not end
  runs nobody chose to end.
- The tree lock (busyHold) counts a due run, as hasOpenWork does.
- The agent's own task list says "its one-off part waits for the person; its runs go on", not "done and waiting".
- The review hint (#9515) now covers a built repeating task waiting on a review.

## Review 3 calls
- Failover never moves a built task, repeating or not (review 1 had let stallable offer it; tasks.assignPart refuses the
  move, and a move would drop the person's pending check). A due run of a built repeating task waits for its holder.
- A rule set or cleared on a built task re-syncs every holder, since their line words a built task by whether it repeats.
- `kosmos task list` and `task show` say the one-off part is built and its runs go on, with the next run.
- The page never offers a built repeating subtask in "close them and this task" (it still reads Built).

## Out of scope
- kosmos#10704: the person accepting the build without ending the runs. Today Close ends both, and taking the mark off
  says "not done". Until then a built repeating task stays under Built until the person closes it.
- Renet's #10697 (builtNotes) also edits markBuilt; it does not touch the lines changed here. Whoever merges second
  rebases.
