import SwiftUI
import UIKit
import PhotosUI

// kosmos#7032 (slice 9 of #6838): a project's room, natively. The board's room on a phone (Mona Lisa's slice 9 spec):
// the conversation with a sender on every row, the board's words for Kosmos's lines, reactions, replies, the
// silence line, the grouped working line, and the board's composer (its placeholder, the gold Post, a reply strip).
struct RoomView: View {
    // kosmos#7654 part 2 review 2: the room anchors on a post id only where the keyboard hold runs (iOS 26 and later,
    // KeyboardHold.Probe.off), which is also where it was measured. iOS 17 to 25 keep main's room (position retries): the
    // anchor without the hold keeps the bottom row at the bottom edge as the keyboard rises, and a reader higher up would
    // lose their top row. The DM anchors from iOS 17 (#7265); that is not changed here.
    static let idAnchor: Bool = { if #available(iOS 26.0, *) { return ChatView.idAnchor } else { return false } }()
    @ObservedObject var store: RoomStore
    // kosmos#7062: the client that fetches a post's files and their pictures (the chat's), watched so a picture shows
    // when it arrives.
    @ObservedObject var client: BoardClient
    // The project as the room opened; `project` reads the list's current row (members change while it is open).
    let opened: Board.ProjectRow
    private var project: Board.ProjectRow { store.list?.projects.first { $0.id == opened.id } ?? opened }
    @Environment(\.openURL) private var openURL   // #8625: Report opens a mail to Kosmos
    let openPage: (URL) -> Void
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize   // kosmos#11267: the swipe viewer's "3 of 6" at the app's size
    @State private var draft = ""
    @State private var giphyWords: String?   // kosmos#11478: the /giphy preview open above the box, for these words
    @State private var giphyReply: (to: Board.RoomRow?, lead: String)?   // the Reply open when it was: the GIF goes as that reply
    @State private var giphySession = UUID()   // which /giphy the preview is: a later one replaces it, and the earlier one's Send is dropped
    // kosmos#7348: the box's text at the last post and when, so the box filling back with it is cleared again (as the chat).
    @State private var lastSent: (text: String, at: Date)?
    // kosmos#7346 review: the reason a Send could not post, and the box text it was about; any other text clears it.
    @State private var blocked: (text: String, note: String)?
    @State private var phoneWarned: String?   // kosmos#9923: the words the phone-file line was shown for; an edit or a send clears it
    @State private var replying: Board.RoomRow?
    // The @name the last Reply put at the front of the box, so the next Reply swaps it and Post refuses it alone.
    @State private var replyMention: String?
    @State private var loop: Task<Void, Never>?
    @State private var chatAgent: Board.Agent?
    // Whether the end of the room is on screen: a new row follows only then, so a reader who scrolled up is never
    // pulled down by the 5-second re-read (the spec, and the board's room).
    @State private var atBottom = true
    // kosmos#7645: the debug scroll-up (KOSMOS_SAMPLE_ROOM_SCROLLUP) has come to rest; a UI test taps the box only then.
    @State private var sampleScrollRested = false
    @State private var sampleShownOnce = false   // kosmos#7645: "room shown" on this view's first appearance, "room back" after (Debug trace)
    // kosmos#7654: the latest opening jump to the end (goEnd); a newer one, or none, stops an older one's retries.
    @State private var endJumps = 0
    // kosmos#7654 part 2 review: the room's own jumps (toEnd, toRow), as the DM's appMoves: part of the hold's moves key so a
    // Post, a new post or a reply jump inside the hold window is not put back by it. Kept apart from endJumps so these jumps
    // do not cancel goEnd's opening retries.
    @State private var appMoves = 0
    // kosmos#7654 round 3: the person is scrolling (iOS 18 and later); their first touch cancels goEnd's pending retries.
    @State private var roomScrolling = false
    // kosmos#9644 slice 2: the new list's scroll view, so its blank check can ask whether a finger is on it (roomScrolling
    // is set by the old list's PersonScroll only), as ChatView's scrollBox does.
    @State private var roomScrollBox = ScrollBox()
    private var roomUnderFinger: Bool { roomScrolling || roomScrollBox.underFinger }
    @State private var roomPosition: String?   // kosmos#7654 part 2: the id anchor, as the DM's
    // kosmos#7654 part 2 (traced 10-31 on iOS 26.5): as the keyboard starts to show, iOS shows the end marker for ~20 ms,
    // which set atBottom and stood the hold down. The hold reads its own "at the end": the marker still showing 0.1 s later.
    @State private var endShown = false
    // Review 2 (NIT 2): which showing of the end marker a 0.1 s check is for, so a flash away and back cannot confirm early.
    @State private var endShows = 0
    @State private var holdAtEnd = true
    @State private var keepNewestOnKeyboard = false   // kosmos#7654: as the DM's keepNewestInView
    @State private var rowTops = RowTops()   // kosmos#7654 part 2: the DM's keyboard hold reads the reader's row by this
    @State private var roomListEpoch = 0   // kosmos#7957: a new epoch is a new list (roomBlankLook)
    // kosmos#9644: the room on the chat's UIKit list (threadUIKit), read once as the room opens, as the chat's switch.
    @State private var roomUIKit = RoomView.uikitRoomChosen()
    @State private var roomNewest = 0          // bumped to go to the newest post (a post sent, the magnifier's return)
    @State private var roomGoTo: String?       // with roomGoToCount: a reply header's jump
    @State private var roomGoToCount = 0
    // kosmos#9644 slice 2 (review 1): Back from the archive, waiting for the rebuilt UIKit list to appear before it is told to go
    // to the boundary row (a list made after the bump would take the bump as already done).
    @State private var archiveBackPending = false
    @State private var roomLandings = 0        // bumped as each earlier page lands (ChatList's landing)
    @State private var roomOlderLoading = false
    @State private var roomLandingHold = false   // from an ask until the list reads its top after the landing
    @State private var roomRebuilds = 0   // kosmos#7957: since posts were last drawn
    // kosmos#9644 review 1: when this showing's list was last rebuilt, and when its posts first arrived (roomBlankLook and
    // its two arrival callers wait these out). Cleared where a showing starts.
    @State private var roomRebuiltAt: Date?
    @State private var roomArrivedAt: Date?
    // kosmos#9644 (third symptom, a room on a far computer: after the person's own post the list sat far back in time). The
    // cause is NOT established; a bounded stopgap. The person's scrolls are counted, and their last send remembers the
    // count, so the room keeps to the newest after a send only until they scroll (Board.ownSendPullsToEnd).
    @State private var personScrolls = 0
    @State private var ownSend: (at: Date, scrolls: Int)?
    // kosmos#9644 slice 1: this showing of the room, for the board's count of blanks per build (its room block), as a chat's.
    @State private var openCount = Board.ChatOpenCount()
    // kosmos#9644 review 1: the computer this showing is counted on, as ChatView's epoch. A count or report is sent only
    // while it is still the client's: a change not yet seen here means it belongs to another computer.
    @State private var countEpoch = 0
    // Review 4: a showing ended by the app going to the background, so the return to active starts a new one (its own
    // report and ring mark), and a bare inactive-to-active (Control Centre) does not.
    @State private var endedInBackground = false
    // Review 5: the room's own info page does not end a showing, as the chat's does not (ChatView, if !infoOpen).
    @State private var countedThroughInfo = false
    // kosmos#9644 slice 1: a room's blank, offered to the person as the chat's (#9634): the report, once per showing; and
    // its send, belonging to the report it was sent for (a retry is the same id).
    @State private var roomDiagReport: String?
    @State private var roomDiagDone = false
    // kosmos#9644 slice 2: whether the report offered was made by a rebuild (the old list's) or by the new list's look, which
    // reports and never rebuilds; sent with the report, as the chat's (Board.chatDiagBody's rebuilt).
    @State private var roomDiagRebuilt = true
    // kosmos#9644 slice 2: the new list's blank look (roomDiagCheckUIKit): bumped when its last post leaves the screen, when the
    // posts arrive, and twice after opening; a look under a finger asks again a second later (roomDiagRetrying).
    @State private var roomDiagTick = 0
    @State private var roomDiagRetrying = false
    @State private var roomEverDrew = false   // a post was drawn by the new list in this showing
    @State private var roomDiagSendKey: (report: String, id: String)?
    @State private var roomDiagSendState: Board.ChatDiagSend = .ready
    @State private var roomDrawn: Set<String> = []   // kosmos#7957: the posts on screen, of this list only
    // On screen (not covered by a member's chat or another tab): the re-read loop runs only then, so a hidden room is
    // never marked seen.
    @State private var visible = false
    // kosmos#7072: Reopen the room is on its way, and the board's sentence when it was refused.
    @State private var reopening = false
    // kosmos#11129: the pinned strip (the board's pjPinsOpen, pjPinUndo, pjPinsBusy): the kinds open to the whole post, the
    // pin just taken off with its Undo (a token per Unpin, so an older timer never takes a newer Undo away), and the kinds
    // with an Unpin on its way. They belong to one room only because each room is its own RoomView (ProjectsView's
    // .id(p.id)), which is what the board's pjPinsReset does on a room change.
    @State private var pinsOpen: Set<String> = []
    struct PinUndo { let pin: Board.RoomPin; let token: Int; let epoch: Int }   // epoch: the account and computer it was made on
    @State private var pinUndo: PinUndo?
    @State private var pinUndoToken = 0
    @State private var pinUndoBusy: Int?   // the token of the Undo whose re-pin is on its way, so a newer Undo stays usable
    @State private var roomHeight: CGFloat = 0   // the room's own height, for the strip's cap
    // kosmos#11791: the room's own width, and whether it shows beside the list, handed to its ChatList as the chat does
    // (#11781): the list did not take the environment's \.paneWidth after a fold (ios-duo run 51638384737: folded, the
    // tall post kept the narrow pane's width, 1340 pt tall unfolded and folded).
    @State private var roomWidth: CGFloat = UIScreen.main.bounds.width
    @TwoPanes private var twoPanes
    private var bubbleWidth: CGFloat { twoPanes ? roomWidth : UIScreen.main.bounds.width }   // as ChatView's
    @State private var pinLinesHeight: CGFloat = 0   // the strip's lines, measured, so it is as tall as they are
    @State private var pinsBusy: Set<String> = []
    @State private var reopenNote: String?
    // About four footnote lines at the person's own text size (the board's 4.4em while typing; review 2).
    @ScaledMetric(relativeTo: .footnote) private var heldTypingMax: CGFloat = 72
    // VoiceOver's place after a reopen takes the notice and its button away: the message box, as the board's focus,
    // without raising the keyboard (review 2).
    @AccessibilityFocusState private var composerFocused: Bool
    // kosmos#7101: the post a reply's header asked to go to, the one flashing, and VoiceOver's place after the jump.
    @State private var jumpTo: String?
    @State private var flashed: String?
    @State private var flashToken = 0
    @AccessibilityFocusState private var focusedPost: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    // kosmos#7062: each file card's state, and the file shown (removed from the phone when it closes), as in
    // the chat.
    @State private var fileStates: [String: FileCardState] = [:]
    @State private var previewURL: URL?
    @State private var openedFile: URL?
    @StateObject private var swipe = MessageFilesViewer()   // kosmos#11267: a post's files, swiped through
    // The first scroll to the newest row has happened: only then may the top of the room ask for an older page (a
    // first layout from the top would otherwise load one at once and move the reader off the newest posts).
    @State private var settledAtBottom = false
    // The older-page spinner is on screen: when it stays on screen (a short room, or a page that folds to almost
    // nothing), the next page is asked for without waiting for another appearance.
    @State private var olderShowing = false
    @State private var pendingCount = 0
    @FocusState private var typing: Bool
    // kosmos#7268: the emoji panel (in the keyboard's place while open), the glyph waiting to go in at the cursor, and
    // dictation into the box.
    @State private var emojiOpen = false
    // kosmos#8045: the + tray, as the chat's.
    @State private var trayOpen = false
    @State private var trayFromKeyboard = false
    @State private var trayHeight: CGFloat = 0
    @State private var trayModel = PhotoTrayModel()
    @State private var emojiInsert: ComposerExtras.Pick?
    @StateObject private var dictation = Dictation()
    // kosmos#7096: the room's search, as the chat's (#7089, Mona Lisa's design): the magnifier opens the row, it stays
    // while it holds words, and its x or Cancel empties it and puts it away.
    @State private var query = ""
    @State private var searchOpen = false
    @FocusState private var searchFocused: Bool
    // Whether the reader was at the newest post when the row opened (it pushes the room down).
    @State private var openedAtNewest = false
    // Whether this open filtered the room: only then is the reader's place gone, and putting the row away goes to the
    // newest post.
    @State private var filteredInMode = false
    // Counts clears, so a clear's delayed steps act only if no later clear came after it.
    @State private var clears = 0
    // A post went while words filtered: the line under the room says it shows only if it matches (the chat's line).
    @State private var sentWhileSearching = false
    // A reply's header was pressed while the search hides the post it answers: the room says so instead of moving
    // (the board's PJ_HIDDEN_BY_SEARCH), until the search changes or goes.
    @State private var hiddenBySearch = false
    // The empty-result sentence has been spoken for this entry into an empty result (the board's PJ_SEARCH_WAS_EMPTY):
    // not again while it stays empty, whatever is typed or whichever sentence a read shows. Forgotten when results
    // come back or the search goes.
    @State private var spokeEmpty = false
    @State private var infoOpen = false   // kosmos#7838: the project's own page
    @Environment(\.dismiss) private var dismissRoom   // kosmos#8956: an archived project closes back to Projects
    private var searching: Bool { Board.chatSearching(query) }
    // The row open or words in it: no older pages (the chat's rule, #7089, from the board's earlierNearTop).
    private var searchMode: Bool { searchOpen || searching }

    // kosmos#7365 slice 3c: the archive view, when open (the board's PJ_ARCH); its rows replace the live ones on screen.
    private var archiveView: RoomStore.ArchiveView? { store.archive[project.id] }
    // The archive once its first page is in; while it opens, the live room stays painted (review 1, as the board).
    private var archiveShown: RoomStore.ArchiveView? { archiveView.flatMap { $0.opening ? nil : $0 } }
    private var rows: [Board.RoomRow] { archiveShown?.rows ?? (store.rows[project.id] ?? []) }
    @AccessibilityFocusState private var archiveBackFocused: Bool
    // Review 1: the archive was showing (its rows in), so Back can put the reader back at the boundary row.
    @State private var archiveWasShown = false
    // Review 2 and 3: which part the new-row scroll last saw; a change of part is the archive's handler's to place, read
    // here rather than from a flag the other handler sets (their order in one update is not documented).
    @State private var rowsPart = false
    // The rows the search keeps, before refusals fold (as the board filters before its fold).
    private var shownRows: [Board.RoomRow] {
        guard searching else { return rows }
        let names = store.names   // a dictionary built on each access: built once for the filter, not once per row
        return Board.roomFilter(rows, name: { names[$0] }, query: query)
    }
    private var items: [Board.RoomItem] { Board.roomItems(shownRows, now: Date(), calendar: .current) }

    var body: some View {
        VStack(spacing: 0) {
            needsLine
            if searchMode { searchBar }
            // kosmos#7137: the board's #pj-fed-own-phone, one line above the room: why a shared room does not read here,
            // and where the code to compare is. Callout, the third label colour, plain words, as the board's .ownseal-phone.
            if let seal = store.ownSealLine(project.id) {
                Text(seal).font(.callout).foregroundColor(Palette.tertiary)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16).padding(.vertical, 8)
            }
            if let arch = archiveShown { archiveHead(arch) }
            pinStrip   // kosmos#11129: in the archive and a search too, as the board's (every read carries the pins)
            if let report = roomDiagReport { roomDiagLine(report) }   // kosmos#9644
            roomList   // kosmos#9644
                .messagesVisibleArea()   // kosmos#7419 review 4: the lit message's hole stays in the posts' own area
                .background(GeometryReader { g in Color.clear.onAppear { let before = roomSqueezed; threadHeight = g.size.height; roomSqueezeChanged(from: before) }
                    .onChange(of: g.size.height) { now in
                        let before = roomSqueezed; threadHeight = now
                        roomSqueezeChanged(from: before)   // kosmos#9955
                    } })
            // The board has one line here and the newest write wins: a jump to a hidden post is the newest when it
            // happens (a post clears it), so it shows over the last post's line, as the board's would.
            if hiddenBySearch {
                Text(Board.roomHiddenBySearch).font(.footnote).foregroundColor(Palette.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.top, 4)
            } else if let note = store.archiveNote[project.id] {
                // The board's toast when the archive would not open: said once, shown for a few seconds (review 1).
                Text(note).font(.footnote).foregroundColor(Palette.secondary).padding(.horizontal, 16).padding(.top, 4)
                    .id(store.archiveNoteId[project.id] ?? 0)   // review 3: each note its own appearance and timer
                    .onAppear {
                        Self.say(note)
                        let id = store.archiveNoteId[project.id]
                        DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                            if store.archiveNoteId[project.id] == id { store.archiveNote[project.id] = nil }
                        }
                    }
            } else if let note = store.notes[project.id] {
                Text(note).font(.footnote).foregroundColor(Palette.secondary).padding(.horizontal, 16).padding(.top, 4)
            } else if sentWhileSearching {
                // Below the post's own line: a post that did not go says so instead.
                Text(Board.chatSentWhileSearching).font(.footnote).foregroundColor(Palette.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.top, 4)
                    // Spoken, as the chat's line is: the search field keeps VoiceOver's focus.
                    .onAppear { Self.say(Board.chatSentWhileSearching) }
            }
            // The archive is for reading: no composer, held notice or working line while it shows (the board hides its
            // composer in the archive view).
            if archiveShown == nil {
                workingLine
                heldNotice
                composer
            } else {
                // The board's line in the composer's place (pj-arch-note).
                HStack(spacing: 4) {
                    Text(Board.Archive.readingFirst).foregroundColor(Palette.secondary)
                    Button(Board.Archive.back) { backToRoom() }.frame(minHeight: 44)
                    Text(Board.Archive.readingLast).foregroundColor(Palette.secondary)
                }
                .font(.footnote).frame(maxWidth: .infinity).padding(.horizontal, 16).padding(.vertical, 6)
                .accessibilityElement(children: .contain)
            }
        }
        // kosmos#8081: lets the room take exactly the space offered, so its edge touches the keyboard's and the rule below
        // enlarges what it is offered while the tray is open. Without it (sample room, iPhone 17e, iOS 26.5, measured 12-05) the keyboard coming back over the
        // tray offered 408 pt, the box, tray and lines needed 446.7, and the room overflowed, was centred, never reached the
        // keyboard's edge and was not stretched: the box rose 38.7 pt for a moment. Centred (the default), so with the tray closed
        // a room that genuinely cannot fit (landscape, a panel open) gives way as before.
        .frame(minHeight: 0, maxHeight: .infinity)
        // kosmos#8045: the tray holds the keyboard's room while it is open (AttachMenu.swift, PhotoTrayFollowsKeyboard).
        .ignoresSafeArea(.keyboard, edges: trayOpen ? .bottom : [])
        .background(Palette.chatGround.ignoresSafeArea())
        .background(GeometryReader { g in Color.clear.onAppear { roomHeight = g.size.height; roomWidth = g.size.width }
            .onChange(of: g.size.height) { now in roomHeight = now }   // kosmos#11129: the pinned strip's cap
            .onChange(of: g.size.width) { now in roomWidth = now } })   // kosmos#11791: the width handed to the list
        // kosmos#11129: a pin that went (another screen unpinned it, or the last one) closes, so it does not come back open
        // (the board's pjPinsSet). On the room itself, which is always drawn, unlike the strip.
        .onChange(of: (store.pins[project.id] ?? []).map(\.kind)) { kinds in pinsOpen.formIntersection(kinds) }
        .navigationBarTitleDisplayMode(.inline)
        .kosmosSolidTopBar(fade: false, ground: Palette.chatGround)   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar; its fade is on the conversation
        .messageActionsHost()   // kosmos#7419: the one long-press sheet of this room, around its posts
        .messageLinksHost()   // kosmos#10605: the one Links sheet of this room (each post's Links action)
        .measuresPaneWidth()   // kosmos#9002: its bubbles are sized to the pane, not the screen
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 0) {
                    Text(project.name).font(.headline).foregroundColor(Palette.primary).lineLimit(1)
                    Text(project.members.count == 1 ? "1 agent" : "\(project.members.count) agents").font(.footnote).foregroundColor(Palette.secondary)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("room-title")   // kosmos#7489: the UI tests find the open room by this, never the back button
            }
            // kosmos#10800 (Josh 12-11, option 2 for the agent chat; the room's bar given the same, as Splinter asked):
            // search and the project's page are one "..." menu in words. kosmos#7838: Project info is the project's own
            // page (ProjectInfoView), whose Files segment is the room's Files (kosmos#7679).
            ToolbarItem(placement: .navigationBarTrailing) {
                Menu {
                    Button {
                        // With the row already open it only puts the cursor back in the field.
                        let opening = !searchOpen
                        if opening { openedAtNewest = atBottom }
                        searchOpen = true
                        DispatchQueue.main.async {
                            searchFocused = true
                            if opening && openedAtNewest { NotificationCenter.default.post(name: .roomScrollToEnd, object: project.id) }
                        }
                    } label: { Label("Search this room", systemImage: "magnifyingglass") }
                    Button { infoOpen = true } label: { Label("Project info", systemImage: "info.circle") }
                } label: {
                    Image(systemName: ChatView.moreSymbol).font(.system(size: 20)).foregroundColor(Palette.primary)
                        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .menuOrder(.fixed)
                .accessibilityLabel("More for \(project.name)")
                .accessibilityIdentifier("room-more")
            }
        }
        .background(
            NavigationLink(isActive: Binding(get: { chatAgent != nil }, set: { if !$0 { chatAgent = nil } })) {
                if let a = chatAgent {
                    ChatView(client: store.clientForChat, agent: a, openOnBoard: {
                        if let url = store.clientForChat.chatURL(for: a) { openPage(url) }
                    })
                }
            } label: { EmptyView() }.hidden()
        )
        .background(
            NavigationLink(isActive: $infoOpen) {
                ProjectInfoView(client: client, project: project, openOnBoard: { openBoardPage() },
                                chat: { a in
                                    AnyView(ChatView(client: store.clientForChat, agent: a, openOnBoard: {
                                        if let url = store.clientForChat.chatURL(for: a) { openPage(url) }
                                    }))
                                }, reload: { _ = await store.loadList() },
                                live: { [store, id = project.id] in store.list?.projects.first { $0.id == id } },
                                onArchived: { dismissRoom() })
            } label: { EmptyView() }.hidden()
        )
        .onAppear {
            visible = true
            store.enterOwnCompare(project.id)   // kosmos#7137: this visit's own-compare read draws the line, never the last one's
            if countedThroughInfo {
                countedThroughInfo = false   // review 5: back from the room's own page, the same showing goes on
                ChatView.trace(Self.ringMark)   // review 7: a member's chat opened from that page clears the shared ring
            } else {
                countEpoch = client.chatEpoch; endedInBackground = false
                openCount.shown(rowsDrawn: !roomDrawn.isEmpty)   // kosmos#9644: a showing starts
                // kosmos#9644: one report per showing, so a room that blanks again after a member's chat may report again; a
                // report still Sending is never replaced (roomBlankLook).
                roomDiagDone = false; roomEverDrew = false; roomRebuiltAt = nil; roomArrivedAt = rows.isEmpty ? nil : Date(); ownSend = nil   // review 2: rows kept from an earlier visit open now
                // Review 6: an earlier showing's banner is not this one's (the chat's goes with the chat); one still Sending
                // stays, so its answer lands where the person can see it.
                if roomDiagSendState != .sending { roomDiagReport = nil; roomDiagSendKey = nil; roomDiagSendState = .ready }
                // kosmos#9644 review 1: where this showing starts in the shared ring, so its report carries only the room's events.
                ChatView.trace(Self.ringMark)
            }
            #if DEBUG
            // kosmos#9644: KOSMOS_SAMPLE_ROOM_DIAG=1 shows the banner with a sample report (RoomDiagSendUITests).
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_DIAG"] == "1" { roomDiagReport = "Kosmos iPhone chat diagnostic (kosmos#9644, a project room)\nwhat: sample" }
            #endif
            // kosmos#7072: coming back to a room that is held says so, as the board does when it shows a held room.
            if store.held[project.id] != nil { Self.say(Board.heldAnnouncement) }
            // The box as the person left it (RoomStore.drafts), then anything handed back while they were away, and a
            // kept not-confirmed post's words cleared (onChange never sees the value present at appearance).
            if draft.isEmpty, let d = store.drafts[project.id] { draft = d.text; replying = d.replyTo; replyMention = d.mention }
            start(); takeReturned(); applyKept()
            #if DEBUG
            // kosmos#7096, KOSMOS_SAMPLE_ROOM_SEARCH=<words>: the row opened with those words typed, for its screenshots
            // (its own name, so the chat's KOSMOS_SAMPLE_SEARCH shots never open it).
            if let words = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_SEARCH"], !Self.sampleSearched {
                Self.sampleSearched = true
                searchOpen = true
                query = words
            }
            #endif
        }
        .onDisappear {
            // kosmos#9644: sent before the reading posture below is put away (it says what excuses a blank). A member's chat
            // pushed over the room ends this showing (review 3: its return is a showing of its own); the room's own info page
            // does not, as the chat's does not (review 5).
            if infoOpen { countedThroughInfo = true } else { sendOpenCount() }   // kosmos#9644
            visible = false; roomScrolling = false; loop?.cancel(); loop = nil   // kosmos#7654: no idle phase may come once off screen
            // kosmos#7864 slice 2: no release of link preview pictures here. The room stays alive behind another tab, so a
            // release would also drop pictures a chat on that tab is showing; the cap (12) and the memory-warning drop bound them.
            // A reading posture, not the room's state: coming back (from another tab, or a member's chat opened from here)
            // shows the whole room, as the chat's search goes when it leaves the screen. A search that filtered settles the
            // scroll again, as putting it away does.
            if filteredInMode { settledAtBottom = false }
            // kosmos#9644 slice 2 (review 2): the new list is not rebuilt when the search goes, so it is told to go to the newest
            // here (filteredInMode is cleared below, before the searchMode handler could read it).
            if filteredInMode && uikitShowing && !Self.sampleNoSearchBack { roomNewest &+= 1 }
            archiveBackPending = false   // review 4: a flag no list took never jumps a later list unasked
            clears += 1   // a clear's delayed steps belong to this visit
            // kosmos#7365 slice 3c: the archive is a reading posture too: coming back shows the live room.
            if archiveView != nil { store.closeArchive(project.id); archiveWasShown = false }
            filteredInMode = false
            query = ""
            searchOpen = false
            searchFocused = false
            openedAtNewest = false
            sentWhileSearching = false
            hiddenBySearch = false
            spokeEmpty = false
        }
        .onChange(of: searching) { now in
            if now { filteredInMode = true }
            // Review 1: a search is of the live room; the board closes the archive when one starts.
            if now && archiveView != nil { store.closeArchive(project.id); archiveWasShown = false }
        }
        .onChange(of: query) { _ in sentWhileSearching = false; hiddenBySearch = false }
        .onChange(of: searching && shownRows.isEmpty) { empty in if !empty { spokeEmpty = false } }
        // A post that did not go says so on its own line; the search's line is not about it.
        .onChange(of: store.notes[project.id] != nil) { now in
            if now { sentWhileSearching = false; hiddenBySearch = false }
        }
        // Leaving an empty field puts it away; one with words stays.
        .onChange(of: searchFocused) { now in if !now && !searching && searchOpen { putSearchAway() } }
        // kosmos#7072: a hold that appears while the room is on screen is said aloud, as the board's paint does.
        .onChange(of: store.held[project.id] != nil) { now in
            if now && visible { Self.say(Board.heldAnnouncement) }
        }
        // kosmos#7864 slice 2: on a memory warning the link preview pictures go; drawn cards fetch theirs again.
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) { _ in
            client.dropPreviewImages()
        }
        // kosmos#7062: a post's file, shown; closed, it is removed from the phone (the chat's rule).
        .filePreview($previewURL)   // kosmos#8953: Quick Look, or WebFileView for a web page
        .onChange(of: previewURL) { now in
            if let was = openedFile, was != now { client.closed(was); openedFile = now }
        }
        // Signed out, another account or another Mac: the files this room showed belong to the one before (the chat's
        // reset, review 1).
        .onChange(of: client.chatEpoch) { _ in
            giphyWords = nil; giphyReply = nil; giphySession = UUID()   // kosmos#11478: a /giphy preview belongs to the computer it was opened on
            // kosmos#9644: what one computer's room showed is never counted on another's board.
            countEpoch = client.chatEpoch; countedThroughInfo = false
            if visible { ChatView.trace(Self.ringMark) }   // review 5: a report made after this carries only this computer's events
            // Review 2: seeded from the posts drawn now, as on appearing: rows the store has not swapped yet fire no new
            // onAppear, so a fixed "not drawn" would stay and count the new computer's showing as left blank.
            openCount.reset(); if visible { openCount.shown(rowsDrawn: !roomDrawn.isEmpty) }
            roomDiagReport = nil; roomDiagDone = false; roomEverDrew = false; roomDiagSendKey = nil; roomDiagSendState = .ready   // kosmos#9644
            roomRebuiltAt = nil; roomArrivedAt = nil; ownSend = nil   // kosmos#9644 review 1: as roomDiagDone, a showing starts
            dictation.reset(); emojiOpen = false; trayOpen = false   // kosmos#7268: another account's room starts clean
            clears += 1   // a clear's delayed steps belong to the account before
            if filteredInMode { settledAtBottom = false }   // the next room settles as on opening, as onDisappear does
            if filteredInMode && uikitShowing && !Self.sampleNoSearchBack { roomNewest &+= 1 }   // slice 2 (review 2), as onDisappear
            archiveBackPending = false   // review 4, as onDisappear
            filteredInMode = false
            query = ""
            searchOpen = false
            searchFocused = false
            openedAtNewest = false
            sentWhileSearching = false
            hiddenBySearch = false
            spokeEmpty = false
            fileStates = [:]
            previewURL = nil
            openedFile = nil
            swipe.close()   // kosmos#11267
        }
        .onChange(of: scenePhase) { phase in
            if phase == .background { loop?.cancel(); loop = nil } else if phase == .active && visible && loop == nil { start() }
            // kosmos#9644: a showing ends when the app goes to the background, and a new one starts on coming back.
            // Not visible: onDisappear already finished this room's count, so there is nothing to reset (the chat resets here).
            // Review 6: with the room's info page open the showing is still the room's, so going to the background ends it too.
            if phase == .background, visible || countedThroughInfo { sendOpenCount(); endedInBackground = true; countedThroughInfo = false } else if phase == .active, visible {
                openCount.shown(rowsDrawn: !roomDrawn.isEmpty)
                if endedInBackground {
                    endedInBackground = false; roomDiagDone = false; roomEverDrew = false; ChatView.trace(Self.ringMark)
                    if roomDiagSendState != .sending { roomDiagReport = nil; roomDiagSendKey = nil; roomDiagSendState = .ready }   // review 7, as onAppear
                    roomRebuiltAt = nil; roomArrivedAt = rows.isEmpty ? nil : Date(); ownSend = nil   // kosmos#9644 review 1: as roomDiagDone, a showing starts (review 2: with rows held, it opens now)
                }
            }
        }
        // Handed-back words go in when they arrive, if the box is empty then (the board's restoreUnsent); otherwise they
        // wait for the room's next opening, never for the box to empty (that is the moment Post is pressed).
        // kosmos#8246: words handed back because the computer refused the post get the error buzz; a post not confirmed
        // (it may have gone) stays silent, as a not-sure answer does in a chat.
        .onChange(of: store.returned[project.id]) { r in if visible, r?.refused == true { Haptics.failed() }; takeReturned() }
        // A not-confirmed post the room now shows kept: a box still holding exactly its words is cleared.
        .onChange(of: store.kept[project.id]) { _ in applyKept() }
        .onChange(of: draft) { _ in keepDraft() }
        .onChange(of: replying?.id) { _ in keepDraft() }
    }

    // kosmos#9644 slice 1: one showing of the room, to the board's room block (as ChatView.sendOpenCount, on its road: one
    // try, with a little background time, only to the computer it was counted on). A search, the archive and sends filling
    // the screen draw no posts either, so a showing that closes on one of them is not counted as left blank.
    private func sendOpenCount() {
        let info = Bundle.main.infoDictionary
        let app = "\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
        // Review 7: !visible is a room under its own info page (sent from the background), which no one can see go blank.
        let excused = !visible || searchMode || archiveShown != nil || (endShown && !(store.pending[project.id] ?? []).isEmpty)   // a squeeze is judged by openCount (kosmos#9955)
        guard countEpoch == client.chatEpoch else { openCount.reset(); return }   // review 1: another computer's now
        guard let body = openCount.finish(hasRows: !rows.isEmpty, excused: excused, app: app) else { return }
        // kosmos#9644 slice 2: named by the room's chosen list, as the chat's (uikitList), so the board counts the two apart.
        let client = self.client, sentAt = countEpoch, uikit = roomUIKit
        Task { @MainActor in
            guard sentAt == client.chatEpoch else { return }
            var task = UIBackgroundTaskIdentifier.invalid
            task = UIApplication.shared.beginBackgroundTask(withName: "room-open") {
                if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
            }
            _ = await client.throughMac { Board.roomOpenRequest(mac: $0, body: body, uikit: uikit) }
            if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
        }
    }

    // kosmos#9644 slice 1: the room's report, in the chat's shape (its heading is the one the board requires): what happened,
    // versions, the list, the room's numbers, then the shared ring of recent events (numbers and event names only).
    static let ringMark = "room: showing starts"
    private func roomDiagText(what: String = "no post drawn, list rebuilt") -> String {
        let info = Bundle.main.infoDictionary
        // Review 1: the ring is shared with chats, so only the lines since this showing's mark. If the mark has scrolled out
        // of the 80 lines, all of them, mostly the room's (chats alive in other tabs add only app active and background).
        let ring = ChatView.diagRing
        let since = ring.lastIndex(where: { $0.hasSuffix(Self.ringMark) }).map { Array(ring[$0...]) } ?? ring
        let posts = items.filter { if case .row = $0.kind { return true } else { return false } }.count   // review 1: not day lines
        return (["Kosmos iPhone chat diagnostic (kosmos#9644, a project room)",
                 "what: \(what)",
                 "app \(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?")), iOS \(UIDevice.current.systemVersion)",
                 "list room \(uikitShowing ? "uikit" : "lazy")",   // kosmos#9644 slice 2: the board's list field stays room
                 "posts \(posts), drawn \(roomDrawn.count), rebuilds \(roomRebuilds), searching \(searchMode), archive \(archiveShown != nil)",
                 "recent events:"] + since).joined(separator: "\n")
    }

    // kosmos#9644 slice 1: the room's banner, as the chat's (ChatView.diagLine, #9634): one tap sends the report to the
    // person's own computer; Sending, then a check mark and Sent only on the computer's answer (Board.chatDiagResult).
    private func roomDiagLine(_ report: String) -> some View {
        let close = Button { roomDiagReport = nil } label: {
            Image(systemName: "xmark").font(.footnote).frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).foregroundColor(Palette.secondary).accessibilityLabel("Dismiss").accessibilityIdentifier("room-diag-dismiss")
        let state = roomDiagSendKey?.report == report ? roomDiagSendState : .ready
        let failed = state == .failed || state == .refused
        let words = Text(failed ? Board.roomDiagWords + " " + Board.chatDiagFailedWord : Board.roomDiagWords).font(.footnote).foregroundColor(Palette.primary)
        let action = roomDiagAction(report, state: state)
        return Group {
            if needsTypeSize.isAccessibilitySize || failed {
                VStack(alignment: .leading, spacing: 6) { HStack { words; Spacer(minLength: 0); close }; action }
            } else {
                HStack(spacing: 10) { words.frame(maxWidth: .infinity, alignment: .leading); action; close }
            }
        }
        .padding(.leading, 12).padding(.vertical, 2)
        .background(Palette.banner)
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .padding(.horizontal, 16).padding(.top, 8)
    }

    @ViewBuilder private func roomDiagAction(_ report: String, state: Board.ChatDiagSend) -> some View {
        switch state {
        case .ready:
            Button { sendRoomDiag(report) } label: { Text(Board.chatDiagSendWord).font(.footnote.weight(.semibold)) }
                .accessibilityIdentifier("room-diag-send")
        case .sending:
            HStack(spacing: 6) { SweepDots(scales: false); Text(Board.chatDiagSendingWord).font(.footnote).foregroundColor(Palette.secondary) }
                .accessibilityElement(children: .combine).accessibilityIdentifier("room-diag-sending")
        case .sent:
            Label(Board.chatDiagSentWord, systemImage: "checkmark").font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                .accessibilityIdentifier("room-diag-sent")
        case .failed:
            HStack(spacing: 10) {
                Button { sendRoomDiag(report) } label: { Text(Board.chatDiagRetryWord).font(.footnote.weight(.semibold)) }
                    .accessibilityIdentifier("room-diag-retry")
                ShareLink(item: report, subject: Text("Kosmos room diagnostic")) { Text(Board.chatDiagShareWord).font(.footnote.weight(.semibold)) }
                    .accessibilityIdentifier("room-diag-share")
            }
        case .refused:
            ShareLink(item: report, subject: Text("Kosmos room diagnostic")) { Text(Board.chatDiagShareWord).font(.footnote.weight(.semibold)) }
                .accessibilityIdentifier("room-diag-share")
        }
    }

    // kosmos#9644 slice 1: as ChatView.sendDiag: one try per tap, only to the computer this room was read from, a little
    // background time; the state moves to sent only on the computer's answer, and an answer for an older report changes nothing.
    private func sendRoomDiag(_ report: String) {
        if roomDiagSendKey?.report != report { roomDiagSendKey = (report, UUID().uuidString); roomDiagSendState = .ready }
        guard let key = roomDiagSendKey, roomDiagSendState != .sending, roomDiagSendState != .sent, roomDiagSendState != .refused else { return }
        roomDiagSendState = .sending
        let info = Bundle.main.infoDictionary
        let app = "\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
        let body = Board.chatDiagBody(id: key.id, report: report, rebuilt: roomDiagRebuilt, list: "room", app: app,
                                      ios: UIDevice.current.systemVersion, model: Board.deviceModel())
        let client = self.client, sentAt = countEpoch   // review 1: the computer the report was made on
        ChatView.trace("room diag: sending the report")
        Task { @MainActor in
            guard sentAt == client.chatEpoch else {
                ChatView.trace("room diag: report not sent, the room changed")
                if roomDiagSendKey?.id == key.id { roomDiagSendState = .failed }
                return
            }
            var task = UIBackgroundTaskIdentifier.invalid
            task = UIApplication.shared.beginBackgroundTask(withName: "room-diag") {
                if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
            }
            var answer: (Data, HTTPURLResponse)?
            var sampled = false
            #if DEBUG
            // As the chat's: the sample board has no computer, so KOSMOS_SAMPLE_DIAG_ANSWER=kept or refused answers as a board would.
            if let sample = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DIAG_ANSWER"], sample == "kept" || sample == "refused" {
                try? await Task.sleep(nanoseconds: 2_500_000_000)
                let kept = sample == "kept"
                let url = URL(string: "https://sample.invalid/api/phone/chat-diag")!
                answer = HTTPURLResponse(url: url, statusCode: kept ? 200 : 500, httpVersion: nil, headerFields: nil)
                    .map { (Data((kept ? #"{"ok":true}"# : #"{"error":"we could not keep that report"}"#).utf8), $0) }
                sampled = true
            }
            #endif
            if !sampled { answer = await client.throughMac { Board.chatDiagRequest(mac: $0, body: body) } }
            if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
            guard roomDiagSendKey?.id == key.id else { return }
            let result = Board.chatDiagResult(status: answer?.1.statusCode, data: answer?.0)
            roomDiagSendState = result
            ChatView.trace(result == .sent ? "room diag: report sent" : "room diag: report not sent")
            if visible, roomDiagReport == report {
                UIAccessibility.post(notification: .announcement, argument: result == .sent ? Board.chatDiagSentWord : Board.chatDiagFailedWord)
            }
        }
    }

    // Re-read every 5 seconds while on screen, as the board's room does; seen on open and while new rows arrive.
    private func start() {
        loop?.cancel()
        loop = Task {
            var seenOnce = false
            var lastSeen: String?
            while !Task.isCancelled {
                let read = await store.loadRoom(project.id)
                // Seen only after a read that landed, while the room is still open: a failed read (rows kept from an
                // earlier visit included), or one that finished after the person left, is not the person seeing it.
                if Task.isCancelled { break }
                // By the newest row, not the count: a re-read that replaced 50 rows with 50 newer ones is still new.
                // Review 1: not while the archive shows, where a new live post is not on screen (the board marks seen
                // when the archive closes; the next read after Back does here).
                if read, store.archive[project.id] == nil, let shown = store.rows[project.id], !seenOnce || shown.last?.id != lastSeen {
                    seenOnce = true; lastSeen = shown.last?.id
                    await store.markSeen(project.id)
                }
                try? await Task.sleep(nanoseconds: 5_000_000_000)
            }
        }
    }

    // kosmos#7365 slice 3c: the boundary row at the start of the live part (the board's pjRoomTopEdge).
    private var archiveBoundary: some View {
        HStack(spacing: 6) {
            Text(Board.Archive.boundary).foregroundColor(Palette.secondary)
            if archiveView?.opening == true {
                Text(Board.Archive.opening).foregroundColor(Palette.secondary).frame(minHeight: 44)
            } else {
                Button(Board.Archive.view) {
                    // kosmos#9644 review 10: from the new list the archive is a freshly built old list, whose top can ask for an
                    // archive page as it appears; unsettled before the swap, so that never depends on which handler runs first.
                    let fromUIKit = uikitShowing
                    if fromUIKit { settledAtBottom = false }
                    Task {
                        await store.openArchive(project.id)
                        if fromUIKit && archiveShown == nil && atBottom && !rows.isEmpty { settledAtBottom = true }   // it did not open
                        if let a = store.archive[project.id], !a.opening { Self.say(Board.Archive.showing(a.count)) }
                    }
                }
                .frame(minHeight: 44)
            }
        }
        .font(.footnote).frame(maxWidth: .infinity).padding(.vertical, 4)
    }
    // The archive's header, as the board's pj-arch-head: Archive, how many, and the way back.
    private func archiveHead(_ arch: RoomStore.ArchiveView) -> some View {
        HStack(spacing: 8) {
            Text(Board.Archive.title).font(.subheadline.weight(.semibold))
            Text(Board.Archive.count(arch.count)).font(.subheadline).foregroundColor(Palette.secondary)
            Spacer()
            Button(Board.Archive.back) { backToRoom() }
                .font(.subheadline).frame(minHeight: 44)
                .accessibilityFocused($archiveBackFocused)
        }
        .padding(.horizontal, 16)
        .accessibilityElement(children: .contain)
    }
    // Back to the room, said, with VoiceOver's focus on the message box (the board focuses its composer).
    private func backToRoom() {
        store.closeArchive(project.id)
        Self.say(Board.Archive.backAnnouncement)
        Task { await store.markSeen(project.id) }   // review 2: seen on Back, as the board's pjArchClose, not at the next poll
        DispatchQueue.main.async { composerFocused = true }
    }
    // The archive's top: opening, its earlier pages on reaching the top (as the live part's), or the start of the room.
    @ViewBuilder private func archiveTop(_ arch: RoomStore.ArchiveView, _ proxy: ScrollViewProxy) -> some View {
        if arch.older.cursor != nil && !searchMode {
            if arch.olderFailed {
                Button(Board.Archive.couldNotReadEarlier) { loadArchiveOlder(proxy) }
                    .font(.footnote).frame(maxWidth: .infinity, minHeight: 44)
            } else {
                HStack { Spacer(); SweepDots(label: "Loading", framesPerSecond: 15, stillWhenReduced: true); Spacer() }   // kosmos#8058: the simple dots, at the orb's rate inside the thread
                    .onAppear { olderShowing = true; if settledAtBottom { loadArchiveOlder(proxy) } }
                    .onDisappear { olderShowing = false }
            }
        } else if arch.older.cursor == nil {
            Text(Board.Archive.start).font(.footnote).foregroundColor(Palette.secondary).frame(maxWidth: .infinity).padding(.vertical, 4)
        }
    }
    private func loadArchiveOlder(_ proxy: ScrollViewProxy) {
        guard !searchMode else { return }
        let anchor = items.first(where: { if case let .row(r, _, _) = $0.kind { return r.kind == .post } else { return false } })?.id
        Task {
            let before = store.archive[project.id]?.older.cursor
            await store.loadArchiveOlder(project.id)
            if let anchor { toRow(proxy, anchor, anchor: .top, animated: false) }
            let after = store.archive[project.id]?.older.cursor
            if olderShowing, after != nil, after != before, store.archive[project.id]?.olderFailed == false {
                DispatchQueue.main.async { if olderShowing { loadArchiveOlder(proxy) } }
            }
        }
    }

    // An older page goes in above; the row that was at the top stays where the reader is looking.
    private func loadOlder(_ proxy: ScrollViewProxy) {
        // Not while searching: a search shortens the room; its top showing is not a reader asking for older posts.
        guard !searchMode else { return }
        endJumps &+= 1   // kosmos#7654: cancels goEnd's pending retries, so none lands while the page loads
        // A post's id: a folded refusal line's id can change when older refusals join its run, which would leave
        // nothing to scroll back to.
        let anchor = items.first(where: { if case let .row(r, _, _) = $0.kind { return r.kind == .post } else { return false } })?.id
        Task {
            let before = store.older[project.id]?.cursor
            await store.loadOlder(project.id)
            // kosmos#7101 review 1: a post a reply's header just went to stays centred while it flashes.
            if let jumped = flashed, rows.contains(where: { $0.id == jumped }) { toRow(proxy, jumped, anchor: .center, animated: false) }
            else if let anchor { toRow(proxy, anchor, anchor: .top, animated: false) }
            // Still at the top with more to read (the page did not fill the screen): the next one, once per new cursor.
            let after = store.older[project.id]?.cursor
            if olderShowing, after != nil, after != before, !store.olderFailed.contains(project.id) {
                DispatchQueue.main.async { if olderShowing { loadOlder(proxy) } }
            }
        }
    }

    private func applyKept() {
        guard let words = store.kept[project.id] else { return }
        if Board.flatText(draft) == Board.flatText(words) { draft = ""; replying = nil; replyMention = nil }
        store.clearKept(project.id)
    }

    private func keepDraft() {
        if draft.isEmpty && replying == nil { store.drafts[project.id] = nil }
        else { store.drafts[project.id] = RoomStore.Draft(text: draft, replyTo: replying, mention: replyMention) }
    }

    // Words handed back by a post that did not go, taken only into an empty box (never over what the person has
    // typed since); otherwise they wait in the store for the next empty box.
    private func takeReturned() {
        guard draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, replying == nil,
              let back = store.takeReturned(project.id) else { return }
        lastSent = nil   // kosmos#7348: a refused post's words come back on purpose
        draft = back.text
        replying = back.replyTo
    }

    // kosmos#7062: a post's file, fetched from the computer and shown by filePreview, exactly as the chat opens one
    // (ChatView.openFile), one file at a time.
    // kosmos#11267: `among` is the post's files; with more than one to show, the viewer swipes through them, as the chat's.
    private func openFile(_ f: Board.Attachment, among: [Board.Attachment]) {
        guard f.gone == nil, !fileStates.values.contains(.loading), previewURL == nil, !swipe.isOpen else { return }   // kosmos#11014
        fileStates[f.id] = .loading
        let opened = client.chatEpoch
        let many = Board.swipeFiles(among, tapped: f)
        Task {
            let file = await client.fetchFile(f)
            // Signed out, another account or another Mac while it came: the file belongs to the one before (review 1,
            // the chat's guard).
            guard opened == client.chatEpoch else { if let file { client.closed(file) }; return }
            fileStates[f.id] = file == nil ? .failed : .ready
            // A failure is said aloud by the card itself while it is on screen (FileCard's own announcement runs while it
            // is hidden from VoiceOver), so nothing more is posted here, as in the chat (review 3: it was said twice).
            guard let file else { return }
            // Left the room while it came: nothing will show it, so it goes now.
            guard visible else { client.closed(file); return }
            if let many { swipe.open(many.files, start: many.start, first: file, client: client, typeSize: typeSize) } else { openedFile = file; previewURL = file }
        }
    }

    private func openBoardPage() {
        guard let mac = store.macURL, var parts = URLComponents(url: mac, resolvingAgainstBaseURL: false) else { return }
        parts.queryItems = [URLQueryItem(name: "tab", value: "projects"), URLQueryItem(name: "project", value: project.id)]
        if let url = parts.url { openPage(url) }
    }

    // kosmos#7080: the board's grouped working line (paintRoomBusy), above the composer: dots and names, no faces, the
    // word "working". Drawn from the status the phone last read and the room's member order. Above the held notice, as
    // the board's #pj-busy sits above the composer that #pj-held tops. While the status reads are not landing, no line:
    // a phone loses its connection far more than a desk page does, and an old "is working" is the over-claim the board
    // avoids (review 1; the board only repaints on a good poll, so this under-claims where it would keep the old line).
    // Live and fresh, as the Agents tab decides "not updating" (review 2: fresh alone stays true while unreachable).
    private var statusCurrent: Bool { if case .live = client.phase { return client.fresh } else { return false } }
    private var workingNow: [String] {
        #if DEBUG
        // kosmos#9644 (Josh 12-05 07:13, "I couldn't type in the input field" while an agent was working):
        // KOSMOS_SAMPLE_ROOM_WORKING=1 shows Eli working in the sample room.
        if RoomStore.sample && ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_WORKING"] == "1" { return ["Eli"] }
        #endif
        return statusCurrent ? Board.workingNames(members: project.members.map(\.session), agents: client.agents, project: project.id,
                                           spokeSinceStatus: store.spokeSince(client.updatedAt, in: project.id)) : []
    }
    @ViewBuilder private var workingLine: some View {
        if let parts = Board.workingLineParts(workingNow) {
            // The dots sit on the first line's baseline when the line wraps, as the board's .act aligns to the text's end.
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                WorkingDots().accessibilityHidden(true)
                    .alignmentGuide(.firstTextBaseline) { $0[.bottom] }
                parts.reduce(Text("")) { $0 + ($1.name ? Text($1.text).bold() : Text($1.text)) }
                    .font(.footnote).foregroundColor(Palette.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16).padding(.top, 4)
            .accessibilityElement(children: .combine)
        }
    }

    // kosmos#11129: the room's pinned posts above the thread, as the board's strip (pjPinsSet): under one "Pinned" label,
    // each line the kind in words, who pinned it and Unpin, then who posted and the post, cut to one line (a tap opens it
    // to the whole post and closes it again). After an Unpin the line says so for eight seconds with an Undo, which pins
    // the same post as the same kind again. Outside the thread, so paging never moves it.
    @ViewBuilder private var pinStrip: some View {
        let pins = store.pins[project.id] ?? []
        // Not after a switch to another account or computer: there its post id names a different post.
        let undo = pinUndo.flatMap { u in pins.contains { $0.kind == u.pin.kind } || u.epoch != store.clientForChat.chatEpoch ? nil : u }
        if !pins.isEmpty || undo != nil {
            // Exactly its lines' measured height while that is under the cap, and the cap with the lines scrolling inside it
            // past that. A maxHeight frame alone would grow to the cap whenever the room offers more. The cap is a share of
            // the room's own height (roomHeight, which shrinks with the keyboard), the screen's until the room is measured.
            let cap = (roomHeight > 0 ? roomHeight : UIScreen.main.bounds.height) * Board.roomPinsMaxShare
            ScrollView {
                pinLines(pins, undo: undo)
                    .background(GeometryReader { g in Color.clear.onAppear { pinLinesHeight = g.size.height }
                        .onChange(of: g.size.height) { now in pinLinesHeight = now } })
            }
            .scrollDisabled(pinLinesHeight <= cap)
            .frame(height: min(pinLinesHeight, cap))
            .background(Palette.card)
            .overlay(alignment: .bottom) { Divider() }   // the board's border-bottom on .pj-pins
            // Plain room between the "need you" banner and the strip (design ruling on PR #11137): after the background, or
            // in dark the strip's card fills in behind the banner's rounded corners.
            .padding(.top, store.needsNotice(project.id) == nil ? 0 : 8)
            .accessibilityElement(children: .contain)
        }
    }

    private func pinLines(_ pins: [Board.RoomPin], undo: PinUndo?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(Board.roomPinsHeading).font(.caption.weight(.semibold)).foregroundColor(Palette.secondary)
                .accessibilityAddTraits(.isHeader)
            ForEach(pins, id: \.kind) { pinLine($0) }
            if let undo {
                HStack(spacing: 8) {
                    Text(Board.roomUnpinned(undo.pin.kind)).foregroundColor(Palette.secondary)
                    Spacer(minLength: 4)
                    Button { repin(undo) } label: {
                        Text("Undo").frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                    }
                        .disabled(pinUndoBusy == undo.token)
                        .accessibilityLabel("Undo unpin " + Board.roomPinKindWords(undo.pin.kind))
                }
                .font(.footnote)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // kosmos#11180: who, then (for a replaced post) the board strip's italic "Replaced by a later message:", then the post.
    // A function, so CI's compiler type-checks the joined Text quickly.
    private func pinText(_ r: Board.RoomRow) -> Text {
        let who = Text(r.byPerson ? "You" : displayName(r)).bold()
        let mark: Text = r.replacedBy != nil ? Text(" " + Board.replacedWords + ":").italic() : Text("")
        return who + mark + Text(" " + Board.roomWords(r))
    }

    // One pin: the kind and who pinned it as a small line, then the post (a 44 pt target) with Unpin beside it.
    private func pinLine(_ p: Board.RoomPin) -> some View {
        let open = pinsOpen.contains(p.kind)
        let kind = Board.roomPinKindWords(p.kind)
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Text(kind).font(.caption.weight(.semibold)).foregroundColor(Palette.secondary)   // the board's .pj-pin-kind, --label-2
                Text(Board.roomPinBy(p.by, names: store.names)).font(.caption).foregroundColor(Palette.secondary).lineLimit(1)   // the board's .pj-pin-by, --label-2
            }
            .padding(.top, 4)
            HStack(alignment: .top, spacing: 8) {
                if let r = p.row {
                    // Its name is its own words (who, then the post), so VoiceOver reads the post; open or not is its value.
                    Button {
                        if open { pinsOpen.remove(p.kind) } else { pinsOpen.insert(p.kind) }
                    } label: {
                        pinText(r)
                            .font(.footnote).foregroundColor(Palette.primary)
                            .lineLimit(open ? nil : 1)
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityValue(open ? "Expanded" : "Collapsed")
                    .accessibilityHint(open ? "Shows one line" : "Shows the whole message")
                } else {
                    Text(Board.roomPinGone).font(.footnote).italic().foregroundColor(Palette.secondary)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }
                Button { unpinPin(p) } label: {
                    Text("Unpin").font(.footnote).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                    .disabled(pinsBusy.contains(p.kind))
                    .accessibilityLabel("Unpin " + kind)
            }
        }
    }

    // kosmos#11129: "Pin to the top" from a post's long-press sheet. A new status takes away the Undo that would bring the
    // old one back (that Undo would now overwrite it), as the board's pjPinPost.
    private func pinPost(_ row: Board.RoomRow) {
        Task {
            guard let got = await store.pin(row, in: project.id) else { return }
            Self.say(got.say)
            if got.ok, let u = pinUndo, u.pin.kind == "status", pinUndoBusy != u.token { pinUndo = nil }
        }
    }

    private func unpinPin(_ p: Board.RoomPin) {
        guard !pinsBusy.contains(p.kind) else { return }
        pinsBusy.insert(p.kind)
        Task {
            let epoch = store.clientForChat.chatEpoch   // read as the request goes, the account the answer is for
            let ok = await store.unpin(p.kind, in: project.id)
            pinsBusy.remove(p.kind)
            guard let ok else { return }
            guard ok else { Self.say(Board.roomUnpinFailed); return }
            defer { store.unpinned(p.kind, in: project.id) }   // after the Undo is up, in the same step, so the strip never empties
            pinsOpen.remove(p.kind)
            // Another kind's Undo that this Unpin replaces is said to have gone; one already on its way keeps going (its
            // answer is still read), so it is not.
            let undoGone = pinUndo.flatMap { u in u.pin.kind != p.kind && pinUndoBusy != u.token ? u.pin.kind : nil }
            // A pin whose post is gone gets no Undo: it could only fail.
            if p.row != nil {
                pinUndoToken &+= 1
                pinUndo = PinUndo(pin: p, token: pinUndoToken, epoch: epoch)
                expirePinUndo(pinUndoToken, after: Board.roomPinUndoSeconds)
            } else {
                pinUndo = nil
            }
            Self.say(Board.roomUnpinned(p.kind, undoGone: undoGone))
        }
    }

    // The Undo goes after its eight seconds; one on its way at the deadline waits for its answer.
    private func expirePinUndo(_ token: Int, after seconds: TimeInterval) {
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
            guard pinUndo?.token == token else { return }
            if pinUndoBusy == token { expirePinUndo(token, after: 0.25); return }
            pinUndo = nil
        }
    }

    private func repin(_ u: PinUndo) {
        guard pinUndoBusy != u.token else { return }
        // Made on another account or computer: its post id names a different post here, so it is dropped, not sent.
        guard u.epoch == store.clientForChat.chatEpoch else { pinUndo = nil; return }
        pinUndoBusy = u.token
        Task {
            let got = await store.repin(u.pin, in: project.id)
            if pinUndoBusy == u.token { pinUndoBusy = nil }
            guard let got else { return }
            Self.say(got.say)
            if got.ok, pinUndo?.token == u.token { pinUndo = nil }
        }
    }

    // kosmos#7072: a held room (#5800), as the board's notice at the top of its composer (pjHeldNotice): why, how it
    // ends, when it lifts on its own, and Reopen the room. A quiet band, as the board's msg-valve. While the person
    // types, the words keep to about four lines and scroll (the board's kosmos-keyboard-up rule), so the box stays.
    @ViewBuilder private var heldNotice: some View {
        if let until = store.held[project.id] {
            VStack(alignment: .leading, spacing: 6) {
                let words = Text(Board.heldNotice(until: until)).font(.footnote).foregroundColor(Palette.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                if typing {
                    // A short notice takes only its own height; a long one scrolls inside the cap (review 4).
                    ViewThatFits(in: .vertical) {
                        words
                        ScrollView { words.frame(maxWidth: .infinity, alignment: .leading) }.frame(maxHeight: heldTypingMax)
                    }
                    .frame(maxHeight: heldTypingMax)
                } else {
                    words
                }
                Button(Board.reopenButton) { reopen() }
                    // It may wrap at the largest text sizes rather than run past the band (review 3).
                    .font(.footnote.weight(.semibold)).frame(minHeight: 44).fixedSize(horizontal: false, vertical: true).disabled(reopening)
                // Under the button, never squeezed beside it (review 2).
                if let reopenNote {
                    Text(reopenNote).font(.footnote).foregroundColor(Palette.dangerWord).fixedSize(horizontal: false, vertical: true)
                        .padding(.bottom, 6)
                }
            }
            .padding(.horizontal, 10).padding(.top, 6)
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.separator, lineWidth: 0.5))
            .padding(.horizontal, 16).padding(.top, 6)
            .accessibilityElement(children: .contain)
            // A refusal said for one hold is not carried into the next, nor past a change in it (the board rewrites its
            // notice then).
            .onDisappear { reopenNote = nil }
            // By the words shown, as the board rewrites its notice only when its HTML changes (review 2: until moves a
            // little on every read, which cleared a refusal before it could be read).
            .onChange(of: Board.heldNotice(until: until)) { _ in reopenNote = nil }
        }
    }

    // kosmos#7072 review 3: queued, so it never cuts off what VoiceOver is saying (the focused box, an announcement
    // before it), and the next one waits for it.
    static func say(_ words: String) {
        UIAccessibility.post(notification: .announcement,
                             argument: NSAttributedString(string: words, attributes: [.accessibilitySpeechQueueAnnouncement: true]))
    }

    private func reopen() {
        reopening = true
        reopenNote = nil
        let id = project.id
        Task {
            let outcome = await store.reopen(id)
            reopening = false
            // Said only while this room is on screen (the board returns when the room changed, review 1). The keyboard is
            // not raised: on a phone that is more than the desktop board's focus, so the person taps the box themselves.
            switch outcome {
            case .reopened:
                if visible {
                    composerFocused = true
                    Self.say(Board.reopenedAnnouncement)
                }
                // Then the re-read, so a hold it finds is announced after "Reopened", as on the board.
                await store.loadRoom(id)
            case .refused(let sentence):
                // Only while this room is still held: a hold lifted while the reopen was on its way takes the notice
                // away, and its refusal must not wait beside the next one (review 2).
                guard store.held[id] != nil, visible else { break }   // nor after the person left (review 4)
                reopenNote = sentence
                Self.say(sentence)   // the board's role=status
            case .dropped:
                break
            }
        }
    }

    // "<Name> needs you on this project." pinned under the header (the board's block, which a phone would put out of
    // reach under the conversation; the spec pins it). kosmos#7106: the board's pjNeedsNotice, counted by the projects
    // route for THIS project; a row per member with its reason, its action (Answer or Open, to that agent's chat) and
    // Dismiss. One member: its row sits under the head, which already names it. Several: the head shows how many, and
    // Show lists them, so the pinned band never takes the room over.
    @State private var needsOpen = false
    @Environment(\.dynamicTypeSize) private var needsTypeSize
    // Rows sit behind Show when there are several, or (review 5) at an accessibility size even for one, so the pinned
    // band can always be made small.
    private func needsFolded(_ notice: Board.NeedsNotice) -> Bool { notice.rows.count > 1 || needsTypeSize.isAccessibilitySize }
    // VoiceOver's place after a dismiss (the board's pjNeedsDismissClick): the next row's Dismiss, else the last one
    // left, else (the notice gone with its last row) the box, which outlives it (review 2).
    @AccessibilityFocusState private var needsFocus: String?
    // Rows with a dismiss in the air: their Dismiss waits, as the board's disabled button (review 2).
    @State private var dismissing: Set<String> = []
    // Rows whose Dismiss VoiceOver left while the row was still there (review 5): a later nil focus is the person moving
    // on, never the row going, so focus is not pulled back.
    @State private var needsLeft: Set<String> = []
    @ViewBuilder private var needsLine: some View {
        if let notice = store.needsNotice(project.id) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text(notice.head).font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 8)
                    if needsFolded(notice) {
                        Button { needsOpen.toggle() } label: {
                            Text(needsOpen ? "Hide" : "Show").font(.footnote.weight(.semibold))
                                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                        }
                        .accessibilityLabel(needsOpen ? "Hide who needs you" : "Show who needs you")
                    }
                }
                if !needsFolded(notice) || needsOpen {
                    ForEach(notice.rows) { row in needsRow(row, named: notice.namedInHead == row.session) }
                }
                // Only a dismiss that did not go stays on screen, until the rows change or the room opens again; a
                // dismiss that went is heard (the board's status line is read, not drawn; review 1).
                if let failed = store.needsFailed[project.id] {
                    Text(failed.said).font(.footnote).foregroundColor(Palette.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 6)
            .background(RoundedRectangle(cornerRadius: 10).fill(Palette.banner))
            .padding(.horizontal, 16).padding(.top, 8)
            .onChange(of: notice.rows.map(\.key)) { _ in store.clearNeedsFailed(project.id) }
            .onChange(of: needsFocus) { [was = needsFocus] now in
                if now == nil, let was, store.needsNotice(project.id)?.rows.contains(where: { $0.session == was }) == true { needsLeft.insert(was) }
            }
            .onAppear { store.clearNeedsFailed(project.id) }
        }
    }

    private func dismiss(_ row: Board.NeedsRow) {
        guard !dismissing.contains(row.session) else { return }
        dismissing.insert(row.session)
        needsLeft.remove(row.session)
        let keys = store.needsNotice(project.id)?.rows.map(\.session) ?? []
        Task {
            let said = await store.dismissNeeds(row, in: project.id)
            dismissing.remove(row.session)
            // Focus moves only if VoiceOver was still on this Dismiss, or on nothing because its row went with the
            // re-read (review 4), never if it moved on (the board returns when focus left the notice).
            let stillHere = needsFocus == row.session || (needsFocus == nil && !composerFocused && !needsLeft.contains(row.session))
            // Left the room meanwhile: nothing is said over another screen (the board returns when PJ_CURRENT moved),
            // and a failure line is not left for the next visit.
            guard visible else { store.clearNeedsFailed(project.id); return }
            guard let said else { return }
            Self.say(said)
            guard said == Board.needsDismissed, stillHere else { return }
            let left = store.needsNotice(project.id)?.rows.map(\.session) ?? []
            // A row behind Hide is not drawn, so it cannot take focus: the box then.
            let shown = store.needsNotice(project.id).map { !needsFolded($0) || needsOpen } ?? false   // the view's own rule (review 6)
            if shown, let next = keys.drop(while: { $0 != row.session }).dropFirst().first(where: { left.contains($0) }) ?? left.last {
                needsFocus = next
            } else {
                composerFocused = true
            }
        }
    }

    private func needsRow(_ row: Board.NeedsRow, named: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(named ? row.why : "\(row.name): \(row.why)").font(.footnote).foregroundColor(Palette.secondary)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                // An agent the status does not list (rare): the project's page on the computer's board, never a dead button.
                // kosmos#8957: that fallback says so, with the board icon and the note under the row.
                let onBoard = store.agent(row.session) == nil && store.macURL != nil   // review 7: only when the page can open
                Button { if let a = store.agent(row.session) { chatAgent = a } else { openBoardPage() } } label: {
                    (onBoard ? Text(row.act) + Text(" ") + Text(Image(systemName: Board.boardIcon)) : Text(row.act))
                        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .accessibilityLabel("\(row.act) \(row.name)")
                // "Try again" after a dismiss that did not go, as the board relabels its button (review 4).
                Button { dismiss(row) } label: {
                    Text(store.needsFailed[project.id]?.session == row.session ? "Try again" : "Dismiss")
                        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .disabled(dismissing.contains(row.session))
                .accessibilityLabel("Dismiss \(row.name)")
                .accessibilityFocused($needsFocus, equals: row.session)
            }
            .font(.footnote.weight(.semibold))
            if store.agent(row.session) == nil && store.macURL != nil { OpensOnBoardNote() }   // kosmos#8957: said in words, not only the icon
        }
        .accessibilityElement(children: .contain)
    }

    // kosmos#9955: as the chat's squeezeChanged: the blank count hears a squeeze start, and its end looks again.
    private func roomSqueezeChanged(from before: Bool) {
        if !before && roomSqueezed { openCount.squeezeStarted() }
        if Board.squeezeEnded(before: before, after: roomSqueezed) { roomSqueezeEndedAt = Date(); roomSqueezeEnded &+= 1 }
    }

    // kosmos#9955: as the chat's lookAfterSqueeze: up to three looks (1.8 s) for a list still laying out after the keyboard.
    private func roomLookAfterSqueeze(_ proxy: ScrollViewProxy, tries: Int) {
        let at = roomListEpoch
        DispatchQueue.main.asyncAfter(deadline: .now() + Board.squeezeLookEvery) {
            guard at == roomListEpoch, roomDrawn.isEmpty, scenePhase == .active else { return }   // the app going to the background posts a will-hide
            if endShown && !(store.pending[project.id] ?? []).isEmpty { return }   // a send filling the end, as the ring excuses
            if threadHeight < 1, tries < Board.squeezeLooks - 1 { roomLookAfterSqueeze(proxy, tries: tries + 1); return }   // then checked as a fault
            roomBlankLook(proxy)   // its own wait (Board.roomBlankLook), so rows drawing late are not rebuilt
        }
    }

    // kosmos#9644 slice 2: the new list's blank check, the twin of the chat's (ChatView.diagCheckUIKit). It reports and never
    // repairs: the old list's rebuild is the blank Josh sees, and nothing in this list lands by an estimate. Once per showing
    // (roomDiagDone, shared with the old list's report), after the looks (Board.diagCheckWaits) and ChatView.blankConfirm again,
    // so a list empty for an instant (a page landing, cells reconfigured) is never reported. Needs a post drawn in this showing,
    // or the posts here past Board.endNeverShownAfter. Never under a finger, over a search that filters (each keystroke takes cells away) or the
    // archive (the old list draws it), or while the person's own sends fill the screen at the end. roomDrawn counts hosted cells' onAppear, which
    // prefetching can keep set off screen, so this can miss a blank, as the chat's can.
    private func roomDiagCheckUIKit() {
        let posts = items.count
        let settled = (roomArrivedAt.map { Date().timeIntervalSince($0) } ?? 0) > Board.endNeverShownAfter
        let sendShowing = endShown && !(store.pending[project.id] ?? []).isEmpty
        if roomDrawn.isEmpty, visible, uikitShowing, !searching, !roomDiagDone, roomUnderFinger {
            guard !roomDiagRetrying else { return }
            roomDiagRetrying = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { roomDiagRetrying = false; roomDiagTick &+= 1 }
            return
        }
        guard visible, uikitShowing, !searching, scenePhase == .active, !roomDiagDone, roomDrawn.isEmpty, !sendShowing, posts > 0,
              roomEverDrew || settled else { return }
        let at = roomListEpoch
        DispatchQueue.main.asyncAfter(deadline: .now() + ChatView.blankConfirm) {
            guard at == roomListEpoch, visible, uikitShowing, !searching, scenePhase == .active, !roomDiagDone, roomDrawn.isEmpty, !items.isEmpty,
                  !(endShown && !(store.pending[project.id] ?? []).isEmpty), !roomUnderFinger else { return }
            roomDiagDone = true
            ChatView.trace("room: no post drawn (uikit), reported, not repaired")   // before the report, so it carries it
            // Off since build 85 (see build84 "report"): the line and its Send button were on screen at each of Josh's dead
            // boxes on build 84 and nothing shows them harmless. The trace above still records the blank.
            guard RoomView.build84("report") else { return }
            // Never over a report still Sending, whose answer would then match nothing (as roomBlankLook).
            guard roomDiagSendState != .sending else { return }
            roomDiagReport = roomDiagText(what: "no post drawn, reported, not repaired"); roomDiagRebuilt = false
            UIAccessibility.post(notification: .announcement, argument: Board.roomDiagWords + " A Send button above the posts sends the details to your computer, if you choose.")
        }
    }

    // kosmos#7957 (CI, twice on one PR): the hold placed the list by id and the room stayed blank; a second scroll does not help a
    // list that draws nothing (kosmos#7420), a new one opened at the newest does. A blank screen keeps no place worth holding.
    // In the chat's order (recoverEmpty): a new list with no anchor, its end asked for once it exists, then one look more, since
    // a new list that draws nothing never has a row leave. Created already anchored, a long list stayed empty there.
    // kosmos#9644: also asked when a room's posts arrive (why: "the posts arrived"), so a room left blank by a late first
    // page is looked at, not only one the keyboard hold placed. why is a fixed event name, never a post's words.
    // Review 1: any look that is not own stands down while a rebuild's own look is still coming, so a post landing just
    // after a rebuild cannot spend the second try early, and (review 2) is put off to the end of an opening. Review 3: own
    // skips the waits and the sends guard and the second sighting (review 5), and nothing else, and has three callers: the look a rebuild schedules for its new list, the
    // person's Try again (a tap is never stood down), and the keyboard hold, whose look is then as on main (kosmos#7957).
    // Both waits read the clock, so each is capped: a clock set back cannot put a look off longer or stand looks down.
    private func roomBlankLook(_ proxy: ScrollViewProxy, after: Double = Board.roomBlankLook, why: String = "the keyboard hold", own: Bool = false, seen: Bool = false) {
        let at = roomListEpoch
        DispatchQueue.main.asyncAfter(deadline: .now() + after) {
            guard at == roomListEpoch else { return }
            if !roomDrawn.isEmpty { roomRebuilds = 0; return }
            if visible, roomHeld {   // kosmos#9955: the look after the squeeze checks it (off screen, roomBlankRebuilds declines)
                if ChatView.diagRing.last?.contains("room: keyboard leaves the list no height") != true { ChatView.trace("room: keyboard leaves the list no height, not rebuilt") }
                return
            }
            // Review 2: decided when the look fires, so it does not depend on which handler ran first: a look landing while
            // the opening may still be settling is put off to the end of that time, never dropped (the second firing is past it).
            if !own, let a = roomArrivedAt, case let left = Board.roomArrivalLook - Date().timeIntervalSince(a), left > 0.05, left <= Board.roomArrivalLook { roomBlankLook(proxy, after: left, why: why); return }
            // The person's own bubbles still on their way can fill the screen with no post drawn, wherever the end marker is: the looks
            // this branch added stand down then. Not the own callers: the keyboard hold and Try again repair as on main, sends or not.
            if !own && !(store.pending[project.id] ?? []).isEmpty { return }
            if !own, let t = roomRebuiltAt, case let d = Date().timeIntervalSince(t), d >= 0, d < Board.rebuildGrace + Board.rebuildCheckBump { return }   // the rebuild's own look is coming
            // Review 5: a look this branch added must find the blank twice, a look apart, before it rebuilds: the list may be mid-move
            // (a placement by id, the keyboard) when the first one lands, and the keyboard hold's own look would have found it drawn.
            if !own && !seen { roomBlankLook(proxy, why: why, seen: true); return }
            guard Board.roomBlankRebuilds(visible: visible, searching: searchMode, scrolling: roomScrolling, drawn: roomDrawn.count, posts: items.count, rebuilds: roomRebuilds) else { return }
            roomRebuilds += 1
            openCount.rebuilt()   // kosmos#9644
            roomRebuiltAt = Date()   // review 1: other looks wait for this rebuild's own
            ChatView.trace("room: no post drawn after \(why), list rebuilt")   // review 1: before the report, so it carries it
            // kosmos#9644: the first rebuild of a showing is offered as a report (numbers and event names, never a post's words).
            // Review 1: never over a report still Sending, whose answer would then match nothing.
            // Review 2: the showing counts as reported even then, so a later rebuild in it never replaces the sent report.
            // Off since build 85 (see build84): the line and its Send button were on screen at each of Josh's dead boxes, and
            // nothing shows them harmless. A rebuild that is left (the keyboard hold's, Try again) then says nothing, as in build 83.
            if !RoomView.build84("report") { roomDiagDone = true }
            if !roomDiagDone {
                roomDiagDone = true
                if roomDiagSendState != .sending {
                    roomDiagReport = roomDiagText(); roomDiagRebuilt = true
                    UIAccessibility.post(notification: .announcement, argument: Board.roomDiagWords + " A Send button above the posts sends the details to your computer, if you choose.")
                }
            }
            endJumps &+= 1; appMoves &+= 1
            rowTops.reset(); roomDrawn = []; settledAtBottom = false; endShown = false; holdAtEnd = true; atBottom = true
            roomPosition = nil
            roomListEpoch &+= 1
            let now = roomListEpoch
            for ask in [0.05, 0.4] {
                DispatchQueue.main.asyncAfter(deadline: .now() + ask) {
                    guard now == roomListEpoch, !roomScrolling else { return }
                    toEnd(proxy, animated: false)
                }
            }
            roomBlankLook(proxy, after: Board.rebuildGrace + Board.rebuildCheckBump, why: why, own: true)
        }
    }

    // kosmos#9644: which list draws the room: the UIKit list for the live room and its search, the old one for the archive.
    // The handlers below sit on the choice, not inside either list: opening the archive swaps the UIKit list for
    // the old one, which is built with the change already made, so the old list's own handlers for it never fire (review 1).
    // The UIKit list draws the live room and its search (slice 2: the filtered posts are its ids, the no-match line a cell);
    // the archive draws the old list. Opening the magnifier alone keeps the reader's place (review 2).
    private var uikitShowing: Bool { roomUIKit && archiveShown == nil }

    // With the Diagnostics row on (rooms on the earlier list) roomUIKit is false, so the room never swaps lists and the
    // handlers below stand down.
    private var roomList: some View {
        Group { if uikitShowing { threadUIKit } else { thread } }
            // Each swap is a new list: a look or a drawn row from the list going away never counts for the one coming in (review 2).
            // rowsPart is the old list's note of which rows it last drew (live or archive); it is flipped only while that list
            // is alive, so it is set again here for the list that is coming (review 7).
            // pendingCount is kept by whichever list is showing; the one coming in starts from the sends there are now.
            .onChange(of: uikitShowing) { _ in roomListEpoch &+= 1; roomDrawn = []; rowsPart = archiveShown != nil; olderShowing = false; pendingCount = (store.pending[project.id] ?? []).count 
                if uikitShowing && roomKeyboardUp { roomKeyboardUp = false; openCount.squeezeEnded() }   // the old list's keyboard watch (and its will-hide) goes with it: an archive closed with the keyboard up ends its squeeze here
            }   // the new list reads its own top
            .onChange(of: archiveShown != nil) { shown in
                // Only when this list was (or will be) the one showing. Not while searching: a search closes the archive and hides
                // the boundary row, so the archive cannot open or close under one (review 9; the search is on this list since slice 2).
                guard roomUIKit, !searching else { return }
                if shown {
                    archiveBackPending = false   // review 4: a Back no list took is over once the archive opens again
                    // As the old list's own handler: the archive's top asks for earlier pages only once its opening scroll has
                    // settled (the old list's end marker, or a second).
                    archiveWasShown = true
                    settledAtBottom = false
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if archiveShown != nil && !settledAtBottom { settledAtBottom = true } }
                    archiveBackFocused = true
                } else if archiveWasShown {
                    // Back on the UIKit list: at the boundary row the reader left from, when it is still drawn, else the newest
                    // post (the old list's rule). The list is rebuilt for the swap, and a list made with goTo set takes that ask as
                    // already done (ChatList.goTo), so the jump is asked from the new list's onAppear (review 1: never by the order
                    // of two updates). The boundary is row 0, so ChatList.go(to:) stops at the top (it goes as far as it can near
                    // either end), as the old list put it.
                    archiveWasShown = false
                    let back = Board.Archive.boundaryShown(olderCursor: store.older[project.id]?.cursor,
                                                           archivedCount: store.archivedCount[project.id] ?? 0, searching: searchMode)
                    var skip = false
                    #if DEBUG
                    // KOSMOS_SAMPLE_NOARCHIVEBACK=1: back at the newest post, as before: the control arm of RoomListUITests' archive check.
                    skip = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOARCHIVEBACK"] == "1"
                    #endif
                    archiveBackPending = back && !skip
                }
            }
            // Slice 2 (review 2): a search that starts filtering opens at the newest match, as the old list did (it was built fresh
            // for the search and went to its end). This list would otherwise hold a reader's place up in the history.
            .onChange(of: searching) { now in
                guard uikitShowing else { return }
                if now { if !Self.sampleNoSearchNewest { roomNewest &+= 1 }; return }
                // Review 4: the words deleted with the field still open: the whole room again, at the newest post, as the old
                // list (rebuilt at that moment) was. Done here, so putting the field away later does not move the reader again.
                if searchMode && filteredInMode && !Self.sampleNoSearchBack { filteredInMode = false; roomNewest &+= 1 }
            }
            .onChange(of: searchMode) { now in
                guard roomUIKit, archiveShown == nil, !now else { return }   // a search inside the archive is the old list's own
                // Slice 2: putting away a search that filtered is reading at the newest post again, as the old list (its own
                // handler, which went to the end). The list holds a reader's place through the ids coming back, so it is told.
                let filtered = filteredInMode
                filteredInMode = false
                if filtered && !Self.sampleNoSearchBack { roomNewest &+= 1 }
                // Putting a search away unsettles the room (putSearchAway), and this list is never rebuilt for a search, so it
                // settles here: at once at the end, else a second later as the old list did.
                if atBottom && !rows.isEmpty { settledAtBottom = true }
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                    if !searchMode && !settledAtBottom && !rows.isEmpty { settledAtBottom = true }
                }
                // The magnifier held off earlier pages while open: a reader left at the top is asked for them now. Not after a
                // search that filtered: its top reading is of the short filtered list, and the reader is going to the newest.
                if !filtered && olderShowing && !roomLandingHold && settledAtBottom && !store.olderFailed.contains(project.id) { loadOlderUIKit() }
            }
    }

    // kosmos#9644 slice 2: the control arms of RoomListUITests' search check, each taking away one move: a search that starts
    // filtering going to the newest match (KOSMOS_SAMPLE_NOSEARCHNEWEST=1), and putting it away going to the newest post
    // (KOSMOS_SAMPLE_NOSEARCHBACK=1). Read once a launch; always false in a release build.
    #if DEBUG
    static let sampleNoSearchNewest = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOSEARCHNEWEST"] == "1"
    static let sampleNoSearchBack = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOSEARCHBACK"] == "1"
    #else
    static let sampleNoSearchNewest = false
    static let sampleNoSearchBack = false
    #endif

    // kosmos#9644: which list draws a room. The new list, since Josh's build 84 room (12-05 07:09 to 07:21: the room going
    // to "Loading the conversation" as he typed, a post drawn hard left, a box that took no typing) was the old list failing
    // (Splinter 07:19). The way back is a row under Settings > Diagnostics, shown only while diagnostics are shown (not a
    // list switch in Settings for everyone, kosmos#9857). The archive still draws the old list (uikitShowing).
    // Debug only, for UI checks: KOSMOS_SAMPLE_ROOMLIST wins ("1" this list, anything else the old one), and a sample run
    // that does not name one keeps the old list its checks were written on.
    static let earlierListKey = "kosmos.rooms.earlierList"
    static func uikitRoomChosen() -> Bool {
        #if DEBUG
        let env = ProcessInfo.processInfo.environment
        if let v = env["KOSMOS_SAMPLE_ROOMLIST"] { return v == "1" }
        if env["KOSMOS_SAMPLE_AGENTS"] == "1" { return false }
        #endif
        return !UserDefaults.standard.bool(forKey: earlierListKey)
    }

    // kosmos#9644 slice 1: the live room on the chat's UIKit list (ChatList, #8221), which moved direct chats from about one
    // blank open in three to none in 101. The same cells as the old list (itemView, pendingView), the same lines above and
    // below them. The list keeps a reader at the newest post through every change (new posts, the keyboard, the tray, the
    // working line) and a reader higher up at their place, so the old list's keyboard hold, end retries and blank rebuild are
    // not used here. The archive still draws the old list; search draws on this one (slice 2).
    @ViewBuilder private var threadUIKit: some View {
        let shown = items
        let byId = Dictionary(shown.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let sends = store.pending[project.id] ?? []
        let cursor = store.older[project.id]?.cursor
        let read = store.rows[project.id] != nil
        // Before the room's first read: the dots, so a slow first read is a room loading, never an empty screen (review 9).
        let first: [String] = read || store.roomFailed.contains(project.id) ? [] : ["first-read"]
        let top: [String] = first + (cursor != nil && !searchMode && store.olderFailed.contains(project.id) ? ["earlier-failed"] : [])   // hidden under the magnifier, as the old list
            + (read && Board.Archive.boundaryShown(olderCursor: cursor, archivedCount: store.archivedCount[project.id] ?? 0, searching: searchMode) ? ["archiveBoundary"] : [])
            + (read && rows.isEmpty && (store.archivedCount[project.id] ?? 0) == 0 ? ["empty"] : [])
            // Slice 2: a search that matches nothing says so (or, after a partial read, that matches may be in the part missed).
            + (read && searching && shownRows.isEmpty && !rows.isEmpty ? ["no-match:" + query.trimmingCharacters(in: .whitespacesAndNewlines)] : [])   // the words in its id, so the line is redrawn with them (spoken once a search, as the old list)
        let tail: [String] = store.roomFailed.contains(project.id) ? ["room-failed"] : []
        // Each id once: the list's diffable source throws on a repeat.
        var seen = Set<String>()
        let ids = (top + shown.map(\.id) + sends.map { "pending:" + $0.id } + tail + ["end"]).filter { seen.insert($0).inserted }
        let listAt = roomListEpoch
        // The cells read these only inside the hosted cell, which the list builds outside this body, so SwiftUI would not see
        // them change: read here, a change re-runs this body and the list redraws its visible cells (the flash clearing after
        // a reply jump, an Add in flight or refused, a file card's state; review 8).
        let _ = (flashed, adding, addFailed, fileStates)
        ChatList(ids: ids, cell: { id in
            if let item = byId[id] {
                // ChatList's cell already has the 16 pt sides (the old list's 12 on top of them squeezed link cards, review 6);
                // .id as the chat's row, so a reused cell is a new row to SwiftUI (its appear, its thumbnails, its state).
                return AnyView(itemView(item).id(item.id).accessibilityFocused($focusedPost, equals: item.id)
                    .padding(.vertical, 3)
                    .onAppear { if listAt == roomListEpoch { roomDrawn.insert(item.id); roomEverDrew = true; openCount.rows(empty: false) } }
                    .onDisappear { if listAt == roomListEpoch { roomDrawn.remove(item.id); if roomDrawn.isEmpty { openCount.rows(empty: true); roomDiagTick &+= 1 } } })
            }
            if let p = sends.first(where: { "pending:" + $0.id == id }) { return AnyView(pendingView(p).id(id).padding(.vertical, 3)) }
            switch id {
            case "earlier-failed":   // ChatList's own name: drawn in place over a reader at the top (review 2)
                return AnyView(Button("We could not load earlier messages. Try again") { loadOlderUIKit() }
                    .font(.footnote).frame(maxWidth: .infinity, minHeight: 44))
            case "archiveBoundary": return AnyView(archiveBoundary)
            case "empty": return AnyView(emptyRoom)
            case let m where m.hasPrefix("no-match:"):   // the old list's two lines, spoken as there
                if store.roomPartial.contains(project.id) {
                    return AnyView(Text(Board.roomPartialLine)
                        .font(.subheadline).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity).padding(.top, 60)
                        .onAppear { sayOnce(Board.roomPartialLine) })
                }
                return AnyView(noMatch)
            case "first-read":
                return AnyView(HStack { Spacer(); SweepDots(label: "Loading", framesPerSecond: 15, stillWhenReduced: true); Spacer() }.padding(.top, 24))
            case "room-failed":
                return AnyView(Text("We cannot read this room right now. What is shown may be behind.")
                    .font(.footnote).foregroundColor(Palette.secondary).frame(maxWidth: .infinity).padding(.top, 8))
            case "end": return AnyView(Color.clear.frame(height: 8).accessibilityHidden(true))
            default: return AnyView(EmptyView())   // an id with no cell draws nothing, never a gap
            }
        }, newest: roomNewest, dropped: store.dropped[project.id] ?? 0,
            goTo: roomGoTo.map { ($0, roomGoToCount) }, landing: roomLandings, atEnd: { now in   // dropped: kosmos#9644 slice 2
            atBottom = now; endShown = now; holdAtEnd = now
            if now && !rows.isEmpty { settledAtBottom = true }
        }, atTop: { now in
            olderShowing = now
            // Not over the "could not load" line: that is the person's button to press (review 1).
            // A reading of the top queued before a page landed is not the reader asking again (the chat's slice 16 hold).
            if now && !roomLandingHold && settledAtBottom && !store.olderFailed.contains(project.id) { loadOlderUIKit() }
        }, topRead: { now, landingSeen in
            // After a page lands: a reader still at the top (a page that did not fill the screen) is asked for the next one.
            guard landingSeen >= roomLandings else { return }
            // The list has said where the top is after the landing; a new post's reading during a page's load is not that (review 9).
            if !roomOlderLoading { roomLandingHold = false }
            guard now, settledAtBottom, !store.olderFailed.contains(project.id) else { return }
            loadOlderUIKit()
        }, scroller: { view in roomScrollBox.view = view },   // slice 2: the blank check's finger (roomUnderFinger)
        listId: "room-list-uikit",
                 keyboardDismiss: RoomView.build84("drag") ? .interactive : .onDrag, bouncesWhenShort: true,
                 paneWidth: bubbleWidth, twoPanes: twoPanes)   // kosmos#11791: as the chat hands its list (ChatView)
        .onAppear {
            // Review 2: only the list made for the current epoch (listAt is this body's), so the list being replaced, appearing
            // in the same commit, never takes the flag before the new one is made.
            guard archiveBackPending, listAt == roomListEpoch else { return }
            archiveBackPending = false
            DispatchQueue.main.async { guard listAt == roomListEpoch, uikitShowing else { return }; roomGoTo = "archiveBoundary"; roomGoToCount &+= 1 }
        }
        .kosmosTopFade(ground: Palette.chatGround)
        // While a page loads the dots float over the top and take no room, as the chat's earlier-messages line.
        .overlay(alignment: .top) {
            if roomOlderLoading { HStack { Spacer(); SweepDots(label: "Loading", framesPerSecond: 15, stillWhenReduced: true); Spacer() }.padding(.top, 8) }
        }
        .id(roomListEpoch)
        // The person's own post always shows: pressing Post is asking to see it.
        .onChange(of: sends.count) { n in
            if n > pendingCount { roomNewest &+= 1 }
            pendingCount = n
        }
        .onReceive(NotificationCenter.default.publisher(for: .roomScrollToEnd)) { note in
            guard visible, note.object as? String == project.id else { return }
            roomNewest &+= 1
        }
        .onChange(of: jumpTo) { id in
            guard let id else { return }
            jumpTo = nil
            replyJump(id) { roomGoTo = id; roomGoToCount &+= 1 }
        }
        .onChange(of: rows.isEmpty) { empty in
            guard !empty else { return }
            openCount.messagesArrived(rowsDrawn: !roomDrawn.isEmpty)   // a slow load is not a blank
            roomDiagTick &+= 1   // slice 2: posts that arrive and never draw are looked at
            // The list told "at the end" when it was built, before the posts were read, and tells again only on a change: the
            // first read settles here, or the top would never ask for earlier pages (review 1).
            if atBottom { settledAtBottom = true }
        }
        // A short room whose top already shows is asked when the room settles, as the old list did, but a moment later: on a cold
        // open the top reading at the settle is from when the list held only the dots (review 10), and the list's own reading of
        // its rows has landed by then (review 11).
        .onChange(of: settledAtBottom) { now in
            guard now, !rows.isEmpty else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                if settledAtBottom && olderShowing && !roomLandingHold && !store.olderFailed.contains(project.id) { loadOlderUIKit() }
            }
        }
        .onAppear { if atBottom && !rows.isEmpty { settledAtBottom = true } }   // opened again with its posts already read
        // kosmos#9644 slice 2: a list that never draws has no post leave, so it is looked at once the never-drew clock has passed,
        // and again later, as the chat's (ChatView, build 79). Only for this list: a swap is a new epoch.
        .onAppear {
            let at = roomListEpoch
            for wait in [Board.endNeverShownCheck, Board.endNeverShownCheck + 4] {
                DispatchQueue.main.asyncAfter(deadline: .now() + wait) { if at == roomListEpoch, visible { roomDiagTick &+= 1 } }
            }
        }
        .onChange(of: roomDiagTick) { _ in
            for wait in Board.diagCheckWaits { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { roomDiagCheckUIKit() } }
        }
        #if DEBUG
        .onAppear { if RoomStore.sample { ChatView.trace("room list: uikit", ring: false) } }
        #endif
    }

    // kosmos#9644: earlier posts on the UIKit list, asked by its top (atTop, topRead). The list keeps the reader's place as they
    // land above; one page at a time.
    // A page that changed nothing (the store was already loading, or it merged to the same rows) tells the list nothing, so a
    // reader still at the top is asked once more a second later, as the chat's one-second backstop; never more than once.
    // kosmos#11153: a read dropped because a re-read moved the place meanwhile loaded nothing, so it does not use that ask up:
    // a second move in a row left the reader at the top with nothing reading and no Try again.
    private func loadOlderUIKit(again: Bool = true) {
        guard visible, uikitShowing, !searchMode, !roomOlderLoading, store.older[project.id]?.cursor != nil else { return }
        roomOlderLoading = true
        roomLandingHold = true
        Task {
            let movedOn = await store.loadOlder(project.id)
            roomOlderLoading = false
            roomLandings &+= 1
            let mine = roomLandings
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                // A landing that changed no ids sends no top reading: the hold ends here, for this landing only (review 6).
                guard roomLandings == mine, !roomOlderLoading else { return }
                roomLandingHold = false
                guard again || movedOn else { return }
                if olderShowing && settledAtBottom && !store.olderFailed.contains(project.id) { loadOlderUIKit(again: again && movedOn) }
            }
        }
    }

    // kosmos#9644 review 1, KOSMOS_SAMPLE_ROOM_NOLOOK=1 (a Debug build, sample rows only): the two looks asked when posts
    // arrive do nothing, so one build can run a staged order with and without them (RoomSlowArrivalUITests' probe).
    // kosmos#9644 (Josh on build 84, 12-05): the looks this card added are off (RoomView.build84), so this is true everywhere
    // but a sample run that asks for them.
    private var sampleNoLook: Bool {
        if !RoomView.build84("looks") { return true }
        #if DEBUG
        if RoomStore.sample, ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_NOLOOK"] == "1" { return true }
        #endif
        return false
    }

    // kosmos#9644, Josh on build 84 (12-05, his first long test of a project room, iOS 26.7): the room's box stopped taking
    // taps ("tapped about 25 times ... had to go out and come back in"), again and again. His phone's three reports each end
    // "no post drawn after the keyboard went down, list rebuilt", seconds before he found the box dead. Build 84 added three
    // things to how a room scrolls and repairs itself: looks for a blank when posts arrive and when the keyboard goes down
    // ("looks"), a drag on the posts taking the keyboard down (kosmos#9964, "drag"), and the pull back to the newest after
    // the person's own post ("pull"); and a line saying the room was rebuilt, with a Send button ("report").
    // Which of them kills the box is NOT established (it was not reproduced before this went in), so all four are off in
    // every build a person gets: a room scrolls, rebuilds and treats its keyboard as it did in build 83. Since kosmos#9983
    // a person's room is the new list (uikitRoomChosen), which reads "drag" too (ChatList.keyboardDismiss); the rest apply
    // to the old list, still drawn for the archive, and the way back under Settings > Diagnostics. Other build 84
    // work is untouched (the count a room sends when it is left, the text size setting). The code stays, each part behind
    // its name: KOSMOS_SAMPLE_ROOM_84=looks,drag,pull,report (a Debug build, sample rows only) turns the named parts on.
    // KOSMOS_SAMPLE_NOLOCK=1 (a Debug build): the room's list without its sideways lock, the control, as the chat's.
    static let sampleNoSideLock: Bool = {
        #if DEBUG
        return ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOLOCK"] == "1"
        #else
        return false
        #endif
    }()
    static func build84(_ part: String) -> Bool {
        #if DEBUG
        if RoomStore.sample, let on = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_84"] { return on.split(separator: ",").contains { $0.trimmingCharacters(in: .whitespaces) == part } }
        #endif
        return false
    }

    // kosmos#9644, a bounded stopgap (cause not established): the person posted a moment ago and has not scrolled since.
    private var ownSendFresh: Bool {
        guard RoomView.build84("pull") else { return false }   // off since build 85 (see build84)
        return Board.ownSendPullsToEnd(sinceSend: ownSend.map { Date().timeIntervalSince($0.at) }, scrolledSince: ownSend.map { $0.scrolls != personScrolls } ?? false,
                                visible: visible, searching: searchMode, archive: archiveShown != nil)
    }

    private var thread: some View {
        ScrollViewReader { proxy in
            let listAt = roomListEpoch   // kosmos#7957: an old list's rows and end, leaving after a rebuild, say nothing about the new one
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 6) {
                    // The top of the room: it leaving the screen after the first layout proves the jump to the newest
                    // row happened, even if the end marker was not reached (estimated row heights; ChatView's rule).
                    Color.clear.frame(height: 1)
                        .onDisappear { if listAt == roomListEpoch, !rows.isEmpty { settledAtBottom = true } }
                    if let arch = archiveShown {
                        archiveTop(arch, proxy)
                    } else if store.older[project.id]?.cursor != nil && !searchMode {
                        if store.olderFailed.contains(project.id) {
                            Button("We could not load earlier messages. Try again") { loadOlder(proxy) }
                                .font(.footnote).frame(maxWidth: .infinity, minHeight: 44)
                        } else {
                            HStack { Spacer(); SweepDots(label: "Loading", framesPerSecond: 15, stillWhenReduced: true); Spacer() }   // kosmos#8058: the simple dots, at the orb's rate inside the thread
                                .onAppear { olderShowing = true; if settledAtBottom { loadOlder(proxy) } }
                                .onDisappear { olderShowing = false }
                        }
                    }
                    // kosmos#7365 slice 3c: the start of the live part with messages archived: the board's boundary row.
                    if archiveShown == nil, store.rows[project.id] != nil,
                       Board.Archive.boundaryShown(olderCursor: store.older[project.id]?.cursor,
                                                   archivedCount: store.archivedCount[project.id] ?? 0, searching: searchMode) {
                        archiveBoundary.id("archiveBoundary")
                    }
                    // Review 1: with messages archived, an empty live part is not "nothing here yet" (the board's
                    // `rows || (archived ? '' : empty)`); an empty archive says so, as the board's.
                    if let arch = archiveShown {
                        if arch.rows.isEmpty {
                            Text(Board.Archive.nothing).font(.footnote).foregroundColor(Palette.secondary).frame(maxWidth: .infinity).padding(.top, 8)
                        }
                    } else if store.rows[project.id] != nil && rows.isEmpty && (store.archivedCount[project.id] ?? 0) == 0 { emptyRoom }
                    // On a read that could not read all of the room, what matches may be in the part it missed: the
                    // board's partial-read line there, not its no-match sentence (paintRoom on body.ok === false).
                    else if searching && shownRows.isEmpty && !rows.isEmpty {
                        if store.roomPartial.contains(project.id) {
                            Text(Board.roomPartialLine)
                                .font(.subheadline).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
                                .frame(maxWidth: .infinity).padding(.top, 60)
                                .onAppear { sayOnce(Board.roomPartialLine) }   // spoken, as the room speaks its no-match sentence
                        } else { noMatch }
                    }
                    ForEach(items) { item in itemView(item).id(item.id).accessibilityFocused($focusedPost, equals: item.id).modifier(RowTop(id: item.id, rows: rowTops))
                        .onAppear { if listAt == roomListEpoch { roomDrawn.insert(item.id); openCount.rows(empty: false) } }
                        .onDisappear { if listAt == roomListEpoch { roomDrawn.remove(item.id); if roomDrawn.isEmpty { openCount.rows(empty: true) } } } }
                    if archiveShown == nil { ForEach(store.pending[project.id] ?? []) { p in pendingView(p) } }   // review 1: the live room's only
                    if archiveShown == nil && store.roomFailed.contains(project.id) {
                        Text("We cannot read this room right now. What is shown may be behind.")
                            .font(.footnote).foregroundColor(Palette.secondary).frame(maxWidth: .infinity).padding(.top, 8)
                    }
                    Color.clear.frame(height: 1).id("bottom")
                        .onAppear {
                            atBottom = true; endShown = true
                            endShows &+= 1
                            let shows = endShows
                            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                                if endShown && endShows == shows {
                                    holdAtEnd = true
                                    ownSend = nil   // kosmos#9644 review 2: the room has reached the newest after a send, so any leaving from here is the person's
                                    #if DEBUG
                                    if RoomStore.sample { ChatView.trace("room: end held", ring: false) }   // kosmos#7645 review 6
                                    #endif
                                }
                            }
                            // The end of the room is really on screen: only now may the top ask for older pages (the
                            // spinner at the top has had its chance to leave the screen in the same layout).
                            if !settledAtBottom && !rows.isEmpty { DispatchQueue.main.async { settledAtBottom = true } }
                        }
                        .onDisappear {
                            guard listAt == roomListEpoch else { return }
                            atBottom = false; endShown = false; holdAtEnd = false; endShows &+= 1
                            #if DEBUG
                            // kosmos#7645 review 6: what clears holdAtEnd, so a will-show reading "at end false" can be traced to it.
                            if RoomStore.sample { ChatView.trace("room: end gone", ring: false) }
                            #endif
                        }
                }
                .padding(.horizontal, 12).padding(.vertical, 8)
                // kosmos#9644 (Josh on build 84, 12-05: an agent's post "popped up and over to the left where we lost the margin
                // and your avatar touched the side"): the chat's fault of kosmos#7420, every row moved left by the side margin,
                // on the one list that never got its lock. The list only scrolls up and down, so a sideways offset is put back.
                // Only under the room's id anchor (iOS 26 and later, his phone's): the lock writes the offset at once, which
                // below iOS 26 could stop one of the room's animated scrolls partway. Below it the room is as it was.
                .background(SideScrollLock(off: RoomView.sampleNoSideLock || !RoomView.idAnchor))
                // kosmos#7654 part 2: the DM's keyboard hold (kosmos#7609/#7645): with the anchor holding the bottom edge, a reader
                // higher up lost their row off the top when the keyboard came up. Put back, then the anchor lets go of a row id.
                .background(KeyboardHold(hold: visible && !holdAtEnd && !searchMode, above: store.older[project.id]?.count ?? 0, moves: "\(endJumps)|\(appMoves)|\(searchMode)", rows: rowTops) {
                    if RoomView.idAnchor, Board.letGoAfterPutBack(roomPosition), roomPosition != "bottom" { roomPosition = nil; ChatView.trace("room keyboard hold: anchor let go") }
                } onRowLost: { id, f in
                    // kosmos#7654 part 2: the anchor let go first, so the scroll position does not pull it elsewhere.
                    if RoomView.idAnchor { roomPosition = nil }
                    DispatchQueue.main.async { proxy.scrollTo(id, anchor: UnitPoint(x: 0.5, y: f)); ChatView.trace("room keyboard hold: placed by id"); roomBlankLook(proxy, own: true) }   // review 3: own, so it never waits (as on main). The limit of two is shared with the added looks on purpose: a reset here could loop if a rebuild lost the row again
                })
                .modifier(PositionTargets(on: RoomView.idAnchor))   // kosmos#7654 part 2
                .modifier(ContentSpace())   // kosmos#7654 part 2
            }
            .kosmosTopFade(ground: Palette.chatGround)   // kosmos#7346: rows fade under the solid top bar; the lines above the room stay clear
            .modifier(PositionById(on: RoomView.idAnchor, id: $roomPosition))   // kosmos#7654 part 2
            .id(roomListEpoch)   // kosmos#7957: a new epoch is a new list (roomBlankLook)
            // kosmos#9964: a drag on the posts takes the keyboard down, as in a chat with one agent. The drag is the person's
            // own scroll, so it can leave them off the newest; new posts follow again once they are back at the end, as after any scroll.
            .scrollDismissesKeyboard(RoomView.build84("drag") ? .interactively : .automatic)   // off since build 85 (see build84): as build 83, which set nothing here
            #if DEBUG
            // kosmos#7690: which row the id anchor holds, so a jump can be read against it. Sample rows only.
            .onChange(of: roomPosition) { now in if RoomStore.sample { ChatView.trace("room anchor \(now ?? "none")") } }
            // kosmos#7645 review 2: where each room launch starts in the shared trace file, as the chat's "chat shown" and
            // "chat back" (review 3). These two stay out of the diagnostic ring.
            .onAppear {
                guard RoomStore.sample else { return }
                if !sampleShownOnce { sampleShownOnce = true; ChatView.trace("room shown", ring: false) } else { ChatView.trace("room back", ring: false) }
            }
            // kosmos#7645, KOSMOS_SAMPLE_ROOM_SCROLLUP=<n> (with the room samples): 3 s after opening, the n-th row from the
            // end leaves the end, as a reader scrolled up would (nothing in the simulator can drag here; on iOS 26 and later the id
            // anchor holds it at the BOTTOM of the screen, earlier ones put it at the top), then a marker
            // shows once the room has read where the reader is (ChatView's KOSMOS_SAMPLE_SCROLLUP).
            .onAppear {
                guard RoomStore.sample, let up = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_SCROLLUP"].flatMap(Int.init), up > 0 else { return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                    // kosmos#7654: as a person's scroll would, it ends goEnd's retries (a programmatic scroll reports no scroll phase).
                    if items.count > up { endJumps &+= 1; if RoomView.idAnchor { roomPosition = items[items.count - up].id } else { proxy.scrollTo(items[items.count - up].id, anchor: .top) } }   // kosmos#7654 part 2: with the id anchor a scrollTo alone would not move it (as the DM sample)
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 3.6) { sampleScrollRested = true }
            }
            .overlay(alignment: .bottomTrailing) {
                if sampleScrollRested {
                    Color.clear.frame(width: 1, height: 1)
                        .allowsHitTesting(false)
                        .accessibilityElement().accessibilityLabel("sample scroll rested").accessibilityIdentifier("sample-scroll-rested")
                }
            }
            // kosmos#9644: the list has been rebuilt at least once in this showing (roomDiagDone, set by roomBlankLook's first
            // rebuild and cleared when a showing starts), so a UI test can tell "drew by itself" from "drew after a repair"
            // (RoomSlowArrivalUITests). Sample rows only.
            .overlay(alignment: .bottomLeading) {
                if RoomStore.sample, roomDiagDone {
                    Color.clear.frame(width: 1, height: 1)
                        .allowsHitTesting(false)
                        .accessibilityElement().accessibilityLabel("sample room rebuilt").accessibilityIdentifier("sample-room-rebuilt")
                }
            }
            #endif
            // kosmos#8053: the dots read the state and write none of it; Try again, on a tap, is the one write.
            .modifier(BlankListRing(isBlank: {
                roomDrawn.isEmpty && !roomScrolling && !roomHeld && Board.listBlank(rows: items.count, drawn: roomDrawn.count, endShowing: endShown,
                                                                       sending: !(store.pending[project.id] ?? []).isEmpty, visible: visible, searching: searchMode)
            }, tryAgain: {
                roomRebuilds = 0
                roomBlankLook(proxy, after: 0, why: "Try again", own: true)   // the person's tap is never stood down
            }))
            .modifier(PersonScroll(scrolling: $roomScrolling) {})
            .onChange(of: roomScrolling) { s in if s { endJumps &+= 1; personScrolls &+= 1 } }   // kosmos#7654: the person's scroll ends the opening retries (and, kosmos#9644, an own send's pull to the newest)
            // kosmos#9644: the posts arrived, so one look once the opening has settled (Board.roomArrivalLook, past the opening
            // retries): a room that drew them does nothing (roomBlankLook's guards), one left blank rebuilds itself then, where
            // it used to wait 10 s for a tap on Try again.
            .onChange(of: rows.isEmpty) { empty in
                guard !empty else { return }
                openCount.messagesArrived(rowsDrawn: !roomDrawn.isEmpty)   // kosmos#9644: a slow load is not a blank
                roomArrivedAt = Date()
                if !sampleNoLook { roomBlankLook(proxy, after: Board.roomArrivalLook, why: "the posts arrived") }
            }
            .onChange(of: rows.last?.id) { _ in
                if rowsPart != (archiveShown != nil) { rowsPart = archiveShown != nil; return }   // the archive's handler places the reader
                // kosmos#9644: a report from a room on a far computer (12-04) showed it blank again within a minute while posts
                // were arriving. The cause is not established and was not reproduced; each new newest post asks for the same
                // look in case it is one. During the opening the look itself waits it out (roomBlankLook, review 2).
                if !sampleNoLook { roomBlankLook(proxy, why: "a post arrived") }
                if atBottom { ownSend = nil }   // kosmos#9644 review 2: at the newest when a post lands, an own send's pull is over
                if !settledAtBottom {
                    // The first page: straight to the newest row, then the top may ask for older ones. A page that fits
                    // on one screen moves neither marker, so settle here when the end is already showing.
                    goEnd(proxy)
                    DispatchQueue.main.async { if atBottom && !rows.isEmpty { settledAtBottom = true } }
                } else if atBottom && !searching {
                    // Not while searching: a new post may not even be among what matched (the board's convPause).
                    toEnd(proxy)
                }
                // kosmos#9644, a bounded stopgap (cause not established): the one move at the send can land short, and then
                // atBottom is false when the post is confirmed seconds later. Any new newest post inside the window counts,
                // and only while the room has not reached the newest since the send (ownSend is cleared when it has).
                else if ownSendFresh { ChatView.trace("room: a post arrived after an own send, back to the newest"); toEnd(proxy, animated: false) }
            }
            // kosmos#7080 review 4: the working line sits below the thread, so its coming, going or growing changes the
            // thread's height; a reader at the end stays at the end (the board's holdFloorOnResize, #1037). Read before
            // the layout moves the end marker, scrolled once it has. Animated before iOS 26 (#7654 part 2: from iOS 26 toEnd moves the
            // id anchor, which does not animate), as the new-row scroll above is: a reply
            // usually lands in the same update that takes its writer off the line (review 5: a plain scroll cut it short).
            .onChange(of: Board.workingLine(workingNow)) { _ in
                if atBottom && settledAtBottom && !searching { DispatchQueue.main.async { toEnd(proxy) } }
            }
            // kosmos#7101: a reply's header goes to the post it answers, centred, flashing for the board's 1.8 s, with
            // VoiceOver's focus on it (the board's #3745: row.focus()). Still, with Reduce Motion (the board's
            // prefers-reduced-motion branch).
            .onChange(of: jumpTo) { id in
                guard let id else { return }
                jumpTo = nil
                replyJump(id) { toRow(proxy, id, anchor: .center, animated: !reduceMotion) }
            }
            // The person's own post always shows: pressing Post is asking to see it.
            .onChange(of: store.pending[project.id]?.count ?? 0) { n in
                if n > pendingCount {   // a new post only
                    toEnd(proxy)
                    // kosmos#9644, a bounded stopgap (cause not established): that one move can land short, so two more looks,
                    // each only while the person has not scrolled since (ownSendFresh) and the end is not showing. Only where
                    // a person's scroll is seen (iOS 18 and later, PersonScroll): below that nothing could end the pull.
                    // Review 2: the pull lasts only until the room has reached the newest once (a look finding it there, a post
                    // landing with it there, or the end marker held on screen for its 0.1 s, which a 20 ms flash of it is not);
                    // a leaving after that is the person's, by a finger or not. After the second look it stays armed only for
                    // a new newest post, up to Board.ownSendWindow. What remains: a status-bar tap or an assistive scroll in the
                    // first moments after posting, before the room has reached the newest, is still pulled back once.
                    if ChatView.followsScrollPhase, RoomView.build84("pull") {   // off since build 85 (see build84): nothing is remembered or timed
                        ownSend = (Date(), personScrolls)
                        for look in [0.6, 1.5] {
                            DispatchQueue.main.asyncAfter(deadline: .now() + look) {
                                if atBottom { ownSend = nil } else if ownSendFresh { ChatView.trace("room: own send, back to the newest"); toEnd(proxy, animated: false) }
                            }
                        }
                    }
                }
                pendingCount = n
            }
            // The first scroll has happened and the top is already showing (a room shorter than the screen).
            .onChange(of: settledAtBottom) { done in
                guard done && olderShowing else { return }
                if archiveShown != nil { loadArchiveOlder(proxy) } else { loadOlder(proxy) }   // review 2: the part on screen
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
                // kosmos#9955: the blank look skipped a squeezed list, so it looks again once the squeeze has ended and the list laid out.
                let before = roomSqueezed; roomKeyboardUp = false
                roomSqueezeChanged(from: before)
            }
            // kosmos#9955: a squeeze ended (the keyboard went down, or the list grew back): one look at a room with no post drawn.
            .onChange(of: roomSqueezeEnded) { _ in openCount.squeezeEnded(); roomLookAfterSqueeze(proxy, tries: 0) }
            // kosmos#7654 (iOS 27, measured 10-31): a reader at the newest post stays there when the keyboard comes up,
            // as the DM's keepNewestInView: read before the keyboard shrinks the room (holdAtEnd, which iOS 26's ~20 ms end-marker
            // flash does not set), acted on once it is up. Not animated under the anchor, as the DM.
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { n in
                keepNewestOnKeyboard = visible && holdAtEnd && !searchMode
                let before = roomSqueezed; roomKeyboardUp = ChatView.keyboardCover(n) > 0   // kosmos#9955, as the chat reads it
                roomSqueezeChanged(from: before)   // a frame that now covers nothing ends it too
                #if DEBUG
                // kosmos#7645 review 4: what decided it, so a lost newest post can be read from the trace (the Debug file only:
                // ring false keeps it out of the shareable diagnostic, where it would push a scroll event out, review 5).
                ChatView.trace("room: keyboard will-show, keep newest \(keepNewestOnKeyboard) (visible \(visible), at end \(holdAtEnd), search \(searchMode))", ring: false)
                #endif
            }
            // kosmos#8045: the tray rising with no keyboard, as the chat's: a reader at the newest post stays there.
            .onChange(of: trayOpen) { open in
                guard open, !trayFromKeyboard, visible, holdAtEnd, !searchMode else { return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                    // Read before the list shrank (as the keyboard's keepNewestOnKeyboard): the shrink itself can take the end marker off.
                    guard trayOpen, visible, !roomScrolling else { return }   // a reader's scroll is never moved
                    if RoomView.idAnchor { appMoves &+= 1; proxy.scrollTo("bottom", anchor: .bottom); roomPosition = "bottom" } else { toEnd(proxy) }
                }
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
                guard keepNewestOnKeyboard, visible else { return }
                keepNewestOnKeyboard = false
                ChatView.trace("room: keyboard shown, to the newest")
                if RoomView.idAnchor { appMoves &+= 1; proxy.scrollTo("bottom", anchor: .bottom); roomPosition = "bottom" } else { toEnd(proxy) }
            }
            // The magnifier opened the row over a reader at the newest post: back there once the keyboard is up too (the
            // chat's keepNewestInView does this there).
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
                // Once, for the open: a reader who scrolls up afterwards is not pulled back by a later keyboard.
                if visible && searchFocused && openedAtNewest && !searching {
                    openedAtNewest = false
                    toEnd(proxy)
                }
            }
            // kosmos#9644 review 2 (kosmos#7420: a chat's list blanked as its keyboard went down, its bottom inset falling by the
            // keyboard's height, and the chat looks at its list then): the room's keyboard now leaves on a drag (kosmos#9964),
            // so the same look here. It does nothing for a room with a post drawn, or under a finger. (A sample run only since build 85.)
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidHideNotification)) { _ in
                guard !sampleNoLook else { return }   // off since build 85 (see build84): every report from Josh's phone ended with this look's rebuild
                if visible { roomBlankLook(proxy, why: "the keyboard went down") }
            }
            // The magnifier opened the row over a reader at the newest post: back there once the row is in.
            .onReceive(NotificationCenter.default.publisher(for: .roomScrollToEnd)) { note in
                guard visible, note.object as? String == project.id else { return }
                toEnd(proxy)
            }
            // Putting away a search that filtered is reading at the newest post again. Until that scroll settles, the top
            // the short room left on screen is not a reader asking for older posts (as on opening): the end marker or the
            // top leaving settles it; a room too short to move either settles a second later.
            .onChange(of: searchMode) { now in
                guard !now && filteredInMode else { return }
                filteredInMode = false
                guard visible else { return }
                clears += 1
                let clear = clears
                settledAtBottom = false
                toEnd(proxy, animated: false)
                DispatchQueue.main.async { if !searchMode && visible && clears == clear { toEnd(proxy) } }
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                    if !searchMode && visible && clears == clear && !settledAtBottom && !rows.isEmpty { settledAtBottom = true }
                }
            }
            // kosmos#7365 slice 3c: the archive's first page in: at its newest message, and the top asks for earlier pages
            // only once that scroll has settled, as on opening the room (review 1). Back: the reader is put back at the
            // boundary row they left from, as the board's PJ_ARCH.anchor. A failed open never moved them.
            .onChange(of: archiveShown != nil) { shown in
                if shown {
                    endJumps &+= 1   // kosmos#7654: the opening retries end when the archive shows
                    archiveWasShown = true
                    settledAtBottom = false
                    toEnd(proxy, animated: false)
                    DispatchQueue.main.async { toEnd(proxy, animated: false) }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if archiveShown != nil && !settledAtBottom { settledAtBottom = true } }
                    archiveBackFocused = true
                } else if archiveWasShown {
                    archiveWasShown = false
                    // The boundary row, when it is still drawn; else the newest post (an Undo on the computer took it).
                    let back = Board.Archive.boundaryShown(olderCursor: store.older[project.id]?.cursor,
                                                           archivedCount: store.archivedCount[project.id] ?? 0, searching: searchMode)
                    DispatchQueue.main.async { if back { toRow(proxy, "archiveBoundary", anchor: .top, animated: false) } else { toEnd(proxy, animated: false) } }
                }
            }
            .onAppear {
                goEnd(proxy)
                // kosmos#9644 review 3: a room opened again with its posts already held has no arrival, so its look is asked here.
                // Should this run again for a rebuilt list, the limit of two rebuilds bounds it, as any look.
                if !rows.isEmpty && !sampleNoLook { roomBlankLook(proxy, after: Board.roomArrivalLook, why: "the room opened") }
                // kosmos#9644 review 12: opened from the new list, this list is built with the archive already showing, so its
                // own archive handler never runs: the archive's two end moves are made here, as that handler makes them.
                if roomUIKit && archiveShown != nil {
                    endJumps &+= 1
                    toEnd(proxy, animated: false)
                    DispatchQueue.main.async { toEnd(proxy, animated: false) }
                }
                // A room opened again with its rows already read: the last row will not change, so settle here.
                // (settled by the end of the room appearing, above)
            }
        }
    }

    // kosmos#7654: on iOS 26 one jump to the end of a long room fell short (rows above have estimated heights), so the
    // opening jump is repeated at each of endRetries while the room is on screen and neither search nor the archive is
    // showing (RoomOpensAtNewestUITests). Not gated on atBottom: it starts true before the end marker is ever drawn.
    // kosmos#7654 round 3 (CI, 10-30): on CI's slower runner the rows above were still being measured after half a second
    // (the same runner took 1.3 s from will-show to did-show, #7645), and the 220-post room stopped short. Where the person's
    // scroll can cancel the retries (iOS 18 and later, PersonScroll), they run to 2.3 s; below that they stop at 0.5 s (main made
    // one jump: there this adds a half-second window with no cancel). Held back while the person scrolls; ended by a newer
    // goEnd, a reply jump, loadOlder, the archive showing or the person's scroll (endJumps).
    // #7654 part 2: from iOS 26 (RoomView.idAnchor) goEnd sets the id anchor and makes none of these retries; everything above
    // describes iOS 16 to 25 (and iOS 26 and later with the id anchor switched off, KOSMOS_SAMPLE_NOPOSID, Debug).
    static let endRetries: [Double] = ChatView.followsScrollPhase ? [0.05, 0.15, 0.3, 0.5, 0.8, 1.2, 1.7, 2.3] : [0.05, 0.15, 0.3, 0.5]
    // kosmos#7101: a reply's header goes to the post it answers, centred, flashing for the board's 1.8 s, with VoiceOver's
    // focus on it. kosmos#9644: shared by both lists; go() moves the list that is showing. On the new list the focus move
    // may do nothing (the binding sits in a hosted cell); reasoned, not measured, and left to a follow-up card.
    private func replyJump(_ id: String, go: () -> Void) {
        ownSend = nil   // kosmos#9644: a reply jump is the person's move too (it reports no scroll), so a send's pull ends
        endJumps &+= 1   // kosmos#7654: cancels goEnd's pending retries
        // kosmos#7096: an original the search hides is not gone to; the room says so (the board's
        // PJ_HIDDEN_BY_SEARCH, said only for a post the room holds: one not loaded keeps the jump's own behaviour).
        if Board.roomJumpHidden(id, shown: shownRows, all: rows, searching: searching) {
            hiddenBySearch = true
            sentWhileSearching = false
            Self.say(Board.roomHiddenBySearch)
            return
        }
        go()
        // A repeat jump to the post still flashing starts the flash over, as the board's class removed and added
        // again (review 4): only the latest jump's timer clears it.
        flashToken += 1
        let token = flashToken
        if flashed == id { flashed = nil; DispatchQueue.main.async { if flashToken == token { flashed = id } } } else { flashed = id }
        // VoiceOver's focus once the post exists and has arrived (a lazy row far up is made by the scroll), and
        // cleared first so a second jump to the same post still moves it (review 1).
        focusedPost = nil
        DispatchQueue.main.asyncAfter(deadline: .now() + (reduceMotion ? 0.05 : 0.4)) { focusedPost = id }
        DispatchQueue.main.asyncAfter(deadline: .now() + Board.replyJumpFlash) { if flashToken == token { flashed = nil } }
    }

    private func goEnd(_ proxy: ScrollViewProxy) {
        endJumps &+= 1
        // kosmos#7654 part 2: under the id anchor, go to the end the DM's way (goNewest): set the anchor to the end
        // marker, through nil so a repeat is seen, and no position retries to fight it.
        if RoomView.idAnchor {
            if roomPosition == "bottom" { roomPosition = nil; let m = appMoves; DispatchQueue.main.async { if roomPosition == nil && appMoves == m { roomPosition = "bottom" } } } else { roomPosition = "bottom" }
            return
        }
        proxy.scrollTo("bottom", anchor: .bottom)
        // A person already scrolling gets the one jump, as before this change, and no retries (no new touch would cancel them).
        if roomScrolling { return }
        let jump = endJumps
        for at in Self.endRetries {
            DispatchQueue.main.asyncAfter(deadline: .now() + at * Self.sampleRetryScale) {
                if jump == endJumps && visible && !searchMode && archiveShown == nil && !roomScrolling { proxy.scrollTo("bottom", anchor: .bottom) }
            }
        }
    }
    // Review 2 (NIT 1): the queued re-set to the end checks appMoves, so a toRow in that one turn is not undone by it.
    // kosmos#7654 part 2: under the id anchor the room moves the anchor, as the DM's goNewest does; a jump by
    // position alone is undone by the anchor (measured with the debug scroll-up). Before iOS 26 the room scrolls as before.
    private func toEnd(_ proxy: ScrollViewProxy, animated: Bool = true) {
        appMoves &+= 1
        if RoomView.idAnchor {
            if roomPosition == "bottom" { roomPosition = nil; let m = appMoves; DispatchQueue.main.async { if roomPosition == nil && appMoves == m { roomPosition = "bottom" } } } else { roomPosition = "bottom" }
            return
        }
        if animated { withAnimation { proxy.scrollTo("bottom", anchor: .bottom) } } else { proxy.scrollTo("bottom", anchor: .bottom) }
    }
    // To one row: the anchor let go first, so the scroll position does not pull the list back to the row it held.
    private func toRow(_ proxy: ScrollViewProxy, _ id: String, anchor: UnitPoint, animated: Bool) {
        appMoves &+= 1
        let go = { if animated { withAnimation { proxy.scrollTo(id, anchor: anchor) } } else { proxy.scrollTo(id, anchor: anchor) } }
        if RoomView.idAnchor { roomPosition = nil; DispatchQueue.main.async { go() } } else { go() }
    }

    #if DEBUG
    // Once a launch, so coming back to the room in a screenshot run shows it as a person would.
    static var sampleSearched = false
    #endif
    // kosmos#7654: KOSMOS_SAMPLE_ROOM_RETRYSCALE=<x> (Debug) stretches the opening retries x times, so a UI check can scroll
    // inside them (XCUITest finds the list too late for the real 2.3 s); 1 everywhere else.
    #if DEBUG
    static let sampleRetryScale: Double = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_RETRYSCALE"].flatMap(Double.init) ?? 1
    #else
    static let sampleRetryScale: Double = 1
    #endif

    // kosmos#7096: the search row, as the chat's (#7089).
    private var searchBar: some View {
        HStack(spacing: 8) {
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass").font(.system(size: 15)).foregroundColor(Palette.secondary)
                    .accessibilityHidden(true)
                TextField("", text: $query, prompt: Text("Search").foregroundColor(Palette.secondary))
                    .focused($searchFocused)
                    .accessibilityLabel("Search this conversation")
                    .font(.body)
                    .foregroundColor(Palette.primary)
                    .submitLabel(.search)
                    .autocorrectionDisabled()
                if !query.isEmpty {
                    Button { closeSearch() } label: {
                        Image(systemName: "xmark.circle.fill").font(.system(size: 17)).foregroundColor(Palette.secondary)
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Clear the search")
                }
            }
            .padding(.leading, 12)
            .frame(minHeight: 44)
            .background(Palette.card)
            .clipShape(RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(Palette.separator, lineWidth: 0.5))
            // The 44 pt frame inside the label, so it is the tap area too (outside it only sized the slot, #7117).
            Button { closeSearch() } label: {
                Text("Cancel").font(.body).fixedSize().foregroundColor(Palette.primary)
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 6)
    }
    private func sayOnce(_ words: String) {
        guard !spokeEmpty else { return }
        spokeEmpty = true
        Self.say(words)
    }
    private func closeSearch() {
        searchFocused = false
        putSearchAway()
    }
    // The row goes, emptied. A search that filtered then goes to the newest post (onChange(of: searchMode)); one that
    // never did leaves the reader where they are.
    private func putSearchAway() {
        spokeEmpty = false
        // Before the words go: the older-page spinner comes back as the row goes, and it must not take the short room's
        // top for a reader asking for older posts (onChange(of: searchMode) settles it again).
        if filteredInMode { settledAtBottom = false }
        query = ""
        searchOpen = false
        openedAtNewest = false
        UIAccessibility.post(notification: .layoutChanged, argument: nil)
    }
    // Spoken as it appears: the field keeps VoiceOver's focus, so nothing else says the room went empty (the board's
    // room search announces it on the way into no match, not on every key).
    private var noMatch: some View {
        Text(Board.chatNoMatch(query)).font(.subheadline).foregroundColor(Palette.secondary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(.top, 60)
            .onAppear { sayOnce(Board.chatNoMatch(query)) }
    }

    private var emptyRoom: some View {
        Text(Board.emptyRoomLine(project))
            .font(.footnote).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
            .frame(maxWidth: .infinity).padding(.top, 24).padding(.horizontal, 16)
    }

    // kosmos#9644 (Josh 12-05 07:21, a picture with no small preview): in a Debug sample run only, a mark beside a post
    // whose files hold a small picture, outside the bubble's one combined element (which hides its file cards), so a UI
    // check can see the preview arrived. Nothing in any other build.
    @ViewBuilder private func samplePictureMark(_ row: Board.RoomRow) -> some View {
        #if DEBUG
        if RoomStore.sample, row.attachments.contains(where: { client.thumbnails[$0.id] != nil }) {
            Color.clear.frame(width: 1, height: 1)
                .accessibilityElement().accessibilityLabel("small picture shown").accessibilityIdentifier("room-picture-shown")
        }
        #endif
    }

    @ViewBuilder private func itemView(_ item: Board.RoomItem) -> some View {
        switch item.kind {
        case .day(let label):
            Text(label).font(.caption.weight(.semibold)).foregroundColor(Palette.secondary).frame(maxWidth: .infinity).padding(.vertical, 6)
        case let .row(row, first, last):
            if row.kind == .kosmos {
                VStack(spacing: 2) {
                    Text(row.text).font(.footnote).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                    if Board.addMemberShown(row, members: liveMembers, live: Set(client.agents.map(\.session))) {
                        addMemberButton(row)
                    }
                }
                .frame(maxWidth: .infinity).padding(.horizontal, 24).padding(.vertical, 4)
            } else {
                // kosmos#9424 review 1: the other answered posts loaded here, found once per bubble.
                let alsoLoaded: [Board.RoomRow] = row.alsoAnswers.isEmpty ? [] : row.alsoAnswers.compactMap { id in rows.first { $0.id == id && $0.kind != .kosmos } }
                RoomBubble(row: row, first: first, last: last, name: displayName(row), picture: store.picture(row.from),
                           // A post or an outside message, never a Kosmos line (a reply answers a post; review 1).
                           replied: row.replyTo.flatMap { id in rows.first { $0.id == id && $0.kind != .kosmos } },
                           alsoReplied: alsoLoaded,
                           alsoAway: row.alsoAnswers.count - alsoLoaded.count,
                           jumpAlso: { id in jumpTo = id },
                           // kosmos#11180: the earlier post this one corrects, when loaded here, and whether the later
                           // post that replaced this one is; both jump through jumpAlso, as the page's buttons do.
                           corrected: row.corrects.flatMap { id in rows.first { $0.id == id && $0.kind == .post } },
                           replacedLoaded: row.replacedBy.map { id in rows.contains { $0.id == id && $0.kind == .post } } ?? false,
                           // Only once the whole room is loaded can an original be said to be gone; before that it may
                           // simply be on an older page.
                           roomComplete: (archiveShown.map { $0.older.cursor } ?? store.older[project.id]?.cursor) == nil,
                           // Review 1: the start of the live part reached with messages archived (the board's words).
                           mayBeArchived: archiveShown == nil && (store.archivedCount[project.id] ?? 0) > 0 && !searching,
                           nameOf: { displayName($0) },
                           react: { emoji in Task { await store.react(emoji, to: row, in: project.id) } },
                           reply: {
                               replying = row
                               let next = Board.replyMention(draft: draft, from: row.byPerson ? nil : row.from, previous: replyMention)
                               draft = next.text
                               replyMention = next.mention
                               typing = true
                           },
                           openAgent: { if let a = store.agent(row.from) { chatAgent = a } },
                           jump: { if let id = row.replyTo { jumpTo = id } },
                           delete: { Task { _ = await store.delete(row, in: project.id) } },
                           report: {
                               Task {
                                   let made = await store.report(row, in: project.id, projectName: project.name)
                                   guard let url = made.url else { return }
                                   openURL(url) { took in if !took { store.reportNotSent(made.body, in: project.id) } }
                               }
                           },
                           block: { Task { await store.block(row, in: project.id) } },
                           pin: Board.roomPinPostOk(row.id) ? { pinPost(row) } : nil,   // kosmos#11129: only a post the server has numbered
                           flashing: flashed == row.id,
                           mentionNames: row.mentioned.compactMap { store.names[$0] },
                           thumbnails: client.thumbnails, gifs: client.gifPictures, gifShapes: client.gifShapes, fileStates: fileStates, openFile: openFile,
                           previewImage: row.preview?.image.flatMap { client.previewImages[$0] })
                    .modifier(ArchivedBubble(on: archiveShown != nil))
                    .padding(.top, first ? 6 : 0)
                    .task { for f in row.attachments { await client.loadThumbnail(f) } }
                    .overlay(alignment: .topLeading) { samplePictureMark(row) }
                    // kosmos#7864 slice 2: the preview's picture; runs again when it is dropped (the chat's previewTaskKey).
                    .task(id: client.previewTaskKey(row.preview)) {
                        if let p = row.preview { await client.loadPreviewImage(p) }
                    }
            }
        }
    }

    // kosmos#7111: the room's members as the project list now has them (the list follows the status poll while a room is
    // open), so an Add goes away once the agent is a member.
    private var liveMembers: [String] { project.members.map(\.session) }   // `project` reads the live list
    // Rows whose Add is in the air (it waits, as the board's disabled button), and the sentence a refused one earned.
    @State private var adding: Set<String> = []
    @State private var addFailed: [String: String] = [:]
    private func addMemberButton(_ row: Board.RoomRow) -> some View {
        let agent = row.refusal?.key ?? ""
        let name = store.names[agent] ?? row.refusal?.who ?? agent
        return VStack(spacing: 2) {
            // On its own line under the sentence, at the size of the room notice's buttons (the board's pj-refused-act).
            Button {
                guard !adding.contains(row.id) else { return }
                adding.insert(row.id); addFailed[row.id] = nil
                Task {
                    let outcome = await store.addMember(agent, to: project.id)
                    adding.remove(row.id)
                    switch outcome {
                    case .added:
                        // Said and focused only if the room is still on screen (the board's PJ_CURRENT check).
                        guard visible else { return }
                        Self.say(Board.addedMemberLine(name))
                        composerFocused = true
                    case let .refused(why):
                        addFailed[row.id] = why
                        if visible { Self.say(why) }   // heard as well as seen (the board's role=status; review 1)
                    case .dropped: break
                    }
                }
            } label: {
                Text(Board.addMemberLabel(name)).font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12).frame(minHeight: 44).contentShape(Rectangle())
                    .background(Capsule().fill(Palette.card))
                    .overlay(Capsule().stroke(Palette.separator))
            }
            .buttonStyle(.plain)
            .disabled(adding.contains(row.id))
            if let why = addFailed[row.id] {
                Text(why).font(.footnote).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func displayName(_ row: Board.RoomRow) -> String {
        if row.byPerson { return "You" }
        // An outside sender is never mapped to a local agent's name (the board's pjRoomRow, #3851); kosmos#10515: its name
        // is externalWho's, as the board's xWho.
        if row.kind == .external { return Board.externalWho(row).who }
        return row.from.map { store.names[$0] ?? $0 } ?? "Kosmos"
    }

    private func pendingView(_ p: RoomStore.Pending) -> some View {
        VStack(alignment: .trailing, spacing: 4) {
            BubbleText(text: p.text, mine: true, tail: true, widthShare: CGFloat(Board.bubbleShare), faded: true, room: true)
            Text(p.line ?? "Sending…").font(.caption2).foregroundColor(p.line == nil ? Palette.tertiary : Palette.dangerWord)
            if p.line != nil {
                Button("Delete") { store.discard(p.id, in: project.id) }.font(.caption2).frame(minHeight: 44)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
    }

    // Words to post: not empty, and not only the @name Reply put there. Files alone count, as their names (kosmos#7093,
    // the board's pjPostSend), once none is still on its way, so a post never leaves one behind.
    private var postWords: String { Board.roomPostWords(draft, files: attachedHere, replyMention: replyMention) }
    // Not before the room's first read: with nothing read, an older post with the same words could settle it.
    // kosmos#7268 review 4: not while dictating or while its last words land; stop first, then post. Read from the same
    // rule that says why (roomPostBlocked), so a Send that cannot post always has a reason to show.
    private var canPost: Bool { !postWords.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && postBlocked == nil }
    private var postBlocked: String? {
        Board.roomPostBlocked(words: postWords, mentionOnly: Board.isOnlyMention(postWords, mention: replyMention),
                              read: store.rows[project.id] != nil, files: attachedHere.count, uploading: uploadingHere,
                              dictating: dictation.busy, finishing: dictation.finishing,
                              warned: Board.phoneFileWarned(warnedText: phoneWarned, text: postWords))
    }

    // MARK: Adding files (kosmos#7093: the board's + on the room's composer, through the chat's upload, #7071)

    @State private var photoPicks: [PhotosPickerItem] = []
    @State private var showPhotos = false
    @State private var previewing: OpenPicture?   // kosmos#7944: the waiting picture opened from its chip
    @State private var showFiles = false
    @State private var showCamera = false   // kosmos#7596
    // The account or computer the camera was opened under: a photo taken across a switch is never sent under the new one
    // (client.attach's epoch), however long the camera was open; it is dropped without a line, as a pick would be.
    @State private var cameraEpoch = 0
    private var attachKey: String { Board.roomAttachKey(project.id) }
    private var attachedHere: [Board.Attached] { client.attached[attachKey] ?? [] }
    private var uploadingHere: Int { client.uploading[attachKey] ?? 0 }
    private var countedFiles: Int {
        Board.roomFilesCounted(waiting: attachedHere.count, uploading: uploadingHere, inAir: store.filesInAir(project.id))
    }
    private var atFileLimit: Bool { countedFiles >= Board.maxFiles }

    // kosmos#8045: the + opens recent photos at once (AttachMenu.swift), as in a chat.
    private var addButton: some View {
        // The board's own label for its + (#pj-attach).
        AttachPlusButton(open: trayOpen && !typing, label: "Add a file to this conversation",
                         hint: atFileLimit ? Board.uploadRefusal(size: nil, waiting: Board.maxFiles) ?? "" : "") {
            if trayOpen && !typing { closeTray() } else { openTray() }
        }
        // kosmos#7944: a waiting picture, tapped. Presented from the + (always there), not from the chips, which go
        // when the last file does (review 3): the sheet and its closing rule must outlive the row.
        .sheet(item: $previewing) { open in Group {
            // The picture as it was when tapped (review 5): Remove takes the file off at once, and the sheet keeps
            // showing it while it slides away rather than going blank.
            AttachedPreview(name: open.name, preview: open.picture.large, caption: open.caption,
                            setCaption: { client.caption($0, on: open.id, for: attachKey) }, remove: {
                client.unattach(open.id, for: attachKey)
                RoomView.say("Removed \(open.name)")
            }, mark: { data in   // kosmos#10471: as the chat's
                let epoch = client.chatEpoch
                client.attachLine[attachKey] = nil
                Task { await store.attach(.photo(load: { (Board.markedName(open.name), data) }), epoch: epoch, to: project.id, marks: open.id) }
                RoomView.say("Adding a marked copy of \(open.name)")
            }, offerMark: Board.offersMark(name: open.name, atFileLimit: atFileLimit))
        }.appTextSize() }
        // It closes if its file leaves the composer while it is open (sent, or another account or computer).
        .onChange(of: previewing.map { client.attachedPreviews[$0.id] != nil } ?? true) { still in
            if !still { previewing = nil }
        }
    }

    private var chips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            // Bottom-aligned (kosmos#7944 review 4): a picture's square is taller than a name chip, by the room its x needs.
            HStack(alignment: .bottom, spacing: 6) {
                if uploadingHere > 0 {
                    HStack(spacing: 6) {
                        HStack(spacing: 6) {
                            SweepDots(size: 16)   // kosmos#8058: a small wait has the simple dots; unlabelled, as the text beside it says what is loading
                            Text(uploadingHere == 1 ? "Adding a file\u{2026}" : "Adding \(uploadingHere) files\u{2026}")
                                .font(.footnote).foregroundColor(Palette.secondary)
                        }
                        .accessibilityElement(children: .combine)
                        // kosmos#7682: a way out of an add that hangs, as in an agent's chat.
                        Button {
                            client.cancelAdding(for: attachKey)
                            Self.say("Stopped adding")
                        } label: {
                            Image(systemName: "xmark.circle.fill").font(.system(size: 15)).foregroundColor(Palette.secondary)
                                .frame(width: 44, height: 44).contentShape(Rectangle()).padding(-12)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(uploadingHere == 1 ? "Stop adding the file" : "Stop adding the files")
                        .accessibilityIdentifier("stopAdding")
                    }
                    .padding(.horizontal, 6)
                }
                ForEach(attachedHere) { a in
                    FileChip(name: a.name, incomplete: a.incomplete, preview: client.attachedPreviews[a.id]?.small, open: { previewing = OpenPicture(a, client.attachedPreviews[a.id]) },
                             remove: { client.unattach(a.id, for: attachKey) })
                }
            }
            .padding(.horizontal, 2)
            .frame(minHeight: 44)
        }
        .padding(.horizontal, 12)
    }

    // kosmos#8045: as the chat's: with the keyboard up the tray goes in behind it as it drops, on one update.
    private func openTray() {
        let overKeyboard = typing || searchFocused
        trayFromKeyboard = typing   // not search's: the X goes back to the box's own keyboard only
        trayHeight = PhotoTrayMotion.height
        PhotoTrayMotion.change(overKeyboard: overKeyboard) { emojiOpen = false; trayOpen = true; typing = false; searchFocused = false }
    }

    private func closeTray() {
        if trayFromKeyboard { typing = true } else { PhotoTrayMotion.change(overKeyboard: false) { trayOpen = false } }
    }

    @ViewBuilder private var photoTray: some View {
        if trayOpen {
            PhotoTray(model: trayModel, height: trayHeight, atLimit: atFileLimit,
                      limitHint: Board.uploadRefusal(size: nil, waiting: Board.maxFiles) ?? "",
                      attached: { client.attached[attachKey] ?? [] },
                      generation: client.addGeneration[attachKey, default: 0],
                      add: { await addFromTray($0, number: $1) },
                      remove: { client.unattach($0, for: attachKey) },
                      onCameraTapped: { cameraEpoch = client.chatEpoch },
                      onCameraDenied: { if cameraEpoch == client.chatEpoch { client.attachLine[attachKey] = Board.cameraDeniedLine } },
                      onPaste: { addPasted($0) }) { choice in
                switch choice {
                // Review 11: not after an account or computer switch during iOS's camera prompt (the photo could not be sent).
                case .camera: if cameraEpoch == client.chatEpoch { showCamera = true }
                case .photos: showPhotos = true
                case .files: showFiles = true
                }
            }
            .transition(.move(edge: .bottom))
        }
    }

    private func addFromTray(_ photo: TrayPhoto, number: Int) async -> String? {
        let epoch = client.chatEpoch
        let at = Date()
        client.attachLine[attachKey] = nil
        return await store.attach(.photo(load: {
            guard let data = await photo.data() else { return nil }
            return (Board.photoName(at: at, ext: Board.imageExtension(data) ?? "jpg", number: number), data)
        }), epoch: epoch, to: project.id)
    }

    // One at a time, in the order picked, as the chat adds them (its comments say why).
    private func addPhotos(_ picks: [PhotosPickerItem]) async {
        let epoch = client.chatEpoch
        let at = Date()
        client.attachLine[attachKey] = nil
        await client.addEach(picks, key: attachKey) { i, item in
            await store.attach(.photo(load: {
                guard let data = try? await item.loadTransferable(type: Data.self) else { return nil }
                let type = item.supportedContentTypes.first { $0.conforms(to: .image) } ?? .jpeg
                return (Board.photoName(at: at, ext: Board.imageExtension(data) ?? type.preferredFilenameExtension ?? "jpg", number: i + 1), data)
            }), epoch: epoch, to: project.id)
        }
    }

    // Encoded inside the load, off the main thread, as a picked photo is read.
    private func addTaken(_ image: UIImage, epoch: Int) async {
        guard epoch == client.chatEpoch else { return }   // review 7: never clears another account's line
        client.attachLine[attachKey] = nil
        await store.attach(.photo(load: {
            guard let data = await Task.detached(operation: { image.jpegData(compressionQuality: 0.85) }).value else { return nil }
            return (Board.photoName(at: Date(), ext: "jpg", number: 1), data)
        }), epoch: epoch, to: project.id)
    }

    private func addFiles(_ urls: [URL]) async {
        let epoch = client.chatEpoch
        client.attachLine[attachKey] = nil
        await client.addEach(urls, key: attachKey) { _, url in
            await store.attach(.file(url), epoch: epoch, to: project.id)
        }
    }

    // kosmos#9923: the tray's Paste, as the chat's (ChatView.addPasted).
    private func addPasted(_ items: [NSItemProvider]) {
        let epoch = client.chatEpoch
        let at = Date()
        let plan = PastedFile.plan(items.map(\.registeredTypeIdentifiers), waiting: countedFiles, maxFiles: Board.maxFiles,
                                   limitLine: Board.uploadRefusal(size: nil, waiting: Board.maxFiles))
        client.attachLine[attachKey] = plan.line
        let readable = plan.take.compactMap { i in PastedFile.readType(items[i].registeredTypeIdentifiers).map { (items[i], $0) } }
        guard !readable.isEmpty else { return }
        let root = client.uploadsRoot
        // Review 3: every item is read now, while the pasteboard is still the one pasted, and goes up on its turn.
        let loads = readable.enumerated().map { i, pair in
            Task { await Board.loadPasted(pair.0, as: pair.1, name: PastedFile.name(suggested: pair.0.suggestedName, type: pair.1, at: at, number: i + 1),
                                        root: root, unreadable: PastedFile.unreadableLine) }
        }
        Task {
            await client.addEach(loads, key: attachKey) { _, load in
                await store.attach(.pasted(load: { await load.value }), epoch: epoch, to: project.id)
            }
            await Board.removeUnsent(loads)
        }
    }

    private var composer: some View {
        VStack(spacing: 0) {
            if let words = giphyWords {
                let session = giphySession, reply = giphyReply
                GiphyPreview(words: words, scope: .project, keyboardUp: typing || trayOpen || emojiOpen, owner: project.id, client: client,
                             send: { copied in
                                 guard giphySession == session else { return Giphy.couldNotSend(nil) }
                                 // The Reply open now, as the computer reads it at Send: closed meanwhile, the GIF answers nothing
                                 // and its @-mention goes with it.
                                 let to = replying
                                 let lead = to != nil && to?.id == reply?.to?.id ? reply?.lead ?? "" : ""
                                 replying = nil
                                 if searching { sentWhileSearching = true }
                                 hiddenBySearch = false
                                 Haptics.sent()
                                 // A room post goes on its way and says what became of it in the room, as any post does.
                                 Task { await store.post(lead + copied.text, to: project.id, replyTo: to,
                                                         files: [Board.Attached(id: copied.id, name: copied.name)], gif: true) }
                                 return nil
                             },
                             close: { sent in
                                 guard giphySession == session else { return }
                                 // A Cancel gives the @-mention back to the box, leading it again, while that Reply is still open.
                                 if !sent, let reply, !reply.lead.isEmpty, replying != nil, replying?.id == reply.to?.id, draft.isEmpty {
                                     draft = reply.lead; replyMention = reply.lead
                                 }
                                 giphyWords = nil; giphyReply = nil
                             })
                    .id(session)
                    .padding(.bottom, 6)
            }
            if let r = replying {
                HStack(spacing: 8) {
                    Text("Replying to \(displayName(r)): \(r.text.components(separatedBy: "\n").first ?? "")")
                        .font(.footnote).foregroundColor(Palette.secondary).lineLimit(1)
                    Spacer()
                    Button {
                        // A box holding nothing but the @name Reply put there goes back to empty (the board's
                        // pj-replying-x, #4359); words the person typed stay as they are.
                        if Board.isOnlyMention(draft, mention: replyMention) { draft = "" }
                        replying = nil; replyMention = nil
                    } label: { Image(systemName: "xmark") }.frame(minWidth: 44, minHeight: 44)
                        .accessibilityLabel("Stop replying")
                }
                .padding(.horizontal, 16)
            }
            if let line = client.attachLine[attachKey] {
                Text(line).font(.footnote).foregroundColor(Palette.secondary)   // as the chat draws it (review 1)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.top, 4)
            }
            if !attachedHere.isEmpty || uploadingHere > 0 { chips }
            // kosmos#7346 (Josh 10-27, Mona Lisa's design): one floating box, + then the text then emoji and mic; kosmos#7687
            // (Josh 10-31): return puts in a new line and the Post button takes the mic's place once there is something to
            // post. The chat's box, in the room's own column.
            HStack(alignment: .bottom, spacing: 0) {
                addButton
                // kosmos#7268: the emoji face and the microphone inside the box, at its trailing end (the board's
                // .emojibtn sits inside its input); the box's text runs up to them.
                HStack(alignment: .bottom, spacing: 0) {
                    CursorField(placeholder: "Message \(project.name)", text: $draft, focus: $typing, insert: $emojiInsert)
                        .lineLimit(1...6)
                        .accessibilityFocused($composerFocused)
                        .accessibilityLabel("Post to everyone on this project")
                        // VoiceOver keeps Post as an action on the box itself, beside the button.
                        .accessibilityAction(named: "Post") { postOrSayWhy() }
                        .padding(.vertical, 13).padding(.leading, 2)
                    ComposerEmojiButton(open: emojiOpen) {
                        if emojiOpen { emojiOpen = false; typing = true } else { trayOpen = false; emojiOpen = true; typing = false }
                    }
                    // kosmos#7687 review 1: a reply's @name alone counts as no words, so the microphone stays.
                    if ComposerExtras.showsSend(text: Board.isOnlyMention(draft, mention: replyMention) ? "" : draft, files: attachedHere.count, dictating: dictation.busy) {
                        ComposerSendButton(label: "Post", dictationEnded: dictation.endedAt) { postOrSayWhy() }
                            .padding(.trailing, 4)
                    } else {
                        ComposerMicButton(dictation: dictation) {
                            dictation.toggle(base: draft, current: { draft }) { draft = $0 }
                        }
                        .padding(.trailing, 4)
                    }
                }
                    .overlay(alignment: .top) { mentionList.alignmentGuide(.top) { $0[.bottom] + 6 } }
                    // VoiceOver hears the list open, once, not on every letter (the board's aria-activedescendant has
                    // no iOS form; review 1), queued behind the key echo (review 2).
                    .onChange(of: mentionOptions == nil) { closed in
                        if closed { mentionRowsHeight = 0 }   // each open starts from its own estimate (review 3)
                        if !closed, let n = mentionOptions?.count { Self.say(Board.mentionOpened(n)) }
                    }
            }
            .frame(minHeight: 48)
            .background(RoundedRectangle(cornerRadius: 24).fill(Palette.card)
                // kosmos#7628 (Josh 10-30, build 21): on the white chat ground the old soft shadow (radius 10) read as a grey
                // band behind the box; a tight one keeps the white box's edge without the band.
                .shadow(color: Color.black.opacity(0.08), radius: 3, x: 0, y: 1))
            .overlay(RoundedRectangle(cornerRadius: 24).stroke(Palette.separator, lineWidth: 0.5))
            .padding(.horizontal, 12).padding(.top, 6).padding(.bottom, 8)
            if let line = ComposerExtras.micLine(dictation.state) {
                Text(line).font(.footnote).foregroundColor(Palette.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.bottom, 6)
            }
            // kosmos#7268: the emoji panel in the keyboard's place while open; typing in the box closes it.
            if emojiOpen { EmojiPanel { emojiInsert = ComposerExtras.Pick(glyph: $0) } }
            photoTray
        }
        .background(Palette.chatGround)
        .onChange(of: typing) { focused in if focused { emojiOpen = false } }
        // kosmos#8045: the keyboard rises over the tray.
        .modifier(PhotoTrayFollowsKeyboard(open: $trayOpen, focused: typing))
        // Review 8: the search field's keyboard closes the panel too, or it sits on top of it and hides the results.
        .onChange(of: searchFocused) { focused in if focused { emojiOpen = false } }
        .onChange(of: searchFocused) { focused in if focused { trayOpen = false } }
        // kosmos#7847 (Josh, 11-03 06:49: "I don't want to see the nav if I am inside a project"): no tab bar in a
        // project's room, as a direct conversation has none (ChatView); Back returns to the list with it. The composer
        // then sits on the bottom safe area, and the emoji panel (#7268) no longer needs the bar hidden on its own.
        .hidesTabBarInOneColumn()
        #if DEBUG
        // KOSMOS_SAMPLE_EMOJI=open (with the room samples): the panel open, for the design shots.
        .onAppear { if RoomStore.sample, ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_EMOJI"] == "open" { emojiOpen = true } }
        // kosmos#7645: KOSMOS_SAMPLE_ROOM_FOCUS=<seconds> puts the cursor in the room's box that long after opening (the
        // keyboard rises), as ChatView's KOSMOS_SAMPLE_FOCUS.
        .onAppear {
            if RoomStore.sample, let s = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_FOCUS"].flatMap(Double.init), s > 0 {
                DispatchQueue.main.asyncAfter(deadline: .now() + s) { typing = true }
            }
        }
        #endif
        // Leaving the room lets go of the microphone and closes the panel (the board's: the panel belongs to the composer
        // being left).
        .onDisappear { dictation.reset(); emojiOpen = false }
        .onDisappear { trayOpen = false }
        .onChange(of: draft) { [was = draft] now in
            phoneWarned = nil
            // The person changed what Send was refused for: the reason no longer applies to it.
            if let b = blocked, now != b.text {
                if client.attachLine[attachKey] == b.note { client.attachLine[attachKey] = nil }
                blocked = nil
            }
            // kosmos#7348: the posted text came back into the box (the keyboard's dictation or Writing Tools finishing late).
            if Board.refilledWithSent(now, was: was, sent: lastSent?.text, sentAt: lastSent?.at, now: Date()) {
                draft = ""
                takeReturned()   // review: a refused post's words that arrived in the same pass are taken now
                return
            }
            dictation.boxChanged(to: now)
        }
        // Each picker on a host of its own, as the chat's (two presentations on one view can leave one that never opens).
        .background(Color.clear.photosPicker(isPresented: $showPhotos, selection: $photoPicks,
                                             maxSelectionCount: max(1, Board.maxFiles - countedFiles),
                                             matching: .images, preferredItemEncoding: .compatible))
        .onChange(of: photoPicks) { picks in
            guard !picks.isEmpty else { return }
            photoPicks = []
            Task { await addPhotos(picks) }
        }
        // kosmos#7596: a photo taken with the camera goes up as a picked one does, named the same way.
        .background(Color.clear.fullScreenCover(isPresented: $showCamera) { Group {
            CameraCapture { image in
                showCamera = false
                guard let image else { return }
                let epoch = cameraEpoch
                Task { await addTaken(image, epoch: epoch) }
            }
            .ignoresSafeArea()
        }.appTextSize() })
        .background(Color.clear.fileImporter(isPresented: $showFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            switch result {
            case .success(let urls): Task { await addFiles(urls) }
            case .failure: client.attachLine[attachKey] = "We could not open that file."
            }
        })
        // A new pick lands at the end; files a post put back go in front and are not announced as added (review 2).
        .onChange(of: attachedHere.map(\.id)) { [was = attachedHere.map(\.id)] ids in
            if let id = ids.last, !was.contains(id), store.cameBack[project.id]?.contains(id) != true, let name = attachedHere.last?.name {
                Self.say("Added \(name)")
            }
        }
    }

    // kosmos#7085: the board's @ picker (#312), floating just above the box so the thread never moves: the project's
    // members matching what follows the @, and a tap puts "@<key> " in its place (Board.mentionPick, tested). It shows
    // only while the box has focus. Everyone who matches, as on the board, in a list that scrolls once it would cover
    // more than about half of the thread, so at any text size the first rows stay on screen (review 1).
    @State private var threadHeight: CGFloat = 0
    @State private var roomSqueezeEnded = 0   // kosmos#9955: bumped when a squeeze ends, by the keyboard or the list's height
    private var roomSqueezed: Bool { Board.squeezedByKeyboard(listHeight: Double(threadHeight), keyboardUp: roomKeyboardUp) }
    @State private var roomSqueezeEndedAt: Date?   // kosmos#9955, as the chat's held
    private var roomHeld: Bool {
        Board.squeezeHeld(listHeight: Double(threadHeight), keyboardUp: roomKeyboardUp, endedAgo: roomSqueezeEndedAt.map { Date().timeIntervalSince($0) })
    }
    @State private var roomKeyboardUp = false   // kosmos#9955: the ring and every roomBlankLook skip a list it leaves no height; a squeeze ending looks again
    // The rows' own height, measured, so the list is exactly as tall as its rows up to the cap (review 2: a maximum
    // under fixedSize is never offered more than the content, so it capped nothing).
    @State private var mentionRowsHeight: CGFloat = 0
    private var mentionOptions: [Board.ProjectMember]? {
        guard typing, let token = Board.mentionToken(draft) else { return nil }
        return Board.mentionMatches(project.members, typed: token.typed)
    }
    @ViewBuilder private var mentionList: some View {
        if let all = mentionOptions {
            Group {
                if all.isEmpty {
                    Text(Board.mentionNone).font(.footnote).foregroundColor(Palette.secondary)
                        .padding(.horizontal, 14).padding(.vertical, 12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    let cap = max(88, threadHeight * 0.5)
                    ScrollView {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(all, id: \.session) { m in mentionRow(m) }
                        }
                        .background(GeometryReader { g in Color.clear.onAppear { mentionRowsHeight = g.size.height }
                            .onChange(of: g.size.height) { mentionRowsHeight = $0 } })
                    }
                    // Scrolling the list never takes the keyboard down, which would close it mid-scroll (review 3).
                    .scrollDismissesKeyboard(.never)
                    // Before each open's first measurement, an estimate of one 44pt row each.
                    .frame(height: min(cap, mentionRowsHeight > 0 ? mentionRowsHeight : CGFloat(all.count) * 44))
                }
            }
            .background(RoundedRectangle(cornerRadius: 14).fill(Palette.card).shadow(color: .black.opacity(0.10), radius: 12, y: 4))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Palette.separator))
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Agents on this project")
        }
    }
    private func mentionRow(_ m: Board.ProjectMember) -> some View {
        Button {
            if let text = Board.mentionPick(draft, key: m.session) { draft = text }
            // VoiceOver goes back to the box (review 1: the row it was on is gone, and focus fell to the top).
            composerFocused = true
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(m.name).foregroundColor(Palette.primary)
                if m.name != m.session {
                    Text("@" + m.session).font(.footnote.monospaced()).foregroundColor(Palette.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14).frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(m.name == m.session ? m.name : m.name + ", @" + m.session)
        .accessibilityHint("Puts @" + m.session + " in your post")
    }

    // kosmos#7346 review: with no arrow to grey out, a Send that cannot post says why, to VoiceOver and on screen, until
    // the box changes.
    private func postOrSayWhy() {
        if canPost { send(); return }
        if let why = postBlocked {
            client.attachLine[attachKey] = why; blocked = (draft, why); Self.say(why)
            if why == Board.phoneFileLine { phoneWarned = postWords }
        }
    }

    // The box clears at once, so the person can keep typing. A refused or not-confirmed post's words come back through
    // the store (RoomStore.returned), which keeps them if the person has left the room or typed something since.
    private func send() {
        guard canPost else { return }
        // kosmos#11478: `/giphy <words>` posts nothing; it opens the preview. Words it would refuse stay in the box.
        // After Reply the box starts with the agent's @-mention; /giphy typed after it is still the command, and the mention
        // leads the GIF's line, as on the computer.
        let lead = replyMention.flatMap { m in draft.hasPrefix(m) && Giphy.command(String(draft.dropFirst(m.count))) != nil ? m : nil } ?? ""
        if let words = Giphy.command(String(draft.dropFirst(lead.count))) {
            // `blocked`, as postOrSayWhy sets it: the onChange on draft takes the line away on an edit.
            if let why = Giphy.refusal(words: words) { client.attachLine[attachKey] = why; blocked = (draft, why); Self.say(why); return }
            client.attachLine[attachKey] = nil
            giphyReply = replying == nil && lead.isEmpty ? nil : (replying, lead)
            // The Reply stays open above the box, as on the computer; only its @-mention leaves the box, to lead the GIF's line.
            dictation.stop()   // kosmos#7268, as a post: before the box is cleared, so no late result brings the words back
            lastSent = (draft, Date())   // kosmos#7348, as a post: a keyboard putting the command back late is cleared again
            draft = ""; replyMention = nil
            giphySession = UUID()
            // kosmos#11505 (Mona Lisa, 12-18): at the accessibility text sizes the keyboard goes away as the preview opens, so the
            // card has the room to show its GIF and buttons; nothing needs typing then, and a tap on the box brings it back.
            if typeSize.isAccessibilitySize { typing = false }
            giphyWords = words
            return
        }
        phoneWarned = nil
        if trayOpen { PhotoTrayMotion.change(overKeyboard: false) { trayOpen = false } }   // kosmos#8045: posted, back to reading
        dictation.stop()   // kosmos#7268 review 1: before the box is cleared, so no late result brings the words back
        let text = postWords
        let reply = replying
        let files = attachedHere
        client.attachLine[attachKey] = nil
        lastSent = (draft, Date())
        draft = ""; replying = nil; replyMention = nil
        if searching { sentWhileSearching = true }
        hiddenBySearch = false   // the post is the newest thing to say
        Haptics.sent()   // kosmos#8246, as a chat's send
        Task { await store.post(text, to: project.id, replyTo: reply, files: files) }
    }
}

// One post in a room: the sender's picture and name on the first of a run, the board's bubble colours, a reply header,
// reactions and the silence line under it.
// kosmos#7365 slice 3c: an archived post is read, not answered (the archive view has no composer), and drawn a shade
// quieter, as the board's archive bubbles. Copy stays (the bubble's own actions are limited by `archived`).
struct ArchivedBubble: ViewModifier {
    let on: Bool
    func body(content: Content) -> some View { content.opacity(on ? 0.85 : 1).environment(\.roomArchived, on) }
}
private struct RoomArchivedKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    var roomArchived: Bool { get { self[RoomArchivedKey.self] } set { self[RoomArchivedKey.self] = newValue } }
}

struct RoomBubble: View {
    @Environment(\.paneWidth) var paneWidth   // kosmos#9002
    let row: Board.RoomRow
    let first: Bool
    let last: Bool
    let name: String
    let picture: UIImage?
    let replied: Board.RoomRow?
    // kosmos#9424: the other posts a combined reply answers that are loaded here, how many are not, and a jump to each.
    var alsoReplied: [Board.RoomRow] = []
    var alsoAway = 0
    var jumpAlso: (String) -> Void = { _ in }
    // kosmos#11180: the earlier post this one corrects (loaded here), and whether the post that replaced this one is.
    var corrected: Board.RoomRow? = nil
    var replacedLoaded = false
    let roomComplete: Bool
    var mayBeArchived = false   // kosmos#7365 slice 3c review 1: the original may be in the archive
    let nameOf: (Board.RoomRow) -> String
    let react: (String) -> Void
    let reply: () -> Void
    let openAgent: () -> Void
    // kosmos#7101: a reply's header goes to the post it answers (the board's #3745), and that post flashes.
    var jump: () -> Void = {}
    var delete: (() -> Void)? = nil   // kosmos#7614: the person's own post only (its sheet asks first)
    var report: (() -> Void)? = nil   // #8625: a message from outside this Kosmos only
    var block: (() -> Void)? = nil    // #8625: likewise; its sheet asks first
    var pin: (() -> Void)? = nil      // kosmos#11129: "Pin to the top", on a post of this room (not an archived one)
    var flashing = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotionHere

    private var mine: Bool { row.byPerson }
    // kosmos#7062: the words shown beside the post's files (Board.roomWords, tested).
    private var words: String { Board.roomWords(row) }
    // Reply and reactions only on a post of this room: the board's route takes neither for an outside message.
    // kosmos#7365 slice 3c: nor on an archived one, which the archive view shows for reading.
    @Environment(\.roomArchived) private var archived
    private var answerable: Bool { row.kind == .post && !archived }

    var body: some View {
        HStack(alignment: .bottom, spacing: 8) {
            if !mine {
                Group {
                    if last { avatar } else { Color.clear }
                }
                .frame(width: 28, height: 28)
            }
            VStack(alignment: mine ? .trailing : .leading, spacing: 4) {
                bubble
                // kosmos#7864 slice 2: the link's preview under the post, as in a chat (LinkPreviewCard).
                if let preview = row.preview {
                    // The post is one VoiceOver element: the card is read in it as the chat says it (never the page's own
                    // site name first), and opened from the post's "Links in this message" action (kosmos#10605). Wrapped in a container first, as
                    // the file cards are: `.ignore` on the Button itself would keep its button trait and its action.
                    VStack(spacing: 0) {
                        LinkPreviewCard(preview: preview, image: previewImage, width: paneWidth * CGFloat(Board.bubbleShare))
                    }
                    .padding(.top, 2)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Board.linkPreviewSpoken(preview))
                }
                if !row.reactions.isEmpty { reactions }
                // kosmos#11470: under the person's own post, an agent Kosmos held it for and never gave it to within a day,
                // in the board's words. Part of the post's one VoiceOver element, read with it.
                if mine, let missedLine = Board.roomMissedLine(row.missed) {
                    Text(missedLine).font(.footnote).foregroundColor(Palette.secondary)
                        .multilineTextAlignment(.trailing)
                }
                if !row.unanswered.isEmpty {
                    // Already shown names (parseRoom maps them), so never mapped a second time here.
                    Text(row.unanswered.map { "\($0) has not answered here yet." }.joined(separator: " "))
                        .font(.footnote).foregroundColor(Palette.tertiary)
                }
                if last, let at = row.at { Text(at, style: .time).font(.caption2).foregroundColor(Palette.tertiary).padding(.horizontal, 4) }
            }
            .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        }
        // kosmos#10605 review 3: the post's links are one action below, so a table in it adds none of its own.
        .environment(\.messageLinksOwnedAbove, true)
        .accessibilityElement(children: .combine)
        // kosmos#7101 review 2: a reply's double-tap goes to the post it answers, as its label says. Only on a reply,
        // so every other post keeps the double-tap it had.
        // kosmos#9424 review 2: a post whose only loaded answers are the others gets the do-nothing default too, so a
        // double-tap never lands on one of their buttons by position; each is its own action instead.
        .modifier(ReplyJumpDefault(on: replied != nil, jump: jump, hasPreview: row.preview != nil || !alsoReplied.isEmpty || corrected != nil || replacedLoaded))
        .accessibilityActions {
            if answerable {
                // React, Reply, Copy (the spec): each reaction pill is merged into the post, so each one is an action.
                Button("React with thumbs up") { react("👍") }
                Button("React with a heart") { react("❤️") }
                Button("React with fire") { react("🔥") }
                ForEach(row.reactions.filter { !["👍", "❤️", "🔥"].contains($0.emoji) }, id: \.emoji) { r in
                    Button("React with \(r.emoji)") { react(r.emoji) }
                }
                Button("Reply", action: reply)
                if let pin { Button(Board.roomPinAction, action: pin) }   // kosmos#11129
            }
            Button("Copy") { UIPasteboard.general.string = Board.roomWords(row) }   // kosmos#7419 review 3: the words shown, as the sheet
            if replied != nil {
                Button(Board.replyJumpAction, action: jump)
            }
            // kosmos#9424 review 1: each other post a combined reply answers is its own action, as the page's buttons are.
            ForEach(alsoReplied, id: \.id) { other in
                // Review 2: with the gist, so two posts by one sender are told apart; the person's own is "your post".
                let who = nameOf(other)
                let gist = Board.replyGist(other, shownName: who)
                Button(Board.alsoJumpAction(who: who, byPerson: other.byPerson, gist: gist)) { jumpAlso(other.id) }
            }
            // kosmos#11180: the corrected post's jumps, each its own action, as the also-answered ones are.
            if let corrected { Button(Board.correctsJumpAction) { jumpAlso(corrected.id) } }
            if replacedLoaded, let later = row.replacedBy { Button(Board.replacedJumpAction) { jumpAlso(later) } }
            // The double-tap goes, as the label says (review 2); the agent's chat, which the avatar gave it, stays. Also
            // where only the other answered posts are loaded: their do-nothing default took it (kosmos#9424 review 3).
            if replied != nil || !alsoReplied.isEmpty || corrected != nil || replacedLoaded {   // kosmos#11180: a mark's button too
                if !mine && last && row.kind != .external { Button("Open \(name)'s chat", action: openAgent) }
            }
            // The post is read as one element and its cards are not buttons in it, so each file is an action on it
            // (kosmos#7062), saying what the card would: opening, another file opening, failed, or opens on the board.
            // kosmos#11014: not for a file the Mac no longer holds (the post's label reads the card's words for it).
            ForEach(Array(row.attachments.enumerated()).filter { $0.element.gone == nil }, id: \.offset) { _, f in
                Button(fileActionName(f)) { openFile(f, row.attachments) }
            }
            // kosmos#10605 (review 3): the post's links, its text's and its tables' and the preview card's (kosmos#7864
            // slice 2, named from the address's own host, never the page's site name), as one Links action, as in a chat.
            // An outside post's words are drawn as plain text, so only its card is a link.
            MessageLinksSheet.action(Board.messageLinkChoices(row.kind == .external ? "" : words, preview: row.preview),
                                     open: openLinks, each: { openURLHere($0) })
        }
    }

    /* kosmos#11180: the page's two marks for a corrected post (kosmos#11171). On a replaced post, "Replaced by a later
       message" above its own words, a jump when the later post is loaded here and words alone when it is not; on the
       later post, "Corrects:" and the earlier post's gist as a jump, or "Corrects an earlier message" alone. Laid out
       as the reply header is (a 44 pt place to tap); read as words in the post, each jump also an action on it. */
    @ViewBuilder private var correctionMarks: some View {
        if row.corrects != nil {
            Text(Board.correctsWords(loaded: corrected != nil)).font(.caption).foregroundColor(Palette.tertiary)
            if let corrected {
                let gist = Board.replyGist(corrected, shownName: nameOf(corrected))
                Button(action: { jumpAlso(corrected.id) }) {
                    Text(gist).font(.footnote).foregroundColor(Palette.secondary).lineLimit(2)
                        .multilineTextAlignment(.leading)
                        .padding(.leading, 8).overlay(Rectangle().fill(Palette.separator).frame(width: 2), alignment: .leading)
                        .frame(minHeight: 44, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityRepresentation { Text(Board.correctsJumpLabel(gist: gist)) }
            }
        }
        if row.replacedBy != nil {
            if replacedLoaded, let later = row.replacedBy {
                Button(action: { jumpAlso(later) }) {
                    Text(Board.replacedWords).font(.footnote.weight(.semibold)).foregroundColor(Palette.secondary)
                        .padding(.leading, 8).overlay(Rectangle().fill(Palette.separator).frame(width: 2), alignment: .leading)
                        .frame(minHeight: 44, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityRepresentation { Text(Board.replacedJumpLabel) }
            } else {
                Text(Board.replacedWords).font(.footnote.weight(.semibold)).foregroundColor(Palette.secondary)
            }
        }
    }

    // The board's --gold-deep, in both themes, as the board draws it.
    static let flashGold = Palette.pair(Board.replyFlashHex, Board.replyFlashHex)

    @ViewBuilder private var avatar: some View {
        if row.kind == .external {
            Circle().strokeBorder(Palette.secondary, style: StrokeStyle(lineWidth: 1, dash: [3, 2]))
                .overlay(Text(String(name.prefix(1)).uppercased()).font(.system(size: 12, weight: .semibold)).foregroundColor(Palette.secondary))
        } else {
            Button(action: openAgent) { AgentAvatar(name: name, picture: picture, tone: nil, size: 28) }
                .buttonStyle(.plain).accessibilityLabel("Open \(name)'s chat")
        }
    }

    private var bubble: some View {
        VStack(alignment: .leading, spacing: 4) {
            if first && !mine {
                HStack(spacing: 6) {
                    Text(name).font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                    if row.kind == .external {
                        Text(row.externalAgent ? "External agent" : "External").font(.caption2).foregroundColor(Palette.secondary)
                    }
                }
                // kosmos#10515: the line that says when the name, or the account, is the owner's own label (the board's
                // .msg-ext-as), on its own row so a long label wraps rather than being cut off.
                let line = row.kind == .external ? Board.externalWho(row).line : ""
                if !line.isEmpty {
                    Text(line).font(.caption2).foregroundColor(Palette.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
            if let replied {
                // kosmos#7101: a button, as the board's .msg-replyto: a tap goes to the post it answers. A 44 pt place to
                // tap, laid out as the header alone.
                let gist = Board.replyGist(replied, shownName: nameOf(replied))
                Button(action: jump) {
                    Text("\(nameOf(replied)): \(gist)")
                        .font(.footnote).foregroundColor(Palette.secondary).lineLimit(2)
                        .multilineTextAlignment(.leading)
                        .padding(.leading, 8).overlay(Rectangle().fill(Palette.separator).frame(width: 2), alignment: .leading)
                        // A real 44 pt minimum (review 2: a hit area hung past the header overlapped the words below).
                        .frame(minHeight: 44, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                // Read as the board's label (review 1), as words in the post; the jump is the post's double-tap (below).
                .accessibilityRepresentation { Text(Board.replyJumpLabel(who: nameOf(replied), gist: gist)) }
            } else if row.replyTo != nil && roomComplete {
                Text(mayBeArchived ? Board.Archive.originalMayBe : "Original message unavailable").font(.footnote).foregroundColor(Palette.tertiary)
            } else if row.replyTo != nil && !row.alsoAnswers.isEmpty {
                // kosmos#9424 review 4: the first one is on a page not read yet. A reply to one post says nothing then, but
                // "Also answers" needs a first: the page's words.
                Text("Original message is further back").font(.footnote).foregroundColor(Palette.tertiary)
            }
            // kosmos#9424: the page's "Also answers" line, then each loaded one as the same kind of jump, and the rest counted.
            if let also = Board.alsoAnswersWords(loaded: alsoReplied.count, away: alsoAway) {
                Text(also.label).font(.caption).foregroundColor(Palette.tertiary)
                ForEach(alsoReplied, id: \.id) { other in
                    let gist = Board.replyGist(other, shownName: nameOf(other))
                    Button(action: { jumpAlso(other.id) }) {
                        Text("\(nameOf(other)): \(gist)")
                            .font(.footnote).foregroundColor(Palette.secondary).lineLimit(2)
                            .multilineTextAlignment(.leading)
                            .padding(.leading, 8).overlay(Rectangle().fill(Palette.separator).frame(width: 2), alignment: .leading)
                            .frame(minHeight: 44, alignment: .leading).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    // Read as words in the post (the bubble is one element); each jump is an action on it (below).
                    .accessibilityRepresentation { Text(Board.alsoJumpLabel(who: nameOf(other), gist: gist)) }
                }
                if let away = also.away { Text(away).font(.footnote).foregroundColor(Palette.tertiary) }
            }
            correctionMarks
            if !words.isEmpty || row.attachments.isEmpty {
                Group {
                    if row.kind == .external {
                        Text(AttributedString(words))
                    } else {
                        // kosmos#9619: a Markdown table draws as a table; the text around it keeps its mention marks.
                        // #9696: its width budget is MessageBody's default, Board.bubbleShare, the share this post's frame uses.
                        MessageBody(text: words, prose: { Self.withMentions(Board.messageTextKept($0), mentioned: row.mentioned, names: mentionNames) }, room: true)
                    }
                }
                    .font(.body).foregroundColor(Palette.primary).tint(Palette.link)
                    .fixedSize(horizontal: false, vertical: true)
            }
            // kosmos#7130: the board's line under an outside row shown while this computer was waiting to be let in, in
            // the room's secondary text (.msg-ext-unv). Read with the post; Copy takes the words only, as the board's.
            if row.kind == .external && row.unverified {
                Text(Board.unverifiedLine).font(.caption).foregroundColor(Palette.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, -2)   // the board's margin-top: 2px under the words (the stack's spacing is 4)
            }
            // One card per file, by position as well as id (a post that names one file twice draws two). While one is
            // on its way the others wait, as in the chat. The post is one VoiceOver element, so the cards are read in it
            // as plain words ("Files: ...", never as buttons, review 2: a files-only post is never an empty element) and
            // each file is offered once, as the post's "Open <name>" action (review 1: never twice).
            if !row.attachments.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(row.attachments.enumerated()), id: \.offset) { _, f in
                        FileCard(file: f, thumbnail: thumbnails[f.id], gif: gifs[f.id], gifShape: gifShapes[f.id], state: fileStates[f.id] ?? .ready,
                                 waiting: fileStates.values.contains(.loading) && fileStates[f.id] != .loading, open: { openFile(f, row.attachments) })
                    }
                }
                .padding(.top, words.isEmpty ? 0 : 2)
                .accessibilityElement(children: .ignore)
                // kosmos#9016: an incomplete file is said here too (the cards inside are not read on their own)
                .accessibilityLabel("Files: " + row.attachments.map { f in
                    // kosmos#11014: a file the Mac no longer holds is said so, as its card does.
                    let why = [f.incomplete && f.gone == nil ? Board.incompleteWords : nil, Board.goneWords(f)].compactMap { $0 }
                    return why.isEmpty ? f.name : f.name + " (" + why.joined(separator: ", ") + ")"
                }.joined(separator: ", "))
            }
        }
        // kosmos#7347 (Josh 10-27, Mona Lisa): 10 pt by 14 pt around the words, the Mac board's proportion.
        .padding(.vertical, 10).padding(.horizontal, CGFloat(Board.bubbleInset))
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(mine ? Palette.personBubble : Palette.agentBubble))
        // kosmos#7101: the board's .msg-flash, a gold-deep outline on the post a reply's header went to, fading out.
        // A 2 pt ring 2 pt out, as the board's outline-offset, its corners kept parallel to the bubble's (review 5).
        .overlay(PressedBubbleMark())   // kosmos#7419 build 11: where the lit bubble is, when its sheet is up
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(Self.flashGold, lineWidth: 2).padding(-4)
            .opacity(flashing ? 1 : 0).animation(reduceMotionHere ? nil : .easeOut(duration: 0.3), value: flashing))
        // kosmos#7419: the long-press sheet, as in a direct message (Reply and reactions only on a post of this room).
        // Build 11: on the bubble itself, inside the width frame, so the ring that marks it while its sheet is up goes
        // round the bubble, not round the empty side of the frame.
        .messageActions(mine: Set(row.reactions.filter(\.mine).map(\.emoji)), react: answerable ? react : nil,
                        reply: answerable ? reply : nil, text: Board.roomWords(row),   // review 2: the words shown
                        delete: answerable && mine ? delete : nil,   // kosmos#7614: never on an archived post
                        // #8625: Report and Block on a message from outside this Kosmos.
                        // Never on the person's own post from another of their computers (ownAccount). In the archive view
                        // too: a message the person can read there can be reported (guideline 1.2).
                        report: row.kind == .external && !row.ownAccount ? report : nil,
                        // kosmos#10515: the dialog names what the toast will (ProjectsView.block), as the board's xWho(row, 'this person').
                        block: row.kind == .external && !row.ownAccount ? block : nil,
                        blockName: row.kind == .external ? Board.externalWho(row, fallback: "this person").who : name,
                        pin: answerable ? pin : nil)   // kosmos#11129
        .frame(maxWidth: paneWidth * CGFloat(Board.bubbleShare), alignment: mine ? .trailing : .leading)
    }

    var mentionNames: [String] = []
    // kosmos#7062: the post's files as the chat's cards (ChatFiles.swift), inside the bubble under its words, as the
    // board draws pjAttachmentCards after the post's body.
    var thumbnails: [String: Data] = [:]
    var gifs: [String: Data] = [:]   // kosmos#11478: BoardClient.gifPictures
    var gifShapes: [String: Board.GIFShape] = [:]   // kosmos#11478: BoardClient.gifShapes
    var fileStates: [String: FileCardState] = [:]
    var openFile: (Board.Attachment, [Board.Attachment]) -> Void = { _, _ in }   // kosmos#11267: the file and its post's files
    // kosmos#7864 slice 2: the picture of the post's link preview, once the client has it through the Mac.
    var previewImage: CGImage? = nil
    @Environment(\.openURL) private var openURLHere
    @Environment(\.openMessageLinks) private var openLinks   // kosmos#10605: the room's Links sheet

    // The VoiceOver action for one file, carrying the state its card shows (review 3).
    private func fileActionName(_ f: Board.Attachment) -> String {
        switch fileStates[f.id] {
        case .loading: return "Opening \(f.name)"
        case .failed: return "Open \(f.name) again (it could not be opened)"
        default:
            return fileStates.values.contains(.loading) ? "Open \(f.name) (another file is opening)" : "Open \(f.name)"
        }
    }

    // @names in the mention blue, only for agents the post actually addressed (`mentioned`, the board's #4642).
    static func withMentions(_ text: AttributedString, mentioned: [String], names: [String]) -> AttributedString {
        guard !mentioned.isEmpty else { return text }
        var out = text
        let plain = String(out.characters)
        // Whole @names only: @eli is not lit inside @elijah.
        for word in Set(mentioned + names) where !word.isEmpty {
            for r in Board.mentionRanges(plain, word) {
                if let a = AttributedString.Index(r.lowerBound, within: out), let b = AttributedString.Index(r.upperBound, within: out) {
                    out[a..<b].foregroundColor = Palette.link
                }
            }
        }
        return out
    }

    private var reactions: some View {
        // kosmos#7420: wrapped, never one row wider than the screen (it widened the whole room and shifted every post).
        FlowLayout(spacing: 6, trailing: mine) {
            ForEach(row.reactions, id: \.emoji) { r in
                Button { react(r.emoji) } label: {
                    Text("\(r.emoji) \(r.count)").font(.footnote)
                        .padding(.horizontal, 8).frame(minHeight: 28)
                        .background(Capsule().fill(Palette.card))
                        .overlay(Capsule().stroke(r.mine ? Palette.link : Palette.separator))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(r.emoji), \(r.count)\(r.mine ? ", yours" : "")")
            }
        }
    }
}

// kosmos#7427 (Josh 10-27 20:56): the board's three working dots exactly (web/index.html .act i, @keyframes work): a
// 1.1 s ease-in-out loop, each dot 0.16 s after the one before, rising 4 pt with its opacity going .45 to 1 and back,
// so the three read as a wave, never a pulse in unison. With Reduce Motion the same stagger, opacity only (.35 to 1)
// over 1.6 s and no movement (@keyframes work-fade, #4591: still dots read as frozen; a fade is not movement). The
// ease is a cosine, which is the CSS ease-in-out to within a few percent. Drawn from the clock at 30 frames a second
// at most (kosmos#7080 review 1: a repeatForever started on appear catches layout changes in a pushed view).
struct WorkingDots: View {
    var color: Color = Palette.pillWord(.working)   // the Working green, light and dark (the board's #2f7d5a is too dark on the dark ground)
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    // With the person's text size, as the line beside them (kosmos#7080 review 4): 4 pt at the default size where the
    // board's are 3 px, a deliberate step up so they read on a phone; timing and rise are the board's exactly.
    @ScaledMetric(relativeTo: .footnote) private var size: CGFloat = 4

    // Where dot i is in its loop at time t, 0 at rest and 1 at the top (the 50% keyframe).
    static func phase(_ t: Double, dot i: Int, reduceMotion: Bool) -> Double {
        let period = reduceMotion ? 1.6 : 1.1
        return 0.5 - 0.5 * cos((t - Double(i) * 0.16) * 2 * .pi / period)
    }

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30)) { tl in
            let t = tl.date.timeIntervalSinceReferenceDate
            let low = reduceMotion ? 0.35 : 0.45
            HStack(alignment: .bottom, spacing: size * 0.75) {
                ForEach(0..<3, id: \.self) { i in
                    let p = Self.phase(t, dot: i, reduceMotion: reduceMotion)
                    Circle().fill(color).frame(width: size, height: size)
                        .opacity(low + (1 - low) * p)
                        .offset(y: reduceMotion ? 0 : -4 * p)
                }
            }
            .frame(height: size + 4, alignment: .bottom)
        }
        .accessibilityHidden(true)
    }
}

// kosmos#7427 review 2 (measured on the simulator 10-27, the kosmos#7420 A/B): the same wave for a line INSIDE a scrolling
// thread (the chat's working line). WorkingDots redraws from the clock 30 times a second, and inside the chat's lazy
// stack that kept the thread from following new messages with the keyboard up (the newest ones sat behind the box).
// Here each dot runs its own repeating animation, delayed 0.16 s per dot, which moves only the dot (opacity and
// offset) and never asks the thread to lay out again. The animation is tied to this view's own switch, so nothing
// else on the page animates with it (kosmos#7080 review 1).
struct WaveDots: View {
    var color: Color = Palette.pillWord(.working)
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .footnote) private var size: CGFloat = 4
    @State private var up = false

    var body: some View {
        let low = reduceMotion ? 0.35 : 0.45, half = (reduceMotion ? 1.6 : 1.1) / 2
        HStack(alignment: .bottom, spacing: size * 0.75) {
            ForEach(0..<3, id: \.self) { i in
                Circle().fill(color).frame(width: size, height: size)
                    .opacity(up ? 1 : low)
                    .offset(y: up && !reduceMotion ? -4 : 0)
                    .animation(.easeInOut(duration: half).repeatForever(autoreverses: true).delay(Double(i) * 0.16), value: up)
            }
        }
        .frame(height: size + 4, alignment: .bottom)
        .onAppear { up = true }
        // Review 3: a lazy thread keeps this state while the line is scrolled away and drops the running animation, so
        // it goes back to rest without animating and the next appear starts the wave again (never frozen, raised).
        .onDisappear { var t = Transaction(); t.disablesAnimations = true; withTransaction(t) { up = false } }
        .accessibilityHidden(true)
    }
}

// kosmos#7427 build 16 (Josh 10-28, build 15: the chat's dots still bounced in unison, the Agents pill's did not): the
// chat's working dots drawn by Core Animation. Each dot's loop is fixed in its own layer animation, a phase 0.16 s behind
// the one before (timeOffset), so nothing SwiftUI does to the thread (a re-render, a row re-laid out, the line coming
// back into view) can restart them together, and the thread is never asked to lay out for them (why the clock-drawn
// WorkingDots stays out of the thread, review 2). The board's numbers, as WorkingDots: 1.1 s ease-in-out, a 4 pt rise
// with opacity .45 to 1; Reduce Motion 1.6 s, opacity .35 to 1, no rise.
struct LayerWaveDots: View {
    var color: Color = Palette.pillWord(.working)
    /// kosmos#7348: true draws the dots still, with no animation (the room kept for the working line while hidden).
    var still = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var scheme
    @ScaledMetric(relativeTo: .footnote) private var size: CGFloat = 4

    var body: some View {
        DotLayers(color: UIColor(color), dark: scheme == .dark, size: size, still: still || reduceMotion)
            .frame(width: size * 3 + size * 0.75 * 2, height: size + 4)
            // Its bottom on the line's baseline, as WaveDots sits (a UIKit view gives SwiftUI no baseline of its own, and
            // measured in the simulator it hung about 5 pt below the words).
            .alignmentGuide(.firstTextBaseline) { $0[.bottom] }
            .accessibilityHidden(true)
    }

    struct DotLayers: UIViewRepresentable {
        let color: UIColor
        let dark: Bool
        let size: CGFloat
        let still: Bool
        func makeUIView(context: Context) -> Dots { Dots() }
        func updateUIView(_ v: Dots, context: Context) {
            v.set(color: color.resolvedColor(with: UITraitCollection(userInterfaceStyle: dark ? .dark : .light)).cgColor,
                  size: size, still: still)
        }
    }

    final class Dots: UIView {
        private let dots = (0..<3).map { _ in CALayer() }
        private var size: CGFloat = 4
        private var still = false
        private var running: (CGFloat, Bool)?

        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
            dots.forEach { layer.addSublayer($0) }
            // The system takes a layer's animations away when the app leaves the screen; they go back on return.
            NotificationCenter.default.addObserver(self, selector: #selector(restart), name: UIApplication.willEnterForegroundNotification, object: nil)
        }
        required init?(coder: NSCoder) { nil }

        func set(color: CGColor, size: CGFloat, still: Bool) {
            // Review 1: only on a change, and without the layer's implicit fade (a re-render or a theme switch snaps).
            if dots[0].backgroundColor != color {
                CATransaction.begin(); CATransaction.setDisableActions(true)
                dots.forEach { $0.backgroundColor = color }
                CATransaction.commit()
            }
            if self.size != size || self.still != still { self.size = size; self.still = still; setNeedsLayout() }
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            CATransaction.begin(); CATransaction.setDisableActions(true)
            for (i, d) in dots.enumerated() {
                d.frame = CGRect(x: CGFloat(i) * size * 1.75, y: bounds.height - size, width: size, height: size)
                d.cornerRadius = size / 2
            }
            CATransaction.commit()
            if running.map({ $0 != size || $1 != still }) ?? true { start() }
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window != nil { start() }
        }

        @objc private func restart() { start() }

        private func start() {
            running = (size, still)
            let period = still ? 1.6 : 1.1, low: Float = still ? 0.35 : 0.45
            // Review 1: the model opacity is set with no implicit animation beside the wave.
            CATransaction.begin(); CATransaction.setDisableActions(true)
            defer { CATransaction.commit() }
            for (i, d) in dots.enumerated() {
                d.removeAllAnimations()
                // Review 2: each part runs the whole half-loop (a part left at 0 runs Core Animation's 0.25 s default).
                let fade = CABasicAnimation(keyPath: "opacity")
                fade.fromValue = low; fade.toValue = Float(1); fade.duration = period / 2
                var parts: [CAAnimation] = [fade]
                if !still {
                    let rise = CABasicAnimation(keyPath: "transform.translation.y")
                    rise.fromValue = 0; rise.toValue = -4; rise.duration = period / 2
                    parts.append(rise)
                }
                let wave = CAAnimationGroup()
                wave.animations = parts
                wave.duration = period / 2
                wave.autoreverses = true
                wave.repeatCount = .infinity
                wave.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
                // Dot i is 0.16 s behind dot 0: its loop starts that far before its own beginning.
                wave.timeOffset = period - Double(i) * 0.16
                wave.isRemovedOnCompletion = false
                d.opacity = low
                d.add(wave, forKey: "wave")
            }
        }
    }
}

// kosmos#7101: the double-tap of a reply's post is the jump (a modifier, so posts that are not replies are untouched).
private struct ReplyJumpDefault: ViewModifier {
    let on: Bool
    let jump: () -> Void
    // kosmos#7864 slice 2: a post with a preview card gets a do-nothing default, as the chat's bubble has (#7014): without
    // one a double-tap falls through as a tap at the element's centre, which the card's picture now fills, and would open
    // the site. The link is opened from the post's "Links in this message" action (kosmos#10605). Other posts keep exactly what they had.
    var hasPreview = false
    func body(content: Content) -> some View {
        if on { content.accessibilityAction(.default, jump) }
        else if hasPreview { content.accessibilityAction(.default) {} }
        else { content }
    }
}

extension Notification.Name {
    // kosmos#7096: the room on screen for this project id scrolls to its newest post.
    static let roomScrollToEnd = Notification.Name("kosmos.roomScrollToEnd")
}
