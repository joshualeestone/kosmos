import Foundation

// kosmos#7032 (slice 9 of #6838): a project's room, read natively. UIKit-free, so ios/LogicTests/run-room.sh runs it on
// a Mac. The room is GET /api/project/<id>/room, a page at a time (ios/README.md, "A project's room, a page at a time"):
// the computer makes every cursor; the phone only echoes it. Kept apart from ChatRow (a 1:1 thread has one agent and no
// sender field); a room row always says who wrote it, and runs are grouped by that sender.
extension Board {
    // The board's project id: lower-case letters, digits, - and _ (engine/projects.js idFor, store.safeKey).
    static func isProjectId(_ s: String) -> Bool {
        !s.isEmpty && s.count <= 80 && s.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" || $0 == "_" }
    }

    struct Reaction: Equatable {
        let emoji: String
        let count: Int
        // The person's own reaction (the room is read as "you").
        let mine: Bool
    }

    struct RoomRow: Equatable, Identifiable {
        enum Kind: Equatable {
            // A post by the person (operator) or an agent.
            case post
            // Kosmos's own line: a note, a valve, or a refusal (several refusals for one reason folded into one).
            case kosmos
            // A message from outside this Kosmos (a shared room): `fromKind` says person or agent.
            case external
        }
        let id: String
        let atRaw: String?
        let at: Date?
        let kind: Kind
        // The writer: an agent's session name, or nil for the person's own post and Kosmos's lines.
        let from: String?
        let byPerson: Bool
        let text: String
        var externalAgent = false
        // kosmos#7130: an outside row the board marks as shown while this computer was waiting to be let into the shared
        // project (the room route's `unverified`, exactly true), so it may not be from anyone in the project.
        var unverified = false
        // #8625: an outside row from the person's own other computer (the board's sameAccount); never reported or blocked.
        var ownAccount = false
        // kosmos#10515: the OWNER's own label for the outside account that posted (the room route's invited_as), trimmed;
        // nil when there is none. Drawn by externalWho, as the board's xWho.
        var invitedAs: String? = nil
        var replyTo: String? = nil
        // kosmos#9424: the OTHER posts a combined reply answers (kosmos#9422's alsoAnswers), message ids, never replyTo.
        var alsoAnswers: [String] = []
        // kosmos#11180 (the board's #11171): the earlier post of the sender's own that this one corrects, and, on a
        // replaced post, the newest post that replaced it. Message ids only (correctionId); nil on an ordinary post.
        var corrects: String? = nil
        // kosmos#11248: replacedBy is worked out again at every read from the posts held (withCorrections), carried over
        // only by a read the computer could not answer; replacedBySent is the board's own word for it, as last sent on this row.
        var replacedBy: String? = nil
        var replacedBySent: String? = nil
        var mentioned: [String] = []
        var reactions: [Reaction] = []
        var attachments: [Attachment] = []
        // kosmos#7864 slice 2: the link preview the Mac attached to a post (withPreviews; never on an outside row, #3311).
        var preview: LinkPreview? = nil
        // Agents this post addressed that have not answered here yet (the route's `unanswered`).
        var unanswered: [String] = []
        // kosmos#10858 (the board's #10827): on the person's post, the agents Kosmos gave it to after holding it (`given`),
        // still holds it for (`waiting`), and could not give it within a day (`missed`). Since kosmos#11470 only `missed` is
        // drawn (roomMissedLine, under the post), as names shown; `given` and `waiting` are read, as session names, and
        // nothing acts on them yet.
        var given: [String] = []
        var waiting: [String] = []
        var missed: [String] = []
        // A refusal's parts, kept so consecutive refusals fold into one line when the room is drawn (roomItems), after
        // every page is merged: folding per page made a second line whenever a page began inside a run.
        var refusal: Refusal? = nil
        // kosmos#11153: the row's own place in the room (the route's `key`, "<at>|<k>", a cursor's own form); nil when the
        // computer did not send it. Where earlier messages are read from once the place before it is refused (placeAfter).
        var place: String? = nil
        // The sender key a run is grouped by: the person, an agent, an outside sender, or Kosmos (which never groups).
        var sender: String {
            switch kind {
            case .kosmos: return "kosmos|" + id
            // kosmos#10515: the owner's label too, so two guests who share the joining fallback but carry different labels
            // are never one run under the first one's name (the board never runs outside rows together at all).
            case .external: return "external|" + (from ?? "") + "|" + (invitedAs ?? "")
            case .post: return byPerson ? "person" : "agent|" + (from ?? "")
            }
        }
    }

    // kosmos#7130: the board's line under an unverified outside row (web/index.html pjRoomRow, .msg-ext-unv, #7129).
    static let unverifiedLine = "Arrived while this computer was waiting to be let in, so it may not be from anyone in this project."

    struct Refusal: Equatable {
        // The agent's session name (what a fold dedupes by) and its shown name.
        var key: String? = nil
        let who: String?
        let doing: String?
        let because: String?
        // The board draws an Add button on it, so it never folds (pjFoldRoomRows).
        var addable = false
    }

    struct RoomPage: Equatable {
        let rows: [RoomRow]
        let olderCount: Int
        // The computer's cursor for the page before this one; nil at the start of the room.
        let olderCursor: String?
        let held: Bool
        // kosmos#7365 slice 3c: how many of the room's messages are archived (the route's archivedCount; 0 when the
        // computer did not say, so an older computer draws no boundary row).
        var archivedCount = 0
        // kosmos#7072: when the hold should lift on its own (the route's held.until), nil when it did not say.
        var heldUntil: Date? = nil
        // The route's `unanswered` for the WHOLE room (messages.unanswered is not filtered by page), names shown; nil
        // when the computer did not send it. Applied to every post shown, not only this page's.
        var silent: [String: [String]]? = nil
        // kosmos#7080 review 2: the computer could not read the room's log (ok:false at 200 with no rows). Never a baseline
        // for who spoke next, as the board seeds only when body.ok !== false. Only a computer older than paged reads sends
        // this: a current one answers the phone's ?n= read with a 503, which lands in roomFailed and never reaches here
        // (review 6).
        var unread = false
        // kosmos#11129: the room's pins (Board.parseRoomPins), empty when the read carried none.
        var pins: [RoomPin] = []
    }

    // kosmos#7365 slice 3c: which part of the room a page is drawn from. The phone reads the live part, as agents do
    // (the board's pjWinRead sends archive=0); the archive view reads the archive (archive=1). The cursors are shared.
    enum RoomPart: String { case live = "0", archive = "1" }

