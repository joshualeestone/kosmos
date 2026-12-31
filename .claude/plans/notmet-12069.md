# notmet-12069 (kosmos#12069)

From the 12-31 feedback triage: `kosmos task check` takes `met|unmet`, while `task show` prints an unmet report as
"<name> says not met". An agent searched for the word it typed and missed every not-met report.

## Change
- Both CLIs (install/kosmos `_task_check_groups`, tools/windows/kosmos-cli.js `checkGroups`) take `not-met` and
  `"not met"` (one argument) as `unmet`, turned into `unmet` as soon as the verdict is read, so every later rule
  (--moved-to only on unmet, --file only on met) applies unchanged. Exact spellings only: `Not met`, `notmet`,
  `not  met` are still refused.
- The usage line's first group names `met|unmet|not-met`. The second group and the agent nudges stay as they were
  (a test pins the second group; the nudges teach the canonical word).
- The board is unchanged: it receives `met: false` as before.

## Rejected
- Changing the printed sentence to "unmet": it reads worse to a person, and the board, page and phone all print
  "not met", so that would be many surfaces for one CLI word.

## Tests
- cli.task-check-8464.test.js: two sends (not-met; "not met" with --moved-to) and four refusals (notmet, Not met,
  not  met, not-met with --file), run against both CLIs. Mutation: without the bash line 2 fail; without the Windows
  line 1 fails.
