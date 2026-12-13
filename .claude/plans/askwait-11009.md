# askwait-11009: an agent's open questions to its person with their ages

Card: kosmos#11009 (from 12-13 feedback). Design call on the card (comment 7677490111).

## Finished looks like
1. `kosmos asks` (both CLIs; GET /api/asks) lists, oldest first, what this agent is waiting on its person for, each with
   how long it has waited:
   - its standing needs_you report, as the board reads it (selfreport.read, so a restart or a session end ends it),
     dated from read()'s askedAt;
   - each open task it holds an open part of, on hold for the person, read as the person's Tasks row reads it
     (engine/holdtold.js): dated from the first time Kosmos saw the agent tell them (onHoldToldAt), "not asked yet"
     when it has not, and listed apart when they answered after the latest ask;
   - the direct messages it sent after the person last wrote (count, oldest age), called messages, never questions.
   An undated item is listed last as "date unknown". Nothing open is said plainly.
2. The summary reminder: already built by #6209, unchanged here (see Decided).

## How
- engine/askwait.js: pure (the task histories are read through an injected `read`): standingQuestion, markedSince,
  heldForPerson, sentSinceTheyWrote, collect, text.
- server.js GET /api/asks: the caller resolved as /api/away resolves it; tasks only for the caller's own agent token
  (GET /api/tasks/mine's rule, as /api/away's open work); without one the text says tasks were not looked at.
  Added to LOOPBACK_AGENT_ROUTES beside GET /api/away and GET /api/inbox.
- install/kosmos cmd_asks and tools/windows/kosmos-cli.js verbAsks, with usage and the --help list line.

## Decided
- Not in the #10642 digest: a list of standing waits is pulled, not pushed; pushing it would re-list the same waits
  every interval, spending the turns that digest saves.
- A blocked report is not listed: it waits on whoever it names, not necessarily the person.
- Not held to the away digest's 7-day window: an old question is exactly what this exists to show.
- Part 2 is left as #6209 built it. "Its interval" is four hours of REPORTED work, by Josh's 0.7.48 rule ("a seat with
  no reported work since its last summary reads current"), which the screen (projectview.workExcused) and the reminder
  both follow, so they say the same thing. A first version of this branch lowered the reminder to any work since the
  summary; review 1 showed the screen would then say "not due yet" while the agent was told "overdue", so it was
  reverted rather than reversing the ruling on the screen too. Changing the interval to the clock is Josh's call, put on
  the card.
- The standing question is read()'s, not a second copy of its rule: an earlier version re-derived it from the history and
  kept a question past a restart that the board had already retired (review 1).
- A picked option (a person's row with `wire`) counts as the person writing.
- A hold is dated from the tell, not the mark (review 5): the mark says when it was set, the tell when the person was
  asked, and a new reason is a new question (setOnHold drops the tell). An untold hold claims no waiting age, and an
  answered one is not counted as waiting on them (holdtold.answeredOpen, as `kosmos task show` says it).
- The agent's instructions are not changed to name `kosmos asks`; it is in `kosmos --help`. Adding it to every role's
  instructions is a separate, wider change.

## Weakest premise
That "its own stated interval" in the card means four hours of work (the standing rule) and not four hours by the
clock. If it means the clock, both projectview.workExcused and summarydue-nudge plan() change together.
