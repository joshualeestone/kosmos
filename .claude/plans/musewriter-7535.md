# musewriter-7535: Meta Muse agents are named under "changed by"

Card: kosmos#7535. Branch `musewriter-7535`.

## What was measured first

Two real headless turns on this Mac (Muse Code 1.4.25, 2026-12-05), with the arguments `engine/muserun.js`
`turnArgs` builds, in a scratch workspace. The card comment of 12-05 22:49 CST has the table.

- No approval is asked for an ordinary edit in the agent's own workspace.
- The event before a write, `task.lifecycle.side_effect_intent`, names the tool (`tool:edit_file`,
  `tool:write_file`, `tool:bash`) and no file.
- The file is named only afterwards, in `tool.result`: `edit_facts: { tool_name, path, added, removed }`, the
  path relative to the workspace, 46 and 47 ms after the intent.
- Asked plainly to change a file, Muse used the shell, and that turn carries no `edit_facts` at all.

The first two turns ran with `--approval-mode on-request`. A third (after review 1) ran with `never`, as the
front runs every turn, and edited files in a folder OUTSIDE the workspace, which is where a project's files are:

- still no approval asked, and the same events;
- `edit_facts.path` is then the file's absolute path;
- the file's own change time against the result's stamp: 37 ms (edit_file) and 27 ms (write_file).

## What is built

1. `engine/muserun.js`: `editOf(event)` gives the path of a finished edit, or null. The stream watcher that
   already names the model also calls `onEdit(path)` for each such line; `runTurn` passes `input.onEdit`
   through, and never after the turn has settled.
2. `engine/musefront.js`: the front passes each path to `edited(workspace, sessionId, file)`.
   `makeEditReporter` resolves it in the workspace and runs the bridge with a new event, as the state reports do.
3. `bin/agy-report-bridge.js`: the event `KosmosFileChanged` becomes the keep request plus `after: true`,
   posted through the same proven send as a keep.
4. `server.js`, `POST /api/undo/keep`: with `after: true` no copy is kept (the file already holds the new
   text, and that copy would be offered as the way back); the writer is recorded as before.
   `filewriters.writerOf` already accepts a change up to 2 s before its record, so it is unchanged.

## Calls

- Record from the result, after the write. Rejected: recording at the intent (it names no file, so it would
  have to name every file in the folder).
- No undo copy for Muse. Rejected: rebuilding the old text from `edit_file`'s diff (one of two tools, and none
  of the shell).
- The same bridge and route, with a flag. Rejected: a new route (a second place that must find the agent, check
  the token and prove the board).
- A record sent after the write is dated by the file's own change time when that is within the last 10 s, read
  by the board from the file, never from the caller (`filewriters.noteWrite`, option `after`). The bridge may
  take several seconds (a new process, up to 1 s for its input, up to 3 s for the board's proof and the send),
  past the 2 s `writerOf` allows. Rejected: widening `SLACK_MS` for every provider. Only the record's date
  moves; the notice throttles and caches keep the real clock. It is not back-dated when another agent's record
  for the file is within 2 s of that change, and when that record is newer than the change it is left as it is
  (that agent is about to write). So a late report does not take a change another agent recorded just before
  (nobody is named then). A record from a minute earlier does not stop it. The file's time says when it changed, not who changed it: the person's own save in those seconds is
  credited to the agent that reports, and a caller can claim a change up to 10 s old where it was 2 s.
- One bridge process per edit, bounded in the front: past 8 bridges running a report is dropped, and a bridge
  still running after 15 s is stopped. A repeat of the same file is sent (another agent may have written it in
  between, and only the board can tell).
- A result line may be up to 4 MiB when edits are read (the diff rides on that line); 64 KB before.
- Weakest premise: three turns, one version, small files. A report that reaches the board more than 10 s after
  the write names nobody, and so does a result line over 4 MiB.
- What would change it: a Muse release whose intent names the file. Then the record moves before the write and
  the copy becomes possible.

## Tests

- `engine/muserun.edits-7535.test.js`: the captured lines, whole (only my scratch path replaced), read by the
  real reader. They record that day's Muse; they do not watch a later one (a Muse that starts naming the file in
  its intent changes no test). Also: a long result line is read, and a line past the cap is not.
