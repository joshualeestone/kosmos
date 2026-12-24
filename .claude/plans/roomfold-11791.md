# roomfold-11791: a room's message bubbles through a fold on the iPhone Duo stand-in

Card: kosmos#11791 (follow-up to #9002 item 2). Owner: Angel. Starts after #11781 merges (same test file; no stacking).

## Finished looks like
A DuoPanesUITests check opens the springcatalogue room with a long post (KOSMOS_SAMPLE_ROOM_TALL=1, so one post is wide enough to
be held to the pane's share), unfolded beside the list; reads the tall post's width within its pane's share; folds and reads it
more than 20 pt wider and wider than 0.78 of the unfolded pane (the most a post still on the unfolded width can draw); unfolds and reads it again (a CONTROL that the post is still read). Green on two ios-duo phone runs. If the check is red
folded, RoomView hands its ChatList the same `paneWidth:` and `twoPanes:` inputs #11781 gave the chat, and the check goes green.

## Steps
1. Worktree roomfold-11791 off main after #11781 merges.
2. Test first, no app change: `testARoomsLongPostFollowsItsPaneThroughAFoldAndAnUnfold`, a copy of the chat's fold test with the
   room's launch values and controls (the room's box, "Post to everyone on this project": past the middle unfolded, near the left edge folded).
   The test reads only the tall post ("Post 6 of 9, a tall one") in the right-most navigation bar's pane, the same pane rule as the chat's check. A room post is one combined row that can come back as the row, its words, or both, so a reading counts only when both come back, and the inner frame (the words) is measured (kosmos#10294). A read with one frame is not counted: by position alone a lone row can pass for words when the list reaches past the safe-area inset, and a false green is worse than a red CONTROL. The tall post can sit off the screen below three short posts, so the room is dragged until it is read. The room is drawn by the UIKit list a phone uses (KOSMOS_SAMPLE_ROOMLIST=1, asserted): a sample run that names no list draws the old SwiftUI one. Only the folded check can see a lag: unfolded, the row's margins hold the words under the pane's share even at a stale width, and (not measured) the sample's wrapped lines may read about the same at either width, so unfolded readings are CONTROLs (words read, over 0.45 of the pane), not checks of the width. The workflow expects 11 DuoPanes tests.
   Shot before each check.
3. ios-duo runs only on a pull request, so the test goes through the challenge loop and validation first, then a draft PR with ui-ready asked of Baron; one ios-duo run measures it.
   - Before any run counts, its UI-NOTE must show each reading from 2 frames, starting past the avatar slot inside that state's list frame (the words, not the row).
   - Red folded: RoomView first has to hold its own width and pane count (it has neither today, and an environment read on RoomView would not see the width its own `.measuresPaneWidth()` sets below it), then give its `ChatList(` call (RoomView.swift:1419) the same inputs the chat passes (`paneWidth: bubbleWidth, twoPanes: twoPanes`, ChatView.swift:885), run again, then two counting runs.
   - Green on two runs: the room does not lag; the check stays as a guard and the card closes on that evidence.
4. If a fix is added: a further review round on it, validation, and the PR body updated ("Addresses #11791").

## Rejected
- Adding the inputs to RoomView without measuring first: the card's weakest premise is that the lag is general. A fix with no
  red run behind it cannot show it fixed anything.
- Building on #11781's branch: stacking (Splinter 12-23 09:02).

## Weakest premise
The element shape (row, words, or both) may differ on the hosted runner; a run that never reads the words fails its CONTROL rather than passing, and the plan then takes a Debug width reading instead.
The chat's lag showed on some runs and not others with the same code. A room that reads green twice may still lag on a third
run, so a green "no fix needed" outcome is weaker evidence than a red-then-green one.
