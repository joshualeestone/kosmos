import StoreKit
import SwiftUI
import UIKit

// kosmos#6838 slice 1: the native Agents tab, built to Mona Lisa's slice 1 spec (#6838, 21 Oct): one inset list of
// agents with picture, status dot, name, role and the board's own status word, the board's light and dark colours,
// rows that hold still during live updates, and the states for reaching, no agents and not updating. Tapping an
// agent opens its chat natively (ChatView, kosmos#7008).
struct AgentsView: View {
    @ObservedObject var client: BoardClient
    // kosmos#7222: notification permission is asked here, over a connected Mac's agents, not at launch.
    @ObservedObject var push: PushNotificationManager
    // kosmos#7418: the chat a tapped notification asked for (ContentView.openAgentChat); opened, then cleared.
    @Binding var agentRequest: PushBridge.AgentTarget?
    let openChat: (URL) -> Void
    let openBoard: () -> Void
    /* kosmos#8783 (Mona Lisa, 11-19): the empty state's one button. A person not yet set up meets the board's first-run
       setup. kosmos#8954: one whose connected computer already has an AI account gets the native New Agent, as + gives
       (ContentView.makeFirstAgent decides). */
    var createOnBoard: () -> Void = {}
    var creatingFirst = false   // kosmos#8954 review 1: the button is reading the computer, so it says so and takes no second tap
    /* kosmos#8954 (with Mona Lisa's #8957): whether "Make an agent" would open the native New Agent, from the same rule the
       tap uses, read when the empty state appears; nil until known. A note that says the tap opens the board shows only
       when this is false (review 3: never while it is nil, which is "still reading"). */
    var firstAgentGoesNative: Bool? = nil
    var checkFirstAgent: () -> Void = {}
    // kosmos#7266: the + at the top right, the board's own new-agent form (ContentView.openCreate).
    var create: () -> Void = {}
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.scenePhase) private var scenePhase
    @TwoPanes private var twoPanes
    @State private var tabStrip = false   // kosmos#11677: the tabs stand in the strip beside this page (KosmosBarHeading)
    @State private var visible = false
    @Environment(\.requestReview) private var requestReview   // kosmos#10691: Apple's own rating sheet
    #if DEBUG
    @State private var reviewAsked = false
    #endif
    @State private var wasBackground = false
    // The agent whose chat is open (kosmos#7008), as it was tapped (the chat follows the list for its status).
    @State private var openAgent: Board.Agent?
    /// kosmos#8055: why a chat closed without the person pressing back, shown once on the list until dismissed.
    @State private var closedNote: String?
    /// A Debug sample run only: the sample close below was reported, so a test can tell "no note" from "nothing happened".
    @State private var sampleClosedFired = false
    // kosmos#9833, a Debug build only: KOSMOS_SAMPLE_CLOSED_NOTE=1 reports one closed chat as the tab first appears, through
    // noteClosed itself (review 3: the real path, so its switch guard is what the UI test exercises). Once per launch.
    #if DEBUG
    private static var sampleClosedDone = false
    #endif
    /// kosmos#8055: this tab's own id, so a close while away it already said is not said again by it, but is by a new tab.
    @State private var tabID = UUID()
    /// kosmos#8055: the chat a launch reopened, and the computer it was reopened on, until the first completed list read.
    @State private var reopenedSession: String?
    @State private var reopenedHost: String?
    #if DEBUG
    private static var sampleOpened = false
    #endif

    @AppStorage(Board.showDiagnosticsKey) private var showDiagnostics = Board.showDiagnosticsDefault   // kosmos#9833: the closed-chat note shows only while on
    // kosmos#7343: the order the list is in, kept on this phone: as the computer orders them (who needs you first), or by
    // name.
    @AppStorage(Board.agentSortKey) private var agentSort = Board.agentSortDefault.rawValue
    // kosmos#7421: By project's key, each agent's first project name, read when that order is chosen or the list shows.
    @State private var projectNames: [String: String] = [:]
    private var sortChoice: Board.AgentSort { Board.agentSort(saved: agentSort) }
    #if DEBUG
    static func pressSortControl() {
        // A SwiftUI toolbar Menu is not a UIControl that carries its spoken label, so look three ways, and write what
        // was found to tmp/sortmenu.txt in the app's container (the first run found nothing and said nothing).
        var notes: [String] = []
        func label(_ o: NSObject) -> String { o.accessibilityLabel ?? "" }
        func findElement(_ o: NSObject, depth: Int) -> NSObject? {
            if depth > 40 { return nil }
            if label(o).hasPrefix("Sort:") { return o }
            if let v = o as? UIView {
                for sv in v.subviews { if let f = findElement(sv, depth: depth + 1) { return f } }
            }
            for e in (o.accessibilityElements ?? []) { if let n = e as? NSObject, let f = findElement(n, depth: depth + 1) { return f } }
            return nil
        }
        // Run 2 pressed the first menu in the bar (the computer switcher, on the left); run 3 found no menu listing the
        // orders (SwiftUI fills it only when it opens). The sort menu is the bar's rightmost menu, beside +.
        func menuButtons(_ v: UIView) -> [UIButton] {
            ((v as? UIButton).flatMap { $0.menu != nil ? [$0] : nil } ?? []) + v.subviews.flatMap(menuButtons)
        }
        func findMenuButton(_ v: UIView) -> UIButton? {
            menuButtons(v).filter { $0.window != nil }.max { $0.convert($0.bounds, to: nil).midX < $1.convert($1.bounds, to: nil).midX }
        }
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        if let found = windows.lazy.compactMap({ findElement($0, depth: 0) }).first {
            notes.append("element \(type(of: found)) label=\(label(found))")
            if let c = found as? UIControl, #available(iOS 17.4, *) { c.performPrimaryAction(); notes.append("performPrimaryAction") }
            else { notes.append("accessibilityActivate=\(found.accessibilityActivate())") }
        } else if let b = windows.lazy.compactMap({ findMenuButton($0) }).first {
            notes.append("menu button \(type(of: b))")
            if #available(iOS 17.4, *) { b.performPrimaryAction(); notes.append("performPrimaryAction") }
            else { notes.append("not pressed: performPrimaryAction needs iOS 17.4") }
        } else {
            notes.append("nothing found")
        }
        try? notes.joined(separator: "\n").write(to: FileManager.default.temporaryDirectory.appendingPathComponent("sortmenu.txt"), atomically: true, encoding: .utf8)
    }
    #endif
    private var agentSortMenu: some View {
        Menu {
            Picker("Sort agents", selection: Binding(get: { sortChoice.rawValue }, set: { agentSort = $0 })) {
                ForEach(Board.AgentSort.allCases, id: \.rawValue) { s in Text(Board.agentSortLabel(s)).tag(s.rawValue) }
            }
        } label: { SortButtonLabel(pressed: sortChoice != Board.agentSortDefault).kosmosBarTarget() }
        .accessibilityLabel(Board.sortButtonLabel(Board.agentSortLabel(sortChoice)))
        .accessibilityAddTraits(sortChoice != Board.agentSortDefault ? .isSelected : [])
    }

    // The list, with its bar. ListAndOpen (kosmos#9002) shows the open chat over it or beside it.
    private var listPage: some View {
        content
            // kosmos#9002: on the Duo unfolded and sideways, one report of where the list's pane and rows sit (LayoutProbe).
            .background(LayoutProbe(client: client))
            // Train 1 review 3: a refusal that ran out of tries closes the chat HERE, in code, with its own line. The page
            // under it is released too, but that swap alone does not reliably pop the chat, and a close inferred later from
            // the phase could be the person's own. One column only: in two panes the chat stays beside the connection screen.
            .onChange(of: client.releasesHeldPage) { released in
                guard released, !twoPanes, let a = openAgent else { return }
                NSLog("[Chat] the open chat is closed: a refusal ran out of tries")
                noteClosed(a.name, .gaveUp(tries: client.heldRefusalTries))
                openAgent = nil
            }
            .safeAreaInset(edge: .bottom) { if let closedNote { closedLine(closedNote) } }
            // kosmos#9833 review 7: a note is kept in ONE place, noteClosed, which keeps none while the switch is off; here it
            // is only cleared. Turned off while a note shows (not reachable in today's tab layout, where leaving this tab clears the note; a
            // defence for a second window or a later layout): the note goes.
            .onChange(of: showDiagnostics) { if !$0 { closedNote = nil } }
            .overlay(alignment: .topLeading) {
                if sampleClosedFired {   // set by the Debug sample hook only
                    Color.clear.frame(width: 1, height: 1).accessibilityElement().accessibilityLabel("sample close")
                        .accessibilityIdentifier("sample-closed-fired")
                }
            }
            .navigationTitle("Agents")
            // kosmos#7343 (Josh 10-27, Mona Lisa's design): one bar on Agents, Projects and Tasks, no big title (the
            // tab bar names the screen): the Kosmos mark, the computer switcher, then order and + in one capsule.
            .navigationBarTitleDisplayMode(.inline)
            .kosmosSolidTopBar()   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar
            .toolbar {
                KosmosBarLeading(switcher: MacSwitcher(client: client))
                KosmosBarHeading(title: "Agents", inStrip: tabStrip) {
                    agentSortMenu
                    Button(action: create) { Image(systemName: "plus").font(.body.weight(.semibold)).kosmosBarTarget() }
                        .accessibilityLabel("Add agent")
                }
            }
            .readsTabStrip($tabStrip)
            .background(Palette.ground.ignoresSafeArea())
    }

    @ViewBuilder private var openChatPage: some View {
        if let agent = openAgent {
            ChatView(client: client, agent: agent, openOnBoard: {
                if let url = client.chatURL(for: agent) { openChat(url) }
            })
            // kosmos#7418 review 1: a notification for another agent while a chat is open starts that
            // agent's chat afresh (draft kept, reading loop ended), never the old one under a new name.
            .id(agent.session)
        }
    }

    var body: some View {
        // The link sits on the page, not on a row, so a row that stops being drawn does not close the chat. The page's
        // content being swapped (the connection screen for the list) closes it too, so shownList keeps the list while a
        // chat is open, in every state in one column (kosmos#8055, Board.keepsPageUnderOpen).
        ListAndOpen(isOpen: Binding(get: { openAgent != nil }, set: { if !$0 { linkClosed(); openAgent = nil } }),
                    nothingOpen: "Choose an agent") { listPage } open: { openChatPage }
        // kosmos#8055 (Angel's read, 12-04): notes when a touch begins on this window, for the line a close writes. The app's
        // window recognizer (PresenceProbe, kosmos#7074), which fails at once and takes nothing; it also notes a hardware key
        // press that reaches the window. Train 1 review 4: here, around the list AND the open chat, not on the list page,
        // which leaves the window while a chat is pushed over it (the watcher would come off just when it is needed).
        .background(PresenceProbe(onInput: { ChatTouch.last = Date() }, onWatching: { ChatTouch.watching = $0 }))
        // Signed out, another account or another Mac: the open chat was the previous one's, so it closes.
        .onChange(of: client.chatEpoch) { _ in
            // After an account change forget() has blanked the kept name: the line then names no agent (another account's).
            if let a = openAgent { noteClosed(client.chatOpen?.name.isEmpty == true ? "" : a.name, .forgotten(why: client.chatsForgottenWhy, byPerson: client.chatsForgottenByPerson)) }
            openAgent = nil
        }
        // kosmos#8055: the client keeps which chat is open, so a new Agents tab that lost it can say so; this phone's
        // defaults keep it too, so a launch after iOS ended the app may reopen it (a relaunch shows no line). A chat
        // opening clears an older line.
        // Assumed, not guaranteed by SwiftUI: openAgent's change is seen after the chatEpoch handler that cleared it, so the
        // epoch kept is the one the chat opened under. A close while away keeps the record for the next appear.
        .onChange(of: openAgent?.session) { _ in
            if let a = openAgent {
                client.chatOpen = (session: a.session, name: a.name, epoch: client.chatEpoch); client.chatClosedAway = false; client.chatClosedAwaySaidBy = nil
                UserDefaults.standard.set(a.name, forKey: Board.openChatKey); closedNote = nil
                // kosmos#8055: kept for a cold start, with the computer it is on, so a launch after iOS ended the app reopens it.
                // A chat that continues the kept one (a reopen) keeps its first time, so the window does not restart.
                let host = client.macURL?.host ?? "", owner = client.keptChatOwner ?? ""
                let openedAt = Board.keptOpenedAt(UserDefaults.standard.string(forKey: Board.openChatKeptKey), session: a.session, host: host, owner: owner) ?? Date()
                if a.session != reopenedSession { reopenedSession = nil; reopenedHost = nil }
                if let kept = Board.keptChat(host: host, session: a.session, name: a.name, at: openedAt, owner: owner) {
                    UserDefaults.standard.set(kept, forKey: Board.openChatKeptKey)
                } else { UserDefaults.standard.removeObject(forKey: Board.openChatKeptKey) }
            } else if !client.chatClosedAway {
                reopenedSession = nil; reopenedHost = nil
                client.chatOpen = nil
                UserDefaults.standard.removeObject(forKey: Board.openChatKey)
                UserDefaults.standard.removeObject(forKey: Board.openChatKeptKey)
            }
        }
        .onChange(of: agentRequest) { _ in openRequested() }
        // kosmos#8055 review 1: a chat reopened on a launch whose agent the first list read does not have (removed while
        // away) closes, back to the list, with a diagnostic note saying which check closed it.
        .onChange(of: client.fresh) { _ in checkReopened() }
        .onChange(of: client.agents.map(\.session)) { _ in checkReopened() }
        // kosmos#7421: the chosen order goes to the list at once, and on each visit; By project first reads each agent's
        // projects (again after a computer or account change, whose names were the other one's).
        .task(id: SortRead(sort: sortChoice, epoch: client.chatEpoch)) {
            let epoch = client.chatEpoch
            if sortChoice != .project { projectNames = [:] } else { await readProjectNames() }
            // Review 2: a task replaced meanwhile (another order picked, another computer) hands nothing over.
            guard !Task.isCancelled, epoch == client.chatEpoch else { return }
            client.setAgentSort(sortChoice, projects: projectNames)
        }
        .onAppear {
            visible = true
            client.show(BoardClient.agentsViewer)   // kosmos#7030: Today reads the same list
            openRequested()   // kosmos#7418: a tap on a cold launch, or while another tab showed
            // kosmos#8055: after a notification's chat has opened (so a cold launch from one whose request is already here
            // shows no line), a chat this tab lost while gone is said, and one kept from before the app started again reopens.
            // On the next turn of the run loop, so a notification's chat that arrives just after a cold launch has opened
            // first; skipped while one is still on its way.
            DispatchQueue.main.async { findClosedChat() }
            // kosmos#7222: a change made in iOS Settings is seen here, and a yes given there registers (review 1).
            push.refreshPermission(registerIfAllowed: true)
            #if DEBUG
            // kosmos#9833: KOSMOS_SAMPLE_CLOSED_NOTE=1 reports one closed chat through noteClosed, once a launch; "each"
            // reports one every time the tab appears (the test that turns the switch on in Settings and comes back). Half
            // a second in and only while the tab is still showing (review 4: a tab that appears and leaves during launch
            // would clear the note for good). 1 s after a return is under Board.chatClosedSoonAfterReturn, so a note is made.
            let sampleClose = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_CLOSED_NOTE"]
            if sampleClose == "each" || (sampleClose == "1" && !Self.sampleClosedDone) {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                    guard visible, sampleClose == "each" || !Self.sampleClosedDone else { return }
                    Self.sampleClosedDone = true
                    noteClosed("Cleo", .popped(secondsSinceReturn: 1))
                    sampleClosedFired = true
                }
            }
            // The sample chat's screenshots (a Debug build only): KOSMOS_SAMPLE_OPEN=<agent> opens that chat, once a launch.
            if !Self.sampleOpened, let open = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_OPEN"], !open.isEmpty {
                Self.sampleOpened = true
                openAgent = Board.Agent(session: open, name: open.prefix(1).uppercased() + open.dropFirst(), role: nil, state: "idle", task: nil, needsYou: false)
            }
            // KOSMOS_SAMPLE_SORTMENU=1 (Mona Lisa's #7421 shot): the sort menu opens by itself, since a simulator run
            // cannot tap. It presses the bar's rightmost menu button (the sort button), on iOS 17.4 or later.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SORTMENU"] == "1" {
                DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { Self.pressSortControl() }
            }
            #endif
        }
        .onDisappear { visible = false; wasBackground = false; client.hide(BoardClient.agentsViewer); closedNote = nil; sampleClosedFired = false }   // kosmos#8055: the line goes once the person has left the list
        // kosmos#8055 (Josh 11-17 12:52: the screen closed a chat 2 s after the app came back): the list giving way to the
        // connection screen, and coming back.
        // In the device log only: with a chat open in one column the swap no longer happens in any state, so it is not named
        // as a chat's cause.
        .onChange(of: shownList == nil) { gone in
            let why = client.phase.word + ", " + String(client.agents.count) + " agents"
            let chat = openAgent == nil ? "no chat open" : "a chat open"
            NSLog("[Chat] %@", gone ? "the list gave way to the connection screen (" + why + ", " + chat + ")" : "the list is shown (" + why + ", " + chat + ")")
        }
        #if DEBUG
        // kosmos#9856: the same answer as a mark a UI test can read (the page under a pushed chat is not in its tree).
        .onChange(of: [openAgent != nil, shownList != nil]) { now in client.samplePage(open: now[0], list: now[1]) }
        .onAppear { client.samplePage(open: openAgent != nil, list: shownList != nil) }
        #endif
        // kosmos#10691: the App Store rating ask waits for this list, calm (ReviewAsk.swift). A list marked not updating is
        // not an error (ContentView watches the board's failures): every return marks it so until the next read.
        .onChange(of: reviewCalm) { calm in ReviewAsker.shared.listCalm(calm, ask: askForReview) }
        .onAppear { ReviewAsker.shared.listCalm(reviewCalm, ask: askForReview) }
        .onDisappear { ReviewAsker.shared.listCalm(false, ask: nil) }   // onChange may not run for a view going away
        #if DEBUG
        // kosmos#10691: a mark a UI test can read once the ask was made (Apple's sheet is not in the app's tree).
        .overlay(alignment: .bottomTrailing) {
            if reviewAsked {
                Color.clear.frame(width: 1, height: 1).accessibilityElement().accessibilityLabel("review asked")
                    .accessibilityIdentifier("sample-review-asked").allowsHitTesting(false)
            }
        }
        #endif
        // No polling in the background: stop when the app leaves the screen, resume when it comes back.
        .onChange(of: scenePhase) { phase in
            guard visible else { return }
            // Only a return from the background restarts it, not a passing Face ID prompt or Control Center.
            if phase == .background { wasBackground = true; client.stop() }
            else if phase == .active && wasBackground {
                wasBackground = false; client.start(); push.refreshPermission(registerIfAllowed: true)
                #if DEBUG
                // kosmos#8055 (Angel's read, 12-04), KOSMOS_SAMPLE_SCREENCLOSE=1: one second after a return, what the link's own
                // setter does when the screen closes the chat (linkClosed, then closed), so a UI test can read the line a close
                // with no touch writes. A Debug sample run only.
                if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SCREENCLOSE"] == "1", openAgent != nil {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if openAgent != nil { linkClosed(); openAgent = nil } }
                }
                #endif
            }
        }
    }

    // kosmos#8055 review 2: once a list read this run has come in (client.fresh), a reopened chat closes (with a diagnostic note), back to
    // the list, when that list is another computer's or lacks its agent (removed while away, an empty list included).
    private func checkReopened() {
        guard let s = reopenedSession,
              let stays = Board.reopenedChatStays(session: s, keptHost: reopenedHost, hostNow: client.macURL?.host, listRead: client.fresh,
                                                  sessions: client.agents.map(\.session)) else { return }
        let reopenedHostWas = reopenedHost
        reopenedSession = nil; reopenedHost = nil
        guard !stays, openAgent?.session == s else { return }
        let gone = Board.reopenedGoneWhy(keptHost: reopenedHostWas, hostNow: client.macURL?.host, session: s,
                                         sessions: client.agents.map(\.session))
        NSLog("[Chat] a reopened chat closed: %@", gone)
        noteClosed(openAgent?.name ?? "", .reopenGone(why: gone))
        // The record goes here, not only in the open chat's change handler, which a same-turn open and close may skip.
        UserDefaults.standard.removeObject(forKey: Board.openChatKey)
        UserDefaults.standard.removeObject(forKey: Board.openChatKeptKey)
        openAgent = nil
    }

    // kosmos#8055: what the Agents tab finds when it appears with no chat open (see Board.chatFoundClosed).
    private func findClosedChat() {
        // kosmos#8055: on this client's first look (a launch, or a new scene), a chat kept from before the app started again
        // is reopened, or not, by Board.launchChat; the device log says which.
        let firstLook = !client.launchReopenLooked
        client.launchReopenLooked = true
        let launch = Board.launchChat(firstLook: firstLook, startsOnAgents: !AppTabs.todayTab, chatOpen: openAgent != nil || client.chatOpen != nil,
                                      chatOnItsWay: agentRequest != nil || push.agentToOpen != nil,
                                      kept: UserDefaults.standard.string(forKey: Board.openChatKeptKey),
                                      keptName: UserDefaults.standard.string(forKey: Board.openChatKey),
                                      hostNow: client.macURL?.host, ownerNow: client.keptChatOwner, now: Date())
        if let line = launch.log { NSLog("[Chat] %@", line) }
        if launch.action == .dropKept { UserDefaults.standard.removeObject(forKey: Board.openChatKeptKey) }
        guard openAgent == nil, agentRequest == nil, push.agentToOpen == nil else { return }
        // kosmos#8055 (Josh 11-07): a launch after iOS ended the app, with a chat open on this same computer and account,
        // reopens it rather than saying it closed.
        if case .reopen(let session, let name) = launch.action {
            UserDefaults.standard.removeObject(forKey: Board.openChatKey)
            reopenedSession = session; reopenedHost = client.macURL?.host
            openAgent = client.agents.first(where: { $0.session == session })
                ?? Board.Agent(session: session, name: name, role: nil, state: "idle", task: nil, needsYou: false)
            checkReopened()   // a list already read this run decides now
            return
        }
        // A close while away this tab already said is not said twice; a new tab (the old one torn down) says it.
        if client.chatClosedAwaySaidBy != tabID {
            let was = client.chatOpen.map { (name: $0.name, epoch: $0.epoch) }
            if let found = Board.chatFoundClosed(was: was, epochNow: client.chatEpoch, forgottenWhy: client.chatsForgottenWhy,
                                                 forgottenByPerson: client.chatsForgottenByPerson, closedAway: client.chatClosedAway,
                                                 keptName: UserDefaults.standard.string(forKey: Board.openChatKey)) {
                noteClosed(found.name, found.close, noticedLater: true)
            }
        }
        client.chatOpen = nil; client.chatClosedAway = false; client.chatClosedAwaySaidBy = nil
        UserDefaults.standard.removeObject(forKey: Board.openChatKey)
        UserDefaults.standard.removeObject(forKey: Board.openChatKeptKey)
    }

    // kosmos#8055: the link closed the chat, by a press on back or by the screen itself, told apart by how soon after the
    // app came back it happened (the system back button cannot be seen). The close always goes through; this only records.
    private func linkClosed() {
        guard let a = openAgent else { return }   // cleared in code first (the chats forgotten): that path has its own line
        // Read from UIKit at the moment of the close: SwiftUI's scenePhase in this closure can be the last body's.
        if UIApplication.shared.applicationState != .active {
            // Not in front (the lock, or the screen tearing the tab down around a return): not the person's. The open chat
            // stays recorded, so a tab drawn again can still say what happened.
            NSLog("[Chat] the open chat's link closed while the app was not in front")
            client.chatClosedAway = true
            client.chatClosedAwaySaidBy = tabID
            noteClosed(a.name, .poppedAway)
            return
        }
        let sinceReturn = client.cameBackAt.map { Date().timeIntervalSince($0) }
        #if DEBUG
        // KOSMOS_SAMPLE_CLOSE_SOON=1 (ChatCloseSeenUITests): a close after a return counts as soon after it however long a
        // loaded simulator took to get there, so the test reads the touch words and not a race with the 3 s window.
        let seconds = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_CLOSE_SOON"] == "1" ? sinceReturn.map { min($0, 2) } : sinceReturn
        #else
        let seconds = sinceReturn
        #endif
        // Every link close goes to the device log with its timing, line or not, so the log can rule the screen in or out.
        NSLog("[Chat] the open chat's link closed, %@", seconds.map { String(format: "%.1f s after the app came back", $0) } ?? "with no return seen since the app last left")
        // kosmos#8055 (Angel's read, 12-04): a press on back or the edge swipe always touches the screen, and the screen's own
        // close does not, so the line says which it saw.
        let touch = ChatTouch.last.map { Date().timeIntervalSince($0) }
        NSLog("[Chat] at the close: last touch %@", touch.map { String(format: "%.1f s before", $0) } ?? "none this run")
        let assistive = UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
        noteClosed(a.name, .popped(secondsSinceReturn: seconds), seen: Board.chatClosedSeen(touchSecondsBefore: touch, watching: ChatTouch.watching, assistive: assistive))
    }

    // kosmos#8055: shows the line, and logs the cause to the device log too, so it survives a dismissed line.
    private func noteClosed(_ name: String, _ close: Board.ChatClose, noticedLater: Bool = false, seen: String? = nil) {
        guard let cause = Board.chatClosedCause(close) else {
            // kosmos#8055 review 6: a relaunch shows no line, but the device log still records it.
            if close == .relaunched { NSLog("[Chat] the app had started again with a chat recorded open (no line shown)") }
            return
        }
        let change = client.lastTabsChange
        let why = Board.chatClosedWhy(cause, lastChange: change?.what, secondsBefore: change.map { Date().timeIntervalSince($0.at) },
                                     // Review 1: a close found later happened in a state nobody recorded, so none is named.
                                     connection: noticedLater ? "" : client.phase.word) + (seen.map { "; " + $0 } ?? "")
        NSLog("[Chat] an open chat closed: %@", why)
        // kosmos#9833 review 2: with the switch off the note is never kept, only logged, so turning the switch on later
        // cannot bring back a note that was already passed over. Review 8: a close FOUND later (recorded while this tab
        // was away) follows the switch as it is when found, so one found after the switch was turned on is shown, as
        // "Found at".
        guard showDiagnostics else { return }
        closedNote = Board.chatClosedLine(name: name, why: why, at: Date().formatted(date: .omitted, time: .shortened), noticedLater: noticedLater)
    }

    // kosmos#8055: a note over the tab bar, with its own close. kosmos#9833: shown only while "Show diagnostic messages" is
    // on, as a small card in the chat banner's shape, under the word "Diagnostic".
    private func closedLine(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(Board.diagnosticWord).font(.footnote.weight(.semibold)).foregroundColor(Palette.secondary)
                Text(text).font(.footnote).foregroundColor(Palette.primary).fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 10)
            .accessibilityElement(children: .combine).accessibilityIdentifier("chat-closed-note")
            .onAppear { UIAccessibility.post(notification: .announcement, argument: Board.diagnosticWord + ". " + text) }
            .onChange(of: text) { UIAccessibility.post(notification: .announcement, argument: Board.diagnosticWord + ". " + $0) }
            Button { closedNote = nil } label: { Image(systemName: "xmark").font(.footnote.weight(.semibold)).frame(width: 44, height: 44) }
                .accessibilityLabel("Dismiss diagnostic note").accessibilityIdentifier("chat-closed-note-dismiss")
        }
        .padding(.leading, 12)
        .background(Palette.banner)
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .padding(.horizontal, 16).padding(.bottom, 8)
        .background(Palette.ground)   // review 1: the strip around the card is the page, not list rows showing through
    }

    // kosmos#7034: the row's star control, for the swipe and the long press.
    // kosmos#8246: `swiped` clicks as the swipe's star or unstar is chosen (a full swipe or the revealed button); the long
    // press menu's same button stays silent (Josh's pick 5 is the swipe).
    private func starButton(_ agent: Board.Agent, swiped: Bool) -> some View {
        let on = client.isStarred(agent.session)
        // kosmos#8706: the row is still moving when either action fires (sliding back from a swipe, behind the long-press
        // menu as it closes), so its burst waits for that. Both waits are estimates; plan iphonestar-8706.
        return Button { if swiped { Haptics.snapped() }; Task { await client.toggleStar(agent.session, burstDelay: swiped ? 0.25 : 0.35) } } label: {
            Label(on ? "Unstar" : "Star", systemImage: on ? "star.slash" : "star.fill")
        }
        .tint(Palette.starGold)
    }

    // kosmos#7421: each agent's first project name, for By project. A read that fails keeps the last answer (agents with no
    // known project sort last, after the rest, as on the desktop).
    private func readProjectNames() async {
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.projectsRequest(mac: $0) }
        guard epoch == client.chatEpoch else { return }   // review 1: never another computer's names
        if let answer, answer.1.statusCode == 200, let list = Board.parseProjects(answer.0) { projectNames = Board.firstProjects(list) }
        else { projectNames = [:] }   // review 1: unread is unknown (sorted last), never an older map
    }

    // kosmos#7418: a notification's agent opens as a tap on its row would: the list's own entry when it has it (its
    // status and picture), else one made from the notice, which the chat then follows as the list arrives.
    private func openRequested() {
        guard let target = agentRequest else { return }
        agentRequest = nil
        openAgent = client.agents.first(where: { $0.session == target.session })
            ?? Board.Agent(session: target.session, name: target.name, role: nil, state: "idle", task: nil, needsYou: false)
    }

    private func askForReview() {
        requestReview()
        #if DEBUG
        reviewAsked = true
        #endif
    }

    // kosmos#10691: the calm moment for the App Store rating ask: this list on screen with at least one agent, no chat open,
    // live and not marked stale. What covers it (sign-in, the lock, setup, the keyboard, the scene not active) ReviewAsker
    // checks itself.
    private var reviewCalm: Bool {
        guard visible, openAgent == nil, !client.agents.isEmpty, shownList == false else { return false }
        guard case .live = client.phase else { return false }
        return true
    }

    // Whether the list is on screen, and if so whether it is marked not updating. Decided once, so the list is drawn
    // from a single place: a list drawn from several switch branches is a new list at every phase change, which throws
    // the person back to the top and cancels a pull in progress.
    private var shownList: Bool? {
        // kosmos#8055: swapping the page under an open chat closes it (measured 11-17: a reconnect with no agents on a return
        // did it; WarmReturnChatUITests). Since Josh's 12-03 drop the page is kept under an open chat in every phase in one
        // column, not only the brief ones: a phase that needs the person waits under the chat and shows when they go back.
        // kosmos#8055 (Josh 12-03): the decision is Board.agentsPage, so a logic test walks every phase with a chat open.
        var live = false
        if case .live = client.phase { live = true }
        return Board.agentsPage(chatOpen: openAgent != nil, hasAgents: !client.agents.isEmpty, keepsList: client.phase.keepsList,
                                passing: client.phase.passing, twoPanes: twoPanes, revoked: client.phase.revoked || client.releasesHeldPage, live: live,
                                stale: client.agentsListStale)
    }

    // kosmos#7120, a Debug build only: KOSMOS_SAMPLE_STALE=1 shows the list as not updating, for its screenshots.
    #if DEBUG
    private static let sampleStale = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_STALE"] == "1"
        && ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1"   // only over the sample list
    #else
    private static let sampleStale = false
    #endif

    @ViewBuilder private var content: some View {
        if let stale = shownList {
            // kosmos#7559: the name the scripted sign-in waits on (ios/KosmosUITests): drawn only from the board's answer.
            list(stale: stale || Self.sampleStale).accessibilityIdentifier("agents-list")
        } else {
            others
        }
    }

    // kosmos#7030: the connection states, shared with Today (BoardStates below); no agents is this tab's own.
    private var others: some View {
        BoardStates(client: client, openBoard: openBoard) { noAgents }
    }

    // No agents (spec frame 4): no list.
    private var noAgents: some View {
        VStack(spacing: 6) {
            Text("No agents yet").font(.headline).foregroundColor(Palette.primary).accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("agents-empty")   // kosmos#7559: the board answered, with no agents
                .onAppear { checkFirstAgent() }   // kosmos#8954: learn which way the button goes, for the note beside it
            /* kosmos#8783: a cloud-only customer has no computer of their own to "make one on", and the first step
               (connecting a model) is the board's own setup, so this offers the way in instead of sending them to
               Settings to find it (a customer's first setup, 11-19). One tap, never an automatic jump. */
            Text("It takes a few steps, and you can stop at any point.").font(.subheadline).foregroundColor(Palette.secondary)
            // kosmos#8954: while the computer is read, the app's one wait, the working dots (the sweep suite allows no system spinner).
            /* kosmos#8954 design review (Mona Lisa, 12-01): while reading, the same dark pill at the same size, its fill dimmed,
               with the dots where the words were, so nothing on the screen moves. The words stay in the layout (hidden) to hold
               the width. Not .disabled: a disabled bordered button draws a pale grey pill that read as the button gone.
               A second tap is refused here and by makeFirstAgent's own guard. */
            Button { createOnBoard() } label: {
                Text("Make an agent").foregroundColor(Palette.card).opacity(creatingFirst ? 0 : 1)
                    .overlay { if creatingFirst { WorkingDots(color: Palette.card) } }
            }
                .buttonStyle(.borderedProminent)
                // Design review 12-01: dimmed on the FILL only, so the dots stay fully the card colour (a whole-button
                // opacity dimmed them too, to 1.87:1). 0.6, not 0.5: measured from the simulator's pixels, the 4 pt dots
                // reach 235, not white, so 0.5 gave 2.98:1 in light (4.43:1 in dark), under the 3:1 a graphic needs.
                .tint(Palette.primary.opacity(creatingFirst ? 0.6 : 1))
                .allowsHitTesting(!creatingFirst)
                /* kosmos#8954: what VoiceOver (and a UI test) reads is a plain button with the name on the button itself (on
                   the dots inside it the name never reached it, 12-01) and truly disabled while the computer is read, so it
                   is spoken as dimmed (design review: without .disabled it read as live and a double-tap did nothing). The
                   drawn button above stays the dark pill. */
                .accessibilityRepresentation {
                    Button(creatingFirst ? "Checking your computer" : "Make an agent") { createOnBoard() }
                        .disabled(creatingFirst)
                }
                .padding(.top, 6)
                .accessibilityIdentifier("agents-empty-setup")
            // kosmos#8957, wrapped by kosmos#8954 (agreed with Mona Lisa): only when the tap goes to the board, never while the
            // answer is still being read (nil) and never when the tap opens the native New Agent (true).
            if firstAgentGoesNative == false { OpensOnBoardNote() }
        }
        .multilineTextAlignment(.center)
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func list(stale: Bool) -> some View {
        List {
            if PushBridge.offersAsk(permission: Self.samplePermission ?? push.permission, agentsCurrent: !stale, dismissed: push.askDismissed) {
                Section {
                    notifyAsk
                        .listRowInsets(EdgeInsets(top: 14, leading: 16, bottom: 14, trailing: 16))
                        .listRowBackground(Palette.card)
                }
            }
            if stale {
                Section {
                    notUpdating
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }
            }
            // kosmos#7034: a star that did not save says why, in the board's words, until the next press or a tap here.
            if let note = client.starNote {
                Section {
                    Button { client.clearStarNote() } label: {
                        Text(note).font(.footnote).foregroundColor(Palette.primary).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Dismisses this message")
                    .listRowBackground(Palette.banner)
                    .onAppear { UIAccessibility.post(notification: .announcement, argument: note) }
                }
            }
            // kosmos#11485: a mute that did not save says why here too.
            if let note = client.muteNote {
                Section {
                    Button { client.clearMuteNote() } label: {
                        // Named here: the list is not the chat it was pressed in.
                        Text(client.agents.first { $0.session == client.muteNoteAgent }.map { "\($0.name): \(note)" } ?? note).font(.footnote).foregroundColor(Palette.primary).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Dismisses this message")
                    .listRowBackground(Palette.banner)
                }
            }
            // kosmos#7528 (Josh 10-28): no footer line under the list.
            Section {
                ForEach(client.agents) { agent in   // in the chosen order (BoardClient.setAgentSort, kosmos#7421)
                    // kosmos#7008: the agent's chat, native; anything it does not draw opens the board's (openChat).
                    Button {
                        openAgent = agent
                    } label: {
                        // A picture the agent no longer has is not shown, whatever was fetched before.
                        AgentRow(agent: agent, picture: agent.hasAvatar ? client.pictures[agent.session].flatMap(UIImage.init(data:)) : nil, stale: stale,
                                 starred: client.isStarred(agent.session), starBurst: client.burst(for: agent.session),
                                 muted: client.isMuted(agent.session), chatOnScreen: client.chatOnScreen)
                    }
                    .buttonStyle(.plain)
                    // kosmos#11800 item 2 (Josh 12-23): the agent whose chat is open is marked in the list, which shows beside
                    // the chat in two panes; tapping another row moves the mark. The selected trait is for VoiceOver and the UI tests.
                    .accessibilityAddTraits(openAgent?.session == agent.session ? .isSelected : [])
                    // kosmos#7034: star or unstar from the row: a swipe to the right (VoiceOver offers it as an action), or a long press.
                    .swipeActions(edge: .leading, allowsFullSwipe: true) { starButton(agent, swiped: true) }
                    .contextMenu { starButton(agent, swiped: false) }
                    .listRowInsets(EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16))
                    .listRowBackground(OpenRowMark(open: openAgent?.session == agent.session))
                    .listRowSeparatorTint(Palette.separator)
                    // The separator starts at the text: 16 + picture + 12 from the card edge (52 or 60 from the inset).
                    .alignmentGuide(.listRowSeparatorLeading) { _ in typeSize.isAccessibilitySize ? 60 : 52 }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Palette.ground)
        .dotsRefresh { await client.refreshNow() }
    }

    // kosmos#7222: the one ask for notification permission, with one line saying why (kosmos#9671: Josh's words).
    // "Turn on notifications" shows iOS's own box; "Not now" hides this for good (iOS Settings still turns them on).
    private var notifyAsk: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Get notifications from your agents")
                .font(.headline).foregroundColor(Palette.primary)
                .accessibilityAddTraits(.isHeader)
            Text("Kosmos will notify you when an agent sends you a message or needs something from you.")
                .font(.subheadline).foregroundColor(Palette.secondary)
                .fixedSize(horizontal: false, vertical: true)
            // Review 1: side by side, or stacked at the accessibility text sizes so neither label is squeezed.
            let buttons = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(spacing: 12))
            buttons {
                Button { push.requestAuthorizationAndRegister() } label: {
                    Text("Turn on notifications").foregroundColor(Palette.card)
                }
                .buttonStyle(.borderedProminent)
                Button("Not now") { push.dismissAsk() }
                    .buttonStyle(.bordered)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // kosmos#7222, a Debug build only: over the sample list the ask shows only with KOSMOS_SAMPLE_NOTIFASK=1, for its
    // screenshots; every other sample shot stays as it was (review 1: a fresh simulator reads notDetermined, so without
    // this the card would appear on all of them).
    #if DEBUG
    private static let samplePermission: PushBridge.Permission? = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1"
        ? (ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOTIFASK"] == "1" ? .notDetermined : .allowed) : nil
    #else
    private static let samplePermission: PushBridge.Permission? = nil
    #endif

    // Lost while open (spec frames 5 and 6): the time of the last good read, in the system's time format.
    private var notUpdating: some View {
        // "Isn't answering" only when that is what happened; while reconnecting or checking it says it is checking.
        // kosmos#7416: "Last checked" unless it says the same minute as "last heard" (Shell.saysLastChecked).
        Text(notUpdatingWords + (Shell.saysLastChecked(client.updatedAt, lastHeard: notUpdatingHeard)
                                 ? client.updatedAt.map { " Last checked \($0.formatted(date: .omitted, time: .shortened))." } ?? "" : ""))
            .font(.footnote)
            .foregroundColor(Palette.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 10)
            .padding(.horizontal, 14)
            .background(RoundedRectangle(cornerRadius: 10).fill(Palette.banner))
    }

    // Not `phase.isUnreachable`: that one is fileprivate to TodayView.swift.
    private var notUpdatingHeard: Double? { if case .unreachable = client.phase { return client.failingMacLastHeard }; return nil }
    private var notUpdatingWords: String {
        if case .unreachable = client.phase { return Shell.notUpdatingLine(client.failingMacName, lastHeard: notUpdatingHeard) }   // kosmos#7197: named; #7416: when
        return Board.listNotFreshWords(keepsList: client.phase.keepsList)
    }

}

/// kosmos#9727: how a tab's "Sign in" starts the app's own sign-in (ContentView sets it; nothing by default).
private struct SignInAgainKey: EnvironmentKey { static let defaultValue: () -> Void = {} }
extension EnvironmentValues {
    var signInAgain: () -> Void {
        get { self[SignInAgainKey.self] }
        set { self[SignInAgainKey.self] = newValue }
    }
}

// The states before a list can be shown, and after a refusal (kosmos#6838 slice 1's frames), for every tab that reads
// the agents list: Agents, and Today (kosmos#7030). `empty` is what a live Mac with nothing to list shows.
struct BoardStates<Empty: View>: View {
    /// kosmos#8795: a cloud machine's Open refused for an old sign-in offers a fresh one (FreshSignInCenter, given by
    /// ContentView to every tab).
    @EnvironmentObject private var fresh: FreshSignInCenter
    @Environment(\.signInAgain) private var signInAgain
    @ObservedObject var client: BoardClient
    let openBoard: () -> Void
    /// The signed-out line under "Sign in to Kosmos+": each tab names what it shows (kosmos#8054).
    var signedOutDetail = "Your agents show here once you are signed in."
    @ViewBuilder let empty: () -> Empty

    var body: some View {
        // kosmos#7945 follow-up: the wait to connect is drawn in this one place, so going from starting to live while still
        // waiting keeps the same ring (one view identity) and its loop runs on, rather than restarting at its first frame.
        if waiting { reaching } else { states }
    }

    /// First connect with nothing to show yet: starting, or live before the first read (or with an empty earlier list
    /// not yet re-read), which is still reaching, not "No agents yet".
    private var waiting: Bool {
        switch client.phase {
        case .starting: return true
        case .live: return client.updatedAt == nil || !client.fresh
        default: return false
        }
    }

    @ViewBuilder private var states: some View {
        switch client.phase {
        case .starting:
            EmptyView()   // not reached: `waiting` is true for .starting, and the ring has one place (body)
        case .live:
            empty()    // the list is fresh here (`waiting` took the rest)
        case .unreachable(let mac):
            // The failure screen, as Today shows it: no title over it. kosmos#8957: no Back to Kosmos (it opened the board, which is not
            // answering either); Try again. kosmos#7197: naming the Mac.
            LoadFailureView(failure: .macUnreachable, detail: "", retrying: false, onRetry: client.retry, onBack: nil, macName: mac,
                            lastHeard: client.lastHeard(address: client.failingAddress, name: mac))
                .onAppear { client.refreshLastSeen() }   // kosmos#7416 review 2: the list's time, read afresh
                .navigationBarHidden(true)
                // kosmos#8957: with Back to Kosmos gone (it opened the board, whose page offered another computer), the
                // switcher itself, in the person's own appearance like the screen under it (kosmos#9095), when the account
                // has another computer to show.
                .overlay(alignment: .topLeading) {
                    if Board.switcherRows(client.macs, shown: client.switcherShown, heard: client.heardFrom).count > 1 {   // as MacSwitcher's own menu
                        MacSwitcher(client: client).frame(minHeight: 44).padding(16)
                    }
                }
        case .kosmosPlusDown:
            LoadFailureView(failure: .unreachable, detail: "", retrying: false, onRetry: client.retry, onBack: nil)
                .navigationBarHidden(true)
        case .signedOut:
            // kosmos#9727 (Josh 12-02): never a "Sign in to Kosmos+" screen here. A signed-out app is on the sign-in
            // screen (ContentView turns it on as the phase arrives, or up to about 3 s later when no session could be read,
            // kosmos#8055), so this shows only until then.
            SweepDots(scales: false).frame(maxWidth: .infinity, maxHeight: .infinity)
        case .noMac:
            message("No computer to connect to.", detail: "Turn on remote access in Kosmos on your computer, then try again.", retry: true)
        case .waitingForAllow(let mac, let code):
            // Josh 2026-11-06 18:14: the orb, at least double 66 pt, above the words and centred with them as one group.
            message("Allow this iPhone on \(mac).",
                    detail: code.map { "Your computer is showing a code. Check it matches: \($0)" } ?? "Your computer is asking whether to let this iPhone in.",
                    orb: "Waiting for your computer")
            .accessibilityElement(children: .combine)
            // The code is spelled out character by character, as the gate page reads it.
            .accessibilityLabel("Allow this iPhone on \(mac). " + (code.map { "Your computer is showing a code. Check it matches: \($0.map(String.init).joined(separator: " "))" } ?? "Your computer is asking whether to let this iPhone in."))
            .accessibilityAddTraits(.updatesFrequently)
        case .connecting(let mac):
            // Josh 2026-11-06 18:14: the orb, centred with the words (it was #7954's dots at the foot of the screen).
            message("Connecting to \(mac).", detail: "This can take a moment, for example just after your computer starts.", orb: "Waiting for your computer")
        case .denied(let mac):
            message("\(mac) did not allow this iPhone.", detail: "You can allow it in Kosmos on your computer, under Remote access, then try again.", retry: true)
        case .macRefused(let mac):
            message("\(mac) did not accept this iPhone's sign-in.", detail: "Try again in a moment. If it keeps happening, log out under Settings, Kosmos+, and sign in again.", retry: true)
        case .signInAgain(let mac):
            // kosmos#4903: a cloud machine takes only a recent sign-in (nobody can press Allow on it). kosmos#8795: a
            // Sign in again button, the fresh sign-in (a code to this account's address), whose account change connects
            // the board again. After one, a refusal says so and offers none (SignIn.Fresh, no loop).
            switch SignIn.Fresh.afterRefusal(alreadyFresh: fresh.openTried) {
            case .offer:
                VStack(spacing: 12) {
                    message("Sign in again to open \(mac).",
                            detail: fresh.openWhy ?? "Your cloud machine takes only a recent sign-in. We will send a code to your email.",
                            retry: false)
                    // Review 2: the card colour on ink, as Try again (the tint is near-white in dark); a 44 pt target.
                    Button { Task { await fresh.beginOpen() } } label: { Text("Sign in again").foregroundColor(Palette.card) }
                        .buttonStyle(.borderedProminent).controlSize(.large).disabled(fresh.opening || fresh.model != nil)
                }
            case .still:
                message("Sign in again to open \(mac).", detail: SignIn.Fresh.still, retry: true)
            }
        case .signInHere(let mac):
            // Review 5: not "recent" but "here": the cloud machine needs this iPhone's own key, kept only by signing in in the app.
            message("Sign in on this iPhone to open \(mac).",
                    detail: "Your cloud machine opens only for an iPhone signed in here in the app. Log out under Settings, Kosmos+, then sign in again in the app, not on the web page.",
                    retry: true)
        case .macHeld(let mac, let because):
            // Review 3: the gate page's own answer to a computer not taking new sign-ins now: its sentence, and the sign-in
            // is kept, so trying again later needs nothing else.
            message("\(mac) is not taking new sign-ins right now.",
                    detail: because.map(Board.gateSentence) ?? "Nothing is wrong with your sign-in. Try again in a moment.",
                    retry: true)
        case .kosmosPlusRefused:
            // kosmos#7030 review 2: Today is native now, so "on the Today tab" no longer leads to a sign-in; the button does.
            VStack(spacing: 12) {
                message("Kosmos+ did not let this iPhone in.", detail: "If this iPhone was removed from your account, sign in again. Otherwise try again in a moment.", retry: true)
                // kosmos#9727 review 1: the app's own sign-in, never the board's web page (ContentView's signInAgain).
                Button { signInAgain() } label: { Text("Sign in") }
            }
        }
    }

    // First connect, nothing shown yet (spec frame 3).
    // kosmos#7945 follow-up: drawn as the launch screen draws its ring (ConnectingWait, in SweepDots.swift), so launch
    // hands over to it with no jump. Today's tab shares this view (BoardStates); shipped builds have Today off.
    private var reaching: some View {
        ConnectingWait(words: "Connecting\u{2026}")   // kosmos#7954: the board's ring of dots, not the orb
    }

    /// `orb`: Allow this iPhone and Connecting (Josh 2026-11-06 18:14) draw the orb above the words, inside this group, so
    /// the orb and the words are centred together; it is the orb's VoiceOver label on Connecting (Allow's combined label
    /// replaces it, as it did the dots'). Every other state passes none. BoardStates is shared, so Projects, Tasks and Today
    /// draw it too while the Mac is in those phases.
    private func message(_ title: String, detail: String, retry: Bool = false, orb: String? = nil) -> some View {
        VStack(spacing: 12) {
            if let orb { WaitOrb(label: orb).padding(.bottom, 12) }
            VStack(spacing: 6) {
                Text(title).font(.headline).foregroundColor(Palette.primary).accessibilityAddTraits(.isHeader)
                Text(detail).font(.subheadline).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
            }
            if retry {
                // The app's tint is ink (near-white in dark), so the label takes the card colour to stay readable.
                Button { client.retry() } label: { Text("Try again").foregroundColor(Palette.card) }
                    .buttonStyle(.borderedProminent)
            }
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct AgentRow: View {
    let agent: Board.Agent
    let picture: UIImage?
    // Not updating: every dot quiet and every word secondary, so nothing old reads as live or urgent.
    let stale: Bool
    // kosmos#7034: starred on this computer (the board's star), shown as a small filled star after the name.
    var starred = false
    // kosmos#8706: the press that just starred this agent, so its star plays the burst as the row shows it.
    var starBurst: BoardClient.StarBurst? = nil
    // kosmos#11485: the person muted its notifications, shown as a small bell-slash after the name (the desktop's mark).
    var muted = false
    // kosmos#11766: the agent whose chat is on screen (beside this list on an unfolded Duo): its replies are not counted.
    var chatOnScreen: String? = nil
    @Environment(\.dynamicTypeSize) private var typeSize

    // kosmos#7342: the pill's word (Issue on a red pill that would say Idle or Working); a list not updating keeps the plain
    // word, as its pill is grey.
    private var word: String { stale ? Board.statusWord(agent) : Board.pillWord(agent) }
    // kosmos#7342 review 2: a blocked agent that does not need him has no pill, so neither the not-updating grey pill nor
    // VoiceOver says "Waiting" either (Josh ruled the word off the row).
    private var quietBlocked: Bool { agent.state == "blocked" && Board.pill(agent) == nil }
    private var large: Bool { typeSize.isAccessibilitySize }
    // Whether the row shows a state pill: the same test the status view draws it by.
    private var showsPill: Bool { (stale && !quietBlocked) || Board.pill(agent) != nil }

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            avatar
            if large {
                // The largest text sizes: the status goes under the role, and nothing truncates it.
                VStack(alignment: .leading, spacing: 2) { name(arm: 1); role; status(arm: 1) }
                    #if DEBUG
                    .background(ArmShown(shown: $armShown[1]))
                    #endif
            } else {
                // kosmos#11800 (Josh 12-23, build 96 on the Duo): beside a Working pill the name shrank to "S..." or to
                // "..." alone, because the pill keeps its whole width and the name gives way. With a pill, the name's
                // whole width counts, so the pill stays on the name's line only where the whole name fits beside it, and
                // otherwise goes under the role, as at the largest sizes. Without one (an unread count at most) the name
                // counts as zero wide, so the first arm always fits and the name truncates as before. The role's ideal
                // width counts as zero either way. One ViewThatFits for every row keeps the status in place when the
                // pill comes or goes on a row that stays on one line.
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .center, spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            name(arm: 0)
                                .fixedSize(horizontal: showsPill, vertical: false)
                                .frame(minWidth: showsPill ? nil : 0, idealWidth: showsPill ? nil : 0, alignment: .leading)
                            role.frame(minWidth: 0, idealWidth: 0, maxWidth: .infinity, alignment: .leading)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)   // with or without a role, the status sits at the right
                        status(arm: 0).layoutPriority(1)
                    }
                    #if DEBUG
                    .background(ArmShown(shown: $armShown[0]))
                    #endif
                    VStack(alignment: .leading, spacing: 2) { name(arm: 1); role; status(arm: 1) }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        #if DEBUG
                        .background(ArmShown(shown: $armShown[1]))
                        #endif
                }
            }
        }
        #if DEBUG
        .coordinateSpace(name: AgentRow.probeSpace)
        #endif
        .frame(minHeight: 40)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        // A list shown as not current says so to VoiceOver too, not only by colour.
        .accessibilityLabel(([agent.name, starred ? "starred" : nil, muted ? "notifications muted" : nil, agent.role, quietBlocked ? nil : word, stale ? nil : Board.presenceWords(Board.presence(agent), word: word),
                              stale ? nil : Board.noticeWords(Board.noticeCount(agent, open: chatOnScreen)),
                              Board.memoryWords(agent.contextPercent, full: agent.contextFull)]
                             + (stale ? ["not updating"] : [])).compactMap { $0 }.joined(separator: ", "))
        .accessibilityAddTraits(.isButton)
        .accessibilityHint("Opens the chat")
        #if DEBUG
        // kosmos#11800: for UI tests only (DuoTabsUITests reads it); VoiceOver on a Debug build reads it too.
        .accessibilityValue(nameReading)
        #endif
    }

    #if DEBUG
    // kosmos#11800, Debug only. Arm 0 is the one-line row, arm 1 the stacked one; each keeps its own readings, and only
    // an arm on screen counts.
    static let probeSpace = "kosmos.agentRow"
    @State private var armShown = [false, false]
    @State private var armTruncated: [Bool?] = [nil, nil]
    @State private var armNameFrame: [CGRect?] = [nil, nil]
    @State private var armStatusFrame: [CGRect?] = [nil, nil]
    private var nameReading: String {
        let shown = [0, 1].filter { armShown[$0] }
        guard !shown.isEmpty else { return "name unmeasured" }
        var cut = false
        for arm in shown {
            guard let truncated = armTruncated[arm], let n = armNameFrame[arm] else { return "name unmeasured" }
            if showsPill && armStatusFrame[arm] == nil { return "name unmeasured" }
            let overlaps = armStatusFrame[arm].map { $0.width > 0 && $0.intersects(n) } ?? false
            cut = cut || truncated || overlaps
        }
        return cut ? "name cut" : "name whole"
    }
    #endif

    private var size: CGFloat { large ? 48 : 40 }
    private static let nameFont = Font.callout.weight(.semibold)

    private var avatar: some View {
        // kosmos#7342 (Josh 10-28, Mona Lisa): the count moved off the avatar's corner to the row's right (NoticeBubble).
        AgentAvatar(name: agent.name, picture: picture, tone: nil, presence: stale ? .unsure : Board.presence(agent), size: size, memoryPercent: agent.contextPercent,
                    memoryQuiet: stale)
    }

    private func name(arm: Int) -> some View {
        HStack(spacing: 4) {
            Text(agent.name).font(Self.nameFont).foregroundColor(Palette.primary).lineLimit(large ? nil : 1)
                #if DEBUG
                .modifier(NameCutProbe(name: agent.name, font: Self.nameFont, truncated: $armTruncated[arm]))
                #endif
            if starred { StarredStar(burst: starBurst, reach: 0.6).font(.caption2).accessibilityHidden(true) }
            if muted { Image(systemName: "bell.slash").font(.caption2).foregroundColor(Palette.secondary).accessibilityHidden(true) }
        }
        #if DEBUG
        .background(FrameProbe(frame: $armNameFrame[arm]))
        #endif
    }

    @ViewBuilder private var role: some View {
        if let role = agent.role {
            Text(role).font(.footnote).foregroundColor(Palette.secondary).lineLimit(large ? nil : 1)
        }
    }

    // The board's own word, never truncated (it wraps at the largest sizes rather than run off the row); a live
    // change crossfades in 0.2s, the animation on the container so the outgoing word fades as the new one comes in.
    // kosmos#7342: a pill only when there is something to see (Board.pill); Idle shows nothing. Not updating: every row
    // keeps its last word in a grey pill, Idle included, so no row reads as current.
    // kosmos#7342 (Josh 10-28 09:34, Mona Lisa's spec): the agent's unread notifications as a red numbered bubble, to the
    // right of the pill (6 pt) or alone. A list not updating shows none, as it showed no avatar count.
    @ViewBuilder private func status(arm: Int) -> some View {
        HStack(spacing: 6) {
            ZStack(alignment: large ? .leading : .trailing) {
                if showsPill {
                    StatusPill(word: word, pill: stale ? .cantTell : Board.pill(agent) ?? .cantTell, wraps: large)
                        .id(word)
                        .transition(.opacity)
                }
            }
            .animation(.easeInOut(duration: 0.2), value: word)
            if !stale, let text = Board.noticeBubbleText(Board.noticeCount(agent, open: chatOnScreen)) { NoticeBubble(text: text) }
        }
        #if DEBUG
        .background(FrameProbe(frame: $armStatusFrame[arm]))
        #endif
    }
}

// kosmos#11800 item 2: a row's background in the agent list: the card, or for the open agent's row a blue tint with a
// 4 pt bar of plusBlue at the leading edge, so the mark does not rest on the tint alone. It fades in and out.
struct OpenRowMark: View {
    let open: Bool
    var body: some View {
        ZStack(alignment: .leading) {
            Palette.card
            Palette.openRow.opacity(open ? 1 : 0)
            Palette.plusBlue.frame(width: 4).opacity(open ? 1 : 0)
        }
        .animation(.easeInOut(duration: 0.2), value: open)
    }
}

#if DEBUG
// kosmos#11800, Debug builds only: whether a name's line is drawn narrower than the whole name on one line. The overlay is
// a hidden copy at its ideal width, so it changes no layout. At the accessibility sizes the name wraps rather than truncates,
// and this reads a wrapped name as cut; the UI test reads it at sizes below those.
private struct NameCutProbe: ViewModifier {
    let name: String
    let font: Font
    @Binding var truncated: Bool?
    func body(content: Content) -> some View {
        content.overlay(alignment: .leading) {
            GeometryReader { drawn in
                Text(name).font(font).lineLimit(1).fixedSize().hidden()
                    .background(GeometryReader { whole in
                        Color.clear
                            .onAppear { truncated = whole.size.width > drawn.size.width + 0.5 }
                            .onChange(of: whole.size.width > drawn.size.width + 0.5) { truncated = $0 }
                    })
            }
        }
    }
}

// kosmos#11800, Debug builds only: a view's frame within its row, for the row's overlap reading.
private struct FrameProbe: View {
    @Binding var frame: CGRect?
    var body: some View {
        GeometryReader { g in
            Color.clear
                .onAppear { frame = g.frame(in: .named(AgentRow.probeSpace)) }
                .onChange(of: g.frame(in: .named(AgentRow.probeSpace))) { frame = $0 }
        }
    }
}

// kosmos#11800, Debug builds only: whether one of the row's arms is on screen.
private struct ArmShown: View {
    @Binding var shown: Bool
    var body: some View {
        Color.clear.onAppear { shown = true }.onDisappear { shown = false }
    }
}
#endif

// kosmos#7342 (Mona Lisa): the tab bar badge's look, the system red with white bold numerals, a capsule 20 pt tall and at
// least 20 wide, its padding growing with the digits. The row's VoiceOver label says the count (Board.noticeWords).
struct NoticeBubble: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.system(size: 12, weight: .bold)).monospacedDigit()
            .foregroundColor(.white)
            .padding(.horizontal, 6)
            .frame(minWidth: 20, minHeight: 20)
            .background(Capsule().fill(Color.red))
            .fixedSize()
            .accessibilityHidden(true)
    }
}

