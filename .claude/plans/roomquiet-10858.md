# roomquiet-10858: a room post held for an agent says nothing (kosmos#10858, Josh's #11466 ruling)

Josh, 2026-12-18 07:41 CST (kosmos#11466): "If a message has to wait that's fine but the user never needs to know that".
Splinter, 07:52: the ruling covers the room line too. A wait the person cannot act on is not shown, a held agent
counts as placed, the "has it now" follow-up goes, and only "did not reach X within a day" stays, because it is a
failure. 07:55 (signed out, #11466): a wait already shown where the person acts (the agent's card) gets no second
note. Angel released #10858 to me (m16479) and reviews; Android (#11317) goes to Liu Kang.

## Board page (web/index.html)

- `pjReceiptSentence`: a held agent counts as placed. "X has not got it yet; Kosmos passes it on as soon as it can"
  goes; with any other outcome present, held agents are named in "Placed with ...".
- `pjWaitingTag` (under the person's own post): "Waiting to reach X." and "Waiting: X needs an answer from you first,
  then gets this." go. The second is a wait the person can end, but the agent's card already says it needs an answer,
  which is the 07:55 reasoning. "This did not reach X within a day. Post it again if it still matters." stays.
- The #10827 tracker under the box (`PJ_HELD_SAY`, `pjHeldSayFrom`, `pjHeldSayNext`, `pjHeldSayCheck`) goes. Its only
  remaining job would be the "did not reach" line, which the post's own row already shows from the same `missed`
  list on every read.

## iPhone

- `Board.roomReceipt`: held counts as placed, as on the board page.
- The room row draws no `missed` today, so the tracker stays (`roomHeldSay`, `roomHeldStep`, `roomHeldNext`), but
  it only ever speaks for a miss: no held clause, no "has it now". The phone shows no receipt under the box for an
  ordinary post (only an @-word note), so a held post now leaves that same note (`said` is the note) and speaks
  nothing; a later read that finds the agent in `missed` writes "Posted, not to everyone. This did not reach X within
  a day." there and speaks it.

## Checks

- web.post-receipt.test.js: the row says nothing for `waiting` (asking or not), keeps the `missed` line (control);
  the receipt counts held as placed, and names it with the placed ones beside a failure (control); the page carries
  none of the old words or the tracker.
- ios/LogicTests/room: the same on the phone, plus the tracker speaks only for `missed` (control: a miss beside a
  given agent and a could_not).
- docs/browser-checks/render-kept-post-10782.js rewritten: 64 PASS here; 24 FAIL on main's page (negative control).

## Left for a follow-up

- The iPhone room row draws no `missed`, so the phone shows the kept failure line only through the in-memory watch,
  which a relaunch, the next post or any other line ends. Drawing it under the post as the board does is #11470
  (needs a design read and the iPhone UI tests).
- iPhone builds made before this branch build the held sentence on the phone from `delivery.outcomes` (their own
  roomHeldSay/roomReceipt, case "held"), not from the server's note, so they keep saying "has not got it yet" until
  the next iPhone build ships this change. The server keeps reporting `held` in outcomes rather than rewriting it to
  `placed` for older clients: the receipt and server.personhold-10782.test.js read it, and the next iPhone build
  ends the sentence anyway (Angel's review of PR #11472 measured the same).
- The page no longer reads `noteIsHeld`/`pageNote` (its own server stops sending them); the iPhone keeps reading
  them, because it can talk to an older Mac.

## Weakest point

"Waiting: X needs an answer from you first" was the one exception to #3134 (no receipt in the room), added so a post
would not look received while its agent waited on the person. Removing it rests on the agent's card showing needs-you.
If Josh wants it back, it is one line in `pjWaitingTag`.
