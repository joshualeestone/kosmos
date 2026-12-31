import Foundation

// kosmos#7074 (a gap in #6838's plan): a task's page, native. Until now Today's Check it and every Tasks row opened the
// board's page in the web view, and Mark as done lived only there. This file decides what the page says, in the board's
// own words (web/index.html: paintTaskPage, tkStateWord, tkAdded, tkMemberName, tkSayPart, taskClaimHtml,
// claimNotReported, the tk-note close note, tkPaintSubtasks, tkActPhrase, tkActRowsHtml), and makes its requests.
// UIKit-free, so ios/LogicTests/run-taskpage.sh runs it on a Mac.
extension Board {
    struct TaskPart: Equatable {
        let id: String
        let who: String?
        let sentence: String
        let closed: Bool
    }

    // What the engine read about whether the agent on it says it is on it (engine/projects.js joinTaskClaims).
    struct TaskClaim: Equatable {
        // true, false, or nil when it could not tell.
        let claimed: Bool?
        let because: String?
        // The agent the claim is about: one still holding open work here.
        let about: String?
        let neverReported: Bool
    }

    struct SubtaskRow: Equatable, Identifiable {
        let number: Int
        let sentence: String
        // Done, Replaced, Not run, Built, On hold or Open (tkPaintSubtasks).
        let status: String
        var id: Int { number }
        var closed: Bool { status == "Done" || status == "Replaced" || status == "Not run" }
    }

    struct TaskPage: Equatable {
        let projectId: String
        let projectName: String
        let projectPaused: Bool
        // The project's members' own names, by session name (tkMemberName's first source), and who is a member at all
        // (a member with no name of its own is still one).
        let members: [String: String]
        let memberSessions: Set<String>
        let number: Int
        let sentence: String
        let detail: String?
        let createdAt: String?
        let addedBy: String?
        let addedVia: String?
        // The task's own finished state (progress.closed, else closedAt), as the board's Done/Open and its button.
        let closed: Bool
        // Only the stored close time: the board keys the built words and the close note on it alone.
        let closedAt: String?
        let partsDone: Int
        let partsTotal: Int
        let replacedBy: Int?
        let dueDate: String?
        let onHold: Bool
        let onHoldByPerson: Bool
        var onHoldForPerson = false   // kosmos#7788
        let builtAt: String?
        let builtBy: String?
        let builtByPerson: Bool
        let builtNote: String?
        var builtWaitingOn: String? = nil   // kosmos#8939
        var whoFinished: [String] = []   // kosmos#8137
        var whoLeft: [String] = []
        let parts: [TaskPart]
        let claim: TaskClaim?
        // A task from before parts: the one agent on it.
        let legacyWho: String?
        let parentNumber: Int?
        let parentSentence: String?
        let subtasks: [SubtaskRow]
        // Every subtask done, or every one done or built (some only built), while this one is open.
        let allSubtasksDone: Bool
        let allSubtasksBuilt: Bool
        // One of them was closed without running (kosmos#8301): the lines then do not say all are done.
        var subtasksUnrun = false
        // The tasks this one replaced (theirs name it; the link is stored once).
        let replaces: [Int]
        // kosmos#8958 slice B3: the board's repeat fields (Board.fillRepeat) when the task repeats, for its line; and the
        // stored rule as the Repeats controls show it (Board.repeatStored): the Never choice when it does not repeat, nil for a rule
        // this phone cannot show (the page says to change it on the computer's board).
        var repeatRow: TaskRow? = nil
        var repeatStored: RepeatChoice? = RepeatChoice(every: .never)
        // kosmos#8958 slice B3b: who is told when a run is missed (the board's tkReviewerOf): "none", "me", or an agent's
        // session name; and the project's members in the project's order (a Set has none), for the choice's list.
        var repeatReviewer = "none"
        var memberOrder: [String] = []
        // kosmos#8958 slice B4: the closed state the receipt belongs to, the board's tkReceiptSync key: nil while the task is
        // open, else its close time (the task's own, or its newest part's), so closed, put back and closed again asks
        // again. And whether it was closed as never run (kosmos#8301).
        var receiptKey: String? = nil
        var closedUnrun = false
        var closedNoLongerNeeded = false   // kosmos#11206: delivered, and its use has passed
        // kosmos#8958 slice B8: the hold as it is kept, on a held, open task (nil on any other).
        var hold: TaskHold? = nil
        // kosmos#12072: when the person's screen first showed a for-you hold's question (engine/holdtold.js markShown), and the
        // question as it is kept, the words the Mac checks a hold-shown mark against.
        var onHoldShownAt: String? = nil
        var onHoldQuestion = ""
        // kosmos#8958 slice B9: the checks that say when it is done, and those of other tasks that say they moved here; what it
        // waits for (kosmos task wake), or woke on; and how it was closed, in the board's words.
        var checks: [TaskCheck] = []
        var movedHere: [MovedCheck] = []
        var wakeLine: String? = nil
        var closedHow: String? = nil
        // kosmos#10724: whether it repeats (the board's t.repeat, a stored rule), for Accept the build and the close note.
        var repeats = false
    }

    enum TaskPageRead: Equatable {
        case page(TaskPage)
        // The project or the task is not in the Mac's list any more (deleted, or moved under another computer).
        case gone
        case unreadable
    }

    // GET /api/projects (Board.projectsRequest), the board's own read for a task page: the project, then the task by
    // its number.
    static func parseTaskPage(_ data: Data, project: String, number: Int) -> TaskPageRead {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let projects = obj["projects"] as? [[String: Any]] else { return .unreadable }
        guard let p = projects.first(where: { $0["id"] as? String == project }) else { return .gone }
        let tasks = (p["tasks"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }
        guard let t = tasks.first(where: { integer($0["number"]) == number }) else { return .gone }
        var members: [String: String] = [:]
        var memberSessions = Set<String>()
        var memberOrder: [String] = []
        for a in (p["agents"] as? [Any] ?? []).compactMap({ $0 as? [String: Any] }) {
            guard let s = a["sessionName"] as? String, !s.isEmpty else { continue }
            if memberSessions.insert(s).inserted { memberOrder.append(s) }
            // A member with no name of its own is named by the roster (tkMemberName: m.name || tskAgentName).
            if let n = a["name"] as? String, !n.isEmpty { members[s] = n }
        }
        func text(_ v: Any?) -> String? { (v as? String).flatMap { $0.isEmpty ? nil : $0 } }
        func isClosed(_ x: [String: Any]) -> Bool {
            if let g = x["progress"] as? [String: Any], let c = g["closed"] as? Bool { return c }
            return text(x["closedAt"]) != nil
        }
        let progress = t["progress"] as? [String: Any]
        let rawParts = (t["parts"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }
        let closedAt = text(t["closedAt"])
        let parts: [TaskPart] = rawParts.isEmpty
            ? [TaskPart(id: "1", who: text(t["who"]), sentence: text(t["sentence"]) ?? "", closed: closedAt != nil)]
            : rawParts.enumerated().map { i, x in
                TaskPart(id: (x["id"]).map { "\($0)" } ?? String(i + 1), who: text(x["who"]), sentence: text(x["sentence"]) ?? "",
                         closed: text(x["closedAt"]) != nil)
            }
        let claim = (t["claim"] as? [String: Any]).map { c in
            TaskClaim(claimed: c["claimed"] as? Bool, because: text(c["because"]), about: text(c["about"]),
                      neverReported: c["neverReported"] as? Bool == true)
        }
        let closed = isClosed(t)
        let whoIsLeft = Tasks.whoIsLeft(t)
        let kids = tasks.filter { integer($0["parent"]) == number }.sorted { (integer($0["number"]) ?? 0) < (integer($1["number"]) ?? 0) }
        func built(_ x: [String: Any]) -> Bool { !isClosed(x) && x["onHold"] as? Bool != true && text(x["builtAt"]) != nil }
        let subtasks = kids.compactMap { x -> SubtaskRow? in
            guard let n = integer(x["number"]) else { return nil }
            // kosmos#8146 (the board's tkPaintSubtasks since #8140): a held one reads On hold, not Open.
            let status = isClosed(x) ? (integer(x["replacedBy"]) != nil ? "Replaced" : x["closedUnrun"] as? Bool == true ? "Not run" : "Done") : built(x) ? "Built"
                : x["onHold"] as? Bool == true ? "On hold" : "Open"
            return SubtaskRow(number: n, sentence: text(x["sentence"]) ?? "", status: status)
        }
        let parentNumber = integer(t["parent"])
        let parent = parentNumber.flatMap { n in tasks.first { integer($0["number"]) == n } }
        let replaces = tasks.filter { integer($0["replacedBy"]) == number && isClosed($0) }.compactMap { integer($0["number"]) }.sorted()
        var page = TaskPage(
            projectId: project, projectName: text(p["name"]) ?? project, projectPaused: p["paused"] as? Bool == true,
            members: members, memberSessions: memberSessions, number: number, sentence: text(t["sentence"]) ?? "", detail: text(t["detail"]),
            createdAt: text(t["createdAt"]), addedBy: text(t["addedBy"]), addedVia: text(t["addedVia"]),
            closed: closed, closedAt: closedAt,
            // Without the engine's progress the board says Open or Done (tkStateWord), never a count of its own.
            partsDone: integer(progress?["done"]) ?? 0,
            partsTotal: integer(progress?["total"]) ?? 1,
            replacedBy: integer(t["replacedBy"]), dueDate: text(t["dueDate"]),
            onHold: t["onHold"] as? Bool == true, onHoldByPerson: t["onHoldByPerson"] as? Bool == true,
            onHoldForPerson: t["onHold"] as? Bool == true && t["onHoldForPerson"] as? Bool == true,
            builtAt: text(t["builtAt"]), builtBy: text(t["builtBy"]), builtByPerson: t["builtByPerson"] as? Bool == true,
            builtNote: text(t["builtNote"]), builtWaitingOn: text(t["builtWaitingOn"]), whoFinished: whoIsLeft.finished, whoLeft: whoIsLeft.left, parts: parts, claim: claim, legacyWho: text(t["who"]),
            parentNumber: parent == nil ? nil : parentNumber, parentSentence: parent.flatMap { text($0["sentence"]) },
            subtasks: subtasks,
            allSubtasksDone: !kids.isEmpty && kids.allSatisfy(isClosed) && !closed,
            allSubtasksBuilt: !kids.isEmpty && !kids.allSatisfy(isClosed) && kids.allSatisfy { isClosed($0) || built($0) } && !closed,
            replaces: replaces)
        page.subtasksUnrun = ((t["subtasks"] as? [String: Any]).flatMap { Board.number($0["unrun"]) } ?? 0) > 0
        page.onHoldShownAt = text(t["onHoldShownAt"])
        page.onHoldQuestion = t["onHoldBecause"] as? String ?? ""
        // kosmos#8958 slice B3: a task that repeats carries the board's words for its rule, runs and next run.
        var row = TaskRow(projectId: project, projectName: page.projectName, number: number, sentence: page.sentence, state: closed ? "done" : "open")
        fillRepeat(&row, t)
        if row.repeating { page.repeatRow = row }
        page.repeatStored = repeatStored(t["repeat"])
        page.repeats = t["repeat"] is [String: Any]
        page.repeatReviewer = t["repeatReviewerPerson"] as? Bool == true ? "me" : text(t["repeatReviewer"]) ?? "none"
        page.memberOrder = memberOrder
        if closed { page.receiptKey = closedAt ?? rawParts.compactMap { text($0["closedAt"]) }.max() ?? "" }
        page.closedUnrun = t["closedUnrun"] as? Bool == true
        page.closedNoLongerNeeded = t["closedNoLongerNeeded"] as? Bool == true
        page.checks = checkResults(t)
        page.movedHere = tasks.flatMap { x -> [MovedCheck] in
            guard let n = integer(x["number"]), n != number else { return [] }
            return checkResults(x).enumerated().compactMap { i, c in c.movedTo == number ? MovedCheck(from: n, check: i + 1, words: c.words) : nil }
        }.sorted { ($0.from, $0.check) < ($1.from, $1.check) }
        if !closed { page.wakeLine = wakeSentence(t) }
        // Not of one whose commit the Mac's last check found missing (kosmos#8555).
        if closed, t["landedCheck"] as? String != "missing" { page.closedHow = closedHowWords(t["closedHow"]) }
        if page.onHold && !closed { page.hold = taskHold(t, number: number, tasks: tasks, closed: isClosed) }
        return .page(page)
    }
}

// MARK: What the page says (the board's words)

extension Board.TaskPage {
    // tkMemberName: the project's name for an agent, else the roster's, else the session name; "(not on this project)"
    // for one that holds open work here without being a member (#6895).
    func name(_ session: String, roster: [String: String], holds: Bool = false) -> String {
        if let m = members[session] { return m }
        let shown = roster[session] ?? session
        return holds && !memberSessions.contains(session) ? shown + " (not on this project)" : shown
    }

    // tkStateWord, and the built words after it.
    var stateWord: String {
        if closed, let r = replacedBy { return "Replaced by task \(r)" }
        if closed && closedUnrun { return Board.closedNotRun }
        if closed && closedNoLongerNeeded { return Board.closedNoLongerNeededWords }
        if partsTotal > 1 { return "\(partsDone) of \(partsTotal) parts done" }
        return closed ? "Done" : "Open"
    }

    // kosmos#8137: tkWhoLeftWords; nil on a task with one agent, or a closed one (the board sends none then).
    func whoLeftLine(roster: [String: String]) -> String? {
        let w = Tasks.whoLeftWords(finished: whoFinished, left: whoLeft) { name($0, roster: roster) }
        return w.isEmpty ? nil : w
    }

    func stateLine(roster: [String: String]) -> String {
        var line = stateWord
        if builtAt != nil && closedAt == nil {
            let who = builtByPerson ? "you" : builtBy.map { name($0, roster: roster) } ?? ""
            line += ", marked built" + (who.isEmpty ? "" : " by " + who) + Tasks.builtWaitsWords(builtWaitingOn) + (builtNote.map { ": " + $0 } ?? "")
        }
        if let closedHow { line += ", " + closedHow }
        if !replaces.isEmpty {
            line += (line.last.map { ".!?".contains($0) } == true ? " " : ". ") + "Replaces " + replaces.map { "task \($0)" }.joined(separator: ", ")
        }
        return line
    }

    // tkAdded: who added it and when, in whole days in the phone's own time zone.
    func added(now: Date, calendar: Calendar = .current) -> String { addedParts(now: now, calendar: calendar).words }

    // Who and when, and whether the who is one of tkAdded's own fixed words (You, A webhook, An agent, Somebody) rather
    // than a name, so the line drawn can lower it without ever touching a name.
    func addedParts(now: Date, calendar: Calendar = .current) -> (words: String, fixedOpening: String?) {
        let fixed: String? = addedVia == "webhook" ? (addedBy == nil ? "A webhook" : nil)
            : addedBy == "operator" ? "You"
            : (addedBy == nil ? (addedVia == "process" ? "An agent" : "Somebody") : nil)
        let who = fixed ?? (addedVia == "webhook" ? addedBy! + " (a webhook)" : addedBy!)
        return (addedWhen(who: who, now: now, calendar: calendar), fixed)
    }

    private func addedWhen(who: String, now: Date, calendar: Calendar) -> String {
        guard let raw = createdAt, let at = Tasks.parseISO(raw) else { return who }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: at), to: calendar.startOfDay(for: now)).day ?? 0
        let when: String
        if days <= 0 { when = "today" }
        else if days == 1 { when = "yesterday" }
        else if days < 7 { when = "\(days) days ago" }
        else {
            let f = DateFormatter()
            f.calendar = calendar
            f.timeZone = calendar.timeZone
            f.setLocalizedDateFormatFromTemplate("MMMd")
            when = f.string(from: at)
        }
        return who + ", " + when
    }

