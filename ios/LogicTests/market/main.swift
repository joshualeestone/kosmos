import Foundation
// Tests for the marketplace (kosmos#11471), compiled for macOS with the app files run-market.sh lists. It prints every
// case and ends with one verdict line; a missing verdict means the run did not finish.
setvbuf(stdout, nil, _IOLBF, 0)
var passed = 0
var failed = 0
func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() { passed += 1; print("  ok   \(name)") } else { failed += 1; print("  FAIL \(name) (line \(line))") }
}
func section(_ name: String) { print(name) }
let repo = URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? FileManager.default.currentDirectoryPath)
let M = Market.self
let mac = URL(string: "https://studio.kosmosplus.com/")!

section("an import's fields are dropped (kosmos#11584)")
do {
    var d = NewAgent.Draft()
    d.kind = .single; d.roleKey = "own"; d.name = "Ledger"; d.label = "Bookkeeper"; d.ownWords = "Reconcile."; d.jobWords = "x"
    d.ownFull = true; d.model = "opus"; d.maxHelpers = 5; d.capMillions = 7; d.reportsTo = "Ada"
    NewAgent.dropImported(&d)
    check(d.name.isEmpty && d.label.isEmpty && d.ownWords.isEmpty && d.jobWords.isEmpty, "the file's name, title and words are gone")
    check(!d.ownFull && d.roleKey == nil, "Describe it yourself is no longer picked")
    check(d.model == "opus" && d.maxHelpers == 5 && d.capMillions == 7, "the person's model, helpers and cap stay")
    check(d.kind == .single && d.reportsTo == "Ada", "the kind and who it reports to stay")
}

section("an import's provider gives back the person's own (kosmos#11584)")
do {
    typealias P = NewAgentPicker.Provider
    let others = P.allCases.filter { $0 != .anthropic }
    let a = others.first ?? .anthropic, b = others.dropFirst().first ?? a
    var pick = NewAgentPicker.ImportPick(); var p: P = .anthropic; var t = false
    pick.imported(a, provider: &p, touched: &t)
    check(p == a && t && pick.fromFile, "a file's provider is set, as the file's")
    check(pick.left(provider: &p, touched: &t) && p == .anthropic && !t, "leaving gives back the untouched default")

    pick = .init(); p = b; t = true
    pick.imported(a, provider: &p, touched: &t)
    pick.left(provider: &p, touched: &t)
    check(p == b && t, "a hand pick made before the import comes back")

    pick = .init(); p = .anthropic; t = false
    pick.imported(a, provider: &p, touched: &t)
    p = b; t = true; pick.handPicked()
    check(!pick.left(provider: &p, touched: &t) && p == b && t, "a hand pick made after the import stays")

    pick = .init(); p = b; t = true
    pick.imported(a, provider: &p, touched: &t)
    pick.imported(nil, provider: &p, touched: &t)
    check(p == b && t && !pick.fromFile, "a second file with no provider does not keep the first file's")

    pick = .init(); p = .anthropic; t = false
    pick.imported(a, provider: &p, touched: &t)
    pick.imported(b, provider: &p, touched: &t)
    pick.left(provider: &p, touched: &t)
    check(p == .anthropic && !t, "two files in a row: leaving gives back what was there before the first")

    pick = .init(); p = .anthropic; t = false
    pick.imported(nil, provider: &p, touched: &t)
    check(!pick.left(provider: &p, touched: &t) && p == .anthropic && !t, "a file with no provider changes nothing")
}

