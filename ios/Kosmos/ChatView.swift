import SwiftUI
import QuickLook
import PhotosUI
import UniformTypeIdentifiers

// kosmos#7008 (the iPhone plan's slice 3, first part): one agent's conversation, native, built to Mona Lisa's slice 3a
// spec (~/work/workers/monalisa/ios-design-2026-10-19/slice3a/SPEC.md, on the card). Reads and sends through
// BoardClient's own session to the Mac (the routes the board's chat uses). What this part does not draw (a question's
// buttons, a permission card, a file, older messages) is a way-through row that opens the agent's chat on the board,
// as the header's info button does. The layout and sending decisions are in BoardLogic.swift (tested).
struct ChatView: View {
    @ObservedObject var client: BoardClient
    let agent: Board.Agent
    let openOnBoard: () -> Void
    // kosmos#7267: the info button opens the agent's own page (Profile | AI Settings), not the board's copy of this chat.
    // kosmos#7034 reviews 1-2: the width the chat is laid out in, measured (it already leaves out a landscape notch's
    // margins, and it changes only once a rotation has happened), for the header title's cap.
    @State private var contentWidth: CGFloat = UIScreen.main.bounds.width
    @TwoPanes private var twoPanes   // kosmos#9002
    private var bubbleWidth: CGFloat { twoPanes ? contentWidth : UIScreen.main.bounds.width }
    // kosmos#8246: the failed sends already seen here, so only a send that fails while the chat is open buzzes.
    @State private var failedSeen: Set<String> = []
    @State private var failedSeenFor = ""   // the agent `failedSeen` was read for: another agent's set never counts as new
    @State private var infoOpen = false
    #if DEBUG
    static var sampleInfoOpened = false
    #endif
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var thread: Board.Thread?
    @State private var lastRead: Date?
    @State private var failedReads = 0
    // kosmos#7810: whether a read of the whole window has landed since this chat opened (until then the chat shows the
    // kept copy or the first small page, and loads no earlier pages), and that read's ETag for the next poll.
    @State private var fullRead = false
    @State private var threadTag: String?
    // The Mac's own reason it gave no conversation (a name it refuses, a history it could not read).
    @State private var refusal: String?
    @State private var loop: Task<Void, Never>?
    @State private var atBottom = true
    // kosmos#7265 (measured on the simulator, 10-27): the end marker leaving the screen was read as the person scrolling
    // up, but new rows push it off too, and a re-pin can land a row short, so a reader at the newest message was left
    // behind and never followed again. On iOS 18 only the person's own scroll (scroll phase interacting or decelerating)
    // moves atBottom; endVisible is the marker as it is, read when their scroll comes to rest.
    @State private var endVisible = true
    // kosmos#8221: the chat drawn by the UIKit list (ChatList) instead of the lazy SwiftUI one (kosmos#7420, 12-01: five
    // build-78 captures showed the lazy list blanking on every route into its height estimate, which this list does not use).
    // kosmos#9857 (Josh 12-03, build 84): an agent's chat always opens on the new (UIKit) list; the Settings switch is gone
    // and the value it stored is no longer read (the key is left in storage). Before the first read a chat shows
    // noThreadView (Loading, or why it cannot load), which draws no list. kosmos#9864: the old (lazy) list is deleted;
    // rooms draw with RoomView's own list.
    // kosmos#8221: bumped to send the UIKit list to the newest message (a send, New messages).
    @State private var uikitNewest = 0
    // kosmos#7645: where each drawn row is on the screen (iOS 26 and later), for the keyboard hold.
    @State private var rowTops = RowTops()
    #if DEBUG
    // kosmos#7609: set only by the DEBUG sample scroll-up once it has told the chat where the reader is; checks wait on it.
    @State private var sampleScrollRested = false
    @State private var sampleGoN = 0   // kosmos#9644 step 2: bumped once by KOSMOS_SAMPLE_GOTO (Debug only)
    @State private var sampleA11yResult: String?   // kosmos#8221 slice 11: KOSMOS_SAMPLE_A11YSCROLL's result, for its check
    @State private var sampleBounceLanded = false   // kosmos#11220: KOSMOS_SAMPLE_BOUNCELAND's message has landed (Debug only)
    static let sampleBounceLandOn = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_BOUNCELAND"] == "1"   // kosmos#11220
    static var sampleEarlierAsks = 0           // kosmos#8221 slice 16: pages of earlier messages asked for in this launch
    // kosmos#11146: KOSMOS_SAMPLE_DMPIN_FOCUS=1 (Debug) reports, on a hidden element, each focus the strip set after an
    // Unpin or Undo ("set undo"), for DmPinFocusUITests. VoiceOver does not run on a simulator, so this is what the app
    // asked for, not where VoiceOver went. The body never observes pinFocus itself: an onChange on it made the end-pull UI
    // checks time out reading the screen (EndPullUITests, three CI runs), and on a simulator it never changed anyway.
    static let samplePinFocusReport = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DMPIN_FOCUS"] == "1"
    @State private var samplePinFocusLog: [String] = []
    #endif
    // kosmos#11146: KOSMOS_SAMPLE_NOPINFOCUS=1 (Debug) is the control: Unpin and Undo ask for no focus at all.
    // Release reads false.
    #if DEBUG
    static let sampleNoPinFocus = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOPINFOCUS"] == "1"
    #else
    static let sampleNoPinFocus = false
    #endif
    // kosmos#8221 slice 16: KOSMOS_SAMPLE_NOTOPFIX=1 (Debug) is the control: a landing page leaves the top showing until the list
    // says otherwise, as before the slice. Release reads false.
    #if DEBUG
    static let sampleNoTopFix = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOTOPFIX"] == "1"
    #else
    static let sampleNoTopFix = false
    #endif
    // kosmos#8221 slice 17: KOSMOS_SAMPLE_NOREADFIRST=1 (Debug) is the control: after a delete or a moved answer the next page
    // is asked from the olderCount read before it, as before the slice. Release reads false.
    #if DEBUG
    static let sampleNoReadFirst = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOREADFIRST"] == "1"
    #else
    static let sampleNoReadFirst = false
    #endif
    // kosmos#8221: KOSMOS_SAMPLE_SCROLLUP for the UIKit list (conversationUIKit), read once. Release reads 0.
    #if DEBUG
    static let sampleScrollUp = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SCROLLUP"].flatMap(Int.init) ?? 0
    // kosmos#9644 step 2: the row KOSMOS_SAMPLE_GOTO asks the list for, by KOSMOS_SAMPLE_GOTO_MODE.
    static func sampleGoToId(_ ids: [String], ask: Int) -> String {
        switch ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_GOTO_MODE"] ?? "above" {
        case "near" where ask >= 2: return ids.count > 3 ? ids[ids.count - 3] : "no-such-row"
        case "missing": return "no-such-row"
        default: return ids.count > 25 ? ids[ids.count - 25] : "no-such-row"
        }
    }
    #else
    static let sampleScrollUp = 0
    #endif
    @State private var unseenNew = false
    // The words in the box. Kept here while the chat is open (typing redraws only the chat) and given to the client when
    // it goes, so leaving the chat never loses them.
    @State private var draftText = ""
    @State private var answering = false   // kosmos#10699: an answer tap in the air, set at the tap (a double tap sends once)
    // kosmos#8958: unsent drafts whose Dismiss is on its way to the Mac (their buttons are off meanwhile).
    @State private var dismissingDrafts: Set<String> = []
    // kosmos#7348: the text of the last send and when, so the box filling back with it is cleared again.
    @State private var lastSent: (text: String, at: Date)?
    // Reads are numbered: only one newer than the last shown is shown, so a slow earlier read never undoes a newer one.
    @State private var readsStarted = 0
    @State private var readShown = 0
    // kosmos#8221 slice 17: after a delete or a "moved" answer drops the earlier pages, no page is asked for until a read
    // started after the drop has been shown (its number is above this). Until then the chat's olderCount is the one from
    // before: a delete shifts the Mac's latest window by one, so a page asked from the old count brings a row the window
    // now holds too, drawn twice. The board reads the thread again before it paints (paintTalk after a delete).
    @State private var earlierWaitsForRead: Int?
    // The newest read whose window was shown (a whole thread or an unchanged one). A failed or refused read moves readShown
    // but not this, and only this lifts the wait above (review 1: a failed read left the old count in place).
    @State private var windowReadShown = 0
    // Shown on screen (not just alive in a hidden tab), and the client's forgetting count this chat was opened under.
    @State private var visible = false
    // kosmos#7354: a mark-read request is out, so the next read of the list does not send a second one.
    @State private var seenInFlight = false
    @State private var screenID = UUID()   // kosmos#11766: this chat's own entry in client.chatsShown
    @State private var epoch = 0
    @State private var lastPendingCount = 0
    // kosmos#7016: a lasting choice pressed once (armed until a second press, another press, 15 s, or leaving the chat),
    // the line a press left for its question (not sure it went, or the Mac's refusal), and the line over the composer
    // when a typed send waits for a press in the air.
    @State private var armed: Board.Armed?
    // The question a press may have answered (its buttons say so while it is up), and the conversation's line for a
    // press that did not go or may have gone.
    @State private var unsureKey: String?
    @State private var pressLine: String?
    // The question that line is about: it goes when a read shows that question gone.
    @State private var pressLineKey: String?
    @State private var composerNote: String?
    @State private var giphyWords: String?   // kosmos#11478: the /giphy preview open above the box, for these words
    @State private var giphySession = UUID()   // which /giphy the preview is: a later one replaces it, and the earlier one's Send is dropped
    // kosmos#7346 review: the reason a Send could not go, and the box text it was about; any other text clears it.
    @State private var blocked: (text: String, note: String)?
    @State private var phoneWarned: String?   // kosmos#9923: the words the phone-file line was shown for; an edit or a send clears it
    // kosmos#7136: the refusal a Try again wrote there, so a later one that works clears only its own line (dmRetrySend).
    @State private var retryNote: String?
    // kosmos#7136: rows sent again whose answer is in but whose next read is not: still drawn "sending…", so the stale
    // failed line cannot offer a second Try again before the read shows the row as it now is.
    @State private var retrySettling: Set<String> = []
    // kosmos#7016 part 3: the earlier messages loaded in this chat (the board's EARLIER, per open chat), whether the
    // top of the thread is on screen, and whether the first scroll to the newest message is done.
    @State private var earlier = Board.Earlier()
    // kosmos#8221 slice 14: bumped each time loaded earlier pages are dropped and started again (a moved read or gap fill, a delete, Try
    // again after a thread that kept moving), so the UIKit list can put a reader who was up in them at the top of what remains.
    @State private var earlierDropped = 0
    @State private var topVisible = false
    // kosmos#8221 slice 16: a page's rows have landed and the list has not yet said where the top is; no page is asked for
    // meanwhile. landings counts them, so the backstop in loadEarlier lets go only of its own.
    @State private var earlierLanding = false
    @State private var earlierLandings = 0
    // Review 4: an atTop change that came during the hold, kept for the backstop (the list's report says where the top is).
    @State private var topDuringHold: Bool?
    @State private var settledAtEnd = false
    // Review 3: whether the end marker has ever shown (atBottom starts true, so it alone cannot say the reader got there).
    @State private var endSeen = false
    // The conversation's items on screen now.
    @State private var onScreen: Set<String> = []
    // kosmos#7420 diagnostic: the list's size, the keyboard's height, the stack's width, and the report once one is made.
    @State private var diagViewport: CGSize = .zero
    @State private var diagKeyboard: CGFloat = 0
    // kosmos#7575: this chat open's sideways shifts, sent to the board once when it closes. A reference held in state:
    // a shift is counted in the middle of a layout, possibly every frame, and changing it must never redraw the chat.
    @State private var shifts = Board.ShiftBox()
    @State private var openCount = Board.ChatOpenCount()   // kosmos#7420
    @State private var endPull = EndPullDriver()   // kosmos#8072
    // kosmos#8283: the working line's height at this text size, read from its measuring copy (WorkingStrip), for endRoom.
    @State private var workingLineHeight: CGFloat = 16
    // kosmos#7420: the scroll view the chat sits in (set by ChatList's scroller callback), read only by the empty-list diagnostic.
    @State private var scrollBox = ScrollBox()
    @State private var diagContentWidth: CGFloat = 0
    @State private var diagReport: String?
    // kosmos#9634: "Send what happened": the report it was sent for with this occurrence's id (a retry sends the same id,
    // kept once), and where that send is. A report other than the one recorded here has not been sent: it reads ready.
    @State private var diagSendKey: (report: String, id: String)?
    @State private var diagSendState: Board.ChatDiagSend = .ready
    @State private var diagDone = false   // once per open chat, even after the line is dismissed
    @State private var diagRetrying = false   // kosmos#7420 review 5: one look is waiting for a scroll or a finger to end
    @State private var diagShownOnce = false   // review 2: the record starts at the chat's first showing, not each return
    // Review 4: when this conversation's messages arrived, and whether any row has drawn since, for the never-drawn case.
    @State private var diagThreadAt: Date?
    @State private var diagEverDrew = false
    @State private var diagTick = 0   // bumped when the last row leaves the screen (review 1)
    private var squeezed: Bool { Board.squeezedByKeyboard(listHeight: Double(diagViewport.height), keyboardUp: diagKeyboard > 0) }   // kosmos#9955
    @State private var squeezeEndedAt: Date?   // kosmos#9955
    #if DEBUG
    @State private var squeezeSkipSeen = false   // kosmos#9955: the sample-squeeze-skip mark (SqueezedChatUITests)
    #endif
    // kosmos#9955: what the checks skip: a squeeze, or one that just ended on a list not yet laid out again.
    private var squeezeHeld: Bool {
        Board.squeezeHeld(listHeight: Double(diagViewport.height), keyboardUp: diagKeyboard > 0, endedAgo: squeezeEndedAt.map { Date().timeIntervalSince($0) })
    }
    // kosmos#7016 part 2: each file card's state, and the file open in Quick Look.
    @State private var fileStates: [String: FileCardState] = [:]
    @State private var previewURL: URL?
    // The file Quick Look was given, kept apart so its removal never depends on which value a closure captured.
    @State private var openedFile: URL?
    @StateObject private var swipe = MessageFilesViewer()   // kosmos#11267: a message's files, swiped through
    // Bumped when the arm window or the answered lock ends, so the buttons redraw then.
    @State private var tick = 0
    // kosmos#7071: the + beside the composer (kosmos#7596: Camera, Photos or Files).
    @State private var photoPicks: [PhotosPickerItem] = []
    @State private var showPhotos = false
    @State private var previewing: OpenPicture?   // kosmos#7944: the waiting picture opened from its chip
    @State private var showFiles = false
    @State private var showCamera = false   // kosmos#7596
    // The account or computer the camera was opened under: a photo taken across a switch is never sent under the new one
    // (client.attach's epoch), however long the camera was open; it is dropped without a line, as a pick would be.
    @State private var cameraEpoch = 0
    // kosmos#7083: the agent's message the next send answers (the board's DM reply strip); the box's focus, taken by
    // Reply; the last reaction refusal shown (only it is cleared by the next reaction that goes); reactions in the air.
    @State private var replying: Board.ChatRow?
    @FocusState private var composerFocused: Bool
    // kosmos#7268: the emoji panel (in the keyboard's place while open), the glyph waiting to go in at the cursor, and
    // dictation into the box, as the project room's (RoomView).
    @State private var emojiOpen = false
    // kosmos#8045: the + tray, in the keyboard's place while open.
    @State private var trayOpen = false
    @State private var trayFromKeyboard = false
    @State private var trayHeight: CGFloat = 0
    @State private var trayModel = PhotoTrayModel()
    @State private var emojiInsert: ComposerExtras.Pick?
    @StateObject private var dictation = Dictation()
    @StateObject private var talk = TalkMode()   // kosmos#11644: hands-free turns, driving the dictation above
    @State private var reactNote: String?
    @State private var deleteNote: String?   // kosmos#7614 review 2: the delete's own line, cleared by a delete that works
    // kosmos#11129: the conversation's current decision (the board's DM_PIN, kosmos#11115), from the newest read that may
    // set it: the pin, whether its strip is opened to the whole message, the whole-message read for it, the Unpin's Undo
    // (a token per Unpin, so an older timer never takes a newer Undo away), and the read count when a pin, Unpin or Undo
    // was last answered (only a read started after it may replace the pin). One conversation's: another agent in place,
    // or another account or computer, clears them (resetPin).
    @State private var dmPin: Board.DMPin?
    @State private var dmPinOpen = false
    struct PinWhole: Equatable { let key: String; var whole: Board.DMPinWhole? }   // whole nil while its read is on its way
    @State private var dmPinFull: PinWhole?
    struct PinUndo { let pin: Board.DMPin; let token: Int }
    @State private var dmPinUndo: PinUndo?
    @State private var dmPinUndoToken = 0
    @State private var dmPinUndoBusy: Int?   // the token of the Undo whose re-pin is on its way
    @State private var dmUnpinBusy = false
    @State private var dmPinBusy = false     // a pin from the sheet is on its way; another waits for its answer
    // Bumped by resetPin. Each pin, Unpin, Undo and whole-message read keeps the value it started under and acts on its
    // answer only if it is unchanged: `agent` is a let, so a task's copy of the view still names the agent it started for.
    @State private var dmPinGen = 0
    enum PinFocus: Hashable { case unpin, undo }
    // VoiceOver's focus moves to the Undo after an Unpin, and back to Unpin after an Undo (the board's DM_PIN.focus),
    // since the button it was on has gone.
    @AccessibilityFocusState private var pinFocus: PinFocus?
    // kosmos#11146: focus is set on a drawn copy of its button. A request stands for Board.dmPinFocusWindow: a copy drawn
    // now takes it shortly after (Board.dmPinFocusSet), and every copy that appears in that time takes it again, since the strip's
    // re-measure after an Unpin or Undo can swap its plain lines for a scroll view (or back) and rebuild the button. Copies
    // are counted, not flagged, so the order of an old copy's onDisappear and a new one's onAppear does not matter.
    @State private var pinDrawn: [PinFocus: Int] = [:]
    @State private var pinFocusWanted: PinFocus?
    @State private var pinFocusToken = 0
    @State private var dmPinChangedAt: Int?
    @State private var dmPinNote: String?    // the line a pin refusal put under the composer, cleared by one that works
    @State private var dmPinRoutes = false   // a read from this Mac carried `pinned` (Thread.pinKnown): it can take a pin
    // The chat's own height, for the strip's cap. A reference, as Settings' (kosmos#9832), so a size change never redraws the
    // chat. The strip reads it when it is drawn, so its cap can lag a height change (the keyboard rising) until the next redraw.
    final class HeightBox { var value: CGFloat = 0 }
    @State private var chatHeight = HeightBox()
    @State private var diagAbove = HeightBox()   // kosmos#9002: the list's top in the chat's column, for the diagnostic
    @State private var diagStrip = HeightBox()   // kosmos#9002: the box's strip below the list, for the diagnostic
    private static let diagColumnSpace = "chatColumn"   // kosmos#9002: the column the diagnostic reads the list's top in
    @State private var pinLinesHeight: CGFloat = 0   // the strip's lines, measured, so it is as tall as they are
    // kosmos#11129: opening the strip goes to the pinned message when it is loaded (ChatList's goTo) and rings it for the
    // board's 1.8 s, as a room's reply jump does.
    @State private var pinGoTo: String?
    @State private var pinGoToCount = 0
    @State private var flashedRow: String?
    @State private var flashToken = 0
    @State private var reacting: Set<String> = []
    // kosmos#7089: the search field's words. The thread shows only the loaded rows they match (Board.chatFilter).
    @State private var query = ""
    // The field is on screen when the magnifier opened it or while it holds words (Mona Lisa's #7089 design): a search
    // that is on is never out of sight, and an empty one takes no room.
    @State private var searchOpen = false
    // Whether the reader was at the newest message when the magnifier opened the row, which pushes the thread down: it
    // is scrolled back there as the row opens, and the keyboard keeps it there.
    @State private var openedAtNewest = false
    // Counts clears, so a clear's delayed steps act only if no later clear came after it.
    @State private var clears = 0
    @FocusState private var searchFocused: Bool
    // A message went while the search was on: the line under the composer says it shows only if it matches. Last in
    // line, so a refused press or file is never hidden behind it.
    @State private var sentWhileSearching = false
    private var searching: Bool { Board.chatSearching(query) }
    // The row open or a search on: no earlier pages (the board's earlierNearTop), so editing the words, even back to
    // none, never loads one under the reader.
    private var searchMode: Bool { searchOpen || searching }
    // Whether this open of the search filtered the thread at some point: only then is the reader's place gone, and
    // putting the row away takes them to the newest message.
    @State private var filteredInMode = false

    // The agent as the list shows it now (its word and tone move with the board), or as it was tapped.
    private var shown: Board.Agent { client.agents.first { $0.session == agent.session } ?? agent }
    private var running: Bool { client.isRunning(agent) }
    private var lost: Bool { failedReads >= 3 }
    private var working: Bool { !lost && Board.tone(shown) == .working }
    private var pending: [Board.PendingSend] { client.pending[agent.session] ?? [] }
    private var widthShare: CGFloat { Self.bubbleWidthShare(typeSize) }
    /// kosmos#9832: one rule for a bubble's share of the pane, used by the chat and by the Settings text size preview.
    static func bubbleWidthShare(_ size: DynamicTypeSize) -> CGFloat { size.isAccessibilitySize ? 0.85 : CGFloat(Board.bubbleShare) }

    var body: some View {
        // Read here so the end of an arm window or an answered lock redraws the buttons (redraw(after:)).
        let _ = tick
        VStack(spacing: 0) {
            // kosmos#8055 review 5: an open chat covers the screen with Try again, so in a state waiting can cure it
            // tries again by itself (Board.heldRetryWait, BoardClient.retryUnderChat). Review 7: one loop for as long as
            // the chat is on screen, deciding at each wake, so it does not depend on SwiftUI seeing the state leave and
            // come back. It starts nothing away from the front, and stops when the tries run out (Board.heldRetryLimit).
            Color.clear.frame(height: 0)
                .task {
                    // Train 1 review 5: a chat coming on screen starts the counts over (BoardClient.heldStartOver).
                    client.heldStartOver()
                    while !Task.isCancelled {
                        guard client.heldHasStep, UIApplication.shared.applicationState == .active else {
                            try? await Task.sleep(nanoseconds: 2_000_000_000); continue
                        }
                        // A refusal out of tries gives up at once: its last wait has already passed.
                        if client.heldStillTrying {
                            try? await Task.sleep(nanoseconds: UInt64(Board.heldRetryWait(done: client.heldRetries) * 1_000_000_000))
                        }
                        guard !Task.isCancelled, client.heldHasStep, UIApplication.shared.applicationState == .active else { continue }
                        client.retryUnderChat()
                    }
                }
            if thread != nil, let note = bannerText { banner(note) }
            if let diagReport { diagLine(diagReport) }   // kosmos#7420
            if searchMode { searchBar }
            pinStrip   // kosmos#11129: the current decision, above the conversation (outside the list, so paging never moves it)
            ZStack(alignment: .bottom) {
                conversation
                // Not over a search: new messages are not followed then (follow), so it would offer a jump in a filtered list.
                if unseenNew && !searching { newMessagesCapsule }
            }
            .messagesVisibleArea()   // kosmos#7419 review 4: the lit message's hole stays above the composer's strip
            // kosmos#7346 (Josh 10-27, Mona Lisa's design): the message box sits on a solid strip down to the home indicator,
            // with messages fading into it; the inset keeps the newest message above the box.
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 0) {
                    if let line = composerNote ?? attachLine ?? pressLine ?? (sentWhileSearching ? Board.chatSentWhileSearching : nil) {
                        Text(line).font(.footnote).foregroundColor(composerNote == nil && attachLine == nil && pressLine != nil ? Palette.dangerWord : Palette.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            // Mona Lisa's spec: 16 pt side margins, 6 pt above the composer.
                            .padding(.horizontal, 16).padding(.top, 6).padding(.bottom, 6)
                            .background(Palette.chatGround)
                            .onAppear { UIAccessibility.post(notification: .announcement, argument: line) }
                            .onChange(of: line) { now in UIAccessibility.post(notification: .announcement, argument: now) }
                    }
                    if let words = giphyWords {
                        let session = giphySession
                        GiphyPreview(words: words, scope: .agent, keyboardUp: composerFocused || trayOpen || emojiOpen, owner: agent.session, client: client,
                                     send: { copied in
                                         guard giphySession == session else { return Giphy.couldNotSend(nil) }
                                         if client.pressing.contains(agent.session) { return Giphy.pressInAir }   // the computer's blocked()
                                         // The Reply open now, as the computer reads it at Send: closed meanwhile, the GIF answers nothing.
                                         let answering = replying
                                         replying = nil
                                         Haptics.sent()
                                         Task {
                                             if await client.post(copied.text, files: [Board.Attached(id: copied.id, name: copied.name)], replyTo: answering?.atRaw, to: agent) {
                                                 if searching { sentWhileSearching = true }   // as a typed send: it may not match the search
                                             } else {
                                                 // Kept back after all: the preview has gone, so the box's line says so, with the
                                                 // computer's way to send one again.
                                                 Haptics.failed()
                                                 composerNote = Giphy.notSentAgain(client.pressing.contains(agent.session) ? Board.choiceWaitLine : "That GIF was not sent")
                                             }
                                             await read()
                                         }
                                         return nil
                                     },
                                     close: { _ in if giphySession == session { giphyWords = nil } })
                            .id(session)
                    }
                    composer
                    photoTray
                }
                .background(GeometryReader { g in   // kosmos#9002: the strip's height, read by the diagnostic
                    Color.clear.onAppear { diagStrip.value = g.size.height }.onChange(of: g.size.height) { diagStrip.value = $0 }
                })
                // kosmos#7346 (Josh 10-27 19:59): solid behind and below the box, down to the home indicator, as Discord: no
                // message shows through or under it. The inset already ends the list above this strip.
                .background(Palette.chatGround.ignoresSafeArea(edges: .bottom))
                // Josh 10-27: "with a slide fade into it so it looks smooth": messages fade into the strip over fadeHeight above it,
                // never a hard edge. Drawn over the list, so it takes no room and no touches.
                .overlay(alignment: .top) {
                    LinearGradient(colors: [Palette.chatGround.opacity(0), Palette.chatGround], startPoint: .top, endPoint: .bottom)
                        .frame(height: ChatView.fadeHeight).offset(y: -ChatView.fadeHeight).allowsHitTesting(false).accessibilityHidden(true)
                }
                // kosmos#8283: the working line, drawn over the strip above the box.
                .overlay(alignment: .topLeading) {
                    WorkingStrip(endPull: endPull, working: working, name: shown.name, lineHeight: $workingLineHeight)
                }
            }
        }
        // kosmos#8045: the tray holds the keyboard's room while it is open (AttachMenu.swift, PhotoTrayFollowsKeyboard).
        .ignoresSafeArea(.keyboard, edges: trayOpen ? .bottom : [])
        .coordinateSpace(name: Self.diagColumnSpace)   // kosmos#9002: the diagnostic reads the list's top in this column
        .background(Palette.chatGround.ignoresSafeArea())
        // Mona Lisa's review: the tab bar would stack under the composer and take about 170pt, so it hides here.
        .hidesTabBarInOneColumn()
        .messageActionsHost()   // kosmos#7419: the one long-press sheet of this chat
        .messageLinksHost()   // kosmos#10605: the one Links sheet of this chat
        .environment(\.paneWidth, bubbleWidth)   // kosmos#9002: in two panes, the pane this chat is in; on a phone the screen, as always
        // (The list's rows take this width from ChatList's paneWidth input, not from here: run 51421088194 saw this value lag a fold.)
        .background(GeometryReader { g in
            Color.clear.onAppear { contentWidth = g.size.width; chatHeight.value = g.size.height }.onChange(of: g.size.width) { contentWidth = $0 }
                .onChange(of: g.size.height) { chatHeight.value = $0 }   // kosmos#11129: the pinned strip's cap
        })
        // kosmos#7034 build 11 reviews 2 and 4: the header star's stars, asked again on a switch to another computer.
        .task(id: client.chatEpoch) { await client.readStarsIfUnknown() }
        // kosmos#7864: link preview pictures are the large ones; on a memory warning they go, and drawn cards fetch theirs again.
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) { _ in
            client.dropPreviewImages()
        }
        .filePreview($previewURL)   // kosmos#8953: Quick Look, or WebFileView for a web page
        // Closed: the file it showed is removed from the phone (#7016 review 1).
        .onChange(of: previewURL) { now in
            if let was = openedFile, was != now { client.closed(was); openedFile = now }
        }
        .navigationBarTitleDisplayMode(.inline)
        .kosmosSolidTopBar(fade: false, ground: Palette.chatGround)   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar; its fade is on the conversation
        .toolbar {
            // kosmos#7424 (Josh 10-27 20:49): the name opens the same page as the menu's Profile and AI settings.
            ToolbarItem(placement: .principal) {
                // Review 3: the whole title is the tap target, at least 44 pt tall, gaps included.
                Button { infoOpen = true } label: { title.frame(minWidth: 44, minHeight: 44).contentShape(Rectangle()) }.buttonStyle(.plain)   // review 2: a short name is still a 44 pt target
                    .accessibilityLabel(shown.name)
                    .accessibilityValue(titleValue)
                    .accessibilityHint("Opens \(shown.name)\u{2019}s profile and AI settings")
                    .accessibilityIdentifier("chat-title")
            }
            // kosmos#10800 (Josh 12-11 07:59, option 2 of the drawing: "... Is perfect"): the star, search and info buttons
            // are one "..." menu in words, so the title has the bar's room. The standard menu, its items in this order.
            ToolbarItem(placement: .navigationBarTrailing) {
                Menu {
                    // kosmos#7034 (Mona Lisa, build 11), kept: no star item until this computer's stars are known, never a
                    // greyed one. The same save as the Agents row's swipe (BoardClient.toggleStar), whose own guard drops a
                    // second press however it arrives; a save still out is said in words, as the header star said it.
                    if client.canStar {
                        let starred = client.isStarred(agent.session)
                        Button {
                            Task {
                                // Review 1: the burst waits for the menu to close, as the Agents row's long-press menu does.
                                await client.toggleStar(agent.session, burstDelay: 0.35)
                                // Review 1 (#7034): a save that failed is said here, where it was pressed (the banner above
                                // the chat shows the same words), not only later on the Agents list.
                                if let note = client.starNote { UIAccessibility.post(notification: .announcement, argument: note) }
                            }
                        } label: {
                            Label(client.starring.contains(agent.session) ? "Saving\u{2026}" : (starred ? "Unstar" : "Star"),
                                  systemImage: starred ? "star.slash" : "star.fill")   // the Agents row's own
                        }
                    }
                    // kosmos#11485: mute this agent's notifications, the desktop chat header's bell in words. The same
                    // setting on the computer; a save that fails says so here and in the banner above the chat.
                    if client.canMute {
                        let muted = client.isMuted(agent.session)
                        Button {
                            Task {
                                let ran = !client.muting.contains(agent.session)   // a press while a save is out does nothing
                                await client.toggleMute(agent.session)
                                if ran, let note = client.muteNote, client.muteNoteAgent == agent.session { UIAccessibility.post(notification: .announcement, argument: note) }
                            }
                        } label: {
                            Label(client.muting.contains(agent.session) ? "Saving\u{2026}" : (muted ? "Unmute notifications" : "Mute notifications"),
                                  systemImage: muted ? "bell" : "bell.slash")
                        }
                    }
                    // kosmos#11644 (#11642): Talk mode lives in the header, never the input box (Josh 10-09 on Conversation mode).
                    Button { toggleTalk() } label: {
                        Label(talk.on ? "End Talk" : "Talk", systemImage: talk.on ? "waveform.slash" : "waveform")
                    }
                    Button {
                        // With the row already open it only puts the cursor back in the field.
                        let opening = !searchOpen
                        if opening { openedAtNewest = atBottom }
                        searchOpen = true
                        DispatchQueue.main.async {
                            searchFocused = true
                            if opening && openedAtNewest { NotificationCenter.default.post(name: .chatScrollToEnd, object: nil) }
                        }
                    } label: { Label("Search this chat", systemImage: "magnifyingglass") }
                    Button { infoOpen = true } label: { Label("Profile and AI settings", systemImage: "info.circle") }
                } label: {
                    Image(systemName: ChatView.moreSymbol).font(.system(size: 20)).foregroundColor(Palette.primary)
                        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .menuOrder(.fixed)
                // The menu's items are drawn by the system, which reads each item's own title (Unstar, Mute
                // notifications, Search this chat, Profile and AI settings); the agent they are about is this button's own words.
                .accessibilityLabel("More for \(shown.name)")
                .accessibilityIdentifier("chat-more")
            }
        }
        // kosmos#7267: on the chat itself, not inside the toolbar item (a link there is outside the navigation and
        // never pushes).
        .background(NavigationLink(isActive: $infoOpen, destination: {
            AgentInfoView(client: client, agent: agent, openOnBoard: openOnBoard)
        }, label: { EmptyView() }).hidden())
        // kosmos#8246: a message the computer refused, or that got no answer, buzzes once as it fails (a retry that fails
        // again buzzes again); "not confirmed" stays silent. Only the chat on screen buzzes (the same agent can be open
        // under two tabs); the set is kept current either way, seeded as the chat shows, and never compared across agents.
        .onChange(of: Board.failedPendingIDs(pending)) { now in
            if visible, failedSeenFor == agent.session, !now.subtracting(failedSeen).isEmpty { Haptics.failed() }
            failedSeen = now; failedSeenFor = agent.session
        }
        // A chat that changes agent in place starts from the new agent's failures (either order with the watch is safe).
        .onChange(of: agent.session) { s in
            failedSeen = Board.failedPendingIDs(pending); failedSeenFor = s; resetPin()   // kosmos#11129
            giphyWords = nil; giphySession = UUID()   // kosmos#11478: a preview belongs to the agent it was opened for
            if visible { client.chatShown(screenID, session: s) }   // kosmos#11766
        }
        #if DEBUG
        // KOSMOS_SAMPLE_INFO=profile|ai|files with KOSMOS_SAMPLE_OPEN: the sample agent's page, open, for the design shots.
        .onAppear {
            rowTops.isChat = true   // kosmos#7420: the height lines and the walk measure this chat's list, never a room's
            let env = ProcessInfo.processInfo.environment
            // Once a launch, so Back leaves the page (review 2: it pushed again each time the chat reappeared).
            if env["KOSMOS_SAMPLE_AGENTS"] == "1", env["KOSMOS_SAMPLE_INFO"] != nil, !ChatView.sampleInfoOpened {
                ChatView.sampleInfoOpened = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { infoOpen = true }
            }
        }
        #endif
        .onAppear {
            failedSeen = Board.failedPendingIDs(pending); failedSeenFor = agent.session   // kosmos#8246
            visible = true
            client.chatShown(screenID, session: agent.session)   // kosmos#11766
            // kosmos#7420 review 1 and 2: the record starts with this chat's first showing (a return from the info page keeps
            // what came before), and a list blank from its first draw is checked too, since no row ever leaves it.
            if !diagShownOnce {
                diagShownOnce = true; Self.diagRing = []; Self.trace("chat shown")
                // kosmos#8221 slice 5: which list draws it (one since kosmos#9864; the line stays, traces are read by it).
                Self.trace("list chosen: uikit")
            } else { Self.trace("chat back") }
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { diagTick &+= 1 }
            epoch = client.chatEpoch
            // kosmos#7420: this conversation gets no banner while it shows.
            if let host = client.switcherShown { PushNotificationManager.chatOnScreen = PushBridge.OpenChat(host: host, session: agent.session) }
            lastPendingCount = pending.count
            // Only into an empty box: if SwiftUI shows the chat again without having hidden it, the words being typed stay.
            if draftText.isEmpty { draftText = client.drafts[agent.session] ?? "" }
            startReading()
            markDmSeen()
            // kosmos#7575: the sender for this computer. The count is not reset here (review 3: a shift laid out before this
            // ran is kept); a return from the info page goes on with the same count.
            shifts.attach(send: shiftSender())
            openCount.shown(rowsDrawn: !onScreen.isEmpty)
            // kosmos#8072: pull past the newest message for a read. Only with the end marker showing and nobody searching.
            // kosmos#8283: on the UIKit list the working line's row is gone and the room under the newest message is the end
            // marker's alone: measured 11-09 at the true end of a long chat, at 14.5 the dots touched the newest message's time
            // line (-0.5 pt) with 21.5 pt above the box, so they rest 3 pt lower there.
            endPull.restsAbove = 11.5
            endPull.allowed = { endVisible && !searchMode }
            endPull.refresh = { _ = await read() }
            scrollBox.endPull = endPull
            if let shown = scrollBox.view { endPull.attach(to: shown) }
        }
        // kosmos#7354: on every read of the list while the chat is open, unread replies are marked read again, as the board's
        // paintTalk does on each poll; so one that failed is sent again, and replies landing while it is open are read.
        // kosmos#11766: the list as published, which is the one about to be shown. $agents sends before the property changes,
        // so reading client.agents here would see the read before.
        .onReceive(client.$agents) { markDmSeen(in: $0) }
        .onDisappear {
            visible = false
            // kosmos#11766: the info page over the chat hides it too, as `visible` above.
            client.chatHidden(screenID)
            // kosmos#8072: the closures hold this chat, so they go with it; coming back sets them again.
            endPull.cancelRead(); endPull.allowed = { false }; endPull.refresh = nil
            if !infoOpen { sendOpenCount() }
            if !infoOpen { sendShiftReport() }   // kosmos#7575 (review 1: the info page pushed over the chat is not a close)
            if !infoOpen { client.releasePreviewImages() }   // kosmos#7864: the pictures do not outlive the chat
            if PushNotificationManager.chatOnScreen?.session == agent.session { PushNotificationManager.chatOnScreen = nil }   // review 3: by session on purpose: a computer switch while open must never leave a stale value hiding banners; the cost is an extra banner
            armed = nil
            // A reading posture, not the chat's state: coming back shows the whole conversation (the board clears its
            // search on opening another agent). What the search changed goes with it here, not in onChange(of: query),
            // which need not run for a view that is off screen. Coming back, the whole thread lays out where the short one
            // was: settle it again, as clearing does.
            if filteredInMode { settledAtEnd = false }
            filteredInMode = false
            query = ""
            searchOpen = false
            openedAtNewest = false
            sentWhileSearching = false
            dictation.stop()   // kosmos#7268 review 2: before the draft is saved, so no late result is lost from it
            // Not into another account's chats: a draft from before a sign-out is dropped with the rest.
            if epoch == client.chatEpoch { client.drafts[agent.session] = draftText }
            loop?.cancel()
            loop = nil
        }
        .onChange(of: thread) { _ in recomputeHiddenHeads() }
        .onChange(of: query) { _ in sentWhileSearching = false }
        // Leaving an empty field puts it away; one with words stays (searching keeps it drawn).
        .onChange(of: searchFocused) { now in if !now && !searching && searchOpen { putSearchAway() } }
        .onChange(of: searching) { now in if now { filteredInMode = true } }
        // Putting away a search that filtered is reading at the bottom again: what loaded meanwhile is there to see.
        .onChange(of: searchMode) { now in
            guard !now && filteredInMode else { return }
            filteredInMode = false
            // Not when the search went with the conversation (an account reset empties both).
            guard visible && thread != nil else { return }
            let cleared = epoch
            clears += 1
            let clear = clears
            // The whole thread comes back at the place the short one left, usually its top: until the scroll to the
            // newest settles, that top is not a reader asking for earlier messages (as on opening). The end marker or
            // the top leaving settles it; a chat too short to scroll moves neither, so a second settles it then.
            settledAtEnd = false
            NotificationCenter.default.post(name: .chatScrollToEnd, object: nil)
            // Again a turn later, once the whole thread has laid out: the first can land short on estimated heights.
            DispatchQueue.main.async {
                if !searchMode && visible && epoch == cleared && clears == clear { NotificationCenter.default.post(name: .chatScrollToEnd, object: nil) }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                if !searchMode && visible && epoch == cleared && clears == clear && !settledAtEnd { settledAtEnd = true; loadEarlier("settled") }
            }
        }
        .onChange(of: earlier) { _ in recomputeHiddenHeads() }
        // Signed out, another account or another Mac: what this chat shows belongs to the one before, so it goes.
        .onChange(of: client.chatEpoch) { now in
            giphyWords = nil; giphySession = UUID()   // kosmos#11478: a /giphy preview belongs to the computer it was opened on
            diagDone = false; diagReport = nil   // kosmos#7420 review 1: another account or computer is a new chat
            diagThreadAt = nil; diagEverDrew = false   // review 4
            diagSendKey = nil; diagSendState = .ready   // kosmos#9634: a send for the chat before is not this one's
            // kosmos#7575 review 1: what one computer saw is dropped, never sent to another's board (deliberately lost).
            shifts.reset(); shifts.attach(send: shiftSender())
            openCount.reset(); if visible { openCount.shown(rowsDrawn: false) }
            dictation.reset(); emojiOpen = false; trayOpen = false   // kosmos#7268: another account's conversation starts clean
            epoch = now
            endSeen = false   // kosmos#7265 review 3: a rebuilt thread has not shown its end yet
            rowTops.reset(); endVisible = true   // kosmos#7265 review: a fresh chat's anchor
            thread = nil
            fullRead = false; threadTag = nil   // kosmos#7810
            // kosmos#11129: another account or computer's pin, its Undo and its whole words go; an answer still on its way
            // is dropped by its own epoch check.
            resetPin()
            replying = nil
            retryNote = nil
            retrySettling = []
            earlier = Board.Earlier()
            earlierWaitsForRead = nil   // kosmos#8221 slice 17
            earlierLanding = false; topDuringHold = nil; earlierLandings += 1   // kosmos#8221 slice 16: no hold or report carried into another chat
            settledAtEnd = false
            fileStates = [:]
            previewURL = nil
            openedFile = nil
            swipe.close()   // kosmos#11267
            armed = nil
            unsureKey = nil
            pressLine = nil
            composerNote = nil
            filteredInMode = false
            query = ""
            searchOpen = false
            openedAtNewest = false
            sentWhileSearching = false
            draftText = ""
            refusal = nil
            failedReads = 0
        }
        .onChange(of: scenePhase) { phase in
            Self.trace("app \(phase == .active ? "active" : phase == .background ? "background" : "inactive")")   // kosmos#7420
            // kosmos#7575 review 2: the report goes and the next count starts at once, so a shift laid out while away is kept.
            if phase == .background { loop?.cancel(); loop = nil; endPull.cancelRead(); sendShiftReport(); if visible { sendOpenCount() } else { openCount.reset() } }
            else if phase == .active, visible, loop == nil { startReading() }
            if phase == .active, visible { openCount.shown(rowsDrawn: !onScreen.isEmpty) }
            if phase == .active { diagBackInFront() }
        }
    }

    private var title: some View {
        let starred = client.canStar && client.isStarred(agent.session)
        // kosmos#10800 (Josh 12-11 08:00): the name only, centred; no status word under it. A starred agent keeps a small
        // gold star before its name (the drawing he picked), so the state shows with the star item folded into the menu.
        // The header's burst plays on it when a star is saved (StarredStar place "header", as the old header star did).
        // A state the chat says nowhere else is a line where the banner is (Board.chatStateLine).
        return HStack(spacing: 4) {
            if starred { StarredStar(place: "header", burst: client.burst(for: agent.session)).font(.caption).accessibilityHidden(true) }
            Text(shown.name).font(.headline).foregroundColor(Palette.primary).lineLimit(1)
        }
        // kosmos#7034 (Mona Lisa's long-name check, iPhone SE): a title whose full width does not fit beside the bar's
        // buttons is dropped by the system, not shortened, so it is capped at what is left and a long name ends in an
        // ellipsis. kosmos#10800: one button now on each side (back, and "..."), each about 44 pt plus its margins, so
        // the title is centred with about 68 pt taken from each side; 150 leaves a few points spare. Review 1: before iOS
        // 26 the back button carries its words ("Agents", about 95 pt), so the centred title gives up the wider side
        // twice: 210 there. Reasoned, not measured; the CI shots are iOS 26.5 only. Review 2 (#7034): the chat's own
        // measured width, not the screen's, so landscape margins count and a rotation is read after it happens.
        .frame(maxWidth: max(60, contentWidth - ChatView.titleRoomTaken))
    }

    // kosmos#10800 (Josh 12-11, point 2): the title shows the name only, and VoiceOver still hears the status with it, and
    // that the agent is starred. Set on the title's button (a value on the view inside a button's label does not reach it).
    private var titleValue: String {
        [client.canStar && client.isStarred(agent.session) ? "Starred" : nil, lost ? Board.statusWord(shown) : Board.toneWord(shown)]
            .compactMap { $0 }.joined(separator: ", ")
    }

    // Above a conversation already shown: the Mac's own reason, or that it stopped answering.
    private var bannerText: String? {
        // kosmos#7034 build 11 reviews 1-2: a star of THIS agent that did not save, said here too.
        // kosmos#10800: then a state the title no longer says (Board.chatStateLine), when a star note is not showing.
        guard lost else {
            // Review 1: before the conversation is read, a card may be about to show, so a question or permission waits.
            let state = Board.chatStateLine(shown, cardShown: thread.map { Board.chatSaysTheAsk($0, agent: shown) } ?? true)
            // Review 2: a star note the chat cannot dismiss never hides the state; both are said, the note first.
            let note = client.starNoteAgent == agent.session ? client.starNote : nil
            let muteNote = client.muteNoteAgent == agent.session ? client.muteNote : nil   // kosmos#11485: the same for a mute
            // Review 3: a refused press's words first, as before, and the state still under them.
            let both = [refusal, note, muteNote, state].compactMap { $0 }
            return both.isEmpty ? nil : both.joined(separator: "\n")
        }
        if let refusal { return refusal }   // as before: a refused press's words outrank the not-answering line
        // While the Mac is not answering, its line is the banner; the state it last sent is stale, and VoiceOver still
        // hears it in the title's value (titleValue).
        // kosmos#7416: when the Mac was last heard from only while the Mac itself is not answering (a chat can stop
        // reading on its own); the chat's own "Last checked" stays unless it says the same minute (Shell.saysLastChecked).
        // kosmos#8055 review 5: in a state where the computer is not the reason, the state's own line.
        if let held = client.phase.heldChatLine(twoPanes: twoPanes, trying: client.heldStillTrying) { return held }
        // Review 8: one of this chat's own tries is in flight.
        switch client.phase {
        case .starting, .connecting: if client.heldAnyTries { return Board.heldTryingWords }
        default: break
        }
        var heard: Double? = nil
        if case .unreachable = client.phase { heard = client.failingMacLastHeard }   // not phase.isUnreachable: fileprivate to TodayView
        let time = Shell.saysLastChecked(lastRead, lastHeard: heard)
            ? (lastRead.map { " Last checked \($0.formatted(date: .omitted, time: .shortened))." } ?? "") : ""
        return Shell.notUpdatingLine(client.failingMacName, lastHeard: heard) + time   // kosmos#7197: named
    }

    private func banner(_ text: String) -> some View {
        Text(text)
            .font(.footnote).foregroundColor(Palette.primary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(Palette.banner)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .padding(.horizontal, 16)
            .padding(.top, 8)
    }

    // MARK: - The conversation

    // One row of the conversation, with what the thread needs to know about it.
    private func row(_ item: Board.ChatItem) -> some View {
        return itemView(item).id(item.id)
            .modifier(RowTop(id: item.id, rows: rowTops))   // kosmos#7645: the keyboard hold reads the reader's row by this
            // Which rows are on screen, so a page landing above keeps the one the reader is on. 
            .onAppear { onScreen.insert(item.id); openCount.rows(empty: false); if !diagEverDrew { diagEverDrew = true } }
            .onDisappear {
                onScreen.remove(item.id)
                if onScreen.isEmpty { openCount.rows(empty: true) }
                if onScreen.isEmpty { diagTick &+= 1 }   // kosmos#7420: the diagnostic's check, only when the last row leaves
            }
    }

    // The UIKit list's room under the newest message: the box's fade plus 8 pt (#7346), or the working line drawn over the
    // strip (4 pt above it) with 6 pt clear of the message, whichever is more. 26 pt either way at the default size (the line
    // is 16); at the largest text the line covered 30 pt of the newest message without this (measured 11-09).
    private var endRoom: CGFloat { max(ChatView.fadeHeight + 8, workingLineHeight + 10) }

    @ViewBuilder private var conversation: some View {
        if let thread { conversationUIKit(thread) } else { noThreadView }
    }

    // kosmos#11220: KOSMOS_SAMPLE_BOUNCELAND's hook for the list (lands the sample message); nil unless that sample runs, and
    // always nil in a release build.
    private var sampleBounceLand: (() -> Void)? {
        #if DEBUG
        if Self.sampleBounceLandOn { return { sampleBounceLanded = true } }
        #endif
        return nil
    }

    // kosmos#8221 slice 1: the UIKit list. The same rows as the lazy list, in the same order, then the sends on their way and
    // the room at the end (the working line is drawn over the strip above the box, kosmos#8283). Kept at the newest message by
    // the list itself (ChatList); a reader higher up is told of new messages by the capsule. Later slices added earlier pages
    // (7), a reader's place as rows land above (3) and the pull past the end (9); build 79 added the blank check (diagCheckUIKit),
    // which reports and never repairs. The old (lazy) list's keyboard settled looks and rebuilds were deleted with it (kosmos#9864).
    @ViewBuilder private func conversationUIKit(_ thread: Board.Thread) -> some View {
        let loaded = Board.shownRows(earlier, thread: thread)
        let rows = Board.chatFilter(loaded, agentName: shown.name, query: query)
        let grouped = Board.chatItems(rows, pending: searching ? [] : pending, now: Date(), calendar: .current)
        let items = grouped.items
        let layout = grouped.places
        let byId = Dictionary(items.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let sends = pending
        // kosmos#8221 slice 7: a failed earlier page's line is the first cell, as it is the lazy list's first row.
        let failedTop: [String] = earlier.because != nil && !earlier.loading && !searchMode ? ["earlier-failed"] : []
        let top: [String] = failedTop + (thread.rows.isEmpty && pending.isEmpty ? ["empty"]
            : (searching && rows.isEmpty && !loaded.isEmpty ? ["nomatch"] : []))
        // Each id once: a diffable list throws on a repeat, and a row carried into the earlier
        // rows can share its id with one in the new read (parseRows numbers rows per read). The first is kept, as byId keeps it.
        var seen = Set<String>()
        #if DEBUG
        let sampleBounce: [String] = sampleBounceLanded ? ["sample-bounce"] : []   // kosmos#11220: the newest message, below the rest
        #else
        let sampleBounce: [String] = []
        #endif
        let ids = (top + items.map(\.id) + sampleBounce + sends.map(\.id) + ["end"]).filter { seen.insert($0).inserted }   // kosmos#8283: no working row
        // kosmos#8221 slice 2: KOSMOS_SAMPLE_SCROLLUP=<n> on this list too, the n-th row from the end put at the top 3 s
        // after opening (read by the list once, when it is made), with the same marker once it has come to rest.
        #if DEBUG
        let up = Self.sampleScrollUp
        let sampleUp: String? = up > 0 && items.count > up ? items[items.count - up].id : nil
        // kosmos#9644 step 2: KOSMOS_SAMPLE_GOTO=<seconds>: that long after the chat opens, the list is asked to go to a row
        // through its own input. KOSMOS_SAMPLE_GOTO_MODE: "above" (the default, the 25th message from the end), "near" (the
        // same ask first, so the reader is up the chat, then 1.5 s later the 3rd from the end, too near the end to reach the
        // middle: only that second ask is reported), "missing" (an id no row has).
        let sampleGo: (id: String, n: Int)? = sampleGoN > 0 ? (Self.sampleGoToId(items.map(\.id), ask: sampleGoN), sampleGoN) : nil
        #else
        let sampleUp: String? = nil
        let sampleGo: (id: String, n: Int)? = nil
        #endif
        // row() also records each row's place for the keyboard hold (RowTop), read in a list's content space; a hosted
        // cell has no such space, so those positions are not to be used here. Its heights are the row's own size, which the
        // blank check's report reads (kosmos#7420, build 79).
        ChatList(ids: ids, cell: { id in
            if let item = byId[id] { return AnyView(row(item)) }
            if let p = sends.first(where: { $0.id == id }) { return AnyView(pendingBubble(p, layout)) }
            switch id {
            case "empty": return AnyView(empty)
            case "earlier-failed": return AnyView(earlierFailedLine)
            case "nomatch": return AnyView(noMatch)
            case "end": return AnyView(Color.clear.frame(height: endRoom).accessibilityHidden(true))
            #if DEBUG
            // kosmos#11220: KOSMOS_SAMPLE_BOUNCELAND's message, 300 pt tall: far more than the list's 40 pt of slack at its end,
            // so landing it one message short is never counted as at the newest.
            case "sample-bounce":
                return AnyView(Text("Landed in the bounce").frame(maxWidth: .infinity, minHeight: 300, alignment: .bottomLeading)
                    .padding(.horizontal, 16))
            #endif
            default: return AnyView(EmptyView())   // an id with no cell draws nothing, never a gap
            }
        }, newest: uikitNewest, dropped: earlierDropped, goTo: pinGoTo.map { (id: $0, n: pinGoToCount) } ?? sampleGo, landing: earlierLandings, atEnd: { now in
            atBottom = now; endVisible = now
            Self.trace("uikit list: atBottom \(atBottom)")
            if now { unseenNew = false; endSeen = true; settledAtEnd = true }
        }, atTop: { now in
            // kosmos#8221 slice 7: the reader at the top asks for the page before, as the lazy list's top marker does.
            // kosmos#8221 slice 16 review 4: during a landing's hold this change may have been read before the landing (it is
            // queued, not numbered), so it is kept, not acted on: the list's report for the landing says where the top is.
            if earlierLanding { topDuringHold = now; Self.trace("earlier hold kept: top changed", ring: false); return }
            topVisible = now
            if now { loadEarlier("top") }
        }, topRead: { now, seen in
            // kosmos#8221 slice 16: where the top is after the rows changed, and the end of a landing's hold.
            // A reading from before the newest landing describes the rows before it, so it changes nothing (review 3).
            guard seen >= earlierLandings else { return }
            let held = earlierLanding
            earlierLanding = false
            topDuringHold = nil
            topVisible = now
            // Review 4: a reader still at the top after the landing (a chat too short to scroll) is asked for the page before.
            if held { Self.trace("earlier hold off: list read", ring: false); if now { loadEarlier("landed") } }
        }, scroller: { view in
            // kosmos#8221 slice 9: the pull past the newest message (#8072) on this list too. Its guard (allowed: at the
            // newest, not searching) reads endVisible, which this list's atEnd sets.
            // kosmos#7420 (build 79): the blank check's report reads this list's scroll view (its place, never moved by it).
            scrollBox.view = view
            endPull.attach(to: view)
        }, sampleUp: sampleUp, sampleRested: {
            #if DEBUG
            sampleScrollRested = true; Self.trace("debug scroll-up rested, atBottom \(atBottom)")
            #endif
        }, sampleA11y: { result in
            #if DEBUG
            sampleA11yResult = result
            #endif
        }, sampleBounceLand: sampleBounceLand, paneWidth: bubbleWidth, twoPanes: twoPanes)
        .kosmosTopFade(ground: Palette.chatGround)
        // kosmos#7420 (build 79, review 1): the report's size and keyboard numbers, measured on this list as the lazy list measures
        // its own, so a capture from here never reads "0x0" or "keyboard 0" with the keyboard up.
        .background(GeometryReader { g in
            Color.clear.onAppear { let before = squeezed; diagViewport = g.size; diagContentWidth = g.size.width; squeezeChanged(from: before) }
                .onChange(of: g.size) { now in let before = squeezed; diagViewport = now; diagContentWidth = now.width; Self.trace("viewport \(Int(now.width))x\(Int(now.height))"); squeezeChanged(from: before) }
                // kosmos#9002: the list's top in the chat's column (what is above it), read by the diagnostic
                .onAppear { diagAbove.value = g.frame(in: .named(Self.diagColumnSpace)).minY }
                .onChange(of: g.frame(in: .named(Self.diagColumnSpace)).minY) { diagAbove.value = $0 }
        })
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { n in
            // kosmos#9955: recorded whether or not this chat is on screen, so a keyboard that rose while it was kept alive off screen counts.
            let before = squeezed; diagKeyboard = Self.keyboardCover(n)
            squeezeChanged(from: before)   // a frame that now covers nothing ends it too
            guard visible else { return }
            Self.trace("keyboard up \(Int(diagKeyboard)) (atBottom \(atBottom))")
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            // kosmos#9955: cleared on screen or not, so a keyboard that went down elsewhere never reads as squeezing this list.
            let before = squeezed; diagKeyboard = 0
            if visible { Self.trace("keyboard down") }
            squeezeChanged(from: before)
        }
        // While a page loads the line floats over the top and takes no room, as on the lazy list (slice 7).
        .overlay(alignment: .top) { earlierLoadingLine }
        #if DEBUG
        .task {
            guard let after = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_GOTO"].flatMap(Double.init), sampleGoN == 0 else { return }
            try? await Task.sleep(nanoseconds: UInt64(after * 1_000_000_000))
            if !Task.isCancelled { sampleGoN = 1 }
            guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_GOTO_MODE"] == "near" else { return }
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            if !Task.isCancelled { sampleGoN = 2 }
        }
        .overlay(alignment: .bottomTrailing) {
            if sampleScrollRested {
                Color.clear.frame(width: 1, height: 1)
                    .allowsHitTesting(false)
                    .accessibilityElement().accessibilityLabel("sample scroll rested").accessibilityIdentifier("sample-scroll-rested")
            }
        }
        .overlay(alignment: .bottomLeading) {
            if let r = sampleA11yResult {
                Color.clear.frame(width: 1, height: 1)
                    .allowsHitTesting(false)
                    .accessibilityElement().accessibilityLabel("sample a11y scroll " + r).accessibilityIdentifier("sample-a11y-scroll")
            }
        }
        .overlay(alignment: .topTrailing) {
            if Self.samplePinFocusReport {
                Color.clear.frame(width: 1, height: 1)
                    .allowsHitTesting(false)
                    .accessibilityElement()
                    .accessibilityLabel("sample dm pin focus " + (samplePinFocusLog.isEmpty ? "nothing" : samplePinFocusLog.joined(separator: ", ")))
                    .accessibilityIdentifier("sample-dm-pin-focus")
            }
        }
        // kosmos#9955: a 1 pt mark once the blank check has skipped a list the keyboard left no height (or one just given it
        // back), so SqueezedChatUITests can tell that skip from a check that never looked. Sample agents only; unset at each
        // launch and never cleared while the app runs.
        .overlay(alignment: .topLeading) {
            if squeezeSkipSeen {
                Color.clear.frame(width: 1, height: 1)
                    .allowsHitTesting(false)
                    .accessibilityElement().accessibilityLabel("sample squeeze skip").accessibilityIdentifier("sample-squeeze-skip")
            }
        }
        #endif
        .onAppear {
            // kosmos#7420 (build 79, review 1): a return to the same chat (info page, another tab) runs this again, possibly before
            // the hosted cells' own onAppear, so drawn-once is kept, not reset; only a new chat clears it (chatEpoch, above).
            diagThreadAt = Date(); diagEverDrew = diagEverDrew || !onScreen.isEmpty
            openCount.messagesArrived(rowsDrawn: !onScreen.isEmpty)
            // kosmos#7420 (build 79): a list that never drew is looked at once the never-drew clock has passed, as on the lazy list,
            // and again later (review 2: with no row ever appearing, nothing else bumps the tick).
            let chatAt = epoch   // review 4: a look scheduled for one chat open does nothing in another
            for at in [Board.endNeverShownCheck, Board.endNeverShownCheck + 4] { DispatchQueue.main.asyncAfter(deadline: .now() + at) { if epoch == chatAt, visible { diagTick &+= 1 } } }
        }
        // kosmos#7420 (build 79): the new list's blank check, on the same tick the lazy list's uses (bumped by row() when the last
        // row leaves), at the same waits. It reports; it never moves the list.
        // kosmos#11478: a /giphy preview closing gives the list its room back; a list still showing nothing is then looked at.
        .onChange(of: giphyWords) { now in if now == nil, onScreen.isEmpty { diagLookAgain() } }
        .onChange(of: diagTick) { _ in
            for wait in Board.diagCheckWaits { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { diagCheckUIKit(count: items.count, newest: Board.newestRowIds(items)) } }
        }
        // A reader higher up is not moved by a new message; the capsule offers the jump (not over a search).
        .onChange(of: Board.followKey(thread)) { _ in if !atBottom && !searching { unseenNew = true } }
        // kosmos#8283: the agent starting to work raises no "New messages": its line shows above the box wherever the reader is.
        // Only a message just sent goes to the newest message, as on the lazy list (searching too).
        .onChange(of: pending.count) { n in
            // The same lines as the lazy list's, so a capture from either list reads alike.
            if visible {
                if n > lastPendingCount { Self.trace("send: \(pending.last?.text.count ?? 0) chars, pending \(pending.count) (atBottom \(atBottom), end \(endVisible))") }
                else if n < lastPendingCount { Self.trace("pending down to \(pending.count)") }
            }
            if n > lastPendingCount { uikitNewest &+= 1 }
            // kosmos#7420 (build 79, review 2): a send is when build 78 went blank (Josh 13:44), so the blank check looks after it too.
            if n > lastPendingCount { let chatAt = epoch; DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if epoch == chatAt, visible { diagTick &+= 1 } } }
            lastPendingCount = n
        }
        .onReceive(NotificationCenter.default.publisher(for: .chatScrollToEnd)) { _ in
            guard visible else { return }
            uikitNewest &+= 1
        }
    }

    // kosmos#9864 part 3: what a chat shows before its first read (Loading, a refusal, the computer not answering) and the
    // sends already on their way, with no list. Its own view, so removing the old (lazy) list does not take it.
    @ViewBuilder private var noThreadView: some View {
        VStack(spacing: 12) {
            Spacer()
            if let refusal {
                Text(refusal).font(.subheadline).foregroundColor(Palette.primary).multilineTextAlignment(.center)
                WayThroughRow(text: Text("Open this chat on your computer's board") + Text(" ") + Text(Image(systemName: Board.boardIcon)), action: openOnBoard,
                              spoken: "Open this chat on your computer's board")
            } else if lost {
                Text(Shell.macUnreachableTitle(client.failingMacName)).font(.headline).foregroundColor(Palette.primary)
                WayThroughRow(text: Text("Open this chat on your computer's board") + Text(" ") + Text(Image(systemName: Board.boardIcon)), action: openOnBoard,
                              spoken: "Open this chat on your computer's board")
            } else {
                SweepDots(scales: false)
                Text("Loading the conversation\u{2026}").font(.footnote).foregroundColor(Palette.secondary)
            }
            Spacer()
            // A message sent before any conversation was read is still shown, with its not-sent line if it fails.
            VStack(spacing: 0) { pendingBubbles([:]) }
        }
        .padding(.horizontal, 32)
        .frame(maxWidth: .infinity)
    }

    private func dayHeader(_ label: String) -> some View {
        Text(label).font(.caption.weight(.semibold)).foregroundColor(Palette.secondary)
            .frame(maxWidth: .infinity)
            .padding(.top, 16).padding(.bottom, 8)
            .accessibilityAddTraits(.isHeader)
    }

    // A place missing from the layout (no conversation read yet, a search, no row coming) is drawn as before: its own run, last.
    @ViewBuilder private func pendingBubbles(_ layout: [String: Board.PendingPlace]) -> some View {
        ForEach(pending) { p in pendingBubble(p, layout) }
    }

    // One send on its way, with its day line when it starts a day (kosmos#8221: a cell of its own in the UIKit list).
    @ViewBuilder private func pendingBubble(_ p: Board.PendingSend, _ layout: [String: Board.PendingPlace]) -> some View {
        let place = layout[p.id] ?? Board.PendingPlace(day: nil, first: true, last: true)
        if let day = place.day {
            dayHeader(day)
        }
        PendingBubble(item: p, widthShare: widthShare, line: Board.notSentLine(agentRunning: running, name: shown.name),
                      retry: { sendWhenFree { await client.retry(p.id, to: agent) } },
                      delete: { client.discard(p.id, for: agent.session) },
                      head: headFor(replyTo: p.replyTo), headHidden: pendingHeadsHidden.contains(p.id),
                      dropReply: p.replyTo != nil && Board.replyRefusedForGood(failedReason(p))
                          ? { sendWhenFree { await client.retryWithoutReply(p.id, to: agent) } } : nil,
                      lastOfRun: place.last)
            .padding(.top, place.first ? 10 : 2)
            .id(p.id)
    }

    // kosmos#7265 (measured on the simulator 10-27, sim7265/r12 and r13): on iOS 17 and later the chat is anchored on a
    // message id (SwiftUI's scroll position) instead of on positions. Rows above the reader are drawn lazily with
    // estimated heights, and every read re-estimated them, so the view wandered (226, then 256, then 238 in one run) and
    // rows overlapped; anchored on an id, a scrolled-up reader holds still while messages arrive, and a reader at the
    // newest message (anchored on the end marker) follows each one. iOS 16 keeps the eager newest rows instead.
    // Debug: KOSMOS_SAMPLE_NOPOSID=1 runs the iOS 16 path, as the control.
    static let idAnchor: Bool = {
        guard #available(iOS 17.0, *) else { return false }
        #if DEBUG
        return ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOPOSID"] != "1"
        #else
        return true
        #endif
    }()

    // kosmos#7346: how far above the solid strip messages fade into it. The end marker and the New messages button
    // are both set from it, so changing it can never hide the newest message under the fade.
    static let fadeHeight: CGFloat = 18
    // kosmos#10800: the "..." button of the chat's and the room's bar. On iOS 26 the bar draws each button in its own glass
    // circle, so the bare dots; before it, the standard circled dots, which is the button's only outline there.
    static var moreSymbol: String { if #available(iOS 26.0, *) { return "ellipsis" } else { return "ellipsis.circle" } }
    static var titleRoomTaken: CGFloat { if #available(iOS 26.0, *) { return 150 } else { return 210 } }
    // The list's padding above its first row and below the end marker (#7420).
    static let listPadV: CGFloat = 12
    // TestFlight 37 review 1: how long the blank check waits to confirm a blank before it reports.
    static let blankConfirm: Double = 0.5

    // kosmos#7265: iOS 18 reports the scroll phase, which tells the person's scroll from rows moving under them.
    static var followsScrollPhase: Bool { if #available(iOS 18.0, *) { return true } else { return false } }

    // kosmos#9955: called after each write that can start or end a squeeze, with the value read just before it, so each
    // change is acted on once (a will-show and a size change for one keyboard each see the other's write).
    private func squeezeChanged(from before: Bool) {
        if !before && squeezed { openCount.squeezeStarted() }
        if Board.squeezeEnded(before: before, after: squeezed) { squeezeEndedAt = Date(); lookAfterSqueeze() }
    }

    // kosmos#9955: a look at the list once a squeeze has ended and the list has laid out, since the checks skipped it meanwhile
    // (a delayed re-check that met the squeeze returned without one). It needs an active app: one that left gave up the look.
    private func lookAfterSqueeze(tries: Int = 0) {
        if tries == 0 { openCount.squeezeEnded() }   // the blank clock restarts
        let chatAt = epoch
        DispatchQueue.main.asyncAfter(deadline: .now() + Board.squeezeLookEvery) {
            guard epoch == chatAt, visible, onScreen.isEmpty, scenePhase == .active else { return }   // the app going to the background posts a will-hide
            // A list still laying out after the keyboard went down is given up to three looks (1.8 s) to regain its height;
            // past that a list with no height and no keyboard is checked as the fault it is (rebuilds bounded as ever). A list
            // with height is handed to the detector at once (diagTick), whose own preconditions and later checks then govern.
            if diagViewport.height < 1, tries < Board.squeezeLooks - 1 { lookAfterSqueeze(tries: tries + 1); return }
            diagTick &+= 1
        }
    }

    // kosmos#9955: the height a will-show takes from the screen (Board.keyboardCover); the room reads it too.
    static func keyboardCover(_ n: Notification) -> CGFloat {
        let f = n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
        return CGFloat(Board.keyboardCover(frameHeight: Double(f?.height ?? 0), frameMinY: Double(f?.minY ?? 0), screenHeight: Double(UIScreen.main.bounds.height)))
    }

    private func diagLookAgain() {
        guard !diagRetrying else { return }
        diagRetrying = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { diagRetrying = false; diagTick &+= 1 }
    }

    // kosmos#7420: back in front with nothing on screen: the time away does not count, since iOS can draw the list by itself on the way
    // back (Josh 11-05 12:57). The never-drew clock starts again, and a check runs once it has passed.
    private func diagBackInFront() {
        // kosmos#7420 (build 79, review 6): the new list can set endSeen before any row draws, so it is looked at again regardless.
        guard visible, diagThreadAt != nil, onScreen.isEmpty else { return }
        diagThreadAt = Date()
        DispatchQueue.main.asyncAfter(deadline: .now() + Board.endNeverShownCheck) { diagTick &+= 1 }
    }

    // kosmos#9002: the column line, from the app's active scene (else its first) and that scene's key window at the normal
    // level (else its first shown window at that level, else its first).
    private func diagColumnLine() -> String {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
            ?? UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        let win = scene?.windows.first { $0.isKeyWindow && $0.windowLevel == .normal } ?? scene?.windows.first { !$0.isHidden && $0.windowLevel == .normal } ?? scene?.windows.first
        let size = win?.bounds.size ?? .zero
        let safe = win?.safeAreaInsets ?? .zero
        return Board.columnLine(column: Double(chatHeight.value), window: (Double(size.width), Double(size.height)),
                                safe: (Double(safe.top), Double(safe.bottom)), twoPanes: twoPanes,
                                above: Double(diagAbove.value), list: Double(diagViewport.height), strip: Double(diagStrip.value))
    }

    // kosmos#7420 (build 79): the report's lines up to its recent events, kept in the shape the board reads.
    // "list" names the list (one since kosmos#9864) and the anchor reads nil, so a capture reads as older ones did.
    private func diagLines(why: String, count: Int, newest: [String]) -> [String] {
        let info = Bundle.main.infoDictionary
        let anchor = Board.anchorKind(nil)   // kosmos#9864: the UIKit list names no anchor; the line keeps its place for the board
        return ["Kosmos iPhone chat diagnostic (kosmos#7420)",
                     "what: \(why)",
                     "app \(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?")), iOS \(UIDevice.current.systemVersion)",
                     "list \(Int(diagViewport.width))x\(Int(diagViewport.height)), stack width \(Int(diagContentWidth)), keyboard \(Int(diagKeyboard))",
                     "messages \(count), on screen \(onScreen.count), end showing \(endVisible), top showing \(topVisible), at newest \(atBottom)",
                     "chat list uikit, anchor \(anchor), id anchor \(Self.idAnchor), searching \(searchMode), keyboard focus \(composerFocused)",
                     scrollBox.reading()?.line ?? "scroll: no scroll view found",
                     // kosmos#7420 (12-01): build 76 missed the end by 2407 pt, and by 2244 pt after a rebuild whose estimate was six times
                     // smaller, so the miss looks like the newest rows' own heights. The line gives their heights as last recorded, or that none was.
                     Board.newestHeights(newest, heights: rowTops.height, kept: !KeyboardHold.Probe.off),
                     diagColumnLine(),   // kosmos#9002
                     ]
    }

    // kosmos#7420 (build 79): the new list's blank check, so a blank there is not invisible. It reports and never repairs:
    // nothing in this list lands by an estimate. Once per chat open (diagDone), after
    // the same looks as the lazy list's (diagCheckWaits) and blankConfirm again, so a list empty for an instant (a page of
    // earlier messages landing, the rows reconfigured) is never reported. Needs rows to have drawn in this open, or the
    // messages to have been here over endNeverShownAfter. onScreen counts hosted cells' onAppear, which prefetching can keep
    // set off screen, so this check can miss a blank.
    private func diagCheckUIKit(count: Int, newest: [String]) {
        if onScreen.isEmpty, visible, count > 0, !diagDone, squeezeHeld {   // kosmos#9955: a look again comes when the squeeze ends (squeezeChanged)
            if Self.diagRing.last?.contains("diag: keyboard leaves the list no height") != true { Self.trace("diag: keyboard leaves the list no height, not acting") }
            #if DEBUG
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1" { squeezeSkipSeen = true }   // the sample-squeeze-skip mark
            #endif
            return
        }
        // kosmos#11478: an open /giphy preview can leave the list no room for a row (with the keyboard up, and in landscape or at large
        // text even with it down). That is the preview's doing, not a blank; the look again comes when the preview closes (the
        // onChange on giphyWords).
        if onScreen.isEmpty, visible, count > 0, !diagDone, giphyWords != nil {
            if Self.diagRing.last?.contains("diag: the GIF preview leaves the list no room") != true { Self.trace("diag: the GIF preview leaves the list no room, not acting") }
            return
        }
        // Review 1: not endNeverShown, which needs endSeen false; this list's atEnd can set endSeen before any row draws, and a
        // return to the chat keeps it, so a blank would never pass. The messages having been here past the clock is enough.
        let settled = (diagThreadAt.map { Date().timeIntervalSince($0) } ?? 0) > Board.endNeverShownAfter
        // Review 3: a send's bubble is not a row (onScreen counts rows only), so a tall send filling the screen at the end is not a
        // blank: the same exemption as the lazy list's (Board.listBlank's endShowing and sending).
        let sendShowing = endVisible && !pending.isEmpty
        // Review 5: as on the lazy list, never under a finger or a fling (cells are being reconfigured); look again once it rests.
        if onScreen.isEmpty, visible, !diagDone, scrollBox.underFinger { diagLookAgain(); return }
        guard visible, scenePhase == .active, !searchMode, !diagDone, onScreen.isEmpty, !sendShowing, count > 0, thread != nil, diagEverDrew || settled else {
            if onScreen.isEmpty, visible, count > 0, !diagDone, Self.diagRing.last?.contains("diag: blank, not yet acting") != true {
                Self.trace("diag: blank, not yet acting (uikit): drew \(diagEverDrew), end seen \(endSeen), app active \(scenePhase == .active), search \(searchMode)")
            }
            return
        }
        let chatAt = epoch
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.blankConfirm) {
            guard epoch == chatAt, visible, scenePhase == .active, !searchMode, !diagDone, onScreen.isEmpty, !(endVisible && !pending.isEmpty),
                  !squeezeHeld,
                  giphyWords == nil,   // kosmos#11478: a preview opened during the wait
                  !(thread?.rows.isEmpty ?? true) else { return }
            guard !scrollBox.underFinger else { diagLookAgain(); return }   // a finger that arrived during the wait
            diagDone = true
            Self.trace("diag: no message on screen (uikit), reported, not repaired")
            diagReport = (diagLines(why: "no message on screen", count: count, newest: newest) + ["recent events:"] + Self.diagRing).joined(separator: "\n")
            announceDiag()
        }
    }

    // kosmos#7575: when this chat open had a sideways shift, one report to the person's board (numbers and kind words,
    // never text), then nothing more until the chat opens again. One try, nothing kept on the phone.
    private func sendShiftReport() { shifts.flush() }

    // What sends a box's report: only to the computer it was counted on (review 1), with a little background time asked
    // of iOS so a report sent as the app goes away can land (review 2); still one try. Held by the box, so a chat closed
    // under its info page still sends (review 2).
    private func shiftSender() -> (Board.ChatShiftReport, Date) -> Void {
        let client = self.client, epoch = client.chatEpoch
        return { report, openedAt in
            Task { @MainActor in
                guard report.shifts > 0, epoch == client.chatEpoch else { return }
                let info = Bundle.main.infoDictionary
                let app = "\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
                let body = report.body(app: app, ios: UIDevice.current.systemVersion, model: Board.deviceModel(),
                                       countSeconds: Date().timeIntervalSince(openedAt))
                ChatView.trace("shift report sent")
                var task = UIBackgroundTaskIdentifier.invalid
                task = UIApplication.shared.beginBackgroundTask(withName: "chat-shift") {   // review 3: ended if time runs out
                    if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
                }
                _ = await client.throughMac { Board.chatShiftRequest(mac: $0, body: body) }
                if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
            }
        }
    }

    // kosmos#7420: as the shift report: one try, with a little background time, only to the computer it was counted on.
    private func sendOpenCount() {
        let info = Bundle.main.infoDictionary
        let app = "\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
        // The epoch this chat holds, not the client's now: a change not yet seen here means this count is another computer's.
        guard epoch == client.chatEpoch else { openCount.reset(); return }
        // A search with no matches, and unsent messages filling the screen, draw no rows either.
        let excused = searchMode || (endSeen && endVisible && !pending.isEmpty)   // a squeeze is judged by openCount (kosmos#9955)
        guard let body = openCount.finish(hasRows: !(thread?.rows.isEmpty ?? true), excused: excused, app: app) else { return }
        // kosmos#8221 slice 6: a UIKit-list showing goes to its own path and the board counts it apart from the lazy list's.
        // Its rows report through row() inside reused hosted cells; measured faithful 11-08 (plan uikitlist-s6-8221, step 1).
        let client = self.client, sentAt = epoch, uikit = true
        Task { @MainActor in
            guard sentAt == client.chatEpoch else { return }
            var task = UIBackgroundTaskIdentifier.invalid
            task = UIApplication.shared.beginBackgroundTask(withName: "chat-open") {
                if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
            }
            _ = await client.throughMac { Board.chatOpenRequest(mac: $0, body: body, uikit: uikit) }
            if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
        }
    }

    private var diagWords: String { "This conversation did not draw properly." }   // kosmos#9864: "was rebuilt" went with the old list
    private func announceDiag() { UIAccessibility.post(notification: .announcement, argument: diagWords + " A Send button above the messages sends the details to your computer, if you choose.") }

    // The line that offers it: what happened in plain words, and Send. Stacked at the largest text sizes (review 1).
    // kosmos#9634 (Josh 12-01): one tap sends the report to the person's own computer; Sending, then a check mark and Sent
    // only on the computer's answer that it kept it. Not kept: it says so, the report stays, and the share sheet is offered.
    private func diagLine(_ report: String) -> some View {
        let close = Button { diagReport = nil } label: {
            Image(systemName: "xmark").font(.footnote).frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).foregroundColor(Palette.secondary).accessibilityLabel("Dismiss").accessibilityIdentifier("chat-diag-dismiss")
        let state = diagSendKey?.report == report ? diagSendState : .ready
        let words = Text(state == .failed || state == .refused ? diagWords + " " + Board.chatDiagFailedWord : diagWords).font(.footnote).foregroundColor(Palette.primary)
        let action = diagAction(report, state: state)
        return Group {
            // A failed send has two buttons: below the words, as at the largest text sizes, so none is squeezed on a phone.
            if typeSize.isAccessibilitySize || state == .failed || state == .refused {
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

    // kosmos#9634: the banner's control for each state of the send.
    @ViewBuilder private func diagAction(_ report: String, state: Board.ChatDiagSend) -> some View {
        switch state {
        case .ready:
            Button { sendDiag(report) } label: { Text(Board.chatDiagSendWord).font(.footnote.weight(.semibold)) }
                .accessibilityIdentifier("chat-diag-send")
        case .sending:
            HStack(spacing: 6) { SweepDots(scales: false); Text(Board.chatDiagSendingWord).font(.footnote).foregroundColor(Palette.secondary) }
                .accessibilityElement(children: .combine).accessibilityIdentifier("chat-diag-sending")
        case .sent:
            Label(Board.chatDiagSentWord, systemImage: "checkmark").font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                .accessibilityIdentifier("chat-diag-sent")
        case .failed:
            HStack(spacing: 10) {
                Button { sendDiag(report) } label: { Text(Board.chatDiagRetryWord).font(.footnote.weight(.semibold)) }
                    .accessibilityIdentifier("chat-diag-retry")
                ShareLink(item: report, subject: Text("Kosmos chat diagnostic")) { Text(Board.chatDiagShareWord).font(.footnote.weight(.semibold)) }
                    .accessibilityIdentifier("chat-diag-share")
            }
        case .refused:
            ShareLink(item: report, subject: Text("Kosmos chat diagnostic")) { Text(Board.chatDiagShareWord).font(.footnote.weight(.semibold)) }
                .accessibilityIdentifier("chat-diag-share")
        }
    }

    // kosmos#9634: one try per tap, on the road the shift report uses (only to the computer this chat is open on, with a
    // little background time asked of iOS). The id stays with the report, so "Try again" after an answer that never
    // arrived is kept once. The state moves to sent only on the computer's answer (Board.chatDiagResult).
    private func sendDiag(_ report: String) {
        if diagSendKey?.report != report { diagSendKey = (report, UUID().uuidString); diagSendState = .ready }
        guard let key = diagSendKey, diagSendState != .sending, diagSendState != .sent, diagSendState != .refused else { return }
        diagSendState = .sending
        let info = Bundle.main.infoDictionary
        let app = "\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
        let body = Board.chatDiagBody(id: key.id, report: report, rebuilt: false, uikit: true, app: app,
                                      ios: UIDevice.current.systemVersion, model: Board.deviceModel())
        let client = self.client, sentAt = epoch
        Self.trace("diag: sending the report")
        Task { @MainActor in
            // As the shift report: only to the computer this chat holds (a change not yet seen here is another's).
            guard sentAt == client.chatEpoch else {
                Self.trace("diag: report not sent, the chat changed")
                if diagSendKey?.id == key.id { diagSendState = .failed }
                return
            }
            var task = UIBackgroundTaskIdentifier.invalid
            task = UIApplication.shared.beginBackgroundTask(withName: "chat-diag") {
                if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
            }
            var answer: (Data, HTTPURLResponse)?
            var sampled = false
            #if DEBUG
            // The sample board has no computer, so KOSMOS_SAMPLE_DIAG_ANSWER=kept or refused answers as a board would,
            // after a moment, and nothing is sent (ChatDiagSendUITests). A Debug build only; anything else sends.
            if let sample = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DIAG_ANSWER"], sample == "kept" || sample == "refused" {
                try? await Task.sleep(nanoseconds: 2_500_000_000)   // long enough for a test to see Sending
                let kept = sample == "kept"
                let url = URL(string: "https://sample.invalid/api/phone/chat-diag")!
                answer = HTTPURLResponse(url: url, statusCode: kept ? 200 : 500, httpVersion: nil, headerFields: nil)
                    .map { (Data((kept ? #"{"ok":true}"# : #"{"error":"we could not keep that report"}"#).utf8), $0) }
                sampled = true
            }
            #endif
            if !sampled { answer = await client.throughMac { Board.chatDiagRequest(mac: $0, body: body) } }
            if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
            guard diagSendKey?.id == key.id else { return }   // a newer report since: this answer is not its
            let result = Board.chatDiagResult(status: answer?.1.statusCode, data: answer?.0)
            diagSendState = result
            Self.trace(result == .sent ? "diag: report sent" : "diag: report not sent")
            // Said only while the banner still shows this report: closed, or another chat, says nothing.
            if visible, diagReport == report {
                UIAccessibility.post(notification: .announcement, argument: result == .sent ? Board.chatDiagSentWord : Board.chatDiagFailedWord)
            }
        }
    }

    // kosmos#7420 (Josh 10-27, the list went black on his phone and never on the simulator): the last few dozen scroll
    // events, always kept in memory (numbers and event names only, never message text), for the diagnostic below.
    static var diagRing: [String] = []
    static let diagStart = Date()
    static func trace(_ line: @autoclosure () -> String, ring: Bool = true) {
        let said = line()
        if ring {   // kosmos#7420: the Debug height lines (twice a second) stay out of the 80-line ring the report reads
            diagRing.append(String(format: "%.2f ", Date().timeIntervalSince(diagStart)) + said)
            if diagRing.count > 80 { diagRing.removeFirst(diagRing.count - 80) }
        }
        #if DEBUG
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_TRACE"] == "1" {
            let text = String(format: "TRACE %.2f ", Date().timeIntervalSince1970.truncatingRemainder(dividingBy: 1000)) + said + "\n"
            // Appended to Documents/trace.txt, pulled out with simctl get_app_container (stderr never reached a file).
            let url = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("trace.txt")
            if let h = try? FileHandle(forWritingTo: url) { h.seekToEndOfFile(); h.write(Data(text.utf8)); try? h.close() }
            else { try? Data(text.utf8).write(to: url) }
        }
        #endif
    }

    // kosmos#7354: while the chat is open and the list given (the read about to be shown, else the client's) has unread
    // replies from this agent, the board's own read cursor is moved (server.js dmSeen), so the count on its avatar clears
    // everywhere; only then, as the board sends it only when dmUnread is above 0.
    private func markDmSeen(in agents: [Board.Agent]? = nil) {
        let row = (agents ?? client.agents).first { $0.session == agent.session }
        // kosmos#8024: a needs-you to acknowledge counts too; a question usually comes with no unread reply.
        let ackDue = row?.openAckDue ?? false
        guard visible, (row?.dmUnread ?? 0) > 0 || ackDue, !seenInFlight else { return }
        seenInFlight = true
        let session = agent.session
        Task {
            _ = await client.throughMac { Board.dmSeenRequest(mac: $0, session: session) }
            seenInFlight = false
        }
    }

    // kosmos#7089: the field under the bar, styled as the composer's box. The x and Cancel both empty it and put it away.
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
    private func closeSearch() {
        searchFocused = false
        putSearchAway()
    }
    // The row goes, emptied (a field of spaces too). A search that filtered then scrolls to the newest message
    // (onChange(of: searchMode)); one that never did leaves the reader where they are.
    private func putSearchAway() {
        query = ""
        searchOpen = false
        openedAtNewest = false
        UIAccessibility.post(notification: .layoutChanged, argument: nil)
    }

    // Spoken as it appears: the search field keeps VoiceOver's focus, so nothing else says the thread went empty
    // (the board's room search announces it on the way into no match, not on every key).
    private var noMatch: some View {
        Text(Board.chatNoMatch(query)).font(.subheadline).foregroundColor(Palette.secondary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(.top, 60)
            .onAppear { UIAccessibility.post(notification: .announcement, argument: Board.chatNoMatch(query)) }
    }

    private var empty: some View {
        VStack(spacing: 6) {
            Text("No messages with \(shown.name) yet").font(.headline).foregroundColor(Palette.primary)
            Text("Say hello, or give \(shown.name) something to do.").font(.subheadline).foregroundColor(Palette.secondary)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.top, 60)
    }

    // kosmos#7864: the picture's load runs again when its picture is gone (dropped for room, or on a memory warning, while
    // the card is on screen).
    private func previewTaskKey(_ row: Board.ChatRow) -> String? { client.previewTaskKey(row.preview) }

    @ViewBuilder private func itemView(_ item: Board.ChatItem) -> some View {
        switch item.kind {
        case .day(let label):
            dayHeader(label)
        case .row(let row, let first, let last):
            if let thread, let choices = Board.choices(for: row, in: thread) {
                choicesView(row, choices).padding(.top, 10)
            } else if row.who != .kosmos, row.wayThrough == .attachment, !row.attachments.isEmpty {
                // The person's own files too (kosmos#7071), on the right in their colour, with the not-sent line.
                let mine = row.who == .person
                VStack(alignment: mine ? .trailing : .leading, spacing: 4) {
                    // kosmos#7083: what it answers, on a message with files too.
                    let head = headFor(replyTo: row.replyTo)
                    // Heard in the files bubble's own label, so not a second time here.
                    if let head, !headsHidden.contains(row.id) { ReplyHeadLine(head: head).accessibilityHidden(true) }
                    FilesBubble(text: Board.wordsShown(row.text, files: row.attachments), files: row.attachments,
                                thumbnails: client.thumbnails, gifs: client.gifPictures, gifShapes: client.gifShapes, states: fileStates, widthShare: widthShare, open: { openFile($0, among: row.attachments) }, mine: mine,
                                faded: false,
                                spoken: filesSpoken(row, head: head, mine: mine),
                                actions: (row.answerable(by: agent.session) ? replyActionList(row) : [])
                                    + (pinAction(row).map { [(name: Board.dmPinAction, run: $0)] } ?? []),   // kosmos#11129
                                sheet: MessageActionTarget(mine: Set(row.reactions.filter(\.mine).map(\.emoji)),
                                                           react: row.answerable(by: agent.session) ? { e in reactTo(e, row) } : nil,
                                                           reply: row.answerable(by: agent.session) ? { startReply(row) } : nil,
                                                           text: Board.wordsShown(row.text, files: row.attachments),
                                                           delete: Board.canDelete(row) ? { deleteMine(row) } : nil,
                                                           pin: pinAction(row), pinLabel: Board.dmPinAction))   // kosmos#11129
                        // kosmos#7083: Reply and the reactions on an agent's message with files too, from its bubble; kosmos#7419:
                        // through the long-press sheet, with Copy text for any message.
                        .messageActions(mine: Set(row.reactions.filter(\.mine).map(\.emoji)),
                                        react: row.answerable(by: agent.session) ? { e in reactTo(e, row) } : nil,
                                        reply: row.answerable(by: agent.session) ? { startReply(row) } : nil, text: Board.wordsShown(row.text, files: row.attachments),   // review 1: the words shown, none for files alone
                                        delete: Board.canDelete(row) ? { deleteMine(row) } : nil,
                                        pin: pinAction(row), pinLabel: Board.dmPinAction)   // kosmos#11129
                        .overlay(FlashRing(on: flashedRow == row.id))   // kosmos#11129: the strip went to this message
                    if !row.reactions.isEmpty {
                        ReactionPills(pills: row.reactions, toggle: row.answerable(by: agent.session) ? { e in reactTo(e, row) } : nil, trailing: mine)
                    }
                    if mine, let failed = failedLine(row) {
                        // kosmos#7136: the time as on any bubble, then the board's failed line under it.
                        if last, let at = row.at {
                            Text(at, style: .time).foregroundColor(Palette.tertiary).font(.caption2).padding(.horizontal, 4)
                                .accessibilityHidden(true)
                        }
                        // The bubble's own label says it and its reason; a message with files is never sent again.
                        FailedLineView(line: failed, action: { tryAgain(row) }).accessibilityHidden(!failed.canRetry)
                    } else if (last && row.at != nil) || row.notSent != nil {
                        // The time on the last of a run, as on every bubble (3a), and the Mac's word for one not sent.
                        HStack(spacing: 6) {
                            if last, let at = row.at { Text(at, style: .time).foregroundColor(Palette.tertiary) }
                            if let notSent = row.notSent { Text(notSent + (row.because.map { ": " + $0 } ?? "")).foregroundColor(Palette.secondary) }
                        }
                        .font(.caption2)
                        .padding(.horizontal, 4)
                        // The bubble's own label says the time and the not-sent word already.
                        .accessibilityHidden(true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
                .padding(.top, first ? 10 : 2)
                .task { for f in row.attachments { await client.loadThumbnail(f) } }
            } else if row.wayThrough == .draft, let id = row.draftId {
                // kosmos#8958: the draft itself, with the board's two actions, in place of a link to the board.
                UnsentDraftRow(words: row.text, busy: dismissingDrafts.contains(id),
                               use: { useDraft(row) }, dismiss: { dismissDraft(id) })
                    .padding(.top, 10)
            } else if let way = row.wayThrough {
                VStack(alignment: .leading, spacing: 4) {
                    // A file that came with words: the words as a bubble, then the way through for the file.
                    if way == .attachment, !row.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        ChatBubble(row: row, firstOfRun: true, lastOfRun: true, widthShare: widthShare, name: shown.name,
                                   failed: failedLine(row), sendAgain: { tryAgain(row) },
                                   head: headFor(replyTo: row.replyTo), headHidden: headsHidden.contains(row.id),
                                   react: row.answerable(by: agent.session) ? { e in reactTo(e, row) } : nil,
                                   reply: row.answerable(by: agent.session) ? { startReply(row) } : nil,
                                   delete: Board.canDelete(row) ? { deleteMine(row) } : nil,
                                   pin: pinAction(row), flashing: flashedRow == row.id,   // kosmos#11129
                                   previewImage: row.preview?.image.flatMap { client.previewImages[$0] })
                            .task(id: previewTaskKey(row)) { if let p = row.preview { await client.loadPreviewImage(p) } }
                    }
                    // kosmos#8952: a question or permission opens nothing (the board has no buttons for it either).
                    let now = Board.askingNow(row, in: thread?.rows ?? [], waiting: Board.waitsOnAnswer(shown),
                                              approval: shown.awaitingApproval)
                    let asked = Board.askedLine(now ? Board.askedWay(way, approval: shown.awaitingApproval) : way, now: now)
                    WayThroughRow(text: wayText(way, asked: asked), action: asked == nil ? openOnBoard : nil,
                                  spoken: asked == nil ? wayWords(way) : nil)
                }
                .padding(.top, 10)
            } else if row.who == .kosmos {
                Text(row.wake.map { Board.wakeLine($0, name: shown.name) } ?? row.text).font(.footnote).foregroundColor(Palette.secondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: bubbleWidth * 0.85)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
            } else {
                // kosmos#7136: one the Mac could not deliver gets the board's failed line, with Try again where it offers it.
                ChatBubble(row: row, firstOfRun: first, lastOfRun: last, widthShare: widthShare, name: shown.name,
                           failed: failedLine(row),
                           sendAgain: { tryAgain(row) },
                           head: headFor(replyTo: row.replyTo), headHidden: headsHidden.contains(row.id),
                           react: row.answerable(by: agent.session) ? { e in reactTo(e, row) } : nil,
                           reply: row.answerable(by: agent.session) ? { startReply(row) } : nil,
                           delete: Board.canDelete(row) ? { deleteMine(row) } : nil,
                           pin: pinAction(row), flashing: flashedRow == row.id,   // kosmos#11129
                           previewImage: row.preview?.image.flatMap { client.previewImages[$0] })
                    .padding(.top, first ? 10 : 2)
                    .task(id: previewTaskKey(row)) { if let p = row.preview { await client.loadPreviewImage(p) } }
            }
            // kosmos#10699: the answers the agent offered, on its newest such reply until the person writes after it.
            if !row.options.isEmpty, !searching, row.id == openOptionsRowId {
                ReplyOptionsView(options: row.options,
                                 off: answering || client.isSending(agent.session) || client.pressing.contains(agent.session),
                                 tap: { answerWith($0) })
                    .padding(.top, 6)
            }
        }
    }

    // kosmos#10699: worked out from the latest read (the open row is always its newest agent reply).
    private var openOptionsRowId: String? { thread.map { Board.openOptionsRow($0.rows) } ?? nil }

    // kosmos#10699: a tapped answer goes as the person's own message, with no files and not as a reply to a message;
    // what is typed in the box and the files waiting there stay.
    private func answerWith(_ words: String) {
        guard !answering, !client.isSending(agent.session), !client.pressing.contains(agent.session) else { return }
        answering = true
        Haptics.sent()
        Task {
            if !(await client.post(words, files: [], replyTo: nil, to: agent)) { Haptics.failed() }
            await read()
            answering = false
        }
    }

    // MARK: - Earlier messages (kosmos#7016 part 3)

    private var earlierLoadingLine: some View {
        Group {
            if earlier.loading {
                HStack(spacing: 6) {
                    SweepDots(size: 16, framesPerSecond: 15, stillWhenReduced: true)   // kosmos#8058: an overlay on the thread's scroll view, so the orb's rate and stillness
                    Text("Loading earlier messages\u{2026}").font(.footnote).foregroundColor(Palette.secondary)
                }
                .padding(.horizontal, 12).padding(.vertical, 6)
                .background(Capsule().fill(Palette.chatGround.opacity(0.92)))
                .padding(.top, 6)
                .accessibilityElement(children: .combine)
            }
        }
    }

    // A failure stands until Try again, in a row of its own so it lies over nothing.
    @ViewBuilder private var earlierFailedLine: some View {
        // Not while searching: a search loads no earlier pages (loadEarlier), so Try again would do nothing.
        if let why = earlier.because, !earlier.loading, !searchMode {
            VStack(spacing: 4) {
                Text(why).font(.footnote).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
                Button("Try again") { restartEarlier(Board.retryEarlier(earlier)); loadEarlier("retry") }
                    .font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                    .frame(minHeight: 44)
            }
            .frame(maxWidth: .infinity)
            .padding(.bottom, 10)
        }
    }

    // kosmos#8221 slice 16: `caller` names who asked (settled, top, retry, read, landed) in the sample trace, a fixed word at every call
    // site (a StaticString, so nothing built at run time can be passed).
    // One page before what is loaded, when the person is at the top of it (or the chat is too short to scroll), never
    // while one loads, never after a failure until Try again. Called when the top appears, after every read, and on
    // Try again (the board's earlierNearTop: on scroll, after a paint, and from its button).
    private func loadEarlier(_ caller: StaticString) {
        // kosmos#8221 slice 17: not from an olderCount read before the pages were dropped.
        if let w = earlierWaitsForRead {
            guard windowReadShown > w else { Self.trace("earlier out: waits for a read", ring: false); return }
            earlierWaitsForRead = nil
        }
        // A search shortens the thread; its top showing is not a reader at the top (the board's earlierNearTop).
        // kosmos#7810: not from the kept copy or the small first page: their positions are not the window the next read
        // brings, so a page loaded from them could overlap it.
        // kosmos#8221 slice 16: not while a landing page's rows wait for the list to say where the top is.
        guard !earlierLanding else { return }
        guard fullRead, !searchMode, let t = thread, Board.shouldAsk(settled: settledAtEnd, topVisible: topVisible, earlier: earlier, olderCount: t.olderCount)
        else { return }
        let start = Board.startLoad(earlier, olderCount: t.olderCount)
        earlier = start
        #if DEBUG
        sampleDeleteOnAsk()
        #endif
        let askedEpoch = epoch
        Self.trace("earlier ask from \(caller): before \(start.before) opening \(start.opening) epoch \(askedEpoch)/\(client.chatEpoch)", ring: false)
        Task {
            // kosmos#8221 slice 15: each way out named, to find which one leaves the line loading for good.
            guard let read = await client.olderPage(agent.session, before: start.before) else {
                Self.trace("earlier out: nil read, opening \(start.opening) now \(earlier.opening) loading \(earlier.loading)", ring: false); return
            }
            guard askedEpoch == client.chatEpoch else {
                Self.trace("earlier out: epoch \(askedEpoch)/\(client.chatEpoch) loading \(earlier.loading)", ring: false); return
            }
            guard let next = Board.finishLoad(earlier, with: read, opening: start.opening) else {
                Self.trace("earlier out: finishLoad nil, asked \(start.opening) now \(earlier.opening) loading \(earlier.loading) open \(earlier.open)", ring: false); return
            }
            Self.trace("earlier answered \(Board.olderKind(read)): opening \(start.opening) rows \(next.rows.count) before \(next.before)", ring: false)
            restartEarlier(next)
            // kosmos#8221 slice 17: after a moved answer the next page waits for a read of the thread as it is.
            if case .moved = read, !Self.sampleNoReadFirst { earlierWaitsForRead = readsStarted }
            // kosmos#8221 slice 7: the UIKit list keeps the reader's place itself (ChatList's hold, slice 3).
            // kosmos#8221 slice 16: the rows landed above the reader, who is held where they were. The list says whether the
            // top still shows only on the next turn of the main loop, and a read resuming before that asked for the next page
            // with no swipe (measured: "earlier ask from read" in the same instant as a page landed). So no page is asked for
            // until the list has said where the top is (topRead). Backstop: rows the list never draws
            // (all hidden) bring no report, so the hold lets go after 1 s.
            if !Self.sampleNoTopFix, case .page(let rows, _, _) = read, !rows.isEmpty {
                earlierLanding = true
                earlierLandings += 1
                Self.trace("earlier hold on", ring: false)
                let mine = earlierLandings
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                    guard earlierLandings == mine, earlierLanding else { return }
                    Self.trace("earlier hold off: backstop", ring: false)
                    earlierLanding = false
                    // Review 4: a top change that came during the hold, acted on now.
                    // Review 6: asks only on a top change read during the hold. topVisible itself may still be from before
                    // the landing, when the reader was at the top and has since been carried down by the new rows.
                    if let top = topDuringHold { topDuringHold = nil; topVisible = top; if top { loadEarlier("landed") } }
                }
            }
            #if DEBUG
            // KOSMOS_SAMPLE_READ_ON_LAND=1: a read's request at the moment a page lands, the race the hold above closes.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_READ_ON_LAND"] == "1" { loadEarlier("read") }
            #endif
        }
    }

    #if DEBUG
    // kosmos#8221 slice 16: KOSMOS_SAMPLE_DELETE_ON_ASK=<k> deletes the person's newest message through deleteMine (the
    // sheet's Delete) 2 s before the k-th page asked for in this launch is due (KOSMOS_SAMPLE_OLDER_DELAY), so a delete
    // drops the loaded earlier pages while a reader is up in them, as slice 14's moved answer does.
    private func sampleDeleteOnAsk() {
        let env = ProcessInfo.processInfo.environment
        guard let k = env["KOSMOS_SAMPLE_DELETE_ON_ASK"].flatMap(Int.init) else { return }
        Self.sampleEarlierAsks += 1
        guard k == Self.sampleEarlierAsks else { return }
        let due = max(0, (env["KOSMOS_SAMPLE_OLDER_DELAY"].flatMap(Double.init) ?? 0) - 2)
        DispatchQueue.main.asyncAfter(deadline: .now() + due) {
            guard let row = thread?.rows.last(where: Board.canDelete) else { return }
            Self.trace("debug delete on ask", ring: false)
            deleteMine(row)
        }
    }
    #endif

    // kosmos#8221 slice 14: the earlier state replaced, counting a replacement that drops loaded rows (earlierDropped).
    private func restartEarlier(_ next: Board.Earlier) {
        if !earlier.rows.isEmpty && next.rows.isEmpty { earlierDropped += 1 }
        Self.trace("earlier restart: opening \(earlier.opening)->\(next.opening) loading \(earlier.loading)->\(next.loading) rows \(earlier.rows.count)->\(next.rows.count)", ring: false)
        earlier = next
    }

    // earlierFillGap: messages that left the latest 200 while the chat was open are fetched into the loaded pages, so
    // nothing falls between them and the latest read. Dropped if a reset came while it ran.
    private func fillGap(_ t: Board.Thread) {
        guard fullRead, earlier.open, !earlier.filling, !earlier.loading, Board.hasGap(end: earlier.end, olderCount: t.olderCount) else { return }
        earlier.filling = true
        let end = earlier.end
        let token = earlier.opening
        let opened = epoch
        Task {
            var got: [Board.ChatRow] = []
            var before = t.olderCount
            // Newest page first, each next one ending where the last began (the board's before -= want), so a page
            // size other than 200 never leaves a hole.
            while before > end {
                let read = await client.olderPage(agent.session, before: before)
                guard opened == client.chatEpoch, earlier.opening == token else { return }
                guard case .page(let rows, let positions, let start) = read else {
                    // Moved: start again (as the board does); failed: the next read tries again.
                    if read == .moved { restartEarlier(Board.resetEarlier(earlier)); if !Self.sampleNoReadFirst { earlierWaitsForRead = readsStarted } } else { earlier.filling = false }
                    return
                }
                got = Board.gapRows(rows, positions: positions, end: end) + got
                before = start
            }
            // kosmos#7265: a row carried in meanwhile (carryDropped) is not added twice, and the end never moves back.
            let known = Set(earlier.rows.map(\.id))
            earlier.rows += got.filter { !known.contains($0.id) }
            earlier.end = max(earlier.end, t.olderCount)
            earlier.filling = false
        }
    }

    // MARK: - Files (kosmos#7016 part 2)

    // Fetched from the Mac through the kept sign-in, then shown in the system's Quick Look (share, save and print).
    // One file at a time: a second tap while one is on its way does nothing, so a fetched file is never replaced
    // before it is shown (and removed when it closes).
    // kosmos#11267: `among` is the message's files; with more than one to show, the viewer swipes through them
    // (MessageFilesViewer), else the file opens alone as before.
    private func openFile(_ f: Board.Attachment, among: [Board.Attachment]) {
        guard f.gone == nil, !fileStates.values.contains(.loading), previewURL == nil, !swipe.isOpen else { return }   // kosmos#11014
        fileStates[f.id] = .loading
        let opened = epoch
        let many = Board.swipeFiles(among, tapped: f)
        Task {
            let file = await client.fetchFile(f)
            guard opened == client.chatEpoch else { if let file { client.closed(file) }; return }
            fileStates[f.id] = file == nil ? .failed : .ready
            guard let file else { return }
            // Left the chat while it came: nothing will show it, so it goes now.
            guard visible else { client.closed(file); return }
            if let many { swipe.open(many.files, start: many.start, first: file, client: client, typeSize: typeSize) } else { openedFile = file; previewURL = file }
        }
    }

    // MARK: - Answering a question (kosmos#7016)

    @ViewBuilder private func choicesView(_ row: Board.ChatRow, _ choices: Board.Choices) -> some View {
        if choices.denyOnly, let deny = choices.options.first {
            // kosmos#8952 slice (c): too long to show whole, so only its No here. allow -1 is no option number, so
            // "Allowed." never shows.
            DenyOnlyCard(deny: deny, state: choicesState(choices, among: [deny], .main(allow: -1, deny: deny.n)),
                         widthShare: widthShare, press: { press($0, choices, decided: true) })
        } else if let p = row.permission, let card = Board.cardButtons(choices, p) {
            PermissionCard(permission: p, allow: card.allow, deny: card.deny, more: card.more,
                           mainState: choicesState(choices, among: [card.allow, card.deny], .main(allow: p.allow, deny: p.deny)),
                           moreState: choicesState(choices, among: card.more, .more),
                           widthShare: widthShare, press: { press($0, choices, decided: $0.n == card.allow.n || $0.n == card.deny.n) })
        } else {
            QuestionBubble(text: row.text, options: choices.options, state: choicesState(choices, among: choices.options, .plain),
                           widthShare: widthShare, press: { press($0, choices) })
        }
    }

    // What the client and this chat know now, decided by Board.choicesState (tested).
    private func choicesState(_ c: Board.Choices, among shown: [Board.ChoiceOption], _ part: Board.ChoicesPart) -> ChoicesState {
        let answered = client.answeredNow(agent.session, key: c.key).map { (sure: $0.sure, n: $0.n) }
        let armedN = shown.map(\.n).first { Board.isArmed(armed, n: $0, key: c.key, now: Date()) }
        return Board.choicesState(part, pressing: client.pressing.contains(agent.session), typing: client.isSending(agent.session),
                                  answered: answered, armedN: armedN, unsure: unsureKey == c.key)
    }

    // kosmos#8246: `decided` is an Allow or Deny on a request's card; it taps once the answer goes, not on the arming press.
    private func press(_ option: Board.ChoiceOption, _ choices: Board.Choices, decided: Bool = false) {
        switch Board.armStep(armed, option: option, key: choices.key, now: Date()) {
        case .ignore:
            return
        case .arm(let a):
            armed = a
            redraw(after: Board.armWindow)
            return
        case .send:
            break
        }
        armed = nil
        unsureKey = nil
        pressLine = nil
        // The line about a file goes on a press too, so what the press says next is the line shown (kosmos#7071).
        client.attachLine[agent.session] = nil
        Task {
            let result = await client.press(option, of: choices, to: agent)
            if composerNote == Board.choiceWaitLine { composerNote = nil }
            guard let result else { return }
            // Why it did not go, or that it may have gone, goes on the conversation's own line, which stays when the
            // next read draws another question or none (the board's d-say-msg); a sure press clears it.
            switch result {
            case .sent: pressLine = nil; if decided { Haptics.decided() }   // kosmos#8246: once it went, not on the press
            case .notSure(let text): pressLine = text; unsureKey = choices.key
            case .refused(let text): pressLine = text; Haptics.failed()   // kosmos#8246
            }
            pressLineKey = choices.key
            if result.mayHaveSent { redraw(after: BoardClient.answeredLock) }
            await read()
        }
    }

    #if DEBUG
    // Screenshots only (a Debug build with KOSMOS_SAMPLE_AGENTS=1): KOSMOS_SAMPLE_CHOICE=armed|unsure|answered sets the
    // question's state once, as a press would (nothing in the simulator can press here).
    @State private var sampleApplied = false
    @State private var sampleFileApplied = false
    @State private var sampleOlderApplied = false
    @State private var sampleReplyApplied = false
    @State private var sampleSearchApplied = false
    private func applySampleChoice(_ t: Board.Thread) {
        // kosmos#7089, KOSMOS_SAMPLE_SEARCH=<words>: the field opened with those words typed, for its screenshots (empty
        // words: the field open and empty).
        if !sampleSearchApplied, let words = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SEARCH"] {
            sampleSearchApplied = true
            searchOpen = true
            query = words
        }
        // kosmos#7083, KOSMOS_SAMPLE_REPLY=1: Reply pressed on Dana's newest message, for the strip's screenshot.
        if !sampleReplyApplied, ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_REPLY"] == "1",
           let last = t.rows.last(where: { $0.who == .agent && $0.atRaw != nil }) {
            sampleReplyApplied = true
            replying = last
        }
        // KOSMOS_SAMPLE_OLDER=loading|failed: the earlier-messages line as a load would leave it.
        if !sampleOlderApplied, let state = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_OLDER"], t.olderCount > 0 {
            sampleOlderApplied = true
            earlier = Board.startLoad(Board.Earlier(), olderCount: t.olderCount)
            if state == "failed", let failed = Board.finishLoad(earlier, with: .failed("We could not read all of the earlier messages just now. Try again in a moment."), opening: earlier.opening) { earlier = failed }
        }
        // KOSMOS_SAMPLE_FILESTATE=loading|failed: the first file card as a tap would leave it.
        if !sampleFileApplied, let state = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_FILESTATE"],
           let first = t.rows.lazy.flatMap(\.attachments).first {
            sampleFileApplied = true
            fileStates[first.id] = state == "failed" ? .failed : .loading
        }
        guard !sampleApplied, let c = t.choices, let which = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_CHOICE"] else { return }
        sampleApplied = true
        switch which {
        case "armed": if let o = c.options.first(where: \.lasting) { armed = Board.Armed(key: c.key, n: o.n, at: Date()) }
        // As a not-sure press leaves it: the answered lock (not sure), the line under the buttons and the composer line.
        case "unsure": unsureKey = c.key; pressLine = Board.choiceUnsure; pressLineKey = c.key
            client.sampleAnswer(agent.session, key: c.key, n: c.options[0].n, sure: false)
        case "answered": client.sampleAnswer(agent.session, key: c.key, n: c.options[0].n, sure: true)
        default: break
        }
    }
    #endif

    // kosmos#7136: the person's newest message over every row on screen, earlier pages included (the board's
    // DM_NEWEST_MINE_AT, over earlierRows and the latest read).
    private var newestMine: String? { thread.flatMap { Board.newestMineAt(Board.shownRows(earlier, thread: $0)) } }

    // What VoiceOver says for a files bubble: what it answers, who, when, its words and files, and (#7136) why it failed.
    // Split out so the compiler type-checks it on its own (CI's Xcode timed out on long expressions in this view).
    private func filesSpoken(_ row: Board.ChatRow, head: Board.ReplyHead?, mine: Bool) -> String {
        let lead = head.map { ReplyHeadLine.words($0) + " " } ?? ""
        let said = Board.filesRowSpoken(who: mine ? "You" : shown.name, at: row.at, text: Board.wordsShown(row.text, files: row.attachments),
                                        count: row.attachments.count, notSent: row.notSent)
        let why = mine ? (failedLine(row).map { ". " + $0.because } ?? "") : ""
        return lead + said + why
    }

    // kosmos#7136: the board's failed line for a row of the person's, as it is on this phone now.
    private func failedLine(_ row: Board.ChatRow) -> Board.FailedLine? {
        // Only the person's failed rows reach the newest-message scan.
        guard row.who == .person, row.notSent == Board.failedWords || row.retrying else { return nil }
        return Board.failedLine(row, newestMineAt: newestMine,
                         flying: client.isSendingAgain(row, for: agent.session) || row.atRaw.map { retrySettling.contains($0) } == true)
    }

    // Try again, as the board's dmRetrySend: what happened is heard; a refusal is also said under the box, and a later
    // one that works clears that line only if a Try again wrote it.
    private func tryAgain(_ row: Board.ChatRow) {
        let newest = newestMine
        if client.pressing.contains(agent.session) { composerNote = Board.choiceWaitLine; return }
        guard let at = row.atRaw else { return }
        // Marked before the request and kept until the next read, so no frame shows the stale line between them.
        retrySettling.insert(at)
        Task {
            let answer = await client.sendAgain(row, newestMineAt: newest, to: agent)
            await read()
            retrySettling.remove(at)
            guard let out = answer else { return }
            if out.refused {
                Haptics.failed()   // kosmos#8246: a row's Try again refused is a message that did not send
                // The same refusal twice does not change the line, so it would not be heard again: say it.
                if composerNote == out.said { UIAccessibility.post(notification: .announcement, argument: out.said) }
                composerNote = out.said
                retryNote = out.said
            } else {
                if let mine = retryNote, composerNote == mine { composerNote = nil }
                retryNote = nil
                UIAccessibility.post(notification: .announcement, argument: out.said)
            }
        }
    }

    // A send again or a retry while a press is in the air waits, and the line says why (dmChoiceBlocksSend).
    private func sendWhenFree(_ go: @escaping () async -> Void) {
        if client.pressing.contains(agent.session) { composerNote = Board.choiceWaitLine; return }
        Task { await go(); await read() }
    }

    // No thread read, no buttons (the board's rule): a question kept from an earlier read may have moved on to another
    // with the same words (every permission prompt asks "Do you want to proceed?"), so it cannot be pressed.
    private func dropChoices() {
        // kosmos#7810: the shown window no longer matches the Mac's body, so the next read asks for it whole.
        threadTag = nil
        // kosmos#8952 slice (c): a row's Deny goes too.
        guard let t = thread, t.choices != nil || t.rows.contains(where: { $0.denyOnly != nil }) else { return }
        thread = Board.withoutChoices(t)
    }

    private func redraw(after seconds: TimeInterval) {
        Task {
            try? await Task.sleep(nanoseconds: UInt64((seconds + 0.1) * 1_000_000_000))
            tick += 1
        }
    }

    // The pill's words for VoiceOver, without the board icon (kosmos#8957).
    private func wayWords(_ way: Board.ChatRow.WayThrough) -> String? {
        switch way {
        case .attachment: return "A file. Open it on your computer's board"
        case .draft: return "Words sat unsent in \(shown.name)'s input box. See them on your computer's board"
        case .question, .permission: return nil
        }
    }

    private func wayText(_ way: Board.ChatRow.WayThrough, asked: String?) -> Text {
        let name = Text(shown.name).fontWeight(.semibold).foregroundColor(Palette.askedWord)
        if let asked { return name + Text(asked) }   // kosmos#8952: no link, no chevron
        switch way {
        case .question: return name + Text(Board.askedLine(.question, now: false) ?? "")
        case .permission: return name + Text(Board.askedLine(.permission, now: false) ?? "")
        case .attachment: return Text("A file. Open it on your computer's board") + Text(" ") + Text(Image(systemName: Board.boardIcon))
        case .draft: return Text("Words sat unsent in ") + name + Text("'s input box. See them on your computer's board") + Text(" ") + Text(Image(systemName: Board.boardIcon))
        }
    }

    private var newMessagesCapsule: some View {
        Button {
            unseenNew = false
            NotificationCenter.default.post(name: .chatScrollToEnd, object: nil)
        } label: {
            Text("New messages \u{2193}").font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                .padding(.horizontal, 14).padding(.vertical, 8)
                .background(Capsule().fill(Palette.card).shadow(color: .black.opacity(0.15), radius: 6, y: 2))
        }
        .buttonStyle(.plain)
        // Above the fade (kosmos#7346); on the UIKit list, above the working line at a large text size too (kosmos#8283).
        .padding(.bottom, endRoom)
    }

    // MARK: - Sending

    private var composer: some View {
        VStack(alignment: .leading, spacing: 6) {
            // kosmos#7346: the strips above the box are the page's solid ground, edge to edge (nothing shows through).
            if let replying { replyStrip(replying).background(Palette.chatGround.padding(.horizontal, -12)) }
            if !attachedHere.isEmpty || uploadingHere > 0 { chips.background(Palette.chatGround.padding(.horizontal, -12)) }
            // kosmos#7346: one floating box, + then the text then emoji and mic; no send arrow (the keyboard's Send sends).
            if talk.on || talk.note != nil {
                // kosmos#11730: "How is it going?" while the agent works (the chat's own working state).
                TalkBar(talk: talk, agent: shown.name, progress: talk.on && talk.progressOffered(working: working)) {
                    let session = shown.session
                    talk.askProgress(working: working) { await client.readProgress { Talk.progressRequest(mac: $0, session: session) } }
                }
            }
            // Radius 24, at least 48 pt, the card colour with a soft shadow and a hairline edge (Mona Lisa's spec).
            HStack(alignment: .bottom, spacing: 0) {
                addButton
                field
            }
            .frame(minHeight: 48)
            .background(RoundedRectangle(cornerRadius: 24).fill(Palette.card)
                // kosmos#7628 (Josh 10-30, build 21): on the white chat ground the old soft shadow (radius 10) read as a grey
                // band behind the box; a tight one keeps the white box's edge without the band.
                .shadow(color: Color.black.opacity(0.08), radius: 3, x: 0, y: 1))
            .overlay(RoundedRectangle(cornerRadius: 24).stroke(Palette.separator, lineWidth: 0.5))
            if let line = ComposerExtras.micLine(dictation.state) {
                Text(line).font(.footnote).foregroundColor(Palette.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4)
                    .background(Palette.chatGround.padding(.horizontal, -12))
            }
            // kosmos#7268: the emoji panel in the keyboard's place while open; typing in the box closes it. The tab bar is
            // already hidden in a conversation, so nothing sits under the panel.
            if emojiOpen { EmojiPanel { emojiInsert = ComposerExtras.Pick(glyph: $0) }.padding(.horizontal, -12).background(Palette.chatGround) }
        }
        .padding(.horizontal, 12)
        // 8 pt above the keyboard, or above the home bar when it is down.
        .padding(.top, 6)
        .padding(.bottom, 8)
        .onChange(of: composerFocused) { focused in if focused { emojiOpen = false } }
        // kosmos#8045: the keyboard rises over the tray.
        .modifier(PhotoTrayFollowsKeyboard(open: $trayOpen, focused: composerFocused))
        // Review 8: the search field's keyboard closes the panel too, or it sits on top of it and hides the results.
        .onChange(of: searchFocused) { focused in if focused { emojiOpen = false } }
        .onChange(of: searchFocused) { focused in if focused { trayOpen = false } }
        #if DEBUG
        // KOSMOS_SAMPLE_EMOJI=open (with the agent samples): the panel open, for the design shots.
        .onAppear { if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1", ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_EMOJI"] == "open" { emojiOpen = true } }
        // kosmos#7420: KOSMOS_SAMPLE_DIAG=1 shows the diagnostic line with a sample report, for the design shots.
        .onAppear { if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DIAG"] == "1" { diagReport = "Kosmos iPhone chat diagnostic (kosmos#7420)\nwhat: sample" } }
        // kosmos#7420: KOSMOS_SAMPLE_FOCUS=<seconds> taps the box that long after opening (the keyboard rises), as a person
        // would (nothing in the simulator can tap here).
        .onAppear {
            if let s = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_FOCUS"].flatMap(Double.init), s > 0 {
                DispatchQueue.main.asyncAfter(deadline: .now() + s) { composerFocused = true }
            }
        }
        #endif
        // Leaving the conversation lets go of the microphone and closes the panel (the board's: the panel belongs to the
        // composer being left).
        .onDisappear { talk.end(); dictation.reset(); emojiOpen = false }   // kosmos#11644: Talk first, it drives the dictation
        .onChange(of: dictation.busy) { busy in talk.dictationChanged(busy: busy, refusal: ComposerExtras.micLine(dictation.state)) }
        .onChange(of: talk.on ? talkRows : []) { now in if talk.on { talk.rowsChanged(now) } }   // rows, buttons, the agent's state; only while on
        .onDisappear { trayOpen = false }
        .onChange(of: draftText) { [was = draftText] now in
            phoneWarned = nil
            // The person changed what Send was refused for: the reason no longer applies to it.
            if let b = blocked, now != b.text {
                if composerNote == b.note { composerNote = nil }
                blocked = nil
            }
            // kosmos#7348: the sent text came back into the box (the keyboard's dictation or Writing Tools finishing late).
            // Kept for the whole window, so a keyboard that puts it back twice is cleared twice (review).
            if Board.refilledWithSent(now, was: was, sent: lastSent?.text, sentAt: lastSent?.at, now: Date()) { draftText = ""; return }
            dictation.boxChanged(to: now)
            talk.boxChanged(to: now)
        }
        // Each picker on a host of its own: two presentations on one view can leave one that never opens (iOS 16).
        .background(Color.clear.photosPicker(isPresented: $showPhotos, selection: $photoPicks,
                                             maxSelectionCount: max(1, Board.maxFiles - attachedHere.count - uploadingHere),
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
            case .failure: client.attachLine[agent.session] = "We could not open that file."
            }
        })
        // A file that lands is heard, as the line above the composer is when one does not.
        .onChange(of: attachedHere.count) { [was = attachedHere.count] now in
            if now > was, let name = attachedHere.last?.name { UIAccessibility.post(notification: .announcement, argument: "Added \(name)") }
        }
    }

    // MARK: - Adding files (kosmos#7071, the board's + and attachUpload)

    private var attachedHere: [Board.Attached] { client.attached[agent.session] ?? [] }
    private var uploadingHere: Int { client.uploading[agent.session] ?? 0 }
    private var attachLine: String? { client.attachLine[agent.session] }
    // As many as a message carries are waiting or on their way: nothing more can be picked.
    private var atFileLimit: Bool { attachedHere.count + uploadingHere >= Board.maxFiles }

    // kosmos#8045: the + opens recent photos at once (AttachMenu.swift).
    private var addButton: some View {
        AttachPlusButton(open: trayOpen && !composerFocused, label: "Add a photo or file",
                         hint: atFileLimit ? Board.uploadRefusal(size: nil, waiting: Board.maxFiles) ?? "" : "") {
            if trayOpen && !composerFocused { closeTray() } else { openTray() }
        }
        .padding(.leading, 4)
        .padding(.bottom, 2)
        // kosmos#7944: a waiting picture, tapped. Presented from the + (always there), not from the chips, which go
        // when the last file does (review 3): the sheet and its closing rule must outlive the row.
        .sheet(item: $previewing) { open in Group {
            // The picture as it was when tapped (review 5): Remove takes the file off at once, and the sheet keeps
            // showing it while it slides away rather than going blank.
            AttachedPreview(name: open.name, preview: open.picture.large, caption: open.caption,
                            setCaption: { client.caption($0, on: open.id, for: agent.session) }, remove: {
                client.unattach(open.id, for: agent.session)
                RoomView.say("Removed \(open.name)")
            }, mark: { data in   // kosmos#10471: the marked copy goes beside the photo, which stays as it was
                let epoch = client.chatEpoch
                client.attachLine[agent.session] = nil
                Task { await client.attach(.photo(load: { (Board.markedName(open.name), data) }), epoch: epoch, to: agent, marks: open.id) }
                RoomView.say("Adding a marked copy of \(open.name)")
            }, offerMark: Board.offersMark(name: open.name, atFileLimit: atFileLimit))
        }.appTextSize() }
        // It closes if its file leaves the composer while it is open (sent, or another account or computer).
        .onChange(of: previewing.map { client.attachedPreviews[$0.id] != nil } ?? true) { still in
            if !still { previewing = nil }
        }
    }

    // kosmos#8045: with the keyboard up, the tray goes in behind it as it drops, on one update, so the box does not move.
    private func openTray() {
        let overKeyboard = composerFocused || searchFocused
        trayFromKeyboard = composerFocused   // not search's: the X goes back to the box's own keyboard only
        trayHeight = PhotoTrayMotion.height
        PhotoTrayMotion.change(overKeyboard: overKeyboard) { emojiOpen = false; trayOpen = true; composerFocused = false; searchFocused = false }
    }

    // Back to the keyboard if that is where it came from (composerFocused's onChange closes the tray), otherwise down.
    private func closeTray() {
        if trayFromKeyboard { composerFocused = true } else { PhotoTrayMotion.change(overKeyboard: false) { trayOpen = false } }
    }

    @ViewBuilder private var photoTray: some View {
        if trayOpen {
            PhotoTray(model: trayModel, height: trayHeight, atLimit: atFileLimit,
                      limitHint: Board.uploadRefusal(size: nil, waiting: Board.maxFiles) ?? "",
                      attached: { client.attached[agent.session] ?? [] },
                      generation: client.addGeneration[agent.session, default: 0],
                      add: { await addFromTray($0, number: $1) },
                      remove: { client.unattach($0, for: agent.session) },
                      onCameraTapped: { cameraEpoch = client.chatEpoch },
                      onCameraDenied: { if cameraEpoch == client.chatEpoch { client.attachLine[agent.session] = Board.cameraDeniedLine } },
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

    // A tile's photo: its data is read here, on its turn, and goes up as a picked one does.
    private func addFromTray(_ photo: TrayPhoto, number: Int) async -> String? {
        let epoch = client.chatEpoch
        let at = Date()
        client.attachLine[agent.session] = nil
        return await client.attach(.photo(load: {
            guard let data = await photo.data() else { return nil }
            return (Board.photoName(at: at, ext: Board.imageExtension(data) ?? "jpg", number: number), data)
        }), epoch: epoch, to: agent)
    }

    private var chips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            // Bottom-aligned (kosmos#7944 review 4): a picture's square is taller than a name chip, by the room its x needs.
            HStack(alignment: .bottom, spacing: 6) {
                // First, so it is on screen however many files are already waiting.
                if uploadingHere > 0 {
                    HStack(spacing: 6) {
                        HStack(spacing: 6) {
                            SweepDots(size: 16)   // kosmos#8058: a small wait has the simple dots; unlabelled, as the text beside it says what is loading
                            Text(uploadingHere == 1 ? "Adding a file\u{2026}" : "Adding \(uploadingHere) files\u{2026}")
                                .font(.footnote).foregroundColor(Palette.secondary)
                        }
                        .accessibilityElement(children: .combine)
                        // kosmos#7682: a way out of an add that hangs (a photo that never loads, an upload that
                        // stalls). The same x and 44 pt place to tap as a waiting file's chip.
                        Button {
                            client.cancelAdding(for: agent.session)
                            if composerNote == Board.stillAddingLine { composerNote = nil }
                            // Review 1: the line goes from under VoiceOver's focus; say what happened.
                            RoomView.say("Stopped adding")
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
                             remove: { client.unattach(a.id, for: agent.session) })
                }
            }
            .padding(.horizontal, 2)
            // As tall as the x's 44 pt place to tap: a scroll view takes no taps outside itself.
            .frame(minHeight: 44)
        }
    }

    // One at a time, in the order picked, as the board adds them. Each is counted as on its way from the moment its turn
    // comes (before a photo has loaded), and the client copies it (a photo's bytes as Apple's picker gives them, JPEG
    // by default). The picks after it wait their turn uncounted; the count of ten refuses any that would pass it.
    // The line above the composer is cleared once per pick, so a refusal of one file stays while the rest go up.
    // The photos of one pick share one time, numbered after the first, so no two carry the same name.
    private func addPhotos(_ picks: [PhotosPickerItem]) async {
        let epoch = client.chatEpoch
        let at = Date()
        client.attachLine[agent.session] = nil
        // kosmos#7682: the client's loop, so the x stops the rest of the pick, not only the one going up.
        await client.attachAll(picks.enumerated().map { i, item in
            .photo(load: {
                guard let data = try? await item.loadTransferable(type: Data.self) else { return nil }
                let type = item.supportedContentTypes.first { $0.conforms(to: .image) } ?? .jpeg
                return (Board.photoName(at: at, ext: Board.imageExtension(data) ?? type.preferredFilenameExtension ?? "jpg", number: i + 1), data)
            })
        }, epoch: epoch, to: agent)
    }

    // Encoded inside the load, off the main thread, as a picked photo is read.
    private func addTaken(_ image: UIImage, epoch: Int) async {
        guard epoch == client.chatEpoch else { return }   // review 7: never clears another account's line
        client.attachLine[agent.session] = nil
        await client.attach(.photo(load: {
            guard let data = await Task.detached(operation: { image.jpegData(compressionQuality: 0.85) }).value else { return nil }
            return (Board.photoName(at: Date(), ext: "jpg", number: 1), data)
        }), epoch: epoch, to: agent)
    }

    private func addFiles(_ urls: [URL]) async {
        let epoch = client.chatEpoch
        client.attachLine[agent.session] = nil
        await client.attachAll(urls.map { .file($0) }, epoch: epoch, to: agent)   // kosmos#7682: stops on the x
    }

    // kosmos#9923: what the tray's Paste gave, each item read as a file of its own and added as a picked file is.
    private func addPasted(_ items: [NSItemProvider]) {
        let epoch = client.chatEpoch
        let at = Date()
        let plan = PastedFile.plan(items.map(\.registeredTypeIdentifiers), waiting: attachedHere.count + uploadingHere, maxFiles: Board.maxFiles,
                                   limitLine: Board.uploadRefusal(size: nil, waiting: Board.maxFiles))
        client.attachLine[agent.session] = plan.line
        let readable = plan.take.compactMap { i in PastedFile.readType(items[i].registeredTypeIdentifiers).map { (items[i], $0) } }
        guard !readable.isEmpty else { return }
        let root = client.uploadsRoot
        // Review 3: every item is read now, while the pasteboard is still the one pasted, and goes up on its turn.
        let loads = readable.enumerated().map { i, pair in
            Task { await Board.loadPasted(pair.0, as: pair.1, name: PastedFile.name(suggested: pair.0.suggestedName, type: pair.1, at: at, number: i + 1),
                                        root: root, unreadable: PastedFile.unreadableLine) }
        }
        Task {
            await client.attachAll(loads.map { load in .pasted(load: { await load.value }) }, epoch: epoch, to: agent)
            await Board.removeUnsent(loads)
        }
    }

    // kosmos#7268: the emoji face and the microphone inside the box, at its trailing end, as the project room's; the
    // box's text runs up to them.
    private var field: some View {
        HStack(alignment: .bottom, spacing: 0) {
            CursorField(placeholder: "Message \(shown.name)", text: $draftText, focus: $composerFocused, insert: $emojiInsert,
                        prompt: Text("Message \(shown.name)").foregroundColor(Palette.secondary))
                // As the board's aria-describedby: the reply is heard whenever the box is reached, not only when chosen.
                .accessibilityHint(replying.map { replyingLine($0) } ?? "")
                .accessibilityLabel("Message \(shown.name)")
                .font(.body)
                .foregroundColor(Palette.primary)
                .lineLimit(1...6)
                // kosmos#7687: the return key puts in a new line; the send button sends. VoiceOver keeps Send on the box too.
                .accessibilityAction(named: "Send") { sendOrSayWhy() }
                .padding(.vertical, 13)
                .padding(.leading, 2)
            ComposerEmojiButton(open: emojiOpen) {
                if emojiOpen { emojiOpen = false; composerFocused = true } else { trayOpen = false; emojiOpen = true; composerFocused = false }
            }
            // kosmos#7687: the send button in the microphone's place once there is something to send (not while dictating).
            if ComposerExtras.showsSend(text: draftText, files: attachedHere.count, dictating: dictation.busy) {
                ComposerSendButton(label: "Send", dictationEnded: dictation.endedAt) { sendOrSayWhy() }
                    .padding(.trailing, 4)
            } else {
                ComposerMicButton(dictation: dictation) {
                    dictation.toggle(base: draftText, current: { draftText }) { draftText = $0 }
                }
                .padding(.trailing, 4)
            }
        }
    }

    // kosmos#11644: Talk mode's rows, and its start and end. A permission still waiting is answered by a tap only
    // (Talk.asking, the chat's own rule: newest ask row, live buttons or the agent waiting on the person). Recomputed when
    // the agent's state changes too (the onChange below watches this, not only the rows), since awaitingApproval and the
    // buttons can arrive after the row (review 2). `buttons`: the spoken line says tap only where the phone has them.
    private var talkRows: [Talk.Row] {
        let rows = thread?.rows ?? []
        let newestAsk = rows.last(where: { $0.wayThrough == .question || $0.wayThrough == .permission })?.id
        let choices = thread.flatMap { Board.liveChoices($0) }
        let live = choices != nil
        let yesHere = live && choices?.denyOnly != true   // review 3: a No-only request is answered Yes on the computer
        let waiting = Board.waitsOnAnswer(shown)
        return rows.map { row in
            let permission = row.wayThrough == .permission
                || (row.wayThrough == .question && (row.permission != nil || row.denyOnly != nil || shown.awaitingApproval))
            let asking = Talk.asking(permission: permission && !row.reported, newestAsk: row.id == newestAsk, liveButtons: live, agentWaiting: waiting)
            return Talk.Row(id: row.id, fromAgent: row.who == .agent, text: row.text, asking: asking, buttons: asking && yesHere)
        }
    }
    private func toggleTalk() {
        if talk.on { talk.end(); return }
        talk.start(dictation: dictation, agent: shown.name, rows: talkRows, box: { draftText }, setBox: { draftText = $0 }) {
            // The chat's own send, with every guard a typed message meets. The dictation stops first (Send refuses while it
            // listens); at least 1.5 s of quiet has passed by then (Send pressed during the countdown), so its last words
            // are in the box.
            dictation.stop()
            sendOrSayWhy()
            return draftText.isEmpty
        }
    }

    // kosmos#7346 review: with no arrow to grey out, a Send that cannot go says why (the note line announces itself
    // to VoiceOver) until the box changes.
    private func sendOrSayWhy() {
        if canSend { send(); return }
        if let why = sendBlocked {
            composerNote = why
            blocked = (draftText, why)
            if why == Board.phoneFileLine { phoneWarned = Board.sendWords(draftText, files: attachedHere) }
        }
    }

    // Words, or files with no words (their names go as the words). Not with files while another is still on its way
    // (the message would go without it); words alone go, as on the board.
    // kosmos#7268 review 4: not while dictating or while its last words land; stop first, then send. Read from the same
    // rule that says why (dmSendBlocked), so a Send that cannot go always has a reason to show.
    private var canSend: Bool { Board.fitsBoard(Board.sendWords(draftText, files: attachedHere)) && sendBlocked == nil }
    private var sendBlocked: String? {
        Board.dmSendBlocked(said: Board.sendWords(draftText, files: attachedHere), files: attachedHere.count,
                            uploading: uploadingHere, dictating: dictation.busy, finishing: dictation.finishing,
                            warned: Board.phoneFileWarned(warnedText: phoneWarned, text: Board.sendWords(draftText, files: attachedHere)))
    }

    // The bubble appears at once (60% while it sends) and the field clears (spec, "while it sends").
    private func send() {
        guard canSend else { return }
        // A press in the air: the words wait in the box, and the line says why (dmChoiceBlocksSend).
        if client.pressing.contains(agent.session) { composerNote = Board.choiceWaitLine; return }
        // kosmos#11478: `/giphy <words>` posts nothing; it opens the preview. Words it would refuse stay in the box.
        if let words = Giphy.command(draftText) {
            // `blocked`, as sendOrSayWhy sets it: the onChange on draftText takes the line away on an edit.
            if let why = Giphy.refusal(words: words) { composerNote = why; blocked = (draftText, why); return }
            composerNote = nil
            dictation.stop()   // kosmos#7268, as a send: before the box is cleared, so no late result brings the words back
            lastSent = (draftText, Date())   // kosmos#7348, as a send: a keyboard putting the command back late is cleared again
            draftText = ""
            client.drafts[agent.session] = nil
            // An open Reply stays open above the box, as on the computer, and the GIF answers it if it is still open at Send.
            giphySession = UUID()
            // kosmos#11505 (Mona Lisa, 12-18): at the accessibility text sizes the keyboard goes away as the preview opens, so the
            // card has the room to show its GIF and buttons; nothing needs typing then, and a tap on the box brings it back.
            if typeSize.isAccessibilitySize { composerFocused = false }
            giphyWords = words
            return
        }
        composerNote = nil
        phoneWarned = nil
        Haptics.sent()   // kosmos#8246: taps once past this view's guards; a press in the air or nothing to send taps nothing
        if trayOpen { PhotoTrayMotion.change(overKeyboard: false) { trayOpen = false } }   // kosmos#8045: sent, back to reading
        dictation.stop()   // kosmos#7268 review 1: before the box is cleared, so no late result brings the words back
        // The composer line goes on the next send or press (Mona Lisa's spec, section 1).
        pressLine = nil
        client.attachLine[agent.session] = nil
        let text = draftText
        let files = attachedHere
        let answering = replying
        draftText = ""
        lastSent = (text, Date())
        replying = nil
        client.drafts[agent.session] = nil
        Task {
            // Not sent (a press, or another file started going up meanwhile): the words go back in an empty box, so none
            // are lost, and the line says why; the reply comes back with them.
            if await client.post(text, files: files, replyTo: answering?.atRaw, to: agent) {
                // Once the Mac records it, a message that does not match the search drops out of sight (the board's too).
                if searching { sentWhileSearching = true }
            } else {
                // kosmos#7348: a failed send puts its words back on purpose. Only this send's guard goes: a later send's
                // stays (review).
                if lastSent?.text == text { lastSent = nil }
                Haptics.failed()   // kosmos#8246: the client's own guard kept it back (it never went)
                if draftText.isEmpty { draftText = text; if replying == nil { replying = answering } }
                if uploadingHere > 0 { composerNote = Board.stillAddingLine }
            }
            await read()
        }
    }

    // MARK: - Replying and reacting (kosmos#7083)

    // dmReplyHead for a row of this conversation (the rows shown, earlier pages included; what is left further back is
    // the earlier pages' count once they are open, else the latest read's).
    private func headFor(replyTo: String?) -> Board.ReplyHead? {
        guard replyTo != nil, let thread else { return nil }
        return Board.replyHead(to: replyTo, in: Board.shownRows(earlier, thread: thread), agentName: shown.name, session: agent.session,
                               olderLeft: earlier.open ? earlier.before : thread.olderCount)
    }
    // The pending messages whose header is left out (dmReplyAdjacency's `next`, carried through them in order).
    private var pendingHeadsHidden: Set<String> {
        guard let thread, !searching else { return [] }
        return Board.pendingRepliesUnderOriginal(pending, after: Board.shownRows(earlier, thread: thread))
    }
    // The rows whose header is left out on screen (dmReplyAdjacency), worked out once when the conversation changes, not
    // once per row (review 4: per row it was quadratic on every redraw).
    @State private var hiddenHeads: Set<String> = []
    private func recomputeHiddenHeads() {
        hiddenHeads = thread.map { Board.repliesUnderOriginal(Board.shownRows(earlier, thread: $0)) } ?? []
    }
    // Not while searching, which hides the rows between (dmReplyAdjacency): every reply draws its header then. Chosen
    // as the rows are drawn, so a keystroke never paints one frame with the other answer.
    private var headsHidden: Set<String> { searching ? [] : hiddenHeads }

    // The strip above the composer: who and what the next send answers, and an x.
    private func replyStrip(_ row: Board.ChatRow) -> some View {
        HStack(spacing: 8) {
            Text(replyingLine(row))
                .font(.footnote).foregroundColor(Palette.secondary).lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button { replying = nil } label: {
                Image(systemName: "xmark.circle.fill").font(.system(size: 17)).foregroundColor(Palette.secondary)
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Stop replying")
        }
        .padding(.leading, 10)
        .overlay(Rectangle().fill(Palette.separator).frame(width: 2), alignment: .leading)
    }

    // React and Reply for one of the agent's messages, as VoiceOver actions on a files bubble (the long press opens the sheet).
    // The same choices as a list, for VoiceOver actions on each file card.
    private func replyActionList(_ row: Board.ChatRow) -> [(name: String, run: () -> Void)] {
        var out: [(name: String, run: () -> Void)] = []
        for e in Board.quickReactions where !row.reactions.contains(where: { $0.emoji == e && $0.mine }) { out.append(("React with " + e, { reactTo(e, row) })) }
        for r in row.reactions where r.mine { out.append(("Remove your " + r.emoji, { reactTo(r.emoji, row) })) }
        out.append(("Reply", { startReply(row) }))
        return out
    }

    private func failedReason(_ p: Board.PendingSend) -> String? {
        if case .failed(let why) = p.state { return why }
        return nil
    }

    // "Replying to Dana: ...", said when Reply is chosen, as the board announces it.
    private func replyingLine(_ row: Board.ChatRow) -> String {
        "Replying to " + shown.name + ": " + Board.replyGist(row, agentName: shown.name, session: agent.session)
    }
    private func startReply(_ row: Board.ChatRow) {
        replying = row
        // As the board and the native room: the box takes the words next.
        composerFocused = true
        UIAccessibility.post(notification: .announcement, argument: replyingLine(row))
    }

    // Toggles a reaction; the answer's pills repaint that one row at once (the next read confirms), and a refusal is said
    // on the composer line.
    private func reactTo(_ emoji: String, _ row: Board.ChatRow) {
        guard let at = row.atRaw else { return }
        // One toggle of a pill at a time: a quick second tap would race the first.
        let key = at + "|" + emoji
        guard !reacting.contains(key) else { return }
        reacting.insert(key)
        let startedIn = client.chatEpoch
        Task {
            let result = await client.react(emoji, at: at, to: agent)
            reacting.remove(key)
            guard startedIn == client.chatEpoch else { return }
            switch result {
            case .reacted(let at, let pills):
                if let t = thread { thread = Board.withReactions(t, at: at, pills: pills) }
                if earlier.rows.contains(where: { $0.atRaw == at }) { earlier.rows = Board.withReactions(earlier.rows, at: at, pills: pills) }
            case .refused(let why):
                composerNote = why
                reactNote = why
            }
            if case .reacted = result, let shownNote = reactNote, composerNote == shownNote { composerNote = nil; reactNote = nil }
        }
    }

    // kosmos#8958: the board's dmDraftUse. Nothing is sent; the words wait in the box for the person.
    private func useDraft(_ row: Board.ChatRow) {
        draftText = Board.usingDraft(draftText, words: row.text)
        composerFocused = true
        // Said now, as the board does, rather than only when Send is pressed; as `blocked`, so an edit takes it away.
        if Board.overOneMessage(draftText) {
            if composerNote == Board.draftTooLong { UIAccessibility.post(notification: .announcement, argument: Board.draftTooLong) }
            composerNote = Board.draftTooLong
            blocked = (draftText, Board.draftTooLong)
        }
    }

    // kosmos#8958: the board's dmDraftDismiss. The row goes once the Mac says it is gone; otherwise it stays and the
    // composer line says so.
    private func dismissDraft(_ id: String) {
        guard !dismissingDrafts.contains(id) else { return }
        dismissingDrafts.insert(id)
        let startedIn = client.chatEpoch
        Task {
            let gone = await client.dismissDraft(id: id, of: agent)
            // Review 1: before the epoch check (as reactTo), so a sign-out meanwhile cannot leave Dismiss off for good.
            dismissingDrafts.remove(id)
            guard startedIn == client.chatEpoch else { return }
            if gone {
                if composerNote == Board.draftDismissFailed { composerNote = nil }
                // As after a delete: a read already in the air still holds the draft, so it is dropped.
                readShown = readsStarted
                if let t = thread { thread = Board.withoutDraft(t, id: id) }
                Task { await read() }
            } else {
                Haptics.failed()
                // The same refusal twice does not change the line, so it would not be heard again: say it (as Try again).
                if composerNote == Board.draftDismissFailed { UIAccessibility.post(notification: .announcement, argument: Board.draftDismissFailed) }
                composerNote = Board.draftDismissFailed
            }
        }
    }

    // kosmos#7614: the person's own message deleted for everyone (asked first, in the sheet). The row goes at once; a
    // refusal, or the note that an agent had already read it, is said on the composer line, as a reaction's refusal is.
    private func deleteMine(_ row: Board.ChatRow) {
        guard Board.canDelete(row), let at = row.atRaw else { return }
        let startedIn = client.chatEpoch
        Task {
            let result = await client.deleteMessage(at: at, to: agent)
            guard startedIn == client.chatEpoch else { return }
            switch result {
            case .deleted, .gone:
                // Mona Lisa's routes: `gone` (already deleted elsewhere) takes the row out the same way, and says so.
                var told: [String] = []
                if case .deleted(let t) = result { told = t }
                // Review 3: a read already in the air still holds the message; it is dropped, as an older read is.
                readShown = readsStarted
                if let t = thread { thread = Board.withoutMessage(t, at: at) }
                // Review 1: with earlier messages open, the newest window shifts by one after a delete, so a row the
                // earlier pages already hold would come back as a second copy. Start them again, as on a moved chat.
                // Review 2: whenever they are open, also while their first page is still on its way. A reader scrolled up
                // there jumps, as on a moved chat; the trade is taken over a row drawn twice.
                if earlier.open || !earlier.rows.isEmpty { restartEarlier(Board.resetEarlier(earlier)) }
                // kosmos#8221 slice 17: the shown olderCount is from before the delete (the window shifted by one on the
                // Mac), so no earlier page is asked for until a read of the window as it is now, which goes at once. Also
                // with no pages open: the first page would be asked from the same count (review 2).
                if !Self.sampleNoReadFirst {
                    earlierWaitsForRead = readsStarted
                    Task { await read() }
                }
                // Review 1: only when there is something to say, so a standing line (Try again, a wait) is kept; review 2:
                // but an earlier delete's own refusal still showing is taken away.
                if let note = result == .gone ? Board.deleteGoneNote : Board.deletedNote(told: told, names: [agent.session: shown.name]) {
                    composerNote = note; deleteNote = note
                } else {
                    // Review 4: the earlier delete's line goes if it still shows; either way it is no longer this delete's.
                    if let was = deleteNote, composerNote == was { composerNote = nil }
                    deleteNote = nil
                }
            case .refused(let why):
                composerNote = why
                deleteNote = why
            }
        }
    }

    // MARK: - The current decision (kosmos#11129; the board's kosmos#11115)

    // The strip above the conversation, as the board's #d-dmpin: "Current decision", who wrote it and its words on one line
    // (a tap opens it to the whole message, and goes to the message when it is loaded), who pinned it, and Unpin. After an
    // Unpin it says so for eight seconds with an Undo. Exactly its lines' height under the cap, 40% of the chat's own height
    // (Renet's room strip's rule, the board's 40vh), scrolling past it.
    @ViewBuilder private var pinStrip: some View {
        let undo = dmPin == nil ? dmPinUndo : nil
        if dmPin != nil || undo != nil {
            let cap = (chatHeight.value > 0 ? chatHeight.value : UIScreen.main.bounds.height) * Board.roomPinsMaxShare
            let lines = pinLines(undo)
                .background(GeometryReader { g in Color.clear.onAppear { pinLinesHeight = g.size.height }
                    .onChange(of: g.size.height) { now in pinLinesHeight = now } })
            // A scroll at the cap once the lines have measured taller. Under it, the frame is the lines' last measured height
            // (kosmos#11146): a fixed height, since a maxHeight frame grows to whatever the chat offers (as RoomView's strip
            // notes), and the last measure, so a long decision just opened is drawn at the height it had, never past the cap,
            // until its own height is measured. Before the first measure the lines are drawn at their own height. The measure
            // sits inside fixedSize, so it reads the lines' own height, never the clipped frame's. Hidden, the measure is
            // forgotten: on the VStack, which exists only while the strip is shown, never on a branch the swap removes.
            VStack(spacing: 0) {
                if pinLinesHeight > cap { ScrollView { lines }.frame(height: cap) }
                else {
                    lines.fixedSize(horizontal: false, vertical: true)
                        .frame(height: pinLinesHeight > 0 ? pinLinesHeight : nil, alignment: .top).clipped()
                }
            }
            .onDisappear { pinLinesHeight = 0 }
            .background(Palette.card)
            // Plain chat background between a rounded banner above and the strip (design ruling on PR #11160, as #11137's
            // room strip): after the card, or in dark the card fills in behind the banner's corners.
            .padding(.top, pinGapAbove ? 8 : 0)
            .overlay(alignment: .bottom) { Divider() }
            .accessibilityElement(children: .contain)
        }
    }
    // The banner or the diagnostics line is directly above the strip: not when the search bar is between, which has its
    // own space (the body's order: banner, diagnostics line, search bar, strip).
    private var pinGapAbove: Bool { !searchMode && ((thread != nil && bannerText != nil) || diagReport != nil) }

    private func pinLines(_ undo: PinUndo?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(Board.dmPinHeading).font(.caption.weight(.semibold)).foregroundColor(Palette.secondary)
                .accessibilityAddTraits(.isHeader)
            if let p = dmPin { pinLine(p) }
            if let undo {
                HStack(spacing: 8) {
                    Text(Board.dmUnpinned).foregroundColor(Palette.secondary)
                    Spacer(minLength: 4)
                    Button { undoUnpin(undo) } label: {
                        Text("Undo").frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                    }
                        .disabled(dmPinUndoBusy == undo.token)
                        .accessibilityLabel("Undo unpin the current decision")   // the board's aria-label
                        .accessibilityFocused($pinFocus, equals: .undo)
                        .onAppear { pinShown(.undo) }
                        .onDisappear { pinGone(.undo) }
                }
                .font(.footnote)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // Who pinned it as a small line, then who wrote it and its words (a 44 pt target) with Unpin beside it, and, opened on
    // words that may be shortened, the board's line saying so.
    private func pinLine(_ p: Board.DMPin) -> some View {
        let full = dmPinFull?.key == Board.dmPinKey(p) ? dmPinFull : nil
        var whole: String? = nil
        if dmPinOpen, case .words(let w)? = full?.whole { whole = w }
        let words = (whole ?? p.excerpt).replacingOccurrences(of: #"\s+$"#, with: "", options: .regularExpression)
        let short = dmPinOpen && whole == nil && Board.dmPinMayBeCut(p)
        return VStack(alignment: .leading, spacing: 0) {
            Text(Board.dmPinBy(p, session: agent.session, name: shown.name)).font(.caption).foregroundColor(Palette.tertiary)
                .padding(.top, 4)
            HStack(alignment: .top, spacing: 8) {
                // Its name is its own words (who, then the decision), so VoiceOver reads the decision; open or not is its value.
                Button { togglePin(p) } label: {
                    (Text(Board.dmPinWho(p, session: agent.session, name: shown.name)).bold() + Text(" " + words))
                        .font(.footnote).foregroundColor(Palette.primary)
                        .lineLimit(dmPinOpen ? nil : 1)
                        .multilineTextAlignment(.leading)
                        // Open, 4 pt above and below the words (Mona Lisa's ruling on PR #11160): inside the 44 pt minimum, so
                        // one line does not move and only words that run past it get the room.
                        .padding(.vertical, dmPinOpen ? 4 : 0)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("dm-pin-line")
                .accessibilityValue(dmPinOpen ? "Expanded" : "Collapsed")
                .accessibilityHint(dmPinOpen ? "Shows one line" : "Shows the whole message")
                if dmPinRoutes {   // a kept copy's pin is not unpinned until a read shows this Mac holds pins
                    Button { unpinShown(p) } label: {
                        Text("Unpin").font(.footnote).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                    }
                        .disabled(dmUnpinBusy)
                        .accessibilityLabel("Unpin the current decision")   // the board's aria-label
                        .accessibilityFocused($pinFocus, equals: .unpin)
                        .onAppear { pinShown(.unpin) }
                        .onDisappear { pinGone(.unpin) }
                }
            }
            if short {
                Text(Board.dmPinShortened(full?.whole)).font(.caption).foregroundColor(Palette.secondary)
                    .padding(.bottom, 4)
            }
        }
    }

    // A read's pin, or the kept copy's, as Board.dmPinApply decides (kosmos#11146).
    private func applyPin(_ p: Board.DMPin?) {
        let a = Board.dmPinApply(shown: dmPin, incoming: p, undoToken: dmPinUndo?.token, undoBusy: dmPinUndoBusy)
        if a.endsUndo { dmPinUndo = nil }
        guard a.changed else { return }
        if a.closes { dmPinOpen = false }
        dmPin = a.pin
        if dmPinOpen, let now = a.pin { readWholeIfCut(now) }
    }

    // Opening reads the whole of a decision that may be cut, once per pin (a failed read is kept, so the strip says why; a
    // tap that opens it again tries again), and goes to the message when it is loaded, ringed for the board's 1.8 s.
    private func togglePin(_ p: Board.DMPin) {
        dmPinOpen.toggle()
        guard dmPinOpen else { return }
        if let f = dmPinFull, f.key == Board.dmPinKey(p), f.whole == .failed { dmPinFull = nil }
        readWholeIfCut(p)
        // The rows drawn now (a search draws only its matches): a row not among them is not jumped to or ringed.
        guard let thread,
              let row = Board.dmPinRow(p, in: Board.chatFilter(Board.shownRows(earlier, thread: thread), agentName: shown.name, query: query))
        else { return }
        pinGoTo = row.id; pinGoToCount &+= 1
        // A repeat jump to the message still ringed starts the ring over (the room's replyJump): only the latest timer clears it.
        flashToken &+= 1
        let token = flashToken
        if flashedRow == row.id { flashedRow = nil; DispatchQueue.main.async { if flashToken == token { flashedRow = row.id } } } else { flashedRow = row.id }
        DispatchQueue.main.asyncAfter(deadline: .now() + Board.replyJumpFlash) { if flashToken == token { flashedRow = nil } }
    }

    private func readWholeIfCut(_ p: Board.DMPin) {
        let key = Board.dmPinKey(p)
        guard Board.dmPinMayBeCut(p), dmPinFull?.key != key else { return }
        dmPinFull = PinWhole(key: key, whole: nil)
        let startedIn = client.chatEpoch, asked = agent, gen = dmPinGen
        Task {
            let got = await client.pinnedWhole(of: asked, key: key)
            guard Board.dmPinAnswerApplies(startedIn: startedIn, epoch: client.chatEpoch, startedGen: gen, gen: dmPinGen), dmPinFull?.key == key else { return }   // another pin, agent or computer
            dmPinFull = PinWhole(key: key, whole: got)
        }
    }

    // What a pin, Unpin or Undo says: a refusal on the composer line, as a delete's is (a later one that works takes it
    // away, and never a line something else put there since); anything else to VoiceOver, as a reaction's is.
    private func pinSay(_ words: String, refused: Bool) {
        if refused { composerNote = words; dmPinNote = words; return }
        if let was = dmPinNote, composerNote == was { composerNote = nil }
        dmPinNote = nil
        UIAccessibility.post(notification: .announcement, argument: words)
    }

    // Another agent in the same chat, or another account or computer: this conversation's pin, its Undo, its whole words
    // and its jump go. An answer still on its way is dropped by its own epoch and session check.
    private func resetPin() {
        dmPinGen &+= 1
        dmPin = nil; dmPinOpen = false; dmPinFull = nil; dmPinUndo = nil; dmPinUndoBusy = nil; dmPinChangedAt = nil
        dmPinRoutes = false; dmUnpinBusy = false; dmPinBusy = false
        if let was = dmPinNote, composerNote == was { composerNote = nil }
        dmPinNote = nil; flashedRow = nil; pinGoTo = nil; pinFocusWanted = nil; pinFocusToken &+= 1; pinFocus = nil
    }

    // VoiceOver's focus to the Undo or Unpin button, set shortly after this turn's state change (setPinFocusSoon) on a
    // copy drawn now, and on any copy that appears while the request stands. The request stands for its whole window, used
    // or not: a copy rebuilt in that time (the strip's re-measure) takes focus again, which also means a person who moves
    // VoiceOver away within that second is brought back if the button is rebuilt. It is dropped when the window ends, so it
    // never fires at an unrelated later moment. The focus is cleared first, so a value it already held (an earlier Undo's)
    // still moves it. Whether the announcement posted just before is cut short is not measured (kosmos#11146).
    private func wantPinFocus(_ f: PinFocus) {
        if Self.sampleNoPinFocus { return }
        pinFocus = nil
        pinFocusWanted = f
        pinFocusToken &+= 1
        let token = pinFocusToken
        if (pinDrawn[f] ?? 0) > 0 { setPinFocusSoon(f) }
        DispatchQueue.main.asyncAfter(deadline: .now() + Board.dmPinFocusWindow) { if pinFocusToken == token { pinFocusWanted = nil } }
    }
    private func pinShown(_ f: PinFocus) {
        pinDrawn[f, default: 0] += 1
        guard pinFocusWanted == f else { return }
        pinFocus = nil   // a rebuilt copy: the value may already be f, and setting an equal value moves nothing
        setPinFocusSoon(f)
    }
    // After a clear, the value is set a moment later rather than on the next main-queue turn, so the clear is drawn first
    // and the two do not reach SwiftUI as one unchanged value. The delay is judged, not measured (Board.dmPinFocusSet).
    // Each set belongs to the request standing when it was made (its token), so one dropped by resetPin never lands.
    private func setPinFocusSoon(_ f: PinFocus) {
        let token = pinFocusToken
        DispatchQueue.main.asyncAfter(deadline: .now() + Board.dmPinFocusSet) {
            guard pinFocusToken == token, pinFocusWanted == f else { return }
            pinFocus = f
            #if DEBUG
            if Self.samplePinFocusReport { samplePinFocusLog.append("set \(f)") }
            #endif
        }
    }
    private func pinGone(_ f: PinFocus) { pinDrawn[f] = max(0, (pinDrawn[f] ?? 0) - 1) }

    // A pin, Unpin or Undo was answered: reads already started do not replace the pin; the one asked now does.
    private func pinChanged() {
        dmPinChangedAt = readsStarted
        Task { await read() }
    }

    // The Pin action for a row: on the rows the board offers it on, once a read has shown this Mac takes a pin.
    private func pinAction(_ row: Board.ChatRow) -> (() -> Void)? {
        dmPinRoutes && Board.dmPinOk(row) ? { pinRow(row) } : nil
    }

    // "Pin as the current decision", from a message's long-press sheet or VoiceOver (the board's dmPinMessage). An agent's
    // row kept under an earlier name answers 404 to the conversation's name, so it is asked again by time among the agent's
    // rows only, never the person's.
    private func pinRow(_ row: Board.ChatRow) {
        guard !dmPinBusy, Board.dmPinOk(row), let at = row.atRaw else { return }
        dmPinBusy = true
        let startedIn = client.chatEpoch, asked = agent, gen = dmPinGen
        Task {
            var got = await client.pinDecision(at: at, from: Board.dmPinFrom(row, session: asked.session), to: asked)
            if row.who == .agent, got.status == 404 { got = await client.pinDecision(at: at, from: nil, agentRow: true, to: asked) }
            // Another agent or computer since: resetPin cleared the flag, which may now be a newer pin's.
            guard Board.dmPinAnswerApplies(startedIn: startedIn, epoch: client.chatEpoch, startedGen: gen, gen: dmPinGen) else { return }
            dmPinBusy = false
            guard got.ok else { pinSay(Board.dmPinRefusal(got), refused: true); return }
            applyPin(got.pin ?? Board.localDMPin(row, session: asked.session))   // shown now; the read that follows confirms it
            pinSay(Board.dmPinned(replaced: got.replaced), refused: false)
            pinChanged()
        }
    }

    // Unpin names the pin shown; a newer one pinned meanwhile stays, and the composer line says so. Done, the strip says so
    // with an Undo for eight seconds, in the same step the pin leaves it.
    private func unpinShown(_ p: Board.DMPin) {
        guard !dmUnpinBusy else { return }
        dmUnpinBusy = true
        let startedIn = client.chatEpoch, asked = agent, gen = dmPinGen
        Task {
            let got = await client.unpinDecision(p, of: asked)
            guard Board.dmPinAnswerApplies(startedIn: startedIn, epoch: client.chatEpoch, startedGen: gen, gen: dmPinGen) else { return }   // as pinRow's
            dmUnpinBusy = false
            switch got {
            case .failed: pinSay(Board.dmUnpinFailed, refused: true)
            case .newer: pinSay(Board.dmUnpinNewer, refused: true); pinChanged()
            case .done:
                // A newer pin shown meanwhile stays, with nothing to undo; the follow-up read settles it. The strip
                // already empty (a read landed first) still offers the Undo.
                guard Board.dmUnpinOffersUndo(shown: dmPin, unpinned: p) else { pinChanged(); return }
                dmPinUndoToken &+= 1
                let token = dmPinUndoToken
                dmPinUndo = PinUndo(pin: p, token: token)
                expireUndo(token, after: Board.dmPinUndoSeconds)
                dmPinOpen = false
                dmPin = nil
                pinSay(Board.dmUnpinned, refused: false)
                wantPinFocus(.undo)
                pinChanged()
            }
        }
    }

    // The Undo goes after its eight seconds; one whose re-pin is on its way at the deadline waits for its answer.
    private func expireUndo(_ token: Int, after seconds: TimeInterval) {
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
            switch Board.dmUndoDeadline(token: token, current: dmPinUndo?.token, busy: dmPinUndoBusy) {
            case .gone: return
            case .wait: expireUndo(token, after: 0.25)
            case .expire: dmPinUndo = nil
            }
        }
    }

    // Undo pins the same message again, only while nothing has been pinned since (ifNone), and shows it back at once as
    // pinned by the person (the board's Undo).
    private func undoUnpin(_ u: PinUndo) {
        guard dmPinUndoBusy != u.token else { return }
        dmPinUndoBusy = u.token
        let startedIn = client.chatEpoch, asked = agent, gen = dmPinGen
        Task {
            let got = await client.pinDecision(at: u.pin.at, from: u.pin.from, ifNone: true, to: asked)
            if dmPinUndoBusy == u.token { dmPinUndoBusy = nil }
            guard Board.dmPinAnswerApplies(startedIn: startedIn, epoch: client.chatEpoch, startedGen: gen, gen: dmPinGen) else { return }
            guard got.ok else { pinSay(Board.dmPinRefusal(got), refused: true); return }
            if dmPinUndo?.token == u.token { dmPinUndo = nil }
            applyPin(got.pin ?? Board.DMPin(at: u.pin.at, from: u.pin.from, by: "the person", setAt: u.pin.setAt, excerpt: u.pin.excerpt, cut: u.pin.cut))
            pinSay(Board.dmRepinned, refused: false)
            wantPinFocus(.unpin)
            pinChanged()
        }
    }

    // MARK: - Reading

    private func startReading() {
        loop?.cancel()
        // kosmos#7810: the conversation this phone last read is drawn at once, offline too; the first read replaces it.
        if thread == nil, let kept = client.keptThread(for: agent.session) {
            thread = kept; recomputeHiddenHeads()
            if dmPin == nil { applyPin(kept.pinned) }   // kosmos#11129: the kept copy's decision, until the first read
            Self.trace("kept copy drawn")
        }
        loop = Task {
            while !Task.isCancelled {
                let landedSmall = await read()
                // The small first page drawn: the whole window is read straight after it, not 5 s later.
                if landedSmall { continue }
                try? await Task.sleep(nanoseconds: 5_000_000_000)   // the web chat's own cadence
            }
        }
    }

    // kosmos#7810: true when this read was the small first page and it landed (the caller reads the whole window next).
    @discardableResult
    private func read() async -> Bool {
        readsStarted += 1
        let mine = readsStarted
        let startedIn = client.chatEpoch
        // The first read of an open with nothing to show asks for a screenful; later reads ask for the whole window,
        // naming what is shown (its ETag) once a whole window is shown, so an unchanged one costs no body.
        let ask = Board.threadAsk(fullRead: fullRead, showing: thread != nil, tag: threadTag)
        let small = ask.tail != nil
        let (result, tag) = await client.threadRead(for: agent.session, tail: ask.tail, tag: ask.tag)
        // A read cut short (the chat closed, the app went away) says nothing about the Mac, and an older read than the
        // one shown changes nothing.
        guard !Task.isCancelled, mine > readShown, startedIn == client.chatEpoch else { return false }
        // kosmos#7810: a small page asked before a whole window landed is older news than that window: not drawn over it.
        if small, fullRead, case .thread = result { return false }
        readShown = mine
        switch result {
        case .unchanged:
            // Only a read that named the shown window's tag can be answered so: the body is the one already read and
            // settled, so nothing below is run again; the Mac is answering. The retries every read makes still run: a gap
            // fill or an earlier page that failed or waited is asked again here, as after a whole read.
            windowReadShown = mine   // kosmos#8221 slice 17
            if let t = thread { fillGap(t) }
            loadEarlier("read")
            lastRead = Date()
            failedReads = 0
            refusal = nil
            return false
        case .thread(let fresh):
            // kosmos#11129: the current decision, unless this read started before a pin, Unpin or Undo was answered.
            dmPinRoutes = fresh.pinKnown   // only a fresh read says what the Mac at this address runs now
            let pinApplied = Board.roomPinsReadApplies(read: mine, changedAt: dmPinChangedAt)
            if pinApplied { applyPin(fresh.pinned) }
            let wasFull = fullRead
            if !small { fullRead = true; threadTag = Board.dmPinReadTag(tag, pinApplied: pinApplied); windowReadShown = mine }   // windowReadShown: kosmos#8221 slice 17
            // The hidden headers in the same pass as the rows, so a pending reply's swap to its kept row never draws one
            // frame with the old set (onChange alone runs after that body).
            // kosmos#7265 (Josh 10-27): rows this read slid out of the latest window stay, so nothing above the reader
            // vanishes and the conversation does not jump (carryDropped).
            if fresh != thread {
                // kosmos#7265 (Josh 10-27): whether the reader is at the newest message is read BEFORE the new rows land:
                // a message appended under the end marker pushes it off screen, and its onDisappear cleared atBottom before
                // follow() ran, so a reader at the bottom was left behind with "New messages" (measured on the simulator).
                // Until the open has settled (the end not yet shown) the reader is still being taken there.
                let pinned = !Self.sampleNoKeep && (atBottom || !endSeen) && !searching
                // kosmos#7810: only from a whole window read in this open (a kept copy or a small page is not one).
                if !Self.sampleNoKeep, wasFull { earlier = Board.carryDropped(earlier, previous: thread, fresh: fresh) }   // NOKEEP: the control
                thread = fresh; recomputeHiddenHeads()
                Self.trace("read \(mine): rows \(fresh.rows.count) older \(fresh.olderCount) pinned \(pinned) atBottom \(atBottom) endSeen \(endSeen) settled \(settledAtEnd) earlierOpen \(earlier.open) earlierRows \(earlier.rows.count) loading \(earlier.loading) filling \(earlier.filling)")
            }
            fillGap(fresh)
            // A moved reset leaves the top in view with nothing loading: the next read asks again.
            loadEarlier("read")
            // A line about a question that is no longer the one up would read as a warning about the next one.
            if pressLine != nil, Board.liveChoices(fresh)?.key != pressLineKey { pressLine = nil }   // kosmos#8952 (c): a Deny's key too
            #if DEBUG
            applySampleChoice(fresh)
            #endif
            client.settle(fresh, for: agent.session)
            lastRead = Date()
            failedReads = 0
            refusal = nil
            return small
        case .refused(let why):
            // The Mac answered, with a reason: said as it is, never as "not answering".
            // kosmos#7810: a kept copy or small page is not left over the reason (the chat draws the reason only with no
            // thread). A whole window read in this open stays, as before.
            if !fullRead { thread = nil }
            refusal = why
            dropChoices()
            failedReads = 0
        case .noAnswer:
            failedReads += 1
            dropChoices()
        }
        return false
    }
}

/* kosmos#10699: the answers an agent offered under its reply, as buttons in a column (the board's .dmopts wrap in a row;
   a column keeps long answers readable on a phone), each at least 44 points tall. A tap sends its words; while a send is in the air they are drawn off. */
struct ReplyOptionsView: View {
    let options: [String]
    let off: Bool
    let tap: (String) -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(options.enumerated()), id: \.offset) { item in
                Button { tap(item.element) } label: {
                    Text(item.element).font(.subheadline.weight(.semibold)).foregroundColor(Palette.primary)
                        .multilineTextAlignment(.leading)
                        .padding(.horizontal, 14).padding(.vertical, 10)
                        .frame(minHeight: 44)
                        .background(RoundedRectangle(cornerRadius: 10).fill(Palette.card))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.separator, lineWidth: 1))
                }
                .buttonStyle(.plain)
                .disabled(off)
                .opacity(off ? 0.5 : 1)
                .accessibilityHint("Sends this answer")
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Answers")
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, 40)
    }
}

// kosmos#7083: the line over a message that answers another (the board's dmReplyHead), and its words for VoiceOver.
struct ReplyHeadLine: View {
    let head: Board.ReplyHead
    static func words(_ head: Board.ReplyHead) -> String {
        switch head {
        case .answers(let who, let gist): return "Answers " + who + ": " + gist + (gist.last.map { ".!?\u{2026}".contains($0) } == true ? "" : ".")
        case .furtherBack: return "Original message is further back."
        case .unavailable: return "Original message unavailable."
        }
    }
    var body: some View {
        Group {
            switch head {
            case .answers(let who, let gist): Text(who + ": " + gist).foregroundColor(Palette.secondary)
            case .furtherBack: Text("Original message is further back").foregroundColor(Palette.secondary)
            case .unavailable: Text("Original message unavailable").foregroundColor(Palette.secondary)
            }
        }
        .font(.footnote).lineLimit(2)
        .padding(.leading, 8)
        .overlay(Rectangle().fill(Palette.separator).frame(width: 2), alignment: .leading)
    }
}

// kosmos#7083: the reaction pills under a message, the person's own marked; a tap toggles it where reacting is offered.
struct ReactionPills: View {
    let pills: [Board.ChatReaction]
    let toggle: ((String) -> Void)?
    var trailing = false   // review 1: under the person's own bubble, each wrapped line flush right
    var body: some View {
        // kosmos#7420: wrapped onto more lines, never one row: a row of many reactions wider than the screen made the whole
        // thread as wide (a lazy stack takes its widest row), which pushed every bubble off its margin.
        // Mona Lisa 10-29: tappable pills' 44 pt tap areas touch line to line (0), so the visible gap is the tap area's
        // own margin, never that plus 6; plain pills (nothing to tap) keep 6.
        FlowLayout(spacing: 6, trailing: trailing, rowSpacing: toggle == nil ? 6 : 0) {
            ForEach(pills, id: \.emoji) { p in
                if toggle == nil {
                    // Not toggleable here (not this agent's own message): plain words, never a button that does nothing.
                    Text(p.emoji + (p.count > 1 ? " \(p.count)" : ""))
                        .font(.footnote)
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .background(Capsule().fill(p.mine ? Palette.personBubble : Palette.card))
                        .accessibilityLabel(p.emoji + (p.count > 1 ? ", \(p.count)" : "") + (p.mine ? ", yours" : ""))
                } else {
                    Button { toggle?(p.emoji) } label: {
                        Text(p.emoji + (p.count > 1 ? " \(p.count)" : ""))
                            .font(.footnote)
                            .padding(.horizontal, 8).padding(.vertical, 4)
                            .background(Capsule().fill(p.mine ? Palette.personBubble : Palette.card))
                            .overlay(Capsule().stroke(p.mine ? Palette.link : Palette.separator, lineWidth: p.mine ? 1 : 0.5))
                            // Review 1: at the largest text sizes a pill is taller than 44 pt and the lines would touch
                            // with no gap; 3 pt either side keeps one. Under 44 pt the frame decides, so nothing changes.
                            .padding(.vertical, 3)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(p.emoji + (p.count > 1 ? ", \(p.count)" : "") + (p.mine ? ", yours" : ""))
                    .accessibilityAddTraits(p.mine ? .isSelected : [])
                }
            }
        }
        .padding(.horizontal, 4)
    }
}

// A tap action only where there is one to take, so a bubble's links keep their own taps everywhere else.
struct TapWhen: ViewModifier {
    let enabled: Bool
    let action: () -> Void
    @ViewBuilder func body(content: Content) -> some View {
        if enabled { content.onTapGesture(perform: action) } else { content }
    }
}

// The "New messages" capsule asks the open chat's scroll view to go to the end.
extension Notification.Name {
    static let chatScrollToEnd = Notification.Name("kosmos.chatScrollToEnd")
    #if DEBUG
    static let sampleWalking = Notification.Name("kosmos.sampleWalking")   // kosmos#7420, KOSMOS_SAMPLE_WALK=1
    #endif
}

// One message as a bubble: the person's on the right, the agent's on the left, in the board's colours; the time (and a
// tail) on the last bubble of a run. A message the Mac could not deliver gets the board's failed line (kosmos#7136).
/* kosmos#7864: a link's preview under its message, laid out as the board's pjPreviewCard (#357; #761, Josh: the words
   first, then a much larger picture under them at the card's own width): the site, the title, the page's words, then its
   picture. The picture came through the Mac; tapping the card opens the address, as the link in the message does. */
struct LinkPreviewCard: View {
    let preview: Board.LinkPreview
    let image: CGImage?
    let width: CGFloat
    @Environment(\.openURL) private var openURL

    var body: some View {
        Button { openURL(preview.url) } label: {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 3) {
                    // The page's own site name, and the address's real host beside it when they differ: the page names
                    // itself, but where the card goes is the address (it can differ after a redirect).
                    Text(Board.linkPreviewSiteLine(preview)).font(.caption).foregroundColor(Palette.secondary).lineLimit(1)
                    Text(preview.title).font(.subheadline.weight(.semibold)).foregroundColor(Palette.primary).lineLimit(2)
                    if let words = preview.description {
                        Text(words).font(.footnote).foregroundColor(Palette.secondary).lineLimit(3)
                    }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 12).padding(.vertical, 10)
                if let image {
                    Image(decorative: image, scale: 1).resizable().scaledToFill()
                        .frame(width: width, height: min(width * 0.52, 220))
                        .clipped()
                        .accessibilityHidden(true)
                }
            }
            .frame(width: width, alignment: .leading)
            .background(Palette.card)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Palette.separator, lineWidth: 1))
            .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.plain)
    }
}

struct ChatBubble: View {
    @Environment(\.paneWidth) var paneWidth   // kosmos#9002
    let row: Board.ChatRow
    let firstOfRun: Bool
    let lastOfRun: Bool
    let widthShare: CGFloat
    let name: String
    // kosmos#7136: the board's failed line, for a message the Mac could not deliver.
    let failed: Board.FailedLine?
    let sendAgain: () -> Void
    // kosmos#7083: what this message answers, and React and Reply (on the agent's messages only, as the board's hover
    // bar; nil where they are not offered).
    var head: Board.ReplyHead? = nil
    // Right under the message it answers: the header is heard, not drawn.
    var headHidden = false
    var react: ((String) -> Void)? = nil
    var reply: (() -> Void)? = nil
    var delete: (() -> Void)? = nil   // kosmos#7614: the person's own sent message only
    var pin: (() -> Void)? = nil      // kosmos#11129: "Pin as the current decision", on the rows the board offers it on
    var flashing = false              // kosmos#11129: the pinned strip went to this message
    // kosmos#7864: the picture of the row's link preview, once the client has it through the Mac.
    var previewImage: CGImage? = nil
    @Environment(\.openURL) private var openURL
    @Environment(\.openMessageLinks) private var openLinks   // kosmos#10605: the chat's Links sheet

    private var mine: Bool { row.who == .person }

    var body: some View {
        VStack(alignment: mine ? .trailing : .leading, spacing: 4) {
            if let head, !headHidden { ReplyHeadLine(head: head) }
            BubbleText(text: row.text, mine: mine, tail: lastOfRun, widthShare: widthShare)
                // One long-press per bubble, set here (on the shared bubble it would hide the pending one's Delete).
                // kosmos#7419: the sheet (quick reactions, More, Reply, Copy text) in place of the menu.
                .messageActions(mine: Set(row.reactions.filter(\.mine).map(\.emoji)), react: react, reply: reply, text: row.text, delete: delete,
                                pin: pin, pinLabel: Board.dmPinAction)   // kosmos#11129
                .overlay(FlashRing(on: flashing))   // kosmos#11129: on the bubble, as the room's reply jump rings the post
            if let preview = row.preview {
                LinkPreviewCard(preview: preview, image: previewImage, width: paneWidth * widthShare)
                    .padding(.top, 2)   // clear of the bubble's tail
            }
            if !row.reactions.isEmpty { ReactionPills(pills: row.reactions, toggle: react, trailing: mine) }
            if let failed {
                if lastOfRun, let at = row.at {
                    Text(at, style: .time).foregroundColor(Palette.tertiary).font(.caption2).padding(.horizontal, 4)
                }
                FailedLineView(line: failed, action: sendAgain)
            } else if lastOfRun || row.notSent != nil {
                HStack(spacing: 6) {
                    if lastOfRun, let at = row.at { Text(at, style: .time).foregroundColor(Palette.tertiary) }
                    if let notSent = row.notSent { Text(notSent + (row.because.map { ": " + $0 } ?? "")).foregroundColor(Palette.secondary) }
                }
                .font(.caption2)
                .padding(.horizontal, 4)
            }
        }
        .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        .accessibilityElement(children: .ignore)
        // kosmos#7419 review 3: Message actions on the one element VoiceOver reads (the inner one is dropped by .ignore).
        .messageActionsAccessibility(mine: Set(row.reactions.filter(\.mine).map(\.emoji)), react: react, reply: reply, text: row.text,
                                     delete: delete,   // kosmos#7614 review 1: VoiceOver's sheet has Delete too
                                     pin: pin, pinLabel: Board.dmPinAction)   // kosmos#11129: and Pin
        .accessibilityLabel(spokenLabel)
        // Always present, doing nothing where there is no retry: without a default action VoiceOver's double-tap would
        // fall through as a tap at the bubble's centre, which can land on a link (#7014).
        .accessibilityAction { if failed?.canRetry == true { sendAgain() } }
        // The board keeps the Mac's reason to the line's tooltip; here it is heard after the message.
        .accessibilityHint(failed?.because ?? "")
        // The bubble is read as one element, so its links are offered as one action that lists them, each its own stop
        // (kosmos#10605: an action per link put 60 actions ahead of Reply on a 60-link table).
        .accessibilityActions { linkActions }
        .accessibilityActions { replyActions }
    }

    // Reply and each reaction, as VoiceOver actions on the one element the bubble is.
    @ViewBuilder private var replyActions: some View {
        if let reply { Button("Reply", action: reply) }
        if let pin { Button(Board.dmPinAction, action: pin) }   // kosmos#11129
        if let react {
            ForEach(Board.quickReactions.filter { e in !row.reactions.contains { $0.emoji == e && $0.mine } }, id: \.self) { e in
                Button("React with \(e)") { react(e) }
            }
            ForEach(row.reactions.filter(\.mine), id: \.emoji) { r in Button("Remove your \(r.emoji)") { react(r.emoji) } }
        }
    }

    // Split out of body so the compiler type-checks each part on its own (CI's Xcode timed out on the pending bubble's).
    private var spokenLabel: String {
        var said = Self.spoken(who: mine ? "You" : name, at: row.at, text: row.text)
        if let head { said = ReplyHeadLine.words(head) + " " + said }
        if let p = row.preview { said += ". " + Board.linkPreviewSpoken(p) }
        if !row.reactions.isEmpty { said += ". Reactions: " + row.reactions.map { $0.emoji + ($0.count > 1 ? " \($0.count)" : "") }.joined(separator: ", ") }
        if let failed {
            return said + ", " + Board.failedWords.lowercased()
                + (failed.canRetry ? ", double-tap to try again" : failed.button != nil ? ", sending" : "")
        }
        if let notSent = row.notSent { return said + ", " + notSent.lowercased() }
        return said
    }

    // kosmos#7864: the preview card is inside this one element, so its address is a choice here too (Board.messageLinkChoices).
    private var linkChoices: [Board.LinkChoice] { Board.messageLinkChoices(row.text, preview: row.preview) }

    private var linkActions: some View { MessageLinksSheet.action(linkChoices, open: openLinks, each: { openURL($0) }) }

    // kosmos#9619: a table in the message is read as its rows, never pipe by pipe (every bubble's label comes through here,
    // a pending one too, review 2).
    static func spoken(who: String, at: Date?, text: String) -> String {
        who + (at.map { ", " + $0.formatted(date: .omitted, time: .shortened) } ?? "") + ": " + Board.messageSpoken(text)
    }
}

// kosmos#10605: a message's links, each its own VoiceOver stop named as its action was ("Open link 3 to x.example"),
// showing the site and the full address (heard as the value), as the Android chat's links sheet does: a "Links" heading
// and Done. A tap closes the sheet and opens the link. Presented once per chat or room (MessageLinksHost), never by a
// row, which a lazy list can drop or a sending row's kept row can replace while the sheet is up.
struct MessageLinksSheet: View {
    let choices: [Board.LinkChoice]
    let open: (URL) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List(Array(choices.enumerated()), id: \.offset) { _, c in
                Button {
                    open(c.url)   // the host opens it once the sheet has gone
                    dismiss()
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(Board.linkHost(c.url)).foregroundColor(Palette.link)
                        Text(c.url.absoluteString).font(.caption).foregroundColor(Palette.secondary).lineLimit(2)   // heard whole, as the value
                    }
                }
                .accessibilityLabel(c.name)
                // Review 1: sixty links to one site would otherwise all sound alike; the address tells them apart.
                .accessibilityValue(c.url.absoluteString)
                // Review 5: Voice Control matches what is on screen, the host, as well as the spoken name.
                .accessibilityInputLabels([Text(c.name), Text(Board.linkHost(c.url))])
                .listRowBackground(Palette.ground)
            }
            .scrollContentBackground(.hidden)
            .background(Palette.ground.ignoresSafeArea())
            .navigationTitle(Board.linksTitle)
            .navigationBarTitleDisplayMode(.inline)
            // Review 1: Done where the app's other Done-only sheet has it (WebFileView).
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
        }
    }

    // The one VoiceOver action, Board.linksActionName, on a message with any link. A @ViewBuilder of Buttons, as
    // replyActions is, for .accessibilityActions. Review 2: where no MessageLinksHost is above (a view added later, a
    // preview), each link is its own action as before, opened with [each], so no link is ever left unreachable.
    @ViewBuilder static func action(_ choices: [Board.LinkChoice], open: (([Board.LinkChoice]) -> Void)?,
                                    each: @escaping (URL) -> Void) -> some View {
        if let open {
            if !choices.isEmpty { Button(Board.linksActionName) { open(choices) } }
        } else {
            ForEach(Array(choices.enumerated()), id: \.offset) { _, c in Button(c.name) { each(c.url) } }
        }
    }
}

