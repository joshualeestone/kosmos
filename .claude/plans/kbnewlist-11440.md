# kosmos#11440: the room keyboard check runs on the room list people get

## What finished looks like
`LongPressKeyboardUITests.testRoomKeyboardStaysAndPanelOpens` opens the room on the UIKit room list (the list every
person has had since kosmos#9983, 12-05), asserts that list drew it, and passes on the oldest-iOS job (iOS 17.5)
without a retry. Nothing else in the app or the tests changes.

## Why
The check's launch set `KOSMOS_SAMPLE_AGENTS=1` and never `KOSMOS_SAMPLE_ROOMLIST`, so `RoomView.uikitRoomChosen()`
returned false and the room drew on the OLD lazy list, which people reach only through Settings > "rooms back on the
old list". On iOS 17.5 that list fails the check in about 1 of 3 attempts, before any press ("the post's middle is
behind the keyboard"), on unchanged main. The UIKit list passed it first try 3 of 3 (diagnostic branch
diag-ios17kbbase-11440 at 23fee979f1: runs 50321145308, 50328064615, 50343400977, all 17 of 17).
Those runs carried the launch variable only, not the room-list-uikit assertion added here, so they are evidence
for the cause, not proof of this commit: the oldest-iOS run on this branch is.

## The change
- Add `"KOSMOS_SAMPLE_ROOMLIST": "1"` to the check's launch dictionary.
- Assert `app.collectionViews["room-list-uikit"]` exists, exactly as RoomListUITests does, so the pass can never be the
  old list's.

## Rejected
- Excusing the check below iOS 18 (XCTExpectFailure): it would hide a check that passes on the list people get.
- Keeping a second, excused copy on the old list: the old list is opt-in through Settings; its iOS 17 keyboard
  position is not what anyone sees by default. If it matters, it is its own card.
- Adding `KOSMOS_SAMPLE_ROOM_KEEPPOST=1` (RoomListUITests sets it): the app reads it only on the send path
  (ios/Kosmos/ProjectsView.swift, dropping a pending post), and this check never sends.

## Weakest premise
Three first-try passes is a small sample; the old list failed about 1 in 3. If the check fails again on the UIKit list,
this card reopens with that run.

## Verify
Oldest-iOS job (`gh workflow run ios-oldest.yml --ref kbnewlist-11440`) on iOS 17.5, plus the PR's own iOS jobs. No
local simulator or Xcode on this Mac.
