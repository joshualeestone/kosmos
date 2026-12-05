# room-wake-mark-9951: a room whose agents have stopped waking each other shows it on its page

Card: kosmos#9951 (Addresses, not Closes).

## Done when
- A post into a wake-paused room says so and when it frees: ALREADY TRUE before this branch (roomloop.senderNote,
  kosmos#8535) and the agents' `kosmos room` view says it too (roomloop.readerNote, kosmos#8769 item 3). Not changed.
- The room page shows the state while it lasts: NEW. The room JSON carries `wakePaused { since, until, cap }` while the
  pause lasts; the strip above the composer (#pj-held, the #5800 hold strip) draws it with until-when and Reopen.

## Decisions
- Reuse the #5800 strip and its Reopen button rather than a new element: Reopen already clears the wake pause
  (messages.reopenRoom calls roomloop.clear), and the person's own post ends it too, so the same two ways out apply.
  Reopen also writes the valve's reopen marker (messages.reopenRoom), which restarts the valve's window; harmless, and
  the person pressing it is exactly the signal both limits wait for.
- The valve's hold wins when both are on (it is stricter, and its words already say the person's post ends it).
- Only a LIVE pause is drawn, not "at the cap, no pause yet": that state has no until-time a person can act on, and the
  agents' view already covers it. Rejected: drawing it, which would show a warning that may never become a pause.
- `pauseState` reads only, so a page polling the room never starts or moves a pause (tested).

## Weakest part
The pause is in memory on the board (a restart forgets it), so the strip is as true as the engine's own state; that is
the same contract as the sender note and the agents' view.

## Verification
- server.room-wake-mark-9951.test.js (3 tests) green; red against the unchanged server (control).
- Related: server.room-held-5800, server.room-paused-8769, cli.room-busy-8769, server.roomnotice-7153,
  server.projects, engine/messages.roomhold-4624, engine/messages: 437/437.
