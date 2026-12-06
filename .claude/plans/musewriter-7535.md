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

Measured with `--approval-mode on-request`. The front runs turns with `never`. Not measured with `never`: I
take the result event to be the same, since it is the tool's answer and not the approval's.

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
- Weakest premise: two turns, one version. A result that arrives more than 2 s after the write is not
  attributed. Nothing here measures how often that happens on a slow turn.
- What would change it: a Muse release whose intent names the file. Then the record moves before the write and
  the copy becomes possible.

## Tests

- `engine/muserun.edits-7535.test.js`: the captured lines, whole (only my scratch path replaced). Pins that the
  intent names no file, so a Muse that starts naming it there fails this test and tells us to move the record.
- `engine/muserun.test.js`: `runTurn` tells `onEdit` during the turn and not after a stop.
- `engine/musefront.test.js`: the front passes the path on; a failing reporter does not end the turn.
- `server.musewriter-7535.test.js`: the reporter, the real bridge as a process, and a real board name the
  agent in the project's documents list; `after: true` keeps no copy with the undo switch on (control: the
  ordinary call does); a change a minute before its record is not attributed.

## Not covered

- A write made through the shell. Muse reaches for the shell readily, so many Muse edits will still show no
  name. The same is true of every provider.
- Windows. `engine/win32muse.js` runs the turn itself and passes no `onEdit`. For Homer.
- The undo copy for Muse, as above.
- A real Kosmos-run Muse agent in a real project has not been watched doing this. That is "behaviour measured",
  and it needs a Muse agent on a project after this is served.
