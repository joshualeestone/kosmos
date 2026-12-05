# stalenudge-9486 (kosmos#9486 slice 11)

## Why
Two timers still took a blocking safeRoster() snapshot on every tick: the stale-report nudge (#5959, every 5 min) and
the daily feedback-report ask (#7374, every 10 min). Almost every tick sends nothing, so the snapshot bought nothing.

## In this branch
- engine/stalereport-nudge.js: decides on the shared reading (sweepRosterWait). When a reminder is due it reads fresh
  (safeRoster) once per sweep, tells only an agent the fresh card still shows waiting (askable + plan on the fresh
  card), and checks its screen, types and records through the fresh roster. A failed fresh read is "its screen could
  not be read" for that report: nothing typed, no try spent, said once per report.
- engine/feedbacknudge.js: decides on the shared reading; when an ask is due it reads fresh once, passes over a
  candidate the fresh card no longer shows idle (as held), and types through the fresh roster. A failed fresh read
  holds the tick: nothing typed, no try spent, said once a day.
- Both makeTick are async, await the reading, and a tick still waiting is not joined by the next.
- server.js wires roster: sweepRosterWait, fresh: safeRoster, and catches the tick's promise.

## Call
Decide on a reading up to 20 s old, confirm on a fresh one before typing (as slices 6, 9 and 10).
Rejected: dropping the fresh read (a stale card can type into an agent that just started a turn).

## Weakest premise
That "most ticks send nothing" holds on a real board: unmeasured for these two timers. An agent whose stale report
stays due (screen held, say) makes every sweep take one fresh read, which is no worse than before.

## Tests
engine/stalereport-nudge-5959 (+5), engine/feedbacknudge-7374 (+5), engine/feedbacknudge-9033 (made async).
Controls run: ignoring the fresh read (3 fail each), no fresh re-check (1 fail each), no busy guard (fails in 300 ms).
