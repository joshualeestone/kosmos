# kosmos#10697: keep every built note, and a met check can carry a file

Card: kosmos#10697 (Splinter 2026-12-10 17:11, claimed for Renet Tilley). Builds on #10650 (several checks in one
`kosmos task check` line). Related: #8668 (an unmet check's --moved-to).

## What the card asks

1. A task keeps its built notes as a short list, newest first, so building twice shows both (not only the last).
2. A check marked met can carry one file (a screenshot, a reviewer's report), from the same places and size limit as
   `kosmos reply --file`, and the person opens it from the check. A check without a file looks as it does today.

## Decisions

- **`builtNotes` is a new field beside `builtNote`, not a replacement.** `builtNote` stays the latest mark's note, so
  every reader of it (server.js:615 notices, agentnudge, builtInputSinceOf, the Tasks row) is unchanged. Each entry is
  `{ note, by, at, person? }`, newest first, at most `BUILT_NOTES_KEEP` (10).
  - Not in `BUILT_FIELDS`, so taking the mark off (clearBuilt, withoutBuilt) keeps the notes, as a task's activity is kept.
  - Every mark writes the list (carrying the old one), so a later mark with no note does not lose notes.
  - Not added for a correction (a wait-only mark borrows the note it keeps), a wait-only change (`waitsOnly`), or the
    same mark again (`sameAgain`, recorded only because of new input): each would list one note twice.
  - A task marked before the list existed starts the list with its one note (`builtNotesOf`).
- **Where the earlier notes show:** the task's own page (an "Earlier built notes" row, hidden when empty) and
  `kosmos task show`. The current mark's note is left out of both lists, since the state line / "Built note:" already
  shows it. The Tasks row is unchanged (it shows the latest, as before).
- **A check's file is taken as a room post's file is (#9242 review 3), not every project the agent is on.** Everyone on
  the project can open the check, so a file from another project's folder would reach people not on that project. So:
  the agent's Files folder or this project's own folder (`replyfile.attach(..., { scope: 'project', owner: id,
  onlyProject: id })`), the same 100 MB cap and daily total, only with an agent token, only from this computer.
  Weakest premise: the card says "the same places as `kosmos reply --file`", which is wider (any project the agent is
  on). If the person wants that, it is one argument (`onlyProject`) to drop.
- **Only a met check carries a file** (the card's words). An unmet one is refused, in the engine, the route and both
  CLIs, before anything is sent or stored.
- **Stored as the attachment record's id/name/type/size/kind, never a path**; the page draws it with the existing
  `pjAttachmentCard` (click opens the full-page preview, modifier-click downloads `/api/attachment/<id>`).
- `checkResultsOf` carries `file` (met only, well-formed only), because `setCheckResult` rewrites every result through
  it: without that, reporting check 2 dropped check 1's file.
- Same words again WITH a file is a new report (each file is stored apart); the same words without a file after one
  had a file is a change too (the file goes).
- A copy no check carries is discarded on a refusal after the copy. A report with a file is always written, so a re-run
  after a timeout keeps a second copy: the Mac CLI already says to check before doing it again, and the Windows CLI now
  says so for a check with a file.
- A file is copied before the engine checks the check number, as a room post's file is; a refused one is discarded.
- Both CLIs (`install/kosmos`, `tools/windows/kosmos-cli.js`) take `--file <path>` after a check's words, beside
  `--moved-to`, per check; a relative path is made whole as `reply --file` makes it; a control character is refused.
  Windows half per Splinter's #4373 scope: built here, Homer asked to confirm one real run.

## Not done (on purpose)

- The task activity line for a check report does not draw the file (the event records its id and name; the check is
  where the person opens it).
- The task page lists the current note among the earlier ones on a closed task, because a closed task's row no longer
  shows the built note; `kosmos task show` prints the built note on a closed task too, so it never lists it twice.
- A text file on a check shows its name and size, not its opening lines as a message card does (that comes from the
  server's rowField, which check results do not go through).
- No removal of a stored check file when a later report replaces it (the attachment store keeps it, as a replaced
  message file is kept).

## Coordination

- Ice Cream Kitty (#10696, repeatfix-10696): her hunks are the built refusal (about lines 1249, 1538) and setRepeat; mine
  are the `changed = {...}` object in markBuilt and setCheckResult. She agreed (m13502). Whoever merges second rebases.
- April (#10595 / kosmos#10592, unpushed): reads builtNote and taskchat for "new input since built"; `builtNote` is
  unchanged, so her logic reads what it read. Tell her before pushing.

## Tests

- engine/tasks.builtnotes-10697.test.js, server.check-file-10697.test.js, web.builtnotes-10697.test.js,
  cli.task-check-file-10697.test.js (16). Each proven able to fail by a mutation of the code it covers.
- docs/browser-checks/render-checkresults-8464.js extended: task 7 (built twice, a met check with a stored PNG).
