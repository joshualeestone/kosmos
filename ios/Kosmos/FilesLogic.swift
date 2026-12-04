import Foundation

// kosmos#7679 (Josh 10-31: "I feel like we need to add the files to the agents and projects"): an agent's and a project's
// Files on the phone, read from the board's own routes, so the phone and the board list the same files. The words are the
// board's (web/index.html paintAgentFilesAll, pjDocMeta, pjSize, the Documents view), checked by ios/LogicTests/files.
// Opening a file is the chat's: fetched through BoardClient.fetchFile and shown by filePreview (Quick Look, or WebFileView
// for a page or markup file), each with a share button.
extension Board {
    // Whose Files: an agent's (by session) or a project's (by id).
    enum FilesOwner: Hashable {
        case agent(String)
        case project(String)
    }

    // A file as the route lists it. `name` is its path inside the owner's Files (a subfolder's files carry it), and is
    // what the download route takes back.
    struct ListedFile: Equatable, Identifiable {
        let name: String
        let size: Int?
        let modified: Date?
        let changedBy: String?
        var id: String { name }
        // The last part, for a row inside a folder that the breadcrumbs already name.
        var shownName: String { name.split(separator: "/").last.map(String.init) ?? name }
    }
    struct ListedFolder: Equatable, Identifiable {
        let name: String
        // kosmos#8632: the browse route sends a folder's time too, so Newest first and Oldest first order folders as well.
        var modified: Date? = nil
        var id: String { name }
        var shownName: String { name.split(separator: "/").last.map(String.init) ?? name }
    }

    // One read of a folder (agent) or of the whole list (project). `missing`: the agent has no Files folder yet, which
    // the board shows as empty, never as a failure. `total` is every file the route counted, past any cap.
    struct FilesPage: Equatable {
        let dir: String
        let dirs: [ListedFolder]
        let files: [ListedFile]
        let missing: Bool
        let truncated: Bool
        let total: Int
    }
    enum FilesRead: Equatable { case page(FilesPage), refused(String), noAnswer }

    // The agent page's section shows the newest few, as the board's agent panel shows AGENT_FILES_SHOWN (10).
    static let filesShown = 10
    // The project list reads up to the route's own bound, as the board's Documents view does (limit=500).
    static let projectFilesCap = 500

    // The board's words (checked against web/index.html by ios/LogicTests/files), except filesCannotRead (the app's own
    // unread line, used on the Files screen), filesTooBig and filesMore, which the board has no need of.
    static let filesAgentEmpty = "This agent has no files yet."
    static let filesFolderEmpty = "This folder is empty."
    static let filesProjectEmpty = "Nothing here yet. Files you or your agents put in this project\u{2019}s folder show up here."
    static let filesDidNotOpen = "That file did not open."
    static let filesCannotRead = "We cannot read this right now."
    static let filesTitle = "Files"
    static let filesAll = "View All"
    static let filesAgentUnread = "We could not read this agent\u{2019}s files just now."
    // kosmos#7679 review 1: the board's Files screen 404 line (paintAgentFilesAll), with "your computer" where the board names its own
    // machine (the phone is not on it).
    static let filesAgentNoFolder = "This agent has no folder of its own on your computer, so there is no Files list."
    // Review 2: a file is read whole into memory to open it, so one past this is not fetched (a 3 GB recording would get
    // the app killed, or run for minutes over cellular). It stays in Files on the computer.
    static let filesMaxOpenBytes = 100 * 1024 * 1024
    // Review 3: where it is, by owner: an agent's Files folder, or the project's folder.
    static func filesTooBig(_ owner: FilesOwner) -> String { "This file is too big to open on the phone. " + filesStillThere(owner, "It is") }
    static func filesStillThere(_ owner: FilesOwner, _ lead: String) -> String {
        switch owner {
        case .agent: return lead + " in Files on your computer."
        case .project: return lead + " in the project\u{2019}s folder on your computer."
        }
    }
    static func filesTooBigToOpen(_ f: ListedFile) -> Bool { (f.size ?? 0) > filesMaxOpenBytes }

