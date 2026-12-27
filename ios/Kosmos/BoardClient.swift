import Foundation
import ImageIO
import CryptoKit   // kosmos#7810: the kept conversations are filed under a hash
#if canImport(UIKit)
import UserNotifications   // kosmos#9745: the app icon's number
#endif
#if DEBUG && canImport(UIKit)
import UIKit   // the sample chats draw their file pictures (Debug only)
#endif

// kosmos#6838 slice 1: the native connection to the person's Mac. The decisions
// live in BoardLogic.swift (tested); this file only moves bytes and publishes state
// for AgentsView. The app's environment (BoardClient+App.swift) is a private session
// (cookies, cache and credentials in memory, never the web view's) that follows no
// redirect, so the Kosmos+ session and a handoff token only ever go to the host they
// were addressed to. The Mac's session cookie alone is kept between launches, in the
// Keychain (Board.SavedMacSession). ios/LogicTests drives this loop with a fake Mac.
@MainActor
final class BoardClient: ObservableObject {

    enum Phase: Equatable {
        case starting
        case signedOut
        case noMac
        case waitingForAllow(mac: String, code: String?)
        // The Mac's gate refused a sign-in, which it also does for a while after it starts; asked again shortly.
        case connecting(mac: String)
        case denied(mac: String)
        case kosmosPlusDown
        // Kosmos+ itself refused (a 403 on the Mac list or the handoff): not something the Mac's Allow fixes.
        case kosmosPlusRefused
        case unreachable(mac: String)
        // The Mac's gate answered but would not take this iPhone's sign-in (neither waiting for Allow nor denied).
        case macRefused(mac: String)
        // kosmos#4903: a Kosmos cloud machine, which takes only a recent sign-in, and this one is not.
        case signInAgain(mac: String)
        // Review 5: a cloud machine opens only for an iPhone that proved its own key, which only signing in here in the app
        // keeps (relay gate.rs NO_KEY); a sign-in on the web page never does, however recent.
        case signInHere(mac: String)
        // Review 3: the computer is not taking new sign-ins right now; nothing is wrong with this one. `because` is its own
        // sentence when it gave one.
        case macHeld(mac: String, because: String?)
        case live(mac: Board.Mac)

        /// Live, or on its first connect: a list tab shows its own list or wait, not BoardStates (kosmos#8054).
        var liveOrStarting: Bool {
            switch self {
            case .live, .starting: return true
            default: return false
            }
        }

        /// kosmos#8055 review 5: the computer's owner turned this phone away (Deny). An open chat closes on it, as before.
        /// Review 6: only that. "The computer refused" and "Kosmos+ refused" can pass by themselves (a computer just
        /// restarted refuses until it knows its account again; their own screens say "Try again in a moment"), so a chat
        /// is held through them and retries.
        var revoked: Bool {
            if case .denied = self { return true }
            return false
        }
        /// Review 5: a state that ends the run and that waiting can cure; an open chat tries again in these
        /// (Board.heldRetryWait). Not `.unreachable`: its run keeps trying by itself. Review 7: not a computer that said
        /// why it is not taking sign-ins; that reason is shown, as its own screen shows it, and the person decides.
        var retriesUnderChat: Bool {
            switch self {
            case .kosmosPlusDown, .noMac, .macRefused, .kosmosPlusRefused: return true
            case .macHeld(_, let because): return because == nil
            default: return false
            }
        }
        /// Review 7 (Splinter's ruling 12-03 18:59): the two refusals. They can pass by themselves, and they are also what a
        /// phone the computer no longer wants looks like from here, so they get fewer tries, and when those run out the
        /// chat closes (BoardClient.heldGaveUp).
        var refusal: Bool {
            switch self {
            case .macRefused, .kosmosPlusRefused: return true
            default: return false
            }
        }
        /// Review 5: the line above an open chat that has stopped reading, in a state where the computer not answering is
        /// not the reason: what is wrong in the person's words (not `word`, which is for the log and the diagnostic note).
        /// "Kosmos keeps trying." only while it does (`trying`: the tries have not run out); after that, and in the states
        /// only the person can fix, "Go back to ...", left off in two panes, where that screen is beside the chat.
        /// nil: the chat's own line stands.
        func heldChatLine(twoPanes: Bool, trying: Bool = true) -> String? {
            func back(_ what: String) -> String { twoPanes ? "" : " Go back to " + what }
            let more = trying ? " Kosmos keeps trying." : back("try again.")
            switch self {
            case .starting, .connecting, .unreachable, .live: return nil
            case .kosmosPlusDown: return "Not updating. Kosmos+ isn't answering." + more
            case .noMac: return "Not updating. Kosmos can't find your computer." + more
            case .macHeld(_, let because):
                if let because, !because.isEmpty { return "Not updating. " + Board.gateSentence(because) + back("try again.") }
                return "Not updating. Your computer isn't taking sign-ins right now." + more
            case .waitingForAllow: return "Not updating. Your computer is asking you to allow this phone." + back("see how.")
            case .signInAgain, .signInHere: return "Not updating. Your computer needs you to sign in again." + back("do it.")
            case .signedOut: return "Not updating. You are signed out."
            case .denied: return "Not updating. Your computer did not let this phone in."
            case .macRefused: return "Not updating. Your computer did not let this phone in just now." + more
            case .kosmosPlusRefused: return "Not updating. Kosmos+ did not let this phone in just now." + more
            }
        }

        /// kosmos#8055: the phase in a few plain words, no computer's name, for the device log and the diagnostic note.
        var word: String {
            switch self {
            case .starting: return "starting"
            case .signedOut: return "signed out"
            case .noMac: return "no computer"
            case .waitingForAllow: return "waiting for Allow"
            case .connecting: return "connecting"
            case .denied: return "not allowed"
            case .kosmosPlusDown: return "Kosmos+ not answering"
            case .kosmosPlusRefused: return "Kosmos+ refused"
            case .unreachable: return "computer not answering"
            case .macRefused: return "the computer refused"
            case .signInAgain: return "sign in again"
            case .signInHere: return "sign in here"
            case .macHeld: return "the computer is not taking sign-ins"
            case .live: return "live"
            }
        }

        /// kosmos#9111: what the sign-in screen does with this phase while it waits for the Mac. ContentView starts this
        /// run from that screen, so the phone knocks at the Mac's gate there (before, only the Agents tab knocked, after
        /// "Continue to the app", and a person who waited as told waited for ever). The gate's own code wins over the
        /// one Kosmos+ gave: a gate with the board-v2 marker answers a keyed code, which is the one the Mac shows
        /// (kosmos-relay proxy.rs), named with its Mac, since an account with two Macs knocks at one of them. Let in: the
        /// screen moves on. A run that gave up (the Mac or Kosmos+ not answering, a refusal a new handoff may cure, no
        /// computer yet): knock again shortly, or the wait is endless once more.
        /// The gate's no (rounds 3 to 5): one answer can be OLD (Kosmos+ turns a no into a fresh Allow when the person
        /// signs in again, and the Mac's denied list catches up at its next poll, every 5 s, at most 20 s each:
        /// kosmos-relay lib.rs PENDING_POLL_SECS, proxy.rs kosmos#6407) or REAL and never told to Kosmos+ (a board-v2
        /// Mac's "Not me" is local only, devices.rs drop_waiting, and turns the key away for 24 hours). The two answer
        /// the same bytes, so time tells them apart: knocked again until the gate has said no without a break for
        /// `realNoSeconds`, then the screen says so at the next knock (the knocks are 15, 30, 60 s apart, so about 105 s
        /// after the first no).
        enum AllowScreen: Equatable { case keep, code(String, mac: String), done, denied, knockAgain }
        static let realNoSeconds: Double = 60
        /// `gateNoFor`: how long the gate has said no without a break (0 at the first no).
        func allowScreen(step: SignIn.Step, gateNoFor: Double = 0) -> AllowScreen {
            let gateNo: AllowScreen = gateNoFor >= Self.realNoSeconds ? .denied : .knockAgain
            switch step {
            case .allow(let shown, true):
                switch self {
                case .live: return .done
                case .waitingForAllow(let mac, let code?) where code != shown: return .code(code, mac: mac)
                case .denied: return gateNo
                default: return endedRun ? .knockAgain : .keep
                }
            case .denied(asking: true):
                // Asked again after an earlier no: the same knock, so a yes now moves the screen on.
                if case .live = self { return .done }
                if case .denied = self { return gateNo }
                return endedRun ? .knockAgain : .keep
            default: return .keep
            }
        }

        /// The phases a run ends on without a person's answer, where a later run may get through. Not signed out (no
        /// session to knock with), not Kosmos+'s refusal of this iPhone, not the Mac's no, and not sign in again or sign
        /// in here (only the person can cure those, in the app).
        var endedRun: Bool {
            switch self {
            case .unreachable, .macRefused, .macHeld, .kosmosPlusDown, .noMac: return true
            default: return false
            }
        }

        /// Whether the sign-in screen's step is one that waits for the Mac, so the run knocks while it shows.
        static func knocks(during step: SignIn.Step) -> Bool {
            switch step {
            case .allow(_, true), .denied(asking: true): return true
            default: return false
            }
        }

        /// kosmos#8055 (reviews 4, 5, 7): the brief states, the ones the client leaves by itself:
        /// starting (a reconnect, often with no agents yet), connecting, the computer not answering (retried every 15 s), and
        /// live. Every other phase needs the person (Try again, Allow, sign in) on the connection screen. Since 12-03 those
        /// no longer close an open chat in one column (Board.keepsPageUnderOpen); in two panes, where the list has its own
        /// pane, the page is still kept through these brief ones only.
        var passing: Bool {
            switch self {
            case .starting, .connecting, .unreachable, .live: return true
            default: return false
            }
        }

        /// The phases in which a list already on screen stays (kosmos#8054), the ones AgentsView.shownList keeps.
        var keepsList: Bool {
            switch self {
            case .starting, .connecting, .unreachable, .live: return true
            default: return false
            }
        }
    }

    // What the client needs from the world, so ios/LogicTests can drive the loop with a fake Mac, clock and waits.
    struct Environment {
        // nil when no answer came at all (no network, a timeout).
        var send: (URLRequest) async -> (Data, HTTPURLResponse)?
        var sleep: (TimeInterval) async -> Void
        var now: () -> Date
        var defaults: UserDefaults
        // Where an opened file is saved for Quick Look (#7016): the app's temporary folder, which iOS clears, and a
        // folder of their own in ios/LogicTests so they never touch this Mac's.
        var files: URL = FileManager.default.temporaryDirectory.appendingPathComponent("chat-files", isDirectory: true)
        // kosmos#7071: a request whose body is the file on disk at that address, read as it goes (never held in
        // memory: a file may be 100 MB). nil when no answer came.
        var upload: (URLRequest, URL) async -> (Data, HTTPURLResponse)? = { _, _ in nil }
        // Where picked files are copied before they are sent (a folder of their own per file, removed once sent).
        var uploads: URL = FileManager.default.temporaryDirectory.appendingPathComponent("chat-uploads", isDirectory: true)
        // kosmos#7337: this iPhone's device key (#7042's, from the sign-in), proved at each computer's gate. nil: none,
        // and the session is sent as before.
        var deviceKey: () -> SignIn.DeviceKey? = { nil }
        // kosmos#7677: where agents' pictures are kept between launches, one folder per computer: the app's caches folder
        // (iOS may empty it; the pictures are then fetched again), and a folder of their own in ios/LogicTests.
        var avatars: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("agent-avatars", isDirectory: true)
        // kosmos#7810: the last read of each conversation, so an open draws it at once (offline too) before the Mac
        // answers. The app's caches folder (iOS may empty it), a folder of their own in ios/LogicTests.
        var threads: URL = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("chat-threads", isDirectory: true)
    }

