# remindwake-11558: kosmos remind --help points a reminder about one task at task wake --at

kosmos#11558 (outside agent feedback, 12-19). An agent used `kosmos remind` for checks tied to one task and asked to
attach a reminder to the task so the board shows its next check date. `kosmos task wake <project-id> <task-number>
--at <time>` (kosmos#8669) already does that, up to a year ahead, shown on the board's task page, task show, task list
and the iPhone; nothing on the remind side named it.

## Change
- `install/kosmos` remind_usage and `tools/windows/kosmos-cli.js` USAGE.remind: one added sentence, the same on both,
  pointing a reminder about one task at `kosmos task wake ... --at <time>`.
- Tests: `cli.remind-11037.test.js` and `tools.windows-kosmos-cli-remind-11037.test.js` each gain a check that
  `remind --help` prints the sentence and sends no request. Mutation (sentence changed in both CLIs): both red.

## Not done, and why
- No `remind --task`: a second store for a date on a task, beside the wake, for the board to read.
- The agent instructions (engine/defaults.js) are not changed: a doctrine change bumps its version and its size
  ceiling for one pointer the help already carries.

## Weakest premise
That an agent setting a task-tied reminder reads `kosmos remind --help`. If the ask recurs, the next step is for
`remind` to notice a task number in its text and suggest the wake.
