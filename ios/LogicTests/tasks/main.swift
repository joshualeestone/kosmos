import Foundation
// Tests for the native Tasks tab's logic (#7031), compiled for macOS with the app files run-tasks.sh lists.
// It prints every case and ends with one verdict line; a missing verdict means the run did not finish.
setvbuf(stdout, nil, _IOLBF, 0)
var passed = 0
var failed = 0
func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() {
        passed += 1
        print("  ok   \(name)")
    } else {
        failed += 1
        print("  FAIL \(name) (line \(line))")
    }
}
func section(_ name: String) { print(name) }
let repo = URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? FileManager.default.currentDirectoryPath)
func repoText(_ path: String) -> String { (try? String(contentsOf: repo.appendingPathComponent(path), encoding: .utf8)) ?? "" }
let page = repoText("web/index.html")
check(page.count > 100_000, "premise: the board's page was read")

let now = Tasks.parseISO("2026-10-24T12:00:00.000Z")!
func iso(_ secondsAgo: Double) -> String {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f.string(from: now.addingTimeInterval(-secondsAgo))
}
func row(_ number: Int, _ state: String, project: String = "p1", name: String = "Launch", path: [String] = [],
         created: Double = 0, _ edit: (inout Board.TaskRow) -> Void = { _ in }) -> Board.TaskRow {
    var t = Board.TaskRow(projectId: project, projectName: name, number: number, sentence: "Task \(number)", state: state)
    t.projectPath = path
    t.createdAt = iso(created)
    edit(&t)
    return t
}
let names = ["rex-discord": "Rex", "cleo-discord": "Cleo"]
let name: (String) -> String = { names[$0] ?? $0 }

