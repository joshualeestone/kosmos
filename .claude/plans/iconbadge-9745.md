# kosmos#9745: the red number on the Kosmos iPhone app icon

Josh, 12-02 17:43: pushes arrive, but the Kosmos icon has no red number while his other apps do. Measured 17:48: no
build ever set one (the app never sets a badge and no push carries one).

## Finished looks like

- The icon shows the Dock's number (counts.waiting: agents that need you, unread direct replies, unread room posts,
  tasks held for you; engine/status.js waitingTotal), the same as the Today tab and the Mac Dock.
- While the app is closed, each notice that arrives sets it (the phone's notification extension already asks the
  computer for the notice's words about a second after the push; the answer now carries the number too).
- With the app open, every count read sets it, so reading in the app lowers it, and reading everything clears it.
- Turned off on the computer (Settings > App icon): 0, the icon clears. iOS's own Badges switch is respected by iOS.

## How

- Board: the /api/status build (snapshot through the finished body) is one function, `buildStatusBody()` in server.js,
  which returns the body and counts.waiting. The status route calls it as before. GET /api/phone/notice calls it too,
  when the phone asks (about a second after the event that sent the push), so the number counts that event. Every
  answer, 200 with words and 404 without, carries `badge` (engine/phonenotice.js badgeOf: off is 0). The count waits at
  most BADGE_WAIT_MS (3 s): a board too busy to count in time gives no number, rather than hold the notice back.
  Review 1 found the first design (repeat the last /api/status reading) answered the number from BEFORE the event, so
  the icon read one too few, often 0, on the very notice that should raise it.
- Extension (KosmosNotice): reads `badge` from the answer (PhoneNotice.badge) before checking the words, and puts it on
  whichever notice it finally shows, the timeout's included (NotificationService.withBadge).
- App: BoardClient sets the icon after every successful status read, and clears it when it forgets the count (signed
  out, another account or computer). Every read, not only on a change: the extension also sets the icon, out of the
  app's sight. Does nothing in the Mac LogicTests build.
- Review 2: the count is worked out only for an id shaped like one a push carries (a garbage id costs no build), and never
  for a sibling or cross-site read (/api/status answers those without the counts, #4973). Not coalesced: pushes have
  their cooldowns. A count past 99,999 shows at the cap on the phone.
- Reviews 3 and 4: one count at a time for this route (engine/phonenotice.js makeCounter). A notice joins the count
  running when it began after the notice's event (or after the phone asked, for a room post, whose id has no time);
  otherwise it waits for that count, then joins or starts a fresh one. A count running over 10 s is treated as stuck and
  replaced (a monotonic clock decides that; review 7: STUCK_MS is 35 s, above a healthy slow count, which can wait out a
  running gather and run its own, 15 s each). A notice waiting on a count never waits past its own 3 s deadline, and
  past it starts no count that nobody would read. Review 5: the
  count asks for a pane capture begun after it started (snapshotUnheld({ after: true }), kosmos#9486), so it never
  shares a capture from before the event. All of it inside the 3 s cap. The icon is kept (not cleared) when
  the app merely cannot read its saved sign-in yet (a launch before first unlock) or Kosmos+ refuses; it is cleared on a
  real sign-out (401), another account, or another computer.
- Privacy: the 404 answer now carries the count for any parseable id. The same caller (the phone, through its own sign-in) already
  reads counts.waiting from /api/status, so nothing new leaks; a later loosening of this route's gate should count it.

## Rejected

- The coordinator computing the count per account and putting aps.badge in every push (the card's first wording). It
  needs a new wire field from every board, a coordinator change and a coordinator deploy, and the coordinator would
  still only know what each board told it. The extension already fetches from the computer on every push, so the number
  comes from the one place that knows it, with no relay change. A silent badge-only push for cross-device reads (below)
  would still need the coordinator; that is the follow-up if Josh wants it.

## Weakest premise, and what would change my mind

- **A read somewhere else does not lower the phone's icon until the next push or the next time the app opens.** Reading
  everything on the Mac leaves the phone showing the old number until then. If Josh notices that, the follow-up is a
  silent badge-only push from the board when its count drops (coordinator: a `badge` event kind, content-available).
- With two computers the icon shows the number of the computer that last spoke (a push from it, or the one the app is
  looking at), not the sum.
- A "has work ready" notice (no words to ask for) does not carry a number; the next one with words does.
- Each notice now costs the board one status build (the work of one /api/status poll), and its answer waits for it
  (at most 3 s). Measured 12-02 19:05 on the fleet board (17 agents): the same build behind `kosmos agent list` took
  0.36 to 0.52 s over five runs; the board log shows five status reads over 5 s that day. So the cap holds a notice back
  only in a slow spell, and then the notice still shows, without a number.
- A count of a billion or more: the extension shows 99,999, the app leaves the icon as it is.
- Review 6: the app reads the icon's number from the status itself (Board.iconBadge(fromStatus:)): counts.waiting null
  clears it, a status with no counts.waiting at all (an older Mac) leaves it.
- Two pushes close together each run their own extension; if the later push's answer lands first, the earlier
  push's (older) number is shown last, until the next push or the app opens.

## Tests

- server.phonenotice-badge-9745.test.js: the real route with the fleet fixture. An agent idle at one status read and
  needing the person when the phone asks: the 200 and the 404 answers carry one more than that read. CONTROL: the
  earlier read's number is asserted different. Mutation (answer the pre-event number): red on the control.
  Count switched off: 0 (with a control that it was a number while on). A garbage id and a sibling read: no number.
  A read referred by another website: no number. Mutation: the gate removed (red on the garbage arm). The sibling
  check is crossSiteRead alone (review 7: it already refuses every read isSiblingRead would).
- makeCounter, with a controlled clock and hand-settled builds: join, wait-then-one-fresh-count for two waiters (a room
  post and a later event), cleared after settling, a stuck count replaced, a failed count rejecting its joiners and
  cleared, a waiting notice whose count fails getting a fresh one, a waiter past its deadline getting null and starting
  nothing. Mutations: every notice joins (red); a late waiter asks again anyway (red, the test hangs and is cancelled).
- The after-capture is pinned by source (the fake tmux seam returns before any real capture is shared, so no route
  test can see it).
- Also not tested: the 3 s cap firing (it needs a status build that hangs); its effect is no `badge` key, which the extension
  treats as "leave the icon".
- ios/LogicTests main.swift "kosmos#9745": PhoneNotice.badge on 200, 404, 0, missing (CONTROL), bad values, redirect,
  error page, not JSON, oversize; Board.iconBadge.
- Seen on Josh's phone in a TestFlight build: after merge (no simulator on this Mac while Josh's walk is on).
