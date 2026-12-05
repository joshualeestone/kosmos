# firstwait-9486 (kosmos#9486 slice 6)

## Measured first (12-05 02:00 to 04:00 CST, this Mac's 0.8.47 board, board.log [loop-held])
After the swarm sweep (slice 5, PR #10043), the first-reply nudge was the largest blocking caller: 14.6 s over 7 lines.

## In this branch
- engine/firstreply-nudge.js makeTick is async: it awaits `roster()`, skips a tick with no reading, and a tick still
  waiting is not joined. A held send logs `busy-held` / `unread-held` in the tick's results (no try spent); the later
  reminder (#9810) says the same.
- server.js: the board passes a per-tick copy of the shared reading (sweepRosterWait). The send (makeFirstreplyDeliver)
  reads fresh once per tick, holds as 'unread' when that read fails, and as 'busy' unless the agent is still idle from a
  live look (stillIdleIn, plan's #5949 rule).

## Review (4 rounds)
1. BLOCKER: firstreply-later-9810.test.js read the tick synchronously (5 red); SHOULD: the idle was 20 s old at the send.
2. One fresh read per tick, not per reminder; the later reminder's busy wording.
3. A per-tick copy (two ticks must not share a fresh read); the send as a tested factory; an 'unread' hold.
4. A source pin for the decision reading. No bug found.

## Left
The other minute sweeps (roomhold/unanswered, auto-handoff, stale-report and feedback nudges).

## Tests
engine/firstreply-nudge (33), engine/firstreply-later-9810 (21), server.agyhold-4588 (29), with controls for the guard,
the cache, the pin and the busy wording.
