# kosmos#12002: task ran --unchanged on a task that does not repeat

## Done when

An agent can run `kosmos task ran <project> <n> --unchanged ["what it checked"]` on an open task that does not
repeat, and the task's history shows the check. Nothing that reads a schedule sees it.

## Decided (card comment 8228864807)

- A check is one `run` line with `unchanged: true` in the task's conversation (taskchat). Every app already words that
  line ("<who> ran it, nothing new") and the web page folds it as a quiet run, so no app needs new words and older
  apps show it correctly.
- No run field is set on the task (lastRunAt, lastRunBy, lastRunNote, lastRunUnchanged, unchangedRuns,
  unchangedInferred, lastChangeAt, lastChangeNote, lastRunLate, lastRunRecovered, lastRunFile, verified). Those are
  read as a schedule's by the board, iPhone and Android. Only recentRunIds is kept, so one command's retries count once.
- Refused, nothing recorded: no `--unchanged` (a one-off that found something is changed or closed), `--value` or
  `--file` (both compare against the run before), a closed task. Without `--unchanged` a closed task keeps its old
  sentence word for word; an open one is also told `--unchanged` records a check.
- A file is refused inside the write: the route passes `fileSent` when a file was named (it reads one only for a
  repeating task), so a rule cleared between the route's read and the write cannot drop a file silently.
- The answer carries `checked: true` (on the task object and beside it), never stored. Both CLIs say
  "Recorded a check of task N on P that found nothing new. ..." and "That check ... was already recorded ...".
- The server's room line is skipped for a check. Defensive only: a one-off keeps no run fields, so the line would be
  empty anyway, and clearing a rule clears them too (measured: a test of a once-repeating task found no note left).
- Help in both CLIs and the task guide say a task that does not repeat takes `ran` only with `--unchanged`.

## Rejected

- Letting every `ran` through on a one-off: it would set lastRunAt on tasks with no schedule.
- A new history kind ("checked"): every app would need new words and older apps would show an unknown line.

## Weakest premise

That "ran it, nothing new" reads right on a task that does not repeat. A `check: true` flag on the same line could
change the words in new apps later without breaking old ones.

## Tests

- engine/tasks.oneoffcheck-12002.test.js: the line and no run field; retries count once; refusals; repeating control.
- server.task-ran-check-12002.test.js: the route answers checked, the room hears nothing (with a control that a
  changed run does reach it), refusals including a file.
- cli.task-ran-check-12002.test.js: both CLIs' words for a check, a retried check, and a run (control); help lines.
- Red controls run by hand: the old refusal put back fails 3 of 4 engine tests; main's CLIs fail all 3 CLI tests.
