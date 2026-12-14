import Foundation
import ImageIO
import UniformTypeIdentifiers

// kosmos#6487 (Josh, 2026-10-22 13:28: "use the agent avatar and put the actual text, like discord does"): what the
// Notification Service Extension asks the person's own computer when a notification arrives, and what it reads back.
// UIKit-free, so ios/LogicTests runs it on a Mac.
//
// A push carries who and what happened, never what was said (kosmos-relay coordinator/src/apns.rs `payload`: `kind`,
// `id`, `address`, `session`). The words stay on the computer: the extension asks it, at the address the push names,
// with the session the app already keeps for that computer (Board.SavedMacSession, the gate's cookie), for
// GET /api/phone/notice?id=<the push's id> (engine/phonenotice.js). No answer in time, and the notice shows as it came.
enum PhoneNotice {
    // The gate's session cookie (kosmos-relay crates/tunnel/src/gate.rs COOKIE_NAME), as Board.macCookieName.
    static let cookieName = "__Host-kosmos_tunnel_session"
    // Where the app keeps that session (SessionKeychain.macSession).
    static let keychainService = "io.kosmos.app.coordinator-session"
    static let keychainAccount = "mac-session"
    // The Info.plist key that names the keychain group the app and the extension share (KosmosNotice-Info.plist).
    static let sharedGroupKey = "KosmosSharedKeychainGroup"
    // A lock screen never needs more; an answer past this is refused rather than read.
    static let maxAnswerBytes = 16 * 1024
    static let maxPictureBytes = 1024 * 1024

    // The fields of Board.SavedMacSession this needs.
    struct Saved: Decodable {
        let address: String
        let cookie: String
    }

    // The words of one notification, as engine/phonenotice.js and server.js answer them.
    struct Words: Decodable, Equatable {
        let kind: String
        let session: String
        let agent: String
        let text: String
        let picture: String?
        // kosmos#7017 part 2: present only on a needs-you raised by Claude Code's permission prompt still on screen,
        // where the board itself would draw Allow and Deny (server.js phonePermissionNow).
        var permission: Permission? = nil
        // kosmos#7032: present only on a room post: the project it was posted in. The push does not carry it.
        var project: String? = nil

        init(kind: String, session: String, agent: String, text: String, picture: String?, permission: Permission? = nil,
             project: String? = nil) {
            self.kind = kind; self.session = session; self.agent = agent; self.text = text; self.picture = picture
            self.permission = permission; self.project = project
        }

        private enum CodingKeys: String, CodingKey { case kind, session, agent, text, picture, permission, project }

