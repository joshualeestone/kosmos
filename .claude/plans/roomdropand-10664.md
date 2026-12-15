# roomdropand-10664: Android, an open project room drops a post deleted (or hidden) on the board at the next refresh

## Why

kosmos#10664, the Android half (Liu Kang m9497, m9915). The room refreshes by merging the newest page into the rows shown
(`Rooms.refresh` -> `Rooms.merge`), and a merge only adds or replaces. A post deleted on the board, or one the board now
hides from this person (#8625), stayed until the room was opened again. The iPhone half is Sonya Blade's #10672, the
reference here at head ecb199b053. It is not merged yet: its head is checked again before the last review round.

## What changes (android/ only)

1. `Rooms.Row.atRaw`: the Mac's stored time as sent, on every kind of row.
2. `Rooms.withoutGone(shown, page)`, called in `refresh` on the merge path only: a shown row goes when the page lacks it,
   it has a stored time, and that time sorts AS TEXT after the page's first timed row, or the page reaches the live start
   (`olderCount` 0). The Mac orders the room by the stored text (server.js room route, `localeCompare` on `at`), so the
   parsed time is never compared: "...:00Z" sorts after "...:00.300Z" though it is earlier.
3. `Rooms.isoZ`: only ISO in Z, with or without milliseconds, is compared. On a page with earlier rows before it,
   any other time is kept; at the live start the page is the whole room, so the form of the time does not matter.
4. `Rooms.followsNewest` and `RoomScreen`: the list went to its foot whenever the newest row's id changed and that row was
   the person's own. With rows now able to go, deleting the last post could make the person's older post the newest again
   and pull a reader from further up to the foot. Now only a row the list did not have is followed. This has no
   iPhone counterpart: there the same class of fault was in `roomRowsDropped`, which Android does not have. The ids are
   kept for the whole visit, so a row that goes and comes back is not followed either.
5. `refresh`'s earlier-page cursor. It names a row ("<at>|<k>"), and the Mac answers 400 when the room has no row at that
   time, so "Try again" would fail until the room was reopened. Now the page's own cursor is taken when the page is the
   whole live room (there is nothing earlier), or when rows went and the page carries every row that stayed. The iPhone
   keeps the old cursor (its plan defers this); Android differs on purpose, as rows going makes the case ordinary.
6. `android/README.md`: one sentence, with the gap.

The replace path is unchanged. It already had the drawn-row condition (`page.rows.isNotEmpty()`) the iPhone gained in
kosmos#10063.

## Kept, and why

- A row at or before the page's oldest time: an earlier page, or one sharing the edge's time. The page cannot speak for it.
- A row with no stored time, or one not in plain ISO Z; every row when a paged page has no timed row.
- Every row when the Mac says it could not read all of the room (`Page.partial`). A defence only: today's room route
  answers an unreadable log with a 503, which is a failed read before any merge.
- A post on its way or refused: never in these rows (`RoomsPoller.pending`).
- Who spoke (`stampSpeakers`) compares with every id the room has shown, which only grows, so a row that goes and comes
  back is not taken as a new post.

## Known gaps

- A post further up, on an earlier page already loaded, stays until the room is opened again: no refresh reads those rows.
  If it is the very row the earlier-page cursor names, reading further back fails until then, as before this change.
- A Kosmos line has no id of its own: its identity is its time and its place among rows of that exact time. If a row
  sharing the time of the page's first row goes, such a line can show twice until the room is opened again, as before
  this change and as on the iPhone. Past the edge the stale copy goes.
- At the live start, rows the page lacks go even when nothing on that page is drawn, as reopening the room would show.
- Two reads whose snapshots the Mac took in reverse order could drop a post for one refresh. It comes back at the next.

## Weakest part

The rule rests on the Mac cutting its pages in stored-text order. If the route ever sorted by parsed time, a row within
the same second as the edge could go while still live, until the next read that carries it.

## Done when

- A post deleted on the newest page, a hidden one, and the last post of a room go at the next read; each kept case above
  has a check; the call removed, and a parsed comparison put in its place, each fail a check (`RoomsLogicTest`).
- A reader further up stays put when the newest post goes, on the real screen (`RoomGoneRowTest`), and the old follow rule
  fails that check.
- The whole Android unit suite passes at the proof head.
