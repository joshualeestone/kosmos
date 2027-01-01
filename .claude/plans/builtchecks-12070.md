# kosmos#12070: check counts on --all / --every-project / --mine --built rows

## Problem
On the every-project built list, a built task with a check reported not met read exactly like one with every check met:
only a project's own long list printed the done-when count.

## Change
- engine/tasklist.js: checkWords(x) prints the bracket install/kosmos and the Windows CLI print after a task's checks,
  counted the same way (a report made by the accept, or before a delivered file was replaced, counted apart; nothing
  when no check was reported). Appended to built rows in acrossLines. Kept between whoLeftWords and whenWords so the
  #9203 printers-source guard reads it.
- One project's own compact --built list is unchanged (the long list already prints it). One project's --mine --built
  rows print through acrossLines, so they carry the count too (tested).

## Tests
- engine/tasklist.builtchecks-12070.test.js: row words, no-report cases, counted-apart cases, --every-project/--mine,
  open/held rows, compact control, title imitation mid-title, and a 3993-task parity matrix against the REAL
  install/kosmos program and Windows taskList output.
- cli.task-listmarks-render-9203.test.js: "checks reported met" added to the marks that must be printed.
- Mutants: dropping !acc(r) in old() -> matrix red; removing the call -> row tests and 9203 red.

## Not in this branch
- <project> --built (compactLines) prints no count either: follow-up card.