// An agent's picture (or its first letter) with its status dot, as slice 1 draws it; shared with Today (kosmos#7030).
// A nil tone draws no dot (a ready-to-check card marked by the person names no agent).
struct AgentAvatar: View {
    let name: String
    let picture: UIImage?
    let tone: Board.Tone?
    // kosmos#7341: when set, the dot is the agent's presence (green, grey, hollow) rather than its tone. The Agents list
    // sets it; screens that still colour by state pass a tone instead.
    var presence: Board.Presence? = nil
    let size: CGFloat
    // kosmos#7120: the context ring round the picture, as the board's list row draws it (lrowRing); nil draws none.
    var memoryPercent: Double? = nil
    // A list that is not updating draws the arc in the secondary colour its words take then (opaque, so it stays clear of
    // the translucent track).
    var memoryQuiet = false

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            Group {
                if let picture {
                    Image(uiImage: picture).resizable().scaledToFill()
                } else {
                    ZStack {
                        Palette.avatarFill
                        Text(String(name.prefix(1)).uppercased())
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundColor(Palette.avatarLetter)
                    }
                }
            }
            .frame(width: size, height: size)
            .clipShape(Circle())
            .overlay { memoryRing }
            if let presence {
                // kosmos#7341: hollow is a ring in the quiet grey on the card colour, as the board's pjd-unk.
                Circle()
                    .fill(presence == .unsure ? Palette.card : Palette.presence(presence))
                    .overlay(Circle().inset(by: 1.5).stroke(presence == .unsure ? Palette.presence(.off) : .clear, lineWidth: 1.5))
                    .frame(width: 12, height: 12)
                    .overlay(Circle().stroke(Palette.card, lineWidth: 2))
                    .offset(x: 1, y: 1)
                    .animation(.easeInOut(duration: 0.2), value: presence)
            } else if let tone {
                // The status dot, 12pt with a 2pt ring in the card colour, 1pt outside the picture.
                Circle()
                    .fill(Palette.dot(tone))
                    .frame(width: 12, height: 12)
                    .overlay(Circle().stroke(Palette.card, lineWidth: 2))
                    .offset(x: 1, y: 1)
                    .animation(.easeInOut(duration: 0.2), value: tone)
            }
        }
        .accessibilityHidden(true)
    }

    // kosmos#7342: #7354's corner count moved to the row's right (NoticeBubble), one fact in one place.

    // A track and an arc of the percent from 12 o'clock, just outside the picture, one weight in every band as the
    // board's small rings keep (the arc's length carries the value, the colour repeats it). It overhangs the picture's
    // layout frame by about 4.75 pt each side (an overlay takes no room), inside the row's 12 pt spacing.
    @ViewBuilder private var memoryRing: some View {
        if let pct = memoryPercent, let band = Board.memBand(pct) {
            ZStack {
                Circle().stroke(Palette.ringTrack, lineWidth: 2.5)
                Circle()
                    .trim(from: 0, to: pct / 100)   // already held to 0...100 (Board.contextPercent)
                    .stroke(memoryQuiet ? Palette.secondary : Palette.ring(band), style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
            .frame(width: size + 7, height: size + 7)
        }
    }
}

// The board's own light and dark tokens (web/index.html), as Mona Lisa's slice 1 spec lists them.
enum Palette {
    static func pair(_ light: UInt32, _ dark: UInt32, lightAlpha: CGFloat = 1, darkAlpha: CGFloat = 1) -> Color {
        func color(_ hex: UInt32, _ alpha: CGFloat) -> UIColor {
            UIColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
        }
        return Color(UIColor { $0.userInterfaceStyle == .dark ? color(dark, darkAlpha) : color(light, lightAlpha) })
    }
    static let ground = pair(0xfaf9f7, 0x0c0d0f)
    // kosmos#7628 (Josh 10-30): the ground of a conversation (a DM, a project room), as the desktop board paints its
    // own: #d-talk-box and #pj-room measured rgb(255,255,255) light and rgb(0,0,0) dark, while the page around them is
    // `ground`. The bubbles on it are unchanged (agentBubble already matches the board's --agent-msg).
    static let chatGround = pair(0xffffff, 0x000000)
    static let card = pair(0xffffff, 0x17191c)
    // kosmos#11800 item 2: the open agent's row in the list, a blue tint of the card (text on it stays above AA).
    static let openRow = pair(0xe9eefb, 0x1f2738)
    static let primary = pair(0x14161a, 0xf5f5f4)
    static let secondary = pair(0x4a4f57, 0xa9adb3)
    // kosmos#7628 review 1: dark 0.49 (was 0.47), so small text straight on the chat's pure black stays AA (~4.6:1).
    static let tertiary = pair(0x14161a, 0xf5f5f4, lightAlpha: 0.61, darkAlpha: 0.49)
    static let separator = pair(0xe3e1dc, 0x2a2d31)
    static let avatarFill = pair(0xece7dd, 0x252529)
    static let avatarLetter = pair(0x4a4f57, 0xc7c7cc)
    // kosmos#7120: the board's .gt track and .gf ok, warn, high (high lightens in dark, as the board's does).
    static let ringTrack = pair(0x14161a, 0xf5f5f4, lightAlpha: 0.10, darkAlpha: 0.14)
    static let ringOk = pair(0x2f7d5a, 0x2f7d5a)
    static let ringWarn = pair(0xd97528, 0xd97528)
    static let ringHigh = pair(0xb3261e, 0xff8c82)
    static func ring(_ band: Board.MemBand) -> Color {
        switch band { case .ok: return ringOk; case .warn: return ringWarn; case .high: return ringHigh }
    }
    static let banner = pair(0xf3efe6, 0x1c1f23)
    // kosmos#7034: the board's deep star gold in light (#9c741b, 3:1 on the card where the bright gold is not), the bright
    // gold in dark. kosmos#8706: a starred star's edge only under Increase Contrast, and tints elsewhere.
    static let starGold = pair(0x9c741b, 0xe3b341)
    // kosmos#7529 (Josh 10-28: "still a dingy brown"): a starred star is the bright gold filled. kosmos#8706: with no
    // outline, as the board's .astar.on after #8705; starGold is its edge only under Increase Contrast (StarredStar).
    static let starFill = pair(0xe3b341, 0xe3b341)
    // kosmos#7419: a reaction already the person's, in the long-press sheet: a warm fill under the gold ring (Mona Lisa).
    static let mineReaction = pair(0xfbf1d9, 0x3a2f12)
    static let askedWord = pair(0x7a5200, 0xffca55)
    static let dangerWord = pair(0xb3261e, 0xff6b5e)
    // kosmos#7030: the board's built colour (--pj-mention), the dot before a ready-to-check card's "Marked built" line.
    static let built = pair(0x0a58d8, 0x5aa2ff)
    // kosmos#9670: Kosmos+ blue, the one action colour of the Allow step on the Mac (web .askreq .btn.uprime #2f57c4) and
    // the phone (spinner, check marks); the board's lighter focus blue in dark, so it stays readable there.
    static let plusBlue = pair(0x2f57c4, 0x9ab6ff)

    // kosmos#7341: the presence dot, the board's green and grey (unsure is drawn as a ring of the grey).
    static func presence(_ p: Board.Presence) -> Color {
        switch p {
        case .on: return dot(.working)
        case .off, .unsure: return dot(.quiet)
        }
    }

    // kosmos#7342: the pills' ground and words (Mona Lisa's values; each word clears 4.5:1 on its own ground).
    static func pillGround(_ p: Board.Pill) -> Color {
        switch p {
        case .working: return pair(0xe3f1e8, 0x173a26)
        case .asks: return pair(0xe6eefb, 0x1b2c4a)
        case .held: return pair(0xfbefd9, 0x3d2e0f)
        case .problem: return pair(0xfbe3e1, 0x4a1c19)
        case .cantTell: return pair(0xececee, 0x2c2c2e)
        }
    }
    static func pillWord(_ p: Board.Pill) -> Color {
        switch p {
        case .working: return pair(0x2b7149, 0x6fd69a)
        case .asks: return pair(0x2d5fb3, 0x8fb4ff)
        case .held: return pair(0x8a5a00, 0xf2c260)
        case .problem: return pair(0xb3261e, 0xff8a80)
        case .cantTell: return pair(0x5f5f66, 0xa1a1a8)
        }
    }

    static func dot(_ tone: Board.Tone) -> Color {
        switch tone {
        case .working: return pair(0x1f7a4d, 0x4ade80)
        case .asked: return pair(0xd6a62e, 0xe3b341)
        case .needsYou: return pair(0xb3261e, 0xff6b5e)
        case .quiet: return pair(0xa9adb3, 0x6e7278)
        }
    }

    static func word(_ tone: Board.Tone) -> Color {
        switch tone {
        case .asked: return askedWord
        case .needsYou: return dangerWord
        case .working, .quiet: return secondary
        }
    }
}

// kosmos#7343 (Mona Lisa's design): the Kosmos mark at the bar's left, a 44 pt gold circle (the app icon's gold) with
// the icon's dotted K. Decoration only, so VoiceOver skips it.
struct KosmosMark: View {
    var body: some View {
        ZStack {
            Circle().fill(Color(red: 0xe2 / 255, green: 0xac / 255, blue: 0x1e / 255))
            Image("KosmosMark").resizable().scaledToFill().frame(width: 38, height: 38).clipShape(Circle())
        }
        .frame(width: 44, height: 44)
        .shadow(color: .black.opacity(0.12), radius: 6, y: 2)
        .accessibilityHidden(true)
    }
}

// kosmos#7417 (Josh 10-27): the mark is its own circle, apart from the computer switcher. On iOS 26 the bar draws
// neighbouring items in one glass pill, which clipped the mark's sides; so the mark draws no glass of its own and a
// fixed gap starts a new pill for the switcher. Before iOS 26 there is no pill and the two simply sit side by side.
// kosmos#7421: what the Agents list's sort read is keyed on.
private struct SortRead: Equatable { let sort: Board.AgentSort; let epoch: Int }

// kosmos#11677 (Josh 12-22 10:52): on the unfolded Duo's single pane, sort and + stay in the top bar, right of the computer
// picker (Splinter 12-22 11:06), as the bar's principal item. Built with Xcode 27.2,
// the system moves a bar's trailing items into the strip under the clock when the tabs stand there; a principal item stays
// in the bar (hosted Duo, run 51118423528). There the strip already names the open tab, so the buttons take the heading's
// place. Everywhere else (a phone, two panes, Xcode 27.0) the bar is as before.
struct KosmosBarHeading<A: View>: ToolbarContent {
    let title: String
    let inStrip: Bool
    @ViewBuilder let actions: () -> A

    var body: some ToolbarContent {
        if inStrip {
            // A principal item gets no glass of its own, so the pair is given the capsule the bar gives its trailing group
            // everywhere else (run 51130510875 showed them bare).
            ToolbarItem(placement: .principal) {
                // The heading stays for VoiceOver (kosmos#7343): the strip's tab is a button, not the screen's heading.
                // One item holds both buttons, so each takes its own 44-point target (kosmosBarTarget), which the bar gives
                // each trailing item elsewhere (kosmos#7266).
                if #available(iOS 26.0, *) {
                    HStack(spacing: 4) { actions() }.padding(.horizontal, 4).frame(minHeight: 44)
                        .environment(\.kosmosBarInStrip, true)
                        .glassEffect(.regular, in: .capsule)
                        .background(ScreenHeading(title: title).accessibilitySortPriority(1))
                        .accessibilityElement(children: .contain).accessibilityIdentifier("kosmos-bar-strip")
                } else {
                    // Before iOS 26: no glass. The tabs only stand in the strip under the 27 SDK's own tab view, so this is
                    // the compile-time fallback the deployment target needs, not a layout any device is known to show.
                    HStack(spacing: 4) { actions() }.environment(\.kosmosBarInStrip, true)
                        .background(ScreenHeading(title: title).accessibilitySortPriority(1))
                        .accessibilityElement(children: .contain).accessibilityIdentifier("kosmos-bar-strip")
                }
            }
        } else {
            ToolbarItem(placement: .principal) { ScreenHeading(title: title) }
            ToolbarItemGroup(placement: .navigationBarTrailing) { actions() }
        }
    }
}

