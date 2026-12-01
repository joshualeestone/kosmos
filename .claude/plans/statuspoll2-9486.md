# statuspoll2-9486: kosmos#9486 slice 3, on top of statuspoll-9486

Splinter, 12:43: the leftovers on the card, in order of what a person feels (any request or report that can still wait
on tmux first, then list-sessions, then the rest), and the caller tally if it is not in, so the next stall names itself.

Measured first (board.log, today, the running 0.8.40 build): of the slow calls the log could name, the ones this branch's
base does not already move were the room read (GET /api/project/:id/room, an agent's `kosmos room`), POST /api/react
(`kosmos react` / `kosmos claim`, 4.5 s), one login-expiry read inside the status page's snapshot (1.3 s), and sweeps
still on safeRoster() (first-reply nudge, connection-lost heal, feedback nudge, the auto-handoff and swarm sweeps).

## In this branch so far
1. The caller tally: engine/slowspawn.js counts every blocking call's time by caller (quick ones too; first three
   frames past status.js/chat.js); engine/loopheld.js names the top three on each [loop-held] line.
2. The room read and POST /api/react read their caller from a gather that starts after the request arrived.
3. The status page's snapshot gathers the session list beside the captures, never reading it on the thread.

4. The status page's login-expiry read (display-message + ps per agent on a 5-minute TTL) is read off the thread into
   a warm cache in a gathered snapshot; a changed read clears the advisory's cache.

## Review 2
- Taken: a test that a landed warm read clears the advisory cache and the next poll recomputes from it; a completed
  sign-in (loginexpiry's generation) makes the next poll read each pane again (Splinter's ask); dead panes pruned; the
  room read's wait noted as a hint.
- Deferred: the session list shares the gather's wait (bounded by GATHER_WAIT_MS, one spawn per 2 s; a slow tmux slows
  the captures too); the tally's status.js-internal callers and the stack's cost: read on the first real tally lines.

## Not in this branch, and why (decided 13:02)
- The sweeps still on safeRoster(): about 25 call sites, nearly all of which send (deliver, type, wake), so each needs its
  own "decide from the shared reading, read fresh at the send" and its own proof. Ranked by what the caller tally (item 1)
  records once it ships, rather than converted blind. Rejected: all 25 now (risk without a measured order). Weakest
  premise: that the tally ships soon enough to rank them (it rides 0.8.42).
- The live-read budget and colour read inside a gathered snapshot (only for a pane mid-restart or a failed capture).
