import Foundation

// The native Tasks tab's logic (kosmos#7031, slice 7 of #6838), UIKit-free so LogicTests compile it for macOS.
// The phone says and orders exactly what the board's Tasks view says (web/index.html, the TSK_ functions), so each rule
// here is that function's, named after it. The board's words are read from web/index.html by the tests, so a change on
// the board shows there first.
extension Board {
    // The read is Today's (#7030) Board.readyTasksRequest: the same GET /api/tasks?view=tasks, every state.

    // One task as the Tasks view row reads it. Named TaskRow, not Task: inside Board a nested `Task` would hide Swift's
    // own Task from every Board extension.
    struct TaskRow: Equatable, Identifiable {
        // kosmos#7918 (#7916's waitingOnOf): `held` on an agent's own question it holds until the person is back.
        struct Waiting: Equatable { let who: String; let reason: String; var held = false }
        struct Subtasks: Equatable { let done: Int; let total: Int; let built: Int }
        struct Reading: Equatable { let value: String; let at: String }
        let projectId: String
        let projectName: String
        var projectPath: [String] = []
        let number: Int
        let sentence: String
        let state: String
        var whoNames: [String] = []
        var parent: Int? = nil          // the task this one is part of (tskList's parentKey), in the same project
        var parentSentence: String? = nil
        var waitingOn: [Waiting] = []
        var waitingSince: String? = nil
        // kosmos#7788: an agent held it for the person (onHold and onHoldForPerson), with its reason (onHoldBecause).
        var holdForYou = false
        var holdBecause: String? = nil
        var holdSuggest: String? = nil   // kosmos#8405: onHoldSuggest (#8395), trimmed, nil when empty
        var createdAt: String? = nil
        var whoFinished: [String] = []   // kosmos#8137: tasks.whoIsLeft, on a task with several agents
        var whoLeft: [String] = []
        var builtAt: String? = nil
        var builtBy: String? = nil
        var builtByPerson = false
        var builtNote: String? = nil
        var builtWaitingOn: String? = nil   // kosmos#8939: #8934's fixed value (person, review, release), shown through Tasks.builtWaitsWords
        var builtInputAt: String? = nil     // kosmos#9945: when new input last arrived since the latest built mark; nil when the board sent none
        var subtasks: Subtasks? = nil
        var repeatWords: String? = nil
        var repeating = false
        var repeatMissed = 0
        var repeatMissedMore = false
        var repeatMissedWords: String? = nil
        var repeatMissedDown = false   // kosmos#10146: on the person because the run was due while Kosmos was not running
        var repeatMissedRow = false    // kosmos#11034: on the person because runs were missed in a row with no reviewer named
        var repeatRunPost = false      // kosmos#11034 review 4: the board found a post that may have been the run (the page's !t.repeatRunPost)
        var repeatNextWords: String? = nil
        var lastRunAt: String? = nil
        var lastRunBy: String? = nil
        var lastRunByPerson = false
        var lastRunLate = false
        var lastRunNote: String? = nil
        var lastRunRecoveredMissed = 0
        var lastRunRecoveredMore = false
        var unchangedRuns = 0
        var unchangedInferred = 0
        var lastChangeAt: String? = nil
        var lastChangeNote: String? = nil
        var verified: Reading? = nil
        var told: Reading? = nil
        // The board's key for a task (tskKey): its project and number.
        var id: String { projectId + "#" + String(number) }
    }

    // What one read said: the rows, and whether the server could read the agents (rosterUnreadable). Unknown is never
    // zero: the Needs Your Decision group says it cannot tell (TSK_DECISION_UNKNOWN).
    struct TasksRead: Equatable {
        let tasks: [TaskRow]
        let rosterUnknown: Bool
        // kosmos#7797 item 1: agents' questions no task carries (the route's askingWithoutTask), listed first in Needs
        // Your Decision. Empty from an older board, which never sent them.
        var asking: [Asking] = []
    }

    // One question no task carries: who asks, about which project (named as a task row's is), since when.
    struct Asking: Equatable, Identifiable {
        let who: String
        let projectId: String?
        let projectName: String?
        let projectPath: [String]
        let waitingSince: String?
        // kosmos#7918 (#7916's askingWithoutTask `held`): the agent holds this question until the person is back.
        var held = false
        var id: String { "ask:" + who }
    }

    // The board's repeat fields on one task (engine/taskrepeat.fieldsOf, on GET /api/tasks and GET /api/projects alike),
    // read once for the Tasks tab's row and the task page (kosmos#8958 slice B3), so both say the same sentence.
    static func fillRepeat(_ t: inout TaskRow, _ row: [String: Any]) {
        let str = { (k: String) -> String? in (row[k] as? String).flatMap { $0.isEmpty ? nil : $0 } }
        let int = { (d: [String: Any], k: String) -> Int in (d[k] as? NSNumber)?.intValue ?? 0 }
        let reading = { (v: Any?) -> TaskRow.Reading? in
            guard let d = v as? [String: Any], let value = d["value"] as? String else { return nil }
            return TaskRow.Reading(value: value, at: d["at"] as? String ?? "")
        }
        t.repeating = row["repeat"] != nil && !(row["repeat"] is NSNull)
        t.repeatWords = str("repeatWords")
        t.repeatMissed = int(row, "repeatMissed")
        t.repeatMissedMore = (row["repeatMissedMore"] as? Bool) == true
        t.repeatMissedWords = str("repeatMissedWords")
        t.repeatMissedDown = (row["repeatMissedDown"] as? Bool) == true
        t.repeatMissedRow = (row["repeatMissedRow"] as? Bool) == true
        t.repeatRunPost = !((row["repeatRunPost"] as? String) ?? "").isEmpty
        t.repeatNextWords = str("repeatNextWords")
        t.lastRunAt = str("lastRunAt")
        t.lastRunBy = str("lastRunBy")
        t.lastRunByPerson = (row["lastRunByPerson"] as? Bool) == true
        t.lastRunLate = (row["lastRunLate"] as? Bool) == true
        t.lastRunNote = str("lastRunNote")
        if let rec = row["lastRunRecovered"] as? [String: Any] {
            t.lastRunRecoveredMissed = int(rec, "missed")
            t.lastRunRecoveredMore = (rec["more"] as? Bool) == true
        }
        t.unchangedRuns = int(row, "unchangedRuns")
        t.unchangedInferred = int(row, "unchangedInferred")
        t.lastChangeAt = str("lastChangeAt")
        t.lastChangeNote = str("lastChangeNote")
        t.verified = reading(row["verified"])
        t.told = reading(row["told"])
    }

