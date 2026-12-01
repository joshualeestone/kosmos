# resumetell-9649: kosmos#9649 half 1, a restarted Windows session is told what its last process lost

Agreed with April (m8220, m8222, card comment 2026-12-01 23:04Z); taken over by Ice Cream Kitty at Splinter's ask, 17:20 CST.
Half 2 (the false page) is April's branch unstartedreply-9649; this branch is off main and rebases once that merges.

## What
- engine/win32streamstate.js `started()` returns the newly lost batch it already reports to `onUnstarted` (since, count,
  lost); a report carried on as it was returns null, as it is not said again.
- engine/win32supervisor.js keeps the board-written header of each message it writes (20 kept, never the words). When a
  start carries a newly lost batch, the new session's first message is one line: how many, each header with its time, and
  the reader for each kind (the person's: `kosmos inbox --since`; a room post: `kosmos room <project-id> --post <id>`; a
  colleague's `kosmos msg`: no reader exists, so answer it from its header or ask again), and "do not repeat finished work".
  The task log says `told-lost`.
- A line the supervisor wrote itself is marked, so if the next process dies on it too, it is neither counted nor listed.

## Rejected
- Replaying the lost messages: replaying can repeat work (#9601's and #9602's choice).
- `kosmos away` as the one reader: its window is the newest startup's, not checked for a crash resume.
- Changing server.js: #9602's crash line (SessionStart resume, waithook) stays as it is; it says what waits on the agent
  overall, this says what this process lost. Both kept (April and I agreed).

## Weakest premises
- That the lost messages are the newest `count` written at or after `since` (true for the shapes win32streamstate builds:
  carried, then this process's not-run or just-started ones; half 2 changes which `behind` messages count, not their order).
- That a header is the board's: only a line opening `[message from your operator|colleague` is taken, and messages.js
  neutralises that opening inside a message's own words.
- The told line goes through the ordinary send, so the stream counts it as a message; what the card then shows follows
  the stream's existing rules (a turn on the told line credits it).
