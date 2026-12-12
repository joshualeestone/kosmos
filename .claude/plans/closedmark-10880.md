# closedmark-10880: delivered files outlive their task (kosmos#10880)

## Problem (measured on origin/main 2026-12-11)

- `setClosed` drops every BUILT_FIELDS entry (tasks.js `if (after) changed = withoutBuilt(changed)`), and
  `builtFiles` / `builtFilesAt` are among them. So a close deletes the record of what the task delivered.
- `kosmos task files` (#8214) reads only the built list (state=built), so a closed task's files are never checked again.
- `setBuilt` refuses a closed task ("that task is closed already, so it is not waiting on anything", tasks.js), so a
  file changed after its task closed cannot be marked again.
- `setCheckResult` refuses a closed task ("that task is done, so its checks can no longer be reported").

## Call

The card offers two asks, either enough to start. This branch builds the second (a register of delivered files that
outlives the task), plus the file half of the first (a new file mark on a closed task, kept as history, no reopen).

Slice 1 (this branch):
1. On close, the built mark's files are kept as `deliveredFiles` (not a BUILT_FIELD, so a close and a reopen keep it).
   Each entry is the builtFiles entry plus `at` (when it was marked). Entries already there are kept; at most
   DELIVERED_KEEP (20), oldest dropped first.
2. `kosmos task built --file` on a closed task records the files into `deliveredFiles` (the earlier entry for the same
   name stays, as history) and leaves the task closed. A mark on a closed task that sends no file is still refused, with
   the same words. The task's activity records it (taskchat kind 'files-marked-closed').
3. `kosmos task files` checks closed tasks' latest `deliveredFiles` entry per name too, each labelled closed.

Slice 2 (separate PR, a sub-card): a corrected check report on a closed task, kept as history (the earlier report stays
visible). Left out here so this PR stays reviewable.

## Rejected

- Reopening the task to mark it: the card says that is the workaround people avoid (it puts a finished task back in
  everyone's queue).
- Keeping BUILT_FIELDS through a close: every reader treats builtAt as "built, waiting", so a closed task would read as
  waiting again.

## Weakest premise

That `task files`' readers accept extra rows for closed tasks. The CLI prints two lines per task; old CLIs read the
`tasks` array only, so closed rows go in a separate `delivered` array an old CLI ignores.

## What would change my mind

The person preferring the corrected-check half first (then slice 2 goes first).

## Review 1 (opus) changes

- Opt-in: a closed-task file mark is recorded only when the caller sends `closed_files: true` (both CLIs from this
  branch do). An older CLI gets the 409 it always got, instead of a 200 it would print as "Marked ... built".
- `--commit` or `--waiting` with a closed-task file mark is refused (nowhere to put them), not silently dropped.
- Not a built mark anywhere on the server: no phone notice, no community prompt, no breaker count, no holder re-sync.
- The task activity records it: kind `files-delivered` (names as one line of text), phrased the same on the page and
  in the CLI (engine/taskactphrase.js and web/index.html tkActPhrase, checked by engine/taskactphrase.test.js).
- A close keeps what `filesOf` reads (a stale list from an older board is not kept; a pre-#9105 single file is).
- The cap drops history before any file's only mark.
- The built list's query is `closedfiles=1` and its key `closedDelivered` (`delivered` already names who was told).
- Deferred: a bound on how many closed rows `task files --all` reads. Each row is one small object; the sweep already
  opens one file per row, so the cost is the files, which the person asked to check.

## Review 2 (sonnet) changes

- Only an agent the task was given to (any part), or one that sent one of its kept files, may add to a closed task's
  record; any other member is refused with the closed words, as before.
- A new file name past DELIVERED_KEEP (20) is refused on a closed task, so no file's only mark is pushed out; a file it
  already has still takes a new mark (history goes first).
- The iPhone app's activity phrases (ios/Kosmos/TaskPageLogic.swift) get files-delivered too; ios.board-parity-7084
  checks them word for word against the page.
- Deferred, checked: other readers leaking deliveredFiles paths. Every list and page view goes through
  withoutLocalPaths (projects.js withParts, pageTask), the one strip, which now covers deliveredFiles.
- The phone-notice guard line in server.js is kept byte for byte (server.builtwaiting-8934 pins it); the closed-task
  check sits on the inner line.

## Review 3 (opus) changes

- A task closed by its last part (writeParts, via setPartClosed) keeps its files as deliveredFiles too, through the
  same keepDeliveredOnClose helper setClosed uses, so the two close paths cannot drift.
- keptDelivered's cap drops only history: a file's latest mark is never dropped. The list can exceed 20 only when a
  close carries new names (a reopen, build and close again); a closed-task file mark that would do so is refused.
- The closed-task name count goes through keptDelivered, so an unreadable entry takes no room.
- task files' total names each half: "1 built task and 1 closed task", and leaves out a half with none.
- Both CLIs print the per-file "Fingerprint sent" and path-not-sent lines on a closed-task mark too.
- Deferred NIT: the note is kept on each file entry of a multi-file mark. task files does not print it, and one
  entry per file keeps each file's record whole when older entries are dropped.

## Review 4 (sonnet) changes

- The closed-task rows on the built list are the 50 most recently closed (CLOSED_DELIVERED_MAX), newest first; the
  board sends closedDeliveredMore when it left some out, and task files says how many were not checked. This replaces
  the review-1 deferral of the unbounded rows.
- A test pins that no page or app source asks for closedfiles (the rows carry local paths, as the built rows on this
  route already do), with a control that the same search finds it in both CLIs.
- NITs left: the "again" in "sent X again after it closed" also reads for a first file sent after close (it is still
  a file sent after the task's work closed); the filter-then-pop lookup is at most 20 entries.

## Review 5 (opus) changes

- The 20-file refusal on a closed task counts only NEW names, so a record a close took past 20 still takes files it has.
- A changed file mark on a closed task counts toward the built route's runaway breaker (it is a write all the same);
  server.deliveredfiles-valve-10880.test.js runs it with a cap of 2. This reverses the review-1 call to leave it out.
- An agent with no part in a closed task gets its own refusal words instead of the plain closed ones.
- A close of a task that was already closed does not rewrite its kept files.
- NITs left: "again" in the phrase (see review 4); deliveredRows' title fields; task show does not print kept files
  (task files is where they are read; a follow-up if task show should).

## Review 6 (sonnet) changes

- A route test: the page's Tasks view (view=tasks) and the project view serve a closed task's kept files with no path
  anywhere in the response; it goes red with the deliveredFiles strip switched off.
- Deferred: an agent named in a kept file's `by` may add to the closed task after it leaves the task. Names are how the
  board knows every holder; a reused name inherits a holder's part the same way. The sender arm is tested.
- Deferred: the "review N" comment markers follow this repo's convention (kosmos#NNNN review N).

## Review 7 (opus) changes

- deliveredRows sorts and reports by closedAtOf, so a task closed by its last part (no top-level closedAt) is not the
  first left out under the 50-task limit.
- A file sent again from a new path with the same contents is recorded, so task files checks where it is now.
- The two CLI comments on task files say "built or closed", as the help does.
- NITs left: a note sent with unchanged files is not kept or said; a reopen-build-close cycle can grow the record past
  20 names (each cycle adds at most the mark's 20 files, and only the person cycles a task).