    static func parseTasks(_ data: Data) -> TasksRead? {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["tasks"] as? [[String: Any]]
        else { return nil }
        let str = { (row: [String: Any], k: String) -> String? in (row[k] as? String).flatMap { $0.isEmpty ? nil : $0 } }
        let int = { (row: [String: Any], k: String) -> Int in (row[k] as? NSNumber)?.intValue ?? 0 }
        let tasks: [TaskRow] = rows.compactMap { row in
            guard let projectId = str(row, "projectId"), let number = (row["number"] as? NSNumber)?.intValue,
                  let state = str(row, "state")
            else { return nil }
            var t = TaskRow(projectId: projectId, projectName: row["projectName"] as? String ?? "", number: number,
                            sentence: row["sentence"] as? String ?? "", state: state)
            t.projectPath = (row["projectPath"] as? [Any])?.compactMap { $0 as? String } ?? []
            t.whoNames = (row["whoNames"] as? [Any])?.compactMap { $0 as? String } ?? []
            t.parent = (row["parent"] as? NSNumber)?.intValue
            t.parentSentence = str(row, "parentSentence")
            t.waitingOn = (row["waitingOn"] as? [[String: Any]])?.compactMap { w in
                guard let who = w["who"] as? String, !who.isEmpty else { return nil }
                return TaskRow.Waiting(who: who, reason: w["reason"] as? String ?? "other", held: isTrue(w["held"]))
            } ?? []
            t.waitingSince = str(row, "waitingSince")
            t.holdForYou = (row["onHold"] as? Bool) == true && (row["onHoldForPerson"] as? Bool) == true
            t.holdBecause = str(row, "onHoldBecause")
            t.holdSuggest = (row["onHoldSuggest"] as? String).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { $0.isEmpty ? nil : $0 }
            t.createdAt = str(row, "createdAt")
            (t.whoFinished, t.whoLeft) = Tasks.whoIsLeft(row)
            t.builtAt = str(row, "builtAt")
            t.builtBy = str(row, "builtBy")
            t.builtByPerson = (row["builtByPerson"] as? Bool) == true
            t.builtNote = str(row, "builtNote")
            t.builtWaitingOn = str(row, "builtWaitingOn")
            t.builtInputAt = str(row, "builtInputAt")
            if let s = row["subtasks"] as? [String: Any], let total = (s["total"] as? NSNumber)?.intValue, total > 0 {
                t.subtasks = TaskRow.Subtasks(done: int(s, "done"), total: total, built: int(s, "built"))
            }
            fillRepeat(&t, row)
            return t
        }
        let asking: [Asking] = (obj["askingWithoutTask"] as? [[String: Any]])?.compactMap { a in
            guard let who = str(a, "who") else { return nil }
            return Asking(who: who, projectId: str(a, "projectId"), projectName: str(a, "projectName"),
                          projectPath: (a["projectPath"] as? [Any])?.compactMap { $0 as? String } ?? [],
                          waitingSince: str(a, "waitingSince"), held: isTrue(a["held"]))
        } ?? []
        return TasksRead(tasks: tasks, rosterUnknown: (obj["rosterUnreadable"] as? Bool) == true, asking: asking)
    }
}

enum Tasks {
    // TSK_GROUPS: the board's groups, in Josh's order (#3949; Built but waiting fifth). `token` is the board's colour
    // variable for the group's dot (#panel-tasks); the view maps it to the app's colour of the same name.
    struct Group: Equatable { let key: String; let label: String; let token: String }
    static let groups: [Group] = [
        Group(key: "decision", label: "Needs Your Decision", token: "--tsk-decision"),
        Group(key: "working", label: "In progress", token: "--tsk-working"),
        Group(key: "assigned", label: "Assigned but not started", token: "--tsk-assigned"),
        Group(key: "nobody", label: "Unassigned", token: "--tsk-nobody"),
        Group(key: "built", label: "Built but waiting", token: "--tsk-built"),
        Group(key: "scheduled", label: "On a schedule", token: "--tsk-scheduled"),
        Group(key: "held", label: "On hold", token: "--tsk-held"),
        Group(key: "closed", label: "Completed", token: "--tsk-closed"),
    ]
    // TSK_DECISION_UNKNOWN, word for word.
    static let decisionUnknown = "Kosmos could not read your agents just now, so it cannot tell whether one is waiting on you."
    // kosmos#7788: TSK_DECISION_UNKNOWN_SOME, when rows are listed anyway (a hold for you needs no agents), so the words
    // never deny the rows under them.
    static let decisionUnknownSome = "Kosmos could not read your agents just now, so it cannot tell whether more than these are waiting on you."
    static func decisionUnknownLine(rows: Int) -> String { rows > 0 ? decisionUnknownSome : decisionUnknown }

    // tskDot: Needs Your Decision is red only with something in it and the agents read; otherwise the neutral dot.
    static func dotToken(_ g: Group, count: Int, rosterUnknown: Bool) -> String {
        g.key == "decision" && (count == 0 || rosterUnknown) ? "--tsk-nobody" : g.token
    }

    // kosmos#7269 (Josh, 2026-10-26: "a row of tiles with counts at the top", "open, needs you, working, done", "nice
    // and clean"): four counts in Josh's order, counted from the groups the list is drawing (review 2: counted from the
    // newest read, a task that moved while the list kept its place made the tile and its group disagree). Open is
    // every drawn task not completed; Needs you is nil (shown "?") when the agents could not be read, as the board's
    // tile says it cannot tell rather than 0. Display only: a tile does not filter.
    struct Tile: Equatable { let key: String; let label: String; let count: Int? }
    static func tiles(_ shown: [Section], rosterUnknown: Bool) -> [Tile] {
        // kosmos#7797 item 1: Needs you counts the questions no task carries too (they sit in its group); Open stays tasks.
        func n(_ key: String) -> Int { shown.filter { $0.group.key == key }.reduce(0) { $0 + $1.rows.count + $1.asking.count } }
        let open = shown.filter { $0.group.key != "closed" }.reduce(0) { $0 + $1.rows.count }
        return [
            Tile(key: "open", label: "Open", count: open),
            Tile(key: "decision", label: "Needs you", count: rosterUnknown ? nil : n("decision")),
            Tile(key: "working", label: "Working", count: n("working")),
            Tile(key: "closed", label: "Done", count: n("closed")),
        ]
    }