// A message the person sent from this chat, until the conversation holds the row the Mac kept for it.
struct PendingBubble: View {
    @Environment(\.openMessageLinks) private var openLinks   // kosmos#10605: the chat's Links sheet
    @Environment(\.openURL) private var openURL   // review 2: each link's own action where no Links sheet is above
    let item: Board.PendingSend
    let widthShare: CGFloat
    // The not-sent line as it reads now (it follows the agent's status, so a retry opens once it runs again).
    let line: (text: String, canRetry: Bool)
    let retry: () -> Void
    let delete: () -> Void
    // kosmos#7083: what it answers, drawn as the kept row will draw it (left out where the kept row's would be, though
    // VoiceOver still hears it), and "Send as a new message" for a reply.
    var head: Board.ReplyHead? = nil
    var headHidden = false
    var dropReply: (() -> Void)? = nil
    // kosmos#7348: as a kept row, only the last of a run of the person's messages carries the tail and the time line.
    var lastOfRun = true

    // The Mac's reason; its "Press x" (the board's strip) becomes this bubble's own button where it has one.
    private var reason: String? {
        guard case .failed(let why) = item.state, let why else { return nil }
        return dropReply == nil ? why : Board.withoutStripInstruction(why)
    }
    // Kept by the Mac but not delivered: the words its row will say, quiet, with nothing to tap (the row takes over).
    private var undelivered: String? {
        if case .keptUndelivered(_, let note) = item.state { return note }
        return item.state == .unconfirmed ? "Not confirmed" : nil
    }

