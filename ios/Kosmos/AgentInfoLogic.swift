import Foundation

// kosmos#7267 (Josh, 2026-10-26 18:26, TestFlight build 4): the agent "i" button opened the board's agent page, which
// repeated the conversation in an unstyled view. It now opens a native page that is the agent's Profile and its AI
// Settings, switched by a segmented control, the board's two buttons under Direct Message (#4550). What the phone can
// do here is what the board's routes let a phone session do without a step-up (none of these routes asks for one);
// switching provider, model or account, the Terminal and Remove stay on the computer, behind one row.
// The decisions are here (tested in LogicTests/agentinfo); AgentInfoView.swift draws them.
extension Board {
    // One agent's row of GET /api/status, the fields this page reads beyond Board.Agent's.
    struct AgentDetails: Equatable {
        let session: String
        let name: String
        let role: String?
        // True when `role` is the person's saved choice (profile.role), false when it is the file's parsed line.
        var roleChosen = true
        let reportsTo: String?   // a session, or nil when the agent reports to the person
        let runner: String       // "" for Claude, else codex, gemini, grok, antigravity, muse (engine/status.js)
        let modelName: String?
        let plannedModelName: String?
        let settingModelName: String?
        let neverRecorded: Bool
        let accountProvider: String?
        let accountLabel: String?
        let running: Bool
        // kosmos#8626: the board offers a provider switch only for an agent it names as its own (paintProviderPicker's
        // `usable`: isNamedOurs and not neverRecorded). Absent is read as false, so an older board offers nothing.
        var isNamedOurs = false
        // The board's "is it running" for the model line (cardStOf(a).pres === 'off'): the state "stopped", which a live
        // pane can carry while `running` is still true (review 1).
        var stopped = false
    }

