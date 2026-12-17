import SwiftUI

// The native Tasks tab (kosmos#7031, slice 7 of #6838; Mona Lisa's slice7/SPEC.md). It draws what TasksLogic decides,
// which is the board's Tasks view: its groups in Josh's order, its title words and its project picker. A row opens the
// task's native page (kosmos#7074, TaskPageView), as Today's Check it does; Answer opens that agent's native chat, as
// Today's Answer does.
struct TasksTab: View {
    @ObservedObject var client: BoardClient
    let openPage: (URL) -> Void
    /// Where Sign in and Back go when the computer is not there (BoardStates), as on the Agents tab.
    var openBoard: () -> Void = {}
    @Environment(\.scenePhase) private var scenePhase
    @State private var visible = false
    @State private var wasBackground = false
    @State private var openAgent: Board.Agent?
    @State private var openTask: TaskPageRef?
    @TwoPanes private var twoPanes   // kosmos#8055: Board.keepsPageUnderOpen reads it
    @State private var listProject: String?
    // kosmos#7078: the New task sheet (its project, picked in the list) and the line it leaves after a create.
    @State private var newTaskFor: NewTaskStart?
    // kosmos#10161 review 5: the tab's line and Leave it's flight, as tested rules (Tasks.TabNotice, Tasks.LeaveFlight).
    @State private var notice = Tasks.TabNotice()
    @State private var leaving = Tasks.LeaveFlight()
    @State private var leftIds: Set<String> = []   // review 8: rows Leave it moved, released from their drawn group
    @State private var leaveAnswers = 0   // kosmos#11028 item 2: counts Leave it's answers, so the list brings its line into view
    @State private var newTaskDraft = NewTask.Draft()   // kept when the sheet closes, as the board keeps its draft
    @State private var newTaskHeld: NewTask.Held?        // words that got "could not tell", kept with the draft

    var body: some View {
        ListAndOpen(isOpen: somethingOpen, nothingOpen: "Choose a task", coversTabs: openAgent != nil) {
            Group {
                // kosmos#8054: the list is read only through a computer this phone is let into (BoardClient.refreshTasks).
                // kosmos#8055: not while a chat or a task is open on top (swapping the page closes what is open), in every
                // state in one column (Board.keepsPageUnderOpen).
                if !Board.keepsPageUnderOpen(open: openAgent != nil || openTask != nil, passing: client.phase.passing, twoPanes: twoPanes,
                                             revoked: client.phase.revoked || client.releasesHeldPage),
                   Board.showsConnectionScreen(liveOrStarting: client.phase.liveOrStarting, keepsList: client.phase.keepsList,
                                               hasList: client.tasksList != nil) {
                    BoardStates(client: client, openBoard: openBoard,
                                signedOutDetail: "Your tasks show here once you are signed in.") { EmptyView() }
                } else {
                    TasksView(read: client.tasksList, failed: client.tasksListFailed, agentName: name,
                              open: { t in openAgent = nil; openTask = TaskPageRef(project: t.projectId, number: t.number) },
                              answer: answer,
                              answerAgent: { who in answer(who: who) },
                              answersOnBoard: { who in Board.opensBoardFor(who, agents: client.agents) && client.chatURL(session: who) != nil },   // review 6: only when the tap can open it
                              refresh: { await client.refreshTasks() },
                              newTask: { picked in notice.set(nil); newTaskFor = NewTaskStart(picked: picked) },
                              leaveMissed: leaveMissed, leavingMissed: leaving.busy, leftIds: leftIds,
                              forgetLeft: { leftIds.subtract($0) }, leaveAnswers: leaveAnswers,
                              notice: notice.line, switcher: AnyView(MacSwitcher(client: client)), project: $listProject)
                }
            }
        } open: { opened }
        // kosmos#10161 review 2: as the page's tskLoad, a line from an earlier visit is not news: it goes when the person comes
        // back to the tab (a later miss can put the same task back, under a line saying it was left).
        // Review 3: only Leave it's line; "Added task N" and the other lines stay as they did before this card.
        .onAppear { notice.returned(leaving: leaving.busy, sheetOpen: newTaskFor != nil) }
        // On the tab, not its list: a fold moves the list (kosmos#9002), and would close a sheet on it.
        .sheet(item: $newTaskFor) { start in Group {
            NewTaskView(client: client, tasks: client.tasksList, picked: start.picked, draft: $newTaskDraft,
                        held: $newTaskHeld, heldFound: heldFound(in:)) { line in
                notice.set(line)
                Task { await client.refreshTasks() }
            }
        }.appTextSize() }
        // A Tasks read that shows the held task: it was made. Said as any create is (the sheet closes, the added line
        // shows), and the hold and its words go.
        .onChange(of: client.tasksList) { read in
            guard let read else { return }
            heldFound(in: read)
        }
        // Another account or Mac: its projects are not this one's, so the sheet, its draft and the added line go too.
        .onChange(of: client.chatEpoch) { _ in
            leaving.dropped(); leftIds = []   // review 4: a Leave it for the old Mac or account is not this one's; its buttons are live at once
            openAgent = nil; openTask = nil
            newTaskFor = nil; newTaskDraft = NewTask.Draft(); newTaskHeld = nil; notice.set(nil); listProject = nil
        }
        .onAppear {
            visible = true; client.show(BoardClient.tasksViewer)
            if Self.sampleNewTask && !Self.sampleNewTaskShown { Self.sampleNewTaskShown = true; newTaskFor = NewTaskStart(picked: nil) }
        }
        .onDisappear { visible = false; wasBackground = false; client.hide(BoardClient.tasksViewer) }
        .onChange(of: scenePhase) { phase in
            guard visible else { return }
            if phase == .background { wasBackground = true; client.stop() }
            else if phase == .active && wasBackground { wasBackground = false; client.start() }
        }
    }

