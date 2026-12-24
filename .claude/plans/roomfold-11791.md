# roomfold-11791: a room's message bubbles through a fold on the iPhone Duo stand-in

Card: kosmos#11791 (follow-up to #9002 item 2). Owner: Angel. Starts after #11781 merges (same test file; no stacking).

## Finished looks like
A DuoPanesUITests check opens the springcatalogue room with a tall post (KOSMOS_SAMPLE_ROOM_TALL=last, a new Debug sample value: the newest post is the tall one, 30 lines of about 500 pt),
unfolded beside the list, and reads the tall post's height; folds and reads it under 0.8 of that (each line back on one line);
unfolds and reads it over 1.25 times the folded height, a CONTROL that it wraps at the narrow pane again (only the folded check can see a lag: unfolded again, a stale wide bubble is squeezed by the narrow row to the same wrap, and a row left at the folded width is wider than the pane, so the reading drops it and the CONTROL fails). Green on two ios-duo phone runs. If it is red,
RoomView hands its ChatList the same `paneWidth:` and `twoPanes:` inputs #11781 gave the chat, and the check goes green.

## Steps
1. Worktree roomfold-11791 off main after #11781 merges.
2. Test first, no app change (only a Debug sample value, KOSMOS_SAMPLE_ROOM_TALL=last, in ProjectsView's sampleLongRoom; =1 is unchanged for RoomQuickSends): `testARoomsLongPostFollowsItsPaneThroughAFoldAndAnUnfold`, a copy of the chat's fold test with the
   room's launch values and controls (the room's box, "Post to everyone on this project": past the middle unfolded, near the left edge folded).
   The test reads only the tall post ("Post 9 of 9, a tall one", the newest post: with three short posts under it, a sideways phone's narrow room strip showed none of it) in the right-most navigation bar's pane, the same pane rule as the chat's check. Run 51626318189 (12-24) showed the first design read nothing: on the UIKit room list a post is ONE accessibility element (RoomBubble combines its children, avatar included) that fills its row, never a row plus separate words, so its width cannot show the bubble's (RoomListUITests says the same). The post's HEIGHT follows its bubble's width: unfolded (about 322 pt of text) each 500 pt line wraps in two, folded (up to about 650) each stays on one, so folded the post is about half as tall, and a post still on a stale width keeps its height. The element is the smallest carrying the post's words (RoomListUITests' smallest, never a cell around it). A CONTROL that each reading is over max(500, 1.25 times the window's height) proves it is the whole tall post (about 740 pt folded, about twice that unfolded). Frames are read by snapshot, as RoomListUITests does, so a recycled cell gives no frame rather than a failure. The room opens at its newest post, the tall one, so its bottom is at the list's end on screen, and every reading takes the post where it sits, with no drag: a drag lets the list pin its place to the tall post's top, far above the screen, after which the fold's shorter post leaves the screen and could never be read (and a drag after the fold re-lays out the cells, which could put right the lag itself). A post not on screen whole at the newest post fails a CONTROL that says this run cannot measure the fold. The room is drawn by the UIKit list a phone uses (KOSMOS_SAMPLE_ROOMLIST=1, asserted). The workflow expects 11 DuoPanes tests.
   Shot before each check.
3. ios-duo runs only on a pull request, so the test goes through the challenge loop and validation first, then a draft PR with ui-ready asked of Baron; one ios-duo run measures it.
   - Before any run counts, its UI-NOTE lines must show each reading's height, width, start and match count, and the three heights must make sense against the wrap (about half folded).
   - Red folded: RoomView first has to hold its own width and pane count (it has neither today, and an environment read on RoomView would not see the width its own `.measuresPaneWidth()` sets below it), then give its `ChatList(` call (RoomView.swift:1419) the same inputs the chat passes (`paneWidth: bubbleWidth, twoPanes: twoPanes`, ChatView.swift:885), run again, then two counting runs.
   - Green on two runs: the room does not lag; the check stays as a guard and the card closes on that evidence.
   - What green cannot tell: a room whose list took the new width and a room whose list the fold built again both read green. Either way the person sees no lag, so the card closes on behaviour, not on which path delivered it.
4. If a fix is added: a further review round on it, validation, and the PR body updated ("Addresses #11791").

## Result (12-24)
- Run 51638384737 on 41f50dd768: the other 10 Duo tests green; the room test RED on the fold check, not a control. UI-NOTE: unfolded 1340 tall, 292 wide at x428 (pane 511); folded 1340 tall, 293 wide at x128 (pane 874). The folded picture shows a narrow bubble alone on the wide screen. So a room's bubbles keep the narrow width after a fold.
- Fix, the red path above: RoomView holds `roomWidth` (measured by the GeometryReader that already measures its height) and `@TwoPanes twoPanes`, works out `bubbleWidth` as ChatView does (the room's width in two panes, the screen's otherwise), and passes `paneWidth: bubbleWidth, twoPanes: twoPanes` to its ChatList. Nothing else in RoomView reads them; its cells still read `\.paneWidth` from the list's environment, which ChatList now sets from the handed width.
- Next: review rounds on the fix, validation, push, then two green counting runs.

## Rejected
- Adding the inputs to RoomView without measuring first: the card's weakest premise is that the lag is general. A fix with no
  red run behind it cannot show it fixed anything.
- Building on #11781's branch: stacking (Splinter 12-23 09:02).

## Weakest premise
The height reading rests on the frame XCUITest reports for a post taller than the screen being its whole height, not the visible part; a frame clipped to the window or the list reads under the CONTROL floor (set above the window's height) and fails there, never on the fold check, and the UI-NOTE heights show it.
The chat's lag showed on some runs and not others with the same code. A room that reads green twice may still lag on a third
run, so a green "no fix needed" outcome is weaker evidence than a red-then-green one.
