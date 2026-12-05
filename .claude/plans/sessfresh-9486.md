# sessfresh-9486 (kosmos#9486 slice 14)

## Measured first (12-05, this Mac's 0.8.47 board, board.log [loop-held] since its 02:16:47Z start)
`instructions.js:244 < instructions.js:413 < server.js:9643` held the loop 8.9 s over the night: GET /api/status's
card build, each card's instructions.staleness reading the session list (status.sessionText), whose 2 s cache a
blocking list-sessions refilled whenever the gather before it had been slow enough to let it age.

## In this branch
- server.js buildStatusBody: right after the gather, await status.sessionsRefill(): the list read off the thread once
  it is over 1 s old (SESSION_REFILL_WITHIN_MS), so the synchronous card build reads it kept. Placed before every
  other read in the build (the removal records too).
- engine/status.js: sessionsForGather takes a `within` age and stamps a list when its read returns; sessionsRefill
  is the route's call, behind the same test seam as the gather.

## Weakest premise
That the card build's synchronous part stays under 1 s, so the list read just before it does not age during it.
A build longer than that can still refill once, synchronously, as before.

## Tests
engine/status.sessions-gathered-9486 (+4): the refill serves the next card read (control: aged and not refilled
spawns tmux); the route's order; the margin and the return stamp (control: no margin); the seam.
