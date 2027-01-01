# builtlist-12079: one project's --built list shows the done-when count (kosmos#12079)

## Finished looks like
`kosmos task list <project-id> --built` (one project's compact built list) ends a built row that has reported checks
with the same count every other built list prints, for example "  [0 of 3 checks reported met, 1 reported not met]".
A built task with no reported check prints no count, as before. The open and held compact lists are unchanged. The Mac
CLI (install/kosmos, `tasklist.js compact`) and the Windows CLI (tools/windows/kosmos-cli.js) both print through
`compactLines`, so both show it.

## Change
- engine/tasklist.js `compactLines`: a built row appends `checkWords(x)` after its wait and seen words, in the same
  place `acrossLines` puts it.
- engine/tasklist.builtchecks-12070.test.js: the old "unchanged (control)" test becomes a positive one: one project's
  built row carries the count, in the same words as the across row for the same task; no count when nothing is
  reported; the open and held lists never carry it (control).

## Decided
- Put the count last on the row, after the seen and stale words, as on the across lists, so a reader finds it in one
  place on every built list.
- No board change: the one-project list already sends doneWhen and doneWhenResults (the same endpoint and row shape as
  `--mine --built`, which #12070 already prints).

## Weakest premise
That nothing parses the compact built row's tail. The task-list and CLI tests (65 files, 610 tests) pass; a script
reading the row by position past the title would see a new bracket.

## Verify
- The changed test, with a mutant (count removed) that fails it; the task-list and CLI task tests; repo validation.
