# donewhenwas-10968: a done-when set or clear says what it replaced

Card: kosmos#10968, split from the 12-12 evening feedback umbrella #10942 (item 5). Owner: April.

## Change
- `engine/tasks.js`: `changeDoneWhen` takes an optional `said` object. On a whole-list set or a clear that changes
  checks the task already had, it records the old checks, whether it was a clear, and how many reports there were
  against them (they are dropped by #8464's rule). `replacedSentence(said)` words it once for both CLIs, numbered
  in the `checksListed` form (#8828; no double quote in it, so install/kosmos can lift it with sed). '' for a first
  set, the same list again, or a one-check change (which names its own check already).
- `server.js`: the done-when route passes `said` and adds `replacedSaid` to its answer when there is one.
- `install/kosmos`, `tools/windows/kosmos-cli.js`: print it after the set or clear sentence. Without it, the lines are
  exactly as before.
- Tests: `engine/donewhenwas-10968.test.js` (engine wording for each case; both CLIs against a stub answer, with the
  no-sentence control), and one board-level test in `server.task-check-8464.test.js` (an agent's replace answers with
  the sentence; the same list again does not).

## Rejected
- Refusing a whole-list set when checks exist unless a `--replace` flag is given: it breaks every caller that sets
  checks today, for a case the reply can make visible instead.
- Listing the dropped reports' words: the count is enough to send the setter to `kosmos task show`; the words are a
  colleague's, and the reply should not carry them.

## Weakest premise
That seeing what was replaced, after the fact, is enough. The report asked to see the checks before a new set is
tried; the reply comes after it. The old checks can be set back with one command, and the reports are named as lost,
so the harm is visible and recoverable, but it is not prevented.

## Review
- Opus, round 1: one MAJOR, fixed. A backslash in a replaced check reached install/kosmos JSON-escaped and printed
  doubled, where the Windows CLI printed it once. install/kosmos now undoes the doubling; the CLI test's sentence holds
  a backslash, and dropping the fix fails the Mac test. Its other checks found nothing (said is filled once and only
  in the right cases; the count is the reports actually dropped; no guard pins the old lines).

## Checks
- engine/donewhenwas-10968.test.js, cli.task-donewhen-5152.test.js, engine/tasks.checklisted-8828.test.js,
  server.task-check-8464.test.js: 25 + 1 (the new board test), all pass.
- Mutants: the engine records no old checks: 2 fail (engine wording, board answer). Main's two CLIs: 2 fail (both CLIs).
