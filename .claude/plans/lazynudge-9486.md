# lazynudge-9486 (kosmos#9486 slice 7)

## Measured first (12-05, this Mac's 0.8.47 board, board.log [loop-held], last 400 lines)
With the swarm sweep (slice 5) and the first-reply nudge (slice 6) in PRs, the unanswered-nudge minute timer is among
the largest blocking callers left: messages.sweepUnanswered(safeRoster()) takes a whole-board snapshot every minute.

## In this branch
- engine/messages.js sweepUnanswered also accepts a roster function, read at most once per call and only when a nudge is
  due (after the already-nudged and removed checks). A throwing read is null: nobody nudged, no row spent.
- server.js passes () => safeRoster(). The same timer's roomhold.flushReleased keeps its own snapshot (a later slice).

## Weakest premise
"Most minutes nothing is due" is not measured. An ask to an agent with no addressable card stays due (no row), so it
reads every minute while it lasts; the comment says so.

## Review (3 rounds): a done flag for the read and a stronger throwing arm; comments say one of two snapshots; no bug in round 3.

## Tests
engine/messages (202), server.agyhold-4588 (25); the new test fails when the read is taken before a nudge is due.
