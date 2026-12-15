import Foundation

// kosmos#7488 (Josh 10-28 09:41, build 11): + on Agents opened the board's web page. This is the native New Agent flow,
// Mona Lisa's phone design of the desktop's (#4554), screen for screen and in the desktop's own words (web/index.html
// cstep-kind, cstep-role, cstep-name, cstep-made). Every list comes from the board's own routes (/api/roles), never
// typed into the app, so the phone and the Mac cannot drift. It creates through POST /api/agents, the desktop's
// Create button's route, with the desktop's body: the model always, the rest only when the person changed it.
// Not in this slice (the card says why): the provider and account pickers (the board's default account, and the Claude
// models /api/roles serves), a swarm limit as a share of the weekly allowance (tokens only), import, org chart.
enum NewAgent {
    enum Kind: String, CaseIterable, Identifiable { case single, team, swarm; var id: String { rawValue } }

    enum Words {
        static let kindTitle = "What would you like to create?"
        static func kindName(_ k: Kind) -> String {
            switch k {
            case .single: return "Create a Single Agent"
            case .team: return "Create a Team of Agents"
            case .swarm: return "Create a Swarm of Autonomous Agents"
            }
        }
        static func kindLine(_ k: Kind) -> String {
            switch k {
            case .single: return "One agent for one job"
            case .team: return "A lead and the agents who report to it"
            case .swarm: return "Many agents that answer as one"
            }
        }
        static let roleTitle = "What should this agent do?"
        static let roleHint = "You can change any of this later."
        static let pickAnother = "Pick another role"
        static let ownName = "Describe it yourself"
        static let ownLine = "Write the job in your own words"
        static let ownFull = "We will start you off with an example you can change, rather than an empty page."
        // kosmos#10851: the short job box, as the desktop's (#10833), on a board that takes `job`.
        static let jobLabel = "The job"
        static let jobHint = "In your own words: what this agent does for you, and what done looks like."
        static let jobPlaceholder = "For example: keep my bookkeeping up to date. Each Friday, match the week's receipts to the bank statement and tell me anything that does not add up."
        static let jobAdds = "Kosmos adds how every agent here works, so you do not have to."
        static let seeFull = "See the full instructions"
        static let continueWord = "Continue"
        static let setupTitle = "Set up your agent"
        static let name = "Name"
        static let role = "Role"
        static let reportsTo = "Reports to"
        static let you = "You"
        static let model = "Model"
        static let modelSoft = "(you can change this later)"
        static let maxHelpers = "Maximum helpers"
        static let dailyLimit = "Daily usage limit"
        static let pauses = "This swarm pauses when it reaches its daily limit and resumes the next day. You can change the limit anytime."
        static func swarmExplain(_ max: Int) -> String {
            "The lead agent brings in up to \(max) helpers when parts of a task can be done at the same time. Otherwise, it works alone."
        }
        static func swarmWarn(_ max: Int) -> String {
            "With all \(max) helpers active, the swarm can use roughly \(max + 1) times as many tokens as a single agent."
        }
        static let create = "Create"
        static let making = "Making it"
        static func makingNamed(_ n: String) -> String { n.isEmpty ? making : "Making " + n }
        static let hello = "Say “hello” to your agent to activate it on Kosmos."
        static func sayHello(_ shown: String) -> String { "Say Hello to " + shown }
        static let identity = "Identity"
        static let changePicture = "Change picture"
        static let markLabel = "Generated mark for this agent"
        static let chosenPicture = "Chosen picture"
        static let pictureChosen = "Picture chosen."
        static let readingPicture = "Reading the picture"
        static let pictureKept = "That picture could not be used. The one you chose before is kept."
        static let pictureUnusable = "That picture could not be used. Choose another."
        static let labelMissing = "Say what this agent does. One or two words."
        static func running(_ shown: String) -> String { shown + " is running" }
        static func notUp(_ shown: String) -> String { shown + " has not come up" }
        static let notUpWhy = "It was set up, but nothing is running under that name yet."
        static let notUpNext = "It keeps trying at every login. If it appears under Agents, you can remove it there."
        static let done = "Done"
        static let rolesUnread = "Kosmos could not load the roles. Pull down or try again."
    }

