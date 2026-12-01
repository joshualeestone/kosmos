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

## Next, in this order
- The login-expiry advisory's reads (display-message + ps per agent, on a TTL) inside the status page's snapshot.
- The sweeps still on safeRoster(): decide from the shared reading, read fresh only at a send.
- The live-read budget and colour read inside a gathered snapshot (only for a pane mid-restart or a failed capture).