    // One group as the list draws it. `unknown` is the decision group that cannot tell (drawn even when empty).
    struct Section: Equatable {
        let group: Group
        let rows: [Board.TaskRow]
        let unknown: Bool
        // kosmos#7797 item 1: the decision group's questions no task carries, drawn before its rows.
        var asking: [Board.Asking] = []
    }

    // tskAskingShown: the questions in view; with a project picked, only those about it (the phone has no search).
    static func askingShown(_ read: Board.TasksRead, project: String?) -> [Board.Asking] {
        guard let project else { return read.asking }
        return read.asking.filter { $0.projectId == project }
    }

    // tskAskRow's words: "Max asks about Spring launch" (or "asks you something"), and the wait line when a start is known.
    static func askTitle(_ a: Board.Asking, name: (String) -> String) -> String {
        name(a.who) + ((a.projectName ?? "").isEmpty ? " asks you something" : " asks about " + chainText(a.projectPath + [a.projectName ?? ""]))
    }
    static func askWait(_ a: Board.Asking, now: Date) -> String {
        // kosmos#7918 (tskAskRow, #7916): a held question is not pressed on the person: no age, and it says so.
        if a.held { return needsWhy["held"]! }
        let wait = ago(a.waitingSince, now: now)
        if wait.isEmpty { return "" }
        return wait == "just now" ? "Just started waiting for your answer." : "Waiting for your answer for " + wait.replacingOccurrences(of: " ago", with: "") + "."
    }

    // The groups the list draws, in order, each hidden when empty (#3949: the tiles' zeros are not repeated), except
    // the decision group that cannot tell, which is a warning, not a zero. Rows sorted as the board's default
    // ('new': newest created first). `project`: the picked project's id, or nil for All projects.
    static func sections(_ read: Board.TasksRead, project: String?) -> [Section] {
        let rows = scoped(read.tasks, project: project)
        let sorted = sortNewest(rows)
        return groups.compactMap { g in
            let ts = sorted.filter { $0.state == g.key }
            let unknown = g.key == "decision" && read.rosterUnknown
            let ask = g.key == "decision" ? askingShown(read, project: project) : []
            if ts.isEmpty && ask.isEmpty && !unknown { return nil }
            return Section(group: g, rows: ts, unknown: unknown, asking: ask)
        }
    }

    // A live update while the list is on screen (slice 1's rule): every row keeps the group and place it was drawn in,
    // with its fresh words; a row that is gone goes; a new row joins its own group, at the end. A row that changed
    // group moves only when the list is laid out again (on appearing, or a pull to refresh), never under the thumb.
    /// kosmos#10161 review 8: `released` are rows the person just moved themselves (Leave it); they go to the group their
    /// fresh state belongs to, as the page's re-render does, instead of staying where they were drawn with no buttons.
    /// Review 10: one move only. A released row moves when it is drawn under Needs Your Decision (where Leave it was) and
    /// its fresh state is not decision; once drawn elsewhere it keeps its place on every later read like any other row,
    /// and a stale read that still says decision does not pull it back. kosmos#11028: a left row that misses again keeps
    /// its drawn group until the next layout, as every row a live read changes does; stillLeft forgets it once moved.
    static func keepingPlaces(_ shown: [Section], with fresh: Board.TasksRead, project: String?, released: Set<String> = []) -> [Section] {
        let rows = scoped(fresh.tasks, project: project)
        var byId: [String: Board.TaskRow] = [:]
        for t in rows where Tasks.groups.contains(where: { $0.key == t.state }) { byId[t.id] = t }
        var placed = Set<String>()
        var kept: [String: [Board.TaskRow]] = [:]
        for s in shown {
            kept[s.group.key] = s.rows.compactMap { old in
                guard let t = byId[old.id], !(released.contains(old.id) && s.group.key == "decision" && t.state != "decision"),
                      placed.insert(old.id).inserted else { return nil }
                return t
            }
        }
        for t in sortNewest(rows) where byId[t.id] != nil && !placed.contains(t.id) {
            kept[t.state, default: []].append(t)
            placed.insert(t.id)
        }
        return groups.compactMap { g in
            let ts = kept[g.key] ?? []
            let unknown = g.key == "decision" && fresh.rosterUnknown
            let ask = g.key == "decision" ? askingKept(shown, kept: kept, fresh: fresh, project: project) : []
            if ts.isEmpty && ask.isEmpty && !unknown { return nil }
            return Section(group: g, rows: ts, unknown: unknown, asking: ask)
        }
    }

    /// kosmos#11028 item 3: the left rows still waiting for their one move. A row stays released only while a live read
    /// still draws it under Needs Your Decision, where Leave it was. It is forgotten once it is drawn anywhere else (the move
    /// is done), once it is drawn nowhere (gone, or another project chosen), and once a layout draws it at all (a layout
    /// places every row by its own state, so a row it puts under Needs Your Decision is there again on its own account:
    /// still released, it would jump out of the group under the thumb when it is next answered some other way).
    static func stillLeft(_ released: Set<String>, drawn: [Section], laidOut: Bool) -> Set<String> {
        guard !laidOut else { return [] }
        return released.filter { id in drawn.contains { $0.group.key == "decision" && $0.rows.contains { $0.id == id } } }
    }
    /// kosmos#11028 review 1: what the list hands back to forget after a live read or a layout. While a Leave it is in the
    /// air a layout counts as a live read: it may have drawn a read from before the answer, and the row must still move.
    static func settled(_ released: Set<String>, drawn: [Section], laidOut: Bool, leaving: Bool) -> Set<String> {
        released.subtracting(stillLeft(released, drawn: drawn, laidOut: laidOut && !leaving))
    }