- `engine/muserun.test.js`: `runTurn` tells `onEdit` during the turn and not after a stop.
- `engine/musefront.test.js`: the front passes the path on; a failing reporter does not end the turn.
- `server.musewriter-7535.test.js`: the reporter, the real bridge as a process, and a real board name the
  agent in the project's documents list; `after: true` keeps no copy with the undo switch on (control: the
  ordinary call does); a report four seconds late still names the writer (control: without the flag it does
  not); fifteen seconds and a minute do not; an unreadable event sends nothing; the reporter's bounds.
- `engine/filewriters-after-7535.test.js`: the dating and its 10 s bound; another agent's newer record is not
  taken; a back-dated record does not say an owner notice twice.

## Not covered

- A write made through the shell. Muse reaches for the shell readily, so many Muse edits will still show no
  name. The same is true of every provider.
- Windows. `engine/win32muse.js` runs the turn itself and passes no `onEdit`. For Homer.
- The undo copy for Muse, as above. With the undo switch on, a Muse edit also leaves no row in the undo index.
- The room notice of kosmos#7989 says a writer "was about to change" a file; for Muse the change has happened.
  Wording left as it is.
- How long the whole path takes on a loaded machine was not measured; the 10 s dating is the answer to that.
- A real Kosmos-run Muse agent in a real project has not been watched doing this. That is "behaviour measured",
  and it needs a Muse agent on a project after this is served.

## Review 1 (blind, no blocker, 5 warnings)

- W1 the recorded case (a file outside the workspace) was not measured: FIXED, third real turn, its lines are
  fixtures.
- W2 a result line over 64 KB named nobody: FIXED (4 MiB with an edit callback).
- W3 the 2 s allowance is spent on more than the write: FIXED (dated by the file's change, 10 s bound).
- W4 the end to end test could go red on a loaded machine: covered by W3's fix.
- W5 one process per edit with no bound: FIXED (a live cap; the repeat cap was removed in review 2).
- Nits: a line that only mentions edit_facts still names its model (fixed, tested); the claim that the fixture
  test watches future Muse versions was false (reworded); an unreadable event is now tested. Left: three
  asserts that a caught throw cannot fail (they state intent only).

## Review 2 (blind, no blocker, 3 warnings)

- W1 the file's time was passed as the recorder's clock, so a date in the past read a later notice stamp as not
  said and the owner notice went out twice (the reviewer measured it): FIXED, the date is its own value; tested.
- W2 a late report could take another agent's newer change: FIXED as above; the person's own save is not
  distinguishable and is stated under Calls.
- W3 the repeat guard hid a real second edit after another agent wrote in between: FIXED, guard removed.
- Nits fixed: a watchdog on a hung bridge; four seconds, not six, in the board test; the over-long line also fed
  in pieces; the stat is made only for a file inside a project; stale comments.

## Review 3 (blind, no blocker, 1 warning; "I would merge it")

- W1 a second late report for the same file undid review 2's guard (measured by the reviewer): FIXED, a record is
  never dated behind the same agent's own; tested.
- Nits fixed: another agent's newer record is left alone; the notice stamps are written from the real clock, as
  the comment said; wording. Left: the reporter adds its listeners two lines after counting the child.

## Mutations

Twenty-eight mutations of the new code against the five test files: twenty-six red (one more survived its first
run, an agent's own earlier record blocking the dating; its test was added and it is red now). Two survive. One
writes the notice stamps from the record's date and not the clock: review 3 found no failure it could cause, as
the date is never ahead of the clock. The other: removing the bridge's early return for an unreadable file-changed event. Nothing is
sent either way, because no state report is mapped for that event, so the line is a second guard.