private struct KosmosBarInStripKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    var kosmosBarInStrip: Bool {
        get { self[KosmosBarInStripKey.self] }
        set { self[KosmosBarInStripKey.self] = newValue }
    }
}

// A bar action's tap target: 44 points each inside KosmosBarHeading's one item; elsewhere the bar sizes it, unchanged.
private struct KosmosBarTarget: ViewModifier {
    @Environment(\.kosmosBarInStrip) private var inStrip
    func body(content: Content) -> some View {
        if inStrip { content.frame(minWidth: 44, minHeight: 44).contentShape(Rectangle()) } else { content }
    }
}

extension View {
    func kosmosBarTarget() -> some View { modifier(KosmosBarTarget()) }
}

// Whether the tabs stand in the strip beside this page: the page is narrower than its own window, in a compact width and
// a regular height. A phone held sideways is a compact height (its safe area also narrows the page), and two panes are a
// regular width.
struct TabStripReader: ViewModifier {
    @Binding var showing: Bool
    @Environment(\.horizontalSizeClass) private var hClass
    @Environment(\.verticalSizeClass) private var vClass
    @State private var page: CGFloat = 0
    @State private var window: CGFloat = 0
    // The size classes are kept in state and every path reads them from there: on iOS 16 the closure that runs can belong
    // to the view from before a change (TasksView), so a captured value could be the old one, and a phone turned sideways
    // would read as the strip. Each onChange stores the new value it is handed.
    @State private var h: UserInterfaceSizeClass?
    @State private var v: UserInterfaceSizeClass?