    // The questions a live update shows (reviews 1 and 2 of #7797). Every place shows the FRESH row, and the route never
    // lists a question a fresh row carries, so the fresh askingWithoutTask is never shown twice. What it can do is drop a
    // question a fresh row has just taken over while that row is kept in another group (its task moved, say, from In
    // progress): then the question would be on no Needs Your Decision row until the next lay-out. Such a question, shown
    // before, stays listed until then. Keyed by agent and project, as a question is about one project; a fresh row kept
    // in the decision group that carries it already shows it there.
    static func askingKept(_ shown: [Section], kept: [String: [Board.TaskRow]], fresh: Board.TasksRead, project: String?) -> [Board.Asking] {
        func questions(_ rows: [Board.TaskRow]) -> Set<String> {
            Set(rows.flatMap { r in r.waitingOn.filter { $0.reason == "question" }.map { $0.who + "\u{0}" + r.projectId } })
        }
        let inDecision = questions(kept["decision"] ?? [])
        let elsewhere = questions(kept.filter { $0.key != "decision" }.flatMap { $0.value })
        var out = askingShown(fresh, project: project)
        let before = shown.first { $0.group.key == "decision" }?.asking ?? []
        for a in before {
            let k = a.who + "\u{0}" + (a.projectId ?? "")
            if elsewhere.contains(k) && !inDecision.contains(k) && !out.contains(where: { $0.who == a.who }) { out.append(a) }
        }
        return out
    }

    // tskScoped, without the board's search and Created window (the phone has neither; both default to off).
    static func scoped(_ all: [Board.TaskRow], project: String?) -> [Board.TaskRow] {
        guard let project else { return all }
        return all.filter { $0.projectId == project }
    }

    // tskSort('new'): newest created first; an unreadable date counts as 0, as the board's `|| 0`. Stable.
    static func sortNewest(_ list: [Board.TaskRow]) -> [Board.TaskRow] {
        let at = { (s: String?) -> Double in s.flatMap(parseISO).map { $0.timeIntervalSince1970 * 1000 } ?? 0 }
        return list.enumerated().sorted { a, b in
            let x = at(a.element.createdAt), y = at(b.element.createdAt)
            return x != y ? x > y : a.offset < b.offset
        }.map(\.element)
    }

    // taskNest, as tskList calls it: a row goes under its parent only when the parent is in the SAME list (a group);
    // otherwise it stays where the list's order put it and says what it is part of (`crumb`). Children keep the list's
    // order; two levels are drawn (depth 0 to 2), anything deeper at 2 with its crumb. The phone has no fold.
    struct Placed: Equatable { let row: Board.TaskRow; let depth: Int; let crumb: Bool }
    static func nest(_ rows: [Board.TaskRow]) -> [Placed] {
        let parentKey = { (t: Board.TaskRow) -> String? in t.parent.map { t.projectId + "#" + String($0) } }
        let here = Set(rows.map(\.id))
        var kids: [String: [Board.TaskRow]] = [:]
        var top: [Board.TaskRow] = []
        for t in rows {
            if let pk = parentKey(t), pk != t.id, here.contains(pk) { kids[pk, default: []].append(t) } else { top.append(t) }
        }
        var out: [Placed] = []
        var seen = Set<String>()
        func walk(_ t: Board.TaskRow, _ level: Int) {
            guard seen.insert(t.id).inserted else { return }
            out.append(Placed(row: t, depth: min(level, 2), crumb: t.parent != nil && (level == 0 || level > 2)))
            for c in kids[t.id] ?? [] { walk(c, level + 1) }
        }
        top.forEach { walk($0, 0) }
        rows.forEach { walk($0, 0) }
        return out
    }
    // tskRow's partOf, for a crumb: "Part of #12 Launch the shop".
    static func partOf(_ t: Board.TaskRow) -> String {
        guard let p = t.parent else { return "" }
        return "Part of #" + String(p) + (t.parentSentence.map { " " + $0 } ?? "")
    }

    // tskChainOf: the project's path, then its own name.
    static func chain(_ t: Board.TaskRow) -> [String] { t.projectPath + [t.projectName] }
    // pjChainText.
    static func chainText(_ names: [String]) -> String { names.joined(separator: " \u{203A} ") }

    // tskRowsShareOneProject: every row in one and the same project; an empty list is false.
    static func shareOneProject(_ rows: [Board.TaskRow]) -> Bool {
        guard let first = rows.first?.projectId, !first.isEmpty else { return false }
        return rows.allSatisfy { $0.projectId == first }
    }

    // tskTitle: the title IS the count (#3949, Josh 09-26): "30 Tasks on 2 Projects", "5 Tasks on Launch" (a picked
    // project by its leaf name), "3 Tasks on Book A › Launch" (one project in view, none picked), "0 Tasks". Before the
    // first read it is just "Tasks".
    static func title(_ read: Board.TasksRead?, project: String?) -> String {
        guard let read else { return "Tasks" }
        let rows = scoped(read.tasks, project: project)
        return title(rows: rows, open: rows.filter { $0.state != "closed" }, read: read, project: project)
    }
    // kosmos#7269 review 3: the line under the count tiles counts the rows the list is drawing, as the tiles do, so a
    // live update cannot make the two disagree; the picked project is still named from the read. Open is by the group a
    // row is DRAWN in (a moved row keeps its place, with its fresh state), as the tiles count.
    static func title(_ read: Board.TasksRead?, drawn: [Section], project: String?) -> String {
        guard let read else { return "Tasks" }
        return title(rows: drawn.flatMap(\.rows), open: drawn.filter { $0.group.key != "closed" }.flatMap(\.rows), read: read, project: project)
    }
    private static func title(rows: [Board.TaskRow], open: [Board.TaskRow], read: Board.TasksRead, project: String?) -> String {
        let head = String(open.count) + (open.count == 1 ? " Task" : " Tasks")
        if let project {
            let picked = pickerProjects(read).first { $0.id == project }
            return head + " on " + (picked?.chain.last ?? "")
        }
        if open.isEmpty { return head }
        if shareOneProject(rows), let first = rows.first { return head + " on " + chainText(chain(first)) }
        let on = Set(open.map(\.projectId)).count
        return head + " on " + String(on) + (on == 1 ? " Project" : " Projects")
    }

    // tskLeaveOutProjectLine: the rows leave out their project line when they are all in one project and the title
    // names it (a project picked, or at least one open task).
    static func leaveOutProjectLine(_ read: Board.TasksRead, project: String?) -> Bool {
        let rows = scoped(read.tasks, project: project)
        return shareOneProject(rows) && (project != nil || rows.contains { $0.state != "closed" })
    }
    // kosmos#7269 review 4: the same rule over the rows the list is drawing, open by the group each is drawn in, so it
    // always agrees with the title (Tasks.title(_:drawn:project:)), which names the project exactly when this hides it.
    static func leaveOutProjectLine(drawn: [Section], project: String?) -> Bool {
        shareOneProject(drawn.flatMap(\.rows)) && (project != nil || drawn.contains { $0.group.key != "closed" && !$0.rows.isEmpty })
    }

