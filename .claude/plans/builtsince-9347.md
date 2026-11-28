# builtsince-9347: a built task's list row says since when it has waited

Card: kosmos#9347. Owner: Baron Draxum (night shift, claimed 17:3x CST 2026-11-28).

## Measured before building (is the card still live?)
- Tasks view row: ALREADY says "Marked built by X <ago>" (web/index.html, builtLine). Not changed.
- `kosmos task show`: ALREADY prints "Built: <local time>, by X" (engine/tasklist.js showLines). Not changed.
- `kosmos task list --built` (one project) and `--all --built`: said only "built" and whether the person had seen it.
  This is the live gap, and it is the view a coordinator compares waits in.

## Change
- engine/tasklist.js: builtSinceWords(x) = " since <local minute>" from builtAt (the latest mark), nothing when
  builtAt cannot be read. waitsWords' built branch appends it (all three waits: review, person, release), so the --all
  row reads "(last activity today; waits on a review and close since 2026-11-28 17:35)". A one-project built row gets
  "(waits on ... since ...)" before the seen words, only when the time can be read.
- Tests: engine/tasklist.builtsince-9347.test.js (new). Expectations updated in engine/tasklist.next-8576 and
  server.builtwaiting-8934 (the exact minute, from the fixture's own time), and in cli.task-list-compact-6761,
  -across-7057 and -mine-7992 (an unstamp helper checks the real board's minute is from this run, then compares exactly).
- A one-project row uses only the built wait words (builtWaitPhrase), never the rest of waitsWords, so hold words
  cannot leak into it. A mark that does not name the caller (builtForCaller false, #9177) gets no wait words there:
  it does not cover the caller's part. Today only --mine sends that field, and every --mine list goes through
  acrossLines, so the case is unreachable from the one-project list; the guard keeps it honest if that changes.

## Decided, not missed
- The task's own page (web/index.html builtWords) keeps no time: the Tasks row already shows it, and a web change
  needs browser checks on Mortals, which the 0.8.33 cut holds tonight. Left for a follow-up if anyone asks.
- "How often the person was asked" (optional on the card): needs its own record; not built.
- Rejected: a relative "3 hours ago" in the CLI. The CLI already uses local minutes everywhere (whenWords), and an
  agent reading the list can compare minutes; a relative phrase would also need a `now` in compactLines.
- Weakest premise: that the board sends builtAt on every built-list row (seenWords already reads it there, and the
  real-board CLI tests show the minute, so it does today).