    // kosmos#7071: with no words of its own, the names of its files are its words, and only the files are drawn.
    private var words: String { Board.wordsShown(item.text, names: item.files.map(\.name)) }

    var body: some View {
        VStack(alignment: .trailing, spacing: 4) {
            if let head, !headHidden { ReplyHeadLine(head: head) }
            if !words.isEmpty {
                BubbleText(text: words, mine: true, tail: item.files.isEmpty && lastOfRun, widthShare: widthShare, faded: !item.shownAsSent)
                    .modifier(TapWhen(enabled: item.failed && line.canRetry, action: retry))
                    .contextMenu { menu }
            }
            ForEach(Array(item.files.enumerated()), id: \.offset) { _, f in
                FileChip(name: f.name, faded: !item.shownAsSent)
                    .modifier(TapWhen(enabled: item.failed && line.canRetry, action: retry))
                    .contextMenu { menu }
            }
            if item.failed {
                NotSentLine(text: line.text, canRetry: line.canRetry, action: retry)
                // The Mac's own words for why, when it gave them.
                if let reason { Text(reason).font(.caption).foregroundColor(Palette.secondary).multilineTextAlignment(.trailing) }
                // kosmos#7083: a reply the Mac would not take (its original gone) can still go, as a new message (the
                // board's x on the reply strip).
                if let dropReply, line.canRetry {
                    Button("Send as a new message", action: dropReply)
                        .font(.caption.weight(.semibold)).foregroundColor(Palette.link)
                        .frame(minHeight: 44).contentShape(Rectangle())
                }
            } else if let undelivered {
                Text(undelivered).font(.caption2).foregroundColor(Palette.secondary).padding(.horizontal, 4)
            } else if !lastOfRun {
                EmptyView()   // kosmos#7348: within a run, no time line, as the kept row will have none
            } else if item.shownAsSent {
                Text(item.at, style: .time).font(.caption2).foregroundColor(Palette.tertiary).padding(.horizontal, 4)
            } else {
                // kosmos#7348 (Josh 10-27: after a send the conversation crept down in steps): while it is still sending,
                // the time line's room is kept, drawn hidden, so the bubble is the same height before and after the post
                // answers. Without it the list, held at its bottom, moved up a line (17 pt) when the time appeared.
                Text(item.at, style: .time).font(.caption2).padding(.horizontal, 4).hidden()
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spokenLabel)
        .accessibilityIdentifier("pending-send")
        .accessibilityAction { if item.failed && line.canRetry { retry() } }
        // kosmos#10605: its links too, as the sent bubble offers them (sending or failed, a link was not reachable at all).
        .accessibilityActions { MessageLinksSheet.action(linkChoices, open: openLinks, each: { openURL($0) }) }
        // Delete only where the long-press menu offers it.
        .accessibilityActions { deleteAction }
        .accessibilityActions { dropReplyAction }
    }

    private var linkChoices: [Board.LinkChoice] { Board.messageLinkChoices(words, preview: nil) }

    @ViewBuilder private var menu: some View {
        Button { UIPasteboard.general.string = item.text } label: { Label("Copy", systemImage: "doc.on.doc") }
        if item.deletable { Button(role: .destructive, action: delete) { Label("Delete", systemImage: "trash") } }
    }

    @ViewBuilder private var dropReplyAction: some View {
        if item.failed && line.canRetry, let dropReply { Button("Send as a new message", action: dropReply) }
    }

    // Split out of body so the compiler type-checks each part on its own (CI's Xcode timed out on the whole chain).
    private var spokenLabel: String {
        var said = ChatBubble.spoken(who: "You", at: item.shownAsSent ? item.at : nil, text: words)
        if let head { said = ReplyHeadLine.words(head) + " " + said }
        if !item.files.isEmpty { said += (words.isEmpty ? "" : ", ") + Board.filesSpoken(item.files.map(\.name)) }
        if item.failed {
            said += line.canRetry ? ", not sent, double-tap to try again" : ", not sent"
            if let reason { said += ". " + reason }
        }
        if let undelivered { said += ", " + undelivered.lowercased() }
        return said
    }

    @ViewBuilder private var deleteAction: some View {
        if item.deletable { Button("Delete", action: delete) }
    }
}

// kosmos#7136: the board's dmFailedLine under a message the Mac could not deliver: "Message failed to deliver, try
// again." with "try again" the button, "sending…" while it goes, else "Message failed to deliver."; the reason is heard.
struct FailedLineView: View {
    let line: Board.FailedLine
    let action: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            Text(Board.failedWords + (line.button == nil ? "." : ", "))
            if let button = line.button {
                Button(action: { if line.canRetry { action() } }) { Text(button).underline(line.canRetry) }
                    .buttonStyle(.plain)
                    .disabled(!line.canRetry)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                Text(".")
            }
        }
        .font(.footnote)
        .foregroundColor(Palette.secondary)
        .padding(.horizontal, 4)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(line.text)
        .accessibilityHint(line.because)
        .accessibilityAddTraits(line.canRetry ? .isButton : [])
        .accessibilityAction { if line.canRetry { action() } }
    }
}

