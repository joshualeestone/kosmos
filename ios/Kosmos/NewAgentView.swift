import PhotosUI
import SwiftUI

// kosmos#7488: + on Agents opens this full-height sheet, Mona Lisa's phone design of the desktop's New Agent (#4554):
// What would you like to create? -> What should this agent do? -> Set up your agent -> Making it -> Say hello. Cancel is
// top left on the first screen, Back on the others, and each screen's one action is a full-width button pinned at the
// bottom. The lists come from the board (NewAgent.rolesRequest); the request is the desktop's (NewAgent.createRequest).
// Team is native too (NewTeam): a ready-made team, its project and model, then each member made, the lead first.
struct NewAgentView: View {
    @ObservedObject var client: BoardClient
    let opened: (_ session: String, _ shownAs: String) -> Void   // Say hello: the new agent's chat (a team's lead)
    // The projects a new agent was put on, told by the app once the board sees it, so leaving this sheet early loses none.
    // A made agent's projects to tell and picture to set, both done by the app once the board sees the agent, so
    // leaving this sheet early loses neither.
    let afterMade: (_ session: String, _ projects: [String], _ picture: AgentPicture.Pending) -> Void
    // A team run outlives this sheet; held by the app so a sheet opened meanwhile does not start the same team again.
    @Binding var teamBusy: Bool
    @Environment(\.dismiss) private var dismiss

    enum Step: Hashable { case role, otherRoles, setup, made, team, teamMade, marketCategory(String), marketAgent(String), marketImport }
    @State private var path: [Step] = []
    @State private var draft = NewAgent.Draft()
    @State private var catalogue: NewAgent.Catalogue?
    @State private var loading = false
    @State private var loadFailed = false
    @State private var sending = false
    @State private var message: String?
    /// kosmos#8791: a step-up refusal offers a fresh sign-in (FreshSignInCenter) for the single create or the team run,
    /// which is tried once more after it, once the board is connected again. A refusal after one says so (no loop).
    @EnvironmentObject private var fresh: FreshSignInCenter
    private enum FreshFor: Equatable { case single, team }
    @State private var freshOffer: FreshFor?
    @State private var freshWaiting: FreshFor?     // signed in again: tried once the board is live again
    @State private var freshTried = false
    @State private var freshWhy: String?
    @State private var freshTakenAtStart = 0        // fresh.taken when this sheet's fresh sign-in opened
    @State private var freshStartedUnder: String?   // the session held then: the retry waits for a board let in under another
    @State private var freshMac: String?            // review 3: the computer that refused; the retry goes only there
    @State private var freshForm: NewAgent.Draft?   // review 3: the form as refused; an edited one is not sent unseen
    @State private var freshNames: [String: String] = [:]
    @State private var made: (session: String, shownAs: String)?
    @State private var seen = false
    @State private var timedOut = false          // 30 s and the board still cannot see it (the desktop's "has not come up")
    @State private var madeWarnings: [String] = []      // what the single agent did not get (NewAgent.madeWarnings)
    @State private var memberWarnings: [String: [String]] = [:]   // the same, per team member
    @State private var helloTimer: Task<Void, Never>?   // started by the create, not by the screen, so a redraw cannot restart it
    @State private var leadTimedOut = false             // the team's lead made, and 30 s on the board still cannot see it
    @State private var leadTimer: Task<Void, Never>?
    @State private var unsureName: String?              // a create with no answer under this name: not sent again as it is
    @State private var lastLabel = ""     // the role title the Role field was last filled with (still untouched if equal)
    // The Team path (NewTeam).
    @State private var teams: [NewTeam.Team]?
    @State private var teamsFailed = false
    @State private var teamKey: String?
    @State private var detail: NewTeam.Detail?
    @State private var detailFailed = false
    @State private var names: [String: String] = [:]
    @State private var projects: [Board.ProjectRow] = []
    @State private var projectChoice: NewTeam.ProjectChoice = .new
    @State private var newProjectName = ""
    @State private var madeProject: String?      // the project this team's run made, kept for a Try again
    @State private var teamStarted = false       // the desktop's TC.started: the names were checked and making began
    @State private var states: [String: NewTeam.State] = [:]
    @State private var teamRunning = false
    @State private var teamMessage: String?
    @State private var maybeMade: [String: String] = [:]   // slot: the session a create with no answer may have made
    @State private var loadingTeams = false
    @State private var gone = false
    @State private var photoPick: PhotosPickerItem?
    @FocusState private var nameFocus: String?       // the team member whose name has the cursor
    @State private var markImage: UIImage?           // the mark for markName, drawn once per name, not per redraw
    @State private var markName = ""
    @State private var photoLoad = 0                 // the newest pick: an older one finishing late is not used
    @State private var photoImage: UIImage?          // the chosen picture, decoded once
    @State private var photoLoading = false          // a pick still being fitted: Create waits, or it would go without it
    @State private var photoMessage: String?         // why a pick could not be used, said beside the picture
    @State private var markTask: Task<Void, Never>?
    #if DEBUG
    @State private var sampleBottom = false          // design shots: the team screen scrolled to its foot
    @State private var sampleModelTop = false        // kosmos#7502 design shots: the team's Model group at the top
    #endif
    @State private var projectUnsure = false         // a new project's create got no answer: look before making another
    @State private var teamProject: String?            // the project this run's members go on, for a member adopted later
    @State private var checkedNames: [String: String] = [:]   // the names the board checked free, by slot
    // kosmos#7502: the provider, account and model choice (NewAgentPicker), from the board's reads.
    @State private var pickAccounts = NewAgentPicker.Accounts()
    @State private var pickReady = NewAgentPicker.Readiness()
    @State private var provider: NewAgentPicker.Provider = .anthropic
    @State private var providerTouched = false        // the desktop's CREATE_PROVIDER_TOUCHED: a pick, not the default
    @State private var importPick = NewAgentPicker.ImportPick()   // kosmos#11584: whether that pick is an imported file's
    // Review 1: the account chosen per provider, and the OpenAI model chosen per account, so a change of either never
    // carries a pick made for another (the desktop repaints to "Let OpenAI choose" on an account change), and a pick
    // still offered survives a later read or a visit to another step (tcApplyLateAccounts keeps it).
    @State private var accountFor: [NewAgentPicker.Provider: String] = [:]
    @State private var openaiModelsFor: [String: NewAgentPicker.OpenaiModels] = [:]   // by account dir, as read
    @State private var openaiModelFor: [String: String] = [:]                        // by account dir; "" is Let OpenAI choose
    @State private var openaiRead = 0                 // the newest models read: an older one landing late is dropped
    @State private var openaiReading: String?         // review 3: the account whose list is being read now
    @State private var pickGoneWhy: String?           // a pick the menu no longer allows, put back and said
    @State private var accountsSettled = false
    @State private var pickerOnTeam = false            // review 8: which screen's .task last read the picker        // review 1: /api/accounts answered or failed, or 5 s went by
    // Review 1: the team's choice as its first run made members on it (the desktop's TC.model); Try again uses it.
    @State private var teamChoice: (provider: NewAgentPicker.Provider, account: String, model: String)?
    // kosmos#11471: the marketplace, when the board's switch is on (Market). false until the board answers; the sheet
    // shows the old chooser for good when the switch is off or the board does not know the route.
    @State private var marketOn = false                // the switch said on: the store is the first screen, for good
    @State private var marketSettled = false          // the switch answered (or 4 s went by): no more waiting to choose
    @State private var marketFailed = false           // the store's layout or list could not be read: Try again
    @State private var fromImport = false             // Set up was filled from an imported file (useImported)
    @State private var marketLayout: Market.Layout?
    @State private var marketItems: [Market.Item] = []
    @State private var marketSide: Market.Side = .teams
    @StateObject private var marketArt = MarketArtStore()
    @State private var fromMarket = false             // the team screen opened on one chosen team: its list is not shown

    var body: some View {
        NavigationStack(path: $path) {
            rootScreen
                // Inline always, drawn in ink by marketBarTitle (Mona Lisa m16932, m17015).
                .marketBarTitle(marketShown ? Market.Words.title : "")
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
                .navigationDestination(for: Step.self) { step in
                    switch step {
                    case .role: roleScreen
                    case .otherRoles: otherRolesScreen
                    case .setup: setupScreen
                    case .made: madeScreen.navigationBarTitleDisplayMode(.inline)
                    case .team: teamScreen
                    case .teamMade: teamMadeScreen
                    case .marketCategory(let id): marketCategoryScreen(id)
                    case .marketAgent(let key): marketAgentScreen(key)
                    case .marketImport: MarketImportView(client: client, imported: useImported)
                    }
                }
        }
        // The app's ink, as the tabs have it: this sheet is shown above them, so it does not inherit their tint.
        .tint(Palette.primary)
        .textCase(nil)   // the desktop's sentences as headers, not capitals
        .interactiveDismissDisabled(sending || (made != nil && !seen && !timedOut) || teamRunning)
        .onChange(of: client.agents) { rows in agentsChanged(rows) }
        // kosmos#8791: the fresh sign-in shows over this sheet (a cover from the root cannot show above a sheet).
        .fullScreenCover(isPresented: Binding(get: { fresh.model != nil && fresh.place == .newAgent }, set: { if !$0, fresh.model != nil { fresh.end() } })) { Group {
            // Review 1: the web page's steps cannot run over this sheet, so it closes and says why.
            if let m = fresh.model { SignInView(model: m, notNow: { fresh.end() }).tint(Palette.primary) }
        }.appTextSize() }
        .onChange(of: fresh.taken) { _ in retryAfterFresh() }
        .onChange(of: client.admissions) { _ in retryAfterFresh() }
        // Not now (or a fresh sign-in that finished without a session): the offer stays; nothing is waiting.
        .onChange(of: fresh.model == nil) { closed in if closed && fresh.taken == freshTakenAtStart { freshWaiting = nil } }
        // As the desktop's refillDetails: another role starts from the mark again, not a photo chosen for the last one.
        // Here, on the sheet, because the role is changed on a screen before Set up.
        .onChange(of: draft.roleKey) { _ in
            photoLoad += 1; photoLoading = false   // a photo still being fitted was for the last role
            draft.photo = nil; photoImage = nil; photoMessage = nil; markName = ""; markImage = nil
            redrawMark()
        }
        // A team run is not cancelled: the person asked for the whole team, so it finishes off screen (the lock closes
        // this sheet), and its project tells go through the app. Only the timers stop.
        .onDisappear { helloTimer?.cancel(); leadTimer?.cancel(); gone = true }
        .onAppear { gone = false }
        .task {
            #if DEBUG
            if showSample() { marketSettled = true; return }
            #endif
            async let market: Void = loadMarket()
            await loadCatalogue()
            await market
        }
    }