        // A permission this build cannot read (an older or newer computer) costs only the buttons, never the words.
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            kind = try c.decode(String.self, forKey: .kind)
            session = try c.decode(String.self, forKey: .session)
            agent = try c.decode(String.self, forKey: .agent)
            text = try c.decode(String.self, forKey: .text)
            picture = try c.decodeIfPresent(String.self, forKey: .picture)
            permission = (try? c.decodeIfPresent(Permission.self, forKey: .permission)) ?? nil
            project = (try? c.decodeIfPresent(String.self, forKey: .project)) ?? nil
        }
    }

    // One of the prompt's own options: its number is the key typed, its words are checked against the screen.
    struct Choice: Decodable, Equatable {
        let n: Int
        let label: String
    }

    // Allow and Deny for a permission prompt, and the question's identity a press names (the board's dmChoicePress body).
    struct Permission: Decodable, Equatable {
        let kind: String
        let allow: Choice
        let deny: Choice
        let asked: String
        // The request's fingerprint (chat.permissionRequestId): a press is sent only while the thread's card still has it.
        let request: String
        // What the request is, in the board card's words ("Wants to run a command: ..."), shown as the notice's body: a
        // person is never asked to allow something they cannot read.
        let shown: String
    }

    // A keychain group this build can hold: "<10-character team id>.<rest>". An unsigned build has no team, so its
    // group reads "io.kosmos.app.shared" and is not one.
    static func hasTeamPrefix(_ group: String) -> Bool {
        let parts = group.split(separator: ".", maxSplits: 1)
        guard parts.count == 2, parts[0].count == 10, !parts[1].isEmpty else { return false }
        return parts[0].unicodeScalars.allSatisfy { ("A"..."Z").contains($0) || ("0"..."9").contains($0) }
    }

    // Only the push ids the computer answers (engine/phonenotice.js parseId); any other notice is left as it came.
    // kosmos#7032: a room post's id (`post:<post id>`) too, so a room notice shows what was said.
    // kosmos#10251: and a sign-in about to end (`signin:<end date>:<session>`), so the notice names the date.
    static func isAskable(id: String) -> Bool {
        id.count <= 300 && (id.hasPrefix("report:") || id.hasPrefix("reply:") || id.hasPrefix("post:") || id.hasPrefix("signin:"))
    }

    // A host name and nothing else: the address goes into a URL's host, so no scheme, port, path or user part.
    static func isHostName(_ s: String) -> Bool {
        !s.isEmpty && s.count <= 253 && !s.hasPrefix(".") && !s.hasPrefix("-") && !s.contains("..")
            && s.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "." || $0 == "-" }
    }

    // The kept session, only when it is for the very computer this notice came from.
    static func saved(_ stored: String?, forAddress address: String) -> Saved? {
        guard let stored, let s = try? JSONDecoder().decode(Saved.self, from: Data(stored.utf8)),
              !s.cookie.isEmpty, s.address.lowercased() == address.lowercased(), isHostName(address.lowercased())
        else { return nil }
        return s
    }

    private static func request(host: String, path: String, query: [URLQueryItem]?, cookie: String) -> URLRequest? {
        var parts = URLComponents()
        parts.scheme = "https"
        parts.host = host
        parts.path = path
        parts.queryItems = query
        // A "+" is left as it is by URLComponents and read as a space by the board's URLSearchParams.
        parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        guard let url = parts.url else { return nil }
        var r = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        // The cookie goes by hand on this one request; the extension keeps no cookie jar of its own.
        r.httpShouldHandleCookies = false
        r.setValue("\(cookieName)=\(cookie)", forHTTPHeaderField: "Cookie")
        // kosmos#7075: the board's own, so Kosmos+ gives it the Mac's token (the app's Board.forMac; this extension
        // does not compile BoardLogic, so it says it here).
        r.setValue("same-origin", forHTTPHeaderField: "Sec-Fetch-Site")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }

    // The request for this notification's words, or nil when there is nothing to ask (not one of ours, no kept session
    // for that computer, or a malformed push).
    // kosmos#11088: `attempt` from 2 to 9 rides as `try=<n>`, and `missed` (missedQuery, for this same computer) as `missed=`,
    // so the board's log says which try answered and why earlier notices showed plain (engine/phonenotice.js).
    static func wordsRequest(userInfo: [AnyHashable: Any], stored: String?, attempt: Int = 1, missed: String? = nil) -> URLRequest? {
        guard let id = userInfo["id"] as? String, isAskable(id: id),
              let address = userInfo["address"] as? String,
              let s = saved(stored, forAddress: address)
        else { return nil }
        var query = [URLQueryItem(name: "id", value: id)]
        if attempt >= 2 && attempt <= 9 { query.append(URLQueryItem(name: "try", value: String(attempt))) }
        if let missed, !missed.isEmpty, missed.utf8.count <= missedQueryMax { query.append(URLQueryItem(name: "missed", value: missed)) }
        return request(host: address.lowercased(), path: "/api/phone/notice", query: query, cookie: s.cookie)
    }

    // kosmos#11088 (Josh 12-14: "They should show the actual message."): the extension asks again when a try gets no
    // answer at all (a transport error or a timeout) or a gateway error (worthRetrying); never after the computer's own
    // answer, since its 404 says it has no words. The words get `wordsBudget` seconds in all, so the picture keeps its time inside the 30 iOS gives.
    static let wordsBudget: TimeInterval = 18
    static let firstTry: TimeInterval = 10
    static let tryWaits: [TimeInterval] = [1, 2]
    static let shortestTry: TimeInterval = 2

    // After try `n` (from 1) got no answer, `elapsed` seconds into the words' budget: how long to wait, and how long the
    // next try may take; nil when there is no next try (all tried, or too little time left to be worth one).
    static func nextTry(after n: Int, elapsed: TimeInterval) -> (wait: TimeInterval, within: TimeInterval)? {
        guard n >= 1, n <= tryWaits.count, elapsed >= 0 else { return nil }
        let wait = tryWaits[n - 1]
        let left = wordsBudget - elapsed - wait
        guard left >= shortestTry else { return nil }
        return (wait, min(firstTry, left))
    }

    // kosmos#11088: a push the phone could not ask about, kept on the phone until the next ask to the SAME computer
    // carries it there: the push's id (the computer made it), why, a number when there is one (the URL error, or the
    // status), and that computer's address. Never words. An entry is never sent to another computer.
    struct Missed: Codable, Equatable {
        let id: String
        let why: String
        var code: Int? = nil
        let address: String
    }
    // The reasons, as engine/phonenotice.js MISSED_WHY reads them.
    enum MissedWhy: String, CaseIterable {
        case noSession = "no-session"            // no session kept on the phone (or it could not be read)
        case otherComputer = "other-computer"    // the kept session is for another computer
        case noAnswer = "no-answer"              // every try got no answer; the code is the last URL error
        case outOfTime = "out-of-time"           // iOS's time limit came before the words
        case tooBig = "too-big"                  // an answer past maxAnswerBytes
        case status = "status"                   // a status that is not the board's own (200 or 404); the code is it
        case unreadable = "unreadable"           // the board answered, and the answer could not be used
    }
    // Where the phone keeps them: the keychain group the app and the extension share, under its own account (never the
    // session's item).
    static let missedAccount = "notice-missed"
    static let missedKept = 5        // for each computer, so pushes from one cannot push out another's
    static let missedKeptAll = 20    // for all computers together
    static let missedStoredMax = 8 * 1024
    static let missedQueryMax = 4096

    // The newest missedKept for each computer, and missedKeptAll in all, oldest first.
    private static func missedTrimmed(_ list: [Missed]) -> [Missed] {
        var perComputer: [String: Int] = [:]
        var kept: [Missed] = []
        for m in list.reversed() where kept.count < missedKeptAll {
            let a = m.address.lowercased()
            guard perComputer[a, default: 0] < missedKept else { continue }
            perComputer[a, default: 0] += 1
            kept.append(m)
        }
        return kept.reversed()
    }

    static func missedList(_ stored: String?) -> [Missed] {
        guard let stored, stored.utf8.count <= missedStoredMax,
              let list = try? JSONDecoder().decode([Missed].self, from: Data(stored.utf8)) else { return [] }
        return missedTrimmed(list)
    }

    private static func missedStored(_ list: [Missed]) -> String? {
        var list = missedTrimmed(list)
        while !list.isEmpty {
            guard let data = try? JSONEncoder().encode(list), let text = String(data: data, encoding: .utf8) else { return nil }
            if text.utf8.count <= missedStoredMax { return text }
            list.removeFirst()
        }
        return nil
    }

    // The kept list with `m` added (newest last, one entry per id, missedTrimmed), as stored text. Only an id the
    // phone asks about is kept (no other is ever sent). `replacing: false` keeps an entry already there for that id, so
    // iOS's time limit, which can land just after a truer reason was kept, never overwrites it.
    static func missedAdding(_ m: Missed, to stored: String?, replacing: Bool = true) -> String? {
        let list = missedList(stored)
        guard isAskable(id: m.id), replacing || !list.contains(where: { $0.id == m.id }) else { return missedStored(list) }
        return missedStored(list.filter { $0.id != m.id } + [m])
    }

    // The kept list without the ids an answered ask carried; nil when nothing is left (the item is then removed).
    static func missedRemoving(ids: [String], from stored: String?) -> String? {
        missedStored(missedList(stored).filter { !ids.contains($0.id) })
    }

    // This computer's entries as `missed=` (a JSON array of { id, why, code }) and their ids, or nil when it has none.
    static func missedQuery(_ stored: String?, forAddress address: String) -> (value: String, ids: [String])? {
        let mine = missedList(stored).filter { $0.address.lowercased() == address.lowercased() && isAskable(id: $0.id) }
        guard !mine.isEmpty else { return nil }
        let sent: [[String: Any]] = mine.map { m in
            var d: [String: Any] = ["id": m.id, "why": m.why]
            if let c = m.code { d["code"] = c }
            return d
        }
        guard let data = try? JSONSerialization.data(withJSONObject: sent, options: [.sortedKeys]),
              let value = String(data: data, encoding: .utf8), value.utf8.count <= missedQueryMax else { return nil }
        return (value, mine.map(\.id))
    }

    // Why no request could be made for this push, or nil when one can be (or the push is not one the phone asks about).
    static func whyNoRequest(userInfo: [AnyHashable: Any], stored: String?) -> MissedWhy? {
        guard let id = userInfo["id"] as? String, isAskable(id: id), let address = userInfo["address"] as? String,
              isHostName(address.lowercased()) else { return nil }
        if saved(stored, forAddress: address) != nil { return nil }
        if let stored, let s = try? JSONDecoder().decode(Saved.self, from: Data(stored.utf8)), !s.cookie.isEmpty { return .otherComputer }
        return .noSession
    }

    // Whether the board says it read all `count` entries this ask carried (`missedRead` in its JSON answer). Only
    // then are they removed: a board from before kosmos#11088, anything else that answers, or a board that read
    // fewer leaves them kept.
    static func boardReadMissed(_ data: Data, count: Int) -> Bool {
        guard let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let n = o["missedRead"] as? Int
        else { return false }
        return n == count
    }

    // Whether an answer came from the board itself (it answers this route 200 or 404, always as JSON; a sign-in page on
    // the way is HTML). Only its answer is the board's word on the notice; boardReadMissed says whether the record can go.
    static func boardAnswered(status: Int, contentType: String?) -> Bool {
        (status == 200 || status == 404) && (contentType ?? "").lowercased().hasPrefix("application/json")
    }

    // A gateway's 502, 503 or 504 on the way to the computer (Kosmos+ while the computer's tunnel reconnects) is worth
    // another try, as no answer is. The board never answers this route with them.
    static func worthRetrying(status: Int, contentType: String?) -> Bool {
        [502, 503, 504].contains(status) && !boardAnswered(status: status, contentType: contentType)
    }

    // kosmos#9745: the app icon's number from the computer's answer, words or none (server.js /api/phone/notice: the Dock's
    // number, worked out when the phone asks; engine/phonenotice.js badgeOf). nil, so the icon stays as it is, for no
    // number (a computer too busy to count in time says none), a body too big, or anything that is not a whole number at
    // 0 or more. Read on a 200 and a 404 (a notice it has no words for still says the number); never on a redirect or an
    // error page.
    static func badge(status: Int, contentType: String?, data: Data) -> Int? {
        guard status == 200 || status == 404, (contentType ?? "").lowercased().hasPrefix("application/json"),
              data.count <= maxAnswerBytes,
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let n = obj["badge"] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID()
        else { return nil }
        let d = n.doubleValue
        guard d >= 0, d.isFinite, d == d.rounded() else { return nil }
        return Int(min(d, 99_999))   // review 2: a count past any icon's room is shown at the cap, never dropped
    }

    // The words, from a 200 JSON answer that names the same agent the push did; nil for anything else.
    static func words(status: Int, contentType: String?, data: Data, userInfo: [AnyHashable: Any]) -> Words? {
        guard status == 200, (contentType ?? "").lowercased().hasPrefix("application/json"), data.count <= maxAnswerBytes,
              let w = try? JSONDecoder().decode(Words.self, from: data),
              !w.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, !w.agent.isEmpty
        else { return nil }
        if let pushed = userInfo["session"] as? String, !pushed.isEmpty, pushed != w.session { return nil }
        return w
    }

    // kosmos#7345 (Josh 10-27): a notice the computer has no words for ("has work ready for you", a task marked built)
    // still shows its agent's picture: the board's own avatar route for the session the push names, on the same computer.
    // nil when the push names no session the app would accept (PushBridge.isAgentSession's rule), or for another computer.
    static func pictureOnlyRequest(userInfo: [AnyHashable: Any], stored: String?) -> URLRequest? {
        guard let session = userInfo["session"] as? String, isAgentSession(session),
              let address = userInfo["address"] as? String, let s = saved(stored, forAddress: address),
              var r = request(host: address.lowercased(), path: "/api/agent/\(session)/avatar", query: nil, cookie: s.cookie)
        else { return nil }
        r.setValue("image/*", forHTTPHeaderField: "Accept")
        return r
    }
    // The app's rule for an agent's session (PushBridgeLogic.swift isAgentSession): this extension does not compile it.
    static func isAgentSession(_ s: String) -> Bool {
        guard (1...64).contains(s.count), let first = s.unicodeScalars.first,
              ("a"..."z").contains(first) || ("0"..."9").contains(first) else { return false }
        return s.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" || $0 == "_" }
    }

    // kosmos#7345 (Josh 10-27): the Mac's "bubble pop" (web/index.html playBubblePop), rendered to a sound file in the app
    // (ios/tools/make-bubble-pop.js). A notice that came with a sound plays this one instead; a silent one stays silent.
    static let soundName = "bubble-pop.caf"

    // The request for the agent's picture: only the board's own avatar route, on the same computer.
    static func pictureRequest(_ w: Words, userInfo: [AnyHashable: Any], stored: String?) -> URLRequest? {
        guard let path = w.picture, path.hasPrefix("/api/agent/"), path.hasSuffix("/avatar"), !path.contains(".."),
              !path.contains("?"), !path.contains("#"),
              let address = userInfo["address"] as? String, let s = saved(stored, forAddress: address),
              var r = request(host: address.lowercased(), path: "/", query: nil, cookie: s.cookie),
              let url = URL(string: path, relativeTo: r.url)?.absoluteURL, url.host == address.lowercased()
        else { return nil }
        r.url = url
        r.setValue("image/*", forHTTPHeaderField: "Accept")
        return r
    }

    // kosmos#7017: the category that offers Reply, set once the words are in. Must match NotificationCategories.replyCategory
    // in the app (a different target); LogicTests checks the two are equal.
    static let replyCategory = "KOSMOS_REPLY"

    // Reply is offered only on an agent's direct reply (the computer's `reply` kind), never on a needs-you `report`.
    static func offersReply(_ w: Words) -> Bool { w.kind == "reply" }

    // kosmos#7017 part 2: the category that offers Allow and Deny, set once the words carry a usable permission. Must
    // match NotificationCategories.permissionCategory (LogicTests checks the two are equal). Not the coordinator's
    // AGENT_PERMISSION, which every permission push carries whether or not the computer could be asked.
    static let permissionCategory = "KOSMOS_PERMISSION"
    // Where the extension puts Allow and Deny on the notice, for the app to press with.
    static let permissionInfoKey = "kosmosPermission"

    // Allow and Deny only on a needs-you `report`, with two different keys, words a press can carry, and an identity.
    static func offeredPermission(_ w: Words) -> Permission? {
        guard w.kind == "report", let p = w.permission, p.allow.n != p.deny.n, (1...9).contains(p.allow.n), (1...9).contains(p.deny.n),
              !p.allow.label.isEmpty, !p.deny.label.isEmpty, !p.asked.isEmpty,
              p.request.count == 64, p.request.allSatisfy({ $0.isHexDigit }),
              !p.shown.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              p.allow.label.count <= 500, p.deny.label.count <= 500, p.asked.count <= 2000
        else { return nil }
        return p
    }

    // kosmos#7017 review 4: a push that arrives already carrying Allow and Deny (the category or the press data) did not
    // get them from this extension; they are cleared before anything else.
    static func carriesPermission(category: String, userInfo: [AnyHashable: Any]) -> Bool {
        category == permissionCategory || userInfo[permissionInfoKey] != nil
    }
    static func cleanedCategory(_ category: String) -> String { category == permissionCategory ? "" : category }
    // kosmos#7032: the key the app reads to open a room notification's room (PushBridge.roomToOpen). The extension
    // writes it from the computer's answer, because the push itself never names the project.
    static let roomInfoKey = "projectId"

    // The notice's userInfo with the room named, for a room post's words; unchanged for anything else. The app checks
    // the id's characters again before it uses it.
    static func withRoom(_ w: Words, userInfo: [AnyHashable: Any]) -> [AnyHashable: Any] {
        guard w.kind == "post", (userInfo["kind"] as? String) == "posted", let project = w.project, !project.isEmpty
        else { return userInfo }
        var out = userInfo
        out[roomInfoKey] = project
        return out
    }

    // The conversation a notice joins: an agent's direct thread by its session, a room post by its room (kosmos#7032),
    // so a room's posts never group into that agent's direct replies.
    static func conversation(_ w: Words) -> String {
        if w.kind == "post", let p = w.project, !p.isEmpty { return "room|" + p }
        return w.session
    }

    static func cleanedInfo(_ userInfo: [AnyHashable: Any]) -> [AnyHashable: Any] {
        var out = userInfo
        out[permissionInfoKey] = nil
        return out
    }

    // The permission as the notice's userInfo carries it (plist types only).
    static func permissionInfo(_ p: Permission) -> [String: Any] {
        ["allowN": p.allow.n, "allowLabel": p.allow.label, "denyN": p.deny.n, "denyLabel": p.deny.label, "asked": p.asked, "request": p.request]
    }

    // kosmos#6487: true needs Kosmos.entitlements to ask for Communication Notifications. False sends the picture as
    // the notice's attachment.
    static let messageStyleKey = "KosmosMessageStyle"

    // The file name ending iOS needs to show a picture as an attachment, from the picture's content type; nil for a
    // kind an attachment cannot show (it would fail the whole attachment).
    static func attachmentExtension(contentType: String?) -> String? {
        let type = (contentType ?? "").lowercased().split(separator: ";").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
        switch type {
        case "image/png": return "png"
        case "image/jpeg", "image/jpg": return "jpg"
        case "image/gif": return "gif"
        case "image/heic": return "heic"
        default: return nil
        }
    }

    // The largest side a notice's picture is drawn at. A lock screen shows it small, and the extension's memory is
    // small: a little file can still be a huge picture, which a full decode could not hold.
    static let pictureMaxPixels = 300

    // A picture iOS can show in a notice: as it came when it is a type iOS takes and no bigger than needed, otherwise
    // (a WebP picture, which the board accepts, or a large one) redrawn as a small PNG. Nil when it is not a picture.
    static func attachable(_ data: Data, contentType: String?) -> (Data, String)? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let w = props?[kCGImagePropertyPixelWidth] as? Int ?? 0
        let h = props?[kCGImagePropertyPixelHeight] as? Int ?? 0
        if let ext = attachmentExtension(contentType: contentType), w > 0, h > 0, max(w, h) <= pictureMaxPixels {
            return (data, ext)
        }
        let opts: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: pictureMaxPixels,
            kCGImageSourceCreateThumbnailWithTransform: true,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, opts as CFDictionary) else { return nil }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, image, nil)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return (out as Data, "png")
    }

    // A picture answer worth showing: a 200 image, not empty, not huge.
    static func pictureData(status: Int, contentType: String?, data: Data) -> Data? {
        guard status == 200, (contentType ?? "").lowercased().hasPrefix("image/"), !data.isEmpty, data.count <= maxPictureBytes
        else { return nil }
        return data
    }
}