    // The picker: every project with a task, each with its open count, sorted by chain (pjChainCompare: each
    // sub-project after its parent). The words are pjChainOption's: "Ads (3), in Book A › Launch".
    struct PickerProject: Equatable { let id: String; let chain: [String]; let open: Int }
    static func pickerProjects(_ read: Board.TasksRead) -> [PickerProject] {
        var order: [String] = []
        var byId: [String: (chain: [String], open: Int)] = [:]
        for t in read.tasks {
            if byId[t.projectId] == nil { order.append(t.projectId); byId[t.projectId] = (chain(t), 0) }
            // kosmos#7269 review 5: open by the states the list draws, as the title and the Open tile count.
            if t.state != "closed" && groups.contains(where: { $0.key == t.state }) { byId[t.projectId]!.open += 1 }
        }
        return order.map { PickerProject(id: $0, chain: byId[$0]!.chain, open: byId[$0]!.open) }
            .enumerated().sorted { a, b in
                let c = chainCompare(a.element.chain, b.element.chain)
                return c != 0 ? c < 0 : a.offset < b.offset
            }.map(\.element)
    }
    static func chainCompare(_ a: [String], _ b: [String]) -> Int {
        for i in 0..<min(a.count, b.count) {
            let c = a[i].localizedCompare(b[i])
            if c != .orderedSame { return c == .orderedAscending ? -1 : 1 }
        }
        return a.count - b.count
    }
    static func pickerWords(_ p: PickerProject) -> String {
        let own = (p.chain.last ?? "") + " (" + String(p.open) + ")"
        return p.chain.count < 2 ? own : own + ", in " + chainText(Array(p.chain.dropLast()))
    }

    // agoWords: the board's own age words.
    static func agoWords(_ ms: Double) -> String {
        guard ms.isFinite, ms >= 0 else { return "" }
        let n = Int((ms / 1000).rounded(.down))
        if n < 5 { return "just now" }
        if n < 90 { return String(n) + " seconds ago" }
        let mins = n / 60
        if mins < 90 { return String(mins) + (mins == 1 ? " minute ago" : " minutes ago") }
        let hours = n / 3600
        if hours < 36 { return String(hours) + (hours == 1 ? " hour ago" : " hours ago") }
        let days = n / 86400
        return String(days) + (days == 1 ? " day ago" : " days ago")
    }
    static func ago(_ iso: String?, now: Date) -> String {
        guard let iso, let d = parseISO(iso) else { return "" }
        return agoWords(now.timeIntervalSince(d) * 1000)
    }
    // Two shared formatters, set up once and never changed: a task page parses every event of a history on each read, and
    // making a formatter is the costly part (kosmos#7074). They are read from several threads (the task page's build runs
    // detached), so they are used under a lock: Apple documents formatter thread safety for DateFormatter, not for
    // ISO8601DateFormatter, and the lock costs far less than a new formatter.
    private static let isoFractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let isoWhole: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()
    private static let isoLock = NSLock()
    static func parseISO(_ s: String) -> Date? {
        isoLock.withLock { isoFractional.date(from: s) ?? isoWhole.date(from: s) }
    }

    // PJ_NEEDS_WHY's sentences (the first of each pair), for a decision row's who line.
    static let needsWhy: [String: String] = [
        "question": "Waiting for your answer.",
        "held": "Held until you are back.",   // kosmos#7916: the board's PJ_NEEDS_WHY.held
        "trust": "Waiting for you to approve it before it can start.",
        "gave_up": "Lost its connection, and Kosmos stopped trying to reconnect it.",
        "crash_loop": "Kosmos keeps restarting it, and it keeps stopping within a couple of minutes.",
        "stuck_auth": "Kosmos has seen it unable to sign in for a while. It cannot work until its account is reconnected.",
        "stuck_rate": "Kosmos has seen it paused by a rate limit for a while. It carries on when the limit lifts, or you can switch its model.",
        "own_bound": "Kosmos could not get it going, and stopped trying. Open it to see what it shows.",
        "kos_refused": "A permission rule refused one of its kosmos commands. If the rule is yours, allow kosmos in its permission settings.",   // kosmos#10454
        "delivery_stall": "Messages sent to it are not getting through. Open it to see what it shows.",   // kosmos#10057
        "other": "Kosmos needs you to look at it.",
    ]

    // kosmos#11284: a decision row's button, in PJ_NEEDS_WHY's word for the reason: "Answer" only when the agent it opens
    // (the first one waiting) asked a question; a stalled delivery or a lost connection has nothing to answer.
    static func decisionAct(_ t: Board.TaskRow) -> String { t.waitingOn.first?.reason == "question" ? "Answer" : "Open" }
    // Spoken with the agent's name, as the room's notice is: "Open" alone, beside a row that opens the task, says the same thing.
    static func decisionActSpoken(_ t: Board.TaskRow, name: (String) -> String) -> String {
        decisionAct(t) + (t.waitingOn.first.map { " " + name($0.who) } ?? "")
    }

    // The row's lines under its title, stacked as tskRow stacks them (review 1: not one line per group, so a decision
    // row that is a missed run or a built task keeps its reason): the agents on it (In progress, Assigned), the
    // ready-to-check phrase, then the wait line, the who line, the schedule line and the built line, each when it
    // applies. `name` is tskAgentName: an agent's display name from the roster, else its session name.
    static func rowLine(_ t: Board.TaskRow, now: Date, name: (String) -> String) -> String {
        var lines: [String] = []
        if t.state == "working" || t.state == "assigned" {
            let who = uniqueNames(t.whoNames).map(name).joined(separator: ", ")
            if !who.isEmpty { lines.append(who) }
        }
        // tskRow's allDone, built arm: every subtask done or built, at least one built, not all done.
        if let s = t.subtasks, s.built > 0, s.done + s.built == s.total, s.done != s.total, t.state != "closed" {
            lines.append("All subtasks built, ready for you to check.")
        }
        if t.state == "decision" {
            let d = decisionLine(t, now: now, name: name)
            if !d.isEmpty { lines.append(d) }
            if lineShownWhole(t) { lines.append(forYouLine(t)) }
        }
        if t.repeating && t.state != "closed" { lines.append(repeatSentence(t, now: now, name: name)) }
        let b = builtLine(t, now: now, name: name)
        if !b.isEmpty { lines.append(b) }
        return lines.joined(separator: "\n")
    }
    private static func uniqueNames(_ xs: [String]) -> [String] {
        var seen = Set<String>()
        return xs.filter { seen.insert($0).inserted }
    }

