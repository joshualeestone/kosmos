# roomuikit-9644: project rooms on the new message list (kosmos#9644; first written as roomlist-9644)

Splinter 12-01 15:19, from Angel's read for Josh. Read on main 62afbc0d24. Plan first; the simulator only after 18:00 and
after build 79's own checks.

## Done when (this card)
1. A plan that says what a room's list does that a chat's does not, and whether ChatList can draw rooms with a small seam.
2. A yes or no on the fault for rooms, from the code and then from the simulator (200 posts, two tall ones, tap the box,
   send ten).
3. If yes: rooms on ChatList behind their own switch, OFF until it does everything the old list does, and one named person
   who will try it on a real phone, asked once.

## What the code says now (read, not run)
- **The room's list is the same SwiftUI lazy list the chat had.** RoomView.thread is ScrollView + LazyVStack + an id anchor
  (PositionById) + the DM's KeyboardHold (#7654). The chat moved off exactly this (#8221: the lazy list drew nothing in 15 of
  15 box-flip runs on the simulator).
- **Rooms already blank.** RoomView carries the chat's older answers: roomBlankLook rebuilds a list with no post drawn
  (#7957, "CI, twice on one PR": the hold placed the list by id and the room stayed blank), and BlankListRing (#8053) shows
  the dots and Try again. So the fault class is present in rooms, mitigated the way the chat was before #8221.
- **Rooms send no blank report.** RoomView has no diagCapture, no report and no chat-open count (grep on main: no
  diagReport, chatOpenRequest or chatShift). Its rebuild only writes a trace line into ChatView's ring. So the card's weakest
  premise, "the seven captures on 12-01 were all chats", cannot tell us rooms do not blank: a room's blank has no way to
  arrive as a capture at all.

## What a room's list does that a chat's does not (the seam list)
| Room does | ChatList today | Seam |
|---|---|---|
| Posts from many speakers, grouped (items), reply headers | cells are any SwiftUI view (`cell: (String) -> AnyView`) | none: the room's itemView as the cell |
| A reply's header jumps to the post it answers, centred, and flashes it (#7101); also from search | only "go to the newest" (`newest` bump) | NEW: go to an id, centred, as an input like `newest` |
| Earlier pages at the top (store.older, cursor, failed line with Try again) | earlier pages for chats (`landing`, `dropped`, `atTop`, `topRead`, slices 7, 14, 16) | likely none: the same contract, fed by the room store; to confirm with Angel |
| The archive (#7365): its own rows, its own top, a boundary row in the live part | none | the archive as a second ids list; where it opens is the question |
| Search: filters the rows shown, partial-read line, no-match line | chat search | ids change; the lines are cells or overlays |
| Sends on their way (store.pending), "cannot read this room" line | sends and the room at the end | cells |
| Keyboard: KeyboardHold keeps a reader's row as the keyboard rises | ChatList keeps a reader's place itself (slice 3) | the hold goes, as it did for chats |
| Blank: roomBlankLook rebuild + BlankListRing | reports and never repairs (build 79's diagCheckUIKit) | a room report, sent as #9634's chat report is (a later slice) |
| Above the list, not in it: needs line, held notice, working line, composer | not the list's | none |

## Plan as first proposed (superseded by "Order, as agreed with Angel" below)
- Slice 0 (now, no app change): this plan and the count above.
- Slice 1: a room blank becomes visible: the room's rebuild and ring send a report the way a chat's does (#9634's road,
  `list: "room"`), so a field blank in a room is counted before and after the move. Small, and it settles the weakest premise
  with data rather than a guess.
- Slice 2: ChatList gains "go to an id, centred" (the reply jump and search need it), with its own UI check on chats first.
- Slice 3: RoomView draws its live part with ChatList behind `kosmos.room.uikitlist` (OFF by default; a Settings switch beside
  the chat's), the room's cells as they are. The archive stays on the old list in this slice.
- Slice 4: the archive on ChatList; then the switch defaults on once the room's UI tests pass on both lists and one person has
  tried it on a phone.

## Angel's answers (m8208, 15:21, read on ChatList at origin/main, not run)
1. **Go to a post, centred:** a small input beside `newest`, working WITH the place-keeping. Shape it like `newest`: an
   (id, counter) the room bumps, with atEnd false and a toNewestAt-style window, so slice 11 does not read the jump as the
   person's scroll. Reuse slice 12's focus code (about ChatList 730-775): layoutIfNeeded, read the row's frame, set
   contentOffset to centre (f.midY - (shownTop + shownBottom) / 2, clamped); layoutIfNeeded again and correct ONCE, since
   rows drawn for the first time come in at real heights; then hold `place` by that row. **Never
   scrollToItem(.centeredVertically) on a row not yet drawn: it places by estimated heights, the #7420 class.**
2. **Earlier pages:** the room store can drive them. ChatList knows only ids and four numbers (landing, dropped, atTop,
   topRead); everything chat-shaped is in ChatView. The room store must number its landings, say when it dropped pages,
   and give ids UNIQUE across all loaded pages (the diffable source throws on a repeat; ChatView dedups, "Each id once").
3. **Archive:** stays on the old list for the first slice (agreed).
4. **Speaker or height assumptions:** none in ChatList. The chat-shaped parts are ChatView's feed: the trailing "end" cell
   and endRoom (the fade plus the working line, #8283), and sends as their own cells. A room has no working line, so its end
   room is the fade alone. A reply header is part of the post's cell.
5. **Her addition, taken:** slice 1 is a room blank report on #9634's road AND a chat-open-style count per list for rooms,
   since a count shows a room that blanks and heals, which a report never would.

## Order, as agreed with Angel
1. Rooms: a blank report (#9634's road, after #9642 merges; the board's list field gains "room") and a per-list open count.
2. ChatList: go to an id, centred, as above; its UI check on chats first. After 79 (Angel's ChatList work for 79 first).
3. RoomView's live part on ChatList behind `kosmos.room.uikitlist`, OFF; unique ids across pages; end room = the fade.
4. The archive; then default on after one named person tries it on a phone, asked once.

## Slice 1, being built: STACKED on sendwhat-9634 (Splinter 15:21)
Branch roomblank-9644, made from origin/sendwhat-9634 (21bd6eae85, PR #9642, not merged yet). Its PR waits for #9642 to
merge and is then rebased onto main; until then this branch's diff includes #9642's commits.
- 1a, the count: engine/chatopens.js gains a `room` block per build (LISTS ['uikit', 'room']), POST /api/phone/room-open,
  Board.roomOpenRequest, and RoomView feeds Board.ChatOpenCount where ChatView does (shown, rows drawn, the last post
  leaving, a rebuild, messages arriving, finished as the room leaves or the app goes to the background; excused by a
  search, the archive, or sends filling the screen).
- 1b, the report: on the first rebuild of a showing (roomBlankLook), RoomView offers a banner above the posts, "This room
  went blank and was rebuilt.", with the chat's Send what happened, Sending, Sent with a check mark, Could not send with Try
  again and Share instead, or Share instead alone on a refusal. The report: the board's heading, what happened, versions,
  list room, the room's numbers (posts, drawn, rebuilds, search, archive) and the shared ring of recent events, never a
  post's words. Sent with Board.chatDiagBody(list: "room") to POST /api/phone/chat-diag; checked by Board.chatDiagResult.
  RoomDiagSendUITests (springcatalogue, KOSMOS_SAMPLE_ROOM_DIAG=1, kept and refused) on CI.
  - Rejected: one shared banner view for chats and rooms. It would rework #9642's banner, reviewed over 8 rounds, before
    that PR merges. The parts that decide the check mark are shared already (Board.chatDiagResult, the body, the request
    and the words); only the view and its send are the room's own. A later card can fold the two views into one.
  - Weakest premise: that a rebuild is the room's blank worth reporting. A room blank the ring shows but no rebuild
    follows is counted (1a), not offered as a report.

## Simulator (after 18:00, after 79's checks)
Prepared: KOSMOS_SAMPLE_ROOM_LONG=200 (exists, #7645) plus KOSMOS_SAMPLE_ROOM_TALL=1 (new, Debug only: posts n-11 and n-3
about 30 lines each). The measuring recipe is #8221 batch 1's, on the never-merged experiment branch uikitlist-8221 at
ae2d2be9fb: a fresh simulator per run, rows on screen sampled every 0.2 s from 5 s to 38 s; reuse it for the room.
KOSMOS_SAMPLE room with 200 posts, two tall ones; tap the box; send ten; count frames with no post drawn, as #8221 batch 1
counted the chat (15 of 15 box-flip runs). Both lists once slice 3 exists. A count of zero on the old list makes this card the
plan only, as it says.

## Weakest premise
That ChatList's earlier-pages contract fits the room store as is. The room's older pages, archive and search were built
for the lazy list, and Angel knows where ChatList's assumptions about a chat sit.

## Slice 1 as built (Splinter 12-04 19:18: the counting step is over; the move is the top iPhone job)
Josh 12-04 18:45 to 19:32, a project room on his phone: "The conversation did not load.", the ring and "Loading the
conversation..." on every keystroke, and after his own post the list far back in time.

**Finished looks like:** a project room's live part is drawn by ChatList by default; typing with the keyboard up and posts
arriving keep the newest post on screen; his own post is on screen at once from wherever he was reading; a reply header still
goes to its post, centred and flashed. (No Settings switch since the 12-05 rebase: see below.)

- ChatList: `goTo` + `goToCount` (Coordinator.toRow): the row centred in what shows, laid out and centred again once at its
  real height, held as the reader's place; never scrollToItem. `listId` names the list for UI checks.
- [SUPERSEDED 12-05: no key, and Release keeps the old list; see the rebase section] RoomView: `roomList` picks `threadUIKit` for the live room (`RoomView.uikitRoomChosen()`, key kosmos.room.uikitlist,
  default on; Debug KOSMOS_SAMPLE_ROOMLIST wins, sample runs read the old list without it). The old `thread` draws search
  and the archive (the next slice). Cells are itemView and pendingView; lines (older failed, archive boundary, empty room,
  cannot read) are cells; the loading dots float over the top. A post bumps `roomNewest`; .roomScrollToEnd too. Earlier
  pages: atTop and topRead ask loadOlderUIKit, which bumps `roomLandings`. The reply jump is `replyJump(_:go:)`, shared.
  Not on this list (ChatList does it itself): the keyboard hold, the end retries, the tray and keyboard keep-newest, the
  blank ring and roomBlankLook.
- [REMOVED 12-05, kosmos#9857] Settings: "New room list" beside "New chat list".
- Pins: the room suite's seal-line order reads `roomList`; the sweep's dots count is 5 (4 places, the first-read dots included).

**Tests:** RoomListUITests (3, the UIKit arm): typing twelve words with the keyboard up keeps the newest post on screen; five
posts each on screen and 2 s later; a post made from far up is on screen. Mona's RoomSlowArrivalUITests with
KOSMOS_SAMPLE_ROOMLIST=1 for posts arriving late, once it reproduces on the old list.

**Weakest premise:** that ChatList keeps a room's reader at the newest through a pending post being swapped for the Mac's
row exactly as it does in chats (the same ids pattern, "pending:" prefixed). TenSendsUITests measured it for chats only.
**Known gaps for slice 2:** search and the archive on the old list; leaving the archive returns to the newest, not the boundary
row; no `dropped` signal from the room store (a reader in earlier pages that vanish falls to the top of what is left).

### Review ledger, slice 1
- R1 BLOCKER fixed: after a cold open the list's one "at the end" came before the posts, so settledAtBottom never set and the top never asked for earlier pages. Now settled on the first read, on reopen, and a settle with the top showing asks.
- R1 WARNING fixed: the archive's and search's entry/exit handlers lived inside the old list, which is built with the change already made; they now sit on the choice (roomList).
- R1 WARNING fixed: the top no longer retries over the "could not load earlier messages" line; that is the person's button.
- R1 CONVENTION fixed: the far-up check also asserts posts are still drawn, so a blank cannot pass it.
- R1 WARNING deferred (slice 2): no room blank report on the new list (the chat's diagCheckUIKit has no room twin yet). The board's open count (roomDrawn, openCount) still runs. Rejected for slice 1: porting the lazy list's roomBlankLook, whose rebuild is the blank Josh sees.
- R1 WARNING deferred: VoiceOver focus after a reply jump in a hosted cell is unproven (ChatView never set it there). At worst no focus move; the jump and flash work regardless.
- R1 CONVENTION accepted: the older room checks keep checking the old list (sample runs default to it), the list behind the Settings switch.
- R2 BLOCKER fixed: two checks looked for a Post button by the text box's label; now `composer-send`.
- R2 BLOCKER fixed: the sample room drops a post at once; KOSMOS_SAMPLE_ROOM_KEEPPOST=1 (Debug) keeps it on its way, so the checks see where it is drawn. The swap to the computer's row is not staged (Mona's KOSMOS_SAMPLE_ROOM_SLOW is the stage for late arrivals).
- R2 WARNING fixed: the box is found by its label (the placeholder goes once it holds words).
- R2 WARNING fixed: opening the magnifier alone no longer swaps to the old list; only a search that filters does.
- R2 WARNING fixed: the earlier-pages failure line uses ChatList's "earlier-failed", drawn in place over a reader at the top.
- R2 WARNING fixed: each swap between lists bumps the epoch and clears roomDrawn, so a stale look or cell never counts for the other list.
- R2 NIT fixed: "room-failed" is after the newest for ChatList's focus code.
- R2 C1 fixed: conflict markers from the plan cherry-pick removed (the newer text kept).
- R2 C2 deferred: no check stages earlier pages or the reply jump on the room (the sample room has no older cursor). Slice 2 adds a paged sample; until then this logic is reviewed, not run.
- R3 WARNING fixed: a page that changes nothing tells the list nothing; a reader still at the top is asked once more a second later (the chat's backstop), never more than once.
- R3 WARNING fixed: closing the magnifier asks for earlier pages if the reader was left at the top.
- R3 WARNING deferred (same as R2 C2): paging, the reply jump and the pending-to-row swap have no running check yet; shipped on by default because the old list is the one blanking (Splinter 19:18), with the Settings switch as the way back.
- R3 CONVENTION fixed: test 3's comment no longer claims a sample answer.
- R3 CONVENTION rejected: "review N" in comments is this repo's practice for tying a line to its reason.
- R3 NIT accepted: each swap builds the new list twice (onChange bumps the epoch after the build); harmless, the callbacks carry the same values.
- R4 WARNING fixed: putting away a search that had already been cleared left the room unsettled (no rebuild to settle it), so earlier pages stopped; the choice's handler now settles at once at the end, else a second later, as the old list did.
- R4 WARNING deferred (slice 2): the room open count does not say which list drew a showing (the chat has its own route per list). Needs an engine change; until then a build's room count is read as the new list's, since the switch is on by default.
- R4 CONVENTION deferred: no sample escape to test the Settings switch reaching the room (the chat's KOSMOS_SAMPLE_UIKITLIST_SWITCH); slice 2.
- R4 CONVENTION fixed: a comment says the room switch is deliberately not in the chat switch's launch note.
- R4 NIT accepted: the reply jump is not animated on the new list (centred, laid out, centred again once; an animation would read estimated heights). The flash still marks the post.
- R4 NIT accepted: a jump while a finger is on the list does not move it (as a finger on the chat list is never moved).
- R5 WARNING fixed: the choice's search handler no longer runs while the archive is open (it was clearing the old list's own flag), and loadOlderUIKit asks only while the UIKit list shows.
- R5 WARNING fixed: a landing hold as the chat's slice 16: a top reading queued before a page landed does not ask again; released when the list reads its top after the landing, or by the one-second backstop.
- R5 WARNING fixed: the settle trigger no longer retries over the "could not load" line.
- R5 NIT accepted: the flash and focus run when the jump could not move (as the old list for a post not loaded).
- R5 NIT open to CI: the post checks rely on BubbleText exposing its words (a failure there is loud, not a false pass).
- Mona 20:11 (m9832): her slow-first-read stage (KOSMOS_SAMPLE_ROOM_SLOW=3) did NOT reproduce the blank on the old list, with or without her self-repair. So there is no reproducing stage to prove the move against; slice 1's proof is RoomListUITests on the new list (positive behaviour), not a before/after on a staged blank.
- R6 WARNING fixed: the room cells no longer add the old list's 12 pt sides on top of ChatList's 16 (link cards overflowed on 375 and 390 pt phones).
- R6 WARNING fixed: room cells carry .id(item.id) as the chat's rows, so a reused cell is a new row (appear, thumbnails, state).
- R6 WARNING fixed: the landing hold ends a second after each landing (keyed to that landing), the backstop's own ask included, so a landing that changes no ids never holds the top.
- R6 WARNING fixed: the "could not load" line and the archive boundary are hidden under the magnifier, as the old list did.
- R6 NIT accepted: the new list's top inset is ChatList's 12 pt (the old list's 8).
- R7 WARNING fixed: rowsPart (the old list's note of which rows it last drew) is set again on every swap, so a filtered search then the archive then back does not double the archive's scroll to its end.
- R7 WARNING deferred (same as R2 C2): earlier pages on the room list have no running check; correct while RoomStore stays on the main actor (it is @MainActor), which is what makes the landing count and the rows one update.
- R7 CONVENTION accepted: @State roomUIKit's initial read runs on each init (one UserDefaults read; @State keeps the first).
- R7 NIT fixed: the far-up check waits for a drawn post instead of reading once.
- R7 NITs accepted: goToCount used on a refused jump (as R4/R5); heldByFocus cleared by the next at-end; a post in the same transaction as a swap; idempotent handlers on both sides.
- R8 WARNING fixed: flashed, adding, addFailed and fileStates were read only inside hosted cells, built outside the room's body, so SwiftUI might not redraw on a change (the reply flash never clearing). threadUIKit's body now reads them, and ChatList's apply reconfigures the visible cells on every update. The chat's conversationUIKit reads fileStates the same way: a follow-up card, not this slice.
- R8 NIT accepted: the line cells have no 3 pt vertical padding (visual, up to 6 pt tighter than the old list's spacing).
- R8 NIT accepted: the one-second settle after a search is put away does not check `visible` (harmless, settles off screen).
- R9 WARNING fixed: the choice's archive handler stands down under a filtering search (the old list is already up and places the reader itself), so one change no longer runs two handlers in an undefined order.
- R9 WARNING fixed: a top reading during a page's load (a new post's apply) no longer releases the landing hold.
- R9 WARNING fixed: before the room's first read the new list shows the loading dots, never an empty screen.
- R9 WARNING accepted (as R2 C2): the checks keep the post on its way; the swap to the computer's row is not staged.
- R9 CONVENTION/NITs accepted: as R4, R5 and R7 (refused jumps, layout inside the update, two builds per swap).
- R10 WARNING fixed: a cold open no longer asks for an earlier page at once (the settle ask read a top reading from when the list held only the dots); topRead asks once the rows land. A swap clears olderShowing, so the new list reads its own top.
- R10 WARNING fixed: opening the archive from the new list unsettles the room before the swap (and settles it back if the archive did not open), so the archive's fresh top never asks for a page before its opening scroll.
- R10 NITs fixed: the backstop does not release the hold during a load; the search-put-away ask checks the hold; a duplicated comment.
- R10 C1 fixed: the plan's pin note says 5.
- R11 WARNING fixed: a short room whose top already shows is asked again when the room settles, 0.3 s later so the list's reading of its rows (not the dots-only reading of a cold open) decides.
- R11 WARNING fixed: no earlier page is asked while the room is not on screen.
- R11 note for slice 2: ChatList's hosted cells carry only the message-actions and pane-width environment, so \.roomArchived reads false there; true only in the archive, which is still the old list. Carry it when the archive moves.
- R12 WARNING fixed: the archive opened from the new list is a freshly built old list whose own archive handler never runs; its first appearance now makes that handler's two end moves (iOS 16 to 25 needed them: one scrollTo can land short).
- R12 NITs accepted: a failed archive open from the boundary row stays unsettled (nothing to load there today); an ask refused while off screen is not repeated on return until the reader moves.

## Rebased onto main 12-05 (Angel): no room switch, so no way back on a phone
- Main removed the chat's "New chat list" switch and the Settings Chat section for build 84 (kosmos#9857, Josh 12-03).
  Slice 1's "New room list" toggle and its `kosmos.room.uikitlist` key are gone with it; `uikitRoomChosen()` returns the
  new list in every Release build, and only Debug's KOSMOS_SAMPLE_ROOMLIST chooses (UI checks). The lines above that name
  the key, the toggle or "Settings can put rooms back" describe slice 1 before the rebase.
- Consequence, stated because R3 leaned on the switch: the way back is a build, not a tap. Paging, the reply jump and the
  pending-to-row swap still have no running check on this slice. Slice 2 (roompaged-9644, run 12-05 06:11: arm and three
  controls) adds the new list's blank check, search on the same list and the return from the archive to the boundary.
  The two slices should ship in the same build: slice 1 alone in a build is not the intent.
- Weakest premise: that nobody needed a phone-side way back while rooms are proven. Recorded on kosmos#9644.
- Squashed to one commit for the rebase; the 29 commits are on origin/backup/roomuikit-9644-pre-rebase-1205.
- Review after the rebase, round 1: plan brought in line (this section); `topRead`'s parameter renamed `landingSeen`.
  Deferred to slice 2, which replaces the code they describe: the three handlers on a filtered search put away (slice 2
  keeps a filtering search on the new list, so no swap happens) and the missing blank check on the new list (slice 2 adds
  it). Deferred to a follow-up card: VoiceOver focus after a reply jump on the new list (the `.accessibilityFocused`
  binding sits in a hosted cell outside RoomView's tree, so the move may do nothing; reasoned, not measured), the
  `heldByFocus` reset in `toRow`, and the double build on a swap (accepted as R3).
- Round 2: the send count each list compares against is reset to the sends there are now on every swap, so the list
  coming in neither skips nor repeats the newest-jump for the next send. Deferred: UI checks for the archive, search and
  the reply jump (slice 2 adds the first two; the reply jump stays as R3); a jump to a post not loaded flashes without a
  scroll, as the old list's "not loaded keeps the jump's own behaviour".
- Round 3: slice 1 now leaves rooms on the OLD list in Release (`uikitRoomChosen()` returns false outside a Debug
  KOSMOS_SAMPLE_ROOMLIST run); slice 2 turns the new list on. With no switch, that is what stops slice 1 reaching a build
  alone with no blank check, the newest instead of the boundary after the archive, and no `dropped`. Reversible in a line.
  This supersedes "on by default" wherever it appears above. Deferred, unchanged: a check that bumps `goToCount` (the reply
  jump, R3), VoiceOver focus after a jump (follow-up card), `heldByFocus` in `toRow`.
- Weakest premise of that call: rooms keep the old list's blanks until slice 2 is in a build; slice 2 is built and its
  simulator run passed, so the gap is one merge, not a slice of work.
- Round 4: the UI check's header no longer calls the new list the default. Known gap, recorded: a room's open count
  names the list chosen when the room opened (`roomUIKit`), so a showing spent mostly in search or the archive (the old
  list) is counted under the new list's block; search and the archive excuse the count, so it is small. To revisit when
  slice 2 turns the list on.
- Round 5: superseded as-built bullets marked in place; the reply jump comment says the new list's focus move may do
  nothing; roomblank-9644.md points at this file. Deferred, unchanged: a reply-jump check and a paged sample before
  slice 2 turns the list on (slice 2's gate, R3); the lit bubble on a long press (the chat's list has the same limit).

### Slice 2, piece 3 (12-05 03:0x): back from the archive to the boundary row
- Leaving the archive from the new list now returns the reader to the boundary row (still drawn), else the newest post, as the
  old list does. The list is rebuilt for the swap and a new ChatList takes its first goToCount as done, so RoomView bumps it on
  the new list's onAppear (review 1 below). The boundary is row 0, so toRow clamps it to the top, as the old list puts it.
- Check: RoomListUITests.testRoomOnTheNewListComesBackFromTheArchiveToTheBoundary; control KOSMOS_SAMPLE_NOARCHIVEBACK=1 must fail it.
- Weakest premise: that one main-queue turn is enough for the rebuilt list's updateUIView to have applied its ids (unmeasured
  until the check runs).

### Slice 2, piece 4 (12-05 04:2x): the room's search on the new list
- A search that filters no longer swaps in the old list: uikitShowing is the live room and its search; only the archive
  draws the old list. The filtered posts are the list's ids; a search matching nothing is a cell "no-match:<words>" (the
  words in the id, so each new query is a new cell and its sayOnce speaks it) with the old list's two lines (no match,
  or the partial-read line), spoken as there.
- Putting away a search that filtered goes to the newest post (roomNewest), as the old list's own handler did, and does
  not ask for earlier pages off the filtered list's top reading. Earlier pages are never asked while searching
  (loadOlderUIKit's own guard, unchanged).
- Accepted difference: a reader at the end of the filtered list follows a new post that matches (ChatList's rule); the
  old list held still while searching (the board's convPause). Not a blank, not a jump away from what was read.
- R4 (the room open count by list) is already on main: server.js room-open-uikit, the roomuikit block (engine/chatopens.js).
- Check: RoomListUITests.testRoomOnTheNewListSearchesOnTheSameList. Its "room-list-uikit still exists under the search"
  assertion is what the old code fails (it swapped lists); to be measured with that code as the control arm.
- Weakest premise: that ChatList's hold of the reader's place through a large id change (150 posts to 1 and back) behaves
  as through page landings. Unmeasured until the check runs.

### Review ledger, slice 2 pieces 3 and 4 (blind, 12-05 04:22)
- W1 fixed: the jump back to the boundary hung on the order of two updates (a list made after the goToCount bump takes it as
  done). Now archiveBackPending is set on Back and the rebuilt list's onAppear asks the jump, on the next turn, same epoch.
- W2 fixed: a search started from higher up held the reader's place in the history; the old list (built fresh) opened at the
  newest match. onChange(of: searching) to true bumps roomNewest. Control switch KOSMOS_SAMPLE_NOSEARCHNEWEST=1.
- W3 fixed: the Cancel check ran from the no-match state, where the list is at its end anyway, so it could not fail. Now it
  searches "of 150." (every post), swipes up in the results, then Cancels. Control switch KOSMOS_SAMPLE_NOSEARCHBACK=1.
- NITs fixed: the archive handler's comment (no filtering search under it now), the no-match id's stated reason, "centred".
- Round 2 (blind, 04:25): W1 fixed, leaving the room (or an account change) during a filtering search now bumps roomNewest
  too (filteredInMode is cleared there before the searchMode handler can read it). W2 fixed, the archive-back flag is taken
  only by the list made for the current epoch (the body's listAt), so the list being replaced cannot take it first. W3
  fixed, no blank check while searching (each keystroke takes cells away). NITs: the no-match id uses the trimmed words;
  the one-post search asserts its neighbours are gone too.
- Round 3 (blind, 04:29): no behaviour bug in the flows. W fixed: the blank check skips only a search that filters
  (searching), not the open magnifier. NITs fixed: the no-match id comment; the one-post check keeps only posts 6 and 8
  (cells off screen are not in the tree, so the others could not fail).
- Round 4 (blind, 04:31): no blocker. W fixed: archiveBackPending is cleared on leaving the screen, an account change and
  the archive opening again, so a Back no list took never jumps a later list. The order risk itself (the flag set after the
  new list's onAppear) stays the weakest premise of piece 3: the archive check measures it on one simulator. NIT fixed:
  deleting the words with the field open goes to the newest post (as the old list's rebuild did), once.
- Round 5 (blind, 04:32): no behaviour bug, every assertion can fail for the right reason. NIT fixed: the "room-list-uikit
  still exists" assertion moved right after typing, so it is the one the old code fails. Converged.

### Slice 2 replayed onto #9983 (12-05 08:2x, Angel)
- The ten slice 2 commits replayed onto roomuikit-9644 after its rebase onto build 85 (#10071). Skipped: the check for a
  Settings "New room list" switch, which main removed (#9857) and #9983 replaced with the Diagnostics row.
- Superseded above: "Known gaps for slice 2 ... no `dropped` signal" (piece 5 below closes it); round 3's "slice 1 leaves
  rooms on the OLD list in Release" (#9983 turns the new list on, Splinter 07:19); round 4's search-counted-under-the-new-list
  note (search now draws on the new list, so no swap).
- Piece 5, dropped rows: a read that takes away rows the room had loaded (a page sharing none of them, or an archive move)
  bumps RoomStore.dropped, which the room passes to ChatList.dropped; a reader whose rows all went lands at the top of what
  remains, as in a chat. Board.roomRowsDropped has logic tests with controls. Weakest premise: no UI check reaches it (the
  paged sample's re-read always merges), so the list side is the chat's code, proven in chats, not in rooms.
- Review of the replay: the new list's blank check now follows build 85's "report" switch (off: the trace only, no line and
  no Send button, which were on screen at every dead box on build 84); it asks the new list's own scroll view whether a
  finger is on it (roomScrolling is the old list's); RoomListUITests counts 9; stale "search draws the old list" comments.
- The new list's blank check never rebuilds or replaces the list (reported, not repaired), so it cannot recreate build
  84's sequence of a list replaced after the keyboard went down.