section("the switch")
check(M.parseSetting(Data(#"{"on":true,"ok":true}"#.utf8)), "on is JSON true")
check(!M.parseSetting(Data(#"{"on":false}"#.utf8)), "off")
check(!M.parseSetting(Data(#"{"on":1}"#.utf8)), "a number 1 is not on")
check(!M.parseSetting(Data("not json".utf8)), "an unreadable answer is off")
check(M.settingRequest(mac: mac).url?.absoluteString == "https://studio.kosmosplus.com/api/marketplace-setting", "GET /api/marketplace-setting")
check(M.layoutRequest(mac: mac).url?.absoluteString == "https://studio.kosmosplus.com/api/market/layout", "GET /api/market/layout")
check(M.itemsRequest(mac: mac).url?.absoluteString == "https://studio.kosmosplus.com/api/teams/seeded?modules=1", "the list asks for single agents too")

section("the board's own layout file")
let layoutData = (try? Data(contentsOf: repo.appendingPathComponent("web/market-layout.json"))) ?? Data()
check(!layoutData.isEmpty, "web/market-layout.json was read")
let layout = M.parseLayout(layoutData)
check(layout != nil, "it parses")
let L = layout ?? Market.Layout(shelves: [], art: [:], teamWords: [:], singleCategories: [])
check(L.shelves.count >= 2 && L.shelves.contains { $0.kind == "heroes" } && L.shelves.contains { $0.kind == "modules" }, "it has a covers shelf and a single agents shelf")
check(L.teamWords["Money"] == "Finance", "the Money heading reads Finance")
check(L.singleCategories.contains { $0.name == "Finance" && !$0.personal } && L.singleCategories.contains { $0.name == "Health" && $0.personal }, "business and personal categories")
check(L.art["month-end-close"] != nil, "the art table")

section("art is asked for only where the layout names it")
check(M.artRequest(mac: mac, key: "month-end-close", piece: "hero", layout: L)?.url?.path == "/market-art/month-end-close-hero.webp", "a named team's cover")
check(M.artRequest(mac: mac, key: "no-such-team", piece: "hero", layout: L) == nil, "a team the layout does not name: none")
check(M.artRequest(mac: mac, key: "month-end-close", piece: "../x", layout: L) == nil, "only hero, tile or icon")
let iconless = L.art.first { !$0.value.icon }?.key ?? ""
check(!iconless.isEmpty && M.artRequest(mac: mac, key: iconless, piece: "icon", layout: L) == nil, "no icon asked for where the table says there is none")

section("the list")
let listJSON = #"""
{"teams":[
 {"key":"month-end-close","label":"Month-End Close Team","blurb":"b","group":"Money","kind":"business","count":5,"rank":3,"look":{"icon":"coins","colour":"green"},"workflow":{"featured":true}},
 {"key":"payroll-prep","label":"Payroll Prep Team","blurb":"b","group":"Money","kind":"business","count":3,"rank":1},
 {"key":"cash-and-collections","label":"Cash and Collections Team","blurb":"b","group":"Money","kind":"business","count":4,"rank":2,"workflow":{"featured":false}},
 {"key":"family-budget","label":"Family Budget Team","blurb":"b","group":"Money and paperwork","kind":"personal","count":3},
 {"key":"brand-new","label":"Brand New Team","blurb":"b","group":"A Newer Heading","kind":"business","count":2},
 {"key":"odd-kind","label":"Odd Team","blurb":"b","group":"Odd heading","kind":"community","count":2},
 {"key":"invoice-reader","label":"Invoice Reader","blurb":"Reads invoices","kind":"module","module":true,"count":1,"plus":true},
 {"key":"stray-module","label":"Stray","blurb":"b","kind":"module","module":true,"count":1},
 {"key":"BAD KEY","label":"Bad","count":1}
]}
"""#
let items = M.parseItems(Data(listJSON.utf8)) ?? []
check(items.count == 8, "a key the route would refuse is dropped")
check(items.filter { $0.kind == .single }.map(\.key) == ["invoice-reader", "stray-module"], "the catalogue's single agents")
check(items.filter(\.plus).map(\.key) == ["invoice-reader"], "only an item the board marks plus comes with Kosmos+")
check(M.name(items[0]) == "Month-End Close", "a team is shown by its name, without Team")

let roles = NewAgent.parseCatalogue(Data(#"""
{"roles":[{"key":"bookkeeper","label":"Bookkeeper","blurb":"Keeps the books","group":"Numbers","caution":"Not an accountant.","firstAction":"Send me the statements."},
          {"key":"astro","label":"Astrologer","blurb":"Reads the stars!","group":"Stars and signs"},
          {"key":"loose","label":"Loose","blurb":"b"}]}
"""#.utf8), swarms: false)?.roles ?? []
check(roles.first?.caution == "Not an accountant." && roles.first?.firstAction == "Send me the statements.", "a role keeps its caution and how it starts")

section("Discover")
let rows = M.discover(L, items: items, roles: [])
check(rows.first?.kind == "heroes" && rows.first?.items.first?.key == "month-end-close", "the featured team leads the covers")
let finance = rows.first { $0.kind == "top" }
check(finance?.items.map(\.key) == ["cash-and-collections", "month-end-close", "payroll-prep"], "a top shelf: planned work first, then rank")
check(finance?.title == "Three for Finance", "its title counts in words")
check(rows.first { $0.kind == "modules" }?.title == "Single agents", "the single agents shelf")
check(rows.first { $0.kind == "modules" }?.items.first { $0.key == "invoice-reader" }?.blurb == "Reads invoices.", "kosmos#11589: the single agents shelf says a single agent's line as a sentence, as its category does")
check(!rows.contains { $0.items.isEmpty }, "an empty shelf is not shown")

section("the Teams side")
let teams = M.teamSections(L, items: items)
check(teams.map(\.title) == ["Business", "Personal", "More"], "business, personal, then any other kind")
check(teams[0].categories.map(\.name).contains("Finance"), "a known heading reads in one word")
check(teams[0].categories.map(\.name).contains("A Newer Heading"), "a heading the layout does not know keeps its own name")
check(teams[1].categories.map(\.name) == ["Money"], "a personal heading")
check(teams.last?.categories.map(\.name) == ["Odd heading"], "an unknown kind of team is still listed, under More")

section("the Single agents side")
let singles = M.singleSections(L, items: items, roles: roles)
check(singles.map(\.title) == ["Business", "More"], "categories with nothing in them are left out, and More comes last")
let fin = singles[0].categories.first { $0.name == "Finance" }
check(fin?.items.map(\.key) == ["invoice-reader", "role:bookkeeper"], "a category lists its single agents, then its roles")
check(fin?.items.last?.caution == "Not an accountant." && fin?.items.last?.createKey == "bookkeeper", "a role keeps its caution and its own key")
check(fin?.items.last?.blurb == "Keeps the books.", "kosmos#11589: a role's menu line ends with a full stop, as a single agent's line does")
check(singles.last?.categories.first?.items.first?.blurb == "Reads the stars!", "kosmos#11589: a role's line that already ends a sentence gets no second stop")
check(fin?.items.first?.blurb == "Reads invoices.", "kosmos#11589: a single agent's line ends with a full stop too, as its role neighbours' do")
check(singles.last?.categories.last?.items.last?.blurb == "b.", "kosmos#11589: a single agent under Other gets its full stop too")
let reader = items.first { $0.key == "invoice-reader" }!, team = items[0]
check(M.pageLine(reader) == "Reads invoices." && M.pageLine(team) == team.blurb, "kosmos#11589: an agent's page says its line as a sentence, a team's page as written")
check(M.roleBlurb("  ") == "" && M.roleBlurb(" Sorts mail ") == "Sorts mail." && M.roleBlurb("Why?") == "Why?", "kosmos#11589: an empty line stays empty, and spaces are trimmed")
check(singles.last?.categories.map(\.name) == ["Stars and signs", "Other"], "a newer section under its own name, the rest under one Other")
check(singles.last?.categories.last?.items.map(\.key) == ["role:loose", "stray-module"], "Other holds a role with no section and a single agent in no category")
let names = singles.flatMap(\.categories).map(\.name) + teams.flatMap(\.categories).map(\.name) + rows.map(\.title)
check(!names.contains { $0.range(of: "module", options: .caseInsensitive) != nil }, "the word Module is never shown")

section("import")
check(M.importFileRequest(mac: mac, file: "/x/a.md").httpMethod == "POST", "import by path is a POST")
check(M.parseFound(Data(#"{"importable":[{"file":"/x/a.md","name":"Ada"},{"file":"/x/b.md"},{"name":"no file"}]}"#.utf8)) == [Market.Found(file: "/x/a.md", name: "Ada"), Market.Found(file: "/x/b.md", name: nil)], "the found files, with or without a name")
check(M.parseFound(Data(#"{"ok":false,"importable":[]}"#.utf8)) == nil, "a scan that could not run")
check(M.scanStillRunning(Data(#"{"scanning":true,"importable":[]}"#.utf8)), "a partial scan is asked again")
check(M.scanBounds(Data(#"{"importable":[],"bounded":{"importable":true,"tccUnavailable":true}}"#.utf8)) == (true, true), "what the scan could not cover is said")
check(M.scanBounds(Data(#"{"importable":[]}"#.utf8)) == (false, false), "a whole scan says nothing more")
check(!M.scanStillRunning(Data(#"{"scanning":false,"importable":[]}"#.utf8)) && !M.scanStillRunning(Data(#"{"importable":[]}"#.utf8)), "a complete scan is not")
// kosmos#11585: a scan that never finishes ends in a sentence, never in a loading mark that stays.
var waits: [UInt64] = []
while let w = M.scanWait(after: waits.count), waits.count < 1000 { waits.append(w) }
check(waits.prefix(4).allSatisfy { $0 == 500_000_000 }, "the first asks are quick, as the desktop's are")
let asked = waits.reduce(0, +)
check(asked >= 24_000_000_000 && asked <= 40_000_000_000, "the asking outlasts the board's own 12 s twice over, and it ends")
let partialNone = Data(#"{"scanning":true,"importable":[]}"#.utf8), partialOne = Data(#"{"scanning":true,"importable":[{"file":"/x/a.md","name":"Ada"}]}"#.utf8)
var sc = M.Scan()
check(sc.take(partialNone) && sc.found == [] && !sc.complete && !sc.failed, "still scanning, nothing found: the loading mark")
check(sc.looking, "a scan still running is being looked for")
sc.gaveUp()
check(sc.found == [] && sc.failed && sc.bounds.noFolders, "the asking ended with nothing found: the folders not read and Try again, not Loading")
check(!sc.looking, "the loading mark ends with the asking")
sc.start()
check(!sc.failed && !sc.complete && !sc.bounds.noFolders && sc.looking, "Try again asks afresh, what the last asking ended with is gone, and the loading mark is back")
sc = M.Scan()
check(sc.take(partialOne) && sc.found?.count == 1 && !sc.bounds.noFolders && sc.looking, "still scanning: what is found so far is shown, with the loading mark under it")
check(sc.missed() && sc.missed() && !sc.missed(), "two dropped asks in a row are forgiven once the board has answered, a third is not")
sc.start()
check(sc.missed() && sc.missed() && sc.take(partialOne) && sc.missed() && sc.missed(), "an answer in between starts the count again")
sc.gaveUp()
check(sc.found?.count == 1 && sc.failed && sc.bounds.noFolders, "the asking ended with some files: they stay, with the folders not read and Try again")
check(sc.take(Data(#"{"importable":[]}"#.utf8)) && sc.found == [] && sc.complete && !sc.failed && !sc.bounds.noFolders && !sc.looking, "a later whole answer replaces all of it, and the loading mark goes")
sc.start()
sc.gaveUp()
check(!sc.failed && !sc.bounds.noFolders, "a whole answer is never turned into a failure")
sc = M.Scan()
check(!sc.take(Data(#"{"ok":false}"#.utf8)) && sc.found == nil, "an answer that is no list is not taken")
check(!sc.missed(), "a board that never answered is not asked over and over")
sc.gaveUp()
check(sc.failed && sc.found == nil && !sc.bounds.noFolders, "and that is the failure, with Try again")
// The search itself, driven with made-up answers and waits that take no time.
final class Search {
    var asks = 0, waits: [UInt64] = [], shown: [Market.Scan] = [], ended = false, task: Task<Void, Never>?
}
func search(from before: Market.Scan = Market.Scan(), leaveOnAsk: Int? = nil, leaveOnWait: Int? = nil, _ answer: @escaping (Int) -> Data?) -> Search {
    let s = Search()
    s.task = Task { @MainActor in
        await Market.search(from: before, ask: {
            s.asks += 1
            if s.asks == leaveOnAsk || s.asks > 200 { s.task?.cancel() }   // 200: a search that never ends is stopped, and fails below
            await Task.yield()
            return answer(s.asks)
        }, sleep: { s.waits.append($0); if s.waits.count == leaveOnWait { s.task?.cancel() }; await Task.yield() }, show: { s.shown.append($0) })
        s.ended = true
    }
    let deadline = Date().addingTimeInterval(20)
    while !s.ended && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.002)) }
    return s
}
let wholeOne = Data(#"{"importable":[{"file":"/x/a.md","name":"Ada"}]}"#.utf8)
var run = search { _ in partialNone }
check(run.ended && run.waits == waits && run.asks == waits.count + 1, "a scan that never finishes is asked after every wait, and then no more")
check(run.shown.last?.failed == true && run.shown.last?.looking == false && run.shown.last?.bounds.noFolders == true, "and it ends in the sentence and Try again, not in Loading")
let ended = run.shown.last ?? Market.Scan()
run = search(from: ended) { $0 < 3 ? partialOne : wholeOne }
check(run.shown.first?.looking == true && run.shown.first?.failed == false, "Try again shows the loading mark before the board answers")
check(run.asks == 3 && run.shown.count == 4 && run.shown[1].found?.count == 1 && run.shown.last?.complete == true, "each answer is shown as it comes, and a whole one ends the search")
run = search { _ in nil }
check(run.asks == 1 && run.shown.last?.failed == true && run.shown.last?.found == nil, "a board that does not answer is a failure at once")
run = search { [1: partialOne, 4: wholeOne][$0] }
check(run.asks == 4 && run.shown.last?.complete == true, "two dropped asks do not end a search under way")
run = search { $0 == 1 ? partialOne : nil }
check(run.asks == 4 && run.shown.last?.failed == true && run.shown.last?.found?.count == 1, "a third one does, and the files found stay")
run = search(from: run.shown.last ?? Market.Scan()) { $0 == 1 ? nil : wholeOne }
check(run.shown.first?.found?.count == 1 && run.asks == 2 && run.shown.last?.complete == true, "Try again keeps the files found, and forgives a dropped first ask")
run = search(leaveOnAsk: 2) { $0 == 1 ? partialNone : wholeOne }
check(run.ended && run.asks == 2 && run.shown.count == 2 && run.shown.last?.looking == true, "an answer that comes after the screen was left is not shown")
run = search(leaveOnWait: 1) { _ in partialNone }
check(run.ended && run.asks == 1 && run.shown.last?.failed == false, "leaving during a wait asks no more, and is not a failure")
// The store asks the list again only while the board is still downloading its catalogue (503).
check(M.storeStillPreparing(503), "a 503 list is asked again")
check(!M.storeStillPreparing(200) && !M.storeStillPreparing(404) && !M.storeStillPreparing(500), "a 404 or 500 is a failure, not a wait")
check(M.storeRetries > 0 && UInt64(M.storeRetries) * M.storeRetryNanos >= 20_000_000_000, "the store waits at least 20 s for a fresh board")
if case .failure(let r)? = M.parseImported(Data(#"{"ok":false,"because":"That file is not one we found."}"#.utf8)) { check(r.because == "That file is not one we found.", "a refusal says why") } else { check(false, "a refusal says why") }
if case .success(let a)? = M.parseImported(Data(#"{"ok":true,"name":"ada","displayName":"Ada","instructions":"You are Ada.","provider":"OpenAI"}"#.utf8)) {
    check(a.name == "ada" && a.label == "Ada" && a.instructions == "You are Ada." && a.provider == "openai", "an import's fields")
} else { check(false, "an import's fields") }

print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
