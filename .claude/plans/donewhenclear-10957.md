# kosmos#10957 follow-up: `kosmos task done-when --clear` names the checks it took off

Agreed with Renet Tilley (Fleet Builders m14575 to m14577, and m14667 after #10960 merged): #10960 named what a new list
replaced; this does the same for a clear, which until now answered only "Took the done-when checks off task N".

## The change
- `engine/tasks.js` `setDoneWhen`: a clear that took checks off fills the same report a replacing list does
  (`{ replaced, listed, dropped }`). Its `done-when-cleared` activity row keeps `replaced` and `dropped` as the set row
  does. A clear of a task with no checks changes nothing, so it has no row and an empty report, as before.
- `server.js`: one comment updated; no code change. The route already answers with `replaced`, `replacedListed` and `dropped` whenever the report
  has them.
- `install/kosmos` and `tools/windows/kosmos-cli.js`: after "Took the done-when checks off task N on P.", one line,
  `  It took off the checks the task had[, and the N reports made on them no longer count]: <list>`. This mirrors the
  replace line exactly, with the same sed pipeline and the same backslash unescape on the Mac.
- Activity words in `engine/taskactphrase.js`, `web/index.html` tkActPhrase and the iPhone `TaskPageLogic.swift`:
  "X took off what done means. Its checks were: <list> (N reports on them dropped)". An old row with no list reads as
  before.

## Decisions
- **Reuse the replace fields, not new ones** (`replacedListed` rather than `clearedListed`). Rejected: new field names,
  which would be one more thing for each client to read. The CLI knows it sent `--clear`, so the words differ while the
  data is the same. Weakest premise: a reader of the raw JSON could take "replaced" on a clear to mean a new list. The
  answer's task has no checks, which tells them apart.
- **Not changed here: control characters in the Mac line.** install/kosmos leaves a JSON escape such as `\u0001` in
  the listed checks as text, while the Windows CLI turns control characters into spaces. That gap is already on main in
  #10960's replace line; this line copies its pipeline exactly, so both lines should be fixed together if a report
  ever shows one.
- **Renet's two tests that pinned "a clear never prints the line" are turned around,** not kept: that was the
  behaviour this follow-up was agreed to change.

## Tests
- New `engine/donewhen-clear-10957.test.js` (8 tests): a clear by the person; an agent's refused clear (no report, no row); the report and the row on a clear, with and without reports; `[]`
  clears the same way; a control (clearing no checks); the words; quoting to an agent; the page copy run against the
  engine.
- `cli.donewhen-replaced-10957.test.js`: two tests, one per CLI, each looping over five answer cases (none, 0, 1 and 2
  reports, a backslash).
- `engine/taskactphrase.test.js`: three cleared rows with a list join the shared fixtures, so the engine and the page
  are held word for word in one place (a page-only drift fails it).
- `server.task-donewhen-5152.test.js`: the clear's answer carries the fields; clearing again carries none.
- `engine/tasks.donewhen-replaced-10957.test.js`: the "a clear reports nothing" assertion now uses a task with no
  checks.
- `ios/LogicTests/taskpage/main.swift`: 4 lines. run-taskpage.sh passes 1267 of 1267.
- Mutants, each caught: no clear report (fail 3), no row fields (3), no Mac line (1), no Windows line (1), the words
  without the list (3).
- Related: 49 files, 769 of 769 pass.

## Review
Three blind rounds (Opus, Sonnet, Opus). No BLOCKER or MAJOR in any round.

| Round | Severity | Finding | Fixed by |
|---|---|---|---|
| 1 Opus | MINOR | no test for a clear by the person, or for an agent's refused clear | two tests (row as the person; 403, no report, no row) |
| 1 | NIT | the agent words test checked only the quoted part | asserts the whole sentence |
| 1 | NIT | the Mac line leaves JSON control escapes as text (also on main, #10960) | decided not to widen: see Decisions |
| 2 Sonnet | MINOR | the shared phrase fixtures had no cleared row with a list | three rows added; a page-only drift fails |
| 2 | NIT | the plan's CLI test count was loose | reworded |
| 3 Opus | NIT | the server's report comment named only a replacing list | comment updated |