    // The one place a held task found in a Tasks read is said, whichever read found it (the tab's own, or the sheet's
    // follow-up read, which may land after that sheet has gone): only a sheet showing the held words is closed and
    // cleared, since one with other words may be creating another task.
    private func heldFound(in read: Board.TasksRead) {
        guard let h = newTaskHeld, let number = NewTask.found(h.sent, in: read, before: h.before) else { return }
        let name = read.tasks.first { $0.number == number && $0.projectId == h.sent.project }?.projectName ?? "the project"
        if NewTask.heldBack(newTaskDraft, by: h) {
            newTaskFor = nil
            newTaskDraft = NewTask.Draft()
        }
        newTaskHeld = nil
        let line = NewTask.addedLine(number: number, projectName: name)
        notice.set(line)
        // Said aloud, as the sheet's own "made" says it: a sheet closing with nothing said reads as a failure.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { UIAccessibility.post(notification: .announcement, argument: line) }
    }

    // Screenshots only (a Debug build with KOSMOS_SAMPLE_AGENTS=1): KOSMOS_SAMPLE_NEWTASK=1 opens the New task sheet once.
    #if DEBUG
    private static let sampleNewTask = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1"
        && ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NEWTASK"] == "1"
    #else
    private static let sampleNewTask = false
    #endif
    private static var sampleNewTaskShown = false
    // tskAgentName: the roster's name for a session, else the session name itself.
    private func name(_ session: String) -> String { client.agents.first { $0.session == session }?.name ?? session }
    // kosmos#10161: Leave it, as the page's tskLeaveMissed: the answer becomes the tab's line, said aloud, and the list is
    // read again so the row leaves Needs Your Decision. Another account or Mac meanwhile: the answer is not this one's.
    private func leaveMissed(_ t: Board.TaskRow) {
        guard let flight = leaving.start() else { return }
        let epoch = client.chatEpoch
        Task {
            let sent = await client.throughMac { Tasks.leaveMissedRequest(mac: $0, project: t.projectId, number: t.number) }
            #if DEBUG
            let got = sent ?? client.sampleLeaveMissed(project: t.projectId, number: t.number)
            #else
            let got = sent
            #endif
            guard epoch == client.chatEpoch else { leaving.ended(flight); return }
            let line = Tasks.leaveMissedWords(number: t.number, status: got?.1.statusCode ?? 0, body: got?.0)
            notice.set(line, fromLeave: true); leaveAnswers += 1   // kosmos#11028: a refusal changes no row, so its line must be seen
            if got != nil { leftIds.insert(t.id) }   // reviews 8, 9: any answer (a 409 too: no longer waiting), before the read, so it moves
            UIAccessibility.post(notification: .announcement, argument: line)
            await client.refreshTasks()
            leaving.ended(flight)   // review 3: after the list is read again, so the row cannot be pressed a second time meanwhile
        }
    }
    // The agent the decision row waits on (the first named), in its native chat; one the roster does not list yet opens
    // its chat on the board instead.
    private func answer(_ t: Board.TaskRow) {
        guard let who = t.waitingOn.first?.who else { return }
        answer(who: who)
    }
    private func answer(who: String) {
        if let agent = client.agents.first(where: { $0.session == who }) { openTask = nil; openAgent = agent; return }
        if let url = client.chatURL(session: who) { openPage(url) }
    }
    // One link for both (kosmos#9002): beside the list a person can go from a task to a chat and back, so the newer one takes
    // the other's place instead of two pushes being asked for at once.
    private var somethingOpen: Binding<Bool> {
        Binding(get: { openAgent != nil || openTask != nil }, set: { if !$0 { openAgent = nil; openTask = nil } })
    }
    @ViewBuilder private var opened: some View {
        if let agent = openAgent { chat(for: agent).id(agent.session) }
        else if let ref = openTask { TaskPageView(client: client, ref: ref).id("\(ref.project)#\(ref.number)") }
    }
    private func chat(for agent: Board.Agent) -> ChatView {
        let onBoard: () -> Void = { if let url = client.chatURL(for: agent) { openPage(url) } }
        return ChatView(client: client, agent: agent, openOnBoard: onBoard)
    }
}

