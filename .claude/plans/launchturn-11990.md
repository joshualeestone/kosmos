# launchturn-11990: turnSince leaves out a launch idle

Card: kosmos#11990 (follow-up to #11982 / PR #11985 and #11983 / PR #11986, both merged 12-30).

## Call
- `turnSince`'s turn test excludes `isLaunch` rows (an automatic idle marked `turn: 'launch'`), as it already excludes
  'started'. gateDebt ends a debt on a start after the LATEST owe; turnSince counts from the FIRST owe, so this matters
  for a relaunch between two owes.
- A launch idle also ends a notice turn's span exclusively, as 'started' does (a new session is not the notice's turn).
  Without it, a marked notice turn with no reported end would swallow an outside turn after a relaunch.
- The stale "Known miss (kosmos#11983)" comment is replaced.

## Rejected
- Leaving it: the comment on main described a fix that has since landed.

## Weakest premise
- A launch idle is never the end of real work: #11983 writes it only at an agy launch or a new Muse conversation.

## Tests
- instructionreread-ride-11717.test.js: two tests (pass-level quiet with an unmarked-idle control; pure turnSince arms
  with controls, including the notice span). Each code change mutated away turns them red (2 fails, 1 fail).
- Related files: 194/194.

## Review log
- Round 1 (opus): CLEAN at B/W/C. NIT 1 taken (comment: a resumed Muse start is unmarked and still counts). NIT 2 not
  taken (selfreport.js turnOf comment lists readers; incomplete, not false; that file is in open PR #11987). Out of scope,
  predates: a relaunch after a send and before any busy row can have its first busy row taken as the notice's wake (as
  a 'started' row can); normally the launch ends the debt first.
- Round 2 (sonnet): CLEAN at B/W/C. NIT taken: the pass-level control now asserts the notice was typed (sent.length 1),
  not only "not quiet"; proven red with isLaunch widened to every automatic idle.