    // kosmos#7788: tskRow's forYouLine, in the board's words; kosmos#8405: then the agent's suggested answer, as the
    // board's tskHoldSuggestWords says it (only on a hold for you, which is the only place this line is shown).
    static func forYouLine(_ t: Board.TaskRow) -> String {
        (t.holdBecause.map { "On hold until you answer: " + $0 + "." } ?? "On hold until you answer.")
            + (t.holdForYou ? holdSuggestWords(t.holdSuggest) : "")
            + " Open it and take it off hold once you have."
    }
    // Where forYouLine is in the row's line (rowLine asks this too), the row must not cut it: the suggestion comes last.
    static func lineShownWhole(_ t: Board.TaskRow) -> Bool { t.state == "decision" && t.holdForYou }
    static func holdSuggestWords(_ s: String?) -> String {
        guard let s = s, !s.isEmpty else { return "" }
        return " Suggested: " + s + (s.hasSuffix(".") || s.hasSuffix("!") || s.hasSuffix("?") ? "" : ".")
    }

    // tskRow's waitLine and whoLine: "Cleo: Waiting for your answer for 24 seconds." for a question; "Just started
    // waiting for your answer."; any other reason "Waiting on you for 2 hours", then each agent's reason.
    static func decisionLine(_ t: Board.TaskRow, now: Date, name: (String) -> String) -> String {
        let wait = ago(t.waitingSince, now: now)
        let who = t.waitingOn
        let askOnly = !wait.isEmpty && !who.isEmpty && who.allSatisfy { $0.reason == "question" }
        var lines: [String] = []
        if !wait.isEmpty {
            if askOnly {
                let names = uniqueNames(who.map(\.who)).map(name).joined(separator: ", ")
                // kosmos#7918 (tskRow waitLine, #7916): every question here held: say so, with no age pressing it.
                lines.append(names + ": " + (who.allSatisfy { $0.held && $0.reason == "question" } ? needsWhy["held"]!
                    : wait == "just now" ? "Just started waiting for your answer."
                    : "Waiting for your answer for " + wait.replacingOccurrences(of: " ago", with: "") + "."))
            } else {
                lines.append(wait == "just now" ? "Just started waiting on you" : "Waiting on you for " + wait.replacingOccurrences(of: " ago", with: ""))
            }
        }
        if !who.isEmpty && !askOnly {
            // kosmos#7918 (tskRow whoLine, #7916): a held question names held.
            lines.append(who.map { name($0.who) + ": " + (($0.held && $0.reason == "question" ? needsWhy["held"] : needsWhy[$0.reason]) ?? needsWhy["other"]!) }.joined(separator: " "))
        }
        return lines.joined(separator: "\n")
    }

    // kosmos#8137: tasks.whoIsLeft as the board sends it, on a task with several agents; empty otherwise.
    static func whoIsLeft(_ row: [String: Any]) -> (finished: [String], left: [String]) {
        guard let w = row["whoIsLeft"] as? [String: Any] else { return ([], []) }
        return ((w["finished"] as? [String]) ?? [], (w["left"] as? [String]) ?? [])
    }
    // kosmos#8137: the row's own line, not in rowLine, whose two-line limit would cut it off.
    static func whoLeftLine(_ t: Board.TaskRow, name: (String) -> String) -> String {
        t.state == "closed" ? "" : whoLeftWords(finished: t.whoFinished, left: t.whoLeft, name: name)
    }
    // tkWhoLeftWords.
    static func whoLeftWords(finished: [String], left: [String], name: (String) -> String) -> String {
        var said: [String] = []
        if !finished.isEmpty { said.append("Reported finished: " + finished.map(name).joined(separator: ", ") + ".") }
        if !left.isEmpty { said.append("Still to finish: " + left.map(name).joined(separator: ", ") + ".") }
        return said.joined(separator: " ")
    }

    // tskBuiltWaitsWords (kosmos#8934, #8939): what a built mark says it waits on, from a fixed table, so a stored value
    // that is not one of the three shows nothing, and the agent's own text never reaches the line.
    static func builtWaitsWords(_ v: String?) -> String {
        let w = ["person": "you", "review": "a review", "release": "a release"]
        guard let v = v, let words = w[v] else { return "" }
        return ", waiting on " + words
    }

    // tskRow's builtLine: "Marked built by Rex 2 hours ago: the note", "Marked built by you".
    // kosmos#8352: the web row shortens a long note and says so; here the row's own line limit cuts it.
    static func builtLine(_ t: Board.TaskRow, now: Date, name: (String) -> String) -> String {
        guard t.builtAt != nil, t.state != "closed" else { return "" }
        var s = "Marked built"
        if t.builtByPerson { s += " by you" } else if let by = t.builtBy { s += " by " + name(by) }
        let a = ago(t.builtAt, now: now)
        if !a.isEmpty { s += " " + a }
        s += builtWaitsWords(t.builtWaitingOn)   // kosmos#8939: as the web row, after who and when, before the note
        if let note = t.builtNote { s += ": " + note }
        return s
    }

    // kosmos#9945, tskRow's "New input" sentence: new input has arrived on the task since it was last marked built (the
    // board works it out and sends builtInputAt; any later mark that restamps the built time clears it). Only the fact,
    // as the web row: "New input 10 minutes ago." A time ahead of this device's clock says "New input." with no stray
    // space, as the mark's own ago. Nothing when the board sent no time, one that is no date, on a row with no mark, or
    // on a closed row. It is the row's own line and not part of builtLine: that line is cut at two lines, so after a
    // long note the sentence would never be seen (the web row shortens the note instead).
    static func newInputLine(_ t: Board.TaskRow, now: Date) -> String {
        guard t.builtAt != nil, t.state != "closed", let at = t.builtInputAt, parseISO(at) != nil else { return "" }
        let a = ago(at, now: now)
        return "New input" + (a.isEmpty ? "" : " " + a) + "."
    }

