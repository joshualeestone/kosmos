# kosmos#11937: task list for sweepers (--ids, --json, --since)

## Problem
A sweeper of built tasks (PM or reviewer agent) had only the display format of `kosmos task list` to parse, and no way
to ask for only what was marked built since it last looked.

## Change
- `engine/tasklist.js` `sweepLines(body, 'ids'|'json', opts)`, plus `sinceMs` and `SINCE_WORDS`, and a `sweep` verb
  for install/kosmos. The one copy both CLIs run.
- `install/kosmos` and `tools/windows/kosmos-cli.js`: `--ids` or `--json` and `--since <time>` are taken out of the
  `task list` words wherever they sit, so every existing check reads the rest unchanged. Help gets one line.
- Test: `cli.task-list-sweep-11937.test.js` (engine, then both CLIs against a real board).

## Decided
1. **--ids prints numbers only, one per line; across projects `<project-id> <number>`.** A number alone is not unique
   across projects, so a sweeper could not act on it. Rejected: numbers only everywhere (ambiguous), `project#n` (one
   more shape to parse).
2. **--json is the board's own answer with the rows the list would show**, `count` matching, and `since` added when
   given. Rejected: the raw answer unchanged, because the plain project list leaves finished tasks out and --ids
   follows the list, so the two outputs would disagree.
3. **--since <time> keeps tasks whose builtAt is strictly later**, a time the caller passes. No per-agent "seen" record
   exists (engine/taskseen.js is the person's view), so "since I last looked" would need new board state and a
   definition of looking. A date alone is midnight UTC; a time without Z or an offset is refused, since it would read
   as whatever clock ran the list.
4. **--since needs --ids or --json.** On the printed list, counts, the "board counted N" line and the left-out-states
   note would not say a filter was applied. Rejected for now: filtering the printed list (a follow-up if asked).
5. **The same older-board checks run first** (acrossLines / compactLines / the --state check), so an older board's
   whole list is never printed as the numbers asked for.
6. **CLI side only, no server change**, so a newer CLI works against an older board that sends builtAt.

## Weakest premise
That sweepers keep their own last-sweep time. If they want the board to remember it, that is a per-agent seen record,
a follow-up that does not replace this.

## Verified
- New test 9/9. Controls: `>=` in the since filter -> 3 fail; Mac sweep branch disabled -> 3 fail; both restored.
- 67 test files naming the task list code: 1224 tests, 1202 pass, 0 fail.