    static func parseAgentDetails(_ data: Data, session: String) -> AgentDetails? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["agents"] as? [[String: Any]],
              let row = rows.first(where: { ($0["sessionName"] as? String) == session })
        else { return nil }
        func text(_ v: Any?) -> String? { (v as? String).flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 } }
        let profile = row["profile"] as? [String: Any]
        let account = row["account"] as? [String: Any]
        return AgentDetails(
            session: session,
            name: text(row["name"]) ?? session,
            // The person's saved role first, then the line parsed out of the instruction file, as the board reads it
            // (review 2: the parsed line alone made a saved role look undone, and a name-only save sent it back).
            role: text(profile?["role"]) ?? text(row["role"]),
            roleChosen: text(profile?["role"]) != nil,
            reportsTo: text(profile?["reportsTo"]),
            runner: (row["runner"] as? String) ?? "",
            modelName: text(row["modelName"]),
            plannedModelName: text(row["plannedModelName"]),
            settingModelName: text(row["settingModelName"]),
            neverRecorded: (row["neverRecorded"] as? Bool) == true,
            accountProvider: text(account?["provider"]),
            // The board's acctParenthetical: name, else email, else "API key ending ..", else the folder's label.
            accountLabel: text(account?["name"]) ?? text(account?["email"])
                ?? text(account?["keyTail"]).map { "API key ending " + $0 } ?? text(account?["label"]),
            running: (row["running"] as? Bool) != false,
            isNamedOurs: (row["isNamedOurs"] as? Bool) == true,
            // The board's cardStOf presence off: stopped, or a restart that did not come back (#4006).
            stopped: (row["state"] as? String) == "stopped"
                || ((row["state"] as? String) == "needs_you" && ((row["disruption"] as? [String: Any])?["failed"] as? Bool) == true))
    }

    // The board's modelLine (web/index.html), with no tense: an attribute of the agent, as on its card (Mona Lisa's
    // 2026-08-19 ruling there). A stopped agent is named by what it will start on when the job says.
    static func modelLine(_ d: AgentDetails) -> String {
        let name = (d.stopped ? d.plannedModelName : nil) ?? d.modelName ?? d.plannedModelName
        func starts(_ s: String, _ pattern: String) -> Bool { s.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        if d.runner == "codex" && d.accountProvider == "alibaba" {
            return name.map { starts($0, "qwen") ? $0 : "Qwen " + $0 } ?? "Qwen"
        }
        if d.runner == "codex" { return name.map { starts($0, "^(gpt|openai|codex)\\b") ? $0 : "OpenAI " + $0 } ?? "OpenAI Codex" }
        if d.runner == "gemini", let name, !d.stopped, let set = d.settingModelName { return name + " (set to " + set + ")" }
        if d.runner == "gemini" || d.runner == "grok" { return name ?? (d.runner == "gemini" ? "Gemini" : "Grok") }
        if d.runner == "antigravity" { return name ?? "Gemini (Google subscription)" }
        if d.runner == "muse" { return name ?? "Meta Muse" }
        guard let name else { return d.neverRecorded ? "Made before Kosmos recorded this" : d.isNamedOurs ? "No model recorded: set it in AI Settings" : "No model recorded" }
        return starts(name, "^claude") ? name : "Claude " + name
    }
    // kosmos#8667 review 3: the line as the AI Settings segment shows it, as the board's Runs on box (runsOnLine) does:
    // inside AI Settings, the no-model line drops its "set it in AI Settings".
    static func aiSettingsModelLine(_ d: AgentDetails) -> String {
        let line = modelLine(d)
        return line == "No model recorded: set it in AI Settings" ? "No model recorded" : line
    }

    // The board's roleLine: a chosen role as written; a role parsed from the instruction file is matched against the
    // role catalogue's own labels (GET /api/roles `roles[].label`, case folded) and, when it is not one of them, given a
    // capital first letter only (never title case: "SEO specialist" stays so). Review 3: the raw parsed line put
    // "project manager" into the saved profile on a name-only save.
    static func roleLine(_ d: AgentDetails, titles: [String: String]?) -> String? {
        guard let role = d.role else { return nil }
        if d.roleChosen { return role }
        if let known = titles?[role.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()] { return known }
        return role.prefix(1).uppercased() + role.dropFirst()
    }
    // GET /api/roles: label (lower-cased) to label, nil when none could be read (the board's learnRoleTitles).
    static func parseRoleTitles(_ data: Data) -> [String: String]? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let roles = obj["roles"] as? [[String: Any]] else { return nil }
        var m: [String: String] = [:]
        for r in roles { if let l = r["label"] as? String, !l.isEmpty { m[l.lowercased()] = l } }
        return m.isEmpty ? nil : m
    }

    // The provider's mark beside the model (the board's own marks, kept equal to the board's by LogicTests/room), by the runner.
    static func runnerMark(_ d: AgentDetails) -> String? {
        switch d.runner {
        case "": return "MarkClaude"
        case "codex": return d.accountProvider == "alibaba" ? "MarkQwen" : "MarkOpenAI"
        case "gemini", "antigravity": return "MarkGemini"
        case "grok": return "MarkGrok"
        case "muse": return "MarkMeta"
        default: return nil
        }
    }

    // "Reports to" in the board's words: the person until somebody is picked (its hint, "Until you pick somebody, that
    // is you."), else the agent's shown name.
    static func reportsToWords(_ d: AgentDetails, names: [String: String]) -> String {
        guard let to = d.reportsTo else { return "You" }
        return names[to] ?? to
    }

    // An agent whose session name the phone will not put in a request path (a found tmux session like "Angel"):
    // nothing on this page can be read or changed from here, and it says so instead of "could not reach" (review 4).
    static func agentPageOnBoardOnly(_ name: String) -> String { "\(name)\u{2019}s settings can be changed on your computer\u{2019}s board." }

    // MARK: Name and role (PUT /api/agent/<n>/profile, the board's Save under Profile)

    static let profileFieldMax = 80   // the route's cap on both, in UTF-16 units (a JS string's length)
    // At most 80 UTF-16 units, cut between whole characters, so what is sent is what the route keeps (review 2).
    static func capped(_ s: String) -> String {
        var out = ""
        for ch in s {
            if out.utf16.count + String(ch).utf16.count > profileFieldMax { break }
            out.append(ch)
        }
        return out
    }
    static func profileSaveRequest(mac: URL, session: String, name: String, role: String, shownName: String) -> URLRequest? {
        // Cut to the route's 80, as the board's Save does (review 1: refusing here read as "could not reach").
        let n = capped(name.trimmingCharacters(in: .whitespacesAndNewlines))
        let r0 = capped(role.trimmingCharacters(in: .whitespacesAndNewlines))
        guard isAgentSession(session), !n.isEmpty else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/profile", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "PUT"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        // As the board's Save: the name only when it was changed, so an unchanged one is never re-checked for a clash.
        var body: [String: Any] = ["role": r0]
        if n != shownName { body["displayName"] = n }
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        return r
    }
    // Saved (with the board's sentence), or the route's own reason, or no answer (never "saved" on a body this build
    // cannot read).
    enum ProfileSave: Equatable { case saved(String), refused(String), noAnswer }
    // `running`: the agent's pane is up (the board's CURRENT.running !== false). `before`: the name the box was filled
    // with; `typed`: the name sent.
    static func profileSaveResult(status: Int, body: Data?, running: Bool = true, before: String = "", typed: String = "") -> ProfileSave {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if status == 200, let obj { return .saved(profileSavedSentence(obj, running: running, before: before, typed: typed)) }
        // A 200 this build cannot read may still have saved (review 4): say it cannot tell, never that it failed.
        if status == 200 { return .refused("We could not tell whether that saved. Look again in a moment.") }
        if let e = obj?["error"] as? String, !e.isEmpty { return .refused(sentence(e)) }
        return status == 0 ? .noAnswer : .refused("We could not save that.")
    }

    // The board's sentence after Save (web/index.html, the d-role save: #406, #2829, #336), word for word, except where
    // the board puts a Restart button beside it: the phone has no restart here, so it says where it is.
    static func profileSavedSentence(_ saved: [String: Any], running: Bool, before: String, typed: String) -> String {
        let ren = saved["renamed"] as? [String: Any]
        let changed = (ren?["changed"] as? Bool) == true
        let renameTo = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        let said = ((ren?["was"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let was = said.isEmpty ? before.trimmingCharacters(in: .whitespacesAndNewlines) : said   // the board's ren.was || wasCalled
        let edited = renameTo != before.trimmingCharacters(in: .whitespacesAndNewlines)
        if changed && running && edited && !was.isEmpty && was != renameTo {
            return "Saved. \(was) will not answer to \(renameTo) until you restart it. You can restart it from your computer."
        }
        // As the board: the rename's sentence first, then the reports-to half overrides it unless the rename changed the
        // file (review 5: both could-not ends on the reports-to reason there).
        var line = "Saved."
        if let ren {
            if changed {
                line = running ? "Saved. Its instructions say the new name too, so restart it when you are ready and it will know."
                               : "Saved. It will know its new name when it next starts."
            } else if (ren["ok"] as? Bool) == false, let why = ren["because"] as? String, !why.isEmpty {
                line = "Saved here, but \(why)."
            }
        }
        if let rep = saved["reports"] as? [String: Any], !changed {
            if rep["state"] as? String == "told" {
                line = running ? "Saved. They are running on what they read when they started, so restart them to use it now. You can restart them from your computer."
                               : "Saved."
            } else if rep["state"] as? String == "could_not", let why = rep["because"] as? String, !why.isEmpty {
                line = "Saved here, but \(why)."
            }
        }
        return line
    }

    // MARK: Instructions and skills, read only here

    // Each request with its route written out, so server.ios-routes-6838.test.js can read it and check the board has it.
    static func instructionsRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/instructions", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    static func skillsRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/skills", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    static func rolesRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/roles", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }
    // GET .../instructions: "" when the agent has none yet (no file: exists false AND editable, engine/instructions.js
    // read), nil when the answer or the file cannot be read (exists false and not editable: a link, too big, not text).
    static func parseInstructions(_ data: Data) -> String? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        if (obj["exists"] as? Bool) == false { return (obj["editable"] as? Bool) == true ? "" : nil }
        return obj["text"] as? String
    }
    // GET .../skills: the skills (key and name; two may share a name), nil when the answer cannot be read or says it
    // could not.
    struct Skill: Equatable, Identifiable { let key: String; let name: String; var id: String { key } }
    static func parseSkills(_ data: Data) -> [Skill]? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              (obj["ok"] as? Bool) != false, let list = obj["skills"] as? [[String: Any]] else { return nil }
        return list.compactMap { x in
            guard let name = x["name"] as? String, !name.isEmpty else { return nil }
            return Skill(key: (x["key"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? name, name: name)
        }
    }

    // kosmos#7840: what the Profile says when it has no instructions or skills to show, so the person learns why
    // instead of one fixed sentence. The board's own reason is its `because`, else its `error` (as the Files section
    // reads it; the desktop's skills read uses `because` only).
    // got: the value. refused: the board's own words for why not, on a 200 or a 404 (Board.answerStands).
    // unanswered: nothing came back, the phone was not let in (401, 403: a gate, or the seconds after the computer
    // restarts), the board failed for now (5xx, 408, 429, any other 4xx, or the skills route's 200 {ok:false} folder
    // read), or a body with no words of its own.
    enum ProfileRead<T: Equatable>: Equatable { case got(T), refused(String), unanswered(String) }
    // No answer at all: the page's own wording for its computer, with the way to try again.
    static let macNoAnswer = "We could not reach your computer just now. Pull down to try again."
    // A body with no words of its own, or one the phone cannot read: said as the phone, with no status number.
    static let profileCannotRead = "We cannot read this right now."
    /* An answer that is not the value: the board's own words for this agent are a refusal, a gate or a failure for now
       is unanswered (so a value already shown is kept). */
    static func notTheValue<T: Equatable>(_ data: Data, status: Int) -> ProfileRead<T> {
        if status == 401 || status == 403 { return .unanswered(phoneShutOut) }
        guard let words = boardReason(data) else { return .unanswered(profileCannotRead) }
        // The board's words replace a value shown only when the answer says what the thing is now (Board.answerStands,
        // kosmos#7842): a 5xx, 408, 429 or other 4xx keeps it, its words said only when nothing is shown.
        return answerStands(status) ? .refused(words) : .unanswered(words)
    }
    // The board's own words for why not: its `because`, else its `error`, as a sentence; nil when it gave none.
    static func boardReason(_ data: Data) -> String? {
        let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        let said = [obj?["because"] as? String, obj?["error"] as? String].compactMap { $0 }
            .first { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        let words = sentence(said)
        return words.isEmpty ? nil : words
    }
    static func instructionsRead(_ res: (Data, HTTPURLResponse)?) -> ProfileRead<String> {
        guard let r = res else { return .unanswered(macNoAnswer) }
        let (data, http) = r
        if http.statusCode == 200, let text = parseInstructions(data) { return .got(text) }
        return notTheValue(data, status: http.statusCode)
    }
    static func skillsRead(_ res: (Data, HTTPURLResponse)?) -> ProfileRead<[Skill]> {
        guard let r = res else { return .unanswered(macNoAnswer) }
        let (data, http) = r
        if http.statusCode == 200, let list = parseSkills(data) { return .got(list) }
        /* The skills route's 200 {ok:false} is its folder read failing (engine/skills.js), a read error for now rather
           than a decision about the agent: a list shown is kept. */
        if http.statusCode == 200, let words = boardReason(data) { return .unanswered(words) }
        return notTheValue(data, status: http.statusCode)
    }
    /* What a section shows after a read: the board's value, or its own reason replacing what was shown; with no real
       answer, a value already shown is kept (a phone loses its connection, or meets a relay's error page, far more than
       a desk page does) and the reason is given only when there is nothing to show. Returns (value, reason), one nil. */
    static func profileNext<T: Equatable>(shown: T?, read: ProfileRead<T>) -> (T?, String?) {
        switch read {
        case .got(let v): return (v, nil)
        case .refused(let why): return (nil, why)
        case .unanswered(let why): return shown == nil ? (nil, why) : (shown, nil)
        }
    }

    // MARK: Fresh start (POST .../compact or .../clear, the board's memoryCommand)

    enum FreshStart: String { case compact, clear }
    // The board's changeDialog, word for word (web/index.html d-compact-go, d-clear-go).
    static func freshConfirm(_ which: FreshStart, name: String) -> (title: String, small: String, go: String) {
        switch which {
        case .compact:
            return ("Compact \(name)\u{2019}s memory?",
                    "\(name) summarises this session to make room and keeps going. Fine detail from earlier in the session may be lost. What it agreed to stays. Its instructions are not read again, so a changed file still needs a restart.",
                    "Compact \(name)\u{2019}s memory")
        case .clear:
            return ("Clear \(name)\u{2019}s memory?",
                    "\(name) forgets this session. Anything it was part way through ends, including anything it agreed to and has not done yet. Its instructions and its files are untouched, and not read again; a changed file still needs a restart.",
                    "Clear \(name)\u{2019}s memory")
        }
    }
    static func freshRequest(mac: URL, session: String, _ which: FreshStart) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        switch which {
        case .compact:
            var r = URLRequest(url: URL(string: "/api/agent/\(session)/compact", relativeTo: mac)!.absoluteURL)
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "Accept")
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            return r
        case .clear:
            var r = URLRequest(url: URL(string: "/api/agent/\(session)/clear", relativeTo: mac)!.absoluteURL)
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "Accept")
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            return r
        }
    }
    // The board's sentence after a press, and whether it went (memoryCommand).
    static func freshResult(_ which: FreshStart, status: Int, body: Data?) -> (sentence: String, ok: Bool) {
        guard status != 0, let obj = body.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }) else {
            return ("We could not reach Kosmos.", false)
        }
        let d = obj["delivery"] as? [String: Any]
        // A refusal before any delivery (no such agent, its window unreachable): the route's own words (review 1).
        if d == nil, let e = obj["error"] as? String, !e.isEmpty { return (sentence(e), false) }
        if (d?["state"] as? String) == "could_not" || d == nil {
            return ((d?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "It could not be done just now.", false)
        }
        let lead = which == .compact ? "Asked it to compact. " : "Asked it to clear. "
        let note = (d?["paneNote"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "It does this the moment it is between tasks."
        return (lead + note, true)
    }
}

// MARK: Switch provider (kosmos#8626: POST /api/agent/<n>/provider, the board's changeProviderNow)
//
// The phone offers what the board's own picker offers, from the same three reads and with the same rules:
// GET /api/accounts (paintKeyedProviderOptions, claudeNoTarget, openaiAllDead, fillSwitchAccounts), GET /api/roles
// `models` (fillSwitchModel's Claude list) and GET /api/accounts/openai/models?dir= (its OpenAI list). The board stays
// the place for the rest: Gemini by Google subscription, Meta Muse, and the vendors behind Claude Code (DeepSeek, GLM,
// MiniMax, Kimi, AWS Bedrock) each carry a gate of their own there, so the phone does not offer them and says where they are.
extension Board {
    enum SwitchProvider: String, CaseIterable, Identifiable {
        case anthropic, openai, google, xai, alibaba
        var id: String { rawValue }
        // The board's own option words (web/index.html, the d-provider menu).
        var label: String {
            switch self {
            case .anthropic: return "Anthropic / Claude"
            case .openai: return "OpenAI (ChatGPT)"
            case .google: return "Google Gemini (API key)"
            case .xai: return "xAI Grok"
            case .alibaba: return "Alibaba Qwen"
            }
        }
        // kosmos#8635: its logo in the "Switch to" menu, the same asset the Runs on row draws for an agent on it
        // (runnerMark), so a provider looks the same on the menu and on the agent once it has switched.
        var mark: String {
            switch self {
            case .anthropic: return "MarkClaude"
            case .openai: return "MarkOpenAI"
            case .google: return "MarkGemini"
            case .xai: return "MarkGrok"
            case .alibaba: return "MarkQwen"
            }
        }
        // The dialog's title word (changeProviderNow's dialog `label`): the company for Claude, as the board says it.
        var titleWord: String { self == .anthropic ? "Anthropic" : word }
        // The word for it inside a sentence, as the board's switch dialog uses (switchFamilyNote's fromWord/toWord).
        var word: String {
            switch self {
            case .anthropic: return "Claude"
            case .openai: return "OpenAI"
            case .google: return "Gemini"
            case .xai: return "Grok"
            case .alibaba: return "Qwen"
            }
        }
    }

    // The board's providerOf, on the fields /api/status sends: a provider id, which may be one the phone does not offer.
    static func providerOf(_ d: AgentDetails) -> String {
        switch d.runner {
        case "codex": return d.accountProvider == "alibaba" ? "alibaba" : "openai"
        case "gemini": return "google"
        case "grok": return "xai"
        case "antigravity": return "antigravity"
        case "muse": return "meta"
        default:
            if let p = d.accountProvider, ["deepseek", "glm", "minimax", "kimi", "bedrock"].contains(p) { return p }
            return "anthropic"
        }
    }
    static func providerWord(_ id: String) -> String {
        if let p = SwitchProvider(rawValue: id) { return p.word }
        switch id {
        case "antigravity": return "Gemini (Google subscription)"
        case "meta": return "Meta Muse"
        case "deepseek": return "DeepSeek"
        case "glm": return "Z.ai GLM"
        case "minimax": return "MiniMax"
        case "kimi": return "Kimi"
        case "bedrock": return "AWS Bedrock"   // #9760
        default: return id
        }
    }

    // One row of GET /api/accounts that a switch could land on.
    struct SwitchAccount: Equatable, Identifiable {
        let dir: String
        let label: String
        let isDefault: Bool
        var id: String { dir }
    }
    // The answer to GET /api/accounts, or nil when it could not be read (the board's ACCOUNTS_UNREADABLE).
    static func parseSwitchAccounts(_ data: Data?) -> [[String: Any]]? {
        guard let data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["accounts"] as? [[String: Any]] else { return nil }
        return rows
    }
    // The board's acctProvider.
    static func accountProviderOf(_ a: [String: Any]) -> String {
        let p = ((a["provider"] as? String) ?? "").lowercased()
        if p == "antigravity" || (a["authMode"] as? String) == "antigravity" { return "antigravity" }
        if p == "meta" || (a["authMode"] as? String) == "muse" { return "meta" }
        return ["openai", "google", "xai", "alibaba", "deepseek", "glm", "minimax", "kimi", "bedrock"].contains(p) ? p : "anthropic"
    }
    // The board's list filter (fillSwitchAccounts, claudeNoTarget): a live check that is not 'none', not marked
    // unofferable, and for Claude one that shares the agents' history (memoryShared, #5091). A rejected or signed-out
    // BADGE does not remove a row here: the board still lists it, as Move does (review 1, finding 5).
    private static func listed(_ a: [String: Any], for provider: SwitchProvider) -> Bool {
        guard accountProviderOf(a) == provider.rawValue else { return false }
        if ((a["connection"] as? [String: Any])?["state"] as? String) == "none" { return false }
        if (a["offerable"] as? Bool) == false { return false }
        if provider == .anthropic && (a["memoryShared"] as? Bool) != true { return false }
        return true
    }
    // The board's acctOfferableTarget, which only Gemini, Grok and Qwen's place in the provider menu also need
    // (paintKeyedProviderOptions' `has`): a rejected or signed-out badge does not count there.
    private static func offerableTarget(_ a: [String: Any]) -> Bool {
        guard let c = a["connection"] as? [String: Any] else { return true }
        if let badge = c["badge"] as? String { return badge != "rejected" && badge != "signed_out" }
        return (c["state"] as? String) != "none"
    }
    // The board's acctPrimaryName: a chosen name first, then for Qwen its own words, then email, key tail, label.
    static func accountName(_ a: [String: Any]) -> String {
        func text(_ k: String) -> String? { (a[k] as? String).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { $0.isEmpty ? nil : $0 } }
        if let n = text("name") { return n }
        let p = ((a["provider"] as? String) ?? "").lowercased()
        if p == "alibaba" {
            if (a["local"] as? Bool) == true { return "Qwen on this computer" }
            if let host = text("baseUrl").flatMap({ URL(string: $0)?.host }), !host.isEmpty { return host }
            return text("label") ?? "Qwen endpoint"
        }
        // #9760: not bedrock, whose account is an AWS profile with no key tail; it falls through to its label.
        let keyed = ["openai", "google", "xai", "deepseek", "glm", "minimax", "kimi"].contains(p)
        return text("email") ?? (keyed ? text("keyTail").map { "API key ending " + $0 } : nil) ?? text("label") ?? text("dir") ?? ""
    }
    // Review 2: two rows must never read alike (the board's accountQualifiers), and a live check that came back unknown
    // says so (fillSwitchAccounts' labelOf). The qualifier here is the row's other detail (email, key tail, then its
    // folder's last part), which keeps rows apart; its exact words can differ from the board's.
    static func switchAccounts(_ rows: [[String: Any]], for provider: SwitchProvider) -> [SwitchAccount] {
        let kept = rows.filter { listed($0, for: provider) }.filter { (($0["dir"] as? String) ?? "").isEmpty == false }
        let names = kept.map { accountName($0) }
        var seen: [String: Int] = [:]
        for n in names { seen[n.lowercased(), default: 0] += 1 }
        let out: [SwitchAccount] = zip(kept, names).map { a, name in
            func text(_ k: String) -> String? { (a[k] as? String).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { $0.isEmpty ? nil : $0 } }
            let dir = a["dir"] as! String
            var label = name
            if (seen[name.lowercased()] ?? 0) > 1 {
                let other = [text("email"), text("keyTail").map { "API key ending " + $0 }, Optional((dir as NSString).lastPathComponent)]
                    .compactMap { $0 }.first { $0.lowercased() != name.lowercased() } ?? dir
                label += " (" + other + ")"
            }
            if ((a["connection"] as? [String: Any])?["state"] as? String) == "unknown" { label += " (could not check just now)" }
            return SwitchAccount(dir: dir, label: label, isDefault: (a["isDefault"] as? Bool) == true)
        }
        // Review 3: when even the qualifier clashes (one email, two folders named alike), the whole folder, which is unique.
        var count: [String: Int] = [:]
        for r in out { count[r.label.lowercased(), default: 0] += 1 }
        return out.map { r in
            guard (count[r.label.lowercased()] ?? 0) > 1 else { return r }
            let name = zip(kept, names).first { ($0.0["dir"] as? String) == r.dir }?.1 ?? r.label
            let unknown = r.label.hasSuffix(" (could not check just now)") ? " (could not check just now)" : ""
            return SwitchAccount(dir: r.dir, label: name + " (" + r.dir + ")" + unknown, isDefault: r.isDefault)
        }
    }
    // Which providers the phone offers this agent: every one with an account it could land on, never its own (the
    // board refuses a no-op), and nothing at all for an agent the board would not let you switch.
    static func switchTargets(_ d: AgentDetails, accounts rows: [[String: Any]], landed: String? = nil) -> [SwitchProvider] {
        guard d.isNamedOurs, !d.neverRecorded else { return [] }
        let current = landed ?? providerOf(d)
        if current == "meta" { return [] }   // the board: moving an agent on Meta Muse is not offered yet
        return SwitchProvider.allCases.filter { p in
            guard p.rawValue != current else { return false }
            let list = rows.filter { listed($0, for: p) }
            // Gemini, Grok and Qwen need a row the board's provider menu would also count (acctOfferableTarget).
            if p == .google || p == .xai || p == .alibaba { return list.contains(where: offerableTarget) }
            return !list.isEmpty
        }
    }
    // What the section says when it offers nothing, in the board's words where the board has them.
    static func switchNothingLine(_ d: AgentDetails) -> String {
        if providerOf(d) == "meta" { return "Moving an agent on Meta Muse to another provider is not offered yet." }
        // Review 2: about what THIS PHONE can offer, since the board can offer more (Gemini by subscription, the vendors).
        return "There is nothing this phone can switch it to. Its board on your computer lists every provider it can move to, and you can add new ones there in Settings, AI Models."
    }

    // The model menu (fillSwitchModel): Claude's from /api/roles, OpenAI's per account; the rest pick their own.
    struct SwitchModel: Equatable, Identifiable {
        let key: String   // "" is "let OpenAI choose"
        let label: String
        let isDefault: Bool
        var id: String { key }
    }
    static func parseSwitchModels(_ data: Data?, openai: Bool) -> [SwitchModel] {
        guard let data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [] }
        if openai && (obj["ok"] as? Bool) != true { return [] }
        let list = (obj["models"] as? [[String: Any]] ?? []).compactMap { m -> SwitchModel? in
            guard let key = m["key"] as? String, !key.isEmpty else { return nil }
            return SwitchModel(key: key, label: (m["label"] as? String) ?? key, isDefault: (m["default"] as? Bool) == true)
        }
        if openai && !list.isEmpty { return [SwitchModel(key: "", label: "Let OpenAI choose (recommended)", isDefault: true)] + list }
        return list
    }

    static func accountsRequest(mac: URL) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/accounts", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    static func openaiModelsRequest(mac: URL, dir: String) -> URLRequest? {
        // A SITES entry in server.ios-routes-6838.test.js, as the other requests that carry a query.
        var c = URLComponents(url: URL(string: "/api/accounts/openai/models", relativeTo: mac)!.absoluteURL, resolvingAgainstBaseURL: false)
        c?.percentEncodedQueryItems = [URLQueryItem(name: "dir", value: dir.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")]
        guard let url = c?.url else { return nil }
        var r = URLRequest(url: url)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    // The board's body: what is on screen is what is sent (the account whenever a menu shows), and whether a person
    // chose it travels separately; a model only for Claude and OpenAI, and never the "let OpenAI choose" row.
    static func providerSwitchRequest(mac: URL, session: String, to provider: SwitchProvider, account: String?,
                                      picked: Bool, model: String?) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var body: [String: Any] = ["provider": provider.rawValue, "account": account ?? NSNull(), "picked": picked && account != nil]
        if let model, !model.isEmpty, provider == .anthropic || provider == .openai { body["model"] = model }
        guard let json = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/provider", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = json
        return r
    }
    // The route's own sentence, as the board shows it (msg.textContent = out.because): it says what came across and what
    // did not. `ok` only for outcome "changed"; a partial is saved but not running on the new provider yet.
    // Review 3: no answer (or one that is not the route's) never says "nothing was switched": the request may have
    // landed and the restart run. It says it cannot tell, and where to look.
    static let switchUnknown = "We did not get an answer, so we cannot tell whether it switched. Pull down to see what it runs on now."
    static func providerSwitchResult(status: Int, body: Data?) -> (sentence: String, ok: Bool) {
        guard status != 0, let obj = body.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }) else {
            return (switchUnknown, false)
        }
        let because = (obj["because"] as? String).flatMap { $0.trimmingCharacters(in: .whitespaces).isEmpty ? nil : $0 }
            ?? (obj["error"] as? String).map(sentence)
        if (200..<300).contains(status), (obj["outcome"] as? String) == "changed" { return (because ?? "Switched.", true) }
        // A refusal (4xx, outcome refused) wrote nothing (server.js checks before any write); anything else may have.
        let refused = (obj["outcome"] as? String) == "refused" || (400..<500).contains(status)
        return (because ?? (refused ? "That did not work, so nothing was switched." : switchUnknown), false)
    }
    // The provider the route says it is now starting on, for the page to use until /api/status catches up with the
    // restart (the board patches CURRENT the same way). Review 6: only when it did restart: outcome changed, or the
    // #5091 partial with restarted true. A switch saved but not started is not moving anywhere until someone starts it.
    static func providerSwitchLanded(status: Int, body: Data?) -> String? {
        guard (200..<300).contains(status), let obj = body.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }) else { return nil }
        let outcome = (obj["outcome"] as? String) ?? ""
        guard outcome == "changed" || (outcome == "partial" && (obj["restarted"] as? Bool) == true) else { return nil }
        return (obj["provider"] as? String).flatMap { $0.isEmpty ? nil : $0 }
    }

    // What the person is told before the switch: the board's switchFamilyNote, word for word, for the providers the
    // phone offers (no vendor behind Claude Code is a target here, but one can be where the agent comes FROM).
    static func switchCrossesFamily(_ from: String, _ to: String) -> Bool {
        func claudeSide(_ p: String) -> Bool { ["anthropic", "deepseek", "glm", "minimax", "kimi", "bedrock"].contains(p) }
        func vendor(_ p: String) -> Bool { ["deepseek", "glm", "minimax", "kimi", "bedrock"].contains(p) }
        if from.isEmpty || to.isEmpty || from == to { return false }
        if claudeSide(from) != claudeSide(to) || vendor(from) || vendor(to) { return true }
        func runnerOf(_ p: String) -> String { p == "alibaba" ? "openai" : p }
        return !claudeSide(from) && runnerOf(from) != runnerOf(to)
    }
    static func switchNote(from: String, to: SwitchProvider, name: String) -> String {
        let fromWord = providerWord(from), toWord = to.word
        // Review 2: within one family, the board's own words (its d-provider-go dialog when switchFamilyNote is ''): the
        // past stays readable, and the conversation ends as on any restart.
        guard switchCrossesFamily(from, to.rawValue) else {
            return "\(name) keeps its name, its face, its instructions, its files, and everything it has done; its past stays readable. "
                + "It restarts, so this conversation ends, as it does on any restart."
        }
        func claudeSide(_ p: String) -> Bool { ["anthropic", "deepseek", "glm", "minimax", "kimi", "bedrock"].contains(p) }
        let notes = (claudeSide(from) && claudeSide(to.rawValue))
            ? "Its saved notes stay behind with \(fromWord) and do not come across; anything it only remembers from talking is lost."
            : (claudeSide(to.rawValue) || !claudeSide(from))
            ? "Any notes in its folder stay there; anything it only remembers from talking is lost. Any notes \(fromWord) saved for it stay behind there."
            : "Its saved notes are copied into its folder; anything it only remembers from talking is lost."
        return "\(name) keeps its name, its face, its instructions and its files, and restarts. "
            + "Its conversation does not come across: \(toWord) cannot read \(fromWord)\u{2019}s history. " + notes
    }
}