    // tskRepeatMissed.
    static func repeatMissed(_ t: Board.TaskRow) -> String {
        guard t.repeatMissed >= 1, let words = t.repeatMissedWords else { return "" }
        if t.repeatMissed == 1 && !t.repeatMissedMore { return "Missed the run due " + words + "." }
        return "Missed " + (t.repeatMissedMore ? "more than " + String(t.repeatMissed) : String(t.repeatMissed)) + " runs, the latest due " + words + "."
    }

    // kosmos#10161: "Leave it" on a row waiting on the person for a run missed while Kosmos was not running, as the page's
    // leaveBtn and tskLeaveMissed (kosmos#10153): the same rule that offers it in repeatSentence, so the button is never
    // shown without the sentence that offers it, nor the sentence without the button.
    // kosmos#11034: or for runs missed in a row with nobody named to review them, as the page's leaveBtn
    // (repeatMissedDown || repeatMissedRow); repeatSentence offers it for that reason too (missedRowWhy). One exception, as
    // the page: a row the board found a post for (repeatRunPost) keeps the button with no offering sentence (the page
    // puts it at the line's end), so the person can still clear a wait whose run may have happened.
    static func offersLeaveMissed(_ t: Board.TaskRow) -> Bool {
        t.repeating && (t.repeatMissedDown || t.repeatMissedRow) && t.state == "decision" && !repeatMissed(t).isEmpty   // repeating: rowLine's gate for the sentence
    }

