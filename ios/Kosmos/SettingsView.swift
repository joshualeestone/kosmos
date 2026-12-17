import LocalAuthentication
import SwiftUI

// kosmos#7010 (slice 10 of #6838): the native Settings tab. The phone switches (the computer's own setting, read and
// written as the board's Settings does), the computer this phone shows, Face ID (only while the app asks for it), the
// Kosmos+ account (native since kosmos#8959 slice B1a, AccountView; deleting it on the Kosmos+ website, kosmos#9725), every board
// Settings section a phone can use (kosmos#8959 D1, D2), and one row to the board's own Settings for the three that are about
// the computer itself: Kosmos+ on this computer, Advanced and Computer (the D3 decision on the card). The logic is SettingsLogic.swift.
struct SettingsView: View {
    let coordinator: URL
    // The board's own Settings, shown under Today (AppTabs.barTab).
    let openBoardSettings: () -> Void
    // kosmos#8959 slice B1a: the account screen signed this iPhone out (already ended on Kosmos+, or the person chose
    // this iPhone only), with the session it held.
    let signedOut: (String) -> Void
    // The session signed in now, and a count bumped on every sign-in change (AccountView reads both).
    let currentSession: () -> String?
    // kosmos#8959 slice B1b: setting up a second step renewed the session (old, fresh); the app keeps the fresh one.
    let renewed: (String, String) -> Bool
    let accountGeneration: Int
    // kosmos#7266 slice B: the person on the shown computer, for the page's top (BoardClient.youName / youPicture).
    var youName: String? = nil
    var youPicture: Data? = nil
    // kosmos#8959 slice D1d1: opens an agent's chat, as a push tap does (a Prompter check-in in Automation).
    var openAgent: (PushBridge.AgentTarget) -> Void = { _ in }
    // kosmos#9670 slice 3: the account's computers and whether each allowed this iPhone (Board.settingsAllowRows), the
    // code being shown while one is asked, and Ask (BoardClient.askOne).
    var computers: [Board.AllowRow] = []
    var allowCode: String? = nil
    var askComputer: (String) -> Void = { _ in }
    // kosmos#9745: the icon number is off in iOS while notifications are on (PushNotificationManager.badgesOff), and a
    // fresh read of that on each visit and on each return to the front (a change made in iOS Settings is seen then).
    var badgesOff: Bool = false
    var rereadPermission: () -> Void = {}

    private enum Load: Equatable {
        case reading
        case signedOut
        case noComputer
        case loaded(Settings.PhoneNotify)
        case failed(String)
    }

    @AppStorage(Board.showDiagnosticsKey) private var showDiagnostics = Board.showDiagnosticsDefault   // kosmos#9833
    @AppStorage(RoomView.earlierListKey) private var roomsEarlier = false   // kosmos#9644: rooms back on the old list
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase   // kosmos#9745: back from iOS Settings, read the Badges switch again
    @State private var load: Load = .reading
    // The switch being saved and the value the person chose for it, shown until the computer answers.
    @State private var saving: (key: String, on: Bool)?
    @State private var note: String?
    @State private var mac: Settings.Mac?
    // Bumped by every write, so a read that started before it cannot paint the older state over the newer one.
    @State private var generation = 0
    // #8625: the people from outside this Kosmos the person blocked; nil until read (or when the read failed).
    @State private var blockedList: [Settings.Blocked]?
    @State private var blockedNote: String?

    private static var sample: Bool {
        #if DEBUG
        // The Agents tab's Debug sample switch (BoardClient): Settings shows a sample computer with it, for screenshots.
        return ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1"
        #else
        return false
        #endif
    }

    final class HeightBox { var value: CGFloat = 0 }
    @State private var listHeight = HeightBox()   // kosmos#9832: a reference, so a size change never redraws Settings