    @Published private(set) var phase: Phase = .starting {
        // kosmos#8055 review 7: live again, the tries under a chat start over, whether or not a chat is open to see it.
        didSet { if case .live = phase, heldAnyTries || heldGaveUp { heldRefusalTries = 0; heldOutageTries = 0; heldGaveUp = false } }
    }
    @Published private(set) var agents: [Board.Agent] = []
    // kosmos#11766: the chats on screen, each by its own id, newest last; set and cleared by each chat itself
    // (chatShown, chatHidden). By id, so a chat closing in one tab never takes away another tab's chat of the same agent.
    @Published private(set) var chatsShown: [(id: UUID, session: String)] = []
    // The agent whose chat is on screen: its unread replies are not counted on its row or the tab's badge (Board.noticeCount).
    var chatOnScreen: String? { chatsShown.last?.session }
    func chatShown(_ id: UUID, session: String) { chatsShown.removeAll { $0.id == id }; chatsShown.append((id: id, session: session)) }
    func chatHidden(_ id: UUID) { chatsShown.removeAll { $0.id == id } }
    // kosmos#7342 review 1: whether the Agents list is shown as not updating (one rule for the list and its tab badge).
    // A list already read stays on screen while the app reconnects or the Mac does not answer, and a list from an
    // earlier read is not current until the first new read.
    var agentsListStale: Bool {
        switch phase {
        case .starting, .connecting, .unreachable: return true
        case .live: return !fresh
        default: return false
        }
    }
    @Published private(set) var updatedAt: Date?
    // Counts the re-sorts applied (appear, pull to refresh). Today re-takes its held order on this, never on any
    // update: a live read landing during a pull carries the old order and the old stars.
    @Published private(set) var sortEpoch = 0
    // True once the shown list was read in this run (after the tab appears or the app returns); until then the list
    // is from an earlier read and is drawn as not current.
    @Published private(set) var fresh = false
    /// kosmos#8055: who the kept chat belongs to: a hash of the Kosmos+ session's fingerprint with the computer's address,
    /// so this phone's defaults never hold the session's own fingerprint (as threadFile hashes it again). Nil before a
    /// computer is reached.
    var keptChatOwner: String? { admitted.map { Board.owner(of: Board.owner(of: $0.session) + "\n" + ($0.url.host ?? "")) } }
    /// kosmos#8055: whether the Agents tab has had its first look under this client (a reopen happens only on that one).
    var launchReopenLooked = false
    // Who the shown list belongs to (a fingerprint of the Kosmos+ session it was read under).
    private var shownOwner: String?
    // Agent pictures by session name, fetched through this client's own session (the board's route needs it).
    @Published private(set) var pictures: [String: Data] = [:]
    private var pictureVersions: [String: String] = [:]
    // kosmos#7677: when each shown picture was fetched, and the computer whose kept pictures are loaded (nil: none yet).
    private var pictureFetchedAt: [String: Date] = [:]
    private var picturesLoadedFor: String?
    // The list is re-sorted when it appears and on pull to refresh; live updates keep the order (Mona's spec).
    private var resortNext = true
    // The first read that may apply the re-sort asked for: an older one, still in the air, may not.
    private var resortFrom = 0
    // #7034: the person's starred agents as last read from a Mac, by its address. Read when the list is re-sorted; an
    // answer that cannot be read keeps the last ones, and one Mac's stars never order another's list.
    private var stars: (mac: String, names: Set<String>)?
    // The stars of the Mac the shown list came from (Today orders its Needs you cards by them).
    var shownStars: Set<String>? {
        #if DEBUG
        if let sample = Self.sampleStars { return sample }
        #endif
        return stars?.mac == shownMac?.address ? stars?.names : nil
    }
    #if DEBUG
    // Design shots only: KOSMOS_SAMPLE_STARS=<agent,agent> (or an empty value) gives the sample agents stars that are
    // known, so the chat header's star shows (it waits for a known list, kosmos#7034). The sample has no computer.
    // Review 1: only with the sample agents (KOSMOS_SAMPLE_AGENTS=1), so a Debug run against a real computer never has
    // its real stars replaced by a fixed list.
    static let sampleStars: Set<String>? = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1"
        ? ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_STARS"].map { Set($0.split(separator: ",").map(String.init)) }
        : nil
    #endif
    // kosmos#7034: starring from the phone. The star shows and the row moves at once, as on the board; the board's answer
    // (the whole saved list) then decides, and a star that did not save goes back, with the board's own words why. One
    // save at a time per agent: a second press while one is out waits for nothing and is ignored.
    @Published private(set) var starNote: String?
    // build 11 review 2: the agent the note is about, so a chat says it only for that agent.
    @Published private(set) var starNoteAgent: String?
    @Published private(set) var starring: Set<String> = []
    // kosmos#8706 (Josh 11-18, the board's #8705): a press that stars an agent plays a small burst on its star, once. This
    // is which agent and which press, set as the press starts (the star shows at once, as the board's does) and cleared if
    // that star did not save. Only a press on this phone sets it: a star read from the board never bursts.
    // `delay`: a star chosen from the long-press menu waits for the menu to close over the row before it plays.
    struct StarBurst: Equatable {
        let session: String; let id: Int; let at: Date; var delay: TimeInterval = 0
        // Whether a star view may still start this burst, asked by the view as it would play. It bounds how late a FIRST
        // play may begin (a view drawn long after the press plays nothing); StarBurstsPlayed is what stops a replay.
        // kosmos#8708: counted from when the burst is due (the press plus its wait), so a view rebuilt during the wait may
        // still take it over.
        func fresh(now: Date = Date()) -> Bool { now.timeIntervalSince(at) < delay + BoardClient.starBurstWindow }
        // What is left of the wait for a view that schedules it now: all of it at the press, none once it is due.
        func remaining(now: Date = Date()) -> TimeInterval { max(0, delay - now.timeIntervalSince(at)) }
    }
    @Published private(set) var starBurst: StarBurst?
    // nonisolated: a constant StarBurst (a plain value) reads from any context.
    nonisolated static let starBurstWindow: TimeInterval = 0.3
    // The press that just starred this agent, or nil for any other agent and after an unstar or a failed save.
    func burst(for session: String) -> StarBurst? { starBurst?.session == session ? starBurst : nil }
    // Review 1: every star press is numbered. A re-sort's own stars read that began before a press (or lands while one is
    // out) is not taken, or it would put back the list from before the press; and an answer older than the newest
    // press changes only its own agent, never the whole list.
    private var starWrites = 0
    // Review 2: bumped when a press starts AND when it ends, so a read that began while a press was out is not taken
    // either (the board may have answered it before applying the press).
    private var starEvents = 0
    func isStarred(_ session: String) -> Bool { shownStars?.contains(session) == true }
    // build 11 review 1: a press is offered only once this computer's stars have been read. Before that the star would
    // show an outline for a starred agent, and a press would build on an empty list (a failed save would leave it so).
    var canStar: Bool {
        #if DEBUG
        if Self.sampleStars != nil { return true }
        #endif
        return shownMac != nil && shownStars != nil
    }
    // build 11 review 2: a chat opened before the stars were read (from a notification, or after a failed read) asks
    // once, so its star appears instead of waiting for the Agents list's next re-sort. Taken only if no press began or
    // ended meanwhile, as a re-sort's read is.
    private var readingStars = false   // review 3: one such read at a time
    func readStarsIfUnknown() async {
        guard shownStars == nil, !readingStars, let mac = shownMac else { return }
        readingStars = true
        defer { readingStars = false }
        let epoch = chatEpoch, events = starEvents
        let answer = await throughMac { Board.starsRequest(mac: $0) }
        guard epoch == chatEpoch, shownMac?.address == mac.address, shownStars == nil, starsReadStillGood(since: events),
              let answer, (200...299).contains(answer.1.statusCode), let names = Board.parseStars(answer.0) else { return }
        showStars(names, mac: mac.address)
    }
    func toggleStar(_ session: String, burstDelay: TimeInterval = 0) async {
        guard canStar, let mac = shownMac, !starring.contains(session) else { return }   // review 2: the swipe too
        let on = !isStarred(session)
        let epoch = chatEpoch
        starWrites += 1
        starEvents += 1
        let mine = starWrites
        starring.insert(session)
        // Review 3: a press from before a computer or account switch leaves nothing behind (forgetChats cleared it).
        defer { if epoch == chatEpoch { starring.remove(session); starEvents += 1 } }
        starNote = nil
        starNoteAgent = nil
        starBurst = on ? StarBurst(session: session, id: mine, at: Date(), delay: burstDelay) : (starBurst?.session == session ? nil : starBurst)
        showStars(setting: session, on: on, mac: mac.address)
        let answer = await throughMac { Board.starWriteRequest(mac: $0, name: session, on: on) }
        guard epoch == chatEpoch, shownMac?.address == mac.address else { return }   // another computer or account now
        if let answer, answer.1.statusCode == 200, let names = Board.parseStars(answer.0) {
            // The newest press's answer is the board's whole list; an older one settles only its own agent.
            if mine == starWrites && starring.count == 1 { showStars(names, mac: mac.address) }
            else { showStars(setting: session, on: names.contains(session), mac: mac.address) }
            if on && !names.contains(session) && starBurst?.id == mine { starBurst = nil }   // kosmos#8706: saved, but not starred
        } else {
            // Only this agent goes back; every other star stays as the phone now shows it (review 1).
            showStars(setting: session, on: !on, mac: mac.address)
            if starBurst?.id == mine { starBurst = nil }
            starNote = Board.starFailure(on: on, status: answer?.1.statusCode ?? 0, data: answer?.0)
            starNoteAgent = session
        }
    }
    // kosmos#11485: muting one agent's notifications from the phone, as the desktop's bell does. The level shows at once
    // and is held for muteHoldSeconds, so a poll the computer answered before the save does not flip it back (the
    // desktop's AGENT_MUTE_HOLD_MS); after that the agent's row decides. One save at a time per agent; a save that fails
    // goes back, with the words why.
    @Published private(set) var muting: Set<String> = []
    @Published private(set) var muteNote: String?
    @Published private(set) var muteNoteAgent: String?
    @Published private(set) var muteHeld: [String: (muted: Bool, at: Date)] = [:]
    nonisolated static let muteHoldSeconds: TimeInterval = 8
    // The menu offers a mute only with a computer shown.
    var canMute: Bool { shownMac != nil }
    // The level a failed press asked for; a later list showing it means the save landed after all, and the note goes.
    private var muteNoteWanted: Bool?
    private func clearMuteNoteIfLanded() {
        guard let want = muteNoteWanted, let session = muteNoteAgent,
              agents.first(where: { $0.session == session })?.muted == want else { return }
        clearMuteNote()
    }
    func isMuted(_ session: String, now: Date = Date()) -> Bool {
        if let h = muteHeld[session], now.timeIntervalSince(h.at) < Self.muteHoldSeconds { return h.muted }
        return agents.first { $0.session == session }?.muted == true
    }
    func toggleMute(_ session: String) async {
        guard let mac = shownMac, !muting.contains(session) else { return }
        let want = !isMuted(session)
        let epoch = chatEpoch
        muting.insert(session)
        defer { if epoch == chatEpoch { muting.remove(session) } }
        clearMuteNote()
        holdMute(session, want)
        let answer = await throughMac { Board.muteWriteRequest(mac: $0, name: session, muted: want) }
        guard epoch == chatEpoch, shownMac?.address == mac.address else { return }   // another computer or account now
        if let answer, answer.1.statusCode == 200, let names = Board.parseMuted(answer.0) {
            let now = names.contains(session)
            holdMute(session, now)
            // The row takes the saved level too.
            agents = agents.map { a in var a = a; if a.session == session { a.muted = now }; return a }
            if now != want {   // the computer answered, but its list does not have what was pressed
                muteNote = Board.muteFailure(muted: want, status: 200, data: nil)
                muteNoteAgent = session
                muteNoteWanted = want
            }
        } else {
            // No answer, or one that cannot be read: whether it saved is unknown. Show the level it had, and let the row
            // (after the hold) say what the computer holds.
            holdMute(session, !want)
            muteNote = Board.muteFailure(muted: want, status: answer?.1.statusCode ?? 0, data: answer?.0)
            muteNoteAgent = session
            muteNoteWanted = want
        }
    }
    // Whether a re-sort's stars read may be taken: no press began or ended since it began, and none is out now.
    func starsReadStillGood(since events: Int) -> Bool { events == starEvents && starring.isEmpty }
    private func showStars(setting session: String, on: Bool, mac: String) {
        let now = shownStars ?? []
        showStars(on ? now.union([session]) : now.subtracting([session]), mac: mac)
    }
    private func showStars(_ names: Set<String>, mac: String) {
        stars = (mac, names)
        agents = Board.agentOrder(agents, sort: agentSort, projects: sortProjects, stars: names)
        sortEpoch += 1   // review 1: Today re-takes its order too, so a star moves the agent there as well
    }
    func clearStarNote() { starNote = nil; starNoteAgent = nil }
    func clearMuteNote() { muteNote = nil; muteNoteAgent = nil; muteNoteWanted = nil }
    // Holds a level, and drops the hold when its time is up so the screen redraws from the row (isMuted reads the clock,
    // which publishes nothing).
    private func holdMute(_ session: String, _ muted: Bool) {
        let at = Date()
        muteHeld[session] = (muted, at)
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Self.muteHoldSeconds * 1_000_000_000))
            guard let self, self.muteHeld[session]?.at == at else { return }
            self.muteHeld[session] = nil
            self.clearMuteNoteIfLanded()
        }
    }

    // kosmos#7421: the Agents list's order, applied where the list is re-sorted (opening it, a pull), never on a live update,
    // so rows do not move under the person's thumb. `sortProjects` is By project's key (each agent's first project).
    private(set) var agentSort: Board.AgentSort = Board.agentSortDefault
    private(set) var sortProjects: [String: String] = [:]
    // The person picked an order (or By project's names came in): the list takes it now, as on the desktop.
    func setAgentSort(_ sort: Board.AgentSort, projects: [String: String]) {
        guard sort != agentSort || projects != sortProjects else { return }
        agentSort = sort; sortProjects = projects
        agents = Board.agentOrder(agents, sort: sort, projects: projects, stars: shownStars)
    }
    // Status reads by the order they started, and the one the shown list came from.
    private var readsStarted = 0
    private var shownTicket = 0
    private var sortedTicket = 0
    // The Mac the shown list came from.
    private var shownMac: Board.Mac?
    // kosmos#7197: the name of the Mac whose list is shown, for a screen that names it while the phase does not.
    var shownMacName: String? { shownMac?.name }
    // kosmos#7266: the account's computers as Kosmos+ last listed them, for the switcher, and the one the person chose
    // there (it wins over the remembered and the most recently seen one while it is usable, Board.pickMac).
    @Published private(set) var macs: [Board.Mac] = []
    // kosmos#7266 slice B: the person on the shown computer (its "you" record and picture), for the Settings tab's
    // picture and the profile page. nil until read, and when the board has none.
    @Published private(set) var youName: String?
    @Published private(set) var youPicture: Data?
    private var youAt: Date?
    private var youPictureAt: Date?
    private var youTask: Task<Void, Never>?
    // Review 1: only the read that started last clears the handle, as the tasks read's token does.
    private var youTicket = 0
    private var chosenMac: String?
    // The computer the switcher marks: the shown list's, else the one being opened.
    var switcherShown: String? { shownMac?.address ?? admitted?.mac.address ?? chosenMac }
    // The Mac to name when the shown list or chat stops updating: the shown one first (the list and its chat are
    // its), the phase's only when no list was shown (Board.failingMacName).
    var failingMacName: String? { Board.failingMacName(shown: shownMacName, phase: phase.macName) }
    // kosmos#7416 slice 2: when a computer was last heard from, by its address when known (else by a name only one
    // listed computer has): the later of Kosmos+'s last_seen and this app's own last good read of it (Board.lastHeard).
    func lastHeard(address: String?, name: String?) -> Double? {
        let a = address ?? Board.listedMac(macs, address: nil, name: name)?.address
        return Board.lastHeard(listed: Board.lastSeen(macs, address: a, name: name), heard: a.flatMap { heardFrom[$0.lowercased()] },
                               now: env.now())
    }
    // kosmos#7416: when the Mac a "not updating" line names was last heard from (the shown Mac first, as failingMacName).
    var failingMacLastHeard: Double? { lastHeard(address: shownMac?.address ?? failingAddress, name: failingMacName) }
    // The Mac the .unreachable phase is about, by address (review 1: the phase carries only a name, and two Macs can
    // share one, so the time is looked up by this, never by the shown Mac's name).
    private(set) var failingAddress: String?
    // This app's last good list read of each Mac, by lowercased address. Cleared with the account (forget, signed out).
    private(set) var heardFrom: [String: Date] = [:]
    private var lastSeenReadAt: Date?
    // Review 2: the list's last_seen is as old as its last read (a launch, a switch, a second Try again), and the app
    // reads a Mac itself only while its loop runs, so a not-answering screen asks Kosmos+ for the list again when it
    // comes up (at most once a minute), and says the fresher time. The Mac's own standing report keeps last_seen
    // current on Kosmos+.
    func refreshLastSeen() {
        // Review 3: the session this client runs under, as run() reads with, never another account's stored meanwhile.
        guard !lastSeenReading, let session = admitted?.session ?? sessionStore.load() else { return }
        // Review 4: stamped when a list lands (readMacs, chooseMac), not here, so a read that is dropped or fails leaves
        // the next screen or return free to ask again.
        if let at = lastSeenReadAt, env.now().timeIntervalSince(at) < 60 { return }
        lastSeenReading = true
        Task {
            await self.readMacs(session: session, nil)
            self.lastSeenReading = false
        }
    }
    private var lastSeenReading = false
    // Review 3 and 4: an answer is dropped only when a NEWER one has already landed, so an older one never lands over
    // it, and a newer read that fails never costs the list an older good answer.
    private var macsTicket = 0
    private var macsLanded = 0

    private let coordinator: URL
    private let sessionStore: SessionStore
    private let macStore: SessionStore
    private let cookies: HTTPCookieStorage
    private let env: Environment
    // kosmos#9923: where a pasted item is put while it waits, the folder launch and an account switch empty.
    var uploadsRoot: URL { env.uploads }
    private var loop: Task<Void, Never>?
    // Bumped by every start and stop, so a run that was cancelled cannot write the screen afterwards.
    private var generation = 0
    #if DEBUG
    private var sampleFlipDone = false   // kosmos#8055: KOSMOS_SAMPLE_RETURN_FLIP flips once, on the first return
    /// kosmos#8055 review 3: set when that flip has happened, so WarmReturnChatUITests can see it did (ContentView marks it).
    @Published private(set) var sampleFlipped = false
    /// kosmos#8055 review 2: for the "issue" return only, whether the list's order changed across the turn: "moved" when
    /// the same agents are in another order, "stayed" otherwise; nil for every other return. ContentView gives it as the
    /// mark's value, set before the mark itself appears.
    @Published private(set) var sampleFlipOrder: String? = nil
    /// kosmos#9856: what the Agents tab draws under an open chat, for WarmReturnChatUITests (ContentView marks it): "list"
    /// or "screen" while a chat is open, nil with none. A page under a pushed chat is not in what a UI test can read.
    @Published private(set) var samplePageUnderChat: String?
    /// kosmos#9856: the page under an open chat has been the connection screen at some point in this launch. Sticky, so a
    /// one-second swap between two looks of the test cannot be missed. One column only: in two panes the list has its own
    /// column and may rightly be the connection screen beside a chat, so a two-pane test must not read this mark.
    @Published private(set) var samplePageSwapped = false
    func samplePage(open: Bool, list: Bool) {
        guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1" else { return }
        let now: String? = open ? (list ? "list" : "screen") : nil
        if samplePageUnderChat != now { samplePageUnderChat = now }
        if open, !list, !samplePageSwapped { samplePageSwapped = true }
    }
    #endif
    /// kosmos#8055: why the phase is signed out. true when the run found NO session to read (really signed out, or the
    /// Keychain could not be read for a moment); false when Kosmos+ refused the session it was given (a 401).
    private(set) var signedOutNoSession = false
    // The Mac this client holds a session for and the Kosmos+ session it was opened under: a sign-out or another
    // account in the board's web tabs drops it (start()).
    private var admitted: (mac: Board.Mac, url: URL, session: String)? {
        didSet { if admitted != nil && !renewing { admissions &+= 1 } }
    }
    // kosmos#8959 slice B1b: set while sessionRenewed moves `admitted` to the renewed session, which is not a new admission.
    private var renewing = false

    /// kosmos#8959 slice B1b: the Kosmos+ session was renewed for the SAME account (a second step set up on the account
    /// screen; PushNotificationManager.sessionRenewed calls this before it stores the fresh one). Everything kept under
    /// the old session moves to the fresh one, so start() does not read the change as another account and forget the
    /// kept Mac session, the shown list and the open chat. Only what was kept under `old` moves. The kept threads of the
    /// agents listed now, on the computer connected now (files named by the owner), are renamed with it. Not moved, so
    /// not found again: threads kept for another computer of the account or an agent not listed, and AgentsView's
    /// record of the chat last open (keptChatOwner), so the next launch opens the list rather than that chat.
    func sessionRenewed(from old: String, to fresh: String) {
        guard !fresh.isEmpty, old != fresh else { return }
        let before = Board.owner(of: old), after = Board.owner(of: fresh)
        if chatsOwner == before, let mac = admitted?.url.absoluteString {
            for agent in agents {
                guard let from = threadFile(agent.session, owner: before, mac: mac),
                      let to = threadFile(agent.session, owner: after, mac: mac),
                      FileManager.default.fileExists(atPath: from.path) else { continue }
                try? FileManager.default.moveItem(at: from, to: to)
            }
        }
        if let held = admitted, held.session == old {
            renewing = true
            defer { renewing = false }
            admitted = (held.mac, held.url, fresh)
        }
        if shownOwner == before { shownOwner = after }
        if chatsOwner == before { chatsOwner = after }
        if let moved = Board.rekeyed(macStore.load(), from: old, to: fresh) { _ = macStore.save(moved) }
    }
    /// kosmos#8791: bumped each time the board is let in on a computer, and the Kosmos+ session it was let in under, so
    /// a retry after a fresh sign-in waits for a connection made under the NEW session (phase can still read .live from
    /// before the account change: accountChanged does not reset it).
    @Published private(set) var admissions = 0
    var admittedUnder: String? { admitted?.session }
    /// Review 3: which computer it was let in on, so a retry never goes to another one.
    var admittedAddress: String? { admitted?.mac.address }
    private var failedRefreshes = 0
    private var skipSaved = false
    // The Mac answers 401 for a moment after it starts, while keeping the session (kosmos-relay proxy.rs
    // KeptSession::Hold, until its 5 s account poll answers), so 401s end the session only after 15 s of them.
    private var unauthorizedSince: Date?
    // The grace is for a session that worked in this run; a kept one the Mac no longer honours is signed in again at once.
    private var listedThisRun = false
    private var retriedUnreachable = false
    private static let unauthorizedGrace: TimeInterval = 15
    private var lastReconnect: Date?
    private static let reconnectGap: TimeInterval = 30
    private static let failuresBeforeNotAnswering = 3
    // About 30 s of retries for a Mac that refuses while it starts up.
    private static let freshHandoffs = 6

    // `cookies` must be the store `env.send` uses, so forget() clears the very cookies the requests carry.
    init(coordinator: URL, sessionStore: SessionStore, macStore: SessionStore, cookies: HTTPCookieStorage, env: Environment) {
        self.coordinator = coordinator
        self.sessionStore = sessionStore
        self.macStore = macStore
        self.cookies = cookies
        // kosmos#7075: every request this client sends to the Mac says it is the board's own (Board.forMac); here, once,
        // so no call site can forget it.
        var marked = env
        marked.send = { [send = env.send] r in await send(Board.forMac(r, coordinator: coordinator)) }
        marked.upload = { [upload = env.upload] r, file in await upload(Board.forMac(r, coordinator: coordinator), file) }
        self.env = marked
        // Files opened in an earlier run are not kept: whose they were is not known any more. Nor are copies of picked
        // files an earlier run never finished sending (kosmos#7071).
        try? FileManager.default.removeItem(at: env.files)
        try? FileManager.default.removeItem(at: env.uploads)
    }

    // Starts (or resumes) the loop when the tab appears or the app comes back.
    func start() {
        loop?.cancel()
        generation += 1
        let gen = generation
        #if DEBUG
        // Screenshots only (a Debug build; Release has no such switch): KOSMOS_SAMPLE_AGENTS=1 shows invented agents
        // (the names in Mona Lisa's design) without connecting, so no real account is ever in a picture.
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1" {
            // kosmos#7945 follow-up: KOSMOS_SAMPLE_REACHING=1 stays on the first wait to connect ("Connecting..."), so a
            // simulator can show it beside the launch screen and the two can be compared.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_REACHING"] == "1" { return }
            // Josh 2026-11-06 18:14: with KOSMOS_SAMPLE_AGENTS=1, KOSMOS_SAMPLE_WAIT=allow or connecting holds the board's
            // connection screen on that wait (every tab that shows it), for a simulator picture and the UI test; a Mac
            // named Studio Mac, code 7K3Q.
            // kosmos#8055: KOSMOS_SAMPLE_RETURN_FLIP=1 makes the first start after the app came back to the front a reconnect
            // with no agents for one second before the board answers again, the flip that closed an open chat, for
            // WarmReturnChatUITests.
            // gen > 1 skips the launch's own start; cameBackAt is set only once the app has really come back.
            // kosmos#8055 (Josh 12-03): KOSMOS_SAMPLE_RETURN_FLIP=down is the same return, but through a phase that needs the
            // person (Kosmos+ not answering) with the list still read, the kind of phase that still closed an open chat.
            let flipKind = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_RETURN_FLIP"]
            // Train 1 review 5: KOSMOS_SAMPLE_RETURN_FLIP=refused is that return into a refusal that stays, and one second
            // later the state a fifth failed try leaves (the tries used, given up), so ChatCloseSeenUITests can see the Agents
            // tab close the chat and say why. The counting itself is the logic suite's.
            // kosmos#8055 (Josh 12-04 5:06 pm: dropped again 1 s after a return, while the agent's row turned to Issue with
            // unread items): KOSMOS_SAMPLE_RETURN_FLIP=issue is a plain return on which, one second later, the sample's
            // Dana turns from working to needing the person with more unread, so the list sorts her row elsewhere under
            // an open chat. The start itself carries on below as any return. If the sample's text for Dana has changed,
            // nothing turns and the mark is never set, so the UI test fails instead of passing on nothing.
            // Review 2: the turn alone left her row where it was (no sample agent has a last-talked time, so the default
            // order fell to the name). She now also gets a last-talked time of this moment, as an agent who has just written
            // does, which puts her first under the default order. The mark says whether the order REALLY changed
            // (sampleFlipOrder: the same agents before and after, in another order), so a row that stayed cannot pass as moved.
            if flipKind == "issue", gen > 1, cameBackAt != nil, !sampleFlipDone {
                sampleFlipDone = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                    guard let self, self.generation == gen else { return }
                    let was = #""sessionName":"dana","name":"Dana","role":"Writer","state":"working","dmUnread":1"#
                    let now = #""sessionName":"dana","name":"Dana","role":"Writer","state":"needs_you","lastTalkedAt":""# + ISO8601DateFormatter().string(from: Date()) + #"","dmUnread":4"#
                    let turned = self.sampleAgentsJSON.replacingOccurrences(of: was, with: now)
                    guard turned != self.sampleAgentsJSON else { return }
                    let before = self.agents.map(\.session)
                    let next = Board.agentOrder(Board.sorted(Board.parseAgents(Data(turned.utf8)) ?? []), sort: self.agentSort, projects: self.sortProjects, stars: self.shownStars)
                    let after = next.map(\.session)
                    self.agents = Self.sampleMuted(next)
                    self.waitingCount = Board.waitingCount(Data(turned.utf8))
                    self.sampleFlipOrder = (before != after && before.sorted() == after.sorted()) ? "moved" : "stayed"
                    self.sampleFlipped = true
                }
            }
            if flipKind == "refused", gen > 1, cameBackAt != nil, !sampleFlipDone {
                sampleFlipDone = true
                sampleFlipped = true
                phase = .kosmosPlusRefused
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                    guard let self, self.generation == gen else { return }
                    self.heldRefusalTries = Board.heldRetryLimit(refusal: true)
                    self.heldGaveUp = true
                }
                return
            }
            if flipKind == "down", gen > 1, cameBackAt != nil, !sampleFlipDone {
                sampleFlipDone = true
                sampleFlipped = true
                phase = .kosmosPlusDown
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                    guard let self, self.generation == gen else { return }
                    self.start()
                }
                return
            }
            // KOSMOS_SAMPLE_RETURN_FLIP=nosession: the return finds no session to read for one second (the Keychain not
            // readable yet), as run() reports it: nothing from the last session shown, signed out with no session.
            if flipKind == "nosession", gen > 1, cameBackAt != nil, !sampleFlipDone {
                sampleFlipDone = true
                sampleFlipped = true
                agents = []
                signedOutNoSession = true
                phase = .signedOut
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                    guard let self, self.generation == gen else { return }
                    self.start()
                }
                return
            }
            if flipKind == "1", gen > 1, cameBackAt != nil, !sampleFlipDone {
                sampleFlipDone = true
                sampleFlipped = true
                // review 7: a reconnect with the list not read yet (the client empties it and starts again), the state an
                // open chat used to close in: the page swapped to the first-connect wait. The client leaves it by itself.
                agents = []
                phase = .starting
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                    guard let self, self.generation == gen else { return }
                    self.start()
                }
                return
            }
            switch ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_WAIT"] {
            case "allow": phase = .waitingForAllow(mac: "Studio Mac", code: "7K3Q"); return
            case "connecting": phase = .connecting(mac: "Studio Mac"); return
            // kosmos#8957: the fallback screens whose board hand-off it labels, for its design shots.
            case "unreachable": phase = .unreachable(mac: "Studio Mac"); return
            case "signedout": phase = .signedOut; return
            case "refused": phase = .kosmosPlusRefused; return
            default: break
            }
            // Through the real parser, as /api/status rows from a Mac that sends its words ready-made (#7004).
            // kosmos#7030: with Today's fields (the reason, the project's name, when the wait began), times relative to now.
            let iso = { (minutes: Double) in ISO8601DateFormatter().string(from: Date().addingTimeInterval(-minutes * 60)) }
            let tasks = #"{"tasks":[{"projectId":"springcatalogue","projectName":"Spring catalogue","number":4,"sentence":"Pages 1 to 8","state":"built","builtAt":""# + iso(20) + #"","builtBy":"dana","builtNote":"Ready for a look. The captions on page 6 are placeholders."},{"projectId":"p-site","projectName":"Website","number":11,"sentence":"Shipping page copy","state":"built","builtAt":""# + iso(95) + #"","builtByPerson":true}]}"#
            readyTasks = Board.readyTasks(Data(tasks.utf8))
            // kosmos#7031: the Tasks tab's samples, one or more in every group, through the real parser.
            let all = #"{"rosterUnreadable":false,"tasks":["# + [
                #"{"projectId":"springcatalogue","projectName":"Spring catalogue","number":7,"sentence":"Choose the cover photo","state":"decision","waitingOn":[{"who":"cleo","reason":"question"}],"waitingSince":""# + iso(3) + #"","createdAt":""# + iso(40) + #""}"#,
                #"{"projectId":"springcatalogue","projectName":"Spring catalogue","number":8,"sentence":"Pages 9 to 12","state":"working","whoNames":["dana"],"createdAt":""# + iso(30) + #""}"#,
                #"{"projectId":"p-mkt","projectName":"Market study","number":2,"sentence":"Summarise the three competitor price lists","state":"assigned","whoNames":["eli"],"createdAt":""# + iso(300) + #""}"#,
                #"{"projectId":"p-print","projectName":"Print run","projectPath":["Spring catalogue"],"number":1,"sentence":"Get two quotes from printers","state":"nobody","createdAt":""# + iso(600) + #""}"#,
                #"{"projectId":"springcatalogue","projectName":"Spring catalogue","number":4,"sentence":"Pages 1 to 8","state":"built","builtAt":""# + iso(20) + #"","builtBy":"dana","builtNote":"Ready for a look. The captions on page 6 are placeholders.","createdAt":""# + iso(900) + #""}"#,
                #"{"projectId":"p-site","projectName":"Website","number":12,"sentence":"Check the shop for broken links","state":"scheduled","repeat":{"every":"week"},"repeatWords":"every Monday at 9am","repeatNextWords":"Monday at 9am","lastRunAt":""# + iso(4000) + #"","lastRunBy":"farah","lastRunNote":"none found","createdAt":""# + iso(20000) + #""}"#,
                #"{"projectId":"p-site","projectName":"Website","number":9,"sentence":"New photos for the about page","state":"held","createdAt":""# + iso(30000) + #""}"#,
                #"{"projectId":"p-site","projectName":"Website","number":11,"sentence":"Shipping page copy","state":"closed","createdAt":""# + iso(40000) + #""}"#,
                #"{"projectId":"springcatalogue","projectName":"Spring catalogue","number":2,"sentence":"Collect last year's sales figures","state":"closed","createdAt":""# + iso(50000) + #""}"#,
            ].joined(separator: ",") + "]}"
            tasksList = Board.parseTasks(Data(Board.sampleMissed(Board.sampleHeld(all, .tasks)).utf8))
            // kosmos#7342: counts as a real board sends them (waiting = the agents' 6; since kosmos#9745 the projects' 3 are
            // not in it), so the Projects tab shows its number in shots too.
            let rawSample = #"{"counts":{"waiting":6,"projectsUnread":3},"agents":[{"sessionName":"cleo","name":"Cleo","role":"Project manager","state":"needs_you","dmUnread":2,"stateReportedBy":"agent","cardWord":"Question","cardTone":"asked","context":{"percent":45},"needsReason":"question","stateProjectName":"Spring catalogue","waitingSince":""# + iso(3) + #""},{"sessionName":"dana","name":"Dana","role":"Writer","state":"working","dmUnread":1,"stateProject":"springcatalogue","task":"Pages 9 to 12","cardWord":"Working","cardTone":"working","context":{"percent":72}},{"sessionName":"eli","name":"Eli","role":"Researcher","state":"needs_you","awaitingApproval":true,"cardWord":"Needs permission","cardTone":"needs_you","context":{"percent":88},"needsReason":"permission","stateProjectName":"Market study","waitingSince":""# + iso(12) + #""},{"sessionName":"farah","name":"Farah","role":"Bookkeeper","state":"idle","cardWord":"Idle","cardTone":"quiet","context":{"percent":20}},{"sessionName":"hana","name":"Hana","role":"Support","state":"auth_failed","stuckError":{"stuck":true,"state":"auth_failed"},"cardWord":"Sign-in Issue","cardTone":"needs_you","needsReason":"stuck_auth"},{"sessionName":"ivy","name":"Ivy","role":"Editor","state":"restarting","cardWord":"Switching to Opus","cardTone":"quiet"},{"sessionName":"gus","name":"Gus","role":"Social media","state":"stopped","running":false,"cardWord":"Not running","cardTone":"needs_you","needsReason":"other"}]}"#
            sampleAgentsJSON = Self.sampleLongNames(Self.sampleQuestionForm(rawSample))
            let sample = sampleWithDanaAsSet(sampleAgentsJSON)
            // kosmos#7532 (Mona Lisa): in the order the person chose, as a real read gives it (Board.agentOrder below).
            agents = Board.agentOrder(Board.sorted(Board.parseAgents(Data(sample.utf8)) ?? []), sort: agentSort, projects: sortProjects, stars: shownStars)
            agents = Self.sampleMuted(agents)
            waitingCount = Board.waitingCount(Data(sample.utf8))
            // kosmos#8954: KOSMOS_SAMPLE_FIRSTAGENT (NewAgentPicker.sampleFirstAgent) is a computer with no agents yet.
            if NewAgentPicker.sampleFirstAgent != nil { agents = []; waitingCount = 0 }
            projectsUnread = AppTabs.projectsUnread(fromStatus: Data(sample.utf8))
            updatedAt = Date()
            fresh = true
            phase = .live(mac: Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true))
            // kosmos#7266: two computers for the switcher's shots, the second offline.
            shownMac = Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true)
            macs = [shownMac!, Board.Mac(name: "Laptop", address: "laptop.kosmosplus.com", usable: true, connected: false)]
            youName = "Sam Carter"   // kosmos#7266 slice B; the picture is drawn by the view (ContentView, KOSMOS_SAMPLE_YOUPIC)
            loadSampleThreads()
            return
        }
        #endif
        let session = sessionStore.load()
        // Another account (or a new sign-in) drops everything learned under the old one. No session at all is handled
        // just below, without touching the kept Mac session. The app knows an account only by its session, so a new
        // session counts as another account here, as it does for the kept Mac session (PushNotificationManager).
        if let held = admitted, let session, held.session != session { forget(why: "the Kosmos+ session on this iPhone changed") }
        // The shown list is checked too, since admitted is often unset by then (after a refusal or not answering).
        if let owner = shownOwner, let session, owner != Board.owner(of: session) { forget(why: "the list showing was another account's") }
        // And the chats, whose owner outlives a read that found no session.
        if let owner = chatsOwner, let session, owner != Board.owner(of: session) { blankOpenChat(); forgetChats(why: "the chats were another account's") }
        if let session { chatsOwner = Board.owner(of: session) }
        fresh = false
        // No Kosmos+ session (signed out, or the Keychain could not be read yet): nothing from the last one is shown.
        // The kept Mac session is deleted by the sign-out itself (PushNotificationManager), not here, so a Keychain
        // that is briefly unreadable does not cost it. Nor the chats: an open one stays, with its drafts, and a
        // sign-out drops them itself (accountChanged).
        if session == nil {
            admitted = nil
            agents = []
            updatedAt = nil
            shownMac = nil
            shownOwner = nil
            macs = []
            heardFrom = [:]
            failingAddress = nil
            lastSeenReadAt = nil
            lastSeenReading = false   // review 7: an old account's slow read never blocks the next one's
            chosenMac = nil
            forgetYou()
            pictures = [:]
            pictureVersions = [:]; pictureFetchedAt = [:]; picturesLoadedFor = nil; prunedFor = nil
            // kosmos#7677 review 1: the kept pictures are NOT deleted here (as the kept Mac session is not): a Keychain that
            // is briefly unreadable would cost them. A sign-out or another account deletes them, in forget().
            // kosmos#9745 review 3: the icon is kept here: this branch is also a Keychain not readable yet (a launch
            // before the first unlock), and the icon is the phone's lasting state, perhaps set by a push a moment ago.
            forgetToday(clearIcon: false)   // kosmos#7030: no count or tasks while signed out
            cookies.removeCookies(since: .distantPast)
        }
        let stored = macStore.load()
        // A kept Mac session from another sign-in is never used, so it is not kept either. Not while no session can
        // be read: the sign-out deletes it itself.
        if session != nil, stored != nil, Board.usableSaved(stored, session: session, coordinator: coordinator) == nil { macStore.delete() }
        // kosmos#7266 review 1: never the kept session of another computer than the one chosen in the switcher, or any later
        // start (Try again, a return to the app, as when the person goes to press Allow) would undo the choice.
        if admitted == nil, !skipSaved, let session, let saved = Board.usableSaved(stored, session: session, coordinator: coordinator),
           chosenMac == nil || saved.address == chosenMac,
           let url = Board.macURL(address: saved.address, coordinator: coordinator) {
            // The Mac's session from an earlier launch: tried first, and dropped by refresh() if the Mac has ended it.
            restoreCookie(saved.cookie, for: url)
            admitted = (Board.Mac(name: saved.name, address: saved.address, usable: true), url, session)
        }
        skipSaved = false
        unauthorizedSince = nil
        listedThisRun = false
        resortNext = true
        resortFrom = readsStarted + 1
        // The list stays up on a return to the tab, but never with nothing in it (after a sign-out or another account).
        if case .live = phase, !agents.isEmpty {} else { set(.starting, gen) }
        loop = Task { await self.run(gen) }
    }

    // Try again after a failure. After "not answering" the kept Mac session is tried again first (the Mac may only
    // have slept); after a refusal the Macs are asked for afresh, so a Mac that went away or came online counts.
    // A second Try again in a row asks Kosmos+ afresh even then, so a Mac that was retired or replaced is never stuck.
    func retry() {
        // kosmos#8055 review 8: the person's own Try again starts the tries under a chat over (a chat opened after it gets
        // its full count, and a refusal's give-up no longer stands).
        heldStartOver()
        tryAgain()
    }
    private func tryAgain() {
        if case .unreachable = phase, !retriedUnreachable {
            retriedUnreachable = true
        } else {
            retriedUnreachable = false
            admitted = nil
            skipSaved = true
        }
        start()
    }

    // Pull to refresh: read now and re-sort. While a connect is in flight it does nothing (a restart would only begin
    // the sign-in again, and could ask the Mac for another Allow). When nothing is connected (not answering, a
    // refusal), it is a Try again.
    func refreshNow() async {
        switch phase {
        case .starting, .connecting, .waitingForAllow: return
        default: break
        }
        // A reconnect in flight under a list still shown as live (the Mac ended the session) is a connect too.
        if admitted == nil && loop != nil, case .live = phase { return }
        guard case .live = phase, let held = admitted else { retry(); return }
        resortNext = true
        resortFrom = readsStarted + 1
        let before = readsStarted
        _ = await refresh(url: held.url, mac: held.mac, generation)
        // Unless a read that started with this pull re-sorted the list, the next live update must not re-sort it under
        // the person's thumb (a read already in the air may have moved updatedAt without re-sorting).
        if sortedTicket <= before { resortNext = false }
    }

    // kosmos#7266: the switcher. Another computer: the session held for this one (and the kept one) is dropped and the
    // chosen one opened, remembered for the next launch once it lets this iPhone in. The same one again does nothing.
    func showMac(address: String) {
        guard address != switcherShown else { return }
        #if DEBUG
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1" { return }
        #endif
        chosenMac = address
        admitted = nil
        skipSaved = true
        // The list before is the other computer's: it goes now, so "not answering" never names it over the chosen one
        // (failingMacName prefers the shown Mac), and its chats, pictures and Today go with it.
        agents = []
        updatedAt = nil
        shownMac = nil
        stars = nil
        pictureTask?.cancel()
        pictures = [:]
        pictureVersions = [:]; pictureFetchedAt = [:]; picturesLoadedFor = nil; prunedFor = nil
        forgetYou()
        forgetChats(why: "you picked another computer", byPerson: true)
        forgetToday()
        start()
    }

    /// kosmos#8055 review 6: how many times an open chat has started the board again since it was last live
    /// (Board.heldRetryWait). Here, not in a chat, so two chats alive at once share one count.
    /// Train 1 review 4: two counts, one for refusals and one for every other held state (Kosmos+ not answering and the
    /// like), so tries spent in an outage are not a refusal's (a first refusal after an outage gets its own five), and a
    /// connection that alternates between the two still reaches each limit. Both start over when the board is live again
    /// or the person presses Try again.
    private(set) var heldRefusalTries = 0
    private(set) var heldOutageTries = 0
    /// The count for the state the phase is in now: what the next step, the wait and the chat's line go by.
    var heldRetries: Int { phase.refusal ? heldRefusalTries : heldOutageTries }
    /// Train 1 review 5: the counts and a give-up start over, with nothing asked. Called by Try again, when the chats are
    /// forgotten (another computer or account: the last one's refusals are not this one's), and when a chat comes on
    /// screen, so a chat the person has just opened gets its own tries and is never closed for an earlier chat's give-up.
    func heldStartOver() {
        heldRefusalTries = 0; heldOutageTries = 0
        if heldGaveUp { heldGaveUp = false }
    }
    /// Any try made under a chat since the board was last live (the phase between tries is not a held one).
    var heldAnyTries: Bool { heldRefusalTries != 0 || heldOutageTries != 0 }
    /// Review 7 (Splinter's ruling 12-03 18:59): a refusal outlasted its tries under an open chat. The page under the
    /// chat is no longer kept (`releasesHeldPage`, read by the list tabs beside `Phase.revoked`), and the Agents tab closes
    /// the chat in code when this turns true (train 1 review 3: the page swap alone does not reliably pop it). Agents only:
    /// a chat open from the Today or Tasks tab gets the page swap alone, as before. A give-up stands until the board is
    /// live again, Try again, the chats being forgotten, or a chat coming on screen (heldStartOver). Cleared when the board is live again, or by Try again.
    @Published private(set) var heldGaveUp = false
    /// Review 8: only while the phase IS a refusal. In another held state a refusal's give-up releases nothing.
    var releasesHeldPage: Bool { heldGaveUp && phase.refusal }
    /// An open chat's next step (Board.heldStep): what Try again does (so Kosmos+ is asked afresh for the computer, which is
    /// where a phone that was removed meets its 401 and is signed out), giving up on a refusal, or nothing.
    func retryUnderChat() {
        switch Board.heldStep(done: heldRetries, refusal: phase.refusal, gaveUp: heldGaveUp) {
        case .tryAgain:
            let n: Int
            if phase.refusal { heldRefusalTries += 1; n = heldRefusalTries } else { heldOutageTries += 1; n = heldOutageTries }
            NSLog("[Chat] an open chat tries again (%ld), it was: %@", n, phase.word)
            tryAgain()
        case .giveUp: heldGaveUp = true
        case .rest: break
        }
    }
    var heldStillTrying: Bool { Board.heldStep(done: heldRetries, refusal: phase.refusal, gaveUp: heldGaveUp) == .tryAgain }
    /// Whether the chat's loop has a step left to take in this phase (a try, or a refusal's give-up).
    var heldHasStep: Bool { phase.retriesUnderChat && Board.heldStep(done: heldRetries, refusal: phase.refusal, gaveUp: heldGaveUp) != .rest }

    func stop() {
        loop?.cancel()
        loop = nil
        generation += 1
        // kosmos#7030 review 3: a tasks read in the air would otherwise hold off the next one after start().
        tasksTask?.cancel()
        tasksTask = nil
        // kosmos#7266 slice B review 1: a name and picture read in the air is dropped with the run, so it is not counted
        // as done: the next start reads at once instead of waiting 5 minutes with nothing shown.
        if youTask != nil { youTask?.cancel(); youTask = nil; youAt = nil; youPictureAt = nil }
    }

    // MARK: - Today (kosmos#7030)

    // Two tabs read the same list now (Agents and Today), so the loop runs while either is on screen: it starts with
    // the first and stops with the last. A plain start and stop per tab would let the tab going away stop the loop the
    // tab arriving had just started, whichever order SwiftUI reports them in.
    static let agentsViewer = "agents"
    static let todayViewer = "today"
    // kosmos#7032: the Projects tab and a room keep the connection (and the agents' names and pictures) going too.
    static let projectsViewer = "projects"
    static let tasksViewer = "tasks"   // kosmos#7031: the native Tasks tab reads the same list, every state
    private var viewers: Set<String> = []
    private var readsTasks: Bool { viewers.contains(Self.todayViewer) || viewers.contains(Self.tasksViewer) }
    func show(_ viewer: String) {
        let first = viewers.isEmpty
        viewers.insert(viewer)
        // Review 2: tasks last read longer ago than a tick are not shown as current when Today arrives (Agents can have
        // kept the loop going for a long time without reading them); unknown until the read now answers.
        let tasksTab = viewer == Self.todayViewer || viewer == Self.tasksViewer
        if tasksTab, let at = tasksAt, env.now().timeIntervalSince(at) >= Self.tasksEvery {
            readyTasks = nil; tasksFailed = false; tasksList = nil; tasksListFailed = false
        }
        if first { start() } else if tasksTab, case .live = phase, tasksTask == nil {
            // Today arriving while Agents keeps the loop going: its tasks are read now, not at the next tick.
            startTasksRead()
        }
    }
    func hide(_ viewer: String) {
        guard viewers.remove(viewer) != nil else { return }
        if viewers.isEmpty { stop() }
    }

    // counts.waiting, the board's one number (the Dock badge); nil when the person turned it off, or before a read.
    @Published private(set) var waitingCount: Int?
    // The engine's Tasks flag from the same poll (nil when the Mac does not say).
    @Published private(set) var tasksTab: Bool?
    @Published private(set) var projectsUnread: Int?
    // kosmos#7488: whether New Agent offers a Swarm, as the board's SWARMS_ON (from the same status read).
    @Published private(set) var swarmsOn = false
    // kosmos#7137: the board's fedShow() from the same poll: the shared-room UI is shown to this person.
    @Published private(set) var fedShown = false
    // The tasks an agent marked built, oldest first; nil until a read answers. tasksFailed: the last read did not
    // answer with tasks, which Today says in place of the section, never as zero.
    @Published private(set) var readyTasks: [Board.ReadyTask]?
    @Published private(set) var tasksFailed = false
    // kosmos#7031: the same read, every state, for the Tasks tab. An answer whose agents could not be read is still a
    // read here (Needs Your Decision says it cannot tell); tasksListFailed only when no list came back.
    @Published private(set) var tasksList: Board.TasksRead?
    @Published private(set) var tasksListFailed = false
    private var tasksAt: Date?
    private var tasksTask: Task<Void, Never>?
    static let tasksEvery: TimeInterval = 30

    // One tasks read at a time. Review 2: a read from before a reset still finishes (its generation guard stops it
    // writing), and it must not clear the handle of the read started after it, or a second read could overlap it.
    private var tasksToken = UUID()
    private func startTasksRead() {
        let token = UUID()
        tasksToken = token
        tasksTask = Task {
            await self.refreshTasks()
            if self.tasksToken == token { self.tasksTask = nil }
        }
    }

    // kosmos#11095: the Home Screen widget's hook, set by the app at launch (WidgetSnapshot.publish). A closure rather than
    // a call, so the logic tests that compile this file need not compile the widget's writer; nil there, and nothing is
    // written. Called with the agents and the count on every read of the board, and with nil by forgetToday with clearIcon
    // and by a 403 refusal (a forget that keeps the icon, as before the first unlock, keeps the widget's team too).
    static var teamShown: ((_ agents: [Board.Agent]?, _ waiting: Int?) -> Void)?

    // kosmos#9745 (Josh 12-02): the app icon's red number, the Dock's (counts.waiting); a push brings it while the app is
    // closed (KosmosNotice). Set on every read, never only when it changes: the extension sets the icon too, out of this
    // app's sight, so a number this app last set says nothing about what the icon shows now. iOS shows it only when the
    // person allows badges for Kosmos. On a Mac build (the LogicTests binary, which has no app bundle for the
    // notification center) it does nothing.
    private func showIconBadge(_ waiting: Int?) {
        #if canImport(UIKit)
        UNUserNotificationCenter.current().setBadgeCount(Board.iconBadge(waiting)) { _ in }
        #endif
    }

    // Another account, another Mac, signed out or refused: the count and the tasks were the old one's (review 1).
    private func forgetToday(clearIcon: Bool = true) {
        tasksTask?.cancel()
        tasksTask = nil
        waitingCount = nil
        if clearIcon { showIconBadge(nil) }   // kosmos#9745: the old one's number leaves the icon too (a sign-out, another account or computer)
        if clearIcon { Self.teamShown?(nil, nil) }   // kosmos#11095: and the old one's team leaves the widget
        tasksTab = nil
        projectsUnread = nil
        fedShown = false
        swarmsOn = false   // kosmos#7488: the last computer's, until this one's status says
        readyTasks = nil
        tasksFailed = false
        tasksList = nil
        tasksListFailed = false
        tasksAt = nil
    }

    func refreshTasks() async {
        #if DEBUG
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_MISSED"] != nil { await sampleReadTasks(); return }
        #endif
        guard let held = admitted else { return }
        let gen = generation
        let result = await env.send(Board.readyTasksRequest(mac: held.url))
        guard gen == generation, !Task.isCancelled else { return }
        tasksAt = env.now()
        let ok = (result?.1).map { (200...299).contains($0.statusCode) } ?? false
        if ok, let data = result?.0, let ready = Board.readyTasks(data) {
            readyTasks = ready
            tasksFailed = false
        } else {
            tasksFailed = true
            readyTasks = nil   // review 1: an old list is never shown as current after a failed read
        }
        if ok, let data = result?.0, let list = Board.parseTasks(data) {
            tasksList = list
            tasksListFailed = false
        } else {
            tasksListFailed = true
            tasksList = nil
        }
    }

    // The tapped agent's chat under Today (the same link a notification tap opens); also from a list shown as not
    // updating, which still names the Mac it came from.
    func chatURL(for agent: Board.Agent) -> URL? { chatURL(session: agent.session) }
    // kosmos#7031: by session, for a task row whose agent the roster does not list yet.
    func chatURL(session: String) -> URL? {
        guard let mac = shownMac else { return nil }
        let url = PushBridge.boardURL(fromNotification: ["address": mac.address, "session": session], coordinator: coordinator)
        return boardSectionOnce.flatMap { sec in url.flatMap { Board.withBoardSection($0, sec) } } ?? url
    }
    // kosmos#7267/#7280: the agent page's "Open on your computer's board" sets this for the one open it starts, so the
    // board lands on that section (?sec=model) instead of the conversation. Set and cleared around a single call.
    var boardSectionOnce: String?

    // MARK: - One agent's conversation (kosmos#7008)

    // Through this client's own session to the Mac it is connected to: the conversation, the Mac's own reason it gave
    // none, or no answer (not connected included).
    func thread(for session: String) async -> Board.ThreadRead {
        #if DEBUG
        if var sample = sampleThreads[session] {
            // kosmos#7265, KOSMOS_SAMPLE_GROW=1: every read of Dana's chat brings one new message and drops the oldest, as a
            // busy chat at the Mac's 200-row window does, to check that an open chat keeps its place.
            if session == "dana", ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_GROW"] == "1", let last = sample.rows.last {
                sampleGrown += 1
                let at = String(format: "2026-10-23T23:%02d:%02dZ", sampleGrown / 60 % 60, sampleGrown % 60)
                let row = Board.ChatRow(id: "grown-\(sampleGrown)", atRaw: at, at: Board.isoDate(at),
                                        text: "New message \(sampleGrown) after the window slid.", who: last.who == .agent ? .person : .agent)
                sample = Board.Thread(rows: Array(sample.rows.dropFirst()) + [row], olderCount: sample.olderCount + 1, choices: sample.choices)
                sampleThreads[session] = sample
            }
            sample.pinned = sampleDMPins[session]   // kosmos#11129: the sample's current decision, as a read carries it
            // Only the pin shots' sample takes pins: every other sample run keeps main's long-press sheet, which the
            // existing UI tests measure (PR #11160's first CI run).
            sample.pinKnown = ["1", "none"].contains(ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DMPIN"] ?? "")
            return .thread(sample)
        }
        #endif
        return await threadRead(for: session).read
    }

    // kosmos#7810: a read of the newest `tail` only, or (tail nil) the whole window, which is kept on the phone for the
    // next open and comes with its ETag. `tag` is the ETag of what the chat shows; an unchanged conversation answers
    // .unchanged with no body.
    func threadRead(for session: String, tail: Int? = nil, tag: String? = nil) async -> (read: Board.ThreadRead, tag: String?) {
        #if DEBUG
        if sampleThreads[session] != nil {
            // kosmos#7420, KOSMOS_SAMPLE_FIRSTPAGE=1: the small first page as the Mac answers it (#7810: the newest `tail`,
            // olderCount counting the rest), and every whole-window read (each later poll too) a second late, as a phone's
            // next read lands later, to reproduce a list that lays out 30 rows and then the whole window.
            let firstPage = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_FIRSTPAGE"] == "1"
            if firstPage, tail == nil { try? await Task.sleep(nanoseconds: 1_000_000_000) }
            let read = await thread(for: session)   // one read: KOSMOS_SAMPLE_GROW grows the chat once per read
            if firstPage, let tail, case .thread(let t) = read, t.rows.count > tail {
                return (.thread(Board.Thread(rows: Array(t.rows.suffix(tail)), olderCount: t.olderCount + t.rows.count - tail,
                                             choices: t.choices, pinned: t.pinned, pinKnown: t.pinKnown)), nil)
            }
            return (read, nil)
        }
        #endif
        guard let held = admitted, let request = Board.threadRequest(mac: held.url, session: session, tail: tail, tag: tag) else { return (.noAnswer, nil) }
        let owner = chatsOwner
        let mac = held.url.absoluteString
        let epoch = chatEpoch
        threadReadsAsked[session, default: 0] += 1
        let asked = threadReadsAsked[session, default: 0]
        let result = await env.send(request)
        let read = Board.readThread(status: result?.1.statusCode ?? 0, data: result?.0)
        let etag = result?.1.value(forHTTPHeaderField: "ETag")
        // Not after a forgetting (another computer or account) while it was on its way: that read is the one before's.
        // Nor a read asked before the one already kept (two can be on their way: the chat's poll and a read after a press).
        if tail == nil, case .thread = read, let data = result?.0, owner == chatsOwner, epoch == chatEpoch,
           asked > threadReadKept[session, default: 0], let file = threadFile(session, owner: owner, mac: mac) {
            threadReadKept[session] = asked
            try? FileManager.default.createDirectory(at: env.threads, withIntermediateDirectories: true)
            try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        }
        return (read, etag)
    }

    // kosmos#7810: whole-window reads asked per agent, and the number of the one last kept.
    private var threadReadsAsked: [String: Int] = [:]
    private var threadReadKept: [String: Int] = [:]
    // kosmos#7810: the conversation this phone last read from this computer for this account, or nil. Its rows only
    // (a question's row included, as text): never its buttons (no thread read, no buttons: the question may have moved on).
    func keptThread(for session: String) -> Board.Thread? {
        guard let mac = admitted?.url.absoluteString, let file = threadFile(session, owner: chatsOwner, mac: mac),
              let data = try? Data(contentsOf: file), let t = Board.parseThread(data) else { return nil }
        // kosmos#8952 slice (c): nor a row's Deny. Such a row stays a permission row (parsed before the Deny went).
        return Board.withoutChoices(t)
    }
    // One file per account, computer and agent, named by a hash of the three, so no name or address is in a file name.
    private func threadFile(_ session: String, owner: String?, mac: String) -> URL? {
        guard let owner, Board.isAgentSession(session) else { return nil }
        let key = SHA256.hash(data: Data((owner + "\n" + mac + "\n" + session).utf8)).map { String(format: "%02x", $0) }.joined()
        return env.threads.appendingPathComponent(key + ".json")
    }

    // kosmos#7032: one request through this client's own session to the Mac it is connected to, for the Projects tab and
    // a project's room (RoomStore), so they need no second session of their own. nil when not connected, when the request
    // cannot be made, or when no answer came. The caller reads the answer itself.
    // The Mac this client is connected to, for a link to its board (a room's info button); nil when not connected.
    var macURL: URL? { admitted?.url }
    // kosmos#7266 review 4: the board of the computer the switcher names, connected or not, so a + made before that
    // computer lets the phone in (or while it is offline) still targets it rather than the shared page's computer.
    var switcherURL: URL? { switcherShown.flatMap { Board.macURL(address: $0, coordinator: coordinator) } }

    func throughMac(_ build: (URL) -> URLRequest?) async -> (Data, HTTPURLResponse)? {
        guard let held = admitted, let request = build(held.url) else { return nil }
        return await env.send(request)
    }

    // kosmos#11730: Talk's "How is it going?": the Mac's one sentence on what this agent is doing (the body, any status:
    // the caller reads only a good one), or nil with no answer. The caller builds the request (Talk.progressRequest), so
    // this file names nothing of Talk's: the logic-test runners compile it without TalkLogic.swift.
    func readProgress(_ request: (URL) -> URLRequest?) async -> Data? {
        await throughMac(request)?.0
    }

    #if DEBUG
    // kosmos#10161: KOSMOS_SAMPLE_MISSED=left answers Leave it with the Mac's 200, and the next read has the task back on
    // its repeat; =pulled has task 28 back on it at the next read, as if it was left on another screen. Any other run
    // gets nil, as the sample has no Mac (=refused).
    func sampleLeaveMissed(project: String, number: Int) -> (Data, HTTPURLResponse)? {
        guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_MISSED"] == "left", let url = URL(string: "https://sample.invalid/"),
              let ok = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: nil) else { return nil }
        sampleLeft = number
        return (Data("{}".utf8), ok)
    }
    private func sampleReadTasks() async {
        let pulled = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_MISSED"] == "pulled"
        guard let number = sampleLeft ?? (pulled ? 28 : nil), let read = tasksList else { return }
        sampleLeft = nil
        let back = #"{"tasks":[{"projectId":"p-site","projectName":"Website","number":\#(number),"sentence":"Morning link check \#(number)","state":"scheduled","repeat":{"every":"day"},"repeatWords":"daily","repeatNextWords":"tomorrow at 9am","createdAt":"2026-10-23T14:00:00Z"}]}"#
        guard let scheduled = Board.parseTasks(Data(back.utf8))?.tasks.first else { return }
        try? await Task.sleep(nanoseconds: 300_000_000)   // a read takes time, so the answer is drawn first
        tasksList = Board.TasksRead(tasks: read.tasks.map { $0.id == scheduled.id ? scheduled : $0 },
                                    rosterUnknown: read.rosterUnknown, asking: read.asking)
    }
    private var sampleLeft: Int?
    #endif

    // Messages sent from a chat that its conversation does not hold yet, by agent, and each chat's unsent words. Kept
    // while the app runs, so neither is lost by leaving the chat (Mona Lisa's slice 3a spec).
    @Published private(set) var pending: [String: [Board.PendingSend]] = [:]
    // Not published: the chat keeps the words it is editing itself and puts them here when it goes, so typing redraws
    // only the chat, not the Agents list under it.
    var drafts: [String: String] = [:]
    // kosmos#7136: rows being sent again from this phone now (agent|at), the board's DM_RETRYING: drawn "sending…", and a
    // second tap sends nothing.
    @Published private(set) var resending: Set<String> = []
    // Published: a retry still reading counts as a send in the air, so the question's buttons are drawn off meanwhile.
    @Published private var retrying: Set<String> = []

    // `files` are the ones it carries (kosmos#7071): taken off the composer here, so they ride the bubble and a retry
    // sends them again. With no words, their names are the words, as on the board. false when nothing was sent.
    @discardableResult
    func post(_ text: String, files: [Board.Attached] = [], replyTo: String? = nil, to agent: Board.Agent) async -> Bool {
        let said = Board.sendWords(text, files: files)
        // Not while a press to this agent is in the air: one key and one paste never overlap (dmChoiceBlocksSend).
        // Not with the composer's files while another is still on its way to it: the message would go without it.
        // (Files sent again from a row are already on the Mac, and wait for nothing.)
        // By id (kosmos#10470 review 1): a file is the same file whatever caption it carries by now.
        let fromComposer = files.contains { f in attached[agent.session]?.contains { $0.id == f.id } == true }
        guard Board.fitsBoard(said), files.count <= Board.maxFiles, !pressing.contains(agent.session),
              !fromComposer || uploading[agent.session, default: 0] == 0 else { return false }
        let ids = Set(files.map(\.id))
        if !ids.isEmpty { attached[agent.session]?.removeAll { ids.contains($0.id) } }
        let item = Board.PendingSend(id: UUID().uuidString, text: said, at: env.now(), after: newestSeen[agent.session], files: files,
                                     replyTo: replyTo.flatMap { $0.isEmpty ? nil : $0 })
        pending[agent.session, default: []].append(item)
        await deliver(item.id, to: agent)
        return true
    }

    // MARK: Adding files (kosmos#7071, the board's attachUpload)

    // Files on the Mac waiting to go with the next message, by agent; files still on their way; and the line under the
    // composer about the last one that could not be added. Dropped with the chats (another account or Mac).
    // kosmos#7093: a project's room keeps its own under Board.roomAttachKey(project), which no agent's name can be.
    @Published private(set) var attached: [String: [Board.Attached]] = [:] {
        // kosmos#7944: a picture is kept only while its file waits on a composer. Every way off it (the x, Remove, a
        // send, forgetting the chats) goes through here, so none can leave one behind. A file put back after a send
        // that did not go comes back as a plain chip.
        didSet {
            guard !attachedPreviews.isEmpty else { return }
            let waiting = Set(attached.values.joined().map(\.id))
            let kept = attachedPreviews.filter { waiting.contains($0.key) }
            if kept.count != attachedPreviews.count { attachedPreviews = kept }
        }
    }
    /// kosmos#7944: a test's look at the moment a picture's composer copy starts (nil in the app).
    var beforePictureCopy: (() -> Void)?
    /// kosmos#7944: each picture waiting on a composer, by its id, as two small JPEGs (Board.attachedPicture).
    @Published private(set) var attachedPreviews: [String: Board.AttachedPicture] = [:]
    @Published private(set) var uploading: [String: Int] = [:]
    // kosmos#7682: moved on by cancelAdding and forgetChats, per chat, so an add from before a cancel neither counts nor lands.
    private(set) var addGeneration: [String: Int] = [:]
    // kosmos#7682 review 1: each chat's uploads still going, so the x can cancel them.
    private var uploadTasks: [String: [UUID: Task<(Data, HTTPURLResponse)?, Never>]] = [:]
    @Published var attachLine: [String: String] = [:]

    // What was picked: a file from Files (the person's own, never removed: the client copies it first), or a photo,
    // whose name and bytes come from the picker when it has loaded them (nil: it could not be read).
    enum Pick {
        case file(URL)
        case photo(load: () async -> (name: String, data: Data)?)
        // kosmos#9923: a file pasted from another app, copied by its load into a folder of its own (removed here once
        // read), so its size is checked before it is copied again and it is never read whole into memory.
        case pasted(load: () async -> Result<URL, Board.PasteRefusal>)
    }

    // Sends one pick to the Mac for this agent's next message, counted as on its way from the moment this is called (a
    // photo can take seconds to load). `epoch` is the chats' forgetting count when it was picked: a pick made under
    // another account or Mac is never sent under this one. The client's copy is removed once sent or refused.
    @discardableResult
    // kosmos#10471: `marks` is the waiting photo a marked copy was drawn on (the Mac names the two together).
    func attach(_ pick: Pick, epoch: Int, to agent: Board.Agent, marks: String? = nil) async -> String? {
        await attach(pick, epoch: epoch, key: agent.session, sample: Self.isSampleThread(agent.session, self)) { mac, name, type in
            Board.withMarks(Board.uploadRequest(mac: mac, session: agent.session, name: name, type: type), marks)
        }
    }
    private static func isSampleThread(_ session: String, _ client: BoardClient) -> Bool {
        #if DEBUG
        return client.sampleThreads[session] != nil
        #else
        return false
        #endif
    }
    // Shared with a project's room (kosmos#7093, RoomStore.attach): `key` is where the files wait (an agent's name, or
    // Board.roomAttachKey), `request` the upload for the Mac's address, the file's name and type.
    // kosmos#8045: answers with the waiting file's id, so a tile can take back the file its own tap made.
    @discardableResult
    func attach(_ pick: Pick, epoch: Int, key session: String, sample: Bool,
                request: (URL, String, String) -> URLRequest?) async -> String? {
        guard epoch == chatEpoch else { return nil }
        if let refusal = Board.uploadRefusal(size: nil, waiting: (attached[session]?.count ?? 0) + uploading[session, default: 0]) {
            attachLine[session] = refusal
            return nil
        }
        uploading[session, default: 0] += 1
        // kosmos#7682: the count comes back down on EVERY way out, not only the last line, unless this chat's adds were
        // cancelled meanwhile (cancelAdding already set it to none, and a later add may be counting).
        let generation = addGeneration[session, default: 0]
        // kosmos#7944 review 5: a picture's composer copy is made after its file lands, and the file stops counting as
        // on its way then, not when the copy ends (Send, the ten-file count and "Adding a file..." all read the count).
        var counted = true
        func stopCounting() {
            if counted, addGeneration[session, default: 0] == generation {
                uploading[session] = max(0, uploading[session, default: 0] - 1)
            }
            counted = false
        }
        defer { stopCounting() }
        let root = env.uploads
        let prepared: Board.Prepared
        switch pick {
        case .file(let url):
            prepared = await Self.offMain { Board.prepareUpload(from: url, root: root) }
        case .photo(let load):
            if let (name, data) = await load() {
                prepared = await Self.offMain { Board.prepareUpload(data: data, name: name, root: root) }
            } else {
                prepared = .refused("We could not read that photo.")
            }
        case .pasted(let load):
            switch await load() {
            case .success(let url):
                prepared = await Self.offMain { Board.prepareUpload(from: url, root: root) }
                try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
            case .failure(let refused):
                prepared = .refused(refused.line)
            }
        }
        defer { if case .ready(let file, _, _, _) = prepared { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) } }
        // The chats were forgotten meanwhile (another account or Mac): the pick belongs to the one before. Or the person
        // cancelled this chat's adds (kosmos#7682): the pick is dropped.
        guard epoch == chatEpoch, addGeneration[session, default: 0] == generation else { return nil }
        let result: Board.UploadResult
        var pictureFile: URL?   // kosmos#7944: a picture, whose copy for the composer is made once it is added
        switch prepared {
        case .refused(let why):
            result = .refused(why)
        case .ready(let file, let name, let type, let size):
            if Board.isPreviewableImage(type: type, name: name) { pictureFile = file }
            if sample {
                // The sample chats (a Debug build only): added at once, so a screenshot never shows a real Mac's file.
                result = .added(Board.Attached(id: String(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(24)), name: name))
            } else if let held = admitted, let request = request(held.url, name, type).map({ Board.withSize($0, size) }) {   // kosmos#9016
                // kosmos#7682 review 1: the upload runs as its own task, kept per chat, so the x CANCELS it (its
                // connection and the copy go), rather than only ignoring what it answers.
                let upload = env.upload
                let task = Task { await upload(request, file) }
                let id = UUID()
                uploadTasks[session, default: [:]][id] = task
                let answer = await task.value
                uploadTasks[session]?[id] = nil
                if uploadTasks[session]?.isEmpty == true { uploadTasks[session] = nil }   // review 2: no empty entry left
                result = Board.uploadResult(status: answer?.1.statusCode ?? 0, body: answer?.0, name: name, size: size)
            } else {
                result = Board.uploadResult(status: 0, body: nil, name: name, size: size)
            }
        }
        guard epoch == chatEpoch, addGeneration[session, default: 0] == generation else { return nil }
        switch result {
        case .added(let a):
            guard attached[session]?.contains(where: { $0.id == a.id }) != true else { return nil }
            attached[session, default: []].append(a)
            stopCounting()
            // kosmos#7944: the picture's copy for the composer is made AFTER the file is on the composer (review 3: made
            // before, the x on "Adding a file..." during it dropped a file the Mac already had), and after the upload
            // (review 1: nothing waits between the guard above the upload and the upload). The phone's copy is still
            // here: it goes when this add ends. keepPicture decides whether the copy is still wanted.
            if pictureFile != nil { beforePictureCopy?() }
            if let pictureFile, let picture = await Self.offMain({ Board.attachedPicture(of: pictureFile) }) {
                keepPicture(picture, for: a.id, epoch: epoch)
            }
            return a.id
        case .refused(let why):
            attachLine[session] = why
            return nil
        }
    }

    /// kosmos#7944: keeps a picture's composer copy only if its file is still waiting on a composer under the same
    /// chats (`epoch`): taken off, sent, or another account or computer meanwhile, and it is dropped.
    func keepPicture(_ picture: Board.AttachedPicture, for id: String, epoch: Int) {
        guard epoch == chatEpoch, attached.values.contains(where: { $0.contains { $0.id == id } }) else { return }
        attachedPreviews[id] = picture
    }

    // A copy can wait on Files fetching a file from the cloud for as long as that takes: on a dispatch thread, so it
    // never holds one of the few threads Swift's tasks share. (kosmos#7944: a picture's composer copy runs here too.)
    nonisolated private static func offMain<T: Sendable>(_ work: @escaping @Sendable () -> T) async -> T {
        await withCheckedContinuation { done in
            DispatchQueue.global(qos: .userInitiated).async { done.resume(returning: work()) }
        }
    }

    // kosmos#7682: the x on "Adding a file...": this chat's adds stop counting at once, its uploads still going are
    // cancelled, and anything they answer later is dropped. A photo still loading or a file still copying is not stopped;
    // its add ends at the next check and sends nothing. A file that reached the Mac before the cancel
    // stays there, as with the board's x.
    func cancelAdding(for session: String) {
        addGeneration[session, default: 0] += 1
        uploading[session] = nil
        // Review 1: the uploads still going are cancelled. The line under the composer can be an earlier file's refusal
        // from the same pick, which stays; "still being added" no longer holds, so it goes.
        if attachLine[session] == Board.stillAddingLine { attachLine[session] = nil }
        for task in (uploadTasks[session] ?? [:]).values { task.cancel() }
        uploadTasks[session] = nil
    }

    /// kosmos#7682: a multi-file pick, one at a time in the order picked; the x on `key` stops the rest of it.
    func addEach<Item>(_ items: [Item], key: String, _ add: (Int, Item) async -> Void) async {
        let generation = addGeneration[key, default: 0]
        for (index, item) in items.enumerated() {
            if addGeneration[key, default: 0] != generation { return }
            await add(index, item)
        }
    }

    /// kosmos#7682 review 1: a multi-file pick in an agent's chat.
    func attachAll(_ picks: [Pick], epoch: Int, to agent: Board.Agent) async {
        await addEach(picks, key: agent.session) { _, pick in await attach(pick, epoch: epoch, to: agent) }
    }

    // Taken off the composer. The Mac keeps the file it was sent (nothing there removes a stored one), as with the
    // board's x.
    func unattach(_ id: String, for session: String) {
        attached[session]?.removeAll { $0.id == id }
    }
    // kosmos#10470: the caption written on a waiting file (its picture's sheet). Kept on the file, so it goes with
    // the message that carries it and comes back with the file if that message did not go (reattach).
    func caption(_ text: String, on id: String, for session: String) {
        guard let i = attached[session]?.firstIndex(where: { $0.id == id }) else { return }
        let clean = Board.captionClean(text)
        if attached[session]?[i].caption != clean { attached[session]?[i].caption = clean }
    }
    // kosmos#7093: files a room post took off the box at the press, back in front of any added since, when it did not
    // go (or may not have). The Mac still holds them, so nothing is uploaded again.
    func reattach(_ files: [Board.Attached], for key: String) {
        let have = Set((attached[key] ?? []).map(\.id))
        let back = files.filter { !have.contains($0.id) }
        if !back.isEmpty { attached[key] = back + (attached[key] ?? []) }
    }

    // Again, for one that was not taken, only while the agent is running (the spec: no retry until the status changes).
    func retry(_ id: String, to agent: Board.Agent, dropReply: Bool = false) async {
        guard !retrying.contains(id), !pressing.contains(agent.session), let i = pending[agent.session]?.firstIndex(where: { $0.id == id }),
              pending[agent.session]?[i].failed == true, isRunning(agent) else { return }
        // A second tap while this one reads or sends does nothing.
        retrying.insert(id)
        defer { retrying.remove(id) }
        // One that got no answer may have arrived: read first, and send only if the conversation does not hold it.
        // (It stays failed while reading: settle matches a failed-without-answer message by its words, never a sending one.)
        // A read that comes back after the chats were forgotten (another account or Mac) settles nothing and sends nothing.
        let epoch = chatEpoch
        if pending[agent.session]?[i].state == .failed(reason: nil) {
            let read = await thread(for: agent.session)
            guard epoch == chatEpoch else { return }
            if case .thread(let t) = read { settle(t, for: agent.session) }
        }
        guard epoch == chatEpoch, let k = pending[agent.session]?.firstIndex(where: { $0.id == id }), pending[agent.session]?[k].failed == true else { return }
        // kosmos#7083: the reply dropped only now that it goes (a refused retry above keeps it).
        if dropReply { pending[agent.session]?[k].replyTo = nil }
        pending[agent.session]?[k].state = .sending
        await deliver(id, to: agent)
    }

    // kosmos#7136: Try again on a message the Mac could not deliver, as the board's dmRetrySend: the same words into the
    // same row (retry_of), so it stays one message, and only where the board offers it (Board.failedLine). What to say
    // after, or nil when nothing was sent (not offered, already going, a press in the air, or the chats forgotten
    // meanwhile). The chat reads the conversation again after, which shows the row as it now is.
    func sendAgain(_ row: Board.ChatRow, newestMineAt: String?, to agent: Board.Agent) async -> Board.RetrySaid? {
        guard let at = row.atRaw, Board.failedLine(row, newestMineAt: newestMineAt, flying: false)?.canRetry == true,
              !pressing.contains(agent.session) else { return nil }
        let key = agent.session + "|" + at
        guard !resending.contains(key) else { return nil }
        let epoch = chatEpoch
        resending.insert(key)
        // Not after the chats were forgotten meanwhile: that emptied the set, and a new chat's mark is not this one's.
        defer { if epoch == chatEpoch { resending.remove(key) } }
        let said: Board.RetrySaid
        #if DEBUG
        if sampleThreads[agent.session] != nil { said = sampleRetry(at, to: agent.session) } else { said = await sendRetry(row.text, at: at, to: agent.session) }
        #else
        said = await sendRetry(row.text, at: at, to: agent.session)
        #endif
        return epoch == chatEpoch ? said : nil
    }

    private func sendRetry(_ text: String, at: String, to session: String) async -> Board.RetrySaid {
        guard let held = admitted, let request = Board.retryRequest(mac: held.url, session: session, text: text, retryOf: at) else {
            // Nothing was sent, so nothing is in doubt.
            return Board.RetrySaid(said: Board.sentence("we could not send it again"), refused: true)
        }
        let answer = await env.send(request)
        return Board.retryResult(status: answer?.1.statusCode ?? 0, body: answer?.0)
    }

    #if DEBUG
    // The sample chats (a Debug build only): the row goes, as the Mac would place it.
    private func sampleRetry(_ at: String, to session: String) -> Board.RetrySaid {
        guard let sample = sampleThreads[session], let i = sample.rows.firstIndex(where: { $0.atRaw == at && $0.who == .person }) else {
            return Board.RetrySaid(said: Board.sentence("there is no message of yours at that time to send again"), refused: true)
        }
        var rows = sample.rows
        rows[i].notSent = nil; rows[i].because = nil; rows[i].resendable = false; rows[i].retryable = false
        sampleThreads[session] = Board.Thread(rows: rows, olderCount: sample.olderCount, choices: sample.choices)
        return Board.RetrySaid(said: "Sent.", refused: false)
    }
    #endif

    func isSendingAgain(_ row: Board.ChatRow, for session: String) -> Bool { row.atRaw.map { resending.contains(session + "|" + $0) } ?? false }

    // A failed reply sent again without its reply (kosmos#7083): the Mac refuses one whose original has gone, and says to
    // send it as a new message.
    func retryWithoutReply(_ id: String, to agent: Board.Agent) async {
        guard let i = pending[agent.session]?.firstIndex(where: { $0.id == id }), pending[agent.session]?[i].failed == true else { return }
        await retry(id, to: agent, dropReply: true)
    }

    // MARK: Reacting (kosmos#7083, the board's DM reactions #3650)

    // Toggles the person's reaction on one of the agent's messages, named by its `at`. The answer carries that message's
    // fresh pills, so the chat repaints the one row; the next read confirms it.
    func react(_ emoji: String, at: String, to agent: Board.Agent) async -> Board.ReactResult {
        #if DEBUG
        if let sample = sampleThreads[agent.session] {
            // The sample chats (a Debug build only): toggled in memory, as the Mac would.
            guard let i = sample.rows.firstIndex(where: { $0.atRaw == at && $0.who == .agent }) else { return .refused("there is no message from this agent at that time to react to") }
            var rows = sample.rows
            let had = rows[i].reactions.contains { $0.emoji == emoji }
            rows[i].reactions = had ? rows[i].reactions.filter { $0.emoji != emoji } : rows[i].reactions + [Board.ChatReaction(emoji: emoji, count: 1, mine: true)]
            sampleThreads[agent.session] = Board.Thread(rows: rows, olderCount: sample.olderCount, choices: sample.choices)
            return .reacted(at: at, pills: rows[i].reactions)
        }
        #endif
        guard let held = admitted, let request = Board.reactRequest(mac: held.url, session: agent.session, at: at, emoji: emoji) else {
            return .refused("We could not react to that just now.")
        }
        let answer = await env.send(request)
        return Board.reactResult(status: answer?.1.statusCode ?? 0, body: answer?.0)
    }

    // MARK: Deleting the person's own message (kosmos#7614)

    // Deletes one of the person's own messages, named by its `at`. The chat takes the row out on .deleted; the next read
    // confirms it.
    func deleteMessage(at: String, to agent: Board.Agent) async -> Board.DeleteResult {
        #if DEBUG
        if let sample = sampleThreads[agent.session] {
            // The sample chats (a Debug build only): removed in memory, as the Mac would; nobody had read it.
            guard sample.rows.contains(where: { $0.atRaw == at && $0.who == .person }) else { return .refused("No message of yours at that time.") }
            sampleThreads[agent.session] = Board.withoutMessage(sample, at: at)
            // kosmos#8221 slice 17: KOSMOS_SAMPLE_DELETE_SHIFTS=1 (meant for a delete of the newest message) makes Dana's
            // long chat behave as the Mac's latest window does on a delete: one message fewer, so the newest earlier
            // message moves into the window (olderCount - 1). It has the text and time sampleOlder gives that position,
            // and an id of its own.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DELETE_SHIFTS"] == "1", agent.session == "dana",
               let now = sampleThreads["dana"], now.olderCount > 0 {
                let p = now.olderCount - 1
                let atP: String = "2026-10-23T" + String(format: "%02d:%02d:00Z", 6 + p / 60, p % 60)
                let text: String = p % 3 == 0 ? "Checking the venue list, item \(p + 1)." : "Noted."
                let row = Board.ChatRow(id: "sample-shifted-\(p)", atRaw: atP, at: Board.isoDate(atP), text: text, who: p % 2 == 0 ? .agent : .person)
                sampleThreads["dana"] = Board.Thread(rows: [row] + now.rows, olderCount: p, choices: now.choices)
            }
            return .deleted(told: [])
        }
        #endif
        guard let held = admitted, let request = Board.deleteRequest(mac: held.url, session: agent.session, at: at) else {
            return .refused("We could not delete that just now.")
        }
        let answer = await env.send(request)
        return Board.deleteResult(status: answer?.1.statusCode ?? 0, body: answer?.0)
    }

    // MARK: A direct conversation's current decision (kosmos#11129; the board's kosmos#11115)

    // Pins the message at `at` (from '' the person's, the agent's name its own, nil any one message at that time). ifNone is
    // an Undo's: it puts a decision back only while nothing has been pinned since. agentRow asks again by time among the
    // agent's rows only (one kept under an earlier name). Status 0 when no answer came.
    func pinDecision(at: String, from: String?, ifNone: Bool = false, agentRow: Bool = false, to agent: Board.Agent) async -> Board.DMPinAnswer {
        #if DEBUG
        if let sample = sampleThreads[agent.session] {
            // The sample chats (a Debug build only): pinned in memory, as the Mac would.
            let had = sampleDMPins[agent.session]
            if ifNone, had != nil { return Board.DMPinAnswer(status: 409, pin: nil, replaced: false, newer: true) }
            guard let row = sample.rows.last(where: { r in
                r.atRaw == at && Board.dmPinOk(r) && (agentRow ? r.who == .agent : from.map { $0.isEmpty ? r.who == .person : r.who == .agent } ?? true)
            }) else { return Board.DMPinAnswer(status: 404, pin: nil, replaced: false, newer: false) }
            let pin = Board.localDMPin(row, session: agent.session)
            sampleDMPins[agent.session] = pin
            return Board.DMPinAnswer(status: 200, pin: pin, replaced: had != nil && (had?.at != pin.at || had?.from != pin.from), newer: false)
        }
        #endif
        guard let held = admitted,
              let request = Board.dmPinRequest(mac: held.url, session: agent.session, at: at, from: from, ifNone: ifNone, agentRow: agentRow) else {
            return Board.DMPinAnswer(status: 0, pin: nil, replaced: false, newer: false)
        }
        let answer = await env.send(request)
        return Board.dmPinAnswer(status: answer?.1.statusCode ?? 0, body: answer?.0)
    }

    // Takes off the pin shown (named by its `at` and `from`); a newer one pinned meanwhile stays (.newer).
    func unpinDecision(_ pin: Board.DMPin, of agent: Board.Agent) async -> Board.DMUnpinAnswer {
        #if DEBUG
        if sampleThreads[agent.session] != nil {
            guard let now = sampleDMPins[agent.session] else { return .done }
            if now.at != pin.at || now.from != pin.from { return .newer }
            sampleDMPins[agent.session] = nil
            return .done
        }
        #endif
        guard let held = admitted, let request = Board.dmUnpinRequest(mac: held.url, session: agent.session, at: pin.at, from: pin.from) else { return .failed }
        let answer = await env.send(request)
        return Board.dmUnpinAnswer(status: answer?.1.statusCode ?? 0, body: answer?.0)
    }

    // The whole of a pinned message that may have been cut (GET .../thread/pin), for the pin with `key`.
    func pinnedWhole(of agent: Board.Agent, key: String) async -> Board.DMPinWhole {
        #if DEBUG
        if let sample = sampleThreads[agent.session] {
            guard let p = sampleDMPins[agent.session], Board.dmPinKey(p) == key, let row = Board.dmPinRow(p, in: sample.rows) else { return .failed }
            return .words(row.text)
        }
        #endif
        guard let held = admitted, let request = Board.dmPinWholeRequest(mac: held.url, session: agent.session) else { return .failed }
        let answer = await env.send(request)
        return Board.dmPinWhole(status: answer?.1.statusCode ?? 0, body: answer?.0, key: key)
    }

    // MARK: Dismissing an unsent draft (kosmos#8958, the board's dmDraftDismiss)

    // true when the draft is gone (dismissed now, or already); false when it stays, and the chat says so.
    func dismissDraft(id: String, of agent: Board.Agent) async -> Bool {
        #if DEBUG
        if let sample = sampleThreads[agent.session] {
            // The sample chats (a Debug build only): removed in memory, as the Mac would.
            sampleThreads[agent.session] = Board.withoutDraft(sample, id: id)
            return true
        }
        #endif
        guard let held = admitted, let request = Board.draftDismissRequest(mac: held.url, session: agent.session, id: id) else { return false }
        let answer = await env.send(request)
        return Board.draftDismissed(status: answer?.1.statusCode ?? 0)
    }

    // MARK: Answering a question (kosmos#7016, the board's dmChoicePress)

    // Agents with a press in the air: their buttons are drawn off, and a typed send waits.
    @Published private(set) var pressing: Set<String> = []
    // The last press that may have gone, per agent: for 6 s (the board's DM_CHOICE_ANSWERED_MS) the same question's
    // buttons stay off, so a quick second press cannot answer twice while the next read still shows the old screen.
    struct Answered: Equatable { let key: String; let at: Date; let sure: Bool; let n: Int }
    @Published private(set) var answered: [String: Answered] = [:]
    static let answeredLock: TimeInterval = 6

    // nil when nothing was pressed (one already in the air, a typed send in the air, or the chats were forgotten meanwhile).
    func press(_ option: Board.ChoiceOption, of choices: Board.Choices, to agent: Board.Agent) async -> Board.PressResult? {
        guard !pressing.contains(agent.session), !isSending(agent.session) else { return nil }
        let epoch = chatEpoch
        pressing.insert(agent.session)
        answered[agent.session] = nil
        let result: Board.PressResult
        #if DEBUG
        if sampleThreads[agent.session] != nil { result = samplePress(option, to: agent.session) } else { result = await sendPress(option, choices, agent.session) }
        #else
        result = await sendPress(option, choices, agent.session)
        #endif
        // A reset meanwhile (another account or Mac) already emptied this; the answer belongs to the chat before.
        guard epoch == chatEpoch else { return nil }
        pressing.remove(agent.session)
        if result.mayHaveSent { answered[agent.session] = Answered(key: choices.key, at: env.now(), sure: result == .sent, n: option.n) }
        return result
    }

    private func sendPress(_ option: Board.ChoiceOption, _ choices: Board.Choices, _ session: String) async -> Board.PressResult {
        // Not connected: nothing was sent, so the buttons come back.
        guard let held = admitted,
              let request = Board.pressRequest(mac: held.url, session: session, option: option, asked: choices.asked, request: choices.request, denyOnly: choices.denyOnly)
        else { return .refused(Shell.macUnreachableTitle(shownMacName) + ". Try again in a moment.") }   // kosmos#7197: named
        let answer = await env.send(request)
        return Board.pressResult(status: answer?.1.statusCode ?? 0, body: answer?.0)
    }

    // MARK: Earlier messages (kosmos#7016 part 3)

    // A page of earlier messages ending before `before`; nil when the chats were forgotten meanwhile (the page belongs
    // to the chat before).
    func olderPage(_ session: String, before: Int) async -> Board.OlderRead? {
        let epoch = chatEpoch
        #if DEBUG
        if var sample = sampleOlder(session, before: before) {
            // kosmos#8221 slice 14: KOSMOS_SAMPLE_OLDER_MOVED=<k> answers the k-th sample page asked for in this launch (any chat) "moved" (the conversation changed
            // under it), as the Mac's answer reads when it is not the range asked for, so the loaded pages start again.
            Self.sampleOlderAsks += 1
            if let k = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_OLDER_MOVED"].flatMap(Int.init), k == Self.sampleOlderAsks {
                sample = .moved
            }
            // kosmos#8221 slice 7: KOSMOS_SAMPLE_OLDER_DELAY=<s> holds the sample page back, so a check sees the top, the
            // loading line, and the page landing as three moments (a sample page is otherwise there at once).
            if let s = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_OLDER_DELAY"].flatMap(Double.init), s > 0 {
                try? await Task.sleep(nanoseconds: UInt64(s * 1_000_000_000))
            }
            return sample
        }
        #endif
        guard let held = admitted, let request = Board.olderRequest(mac: held.url, session: session, before: before) else {
            return .failed(Board.olderFailed)
        }
        let answer = await env.send(request)
        guard epoch == chatEpoch else { return nil }
        return Board.readOlder(status: answer?.1.statusCode ?? 0, data: answer?.0, before: before)
    }

    // MARK: Files (kosmos#7016 part 2)

    // First-page pictures for file cards, by attachment id: drawn small (192 px) once, never the file itself (an image's
    // preview route answers with the whole image), nothing kept on disk; a GIF's whole file is kept apart, in gifPictures. A picture that downloads and draws is fetched once
    // per run; a passing failure is fetched again as below.
    @Published private(set) var thumbnails: [String: Data] = [:]
    private var thumbnailAsked: Set<String> = []
    // kosmos#10095: a passing failure is asked again on the next draw, up to thumbnailTries downloads; then not again until
    // thumbnailRetryAfter seconds have passed (Board.thumbnailWaitOver), when its next draw asks again.
    private var thumbnailFailed: [String: Int] = [:]
    private var thumbnailGaveUpAt: [String: Date] = [:]
    static let thumbnailTries = 3
    static let thumbnailRetryAfter: TimeInterval = 120
    private func thumbnailAskAgain(_ id: String) {
        thumbnailFailed[id, default: 0] += 1
        if thumbnailFailed[id, default: 0] < Self.thumbnailTries { thumbnailAsked.remove(id) } else { thumbnailGaveUpAt[id] = env.now() }
    }
    private func thumbnailWaitOver(_ id: String) -> Bool {
        guard let gave = thumbnailGaveUpAt[id] else { return false }
        return Board.thumbnailWaitOver(gaveUp: gave, now: env.now(), after: Self.thumbnailRetryAfter)
    }
    // Written as an actor so the shrinks take turns and none runs on the main actor (no check measures either). Downloads
    // are not limited, so each file waiting here (up to 12 MB) is held in memory until its turn. Taking turns also bounds
    // the decode's memory to one picture's bitmap at a time. Unlike offMain, a shrink holds one of Swift's shared task
    // threads while it runs; one at a time, so at most one.
    private actor Shrinker { func small(_ data: Data) -> Data? { BoardClient.smallPicture(data) } }
    private static let shrinker = Shrinker()

    func loadThumbnail(_ a: Board.Attachment) async {
        if thumbnailWaitOver(a.id) {
            thumbnailGaveUpAt[a.id] = nil
            thumbnailFailed[a.id] = nil
            thumbnailAsked.remove(a.id)
        }
        // kosmos#11478: a GIF drawn again is the newest kept, so the ones on screen are the last to go.
        if gifPictures[a.id] != nil { touchGIFPicture(a.id) }
        guard Board.hasThumbnail(a), let path = a.preview, !thumbnailAsked.contains(a.id) else { return }
        thumbnailAsked.insert(a.id)
        #if DEBUG && canImport(UIKit)
        if let sample = sampleThumbnail(a) {
            thumbnails[a.id] = sample
            // kosmos#11478: the sample GIF is kept whole too, as a downloaded one is, so its card plays it inline.
            if a.id == Self.sampleGIFID, let gif = Self.sampleGIF(), Board.keepsWholeGIF(a, data: gif) {
                keepGIFPicture(gif, for: a.id)
                if let shape = Board.gifShape(gif), gifShapes[a.id] != shape { gifShapes[a.id] = shape }
            }
            return
        }
        #endif
        let epoch = chatEpoch
        guard let held = admitted, let request = Board.attachmentRequest(mac: held.url, path: path) else { thumbnailAsked.remove(a.id); return }
        let answer = await env.send(request)
        // After a reset the asked set is the new chat's: leave it alone.
        guard epoch == chatEpoch else { return }
        // No answer is a passing failure (thumbnailAskAgain), unless the row scrolled away and its task was cancelled: then it
        // is asked again on its next draw and counts no try. A download that answered is kept.
        guard let (data, response) = answer else {
            if Task.isCancelled { thumbnailAsked.remove(a.id) } else { thumbnailAskAgain(a.id) }
            return
        }
        let isImage = (response.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased().hasPrefix("image/")
        let ok = (200...299).contains(response.statusCode)
        if ok, isImage {
            let small = await Self.shrinker.small(data)
            guard epoch == chatEpoch else { return }
            if let small {
                thumbnails[a.id] = small; thumbnailFailed[a.id] = nil
                // kosmos#11478: a GIF is also kept whole, so its card can play it inline (FileCard, gifPictures).
                if Board.keepsWholeGIF(a, data: data) {
                    keepGIFPicture(data, for: a.id)
                    if let shape = Board.gifShape(data), gifShapes[a.id] != shape { gifShapes[a.id] = shape }
                }
            }
        }
        // A passing failure (a 5xx, or the gate's sign-in page in place of a picture) is asked again (thumbnailAskAgain).
        // A 404, a picture the phone cannot draw (an SVG, say), or one that arrived and could not be shrunk, is not: it
        // would be downloaded again on every scroll.
        else if response.statusCode >= 500 || (ok && !isImage) { thumbnailAskAgain(a.id) }
    }

    // kosmos#7864: a link preview's picture, by its path on the Mac (/api/unfurl/image, the Mac fetches the site, never
    // the phone), decoded once, off the main thread, at most 900 px on its longer side (the card's width at @3x), fetched
    // once per run, the newest `previewImageCap` kept in memory (a screen shows a few cards; a decoded picture can be
    // 3 MB), all dropped on a memory warning (ChatView and RoomView), nothing on disk. A dropped one is fetched again when drawn.
    @Published private(set) var previewImages: [String: CGImage] = [:]
    private var previewImageAsked: Set<String> = []
    private var previewImageOrder: [String] = []
    static let previewImageCap = 12
    // Bumped by a memory-warning drop, so a picture already on its way when the pictures were dropped is not kept after it.
    // Published: a card's load task id carries it, so a drop with nothing cached yet still redraws and reloads the cards.
    @Published private(set) var previewGeneration = 0
    // The id of a card's picture-loading task, shared by the chat and the room: it changes when the picture goes (dropped
    // for room) or a drop's generation moves, so a drawn card loads its picture again. nil: no picture to load.
    func previewTaskKey(_ p: Board.LinkPreview?) -> String? {
        p?.image.map { $0 + (previewImages[$0] == nil ? "#missing" : "#kept") + "#\(previewGeneration)" }
    }
    func dropPreviewImages() {
        releasePreviewImages()
        previewGeneration += 1
    }
    // A chat closing: the pictures kept so far go, without the generation, so the next chat's pictures already on their way
    // are kept. A load of the closing chat's still on its way can land after this; it is one of the capped 12, and goes
    // at the next close or memory warning.
    func releasePreviewImages() {
        if !previewImages.isEmpty { previewImages = [:] }   // no redraw for nothing
        previewImageAsked = []
        previewImageOrder = []
    }

    // kosmos#11478: a GIF's whole file (Board.keepsWholeGIF), for its card to play inline; its 192 px still stays in
    // `thumbnails`. The newest are kept, no more than gifPictureCap of them and gifPictureMaxBytes in all, through a
    // memory warning and a chat closing (rooms and the task page share them). One past the caps goes, and is fetched
    // again when its card is drawn again; its shape stays in gifShapes, so its card keeps its room meanwhile and shows
    // its still. Decoded frames are held by the card on screen and in GIFFrames' cache.
    @Published private(set) var gifPictures: [String: Data] = [:]
    @Published private(set) var gifShapes: [String: Board.GIFShape] = [:]
    private var gifPictureOrder: [String] = []
    static let gifPictureCap = 8
    static let gifPictureMaxBytes = 24 * 1024 * 1024
    private func touchGIFPicture(_ id: String) {
        guard gifPictureOrder.last != id else { return }
        gifPictureOrder.removeAll { $0 == id }
        gifPictureOrder.append(id)
    }
    private func keepGIFPicture(_ data: Data, for id: String) {
        gifPictures[id] = data
        gifPictureOrder.removeAll { $0 == id }
        gifPictureOrder.append(id)
        while gifPictureOrder.count > 1, gifPictureOrder.count > Self.gifPictureCap
                || gifPictureOrder.reduce(0, { $0 + (gifPictures[$1]?.count ?? 0) }) > Self.gifPictureMaxBytes {
            let oldest = gifPictureOrder.removeFirst()
            gifPictures[oldest] = nil
            thumbnailAsked.remove(oldest)
        }
    }

    private func keepPreviewImage(_ image: CGImage, at path: String) {
        previewImages[path] = image
        previewImageOrder.removeAll { $0 == path }
        previewImageOrder.append(path)
        while previewImageOrder.count > Self.previewImageCap {
            let oldest = previewImageOrder.removeFirst()
            previewImages[oldest] = nil
            previewImageAsked.remove(oldest)   // drawn again later, it is fetched again
        }
    }

    func loadPreviewImage(_ p: Board.LinkPreview) async {
        guard let path = p.image, !previewImageAsked.contains(path) else { return }
        previewImageAsked.insert(path)
        let generation = previewGeneration
        #if DEBUG && canImport(UIKit)
        if let sample = samplePreviewImage(path).flatMap({ Self.picture($0, maxPixels: 900) }) { keepPreviewImage(sample, at: path); return }
        #endif
        let epoch = chatEpoch
        guard let held = admitted, let request = Board.attachmentRequest(mac: held.url, path: path) else { previewImageAsked.remove(path); return }
        let answer = await env.send(request)
        // Across a drop, the asked set is a later load's: leave it alone.
        guard epoch == chatEpoch, generation == previewGeneration else { return }
        guard let (data, response) = answer else { previewImageAsked.remove(path); return }
        let isImage = (response.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased().hasPrefix("image/")
        let ok = (200...299).contains(response.statusCode)
        if ok, isImage {
            // Decoded off the main actor (a page's picture is often a large JPEG), then kept only for the same chat.
            let pic = await Task.detached(priority: .utility) { Self.picture(data, maxPixels: 900) }.value
            guard epoch == chatEpoch, generation == previewGeneration else { return }
            if let pic { keepPreviewImage(pic, at: path) }
        }
        // As the thumbnails: a passing failure is asked again when its card is next drawn (scrolled back, or a drop), a
        // 404 or a picture the phone cannot draw is not.
        else if response.statusCode >= 500 || (ok && !isImage) { previewImageAsked.remove(path) }
    }

    // kosmos#7864: a picture decoded at most `maxPixels` on its longer side; nil for bytes that are not a picture.
    nonisolated static func picture(_ data: Data, maxPixels: Int) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: maxPixels,
            kCGImageSourceCreateThumbnailWithTransform: true,
        ] as CFDictionary)
    }

    // A picture drawn at most 192 px on its longer side (a 64 pt square at @3x), as PNG; nil for bytes that are not a picture.
    nonisolated static func smallPicture(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 192,
                kCGImageSourceCreateThumbnailWithTransform: true,
              ] as CFDictionary) else { return nil }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, "public.png" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, nil)
        return CGImageDestinationFinalize(dest) ? out as Data : nil
    }

    // The file, fetched from the Mac and saved where the phone opens it (Quick Look, or WebFileView for a web page:
    // Board.fileName); nil when it could not be fetched.
    func fetchFile(_ a: Board.Attachment) async -> URL? {
        let webDocument = Board.isWebDocument(name: a.name, type: a.type)
        let epoch = chatEpoch
        #if DEBUG
        if let sample = sampleFile(a) {
            // kosmos#11267: KOSMOS_SAMPLE_FILE_DELAY_MS=<n> makes each sample file arrive n ms late, so the swipe's later files
            // come after the viewer is open, as they do from a real Mac (WebFileUITests.testAMessagesFilesSwipeInOneViewer).
            if let ms = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_FILE_DELAY_MS"].flatMap(UInt64.init), ms > 0 {
                try? await Task.sleep(nanoseconds: ms * 1_000_000)
            }
            return sample
        }
        #endif
        guard let held = admitted, let request = Board.attachmentRequest(mac: held.url, path: a.url),
              let (data, answer) = await env.send(request), epoch == chatEpoch,
              (200...299).contains(answer.statusCode) else { return nil }
        // The gate's sign-in page can stand in for the file (Board.fileAnswerAccepted).
        guard Board.fileAnswerAccepted(webDocument: webDocument, contentType: answer.value(forHTTPHeaderField: "Content-Type") ?? "",
                                       disposition: answer.value(forHTTPHeaderField: "Content-Disposition") ?? "") else { return nil }
        let folder = env.files.appendingPathComponent(a.id, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            // kosmos#8953: fileName, so a page sent under a plain name is saved as the page it is and opens in WebFileView.
            let file = folder.appendingPathComponent(Board.fileName(a.name, type: a.type))
            // Encrypted while the phone is locked. macOS refuses the option (ios/LogicTests run there), so iOS only.
            #if os(iOS)
            try data.write(to: file, options: [.atomic, .completeFileProtection])
            #else
            try data.write(to: file, options: [.atomic])
            #endif
            return file
        } catch { return nil }
    }

    // kosmos#11267: what the swipe shows in place of a file that could not be fetched: a short note, saved as a file of its
    // own in the files folder (so closed removes it as it removes a fetched one). Nil if even that cannot be written.
    func notFetched(_ a: Board.Attachment) -> URL? {
        let folder = env.files.appendingPathComponent("not-fetched-" + a.id, isDirectory: true)
        let file = folder.appendingPathComponent("Not opened.txt")
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            // Its words name the file, so it is kept as a fetched file is (iOS only: macOS refuses the option).
            #if os(iOS)
            try Data(Board.swipeNotFetched(a.name).utf8).write(to: file, options: [.atomic, .completeFileProtection])
            #else
            try Data(Board.swipeNotFetched(a.name).utf8).write(to: file, options: [.atomic])
            #endif
            return file
        } catch { return nil }
    }

    // Quick Look closed: the file it showed goes (opened again, it is fetched again).
    func closed(_ file: URL) {
        // Only a file's own folder inside the files folder, never the files folder itself or anything outside it.
        let folder = file.deletingLastPathComponent().standardizedFileURL
        guard folder.deletingLastPathComponent().path == env.files.standardizedFileURL.path else { return }
        try? FileManager.default.removeItem(at: folder)
    }

    // The answered lock for this question, while it lasts.
    func answeredNow(_ session: String, key: String) -> Answered? {
        guard let a = answered[session], a.key == key, env.now().timeIntervalSince(a.at) < Self.answeredLock else { return nil }
        return a
    }

    // A typed send in the air: one sending, or a retry still reading before it sends.
    func isSending(_ session: String) -> Bool {
        // kosmos#7136: a Try again on a kept row is a send in the air too (it types into the same window).
        pending[session]?.contains { $0.state == .sending || retrying.contains($0.id) } == true
            || resending.contains { $0.hasPrefix(session + "|") }
    }

    // What the chats hold belongs to one account on one Mac: dropped when either changes, so nothing typed or failed
    // under one is shown, or sent, under another.
    // A sign-out, or a sign-in as someone else, reported by the web view (PushNotificationManager.accountChanges).
    // The loop is stopped first, so a read in flight under the old account cannot write its list back afterwards, and
    // started again if it was running, under whoever is signed in now.
    func accountChanged(why: String) {
        let running = loop != nil
        // kosmos#9670 review iteration 3: the sign-in that started the Allow list changes the account itself, just after;
        // the list is asked again under it, as the run is, or nothing would knock at all.
        // Review iteration 6: a list that has ended still showing (Ask again on screen) is asked again too.
        let listing = allowRunIsList && (allowRun != nil || !allowRows.isEmpty)
        stop()
        forget(why: why)
        inviteStep = nil; inviteStepOf = nil; inviteStepAskedOf = nil   // kosmos#6255: the last account's link must not stay up
        if running { start() }
        // Review iteration 8: under the new account nothing of the old list is kept (no check mark it never earned).
        if listing { startList(again: true, keep: []) }
    }

    // Who the chats belong to (a fingerprint of the Kosmos+ session they were made under).
    private var chatsOwner: String?

    /// kosmos#8055: why the chats were last forgotten, in words, read by the Agents tab when an open chat closes.
    private(set) var chatsForgottenWhy = ""
    /// kosmos#8055: whether the person chose that (a computer they picked), so no line says it closed on its own.
    private(set) var chatsForgottenByPerson = false
    /// kosmos#8055: the chat the Agents tab has open and the chatEpoch it opened under, kept here, outside the tab, so a
    /// tab drawn again can tell it lost one, and whether the chats were forgotten meanwhile.
    var chatOpen: (session: String, name: String, epoch: Int)? {
        didSet { if chatOpen != nil { chatsForgottenByPerson = false } }   // a chat opened since: a later forget is news
    }
    /// kosmos#8055: the open chat's link closed while the app was not in front, so the record is kept for the next appear,
    /// and which Agents tab already said so (its own id), so that tab does not say it twice and a new one does.
    var chatClosedAway = false
    var chatClosedAwaySaidBy: UUID?
    /// kosmos#8055: the last thing that changed the tabs (ContentView), and when, named in the line a close writes.
    var lastTabsChange: (what: String, at: Date)?
    func noteTabsChange(_ what: String) { lastTabsChange = (what, Date()) }
    /// kosmos#8055: on any change of account, another account's agent name never shows: the kept name goes, and the open
    /// chat's record keeps only that one was open (and its epoch), so a tab drawn again still says a chat closed.
    private func blankOpenChat() {
        UserDefaults.standard.removeObject(forKey: Board.openChatKey)
        UserDefaults.standard.removeObject(forKey: Board.openChatKeptKey)   // never reopened on another account
        chatOpen = chatOpen.map { (session: "", name: "", epoch: $0.epoch) }
    }
    /// kosmos#8055: when the app last came to the front (ContentView), to tell the screen's own close from a press on back.
    var cameBackAt: Date?
    // Another Mac keeps chatsOwner (the account has not changed); forget() clears it.
    private func forgetChats(why: String, byPerson: Bool = false) {
        chatsForgottenWhy = why
        chatsForgottenByPerson = byPerson
        heldStartOver()
        starNote = nil   // kosmos#7034: a star note was about the other computer's list
        starBurst = nil   // kosmos#8706: and so was a burst
        starring = []   // kosmos#7034 review 3: a save still out was for the other computer; its answer is dropped
        muting = []; muteHeld = [:]; clearMuteNote()   // kosmos#11485: the same, for mutes
        pending = [:]
        sortProjects = [:]   // kosmos#7421: By project's names were the other computer's or account's
        pressing = []
        answered = [:]
        thumbnails = [:]
        thumbnailAsked = []
        thumbnailFailed = [:]
        thumbnailGaveUpAt = [:]
        gifPictures = [:]
        gifShapes = [:]
        gifPictureOrder = []
        previewImages = [:]
        previewImageAsked = []
        previewImageOrder = []
        // Files opened under the account or Mac before are not left on the phone.
        try? FileManager.default.removeItem(at: env.files)
        drafts = [:]
        attached = [:]
        // kosmos#7682: an add still in flight from before must not take a later add's count down when it ends.
        for session in uploading.keys { addGeneration[session, default: 0] += 1 }
        for tasks in uploadTasks.values { for task in tasks.values { task.cancel() } }   // the account before's
        uploadTasks = [:]
        uploading = [:]
        attachLine = [:]
        // Picked files still waiting to go are not left on the phone either.
        try? FileManager.default.removeItem(at: env.uploads)
        // kosmos#7810: nor the conversations kept for a fast open.
        try? FileManager.default.removeItem(at: env.threads)
        resending = []
        newestSeen = [:]
        // An open chat is showing what was forgotten: it resets when this moves (ChatView, AgentsView).
        chatEpoch += 1
    }

    func discard(_ id: String, for session: String) {
        pending[session]?.removeAll { $0.id == id }
    }

    // The newest row time each chat has shown, and the count of forgettings (sign-out, another account or Mac).
    private var newestSeen: [String: String] = [:]
    @Published private(set) var chatEpoch = 0
    #if DEBUG
    private var sampleGrown = 0   // kosmos#7265: KOSMOS_SAMPLE_GROW's new messages so far
    #endif

    // A read of the conversation: the pending messages it now holds stop being shown as pending (Board.settled).
    func settle(_ thread: Board.Thread, for session: String) {
        if let newest = thread.rows.compactMap({ r in r.atRaw.flatMap { raw in Board.isoDate(raw).map { (raw, $0) } } }).max(by: { $0.1 < $1.1 }) {
            newestSeen[session] = newest.0
        }
        guard let list = pending[session], !list.isEmpty else { return }
        let left = Board.settled(list, with: thread)
        if left != list { pending[session] = left }
    }

    func isRunning(_ agent: Board.Agent) -> Bool {
        (agents.first { $0.session == agent.session } ?? agent).running
    }

    private func deliver(_ id: String, to agent: Board.Agent) async {
        guard let item = pending[agent.session]?.first(where: { $0.id == id }) else { return }
        let result: Board.SendResult
        #if DEBUG
        if sampleThreads[agent.session] != nil {
            // kosmos#7348: KOSMOS_SAMPLE_SEND_SLOW=<seconds> paces a sample send as a real Mac does: the post answers after
            // that long (the pending row changes state then), and the Mac's own row reaches the thread 0.5 s after that, for
            // the next read to swap in for the pending one. Without it everything happens at once and nothing can step.
            if let slow = Self.sampleSendSlow { try? await Task.sleep(nanoseconds: UInt64(slow * 1_000_000_000)) }
            result = sampleSend(item.text, files: item.files, replyTo: item.replyTo, to: agent.session)
        } else {
            result = await send(item.text, files: item.files, replyTo: item.replyTo, to: agent.session)
        }
        #else
        result = await send(item.text, files: item.files, replyTo: item.replyTo, to: agent.session)
        #endif
        guard let i = pending[agent.session]?.firstIndex(where: { $0.id == id }) else { return }
        pending[agent.session]?[i].state = Board.pendingState(after: result)
    }

    private func send(_ text: String, files: [Board.Attached], replyTo: String?, to session: String) async -> Board.SendResult {
        guard let held = admitted else { return .noAnswer }
        guard let request = Board.sendRequest(mac: held.url, session: session, text: text, attachments: files.map(\.id), replyTo: replyTo,
                                              captions: Board.captions(of: files)) else { return .refused(nil) }
        let result = await env.send(request)
        return Board.sendResult(status: result?.1.statusCode ?? 0, body: result?.0)
    }

    #if DEBUG
    // The sample chats (KOSMOS_SAMPLE_AGENTS=1, a Debug build only): Mona Lisa's 19 October design conversation.
    private var sampleThreads: [String: Board.Thread] = [:]
    // kosmos#11129: each sample chat's current decision, kept apart from its rows so every sample path that rebuilds a
    // thread keeps it (thread(for:) adds it to each read).
    private var sampleDMPins: [String: Board.DMPin] = [:]
    /// kosmos#7348: KOSMOS_SAMPLE_SEND_WORKS=1: Dana is idle until a paced send's post answers, then working, as an agent
    /// picking up a message is. Only with KOSMOS_SAMPLE_SEND_SLOW, which is what paces that send.
    static let sampleSendWorks = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SEND_WORKS"] == "1" && sampleSendSlow != nil
    private var sampleAgentsJSON = ""
    // kosmos#11485: KOSMOS_SAMPLE_MUTED=<agent,agent> mutes those sample agents, for the mute's design shots only.
    private static func sampleMuted(_ rows: [Board.Agent]) -> [Board.Agent] {
        guard let muted = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_MUTED"].map({ Set($0.split(separator: ",").map(String.init)) }) else { return rows }
        return rows.map { a in var a = a; if muted.contains(a.session) { a.muted = true }; return a }
    }
    private var sampleDanaPickedUp = false
    /// kosmos#11183: KOSMOS_SAMPLE_QUESTIONFORM=1 puts Farah on Claude Code's own question form (needs_you and the Mac's
    /// askingQuestion, with no word of the Mac's own), and =control gives her the same row without askingQuestion, for the
    /// design shots of her chat's Status line. With no word of the Mac's own this is the phone's fallback, the path a Mac
    /// that sends no word takes; a Mac that sends its word ("Question") is shown that word instead.
    private static func sampleQuestionForm(_ json: String) -> String {
        let mode = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_QUESTIONFORM"]
        guard mode == "1" || mode == "control" else { return json }
        return json.replacingOccurrences(
            of: #""sessionName":"farah","name":"Farah","role":"Bookkeeper","state":"idle","cardWord":"Idle","cardTone":"quiet""#,
            with: #""sessionName":"farah","name":"Farah","role":"Bookkeeper","state":"needs_you""# + (mode == "1" ? #","askingQuestion":true"# : ""))
    }
    /// kosmos#11800: KOSMOS_SAMPLE_LONGNAMES=1 gives Dana (Working) a name too long to share a line with her pill, and
    /// Farah (idle, no pill) one too long for the row, for DuoPanesUITests.testAWorkingRowKeepsTheWholeName. Not for use with
    /// KOSMOS_SAMPLE_SEND_WORKS or KOSMOS_SAMPLE_RETURN_FLIP, which find Dana by her short name.
    private static func sampleLongNames(_ json: String) -> String {
        guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_LONGNAMES"] == "1" else { return json }
        return json
            .replacingOccurrences(of: #""sessionName":"dana","name":"Dana""#, with: #""sessionName":"dana","name":"Dana Montgomery""#)
            .replacingOccurrences(of: #""sessionName":"farah","name":"Farah""#,
                                  with: #""sessionName":"farah","name":"Farah Abernathy-Castellanos of the Accounts Office""#)
    }
    private func sampleWithDanaAsSet(_ json: String) -> String {
        guard Self.sampleSendWorks, !sampleDanaPickedUp else { return json }
        return json.replacingOccurrences(of: #""name":"Dana","role":"Writer","state":"working","dmUnread":1,"stateProject":"springcatalogue","task":"Pages 9 to 12","cardWord":"Working","cardTone":"working""#,
                                         with: #""name":"Dana","role":"Writer","state":"idle","dmUnread":1,"stateProject":"springcatalogue","task":"Pages 9 to 12","cardWord":"Idle","cardTone":"quiet""#)
    }
    /// kosmos#7348: KOSMOS_SAMPLE_SEND_SLOW, the seconds a sample send's post takes to answer (nil: at once).
    static let sampleSendSlow: Double? = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SEND_SLOW"].flatMap(Double.init).flatMap { $0 > 0 ? $0 : nil }
    private func sampleSend(_ text: String, files: [Board.Attached], replyTo: String?, to session: String) -> Board.SendResult {
        guard let sample = sampleThreads[session] else { return .noAnswer }
        let at = ISO8601DateFormatter().string(from: env.now())
        // A paced send's row lands later, so two sends in that time would share a count-based id: a unique one instead.
        var row = Board.ChatRow(id: Self.sampleSendSlow == nil ? "sample-\(sample.rows.count)" : "sample-" + UUID().uuidString,
                                atRaw: at, at: env.now(), text: text, who: .person)
        row.replyTo = replyTo
        row.attachments = files.map { Board.Attachment(id: $0.id, name: $0.name, type: "", size: nil, kind: "other",
                                                       url: "/api/attachment/" + $0.id, preview: nil) }
        if Self.sampleSendSlow != nil {
            if Self.sampleSendWorks, !sampleDanaPickedUp, session == "dana" {
                sampleDanaPickedUp = true
                agents = Self.sampleMuted(Board.agentOrder(Board.sorted(Board.parseAgents(Data(sampleAgentsJSON.utf8)) ?? []), sort: agentSort, projects: sortProjects, stars: shownStars))
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
                guard let self, let now = self.sampleThreads[session] else { return }
                self.sampleThreads[session] = Board.Thread(rows: now.rows + [row], olderCount: now.olderCount)
            }
            return .kept(at: at)
        }
        sampleThreads[session] = Board.Thread(rows: sample.rows + [row], olderCount: sample.olderCount)
        return .kept(at: at)
    }
    // KOSMOS_SAMPLE_CHOICE=answered|unsure: the question as just answered (or maybe answered), held for an hour so a screenshot can catch it.
    func sampleAnswer(_ session: String, key: String, n: Int, sure: Bool) {
        answered[session] = Answered(key: key, at: env.now().addingTimeInterval(3600 - Self.answeredLock), sure: sure, n: n)
    }
    // A press in the sample chats: the question goes, as the Mac's next read would say (KOSMOS_SAMPLE_PRESS=unsure
    // shows the not-sure line instead).
    private func samplePress(_ option: Board.ChoiceOption, to session: String) -> Board.PressResult {
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_PRESS"] == "unsure" { return .notSure(Board.choiceUnsure) }
        if let t = sampleThreads[session] {
            sampleThreads[session] = Board.Thread(rows: t.rows.filter { $0.wayThrough != .question && $0.wayThrough != .permission },
                                                  olderCount: t.olderCount)
        }
        return .sent
    }
    #if DEBUG && canImport(UIKit)
    // kosmos#7864: the sample link preview's picture (KOSMOS_SAMPLE_PREVIEW=1), drawn here: a soft studio scene.
    private func samplePreviewImage(_ path: String) -> Data? {
        guard sampleThreads.values.contains(where: { $0.rows.contains { $0.preview?.image == path } })
              || (RoomStore.sample && ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_PREVIEW"] == "1" && path.contains("northfieldstudio.com")) else { return nil }
        let size = CGSize(width: 900, height: 470)
        return UIGraphicsImageRenderer(size: size).pngData { ctx in
            UIColor(red: 0.93, green: 0.90, blue: 0.85, alpha: 1).setFill(); ctx.fill(CGRect(origin: .zero, size: size))
            UIColor(red: 0.82, green: 0.77, blue: 0.70, alpha: 1).setFill(); ctx.fill(CGRect(x: 0, y: 330, width: 900, height: 140))
            UIColor(red: 0.36, green: 0.42, blue: 0.38, alpha: 1).setFill(); ctx.cgContext.fillEllipse(in: CGRect(x: 360, y: 150, width: 180, height: 220))
            UIColor(red: 0.95, green: 0.95, blue: 0.93, alpha: 1).setFill(); ctx.fill(CGRect(x: 600, y: 210, width: 120, height: 160))
        }
    }
    // kosmos#11267: a sample photo, numbered by its colour and its dots (n of them), so each page of the swipe is told apart
    // in a picture. Drawn, never a real photo.
    nonisolated static func samplePhoto(_ n: Int, size: CGSize) -> Data? {
        let hues: [UIColor] = [UIColor(red: 0.29, green: 0.47, blue: 0.67, alpha: 1), UIColor(red: 0.40, green: 0.60, blue: 0.42, alpha: 1),
                               UIColor(red: 0.78, green: 0.52, blue: 0.30, alpha: 1), UIColor(red: 0.58, green: 0.42, blue: 0.66, alpha: 1)]
        return UIGraphicsImageRenderer(size: size).pngData { ctx in
            hues[(max(n, 1) - 1) % hues.count].setFill(); ctx.fill(CGRect(origin: .zero, size: size))
            UIColor(white: 1, alpha: 0.18).setFill(); ctx.fill(CGRect(x: 0, y: size.height * 0.7, width: size.width, height: size.height * 0.3))
            UIColor.white.setFill()
            let d = size.width / 10
            for i in 0..<max(n, 1) { ctx.cgContext.fillEllipse(in: CGRect(x: d + CGFloat(i) * d * 1.6, y: d, width: d, height: d)) }
        }
    }
    // kosmos#11478: the sample GIF (KOSMOS_SAMPLE_GIF): five frames of 240 by 180, a white square that steps left to right
    // on the /giphy preview's pink, 0.23 s each, looping. Drawn, never a real GIF.
    nonisolated static func sampleGIFFrame(_ i: Int) -> CGImage? {
        let size = CGSize(width: 240, height: 180)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { ctx in
            UIColor(red: 1.0, green: 0.17, blue: 0.35, alpha: 1).setFill(); ctx.fill(CGRect(origin: .zero, size: size))
            UIColor.white.setFill(); ctx.fill(CGRect(x: CGFloat(i % 5) * 48, y: 60, width: 48, height: 60))
        }.cgImage
    }
    nonisolated static func sampleGIF() -> Data? {
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, "com.compuserve.gif" as CFString, 5, nil) else { return nil }
        CGImageDestinationSetProperties(dest, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary)
        let each = [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: 0.23]] as CFDictionary
        for i in 0..<5 {
            guard let frame = sampleGIFFrame(i) else { return nil }
            CGImageDestinationAddImage(dest, frame, each)
        }
        return CGImageDestinationFinalize(dest) ? out as Data : nil
    }
    // The sample chats' files, drawn here so no real file is ever in a picture.
    private func sampleThumbnail(_ a: Board.Attachment) -> Data? {
        // kosmos#9644: and the picture Eli's sample answer in a room carries (RoomStore.sampleConfirmAndAnswer).
        guard a.id == RoomStore.sampleAnswerFile
                || sampleThreads.values.contains(where: { $0.rows.contains { $0.attachments.contains(a) } }) else { return nil }
        if let n = Self.samplePhotoNumber(a) { return Self.samplePhoto(n, size: CGSize(width: 128, height: 128)) }   // kosmos#11267
        if a.id == Self.sampleGIFID, let first = Self.sampleGIFFrame(0) { return UIImage(cgImage: first).pngData() }   // kosmos#11478
        let size = CGSize(width: 128, height: 128)
        return UIGraphicsImageRenderer(size: size).pngData { ctx in
            UIColor.white.setFill(); ctx.fill(CGRect(origin: .zero, size: size))
            UIColor(white: 0.2, alpha: 1).setFill(); ctx.fill(CGRect(x: 16, y: 18, width: 70, height: 9))
            UIColor(white: 0.75, alpha: 1).setFill()
            for i in 0..<7 { ctx.fill(CGRect(x: 16, y: 40 + i * 11, width: i % 3 == 2 ? 60 : 96, height: 5)) }
        }
    }
    #endif
    // kosmos#11478: the sample GIF's id (KOSMOS_SAMPLE_GIF, sampleGIF).
    nonisolated static let sampleGIFID = "5a6d0c1e2f3a4b5c6d7e8fc1"
    // kosmos#11267: which of the sample photos (KOSMOS_SAMPLE_PHOTOS) this is, 1 to 4, or nil.
    nonisolated static func samplePhotoNumber(_ a: Board.Attachment) -> Int? {
        guard a.kind == "image", a.id.count == 24, a.id.hasPrefix("5a6d0c1e2f3a4b5c6d7e8fa"), let n = Int(a.id.suffix(1)), (1...4).contains(n) else { return nil }
        return n
    }
    private func sampleFile(_ a: Board.Attachment) -> URL? {
        guard sampleThreads.values.contains(where: { $0.rows.contains { $0.attachments.contains(a) } }) else { return nil }
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_FILE"] == "fail" { return nil }
        let folder = env.files.appendingPathComponent(a.id, isDirectory: true)
        #if canImport(UIKit)
        // kosmos#11267: the sample photos are written as the pictures they are, so Quick Look shows them.
        if let n = Self.samplePhotoNumber(a), let png = Self.samplePhoto(n, size: CGSize(width: 1200, height: 900)) {
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent("venue-\(n).png")
            try? png.write(to: file)
            return file
        }
        #endif
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // kosmos#8953: a web page is written as itself, naming the probe address (KOSMOS_SAMPLE_WEBFILE_PROBE) in a sample of
        // the ways a page can load something, so WebFileUITests can show that none of them reaches it.
        if Board.isWebDocument(name: a.name, type: a.type) {
            let file = folder.appendingPathComponent(Board.savedName(a.name, type: a.type))
            let probe = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_WEBFILE_PROBE"] ?? "http://127.0.0.1:9"
            if Board.webFileKind(name: a.name, type: a.type) == .svg {
                let svg = """
                <svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="300" height="160" viewBox="0 0 300 160">
                <image href="\(probe)/svg-image.png" width="10" height="10"/><a xlink:href="\(probe)/svg-link">
                <rect x="20" y="40" width="60" height="100" fill="#3b82f6"/><rect x="120" y="20" width="60" height="120" fill="#22c55e"/>
                <rect x="220" y="70" width="60" height="70" fill="#f59e0b"/></a></svg>
                """
                try? Data(svg.utf8).write(to: file)
                return file
            }
            let page = """
            <!doctype html><html><head><meta charset="utf-8">
            <meta http-equiv="refresh" content="1;url=\(probe)/refresh">
            <link rel="stylesheet" href="\(probe)/style.css">
            <link rel="preconnect" href="\(probe)/"><link rel="dns-prefetch" href="\(probe)/"><link rel="prefetch" href="\(probe)/prefetch">
            <link rel="preload" as="image" href="\(probe)/preload.png"><link rel="modulepreload" href="\(probe)/module.js"><link rel="icon" href="\(probe)/icon.png">
            <style>@import url("\(probe)/import.css"); @font-face { font-family: P; src: url("\(probe)/font.woff"); } body { font: 17px -apple-system; margin: 20px; }</style>
            <script src="\(probe)/script.js"></script></head><body>
            <h1>Launch page</h1><p>Sample page for the Debug build, standing in for \(a.name).</p>
            <img src="\(probe)/img.png" srcset="\(probe)/img2x.png 2x" alt=""><iframe src="\(probe)/frame.html"></iframe>
            <video poster="\(probe)/poster.png" src="\(probe)/video.mp4"></video><audio src="\(probe)/audio.mp3"></audio>
            <object data="\(probe)/object.pdf"></object><embed src="\(probe)/embed.pdf"><form action="\(probe)/form"><input type="image" src="\(probe)/input.png" alt="go"></form>
            <div style="width:10px;height:10px;background-image:url('\(probe)/bg.png')"></div><a href="\(probe)/pinged" ping="\(probe)/ping-attr">pinged</a>
            <iframe srcdoc="&lt;a href=&quot;\(probe)/srcdoc-link&quot;&gt;framed link&lt;/a&gt;"></iframe>
            <iframe src="data:text/html,%3Ca%20href%3D%22\(probe)/data-link%22%3Edata%20link%3C/a%3E"></iframe>
            <object data="data:text/html,%3Ca%20href%3D%22\(probe)/object-link%22%3Eobject%20link%3C/a%3E"></object>
            <math href="\(probe)/math-link"><mi>mathlink</mi></math>
            <p><a id="away" href="\(probe)/link">A link away</a></p>
            <style>@layer early { a { pointer-events: auto !important; } } a.loud { pointer-events: auto !important; }</style>
            <p><a class="loud" href="\(probe)/loud-link">A loud link</a></p>
            <p><a href="\(probe)/inline-link" style="pointer-events: auto !important">An inline link</a></p></body></html>
            """
            try? Data(page.utf8).write(to: file)
            return file
        }
        let file = folder.appendingPathComponent("sample-" + Board.savedName(a.name) + ".txt")
        try? Data("A sample file (Debug build), standing in for \(a.name).".utf8).write(to: file)
        return file
    }
    // Debug only: sample pages asked for in this launch, every chat and gap fill counted (KOSMOS_SAMPLE_OLDER_MOVED).
    static var sampleOlderAsks = 0
    // Cleo's earlier messages in the sample (ChatView's KOSMOS_SAMPLE_OLDER=loading|failed sets the line for the shots).
    private func sampleOlder(_ session: String, before: Int) -> Board.OlderRead? {
        guard session == "cleo" || session == "dana", sampleThreads[session] != nil else { return nil }
        // Dana's earlier page ends on the same day as her latest messages (a page cut mid-day, review 6). Built in typed
        // steps: CI's Xcode 26.6 cannot type-check this as one dictionary literal.
        let day: String = session == "dana" ? "2026-10-23" : "2026-10-20"
        let firstHour: Int = session == "dana" ? 6 : 8
        // kosmos#8221 slice 14: KOSMOS_SAMPLE_OLDER_PAGE=<n> serves pages of n (the whole of it at once otherwise), so a second
        // page is asked for.
        let size = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_OLDER_PAGE"].flatMap(Int.init).map { max(1, $0) } ?? before
        let first = max(0, before - size)
        var rows: [[String: Any]] = []
        for i in first..<before {
            let at: String = day + "T" + String(format: "%02d:%02d:00Z", firstHour + i / 60, i % 60)
            let text: String = i % 3 == 0 ? "Checking the venue list, item \(i + 1)." : "Noted."
            let from: Any = i % 2 == 0 ? "cleo" : NSNull()
            rows.append(["at": at, "text": text, "from": from])
        }
        let data = try? JSONSerialization.data(withJSONObject: ["messages": rows, "olderCount": first])
        return Board.readOlder(status: 200, data: data, before: before)
    }
    private func loadSampleThreads() {
        let json = #"{"messages":[{"at":"2026-10-23T13:32:00Z","text":"Morning Dana. How is the catalogue copy coming along?","from":null,"delivery":{"state":"placed"}},{"at":"2026-10-23T13:33:00Z","text":"Pages 1 to 8 are written and checked against the price sheet.","from":"dana"},{"at":"2026-10-23T13:34:00Z","text":"Great. What is left?","from":null,"delivery":{"state":"placed"}},{"at":"2026-10-23T13:35:00Z","text":"Pages 9 to 12 need the new photos before I can caption them. The shoot is on Thursday, so I will have the full draft to you on Friday morning.","from":"dana"}],"olderCount":0,"question":null}"#
        if var t = Board.parseThread(Data(json.utf8)) {
            // kosmos#7083, KOSMOS_SAMPLE_REPLY=1: a reaction on Dana's first message and the person's reply to it.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_REPLY"] == "1", let i = t.rows.firstIndex(where: { $0.who == .agent }), let at = t.rows[i].atRaw {
                var rows = t.rows
                rows[i].reactions = [Board.ChatReaction(emoji: "\u{1F44D}", count: 1, mine: true)]
                var answer = Board.ChatRow(id: "sample-reply", atRaw: "2026-10-23T13:34:30Z", at: Board.isoDate("2026-10-23T13:34:30Z"),
                                           text: "Perfect. Captions next, please.", who: .person)
                answer.replyTo = at
                rows.insert(answer, at: i + 1)
                t = Board.Thread(rows: rows, olderCount: t.olderCount, choices: t.choices)
            }
            // kosmos#7420, KOSMOS_SAMPLE_REACTIONS=many: many reactions on one of Dana's messages and one of the person's, so a
            // screenshot shows them wrapping (left under hers, right under the person's) rather than one row past the edge.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_REACTIONS"] == "many" {
                let many = ["\u{1F44D}", "\u{2764}\u{FE0F}", "\u{1F602}", "\u{1F389}", "\u{1F64F}", "\u{1F440}", "\u{1F525}",
                            "\u{2705}", "\u{1F680}", "\u{1F914}", "\u{1F4AF}", "\u{1F44F}"]
                var rows = t.rows
                if let a = rows.lastIndex(where: { $0.who == .agent }) {
                    rows[a].reactions = many.enumerated().map { Board.ChatReaction(emoji: $1, count: $0 % 3 + 1, mine: $0 == 0) }
                }
                if let p = rows.lastIndex(where: { $0.who == .person }) {
                    rows[p].reactions = many.prefix(9).enumerated().map { Board.ChatReaction(emoji: $1, count: 1, mine: false) }
                }
                t = Board.Thread(rows: rows, olderCount: t.olderCount, choices: t.choices)
            }
            // kosmos#7864, KOSMOS_SAMPLE_PREVIEW=1: a link preview with a picture under the person's message, and one with
            // words only under Dana's, as the Mac attaches them (withPreviews), for the design shots.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_PREVIEW"] == "1" {
                let more = #"{"messages":[{"at":"2026-10-23T13:36:00Z","text":"Here is the studio site for the captions: northfieldstudio.com","from":null,"delivery":{"state":"placed"},"preview":{"url":"https://northfieldstudio.com","site":"northfieldstudio.com","title":"Northfield Studio, product photography","description":"Catalogue and product photography for small brands, shot in natural light.","image":"/api/unfurl/image?url=https%3A%2F%2Fnorthfieldstudio.com%2Fog.jpg"}},{"at":"2026-10-23T13:37:00Z","text":"Got it. I will match their style guide: docs.northfieldstudio.com/style","from":"dana","preview":{"url":"https://docs.northfieldstudio.com/style","site":"docs.northfieldstudio.com","title":"Style guide","description":"How we light, frame and caption a product photograph."}}]}"#
                let extra = Board.parseThread(Data(more.utf8))?.rows ?? []
                t = Board.Thread(rows: t.rows + extra, olderCount: t.olderCount, choices: t.choices)
            }
            // kosmos#8958, KOSMOS_SAMPLE_DRAFT=1: an unsent draft Kosmos took out of Dana's input box, as engine/chat.js
            // serves one, for the design shots of the native row.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DRAFT"] == "1" {
                let more = #"{"messages":[{"id":"kosmos-draft:0123456789ab","at":"2026-10-23T13:38:00Z","text":"Also check the shipping weights before you publish","from":null,"delivery":null,"kind":"kosmos","draft":true,"draftId":"0123456789ab"}]}"#
                let extra = Board.parseThread(Data(more.utf8))?.rows ?? []
                t = Board.Thread(rows: t.rows + extra, olderCount: t.olderCount, choices: t.choices)
            }
            // kosmos#9639, KOSMOS_SAMPLE_TABLE=1: a narrow table (two short columns) and, newest, a wide one (eight columns,
            // wider than any phone), for TableBubbleUITests: the narrow bubble stays narrow, the wide one scrolls sideways
            // inside its bubble, and a sideways drag on it scrolls rather than opening the bubble's menu.
            // KOSMOS_SAMPLE_TABLE=tall: a tall table (24 rows) as the newest message, for checking by hand that the chat opens at its last row.
            if let table = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_TABLE"], table == "1" || table == "tall" {
                let more = table == "1"
                    ? #"{"messages":[{"at":"2026-10-23T13:36:00Z","text":"Mug prices by size:\n\n| Size | Price |\n| --- | ---: |\n| Small | $12 |\n| Large | $14 |","from":"dana"},{"at":"2026-10-23T13:37:00Z","text":"And the full sheet?","from":null,"delivery":{"state":"placed"}},{"at":"2026-10-23T13:38:00Z","text":"Here is the full stock sheet:\n\n| Item | Size | Colour | Price | Stock | Weight | Supplier | Notes |\n| --- | --- | --- | ---: | ---: | ---: | --- | --- |\n| Mug | Small | Sandstone | $12 | 140 | 310 g | Northfield Pottery | Glaze batch 4 |\n| Mug | Large | Sandstone | $14 | 96 | 420 g | Northfield Pottery | Glaze batch 4 |\n| Bowl | Medium | Slate | $18 | 52 | 560 g | Harbour Ceramics | New this season |\n| Plate | Dinner | Slate | $16 | 75 | 610 g | Harbour Ceramics | Chips easily, pack well |","from":"dana"}]}"#
                    : #"{"messages":[{"at":"2026-10-23T13:36:00Z","text":"Every page and what is left on it:\n\n| Page | Left |\n| --- | --- |\n| 1 | Done |\n| 2 | Done |\n| 3 | Done |\n| 4 | Done |\n| 5 | Done |\n| 6 | Done |\n| 7 | Done |\n| 8 | Done |\n| 9 | Photo |\n| 10 | Photo |\n| 11 | Photo |\n| 12 | Photo |\n| 13 | Caption |\n| 14 | Caption |\n| 15 | Caption |\n| 16 | Caption |\n| 17 | Prices |\n| 18 | Prices |\n| 19 | Prices |\n| 20 | Prices |\n| 21 | Index |\n| 22 | Index |\n| 23 | Back cover |\n| 24 | Last page of the tall table |","from":"dana"}]}"#
                let extra = Board.parseThread(Data(more.utf8))?.rows ?? []
                t = Board.Thread(rows: t.rows + extra, olderCount: t.olderCount, choices: t.choices)
            }
            // kosmos#11478, KOSMOS_SAMPLE_GIF=1: a GIF the person sent with /giphy as the newest message (sampleGIF), for the
            // design shots of a GIF drawn inline and moving.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_GIF"] == "1" {
                let id = Self.sampleGIFID
                let more = #"{"messages":[{"at":"2026-10-23T13:39:00Z","text":"GIF: high five (by sample-creator, Powered by GIPHY)","from":null,"delivery":{"state":"placed"},"attachments":[{"id":"\#(id)","name":"giphy-high-five.gif","type":"image/gif","size":6144,"kind":"image","url":"/api/attachment/\#(id)","preview":"/api/attachment/\#(id)/preview"}]}]}"#
                let extra = Board.parseThread(Data(more.utf8))?.rows ?? []
                t = Board.Thread(rows: t.rows + extra, olderCount: t.olderCount, choices: t.choices)
            }
            // kosmos#10857, KOSMOS_SAMPLE_WAKE=1: Start's wake hello as the Mac stores it (no sender, automatic, exactly
            // "hello"), once placed, once unconfirmed and once not reached with the Mac's reason; Dana's answer to the placed
            // one, with two rows between them so its header shows; and, newest, a "hello" the person typed, for WakeHelloUITests.
            // From 13:41, so no row shares a time (and an id) with the PREVIEW, TABLE or DRAFT rows if a run sets those too.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_WAKE"] == "1" {
                let more = #"{"messages":[{"at":"2026-10-23T13:41:00Z","text":"hello","from":null,"automatic":true,"delivery":{"state":"placed"}},{"at":"2026-10-23T13:42:00Z","text":"hello","from":null,"automatic":true,"delivery":{"state":"unconfirmed"}},{"at":"2026-10-23T13:43:00Z","text":"hello","from":null,"automatic":true,"delivery":{"state":"could_not","because":"Dana is not running"}},{"at":"2026-10-23T13:44:00Z","text":"I am here. Picking the captions back up now.","from":"dana","replyTo":"2026-10-23T13:41:00Z"},{"at":"2026-10-23T13:45:00Z","text":"hello","from":null,"delivery":{"state":"placed"}}]}"#
                let extra = Board.parseThread(Data(more.utf8))?.rows ?? []
                t = Board.Thread(rows: t.rows + extra, olderCount: t.olderCount, choices: t.choices)
            }
            // kosmos#10699, KOSMOS_SAMPLE_OPTIONS=1: Dana's newest reply offers two answers (kosmos reply --option), as the Mac
            // serves them, for ReplyOptionsUITests. A tapped answer goes through the sample send like a typed message.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_OPTIONS"] == "1" {
                let more = #"{"messages":[{"at":"2026-10-23T13:46:00Z","text":"Pages 1 to 8 are ready. Shall I publish them on Friday, or wait for the photos?","from":"dana","options":["Publish on Friday","Wait for the photos"]}]}"#
                let extra = Board.parseThread(Data(more.utf8))?.rows ?? []
                t = Board.Thread(rows: t.rows + extra, olderCount: t.olderCount, choices: t.choices)
            }
            // kosmos#11466, KOSMOS_SAMPLE_HELD_DM=1 (not KOSMOS_SAMPLE_HELD, #7072's held room): two of the person's newest messages, one the Mac could not deliver (its
            // failed line shows) and, after it, one the Mac holds to send by itself (the server's held reason), which
            // shows nothing under it, for the design shots. From 13:47, after the WAKE and OPTIONS rows.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_HELD_DM"] == "1" {
                let more = #"{"messages":[{"at":"2026-10-23T13:47:00Z","text":"Can you resize the banner too?","from":null,"delivery":{"state":"could_not","retryable":true}},{"at":"2026-10-23T13:48:00Z","text":"And add the new logo to the footer.","from":null,"delivery":{"state":"held","because":"held: its input box holds text not yet sent; Kosmos sends it once the box is clear"}}]}"#
                let extra = Board.parseThread(Data(more.utf8))?.rows ?? []
                t = Board.Thread(rows: t.rows + extra, olderCount: t.olderCount, choices: t.choices)
            }
            sampleThreads["dana"] = t
        }
        // KOSMOS_SAMPLE_LONG=1: Dana's chat is 220 messages with 40 before them, to check that opening a long chat lands on
        // the newest message and loads nothing until the person scrolls up.
        // kosmos#7265: KOSMOS_SAMPLE_LONG=varied makes the messages' lengths vary as a real chat's do (one line to a long
        // reply), which is what throws a one-time jump to the newest message short.
        if let long = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_LONG"], long == "1" || long == "varied" {
            var rows: [[String: Any]] = []
            let para = "Here is where things stand on the catalogue, with the parts that are done and the parts still waiting on photos and prices."
            for i in 0..<220 {
                let at: String = String(format: "2026-10-23T%02d:%02d:00Z", 8 + i / 60, i % 60)
                let from: Any = i % 2 == 0 ? "dana" : NSNull()
                var text = "Message \(i + 41) of 260."
                if long == "varied" && i % 2 == 0 {
                    let paragraphs = [0, 1, 3, 8, 2, 14][i / 2 % 6]
                    if paragraphs > 0 { text += "\n\n" + Array(repeating: para, count: paragraphs).joined(separator: "\n\n") }
                }
                rows.append(["at": at, "text": text, "from": from])
            }
            if let data = try? JSONSerialization.data(withJSONObject: ["messages": rows, "olderCount": 40]),
               let t = Board.parseThread(data) { sampleThreads["dana"] = t }
        }
        // kosmos#9089: KOSMOS_SAMPLE_LONG=tall20 is a short chat of tall replies, 20 messages and none older, the size of a
        // reviewer's chat after one long answer: Dana's replies of up to 14 paragraphs, the person's one line, the newest the
        // person's "Message 20 of 20.". KOSMOS_SAMPLE_LONG=short20 is the same 20 with every message one line (the control).
        if let long = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_LONG"], long == "tall20" || long == "short20" {
            var rows: [[String: Any]] = []
            let para = "Here is where things stand on the catalogue, with the parts that are done and the parts still waiting on photos and prices."
            for i in 0..<20 {
                let at: String = String(format: "2026-10-23T09:%02d:00Z", i)
                var text = "Message \(i + 1) of 20."
                // The varied sample's own pattern (0, 1, 3, 8, 2, 14 paragraphs): it puts a 14-paragraph reply at message 11 and an
                // 8-paragraph one at 19, which is what Mona Lisa's 20-message case had (11-25). A pattern with the tallest reply
                // early (3, 8, 14, 2, 8) opened on the newest every time.
                if long == "tall20" && i % 2 == 0 {
                    let paragraphs = [0, 1, 3, 8, 2, 14][i / 2 % 6]
                    if paragraphs > 0 { text += "\n\n" + Array(repeating: para, count: paragraphs).joined(separator: "\n\n") }
                }
                rows.append(["at": at, "text": text, "from": i % 2 == 0 ? "dana" : NSNull()])
            }
            if let data = try? JSONSerialization.data(withJSONObject: ["messages": rows, "olderCount": 0]),
               let t = Board.parseThread(data) { sampleThreads["dana"] = t }
        }
        // Cleo's shows the way-through rows: older messages, a file, Kosmos's own line and a question.
        let cleo = #"{"messages":[{"at":"2026-10-22T16:10:00Z","text":"Here is the launch checklist we agreed.","from":"cleo","attachments":[{"id":"5a6d0c1e2f3a4b5c6d7e8f90","name":"Launch checklist.pdf","type":"application/pdf","size":2516582,"kind":"pdf","url":"/api/attachment/5a6d0c1e2f3a4b5c6d7e8f90","preview":"/api/attachment/5a6d0c1e2f3a4b5c6d7e8f90/preview"},{"id":"5a6d0c1e2f3a4b5c6d7e8f91","name":"Press release draft.docx","type":"application/vnd.openxmlformats-officedocument.wordprocessingml.document","size":48211,"kind":"other","url":"/api/attachment/5a6d0c1e2f3a4b5c6d7e8f91","preview":null}]},{"at":"2026-10-22T16:12:00Z","text":"Thanks, I will read it tonight.","from":null,"delivery":{"state":"placed"}},{"at":"2026-10-23T14:00:00Z","text":"Cleo paused for today's limit. It picks up again at 4:00.","from":null,"kind":"kosmos"},{"at":"2026-10-23T14:05:00Z","text":"Should the launch email go out on Tuesday or Wednesday?","from":"cleo","kind":"question"}],"olderCount":12,"question":{"text":"Should the launch email go out on Tuesday or Wednesday?"},"asking":true,"asked":"Should the launch email go out on Tuesday or Wednesday?","presence":"on","options":[{"n":1,"label":"Tuesday"},{"n":2,"label":"Wednesday"},{"n":3,"label":"Tuesday, and do not ask again for launch emails","lasting":true}]}"#
        // kosmos#8953: KOSMOS_SAMPLE_WEBFILE=1 adds a web page to Cleo's first message, opened by WebFileView (WebFileUITests).
        let cleoFiles = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_WEBFILE"] == "1"
            ? cleo.replacingOccurrences(of: #""preview":null}]}"#, with: #""preview":null},{"id":"5a6d0c1e2f3a4b5c6d7e8f92","name":"Launch page.html","type":"text/html","size":2048,"kind":"other","url":"/api/attachment/5a6d0c1e2f3a4b5c6d7e8f92","preview":null},{"id":"5a6d0c1e2f3a4b5c6d7e8f93","name":"Chart.svg","type":"image/svg+xml","size":512,"kind":"other","url":"/api/attachment/5a6d0c1e2f3a4b5c6d7e8f93","preview":null}]}"#)
            : cleo
        // kosmos#11267: KOSMOS_SAMPLE_PHOTOS=1 adds a message with four photos and a PDF to Cleo's chat, for the swipe through
        // a message's files (WebFileUITests.testAMessagesFilesSwipeInOneViewer, the design shots). The photos are drawn here (samplePhoto).
        let photoFile = { (n: Int) -> String in
            let id = String(format: "5a6d0c1e2f3a4b5c6d7e8fa%d", n)
            return #"{"id":"\#(id)","name":"Venue \#(n).jpg","type":"image/jpeg","size":\#(180000 + n * 1000),"kind":"image","url":"/api/attachment/\#(id)","preview":"/api/attachment/\#(id)/preview"}"#
        }
        let photos = #",{"at":"2026-10-22T16:20:00Z","text":"Photos from the venue visit, and the floor plan.","from":"cleo","attachments":["#
            + (1...4).map(photoFile).joined(separator: ",")
            + #",{"id":"5a6d0c1e2f3a4b5c6d7e8fb0","name":"Floor plan.pdf","type":"application/pdf","size":96000,"kind":"pdf","url":"/api/attachment/5a6d0c1e2f3a4b5c6d7e8fb0","preview":null}]}"#
        let cleoPhotos = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_PHOTOS"] == "1"
            ? cleoFiles.replacingOccurrences(of: #"{"at":"2026-10-22T16:12:00Z""#, with: String(photos.dropFirst()) + #",{"at":"2026-10-22T16:12:00Z""#)
            : cleoFiles
        if let t = Board.parseThread(Data(cleoPhotos.utf8)) { sampleThreads["cleo"] = t }
        // kosmos#11129: KOSMOS_SAMPLE_DMPIN=1 pins Dana's newest reply as the current decision, pinned by the person, for the
        // strip's design shots; =none offers Pin with nothing pinned yet.
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DMPIN"] == "1", let row = sampleThreads["dana"]?.rows.last(where: { $0.who == .agent }) {
            sampleDMPins["dana"] = Board.localDMPin(row, session: "dana")
        }
        // Eli's shows a permission prompt (#7016): a command that deletes files, with a lasting choice under Show details.
        let eli = #"{"messages":[{"at":"2026-10-23T14:20:00Z","text":"The export folder still holds last week's files.","from":"eli"},{"at":null,"text":"Do you want to proceed?","from":"eli","kind":"question","permission":{"kind":"delete","title":"Bash command","says":"Clear last week's export before the new one","target":"rm -rf exports/2026-10-16","detail":"Bash command\n\n  rm -rf exports/2026-10-16\n  Clear last week's export before the new one","reason":"Commands that delete files always ask first.","allow":1,"deny":3}}],"olderCount":0,"question":{"text":"Do you want to proceed?"},"asking":true,"asked":"Do you want to proceed?","presence":"on","options":[{"n":1,"label":"Yes"},{"n":2,"label":"Yes, and don't ask again for rm commands in this folder","lasting":true},{"n":3,"label":"No, and tell Claude what to do differently"}]}"#
        if let t = Board.parseThread(Data(eli.utf8)) { sampleThreads["eli"] = t }
        // kosmos#10800: Gus is stopped; a short conversation so his chat opens and its "Status: Not running" line shows.
        let gus = #"{"messages":[{"at":"2026-10-22T09:00:00Z","text":"Can you draft this week's posts?","from":null},{"at":"2026-10-22T09:05:00Z","text":"Drafted three. They are in the Social folder.","from":"gus"}]}"#
        if let t = Board.parseThread(Data(gus.utf8)) { sampleThreads["gus"] = t }
        // kosmos#11183: with KOSMOS_SAMPLE_QUESTIONFORM, a short conversation so Farah's chat opens.
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_QUESTIONFORM"] != nil {
            let farah = #"{"messages":[{"at":"2026-10-23T12:00:00Z","text":"Can you get the April invoices ready?","from":null,"delivery":{"state":"placed"}}]}"#
            if let t = Board.parseThread(Data(farah.utf8)) { sampleThreads["farah"] = t }
        }
        // KOSMOS_SAMPLE_DENYONLY=1 (kosmos#8952 slice c): Eli's prompt too long to show whole, so only its No (denyOnly).
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_DENYONLY"] == "1" {
            let cut = #"{"messages":[{"at":"2026-10-23T14:20:00Z","text":"Running the release checks now.","from":"eli"},{"at":null,"text":"Do you want to proceed?","from":"eli","kind":"question","denyOnly":{"n":3,"label":"No","asked":"npm test && git commit -m release"}}],"olderCount":0,"question":{"text":"Do you want to proceed?"},"asking":true,"asked":null,"presence":"on","options":null}"#
            if let t = Board.parseThread(Data(cut.utf8)) { sampleThreads["eli"] = t }
        }
        // KOSMOS_SAMPLE_NOT_SENT=1: one message in Dana's chat that was not taken, for the not-sent screenshot.
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOT_SENT"] == "1" {
            pending["dana"] = [Board.PendingSend(id: "sample-failed", text: "Can you send me pages 1 to 8 now?", at: env.now(),
                                                 state: .failed(reason: nil))]
        }
        // KOSMOS_SAMPLE_ATTACHED=1 (kosmos#7071): two files waiting on Dana's composer, one on its way, and a message of
        // files only still sending, for the screenshots (nothing on the build Mac can tap the picker).
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ATTACHED"] == "1" {
            attachedPreviews["00000000000000000000000b"] = Board.sampleAttachPreview().map { Board.AttachedPicture(large: $0, small: $0) }   // kosmos#7944
            // kosmos#7944: the photo first, so the composer's screenshot shows its picture beside the plain chip.
            attached["dana"] = [Board.Attached(id: "00000000000000000000000b", name: "Photo 2026-10-24 at 18.30.05.jpg"),
                                Board.Attached(id: "00000000000000000000000a", name: "Catalogue pages 1-8.pdf")]
            uploading["dana"] = 1
            uploading[Board.roomAttachKey("springcatalogue")] = 1   // kosmos#7682: the same in a room
            let sent = [Board.Attached(id: "00000000000000000000000c", name: "Cover draft.png")]
            pending["dana", default: []].append(Board.PendingSend(id: "sample-files", text: Board.sendWords("", files: sent), at: env.now(), files: sent))
        }
    }
    #endif

    // Pictures for agents that have one and whose version changed, one at a time. A Mac that has no picture (404) is
    // not asked again until the version changes; the letter shows meanwhile.
    private var pictureTask: Task<Void, Never>?
    private var pictureFailures: [String: Int] = [:]
    private func fetchPictures(url: URL, _ gen: Int) async {
        for agent in agents where agent.hasAvatar && Board.avatarNeedsFetch(keptVer: pictureVersions[agent.session],
                                                                            fetchedAt: pictureFetchedAt[agent.session],
                                                                            ver: agent.avatarVer, now: env.now()) {
            guard let request = Board.avatarRequest(mac: url, session: agent.session) else { continue }
            let result = await env.send(request)
            guard gen == generation, !Task.isCancelled else { return }
            guard let (data, answer) = result else { continue }   // no answer: tried again on the next read
            // kosmos#7677 review 2: the list may have changed while this request was out (the picture removed, the agent
            // gone, a newer version): only an agent still listed with a picture, at this version, takes the answer. Else a
            // dropped picture came back, and the prune, seeing the same list, never dropped it again.
            guard agents.contains(where: { $0.session == agent.session && $0.hasAvatar && $0.avatarVer == agent.avatarVer }) else { continue }
            let isImage = (answer.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased().hasPrefix("image/")
            if (200...299).contains(answer.statusCode) && isImage && !data.isEmpty {
                pictures[agent.session] = data
                pictureVersions[agent.session] = agent.avatarVer
                pictureFetchedAt[agent.session] = env.now()
                keepPicture(agent.session, data: data, ver: agent.avatarVer, at: env.now())
            } else if answer.statusCode == 404 {
                // The Mac has no picture for it: not asked again until the version changes (or a day passes).
                pictures[agent.session] = nil
                pictureVersions[agent.session] = agent.avatarVer
                pictureFetchedAt[agent.session] = env.now()
                dropKeptPicture(agent.session)
            } else {
                // Anything else (the gate's sign-in page, a 5xx) is tried again on the next read, three times per
                // version, then left until the version changes, so a failing route is not asked every 5 s.
                let key = agent.session + "#" + agent.avatarVer
                pictureFailures[key, default: 0] += 1
                if pictureFailures[key, default: 0] >= 3 {
                    // A kept picture of an earlier version stays shown; the next try is a newer version or tomorrow.
                    pictureVersions[agent.session] = agent.avatarVer
                    pictureFetchedAt[agent.session] = env.now()
                }
            }
        }
    }

    // kosmos#7677: the kept pictures, one folder per computer (Board.avatarFolder), each agent's picture as <session>.img
    // beside <session>.json ({"ver": avatarVer, "at": seconds since 1970}). A file that cannot be read is skipped, never
    // shown: the picture is then fetched as before.
    private func keptFolder(_ address: String) -> URL {
        env.avatars.appendingPathComponent(Board.avatarFolder(address: address), isDirectory: true)
    }
    private func loadKeptPictures(_ address: String) {
        // Review 3: another computer's pictures never stay under this one's names, whichever path reached here (today the
        // computer switch clears them first; this does not rely on it).
        if let was = picturesLoadedFor, was != address.lowercased() {
            pictures = [:]; pictureVersions = [:]; pictureFetchedAt = [:]; prunedFor = nil
        }
        picturesLoadedFor = address.lowercased()
        let dir = keptFolder(address)
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: dir.path) else { return }
        for name in names where name.hasSuffix(".json") {
            let session = String(name.dropLast(5))
            guard Board.isAgentSession(session),
                  let meta = try? JSONSerialization.jsonObject(with: Data(contentsOf: dir.appendingPathComponent(name))) as? [String: Any],
                  let ver = meta["ver"] as? String, let at = (meta["at"] as? NSNumber)?.doubleValue,
                  let data = try? Data(contentsOf: dir.appendingPathComponent(session + ".img")), !data.isEmpty
            else { continue }
            // A picture already fetched in this run is newer than the kept one.
            if pictures[session] == nil {
                pictures[session] = data
                pictureVersions[session] = ver
                pictureFetchedAt[session] = Date(timeIntervalSince1970: at)
            }
        }
    }
    // kosmos#7677 review 1: after each list this computer answered, a picture of an agent no longer listed, or listed with no
    // picture (hasAvatar false), goes from memory and from the kept folder; so a removed picture never comes back from disk
    // and the folder holds only this computer's current agents. Only on a list that was read, never on a failed read.
    private var prunedFor: (address: String, sessions: Set<String>)?   // the last prune's list: the same list is not pruned again
    private func dropPicturesNotListed() {
        // Review 2: not on an empty list (a board just restarted can answer one): the kept pictures would all go, and the
        // next launch would be the slow one this card removes. A real removal shows on the next list that names agents.
        if agents.isEmpty { return }
        let withPicture = Set(agents.filter(\.hasAvatar).map(\.session))
        if let done = prunedFor, done.address == picturesLoadedFor, done.sessions == withPicture { return }
        prunedFor = picturesLoadedFor.map { ($0, withPicture) }
        for session in Array(pictures.keys) where !withPicture.contains(session) {
            pictures[session] = nil; pictureVersions[session] = nil; pictureFetchedAt[session] = nil
        }
        guard let address = picturesLoadedFor,
              let names = try? FileManager.default.contentsOfDirectory(atPath: keptFolder(address).path) else { return }
        for name in names {
            let session = name.hasSuffix(".json") ? String(name.dropLast(5)) : name.hasSuffix(".img") ? String(name.dropLast(4)) : ""
            if !session.isEmpty && !withPicture.contains(session) { dropKeptPicture(session) }
        }
    }
    private func keepPicture(_ session: String, data: Data, ver: String, at: Date) {
        guard let address = picturesLoadedFor, Board.isAgentSession(session) else { return }
        let dir = keptFolder(address)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        guard (try? data.write(to: dir.appendingPathComponent(session + ".img"), options: .atomic)) != nil,
              let meta = try? JSONSerialization.data(withJSONObject: ["ver": ver, "at": at.timeIntervalSince1970]) else { return }
        try? meta.write(to: dir.appendingPathComponent(session + ".json"), options: .atomic)
    }
    private func dropKeptPicture(_ session: String) {
        guard let address = picturesLoadedFor, Board.isAgentSession(session) else { return }
        let dir = keptFolder(address)
        try? FileManager.default.removeItem(at: dir.appendingPathComponent(session + ".json"))
        try? FileManager.default.removeItem(at: dir.appendingPathComponent(session + ".img"))
    }

    // kosmos#7266 slice B. A read that fails keeps what was shown (review 4: and is tried again after youRetry).
    @Published var inviteStep: Board.InviteStep?
    private var inviteStepAskedOf: URL?
    private var inviteStepOf: URL?
    private func fetchYou(url: URL, _ gen: Int, name: Bool) async {
        if name { await fetchYouName(url: url, gen) }
        guard gen == generation, !Task.isCancelled else { return }
        // Review 1: the picture on the first read and then every 30 minutes (it is the big one).
        guard youPictureAt.map({ env.now().timeIntervalSince($0) >= Board.youPictureEvery }) ?? true else { return }
        youPictureAt = env.now()
        let pic = await env.send(Board.youPictureRequest(mac: url))
        guard gen == generation, !Task.isCancelled else { return }
        switch Board.youPicture(status: pic?.1.statusCode, contentType: pic?.1.value(forHTTPHeaderField: "Content-Type"), data: pic?.0) {
        case .picture(let data): youPicture = data
        case .none: youPicture = nil
        case .unknown: youPictureAt = env.now().addingTimeInterval(Board.youRetry - Board.youPictureEvery)
        }
    }

    /// kosmos#6255: ask the board once per connection whether the "Help Kosmos grow" step is due.
    func checkInviteStep() async {
        #if DEBUG
        // kosmos#11550: screenshots only: KOSMOS_SAMPLE_INVITE=1 offers the step with the board's own words (engine/invitestep.js).
        let sample = ProcessInfo.processInfo.environment
        if sample["KOSMOS_SAMPLE_AGENTS"] == "1", sample["KOSMOS_SAMPLE_INVITE"] == "1" {
            inviteStep = Board.inviteStep(Data(Board.sampleInviteStep.utf8))
            return
        }
        #endif
        guard let url = macURL, inviteStepAskedOf != url else { return }
        inviteStepAskedOf = url
        inviteStep = nil
        inviteStepOf = nil
        guard let (data, answer) = await env.send(Board.inviteStepRequest(mac: url)), macURL == url, (200...299).contains(answer.statusCode) else { return }
        inviteStep = Board.inviteStep(data)
        inviteStepOf = inviteStep == nil ? nil : url
    }
    /// Answered either way (shared, or Not now): that board never offers it again, and the answer goes to the board that asked.
    func inviteStepAnswered() async {
        guard let url = inviteStepOf else { return }
        inviteStepOf = nil
        _ = await env.send(Board.inviteStepDoneRequest(mac: url))
    }
    private func fetchYouName(url: URL, _ gen: Int) async {
        let named = await env.send(Board.youRequest(mac: url))
        guard gen == generation, !Task.isCancelled else { return }
        var learned = false
        if let (data, answer) = named, (200...299).contains(answer.statusCode) {
            switch Board.youName(data) {
            case .name(let n): youName = n; learned = true
            case .none: youName = nil; learned = true
            case .unknown: break
            }
        } else if named?.1.statusCode == 404 {
            // Review 5: an older board without the route has no name to give (the picture read reads its 404 as none).
            // Review 6: counted as learned (no 30 s retry), but unlike the picture the name shown is kept, in case something
            // else answered 404 (a computer or account switch clears it anyway).
            learned = true
        }
        // Review 4: nothing learned, so the next read comes after youRetry rather than youEvery.
        if !learned { youAt = env.now().addingTimeInterval(Board.youRetry - Board.youEvery) }
    }

    // Another computer, another account or a sign-out: the person's name and picture are that computer's own.
    private func forgetYou() {
        youTask?.cancel(); youTask = nil
        youAt = nil; youPictureAt = nil; youName = nil; youPicture = nil
    }

    // Everything learned under the previous Kosmos+ session goes, cookies and the kept Mac session included.
    private func forget(why: String) {
        forgetChats(why: why)
        blankOpenChat()
        chatsOwner = nil
        admitted = nil
        shownMac = nil
        macs = []          // kosmos#7266: another account's computers are never offered
        heardFrom = [:]    // kosmos#7416 review 2: nor its read times
        failingAddress = nil
        lastSeenReadAt = nil
        lastSeenReading = false
        chosenMac = nil
        forgetYou()
        shownOwner = nil
        pictureTask?.cancel()
        pictures = [:]
        pictureVersions = [:]; pictureFetchedAt = [:]; picturesLoadedFor = nil; prunedFor = nil
        try? FileManager.default.removeItem(at: env.avatars)   // kosmos#7677: another account (or a sign-out) keeps none of them
        agents = []
        stars = nil
        updatedAt = nil
        forgetToday()   // kosmos#7030: another account's count and tasks are never shown
        env.defaults.removeObject(forKey: Board.rememberedMacKey)
        cookies.removeCookies(since: .distantPast)
        macStore.delete()
    }

    private func set(_ p: Phase, _ gen: Int) {
        if gen == generation { phase = p }
    }

    // kosmos#9670: the app's screen, or (with a sink) one computer's row on the Allow list, which leaves the screen alone.
    private func say(_ p: Phase, _ gen: Int, _ sink: ((Phase) -> Void)?) {
        guard gen == generation else { return }
        if let sink { sink(p) } else { phase = p }
    }

    private var restoredCookie: String?

    private func restoreCookie(_ value: String, for url: URL) {
        restoredCookie = value
        guard let host = url.host, let cookie = HTTPCookie(properties: [
            .name: Board.macCookieName, .value: value, .domain: host, .path: "/", .secure: "TRUE",
        ]) else { return }
        cookies.setCookie(cookie)
    }

    // Keeps the Mac's current session cookie. If the gate's own Set-Cookie and a restored one ever sit side by side in
    // the jar, the one that is not the restored (ended) value is kept and the others are removed, so only one is sent.
    private func keepMacSession(_ mac: Board.Mac, url: URL, session: String) {
        // Not after a sign-out or another sign-in meanwhile: the record belongs to the session it was opened under.
        guard sessionStore.load() == session else { return }
        let named = (cookies.cookies(for: url) ?? []).filter { $0.name == Board.macCookieName }
        let current = named.count > 1 ? (named.first { $0.value != restoredCookie } ?? named.last) : named.first
        for other in named where other !== current { cookies.deleteCookie(other) }
        guard let value = current?.value,
              let record = Board.encode(Board.SavedMacSession(name: mac.name, address: mac.address, cookie: value, owner: Board.owner(of: session)))
        else { return }
        macStore.save(record)
    }

    private func run(_ gen: Int) async {
        if admitted == nil {
            guard let session = sessionStore.load() else {
                if gen == generation { signedOutNoSession = true }   // review 4: a stale run never rewrites what a 401 set
                set(.signedOut, gen); return
            }
            guard let mac = await chooseMac(session: session, gen), gen == generation else { return }
            guard let url = Board.macURL(address: mac.address, coordinator: coordinator) else { set(.noMac, gen); return }
            guard await openSession(session: session, mac: mac, url: url, gen), gen == generation else {
                // A list is still on screen marked not answering: keep trying behind it, so it clears by itself.
                if case .unreachable = phase, !agents.isEmpty, gen == generation {
                    await env.sleep(15)
                    if gen == generation { start() }
                }
                return
            }
            admitted = (mac, url, session)
            keepMacSession(mac, url: url, session: session)
            env.defaults.set(mac.address, forKey: Board.rememberedMacKey)
        }
        guard let (mac, url, held) = admitted else { return }
        // kosmos#7266 review 2: a run that restored the kept session never asked Kosmos+ for the Macs, so the switcher
        // had nothing to list on the common launch. Asked here in the background while the list is empty, without
        // touching the session. Known: online and offline in the list are as of the last read (a switch, a Try again
        // that asks afresh, or a new launch reads it again).
        if macs.isEmpty && macsReadGen != gen {
            macsReadGen = gen
            Task { await self.readMacs(session: held, gen) }
        }
        // Another Mac: its agents' pictures are its own, even for an agent of the same name.
        // Another Mac: its pictures and the chats (opened on the one before) go now, before any chat call reaches it.
        if let shown = shownMac, shown.address != mac.address { pictures = [:]; pictureVersions = [:]; pictureFetchedAt = [:]; picturesLoadedFor = nil; prunedFor = nil; forgetYou(); forgetChats(why: "another computer answered"); forgetToday() }
        failedRefreshes = 0
        while !Task.isCancelled && gen == generation {
            guard await refresh(url: url, mac: mac, gen) else { return }
            await env.sleep(5)   // the board page polls /api/status every 5 s too
        }
    }

    // An answer from Kosmos+ that is not a success: a 401 is a sign-out, a 403 a refusal of this iPhone, anything
    // else (no answer, a 5xx, a 429) Kosmos+ being unreachable for now.
    private func kosmosPlusFailed(status: Int, _ gen: Int) {
        guard gen == generation else { return }
        if status == 401 {
            // The Kosmos+ session is dead, so the Mac session kept under it is useless: forgotten with it.
            macStore.delete()
            cookies.removeCookies(since: .distantPast)
            forgetToday()   // kosmos#7030: a dead session's badge and tasks are not shown under "Sign in"
            signedOutNoSession = false
            set(.signedOut, gen)
        }
        else if status == 403 {
            forgetToday(clearIcon: false); set(.kosmosPlusRefused, gen)   // kosmos#9745 review 3: refused is not signed out
            Self.teamShown?(nil, nil)   // kosmos#11095: but a refused phone's widget no longer shows the team
        }
        else { set(.kosmosPlusDown, gen) }
    }

    // The run that last asked for the Macs (chooseMac asks too, when it runs).
    private var macsReadGen = -1
    // The switcher's list only: a failure here changes nothing on screen (the shown computer is already open).
    // `gen` nil (kosmos#7416 review 4, refreshLastSeen): not tied to one run, since a return to the app can start a new
    // run while it is in flight; it lands while the signed-in account is still the one it asked for, and the list shown
    // is that account's.
    private func readMacs(session: String, _ gen: Int?) async {
        macsTicket += 1
        let ticket = macsTicket
        let result = await env.send(Board.macsRequest(coordinator: coordinator, session: session))
        if let gen { guard gen == generation else { return } } else {
            let owner = Board.owner(of: session)
            guard let stored = sessionStore.load(), Board.owner(of: stored) == owner, shownOwner == nil || shownOwner == owner else { return }
        }
        guard ticket > macsLanded, let (data, answer) = result, (200...299).contains(answer.statusCode),
              let macs = Board.parseMacs(data) else { return }
        macsLanded = ticket
        self.macs = Board.reachableMacs(macs, coordinator: coordinator)
        lastSeenReadAt = env.now()   // kosmos#7416: a list this fresh needs no second read for its time
    }

    // kosmos#9028: the account's computers, read again because a page opened one the list does not have.
    // One read at a time, shared by every caller waiting for it.
    private var rereading: Task<Void, Never>?
    func rereadMacs() async {
        if let rereading { await rereading.value; return }
        guard let session = sessionStore.load() else { return }
        let read = Task { await readMacs(session: session, nil) }
        rereading = read
        await read.value
        rereading = nil
    }

    // MARK: - Allowing this iPhone on each computer (kosmos#9670)

    // Josh 12-01 20:06: one screen lists every computer on the account and the phone asks them one by one, a spinner on
    // the one asked and a check mark as each allows. Each computer keeps its own list of allowed devices, so each is
    // knocked on at its own gate (as opening it does) and only the one asked shows the request. The rows are
    // Board.allowRows; nothing here touches the app's own screen (phase), and nothing is opened until the list ends.
    @Published private(set) var allowRows: [Board.AllowRow] = []
    // The code to match, from the gate being asked: the same on every computer (made from this phone's id).
    @Published private(set) var allowCode: String?
    // The sign-in found no computer it can ask: the old one-computer wait takes over (ContentView turns the list off).
    @Published private(set) var allowNoList = false
    private var allowRun: Task<Void, Never>?
    private var allowAsk: Task<(Bool, Board.AllowState), Never>?
    private var allowAsking: String?
    // Review (iteration 2): each run's own token, moved by every new run, stop and finish, so a cancelled run that wakes
    // late writes nothing into a newer list and never clears the newer run's handle.
    private var allowToken = 0
    private var allowRunIsList = false   // the run going is the sign-in's list, not a Settings Ask
    private var allowInterrupted = false   // the list's run ended early (start(), stop()), not by settling

    /// Lists the account's computers and asks each in turn. A second call while one runs does nothing. The sign-in comes
    /// first: a Settings Ask still running is ended, and its row is not shown on the new list.
    /// again: the person's Ask again, or the account change of the same sign-in: a list still running (its re-read of
    /// offline computers, say) is replaced, never ignored (review iteration 5).
    func askEachComputer(again: Bool = false) {
        // Ask again (the person, or the account change): every computer not allowed is asked again, except a cloud computer
        // that wants a fresh sign-in, which asking cannot cure.
        startList(again: again, keep: again ? [.allowed, .signInAgain] : [])
    }

    /// Review iteration 7: a list interrupted (a start() or stop() mid-run, the phone locked) is asked again on a return
    /// or the screen's retry, keeping every answer it had: only the computers left unasked or not answering are asked.
    /// A list that ended by itself (said no, skipped) is never asked again without the person.
    func resumeAllowing() {
        guard allowRunIsList, allowRun == nil, allowInterrupted || allowRows.isEmpty else { return }
        startList(again: true, keep: [.allowed, .saidNo, .skipped, .signInAgain])
    }

    private func startList(again: Bool, keep: Set<Board.AllowState>) {
        guard let session = sessionStore.load() else { if again { stopAllowing() }; return }
        if allowRun != nil && allowRunIsList && !again { return }
        // The list stays on screen until it is read again (review iteration 3: an empty list showed the one-computer screen
        // for a moment): kept answers as they were, the rest waiting. A Settings Ask's rows never carry over.
        let kept = allowRunIsList ? allowRows.map { r in Board.AllowRow(name: r.name, address: r.address, state: keep.contains(r.state) ? r.state : .waiting) } : []
        allowRun?.cancel(); allowAsk?.cancel(); allowRunIsList = true; allowInterrupted = false
        allowToken += 1
        let token = allowToken, gen = generation
        allowRows = kept; allowCode = nil; allowAsking = nil; allowNoList = false
        let carry = Dictionary(kept.filter { keep.contains($0.state) }.map { ($0.address, $0.state) }, uniquingKeysWith: { a, _ in a })
        allowRun = Task { [weak self] in
            await self?.runAllowList(session: session, gen, token, keep: carry)
            if self?.allowToken == token { self?.allowRun = nil }
        }
    }

    /// kosmos#9670 slice 3: Settings asks one computer that has not allowed this iPhone: the same knock as the sign-in list,
    /// at that computer only. Nothing is opened or switched after it (finishAllowing is the sign-in's end, not this); the
    /// account's computers are read again, so Kosmos+'s own answer shows. A second ask while one runs does nothing.
    func askOne(_ address: String) {
        guard allowRun == nil, let session = sessionStore.load() else { return }
        allowToken += 1; allowRunIsList = false
        let token = allowToken, gen = generation
        allowRun = Task { [weak self] in
            await self?.runAllowList(session: session, gen, token, keep: [:], only: address)
            if self?.allowToken == token { self?.allowRun = nil }
            await self?.rereadMacs()
        }
    }

    /// The sign-in screen went away (backed out, signed out): the asking stops and the list goes.
    func stopAllowing() {
        allowRun?.cancel(); allowAsk?.cancel(); allowRun = nil; allowToken += 1
        allowRows = []; allowCode = nil; allowAsking = nil; allowNoList = false; allowRunIsList = false
    }

    /// Skip the computer being asked (or one still waiting): it is left for later, and the next is asked.
    func skipAllow(_ address: String) {
        allowRows = Board.settle(allowRows, address: address, as: .skipped)
        if allowAsking == address { allowAsk?.cancel() }
    }

    /// The list is over: the computer used last if it allowed, else the first that did, opens and is remembered. With
    /// none allowed nothing is chosen here, and the app opens as it does today: its run asks the computer it picks.
    func finishAllowing() {
        allowRun?.cancel(); allowAsk?.cancel(); allowRun = nil; allowToken += 1; allowNoList = false; allowRunIsList = false
        let open = Board.allowOpens(allowRows, remembered: env.defaults.string(forKey: Board.rememberedMacKey))
        // The list's answers end with it: Settings then reads each computer from Kosmos+ (an offline one there now is not
        // left offline).
        allowRows = []; allowCode = nil; allowAsking = nil
        // Already showing a computer (a fresh sign-in over a running app): switch the way the switcher does, which clears
        // the other computer's lists. Otherwise it is remembered and the run opens it (pickMac takes the remembered one
        // while it is connected, and one that has just allowed is).
        if let open, switcherShown != nil, open != switcherShown { showMac(address: open); return }
        if let open { env.defaults.set(open, forKey: Board.rememberedMacKey) }
        if switcherShown == nil { start() }
    }

    private func runAllowList(session: String, _ gen: Int, _ token: Int, keep: [String: Board.AllowState], only: String? = nil) async {
        var result = await env.send(Board.macsRequest(coordinator: coordinator, session: session))
        var status = result?.1.statusCode ?? 0
        guard gen == generation, token == allowToken else { if only == nil, token == allowToken { allowInterrupted = true }; return }
        // Review iteration 6: the sign-in list's own retry while Kosmos+ is not answering (15 s, doubling to two minutes),
        // so it keeps trying with nothing else changing; a sign-out (401) or a refusal (403) is not retried. Iteration 7:
        // an answer that does not read as the list is retried too, and the screen is put back once the list is read.
        var tries = 0
        func readable() -> Bool { (200...299).contains(status) && result.flatMap { Board.parseMacs($0.0) } != nil }
        while only == nil, !readable(), status != 401, status != 403 {
            kosmosPlusFailed(status: status, gen)
            await env.sleep(min(15 * pow(2, Double(min(tries, 3))), 120)); tries += 1
            guard !Task.isCancelled, gen == generation, token == allowToken else { return }
            result = await env.send(Board.macsRequest(coordinator: coordinator, session: session))
            status = result?.1.statusCode ?? 0
            guard !Task.isCancelled, gen == generation, token == allowToken else {
                if token == allowToken { allowInterrupted = true }; return
            }
        }
        if tries > 0, phase == .kosmosPlusDown { set(.starting, gen) }
        guard (200...299).contains(status), let data = result?.0, let listed = Board.parseMacs(data) else {
            // Settings' Ask covers the computer in use: a failed read leaves its screen alone, and the row says to ask
            // later (review iteration 2: a tap that shows nothing reads as broken).
            if let only, let mac = macs.first(where: { $0.address == only }) {
                allowRows = [Board.AllowRow(name: mac.name, address: only, state: .notAnswering)]
            } else if only == nil {
                // A sign-out or a refusal: the screen says so (a 401 signs out); nothing is picked by itself.
                kosmosPlusFailed(status: status, gen)
            }
            return
        }
        // Settings' Ask (askOne): that computer only.
        var reachable = Board.reachableMacs(listed, coordinator: coordinator).filter { only == nil || $0.address == only }
        // Review (iteration 2): no computer to list: the one-computer wait the app had before takes over, rather than an
        // empty list with nothing asked.
        let rows = Board.allowRows(reachable, remembered: env.defaults.string(forKey: Board.rememberedMacKey))
        if only == nil && rows.isEmpty { allowNoList = true; start(); return }
        // A list asked again keeps the answers it was told to keep (resumeAllowing, Ask again).
        allowRows = rows.map { r in var r = r; if let k = keep[r.address] { r.state = k }; return r }
        var looks = 0
        while true {
            while !Task.isCancelled, gen == generation, token == allowToken, let i = Board.nextToAsk(allowRows) {
                let row = allowRows[i]
                guard let mac = reachable.first(where: { $0.address == row.address }),
                      let url = Board.macURL(address: mac.address, coordinator: coordinator) else {
                    allowRows = Board.settle(Board.settle(allowRows, address: row.address, as: .asking), address: row.address, as: .notAnswering)
                    continue
                }
                allowRows = Board.settle(allowRows, address: row.address, as: .asking)
                allowAsking = row.address
                let ask = Task { [weak self] () -> (Bool, Board.AllowState) in
                    guard let self else { return (false, .notAnswering) }
                    var ended: Board.AllowState = .notAnswering
                    let ok = await self.openSession(session: session, mac: mac, url: url, gen, to: { phase in
                        switch phase {
                        case .waitingForAllow(_, let code): if let code, token == self.allowToken { self.allowCode = code }
                        case .denied: ended = .saidNo
                        case .signInAgain, .signInHere: ended = .signInAgain   // item 6: a cloud computer; asking again cannot cure it
                        default: break   // connecting stays asking; any other end is "not answering, ask later"
                        }
                    })
                    return (ok, ended)
                }
                allowAsk = ask
                let (allowed, ended) = await ask.value
                // A newer run, a stop or a finish owns the list now: nothing is written into it.
                guard token == allowToken else { return }
                allowAsk = nil; allowAsking = nil
                // Review: a start() or stop() in the middle (a return from the lock screen, Continue) ends this run; the row it
                // was asking becomes "not answering", which Settings offers to ask again, never a spinner left for good.
                guard gen == generation else {
                    if only == nil { allowInterrupted = true }
                    allowRows = Board.settle(allowRows, address: row.address, as: allowed ? .allowed : .notAnswering)
                    // Review iteration 3: and the rows still waiting, since no run is left to ask them: the list reads done,
                    // with Ask again, never "Waiting" for good.
                    for r in allowRows where r.state == .waiting {
                        allowRows = Board.settle(Board.settle(allowRows, address: r.address, as: .asking), address: r.address, as: .notAnswering)
                    }
                    return
                }
                allowRows = Board.settle(allowRows, address: row.address, as: allowed ? .allowed : ended)
            }
            // Review iteration 4: none allowed yet and a computer was offline (asleep, say): while the screen is up, the list
            // is read again, 15 s then doubling to two minutes, and one that has come online is asked, as the one-computer
            // wait picked up a Mac that woke. Settings' Ask never waits.
            guard only == nil, !allowRows.contains(where: { $0.state == .allowed }), allowRows.contains(where: { $0.state == .offline })
            else { return }
            await env.sleep(min(15 * pow(2, Double(min(looks, 3))), 120)); looks += 1
            guard !Task.isCancelled, gen == generation, token == allowToken else { if token == allowToken { allowInterrupted = true }; return }
            let again = await env.send(Board.macsRequest(coordinator: coordinator, session: session))
            guard !Task.isCancelled, gen == generation, token == allowToken else { if token == allowToken { allowInterrupted = true }; return }
            guard (200...299).contains(again?.1.statusCode ?? 0), let d = again?.0, let now = Board.parseMacs(d) else { continue }
            reachable = Board.reachableMacs(now, coordinator: coordinator)
            let woke = Set(reachable.filter { $0.connected && $0.usable }.map(\.address))
            allowRows = allowRows.map { r in
                var r = r; if r.state == .offline && woke.contains(r.address) { r.state = .waiting }; return r
            }
        }
    }

    private func chooseMac(session: String, _ gen: Int) async -> Board.Mac? {
        macsTicket += 1
        let ticket = macsTicket
        let result = await env.send(Board.macsRequest(coordinator: coordinator, session: session))
        let status = result?.1.statusCode ?? 0
        guard (200...299).contains(status), let data = result?.0, let macs = Board.parseMacs(data) else {
            kosmosPlusFailed(status: status, gen); return nil
        }
        // Review 1: a list that lands after a sign-out or another start is not this run's to show.
        guard gen == generation else { return nil }
        // kosmos#7416 review 5: shown only when no newer list landed first; the pick uses this run's own answer either way.
        let reachable = Board.reachableMacs(macs, coordinator: coordinator)
        if ticket > macsLanded {
            self.macs = reachable
            macsLanded = ticket
            lastSeenReadAt = env.now()
        }
        macsReadGen = gen
        guard let mac = Board.pickMac(reachable, remembered: env.defaults.string(forKey: Board.rememberedMacKey),
                                      chosen: chosenMac) else {
            set(.noMac, gen); return nil
        }
        return mac
    }

    // nil when it failed, with the phase already set to say why.
    private func handoff(session: String, mac: Board.Mac, _ gen: Int, to sink: ((Phase) -> Void)? = nil) async -> String? {
        let result = await env.send(Board.handoffRequest(coordinator: coordinator, session: session, address: mac.address,
                                                         fresh: mac.hosted))
        let status = result?.1.statusCode ?? 0
        guard (200...299).contains(status), let data = result?.0, let token = Board.parseHandoffToken(data) else {
            if mac.hosted, status == 403, Board.isStepUpRequired(result?.0) {
                if gen == generation { say(.signInAgain(mac: mac.name), gen, sink) }
                return nil
            }
            // kosmos#9670: asking one computer of the list is not the app's screen; only a sign-out (401) is everyone's.
            if let sink, status != 401 { if gen == generation { sink(status == 403 ? .kosmosPlusRefused : .kosmosPlusDown) }; return nil }
            kosmosPlusFailed(status: status, gen); return nil
        }
        return token
    }

    // A handoff token from Kosmos+, then the Mac's gate. While the Mac shows Allow it asks again every 3 s, rides
    // out a slow network, and fetches a new handoff when the old one is refused (it expires during a long wait, and
    // a Mac that has just started refuses for a while), up to six times (about 30 s) in a row.
    private func openSession(session: String, mac: Board.Mac, url: URL, _ gen: Int, to sink: ((Phase) -> Void)? = nil) async -> Bool {
        guard gen == generation, var token = await handoff(session: session, mac: mac, gen, to: sink) else { return false }
        var waiting = false
        var fresh = 0
        var misses = 0
        var resigned = 0
        let key = env.deviceKey()   // read once per connect, not on every 3 s Allow poll
        while !Task.isCancelled && gen == generation {
            var proof: Board.GateProof? = nil
            switch await gateProof(url: url, token: token, key: key) {
            case .proof(let p): proof = p
            case .unproven: break
            case .miss:
                // kosmos#7337: the gate page's miss (no nonce now): counted as a session that got no answer, and no post.
                // A re-sign run it interrupts starts again (as gate.html resets reSigned on any other answer).
                resigned = 0
                guard gen == generation else { return false }
                misses += 1
                if misses < 3 { await env.sleep(3); continue }
                say(.unreachable(mac: mac.name), gen, sink); return false
            }
            guard gen == generation else { return false }
            let result = await env.send(Board.sessionRequest(mac: url, handoffToken: token, proof: proof))
            let status = result?.1.statusCode ?? 0
            if status == 0 {
                // No answer at all: a few are a slow network or a Mac just waking; three in a row (as the gate page counts
                // them) say the Mac is not answering, with Try again. kosmos#7197: before the Mac had said "waiting" too,
                // where ONE miss used to say it (Josh, 10-26 08:29, with that Mac answering minutes later).
                misses += 1
                if misses < 3 { await env.sleep(3); continue }
                if gen == generation && sink == nil { failingAddress = mac.address }
                say(.unreachable(mac: mac.name), gen, sink); return false
            }
            let answer = Board.classifySession(status: status, body: result?.0, waiting: waiting)
            // A busy gate and a run of re-signs are misses of their own; any other answer means the gate is answering.
            if answer != .busy && answer != .resign { misses = 0 }
            if answer != .resign { resigned = 0 }
            switch answer {
            case .admitted:
                return true
            case .pending(let code):
                waiting = true
                fresh = 0
                say(.waitingForAllow(mac: mac.name, code: code), gen, sink)
                await env.sleep(3)
            case .retry:
                await env.sleep(3)
            case .busy:
                misses += 1
                if misses >= 3 { say(.unreachable(mac: mac.name), gen, sink); return false }
                await env.sleep(3)
            case .resign:
                // kosmos#7337: a spent nonce, or a hosted box that has just allowed this key: sign again with a new nonce
                // shortly, five times in a row at most (as gate.html), then counted as a miss, so a gate that never stops
                // answering it ends at "not answering" rather than "Connecting" for ever.
                resigned += 1
                if resigned <= 5 { await env.sleep(0.3); continue }
                resigned = 0
                misses += 1
                if misses >= 3 { say(.unreachable(mac: mac.name), gen, sink); return false }
                await env.sleep(3)
            case .denied:
                say(.denied(mac: mac.name), gen, sink); return false
            case .held(let because):
                say(.macHeld(mac: mac.name, because: because), gen, sink); return false
            case .refused:
                // Review 4: a cloud machine refuses a sign-in that proved no key (relay gate.rs NO_KEY), and no fresh
                // handoff cures that: only signing in here again, natively, which keeps a key. Said at once, not after
                // six more handoffs.
                if mac.hosted && proof == nil { say(.signInHere(mac: mac.name), gen, sink); return false }
                // Refused handoffs are retried a few times: one expires during a long wait for Allow, and a Mac that
                // has just started refuses until it knows its account again (gate.rs ACCOUNT_NOT_KNOWN_YET).
                guard fresh < Self.freshHandoffs else {
                    // Logged for the first runs on a phone: this is where the plan's weakest premise would show. Only
                    // the status: the Mac's own words are not written to the device log.
                    NSLog("[Board] the Mac's gate refused the sign-in (\(status))")
                    say(.macRefused(mac: mac.name), gen, sink); return false
                }
                fresh += 1
                if !waiting { say(.connecting(mac: mac.name), gen, sink) }
                await env.sleep(5)
                guard gen == generation else { return false }
                guard let next = await handoff(session: session, mac: mac, gen, to: sink) else { return false }
                token = next
            }
        }
        return false
    }

    // kosmos#7337: what one session request carries. `unproven` sends the token alone, as before: no key, a key that
    // cannot sign, or a gate that has no nonce route (an older tunnel: a 404, or a 200 page that is not a nonce).
    // `miss` is the gate page's miss: no answer, or a gate that would not give a nonce now (busy, full, starting).
    private enum ProofOutcome { case proof(Board.GateProof), unproven, miss }

    private func gateProof(url: URL, token: String, key: SignIn.DeviceKey?) async -> ProofOutcome {
        guard let key, let host = url.host?.lowercased() else { return .unproven }   // the gate signs location.hostname
        guard let (data, answer) = await env.send(Board.nonceRequest(mac: url)) else { return .miss }
        // A gate that would give a nonce but not now (refused for now, too many waiting, busy) is a miss, as gate.html;
        // any other refusal of the route (404, or an older gate's 401 or 405) means it has none: the token alone.
        let status = answer.statusCode
        if status == 400 || status == 403 || status == 429 || status >= 500 { return .miss }   // review 4: 400 (no client address) too
        guard (200...299).contains(status) else { return .unproven }
        guard let nonce = Board.parseNonce(data) else { return .unproven }
        return Board.gateProof(host: host, nonce: nonce, token: token, key: key).map { .proof($0) } ?? .unproven
    }

    // #7034: the person's stars on this Mac, or nil when they cannot be read.
    private func readStars(url: URL, if wanted: Bool) async -> Set<String>? {
        guard wanted, let result = await env.send(Board.starsRequest(mac: url)), (200...299).contains(result.1.statusCode)
        else { return nil }
        return Board.parseStars(result.0)
    }

    // false ends the loop. 401s for 15 s (at once if no list was read in this run), or the gate's sign-in page in place of the board's answer, mean the Mac's
    // session ended: sign in to it again, at most once every 30 s. Three refreshes in a row with no list (no answer, a 5xx,
    // a redirect, an answer that is not the list) say the Mac is not answering rather than leave an old list up.
    // The list shows as current only after a refresh that read it. A re-sort reads the stars beside the list; an answer
    // that cannot be read keeps the last ones from the same Mac.
    private func refresh(url: URL, mac: Board.Mac, _ gen: Int) async -> Bool {
        readsStarted += 1
        let ticket = readsStarted
        // Taken when the read starts: a pull sets it while another read may already be in the air.
        let resort = resortNext
        let starEventsAtStart = starEvents   // kosmos#7034 review 1 and 2
        async let starsRead = readStars(url: url, if: resort)
        let result = await env.send(Board.statusRequest(mac: url))
        let names = await starsRead
        guard gen == generation else { return false }
        // A read that was cancelled (a pull to refresh SwiftUI dropped) says nothing about the Mac.
        if Task.isCancelled { return true }
        let answer = result?.1
        let status = answer?.statusCode ?? 0
        if (200...299).contains(status), let data = result?.0, let rows = Board.parseAgents(data) {
            // A read that started before the list now shown answers older rows: they are not put back over it.
            guard ticket > shownTicket else { return true }
            shownTicket = ticket
            // A read that started wanting a re-sort applies one only while it is still wanted: a pull that ended
            // without one has withdrawn it.
            let sorting = resort && resortNext && ticket >= resortFrom
            // Stars are taken only with the re-sort they were read for, so Today never orders by stars the list is not.
            if sorting, let names, starsReadStillGood(since: starEventsAtStart) { stars = (mac.address, names) }   // kosmos#7034 review 1: never undo a press
            let known = stars?.mac == mac.address ? stars?.names : nil
            // kosmos#7677: this computer's kept pictures, in place before its first list in a run is shown.
            if picturesLoadedFor != mac.address.lowercased() { loadKeptPictures(mac.address) }
            agents = sorting ? Board.agentOrder(rows, sort: agentSort, projects: sortProjects, stars: known) : Board.keepingOrder(agents, with: rows, stars: known, sort: agentSort, projects: sortProjects)
            clearMuteNoteIfLanded()   // kosmos#11485
            dropPicturesNotListed()   // kosmos#7677 review 1
            waitingCount = Board.waitingCount(data)   // kosmos#7030: the Today tab's badge, the Dock's number
            if let n = Board.iconBadge(fromStatus: data) { showIconBadge(n) }   // kosmos#9745: the same number on the app icon
            Self.teamShown?(agents, waitingCount)   // kosmos#11095: the Home Screen widget's team
            tasksTab = AppTabs.tasksTab(fromStatus: data)   // kosmos#7032: Tasks earned, with no board page loaded
            projectsUnread = AppTabs.projectsUnread(fromStatus: data)     // kosmos#7032: the Projects tab's badge
            swarmsOn = Board.swarmsOn(fromStatus: data)   // kosmos#7488: New Agent's Swarm choice
            fedShown = Board.fedShown(fromStatus: data)   // kosmos#7137: the shared-room UI, as the board's fedShow()
            if sorting { resortNext = false; sortedTicket = ticket; sortEpoch += 1 }
            updatedAt = env.now()
            heardFrom[mac.address.lowercased()] = updatedAt
            failedRefreshes = 0
            unauthorizedSince = nil
            // The first list in a run (re)keeps the Mac's session, so a kept record dropped while the Mac was away is
            // restored once it answers again.
            if !listedThisRun, let held = admitted { keepMacSession(mac, url: url, session: held.session) }
            listedThisRun = true
            shownMac = mac
            fresh = true
            if let held = admitted { shownOwner = Board.owner(of: held.session) }
            retriedUnreachable = false
            set(.live(mac: mac), gen)
            // Pictures load on their own, never holding up the next status read; one batch at a time, never cancelled
            // by the next read (a cancelled fetch must not count as a failed one).
            if pictureTask == nil {
                pictureTask = Task { await self.fetchPictures(url: url, gen); self.pictureTask = nil }
            }
            // kosmos#7266 slice B: the person's name and picture, on the first list and then every 5 minutes.
            // Review 4: the picture has its own due time, so a picture read that learned nothing is retried on its own.
            let nameDue = youAt.map({ env.now().timeIntervalSince($0) >= Board.youEvery }) ?? true
            let pictureDue = youPictureAt.map({ env.now().timeIntervalSince($0) >= Board.youPictureEvery }) ?? true
            if youTask == nil, nameDue || pictureDue {
                if nameDue { youAt = env.now() }
                youTicket += 1
                let ticket = youTicket
                youTask = Task { await self.fetchYou(url: url, gen, name: nameDue); if self.youTicket == ticket { self.youTask = nil } }
            }
            // kosmos#7030: the tasks Today shows, read only while Today is on screen, at most every 30 s (the board's Tasks
            // view read is not cheap); pull to refresh reads them at once.
            if readsTasks, tasksTask == nil, tasksAt.map({ env.now().timeIntervalSince($0) >= Self.tasksEvery }) ?? true {
                startTasksRead()
            }
            return true
        }
        if Board.sessionEnded(status: status, contentType: answer?.value(forHTTPHeaderField: "Content-Type")) {
            if status == 401 {
                let since = unauthorizedSince ?? env.now()
                unauthorizedSince = since
                if listedThisRun && env.now().timeIntervalSince(since) < Self.unauthorizedGrace { return true }
            }
            unauthorizedSince = nil
            admitted = nil
            // The session has ended, so its kept record is dead and is never restored again (not even by a Try again).
            macStore.delete()
            if let last = lastReconnect, env.now().timeIntervalSince(last) < Self.reconnectGap {
                // The Mac ended this iPhone's session twice in 30 s: it answers, but will not keep the sign-in.
                set(.macRefused(mac: mac.name), gen)
                return false
            }
            lastReconnect = env.now()
            // A fresh sign-in, never the kept record: that is the session that just ended. Its cookie stays in the
            // jar, so the gate forgets the old session when it admits the new one (proxy.rs `replaced`).
            skipSaved = true
            start()
            return false
        }
        failedRefreshes += 1
        if failedRefreshes >= Self.failuresBeforeNotAnswering {
            // A kept session that never produced a list in this run is not kept: the next launch asks Kosmos+ which
            // Mac to use, rather than restoring one that may be gone.
            if !listedThisRun { macStore.delete() }
            // Not answering, said once; the loop keeps reading, so the next good read clears it by itself (a Mac back
            // from sleep needs no Try again).
            if gen == generation { failingAddress = mac.address }
            set(.unreachable(mac: mac.name), gen)
        }
        return true
    }
}