    // The line the page draws: "Added by you, today" (tkAdded's own words start a sentence, so its fixed openings are
    // lowered here; a name is left as it is).
    func addedLine(now: Date, calendar: Calendar = .current) -> String {
        let parts = addedParts(now: now, calendar: calendar)
        guard let fixed = parts.fixedOpening else { return "Added by " + parts.words }
        return "Added by " + fixed.lowercased() + parts.words.dropFirst(fixed.count)
    }

    // kosmos#12072: the question to tell the Mac this page showed, in the board's holdShownKey rules: an open task on a hold an
    // agent put on it for the person, with no record yet of its question being shown. nil when there is nothing to send.
    var holdShownQuestion: String? {
        guard onHold, onHoldForPerson, !onHoldByPerson, !closed, onHoldShownAt == nil, number > 0 else { return nil }
        return onHoldQuestion
    }

    // The board's hold hint, said here only when there is something to say (a paused project, or a hold).
    var holdLine: String? {
        guard !closed else { return nil }
        if projectPaused { return "This project is paused, so Kosmos does not nudge anyone about its tasks or hand them out." }
        guard onHold else { return nil }
        // kosmos#7788: an agent's hold that waits on the person, in the board's words (tk-hold-hint). kosmos#8958 slice B2:
        // the page takes it off now (Take off hold), so "here", as the board says.
        if onHoldForPerson && !onHoldByPerson {
            return "An agent put this on hold because it waits on you. Once you have answered, take it off hold here, or tell the agent. Kosmos does not nudge anyone about it or hand it out. A wake set on it still tells its agent."
        }
        return onHoldByPerson
            ? "You put this on hold, so only you can take it off, here. Kosmos does not nudge anyone about it or hand it out. A wake set on it still tells its agent."
            : "This was put on hold outside this screen (by an agent, or with kosmos task hold), so an agent or you can take it off. Kosmos does not nudge anyone about it or hand it out. A wake set on it still tells its agent."
    }

    // claimNotReported.
    var notReported: String? {
        claim.flatMap { $0.claimed == nil && $0.neverReported ? "has not reported what it is working on yet" : nil }
    }

    // tkSayPart: the agent's first open part carries its claim line.
    var sayPartId: String? {
        guard let who = claim?.about else { return nil }
        return parts.first { $0.who == who && !$0.closed }?.id
    }

    // taskClaimHtml as words, for the part that carries it; nil where the page says nothing there (a could-not-tell
    // reason is given in full by the why line instead).
    var claimWords: String? {
        guard let c = claim else { return nil }
        if c.claimed == true { return "says it is on this" }
        if c.claimed == false { return "says it is not on this" }
        guard let nr = notReported else { return nil }
        return nr
    }

    // One row per part: who (or Nobody yet), the part's own words when they differ from the task's, and the claim line.
    struct PartLine: Equatable, Identifiable { let id: String; let who: String; let line: String?; let say: String?; let done: Bool; var session: String? = nil }
    func partLines(roster: [String: String]) -> [PartLine] {
        parts.map { part in
            PartLine(id: part.id,
                     who: part.who.map { name($0, roster: roster, holds: !closed && !part.closed) } ?? "Nobody yet",
                     line: part.sentence != sentence && !part.sentence.isEmpty ? part.sentence : nil,
                     say: part.id == sayPartId ? claimWords : nil,
                     done: part.closed, session: part.who)
        }
    }

    // The why line under the parts.
    func whyLine(roster: [String: String]) -> String? {
        let aboutName = claim?.about.map { name($0, roster: roster) }
        if let nr = notReported { return sayPartId != nil || aboutName == nil ? nil : aboutName! + " " + nr + "." }
        if let c = claim, c.claimed == nil, let because = c.because {
            return "We could not check whether " + (aboutName ?? "its agent") + " is on this: " + because + "."
        }
        return nil
    }

    // The tk-note close note: what Mark as done does not do. Keyed on the stored close time, as the board's.
    // kosmos#10724 (the board's since kosmos#10704): on a repeating task it also says that marking it done ends its runs.
    func closeNote(roster: [String: String]) -> String? {
        guard closedAt == nil else { return nil }
        let endsRuns = repeats ? Board.endsRunsNote : nil
        let who = claim?.about.map { name($0, roster: roster) } ?? legacyWho.map { name($0, roster: roster) }
        guard let who else { return endsRuns }
        let says = claim?.claimed == true ? who + " says it is on this. " : ""
        return says + "Marking it done closes it here. It does not stop " + who + " or change what " + who + " is doing."
            + (endsRuns.map { " " + $0 } ?? "")
    }

    // The one act the person owns, as the button promises it.
    var act: Board.TaskAct { closed ? .reopen : .close }

    // kosmos#10724: Accept the build, only on an open, built, repeating task (the board's tk-accept, kosmos#10704).
    var canAcceptBuild: Bool { !closed && repeats && builtAt != nil }
}

// MARK: Marking it done, and seen

extension Board {
    enum TaskAct: String, Equatable { case close, reopen
        var title: String { self == .close ? "Mark as done" : "Reopen" }
    }

    // These go through BoardClient, which marks every request to the Mac as the board's own (kosmos#7075,
    // Board.forMac). The Mac's isViaScreen reads that too: without it, marking a task seen is refused, a reopen is not
    // recorded as the person's, and a task whose repeat the person set cannot be closed.

    static func taskRoute(mac: URL, project: String, number: Int, _ tail: String) -> URL? {
        guard isProjectId(project), number > 0 else { return nil }
        return URL(string: "/api/project/\(project)/task/\(number)/\(tail)", relativeTo: mac)?.absoluteURL
    }

    // POST .../task/<n>/close or /reopen, with no body (the board's tk-done).
    static func taskActRequest(mac: URL, project: String, number: Int, act: TaskAct) -> URLRequest? {
        // Each act names its own route, so a new act cannot be built without one (and the iOS routes check reads each).
        let url: URL?
        switch act {
        case .close: url = taskRoute(mac: mac, project: project, number: number, "close")
        case .reopen: url = taskRoute(mac: mac, project: project, number: number, "reopen")
        }
        guard let url else { return nil }
        // Each request here has its own name, so server.ios-routes-6838.test.js can tell them apart (its SITES).
        var press = URLRequest(url: url)
        press.httpMethod = "POST"
        press.setValue("application/json", forHTTPHeaderField: "Accept")
        press.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return press
    }

    enum TaskActResult: Equatable { case done, refused(String) }

    // The Mac's answer: any 2xx is done; otherwise its own sentence, else the board's.
    static func taskActResult(status: Int, body: Data?) -> TaskActResult {
        if (200...299).contains(status) { return .done }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if status != 0, let e = obj?["error"] as? String, !e.isEmpty { return .refused(e) }
        return .refused("we could not change that task")
    }

    // kosmos#10724: Accept the build (the board's tk-accept, kosmos#10704). The runs go on; the build's mark comes off, and a
    // check reported by then is counted apart until it is reported again.
    static let acceptTitle = "Accept the build"
    static let endsRunsNote = "It repeats, so marking it done also ends its runs."
    static let acceptFailed = "we could not accept that build"
    static let acceptUnreached = "We could not reach Kosmos, so the build was not accepted."

    // POST .../task/<n>/built {accept: true}, as the board's button sends it. Only from the screen: the Mac refuses an accept
    // that is not (server.js), and this goes through BoardClient, which marks it so (Board.forMac).
    static func taskAcceptRequest(mac: URL, project: String, number: Int) -> URLRequest? {
        taskPost(taskRoute(mac: mac, project: project, number: number, "built"), ["accept": true])
    }

    enum AcceptResult: Equatable { case accepted(String), refused(String) }

    // The board's words after the press: accepted, or not marked built any more (changed: false), else the Mac's refusal.
    static func acceptResult(number: Int, status: Int, body: Data?) -> AcceptResult {
        if case .refused(let why) = taskWriteResult(status: status, body: body, failed: acceptFailed, unreached: acceptUnreached) { return .refused(why) }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        return .accepted(obj?["changed"] as? Bool == false ? "Task \(number) was not marked built." : "Build accepted. Task \(number) keeps repeating.")
    }

    // POST .../task/<n>/seen: the person has this task in front of them (engine/taskseen.js).
    static func taskSeenRequest(mac: URL, project: String, number: Int) -> URLRequest? {
        guard let url = taskRoute(mac: mac, project: project, number: number, "seen") else { return nil }
        var seen = URLRequest(url: url)
        seen.httpMethod = "POST"
        seen.setValue("application/json", forHTTPHeaderField: "Accept")
        return seen
    }

    // A 5xx or no answer is tried once more; anything else settles it (the board's tkMarkSeen).
    static func seenRetries(status: Int) -> Bool { status == 0 || status >= 500 }

    // kosmos#12072: POST .../task/<n>/hold-shown {question}: the person's screen showed this for-you hold's question, so the
    // agent that asked can tell "not shown to them yet" from "shown, not answered" (server.js, the board's holdShownSweep).
    static func taskHoldShownRequest(mac: URL, project: String, number: Int, question: String) -> URLRequest? {
        taskPost(taskRoute(mac: mac, project: project, number: number, "hold-shown"), ["question": question])
    }
    // Only a 2xx or a 409 (not waiting on the person, or the question changed) is the Mac's answer, as on the board: any
    // other status, or none, is a failure, tried again at a later tick and given up after two.
    static func holdShownAnswered(status: Int) -> Bool { (200...299).contains(status) || status == 409 }
    static let holdShownTriesMax = 2
    // A (task, question) the Mac answered is not sent again for this long (the board's HOLD_SHOWN_AGAIN_MS): the page reads
    // the record back meanwhile, and one still unrecorded after that is a new hold with the same words.
    static let holdShownAgain: TimeInterval = 60
}

// MARK: The task's activity (GET .../activity; tkActPhrase, tkActRowsHtml)

extension Board {
    struct ActivityRow: Equatable, Identifiable {
        let id: String
        let at: Date?
        let text: String
        // kosmos#8958 slice B9: the task the row's words end with, which the page opens (the board's link on it); and the runs a
        // row folds, which it opens to show.
        var task: Int? = nil
        var folded: [ActivityRow] = []
        // kosmos#11297: the files a task message carries, drawn under its words as a room post's are (FileCard).
        var files: [Attachment] = []
    }

