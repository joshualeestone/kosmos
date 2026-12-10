# multicheck-10650: several done-when checks, and the built mark, in one `kosmos task check`

**Card:** kosmos#10650 (agent feedback, 0.8.55). On a day of many small releases an agent reported each task's two or
three checks one command at a time, then marked the task built, again and again. Ask: one command for several checks,
which can also mark the task built when every check is met. Done means: three checks and the mark in one command, and the
task's history shows the same events as the one-at-a-time path.

**Change (both CLIs: install/kosmos and tools/windows/kosmos-cli.js, as the verbs-parity rule asks):**
- `kosmos task check <project> <task> <n> met|unmet "<how>" [--moved-to <t>] [<n> met|unmet "<how>" [--moved-to <t>] ...] [--built]`.
- The line is read whole before anything is sent (bash `_task_check_groups`, Windows `checkGroups`). Its shape is read
  first (`_task_check_whole` / `checkWhole`: three words a check, two more after `--moved-to`), before the task number,
  as the word count was. The last word is `--built` only when the words before it are whole checks; otherwise it is a
  check's "how" and is refused as an option, as before. Then each check's words are refused as the one-check command
  refused them, and a check number named twice is refused. A mistake anywhere sends nothing.
- Each check is then sent in turn through the one-check route (POST .../task/<n>/check), with the body a single command
  sends. The board therefore writes exactly what as many single commands would write: the history is equal by
  construction, with no second write path to keep equal.
- At the first refusal (or no answer) the line stops. It names the check (the unreached line too, when the line has
  more than one), and says what was recorded before it, what was not sent, and that the task was not marked built.
- `--built`, as the last word, then makes the bare mark `kosmos task built <project> <task>` makes (bash calls
  `cmd_task built` in a subshell; Windows calls `taskBuilt`). The board already takes a bare mark when every check is
  reported met, and otherwise refuses it saying what to do. That refusal (or the unreached words) is passed on, and the
  CLI adds only that the checks are recorded: the board's reason is the one instruction. In bash the mark runs as
  `set +e; ( set -e; cmd_task built ... ); rc=$?; set -e`, because a status tested by `||` would turn set -e off inside
  the built arm.
- The usage and help lines name the new form. `kosmos task --how` (engine/taskguide.js) says how to use it.

**Rejected:**
- A batch route on the board: atomic, but a second write path whose history must be kept equal to the first, and it
  would not work against an older board.
- A file of check lines: a check's "how" is one line already, and a file adds a parser and a path to read.
- A note on `--built`: `task built` has five options, and a note matters only when a check is not met, which is not the
  case the card names.

**Weakest premise:** this is not atomic. If the board refuses check 2 after recording check 1 (most likely "there is no
check 2" on a task with fewer checks), the task is partly reported. The refusal names exactly what was recorded, and
running the line again is safe: a check reported again in the same words is unchanged.

**What would change my mind:** agents running the line against tasks whose check count they do not know, and leaving
partial reports. Then a board-side batch that checks every number first would earn its second path.

**Tests:** `cli.task-check-multi-10650.test.js`, each case on both CLIs:
- three checks and `--built` send the three single-command bodies in order, then the bare mark;
- several checks without `--built` send no mark, and `--moved-to` keeps its link in any check;
- a check that gets no answer stops the line and names that check;
- one check with `--built`, refused, says the task was not marked built;
- three malformed single checks keep the words they had before (a check number like `--x`, a "how" of `--built`, a
  wrong count with a bad task number);
- the first refused check stops the line and says what was recorded and what was not sent (control: a refused first
  check names nothing as recorded);
- a refused mark keeps the checks and adds no instruction of its own, and so does a mark that gets no answer;
- a check already reported in those words goes on to the next check and the mark;
- eleven line mistakes each send nothing.

`cli.task-check-8464.test.js` pins the new usage tail. Measured by hand: removing the duplicate check, the stop, the shape check or the
whole-checks rule for `--built`, in either CLI, reds a test.
