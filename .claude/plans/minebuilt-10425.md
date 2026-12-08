# minebuilt-10425: an agent's own task lists say what is built and waiting, and since when

Card: joshualeestone/kosmos#10425 (Splinter routed, 2026-12-07; from the 0.8.51 check of #8917 and #9347).

## Finished looks like
1. `kosmos task list <id> --mine` with none of the caller's tasks open but some built prints, after
   "No open tasks of yours in <id>.", how many of the caller's tasks are built and waiting and the command that lists
   them (`kosmos task list <id> --mine --built`). Both CLIs (both print engine/tasklist.js acrossLines).
2. The plain `kosmos task list <id>` row of a built task carries its built time in the same words `--built` uses
   ("since <local time>"), in both CLIs, from one engine function.
3. A test for each, failing on main.

## Decisions
- The board sends the count (`builtMine`) on the mine list of the open group only, from the same scoped rows
  (tasks.inListOrder(scoped, 'built', mineWho)), so it costs no extra read. An older board sends none and the line is as
  before.
- One `builtTag(x)` in engine/tasklist.js; install/kosmos's inline list and the Windows CLI call it, and keep their own
  tag when the module cannot be loaded. The time is builtSinceWords (the latest mark), nothing when unreadable, so a
  row with no readable time prints as before.
- Only the one-project --mine line names the count (the card's ask). The --all --mine line is left as it is.

## Steps
1. [ ] server.js builtMine; tasklist.js acrossLines line; builtTag.
2. [ ] install/kosmos and tools/windows/kosmos-cli.js call builtTag.
3. [ ] Tests; review; PR.