    func body(content: Content) -> some View {
        content
            .background(GeometryReader { g in
                Color.clear
                    .onAppear { h = hClass; v = vClass; page = g.size.width; update() }
                    .onChange(of: g.size.width) { page = $0; update() }
            })
            .background(WindowWidthReader { window = $0; update() })
            .onChange(of: hClass) { h = $0; update() }
            .onChange(of: vClass) { v = $0; update() }
    }

    private func update() {
        let now = h == .compact && v == .regular && window > 0 && page > 0 && window - page > 40
        if now != showing { showing = now }
    }
}

// The width of the window this view is in (not the key window: an iPad can show two Kosmos windows).
private struct WindowWidthReader: UIViewRepresentable {
    let changed: (CGFloat) -> Void

    func makeUIView(context: Context) -> Probe {
        let v = Probe()
        v.isUserInteractionEnabled = false
        v.changed = changed
        return v
    }

    func updateUIView(_ v: Probe, context: Context) { v.changed = changed }

    final class Probe: UIView {
        var changed: ((CGFloat) -> Void)?
        private var last: CGFloat = 0
        override func didMoveToWindow() { super.didMoveToWindow(); report() }
        override func layoutSubviews() { super.layoutSubviews(); report() }
        private func report() {
            guard let w = window?.bounds.width, w != last else { return }
            last = w
            // Not inside SwiftUI's update pass, which must not change state.
            DispatchQueue.main.async { [weak self] in self?.changed?(w) }
        }
    }
}

