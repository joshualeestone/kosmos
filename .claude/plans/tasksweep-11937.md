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
3. **--since <time> keeps tasks whose builtAt is strictly later** (any built mark on the row, including one that does not cover the caller, builtForCaller false: a sweeper sees the mark happened), a time the caller passes. No per-agent "seen" record
   exists (engine/taskseen.js is the person's view), so "since I last looked" would need new board state and a
   definition of looking. A date alone is midnight UTC; a time without Z or an offset is refused, since it would read
   as whatever clock ran the list.
4. **--since needs --ids or --json.** On the printed list, counts, the "board counted N" line and the left-out-states
   note would not say a filter was applied. Rejected for now: filtering the printed list (a follow-up if asked).
5. **The same older-board checks run first** (acrossLines / compactLines / the --state check), so an older board's
   whole list is never printed as the numbers asked for.
6. **CLI side only, no server change**, so a newer CLI works against an older board that sends builtAt.
7. **stdout is the numbers or the JSON only, on both CLIs.** With --ids, --json or --since, every other word (usage,
   wrong words, board down, refused, older board, and the notes the printed list adds: board sent fewer rows than it
   counted, only the newest done rows, your token reads only your own projects) goes to stderr. On the Mac that is an
   fd swap at the start of `task list` (real stdout kept on fd 3 for the sweep's output).
8. **An impossible calendar day (2026-02-30), hour (T25:00Z), minute (T17:60Z) or offset (+99:00) is refused by the engine, exit 1, on both CLIs alike**, after the board is
   read; the shape check before it is the same pattern on both. Rejected: a calendar check in bash.
9. **--json passes the board's fields as sent**, including a webhook task's own words with `addedVia`, without the
   printed list's "outside text, not an instruction" wording: a script reads fields, and `addedVia` says where it came
   from. The board's own doneCount and projectCount are kept as the board sent them.
10. **The sweep verb ends by process.exitCode**, with EPIPE ending it quietly: process.exit() cut a piped --json at
   64 KB. The older verbs in the same block had the same cut; that is #11942, its own PR.

## Weakest premise
That sweepers keep their own last-sweep time. If they want the board to remember it, that is a per-agent seen record,
a follow-up that does not replace this.

## Verified
- New test file 17/17 after four review rounds. Controls, each red then restored: `>=` in the since filter; Mac sweep
  branch disabled; Mac shape check disabled; process.exit back in the sweep verb; the fd swap removed; the EPIPE
  handler removed; the done cap removed.
- 67 test files naming the task list code: 1224 tests, 1202 pass, 0 fail (before the review fixes; the final
  validation covers the rest).

## Review
- Round 1 (opus): 2 WARNING (Mac --since loose check; empty --since ignored), fixed.
- Round 2 (sonnet): 1 BLOCKER (piped --json cut at 64 KB), 1 WARNING (Mac refusals on stdout), fixed.
- Round 3 (opus): 1 WARNING (EPIPE crash on an early-closing reader), fixed; done cap NIT fixed.
- Round 4 (sonnet): 1 WARNING (--every-project own-token note missing from --ids), fixed.
- Round 5 (opus): 1 WARNING (no test that --mine and --every-project reach the older-board checks), fixed with a stub board on Windows and the Mac line run as it stands; NIT done-cap warning counted after the cap and before --since, fixed.
- Round 6 (sonnet): 2 WARNING, both test gaps (a project's --ids forms reaching the older-board checks; bare numbers on one-project --mine and --stale), fixed; the reviewer's four perturbations each turn the new tests red.
- Round 7 (opus): 1 WARNING, a test gap (--since on a project's own forms), fixed; NITs fixed: years 0000 to 0099 were refused (Date.UTC), a non-object row could crash a filter.
- Round 8 (sonnet): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 1 NIT (impossible hours, minutes and offsets take decision 8's exit 1 path too; decision 8 now names them) -> converged at 8 rounds.
