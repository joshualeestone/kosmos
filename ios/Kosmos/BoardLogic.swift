import Foundation
import UniformTypeIdentifiers
import CryptoKit
import ImageIO

// kosmos#6838 slice 1: the native Agents tab's decisions, kept free of UIKit and
// SwiftUI so ios/LogicTests proves them on a Mac (#718). BoardClient and
// AgentsView are thin callers of what is here.
//
// The path to a Mac without a web page: the Kosmos+ session (the one the sign-in
// page hands over, kept in SessionKeychain) lists the account's Macs and mints a
// short-lived handoff token for one; the Mac's tunnel gate turns that token into
// its session cookie; the board's own routes then answer through the tunnel.
enum Board {
    /// Whether a native list tab (Tasks, Projects) shows the Agents tab's connection screen (BoardStates) in place of
    /// its own list or wait. kosmos#8054. `keepsList` is `Phase.keepsList`, the phases in which a list already shown
    /// stays (AgentsView.shownList).
    static func showsConnectionScreen(liveOrStarting: Bool, keepsList: Bool, hasList: Bool) -> Bool {
        !liveOrStarting && !(hasList && keepsList)
    }

    /// kosmos#8055: whether a tab keeps its page (never the connection screen) because a chat or task is open on top of it.
    /// In one column the open chat is a link over the page, and swapping the page closes it, so the page is kept in EVERY
    /// phase (Josh 12-03 4:31 pm, dropped again one second after a return; before, only through the brief phases). A
    /// phase that needs the person (Kosmos+ not answering, a wait for Allow, a refusal) waits under the chat, and its
    /// connection screen shows when the person goes back. An account or computer change closes a chat in code; so do a Deny, a refusal out of tries, and a reopened chat's check.
    /// In two panes (an unfolded Duo) the list has a pane of its own, so swapping it closes nothing and there is no
    /// going back to it: there the page is kept through the brief phases only, as before, and the connection screen
    /// (with its Allow code or Try again) shows beside the chat. Agents, Today and Tasks all ask this.
    /// Review 5: not when the computer's owner has turned this phone away (`revoked`: Deny). That is a real computer
    /// change, the one thing Josh's ruling says closes a chat, and it closed it before too.
    static func keepsPageUnderOpen(open: Bool, passing: Bool, twoPanes: Bool, revoked: Bool) -> Bool {
        open && (passing || (!twoPanes && !revoked))
    }
    /// Review 5: a chat held open in a state that ends the board's run and that waiting can cure (Kosmos+ not answering,
    /// no computer found, the computer not taking sign-ins, a refusal that can pass) starts the board again by itself, since Try again is on the
    /// screen the chat covers: after 15 s, then 30, 60, and every 120 s.
    static func heldRetryWait(done: Int) -> Double { min(120, 15 * pow(2, Double(max(0, min(done, 10))))) }
    /// Review 7: the tries stop. 20 (about 37 minutes) where the cause is plainly outside this phone, so a phone left on a
    /// dead chat is not asking all night; 5 (about 6 minutes) for a refusal, which may be a computer that no longer
    /// wants this phone, and each ask knocks on it.
    static func heldRetryLimit(refusal: Bool) -> Int { refusal ? 5 : 20 }
    /// Review 8: an open chat's next step in a state it tries again in: another try while tries remain; for a refusal out
    /// of tries, giving up once (which closes the chat); otherwise nothing.
    enum HeldStep: Equatable { case tryAgain, giveUp, rest }
    static func heldStep(done: Int, refusal: Bool, gaveUp: Bool) -> HeldStep {
        if done < heldRetryLimit(refusal: refusal) { return .tryAgain }
        return refusal && !gaveUp ? .giveUp : .rest
    }
    /// Review 8: the line above a held chat while one of its own tries is in flight (the phase is starting or connecting
    /// then, and the chat's fallback would say the computer isn't answering, which is not what is known).
    static let heldTryingWords = "Not updating. Trying again."

    /// kosmos#8055 review 1: what to do when the board says signed out. The sign-in screen replaces the whole app (tabs
    /// and any open chat), so it comes up at once only when that is certain: Kosmos+ refused the session, or the person
    /// signed out. When the run only found NO session to read, the Keychain may be unreadable for a moment (a return,
    /// a phone not yet unlocked), so the session is read again first: back, the board starts again and nothing on
    /// screen moved; still gone after the re-reads, the sign-in screen comes up. Away from the front it waits for the
    /// return, so the app is never swapped behind the person's back.
    /// Review 2: away from the front NOTHING is decided, a readable session included (no board restart in the
    /// background). And a session this check can read while the board's own run keeps finding none is not restarted
    /// without end: after `signedOutRestarts` starts in one episode the sign-in screen comes up.
    enum SignedOutStep: Equatable { case raise, readAgain(after: Double), startAgain, wait }
    static let signedOutRereads: [Double] = [1, 2]
    static let signedOutRestarts = 2
    static func signedOutStep(noSession: Bool, sessionRead: Bool, deliberate: Bool, inFront: Bool, rereadsDone: Int, restartsDone: Int) -> SignedOutStep {
        if !noSession || deliberate { return .raise }
        if !inFront { return .wait }
        if sessionRead { return restartsDone < signedOutRestarts ? .startAgain : .raise }
        return rereadsDone < signedOutRereads.count ? .readAgain(after: signedOutRereads[rereadsDone]) : .raise
    }

    /// What the Agents tab draws: nil is the connection screen, otherwise the list, true when marked not updating.
    /// With a chat open and its page kept (keepsPageUnderOpen) it is a list, marked not updating unless live and fresh.
    static func agentsPage(chatOpen: Bool, hasAgents: Bool, keepsList: Bool, passing: Bool, twoPanes: Bool, revoked: Bool, live: Bool, stale: Bool) -> Bool? {
        if hasAgents && keepsList { return stale }
        if keepsPageUnderOpen(open: chatOpen, passing: passing, twoPanes: twoPanes, revoked: revoked) { return live ? stale : true }
        return nil
    }

    /// kosmos#8055 (Josh 11-05: back from another app, the chat drops to the agents list): the line that says why an open
    /// chat closed without the person pressing back, so the next time it happens the screen names the cause.
    /// `noticedLater`: the close happened while the tab was gone (redrawn, or the app started again), so the time is when
    /// it was found, not when it happened.
    static func chatClosedLine(name: String, why: String, at time: String, noticedLater: Bool = false) -> String {
        let chat = name.isEmpty ? "a chat" : "your chat with \(name)"
        return noticedLater ? "Found at \(time): \(chat) had closed: \(why)." : "At \(time), \(chat) closed: \(why)."
    }
    static let chatClosedRebuilt = "the Agents tab was drawn again"
    /// The open chat's name, kept in this phone's defaults; on a relaunch it only feeds a device-log line (a relaunch shows
    /// no line). Cleared on an account change.
    static let openChatKey = "kosmos.openChatName"
    /// kosmos#9833 (Josh 12-03 4:34 pm): "Show diagnostic messages" in Settings. Off unless the person turned it on; kept in
    /// this phone's defaults, so an app update keeps it and an account change does not touch it. It decides only what is
    /// SHOWN: the device log and "Send what happened" record the same either way.
    static let showDiagnosticsKey = "kosmos.showDiagnostics"
    /// The value when the person never set it. Both views that read the switch start from this one constant.
    static let showDiagnosticsDefault = false
    static let diagnosticsSwitchWord = "Show diagnostic messages"
    // kosmos#9644 (Splinter 12-05 07:19): the way back to the old room list, shown only while diagnostic messages are.
    static let roomsEarlierWord = "Project rooms on the earlier list"
    static let roomsEarlierFooter = "Only for comparing, if a project room misbehaves. Applies to the next room you open."
    static let diagnosticsFooter = "Shows a short note on the Agents tab when the app closes a chat by itself. It is for finding problems, and you can leave it off."
    /// The word over a diagnostic note, so the sentence under it is not read as an error the person caused.
    static let diagnosticWord = "Diagnostic"
    /// How an open chat came to close, as the Agents tab sees it.
    enum ChatClose: Equatable {
        /// The chats were forgotten (an account or computer change); `byPerson` when the person chose it.
        case forgotten(why: String, byPerson: Bool)
        /// The link closed the chat, by a press on back or by the screen itself; seconds since the app came back.
        case popped(secondsSinceReturn: Double?)
        /// The link closed the chat while the app was not in front: the lock, or the screen around a return.
        case poppedAway
        /// A new Agents tab found a chat open that it no longer shows; `forgottenSince` when the chats were forgotten
        /// since it opened, with that reason, and `byPerson` when the person chose that.
        case lostWithTab(forgottenSince: Bool, why: String, byPerson: Bool)
        /// The app started with a chat recorded as open: iOS ended it while away, or the person did. Writes no line
        /// (chatClosedCause): a launch may reopen the chat instead (launchChat); otherwise the list shows.
        case relaunched
        /// kosmos#8055 (Angel's read, 12-04): a chat a launch reopened, closed by the app once the first list came in
        /// (checkReopened), with which of reopenedGoneWhy's reasons. It used to write no line, so a chat that showed for a
        /// second and then gave way to the list left no note at all.
        case reopenGone(why: String)
        /// Train 1 review 1: the app released the page under the chat itself, after a refusal ran out of tries (kosmos#8055's
        /// give-up). Minutes after a return and with no touch, it would otherwise read as a press on back and write nothing.
        /// `tries`: the client's own count of tries against a refusal.
        case gaveUp(tries: Int)
    }
    /// A close within this many seconds of the app coming back is taken as the screen's, not a press on back.
    static let chatClosedSoonAfterReturn: Double = 3
    /// The cause to show, or nil when the person closed it (back pressed, or a computer they picked).
    static func chatClosedCause(_ close: ChatClose) -> String? {
        switch close {
        case .forgotten(let why, let byPerson):
            return byPerson ? nil : (why.isEmpty ? "the app did not record why" : why)
        case .popped(let seconds):
            guard let seconds, seconds >= 0, seconds < chatClosedSoonAfterReturn else { return nil }
            // Train 1 review 1: no verdict here. Whether it looks like a press on back is chatClosedSeen's to say, from the
            // touch, so one line never says both "probably not a press on back" and "may be a press on back".
            return "\(seconds < 1 ? "under 1 s" : "\(Int(seconds)) s") after the app came back"
        case .poppedAway:
            return "the screen closed it while the app was not in front"
        case .lostWithTab(let forgottenSince, let why, let byPerson):
            if forgottenSince && byPerson { return nil }
            return forgottenSince && !why.isEmpty ? why : chatClosedRebuilt
        case .relaunched:
            // Josh 11-07 (TestFlight, "kind of a weird error"): iOS ending the app while away is not a loss the person needs
            // told about. A launch may reopen the chat instead (launchChat); otherwise the list shows, with no line.
            return nil
        case .reopenGone(let why):
            return "the app reopened it after starting again, then closed it: " + why
        case .gaveUp(let tries):
            return "the app closed it after trying \(tries) times; the last answer was a refusal"
        }
    }

    /// kosmos#8055 (Angel's read, 12-04): which of checkReopened's conditions closed a reopened chat. Before, one device-log
    /// line stood for all four, and none reached the screen.
    static func reopenedGoneWhy(keptHost: String?, hostNow: String?, session: String, sessions: [String]) -> String {
        if hostNow == nil { return "the first list came in with no computer address" }
        if keptHost == nil { return "the computer's address was not known when it reopened" }
        if hostNow != keptHost { return "the first list came from a different computer address" }
        if sessions.isEmpty { return "the first list came in empty" }
        return sessions.contains(session) ? "the app did not record why" : "its agent was not on the first list"
    }

    /// kosmos#8055 (Angel's read, 12-04): what the screen saw just before an open chat's link closed in front, added to the
    /// line, so a press on back (which always touches) and the screen's own close (which never does) no longer read the
    /// same. `touchSecondsBefore`: since the last touch BEGAN anywhere on the window (nil: none this run). Train 1 review 1:
    /// only the beginning of a touch is seen, so the words say "began" and give the number: a held press or a slow swipe
    /// begins earlier than it closes, and a touch that began just before can be a scroll. `assistive`: VoiceOver or Switch
    /// Control is on, whose presses may not be touches. `watching`: a recognizer is on a window at all; with none, no
    /// touch seen means nothing, and the words say so.
    static let chatClosedTouchWindow: Double = 3
    static func chatClosedSeen(touchSecondsBefore: Double?, watching: Bool, assistive: Bool = false) -> String {
        let aid = assistive ? "; VoiceOver or Switch Control is on, and a press made with them may not be seen as a touch" : ""
        guard watching else { return "touches were not being watched" + aid }
        guard let t = touchSecondsBefore, t >= 0 else { return "no touch was seen before it" + aid }
        let ago = t < 1 ? "under 1 s" : "\(Int(t)) s"
        if t <= chatClosedTouchWindow { return "a touch began \(ago) before it, so it may be a press on back" + aid }
        return "the last touch began \(ago) before it, so probably not a press on back" + aid
    }

    /// kosmos#8055: the open chat kept across a cold start, as "<hash of the computer's host>\n<agent session>\n<name>\n<seconds
    /// since 1970 when first opened>\n<account key>", so a launch after iOS ended the app reopens it: same computer and
    /// account only, and not long after it was opened. The host is hashed (keptHostKey) so plain app storage never holds it.
    static let openChatKeptKey = "kosmos.openChatKept"
    /// How long after the chat was opened it still reopens: past this the person comes back to the list.
    static let chatReopenWithin: TimeInterval = 12 * 60 * 60
    static func keptHostKey(_ host: String) -> String { owner(of: "kosmos.openChatKept.host\n" + host) }
    static func keptChat(host: String, session: String, name: String, at: Date, owner: String) -> String? {
        guard !host.isEmpty, !session.isEmpty, !owner.isEmpty, ![session, owner].contains(where: { $0.contains("\n") }) else { return nil }
        return [keptHostKey(host), session, name.replacingOccurrences(of: "\n", with: " "), String(Int(at.timeIntervalSince1970)), owner].joined(separator: "\n")
    }
    /// What a launch does with the kept chat: reopen it, or not, with why (for the device log).
    enum ChatReopen: Equatable {
        case reopen(session: String, name: String)
        case not(String)
    }
    /// Only on the computer and account it was kept under, within chatReopenWithin of being opened. Nil when nothing was kept.
    static func chatReopen(kept: String?, hostNow: String?, ownerNow: String?, now: Date) -> ChatReopen? {
        guard let kept, !kept.isEmpty else { return nil }
        let parts = kept.components(separatedBy: "\n")
        guard parts.count == 5, !parts[1].isEmpty, let at = Double(parts[3]) else { return .not("the kept record could not be read") }
        guard let hostNow, !hostNow.isEmpty, let ownerNow, !ownerNow.isEmpty else { return .not("no computer was reached yet") }
        guard parts[4] == ownerNow else { return .not("another account is signed in") }
        guard parts[0] == keptHostKey(hostNow) else { return .not("this launch opened on another computer") }
        let age = now.timeIntervalSince1970 - at
        guard age >= 0 else { return .not("its time is in the future") }
        guard age <= chatReopenWithin else { return .not("it was opened more than \(Int(chatReopenWithin / 3600)) hours ago") }
        return .reopen(session: parts[1], name: parts[2])
    }
    /// What the Agents tab's first look under a client does with the chat kept from before the app started again.
    enum LaunchChat: Equatable {
        case nothing
        /// A notification's chat is still opening: the kept one is dropped, so it does not reopen later by itself.
        case dropKept
        case reopen(session: String, name: String)
    }
    /// `firstLook`: this client's first look (a launch, or a new scene); `startsOnAgents`: the app opens on the Agents tab
    /// (a first visit later, as from Today, never reopens a chat by itself); `chatOpen`: a chat is open now;
    /// `chatOnItsWay`: a notification's or a tap's chat is still to open; `keptName`: an older build's record, which only
    /// said a chat was open. `log` is the device log's line, when there is something to say.
    static func launchChat(firstLook: Bool, startsOnAgents: Bool, chatOpen: Bool, chatOnItsWay: Bool, kept: String?, keptName: String?,
                           hostNow: String?, ownerNow: String?, now: Date) -> (action: LaunchChat, log: String?) {
        guard firstLook, startsOnAgents, !chatOpen else { return (.nothing, nil) }
        if chatOnItsWay { return (.dropKept, kept == nil ? nil : "a notification's chat is opening, so the kept chat was not reopened") }
        switch chatReopen(kept: kept, hostNow: hostNow, ownerNow: ownerNow, now: now) {
        case .reopen(let session, let name)?: return (.reopen(session: session, name: name), "the app started again with a chat open on this computer: reopened")
        case .not(let why)?: return (.nothing, "a chat kept from before the app started again was not reopened: " + why)
        case nil: return (.nothing, (keptName ?? "").isEmpty ? nil : "a chat was open before the app started again, with no computer recorded for it (or kept by an older build): not reopened")
        }
    }
    /// Whether a reopened chat stays, once a list read this run has come in: nil until then; false when that list is another
    /// computer's or does not have its agent (removed while away, an empty list included).
    static func reopenedChatStays(session: String, keptHost: String?, hostNow: String?, listRead: Bool, sessions: [String]) -> Bool? {
        guard listRead else { return nil }
        return hostNow != nil && hostNow == keptHost && sessions.contains(session)
    }

    /// The time a kept record says its chat was first opened, when it is this chat's (same agent, computer and account), so
    /// an open that continues one (a reopen) keeps it.
    static func keptOpenedAt(_ kept: String?, session: String, host: String, owner: String) -> Date? {
        guard let parts = kept?.components(separatedBy: "\n"), parts.count == 5, parts[0] == keptHostKey(host), parts[1] == session,
              parts[4] == owner, let at = Double(parts[3]) else { return nil }
        return Date(timeIntervalSince1970: at)
    }
    /// What the Agents tab finds when it appears with no chat open: the chat it lost while gone (`was`, the open chat's
    /// epoch, with the chats' epoch and last forget now), or one recorded open before the app started again (`keptName`),
    /// or nothing. The open chat wins over the kept name, as it is this launch's.
    static func chatFoundClosed(was: (name: String, epoch: Int)?, epochNow: Int, forgottenWhy: String, forgottenByPerson: Bool,
                                closedAway: Bool = false, keptName: String?) -> (name: String, close: ChatClose)? {
        if let was, closedAway { return (was.name, .poppedAway) }
        if let was {
            return (was.name, .lostWithTab(forgottenSince: epochNow != was.epoch, why: forgottenWhy, byPerson: forgottenByPerson))
        }
        if let keptName, !keptName.isEmpty { return (keptName, .relaunched) }
        return nil
    }

    /// The words under a list that is not being refreshed, when the computer itself is not the reason (that has its own
    /// line): "Checking for updates." while the client is working on it by itself, and "Not updating." in a phase that
    /// needs the person, where nothing is being checked (review 1: such a list now shows under an open chat).
    static func listNotFreshWords(keepsList: Bool) -> String { keepsList ? "Checking for updates." : "Not updating." }

    /// A cause, with the last thing that changed the tabs (the Tasks tab coming or going, the sign-in screen, the lock, the
    /// app coming back) when it came at most 10 s before, so the screen names what redrew it, not only that it was redrawn.
    /// `connection` (kosmos#8055, Josh 12-03): the connection's state at the close, in its own short word ("live", "Kosmos+
    /// not answering"), so the note itself names the state a close happened in. Left out when empty.
    static func chatClosedWhy(_ why: String, lastChange: String?, secondsBefore: Double?, connection: String = "") -> String {
        let state = connection.isEmpty ? "" : "; the connection was: " + connection
        guard let lastChange, !lastChange.isEmpty, let s = secondsBefore, s >= 0, s <= 10 else { return why + state }
        return why + "; just before (\(s < 1 ? "under 1 s" : "\(Int(s)) s")), " + lastChange + state
    }

    /// The words for an account change, by which part reported it and what it said. A deliberate sign-out and one the
    /// page made by itself read the same here: the page does not say which.
    static func accountChangeWhy(source: String, signedOut: Bool, heldBefore: Bool, readBefore: Bool) -> String {
        if signedOut { return source + " ended the sign-in (by you, or by itself)" }
        if heldBefore && !readBefore { return source + " signed in again while the app could not read its own sign-in" }
        if !heldBefore { return source + " signed in" }
        return source + " signed in with a different session"
    }

    // MARK: - Requests

    static func macsRequest(coordinator: URL, session: String) -> URLRequest {
        var r = URLRequest(url: URL(string: "/v1/account/macs", relativeTo: coordinator)!.absoluteURL)
        r.setValue("Bearer \(session)", forHTTPHeaderField: "Authorization")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.httpShouldHandleCookies = false
        return r
    }