    // kosmos#11297, the board's tkActRowsHtml: a message's files, and its words without the file names when the names are
    // all it says (a message sent with only files carries them as its words, which the cards already say), then without
    // the colon they would follow.
    static func activitySaid(_ ev: [String: Any], name: (String) -> String) -> (text: String, files: [Attachment]) {
        guard ev["kind"] as? String == "said" else { return (activityPhrase(ev, name: name), []) }
        let files = parseAttachments(ev)
        guard !files.isEmpty else { return (activityPhrase(ev, name: name), []) }
        let names = files.map { $0.name.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        let words = (ev["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !names.isEmpty, words == names.joined(separator: ", ") else { return (activityPhrase(ev, name: name), files) }
        var bare = ev
        bare["text"] = ""
        var text = activityPhrase(bare, name: name)
        // The page's /:\s*$/: one colon and the spaces after it.
        while let last = text.last, last.isWhitespace { text.removeLast() }
        if text.hasSuffix(":") { text.removeLast() }
        return (text, files)
    }

    static func taskActivityRequest(mac: URL, project: String, number: Int) -> URLRequest? {
        guard let url = taskRoute(mac: mac, project: project, number: number, "activity") else { return nil }
        var activity = URLRequest(url: url)
        activity.setValue("application/json", forHTTPHeaderField: "Accept")
        activity.cachePolicy = .reloadIgnoringLocalCacheData
        return activity
    }

    // The events, oldest first as the Mac keeps them; nil when the answer is not one.
    static func parseActivity(_ data: Data) -> [[String: Any]]? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let events = obj["events"] as? [Any] else { return nil }
        return events.compactMap { $0 as? [String: Any] }
    }

    // tkActPhrase: one event, as the page says it. `name` gives an agent's name (tkMemberName).
    static func activityPhrase(_ ev: [String: Any], name: (String) -> String, when: (Date) -> String = { TaskPage.holdWhen($0) }) -> String {
        // An ISO instant on the phone's own clock; anything else as it is.
        func timed(_ v: String) -> String {
            guard v.range(of: #"^\d{4}-\d{2}-\d{2}T"#, options: .regularExpression) != nil, let at = Tasks.parseISO(v) else { return v }
            return when(at)
        }
        func s(_ k: String) -> String? { (ev[k] as? String).flatMap { $0.isEmpty ? nil : $0 } }
        func nameOf(_ k: String) -> String? { s(k).map(name) }
        let person = ev["person"] as? Bool == true
        let kind = ev["kind"] as? String ?? ""
        switch kind {
        case "created":
            let who = nameOf("who")
            return (who.map { "Created and given to " + $0 } ?? "Created") + (integer(ev["parent"]).map { ", under task \($0)" } ?? "")
                + (s("doneWhen").map { ". Done when: " + $0 } ?? "")
        case "assigned":
            // kosmos#10949: an Assigner give says why it chose, or that it took the part back (engine/taskactphrase.js).
            let who = nameOf("who")
            let viaAssigner = s("via") == "assigner"
            // The board's `=== true`: a JSON boolean only (a JSON 1 also bridges to a Swift Bool).
            func isTrue(_ v: Any?) -> Bool { (v as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() && $0.boolValue } ?? false }
            if viaAssigner && isTrue(ev["back"]) {
                return (who.map { $0 + " put back on a part" } ?? "A part left with nobody on it") + ": the Assigner could not reach the agent it had just given it to"
            }
            if viaAssigner, let who = who {
                // The board's Number.isSafeInteger(x) && x >= 0: a JSON number, not a boolean, whole, 0 to 2^53 - 1.
                func whole(_ v: Any?) -> Int? {
                    guard let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
                    let d = n.doubleValue
                    guard d.isFinite, d >= 0, d <= 9_007_199_254_740_991, d == d.rounded(.down) else { return nil }
                    return Int(d)
                }
                let from = nameOf("from")
                var why: [String] = []
                if let m = whole(ev["freeMin"]) { why.append(who + " had been free for at least \(m)" + (m == 1 ? " minute" : " minutes")) }
                if let o = whole(ev["others"]) { why.append(o == 0 ? "no other free member could have been given it at the pick" : "\(o)" + (o == 1 ? " other free member" : " other free members") + " could also have been given it at the pick") }
                let role = s("role").map { ". Its role here: " + $0 + " (role words are not matched to the task)" } ?? (isTrue(ev["noRole"]) ? ". No role set here" : "")
                return (from != nil ? "The Assigner moved a part to " + who : "The Assigner put " + who + " on a part")
                    + (why.isEmpty ? "" : ": " + why.joined(separator: ", ")) + (from.map { ". It came from " + $0 + ", which had hit its usage limit" } ?? "") + role
            }
            return who.map { $0 + " put on a part" } ?? "A part left with nobody on it"
        case "part-added": return "A part added" + (s("sentence").map { ": " + $0 } ?? "")
        case "part-closed": return "A part marked done"
        case "part-reopened": return "A part put back"
        case "due-set": return s("dueDate").map { "Due date set to " + $0 } ?? "Due date set"
        case "due-cleared": return "Due date cleared"
        case "done-when-set":
            let who = person ? "You" : nameOf("by")
            if let n = integer(ev["changedCheck"]), n != 0 {
                return (who.map { $0 + " changed" } ?? "Changed") + " done-when check \(n)" + (s("was").map { ", from: " + $0 } ?? "") + (s("doneWhen").map { ". Now: " + $0 } ?? "")
            }
            // kosmos#10957: a new list that replaced different checks says what it replaced and how many reports went (as the engine).
            var lost = ""
            if let was = s("replaced") {
                let dropped = integer(ev["dropped"]) ?? 0
                lost = ". It replaced: " + was + (dropped > 0 ? " (\(dropped) " + (dropped == 1 ? "report" : "reports") + " on them dropped)" : "")
            }
            return (who.map { $0 + " set" } ?? "Set") + " what done means" + (s("doneWhen").map { ": " + $0 } ?? "") + lost
        case "done-when-cleared":
            let who = person ? "You" : nameOf("by")
            // kosmos#10957 follow-up: the checks a clear took off and how many reports went (as the engine).
            var lost = ""
            if let was = s("replaced") {
                let dropped = integer(ev["dropped"]) ?? 0
                lost = ". Its checks were: " + was + (dropped > 0 ? " (\(dropped) " + (dropped == 1 ? "report" : "reports") + " on them dropped)" : "")
            }
            return (who.map { $0 + " took" } ?? "Took") + " off what done means" + lost
        // kosmos#8679: the page's check-reported and edited (kosmos#8664) words; before, both showed their bare kind.
        case "check-reported":
            let who = nameOf("by") ?? "An agent"
            let check = integer(ev["check"]).flatMap { $0 >= 1 ? "\($0)" : nil } ?? "?"
            return who + " says done-when check " + check + (ev["met"] as? Bool == true ? " is met" : " is not met")
                + (s("how").map { ": " + $0 } ?? "")
                + (isFalse(ev["met"]) ? integer(ev["movedTo"]).flatMap { $0 > 0 ? (s("how").flatMap(\.last).map { ".!?".contains($0) } == true ? " " : ". ") + "Moved to task \($0)" : nil } ?? "" : "")
        case "check-corrected":   // kosmos#10880 slice 2: a check reported again after its task closed
            let who = nameOf("by") ?? "An agent"
            let check = integer(ev["check"]).flatMap { $0 >= 1 ? "\($0)" : nil } ?? "?"
            let met = ev["met"] as? Bool == true
            guard let was = ev["wasMet"] as? Bool else {   // its first report, made after the close
                return who + " says done-when check " + check + (met ? " is met" : " is not met") + " after it closed" + (s("how").map { ": " + $0 } ?? "")
            }
            return who + " corrected done-when check " + check + (met ? " to met" : " to not met") + (was ? " (was met)" : " (was not met)") + " after it closed"
                + (s("how").map { ": " + $0 } ?? "")
        // kosmos#10592: a review recorded as its own event, in the page's words (tkActPhrase's reviewed case).
        case "reviewed":
            let who = nameOf("by") ?? "An agent"
            let out = ["approved": "approved", "changes": "changes asked", "finding": "a finding"][s("outcome") ?? ""] ?? ""
            var of: [String] = [s("scope"), s("version")].compactMap { $0 }
            if let fp = s("fingerprint"), let colon = fp.firstIndex(of: ":"), colon > fp.startIndex {
                of.append("file " + String(fp[...colon]) + String(fp[fp.index(after: colon)...].prefix(8)))
            }
            return who + " reviewed it" + (out.isEmpty ? "" : ": " + out) + (of.isEmpty ? "" : " (" + of.joined(separator: ", ") + ")")
                + (s("note").map { ": " + $0 } ?? "")
        case "edited":
            let who = person ? "You" : nameOf("by")
            var bits: [String] = []
            if let title = ev["title"] as? String { bits.append("the title from " + ((ev["fromTitle"] as? String) ?? "") + " to " + title) }
            if ev["detailCleared"] as? Bool == true { bits.append("cleared the detail") }
            else if ev["detail"] is String { bits.append("changed the detail") }
            var what = bits.isEmpty ? "changed the task" : bits.joined(separator: " and ")
            if what.hasPrefix("the title") { what = "changed " + what }
            return who.map { $0 + " " + what } ?? (what.prefix(1).uppercased() + what.dropFirst())
        case "hold-set":
            var what = s("via") == "agent" ? "Put on hold by an agent" : "Put on hold"
            if let until = s("until") {
                what += " until " + (until.range(of: #"^task #[0-9]+$"#, options: .regularExpression) != nil ? until + " is closed" : timed(until))
            } else if let event = s("untilEvent") {
                what += ", waiting for " + event   // kosmos#10951: an outside event, never read as a time
                if let ask = s("untilEventAt") { what += " (to be asked about again on " + timed(ask) + ")" }   // kosmos#10958
            } else if isTrue(ev["untilCleared"]) { what += ", no longer waiting for anything" }
            // kosmos#7788: an agent's hold that waits on the person, or one that stopped waiting on them.
            return what + (isTrue(ev["forPerson"]) ? ", waiting on you" : isTrue(ev["forPersonCleared"]) ? ", no longer waiting on you" : "")
        case "hold-cleared":
            return s("via") == "agent" ? "Taken off hold by an agent" : s("via") == "close" ? "Taken off hold, as it was closed" : "Taken off hold"
        case "parent-set": return integer(ev["parent"]).map { "Put under task \($0)" } ?? "Put under another task"
        case "parent-cleared": return "Taken out from under its task"
        case "repeat-set": return s("words").map { "Set to repeat " + $0 } ?? "Set to repeat"
        case "repeat-cleared": return "No longer repeats"
        // kosmos#8669: what the task waits for, when it happened, and who was told.
        case "wake-set": return s("words").map { "Set to wake: " + $0 } ?? "Set to wake"
        case "wake-cleared": return "No longer waits for anything"
        case "wake-met": return s("words").map { "Woke: " + $0 } ?? "Woke"
        case "wake-told":
            let who = nameOf("told") ?? "its holder"
            return isFalse(ev["reached"]) ? "Woke; Kosmos could not reach " + who : "Woke; " + who + " was told"
        case "run":
            let who = person ? "You" : nameOf("by")
            let missed = count(ev["missedBefore"]) ?? 0
            let missedWords = missed == 0 ? ""
                : ", after " + (ev["missedMore"] as? Bool == true ? "more than \(missed) missed runs" : missed == 1 ? "1 missed run" : "\(missed) missed runs")
            let unchanged = ev["unchanged"] as? Bool == true ? (ev["inferred"] as? Bool == true ? ", the same note again" : ", nothing new") : ""
            // kosmos#10979: the file the run named, with the time Kosmos read off it and whether that is since the run before.
            var fileWords = ""
            if let name = s("file"), let at = s("fileAt") {
                let since = s("fileSince") == "set" ? "it was set to repeat" : s("fileSince") == "made" ? "the task was made" : "the run before"
                if let inRun = ev["fileInRun"] as? Bool {
                    fileWords = ", named " + name + " (" + (inRun ? "changed " + timed(at) + ", since " : "last changed " + timed(at) + ", not since ") + since + ")"
                } else {
                    fileWords = ", named " + name + " (last changed " + timed(at) + ")"
                }
            }
            return (who.map { $0 + " ran it" } ?? "Ran") + (ev["late"] as? Bool == true ? ", late" : "") + missedWords + unchanged + fileWords
                + (s("note").map { ": " + $0 } ?? "")
        case "reviewer-set": return person ? "You will be told if a run is missed" : (nameOf("who") ?? "An agent") + " will be told if a run is missed"
        case "reviewer-cleared": return "Nobody is told now if a run is missed"
        case "hold-stale":
            let who = nameOf("told") ?? "its owner"
            // kosmos#10958: an event with a date to ask again came due on its date (askAt); Kosmos cannot see the event itself.
            if let askAt = s("askAt"), let event = s("metEvent") {
                return "Its date to ask again passed (" + timed(askAt) + "), waiting for " + event + "; "
                    + (isFalse(ev["reached"]) ? "Kosmos could not reach " + who : who + " was asked whether it can come off hold")
            }
            // kosmos#7180: told because what the hold waited for happened, not because of the room's posts.
            if let met = s("met") {
                return "What its hold waited for happened (" + timed(met) + "); "
                    + (isFalse(ev["reached"]) ? "Kosmos could not reach " + who : who + " was told it can come off hold")
            }
            return ev["reached"] as? Bool == false
                ? "Still on hold while " + who + " worked in its project room; Kosmos could not reach " + who
                : "Still on hold while " + who + " worked in its project room; " + who + " was asked whether the hold still stands"
        // kosmos#8581: its holder was told a run is due (engine/repeatdue.js), as the page words it.
        case "due-told":
            let who = nameOf("told") ?? "its holder"
            return ev["reached"] as? Bool == false ? "A run was due; Kosmos could not reach " + who : "A run was due; " + who + " was told"
        // kosmos#9436: its holder was told the task's due date had passed (engine/duepasttell.js), as the page words it.
        case "due-passed-told":
            // In plain steps: an older Swift (CI's) can refuse one long chained expression that a newer one accepts.
            let who: String = nameOf("told") ?? "its holder"
            var said: String = "Its due date passed"
            if let day = s("dueDate") { said = "Its due date, " + day + ", passed" }
            if isFalse(ev["reached"]) { return said + "; Kosmos could not reach " + who }
            return said + "; " + who + " was told"
        // kosmos#11206: an agent told that this built work has not been opened (engine/builtunseentell.js), as the page words it.
        case "built-unseen-told":
            let who: String = nameOf("told") ?? "its builder"
            let said: String = "Built two weeks ago or more, and no record of you opening it since; "
            if isFalse(ev["reached"]) { return said + "Kosmos could not reach " + who }
            return said + who + " was told"
        case "missed":
            let count = ev["count"].map { "\($0)" } ?? ""
            let runs = ev["more"] as? Bool == true ? "More than " + count + " runs missed" : (number(ev["count"]) ?? 0) > 1 ? count + " runs missed" : "A run was missed"
            if person { return runs + "; you review it" }
            let who = nameOf("told") ?? "its reviewer"
            return runs + (ev["reached"] as? Bool == false ? "; Kosmos could not reach " + who : "; " + who + " was told")
        // kosmos#10153: the person left the runs missed while Kosmos was not running for the next run (taskactphrase.js).
        case "missed-left":
            let n = number(ev["count"]) ?? 0
            return isTrue(ev["more"]) ? "More than \(Int(n)) missed runs left for the next run" : n > 1 ? "\(Int(n)) missed runs left for the next run" : "Missed run left for the next run"
        case "said": return (nameOf("who").map { $0 + ": " } ?? "") + (ev["text"] as? String ?? "")
        case "kept-sent", "kept-dropped":
            let to = nameOf("to") ?? "an agent"
            let built = ev["built"] as? Bool == true
            let from = nameOf("from")
            let personSent = ev["person"] as? Bool == true
            let subject = built ? (from.map { "the built notice from " + $0 } ?? "a built notice")
                : personSent ? "your message" : from.map { "the message from " + $0 } ?? "a message"
            let Subject = built ? (from.map { "The built notice from " + $0 } ?? "A built notice")
                : personSent ? "Your message" : from.map { "A message from " + $0 } ?? "A message"
            let behind = ev["behind"] as? Bool == true
            if kind == "kept-dropped" {
                return Subject + " to " + to + " was never sent: Kosmos kept it " + (behind ? "behind earlier messages" : "while " + to + " was out of usage")
                    + " and could not send it within a day"
            }
            let kept = behind ? ", kept behind earlier messages, " : ", kept while " + to + " was out of usage, "
            let when = behind ? "once the messages ahead of it had gone" : "once " + to + " was back"
            return s("state") == "unconfirmed"
                ? "Kosmos tried to send " + subject + " to " + to + " " + when + ", but could not confirm " + to + " got it"
                : Subject + " to " + to + kept + "was sent " + when
        case "closed":
            if let r = integer(ev["replacedBy"]) { return "Closed as replaced by task \(r)" }
            if ev["notRun"] as? Bool == true { return "Closed without running" }   // kosmos#8301
            if ev["noLongerNeeded"] as? Bool == true { return "Closed: delivered, and no longer needed" }   // kosmos#11206
            if s("via") == "parent", let p = integer(ev["parent"]) { return "Marked done with task \(p)" }   // kosmos#7514
            return "Marked done"
        case "not-run": return "Marked as not run"   // kosmos#8301
        case "replaced": return integer(ev["replacedBy"]).map { "Marked as replaced by task \($0)" } ?? "Marked as replaced"
        case "undone":
            let files = count(ev["files"]) ?? 0
            return files == 1 ? "One file\u{2019}s changes undone" : "File changes undone (\(files) files)"
        case "reopened":
            let who = person ? "You" : nameOf("by")
            return (who.map { $0 + " put it back" } ?? "Put back") + (s("why").map { ": " + $0 } ?? "")
        case "built":
            let who = person ? "You" : nameOf("by")
            return (who.map { $0 + " marked it built" } ?? "Marked built") + (s("note").map { ": " + $0 } ?? "")
        case "files-delivered":   // kosmos#10880: a file sent again after its task closed
            let who = nameOf("by") ?? "An agent"
            return who + " sent " + (s("files") ?? "a file") + " again after it closed" + (s("note").map { ": " + $0 } ?? "")
        case "unbuilt":
            if s("reason") == "new work" { return "No longer built: there is new work on it" }
            if s("reason") == "it repeats" { return (person ? "You made it repeat" : "Made to repeat") + ", so it is no longer built" }
            let who = person ? "You" : nameOf("by")
            return who.map { $0 + " took the built mark off" } ?? "Built mark taken off"
        case "build-accepted":   // kosmos#10704
            return (person ? "You accepted the build" : "Build accepted") + "; it keeps repeating"
        default: return kind
        }
    }

    // tkActRowsHtml: one row per event, oldest first, with two or more quiet runs in a row folded into one.
    static func activityRows(_ events: [[String: Any]], name: (String) -> String) -> [ActivityRow] {
        func at(_ ev: [String: Any]) -> Date? { (ev["at"] as? String).flatMap(Tasks.parseISO) }
        func quiet(_ ev: [String: Any]) -> Bool {
            ev["kind"] as? String == "run" && ev["unchanged"] as? Bool == true && ev["late"] as? Bool != true && !((number(ev["missedBefore"]) ?? 0) >= 1)
        }
        func row(_ n: Int, _ mark: String) -> ActivityRow {
            let ev = events[n]
            let said = activitySaid(ev, name: name)   // kosmos#11297
            var r = ActivityRow(id: mark + "\(n)@" + (ev["at"] as? String ?? ""), at: at(ev), text: said.text, files: said.files)
            if ["closed", "replaced"].contains(ev["kind"] as? String ?? ""), let by = integer(ev["replacedBy"]), r.text.hasSuffix("task \(by)") { r.task = by }
            return r
        }
        var out: [ActivityRow] = []
        var i = 0
        while i < events.count {
            var j = i
            while j < events.count && quiet(events[j]) { j += 1 }
            if j - i >= 2 {
                let group = Array(events[i..<j])
                let inferred = group.filter { $0["inferred"] as? Bool == true }.count
                let what = inferred == 0 ? " runs found nothing new" : inferred == group.count ? " runs repeated the same note"
                    : " runs found nothing new or repeated the same note"
                out.append(ActivityRow(id: "\(i)@" + (group[0]["at"] as? String ?? ""), at: at(group[group.count - 1]), text: "\(group.count)" + what,
                                       folded: (i..<j).map { row($0, "run") }))
                i = j
            } else {
                out.append(row(i, ""))
                i += 1
            }
        }
        return out
    }

    static let activityEmpty = "Nothing yet. As this task is worked on, what happens shows up here."
    static let activityUnread = "We could not read the activity just now."

    static func isFalse(_ v: Any?) -> Bool { (v as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() && !$0.boolValue } ?? false }
    // A JSON number as a Double (counts may come as Int or Double).
    fileprivate static func number(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }
    // A whole count of at least 1, clamped so no number the Mac sends can trap (the board's Number(x) >= 1).
    fileprivate static func count(_ v: Any?) -> Int? {
        guard let d = number(v), d.isFinite, d >= 1 else { return nil }
        return Int(min(d, 1_000_000_000).rounded(.down))
    }
}

// MARK: Saying something, the due date, and the words (kosmos#8958 slice B1: the board's tkSayPost, saveTaskDue, tk-editform)

extension Board {
    static let taskSayPlaceholder = "Say something about this task"
    static let taskSayLabel = "Add a message to this task"
    static let taskSayNote = "A message is recorded on the task, shows in the activity above, and is sent to the agents assigned to the task."
    static let taskSayMax = 2000
    static let taskSayFailed = "we could not record that message"
    static let taskSayUnreached = "we could not reach Kosmos to record that message"
    static let taskDueFailed = "we could not set that due date"
    static let taskDueUnreached = "we could not reach Kosmos to set that date"
    static let taskEditOpen = "Edit title or detail"
    static let taskEditTitle = "What needs doing?"
    static let taskEditDetail = "Anything they should know"
    static let taskEditTitleMax = 200
    static let taskEditDetailMax = 2000
    static let taskEditNeedsTitle = "A task needs a title: say what needs doing."
    static let taskEditFailed = "we could not change that task"

    // The board's maxlength and the Mac count UTF-16 units, so the phone's caps do too.
    static func capped(_ text: String, _ max: Int) -> String {
        guard text.utf16.count > max else { return text }
        var t = text
        while t.utf16.count > max { t.removeLast() }
        return t
    }
    // Line ends as the board's form reads them (/\r\n?/g).
    static func boardLineEnds(_ text: String) -> String {
        text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    }

    fileprivate static func taskPost(_ url: URL?, _ body: [String: Any]) -> URLRequest? {
        guard let url, let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        var r = URLRequest(url: url)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = data
        return r
    }

    // POST .../task/<n>/message {text}: the words trimmed; nothing for an empty box (the board sends nothing either).
    static func taskMessageRequest(mac: URL, project: String, number: Int, text: String) -> URLRequest? {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return nil }
        return taskPost(taskRoute(mac: mac, project: project, number: number, "message"), ["text": words])
    }

    // POST .../task/<n>/due {dueDate}: a calendar date (YYYY-MM-DD), or nil to clear it.
    static func taskDueRequest(mac: URL, project: String, number: Int, due: String?) -> URLRequest? {
        if let due, dueDay(due) == nil { return nil }
        return taskPost(taskRoute(mac: mac, project: project, number: number, "due"), ["dueDate": due.map { $0 as Any } ?? NSNull()])
    }

    // POST .../task/<n>/text with only what changed (the board's form): nil when nothing did.
    static func taskTextRequest(mac: URL, project: String, number: Int, body: [String: Any]) -> URLRequest? {
        guard !body.isEmpty else { return nil }
        return taskPost(taskRoute(mac: mac, project: project, number: number, "text"), body)
    }

    // The day a due date names, read in the person's own calendar (the Mac keeps the date alone, no time zone).
    private static func dueFormatter(_ calendar: Calendar) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = calendar.timeZone
        f.dateFormat = "yyyy-MM-dd"
        return f
    }
    static func dueDay(_ s: String, calendar: Calendar = .current) -> Date? {
        guard s.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil,
              let d = dueFormatter(calendar).date(from: s), dueString(d, calendar: calendar) == s else { return nil }
        return d
    }
    static func dueString(_ d: Date, calendar: Calendar = .current) -> String { dueFormatter(calendar).string(from: d) }

    // kosmos#9436 item 2 slice 3: an open task whose due date has gone by on this phone's calendar, as the board says it
    // (engine/localstamp.js dayPassed, the page's tskDuePassed). A date is a whole day: it has passed only once that day
    // has ended, never on the day itself. A closed task, and a date this phone cannot read, never read as passed.
    static func duePassed(_ day: String?, closed: Bool, now: Date = Date(), calendar: Calendar = .current) -> Bool {
        guard !closed, let day, dueDay(day, calendar: calendar) != nil else { return false }
        return day < dueString(now, calendar: calendar)
    }

    // The Due section's picker: a date being chosen is kept only while it differs from the one the Mac holds, so a
    // draft that came back to the stored day, or that the stored day moved to, is dropped rather than left to show
    // later as a change nobody is making.
    static func keptDraft(_ draft: String?, stored: String?) -> String? {
        guard let draft, dueDay(draft) != nil, draft != stored else { return nil }
        return draft
    }
    // What the section shows: a date being chosen (Set and Cancel), a stored date (Clear), a stored date this phone cannot
    // read (said as kept, with Clear), or none (Set a due date).
    enum DueControls: Equatable { case choosing(String), stored(String), unreadable(String), none }
    static func dueControls(stored: String?, draft: String?) -> DueControls {
        if let d = keptDraft(draft, stored: stored) { return .choosing(d) }
        if let s = stored { return dueDay(s) != nil ? .stored(s) : .unreadable(s) }
        return .none
    }

    enum TaskEdit: Equatable { case nothing, needsTitle, send([String: String?]) }
    // The board's Save: both trimmed; a title is needed; only what differs from what the form opened with is sent, and
    // an emptied detail goes as null (cleared). Line ends compared as a textarea gives them back.
    static func taskEdit(title: String, detail: String, openedTitle: String, openedDetail: String?) -> TaskEdit {
        // A title is one line: a line break in it is a space. (The board's text input drops a stored line break instead,
        // and so sends such a title back as changed; the phone compares both sides one line, below, and does not.)
        func oneLine(_ s: String) -> String { boardLineEnds(s).replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespacesAndNewlines) }
        let t = oneLine(title)
        let d = detail.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return .needsTitle }
        var body: [String: String?] = [:]
        if t != oneLine(openedTitle) { body["sentence"] = t }
        let was = boardLineEnds(openedDetail ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if d != was { body["detail"] = d.isEmpty ? .some(nil) : .some(d) }
        return body.isEmpty ? .nothing : .send(body)
    }
    static func taskTextBody(_ edit: [String: String?]) -> [String: Any] {
        edit.mapValues { $0.map { $0 as Any } ?? NSNull() }
    }

    // A write's answer: a 2xx is done; a refusal is the Mac's own words, else the board's; no answer, the board's
    // could-not-reach words.
    static func taskWriteResult(status: Int, body: Data?, failed: String, unreached: String) -> TaskActResult {
        if (200...299).contains(status) { return .done }
        if status == 0 { return .refused(unreached) }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if let e = obj?["error"] as? String, !e.isEmpty { return .refused(e) }
        return .refused(failed)
    }

    // #5842 on the board: who a message on the task did NOT reach, one line per agent (its worst outcome when listed
    // twice), in the page's own sentences. nil when every assignee got it, or the answer had no list (the board says
    // nothing then either).
    static func taskSaidLine(_ body: Data?, name: (String) -> String) -> String? {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        guard let all = obj?["delivered"] as? [Any] else { return nil }
        // The board tests the list as it came (an empty one means nobody is assigned); entries that are not objects are
        // skipped after that.
        if all.isEmpty { return "No agent is assigned to this task, so nobody was told." }
        let list = all.compactMap { $0 as? [String: Any] }
        func rank(_ s: String?) -> Int { s == "could_not" ? 3 : s == "placed" ? 0 : s == "held" ? 1 : 2 }
        var order: [String] = []
        var by: [String: [String: Any]] = [:]
        for d in list {
            // The board's String(d.agent == null ? '' : d.agent).trim().
            let raw = d["agent"]
            let key = raw == nil || raw is NSNull ? "" : String(describing: raw!).trimmingCharacters(in: .whitespacesAndNewlines)
            if let had = by[key] { if rank(d["state"] as? String) > rank(had["state"] as? String) { by[key] = d } } else { order.append(key); by[key] = d }
        }
        var lines: [String] = []
        for sn in order {
            guard let d = by[sn] else { continue }
            let state = d["state"] as? String ?? ""
            // kosmos#11466 (Josh 12-18): one Kosmos holds and sends itself is said as a placed one: nothing.
            if state == "placed" || state == "held" { continue }
            let who = sn.isEmpty ? "an agent" : name(sn)
            let lead = sn.isEmpty ? "An agent" : who
            let why = d["because"] as? String ?? ""
            func has(_ s: String) -> Bool { why.contains(s) }
            if state == "could_not" {
                let line = has("switched off in this project")
                    ? lead + " is switched off in this project, so it was not told. Switch it on in the project's members to send it work here."
                    : has("not on this project any more") ? lead + " is not on this project any more, so it was not told."
                    : has("could not keep this one") ? "Kosmos could not keep your message for " + who + ", so it was not told."
                    : has("input box already holds text") ? lead + "'s input box held text that had not been sent, so it was not told."
                    : "Kosmos could not reach " + who + ", so it was not told."
                lines.append(line + " Your message stays on the task.")
            } else {
                lines.append("Kosmos could not confirm that " + who + " got it.")
            }
        }
        return lines.isEmpty ? nil : lines.joined(separator: " ")
    }
}

// MARK: Putting it on hold and taking it off (kosmos#8958 slice B2: the board's tk-hold button)

extension Board {
    static func holdTitle(onHold: Bool) -> String { onHold ? "Take off hold" : "Put on hold" }
    static let holdCheckFailed = "We could not check that task just now, so nothing changed."
    static let holdTaskGone = "That task is no longer on this project, so nothing changed."
    static let holdAlready = "This is already on hold, so nothing changed."
    static let holdFailed = "We could not change that task."
    static let holdUnreached = "We could not reach Kosmos to change that task."
    // The board cuts this ask off the unhold route's sentence and puts a Choose who button under it (slice B7: here too).
    static let holdAssignAsk = " To choose who, assign it now."
    static let holdChoose = "Choose who"
    static let holdChooseNobody = "Add an agent to this project first, then you can put them on it."

    // POST .../task/<n>/hold {onHold}, or slice B8's whole body.
    static func taskHoldRequest(mac: URL, project: String, number: Int, onHold: Bool) -> URLRequest? {
        taskHoldRequest(mac: mac, project: project, number: number, body: ["onHold": onHold])
    }
    static func taskHoldRequest(mac: URL, project: String, number: Int, body: [String: Any]) -> URLRequest? {
        guard let url = taskRoute(mac: mac, project: project, number: number, "hold"),
              let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
        var hold = URLRequest(url: url)
        hold.httpMethod = "POST"
        hold.setValue("application/json", forHTTPHeaderField: "Accept")
        hold.setValue("application/json", forHTTPHeaderField: "Content-Type")
        hold.httpBody = data
        return hold
    }

    // What the unhold route says next (who gets the task now), or nil: a hold answers with none. `choose` is where the
    // board shows Choose who: the route's closing ask, or a free part beside one somebody is on (its looseBesideHeld).
    struct HoldNext: Equatable { let words: String; let choose: Bool }
    static func holdNextLine(_ body: Data?, page: TaskPage? = nil) -> HoldNext? {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        guard var next = obj?["next"] as? String, !next.isEmpty else { return nil }
        var ask = false
        if next.hasSuffix(holdAssignAsk) { next.removeLast(holdAssignAsk.count); ask = true }
        let open = page?.parts.filter { !$0.closed } ?? []
        let looseBesideHeld = open.contains { $0.who != nil } && open.contains { $0.who == nil }
        if next.isEmpty { return nil }
        return HoldNext(words: next, choose: ask || looseBesideHeld)
    }

    // The board's tkHoldNextSig: what the next sentence was read from (open, held or closed, who is on each open part,
    // and the project's pause and members, named or not: review 2). Narrower than the board's in one way (review 3):
    // members are the parsed session names, sorted, so a member with no session name, or the roster's order, does not
    // count here; the line can then stay where the board would take it down, never the reverse. `project` is the shown page, for a task read
    // out of the hold route's answer, which carries no project.
    static func holdNextSig(_ t: TaskPage, project: TaskPage? = nil) -> String {
        let p = project ?? t
        let state = t.closed ? "closed" : t.onHold ? "held" : "open"
        let who = t.parts.filter { !$0.closed }.map { $0.who ?? "" }.joined(separator: ",")
        let proj = (p.projectPaused ? "paused" : "live") + ":" + p.memberSessions.sorted().joined(separator: ",")
        return state + "|" + who + "|" + proj
    }

    // The task the hold route's answer describes (its `task`), read as a task page; nil when the answer has none. The
    // board records the next sentence against this task, not against its own read after the post (review 2).
    static func holdAnswerTask(_ body: Data?, project: String, number: Int) -> TaskPage? {
        guard let obj = body.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }),
              var task = obj["task"] as? [String: Any] else { return nil }
        task["number"] = number
        guard let wrapped = try? JSONSerialization.data(withJSONObject: ["projects": [["id": project, "tasks": [task]]]]),
              case .page(let t) = parseTaskPage(wrapped, project: project, number: number) else { return nil }
        return t
    }
}

