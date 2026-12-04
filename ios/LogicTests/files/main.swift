import Foundation
// Tests for an agent's and a project's Files (kosmos#7679), compiled for macOS with the files run-files.sh lists. It
// prints every case and ends with one verdict line; a missing verdict means the run did not finish.
setvbuf(stdout, nil, _IOLBF, 0)
var passed = 0
var failed = 0
func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() { passed += 1; print("  ok   \(name)") } else { failed += 1; print("  FAIL \(name) (line \(line))") }
}
func section(_ name: String) { print(name) }
let repo = URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? ".")
let boardPage = (try? String(contentsOf: repo.appendingPathComponent("web/index.html"), encoding: .utf8)) ?? ""
check(boardPage.count > 100_000, "premise: the board's page was read")
let mac = URL(string: "https://studio.kosmosplus.com")!

section("the reads")
let top = Board.filesRequest(mac: mac, owner: .agent("cleo"))
check(top?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/cleo/files?limit=10", "the section: the newest ten, as the board's agent panel")
check(top?.value(forHTTPHeaderField: "Accept") == "application/json", "asks for JSON, so a signed-out gate does not answer with its page")
check(Board.filesRequest(mac: mac, owner: .agent("cleo"), dir: "")?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/cleo/files/browse?dir=", "the browser's top folder")
check(Board.filesRequest(mac: mac, owner: .agent("cleo"), dir: "Covers/Spring")?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/cleo/files/browse?dir=Covers%2FSpring", "a folder inside (the slash encoded; the route decodes it)")
// Review 1: a + reaches the server's URLSearchParams as a space unless encoded, so "C++ notes" was asked for as "C   notes".
check(Board.filesRequest(mac: mac, owner: .agent("cleo"), dir: "C++ notes/a&b=c#d")?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/cleo/files/browse?dir=C%2B%2B%20notes%2Fa%26b%3Dc%23d", "a folder name with + & = # stays one name")
check(Board.filesRequest(mac: mac, owner: .agent("cleo"), dir: "../x") == nil && Board.filesRequest(mac: mac, owner: .agent("cleo"), dir: "/etc") == nil
      && Board.filesRequest(mac: mac, owner: .agent("cleo"), dir: "a//b") == nil, "never a folder outside the agent's Files")
check(Board.filesRequest(mac: mac, owner: .agent("../x")) == nil, "never a session that is not one")
check(Board.filesRequest(mac: mac, owner: .project("p1"))?.url?.absoluteString == "https://studio.kosmosplus.com/api/project/p1/documents?limit=500", "a project's whole list, as the board's Documents view")
check(boardPage.contains("'/documents?limit=500'") && boardPage.contains("const AGENT_FILES_SHOWN = 10;"), "the board still reads these")

section("opening one")
check(Board.filesDownloadPath(owner: .agent("cleo"), name: "Spring proof.pdf") == "/api/agent/cleo/files/download?name=Spring%20proof%2Epdf", "an agent's file, the board's download route")
check(Board.filesDownloadPath(owner: .project("p1"), name: "Covers/a&b=c+d#e?.txt") == "/api/project/p1/file-download?name=Covers%2Fa%26b%3Dc%2Bd%23e%3F%2Etxt", "a project's, every separator inside the one name")
check(Board.filesDownloadPath(owner: .agent("cleo"), name: "../x") == nil && Board.filesDownloadPath(owner: .agent("cleo"), name: "") == nil, "never a name outside the Files")
let dots = Board.ListedFile(name: "notes..txt", size: 3, modified: nil, changedBy: nil)
let att = Board.filesAttachment(owner: .agent("cleo"), file: dots, id: "u1")
check(att?.url == "/api/agent/cleo/files/download?name=notes%2E%2Etxt" && att.map { Board.isBoardPath($0.url) } == true, "a name with two dots still opens (isBoardPath refuses a bare ..)")
let inSub = Board.ListedFile(name: "Covers/front.png", size: 1, modified: nil, changedBy: nil)
check(Board.filesAttachment(owner: .project("p1"), file: inSub, id: "u2")?.name == "front.png", "saved for Quick Look under its own name, never its path")
check(Board.filesAttachment(owner: .agent("cleo"), file: inSub, id: "u3")?.id == "u3", "the id given names its own folder (closed() removes it)")

section("the answers")
func page(_ s: String, _ status: Int = 200) -> Board.FilesRead { Board.filesResult(status: status, body: Data(s.utf8)) }
let browse = page(#"{"ok":true,"dir":"Covers","dirs":[{"name":"Covers/Old","modified":"2026-10-30T10:00:00.000Z"}],"files":[{"name":"Covers/front.png","size":2048,"modified":"2026-10-31T09:30:00.123Z","sha256":"ab"}],"stamp":"x"}"#)
if case .page(let p) = browse {
    check(p.dir == "Covers" && p.dirs.map(\.shownName) == ["Old"] && p.files.map(\.shownName) == ["front.png"] && p.files.first?.size == 2048, "a folder: its folders and files, shown by their last part")
    check(p.files.first?.modified != nil, "the board's toISOString time is read")
    check(p.dirs.first?.name == "Covers/Old", "a folder keeps the path it opens")
} else { check(false, "a folder's answer is a page") }
if case .page(let p) = page(#"{"ok":true,"missing":true,"total":0,"files":[],"stamp":"missing","folder":"/x"}"#) {
    check(p.missing && p.files.isEmpty && Board.filesEmpty(owner: .agent("cleo"), dir: p.dir) == "This agent has no files yet.", "no Files folder yet reads as empty, never a failure")
} else { check(false, "a missing folder is a page") }
check(page(#"{"ok":false,"because":"that folder changed while it was being read"}"#, 409) == .refused("That folder changed while it was being read."), "the route's own reason, as a sentence")
check(page(#"{"error":"there is no project by that name"}"#, 404) == .refused("There is no project by that name."), "a project route's error too")
check(page("<html>sign in</html>") == .refused("We cannot read this right now."), "the gate's sign-in page is never an empty folder")
check(page(#"{"ok":true,"total":3}"#) == .refused("We cannot read this right now."), "a 200 with no list is not an empty folder")
check(Board.filesResult(status: 0, body: nil) == .noAnswer, "no answer")
if case .page(let p) = page(#"{"ok":true,"files":[{"name":"../etc/passwd"},{"name":"ok.txt","size":-1},{"name":"/abs"}],"total":3}"#) {
    check(p.files.map(\.name) == ["ok.txt"] && p.files.first?.size == nil, "a row the routes would refuse is not drawn; a negative size is none")
} else { check(false, "rows are read") }

section("the words")
let f = Board.ListedFile(name: "a.pdf", size: 2_411_724, modified: Date(timeIntervalSince1970: 0), changedBy: "Maya")
check(Board.filesMeta(f, date: { _ in "Jan 1" }) == "Jan 1 \u{00B7} 2.3 MB \u{00B7} changed by Maya", "the board's pjDocMeta: date, size, who changed it (kosmos#9847)")
check(Board.filesMeta(Board.ListedFile(name: "b", size: nil, modified: nil, changedBy: "Maya"), date: { _ in "" }) == "changed by Maya", "no stray separator")
do {
    var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "UTC")!
    let us = Locale(identifier: "en_US")
    let day = { (y: Int, m: Int, d: Int) in cal.date(from: DateComponents(year: y, month: m, day: d, hour: 12))! }
    check(Board.fileDay(day(2026, 12, 3), now: day(2026, 12, 4), calendar: cal, locale: us) == "Dec 3", "the board's fileDay: this year, the month as a word and no year (kosmos#9847)")
    check(Board.fileDay(day(2025, 12, 3), now: day(2026, 12, 4), calendar: cal, locale: us) == "Dec 3, 2025", "another year names it")
}
let filesView = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/FilesView.swift"), encoding: .utf8)) ?? ""
check(filesView.contains("Board.filesMeta(file) { Board.fileDay($0) }") && !filesView.contains(".formatted(date: .abbreviated, time: .omitted)"), "the phone's Files row writes its date with fileDay (kosmos#9847)")
check(boardPage.contains("return d.toLocaleDateString(undefined, d.getFullYear() === new Date().getFullYear()") && boardPage.contains("? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' });"), "the board's fileDay still")
check(Board.sizeText(0) == "0 bytes" && Board.sizeText(1) == "1 byte" && Board.sizeText(1023) == "1023 bytes" && Board.sizeText(1536) == "2 KB" && Board.sizeText(1_048_576) == "1.0 MB", "the board's pjSize")
check(Board.filesTooBigToOpen(Board.ListedFile(name: "big.mov", size: 100 * 1024 * 1024 + 1, modified: nil, changedBy: nil))
      && !Board.filesTooBigToOpen(Board.ListedFile(name: "ok.pdf", size: 100 * 1024 * 1024, modified: nil, changedBy: nil))
      && !Board.filesTooBigToOpen(Board.ListedFile(name: "unknown", size: nil, modified: nil, changedBy: nil)), "a file past 100 MB is not fetched (review 2)")
check(boardPage.contains("if (n < 1024) return n + (n === 1 ? ' byte' : ' bytes');") && boardPage.contains("return (day ? day + ' · ' : '') + pjSize(f.size)") && boardPage.contains("return (n / (1024 * 1024)).toFixed(1) + ' MB';") && boardPage.contains("' · changed by ' + last"), "the board's sizes and line still (kosmos#9843: the page names who changed a file last through `last`, with the same words)")
check(Board.filesEmpty(owner: .agent("c"), dir: "x") == "This folder is empty." && Board.filesEmpty(owner: .project("p"), dir: "") == Board.filesProjectEmpty, "the empty lines")
check(boardPage.contains("(dir ? 'This folder is empty.' : 'This agent has no files yet.')"), "the board's agent empty lines still")
check(boardPage.contains("'Nothing here yet. Files you or your agents put in this project\\u2019s folder show up here.'"), "the board's project empty line still")
check(boardPage.contains("'That file did not open.'"), "the board's could-not-open line still")
let full = Board.FilesPage(dir: "", dirs: [], files: [dots], missing: false, truncated: false, total: 1)
check(Board.filesMore(full, owner: .agent("c")) == nil, "a whole list says nothing more")
let cut = Board.FilesPage(dir: "", dirs: [], files: [dots, inSub], missing: false, truncated: true, total: 900)
check(Board.filesMore(cut, owner: .agent("c")) == "Showing 2, and the order covers only these. The rest are in Files on your computer.", "a list the route cut short says so (review 1)")
check(Board.filesMore(cut, owner: .project("p")) == "Showing 2, and the order covers only these. The rest are in the project\u{2019}s folder on your computer.", "a project's says the project's folder (review 3)")
check(Board.filesTooBig(.project("p")) == "This file is too big to open on the phone. It is in the project\u{2019}s folder on your computer.", "too big, by owner")
section("the agent page's section (the board's paintAgentFiles, #3757 and #3994)")
func sec(_ s: String, _ st: Int = 200) -> Board.FilesSectionState { Board.filesSection(status: st, body: Data(s.utf8)) }
check(sec(#"{"ok":true,"missing":true,"total":0,"files":[]}"#) == .hidden && sec(#"{"ok":true,"total":0,"files":[]}"#) == .hidden, "no files, no section")
check(sec(#"{"ok":false,"because":"no agent by that name"}"#, 404) == .message(Board.filesAgentNoFolder), "a 404 says the agent has no folder of its own (review 1: as the board's Files screen does, not \"no files yet\")")
check(boardPage.contains("'This agent has no folder of its own on ' + (typeof thisMachine") && boardPage.contains("', so there is no Files list.'"), "the board still says the no-folder line in these two halves")
check(Board.filesAgentNoFolder.hasPrefix("This agent has no folder of its own on ") && Board.filesAgentNoFolder.hasSuffix(", so there is no Files list."), "the phone's line is the board's, with your computer for its machine")
let rowsBefore: Board.FilesSectionState = .rows([Board.ListedFile(name: "a.txt", size: 1, modified: nil, changedBy: nil)])
check(Board.filesSectionAfter(rowsBefore, .noAnswer, loaded: false) == rowsBefore, "review 2: a refresh with no answer keeps the rows it had")
check(Board.filesSectionAfter(rowsBefore, .message(Board.filesAgentNoFolder), loaded: false) == .message(Board.filesAgentNoFolder), "a refusal replaces them")
check(Board.filesSectionAfter(rowsBefore, .hidden, loaded: false) == .hidden, "an answer with no files replaces them")
check(Board.filesSectionAfter(.hidden, .noAnswer, loaded: false) == .noAnswer, "with no rows yet, no answer says so"); check(Board.filesSectionAfter(rowsBefore, .message(Board.filesAgentUnread), loaded: false) == .message(Board.filesAgentUnread), "a message state replaces them (only the agent page's 404 makes one)")
check(sec(#"{"ok":false,"because":"its Files is a link, so it is not listed","files":[]}"#) == .forNow("Its Files is a link, so it is not listed."), "a refusal says the route's reason")
check(sec(#"{"ok":false,"because":""}"#) == .forNow("We could not read this agent\u{2019}s files just now."), "an empty reason falls back to the board's line (review 5)")
check(Board.filesSection(status: 0, body: nil) == .noAnswer && sec("<html>sign in</html>") == .forNow("We could not read this agent\u{2019}s files just now."), "no answer is its own state (review 3); the gate's page is a refusal in the board's line")
if case .rows(let r) = sec(#"{"ok":true,"total":1,"files":[{"name":"a.pdf","size":1}]}"#) { check(r.map(\.name) == ["a.pdf"], "a file: the rows") } else { check(false, "a file: the rows") }
check(boardPage.contains("if ((ok && !files.length) || status === 404) {") && boardPage.contains("'We could not read this agent\u{2019}s files just now.'")
      && boardPage.contains(">View All</button>") && Board.filesAll == "View All", "the board's SIDEBAR section rule (it hides on a 404; the phone's segment follows the Files screen, paintAgentFilesAll, instead) and words still")
check(boardPage.contains("(PJ_DOCS_TOTAL === 1 ? ' file' : ' files')"), "the board's project file count still")
let crumbs = Board.filesCrumbs("Covers/Spring")
check(crumbs.map(\.name) == ["Files", "Covers", "Spring"] && crumbs.map(\.path) == ["", "Covers", "Covers/Spring"], "breadcrumbs from Files down")

// kosmos#7840: a 401 or 403 is the phone not being let in, said in one sentence on every screen, never the gate's words.
check(Board.filesResult(status: 403, body: Data(#"{"error":"this board belongs to the account that started it; open it with `kosmos open`"}"#.utf8)) == .refused(Board.phoneShutOut), "a 403 is not the gate's words")
check(Board.filesSection(status: 401, body: Data("{}".utf8)) == .forNow(Board.phoneShutOut), "the agent page's Files section says the same on a 401")
check(Board.filesKeepsShown(Board.filesResult(status: 403, body: Data("{}".utf8))), "a shut-out keeps the Files list shown")
check(Board.filesKeepsShown(.noAnswer), "CONTROL: no answer keeps it, as before")
check(!Board.filesKeepsShown(Board.filesResult(status: 200, body: Data(#"{"ok":true,"files":[]}"#.utf8))), "CONTROL: a new list, even an empty one, replaces it")
check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 401, body: Data("{}".utf8)), loaded: false) == rowsBefore, "the agent page keeps its Files rows on a shut-out")

check(Board.filesSectionAfter(.hidden, .forNow(Board.phoneShutOut), loaded: false) == .forNow(Board.phoneShutOut), "CONTROL: with no rows yet, a shut-out says so")
// kosmos#7842: only a list replaces a shown list (the engine's refusals mix lasting and passing reasons).
let busy = Data(#"{"error":"the board is busy"}"#.utf8)
for st in [500, 502, 503, 408, 429, 400] {
    check(Board.filesKeepsShown(Board.filesResult(status: st, body: busy)), "the Files screen keeps its list on a \(st)")
    check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: st, body: busy), loaded: false) == rowsBefore, "the agent page keeps its Files rows on a \(st)")
}
check(Board.filesSectionAfter(.hidden, Board.filesSection(status: 503, body: busy), loaded: false) == .forNow("The board is busy."), "CONTROL: with no rows yet, a 503 says the board's words")
// Review 3: the engine's passing refusal arrives as a 200 (the flat list), a 409 (browse at the top) or a 404 (below it).
let racing = Data(#"{"ok":false,"because":"that folder changed while it was being read"}"#.utf8)
for st in [200, 404, 409] { check(Board.filesKeepsShown(Board.filesResult(status: st, body: racing)), "the Files screen keeps its list on a \(st) refusal") }
for st in [200, 409] { check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: st, body: racing), loaded: false) == rowsBefore, "the agent page keeps its rows on a \(st) refusal") }
check(Board.filesSectionAfter(.hidden, Board.filesSection(status: 200, body: racing), loaded: false) == .forNow("That folder changed while it was being read."), "CONTROL: with no rows yet, the refusal says the board's words")
check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 404, body: racing), loaded: false) == .message(Board.filesAgentNoFolder), "CONTROL: the agent page's 404 (no folder of its own) replaces the rows")
check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 200, body: Data(#"{"ok":true,"total":0,"files":[]}"#.utf8)), loaded: false) == .hidden, "CONTROL: a new empty list replaces the rows")
// Review 2: a 200 the phone cannot read keeps the list on both screens.
for body in [Data("<html>proxy</html>".utf8), Data(#"{"ok":true}"#.utf8)] {
    check(Board.filesKeepsShown(Board.filesResult(status: 200, body: body)), "the Files screen keeps its list on an unreadable 200")
    check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 200, body: body), loaded: false) == rowsBefore, "the agent page keeps its rows on an unreadable 200")
}
check(Board.filesSectionAfter(.hidden, Board.filesSection(status: 200, body: Data("<html>proxy</html>".utf8)), loaded: false) == .forNow(Board.filesAgentUnread), "CONTROL: with no rows yet, an unreadable 200 says the phone cannot read it")
// Review 5: a 404 that can only mean the owner is gone replaces the Files screen's list; below the top it keeps it.
let noAgentBody = Data(#"{"ok":false,"because":"there is no agent by that name on this computer"}"#.utf8)
let noAgent = Board.filesResult(status: 404, body: noAgentBody)
check(!Board.filesScreenKeepsShown(noAgent, status: 404, body: noAgentBody, owner: .agent("pete"), dir: ""), "the top of an agent's Files: a 404 (no agent) replaces the list")
check(Board.filesScreenKeepsShown(Board.filesResult(status: 404, body: racing), status: 404, body: racing, owner: .agent("pete"), dir: "sub"), "CONTROL: below the top, a 404 refusal keeps it")
check(!Board.filesScreenKeepsShown(Board.filesResult(status: 404, body: Data(#"{"error":"there is no project by that name"}"#.utf8)), status: 404, body: Data(#"{"error":"there is no project by that name"}"#.utf8), owner: .project("p1"), dir: ""), "a project's 404 (no project) replaces the list")
check(Board.filesScreenKeepsShown(Board.filesResult(status: 200, body: racing), status: 200, body: racing, owner: .project("p1"), dir: ""), "CONTROL: a project's 200 refusal keeps it")
check(Board.filesScreenKeepsShown(Board.filesResult(status: 409, body: racing), status: 409, body: racing, owner: .agent("pete"), dir: ""), "CONTROL: the top's 409 refusal keeps it")
check(Board.filesScreenKeepsShown(Board.filesResult(status: 404, body: Data("<html>not found</html>".utf8)), status: 404, body: Data("<html>not found</html>".utf8), owner: .project("p1"), dir: ""), "review 6: a 404 page with no words of its own (a proxy) keeps the list")
// Review 7: the agent page applies the same words test to its 404, and an empty list it showed is a list too.
check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 404, body: Data("<html>not found</html>".utf8)), loaded: false) == rowsBefore, "the agent page keeps its rows on a 404 page with no words")
check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 404, body: noAgentBody), loaded: false) == .message(Board.filesAgentNoFolder), "CONTROL: a worded 404 (no agent) replaces them")
check(Board.filesSectionAfter(.hidden, Board.filesSection(status: 200, body: racing), loaded: true) == .hidden, "an empty list shown keeps through a passing refusal")
check(Board.filesSectionAfter(.hidden, Board.filesSection(status: 200, body: racing), loaded: false) == .forNow("That folder changed while it was being read."), "CONTROL: before any list, the refusal is said")
check(Board.filesSectionAfter(.hidden, Board.filesSection(status: 404, body: noAgentBody), loaded: true) == .message(Board.filesAgentNoFolder), "CONTROL: an empty list shown is replaced by the agent being gone")
// kosmos#7850: the board marks every listing refusal passing or lasting; a lasting one replaces a list shown, a passing one
// keeps it, and one with no mark (an older board) keeps it as before.
let lasting = Data(#"{"ok":false,"because":"that folder is not there any more, or it was moved","passing":false}"#.utf8)
let passingOne = Data(#"{"ok":false,"because":"that folder changed while it was being read","passing":true}"#.utf8)
let unmarked = Data(#"{"ok":false,"because":"that folder is not there any more, or it was moved"}"#.utf8)
check(Board.filesLastingRefusal(status: 200, body: lasting), "a refusal marked passing:false is lasting")
check(!Board.filesLastingRefusal(status: 200, body: passingOne), "CONTROL: one marked passing:true is not")
check(!Board.filesLastingRefusal(status: 200, body: unmarked), "CONTROL: one with no mark (an older board) is not")
check(!Board.filesLastingRefusal(status: 200, body: Data(#"{"ok":true,"files":[],"passing":false}"#.utf8)), "CONTROL: a list is never a refusal")
check(!Board.filesLastingRefusal(status: 0, body: nil), "CONTROL: no answer is not")
for (st, dir) in [(200, ""), (409, ""), (404, "sub")] {
    check(!Board.filesScreenKeepsShown(Board.filesResult(status: st, body: lasting), status: st, body: lasting, owner: .agent("pete"), dir: dir), "the Files screen: a lasting \(st) replaces the list")
    check(Board.filesScreenKeepsShown(Board.filesResult(status: st, body: passingOne), status: st, body: passingOne, owner: .agent("pete"), dir: dir), "the Files screen: a passing \(st) keeps it")
    check(Board.filesScreenKeepsShown(Board.filesResult(status: st, body: unmarked), status: st, body: unmarked, owner: .agent("pete"), dir: dir), "the Files screen: an unmarked \(st) (an older board) keeps it, as before")
}
check(!Board.filesScreenKeepsShown(Board.filesResult(status: 200, body: lasting), status: 200, body: lasting, owner: .project("p1"), dir: ""), "a project's documents: a lasting refusal replaces the list")
check(Board.filesSection(status: 200, body: lasting) == .message("That folder is not there any more, or it was moved."), "the agent page: a lasting refusal is a message")
check(Board.filesSection(status: 200, body: unmarked) == .forNow("That folder is not there any more, or it was moved."), "CONTROL: an unmarked one stays forNow")
check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 200, body: lasting), loaded: true) == .message("That folder is not there any more, or it was moved."), "the agent page: a lasting refusal replaces its rows")
check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 200, body: passingOne), loaded: true) == rowsBefore, "the agent page: a passing refusal keeps its rows")
check(Board.filesSectionAfter(rowsBefore, Board.filesSection(status: 200, body: unmarked), loaded: true) == rowsBefore, "the agent page: an older board's refusal keeps its rows, as before")
section("the order (kosmos#8632)")
func projectsByNameSource() -> String { (try? String(contentsOf: repo.appendingPathComponent("engine/projects.js"), encoding: .utf8)) ?? "" }
check(Board.FilesSort.allCases.map(Board.filesSortLabel) == ["Newest first", "Oldest first", "A to Z", "Z to A"], "the four orders, the board's words")
check(Board.filesSortDefault == .newest && Board.filesSort(saved: "") == .newest && Board.filesSort(saved: "nonsense") == .newest, "Newest first by default, and for a saved value this build does not know")
check(Board.filesSort(saved: "za") == .za, "a saved order is kept")
check(Board.filesSortKey(.agent("a")) == Board.filesSortKey(.agent("b")) && Board.filesSortKey(.agent("a")) != Board.filesSortKey(.project("p")), "remembered per screen: every agent's Files share one, a project's Files its own")
check(projectsByNameSource().contains("localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })"), "premise: the server's byName is still the rule mirrored here")
// Measured 11-17 with Node v26 (en-US): these 29 names through the server's byName (engine/projects.js), in this order.
let byNameInput = ["file10.txt","File2.txt","file1.txt","Été notes.md","ete Notes.md","_draft.md","-dash.md","zeta.pdf","Zeta 2.pdf","Zeta 10.pdf","a b.txt","a_b.txt","a-b.txt","a.b.txt","ab.txt","Ångström.txt","angle.txt","2026-11-17 report.pdf","2026-11-9 report.pdf","résumé.docx","resume.docx","Resume.docx","x (1).png","x (10).png","x (2).png","émoji 😀.txt","Covers/front.png","Covers 2/a.png","covers/b.png"]
let byNameNode = ["_draft.md","-dash.md","2026-11-9 report.pdf","2026-11-17 report.pdf","a b.txt","a_b.txt","a-b.txt","a.b.txt","ab.txt","angle.txt","Ångström.txt","Covers 2/a.png","covers/b.png","Covers/front.png","émoji 😀.txt","Été notes.md","ete Notes.md","file1.txt","File2.txt","file10.txt","résumé.docx","resume.docx","Resume.docx","x (1).png","x (2).png","x (10).png","Zeta 2.pdf","Zeta 10.pdf","zeta.pdf"]
func lf(_ n: String, _ secondsAgo: Double? = nil) -> Board.ListedFile {
    Board.ListedFile(name: n, size: 1, modified: secondsAgo.map { Date(timeIntervalSince1970: 1_800_000_000 - $0) }, changedBy: nil)
}
func names(_ fs: [Board.ListedFile], _ s: Board.FilesSort) -> [String] { Board.filesOrdered(fs, by: s, name: \.name, modified: \.modified).map(\.name) }
check(names(byNameInput.map { lf($0) }, .az) == byNameNode, "A to Z is the server's byName: case and accents ignored, numbers in number order, ties kept as they came")
check(names(byNameNode.reversed().map { lf($0) }, .az) != byNameNode, "CONTROL: a tie (Été notes / ete Notes) arriving the other way round stays the other way round, so the check above can fail")
check(names(byNameInput.map { lf($0) }, .za).first == "zeta.pdf" && names(byNameInput.map { lf($0) }, .za).last == "_draft.md", "Z to A turns it around")
check(names(byNameInput.map { lf($0) }, .za).filter { ["résumé.docx", "resume.docx", "Resume.docx"].contains($0) } == ["résumé.docx", "resume.docx", "Resume.docx"], "Z to A keeps a tie by name in the order it came")
// Review 3: leading zeros and dotted versions, measured the same way (x1, x01 and x001 are equal to byName, so they keep
// the order they came in).
let zerosNode = ["0.txt","00.txt","a01b.txt","a1b.txt","v1.2.9.zip","v1.2.10.zip","x1.txt","x01.txt","x001.txt","x2.txt","x02.txt","x10.txt","x010.txt"]
check(names(["x1.txt","x01.txt","x001.txt","x10.txt","x010.txt","x2.txt","x02.txt","v1.2.10.zip","v1.2.9.zip","0.txt","00.txt","a01b.txt","a1b.txt"].map { lf($0) }, .az) == zerosNode,
      "A to Z with leading zeros and versions is the server's too")
let timed = [lf("b old.txt", 86_400), lf("a new.txt", 60), lf("c none.txt"), lf("d mid.txt", 3600), lf("e mid.txt", 3600)]
check(names(timed, .newest) == ["a new.txt", "d mid.txt", "e mid.txt", "b old.txt", "c none.txt"], "Newest first: a file saved a minute ago on top; the same time by name; no time last")
check(names(timed, .oldest) == ["b old.txt", "d mid.txt", "e mid.txt", "a new.txt", "c none.txt"], "Oldest first: the other way; the same time still by name; no time still last")
check(names(timed, .az) == ["a new.txt", "b old.txt", "c none.txt", "d mid.txt", "e mid.txt"], "CONTROL: A to Z ignores the times")
// The agent browse answer, as the route sends it (A to Z), read and put in each order: folders stay above files.
let twoGroups = page(#"{"ok":true,"dir":"","dirs":[{"name":"Archive","modified":"2026-01-01T00:00:00.000Z"},{"name":"Covers","modified":"2026-11-16T00:00:00.000Z"}],"files":[{"name":"alpha.txt","size":1,"modified":"2026-11-01T00:00:00.000Z"},{"name":"report.pdf","size":1,"modified":"2026-11-17T15:30:00.000Z"},{"name":"zed.md","size":1,"modified":"2026-10-01T00:00:00.000Z"}],"stamp":"s"}"#)
if case .page(let p) = twoGroups {
    check(p.dirs.map { $0.modified != nil } == [true, true], "a folder's time is read from the browse answer")
    let newest = Board.filesSorted(p, by: .newest), oldest = Board.filesSorted(p, by: .oldest), az = Board.filesSorted(p, by: .az), za = Board.filesSorted(p, by: .za)
    check(newest.dirs.map(\.name) == ["Covers", "Archive"] && newest.files.map(\.name) == ["report.pdf", "alpha.txt", "zed.md"], "Newest first: the newest file on top of the files, folders above in their own newest-first order")
    check(oldest.dirs.map(\.name) == ["Archive", "Covers"] && oldest.files.map(\.name) == ["zed.md", "alpha.txt", "report.pdf"], "Oldest first")
    check(az.dirs == p.dirs && az.files == p.files, "CONTROL: A to Z is exactly the order the agent's list arrives in today")
    check(za.dirs.map(\.name) == ["Covers", "Archive"] && za.files.map(\.name) == ["zed.md", "report.pdf", "alpha.txt"], "Z to A")
    check(newest.total == p.total && newest.truncated == p.truncated && newest.dir == p.dir, "sorting changes only the order")
} else { check(false, "the browse answer is a page") }

print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed + failed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
