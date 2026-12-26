# builtage-11880: a long-built task with unreported checks says so on the task list

Card: joshualeestone/kosmos#11880 (feedback triage 12-26, one report on 0.8.77 Windows).

## What is already there (measured on origin/main fa930fd5d6)
- `kosmos task list <id>` (both CLIs, engine/tasklist.js builtTag) tags a built row
  `[built, waiting on ..., since <time>, not seen by the person]` (#9347, #11206 item 2).
- `--built` rows say what the mark waits on, since when, and seen or not (#7875).
- engine/builtunseentell.js (#11206 item 1) tells the builder ONCE, at 14 days unseen.
- Missing: nothing on the list says how many of the task's done-when checks were never reported,
  and the age is a timestamp the reader must compare by eye (the report's exact complaint).

## Change
- server.js, the list's seenOf (built rows of the plain list, every row of --built): add
  `builtChecks`, the board's own tasks.checkCounts(t) ({ total, reported, met } or null), so the CLI
  reads the count and never works it out (as landedInMain).
- engine/tasklist.js: `staleBuiltPhrase(x, now)`: "M of T checks not reported in N days" when
  ALL hold: the mark covers the reader (builtForCaller !== false), it was made 14+ days ago
  (STALE_BUILT_DAYS = 14, builtunseentell's UNSEEN_DAYS), the board sent builtChecks with T > 0 and
  M = T - reported > 0, and the row says not seen by the person since built (so not the person's own
  mark, and not an older board). Printed in builtTag (plain list, both CLIs: inside the [built ...] tag),
  and on --built, --mine and --all rows INSIDE the seen bracket, "(not seen by the person since built; 2 of 3
  checks not reported in 20 days)". A bracket of its own was refused by cli.task-listmarks-render-9203: a
  title could print it unquoted, while "built" is a mark word markwords already catches.
- A control built today, or with every check reported, or seen by the person: nothing extra.

## Decided
- Confirmation from the person = the board's seen-since-built record (taskseen), the same signal the
  row already prints. Rejected: the person's accept (buildAcceptedAt), which exists only for repeating
  tasks.
- The one-step nudge for the owning agent already exists (#11206's 14-day tell). A person-facing
  button on the board page is not built here: the report came from an agent reading the CLI list. That
  is the slice to file if a person asks for it.
- Age in whole days by elapsed time, as builtunseentell counts it, so the tell and the row agree.

## Weakest premise
That "unreported checks" means checks with no report at all (tasks.checkCounts' `reported`). A check
reported NOT met is reported; the row does not flag it. If the reporter meant "not reported met", the
count should be total - met instead.

## Validation (focused)
New engine/tasklist.builtage-11880.test.js (pure: rows in, words out, both arms and controls), the
existing tasklist and builtsince tests, server.js guards that read the list route, node-platform guard.
