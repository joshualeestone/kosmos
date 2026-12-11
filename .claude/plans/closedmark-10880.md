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
