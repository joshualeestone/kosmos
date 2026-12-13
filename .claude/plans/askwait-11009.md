# askwait-11009: an agent's open questions to its person with their ages, and a summary reminder after any work

Card: kosmos#11009 (from 12-13 feedback). Design call on the card (comment 7677490111).

## Finished looks like
1. `kosmos asks` (both CLIs; GET /api/asks) lists, oldest first, what this agent is waiting on its person for, each with
   how long it has waited:
   - its standing needs_you report, dated from the first of the trailing run of the same question (askedAt's rule);
   - each open task it holds an open part of, on hold for the person, dated from when the hold was marked for them;
   - the direct messages it sent after the person last wrote (count, oldest age), called messages, never questions.
   An undated item is listed last as "date unknown". Nothing open is said plainly.
2. An idle agent whose summary is older than the four-hour rhythm, and that has reported ANY work since it, is reminded
   once per stale stretch (it was: more than four hours of work). A fresh summary, or no work since, gets none.

## How
- engine/askwait.js: pure (the task histories are read through an injected `read`): standingQuestion, markedSince,
  heldForPerson, sentSinceTheyWrote, collect, text.
- server.js GET /api/asks: the caller resolved as /api/away resolves it; tasks only for the caller's own agent token
  (GET /api/tasks/mine's rule, as /api/away's open work); without one the text says tasks were not looked at.
  Added to LOOPBACK_AGENT_ROUTES beside GET /api/away and GET /api/inbox.
- install/kosmos cmd_asks and tools/windows/kosmos-cli.js verbAsks, with usage and the --help list line.
- engine/summarydue-nudge.js plan(): `workedMs > 0` instead of `> SUMMARY_RHYTHM_HOURS`; the line says "some work"
  under an hour (and "1 hour", not "1 hours").

## Decided
- Not in the #10642 digest: a list of standing waits is pulled, not pushed; pushing it would re-list the same waits
  every interval, spending the turns that digest saves.
- A blocked report is not listed: it waits on whoever it names, not necessarily the person.
- Not held to the away digest's 7-day window: an old question is exactly what this exists to show.
- A fully idle agent (no work since its summary) is still not reminded: the role says "while you are working", and a
  turn every four hours to write that nothing happened is the cost #10642 removes.
- The agent's instructions are not changed to name `kosmos asks`; it is in `kosmos --help`. Adding it to every role's
  instructions is a separate, wider change.

## Weakest premise
That the feedback's agent worked in short bursts rather than sat fully idle. If a fully idle agent is meant to be
reminded too, it is one condition in summarydue-nudge plan().
