import Foundation

// kosmos#11471 (Josh 12-18, "Let's build it" 12-19 10:39): New agent opens the marketplace, with a Teams | Single agents
// switch, as Mona Lisa's desktop does. Everything the store lays out comes from the board: the layout (its shelves, which
// teams have art, the one-word category names, the single agents' categories) from GET /api/market/layout, which serves
// web/market-layout.json, the desktop's own table; the teams and the single agents the catalogue offers from
// /api/teams/seeded?modules=1; the ready-made roles from /api/roles (NewAgent). Nothing is typed into the app, so the
// phone and the Mac show the same store.
enum Market {
    enum Side: String, CaseIterable, Identifiable { case teams, single; var id: String { rawValue } }

    enum Words {
        static let title = "New agent"
        static func side(_ s: Side) -> String { s == .teams ? "Teams" : "Single agents" }
        static let featured = "Featured"
        static let singleAgents = "Single agents"
        static let business = "Business"
        static let personal = "Personal"
        static let more = "More"
        static let other = "Other"
        static let seeAll = "See all"
        static let buildTeam = "Build my own team"
        static let buildAgent = "Build my own agent"
        static let buildSwarm = "Build a swarm"
        static let importAgent = "Import existing agent"
        static let add = "Add this agent"
        static let tryAgain = "Try again"
        static let empty = "Nothing here yet."
        static func agents(_ n: Int) -> String { n == 1 ? "1 agent" : "\(n) agents" }
        static let importTitle = "Import existing agent"
        static let importHint = "The agent files Kosmos found on your computer. Add one to set it up."
        static let importNone = "Kosmos found no agent files on your computer."
        static let noName = "An agent file with no name in it"
        static let addToKosmos = "Add to Kosmos"
        static let fileUnread = "Kosmos could not read this file from your computer. Try again."
        static let cannotImport = "That is not an agent file Kosmos can bring in."
        static let plus = "Comes with Kosmos+"          // the desktop's mk-tag, the same words
        static let scanMore = "There may be more than shown here."
        static let scanNoFolders = "Could not scan Documents, Downloads, or Desktop this time."
        static let scanFailed = "Kosmos could not look for agent files on your computer."
        static let cannotOpen = "Kosmos could not open the agent setup for this file. Try again."
        static let howItStarts = "How it starts"
        static let storeFailed = "Kosmos could not load the agent marketplace."
    }

    // MARK: the layout

    struct Shelf: Equatable, Identifiable {
        let id: String
        let kind: String           // heroes, pairs, threes, rows, top, modules (the desktop's MARKET_SHELVES kinds)
        let title: String?
        let note: String?
        let keys: [String]
        let group: String?         // a "top" shelf: the catalogue heading it lists
    }
    struct Art: Equatable { let dark: Bool; let icon: Bool }
    struct Look: Equatable { let icon: String; let colour: String }
    struct SingleCategory: Equatable, Identifiable {
        let name: String
        let personal: Bool
        let look: Look
        let groups: [String]       // the role sections it holds
        let modules: [String]      // the single agents of the catalogue it holds, first
        var id: String { name }
    }
    struct Layout: Equatable {
        let shelves: [Shelf]
        let art: [String: Art]
        let teamWords: [String: String]
        let singleCategories: [SingleCategory]
    }

