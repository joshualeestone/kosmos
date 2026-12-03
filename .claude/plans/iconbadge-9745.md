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

- Board: each /api/status build remembers { counts.waiting, when } (server.js `lastWaiting`). Every answer of
  GET /api/phone/notice (200 with words and 404 without) carries `badge` when that reading is at most 60 s old
  (engine/phonenotice.js badgeFrom). The Mac app reads /api/status every 10 s for its own Dock badge, so on a Mac the
  reading is always fresh. Older, or never read: no `badge`, and the phone leaves its icon as it is.
- Extension (KosmosNotice): reads `badge` from the answer (PhoneNotice.badge) before checking the words, and puts it on
  whichever notice it finally shows, the timeout's included (NotificationService.withBadge).
- App: BoardClient sets the icon after every successful status read (only when the number changes), and clears it when
  it forgets the count (signed out, another account or computer). Through a seam, so LogicTests never touch the
  notification center.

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
- A board with no Mac app polling it (Windows, Linux, a cloud machine with no screen open) has a fresh reading only while
  something reads its status; after 60 s it says no number and the icon stays as it was.

## Tests

- server.phonenotice-badge-9745.test.js: the real route; CONTROL no number before any status read; 404 and 200 carry
  the status's number; badgeFrom's stale, future, off and bad arms. Mutation (the status no longer remembers): red.
- ios/LogicTests main.swift "kosmos#9745": PhoneNotice.badge on 200, 404, 0, missing (CONTROL), bad values, redirect,
  error page, not JSON, oversize; Board.iconBadge.
- Seen on Josh's phone in a TestFlight build: after merge (no simulator on this Mac while Josh's walk is on).