    // The desktop's slider bounds and starting values (create-swarm-max 2...10 at 3; create-swarm-cap in tokens 1...20 at
    // 6, millions a day).
    static let helpersRange = 2...10
    static let helpersStart = 3
    static let capRange = 1...20
    static let capStart = 6
    static func capWords(_ millions: Int) -> String {
        let f = NumberFormatter(); f.numberStyle = .decimal; f.locale = Locale(identifier: "en_US")
        return (f.string(from: NSNumber(value: millions * 1_000_000)) ?? String(millions * 1_000_000)) + " tokens a day"
    }

    struct Role: Equatable, Identifiable {
        let key: String
        let label: String
        let blurb: String
        let instructions: String
        let group: String?
        var caution: String? = nil   // the limit that travels with the role (/api/roles), said at the moment of choice
        // kosmos#10851: own only: the board serves `own.job: true` when its create takes `job` (#10833). A board without
        // it drops `job`, so the person's words would be lost: the phone then keeps the full editor.
        var takesJob = false
        var id: String { key }
    }
    struct Model: Equatable, Identifiable {
        let key: String
        let label: String
        let isDefault: Bool
        var id: String { key }
    }
    struct Catalogue: Equatable {
        let roles: [Role]          // menu roles only, as served
        let own: Role?             // "Describe it yourself", when the board serves it
        let models: [Model]        // the Claude models (the phone creates on the board's default account)
        let swarms: Bool

        // The desktop's recommended radio: the pm role, else the first served (buildPicker).
        var recommended: Role? { roles.first { $0.key == "pm" } ?? roles.first }
        var defaultModel: Model? { models.first { $0.isDefault } ?? models.first }