    static func layoutRequest(mac: URL) -> URLRequest { fresh(URLRequest(url: URL(string: "/api/market/layout", relativeTo: mac)!.absoluteURL)) }
    static func settingRequest(mac: URL) -> URLRequest { fresh(URLRequest(url: URL(string: "/api/marketplace-setting", relativeTo: mac)!.absoluteURL)) }
    static func itemsRequest(mac: URL) -> URLRequest { fresh(URLRequest(url: URL(string: "/api/teams/seeded?modules=1", relativeTo: mac)!.absoluteURL)) }
    /// One piece of a team's art (hero, tile or icon), only for a key the layout names: nothing else is asked for.
    static func artRequest(mac: URL, key: String, piece: String, layout: Layout) -> URLRequest? {
        guard let a = layout.art[key], NewTeam.isKey(key), ["hero", "tile", "icon"].contains(piece), piece != "icon" || a.icon else { return nil }
        var r = URLRequest(url: URL(string: "/market-art/\(key)-\(piece).webp", relativeTo: mac)!.absoluteURL)
        r.setValue("image/webp", forHTTPHeaderField: "Accept")
        return r
    }
    /// A JSON read the phone always asks again for.
    private static func fresh(_ request: URLRequest) -> URLRequest {
        var r = request
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    /// The marketplace switch (GET /api/marketplace-setting): exactly JSON true is on; anything else, or no answer, is off.
    static func parseSetting(_ data: Data) -> Bool {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let on = obj["on"] as? NSNumber else { return false }
        return CFGetTypeID(on) == CFBooleanGetTypeID() && on.boolValue
    }

    static func parseLayout(_ data: Data) -> Layout? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        func str(_ v: Any?) -> String? { (v as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 } }
        let shelves = ((obj["shelves"] as? [[String: Any]]) ?? []).compactMap { s -> Shelf? in
            guard let id = str(s["id"]), let kind = str(s["kind"]) else { return nil }
            return Shelf(id: id, kind: kind, title: str(s["title"]), note: str(s["note"]),
                         keys: ((s["keys"] as? [Any]) ?? []).compactMap { $0 as? String }.filter(NewTeam.isKey), group: str(s["group"]))
        }
        var art: [String: Art] = [:]
        for (k, v) in (obj["art"] as? [String: Any]) ?? [:] {
            guard NewTeam.isKey(k), let a = v as? [String: Any] else { continue }
            art[k] = Art(dark: a["dark"] as? Bool ?? false, icon: a["icon"] as? Bool ?? false)
        }
        var words: [String: String] = [:]
        for (k, v) in (obj["teamWords"] as? [String: Any]) ?? [:] { if let w = str(v) { words[k] = w } }
        let cats = ((obj["singleCategories"] as? [[String: Any]]) ?? []).compactMap { c -> SingleCategory? in
            guard let name = str(c["name"]) else { return nil }
            let look = c["look"] as? [String: Any]
            return SingleCategory(name: name, personal: (c["kind"] as? Int) == 1,
                                  look: Look(icon: str(look?["icon"]) ?? "", colour: str(look?["colour"]) ?? ""),
                                  groups: ((c["groups"] as? [Any]) ?? []).compactMap { $0 as? String },
                                  modules: ((c["modules"] as? [Any]) ?? []).compactMap { $0 as? String })
        }
        return Layout(shelves: shelves, art: art, teamWords: words, singleCategories: cats)
    }

    // MARK: Import existing agent

    /// The agent files the board finds on its computer (GET /api/scan-import), and one read by path
    /// (POST /api/agent-import-file), which refuses any path its own scan did not offer. Neither makes an agent: the
    /// result fills Set up your agent, as the desktop's import does.
    struct Found: Equatable, Identifiable { let file: String; let name: String?; var id: String { file } }
    struct Imported: Equatable { let name: String; let label: String; let instructions: String; let provider: String? }

