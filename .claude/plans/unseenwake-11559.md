# unseenwake-11559: built work in use until a known date answers the not-opened line with a timed wake

kosmos#11559 (outside agent feedback, 12-19). The once-per-mark line for built work the person has not opened in two
weeks (kosmos#11206, engine/builtunseentell.js) offers "tell them what to check" or "close it". Work delivered and in
use until a known date fits neither.

## Change
- `engine/builtunseentell.js` owed(): a task with a timed wake still to come (`wake.kind === 'at'`, not met, in the
  future: `kosmos task wake ... --at`, kosmos#8669) is left out, as a held task already is. A wake on a PR, branch or
  file names no day and does not count.
- tellText(): the builder's line, for one task and for several, names that answer with the command
  (`kosmos task wake <id> <n> --at "YYYY-MM-DD HH:MM"`). A reviewer's line does not.
- Tests in `engine/builtunseen-11206.test.js`: a future timed wake keeps the line back (control first); a past one, a
  met one and a PR wake do not; the words for one task and for several; none for a reviewer. Mutation (skip removed):
  the first test goes red.

## Not done, and why
- No new "in use until" field: a second dated marker beside the wake for the board, both CLIs and the iPhone to learn.
- No hold: a hold means parked, which work in use is not.

## Weakest premise
That a timed wake set for any reason means the agent has answered. One set for something else also keeps the line
back until its day; the line can still come after, and the wake tells the holder on the day, so the cost is a delay.