extension View {
    func readsTabStrip(_ showing: Binding<Bool>) -> some View { modifier(TabStripReader(showing: showing)) }
}

struct KosmosBarLeading<S: View>: ToolbarContent {
    let switcher: S?

    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            ToolbarItem(placement: .navigationBarLeading) { KosmosMark() }.sharedBackgroundVisibility(.hidden)
            ToolbarSpacer(.fixed, placement: .navigationBarLeading)
        } else {
            ToolbarItem(placement: .navigationBarLeading) { KosmosMark() }
        }
        if let switcher { ToolbarItem(placement: .navigationBarLeading) { switcher } }
    }
}

// kosmos#7346 (Josh 10-27 20:21): the top of every screen gets the bottom strip's treatment: the bar is solid in the
// page's own colour, so a scrolled row never shows behind the mark, the switcher or the buttons, and rows fade into
// it over a few points just below it. Drawn over the page, so it takes no room and no touches.
extension View {
    // `fade: false` for a page whose top is a fixed row (a banner, a search field): the fade goes on its scrolling part
    // instead (kosmosTopFade), so it never washes over the fixed row (review 1).
    // kosmos#7628: `ground` is the page's own colour; a conversation passes Palette.chatGround, as the desktop draws its
    // header inside the conversation's white (or black) box (measured: #d-talk-label sits on #d-talk-box).
    @ViewBuilder func kosmosSolidTopBar(fade: Bool = true, ground: Color = Palette.ground) -> some View {
        let solid = toolbarBackground(ground, for: .navigationBar).toolbarBackground(.visible, for: .navigationBar)
        if fade { solid.kosmosTopFade(ground: ground) } else { solid }
    }