section("the board's own words and order (web/index.html)")
// TSK_GROUPS: every { k: '...', l: '...' } in its order.
if let start = page.range(of: "const TSK_GROUPS = ["), let end = page.range(of: "];", range: start.upperBound..<page.endIndex) {
    let body = String(page[start.upperBound..<end.lowerBound])
    let re = try! NSRegularExpression(pattern: #"\{ k: '([a-z]+)', l: '([^']+)', c: 'var\((--tsk-[a-z]+)\)'"#)
    let found = re.matches(in: body, range: NSRange(body.startIndex..., in: body)).map { m -> Tasks.Group in
        let s = { (i: Int) in String(body[Range(m.range(at: i), in: body)!]) }
        return Tasks.Group(key: s(1), label: s(2), token: s(3))
    }
    check(found.count == 8, "premise: TSK_GROUPS has its eight groups (found \(found.count))")
    check(found == Tasks.groups, "the groups, labels, colours and order are the board's TSK_GROUPS")
    check(Tasks.groups.firstIndex { $0.key == "built" } == 4, "Built but waiting stays fifth (Josh, #3949)")
} else { check(false, "TSK_GROUPS was found in web/index.html") }
check(page.contains("const TSK_DECISION_UNKNOWN = '" + Tasks.decisionUnknown + "';"), "the cannot-tell sentence is the board's TSK_DECISION_UNKNOWN")
check(page.contains("const TSK_DECISION_UNKNOWN_SOME = '" + Tasks.decisionUnknownSome + "';"), "kosmos#7788: and with rows listed, TSK_DECISION_UNKNOWN_SOME")
check(Tasks.decisionUnknownLine(rows: 1) == Tasks.decisionUnknownSome && Tasks.decisionUnknownLine(rows: 0) == Tasks.decisionUnknown,
      "rows listed: more than these; none (control): cannot tell")
for (k, v) in Tasks.needsWhy {
    check(page.contains("  " + k + ": ['" + v + "',"), "the \(k) reason is the board's PJ_NEEDS_WHY")
}
check(page.contains("'<span>all subtasks built, ready for you to check</span>'"), "premise: the board still says all subtasks built, ready for you to check")
check(page.contains("const WANT_TASK = PARAMS.get('task');"), "premise: the board opens ?task= at boot")

section("the read")
let answer = """
{"tasks":[{"projectId":"p1","projectName":"Launch","projectPath":["Book A"],"number":3,"sentence":"Ship the logo","state":"built","builtAt":"\(iso(7200))","builtBy":"rex-discord","builtNote":"in the folder","createdAt":"\(iso(100))"},
 {"projectId":"p2","projectName":"Ads","number":1,"sentence":"Ask about the budget","state":"decision","waitingOn":[{"who":"cleo-discord","reason":"question"}],"waitingSince":"\(iso(24))","subtasks":{"done":1,"total":3,"built":2}},
 {"projectId":"p2","number":2,"state":"weird"},
 {"number":4,"state":"working"},
 {"projectId":"p2","projectName":"Ads","number":5,"sentence":"No state"}],
 "count":5,"rosterUnreadable":false}
"""
let read = Board.parseTasks(Data(answer.utf8))
check(read?.tasks.count == 3, "rows with a project, a number and a state are kept; a row missing one is dropped")
check(read?.rosterUnknown == false, "agents read")
check(read?.tasks.first?.projectPath == ["Book A"] && read?.tasks.first?.builtBy == "rex-discord", "fields carried")
check(read?.tasks[1].subtasks == Board.TaskRow.Subtasks(done: 1, total: 3, built: 2), "subtasks carried")
check(read?.tasks[1].waitingOn == [Board.TaskRow.Waiting(who: "cleo-discord", reason: "question")], "who it waits on")
check(Board.parseTasks(Data(#"{"tasks":[],"rosterUnreadable":true}"#.utf8))?.rosterUnknown == true, "rosterUnreadable reads as unknown")
let downRead = Board.parseTasks(Data(#"{"tasks":[{"projectId":"p1","number":1,"state":"decision","repeatMissedDown":true},{"projectId":"p1","number":2,"state":"decision"}]}"#.utf8))
check(downRead?.tasks.first?.repeatMissedDown == true && downRead?.tasks.last?.repeatMissedDown == false, "kosmos#10146: repeatMissedDown carried, absent reads false")
check(Board.parseTasks(Data(#"{"error":"no"}"#.utf8)) == nil, "an answer with no tasks list is not a read")
check(Board.parseTasks(Data("<html>sign in</html>".utf8)) == nil, "the gate's sign-in page is not a read")
let req = Board.readyTasksRequest(mac: URL(string: "https://studio.kosmosplus.com")!)
check(req.url?.absoluteString == "https://studio.kosmosplus.com/api/tasks?view=tasks" && req.value(forHTTPHeaderField: "Accept") == "application/json", "the request is the Tasks view's read, as JSON")

section("the groups: in order, each hidden when empty")
let mixed = Board.TasksRead(tasks: [
    row(1, "closed"), row(2, "nobody"), row(3, "decision"), row(4, "built"), row(5, "working"),
    row(6, "held"), row(7, "scheduled"), row(8, "assigned"), row(9, "weird"),
], rosterUnknown: false)
let keys = Tasks.sections(mixed, project: nil).map(\.group.key)
check(keys == ["decision", "working", "assigned", "nobody", "built", "scheduled", "held", "closed"], "the board's order")
check(!Tasks.sections(mixed, project: nil).flatMap(\.rows).contains { $0.state == "weird" }, "a state the board has no group for is not drawn (the board draws by TSK_GROUPS)")
let few = Board.TasksRead(tasks: [row(1, "working"), row(2, "closed")], rosterUnknown: false)
check(Tasks.sections(few, project: nil).map(\.group.key) == ["working", "closed"], "an empty group is not drawn (#3949)")
let blind = Board.TasksRead(tasks: [row(1, "working")], rosterUnknown: true)
let blindSections = Tasks.sections(blind, project: nil)
check(blindSections.first?.group.key == "decision" && blindSections.first?.unknown == true && blindSections.first?.rows.isEmpty == true,
      "agents unread: Needs Your Decision shows that it cannot tell, even empty, never a zero")
check(Tasks.sections(few, project: nil).allSatisfy { !$0.unknown }, "control: agents read, no cannot-tell group")

section("the count tiles (kosmos#7269)")
func tileCounts(_ r: Board.TasksRead, _ project: String? = nil) -> [String] {
    Tasks.tiles(Tasks.sections(r, project: project), rosterUnknown: r.rosterUnknown).map { (t: Tasks.Tile) -> String in
        let n: String = t.count.map { String($0) } ?? "?"
        return t.label + "=" + n
    }
}
check(tileCounts(mixed) == ["Open=7", "Needs you=1", "Working=1", "Done=1"], "Josh's order; Open is every task not completed that the list draws (not the unknown state): \(tileCounts(mixed))")
check(tileCounts(blind) == ["Open=1", "Needs you=?", "Working=1", "Done=0"], "agents unread: Needs you cannot tell, never 0")
check(tileCounts(Board.TasksRead(tasks: [], rosterUnknown: false)) == ["Open=0", "Needs you=0", "Working=0", "Done=0"], "nothing yet: every tile 0")
let twoProjects = Board.TasksRead(tasks: [row(1, "working", project: "p1"), row(2, "decision", project: "p2"), row(3, "closed", project: "p2")], rosterUnknown: false)
let pickedTiles: [String] = tileCounts(twoProjects, "p2")
let allTiles: [String] = tileCounts(twoProjects)
// Review 2: the tiles count what the list draws. A live update keeps a moved row in the group it was drawn in, and the
// tiles follow the list, not the newer read.
let drawnFirst = Tasks.sections(Board.TasksRead(tasks: [row(1, "working")], rosterUnknown: false), project: nil)
let movedRead = Board.TasksRead(tasks: [row(1, "closed")], rosterUnknown: false)
let keptPlaces = Tasks.keepingPlaces(drawnFirst, with: movedRead, project: nil)
let keptTiles = Tasks.tiles(keptPlaces, rosterUnknown: false).map { "\($0.label)=\($0.count ?? -1)" }
check(keptTiles == ["Open=1", "Needs you=0", "Working=1", "Done=0"], "a task that moved while drawn counts where the list shows it: \(keptTiles)")
check(Tasks.title(movedRead, drawn: keptPlaces, project: nil).hasPrefix("1 Task"), "the line under the tiles counts the same drawn rows (review 3): \(Tasks.title(movedRead, drawn: keptPlaces, project: nil))")
check(Tasks.title(movedRead, project: nil).hasPrefix("0 Tasks"), "CONTROL: the read alone says 0, so the line above can fail")
// Review 4: one project, all completed and drawn so; one reopens while the list stays. The title (counting what is drawn)
// says "0 Tasks" and does not name the project, so the rows must keep theirs.
let allDrawnDone = Tasks.sections(Board.TasksRead(tasks: [row(1, "closed"), row(2, "closed")], rosterUnknown: false), project: nil)
let reopened = Tasks.keepingPlaces(allDrawnDone, with: Board.TasksRead(tasks: [row(1, "working"), row(2, "closed")], rosterUnknown: false), project: nil)
check(Tasks.title(Board.TasksRead(tasks: [row(1, "working"), row(2, "closed")], rosterUnknown: false), drawn: reopened, project: nil) == "0 Tasks"
      && !Tasks.leaveOutProjectLine(drawn: reopened, project: nil), "the title does not name the project, so the rows keep it")
check(Tasks.leaveOutProjectLine(Board.TasksRead(tasks: [row(1, "working"), row(2, "closed")], rosterUnknown: false), project: nil),
      "CONTROL: the newest read alone would hide it (the case review 4 found)")
check(Tasks.pickerProjects(mixed).first?.open == 7, "the picker's open count leaves out a state the list does not draw, as the title does (review 5)")
check(Tasks.leaveOutProjectLine(drawn: Tasks.sections(few, project: nil), project: nil) == Tasks.leaveOutProjectLine(few, project: nil),
      "with nothing moved, the drawn rule and the board's agree")
check(Tasks.title(mixed, drawn: Tasks.sections(mixed, project: nil), project: nil).hasPrefix("7 Tasks") && tileCounts(mixed).first == "Open=7",
      "an unknown state: the line and the Open tile agree (both count what is drawn)")
check(pickedTiles == ["Open=1", "Needs you=1", "Working=0", "Done=1"], "the picked project's tasks only, as the list under them")
check(allTiles == ["Open=2", "Needs you=1", "Working=1", "Done=1"], "All projects counts them all")

section("a live update keeps every row where it was drawn")
let first = Board.TasksRead(tasks: [row(1, "working", created: 10), row(2, "nobody", created: 20), row(3, "working", created: 30)], rosterUnknown: false)
let drawn = Tasks.sections(first, project: nil)
let moved = Board.TasksRead(tasks: [row(1, "built", created: 10) { $0.builtAt = iso(5) }, row(2, "nobody", created: 20), row(4, "working", created: 1)], rosterUnknown: false)
let live = Tasks.keepingPlaces(drawn, with: moved, project: nil)
check(live.first { $0.group.key == "working" }?.rows.map(\.number) == [1, 4], "a row that changed group stays in place (with its fresh state); a new one joins its own group at the end")
check(live.first { $0.group.key == "working" }?.rows.first?.state == "built", "the kept row carries its fresh words")
check(!live.flatMap(\.rows).contains { $0.number == 3 }, "a row that is gone goes")
check(live.flatMap(\.rows).filter { $0.number == 1 }.count == 1, "never twice")
check(Tasks.sections(moved, project: nil).first { $0.group.key == "built" }?.rows.map(\.number) == [1], "control: laid out again, it moves to its new group")
let emptied = Tasks.keepingPlaces(drawn, with: Board.TasksRead(tasks: [row(1, "working", created: 10)], rosterUnknown: true), project: nil)
check(emptied.map(\.group.key) == ["decision", "working"] && emptied[0].unknown, "an emptied group goes; the cannot-tell group appears when the agents go unread")

section("the dot")
let decision = Tasks.groups[0]
check(Tasks.dotToken(decision, count: 2, rosterUnknown: false) == "--tsk-decision", "red with something waiting")
check(Tasks.dotToken(decision, count: 0, rosterUnknown: false) == "--tsk-nobody", "neutral at zero")
check(Tasks.dotToken(decision, count: 2, rosterUnknown: true) == "--tsk-nobody", "neutral when it cannot tell")
check(Tasks.dotToken(Tasks.groups[1], count: 0, rosterUnknown: true) == "--tsk-working", "other groups keep their colour")

section("the order inside a group: newest created first (the board's default sort)")
let byAge = Board.TasksRead(tasks: [row(1, "working", created: 300), row(2, "working", created: 10), row(3, "working", created: 100)], rosterUnknown: false)
check(Tasks.sections(byAge, project: nil)[0].rows.map(\.number) == [2, 3, 1], "newest first")
let undated = Board.TasksRead(tasks: [row(1, "working") { $0.createdAt = nil }, row(2, "working", created: 10)], rosterUnknown: false)
check(Tasks.sections(undated, project: nil)[0].rows.map(\.number) == [2, 1], "an unknown date sorts as the oldest (the board's || 0)")

section("the title is the count (tskTitle)")
check(Tasks.title(nil, project: nil) == "Tasks", "before the first read")
let two = Board.TasksRead(tasks: [row(1, "working", project: "p1"), row(2, "nobody", project: "p2", name: "Ads"), row(3, "closed", project: "p3")], rosterUnknown: false)
check(Tasks.title(two, project: nil) == "2 Tasks on 2 Projects", "open tasks, and the projects THEY are on")
check(Tasks.title(Board.TasksRead(tasks: [row(1, "working")], rosterUnknown: false), project: nil) == "1 Task on Launch", "one project in view is named")
check(Tasks.title(Board.TasksRead(tasks: [row(1, "working", path: ["Book A"])], rosterUnknown: false), project: nil) == "1 Task on Book A \u{203A} Launch", "named by its path when none is picked")
check(Tasks.title(two, project: "p2") == "1 Task on Ads", "a picked project by its own name")
check(Tasks.title(Board.TasksRead(tasks: [row(1, "closed")], rosterUnknown: false), project: nil) == "0 Tasks", "nothing open")
check(Tasks.title(Board.TasksRead(tasks: [row(1, "working", project: "p1"), row(2, "working", project: "p2", name: "Ads")], rosterUnknown: false), project: nil).hasSuffix("on 2 Projects"), "two projects counted")
check(Tasks.leaveOutProjectLine(two, project: "p2") && !Tasks.leaveOutProjectLine(two, project: nil), "the project line goes only when the header names the project")
check(!Tasks.leaveOutProjectLine(Board.TasksRead(tasks: [row(1, "closed")], rosterUnknown: false), project: nil), "only closed and none picked: the line stays (the title says 0 Tasks)")

section("the picker: each sub-project after its parent, with its open count")
let tree = Board.TasksRead(tasks: [
    row(1, "working", project: "launch", name: "Launch", path: ["Book A"]),
    row(2, "closed", project: "launch", name: "Launch", path: ["Book A"]),
    row(3, "nobody", project: "booka", name: "Book A"),
    row(4, "working", project: "ads", name: "Ads", path: ["Book A", "Launch"]),
    row(5, "working", project: "art", name: "Art"),
], rosterUnknown: false)
let picker = Tasks.pickerProjects(tree)
check(picker.map(\.id) == ["art", "booka", "launch", "ads"], "by chain: Art, Book A, Book A › Launch, Book A › Launch › Ads")
check(picker.first { $0.id == "launch" }?.open == 1, "the open count leaves out closed tasks")
check(Tasks.pickerWords(picker[3]) == "Ads (1), in Book A \u{203A} Launch", "the board's words (pjChainOption)")
check(Tasks.pickerWords(picker[0]) == "Art (1)", "a top-level project is its bare name")
check(Tasks.sections(tree, project: "launch").flatMap(\.rows).map(\.number).sorted() == [1, 2], "a picked project shows only its tasks")

section("age words (agoWords)")
check(Tasks.agoWords(4_000) == "just now" && Tasks.agoWords(24_000) == "24 seconds ago" && Tasks.agoWords(89_000) == "89 seconds ago", "seconds")
check(Tasks.agoWords(90_000) == "1 minute ago" && Tasks.agoWords(89 * 60_000) == "89 minutes ago", "minutes")
check(Tasks.agoWords(90 * 60_000) == "1 hour ago" && Tasks.agoWords(35 * 3_600_000) == "35 hours ago", "hours")
check(Tasks.agoWords(36 * 3_600_000) == "1 day ago" && Tasks.agoWords(-1) == "", "days, and nothing for the future")

section("the row line, per group")
let ask = row(1, "decision") { $0.waitingOn = [.init(who: "cleo-discord", reason: "question")]; $0.waitingSince = iso(24) }
check(Tasks.rowLine(ask, now: now, name: name) == "Cleo: Waiting for your answer for 24 seconds.", "a question: the name and the age")
let justAsked = row(1, "decision") { $0.waitingOn = [.init(who: "cleo-discord", reason: "question")]; $0.waitingSince = iso(1) }
check(Tasks.rowLine(justAsked, now: now, name: name) == "Cleo: Just started waiting for your answer.", "just asked")
let other = row(1, "decision") { $0.waitingOn = [.init(who: "rex-discord", reason: "crash_loop")]; $0.waitingSince = iso(7200) }
check(Tasks.rowLine(other, now: now, name: name) == "Waiting on you for 2 hours\nRex: Kosmos keeps restarting it, and it keeps stopping within a couple of minutes.", "another reason: the wait, then each agent's reason")
// kosmos#7788: a task an agent held for the person: the board's forYouLine, with and without a reason.
let forYou = row(1, "decision") { $0.holdForYou = true; $0.holdBecause = "needs your yes on the price" }
check(Tasks.rowLine(forYou, now: now, name: name) == "On hold until you answer: needs your yes on the price. Open it and take it off hold once you have.", "a hold for you: its reason and how it clears")
check(Tasks.rowLine(row(1, "decision") { $0.holdForYou = true }, now: now, name: name) == "On hold until you answer. Open it and take it off hold once you have.", "a hold for you with no reason")
check(Tasks.rowLine(row(1, "held") { $0.holdBecause = "waiting on the build" }, now: now, name: name) == "", "control: a plain hold row carries no such line")
check(page.contains("'On hold until you answer: ' + esc(t.onHoldBecause) + '.' : 'On hold until you answer.')") && page.contains("+ ' Open it and take it off hold once you have.</div>'"),
      "premise: the board's row says the same words")
check(Board.parseTasks(Data(#"{"tasks":[{"projectId":"p","number":1,"state":"decision","onHold":true,"onHoldForPerson":true,"onHoldBecause":"why"}]}"#.utf8))?.tasks.first.map { $0.holdForYou && $0.holdBecause == "why" } == true,
      "the read carries a hold for you and its reason")
check(Board.parseTasks(Data(#"{"tasks":[{"projectId":"p","number":1,"state":"held","onHoldForPerson":true}]}"#.utf8))?.tasks.first?.holdForYou == false,
      "control: the mark without a hold is no hold for you")
// kosmos#8405: the agent's suggested answer (#8395's onHoldSuggest) after the question, in tskHoldSuggestWords' words.
let suggested = row(1, "decision") { $0.holdForYou = true; $0.holdBecause = "which plan"; $0.holdSuggest = "the lower one, 9 dollars" }
check(Tasks.rowLine(suggested, now: now, name: name) == "On hold until you answer: which plan. Suggested: the lower one, 9 dollars. Open it and take it off hold once you have.", "a suggestion follows the question, with a full stop")
check(Tasks.rowLine(row(1, "decision") { $0.holdForYou = true; $0.holdSuggest = "Yes?" }, now: now, name: name) == "On hold until you answer. Suggested: Yes? Open it and take it off hold once you have.", "a suggestion that ends in ? gets no extra full stop")
check(!Tasks.rowLine(row(1, "decision") { $0.holdSuggest = "yes" }, now: now, name: name).contains("Suggested"), "control: a decision that is not a hold for you shows no suggestion")
for (txt, want) in [("Yes.", " Suggested: Yes."), ("Yes!", " Suggested: Yes!"), ("yes", " Suggested: yes.")] {
    check(Tasks.holdSuggestWords(txt) == want, "the ending of " + txt)
}
let notForYou = Board.parseTasks(Data(#"{"tasks":[{"projectId":"p","number":1,"state":"decision","onHold":true,"onHoldSuggest":"yes"}]}"#.utf8))?.tasks.first
check(notForYou.map { $0.holdForYou == false && !Tasks.rowLine($0, now: now, name: name).contains("Suggested") } == true, "control: a hold not marked for the person, parsed, shows no suggestion")
check(page.contains("return ' Suggested: ' + s + (/[.!?]$/.test(s) ? '' : '.');") && page.contains("+ esc(tskHoldSuggestWords(t))"),
      "premise: the board's row says the same words")
let parsedSug = Board.parseTasks(Data(#"{"tasks":[{"projectId":"p","number":1,"state":"decision","onHold":true,"onHoldForPerson":true,"onHoldSuggest":"  yes  "},{"projectId":"p","number":2,"state":"decision","onHold":true,"onHoldForPerson":true,"onHoldSuggest":"   "},{"projectId":"p","number":3,"state":"decision","onHold":true,"onHoldForPerson":true,"onHoldSuggest":7}]}"#.utf8))?.tasks ?? []
check(parsedSug.count == 3 && parsedSug[0].holdSuggest == "yes" && parsedSug[1].holdSuggest == nil && parsedSug[2].holdSuggest == nil,
      "the read trims the suggestion, and drops a blank one and one that is not text")
check(Tasks.lineShownWhole(suggested), "a hold for you is shown whole")
check(!Tasks.lineShownWhole(row(1, "decision") { $0.holdSuggest = "yes" }), "control: another decision keeps its two lines")
check(!Tasks.lineShownWhole(row(1, "built") { $0.holdForYou = true }), "control: a row whose line carries no hold keeps its two lines")
check(repoText("ios/Kosmos/TasksView.swift").contains("let whole = Tasks.lineShownWhole(t)") && repoText("ios/Kosmos/TasksView.swift").contains(".lineLimit(large || whole ? nil : 2)"),
      "the row's line has no limit then (seen on a simulator: the wait is line one, so two lines cut the suggestion off)")
let noStart = row(1, "decision") { $0.waitingOn = [.init(who: "rex-discord", reason: "trust")] }
check(Tasks.rowLine(noStart, now: now, name: name) == "Rex: Waiting for you to approve it before it can start.", "no known start: the who line alone")
// kosmos#7918 (tskRow, #7916): a question the agent holds until the person is back reads held, with no age.
let heldAsk = row(1, "decision") { $0.waitingOn = [.init(who: "cleo-discord", reason: "question", held: true)]; $0.waitingSince = iso(24) }
check(Tasks.rowLine(heldAsk, now: now, name: name) == "Cleo: Held until you are back.", "every question held: held, no age")
let halfHeld = row(1, "decision") { $0.waitingOn = [.init(who: "cleo-discord", reason: "question", held: true), .init(who: "eli-discord", reason: "question")]; $0.waitingSince = iso(24) }
check(Tasks.rowLine(halfHeld, now: now, name: name).hasSuffix(": Waiting for your answer for 24 seconds."), "control: one of two held keeps the age")
let heldMixed = row(1, "decision") { $0.waitingOn = [.init(who: "cleo-discord", reason: "question", held: true), .init(who: "rex-discord", reason: "trust")] }
check(Tasks.rowLine(heldMixed, now: now, name: name) == "Cleo: Held until you are back. Rex: Waiting for you to approve it before it can start.", "the who line names the held one held, the other its reason")
let heldTrust = row(1, "decision") { $0.waitingOn = [.init(who: "rex-discord", reason: "trust", held: true)] }
check(Tasks.rowLine(heldTrust, now: now, name: name) == "Rex: Waiting for you to approve it before it can start.", "control: held means something only on a question")
check(Board.parseTasks(Data(#"{"tasks":[{"projectId":"p","number":1,"state":"decision","waitingOn":[{"who":"a","reason":"question","held":true},{"who":"b","reason":"question","held":1},{"who":"c","reason":"question"}]}]}"#.utf8))?.tasks.first?.waitingOn.map(\.held) == [true, false, false],
      "waitingOn held is read only from a JSON true")
let working = row(1, "working") { $0.whoNames = ["rex-discord", "cleo-discord", "rex-discord"] }
check(Tasks.rowLine(working, now: now, name: name) == "Rex, Cleo", "in progress: the agents on it, by name, once each")
check(Tasks.rowLine(row(1, "assigned") { $0.whoNames = ["ghost"] }, now: now, name: name) == "ghost", "an agent the roster does not name keeps its session name")
check(Tasks.rowLine(row(1, "nobody"), now: now, name: name).isEmpty, "unassigned: no line (the heading says it)")
check(Tasks.rowLine(row(1, "held"), now: now, name: name).isEmpty && Tasks.rowLine(row(1, "closed"), now: now, name: name).isEmpty, "on hold and completed: no line")
let built = row(1, "built") { $0.builtAt = iso(7200); $0.builtBy = "rex-discord"; $0.builtNote = "in the folder" }
check(Tasks.rowLine(built, now: now, name: name) == "Marked built by Rex 2 hours ago: in the folder", "built: who, when, the note")
let builtByYou = row(1, "built") { $0.builtAt = iso(60); $0.builtByPerson = true }
check(Tasks.rowLine(builtByYou, now: now, name: name) == "Marked built by you 60 seconds ago", "built by you")
// kosmos#8939: what the mark waits on, after who and when and before the note, from the fixed table only.
for (v, words) in [("person", "you"), ("review", "a review"), ("release", "a release")] {
    let waits = row(1, "built") { $0.builtAt = iso(7200); $0.builtBy = "rex-discord"; $0.builtNote = "in the folder"; $0.builtWaitingOn = v }
    check(Tasks.rowLine(waits, now: now, name: name) == "Marked built by Rex 2 hours ago, waiting on " + words + ": in the folder", "built, waiting on \(v)")
}
let waitsOdd = row(1, "built") { $0.builtAt = iso(7200); $0.builtBy = "rex-discord"; $0.builtNote = "in the folder"; $0.builtWaitingOn = "the moon" }
check(Tasks.rowLine(waitsOdd, now: now, name: name) == "Marked built by Rex 2 hours ago: in the folder", "a value not in the table shows nothing")
let waitsYou = row(1, "built") { $0.builtAt = iso(60); $0.builtByPerson = true; $0.builtWaitingOn = "release" }
check(Tasks.rowLine(waitsYou, now: now, name: name) == "Marked built by you 60 seconds ago, waiting on a release", "no note: the words end the line")
let waitsRead = Board.parseTasks(#"{"tasks":[{"projectId":"p1","projectName":"Launch","number":3,"sentence":"Ship","state":"built","builtAt":"2026-10-24T06:00:00.000Z","builtBy":"rex","builtWaitingOn":"person"}]}"#.data(using: .utf8)!)
check(waitsRead?.tasks.first?.builtWaitingOn == "person", "the read carries builtWaitingOn")
check(page.contains("const w = { person: 'you', review: 'a review', release: 'a release' };"), "premise: the board's tskBuiltWaitsWords table is the same three words")
let kids = row(1, "working") { $0.subtasks = .init(done: 1, total: 3, built: 2); $0.whoNames = ["rex-discord"] }
check(Tasks.rowLine(kids, now: now, name: name) == "Rex\nAll subtasks built, ready for you to check.", "every subtask done or built: the board's ready-to-check line, after the agent (review 1: it no longer hides the rest)")
let allDone = row(1, "working") { $0.subtasks = .init(done: 3, total: 3, built: 0); $0.whoNames = ["rex-discord"] }
check(Tasks.rowLine(allDone, now: now, name: name) == "Rex", "control: all done (not built) keeps the ordinary line")

section("the schedule, as the board words it (tskRepeatSentence)")
let rep = row(1, "scheduled") { $0.repeating = true; $0.repeatWords = "every weekday at 9am"; $0.repeatNextWords = "Monday at 9am" }
check(Tasks.rowLine(rep, now: now, name: name) == "Repeats every weekday at 9am. No run reported yet. Next Monday at 9am.", "no run yet")
let ran = row(1, "scheduled") { $0.repeating = true; $0.repeatWords = "daily"; $0.lastRunAt = iso(3600); $0.lastRunBy = "rex-discord"; $0.lastRunNote = "all fine" }
check(Tasks.rowLine(ran, now: now, name: name) == "Repeats daily. Last run 60 minutes ago by Rex: all fine.", "the last run")
let missed = row(1, "scheduled") { $0.repeating = true; $0.repeatWords = "daily"; $0.repeatMissed = 3; $0.repeatMissedWords = "today at 9am" }
check(Tasks.rowLine(missed, now: now, name: name) == "Missed 3 runs, the latest due today at 9am. Repeats daily.", "missed runs lead, and no 'No run reported yet' after them")
let same = row(1, "scheduled") { $0.repeating = true; $0.repeatWords = "daily"; $0.lastRunAt = iso(60); $0.lastRunByPerson = true; $0.unchangedRuns = 2; $0.lastChangeAt = iso(86_400 * 2); $0.lastChangeNote = "up 3%" }
check(Tasks.rowLine(same, now: now, name: name) == "Repeats daily. Last run 60 seconds ago by you. The last 2 runs found nothing new; the last change was 2 days ago: up 3%.", "runs that found nothing new")
let told = row(1, "scheduled") { $0.repeating = true; $0.repeatWords = "daily"; $0.lastRunAt = iso(60); $0.verified = .init(value: "42", at: iso(60)); $0.told = .init(value: "40", at: iso(7200)) }
check(Tasks.rowLine(told, now: now, name: name) == "Repeats daily. Last run 60 seconds ago. Its latest check found \u{201C}42\u{201D}. You were last told \u{201C}40\u{201D} (2 hours ago).", "a change you were not told about")

section("review 1: a row's lines stack as tskRow stacks them")
let missedReview = row(1, "decision") { $0.repeating = true; $0.repeatWords = "daily"; $0.repeatMissed = 1; $0.repeatMissedWords = "today at 9am" }
check(Tasks.rowLine(missedReview, now: now, name: name) == "Missed the run due today at 9am. Repeats daily.", "a missed run you review, under Needs Your Decision, says why (it names no agent)")
let missedDown = row(1, "decision") { $0.repeating = true; $0.repeatWords = "daily"; $0.repeatMissed = 1; $0.repeatMissedWords = "today at 9am"; $0.repeatMissedDown = true }
check(Tasks.rowLine(missedDown, now: now, name: name) == "Missed the run due today at 9am. Kosmos was not running then, so the run did not happen. Ask its agent to run it now, or leave it for the next run. Repeats daily.", "kosmos#10146: a run due while Kosmos was not running says why and the choice, as the page")
let missedDownNotDecision = row(1, "scheduled") { $0.repeating = true; $0.repeatWords = "daily"; $0.repeatMissed = 1; $0.repeatMissedWords = "today at 9am"; $0.repeatMissedDown = true }
check(Tasks.rowLine(missedDownNotDecision, now: now, name: name) == "Missed the run due today at 9am. Repeats daily.", "kosmos#10146 control: not under Needs Your Decision, no reason")
let builtDecision = row(1, "decision") { $0.waitingOn = [.init(who: "cleo-discord", reason: "question")]; $0.waitingSince = iso(24); $0.builtAt = iso(7200); $0.builtBy = "rex-discord" }
check(Tasks.rowLine(builtDecision, now: now, name: name) == "Cleo: Waiting for your answer for 24 seconds.\nMarked built by Rex 2 hours ago", "a built task under Needs Your Decision keeps both the wait and who marked it")
let kidsDecision = row(1, "decision") { $0.subtasks = .init(done: 1, total: 3, built: 2); $0.waitingOn = [.init(who: "cleo-discord", reason: "question")]; $0.waitingSince = iso(24) }
check(Tasks.rowLine(kidsDecision, now: now, name: name) == "All subtasks built, ready for you to check.\nCleo: Waiting for your answer for 24 seconds.", "ready-to-check beside a question keeps the question")
check(Tasks.rowLine(row(1, "closed") { $0.repeating = true; $0.builtAt = iso(60) }, now: now, name: name).isEmpty, "a closed task has no schedule or built line (the board: not closed)")
check(Tasks.rowLine(row(1, "scheduled"), now: now, name: name).isEmpty, "control: no repeat field, no schedule line")

section("review 1: subtasks sit under their parent (taskNest)")
let fam = [row(10, "working", created: 50), row(11, "working", created: 10) { $0.parent = 10 }, row(12, "working", created: 5) { $0.parent = 11 },
           row(13, "working", created: 1) { $0.parent = 12 }, row(20, "working", created: 30) { $0.parent = 99; $0.parentSentence = "Launch the shop" }]
let placed = Tasks.nest(Tasks.sortNewest(fam))
check(placed.map { "\($0.row.number):\($0.depth)" } == ["20:0", "10:0", "11:1", "12:2", "13:2"], "each under its parent, two levels drawn, deeper at 2 (\(placed.map { "\($0.row.number):\($0.depth)" }))")
check(placed.first { $0.row.number == 13 }?.crumb == true && placed.first { $0.row.number == 11 }?.crumb == false, "deeper than two levels says its parent; a drawn child does not")
check(placed.first { $0.row.number == 20 }?.crumb == true && Tasks.partOf(placed[0].row) == "Part of #99 Launch the shop", "a parent not in this group: the child stays in order and says what it is part of")
check(Tasks.nest([row(1, "working") { $0.parent = 1 }]).map(\.depth) == [0], "a task that names itself is not its own child")
let otherProject = Tasks.nest([row(5, "working", project: "a"), row(6, "working", project: "b") { $0.parent = 5 }])
check(otherProject.map(\.depth) == [0, 0], "a parent number in another project is not this one's parent")
check(Board.parseTasks(Data(#"{"tasks":[{"projectId":"p","number":2,"state":"working","parent":1,"parentSentence":"Big one"}]}"#.utf8))?.tasks.first.map { ($0.parent, $0.parentSentence) }.map { $0.0 == 1 && $0.1 == "Big one" } == true, "parent and its sentence are read")

section("a row, spoken")
check(Tasks.spoken(built, line: "Marked built by Rex 2 hours ago", projectShown: true) == "Task 1. Launch. Marked built by Rex 2 hours ago.", "one element: title, project, line")
check(Tasks.spoken(ask, line: "a\nb", projectShown: false) == "Task 1. a b.", "a two-line row reads as one, with no project when the header names it")

section("kosmos#7797 item 1: a question no task carries")
let askJSON = #"{"rosterUnreadable":false,"tasks":[{"projectId":"p1","projectName":"Launch","number":1,"sentence":"Pick","state":"decision","waitingOn":[{"who":"ada","reason":"question"}]}],"askingWithoutTask":[{"who":"max","projectId":"p1","projectName":"Launch","projectPath":["Book A"],"waitingSince":""# + iso(180) + #""},{"who":"zoe","projectId":null,"waitingSince":null}]}"#
let askRead = Board.parseTasks(Data(askJSON.utf8))!
check(askRead.asking.map(\.who) == ["max", "zoe"], "askingWithoutTask is read, in the route's order")
check(Board.parseTasks(Data(#"{"tasks":[]}"#.utf8))?.asking == [], "CONTROL: an older board sends none, and none are drawn")
let askSections = Tasks.sections(askRead, project: nil)
check(askSections.first?.group.key == "decision" && askSections.first?.asking.map(\.who) == ["max", "zoe"] && askSections.first?.rows.count == 1, "they sit in Needs Your Decision beside its task")
check(Tasks.tiles(askSections, rosterUnknown: false).first { $0.key == "decision" }?.count == 3, "Needs you counts them with the task")
check(Tasks.tiles(askSections, rosterUnknown: false).first { $0.key == "open" }?.count == 1, "Open counts tasks only")
check(Tasks.sections(askRead, project: "p1").first?.asking.map(\.who) == ["max"], "a project picked keeps only questions about it")
check(Tasks.sections(Board.TasksRead(tasks: [], rosterUnknown: false, asking: [askRead.asking[1]]), project: nil).first?.group.key == "decision", "a question alone still draws the group")
check(Tasks.keepingPlaces(askSections, with: Board.TasksRead(tasks: askRead.tasks, rosterUnknown: false), project: nil).first?.asking == [], "a live update takes the fresh questions (an answered one goes)")
// Review 1: a live update keeps rows in place, so the questions follow the rows it kept.
let maxAsks = Board.Asking(who: "max", projectId: "p1", projectName: "Launch", projectPath: [], waitingSince: nil)
let carriedT = row(9, "decision") { $0.waitingOn = [.init(who: "max", reason: "question")] }
let drawnTwice = Tasks.sections(Board.TasksRead(tasks: [carriedT], rosterUnknown: false), project: nil)
let closedT = row(9, "closed")
let liveTwice = Tasks.keepingPlaces(drawnTwice, with: Board.TasksRead(tasks: [closedT], rosterUnknown: false, asking: [maxAsks]), project: nil)
check(liveTwice.first { $0.group.key == "decision" }?.asking.map(\.who) == ["max"], "review 2: a task closed in place no longer shows the question, so the question is listed (never lost)")
check(Tasks.sections(Board.TasksRead(tasks: [closedT], rosterUnknown: false, asking: [maxAsks]), project: nil).first { $0.group.key == "decision" }?.asking.map(\.who) == ["max"], "laid out again, the same")
let workingTB = row(9, "working")
let carriesA = row(9, "working") { $0.waitingOn = [.init(who: "max", reason: "question")] }
let maxAsksB = Board.Asking(who: "max", projectId: "p2", projectName: "Other", projectPath: [], waitingSince: nil)
let drawnB = Tasks.sections(Board.TasksRead(tasks: [workingTB], rosterUnknown: false, asking: [maxAsksB]), project: nil)
check(Tasks.keepingPlaces(drawnB, with: Board.TasksRead(tasks: [carriesA], rosterUnknown: false), project: nil).first { $0.group.key == "decision" }?.asking ?? [] == [], "review 2: a row carrying the agent's question about ANOTHER project does not keep this one")
let workingT = row(9, "working")
let drawnLost = Tasks.sections(Board.TasksRead(tasks: [workingT], rosterUnknown: false, asking: [maxAsks]), project: nil)
let nowCarried = row(9, "decision") { $0.waitingOn = [.init(who: "max", reason: "question")] }
let liveLost = Tasks.keepingPlaces(drawnLost, with: Board.TasksRead(tasks: [nowCarried], rosterUnknown: false), project: nil)
check(liveLost.first { $0.group.key == "decision" }?.asking.map(\.who) == ["max"], "a question a row kept in another group has taken over stays listed until the lay-out")
let nameOf = { (s: String) -> String in s == "max" ? "Max" : s == "zoe" ? "Zoe" : s }
check(Tasks.askTitle(askRead.asking[0], name: nameOf) == "Max asks about Book A \u{203A} Launch", "named with the project's chain")
check(Tasks.askTitle(askRead.asking[1], name: nameOf) == "Zoe asks you something", "no project: asks you something")
check(Tasks.askWait(askRead.asking[0], now: now) == "Waiting for your answer for 3 minutes.", "the wait in the board's words")
check(Tasks.askWait(askRead.asking[1], now: now) == "", "no known start: no wait line")
// kosmos#7918 (tskAskRow, #7916): a held question says so, with no age; only a JSON true counts.
let heldAskRead = Board.parseTasks(Data((#"{"tasks":[],"askingWithoutTask":[{"who":"max","waitingSince":""# + iso(180) + #"","held":true},{"who":"ada","waitingSince":""# + iso(180) + #"","held":1},{"who":"zoe","waitingSince":""# + iso(180) + #""}]}"#).utf8))!
check(heldAskRead.asking.map(\.held) == [true, false, false], "held is read only from a JSON true: \(heldAskRead.asking.map(\.held))")
check(Tasks.askWait(heldAskRead.asking[0], now: now) == "Held until you are back.", "a held question: no age, and it says so")
check(Tasks.askWait(heldAskRead.asking[2], now: now) == "Waiting for your answer for 3 minutes.", "control: an unheld one keeps its wait")
let heldNoStart = Board.parseTasks(Data(#"{"tasks":[],"askingWithoutTask":[{"who":"max","held":true},{"who":"zoe"}]}"#.utf8))!
check(Tasks.askWait(heldNoStart.asking[0], now: now) == "Held until you are back.", "held with no known start still says held (as tskAskRow)")
check(Tasks.askWait(heldNoStart.asking[1], now: now) == "", "control: unheld with no start has no line")
check(page.contains("' asks you something'") && page.contains("' asks about '") && page.contains("'Waiting for your answer for '"), "premise: the board's tskAskRow says the same words")

section("#8137: who has finished and who has not")
let nm: (String) -> String = { ["rex": "Rex", "amy": "Amy"][$0] ?? $0 }
check(Tasks.whoLeftWords(finished: ["rex"], left: ["amy"], name: nm) == "Reported finished: Rex. Still to finish: Amy.", "one of each, by display name")
check(Tasks.whoLeftWords(finished: [], left: ["rex", "amy"], name: nm) == "Still to finish: Rex, Amy.", "nobody has finished")
check(Tasks.whoLeftWords(finished: ["rex", "amy"], left: [], name: nm) == "Reported finished: Rex, Amy.", "everyone has finished")
check(Tasks.whoLeftWords(finished: [], left: [], name: nm) == "", "one agent: nothing")
let parsedWho = Tasks.whoIsLeft(["whoIsLeft": ["finished": ["rex"], "left": ["amy"]]])
check(parsedWho.finished == ["rex"] && parsedWho.left == ["amy"], "read from the board's field")
check(Tasks.whoIsLeft([:]).left.isEmpty, "control: an older board, or one agent, sends no field")
let rowJSON = #"{"tasks":[{"projectId":"p1","projectName":"Launch","number":7,"sentence":"Two agents","state":"working","whoIsLeft":{"finished":["rex"],"left":["amy"]}},{"projectId":"p1","projectName":"Launch","number":8,"sentence":"One agent","state":"working"}]}"#
let readWho = Board.parseTasks(Data(rowJSON.utf8))
check(readWho?.tasks.first?.whoFinished == ["rex"] && readWho?.tasks.first?.whoLeft == ["amy"], "a real read fills the row")
check(readWho?.tasks.last?.whoLeft == [], "control: the one-agent row has none")
var rowWho = row(7, "working")
rowWho.whoFinished = ["rex"]; rowWho.whoLeft = ["amy"]
check(Tasks.whoLeftLine(rowWho, name: nm) == "Reported finished: Rex. Still to finish: Amy.", "the row's own line")
let closedWho = row(7, "closed") { $0.whoFinished = ["rex"]; $0.whoLeft = ["amy"] }
check(Tasks.whoLeftLine(closedWho, name: nm) == "", "control: a closed row has none")
check(repoText("ios/Kosmos/TasksView.swift").contains("Tasks.whoLeftLine(t, name: agentName)"), "the row draws it")
check(page.contains("'Reported finished: '") && page.contains("'Still to finish: '"), "the words are the board's (tkWhoLeftWords)")

section("#9945: a built task with new input since the mark says so on its own line")
let inputRow = row(11, "built") { $0.builtAt = iso(7200); $0.builtBy = "rex"; $0.builtNote = "the list is in the project folder"; $0.builtInputAt = iso(600) }
check(Tasks.newInputLine(inputRow, now: now) == "New input 10 minutes ago.", "the fact and when, the web row's words")
check(Tasks.newInputLine(row(11, "built") { $0.builtAt = iso(7200); $0.builtBy = "rex" }, now: now) == "", "control: a built row with no new input has no line")
check(Tasks.builtLine(inputRow, now: now, name: nm) == "Marked built by Rex 2 hours ago: the list is in the project folder", "the built line is as before: the sentence is not in the line the row cuts")
check(!Tasks.rowLine(inputRow, now: now, name: nm).contains("New input"), "nor anywhere in the two-line text")
check(Tasks.newInputLine(row(11, "built") { $0.builtAt = iso(7200); $0.builtInputAt = iso(-600) }, now: now) == "New input.", "a time ahead of this device's clock: no stray space, no ago")
check(Tasks.newInputLine(row(11, "built") { $0.builtAt = iso(7200); $0.builtInputAt = "soon" }, now: now) == "", "a time that is no date says nothing")
check(Tasks.newInputLine(row(11, "closed") { $0.builtAt = iso(7200); $0.builtInputAt = iso(600) }, now: now) == "", "a closed row has none")
check(Tasks.newInputLine(row(11, "working") { $0.builtInputAt = iso(600) }, now: now) == "", "a row with no mark has none")
check(Tasks.newInputLine(row(11, "decision") { $0.builtAt = iso(7200); $0.builtInputAt = iso(600) }, now: now) == "New input 10 minutes ago.", "a marked row in another group says it too, as the web row")
let inputJSON = #"{"tasks":[{"projectId":"p1","projectName":"Launch","number":11,"sentence":"Price list","state":"built","builtAt":""# + iso(7200) + #"","builtBy":"rex","builtInputAt":""# + iso(600) + #""},{"projectId":"p1","projectName":"Launch","number":12,"sentence":"Idle","state":"built","builtAt":""# + iso(7200) + #"","builtBy":"rex"},{"projectId":"p1","projectName":"Launch","number":13,"sentence":"Empty","state":"built","builtAt":""# + iso(7200) + #"","builtInputAt":""}]}"#
let readInput = Board.parseTasks(Data(inputJSON.utf8))
check(readInput?.tasks.count == 3, "premise: three rows read")
check(readInput?.tasks.first?.builtInputAt == iso(600), "a real read fills the row from the board's builtInputAt")
check(readInput?.tasks[1].builtInputAt == nil && readInput?.tasks[2].builtInputAt == nil, "control: no field, or an empty one, is none")
check(readInput.map { Tasks.newInputLine($0.tasks[0], now: now) } == "New input 10 minutes ago." && readInput.map { Tasks.newInputLine($0.tasks[1], now: now) } == "", "from the read to the line: lit and idle differ")
let tasksView = repoText("ios/Kosmos/TasksView.swift")
check(tasksView.contains("Tasks.newInputLine(t, now: Date())") && tasksView.contains("Text(newInput).font(.footnote.weight(.semibold)).foregroundColor(Palette.primary)"), "the row draws it, in the title's ink and weight")
check(tasksView.contains("Tasks.spokenLines([line, whoLeft, newInput])") && tasksView.contains("Tasks.spoken(t, line: said, projectShown: projectShown)"), "and VoiceOver reads it after the row's other lines")
let saidLit = Tasks.spokenLines([Tasks.rowLine(inputRow, now: now, name: nm), "", Tasks.newInputLine(inputRow, now: now)])
check(Tasks.spoken(inputRow, line: saidLit, projectShown: false) == "Task 11. Marked built by Rex 2 hours ago: the list is in the project folder. New input 10 minutes ago.", "spoken: the note ends its sentence before New input (review 1)")
check(Tasks.spokenLines(["Done.", "Still to finish: Amy.", "New input."]) == "Done.\nStill to finish: Amy.\nNew input.", "a line that ends its own sentence gets no second stop")
check(Tasks.spokenLines(["see the folder (the list is there.)", "New input."]) == "see the folder (the list is there.)\nNew input." && Tasks.spokenLines(["she said \u{201C}done.\u{201D}", "x"]) == "she said \u{201C}done.\u{201D}\nx", "review 2: a stop inside a closing bracket or quote is a stop")
check(Tasks.spokenLines(["see (the folder)", "New input."]) == "see (the folder).\nNew input.", "control: a bracket with no stop inside still gets one")
check(Tasks.spoken(rowWho, line: Tasks.spokenLines(["Marked built by Rex: the note", Tasks.whoLeftLine(rowWho, name: nm), ""]), projectShown: false) == "Task 7. Marked built by Rex: the note. Reported finished: Rex. Still to finish: Amy.", "review 3: a row with no new input ends its line before who is left (it ran them together before)")
check(Tasks.spokenLines(["a note", ""]) == "a note" && Tasks.spokenLines(["", ""]) == "", "control: one line alone is as it was, and none is none")
check(page.contains("<span class=\"tsk-newinput\">New input' + (builtInputAgo ? ' ' + esc(builtInputAgo) : '') + '.</span>"), "the words are the board's (tskRow's builtLine)")

print("")
print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed + failed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
