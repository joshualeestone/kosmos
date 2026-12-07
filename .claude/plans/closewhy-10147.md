# closewhy-10147: teach agents to close a task they no longer need as replaced or not run

Card: kosmos#10147.

## Finished means
Every agent's project instructions say that a task found not to be needed is closed with `task close ... --replaced-by
<n>` (another task, older or newer, covers it) or `--not-run` (nothing does), never marked built. The CLI help on Mac and
Windows says the same. A test pins the taught lines and fails on the old text.

## Why
The card asks for a closing state for withdrawn or duplicate tasks. Both already exist (#6923 replaced-by, #8301
not-run), on both CLIs, and the board shows them as "Replaced" and "Not run", apart from built and done. Nothing teaches
them: the instructions teach only `task built`, and the help says replaced-by is for "a later task", which reads as
ruling out the card's case (older work already covered it). So an agent marked it built with a note.

## Change
- engine/projects.js: two lines in the tasks part of the managed block, after the built lines.
- install/kosmos and tools/windows/kosmos-cli.js: `--replaced-by` help says "another task, older or newer, covers it";
  `--not-run` adds "(for example withdrawn)".
- engine/tasks.test.js: three assertions on the taught lines.
- engine/tasks.js: `--not-run` on an open task refused only for a built mark now also names `--replaced-by <task-number>`
  ("if another task covers it"). Before, the refusal pointed only at a plain close, which reads as done. The replaced path
  is not refused over any built mark (the agent's own, another agent's, the person's). A met check, a
  recorded run, or an already-closed task gets no such advice. Review first tried "clear the mark, then --not-run"; three
  rounds each found another record that clearing erases (a landed commit, delivered files, check reports and notes, a
  colleague's mark), so clearing is never advised.
- cli.task-8734.test.js: the advice for an agent's and the person's mark, that following it closes as replaced, no advice
  for a met check or a recorded run, and a closed task's refusal unchanged.

## Weakest premise
A task never needed that no other task covers, already marked built, still has no clean close: --not-run is refused
and a plain close reads as done. After this change agents are taught not to mark such a task built, so that case should
not arise; if it does, the person-side control (below) or a reasoned clear is the answer, not this refusal.

A built task closed with --replaced-by reads Replaced on its own row, but #8736 counts it as done, then superseded: a
parent's done-count and the person's digest count it as finished. Only a task never marked built and then replaced (or
closed --not-run) counts as not run. That is why the taught line says not to mark such a task built.

Also: that the reporting agent missed the states because nobody taught them, not because the board's task page lacks a way
for a PERSON to close a task as replaced or not run. The card's "on the task page" half is not touched here.

## Not done
A person-side control on the task page. If wanted, its own card.