    // kosmos#4903: fresh for a Kosmos cloud machine (hosted). Its gate lets a sign-in in with no Allow only when the
    // sign-in is recent, and nobody can press Allow on it; Kosmos+ answers step_up_required when this session is not.
    static func handoffRequest(coordinator: URL, session: String, address: String, fresh: Bool = false) -> URLRequest {
        var r = URLRequest(url: URL(string: "/v1/account/handoff", relativeTo: coordinator)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("Bearer \(session)", forHTTPHeaderField: "Authorization")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: [String: Any] = ["address": address]
        if fresh { body["fresh"] = true }
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        r.httpShouldHandleCookies = false
        return r
    }

    // kosmos#7337: the device key's proof at the gate (relay crates/tunnel/src/gateproof.rs), as gate.html sends it: a
    // nonce this computer issued, signed with the key over its host, the nonce, the token's hash and the key's id.
    struct GateProof: Equatable { let nonce: String; let key: String; let sig: String }

    // Review 3: the gate names the device on the Mac's Allow card from the User-Agent (relay gatev2.rs ua_class), and
    // one holding "iPhone" (or "iPad") reads as "iPhone or iPad"; the system's own (CFNetwork, Darwin) reads as
    // "another browser".
    static let gateUserAgent = "Kosmos (iPhone)"

    static func nonceRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/_kosmos/nonce", relativeTo: mac)!.absoluteURL)
        r.timeoutInterval = 8
        r.setValue(gateUserAgent, forHTTPHeaderField: "User-Agent")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    static func parseNonce(_ data: Data?) -> String? {
        guard let data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let nonce = obj["nonce"] as? String, !nonce.isEmpty else { return nil }
        return nonce
    }

    // gateproof::message: one field per line, the key's id last.
    static func gateMessage(host: String, nonce: String, token: String, keyID: String) -> Data {
        let tokenHash = SignIn.base64url(Data(SHA256.hash(data: Data(token.utf8))))
        return Data(["kosmos-gate-v2", host, nonce, tokenHash, keyID].joined(separator: "\n").utf8)
    }

    // nil when the key cannot sign (the kept key no longer usable); the session is then sent as before, unproven.
    static func gateProof(host: String, nonce: String, token: String, key: SignIn.DeviceKey) -> GateProof? {
        guard let sig = try? key.sign(gateMessage(host: host, nonce: nonce, token: token, keyID: key.id)) else { return nil }
        return GateProof(nonce: nonce, key: SignIn.base64url(key.spki), sig: SignIn.base64url(sig))
    }

    // The gate's own page posts {token} as JSON (and, with a key, the proof beside it). No Origin header is set: the
    // gate's cross-site guard refuses only a foreign one.
    static func sessionRequest(mac: URL, handoffToken: String, proof: GateProof? = nil) -> URLRequest {
        var r = URLRequest(url: URL(string: "/_kosmos/session", relativeTo: mac)!.absoluteURL)
        // kosmos#7197: three tries before "not answering", so each waits 8 s, not the session's 15 s (about 30 s in all).
        r.timeoutInterval = 8
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue(gateUserAgent, forHTTPHeaderField: "User-Agent")
        var body: [String: Any] = ["token": handoffToken]
        if let proof { body["nonce"] = proof.nonce; body["key"] = proof.key; body["sig"] = proof.sig }
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return r
    }

    // Accept JSON, or the gate answers an ended session with its sign-in page at 200 instead of a 401
    // (kosmos-relay gate.rs is_a_script_fetch).
    static func statusRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/status", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    // A Mac's address as the board's origin, only for a single label under the
    // relay domain (the same rule a notification tap obeys).
    static func macURL(address: String, coordinator: URL) -> URL? {
        let host = address.lowercased()
        guard host.unicodeScalars.allSatisfy({ $0.isASCII }),
              PushBridge.isMacHost(host, coordinator: coordinator)
        else { return nil }
        var parts = URLComponents()
        parts.scheme = "https"
        parts.host = host
        parts.path = "/"
        return parts.url
    }

    // MARK: - The account's Macs

    struct Mac: Equatable {
        let name: String
        let address: String
        let usable: Bool
        var connected: Bool = true
        var lastSeen: Double = 0
        // Kosmos+ says this Mac refused this iPhone (`this_device` "denied").
        var refusedThisDevice = false
        // kosmos#9670 slice 3: Kosmos+ says this Mac allowed this iPhone (`this_device` "acked"). Absent means it has not
        // been asked, which is not a no (relay second.rs MacRow.this_device).
        var allowedThisDevice = false
        // kosmos#4903: a Kosmos cloud machine (`hosted`), opened with a fresh handoff.
        var hosted = false
    }

    // `{macs:[{name,address,last_seen,retired_at,remote_off,not_connected,held,refused}]}`.
    // A retired, held, refused or switched-off Mac is listed but not usable.
    static func parseMacs(_ data: Data) -> [Mac]? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["macs"] as? [[String: Any]]
        else { return nil }
        return rows.compactMap { row in
            guard let address = row["address"] as? String, !address.isEmpty else { return nil }
            let name = (row["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? address
            let off = (row["retired_at"] is NSNumber)
                || (row["remote_off"] as? Bool ?? false)
                || (row["held"] as? Bool ?? false)
                || (row["refused"] as? Bool ?? false)
            return Mac(name: name, address: address, usable: !off,
                       // A Mac in the middle of an update (updating_until) is ranked like one not connected.
                       connected: !(row["not_connected"] as? Bool ?? false) && !(row["updating_until"] is NSNumber),
                       lastSeen: (row["last_seen"] as? NSNumber)?.doubleValue ?? 0,
                       refusedThisDevice: (row["this_device"] as? String) == "denied",
                       allowedThisDevice: (row["this_device"] as? String) == "acked",
                       hosted: (row["hosted"] as? Bool) == true)
        }
    }

    // Only Macs whose address the app may open (macURL): one bad row from Kosmos+ never hides a good Mac.
    static func reachableMacs(_ macs: [Mac], coordinator: URL) -> [Mac] {
        macs.filter { macURL(address: $0.address, coordinator: coordinator) != nil }
    }

    // The Mac remembered from last time while it is usable and connected; else a connected usable one, most
    // recently seen first; else the remembered or most recently seen usable one. A Mac that refused this iPhone is
    // picked only when there is no other.
    // kosmos#7266: a Mac the person chose in the switcher wins while it is usable, connected or not (choosing one that
    // is offline shows its own "not answering" screen, which names it).
    static func pickMac(_ macs: [Mac], remembered: String?, chosen: String? = nil) -> Mac? {
        let all = macs.filter(\.usable).sorted { ($0.lastSeen, $1.address) > ($1.lastSeen, $0.address) }
        if let c = chosen, let m = all.first(where: { $0.address == c }) { return m }
        let open = all.filter { !$0.refusedThisDevice }
        let usable = open.isEmpty ? all : open
        if let r = remembered, let m = usable.first(where: { $0.address == r && $0.connected }) { return m }
        if let m = usable.first(where: { $0.connected }) { return m }
        if let r = remembered, let m = usable.first(where: { $0.address == r }) { return m }
        return usable.first
    }

    // MARK: - Allowing this iPhone on each computer (kosmos#9670)

    // Josh 12-01 20:06: one screen lists every computer on the account, and the phone asks them one by one: a spinner on
    // the one being asked, a check mark as each allows, an offline one skipped and never blocking. Each computer keeps
    // its own list of allowed devices (relay crates/tunnel/src/devices.rs), so an Allow on one does not let the phone
    // into another; asking one at a time is what puts the request on one screen at a time.
    enum AllowState: Equatable {
        case waiting        // not asked yet
        case asking         // its gate is being knocked on now
        case allowed
        case offline        // not connected (or updating) when its turn came: never asked, never blocks
        case notAnswering   // stopped answering while it was asked
        case skipped        // the person skipped it
        case saidNo
        // kosmos#9670 item 6: a cloud computer refused this sign-in in a way only a fresh sign-in on this iPhone cures (a
        // step-up, or no key it allowed: BoardClient.Phase.signInAgain / signInHere). Asking again cannot help.
        case signInAgain

        // Settled rows are never asked again on this screen; Settings can ask them later.
        var settled: Bool { self != .waiting && self != .asking }
        // Online or not, a row that can be asked from Settings later.
        var askLater: Bool { self == .offline || self == .notAnswering || self == .skipped }
    }

    struct AllowRow: Equatable {
        let name: String
        let address: String
        var state: AllowState
    }

    // The rows, in the order they are asked: the computer used last first, then connected ones before offline ones, then
    // by name (then address, so two of one name keep their order). One that refused this iPhone before is asked last: it
    // may say yes now, but it should not hold up the others. Offline ones are marked at once.
    static func allowRows(_ macs: [Mac], remembered: String?) -> [AllowRow] {
        macs.filter(\.usable)
            .sorted { a, b in
                func rank(_ m: Mac) -> Int { (m.address == remembered ? 0 : 4) + (m.refusedThisDevice ? 8 : 0) + (m.connected ? 0 : 1) }
                return (rank(a), a.name.lowercased(), a.address) < (rank(b), b.name.lowercased(), b.address)
            }
            .map { AllowRow(name: $0.name, address: $0.address, state: $0.connected ? .waiting : .offline) }
    }

    // The row to ask next, or nil when every row is settled. Only one row is ever asked at a time.
    static func nextToAsk(_ rows: [AllowRow]) -> Int? {
        if rows.contains(where: { $0.state == .asking }) { return nil }
        return rows.firstIndex { $0.state == .waiting }
    }

    // A row's answer. Only the row being asked (or, for a skip, a row not yet settled) moves; anything else is a late
    // answer for a row already settled, and is dropped, so a slow "allowed" never turns a skipped row into a check mark
    // the person did not wait for. An allow is the exception: a computer that allowed did allow, whenever it arrives.
    static func settle(_ rows: [AllowRow], address: String, as state: AllowState) -> [AllowRow] {
        rows.map { row in
            guard row.address == address else { return row }
            var r = row
            switch state {
            case .asking: if row.state == .waiting { r.state = .asking }
            case .allowed: r.state = .allowed
            case .skipped: if !row.state.settled { r.state = .skipped }
            case .waiting: break
            default: if row.state == .asking { r.state = state }
            }
            return r
        }
    }

    // The words for the Allow step on the phone (the shared look on kosmos#9670, comment 7332824265).
    static let allowTitle = "Allow this iPhone"
    static let allowLine = "Each computer asks once. Press Allow on it if it shows this code."
    static let allowNoneLine = "None of your computers has allowed this iPhone yet. You can ask them again later in Settings, Kosmos+."
    static func allowWord(_ state: AllowState) -> String {
        switch state {
        case .waiting: return "Waiting"
        case .asking: return "Asking now"
        case .allowed: return "Allowed"
        case .offline: return "Offline, ask later"
        case .notAnswering: return "Not answering, ask later"
        case .skipped: return "Skipped"
        case .saidNo: return "Said no"
        case .signInAgain: return "Sign in again to use it"
        }
    }
    static func allowAskingLine(_ name: String) -> String { "Press Allow on \(name)." }

    // Every row is settled: the screen has nothing left to ask.
    static func allowDone(_ rows: [AllowRow]) -> Bool { rows.allSatisfy(\.state.settled) }

    // Which computer the phone opens when the screen ends: the one used last if it allowed, else the first that allowed
    // in the screen's order. nil when none allowed.
    static func allowOpens(_ rows: [AllowRow], remembered: String?) -> String? {
        if let r = remembered, rows.contains(where: { $0.address == r && $0.state == .allowed }) { return r }
        return rows.first { $0.state == .allowed }?.address
    }

    // kosmos#9670 slice 3: Settings, Kosmos+ lists every computer on the account and whether it has allowed this iPhone,
    // with Ask on one that has not (the sign-in list's "ask them again later in Settings, Kosmos+"). Kosmos+'s own answer
    // is where a row starts. A row asked since shows that ask's state until the next ask or sign-in list, except an
    // offline one, which is always read live. An allow from either side wins: a computer that allowed did allow. `in` is
    // the computer the app is let in to now, which did allow, whatever Kosmos+ recorded (review iteration 5). By name,
    // so a row does not move while it is asked.
    static func settingsAllowRows(_ macs: [Mac], asked: [AllowRow], in shown: String? = nil) -> [AllowRow] {
        macs.filter(\.usable)
            .sorted { ($0.name.lowercased(), $0.address) < ($1.name.lowercased(), $1.address) }
            .map { m in
                let known: AllowState = m.allowedThisDevice || m.address == shown ? .allowed : m.refusedThisDevice ? .saidNo : m.connected ? .waiting : .offline
                guard known != .allowed, let ask = asked.first(where: { $0.address == m.address }), ask.state != .offline else {
                    return AllowRow(name: m.name, address: m.address, state: known)
                }
                return AllowRow(name: m.name, address: m.address, state: ask.state)
            }
    }

    // Settings offers Ask on a computer that is there to ask and has not allowed: never one offline, one already allowed,
    // or while another is being asked (one at a time, as on the sign-in screen). A no can be asked again from here: the
    // person chose to.
    static func settingsCanAsk(_ row: AllowRow, in rows: [AllowRow]) -> Bool {
        guard !rows.contains(where: { $0.state == .asking }) else { return false }
        switch row.state {
        case .waiting, .notAnswering, .skipped, .saidNo: return true
        case .asking, .allowed, .offline, .signInAgain: return false
        }
    }

    // A row's words in Settings. Not asked is not a no, so it never reads as one.
    static func settingsAllowWord(_ state: AllowState) -> String {
        switch state {
        case .waiting, .skipped: return "Not allowed yet"
        case .asking: return "Asking now"
        case .allowed: return "Allowed"
        case .offline: return "Offline"
        case .notAnswering: return "Not answering"
        case .saidNo: return "Said no"
        case .signInAgain: return "Sign in again to use it"
        }
    }
    static let settingsAllowFooter = "Each computer decides for itself whether this iPhone may reach it. Ask shows the request on that computer: press Allow there if it shows the same code."

    // MARK: - The switcher (kosmos#7266)

    struct SwitcherRow: Equatable {
        let name: String
        let address: String
        let online: Bool
        let shown: Bool
        // kosmos#7416 slice 2: when an offline computer was last heard from ("8:12 PM", Board.heardWhen), else nil.
        var seen: String? = nil
        // Mona Lisa (#7416 card): "Not answering since 8:12 PM" where it said Offline; with no time, "Not answering" (as
        // her board note drops only the time it does not have), so one list never mixes Offline and Not answering.
        var status: String { online ? "Online" : seen.map { "Not answering since \($0)" } ?? "Not answering" }
    }

    // The computers the switcher lists: the usable ones, by name (then address, so two of one name keep their order),
    // the shown one marked. A retired, held, refused or switched-off Mac is not listed: it cannot be opened.
    // kosmos#7416 review 2: `heard` is the app's own last good read of each Mac (BoardClient.heardFrom), so a row says
    // the same time as the not-answering screen (Board.lastHeard), and a Mac the app read in the last 15 s is online
    // whatever the list said when it was read.
    static func switcherRows(_ macs: [Mac], shown: String?, heard: [String: Date] = [:], now: Date = Date(),
                             calendar: Calendar = .current, locale: Locale = .current) -> [SwitcherRow] {
        macs.filter(\.usable)
            .sorted { ($0.name.lowercased(), $0.address) < ($1.name.lowercased(), $1.address) }
            .map { mac in
                let read = heard[mac.address.lowercased()]
                let online = mac.connected || (read.map { now.timeIntervalSince($0) < 15 } ?? false)
                return SwitcherRow(name: mac.name, address: mac.address, online: online, shown: mac.address == shown,
                                   seen: online ? nil : heardWhen(lastHeard(listed: mac.lastSeen, heard: read, now: now),
                                                                        now: now, calendar: calendar, locale: locale)?.words)
            }
    }

    // kosmos#4903: Kosmos+ refused a fresh handoff because this session did not sign in recently enough.
    static func isStepUpRequired(_ data: Data?) -> Bool {
        guard let data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return (obj["code"] as? String) == "step_up_required"
    }

    static func parseHandoffToken(_ data: Data) -> String? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let token = obj["token"] as? String, !token.isEmpty
        else { return nil }
        return token
    }

    // MARK: - The Mac's answer to the session request

    enum SessionAnswer: Equatable {
        case admitted
        // The Mac is showing Allow; ask again in 3 s. `code` is the match code it shows.
        case pending(code: String?)
        case denied
        // A slow network cut the request short while waiting; ask again.
        case retry
        // kosmos#7337: 409 retry. The nonce was spent, or a hosted box has just allowed this key: sign again, at once.
        case resign
        // kosmos#7337: 503 retry: counted as a session that got no answer.
        case busy
        // Review 3: a 403 with paused or keep, or a 429: the computer is not taking new sign-ins now (a certificate warning
        // unread, sign-ins it cannot check, too many waiting). Nothing is wrong with this sign-in; the gate page stops,
        // shows `because` and keeps the token, and so does the app (no fresh handoffs).
        case held(because: String?)
        case refused(because: String?)
    }

    // Review 3: the gate's `because` as a sentence on the phone (a capital and a stop).
    static func gateSentence(_ s: String) -> String {
        guard let first = s.first else { return s }
        let capital = first.uppercased() + s.dropFirst()
        return ".!?".contains(capital.last!) ? capital : capital + "."
    }

    // The gate page's own rules (kosmos-relay crates/tunnel/src/gate.html).
    static func classifySession(status: Int, body: Data?, waiting: Bool) -> SessionAnswer {
        if (200...299).contains(status) { return .admitted }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if status == 403, obj?["denied"] as? Bool == true { return .denied }
        if status == 403, obj?["pending"] as? Bool == true {
            let code = (obj?["code"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            return .pending(code: code)
        }
        if waiting && status == 400 { return .retry }
        if status == 409, obj?["retry"] as? Bool == true { return .resign }
        // kosmos#7337: a gate too busy to take the sign-in now (503 retry): the gate page's miss, never a new handoff.
        if status == 503, obj?["retry"] as? Bool == true { return .busy }
        if (status == 403 && (obj?["paused"] as? Bool == true || obj?["keep"] as? Bool == true)) || status == 429 {
            return .held(because: (obj?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 })
        }
        return .refused(because: obj?["because"] as? String)
    }

    // The Mac's session ended: a 401, or the gate's sign-in page (HTML) where the board's JSON should be. A 2xx JSON
    // body that is not the list (a board still starting) is not an ended session, only a missed refresh.
    static func sessionEnded(status: Int, contentType: String?) -> Bool {
        if status == 401 { return true }
        return (200...299).contains(status) && (contentType?.lowercased().contains("text/html") ?? false)
    }

    // MARK: - The Mac's session, kept between launches

    // The Mac last admitted, by address (UserDefaults; not a secret). A sign-out clears it.
    static let rememberedMacKey = "nativeBoardMac"

    // The gate's session cookie (kosmos-relay crates/tunnel/src/gate.rs COOKIE_NAME).
    static let macCookieName = "__Host-kosmos_tunnel_session"

    // Kept in the Keychain so a launch reuses the Mac's session instead of opening a new one each time (the gate keeps
    // at most 16 per device, dropping the least recently used, and this app shares its device with the board's web tabs). `owner` is a
    // fingerprint of the Kosmos+ session it was opened under, never the session itself.
    struct SavedMacSession: Codable, Equatable {
        let name: String
        let address: String
        let cookie: String
        let owner: String
    }

    static func owner(of session: String) -> String {
        SHA256.hash(data: Data(session.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static func encode(_ saved: SavedMacSession) -> String? {
        (try? JSONEncoder().encode(saved)).flatMap { String(data: $0, encoding: .utf8) }
    }

    // The saved session, only while it belongs to the Kosmos+ session signed in now and names a Mac under the relay.
    /// kosmos#8959 slice B1b: the kept Mac session moved to a renewed Kosmos+ session of the SAME account (a second step
    /// set up on the account screen hands back a fresh one). Only one kept under `old` moves; anything else is nil.
    static func rekeyed(_ stored: String?, from old: String, to fresh: String) -> String? {
        guard let stored, !fresh.isEmpty, old != fresh,
              let saved = try? JSONDecoder().decode(SavedMacSession.self, from: Data(stored.utf8)),
              saved.owner == owner(of: old) else { return nil }
        return encode(SavedMacSession(name: saved.name, address: saved.address, cookie: saved.cookie, owner: owner(of: fresh)))
    }

    static func usableSaved(_ stored: String?, session: String?, coordinator: URL) -> SavedMacSession? {
        guard let stored, let session,
              let saved = try? JSONDecoder().decode(SavedMacSession.self, from: Data(stored.utf8)),
              saved.owner == owner(of: session), !saved.cookie.isEmpty,
              macURL(address: saved.address, coordinator: coordinator) != nil
        else { return nil }
        return saved
    }

    // MARK: - The agents

    struct Agent: Equatable, Identifiable {
        let session: String
        let name: String
        let role: String?
        let state: String
        let task: String?   // not shown in the Agents list; kept for the Today screen ("who is working on what")
        let needsYou: Bool
        var awaitingApproval = false
        var reportedByAgent = false
        var askingQuestion = false   // kosmos#11183: on Claude Code's own question form, a Question as reportedByAgent
        var running = true
        var crashLooping = false
        var reconnecting = false
        var needsTrust = false
        var jobRunningUnseen = false
        var restartTimedOut = false
        // kosmos#7341: a restart that failed (disruption.failed), which the board draws as stopped.
        var restartFailed = false
        var hasAvatar = false
        var avatarVer = ""
        // #7004: the card's word and tone as the Mac sends them ready-made (cardWord, cardTone). nil from a Mac that
        // predates them, and then the phone's own table below decides.
        var macWord: String? = nil
        var macTone: Tone? = nil
        // kosmos#7030: why Today shows the agent (needsReason, engine/cardlabel.js reasonOf) and the project its wait
        // names (stateProjectName), ready-made; nil from a Mac older than that, and then Today words it generally. When
        // the wait began (waitingSince, the agent's own report), for Today's order and age; nil when nobody knows.
        var needsReason: String? = nil
        var stateProjectName: String? = nil
        var waitingSince: Date? = nil
        // kosmos#7080: the project the agent's work is attributed to (the card's stateProject), nil when unattributed.
        // The room's working line reads it, as the board's paintRoomBusy does.
        var stateProject: String? = nil
        // kosmos#7120: how full the agent's context is (the board's pctOf(a.context)), nil when not known (a stopped
        // agent carries none), and whether it is over its ceiling (context.overCeiling, the board's "Full").
        var contextPercent: Double? = nil
        var contextFull = false
        // kosmos#7354: the agent's replies the person has not read (dmUnread, server.js withDmUnread), and whether it is
        // the guide, which the Mac's waiting total leaves out of the DM count.
        var dmUnread = 0
        var isGuide = false
        // kosmos#8024: opening this chat has a needs-you to acknowledge (server.js openAckDue).
        var openAckDue = false
        // kosmos#7421: what the desktop's orders read (web/index.html sortAgents): when the person last talked to it, when
        // it was last active, when it was made, and the model it shows; nil when the row does not say.
        var lastTalkedAt: Date? = nil
        var lastActiveAt: Date? = nil
        var createdAt: Date? = nil
        var model: String? = nil
        // The role the person picked on the agent's profile (profile.role), which the desktop's roleLine names before the
        // line parsed from its instructions; and whether its messages are stuck (deliveryStall, #7212), which the
        // desktop's Needs you first ranks with the agents that need the person.
        var profileRole: String? = nil
        var deliveryStall = false
        // kosmos#7488: the desktop's boardCanSeeIt (a live session that is ours, not stopped). /api/status also lists an
        // agent whose folder or job exists with no session yet; a just-made agent is that first.
        var boardSeesIt = false
        // kosmos#8955: what it said it is part way through (/api/status commitments), for the restart dialog's cost line.
        var commitments: Commitments? = nil
        // kosmos#11485: the person muted this agent's notifications (the row's notify, sent only when "muted"). An older
        // Mac sends none, and then it is not muted.
        var muted = false
        var id: String { session }
    }

    // kosmos#7354 (Josh 10-27, Mona Lisa's design): the red count on an agent's avatar: one when it needs the person, plus
    // its unread replies; nothing for the guide, which the Mac leaves out of both. This is the Mac's waitingTotal (engine/status.js) agent by
    // agent, so the rows add up to the Mac's number less the tasks held for the person (kosmos#9745: rooms' unread is no
    // longer in it; the Projects tab shows that).
    // kosmos#11766: `open` is the agent whose chat is on screen (BoardClient.chatOnScreen). Its replies are being read, so they
    // are not counted; a needs-you still is.
    static func noticeCount(_ a: Agent, open: String?) -> Int {
        a.isGuide ? 0 : (a.needsYou ? 1 : 0) + (a.session == open ? 0 : max(0, a.dmUnread))   // the Mac counts nothing of the guide's (server.js countAgents)
    }
    static func noticeCount(_ a: Agent) -> Int { noticeCount(a, open: nil) }
    // The count to VoiceOver, which does not see the badge (Mona Lisa, #7342: "Dana, Working, 3 notifications").
    static func noticeWords(_ n: Int) -> String? { n > 0 ? (n == 1 ? "1 notification" : "\(n) notifications") : nil }
    // kosmos#7342 (Mona Lisa): the row's bubble shows the number in full to 99, then "99+" ("9+" hid exactly what Josh
    // was looking for); nothing at 0.
    static func noticeBubbleText(_ n: Int) -> String? { n <= 0 ? nil : (n <= 99 ? String(n) : "99+") }
    // kosmos#7342: the Agents tab's badge is the rows' own counts added up, so the bubbles always explain it. The Mac's
    // waiting total also counted unread project-room posts until kosmos#9745 (and still counts tasks held for the
    // person), which this list cannot show; counted here they could never be found on it (Josh: "292" with no row
    // saying whose). nil (the person turned the count off) is none.
    // Review 1: none while the list is shown as not updating, since its rows then show no bubbles either.
    static func agentsTabBadge(waiting: Int?, agents: [Agent], stale: Bool = false, open: String? = nil) -> Int {
        guard waiting != nil, !stale else { return 0 }
        return agents.reduce(0) { $0 + noticeCount($1, open: open) }
    }

    // kosmos#7354: POST /api/agent/<name>/seen, the person has this agent's DM open (server.js dmSeen, the board's
    // own read cursor); its unread replies stop counting. nil for a name the board would refuse.
    static func dmSeenRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/seen", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }

    // kosmos#7575 (follow-up to #7420): the chat's own report of being shifted sideways, sent to the person's board once
    // per chat open so an agent on that Mac can find the cause (server.js /api/phone/chat-shift, engine/chatshifts.js).
    // Numbers, versions and row-kind words only: never message text, an agent's name or an address.
    struct ChatShiftReport: Equatable {
        static let kinds = ["message", "reactions", "file", "choice", "working", "day", "other"]
        var shifts = 0
        var largest: Double = 0
        var whileDragging = false
        // At the largest shift: the list's width, the widest the content was, the keyboard, and the rows on screen.
        var listWidth: Double = 0
        var contentWidth: Double = 0
        var keyboardUp = false
        var rows: [String: Int] = [:]

        // A new shift is counted; a shift growing (isNew false) is not counted again. Only a new largest offset takes the
        // snapshot (list width, content width, keyboard up, rows on screen), so the rows are walked rarely.
        mutating func add(offset: Double, isNew: Bool, dragging: Bool,
                          snapshot: () -> (Double, Double, Bool, [String: Int])) {
            if !isNew && shifts == 0 { return }   // review 2: a shift that began before this count is not this count's
            if isNew { shifts += 1 }
            if dragging { whileDragging = true }
            guard abs(offset) > largest else { return }
            largest = abs(offset)
            (listWidth, contentWidth, keyboardUp, rows) = snapshot()
        }

        // countSeconds: how long this count ran (from the last report or the chat's first count), not time on screen.
        func body(app: String, ios: String, model: String, countSeconds: Double) -> [String: Any] {
            ["app": app, "ios": ios, "model": model, "shifts": shifts, "largest": largest, "whileDragging": whileDragging,
             "listWidth": listWidth, "contentWidth": contentWidth, "keyboardUp": keyboardUp, "countSeconds": countSeconds,
             "rows": rows]
        }
    }

    // kosmos#7575 review 3: one sideways reading, decided. shifted: a shift is in place now; wasShifted: one was in place
    // when the lock last left its window; resumed: this is the first reading since it came back. A shift still in place
    // across a window move is the same shift (not counted again); one that grows past its peak reports its new size.
    enum ShiftEvent: Equatable { case none, new, grew }
    static func sideShiftStep(x: Double, shifted: Bool, wasShifted: Bool, resumed: Bool, peak: Double)
        -> (shifted: Bool, peak: Double, event: ShiftEvent) {
        guard abs(x) > 0.5 else { return (false, 0, .none) }
        // Review 4: still in place after the move whatever its size now (rotation, a safe area): the same shift, grown or not.
        if !shifted, resumed, wasShifted, peak > 0 { return abs(x) > peak + 0.5 ? (true, abs(x), .grew) : (true, peak, .none) }
        if shifted { return abs(x) > peak + 0.5 ? (true, abs(x), .grew) : (true, peak, .none) }
        return (true, abs(x), .new)
    }

    // kosmos#7645: the chat's id anchor (ChatView.positionId) as the record names it; never a message's id.
    static func anchorKind(_ id: String?) -> String { id == nil ? "none" : id == "end" ? "end" : id == "top" ? "top" : "a message" }
    // kosmos#7957: a room whose keyboard hold has placed the list by id and then drew no post is opened again at its newest. Only
    // on the room on screen with posts to show, never in a search or under a person's scroll; twice at most until posts draw again.
    static let roomBlankLook: Double = 1.0
    // kosmos#9644 review 1: the look after a room's posts first arrive waits past the opening retries (they run to 2.3 s,
    // RoomView.endRetries), so an open still settling is not rebuilt; well before the 10 s give-up (blankRingGivesUp).
    static let roomArrivalLook: Double = 2.5
    // kosmos#9644 (a bounded stopgap, the cause is not established): after the person's own post the room keeps to the
    // newest until the room has reached the newest once, or they scroll, for at most this long, and never off screen, in a
    // search or in the archive. Reaching the newest is the room's to notice (RoomView clears its record of the send).
    static let ownSendWindow: Double = 20
    static func ownSendPullsToEnd(sinceSend: Double?, scrolledSince: Bool, visible: Bool, searching: Bool, archive: Bool) -> Bool {
        guard let s = sinceSend else { return false }
        return s >= 0 && s < ownSendWindow && !scrolledSince && visible && !searching && !archive
    }
    static func roomBlankRebuilds(visible: Bool, searching: Bool, scrolling: Bool, drawn: Int, posts: Int, rebuilds: Int) -> Bool {
        visible && !searching && !scrolling && drawn == 0 && posts > 0 && rebuilds < 2
    }
    // kosmos#7645: a keyboard put-back lets the anchor go when it holds a reader's place (a message, or "top"); "end", the
    // keep on the newest message, stays.
    static func letGoAfterPutBack(_ id: String?) -> Bool { id != nil && id != "end" }
    // kosmos#7645: a page landing above is kept by scrolling to the row that was topmost, where no id anchor keeps it: always
    // without the id anchor (iOS 16), and with it only while a put-back has let it go and no row is named yet.
    static func keepPageByScroll(idAnchor: Bool, letGo: Bool, anchor: String?) -> Bool { !idAnchor || (letGo && anchor == nil) }
    // kosmos#7645: where the keyboard hold puts the offset: the offset at will-show plus how far the reader's row moved in the
    // content, never past either end of what can be scrolled to (from minus the top inset to the content's end at the bottom).
    static func holdTarget(offset: Double, content: Double, keptContent: Double, insetTop: Double, insetBottom: Double,
                           contentHeight: Double, viewHeight: Double) -> Double {
        let top = -insetTop, end = max(top, contentHeight + insetBottom - viewHeight)
        return min(max(offset + (content - keptContent), top), end)
    }
    // kosmos#7420 (12-01): for a blank capture, the newest message rows' heights as last recorded, oldest first, or that none was
    // recorded since this list began. A record, which decides nothing. kept false: nothing records heights (below iOS 26, or the
    // keyboard hold's Debug control).
    static func newestHeights(_ ids: [String], heights: [String: Double], kept: Bool = true) -> String {
        guard kept else { return "newest rows: heights not recorded (keyboard hold off)" }
        guard !ids.isEmpty else { return "newest rows: none" }
        let each = ids.map { id -> String in
            guard let h = heights[id], h.isFinite else { return "no height recorded" }
            return "\(Int(max(-1e15, min(1e15, h)))) pt"
        }
        return "newest rows, height as last recorded (oldest first): " + each.joined(separator: ", ")
    }
    // kosmos#9002 (Josh's Duo, 12-21 18:02): where the chat's column went when its list is short. The column's height,
    // the window and its safe area, whether two panes show, the column split into what is above the list, the list and
    // the composer stack below it (not the band under the home indicator), and what is left over (the column less those
    // three, as printed; what it reads on a normal layout is not yet measured). A record, which decides nothing; a
    // number that is not finite reads "?".
    static func columnLine(column: Double, window: (w: Double, h: Double),
                           safe: (top: Double, bottom: Double), twoPanes: Bool, above: Double, list: Double, strip: Double) -> String {
        func r(_ v: Double) -> Double { v.isFinite ? max(-1e15, min(1e15, v)).rounded() : .nan }
        func n(_ v: Double) -> String { v.isFinite ? String(Int(r(v))) : "?" }
        return "column \(n(column)) in window \(n(window.w))x\(n(window.h)) "
            + "(safe area \(n(safe.top))/\(n(safe.bottom))), two panes \(twoPanes): "
            + "above the list \(n(above)), list \(n(list)), box strip \(n(strip)), left over \(n(r(column) - r(above) - r(list) - r(strip)))"
    }
    // The ids newestHeights reads: the last three message rows, day lines left out.
    static func newestRowIds(_ items: [ChatItem], count: Int = 3) -> [String] {
        Array(items.filter { if case .row = $0.kind { return true } else { return false } }.suffix(count).map(\.id))
    }

    // kosmos#7420 (Josh's phone, build 43): "rows said to appear" is SwiftUI's word, and an earlier capture had rows appear on a
    // black list, so a report could not tell a rebuild that recovered from one that stayed blank. This says where the drawn rows
    // sit in the content against what the screen shows, as numbers: a record, which decides nothing. nil readings or a nil
    // screen say so: on iOS below 26 no row reads its place.
    static func rowsAgainstScreen(_ rows: [Double], showing: (top: Double, bottom: Double)?, ends: [Double] = []) -> String {
        // Clamped: Int() traps on a finite value past its range too, and this runs when the scroll is already suspected broken.
        func n(_ x: Double) -> Int { Int(max(-1e15, min(1e15, x))) }
        let finite = rows.filter(\.isFinite)
        guard let low = finite.min(), let high = finite.max() else { return "no row read its place" }
        guard let s = showing, s.top.isFinite, s.bottom.isFinite else { return "row tops \(n(low)) to \(n(high)), screen unread" }
        let line = "row tops \(n(low)) to \(n(high)), screen shows \(n(s.top)) to \(n(s.bottom))"
        // kosmos#7420: tops alone could not say whether a tall last row reached the screen, which is the question after a rebuild.
        guard ends.count == rows.count, !ends.isEmpty else { return line }
        let reaching = zip(rows, ends).filter { $0.0.isFinite && $0.1.isFinite && $0.0 < s.bottom && $0.1 > s.top }.count
        return line + ", \(reaching) reach the screen"
    }
    // kosmos#7654: the tops of the rows whose reading agrees with where the list is: a row at `top` on the screen should sit at
    // offset + (top - bandTop) in the content, where offset is the scroll's plus its top inset. A settled list agrees exactly; 30 pt is
    // for a list still moving. CI's stale reading six rows away got through a slack of a screenful.
    static let readingSlack = 30.0
    static func readingsHere(_ rows: [String: (top: Double, content: Double)], offset: Double, bandTop: Double, slack: Double) -> [String: Double] {
        rows.filter { abs($0.value.content - (offset + $0.value.top - bandTop)) <= max(slack, 0) }.mapValues(\.top)
    }
    // kosmos#7690: how far to add to the rows' tops to read them from before a jump: the distance from where the list was, if the jump
    // landed within `within` seconds and the list is still within `settle` of where it landed; otherwise 0.
    static func jumpBack(from: Double, to: Double, now: Double, age: Double, within: Double, settle: Double) -> Double {
        age >= 0 && age <= within && abs(now - to) <= settle ? now - from : 0
    }
    // kosmos#7654: a move further than the whole view: the row's reading cannot be trusted. A view with no height trusts nothing.
    static func holdReadingFar(moved: Double, showing: Double) -> Bool { abs(moved) > max(showing, 0) }
    // kosmos#7609: where a row's top sits in the band that shows, as a share from its top (0) to its bottom (1), held to that
    // range; an empty band is 0.
    static func bandFraction(_ y: Double, bandTop: Double, bandBottom: Double) -> Double {
        bandBottom > bandTop ? min(1, max(0, (y - bandTop) / (bandBottom - bandTop))) : 0
    }
    // kosmos#7609: the offset that moves a row by `moved` points on the screen, never past either end of what can be scrolled
    // to (the same ends as holdTarget).
    static func settleOffset(offset: Double, moved: Double, insetTop: Double, insetBottom: Double, contentHeight: Double,
                             viewHeight: Double) -> Double {
        let top = -insetTop, end = max(top, contentHeight + insetBottom - viewHeight)
        return min(max(offset + moved, top), end)
    }
    // kosmos#7645: the reader's row when the keyboard starts to show: the highest drawn row whose top is between the top of what
    // shows and its bottom (window points, with half a point of rounding at the top). With none (one long message fills the
    // screen), the row the reader is inside: the lowest whose top is above what shows. Rows laid out below the screen never count.
    static func readerRow(_ tops: [String: Double], below top: Double, above bottom: Double) -> (id: String, top: Double)? {
        let order: ((key: String, value: Double), (key: String, value: Double)) -> Bool = { $0.value < $1.value || ($0.value == $1.value && $0.key < $1.key) }
        if let r = tops.filter({ $0.value >= top - 0.5 && $0.value < bottom }).min(by: order) { return (r.key, r.value) }
        return tops.filter({ $0.value < top - 0.5 }).max(by: order).map { ($0.key, $0.value) }
    }
    // kosmos#7645: the reader's row for the keyboard hold, read `back` points before a jump (#7690). When that read-back
    // leaves no row to hold (every row then sits below the screen), the rows are read where they are now and the jump is
    // not undone: a held place, rather than none. `fellBack` says which.
    static func holdRow(_ tops: [String: Double], back: Double, below top: Double, above bottom: Double)
        -> (row: (id: String, top: Double)?, back: Double, fellBack: Bool) {
        if let r = readerRow(tops.mapValues { $0 + back }, below: top, above: bottom) { return (r, back, false) }
        if back != 0, let r = readerRow(tops, below: top, above: bottom) { return (r, 0, true) }
        return (nil, back, false)
    }
    // kosmos#7420: where a chat's scroll sits against its content, in UIKit's points. top: the offset at the top (minus the
    // top inset); end: the offset with the content's end at the bottom of the view (never above top). More than a point
    // outside either is "past the end" or "before the top"; otherwise "within".
    static func scrollPlace(offset: Double, content: Double, view: Double, insetTop: Double, insetBottom: Double)
        -> (place: String, top: Double, end: Double) {
        let top = -insetTop, end = max(top, content + insetBottom - view)
        if offset > end + 1 { return ("past the end", top, end) }
        if offset < top - 1 { return ("before the top", top, end) }
        return ("within", top, end)
    }
    // kosmos#7420: what an empty list's recovery does. The first in a chat (the one reported) with the scroll outside its
    // content puts it back at its end and goes to the newest, unless a finger is on it. A later one (later: true)
    // acts only on a scroll past the content's end (the case the evidence points at; before the top may be a bounce), and
    // never while the person scrolls. An unread place (no scroll view) is treated as within. The first one's "before the
    // top" arm needs a list the chat's check let past its top marker (one whose end never showed).
    // kosmos#7420 (build 24, 10-31): a list empty WITHIN its content while the reader is at the newest message (atNewest) is
    // rebuilt (.rebuild): the scroll is where the newest messages are and none is drawn there, so moving the scroll cannot
    // help (the one try moved it and the list stayed empty), but a new list opened at its end can. Never while the person
    // scrolls. For a reader higher up see emptyRecovery's own note below.
    enum EmptyRecovery: Equatable { case none, newest, backInsideThenNewest, rebuild }
    // kosmos#7688 (1): the rebuild's timing, in one place, because its parts only work together. A rebuilt list gets one
    // check after rebuildGrace + rebuildCheckBump (diagTick), and diagCheck reads at each of diagCheckWaits after it; a second
    // rebuild needs rebuildSpacing since the first. If the earliest read came before the spacing, that read would be
    // refused as "not rebuilt again" (only a trace line says so), leaving the later reads to catch it. The check is on
    // the earliest read to stay on the safe side (rebuildTimingHolds is false then; LogicTests checks it).
    static let rebuildGrace: Double = 1.5
    static let rebuildCheckBump: Double = 0.3
    static let rebuildSpacing: Double = 2
    static let diagCheckWaits: [Double] = [0.5, 1.5]
    static var rebuildTimingHolds: Bool { rebuildGrace + rebuildCheckBump + (diagCheckWaits.min() ?? 0) >= rebuildSpacing }
    // kosmos#7420 (Josh 11-05 12:57): no end has shown this long after the messages arrived (or a rebuild). A flag saying the end is
    // showing means nothing then, and neither does a top marker.
    static let endNeverShownAfter: Double = 2
    static let endNeverShownCheck: Double = endNeverShownAfter + 0.2   // a check that runs once that has passed
    static func endNeverShown(endSeen: Bool, messagesFor: Double?) -> Bool {
        !endSeen && (messagesFor ?? 0) > endNeverShownAfter
    }
    // Whether a settled look that found nothing drawn acts. Otherwise a list that drew, with its end gone (a showing end can be
    // holding a pending bubble).
    static func settledBlankActs(endVisible: Bool, endSeen: Bool, everDrew: Bool, messagesFor: Double?) -> Bool {
        endNeverShown(endSeen: endSeen, messagesFor: messagesFor) || (!endVisible && (endSeen || everDrew))
    }

    // kosmos#8053 (Josh 11-05 12:57): what a person sees while a list with messages shows none. It reads the state and writes none, so
    // the checks and rebuilds above cannot tell it is there. A normal open drew within 0.8 s in the captures of 11-05; it ends in words,
    // since a ring that never stops is the same blank with an animation on it.
    enum BlankRing: Equatable { case none, ring, failed }
    static let blankRingAfter: Double = 1
    static let blankRingGivesUp: Double = 10
    static let blankRingWords = "Loading the conversation\u{2026}"
    static let blankRingFailed = "The conversation did not load."
    static func blankRing(blankFor: Double) -> BlankRing {
        blankFor >= blankRingGivesUp ? .failed : blankFor >= blankRingAfter ? .ring : .none
    }
    // kosmos#9955 (Josh 12-04, landscape: "list 814x0, keyboard 309"): the keyboard can leave a list under 1 pt, showing no
    // row; squeezedByKeyboard, below, says so. keyboardCover is the height a will-show end frame takes from the screen: 0 for a frame that sits below it (a hardware keyboard with
    // the software one hidden), as AttachMenu reads it. A shortcut bar still counts, so a list that collapses with one up
    // is skipped until the keyboard goes down, when the look after the squeeze checks it.
    static func keyboardCover(frameHeight: Double, frameMinY: Double, screenHeight: Double) -> Double {
        frameHeight > 0 && frameMinY < screenHeight ? frameHeight : 0
    }
    static func squeezedByKeyboard(listHeight: Double, keyboardUp: Bool) -> Bool { listHeight < 1 && keyboardUp }
    // The squeeze ending, by the list growing or the keyboard going down: the chat then looks at the list again.
    static func squeezeEnded(before: Bool, after: Bool) -> Bool { before && !after }
    // kosmos#9955: a list whose keyboard went down under squeezeGrace ago and has not yet laid out again is still the
    // squeeze's: a check already scheduled skips it, and the look after the squeeze (its last at 1.8 s) checks it.
    static let squeezeGrace: Double = 1.5
    // The look after a squeeze: every squeezeLookEvery seconds, at most squeezeLooks times, while the list has no height.
    static let squeezeLookEvery: Double = 0.6
    static let squeezeLooks = 3
    static func squeezeHeld(listHeight: Double, keyboardUp: Bool, endedAgo: Double?) -> Bool {
        squeezedByKeyboard(listHeight: listHeight, keyboardUp: keyboardUp) || (listHeight < 1 && (endedAgo.map { $0 < squeezeGrace } ?? false))
    }
    // A showing end counts only with a send on its way, whose bubble can fill the list and is not counted as a row; otherwise the end
    // flag can read as showing with nothing drawn.
    static func listBlank(rows: Int, drawn: Int, endShowing: Bool, sending: Bool, visible: Bool, searching: Bool) -> Bool {
        rows > 0 && drawn == 0 && !(endShowing && sending) && visible && !searching
    }
    // kosmos#7420 (TestFlight 37, Josh 11-04 08:07): the reported blank (the first, `later` false) is rebuilt whatever the
    // reader's place: going to the newest by id lands in the same undrawn stretch (build 34) and a reader who had scrolled
    // was left blank. `later` alone never rebuilds for a reader higher up: the chat asks for that separately, as a first try
    // with keepPlace, once a blank has held still (diagCapture, review 5). `canRebuild` false: the Debug control.
    static func emptyRecovery(later: Bool, place: String?, scrolling: Bool, atNewest: Bool = false, canRebuild: Bool = true) -> EmptyRecovery {
        if !scrolling && canRebuild && place == "within" && (atNewest || !later) { return .rebuild }
        if later { return !scrolling && place == "past the end" ? .backInsideThenNewest : .none }
        return !scrolling && (place == "past the end" || place == "before the top") ? .backInsideThenNewest : .newest
    }
    // kosmos#7420 review 5 (Josh 11-04 08:26, jumping on open): a thread read that leaves the same newest row at the end of a
    // list already drawn there changes nothing the reader is waiting for (a status, a settled row, older rows landing above),
    // and on iOS 17+ the anchor on the end marker holds the list by itself. Moving it again is the jump.
    // Review 7: the same last row AND the same last dated row, since the Mac's untimed question row stays last while a new
    // message lands above it (followKey's case). endSeen: endVisible starts true before any end was drawn. anchorAtEnd: with
    // the anchor let go nothing holds the list.
    static func readLeavesDrawnEndAlone(before: Thread?, after: Thread, pinned: Bool, endVisible: Bool, endSeen: Bool,
                                        anchorAtEnd: Bool, drawn: Bool, settled: Bool) -> Bool {
        guard let before, let last = before.rows.last?.id, last == after.rows.last?.id,
              before.rows.last(where: { $0.atRaw != nil })?.id == after.rows.last(where: { $0.atRaw != nil })?.id else { return false }
        return pinned && endVisible && endSeen && anchorAtEnd && drawn && settled
    }

    // kosmos#7678: the in-chat actions panel. Never taller than the room between the top of the messages and the keyboard.
    static func actionsPanelHeight(wanted: Double, areaHeight: Double, gap: Double) -> Double {
        min(wanted, max(0, areaHeight - 2 * gap))
    }
    // Above the bubble, else below, else the side with more room; always inside the area, for a height that fits it.
    static func actionsPanelTop(bubbleTop: Double?, bubbleBottom: Double?, areaTop: Double, areaBottom: Double, height: Double, gap: Double) -> Double {
        let lowest = max(areaTop + gap, areaBottom - height - gap)
        guard let top = bubbleTop, let bottom = bubbleBottom else { return lowest }
        if top - gap - height >= areaTop { return top - gap - height }
        if bottom + gap + height <= areaBottom { return bottom + gap }
        let wanted = top - areaTop >= areaBottom - bottom ? top - gap - height : bottom + gap
        return min(max(wanted, areaTop + gap), lowest)
    }

    // kosmos#7575: the chat's running count and when it goes. The count always runs (a shift before the chat's onAppear
    // is kept, review 3); flush() sends what was counted, if anything, and starts the next count at once. attach() gives
    // the sender (the chat showing on this computer); reset() drops the count (another computer: never sent elsewhere).
    // A class, so counting mid-layout redraws nothing; flushed as it goes too (a chat closed under its info page).
    final class ShiftBox {
        private(set) var report = ChatShiftReport()
        private(set) var openedAt = Date()
        private var send: ((ChatShiftReport, Date) -> Void)?
        init() {}
        func add(offset: Double, isNew: Bool, dragging: Bool, snapshot: () -> (Double, Double, Bool, [String: Int])) {
            report.add(offset: offset, isNew: isNew, dragging: dragging, snapshot: snapshot)
        }
        func attach(send: @escaping (ChatShiftReport, Date) -> Void) { self.send = send }
        func reset(now: Date = Date()) { report = ChatShiftReport(); openedAt = now }
        func flush(now: Date = Date()) {
            let was = report, since = openedAt
            reset(now: now)
            if was.shifts > 0 { send?(was, since) }
        }
        deinit { flush() }
    }

    // kosmos#7420: one showing of a chat, for the board's count of blanks per build (engine/chatopens.js). A class, so
    // counting mid-layout redraws nothing. blankSince is when the list last had no rows, so rows leaving as the chat closes
    // do not read as a blank.
    final class ChatOpenCount {
        static let closedBlankAfter: Double = 3
        private var shownAt: Date?
        private var blankSince: Date?
        private var rebuilds = 0
        init() {}
        func shown(rowsDrawn: Bool, now: Date = Date()) {
            guard shownAt == nil else { return }
            shownAt = now; blankSince = rowsDrawn ? nil : now; rebuilds = 0
        }
        // A slow load is not a blank: the clock runs from when there are messages to draw.
        func messagesArrived(rowsDrawn: Bool, now: Date = Date()) { blankSince = rowsDrawn ? nil : now }
        func rebuilt(now: Date = Date()) { rebuilds += 1; blankSince = now }   // a new list starts with no rows
        func rows(empty: Bool, now: Date = Date()) {
            if !empty { blankSince = nil } else if blankSince == nil { blankSince = now }
        }
        // kosmos#9955: a list the keyboard left no height draws no rows for that reason. A blank that began during the squeeze
        // (or up to squeezeSlack before it is reported: the rows can leave in the layout pass just before the size change)
        // is the squeeze's: closed during it, it is not counted, and when it ends its clock starts again, so it counts only
        // if it outlasts the squeeze by closedBlankAfter. A blank already running when the keyboard rose keeps its clock.
        // The squeeze outlives a showing (reset keeps it), so a showing that opens squeezed is judged the same way.
        static let squeezeSlack: Double = 1
        private var squeezedAt: Date?
        private func duringSqueeze(_ blank: Date) -> Bool { squeezedAt.map { blank >= $0.addingTimeInterval(-Self.squeezeSlack) } ?? false }
        func squeezeStarted(now: Date = Date()) { squeezedAt = now }
        func squeezeEnded(now: Date = Date()) {
            if let blank = blankSince, duringSqueeze(blank) { blankSince = now }
            squeezedAt = nil
        }
        func reset() { shownAt = nil; blankSince = nil; rebuilds = 0 }
        // Ends the showing. nil when there is nothing to count: not shown, or a chat with no messages. excused: the caller
        // knows why no rows are drawn, so this is not a blank.
        func finish(hasRows: Bool, excused: Bool, app: String, now: Date = Date()) -> [String: Any]? {
            defer { reset() }
            guard shownAt != nil, hasRows else { return nil }
            let squeezeBlank = blankSince.map(duringSqueeze) ?? false   // closed during the squeeze that blanked it
            let closedBlank = !excused && !squeezeBlank && (blankSince.map { now.timeIntervalSince($0) >= Self.closedBlankAfter } ?? false)
            return ["app": app, "rebuilds": rebuilds, "closedBlank": closedBlank]
        }
    }

    // kosmos#9857: the #9697 report of the New chat list switch is gone with the switch (build 84). The board keeps its
    // POST /api/phone/list-switch for builds 79 to 83, which still send it.

    // POST /api/phone/chat-open with one finished showing. nil when the body cannot be made.
    // kosmos#8221 slice 6: a showing drawn by the New chat list goes to /api/phone/chat-open-uikit with the same body, and the
    // board counts it apart. The path names the list, not a field: a board older than the route answers it 404, so the showing
    // is lost there instead of counted into the lazy list's numbers (an older board ignores a field it does not know).
    // Each path is built in its own function, so server.ios-routes-6838.test.js reads every route with its method.
    static func chatOpenRequest(mac: URL, body: [String: Any], uikit: Bool = false) -> URLRequest? {
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        return uikit ? chatOpenUIKitRequest(mac: mac, data: data) : chatOpenLazyRequest(mac: mac, data: data)
    }
    // kosmos#9644 slice 1: a project room's showing, counted in its build's room block. Its own path, as the UIKit list's:
    // a board older than the route answers 404, so the showing is lost there rather than counted as a chat's.
    // kosmos#9644 slice 2: a room on the new list goes to /api/phone/room-open-uikit (its build's roomuikit block), by path
    // for the same reason: a board older than that route answers 404, and the showing is not counted as a lazy room.
    static func roomOpenRequest(mac: URL, body: [String: Any], uikit: Bool = false) -> URLRequest? {
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        return uikit ? roomOpenUIKitRequest(mac: mac, data: data) : roomOpenLazyRequest(mac: mac, data: data)
    }
    private static func roomOpenLazyRequest(mac: URL, data: Data) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/phone/room-open", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = data
        return r
    }
    private static func roomOpenUIKitRequest(mac: URL, data: Data) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/phone/room-open-uikit", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = data
        return r
    }
    private static func chatOpenLazyRequest(mac: URL, data: Data) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/phone/chat-open", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = data
        return r
    }
    private static func chatOpenUIKitRequest(mac: URL, data: Data) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/phone/chat-open-uikit", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = data
        return r
    }

    // The kind of each row on screen, counted. A message with reactions counts as reactions, one with files as file, a
    // question or permission as choice; the working line and day lines by their own words.
    static func chatRowKinds(_ items: [ChatItem], onScreen: Set<String>, working: Bool) -> [String: Int] {
        var out: [String: Int] = [:]
        for item in items where onScreen.contains(item.id) {
            let kind: String
            switch item.kind {
            case .day: kind = "day"
            case .row(let row, _, _):
                if !row.reactions.isEmpty { kind = "reactions" }
                else if !row.attachments.isEmpty { kind = "file" }
                else if row.wayThrough == .question || row.wayThrough == .permission { kind = "choice" }
                else { kind = "message" }
            }
            out[kind, default: 0] += 1
        }
        if working { out["working", default: 0] += 1 }
        return out
    }

    // POST /api/phone/chat-shift with the report. nil when the body cannot be made.
    static func chatShiftRequest(mac: URL, body: [String: Any]) -> URLRequest? {
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        var r = URLRequest(url: URL(string: "/api/phone/chat-shift", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = data
        return r
    }

    // MARK: kosmos#9634: the blank chat's diagnostic, sent to the person's own computer with one tap

    // Josh 12-01 13:43: "Share what happened" opened a share sheet, so the report reached an agent only if he pasted it.
    // Now one tap sends it on the road the shift report uses (server.js /api/phone/chat-diag, engine/chatdiags.js), and
    // the check mark is shown only on the computer's answer that it kept it.
    enum ChatDiagSend: Equatable {
        case ready     // not sent yet
        case sending
        case sent      // the computer answered that it kept it
        case failed    // not kept: the report stays, and Try again and the share sheet are offered
        case refused   // the computer refused this report (a 400): sending it again cannot help, so only the share sheet
    }
    static let chatDiagSendWord = "Send what happened"
    static let chatDiagSendingWord = "Sending"
    static let chatDiagSentWord = "Sent"
    static let chatDiagFailedWord = "Could not send."
    static let chatDiagShareWord = "Share instead"
    static let chatDiagRetryWord = "Try again"

    // The report as the computer keeps it: an id for this occurrence (a retry is kept once), which list drew the chat
    // (Angel's ask: from build 79 there are two lists), whether it was rebuilt, versions and model, and the text exactly
    // as the chat built it.
    static func chatDiagBody(id: String, report: String, rebuilt: Bool, uikit: Bool, app: String, ios: String, model: String) -> [String: Any] {
        chatDiagBody(id: id, report: report, rebuilt: rebuilt, list: uikit ? "uikit" : "lazy", app: app, ios: ios, model: model)
    }
    // kosmos#9644 slice 1: a project room's report says list "room" (engine/chatdiags.js LISTS).
    static func chatDiagBody(id: String, report: String, rebuilt: Bool, list: String, app: String, ios: String, model: String) -> [String: Any] {
        ["id": id, "report": report, "rebuilt": rebuilt, "list": list, "app": app, "ios": ios, "model": model]
    }
    static let roomDiagWords = "This room went blank and was rebuilt."

    // POST /api/phone/chat-diag with the report. nil when the body cannot be made.
    static func chatDiagRequest(mac: URL, body: [String: Any]) -> URLRequest? {
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        var r = URLRequest(url: URL(string: "/api/phone/chat-diag", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = data
        return r
    }

    // What the computer's answer means. Sent only on a 200 whose body says ok true: no answer, any other status, an
    // older board without the route (404) or a body that does not say ok, is not sent, and never shows the check mark.
    // A 400 is the computer refusing this report itself, which the same report would meet again.
    static func chatDiagResult(status: Int?, data: Data?) -> ChatDiagSend {
        if status == 400 { return .refused }
        guard status == 200, let data,
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any], obj["ok"] as? Bool == true else { return .failed }
        return .sent
    }

    // The device model (for example "iPhone17,1"), from the system, not the person's name for the phone.
    static func deviceModel() -> String {
        var info = utsname(); uname(&info)
        return withUnsafeBytes(of: &info.machine) { raw in String(decoding: raw.prefix(while: { $0 != 0 }), as: UTF8.self) }
    }

    // kosmos#7488: the desktop's SWARMS_ON, which offers New Agent's Swarm: the board says so, or a row already carries
    // a swarm.
    static func swarmsOn(fromStatus data: Data) -> Bool {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        if obj["swarms"] as? Bool == true { return true }
        return ((obj["agents"] as? [[String: Any]]) ?? []).contains { $0.keys.contains("swarm") }
    }

    // `/api/status`'s `agents`: one row per agent, keyed by `sessionName`.
    static func parseAgents(_ data: Data) -> [Agent]? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["agents"] as? [[String: Any]]
        else { return nil }
        return rows.compactMap { row in
            guard let session = row["sessionName"] as? String, !session.isEmpty else { return nil }
            let name = (row["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? session
            let state = row["state"] as? String ?? "unknown"
            let approval = row["awaitingApproval"] as? Bool ?? false
            let phase = (row["reconnect"] as? [String: Any])?["phase"] as? String
            return Agent(session: session,
                         name: name,
                         role: (row["role"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                         state: state,
                         task: (row["task"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                         needsYou: Board.needsPerson(row),
                         awaitingApproval: approval,
                         reportedByAgent: (row["stateReportedBy"] as? String) == "agent",
                         askingQuestion: (row["askingQuestion"] as? Bool) == true,
                         running: (row["running"] as? Bool) != false,
                         crashLooping: ((row["crashLoop"] as? [String: Any])?["looping"] as? Bool) == true,
                         reconnecting: state == "connection_lost" && (phase == "waiting" || phase == "retried"),
                         needsTrust: (row["needsTrust"] as? Bool) == true,
                         jobRunningUnseen: (row["jobRunningUnseen"] as? Bool) == true,
                         restartTimedOut: ((row["disruption"] as? [String: Any])?["timedOut"] as? Bool) == true,
                         restartFailed: ((row["disruption"] as? [String: Any])?["failed"] as? Bool) == true,
                         hasAvatar: (row["hasAvatar"] as? Bool) == true,
                         avatarVer: (row["avatarVer"] as? NSNumber)?.stringValue ?? (row["avatarVer"] as? String) ?? "",
                         macWord: (row["cardWord"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                         macTone: Board.tone(named: row["cardTone"] as? String),
                         needsReason: (row["needsReason"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                         stateProjectName: (row["stateProjectName"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                         waitingSince: isoDate(row["waitingSince"] as? String),
                         stateProject: (row["stateProject"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                         contextPercent: Board.contextPercent(row["context"]),
                         contextFull: Board.isRealTrue((row["context"] as? [String: Any])?["overCeiling"]),
                         dmUnread: max(0, (row["dmUnread"] as? NSNumber)?.intValue ?? 0),
                         isGuide: (row["isGuide"] as? Bool) == true,
                         openAckDue: (row["openAckDue"] as? Bool) == true,
                         lastTalkedAt: isoDate(row["lastTalkedAt"] as? String),
                         lastActiveAt: isoDate(row["lastActiveAt"] as? String),
                         createdAt: isoDate(row["createdAt"] as? String),
                         model: Board.sortModel(row),
                         profileRole: ((row["profile"] as? [String: Any])?["role"] as? String).flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 },
                         deliveryStall: row["deliveryStall"] is [String: Any] || (row["deliveryStall"] as? Bool) == true,
                         boardSeesIt: (row["isAgentSession"] as? Bool) == true && (row["isNamedOurs"] as? Bool) == true && state != "stopped",
                         commitments: Board.parseCommitments(row["commitments"]),
                         muted: (row["notify"] as? String) == "muted")
        }
    }

    // The card's words, from engine/cardlabel.js labelOf and its STATE_COPY (the board page's own copy). The checks
    // follow labelOf's order except that restarting comes after the question, permission and reconnecting checks; those
    // states cannot coincide, so the answers are the same.
    // Used only for a Mac that predates #7004: a newer Mac sends its word ready-made (cardWord), which wins. Kept equal
    // to engine/cardlabel.js STATE_COPY by server.statusword-7004.test.js. Not copied: restartingLabel's causes ("Switching
    // model" and the like), which read "Restarting agent" from an older Mac. Its ", not back yet" is copied.
    static let stateCopy: [String: String] = [
        "working": "Working", "needs_you": "Issue", "rate_limited": "Rate Limit",
        "auth_failed": "Sign-in Issue", "connection_lost": "Connection lost", "blocked": "Waiting",
        "idle": "Idle", "restarting": "Restarting agent", "stopped": "Not running", "unknown": "Can't tell",
        "needs_trust": "Waiting on a trust prompt", "question": "Question", "approval": "Needs permission",
    ]

    // kosmos#7342 (Josh 10-27, Mona Lisa's design): the Agents list's status is a small pill, only when there is
    // something to see. Idle shows none. Green working, blue a question or a choice waiting for the person, amber held by
    // something outside the agent, red only a real problem, grey when Kosmos cannot tell. The word is still the Mac's
    // own (statusWord); the pill's colour comes from the same state the word does.
    enum Pill: Equatable { case working, asks, held, problem, cantTell }
    // Review: an agent the board counts as needing the person (needsPerson: a reconnect that gave up, a stuck error, a
    // helper that gave up) is red whatever its state, unless it is asking; and when the Mac's own tone says needs you
    // (a word the phone does not map, such as Messages stuck), a pill that would be Working or missing is red too.
    // Grey stays grey (the Mac counts Can't tell as needs you; the design keeps it grey).
    // So a Working pill or no pill never hides what the board counts as needing the person.
    // kosmos#7342 (Mona Lisa's ruling, 10-27 15:4x): a red pill never says Idle or Working, which contradicts its colour; it
    // says Issue, the Mac's own red word for needs you (stateCopy). Any other word the Mac sent (Messages stuck, Keeps
    // stopping) stays as sent. Rejected: "Needs you", which is blue's meaning on this screen.
    static func pillWord(_ a: Agent) -> String {
        let word = statusWord(a)
        return pill(a) == .problem && (word == "Idle" || word == "Working") ? "Issue" : word
    }
    // Review 1: where the word is coloured by the tone instead (Today, the DM header), the same rule keyed on that tone, so
    // the word and its colour can never disagree (never a grey or green Issue, never a red Idle).
    static func toneWord(_ a: Agent) -> String {
        let word = statusWord(a)
        return tone(a) == .needsYou && (word == "Idle" || word == "Working") ? "Issue" : word
    }

    // kosmos#10800 (Josh 12-11 07:59): the chat's title shows the agent's name only, so a state the chat says nowhere
    // else gets a line where its banner is. Working has its own line above the box; idle, and a blocked "Waiting" that
    // does not need the person (#7342, Josh: it tells him nothing), say nothing, as before on the row. A Question or a
    // permission says nothing while its card is in the chat (`cardShown`), and its word when it is not. Everything else
    // that needs the person (not running, can't tell, a trust prompt, keeps stopping, a rate limit, a sign-in issue,
    // a lost connection, Issue), and a restart, a reconnect or a crash loop, is said.
    static func chatStateLine(_ a: Agent, cardShown: Bool) -> String? {
        let word = toneWord(a)
        switch tone(a) {
        case .working: return nil
        case .asked: return cardShown ? nil : "Status: \(word)"
        case .needsYou:
            if cardShown && (word == "Needs permission" || word == "Question") { return nil }
            return "Status: \(word)"
        case .quiet:
            // Keyed on the state, not the word: the Mac words a restart its own way ("Switching to Opus"). Any other quiet
            // word, including one the Mac adds later, stays unsaid, as calm as Idle.
            // A trust prompt waits on the person whatever tone the board gave it (its row pill is the blue asks).
            // Review 1: two quiet words reach the phone only as the Mac's own words (engine/cardlabel.js labelOf, #9422,
            // #10422, #7786) and only the title said them, so they are named here.
            // Review 2: and "Can't tell", which the Mac sends quiet for a state it does not know.
            let quietSaid = word == "Not reporting" || word == "Not started yet" || word == "Can't tell"
            return a.state == "restarting" || a.reconnecting || a.crashLooping || a.needsTrust || quietSaid ? "Status: \(word)" : nil
        }
    }

    static func pill(_ a: Agent) -> Pill? {
        let p = statePill(a)
        if p == .asks { return p }
        if a.needsYou { return .problem }
        // kosmos#7342 review 1: a current Mac sends a blocked agent's tone as needs-you ("Waiting" is in its
        // NEEDS_YOU_WORDS), but its needsPerson does not count it; Josh ruled Waiting off the row, so that tone alone
        // never draws a pill for it (a blocked agent that really needs him has needsYou, checked above).
        if a.macTone == .needsYou && (p == nil || p == .working) && a.state != "blocked" { return .problem }
        return p
    }
    private static func statePill(_ a: Agent) -> Pill? {
        if !a.running && a.state != "restarting" {
            if a.needsTrust { return .asks }
            return a.jobRunningUnseen ? .cantTell : .problem
        }
        if a.crashLooping || a.restartFailed { return .problem }
        switch a.state {
        // kosmos#7342 (Josh 10-28 09:34, build 11): "Waiting" tells him nothing, so a blocked agent shows no pill, as an
        // idle one does. One that needs him still shows the red pill (pill(_:) checks needsYou first).
        case "idle", "blocked": return nil
        case "working": return .working
        case "needs_you": return a.reportedByAgent || a.askingQuestion || a.awaitingApproval ? .asks : .problem
        case "question", "approval", "needs_trust": return .asks
        case "rate_limited", "connection_lost", "restarting": return .held
        case "auth_failed", "stopped": return .problem
        default: return .cantTell
        }
    }

    // kosmos#7343: the Agents list's order: the list's own (starred agents, then needs you first, Board.sorted), or by name.
    // kosmos#7421 (Josh 10-27 20:34: "the sort options for agent mobile should mirror the desktop app"): the desktop's
    // eight orders, its keys, its words and its order (web/index.html AGENT_SORTS and agentSortControlHtml), Last
    // talked to first as there. A test reads both lists out of web/index.html so they cannot drift apart.
    enum AgentSort: String, CaseIterable { case talked, model, name, needs, active, newest, project, role }
    static let agentSortDefault = AgentSort.talked
    static func agentSortLabel(_ s: AgentSort) -> String {
        switch s {
        case .talked: return "Last talked to"
        case .model: return "By model"
        case .name: return "Name A to Z"
        case .needs: return "Needs you first"
        case .active: return "Recently active"
        case .newest: return "Newest first"
        case .project: return "By project"
        case .role: return "By role"
        }
    }
    // kosmos#7421 (Mona Lisa's build 11 note): one spoken label for the sort button on Agents and Projects.
    static func sortButtonLabel(_ order: String) -> String { "Sort: \(order)" }
    // A saved choice: one of the eight, or the phone's older "board" (its Needs you first), else the default.
    static func agentSort(saved: String) -> AgentSort { saved == "board" ? .needs : AgentSort(rawValue: saved) ?? agentSortDefault }
    // kosmos#7684 (Josh 10-31: open on Last talked to, starred on top): a phone that saved a sort before this build (its
    // older "board", Needs you first, or any other) never saw the new default, so once, the first launch of a build with
    // this, the saved sort is forgotten and the Agents list opens on agentSortDefault. A choice made after that is kept.
    static let agentSortKey = "kosmos.agentSort"
    static let agentSortResetKey = "kosmos.agentSortReset7684"
    static func resetOldAgentSort(_ d: UserDefaults) {
        guard !d.bool(forKey: agentSortResetKey) else { return }
        d.removeObject(forKey: agentSortKey)
        d.set(true, forKey: agentSortResetKey)
    }

    // The model line the desktop's order reads (web/index.html sortAgents: tileModelLine over modelLine), ported branch
    // for branch so an agent groups with the same model on both: a stopped agent names the model its job will start on;
    // Codex, Qwen, DeepSeek, Gemini, Grok, Antigravity and Muse carry their provider's words; a Claude name gets "Claude ";
    // an agent known only by an earlier session's model is named by that. nil (sorted last) when the desktop's key is.
    static func sortModel(_ row: [String: Any]) -> String? {
        func text(_ k: String) -> String? { (row[k] as? String).flatMap { $0.isEmpty ? nil : $0 } }
        func has(_ s: String, _ pattern: String) -> Bool { s.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        let runner = text("runner"), provider = (row["account"] as? [String: Any])?["provider"] as? String
        let earlier = text("earlierModelName")
        guard ["codex", "gemini", "grok", "antigravity", "muse"].contains(runner ?? "") || text("modelName") != nil
                || text("plannedModelName") != nil || earlier != nil else { return nil }
        // The desktop's cardStOf(a).pres off: stopped, or a restart that failed (needs_you with disruption.failed, review 2).
        let notRunning = text("state") == "stopped" || (text("state") == "needs_you" && ((row["disruption"] as? [String: Any])?["failed"] as? Bool) == true)
        let name = (notRunning ? text("plannedModelName") : nil) ?? text("modelName") ?? text("plannedModelName")
        let line: String
        if runner == "codex" && provider == "alibaba" { line = name.map { has($0, "qwen") ? $0 : "Qwen " + $0 } ?? "Qwen" }
        else if runner == "codex" { line = name.map { has($0, "^(gpt|openai|codex)\\b") ? $0 : "OpenAI " + $0 } ?? "OpenAI" }
        else if provider == "deepseek" { line = name.map { has($0, "deepseek") ? $0 : "DeepSeek " + $0 } ?? "DeepSeek" }
        else if runner == "gemini", let n = name, !notRunning, let set = text("settingModelName") { line = n + " (set to " + set + ")" }
        else if runner == "gemini" || runner == "grok" { line = name ?? (runner == "gemini" ? "Gemini" : "Grok") }
        else if runner == "antigravity" { line = name ?? "Gemini (Google subscription)" }
        else if runner == "muse" { line = name ?? "Meta Muse" }
        else if let n = name { line = has(n, "^claude") ? n : "Claude " + n }
        else { line = (row["neverRecorded"] as? Bool) == true ? "Made before Kosmos recorded this" : (row["isNamedOurs"] as? Bool) == true ? "No model recorded: set it in AI Settings" : "No model recorded" }
        // tileModelLine: an agent with only an earlier session's model is named by it.
        if let e = earlier, text("modelName") == nil, text("plannedModelName") == nil,
           line == "Made before Kosmos recorded this" || line.hasPrefix("No model recorded") { return has(e, "^claude") ? e : "Claude " + e }
        return line
    }

    // The role as the desktop's roleLine shows it for the order: the first character a capital, the rest as written.
    static func sortRole(_ role: String?) -> String? {
        guard let r = role?.trimmingCharacters(in: .whitespaces), let first = r.first else { return nil }
        return first.uppercased() + r.dropFirst()
    }

    // The desktop's sortAgents: starred agents first in every order (`stars`, by session; nil when not known), then the
    // chosen key, then the name, then the computer's own order. A missing value sorts after every present one.
    // `projects` is each agent's first project name A to Z (by session), for By project.
    static func agentOrder(_ list: [Agent], sort: AgentSort, projects: [String: String] = [:], stars: Set<String>? = nil) -> [Agent] {
        func cmpText(_ a: String?, _ b: String?) -> Int {
            switch (a, b) {
            case (nil, nil): return 0
            case (nil, _): return 1
            case (_, nil): return -1
            case let (x?, y?):
                switch x.compare(y, options: [.caseInsensitive, .diacriticInsensitive], locale: .current) {
                case .orderedAscending: return -1
                case .orderedDescending: return 1
                case .orderedSame: return 0
                }
            }
        }
        func cmpTime(_ a: Date?, _ b: Date?) -> Int {
            switch (a, b) {
            case (nil, nil): return 0
            case (nil, _): return 1
            case (_, nil): return -1
            case let (x?, y?): return x == y ? 0 : (x > y ? -1 : 1)   // newest first
            }
        }
        func needsRank(_ a: Agent) -> Int {
            if a.needsYou || a.deliveryStall { return 0 }
            switch a.state {
            case "blocked": return 1
            case "working", "restarting": return 2
            case "idle": return 3
            default: return 4
            }
        }
        func key(_ a: Agent, _ b: Agent) -> Int {
            switch sort {
            case .name: return 0
            case .model: return cmpText(a.model, b.model)
            case .needs: return needsRank(a) - needsRank(b)
            case .project: return cmpText(projects[a.session], projects[b.session])
            case .role: return cmpText(sortRole(a.profileRole ?? a.role), sortRole(b.profileRole ?? b.role))
            case .active: return cmpTime(a.lastActiveAt, b.lastActiveAt)
            case .newest: return cmpTime(a.createdAt, b.createdAt)
            case .talked: return cmpTime(a.lastTalkedAt, b.lastTalkedAt)
            }
        }
        func starred(_ a: Agent) -> Int { stars?.contains(a.session) == true ? 0 : 1 }
        return list.enumerated().sorted { l, r in
            let s = starred(l.element) - starred(r.element)
            if s != 0 { return s < 0 }
            let k = key(l.element, r.element)
            if k != 0 { return k < 0 }
            let n = cmpText(l.element.name, r.element.name)
            return n != 0 ? n < 0 : l.offset < r.offset
        }.map(\.element)
    }


    static func statusWord(_ agent: Agent) -> String {
        if let word = agent.macWord { return word }
        if !agent.running && agent.state != "restarting" {
            if agent.needsTrust { return "Waiting on a trust prompt" }
            return agent.jobRunningUnseen ? "Can't tell" : "Not running"
        }
        if agent.crashLooping { return "Keeps stopping" }
        if agent.state == "needs_you" && (agent.reportedByAgent || agent.askingQuestion) { return "Question" }   // kosmos#11183
        if agent.state == "needs_you" && agent.awaitingApproval { return "Needs permission" }
        if agent.reconnecting { return "Reconnecting\u{2026}" }
        if agent.state == "restarting" { return agent.restartTimedOut ? "Restarting agent, not back yet" : "Restarting agent" }
        return stateCopy[agent.state] ?? "Can't tell"
    }

    // The board's own "needs the person" (engine/status.js needsPerson, which web/index.html agentNeedsAttention
    // matches): needs_you, needs_trust, a connection Kosmos gave up reconnecting, a crash loop, an error it is stuck
    // on, and a helper that gave up. Listed first, in the needs-you tone (see tone below), as the board lists them as
    // an Issue.
    static func needsPerson(_ row: [String: Any]) -> Bool {
        let state = row["state"] as? String
        func flag(_ key: String, _ field: String) -> Bool { ((row[key] as? [String: Any])?[field] as? Bool) == true }
        return state == "needs_you" || state == "needs_trust"
            || (state == "connection_lost" && ((row["reconnect"] as? [String: Any])?["phase"] as? String) == "gave_up")
            || flag("crashLoop", "looping") || flag("stuckError", "stuck") || flag("ownBound", "raised")
            || jsTruthy(row["deliveryStall"])   // kosmos#7354 review: #7212's stalled delivery, as engine/status.js needsPerson
    }

    // A value as JavaScript's Boolean() reads it: absent, null, false, 0 and "" are false; anything else is true.
    static func jsTruthy(_ v: Any?) -> Bool {
        switch v {
        case nil, is NSNull: return false
        case let n as NSNumber: return n.doubleValue != 0
        case let s as String: return !s.isEmpty
        default: return true
        }
    }

    // Mona Lisa's slice 1 spec (kosmos#6838): each status word has a tone, which sets the dot and the word's colour.
    enum Tone: Equatable { case needsYou, asked, working, quiet }

    // kosmos#7341 (Josh 10-27): the avatar's dot says one thing, whether the agent is there: green while it runs, grey
    // when stopped, hollow when Kosmos cannot tell. Its work state is the word beside it. The board's memberDotClass
    // (web/index.html) with CARD_ST's pres, in its order: a trust prompt is unsure; not running (unless restarting) is
    // off; then the state's own presence, where a failed restart is off (the grid card's cardStOf presence; the
    // member dot alone would keep it green) and a state the phone does not know is unsure.
    enum Presence: Equatable { case on, off, unsure }
    static let presenceOf: [String: Presence] = [
        "working": .on, "needs_you": .on, "question": .on, "rate_limited": .on, "auth_failed": .on,
        "connection_lost": .on, "blocked": .on, "idle": .on, "restarting": .on,
        "stopped": .off, "unknown": .unsure, "needs_trust": .unsure,
    ]
    static func presence(_ a: Agent) -> Presence {
        if a.needsTrust || a.state == "needs_trust" { return .unsure }
        if !a.running && a.state != "restarting" { return .off }
        if a.state == "needs_you" && a.restartFailed { return .off }   // the board's CARD_ST_FAILED_RESTART
        return presenceOf[a.state] ?? .unsure
    }
    // Review: the dot is colour (and fill) only, so VoiceOver hears what it says when the status word does not already.
    static func presenceWords(_ p: Presence, word: String) -> String? {
        switch p {
        case .on: return nil
        case .off: return word == "Not running" ? nil : "not running"
        case .unsure: return word == "Can't tell" ? nil : "Kosmos can't tell if it is running"
        }
    }

    // The Mac's cardTone (engine/cardlabel.js toneOf). A name the phone does not know is nil, and the phone's own rule
    // decides, so a tone the Mac adds later never shows as something it is not.
    static func tone(named name: String?) -> Tone? {
        switch name {
        case "needs_you": return .needsYou
        case "asked": return .asked
        case "working": return .working
        case "quiet": return .quiet
        default: return nil
        }
    }

    // The board's words that mean "needs you" (the spec's table), engine/cardlabel.js NEEDS_YOU_WORDS (kept equal by
    // server.statusword-7004.test.js).
    static let needsYouWords: Set<String> = ["Needs permission", "Issue", "Rate Limit", "Sign-in Issue",
                                             "Connection lost", "Waiting", "Not running", "Can't tell"]

    // Question is asked; the needs-you words, or any agent the board itself counts as needing the person
    // (needsPerson: a crash loop and the like, whose words the table does not list), are needs you; Working is
    // working; anything else, including a word the phone does not know, is quiet.
    static func tone(_ agent: Agent) -> Tone {
        // kosmos#7342 review 1: a blocked agent that does not need the person is quiet on the phone (no pill, not first
        // in "Needs you first", not on Today), whatever tone the Mac sends, so the order agrees with the row.
        if agent.state == "blocked" && !agent.needsYou && !agent.crashLooping { return .quiet }
        if let tone = agent.macTone { return tone }
        // A state the phone does not know yet (one the Mac adds later) is quiet, never red at the top, unless the
        // board itself counts the agent as needing the person. A real "unknown" state is in the table.
        if agent.running && !agent.crashLooping && !agent.needsYou && stateCopy[agent.state] == nil { return .quiet }
        let word = statusWord(agent)
        if word == "Question" { return .asked }
        if needsYouWords.contains(word) || agent.needsYou { return .needsYou }
        if word == "Working" { return .working }
        return .quiet
    }

    // Needs you and asked first, then working, then quiet; by name within each (then by key, so equal names keep one
    // order). Set when the list appears and on pull to refresh only. #7034: the person's starred agents first.
    static func sorted(_ agents: [Agent], stars: Set<String>? = nil) -> [Agent] {
        func rank(_ a: Agent) -> Int { switch tone(a) { case .needsYou, .asked: return 0; case .working: return 1; case .quiet: return 2 } }
        let ordered = agents.sorted { (rank($0), $0.name.lowercased(), $0.session) < (rank($1), $1.name.lowercased(), $1.session) }
        return starredFirst(ordered, stars: stars)
    }

    // A live update changes rows in place and never moves them under the person's thumb: the shown order is kept,
    // a row that is gone is dropped, and a new agent joins at the end (new ones sorted among themselves), except that a
    // starred newcomer joins the starred rows at the top (kosmos#7684).
    // kosmos#7421 review 2: the newcomers at the end are put in the chosen order among themselves (sort nil: the older
    // status order, for callers that pick none).
    static func keepingOrder(_ shown: [Agent], with fresh: [Agent], stars: Set<String>? = nil, sort: AgentSort? = nil,
                             projects: [String: String] = [:]) -> [Agent] {
        let byKey = Dictionary(fresh.map { ($0.session, $0) }, uniquingKeysWith: { a, _ in a })
        let kept = shown.compactMap { byKey[$0.session] }
        let known = Set(shown.map(\.session))
        let newcomers = fresh.filter { !known.contains($0.session) }
        // kosmos#7684 (Josh 11-03 19:00: "starred agents should always be on top no matter the sort"): a starred agent that
        // joins on a live update goes up with the starred rows instead of below every unstarred one. Each group keeps its order.
        let ordered = kept + (sort.map { agentOrder(newcomers, sort: $0, projects: projects, stars: stars) } ?? sorted(newcomers, stars: stars))
        return starredFirst(ordered, stars: stars)
    }

    // #7034 (#6719 on the phone): the person's starred agents, by session name, as the board keeps them
    // (GET /api/agent-stars answers { names, ok }).
    // The list waits for this read on a re-sort, so it gives up sooner than the session's 15 s.
    static let starsTimeout: TimeInterval = 4
    static func starsRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/agent-stars", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.timeoutInterval = starsTimeout
        return r
    }

    // kosmos#7034 (Josh 10-27 20:38: "Where do I star them on the phone"): star or unstar one agent, as the board's own
    // star does (PUT /api/agent-stars { name, on }); the answer is the whole list as now saved ({ names, ok }).
    static func starWriteRequest(mac: URL, name: String, on: Bool) -> URLRequest? {
        guard let body = try? JSONSerialization.data(withJSONObject: ["name": name, "on": on]) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent-stars", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "PUT"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = body
        r.timeoutInterval = starsTimeout
        return r
    }

    // kosmos#11485: mute or unmute one agent's notifications, as the desktop's bell does (PUT /api/agent-notify
    // { name, notify }); the answer is the list now muted ({ muted, ok }).
    static func muteWriteRequest(mac: URL, name: String, muted: Bool) -> URLRequest? {
        guard let body = try? JSONSerialization.data(withJSONObject: ["name": name, "notify": muted ? "muted" : "all"]) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent-notify", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "PUT"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = body
        r.timeoutInterval = starsTimeout
        return r
    }
    // The answer's list, or nil for one not in that shape.
    static func parseMuted(_ data: Data) -> Set<String>? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any], obj["ok"] as? Bool == true,
              let names = obj["muted"] as? [String] else { return nil }
        return Set(names)
    }
    // The words when a mute does not save, by the board's answer (server.js PUT /api/agent-notify).
    static func muteFailure(muted: Bool, status: Int, data: Data?) -> String {
        let error = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["error"] as? String
        if status == 400, error == "too many muted agents" { return "That could not be saved: 500 agents are muted already. Unmute one first." }
        if status == 500 { return "Notifications cannot be changed right now: Kosmos cannot read or save its list of muted agents." }
        if status == 404 || status == 405 { return "This computer's Kosmos cannot mute an agent yet. Update Kosmos on it, then try again." }   // an older computer
        return muted ? "That agent could not be muted. Try again in a moment." : "That agent could not be unmuted. Try again in a moment."
    }

    // The board's words when a star does not save (web/index.html STAR_MSG and saveStar), by its answer: a refusal no
    // retry fixes says so; anything else asks to try again.
    static func starFailure(on: Bool, status: Int, data: Data?) -> String {
        let error = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["error"] as? String
        if status == 400 { return error == "too many starred agents" ? "That star could not be saved: 500 agents are starred already. Unstar one first." : "That agent cannot be starred." }
        if status == 500, error == "we could not save that star" { return "Stars cannot be changed right now: Kosmos cannot read or save its list of starred agents." }
        return on ? "That star could not be saved. Try again in a moment." : "That star could not be removed. Try again in a moment."
    }

    // nil for an answer the board could not read its list for (`ok` false) or one not in that shape: then no order
    // changes.
    static func parseStars(_ data: Data) -> Set<String>? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              obj["ok"] as? Bool == true,
              let names = obj["names"] as? [String]
        else { return nil }
        return Set(names)
    }

    // Starred agents first, each group in the order it was given (the board's rule, web/index.html #6719). No stars,
    // or none known, leaves the order as it is.
    static func starredFirst(_ agents: [Agent], stars: Set<String>?) -> [Agent] {
        guard let stars, !stars.isEmpty else { return agents }
        return agents.filter { stars.contains($0.session) } + agents.filter { !stars.contains($0.session) }
    }

    // The agent's picture on its Mac (server.js /api/agent/<name>/avatar, keyed by the agent's session name).
    static func avatarRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/avatar", relativeTo: mac)!.absoluteURL)
        r.setValue("image/*", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    // kosmos#7677 (Josh 10-31): an agent's picture kept on the iPhone is fetched again only when the board's avatarVer for it
    // changed, when none is kept, or when the kept one is a day old (the backstop for a picture changed without a new version).
    static let avatarRefresh: TimeInterval = 24 * 3600
    static func avatarNeedsFetch(keptVer: String?, fetchedAt: Date?, ver: String, now: Date) -> Bool {
        guard let kept = keptVer, kept == ver, let at = fetchedAt else { return true }
        return now.timeIntervalSince(at) >= avatarRefresh || now < at
    }
    // kosmos#7677: the folder name for one computer's kept pictures: its address in lower case, every character other than
    // a letter, digit, dot or hyphen written as an underscore, so no address can name a path outside the folder.
    static func avatarFolder(address: String) -> String {
        let name = String(address.lowercased().unicodeScalars.map { c -> Character in
            ("a"..."z").contains(c) || ("0"..."9").contains(c) || c == "." || c == "-" ? Character(c) : "_" })
        return name.isEmpty || name.allSatisfy({ $0 == "." }) ? "_" : name
    }

    // kosmos#7266 slice B: the person on this Mac, for the Settings tab's picture and the profile page. GET /api/you
    // answers { state, you: { name, ... } } (engine/you.js read); GET /api/you/avatar answers 200 with the picture, or
    // 204 when there is none.
    static let youEvery: TimeInterval = 300
    // Review 1: the picture is the big read (up to 5 MB, served no-store, with no version), so it is read on the first list
    // and then every 30 minutes, not with every name read.
    static let youPictureEvery: TimeInterval = 1800
    // Review 4: a read that learns nothing (the Mac's startup sign-in window, the gate's page, a 5xx, no answer) is tried
    // again after 30 seconds, not after the full wait, so a fresh launch does not show the gear and You for 5 minutes.
    static let youRetry: TimeInterval = 30
    static func youRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/you", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    /// kosmos#6255: "Help Kosmos grow", once, dark on the board behind KOSMOS_SHARE_STEP=1. The board decides whether it is
    /// due and which words are true; the phone only shows them and hands the link to the system share sheet.
    struct InviteStep: Equatable, Identifiable {
        let link: URL
        let headline: String
        let line: String
        let fine: String
        var id: String { link.absoluteString }
    }
    static func inviteStepRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/invite-step", relativeTo: mac)!.absoluteURL)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    static func inviteStepDoneRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/invite-step/done", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        return r
    }
    /// Nil unless the board says show and the link is https: a step that cannot hand over a link is not offered.
    static func inviteStep(_ data: Data?) -> InviteStep? {
        guard let data, let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], o["show"] as? Bool == true,
              let s = o["link"] as? String, let link = URL(string: s), link.scheme == "https",
              let headline = o["headline"] as? String, !headline.isEmpty,
              let line = o["line"] as? String, !line.isEmpty else { return nil }
        return InviteStep(link: link, headline: headline, line: line, fine: o["fine"] as? String ?? "")
    }
    static func youPictureRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/you/avatar", relativeTo: mac)!.absoluteURL)
        r.setValue("image/*", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    // Mona Lisa's review: a person with no picture shows their letter on the avatar cream, as an agent with none does
    // (its name's first letter, upper-cased). nil while the name is not known, so a wrong letter is never shown.
    static func youLetter(_ name: String?) -> String? {
        guard let first = name?.trimmingCharacters(in: .whitespacesAndNewlines).first else { return nil }
        return String(first).uppercased()
    }

    // The saved name, trimmed; nil when the board has none (absent, unreadable, or blank).
    static func parseYouName(_ data: Data) -> String? {
        if case .name(let n) = youName(data) { return n }
        return nil
    }
    // Review 1: what the name read means. Only the board saying there is no record (absent) or a saved blank name
    // clears it; an answer that is not the record (the gate's sign-in page at 200, the board's own "unknown" while the
    // file is mid-write) learns nothing and keeps what was shown, as the picture read does.
    enum YouName: Equatable { case name(String), none, unknown }
    static func youName(_ data: Data) -> YouName {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let state = obj["state"] as? String
        else { return .unknown }
        if state == "absent" { return .none }
        guard state == "saved", let you = obj["you"] as? [String: Any] else { return .unknown }
        let name = (you["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return name.isEmpty ? .none : .name(name)
    }

    // What the picture read means: a picture, none (204, or a 404 from an older board without the route), or nothing
    // learned (no answer, the gate's sign-in page, a 5xx), which keeps what was shown.
    enum YouPicture: Equatable { case picture(Data), none, unknown }
    static func youPicture(status: Int?, contentType: String?, data: Data?) -> YouPicture {
        guard let status else { return .unknown }
        if status == 204 || status == 404 { return .none }
        if (200...299).contains(status), (contentType ?? "").lowercased().hasPrefix("image/"), let data, !data.isEmpty { return .picture(data) }
        return .unknown
    }

    // The same agent-name characters a notification tap accepts.
    static func isAgentSession(_ s: String) -> Bool { PushBridge.isAgentSession(s) }

    // kosmos#7075: every request the app sends to a Mac says it is the board's own (Sec-Fetch-Site: same-origin), as a
    // browser and the board in the app's web view do. Through Kosmos+, the tunnel adds the Mac's board token only to a
    // request that says so (kosmos-relay proxy.rs board_token_allowed: none is refused, fail closed), and a real Mac
    // refuses every /api/ request without its token; the Mac's isViaScreen reads it too, to tell the person's screen
    // from a process. The tunnel withholds the token otherwise so another website cannot use a browser's tunnel cookie;
    // the app's cookie jar is its own and no website can make it send a request. Agents are told apart by their own
    // agent token, which the app never sends. Requests to Kosmos+ itself (the coordinator) are left as they are.
    // ⚠️ The header is a claim, not a credential: what keeps this safe is the session cookie in the app's own jar, and
    // that every request's host and path are the app's own (the Mac's address, fixed routes, attachment ids checked).
    // A change that let what a Mac or a message says choose a request's host or path would send it with the token, as
    // the person's own act; keep request paths the app's own.
    static let fetchSiteHeader = "Sec-Fetch-Site"
    static func forMac(_ request: URLRequest, coordinator: URL) -> URLRequest {
        guard let host = request.url?.host?.lowercased(), host != coordinator.host?.lowercased() else { return request }
        var r = request
        r.setValue("same-origin", forHTTPHeaderField: fetchSiteHeader)
        return r
    }

    // MARK: - One agent's conversation (kosmos#7008, slice 3a)

    // The conversation the board's own chat reads (GET /api/agent/<name>/thread).
    // kosmos#7810: `tail` asks for only the newest messages (the first read of an open, so a weak signal draws a screenful
    // first); `tag` is the ETag of the conversation already shown, which the Mac answers with a bodyless 304 when nothing
    // changed.
    static func threadRequest(mac: URL, session: String, tail: Int? = nil, tag: String? = nil) -> URLRequest? {
        guard isAgentSession(session),
              var parts = URLComponents(url: URL(string: "/api/agent/\(session)/thread", relativeTo: mac)!.absoluteURL, resolvingAgainstBaseURL: false)
        else { return nil }
        if let tail { parts.queryItems = [URLQueryItem(name: "tail", value: String(max(1, min(200, tail))))] }
        guard let url = parts.url else { return nil }
        var thread = URLRequest(url: url)
        thread.setValue("application/json", forHTTPHeaderField: "Accept")
        if let tag, !tag.isEmpty { thread.setValue(tag, forHTTPHeaderField: "If-None-Match") }
        thread.cachePolicy = .reloadIgnoringLocalCacheData
        return thread
    }
    // kosmos#7810: the newest messages the first read of an open asks for (about two phone screens).
    static let threadFirstPage = 30
    // kosmos#7810: what a chat's next read asks for. With nothing shown and no whole window read yet, the newest
    // threadFirstPage; otherwise the whole window, naming the shown window's tag only once a whole window has landed.
    static func threadAsk(fullRead: Bool, showing: Bool, tag: String?) -> (tail: Int?, tag: String?) {
        if !fullRead && !showing { return (threadFirstPage, nil) }
        return (nil, fullRead ? tag : nil)
    }

    // A link in an agent's message is kept only when it opens a web page (http or https, with a host).
    static func isWebLink(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return false }
        return !(url.host ?? "").isEmpty
    }

    /* kosmos#9490 (Josh, 2026-11-30): iOS reads a pair of SINGLE tildes as strikethrough, so "at ~20% of it (~$65k)" showed half a
       recommendation crossed out. Only ~~ strikes, as on the board (web/index.html pjRichSpans). iOS never strikes a run of
       three to a hundred, so each lone ~ goes to it as a longer run than the message could hold, and is one ~ again after, in the
       words and in any address. It stays a tilde to the reader throughout, so the bold, code and links beside it are read as
       before (review 1: a stand-in character was not punctuation, and "~**$65k**" showed its asterisks). */
    static func inlineMarkdown(_ s: String) -> AttributedString {
        let options = AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        let tilde: Unicode.Scalar = "~"
        let slash: Unicode.Scalar = "\\"
        let u: [Unicode.Scalar] = Array(s.unicodeScalars)
        // A tilde iOS reads as a mark: not one escaped by an odd number of backslashes.
        var live = [Bool](repeating: false, count: u.count)
        var slashes = 0
        var chain = 0      // the longest stretch of tildes and backslashes: no run made below can be mistaken for what was there
        var stretch = 0
        for i in u.indices {
            if u[i] == tilde && slashes % 2 == 0 { live[i] = true }
            slashes = u[i] == slash ? slashes + 1 : 0
            stretch = (u[i] == slash || u[i] == tilde) ? stretch + 1 : 0
            chain = max(chain, stretch)
        }
        var lone: Set<Int> = []
        for i in u.indices where live[i] {
            if i > 0 && live[i - 1] { continue }
            if i + 1 < u.count && live[i + 1] { continue }
            lone.insert(i)
        }
        // (A tilde written as an entity, &#126;, becomes one only after reading, so each "&#" counts as one more.)
        let long = chain + 3 + (s.components(separatedBy: "&#").count - 1)
        // Read as iOS reads it: fewer than two lone tildes (one has no partner), a message made to be slow, and one whose run
        // would reach 100, since iOS reads tildes a hundred at a time and what is left over of a longer run can strike (review 2).
        guard lone.count >= 2, long < 100, lone.count * long <= 100_000 else {
            return (try? AttributedString(markdown: s, options: options)) ?? AttributedString(s)
        }
        var text = String.UnicodeScalarView()
        for i in u.indices {
            if lone.contains(i) { text.append(contentsOf: repeatElement(tilde, count: long)) } else { text.append(u[i]) }
        }
        guard let read = try? AttributedString(markdown: String(text), options: options) else { return AttributedString(s) }
        // Every `long` in a run is one lone tilde; what is left over was always there.
        func back(_ v: String) -> String {
            var out = String.UnicodeScalarView()
            var run = 0
            func close() { if run > 0 { out.append(contentsOf: repeatElement(tilde, count: run / long + run % long)); run = 0 } }
            for c in v.unicodeScalars { if c == tilde { run += 1 } else { close(); out.append(c) } }
            close()
            return String(out)
        }
        var out = AttributedString()
        for run in read.runs {
            var marks = run.attributes
            if let url = marks.link { marks.link = URL(string: back(url.absoluteString)) ?? url }
            // By code point: by character, an accent after a link or code takes the last letter out of it.
            out.append(AttributedString(back(String(String.UnicodeScalarView(read.unicodeScalars[run.range]))), attributes: marks))
        }
        return out
    }

    // A message's text as a bubble draws it: what iOS reads as inline Markdown, with the message's own line breaks kept,
    // and plain web links made tappable (links only: not phone numbers or dates).
    static func messageText(_ s: String) -> AttributedString {
        var out = inlineMarkdown(s)
        // A Markdown link can put any address behind friendly words (a phone call, another app), so only web addresses
        // stay links; the words stay as text.
        let hidden = out.runs.compactMap { run in run.link.flatMap { isWebLink($0) ? nil : run.range } }
        for range in hidden { out[range].link = nil }
        // kosmos#10659: a pipe at a table cell's edge (its run of pipes followed by a space, a line's end or the text's end) is
        // not part of an address; one inside an address ("family=Roboto|Open+Sans") is, and keeps main's reading.
        // Foundation's Markdown links some bare addresses itself (one with a path or query), and takes an edge pipe in:
        // "|https://b.example/p?q=1|" gave https://b.example/p?q=1%7C (measured on main). Such a link, whose words are its
        // address with its percent-encoding read back, loses the pipes its words end in, from its words and from its
        // address. A link with words of its own ("[site|](...%7C)") is the writer's, and is left as written.
        var trimmed: [(keep: Range<AttributedString.Index>, pipes: Range<AttributedString.Index>, url: URL)] = []
        for run in out.runs {
            guard let url = run.link else { continue }
            let words = Array(out[run.range].unicodeScalars)
            var k = 0
            while k < words.count, words[words.count - 1 - k] == "|" { k += 1 }
            guard k > 0, k < words.count else { continue }
            let address = url.absoluteString
            let tail = String(repeating: "%7C", count: k)
            guard address.uppercased().hasSuffix(tail), let kept = URL(string: String(address.dropLast(tail.count))),
                  kept.absoluteString.removingPercentEncoding == String(String.UnicodeScalarView(words.dropLast(k))) else { continue }
            let cut = out.unicodeScalars.index(run.range.upperBound, offsetBy: -k)
            trimmed.append((run.range.lowerBound..<cut, cut..<run.range.upperBound, kept))
        }
        for t in trimmed { out[t.keep].link = t.url; out[t.pipes].link = nil }
        let plain = String(out.characters)
        // The detector finds no link at all in an address with a pipe hard after it (`|https://a.example|`; measured:
        // "https://a.example|" gives nothing, "|https://a.example" gives it), so it reads the text with each edge pipe as a
        // space. One UTF-16 unit for one, so every range it gives is the same range in `plain`.
        var scan = plain
        if plain.unicodeScalars.contains("|") {
            var scalars = Array(plain.unicodeScalars)
            var edge = true   // whether the pipes from here on end at a space or the text's end
            for i in scalars.indices.reversed() {
                if scalars[i] != "|" { edge = scalars[i].properties.isWhitespace; continue }
                if edge { scalars[i] = " " }
            }
            scan = String(String.UnicodeScalarView(scalars))
        }
        if let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) {
            for match in detector.matches(in: scan, range: NSRange(scan.startIndex..., in: scan)) {
                guard let url = match.url, isWebLink(url), let range = Range(match.range, in: plain),
                      let lower = AttributedString.Index(range.lowerBound, within: out),
                      let upper = AttributedString.Index(range.upperBound, within: out),
                      out[lower..<upper].link == nil else { continue }
                out[lower..<upper].link = url
            }
        }
        return out
    }

    // The links a message's bubble shows, in order, for VoiceOver's actions.
    static func messageLinks(_ s: String) -> [URL] { links(in: messageTextKept(s)) }   // kosmos#9639: kept by text

    // One link split into runs by its styling counts once. Foundation's Markdown leaves addresses and link words
    // unstyled today (measured), so no message reaches this yet; it holds if that changes.
    static func links(in text: AttributedString) -> [URL] {
        var out: [URL] = []
        var last: URL?
        for run in text.runs {
            if let url = run.link, url != last { out.append(url) }
            last = run.link
        }
        return out
    }

    // The board's own longest message (engine/chat.js MAX_MESSAGE), counted as it counts: UTF-16 units of the message
    // with its runs of spaces and line breaks made single spaces (cleanMessage).
    static let maxMessage = 10000
    static func fitsBoard(_ text: String) -> Bool {
        let said = sameWords(text)
        return !said.isEmpty && said.utf16.count <= maxMessage
    }

    // kosmos#7346 review: with no send arrow to grey out, a Send key that cannot send says why. Nil when nothing stops
    // it, or when there is nothing to send (an empty box says nothing). `said` is sendWords: the words, or the files' names.
    static let tooLongLine = "This message is too long to send. Shorten it or send it in two."
    static let sendWaitWords = "Waiting for the last words."
    static let sendStopDictating = "Stop dictating first."
    // kosmos#9923: a file's address on this phone, pasted as words. Paste puts the address in the box when the
    // clipboard holds a file's address, and the file itself is dropped (measured on an iOS 27 simulator with a PDF and
    // its file URL on the clipboard; the reported address was under /var/mobile/Library/SMS). The first Send is held
    // with this line; trying again on the same words sends them (`warned`), for words that only quote such an address,
    // such as a crash report.
    static let phoneFileLine = "This is a file's place on your phone, not the file, so agents cannot open it. Add the file with + and Files instead; from Messages, save it to Files first. Or try again to send these words as they are."
    // Whether this Send follows the phone-file line shown for these same words. `warnedText` is the words that line was
    // last shown for; the composer keeps it apart from its other held reasons, so a later reason does not undo it, and
    // clears it on an edit or a send.
    static func phoneFileWarned(warnedText: String?, text: String) -> Bool { warnedText == text }
    // The scheme in any case, the path as written: iOS writes these folders in lower case, so an upper-case path is not
    // one it handed over.
    static func holdsPhoneFileAddress(_ s: String) -> Bool {
        s.range(of: #"(?<![A-Za-z0-9+.-])(?i:file)://(/private)?/var/(mobile|containers)/"#, options: .regularExpression) != nil
    }
    static func dmSendBlocked(said: String, files: Int, uploading: Int, dictating: Bool, finishing: Bool,
                              warned: Bool = false) -> String? {
        guard !sameWords(said).isEmpty else { return nil }
        if finishing { return sendWaitWords }
        if dictating { return sendStopDictating }
        if !warned && holdsPhoneFileAddress(said) { return phoneFileLine }
        if files > 0 && uploading > 0 { return stillAddingLine }
        if !fitsBoard(said) { return tooLongLine }
        return nil
    }
    static let roomNotReadLine = "The room is still loading. Try again in a moment."
    static let roomOnlyMentionLine = "Add your words after the @name."
    static func roomPostBlocked(words: String, mentionOnly: Bool, read: Bool, files: Int, uploading: Int,
                                dictating: Bool, finishing: Bool, warned: Bool = false) -> String? {
        guard !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        if finishing { return sendWaitWords }
        if dictating { return sendStopDictating }
        if !warned && holdsPhoneFileAddress(words) { return phoneFileLine }
        if files > 0 && uploading > 0 { return stillAddingLine }
        if !read { return roomNotReadLine }
        if mentionOnly { return roomOnlyMentionLine }
        if files > maxFiles { return uploadRefusal(size: nil, waiting: maxFiles) }
        return nil
    }

    // A message's words with every run of whitespace one space and the ends trimmed: how the board compares and counts
    // (cleanMessage), and how a sent message is matched to the row the Mac kept (which keeps line breaks but tidies them).
    static func sameWords(_ s: String) -> String {
        s.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    // A message, as the board's own composer posts it ({text}, and `attachments` with the ids of the files it carries,
    // kosmos#7071). nil for a name the app does not accept, a message the board would not take, or more files than a
    // message can carry.
    static func sendRequest(mac: URL, session: String, text: String, attachments: [String] = [], replyTo: String? = nil,
                            captions: [String: String] = [:]) -> URLRequest? {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard isAgentSession(session), fitsBoard(said), attachments.count <= maxFiles,
              attachments.allSatisfy(isAttachmentId) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/thread", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: [String: Any] = ["text": said]
        if !attachments.isEmpty { body["attachments"] = attachments }
        // kosmos#10470: a caption only for a file this message carries; none, and the field is not sent.
        let written = captions.filter { attachments.contains($0.key) && !$0.value.isEmpty }
        if !written.isEmpty { body["captions"] = written }
        // kosmos#7083: the message this answers, by its `at` (the board's own form, #4256).
        if let replyTo, !replyTo.isEmpty { body["reply_to"] = replyTo }
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return r
    }

    struct ChatRow: Equatable, Identifiable {
        enum Who: Equatable { case person, agent, kosmos }
        // What this first part does not draw, so the chat shows Mona Lisa's way-through row in its place
        // (slice 3a spec, "The way through").
        // A question stays marked .question / .permission even where the chat now draws its buttons (#7016): the chat
        // keys its buttons on it, and a notification's Reply reads it to refuse while a question is up (#7017,
        // NotificationAction.standingQuestion), so the marking is load-bearing for both.
        enum WayThrough: Equatable { case question, permission, attachment, draft }
        // kosmos#10857: the wake "hello" Kosmos sends for the person when an agent is started (the board's dmRow wake
        // shape, kosmos#10835), drawn as Kosmos's line in the board's words. How far it got: only `placed` says it was said.
        enum Wake: Equatable { case placed, unconfirmed, notReached(String?) }
        let id: String
        // The Mac's own time for the row, as it sent it: a sent message is matched to its row by it.
        let atRaw: String?
        let at: Date?
        let text: String
        let who: Who
        // Under a message of the person's, the Mac's verdict when it is not "reached the agent": "Message failed to
        // deliver" (it could not deliver it; the board's dmFailedLine, kosmos#7136), "Not sent" (a copy the Mac kept as
        // one, duplicateOf), or "Not confirmed" (it may have arrived: the board's "could not confirm", where sending again
        // may duplicate it). nil when it reached the agent, and when the Mac holds it to send itself (kosmos#11466).
        var notSent: String? = nil
        var wayThrough: WayThrough? = nil
        // The Mac's own reason. Under a failed message it is only heard (the board keeps it to the line's tooltip, #6720).
        var because: String? = nil
        // A message the Mac could not deliver: not a copy the Mac already marked as one (duplicateOf), and not a menu
        // answer (its words are not what was typed).
        var resendable = false
        // kosmos#7136: the Mac keeps `retryable` on a row it will take back through retry_of, and serves `retrying` while
        // one is being sent again.
        var retryable = false
        var retrying = false
        // Sent again only as the board does (dmFailedLine): the same row, through retry_of, which the Mac takes only for
        // plain words, so never a reply or a message with files. The newest-only half needs the thread (failedLine).
        var canSendAgain: Bool {
            who == .person && notSent == Board.failedWords && resendable && retryable && replyTo == nil && attachments.isEmpty
                && wayThrough != .attachment && !(atRaw ?? "").isEmpty
        }
        // kosmos#7016: the Mac's reading of a permission prompt on a question row, and whether a question is the agent's
        // own reported words (which take no buttons, as on the board).
        var permission: Permission? = nil
        // kosmos#8952 slice (c): a permission prompt too long to show whole (its box top scrolled away), which can only be
        // refused from here: its own No, and the identity a press names.
        var denyOnly: DenyOnly? = nil
        var reported = false
        // kosmos#7016 part 2: the files on the row, in the order sent (the board's pjFiles).
        var attachments: [Attachment] = []
        // kosmos#7083: the `at` of the message this one answers (the board's DM reply, #4256), and the reaction pills on
        // it (#3650).
        var replyTo: String? = nil
        var reactions: [ChatReaction] = []
        // Who sent it, as the Mac names it (nil: the person, or Kosmos's own line).
        var from: String? = nil
        // kosmos#7614 (Mona Lisa's routes, review 5): a row from a rolled-over, earlier part of the conversation, which
        // is kept as it was, so it cannot be deleted (the route answers 409); Delete is not offered on it, as on the board.
        var earlierPart = false
        // kosmos#7864: the link preview the Mac attached to the row (its withPreviews), drawn under the bubble.
        var preview: LinkPreview? = nil
        // kosmos#8958: on an unsent draft (Kosmos's own row, draft: true), the id the Mac dismisses it by.
        var draftId: String? = nil
        // kosmos#10699: answers an agent offered on its reply (kosmos reply --option), drawn as buttons (openOptionsRow).
        var options: [String] = []
        // kosmos#10699: a row sent for the person without their typing it (the board's wake hello): not their answer.
        var automatic = false
        // kosmos#10857: set on the wake hello (who is then .kosmos); nil on every other row.
        var wake: Wake? = nil
        // kosmos#11129: Kosmos's own notice in the agent's name (`kosmos: true` on an agent's row), which takes no pin (the
        // server's chatpins skips it, and the board's menu offers none).
        var kosmosNotice = false
        // Reply and reactions only on this agent's own messages, not a question (server.js: a reply_to must be the
        // agent's or the person's, never a question; chat.reactDirect: only `from === name`), as the board's hover bar.
        func answerable(by session: String) -> Bool {
            who == .agent && from == session && atRaw != nil && wayThrough != .question && wayThrough != .permission
        }
    }

    /* kosmos#7864: a link's preview as the Mac sends it on a row (server.js withPreviews, #357): the page's site, title and
       words, and its picture as the Mac's own /api/unfurl/image path, so the phone never talks to the site. The board's
       pjPreviewCard's rules: an http(s) address; at least a title, words or a picture; the title falls back to the
       address and the site to its host. */
    struct LinkPreview: Equatable {
        let url: URL
        let site: String
        let title: String
        let description: String?
        let image: String?
    }
    static func parseLinkPreview(_ raw: Any?) -> LinkPreview? {
        guard let o = raw as? [String: Any], let s = o["url"] as? String, s.range(of: #"^https?://"#, options: .regularExpression) != nil,
              let url = URL(string: s), let host = url.host, !host.isEmpty else { return nil }
        func words(_ key: String, _ cap: Int) -> String? {
            guard let w = (o[key] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !w.isEmpty else { return nil }
            return String(w.prefix(cap))
        }
        let title = words("title", 300)
        let description = words("description", 500)
        let image = (o["image"] as? String).flatMap { $0.hasPrefix("/api/unfurl/image?url=") && isBoardPath($0) ? $0 : nil }
        guard title != nil || description != nil || image != nil else { return nil }
        // The board's fallback, new URL(url).host, keeps a port; so does this.
        let siteFallback = url.port.map { host + ":\($0)" } ?? host
        return LinkPreview(url: url, site: words("site", 120) ?? siteFallback, title: title ?? s, description: description, image: image)
    }

    // kosmos#7864: what VoiceOver says for a link preview inside a message: the title and the address's own host (never
    // the page's site name, which a page can make up: by ear there is no address to check it against).
    static func linkPreviewSpoken(_ p: LinkPreview) -> String {
        let host = linkHost(p.url)
        let head = p.title == host ? "Link: " + p.title : "Link: " + p.title + ", " + host
        // The page's words too, as a sighted person reads them under the title, shortened as the card's three lines are.
        guard let words = p.description else { return head }
        return head + ". " + (words.count > 160 ? String(words.prefix(160)) + "\u{2026}" : words)
    }
    // kosmos#10605: the links VoiceOver can open from one message, in order, each with the name its button says: the
    // message's own links, then the preview card's address unless one of the message's links already opens that site.
    // Numbered when there is more than one, named by the address's host and port (linkHost, as the sheet shows it).
    // Built here so the names are tested, and so every place that offers them names them alike: a sent bubble, a sending
    // or failed one, a files message's cards, a whole room post, and a table where no Links sheet is above.
    struct LinkChoice: Equatable {
        let name: String
        let url: URL
    }
    // The one VoiceOver action that lists a message's links, however many, so Reply and the reactions are not pushed under
    // one action per link; and the heading of the sheet it opens. The Android chat's words (kosmos#8046, tablelinks-8046).
    static let linksActionName = "Links in this message"
    static let linksTitle = "Links"
    static func linkChoices(_ urls: [URL]) -> [LinkChoice] { linkChoices(items: urls.map { ($0, nil) }) }
    // kosmos#12082: with each link's own words after its host when it has them ("Open link 2 to github.com: release
    // notes"), so links to one site do not sound alike. The host comes straight after the number, always, so words a
    // message writes ("notes, to github.com") cannot stand where it is read. The Android sheet's ChatMarkdown.linkLabels;
    // the cases both read are test-support/linkwords-12082-cases.json.
    static func linkChoices(items links: [(url: URL, words: String?)]) -> [LinkChoice] {
        links.enumerated().map { i, l in
            LinkChoice(name: "Open link" + (links.count > 1 ? " \(i + 1)" : "") + " to " + linkHost(l.url) + (l.words.map { ": " + $0 } ?? ""),
                       url: l.url)
        }
    }
    static func messageLinkChoices(_ text: String, preview: LinkPreview?) -> [LinkChoice] {
        let links = linkItems(in: messageTextKept(text))
        let hostKey = { (u: URL) in (u.host ?? "").lowercased().replacingOccurrences(of: #"^www\."#, with: "", options: .regularExpression) }
        // Named from the address it opens, never from the page's own site name, which a page can make up; for the same
        // reason the card's address is read with no words (its title is the page's).
        let card = preview.flatMap { p in links.contains { hostKey($0.url) == hostKey(p.url) } ? nil : p.url }
        return linkChoices(items: links + (card.map { [($0, nil)] } ?? []))
    }
    // kosmos#12082: a text's links in order, as links(in:) finds them, each with its own words as drawn (linkWords).
    static func linkItems(in text: AttributedString) -> [(url: URL, words: String?)] {
        var out: [(url: URL, shown: String)] = []
        var last: URL?
        for run in text.runs {
            if let url = run.link {
                let shown = String(text[run.range].characters)
                if url == last, !out.isEmpty { out[out.count - 1].shown += shown } else { out.append((url, shown)) }
            }
            last = run.link
        }
        return out.map { ($0.url, linkWords($0.shown, url: $0.url)) }
    }
    // kosmos#12082: the longest a link's words are read, in unicode scalars (Android counts code points alike).
    static let linkWordsMax = 60
    // A link's own words as the links list reads them: its drawn characters (so emphasis marks are not words), runs of
    // spaces made one, trimmed, cut to linkWordsMax then an ellipsis. Nil when there are none, or when they are only the
    // address (the url, as given or with its percent-encoding read back, without its scheme, a leading www. or a trailing
    // slash, or the host), so a bare address reads as before. Android's ChatMarkdown.linkWords.
    static func linkWords(_ shown: String, url: URL) -> String? {
        let w = shown.replacingOccurrences(of: "[ \\t\\n\\u000B\\f\\r\\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000]+",
                                           with: " ", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !w.isEmpty else { return nil }
        let bare = { (s: String) -> String in
            var b = s.lowercased().replacingOccurrences(of: "^[a-z][a-z0-9+.-]*://", with: "", options: .regularExpression)
            if b.hasPrefix("www.") { b.removeFirst(4) }
            while b.hasSuffix("/") { b.removeLast() }
            return b
        }
        // The address as given, and with its percent-encoding read back: Foundation hands a bare address's URL back
        // encoded ("/wiki/Caf%C3%A9") while its drawn words are as typed ("/wiki/Café").
        let a = url.absoluteString
        let address: Set<String> = [bare(a), bare(a.removingPercentEncoding ?? a), bare(linkHost(url))]
        if address.contains(bare(w)) || address.contains(bare(w.removingPercentEncoding ?? w)) { return nil }
        let scalars = w.unicodeScalars
        guard scalars.count > linkWordsMax else { return w }
        var cut = String(String.UnicodeScalarView(scalars.prefix(linkWordsMax)))
        while let c = cut.last, c.isWhitespace { cut.removeLast() }
        return cut + "\u{2026}"
    }

    // An address's own host, with its port when it has one.
    static func linkHost(_ url: URL) -> String {
        let host = url.host ?? url.absoluteString
        return url.port.map { host + ":\($0)" } ?? host
    }
    // The card's top line: the page's site name, and the real host after it when the two differ (case and www. aside).
    static func linkPreviewSiteLine(_ p: LinkPreview) -> String {
        let host = linkHost(p.url)
        let key = { (s: String) in s.lowercased().replacingOccurrences(of: #"^www\."#, with: "", options: .regularExpression) }
        return key(p.site) == key(host) ? p.site : p.site + " \u{00B7} " + host
    }

    // A reaction pill on a chat message: the room's Board.Reaction shape (BoardRoom.swift), kept here because not every
    // suite that compiles the chat compiles the room.
    struct ChatReaction: Equatable {
        let emoji: String
        let count: Int
        let mine: Bool
    }

    // The Mac's pills (`{emoji, count, who, mine}`), from a read or a react answer.
    static func parseReactions(_ raw: Any?) -> [ChatReaction] {
        (raw as? [Any] ?? []).compactMap { $0 as? [String: Any] }.compactMap { x in
            guard let e = x["emoji"] as? String, !e.isEmpty else { return nil }
            return ChatReaction(emoji: e, count: max(1, integer(x["count"]) ?? 1), mine: isTrue(x["mine"]))
        }
    }

    // kosmos#7419 (Mona Lisa's design, 10-27): the long-press sheet's seven, Josh's three first, then the four a work room
    // uses most (seen, done, funny, celebrate); all seven are in the board's own list (PJ_EMOJI).
    static let quickReactions = ["\u{1F44D}", "\u{2764}\u{FE0F}", "\u{1F525}", "\u{1F602}", "\u{1F440}", "\u{2705}", "\u{1F389}"]

    // MARK: Replying and reacting (kosmos#7083; the board's DM reply #4256 and reactions #3650)

    // POST /api/agent/<name>/thread/react {at, emoji}: toggles the person's reaction on one of the agent's messages.
    static func reactRequest(mac: URL, session: String, at: String, emoji: String) -> URLRequest? {
        guard isAgentSession(session), !at.isEmpty, !emoji.isEmpty else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/thread/react", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["at": at, "emoji": emoji])
        return r
    }

    enum ReactResult: Equatable { case reacted(at: String, pills: [ChatReaction]), refused(String) }

    // `{ok, at, reactions}`, or the Mac's reason (`because`, or `error` from the route), else the board's sentence.
    static func reactResult(status: Int, body: Data?) -> ReactResult {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if (200...299).contains(status), isTrue(obj?["ok"]), let at = obj?["at"] as? String {
            return .reacted(at: at, pills: parseReactions(obj?["reactions"]))
        }
        if status != 0, let why = (obj?["because"] as? String) ?? (obj?["error"] as? String), !why.isEmpty { return .refused(sentence(why)) }
        return .refused("We could not react to that just now.")
    }

    // A react answer's pills put on the one row they belong to (by its `at`), so the chat repaints that row at once.
    static func withReactions(_ rows: [ChatRow], at: String, pills: [ChatReaction]) -> [ChatRow] {
        rows.map { r in
            guard r.atRaw == at, r.who == .agent else { return r }
            var changed = r
            changed.reactions = pills
            return changed
        }
    }
    static func withReactions(_ thread: Thread, at: String, pills: [ChatReaction]) -> Thread {
        Thread(rows: withReactions(thread.rows, at: at, pills: pills), olderCount: thread.olderCount, choices: thread.choices, pinned: thread.pinned, pinKnown: thread.pinKnown)
    }

    // MARK: An unsent draft (kosmos#8958; the board's dm-draft, kosmos#6717)

    // Text Kosmos took out of the agent's input box, where it sat unsent and kept messages from reaching it. Nothing
    // sends it: the person puts it in the message box or dismisses it. The board's words.
    static let draftBand = "This text sat unsent in its input box and kept messages from reaching it, so Kosmos took it out and saved it here. It was not sent."
    static let draftUse = "Put in the message box"
    static let draftDismiss = "Dismiss"
    static let draftDismissFailed = "Kosmos could not dismiss that draft. Try again."
    // Said when the words make the box longer than one message (a draft can be longer than maxMessage), as the board says.
    static let draftTooLong = "This is longer than one message can be. Send it in parts."
    // Only the length, counted as fitsBoard counts it, so an empty box is not "too long".
    static func overOneMessage(_ text: String) -> Bool { sameWords(text).utf16.count > maxMessage }

    // The Mac's draft ids (server.js refuses any other shape).
    static func draftId(_ raw: Any?) -> String? {
        guard let s = raw as? String, s.range(of: #"^[0-9a-f]{12}$"#, options: .regularExpression) != nil else { return nil }
        return s
    }

    // POST /api/agent/<name>/unsent-draft/dismiss {id}.
    static func draftDismissRequest(mac: URL, session: String, id: String) -> URLRequest? {
        guard isAgentSession(session), let id = draftId(id) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/unsent-draft/dismiss", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["id": id])
        return r
    }

    // Gone either way: 200 dismissed, or 404 already dismissed (the board's dmDraftDismiss). Anything else, or no answer,
    // and it stays.
    static func draftDismissed(status: Int) -> Bool { (200...299).contains(status) || status == 404 }

    // The draft's words in the message box, after what is already typed (on a new line), as the board's dmDraftUse.
    static func usingDraft(_ typed: String, words: String) -> String {
        guard !typed.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return words }
        return typed.replacingOccurrences(of: #"\s+$"#, with: "", options: .regularExpression) + "\n" + words
    }

    // The dismissed draft taken out at once (the next read confirms).
    static func withoutDraft(_ thread: Thread, id: String) -> Thread {
        Thread(rows: thread.rows.filter { $0.draftId != id }, olderCount: thread.olderCount, choices: thread.choices, pinned: thread.pinned, pinKnown: thread.pinKnown)
    }

    // MARK: Deleting the person's own message (kosmos#7614, Josh 10-30; the routes are Mona Lisa's, contract on the card)

    // The same words as the board's confirm, so both apps ask the same question (agreed 10-30).
    static let deleteConfirmTitle = "Delete this message?"
    static let deleteConfirmBody = "It goes from this conversation for everyone. Agents who already read it still remember it, and Kosmos tells them you withdrew it."
    static let deleteConfirmYes = "Delete"
    static let deleteConfirmNo = "Keep it"

    // POST /api/agent/<name>/thread/delete {at}: the person's own message in a direct conversation, named by its `at`.
    static func deleteRequest(mac: URL, session: String, at: String) -> URLRequest? {
        guard isAgentSession(session), !at.isEmpty else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/thread/delete", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["at": at])
        return r
    }

    // `told` names the agents sent the one-line "withdrawn" note (empty when none had been given the message).
    // kosmos#7614 (Mona Lisa's routes): `gone` is a 404 that says `gone: true`, the message already deleted (another
    // tab, the board): the row goes, as on a delete. Any other 404 (a renamed agent, say) is a refusal like the rest.
    enum DeleteResult: Equatable { case deleted(told: [String]), gone, refused(String) }
    static let deleteGoneNote = "That message was already gone."   // the board's own toast, word for word

    // Both routes answer alike: 200 {deleted: true, told}; a 404 with gone: true is .gone; else the route's `error`
    // (403 not yours, any other 404, 409 an earlier part of the conversation, two at one time, or being sent again), as
    // a sentence; no answer at all, the board's own fallback sentence.
    static func deleteResult(status: Int, body: Data?) -> DeleteResult {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if (200...299).contains(status), isTrue(obj?["deleted"]) {
            return .deleted(told: (obj?["told"] as? [Any])?.compactMap { $0 as? String } ?? [])
        }
        if status == 404, isTrue(obj?["gone"]) { return .gone }
        if status != 0, let why = (obj?["error"] as? String) ?? (obj?["because"] as? String), !why.isEmpty { return .refused(sentence(why)) }
        return .refused("We could not delete that just now.")
    }

    // The line under the composer after a delete: only when an agent had already read it (the card's promise is that Kosmos
    // tells them), naming them by their shown names; nothing to say when none had.
    static func deletedNote(told: [String], names: [String: String]) -> String? {
        let shown = told.map { names[$0] ?? $0 }
        guard !shown.isEmpty else { return nil }
        let list = shown.count == 1 ? shown[0] : shown.dropLast().joined(separator: ", ") + " and " + shown.last!
        return "Deleted. \(list) had already read it, so Kosmos told them you withdrew it."
    }

    // Only the person's own messages can be deleted (the route refuses the rest with 403): a row of theirs with an `at`.
    static func canDelete(_ row: ChatRow) -> Bool { row.who == .person && !(row.atRaw ?? "").isEmpty && !row.earlierPart }

    // The deleted message taken out of what the chat shows at once (the next read confirms): only the person's own row
    // with that `at`, never an agent's that happens to share the time.
    static func withoutMessage(_ rows: [ChatRow], at: String) -> [ChatRow] { rows.filter { !($0.atRaw == at && $0.who == .person) } }
    static func withoutMessage(_ thread: Thread, at: String) -> Thread {
        Thread(rows: withoutMessage(thread.rows, at: at), olderCount: thread.olderCount, choices: thread.choices, pinned: thread.pinned, pinKnown: thread.pinKnown)
    }

    // MARK: A direct conversation's current decision (kosmos#11129; the board's kosmos#11115, PR #11128)

    // The thread read's `pinned`: { at, from, by, setAt, excerpt, cut }. `from` is '' for the person's message and the
    // agent's name for its own; `by` is "the person", an agent's name, or '' for a process nobody could name. `cut` is the
    // server's word on whether the excerpt is shortened; a pin kept before it said so has none (nil).
    struct DMPin: Equatable {
        let at: String
        let from: String
        let by: String
        let setAt: String
        let excerpt: String
        let cut: Bool?
    }
    // The excerpt's length in code points (engine/chatpins.js EXCERPT_MAX, the board's DM_PIN_EXCERPT).
    static let dmPinExcerptMax = 280
    static let dmPinUndoSeconds: TimeInterval = 8   // the board's setTimeout(expire, 8000)

    // A pin is read only with a time to name it by, as the board's dmPinSet.
    static func parseDMPin(_ any: Any?) -> DMPin? {
        guard let p = any as? [String: Any], let at = p["at"] as? String, !at.isEmpty else { return nil }
        return DMPin(at: at, from: p["from"] as? String ?? "", by: p["by"] as? String ?? "", setAt: p["setAt"] as? String ?? "",
                     excerpt: p["excerpt"] as? String ?? "", cut: p["cut"] as? Bool)
    }
    // One pin from another: its message and when it was set (the board's dmPinKey).
    static func dmPinKey(_ p: DMPin) -> String { [p.at, p.from, p.setAt].joined(separator: "|") }
    // Whether the excerpt may be shortened: the server's `cut`, else judged by length as the board does (Array.from counts
    // code points, so unicodeScalars here).
    static func dmPinMayBeCut(_ p: DMPin) -> Bool { p.cut ?? (p.excerpt.unicodeScalars.count >= dmPinExcerptMax) }

    // kosmos#11146: the strip's race rules, decided here so the logic suite can run them (ChatView only applies them).
    // A pin arriving (from a read, a pin's answer or an Undo's) for the strip showing `shown`: it ends a waiting Undo when
    // it is a pin and that Undo's re-pin is not on its way (the board's dmPinSet: that Undo would bring back a decision
    // already replaced); it changes the strip only when it differs, and no pin closes the strip.
    struct DMPinApply: Equatable { let pin: DMPin?; let endsUndo: Bool; let changed: Bool; let closes: Bool }
    static func dmPinApply(shown: DMPin?, incoming: DMPin?, undoToken: Int?, undoBusy: Int?) -> DMPinApply {
        let endsUndo = incoming != nil && undoToken != nil && undoBusy != undoToken
        guard incoming != shown else { return DMPinApply(pin: shown, endsUndo: endsUndo, changed: false, closes: false) }
        return DMPinApply(pin: incoming, endsUndo: endsUndo, changed: true, closes: incoming == nil)
    }
    // An Unpin answered done offers the Undo only while the strip is empty or still shows the pin taken off: a newer pin
    // shown meanwhile stays, with nothing to undo.
    static func dmUnpinOffersUndo(shown: DMPin?, unpinned: DMPin) -> Bool {
        shown == nil || shown.map(dmPinKey) == dmPinKey(unpinned)
    }
    // How long a request to move VoiceOver's focus to Undo or Unpin stands (ChatView): long enough for the strip to be
    // drawn and re-measured after the change, short enough that an unused request never lands on a later, unrelated pin.
    // A used request stands for the whole window too (ChatView's wantPinFocus says why). The length is judged, not measured.
    static let dmPinFocusWindow: TimeInterval = 1
    // How long after clearing VoiceOver's focus it is set (ChatView's setPinFocusSoon): enough for the clear to be drawn
    // first. Judged, not measured; well inside dmPinFocusWindow.
    static let dmPinFocusSet: TimeInterval = 0.05
    // An Undo's deadline: gone when another Undo (or none) has replaced it; wait while its re-pin is on its way; else it
    // expires.
    enum DMUndoDeadline: Equatable { case gone, wait, expire }
    static func dmUndoDeadline(token: Int, current: Int?, busy: Int?) -> DMUndoDeadline {
        guard current == token else { return .gone }
        return busy == token ? .wait : .expire
    }
    // A pin, Unpin, Undo or whole-message answer is used only under the account or computer (epoch) and the agent
    // (generation, bumped by resetPin) it was asked under.
    static func dmPinAnswerApplies(startedIn: Int, epoch: Int, startedGen: Int, gen: Int) -> Bool {
        startedIn == epoch && startedGen == gen
    }
    // A whole read keeps its ETag for the next read to name only when its pin was used. One whose pin was turned away
    // (it started before a pin, Unpin or Undo was answered) keeps none: named, its tag would answer 304 and the strip
    // would never take the pin that read carried (kosmos#11146, from #11129's round 9).
    static func dmPinReadTag(_ tag: String?, pinApplied: Bool) -> String? { pinApplied ? tag : nil }

    // The rows the board offers "Pin as the current decision" on (its hasDmPin): the person's own message with a time, not
    // from an earlier part (it has no ".rxns" there); or the agent's with a time that is not a question and not Kosmos's own
    // notice in its name. Never Kosmos's own line.
    static func dmPinOk(_ row: ChatRow) -> Bool {
        guard !(row.atRaw ?? "").isEmpty, !row.kosmosNotice else { return false }
        switch row.who {
        case .person: return !row.earlierPart
        case .agent: return row.wayThrough != .question && row.wayThrough != .permission
        case .kosmos: return false
        }
    }
    // The sender the pin names: '' for the person's row, the conversation's name for the agent's (the board's dmPinMessage).
    static func dmPinFrom(_ row: ChatRow, session: String) -> String { row.who == .person ? "" : session }
    // The row a pin names, among those shown, so opening the strip can go to it: same time, and the person's row for
    // from '' or an agent's otherwise. nil when it is not loaded.
    static func dmPinRow(_ p: DMPin, in rows: [ChatRow]) -> ChatRow? {
        rows.last { $0.atRaw == p.at && (p.from.isEmpty ? $0.who == .person : $0.who == .agent) }
    }

    // A pin as the Mac keeps one for `row`, pinned by the person now: the Debug sample chats' pins, and what the strip
    // shows after a pin whose answer carried no pin of its own, until the next read.
    static func localDMPin(_ row: ChatRow, session: String, now: Date = Date()) -> DMPin {
        let scalars = row.text.unicodeScalars
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return DMPin(at: row.atRaw ?? "", from: dmPinFrom(row, session: session), by: "the person", setAt: f.string(from: now),
                     excerpt: String(String.UnicodeScalarView(scalars.prefix(dmPinExcerptMax))), cut: scalars.count > dmPinExcerptMax)
    }

    // POST /api/agent/<name>/thread/pin { at, from?, ifNone?, agentRow? }. `from` nil asks for any one message at that time.
    static func dmPinRequest(mac: URL, session: String, at: String, from: String?, ifNone: Bool = false, agentRow: Bool = false) -> URLRequest? {
        guard isAgentSession(session), !at.isEmpty, at.count <= 64 else { return nil }   // chatpins AT_MAX
        var body: [String: Any] = ["at": at]
        if let from { body["from"] = from }
        if ifNone { body["ifNone"] = true }
        if agentRow { body["agentRow"] = true }
        return dmPinPost(mac: mac, path: "/api/agent/\(session)/thread/pin", body: body)
    }
    // POST .../thread/unpin { at, from }: only the pin shown comes off; a newer one stays (409, newer).
    static func dmUnpinRequest(mac: URL, session: String, at: String, from: String) -> URLRequest? {
        guard isAgentSession(session), !at.isEmpty, at.count <= 64 else { return nil }
        return dmPinPost(mac: mac, path: "/api/agent/\(session)/thread/unpin", body: ["at": at, "from": from])
    }
    private static func dmPinPost(mac: URL, path: String, body: [String: Any]) -> URLRequest {
        var r = URLRequest(url: URL(string: path, relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return r
    }
    // GET .../thread/pin: the whole of the pinned message, for a decision longer than its excerpt.
    static func dmPinWholeRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/thread/pin", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.timeoutInterval = 10   // the board's: a read that never answers ends as a failed one after 10 seconds
        return r
    }

    // A pin or Undo's answer (the board's dmPinSend): status 0 when none came.
    struct DMPinAnswer: Equatable {
        let status: Int
        let pin: DMPin?
        let replaced: Bool
        let newer: Bool
        var ok: Bool { (200..<300).contains(status) }
    }
    static func dmPinAnswer(status: Int, body: Data?) -> DMPinAnswer {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let ok = (200..<300).contains(status)
        return DMPinAnswer(status: status, pin: ok ? parseDMPin(obj?["pin"]) : nil, replaced: ok && obj?["replaced"] != nil && !(obj?["replaced"] is NSNull),
                           newer: !ok && (obj?["newer"] as? Bool) == true)
    }
    // An Unpin's answer: done, a newer decision left pinned (409 newer), or failed.
    enum DMUnpinAnswer: Equatable { case done, newer, failed }
    static func dmUnpinAnswer(status: Int, body: Data?) -> DMUnpinAnswer {
        if (200..<300).contains(status) { return .done }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        return (obj?["newer"] as? Bool) == true ? .newer : .failed
    }
    // The whole-message read, for the pin with `key` (the board's dmPinFetchWhole): its words, or that two messages now
    // share its time, or that it could not be read (another pin answered, no answer, or anything else).
    enum DMPinWhole: Equatable { case words(String), ambiguous, failed }
    static func dmPinWhole(status: Int, body: Data?, key: String) -> DMPinWhole {
        guard (200..<300).contains(status), let obj = body.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }),
              let p = parseDMPin(obj["pinned"]), dmPinKey(p) == key else { return .failed }
        if let w = obj["words"] as? String { return .words(w) }
        return (obj["ambiguous"] as? Bool) == true ? .ambiguous : .failed
    }

    // The board's words (web/index.html, kosmos#11115), so the phone and the board say one thing.
    static let dmPinHeading = "Current decision"
    static let dmPinAction = "Pin as the current decision"
    static let dmUnpinned = "Unpinned the current decision."
    static let dmRepinned = "Pinned the current decision again."
    static let dmUnpinNewer = "A newer decision was pinned meanwhile, so it was left pinned."
    static let dmUnpinFailed = "We could not unpin it. Try again."
    static func dmPinned(replaced: Bool) -> String {
        replaced ? "Pinned as the current decision, in place of the one before." : "Pinned as the current decision."
    }
    static func dmPinRefusal(_ a: DMPinAnswer) -> String {
        if a.newer { return "A newer decision was pinned meanwhile, so the earlier one was not put back." }
        return a.status == 404 ? "That message is no longer in this conversation, so it cannot be pinned."
            : a.status == 409 ? "Two messages here share that time, so we could not tell which one to pin."
            : "We could not pin it. Try again."
    }
    // The opened strip's line when the words shown are not the whole message (the board's .pj-pin-short).
    static func dmPinShortened(_ whole: DMPinWhole?) -> String {
        switch whole {
        case .ambiguous: return "Shortened to its first \(dmPinExcerptMax) characters: two messages now share its time, so the whole one cannot be told apart."
        case .failed: return "Shortened to its first \(dmPinExcerptMax) characters: the whole message could not be read just now. Close it and open it again to try again."
        default: return "Shortened: reading the whole message."
        }
    }
    // Who wrote it and who pinned it, by the names the chat shows (the board's dmWho): the conversation's agent by its shown
    // name, any other sender (an earlier name) as the Mac names it.
    static func dmPinWho(_ p: DMPin, session: String, name: String) -> String {
        p.from.isEmpty ? "You" : (p.from == session ? name : p.from)
    }
    static func dmPinBy(_ p: DMPin, session: String, name: String) -> String {
        if p.by == "the person" { return "pinned by you" }
        if p.by.isEmpty { return "pinned" }
        return "pinned by " + (p.by == session ? name : p.by)
    }

    // pjReplyWords: the first non-empty line, at most two marks on a letter, cut to 80 code points with an ellipsis.
    static func replyWords(_ text: String) -> String {
        // JavaScript's trim: whitespace, line ends (a \r of CRLF) and the byte-order mark.
        let trim = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{FEFF}"))
        let line = text.components(separatedBy: "\n").map { $0.trimmingCharacters(in: trim) }.first { !$0.isEmpty } ?? ""
        var scalars: [Unicode.Scalar] = []
        var marks = 0
        for u in line.unicodeScalars {
            let isMark = [.nonspacingMark, .spacingMark, .enclosingMark].contains(u.properties.generalCategory)
            marks = isMark ? marks + 1 : 0
            if isMark && marks > 2 { continue }
            scalars.append(u)
        }
        guard scalars.count > 80 else { return String(String.UnicodeScalarView(scalars)) }
        let cut = String(String.UnicodeScalarView(scalars.prefix(80)))
        return cut.replacingOccurrences(of: "\\s+$", with: "", options: .regularExpression) + "\u{2026}"
    }

    // pjDropSelfName: an agent's own name at the start of its message ("Dana: ...", "**Dana**: ...", "Dana - ..."), which
    // the strip and the header already say beside the gist. Exact case, longest name first; kept when nothing follows.
    static func dropSelfName(_ words: String, names: [String]) -> String {
        let sorted = names.map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.sorted { $0.count > $1.count }
        // [0-9], not \\d: ICU's \\d is any digit, JavaScript's only ASCII.
        let sep = "(?:[ \\t]*:(?![/0-9])|[ \\t]+[\u{2013}\u{2014}-](?=[ \\t]))"
        for name in sorted {
            let q = NSRegularExpression.escapedPattern(for: name)
            // The board's one pattern, in two (ICU does not match a backreference to a group that took no part).
            let patterns = ["^[ \\t]*" + q + sep + "[ \\t]*", "^[ \\t]*(\\*\\*|__)" + q + "(?:" + sep + "[ \\t]*\\1|\\1" + sep + ")[ \\t]*"]
            for pattern in patterns {
                guard let re = try? NSRegularExpression(pattern: pattern),
                      let m = re.firstMatch(in: words, range: NSRange(words.startIndex..., in: words)),
                      let r = Range(m.range, in: words) else { continue }
                let rest = String(words[r.upperBound...]).replacingOccurrences(of: "^(?:[ \\t]*\\r?\\n)+", with: "", options: .regularExpression)
                if !rest.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return rest }
            }
        }
        return words
    }

    // pjReplyGist: what a reply strip and header say of a message: its first line (an agent's own leading name dropped),
    // else its first file's name, else "a message".
    static func replyGist(_ row: ChatRow, agentName: String = "", session: String = "") -> String {
        let raw = row.who == .agent ? dropSelfName(row.text, names: [agentName, session]) : row.text
        let words = replyWords(raw)
        if !words.isEmpty { return words }
        return row.attachments.first.map(\.name) ?? "a message"
    }

    // dmReplyAdjacency (#3745): a reply right under the message it answers, or right under another reply to the same
    // message whose header was left out, already reads that way, so its header is left out on screen (VoiceOver still
    // hears it). The ids of the rows whose header is left out.
    static func repliesUnderOriginal(_ rows: [ChatRow]) -> Set<String> {
        var hidden = Set<String>()
        var prevHid = false
        let ats = Set(rows.compactMap(\.atRaw))
        for (i, row) in rows.enumerated() {
            guard let target = row.replyTo, i > 0 else { prevHid = false; continue }
            let prev = rows[i - 1]
            let adjacent = prev.atRaw == target || (prev.replyTo == target && prevHid)
            if adjacent { hidden.insert(row.id) }
            // The board's DM_ROWS.has: always true here once adjacent (the original or a hidden reply to it is just above),
            // kept so the rule reads as the board's.
            prevHid = adjacent && ats.contains(target)
        }
        return hidden
    }

    // The Mac's two refusals that ask for the reply to go as a new message (server.js: its original gone, or a
    // conversation this computer does not keep); only these offer "Send as a new message".
    static func replyRefusedForGood(_ reason: String?) -> Bool {
        guard let reason else { return false }
        return reason.hasPrefix("That message is no longer in this conversation")
            || reason.hasPrefix("This conversation is not kept on this computer, so there is no message to reply to")
    }

    // The board's Press x (its reply strip), for a bubble that offers its own "Send as a new message" instead.
    static func withoutStripInstruction(_ reason: String) -> String {
        reason.replacingOccurrences(of: " Press \u{00D7} to send this as a new message.", with: "")
            .replacingOccurrences(of: "Press \u{00D7} to send this as a new message.", with: "")
    }

    // dmReplyAdjacency's `next`: pending replies, in order after the shown rows, whose header is left out (right under
    // their original, or under another left-out reply to it).
    static func pendingRepliesUnderOriginal(_ pending: [PendingSend], after rows: [ChatRow]) -> Set<String> {
        var hidden = Set<String>()
        let ats = Set(rows.compactMap(\.atRaw))
        var prevAt = rows.last?.atRaw
        var prevReplyTo = rows.last?.replyTo
        var prevHid = rows.last.map { repliesUnderOriginal(rows).contains($0.id) } ?? false
        for p in pending {
            guard let target = p.replyTo else { prevAt = nil; prevReplyTo = nil; prevHid = false; continue }
            let adjacent = prevAt == target || (prevReplyTo == target && prevHid)
            if adjacent { hidden.insert(p.id) }
            prevHid = adjacent && ats.contains(target)
            prevAt = nil
            prevReplyTo = target
        }
        return hidden
    }

    // dmReplyHead: what a message that answers another says about it. `olderLeft` is how many older messages are not
    // shown (the latest read's olderCount, or the earlier pages' remaining count once they are open).
    enum ReplyHead: Equatable { case answers(who: String, gist: String), furtherBack, unavailable }
    static func replyHead(to target: String?, in rows: [ChatRow], agentName: String, session: String = "", olderLeft: Int) -> ReplyHead? {
        guard let target else { return nil }
        if let orig = rows.first(where: { $0.atRaw == target }) {
            // kosmos#10857: a reply to the wake hello names Kosmos (the board's dmReplyWho).
            return .answers(who: orig.who == .person ? "You" : orig.wake != nil ? "Kosmos" : agentName, gist: replyGist(orig, agentName: agentName, session: session))
        }
        // "Further back" only when older messages are left out and the original is older than the oldest one here.
        let oldest = rows.compactMap(\.atRaw).min()
        if olderLeft > 0, let oldest, target < oldest { return .furtherBack }
        return .unavailable
    }

    // MARK: Files (kosmos#7016 part 2; the board's pjFiles, pjAttachmentCard, pjFileWord, pjSize)

    struct Attachment: Equatable {
        let id: String
        let name: String
        let type: String
        let size: Int?
        // image, pdf, text or other (anything else the Mac says is other).
        let kind: String
        // The Mac's own address for the file and for its first-page picture, only ever under /api/.
        let url: String
        let preview: String?
        // kosmos#9016: the Mac found a zip-based file's ending missing (engine/attachments.js incompleteZip), so it may be
        // cut short; the card says so (attachmentMeta). Absent on older Macs: not incomplete.
        var incomplete: Bool = false
        // kosmos#11014: the Mac no longer holds the file (engine/attachments.js withPresence, kosmos#10780): "backup" when
        // its record came back without it (left out of a backup), "removed" when it was taken away by hand. The card says
        // so and offers nothing to open (a restored room must never promise a document that is not there). Absent on
        // older Macs and for a file that is there.
        var gone: String? = nil
    }

    // `attachments` when it has any, else `attachment`; a file whose address is not under /api/ is dropped (the board
    // takes only its own routes, so a row can never point the phone at another host or path).
    static func parseAttachments(_ row: [String: Any]) -> [Attachment] {
        let many = (row["attachments"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }
        let list = many.isEmpty ? [row["attachment"] as? [String: Any]].compactMap { $0 } : many
        return list.compactMap { a in
            // The file's own route and nothing else: /api/attachment/<24 hex>, its id taken from it (as the board's
            // PV_ATTS does), and its picture only at that id's /preview.
            guard let url = a["url"] as? String, let id = attachmentId(url) else { return nil }
            let name = (a["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
            let kind = a["kind"] as? String ?? "other"
            let preview = (a["preview"] as? String).flatMap { $0 == url + "/preview" ? $0 : nil }
            return Attachment(id: id, name: (name?.isEmpty == false ? name! : "a file"),
                              type: a["type"] as? String ?? "", size: integer(a["size"]),
                              kind: ["image", "pdf", "text"].contains(kind) ? kind : "other", url: url, preview: preview,
                              incomplete: isTrue(a["incomplete"]),
                              gone: (a["gone"] as? String).flatMap { ["backup", "removed"].contains($0) ? $0 : nil })
        }
    }

    // The id in a file's route, only when the route is exactly /api/attachment/<24 lowercase hex>.
    static func attachmentId(_ url: String) -> String? {
        let prefix = "/api/attachment/"
        guard url.hasPrefix(prefix) else { return nil }
        let id = String(url.dropFirst(prefix.count))
        return id.count == 24 && id.allSatisfy({ "0123456789abcdef".contains($0) }) ? id : nil
    }

    // One of the board's own routes: starts /api/, and no "..", no "//", no scheme (it is joined to the Mac's address).
    static func isBoardPath(_ s: String) -> Bool {
        s.hasPrefix("/api/") && !s.contains("..") && !s.contains("//") && !s.contains("\\") && URL(string: s)?.scheme == nil
    }

    // What a business person calls the file (pjFileWord).
    static func fileWord(type: String, name: String, kind: String) -> String {
        let t = bareType(type)
        let ext = name.range(of: #"\.([A-Za-z0-9]+)$"#, options: .regularExpression).map { String(name[$0].dropFirst()).lowercased() } ?? ""
        if t == "application/pdf" || ext == "pdf" { return "PDF" }
        if t.range(of: "wordprocessingml|msword", options: .regularExpression) != nil || ["doc", "docx"].contains(ext) { return "Word document" }
        if t.range(of: "spreadsheetml|ms-excel", options: .regularExpression) != nil || ["xls", "xlsx"].contains(ext) { return "Excel spreadsheet" }
        if t.range(of: "presentationml|ms-powerpoint", options: .regularExpression) != nil || ["ppt", "pptx"].contains(ext) { return "PowerPoint" }
        if t.hasPrefix("image/") || kind == "image" { return "Image" }
        if ext == "csv" { return "CSV" }
        if ext == "md" || t == "text/markdown" { return "Text" }
        if t.hasPrefix("text/") || kind == "text" { return "Text" }
        if !ext.isEmpty { return ext.uppercased() + " file" }
        return "File"
    }

    // pjSize.
    static func sizeText(_ bytes: Int?) -> String {
        guard let n = bytes, n >= 0 else { return "" }
        if n < 1024 { return "\(n) " + (n == 1 ? "byte" : "bytes") }   // kosmos#9847: the board's pjSize, as a person says it
        if n < 1024 * 1024 { return "\(Int((Double(n) / 1024).rounded())) KB" }
        return String(format: "%.1f MB", Double(n) / (1024 * 1024))
    }

    // "PDF · 2.4 MB", and for a file the Mac found cut short, "· incomplete upload, please send again" (kosmos#9016, the
    // board's words for it).
    static let incompleteWords = "incomplete upload, please send again"
    // kosmos#11014: the board's words for a file it no longer holds (pjAttachmentCard).
    static func goneWords(_ a: Attachment) -> String? {
        switch a.gone {
        case "backup": return "This file was not in the backup"
        case "removed": return "This file is no longer here"
        default: return nil
        }
    }
    static func attachmentMeta(_ a: Attachment) -> String {
        // kosmos#11014: a file the Mac no longer holds says only that, as the board's card does (never "send again").
        [fileWord(type: a.type, name: a.name, kind: a.kind), sizeText(a.size), a.incomplete && a.gone == nil ? incompleteWords : "", goneWords(a) ?? ""]
            .filter { !$0.isEmpty }.joined(separator: " \u{00B7} ")
    }

    // A post made with no words carries the file names as its text; the cards say them, so the text is not drawn too
    // (pjWords).
    static func wordsShown(_ text: String, files: [Attachment]) -> String { wordsShown(text, names: files.map(\.name)) }
    // kosmos#7071: the same for a message still on its way, by the names of the files it carries.
    static func wordsShown(_ text: String, names: [String]) -> String {
        !names.isEmpty && text.trimmingCharacters(in: .whitespacesAndNewlines) == names.joined(separator: ", ") ? "" : text
    }

    // kosmos#8966: a MIME type without its parameters ("text/html; charset=utf-8" is "text/html"), lowercased, so a file is
    // judged the same whether or not its sender named a charset. A malformed type that starts with ";" (any number) reads
    // as what follows, as fileAnswerAccepted always read it: ";;text/html" is then a page to both readers, the safe side for
    // each (WebFileView draws it locked; a fetched answer typed so is refused).
    static func bareType(_ type: String) -> String {
        let rest = type.drop(while: { $0 == ";" || $0 == " " || $0 == "\t" })
        return (rest.split(separator: ";", maxSplits: 1).first.map(String.init) ?? "").trimmingCharacters(in: .whitespaces).lowercased()
    }

    // kosmos#8966: whether a web view's navigation error is one it was meant to have: WebKit's "frame load interrupted by
    // policy change" (102), which a navigation the delegate refused reports, or NSURLErrorCancelled, a load stopped or
    // replaced by another. Any other error means the page did not draw.
    static func isDeliberateCancel(domain: String, code: Int) -> Bool {
        (domain == NSURLErrorDomain && code == NSURLErrorCancelled) || (domain == "WebKitErrorDomain" && code == 102)
    }

    // kosmos#8966: what WebFileView's locked web view lets through and when it shows the can't-show card, kept here so the
    // logic tests can step it. The view only reports events to it.
    struct WebPageState: Equatable {
        enum ProcessEnd: Equatable { case drawAgain, showCard }
        // iOS ends a background app's page process to free memory, which can happen each time the app is away, so a page
        // that drew is drawn again each time; at most this many times, so a page whose process ends every time it draws
        // cannot loop.
        static let maxRedraws = 3
        private(set) var started = false
        private(set) var drawn = false
        private(set) var redraws = 0

        // The first main-frame navigation (the page's own bytes) is allowed; every other one is refused (a refresh, a frame).
        mutating func allows(mainFrame: Bool) -> Bool {
            if !started, mainFrame { started = true; return true }
            return false
        }
        mutating func finished() { drawn = true }
        // A navigation error shows the card only before the page has drawn (every later navigation is one refused above),
        // and never for a navigation that was refused (isDeliberateCancel).
        func errorShowsCard(domain: String, code: Int) -> Bool { !drawn && !Board.isDeliberateCancel(domain: domain, code: code) }
        // The page process ended: drawn again if the page had drawn since the last time, else the card.
        mutating func processEnded() -> ProcessEnd {
            guard drawn, redraws < Self.maxRedraws else { return .showCard }
            redraws += 1; started = false; drawn = false
            return .drawAgain
        }
    }

    // A file Quick Look would draw as a web page or a markup document, which can load from elsewhere. Judged by its name
    // as well as its type: the Mac keeps whatever type the sender gave (engine/attachments.js), and Quick Look picks
    // its viewer by the extension. Such a file is shown by WebFileView, never by Quick Look (kosmos#8953).
    // Judged on the name the file is saved under (savedName), since that is what Quick Look sees: "page.html." is saved
    // as "page.html" (#7016 review 3).
    static func isWebDocument(name: String, type: String) -> Bool {
        let ext = (savedName(name, type: type) as NSString).pathExtension.lowercased()
        let named = ["html", "htm", "xhtml", "shtml", "svg", "svgz", "xml", "webarchive", "mht", "mhtml"].contains(ext)
        let types = [UTType(mimeType: bareType(type)), ext.isEmpty ? nil : UTType(filenameExtension: ext)].compactMap { $0 }
        let markup = types.contains { $0.conforms(to: .html) || $0.conforms(to: .xml) || $0.conforms(to: .svg) || $0.conforms(to: .webArchive) }
        return named || markup
    }

    // kosmos#11267 (Josh 12-16): the files of one message that a full-screen viewer swipes through, in the order the message
    // shows them, and where the tapped one is among them. Every file Quick Look shows takes part (pictures, PDFs,
    // documents), so "3 of 6" counts what the person sees on the message; left out are a file the Mac no longer holds
    // (nothing to open) and a web page or markup file (shown by WebFileView, never by Quick Look, kosmos#8953). A file the
    // message names twice is swiped once, at its first place. Nil when there is nothing to swipe to (one file, or the
    // tapped one is left out): it opens alone, as before.
    static func swipeFiles(_ files: [Attachment], tapped: Attachment) -> (files: [Attachment], start: Int)? {
        var seen = Set<String>()
        let list = files.filter { $0.gone == nil && !isWebDocument(name: $0.name, type: $0.type) && seen.insert($0.id).inserted }
        guard list.count > 1, let start = list.firstIndex(where: { $0.id == tapped.id }) else { return nil }
        return (list, start)
    }

    // kosmos#11267: the note shown in the swipe in place of a file that could not be fetched.
    static func swipeNotFetched(_ name: String) -> String {
        "\(name) could not be opened. Close this and tap the file to try again."
    }

    // kosmos#11267: where the viewer is, as its title says it.
    static func swipePlace(_ index: Int, of count: Int) -> String { "\(index + 1) of \(count)" }

    // kosmos#11267: the order the other files are fetched in once the tapped one is shown: nearest first, the next one
    // before the one before it at each distance, so a swipe either way finds its file already there or on its way.
    static func swipeFetchOrder(start: Int, count: Int) -> [Int] {
        guard count > 0, (0..<count).contains(start) else { return [] }
        var order: [Int] = []
        for d in 1..<max(count, 1) {
            if start + d < count { order.append(start + d) }
            if start - d >= 0 { order.append(start - d) }
        }
        return order
    }

    // kosmos#8953: how the phone shows a web page or markup file, now that it is opened here (WebFileView), never on the
    // board. A page, an SVG and a web archive are drawn by a web view that loads nothing; XML is shown as text; MHTML and
    // a compressed SVG have no reader on the phone, so they are offered to Share.
    enum WebFileKind: Equatable { case page, svg, archive, text, unreadable }
    static func webFileKind(name: String, type: String = "") -> WebFileKind {
        let ext = (savedName(name, type: type) as NSString).pathExtension.lowercased()
        switch ext {
        case "html", "htm", "xhtml", "shtml": return .page
        case "svg": return .svg
        case "webarchive": return .archive
        case "mht", "mhtml", "svgz": return .unreadable
        case "xml": return .text
        default:
            // Named otherwise but known as markup (isWebDocument's second test): by its extension's type, then its MIME type
            // (an .xht page is drawn as .xhtml is).
            let types = [ext.isEmpty ? nil : UTType(filenameExtension: ext), UTType(mimeType: bareType(type))].compactMap { $0 }
            if types.contains(where: { $0.conforms(to: .svg) }) { return .svg }
            if types.contains(where: { $0.conforms(to: .webArchive) }) { return .archive }
            // public.xhtml (.xht) conforms to XML, not HTML, so it is named.
            if types.contains(where: { $0.conforms(to: .html) || UTType("public.xhtml").map($0.conforms) == true }) { return .page }
            return .text
        }
    }

    // kosmos#8953: the name a fetched file is saved under. savedName, except that a page or markup file whose name does not
    // say so (a "x.dat" typed text/html) takes its type's own extension, so the screens send it to WebFileView by its name
    // (filePreview) and Quick Look never draws it.
    static func fileName(_ name: String, type: String) -> String {
        let saved = savedName(name, type: type)
        guard isWebDocument(name: name, type: type), !isWebDocument(name: saved, type: "") else { return saved }
        let ext = UTType(mimeType: bareType(type))?.preferredFilenameExtension.flatMap { isWebDocument(name: "x." + $0, type: "") ? $0 : nil } ?? "html"
        return saved + "." + ext
    }

    // kosmos#8953: the largest page, SVG or web archive WebFileView draws; a larger one is offered to Share instead.
    static let webFileMaxBytes = 8 * 1024 * 1024

    // kosmos#8953: what WebFileView's web view draws for a file: a page with its links and forms taken out (withoutLinks),
    // an SVG as a picture (which can neither load nor link), a web archive's own page, as UTF-8. nil when there is nothing
    // to draw: too large, or a page whose bytes are not ASCII-compatible text the scanner can read.
    static func inertPage(_ data: Data, kind: WebFileKind) -> Data? {
        guard data.count <= webFileMaxBytes else { return nil }
        switch kind {
        case .page: return asciiCompatible(data).map(withoutLinks)
        case .svg:
            let wrapper = "<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\">"
                + "<style>html,body{margin:0}img{display:block;max-width:100%;height:auto;margin:16px auto}</style>"
                + "<img alt=\"\" src=\"data:image/svg+xml;base64," + data.base64EncodedString() + "\">"
            return Data(wrapper.utf8)
        case .archive:
            guard let plist = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
                  let main = plist["WebMainResource"] as? [String: Any], let html = main["WebResourceData"] as? Data else { return nil }
            // Drawn as UTF-8, so a page saved in another encoding is converted first (an unknown one is drawn as it is).
            let named = (main["WebResourceTextEncodingName"] as? String)?.lowercased() ?? "utf-8"
            let cf = CFStringConvertIANACharSetNameToEncoding(named as CFString)
            if named != "utf-8", cf != kCFStringEncodingInvalidId,
               let text = String(data: html, encoding: String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(cf))) {
                return withoutLinks(Data(text.utf8))
            }
            return asciiCompatible(html).map(withoutLinks)
        case .text, .unreadable: return nil
        }
    }

    // kosmos#8953: a page as bytes withoutLinks can read: UTF-16 (marked by its byte order mark, which WebKit obeys over the
    // UTF-8 it is told) is converted to UTF-8; any other page with a zero byte near its start is not text the scanner can
    // read, so nil. The bytes are otherwise left as they are.
    static func asciiCompatible(_ data: Data) -> Data? {
        if data.starts(with: [0xFE, 0xFF]) || data.starts(with: [0xFF, 0xFE]) {
            return String(data: data, encoding: .utf16).map { Data($0.utf8) }
        }
        return data.prefix(4096).contains(0) ? nil : data
    }

    // kosmos#8953: the text WebFileView shows for an XML file: its first `limit` bytes, and whether there were more. UTF-16
    // (with its byte order mark) is cut to whole characters and converted, as a page is; a file that is not text (a binary
    // property list, which counts as XML) is nil, so it is offered to Share.
    static func shownText(_ data: Data, limit: Int) -> (text: String, cut: Bool)? {
        var head = data.prefix(limit)
        let big = head.starts(with: [0xFE, 0xFF])
        if big || head.starts(with: [0xFF, 0xFE]) {
            head = head.prefix(head.count & ~1)
            // A cut between the two halves of a character above U+FFFF (an emoji) drops the first half too.
            if head.count >= 4 {
                let a = head[head.endIndex - 2], b = head[head.endIndex - 1]
                let unit = big ? UInt16(a) << 8 | UInt16(b) : UInt16(b) << 8 | UInt16(a)
                if (0xD800...0xDBFF).contains(unit) { head = head.dropLast(2) }
            }
        }
        guard let readable = asciiCompatible(head) else { return nil }
        return (String(decoding: readable, as: UTF8.self), data.count > limit)
    }

    // kosmos#8953: a page's links, image maps, forms, <link> elements, MathML (whose href WebKit makes a link), frames,
    // objects and embeds renamed (<a> becomes <x-a>), so the page has none of those for a finger, VoiceOver's activate or a
    // keyboard to reach, and no frame whose own document (srcdoc, a data: address) could hold a link this pass never sees.
    // The text inside stays. A tag is matched as "<" or "</", the name in any case, then white space, "/" or ">", so
    // <abbr>, <aside> and <label> are left alone. One forward pass over the bytes, with no idea of raw text: an "<a>" typed
    // inside a <textarea> is shown as "<x-a>", which is wanted (tracking context would be a way past the pass).
    static func withoutLinks(_ data: Data) -> Data {
        let names: [[UInt8]] = ["a", "area", "form", "link", "math", "iframe", "frame", "object", "embed"].map { Array($0.utf8) }
        let bytes = [UInt8](data)
        var out = [UInt8]()
        out.reserveCapacity(bytes.count + 64)
        var i = 0
        while i < bytes.count {
            out.append(bytes[i])
            guard bytes[i] == UInt8(ascii: "<") else { i += 1; continue }
            var j = i + 1
            if j < bytes.count, bytes[j] == UInt8(ascii: "/") { out.append(bytes[j]); j += 1 }
            for name in names {
                let end = j + name.count
                guard end <= bytes.count, zip(bytes[j..<end], name).allSatisfy({ $0 | 0x20 == $1 }) else { continue }
                let next = end < bytes.count ? bytes[end] : UInt8(ascii: ">")
                if [9, 10, 12, 13, 32].contains(next) || next == UInt8(ascii: "/") || next == UInt8(ascii: ">") {
                    out.append(contentsOf: Array("x-".utf8))
                    break
                }
            }
            i = j
        }
        return Data(out)
    }

    // kosmos#8953: whether a fetched answer is the file asked for. A page or markup file is taken only when the Mac served
    // it as a download (`Content-Disposition: attachment`), which every file route of the board sends and a sign-in page
    // never does; any other file is refused when the answer is a page, as before (the gate's sign-in page can stand in
    // for it).
    static func fileAnswerAccepted(webDocument: Bool, contentType: String, disposition: String) -> Bool {
        let type = bareType(contentType)
        let download = disposition.trimmingCharacters(in: .whitespaces).lowercased().hasPrefix("attachment")
        if webDocument { return download }
        return !(type.hasPrefix("text/html") || isWebDocument(name: "", type: type))
    }

    // The picture on the card: only an image or a PDF with a preview from the Mac (pjAttachmentCard). An image's preview
    // is the whole image (the Mac's previewFile), so a very large one draws the symbol instead of costing many megabytes on
    // cellular for a 64 pt square; a PDF's is a drawn first page.
    // kosmos#10095 (Josh on build 84, 12-05): a 4.1 MB phone screenshot drew the symbol at a 3 MB limit, beside two smaller
    // ones that drew. 12 MB covers phone screenshots and photos.
    static let thumbnailMaxImageBytes = 12 * 1024 * 1024
    // kosmos#10095: whether a picture the phone gave up on may be asked again: `after` seconds have passed since it gave
    // up, or the clock now reads earlier than that moment (set back).
    static func thumbnailWaitOver(gaveUp: Date, now: Date, after: TimeInterval) -> Bool {
        let since = now.timeIntervalSince(gaveUp)
        return since >= after || since < 0
    }
    static func hasThumbnail(_ a: Attachment) -> Bool {
        guard a.preview != nil else { return false }
        if a.kind == "pdf" { return true }
        return a.kind == "image" && (a.size ?? Int.max) <= thumbnailMaxImageBytes
    }

    // kosmos#11478 (Josh 12-23 15:32, on 1.1: "We definitely can't roll this version live until that's corrected"): a GIF
    // a message carries draws on its card at the bubble's width, animating, as the board's `att att-image` card does
    // (web/index.html), though no taller than gifInlineMaxHeight (the board allows 24rem); every other file keeps its
    // 64 pt picture. An image's preview is the file itself (engine/attachments.js previewFile); the phone keeps a GIF of
    // up to gifInlineMaxBytes (the most the computer fetches for a GIF, engine/unfurl.js IMAGE_MAX), on a canvas of up
    // to gifMaxCanvasPixels, whole beside its 192 px still (keepsWholeGIF, BoardClient.gifPictures), so the file's own
    // bytes decide. Its shape (gifShape) is kept apart (BoardClient.gifShapes), so the card keeps its room.
    struct GIFShape: Equatable { let width: Int; let height: Int }
    static let gifInlineMaxHeight: Double = 240
    static let gifInlineMaxBytes = 5 * 1024 * 1024
    static let gifMaxCanvasPixels = 4096 * 4096
    static func keepsWholeGIF(_ a: Attachment, data: Data) -> Bool {
        guard a.kind == "image", data.count <= gifInlineMaxBytes, let s = gifShape(data) else { return false }
        return s.width * s.height <= gifMaxCanvasPixels
    }
    static func drawsGIFInline(_ a: Attachment, shape: GIFShape?) -> Bool {
        a.gone == nil && a.kind == "image" && hasThumbnail(a) && shape != nil
    }
    // A GIF card's frames are cached by the file and its shape (not its bytes, so a card whose file went still plays from
    // the cache), and its decode is asked again when the file comes back: the task's id adds whether the file is here.
    static func gifFramesKey(id: String, shape: GIFShape, still: Bool) -> String {
        "\(id)#\(shape.width)x\(shape.height)" + (still ? "#still" : "")
    }
    static func gifFramesTask(id: String, shape: GIFShape?, hasFile: Bool, still: Bool) -> String? {
        shape.map { gifFramesKey(id: id, shape: $0, still: still) + (hasFile ? "#file" : "#nofile") }
    }
    // A GIF's canvas from its header (GIF87a or GIF89a, then the width and height, little-endian), read without decoding
    // it, so the card can keep the picture's room before its frames are ready. nil for anything else or an empty canvas.
    static func gifShape(_ data: Data) -> GIFShape? {
        let b = [UInt8](data.prefix(10))
        guard b.count == 10, imageExtension(data) == "gif" else { return nil }
        let w = Int(b[6]) | Int(b[7]) << 8, h = Int(b[8]) | Int(b[9]) << 8
        return w > 0 && h > 0 ? GIFShape(width: w, height: h) : nil
    }

    // How a GIF's frames are decoded for its card: at most `maxSide` px on the longer side, and all its frames, unless
    // that would hold more than `budget` bytes of bitmaps (4 a pixel); then smaller, down to `minSide`, and then fewer
    // frames (it loops sooner). One card's frames stay within the budget whatever the file.
    static let gifFrameBudgetBytes = 24 * 1024 * 1024
    static func gifDecodePlan(frames: Int, width: Int, height: Int, maxSide: Int = 720, minSide: Int = 160,
                              budget: Int = gifFrameBudgetBytes) -> (side: Int, frames: Int) {
        guard frames > 0, width > 0, height > 0 else { return (0, 0) }
        let longest = max(width, height)
        func bytes(_ side: Int) -> Double {
            let s = Double(min(side, longest)) / Double(longest)
            return max(1, (Double(width) * s).rounded()) * max(1, (Double(height) * s).rounded()) * 4
        }
        var side = min(maxSide, longest)
        if bytes(side) * Double(frames) > Double(budget) {
            let fit = Double(longest) * (Double(budget) / (Double(frames) * Double(width) * Double(height) * 4)).squareRoot()
            side = max(min(minSide, longest), min(side, Int(fit)))
        }
        return (side, min(frames, max(1, Int(Double(budget) / bytes(side)))))
    }

    // A frame's time as browsers play it: a delay under 20 ms (often 0, from tools meaning "as fast as you can") plays
    // at 100 ms, so a GIF runs at the same speed here as on the board.
    // A GIF stores whole hundredths, which ImageIO hands over as a 32-bit float (2 cs arrives as 0.0199999996), so the
    // time is rounded back to hundredths before it is judged.
    static func gifFrameSeconds(_ raw: Double?) -> Double {
        guard let raw, raw.isFinite else { return 0.1 }
        let hundredths = (raw * 100).rounded()
        return hundredths >= 2 ? hundredths / 100 : 0.1
    }

    // UIImage.animatedImage plays its images at one even pace, so each frame is listed as many times as its own time
    // needs, in steps of the frames' common 10 ms divisor. `slots` holds frame indexes in play order (each one a
    // reference to the same frame, not a copy); past `maxSlots` the counts are scaled down in proportion, at least one
    // each, so a long hold stays long and the total time is kept.
    static func gifTimeline(_ seconds: [Double], maxSlots: Int = 2000) -> (slots: [Int], duration: Double) {
        guard !seconds.isEmpty else { return ([], 0) }
        let ticks = seconds.map { max(1, Int(($0 * 100).rounded())) }
        func gcd(_ a: Int, _ b: Int) -> Int { b == 0 ? a : gcd(b, a % b) }
        let step = ticks.reduce(0, gcd)
        let total = Double(ticks.reduce(0, +)) / 100
        var counts = ticks.map { $0 / step }
        let sum = counts.reduce(0, +)
        if sum > maxSlots { counts = counts.map { max(1, Int((Double($0) * Double(maxSlots) / Double(sum)).rounded())) } }
        return (counts.enumerated().flatMap { i, n in Array(repeating: i, count: n) }, total)
    }

    // The symbol when there is no picture (Mona Lisa's spec, section 3).
    static func fileSymbol(_ a: Attachment) -> String {
        switch a.kind {
        case "pdf": return "doc.richtext"
        case "text": return "doc.text"
        case "image": return "photo"
        default: return "doc"
        }
    }

    // MARK: Sending files (kosmos#7071; the board's attachUpload, ATTACH_AGENT, ATTACH_MAX, ATTACH_MAX_BYTES)

    // A file added to the composer: the Mac has it, and the message that carries it names it by this id.
    struct Attached: Equatable, Identifiable {
        let id: String
        let name: String
        // kosmos#9016: the Mac found the file cut short. The waiting chip says so now, while it can still be taken off
        // and sent again (the board's attachAdd 'cut'). Absent on older Macs: not incomplete.
        var incomplete: Bool = false
        // kosmos#10470: what the person wrote on this file while it waits (the picture's sheet). It goes with the
        // message, by the file's id, and the Mac tells the agent it inside that file's own note.
        var caption: String = ""
    }

    // kosmos#10470: a caption as it is sent: one line (any run of spaces or line breaks is one space), at most
    // captionMax code points, counted as the Mac counts them (engine/attachments.js MAX_CAPTION; review 1: not
    // the letters a person sees, which can each be several). The Mac cleans it again.
    static let captionMax = 200
    static func captionCut(_ s: String) -> String {
        s.unicodeScalars.count <= captionMax ? s : String(String.UnicodeScalarView(s.unicodeScalars.prefix(captionMax)))
    }
    static func captionClean(_ s: String) -> String {
        let one = s.split(whereSeparator: { $0.isWhitespace || $0.isNewline }).joined(separator: " ")
        return captionCut(one).trimmingCharacters(in: .whitespaces)
    }
    // The captions of the files a message carries, by id; a file with none is left out.
    static func captions(of files: [Attached]) -> [String: String] {
        var out: [String: String] = [:]
        for f in files { let c = captionClean(f.caption); if !c.isEmpty { out[f.id] = c } }
        return out
    }

    // kosmos#7944 (Josh 11-04: tap an image waiting on the composer to see it, with Remove as its only action): which
    // waiting files get a picture. The phone's own copy goes once the Mac has it, so a small JPEG of it is kept for the
    // composer instead. By type, or by the name's ending when the type is the generic one.
    static func isPreviewableImage(type: String, name: String) -> Bool {
        let t = bareType(type)
        if ["image/jpeg", "image/png", "image/heic", "image/heif", "image/gif", "image/webp", "image/tiff", "image/bmp",
          "image/avif", "image/x-adobe-dng"].contains(t) { return true }
        if !t.isEmpty && t != "application/octet-stream" { return false }
        let ext = (name as NSString).pathExtension.lowercased()
        return ["jpg", "jpeg", "png", "heic", "heif", "gif", "webp", "tif", "tiff", "bmp", "avif", "dng"].contains(ext)
    }

    #if DEBUG
    /// The sample chat's waiting photo (KOSMOS_SAMPLE_ATTACHED): a page proof drawn here, so a screenshot never shows a
    /// real picture. 1200 by 1600, a cream page with a gold block and lines of "text".
    static func sampleAttachPreview() -> Data? {
        let w = 1200, h = 1600
        guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.setFillColor(CGColor(red: 0.98, green: 0.96, blue: 0.91, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.setFillColor(CGColor(red: 0.61, green: 0.45, blue: 0.11, alpha: 1)); ctx.fill(CGRect(x: 120, y: 900, width: 960, height: 540))
        ctx.setFillColor(CGColor(red: 0.2, green: 0.2, blue: 0.22, alpha: 1))
        for i in 0..<10 { ctx.fill(CGRect(x: 120, y: 760 - i * 64, width: i % 4 == 3 ? 560 : 960, height: 22)) }
        guard let image = ctx.makeImage() else { return nil }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, nil)
        return CGImageDestinationFinalize(dest) ? out as Data : nil
    }
    #endif

    /// kosmos#7944: a waiting picture as the composer keeps it: `large` for the sheet, `small` for its 56 pt square
    /// (decoded on every draw of the row, so it is kept small rather than scaled down from `large` each time).
    struct AttachedPicture: Equatable, Sendable {
        let large: Data
        let small: Data
    }
    /// The small one's longest side: 56 pt at 3x is 168 px, and a square crops a 4:3 picture's long side, so twice that.
    static let attachThumbnailMaxPixels = 336

    /// Both copies of the picture at `url`, or nil when it is not a picture ImageIO can read (a plain chip then).
    static func attachedPicture(of url: URL) -> AttachedPicture? {
        // One source for both (review 2): the file is opened once.
        guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary),
              let large = attachPreview(of: source), let small = attachPreview(of: source, maxPixels: attachThumbnailMaxPixels) else { return nil }
        return AttachedPicture(large: large, small: small)
    }

    /// The longest side of the kept picture, in pixels: sharp across a phone's width at 3x (1290 px on the widest),
    /// and about 0.2 to 0.5 MB as a JPEG, so ten waiting files stay small.
    static let attachPreviewMaxPixels = 1600

    /// A JPEG of the picture at `url` (one size; the app uses attachedPicture, which opens the file once for both).
    static func attachPreview(of url: URL, maxPixels: Int = attachPreviewMaxPixels) -> Data? {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        return attachPreview(of: source, maxPixels: maxPixels)
    }
    /// A JPEG of the picture in `source`, its longest side at most `maxPixels`, turned upright as the camera took it.
    /// Nil when it is not a picture ImageIO can read (a damaged or unknown file shows as a plain chip, as before).
    static func attachPreview(of source: CGImageSource, maxPixels: Int = attachPreviewMaxPixels) -> Data? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(dest) ? out as Data : nil
    }

    // MARK: A marked copy of a waiting photo (kosmos#10471)

    /// The marked copy's name: the photo's own without its ending, then " (marked).jpg". The Mac names it to the agent.
    static func markedName(_ name: String) -> String {
        let base = (name as NSString).deletingPathExtension.trimmingCharacters(in: .whitespacesAndNewlines)
        return (base.isEmpty ? "photo" : base) + " (marked).jpg"
    }
    /// Whether a waiting file is itself a marked copy (its name is `markedName`'s), so Mark is not offered on it again.
    /// By name only: a copy whose name the Mac cut (past 160 characters) reads as a plain photo and offers Mark, which
    /// makes a copy of a copy, as before; a person's own file ending " (marked).jpg" is not offered it.
    static func isMarkedName(_ name: String) -> Bool { name.hasSuffix(" (marked).jpg") }
    /// Whether the picture's preview offers Mark: not with the composer already at `maxFiles` (the copy would be refused
    /// after the drawing), and not on a copy that is already marked.
    static func offersMark(name: String, atFileLimit: Bool) -> Bool { !atFileLimit && !isMarkedName(name) }
    /// The upload says which waiting file it marks (the Mac checks it is the same chat's or room's picture; anything
    /// else is kept as a plain file). Only an attachment id is ever sent.
    static func withMarks(_ request: URLRequest, _ original: String) -> URLRequest {
        guard isAttachmentId(original) else { return request }
        var r = request
        r.setValue(original, forHTTPHeaderField: "X-Attachment-Marks")
        return r
    }
    /// The chat's and the room's upload alike (review 1: one place, so neither can drop the header alone).
    static func withMarks(_ request: URLRequest?, _ original: String?) -> URLRequest? {
        guard let request else { return nil }
        guard let original else { return request }
        return withMarks(request, original)
    }
    /// kosmos#10471 review 5: the Mark sheet's own history of its drawing, one entry per step the person took (a stroke,
    /// or Clear), so Undo is right whichever undo manager PencilKit uses for its strokes. `now` is what is drawn.
    struct MarkHistory<Drawing> {
        private(set) var now: Drawing
        private var past: [Drawing] = []
        init(_ start: Drawing) { now = start }
        var canUndo: Bool { !past.isEmpty }
        /// The person drew: `next` is the drawing after the stroke.
        mutating func drew(_ next: Drawing) { past.append(now); now = next }
        /// Clear (or any whole replacement): one step back takes it back.
        mutating func replace(with next: Drawing) { past.append(now); now = next }
        /// One step back; nil when there is none.
        mutating func undo() -> Drawing? { guard let last = past.popLast() else { return nil }; now = last; return last }
        /// The canvas changed size: every kept drawing is rescaled with it, so Undo never puts a mark back in the wrong place.
        mutating func rescale(_ scale: (Drawing) -> Drawing) { now = scale(now); past = past.map(scale) }
        mutating func forget() { past = [] }
        /// Review 6: the canvas holds `strokes` strokes; every one the history does not hold yet is a step of its own,
        /// counted however late or bunched the canvas reported it. `count` reads a drawing's strokes, `prefix(n)` is the
        /// canvas's drawing cut to its first n.
        mutating func catchUp(strokes: Int, count: (Drawing) -> Int, prefix: (Int) -> Drawing) {
            let have = count(now)   // review 7: bounded by construction, whatever `prefix` gives
            guard strokes > have else { return }
            for n in (have + 1)...strokes { drew(prefix(n)) }
        }
    }

    /// Where the photo is drawn in the Mark sheet: the largest size that fits `box` at the photo's own shape.
    static func markFit(_ image: CGSize, in box: CGSize) -> CGSize {
        guard image.width > 0, image.height > 0, box.width > 0, box.height > 0 else { return .zero }
        let s = min(box.width / image.width, box.height / image.height)
        return CGSize(width: image.width * s, height: image.height * s)
    }
    /// The photo with the person's marks drawn over it, as a JPEG whose longest side is at most `maxPixels` (the
    /// composer's own copy is already that size, so the Mac makes no smaller copy of it). `marks` is drawn stretched over
    /// the whole photo, so it is drawn at the photo's own aspect. Nil when either cannot be drawn.
    static func markedJPEG(photo: CGImage, marks: CGImage?, maxPixels: Int = attachPreviewMaxPixels) -> Data? {
        let w = photo.width, h = photo.height
        guard w > 0, h > 0, maxPixels > 0 else { return nil }
        let scale = min(1, Double(maxPixels) / Double(max(w, h)))
        let ow = max(1, Int((Double(w) * scale).rounded())), oh = max(1, Int((Double(h) * scale).rounded()))
        guard let ctx = CGContext(data: nil, width: ow, height: oh, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        let rect = CGRect(x: 0, y: 0, width: ow, height: oh)
        ctx.draw(photo, in: rect)
        if let marks { ctx.draw(marks, in: rect) }
        guard let image = ctx.makeImage() else { return nil }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(dest) ? out as Data : nil
    }

    static let maxFiles = 10
    static let maxFileBytes = 100 * 1024 * 1024
    // kosmos#9923: why a pasted item was not added, in the words shown above the composer. Here, beside the limits, so
    // every LogicTests runner that compiles BoardClient (which names it) has it (review 3).
    struct PasteRefusal: Error, Equatable { let line: String }

    // kosmos#9923: a pasted item as a file of its own, read as the type PastedFile chose (never into memory), checked
    // against the size limit before Kosmos copies it, then moved (or, where the move is refused, copied) under its name
    // into a folder of its own under the client's uploads folder, which launch and an account switch empty. iOS's own
    // copy goes when the handler returns. Here, not beside the tray, so LogicTests can drive it (review 7).
    static func loadPasted(_ item: NSItemProvider, as type: String, name: String, root: URL, unreadable: String,
                           sizeOf: @escaping (URL) -> Int? = freshSize) async -> Result<URL, PasteRefusal> {
        await withCheckedContinuation { done in
            _ = item.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
                guard let url else { done.resume(returning: .failure(PasteRefusal(line: unreadable))); return }
                if let line = uploadRefusal(size: sizeOf(url), waiting: 0) { done.resume(returning: .failure(PasteRefusal(line: line))); return }
                let folder = root.appendingPathComponent("pasted-\(UUID().uuidString)", isDirectory: true)
                // The name is the copying app's: made safe as every saved file's is, so "../x" or "a/b" stays in its own
                // folder and a long one fits (review 8).
                let file = folder.appendingPathComponent(savedName(name))
                do {
                    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                    do { try FileManager.default.moveItem(at: url, to: file) } catch { try FileManager.default.copyItem(at: url, to: file) }
                    done.resume(returning: .success(file))
                } catch {
                    try? FileManager.default.removeItem(at: folder)
                    done.resume(returning: .failure(PasteRefusal(line: unreadable)))
                }
            }
        }
    }

    // The folders of pasted items read but never taken (the x, the limit, another account): removed once the adds end.
    // One already taken was removed as it was read, so removing it again does nothing.
    static func removeUnsent(_ loads: [Task<Result<URL, PasteRefusal>, Never>]) async {
        for load in loads {
            if case .success(let url) = await load.value { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        }
    }
    // #6734: a file this large may outlast the Mac's or a relay's wait on a slow connection.
    static let slowFileBytes = 25 * 1024 * 1024
    static let uploadTimeout: TimeInterval = 300

    static func isAttachmentId(_ id: String) -> Bool { attachmentId("/api/attachment/" + id) == id }

    // encodeURIComponent, as the board names the file in its header (the Mac decodes it with decodeURIComponent).
    static func headerName(_ name: String) -> String {
        var allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789")
        allowed.insert(charactersIn: "-_.!~*'()")
        return name.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
    }

    // The bytes of one file for an agent's conversation: PUT /api/agent/<name>/attachment with its type and name.
    static func uploadRequest(mac: URL, session: String, name: String, type: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/attachment", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "PUT"
        return uploadHeaders(r, name: name, type: type)
    }
    // kosmos#7093: the headers and wait, shared with a project's room (BoardRoom's roomUploadRequest). Each request names
    // its own route in place, so the route check (server.ios-routes-6838) reads it.
    static func uploadHeaders(_ request: URLRequest, name: String, type: String) -> URLRequest {
        var r = request
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue(type.isEmpty ? "application/octet-stream" : type, forHTTPHeaderField: "Content-Type")
        r.setValue(headerName(name), forHTTPHeaderField: "X-Attachment-Name")
        // The Mac reads an office file or a PDF before it answers (engine/attachtext.js, up to 30 s), and a large file
        // takes a while to go: this request is given the Mac's own five minutes (#6734), not the 15 s other calls get.
        r.timeoutInterval = uploadTimeout
        return r
    }

    // Said before a byte is sent, as the board does: too large, or already as many as a message carries (counting
    // files still on their way).
    static func uploadRefusal(size: Int?, waiting: Int) -> String? {
        if let size, size > maxFileBytes { return "That file is over \(maxFileBytes / 1048576) MB, which is the most a message can carry." }
        if waiting >= maxFiles { return "A message can carry \(maxFiles) files; send these first." }
        return nil
    }

    enum UploadResult: Equatable { case added(Attached), refused(String) }

    // The Mac's answer to an upload (status 0: no answer came), in the board's own sentences.
    static func uploadResult(status: Int, body: Data?, name: String, size: Int?) -> UploadResult {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let slow = (size ?? 0) > slowFileBytes
        let notReached = slow
            ? "We could not reach Kosmos to add \(name). If your connection is slow, a file this large can take longer than Kosmos waits for one."
            : "We could not reach Kosmos to add that file."
        if status == 0 { return .refused(notReached) }
        if (200...299).contains(status), let a = obj?["attachment"] as? [String: Any], let id = a["id"] as? String, isAttachmentId(id) {
            let said = (a["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return .added(Attached(id: id, name: said.isEmpty ? name : said, incomplete: isTrue(a["incomplete"])))
        }
        if status == 408 { return .refused("We could not finish adding \(name): it took too long to arrive. Try again on a faster connection.") }
        if let error = obj?["error"] as? String, !error.isEmpty { return .refused(error) }
        if (status == 502 || status == 504) && slow { return .refused(notReached) }
        return .refused("We could not add that file (status \(status)).")
    }

    // A pick made ready to send: the client's own copy (in a folder of its own under `root`), its name, type and size;
    // or the sentence for why it cannot go.
    enum Prepared: Equatable {
        case ready(file: URL, name: String, type: String, size: Int)
        case refused(String)
    }

    // kosmos#9016: the sentence for a file whose copy is not the whole of it, the same words the Mac uses when the bytes
    // it receives do not match the size the phone said (Angel's contract on #9016).
    static let notWhole = "That file did not arrive whole; please send it again."

    // kosmos#9016: the copy is whole when the source's size, read just before and just after the copy, is the same
    // and equals the copy's. A size the phone could not read is not held against the file (as before); only a size it
    // did read and that differs refuses it.
    static func copyIsWhole(sourceBefore: Int?, sourceAfter: Int?, copy: Int) -> Bool {
        if let before = sourceBefore, before != copy { return false }
        if let after = sourceAfter, after != copy { return false }
        return true
    }

    // kosmos#9016: a file's size read from the disk now. URL.resourceValues can answer from a cache kept on the URL,
    // so a size read twice could repeat the first answer: the cache is cleared first. (Not attributesOfItem: that is
    // a required-reason API, file timestamps, which the privacy manifest does not declare: ios.privacy-manifest-7352.)
    static func freshSize(_ url: URL) -> Int? {
        var fresh = url
        fresh.removeAllCachedResourceValues()
        return (try? fresh.resourceValues(forKeys: [.fileSizeKey]))?.fileSize
    }

    // kosmos#9016: the request says how many bytes it carries, so the Mac (and the relay between) can refuse a body
    // that arrives shorter or longer (X-Attachment-Size, Angel's contract on #9016). Decimal digits only.
    static func withSize(_ request: URLRequest, _ size: Int) -> URLRequest {
        var r = request
        r.setValue(String(size), forHTTPHeaderField: "X-Attachment-Size")
        return r
    }

    // A file from Files: its size and kind checked first, so nothing too large and no folder is ever copied, then
    // copied, so the person's own file is never the one removed. Reads it under its security scope (a picked file
    // outside the app's own folders needs it). Off the main thread: a copy can be 100 MB.
    // `sizeOf` reads a file's size; the tests hand in their own to make a source change under the copy (kosmos#9016).
    static func prepareUpload(from url: URL, root: URL, sizeOf: (URL) -> Int? = freshSize) -> Prepared {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let name = url.lastPathComponent
        let facts = try? url.resourceValues(forKeys: [.fileSizeKey, .isDirectoryKey, .isPackageKey])
        if facts?.isDirectory == true || facts?.isPackage == true {
            return .refused("\(name) is a folder, so it cannot go in a message. Add the files inside it, or a zip of it.")
        }
        if let refusal = uploadRefusal(size: facts?.fileSize, waiting: 0) { return .refused(refusal) }
        guard let folder = uploadFolder(root) else { return .refused("We could not read \(name).") }
        let file = folder.appendingPathComponent(savedName(name))
        // Read through a file coordinator, so a file Files still holds only in the cloud (iCloud Drive, another
        // provider) is fetched first rather than copied as a placeholder.
        var copied = false
        var coordinated: NSError?
        var tooLarge: String?
        var sourceBefore: Int?
        var sourceAfter: Int?
        var aFolder = false
        NSFileCoordinator().coordinate(readingItemAt: url, options: .withoutChanges, error: &coordinated) { readable in
            // kosmos#9016 review 1: a link is followed, so what is measured and copied is the file the upload would
            // send (a copied link measured as itself, a few bytes, while the upload sent the whole file behind it).
            let real = readable.resolvingSymlinksInPath()
            var isDir: ObjCBool = false
            if FileManager.default.fileExists(atPath: real.path, isDirectory: &isDir), isDir.boolValue {
                aFolder = true   // a link to a folder: refused as a folder is, never copied whole
                return
            }
            // Measured again here, where the file is really on the phone (the size Files gave first may have been a
            // cloud placeholder's, or none), so nothing too large is ever copied.
            sourceBefore = sizeOf(real)
            if let refusal = uploadRefusal(size: sourceBefore, waiting: 0) {
                tooLarge = refusal
                return
            }
            copied = (try? FileManager.default.copyItem(at: real, to: file)) != nil
            sourceAfter = sizeOf(real)   // kosmos#9016: a file still being written changes under the copy
        }
        if aFolder {
            try? FileManager.default.removeItem(at: folder)
            return .refused("\(name) is a folder, so it cannot go in a message. Add the files inside it, or a zip of it.")
        }
        if let tooLarge { try? FileManager.default.removeItem(at: folder); return .refused(tooLarge) }
        guard copied, coordinated == nil, let size = sizeOf(file) else {
            try? FileManager.default.removeItem(at: folder)
            return .refused("We could not read \(name).")
        }
        // kosmos#9016: the copy is what goes, so it must be the whole of the person's file. A source that is still
        // being written, or a provider that hands over part of it, gives a shorter (or longer) copy, and the size the
        // phone tells the Mac would then be the copy's, so only this check, here, can catch it.
        guard copyIsWhole(sourceBefore: sourceBefore, sourceAfter: sourceAfter, copy: size) else {
            try? FileManager.default.removeItem(at: folder)
            return .refused(notWhole)
        }
        return .ready(file: file, name: name, type: mimeType(forName: name), size: size)
    }

    // A photo's bytes, written to a file of their own.
    static func prepareUpload(data: Data, name: String, root: URL) -> Prepared {
        if let refusal = uploadRefusal(size: data.count, waiting: 0) { return .refused(refusal) }
        guard let folder = uploadFolder(root) else { return .refused("We could not read that photo.") }
        let file = folder.appendingPathComponent(savedName(name))
        guard (try? data.write(to: file)) != nil else {
            try? FileManager.default.removeItem(at: folder)
            return .refused("We could not read that photo.")
        }
        return .ready(file: file, name: name, type: mimeType(forName: name), size: data.count)
    }

    private static func uploadFolder(_ root: URL) -> URL? {
        let folder = root.appendingPathComponent(UUID().uuidString, isDirectory: true)
        return (try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)) != nil ? folder : nil
    }

    // The type the Mac is told, from the name (it keeps whatever it is given, and judges a file by it).
    static func mimeType(forName name: String) -> String {
        let ext = (name as NSString).pathExtension
        return (ext.isEmpty ? nil : UTType(filenameExtension: ext)?.preferredMIMEType) ?? "application/octet-stream"
    }

    // A photo has no name of its own: "Photo 2026-10-24 at 18.30.05.jpg", in the phone's own time, and " (2)" on the
    // second of one pick.
    static func photoName(at date: Date, ext: String, number: Int = 1, zone: TimeZone = .current) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = zone
        f.dateFormat = "yyyy-MM-dd 'at' HH.mm.ss"
        return "Photo \(f.string(from: date))\(number > 1 ? " (\(number))" : "").\(ext)"
    }

    // The image type the bytes themselves say, so the name never claims JPEG for a PNG the picker kept as it was.
    static func imageExtension(_ data: Data) -> String? {
        let b = [UInt8](data.prefix(12))
        if b.count >= 3, b[0] == 0xFF, b[1] == 0xD8, b[2] == 0xFF { return "jpg" }
        if b.count >= 8, b[0..<8] == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] { return "png" }
        if b.count >= 6, String(bytes: b[0..<6], encoding: .ascii).map({ $0 == "GIF87a" || $0 == "GIF89a" }) == true { return "gif" }
        if b.count >= 12, String(bytes: b[0..<4], encoding: .ascii) == "RIFF", String(bytes: b[8..<12], encoding: .ascii) == "WEBP" { return "webp" }
        if b.count >= 12, String(bytes: b[4..<8], encoding: .ascii) == "ftyp" {
            let brand = String(bytes: b[8..<12], encoding: .ascii) ?? ""
            if ["heic", "heix", "heim", "heis", "mif1", "msf1"].contains(brand) { return "heic" }
        }
        return nil
    }

    // What VoiceOver says for a row of files (kosmos#7071), as a text bubble says "You, 6:30 PM: ...": who, when, the
    // words if any, how many files, and the Mac's word for one not sent.
    static func filesRowSpoken(who: String, at: Date?, text: String, count: Int, notSent: String?) -> String {
        var said = who + (at.map { ", " + $0.formatted(date: .omitted, time: .shortened) } ?? "") + ": "
        said += text.isEmpty ? "" : messageSpoken(text) + ", "   // kosmos#9619 review 4: a table is read as rows here too
        said += count == 1 ? "1 file" : "\(count) files"
        if let notSent { said += ", " + notSent.lowercased() }
        return said
    }

    static let stillAddingLine = "A file is still being added. Send again when it is done."

    // "1 file: a.pdf" / "2 files: a.pdf, b.png", for VoiceOver on a message still on its way.
    static func filesSpoken(_ names: [String]) -> String {
        (names.count == 1 ? "1 file: " : "\(names.count) files: ") + names.joined(separator: ", ")
    }

    // The words a message goes with: what was typed, or with nothing typed, the names of its files (the board's
    // attachment-only send, which wordsShown then leaves undrawn).
    static func sendWords(_ text: String, files: [Attached]) -> String {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return said.isEmpty ? files.map(\.name).joined(separator: ", ") : said
    }

    // A GET for one of the Mac's file routes, through the client's own session.
    static func attachmentRequest(mac: URL, path: String) -> URLRequest? {
        guard isBoardPath(path), let url = URL(string: path, relativeTo: mac)?.absoluteURL, url.host == mac.host else { return nil }
        var r = URLRequest(url: url)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    // The name the file is saved under for Quick Look: its own name, never a path, never hidden, never empty, and with
    // an extension Quick Look can pick a viewer by (from its type, when the name has none).
    static func savedName(_ name: String, type: String = "") -> String {
        // No control or format characters (a NUL ends a path where it stands, so "page.html\u{0}" would be written as
        // page.html), as the Mac's own safeName strips them.
        let visible = String(String.UnicodeScalarView(name.unicodeScalars.filter {
            // Joiners (U+200C, U+200D) are kept: emoji and some scripts are spelled with them.
            $0.properties.generalCategory != .control && ($0.properties.generalCategory != .format || $0.value == 0x200C || $0.value == 0x200D)
        }))
        let cleaned = visible.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-")
            .trimmingCharacters(in: CharacterSet(charactersIn: ". ").union(.whitespacesAndNewlines))
        // Cut, then trimmed again, so the cut can never leave a trailing dot or space (review 5).
        // A file name on iOS is at most 255 bytes of UTF-8, so the cut is by bytes (200, leaving room for an added
        // extension), at a whole character: a 100-character Japanese name is about 300 bytes (review 6).
        // The extension is kept whole (Quick Look picks its viewer by it); the rest is cut to fit.
        let ext = (cleaned as NSString).pathExtension
        let keepExt = !ext.isEmpty && ext.utf8.count <= 16
        let stem = keepExt ? (cleaned as NSString).deletingPathExtension : cleaned
        let room = 200 - (keepExt ? ext.utf8.count + 1 : 0)
        var kept = ""
        for ch in stem {
            if kept.utf8.count + String(ch).utf8.count > room { break }
            kept.append(ch)
        }
        let cut = keepExt ? (kept.isEmpty ? "file" : kept) + "." + ext : kept
            .trimmingCharacters(in: CharacterSet(charactersIn: ". ").union(.whitespacesAndNewlines))
        var base = cut.isEmpty ? "file" : cut
        // No extension, or one no app knows ("Q3.final", "v1.2 report"): Apple's lookup makes up a dynamic type for those.
        let known = UTType(filenameExtension: (base as NSString).pathExtension).map { !$0.isDynamic } ?? false
        if (base as NSString).pathExtension.isEmpty || !known,
           let ext = UTType(mimeType: bareType(type))?.preferredFilenameExtension { base += "." + ext }
        return base
    }

    struct Thread: Equatable {
        let rows: [ChatRow]
        // Older messages kept on the Mac that this read did not bring (the chat says so and links to the board).
        let olderCount: Int
        // The question's buttons, when the Mac says they can be pressed now (#7016).
        var choices: Choices? = nil
        // kosmos#11129: the conversation's current decision (kosmos#11115), nil when none is pinned.
        var pinned: DMPin? = nil
        // kosmos#11129: the read carried a `pinned` key, null or not: the Mac has the pin routes (kosmos#11128 sends the
        // key on every read). A Mac from before them answers a pin with 404.
        var pinKnown = false
    }

    // MARK: Answering a question (kosmos#7016; the board's dmChoicesFrom, dmChoicesHtml and dmChoicePress)

    struct ChoiceOption: Equatable { let n: Int; let label: String; let lasting: Bool }

    struct Choices: Equatable {
        let options: [ChoiceOption]
        // The question's identity, sent back with a press; the Mac answers only the question it names.
        let asked: String
        // The question, its header lines and its options as one value: a question repeated word for word with other
        // choices, or another header, is a new question (dmChoiceSig, dmChoiceHead), so an armed or answered state for
        // the old one never carries over.
        let key: String
        // kosmos#7020: a permission card's request (chat.permissionRequestId, on the live question row), sent with a
        // press so the Mac types it only at that same request. Part of `key`: two prompts can share `asked`.
        var request: String? = nil
        // kosmos#8952 slice (c): the deny-only card's one choice; the press says so and the Mac types it only as the No.
        var denyOnly = false
    }

    struct DenyOnly: Equatable { let n: Int; let label: String; let asked: String }

    // The Mac's denyOnly on a question row: a whole number, words, and a non-empty identity, or nothing.
    static func parseDenyOnly(_ any: Any?) -> DenyOnly? {
        guard let d = any as? [String: Any], let n = integer(d["n"]), (1...9).contains(n),
              let label = d["label"] as? String, !label.isEmpty,
              let asked = d["asked"] as? String, !asked.isEmpty else { return nil }
        return DenyOnly(n: n, label: label, asked: asked)
    }

    struct Permission: Equatable {
        let kind: String
        let says: String?
        let target: String?
        let detail: String?
        let reason: String?
        let allow: Int
        let deny: Int
    }

    // dmChoicesFrom: buttons only where the agent asks now (`asking`), the Mac named the question (`asked`), and its
    // composer is not closed (presence off: it cannot be typed into).
    static func parseChoices(_ obj: [String: Any]) -> Choices? {
        let opts: [ChoiceOption] = (obj["options"] as? [[String: Any]] ?? []).compactMap { o in
            guard let n = integer(o["n"]), let label = o["label"] as? String else { return nil }
            return ChoiceOption(n: n, label: label, lasting: isTrue(o["lasting"]))
        }
        guard !opts.isEmpty, isTrue(obj["asking"]), let asked = obj["asked"] as? String, !asked.isEmpty,
              obj["presence"] as? String != "off" else { return nil }
        let question = (obj["question"] as? [String: Any])?["text"] as? String ?? ""
        let sig = opts.map { "\($0.n)\u{1}\($0.label)" }.joined(separator: "\u{2}")
        let request = permissionRequest(obj["messages"])
        return Choices(options: opts, asked: asked,
                       key: asked + "\u{3}" + choiceHead(question, asked: asked) + "\u{3}" + sig + "\u{3}" + (request ?? ""),
                       request: request)
    }

    // The board's dmChoicesFrom: the last unreported question row's permission.request, only a value the Mac makes
    // (64 lowercase hex).
    static func permissionRequest(_ messages: Any?) -> String? {
        let rows = messages as? [[String: Any]] ?? []
        guard let row = rows.last(where: { $0["kind"] as? String == "question" && !isTrue($0["reported"]) && $0["permission"] is [String: Any] }),
              let request = (row["permission"] as? [String: Any])?["request"] as? String,
              request.utf8.count == 64, request.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) })
        else { return nil }
        return request
    }

    // dmChoiceHead: the question's lines up to the line that holds `asked` (the option lines below it carry a highlight
    // that moves without the question changing).
    static func choiceHead(_ question: String, asked: String) -> String {
        let lines = question.components(separatedBy: "\n")
        let at = lines.firstIndex { $0.trimmingCharacters(in: .whitespaces) == asked } ?? lines.lastIndex { $0.contains(asked) }
        guard let at else { return "" }
        return lines[...at].map { $0.trimmingCharacters(in: .whitespaces) }.joined(separator: "\n")
    }

    // JSONSerialization answers `as? Int` for true and `as? Bool` for 1; the board takes only a whole number
    // (Number.isInteger) and only `=== true`, so these do too.
    static func integer(_ any: Any?) -> Int? {
        guard let num = any as? NSNumber, CFGetTypeID(num) != CFBooleanGetTypeID() else { return nil }
        let d = num.doubleValue
        return d == d.rounded() && abs(d) < 1e9 ? Int(d) : nil
    }
    static func isTrue(_ any: Any?) -> Bool {
        guard let num = any as? NSNumber, CFGetTypeID(num) == CFBooleanGetTypeID() else { return false }
        return num.boolValue
    }

    // kosmos#7137: the board's fedGateMode (web/index.html): whether the shared-room UI shows ("show"), is gated behind
    // Kosmos+ ("signup"), or is off ("hidden"), from the status poll's sourceChannel, federationLive and kosmos_plus.
    // Only a real JSON true counts as true, and only a real JSON false as false (an absent or odd kosmos_plus is
    // "unknown"), as the board's === checks.
    static func fedGateMode(sourceChannel: Any?, federationLive: Any?, kosmosPlus: Any?) -> String {
        let staging = (sourceChannel as? String) == "staging"
        if !(isTrue(federationLive) || staging) { return "hidden" }
        if isTrue(kosmosPlus) { return "show" }
        let plusFalse = (kosmosPlus as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() && !$0.boolValue } ?? false
        if staging && !plusFalse { return "show" }
        return "signup"
    }
    // The board's fedShow(), read off one /api/status answer.
    static func fedShown(fromStatus data: Data) -> Bool {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return fedGateMode(sourceChannel: obj["sourceChannel"], federationLive: obj["federationLive"], kosmosPlus: obj["kosmos_plus"]) == "show"
    }

    static func parsePermission(_ any: Any?) -> Permission? {
        guard let p = any as? [String: Any], let allow = integer(p["allow"]), let deny = integer(p["deny"]) else { return nil }
        func text(_ k: String) -> String? { (p[k] as? String).flatMap { $0.isEmpty ? nil : $0 } }
        return Permission(kind: p["kind"] as? String ?? "other", says: text("says"), target: text("target"), detail: text("detail"),
                          reason: text("reason"), allow: allow, deny: deny)
    }

    // A question row takes the buttons only when it is not the agent's own reported words (dmChoicesHtml).
    static func choices(for row: ChatRow, in thread: Thread) -> Choices? {
        guard row.wayThrough == .question || row.wayThrough == .permission, !row.reported else { return nil }
        if let c = thread.choices { return c }
        // kosmos#8952 slice (c): no buttons for the whole request, but its No, and only on the live (last unreported) row.
        guard let d = row.denyOnly,
              thread.rows.last(where: { ($0.wayThrough == .question || $0.wayThrough == .permission) && !$0.reported })?.id == row.id
        else { return nil }
        return Choices(options: [ChoiceOption(n: d.n, label: d.label, lasting: false)], asked: d.asked,
                       key: "deny\u{3}" + d.asked + "\u{3}\(d.n)\u{1}" + d.label, denyOnly: true)
    }

    // kosmos#8952 slice (c): the choices a press on this thread was for: the thread's buttons, or else the Deny of its live
    // question row (the last unreported one). A refusal line stays while these keep the pressed key. This matches the
    // pressed Deny only because a Deny is drawn on that live row alone (choices(for:)).
    static func liveChoices(_ t: Thread) -> Choices? {
        if let c = t.choices { return c }
        guard let row = t.rows.last(where: { ($0.wayThrough == .question || $0.wayThrough == .permission) && !$0.reported }) else { return nil }
        return choices(for: row, in: t)
    }
    // No thread read, no buttons (dropChoices): the thread without its buttons and without any row's Deny.
    static func withoutChoices(_ t: Thread) -> Thread {
        Thread(rows: t.rows.map { var r = $0; r.denyOnly = nil; return r }, olderCount: t.olderCount, pinned: t.pinned, pinKnown: t.pinKnown)
    }

    // kosmos#8952: a question or permission row with no buttons opens nothing: the board draws none for it either (the same
    // choices), only the window's text. It says where to answer only while it is the newest such row and the agent is
    // waiting on an answer (waitsOnAnswer). A question is also past once a reply from the person went after it; a
    // permission is not, since typed words do not answer one (#6054).
    static func askingNow(_ row: ChatRow, in rows: [ChatRow], waiting: Bool, approval: Bool) -> Bool {
        guard waiting, let way = row.wayThrough, way == .question || way == .permission,
              let at = rows.lastIndex(where: { $0.wayThrough == .question || $0.wayThrough == .permission }),
              rows[at].id == row.id else { return false }
        return askedWay(way, approval: approval) == .permission
            || !rows[(at + 1)...].contains { $0.who == .person && $0.notSent == nil }
    }
    // Review 5: a permission row with neither `permission` (added only where it is pressable) nor kosmos#8952's
    // `denyOnly` (already parsed as a permission) reaches the phone as a plain question row, so while the agent waits
    // on its permission prompt (awaitingApproval) the asked row is a permission.
    static func askedWay(_ way: ChatRow.WayThrough, approval: Bool) -> ChatRow.WayThrough {
        way == .question && approval ? .permission : way
    }
    // The agent's state is a wait on the person (needs_you, question, approval), and it is neither crash looping nor failed
    // to restart.
    // kosmos#10800 review 3: whether the chat itself already says this agent is asking: its buttons (liveChoices), or the
    // row for a question or permission with no buttons that says where to answer (askingNow, kosmos#8952). Then the
    // banner does not say the Question or Needs permission word again (chatStateLine's cardShown).
    static func chatSaysTheAsk(_ t: Thread, agent a: Agent) -> Bool {
        if liveChoices(t) != nil { return true }
        guard let last = t.rows.last(where: { $0.wayThrough == .question || $0.wayThrough == .permission }) else { return false }
        return askingNow(last, in: t.rows, waiting: waitsOnAnswer(a), approval: a.awaitingApproval)
    }
    static func waitsOnAnswer(_ a: Agent) -> Bool {
        ["needs_you", "question", "approval"].contains(a.state) && !a.crashLooping && !a.restartFailed
    }
    // The words after the agent's name on that row, or nil for a row that keeps its link (a file, unsent words). A question
    // can be answered by a reply in this chat (server.js closes a question menu and sends the words); a permission only by
    // a press, so only the computer.
    static func askedLine(_ way: ChatRow.WayThrough, now: Bool) -> String? {
        switch way {
        case .question: return now ? " asked you something. Reply here or on your computer." : " asked you something."
        case .permission: return now ? " needs your permission. Answer it on your computer." : " asked for your permission."
        case .attachment, .draft: return nil
        }
    }

    // kosmos#8957: the one hand-off to the computer's board: every phone control that opens the board says
    // "on your computer's board" and carries this icon (not a chevron, which reads as "more of this app").
    static let boardIcon = "arrow.up.forward.square"
    static let opensOnBoard = "Opens on your computer's board"
    static let opensSignInPage = "Opens the Kosmos+ sign-in page"   // the sign-in fallbacks: a web page, not the board
    // An agent's native chat opens only when the phone's agents list has it; otherwise the tap opens the computer's board
    // (the room's needs-you button, a project member, Tasks' Answer), and only then says so.
    static func opensBoardFor(_ session: String, agents: [Agent]) -> Bool { !agents.contains { $0.session == session } }
    // kosmos#8952 slice (c): the deny-only card's words (Mona Lisa's design, the card's comment 7120105744).
    static let denyOnlyAsk = "Wants to do something that needs your permission."
    static let denyOnlyYesNote = "Yes needs your computer: this request is too long to show here in full."

    // DM_PERM_DOES.
    static func permissionDoes(_ kind: String) -> String {
        switch kind {
        case "delete": return "run a command that deletes files"
        case "command": return "run a command"
        case "create": return "create a file"
        case "edit": return "change a file"
        case "fetch": return "fetch something from the web"
        default: return "do something that needs your permission"
        }
    }

    // "Wants to <what>: <target>." (dmPermissionHtml); the what-words are drawn in the danger colour for a delete.
    static func permissionAsk(_ p: Permission) -> String {
        "Wants to " + permissionDoes(p.kind) + (p.target.map { ": " + $0 } ?? "") + "."
    }

    // The card's buttons: Allow then Deny (the prompt's own options by number), and every other option for Show
    // details. No card at all unless both Allow and Deny are among the options (dmChoicesHtml review 5).
    static func cardButtons(_ c: Choices, _ p: Permission) -> (allow: ChoiceOption, deny: ChoiceOption, more: [ChoiceOption])? {
        guard p.allow != p.deny, let allow = c.options.first(where: { $0.n == p.allow }),
              let deny = c.options.first(where: { $0.n == p.deny }) else { return nil }
        return (allow, deny, c.options.filter { $0.n != p.allow && $0.n != p.deny }.sorted { $0.n < $1.n })
    }

    // pjSentence: the Mac's words as a sentence.
    static func sentence(_ s: String?) -> String {
        let said = (s ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard let first = said.first else { return "" }
        let tail = said.dropFirst()
        return first.uppercased() + tail + (".!?".contains(said.last!) ? "" : ".")
    }

    /* kosmos#7842: for an answer that is not the value (AgentInfoLogic.notTheValue), whether its words replace a
       Profile value already shown: on a 200 or a 404. Every other status keeps the value. (Files has its own rule: filesKeepsShown.) */
    static func answerStands(_ status: Int) -> Bool { status == 200 || status == 404 }

    // kosmos#7840: a 401 or 403 is the phone not being let in (a gate, or the seconds after the computer restarts). One
    // sentence for every screen that reads through the Mac, never the gate's own words (they are for a terminal).
    static let phoneShutOut = "Your computer did not let this phone in just now. Try again in a moment, or open the Agents tab to connect again."
    static let choiceUnsure = "We could not confirm that it went (pressing again may answer twice)."
    static let choiceArmNote = "This one changes what the agent may do from now on. Press it again to choose it."
    static let choiceWaitLine = "Still sending your choice. Try again in a moment."

    // The option's digit is the key typed; its words are checked against the screen; `lasting` confirms a lasting choice;
    // `request` (#7020) names the permission request the card was drawn for.
    static func pressRequest(mac: URL, session: String, option: ChoiceOption, asked: String, request: String? = nil, denyOnly: Bool = false) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/thread", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: [String: Any] = ["text": String(option.n), "chose": option.label, "asked": asked]
        if let request { body["request"] = request }
        if option.lasting { body["lasting"] = true }
        if denyOnly { body["denyOnly"] = true }   // kosmos#8952 slice (c)
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return r
    }

    enum PressResult: Equatable {
        case sent
        // It may have gone: the buttons stay off for the answered lock, and the line says pressing again may answer twice.
        case notSure(String)
        // Nothing was typed: the buttons come back, with the Mac's reason.
        case refused(String)
        var mayHaveSent: Bool { if case .refused = self { return false }; return true }
    }

    // dmChoicePress's reading: only `placed` is sent; `could_not` typed nothing; a 5xx, no answer, or a 200 with any
    // other verdict may have sent the key.
    static func pressResult(status: Int, body: Data?) -> PressResult {
        if status == 0 || status >= 500 { return .notSure(choiceUnsure) }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        guard (200...299).contains(status) else { return .refused(sentence((obj?["error"] as? String) ?? "that did not go; try again")) }
        let d = obj?["delivery"] as? [String: Any]
        let state = d?["state"] as? String
        let because = (d?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        if state == "placed" { return .sent }
        if state == "could_not" { return .refused(sentence(because ?? "that did not go; try again")) }
        return .notSure(choiceUnsure + (because.map { " " + sentence($0) } ?? ""))
    }

    // What a question's buttons show now (dmChoicesHtml): off while a press or a typed send is in the air or the
    // question was just answered, and the line under them. On a card, Sending…, Allowed. / Denied. and the not-sure
    // line go under Allow and Deny (.main), and the arm note goes with whichever part holds the armed choice.
    struct ChoicesState: Equatable {
        var off = false
        var armedN: Int?
        var note: String?
        // The line is the danger colour: it may have gone.
        var danger = false
        // A sure press on a card: "Allowed." or "Denied." stands in place of Allow and Deny (the spec).
        var settled = false
    }
    enum ChoicesPart: Equatable { case plain, main(allow: Int, deny: Int), more }
    static func choicesState(_ part: ChoicesPart, pressing: Bool, typing: Bool, answered: (sure: Bool, n: Int)?,
                             armedN: Int?, unsure: Bool) -> ChoicesState {
        var s = ChoicesState(off: pressing || typing || answered != nil, armedN: armedN)
        if pressing {
            if part != .more { s.note = "Sending\u{2026}" }
            return s
        }
        if let a = answered, a.sure {
            guard case .main(let allow, let deny) = part else {
                if part == .plain { s.note = "Sent." }
                return s
            }
            s.note = a.n == allow ? "Allowed." : a.n == deny ? "Denied." : "Sent."
            s.settled = a.n == allow || a.n == deny
            return s
        }
        // armedN is only ever one of this part's own options, so the note sits with the armed button (the board's armedHere).
        if armedN != nil, answered == nil {
            s.note = choiceArmNote
            return s
        }
        if unsure, part != .more { s.note = choiceUnsure; s.danger = true }
        return s
    }

    // #6172 arm and confirm: a lasting choice's first press arms it; a second press on the same option of the same
    // question within 15 s sends it; one sooner than 0.6 s is the same gesture (a double-tap) and does nothing.
    struct Armed: Equatable { let key: String; let n: Int; let at: Date }
    static let armWindow: TimeInterval = 15
    static let armFloor: TimeInterval = 0.6
    enum ArmStep: Equatable { case send, arm(Armed), ignore }
    static func armStep(_ armed: Armed?, option: ChoiceOption, key: String, now: Date) -> ArmStep {
        guard option.lasting else { return .send }
        if let a = armed, a.key == key, a.n == option.n, now.timeIntervalSince(a.at) < armWindow {
            return now.timeIntervalSince(a.at) < armFloor ? .ignore : .send
        }
        return .arm(Armed(key: key, n: option.n, at: now))
    }
    static func isArmed(_ armed: Armed?, n: Int, key: String, now: Date) -> Bool {
        guard let a = armed else { return false }
        return a.key == key && a.n == n && now.timeIntervalSince(a.at) < armWindow
    }

    static func isoDate(_ s: String?) -> Date? {
        guard let s else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }

    // `{messages:[{at,text,from,kind,delivery,attachment(s),permission}], olderCount}`. A row with no `from` is the
    // person's (engine/chat.js: absent means the operator), `kind: 'kosmos'` is Kosmos's own line, `kind: 'question'`
    // the agent asking; anything else with a `from` is the agent's.
    static func parseThread(_ data: Data) -> Thread? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["messages"] as? [[String: Any]]
        else { return nil }
        let parsed = parseRows(rows, idPrefix: "")
        let older = (obj["olderCount"] as? NSNumber)?.intValue ?? 0
        return Thread(rows: parsed, olderCount: max(0, older), choices: parseChoices(obj), pinned: parseDMPin(obj["pinned"]),
                      pinKnown: obj.keys.contains("pinned"))
    }

    // The rows of a read. `idPrefix` keeps an earlier page's ids apart from the latest read's and from each other.
    static func parseRows(_ rows: [[String: Any]], idPrefix: String) -> [ChatRow] {
        var seen: [String: Int] = [:]
        return rows.compactMap { row in
            guard let text = row["text"] as? String else { return nil }
            let at = row["at"] as? String
            let kind = row["kind"] as? String
            let from = (row["from"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            // kosmos#10857: the wake hello, recognised by its shape as the board's dmRow does (kosmos#10835): no sender,
            // automatic, exactly "hello", no file. Every wake sender (the board and this app's AgentInfoLogic) posts exactly
            // that, so rows already stored read right. Known limit, shared with the board: a forwarded "hello" (#8864) reads
            // as the wake too.
            let isWake = from == nil && kind != "question" && kind != "kosmos" && isTrue(row["automatic"])
                && text == "hello" && (row["attachment"] == nil || row["attachment"] is NSNull) && (row["attachments"] as? [Any])?.isEmpty != false
            let who: ChatRow.Who = (kind == "kosmos" || isWake) ? .kosmos : (kind == "question" || from != nil) ? .agent : .person
            // The Mac's own id where it gives one; otherwise a stable one from the row (two rows can share a time).
            let base = (row["id"] as? String).flatMap { $0.isEmpty ? nil : "id|" + $0 } ?? ((at ?? "") + "|" + (from ?? "") + "|" + (kind ?? ""))
            let n = seen[base, default: 0]
            seen[base] = n + 1
            var notSent: String? = nil
            var because: String? = nil
            var resendable = false
            var retryable = false
            var retrying = false
            // kosmos#11466 (Josh 12-18): a message the Mac holds and sends itself reads as sent: no note, no reason.
            if who == .person, let d = row["delivery"] as? [String: Any], let state = d["state"] as? String, state != "placed", state != "held" {
                let failed = state == "could_not" && d["duplicateOf"] == nil
                notSent = state == "unconfirmed" ? "Not confirmed" : failed ? Board.failedWords : "Not sent"
                because = (d["because"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                let wire = (row["wire"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                resendable = failed && wire == nil
                retryable = (d["retryable"] as? Bool) == true
                retrying = (d["retrying"] as? Bool) == true
            }
            // A permission is read only on a question row (the board's m.kind === 'question' && m.permission).
            let permission = kind == "question" ? parsePermission(row["permission"]) : nil
            // Marked a permission prompt whenever the Mac says it is one; the card itself needs Allow and Deny it can read.
            let denyOnly = kind == "question" ? parseDenyOnly(row["denyOnly"]) : nil
            let isPermission = kind == "question" && (row["permission"] is [String: Any] || denyOnly != nil)
            let way: ChatRow.WayThrough? = (row["draft"] as? Bool) == true ? .draft : isPermission ? .permission
                : kind == "question" ? .question
                : ((row["attachment"] != nil && !(row["attachment"] is NSNull)) || (row["attachments"] as? [Any])?.isEmpty == false) ? .attachment : nil
            return ChatRow(id: idPrefix + base + "#\(n)", atRaw: at, at: isoDate(at), text: text, who: who, notSent: notSent, wayThrough: way,
                           because: because, resendable: resendable, retryable: retryable, retrying: retrying,
                           permission: permission, denyOnly: denyOnly, reported: isTrue(row["reported"]), attachments: parseAttachments(row),
                           replyTo: (row["replyTo"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                           reactions: parseReactions(row["reactions"]), from: from, earlierPart: isTrue(row["earlierPart"]),
                           preview: parseLinkPreview(row["preview"]),
                           draftId: way == .draft && kind == "kosmos" ? draftId(row["draftId"]) : nil,
                           options: who == .agent && from != nil && kind == nil ? parseReplyOptions(row["options"]) : [],
                           automatic: who == .person && isTrue(row["automatic"]),
                           wake: isWake ? wakeState(row["delivery"]) : nil,
                           kosmosNotice: who == .agent && isTrue(row["kosmos"]))
        }
    }

    // kosmos#10857: how far the wake hello got, from its delivery (the board's dmRow: placed, unconfirmed, anything else
    // or none is not reached, with the Mac's reason when it gave one).
    static func wakeState(_ delivery: Any?) -> ChatRow.Wake {
        let d = delivery as? [String: Any]
        switch d?["state"] as? String {
        case "placed": return .placed
        case "unconfirmed": return .unconfirmed
        default: return .notReached((d?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 })
        }
    }

    // kosmos#10857: the board's words for the wake hello (dmRow, kosmos#10835), word for word.
    static func wakeLine(_ wake: ChatRow.Wake, name: String) -> String {
        let who = name.isEmpty ? "them" : name
        switch wake {
        case .placed: return "Kosmos said hello to wake \(who)."
        case .unconfirmed: return "Kosmos said hello to wake \(who). It may not have reached them."
        case .notReached(let because):
            return "Kosmos tried to say hello to wake \(who), but it did not reach them." + (because.map { " " + sentence($0) } ?? "")
        }
    }

    /* kosmos#10699: the answers on an agent's reply, read as the board page reads them (dmReplyOptionsHtml): every
       non-empty string, in order. The Mac checks the list before it keeps it (engine/chat.js replyOptionsProblem), so
       the phone does not check it again by rules of its own, which could disagree with the page on the same row. */
    static func parseReplyOptions(_ raw: Any?) -> [String] {
        guard let list = raw as? [Any] else { return [] }
        return list.compactMap { ($0 as? String).flatMap { $0.isEmpty ? nil : $0 } }
    }

    /* kosmos#10699, the board's dmOpenOptionsAt: the one row whose answer buttons are drawn, the newest agent reply with
       answers, while the person has written nothing after it. Kosmos's own rows and an automatic row do not count. */
    static func openOptionsRow(_ rows: [ChatRow]) -> String? {
        for row in rows.reversed() {
            if row.who == .agent, !row.options.isEmpty, row.atRaw != nil { return row.id }
            if row.who == .person, !row.automatic { return nil }
        }
        return nil
    }

    // MARK: Earlier messages (kosmos#7016 part 3; the board's EARLIER, earlierFetch, earlierMore, earlierFillGap)

    // A page of up to 200 messages ending just before `before`, which counts from the OLDEST message, so a send
    // cannot shift a page.
    static func olderRequest(mac: URL, session: String, before: Int) -> URLRequest? {
        guard isAgentSession(session), before > 0, before < 1_000_000_000 else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/thread/older?before=\(before)", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    enum OlderRead: Equatable {
        // The rows asked for, oldest first, each one's position counted from the oldest message, and the count still
        // before them. Positions come from the Mac's rows, so a row the phone cannot draw (no text) shifts nothing.
        case page(rows: [ChatRow], positions: [Int], olderCount: Int)
        // The answer was not the range asked for: the conversation changed under the page.
        case moved
        // The Mac's own words, or the board's sentence when it gave none.
        case failed(String)
    }

    static let olderFailed = "We could not read the earlier messages."

    // earlierFetch: the answer must be exactly the range asked for (a page ending at `before`); a thread that shrank
    // in between answers a clamped range, which prepended here would be wrong or doubled rows.
    static func readOlder(status: Int, data: Data?, before: Int) -> OlderRead {
        let obj = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        guard (200...299).contains(status), let rows = obj?["messages"] as? [[String: Any]] else {
            let said = (obj?["error"] as? String).flatMap { $0.isEmpty ? nil : sentence($0) }
            return .failed(status == 0 ? olderFailed : said ?? olderFailed)
        }
        let olderCount = integer(obj?["olderCount"]) ?? 0
        guard olderCount >= 0, olderCount + rows.count == before else { return .moved }
        // An empty page would make no progress and be asked again on every read (review 4).
        guard !rows.isEmpty else { return .failed(olderFailed) }
        // Ids by position from the oldest message: stable across pages and reads, never shared with the latest read.
        let parsed = parseRows(rows, idPrefix: "older|\(olderCount)|")
        // The position of each row kept, by the same rule parseRows keeps it (it has text).
        let positions = rows.indices.filter { rows[$0]["text"] is String }.map { olderCount + $0 }
        return .page(rows: parsed, positions: positions, olderCount: olderCount)
    }

    // The earlier messages shown in one open chat, and where they reach.
    struct Earlier: Equatable {
        var open = false
        // The position of the oldest row loaded (0: the first message is loaded).
        var before = 0
        // The position just after the newest earlier row.
        var end = 0
        var rows: [ChatRow] = []
        var loading = false
        var filling = false
        // A failed load: the line says so until Try again, and nothing loads by itself meanwhile.
        var because: String?
        // "The thread changed under the page" answers in a row.
        var moved = 0
        // The failure is that the thread kept moving, so Try again starts from the latest read (the board's handler).
        var movedOut = false
        // Bumped by every reset (the board's EARLIER.opening): an answer that comes back for an older one is dropped.
        var opening = 0
    }

    // earlierNearTop: whether reaching the top should load the page before it.
    static func shouldLoadEarlier(_ e: Earlier, olderCount: Int) -> Bool {
        if e.loading { return false }
        if e.open { return e.before > 0 && e.because == nil }
        return olderCount > 0
    }

    // The chat's gate: only once the first scroll to the newest message has settled (or the chat is too short to
    // scroll), only with the top on screen, and only when shouldLoadEarlier allows.
    static func shouldAsk(settled: Bool, topVisible: Bool, earlier: Earlier, olderCount: Int) -> Bool {
        settled && topVisible && shouldLoadEarlier(earlier, olderCount: olderCount)
    }

    // The state as a load starts (opening it at the read's olderCount the first time).
    static func startLoad(_ e: Earlier, olderCount: Int) -> Earlier {
        var next = e.open ? e : Earlier(open: true, before: olderCount, end: olderCount, moved: e.moved, opening: e.opening + 1)
        next.loading = true
        next.because = nil
        return next
    }

    // earlierMore's outcome: rows prepended; the thread moved (start again once, then a failure); or failed.
    // An answer for an older opening than the state's is dropped: nil.
    static func finishLoad(_ e: Earlier, with read: OlderRead, opening: Int) -> Earlier? {
        guard opening == e.opening, e.loading else { return nil }
        var next = e
        next.loading = false
        switch read {
        case .page(let rows, _, let olderCount):
            next.rows = rows + e.rows
            next.before = olderCount
            next.moved = 0
        case .moved:
            next.moved = e.moved + 1
            if next.moved < 2 { return Earlier(moved: next.moved, opening: e.opening + 1) }
            next.because = olderFailed
            next.movedOut = true
        case .failed(let why):
            next.because = why
        }
        return next
    }

    // kosmos#8221 slice 15: an answer's kind for the sample trace (a moved answer reads as a reset, not as a page).
    static func olderKind(_ read: OlderRead) -> String {
        switch read { case .page: return "page"; case .moved: return "moved"; case .failed: return "failed" }
    }

    // Try again: the failure is cleared and the moved count starts over. After a thread that kept moving, it starts
    // again from the latest read (closed, so the next load opens at its olderCount), as the board's Try again does.
    static func retryEarlier(_ e: Earlier) -> Earlier {
        if e.movedOut { return Earlier(opening: e.opening + 1) }
        var next = e
        next.because = nil
        next.moved = 0
        return next
    }

    // A moved answer during a gap fill: start again, as earlierFillGap does.
    static func resetEarlier(_ e: Earlier) -> Earlier { Earlier(moved: e.moved, opening: e.opening + 1) }

    // earlierFillGap: messages that left the latest 200 while the chat was open sit at [end, olderCount).
    static func hasGap(end: Int, olderCount: Int) -> Bool { olderCount > end }

    // The rows a gap page brings: only those at or after `end` (the page may reach further back than the gap), by
    // their positions, so a row the phone dropped shifts nothing.
    static func gapRows(_ rows: [ChatRow], positions: [Int], end: Int) -> [ChatRow] {
        zip(rows, positions).filter { $0.1 >= end }.map(\.0)
    }

    // The item kept in place when a page lands above: the first message row on screen. Never a day line: its id is
    // built from the first row of its day, so a page ending on that same day takes the line (and its id) away, and
    // nothing would be kept (review 6).
    static func anchorItem(_ items: [ChatItem], onScreen: Set<String>) -> String? {
        items.first { item in
            if case .row = item.kind { return onScreen.contains(item.id) }
            return false
        }?.id
    }

    // What the chat draws: the earlier rows, then the latest read's.
    static func shownRows(_ e: Earlier, thread: Thread) -> [ChatRow] { e.open ? e.rows + thread.rows : thread.rows }

    // kosmos#7265 (Josh 10-27): a read that slid the latest window (a new message pushes the oldest out) took those rows
    // off the top of an open chat, and a scroll view keeps its offset, so the conversation the person was reading jumped.
    // The rows that left are kept in the loaded earlier rows from the previous read itself: only when the two reads
    // overlap by id (the fresh window's first row is the previous one's row at the same position), and not while a page
    // or a gap fill is in flight (they write the same rows). Otherwise unchanged, and fillGap fetches them as before.
    static func carryDropped(_ e: Earlier, previous: Thread?, fresh: Thread) -> Earlier {
        guard let previous, !e.loading, !e.filling else { return e }
        let shift = fresh.olderCount - previous.olderCount
        guard shift > 0, shift < previous.rows.count, let first = fresh.rows.first, previous.rows[shift].id == first.id else { return e }
        let dropped = Array(previous.rows[..<shift])   // positions previous.olderCount ..< fresh.olderCount
        var next = e
        if !e.open {
            next.open = true
            next.rows = dropped
            next.before = previous.olderCount
            next.end = fresh.olderCount
            return next
        }
        // Open: only what lies at or after the loaded rows' end, and only when they reach the previous window.
        guard e.end >= previous.olderCount, e.end < fresh.olderCount else { return e }
        let known = Set(e.rows.map(\.id))
        next.rows = e.rows + dropped[(e.end - previous.olderCount)...].filter { !known.contains($0.id) }
        next.end = fresh.olderCount
        return next
    }

    // kosmos#7348 (Josh 10-27): the box filled back with exactly the text just sent, within a few seconds of the send (the
    // keyboard's dictation or Writing Tools finishing after the box was cleared): one more tap would post it twice.
    static let sentRefillWindow: TimeInterval = 5
    // Only a jump from an empty box straight to the whole text (review: typing "okay" after sending "ok" passes through
    // "ok" one letter at a time and must not be wiped).
    static func refilledWithSent(_ box: String, was: String, sent: String?, sentAt: Date?, now: Date) -> Bool {
        guard was.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return false }
        guard let sent, let sentAt, now.timeIntervalSince(sentAt) <= sentRefillWindow else { return false }
        let b = box.trimmingCharacters(in: .whitespacesAndNewlines)
        return !b.isEmpty && b == sent.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // kosmos#7265: where the eager newest rows begin, kept by the row's id from the chat's opening, so a new message
    // never moves a row from the eager stack back to the lazy rows above the reader (its height would be estimated
    // again and the conversation jump). `from` nil, or a row no longer shown: the last `eager` rows, as at opening.
    static func eagerStart(_ items: [ChatItem], from: String?, eager: Int) -> Int {
        if let from, let at = items.firstIndex(where: { $0.id == from }) { return at }
        return max(0, items.count - eager)
    }

    // A read of the conversation: the conversation, the Mac's own reason it could not give one (a name it refuses, a
    // history it could not read), or no answer at all.
    // kosmos#7810: `unchanged` is the Mac's 304 to a read that named the conversation's ETag: what is shown is current.
    enum ThreadRead: Equatable { case thread(Thread), refused(String), noAnswer, unchanged }

    static func readThread(status: Int, data: Data?) -> ThreadRead {
        if status == 304 { return .unchanged }
        let obj = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if (200...299).contains(status) {
            // A conversation the Mac cannot file says so (historyUnfilable), rather than reading as an empty one. Its
            // messages sent from here stay under the reason as they are (ChatView draws pending ones with no thread):
            // one the Mac took shows as sent, since no row will ever come to settle it.
            if obj?["historyUnfilable"] as? Bool == true, let why = obj?["historyBecause"] as? String, !why.isEmpty { return .refused(why) }
            if let data, let t = parseThread(data) { return .thread(t) }
            if let why = obj?["historyBecause"] as? String, !why.isEmpty { return .refused(why) }
            return .noAnswer
        }
        if (400...499).contains(status), let error = obj?["error"] as? String, !error.isEmpty { return .refused(error) }
        return .noAnswer
    }

    // MARK: Laying the conversation out (Mona Lisa's slice 3a spec: runs, times, day lines)

    struct ChatItem: Equatable, Identifiable {
        enum Kind: Equatable {
            case day(String)
            // A bubble's time and tail go on the last of a run; the spacing above it is the run's.
            case row(ChatRow, firstOfRun: Bool, lastOfRun: Bool)
        }
        let id: String
        let kind: Kind
    }

    // A day line whenever the day changes between messages. A run is consecutive messages from the same side on the
    // same day; Kosmos's lines and way-through rows stand alone.
    static func chatItems(_ rows: [ChatRow], now: Date, calendar: Calendar) -> [ChatItem] {
        func inRun(_ r: ChatRow) -> Bool { r.who != .kosmos && r.wayThrough == nil }
        func together(_ a: ChatRow?, _ b: ChatRow) -> Bool {
            guard let a, inRun(a), inRun(b), a.who == b.who else { return false }
            if let x = a.at, let y = b.at { return calendar.isDate(x, inSameDayAs: y) }
            return true
        }
        var out: [ChatItem] = []
        var shownDay: Date?
        for (i, r) in rows.enumerated() {
            if let at = r.at, shownDay.map({ !calendar.isDate(at, inSameDayAs: $0) }) ?? true {
                out.append(ChatItem(id: "day|" + r.id, kind: .day(dayLine(at, now: now, calendar: calendar))))
                shownDay = at
            }
            let prev = i > 0 ? rows[i - 1] : nil
            let next = i + 1 < rows.count ? rows[i + 1] : nil
            out.append(ChatItem(id: r.id, kind: .row(r, firstOfRun: !together(prev, r), lastOfRun: next.map { !together(r, $0) } ?? true)))
        }
        return out
    }

    // "Today", "Yesterday", then "Monday 21 October" (with the year when it is not this year).
    static func dayLine(_ day: Date, now: Date, calendar: Calendar) -> String {
        if calendar.isDate(day, inSameDayAs: now) { return "Today" }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(day, inSameDayAs: yesterday) { return "Yesterday" }
        let f = DateFormatter()
        f.calendar = calendar
        f.timeZone = calendar.timeZone
        f.locale = calendar.locale ?? Locale(identifier: "en_GB")
        f.dateFormat = calendar.component(.year, from: day) == calendar.component(.year, from: now) ? "EEEE d MMMM" : "EEEE d MMMM yyyy"
        return f.string(from: day)
    }

    // What changes when a new message arrives, for following it down: not the count alone (the Mac sends at most the
    // last 200, so a long conversation keeps its count as it moves) and not the last row alone (the Mac puts its live
    // question row last, with no time). The count with the last row that has the Mac's time.
    static func followKey(_ thread: Thread) -> String {
        "\(thread.rows.count)|" + (thread.rows.last(where: { $0.atRaw != nil })?.id ?? "")
    }

    // MARK: Sending

    // A message the person sent from this chat, shown until the conversation holds the row the Mac kept for it.
    struct PendingSend: Equatable, Identifiable {
        enum State: Equatable {
            case sending
            // The Mac kept a row for it at this time (delivered, or held to send itself, kosmos#11466): shown as sent,
            // full strength, until a read brings that row.
            case kept(at: String)
            // The Mac kept a row for it at this time but did not deliver it (the row will say Not sent, and is sent
            // again from there). Shown faded with the same words the row will have, never as sent, and with nothing to
            // tap (the row it becomes is the one place to send it again).
            case keptUndelivered(at: String, note: String)
            // The Mac took it but kept no row (or did not say when): shown as sent until a read holds the same words.
            case taken
            // Not taken: the Mac's own reason when it gave one, or nil when no answer came (it may have arrived; a read
            // that holds the same words, written after it was sent, clears it).
            case failed(reason: String?)
            // The Mac could not confirm it arrived and kept no row: it may have. "Not confirmed", nothing to tap (a second
            // copy may duplicate it); a read holding the same words clears it.
            case unconfirmed
        }
        let id: String
        let text: String
        let at: Date
        var state: State = .sending
        // The newest row time the conversation had already shown when it was sent: a row that clears it must be newer,
        // so an earlier "ok" never stands in for one that was never sent.
        var after: String? = nil
        // kosmos#7071: the files it carries, sent again with it by a retry.
        var files: [Attached] = []
        // kosmos#7083: the `at` of the message it answers, sent again with it by a retry.
        var replyTo: String? = nil
        var failed: Bool { if case .failed = state { return true } else { return false } }
        var shownAsSent: Bool { switch state { case .kept, .taken: return true; default: return false } }
        // What the person can do with it by hand: delete one that failed, or one taken that no read has matched yet.
        var deletable: Bool { switch state { case .failed, .taken, .unconfirmed: return true; default: return false } }
    }

    // kosmos#7348 (Josh 10-27: after a send the conversation crept down in steps). The real rows and the sends a read is
    // expected to turn into rows are grouped together, so a pending bubble is drawn with the day line and run it will have
    // and the message before it already ends its run; otherwise that all changes at the read and moves the rows above.
    // A failed or unconfirmed send may have no row coming, so it and every send drawn after it stay out, and the message
    // before it keeps its time line. A send with files stands alone, as its row does (a file row is in no run).
    struct PendingPlace: Equatable { var day: String?; var first: Bool; var last: Bool }
    static func chatItems(_ rows: [ChatRow], pending: [PendingSend], now: Date, calendar: Calendar) -> (items: [ChatItem], places: [String: PendingPlace]) {
        let prefix = "pending|"
        let coming = pending.prefix { $0.state != .unconfirmed && !$0.failed }
            .map { ChatRow(id: prefix + $0.id, atRaw: nil, at: $0.at, text: $0.text, who: .person, wayThrough: $0.files.isEmpty ? nil : .attachment) }
        var items: [ChatItem] = []
        var places: [String: PendingPlace] = [:]
        var day: String?
        for item in chatItems(rows + coming, now: now, calendar: calendar) {
            switch item.kind {
            case .day(let label):
                if item.id.hasPrefix("day|" + prefix) { day = label } else { items.append(item) }
            case .row(let row, let first, let last):
                if row.id.hasPrefix(prefix) {
                    places[String(row.id.dropFirst(prefix.count))] = PendingPlace(day: day, first: first, last: last)
                    day = nil
                } else { items.append(item) }
            }
        }
        return (items, places)
    }

    // The Mac's answer to a send. POST /api/agent/<name>/thread answers 200 with `delivery` (its `at` is the row it
    // kept) and `recorded` (whether it kept one); a refusal answers 4xx with `{error}`.
    enum SendResult: Equatable { case kept(at: String), keptUndelivered(at: String, note: String), taken, unconfirmed, refused(String?), noAnswer }

    static func sendResult(status: Int, body: Data?) -> SendResult {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if (200...299).contains(status), let d = obj?["delivery"] as? [String: Any], let state = d["state"] as? String {
            if obj?["recorded"] as? Bool == true, let at = d["at"] as? String, !at.isEmpty {
                // kosmos#11466: held (the Mac sends it itself) is shown as sent, as its row will be.
                return state == "placed" || state == "held" ? .kept(at: at)
                    // kosmos#7136: the words its row will have once read (failedWords, or "Not sent" for a kept copy).
                    : .keptUndelivered(at: at, note: state == "unconfirmed" ? "Not confirmed"
                        : d["duplicateOf"] == nil ? Board.failedWords : "Not sent")
            }
            if state == "placed" { return .taken }
            if state == "unconfirmed" { return .unconfirmed }
            return .refused((d["because"] as? String).flatMap { $0.isEmpty ? nil : $0 })
        }
        // A 5xx may come from the relay or tunnel after the Mac took the message, so it is no answer (a retry reads
        // first), even when it carries words. The board's refusals are 4xx; its one 500 (a request it could not read,
        // server.js thread POST) sent nothing, which the read before a retry finds.
        if status == 0 || status >= 500 { return .noAnswer }
        return .refused((obj?["error"] as? String).flatMap { $0.isEmpty ? nil : $0 })
    }

    /// kosmos#8246: the messages of a conversation that did not send (refused, no answer, or kept by the Mac with the
    /// failedWords note), by id. A chat buzzes when this set gains an id; "not confirmed"
    /// and a message the Mac holds to send itself are not in it (they may go).
    static func failedPendingIDs(_ pending: [PendingSend]) -> Set<String> {
        Set(pending.compactMap {
            switch $0.state {
            case .failed: return $0.id
            case .keptUndelivered(_, let note) where note == failedWords: return $0.id
            default: return nil
            }
        })
    }
    static func pendingState(after result: SendResult) -> PendingSend.State {
        switch result {
        case .kept(let at): return .kept(at: at)
        case .keptUndelivered(let at, let note): return .keptUndelivered(at: at, note: note)
        case .taken: return .taken
        case .unconfirmed: return .unconfirmed
        case .refused(let why): return .failed(reason: why)
        case .noAnswer: return .failed(reason: nil)
        }
    }

    // The pending messages still to show once a read of the conversation is in. One the Mac kept a row for goes when the
    // read holds that row (by the Mac's own time). One taken without a row, or one that got no answer, goes when the
    // read holds a message of the person's with the same words (sameWords) written no earlier than a minute before it
    // was sent (the clocks can differ). Each thread row stands for one pending message at most. One still sending,
    // or refused with the Mac's reason (which kept no row), stays.
    static func settled(_ pending: [PendingSend], with thread: Thread) -> [PendingSend] {
        var unused = thread.rows.filter { $0.who == .person }
        var gone = Set<String>()
        // First the messages the Mac named a row for (by its own time), so a match by words can never take their row.
        for p in pending {
            switch p.state {
            case .kept(let at), .keptUndelivered(let at, _):
                if let i = unused.firstIndex(where: { $0.atRaw == at }) { unused.remove(at: i); gone.insert(p.id) }
            default: break
            }
        }
        // Then the ones matched by words, against the rows left.
        for p in pending {
            switch p.state {
            case .taken, .unconfirmed, .failed(reason: nil):
                let words = sameWords(p.text)
                func newer(_ r: ChatRow) -> Bool {
                    if let after = p.after { return (r.atRaw.flatMap(isoDate) ?? .distantPast) > (isoDate(after) ?? .distantFuture) }
                    return r.at.map { $0 >= p.at.addingTimeInterval(-60) } ?? true
                }
                if let i = unused.firstIndex(where: { sameWords($0.text) == words && newer($0) }) { unused.remove(at: i); gone.insert(p.id) }
                // Delivered but never written down (the Mac said so: recorded false): once a read holds a row newer than
                // the send and still not this one, it never will. It goes, as it is absent from the board's own chat too,
                // rather than sitting under every later reply.
                else if p.state == .taken, p.after != nil, thread.rows.contains(where: newer) { gone.insert(p.id) }
            default: break
            }
        }
        return pending.filter { !gone.contains($0.id) }
    }

    // The line under a message that was not taken (the spec's wording), decided when it is drawn: an agent that is not
    // running cannot take it, so there is nothing to try again until it is.
    static func notSentLine(agentRunning: Bool, name: String) -> (text: String, canRetry: Bool) {
        agentRunning ? ("Not sent. Tap to try again.", true) : ("Not sent. \(name) isn't running on your computer.", false)
    }
}

// kosmos#7136: a message the Mac could not deliver, as the board's dmFailedLine (web/index.html, kosmos#6720) draws it:
// one quiet line under the bubble, "Message failed to deliver, try again." where it can be sent again, else "Message
// failed to deliver.", "sending…" while it goes, and the reason only heard. Try again sends the same words into the same
// row (retry_of), so it stays one message.
extension Board {
    static let failedWords = "Message failed to deliver"

    struct FailedLine: Equatable {
        // "try again", "sending…", or nil where it cannot be sent again.
        let button: String?
        let canRetry: Bool
        // The Mac's reason as a sentence, heard as the line's hint (the board's tooltip).
        let because: String
        var text: String { failedWords + (button.map { ", " + $0 + "." } ?? ".") }
    }

    // The `at` of the person's newest message in the thread (the board's DM_NEWEST_MINE_AT): sent again behind a newer one
    // it would arrive out of order, so only that one is offered.
    static func newestMineAt(_ rows: [ChatRow]) -> String? {
        rows.last { $0.who == .person && !($0.atRaw ?? "").isEmpty }?.atRaw
    }

    // nil for a row that does not get the line. `flying`: this phone is sending it again now.
    static func failedLine(_ row: ChatRow, newestMineAt: String?, flying: Bool) -> FailedLine? {
        guard row.who == .person, row.notSent == failedWords || (row.retrying && flying) else { return nil }
        let newest = newestMineAt == nil || newestMineAt == row.atRaw
        let canRetry = row.canSendAgain && newest
        let button = flying && (canRetry || row.retrying) ? "sending\u{2026}" : canRetry ? "try again" : nil
        return FailedLine(button: button, canRetry: canRetry && !flying, because: sentence(row.because ?? "we could not reach them"))
    }

    // POST /api/agent/<name>/thread {text, retry_of}: the board's dmRetrySend. The words go exactly as the row holds them
    // (the Mac takes the retry only with these words).
    static func retryRequest(mac: URL, session: String, text: String, retryOf at: String) -> URLRequest? {
        guard isAgentSession(session), !at.isEmpty else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/thread", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["text": text, "retry_of": at])
        return r
    }

    // What the board says after Try again (dmRetrySend): a refusal, said under the box as well; otherwise what happened,
    // only heard.
    struct RetrySaid: Equatable { let said: String; let refused: Bool }
    static let retryNoAnswer = "We could not reach Kosmos, so we cannot tell whether it went. Look at the conversation before trying again."

    static func retryResult(status: Int, body: Data?) -> RetrySaid {
        if status == 0 { return RetrySaid(said: retryNoAnswer, refused: true) }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        guard (200...299).contains(status) else {
            let why = (obj?["error"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "we could not send it again"
            return RetrySaid(said: sentence(why), refused: true)
        }
        let state = (obj?["delivery"] as? [String: Any])?["state"] as? String
        return RetrySaid(said: state == "placed" ? "Sent."
            : state == "unconfirmed" ? "We could not confirm it went. Check its window before sending it again."
            : failedWords + ".", refused: false)
    }
}

// kosmos#7089: the chat's search, as the board's talkFilterRows and pjNoMatchSentence (web/index.html). It filters the
// rows already loaded, on the phone, with no new read. A row stays when the words, trimmed and in any case, are in who
// said it or in its text. An agent's row is named by this chat's agent, as the phone names every such row; a person's row
// by nothing (the board's dmWho gives "" with no `from`), so a person's row, like a Kosmos line, matches by its text only.
extension Board {
    static func chatSearching(_ query: String) -> Bool { !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    static func chatFilter(_ rows: [ChatRow], agentName: String, query: String) -> [ChatRow] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if needle.isEmpty { return rows }
        let who = agentName.lowercased()
        return rows.filter { ($0.who == .agent && who.contains(needle)) || $0.text.lowercased().contains(needle) }
    }

    static let chatSentWhileSearching = "Once it arrives, your message shows only if it matches the search."

    static func chatNoMatch(_ query: String) -> String {
        "Nothing here matches \"\(query.trimmingCharacters(in: .whitespacesAndNewlines))\". Clearing the search brings the conversation back."
    }
}

// kosmos#7120: the context gauge, as the board's pctOf and memBand (web/index.html) and its memPrint words.
extension Board {
    enum MemBand: Equatable { case ok, warn, high }
    static let memoryWarm = 60.0          // the board's WARM: amber from here
    static let memoryNearlyFull = 80.0    // the board's NEARLY_FULL: red from here

    // context.percent when it is a finite number (never a true or false), else unknown; held to 0...100 (the engine
    // caps it at 100), so nothing downstream meets a value no ring or word can show.
    static func contextPercent(_ raw: Any?) -> Double? {
        guard let ctx = raw as? [String: Any], let n = ctx["percent"] as? NSNumber,
              CFGetTypeID(n) != CFBooleanGetTypeID(), n.doubleValue.isFinite else { return nil }
        return min(max(n.doubleValue, 0), 100)
    }

    // A real JSON true, not a 1 (the board's `=== true`: a shape it does not understand is not evidence).
    static func isRealTrue(_ raw: Any?) -> Bool {
        guard let n = raw as? NSNumber else { return false }
        return CFGetTypeID(n) == CFBooleanGetTypeID() && n.boolValue
    }

    static func memBand(_ pct: Double?) -> MemBand? {
        guard let pct else { return nil }
        return pct >= memoryNearlyFull ? .high : pct >= memoryWarm ? .warn : .ok
    }

    // What VoiceOver hears for the gauge, in the board's words (memPrint): "memory Full" or "memory 82%"; nothing
    // when the percent is unknown (the ring is not drawn then either).
    static func memoryWords(_ pct: Double?, full: Bool) -> String? {
        guard let pct else { return nil }
        if full { return "memory Full" }
        let shown = pct.rounded() == pct ? String(Int(pct)) : String(format: "%.1f", pct)
        return "memory \(shown)%"
    }
}

// kosmos#7197 (review 3): which Mac a "not answering" line names. A shown list, and a chat opened from it, belong to
// the Mac they came from, even after the app has moved on to another Mac (a reconnect can pick the account's other
// one while it waits for Allow), so the shown Mac comes first; the phase's Mac only when nothing was shown.
extension Board {
    static func failingMacName(shown: String?, phase: String?) -> String? {
        if let s = shown, !s.isEmpty { return s }
        return phase
    }

    // kosmos#7416 slice 2: Kosmos+'s last_seen for the computer a "not answering" screen names, from the account's
    // list. By address when the screen knows it (a failed page's host, the Mac being opened), else by name, and by name
    // only when one listed computer has it: two of one name give no time rather than the other one's.
    static func lastSeen(_ macs: [Mac], address: String?, name: String?) -> Double? {
        listedMac(macs, address: address, name: name)?.lastSeen
    }

    static func listedMac(_ macs: [Mac], address: String?, name: String?) -> Mac? {
        if let a = address?.lowercased(), !a.isEmpty {
            return macs.first(where: { $0.address.lowercased() == a })
        }
        guard let n = name, !n.isEmpty else { return nil }
        let named = macs.filter { $0.name == n }
        return named.count == 1 ? named[0] : nil
    }

    // How far ahead of this phone's clock a time may be and still be taken as now (the board's 60 s too).
    static let clockAllowance: Double = 60

    // kosmos#7416: here, not in ShellLogic.swift, because the switcher (switcherRows) uses it and the agentinfo, newtask
    // and tasks LogicTests runners compile BoardLogic.swift without ShellLogic.swift.
    // When a computer was last heard from, in Mona Lisa's time words (#7416 card): `words` is "8:12 PM" today,
    // "yesterday at 8:12 PM", "Tuesday at 8:12 PM" within the week, "Oct 21" before that, as the switcher ("Not
    // answering since 8:12 PM") and the list's line ("last heard 8:12 PM") say them; `inSentence` adds what a sentence
    // needs ("We last heard from it at 8:12 PM", "on Tuesday at 8:12 PM", "on Oct 21"), as the board does. `lastSeen` is unix
    // seconds, in the app the later of Kosmos+'s last_seen and the app's own last good read (Board.lastHeard). nil when
    // there is none (0: never seen) and for a time more than clockAllowance ahead of now (Board.lastHeard already drops
    // such a last_seen; this is the same rule for any other caller). One function for the message and the switcher.
    struct Heard: Equatable {
        let words: String
        let inSentence: String
    }

    static func heardWhen(_ lastSeen: Double?, now: Date = Date(),
                          calendar: Calendar = .current, locale: Locale = .current) -> Heard? {
        guard let s = lastSeen, s.isFinite, s > 0 else { return nil }
        let t = Date(timeIntervalSince1970: s)
        guard t.timeIntervalSince(now) <= clockAllowance else { return nil }
        func words(_ template: String) -> String {
            let f = DateFormatter()
            f.locale = locale
            f.calendar = calendar
            f.timeZone = calendar.timeZone
            f.setLocalizedDateFormatFromTemplate(template)
            return f.string(from: t)
        }
        let clock = words("jmm")
        // Calendar days, so a clock change is not a day.
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: t), to: calendar.startOfDay(for: now)).day ?? 0
        if days <= 0 { return Heard(words: clock, inSentence: "at \(clock)") }
        if days == 1 { return Heard(words: "yesterday at \(clock)", inSentence: "yesterday at \(clock)") }
        if days < 7 { let w = "\(words("EEEE")) at \(clock)"; return Heard(words: w, inSentence: "on \(w)") }
        let d = words("MMMd")
        return Heard(words: d, inSentence: "on \(d)")
    }

    // Review 1: the list's last_seen is as of the list's last read (once a launch, a switch or a Try again), so a Mac
    // this app read every 5 s all day would say "at 7:58 AM" at night. The later of the two, as the board says the time
    // of its own last good status read. nil when neither has a time (0 is "never").
    // Review 5: last_seen is Kosmos+'s clock; one more than a minute ahead of this phone's (a phone set behind) is not
    // taken, or it would win and then be refused as a future time, losing a good read of the phone's own.
    static func lastHeard(listed: Double?, heard: Date?, now: Date = Date()) -> Double? {
        let l = (listed ?? 0) <= now.timeIntervalSince1970 + clockAllowance ? (listed ?? 0) : 0
        let t = max(l, heard?.timeIntervalSince1970 ?? 0)
        return t > 0 ? t : nil
    }
}

// kosmos#7280: here, not in AgentInfoLogic.swift, because BoardClient.chatURL calls it and every LogicTests runner
// that compiles BoardClient.swift compiles this file.
extension Board {
    // kosmos#7280: the board's agent deep link with a section (?tab=detail&agent=<n>&sec=model opens AI Settings). A
    // board without #7280 ignores sec and lands on the conversation, as before. Only the board's own section names.
    static let boardSections: Set<String> = ["profile", "model"]
    static func withBoardSection(_ url: URL, _ sec: String) -> URL? {
        guard boardSections.contains(sec), var parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.queryItems?.contains(where: { $0.name == "tab" && $0.value == "detail" }) == true else { return nil }
        parts.queryItems = (parts.queryItems ?? []).filter { $0.name != "sec" } + [URLQueryItem(name: "sec", value: sec)]
        return parts.url
    }
}

// kosmos#8045: which tile's tap owns what. A second tap takes back: at once if the file is waiting, and when it lands if it is
// still on its way. The composer's x (a new generation) lets go of a tile still adding, and a later tap then owns that tile.
struct TrayTaps: Equatable {
    enum Tapped: Equatable { case add(number: Int), remove(file: String), letGo }
    private(set) var picked: [String: String] = [:]   // photo id -> the waiting file its tap made
    private var adding: [String: Int] = [:]   // photo id -> the tap adding it
    private var generations: [Int: Int] = [:]   // that tap -> the composer's stop count then
    private var withdrawn: Set<Int> = []
    private var taps = 0

    func isAdding(_ photo: String, generation: Int) -> Bool { adding[photo].map { generations[$0] == generation } ?? false }
    func isChecked(_ photo: String, generation: Int, waiting: [String]) -> Bool {
        isAdding(photo, generation: generation) || picked[photo].map { waiting.contains($0) } == true
    }
    mutating func tap(_ photo: String, generation: Int, waiting: [String]) -> Tapped {
        if let file = picked[photo], waiting.contains(file) { picked[photo] = nil; return .remove(file: file) }
        if isAdding(photo, generation: generation), let number = adding[photo] {
            withdrawn.insert(number)
            adding[photo] = nil
            return .letGo
        }
        taps += 1
        adding[photo] = taps
        generations[taps] = generation
        return .add(number: taps)
    }
    // The add of tap `number` ended. The file to take off the composer, if that tap was taken back.
    mutating func ended(_ photo: String, number: Int, file: String?) -> String? {
        generations[number] = nil
        if withdrawn.remove(number) != nil { return file }
        guard adding[photo] == number else { return nil }   // a later tap owns the tile
        adding[photo] = nil
        picked[photo] = file
        return nil
    }
}

// kosmos#8045: the answer to iOS's photo prompt, as the + tray reads it.
enum TrayAccess: Equatable { case notAsked, all, limited, off, blocked }

// kosmos#7596 (Josh 10-29 21:27 and 21:28), #8045: the choices beside the + tray's photos, and when each can be used.
enum AttachChoice: CaseIterable {
    case camera, photos, files
    var title: String {
        switch self {
        case .camera: return "Camera"
        case .photos: return "All photos"
        case .files: return "Files"
        }
    }
    var symbol: String {
        switch self {
        case .camera: return "camera"
        case .photos: return "photo.on.rectangle"
        case .files: return "folder"
        }
    }
}

// Whether the panel's Camera can open. notAsked: iOS has not asked yet, so the camera asks first. notAllowed: turned off
// for Kosmos, which Settings can undo. blocked: restricted by Screen Time or a device profile, which Kosmos's Settings
// page cannot undo.
enum CameraState { case ready, notAsked, notAllowed, blocked, unavailable }   // review 11: never .none, which reads as nil
// The camera permission as iOS reports it (AVAuthorizationStatus), kept free of AVFoundation so it can be tested here.
enum CameraAuth { case notDetermined, denied, restricted, authorized }

extension Board {
    static func cameraState(available: Bool, auth: CameraAuth) -> CameraState {
        guard available else { return .unavailable }
        switch auth {
        case .authorized: return .ready
        case .notDetermined: return .notAsked
        case .denied: return .notAllowed
        case .restricted: return .blocked
        }
    }

    // At the file limit every row is off; Camera is off too where the device has none or blocks it. One turned off for
    // Kosmos stays on, to open Settings.
    static func attachRowOff(_ choice: AttachChoice, atLimit: Bool, camera: CameraState) -> Bool {
        atLimit || (choice == .camera && (camera == .unavailable || camera == .blocked))
    }

    // The line above the composer when the person answers iOS's camera prompt with Don't Allow (review 8).
    static let cameraDeniedLine = "The camera is turned off for Kosmos. You can turn it on in Settings."

    // The line under Camera that says why it will not open the camera.
    static func cameraNote(_ camera: CameraState) -> String? {
        switch camera {
        case .ready, .notAsked: return nil
        case .notAllowed: return "Turned off for Kosmos in Settings"
        case .blocked: return "Not allowed on this device"
        case .unavailable: return "Not available on this device"
        }
    }

    // kosmos#8045: the + tray's recent photos, and what it does at each answer to iOS's photo prompt. The system picker needs
    // no permission, so every answer still has a way to add a photo.
    static let trayPhotoCount = 60
    // The row's words for the system picker: with no grid above it, it is the way to any photo, not "all" of something shown.
    static func trayPhotosRow(_ access: TrayAccess) -> String { trayShowsGrid(access) ? AttachChoice.photos.title : "Choose photos" }
    struct TrayLine: Equatable { let words: String; let settings: Bool }

    static func trayShowsGrid(_ access: TrayAccess) -> Bool { access == .all || access == .limited }

    // The line above the tiles. None while iOS is asking, or with the photos showing. One tells the person how to change
    // the answer; a device that blocks it (Screen Time, a profile) has nothing in Kosmos's Settings page to change.
    static func trayLine(_ access: TrayAccess, loaded: Bool, count: Int) -> TrayLine? {
        switch access {
        case .notAsked: return nil
        case .all: return loaded && count == 0 ? TrayLine(words: "No photos on this iPhone yet.", settings: false) : nil
        case .limited:
            return TrayLine(words: count == 0 && loaded ? "No photos are chosen for Kosmos yet. Choose some in Settings, or pick from All photos."
                                                        : "Showing only the photos you chose for Kosmos.", settings: true)
        case .off: return TrayLine(words: "To see your recent photos here, turn on Photos for Kosmos in Settings.", settings: true)
        case .blocked: return TrayLine(words: "Showing recent photos here is not allowed on this device.", settings: false)
        }
    }

    // The bytes a tray photo goes up as: the picture and its turn, and none of its other metadata, so its location stays
    // behind. A PNG stays a PNG (a screenshot's text survives). A GIF is kept whole: redrawing it would stop it moving.
    static func trayEncoded(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let type = CGImageSourceGetType(source) else { return nil }
        if (type as String) == UTType.gif.identifier { return data }
        guard let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
        let png = (type as String) == UTType.png.identifier
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, (png ? UTType.png : UTType.jpeg).identifier as CFString, 1, nil) else { return nil }
        var keep: [CFString: Any] = [:]
        if !png { keep[kCGImageDestinationLossyCompressionQuality] = 0.85 }
        if let turn = (CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])?[kCGImagePropertyOrientation] { keep[kCGImagePropertyOrientation] = turn }
        CGImageDestinationAddImage(dest, image, keep as CFDictionary)
        return CGImageDestinationFinalize(dest) ? out as Data : nil
    }

    static func trayPhotoLabel(_ date: Date?, zone: TimeZone = .current) -> String {
        guard let date else { return "Photo" }
        trayLabelFormat.timeZone = zone
        return "Photo, \(trayLabelFormat.string(from: date))"
    }
    private static let trayLabelFormat: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.dateStyle = .medium
        f.timeStyle = .short
        return f
    }()
}

// kosmos#8955: here, not in AgentInfoLogic, because Agent carries it and every suite compiles this file.
extension Board {
    // The agent's own record of what it is part way through (/api/status `commitments`, engine/commitments.js), as the
    // board's restartCost reads it: a record whose list is not an array is not understood, and so reads as unknown.
    struct Commitments: Equatable {
        var state: String
        var items: [String]
        var because: String?
    }
    static func parseCommitments(_ v: Any?) -> Commitments? {
        guard let o = v as? [String: Any] else { return nil }
        guard let list = o["commitments"] as? [Any] else {
            return Commitments(state: "unknown", items: [], because: o["because"] as? String)
        }
        // Every entry counts, as on the board: one it cannot read is an empty line, not left out of the count.
        let items = list.map { c -> String in
            if let s = c as? String { return s }
            return (c as? [String: Any])?["text"] as? String ?? ""
        }
        return Commitments(state: (o["state"] as? String) ?? "unknown", items: items, because: o["because"] as? String)
    }
}

// MARK: - Markdown tables in a message (kosmos#9619)

// Josh, 2026-12-01: an agent's Markdown table drew on the iPhone as raw pipes, where the board draws a table. A bubble's
// text is read as inline Markdown (messageText), which has no tables, so a message is first cut into pieces: text, and
// tables. These are the board's own rules for what counts as a table (web/index.html pjTableCells, pjTableAligns and
// pjRich's loop, #2701): a line is a table's header only when the next line is a separator, body rows run to a blank
// line or a line with no `|`, and nothing inside a code fence is a table. The board reads fences two ways (review 2): a
// chat message (pjRich) keeps an unclosed fence as code to the end, while a room post (pjBody) whose fences do not all
// close is read with no fences at all, so its tables are found everywhere; `room` picks the second. Delimiters are
// compared by code point (kosmos#9639). Lines are split by code point, a \r dropped before each \n as /\r?\n/ does,
// while a room post's fences are read on lines split at \n alone, as pjBody reads them. test-support/mdtable-cases.json
// holds the cases both sides are tested against, so a message is never a table in one place and pipes in the other.
extension Board {
    // `unset` rather than `none`, which reads as Optional.none beside an optional (review 4).
    enum TableAlign: String, Equatable { case unset = "", left, right, center }
    struct MessageTable: Equatable {
        let header: [String]
        let aligns: [TableAlign]
        let rows: [[String]]      // each as wide as the header: a missing cell is empty, an extra one is dropped
    }
    enum MessageBlock: Equatable { case text(String), table(MessageTable) }

    // What JavaScript's trim() removes: white space and line ends, and the byte-order mark (review 1), but not U+0085,
    // which trim() keeps (review 2).
    private static let jsTrim = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{FEFF}"))
        .subtracting(CharacterSet(charactersIn: "\u{0085}"))

    // A row's cells: split on `|`, a leading and a trailing `|` being framing, not empty cells (pjTableCells).
    // Delimiters are found by code point, as JavaScript finds them, never by Character: Swift makes a `|` followed by a
    // combining mark one Character, which is not equal to "|" (kosmos#9639).
    static func tableCells(_ line: String) -> [String] {
        var inner = Array(line.trimmingCharacters(in: jsTrim).unicodeScalars)
        if inner.first == "|" { inner.removeFirst() }
        if inner.last == "|" { inner.removeLast() }
        return inner.split(separator: "|", omittingEmptySubsequences: false)
            .map { String(String.UnicodeScalarView($0)).trimmingCharacters(in: jsTrim) }
    }

    // A separator row's alignments, or nil when the line is not one: it carries a `|` and a `-`, and every cell is
    // dashes with an optional colon at either end (pjTableAligns).
    static func tableAligns(_ line: String) -> [TableAlign]? {
        guard line.unicodeScalars.contains("-"), line.unicodeScalars.contains("|") else { return nil }
        var out: [TableAlign] = []
        for c in tableCells(line) {
            var body = Array(c.unicodeScalars)
            let left = body.first == ":"
            if left { body.removeFirst() }
            let right = body.last == ":"
            if right { body.removeLast() }
            guard !body.isEmpty, body.allSatisfy({ $0 == "-" }) else { return nil }
            out.append(left && right ? .center : right ? .right : left ? .left : .unset)
        }
        return out.isEmpty ? nil : out
    }

    // A fence's opening run of backticks, or nil: three or more, and no backtick after them (pjRich, #3679).
    private static func fenceOpen(_ line: String) -> Int? {
        let t = line.unicodeScalars.drop { $0 == " " || $0 == "\t" }
        let run = t.prefix { $0 == "`" }.count
        return run >= 3 && !t.dropFirst(run).contains("`") ? run : nil
    }
    // Whether a line closes a fence opened with `open` backticks: a bare run at least as long.
    // A room post's close (pjBody's /[ \t]*\r?$/) also takes one \r at its very end; it is given the line as pjBody sees
    // it, split on \n alone (final review: a line ending \r\r must not close). A chat message's (pjRich's) takes none.
    private static func fenceCloses(_ line: String, open: Int, room: Bool = false) -> Bool {
        var u = line.unicodeScalars
        if room, u.last == "\r" { u.removeLast() }
        let t = String(u).trimmingCharacters(in: CharacterSet(charactersIn: " \t")).unicodeScalars
        return t.count >= open && t.allSatisfy { $0 == "`" }
    }

    // The message as pieces in order. A message with no table is one .text holding the message exactly as given, so it
    // draws as it always has.
    // kosmos#9639 item 1, measured: a maximum-size table took about 470 ms to speak and 260 ms to draw, on every body
    // evaluation, because every cell went through messageText (0.26 ms each). The results depend only on the text, so
    // they are kept by text: a message's table pieces, its spoken label, and the drawn text of its cells and of every
    // bubble (messageLinks reads it for each chat row's link actions). An entry's cost is its text's length in UTF-16
    // units times 20 plus 256 for the entry itself, a rough proxy for what the kept value and its key hold, so neither one
    // 10,000-character message nor thousands of short cells take much more memory than the limit says; NSCache treats the
    // limit as a hint and drops entries under memory pressure.
    private final class Kept<T>: NSObject { let value: T; init(_ value: T) { self.value = value } }
    private static func keptCache<V: AnyObject>(costLimit: Int) -> NSCache<NSString, V> {
        let c = NSCache<NSString, V>()
        c.totalCostLimit = costLimit
        return c
    }
    // How many real readings the kept readings have done: a table parse (readBlocks), a spoken label (readSpoken), and each
    // miss of messageTextKept (cells, prose, links). A reading the cache skips is never counted, one it does not is. The
    // logic suite checks that reading the same text again adds none. Under a lock: callers need not be on one thread.
    private static let keptLock = NSLock()
    private static var keptCount = 0
    static var keptReadings: Int { keptLock.lock(); defer { keptLock.unlock() }; return keptCount }
    private static func countReading() { keptLock.lock(); keptCount += 1; keptLock.unlock() }
    private static func keptCost(_ s: String) -> Int { s.utf16.count * 20 + 256 }
    private static let keptBlocks: NSCache<NSString, Kept<[MessageBlock]>> = keptCache(costLimit: 20_000_000)
    private static let keptCells: NSCache<NSString, Kept<AttributedString>> = keptCache(costLimit: 40_000_000)
    private static let keptSpoken: NSCache<NSString, NSString> = keptCache(costLimit: 20_000_000)

    // messageText, kept by text: what MessageBody draws with (cells and prose) and what messageLinks reads.
    static func messageTextKept(_ s: String) -> AttributedString {
        if let hit = keptCells.object(forKey: s as NSString) { return hit.value }
        countReading()
        let out = messageText(s)
        keptCells.setObject(Kept(out), forKey: s as NSString, cost: keptCost(s))
        return out
    }

    static func messageBlocks(_ s: String, room: Bool = false) -> [MessageBlock] {
        // Review 1: most messages have no pipe, so no table.
        guard s.unicodeScalars.contains("|") else { return [.text(s)] }
        let key = ((room ? "r" : "c") + s) as NSString
        if let hit = keptBlocks.object(forKey: key) { return hit.value }
        let out = readBlocks(s, room: room)
        keptBlocks.setObject(Kept(out), forKey: key, cost: keptCost(s))
        return out
    }

    private static func readBlocks(_ s: String, room: Bool) -> [MessageBlock] {
        countReading()
        // Split by code point (review 2: "\r\n" is one Character); a line that ended at a \n loses one \r before it, as
        // /\r?\n/ splits, and the last line keeps its own (review 7).
        let parts = s.unicodeScalars.split(separator: "\n", omittingEmptySubsequences: false)
        let raw = parts.map { String(String.UnicodeScalarView($0)) }   // as pjBody reads a room post's fences
        let lines = parts.enumerated().map { n, part -> String in
            var u = String.UnicodeScalarView(part)
            if n < parts.count - 1, u.last == "\r" { u.removeLast() }
            return String(u)
        }
        // A room post's fences count only when every one of them closes (pjBody: `open || !closedAny` reads it as prose).
        var fences = true
        if room {
            var open: Int? = nil
            var closed = false
            for line in raw {
                if let o = open { if fenceCloses(line, open: o, room: true) { open = nil; closed = true } } else if let o = fenceOpen(line) { open = o }
            }
            fences = open == nil && closed
        }
        var blocks: [MessageBlock] = []
        var text: [String] = []
        var found = false
        // A piece beside a table loses its empty lines at its two ends: the stack's spacing already separates them (review 1).
        func flush() {
            while text.first == "" { text.removeFirst() }
            while text.last == "" { text.removeLast() }
            if !text.isEmpty { blocks.append(.text(text.joined(separator: "\n"))) }
            text = []
        }
        var i = 0
        while i < lines.count {
            let line = lines[i]
            if fences, let open = fenceOpen(line) {
                text.append(line)
                i += 1
                while i < lines.count && !fenceCloses(room ? raw[i] : lines[i], open: open, room: room) { text.append(lines[i]); i += 1 }
                if i < lines.count { text.append(lines[i]); i += 1 }
                continue
            }
            if line.unicodeScalars.contains("|"), i + 1 < lines.count, let aligns = tableAligns(lines[i + 1]) {
                let header = tableCells(line)
                var rows: [[String]] = []
                var j = i + 2
                // A room post's prose ends where its fence starts (pjBody cuts it there), so a fence line ends a room's rows.
                while j < lines.count, lines[j].unicodeScalars.contains("|"), !(room && fences && fenceOpen(lines[j]) != nil) {
                    let c = tableCells(lines[j])
                    rows.append(header.indices.map { $0 < c.count ? c[$0] : "" })
                    j += 1
                }
                flush()
                blocks.append(.table(MessageTable(header: header, aligns: header.indices.map { $0 < aligns.count ? aligns[$0] : .unset }, rows: rows)))
                found = true
                i = j
                continue
            }
            text.append(line)
            i += 1
        }
        flush()
        return found ? blocks : [.text(s)]
    }

    // kosmos#9696: the share of the pane a chat bubble at ordinary text sizes and a room post are given, and the space
    // inside a bubble on each side of its words (#7347).
    static let bubbleShare = 0.78
    static let bubbleInset = 14.0
    // The least share of the pane a card with buttons or files in it (AgentBubbleBackground, FilesBubbleBackground) takes.
    static let cardShare = 0.85

    // kosmos#9696: an estimate of the width a table is given: `share` of the pane less `inset` on both sides. The caller
    // names the share and inset of what the table sits in (MessageBody's tableShare and tableInset).
    static func tableBudget(paneWidth: Double, share: Double = bubbleShare, inset: Double = bubbleInset) -> Double {
        max(0, paneWidth * share - 2 * inset)
    }

    // kosmos#9696: the styles a cell's words can be drawn in: plain body text, the header's semibold, bold markers, code.
    enum TableWordStyle { case regular, semibold, strong, code }

    // kosmos#9696: each column's floor for tableColumnWidths: `floor`, or the column's longest word plus `inset` on each
    // side when that is wider. A word is measured (by `measure`) in each style its cell may draw it in, plus `slack`, and
    // counts for at most `wordCap`, so text with no spaces (Chinese, Japanese, a long URL) cannot hold its column wide.
    // `drawn` is the table as its cells are drawn; `raw` the same table as typed, whose markers say which styles a cell has.
    static func tableColumnFloors(drawn: MessageTable, raw: MessageTable, measure: (String, TableWordStyle) -> Double,
                                  floor: Double, wordCap: Double, inset: Double, slack: Double) -> [Double] {
        func styles(_ typed: String, header: Bool) -> [TableWordStyle] {
            var out: [TableWordStyle] = [header ? .semibold : .regular]
            if typed.contains("**") || typed.contains("__") { out.append(.strong) }
            if typed.contains("`") { out.append(.code) }
            return out
        }
        func longest(_ text: String, _ st: [TableWordStyle]) -> Double {
            text.split(whereSeparator: { $0.isWhitespace }).map { word in st.map { measure(String(word), $0) }.max() ?? 0 }.max() ?? 0
        }
        func cell(_ row: [String], _ k: Int) -> String { k < row.count ? row[k] : "" }
        return drawn.header.indices.map { k in
            var words = longest(drawn.header[k], styles(cell(raw.header, k), header: true))
            for r in drawn.rows.indices {
                let typed = r < raw.rows.count ? cell(raw.rows[r], k) : ""
                words = max(words, longest(cell(drawn.rows[r], k), styles(typed, header: false)))
            }
            return max(floor, words > 0 ? min(words + slack, wordCap) + 2 * inset : 0)
        }
    }

    // kosmos#9696 (Josh, build 79): a table's column widths in a bubble. `natural` is each column's widest cell, `cap` the
    // most any column takes, `floors` the least each column is narrowed to (its longest word, so words are not split), and
    // `budget` the width for the whole table. Capped columns that fit are kept. Otherwise every column above one common
    // level is brought down to it, the level being the highest at which the table fits, so the narrower columns keep their
    // width and only the wider ones wrap more. A column never goes under its floor; when the floors alone are wider than
    // the budget, the table is wider than the bubble and scrolls.
    static func tableColumnWidths(natural: [Double], cap: Double, floors: [Double], budget: Double) -> [Double] {
        let capped = natural.map { max(0, min(cap, $0)) }
        guard capped.reduce(0, +) > budget else { return capped }
        let low = capped.indices.map { min(capped[$0], max(0, $0 < floors.count ? floors[$0] : 0)) }
        func at(_ level: Double) -> [Double] { capped.indices.map { min(capped[$0], max(low[$0], level)) } }
        // The total only grows with the level, so the highest level that fits is found by halving. 60 halvings narrow it
        // below the spacing of doubles at any column width, so a whole level that fits is reached exactly and rounding down
        // keeps it (the tests sweep 3755 such cases).
        var lo = 0.0, hi = capped.max() ?? 0
        for _ in 0..<60 {
            let mid = (lo + hi) / 2
            if at(mid).reduce(0, +) <= budget { lo = mid } else { hi = mid }
        }
        return at(lo.rounded(.down))
    }

    // What VoiceOver reads for a whole table: its headers, then each row.
    // `cell` turns a cell as typed into its words; a caller that already drew the cells passes them drawn, with { $0 }.
    static func tableSpoken(_ t: MessageTable, cell: (String) -> String = cellSpoken) -> String {
        let heads = t.header.map(cell).filter { !$0.isEmpty }
        return ([heads.isEmpty ? "Table" : "Table: " + heads.joined(separator: ", ")] + t.rows.indices.map { tableRowLabel(t, row: $0, cell: cell) })
            .filter { !$0.isEmpty }.joined(separator: ". ")
    }

    // A message as VoiceOver reads it: its text, with each table read as its rows rather than its pipes (review 1: a chat
    // bubble is one element whose label is the message, so without this a table was read pipe by pipe).
    static func messageSpoken(_ s: String) -> String {
        guard s.unicodeScalars.contains("|") else { return s }
        if let hit = keptSpoken.object(forKey: s as NSString) { return hit as String }
        let out = readSpoken(s)
        keptSpoken.setObject(out as NSString, forKey: s as NSString, cost: keptCost(s))
        return out
    }

    private static func readSpoken(_ s: String) -> String {
        countReading()
        return messageBlocks(s).map { block -> String in
            switch block {
            case .text(let t): return t
            case .table(let t): return tableSpoken(t)
            }
        }.joined(separator: "\n")
    }

    // A cell as it is drawn, not as it was typed (review 6): its bold, code and link marks are read as their words.
    static func cellSpoken(_ cell: String) -> String { String(messageTextKept(cell).characters) }

    // What VoiceOver reads for one body row: each cell after its column's header.
    static func tableRowLabel(_ table: MessageTable, row: Int, cell: (String) -> String = cellSpoken) -> String {
        guard table.rows.indices.contains(row) else { return "" }
        // An empty cell is skipped, not read as "Agent: ," (review 4).
        return zip(table.header.map(cell), table.rows[row].map(cell)).filter { !$0.1.isEmpty }
            .map { h, v in h.isEmpty ? v : "\(h): \(v)" }.joined(separator: ", ")
    }
}

extension Board {
    /// kosmos#9644 step 2: where a message list scrolls to so one row sits in the middle of what shows (ChatList.go(to:)).
    /// What shows is the list's height less the bars at the top and bottom. `insetTop` is the whole top inset, the bar and
    /// the list's own padding above its first row (`padTop`); the padding is not a bar, so away from the first row it is
    /// not on screen and what shows starts `insetTop - padTop` down. A row taller than what shows starts at its top, with
    /// the padding above it as the list rests. Near either end the list goes as far as it can: never above its start (minus
    /// the whole top inset) nor past its end (`end`, the offset at which the last row rests at the bottom). A list shorter
    /// than what shows stays at its start.
    static func centredOffset(rowTop: Double, rowHeight: Double, height: Double, insetTop: Double, insetBottom: Double, end: Double, padTop: Double = 0) -> Double {
        let bar = insetTop - padTop
        let shows = max(0, height - bar - insetBottom)
        let want = rowHeight >= shows ? rowTop - insetTop : rowTop + rowHeight / 2 - bar - shows / 2
        let start = -insetTop
        return max(start, min(want, max(start, end)))
    }
}
