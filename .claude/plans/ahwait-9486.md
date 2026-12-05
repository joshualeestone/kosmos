# ahwait-9486 (kosmos#9486 slice 9)

## Measured first (12-05, this Mac's 0.8.47 board, board.log [loop-held], last 400 lines)
The auto-handoff minute timer (#1724) is among the blocking callers left: it took safeRoster() every minute, though a
prompt is due only when an agent crosses a context-fill band.

## In this branch
- server.js autohandoffTick: the setting first; the decision on the shared reading (sweepRosterWait); the send reads
  fresh once per tick and only when a prompt is due, and sends only if the fresh fill is still at or over the threshold.
  A failed fresh read, or a fill no longer over it, is COULD_NOT with its reason in the board log; the band stays.
- A tick still waiting on its reading is not joined. The timer awaits it and catches, as before.

## Weakest premise
A 20 s old fill decides; the fresh check guards the send, but the prompt text and band keep the decision's fill, so one
that climbed a band in those seconds is asked once more next minute.

## Review (2 rounds): the fresh-fill check and the reasons (round 1); finite fill and the comment (round 2, no bug).

## Tests
server.autohandoff-tick-9486 (6, new; the suite's *.test.js glob runs it), engine/autohandoff-log-8021 (5),
engine/autohandoff-sweep (9); controls for the once-per-tick read, the busy guard and the fresh-fill check.