// "Not sent. Tap to try again." with its glyph, in the danger colour; a tap tries again when it can.
struct NotSentLine: View {
    let text: String
    let canRetry: Bool
    let action: () -> Void

    var body: some View {
        Button(action: { if canRetry { action() } }) {
            HStack(spacing: 4) {
                Image(systemName: "exclamationmark.circle")
                Text(text)
            }
            .font(.footnote)
            .foregroundColor(Palette.dangerWord)
        }
        .buttonStyle(.plain)
        .disabled(!canRetry)
    }
}

// The bubble itself: body text in the board's bubble colours, 18pt corners, a small tail on the last of a run.
struct BubbleText: View {
    @Environment(\.paneWidth) var paneWidth   // kosmos#9002
    let text: String
    let mine: Bool
    let tail: Bool
    let widthShare: CGFloat
    var faded = false
    var room = false   // kosmos#9619: a room post on its way reads its fences as the room's row will

    var body: some View {
        MessageBody(text: text, room: room, tableShare: Double(widthShare))   // kosmos#9619: a table draws as a table; any other message is the one Text it was
            .font(.body)
            .foregroundColor(Palette.primary.opacity(faded ? 0.6 : 1))
            .tint(Palette.link)
            // kosmos#7347 (Josh 10-27, Mona Lisa): 10 pt by 14 pt around the words, the Mac board's proportion.
            .padding(.vertical, 10)
            .padding(.horizontal, CGFloat(Board.bubbleInset))
            .background(
                // Two shapes, each filled on its own: one path holding both would cut a hole where they overlap.
                ZStack {
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                    if tail { BubbleTail(mine: mine) }
                }
                .foregroundColor(mine ? Palette.personBubble : Palette.agentBubble)
            )
            .overlay(PressedBubbleMark())   // kosmos#7419 build 11: the bubble itself, before its width frame
            .frame(maxWidth: paneWidth * widthShare, alignment: mine ? .trailing : .leading)
            .fixedSize(horizontal: false, vertical: true)
    }

}