// MARK: Restart and remove (kosmos#8955: the board's Restart and Remove this agent, on the phone)
//
// The same routes, the same rules and the same words as the board's agent page (web/index.html): a restart is
// POST /api/agent/<n>/restart (rst-go), and it took only when the answer says outcome "restarted" (restartTook), never
// on the status alone; after it took, the phone waits until the agent is seen down and then up again
// (restartReadyWait) and says hello to wake it (sendWakeHello), claiming the hello only when it was placed. A removal is
// planned with GET /api/agent/<n>/removal (loadRemoval) and done with DELETE (rm-go).
extension Board {
    // restartCost, word for word: "nothing to lose" only when the agent said so recently (state clear, an empty list).
    static func restartCost(_ shown: String, _ rec: Commitments?) -> (small: String, list: [String]) {
        let list = rec?.items ?? []
        let state = rec?.state ?? "unknown"
        if state == "holding" && !list.isEmpty {
            return ("\(shown) is part way through \(list.count == 1 ? "one thing" : "\(list.count) things"). Restarting ends them, and they will not be picked up again.", list)
        }
        if state == "clear" && list.isEmpty { return ("\(shown) is not part way through anything.", []) }
        let because = rec?.because.flatMap { $0.isEmpty ? nil : $0 } ?? "we have not heard from them"
        return ("We cannot tell what \(shown) is part way through, because \(because). Restarting ends anything they had in flight.", list)
    }
    // The fresh-start button (freshStartLabel) and the dialog's title and two answers (openRestartModal, rst-keep).
    static func restartLabel(_ shown: String) -> String {
        let n = shown.trimmingCharacters(in: .whitespacesAndNewlines)
        return "Restart: stop and start \(n.isEmpty ? "it" : n)"
    }
    // The dialog's static line (rst-cost), true of every restart, after the per-agent cost.
    static let restartForgets = "They come back with nothing in their memory, and anything they were part way through ends, including anything they agreed to and have not done yet. Their instructions and their files are untouched."
    static func restartMessage(_ shown: String, _ rec: Commitments?) -> String {
        let cost = restartCost(shown, rec)
        return ([cost.small] + cost.list.map { "\u{2022} " + $0 } + ["", restartForgets]).joined(separator: "\n")
    }
    static func restartTitle(_ shown: String) -> String { "Restart \(shown)?" }
    static func restartGo(_ shown: String) -> String { "Restart \(shown)" }
    static let restartKeep = "Leave it running"