// MARK: What a hold waits for and why (kosmos#8958 slice B8: the board's tkPaintHoldUntil, tkHoldChoice and tk-hold-save)

extension Board {
    enum HoldFor: String, CaseIterable, Equatable {
        // kosmos#10964: `event` is an outside event an agent set (#10951). The person never chooses it; it is shown while one
        // is stored, so choosing Nothing in particular is a change, and Save then clears it and keeps the hold (the board's
        // disabled "An outside event" option).
        case nothing = "", task, at, event
        var words: String {
            switch self {
            case .nothing: return "Nothing in particular"
            case .task: return "Another task to close"
            case .at: return "A date and time"
            case .event: return "An outside event"
            }
        }
    }
    // What the Wait for menu offers: the three a person can choose, and the stored outside event while there is one.
    static func holdForChoices(stored: HoldChoice) -> [HoldFor] {
        [.nothing, .task, .at] + (stored.kind == .event ? [.event] : [])
    }
    // What the form holds. `task` and `at` keep their own value whichever kind shows, as the board's two inputs do.
    struct HoldChoice: Equatable {
        var kind: HoldFor = .nothing
        var task: Int? = nil
        var at: Date? = nil
        var why = ""
    }
    // Another of the project's tasks, as the form can offer it. `waitsHere`: it is on hold until this one closes.
    struct HoldTask: Equatable { let number: Int; let words: String; let closed: Bool; let waitsHere: Bool }
    struct TaskHold: Equatable {
        let because: String?
        let suggest: String?
        let confirmedAt: Date?
        // The stored condition as the Mac sends it, kept whole so that a Save that does not change it sends the same one
        // back; and what the form reads in it.
        let untilRaw: Data?
        let stored: HoldChoice
        // The Mac's own reading of it (holdUntil): its words, and whether it has happened. `gone`: the task it names is no
        // longer on the project.
        let untilWords: String?
        let untilMet: Bool
        let untilGone: Bool
        let tasks: [HoldTask]
        // kosmos#10951: an outside event the hold waits for, as stored. Kosmos cannot see it happen, and its words are never
        // read as a task or a time. The form reads it as `.event` (kosmos#10964): an unchanged Save sends it back whole, and
        // choosing Nothing in particular clears it.
        var untilEvent: String? = nil
        // kosmos#10958: that event's date to ask again about it, in the Mac's reading (holdUntil.at); met is untilMet.
        var untilEventAt: Date? = nil
    }
    static func holdMinute(_ d: Date) -> Date { Date(timeIntervalSince1970: (d.timeIntervalSince1970 / 60).rounded(.down) * 60) }
    // The task number in the Mac's "task #12 is closed", the board's /^task #(\d+) is closed$/.
    static func holdUntilTask(_ words: String) -> Int? {
        guard words.hasPrefix("task #"), words.hasSuffix(" is closed") else { return nil }
        let n = words.dropFirst(6).dropLast(10)
        return !n.isEmpty && n.allSatisfy({ $0.isASCII && $0.isNumber }) ? Int(n) : nil
    }
    fileprivate static func taskHold(_ t: [String: Any], number: Int, tasks: [[String: Any]], closed: ([String: Any]) -> Bool) -> TaskHold {
        func text(_ v: Any?) -> String? { (v as? String).flatMap { $0.isEmpty ? nil : $0 } }
        let raw = t["onHoldUntil"] as? [String: Any]
        let read = t["holdUntil"] as? [String: Any]
        let words = text(read?["words"])
        var stored = HoldChoice(why: text(t["onHoldBecause"]) ?? "")
        if let n = integer(raw?["task"]) { stored.kind = .task; stored.task = n }
        else if text(raw?["event"]) != nil { stored.kind = .event }   // kosmos#10964: in the board's order (tkHoldStoredChoice); kosmos#10958: an event's date to ask again is never read as a time
        else if let at = text(raw?["at"]).flatMap(Tasks.parseISO) { stored.kind = .at; stored.at = holdMinute(at) }
        let named = text(raw?["event"]) == nil ? words.flatMap(holdUntilTask) : nil   // kosmos#10951: an event never names a task
        return TaskHold(
            because: text(t["onHoldBecause"]), suggest: text(t["onHoldSuggest"]), confirmedAt: text(t["onHoldConfirmedAt"]).flatMap(Tasks.parseISO),
            untilRaw: raw.flatMap { try? JSONSerialization.data(withJSONObject: $0, options: .sortedKeys) }, stored: stored,
            untilWords: words, untilMet: read?["met"] as? Bool == true,
            untilGone: named.map { n in !tasks.contains { integer($0["number"]) == n } } ?? false,
            tasks: tasks.compactMap { x -> HoldTask? in
                guard let n = integer(x["number"]), n != number else { return nil }
                let its = (x["onHoldUntil"] as? [String: Any]).flatMap { integer($0["task"]) }
                return HoldTask(number: n, words: holdTidy(text(x["sentence"]) ?? ""), closed: closed(x), waitsHere: x["onHold"] as? Bool == true && its == number)
            }, untilEvent: text(raw?["event"]), untilEventAt: text(raw?["event"]) == nil ? nil : text(read?["at"]).flatMap(Tasks.parseISO))
    }