// kosmos#9619: a message's text as the bubble draws it. A message with no Markdown table is the one Text it has always
// been; one with a table is its pieces in order, each table drawn as a table. `prose` draws the text pieces and the cells
// (the room adds its mention marks there), so a cell reads inline Markdown as a sentence does.
struct MessageBody: View {
    let text: String
    var prose: (String) -> AttributedString = { Board.messageTextKept($0) }   // kosmos#9639: kept by text
    var room = false   // a room post reads its fences as the board's pjBody does (Board.messageBlocks)
    // kosmos#9696: the share of the pane, and the inset on each side, of what this sits in, for a table's width budget.
    var tableShare = Board.bubbleShare
    var tableInset = Board.bubbleInset

    var body: some View {
        let blocks = Board.messageBlocks(text, room: room)
        if blocks.count == 1, case .text(let only) = blocks[0] {
            Text(prose(only))
        } else {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(blocks.enumerated()), id: \.offset) { _, block in
                    switch block {
                    case .text(let s): Text(prose(s))
                    case .table(let t): MessageTableView(table: t, format: prose, share: tableShare, inset: tableInset)   // review 4: a room's cells mark mentions too
                    }
                }
            }
        }
    }
}

// A table inside a bubble. Angel's call on #9619 (m8085): its height must be the same on every layout pass, at every
// width the list offers, so nothing here depends on the offered width. Each column is as wide as its widest cell, capped
// at columnCap, and cells wrap inside that; each row is as tall as its tallest cell at those widths. kosmos#9696 (Josh,
// build 79: a three-column table lost its whole third column past the bubble's edge): when those widths are more than
// Board.tableBudget, the wider columns are narrowed (Board.tableColumnWidths), none below its longest word. The budget is
// an estimate from the pane's width, never the width a pass offers. A table wider than the width it is given scrolls
// sideways inside the bubble. No ViewThatFits; no column width or row height is read from the width a layout pass offers
// (FitWidth reads it only to size the bubble).
struct MessageTableView: View {
    @Environment(\.openMessageLinks) private var openLinks   // kosmos#10605: the chat's or room's Links sheet
    @Environment(\.openURL) private var openURL   // review 2: each link's own action where no Links sheet is above
    @Environment(\.messageLinksOwnedAbove) private var ownedAbove   // review 3: a room post offers them for the whole post
    @Environment(\.paneWidth) private var paneWidth   // kosmos#9696: the bubble's budget comes from the pane, as its width does
    @Environment(\.legibilityWeight) private var legibility   // kosmos#9696: Bold Text draws every word heavier
    let table: Board.MessageTable
    // How a cell's text is drawn: the bubble's own prose reader, so a room's cells mark mentions as the board's do.
    var format: (String) -> AttributedString = { Board.messageTextKept($0) }
    var share = Board.bubbleShare   // kosmos#9696: of what the table sits in (MessageBody's tableShare)
    var inset = Board.bubbleInset
    // 200 pt at the default text size, growing with it (review 4), so the largest sizes are not a few letters a line.
    // It reads the text size, never the offered width, so a row's height still depends only on its cells.
    @ScaledMetric(relativeTo: .body) private var columnCap: CGFloat = 200
    // kosmos#9696: the narrowest a column is made to fit the bubble, growing with the text size: a few short words a line.
    @ScaledMetric(relativeTo: .body) private var columnFloor: CGFloat = 72
    @Environment(\.dynamicTypeSize) private var typeSize   // kosmos#9696: which body font to measure words in
    private let cellInset: CGFloat = 8   // a cell's space on each side of its words

