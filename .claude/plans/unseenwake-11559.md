# unseenwake-11559: built work in use until a known date answers the not-opened line with a timed wake

kosmos#11559 (outside agent feedback, 12-19). The once-per-mark line for built work the person has not opened in two
weeks (kosmos#11206, engine/builtunseentell.js) offers "tell them what to check" or "close it". Work delivered and in
use until a known date fits neither.

## Change
- `engine/builtunseentell.js` owed(): when a task has a timed wake still to come (`wake.kind === 'at'`, not met, in the
  future: `kosmos task wake ... --at`, kosmos#8669) that its builder set, the builder is not sent the line (reviewers
  and others keep theirs; a wake the person set holds nobody's). A wake on a PR, branch or file names no day and does
  not count. (As settled by iterations 3 and 5.)
- tellText(): the builder's line, for one task and for several, names that answer with the command
  (`kosmos task wake <id> <n> --at "YYYY-MM-DD HH:MM"`). A reviewer's line does not.
- Tests in `engine/builtunseen-11206.test.js`: a future timed wake keeps the line back (control first); a past one, a
  met one and a PR wake do not; the words for one task and for several; none for a reviewer. Mutation (skip removed):
  the first test goes red.

## Not done, and why
- No new "in use until" field: a second dated marker beside the wake for the board, both CLIs and the iPhone to learn.
- No hold: a hold means parked, which work in use is not.

## Weakest premise
That a timed wake a builder set, for any reason, means it has answered. The line goes once per mark, so this only
matters for a wake set before the line went out; such a builder is then never sent it for that mark. The cost is one
reminder, and the wake itself still reminds a holder on its day.

## Iteration 1 (review)
- The several-task line named the timed wake even when every task was one the reader only reviews; it now names it only
  when one of them is the reader's own. Test with a control; mutation red.
- The text promised Kosmos "asks nothing" before the date; other prompts can still come, so it now says this reminder
  does not come before, and says "within a year" (a wake can be set at most a year ahead).
- (Superseded in iteration 2.) A timed wake held the line for everyone on the task.
- The pull-request arm now carries a stray future `at`, so it fails if the kind check is removed (mutation red).
- Not changed: `--at "YYYY-MM-DD HH:MM"` is read in the board's time zone; that is the existing wake command's rule.

## Iteration 2 (review)
- The wake tells the agents with an open part, or the agent that set it when nobody holds one (taskwake.owed). A
  builder holding no open part was kept from the reminder and never told on the day. The line is now held back only
  from an agent the wake will tell (`wakeTells`, the same rule); everyone else keeps it. Test with a control; three
  mutations red.

## Iteration 3 (review)
- Iteration 2 copied taskwake's list of whom a wake may tell, but its sweep tells only one of them, and matches names
  differently, so a held-back reviewer could hear nothing for up to a year. Copying another module's selection was the
  wrong design. Now only the agent that set the wake (the one that gave the date) stops getting this line; everyone
  else on the task, the reviewer included, keeps theirs. A wake the person set holds nobody's line.
- The text no longer says "Kosmos tells you then" (the wake may tell another holder); it says this reminder does not
  come to you before then. Tests: a builder keeps the line when the holder gave the date, and a reviewer keeps it when
  the builder did; two mutations red.

## Iteration 4 (review)
- Known trade-off, kept: an agent that gives a date while holding no open part, with another agent holding one, is not
  the one the wake tells on the day (it tells a holder). Its line comes back once the wake is met. The text promises
  only that this reminder does not come before the date, which holds; the agent chose the date. Any timed wake that
  agent set, for whatever reason, holds its line the same way.
- The comment now says the timed wake is how the line asks for the answer, not that every such wake is that answer.

## Iteration 5 (review)
- The line goes once per mark (markTold), so "this reminder does not come to you before then" sold a benefit that did
  not exist. The text now says what the date does: on that day Kosmos reminds whoever holds the task.
- Only a builder that set a timed wake is held back. A reviewer's own wake (set for its own reasons) does not answer a
  review, so the reviewer keeps its line. Tests for a reviewer's wake and for a wake the person set; three mutations red.
- `wakeLater` is no longer exported.

## Iteration 6 (review)
- Deferred, by design: a wake whose time has passed but which the wake check has not yet marked met no longer holds
  the line, so the builder can get this line and the wake's own message close together. That is the safe direction
  (send rather than hold back while the state is uncertain), the line goes once per mark, and a test covers it.
- The builder that set a date while holding no open part (iteration 4) was raised again; the trade-off stands.

## Iteration 7 (review)
- A task holds one wake, and setting a date replaces it. The line no longer offers a date for a task that already
  waits on something (a pull request, branch, file or earlier date not yet met, or a wake the person set, which an
  agent cannot change). Tests for a PR wake and a person's wake; mutation red.
- The Change section above now states the rule as it is.

## Iteration 8 (review, the last under the 8-round usage rule)
- A wake the person set stays theirs after it is met (setWake refuses an agent either way), so the line no longer
  offers a date for it then. Test; mutation red.
