# boardstale-10059: compare the board and projects readings by when each poll was sent (kosmos#10059)

Renet Tilley, 12-11. Taken from Homer with his yes (through Splinter, 19:31).

## What the card said, and what the code says
The card: if /api/status regularly takes more than about 15 s, a member row alternates between the board reading and
the projects reading. That cannot happen as written: every board poll is aborted at STATUS_POLL_TIMEOUT_MS (10 s, #4562),
so a status answer that slow never lands. It is a failed poll, and the 15 s fallback to the projects reading is the
designed behaviour.

What can happen: an answer that took up to 10 s carries data that old, but was stamped when it ARRIVED (LAST_AT), and
the projects reading was stamped on arrival too (PJ_READ_AT). So a slow board answer read as fresher than it was.

## Change
- The board poll records when the poll whose answer is in LAST was sent (LAST_ASKED_AT = pollStartAt). For the first
  poll, whose answer can be the start-up request's (EARLY_STATUS), it is that request's own send time (early.at).
  LAST_AT is unchanged; other code reads it.
- The projects poll records when it was sent (PJ_ASKED_AT, replacing PJ_READ_AT, its only reader being boardReadingStale).
- boardReadingStale compares the two send times; the 15 s threshold is unchanged.

## Rejected
- Keeping the last laid-over board reading until a fresher board answer: it would hold a dead board poll's reading
  indefinitely, which the 15 s fallback exists to stop.
- Hysteresis against alternation under intermittent board timeouts: each switch shows the freshest reading the page has,
  and the page already says the board is not answering in that state.

## Tests (web.onestate-10009.test.js)
- A board reading asked 16 s before the projects one is not laid over; asked 4 s before, it is (control).
- tick stamps LAST_ASKED_AT from pollStartAt; loadProjects takes its stamp before it fetches and stores it in PJ_ASKED_AT.
- Mutations: comparing by arrival reds the new test and the two earlier stale-reading tests; stamping at arrival reds the
  stamp test.

## Weakest premise
Not measured on a loaded box; read from the 10 s abort, the 5 s overlapping polls and the arrival stamps.
