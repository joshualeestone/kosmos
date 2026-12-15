# roomdrop-10664: iPhone, an open project room drops a post deleted (or hidden) on the board at the next refresh

## Why

kosmos#10664: the phone's room refreshes by merging the newest page into what it already shows
(`Board.refreshRoom` -> `Board.mergeRoom`). A merge only adds or replaces rows, so a row the computer stops sending
stays on screen until the room is opened again: a post deleted on the board (the room's delete route), and a row the
board now hides from this person (the block filter, #8625). Liu Kang (m9464): the iPhone half only, into main. The
Android half (`RoomsLogic.kt`, `merge()` from `refresh()`) waits for the Android shell to reach main, since that file
exists only on android-shell-8046; the card says so.

## What changes (ios/ only)

1. `Board.withoutGone(shown, page:)` (BoardRoom.swift): the rows shown, less those the newest page should carry and
   does not. The newest page carries every row sorting after its oldest row's time, and every live row when it reaches the
   start of the live part (`olderCount` 0). A shown row is taken out when all of these hold:
   - the page does not carry its id;
   - it has a stored time (`atRaw`, non-empty);
   - its stored time sorts after the page's oldest stored time AS TEXT (the computer's own order), or the page
     reaches the live start.
2. `Board.refreshRoom`'s merge path calls it before `mergeRoom`. The replace path (a page sharing no row with the rows
   shown) and `archiveMoved` are unchanged; `archiveMoved` reaches the merge through `refreshRoom`, so a re-read after an
   archive move drops gone rows too.
3. LogicTests (ios/LogicTests/room/main.swift), section "kosmos#10664", including a re-read after an archive move
   (`archiveMoved` reaching the merge with a gone row).
4. `ios/README.md`'s room paragraph: one sentence on the drop.
5. The list's place (review 3). `roomRowsDropped` bumps the list's `dropped`, and ChatList then puts a reader whose
   screen has no surviving row at the top of what is loaded (built for dropping earlier pages). A post gone from the
   middle is not that: a reader up on one tall post that was deleted, or on a run of rows a block now hides, was sent
   to the oldest loaded row. So on a plain re-read (no archive move) `roomRowsDropped(..., merged: page)` leaves the
   rows `withoutGone` took out of the comparison; ProjectsView passes the page only when `archiveMoved` returned nil.
   A replace (no row shared) and an archive move still count as before; `roomRowsDropped` itself skips the filter on a
   replace, so a replace of rows that all sort past the edge is still a drop (review 8, fixed after the round cap).

## Edges, and why each is kept

- A row OLDER than the page's oldest: an earlier page read before; this page says nothing about it. Kept.
- A row whose stored time sorts AT or before the page's oldest, as text (reviews 1 and 4). The computer sorts the room
  with `localeCompare` on the stored `at` (server.js room route) and serves the last rows, so text order, not the
  parsed date, says which side of the edge a row is on: "…:00Z" sorts after "…:00.300Z" though it is earlier, and a
  parsed comparison dropped a live row there (review 1). Rows sharing the edge's exact text can fall either side: kept.
  Assumption: stored times are ISO in Z, with or without milliseconds (Date.toISOString and the older form), where
  Swift's text order and localeCompare agree; a "+hh:mm" suffix could order differently at one character, so a shown
  row (or an edge) whose stored time is not that exact shape (`Board.isoZ`: length 20 or 24, `T` at 10, ends in Z) is
  kept, never dropped (reviews 6 and 7). Not seen in a room log.
- Rows the phone cannot parse are counted by the computer but skipped here, so the phone's edge can only be later
  than the computer's: more rows kept, never a live one dropped (review 7).
- `withoutGone` runs twice per read (in `refreshRoom`, and again for the drop check); both see the same rows and page,
  so they agree. Returning the gone ids from `refreshRoom` would change its callers' shape; left (review 7 NIT).
- A row with no stored time: the computer sorts it first, so it is never past the edge. Kept.
- The edge is the page's first timed row, as the page arrives in the computer's order (review 5), so the only Swift
  comparison is a shown row against that edge.
- Folded refusals (`foldRefusals`) are folded only when drawn (`roomItems`); the rows kept and compared here are the
  unfolded rows, so a fold never meets this check (review 6).
- The archive view keeps its own rows (`RoomStore.archive`); `refreshRoom` only sees the live rows (review 6).
- A Kosmos line keyed `k|` whose key moved (a row sharing its exact time was deleted or hidden) gets a new id. After
  the edge, the stale id goes; AT the edge it stays beside the new one, as it always did on main.
