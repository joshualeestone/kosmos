# roompins-11035: pinned room posts (kosmos#11035), slice 1

## Why

A room's standing state (a merge hold, the current cut, who owns what) is a post like any other, so it scrolls out of
`kosmos room`'s window (200 rows at most) and out of the archive's live part. On 12-13 every merge watcher read
UNREADABLE for an hour because the hold-lift post had scrolled past the reader's 200-row window (Baron, m14795).
A pin keeps a chosen post in front of every reader, however far back it is.

## Decisions (on the card, comment 7682388127)

- A pin is a (kind word -> post id) entry per room, at most 5 kinds per room; a new pin of a kind replaces the old one.
  The kind defaults to `status`. One word, `[a-z0-9][a-z0-9-]{0,31}`.
- Stored in `ROOT/roompins.json` by `engine/roompins.js`, beside the archive marker (`engine/roomarchive.js`), with the
  same write and set-aside rules. Messages stay append-only; a pin never edits a row.
- Who may pin: the person (the screen) and any agent on the project, as for task writes. No owner or lead exists to
  restrict it to, and a pin removes nothing (rejected: board-token only, which leaves agents, who most need it, out).
- The pin records who set it (`by`): the agent's name, "the person", or empty for a process nobody could name.
- Reads: `kosmos room` (plain text) leads with a "Pinned in this room:" block when pins exist, not on filtered or by-id
  reads; the JSON reads carry `pinned: [{ kind, id, by, setAt, row }]` only when pins exist, so an unpinned room's
  answers are byte for byte unchanged. A pinned post the archive hides is still shown (that is the point).
  Review rounds 1, 3 and 4 settled the one exception. A named agent may not pin a post that is already archived (403); the
  person may, and so may a caller nobody can name (an unnamed terminal), which the routes treat as the person. If the person archives a stretch AFTER an agent pinned a post in it, the plain read (what agents read)
  shows that pin as "in this room's archive" instead of the post: the person's archive promise wins over an agent's
  older pin. A post archived by the automatic age rule stays shown, whoever pinned it. The JSON reads carry the row
  either way, marked `archived` as every JSON row already is: they already return archived rows to every caller, so
  hiding only the pinned copy there would change nothing.
  Weakest premise: that "the person archived after the pin" is the only case where the person meant to take a post
  out of agents' view. If a person archives first and an agent then pins the post, the agent's pin is refused, so that
  order cannot happen through the route. `kosmos post --pin` cannot reach it either: a duplicate folds only into a post
  from the last 5 minutes (SEND_DEDUP_WINDOW_MS), and the archive never takes the last 24 hours (KEEP_RECENT_MS).
- Writes: `POST /api/project/<id>/room/pin {post, kind}` and `.../room/unpin {kind}`, in the agent-token route
  patterns. The post must be a post of this room. Project removal clears the room's pins.
- CLIs: `kosmos room pin <project> <post-id> [--kind <word>]`, `kosmos room unpin <project> [<word>]`, and
  `kosmos post --pin <word>` (the server pins the new post; a bad word refuses the post before it is sent). Mac
  (install/kosmos) and Windows (tools/windows/kosmos-cli.js) alike.

## Split with Angel (m14803/m14804)

Slice 2, the page strip and its design review, is Angel's, built against the JSON shape above.

## Weakest premise

That five kinds is enough. It is a constant (MAX_PINS) and the refusal names the limit, so raising it is one line.

## Tests

- engine/roompins-11035.test.js: the store.
- server.room-pins-11035.test.js: the read after 600 newer posts with the archive hiding the pin; byte-identical read
  after unpin (control); JSON shape; replace; refusals.
- server.post-pin-11035.test.js: post --pin through the real /api/post; a bad word posts nothing; no pin key without one.
- cli.room-pin-11035.test.js: the Mac CLI verbs and post --pin against a stub board.
- tools.windows-kosmos-cli-token-only-4491.test.js: the Windows verbs reach their routes on the agent token alone.