    // Review 1: a list cut short says so (the route stops at 500 project files, or 1000 entries in one agent folder), so
    // a missing file is never read as not there.
    static func filesMore(_ page: FilesPage, owner: FilesOwner) -> String? {
        guard page.truncated || page.total > page.files.count + page.dirs.count else { return nil }
        let shown = page.files.count + page.dirs.count
        // kosmos#8632: never "the first": the phone sorts only the rows it was sent (an agent's folder is cut before the
        // server sorts it), so no order shown is the first of the whole list.
        return "Showing \(shown), and the order covers only these. " + filesStillThere(owner, "The rest are")
    }

    // The read for a list. Agent: with no `dir`, the newest `limit` (the section); with one ("" is the top), that folder
    // (the browser). Project: its whole list, flat (the route recurses and has no browse); `dir` is not used.
    static func filesRequest(mac: URL, owner: FilesOwner, dir: String? = nil, limit: Int = filesShown) -> URLRequest? {
        let path: String
        var items: [URLQueryItem] = []
        switch owner {
        case .agent(let session):
            guard isAgentSession(session) else { return nil }
            if let dir {
                guard safeRelPath(dir, allowEmpty: true) else { return nil }
                path = "/api/agent/\(session)/files/browse"
                items = [URLQueryItem(name: "dir", value: dir)]
            } else {
                guard (1...500).contains(limit) else { return nil }
                path = "/api/agent/\(session)/files"
                items = [URLQueryItem(name: "limit", value: String(limit))]
            }
        case .project(let id):
            guard isProjectId(id) else { return nil }
            path = "/api/project/\(id)/documents"
            items = [URLQueryItem(name: "limit", value: String(projectFilesCap))]
        }
        var parts = URLComponents(url: URL(string: path, relativeTo: mac)!.absoluteURL, resolvingAgainstBaseURL: true)
        // Review 1: encoded as the download path is, never through queryItems, which leaves a + as it is, and the
        // server's URLSearchParams reads + as a space (a folder "C++ notes" was asked for as "C   notes").
        parts?.percentEncodedQuery = items.compactMap { item -> String? in
            guard let v = item.value?.addingPercentEncoding(withAllowedCharacters: queryValueAllowed) else { return nil }
            return item.name + "=" + v
        }.joined(separator: "&")
        guard let url = parts?.url else { return nil }
        var r = URLRequest(url: url)
        // Without it a signed-out gate answers 200 with its sign-in page (BoardLogic's statusRequest note).
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    // A path inside the owner's Files as the routes take it: relative, no empty, dot or dot-dot part, no backslash.
    static func safeRelPath(_ s: String, allowEmpty: Bool = false) -> Bool {
        if s.isEmpty { return allowEmpty }
        guard !s.hasPrefix("/"), !s.contains("\\"), !s.unicodeScalars.contains(where: { $0.value < 0x20 || $0.value == 0x7F }) else { return false }
        return s.split(separator: "/", omittingEmptySubsequences: false).allSatisfy { !$0.isEmpty && $0 != "." && $0 != ".." }
    }

    // The board path a listed file downloads from (the board's kplusDownload), for fetchFile; nil for a name the routes
    // would refuse anyway. The query is percent-encoded, so a name with & or # stays one name.
    static func filesDownloadPath(owner: FilesOwner, name: String) -> String? {
        guard safeRelPath(name) else { return nil }
        let base: String
        switch owner {
        case .agent(let s): guard isAgentSession(s) else { return nil }; base = "/api/agent/\(s)/files/download"
        case .project(let id): guard isProjectId(id) else { return nil }; base = "/api/project/\(id)/file-download"
        }
        // The board's encodeURIComponent, and the dot too: everything but letters, digits and -_!~*'() is encoded, so
        // & = + # ? and a slash inside a name all reach the route as part of the one name (URLComponents would leave
        // & = + alone), and a name like "notes..txt" is not refused by isBoardPath's ".." rule (the route decodes %2E).
        guard let value = name.addingPercentEncoding(withAllowedCharacters: queryValueAllowed) else { return nil }
        return base + "?name=" + value
    }
    private static let queryValueAllowed = CharacterSet(charactersIn:
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_!~*'()")

    // A listed file as the chat's attachment, so it opens through fetchFile and Quick Look exactly as a chat file does.
    // `id` names the folder it is saved in for Quick Look, so it is fresh per open (closed() removes that folder).
    static func filesAttachment(owner: FilesOwner, file: ListedFile, id: String) -> Attachment? {
        guard let url = filesDownloadPath(owner: owner, name: file.name), isBoardPath(url) else { return nil }
        return Attachment(id: id, name: file.shownName, type: "", size: file.size, kind: "file", url: url, preview: nil)
    }

    // The answer, read. A 200 that is not a list this build can read is "cannot read", never an empty folder.
    static func filesResult(status: Int, body: Data?) -> FilesRead {
        if status == 0 { return .noAnswer }
        if status == 401 || status == 403 { return .refused(phoneShutOut) }   // kosmos#7840: never the gate's words
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if status == 200, let obj, obj["ok"] as? Bool == true {
            let missing = obj["missing"] as? Bool == true
            guard let rawFiles = obj["files"] as? [Any] else { return .refused(filesCannotRead) }
            let files = rawFiles.compactMap { ($0 as? [String: Any]).flatMap(listedFile) }
            let dirs = (obj["dirs"] as? [Any] ?? []).compactMap { d -> ListedFolder? in
                guard let o = d as? [String: Any], let n = o["name"] as? String, safeRelPath(n) else { return nil }
                return ListedFolder(name: n, modified: modifiedTime(o))
            }
            let total = (obj["total"] as? Int) ?? files.count
            return .page(FilesPage(dir: obj["dir"] as? String ?? "", dirs: dirs, files: files, missing: missing,
                                   truncated: obj["truncated"] as? Bool == true, total: total))
        }
        // The agent routes say `because`; the project routes say `error`.
        if let why = (obj?["because"] as? String) ?? (obj?["error"] as? String), !why.isEmpty { return .refused(sentence(why)) }
        return .refused(filesCannotRead)
    }

    private static let isoWithMs: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f
    }()
    private static let isoPlain = ISO8601DateFormatter()
    private static func listedFile(_ o: [String: Any]) -> ListedFile? {
        guard let name = o["name"] as? String, safeRelPath(name) else { return nil }
        let size = (o["size"] as? NSNumber).flatMap { n -> Int? in n.doubleValue >= 0 ? n.intValue : nil }
        let by = (o["changedBy"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        return ListedFile(name: name, size: size, modified: modifiedTime(o), changedBy: by)
    }
    // The board sends toISOString() (milliseconds); a plain ISO time or epoch milliseconds are read too.
    private static func modifiedTime(_ o: [String: Any]) -> Date? {
        if let s = o["modified"] as? String { return isoWithMs.date(from: s) ?? isoPlain.date(from: s) }
        if let n = o["modified"] as? NSNumber { return Date(timeIntervalSince1970: n.doubleValue / 1000) }
        return nil
    }

    /* kosmos#8632 (Josh 11-17 08:53, on the board: "I can't find it because I can't sort by the date"; #8627 adds the
       board's four-way sort, this is the phone's): an agent's and a project's Files in one of four orders, the board's
       words, Newest first by default. Folders stay above files, each group in the chosen order. A to Z is the server's
       byName (engine/projects.js: localeCompare with numeric and base sensitivity, so case and accents are ignored and
       numbers go in number order). */
    enum FilesSort: String, CaseIterable { case newest, oldest, az, za }
    static let filesSortDefault = FilesSort.newest
    static func filesSortLabel(_ s: FilesSort) -> String {
        switch s {
        case .newest: return "Newest first"
        case .oldest: return "Oldest first"
        case .az: return "A to Z"
        case .za: return "Z to A"
        }
    }
    static func filesSort(saved: String) -> FilesSort { FilesSort(rawValue: saved) ?? filesSortDefault }
    // Remembered on this phone per screen: one for every agent's Files (all its folders too), one for every project's Files.
    static func filesSortKey(_ owner: FilesOwner) -> String {
        switch owner {
        case .agent: return "kosmos.filesSort.agent"
        case .project: return "kosmos.filesSort.project"
        }
    }
    /* The server's byName. Pinned to "en" because Node's localeCompare with no locale used en-US on the Mac it was
       measured on (29 names with case, accents, punctuation, numbers and ties: identical order; the phone's own locale
       and en_US_POSIX each differed). A board whose Mac runs another locale (Swedish puts Å after z) can differ there. */
    private static let byNameLocale = Locale(identifier: "en")
    static func filesByName(_ a: String, _ b: String) -> ComparisonResult {
        a.compare(b, options: [.caseInsensitive, .diacriticInsensitive, .numeric], range: nil, locale: byNameLocale)
    }
    /* One group in an order. By time: no time goes last whichever way, and a tie goes by name. A tie by name keeps the
       order it arrived in (the server's sort is stable), and Z to A turns only the names around, never that tie. */
    static func filesOrdered<T>(_ items: [T], by sort: FilesSort, name: (T) -> String, modified: (T) -> Date?) -> [T] {
        items.enumerated().sorted { x, y in
            let a = x.element, b = y.element
            if sort == .newest || sort == .oldest {
                switch (modified(a), modified(b)) {
                case let (ma?, mb?) where ma != mb: return sort == .newest ? ma > mb : ma < mb
                case (_?, nil): return true
                case (nil, _?): return false
                default: break
                }
            }
            let r = filesByName(name(a), name(b))
            if r == .orderedSame { return x.offset < y.offset }
            return sort == .za ? r == .orderedDescending : r == .orderedAscending
        }.map(\.element)
    }
    static func filesSorted(_ page: FilesPage, by sort: FilesSort) -> FilesPage {
        FilesPage(dir: page.dir,
                  dirs: filesOrdered(page.dirs, by: sort, name: \.name, modified: \.modified),
                  files: filesOrdered(page.files, by: sort, name: \.name, modified: \.modified),
                  missing: page.missing, truncated: page.truncated, total: page.total)
    }

    // kosmos#9847: the board's fileDay, the month as a word: "Dec 3" this year, "Dec 3, 2025" in another, so a date
    // never reads as 3 December in one country and 12 March in another. The phone's own calendar is used (an era year where
    // the phone is set to one), where the board's comparison is always Gregorian: rare, and left as it is.
    static func fileDay(_ d: Date, now: Date = Date(), calendar: Calendar = .current, locale: Locale = .current) -> String {
        var style = Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone).month(.abbreviated).day()
        if calendar.component(.year, from: d) != calendar.component(.year, from: now) { style = style.year() }
        return d.formatted(style)
    }

    // A row's small line, as the board's pjDocMeta: date, size, and the agent that changed it last when recorded. (No
    // fingerprint: the board's line carries none either since kosmos#9847; its file preview's bar does.)
    static func filesMeta(_ f: ListedFile, date: (Date) -> String) -> String {
        // kosmos#9847: the board's pjDocMeta order, the date first, then the size.
        var parts: [String] = []
        if let m = f.modified { parts.append(date(m)) }
        let size = sizeText(f.size)   // review 2: the one pjSize the app already has
        if !size.isEmpty { parts.append(size) }
        var line = parts.joined(separator: " \u{00B7} ")
        if let by = f.changedBy { line += (line.isEmpty ? "" : " \u{00B7} ") + "changed by " + by }
        return line
    }

    // Review 4: the agent page's section, from the board's paintAgentFiles (#3757, Josh 0.6.94: an agent with no files shows
    // no Files section at all). Hidden while it loads or with no files. A 404 (no folder of its own) differs from that
    // sidebar, which hides: it says so, as the board's Files screen (paintAgentFilesAll) does (kosmos#7679 review 1, now
    // that Files is a segment of its own). No answer is its own state (review 3);
    // a refusal says the route's reason, or the board's line; otherwise the rows, and View All (#3994: whenever there is
    // a file, even one).
    // noAnswer is its own state, shown as filesAgentUnread when there are no rows.
    // kosmos#7842: forNow is a refusal's line that a list already shown outlasts (filesSectionAfter keeps the rows).
    enum FilesSectionState: Equatable { case hidden, noAnswer, message(String), forNow(String), rows([ListedFile]) }
    /* kosmos#7842: whether a read keeps the list already shown, for the Files screen and the agent page's section alike:
       only a list replaces it. The base rule, for a refusal with no `passing` mark (an older board, whose listing
       refusals mix lasting reasons with passing ones and give nothing to tell them apart). A board since kosmos#7850
       marks each refusal the listing makes; filesLastingRefusal reads a lasting mark, which the two callers let replace
       the list. */
    static func filesKeepsShown(_ r: FilesRead) -> Bool {
        if case .page = r { return false }
        return true
    }
    /* kosmos#7850: a refusal the board marks as lasting (`passing: false`). A board since #7850 marks every refusal the
       LISTING itself makes, one way or the other, and the "Files is a link" refusal too (marked lasting); a refusal sent
       before the listing runs (a name it cannot read, the agent or project being gone) and every refusal from an older
       board carry no mark, and keep the list as filesKeepsShown always has (the owner being gone is handled by
       filesOwnerGone). */
    static func filesLastingRefusal(status: Int, body: Data?) -> Bool {
        guard status != 0 else { return false }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        guard let obj, obj["ok"] as? Bool == false, let passing = obj["passing"] as? Bool else { return false }
        return passing == false
    }
    /* A 404 carrying the board's own words (a `because` or `error`): on the reads where server.js sends a 404 only for
       "no agent" or "no project", it says the owner is gone. A 404 with no words (a proxy's page) says nothing. This
       trusts the board to send a 404 that way (server.js today); a route that 404s with words for another reason would
       read as the owner gone. */
    static func filesOwnerGone(status: Int, body: Data?) -> Bool {
        guard status == 404 else { return false }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        return [obj?["because"] as? String, obj?["error"] as? String].contains { !($0 ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }
    /* The Files screen: filesKeepsShown, except that the owner being gone replaces the list on a project's documents and
       at the top of an agent's browse, and a refusal the board marks lasting replaces it anywhere (kosmos#7850). Below
       the top a 404 is also a listing refusal (and the agent being removed while a subfolder is open is not told apart
       from one), so it keeps the list unless it is marked lasting. */
    static func filesScreenKeepsShown(_ r: FilesRead, status: Int, body: Data?, owner: FilesOwner, dir: String) -> Bool {
        if filesOwnerGone(status: status, body: body) {
            switch owner {
            case .project: return false
            case .agent: if dir.isEmpty { return false }
            }
        }
        if filesLastingRefusal(status: status, body: body) { return false }   // kosmos#7850
        return filesKeepsShown(r)
    }
    /* The agent page's section, the same rule in its own states: a list is rows (or hidden when empty); the owner being
       gone (the flat list sends a 404 only for "no agent") and a refusal marked lasting (kosmos#7850) are a message,
       which replaces rows; everything else is forNow or noAnswer, which keep them (filesSectionAfter). The Files screen's filesScreenKeepsShown is tested beside it. */
    static func filesSection(status: Int, body: Data?) -> FilesSectionState {
        if status == 401 || status == 403 { return .forNow(phoneShutOut) }   // kosmos#7840: never the gate's words
        if filesOwnerGone(status: status, body: body) { return .message(filesAgentNoFolder) }
        let read = filesResult(status: status, body: body)
        switch read {
        case .page(let p): return p.files.isEmpty ? .hidden : .rows(p.files)
        case .refused(let why):
            let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            let line = (obj?["because"] as? String).flatMap { $0.isEmpty ? nil : sentence($0) } ?? (why == filesCannotRead ? filesAgentUnread : why)
            // kosmos#7850: a refusal the board says is lasting replaces the rows; any other keeps them.
            return filesLastingRefusal(status: status, body: body) ? .message(line) : .forNow(line)
        case .noAnswer: return .noAnswer
        }
    }

    // kosmos#7679 review 2: what the agent page keeps after a refresh. An answer that never came keeps the rows it had (a
    // phone loses its connection far more than a desk page does), and so does a forNow (kosmos#7842); a new list, or
    // the agent having no folder, replaces them. `loaded`: whether `old` was read (an empty list shown as hidden is a
    // list too), as against the hidden it starts in.
    static func filesSectionAfter(_ old: FilesSectionState, _ new: FilesSectionState, loaded: Bool) -> FilesSectionState {
        let shownList: Bool
        switch old {
        case .rows: shownList = true
        case .hidden: shownList = loaded
        default: shownList = false
        }
        guard shownList else { return new }
        switch new {
        case .noAnswer, .forNow: return old
        default: return new
        }
    }

    // The empty line, as the board's: a folder inside, the agent's top, or the project's list.
    static func filesEmpty(owner: FilesOwner, dir: String) -> String {
        switch owner {
        case .project: return filesProjectEmpty
        case .agent: return dir.isEmpty ? filesAgentEmpty : filesFolderEmpty
        }
    }

    // Breadcrumbs for a folder: Files first, then each folder down to this one, each with the path it opens.
    static func filesCrumbs(_ dir: String) -> [(name: String, path: String)] {
        var out: [(name: String, path: String)] = [(filesTitle, "")]
        var at = ""
        for part in dir.split(separator: "/") {
            at = at.isEmpty ? String(part) : at + "/" + part
            out.append((String(part), at))
        }
        return out
    }
}