    var body: some View {
        // Review 7: each cell is read once; its drawing, its links and its spoken words all come from that one reading.
        let head = table.header.map(format)
        let rows = table.rows.map { $0.map(format) }
        let drawn = Board.MessageTable(header: head.map { String($0.characters) }, aligns: table.aligns,
                                       rows: rows.map { $0.map { String($0.characters) } })
        let links = (head + rows.flatMap { $0 }).flatMap { Board.linkItems(in: $0) }   // kosmos#12082: with their own words
        let floors = columnFloors(table, drawn: drawn)
        // Review 2: a horizontal ScrollView takes all the width it is offered, so on its own a narrow table stretched its
        // bubble to full width. FitWidth gives it the table's own width, or the offered width when the table is wider.
        return FitWidth { ScrollView(.horizontal, showsIndicators: true) {
            TableCellsLayout(columns: max(1, head.count), cap: columnCap, floors: floors,
                             budget: CGFloat(Board.tableBudget(paneWidth: Double(paneWidth), share: share, inset: inset))) {
                ForEach(head.indices, id: \.self) { k in cell(head[k], column: k, header: true) }
                ForEach(rows.indices, id: \.self) { r in
                    ForEach(rows[r].indices, id: \.self) { k in cell(rows[r][k], column: k, header: false) }
                }
            }
        }.flashesIndicatorsOnAppear() }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Board.tableSpoken(drawn, cell: { $0 }))
        // Review 2: hidden children take their links with them, and a room post (merged with .combine) has no list of its
        // own, so the cells' links are offered here, as one action that opens the room's Links sheet (kosmos#10605: an
        // action per link put sixty ahead of everything else on a sixty-link table). A chat bubble ignores its children,
        // so there this is dropped and its own action (from the whole message) is the one heard.
        .accessibilityActions { if !ownedAbove { MessageLinksSheet.action(Board.linkChoices(items: links), open: openLinks, each: { openURL($0) }) } }
    }

    // kosmos#9696: each column's floor (Board.tableColumnFloors), its words measured in the fonts SwiftUI draws them in:
    // the body size for the reader's text size, each weight a step heavier with Bold Text on. Kept by the table's text,
    // the text size and Bold Text, so a redraw does not measure again.
    private func columnFloors(_ raw: Board.MessageTable, drawn t: Board.MessageTable) -> [CGFloat] {
        let heavier = legibility == .bold
        // Each row and cell is written with its length first, so no text in a cell can make two tables share a key.
        let rows = [t.header] + t.rows + [raw.header] + raw.rows
        let key = "\(typeSize)\(heavier ? "b" : "")|" + rows.map { r in "\(r.count)[" + r.map { "\($0.utf16.count):" + $0 }.joined() }.joined()
        if let hit = Self.keptFloors.object(forKey: key as NSString) as? [CGFloat], hit.count == t.header.count { return hit }
        let size = UIFont.preferredFont(forTextStyle: .body, compatibleWith: UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(typeSize))).pointSize
        let fonts: [Board.TableWordStyle: UIFont] = [
            .regular: .systemFont(ofSize: size, weight: heavier ? .semibold : .regular),
            .semibold: .systemFont(ofSize: size, weight: heavier ? .bold : .semibold),
            .strong: .systemFont(ofSize: size, weight: heavier ? .heavy : .bold),
            .code: .monospacedSystemFont(ofSize: size, weight: heavier ? .semibold : .regular),
        ]
        let out = Board.tableColumnFloors(drawn: t, raw: raw, measure: { word, style in
            Double(ceil((word as NSString).size(withAttributes: [.font: fonts[style] ?? UIFont.systemFont(ofSize: size)]).width))
        }, floor: Double(columnFloor), wordCap: Double(columnCap * Self.wordFloorShare), inset: Double(cellInset), slack: Double(wordSlack))
            .map { CGFloat($0) }
        Self.keptFloors.setObject(out as NSArray, forKey: key as NSString)
        return out
    }
    private let wordSlack: CGFloat = 2              // what a measured word may differ from the drawn one by
    private static let wordFloorShare: CGFloat = 0.6  // of columnCap: the widest a word holds its column
    private static let keptFloors: NSCache<NSString, NSArray> = { let c = NSCache<NSString, NSArray>(); c.countLimit = 200; return c }()

    private func cell(_ text: AttributedString, column: Int, header: Bool) -> some View {
        let align = column < table.aligns.count ? table.aligns[column] : .unset
        return Text(text)
            .font(header ? .body.weight(.semibold) : .body)
            .multilineTextAlignment(align == .right ? .trailing : align == .center ? .center : .leading)
            .padding(.vertical, 6)
            .padding(.horizontal, cellInset)
            .frame(maxWidth: .infinity, maxHeight: .infinity,
                   alignment: align == .right ? .topTrailing : align == .center ? .top : .topLeading)
            .background(header ? Palette.ringTrack : Color.clear)
            .overlay(Rectangle().strokeBorder(Palette.primary.opacity(0.18), lineWidth: 0.5))
    }

}