struct TasksView: View {
    let read: Board.TasksRead?
    let failed: Bool
    let agentName: (String) -> String      // tskAgentName
    let open: (Board.TaskRow) -> Void
    let answer: (Board.TaskRow) -> Void
    let answerAgent: (String) -> Void      // kosmos#7797 item 1: a question no task carries opens its agent's chat
    // kosmos#8957: whether Answer for this agent opens the computer's board (the agents list lacks it), so it says so.
    var answersOnBoard: (String) -> Bool = { _ in false }
    let refresh: () async -> Void
    // kosmos#7078: the New task sheet, opened with the project picked here (nil on All projects), and the line the
    // sheet leaves after a create ("Added task 12 to Launch."). Both optional, so the samples and checks need neither.
    var newTask: ((String?) -> Void)? = nil
    var leaveMissed: ((Board.TaskRow) -> Void)? = nil   // kosmos#10161: optional, so the samples and checks need none
    var leavingMissed = false   // review 1: one is in the air, so the buttons say so instead of doing nothing
    var leftIds: Set<String> = []   // review 8: rows the person left; a live read moves them to their new group
    var forgetLeft: (Set<String>) -> Void = { _ in }   // kosmos#11028 item 3: rows whose one move is done, or a layout placed
    var leaveAnswers = 0   // kosmos#11028 item 2: a new Leave it answer scrolls its line into view
    var notice: String? = nil
    // kosmos#7343: the computer switcher for the shared bar (TasksTab passes it; previews and tests need none).
    var switcher: AnyView? = nil

    @Binding var project: String?   // the picked project, TasksTab's: a fold makes this list again (kosmos#9002)
    @State private var shown: [Tasks.Section] = []
    @State private var laidOutFor: String? = "\u{0}"   // the project the layout was made for (never a real id at first)
    @State private var pulls = 0          // pulls to refresh that have been read; each lays the list out
    @State private var laidOutPulls = 0
    @State private var completedOpen = false
    @State private var sampleScrolled = false
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion   // kosmos#11028 review 1, as SignInView's

    var body: some View {
        content
            .navigationTitle("Tasks")
            // kosmos#7343 (Mona Lisa's design): the shared bar, no big title. The switcher takes the place of "All
            // projects"; choosing a project moves into the filter button, left of +, in one capsule.
            .navigationBarTitleDisplayMode(.inline)
            .kosmosSolidTopBar()   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar
            .toolbar {
                ToolbarItem(placement: .principal) { ScreenHeading(title: "Tasks") }
                KosmosBarLeading(switcher: switcher)
                ToolbarItemGroup(placement: .navigationBarTrailing) {
                    if let read, !read.tasks.isEmpty { picker }
                    // Not gated on the Tasks read: the sheet reads its own projects, so a failed list does not stop a new task.
                    if let newTask {
                        Button { newTask(project) } label: { Image(systemName: "plus").font(.body.weight(.semibold)) }
                            .accessibilityLabel("New task")
                    }
                }
            }
            .background(Palette.ground.ignoresSafeArea())
            .onAppear { completedOpen = Self.sampleCompletedOpen; layOut(listInput) }
            .onChange(of: listInput) { now in
                if now.pulls != laidOutPulls { layOut(now) } else { update(now) }   // update lays a newly picked project out
            }
    }

