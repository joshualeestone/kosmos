# backonskip-11603: the back-on line fires when the board skips a prompt report over a wait

Addresses #11603. Card claimed by April (Splinter, 12-20 13:41).

## What was measured (on the card)

On the Windows seat, 0.8.68: three sessions told "reporting is OFF" at a crash restart (13:25:28) kept their marks, and
no later prompt said reporting was on. A hand run of the installed hook for one of them showed the board answering the
prompt's working report with 200 `recorded:false, skipped:"waiting"`: that agent has been `needs_you` since 12-18, and
the board keeps a standing wait on a person over an automatic report (#900). The back-on line (#10422) waited for
`verdict.ok`, which needs `recorded:true`, so an agent waiting on a person was never told.

## Decision

The back-on line fires when the board heard the report: recorded, or answered 2xx with its own `skipped`. The board
sends `skipped` only from engine/selfreport.js's keeps, reached only after server.js has authenticated the sender, so a
skip proves the board is up and knows the agent as well as a recorded report.

- Rejected: making the board record an automatic working over a standing wait (that is #900 and #1058, fixed twice).
- Rejected: clearing the mark on any 2xx (a 200 refusal without a skip, such as a report the board could not tie to an
  agent, does not show reporting works).
- Also changed, same check: the #9601 away retry (the missed startup summary) waited on `verdict.ok` too, so it never
  ran for an agent waiting on a person. It now runs on a heard report.
- The sentence now says the board "answered" this prompt's report, not "recorded", which is true of both.

## The change

- engine/kosmos-report-hook.js: `boardHeard(verdict)` (exported); the UserPromptSubmit block uses it for the back-on
  line and the away retry; BACK_ON_SENTENCE wording; comments.
- engine/kosmos-report-hook.backonskip-11603.test.js: new, 8 tests.
- engine/status.js: a comment (reportsOffFields: the hook now removes the mark at a prompt the board answers, so a
  waiting agent's reportsOff badge clears on a skip too; review 1).

## Tests

- New file: a skipped prompt says reporting is on once and clears the mark; controls: a 200 refusal with no skip, a skip
  inside a 403, 500 or 421 answer, each say nothing and keep the mark; boardHeard verdict by verdict; the away read is
  asked again at a skipped prompt.
- Also (review 1): a skipped prompt of another conversation drops the mark unsaid; a lost turn end at a skipped prompt
  is told in the same one object.
- Mutant: boardHeard as `v.ok` only fails 5 of 8.
- Existing back-on files: kosmos-report-hook.backon-10422.test.js and reportsoff.win32-10422.test.js pass unchanged.

## Weakest premise

That every `skipped` the board sends comes after authentication. Measured today: the only writer of `skipped` on this
route is server.js 24463, after `resolveAgentSender`. A future skip added before authentication would wrongly count.
