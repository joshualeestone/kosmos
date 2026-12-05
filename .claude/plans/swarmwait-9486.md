# swarmwait-9486 (kosmos#9486 slice 5)

## Measured first (12-05 02:00 to 04:00 CST, this Mac's 0.8.47 board, board.log [loop-held], load over 200)
Biggest callers of the blocking safeRoster() left after slice 4 (PR #10015, sweepwait-9486), by held time:
the swarm limit sweep 27 s over 8 lines; then the roomhold/unanswered minute sweep, auto-handoff, first-reply nudge,
stale-report and feedback nudges. This branch moves only the swarm sweep.

## In this branch
- swarmSweepTick (server.js): awaits sweepRosterWait; no reading skips the tick; a reading taken before local midnight
  (time unknown: the first 20 s of the day) skips it too, since its tokensToday is yesterday's; one clock for
  calibration and sweepOnce; a tick still waiting on its reading is not joined.
- swarmSweepDeps(roster, freshRoster): the stop chord and Escape go by ONE fresh read, taken only when a swarm is paused,
  falling back to the shared reading if that read fails.

## Review
- Round 1: the midnight case (SHOULD, fixed); the busy flag untested (fixed).
- Round 2: the override key in dayKey's spelling; pin the real reading time through sweepRosterWait (both fixed).
- Round 3: one clock for calibration; never leave the busy flag set in a failed test; pin the control's day (all fixed).
  No bugs found in the tick logic in round 3.

## Left for later slices
The other minute sweeps above, ranked by the same log.

## Tests
server.swarm-3564 (17), server.allowance-3946, server.dm-notice-4354, server.sweeproster-unheld-9486,
server.sweeproster-7693, server.agyquota-4588, server.usagepoll-plan-8846: green on macOS. Controls: keys by the shared
reading, no midnight skip, and an unknown reading time each fail the new tests.
