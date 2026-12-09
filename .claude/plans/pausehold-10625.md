# pausehold-10625: taking a hold off in a paused project says so, and the list stops calling the pause a hold

kosmos#10625 (feedback, 0.8.55, Windows): on a paused project a task's hold was cleared, the command said so, and a
little later the task read on hold again with no new action. Two agents took it for a bug.

## Cause (measured from the code, not the report's guess)
Nothing put the hold back. Clearing it worked (tasks.setOnHold). Both CLIs' `task list` print "[on hold]" for a task
that is held only because its PROJECT is paused (install/kosmos's list formatter, tools/windows/kosmos-cli.js:1872), the
same mark as the task's own hold, and the unhold answer (server.js unholdNext) said nothing about the pause when someone
held the task, the Assigner was off, and so on. So the list showed "[on hold]" right after "Took task N off hold.".

## Finished looks like
- `kosmos task list` marks a task held only by its paused project "[project paused]" (both CLIs), as built work in a
  paused project already is; a task's own hold stays "[on hold]". It still groups as held.
- `kosmos task show` says "project paused: it waits for its project to be resumed" for such a task.
- `kosmos task unhold` in a paused project always says "Its project is paused, so nothing moves on it until the project
  is resumed. Task lists show it as [project paused], not on hold." before the rest (or, where the board's sentence
  already names the pause, adds only the list sentence, before "To choose who, assign it now." so the CLIs still print
  the assign command).

## Decision
A clear line, not a refusal. Taking a task's own hold off is real and useful in a paused project: the task is ready the
moment the project resumes. A refusal would make the person resume the whole project first. Rejected: refusing with
the reason; re-holding on resume (the report's guess at the cause, which is not what happens).
Weakest premise: that the report's "read on-hold again" came from the list mark. The Windows CLI is the only reader of
that mark the report names; if the page or a card showed a hold, that surface is separate. What would change my mind: a
task whose stored onHold turned true again with no hold event in its activity.

## Checks
- cli.unhold-owner-7407: new #10625 test (paused, held by otto: the pause and the list mark lead, the stored hold is
  really off; CONTROL resumed: "It stays with otto." only); the existing paused arm gains the list sentence before the
  assign line. 16/16.
- cli.task-hold-4771 (Mac) and tools.windows-kosmos-cli-570 (Windows): "[project paused]" for the paused task, "[on
  hold]" kept for a held one. cli.task-list-state-5705, cli.task-show-8202 updated. The 128 test files that read the
  pause or hold wording all pass.