    // Words as the board and the engine tidy them (/\s+/g to one space, trimmed), so a stray space is no change.
    static func holdTidy(_ words: String) -> String {
        words.unicodeScalars.split { jsSpace($0) }.map { String(String.UnicodeScalarView($0)) }.joined(separator: " ")
    }
    private static func jsSpace(_ c: Unicode.Scalar) -> Bool {
        switch c.value {
        case 0x09...0x0D, 0x20, 0xA0, 0x1680, 0x2000...0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF: return true
        default: return false
        }
    }

    static let holdWhyMax = 200
    static let holdSection = "On hold"
    static let holdForLabel = "Wait for"
    static let holdForSpoken = "Wait for: what this hold waits for"
    static let holdUntilLabel = "Until"
    static let holdTaskSpoken = "Until: the task this hold waits for"
    static let holdAtSpoken = "Until: the date and time this hold waits for"
    static let holdWhyLabel = "Why"
    static let holdWhySpoken = "Why this task is on hold, in your own words"
    static let holdWhyPrompt = "Optional"
    static let holdSaveSpoken = "Save what this hold waits for and why"
    static let holdChooseTask = "Choose a task"
    static let holdSaved = "Saved."
    static let holdSaveFailed = "We could not change what that hold waits for."
    static let holdTakenOff = "This was taken off hold, so nothing changed."
    static let holdAhead = "Choose a time from now to a year ahead."   // the phone's own: the board's box says it by itself
    static func holdTakeover(forPerson: Bool, paused: Bool) -> String {
        forPerson && !paused
            ? "Saving makes this hold yours, so only you can take it off, and the task leaves Needs Your Decision."
            : "Saving makes this hold yours, so only you can take it off."
    }

    // Whether two choices wait for the same thing, times to the minute as the form shows them (tkHoldSameWait).
    static func holdSameWait(_ a: HoldChoice, _ b: HoldChoice) -> Bool {
        guard a.kind == b.kind else { return false }
        switch a.kind {
        case .nothing: return true
        case .task: return a.task == b.task
        case .at: return a.at.map(holdMinute) == b.at.map(holdMinute)
        case .event: return true   // its words are not the form's to change
        }
    }
    static func holdSame(_ a: HoldChoice, _ b: HoldChoice) -> Bool { holdSameWait(a, b) && holdTidy(a.why) == holdTidy(b.why) }
    // From a minute ahead to 365 days, as the board's picker: to the minute, and a passing minute does not move it.
    static func holdRange(now: Date) -> ClosedRange<Date> { holdMinute(now.addingTimeInterval(60))...holdMinute(now.addingTimeInterval(365 * 86_400)) }
    static func holdAheadOK(_ c: HoldChoice, now: Date) -> Bool { c.at.map { holdRange(now: now).contains(holdMinute($0)) } ?? false }
    // Whether Save can be pressed: something differs, and the wait is whole. A time is checked as still ahead only when the
    // wait was changed, so a reason can be saved on a hold whose time has passed (tkHoldDirty).
    static func holdReady(_ c: HoldChoice, stored: HoldChoice, now: Date) -> Bool {
        if holdSame(c, stored) { return false }
        if holdSameWait(c, stored) { return true }
        switch c.kind {
        case .nothing: return true
        case .task: return c.task != nil
        case .at: return holdAheadOK(c, now: now)
        case .event: return false   // never chosen: only kept as stored, which the line above already allows
        }
    }
    // A time was chosen, and it is not from a minute ahead to a year: the only thing wrong with the choice.
    static func holdLate(_ c: HoldChoice, stored: HoldChoice, now: Date) -> Bool {
        c.kind == .at && c.at != nil && !holdSameWait(c, stored) && !holdAheadOK(c, now: now)
    }
    // The choice as the stored hold moves under it: the wait and the reason each follow what is stored unless the person
    // changed that one (the board's repaint). nil once nothing is unsaved.
    static func holdFollow(_ draft: HoldChoice?, base: HoldChoice?, stored: HoldChoice?) -> HoldChoice? {
        guard var d = draft, let stored else { return nil }
        if let base {
            if holdSameWait(d, base) { d.kind = stored.kind; d.task = stored.task ?? d.task; d.at = stored.at ?? d.at }
            if holdTidy(d.why) == holdTidy(base.why) { d.why = stored.why }
        }
        return holdSame(d, stored) ? nil : d
    }
    // The first time offered, when none is stored: tomorrow at nine.
    static func holdFirstTime(now: Date, calendar: Calendar = .current) -> Date {
        let day = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now.addingTimeInterval(86_400)
        return calendar.date(bySettingHour: 9, minute: 0, second: 0, of: day) ?? day
    }

    // The tasks a hold can wait for (tkHoldTaskOptions): the project's open ones, the stored one and the one chosen even once
    // closed, and never one that itself waits for this task (unless it is stored). One stored and gone is said as gone.
    struct HoldOption: Equatable, Hashable { let value: Int?; let words: String }
    static func holdOptions(_ h: TaskHold, chosen: Int?) -> [HoldOption] {
        let waits = h.stored.kind == .task ? h.stored.task : nil
        let list = h.tasks.filter { (!$0.closed || $0.number == waits || $0.number == chosen) && (!$0.waitsHere || $0.number == waits || $0.number == chosen) }
        var all = [HoldOption(value: nil, words: holdChooseTask)]
        all += list.map { x in
            let long = x.words.utf16.count > 60
            return HoldOption(value: x.number, words: "#\(x.number)" + (x.words.isEmpty ? "" : " " + (long ? capped(x.words, 59) + "\u{2026}" : x.words)))
        }
        // The board says only the stored one as gone. One chosen here and gone since is said so too: a menu must hold its pick.
        for n in Set([waits, chosen].compactMap { $0 }).sorted() where !list.contains(where: { $0.number == n }) {
            all.append(HoldOption(value: n, words: "#\(n) (no longer on this project)"))
        }
        return all
    }

