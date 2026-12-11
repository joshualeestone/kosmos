# kosmos#10803 slice 3: test agents' tasks that outlive their test board

## Finished looks like
On Windows, the person's own board, a minute after it starts, deletes each test agent's task in Task Scheduler's
`KosmosSandbox\` folder whose test board is provably gone: the task's line names that same task (name and world), its
data folder (field 8, kosmos#9764) is a full path inside this account's temp folder, and both that data folder and the
startup file the task runs are missing (lstat; any error but "not found" keeps it). Everything else is left alone. A
test board deletes nothing (guardBoot). The person sees nothing; it is housekeeping.

## Why not at removal
Removing an agent disables its task on purpose, so Restore can turn it back on (engine/remove.js); the same on the
person's board, on test boards and on the Mac. The leftover worth fixing is the test board's tasks once the test board
itself is gone: today only an uninstall sweeps that folder (kosmos#10190). Call and rejected options: comment
7634825250 on the card.

## Changes (after review 1)
- engine/win32job.js
  - `argTokens(argStr)`: the quoted tokens of a task's argument line, shared by `taskSpec` and the sweep.
  - `deadSandboxTaskWhy(path, argStr, ctx)`: null when the task may go, else why it stays (unread, name, no-root,
    not-temp, present).
  - `sweepDeadSandboxTasks({ limit, reads, state, temp })`, async: one listing, then each definition read and each
    delete through runAsync (off the board's thread); at most 60 reads and 20 deletions a call.
- server.js: on win32, a real board only, 60 s after start (timer unref'd), runs the sweep once; one stderr line names
  how many it removed; a failure is one line.

Review 1 changed: "parent folder present" replaced by "inside temp, and the startup file gone too" (test boards delete
their whole temp folder, so the parent rule rarely fired; a link, a mount or a removed drive could defeat it); lstat
instead of existsSync; a name check; reads off the event loop and capped.

## Tests (engine/win32job.sweep-10803.test.js, 8)
- deletes a gone test board's task; keeps a live one.
- a named world's task is read at its own field 8.
- keeps: outside temp, an unsure read, the startup file still present, no data folder, unreadable, odd path, a line
  naming another task.
- the person's own Kosmos\ task is outside the sweep even with its data folder gone.
- a sandboxed process deletes nothing and does not list; an unreadable list sweeps nothing.
- the limit and the read cap hold.
- taskSpec reads the same after the shared token reader.

## Not in this slice
Slice 2 (a test board on the real home rewrites the real ~/.claude/settings.json hooks) waits on Homer's answer.