    // The newest page (no cursor) or the page before a cursor the computer gave.
    static func roomRequest(mac: URL, project: String, n: Int, cursor: String? = nil, part: RoomPart = .live) -> URLRequest? {
        guard isProjectId(project), (1...200).contains(n) else { return nil }
        var parts = URLComponents(url: URL(string: "/api/project/\(project)/room", relativeTo: mac)!.absoluteURL, resolvingAgainstBaseURL: true)
        var items = [URLQueryItem(name: "n", value: String(n)), URLQueryItem(name: "archive", value: part.rawValue)]
        if let cursor { items.append(URLQueryItem(name: "cursor", value: cursor)) }
        parts?.queryItems = items
        guard let url = parts?.url else { return nil }
        var r = URLRequest(url: url)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    // kosmos#7365 slice 3c: the archive, in the board's words (web/index.html, slice 3b). The boundary row shows only
    // once the reader has reached the start of the live part (no earlier page to read) and something is archived, as
    // the board's paintRoom draws it; never while searching, which shortens the room.
    enum Archive {
        static let boundary = "Older messages are archived."
        static let view = "View archive"
        static let title = "Archive"
        static let back = "Back to the room"
        static let start = "This is the start of the room."
        static let opening = "Opening the archive\u{2026}"
        static let couldNotOpen = "We could not open the archive just now."
        static let couldNotReadEarlier = "We could not read the earlier archived messages."
        static let backAnnouncement = "Back in the room."
        // Review 1: the composer's place while the archive shows ("You are reading the archive. Back to the room to write."),
        // an empty archive, and a reply whose original is not in the live part once its start is reached.
        static let readingFirst = "You are reading the archive."
        static let readingLast = "to write."
        static let nothing = "Nothing in this room is archived now."
        static let originalMayBe = "Original message may be in the archive"
        static func count(_ n: Int) -> String {
            let f = NumberFormatter(); f.numberStyle = .decimal; f.locale = Locale(identifier: "en_US")
            return (f.string(from: NSNumber(value: n)) ?? String(n)) + (n == 1 ? " message" : " messages")
        }
        static func showing(_ n: Int) -> String { "Showing the archive, " + count(n) + "." }
        static func boundaryShown(olderCursor: String?, archivedCount: Int, searching: Bool) -> Bool {
            olderCursor == nil && archivedCount > 0 && !searching
        }
    }

    // kosmos#7072: a held room (#5800), as the board says it above its composer (web/index.html pjHeldNotice), word for
    // word. The time it should lift is in the person's own clock format, as the board's toLocaleTimeString.
    static func heldNotice(until: Date?, time: (Date) -> String = { $0.formatted(date: .omitted, time: .shortened) }) -> String {
        "This room has reached its limit for agent posts, because it kept going back and forth without a result. "
            + "Your agents' posts will most likely not go through until you post something yourself or reopen the room."
            + (until.map { " Otherwise it should lift on its own by " + time($0) + "." } ?? "")
            + " An agent whose post was held can still send one summary to wrap things up."
    }
    static let reopenButton = "Reopen the room"
    static let reopenedAnnouncement = "Reopened the room. Your agents can post here again."
    // Said when the notice first appears while the room is on screen (the board's paint, review 1).
    static let heldAnnouncement = "This room has reached its limit for agent posts. Post something yourself or reopen the room to let them through."
    // What a Reopen came to: reopened, refused (the board's sentence), or dropped because the person signed out or the
    // computer changed while it was on its way (nothing is said then: review 1).
    enum ReopenOutcome: Equatable { case reopened, refused(String), dropped }
    // Whether a newest-page read may write the room's hold: only one started after the last reopen landed, so an
    // older read that lands late never brings a lifted hold back (review 1). Reads are numbered as they start.
    static func readMayWriteHold(read: Int, reopenedAt: Int?) -> Bool { read > (reopenedAt ?? 0) }

    // The board's own Reopen (pjHeldReopenClick): POST /api/project/<id>/room/reopen, which answers {ok, at} or
    // {ok: false, because}.
    static func reopenRequest(mac: URL, project: String) -> URLRequest? {
        guard isProjectId(project) else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/room/reopen", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    // nil when the room reopened; otherwise the board's sentence for a refusal, its reason when it gave one. An answer
    // this build cannot read is a refusal, never taken for a reopen.
    static func reopenRefusal(status: Int?, _ data: Data?) -> String? {
        let obj = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if let status, (200...299).contains(status), let obj, isTrue(obj["ok"]) { return nil }   // the board's res.ok
        let because = (obj?["because"] as? String).flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        return "We could not reopen the room" + (because.map { ": " + $0 } ?? "") + ". Try again, or post in the room."
    }

    // kosmos#7111: an addable refusal's Add (web/index.html pjRoomRow 'refused', kosmos#5752 slice 3; pjRefusedAddClick,
    // addMemberToProject). Shown only while it can help: the refusal is addable, the agent is not yet a member, and the
    // agent is one this computer still has (the board's `live`: a deleted one would be added as a ghost).
    static func addMemberShown(_ row: RoomRow, members: [String], live: Set<String>) -> Bool {
        guard row.kind == .kosmos, let f = row.refusal, f.addable, let key = f.key, !key.isEmpty else { return false }
        return !members.contains(key) && live.contains(key)
    }
    static func addMemberLabel(_ name: String) -> String { "Add \(name) to this project" }
    static func addedMemberLine(_ name: String) -> String { "Added \(name) to this project." }
    // POST /api/project/<id>/agent/<session>, as the board's addMemberToProject.
    static func addMemberRequest(mac: URL, project: String, agent: String) -> URLRequest? {
        guard isProjectId(project), isAgentSession(agent) else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/agent/\(agent)", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }
    // nil when the agent was added (the board's res.ok); otherwise the route's own reason as a sentence (pjSentence), or
    // the board's fallback.
    static func addMemberRefusal(status: Int?, _ data: Data?) -> String? {
        let obj = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        // Added only on a 2xx this build can read (the board's res.json() throws on anything else; review 2: a proxy's
        // page at 200 was taken for an add).
        if let status, (200...299).contains(status), obj != nil { return nil }
        let said = sentence(obj?["error"] as? String)
        return said.isEmpty ? "We could not change that project." : said
    }
    enum AddMemberOutcome: Equatable { case added, refused(String), dropped }

    // kosmos#7080: the room's grouped working line (web/index.html paintRoomBusy). The members, in the room's own member
    // order (names never reshuffle with the status order), whose card says working AND whose work is this project's:
    // an unattributed working agent shows in no room, the board's deliberate under-claim (#2882). An agent whose post
    // reached this room after the status was read is left out until the next status read (#1150), so the line never
    // seems to follow the answer.
    static func workingNames(members: [String], agents: [Agent], project: String, spokeSinceStatus: Set<String>) -> [String] {
        members.compactMap { m in
            guard let a = agents.first(where: { $0.session == m }), a.state == "working", a.stateProject == project,
                  !spokeSinceStatus.contains(m) else { return nil }
            return a.name
        }
    }
    // The agents with a post in `fresh` that `before` did not have: they spoke in this read. Nobody on a room's first
    // read (before is nil), so opening a room never hides everyone until the next status read. The byPerson check backs
    // up parseRoom, which already gives the person's posts no sender; no test can tell it apart.
    static func newSpeakers(before: [RoomRow]?, fresh: [RoomRow]) -> Set<String> {
        guard let before else { return [] }
        let had = Set(before.map(\.id))
        return Set(fresh.compactMap { r in r.kind == .post && !r.byPerson && !had.contains(r.id) ? r.from : nil })
    }
    // One newest-page read's effect on who spoke since (review 4: tested here, as loadRoom is not in the suite). `before`
    // is what the room held until this read, and counts as a baseline only once the room has had a real read
    // (`baselined`); a read the computer could not answer never makes one, and nothing ever unmakes one (the board's
    // ROOM_SPOKE_SEEDED). Returns the room's stamps and whether it is now baselined.
    static func stampSpeakers(_ spokeAt: [String: Date], baselined: Bool, before: [RoomRow]?, fresh: [RoomRow], unread: Bool,
                              at learned: Date) -> (spokeAt: [String: Date], baselined: Bool) {
        var stamps = spokeAt
        for who in newSpeakers(before: baselined ? before : nil, fresh: fresh) { stamps[who] = learned }
        return (stamps, baselined || !unread)
    }
    // The agents whose post reached the room strictly after `statusAt`, the status read the line is drawn from (the
    // board's learnedAt > LAST_AT). Both stamps are this phone's clock. No status read yet: nobody (there is no line).
    static func spokeSince(_ spokeAt: [String: Date], statusAt: Date?) -> Set<String> {
        guard let statusAt else { return [] }
        return Set(spokeAt.filter { $0.value > statusAt }.keys)
    }

    // The one word that carries the claim (the board's WORKING_VERB): working, never typing. We can see output, not that
    // it is a message to this room.
    static let workingVerb = "working"
    // "A is working…", "A and B are working…", "A, B, and C are working…" (the board's list); nil for nobody.
    static func workingLine(_ names: [String]) -> String? {
        workingLineParts(names).map { $0.map(\.text).joined() }
    }
    // The same line in pieces, each name marked so the room can set it bold (the board's <b>).
    static func workingLineParts(_ names: [String]) -> [(text: String, name: Bool)]? {
        guard !names.isEmpty else { return nil }
        var parts: [(text: String, name: Bool)] = []
        for (i, n) in names.enumerated() {
            if i > 0 { parts.append((i == names.count - 1 ? (names.count == 2 ? " and " : ", and ") : ", ", false)) }
            parts.append((n, true))
        }
        parts.append(((names.count == 1 ? " is " : " are ") + workingVerb + "\u{2026}", false))
        return parts
    }

    // The board's words for Kosmos's lines in a room (web/index.html pjRoomRow, the room's text view in server.js).
    static let valveFallback = "This conversation went back and forth for a while without landing, so Kosmos stopped it and asked everyone to bring you in."
    // One refusal (web/index.html pjRoomRow 'refused'), or a folded run of them ('refused-group': "stopped them").
    static func refusedLine(_ names: [String], doing: String?, because: String?) -> String {
        let who: String
        switch names.count {
        case 0: who = "An agent"
        case 1: who = names[0]
        default: who = names.dropLast().joined(separator: ", ") + " and " + names.last!
        }
        let reason = sentence(because.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 } ?? "no reason was recorded")
        if names.count > 1 { return "\(who) tried to post here and Kosmos stopped them: \(reason)" }
        return "\(who) tried to \(doing ?? "post") here and Kosmos stopped it: \(reason)"
    }

    // A page of the room route. nil for an answer that is not a room (the caller says it could not read it).
    static func parseRoom(_ data: Data, names: [String: String] = [:]) -> RoomPage? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let raw = obj["rows"] as? [[String: Any]] else { return nil }
        let silent = obj["unanswered"] as? [String: [String]] ?? [:]
        let shown = { (s: String) in names[s] ?? s }
        var rows: [RoomRow] = []
        var keylessSeen: [String: Int] = [:]
        for r in raw {
            let at = r["at"] as? String
            let kind = r["kind"] as? String ?? ""
            let had = rows.count
            // A Kosmos line carries no id; the computer's `key` (its exact place in the room) is its identity, so a
            // re-read page merges onto it instead of adding it twice. A page without keys (an older computer) falls back
            // to what the line says: its time, kind and words (kosmos#10063). Not its place on the page: the newest page
            // slides with every post, so a place gave the same line a new id on the next read and it showed twice. Two
            // lines alike in all of that on one page are told apart by their order among themselves (counted only for
            // rows that use this id). Known and left: two such twins on either side of a page boundary read as one row.
            let fallbackId: String
            let usesFallback = kind == "note" || kind == "valve" || kind == "refused" || (kind == "external" && r["id"] as? String == nil)
            if let key = r["key"] as? String { fallbackId = "k|" + key } else if !usesFallback { fallbackId = "" } else {
                let words = ["text", "from", "doing", "because"].map { r[$0] as? String ?? "" }.joined(separator: "\u{1F}")
                let base = "k|\(at ?? "")|\(kind)|\(words)"
                let n = keylessSeen[base, default: 0]
                keylessSeen[base] = n + 1
                fallbackId = n == 0 ? base : base + "|#\(n)"
            }
            switch kind {
            case "post":
                guard let id = r["id"] as? String, let text = r["text"] as? String else { continue }
                let byPerson = isTrue(r["operator"])
                var row = RoomRow(id: id, atRaw: at, at: isoDate(at), kind: .post, from: byPerson ? nil : r["from"] as? String,
                                  byPerson: byPerson, text: text)
                row.replyTo = r["replyTo"] as? String
                row.alsoAnswers = alsoAnswers(r["alsoAnswers"], replyTo: row.replyTo)
                row.corrects = correctionId(r["corrects"], own: id)
                row.replacedBySent = correctionId(r["replacedBy"], own: id)
                row.replacedBy = row.replacedBySent
                row.mentioned = r["mentioned"] as? [String] ?? []
                row.reactions = (r["reactions"] as? [[String: Any]] ?? []).compactMap { x in
                    guard let e = x["emoji"] as? String, let c = integer(x["count"]), c > 0 else { return nil }
                    return Reaction(emoji: e, count: c, mine: isTrue(x["mine"]))
                }
                row.attachments = parseAttachments(r)
                row.preview = parseLinkPreview(r["preview"])
                row.unanswered = (silent[id] ?? []).map(shown)
                row.given = (r["given"] as? [Any] ?? []).compactMap { $0 as? String }
                row.waiting = (r["waiting"] as? [Any] ?? []).compactMap { $0 as? String }
                row.missed = (r["missed"] as? [Any] ?? []).compactMap { $0 as? String }.map(shown)
                rows.append(row)
            case "external":
                guard let text = r["text"] as? String else { continue }
                var row = RoomRow(id: r["id"] as? String ?? fallbackId, atRaw: at, at: isoDate(at), kind: .external,
                                  from: r["from"] as? String, byPerson: false, text: text)
                row.externalAgent = (r["fromKind"] as? String) == "agent"
                row.unverified = isTrue(r["unverified"])
                row.ownAccount = isTrue(r["sameAccount"])
                row.invitedAs = (r["invited_as"] as? String).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { $0.isEmpty ? nil : $0 }
                rows.append(row)
            case "note":
                guard let text = r["text"] as? String, !text.isEmpty else { continue }
                rows.append(RoomRow(id: fallbackId, atRaw: at, at: isoDate(at), kind: .kosmos, from: nil, byPerson: false, text: text))
            case "valve":
                let because = (r["because"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? valveFallback
                rows.append(RoomRow(id: fallbackId, atRaw: at, at: isoDate(at), kind: .kosmos, from: nil, byPerson: false, text: because))
            case "refused":
                let who = (r["from"] as? String).map(shown)
                let because = r["because"] as? String
                let doing = r["doing"] as? String
                let doingWord = doing.flatMap { $0.isEmpty ? nil : $0 }
                var row = RoomRow(id: "r|" + fallbackId, atRaw: at, at: isoDate(at), kind: .kosmos, from: nil, byPerson: false,
                                  text: refusedLine(who.map { [$0] } ?? [], doing: doingWord, because: because))
                row.refusal = Refusal(key: r["from"] as? String, who: who, doing: doingWord, because: because, addable: isTrue(r["addable"]))
                rows.append(row)
            default:
                continue   // a kind this build does not know is left out, never drawn as something it is not
            }
            if rows.count > had { rows[rows.count - 1].place = r["key"] as? String }
        }
        let cursor = (obj["olderCursor"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        var page = RoomPage(rows: rows, olderCount: max(0, integer(obj["olderCount"]) ?? 0), olderCursor: cursor,
                            held: obj["held"] is [String: Any])
        page.heldUntil = isoDate((obj["held"] as? [String: Any])?["until"] as? String)
        page.archivedCount = max(0, integer(obj["archivedCount"]) ?? 0)
        if obj["unanswered"] is [String: Any] { page.silent = silent.mapValues { $0.map(shown) } }
        page.unread = (obj["ok"] as? Bool) == false
        page.pins = parseRoomPins(obj["pinned"], names: names)
        return page
    }

    // Consecutive refusals for the same reason fold into one line naming every agent once (Josh 09-10: "It's just a
    // string of notifications"), as the board's pjFoldRoomRows: never one that says what was tried (`doing`) or carries
    // an Add, and only when at least two agents are in the run (one agent held twice keeps its rows). The line takes
    // the run's first row's id and its last row's time. Run on the merged rows, so a run split across pages is one.
    static func foldRefusals(_ rows: [RoomRow]) -> [RoomRow] {
        func foldable(_ r: RoomRow) -> Refusal? {
            guard let f = r.refusal, !f.addable, f.doing == nil else { return nil }
            return f
        }
        var out: [RoomRow] = []
        var i = 0
        while i < rows.count {
            guard let first = foldable(rows[i]) else { out.append(rows[i]); i += 1; continue }
            var keys: [String] = []
            var names: [String] = []
            var j = i
            while j < rows.count, let f = foldable(rows[j]), (f.because ?? "") == (first.because ?? "") {
                let k = f.key ?? f.who ?? ""
                if !keys.contains(k) { keys.append(k); names.append(f.who ?? k) }
                j += 1
            }
            if keys.count > 1 {
                var folded = RoomRow(id: rows[i].id, atRaw: rows[j - 1].atRaw, at: rows[j - 1].at, kind: .kosmos, from: nil,
                                     byPerson: false, text: refusedLine(names, doing: nil, because: first.because))
                folded.refusal = first
                out.append(folded)
            } else {
                out.append(contentsOf: rows[i..<j])
            }
            i = j
        }
        return out
    }

    // The newest page merged into what is already shown: a row seen before is replaced by its newer reading (reactions,
    // unanswered), a new row is added, and everything stays in the computer's time order. A post written after a page was
    // read can be dated inside it (ios/README.md), so merging by row, not appending, is what keeps it.
    static func mergeRoom(_ shown: [RoomRow], with page: [RoomRow]) -> [RoomRow] {
        var byId: [String: RoomRow] = [:]
        var order: [String] = []
        for r in shown + page {
            if byId[r.id] == nil { order.append(r.id) }
            byId[r.id] = r
        }
        let merged = order.compactMap { byId[$0] }
        // Stable by time, on one key per row so the order is always consistent: the parsed time (a time kept without
        // milliseconds, "…:00Z", sorts by when it was, not as text; else its raw time parsed), and a row with none takes the time of the row
        // before it, so it keeps its place; ties keep their order.
        var carried = Date.distantPast
        let keyed = merged.enumerated().map { (i, r) -> (Date, Int, RoomRow) in
            if let t = r.at ?? r.atRaw.flatMap({ isoDate($0) }) { carried = t }
            return (carried, i, r)
        }
        return keyed.sorted { $0.0 != $1.0 ? $0.0 < $1.0 : $0.1 < $1.1 }.map { $0.2 }
    }

    // kosmos#11248: a page of earlier posts merged under the rows shown. The copy shown is kept (it is the newer reading),
    // but a mark only the page's copy carries is kept too, as that copy may have been read before its correction.
    static func mergeEarlier(_ page: [RoomRow], under shown: [RoomRow]) -> [RoomRow] {
        var sent: [String: String] = [:]
        for r in page { if let by = r.replacedBySent { sent[r.id] = by } }
        return mergeRoom(page, with: shown).map { r in
            guard let by = sent[r.id], later(by, r.replacedBySent) != r.replacedBySent else { return r }
            var out = r
            out.replacedBySent = by
            out.replacedBy = later(by, r.replacedBy)
            return out
        }
    }

    // kosmos#11248: the live room's "Replaced by a later message" marks, worked out from the posts held, so an earlier
    // post is marked when its correction arrives on a page that does not carry it. The board's own rule (correctionRoots
    // and replacedPosts in engine/messages.js): a correction counts only between two posts of one agent, the corrected
    // one the earlier; all corrections of one post are one family, the newest stands and the others point at it. One
    // addition, agreed for both phones: posts of one agent that name the same post NOT held are one family too.
    // The board's word is kept beside it (replacedBySent) for what the posts held cannot show. It names a later post, and
    // the phone holds every post from the oldest shown to the newest read, so one not held has gone and takes the mark
    // with it. An earlier page (`newest` false) can name a post newer than any held: kept until the next newest read.
    // `unread` (ok:false) never takes a mark off: one shown before stays.
    // Not for the archive, shown on its own: a mark there can name a live post, so it stays as the board sent it.
    // Known and accepted (the card): m3 corrects m2 and m4 corrects m1, with m1 and m2 not held: m3 gets no mark here from
    // m4, so it has none, or keeps one on an earlier correction, until the posts between load or the board sends it.
    static func withCorrections(_ rows: [RoomRow], newest: Bool, unread: Bool = false, before: [RoomRow]? = nil) -> [RoomRow] {
        var posts: [String: RoomRow] = [:]
        for r in rows where r.kind == .post { posts[r.id] = r }
        let top = posts.keys.map(postNumber).max() ?? 0
        var roots: [String: String] = [:]   // a post's id to its family's name
        let corrections = posts.values.filter { $0.corrects != nil && !$0.byPerson && $0.from != nil }
            .sorted { postNumber($0.id) < postNumber($1.id) }   // lowest first, so each reads the answer of the one it corrects
        for r in corrections {
            guard let target = r.corrects, let from = r.from, postNumber(target) < postNumber(r.id) else { continue }
            if let t = posts[target] {
                guard !t.byPerson, t.from == from else { continue }
                let root = roots[target] ?? target
                roots[target] = root
                roots[r.id] = root
            } else {
                roots[r.id] = target + "|" + from   // never a post's id, so no family of a held post is met by chance
            }
        }
        var stands: [String: String] = [:]
        for (id, root) in roots { stands[root] = later(id, stands[root]) }
        var was: [String: String] = [:], wasSent: [String: String] = [:]
        if unread { for r in before ?? [] { if let by = r.replacedBy { was[r.id] = by }; if let by = r.replacedBySent { wasSent[r.id] = by } } }
        var marked = rows.map { r -> RoomRow in
            guard r.kind == .post else { return r }
            var out = r
            // Review 2: an ok:false copy of a post may lack the board's word; the one held before is kept, so the next good
            // read still has it (the mark alone would be worked out again without it).
            if unread { out.replacedBySent = later(out.replacedBySent, wasSent[r.id]) }
            // The post the board named is not held, but a later one of the same agent's corrects it: that one stands (Android's
            // rule too), and the board's word stays as the link to it.
            let next = out.replacedBySent.flatMap { by in posts[by] == nil ? r.from.flatMap { stands[by + "|" + $0] } : nil }
            if !unread, next == nil, let by = r.replacedBySent, posts[by] == nil, newest || postNumber(by) <= top { out.replacedBySent = nil }
            let found = roots[r.id].flatMap { stands[$0] }.flatMap { $0 == r.id ? nil : $0 }
            out.replacedBy = later(later(later(found, next), out.replacedBySent), was[r.id])
            return out
        }
        // Review 1: a mark whose own target is marked points at the end of that line, never at a post itself replaced: the
        // board can join two families the posts held cannot. Latest first, so a target's end is known when it is asked for.
        var end: [String: String] = [:]
        for i in marked.indices.sorted(by: { postNumber(marked[$0].id) > postNumber(marked[$1].id) }) {
            guard let by = marked[i].replacedBy else { continue }
            let last = end[by] ?? by
            marked[i].replacedBy = last
            end[marked[i].id] = last
        }
        return marked
    }
    // A message id's number ("m12" is 12), 0 for anything else; and the later of two ids, nil being no post.
    private static func postNumber(_ id: String) -> Int { id.hasPrefix("m") ? Int(id.dropFirst()) ?? 0 : 0 }
    private static func later(_ a: String?, _ b: String?) -> String? {
        guard let a else { return b }
        guard let b else { return a }
        return postNumber(a) > postNumber(b) ? a : b
    }

    // A re-read of the newest page onto rows already shown. When it overlaps them it is merged and the older cursor kept
    // (it still points before the oldest row shown). When it shares no row with them and the computer says older rows
    // exist, more than a page arrived while the room was away: merging would hide a gap no cursor can reach, so the
    // page replaces what was shown and its own cursor takes over.
    // kosmos#7365 slice 3c (reviews 3 to 5): the newest live page when the archived count moved since the rows shown
    // were read; nil means merge as usual. The first read (was nil) is never a move.
    // - Fewer archived (an undo): at the live start the page and its cursor replace the rows, so the rows given back are
    //   reachable above; with earlier pages still unread, the earlier-page read finds them.
    // - More archived, and the page reaches the live start (olderCount 0): the page holds the whole live part, so every
    //   row shown before its first row is archived, found by the row itself (its id), or by time when the phone does not
    //   hold that row. The page's nil cursor is taken.
    // - More archived, the live start off the page: the earlier rows still unread were archived first; only the rest of
    //   the move (beyond older.count) reaches the rows shown, the first ones, and then nothing earlier is left to read.
    // Review 6: every move keeps older.count (the earlier live rows still unread) in step, a move that stops short of the
    // rows shown included, so the next one is measured against the truth.
    static func archiveMoved(_ shown: [RoomRow]?, older: (count: Int, cursor: String?)?, was: Int?, page: RoomPage)
        -> (rows: [RoomRow], older: (count: Int, cursor: String?))? {
        guard let was, was != page.archivedCount, let shown, let older else { return nil }
        let start = (count: 0, cursor: String?.none)
        if page.archivedCount < was {
            if older.cursor == nil { return (page.rows, (page.olderCount, page.olderCursor)) }
            return refreshRoom(shown, older: (older.count + (was - page.archivedCount), older.cursor), page: page)
        }
        let kept: [RoomRow]
        if page.olderCount == 0 {
            guard let first = page.rows.first else { return (page.rows, start) }
            if let i = shown.firstIndex(where: { $0.id == first.id }) { kept = Array(shown[i...]) }
            else if let cut = first.at { kept = shown.filter { ($0.at ?? .distantFuture) > cut } }
            else { kept = [] }
        } else {
            let unread = older.cursor == nil ? 0 : older.count
            let k = page.archivedCount - was - unread
            guard k > 0 else { return refreshRoom(shown, older: (unread - (page.archivedCount - was), older.cursor), page: page) }
            kept = Array(shown.dropFirst(k))
        }
        // Nothing shown is still live: the page and its own cursor, so the live rows before it stay reachable.
        if kept.isEmpty { return (page.rows, (page.olderCount, page.olderCursor)) }
        return refreshRoom(kept, older: start, page: page)
    }

    // kosmos#9644 slice 2: a read took away rows the room had loaded (a page sharing none of them replaced them, or posts
    // were archived), so the new list puts a reader who was in them at the top of what remains, as the chat's list does
    // when its earlier pages are dropped (ChatList.dropped). Rows only added, or nothing shown before, are not a drop.
    // kosmos#10664 review 3: on a plain re-read (`merged`, the newest page merged, no archive move), a row the page no
    // longer carries (Board.withoutGone) is one post gone from the middle, not the earlier pages dropped: counted as a
    // drop, it sent a reader whose screen held only that post to the top of what was loaded. So those rows are left
    // out of the comparison, and the list keeps the reader where the rows around it are.
    static func roomRowsDropped(before: [RoomRow]?, after: [RoomRow], merged page: RoomPage? = nil) -> Bool {
        guard var before, !before.isEmpty else { return false }
        // Review 8: only on the merge path. A page sharing no row with what was shown swaps the list out (pageReplaces),
        // which is a drop whatever withoutGone would say of the rows it replaced.
        if let page, !pageReplaces(before, page: page) { before = withoutGone(before, page: page) }
        let now = Set(after.map { $0.id })
        return before.contains { !now.contains($0.id) }
    }

    // kosmos#10673: whether the newest page replaces the rows shown instead of merging onto them: it shares no row with
    // them and the computer says older rows exist. The one place this rule is written; refreshRoom acts on it, and
    // roomRowsDropped asks it what refreshRoom did.
    // kosmos#10063: never for a page with no rows this build draws (every kind on it unknown, a newer computer).
    // Replacing with it cleared the room at every read; what is shown stays instead. A real gap behind such a page
    // stays unseen until a later page has a row to draw.
    static func pageReplaces(_ shown: [RoomRow], page: RoomPage) -> Bool {
        guard page.olderCount > 0, !shown.isEmpty, !page.rows.isEmpty else { return false }
        let ids = Set(shown.map(\.id))
        return !page.rows.contains { ids.contains($0.id) }
    }

    // kosmos#11153: on a merge the older place is kept, except when its row can be one that went: the computer answers 400
    // for a place naming no row, and "Try again" then failed until the room was reopened. The page's own count and place
    // are taken when
    // - the page is the whole live room (olderCount 0): nothing earlier is left to read;
    // - rows went (withoutGone) and the page carries every row that stayed, so it reaches at least as far back; or
    // - `refused` is the place kept: the computer refused it and no row shown has a later one (loadOlder).
    // A place later than the one it replaces skips nothing unread: the read before it brings rows already shown again, and
    // the merge is by id (a Kosmos line's id is its place, so one whose number moved shows twice, as withoutGone says).
    // Not seen here: the oldest row shown went and earlier pages are loaded, as the newest page does not
    // reach it. loadOlder recovers from that when the computer refuses the place (olderRefused).
    static func refreshRoom(_ shown: [RoomRow]?, older: (count: Int, cursor: String?)?, page: RoomPage, refused: String? = nil)
        -> (rows: [RoomRow], older: (count: Int, cursor: String?)) {
        let own = (count: page.olderCount, cursor: page.olderCursor)
        guard let shown, let older else { return (page.rows, own) }
        if pageReplaces(shown, page: page) { return (page.rows, own) }
        let kept = withoutGone(shown, page: page)
        let carried = Set(page.rows.map(\.id))
        let whole = page.olderCount == 0 && !page.unread
        let oldestWent = kept.count < shown.count && kept.allSatisfy { carried.contains($0.id) }
        let stuck = refused != nil && refused == older.cursor && !page.unread
        return (withSilence(mergeRoom(kept, with: page.rows), page.silent), whole || oldestWent || stuck ? own : older)
    }

    // kosmos#11153: how many places after a refused one a single pull reads before it says Try again.
    static let olderSteps = 5

    // kosmos#11153 (one rule for both phones; Android's, kosmos#11154, is placeAfter in RoomsLogic.kt): the place to read
    // earlier messages from once the computer refused `refused`, because the row it named has gone: the oldest row shown with a LATER stored
    // time, compared as text, the computer's own order. Never a higher number at the same time: the computer refuses
    // "<at>|<k>" when it has no more than k rows of that time, so it refuses those too. Nothing is skipped, as the page
    // before a later time holds every row of the refused one. nil when no row shown is later, or when a time is not in the
    // one shape whose text order is the computer's (isoZ).
    static func placeAfter(_ refused: String, in rows: [RoomRow]) -> String? {
        guard let from = placeParts(refused) else { return nil }
        var best: (place: String, time: String, k: Int)? = nil
        for row in rows {
            guard let place = row.place, let p = placeParts(place), p.time > from.time else { continue }
            if let b = best, (b.time, b.k) <= (p.time, p.k) { continue }
            best = (place, p.time, p.k)
        }
        return best?.place
    }
    private static func placeParts(_ place: String) -> (time: String, k: Int)? {
        guard let bar = place.lastIndex(of: "|") else { return nil }
        let time = String(place[..<bar]), digits = place[place.index(after: bar)...]
        guard isoZ(time), (1...6).contains(digits.utf8.count), digits.utf8.allSatisfy({ (48...57).contains($0) }), let k = Int(digits) else { return nil }
        return (time, k)
    }

    // kosmos#11153: what an earlier-messages read does when the computer refuses the place it read from (a 400). `nth` is
    // which refusal of this one pull it is, from 1. The place moves on EVERY refusal, the last one too, so Try again starts
    // at a new place and gets further; only olderSteps more reads are made by themselves (loadOlder counts afresh in the one
    // repeat it makes after an archive move). `place` nil: no row shown is
    // later, so the place stays, and the newest page's next plain read gives a new one (refreshRoom's `refused`; a read that
    // finds the archive moved can leave it to the one after).
    static func olderRefused(_ cursor: String, nth: Int, rows: [RoomRow]) -> (place: String?, again: Bool) {
        let next = placeAfter(cursor, in: rows)
        return (next, next != nil && nth <= olderSteps)
    }

    // kosmos#10664: a merge only adds or replaces, so a row the computer stopped sending (a post deleted on the board, a
    // row the board now hides from this person, #8625) stayed until the room was opened again. The computer sorts the
    // room by each row's stored time AS TEXT (server.js room route, localeCompare on `at`) and serves its last rows as the
    // newest page, so that page carries every row whose stored time sorts after its own oldest (as text), and every live
    // row when it reaches the start of the live part (olderCount 0). A row shown there which the page does not carry has
    // gone, and is taken out before the merge. The comparison is on the stored text (atRaw), never the parsed date:
    // review 1 and 4 found the two orders disagree ("...:00Z" sorts after "...:00.300Z"; another zone suffix), and only
    // the computer's own order says which side of the edge a row is on.
    // Kept: a row whose time sorts at or before the page's oldest (an earlier page, or a row sharing the edge's time,
    // which can fall either side; a Kosmos line whose key moved there stays beside its new copy, as before
    // kosmos#10664); a row with no stored time (the computer sorts it first, so never past the edge); a row whose
    // stored time is not plain ISO in Z (isoZ); and every row when a paged page carries no timed row. An empty page at the live start is an empty room: every timed
    // row goes. `unread` (ok:false) is kept out too, as a defence only: the paged route answers an unreadable log with a
    // 503 (roomFailed), so such a page does not reach a refresh today. A send on its way or failed is never in these
    // rows: it lives in the store's pending list until a read shows it kept (RoomStore.settle), so this cannot take it.
    static func withoutGone(_ shown: [RoomRow], page: RoomPage) -> [RoomRow] {
        guard !page.unread else { return shown }
        let carried = Set(page.rows.map(\.id))
        var edge: String? = nil   // rows sorting after this are the page's to carry; nil: all of them
        if page.olderCount > 0 {
            // The page arrives in the computer's order, so its first timed row is the edge by that order itself. Rows the
            // phone cannot parse (an unknown kind, an empty note) are counted by the computer and skipped here, so the
            // edge can only move LATER than the computer's: that keeps more rows, never drops a live one. Keep it so.
            guard let oldest = page.rows.first(where: { !($0.atRaw ?? "").isEmpty })?.atRaw else { return shown }
            edge = oldest
        }
        return shown.filter { r in
            if carried.contains(r.id) { return true }
            guard let t = r.atRaw, !t.isEmpty else { return true }
            guard let edge else { return false }
            // Text order matches the computer's localeCompare for ISO times in Z (with or without milliseconds), the
            // forms Kosmos stores; any other form could order differently, so such a row is kept rather than dropped.
            guard isoZ(t), isoZ(edge) else { return true }
            return t <= edge
        }
    }

    // kosmos#10664 review 7: a stored time in the one shape whose text order is the computer's order: ISO in Z, with
    // or without milliseconds ("2026-10-22T15:03:00Z", "2026-10-22T15:03:00.300Z"), ASCII only.
    static func isoZ(_ s: String) -> Bool {
        let u = Array(s.utf8)
        guard u.count == 20 || u.count == 24, u[4] == 0x2D, u[7] == 0x2D, u[10] == 0x54, u[13] == 0x3A, u[16] == 0x3A,
              u.last == 0x5A else { return false }
        if u.count == 24 && u[19] != 0x2E { return false }
        let digits = [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18] + (u.count == 24 ? [20, 21, 22] : [])
        return digits.allSatisfy { (0x30...0x39).contains(u[$0]) }
    }

    // The room's silence lines, from a whole-room `unanswered` map, on every post shown: a post above the newest page
    // whose agent has answered since loses its line. Rows are left as they are when the computer sent no map.
    static func withSilence(_ rows: [RoomRow], _ silent: [String: [String]]?) -> [RoomRow] {
        guard let silent else { return rows }
        return rows.map { r in
            guard r.kind == .post else { return r }
            var out = r
            out.unanswered = silent[r.id] ?? []
            return out
        }
    }

    // kosmos#7614 review 3: rows shown without the posts this phone deleted. A read already in the air when a delete
    // landed still carries the post, and a merge only ever adds rows, so without this it would come back and stay.
    // #8625: also outside messages a block hid (their x- ids never collide with a post's m ids).
    static func withoutDeleted(_ rows: [RoomRow], _ deleted: Set<String>) -> [RoomRow] {
        deleted.isEmpty ? rows : rows.filter { !(($0.kind == .post || $0.kind == .external) && deleted.contains($0.id)) }
    }
    // #8625: the block route's answer: the outside message ids it now hides, per room. Empty for an answer it cannot read.
    static func blockHidden(_ data: Data?) -> [String: Set<String>] {
        guard let obj = data.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }),
              let hidden = obj["hidden"] as? [String: Any] else { return [:] }
        var out: [String: Set<String>] = [:]
        for (project, ids) in hidden { if let ids = ids as? [String] { out[project] = Set(ids) } }
        return out
    }

    // kosmos#7614: POST /api/project/<id>/room/<post id>/delete, an empty body: the person's own post, gone for everyone.
    // Post ids are the room's m<digits>; anything else is never put into a path. Its answer is Board.deleteResult.
    static func roomDeleteRequest(mac: URL, project: String, post: String) -> URLRequest? {
        guard isProjectId(project), post.range(of: #"^m\d{1,15}$"#, options: .regularExpression) != nil else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/room/\(post)/delete", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = Data("{}".utf8)
        return r
    }

    // kosmos#11129: a room's pinned posts (kosmos#11035), as the board's strip above the thread (web/index.html pjPinsSet).
    // The read carries `pinned: [{ kind, id, by, setAt, row }]` only when the room has pins, oldest set first; `row` is
    // the post as `rows` carries it, or null when that post is no longer in the room.
    struct RoomPin: Equatable {
        let kind: String
        let id: String
        let by: String
        let row: RoomRow?
    }
    static let roomPinsMax = 5
    static let roomPinUndoSeconds: TimeInterval = 8   // the board's eight seconds
    // The strip's most, as a share of the room's own height, scrolling past it, so opened pins never squeeze the thread
    // away (the board's .pj-pins max-height: 40vh).
    static let roomPinsMaxShare: CGFloat = 0.4
    // A post the server can pin: its own numbered id (server.js ROOM_POST_ID), as the board offers Pin only on one.
    static func roomPinPostOk(_ id: String) -> Bool { id.range(of: #"^m[1-9]\d{0,11}$"#, options: .regularExpression) != nil }
    // A room read may replace the pins only when it started after the last pin, Unpin or Undo was answered: reads are
    // numbered as they start, and `changedAt` is the number reached when the answer came.
    static func roomPinsReadApplies(read: Int, changedAt: Int?) -> Bool { read > (changedAt ?? 0) }
    // When an Unpin takes another kind's Undo away, the announcement says so (the board's pin click handler).
    static func roomUnpinned(_ kind: String, undoGone: String?) -> String {
        roomUnpinned(kind) + (undoGone.map { " The Undo for \(roomPinKindWords($0)) has gone." } ?? "")
    }
    static let roomPinsHeading = "Pinned"
    static let roomPinGone = "The pinned message is no longer in this room."
    static let roomPinAction = "Pin to the top"
    static let roomUnpinFailed = "We could not unpin it. Try again."

    // A kind word as a label: hyphens as spaces, capitalised, no full stop (the board's pjPinKindWords).
    static func roomPinKindWords(_ kind: String) -> String {
        let s = kind.replacingOccurrences(of: "-", with: " ")
        return s.prefix(1).uppercased() + s.dropFirst()
    }

    // Who pinned it: "pinned by you" for the person (the screen and this phone record "the person"), the agent by the
    // name the room shows it under, and no name for a process nobody could name.
    static func roomPinBy(_ by: String, names: [String: String] = [:]) -> String {
        if by == "the person" { return "pinned by you" }
        if by.isEmpty { return "pinned" }
        return "pinned by " + (names[by] ?? by)
    }

    static func parseRoomPins(_ any: Any?, names: [String: String] = [:]) -> [RoomPin] {
        guard let list = any as? [Any] else { return [] }
        var out: [RoomPin] = []
        for case let p as [String: Any] in list {
            guard let kind = p["kind"] as? String, kind.range(of: #"^[a-z0-9][a-z0-9-]{0,31}$"#, options: .regularExpression) != nil,   // roompins.KIND
                  let id = p["id"] as? String, !out.contains(where: { $0.kind == kind }) else { continue }
            // The post through the room's own row reading, so a pinned post says what it says in the thread. The wrapper
            // holds only `rows`, so this reading never reaches `pinned` again.
            var row: RoomRow? = nil
            if let r = p["row"] as? [String: Any], r["kind"] as? String == "post",
               let data = try? JSONSerialization.data(withJSONObject: ["rows": [r]]) {
                row = parseRoom(data, names: names)?.rows.first
            }
            out.append(RoomPin(kind: kind, id: id, by: p["by"] as? String ?? "", row: row))
            if out.count == roomPinsMax { break }
        }
        return out
    }

    // POST /api/project/<id>/room/pin { post, kind } and /room/unpin { kind }. Post ids are the room's m<digits>.
    static func roomPinRequest(mac: URL, project: String, post: String, kind: String = "status") -> URLRequest? {
        guard isProjectId(project), roomPinPostOk(post),
              kind.range(of: #"^[a-z0-9][a-z0-9-]{0,31}$"#, options: .regularExpression) != nil else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/room/pin", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["post": post, "kind": kind])
        return r
    }
    static func roomUnpinRequest(mac: URL, project: String, kind: String) -> URLRequest? {
        guard isProjectId(project), kind.range(of: #"^[a-z0-9][a-z0-9-]{0,31}$"#, options: .regularExpression) != nil else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/room/unpin", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["kind": kind])
        return r
    }

    // A pin that did not go, in the board's words (pjPinRefusal): a post no longer in the room (404), a room already
    // holding five other kinds (400, "already has 5 pins"), anything else.
    static func roomPinRefusal(status: Int?, body: Data?) -> String {
        if status == 404 { return "That message is no longer in this room, so it cannot be pinned." }
        let error = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["error"] as? String ?? ""
        if status == 400, error.range(of: #"already has \d+ pins"#, options: .regularExpression) != nil {
            return "This room already has five pins. Unpin one first."
        }
        return "We could not pin it. Try again."
    }
    // "Pin to the top" pins as the room's status; a status already pinned to another post is replaced, and said.
    static func roomPinned(replacing had: RoomPin?, post: String) -> String {
        had != nil && had?.id != post ? "Pinned to the top of the room, in place of the status pinned before." : "Pinned to the top of the room."
    }
    static func roomUnpinned(_ kind: String) -> String { "Unpinned \(roomPinKindWords(kind))." }
    static func roomRepinned(_ kind: String) -> String { "Pinned \(roomPinKindWords(kind)) again." }

    // #8625 (App Store guideline 1.2): POST /api/project/<id>/room/<message id>/block, an empty body: the person behind one
    // message from outside this Kosmos is blocked, on every computer and in every room (the board resolves who sent it).
    // Outside message ids are the board's x-<uuid>; anything else is never put into a path.
    static func roomBlockRequest(mac: URL, project: String, message: String) -> URLRequest? {
        guard isProjectId(project), message.range(of: #"^x-[0-9a-fA-F-]{8,64}$"#, options: .regularExpression) != nil else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/room/\(message)/block", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = Data("{}".utf8)
        return r
    }
    // nil when the block took (a 2xx with blocked: true); otherwise the sentence to show. An answer this build cannot read
    // is a refusal, never taken for a block.
    static func blockRefusal(status: Int?, _ data: Data?) -> String? {
        let obj = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if let status, (200...299).contains(status), let obj, isTrue(obj["blocked"]) { return nil }
        // A 2xx this build cannot read may still have been a block: say only what is known.
        if let status, (200...299).contains(status) { return "We could not confirm the block. If their messages are still shown, try again." }
        let why = (obj?["error"] as? String).flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        // Only a fault worth retrying (no answer, or the board's 5xx) says to try again; a 4xx is the board's own answer.
        let retry = status.map { $0 >= 500 } ?? true
        return "We could not block them" + (why.map { ": " + $0 } ?? "") + (retry ? ". Try again in a moment." : ".")
    }
    static let blockAskTitle = "Block them?"
    static func blockAskBody(_ name: String) -> String {
        "You will not see messages from \(name)'s account (the person, their agents and their other computers) in any shared room, on this phone and on the computer it shows. They are not told. You can unblock them in Settings."
    }
    static func blockedNote(_ name: String) -> String { "\(name) is blocked. Their messages are hidden; unblock them in Settings." }

    // #8625: Report sends the message to Kosmos by email, from the person's own mail app, to the address published on the
    // privacy page. The body carries what support needs to act: the words, who sent them (the account the board names,
    // when it can), the room and the message id. The subject starts with a fixed prefix the support inbox matches.
    static let reportAddress = "hello@installkosmos.com"
    static let reportSubjectPrefix = "Kosmos report:"
    // GET /api/project/<id>/room/<message id>/sender: the account behind one outside message (server.js roomSender).
    static func roomSenderRequest(mac: URL, project: String, message: String) -> URLRequest? {
        guard isProjectId(project), message.range(of: #"^x-[0-9a-fA-F-]{8,64}$"#, options: .regularExpression) != nil else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/room/\(message)/sender", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "GET"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }
    static func senderAccount(status: Int?, _ data: Data?) -> String? {
        guard let status, (200...299).contains(status),
              let obj = data.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }),
              let a = obj["account"] as? String, a.range(of: #"^[A-Za-z0-9_-]{1,80}$"#, options: .regularExpression) != nil else { return nil }
        return a
    }
    static func reportBody(row: RoomRow, project: String, projectName: String, account: String?) -> String {
        [
            "I am reporting this message from someone outside my Kosmos.",
            "",
            "From: " + (row.from ?? "someone outside"),
            "Sender account: " + (account ?? "not known"),
            "Room: " + projectName + " (" + project + ")",
            "Message id: " + row.id,
            "Sent: " + (row.atRaw ?? ""),
            "",
            "The message:",
            // Capped, so the mail link stays short enough for any mail app; the id lets support read the rest.
            roomWords(row).count > 2000 ? String(roomWords(row).prefix(2000)) + " (cut)" : roomWords(row),
            "",
            "Why I am reporting it (optional):",
            "",
        ].joined(separator: "\n")
    }
    static func reportMail(row: RoomRow, project: String, projectName: String, account: String? = nil) -> URL? {
        guard row.kind == .external, !row.ownAccount else { return nil }
        // Encoded here with a strict set, not URLComponents: it leaves "+" as is, which many mail apps read as a space.
        let subject = reportSubjectPrefix + " a message in a shared room"
        let body = reportBody(row: row, project: project, projectName: projectName, account: account)
        guard let s = mailEncoded(subject), let b = mailEncoded(body) else { return nil }
        return URL(string: "mailto:" + reportAddress + "?subject=" + s + "&body=" + b)
    }
    private static let mailSafe = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
    static func mailEncoded(_ text: String) -> String? { text.addingPercentEncoding(withAllowedCharacters: mailSafe) }
    // When no mail app takes the mail: the report is copied, and this says where to send it.
    static let reportCopiedNote = "No mail app took the report, so it is copied. Paste it into an email to " + reportAddress + "."

    // The react route's answer ({ ok, of, reactions }, server.js roomReact): the post it toggled and its fresh pills,
    // in the room's own shape. Patching that row from it reaches a post above the newest page, which no re-read does.
    static func reacted(_ data: Data) -> (of: String, reactions: [Reaction])? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any], isTrue(obj["ok"]),
              let of = obj["of"] as? String, let raw = obj["reactions"] as? [[String: Any]] else { return nil }
        let pills = raw.compactMap { x -> Reaction? in
            guard let e = x["emoji"] as? String, let c = integer(x["count"]), c > 0 else { return nil }
            return Reaction(emoji: e, count: c, mine: isTrue(x["mine"]))
        }
        return (of, pills)
    }

    // Words compared as the board compares them (pjRoomPendingKept): every run of whitespace one space, ends trimmed.
    // The computer stores a post reformatted (engine/chat.js storeText folds double spaces, line-end spaces, runs of
    // blank lines and tabs), so an exact comparison never matches a post with any of those.
    static func flatText(_ s: String) -> String {
        s.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }

    // The person's posts in the air (or not confirmed) that the room now shows: a row by the person, with the same
    // words, that was NOT in the room when they pressed Post (the board's #6168 rule) and is dated after the newest row
    // shown then (`after`): the phone holds only the pages it has read, so an older same-words post loaded later is
    // not in `before` and must not settle it. Each row settles one post, in order, so two "ok"s in a row need two new
    // rows. Returns the indices into `posts` that settled.
    static func settledPosts(_ posts: [(text: String, before: Set<String>, after: Date?)], rows: [RoomRow]) -> [Int] {
        var used = Set<String>()
        var out: [Int] = []
        for (i, p) in posts.enumerated() {
            if let r = rows.first(where: { $0.byPerson && $0.kind == .post && flatText($0.text) == flatText(p.text)
                                       && !p.before.contains($0.id) && !used.contains($0.id)
                                       && (p.after == nil || $0.at == nil || $0.at! > p.after!) }) {
                used.insert(r.id)
                out.append(i)
            }
        }
        return out
    }

    // Reply on an agent's post puts "@<its session name> " in front of what the box already holds (the board's
    // pjReplyMention): the session name, because the engine reads an @word as [A-Za-z0-9._-]+ and a display name like
    // "Mona Lisa" would stop at the space. The mention an earlier Reply put there (`previous`) is taken off the front
    // first, so replying to Dana after Cleo swaps the name rather than asking both. Nothing is added when the words
    // already @-name that agent. Returns the box and the mention inserted (nil when none), to pass as `previous` next.
    static func replyMention(draft: String, from: String?, previous: String?) -> (text: String, mention: String?) {
        var text = draft
        if let previous, !previous.isEmpty, text.hasPrefix(previous) { text = String(text.dropFirst(previous.count)) }
        guard let from, !from.isEmpty else { return (text, nil) }
        if mentionsWord(text, from) { return (text, nil) }
        let mention = "@" + from + " "
        return (mention + text, mention)
    }

    // A box holding nothing but the mention Reply put there is not a post (the board's pjPostSend, #4359: "Say
    // something first."): it would hand that agent a request with no words.
    static func isOnlyMention(_ draft: String, mention: String?) -> Bool {
        let said = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let m = mention?.trimmingCharacters(in: .whitespacesAndNewlines), !m.isEmpty else { return false }
        return said.caseInsensitiveCompare(m) == .orderedSame
    }

    // kosmos#7085: the board's @ picker (#312, web/index.html MENTION_TOKEN / mentionMatches / mentionPick). The token
    // being typed: "@" and the key characters after it, at the END of the box (a SwiftUI text field does not say where
    // its cursor is, and on a phone the cursor is almost always there), when the "@" sits on the matcher's boundary, so
    // "admin@mara" never opens the list mid-address. Returns where the "@" is and what follows it, or nil.
    static func mentionToken(_ text: String) -> (at: String.Index, typed: String)? {
        func isName(_ c: Character) -> Bool { c.isASCII && (c.isLetter || c.isNumber || c == "." || c == "_" || c == "-") }
        var i = text.endIndex
        while i > text.startIndex, isName(text[text.index(before: i)]) { i = text.index(before: i) }
        guard i > text.startIndex else { return nil }
        let at = text.index(before: i)
        guard text[at] == "@" else { return nil }
        if at > text.startIndex, isName(text[text.index(before: at)]) { return nil }
        return (at, String(text[i...]))
    }
    // The members the list offers, in the room's member order, by the start of the key or of the shown name, without case.
    static func mentionMatches(_ members: [ProjectMember], typed: String) -> [ProjectMember] {
        let q = typed.lowercased()
        return members.filter { !$0.session.isEmpty && (q.isEmpty || $0.session.lowercased().hasPrefix(q) || $0.name.lowercased().hasPrefix(q)) }
    }
    // A pick replaces the typed token with "@<key> ": the session key, which is what the engine's recipients hold, and a
    // space so the token closes. Nil when the box holds no token (it changed under the list).
    static func mentionPick(_ text: String, key: String) -> String? {
        guard let token = mentionToken(text), !key.isEmpty else { return nil }
        return String(text[..<token.at]) + "@" + key + " "
    }
    // The board's line when nobody matches.
    static let mentionNone = "Nobody on this project matches that."
    // What VoiceOver hears when the list opens.
    static func mentionOpened(_ n: Int) -> String {
        n == 0 ? mentionNone : n == 1 ? "1 agent matches, above the box." : "\(n) agents match, above the box."
    }

    // Whether `text` holds @word as a whole token (the engine's rule: not inside a longer name), without case.
    static func mentionsWord(_ text: String, _ word: String) -> Bool {
        mentionRanges(text, word).isEmpty == false
    }

    static func mentionRanges(_ text: String, _ word: String) -> [Range<String.Index>] {
        guard !word.isEmpty else { return [] }
        func isName(_ c: Character) -> Bool { c.isASCII && (c.isLetter || c.isNumber || c == "." || c == "_" || c == "-") }
        var out: [Range<String.Index>] = []
        var from = text.startIndex
        while let r = text.range(of: "@" + word, options: [.caseInsensitive], range: from..<text.endIndex) {
            let before = r.lowerBound == text.startIndex ? nil : text[text.index(before: r.lowerBound)]
            // A trailing run of . _ - is punctuation, as the board reads it ("thanks @eli." names eli; pjMentionResolve).
            var end = r.upperBound
            while end < text.endIndex, ".-_".contains(text[end]) { end = text.index(after: end) }
            let after = end == text.endIndex ? nil : text[end]
            if !(before.map(isName) ?? false) && !(after.map(isName) ?? false) { out.append(r) }
            from = r.upperBound
        }
        return out
    }

    struct RoomItem: Equatable, Identifiable {
        enum Kind: Equatable {
            case day(String)
            // The name and picture go on the first of a run; the time on the last.
            case row(RoomRow, firstOfRun: Bool, lastOfRun: Bool)
        }
        let id: String
        let kind: Kind
    }

    // kosmos#7062: the words a post shows beside its files. A post made with no words carries its files' names as its
    // text, and the cards already say them, so that text is hidden (the board's pjWords; the chat's wordsShown).
    // One known difference: a file with no name is "a file" here (parseAttachments) and left out on the board, so a
    // post with an unnamed file can show its words here and not there. The Mac names every file it keeps.
    static func roomWords(_ row: RoomRow) -> String { wordsShown(row.text, files: row.attachments) }

    // Day lines as in the chat; a run is consecutive rows by the SAME sender on the same day, so two agents in a row are
    // two runs. Kosmos's lines stand alone.
    static func roomItems(_ rows: [RoomRow], now: Date, calendar: Calendar) -> [RoomItem] {
        func together(_ a: RoomRow?, _ b: RoomRow) -> Bool {
            guard let a, a.kind != .kosmos, b.kind != .kosmos, a.sender == b.sender else { return false }
            if let x = a.at, let y = b.at { return calendar.isDate(x, inSameDayAs: y) }
            return true
        }
        let rows = foldRefusals(rows)
        var out: [RoomItem] = []
        var shownDay: Date?
        for (i, r) in rows.enumerated() {
            if let at = r.at, shownDay.map({ !calendar.isDate(at, inSameDayAs: $0) }) ?? true {
                out.append(RoomItem(id: "day|" + r.id, kind: .day(dayLine(at, now: now, calendar: calendar))))
                shownDay = at
            }
            let prev = i > 0 ? rows[i - 1] : nil
            let next = i + 1 < rows.count ? rows[i + 1] : nil
            let first = !together(prev, r) || out.last.map({ if case .day = $0.kind { return true } else { return false } }) == true
            out.append(RoomItem(id: r.id, kind: .row(r, firstOfRun: first, lastOfRun: !(next.map { together(r, $0) } ?? false))))
        }
        return out
    }
}

// MARK: The Projects list (GET /api/projects; the board's projectCard, pjPillOf, sortProjects, pjTreeRows)

extension Board {
    struct ProjectMember: Equatable {
        let session: String
        let name: String
        let hasAvatar: Bool
        // The engine's provider family. Nothing on the phone reads it since #7269 took the tally off the row; kept
        // parsed (and tested) for the agent page's AI Settings (#7267), planned.
        let provider: String?
        // kosmos#7106: why the projects route counts this member as needing the person on THIS project (null: not), the
        // key Dismiss sends back, and the agent's own reason (the board's pjNeedsNotice reads all three).
        var needsYouHere: String? = nil
        var needsYouKey: String? = nil
        var because: String? = nil
        // kosmos#7838: what this agent says it does on THIS project (`kosmos project role`, describe's roleHere).
        var roleHere: String? = nil
        // kosmos#7918 (#7916's describe stateHeld): the agent holds its question here until the person is back.
        var stateHeld = false
    }

    struct ProjectRow: Equatable, Identifiable {
        let id: String
        let name: String
        let description: String
        // The server's count; nil when it is not known ("unknown is not zero").
        let unread: Int?
        let parent: String?
        let archived: Bool
        let archivedAt: Date?
        let paused: Bool
        let createdAt: Date?
        let members: [ProjectMember]
        // The project folder's own reason when it cannot be read (folderState.because), else nil.
        let folderProblem: String?
        let needsYou: Int
        let needsYouQuestions: Int
        var heldForYou: Int = 0   // kosmos#7797: open tasks an agent held for the person (summary.heldForYou)
        var missedForYou: Int = 0   // kosmos#10153: repeating tasks waiting on the person for a missed run (summary.missedForYou)
        // kosmos#7918: of needsYouQuestions, those the agent holds until the person is back (summary.needsYouHeld, #7916).
        // 0 from a board older than #7916, which never sent it, so the pill reads the plain Question there.
        var needsYouHeld: Int = 0
        // kosmos#9011: open tasks marked built and waiting (summary.builtWaiting); 0 from a board that never sent it.
        var builtWaiting: Int = 0
        let working: Int
        let restarting: Int
        // kosmos#7342 (Mona Lisa): on Mentions only or Muted (the board's notify, #7210): its count stays on its row but
        // adds nothing to the Projects tab or the Dock, so its bubble is grey.
        var quiet = false
        // kosmos#7838 slice B: the project's notification level as the board keeps it (all, mentions, muted; #7210).
        var notify = "all"
        // Review 1: whether the person paused it (the board's pausedByPerson), so the paused line can say an agent did.
        var pausedByPerson = false
        // kosmos#10542: this computer joined it from another account (the board's `shared`, set only for a member's link,
        // never for this account's own other computer). The owner's agents are on it but not listed here.
        var joinedFromOutside = false
        // kosmos#10542 review 1: a room shared with another computer (the board's sharedRoom, #4649: a member's link or an
        // own-computer join). Its agents may be on the other computer, so posting here works with none listed.
        var sharedRoom = false
    }

    struct ProjectList: Equatable {
        let projects: [ProjectRow]
        // The board could not read the agents: no status words at all (#4730), never a guess.
        let agentsUnreadable: Bool
    }

    // kosmos#7421: By project on the Agents list: each agent's first project name A to Z, by session, from this list's
    // members (the desktop's agentFirstProject).
    static func firstProjects(_ list: ProjectList?) -> [String: String] {
        var names: [String: [String]] = [:]
        for p in list?.projects ?? [] where !p.name.trimmingCharacters(in: .whitespaces).isEmpty {
            for m in p.members { names[m.session, default: []].append(p.name.trimmingCharacters(in: .whitespaces)) }
        }
        return names.mapValues { $0.sorted { $0.compare($1, options: [.caseInsensitive, .diacriticInsensitive], locale: .current) == .orderedAscending }[0] }
    }


    // kosmos#7106: the room's needs-you notice (the board's pjNeedsNotice, PJ_NEEDS_WHY): one row per member the route
    // counts here, with the board's reason and action words, and the key Dismiss sends.
    static let needsWhy: [String: (why: String, act: String)] = [
        "question": ("Waiting for your answer.", "Answer"),
        "held": ("Held until you are back.", "Answer"),   // kosmos#7916: the board's PJ_NEEDS_WHY.held
        "trust": ("Waiting for you to approve it before it can start.", "Open"),
        "gave_up": ("Lost its connection, and Kosmos stopped trying to reconnect it.", "Open"),
        "crash_loop": ("Kosmos keeps restarting it, and it keeps stopping within a couple of minutes.", "Open"),
        "stuck_auth": ("Kosmos has seen it unable to sign in for a while. It cannot work until its account is reconnected.", "Open"),
        "stuck_rate": ("Kosmos has seen it paused by a rate limit for a while. It carries on when the limit lifts, or you can switch its model.", "Open"),
        "own_bound": ("Kosmos could not get it going, and stopped trying. Open it to see what it shows.", "Open"),
        "kos_refused": ("A permission rule refused one of its kosmos commands. If the rule is yours, allow kosmos in its permission settings.", "Open"),   // kosmos#10454
        "delivery_stall": ("Messages sent to it are not getting through. Open it to see what it shows.", "Open"),   // kosmos#10057: the board's PJ_NEEDS_WHY.delivery_stall (kosmos#10009)
        "other": ("Kosmos needs you to look at it.", "Open"),
    ]
    struct NeedsRow: Equatable, Identifiable {
        let session: String
        let name: String
        let why: String
        let act: String
        let key: String
        var id: String { session }
    }
    struct NeedsNotice: Equatable {
        let head: String
        let rows: [NeedsRow]
        // The one member the head already names: its row does not name it again (the board's #6483).
        var namedInHead: String? { rows.count == 1 ? rows[0].session : nil }
    }
    // `names`: the status card's names by session, preferred over the projects route's, as the rest of the app shows them.
    static func needsNotice(_ members: [ProjectMember], names: [String: String] = [:]) -> NeedsNotice? {
        let rows = members.compactMap { m -> NeedsRow? in
            guard let reason = m.needsYouHere else { return nil }
            // kosmos#7918 (pjNeedsNotice, #7916): a held question says held.
            let words = (reason == "question" && m.stateHeld ? needsWhy["held"] : needsWhy[reason]) ?? needsWhy["other"]!
            // The engine's needsYouKey; built as it is when absent (a question carries its words).
            // (300 UTF-16 units, as the engine's slice; review 1: Characters would let an emoji-rich question run long.)
            let key = m.needsYouKey ?? (reason == "question" ? "question:" + utf16Prefix(m.because ?? "", 300) : reason)
            return NeedsRow(session: m.session, name: names[m.session] ?? m.name, why: words.why, act: words.act, key: key)
        }
        guard let first = rows.first else { return nil }
        return NeedsNotice(head: (rows.count == 1 ? first.name + " needs you" : "\(rows.count) agents need you") + " on this project.", rows: rows)
    }
    // Dismiss: the board's POST /api/project/<id>/needs-dismiss with {agent, reason}, and its two sentences after.
    static func needsDismissRequest(mac: URL, project: String, agent: String, reason: String) -> URLRequest? {
        guard isProjectId(project), isAgentSession(agent), !reason.isEmpty else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/needs-dismiss", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["agent": agent, "reason": reason])
        return r
    }
    // kosmos#7137: GET /api/federation/own-compare?project=<id>, the board's own read (fedOwnPaint). The phone uses only
    // whether this computer has a code for the project and whether it waits to be let in; the code itself is never shown.
    struct OwnCompare: Equatable {
        let hasCode: Bool
        let pending: Bool
    }
    static func ownCompareRequest(mac: URL, project: String) -> URLRequest? {
        // A project id is lowercase letters, digits, "-" and "_" only (isProjectId), so it needs no escaping in the query.
        guard isProjectId(project) else { return nil }
        var r = URLRequest(url: URL(string: "/api/federation/own-compare?project=\(project)", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }
    // The board's `o.code` is truthy: a non-empty string. `pending` counts only when exactly true.
    // Any JSON object is an answer, as the board's `typeof body === 'object'` (an array too: an answer with no code).
    static func parseOwnCompare(_ data: Data) -> OwnCompare? {
        guard let any = try? JSONSerialization.jsonObject(with: data) else { return nil }
        if any is [Any] { return OwnCompare(hasCode: false, pending: false) }
        guard let obj = any as? [String: Any] else { return nil }
        let code = (obj["code"] as? String) ?? ""
        return OwnCompare(hasCode: !code.isEmpty, pending: isTrue(obj["pending"]))
    }
    // The board's fedOwnLoad keep rule: an answer replaces what is kept; a failed read keeps the last answer through
    // two misses in a row and drops it at the third (the page can no longer say it is the code this computer shows).
    struct OwnCompareKept: Equatable {
        var compare: OwnCompare?
        var missed: Int
    }
    static func ownCompareAfter(_ prev: OwnCompareKept?, answer: OwnCompare?) -> OwnCompareKept {
        if let answer { return OwnCompareKept(compare: answer, missed: 0) }
        let missed = (prev?.missed ?? 0) + 1
        return OwnCompareKept(compare: missed < 3 ? prev?.compare : nil, missed: missed)
    }
    // The board's fedOwnTick pace: never while a read is in flight (FED_OWN_ASKING), and again once the last read
    // finished, answered or missed, more than `every` ago (FED_OWN.at, FED_OWN_REFRESH_MS). The first ask is at once.
    struct OwnAsk: Equatable {
        var inFlight = false
        var doneAt: Date? = nil
    }
    static func ownShouldAsk(_ s: OwnAsk?, now: Date, every: TimeInterval) -> Bool {
        guard let s else { return true }
        if s.inFlight { return false }
        guard let done = s.doneAt else { return true }
        // A clock set back since the last read (a negative gap) is due too, so misses still count up and a stale line
        // still drops (review 4; the board's own Date.now() check would wait instead).
        let gap = now.timeIntervalSince(done)
        return gap > every || gap < 0
    }
    // The board's #pj-fed-own-phone sentences, said from the phone: the board's "this computer" is the person's
    // computer here, and the phone has no Members code section of its own (its room's Members button opens the board), so
    // the code is said to be on your computer's board, as the phone's other lines name it.
    static let ownSealedLine = "This room is sealed on your computer. The code to compare is on your computer's board, under Members."
    static let ownWaitingLine = "Your computer is waiting to be let in. The code to compare is on your computer's board, under Members."
    // Shown as the board's: the shared-room UI is shown, and this computer has a code for the open project.
    static func ownSealLine(_ c: OwnCompare?, fedShown: Bool) -> String? {
        guard fedShown, let c, c.hasCode else { return nil }
        return c.pending ? ownWaitingLine : ownSealedLine
    }

    // JavaScript's slice(0, n) on UTF-16 units, never splitting a surrogate pair.
    static func utf16Prefix(_ s: String, _ n: Int) -> String {
        var units = Array(s.utf16.prefix(n))
        if let last = units.last, UTF16.isLeadSurrogate(last) { units.removeLast() }
        return String(decoding: units, as: UTF16.self)
    }
    // Which sentence an answer to a dismiss earns: taken (2xx), or not; nil never (every answer says one).
    static func needsDismissSaid(status: Int?) -> String? {
        guard let status, (200...299).contains(status) else { return needsDismissFailed }
        return needsDismissed
    }
    static let needsDismissed = "Dismissed. It comes back if something changes."
    static let needsDismissFailed = "Kosmos could not dismiss that. Try again in a moment."

    /// kosmos#10542: the empty Members line, the board's pjNoAgentsLine (#10536). On a project joined from another account
    /// it is about this person's own agents, since the owner's agents are on it but not shown here.
    static func noAgentsLine(_ p: ProjectRow) -> String {
        p.joinedFromOutside ? "None of your agents are on this project yet." : "No agents on this project yet."
    }

    /// kosmos#10542 review 1: the empty room's line, the board's (#4649 pilot walk). A room shared with another computer
    /// has its agents there and posting here works, so it never says to add an agent before the room opens.
    static func emptyRoomLine(_ p: ProjectRow) -> String {
        if !p.members.isEmpty {
            return "Nothing here yet. Post below and everyone on this project receives it; use @name to hand someone a request."
        }
        return p.sharedRoom ? "Nothing here yet. Post below and it shows in this room on the other computer too, where its agents read it."
            : "Put an agent on this project and the room opens."
    }

    static func parseProjects(_ data: Data) -> ProjectList? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let raw = obj["projects"] as? [[String: Any]] else { return nil }
        let rows: [ProjectRow] = raw.compactMap { p in
            guard let id = p["id"] as? String, isProjectId(id), let name = p["name"] as? String, !name.isEmpty else { return nil }
            let s = p["summary"] as? [String: Any] ?? [:]
            let members: [ProjectMember] = (p["agents"] as? [Any] ?? []).compactMap { a in
                guard let a = a as? [String: Any], let session = a["sessionName"] as? String, !session.isEmpty else { return nil }
                return ProjectMember(session: session, name: (a["name"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? session,
                                     hasAvatar: isTrue(a["hasAvatar"]), provider: a["provider"] as? String,
                                     needsYouHere: (a["needsYouHere"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                                     needsYouKey: (a["needsYouKey"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                                     because: a["because"] as? String,
                                     roleHere: (a["roleHere"] as? String).flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 },
                                     stateHeld: isTrue(a["stateHeld"]))
            }
            let folder = p["folderState"] as? [String: Any]
            // The board's pjFolderLine: any state but readable (an absent one included) has a line, its own reason or
            // the board's sentence.
            let folderProblem: String? = (folder?["state"] as? String) == "readable" ? nil
                : ((folder?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "we cannot read this folder")
            return ProjectRow(id: id, name: name, description: p["description"] as? String ?? "",
                              unread: integer(p["unread"]), parent: (p["parent"] as? String).flatMap { $0.isEmpty ? nil : $0 },
                              archived: isTrue(p["archived"]), archivedAt: isoDate(p["archivedAt"] as? String),
                              paused: isTrue(p["paused"]), createdAt: isoDate(p["createdAt"] as? String), members: members,
                              folderProblem: folderProblem.flatMap { $0.isEmpty ? nil : $0 },
                              needsYou: integer(s["needsYou"]) ?? 0, needsYouQuestions: integer(s["needsYouQuestions"]) ?? 0,
                              heldForYou: integer(s["heldForYou"]) ?? 0, missedForYou: integer(s["missedForYou"]) ?? 0,
                              needsYouHeld: integer(s["needsYouHeld"]) ?? 0,
                              builtWaiting: integer(s["builtWaiting"]) ?? 0,
                              working: integer(s["working"]) ?? 0, restarting: integer(s["restarting"]) ?? 0,
                              quiet: ["mentions", "muted"].contains(p["notify"] as? String ?? ""),
                              notify: ["all", "mentions", "muted"].contains(p["notify"] as? String ?? "") ? (p["notify"] as! String) : "all",
                              pausedByPerson: isTrue(p["pausedByPerson"]),
                              // kosmos#10542: an object, as the board's withShared writes it; absent (or anything else) is own.
                              joinedFromOutside: p["shared"] is [String: Any],
                              sharedRoom: isTrue(p["sharedRoom"]))
        }
        return ProjectList(projects: rows, agentsUnreadable: isTrue(obj["agentsUnreadable"]))
    }

    enum ProjectWord: Equatable { case question, questionHeld, issue, missedRun, paused, working, restarting, builtWaiting }

    // The board's one status word (pjPillOf): Question (only agents' own questions, calm) > Issue > Question (a task
    // held for the person) > Missed run (kosmos#10153) > Paused > Working >
    // Restarting > Built but waiting (kosmos#9011) > none. None when nothing is running or the agents could not be read (#4730).
    // kosmos#7918 (pjPillOf, #7916): when every one of those questions is held until the person is back, Question held.
    static func projectWord(_ p: ProjectRow, agentsUnreadable: Bool) -> ProjectWord? {
        if !agentsUnreadable && p.needsYou > 0 && p.needsYouQuestions == p.needsYou && p.needsYouHeld == p.needsYou && p.heldForYou == 0 && p.missedForYou == 0 { return .questionHeld }   // #7916: not over a task held for you
        if !agentsUnreadable && p.needsYou > 0 && p.needsYouQuestions == p.needsYou { return .question }
        if !agentsUnreadable && p.needsYou > 0 { return .issue }
        // kosmos#7797: pjPillOf's hold for the person, a calm Question that needs no roster.
        if p.heldForYou > 0 { return .question }
        // kosmos#10153 (pjPillOf): a repeating task waits on the person for a missed run; calm, below a held task's Question.
        if p.missedForYou > 0 { return .missedRun }
        if p.paused && !p.archived { return .paused }
        if !agentsUnreadable && p.working > 0 { return .working }
        if !agentsUnreadable && p.restarting > 0 { return .restarting }
        // kosmos#9011 (pjPillOf): tasks built and waiting, last; it needs no roster, as the hold for the person.
        if p.builtWaiting > 0 { return .builtWaiting }
        return nil
    }

    static func projectWordText(_ w: ProjectWord) -> String {
        switch w {
        case .question: return "Question"
        case .questionHeld: return "Question held"
        case .missedRun: return "Missed run"
        case .issue: return "Issue"
        case .paused: return "Paused"
        case .working: return "Working"
        case .restarting: return "Restarting"
        case .builtWaiting: return "Built but waiting"
        }
    }

    // The unread bubble's words (the board's unreadBadge): none at 0 or unknown, "99+" past 99.
    static func unreadBubble(_ n: Int?) -> String? {
        guard let n, n > 0 else { return nil }
        return n > 99 ? "99+" : String(n)
    }

    enum ProjectSort: String, CaseIterable { case newest, oldest, az, za }
    static let projectSortDefault = ProjectSort.newest
    static func projectSortLabel(_ s: ProjectSort) -> String {
        switch s {
        case .newest: return "Newest first"
        case .oldest: return "Oldest first"
        case .az: return "Name A to Z"
        case .za: return "Name Z to A"
        }
    }

    // The board's sortProjects: by creation (an undated project after every dated one, in store order), or by name
    // ignoring case. Never by last update (#168: a list that reorders itself reads as the app losing a project).
    static func sortProjects(_ list: [ProjectRow], _ mode: ProjectSort) -> [ProjectRow] {
        let indexed = Array(list.enumerated())
        func byName(_ a: ProjectRow, _ b: ProjectRow) -> ComparisonResult {
            a.name.compare(b.name, options: [.caseInsensitive, .diacriticInsensitive], range: nil, locale: Locale.current)
        }
        return indexed.sorted { x, y in
            switch mode {
            case .az:
                let c = byName(x.element, y.element); return c == .orderedSame ? x.offset < y.offset : c == .orderedAscending
            case .za:
                let c = byName(y.element, x.element); return c == .orderedSame ? x.offset < y.offset : c == .orderedAscending
            case .newest, .oldest:
                switch (x.element.createdAt, y.element.createdAt) {
                case (nil, nil): return x.offset < y.offset
                case (nil, _): return false
                case (_, nil): return true
                case let (a?, b?):
                    if a == b { return x.offset < y.offset }
                    return mode == .newest ? a > b : a < b
                }
            }
        }.map { $0.element }
    }

    struct ProjectTreeRow: Equatable, Identifiable {
        let project: ProjectRow
        let depth: Int
        // kosmos#7269: the last of its parent's sub-projects, so its connector line stops at its elbow (the board's
        // .pj-lastkid, #5712). Always false at the top level, which draws no line.
        var lastKid = false
        // kosmos#7269: it has sub-projects shown right under it, so it starts their line below its first face.
        var hasKids = false
        // kosmos#7269: the levels (1 = under a top-level project) whose line runs on past this row to a later sibling of
        // one of its ancestors, so a deeper row carries that line through instead of breaking it.
        var through: [Int] = []
        var id: String { project.id }
    }

    // kosmos#7269 (Josh, 2026-10-26: "show the members as small avatar bubbles", "the first N, then +3"): how many faces a
    // project row draws and the "+N" after them. Up to `room` faces fit, so a crowd shows room - 1 faces and the rest as
    // "+N" (12 members: 9 faces, +3). 0 members: no faces, no "+".
    static func faceBubbles(_ count: Int, room: Int = 10) -> (faces: Int, more: Int) {
        let n = max(0, count)
        let fit = max(1, room)
        return n <= fit ? (n, 0) : (fit - 1, n - (fit - 1))
    }

    // The active projects as the board's tree (pjTreeRows): sorted, then each sub-project right after its parent, one
    // level deeper. A child whose parent is archived or gone sits at the top level; a cycle never repeats a row and never
    // hides one. Archived projects are left out here (they have their own folded list).
    static func projectTree(_ all: [ProjectRow], sort: ProjectSort) -> [ProjectTreeRow] {
        let active = sortProjects(all.filter { !$0.archived }, sort)
        let ids = Set(active.map { $0.id })
        var kids: [String: [ProjectRow]] = [:]
        for p in active { kids[(p.parent.flatMap { ids.contains($0) ? $0 : nil }) ?? "", default: []].append(p) }
        var out: [ProjectTreeRow] = []
        var seen = Set<String>()
        // `open`: the levels above this one whose line runs on (an ancestor at that level has a later sibling).
        func emit(_ parent: String, _ depth: Int, _ open: [Int]) {
            let under = (kids[parent] ?? []).filter { !seen.contains($0.id) }
            for (i, c) in under.enumerated() where !seen.contains(c.id) {
                seen.insert(c.id)
                let last = depth > 0 && i == under.count - 1
                out.append(ProjectTreeRow(project: c, depth: depth, lastKid: last, through: open))
                let at = out.count - 1
                emit(c.id, depth + 1, depth > 0 && !last ? open + [depth] : open)
                out[at].hasKids = out.count > at + 1 && out[at + 1].depth == depth + 1
            }
        }
        emit("", 0, [])
        for p in active where !seen.contains(p.id) {   // a cycle kept it out of the walk: still shown, at the top
            seen.insert(p.id)
            out.append(ProjectTreeRow(project: p, depth: 0))
        }
        return out
    }

    static func archivedProjects(_ all: [ProjectRow]) -> [ProjectRow] { all.filter { $0.archived } }

    static func projectsRequest(mac: URL) -> URLRequest? {
        var r = URLRequest(url: URL(string: "/api/projects", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
}

// MARK: Posting to a room (POST /api/project/<id>/room; the board's pjPostSend)

extension Board {
    // The board refuses empty posts and ones over its limit (the composer's maxlength, 10000).
    // A post that cannot be sent at all, answered before any request: words over the board box's limit (its maxlength,
    // 10,000), or no connection to the computer. nil when it can be sent.
    static let roomPostMax = 10000
    static func roomPostRefusedBeforeSending(text: String, connected: Bool) -> RoomPostResult? {
        if text.trimmingCharacters(in: .whitespacesAndNewlines).count > roomPostMax {
            return .refused("That is longer than a post can be (10,000 characters). Shorten it and post again.")
        }
        if !connected { return .refused("We cannot reach your computer right now, so nothing was posted.") }
        return nil
    }

    // kosmos#7101: a reply's header, as the board's .msg-replyto: VoiceOver's words for the action that goes to the post
    // it answers, and how long that post flashes (msg-flash, 1800 ms).
    static let replyJumpAction = "Go to the message this answers"
    // What a reply's header quotes of the post it answers (the board's pjReplyGist, through the chat's ports): its first
    // line cut to 80 (replyWords), with an agent's own leading "Name:" dropped, since the header names the sender beside
    // it (#4873; never for the person's post or an outside one, as the board's guard); for a post of files alone, its
    // first file's name; otherwise "a message" (review 3).
    static func replyGist(_ row: RoomRow, shownName: String) -> String {
        let raw = row.kind == .post && !row.byPerson ? dropSelfName(row.text, names: [shownName, row.from ?? ""]) : row.text
        let words = replyWords(raw)
        if !words.isEmpty { return words }
        if let f = row.attachments.first { return f.name.isEmpty ? "a file" : f.name }
        return "a message"
    }
    // The flash's colour, the board's --gold-deep (pinned in the room suite).
    static let replyFlashHex: UInt32 = 0xb88920
    // The header's words for VoiceOver, the board's .msg-replyto aria-label.
    static func replyJumpLabel(who: String, gist: String) -> String { who + ": " + gist + ", the message this answers. Go to it" }
    static let replyJumpFlash: TimeInterval = 1.8

    // kosmos#7093: where a room's waiting files are kept in BoardClient.attached: a key no agent's name can be (a session
    // name has no colon), so a room and an agent never share one.
    static func roomAttachKey(_ project: String) -> String { "room:" + project }
    // The bytes of one file for a project's room (the board's ATTACH_ROOM): PUT /api/project/<id>/attachment.
    static func roomUploadRequest(mac: URL, project: String, name: String, type: String) -> URLRequest? {
        guard isProjectId(project) else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/attachment", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "PUT"
        return uploadHeaders(r, name: name, type: type)
    }

    // kosmos#9424: one of the other answered posts, as VoiceOver reads it in the post, and the action that goes to it.
    // Functions, not expressions in the view: CI's compiler could not type-check the joined words there in time.
    static func alsoJumpLabel(who: String, gist: String) -> String { "\(who): \(gist), also answered here" }
    static func alsoJumpAction(who: String, byPerson: Bool, gist: String) -> String {
        let whose: String = byPerson ? "your post" : "\(who)'s post"
        return "Go to \(whose): \(gist), also answered here"
    }

    /* kosmos#9424: the words under a combined reply's first header, as the page's (web/index.html, msg-alsoans):
       "Also answers:" when at least one of the others is loaded here (each then drawn as its own jump), "Also answers"
       with no colon when none is, and the ones not loaded counted ("and 2 more not shown here", or "2 more ..." alone). */
    static func alsoAnswersWords(loaded: Int, away: Int) -> (label: String, away: String?)? {
        guard loaded + away > 0 else { return nil }
        let label = loaded > 0 ? "Also answers:" : "Also answers"
        guard away > 0 else { return (label, nil) }
        let and: String = loaded > 0 ? "and " : ""
        return (label, "\(and)\(away) more not shown here")
    }

    /* kosmos#11180: the room JSON's corrects / replacedBy, as the page reads them: a message id (m + digits), never the
       post's own id; anything else is no mark at all. */
    static func correctionId(_ v: Any?, own: String) -> String? {
        guard let s = v as? String, s.range(of: "^m[0-9]+\\z", options: .regularExpression) != nil, s != own else { return nil }
        return s
    }

    /* kosmos#11180: the page's words for a corrected post (web/index.html, kosmos#11171). The earlier post reads
       "Replaced by a later message" above its own words, which stay; the later one reads "Corrects:" with the earlier
       post's gist when that post is loaded here, "Corrects an earlier message" when it is not. VoiceOver hears the
       page's aria-labels; each jump is also an action on the post. */
    static let replacedWords = "Replaced by a later message"
    static let replacedJumpLabel = "Replaced by a later message. Go to it"
    static let replacedJumpAction = "Go to the later message"
    static func correctsWords(loaded: Bool) -> String { loaded ? "Corrects:" : "Corrects an earlier message" }
    static func correctsJumpLabel(gist: String) -> String { "\(gist), the earlier message this corrects. Go to it" }
    static let correctsJumpAction = "Go to the message this corrects"

    /* kosmos#9424: the room JSON's alsoAnswers, as the page reads it: message ids (m + digits) only, each once, never the
       post the reply quotes (replyTo), in the board's order. Anything else in the list is dropped. */
    static func alsoAnswers(_ v: Any?, replyTo: String?) -> [String] {
        guard let list = v as? [Any] else { return [] }
        var out: [String] = []
        for x in list {
            guard let s = x as? String, s.range(of: "^m[0-9]+\\z", options: .regularExpression) != nil, s != replyTo, !out.contains(s) else { continue }
            out.append(s)
        }
        return out
    }

    static func roomPostRequest(mac: URL, project: String, text: String, replyTo: String? = nil, attachments: [String] = [],
                                captions: [String: String] = [:]) -> URLRequest? {
        let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard isProjectId(project), !said.isEmpty, said.count <= roomPostMax, attachments.count <= maxFiles,
              attachments.allSatisfy(isAttachmentId) else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/room", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: [String: Any] = ["text": said]
        if let replyTo, !replyTo.isEmpty { body["reply_to"] = replyTo }
        if !attachments.isEmpty { body["attachments"] = attachments }
        // kosmos#10470: as a direct message's (Board.sendRequest).
        let written = captions.filter { attachments.contains($0.key) && !$0.value.isEmpty }
        if !written.isEmpty { body["captions"] = written }
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return r
    }
    // kosmos#7093 review 2: after the answer to a post that carried files (they left the chips at the press). Kept, or
    // not confirmed but already shown kept by a read while it was in the air: they went. Refused, or not confirmed
    // with nothing showing it: they come back to the chips with the words.
    enum RoomFilesAfter: Equatable { case stayOff, comeBack }
    static func roomFilesAfter(_ result: RoomPostResult, settledByRead: Bool) -> RoomFilesAfter {
        switch result {
        case .posted: return .stayOff
        case .unsure: return settledByRead ? .stayOff : .comeBack
        case .refused: return .comeBack
        }
    }
    // What counts toward the ten a post carries: waiting, on their way, and the files of this room's posts still in the
    // air, which come back if refused (review 2: without them, a refused post could leave thirteen).
    static func roomFilesCounted(waiting: Int, uploading: Int, inAir: [[Attached]]) -> Int {
        waiting + uploading + inAir.reduce(0) { $0 + $1.count }
    }

    // A post of files alone carries their names as its words (the board's pjPostSend: "Say something first." is only
    // for a box with neither), after the @name a Reply put there when that is all the box holds.
    static func roomPostWords(_ draft: String, files: [Attached], replyMention: String?) -> String {
        let said = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let onlyMention = isOnlyMention(draft, mention: replyMention)
        guard !files.isEmpty, said.isEmpty || onlyMention else { return draft }
        return (onlyMention ? (replyMention ?? "") : "") + files.map(\.name).joined(separator: ", ")
    }

    enum RoomPostResult: Equatable {
        // Kept. `note` is the computer's sentence when an @word named two agents (it reached neither as a request).
        case posted(note: String?)
        // Not kept: the computer's own sentence. The words go back in the box.
        case refused(String)
        // It may have gone: no answer, or a server error with no sentence of its own. Never said to have failed.
        case unsure
    }

    static let roomUnsureLine = "We could not tell whether that was posted. Check the room before posting it again."

    // kosmos#10858: the board's pjJoinNames ("A", "A and B", "A, B and C").
    static func joinNames(_ list: [String]) -> String {
        guard list.count > 1 else { return list.joined() }
        return list.dropLast().joined(separator: ", ") + " and " + list.last!
    }

    // kosmos#11470: under the person's own post, the agents Kosmos held it for and could not give it to within a day, in
    // the board's words (pjWaitingTag). Drawn from the room's own read on every read, so it survives a relaunch and the
    // next post; nil when it reached everyone it was held for. Names as shown (parseRoom maps them).
    static func roomMissedLine(_ missed: [String]) -> String? {
        missed.isEmpty ? nil : "This did not reach " + joinNames(missed) + " within a day. Post it again if it still matters."
    }

    // The board's reading of a post's answer (pjPostSend): no answer or a 5xx with no sentence is unsure; a refusal
    // (an error status, or delivery.state could_not) carries the computer's own words; anything else was kept.
    // kosmos#10063: a yes that says nothing of delivery (no delivery.state, no error) is unsure too. The computer may
    // have kept the post, and "Not posted" claimed what is not known. Unsure says "Not confirmed", and the next read
    // of the room looks for the post (settledPosts); the words are still back in the box until that read settles it.
    static func roomPostResult(status: Int, body: Data?) -> RoomPostResult {
        if status == 0 { return .unsure }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let error = (obj?["error"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let d = obj?["delivery"] as? [String: Any]
        let state = d?["state"] as? String
        if !(200...299).contains(status) || state == nil {
            if (status >= 500 || (200...299).contains(status)) && error == nil { return .unsure }
            return .refused(sentence(error ?? "we could not post that"))
        }
        if state == "could_not" { return .refused(sentence((d?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "we could not post that")) }
        // kosmos#10858: as the board's pjPostSend: an older Mac's held sentence (noteIsHeld, #10782) is not shown, and the
        // page's own wording (pageNote) is preferred when the computer sends one.
        guard let ambiguous = d?["ambiguousNote"] as? String, d?["noteIsHeld"] as? Bool != true else { return .posted(note: nil) }
        let said = (d?["pageNote"] as? String) ?? ambiguous
        return .posted(note: said.isEmpty ? nil : said)
    }

    // What a post that did not go says under its bubble, in the board's words (the longer roomUnsureLine goes under the
    // box, as the board writes both).
    static func roomPostLine(_ r: RoomPostResult) -> String? {
        switch r {
        case .posted: return nil
        case .refused(let why): return "Not posted. " + why
        case .unsure: return "Not confirmed. We could not tell whether it was posted."
        }
    }
}

// kosmos#10515: the name an outside row is shown under, and the line that says when it is the owner's label, as the
// board's xWho (web/index.html). The label stands in for a person who gave no name or posts as the joining side's
// fallback, never for an agent; otherwise it goes on the line beside the name.
extension Board {
    static let joinedFallback = "someone who joined"
    static func externalWho(_ row: RoomRow, fallback: String? = nil) -> (who: String, line: String) {
        let label = row.invitedAs ?? ""
        let own = (row.from ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let standIn = !label.isEmpty && !row.externalAgent && (own.isEmpty || own == joinedFallback)
        let who = standIn ? label : (own.isEmpty ? (fallback.flatMap { $0.isEmpty ? nil : $0 } ?? "Someone outside") : own)
        let line = label.isEmpty ? "" : standIn ? "the name you gave them"
            : (row.externalAgent ? "on the Kosmos you invited as " + label : "invited as " + label)
        return (who, line)
    }
    // The block toast's name, as the board's: the name the dialog showed, with its own lower-case stand-ins sentence-cased.
    static func blockedToastName(_ who: String) -> String {
        who == "this person" ? "This person" : who == joinedFallback ? "Someone who joined" : who
    }
}

// kosmos#7096: the room's search, as the board's pjRoomFilterRows (web/index.html). It filters the rows already loaded,
// before refusals fold (roomItems), as the board filters before its own fold. A row stays when the words, trimmed and in
// any case, are in who wrote it or in what it says. Who: the person's post is "you"; an agent's post and a refusal are
// their writer's name as the board's pjNameOf gives it, else the id; an outside message is externalWriter's (below);
// any other Kosmos line (a note, a valve band) has none. What it says:
// a refusal is what it tried and why, not the sentence drawn for it; any other row its text (a valve band's text is
// already its reason).
extension Board {
    static func roomFilter(_ rows: [RoomRow], name: (String) -> String?, query: String) -> [RoomRow] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if needle.isEmpty { return rows }
        return rows.filter { r in
            let writer: String? = r.refusal.map { $0.who ?? $0.key ?? "" }
                ?? (r.kind == .kosmos ? nil : r.byPerson ? "you" : r.kind == .external ? externalWriter(r, name: name)
                    : r.from.map { name($0) ?? $0 })
            let words = r.refusal.map { ($0.doing.map { $0 + " " } ?? "") + ($0.because ?? "") } ?? r.text
            return (writer ?? "").lowercased().contains(needle) || words.lowercased().contains(needle)
        }
    }
    // kosmos#10515: an outside row is found by the name it shows and by the owner's label, never by the words of the
    // line that explains the label (the board's external arm of pjRoomFilterRows). A name the sender gave still goes
    // through `name`, as the board's pjNameOf.
    private static func externalWriter(_ r: RoomRow, name: (String) -> String?) -> String {
        let label = r.invitedAs ?? ""
        let who = externalWho(r).who
        let own = (r.from ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let shown = !label.isEmpty && who == label && own != label ? label
            : (r.from.flatMap { f in name(f).flatMap { $0.isEmpty ? nil : $0 } ?? f } ?? "")
        return shown + (label.isEmpty ? "" : " " + label)
    }
}

extension Board {
    // kosmos#7096: the board's line when a reply's original is hidden by the search (PJ_HIDDEN_BY_SEARCH).
    static let roomHiddenBySearch = "That message is hidden by your search."

    // Whether a reply's jump to `id` is to a post the search hides: searching, the room holds it, and it is not among
    // the kept rows (the board's PJ_ROOM_POSTS.has(id) on a row the filter left out).
    static func roomJumpHidden(_ id: String, shown: [RoomRow], all: [RoomRow], searching: Bool) -> Bool {
        searching && !shown.contains { $0.id == id } && all.contains { $0.id == id }
    }

    // kosmos#7096: the board's line for a read that could not read all of a room (paintRoom on ok false).
    static let roomPartialLine = "We could not read some of this room just now; what is below may be missing recent posts."

    // The rooms whose rows on screen came from a read that could not read all of the room. Each read that lands sets
    // or clears its room (`partial`: the read's ok false, RoomPage.unread). A read that fails never gets here (RoomStore
    // returns first), so the flag stays with the rows still on screen, the last landed read's.
    static func partialRooms(_ rooms: Set<String>, project: String, partial: Bool) -> Set<String> {
        var next = rooms
        if partial { next.insert(project) } else { next.remove(project) }
        return next
    }
}

// kosmos#7489 (Josh 10-28 09:41, build 11): + on Projects loaded the board's web page over Kosmos+, which took over a
// minute behind a blank screen. A native form opens at once (as New task, #7078) and sends one request on Create:
// POST /api/projects, the route the board's own Create project button uses. Name is enough (the board's own rule:
// "a name is enough to start"); the description is optional. The words are the board's (web/index.html, #pj-add-).
enum NewProject {
    // fromTeam (kosmos#11189): the marketplace team the project is made for, by its key, so the board gives the project
    // that team's icon and colour (#11188). Only the team step sets it; a board before #11188 does not read it.
    struct Draft: Equatable { var name = ""; var description = ""; var fromTeam: String? = nil }

    static func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }
    static func canCreate(_ d: Draft) -> Bool { !trimmed(d.name).isEmpty }

    static func body(_ d: Draft) -> [String: Any] {
        var b: [String: Any] = ["name": trimmed(d.name)]
        let desc = trimmed(d.description)
        if !desc.isEmpty { b["description"] = desc }
        if let team = d.fromTeam, !team.isEmpty { b["fromTeam"] = team }
        return b
    }

    // The route reads whether the person's screen asked (isViaScreen); every request BoardClient sends carries that
    // (#7075), so nothing is added here.
    static func request(mac: URL, draft d: Draft) -> URLRequest? {
        guard canCreate(d), let data = try? JSONSerialization.data(withJSONObject: body(d)) else { return nil }
        var r = URLRequest(url: URL(string: "/api/projects", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = data
        return r
    }

    enum Result: Equatable {
        case made(id: String)
        case refused(String)
        // kosmos#8791: Kosmos+ wants a fresh sign-in first (a 403 with code step_up_required), as NewAgent.Result.
        case signInAgain(String)
        // No answer came back (none at all, or a server error with no sentence of the Mac's), so it may have been made.
        case unknown
    }

    static let fallback = "We could not make that project."
    // The board's refusals are lower-case clauses ("give the Writer a name"): the desktop's tcSay capitalises them and ends
    // them with a full stop. kosmos#8837: here so this file stands alone; NewTeam.sentence is this function.
    static func sentence(_ s: String) -> String {
        let t = trimmed(s)
        guard let first = t.first else { return t }
        let up = first.uppercased() + t.dropFirst()
        return [".", "!", "?"].contains(String(up.last!)) ? up : up + "."
    }
    // kosmos#8837: the one step-up sentence; NewAgent.stepUpWords is this string. It lives here, not in NewAgentLogic.swift,
    // because run-newtask.sh, run-files.sh and run-taskpage.sh compile this file without that one (review 1).
    static let stepUpWords = "This needs a fresh sign-in first. Sign in again, and Kosmos tries it once more."
    static let unsureWords = "Kosmos could not tell whether that went through. Look in Projects before you try again."

    // Any 2xx with the new project's id is made; otherwise the Mac's own sentence; a server error with none, or no answer,
    // is unknown; nothing sent (no request built, or not connected) is certainly not made.
    static func result(sent: Bool, status: Int, body: Data?) -> Result {
        if !sent { return .refused(fallback) }
        if status == 0 { return .unknown }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if (200...299).contains(status) {
            if let id = obj?["id"] as? String, Board.isProjectId(id) { return .made(id: id) }
            return .unknown   // made, by its status, but with no id to open it by: say so rather than guess
        }
        let said = (obj?["error"] as? String).flatMap { trimmed($0).isEmpty ? nil : $0 }
        if status == 403, Board.isStepUpRequired(body) { return .signInAgain(said ?? stepUpWords) }
        // kosmos#8837: tidied as New Agent's and New Team's refusals are (a capital, one full stop).
        if let said { return .refused(sentence(said)) }
        return status >= 500 ? .unknown : .refused(fallback)
    }

    enum Words {
        static let title = "New project"
        static let name = "Name"
        static let nameExample = "Henderson lease"
        static let description = "Description"
        static let descriptionHint = "Up to 1000 characters."
        static let descriptionExample = "Renewing the Henderson lease before October."
        // kosmos#7489 (Mona, 10-28): "Create", on every size, so the title fits beside Cancel on the smallest phone.
        static let create = "Create"
    }
}


// MARK: kosmos#7838, the project's own page (ProjectInfoView.swift): its words and choices, here so they are tested.

extension Board {
    // kosmos#8956 (Mona Lisa 12-03): one screen, no About, Settings and Files segments. The row that opens the name and
    // purpose sheet, and the sheet's title: the only new words on the page.
    static let projectEditTextTitle = "Edit name and purpose"

    // A member's line under their name: what they said they do on THIS project, else their own role, else none.
    static func projectMemberLine(_ m: ProjectMember, agentRole: String?) -> String? {
        if let here = m.roleHere { return here }
        guard let r = agentRole?.trimmingCharacters(in: .whitespaces), !r.isEmpty else { return nil }
        return r
    }

    // What the project is for: its description, or the line that says there is none (never an empty section).
    static let projectNoDescription = "No description yet."
    static func projectAbout(_ p: ProjectRow) -> String {
        let d = p.description.trimmingCharacters(in: .whitespacesAndNewlines)
        return d.isEmpty ? projectNoDescription : d
    }
    // kosmos#8956: the general "Open on your computer's board" rows are gone; members and archiving are native, and the
    // one hand-off left (members from other computers) is labelled for itself (projectOutsideMembers).
}


// MARK: kosmos#7838 slice B: the project page's Settings, the board's project settings a person changes from a phone.
// One route, as the board's (PUT /api/project/<id>: name, description, notify, paused); words are the board's own
// (web/index.html pj-settings-view), word for word where the board has one.

extension Board {
    static let projectRenameSafe = "Renaming is safe. Agents stay on the project, and Kosmos tells them the new name."
    static let projectDescriptionLimit = "Up to 1000 characters."
    static let projectDescriptionWho = "For people reading Kosmos. Agents are not told when this changes, so anything they need belongs in a task or in their instructions."
    static let projectPauseWhat = "Kosmos stops nudging agents about its tasks and stops handing them out. Nothing else changes."
    // Review 1: the board's own paused line (pj-one-paused-hint), with "An agent paused it." when the person did not.
    static func projectPausedWhat(byPerson: Bool) -> String {
        (byPerson ? "" : "An agent paused it. ") + "Kosmos is not nudging agents about its tasks or handing them out. Resume it to bring them back."
    }
    // The board's notification choices (pjs-notify), in its order.
    static let projectNotifyLevels: [(key: String, label: String)] = [("all", "All"), ("mentions", "Mentions only"), ("muted", "Muted")]
    // Final review: what each level means, the board's own lines (PJ_NOTIFY_HINT), word for word.
    static func projectNotifyHint(_ level: String) -> String {
        switch level {
        case "mentions": return "Only what is addressed to you: an agent that needs you, a post that names you, and work waiting for your check. No new-message sound."
        case "muted": return "Nothing from this project: no sound and no phone notifications. Its unread count still shows, so nothing is lost."
        default: return "Everything from this project: phone notifications as you set them in Settings, and the new-message sound if it is on."
        }
    }
    // Final review: a cleared name is never sent, so the box says why Save went.
    static let projectNameNeeded = "A project needs a name."

    enum ProjectChange: Equatable {
        case text(name: String, description: String)
        case notify(String)
        case paused(Bool)
    }
    // The body the board's Save sends: only what changed, trimmed (the engine checks the rest and says why it refuses).
    static func projectChangeBody(_ c: ProjectChange, shownName: String, shownDescription: String) -> [String: Any]? {
        switch c {
        case .text(let name, let description):
            let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
            let d = description.trimmingCharacters(in: .whitespacesAndNewlines)
            var body: [String: Any] = [:]
            if !n.isEmpty && n != shownName { body["name"] = n }
            if d != shownDescription.trimmingCharacters(in: .whitespacesAndNewlines) { body["description"] = d }
            return body.isEmpty ? nil : body
        case .notify(let level):
            return projectNotifyLevels.contains { $0.key == level } ? ["notify": level] : nil
        case .paused(let on):
            return ["paused": on]
        }
    }
    static func projectChangeRequest(mac: URL, project: String, body: [String: Any]) -> URLRequest? {
        guard isProjectId(project), let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "PUT"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = data
        return r
    }
    // Saved, the board's own reason, or no answer. A 200 this build cannot read may still have saved: never "failed".
    // Review 1: a save carries the stored notify level and paused state from the board's answer (`project`), as the
    // board's pjNotifyChoose takes it, so the controls show what was stored even before the list is read again.
    enum ProjectSave: Equatable { case saved(notify: String?, paused: Bool?), refused(String), noAnswer }
    static func projectSaveResult(status: Int, body: Data?) -> ProjectSave {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if status == 200 {
            guard let obj else { return .refused("We could not tell whether that saved. Look again in a moment.") }
            let stored = obj["project"] as? [String: Any]
            let n = stored?["notify"] as? String
            return .saved(notify: n.flatMap { ["all", "mentions", "muted"].contains($0) ? $0 : nil }, paused: stored?["paused"] as? Bool)
        }
        if let e = obj?["error"] as? String, !e.isEmpty { return .refused(sentence(e)) }
        return status == 0 ? .noAnswer : .refused("We could not save that.")
    }
    static let projectNoAnswer = "We could not reach your computer, so it was not saved."
    static func projectSavedLine(_ c: ProjectChange) -> String {
        switch c {
        case .text: return "Saved."
        case .notify: return "Saved."
        case .paused(let on): return on ? "Paused." : "Resumed."
        }
    }

    // MARK: kosmos#8956: members and archiving, natively (the board's pj-one-archive and its member + and -).

    /* The board archives with the same PUT as every other project change: { archived: true }. Asked first on the
       phone, as the board's own button is one click from a hidden project. */
    static func projectArchiveBody() -> [String: Any] { ["archived": true] }
    static let projectArchiveTitle = "Archive project"
    static func projectArchiveAsk(_ name: String) -> String {
        "Archive \(name)? It leaves your projects list and stops counting. Everything stays, and you can restore it from Archived on your computer's board."   // review 2: the board's own archive hint
    }
    static let projectArchivedLine = "Archived."

    static let projectAddMemberTitle = "Add a member"
    static let projectRemoveMemberTitle = "Remove from this project"
    static func projectRemoveAsk(_ name: String) -> String {
        "Remove \(name) from this project? They stop being told about its room and tasks, and stay on your computer. You can add them back."   // the result lines say "them", the board "still on your computer"
    }
    /* Outside members (people and agents on other computers, #5287 federation) stay on the board for now. */
    static let projectOutsideMembers = "Members from other computers"
    /* What is still the board's, said where the hand-off is, so the phone never implies it can do the rest. */
    static let projectStillOnBoard = "Its webhooks, its folder and the rest of its settings are on your computer's board too."

    /* The agents that can be added: the person's own agents not on the project yet, in the agents list's order.
       Guide agents are left out, as the board's add list (not Guide, not on the project) leaves them out. */
    static func projectAddable(_ agents: [Agent], members: [ProjectMember]) -> [Agent] {
        let on = Set(members.map(\.session))
        // Review 5: and only agents the phone can send for (isAgentSession), so the sheet never offers one it then refuses.
        return agents.filter { !on.contains($0.session) && isAgentSession($0.session) && !$0.isGuide }
    }

    /* POST adds, DELETE removes (the board's addMemberToProject and dropMember). Review 3: adding is the room's own
       addMemberRequest, so the two paths send for the same sessions (isAgentSession) and never disagree. */
    static func projectMemberRequest(mac: URL, project: String, session: String, add: Bool) -> URLRequest? {
        add ? addMemberRequest(mac: mac, project: project, agent: session) : dropMemberRequest(mac: mac, project: project, agent: session)
    }
    // DELETE /api/project/<id>/agent/<session>, as the board's dropMember; the same checks as addMemberRequest.
    static func dropMemberRequest(mac: URL, project: String, agent: String) -> URLRequest? {
        guard isProjectId(project), isAgentSession(agent) else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/agent/\(agent)", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "DELETE"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }

    /* What a member change came to. Review 1: the board's `told` has three states (engine/projects.js TOLD): told, could_not
       (Kosmos could not update the agent's instructions, with why) and not_tried; each is said as the board says it. A 200
       this build cannot read is "cannot tell". Renet's rule (#8955): a 5xx with no JSON body may come from the relay after
       the computer acted, so it is "cannot tell", never a refusal; a 4xx or 5xx that says why is the board's own reason.
       Review 1: no answer to a request that was SENT is "cannot tell" too (the reply can be lost after the computer acted);
       only no computer at all (`notSent`, decided before sending) means nothing changed. */
    /* kosmos#10066: toldInSession is could_not for the instructions file while the board's line reached the agent's
       session (`said` placed): it knows now, and only a restart loses it. Said quietly, never as "may not know". */
    enum ProjectTold: Equatable { case told, couldNot(String?), notTried, toldInSession(String?) }
    enum ProjectMemberResult: Equatable { case done(ProjectTold), refused(String), cannotTell, notSent }
    static func projectMemberResult(status: Int, body: Data?) -> ProjectMemberResult {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if status == 200 {
            guard let obj else { return .cannotTell }
            let t = obj["told"] as? [String: Any]
            switch t?["state"] as? String {
            case "told": return .done(.told)
            case "could_not":
                let why = (t?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                let said = (obj["said"] as? [String: Any])?["state"] as? String
                return .done(said == "placed" ? .toldInSession(why) : .couldNot(why))
            default: return .done(.notTried)
            }
        }
        if status == 0 { return .cannotTell }
        if let e = obj?["error"] as? String, !e.isEmpty { return .refused(sentence(e)) }
        return status >= 500 ? .cannotTell : .refused("We could not change that project.")
    }
    /* The board's own words for a removal (dropMember); an add the board says nothing on, so its line says what is true. */
    /* kosmos#10066: the board's reason for an agent with no instructions file (engine/projects.js tellAgent), the one
       failed write that is a note rather than a problem: Kosmos will not create the file, and nothing needs fixing. */
    static func isNoInstructionsFile(_ why: String?) -> Bool { why == "it has no instructions file yet, and we will not create one" }
    static func projectMemberLine(_ r: ProjectMemberResult, add: Bool, name: String) -> String {
        switch r {
        case .done(let t):
            switch (add, t) {
            case (true, .told), (true, .notTried): return addedMemberLine(name)   // review 3: the room's own add line; the board says nothing more
            case (true, .toldInSession(let why)):
                // Review 2: only the missing file is a note. Any other reason is one the person can fix, so it is said.
                if isNoInstructionsFile(why) {
                    return "Added \(name) and told them in their session. Their instructions do not list this project, so they may not remember it after a restart."
                }
                return "Added \(name) and told them in their session, but we could not update their instructions." + (why.map { " " + sentence($0) } ?? "")
            case (true, .couldNot(let why)):
                return "Added \(name), but we could not update them, so they may not know about this project yet." + (why.map { " " + sentence($0) } ?? "")
            case (false, .couldNot(let why)), (false, .toldInSession(let why)):   // the file may still name it, told or not
                return "\(name) is off this project. We could not update them, so this project may still be named in what they were told." + (why.map { " " + sentence($0) } ?? "")
            case (false, _): return "\(name) is off this project and still on your computer."
            }
        case .refused(let why): return why
        case .cannotTell: return "We could not tell whether that changed. Look again in a moment."
        case .notSent: return projectNotConnected
        }
    }
    static let projectNotConnected = "Your computer is not connected, so nothing changed."
    /* Review 4: a session the phone will not send for (isAgentSession). Nothing was sent; the board can still do it. */
    static let projectMemberNotHere = "This member cannot be changed from the phone. Change it on your computer's board."

    /* Review 1: the archive reads its answer by the same rules as a member change, worded for itself. */
    enum ProjectArchiveResult: Equatable { case done, refused(String), cannotTell, notSent }
    static func projectArchiveResult(status: Int, body: Data?) -> ProjectArchiveResult {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if status == 200 { return obj == nil ? .cannotTell : .done }
        if status == 0 { return .cannotTell }
        if let e = obj?["error"] as? String, !e.isEmpty { return .refused(sentence(e)) }
        return status >= 500 ? .cannotTell : .refused("We could not change that project.")
    }
    static func projectArchiveLine(_ r: ProjectArchiveResult) -> String {
        switch r {
        case .done: return projectArchivedLine
        case .refused(let why): return why
        case .cannotTell: return "We could not tell whether that changed. Look again in a moment."
        case .notSent: return projectNotConnected
        }
    }
}

// #8625: posted by Settings when an Unblock was taken, so the rooms stop keeping that person's hidden messages out.
extension Notification.Name { static let kosmosUnblocked = Notification.Name("kosmos.unblocked") }
