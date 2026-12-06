# kosmos#8046 rooms: the native Android Projects list and one project's room

**Posture:** production. One piece of #8046 (Liu Kang, 12-05 04:35 CST). Branch `rooms-8046`, based on `agents-8046`
(6b18263d70); the PR targets `agents-8046` (#10042) until it lands, as Sub-Zero's `chat-8046` does.

## Goal
Today the Android app's Projects tab opens the board's web page. On the iPhone, Projects is native: the list of
projects and, on a tap, that project's room (its posts and a box to post in). This piece builds the same on Android in
Compose, over the board client in `io.kosmos.app.board`, in the way the Agents list (slice 2) does it.

## Done when
1. On the Projects tab, once the Mac answers `GET /api/projects`, a native list shows each project: name, one status
   word (Question, Question held, Issue, Paused, Working, Restarting, Built but waiting), the unread bubble, newest
   first, archived ones apart. Before the Mac answers, or when its session has ended, the board page stays in view (the
   same rule as the Agents list: a gate sign-in page is never covered).
2. Tapping a project opens its room natively: the newest 50 posts (`GET /api/project/<id>/room?n=50&archive=0`), with
   the sender's name on each run, Kosmos's own lines (notes, valve bands, refusals folded as the board folds them), and
   outside messages marked. Scrolling to the top reads the page before (the Mac's cursor, echoed). New posts appear
   while it is open (a read every 5 s, as the iPhone).
3. The box posts (`POST /api/project/<id>/room`, `{text}`), 10,000 characters at most. The answer is read as the board
   reads it: posted, refused (the Mac's own sentence, the words go back in the box), or unsure ("We could not tell
   whether that was posted.", never called a failure).
4. Back closes the room to the list, and the list to wherever Back went before. Light and dark.
5. A Board button on the list and in a room opens the board's own Projects page over the tab (in a room, that room:
   `?tab=projects&project=<id>`, the iPhone's openBoardPage), with Close, Back or a tab press back to where it was
   opened from (the list, or the open room). This
   is how everything below that this piece does not draw stays reachable, making a project first of all: before this
   piece the Projects tab WAS the board page.
6. Unit tests on all the pure logic (parsing, merging pages, folding, the post answer, the read loop's steps), a debug
   build, and emulator screenshots if a session is reachable (the review-account route Raiden used).

## Design
- **Pure logic in `board/RoomsLogic.kt`, the loop in `board/RoomsPoller.kt`**, each a port of the iPhone's rules
  (ios/Kosmos/BoardRoom.swift: parseProjects, projectWord, sortProjects, roomRequest, parseRoom, mergeRoom,
  foldRefusals, roomPostRequest, roomPostResult). The screens are in a new `rooms/` package. Same split and test shape
  as `AgentsLogic`/`AgentsPoller` (JVM tests script every answer and skip the waits).
- **Mac requests** carry the gate session cookie, `Sec-Fetch-Site: same-origin` and `Accept: application/json`, as
  `Agents.macRequest`, and an ended session reads as `Agents.sessionEnded` says. `Agents.macRequest` is private on
  `agents-8046`, which is in review, so I do not change its visibility there. Rooms has its own small builder with the
  same three headers, and a test pins it to `Agents.statusRequest`'s headers so the two cannot drift. Folding them into
  one is a follow-up once #10042 lands.
- **No change to `BoardHttp.kt`.** Sub-Zero is adding `BoardReply.etag` there (m7975). The rooms POST needs a body,
  which `BoardRequest` already carries.
- **Shared files:** only `MainActivity.kt`, to show the native list on the Projects tab and the room over it. I send
  Sub-Zero the hunk before changing it.
- **Android's own ways:** system Back closes the room, then the list (no on-screen back arrow needed beyond the top
  bar's); the box sits above the keyboard (imePadding); the list is a LazyColumn reversed for the room so the newest
  post is at the bottom and older pages load at the top.

## Not in this piece, named
- Attach in rooms (Johnny Cage's attach-8046), and chat with one agent (Sub-Zero's chat-8046).
- Reactions, replies and mentions, delete, the archive view, search, Add to project, Reopen a held room, project info,
  the sort menu, creating a project (the native list has no +: Board opens the board's own Projects page, where it is).
- The parent/child tree and its connector lines, and the members' faces: the list is flat, newest first. A sub-project
  is listed as its own row. The iPhone's default order is also newest first, so the order matches; the nesting does not.
- A held room says so in the iPhone's words (heldNotice), but without the Reopen button (Board, then Reopen there).
- The archive moving under an open room (the iPhone's archiveMoved, kosmos#7365 slice 3c). The route's archivedCount
  is read (Johnny Cage's review of #10091): a room whose posts are all archived says "Older messages are archived."
  with a button that opens the room on the board page (whose boundary has View archive), never "Nothing here yet", and
  the same boundary heads the live part once its start is reached. What is not ported is the move itself: when the Mac
  archives rows while a room is open, those rows stay shown and the earlier-page count is off until the room is opened
  again. It belongs with the archive view, which is not in this piece either.
- Day lines: a post's time is the clock time only, so a run from another day does not say which day.
- The iPhone's one automatic retry of a failed earlier page: here the first failure shows Try again.
- Surviving an Activity recreation (rotation, a dark-mode or locale switch): the poller is held by `remember`, as the
  Agents tab's is, so the open room and unsent words go with the recreation (a post on its way is given back). Keeping
  them needs a ViewModel, a new dependency for this app; it belongs with the Agents tab's holder, not one tab alone.
- Compose or instrumented tests of the host wiring (Close, Back and tab presses over the board page, the hand-back
  reload): this app has none for the Agents tab either. The decisions are pure steps with unit tests; the wiring is
  checked by compile and on the device list below.
- Attachments, link previews, replies and reactions inside a post: a post with no words says to open the room on
  the board page rather than drawing an empty bubble.
- `Rooms.macRequest` repeats `Agents.macRequest`, which is private on agents-8046; a test pins the two to the same
  headers. Follow-up once agents-8046 lands: make the Agents one internal and drop the copy.
- The room's `ok == false` flag (the iPhone's page.unread, "this room could not be read"): a page the Mac marks so is
  shown as read; the next newest read replaces it.
- The project folder's state line (the iPhone's folderState / folderProblem, the board's pjFolderLine): a project whose
  folder is missing or unreadable is listed like any other; the board page says what is wrong with it.
- Deferred to a follow-up card (Johnny Cage's review of #10091, W4; Liu Kang's call to defer with a reason): the
  needs-you notice in the room (the iPhone's RoomView needs line), the working line (who is working on a reply), and
  the pending bubble with Sending and Not posted. Here the box clears on Post and the post shows on the next read (at
  once on a kept post, which wakes the room's read), the Post button says "Sending…" and the line under the room says
  what a post came to, and the list row's status word says Question. Each is its own piece of state the room route
  carries and the iPhone draws with its own rules; together they are more than an evening, and the pending list goes
  with #10064's per-room list of not-confirmed posts.
- The board-page text size inside native rooms: post text is plain sp, as the Agents list's is; making both follow
  the board's text size is one follow-up, not this piece.
- The archived date on an archived project's row (the iPhone's "Archived <date>"): the row says Archived only.
- The no-members line keys on the list's agents array, as the iPhone's does: a Mac that sent none would show "Put an
  agent on this project and the room opens." over a room that does take posts. Shared wording with the iPhone, kept as
  it is. And under the archive-move deferral above: when the Mac archives rows while the room is open, archivedCount
  updates but the rows shown stay, so the boundary can sit above rows that are now archived until the room is opened
  again.
- Fixtures with members: the copied iPhone fixtures carry `"agents": []`, so member names and the quiet bubble are
  tested with hand-built maps only.
- **Report and block (to check before Play release, not assumed):** the iPhone added them for App Store guideline 1.2
  (#8625). Google Play has its own policy on apps with user-generated content. Whether it applies to a room the person
  shares with their own agents and outside members is to be measured and written on #8046, not assumed here.

## Weakest part, named
Nothing here will have run on a real phone. The emulator check depends on a reachable review session, and the review
board runs 0.8.21 (#8046, 12-05), so a room route newer than that build can answer differently there than a current
Mac. The plan's device list below is what still needs a phone.

## Not device-verified (to fill in as built)
- The list and room against a current Mac through the real gate.
- Keyboard and box on a real device (imePadding with the tab bar under it may double the gap); Back from the room on
  gesture navigation.
- Dark mode on a real screen.
- Reaching the top of the room reads the earlier page (the reversed list's far end); the spinner there and Try again.
- A room whose session ends while open closes back to the list, whose next read then hands to the board page (both
  after the 15 s grace for 401s that the Agents list has).
- Signing in again on the board page after a hand-back, switching tab, then back to Projects: until the list's next
  read clears its ended flag, a Projects press does not drive the board to its Projects section (deliberate: never a
  press into the gate's sign-in page).
- Reaching the top reads exactly the pages the screen needs (one frame's wait, then the layout checked again).
- Only the room's route answering 401 past the grace (the list still reading fine): the room closes to the list and can
  be opened again into the same answer, until the list's own read ends the session. Self-healing; worth one look.
- Pressing Agents after a board page was opened from Projects: the Agents press runs no board script (the base
  branch's rule, unchanged here), so where the Agents list is not drawn the board page stays on that project. Raised
  with Sub-Zero; a neutral page on that press belongs with the Agents tab's own board handling.
- The seen POST has no body: UrlBoardNet sets POST without doOutput, which should send Content-Length: 0; no other
  caller had used that path before.
- An earlier page dropped because the cursor moved meanwhile: the top's auto-load runs again only on the next scroll.
- Same Mac, signed out and in as someone else: the unsent words stay (the iPhone resets on its chatEpoch; here only a
  change of computer resets them). Named, not ported in this piece.
- A change of computer while the Projects tab is on screen: RoomsHost's SideEffect resets the room and drafts before
  the first frame for the new Mac (a state write during apply; the read loops also call macIs first). A board page over
  the tab stays over it (since the agents-8046 merge): the WebView is the page that moved, so clearing it hid a
  notification tapped for another computer under that computer's list.
- A notification tapped on Projects opens as a board page over the tab (roomsPushOpensBoard), since the native list can
  cover the WebView there; Agents.pushOpened covers only the Agents tab. Deferred: Projects pressed while that page is
  still on its way (the coordinator's front door, then the computer) runs the section script on a page mid-load and
  owes no reload, so the arriving page can sit hidden under the list until the next reload. The same window exists for
  the list's own Board button (one hop); closing it needs a load-finished signal per page, a follow-up on #10064.
- Declined (merge review 3): after Close on a new computer the tapped page stays in view, with no Close bar, until
  that computer's list answers. That is the tab's rule (the list covers only once the Mac answers, so a sign-in page
  is never covered; Agents does the same), and the page is the new computer's own. The reload owed by a Close firing
  under the Agents list a press went to is by design (roomsReloadUnderList's covered includes the Agents list); it is
  hidden and draws no loader.
- Merge review 4 (pre-existing, fixed here): a tab press cleared the owed reload when its script was sent, so a press
  the board refused (a dialog over the page, the tabs inert) left a room page under the list; it is now cleared only
  when the door answers "opened" (roomsPressStillOwes). And a room the person opened on the board itself, after a
  hand-back's sign-in or before the Mac first answered, stayed loaded when the list first covered it; any native list
  (Projects or Agents) coming up over a room page now owes the reload (roomsShownOwesReload, review 5: from the
  WebView's current address, since the board shows a room through history.replaceState, which fires no page load;
  and under the Agents list too: a room opened on the board, then Agents pressed, which has no door script).
- Not fixed (review 6 nit): a press whose door does open can still trip the first-cover check when the list comes up
  before the page's address has changed (the door runs asynchronously); the cost is one hidden reload under the list,
  never over a page in view, and it cannot loop.
- Not fixed (review 5 nit): two tab presses inside one door round trip can make the first's late refusal owe a reload
  the second already made unneeded; the cost is one extra hidden reload under the list.
- A room opened just as the session lapses: its first-read 401 is in the 15 s grace, so it shows the spinner until
  the grace ends and the room closes (the Agents tab's same grace; no message in between).
- Back on the Projects list with no room open falls to the Activity's default, as it did when the tab was the board
  page (no WebView-history Back handler exists to lose).
- Closing a board page opened from Projects loads the board's Projects page under the list (so a room page left
  hidden there never marks posts seen); check that the reload is not seen as a flash.
- One not-confirmed post is remembered per room (the iPhone keeps a list): a second one replaces the first, whose words
  are then never cleared if it turns up later. Named, not ported in this piece.
- The keyboard below Android 15 (not edge-to-edge): the manifest's adjustResize resizes the window, so the box stays
  above the keyboard and the header on screen; on 15+ imePadding does it. Both paths need a look.
- An earlier-page cursor that no longer names a row (an archive move, deferred above) answers 400: Try again keeps
  failing until a newest read replaces the rows. Named with the archive-move deferral, not fixed here.
- adjustResize and consumeWindowInsets(innerPadding) apply to every tab, not only Projects: check the board page's own
  fields (sign-in, search) and the Agents screens with the keyboard up (no Agents screen uses imePadding today).
- Deliberate departures from the iPhone, so a later port does not undo them: a 2xx post answer with no delivery state
  is Unsure here, not refused (RoomsLogic.postResult: the Mac kept it, so calling it refused invites a second copy);
  a Kosmos line with no key falls back to an id from its time, kind and words, not its place on the page (which
  shifts and draws the line twice); a newest page with no drawable rows never clears the rows shown (refresh's
  non-empty guard). The iPhone gaps are #10063. An archived project's row opens the board page (the iPhone's row is
  not a button), as Android has no archive view; for the same reason the archive boundary's button says "Open on
  the board" (the iPhone's "View archive" opens its own view), and its words and button are stacked.
- Review of #10091 (Johnny Cage, fixed): Back from a room reads the list at once (the iPhone reloads on close). Not a
  guarantee the bubble goes at once (review 35): the room's seen call runs beside its loop, so a Back within a moment
  of opening can read the list before the Mac has recorded seen (the bubble stays one more poll), and a Back while
  that call is still fetching its cookie cancels it (the room is marked seen on the next visit). The iPhone's reload
  has the same window; an empty room on a project with nobody on it says to put an agent on it; a room whose posts are
  all archived is not "Nothing here yet"; the push-tap wiring has a source guard (RoomsPushTapGuardTest, as
  ChromeClientGuardTest); three poller tests now fail when their wake is wrong: a refused post that wakes a read, an
  unsure post whose wake is removed, a wake left from another room that is not dropped; open() no longer drops a stale
  wake, which runRoom already drops as it starts, so the test guards the one that remains.
- Only the person's Back re-reads the list (review 37): back() for the Back button, the system Back and a Projects
  press; close() for the app's own closes (session ended, project gone or archived), which follow a read of their own
  (the room's, or the list's). A Projects press on the list itself, with no room open, reads nothing.
  RoomsPushTapGuardTest pins which call site uses which. A room page with no rows but an earlier page to read loads it
  at once (nothingDrawn), so it never sits blank.
- TalkBack reading a post as one sentence (who, the words, the lines under it, the time).
- Words given back after a refused post returning to the box (a one-shot hand-off the screen takes).
- The Projects list with no Agents-tab visit first: the Mac comes from the board page's own settled address
  (Agents.target falls back to seenMac), so a cold start on Today then Projects is the path to check.
