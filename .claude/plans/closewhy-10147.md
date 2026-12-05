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
  `--not-run` adds "(withdrawn: never needed)".
- engine/tasks.test.js: three assertions on the taught lines.
- engine/tasks.js: `--not-run` on a task with only a built mark is still refused (it may have been built), but the
  refusal now also names the way to "never run": take the mark off (`task built ... --clear`), then `--not-run`. Without
  it the refusal pointed only at a plain close, which reads as done. A met check or a recorded run gets no such advice.
- cli.task-8734.test.js: that refusal, the clear-then-not-run path, and the met-check case.

## Weakest premise
That the reporting agent missed the states because nobody taught them, not because the board's task page lacks a way
for a PERSON to close a task as replaced or not run. The card's "on the task page" half is not touched here.

## Not done
A person-side control on the task page. If wanted, its own card.