    func kosmosTopFade(ground: Color = Palette.ground) -> some View {
        overlay(alignment: .top) {
            LinearGradient(colors: [ground, ground.opacity(0)], startPoint: .top, endPoint: .bottom)
                .frame(height: 10).allowsHitTesting(false).accessibilityHidden(true)
        }
    }
}

// kosmos#7343: no title shows in the bar, but VoiceOver still hears the screen's name as its heading.
// kosmos#7343 / #7421 (Mona Lisa): the ⇅ button on Agents and Projects is drawn heavier while a non-default order is on,
// so a person who chose another order last week can see the list is not in its usual one: the symbol in a heavier
// weight (the soft circle behind it went, #7532). The same size either way, so the bar does not shift.
struct SortButtonLabel: View {
    let pressed: Bool
    var body: some View {
        Image(systemName: "arrow.up.arrow.down")
            .font(.body.weight(pressed ? .semibold : .regular))
            .frame(width: 30, height: 30)
    }
}

struct ScreenHeading: View {
    let title: String
    var body: some View {
        Color.clear.frame(width: 1, height: 1)
            .accessibilityElement()
            .accessibilityLabel(title)
            .accessibilityAddTraits(.isHeader)
    }
}

// kosmos#7266 slice C: the Kosmos switcher, top left of Agents and Projects. It names the computer whose agents and
// projects are shown; with two or more on the account it opens a list of them, online or offline, the shown one
// checked, and choosing one shows that computer (BoardClient.showMac). With one it is the name alone.
struct MacSwitcher: View {
    @ObservedObject var client: BoardClient
    // kosmos#9063: read so a text size change redraws the name at its new width (review 1).
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let rows = Board.switcherRows(client.macs, shown: client.switcherShown, heard: client.heardFrom)
        let name = rows.first(where: \.shown)?.name ?? client.shownMacName ?? client.phase.macName
        if let name {
            if rows.count > 1 {
                Menu {
                    Section("Your computers") {
                        ForEach(rows, id: \.address) { row in
                            Button { client.showMac(address: row.address) } label: {
                                if row.shown {
                                    Label { Text(row.name); Text(row.status) } icon: { Image(systemName: "checkmark") }
                                } else {
                                    Text(row.name); Text(row.status)
                                }
                            }
                            .accessibilityLabel("\(row.name), \(row.status)\(row.shown ? ", showing" : "")")
                        }
                    }
                } label: {
                    HStack(spacing: 4) {
                        nameText(name)
                        Image(systemName: "chevron.down").font(.caption.weight(.semibold))
                    }
                    .foregroundColor(Palette.primary)
                }
                .accessibilityLabel("Showing \(name)")
                .accessibilityHint("Choose another computer")
            } else {
                nameText(name)
                    .foregroundColor(Palette.secondary)
                    .accessibilityLabel("Showing \(name)")
            }
        }
    }

    // kosmos#9063: the bar gives a leading item only the width it asks for, and a one-line Text asks for almost none, so
    // "Studio Mac" showed as "St..." with the bar half empty. The name takes its own width (CappedIdealWidth), up to a
    // cap; only a longer name still shortens. A smaller cap at the accessibility sizes, so on a 375 pt phone the order and
    // + buttons keep their room (review 1).
    private func nameText(_ name: String) -> some View {
        CappedIdealWidth(cap: typeSize.isAccessibilitySize ? 120 : 160) {
            Text(name).font(.subheadline.weight(.semibold)).lineLimit(1)
        }
    }
}

