# runnits-10979: the run-file leftovers (Fleet Builders task 64)

Built stacked on runfile-10979 (PR #10985). #10985 merged 12-13 12:24 CST, and this branch is rebased onto main (its
10 commits squashed into one; the originals are on origin at 1403bdfadf). Review diff: origin/main...HEAD.

## What
- Engine (recordRun): a first run whose start (repeatSetAt, else createdAt) is later than the report gives no verdict, as
  a run before recorded after the report already does (a clock stepped back: the window could never open).
- Both CLIs: a duplicate run's line says the file "was not recorded again", since the board did read its path; the
  cannot-tell sentence names all three causes (no known start, a file dated after the run, a clock set back).
- Engine, review 3: a run with no verdict records why (`why`: start, ahead or clock), and each CLI names only that
  cause.
- Engine, review 5: a first run's start counts as too late only past the report's minute (the window [start, report
  + a minute] still has room before that); a run before stays strict, as its window opens a minute after it.
- CLIs, review 6: a cause is named only when the board names it; with none (an older board) the sentence gives none.
- Guide (taskguide.js): the --file line also says a link or a hidden file is refused.

## Not done (deliberate)
- The ran route reads the project list twice for a non-screen caller: one extra read on a rare path, not worth the
  churn in a large route.
- The Mac CLI keeps a relative --file as $PWD/<arg> without collapsing `..`: the board resolves it, so the result is
  the same file.

## Tests
- engine/tasks.runfile-10979.test.js: a first run whose start is after the report (no verdict), with a control.
- engine/tasks.runfile-10979.test.js: each no-verdict test also pins its cause (start, ahead, clock).
- cli.task-ran-file-10979.test.js: the duplicate line's new words, and one sentence per cause (ahead.csv, clock.csv,
  start.csv), both CLIs.

## Weakest premise
That a start time later than the report can only mean a clock set back. A start could be stamped on a clock that was
ahead; the result is then no verdict, which is honest rather than wrong. The case is reachable through the normal
route: the ran route passes the board's own Date.now(), but repeatSetAt and createdAt were stamped earlier by the same
board, so a board whose clock is set back between that stamp and a run meets it with no special caller.

## Not done here: the cause in the history row
The cause (why) goes into lastRunFile, which the CLI reads, but not into the task's run event in its history, which
still carries only fileInRun and fileSince. So the page, the iPhone and the agent activity line show a no-verdict run
as "last changed X" with no cause, while the CLI names one. Nothing claims a window either way; carrying why into the
event would be a change to the event shape on three surfaces, so it is left for its own card.
