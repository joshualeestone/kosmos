# kosmos#10803 slice 3: test agents' tasks that outlive their test board

## Finished looks like
On Windows, the person's own board, shortly after it starts, deletes each test agent's task in Task Scheduler's
`KosmosSandbox\` folder whose data folder (field 8 of its task line, kosmos#9764) is gone while the folder that held it
is still there. A task whose data folder exists, whose line carries no data folder, or whose definition cannot be read
is left alone. A test board deletes nothing (guardBoot refuses). The person sees nothing; it is housekeeping.

## Why not at removal
Removing an agent disables its task on purpose, so Restore can turn it back on (engine/remove.js); the same on the
person's board, on test boards and on the Mac. The leftover worth fixing is the test board's tasks once the test board
itself is gone: today only an uninstall sweeps that folder (kosmos#10190). Call and rejected options: comment
7634825250 on the card.

## Changes
- engine/win32job.js
  - `argvFromTaskXml(xml)`: the quoted tokens of a task definition's <Arguments>, shared by `taskSpec` and the sweep (one
    derivation).
  - `sweepDeadSandboxTasks({ exists, limit })`: product only; lists `KosmosSandbox\` (kosmosFolderTasks), reads each
    test-agent task's definition by path, and deletes it with `removeSandboxTask` when its data folder is gone and the
    parent is present. At most `limit` (20) deletions per call. Returns `{ swept, kept }` for tests and the log line.
- server.js: on win32, a real board only, 60 s after start (timer unref'd), runs the sweep once; one stderr line names
  how many it removed, nothing when none.

## Tests (engine/win32job.sweep-10803.test.js)
- deletes a task whose data folder is gone and parent present; keeps one whose folder exists.
- keeps: no data root on the line; parent gone too (an unplugged drive); unreadable definition; a path not of the
  test-agent shape.
- a sandboxed process deletes nothing and does not even list.
- the limit holds.
- taskSpec still reads the same (argvFromTaskXml refactor).

## Not in this slice
Slice 2 (a test board on the real home rewrites the real ~/.claude/settings.json hooks) waits on Homer's answer.