// kosmos#9696: a table that scrolls sideways shows its scroll bar for a moment each time it comes into view, so the
// columns past the edge are seen to be there (iOS 17 and later; on iOS 16 the bar shows only while scrolling).
extension View {
    @ViewBuilder func flashesIndicatorsOnAppear() -> some View {
        if #available(iOS 17.0, *) { self.scrollIndicatorsFlash(onAppear: true) } else { self }
    }
}

// Holds one view at its own width (what it asks for with no width given), or at the width offered when that is less;
// its height is the view's at that width. A table's ScrollView is the one view: its height does not depend on its width
// (TableCellsLayout never reads one), so this never changes a row's height, only how wide the bubble is (review 2).
struct FitWidth: Layout {
    private func width(_ proposal: ProposedViewSize, _ subviews: Subviews) -> CGFloat {
        let own = subviews.first?.sizeThatFits(.unspecified).width ?? 0
        return min(own, proposal.width ?? own)
    }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let v = subviews.first else { return .zero }
        let w = width(proposal, subviews)
        return CGSize(width: w, height: v.sizeThatFits(ProposedViewSize(width: w, height: nil)).height)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(width: bounds.width, height: bounds.height))
    }
}

// Lays a table's cells out row by row (subviews in reading order, `columns` to a row). Its size depends only on the cells:
// the width it is offered is never read, so every layout pass gives the same size (kosmos#9619, #7420).
struct TableCellsLayout: Layout {
    let columns: Int
    let cap: CGFloat
    var floors: [CGFloat] = []         // kosmos#9696: the least each column is narrowed to
    var budget: CGFloat = .infinity   // kosmos#9696: the pane's budget for the whole table (never the offered width)

    // Each cell is measured once per change of the cells (review 3), not once for the size and again for the placing.
    struct Cache { var widths: [CGFloat] = []; var heights: [CGFloat] = [] }
    func makeCache(subviews: Subviews) -> Cache { measure(subviews) }
    func updateCache(_ cache: inout Cache, subviews: Subviews) { cache = measure(subviews) }

    private func measure(_ subviews: Subviews) -> Cache {
        var natural = [Double](repeating: 0, count: columns)
        for (i, v) in subviews.enumerated() {
            natural[i % columns] = max(natural[i % columns], Double(v.sizeThatFits(.unspecified).width.rounded(.up)))
        }
        // kosmos#9696: capped, then the wider columns narrowed to the budget, none under its floor.
        let widths = Board.tableColumnWidths(natural: natural, cap: Double(cap), floors: floors.map { Double($0) }, budget: Double(budget))
            .map { CGFloat($0) }
        let rows = (subviews.count + columns - 1) / columns
        var heights = [CGFloat](repeating: 0, count: rows)
        for (i, v) in subviews.enumerated() {
            let h = v.sizeThatFits(ProposedViewSize(width: widths[i % columns], height: nil)).height.rounded(.up)
            heights[i / columns] = max(heights[i / columns], h)
        }
        return Cache(widths: widths, heights: heights)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
        CGSize(width: cache.widths.reduce(0, +), height: cache.heights.reduce(0, +))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
        var y = bounds.minY
        for r in cache.heights.indices {
            var x = bounds.minX
            for k in 0..<columns {
                let i = r * columns + k
                // Review 7: the cache is rebuilt whenever the cells change; these guards make a stale one harmless.
                guard i < subviews.count, k < cache.widths.count, r < cache.heights.count else { break }
                subviews[i].place(at: CGPoint(x: x, y: y), anchor: .topLeading,
                                  proposal: ProposedViewSize(width: cache.widths[k], height: cache.heights[r]))
                x += cache.widths[k]
            }
            y += cache.heights[r]
        }
    }
}

// The small tail on the last bubble of a run, at the bottom corner on the speaker's side (Messages' convention).
struct BubbleTail: Shape {
    let mine: Bool

    func path(in rect: CGRect) -> Path {
        // Drawn for the right side and mirrored for the left. It fills the rounded corner and curls out 5pt.
        let w: CGFloat = 20
        let h: CGFloat = 18
        var p = Path()
        p.move(to: CGPoint(x: rect.maxX - w, y: rect.maxY))
        p.addLine(to: CGPoint(x: rect.maxX + 5, y: rect.maxY))
        p.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.maxY - h * 0.55), control: CGPoint(x: rect.maxX, y: rect.maxY - 1))
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - h))
        p.addLine(to: CGPoint(x: rect.maxX - w, y: rect.maxY - h))
        p.closeSubpath()
        guard !mine else { return p }
        return p.applying(CGAffineTransform(scaleX: -1, y: 1).translatedBy(x: -(rect.minX + rect.maxX), y: 0))
    }
}

// kosmos#8283 (Josh 11-09, against Discord's "is typing"), the UIKit list only: "<dots> <name> is working" over the strip
// just above the box, in the room the box's fade keeps clear of the newest message (endRoom), so it takes no row in the list:
// an idle chat has no empty row under its newest message, and the line coming and going moves nothing (#7348). Its bottom
// sits 4 pt above the strip's top, on a ground that fades in from 6 pt above it, so a reader higher up sees messages fade out
// behind it, never its words over theirs. Not while the pull's dots show (#8072): they rest in the same room, centred, and a
// long name would reach them. One line always, so its height is known: a hidden copy with still dots measures it
// (lineHeight, for endRoom).
struct WorkingStrip: View {
    @ObservedObject var endPull: EndPullDriver
    let working: Bool
    let name: String
    @Binding var lineHeight: CGFloat

    // Written only when it changes the room under the newest message (endRoom), so at the default text size the chat's state
    // is never changed by it as a chat opens.
    private func note(_ h: CGFloat) {
        let room = { (line: CGFloat) in max(ChatView.fadeHeight + 8, line + 10) }
        if room(h) != room(lineHeight) { lineHeight = h }
    }

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            WorkingLine(name: name, animated: false).lineLimit(1).hidden()
                .background(GeometryReader { g in
                    Color.clear.onAppear { note(g.size.height) }.onChange(of: g.size.height) { note($0) }
                })
                .padding(.horizontal, 16).padding(.bottom, 4)
            if working && !endPull.dotsUp {
                WorkingLine(name: name).lineLimit(1)
                    .padding(.horizontal, 16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 6).padding(.bottom, 4)
                    .background(LinearGradient(stops: [.init(color: Palette.chatGround.opacity(0), location: 0),
                                                       .init(color: Palette.chatGround, location: 0.45)],
                                               startPoint: .top, endPoint: .bottom))
            }
        }
        // A frame of no height at the strip's top, the line standing on it and drawn upward (an alignment guide here moved
        // nothing: measured 11-09, the line sat on the box's edge either way).
        .frame(maxWidth: .infinity, maxHeight: 0, alignment: .bottomLeading)
        .allowsHitTesting(false)
    }
}

// "<dots> <name> is working": the board's wave (LayerWaveDots, kosmos#7427); VoiceOver hears the words only.
struct WorkingLine: View {
    let name: String
    /// kosmos#7348: false for the hidden copy that keeps the line's room: still dots, so no animation runs in every chat.
    var animated = true

    var body: some View {
        // kosmos#7427: the board's wave (LayerWaveDots), not three dots pulsing together.
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            #if DEBUG
            // kosmos#7427 review 2 debug: KOSMOS_SAMPLE_CLOCKDOTS=1 draws the clock-drawn dots here, as the control.
            // kosmos#7427 build 16: KOSMOS_SAMPLE_SWIFTDOTS=1 draws build 15's WaveDots, the control for the layer-drawn ones.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_CLOCKDOTS"] == "1" { WorkingDots() }
            else if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SWIFTDOTS"] == "1" { WaveDots() } else { LayerWaveDots(still: !animated) }
            #else
            LayerWaveDots(still: !animated)   // review 2: inside the thread, never the clock-drawn WorkingDots; build 16: layer-drawn
            #endif
            Text("\(name) is working")
        }
        .font(.footnote)
        .foregroundColor(Palette.secondary)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(name) is working")
    }
}

// kosmos#8958: an unsent draft as the board draws it (dm-draft): Kosmos's band, the words quoted, and its two actions.
struct UnsentDraftRow: View {
    let words: String
    let busy: Bool
    let use: () -> Void
    let dismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(Board.draftBand).font(.footnote).foregroundColor(Palette.secondary)
            Text(words).font(.callout).foregroundColor(Palette.primary)
                .textSelection(.enabled)
                .padding(.leading, 10)
                .overlay(Rectangle().fill(Palette.secondary.opacity(0.4)).frame(width: 3), alignment: .leading)
                .accessibilityLabel(Text("The text that was in its input box: ") + Text(words))
            // Review 2: side by side where they fit, one above the other at large text sizes.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) { buttons }
                VStack(alignment: .leading, spacing: 8) { buttons }
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(Palette.card))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.pillStroke, lineWidth: 0.5))
        .accessibilityElement(children: .contain)
    }

    // Review 1: the frame on the label, so the whole 44 pt is the tap target (as the title's button).
    @ViewBuilder private var buttons: some View {
        Button(action: use) { action(Board.draftUse) }.buttonStyle(.plain)
        Button(action: dismiss) { action(Board.draftDismiss) }.buttonStyle(.plain).disabled(busy).opacity(busy ? 0.5 : 1)
    }

    private func action(_ words: String) -> some View {
        Text(words).font(.footnote.weight(.semibold)).foregroundColor(Palette.link)
            .padding(.horizontal, 14)
            .frame(minHeight: 44)
            .background(RoundedRectangle(cornerRadius: 10).stroke(Palette.secondary.opacity(0.4), lineWidth: 1))
            .contentShape(Rectangle())
    }
}

// Mona Lisa's way-through row: a card-colour pill that opens the agent's chat on the board, or, with no action
// (kosmos#8952: a question or permission), the same pill that only says something.
struct WayThroughRow: View {
    let text: Text
    let action: (() -> Void)?
    // kosmos#8957: what VoiceOver says, when the text carries the board icon (whose symbol name it would read).
    var spoken: String? = nil

    var body: some View {
        if let action, let spoken {
            Button(action: action) { pill }.buttonStyle(.plain).accessibilityLabel(spoken)
        } else if let action {
            Button(action: action) { pill }.buttonStyle(.plain)
        } else {
            pill.accessibilityElement(children: .combine)
        }
    }

    private var pill: some View {
        text.font(.footnote).foregroundColor(Palette.secondary)
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 12).padding(.vertical, 9)
            .background(RoundedRectangle(cornerRadius: 12).fill(Palette.card))
            // White on the light ground barely shows (Mona Lisa's review): a hairline in light mode only.
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.pillStroke, lineWidth: 0.5))
    }
}

extension Palette {
    // The board's own chat colours (Mona Lisa's slice 3a spec: Josh 2026-09-25 and #3340 for night mode).
    static let personBubble = pair(0xe8ebf5, 0x1b1f65)
    static let agentBubble = pair(0xfbf4e4, 0x252529)
    static let link = pair(0x2457c5, 0x9db8ff)
    static let pillStroke = pair(0xe3e1dc, 0x000000, lightAlpha: 1, darkAlpha: 0)
}

extension ChatView {
    #if DEBUG
    // kosmos#7265 (10-27): KOSMOS_SAMPLE_NOKEEP=1 turns off only carryDropped, the control for it.
    static let sampleNoKeep = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOKEEP"] == "1"
    #else
    static let sampleNoKeep = false
    #endif
}

// kosmos#7265: whether the person is scrolling the chat (iOS 18 scroll phases), and a call when their scroll comes to
// rest. Before iOS 18 nothing is reported and the chat reads the end marker as before.
struct PersonScroll: ViewModifier {
    @Binding var scrolling: Bool
    let rested: () -> Void
    @ViewBuilder func body(content: Content) -> some View {
        if #available(iOS 18.0, *) {
            content.onScrollPhaseChange { _, phase in
                let now = phase == .interacting || phase == .decelerating || phase == .tracking
                // Every scroll that comes to rest re-reads where the reader is (review: a status-bar tap scrolls in the
                // animating phase, which is not counted as the person's, and would otherwise leave atBottom true).
                if now { scrolling = true } else if phase == .idle { scrolling = false; rested() }
            }
        } else {
            content
        }
    }
}

// kosmos#7609 (10-30, measured on the iOS 26.5 simulator and CI's runner): bringing the keyboard up while reading higher
// up moved the conversation (the reader's row 149 to 186..225, or off the screen), with the side lock and with the id
// anchor each switched off, so it is iOS 26's own keyboard handling; iOS 27 keeps the row where it was. Not caused here,
// so not prevented here: undone. When the keyboard starts to show while the reader is not at the newest message (`hold`),
// the reader's row (Board.readerRow: the highest whose top shows, or the one the reader is inside), its place in the
// content and the scroll offset are kept; once the keyboard is up the offset is put at that offset plus how far the row
// moved in the content, so the row is where it was on the screen, if nobody is scrolling. At the newest message the chat's
// own keep (keepNewestInView) moves it on purpose, so nothing is held then. KOSMOS_SAMPLE_NOKBHOLD=1 (Debug) is the control.
// kosmos#7645 (CI round 4, 10-30): the hold used to keep the scroll OFFSET, and on CI's runner the rows above were measured
// again as the keyboard rose (content 14008 to 15249 pt): the same offset was then another place, and putting it back moved
// the row off the screen. A row's place in the content moves with the heights above it, so following it does not.
struct KeyboardHold: UIViewRepresentable {
    let hold: Bool
    // Review 1: how many rows of earlier pages the chat holds. A change between will-show and the put-back ends the hold.
    let above: Int
    // Review 2: the chat's own moves and its search words; a change means the app moved or refiltered the list itself, so
    // the hold stands down (in the same update, before that scroll is applied). A status-bar tap to the top has no such
    // signal: one inside the 1.5 s window is put back (known, narrow).
    let moves: String
    // kosmos#7645: where each drawn row is on the screen (iOS 26 and later, RowTop), read for the reader's row.
    let rows: RowTops
    // Review 3: told after each put-back, so the chat can read again whether the newest message is on screen.
    var onPutBack: () -> Void = {}
    // kosmos#7609: given, the reader's row not drawn at did-show is placed by its id (a list whose estimated heights move by
    // thousands of points cannot use the last reading) and settled by its place on the screen. Without it, such a row is put
    // back by its last reading. A drawn row is put back by its place in the content either way.
    var onRowLost: ((String, CGFloat) -> Void)? = nil
    func makeUIView(context: Context) -> Probe {
        let p = Probe(); p.hold = hold; p.above = above; p.moves = moves; p.rows = rows; p.onPutBack = onPutBack; p.onRowLost = onRowLost; return p
    }
    func updateUIView(_ view: Probe, context: Context) {
        if view.moves != moves { view.standDown() }
        if view.above != above { view.pageLanded() }
        view.hold = hold; view.above = above; view.moves = moves; view.rows = rows; view.onPutBack = onPutBack; view.onRowLost = onRowLost
    }

