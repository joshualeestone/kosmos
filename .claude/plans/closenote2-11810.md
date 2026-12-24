# closenote2-11810: leftovers from #11805's capped review of `task close --note`

Branch stacked on closenote-11805 (PR #11811). The PR for this branch opens only after #11811 merges.

## What changes
1. **A note that starts with `--`.** Both CLIs refuse the word after `--note` only when it is exactly one of close's
   own options (`--with-built`, `--not-run`, `--no-longer-needed`, `--replaced-by`, `--note`). `--note --not-run`
   is a slip and is still refused. Evidence such as "--with-built closed both seats" is now a note.
2. **The order of the 429.** On the close route, the hourly task message limit for a process's note now runs after
   the body's 400 checks (withBuilt, notRun, noLongerNeeded, replacedBy combinations). It is still refused before
   anything closes. A replacedBy that is not a task number, or a task that does not exist, is checked later by
   tasks.close, so at the limit those still get the 429.
3. **Control characters are blank everywhere.** The route and the Windows CLI count control characters (U+0000 to
   U+001F, U+007F) as blank, as the Mac CLI already does. Not the same everywhere: JS trim() also treats Unicode
   spaces (U+00A0, U+3000) as blank and the Mac's byte check does not, so a note of only U+00A0 is refused locally
   on Windows and by the board's 400 from the Mac. Nothing closes either way; kept, because narrowing the board's
   blank to ASCII would accept a note a person cannot see.

## Decided, rejected, weakest premise
- Chose an exact option list over a `--` escape (`--note -- "--x"`). The escape adds a rule people must learn for a
  rare case, and the slip it guards against is exactly one of the five option names.
- Rejected: refusing any word that starts with `--` (that refused real evidence, which was the finding).
- **Weakest premise:** that a word after `--note` which is not one of close's options is never a typo of one (a
  note of `--not-rn` is taken as the note). The close still happens as asked and the note is visible in the
  task's history, so the cost is a misfiled word, not a wrong close.
- Not changed: a no-op re-close at the limit still gets a 429 rather than "closed already" (the limit is checked
  before the close, and moving it after would let a note be recorded past the limit). The tokenless writer stays
  the residual #11805 named.

## Tests
Three new tests in cli.task-closenote-11805.test.js (both CLIs on a real board, plus the route), each perturbed and
seen to fail.