// kosmos#7197: the Mac a phase is about, by name (its address label, as Kosmos+ lists it), or nil.
extension BoardClient.Phase {
    var macName: String? {
        switch self {
        case .waitingForAllow(let mac, _), .connecting(let mac), .denied(let mac), .unreachable(let mac), .macRefused(let mac),
             .signInAgain(let mac), .signInHere(let mac), .macHeld(let mac, _):
            return mac
        case .live(let mac):
            return mac.name
        case .starting, .signedOut, .noMac, .kosmosPlusDown, .kosmosPlusRefused:
            return nil
        }
    }
}

// kosmos#8706, #8708: the presses whose burst has started, by place, and which view will start each one that has not, so
// a rebuilt StarredStar neither plays a press again nor loses one it was waiting for. Main thread only (view updates).
// Both lists keep the newest 16 press-and-place pairs: a press is never asked about again once it is past its window.
@MainActor enum StarBurstsPlayed {
    private static var started: [String] = []
    private static var owner: [String: UUID] = [:]
    private static var ownerOrder: [String] = []   // oldest first, so an abandoned press's owner is dropped in time
    private static func key(_ id: Int, _ place: String) -> String { "\(id) \(place)" }
    // A view that will play this press, unless it has started already. The latest view to ask owns it.
    static func schedule(_ id: Int, _ place: String, by view: UUID) -> Bool {
        let k = key(id, place)
        if started.contains(k) { return false }
        if owner[k] == nil { ownerOrder.append(k) }
        owner[k] = view
        // A press that is never started (re-starred during its wait) leaves its owner; keep only the newest 16.
        while ownerOrder.count > 16 { owner[ownerOrder.removeFirst()] = nil }
        return true
    }
    // At the end of the wait: only the press's owner starts it, once.
    static func start(_ id: Int, _ place: String, by view: UUID) -> Bool {
        let k = key(id, place)
        guard owner[k] == view, !started.contains(k) else { return false }
        started.append(k)
        owner[k] = nil
        ownerOrder.removeAll { $0 == k }
        if started.count > 16 { started.removeFirst(started.count - 16) }
        return true
    }
}