// kosmos#9063: its one child at the child's own width (as if nothing limited it), but never wider than `cap`, whatever
// width it is offered. A toolbar item offers almost none, which a plain Text accepts and truncates in.
struct CappedIdealWidth: Layout {
    let cap: CGFloat
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let child = subviews.first else { return .zero }
        let width = min(child.sizeThatFits(.unspecified).width, cap)
        return CGSize(width: width, height: child.sizeThatFits(ProposedViewSize(width: width, height: nil)).height)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(at: CGPoint(x: bounds.minX, y: bounds.midY), anchor: .leading,
                              proposal: ProposedViewSize(width: bounds.width, height: bounds.height))
    }
}

// kosmos#7342: one status pill, 20 pt tall and fully round, 12 pt semibold with 8 pt sides. Working carries the board's
// three dots, the board's wave (WorkingDots, kosmos#7427), in place of the Sweep of 09-05.
struct StatusPill: View {
    let word: String
    let pill: Board.Pill
    var wraps = false
    var body: some View {
        HStack(spacing: 5) {
            if pill == .working { sweep }
            Text(word)
                .font(.caption.weight(.semibold))
                .fixedSize(horizontal: !wraps, vertical: true)
        }
        .foregroundColor(Palette.pillWord(pill))
        .padding(.horizontal, 8)
        .frame(minHeight: 20)
        .background(Capsule().fill(Palette.pillGround(pill)))
    }

