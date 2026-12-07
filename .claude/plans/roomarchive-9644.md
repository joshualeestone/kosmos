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
- Opening and closing the archive make a new list (roomListEpoch), as the swap to the old list did: the archive opens at
  its newest post, and the way back still goes to the boundary through `archiveBackPending` in the new list's onAppear.
- `threadUIKit`: in the archive, its rows under its own top lines (`archive-earlier-failed`, `archive-start`,
  `archive-empty`, and the no-match line for a search inside it); no sends, no live-room lines, dropped 0.
- `loadOlderUIKit` loads the archive's earlier pages (`RoomStore.loadArchiveOlder`) in the archive; `olderFailedUIKit`
  reads the archive's failure there. The callbacks use it.
- A search put away inside the archive follows the live room's rule (it is on this list now).
- Removed: the old list's onAppear branch for "opened from the new list with the archive showing" (unreachable now).

**Test:** RoomListUITests' archive check now asserts the archive is on the UIKit list (its first sample post drawn
there, the live boundary row not), then the way back as before. It fails on the code before this change, where the
UIKit list is gone under the archive.

**Proof available here:** no simulator on the fleet Mac. The app and the UI test type-check against the iOS simulator
SDK; room logic tests 1295 of 1295. The UI check runs on the pull request's own iPhone run.

**Weakest premise:** that ChatList's earlier-page hold (landing, topRead) behaves for the archive's pages as for the
room's; the store calls differ only in which page they read. Not seen on a screen.

**Rejected:** keeping the archive on the old list behind its own switch (a third arm to test, for a part nobody has
reported broken on the new list); drawing the archive in the same list without a rebuild (the rows are wholly replaced,
and the list would try to hold a place in rows that are gone).