    static func scanRequest(mac: URL) -> URLRequest { fresh(URLRequest(url: URL(string: "/api/scan-import", relativeTo: mac)!.absoluteURL)) }
    static func importFileRequest(mac: URL, file: String) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/agent-import-file", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["file": file])
        return r
    }
    /// The scan is two-phase (engine/importscan.js): `scanning: true` is a partial answer, without the Downloads,
    /// Documents and Desktop rows yet, so the caller asks again, as the desktop's fetchImportScanComplete does.
    /// What the scan could not cover, as the desktop says under its rows: more files than it lists, and the protected
    /// folders it could not read this time.
    static func scanBounds(_ data: Data) -> (more: Bool, noFolders: Bool) {
        let b = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["bounded"] as? [String: Any]
        return ((b?["importable"] as? Bool) == true, (b?["tccUnavailable"] as? Bool) == true)
    }
    static func scanStillRunning(_ data: Data) -> Bool {
        ((try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["scanning"] as? Bool) == true
    }
    /// Splinter (12-19), on Josh's "take them straight to the agent marketplace": with the switch on, the store opens
    /// at once and waits for the board. The list answers 503 while the board is still downloading its catalogue (a
    /// fresh board), so that answer is asked again, every 2 s for about 30 s, before the store says it could not load.
    static func storeStillPreparing(_ status: Int) -> Bool { status == 503 }
    static let storeRetries = 15
    static let storeRetryNanos: UInt64 = 2_000_000_000
    /// The art's usual shapes (web/market-art, measured 12-19: 37 of 45 heroes are 1590 x 572, 41 of 44 tiles 720 x 402).
    /// A hero drawn in a tile's shape lost both ends of its headline. A hero is drawn whole (fit), so one of another
    /// shape (accounts-payable's is 1590 x 326) gets a band rather than a cut headline; a tile fills its card.
    static let heroRatio: CGFloat = 572.0 / 1590.0
    static let tileRatio: CGFloat = 402.0 / 720.0
    /// How long to wait before asking a scan that is still running again, or nil to stop (kosmos#11585): four quick asks,
    /// as the desktop makes, then one every 2 s: 30 s of waits, and the asks' own time on top. The board answers whole
    /// when it is asked more than 12 s after it asked for the protected folders (engine/discover.js TCC_GIVE_UP_MS).
    static func scanWait(after attempt: Int) -> UInt64? {
        attempt < 4 ? 500_000_000 : attempt < 18 ? 2_000_000_000 : nil
    }
    /// What the import screen knows of the scan.
    struct Scan {
        var found: [Found]?               // nil: the board has not answered
        var complete = false              // the last answer was the whole one (not scanning: true)
        var failed = false                // the asking ended without a whole answer: Try again is shown
        var bounds = (more: false, noFolders: false)
        private var misses = 0            // asks in a row with no usable answer

        /// Still asking: the loading mark shows, under the files found so far too, so a short list never looks finished.
        var looking: Bool { !complete && !failed }

        /// The asking starts, or starts over: what the last one said at its end goes.
        mutating func start() {
            failed = false
            misses = 0
            if !complete { bounds.noFolders = false }
        }
        /// Takes one answer from the board; false when it is not a list. A partial answer is shown while the rest is found.
        mutating func take(_ data: Data) -> Bool {
            guard let list = parseFound(data) else { return false }
            found = list
            bounds = scanBounds(data)
            complete = !scanStillRunning(data)
            failed = false
            misses = 0
            return true
        }
        /// An ask got no usable answer. Whether to ask again: not when the board has never answered, and up to two
        /// misses in a row once it has, so one dropped ask does not end a scan that is under way.
        mutating func missed() -> Bool {
            misses += 1
            return found != nil && misses < 3
        }
        /// The asking ended without a whole answer: Try again, never a loading mark that stays. A board that answered in
        /// part did look, all but its protected folders, so that is what is said and the files found stay.
        mutating func gaveUp() {
            guard !complete else { return }
            failed = true
            if found != nil { bounds.noFolders = true }
        }
    }
    /// The import screen's one search: asks, shows each answer, waits and asks again until an answer is whole or the
    /// asking ends. Cancelled (the screen left, or Try again pressed), it shows nothing more: the next search says the
    /// rest. `ask` gives the answer's body, or nil for no usable answer.
    @MainActor static func search(from before: Scan, ask: () async -> Data?, sleep: (UInt64) async -> Void, show: (Scan) -> Void) async {
        var scan = before
        scan.start()
        show(scan)
        var attempt = 0
        while true {
            let data = await ask()
            if Task.isCancelled { return }
            let answered = data.map { scan.take($0) } ?? false
            if answered { show(scan) }
            if scan.complete { return }
            guard answered || scan.missed(), let wait = scanWait(after: attempt) else { break }
            await sleep(wait)
            if Task.isCancelled { return }
            attempt += 1
        }
        scan.gaveUp()
        show(scan)
    }
    static func parseFound(_ data: Data) -> [Found]? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        if (obj["ok"] as? Bool) == false { return nil }
        return ((obj["importable"] as? [[String: Any]]) ?? []).compactMap { c in
            guard let f = c["file"] as? String, !f.isEmpty else { return nil }
            return Found(file: f, name: (c["name"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 })
        }
    }
    /// The board's answer: the agent's fields, or the sentence saying why this file cannot come in.
    static func parseImported(_ data: Data) -> Result<Imported, ImportRefusal>? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        guard (obj["ok"] as? Bool) == true else {
            return .failure(ImportRefusal(because: (obj["because"] as? String) ?? (obj["error"] as? String) ?? Words.cannotImport))
        }
        return .success(Imported(name: obj["name"] as? String ?? "", label: obj["displayName"] as? String ?? "",
                                 instructions: obj["instructions"] as? String ?? "",
                                 provider: (obj["provider"] as? String).map { $0.lowercased() }))
    }
    struct ImportRefusal: Error, Equatable { let because: String }

    // MARK: what the store lists

    /// A team, a single agent the catalogue offers whole (the board's "module"), or a ready-made role.
    struct Item: Equatable, Identifiable {
        enum Kind: Equatable { case team, single, role }
        let key: String            // a role's key carries "role:" so it never meets a team's
        let label: String
        let blurb: String
        let kind: Kind
        let teamKind: String?      // a team's catalogue kind: business, personal, or another
        let group: String?         // a team's catalogue heading, or a role's section
        let look: Look?
        let count: Int
        let rank: Int
        let featured: Bool
        let planned: Bool          // comes with its work planned (a workflow)
        let caution: String?       // a role's limit (/api/roles), shown before Add
        var plus: Bool = false     // the board's plus: comes with Kosmos+ (every single agent with a workflow does)
        var id: String { key }
        /// The key the create screens take: a role's own key, without "role:".
        var createKey: String { kind == .role ? String(key.dropFirst(5)) : key }
    }

    static func parseItems(_ data: Data) -> [Item]? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["teams"] as? [[String: Any]] else { return nil }
        return rows.compactMap { t in
            guard let key = t["key"] as? String, NewTeam.isKey(key), let label = t["label"] as? String,
                  !NewProject.trimmed(label).isEmpty else { return nil }
            let look = (t["look"] as? [String: Any]).map { Look(icon: $0["icon"] as? String ?? "", colour: $0["colour"] as? String ?? "") }
            let wf = t["workflow"] as? [String: Any]
            let single = (t["module"] as? Bool) == true || (t["kind"] as? String) == "module"
            return Item(key: key, label: label, blurb: t["blurb"] as? String ?? "", kind: single ? .single : .team,
                        teamKind: single ? nil : (t["kind"] as? String),
                        group: (t["group"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 },
                        look: look, count: t["count"] as? Int ?? 0, rank: t["rank"] as? Int ?? 0,
                        featured: (wf?["featured"] as? Bool) == true, planned: wf != nil, caution: nil,
                        plus: (t["plus"] as? Bool) == true)
        }
    }

    /// A ready-made role as the store lists it, drawn in its category's look.
    static func roleItem(_ r: NewAgent.Role, look: Look?) -> Item {
        Item(key: "role:" + r.key, label: r.label, blurb: roleBlurb(r.blurb), kind: .role, teamKind: nil, group: r.group, look: look,
             count: 1, rank: 0, featured: false, planned: false, caution: r.caution)
    }

    /// kosmos#11589: a role's blurb is a menu line with no full stop ("Categorizes transactions, ..."), and so is a
    /// catalogue single agent's ("Fixes messy exports in one pass"); the Single agents side ends every line with one,
    /// as the desktop's marketSentence does. A line that already ends in . ! or ? is left as it is.
    static func roleBlurb(_ s: String) -> String {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let last = t.last else { return "" }
        return ".!?".contains(last) ? t : t + "."
    }

    /// kosmos#11589: a single agent as a list of single agents shows it (its category, Discover's Single agents
    /// shelf): its line as a sentence. A copy, not a change to the item the catalogue read gave.
    static func sentenced(_ t: Item) -> Item {
        Item(key: t.key, label: t.label, blurb: roleBlurb(t.blurb), kind: t.kind, teamKind: t.teamKind, group: t.group, look: t.look,
             count: t.count, rank: t.rank, featured: t.featured, planned: t.planned, caution: t.caution, plus: t.plus)
    }

    /// kosmos#11589: the line under an agent's name on its own page: a sentence for a single agent or a role, wherever
    /// it was opened from (a Discover shelf lists single agents in the catalogue's words), a team's as written.
    static func pageLine(_ t: Item) -> String { t.kind == .team ? t.blurb : roleBlurb(t.blurb) }

    /// The catalogue names every team "<name> Team"; the store shows the name, as its art does.
    static func name(_ t: Item) -> String {
        t.label.hasSuffix(" Team") ? String(t.label.dropLast(5)) : t.label
    }

    /// The desktop's marketOrder: planned work first, then the catalogue's rank, then the name.
    static func ordered(_ a: Item, _ b: Item) -> Bool {
        if a.planned != b.planned { return a.planned }
        if a.rank != b.rank { return a.rank < b.rank }
        return a.label.localizedCaseInsensitiveCompare(b.label) == .orderedAscending
    }

    // MARK: Discover

    struct Row: Equatable, Identifiable {
        let id: String
        let title: String
        let note: String?
        let kind: String
        let items: [Item]
    }

    /// Discover, the same page on either side of the switch: the layout's shelves in its order, each with the teams it
    /// names that this board has. The heroes shelf leads with the teams the catalogue features. The single agents' shelf
    /// holds the catalogue's single agents, then the ready-made roles, so a person sees they can add one agent.
    static func discover(_ layout: Layout, items: [Item], roles: [Item]) -> [Row] {
        let teams = items.filter { $0.kind == .team }
        let singles = items.filter { $0.kind == .single }
        let byKey = Dictionary(teams.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        var rows: [Row] = []
        for sh in layout.shelves {
            let list: [Item]
            switch sh.kind {
            case "modules": list = singles.map(sentenced) + roles   // kosmos#11589: sentences, as in their categories
            case "top": list = teams.filter { $0.group == sh.group }.sorted(by: ordered)
            default:
                let picked = sh.keys.compactMap { byKey[$0] }
                if sh.kind == "heroes" {
                    let featured = teams.filter(\.featured).sorted { $0.label.localizedCaseInsensitiveCompare($1.label) == .orderedAscending }
                    list = featured + picked.filter { p in !featured.contains { $0.key == p.key } }
                } else { list = picked }
            }
            guard !list.isEmpty else { continue }
            rows.append(Row(id: sh.id, title: shelfTitle(sh, list.count), note: sh.note, kind: sh.kind, items: list))
        }
        return rows
    }

    static let countWords = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]
    /// A shelf's title, with "{n}" as the number it shows (as a word up to nine, as the desktop writes it).
    static func shelfTitle(_ sh: Shelf, _ n: Int) -> String {
        guard let t = sh.title else { return sh.kind == "heroes" ? Words.featured : "" }
        guard t.contains("{n}") else { return t }
        return n >= 1 && n <= 9 ? t.replacingOccurrences(of: "{n}", with: countWords[n]) : t.replacingOccurrences(of: "{n} ", with: "")
    }

    // MARK: categories

    struct Category: Equatable, Identifiable {
        let id: String
        let name: String
        let look: Look?
        let items: [Item]
    }
    struct Section: Equatable, Identifiable {
        let id: String
        let title: String
        let categories: [Category]
    }

    /// The Teams side: the catalogue's headings, business then personal then any other, each named in one word (the
    /// layout's teamWords; a heading it does not know keeps its own name, so a newer catalogue still shows).
    static func teamSections(_ layout: Layout, items: [Item]) -> [Section] {
        let teams = items.filter { $0.kind == .team }
        var order: [String] = []
        var by: [String: [Item]] = [:]
        for t in teams { let g = t.group ?? Words.other; if by[g] == nil { order.append(g) }; by[g, default: []].append(t) }
        // A heading's kind is its first team's (the catalogue keeps one heading to one kind).
        func kindOf(_ g: String) -> String { by[g]?.first?.teamKind ?? "" }
        func cats(_ keep: (String) -> Bool) -> [Category] {
            order.filter { keep(kindOf($0)) }
                .map { g in Category(id: "g:" + g, name: layout.teamWords[g] ?? g, look: by[g]?.first?.look, items: (by[g] ?? []).sorted(by: ordered)) }
        }
        return [Section(id: "business", title: Words.business, categories: cats { $0 == "business" }),
                Section(id: "personal", title: Words.personal, categories: cats { $0 == "personal" }),
                Section(id: "more", title: Words.more, categories: cats { $0 != "business" && $0 != "personal" })].filter { !$0.categories.isEmpty }
    }

    /// The Single agents side: the layout's categories, business then personal. Each holds its single agents first,
    /// then the ready-made roles of its sections. A role section no category names is listed last, under More, by the
    /// catalogue's own name; a single agent no category names goes under Other, so a newer catalogue loses nothing.
    static func singleSections(_ layout: Layout, items: [Item], roles: [NewAgent.Role]) -> [Section] {
        let singles = items.filter { $0.kind == .single }.map(sentenced)
        let named = Set(layout.singleCategories.flatMap(\.groups))
        let placed = Set(layout.singleCategories.flatMap(\.modules))
        func category(_ c: SingleCategory) -> Category {
            let mods = c.modules.compactMap { k in singles.first { $0.key == k } }
            let rs = roles.filter { r in r.group.map { c.groups.contains($0) } ?? false }.map { roleItem($0, look: c.look) }
            return Category(id: "c:" + c.name, name: c.name, look: c.look, items: mods + rs)
        }
        var out = [Section(id: "business", title: Words.business, categories: layout.singleCategories.filter { !$0.personal }.map(category)),
                   Section(id: "personal", title: Words.personal, categories: layout.singleCategories.filter(\.personal).map(category))]
        var more: [String] = []
        var bySection: [String: [NewAgent.Role]] = [:]
        for r in roles {
            let g = r.group.flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 } ?? Words.other
            guard !named.contains(g) else { continue }
            if bySection[g] == nil { more.append(g) }
            bySection[g, default: []].append(r)
        }
        // Roles with no section and single agents in no category share the one Other.
        let loose = singles.filter { !placed.contains($0.key) }
        if !loose.isEmpty && bySection[Words.other] == nil { more.append(Words.other) }
        let extra = more.map { g in
            Category(id: "m:" + g, name: g, look: nil,
                     items: (bySection[g] ?? []).map { roleItem($0, look: nil) } + (g == Words.other ? loose : []))
        }
        out.append(Section(id: "more", title: Words.more, categories: extra))
        return out.map { s in Section(id: s.id, title: s.title, categories: s.categories.filter { !$0.items.isEmpty }) }
            .filter { !$0.categories.isEmpty }
    }
}