        // The menu groups, in the order the catalogue first names them; a role with none goes under "Other".
        var groups: [(name: String, roles: [Role])] {
            var order: [String] = []
            var by: [String: [Role]] = [:]
            for r in roles {
                let g = r.group.flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 } ?? "Other"
                if by[g] == nil { order.append(g) }
                by[g, default: []].append(r)
            }
            return order.map { ($0, by[$0] ?? []) }
        }
        func role(_ key: String?) -> Role? {
            guard let key else { return nil }
            return key == "own" ? own : roles.first { $0.key == key }
        }
    }

    static func rolesRequest(mac: URL) -> URLRequest {
        // ?catalogue=1, as the desktop's picker asks when it opens: the ready-made roles beyond the built-in ones (#4632).
        var r = URLRequest(url: URL(string: "/api/roles?catalogue=1", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    static func parseCatalogue(_ data: Data, swarms: Bool) -> Catalogue? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["roles"] as? [[String: Any]] else { return nil }
        func role(_ row: [String: Any], label fallback: String? = nil) -> Role? {
            guard let key = row["key"] as? String, !key.isEmpty else { return nil }
            let label = (row["label"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 } ?? fallback
            guard let label else { return nil }
            return Role(key: key, label: label, blurb: row["blurb"] as? String ?? "",
                        instructions: row["instructions"] as? String ?? "", group: row["group"] as? String,
                        caution: (row["caution"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 })
        }
        let roles = rows.compactMap { role($0) }
        // own has no label of its own (the person's words are its label); it is shown under its radio's name.
        var own = (obj["own"] as? [String: Any]).flatMap { role($0, label: Words.ownName) }
        // Exactly JSON true (review 1): a number 1 also bridges to Bool on Darwin.
        own?.takesJob = ((obj["own"] as? [String: Any])?["job"] as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() && $0.boolValue } ?? false
        let models = ((obj["models"] as? [[String: Any]]) ?? []).compactMap { m -> Model? in
            guard (m["provider"] as? String ?? "anthropic") == "anthropic",
                  let key = m["key"] as? String, !key.isEmpty, let label = m["label"] as? String else { return nil }
            return Model(key: key, label: label, isDefault: m["default"] as? Bool ?? false)
        }
        return Catalogue(roles: roles, own: own, models: models, swarms: swarms)
    }

    struct Draft: Equatable {
        var kind: Kind = .single
        var roleKey: String?            // a menu role's key, or "own"
        var ownWords = ""               // the "Describe it yourself" editor, as shown (the name reads "your agent")
        var jobWords = ""               // kosmos#10851: the short "The job" box, on a board that takes `job`
        var ownFull = false             // kosmos#10851: the person opened the full instructions (one way, as the desktop)
        var name = ""
        var label = ""                  // the Role field on Set up; the role's own title until changed
        var reportsTo = ""              // empty is you
        var model = ""
        var maxHelpers = NewAgent.helpersStart
        var capMillions = NewAgent.capStart
        var photo: Data?                // a chosen picture, fitted (AgentPicture.fit); nil for the generated mark
    }

    // The example the editor starts from: the template, with the name it does not know yet read as the desktop reads it.
    static let unnamed = "your agent"
    static func ownExample(_ c: Catalogue) -> String { (c.own?.instructions ?? "").replacingOccurrences(of: "{{NAME}}", with: unnamed) }

    /* kosmos#10851: Describe it yourself shows the short job box: own picked, the board takes `job`, and the full
       instructions not opened. */
    static func ownShort(_ d: Draft, _ c: Catalogue) -> Bool {
        d.roleKey == "own" && (c.own?.takesJob ?? false) && !d.ownFull
    }
    /* The engine's roles.withJob (and the desktop's ownWithJob), for "See the full instructions": the words under
       "## The job", before the template's first heading. Pinned equal to the engine by ownjob-10851-cases.json. */
    static let jobHeading = "## The job"
    // Review 1: by Unicode scalar, not Character, so "\r\n" (one Character) splits as the engine's code units do.
    static func withJob(_ text: String, _ words: String) -> String {
        let nl: Unicode.Scalar = "\n"
        let body = Array(text.unicodeScalars)
        let mark = Array("\n## ".unicodeScalars)
        func str(_ a: ArraySlice<Unicode.Scalar>) -> String { var v = String.UnicodeScalarView(); v.append(contentsOf: a); return String(v) }
        let block = jobHeading + "\n\n" + NewProject.trimmed(words) + "\n\n"
        if body.count >= mark.count, let at = (0...(body.count - mark.count)).first(where: { Array(body[$0..<$0 + mark.count]) == mark }) {
            return str(body[..<(at + 1)]) + block + str(body[(at + 1)...])
        }
        var end = body.count
        while end > 0 && body[end - 1] == nl { end -= 1 }
        var tail = block
        while tail.hasSuffix("\n") { tail.removeLast() }
        return str(body[..<end]) + "\n\n" + tail + "\n"
    }
    /* "See the full instructions": one way. The words move into the full text, so nothing typed is lost; with none,
       or with the full text already changed, the editor keeps what it holds. */
    // ownWords can only differ from the example here if the full editor was already open (or on an older board, where
    // the short box never shows), so keeping it never drops words typed in the short box.
    static func openFull(_ d: inout Draft, _ c: Catalogue) {
        d.ownFull = true
        let words = NewProject.trimmed(d.jobWords)
        if NewProject.trimmed(d.ownWords).isEmpty || d.ownWords == ownExample(c) {
            d.ownWords = words.isEmpty ? ownExample(c) : withJob(ownExample(c), words)
        }
    }

    static func canContinueRole(_ d: Draft, _ c: Catalogue) -> Bool {
        guard let role = c.role(d.roleKey) else { return false }
        // The short box may stay empty, as on the desktop: nothing is sent and the agent asks what its job is.
        return role.key != "own" || ownShort(d, c) || !NewProject.trimmed(d.ownWords).isEmpty
    }
    // The desktop refuses a blank Role for any role (labelMissing).
    static func canCreate(_ d: Draft, _ c: Catalogue) -> Bool {
        canContinueRole(d, c) && !NewProject.trimmed(d.name).isEmpty && !NewProject.trimmed(d.label).isEmpty
    }

    // The desktop's paintPickLimit: a role picked from the menu says its caution under it; on a swarm only a
    // professional-advice one (Josh 10-01, #4871), matched by the desktop's own words.
    static let advice = try! NSRegularExpression(pattern: #"\b(advi[cs]\w*|lawyers?|attorneys?|counsel\w*|legal\w*|accountants?|cpas?|auditors?|tax(es)?|financial planners?|licensed|medic\w*|doctors?|physicians?|clinicians?|nurses?|pharmacists?|psycholog\w*|psychiatr\w*|therap\w*|dentists?|diagnos\w*|veterinar\w*)\b"#, options: [.caseInsensitive])
    static func caution(_ role: Role?, kind: Kind) -> String? {
        guard let role, role.key != "own", let c = role.caution else { return nil }
        if kind == .swarm && advice.firstMatch(in: c, range: NSRange(c.startIndex..., in: c)) == nil { return nil }
        return c
    }

    // The projects a create put the agent on (its answer's `projects`, added only). The create route records the
    // membership but leaves the project's tell untried, so the screen tells each one once the board sees the agent.
    static func addedProjects(_ body: Data?) -> [String] {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        return ((obj?["projects"] as? [[String: Any]]) ?? []).compactMap { p in
            guard p["added"] as? Bool == true, let id = p["id"] as? String, Board.isProjectId(id) else { return nil }
            return id
        }
    }
    // What a made agent did not get, from its create answer, as the desktop's team rows say it (tcRunOnce): each step
    // that failed, by its label, and each project it was not added to, with the board's reason.
    static func madeWarnings(_ body: Data?) -> [String] {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        var out = ((obj?["steps"] as? [[String: Any]]) ?? []).compactMap { st -> String? in
            guard st["ok"] as? Bool == false, let label = st["label"] as? String, !NewProject.trimmed(label).isEmpty else { return nil }
            return label
        }
        for p in (obj?["projects"] as? [[String: Any]]) ?? [] where p["added"] as? Bool == false {
            let why = NewProject.trimmed(p["because"] as? String ?? "")
            // The desktop's words exactly: the reason as the board wrote it, ended with a full stop.
            out.append(why.isEmpty ? notAdded + "." : notAdded + ": " + (".!?".contains(why.last!) ? why : why + "."))
        }
        return out
    }
    static let notAdded = "It was not added to the project"

    // kosmos#7488 build 14: the new agent's picture, PUT to the route the desktop's uploadPendingAvatar uses, once the
    // board can see the agent (it refuses a name it does not know). The type is the picture's: PNG or JPEG (anything else is redrawn first).
    static let pictureMaxBytes = 60000   // the board's and the desktop's PICTURE_MAX_BYTES
    // A fitted picture's type, from its first bytes: PNG, else JPEG (the only two the phone makes).
    static func pictureType(_ data: Data) -> String {
        data.starts(with: [0x89, 0x50, 0x4E, 0x47]) ? "image/png" : "image/jpeg"
    }

    // Whether a catalogue portrait is sent as it came: a still PNG (one frame) in which the bytes "eXIf" appear nowhere
    // (the desktop redraws a turned one; the phone redraws any that might be, the safe side), within the byte limit
    // and 16 to 2048 px a side. Looser than the desktop's pictureStill, which also reads the chunks; the catalogue
    // serves WebP, so in practice nothing is kept.
    static func keepsPortrait(type: String, bytes: Data, width: Int, height: Int, frames: Int) -> Bool {
        type == "image/png" && bytes.count <= pictureMaxBytes && bytes.starts(with: [0x89, 0x50, 0x4E, 0x47])
            && bytes.range(of: Data("eXIf".utf8)) == nil && frames == 1 && min(width, height) >= 16 && max(width, height) <= 2048
    }
    static func pictureRequest(mac: URL, session: String, data: Data, type: String) -> URLRequest? {
        guard Board.isAgentSession(session), !data.isEmpty, data.count <= pictureMaxBytes, ["image/png", "image/jpeg"].contains(type) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/avatar", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "PUT"
        r.setValue(type, forHTTPHeaderField: "Content-Type")
        r.httpBody = data
        return r
    }
    // A ready-made team member's portrait, from the catalogue the board holds (the desktop's tcPortrait): team and slot
    // only pick among its members, and 404 is "no portrait", which leaves the mark.
    static func portraitRequest(mac: URL, team: String, slot: String) -> URLRequest? {
        guard NewTeam.isKey(team), NewTeam.isKey(slot) else { return nil }
        var r = URLRequest(url: URL(string: "/api/catalogue/portrait?team=\(team)&slot=\(slot)", relativeTo: mac)!.absoluteURL)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    static func tellRequest(mac: URL, project: String, session: String) -> URLRequest? {
        guard Board.isProjectId(project), Board.isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/project/\(project)/agent/\(session)", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return r
    }

    // The desktop's body (create-go): name and role; a label only when changed (always for own); edited instructions;
    // the model; a reporting line other than you; a swarm's kind, helpers, limit in tokens and provider.
    static func body(_ d: Draft, _ c: Catalogue) -> [String: Any]? {
        guard canCreate(d, c), let role = c.role(d.roleKey) else { return nil }
        let name = NewProject.trimmed(d.name)
        var b: [String: Any] = ["name": name, "role": role.key, "notifyCreated": true]
        let label = NewProject.trimmed(d.label)
        if role.key == "own" ? !label.isEmpty : (!label.isEmpty && label != role.label) { b["label"] = label }
        if role.key == "own" && ownShort(d, c) {
            // kosmos#10851: only the job travels; the board puts it into the own template (#10833). Empty sends nothing.
            let job = NewProject.trimmed(d.jobWords)
            if !job.isEmpty { b["job"] = job }
        } else if role.key == "own" {
            let words = d.ownWords
            if !NewProject.trimmed(words).isEmpty && words != ownExample(c) {
                b["instructions"] = words.replacingOccurrences(of: "**\(unnamed)**", with: "**\(name)**")
            }
        }
        if !d.model.isEmpty { b["model"] = d.model }
        if !d.reportsTo.isEmpty { b["reportsTo"] = d.reportsTo }
        if d.kind == .swarm {
            b["kind"] = "swarm"
            b["maxHelpers"] = min(max(d.maxHelpers, helpersRange.lowerBound), helpersRange.upperBound)
            b["dailyTokenLimit"] = min(max(d.capMillions, capRange.lowerBound), capRange.upperBound) * 1_000_000
            b["provider"] = "anthropic"
        }
        return b
    }

    static func createRequest(mac: URL, draft d: Draft, catalogue c: Catalogue) -> URLRequest? {
        guard let b = body(d, c), let data = try? JSONSerialization.data(withJSONObject: b) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agents", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = data
        return r
    }

    enum Result: Equatable {
        case made(session: String, shownAs: String)
        case refused(String)
        // kosmos#8791: Kosmos+ wants a fresh sign-in first (a 403 with code step_up_required, Board.isStepUpRequired). The
        // board page offers Sign in again for this (showStepUpAsk); the sheet does the same instead of only saying it.
        case signInAgain(String)
        case unknown   // no answer, or one that does not say: it may have been made
    }
    static let stepUpWords = NewProject.stepUpWords   // kosmos#8837: one sentence for both sheets
    static let fallback = "We could not make it, and we cannot tell you why."
    static let unsureWords = "Kosmos could not tell whether that went through. Look in Agents before you try again."

    // A partial is rolled back by the engine, so it is a refusal, as refused is.
    static func result(sent: Bool, status: Int, body: Data?) -> Result {
        if !sent { return .refused(fallback) }
        if status == 0 { return .unknown }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let said = [obj?["because"] as? String, obj?["error"] as? String].compactMap { $0 }.first { !NewProject.trimmed($0).isEmpty }
        if (200...299).contains(status), obj?["outcome"] as? String == "created" {
            guard let session = obj?["name"] as? String, Board.isAgentSession(session) else { return .unknown }
            let shown = (obj?["shownAs"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 } ?? session
            return .made(session: session, shownAs: shown)
        }
        if status == 403, Board.isStepUpRequired(body) { return .signInAgain(said ?? stepUpWords) }
        if let said { return .refused(said) }
        if ["refused", "partial"].contains(obj?["outcome"] as? String ?? "") { return .refused(fallback) }
        return status >= 500 || (200...299).contains(status) ? .unknown : .refused(fallback)
    }
}

// kosmos#7488 slice 2: New Agent's Team, natively. The desktop's Team screens (cstep-team, cstep-teammake) in its own
// words: a ready-made team from the board's catalogue (GET /api/teams/seeded, then /api/teams/seeded/<key> for its
// members, lead first), an optional project, one model for every member. Making it is the desktop's own order (tcMake):
// the names are checked first with nothing made (specs with check), then the new project if one was chosen, then the
// specs again with the project, then each member through POST /api/agents, the lead first; a report is never made
// before its lead exists.
enum NewTeam {
    enum Words {
        static let title = "Create a Team of Agents"
        static let hint = "A lead and the agents who report to it, made in one go."
        static let pick = "Pick a ready-made team"
        static let project = "Project (optional)"
        static func newProject(_ name: String) -> String { "A new project called " + name }
        static let noProject = "No project for now"
        static let modelSoft = "(for every agent in the team; you can change each later)"
        static func create(_ n: Int) -> String { "Create \(n)" + (n == 1 ? " agent" : " agents") }
        static func goTo(_ n: Int) -> String { n == 1 ? "Go to your agent" : "Go to your team" }
        static let teamsUnread = "Kosmos could not load the teams. Try again."
        static let none = "There are no ready-made teams on this computer yet."
        static let waiting = "Waiting"
        static let making = "Making"
        static let made = "Made"
        static let afterLead = "Made once the lead is made."
        static let tryAgain = "Try again"
        static let signInAgain = "Sign in again"   // kosmos#8791: under a step-up refusal (FreshSignInCenter)
        static let freshWaiting = "Signed in again. Kosmos tries once more when your computer is connected."
        static let unreachable = "Kosmos could not reach your computer. Nothing was made at this step. Try again."
        static let stillMaking = "Kosmos is still making your last team. You can make another once it is done."
        static func reportsTo(_ title: String, _ manager: String) -> String { title + " · " + NewAgent.Words.reportsTo + " " + manager }
    }

    struct Team: Equatable, Identifiable {
        let key: String
        let label: String
        let blurb: String
        let count: Int
        let group: String?
        var picture = false       // the computer says it holds this team's own icon; an older one says nothing
        var look = Look()         // its heading's, for a team with no icon of its own
        var id: String { key }
    }
    struct Member: Equatable, Identifiable {
        let slot: String
        let title: String
        let name: String          // the catalogue's suggested name
        let isLead: Bool
        var portrait = false      // the catalogue has a picture for this seat (the detail's `portrait`)
        var id: String { slot }
    }
    struct Detail: Equatable {
        let key: String
        let label: String
        let purpose: String
        let caution: String?
        let projectName: String?
        let projectGoal: String?
        let members: [Member]     // lead first, as served
    }

    static func teamsRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/teams/seeded", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    // The route's own key pattern ([a-z0-9-]{1,64}), so a key it would refuse is never sent.
    static func isKey(_ k: String) -> Bool {
        !k.isEmpty && k.count <= 64 && k.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" }
    }
    static func detailRequest(mac: URL, key: String) -> URLRequest? {
        guard isKey(key) else { return nil }
        var r = URLRequest(url: URL(string: "/api/teams/seeded/\(key)", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }

    // kosmos#11194: a team's icon, the one the computer's marketplace shows. Asked only for a team the
    // computer marked `picture`: a computer without the route answers it with its whole page, megabytes for each row.
    static func iconRequest(mac: URL, team: Team) -> URLRequest? {
        guard team.picture, isKey(team.key) else { return nil }
        return URLRequest(url: URL(string: "/market-art/\(team.key)-icon.webp", relativeTo: mac)!.absoluteURL)
    }
    // What the computer draws for a team with no icon: its heading's icon in its heading's colour (the page's MARKET_ICONS
    // and --mk-* colours), here as the phone's own symbol for the same name. A name this app does not know, or none,
    // keeps the people symbol or the grey, as the page keeps its plain square and slate.
    struct Look: Equatable {
        var symbol = "person.2"
        var light: UInt32 = 0x4a5563
        var dark: UInt32 = 0xaab4c0
        init() {}
        init(_ l: [String: Any]?) {
            if let name = l?["icon"] as? String, let s = Look.symbols[name] { symbol = s }
            if let name = l?["colour"] as? String, let c = Look.colours[name] { light = c.0; dark = c.1 }
        }
        static let symbols = ["megaphone": "megaphone", "people": "person.2", "coins": "dollarsign.circle", "compass": "safari", "gear": "gearshape",
                              "chip": "cpu", "house": "house", "folder": "folder", "heart": "heart", "star": "star", "chart": "chart.bar",
                              "shield": "shield", "book": "book", "calendar": "calendar", "briefcase": "briefcase", "pen": "pencil"]
        static let colours: [String: (UInt32, UInt32)] = [
            "blue": (0x2c5aa0, 0x8fb3ea), "green": (0x2f7d5a, 0x79c59d), "orange": (0xa85600, 0xf0a04b), "purple": (0x6b4fa0, 0xb9a1e6),
            "teal": (0x1f7373, 0x6cc7c7), "red": (0xb3261e, 0xff8c82), "gold": (0x876812, 0xe3b341), "pink": (0xa3376a, 0xf095c0),
            "slate": (0x4a5563, 0xaab4c0), "indigo": (0x3b4aa8, 0x9aa6f0)]
    }
    enum Icon: Equatable { case picture, none, askAgain }
    static func icon(status: Int?, data: Data) -> Icon {
        guard let status else { return .askAgain }   // no answer: asked again when the row next comes on screen
        if status == 404 { return .none }
        guard (200...299).contains(status) else { return .askAgain }
        let d = Data(data.prefix(12))
        return d.count == 12 && d.prefix(4) == Data("RIFF".utf8) && d.suffix(4) == Data("WEBP".utf8) ? .picture : .none
    }

    static func parseTeams(_ data: Data) -> [Team]? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["teams"] as? [[String: Any]] else { return nil }
        return rows.compactMap { t in
            guard let key = t["key"] as? String, isKey(key), let label = t["label"] as? String, !NewProject.trimmed(label).isEmpty else { return nil }
            return Team(key: key, label: label, blurb: t["blurb"] as? String ?? "", count: t["count"] as? Int ?? 0,
                        group: (t["group"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 },
                        picture: t["picture"] as? Bool ?? false,
                        look: Look(t["look"] as? [String: Any]))
        }
    }

    static func parseDetail(_ data: Data) -> Detail? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let team = obj["team"] as? [String: Any], let key = team["key"] as? String, isKey(key),
              let rows = obj["members"] as? [[String: Any]] else { return nil }
        // The lead is the team's own `lead` slot (the board's leadSlot), read from the reply, not guessed per row.
        guard let lead = team["lead"] as? String, !lead.isEmpty else { return nil }
        let members: [Member] = rows.compactMap { m in
            guard let slot = m["slot"] as? String, !slot.isEmpty, let title = m["title"] as? String else { return nil }
            return Member(slot: slot, title: title, name: m["name"] as? String ?? "", isLead: slot == lead,
                          portrait: m["portrait"] as? Bool == true)
        }
        // The board refuses a team without exactly one lead; so does the phone, rather than make one Create would refuse.
        guard !members.isEmpty, members.filter(\.isLead).count == 1, members.first?.isLead == true,
              Set(members.map(\.slot)).count == members.count else { return nil }
        let project = team["project"] as? [String: Any]
        return Detail(key: key, label: team["label"] as? String ?? key, purpose: team["purpose"] as? String ?? "",
                      caution: (team["caution"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 },
                      projectName: (project?["name"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 },
                      projectGoal: (project?["goal"] as? String).flatMap { NewProject.trimmed($0).isEmpty ? nil : $0 },
                      members: members)
    }

    // The project a team is made into (kosmos#11189): its goal, and the team's key, which gives it the team's icon and colour.
    // The key goes only when it also fits the board's team-key pattern (no leading "-").
    static func projectDraft(_ d: Detail, name: String) -> NewProject.Draft {
        NewProject.Draft(name: name, description: d.projectGoal ?? "", fromTeam: isTeamLookKey(d.key) ? d.key : nil)
    }
    static func isTeamLookKey(_ k: String) -> Bool { isKey(k) && !k.hasPrefix("-") }

    // The desktop's tcFillProjects: the team's project name (else its label), and the first free "<name> N" when a project
    // by that name exists already, since the board refuses a project whose folder is taken.
    static let projectNameCap = 100
    static func newProjectName(_ d: Detail, taken: [String]) -> String { projectNames(d, taken: taken, count: 1)[0] }
    // The free name and the next ones after it, for the desktop's retry when the board answers folder_taken (a project
    // renamed keeps its folder, so a free name can still be refused): TC_PROJECT_NAME_TRIES (5) more after the first.
    static let projectNameTries = 5
    static func projectNames(_ d: Detail, taken: [String], count: Int) -> [String] {
        let base = d.projectName ?? d.label
        let names = Set(taken.map { NewProject.trimmed($0).lowercased() })
        var out: [String] = []
        var wanted = base
        var next = 2
        while names.contains(wanted.lowercased()) && next < projectNameCap { wanted = base + " \(next)"; next += 1 }
        out.append(wanted)
        while out.count < count { out.append(base + " \(next)"); next += 1 }
        return out
    }
    static func folderTaken(_ body: Data?) -> Bool {
        (body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })?["code"] as? String == "folder_taken"
    }

    enum ProjectChoice: Hashable { case new, none, existing(String) }

    // names: every slot to the name on its row (the board refuses a request that leaves one out).
    static func specsRequest(mac: URL, key: String, names: [String: String], project: String?, model: String, check: Bool) -> URLRequest? {
        guard isKey(key) else { return nil }
        var b: [String: Any] = ["names": names, "check": check]
        if let project { b["project"] = project }
        if !model.isEmpty { b["model"] = model }
        guard let data = try? JSONSerialization.data(withJSONObject: b) else { return nil }
        var r = URLRequest(url: URL(string: "/api/teams/seeded/\(key)/specs", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = data
        return r
    }

    struct Spec: Equatable {
        let slot: String
        let session: String
        let name: String
        let body: Data            // the member's create body, as the board built it
    }
    enum SpecsAnswer: Equatable { case specs([Spec]), refused(String), unknown }
    static func specsAnswer(status: Int, body: Data?) -> SpecsAnswer {
        if status == 0 { return .unknown }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if (200...299).contains(status), let rows = obj?["specs"] as? [[String: Any]] {
            let specs: [Spec] = rows.compactMap { s in
                guard let slot = s["slot"] as? String, let session = s["session"] as? String, Board.isAgentSession(session),
                      var spec = s["spec"] as? [String: Any], let name = spec["name"] as? String else { return nil }
                spec["notifyCreated"] = true   // the desktop's "Let Kosmos know an agent was created", on by default
                guard let data = try? JSONSerialization.data(withJSONObject: spec) else { return nil }
                return Spec(slot: slot, session: session, name: name, body: data)
            }
            return specs.count == rows.count && !specs.isEmpty ? .specs(specs) : .unknown
        }
        if let e = obj?["error"] as? String, !NewProject.trimmed(e).isEmpty { return .refused(NewTeam.sentence(e)) }
        return status >= 500 ? .unknown : .refused(NewAgent.fallback)
    }

    static func memberRequest(mac: URL, spec: Spec) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/agents", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = spec.body
        return r
    }

    // The board's refusals here are lower-case clauses ("give the Writer a name"): capitalised and ended with a full stop,
    // by the one function New Project uses too (kosmos#8837).
    static func sentence(_ s: String) -> String { NewProject.sentence(s) }

    enum State: Equatable { case waiting, making, made(session: String, shownAs: String), failed(String), afterLead }
}