- An empty page at the live start (`olderCount` 0, no rows): the room is empty (its last post deleted), so every timed
  row goes (review 4: pinned by a check).
- The computer could not read the room's log (`page.unread`, ok:false with no rows): nothing goes. A defence only: the
  paged route answers an unreadable log with a 503, which is `roomFailed` before any merge.
- A paged page (`olderCount` > 0) with no timed row: no span to measure from, nothing goes.
- A send on its way, or one that failed or is not confirmed: never in these rows. It lives in `RoomStore.pending`
  until a read shows it kept (`RoomStore.settle`), and is drawn from there, so `withoutGone` cannot reach it.
- The newest row deleted (the common case: deleting your own last post): newer than the page's oldest, so it goes.
- A row the person deleted here is already kept out by `Board.withoutDeleted`; unchanged.

## After the rebase of 2026-12-14 (Liu Kang m9897)

Main gained kosmos#10063 while this waited.

- Its replace rule also needs a drawn row on the page. `replaced` in `roomRowsDropped` now has the same condition. This
  changes no result today: a paged page with no drawn row has no edge, so `withoutGone` keeps every row either way. The
  new check on it therefore passes with the old line too; it pins the outcome, not the line. The one shared helper that
  would end the copy is kosmos#10673.
- Its ids for Kosmos lines without a key come from time, kind and words, not the place on the page. `withoutGone` is
  safer for it: with a place in the id, a line that only moved on the page would have looked gone (and its copy new).
  Checked: a keyless line carried at another place stays, one the page lacks goes, one of two like lines goes alone.
  At the edge's exact time a stale twin stays, as kosmos#10063's own plan says.
- kosmos#10063's "page slides" check passed `olderCount` 0 for a page that had slid past m1. Here that says the page is
  the whole room and m1 was deleted, so the check failed. Its page now says 1 earlier row, as a slid page does. With
  the place put back into the id, the check still fails, so it still guards what kosmos#10063 fixed.
- "A newest page with no row this build draws leaves the room as it is shown" holds here for a page with earlier rows
  (`olderCount` > 0), which is the case kosmos#10063 fixed and tests. At the live start the page is the whole room, so
  rows it lacks are gone even when nothing on it is drawn: the room then shows what reopening it would show. Chosen
  over keeping them, which would leave a deleted post up for as long as only such a row remained. What would change
  this: a computer update that renames the kind of rows already shown; the open room would then lose them at the next
  refresh, where main kept them until it was reopened.

## Not changed

- `mergeRoom` itself, used also for earlier pages and the sample room's paged reads: an earlier page carries only its
  own span and must never take rows away.
- The sample room (Debug, KOSMOS_SAMPLE_*) does not go through `refreshRoom`, so the UI samples are unaffected.
- `older` (the earlier-page cursor) on the merge path. When the live part shrinks below a page (deletes or a block
  elsewhere), the page reaches the live start (`olderCount` 0) while the kept cursor still offers an earlier page; its
  rows are then shown or gone and `mergeRoom` dedups them, so nothing breaks. That is main's behaviour before this
  change too; taking the page's cursor there is a separate change to how the room pages (review 1 NIT, deferred).

## Weakest part

Two reads in flight together: a read that STARTED later but whose snapshot the computer took earlier could lack a
post an earlier-started read showed, which would then go and come back on the next read. Reads that land out of order
are already dropped (`roomLanded`); this residual needs the computer to answer two reads in reverse order of their
snapshots, and it heals at the next refresh, where the row comes back as a newly added row. Not handled.

## Done when

- A post deleted on the board, and a row the board now hides, leave an open room at the next refresh when they are in
  the newest page (the last 50 rows, `RoomStore.pageSize`) (LogicTests on `refreshRoom`; not seen on a device or
  simulator: this Mac has no simulator runtime). One further up, on an earlier page already loaded, stays until the
  room is opened again: no read the phone makes covers it (review 5). The card says so, for whoever checks it.
- A test: a row inside the newest page's span but absent from it is dropped; a row older than that span is kept; the
  edges above each have a check; a broken copy (the call removed) fails the new checks.
- Room, files, newtask, taskpage and models LogicTests pass; the iOS 16.0 typecheck has no errors; full run-tests
  through queued-heavy at the proof head.