    // POST /api/project/<id>/task/<n>/missed-leave, body {}. The route takes the person's screen only (isViaScreen); every
    // request BoardClient sends to the Mac says it is the board's own (#7075), so nothing is added here.
    static func leaveMissedRequest(mac: URL, project: String, number: Int) -> URLRequest? {
        // The id encoded as the page's encodeURIComponent does, so this file needs nothing outside the files every logic
        // runner compiles with it (review 2: Board.isProjectId is in BoardRoom.swift, which most runners that compile this file do not).
        var unreserved = CharacterSet.alphanumerics.intersection(CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"))
        unreserved.insert(charactersIn: "-_.!~*'()")
        guard !project.isEmpty, number >= 1, let id = project.addingPercentEncoding(withAllowedCharacters: unreserved),
              let url = URL(string: "/api/project/\(id)/task/\(number)/missed-leave", relativeTo: mac) else { return nil }
        var r = URLRequest(url: url.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = Data("{}".utf8)
        return r
    }

    /// kosmos#10161 review 5: the Tasks tab's one line, and whether it is Leave it's answer, the only line a return to
    /// the tab clears (the page's tskLoad clears every line; the phone clears only Leave it's, on purpose). Every line is set here, so none can keep the flag of an earlier one.
    struct TabNotice: Equatable {
        private(set) var line: String?
        private(set) var fromLeave = false
        mutating func set(_ l: String?, fromLeave leave: Bool = false) { line = l; fromLeave = leave && l != nil }
        /// The person came back to the tab: Leave it's line goes, unless one is still in the air or a sheet is open.
        mutating func returned(leaving: Bool, sheetOpen: Bool) { if fromLeave && !leaving && !sheetOpen { set(nil) } }
    }

    /// kosmos#10161 review 5: one Leave it in the air at a time (the page's TSK.busy). Each start has its own token, so
    /// only the latest request frees the buttons: a request for a Mac or account switched away from cannot free them
    /// while a newer one is in flight.
    struct LeaveFlight: Equatable {
        private(set) var token = 0
        private(set) var busy = false
        /// A token for a new request, or nil while one is in the air.
        mutating func start() -> Int? { guard !busy else { return nil }; token += 1; busy = true; return token }
        /// Another Mac or account: whatever is in the air is not this one's, so the buttons are live at once.
        mutating func dropped() { token += 1; busy = false }
        /// A request ended: it frees the buttons only if it is still the latest.
        mutating func ended(_ t: Int) { if t == token { busy = false } }
    }

    // The line the Tasks tab shows after a tap, in the page's words. A 409 "not waiting on you" means another device, or the
    // agent's run, got there first: the goal is met, so it is said as that, never as an error. status 0: no answer came.
    static func leaveMissedWords(number: Int, status: Int, body: Data?) -> String {
        if (200...299).contains(status) { return "Left task \(number) for its next run." }
        if status == 0 { return "We could not reach Kosmos, so nothing was changed." }
        // kosmos#11028: a 401 or 403 is the phone's sign-in line, never the Mac's or a gate's words (kosmos#7840's rule,
        // as Files, Settings, Agent info and AI policies have it; the Mac's own 403 here is "only the person can ...").
        if status == 401 || status == 403 { return Board.phoneShutOut }
        let obj = body.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        let why = obj?["error"] as? String ?? ""
        if status == 409 && why.contains("not waiting on you") { return "Task \(number) is no longer waiting on you." }
        let said = Board.sentence(why)
        return said.isEmpty ? "That was not saved." : said
    }

    // kosmos#11034: the page's words (tskRepeatSentence), pinned to web/index.html by the tasks logic tests.
    static let missedRowWhy = " Nobody is set to be told about missed runs, so it waits on you. Ask its agent to run it now, or leave it for the next run."
    // kosmos#11974: a repeating task nobody is on is run by its schedule, not an agent, so the page words its choice that way.
    static let missedDownWhy = " Kosmos was not running then, so the run did not happen. Ask its agent to run it now, or leave it for the next run."
    static let missedDownWhyNobodyOn = " Kosmos was not running then, so no run was reported. Check what runs it on its schedule, or leave it for the next run."
    static let missedRowWhyNobodyOn = " No run has been reported for these, so it waits on you. Check what runs it on its schedule, or leave it for the next run."

    // tskRepeatSentence (with tskToldSentence): the schedule as the board words it.
    static func repeatSentence(_ t: Board.TaskRow, now: Date, name: (String) -> String) -> String {
        let words = t.repeatWords ?? "on a schedule"
        let missed = repeatMissed(t)
        // kosmos#10146: as the page: why it is on the person, and the choice (Mona Lisa's wording).
        let nobodyOn = t.whoNames.isEmpty   // kosmos#11974: as the page's `nobodyOn` (whoNames empty)
        let down = !missed.isEmpty && t.repeatMissedDown && t.state == "decision" && !t.repeatRunPost
            ? (nobodyOn ? Tasks.missedDownWhyNobodyOn : Tasks.missedDownWhy) : ""
        // kosmos#11034: as the page's tskRepeatSentence, the reason for runs missed in a row with nobody named to review them.
        let rowWhy = !missed.isEmpty && down.isEmpty && t.repeatMissedRow && t.state == "decision" && !t.repeatRunPost
            ? (nobodyOn ? Tasks.missedRowWhyNobodyOn : Tasks.missedRowWhy) : ""
        var s = missed + down + rowWhy + (missed.isEmpty ? "" : " ") + "Repeats " + words + "."
        if t.lastRunAt != nil {
            let a = ago(t.lastRunAt, now: now)
            let who = t.lastRunByPerson ? "you" : t.lastRunBy.map(name) ?? ""
            let recWords = t.lastRunRecoveredMissed >= 1
                ? ", after " + (t.lastRunRecoveredMore ? "more than " + String(t.lastRunRecoveredMissed) + " missed runs"
                    : t.lastRunRecoveredMissed == 1 ? "1 missed run" : String(t.lastRunRecoveredMissed) + " missed runs")
                : ""
            s += " Last run " + (a.isEmpty ? "just now" : a) + (who.isEmpty ? "" : " by " + who) + (t.lastRunLate ? ", late" : "")
                + recWords + (t.lastRunNote.map { ": " + $0 } ?? "") + "."
            let same = t.unchangedRuns
            if same >= 1 {
                let guessed = t.unchangedInferred
                let what = guessed == 0 ? "found nothing new"
                    : guessed >= same ? (same == 1 ? "repeated the note before it" : "repeated the same note")
                    : "found nothing new or repeated the same note"
                s += " " + (same == 1 ? "It " + what : "The last " + String(same) + " runs " + what)
                if let changed = t.lastChangeAt, parseISO(changed) != nil {
                    let c = ago(changed, now: now)
                    s += "; the last change was " + (c.isEmpty ? "just now" : c)
                        + (t.lastChangeNote.flatMap { $0 != t.lastRunNote ? ": " + $0 : nil } ?? "")
                }
                s += "."
            }
        } else if missed.isEmpty {
            s += " No run reported yet."
        }
        s += toldSentence(t, now: now)
        if let next = t.repeatNextWords { s += " Next " + next + "." }
        return s
    }

    // tskToldSentence.
    static func toldSentence(_ t: Board.TaskRow, now: Date) -> String {
        let v = t.verified?.value ?? ""
        guard !v.isEmpty || t.told != nil else { return "" }
        guard let told = t.told else {
            return " Its latest check found \u{201C}" + v + "\u{201D}. Kosmos has no record of you being told this."
        }
        let w = ago(told.at, now: now)
        let when = w.isEmpty ? "just now" : w
        if v.isEmpty || v == told.value {
            return " You were last told \u{201C}" + told.value + "\u{201D} (" + when + ")" + (v.isEmpty ? "." : ", the same as its latest check.")
        }
        let toldAt = parseISO(told.at)?.timeIntervalSince1970 ?? .nan
        let checkAt = t.verified.flatMap { parseISO($0.at) }?.timeIntervalSince1970 ?? .nan
        if toldAt >= checkAt {
            return " You were last told \u{201C}" + told.value + "\u{201D} (" + when + "), after its latest check found \u{201C}" + v + "\u{201D}."
        }
        return " Its latest check found \u{201C}" + v + "\u{201D}. You were last told \u{201C}" + told.value + "\u{201D} (" + when + ")."
    }

    // kosmos#9945 review 1: the row's separate lines (its line, who is left, new input) as one text for `spoken`. A line
    // that another follows ends its sentence first, so a built note with no stop does not run into "New input".
    static func spokenLines(_ lines: [String]) -> String {
        let kept = lines.filter { !$0.isEmpty }
        // As the web row's rule: a stop, with or without a closing quote or bracket after it, an ellipsis, or a colon.
        let closers: Set<Character> = ["\"", "'", "\u{201D}", "\u{2019}", ")", "]"]
        func ended(_ l: String) -> Bool {
            if l.hasSuffix(":") { return true }
            var s = Substring(l)
            while let c = s.last, closers.contains(c) { s = s.dropLast() }
            return s.hasSuffix(".") || s.hasSuffix("!") || s.hasSuffix("?") || s.hasSuffix("\u{2026}")
        }
        return kept.enumerated().map { i, l in i < kept.count - 1 && !ended(l) ? l + "." : l }.joined(separator: "\n")
    }
    // The row as one accessibility element (the spec): "<Title>. <Project>. <row line>."
    static func spoken(_ t: Board.TaskRow, line: String, projectShown: Bool) -> String {
        var parts = [t.sentence]
        if projectShown { parts.append(chainText(chain(t))) }
        if !line.isEmpty { parts.append(line.replacingOccurrences(of: "\n", with: " ")) }
        return parts.map { $0.hasSuffix(".") ? String($0.dropLast()) : $0 }.joined(separator: ". ") + "."
    }
}

// kosmos#7838: the project page's open tasks (ProjectInfoView), here beside the Tasks tab's own rules (sortNewest, groups).
extension Board {
    // This project's open tasks from the Tasks tab's read, newest first, and how many there are in all; nil when the
    // tasks have not been read (unknown is never "no tasks"). At most `shown` are listed; the count says the rest.
    static let projectTasksShown = 5
    static func projectOpenTasks(_ read: TasksRead?, project: String) -> (rows: [TaskRow], total: Int)? {
        guard let read else { return nil }
        let open = Tasks.sortNewest(read.tasks.filter { $0.projectId == project && $0.state != "closed" })
        return (Array(open.prefix(projectTasksShown)), open.count)
    }
    // None open is a row of its own (as the description's "No description yet."), never a footer under nothing.
    static let projectNoOpenTasks = "No open tasks."
    static func projectTasksFooter(total: Int, shown: Int) -> String? {
        return total > shown ? "\(total - shown) more on the Tasks tab, which can show just this project." : nil
    }
    // A task's state in the Tasks tab's own words (Tasks.groups), in sentence case beside the page's other lines
    // ("Needs your decision", not the group heading's "Needs Your Decision"; final review).
    static func projectTaskState(_ t: TaskRow) -> String {
        guard let l = Tasks.groups.first(where: { $0.key == t.state })?.label, let f = l.first else { return "" }
        return String(f) + l.dropFirst().lowercased()
    }
}