    @ViewBuilder private var content: some View {
        if let read {
            // The board's own empty line, as slice 1's empty state.
            if read.tasks.isEmpty && !read.rosterUnknown {
                centred(title: "No tasks yet", detail: newTask != nil ? (notice ?? "Add one with +, or ask an agent to.")
                        : "Tasks are made on your computer, or by your agents.")
            } else {
                list(read)
            }
        } else if failed {
            // A scroll view so "Pull down to try again" is true: the pull is the retry.
            GeometryReader { g in
                ScrollView {
                    centred(title: "Kosmos could not read your tasks just now.", detail: "Pull down to try again.")
                        .frame(minHeight: g.size.height)
                }
                .dotsRefresh { await refresh(); pulls &+= 1 }
            }
        } else {
            VStack(spacing: 8) {
                SweepDots(scales: false)
                Text("Reading your tasks\u{2026}").font(.footnote).foregroundColor(Palette.secondary)
            }.frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func list(_ read: Board.TasksRead) -> some View {
        let projectShown = !Tasks.leaveOutProjectLine(drawn: shown, project: project)
        return ScrollViewReader { scroller in List {
            // kosmos#7269: the count tiles, as a header with no inset, so their edges line up with the cards under them (in
            // the title's header they sat in its text inset, 20pt further in; as a row, the list clipped the outer tiles'
            // corners to the section's rounding).
            Section {
                EmptyView()
            } header: {
                TaskTiles(tiles: Tasks.tiles(shown, rosterUnknown: read.rosterUnknown))
                    .listRowInsets(EdgeInsets())
                    .padding(.top, 4)
            }
            Section {
                EmptyView()
            } header: {
                VStack(alignment: .leading, spacing: 4) {
                    // kosmos#7343: the "77 Tasks on 4 Projects" line is gone (the count tiles say it); a chosen project
                    // is named here, so the filter is never hidden.
                    if project != nil {
                        Text(Tasks.title(read, drawn: shown, project: project))
                            .font(.subheadline).foregroundColor(Palette.secondary).textCase(nil)
                    }
                    // kosmos#7078: the board's tsk-msg line after a New task, where the board puts it.
                    if let notice {
                        Text(notice).font(.footnote).foregroundColor(Palette.primary).textCase(nil)
                    }
                }
                // kosmos#11028 item 2: as the page's msg.focus(), Leave it's answer is scrolled to. Review 1: on the header
                // itself, a visible element, as Settings' targets are (this section has no rows to land on).
                .id(Self.noticeAnchor)
            }
            ForEach(shown, id: \.group.key) { s in
                if s.group.key == "closed" {
                    Section {
                        DisclosureGroup(isExpanded: $completedOpen) {
                            rows(s.rows, projectShown: projectShown)
                        } label: {
                            Text("Completed (\(s.rows.count))").font(.callout).foregroundColor(Palette.primary)
                        }
                        .accessibilityLabel("Completed, \(s.rows.count), " + (completedOpen ? "expanded" : "collapsed"))
                        .listRowBackground(Palette.card)
                        .id(Tasks.completedID)
                    }
                } else {
                    Section {
                        if s.unknown {
                            Text(Tasks.decisionUnknownLine(rows: s.rows.count + s.asking.count)).font(.footnote).foregroundColor(Palette.secondary)
                                .listRowBackground(Palette.card)
                        }
                        ForEach(s.asking) { a in askRow(a) }
                        rows(s.rows, projectShown: projectShown)
                    } header: { header(s, read: read) }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Palette.ground)
        .dotsRefresh { await refresh(); pulls &+= 1 }
        // kosmos#11028 item 2: Leave it's answer is the header line, so on a row scrolled down a refusal (closed, 404,
        // unreachable) would change nothing a sighted person can see. Its line is brought into view, as the page does: by
        // the first row (Tasks.firstDrawnID), set low so the line above it shows; the line itself when no row is drawn.
        .onChange(of: leaveAnswers) { _ in
            withAnimation(reduceMotion ? nil : .default) {
                if let first = Tasks.firstDrawnID(shown) { scroller.scrollTo(first, anchor: .bottom) } else { scroller.scrollTo(Self.noticeAnchor, anchor: .top) }
            }
        }
        // A moment after appearing: at appear the rows are not drawn yet and a scroll goes nowhere, and `shown` is
        // already set by then, so a change of it never fires either (both tried, both shot the top of the list).
        .onAppear {
            guard Self.sampleScrollToEnd, !sampleScrolled else { return }
            sampleScrolled = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                // A row inside a closed Completed is not drawn and cannot be scrolled to: then Completed itself.
                guard let last = shown.last else { return }
                let closedShut = last.group.key == "closed" && !completedOpen
                scroller.scrollTo(closedShut ? Tasks.completedID : (last.rows.last?.id ?? last.group.key), anchor: .bottom)
                // scrollTo lines the row up with the visible edge, which stops short of the bottom inset a person's
                // own scroll ends at (Mona Lisa's review: the open shot sat flush on the tab bar). Then the true end.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { Self.sampleScrollToVeryEnd() }
            }
        }
        }
    }

    static let noticeAnchor = "tasks-notice"

    // Screenshots only (a Debug build with KOSMOS_SAMPLE_AGENTS=1, as the other tabs' samples): Completed open, and the
    // list scrolled to its end, for the design review's "Completed clears the tab bar" shot. Release has neither.
    #if DEBUG
    private static let sampleCompletedOpen = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1"
        && ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_COMPLETED"] == "open"
    private static let sampleScrollToEnd = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1"
        && ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SCROLL"] == "end"
    // The list's own scroll view, at its largest offset (content height plus the bottom inset the tab bar asks for).
    private static func sampleScrollToVeryEnd() {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        func find(_ v: UIView) -> UIScrollView? {
            if let s = v as? UICollectionView, s.window != nil, !s.isHidden, s.bounds.height > 0 { return s }
            for c in v.subviews { if let s = find(c) { return s } }
            return nil
        }
        guard let s = windows.lazy.compactMap(find).first else { return }
        let end = s.contentSize.height - s.bounds.height + s.adjustedContentInset.bottom
        s.setContentOffset(CGPoint(x: 0, y: max(-s.adjustedContentInset.top, end)), animated: false)
    }
    #else
    private static let sampleCompletedOpen = false
    private static let sampleScrollToEnd = false
    private static func sampleScrollToVeryEnd() {}
    #endif

    private func header(_ s: Tasks.Section, read: Board.TasksRead) -> some View {
        let count = s.unknown ? "?" : String(s.rows.count + s.asking.count)   // kosmos#7797: the questions count too
        let token = Tasks.dotToken(s.group, count: s.rows.count + s.asking.count, rosterUnknown: read.rosterUnknown)
        // The dot is centred on the label's FIRST line at any text size (Mona Lisa's review: resting on the baseline it
        // read as a full stop): it sits in a hidden one-line text of the same font, which also gives it that line's
        // baseline, so a label wrapped at the largest sizes keeps its dot beside the first line.
        return HStack(alignment: .firstTextBaseline, spacing: 6) {
            ZStack {
                Text("Ag").hidden()
                Circle().fill(TasksPalette.dot(token)).frame(width: 8, height: 8)
            }
            .fixedSize()
            .accessibilityHidden(true)
            Text(s.group.label).foregroundColor(Palette.primary)
            // kosmos#7343 (Mona Lisa): the count as a small capsule at the right edge, aligned with the list's inset.
            Spacer(minLength: 8)
            Text(count).font(.caption.weight(.semibold)).foregroundColor(Palette.secondary)
                .padding(.horizontal, 7).frame(minHeight: 20)
                .background(Capsule().fill(Palette.card))
        }
        .font(.subheadline.weight(.semibold))
        .textCase(nil)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(s.group.label + ", " + (s.unknown ? "cannot tell" : count))
        .accessibilityAddTraits(.isHeader)
    }

    // kosmos#7797 item 1: a question no task carries. Not a task, so it opens nothing but the agent's chat: Answer.
    private func askRow(_ a: Board.Asking) -> some View {
        let title = Tasks.askTitle(a, name: agentName)
        let wait = Tasks.askWait(a, now: Date())
        return VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.body).foregroundColor(Palette.primary)
                if !wait.isEmpty { Text(wait).font(.footnote).foregroundColor(Palette.secondary) }
            }
            .accessibilityElement(children: .combine)
            .accessibilityAction(named: Text("Answer")) { answerAgent(a.who) }
            Button { answerAgent(a.who) } label: {
                answerWord("Answer", onBoard: answersOnBoard(a.who)).font(.footnote.weight(.semibold)).foregroundColor(Palette.card)
                    .padding(.horizontal, 14).padding(.vertical, 6)
                    .background(Capsule().fill(Palette.primary))
                    .frame(minHeight: 44).contentShape(Rectangle())   // review 3 of #7797: a 44pt tap area, the capsule as it was
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Answer " + agentName(a.who))   // final review: as the web's aria-label, one per agent
            .accessibilityHint(answersOnBoard(a.who) ? "" : "Opens the chat")   // kosmos#8957: the note below says it
            if answersOnBoard(a.who) { OpensOnBoardNote() }   // kosmos#8957: said in words, not only the icon
        }
        .padding(.vertical, 4)
        .listRowBackground(Palette.card)
        .listRowSeparatorTint(Palette.separator)
        .id(a.id)
    }
    // A group's rows as taskNest places them: under their parent when it is in the same group, else with a crumb.
    private func rows(_ list: [Board.TaskRow], projectShown: Bool) -> some View {
        ForEach(Tasks.nest(list), id: \.row.id) { p in row(p.row, depth: p.depth, crumb: p.crumb, projectShown: projectShown) }
    }

    private func row(_ t: Board.TaskRow, depth: Int, crumb: Bool, projectShown: Bool) -> some View {
        let line = Tasks.rowLine(t, now: Date(), name: agentName)
        let whoLeft = Tasks.whoLeftLine(t, name: agentName)   // kosmos#8137
        let newInput = Tasks.newInputLine(t, now: Date())     // kosmos#9945
        let said = Tasks.spokenLines([line, whoLeft, newInput])
        let large = typeSize >= .accessibility1
        let decision = t.state == "decision" && !t.waitingOn.isEmpty
        let act = Tasks.decisionAct(t)   // kosmos#11284
        let actSpoken = Tasks.decisionActSpoken(t, name: agentName)
        return VStack(alignment: .leading, spacing: 6) {
            Button { open(t) } label: { rowText(t, line: line, whoLeft: whoLeft, newInput: newInput, crumb: crumb, projectShown: projectShown, large: large) }
                .buttonStyle(.plain)
                .accessibilityLabel(Tasks.spoken(t, line: said, projectShown: projectShown)
                    + (crumb ? ", " + Tasks.partOf(t) : ""))
                .accessibilityHint("Opens the task")
                .modifier(AnswerAction(on: decision, word: actSpoken) { answer(t) })
                .modifier(LeaveMissedAction(on: leaveMissed != nil && !leavingMissed && Tasks.offersLeaveMissed(t)) { leaveMissed?(t) })   // review 2: not while one is in the air
            if decision {
                Button { answer(t) } label: {
                    answerWord(act, onBoard: t.waitingOn.first.map { answersOnBoard($0.who) } ?? false)
                        .font(.footnote.weight(.semibold)).foregroundColor(Palette.card)
                        .padding(.horizontal, 14).padding(.vertical, 6)
                        .background(Capsule().fill(Palette.primary))
                        .frame(minHeight: 44).contentShape(Rectangle())   // review 3 of #7797: a 44pt tap area, the capsule as it was
                }
                .buttonStyle(.plain)
                .accessibilityLabel(actSpoken)   // kosmos#8957: never the board icon's symbol name
                .accessibilityHint(t.waitingOn.first.map { answersOnBoard($0.who) } ?? false ? "" : "Opens the chat")   // the note says it
                if t.waitingOn.first.map({ answersOnBoard($0.who) }) ?? false { OpensOnBoardNote() }   // kosmos#8957
            }
            // kosmos#10161: the row's "leave it for the next run" as a button, below the row's lines and its Answer or Open (the page's
            // leaveBtn, kosmos#10153, sits inline after its sentence; a phone row has no room inline). Outlined, not filled: that one is the row's main act; this is the quieter choice.
            if let leaveMissed, Tasks.offersLeaveMissed(t) {
                Button { leaveMissed(t) } label: {
                    Text("Leave it").font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                        .padding(.horizontal, 14).padding(.vertical, 6)
                        .background(Capsule().stroke(Palette.primary, lineWidth: 1))
                        .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(leavingMissed)
                .opacity(leavingMissed ? 0.5 : 1)
                .accessibilityLabel("Leave it: task \(t.number) of \(Tasks.chain(t).joined(separator: ", ")), for its next run")   // review 4: the project's whole chain, as the page's pjChainSpoken
            }
        }
        .padding(.vertical, 4)
        .padding(.leading, CGFloat(depth) * 16)
        .listRowBackground(Palette.card)
        .listRowSeparatorTint(Palette.separator)
    }

    private func rowText(_ t: Board.TaskRow, line: String, whoLeft: String, newInput: String, crumb: Bool, projectShown: Bool, large: Bool) -> some View {
        let whole = Tasks.lineShownWhole(t)
        return VStack(alignment: .leading, spacing: 3) {
            if crumb {
                Text(Tasks.partOf(t)).font(.footnote).foregroundColor(Palette.secondary)
                    .lineLimit(large ? nil : 1)
            }
            if projectShown {
                Text(Tasks.chainText(Tasks.chain(t))).font(.footnote).foregroundColor(Palette.secondary)
                    .lineLimit(large ? nil : 1)
            }
            Text(t.sentence).font(.callout.weight(.semibold)).foregroundColor(Palette.primary)
                .lineLimit(large ? nil : 2).multilineTextAlignment(.leading)
            if !line.isEmpty {
                // kosmos#8405: a hold for you is shown whole. Its first line is the wait, so two lines cut off the suggested
                // answer after any ordinary question (seen on a simulator, 2026-11-30).
                Text(line).font(.footnote).foregroundColor(Palette.secondary)
                    .lineLimit(large || whole ? nil : 2).fixedSize(horizontal: false, vertical: whole)
                    .multilineTextAlignment(.leading)
            }
            if !whoLeft.isEmpty {
                // Its own Text, with no line limit: on the two-line one above a long built note would cut it off.
                Text(whoLeft).font(.footnote).foregroundColor(Palette.secondary)
                    .fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
            }
            if !newInput.isEmpty {
                // kosmos#9945: its own Text, in the title's ink and weight as the web row's sentence (no new colour, no
                // badge), so a built row with new input does not read like an idle one; never cut by the line above.
                Text(newInput).font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)
                    .fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    private var picker: some View {
        let projects = read.map(Tasks.pickerProjects) ?? []
        let name = project.flatMap { id in projects.first { $0.id == id }?.chain.last } ?? "All projects"
        return Menu {
            Button("All projects") { project = nil }
            ForEach(projects, id: \.id) { p in Button(Tasks.pickerWords(p)) { project = p.id } }
        } label: {
            // kosmos#7343: a filter button in the bar's capsule; filled while one project is chosen.
            Image(systemName: project == nil ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
        }
        .accessibilityLabel("Project: " + name)
    }

    private func centred(title: String, detail: String) -> some View {
        VStack(spacing: 6) {
            Text(title).font(.headline).foregroundColor(Palette.primary).multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
            Text(detail).font(.subheadline).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
        }
        .padding(.horizontal, 32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // What the list is drawn from, in one value handed to onChange's closure: on iOS 16's onChange the closure that runs can
    // belong to the view from before the change, whose own `read` is the old list. After a Leave it that kept the row and its
    // button where they were (kosmos#10161).
    private struct ListInput: Equatable {
        let read: Board.TasksRead?
        let leftIds: Set<String>
        let leaving: Bool
        let project: String?
        let pulls: Int
    }
    private var listInput: ListInput { ListInput(read: read, leftIds: leftIds, leaving: leavingMissed, project: project, pulls: pulls) }

    // Laid out afresh (appearing, a pull, another project): each row in its own group.
    private func layOut(_ now: ListInput) {
        laidOutPulls = now.pulls
        guard let read = now.read else { shown = []; return }
        if let p = project, !Tasks.pickerProjects(read).contains(where: { $0.id == p }) { project = nil }
        shown = Tasks.sections(read, project: project)
        laidOutFor = project
        forgetSettled(now, laidOut: true)
    }
    // A live read: rows change in place and keep their group until the next layout (slice 1's rule).
    // A read that is gone (another Mac, signed out) carries nothing over: the next one is laid out afresh, All projects.
    // A project that left the read (deleted, emptied) goes back to All projects rather than an empty list.
    private func update(_ now: ListInput) {
        guard let read = now.read else { laidOutFor = "\u{0}"; project = nil; shown = []; return }
        if let p = project, !Tasks.pickerProjects(read).contains(where: { $0.id == p }) { project = nil; layOut(now); return }
        if laidOutFor != project || shown.isEmpty { layOut(now); return }
        shown = Tasks.keepingPlaces(shown, with: read, project: project, released: now.leftIds)
        forgetSettled(now, laidOut: false)
    }
    // kosmos#11028 item 3: hands back the left rows that no longer wait for a move (Tasks.stillLeft), so none stays released.
    private func forgetSettled(_ now: ListInput, laidOut: Bool) {
        let done = Tasks.settled(now.leftIds, drawn: shown, laidOut: laidOut, leaving: now.leaving)
        if !done.isEmpty { forgetLeft(done) }
    }
}

// kosmos#8957: the button's word ("Answer" or "Open"), with the board icon when it opens the computer's board.
private func answerWord(_ word: String, onBoard: Bool) -> Text {
    onBoard ? Text(word) + Text(" ") + Text(Image(systemName: Board.boardIcon)) : Text(word)
}

// kosmos#10161 review 1: Leave it as a VoiceOver action on the row too, beside Answer or Open, so it is reached from the row.
private struct LeaveMissedAction: ViewModifier {
    let on: Bool
    let run: () -> Void
    @ViewBuilder func body(content: Content) -> some View {
        if on { content.accessibilityAction(named: Text("Leave it for the next run"), run) } else { content }
    }
}
// A decision row's button, also as a custom accessibility action (the spec), only on a row that has one.
private struct AnswerAction: ViewModifier {
    let on: Bool
    let word: String
    let run: () -> Void
    @ViewBuilder func body(content: Content) -> some View {
        if on { content.accessibilityAction(named: Text(word), run) } else { content }
    }
}

// kosmos#7269 (Josh, 2026-10-26: "a row of tiles with counts at the top", "nice and clean"): four counts in one row, each
// a quiet card with its number over its word, the board's tile (.tsk-tile: surface, rule border, 12pt corners) at phone
// size. Needs you turns red only with something in it, as the board's decision tile does; "?" when the agents could not
// be read. Not buttons: they do not filter (yet), so they do not look pressable. Two rows of two at the largest text.
struct TaskTiles: View {
    let tiles: [Tasks.Tile]
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        let cols = typeSize.isAccessibilitySize ? 2 : 4
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: cols), spacing: 8) {
            ForEach(tiles, id: \.key) { t in tile(t) }
        }
        .textCase(nil)
    }
    private func tile(_ t: Tasks.Tile) -> some View {
        let alarm = t.key == "decision" && (t.count ?? 0) > 0
        let ink = alarm ? TasksPalette.dot("--tsk-decision") : Palette.primary
        return VStack(alignment: .leading, spacing: 2) {
            Text(t.count.map(String.init) ?? "?")
                .font(.title2.weight(.semibold)).monospacedDigit().foregroundColor(ink)
                .lineLimit(1).minimumScaleFactor(0.6)
            Text(t.label)
                .font(.caption.weight(.semibold)).foregroundColor(alarm ? ink : Palette.secondary)
                .lineLimit(2).minimumScaleFactor(0.85)
        }
        .frame(maxWidth: .infinity, minHeight: 58, alignment: .topLeading)
        .padding(.horizontal, 10).padding(.vertical, 9)
        .background(RoundedRectangle(cornerRadius: 12).fill(Palette.card))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(alarm ? ink.opacity(0.45) : Palette.separator, lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(t.label + ", " + (t.count.map(String.init) ?? "cannot tell"))
    }
}

// The group dots, the board's own colours (#panel-tasks --tsk-*), resolved from web/index.html in each theme by a
// headless browser on 2026-10-24 (light, dark). A board change to these is a change here too.
enum TasksPalette {
    static func dot(_ token: String) -> Color {
        switch token {
        case "--tsk-decision": return Palette.pair(0xb3261e, 0xff6b5e)
        case "--tsk-working": return Palette.pair(0x1f7a4d, 0x4ade80)
        case "--tsk-assigned": return Palette.pair(0xb88920, 0xb88920)
        case "--tsk-built": return Palette.pair(0x0a58d8, 0x5aa2ff)
        case "--tsk-scheduled": return Palette.pair(0x396053, 0x83c19f)
        case "--tsk-closed": return Palette.pair(0x8f9193, 0x707378)
        default: return Palette.pair(0x4a4f57, 0xa9adb3)   // --tsk-nobody and --tsk-held
        }
    }
}

// kosmos#7078: one opening of the New task sheet, with the project the Tasks list had picked.
struct NewTaskStart: Identifiable {
    let id = UUID()
    let picked: String?
}
