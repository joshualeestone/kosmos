# roomarchive-9644: a project room's archive draws on the new message list (kosmos#9644 slice 3)

Stacked on #9983 (roomuikit-9644, c68c39e80f). Pushed only after #10333, #10351 and #10352 are in (Splinter 07:46),
and its pull request after #9983 merges.

**Finished looks like:** with the new room list chosen (the default), opening a room's archive keeps the room on the
UIKit list (ChatList): the archive's posts, its "start of the archive" line, its could-not-read-earlier line, its empty
line and its earlier pages all show there, and Back to the room still lands on the boundary row (slice 2's check). The
old list draws a room only when Settings > Diagnostics chooses it. This is step 5's first part in the card's 12-04 plan
("the archive on the new list"); the switch's default and deleting the old list come after.

**Change (ios/Kosmos/RoomView.swift):**
- `uikitShowing` is `roomUIKit` (the archive no longer hands the room to the old list).
- Opening and closing the archive make a new list (uikitListKey), as the swap to the old list did: the archive opens
  at its newest post, and the way back still goes to the boundary through `archiveBackPending`, taken by the new list's
  onAppear or, if that already ran, by the archive handler a moment later.
- `threadUIKit`: in the archive, its rows under its own top lines (`earlier-failed`, ChatList's own name so it is drawn
  in place over a reader at the top, with the archive's words; `archive-start`; `archive-empty`); no sends, no
  live-room lines, dropped 0. A search closes the archive, so it has no search line.
- The new list is made again on every archive change, before the search guard: a search started in the archive closes
  it, and the live rows must not replace the archive's in the same list.
- roomDiagCheckUIKit stays off in the archive, as before (the archive is excused from the count).
- The list's identity is `uikitListKey`: the store's count of archives shown and closed (`RoomStore.archiveCloses`,
  ios/Kosmos/ProjectsView.swift, counted in closeArchive) and whether the archive shows. Both change in the same update
  as the rows, so opening or closing the archive already makes a new list, and no key repeats (RoomStore.reset counts a
  shown archive it drops as a close). The never-drew looks sit inside .id(uikitListKey), so every new list schedules them.
- At each archive change the handler bumps `uikitListCount` and clears the top's reading, the loading flag and the hold,
  before the new list can tell anything (ChatList's tellings are asynchronous). A page still loading for the list going
  away lands for a count that is gone and is dropped. Drawn rows are cleared when the new list or its first cell appears
  (`freshUIKitList`). Archive posts drawn do not count as the live room drawing (roomEverDrew).
- The "own post shows" rule reads the live room's send count, which the archive toggle does not change, so it never
  asks for the newest post over the way back to the boundary.
- `loadOlderUIKit` loads the archive's earlier pages (`RoomStore.loadArchiveOlder`) in the archive; `olderFailedUIKit`
  reads the archive's failure there. The callbacks use it.
- A search put away inside the archive follows the live room's rule (it is on this list now).
- Removed: the old list's onAppear branch for "opened from the new list with the archive showing", and the
  onChange(of: uikitShowing) swap handler (both unreachable now: roomUIKit is read once).

**Test:** RoomListUITests' archive check now asserts the archive is on the UIKit list (its first sample post drawn
there, the live boundary row not), then the way back as before. It fails on the code before this change, where the
UIKit list is gone under the archive.

**Proof available here:** no simulator on the fleet Mac. The app and the UI test type-check against the iOS simulator
SDK; room logic tests 1295 of 1295. The UI check runs on the pull request's own iPhone run.

**Not covered by the UI check:** the archive's earlier pages (the sample archive has none).

**Known cases, by reading:** (a) On the new list ChatList tells "at the end" when it is made, asynchronously, so
after the archive handler has unset settledAtBottom: the archive settles at once and its top asks for a page as soon
as it shows, on a list that opens at its end. (b) A send queued while the archive shows (the archive has no box; a retry or a share)
does not ask for the newest post; after Back the reader is at the boundary and the post is below.

**Weakest premise (2):** that a cell's or the list's onAppear runs before anything on the new list reads roomDrawn; both call freshUIKitList, so either order works, but it is not seen on a screen.

**Weakest premise:** that ChatList's earlier-page hold (landing, topRead) behaves for the archive's pages as for the
room's; the store calls differ only in which page they read. Not seen on a screen.

**Rejected:** keeping the archive on the old list behind its own switch (a third arm to test, for a part nobody has
reported broken on the new list); drawing the archive in the same list without a rebuild (the rows are wholly replaced,
and the list would try to hold a place in rows that are gone).