    var body: some View {
        NavigationView {
            ScrollViewReader { scroller in
                List {
                    profile
                    notifications
                    // kosmos#9745: this iPhone's own iOS switch, so its own section (the one above is the computer's).
                    if badgesOff { Section { badgesOffRow } }
                    computer
                    // Only while the app really asks for it: the lock is off by default (KosmosConfig.requireBiometricUnlock,
                    // a product decision still open, #718), and a line saying it is on would be untrue.
                    if KosmosConfig.requireBiometricUnlock { security }
                    plusComputers
                    account
                    // kosmos#9832: below the account section (Mona's design put it above Chat, which #9857 took out). A
                    // step re-lays every section at the new size, and the list does not keep the row where it was: on the
                    // simulator, after a few taps on plus, the row had left the top of the screen. So each step puts the
                    // row at the nearest of the top, middle and bottom of the list (TextSize.holdPlace; the list honours
                    // only those three), the middle when its place is unknown, with no animation (a settle under a
                    // repeating tap reads as wobble). After the first step it holds there.
                    TextSizeSection(stepped: { was in
                        guard !was.isNull else { return }   // not a tap on this row: nothing to hold
                        let to = TextSize.holdPlace(rowTop: Double(was.minY), rowHeight: Double(was.height), viewport: Double(listHeight.value))
                        let anchor: UnitPoint = to == .top ? .top : (to == .bottom ? .bottom : .center)
                        DispatchQueue.main.async {
                            var quiet = Transaction(); quiet.disablesAnimations = true
                            withTransaction(quiet) { scroller.scrollTo(TextSizeSection.rowId, anchor: anchor) }
                        }
                    })
                    blocked
                    board
                    diagnostics
                    about
                    deleteAccount
                }
                .listStyle(.insetGrouped)
                // kosmos#9832: the Text size row's place is read in the list's own space, against the list's height.
                .coordinateSpace(name: TextSizeSection.listSpace)
                .background(GeometryReader { g in
                    Color.clear.onAppear { listHeight.value = g.size.height }
                        .onChange(of: g.size.height) { listHeight.value = $0 }
                })
                .scrollContentBackground(.hidden)
                .modifier(TopOnTheBarLine())
                // A switch that is on reads as on in both modes: the app's ink tint made it black in light and
                // near-white on a white knob in dark. The system green is what the 19 Oct design drew (p6-settings).
                .tint(Color(UIColor.systemGreen))
                .background(Palette.ground.ignoresSafeArea())
                // kosmos#7487 (Josh 10-28 09:36): no "Settings" title at all (only the Settings tab leads here), so no bar;
                // the profile picture is the first thing, at the top of the safe area. kosmos#7346 still holds: a solid
                // strip of ground behind the status bar, so no row shows through it, and the same soft fade below it.
                .toolbar(.hidden, for: .navigationBar)
                .overlay(alignment: .top) {
                    Color.clear.frame(height: 0)
                        .background(Palette.ground.ignoresSafeArea(edges: .top))
                        .allowsHitTesting(false).accessibilityHidden(true)
                }
                .kosmosTopFade()
                .dotsRefresh { await read() }
                .onAppear {
                    #if DEBUG
                    // Screenshots of the lower sections (KOSMOS_SAMPLE_SCROLL=account, a Debug build only).
                    // kosmos#9670 slice 3: =plus for the Kosmos+ computer list.
                    // kosmos#9832: =text-size for the Text size section (TextSizeUITests).
                    if Self.sample, let to = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SCROLL"], to == "account" || to == "plus" || to == "delete" || to == "text-size" {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { scroller.scrollTo(to, anchor: .top) }
                    }
                    #endif
                }
            }
        }
        .navigationViewStyle(.stack)
        .task { await read() }
        // kosmos#9745: on each visit, and on coming back to the front (from iOS Settings, where the line's button goes).
        .onAppear { rereadPermission() }
        .onChange(of: scenePhase) { phase in if phase == .active { rereadPermission() } }
    }

    // MARK: Profile (kosmos#7266 slice B)

    // The person's picture and name on top, as a profile page; every setting under it. The picture and the name are
    // the computer's own ("You" on the board): they are changed there, which the footer says.
    private var profile: some View {
        Section {
            VStack(spacing: 10) {
                Group {
                    if let picture = YouFace.profileImage(youPicture) {
                        Image(uiImage: picture).resizable().scaledToFill()
                    } else if let letter = Board.youLetter(youName) {
                        // Mona Lisa's review: the person's letter on the avatar cream, as an agent with no picture.
                        ZStack {
                            Palette.avatarFill
                            Text(letter).font(.system(size: 36, weight: .semibold)).foregroundColor(Palette.avatarLetter)
                        }
                    } else {
                        Image(systemName: "person.crop.circle.fill").resizable().scaledToFit().foregroundColor(Palette.secondary)
                    }
                }
                .frame(width: 88, height: 88)
                .clipShape(Circle())
                .accessibilityHidden(true)
                Text(youName ?? "You").font(.title2.weight(.semibold)).foregroundColor(Palette.primary)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
            }
            .frame(maxWidth: .infinity)
            .modifier(ProfileRowTop())
            .listRowBackground(Color.clear)
        } footer: {
            Text("Your name and picture come from your computer. Change them in your Profile in the board's Settings.")
                .font(.footnote).foregroundColor(Palette.secondary).frame(maxWidth: .infinity, alignment: .center)
                .multilineTextAlignment(.center)
        }
    }

    // MARK: Notifications

    @ViewBuilder private var notifications: some View {
        Section {
            switch load {
            case .reading:
                HStack(spacing: 10) {
                    SweepDots(scales: false)
                    Text("Reaching your computer…").font(.footnote).foregroundColor(Palette.secondary)
                }
            case .signedOut:
                Text("Sign in to Kosmos+ first, then your computer's phone settings show here.")
                    .font(.subheadline).foregroundColor(Palette.secondary)
            case .noComputer:
                Text("Open the Agents tab to connect to your computer, then its phone settings show here.")
                    .font(.subheadline).foregroundColor(Palette.secondary)
            case .failed(let why):
                VStack(alignment: .leading, spacing: 8) {
                    Text(why).font(.subheadline).foregroundColor(Palette.secondary)
                    Button("Try again") { Task { await read() } }
                }
            case .loaded(let s):
                switchRow(s, kind: nil)
                if Settings.kindsShown(s) {
                    ForEach(Settings.Kind.allCases, id: \.self) { kind in switchRow(s, kind: kind) }
                }
            }
        } header: {
            Text("Phone notifications")
        } footer: {
            if let note {
                Text(note).font(.footnote).foregroundColor(Palette.dangerWord)
            } else if case .loaded = load {
                Text("These are your computer's own settings, the same as in Settings on its board.")
                    .font(.footnote).foregroundColor(Palette.secondary)
            }
        }
    }

    // kosmos#9745: iOS hides the number on the Kosmos icon without a word when its Badges switch is off. One line and
    // the way to it: iOS's own page for Kosmos's notifications (iOS 16, the app's lowest, has the link).
    private var badgesOffRow: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("The number on the Kosmos icon is off in iOS Settings.")
                .font(.subheadline).foregroundColor(Palette.primary)
                .fixedSize(horizontal: false, vertical: true)
            Button("Open iOS Settings") {
                if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
            }
        }
        .accessibilityIdentifier("settings-badges-off")   // the line and its button stay two VoiceOver stops
    }

    private func key(_ kind: Settings.Kind?) -> String { kind?.rawValue ?? "master" }

    private func switchRow(_ s: Settings.PhoneNotify, kind: Settings.Kind?) -> some View {
        let k = key(kind)
        let chosen: Bool? = saving?.key == k ? saving?.on : nil
        return Toggle(isOn: Binding(
            // While it saves, the switch shows what the person chose; then what the computer says.
            get: { chosen ?? (kind.map { s.isOn($0) } ?? s.on) },
            set: { on in Task { await write(kind: kind, on: on) } }
        )) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(kind?.label ?? Settings.masterLabel).foregroundColor(Palette.primary)
                    if chosen != nil { SweepDots(size: 16, label: "Loading", scales: false) }
                }
                if kind == nil {
                    Text(Settings.masterNote(s)).font(.footnote).foregroundColor(Palette.secondary)
                } else if let hint = kind?.hint {
                    Text(hint).font(.footnote).foregroundColor(Palette.secondary)
                }
            }
        }
        // One save at a time; the master also waits until the computer could act on it.
        .disabled(saving != nil || (kind == nil && !Settings.masterEnabled(s)))
    }

    // MARK: Computer

    @ViewBuilder private var computer: some View {
        if let mac {
            Section {
                HStack {
                    Text("Showing").foregroundColor(Palette.primary)
                    Spacer()
                    Text(mac.name).foregroundColor(Palette.secondary)
                }
                .accessibilityElement(children: .combine)
            } header: {
                Text("Computer")
            }
        }
    }

    // MARK: Security

    @ViewBuilder private var security: some View {
        Section {
            HStack {
                Label(Self.biometry.title, systemImage: Self.biometry.symbol).foregroundColor(Palette.primary)
                Spacer()
                Text("On").foregroundColor(Palette.secondary)
            }
            .accessibilityElement(children: .combine)
        } header: {
            Text("Security")
        } footer: {
            Text("Kosmos asks for \(Self.biometry.inSentence) each time it opens, so only you can see your agents.")
                .font(.footnote).foregroundColor(Palette.secondary)
        }
    }

    private static var biometry: (title: String, inSentence: String, symbol: String) {
        let context = LAContext()
        _ = context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
        switch context.biometryType {
        case .touchID: return ("Touch ID", "Touch ID", "touchid")
        case .faceID: return ("Face ID", "Face ID", "faceid")
        default: return ("Passcode", "your passcode", "lock")
        }
    }

    // MARK: Kosmos+: each computer and this iPhone (kosmos#9670 slice 3)

    // The sign-in's "You can ask them again later in Settings, Kosmos+": every computer, whether it allowed this iPhone,
    // and Ask on one that has not. Shown only when there is a computer to list.
    @ViewBuilder private var plusComputers: some View {
        if !computers.isEmpty {
            Section {
                ForEach(computers, id: \.address) { row in computerRow(row) }
                if let code = allowCode, computers.contains(where: { $0.state == .asking }) {
                    HStack {
                        Text("Code").foregroundColor(Palette.secondary)
                        Spacer()
                        Text(code).font(.system(.body, design: .monospaced).weight(.semibold)).foregroundColor(Palette.primary)
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Code \(code.map { String($0) }.joined(separator: " "))")
                    .accessibilityIdentifier("settings-allow-code")
                }
            } header: {
                Text("Kosmos+").id("plus")
            } footer: {
                Text(Board.settingsAllowFooter).font(.footnote).foregroundColor(Palette.secondary)
            }
        }
    }

    private func computerRow(_ row: Board.AllowRow) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(row.name).foregroundColor(Palette.primary)
                Text(row.state == .asking ? Board.allowAskingLine(row.name) : Board.settingsAllowWord(row.state))
                    .font(.footnote).foregroundColor(Palette.secondary)
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("\(row.name), \(row.state == .asking ? Board.allowAskingLine(row.name) : Board.settingsAllowWord(row.state))")
            .accessibilityIdentifier("settings-computer-\(row.name)")
            Spacer(minLength: 0)
            if row.state == .asking {
                // The row's label already says it is being asked (as on the sign-in row).
                SweepDots(colour: Palette.plusBlue, label: Board.allowWord(.asking), scales: false).accessibilityHidden(true)
            } else if row.state == .allowed {
                Image(systemName: "checkmark.circle.fill").foregroundColor(Palette.plusBlue).accessibilityHidden(true)
            } else if Board.settingsCanAsk(row, in: computers) {
                // The 44 pt target inside the label (AllowListUITests found the outside frame left it at the word's size).
                Button { askComputer(row.address) } label: {
                    Text("Ask").foregroundColor(Palette.link).frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Ask \(row.name)")
                .accessibilityIdentifier("settings-ask-\(row.name)")
            }
        }
    }

    // MARK: Account

    @ViewBuilder private var account: some View {
        Section {
            // kosmos#8959 slice B1a: native, where the web page used to open.
            NavigationLink {
                AccountView(coordinator: coordinator, signedOut: signedOut, currentSession: currentSession, renewed: renewed,
                            accountGeneration: accountGeneration, sample: Self.sample)
            } label: {
                Text("Your Kosmos+ account").foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-account")
            // kosmos#9471: the same screen, with its Sign out section first.
            NavigationLink {
                AccountView(coordinator: coordinator, signedOut: signedOut, currentSession: currentSession, renewed: renewed,
                            accountGeneration: accountGeneration, sample: Self.sample, signOutFirst: true)
            } label: {
                Text("Sign out").foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-sign-out")
        } header: {
            Text("Account").id("account")
        }
    }

    // MARK: The board's own Settings

    // MARK: This phone's diagnostics

    // kosmos#9833 (Josh 12-03): diagnostic notes show only while this is on. Off by default; only what is shown changes.
    // A setting of this phone, not of the board.
    private var diagnostics: some View {
        Section {
            Toggle(Board.diagnosticsSwitchWord, isOn: $showDiagnostics).foregroundColor(Palette.primary)
                .accessibilityIdentifier("settings-show-diagnostics")
            // kosmos#9644: shown only while diagnostics are, so it never reads as a list switch to everyone (kosmos#9857).
            // Turning diagnostics off turns it off too, so nobody is left on the old list by a row they cannot see.
            if showDiagnostics {
                VStack(alignment: .leading, spacing: 4) {
                    Toggle(Board.roomsEarlierWord, isOn: $roomsEarlier).foregroundColor(Palette.primary)
                        .accessibilityIdentifier("settings-rooms-earlier")
                    Text(Board.roomsEarlierFooter).font(.footnote).foregroundColor(Palette.secondary)
                }
            }
        } header: {
            Text("Diagnostics")
        } footer: {
            Text(Board.diagnosticsFooter).font(.footnote).foregroundColor(Palette.secondary)
        }
        .onChange(of: showDiagnostics) { on in if !on { roomsEarlier = false } }
    }

    // kosmos#9857 (Josh 12-03, build 84): the Chat section held only the New chat list switch, which is gone; an agent's
    // chat always opens on the new list (the old one is deleted, kosmos#9864).

    // #8625 (App Store guideline 1.2): who is blocked, and Unblock. Shown once read; a failed read shows nothing rather
    // than an empty list that would read as "no one".
    @ViewBuilder private var blocked: some View {
        if let list = blockedList {
            Section {
                if list.isEmpty {
                    Text("No one is blocked.").foregroundColor(Palette.secondary)
                }
                ForEach(list) { person in
                    HStack {
                        Text(person.name).foregroundColor(Palette.primary)
                        Spacer()
                        Button("Unblock") { Task { await unblock(person) } }
                            .accessibilityLabel("Unblock " + person.name)
                    }
                    .frame(minHeight: 44)
                }
            } header: {
                Text("Blocked")
            } footer: {
                Text(blockedNote ?? "People from outside your Kosmos you blocked in a shared room. Their messages (the person, their agents and their other computers) are hidden on this phone and on the computer it shows.")
                    .font(.footnote).foregroundColor(Palette.secondary)
            }
        }
    }

    @MainActor private func readBlocked() async {
        guard let mac, let r = Settings.blockedRequest(mac) else { blockedList = nil; return }
        let (status, data) = await send(r)
        guard !Task.isCancelled else { return }
        blockedList = Settings.blocked(status: status, data: data)
    }

    @MainActor private func unblock(_ person: Settings.Blocked) async {
        guard let mac, let r = Settings.unblockRequest(mac, account: person.account) else { return }
        let (status, _) = await send(r)
        blockedNote = (200...299).contains(status) ? person.name + " is unblocked." : "We could not unblock " + person.name + ". Try again in a moment."
        if (200...299).contains(status) { NotificationCenter.default.post(name: .kosmosUnblocked, object: nil) }   // rooms let them back
        await readBlocked()
    }

    @ViewBuilder private var board: some View {
        Section {
            // kosmos#8959 slice D1a: the board's Automation box, native. The board row stays for the rest until their
            // own slices land (D1b to D2 on the card).
            NavigationLink {
                AutomationView(mac: mac, sample: Self.sample, finding: load == .reading, signedOut: load == .signedOut, openAgent: openAgent)
            } label: {
                Text("Automation").foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-automation")
            // kosmos#8959 slice D1b1: the board's Global skills, native.
            NavigationLink {
                GlobalSkillsView(mac: mac, sample: Self.sample, finding: load == .reading, signedOut: load == .signedOut)
            } label: {
                Text(GlobalSkills.Words.title).foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-global-skills")
            // kosmos#8959 slice D1b2: the board's AI policies, native.
            NavigationLink {
                AIPoliciesView(mac: mac, sample: Self.sample, finding: load == .reading, signedOut: load == .signedOut)
            } label: {
                Text(AIPolicies.Words.title).foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-ai-policies")
            // kosmos#8959 slice D1c2a: the board's Token usage figures, native (its charts are D1c2b).
            NavigationLink {
                UsageView(mac: mac, sample: Self.sample, finding: load == .reading, signedOut: load == .signedOut)
            } label: {
                Text(Usage.Words.title).foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-usage")
            // kosmos#8959 slice D1c1: the board's Updates card, native.
            NavigationLink {
                UpdatesView(mac: mac, sample: Self.sample, finding: load == .reading, signedOut: load == .signedOut)
            } label: {
                Text(Updates.Words.title).foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-updates")
            // kosmos#8959 slice D2a: the board's AI Models, native and read only.
            NavigationLink {
                ModelsView(mac: mac, sample: Self.sample, finding: load == .reading, signedOut: load == .signedOut)
            } label: {
                Text(Models.Words.title).foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-models")
            // kosmos#8959 slice D2b1: the board's Connections, native and read only (what is saved, never the live sweep).
            NavigationLink {
                ConnView(mac: mac, sample: Self.sample, finding: load == .reading, signedOut: load == .signedOut)
            } label: {
                Text(Conn.Words.title).foregroundColor(Palette.primary)
            }
            .accessibilityIdentifier("settings-connections")
            // kosmos#8959 D2c: the row says what it still opens (the D3 decision: these stay on the board).
            Button(action: openBoardSettings) { row("Kosmos+, Advanced and Computer settings", detail: nil) }
                .accessibilityHint("Opens on your computer's board")   // review 2: it leaves the native screens
        } footer: {
            Text("These are on your computer's board: Kosmos+ on this computer (remote access, backup, a company or family), Advanced, and the Computer section.")
                .font(.footnote).foregroundColor(Palette.secondary)
        }
    }

    // kosmos#7266: the credit the Agents tab's icon needs (Font Awesome Free's icons are CC BY 4.0).
    private var about: some View {
        Section {
            // Review 1 nit: the licence linked and its holder named, as CC BY 4.0 asks.
            Text("The Agents icon is from Font Awesome Free, \u{00A9} Fonticons, Inc., used under the [CC BY 4.0 licence](https://creativecommons.org/licenses/by/4.0/).")
                .font(.footnote).foregroundColor(Palette.secondary)
        } header: {
            Text("About")
        }
    }

    // kosmos#9725 (Josh 12-02 15:21 and 15:22): "Delete Account" at the very bottom, opening the Kosmos+ website's deletion
    // page in the browser with the open-outside icon; nothing is deleted inside the app (App Review 5.1.1(v) asks for an
    // entry in the app, and lets it send people to a website to finish).
    private var deleteAccount: some View {
        Section {
            Button {
                openURL(Settings.deleteAccountURL(coordinator: coordinator))
            } label: {
                HStack {
                    Text("Delete Account").foregroundColor(Palette.dangerWord)
                    Spacer()
                    Image(systemName: "arrow.up.forward.square").foregroundColor(Palette.tertiary).accessibilityHidden(true)
                }
            }
            .accessibilityIdentifier("settings-delete-account")
            .accessibilityHint("Opens the Kosmos+ website")
            .id("delete")   // the KOSMOS_SAMPLE_SCROLL target, on the row as the other targets are on a visible element
        } footer: {
            Text("Opens the Kosmos+ website, where you confirm with a code we email you.")
                .font(.footnote).foregroundColor(Palette.secondary)
        }
    }

    private func row(_ title: String, detail: String?) -> some View {
        HStack {
            Text(title).foregroundColor(Palette.primary)
            Spacer()
            if let detail { Text(detail).foregroundColor(Palette.secondary) }
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundColor(Palette.tertiary)
        }
    }

    // MARK: Reading and writing

    private func keptMac() -> Settings.Mac? {
        if Self.sample {
            return Settings.Mac(name: "Studio Mac", url: URL(string: "https://studio.kosmosplus.com/")!, cookie: "sample")
        }
        return Settings.keptMac(stored: SessionKeychain.macSession.load(), session: SessionKeychain.live.load(), coordinator: coordinator)
    }

    // One session for every request here, refusing redirects as the app's own client and the notice extension do, so
    // the computer's cookie can never be carried to another host.
    private static let http = URLSession(configuration: .ephemeral, delegate: RefuseRedirects(), delegateQueue: nil)

    private func send(_ request: URLRequest?) async -> (Int, Data) {
        guard let request else { return (0, Data()) }
        if Self.sample {
            // #8625: the Blocked list's own sample, so a sample build's Settings shows the section.
            if request.url?.lastPathComponent == "blocked" { return (200, Data(#"{"blocked":[{"account":"sample-a","name":"Rowan Hale","at":"2026-11-17T08:00:00.000Z"}]}"#.utf8)) }
            if request.url?.lastPathComponent == "unblock" { return (200, Data(#"{"unblocked":true,"changed":true}"#.utf8)) }
            let s = #"{"available":true,"on":true,"connected":true,"kinds":{"needsYou":true,"replied":true,"postedMention":true,"ready":true,"postedRoom":false},"offByChoice":false,"defaultBecause":null}"#
            return (200, Data(s.utf8))
        }
        guard let (data, response) = try? await Self.http.data(for: request),
              let answer = response as? HTTPURLResponse
        else { return (0, Data()) }
        return (answer.statusCode, data)
    }

    @MainActor private func read() async {
        // kosmos#8054: without this yield, signed out or with no computer kept, the tab stayed on "Reaching your computer".
        // The measurement is on the card.
        await Task.yield()
        let started = generation
        if !Self.sample && SessionKeychain.live.load() == nil { mac = nil; load = .signedOut; return }
        mac = keptMac()
        guard let mac else { load = .noComputer; return }
        if case .loaded = load {} else { load = .reading }
        let (status, data) = await send(Settings.readRequest(mac))
        // A write landed meanwhile: its answer is newer than this one. kosmos#8078: a pull cancelled by leaving the tab is
        // not a failed read; the tab reads again on its way back.
        guard started == generation, !Task.isCancelled else { return }
        if let s = Settings.phoneNotify(status: status, data: data) {
            load = .loaded(s)
            note = nil
        } else {
            load = .failed(Settings.refusal(status: status, data: data, writing: false))
        }
        blockedNote = nil   // #8625: the last Unblock's line goes when Settings is read again
        await readBlocked()
    }

    @MainActor private func write(kind: Settings.Kind?, on: Bool) async {
        guard let mac, saving == nil else { return }
        generation += 1
        saving = (key(kind), on)
        defer { saving = nil }
        let (status, data) = await send(Settings.writeRequest(mac, kind: kind, on: on))
        if let s = Settings.phoneNotify(status: status, data: data) {
            load = .loaded(s)
            note = nil
        } else {
            // Nothing changed on the computer: the switch goes back to what it says, and the footer says why.
            note = Settings.refusal(status: status, data: data, writing: true)
        }
    }
}

private final class RefuseRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

// The profile row's own spacing: on iOS 17 and later no room above the picture but the list's 8 pt; on iOS 16, which
// has no content margins, the row keeps the spacing it had before.
private struct ProfileRowTop: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 17.0, *) {
            content.padding(.bottom, 8).listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 8, trailing: 16))
        } else {
            content.padding(.vertical, 8)
        }
    }
}

// kosmos#7487 build 14 (Mona Lisa): the picture's top on the line of the other tabs' top bar, the safe area plus 8 pt,
// rather than below the inset-grouped list's own top margin (with the profile row's own top inset at 0, ProfileRowTop).
// iOS 16 has no content margins and keeps the list's own.
private struct TopOnTheBarLine: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 17.0, *) {
            content.contentMargins(.top, 8, for: .scrollContent)
        } else {
            content
        }
    }
}