    static func restartRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/restart", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = Data("{}".utf8)   // a plain Restart: no cause, no job offer (the board's other callers send those)
        r.timeoutInterval = 60   // the computer answers when the restart is done, and may wait 25 s for the old session to stop
        return r
    }
    // restartTook and restartFailureLine. ok is true only for a restart that took.
    static func restartResult(status: Int, body: Data?) -> (ok: Bool, sentence: String?) {
        let out = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        // No answer, or a 5xx from something in between with no answer of the engine's: not a fact about the restart.
        guard status != 0, status < 500 || out != nil else { return (false, "We could not reach Kosmos to restart them.") }
        if (200..<300).contains(status), (out?["outcome"] as? String) == "restarted" { return (true, nil) }
        if status == 401 || status == 403, out?["outcome"] == nil { return (false, phoneShutOut) }
        let said = (out?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            ?? (out?["error"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "We could not restart them."
        let steps = (out?["steps"] as? [[String: Any]]) ?? []
        let failed = steps.filter { ($0["ok"] as? Bool) != true }.compactMap { $0["label"] as? String }
        let done = steps.filter { ($0["ok"] as? Bool) == true }.compactMap { $0["label"] as? String }
        return (false, sentence(said)
            + (failed.isEmpty ? "" : " What failed: " + failed.joined(separator: ", ") + ".")
            + (done.isEmpty ? "" : " What worked: " + done.joined(separator: ", ") + "."))
    }

    // restartReadyWait: 30 seconds, a look every 2, and ready only after the agent was seen not ready at least once (a
    // first look can still show the session about to die). Ready is restartedAndReady: seen, and not restarting.
    static let restartReadyWindow: TimeInterval = 30
    static let restartReadyPoll: TimeInterval = 2
    static func restartedAndReady(_ a: Agent?) -> Bool { a.map { $0.boardSeesIt && $0.state != "restarting" } ?? false }
    // One look's verdict, given what earlier looks saw: .ready, .keepWaiting (sawUnready updated).
    static func readyStep(_ a: Agent?, sawUnready: inout Bool) -> Bool {
        if restartedAndReady(a) { return sawUnready }
        sawUnready = true
        return false
    }

    // The wake hello (sendWakeHello): automatic, so it is held while a shared quota is out.
    static func wakeHelloRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/thread", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["text": "hello", "automatic": true])
        return r
    }
    static let restartWaking = "Restarted. Waking them\u{2026}"
    static let restartSaidHello = "Restarted, and said hello to wake them. Say hello when you want to talk to them."
    static let restartManual = "Restarted. You will need to say \u{2018}hello\u{2019} to wake them."
    // The line after the wake: said hello only when the delivery was placed; a held one says why (wakeHeldLine).
    static func wakeLine(status: Int, body: Data?, now: Date = Date()) -> String {
        guard (200..<300).contains(status),
              let d = (body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })?["delivery"] as? [String: Any]
        else { return restartManual }
        if (d["state"] as? String) == "placed" { return restartSaidHello }
        guard (d["held"] as? Bool) == true else { return restartManual }
        return wakeHeldLine(restartManual, d, now: now)
    }
    // wakeHeldLine's reasons, in the board's order (a sign-in hold arrives as heldBy "limit" with heldFor "signin", so
    // the sign-in check comes before the limit one). Where the board names a reset time (quotaResetWords) the phone
    // says the same sentence without the time.
    static func wakeHeldLine(_ manual: String, _ d: [String: Any], now: Date = Date()) -> String {
        let by = d["heldBy"] as? String
        if by == "cap" { return manual + " The Gemini subscription agents on this computer are at the limit you set for working at once, so Kosmos sent nothing." }
        if by == "menu" { return manual + " It is waiting for an answer on its screen, so Kosmos sent nothing; answer it in its window first." }
        if by == "input" { return manual + " Its input box holds text that has not been sent, so Kosmos sent nothing; send or clear that in its window first." }
        if (d["heldFor"] as? String) == "signin" { return manual + " It is signed out, so Kosmos sent nothing. Sign it in again first." }
        if by == "limit" {
            if let reset = isoDate(d["limitReset"] as? String), reset <= now {
                return manual + " Its usage has reset, but its limit screen is still up, so Kosmos sent nothing; answer it in its window first."
            }
            return manual + " It is out of usage, so Kosmos sent nothing."
        }
        return manual + " This computer\u{2019}s shared Google quota is out, so Kosmos sent nothing."
    }

    // MARK: Remove

    struct RemovalAsk: Equatable {
        var question: String
        var reassurance: String
        var label: String
        var hint: String
        var loses: [String]
        var keeps: [String]
    }
    enum RemovalPlan: Equatable {
        case can(RemovalAsk)
        // Refused, in the engine's words; untied is the one refusal the board can override (clear the card only).
        case cannot(because: String, untied: Bool)
        // No answer about this agent (no reply, a 5xx, a body that does not parse): never read as a fact about it.
        case unreached
    }
    // What a new plan read does to the one shown: nil keeps it (a read that did not answer leaves a removable plan
    // standing until the next refresh asks again), otherwise the new plan.
    static func removalNext(shown: RemovalPlan?, read: RemovalPlan) -> RemovalPlan? {
        if read == .unreached, case .can? = shown { return nil }
        return read
    }
    static let removalUnreached = "We could not reach your computer just now, so we cannot tell you whether this agent can be removed. It will come back on its own."
    static let removalUntiedOnBoard = "To clear its card off your board without stopping that session, use your computer\u{2019}s board."

    static func removalPlanRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/removal", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    // loadRemoval: a thrown fetch, a 5xx or an unparsed body is unreached; ok is a plan; anything else is a refusal.
    static func removalPlan(status: Int, body: Data?, session: String) -> RemovalPlan {
        guard status != 0, status < 500 else { return .unreached }
        let o = body.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })
        if status == 401 || status == 403, o?["ok"] == nil { return .cannot(because: phoneShutOut, untied: false) }
        guard let o else { return .unreached }
        if (o["ok"] as? Bool) == true {
            let label = (o["label"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? session
            return .can(RemovalAsk(question: (o["question"] as? String) ?? "",
                                   reassurance: (o["reassurance"] as? String) ?? "",
                                   label: label,
                                   hint: (o["hint"] as? String) ?? "",
                                   loses: (o["loses"] as? [String]) ?? [],
                                   keeps: (o["keeps"] as? [String]) ?? []))
        }
        let because = (o["because"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "We cannot remove this agent right now."
        return .cannot(because: sentence(because), untied: (o["untied"] as? Bool) == true)
    }
    // The dialog's answers name the agent as the engine's heading does (openRemoveModal).
    static func removeGo(_ ask: RemovalAsk) -> String { "Remove \(ask.label)" }
    static func removeKeep(_ ask: RemovalAsk) -> String { "Leave \(ask.label) running" }
    // The engine's reassurance, then its Loses and Keeps lists (rm-cols), shown only when both have something.
    static func removeMessage(_ ask: RemovalAsk) -> String {
        guard !ask.loses.isEmpty, !ask.keeps.isEmpty else { return ask.reassurance }
        return ask.reassurance + "\n\nLoses: " + ask.loses.joined(separator: "; ") + "\nKeeps: " + ask.keeps.joined(separator: "; ")
    }

    static func removeRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/removal", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "DELETE"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }
    enum RemoveDone: Equatable {
        case removed
        // Partly done: the one answer a person must not walk away from (it may still be running).
        case partial(String)
        case refused(String)
    }
    static func removeResult(status: Int, body: Data?) -> RemoveDone {
        guard status != 0 else { return .refused(removeUnanswered) }
        let o = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let outcome = o?["outcome"] as? String
        // rm-go: `error` as well as `because`, since a thrown removal says it may be half done.
        let said = (o?["because"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? (o?["error"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        if status >= 500, o == nil { return .refused(removeUnanswered) }
        if !(200..<300).contains(status) || o == nil || outcome == "refused" {
            if status == 401 || status == 403, outcome == nil { return .refused(phoneShutOut) }
            return .refused(sentence(said ?? "we could not remove it, and we cannot tell you why"))
        }
        if outcome == "partial" { return .partial(sentence(said ?? "It was only partly removed.")) }
        return .removed
    }
    // Only what happened: putting it back is not on offer for an agent with no startup job (engine/remove.js plan), and
    // the phone does not know which kind it removed.
    static let removeUnanswered = "We could not reach your computer, so we cannot tell you whether it was removed."
    static func removedLine(_ label: String) -> String { "Removed. \(label) has left your board." }
}

extension Board {
    // kosmos#8955: the agent page's board row, now that Restart and Remove are on the phone: what is left there, and that
    // it opens a web page (Josh 11-23, #8952: a tap that drops into the board should say so).
    static let boardOnlyFooter = "Opens your computer\u{2019}s board, a web page. It has the rest: the AI providers this page does not offer, setting up an agent that has no way to start on its own, and taking off a card Kosmos cannot tie to its agent."
}

// MARK: Write a handoff, then restart (kosmos#11536: the board's rst-handoff-go, on the phone)
//
// The board's own three routes and its rule: never a restart on a maybe. The agent is asked for a handoff (only a
// "placed" ask counts), the computer is polled until the file is newly written, then the ordinary restart runs and the
// fresh session is pointed at the handoff instead of greeted. Everything before that restart can be undone.
extension Board {
    static let handoffGo = "Write a handoff, then restart"
    static let handoffWait: TimeInterval = 120   // HANDOFF_WAIT_MS
    static let handoffPoll: TimeInterval = 3     // HANDOFF_POLL_MS
    // The phone's own: iOS stops the app while it is put away, so a look can come long after the wait ended. A handoff
    // first seen that late may be older than work the agent has done since, so it restarts nothing.
    static let handoffLateAfter: TimeInterval = handoffWait + 30   // a last look may take 15 s to be answered

    struct HandoffAsk: Equatable {
        let baseline: String   // exactly what the status route takes back: "" (no file then) or the file's time
        let path: String
    }

    static func handoffAskRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/handoff-restart/ask", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.timeoutInterval = 30   // the computer types the request into the agent's window before it answers
        return r
    }
    static func handoffStatusRequest(mac: URL, session: String, baseline: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/handoff-restart/status?baseline=\(baseline)", relativeTo: mac)!.absoluteURL)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
    static func handoffPickupRequest(mac: URL, session: String) -> URLRequest? {
        guard isAgentSession(session) else { return nil }
        var r = URLRequest(url: URL(string: "/api/agent/\(session)/handoff-restart/pickup", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.timeoutInterval = 30
        return r
    }

    // The baseline as the route takes it back: the very digits that came, never turned into a number and back. A time
    // rounded down by any amount makes an OLD handoff read as newly written, and the agent is restarted with nothing
    // saved. A missing, null or odd baseline is nil: "" means "there was no file", which any old handoff would satisfy.
    static func askedBaseline(_ body: Data) -> String? {
        guard let text = String(data: body, encoding: .utf8),
              let re = try? NSRegularExpression(pattern: #""baseline"\s*:\s*(?:""|([0-9]+(?:\.[0-9]+)?))\s*[,}]"#) else { return nil }
        let found = re.matches(in: text, range: NSRange(text.startIndex..., in: text))
        guard found.count == 1 else { return nil }
        return Range(found[0].range(at: 1), in: text).map { String(text[$0]) } ?? ""
    }
    // The ask's answer: what to wait for, or the board's sentence for why not (handoffAskRefusal).
    static func handoffAsked(_ shown: String, status: Int, body: Data?) -> (ask: HandoffAsk?, sentence: String?) {
        let out = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        guard status != 0, status < 500 || out != nil else {
            // No answer, or an error page from something in between, is not the same as never asked: the ask may have reached the agent.
            return (nil, "We could not reach Kosmos to ask \(shown) for a handoff. You can Restart without one, or leave it running. " + handoffMaybeAsked)
        }
        let delivery = out?["delivery"] as? [String: Any]
        if status == 401 || status == 403, delivery == nil { return (nil, phoneShutOut) }
        if (200..<300).contains(status), (delivery?["state"] as? String) == "placed" {
            // Asked, but nothing to tell a new handoff by: never "we could not ask", as the agent was asked.
            guard let baseline = body.flatMap(askedBaseline) else { return (nil, handoffNotWritten(shown, checked: false)) }
            return (HandoffAsk(baseline: baseline, path: out?["handoffPath"] as? String ?? ""), nil)
        }
        if status == 409, let out, delivery == nil {
            if (out["because"] as? String) == "unreadable" {
                return (nil, "Kosmos could not check which agents are running, so it did not ask \(shown) for a handoff. Try again in a moment.")
            }
            return (nil, "\(shown) is not running, so there is no session to write a handoff. You can Restart without one, or leave it running.")
        }
        let because = (delivery?["because"] as? String).flatMap { $0.isEmpty ? nil : " (\($0))" } ?? ""
        let maybe = (delivery?["state"] as? String) == "unconfirmed" ? " " + handoffMaybeAsked : ""
        return (nil, "We could not ask \(shown) to write a handoff\(because). You can Restart without one, or leave it running." + maybe)
    }
    // One look at the handoff file: newly written or not, nil when the computer did not say.
    static func handoffFresh(status: Int, body: Data?) -> Bool? {
        guard status == 200 else { return nil }
        return body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["fresh"] as? Bool
    }
    enum HandoffStep: Equatable { case keepWaiting, restart, tooLate, gaveUp }
    // `missed`: looks in a row the computer did not answer, this one included. A phone waking up often misses its first,
    // so past the two minutes it still looks a few times before giving up.
    static let handoffMissesAllowed = 5
    static func handoffStep(fresh: Bool?, waited: TimeInterval, missed: Int) -> HandoffStep {
        if fresh == true { return waited <= handoffLateAfter ? .restart : .tooLate }
        if waited < handoffWait { return .keepWaiting }
        return fresh == nil && missed < handoffMissesAllowed ? .keepWaiting : .gaveUp
    }

    static func handoffAsking(_ shown: String) -> String { "Asking \(shown) to write a handoff\u{2026}" }
    // The phone's own second sentence: the board's dialog is in the way until it is done, this page is not.
    static func handoffWriting(_ shown: String) -> String { "\(shown) is writing its handoff\u{2026} Keep this page open, or it will not restart." }
    // `checked`: the computer said at the last look. If it did not (no answer, or an answer that cannot tell, such as a
    // stopped agent), "has not finished" would be a guess.
    // The agent was told a restart is coming and to stop work, so every ending that leaves it running says to tell it to
    // carry on.
    static func handoffNotWritten(_ shown: String, checked: Bool) -> String {
        checked ? "\(shown) has not finished its handoff yet. Restart anyway (its progress may be lost), or leave it running and tell it to carry on?"
                : "Kosmos could not tell whether \(shown) wrote its handoff, so it was not restarted. It may have stopped work, so tell it to carry on."
    }
    static func handoffTooLate(_ shown: String, _ path: String) -> String {
        "\(shown) wrote its handoff\(handoffAt(path)), but this phone only saw it much later, so it was not restarted. To restart it now, choose \u{201C}\(handoffGo)\u{201D} again. If not, tell it to carry on."
    }
    static func handoffLeft(_ shown: String) -> String {
        "Not restarted. \(shown) may have stopped work to write its handoff, so tell it to carry on."
    }
    static let handoffMaybeAsked = "If it has stopped work, tell it to carry on."
    // A plain Restart greets the fresh session and points it at nothing, so each of these says where the handoff is.
    private static func handoffAt(_ path: String) -> String { path.isEmpty ? "" : " at \(path)" }
    static func handoffRestartFailed(_ shown: String, _ path: String) -> String {
        "The handoff was written, but we could not reach Kosmos to restart \(shown). Try Restart again, then tell it to read its handoff\(handoffAt(path)). If you leave it running, tell it to carry on."
    }
    // The restart was sent and nothing came back: it may well have happened, so the person is told where the handoff is.
    static func handoffRestartUnknown(_ shown: String, _ path: String) -> String {
        "The handoff was written, but Kosmos did not say whether \(shown) restarted. If it did, tell it to read its handoff\(handoffAt(path)). If not, try Restart again first."
    }
    // Why a restart after a written handoff did not go through. An error with no answer of Kosmos's own (something in
    // between gave up waiting) says no more about the restart than silence does.
    static func handoffRestartLine(_ shown: String, _ path: String, status: Int, body: Data?) -> String {
        let spoke = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } != nil
        if status == 0 || (status >= 500 && !spoke) { return handoffRestartUnknown(shown, path) }
        let why = restartResult(status: status, body: body).sentence ?? "We could not restart them."
        // Closed and perhaps not started again: the reason says how it stands, so nothing here may say it is running.
        let out = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if (out?["outcome"] as? String) == "partial" { return why + " Once it has restarted, tell it to read its handoff\(handoffAt(path))." }
        return handoffRestartRefused(why, path)
    }
    // The computer refused the restart after the handoff was written: its reason, then what the agent needs.
    static func handoffRestartRefused(_ why: String, _ path: String) -> String {
        why + " Its handoff was written\(handoffAt(path)). If you leave it running, tell it to carry on."
    }
    static let handoffPointing = "Restarted. Pointing the fresh session at its handoff\u{2026}"
    static let handoffPointed = "Restarted, and pointed the fresh session at its handoff to pick up where it left off."
    static func handoffManual(_ path: String) -> String {
        "Restarted. When it is back, tell it to read its handoff" + (path.isEmpty ? "." : " at \(path).")
    }
    // deliverPickup and sendWakeHello: pointed only when placed. A held pickup is answered 409 and still says why.
    static func pickupLine(_ path: String, status: Int, body: Data?, now: Date = Date()) -> String {
        let manual = handoffManual(path)
        guard let d = (body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })?["delivery"] as? [String: Any] else { return manual }
        let held = (d["held"] as? Bool) == true
        guard (200..<300).contains(status) || held else { return manual }
        if (d["state"] as? String) == "placed" { return handoffPointed }
        return held ? wakeHeldLine(manual, d, now: now) : manual
    }
}