    // kosmos#7427 (Josh 10-27 20:56): the board's wave, as everywhere else on the phone (WorkingDots), in the pill's own
    // word colour so it reads on the pill.
    private var sweep: some View { WorkingDots(color: Palette.pillWord(pill)) }
}

// kosmos#7529: the starred star, everywhere one is drawn filled (the chat's header, beside a name on the Agents list).
// The font comes from where it is used, so the fill and any outline are one symbol size.
// kosmos#8706 (Josh 11-18, matching the board's #8705): the brightest gold with no outline. The darker edge comes back
// only under Increase Contrast, as the board's does under prefers-contrast: more. `burst` is the press that just starred
// this agent (BoardClient.burst(for:)), played only if fresh when this view would start it: the star pops and six gold
// sparks fly out once, at the board's spark positions and close to its timings, and not when Reduce Motion is on as the
// press is scheduled (the star just fills).
struct StarredStar: View {
    // Which place draws this star ("row", "header"): a press plays once per place, however often the view is rebuilt.
    var place = "row"
    var burst: BoardClient.StarBurst? = nil
    // How far the sparks fly, as a share of the board's 16 points: the Agents row's star is caption2 on a name line near
    // the top of its cell, so its sparks stay short of the cell's edge and the text beside it.
    var reach: CGFloat = 1
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var played: Int?
    // This view, to StarBurstsPlayed: the last view to schedule a press in a place is the one that plays it.
    @State private var token = UUID()
    @State private var popped = false
    @State private var sparking = false

    var body: some View {
        ZStack {
            Image(systemName: "star.fill").foregroundColor(Palette.starFill)
            if contrast == .increased { Image(systemName: "star").foregroundColor(Palette.starGold) }
        }
        .scaleEffect(popped ? 1.3 : 1)
        .overlay(sparks.accessibilityHidden(true))
        .onAppear { play(burst) }
        .onChange(of: burst) { play($0) }
    }

    // A new StarSparks for each press (.id), so it is drawn at the centre first and its own onAppear sends it out.
    @ViewBuilder private var sparks: some View {
        if sparking, let played { StarSparks(reach: reach).id(played) }
    }

    // Close to the board's: its pop is one .42 s overshooting curve peaking at 40% (1.3x), here a .17 s rise and a spring
    // back (iOS 16 has no keyframes); the sparks fly for .55 s, easing out, as there.
    // A rebuilt view (a toolbar item re-hosted when the save ends, a row re-made after the re-sort) starts with fresh
    // @State, so whether a press has played here is kept outside the view, by press and place. A rebuild during the
    // burst can cut it short; it never starts it again.
    // kosmos#8708: a view rebuilt during the wait takes the press over (the old view's block finds it is no longer the
    // owner), and waits only what is left of it; a press that has started never starts again.
    private func play(_ b: BoardClient.StarBurst?) {
        guard let b, b.id != played, b.fresh(), StarBurstsPlayed.schedule(b.id, place, by: token) else { return }
        let id = b.id
        played = id
        // Under Reduce Motion this view still takes the press over and marks it started, so neither a view it replaced
        // nor one rebuilt later can play it, and plays nothing.
        if reduceMotion { _ = StarBurstsPlayed.start(id, place, by: token); return }
        let wait = b.remaining()
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
            guard played == id, StarBurstsPlayed.start(id, place, by: token) else { return }
            sparking = true
            withAnimation(.easeOut(duration: 0.17)) { popped = true }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.17) {
                guard played == id else { return }
                withAnimation(.spring(response: 0.25, dampingFraction: 0.6)) { popped = false }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                guard played == id else { return }
                sparking = false
            }
        }
    }
}

// kosmos#8706: the burst's six gold sparks, at the board's end points (@keyframes astar-spark), in points. They start at
// the centre and fly out once this view is on screen: a view inserted already "flown" would never be seen moving.
private struct StarSparks: View {
    var reach: CGFloat = 1
    @State private var flown = false
    private static let ends: [CGSize] = [CGSize(width: 0, height: -16), CGSize(width: 14, height: -8), CGSize(width: 14, height: 8),
                                         CGSize(width: 0, height: 16), CGSize(width: -14, height: 8), CGSize(width: -14, height: -8)]
    var body: some View {
        ZStack {
            ForEach(0..<Self.ends.count, id: \.self) { i in
                // 4 at the centre, 2 at the end, as the board's (4px, spread -1 by the end).
                Circle().fill(Palette.starFill).frame(width: flown ? 2 : 4, height: flown ? 2 : 4)
                    .offset(flown ? CGSize(width: Self.ends[i].width * reach, height: Self.ends[i].height * reach) : .zero)
                    .opacity(flown ? 0 : 1)
            }
        }
        .allowsHitTesting(false)
        .onAppear { withAnimation(.easeOut(duration: 0.55)) { flown = true } }
    }
}

/// kosmos#8055 (Angel's read, 12-04): when a touch last began on the Agents tab's window, and whether anything was
/// watching for one, for the line a close writes (Board.chatClosedSeen). Written by the Agents tab's PresenceProbe, around the list and the open chat.
enum ChatTouch {
    static var last: Date?
    static var watching = false
}