    // POST .../task/<n>/hold with only what was changed: an unchanged wait goes back as it is kept now (`now`), to the second,
    // since a hold from a screen sets exactly the condition it sends (kosmos#7749 review 1).
    static func taskHoldSaveBody(_ c: HoldChoice, base: HoldChoice, now: TaskHold) -> [String: Any] {
        var body: [String: Any] = ["onHold": true]
        if holdSameWait(c, base) {
            if let raw = now.untilRaw, let until = try? JSONSerialization.jsonObject(with: raw) { body["until"] = until }
        } else if c.kind == .task, let n = c.task {
            body["until"] = ["task": n]
        } else if c.kind == .at, let at = c.at {
            body["until"] = ["at": holdISO(holdMinute(at))]
        }
        if holdTidy(c.why) != holdTidy(base.why) { body["because"] = holdTidy(c.why) }
        return body
    }
    // What the hold should read once that is saved.
    static func holdAfter(_ c: HoldChoice, base: HoldChoice, now: HoldChoice) -> HoldChoice {
        var after = now
        if !holdSameWait(c, base) { after.kind = c.kind; after.task = c.task; after.at = c.at }
        if holdTidy(c.why) != holdTidy(base.why) { after.why = c.why }
        return after
    }
    static func holdISO(_ d: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = Calendar(identifier: .gregorian)
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"
        return f.string(from: d)
    }
}

extension Board.TaskPage {
    // The hold's lines, one each (the board runs them together): why, how fresh, the holder's suggested answer, and what it
    // waits for in the Mac's own reading. Empty on a task that is not held.
    func holdLines(now: Date, calendar: Calendar = .current) -> [String] {
        guard let h = hold else { return [] }
        var lines: [String] = []
        let fresh = holdConfirmed(now: now, calendar: calendar)
        if let why = h.because {
            lines.append("Why: " + why)
            if let fresh { lines.append(fresh) }
        }
        // tskHoldSuggestWords, for a hold that waits on the person.
        if onHoldForPerson, let s = h.suggest?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty {
            lines.append("Suggested: " + s + (s.last.map { ".!?".contains($0) } == true ? "" : "."))
        }
        if let event = h.untilEvent {
            lines.append("Waiting for: " + event + (event.last.map { ".!?".contains($0) } == true ? "" : ".")   // kosmos#10951
                // kosmos#10958: and its date to ask again, as the board's page says it (tkPaintHold).
                + (h.untilEventAt.map { h.untilMet ? " Its date to ask again has passed, so this can come off hold if that has happened."
                    : " To be asked about again on " + Self.holdWhen($0, calendar: calendar) + "." } ?? ""))
        } else if let words = h.untilWords {
            if let n = Board.holdUntilTask(words) {
                lines.append(h.untilGone ? "Task \(n) is no longer on this project, so this can come off hold."
                    : h.untilMet ? "Task \(n) is closed, so this can come off hold." : "Waiting for task \(n) to close.")
            } else if let at = Tasks.parseISO(words) {
                lines.append(h.untilMet ? "That time has passed, so this can come off hold." : "Waiting until " + Self.holdWhen(at, calendar: calendar) + ".")
            }
        }
        // kosmos#11384: with no reason to say it beside, a wait still to come says it here (not one that can come off hold).
        if h.because == nil, h.untilEvent != nil || h.untilWords != nil, !h.untilMet, !h.untilGone, let fresh { lines.append(fresh) }
        return lines
    }
    // tskHoldConfirmedWords: in whole days on this phone's clock, today with its time (kosmos#11386); nothing for a hold that waits on the person, or a time ahead.
    private func holdConfirmed(now: Date, calendar: Calendar) -> String? {
        guard !onHoldForPerson, let at = hold?.confirmedAt, at <= now else { return nil }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: at), to: calendar.startOfDay(for: now)).day ?? 0
        return "Last confirmed " + (days == 0 ? "today at " + Self.holdTime(at, calendar: calendar) : days == 1 ? "yesterday" : "\(days) days ago") + "."
    }
    static func holdWhen(_ at: Date, calendar: Calendar = .current) -> String { holdFormat(at, "EEEdMMMjmm", calendar) }
    static func holdTime(_ at: Date, calendar: Calendar = .current) -> String { holdFormat(at, "jmm", calendar) }
    private static func holdFormat(_ at: Date, _ template: String, _ calendar: Calendar) -> String {
        let f = DateFormatter()
        f.calendar = calendar
        f.timeZone = calendar.timeZone
        f.setLocalizedDateFormatFromTemplate(template)
        return f.string(from: at)
    }
}

// MARK: When it is done, and what it waits for (kosmos#8958 slice B9: the board's tk-donewhen-row and tk-wake-line)

extension Board {
    // One check, and what an agent said about it (tkCheckResults): nil while nobody has.
    struct TaskCheck: Equatable {
        let words: String
        var met: Bool? = nil
        var how = ""
        var by: String? = nil
        var movedTo: Int? = nil
        // kosmos#9803: reported before a file the task delivered was replaced (its name, "" when it has none).
        var replacedName: String? = nil
        // kosmos#10724: made by the time the person accepted the last build, so about that build (the board's beforeAccept).
        var beforeAccept = false
    }
    // A check of another task, reported not met there because its part moved to this one (kosmos#8668).
    struct MovedCheck: Equatable { let from: Int; let check: Int; let words: String }
    static let checksTitle = "Done when"
    static let movedHereTitle = "Moved here from other tasks"
    static let checkUnreported = "Not reported yet"
    static let closedNotRun = "Closed, not run"
    static let closedNoLongerNeededWords = "Delivered, no longer needed"

    static func checkResults(_ t: [String: Any]) -> [TaskCheck] {
        let stored = t["doneWhenResults"] as? [Any] ?? []
        let accepted = isoDate(t["buildAcceptedAt"] as? String)
        return (t["doneWhen"] as? [Any] ?? []).enumerated().map { i, raw in
            var c = TaskCheck(words: raw as? String ?? "")
            guard i < stored.count, let r = stored[i] as? [String: Any], isTrue(r["met"]) || isFalse(r["met"]), let how = r["how"] as? String else { return c }
            let met = isTrue(r["met"])
            c.met = met
            c.how = how
            c.by = (r["by"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            if !met, let n = integer(r["movedTo"]), n > 0 { c.movedTo = n }
            // kosmos#9803, as tkCheckResults: a stamp needs its name and a time, or it is not read.
            if let rp = r["replaced"] as? [String: Any], let name = rp["name"] as? String, let at = rp["at"] as? String, !at.isEmpty { c.replacedName = name }
            // kosmos#10724, as tkCheckResults: compared as times; a report with no readable time is the accepted build's.
            if let accepted { c.beforeAccept = !(isoDate(r["at"] as? String).map { $0 > accepted } ?? false) }
            return c
        }
    }
    // tskWakeSentence, from the board's words (engine/taskwake.js fieldsOf); nil for none.
    static func wakeSentence(_ t: [String: Any]) -> String? {
        func text(_ v: Any?) -> String? { (v as? String).flatMap { $0.isEmpty ? nil : $0 } }
        let nobody = isTrue(t["wakeNobody"])
        if let words = text(t["wakeWords"])?.trimmingCharacters(in: .whitespacesAndNewlines), let first = words.first {
            return first.uppercased() + words.dropFirst() + (words.last.map { ".!?".contains($0) } == true ? "" : ".")
                + (text(t["wakeProblem"]).map { " Not checked just now: " + $0 + "." } ?? "")
                + (nobody ? " Nobody holds this task, so nobody will be told until someone does." : "")
        }
        if let met = text(t["wakeMetWords"]) {
            return "Woke: " + met + "." + (nobody ? " Nobody holds this task, so nobody has been told."
                : text(t["wakeToldAt"]) == nil ? " Its holder is still to be told."
                : isTrue(t["wakeReached"]) ? " Its holder was told." : " Its holder could not be reached.")
        }
        return nil
    }
    // tkClosedHowWords, of the engine's own word (kosmos#8552).
    static func closedHowWords(_ how: Any?) -> String? {
        switch how as? String {
        case "change": return "with a change"
        case "note": return "on a note"
        case "unbuilt": return "without being marked built"
        default: return nil
        }
    }
}

extension Board.TaskPage {
    // One check as VoiceOver says it: its number, its words, and what is said of it.
    func checkSpoken(_ i: Int, _ c: Board.TaskCheck, roster: [String: String]) -> String {
        "Check \(i + 1): " + c.words + (c.words.last.map { ".!?".contains($0) } == true ? " " : ". ") + checkSays(c, roster: roster)
    }
    // The tasks the state line names, which the board links: the one that replaced this, and those it replaced.
    var stateTasks: [Int] {
        let by = closed ? replacedBy : nil
        return (by.map { [$0] } ?? []) + replaces.filter { $0 != by }
    }
    // What an agent says about a check, and the task its part moved to (the page links that one).
    func checkSays(_ c: Board.TaskCheck, roster: [String: String]) -> String {
        guard let met = c.met else { return Board.checkUnreported }
        return (c.by.map { name($0, roster: roster) } ?? "An agent") + " says " + (met ? "met" : "not met") + ": " + c.how
            // kosmos#10724: a later accept is what its line says instead (tkReplacedWords; the board's check row).
            + (c.beforeAccept ? " (reported before the build was accepted, so not counted until it is reported again)"
                : c.replacedName.map { " (reported before " + ($0.isEmpty ? "the file" : $0) + " was replaced, so not counted until it is reported again)" } ?? "")
    }
}

// MARK: How often it repeats (kosmos#8958 slice B3: the board's Repeats controls, tk-repeat-*)

extension Board {
    // The board's frequency choices (tk-repeat-every), in its order and words.
    enum RepeatEvery: String, CaseIterable, Equatable {
        case never = "", minutes, hour, day, week
        var words: String {
            switch self {
            case .never: return "Never"
            case .minutes: return "Every so many minutes"
            case .hour: return "Every hour"
            case .day: return "Every day"
            case .week: return "Every week"
            }
        }
    }
    // The days as the route reads them (taskrepeat.fromWords), Monday first as the board lists them.
    static let repeatDays: [(key: String, words: String)] = [("mon", "Monday"), ("tue", "Tuesday"), ("wed", "Wednesday"),
        ("thu", "Thursday"), ("fri", "Friday"), ("sat", "Saturday"), ("sun", "Sunday")]
    // The engine's day numbers (Sunday 0), the board's TK_REPEAT_DAYS.
    static let repeatDayOfNumber = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]

    // What the controls hold, each box keeping its own value whichever frequency shows (as the board's inputs do): the
    // minutes box, the time box, a daily rule's other times (kosmos#5752: the box shows the first, the line says them
    // all) and the day. Defaults as the board's tkRepeatShowChoice: 30 minutes, 9am, Monday.
    struct RepeatChoice: Equatable {
        var every: RepeatEvery
        var minutes = "30"
        var at = "09:00"
        var others: [String] = []
        var on = "mon"
    }

    // What a choice sends, as the board's tkRepeatChoice: nothing yet for an empty box (needsMinutes, needsTime). Two
    // choices are the same rule when these are equal, which is how Save knows there is nothing to save. Unlike the
    // board, a daily list is compared sorted on both sides (the engine stores it sorted, so the two agree on real data).
    enum RepeatWire: Equatable {
        case clear, hour, minutes(String), day(String), week(on: String, at: String), needsMinutes, needsTime
    }
    static func repeatWire(_ c: RepeatChoice) -> RepeatWire {
        switch c.every {
        case .never: return .clear
        case .hour: return .hour
        case .minutes:
            let m = c.minutes.trimmingCharacters(in: .whitespacesAndNewlines)
            if m.isEmpty { return .needsMinutes }
            // Written as the board stores it (review 2 on the board): "030" is 30, and 60 minutes is the hourly rule.
            let n = m.allSatisfy({ $0.isASCII && $0.isNumber }) ? (Int(m).map(String.init) ?? m) : m
            return n == "60" ? .hour : .minutes(n)
        case .day:
            if c.at.isEmpty { return .needsTime }
            if c.others.isEmpty { return .day(c.at) }
            return .day(Array(Set([c.at] + c.others)).sorted().joined(separator: ","))
        case .week:
            if c.at.isEmpty { return .needsTime }
            return .week(on: c.on, at: c.at)
        }
    }
    // The request body for a choice (the board's JSON), nil while a box is empty.
    static func repeatBody(_ w: RepeatWire) -> [String: Any]? {
        switch w {
        case .clear: return ["clear": true]
        case .hour: return ["every": "hour"]
        case .minutes(let n): return ["every": "minutes", "at": n]
        case .day(let at): return ["every": "day", "at": at]
        case .week(let on, let at): return ["every": "week", "on": on, "at": at]
        case .needsMinutes, .needsTime: return nil
        }
    }
    // The board's tkRepeatDirty line for an empty box.
    static func repeatNeeds(_ w: RepeatWire) -> String? {
        switch w {
        case .needsMinutes: return "Say how many minutes"
        case .needsTime: return "Choose a time"
        default: return nil
        }
    }

    // The stored rule (a task's `repeat`) as the controls show it, the board's tkRepeatStoredChoice and
    // tkRepeatShowChoice together: never for none; nil for a rule the controls cannot show (the line still says it).
    // An hourly rule an agent set at another minute shows as hourly: from this screen hourly runs on the hour, and the
    // rule reads unchanged until the person changes it (as on the board).
    static func repeatStored(_ raw: Any?) -> RepeatChoice? {
        guard let r = raw as? [String: Any] else { return raw == nil || raw is NSNull ? RepeatChoice(every: .never) : nil }
        switch r["every"] as? String {
        case "hour": return RepeatChoice(every: .hour)
        case "minutes":
            guard let n = integer(r["n"]) else { return nil }
            return RepeatChoice(every: .minutes, minutes: String(n))
        case "day":
            let list = ((r["at"] as? [Any])?.compactMap { $0 as? String } ?? (r["at"] as? String).map { [$0] } ?? []).filter { !$0.isEmpty }
            guard let first = list.first else { return nil }
            return RepeatChoice(every: .day, at: first, others: list.dropFirst().filter { $0 != first })
        case "week":
            guard let d = integer(r["day"]), repeatDayOfNumber.indices.contains(d), let at = r["at"] as? String, !at.isEmpty else { return nil }
            return RepeatChoice(every: .week, at: at, on: repeatDayOfNumber[d])
        default: return nil
        }
    }

    // The person's choice kept over the stored rule, the board's paint: nil (follow what is stored) once it is the same
    // rule. A daily rule changed elsewhere under an edit keeps the edit, but its other times follow the new rule (the
    // board's tkRepeatFollowUnderEdit, kosmos#5752 round 3), so Save never sends times that are on no screen.
    static func keptRepeatDraft(_ draft: RepeatChoice?, stored: RepeatChoice?) -> RepeatChoice? {
        guard var d = draft, let stored else { return nil }
        // First as it stands: a draft that IS the stored rule goes (after a save, the rule just saved). Following the
        // others first would rebuild them from the sorted stored list and lose a time the box had moved past.
        if repeatWire(d) == repeatWire(stored) { return nil }
        // Whatever frequency the draft shows (the board's keeps its others for every choice): a weekly draft switched
        // back to daily must carry the new rule's other times, never ones that were removed while it was weekly.
        let list = stored.every == .day ? [stored.at] + stored.others : []
        d.others = Array(list.dropFirst()).filter { $0 != d.at }
        return repeatWire(d) == repeatWire(stored) ? nil : d
    }

    // The stored rule as the controls show it, with a daily rule's box on `box` when the stored list holds that time:
    // after a save, the box stays on the time the person put in it, whichever place it sorts to (the board's
    // tkRepeatSaved, kosmos#5752 round 3). Any other rule, or a box the list no longer holds, shows as stored.
    static func repeatShown(_ stored: RepeatChoice?, box: String?) -> RepeatChoice? {
        guard var s = stored, s.every == .day, let box, box != s.at, s.others.contains(box) else { return stored }
        s.others = ([s.at] + s.others).filter { $0 != box }
        s.at = box
        return s
    }

    // The stored rule moved (another device, an agent) under a draft: a draft that was the OLD rule is nothing unsaved,
    // so the controls follow the new one (the board's tkPaintRepeat review 3); any other draft stands, as keptRepeatDraft
    // keeps it.
    static func followStored(_ draft: RepeatChoice?, old: RepeatChoice?, new: RepeatChoice?) -> RepeatChoice? {
        guard let draft else { return nil }
        if let old, repeatWire(draft) == repeatWire(old) { return nil }
        return keptRepeatDraft(draft, stored: new)
    }

    // A time box's "HH:mm" as a picker's Date, and back. The time is the computer's clock as the board keeps it, so it
    // is read and written in one fixed calendar, never moved by this phone's time zone.
    static let repeatClock: Calendar = { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "UTC")!; return c }()
    static func repeatTime(_ at: String) -> Date {
        let parts = at.split(separator: ":").compactMap { Int($0) }
        let (h, m) = parts.count == 2 ? (parts[0], parts[1]) : (9, 0)
        return repeatClock.date(from: DateComponents(year: 2000, month: 1, day: 1, hour: h, minute: m)) ?? Date(timeIntervalSince1970: 0)
    }
    static func repeatTimeString(_ d: Date) -> String {
        let c = repeatClock.dateComponents([.hour, .minute], from: d)
        return String(format: "%02d:%02d", c.hour ?? 9, c.minute ?? 0)
    }