    final class Probe: UIView {
        // Review 1: a reading taken while `hold` was true is dropped the moment it turns false (the reader reached the newest).
        var hold = false { didSet { if !hold { standDown() } } }
        var above = 0
        var moves = ""
        var rows: RowTops?
        var onPutBack: () -> Void = {}
        var onRowLost: ((String, CGFloat) -> Void)?
        private var keptScreenTop: CGFloat = 0
        // kosmos#7690: the keyboard's tracking can have SwiftUI move the list to the id anchor up to a moment BEFORE will-show (measured
        // 20 and 50 ms on CI), so will-show would read the moved list as the reader's place. Set by a jump no finger and no app move
        // made, with the keyboard down (so never the hold's own writes), used once.
        private var lastJump: (from: CGFloat, to: CGFloat, at: Date)?
        // Review 1: the app's own move lands after the stand-down, in a later turn (toRow, goNewest), so it is ignored for a moment.
        // Stamped too by a page landing and whenever hold is set false: a jump missed that way is the old behaviour for one keyboard.
        private var appMovedAt: Date?
        private var offsetWatch: NSKeyValueObservation?
        // A settle waiting its 0.1 s is dropped by anything that ends the hold's claim on the list: a stand-down (the app's
        // own move, the reader at the newest), the keyboard going, the chat leaving the window, or the next keyboard starting
        // to show.
        private var settleToken = 0
        // Between did-show and will-hide: a will-show then is the same keyboard changing, and does not drop a waiting settle
        // (the did-show that follows does, starting its own hold). A will-hide that never comes changes only that.
        private var keyboardUp = false
        // kosmos#7609: after a row is placed by id, 0.1 s later (and one more main-queue turn), its fresh place on the screen
        // against its will-show top `want`; the offset takes up the difference, inside what can be scrolled to
        // (Board.settleOffset). Not under a finger, and not once earlier messages landed or the width changed since the reading
        // (putBack's own stand-downs). A row not drawn yet is tried again every 0.1 s until `until`, the end of the hold's
        // window; a correction (a first try's or a retry's) is looked at once more (relooked); once settled the hold guards the
        // row again until then (iOS 26 moves the list more than once after did-show), with its own end timer.
        // The chat reads its newest again (onPutBack) after the first try however it ends, dropped
        // included, since the placing itself may have shown the end, and after any try that moved the list.
        // relooked: the one look after a correction has been asked (kosmos#7609: a retry's correction had none).
        private func settleOnScreen(_ id: String, above: Int, width: CGFloat, want: CGFloat, until: Date, retried: Bool = false, relooked: Bool = false) {
            let token = settleToken
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                guard token == self.settleToken, let sv = self.scroll else { if !retried { self.onPutBack() }; return }
                var acted = !retried
                defer { if acted { self.onPutBack() } }
                if sv.isTracking || sv.isDragging || sv.isDecelerating { ChatView.trace("keyboard hold: settle skipped, a finger"); return }
                // kosmos#7654: a reading that does not agree with the list is the stale one the row left behind, as good as not drawn.
                let bandTop = sv.convert(CGPoint(x: 0, y: sv.contentOffset.y + sv.adjustedContentInset.top), to: nil).y
                guard let r = self.rows?.y[id],
                      !Board.readingsHere(["row": (top: r.top, content: r.content)], offset: Double(sv.contentOffset.y + sv.adjustedContentInset.top),
                                          bandTop: Double(bandTop), slack: Board.readingSlack).isEmpty else {
                    ChatView.trace(retried ? "keyboard hold: settle retry, no good reading of the row" : "keyboard hold: settle, no good reading of the row")
                    if Date() >= until { ChatView.trace("keyboard hold: settle gave up") }
                    // A row with no last reading belongs to readings that were cleared (another chat): nothing to settle.
                    if Date() < until, self.rows?.last[id] != nil { self.settleOnScreen(id, above: above, width: width, want: want, until: until, retried: true, relooked: relooked) }
                    return
                }
                if self.above != above || abs(sv.bounds.width - width) > 0.5 { ChatView.trace("keyboard hold: settle skipped, the list changed"); return }
                let moved = CGFloat(r.top) - want
                ChatView.trace("keyboard hold: settle, row off by \(Int(moved)), \(Self.numbers(sv))")
                if abs(moved) > 1 {   // any size: the reading agreed with the list above, so this one is true
                    acted = true
                    let i = sv.adjustedContentInset
                    let target = Board.settleOffset(offset: Double(sv.contentOffset.y), moved: Double(moved), insetTop: Double(i.top),
                                                    insetBottom: Double(i.bottom), contentHeight: Double(sv.contentSize.height),
                                                    viewHeight: Double(sv.bounds.height))
                    sv.contentOffset = CGPoint(x: sv.contentOffset.x, y: CGFloat(target))
                    // kosmos#7654: read once more: on CI's runner a 7 pt correction was undone while the list settled and nothing looked again.
                    // kosmos#7609 (main run 41713564948): also after a retry's correction (27 pt corrected, 20 pt left, no look).
                    if !relooked, Date() < until { self.settleOnScreen(id, above: above, width: width, want: want, until: until, retried: true, relooked: true); return }
                }
                if Date() < until, self.guarding == nil {
                    // The row's place in the content and the offset as they are now, settled: what the watch keeps from here.
                    self.guarding = ((id, CGFloat(r.content), sv.contentOffset.y, above, width, Date()), until)
                    self.watchRow(id, last: CGFloat(r.content))
                    ChatView.trace("keyboard hold: guarding again after the placing")
                    let mine = self.generation
                    DispatchQueue.main.asyncAfter(deadline: .now() + until.timeIntervalSinceNow + 0.05) { [weak self] in
                        guard let self, self.generation == mine, self.guarding != nil else { return }
                        if let sv = self.scroll { ChatView.trace("keyboard hold: window ended \(Self.numbers(sv))") }
                        self.endGuard()
                    }
                }
            } }
        }
        // The reader's row placed by its id and settled by its place on the screen, for a reading that cannot be used. False when
        // there is no way to place it. The same stand-downs as putBack: under a finger, earlier messages landed, or the width changed.
        private func placeById(_ kept: Reading, far: Bool) -> Bool {
            guard let lost = onRowLost, let sv = scroll else { return false }
            if sv.isTracking || sv.isDragging || sv.isDecelerating { ChatView.trace("keyboard hold: skipped, a finger"); endGuard(); return true }
            if above != kept.above { ChatView.trace("keyboard hold: skipped, earlier messages landed"); endGuard(); return true }
            if abs(sv.bounds.width - kept.width) > 0.5 { ChatView.trace("keyboard hold: skipped, the width changed"); endGuard(); return true }
            let top = sv.convert(CGPoint(x: 0, y: sv.contentOffset.y + sv.adjustedContentInset.top), to: nil).y
            let bottom = sv.convert(CGPoint(x: 0, y: sv.contentOffset.y + sv.bounds.height - sv.adjustedContentInset.bottom), to: nil).y
            let f = CGFloat(Board.bandFraction(Double(keptScreenTop), bandTop: Double(top), bandBottom: Double(bottom)))
            ChatView.trace(far ? "keyboard hold: row moved far off, placed by id at \(Int(f * 100))% of the screen" : "keyboard hold: row not drawn at did-show, placed by id at \(Int(f * 100))% of the screen")
            // f is the row's will-show top against the band as it is now (keyboard up), and scrollTo lines up the row's
            // point f, not its top: an approximate place, which the settle then corrects to the will-show top.
            // A will-show top now under the keyboard is held to the band's bottom (f = 1); the settle then aims at the
            // will-show top all the same, its own place on the screen before the keyboard.
            let until = guarding?.until ?? Date().addingTimeInterval(Self.window)
            lost(kept.row, f); endGuard()
            settleOnScreen(kept.row, above: kept.above, width: kept.width, want: keptScreenTop, until: until)
            return true
        }
        // While held, every move of the reader's row is put back (deferred to the next turn of the main queue, so a move made
        // inside a layout pass is answered after it); the row leaving the drawn rows is put back once by its last reading, and
        // the hold ends.
        private func watchRow(_ row: String, last: CGFloat) {
            rows?.watch = (row, { [weak self, weak rows = self.rows] r in
                guard let r else {
                    ChatView.trace("keyboard hold: the row left the drawn rows while held")
                    let at = CGFloat(rows?.last[row] ?? Double(last))
                    DispatchQueue.main.async { self?.putBack(at); self?.endGuard() }; return
                }
                DispatchQueue.main.async { self?.putBack(CGFloat(r.content)) }
            })
        }
        func standDown() { saved = nil; savedKeyboard = nil; lastJump = nil; appMovedAt = Date(); endGuard(); settleToken &+= 1 }
        // Review 2: a page landing above moves the offset by its height with nothing moving on the screen: not the keyboard's jump.
        func pageLanded() { lastJump = nil; appMovedAt = Date() }
        // The reader's row, its place in the content and the scroll offset when the keyboard started to show, the rows above
        // and the width, and when (review 1: a will-show with no did-show, an iPad's floating keyboard say, must not leave a
        // reading for a later one).
        typealias Reading = (row: String, content: CGFloat, offset: CGFloat, above: Int, width: CGFloat, at: Date)
        private var saved: Reading?
        // kosmos#7609 review 1: the keyboard frame that reading's will-show announced.
        private var savedKeyboard: CGRect?
        private var observers: [NSObjectProtocol] = []
        private weak var scroll: UIScrollView?
        // The reading being held after did-show, and until when; the row's moves are answered only meanwhile.
        private var guarding: (kept: Reading, until: Date)?
        private var generation = 0   // review 2: a timer from an earlier keyboard never ends a later guard
        private var replaced = false   // kosmos#7654: the one placing a far put-back may ask for, per keyboard
        // kosmos#7645: 1.5 s, not 0.8: on CI's runner did-show came 1.3 s after will-show, and with the anchor let go nothing
        // fights a longer window (a finger or the app's own move still ends it).
        static let window: TimeInterval = 1.5
        // How old a will-show reading may be at its did-show (kosmos#7609: measured 3.4 s on CI).
        static let staleAfter: TimeInterval = 6
        // kosmos#7690: a move this large with no finger on the list, this soon before will-show, was not the reader's.
        static let jumpSize: CGFloat = 100
        static let jumpWindow: TimeInterval = 0.25
        static let jumpSettle: CGFloat = 20
        static let appMoveQuiet: TimeInterval = 0.3
        private func endGuard() { guarding = nil; rows?.watch = nil }
        #if DEBUG
        private var jumpWatch: NSKeyValueObservation?
        private var heightTimer: Timer?   // kosmos#7420, KOSMOS_SAMPLE_HEIGHT=1
        private var walkTimer: Timer?   // kosmos#7420, KOSMOS_SAMPLE_WALK=1: the walk under way, ended on re-entry
        private var walkStart: DispatchWorkItem?   // its start, 4 s after opening, cancelled on re-entry
        private var walkNewest: DispatchWorkItem?   // its ask for the newest, 2 s after the top, cancelled on re-entry
        private func walkSay(_ phase: String) {
            guard let rows else { return }
            NotificationCenter.default.post(name: .sampleWalking, object: rows, userInfo: ["phase": phase])
        }
        static let walkStepsMax = 400   // 2 minutes of steps
        // kosmos#7420: points and counts only (the allow-list test pins this line): the reported content height, the offset,
        // how many rows have a reading in RowTops, the first and last of those rows' tops in the content, and the content
        // past the last row's top (its own height included).
        static func heightLine(_ sv: UIScrollView, rows: RowTops) -> String {
            let at = rows.y.values.map(\.content), first = at.min() ?? 0, last = at.max() ?? 0, size = sv.contentSize.height
            return "content \(Int(size)), y \(Int(sv.contentOffset.y)), drawn \(at.count), from \(Int(first)) to \(Int(last)), past last \(Int(size - last))"
        }
        #endif
        // kosmos#7690: from, to and the app's own frames on the stack, Debug only.
        static func jumpLine(_ a: CGFloat, _ b: CGFloat) -> String {
            // Every frame past KVO's own: the jump comes from the framework, and a filter on our symbols hid who.
            let frames = Thread.callStackSymbols.dropFirst(3).prefix(28).map { String($0.split(separator: " ").dropFirst(3).first?.prefix(46) ?? "?") }
            return "\(Int(a)) to \(Int(b)) by " + frames.joined(separator: " < ")
        }
        // kosmos#7654: the rows nearest the held one, named, in a Debug run of the sample room or chat only: its ids hold no one's words.
        // Everywhere else the words "not sampled". A held row whose numbers say nothing moved could not be identified without this.
        static func sampleRows(_ rows: RowTops, held: String) -> String {
            #if DEBUG
            guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1" else { return "not sampled" }
            let at = rows.y[held]?.content ?? 0
            let near = rows.y.sorted { abs($0.value.content - at) < abs($1.value.content - at) }.prefix(10)   // nearest the held row in the content: old rows no longer crowd them out
            return "\(held): " + near.map { "\($0.key) \(Int($0.value.top))/\(Int($0.value.content))" }.joined(separator: ", ")
            #else
            return "not sampled"
            #endif
        }
        // kosmos#7645 round 4: the scroll's numbers for the record (points only).
        static func numbers(_ sv: UIScrollView) -> String {
            "y \(Int(sv.contentOffset.y)), content \(Int(sv.contentSize.height)), showing \(Int(sv.bounds.height - sv.adjustedContentInset.top - sv.adjustedContentInset.bottom))"
        }
        // Review 1: not under a finger (down, or dragging, or flinging), and not when a page of earlier messages landed above
        // meanwhile, nor after a rotation: each ends the hold for this keyboard. The reader's row stays where it was on the
        // screen when the offset is the one at will-show plus how far the row moved in the content (rows above measured again):
        // one SwiftUI number, so answering the same reading twice writes the same value, and if iOS's own move already did
        // that, nothing is written.
        private func putBack(_ content: CGFloat) {
            guard let g = guarding, let sv = scroll else { return }
            guard Date() < g.until else { endGuard(); return }
            if sv.isTracking || sv.isDragging || sv.isDecelerating { ChatView.trace("keyboard hold: skipped, a finger"); endGuard(); return }
            if above != g.kept.above { ChatView.trace("keyboard hold: skipped, earlier messages landed"); endGuard(); return }
            if abs(sv.bounds.width - g.kept.width) > 0.5 { ChatView.trace("keyboard hold: skipped, the width changed"); endGuard(); return }
            let i = sv.adjustedContentInset
            let target = CGFloat(Board.holdTarget(offset: Double(g.kept.offset), content: Double(content), keptContent: Double(g.kept.content),
                                                  insetTop: Double(i.top), insetBottom: Double(i.bottom),
                                                  contentHeight: Double(sv.contentSize.height), viewHeight: Double(sv.bounds.height)))
            let moved = sv.contentOffset.y - target   // how far the row is from its place on the screen, the number the record keeps
            guard abs(moved) > 1 else { return }
            // kosmos#7654: a put-back past a screenful answers a reading that cannot be used (CI, after a good placing: -7336 sent the
            // row away). Placed by id once for this keyboard; a second one leaves the list alone.
            // The whole view, not the band left by the keyboard: in landscape that is nearly nothing.
            if Board.holdReadingFar(moved: Double(moved), showing: Double(sv.bounds.height)) {
                ChatView.trace("keyboard hold: put back \(Int(moved)) refused, past a screenful")
                ChatView.trace("keyboard hold: at \(Self.numbers(sv))")
                if replaced { endGuard(); return }
                replaced = true
                if !placeById(g.kept, far: true) { endGuard() }
                return
            }
            ChatView.trace("keyboard hold: put back \(Int(moved))")
            sv.contentOffset = CGPoint(x: sv.contentOffset.x, y: target)
            ChatView.trace("keyboard hold: now \(Self.numbers(sv))")
            onPutBack()
        }
        // Review 1: only where it was measured (iOS 26, which moves the list; 27 does not, so it is a no-op there). On 16 to
        // 18 the system's own keyboard moves were never measured, and undoing them blind could be the bug.
        #if DEBUG
        static let off: Bool = { if #available(iOS 26.0, *) { return ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOKBHOLD"] == "1" } else { return true } }()
        #else
        static let off: Bool = { if #available(iOS 26.0, *) { return false } else { return true } }()
        #endif
        override init(frame: CGRect) { super.init(frame: frame); isUserInteractionEnabled = false; isHidden = true }
        required init?(coder: NSCoder) { nil }
        deinit { observers.forEach(NotificationCenter.default.removeObserver) }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            observers.forEach(NotificationCenter.default.removeObserver); observers = []; saved = nil; savedKeyboard = nil; endGuard(); settleToken &+= 1
            keyboardUp = false
            #if DEBUG
            heightTimer?.invalidate(); heightTimer = nil
            walkStart?.cancel(); walkStart = nil
            walkNewest?.cancel(); walkNewest = nil
            if walkTimer != nil { walkTimer?.invalidate(); walkTimer = nil; walkSay("end") }
            #endif
            guard window != nil, !Self.off else { return }
            var up = superview
            while let v = up, !(v is UIScrollView) { up = v.superview }
            scroll = up as? UIScrollView
            lastJump = nil
            offsetWatch = scroll?.observe(\.contentOffset, options: [.old, .new]) { [weak self] v, c in
                // kosmos#7609 review 1: the reader's own scroll between will-show and did-show is their new place: the reading goes.
                // A drag, not a resting finger (review 5).
                if let self, self.saved != nil, v.isDragging {
                    self.saved = nil; self.savedKeyboard = nil; ChatView.trace("keyboard hold: the reader scrolled before did-show, dropped"); return
                }
                guard let self, let a = c.oldValue?.y, let b = c.newValue?.y, !self.keyboardUp, self.saved == nil, self.guarding == nil,
                      !v.isTracking, !v.isDragging, !v.isDecelerating else { return }
                let now = Date()
                if let t = self.appMovedAt, now.timeIntervalSince(t) < Self.appMoveQuiet { return }
                // Review 1: a jump in two steps, or a settle after it, is one move from where the list was.
                if let j = self.lastJump, now.timeIntervalSince(j.at) <= Self.jumpWindow, abs(a - j.to) <= Self.jumpSettle { self.lastJump = (j.from, b, j.at); return }
                if abs(b - a) > Self.jumpSize { self.lastJump = (a, b, now) }
            }
            #if DEBUG
            // kosmos#7420: a Debug sample run with KOSMOS_SAMPLE_HEIGHT=1 too: every half second, the content height the list
            // reports against where its drawn rows sit in that content, to see the lazy list's estimate (124690 pt for about
            // 19498 measured on Josh's phone) grow as the window lands.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_TRACE"] == "1", ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_HEIGHT"] == "1" {
                let height = Timer(timeInterval: 0.5, repeats: true) { [weak self] t in
                    guard let self, self.window != nil else { t.invalidate(); return }   // the chat left: no more lines
                    guard let v = self.scroll, let r = self.rows, r.isChat else { return }
                    ChatView.trace("height: \(Self.heightLine(v, rows: r))", ring: false)
                }
                RunLoop.main.add(height, forMode: .common)   // .common: lines keep coming while a finger scrolls too
                heightTimer = height
                // KOSMOS_SAMPLE_WALK=1
                if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_WALK"] == "1" {
                    let start = DispatchWorkItem { [weak self] in
                        guard let self, self.window != nil, let rows = self.rows, rows.isChat else { return }   // a rebuilt or closed list, or a room: no walk
                        rows.walkTaken = false
                        self.walkSay("start")
                        var steps = 0
                        self.walkTimer = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] t in
                            guard let self, self.window != nil, let v = self.scroll else {
                                t.invalidate(); self?.walkTimer = nil; self?.walkSay("end"); return
                            }
                            steps += 1
                            // The chat takes the start only on screen; a walk it did not take (checked a tick later, once the
                            // notice has landed) would scroll a list still holding its "end" anchor, so it does not run.
                            if steps == 1, self.rows?.walkTaken != true {
                                t.invalidate(); self.walkTimer = nil
                                ChatView.trace("height: walk not taken, the chat is not on screen", ring: false); self.walkSay("end"); return
                            }
                            if steps > Self.walkStepsMax {
                                t.invalidate(); self.walkTimer = nil; ChatView.trace("height: walk gave up", ring: false); self.walkSay("end"); return
                            }
                            let top = -v.adjustedContentInset.top
                            if v.contentOffset.y <= top + 1 {
                                t.invalidate(); self.walkTimer = nil; ChatView.trace("height: walk at the top", ring: false)
                                self.walkSay("end")
                                let newest = DispatchWorkItem { [weak self] in
                                    guard let self, self.window != nil else { return }
                                    ChatView.trace("height: walk asks for the newest", ring: false)
                                    self.walkSay("newest")
                                }
                                self.walkNewest = newest
                                DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: newest)
                                return
                            }
                            v.setContentOffset(CGPoint(x: 0, y: max(top, v.contentOffset.y - v.bounds.height)), animated: false)
                        }
                    }
                    walkStart = start
                    DispatchQueue.main.asyncAfter(deadline: .now() + 4, execute: start)
                }
            }
            // kosmos#7690: a Debug sample run with a trace: every jump of the list and what made it (the tap on the box moves a room by
            // about 490 pt before will-show, measured on CI).
            jumpWatch = nil
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_TRACE"] == "1" {
                jumpWatch = scroll?.observe(\.contentOffset, options: [.old, .new]) { v, c in
                    guard let a = c.oldValue?.y, let b = c.newValue?.y, abs(b - a) > 100 else { return }
                    let tall = Int(v.bounds.height), inset = Int(v.adjustedContentInset.bottom), sized = Int(v.contentSize.height)
                    ChatView.trace("keyboard hold: list \(tall) tall, bottom inset \(inset), content \(sized)")
                    ChatView.trace("keyboard hold: jump \(Self.jumpLine(a, b))")
                }
            }
            #endif
            let nc = NotificationCenter.default
            observers.append(nc.addObserver(forName: UIResponder.keyboardWillShowNotification, object: nil, queue: .main) { [weak self] n in
                guard let self, let sv = self.scroll else { return }
                let jump = self.lastJump; self.lastJump = nil   // used once, whatever happens below
                if !self.keyboardUp { self.settleToken &+= 1; self.replaced = false }   // a new keyboard: a settle still waiting belongs to the one before
                // A will-show while a reading waits for its did-show keeps that reading, unless that reading is past staleAfter:
                // its did-show would refuse it anyway, so this keyboard reads afresh (kosmos#7609 reviews 4 and 5).
                if let k = self.saved, Date().timeIntervalSince(k.at) >= Self.staleAfter {
                    self.saved = nil; self.savedKeyboard = nil; ChatView.trace("keyboard hold: an old reading with no did-show, read again")
                }
                guard self.saved == nil, self.hold, !sv.isTracking, !sv.isDragging, !sv.isDecelerating else { return }
                ChatView.trace("keyboard hold: will-show \(Self.numbers(sv))")
                // The top of what shows, below the top inset (the bar), in window points: the same space as RowTop's .global for
                // a full-screen window (an iPhone). kosmos#7654: since the agreement below, a mismatch here means no hold at all.
                let top = sv.convert(CGPoint(x: 0, y: sv.contentOffset.y + sv.adjustedContentInset.top), to: nil).y
                let bottom = sv.convert(CGPoint(x: 0, y: sv.contentOffset.y + sv.bounds.height - sv.adjustedContentInset.bottom), to: nil).y
                // kosmos#7654: only rows whose reading agrees with where the list is now. A row kept alive off the screen stops being read, so
                // after a fast scroll its old top can sit inside the band: CI held Post 102 for a reader at Post 176, 5000 pt away.
                let rowsNow = self.rows.map { rows in
                    Board.readingsHere(rows.y.mapValues { (top: $0.top, content: $0.content) }, offset: Double(sv.contentOffset.y + sv.adjustedContentInset.top),
                                       bandTop: Double(top), slack: Board.readingSlack)
                } ?? [:]
                let rowsAll = self.rows?.y.count ?? 0
                ChatView.trace("keyboard hold: \(rowsNow.count) of \(rowsAll) rows agree with the list")
                // kosmos#7690: a jump just before will-show is the keyboard's, not the reader's: read the rows where they were before it.
                var back = self.keyboardUp ? 0 : jump.map { Board.jumpBack(from: Double($0.from), to: Double($0.to), now: Double(sv.contentOffset.y), age: Date().timeIntervalSince($0.at), within: Self.jumpWindow, settle: Double(Self.jumpSettle)) } ?? 0
                // kosmos#7645: when the read-back leaves no row to hold, the rows are read where they are now (a held place,
                // rather than none). Most likely what CI's run 41691914906 hit; the trace line below says whether.
                let held = Board.holdRow(rowsNow, back: back, below: Double(top), above: Double(bottom))
                if held.fellBack { ChatView.trace("keyboard hold: a jump of \(Int(back)) left no row to hold, read where they are now") }
                back = held.back
                guard let rows = self.rows, let r = held.row, let reading = rows.y[r.id] else {
                    ChatView.trace("keyboard hold: no row on the screen to hold (jump back \(Int(back)))"); return
                }
                if back != 0 { ChatView.trace("keyboard hold: read before a jump of \(Int(back))") }
                self.saved = (r.id, CGFloat(reading.content), sv.contentOffset.y - CGFloat(back), self.above, sv.bounds.width, Date()); self.keptScreenTop = CGFloat(r.top)
                self.savedKeyboard = n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect
                ChatView.trace("keyboard hold: held row at \(Int(reading.content)) in the content, \(Int(r.top)) on the screen, band \(Int(top)) to \(Int(bottom))")
                ChatView.trace("keyboard hold: chose \(Self.sampleRows(rows, held: r.id))")
            })
            observers.append(nc.addObserver(forName: UIResponder.keyboardDidShowNotification, object: nil, queue: .main) { [weak self] n in
                self?.keyboardUp = true
                guard let self, let kept = self.saved else { return }
                let announced = self.savedKeyboard
                self.saved = nil; self.savedKeyboard = nil
                guard let rows = self.rows else { return }
                // kosmos#7609 review 1: a reading whose will-show announced a keyboard of another width is not used. Width only: the
                // height of one keyboard flips (380 and 608 on Josh's phone, #7817) and must not drop its own hold.
                if let a = announced, let f = n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect, abs(a.width - f.width) > 0.5 {
                    ChatView.trace("keyboard hold: skipped, the keyboard's width changed"); return
                }
                // kosmos#7645: 1.3 s on CI's runner once; kosmos#7609 (main run 41780837713, 11-04): 3.4 s on a busy runner, and the
                // 3 s limit then dropped the whole correction. Kept as a backstop, past the frame check above.
                guard Date().timeIntervalSince(kept.at) < Self.staleAfter else { ChatView.trace("keyboard hold: skipped, stale"); return }
                // 10-30 measured: iOS 26 moves it more than once after did-show, so for a short window every move of the
                // reader's row is put back, as long as nothing else is moving the list.
                self.generation &+= 1
                self.settleToken &+= 1
                let mine = self.generation
                self.guarding = (kept, Date().addingTimeInterval(Self.window))
                // The reader's row no longer drawn (iOS moved it far off): put back once by its last known place in the content (it
                // stops being read when it leaves, so rows above measured again after that are not seen), then the hold ends. The same
                // rule when it leaves while held, below.
                guard let r = rows.y[kept.row] else {
                    // A row with no last reading belongs to readings that were cleared (a fresh chat): nothing of this chat to place.
                    if rows.last[kept.row] != nil { self.replaced = true; if self.placeById(kept, far: false) { return } }
                    // No last reading at all means the readings were cleared (a fresh chat opened): nothing of this chat to put back.
                    ChatView.trace("keyboard hold: the row was not drawn at did-show" + (rows.last[kept.row] == nil ? ", nothing put back" : ", put back by its last reading"))
                    if let c = rows.last[kept.row] { self.putBack(CGFloat(c)) }
                    self.endGuard(); return
                }
                ChatView.trace("keyboard hold: did-show, row at \(Int(r.content)) in the content, \(Int(r.top)) on the screen, \(self.scroll.map { Self.numbers($0) } ?? "no scroll")")
                ChatView.trace("keyboard hold: rows \(Self.sampleRows(rows, held: kept.row))")
                self.putBack(CGFloat(r.content))
                self.watchRow(kept.row, last: kept.content)
                DispatchQueue.main.asyncAfter(deadline: .now() + Self.window + 0.05) { [weak self] in
                    if let self, self.generation == mine {
                        if let sv = self.scroll {
                            ChatView.trace("keyboard hold: window ended \(Self.numbers(sv))")
                            // A move the row's readings never reported would leave it off its place: the record says by how much. Only
                            // while still held: a hold that stood down (a finger, the app's own move) left the place on purpose.
                            if self.guarding != nil, let r = rows.y[kept.row] {
                                let i = sv.adjustedContentInset
                                let place = Board.holdTarget(offset: Double(kept.offset), content: r.content, keptContent: Double(kept.content),
                                                             insetTop: Double(i.top), insetBottom: Double(i.bottom),
                                                             contentHeight: Double(sv.contentSize.height), viewHeight: Double(sv.bounds.height))
                                let moved = sv.contentOffset.y - CGFloat(place)
                                if abs(moved) > 1 { ChatView.trace("keyboard hold: window ended off the row's place by \(Int(moved))") }
                            }
                        }
                        self.endGuard()
                    }
                }
            })
            // A keyboard that hides before it finished showing leaves nothing held.
            observers.append(nc.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { [weak self] _ in
                self?.saved = nil; self?.savedKeyboard = nil; self?.lastJump = nil; self?.endGuard(); self?.settleToken &+= 1; self?.keyboardUp = false; self?.replaced = false
            })
        }
    }
}

// kosmos#7645: where each drawn row of the chat is, kept by RowTop on iOS 26 and later (where KeyboardHold runs): its top on the
// screen (window points, to choose the reader's row) and in the content (ContentSpace), which moves only when rows above it
// are measured again. A class, so a reading redraws nothing. `watch` hands one row's fresh readings to the hold, and says
// when that row stops being drawn (nil). Assumed, not measured: no reading arrives after a row's onDisappear; a stray one
// would at worst offer a row outside what shows, which Board.readerRow never picks.
struct RowReading: Equatable {
    let top: Double, content: Double
    let end: Double   // its bottom in the content, for a capture (#7420: did a rebuild come back?)
    // Not in the comparison: a row growing at its bottom must not wake the keyboard hold, which watches these. So end is as of the row's last move.
    static func == (a: RowReading, b: RowReading) -> Bool { a.top == b.top && a.content == b.content }
}
final class RowTops {
    var y: [String: RowReading] = [:]
    var last: [String: Double] = [:]   // each row's last place in the content, kept after it stops being drawn (one per row
                                       // drawn in this chat; a fresh chat clears it)
    var height: [String: Double] = [:]   // kosmos#7420: each row's height as last recorded (RowTop), kept as `last` is, for a capture
    var watch: (id: String, seen: (RowReading?) -> Void)?
    #if DEBUG
    var isChat = false   // kosmos#7420: set by ChatView, so the Debug height lines and walk skip a room's list
    var walkTaken = false   // kosmos#7420: the chat took the walk's start (on screen, its anchor let go)
    #endif
    func set(_ id: String, _ r: RowReading?) {
        if KeyboardHold.Probe.off { return }   // the hold is off (below iOS 26, or the Debug control): nothing reads these
        y[id] = r
        if let r { last[id] = r.content }
        if let w = watch, w.id == id { w.seen(r) }
    }
    // Its own record: set's reading leaves out a change at a row's bottom (RowReading's ==), so a newest row growing in place never reaches set.
    func setHeight(_ id: String, _ h: Double) {
        if KeyboardHold.Probe.off { return }
        height[id] = h
    }
    func tops() -> [String: Double] { y.mapValues(\.top) }
    func reset() { y = [:]; last = [:]; height = [:]; watch = nil }   // a fresh chat, or a rebuilt list
}

struct ContentSpace: ViewModifier {
    static let name = "kosmosChatContent"
    @ViewBuilder func body(content: Content) -> some View {
        if #available(iOS 26.0, *) { content.coordinateSpace(.named(Self.name)) } else { content }
    }
}

struct RowTop: ViewModifier {
    let id: String
    let rows: RowTops
    @ViewBuilder func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.onGeometryChange(for: RowReading.self) {
                RowReading(top: Double($0.frame(in: .global).minY), content: Double($0.frame(in: .named(ContentSpace.name)).minY), end: Double($0.frame(in: .named(ContentSpace.name)).maxY))
            } action: { rows.set(id, $0) }
                .onGeometryChange(for: Double.self) { Double($0.size.height) } action: { rows.setHeight(id, $0) }
                .onDisappear { rows.set(id, nil) }
        } else { content }
    }
}

// kosmos#7265: rows as scroll targets, and the list anchored on one message id (iOS 17+, ChatView.idAnchor).
struct PositionTargets: ViewModifier {
    let on: Bool
    @ViewBuilder func body(content: Content) -> some View {
        if #available(iOS 17.0, *), on { content.scrollTargetLayout() } else { content }
    }
}

// kosmos#7420: the chat's scroll view, for the empty-list diagnostic: its place against the content (Board.scrollPlace),
// and putting an offset outside the content back at its end.
final class ScrollBox {
    weak var view: UIScrollView?
    weak var endPull: EndPullDriver?   // kosmos#8072: follows the list's scroll view, which a rebuild replaces
    // UIKit's own reading, on every iOS.
    var underFinger: Bool { guard let sv = view else { return false }; return sv.isTracking || sv.isDragging || sv.isDecelerating }
    func reading() -> (line: String, place: String, end: Double)? {
        guard let sv = view else { return nil }
        let i = sv.adjustedContentInset
        let p = Board.scrollPlace(offset: Double(sv.contentOffset.y), content: Double(sv.contentSize.height),
                                  view: Double(sv.bounds.height), insetTop: Double(i.top), insetBottom: Double(i.bottom))
        func n(_ x: CGFloat) -> Int { x.isFinite ? Int(x) : -1 }   // no trap on NaN or infinity in the report about a broken scroll
        return ("scroll y \(n(sv.contentOffset.y)), content \(n(sv.contentSize.height)), view \(n(sv.bounds.height)), insets \(n(i.top))/\(n(i.bottom)): \(p.place)",
                p.place, p.end)
    }
    // kosmos#7420: the stretch of the content between the bars, in the same terms as a row's place in the content.
    func showing() -> (top: Double, bottom: Double)? {
        guard let sv = view else { return nil }
        let i = sv.adjustedContentInset
        return (Double(sv.contentOffset.y + i.top), Double(sv.contentOffset.y + sv.bounds.height - i.bottom))
    }
}

// kosmos#7420 (Josh 10-28, builds 13 to 15): every row of the chat moved left by its 16 pt side margin, the agent's
// bubbles against the screen's edge, and back on a later layout. The chat had been scrolled sideways: the list scrolls only
// up and down, but the scroll view underneath it keeps whatever offset it is given (the hold on the newest message is
// centred across as well, anchor .bottom). Which layout gave it one was never caught (a row made wider than the screen in
// the simulator did not), so the lock does not depend on the cause: it watches the scroll view the chat sits in and puts
// any sideways offset back to its rest, writing it in the diagnostic's record. KOSMOS_SAMPLE_SIDEWAYS=<seconds> (Debug) gives it
// one, as the phone did; KOSMOS_SAMPLE_NOLOCK=1 is the control.
struct SideScrollLock: UIViewRepresentable {
    let off: Bool
    var box: ScrollBox? = nil   // kosmos#7420: told which scroll view it found
    // kosmos#7575: told of each new shift, and of a shift growing past its largest so far (the offset, whether the person
    // was scrolling, whether it is a new shift), for the chat's report.
    var onShift: ((CGFloat, Bool, Bool) -> Void)? = nil
    func makeUIView(context: Context) -> Probe { let p = Probe(off: off); p.onShift = onShift; p.box = box; return p }
    func updateUIView(_ view: Probe, context: Context) { view.onShift = onShift; view.box = box }

    final class Probe: UIView {
        let off: Bool
        var onShift: ((CGFloat, Bool, Bool) -> Void)?
        var box: ScrollBox?
        private weak var found: UIScrollView?   // kosmos#7420: the scroll view this probe gave the box
        private var peak: CGFloat = 0   // kosmos#7575 review 1: this shift's largest offset so far
        private var resumed = false     // kosmos#7575 review 2: the first reading after moving window
        private var wasShifted = false  // review 3: a shift was in place when it left its window
        // Review 5: tried again every 0.35 s while the list is dragged or flinging, so a fling that ends with no further
        // offset change still gets it back.
        private func putBack(_ sv: UIScrollView) {
            let mine = generation
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self, weak sv] in
                guard let self, self.generation == mine else { return }
                guard let sv, self.window != nil else { self.fixing = false; return }
                if sv.isDragging || sv.isDecelerating { self.putBack(sv); return }
                self.fixing = false
                let rest = -sv.adjustedContentInset.left
                if abs(sv.contentOffset.x - rest) > 0.5 { sv.contentOffset.x = rest }
            }
        }
        private var watch: NSKeyValueObservation?
        private var shifted = false
        private var shifts = 0          // review 4: shifts so far; recorded at the 1st, 2nd, 4th, 8th..., so a cause that
                                        // comes back every frame cannot fill the record (kept across windows on purpose)
        private var fixing = false
        private var writing = false     // kosmos#7420 review 1: inside our own immediate write (below), never a second one
        private var quick = 0           // kosmos#7420 review 2: immediate writes in a 0.35 s window from its first; past 4, the delayed put-back
        private var generation = 0      // review 6: a retry from before the probe moved window ends itself
        #if DEBUG
        static var sampleShifted = false   // KOSMOS_SAMPLE_SIDEWAYS gives one shift, not one per window
        #endif
        init(off: Bool) { self.off = off; super.init(frame: .zero); isUserInteractionEnabled = false; isHidden = true }
        required init?(coder: NSCoder) { nil }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window == nil, let mine = found, box?.view === mine { box?.view = nil; box?.endPull?.detach() }   // kosmos#7420: never a stale scroll view
            if window == nil { wasShifted = shifted }   // kosmos#7575 review 3: remembered across the move
            watch = nil; shifted = false; fixing = false; quick = 0; generation &+= 1
            guard window != nil else { return }
            resumed = true
            var up = superview
            while let v = up, !(v is UIScrollView) { up = v.superview }
            guard let scroll = up as? UIScrollView else { ChatView.trace("side lock: no scroll view"); return }
            box?.view = scroll; found = scroll
            box?.endPull?.attach(to: scroll)
            #if DEBUG
            if let at = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SIDEWAYS"].flatMap(Double.init), !Self.sampleShifted {
                Self.sampleShifted = true
                DispatchQueue.main.asyncAfter(deadline: .now() + at) { [weak scroll] in
                    if let scroll { scroll.contentOffset.x = -scroll.adjustedContentInset.left + 16 }
                }
            }
            #endif
            let off = self.off
            // Review 1: at rest the offset is minus the left inset (0 in portrait; landscape can give an inset), so that is
            // where it goes back to, and a difference from it is what is recorded.
            // Review 4: put back 0.35 s after a shift and only while nobody is dragging or flinging, so a scroll in progress
            // (the person's, or the hold on the newest message) finishes first; still shifted after that, it goes back.
            // kosmos#7420 10-29: under the id anchor that wait is now only for the person's drag or fling; with neither
            // (the hold on the newest message included, which is not animated there), it goes back at once (below).
            watch = scroll.observe(\.contentOffset, options: [.initial, .new]) { [weak self] sv, _ in
                guard let self else { return }
                let x = sv.contentOffset.x + sv.adjustedContentInset.left
                let resumed = self.resumed; self.resumed = false
                // kosmos#7575: the decision is Board.sideShiftStep (tested in LogicTests): new, grown, or the same shift
                // still in place after the info page (review 2 and 3).
                let step = Board.sideShiftStep(x: Double(x), shifted: self.shifted, wasShifted: self.wasShifted,
                                               resumed: resumed, peak: Double(self.peak))
                if resumed { self.wasShifted = false }
                let was = self.shifted
                self.shifted = step.shifted; self.peak = CGFloat(step.peak)
                guard step.shifted else { return }
                if step.event == .grew { self.onShift?(x, sv.isDragging || sv.isDecelerating, false) }
                if !was, step.event == .new {
                    self.shifts += 1
                    self.onShift?(x, sv.isDragging || sv.isDecelerating, true)
                    if self.shifts & (self.shifts - 1) == 0 {
                        ChatView.trace("side offset \(Int(x.rounded()))" + (off ? " (left)" : ", put back") + ", shift \(self.shifts)")
                    }
                }
                guard !off else { return }
                // kosmos#7420 (Josh 10-29 11:40, build 16 or 17: "jumping back and forth horizontal ... every few seconds and
                // sometime multiple times a second"): put back 0.35 s later, a cause that keeps shifting the chat was drawn
                // shifted, then back, then shifted again. With nobody scrolling it goes back now, inside this same change, so
                // a shift made by the frame's last layout is not drawn. Only under the id anchor (iOS 17+), where the move to the newest message is not
                // animated: on iOS 16 that move is often animated, and writing the offset under it could stop it partway.
                // Known and accepted: an animated scroll the app starts (a status-bar tap to the top) is neither a drag nor
                // a fling, so a shift landing during one is written at once too, which may end that scroll early.
                // Review 1: one write at a time. If the write does not land at rest (something answers it with another
                // shift inside the same change), the nested call does not write again: it falls to the delayed put-back.
                // Review 2: at most 4 immediate writes per 0.35 s window (8 across a window edge). A cause that shifts it again on every layout would
                // otherwise trade writes with it each pass; past the cap it gets the delayed put-back, the old behaviour.
                if ChatView.idAnchor, !sv.isDragging, !sv.isDecelerating, !self.writing, self.quick < 4 {
                    if self.quick == 0 {
                        let mine = self.generation
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
                            if let self, self.generation == mine { self.quick = 0 }
                        }
                    }
                    self.quick += 1
                    self.writing = true
                    defer { self.writing = false }
                    sv.contentOffset = CGPoint(x: -sv.adjustedContentInset.left, y: sv.contentOffset.y)
                    return
                }
                guard !self.fixing else { return }
                self.fixing = true
                self.putBack(sv)
            }
        }
    }
}

struct PositionById: ViewModifier {
    let on: Bool
    @Binding var id: String?
    @ViewBuilder func body(content: Content) -> some View {
        if #available(iOS 17.0, *), on { content.scrollPosition(id: $id, anchor: .bottom) } else { content }
    }
}


// kosmos#11129: the board's .msg-flash on a chat message the pinned strip went to: RoomBubble's reply-jump ring (a 2 pt
// gold ring 4 pt out), fading in and out. The ring exists only while it is on, so a bubble the strip did not go to
// draws nothing beyond its own edge.
struct FlashRing: View {
    let on: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        ZStack {
            if on {
                RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(RoomBubble.flashGold, lineWidth: 2).padding(-4)
                    .transition(.opacity)
            }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.3), value: on)
        .allowsHitTesting(false).accessibilityHidden(true)
    }
}