    #if DEBUG
    // Design shots only: KOSMOS_SAMPLE_NEWAGENT=kind|role|own|setup|swarm|made|notup|team|teambottom|teammade opens that screen on a sample catalogue,
    // since a simulator run has no board to read the roles from.
    private func showSample() -> Bool {
        // kosmos#8954: KOSMOS_SAMPLE_FIRSTAGENT=native opens here from the empty Agents tab's tap, on its first screen.
        let named = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NEWAGENT"].flatMap { $0.isEmpty ? nil : $0 }
        guard let at = named ?? (NewAgentPicker.sampleFirstAgent == "native" ? "kind" : nil) else { return false }
        if at.hasPrefix("market") { return showMarketSample(at) }
        let json = #"""
        {"models":[{"key":"opus","provider":"anthropic","label":"Claude Opus","default":false},{"key":"sonnet","provider":"anthropic","label":"Claude Sonnet","default":true}],
         "own":{"key":"own","instructions":"You are **{{NAME}}**, an assistant.\n\nYou take on what they hand you and work it through to something they can use."},
         "roles":[{"key":"pm","label":"Project Manager","blurb":"Breaks down work, assigns tasks, and briefs your other agents","group":"Running the work"},
                  {"key":"writer","label":"Writer","blurb":"Drafts posts, pages and emails","group":"Words"},
                  {"key":"editor","label":"Editor","blurb":"Tightens and checks what others wrote","group":"Words"},
                  {"key":"researcher","label":"Researcher","blurb":"Finds and sums up what is known","group":"Finding things out"}]}
        """#
        guard let c = NewAgent.parseCatalogue(Data(json.utf8), swarms: true) else { return false }
        catalogue = c
        draft.model = c.defaultModel?.key ?? ""
        switch at {
        case "role": draft.roleKey = "pm"; path = [.role]
        case "own": draft.roleKey = "own"; draft.ownWords = NewAgent.ownExample(c); path = [.role]
        case "setup", "setupbottom": sampleBottom = at == "setupbottom"; draft.roleKey = "pm"; draft.name = "Ada"; draft.label = "Project Manager"; lastLabel = draft.label; path = [.role, .setup]
        case "swarm": draft.kind = .swarm; draft.roleKey = "researcher"; draft.name = "Finch"; draft.label = "Researcher"; lastLabel = draft.label; path = [.role, .setup]
        case "made": draft.name = "Ada"; made = ("ada", "Ada"); seen = true; path = [.role, .setup, .made]
        case "notup": draft.name = "Ada"; made = ("ada", "Ada"); timedOut = true; path = [.role, .setup, .made]
        case "team", "teammade", "teambottom", "teammodel":
            sampleBottom = at == "teambottom" || at == "teammodel"
            sampleModelTop = at == "teammodel"
            teams = NewTeam.parseTeams(Data(#"{"teams":[{"key":"marketing","label":"Marketing","blurb":"Plans and runs your campaigns","count":3},{"key":"support","label":"Customer Support","blurb":"Answers your customers","count":3}]}"#.utf8))
            detail = NewTeam.parseDetail(Data(#"{"team":{"key":"marketing","label":"Marketing","purpose":"A lead who plans the campaigns, and two who make them.","project":{"name":"Marketing"},"lead":"head"},"members":[{"slot":"head","title":"Head of Marketing","name":"Maya","reportsTo":null},{"slot":"writer","title":"Copywriter","name":"Wes","reportsTo":"lead"},{"slot":"social","title":"Social Media Manager","name":"Sol","reportsTo":"lead"}]}"#.utf8))
            teamKey = "marketing"
            names = ["head": "Maya", "writer": "Wes", "social": "Sol"]
            newProjectName = "Marketing"
            if at == "teammade" {
                states = ["head": .made(session: "maya", shownAs: "Maya"), "writer": .making, "social": .waiting]
                path = [.team, .teamMade]
            } else { path = [.team] }
        default: break
        }
        return true
    }
    #endif

    // MARK: 1. What would you like to create?

    private var kinds: [NewAgent.Kind] { client.swarmsOn || catalogue?.swarms == true ? [.single, .team, .swarm] : [.single, .team] }

    private var kindScreen: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(NewAgent.Words.kindTitle).font(.title2.weight(.semibold)).foregroundColor(Palette.primary)
                    .padding(.bottom, 4).accessibilityAddTraits(.isHeader)
                ForEach(kinds) { kind in
                    Button { choose(kind) } label: { KindCard(kind: kind) }
                        .buttonStyle(.plain)
                }
            }
            .padding(16)
        }
        .background(Palette.ground.ignoresSafeArea())
    }

    private func choose(_ kind: NewAgent.Kind) {
        fromMarket = false
        // kosmos#11471: an imported file's words are not a hand-built agent's or a swarm's.
        dropImported()
        if kind == .team {
            draft.kind = .single   // a team is never a swarm; only its model is read from the draft
            // kosmos#11471: a single agent the store opened here is not a team to build; Build my own team starts on the list.
            if !teamLocked, madeProject == nil, marketItems.contains(where: { $0.key == teamKey && $0.kind == .single }) {
                teamKey = nil; detail = nil
            }
            path = [.team]
            if teams == nil { Task { await loadTeams() } }
            return
        }
        if draft.kind != kind {
            draft.kind = kind
            // Josh: a recommended Project Manager makes no sense for a swarm, so a swarm starts with nothing picked.
            if kind == .swarm, draft.roleKey == catalogue?.recommended?.key { draft.roleKey = nil }
        }
        if draft.roleKey == nil, kind == .single { draft.roleKey = catalogue?.recommended?.key }
        path = [.role]
    }

    // MARK: 2. What should this agent do?

    private var roleScreen: some View {
        List {
            Section {
                Text(NewAgent.Words.roleHint).font(.subheadline).foregroundColor(Palette.secondary)
                    .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 4, trailing: 4))
            }
            if let c = catalogue {
                Section {
                    if draft.kind != .swarm, let rec = c.recommended {
                        pickRow(title: rec.label, line: nil, picked: draft.roleKey == rec.key) { draft.roleKey = rec.key }
                    }
                    let other = otherPicked(c)
                    NavigationLink(value: Step.otherRoles) {
                        pickLabel(title: NewAgent.Words.pickAnother, line: other?.label, picked: other != nil)
                    }
                    .accessibilityAddTraits(other != nil ? [.isSelected] : [])
                    if let caution = NewAgent.caution(other, kind: draft.kind) {
                        Text(caution).font(.footnote).foregroundColor(Palette.askedWord)
                    }
                    if c.own != nil {
                        pickRow(title: NewAgent.Words.ownName, line: NewAgent.Words.ownLine, picked: draft.roleKey == "own") {
                            draft.roleKey = "own"
                            if NewProject.trimmed(draft.ownWords).isEmpty { draft.ownWords = NewAgent.ownExample(c) }
                        }
                        if NewAgent.ownShort(draft, c) {
                            // kosmos#10851: one short box for the job, as the desktop (#10833); the board adds the rest.
                            VStack(alignment: .leading, spacing: 6) {
                                Text(NewAgent.Words.jobLabel).font(.subheadline.weight(.semibold))
                                Text(NewAgent.Words.jobHint).font(.footnote).foregroundColor(Palette.secondary)
                                ZStack(alignment: .topLeading) {
                                    if draft.jobWords.isEmpty {
                                        Text(NewAgent.Words.jobPlaceholder).font(.body).foregroundColor(Palette.secondary)
                                            .padding(.top, 8).padding(.leading, 5).allowsHitTesting(false).accessibilityHidden(true)
                                    }
                                    TextEditor(text: $draft.jobWords)
                                        .frame(minHeight: 110)
                                        .accessibilityLabel(NewAgent.Words.jobLabel)
                                        .accessibilityHint(NewAgent.Words.jobHint)
                                        .accessibilityIdentifier("newagent-job")
                                }
                                Text(NewAgent.Words.jobAdds).font(.footnote).foregroundColor(Palette.secondary)
                                Button(NewAgent.Words.seeFull) { NewAgent.openFull(&draft, c) }
                                    .buttonStyle(.borderless)   // review 1: only the link opens it, not a tap anywhere in the row
                                    .font(.footnote)
                                    .accessibilityIdentifier("newagent-job-full")
                            }
                        } else if draft.roleKey == "own" {
                            VStack(alignment: .leading, spacing: 6) {
                                Text(NewAgent.Words.ownFull).font(.footnote).foregroundColor(Palette.secondary)
                                TextEditor(text: $draft.ownWords)
                                    .frame(minHeight: 160)
                                    .accessibilityLabel(NewAgent.Words.ownLine)
                            }
                        }
                    }
                }
            } else {
                Section { loadingRow }
            }
        }
        .navigationTitle(NewAgent.Words.roleTitle)
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            pinned(NewAgent.Words.continueWord, enabled: catalogue.map { NewAgent.canContinueRole(draft, $0) } ?? false) {
                fillLabel()
                path.append(.setup)
            }
        }
    }

    private func otherPicked(_ c: NewAgent.Catalogue) -> NewAgent.Role? {
        guard let key = draft.roleKey, key != "own" else { return nil }
        if draft.kind != .swarm, key == c.recommended?.key { return nil }
        return c.role(key)
    }

    // The Role field starts as the picked role's title, and follows a new pick until the person has typed their own.
    private func fillLabel() {
        guard let c = catalogue, let role = c.role(draft.roleKey) else { return }
        let title = role.key == "own" ? "" : role.label
        if draft.label.isEmpty || draft.label == lastLabel { draft.label = title; lastLabel = title }
    }

    private var otherRolesScreen: some View {
        List {
            if let c = catalogue {
                ForEach(c.groups, id: \.name) { group in
                    Section(group.name) {
                        ForEach(group.roles.filter { draft.kind == .swarm || $0.key != c.recommended?.key }) { role in
                            pickRow(title: role.label, line: role.blurb.isEmpty ? nil : role.blurb, picked: draft.roleKey == role.key) {
                                draft.roleKey = role.key
                                path.removeLast()
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle(NewAgent.Words.pickAnother)
        .navigationBarTitleDisplayMode(.inline)
    }

    // MARK: 2b. Create a Team of Agents

    /// kosmos#11471: the item the store opened on the team screen, if it did.
    private var marketTeamItem: Market.Item? { fromMarket ? marketItems.first(where: { $0.key == teamKey }) : nil }
    /// Mona Lisa (m16875): one single agent is titled by its own name, as the desktop titles it, never "Create a Team of
    /// Agents"; a team keeps the title and its hint.
    private var marketSingle: Market.Item? { marketTeamItem.flatMap { $0.kind == .single ? $0 : nil } }
    private var teamTitle: String { marketSingle.map(Market.name) ?? NewTeam.Words.title }

    private var teamScreen: some View {
        ScrollViewReader { proxy in
        Form {
            Section {
                if marketSingle == nil {
                    Text(NewTeam.Words.hint).font(.subheadline).foregroundColor(Palette.secondary)
                        .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 4, trailing: 4))
                }
                // kosmos#11471: a team has no page of its own on the phone, so the desktop's "Comes with Kosmos+" tag is
                // said here, where the store opened it.
                if marketTeamItem?.plus == true {
                    Text(Market.Words.plus).font(.footnote.weight(.semibold)).foregroundColor(Palette.secondary)
                        .listRowBackground(Color.clear).listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 4, trailing: 4))
                        .accessibilityIdentifier("market-plus")
                }
            }
            if !fromMarket { Section(NewTeam.Words.pick) {
                if let teams {
                    if teams.isEmpty { Text(NewTeam.Words.none).foregroundColor(Palette.secondary) }
                    ForEach(teams) { t in
                        pickRow(title: t.label, line: t.blurb.isEmpty ? nil : t.blurb, picked: teamKey == t.key) {
                            guard !teamLocked, madeProject == nil, teamKey != t.key else { return }
                            teamKey = t.key
                            Task { await loadDetail(t.key) }
                        }
                    }
                } else if teamsFailed {
                    HStack { Text(NewTeam.Words.teamsUnread).foregroundColor(Palette.secondary); Spacer()
                        Button(NewTeam.Words.tryAgain) { Task { await loadTeams() } } }
                } else {
                    HStack { Spacer(); SweepDots(label: "Loading", scales: false); Spacer() }
                }
            } }
            if let detail, detail.key == teamKey {
                Section {
                    if !detail.purpose.isEmpty { Text(detail.purpose).font(.footnote).foregroundColor(Palette.secondary) }
                    if let caution = detail.caution { Text(caution).font(.footnote).foregroundColor(Palette.askedWord) }
                    ForEach(detail.members) { m in
                        nameField(m, editable: !teamLocked,
                                  line: NewTeam.Words.reportsTo(m.title, m.isLead ? NewAgent.Words.you : leadName(detail)))
                            .disabled(teamLocked)
                    }
                } header: { Text(detail.label) }
                Section(NewTeam.Words.project) {
                    Picker(NewTeam.Words.project, selection: $projectChoice) {
                        Text(NewTeam.Words.newProject(newProjectName)).tag(NewTeam.ProjectChoice.new)
                        Text(NewTeam.Words.noProject).tag(NewTeam.ProjectChoice.none)
                        ForEach(projects.filter { !$0.archived }) { p in Text(p.name).tag(NewTeam.ProjectChoice.existing(p.id)) }
                    }
                    .labelsHidden()
                    .disabled(teamLocked || madeProject != nil)   // a made project is the team's; it is not left empty
                }
                // kosmos#7502: the same choice for the whole team (the desktop's tc-provider, tc-account, tc-model).
                modelChoice(soft: NewTeam.Words.modelSoft, locked: teamChoiceFixed)
                    .id("teamModel")
                if catalogue == nil { Section { loadingRow } }   // the models come with the roles: Try again is here too
            } else if teamKey != nil {
                Section {
                    if detailFailed {
                        HStack { Text(NewTeam.Words.teamsUnread).foregroundColor(Palette.secondary); Spacer()
                            Button(NewTeam.Words.tryAgain) { if let k = teamKey { Task { await loadDetail(k) } } } }
                    } else { HStack { Spacer(); SweepDots(label: "Loading", scales: false); Spacer() } }
                }
            }
            if let teamMessage {
                Section { Text(teamMessage).foregroundColor(Palette.dangerWord) }
            }
            if teamBusy && !teamRunning {
                Section { Text(NewTeam.Words.stillMaking).foregroundColor(Palette.secondary) }
            }
        }
        #if DEBUG
        // Design shots only: the sample's team screen scrolled to its foot (Project and Model).
        .onAppear { if sampleBottom { DispatchQueue.main.asyncAfter(deadline: .now() + (sampleModelTop ? 1.5 : 0.6)) { proxy.scrollTo("teamModel", anchor: sampleModelTop ? .top : .bottom) } } }
        #endif
        }
        .navigationTitle(teamTitle)
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(teamRunning)
        .safeAreaInset(edge: .bottom) {
            let n = detail?.members.count ?? 0
            let named = detail.map { $0.key == teamKey && $0.members.allSatisfy { !NewProject.trimmed(names[$0.slot] ?? "").isEmpty } } ?? false
            pinned(n > 0 ? NewTeam.Words.create(n) : NewAgent.Words.create, enabled: !teamRunning && !teamBusy && n > 0 && named && pickerReady,
                   busy: teamRunning || teamBusy) {
                runTeam()
            }
        }
        .task { await loadPicker(team: true) }   // kosmos#7502: the team's provider and account menus read as the create form's
    }

    private func loadTeams() async {
        guard !loadingTeams else { return }
        loadingTeams = true
        defer { loadingTeams = false }
        teamsFailed = false
        let got = await client.throughMac { NewTeam.teamsRequest(mac: $0) }
        if let got, (200...299).contains(got.1.statusCode), let list = NewTeam.parseTeams(got.0) { teams = list } else { teamsFailed = true }
        // The project menu's existing projects, and the names a new one must not take. A team opened before they
        // arrived has its new project's name worked out again.
        let pj = await client.throughMac { Board.projectsRequest(mac: $0) }
        if let pj, (200...299).contains(pj.1.statusCode), let list = Board.parseProjects(pj.0) {
            projects = list.projects
            if let detail, !teamStarted, madeProject == nil { newProjectName = NewTeam.newProjectName(detail, taken: projects.map(\.name)) }
        }
    }

    // The desktop locks the team's choices from the click on (its review 27); a member that failed is renamed on the
    // Made screen instead.
    private var teamLocked: Bool { teamRunning || teamStarted }
    // kosmos#7502 review 7: the provider, account and model are fixed only while a run is going or once a member exists
    // (the desktop's tcChoiceFixed: busy, running, or tcMemberExists). A lead refused for the choice leaves it open, so
    // the person can change it and try again; the names stay as teamLocked keeps them.
    private var teamChoiceFixed: Bool { teamRunning || teamMemberExists }
    // A member made, or one whose create got no answer and may have been (the desktop's tcMemberExists).
    private var teamMemberExists: Bool { (detail?.members.contains { isMade($0.slot) } ?? false) || !maybeMade.isEmpty }

    // Mona Lisa (build 14): a name that can be changed looks it, with a pencil while it can.
    // The name field takes its own taps; the pencil, beside it, puts the cursor in the name too.
    // Mona Lisa (build 15): the name and its line below it stay together, and the pencil is centred on the whole row.
    private func nameField(_ m: NewTeam.Member, editable: Bool = true, line: String? = nil) -> some View {
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 4) {
                TextField(m.title, text: Binding(get: { names[m.slot] ?? "" }, set: { names[m.slot] = $0 }))
                    .textInputAutocapitalization(.words)
                    .focused($nameFocus, equals: m.slot)
                    .accessibilityLabel(m.title + ", " + NewAgent.Words.name)
                if let line { Text(line).font(.footnote).foregroundColor(Palette.secondary) }
            }
            if editable {
                Image(systemName: "pencil").foregroundColor(Palette.secondary).accessibilityHidden(true)
                    .frame(minWidth: 44, minHeight: 44)   // a tap target, not just the glyph
                    .contentShape(Rectangle())
                    .onTapGesture { nameFocus = m.slot }
            }
        }
    }

    private func leadName(_ d: NewTeam.Detail) -> String {
        guard let lead = d.members.first(where: \.isLead) else { return "" }
        let typed = NewProject.trimmed(names[lead.slot] ?? "")
        return typed.isEmpty ? lead.title : typed
    }

    private func loadDetail(_ key: String) async {
        detailFailed = false
        detail = nil
        teamMessage = nil
        let got: (Data, HTTPURLResponse)?
        #if DEBUG
        // kosmos#11584 design shots: the sample store (KOSMOS_SAMPLE_NEWAGENT=market...) has no board, so any team picked
        // there opens on this one sample team (only its key is the picked one's), and the team screen draws its provider
        // row.
        if (ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NEWAGENT"] ?? "").hasPrefix("market"),
           let ok = HTTPURLResponse(url: URL(string: "http://sample")!, statusCode: 200, httpVersion: nil, headerFields: nil),
           let body = try? JSONSerialization.data(withJSONObject: [
               "team": ["key": key, "label": "Month-End Close", "purpose": "A lead who closes the books, and one who reconciles them.",
                        "project": ["name": "Month-End Close"], "lead": "lead"] as [String: Any],
               "members": [["slot": "lead", "title": "Controller", "name": "Cora", "reportsTo": NSNull()],
                           ["slot": "rec", "title": "Reconciler", "name": "Reid", "reportsTo": "lead"]]]) {
            got = (body, ok)
        } else {
            got = await client.throughMac { NewTeam.detailRequest(mac: $0, key: key) }
        }
        #else
        got = await client.throughMac { NewTeam.detailRequest(mac: $0, key: key) }
        #endif
        guard teamKey == key else { return }   // another team picked meanwhile
        if let got, (200...299).contains(got.1.statusCode), let d = NewTeam.parseDetail(got.0) {
            detail = d
            names = Dictionary(d.members.map { ($0.slot, $0.name) }, uniquingKeysWith: { first, _ in first })
            newProjectName = NewTeam.newProjectName(d, taken: projects.map(\.name))
            projectChoice = .new
            madeProject = nil
            teamStarted = false
            teamChoice = nil   // kosmos#7502 review 1: another team chooses afresh
            checkedNames = [:]
            memberWarnings = [:]
            maybeMade = [:]
            states = [:]
        } else {
            detailFailed = true
        }
    }

    // The desktop's tcMake: names checked with nothing made, then the project, then the members, the lead first.
    // Started only by runTeam, which has already set teamRunning.
    private func makeTeam() async {
        defer { teamRunning = false }
        guard let d = detail else { return }
        teamMessage = nil
        let epoch = client.chatEpoch
        let typed = names.mapValues { NewProject.trimmed($0) }
        // kosmos#7502: the choice as it stands when making starts; every member is made on it (the desktop's TC.model).
        // Review 1: fixed from the first run; Try again makes the rest on what the first members were made on.
        // Review 2: only once making has begun (teamStarted); a refused name check leaves the choice open, so the next
        // press takes what the screen shows.
        // Not teamChoiceFixed: runTeam sets teamRunning before this runs, and a run with no member yet reads the menus.
        let choice = (teamMemberExists ? teamChoice : nil) ?? (onProvider, NewAgentPicker.accounts(for: onProvider, pickAccounts).choices.contains { $0.value == account } ? account : "", chosenModel)
        teamChoice = choice
        let model = choice.model
        let teamProvider = choice.provider
        let teamAccount = choice.account
        // 1. The names, checked against this computer, before anything is made. Only before: on Try again the members
        // already made hold their own names, which the check would refuse (the desktop's tcRunOnce reads without it).
        if !teamStarted {
            let check = await client.throughMac { NewAgentPicker.specsRequest(mac: $0, key: d.key, names: typed, project: nil, provider: teamProvider, account: teamAccount, model: model, check: true) }
            guard epoch == client.chatEpoch else { return }
            switch NewTeam.specsAnswer(status: check?.1.statusCode ?? 0, body: check?.0) {
            case .refused(let why): say(why); return
            case .unknown: say(NewTeam.Words.unreachable); return   // this read makes nothing
            case .specs: checkedNames = typed
            }
        }
        // 2. The project.
        var project: String?
        switch projectChoice {
        case .none: project = nil
        case .existing(let id): project = id
        case .new:
            if let made = madeProject { project = made; break }
            // After a create with no answer, the projects are read again: if it landed, it is this team's.
            if projectUnsure {
                let pj = await client.throughMac { Board.projectsRequest(mac: $0) }
                guard epoch == client.chatEpoch else { return }
                if let pj, (200...299).contains(pj.1.statusCode), let list = Board.parseProjects(pj.0) {
                    projects = list.projects
                    projectUnsure = false
                    if let landed = projects.first(where: { $0.name == newProjectName && !$0.archived }) { madeProject = landed.id }
                }
                // Could not look: making another now could leave the first one empty beside it.
                if projectUnsure { say(NewProject.unsureWords); return }
            }
        }
        // The free name, then the next ones while the board answers folder_taken (the desktop's tc-go retry).
        if projectChoice == .new, madeProject == nil {
            let candidates = NewTeam.projectNames(d, taken: projects.map(\.name), count: NewTeam.projectNameTries + 1)
            for (i, want) in candidates.enumerated() {
                let draftProject = NewTeam.projectDraft(d, name: want)
                var built = false
                let got = await client.throughMac { mac -> URLRequest? in let r = NewProject.request(mac: mac, draft: draftProject); built = r != nil; return r }
                guard epoch == client.chatEpoch else { return }
                if NewTeam.folderTaken(got?.0), i + 1 < candidates.count { continue }
                switch NewProject.result(sent: built, status: got?.1.statusCode ?? 0, body: got?.0) {
                case .made(let id): project = id; madeProject = id; newProjectName = want
                case .refused(let why): say(NewTeam.sentence(why)); return
                case .signInAgain(let why): say(stepUp(why, for: .team)); return   // kosmos#8791: the team's project, as its members
                case .unknown: projectUnsure = true; newProjectName = want; say(NewProject.unsureWords); return   // looked for by this name
                }
                break
            }
        }
        if projectChoice == .new { project = madeProject }
        // 3. The members, with the project, the lead first; the rest only once it is made.
        let read = await client.throughMac { NewAgentPicker.specsRequest(mac: $0, key: d.key, names: typed, project: project, provider: teamProvider, account: teamAccount, model: model, check: false) }
        guard epoch == client.chatEpoch else { return }
        let specs: [NewTeam.Spec]
        switch NewTeam.specsAnswer(status: read?.1.statusCode ?? 0, body: read?.0) {
        case .specs(let list): specs = list
        case .refused(let why): say(why); return   // this read makes nothing, so a refusal is only that
        case .unknown: say(NewTeam.Words.unreachable); return
        }
        teamProject = project
        for s in specs where states[s.slot].map({ if case .made = $0 { return false } else { return true } }) ?? true { states[s.slot] = .waiting }
        if path.last != .teamMade { path.append(.teamMade) }
        teamStarted = true
        let lead = d.members.first?.slot
        // The run's own record of the lead, so the order never rests on the sheet's state once the sheet has gone.
        var leadMade = lead.map(isMade) ?? false
        for s in specs {
            if case .made = states[s.slot] { continue }
            if s.slot != lead, !leadMade { states[s.slot] = .afterLead; continue }
            // A create whose answer was lost may have landed: once that agent is on the board, it is this member (the
            // desktop's maybeMade, checked against the board's list).
            if maybeMade[s.slot] == s.session, client.agents.contains(where: { $0.session == s.session && $0.boardSeesIt }) {
                states[s.slot] = .made(session: s.session, shownAs: s.name)
                maybeMade[s.slot] = nil
                tellLater(s.session, teamProject.map { [$0] } ?? [], portraitFor(s.slot, name: s.name, team: d))
                if s.slot == lead { leadMade = true }
                continue
            }
            states[s.slot] = .making
            var built = false
            let got = await client.throughMac { mac -> URLRequest? in built = true; return NewTeam.memberRequest(mac: mac, spec: s) }
            guard epoch == client.chatEpoch else { return }
            switch NewAgent.result(sent: built, status: got?.1.statusCode ?? 0, body: got?.0) {
            case .made(let session, let shown):
                freshTried = false   // review 1: a later refusal in this sheet is a new one, offered again
                if s.slot == lead { leadMade = true }
                states[s.slot] = .made(session: session, shownAs: shown)
                memberWarnings[s.slot] = NewAgent.madeWarnings(got?.0)
                maybeMade[s.slot] = nil
                tellLater(session, NewAgent.addedProjects(got?.0), portraitFor(s.slot, name: shown, team: d))
                announce(shown + ": " + NewTeam.Words.made)
            case .refused(let why):
                freshTried = false   // review 3: answered otherwise, so a later step-up refusal is a new one
                states[s.slot] = .failed(NewTeam.sentence(why))
                announce(s.name + ": " + NewTeam.sentence(why))
            case .signInAgain(let why):
                let said = stepUp(why, for: .team)
                states[s.slot] = .failed(said)
                announce(s.name + ": " + said)
            case .unknown:
                // Sent, and no answer: it may be on the board soon. Only a name checked free can be taken as this member
                // when it turns up (the desktop's firstName rule); a renamed one may be someone else's agent.
                freshTried = false
                if s.name == checkedNames[s.slot] { maybeMade[s.slot] = s.session }
                states[s.slot] = .failed(NewAgent.unsureWords)
                announce(s.name + ": " + NewAgent.unsureWords)
            }
        }
    }

    // The board's list moved: take a lost create that turned up as made, and mark a single agent seen.
    private func agentsChanged(_ rows: [Board.Agent]) {
        let on = Set(rows.filter(\.boardSeesIt).map(\.session))   // the desktop's boardCanSeeIt
        for (slot, session) in maybeMade where on.contains(session) {
            // Only a row still failed is taken; a row being made again keeps its mark until its own answer lands.
            guard case .failed = states[slot] else { continue }
            let shown = NewProject.trimmed(names[slot] ?? session)
            states[slot] = .made(session: session, shownAs: shown)
            tellLater(session, teamProject.map { [$0] } ?? [], detail.map { portraitFor(slot, name: shown, team: $0) } ?? .init(name: shown))
            maybeMade[slot] = nil
        }
        if let made, !seen, on.contains(made.session) { seen = true; helloTimer?.cancel() }
        // A manager no longer listed goes back to you; an empty list (a failed read, a change of account) changes nothing.
        if !rows.isEmpty, !draft.reportsTo.isEmpty, !rows.contains(where: { $0.session == draft.reportsTo }) { draft.reportsTo = "" }
    }

    // A team member's picture: the catalogue's portrait only for a seat that has one, else the mark.
    private func portraitFor(_ slot: String, name: String, team d: NewTeam.Detail) -> AgentPicture.Pending {
        d.members.first(where: { $0.slot == slot })?.portrait == true ? .init(name: name, team: d.key, slot: slot) : .init(name: name)
    }

    private func tellLater(_ session: String, _ projects: [String], _ picture: AgentPicture.Pending) {
        afterMade(session, projects, picture)
    }

    // Not once the sheet has gone: a team still being made would speak its names over the lock.
    private func announce(_ words: String) { if !gone { UIAccessibility.post(notification: .announcement, argument: words) } }

    // teamRunning is set here, before the task starts, so a second tap in between starts nothing.
    private func runTeam() {
        guard !teamRunning, !teamBusy else { return }
        freshWaiting = nil   // review 2, as create()
        teamRunning = true
        teamBusy = true
        Task { @MainActor in
            await makeTeam()
            teamBusy = false
        }
    }

    /// kosmos#8791: the sentence for a step-up refusal, and the Sign in again offer (SignIn.Fresh: none after one).
    private func stepUp(_ why: String, for which: FreshFor) -> String {
        switch SignIn.Fresh.afterRefusal(alreadyFresh: freshTried) {
        case .offer: freshOffer = which; freshWhy = nil; return NewTeam.sentence(why)
        case .still: freshOffer = nil; return SignIn.Fresh.still
        }
    }

    private func startFresh(_ which: FreshFor) {
        Task { @MainActor in
            freshTakenAtStart = fresh.taken
            freshStartedUnder = SessionKeychain.live.load()
            freshMac = client.admittedAddress
            freshForm = draft; freshNames = names
            if let why = await fresh.begin(at: .newAgent) { freshWhy = why }
            else if fresh.model != nil, fresh.place == .newAgent { freshWaiting = which }
        }
    }

    /// Signed in again and the board live again: the refused create, once. Known gap (review 2): a session the Keychain
    /// could not save is held only in memory, so heldNow reads nil and no retry runs; the sheet then says to press Create.
    private func retryAfterFresh() {
        guard let which = freshWaiting,
              SignIn.Fresh.retryNow(finished: fresh.taken > freshTakenAtStart, startedUnder: freshStartedUnder,
                                    admittedUnder: client.admittedUnder, heldNow: SessionKeychain.live.load()) else { return }
        freshWaiting = nil; freshOffer = nil
        let same = which == .single ? draft == freshForm : names == freshNames
        switch SignIn.Fresh.landing(refusedOn: freshMac, admittedOn: client.admittedAddress, unchangedForm: same) {
        case .otherComputer: dismiss(); return   // #7488: the sheet never outlives its computer
        case .edited:
            if which == .single { message = SignIn.Fresh.edited } else { teamMessage = SignIn.Fresh.edited }
            return
        case .retry: break
        }
        freshTried = true
        switch which {
        case .single: Task { await create() }
        case .team: runTeam()
        }
    }

    /// The Sign in again button under a step-up refusal, and why none could be shown.
    @ViewBuilder private func freshButton(_ which: FreshFor) -> some View {
        if freshOffer == which {
            Section {
                if let freshWhy { Text(freshWhy).foregroundColor(Palette.dangerWord) }
                // Review 2: say what the wait is for (the computer connecting again under the new sign-in).
                if freshWaiting == which && fresh.model == nil { Text(NewTeam.Words.freshWaiting).foregroundColor(Palette.secondary) }
                Button(NewTeam.Words.signInAgain) { startFresh(which) }.disabled(fresh.opening || freshWaiting != nil)
            }
        }
    }

    private func isMade(_ slot: String) -> Bool { if case .made = states[slot] { return true }; return false }

    private func say(_ why: String) {
        teamMessage = why
        announce(why)
    }

    // The members as they are made; Try again makes the ones not made yet; the lead's chat once it is made.
    private var teamMadeScreen: some View {
        let members = detail?.members ?? []
        let allMade = !members.isEmpty && members.allSatisfy { isMade($0.slot) }
        return List {
            Section {
                ForEach(members) { m in
                    HStack(alignment: .top, spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            if renamable(m) {
                                nameField(m)   // the desktop lets a failed row be renamed before Try again
                            } else {
                                Text(NewProject.trimmed(names[m.slot] ?? m.name)).foregroundColor(Palette.primary)
                            }
                            Text(m.title).font(.footnote).foregroundColor(Palette.secondary)
                            if case .failed(let why) = states[m.slot] { Text(why).font(.footnote).foregroundColor(Palette.dangerWord) }
                            ForEach(memberWarnings[m.slot] ?? [], id: \.self) { Text($0).font(.footnote).foregroundColor(Palette.askedWord) }
                            if states[m.slot] == .afterLead { Text(NewTeam.Words.afterLead).font(.footnote).foregroundColor(Palette.secondary) }
                        }
                        Spacer(minLength: 8)
                        switch states[m.slot] ?? .waiting {
                        case .making: SweepDots(label: NewTeam.Words.making, scales: false)
                        case .made: Image(systemName: "checkmark").foregroundColor(Palette.ringOk).accessibilityLabel(NewTeam.Words.made)
                        case .failed: Image(systemName: "exclamationmark.circle").foregroundColor(Palette.dangerWord).accessibilityHidden(true)
                        default: Text(NewTeam.Words.waiting).font(.footnote).foregroundColor(Palette.secondary)
                        }
                    }
                    // A row with a name field keeps it reachable: combined, VoiceOver could not edit it.
                    .accessibilityElement(children: renamable(m) ? .contain : .combine)
                }
            } header: { Text(allMade ? (detail?.label ?? "") : detail.map { NewAgent.Words.makingNamed($0.label) } ?? NewAgent.Words.making) }
            if let teamMessage { Section { Text(teamMessage).foregroundColor(Palette.dangerWord) } }
            if !teamRunning { freshButton(.team) }
            // All made and the lead not seen yet: say what the screen is waiting for, then the desktop's words.
            if allMade && !leadSeen(members) {
                Section {
                    if leadTimedOut {
                        Text(NewAgent.Words.notUp(leadShown(members))).font(.headline)
                        Text(NewAgent.Words.notUpWhy + " " + NewAgent.Words.notUpNext).font(.footnote).foregroundColor(Palette.secondary)
                    } else {
                        HStack(spacing: 8) { SweepDots(scales: false); Text(NewAgent.Words.makingNamed(leadShown(members))) }
                    }
                }
            }
        }
        .navigationTitle(teamTitle)
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(true)
        .safeAreaInset(edge: .bottom) {
            // As Say hello: the lead's chat once the board can see the lead running.
            if allMade, let lead = members.first, case .made(let session, let shown) = states[lead.slot],
               client.agents.contains(where: { $0.session == session && $0.boardSeesIt }) {
                pinned(NewTeam.Words.goTo(members.count), enabled: true) { dismiss(); opened(session, shown) }
            } else if !teamRunning && !allMade {
                pinned(NewTeam.Words.tryAgain, enabled: members.allSatisfy { isMade($0.slot) || !NewProject.trimmed(names[$0.slot] ?? "").isEmpty }) { runTeam() }
            }
        }
        .toolbar {
            // A way out when the rest is not wanted: the members made stay made.
            if !teamRunning { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
        .onChange(of: allMade) { done in
            guard done else { return }
            leadTimedOut = false
            leadTimer?.cancel()
            leadTimer = Task { @MainActor in
                try? await Task.sleep(nanoseconds: 30_000_000_000)
                if !Task.isCancelled, !leadSeen(members) { leadTimedOut = true; announce(NewAgent.Words.notUp(leadShown(members))) }
            }
        }
    }

    private func leadSeen(_ members: [NewTeam.Member]) -> Bool {
        guard let lead = members.first, case .made(let session, _) = states[lead.slot] else { return false }
        return client.agents.contains { $0.session == session && $0.boardSeesIt }
    }
    private func leadShown(_ members: [NewTeam.Member]) -> String {
        guard let lead = members.first, case .made(_, let shown) = states[lead.slot] else { return "" }
        return shown
    }

    // Not a row whose create may have landed: a new name would make a second agent for it.
    private func renamable(_ m: NewTeam.Member) -> Bool {
        if case .failed = states[m.slot] { return !teamRunning && maybeMade[m.slot] == nil }
        return false
    }

    // MARK: 3. Set up your agent

    private var setupScreen: some View {
        ScrollViewReader { proxy in setupForm
            #if DEBUG
            // kosmos#7502 design shots: KOSMOS_SAMPLE_NEWAGENT=setupbottom scrolls to the Model group, as teambottom does.
            // Debug only, as sampleBottom is (a Release build has neither: CI's Release build caught the first version).
            .onAppear { if sampleBottom { DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { proxy.scrollTo("setupModel", anchor: .top) } } }
            #endif
        }
    }
    private var setupForm: some View {
        Form {
            Section(NewAgent.Words.identity) {
                // Side by side, or stacked when the text is too large for the row.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 16) { picturePreview.frame(width: 72, height: 72); pictureButton }
                    VStack(alignment: .leading, spacing: 12) { picturePreview.frame(width: 72, height: 72); pictureButton }
                }
                if let photoMessage { Text(photoMessage).font(.footnote).foregroundColor(Palette.dangerWord) }
            }
            Section {
                TextField(NewAgent.Words.name, text: $draft.name)
                    .textInputAutocapitalization(.words)
                    .accessibilityLabel(NewAgent.Words.name)
            } header: { Text(NewAgent.Words.name) }
            Section {
                TextField(NewAgent.Words.role, text: $draft.label)
                    .accessibilityLabel(NewAgent.Words.role)
            } header: { Text(NewAgent.Words.role) } footer: {
                // Why Create is off when the Role is blank ("Describe it yourself" leaves it blank on purpose).
                if NewProject.trimmed(draft.label).isEmpty { Text(NewAgent.Words.labelMissing) }
            }
            Section {
                Picker(NewAgent.Words.reportsTo, selection: $draft.reportsTo) {
                    Text(NewAgent.Words.you).tag("")
                    ForEach(client.agents.filter { !$0.isGuide }) { a in Text(a.name).tag(a.session) }   // as the desktop's menu
                }
            }
            modelChoice.id("setupModel")
            if draft.kind == .swarm { swarmSection }
            if let message {
                Section { Text(message).foregroundColor(Palette.dangerWord) }
            }
            freshButton(.single)
        }
        // Create is off from the moment of the pick, not from when the load starts.
        .onChange(of: photoPick) { item in
            guard item != nil else { return }
            photoLoad += 1
            let mine = photoLoad
            photoLoading = true
            Task { @MainActor in await loadPhoto(item, mine: mine) }
        }
        .onChange(of: draft.name) { _ in redrawMark() }
        .onAppear { redrawMark() }
        .navigationTitle(NewAgent.Words.setupTitle)
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(sending)
        .onAppear { if draft.model.isEmpty { draft.model = catalogue?.defaultModel?.key ?? "" } }
        .task { await loadPicker() }
        .safeAreaInset(edge: .bottom) {
            // Not while a photo is still being fitted (photoLoading): the create would go without it.
            pinned(NewAgent.Words.create, enabled: !sending && !photoLoading && NewProject.trimmed(draft.name) != unsureName
                   && pickerReady && (catalogue.map { NewAgent.canCreate(draft, $0) } ?? false), busy: sending) {
                Task { await create() }
            }
        }
    }

    // kosmos#7502: the desktop's Model group (provider, account at two or more, the model row and its note).
    private var modelChoice: some View { modelChoice(soft: NewAgent.Words.modelSoft, locked: false) }
    // The provider the choice is on: a swarm is Claude, whatever was picked for an agent (kept for the way back, as the
    // desktop's swarmProviderGate keeps swarmWasValue).
    private var onProvider: NewAgentPicker.Provider { draft.kind == .swarm ? .anthropic : provider }
    // The account for a provider: the one chosen for it while still offered, else the default.
    private func accountOf(_ p: NewAgentPicker.Provider) -> String {
        let accts = NewAgentPicker.accounts(for: p, pickAccounts)
        if let a = accountFor[p], accts.choices.contains(where: { $0.value == a }) { return a }
        return accts.chosen
    }
    private var account: String { accountOf(onProvider) }
    private var openaiModels: NewAgentPicker.OpenaiModels? { openaiModelsFor[account] }
    // The OpenAI model to send: the pick for this account, and only while this account's own list offers it.
    private var openaiModel: String {
        guard case .listed(let ms)? = openaiModels, let m = openaiModelFor[account], ms.contains(where: { $0.key == m }) else { return "" }
        return m
    }
    // What the model row has to send now: Claude's pick, the OpenAI account's, or none where the vendor picks.
    private var chosenModel: String { onProvider == .openai ? openaiModel : onProvider == .anthropic ? draft.model : "" }
    // The desktop's tcIsModelLoading: an OpenAI account's list still on its way holds Create, or the team would be made
    // on OpenAI's default without anyone choosing it.
    private var modelLoading: Bool { onProvider == .openai && !account.isEmpty && openaiModels == nil }
    // Review 1: Create waits for the account list (the desktop's tcFillProviderNow waits up to 5 s), so an OpenAI-only
    // person is not made a Claude agent or team before the default can move.
    private var pickerReady: Bool { accountsSettled && !modelLoading }
    private func modelChoice(soft: String, locked: Bool) -> some View {
        let p = onProvider
        let options = NewAgentPicker.providers(pickAccounts, pickReady, swarm: draft.kind == .swarm)
        let accts = NewAgentPicker.accounts(for: p, pickAccounts)
        let row = NewAgentPicker.modelRow(p, account: account, claude: catalogue?.models ?? [], lastClaude: draft.model, openai: openaiModels)
        let accountBinding = Binding<String>(get: { accountOf(p) }, set: { v in guard v != accountOf(p) else { return }; accountFor[p] = v; if p == .openai { Task { await readOpenaiModels() } } })
        let openaiBinding = Binding<String>(get: { openaiModel }, set: { openaiModelFor[account] = $0 })
        return Section {
            Menu {
                ForEach(options) { o in
                    Button { pick(o.provider) } label: {
                        // Review 1: the current one ticked; one that cannot be chosen says why.
                        if o.provider == p { Label(o.provider.label, systemImage: "checkmark").accessibilityAddTraits(.isSelected) }
                        else if let off = o.off { Text(o.provider.label + " \u{00b7} " + off) }
                        else { Text(o.provider.label) }
                    }
                    .disabled(!o.enabled)
                }
            } label: {
                HStack {
                    Text(NewAgentPicker.Words.provider).foregroundColor(Palette.primary)
                    Spacer()
                    Text(p.label).foregroundColor(Palette.secondary)
                }
                .frame(minHeight: 44).contentShape(Rectangle())
            }
            .disabled(locked)
            .accessibilityLabel(NewAgentPicker.Words.provider)
            .accessibilityValue(p.label)
            if accts.show {
                Picker(NewAgentPicker.Words.account, selection: accountBinding) {
                    ForEach(accts.choices) { a in Text(a.label).tag(a.value) }
                }
                .disabled(locked)
            }
            if row.shown && !row.choices.isEmpty {
                // Mona Lisa (#7488 build 14): the heading says Model; the row shows only the choice.
                if p == .openai {
                    Picker(NewAgent.Words.model, selection: openaiBinding) {
                        ForEach(row.choices) { m in Text(m.label).tag(m.value) }
                    }
                    .labelsHidden()
                    .disabled(!row.enabled || locked)
                } else {
                    Picker(NewAgent.Words.model, selection: $draft.model) {
                        ForEach(row.choices) { m in Text(m.label).tag(m.value) }
                    }
                    .labelsHidden()
                    .disabled(locked)
                }
            }
        } header: { Text(NewAgent.Words.model + " " + soft) } footer: {
            // Review 1: both, the undone pick's sentence and the row's own note, never one hiding the other.
            let lines = [pickGoneWhy, row.note].compactMap { $0 }
            if !lines.isEmpty { Text(lines.joined(separator: " ")) }
        }
    }

    private func pick(_ p: NewAgentPicker.Provider) {
        providerTouched = true
        importPick.handPicked()
        pickGoneWhy = nil
        provider = p
        if p == .openai { Task { await readOpenaiModels() } }
    }
    // The menus follow what has answered: a pick no longer offered is put back and said; an untouched one follows the
    // default. Never while a team is being made: its choice is fixed (the desktop's tcChoiceFixed).
    private func settlePicker() {
        // Review 8: held only on the team step, once a member exists. A run with no member yet took its choice at the
        // press, so a late account read may still settle the menus a refused lead reopens; the single screen never waits
        // on a team's state.
        guard !(pickerOnTeam && teamMemberExists) else { return }
        // Review 3: the agent's default settles on a swarm too (onProvider shows Claude there), so going back to Agent
        // opens on it, as the desktop's resetCreateProvider does from the list it holds. Only a touched pick's undoing
        // (and its sentence) waits for the agent's own screen.
        if !providerTouched {
            provider = NewAgentPicker.defaultProvider(pickAccounts, swarm: false)
        } else if draft.kind != .swarm, let gone = NewAgentPicker.pickGone(provider, pickAccounts, pickReady, swarm: false) {
            provider = gone.back; pickGoneWhy = gone.why
        }
        if onProvider == .openai && openaiModels == nil { Task { await readOpenaiModels() } }
    }
    // Review 1: each read applies as it lands (the desktop's painters do), and a failed read keeps the last good answer:
    // never a confident "not here" from a read that did not answer (museCreateAsk, agyAsk).
    private func loadPicker(team: Bool = false) async {
        pickerOnTeam = team
        #if DEBUG
        // kosmos#7502: design shots (KOSMOS_SAMPLE_NEWAGENT) draw the picker from sample accounts, as there is no board:
        // two Claude accounts on one email (so the Account row shows) and an OpenAI key with a listed model (kosmos#11584:
        // listed whenever the sample runs, so a screen moved to OpenAI by an imported file draws it); KOSMOS_SAMPLE_PROVIDER=openai
        // opens on OpenAI.
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NEWAGENT"] != nil || NewAgentPicker.sampleFirstAgent == "native" {
            let json = #"{"accounts":[{"dir":"/s/.claude","provider":"anthropic","email":"you@example.com","isDefault":true,"memoryShared":true,"connection":{"badge":"connected"}},{"dir":"/s/.claude-work","provider":"anthropic","email":"you@example.com","label":"work","memoryShared":true,"connection":{"badge":"connected"}},{"dir":"/s/.codex","provider":"openai","keyTail":"4f2a","isDefault":true,"connection":{"state":"connected"}}]}"#
            pickAccounts = .init(rows: NewAgentPicker.parseAccounts(Data(json.utf8)) ?? [], known: true, failed: false)
            pickReady = .init(agy: (true, false), muse: (false, false, false), compat: false)
            accountsSettled = true
            openaiModelsFor["/s/.codex"] = .listed([NewAgent.Model(key: "gpt-5", label: "GPT-5", isDefault: true)])
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_PROVIDER"] == "openai" { provider = .openai; providerTouched = true }
            return
        }
        #endif
        let epoch = client.chatEpoch
        pickGoneWhy = nil   // review 5: an undone pick is said on the screen it happened on, not carried to the next
        let ok = { (x: (Data, HTTPURLResponse)?) -> Data? in x.flatMap { (200...299).contains($0.1.statusCode) ? $0.0 : nil } }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 5_000_000_000)
            if epoch == client.chatEpoch { accountsSettled = true }
        }
        await withTaskGroup(of: Void.self) { g in
            g.addTask { @MainActor in
                let a = await client.throughMac { NewAgentPicker.accountsRequest(mac: $0) }
                // Review 2: a read cancelled with the screen is no answer: neither a failure nor settled.
                guard epoch == client.chatEpoch, !Task.isCancelled else { return }
                if let rows = ok(a).flatMap(NewAgentPicker.parseAccounts) { pickAccounts = .init(rows: rows, known: true, failed: false) }
                else if !pickAccounts.known { pickAccounts.failed = true }
                accountsSettled = true
                settlePicker()
            }
            g.addTask { @MainActor in
                let g2 = await client.throughMac { NewAgentPicker.agyRequest(mac: $0) }
                guard epoch == client.chatEpoch else { return }
                if let v = ok(g2).flatMap(NewAgentPicker.parseAgy) { pickReady.agy = v; settlePicker() }
            }
            g.addTask { @MainActor in
                let m = await client.throughMac { NewAgentPicker.museRequest(mac: $0) }
                guard epoch == client.chatEpoch else { return }
                if let v = ok(m).flatMap(NewAgentPicker.parseMuse) { pickReady.muse = v; settlePicker() }
            }
            g.addTask { @MainActor in
                let k = await client.throughMac { NewAgentPicker.compatRequest(mac: $0) }
                guard epoch == client.chatEpoch else { return }
                if let v = ok(k).flatMap(NewAgentPicker.parseCompat) { pickReady.compat = v; settlePicker() }
            }
        }
    }
    private func readOpenaiModels() async {
        let dir = account
        guard !dir.isEmpty, onProvider == .openai else { return }   // review 2: before the count, so it never stales a live read
        // Review 3: one read per account at a time (every landing read settles the picker, and would start another).
        guard openaiReading != dir else { return }
        openaiReading = dir
        openaiRead += 1
        let read = openaiRead
        defer { if openaiReading == dir && read == openaiRead { openaiReading = nil } }   // review 4: only its own read's
        let before = openaiModelsFor[dir]
        openaiModelsFor[dir] = nil
        let epoch = client.chatEpoch
        let got = await client.throughMac { NewAgentPicker.openaiModelsRequest(mac: $0, dir: dir) }
        guard epoch == client.chatEpoch, read == openaiRead else { return }
        // Review 2: no answer is not "not signed in": the list held before, else the could-not-reach note.
        guard let got, (200...299).contains(got.1.statusCode) else {
            openaiModelsFor[dir] = before ?? .notListed(because: "could not reach OpenAI"); return
        }
        openaiModelsFor[dir] = NewAgentPicker.parseOpenaiModels(got.0)
    }

    private var swarmSection: some View {
        Group {
            Section {
                Stepper(value: $draft.maxHelpers, in: NewAgent.helpersRange) {
                    HStack { Text(NewAgent.Words.maxHelpers); Spacer(); Text("\(draft.maxHelpers)").foregroundColor(Palette.secondary) }
                }
                .accessibilityValue("\(draft.maxHelpers) helpers at most")
                Text(NewAgent.Words.swarmExplain(draft.maxHelpers)).font(.footnote).foregroundColor(Palette.secondary)
                Text(NewAgent.Words.swarmWarn(draft.maxHelpers)).font(.footnote).foregroundColor(Palette.askedWord)
            }
            Section {
                Text(NewAgent.Words.dailyLimit)
                Slider(value: Binding(get: { Double(draft.capMillions) }, set: { draft.capMillions = Int($0.rounded()) }),
                       in: Double(NewAgent.capRange.lowerBound)...Double(NewAgent.capRange.upperBound), step: 1)
                    .accessibilityLabel(NewAgent.Words.dailyLimit)
                    .accessibilityValue(NewAgent.capWords(draft.capMillions))
                Text(NewAgent.capWords(draft.capMillions)).foregroundColor(Palette.secondary)
            } footer: { Text(NewAgent.Words.pauses) }
        }
    }

    private func create() async {
        guard !sending, let c = catalogue, NewAgent.canCreate(draft, c) else { return }
        freshWaiting = nil   // review 2: pressed by hand meanwhile, so no retry follows it (a second agent)
        sending = true
        message = nil
        let sent = draft
        let sentProvider = onProvider
        let sentAccount = NewAgentPicker.accounts(for: sentProvider, pickAccounts).choices.contains { $0.value == account } ? account : ""
        let sentModel = chosenModel
        let epoch = client.chatEpoch   // another account or Mac meanwhile: the answer is not this sheet's
        var built = false
        let got = await client.throughMac { mac in
            let r = NewAgentPicker.createRequest(mac: mac, draft: sent, catalogue: c, provider: sentProvider,
                                                 account: sentAccount, model: sentModel)
            built = r != nil
            return r
        }
        sending = false
        guard epoch == client.chatEpoch else { return }
        switch NewAgent.result(sent: built, status: got?.1.statusCode ?? 0, body: got?.0) {
        case .made(let session, let shown):
            freshTried = false   // review 1, as the team's
            made = (session, shown)
            madeWarnings = NewAgent.madeWarnings(got?.0)
            seen = client.agents.contains { $0.session == session && $0.boardSeesIt }
            timedOut = false
            helloTimer?.cancel()
            helloTimer = Task { @MainActor in
                try? await Task.sleep(nanoseconds: 30_000_000_000)
                if !Task.isCancelled && !seen { timedOut = true }
            }
            path.append(.made)
            tellLater(session, NewAgent.addedProjects(got?.0), .init(photo: sent.photo, name: sent.name))
        case .refused(let why):
            freshTried = false   // review 3, as the team's
            message = NewTeam.sentence(why)
            announce(NewTeam.sentence(why))
        case .signInAgain(let why):
            message = stepUp(why, for: .single)
            announce(message ?? "")
        case .unknown:
            // It may have been made: the same name is not sent again until it is changed (a second agent otherwise).
            freshTried = false
            unsureName = NewProject.trimmed(sent.name)
            message = NewAgent.unsureWords
            announce(NewAgent.unsureWords)
        }
    }

    // MARK: 4. Making it, then Say hello

    // The desktop's watch: Say hello once the board sees the agent (the phone's list is the board's, read every 5 s);
    // after 30 s unseen, its "has not come up" words and no hello. The list keeps being watched after that.
    private var madeScreen: some View {
        let shown = made?.shownAs ?? ""
        return VStack(spacing: 16) {
            Spacer()
            if seen {
                // A green tick in the orb's place, after the Mac's ending (whose orb turns into a dotted check); Mona Lisa's call.
                WaitTick()
                Text(NewAgent.Words.running(shown)).font(.title3.weight(.semibold)).foregroundColor(Palette.primary)
                Text(NewAgent.Words.hello).font(.body).foregroundColor(Palette.primary)
                ForEach(madeWarnings, id: \.self) { Text($0).font(.footnote).foregroundColor(Palette.askedWord) }
            } else if timedOut {
                Text(NewAgent.Words.notUp(shown)).font(.title3.weight(.semibold)).foregroundColor(Palette.primary)
                Text(NewAgent.Words.notUpWhy + " " + NewAgent.Words.notUpNext).font(.body).foregroundColor(Palette.secondary)
                ForEach(madeWarnings, id: \.self) { Text($0).font(.footnote).foregroundColor(Palette.askedWord) }
            } else {
                WaitOrb(label: "Loading")   // Josh 2026-11-06 18:14: the orb, at least double 66 pt
                Text(NewAgent.Words.makingNamed(shown)).font(.title3.weight(.semibold)).foregroundColor(Palette.primary)
            }
            Spacer()
        }
        .multilineTextAlignment(.center)
        .padding(24)
        .frame(maxWidth: .infinity)
        .background(Palette.ground.ignoresSafeArea())
        .navigationBarBackButtonHidden(true)
        .onChange(of: seen) { now in if now { announce(NewAgent.Words.running(shown)) } }
        .onChange(of: timedOut) { now in if now && !seen { announce(NewAgent.Words.notUp(shown)) } }
        .safeAreaInset(edge: .bottom) {
            if seen, let made {
                pinned(NewAgent.Words.sayHello(made.shownAs), enabled: true) {
                    dismiss()
                    opened(made.session, made.shownAs)
                }
            } else if timedOut {
                pinned(NewAgent.Words.done, enabled: true) { dismiss() }
            }
        }
    }

    private var pictureButton: some View {
        HStack(spacing: 12) {
            PhotosPicker(selection: $photoPick, matching: .images) { Text(NewAgent.Words.changePicture) }
                .buttonStyle(.bordered)
                .disabled(sending)   // a picture chosen once Create has gone would never be used
            if photoLoading { SweepDots(label: NewAgent.Words.readingPicture, scales: false) }
        }
    }

    // The chosen picture, else the mark from the name as it is typed, else the desktop's empty ring.
    @ViewBuilder private var picturePreview: some View {
        if draft.photo != nil, let img = photoImage {
            Image(uiImage: img).resizable().scaledToFill().clipShape(Circle())
                .accessibilityLabel(NewAgent.Words.chosenPicture)
        } else if let mark = markImage, !NewProject.trimmed(draft.name).isEmpty {
            Image(uiImage: mark).resizable().scaledToFit().clipShape(Circle())
                .accessibilityLabel(NewAgent.Words.markLabel)
        } else {
            Circle().stroke(Palette.separator, lineWidth: 2).accessibilityHidden(true)
        }
    }

    // `mine` is the pick's own number, taken at the pick, so a role change in between makes it stale.
    private func loadPhoto(_ item: PhotosPickerItem?, mine: Int) async {
        guard let item, mine == photoLoad else { return }
        defer { if mine == photoLoad { photoLoading = false } }
        photoPick = nil   // so choosing the same photo again is a new choice
        let data = try? await item.loadTransferable(type: Data.self)
        // Read, cut and shrunk off the main thread: a large photo would hold the sheet still.
        let fitted: Data? = await Task.detached(operation: { data.flatMap { AgentPicture.fit(data: $0) } }).value
        guard mine == photoLoad else { return }
        if let fitted {
            draft.photo = fitted
            photoImage = UIImage(data: fitted)
            photoMessage = nil
            announce(NewAgent.Words.pictureChosen)
        } else {
            // Said for what will happen: an earlier chosen picture is still the one that goes.
            let said = draft.photo == nil ? NewAgent.Words.pictureUnusable : NewAgent.Words.pictureKept
            photoMessage = said
            announce(said)
        }
    }

    // The mark follows the name as it is typed: drawn off the main thread once typing pauses (a quarter second), so a
    // name typed past is never drawn at all, and only the newest name's picture is shown.
    private func redrawMark() {
        let name = NewProject.trimmed(draft.name)
        guard name != markName, draft.photo == nil else { return }   // no mark drawn that a chosen photo hides
        markTask?.cancel()
        markTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
            let image = await Task.detached(operation: { AgentPicture.mark(name) }).value
            // Recorded only once drawn, so a draw that never finished is drawn again on the next look.
            if !Task.isCancelled, NewProject.trimmed(draft.name) == name { markImage = image; markName = name }
        }
    }

    // MARK: pieces

    private var loadingRow: some View {
        HStack {
            if loadFailed {
                Text(NewAgent.Words.rolesUnread).foregroundColor(Palette.secondary)
                Spacer()
                Button(NewTeam.Words.tryAgain) { Task { await loadCatalogue() } }.disabled(loading)
            } else {
                HStack { Spacer(); SweepDots(label: "Loading", scales: false); Spacer() }
            }
        }
    }

    private func loadCatalogue() async {
        guard !loading else { return }
        loading = true
        loadFailed = false
        let got = await client.throughMac { NewAgent.rolesRequest(mac: $0) }
        loading = false
        // kosmos#10851 review 2: a catalogue already read is kept, so the short job box (own.job) cannot flip mid-flow
        // and hide words typed in one editor behind the other. Today this only runs again after a failed load.
        if catalogue != nil { return }
        if let got, (200...299).contains(got.1.statusCode), let c = NewAgent.parseCatalogue(got.0, swarms: client.swarmsOn) {
            catalogue = c
            if draft.kind == .single, draft.roleKey == nil { draft.roleKey = c.recommended?.key }
            if draft.model.isEmpty { draft.model = c.defaultModel?.key ?? "" }
        } else {
            loadFailed = true
        }
    }

    private func pickRow(title: String, line: String?, picked: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { pickLabel(title: title, line: line, picked: picked) }
            .buttonStyle(.plain)
            .accessibilityAddTraits(picked ? [.isSelected] : [])
    }

    private func pickLabel(title: String, line: String?, picked: Bool) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundColor(Palette.primary)
                if let line { Text(line).font(.footnote).foregroundColor(Palette.secondary) }
            }
            Spacer(minLength: 8)
            if picked { Image(systemName: "checkmark").foregroundColor(Palette.built).accessibilityHidden(true) }
        }
        .contentShape(Rectangle())
    }

    private func pinned(_ title: String, enabled: Bool, busy: Bool = false, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            ZStack {
                // The label in the card colour, as the app's other prominent buttons (build 13 shots: unreadable in dark).
                Text(title).font(.headline).foregroundColor(enabled ? Palette.card : Palette.secondary).opacity(busy ? 0 : 1)
                if busy { SweepDots(colour: Palette.secondary, label: "Loading", scales: false) }
            }
            .frame(maxWidth: .infinity, minHeight: 50)
        }
        .accessibilityLabel(busy ? NewAgent.Words.making : title)   // the hidden title is not what is happening
        .buttonStyle(.borderedProminent)
        .disabled(!enabled)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar)
    }
}

// One of the first screen's three cards: the desktop's line art (its 278 x 90 drawing, nak-art), title and line,
// stacked full width.
private struct KindCard: View {
    let kind: NewAgent.Kind

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            KindArt(kind: kind).frame(height: 54).frame(maxWidth: .infinity)
            Text(NewAgent.Words.kindName(kind)).font(.headline).foregroundColor(Palette.primary)
            Text(NewAgent.Words.kindLine(kind)).font(.subheadline).foregroundColor(Palette.secondary)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Palette.card))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Palette.separator))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

private struct KindArt: View {
    let kind: NewAgent.Kind

    var body: some View {
        Canvas { ctx, size in
            let s = min(size.width / 278, size.height / 90)
            ctx.translateBy(x: (size.width - 278 * s) / 2, y: (size.height - 90 * s) / 2)
            ctx.scaleBy(x: s, y: s)
            func dot(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) -> Path { Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)) }
            let line = StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round)
            switch kind {
            case .single:
                ctx.stroke(dot(139, 45, 30), with: .color(Palette.secondary), style: line)
                ctx.fill(dot(139, 45, 13), with: .color(Palette.starGold))
            case .team:
                var p = Path()
                p.move(to: CGPoint(x: 139, y: 26)); p.addLine(to: CGPoint(x: 139, y: 45))
                p.move(to: CGPoint(x: 76, y: 45)); p.addLine(to: CGPoint(x: 202, y: 45))
                for x: CGFloat in [76, 118, 160, 202] { p.move(to: CGPoint(x: x, y: 45)); p.addLine(to: CGPoint(x: x, y: 62)) }
                ctx.stroke(p, with: .color(Palette.secondary), style: line)
                ctx.fill(dot(139, 17, 11), with: .color(Palette.starGold))
                for x: CGFloat in [76, 118, 160, 202] { ctx.fill(dot(x, 72, 9), with: .color(Palette.starGold)) }
            case .swarm:
                ctx.stroke(dot(139, 45, 38), with: .color(Palette.secondary), style: line)
                for (x, y, r) in [(139, 45, 11), (113, 30, 8), (166, 30, 8), (110, 60, 8), (168, 60, 8), (139, 17, 6), (139, 73, 6)] as [(CGFloat, CGFloat, CGFloat)] {
                    ctx.fill(dot(x, y, r), with: .color(Palette.starGold))
                }
            }
        }
        .accessibilityHidden(true)
    }
}

// MARK: kosmos#11471, the marketplace

extension NewAgentView {
    /// The marketplace is the first screen whenever the board's switch is on: the store, its loading mark, or its
    /// failure with Try again. Never the old chooser (Splinter 12-19, on Josh's "take them straight to the agent
    /// marketplace").
    fileprivate var marketShown: Bool { marketOn }

    @ViewBuilder fileprivate var rootScreen: some View {
        if marketOn, let layout = marketLayout {
            MarketHome(side: $marketSide, layout: layout, items: marketItems, roles: catalogue?.roles ?? [],
                       swarms: client.swarmsOn || catalogue?.swarms == true, art: marketArt, client: client,
                       open: openMarketItem, openCategory: { path = [.marketCategory($0)] },
                       build: { choose($0) }, importAgent: { fromMarket = false; path = [.marketImport] })
        } else if marketOn, marketFailed {
            VStack(spacing: 12) {
                Spacer()
                Text(Market.Words.storeFailed).font(.subheadline).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
                Button(Market.Words.tryAgain) { Task { await loadStore() } }.accessibilityIdentifier("market-try-again")
                Spacer()
            }
            .padding(.horizontal, 24).frame(maxWidth: .infinity).background(Palette.ground.ignoresSafeArea())
            .accessibilityIdentifier("market-failed")
        } else if marketOn || !marketSettled {
            // The store waiting for the board; before that, a short wait for the switch, so a board with it on never
            // shows the chooser first.
            VStack { Spacer(); SweepDots(label: "Loading", scales: false); Spacer() }
                .frame(maxWidth: .infinity).background(Palette.ground.ignoresSafeArea())
        } else {
            kindScreen
        }
    }

    /// The switch decides the first screen. Off, unreadable, or an older board with no such route: the old chooser,
    /// which works on every board. On: the store, at once, which then reads its layout and list (loadStore).
    fileprivate func loadMarket() async {
        // At most 4 s for the switch: after that the chooser shows, and a late answer does not replace it.
        let wait = Task { try? await Task.sleep(nanoseconds: 4_000_000_000); if !Task.isCancelled { marketSettled = true } }
        defer { wait.cancel(); marketSettled = true }
        let on = await client.throughMac { Market.settingRequest(mac: $0) }
        guard let on, (200...299).contains(on.1.statusCode), Market.parseSetting(on.0) else { return }
        // Not once the chooser has shown, or the person is past the first screen: the root changing under them would be
        // a surprise.
        guard !marketSettled, path.isEmpty else { return }
        marketOn = true
        marketSettled = true
        wait.cancel()
        await loadStore()
    }

    /// The store's layout and list, read together. A fresh board answers 503 for the list while it downloads its
    /// catalogue, and that is asked again (Market.storeRetries); anything else unread shows the failure and Try again.
    fileprivate func loadStore() async {
        marketFailed = false
        for attempt in 0...Market.storeRetries {
            async let layRead = client.throughMac { Market.layoutRequest(mac: $0) }
            async let listRead = client.throughMac { Market.itemsRequest(mac: $0) }
            let (lay, list) = await (layRead, listRead)
            if let lay, (200...299).contains(lay.1.statusCode), let layout = Market.parseLayout(lay.0),
               let list, (200...299).contains(list.1.statusCode), let items = Market.parseItems(list.0) {
                marketItems = items
                marketLayout = layout
                return
            }
            // A board with the switch but from before the layout route answers 404: an older board, so the chooser, which
            // works there, and not a failure Try again can never mend. Only on the first screen, as loadMarket.
            if lay?.1.statusCode == 404 {
                if path.isEmpty { marketOn = false }
                return
            }
            let layoutRead = lay.map { (200...299).contains($0.1.statusCode) } ?? false
            let preparing = layoutRead && (list.map { Market.storeStillPreparing($0.1.statusCode) } ?? false)
            guard preparing, attempt < Market.storeRetries else { break }
            try? await Task.sleep(nanoseconds: Market.storeRetryNanos)
            if Task.isCancelled { return }
        }
        marketFailed = true
    }

    /// The roles of the store, in the shape it lists them (with their category's look).
    fileprivate func marketRoleItems(_ layout: Market.Layout) -> [Market.Item] {
        let roles = catalogue?.roles ?? []
        return layout.singleCategories.flatMap { c in roles.filter { r in r.group.map { c.groups.contains($0) } ?? false }.map { Market.roleItem($0, look: c.look) } }
    }

    /// A team opens its create screen on that team; a single agent (a role, or one of the catalogue's) opens its page.
    fileprivate func openMarketItem(_ item: Market.Item) {
        if item.kind == .team { startMarketTeam(item.key) } else { path.append(.marketAgent(item.key)) }
    }

    fileprivate func startMarketTeam(_ key: String) {
        dropImported()   // kosmos#11584: a team is not made under an imported file's name or provider
        draft.kind = .single   // a team is never a swarm; only its model is read from the draft
        fromMarket = true
        // Review 1: as the team list's own guard, a team already started keeps its screen (and its Try again): the person
        // goes back to it rather than losing it to another pick.
        if teamKey != key, !teamLocked, madeProject == nil { teamKey = key; detail = nil; Task { await loadDetail(key) } }
        path.append(.team)
        if teams == nil { Task { await loadTeams() } }
    }

    fileprivate func marketCategoryScreen(_ id: String) -> some View {
        let layout = marketLayout ?? Market.Layout(shelves: [], art: [:], teamWords: [:], singleCategories: [])
        let all = Market.teamSections(layout, items: marketItems) + Market.singleSections(layout, items: marketItems, roles: catalogue?.roles ?? [])
        let found = all.flatMap(\.categories).first { $0.id == id }
        return Group {
            if let found {
                MarketCategoryView(category: found, layout: layout, art: marketArt, client: client, open: openMarketItem)
            } else {
                Text(Market.Words.empty).foregroundColor(Palette.secondary)
            }
        }
    }

    fileprivate func marketAgentScreen(_ key: String) -> some View {
        let layout = marketLayout ?? Market.Layout(shelves: [], art: [:], teamWords: [:], singleCategories: [])
        let role = key.hasPrefix("role:") ? catalogue?.role(String(key.dropFirst(5))) : nil
        // Review 1: a role under More or Other has no category look, so it is built from the catalogue, not looked up.
        let item = marketItems.first { $0.key == key } ?? marketRoleItems(layout).first { $0.key == key }
            ?? role.map { Market.roleItem($0, look: nil) }
        return Group {
            if let item {
                MarketAgentView(item: item, start: role?.firstAction, layout: layout, art: marketArt, client: client) {
                    addMarketAgent(item)
                }
            } else {
                Text(Market.Words.empty).foregroundColor(Palette.secondary)
            }
        }
    }

    /// kosmos#11471, #11584: leaving an import for a role, a team or the chooser drops what the file filled in, and gives
    /// back the provider the person had (NewAgentPicker.ImportPick).
    private func dropImported() {
        guard fromImport else { return }
        fromImport = false
        NewAgent.dropImported(&draft)
        importPick.left(provider: &provider, touched: &providerTouched)
        pickGoneWhy = nil
        settlePicker()
    }

    /// An imported file is the person describing the agent themselves, as the desktop's finishImport: Describe it
    /// yourself, with the file's name, title and whole instructions, opened in the full editor.
    fileprivate func useImported(_ a: Market.Imported) -> Bool {
        guard catalogue?.own != nil else { return false }   // no Describe it yourself on this board (or its roles unread)
        fromMarket = false
        draft.kind = .single
        draft.roleKey = "own"
        draft.name = a.name
        draft.label = a.label
        lastLabel = ""   // so the role screen's Continue (fillLabel) keeps the file's title rather than Describe it yourself's blank
        draft.ownWords = a.instructions
        draft.jobWords = ""
        draft.ownFull = true
        fromImport = true
        // The file's provider, as the desktop's finishImport. The accounts may be unread here, so Set up's picker settles
        // it once they are: a provider this computer does not offer goes back to the default, with its sentence
        // (settlePicker).
        importPick.imported(a.provider.flatMap(NewAgentPicker.Provider.init(rawValue:)), provider: &provider, touched: &providerTouched)
        // The role screen, with Describe it yourself picked and the file's instructions open in its editor, so the person
        // reads (and can change) what the agent will be told before Set up.
        path.append(.role)
        return true
    }

    #if DEBUG
    /// kosmos#11471 design shots: KOSMOS_SAMPLE_NEWAGENT=market|marketsingle|marketfinance|marketagent opens the
    /// marketplace on a sample list. KOSMOS_SAMPLE_MARKET_DIR names the repo's web/ folder (the UI test passes it), so
    /// the layout and the art are the real files, read from disk: nothing is added to the app for the shots.
    fileprivate func showMarketSample(_ at: String) -> Bool {
        let dir = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_MARKET_DIR"] ?? ""
        guard !dir.isEmpty, let data = FileManager.default.contents(atPath: dir + "/market-layout.json"),
              let layout = Market.parseLayout(data) else { return false }
        let roles = #"""
        {"models":[{"key":"sonnet","provider":"anthropic","label":"Claude Sonnet","default":true}],
         "own":{"key":"own","instructions":"You are **{{NAME}}**, an assistant."},
         "roles":[{"key":"pm","label":"Project Manager","blurb":"Breaks down work, assigns tasks, and briefs your other agents","group":"Running the work"},
                  {"key":"bookkeeper","label":"Bookkeeper","blurb":"Categorizes transactions, reconciles statements, and flags mismatches","group":"Numbers","caution":"Not an accountant: it prepares the books for one.","firstAction":"Send me the statements and I will tell you what does not match."},
                  {"key":"researcher","label":"Researcher","blurb":"Finds and sums up what is known","group":"Words and research"}]}
        """#
        guard let c = NewAgent.parseCatalogue(Data(roles.utf8), swarms: false),
              let items = Market.parseItems(Data(#"""
        {"teams":[{"key":"month-end-close","label":"Month-End Close Team","blurb":"Close the books with every number explained.","group":"Money","kind":"business","count":5,"rank":0,"look":{"icon":"coins","colour":"green"},"workflow":{"promise":"Close the books with every number explained.","featured":true,"questions":2}},{"key":"support-inbox","label":"Support Inbox Team","blurb":"Answers your customers the same day.","group":"Customers","kind":"business","count":4,"rank":1,"look":{"icon":"people","colour":"blue"}},{"key":"job-search","label":"Job Search Team","blurb":"Finds roles, tailors applications and keeps track.","group":"Health, learning and work","kind":"personal","count":3,"rank":2,"look":{"icon":"briefcase","colour":"indigo"}},{"key":"content-calendar","label":"Content Calendar Team","blurb":"Plans a month of posts and drafts them.","group":"Marketing and sales","kind":"business","count":4,"rank":3,"look":{"icon":"calendar","colour":"orange"}},{"key":"year-end-close","label":"Year-End Close Team","blurb":"Gets the year closed and ready for the accountant.","group":"Money","kind":"business","count":5,"rank":4,"look":{"icon":"coins","colour":"green"}},{"key":"help-desk","label":"Help Desk Team","blurb":"Sorts and answers questions from your team.","group":"Customers","kind":"business","count":3,"rank":5,"look":{"icon":"people","colour":"blue"}},{"key":"deal-desk","label":"Deal Desk Team","blurb":"Prices and checks every deal before it is signed.","group":"Marketing and sales","kind":"business","count":4,"rank":6,"look":{"icon":"chart","colour":"orange"}},{"key":"cash-and-collections","label":"Cash and Collections Team","blurb":"Chases what you are owed and forecasts cash.","group":"Money","kind":"business","count":4,"rank":7,"look":{"icon":"coins","colour":"green"}},{"key":"payroll-prep","label":"Payroll Prep Team","blurb":"Gets each pay run checked and ready.","group":"Money","kind":"business","count":3,"rank":8,"look":{"icon":"coins","colour":"green"}},{"key":"expense-review","label":"Expense Review Team","blurb":"Checks every claim against your policy.","group":"Money","kind":"business","count":3,"rank":9,"look":{"icon":"shield","colour":"green"}},{"key":"weekly-ops-report","label":"Weekly Ops Report Team","blurb":"One page on how the week went.","group":"Operations and people","kind":"business","count":3,"rank":10,"look":{"icon":"gear","colour":"slate"}},{"key":"policy-answers","label":"Policy Answers Team","blurb":"Answers questions from your handbook.","group":"Operations and people","kind":"business","count":2,"rank":11,"look":{"icon":"book","colour":"slate"}},{"key":"release-notes","label":"Release Notes Team","blurb":"Turns what shipped into notes people read.","group":"Technology","kind":"business","count":3,"rank":12,"look":{"icon":"chip","colour":"teal"}},{"key":"sales-lead-generation","label":"Sales Lead Generation Team","blurb":"Prospects researched and ready to contact.","group":"Marketing and sales","kind":"business","count":5,"rank":13,"look":{"icon":"megaphone","colour":"orange"}},{"key":"family-budget","label":"Family Budget Team","blurb":"Keeps the household budget on track.","group":"Money and paperwork","kind":"personal","count":3,"rank":14,"look":{"icon":"house","colour":"gold"}},{"key":"trip-planner","label":"Trip Planner Team","blurb":"Plans the whole trip, day by day.","group":"Plans and projects","kind":"personal","count":3,"rank":15,"look":{"icon":"compass","colour":"purple"}},{"key":"home-paperwork","label":"Home Paperwork Team","blurb":"Files and reminds you of every bill and form.","group":"Money and paperwork","kind":"personal","count":3,"rank":16,"look":{"icon":"folder","colour":"gold"}},{"key":"invoice-reader","label":"Invoice Reader","blurb":"Reads each invoice and fills in the details.","group":"Numbers","kind":"module","module":true,"count":1,"rank":0,"look":{"icon":"coins","colour":"green"}},{"key":"meeting-notes","label":"Meeting Notes","blurb":"Turns a meeting into notes and next steps.","group":"Running the work","kind":"module","module":true,"count":1,"rank":0,"look":{"icon":"gear","colour":"slate"}},{"key":"slide-maker","label":"Slide Maker","blurb":"Makes a clean deck from your outline.","group":"Content and media","kind":"module","module":true,"count":1,"rank":0,"look":{"icon":"pen","colour":"pink"}},{"key":"csv-cleaner","label":"CSV Cleaner","blurb":"Tidies a messy export into clean rows.","group":"Numbers","kind":"module","module":true,"count":1,"rank":0,"look":{"icon":"coins","colour":"green"}}]}
        """#.utf8)) else { return false }
        catalogue = c
        draft.model = c.defaultModel?.key ?? ""
        marketArt.sample = { id in UIImage(contentsOfFile: dir + "/market-art/" + id + ".webp") }
        marketLayout = layout
        marketItems = items
        marketOn = true
        switch at {
        case "marketsingle": marketSide = .single
        case "marketfinance": marketSide = .single; path = [.marketCategory("c:Finance")]
        case "marketagent": marketSide = .single; path = [.marketCategory("c:Finance"), .marketAgent("role:bookkeeper")]
        default: break
        }
        return true
    }
    #endif

    /// Add this agent: a ready-made role goes to Set up with that role chosen (its caution was on the page before it);
    /// one of the catalogue's single agents is made the way a team is, so it goes to the team screen on it.
    fileprivate func addMarketAgent(_ item: Market.Item) {
        if item.kind == .role {
            fromMarket = false
            dropImported()   // an imported file's words, if the person imported one and came back, are not this role's
            draft.kind = .single
            draft.roleKey = item.createKey
            fillLabel()
            path.append(.setup)
        } else {
            startMarketTeam(item.key)
        }
    }
}