    static let repeatFailed = "we could not change how that task repeats"
    static let repeatUnreached = "we could not reach Kosmos to change how that task repeats"
    static let repeatSaved = "Saved."
    static let repeatOnBoard = "This task repeats in a way this screen cannot show. To change it, open it on your computer's board."

    // POST .../task/<n>/repeat with the board's body; nil while a box is empty.
    static func taskRepeatRequest(mac: URL, project: String, number: Int, wire: RepeatWire) -> URLRequest? {
        guard let body = repeatBody(wire) else { return nil }
        return taskPost(taskRoute(mac: mac, project: project, number: number, "repeat"), body)
    }
}

// MARK: Who is told when a run is missed (kosmos#8958 slice B3b: the board's tk-review-who)

extension Board {
    struct ReviewerOption: Equatable, Hashable { let value: String; let words: String }
    // The board's tkPaintReviewer list: Nobody, Me, the project's agents in its order, and a stored reviewer no longer on
    // the project, said so, so the choice never shows something that is not stored.
    static func reviewerOptions(_ p: TaskPage, roster: [String: String]) -> [ReviewerOption] {
        var agents = p.memberOrder
        let stored = p.repeatReviewer
        if stored != "none" && stored != "me" && !p.memberSessions.contains(stored) { agents.append(stored) }
        return [ReviewerOption(value: "none", words: "Nobody"), ReviewerOption(value: "me", words: "Me")]
            + agents.map { ReviewerOption(value: $0, words: p.name($0, roster: roster) + (p.memberSessions.contains($0) ? "" : " (left the project)")) }
    }
    static let reviewerFailed = "we could not change who is told"
    static let reviewerUnreached = "we could not reach Kosmos to change who is told"

    // POST .../task/<n>/repeat {reviewer}: the same route as the rule, with only the reviewer (the board's change).
    static func taskReviewerRequest(mac: URL, project: String, number: Int, reviewer: String) -> URLRequest? {
        taskPost(taskRoute(mac: mac, project: project, number: number, "repeat"), ["reviewer": reviewer])
    }
}

// MARK: A closed task's receipt (kosmos#8958 slice B4: the board's tk-receipt, #5153 and #6842)

extension Board {
    struct Receipt: Equatable {
        // "This task was put back ... and handed on ...", or that it was done without; nil when the board says nothing.
        let again: String?
        let agents: [ReceiptAgent]
    }
    struct ReceiptPR: Equatable { let label: String; let url: URL? }
    struct ReceiptAgent: Equatable, Identifiable {
        let id: Int
        let who: String
        // What it did, or why there is nothing to show (muted).
        let line: String
        let muted: Bool
        // "Worked on pull request app#12." in pieces, so each number can be its own link: the words before, the pull
        // requests, the words after. Empty when there are none.
        let prs: [ReceiptPR]
        let prsBefore: String
        let prsAfter: String
        // "4 files", or nil when it edited none; the list under it; the agent's folder.
        let filesTitle: String?
        let files: [String]
        let folder: String?
    }
    enum ReceiptRead: Equatable { case receipt(Receipt), none, unreadable }

    static let receiptIntro = "What each agent did while it held this task, including anything else it did in that time. A file changed by a command counts as a command."
    static let receiptNobody = "Nobody held this task, so there is no work to show."
    static let receiptTools = ["codex": "Codex", "gemini": "Gemini CLI", "grok": "Grok", "antigravity": "Antigravity", "muse": "Muse"]

    // GET .../task/<n>/receipt. Asked only for a closed task; an open one answers { ready: false }.
    static func taskReceiptRequest(mac: URL, project: String, number: Int) -> URLRequest? {
        guard let url = taskRoute(mac: mac, project: project, number: number, "receipt") else { return nil }
        var receipt = URLRequest(url: url)
        receipt.setValue("application/json", forHTTPHeaderField: "Accept")
        receipt.cachePolicy = .reloadIgnoringLocalCacheData
        // The Mac answers only when the whole receipt is worked out, and an agent's long transcripts can take longer than the
        // 15 s every other call keeps (the board's own read sets no limit).
        receipt.timeoutInterval = receiptTimeout
        return receipt
    }
    static let receiptTimeout: TimeInterval = 120

    // tkReceiptHtml. `replaced` (the task was closed as replaced) and `unrun` (closed as never run): the board then says
    // nothing about put-backs when there were none.
    static func parseReceipt(_ data: Data, replaced: Bool, unrun: Bool) -> ReceiptRead {
        guard let r = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return .unreadable }
        if r["ready"] as? Bool == false { return .none }
        let retries = r["retries"] as? [String: Any] ?? [:]
        func times(_ k: Double) -> String { k == 1 ? "1 time" : receiptNum(k) + " times" }
        let reopened = amount(retries["reopened"]), handoffs = amount(retries["handoffs"])
        let again = [reopened > 0 ? "put back " + times(reopened) : nil, handoffs > 0 ? "handed on " + times(handoffs) : nil].compactMap { $0 }
        let agents = (r["agents"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }
        return .receipt(Receipt(
            again: !again.isEmpty ? "This task was " + again.joined(separator: " and ") + "."
                : replaced || unrun ? nil : "Done without being put back or handed on.",
            agents: agents.enumerated().map { receiptAgent($0, $1) }))
    }

    // tkReceiptAgentHtml, for one entry of the receipt's agents.
    private static func receiptAgent(_ i: Int, _ a: [String: Any]) -> ReceiptAgent {
        let who = a["who"] as? String ?? ""
        let provider = (a["provider"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        func quiet(_ line: String) -> ReceiptAgent {
            ReceiptAgent(id: i, who: who, line: line, muted: true, prs: [], prsBefore: "", prsAfter: "", filesTitle: nil, files: [], folder: nil)
        }
        guard a["available"] as? Bool == true else {
            return quiet(a["because"] as? String == "provider"
                ? "A receipt is not available for " + (provider.map { receiptTools[$0] ?? $0 } ?? "this provider") + " agents yet."
                : "Not an agent with a folder on this computer, so there is nothing to read.")
        }
        guard amount(a["transcriptsWithWork"]) > 0 else {
            let tool = provider.map { $0 == "claude" ? "Claude Code" : receiptTools[$0] ?? $0 } ?? "Claude Code"
            return quiet("No " + tool + " activity found while it held this task.")
        }
        let files = (a["files"] as? [Any] ?? []).compactMap { $0 as? String }
        let filesMore = amount(a["filesMore"])
        let nFiles = Double(files.count) + filesMore
        let commands = amount(a["commands"])
        var bits = [
            nFiles == 1 ? "Edited 1 file" : "Edited " + receiptNum(nFiles) + " files",
            commands == 1 ? "ran 1 command" : "ran " + receiptNum(commands) + " commands",
            receiptAbbr(receiptTokens(a["models"])) + " tokens",
        ]
        if let cost = receiptCost(a["cost"]) { bits.append(cost) }
        let folder = (a["folder"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let prs = receiptPRs(a)
        return ReceiptAgent(
            id: i, who: who, line: bits.joined(separator: ", ") + ".", muted: false,
            prs: prs.list, prsBefore: prs.before, prsAfter: prs.after,
            filesTitle: nFiles == 0 ? nil : nFiles == 1 ? "1 file" : receiptNum(nFiles) + " files",
            files: files + (filesMore > 0 ? ["and " + receiptNum(filesMore) + " more"] : []), folder: folder)
    }

    // tkReceiptPrsHtml: a link only to a github.com pull request, as the engine wrote it.
    private static func receiptPRs(_ a: [String: Any]) -> (list: [ReceiptPR], before: String, after: String) {
        let list = (a["prs"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }.compactMap { p -> ReceiptPR? in
            guard let n = integer(p["number"]) else { return nil }
            let repo = (p["repo"] as? String ?? "").components(separatedBy: "/").last ?? ""
            let url = (p["url"] as? String).flatMap { u in
                u.range(of: #"\Ahttps://github\.com/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+/pull/[0-9]+\z"#, options: .regularExpression) == nil ? nil : URL(string: u)
            }
            return ReceiptPR(label: repo + "#" + String(n), url: url)
        }
        guard !list.isEmpty else { return ([], "", "") }
        let more = amount(a["prsMore"])
        return (list, Double(list.count) + more == 1 ? "Worked on pull request " : "Worked on pull requests ",
                (more > 0 ? (a["upTo"] as? Bool == true ? " and up to " : " and ") + receiptNum(more) + " more" : "") + ".")
    }

    // The cost words of tkTokensAndCost, from the numbers the Mac worked out; nil from a Mac that sends none.
    static func receiptCost(_ raw: Any?) -> String? {
        guard let cost = raw as? [String: Any] else { return nil }
        let unpriced = (cost["unpriced"] as? [Any] ?? []).compactMap { $0 as? String }
        let named = unpriced.joined(separator: ", ")
        if let usd = number(cost["usd"]) {
            return receiptUsd(usd) + " at API prices"
                + (unpriced.isEmpty ? "" : " (not counting " + named + (unpriced.count > 1 ? ", which have" : ", which has") + " no published price)")
        }
        return unpriced.isEmpty ? nil : "no published price for " + named
    }

    // usageRowTokenTotal over a model -> buckets map: the four token fields, never `rows`.
    static func receiptTokens(_ models: Any?) -> Double {
        (models as? [String: Any] ?? [:]).values.reduce(0.0) { sum, b in
            let b = b as? [String: Any] ?? [:]
            return sum + ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"].reduce(0.0) { $0 + amount(b[$1]) }
        }
    }

    // The page's Number(x) || 0 for a count the Mac sends.
    fileprivate static func amount(_ v: Any?) -> Double { number(v).flatMap { $0.isFinite ? $0 : nil } ?? 0 }

    // usageNum: grouped digits.
    static func receiptNum(_ v: Double) -> String {
        let f = NumberFormatter(); f.numberStyle = .decimal; f.locale = Locale(identifier: "en_US"); f.maximumFractionDigits = 3
        return f.string(from: NSNumber(value: v)) ?? String(v)
    }
    // JavaScript's toFixed for a number of at least 0: printf rounds an exact tie to even, toFixed rounds it up. A double is
    // an exact tie at d digits only when v * 2^(d+1) is an odd whole number.
    static func toFixed(_ v: Double, _ d: Int) -> String {
        let t = v * pow(2, Double(d + 1))
        let tie = t == t.rounded() && t.truncatingRemainder(dividingBy: 2) == 1
        // No locale argument: with one, Foundation rounds the shortest decimal (9.995 becomes 10.00) and not the number itself.
        return String(format: "%.\(d)f", tie ? v.nextUp : v)
    }
    // usageAbbr: the unit is chosen after rounding.
    static func receiptAbbr(_ v: Double) -> String {
        func rounded(_ x: Double, _ d: Int) -> Double { Double(toFixed(x, d)) ?? x }
        if v >= 1e9 || rounded(v / 1e6, 1) >= 1000 { return toFixed(v / 1e9, v >= 1e10 || rounded(v / 1e9, 1) >= 10 ? 0 : 1) + "B" }
        if v >= 1e6 || rounded(v / 1e3, 0) >= 1000 { return toFixed(v / 1e6, 1) + "M" }
        if v >= 1e3 { return toFixed(v / 1e3, 0) + "K" }
        return toFixed(v, 0)
    }
    // usageUsd.
    static func receiptUsd(_ v: Double) -> String {
        if v >= 1e9 { return "$" + toFixed(v / 1e9, 2) + "B" }
        if v >= 1e6 { return "$" + toFixed(v / 1e6, 0) + "M" }
        if v >= 1e3 { return "$" + receiptNum((v + 0.5).rounded(.down)) }
        return "$" + toFixed(v, v < 10 ? 2 : 0)
    }
}

// MARK: Undoing a closed task's file changes (kosmos#8958 slice B5: the board's tk-undo, #5153 slice 4)

extension Board {
    struct UndoFile: Equatable, Identifiable {
        let id: Int
        // What is sent back for it, and what the list calls it.
        let path: String
        let shown: String
        // What will happen to it, or why it is left as it is.
        let why: String
        // Chosen when the list opens, and whether it can be.
        let chosen: Bool
        let choosable: Bool
    }
    struct UndoPlan: Equatable { let files: [UndoFile] }
    // off: nothing to offer (undo is off, the task is not closed, or there are no files). unreadable: no answer to go by.
    enum UndoRead: Equatable { case plan(UndoPlan), off, unreadable }

    static let undoOpen = "Undo this task’s file changes"
    static let undoTitle = "Undo"
    static let undoIntro = "These files go back to how they were before this task. Kosmos saves each one’s current version first."
    static let undoGo = "Undo the chosen files"
    static let undoChoose = "Choose at least one file."
    static let undoFailed = "We could not undo that just now."
    // The phone's own: no answer, or not the Mac's, says nothing about whether the files were undone (a phone put away
    // mid-undo loses the answer; the board has only undoFailed).
    static let undoUnsure = "Kosmos could not tell whether the files were undone. Cancel, then look at the task's activity."
    static let undoClosedAgain = "This task was closed again after this list was read. Cancel, then open the list again."
    static let undoLeft = "left as it is"
    static let undoWhy = [
        "restore": "goes back to how it was before this task",
        "move-aside": "the agent created it: moved into Kosmos’s undo folder, not deleted",
        "shared": "another agent also edited it meanwhile: choose it to undo theirs too",
        "other-task": "the agent was also working on another task then: choose it to undo that work too",
        "incomplete": "the copy may not be from before this task (undo was turned on after the agent began): choose it if that is fine",
        "changed-since": "changed after the task closed: left as it is",
        "gone": "not there any more: left as it is",
        "not-a-file": "no longer a plain file here: left as it is",
        "moved": "its folder has moved: left as it is",
        "copy-missing": "its copy is missing: left as it is",
        "protected": "a protected settings or key file: left as it is",
        "cannot-check": "Kosmos could not check whether it may change this file: left as it is",
    ]
    // The reasons a file is not chosen for the person but can be (engine/undo.js CHOOSABLE).
    static let undoChoosable: Set<String> = ["shared", "other-task", "incomplete"]

    // GET .../task/<n>/undo: what an undo would do, file by file.
    static func taskUndoRequest(mac: URL, project: String, number: Int) -> URLRequest? {
        guard let url = taskRoute(mac: mac, project: project, number: number, "undo") else { return nil }
        var plan = URLRequest(url: url)
        plan.setValue("application/json", forHTTPHeaderField: "Accept")
        plan.cachePolicy = .reloadIgnoringLocalCacheData
        plan.timeoutInterval = receiptTimeout
        return plan
    }

    // POST .../task/<n>/undo { paths }: do it for those files. It copies and checks each one before it answers, so it is
    // given as long as the receipt: a wait given up early could not tell whether it was done.
    static func taskUndoApply(mac: URL, project: String, number: Int, paths: [String]) -> URLRequest? {
        guard !paths.isEmpty else { return nil }
        var request = taskPost(taskRoute(mac: mac, project: project, number: number, "undo"), ["paths": paths])
        request?.timeoutInterval = receiptTimeout
        return request
    }

    // tkUndoListHtml's rows, from GET .../undo.
    static func parseUndoPlan(_ data: Data) -> UndoRead {
        guard let plan = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return .unreadable }
        guard plan["on"] as? Bool == true else { return .off }
        // The Mac could not read its records just now (engine/undo.js): asked again, not taken as nothing to offer.
        if plan["ready"] as? Bool == false, plan["because"] as? String == "stamps-unknown" { return .unreadable }
        let root = (plan["savedRoot"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let files = (plan["files"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }.enumerated().compactMap { i, f -> UndoFile? in
            guard let path = f["path"] as? String, !path.isEmpty else { return nil }
            let ok = f["ok"] as? Bool == true
            let reason = f["why"] as? String ?? ""
            let action = f["action"] as? String ?? ""
            var why = ok ? undoWhy[action] ?? "" : undoWhy[reason] ?? undoLeft
            // Where a created file goes, named.
            if ok, action == "move-aside", let root { why += " (" + root + ")" }
            let shown = (f["shown"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? path
            return UndoFile(id: i, path: path, shown: shown, why: why, chosen: ok, choosable: ok || undoChoosable.contains(reason))
        }
        return files.isEmpty ? .off : .plan(UndoPlan(files: files))
    }

    enum UndoResult: Equatable { case done(String), refused(String) }
    // The Mac's answer to an undo. Its own words when it refused; one that did nothing and says why (the task was put back,
    // or its records could not be read: a 200 all the same) is a refusal too, where the board says "Undone: 0 files.".
    static func undoResult(status: Int, body: Data?) -> UndoResult {
        // A 5xx may come from the relay or the tunnel after the Mac did it, so it is no answer (the route's own refusals are 4xx).
        if status >= 500 { return .refused(undoUnsure) }
        if case .refused(let why) = taskWriteResult(status: status, body: body, failed: undoFailed, unreached: undoUnsure) { return .refused(why) }
        guard let line = undoDoneLine(body) else { return .refused(undoUnsure) }
        let out = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        if (out["done"] as? [Any] ?? []).isEmpty, out["because"] is String { return .refused(undoFailed) }
        return .done(line)
    }

    // tkUndoDoneLine: what was done, what was not, and where the saved versions are. nil when the answer names no list of
    // files done (not the Mac's answer to this), where the board would read it as none.
    static func undoDoneLine(_ body: Data?) -> String? {
        guard let out = body.flatMap({ try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }),
              let done = out["done"] as? [Any] else { return nil }
        let skipped = out["skipped"] as? [Any] ?? []
        var bits = [done.count == 1 ? "Undone: 1 file." : "Undone: " + receiptNum(Double(done.count)) + " files."]
        if !skipped.isEmpty {
            bits.append(skipped.count == 1 ? "1 file was left as it was." : receiptNum(Double(skipped.count)) + " files were left as they were.")
        }
        if let saved = out["savedIn"] as? String, !saved.isEmpty { bits.append("The versions from before the undo are saved in " + saved + ".") }
        return bits.joined(separator: " ")
    }
}

// MARK: Subtasks: adding one, closing the built ones with this task (kosmos#8958 slice B6: the board's #3861 part 2, #6501)

extension Board {
    static let subtasksNone = "None yet. Break this task into smaller ones, each with its own page."
    static let subtaskAdd = "+ Add subtask"
    static let subtasksCloseAll = "Close them and this task"
    static let subtasksCloseUnsure = "We could not finish closing them. The list below shows where it stopped."

    static let subtasksCloseUnsureUnread = "We could not finish closing them, or read the list again to see where it stopped."
    static let subtasksChanged = "The subtasks changed, so nothing was closed. Look at them again first."
    static let subtasksCheckFailed = "Kosmos could not read this task just now, so nothing was closed."
    static let subtasksClosed = "This task and its subtasks are closed."

    static func subtasksDoneLine(unrun: Bool) -> String { unrun ? "All subtasks closed." : "All subtasks done." }
    static func subtasksBuiltLine(unrun: Bool) -> String { (unrun ? "The rest are built." : "All subtasks are built.") + " Check each one first." }
    static func subtaskAddedLine(number: Int?) -> String { "Added task " + (number.map { String($0) + " " } ?? "") + "as a subtask." }

    // What a refusal says: which task it stopped at, and what is closed by then. `at` nil is this task itself, asked last.
    // `open` is whether this task reads open after it (another device can close it meanwhile).
    static func subtasksStopped(at: Int?, why: String, closed: Int, open: Bool = true) -> String {
        guard let at else { return why + ". Its built subtasks are closed." }
        let before = closed == 0 ? "" : " \(closed)" + (closed == 1 ? " subtask before it is" : " subtasks before it are") + " closed."
        return "Task #\(at): " + why + "." + before + (open ? " This task is still open." : "")
    }
    // The Mac's answer to one of the closes: nil when it is closed. No answer, or a gateway's, says only that it stopped.
    enum CloseStop: Equatable { case refused(String), unsure }
    static func closeStop(status: Int, body: Data?) -> CloseStop? {
        if (200...299).contains(status) { return nil }
        return unfinished(status: status, body: body, failed: "we could not close it")
    }
    static func unfinished(status: Int, body: Data?, failed: String) -> CloseStop {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        if let e = obj?["error"] as? String, !e.isEmpty, status != 0, status != 502, status != 504 { return .refused(e) }
        return status == 0 || status >= 500 ? .unsure : .refused(failed)
    }
}

// MARK: The parts: who is on each, Done and Put back, adding one (kosmos#8958 slice B7: the board's tk-who)

extension Board {
    // `was` is who the menu showed on it when it was opened.
    enum PartWrite: Equatable { case who(part: String, String?, was: String?), close(part: String), reopen(part: String), add(String) }
    static let partNobody = "Nobody yet"
    static let partAdd = "Add a part"
    static let partAddLabel = "Add a part to this task"
    static let partAddMax = 200
    static let partFailed = "we could not change that"
    static let partUnsure = "We could not tell whether that went through. Look at the parts before you try again."
    static let partChanged = "That part changed, so nothing was sent. Look at it again first."
    // The Mac answers a who write after it has tried to tell the agent, which can take longer than the app's other calls wait.
    static let partWhoTimeout: TimeInterval = 45
    static func partUntold(_ name: String) -> String { name + " is on it. We could not tell whether it was told." }
    static let partNoMembers = "Add an agent to this project first, then you can put them on a part."
    static func partActTitle(done: Bool) -> String { done ? "Put back" : "Done" }

    // POST .../part/<id>/who {who} (null for nobody), .../part/<id>/close, .../part/<id>/reopen, or .../parts {sentence}.
    // Nothing for an empty part, or a part with no number (the Mac's route takes digits only).
    static func partRequest(mac: URL, project: String, number: Int, _ write: PartWrite) -> URLRequest? {
        func digits(_ part: String) -> Bool { !part.isEmpty && part.allSatisfy { $0.isASCII && $0.isNumber } }
        switch write {
        case .who(let part, let who, _):
            guard digits(part) else { return nil }
            var r = taskPost(taskRoute(mac: mac, project: project, number: number, "part/\(part)/who"), ["who": who.map { $0 as Any } ?? NSNull()])
            r?.timeoutInterval = partWhoTimeout
            return r
        case .close(let part):
            guard digits(part) else { return nil }
            return taskPost(taskRoute(mac: mac, project: project, number: number, "part/\(part)/close"), [:])
        case .reopen(let part):
            guard digits(part) else { return nil }
            return taskPost(taskRoute(mac: mac, project: project, number: number, "part/\(part)/reopen"), [:])
        case .add(let said):
            let words = said.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !words.isEmpty else { return nil }
            return taskPost(taskRoute(mac: mac, project: project, number: number, "parts"), ["sentence": words])
        }
    }

    // Whether the parts read after a write nobody answered show it was made. `before` is the parts it was sent from.
    static func partWritten(_ write: PartWrite, before: [TaskPart], now: [TaskPart]) -> Bool {
        switch write {
        case .who(let id, let who, _): return now.first { $0.id == id }.map { $0.who == who } ?? false
        case .close(let id): return now.first { $0.id == id }?.closed == true
        case .reopen(let id): return now.first { $0.id == id }?.closed == false
        case .add(let said):
            let words = said.trimmingCharacters(in: .whitespacesAndNewlines)
            return now.contains { p in p.sentence == words && !before.contains { $0.id == p.id } }
        }
    }

    // A menu is open while the page reads on: who is on the part is set only on an open task's open part that is still with
    // whoever the menu showed. Judged on a read made for the press; the Mac does not check it, so a change in the moment
    // between that read and the write is not seen.
    static func partChoosable(_ write: PartWrite, on p: TaskPage) -> Bool {
        guard case .who(let id, _, let was) = write else { return true }
        return !p.closed && p.parts.contains { $0.id == id && !$0.closed && $0.who == was }
    }

    // Only who is on a part is checked before it is sent.
    static func partChecked(_ write: PartWrite) -> Bool { if case .who = write { return true } else { return false } }

    // What a line about the parts was said of: it goes when a later read differs.
    // About one part, that part; about an added one, all of them; with no write, the members (nobody to choose).
    struct PartSig: Equatable { let closed: Bool; let parts: [TaskPart]; let members: [String] }
    static func partSig(_ p: TaskPage, _ write: PartWrite?) -> PartSig {
        guard let write else { return PartSig(closed: p.closed, parts: [], members: p.memberOrder) }
        return PartSig(closed: p.closed, parts: partId(write).map { id in p.parts.filter { $0.id == id } } ?? p.parts, members: [])
    }
    static func partId(_ write: PartWrite) -> String? {
        switch write {
        case .who(let id, _, _), .close(let id), .reopen(let id): return id
        case .add: return nil
        }
    }

    // The board's heardSentence over spokenHeard: who was told, or why not; nil when nobody was to be.
    static func heardLine(_ body: Data?, name: (String) -> String) -> String? {
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        guard let heard = obj?["heard"] as? [String: Any], let who = heard["who"] as? String, !who.isEmpty else { return nil }
        switch heard["state"] as? String {
        case "placed": return "Told " + name(who) + "."
        case "could_not": return "Could not tell " + name(who) + ": " + sentence(heard["because"] as? String)
        case "unconfirmed": return "Could not confirm " + name(who) + " saw it: " + sentence(heard["because"] as? String)
        default: return nil
        }
    }

    // The menu on an open part: Nobody yet and the project's members in its order; whoever is on it and is not a member
    // stays in it, so what it shows is what is stored.
    struct PartOption: Equatable, Hashable { let value: String?; let words: String }
    static func partOptions(_ p: TaskPage, session: String?, roster: [String: String]) -> [PartOption] {
        var agents = p.memberOrder
        if let s = session, !p.memberSessions.contains(s) { agents.append(s) }
        return [PartOption(value: nil, words: partNobody)]
            + agents.map { PartOption(value: $0, words: p.name($0, roster: roster) + (p.memberSessions.contains($0) ? "" : " (left the project)")) }
    }
}
