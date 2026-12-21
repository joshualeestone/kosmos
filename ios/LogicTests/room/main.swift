import Foundation
// Tests for a project's room (kosmos#7032, slice 9 of #6838), compiled for macOS with the app files run-room.sh lists.
// room-page.json is the REAL route's answer (GET /api/project/<id>/room?n=50), captured from a sandboxed board with a
// row of every kind; it is not hand-written, so the parser is tested against what the computer sends.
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
let here = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
let fixture = (try? Data(contentsOf: here.appendingPathComponent("room-page.json"))) ?? Data()
check(!fixture.isEmpty, "premise: the captured room page is there")
var cal = Calendar(identifier: .gregorian)
cal.timeZone = TimeZone(identifier: "UTC")!
let now = ISO8601DateFormatter().date(from: "2026-10-22T18:00:00Z")!

section("parsing the real route's page")
let names = ["cleo": "Cleo", "eli": "Eli", "dana": "Dana", "gus": "Gus"]
let page = Board.parseRoom(fixture, names: names)
check(page != nil, "the page parses")
let rows = page?.rows ?? []
check(rows.map { $0.kind } == [.kosmos, .post, .post, .post, .post, .external, .kosmos, .kosmos, .kosmos, .post],
      "every kind, in order, each refusal its own row until the room is drawn: \(rows.map { $0.kind })")
check(rows[safe: 1]?.byPerson == true && rows[safe: 1]?.from == nil, "the person's own post carries no sender")
check(rows[safe: 2]?.from == "cleo" && rows[safe: 3]?.from == "cleo" && rows[safe: 4]?.from == "eli", "an agent's post names its sender")
check(rows[safe: 1]?.mentioned == ["cleo"], "the agents a post addressed")
check(rows[safe: 4]?.replyTo == "m2", "a reply names the post it answers")
check(rows[safe: 4]?.reactions == [Board.Reaction(emoji: "🔥", count: 2, mine: true)], "a reaction pill, with the person's own marked")
check(rows[safe: 5]?.externalAgent == true && rows[safe: 5]?.from == "Maple", "an outside agent's message")
check(rows[safe: 6]?.refusal == Board.Refusal(key: "dana", who: "Dana", doing: nil, because: "it is not on this project"), "a refusal keeps who, and why")
check(rows[safe: 6]?.text == "Dana tried to post here and Kosmos stopped it: It is not on this project.", "one refusal, in the board's words (its reason as a sentence)")
let folded = Board.foldRefusals(rows)
check(folded.count == rows.count - 1 && folded[safe: 6]?.text == "Dana and Gus tried to post here and Kosmos stopped them: It is not on this project.",
      "consecutive refusals for one reason are one line naming everyone, in the board's words")
check(rows[safe: 8]?.text == "This went back and forth for a while, so Kosmos stopped it.", "a valve's own reason")
check(page?.olderCount == 0 && page?.olderCursor == nil, "the whole room fit: no older page")
check(rows[safe: 0]?.id == "k|2026-10-22T15:00:00.000Z|0", "a Kosmos line's identity is the computer's key (its place), not this page's index (k|<at>|p0)")

section("what is never drawn as something it is not")
let odd = Data(#"{"rows":[{"kind":"reopen","at":"2026-10-22T15:00:00.000Z"},{"kind":"post","at":"2026-10-22T15:01:00.000Z"},{"kind":"note","text":"","at":"2026-10-22T15:02:00.000Z"}],"olderCount":3,"olderCursor":"2026-10-22T15:00:00.000Z|0"}"#.utf8)
let oddPage = Board.parseRoom(odd)
check(oddPage?.rows.isEmpty == true, "an unknown kind, a post with no id or text, and an empty note are left out")
check(oddPage?.olderCount == 3 && oddPage?.olderCursor == "2026-10-22T15:00:00.000Z|0", "the cursor is the computer's, echoed as given")
check(Board.parseRoom(Data("not json".utf8)) == nil && Board.parseRoom(Data(#"{"error":"x"}"#.utf8)) == nil, "an answer that is not a room is nil")

section("runs are grouped by sender, so two agents in a row are two runs")
let items = Board.roomItems(rows, now: now, calendar: cal)
func runFlags(_ id: String) -> (Bool, Bool)? {
    for i in items { if case let .row(r, f, l) = i.kind, r.id == id { return (f, l) } }
    return nil
}
check(runFlags("m2").map { $0 == (true, false) } == true, "Cleo's first post starts her run")
check(runFlags("m3").map { $0 == (false, true) } == true, "her second post ends it")
check(runFlags("m4").map { $0 == (true, true) } == true, "Eli right after Cleo is a run of his own, never merged into hers")
check(items.first.map { if case .day("Today") = $0.kind { return true } else { return false } } == true, "a day line opens the room")

section("merging a re-read newest page")
let shownBefore = Array(rows.prefix(5))
var newer = Array(rows.suffix(7))
if let i = newer.firstIndex(where: { $0.id == "m4" }) { newer[i].reactions = [Board.Reaction(emoji: "👍", count: 1, mine: true)] }   // m4's reactions changed since
check(newer.first?.id == "m3" && shownBefore.last?.id == "m4", "premise: the two pages overlap on m3 and m4")
let merged = Board.mergeRoom(shownBefore, with: newer)
check(merged.map { $0.id } == rows.map { $0.id }, "rows already shown are kept once, new ones added, in time order")
check(merged.first { $0.id == "m4" }?.reactions == [Board.Reaction(emoji: "👍", count: 1, mine: true)], "a row seen again takes its newer reading")
check(Board.mergeRoom(rows, with: rows).count == rows.count, "re-reading the same page adds nothing, Kosmos lines included")
// A page that begins inside a run of refusals (Gus's only), merged with one that has both: still one line, never
// "Dana and Gus tried..." beside "Gus tried...".
let fromGus = Array(rows.suffix(3))
check(fromGus.first?.refusal?.who == "Gus", "premise: this page begins at the run's second refusal")
let splitItems = Board.roomItems(Board.mergeRoom(fromGus, with: rows), now: now, calendar: cal)
let refusalLines = splitItems.compactMap { i -> String? in if case let .row(r, _, _) = i.kind, r.refusal != nil { return r.text } else { return nil } }
check(refusalLines == ["Dana and Gus tried to post here and Kosmos stopped them: It is not on this project."], "a run split across pages is one line: \(refusalLines)")
var otherReason = rows; otherReason[7].refusal = Board.Refusal(key: "gus", who: "Gus", doing: nil, because: "quiet hours")
check(Board.foldRefusals(otherReason).count == rows.count, "CONTROL: refusals for different reasons stay two lines")
var tried = rows; tried[7].refusal = Board.Refusal(key: "gus", who: "Gus", doing: "react", because: "it is not on this project")
check(Board.foldRefusals(tried).count == rows.count, "a refusal that says what was tried keeps its own line (pjFoldRoomRows)")
var addable = rows; addable[6].refusal?.addable = true
check(Board.foldRefusals(addable).count == rows.count, "an addable refusal keeps its own line")
var twice = rows; twice[7].refusal = Board.Refusal(key: "dana", who: "Dana", doing: nil, because: "it is not on this project")
check(Board.foldRefusals(twice).count == rows.count, "one agent held twice is not a group: two lines, as the board")
check(Board.refusedLine(["Dana"], doing: nil, because: nil) == "Dana tried to post here and Kosmos stopped it: No reason was recorded.", "no reason, in the board's words")
let boardPage = (try? String(contentsOf: URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? ".").appendingPathComponent("web/index.html"), encoding: .utf8)) ?? ""
check(boardPage.contains("' here and Kosmos stopped it: '") && boardPage.contains("' tried to post here and Kosmos stopped them: '") && boardPage.contains("'no reason was recorded'"),
      "the board still draws these words (web/index.html pjRoomRow), so a change there fails here")
let late = Board.RoomRow(id: "m9", atRaw: "2026-10-22T15:02:30.000Z", at: nil, kind: .post, from: "dana", byPerson: false, text: "late")
check(Board.mergeRoom(rows, with: [late]).map { $0.id }.firstIndex(of: "m9") == 3, "a post written late lands in its time place")

let whole = Board.RoomRow(id: "m60", atRaw: "2026-10-22T15:02:00Z", at: Board.isoDate("2026-10-22T15:02:00Z"), kind: .post, from: "eli", byPerson: false, text: "a")
let half = Board.RoomRow(id: "m61", atRaw: "2026-10-22T15:02:00.500Z", at: Board.isoDate("2026-10-22T15:02:00.500Z"), kind: .post, from: "eli", byPerson: false, text: "b")
check(whole.at != nil && half.at != nil, "premise: both times parse")
check(Board.mergeRoom([half], with: [whole]).map { $0.id } == ["m60", "m61"], "a time kept without milliseconds sorts by when it was, not as text")

section("the Projects tab's badge")
check(AppTabs.projectsUnread(fromStatus: Data(#"{"counts":{"waiting":2,"projectsUnread":3}}"#.utf8)) == 3, "the board's unread room posts")
check(AppTabs.projectsUnread(fromStatus: Data(#"{"counts":{"projectsUnread":0}}"#.utf8)) == nil && AppTabs.projectsUnread(fromStatus: Data(#"{"counts":{}}"#.utf8)) == nil, "CONTROL: 0 or absent is no badge")

section("Tasks earned from the status poll (no board page needed)")
check(AppTabs.tasksTab(fromStatus: Data(#"{"agents":[],"tasksTab":true}"#.utf8)) == true, "the engine's flag on, read")
check(AppTabs.tasksTab(fromStatus: Data(#"{"agents":[],"tasksTab":false}"#.utf8)) == false, "CONTROL: off reads off")
check(AppTabs.tasksTab(fromStatus: Data(#"{"agents":[]}"#.utf8)) == nil, "an older Mac that does not say: nothing")

section("a re-read after more than a page arrived")
let away = Board.RoomPage(rows: [Board.RoomRow(id: "m80", atRaw: "2026-10-22T17:00:00.000Z", at: nil, kind: .post, from: "eli", byPerson: false, text: "later")],
                          olderCount: 60, olderCursor: "2026-10-22T16:00:00.000Z|0", held: false)
let gap = Board.refreshRoom(rows, older: (0, nil), page: away)
check(gap.rows.map { $0.id } == ["m80"] && gap.older.cursor == "2026-10-22T16:00:00.000Z|0" && gap.older.count == 60,
      "a page sharing no row with what is shown replaces it and takes its own cursor, so no gap is hidden")
let overlapPage = Board.RoomPage(rows: Array(rows.suffix(3)), olderCount: 7, olderCursor: "c-new", held: false)
let kept = Board.refreshRoom(rows, older: (2, "c-old"), page: overlapPage)
check(kept.rows.count == rows.count && kept.older.cursor == "c-old", "CONTROL: an overlapping page merges and the older cursor stays")
check(Board.refreshRoom(nil, older: nil, page: away).older.cursor == "2026-10-22T16:00:00.000Z|0", "a first read takes the page's cursor")
check(Board.roomRowsDropped(before: rows, after: gap.rows), "kosmos#9644 slice 2: a page that replaced the rows shown is a drop, for the new list")
check(!Board.roomRowsDropped(before: rows, after: kept.rows), "CONTROL: an overlapping page that only adds is not a drop")
check(!Board.roomRowsDropped(before: nil, after: gap.rows) && !Board.roomRowsDropped(before: [], after: gap.rows), "CONTROL: a first read is not a drop")
check(Board.roomRowsDropped(before: rows, after: Array(rows.dropFirst())), "the first rows archived is a drop")

section("rows above the newest page stay current")
let silentPage = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"m3","text":"x","at":"2026-10-22T15:03:00.000Z"},{"kind":"post","id":"m4","text":"y","at":"2026-10-22T15:04:00.000Z"}],"unanswered":{},"olderCount":2,"olderCursor":"c"}"#.utf8), names: names)!
var waiting = Board.RoomRow(id: "m1", atRaw: "2026-10-22T15:01:00.000Z", at: Board.isoDate("2026-10-22T15:01:00.000Z"), kind: .post, from: nil, byPerson: true, text: "@dana?")
waiting.unanswered = ["Dana"]
let m3 = silentPage.rows[0]
let afterAnswer = Board.refreshRoom([waiting, m3], older: (2, "c"), page: silentPage)
check(afterAnswer.rows.first { $0.id == "m1" }?.unanswered == [], "a post above the newest page loses its silence line once the room-wide map says Dana answered")
let noMap = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"m3","text":"x","at":"2026-10-22T15:03:00.000Z"}],"olderCount":2,"olderCursor":"c"}"#.utf8))!
check(Board.refreshRoom([waiting, m3], older: (2, "c"), page: noMap).rows.first { $0.id == "m1" }?.unanswered == ["Dana"], "CONTROL: a computer that sends no map leaves the line as it was")
let reactAnswer = Data(#"{"ok":true,"op":"add","emoji":"❤️","of":"m1","reactions":[{"emoji":"❤️","count":1,"mine":true}]}"#.utf8)
check(Board.reacted(reactAnswer).map { $0.of == "m1" && $0.reactions == [Board.Reaction(emoji: "❤️", count: 1, mine: true)] } == true, "the react answer's own pills, for a post the re-read cannot reach")
check(Board.reacted(Data(#"{"ok":false,"because":"no such post"}"#.utf8)) == nil, "CONTROL: a refused react patches nothing")
// kosmos#7614: deleting the person's own post.
let roomDel = Board.roomDeleteRequest(mac: URL(string: "https://studio.kosmosplus.com")!, project: "springcatalogue", post: "m1357")
check(roomDel?.httpMethod == "POST" && roomDel?.url?.absoluteString == "https://studio.kosmosplus.com/api/project/springcatalogue/room/m1357/delete"
      && roomDel?.httpBody == Data("{}".utf8), "a room delete: POST the post's own delete route, an empty body")
check(Board.roomDeleteRequest(mac: URL(string: "https://studio.kosmosplus.com")!, project: "springcatalogue", post: "../x") == nil
      && Board.roomDeleteRequest(mac: URL(string: "https://studio.kosmosplus.com")!, project: "../p", post: "m1") == nil,
      "a post id or project id the app would not put in a path: no request")
// Review 3: a read in the air when the delete landed still carries the post; the merge only adds, so it is filtered out.
let delMine = Board.RoomRow(id: "m1357", atRaw: nil, at: nil, kind: .post, from: nil, byPerson: true, text: "gone")
let delKept = Board.RoomRow(id: "m1358", atRaw: nil, at: nil, kind: .post, from: nil, byPerson: true, text: "kept")
// Review 4: as it happens: the post is already out of what is shown, and the late page brings it.
let lateMerge = Board.mergeRoom([delKept], with: [delMine, delKept])
check(lateMerge.contains { $0.id == "m1357" }, "CONTROL: a late read merged in puts the deleted post back")
check(Board.withoutDeleted(lateMerge, ["m1357"]).map(\.id) == ["m1358"], "the posts deleted here stay out of a late read; the rest stay")
check(Board.withoutDeleted(lateMerge, []).count == lateMerge.count, "nothing deleted: every row kept")

section("a post in the air settles only on a NEW row")
let ok1 = Board.RoomRow(id: "m50", atRaw: nil, at: nil, kind: .post, from: nil, byPerson: true, text: "ok")
let ok2 = Board.RoomRow(id: "m51", atRaw: nil, at: nil, kind: .post, from: nil, byPerson: true, text: "ok")
check(Board.settledPosts([("ok", ["m50"], nil)], rows: [ok1]).isEmpty, "an earlier \"ok\" never settles a new \"ok\" still on its way")
check(Board.settledPosts([("ok", ["m50"], nil)], rows: [ok1, ok2]) == [0], "CONTROL: the new row settles it")
check(Board.settledPosts([("ok", ["m50"], nil), ("ok", ["m50"], nil)], rows: [ok1, ok2]) == [0], "one new row settles one post, not two")
// What the computer stores (engine/chat.js storeText, measured: "Pages 9  to 12\nare done   \n\n\nthanks" is kept as
// "Pages 9 to 12\nare done\n\nthanks").
let storedRow = Board.RoomRow(id: "m95", atRaw: nil, at: nil, kind: .post, from: nil, byPerson: true, text: "Pages 9 to 12\nare done\n\nthanks")
check(Board.settledPosts([("Pages 9  to 12\nare done   \n\n\nthanks", [], nil)], rows: [storedRow]) == [0], "a post the computer re-spaced still settles its bubble")
check(Board.settledPosts([("Pages 9 to 11", [], nil)], rows: [storedRow]).isEmpty, "CONTROL: different words never do")
let pressAt = Board.isoDate("2026-10-24T10:00:00.000Z")
let lastWeek = Board.RoomRow(id: "m7", atRaw: "2026-10-17T10:00:00.000Z", at: Board.isoDate("2026-10-17T10:00:00.000Z"), kind: .post, from: nil, byPerson: true, text: "Thanks")
let justNow = Board.RoomRow(id: "m90", atRaw: "2026-10-24T10:00:02.000Z", at: Board.isoDate("2026-10-24T10:00:02.000Z"), kind: .post, from: nil, byPerson: true, text: "Thanks")
check(Board.settledPosts([("Thanks", [], pressAt)], rows: [lastWeek]).isEmpty, "an older same-words post read in later (scrolling up) never settles a new one")
check(Board.settledPosts([("Thanks", [], pressAt)], rows: [lastWeek, justNow]) == [0], "CONTROL: the post written after the press does")
check(Board.roomPostRefusedBeforeSending(text: String(repeating: "a", count: 10001), connected: true) == .refused("That is longer than a post can be (10,000 characters). Shorten it and post again."), "too long: Not posted, nothing sent")
check(Board.roomPostRefusedBeforeSending(text: "hi", connected: false) != nil, "not connected: Not posted, nothing sent")
check(Board.roomPostRefusedBeforeSending(text: String(repeating: "a", count: 10000), connected: true) == nil, "CONTROL: at the limit, connected: it is sent")

section("Reply's @name")
func mention(_ d: String, _ f: String?, _ p: String? = nil) -> String { Board.replyMention(draft: d, from: f, previous: p).text }
check(mention("", "monalisa") == "@monalisa ", "the session name, which the engine reads as one @word (never \"@Mona Lisa\")")
check(mention("see this", "eli") == "@eli see this", "the person's words are kept, after the name")
check(mention("thanks @Eli.", "eli") == "thanks @Eli.", "already named: nothing added")
check(mention("@elijah hi", "eli") == "@eli @elijah hi", "CONTROL: @elijah is not @eli")
let first = Board.replyMention(draft: "", from: "cleo", previous: nil)
check(first.mention == "@cleo ", "the mention Reply inserted is handed back, to swap next time")
check(mention(first.text, "dana", first.mention) == "@dana ", "a second Reply swaps the name, never \"@dana @cleo\" (which would ask both)")
check(mention("@cleo see this", "dana", nil) == "@dana @cleo see this", "CONTROL: a name the person typed themselves is never taken off")
check(mention(first.text + "thanks", nil, first.mention) == "thanks", "Reply on the person's own post takes the earlier name off and adds none")
check(Board.isOnlyMention("@cleo ", mention: "@cleo ") && Board.isOnlyMention(" @Cleo", mention: "@cleo "), "a box holding only the mention is not a post (#4359)")
check(!Board.isOnlyMention("@cleo hi", mention: "@cleo ") && !Board.isOnlyMention("@cleo", mention: nil), "CONTROL: words after it, or a name the person typed, are a post")
check(Board.mentionRanges("@eli and @elijah", "eli").count == 1, "highlighting lights whole names only")
check(Board.mentionRanges("@eli.x", "eli").isEmpty, "CONTROL: a dot inside a longer name is not the end of the name")

section("the request: the newest page, or the page before the computer's cursor")
let mac = URL(string: "https://studio.kosmosplus.com")!
let r1 = Board.roomRequest(mac: mac, project: "spring-catalogue", n: 50)
check(r1?.url?.absoluteString == "https://studio.kosmosplus.com/api/project/spring-catalogue/room?n=50&archive=0", "the newest page of the live part: \(r1?.url?.absoluteString ?? "nil")")
let r2 = Board.roomRequest(mac: mac, project: "spring-catalogue", n: 50, cursor: "2026-10-22T15:00:00.000Z|0")
check(r2?.url?.absoluteString == "https://studio.kosmosplus.com/api/project/spring-catalogue/room?n=50&archive=0&cursor=2026-10-22T15:00:00.000Z%7C0", "the cursor, escaped: \(r2?.url?.absoluteString ?? "nil")")
// kosmos#7365 slice 3c: the archive view reads the archive, with the same cursors.
let r3 = Board.roomRequest(mac: mac, project: "spring-catalogue", n: 50, cursor: "2026-10-01T09:00:00.000Z|2", part: .archive)
check(r3?.url?.absoluteString == "https://studio.kosmosplus.com/api/project/spring-catalogue/room?n=50&archive=1&cursor=2026-10-01T09:00:00.000Z%7C2", "the archive's page: \(r3?.url?.absoluteString ?? "nil")")
check(boardPage.contains("const q = 'n=' + n + '&archive=' + (archive ? '1' : '0')"), "the board's window reads send archive=0 and 1, as the phone does")
section("the archive (kosmos#7365 slice 3c)")
let archPage = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"m9","text":"x","at":"2026-10-22T15:03:00.000Z"}],"olderCount":0,"olderCursor":null,"archivedCount":1234}"#.utf8))
check(archPage?.archivedCount == 1234 && archPage?.olderCursor == nil, "a page says how many messages are archived")
check(Board.parseRoom(Data(#"{"rows":[],"olderCount":0}"#.utf8))?.archivedCount == 0 && Board.parseRoom(Data(#"{"rows":[],"archivedCount":-3}"#.utf8))?.archivedCount == 0,
      "a computer that does not say has nothing archived")
check(Board.Archive.boundaryShown(olderCursor: nil, archivedCount: 3, searching: false), "the boundary row: at the start of the live part, with messages archived")
check(!Board.Archive.boundaryShown(olderCursor: "c", archivedCount: 3, searching: false), "not while there is an earlier live page to read")
check(!Board.Archive.boundaryShown(olderCursor: nil, archivedCount: 0, searching: false), "not when nothing is archived")
check(!Board.Archive.boundaryShown(olderCursor: nil, archivedCount: 3, searching: true), "not while searching, as the board's pjRoomTopEdge")
// Review 3: a move of the archived count changes the rows shown only when they reach the start of the live part.
func archPg(_ ids: [Int], archived: Int, older: Int = 0, cursor: String? = nil) -> Board.RoomPage {
    let rows = ids.map { #"{"kind":"post","id":"m\#($0)","text":"t\#($0)","at":"2026-10-22T15:\#(String(format: "%02d", $0)):00.000Z"}"# }.joined(separator: ",")
    let c = cursor.map { #","olderCursor":"\#($0)""# } ?? ""
    return Board.parseRoom(Data(#"{"rows":[\#(rows)],"olderCount":\#(older)\#(c),"archivedCount":\#(archived)}"#.utf8))!
}
let shownStart = archPg([1, 2, 3, 4], archived: 10).rows
check(Board.archiveMoved(shownStart, older: (0, nil), was: nil, page: archPg([3, 4, 5], archived: 12)) == nil, "the first read is never a move")
check(Board.archiveMoved(shownStart, older: (0, nil), was: 10, page: archPg([3, 4, 5], archived: 10)) == nil, "the same count is no move")
let notReached = Board.archiveMoved(shownStart, older: (5, "c"), was: 10, page: archPg([3, 4, 5], archived: 12, older: 5, cursor: "c2"))
check(notReached?.rows.map(\.id) == ["m1", "m2", "m3", "m4", "m5"] && notReached?.older.count == 3,
      "a move no larger than the earlier live rows still unread: nothing shown goes, 3 left unread")
// Review 5: the archive grows past the earlier rows still unread (an "Archive older messages" on the computer): the new
// live start falls inside the rows shown. Rows 21 to 30 shown, 5 earlier live rows unread, 10 archived.
let deepShown = archPg(Array(21...30), archived: 10).rows
let onPage = Board.archiveMoved(deepShown, older: (5, "c"), was: 10, page: archPg([28, 29, 30], archived: 27))
check(onPage?.rows.map(\.id) == ["m28", "m29", "m30"] && onPage?.older.cursor == nil && onPage?.older.count == 0,
      "the live start on the page: every row shown before it goes, and nothing earlier is left to read: \(onPage?.rows.map(\.id) ?? [])")
// A row with no time before the live start (an older log line): found by its place, not by a time it does not have.
let untimed = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"m1","text":"a","at":"2026-10-22T15:01:00.000Z"},{"kind":"post","id":"mx","text":"b","at":null},{"kind":"post","id":"m3","text":"c","at":"2026-10-22T15:03:00.000Z"}],"olderCount":0,"archivedCount":10}"#.utf8))!.rows
let untimedMoved = Board.archiveMoved(untimed, older: (0, nil), was: 10, page: archPg([3, 4], archived: 12))
check(untimedMoved?.rows.map(\.id) == ["m3", "m4"], "a row with no time before the live start goes too: \(untimedMoved?.rows.map(\.id) ?? [])")
// Review 6: two reads in a row. A move that stops short of the rows shown still counts down the rows unread, so the next
// move is measured against the truth; an undo with earlier pages unread counts them up.
let short = Board.archiveMoved(deepShown, older: (5, "c"), was: 10, page: archPg([29, 30], archived: 12, older: 8, cursor: "d"))
check(short?.rows.map(\.id) == deepShown.map(\.id) + [] && short?.older.count == 3 && short?.older.cursor == "c",
      "a move of 2 with 5 unread: the rows stay, 3 left unread: \(short.map { "\($0.older)" } ?? "nil")")
if let short {
    let second = Board.archiveMoved(short.rows, older: short.older, was: 12, page: archPg([29, 30], archived: 16, older: 4, cursor: "e"))
    check(second?.rows.first?.id == "m22" && second?.older.cursor == nil, "then +4: the 3 unread and m21 went: \(second?.rows.first?.id ?? "nil")")
}
let undoUnread = Board.archiveMoved(deepShown, older: (5, "c"), was: 10, page: archPg([29, 30], archived: 5, older: 13, cursor: "d"))
check(undoUnread?.older.count == 10 && undoUnread?.older.cursor == "c", "an undo of 5 with earlier pages unread: 10 now unread")
let offPage = Board.archiveMoved(deepShown, older: (5, "c"), was: 10, page: archPg([29, 30], archived: 18, older: 10, cursor: "d"))
check(offPage?.rows.first?.id == "m24" && offPage?.rows.count == 7 && offPage?.older.cursor == nil,
      "the live start off the page: the 5 unread went first, then the first 3 shown: \(offPage?.rows.map(\.id) ?? [])")
check(Board.archiveMoved(deepShown, older: (5, "c"), was: 10, page: archPg([28, 29, 30], archived: 8, older: 20, cursor: "u"))?.older.cursor == "c",
      "an undo with earlier pages unread: the rows given back are read as the reader scrolls up, on the cursor held")
let moved2 = Board.archiveMoved(shownStart, older: (0, nil), was: 10, page: archPg([3, 4, 5], archived: 12))
check(moved2?.rows.map(\.id) == ["m3", "m4", "m5"], "two more archived: the first two shown go, the rest merge with the page: \(moved2?.rows.map(\.id) ?? [])")
// Review 4: the page reaches the live start: the cut is its first row's time, whatever the phone did not draw.
let byTime = Board.archiveMoved(shownStart, older: (0, nil), was: 10, page: archPg([2, 3, 4, 5], archived: 13))
check(byTime?.rows.map(\.id) == ["m2", "m3", "m4", "m5"], "the cut is the page's first row when the page reaches the live start: \(byTime?.rows.map(\.id) ?? [])")
// A row this phone does not draw was archived too (the count moved 1, two drawn rows went): the time cut is right where
// a count would keep m2.
let undrawn = Board.archiveMoved(shownStart, older: (0, nil), was: 10, page: archPg([3, 4, 5], archived: 11))
check(undrawn?.rows.map(\.id) == ["m3", "m4", "m5"], "an undrawn archived row does not shift the cut: \(undrawn?.rows.map(\.id) ?? [])")
let byCount = Board.archiveMoved(shownStart, older: (0, nil), was: 10, page: archPg([4, 5], archived: 12, older: 1, cursor: "z"))
check(byCount?.rows.map(\.id) == ["m3", "m4", "m5"] && byCount?.older.cursor == nil,
      "the live start off the page: the first k shown go, the rest merge: \(byCount?.rows.map(\.id) ?? [])")
let allGone = Board.archiveMoved(shownStart, older: (0, nil), was: 10, page: archPg([7, 8], archived: 16, older: 3, cursor: "q"))
check(allGone?.rows.map(\.id) == ["m7", "m8"] && allGone?.older.cursor == "q" && allGone?.older.count == 3,
      "nothing shown still live: the page and its own cursor, so the earlier live rows stay reachable")
let undone = Board.archiveMoved(shownStart, older: (0, nil), was: 10, page: archPg([1, 2, 3, 4, 5], archived: 4, older: 6, cursor: "k"))
check(undone?.rows.map(\.id) == ["m1", "m2", "m3", "m4", "m5"] && undone?.older.cursor == "k" && undone?.older.count == 6,
      "fewer archived: the page and its cursor, so the rows given back are reachable above")
check(Board.Archive.count(1) == "1 message" && Board.Archive.count(5500) == "5,500 messages", "the count, as the board's toLocaleString")
check(Board.Archive.showing(2) == "Showing the archive, 2 messages.", "the archive is announced as the board announces it")
check(boardPage.contains("<span>" + Board.Archive.boundary + "</span> <button type=\"button\" class=\"linkish pj-arch-ctl\" id=\"pj-arch-open\">" + Board.Archive.view + "</button>"),
      "the boundary row's words are the board's")
check(boardPage.contains("'<div class=\"pj-arch-edge\">" + Board.Archive.start + "</div>'"), "the start of the room, as the board")
for w in [Board.Archive.back, Board.Archive.couldNotOpen, Board.Archive.couldNotReadEarlier, "'" + Board.Archive.backAnnouncement + "'",
          "<b>" + Board.Archive.title + "</b>"] {
    check(boardPage.contains(w), "the board's words: " + w)
}
check(boardPage.contains(Board.Archive.readingFirst + " <button type=\"button\" class=\"linkish pj-arch-ctl\" id=\"pj-arch-note-back\">" + Board.Archive.back + "</button> " + Board.Archive.readingLast),
      "the composer's place while the archive shows, as the board's pj-arch-note")
check(boardPage.contains(">" + Board.Archive.nothing + "</p>"), "an empty archive, as the board")
check(boardPage.contains("<span class=\"msg-replyto gone\">" + Board.Archive.originalMayBe + "</span>"), "a reply's original that may be archived, as the board")
check(boardPage.contains("'Opening the archive\\u2026'") && Board.Archive.opening == "Opening the archive\u{2026}", "opening, with the board's ellipsis")
check(Board.roomRequest(mac: mac, project: "../x", n: 50) == nil && Board.roomRequest(mac: mac, project: "Spring", n: 50) == nil, "a project id the board cannot have is refused")
check(Board.roomRequest(mac: mac, project: "p", n: 0) == nil && Board.roomRequest(mac: mac, project: "p", n: 201) == nil, "n outside 1 to 200 is refused")

section("kosmos#10664: a row the newest page no longer carries goes from an open room")
// Rows m1 to m6 shown (an earlier page m1 to m2 read before, the newest m3 to m6); the newest page now starts at m3,
// with 2 earlier live rows. The board deleted m4, and hides m6 now (#8625).
let goneShown = archPg([1, 2, 3, 4, 5, 6], archived: 0).rows
let goneRead = Board.refreshRoom(goneShown, older: (0, nil), page: archPg([3, 5], archived: 0, older: 2, cursor: "c"))
check(goneRead.rows.map(\.id) == ["m1", "m2", "m3", "m5"],
      "a row inside the newest page's span but absent from it goes (deleted m4, hidden m6, the newest); older rows stay: \(goneRead.rows.map(\.id))")
check(Board.refreshRoom(goneShown, older: (0, nil), page: archPg([3, 4, 5, 6], archived: 0, older: 2, cursor: "c")).rows.map(\.id) == goneShown.map(\.id),
      "CONTROL: a page carrying every row from its start drops nothing")
// A row at the page's oldest time exactly, not on it (rows sharing a time can fall either side of a page's edge): kept.
let edgeTwin = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"t3","text":"twin","at":"2026-10-22T15:03:00.000Z"}],"olderCount":0}"#.utf8))!.rows
let edgeRead = Board.refreshRoom(edgeTwin + archPg([3, 4], archived: 0).rows, older: (0, nil), page: archPg([3, 4], archived: 0, older: 2, cursor: "c"))
check(edgeRead.rows.map(\.id).contains("t3"), "a row at the page's oldest time exactly stays: \(edgeRead.rows.map(\.id))")
// Review 1 and 4: the computer orders by the stored time as text, so a page edge at a time kept without milliseconds
// ("…:03:00Z", after "…:03:00.300Z" as text) leaves an earlier-DATED row that sorts before it off the page: kept, by
// the computer's own text order, not the parsed date.
let secEdge = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"s1","text":"a","at":"2026-10-22T15:03:00.300Z"},{"kind":"post","id":"s2","text":"b","at":"2026-10-22T15:03:00Z"},{"kind":"post","id":"s3","text":"c","at":"2026-10-22T15:03:01.000Z"},{"kind":"post","id":"s4","text":"d","at":"2026-10-22T15:04:00.000Z"}],"olderCount":0}"#.utf8))!.rows
let secPage = Board.RoomPage(rows: [secEdge[1], secEdge[3]], olderCount: 3, olderCursor: "c", held: false)
check(Board.withoutGone(secEdge, page: secPage).map(\.id) == ["s1", "s2", "s4"],
      "a row sorting before the page edge as text stays (s1, dated later); one sorting after it that the page lacks goes (s3): \(Board.withoutGone(secEdge, page: secPage).map(\.id))")
// A row with no time of its own cannot be placed against the span: kept.
let untimedGone = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"mz","text":"z","at":null}],"olderCount":0}"#.utf8))!.rows
check(Board.refreshRoom(archPg([3, 4], archived: 0).rows + untimedGone, older: (0, nil), page: archPg([3], archived: 0, older: 2, cursor: "c")).rows.map(\.id) == ["m3", "mz"],
      "a row with no time stays; the timed m4 the page dropped goes")
// The page reaches the start of the live part (olderCount 0): it carries every live row, so an older row it lacks goes too.
check(Board.refreshRoom(archPg([1, 2, 3], archived: 0).rows, older: (0, nil), page: archPg([2, 3], archived: 0)).rows.map(\.id) == ["m2", "m3"],
      "a page from the live start: the deleted first row goes")
// Review 6: a stored time not in Z (an offset) is compared by neither order safely: kept, never dropped.
let offsetRow = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"o1","text":"o","at":"2026-10-22T16:30:00+01:00"}],"olderCount":0}"#.utf8))!.rows
check(Board.withoutGone(offsetRow + archPg([4], archived: 0).rows, page: archPg([3], archived: 0, older: 2, cursor: "c")).map(\.id) == ["o1"],
      "a row whose stored time is not in Z stays; the Z row past the edge that the page lacks (m4) goes")
// Review 7: only the plain ISO-in-Z shape is compared as text.
check(Board.isoZ("2026-10-22T15:03:00Z") && Board.isoZ("2026-10-22T15:03:00.300Z"), "ISO in Z, with or without milliseconds")
check(!Board.isoZ("2026-10-22t15:03:00Z") && !Board.isoZ("+12026-10-22T15:03:00Z") && !Board.isoZ("2026-10-22T15:03:00+01:00")
      && !Board.isoZ("2026-10-22T15:03:00.3Z") && !Board.isoZ(""), "CONTROL: a lowercase t, a long year, an offset, short ms, nothing: not compared")
// Review 4: an empty page at the live start is an empty room (the last post deleted): every timed row goes.
let emptyRoom = Board.RoomPage(rows: [], olderCount: 0, olderCursor: nil, held: false)
check(Board.withoutGone(archPg([1, 2], archived: 0).rows + untimedGone, page: emptyRoom).map(\.id) == ["mz"],
      "an empty page at the live start empties the room of timed rows; an untimed row stays")
// Review 4: a page sharing no row with what is shown replaces it; that is still a drop for the list.
check(Board.roomRowsDropped(before: rows, after: gap.rows, merged: away), "a replace is still a drop for the list when the page is passed")
// Review 8: a replace where every row shown sorts after the page's edge and is not on it: still a drop.
let lateShown = archPg([5, 6], archived: 0).rows
let farPage = archPg([3], archived: 0, older: 2, cursor: "c")
check(Board.refreshRoom(lateShown, older: (0, nil), page: farPage).rows.map(\.id) == ["m3"], "premise: the page shares no row, so it replaces")
check(Board.roomRowsDropped(before: lateShown, after: farPage.rows, merged: farPage), "a replace of rows all past the edge is still a drop")
// The computer could not read the room's log (unread): nothing goes.
var unreadPage = archPg([3], archived: 0)
unreadPage.unread = true
check(Board.withoutGone(archPg([1, 2, 3], archived: 0).rows, page: unreadPage).count == 3, "a page the computer could not read takes nothing away")
// A paged page with no timed row has no span: nothing goes.
let noSpan = Board.RoomPage(rows: untimedGone, olderCount: 4, olderCursor: "c", held: false)
check(Board.withoutGone(archPg([1, 2], archived: 0).rows, page: noSpan).count == 2, "a paged page with no time to measure from takes nothing away")
// Review 3: a post gone from the middle is not the earlier pages dropped, so the list does not send the reader to the top.
let goneLast = archPg([3, 5], archived: 0, older: 2, cursor: "c")
check(!Board.roomRowsDropped(before: goneShown, after: goneRead.rows, merged: goneLast), "posts gone from a plain re-read are not a drop for the list")
check(Board.roomRowsDropped(before: goneShown, after: goneRead.rows), "CONTROL: compared without the page, they would be")
check(Board.roomRowsDropped(before: goneShown, after: Array(goneRead.rows.dropFirst()), merged: goneLast),
      "a row older than the page missing after the read is still a drop")
// Review 3: a Kosmos line (its id from the computer's key, "k|...") goes like a post when the page no longer carries it.
let noteRows = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"m3","text":"a","at":"2026-10-22T15:03:00.000Z"},{"kind":"note","text":"Dana joined","key":"2026-10-22T15:04:00.000Z|0","at":"2026-10-22T15:04:00.000Z"}],"olderCount":0}"#.utf8))!.rows
check(noteRows.count == 2 && noteRows[1].id.hasPrefix("k|"), "premise: the note's id is its key")
check(Board.withoutGone(noteRows, page: archPg([3], archived: 0, older: 2, cursor: "c")).map(\.id) == ["m3"], "a Kosmos line the page no longer carries goes")
// Review 2: a re-read after an archive move reaches the merge through refreshRoom, so a gone row goes there too. m1 and
// m2 archived (10 to 12), m4 deleted on the board, m5 new.
let movedGone = Board.archiveMoved(archPg([1, 2, 3, 4], archived: 10).rows, older: (0, nil), was: 10, page: archPg([3, 5], archived: 12))
check(movedGone?.rows.map(\.id) == ["m3", "m5"], "an archive move with a row deleted: the archived and the deleted both go: \(movedGone?.rows.map(\.id) ?? [])")

section("the Projects list: the real route's answer")
let projData = (try? Data(contentsOf: here.appendingPathComponent("projects.json"))) ?? Data()
let plist = Board.parseProjects(projData)
check(plist?.projects.count == 4 && plist?.agentsUnreadable == false, "the four projects parse")
let tree = Board.projectTree(plist?.projects ?? [], sort: .az)
check(tree.map { "\($0.depth):\($0.project.name)" } == ["0:Spring catalogue", "1:Cover shoot", "0:Website"],
      "the child sits under its parent, one level in, and the archived project is not in the tree: \(tree.map { "\($0.depth):\($0.project.name)" })")
check(Board.archivedProjects(plist?.projects ?? []).map { $0.name } == ["Old launch"], "the archived project has its own list")
let web = plist?.projects.first { $0.name == "Website" }
check(web.map { Board.projectWord($0, agentsUnreadable: false) } == .paused, "a paused project says Paused")
check(plist?.projects.first { $0.name == "Spring catalogue" }.map { Board.projectWord($0, agentsUnreadable: false) } == .some(nil),
      "nothing running: no word at all (#4730)")
check(plist?.projects.first { $0.name == "Spring catalogue" }?.description == "The print catalogue for March.", "the description")
check(plist?.projects.allSatisfy { $0.folderProblem == nil } == true, "a readable folder has no problem line")
let folders = Board.parseProjects(Data(#"{"projects":[{"id":"a","name":"A","folderState":{"state":"missing","because":"the folder is gone"}},{"id":"b","name":"B","folderState":{"state":"unreadable"}},{"id":"c","name":"C","folderState":{"state":"readable"}}]}"#.utf8))?.projects ?? []
check(folders.map { $0.folderProblem } == ["the folder is gone", "we cannot read this folder", nil], "an unreadable folder has a line, its own reason or the board's sentence: \(folders.map { $0.folderProblem })")

section("the status word, ranked as the board ranks it")
func proj(_ needs: Int = 0, q: Int = 0, working: Int = 0, restarting: Int = 0, paused: Bool = false, archived: Bool = false, name: String = "P", created: String? = nil, parent: String? = nil, id: String? = nil) -> Board.ProjectRow {
    Board.ProjectRow(id: id ?? name.lowercased(), name: name, description: "", unread: nil, parent: parent, archived: archived, archivedAt: nil, paused: paused,
                     createdAt: created.flatMap { Board.isoDate($0) }, members: [], folderProblem: nil, needsYou: needs, needsYouQuestions: q, working: working, restarting: restarting)
}
check(Board.projectWord(proj(2, q: 2, working: 1), agentsUnreadable: false) == .question, "only questions: the calm Question")
check(Board.projectWord(proj(2, q: 1, working: 1), agentsUnreadable: false) == .issue, "anything else that needs you: Issue")
check(Board.projectWord(proj(working: 1, paused: true), agentsUnreadable: false) == .paused, "Paused above Working")
// kosmos#7797: a hold for the person reads Question, needs no roster, and a member's Issue outranks it.
func held(_ needs: Int = 0, q: Int = 0, paused: Bool = false) -> Board.ProjectRow { var p = proj(needs, q: q, working: 1, paused: paused); p.heldForYou = 1; return p }
check(Board.projectWord(held(paused: true), agentsUnreadable: false) == .question, "a hold for you: Question, above Paused")
check(Board.projectWord(held(), agentsUnreadable: true) == .question, "and with the agents unreadable (the hold needs none)")
check(Board.projectWord(held(1, q: 0), agentsUnreadable: false) == .issue, "control: a member's Issue outranks it")
// kosmos#7918 (pjPillOf, #7916): every waiting question held until the person is back reads Question held, calm.
func heldQ(_ needs: Int, q: Int, held h: Int) -> Board.ProjectRow { var p = proj(needs, q: q, working: 1); p.needsYouHeld = h; return p }
check(Board.projectWord(heldQ(2, q: 2, held: 2), agentsUnreadable: false) == .questionHeld, "every question held: Question held")
check(Board.projectWordText(.questionHeld) == "Question held", "in the board's words")
check(Board.projectWord(heldQ(2, q: 2, held: 1), agentsUnreadable: false) == .question, "control: one of two held is still the plain Question")
check(Board.projectWord(heldQ(2, q: 1, held: 1), agentsUnreadable: false) == .issue, "control: an Issue among them is still Issue")
check(Board.projectWord(heldQ(2, q: 1, held: 2), agentsUnreadable: false) == .issue, "control: held counting all of needsYou still needs every one to be a question (the web's condition)")
check(Board.projectWord(heldQ(2, q: 2, held: 2), agentsUnreadable: true) == nil, "control: agents unreadable, no word at all (not Question held)")
var heldWithTask = heldQ(2, q: 2, held: 2); heldWithTask.heldForYou = 1
check(Board.projectWord(heldWithTask, agentsUnreadable: false) == .question, "#7916: a task held for your decision keeps the plain Question over held questions")
let heldParsed = Board.parseProjects(Data(#"{"projects":[{"id":"h","name":"H","summary":{"needsYou":1,"needsYouQuestions":1,"needsYouHeld":1}},{"id":"o","name":"O","summary":{"needsYou":1,"needsYouQuestions":1}},{"id":"t","name":"T","summary":{"needsYou":1,"needsYouQuestions":1,"needsYouHeld":true}}]}"#.utf8))?.projects ?? []
check(heldParsed.map { Board.projectWord($0, agentsUnreadable: false) } == [.questionHeld, .question, .question],
      "summary.needsYouHeld is read; a board older than #7916 (no field) and a non-number read the plain Question: \(heldParsed.map { Board.projectWord($0, agentsUnreadable: false) })")
// kosmos#10153 (pjPillOf): a repeating task waiting on the person for a missed run reads Missed run, calm, needs no roster.
func missedP(_ needs: Int = 0, q: Int = 0, paused: Bool = false) -> Board.ProjectRow { var p = proj(needs, q: q, working: 1, paused: paused); p.missedForYou = 1; return p }
check(Board.projectWord(missedP(paused: true), agentsUnreadable: false) == .missedRun && Board.projectWordText(.missedRun) == "Missed run", "a missed run waiting on you: Missed run, above Paused")
check(Board.projectWord(missedP(), agentsUnreadable: true) == .missedRun, "and with the agents unreadable (it needs none)")
check(Board.projectWord(missedP(1, q: 0), agentsUnreadable: false) == .issue, "control: a member's Issue outranks it")
var missedAndHeld = missedP(); missedAndHeld.heldForYou = 1
check(Board.projectWord(missedAndHeld, agentsUnreadable: false) == .question, "a task held for your decision outranks it")
var missedOverHeldQ = heldQ(2, q: 2, held: 2); missedOverHeldQ.missedForYou = 1
check(Board.projectWord(missedOverHeldQ, agentsUnreadable: false) == .question, "a missed run waiting keeps the plain Question over held questions")
let missedParsed = Board.parseProjects(Data(#"{"projects":[{"id":"m","name":"M","summary":{"missedForYou":2}},{"id":"n","name":"N","summary":{}}]}"#.utf8))?.projects ?? []
check(missedParsed.map { $0.missedForYou } == [2, 0], "summary.missedForYou is read; absent reads 0: \(missedParsed.map { $0.missedForYou })")
check(Board.projectWord(proj(working: 1, restarting: 1), agentsUnreadable: false) == .working, "Working above Restarting")
check(Board.projectWord(proj(restarting: 1), agentsUnreadable: false) == .restarting, "Restarting")
// kosmos#9011 (pjPillOf): built tasks waiting say so, last of all, and need no roster.
func built(working w: Int = 0, needs: Int = 0, paused: Bool = false) -> Board.ProjectRow { var p = proj(needs, working: w, paused: paused); p.builtWaiting = 2; return p }
check(Board.projectWord(built(), agentsUnreadable: false) == .builtWaiting && Board.projectWordText(.builtWaiting) == "Built but waiting", "built work waiting: Built but waiting")
check(Board.projectWord(built(), agentsUnreadable: true) == .builtWaiting, "and with the agents unreadable (the count needs none)")
check(Board.projectWord(built(working: 1), agentsUnreadable: false) == .working && Board.projectWord(built(needs: 1), agentsUnreadable: false) == .issue
      && Board.projectWord(built(paused: true), agentsUnreadable: false) == .paused, "control: Working, Issue and Paused outrank it")
let builtParsed = Board.parseProjects(Data(#"{"projects":[{"id":"b","name":"B","summary":{"builtWaiting":3}},{"id":"o","name":"O","summary":{}}]}"#.utf8))?.projects ?? []
check(builtParsed.count == 2 && builtParsed.map { Board.projectWord($0, agentsUnreadable: false) } == [.builtWaiting, nil], "summary.builtWaiting is read; a board that never sent it shows no word (#4730)")
check(Board.projectWord(proj(2, working: 1), agentsUnreadable: true) == nil, "agents unreadable: no word that could not be read")
check(Board.projectWord(proj(working: 1, paused: true), agentsUnreadable: true) == .paused, "a pause is the person's own setting, still shown")
check(Board.unreadBubble(nil) == nil && Board.unreadBubble(0) == nil && Board.unreadBubble(7) == "7" && Board.unreadBubble(150) == "99+", "the unread bubble's words")

section("the four orders, and the tree's edges")
let a = proj(name: "beta", created: "2026-10-01T00:00:00.000Z"), b = proj(name: "Alpha", created: "2026-10-03T00:00:00.000Z"), c = proj(name: "gamma")
check(Board.sortProjects([a, b, c], .newest).map { $0.name } == ["Alpha", "beta", "gamma"], "newest first; an undated project after every dated one")
check(Board.sortProjects([a, b, c], .oldest).map { $0.name } == ["beta", "Alpha", "gamma"], "oldest first; undated still last")
check(Board.sortProjects([a, b, c], .az).map { $0.name } == ["Alpha", "beta", "gamma"], "name A to Z, ignoring case")
// kosmos#7421 build 11 (Mona Lisa): the Projects sort button says Sort: <order>, and looks pressed off its default only.
check(Board.sortButtonLabel(Board.projectSortLabel(.az)) == "Sort: Name A to Z", "the Projects sort button says Sort: <order>, as Agents does")
check(Board.projectSortDefault == .newest && Board.ProjectSort(rawValue: "") == nil, "Projects' default is Newest first, and an unknown saved order is not a ProjectSort (the view falls back to the default)")
check(Board.sortProjects([a, b, c], .za).map { $0.name } == ["gamma", "beta", "Alpha"], "name Z to A")
check(Board.ProjectSort.allCases.map(Board.projectSortLabel) == ["Newest first", "Oldest first", "Name A to Z", "Name Z to A"], "the board's four labels, no update order")
let orphan = proj(name: "Orphan", parent: "gone")
let underArchived = proj(name: "Child", parent: "old")
let archivedParent = proj(archived: true, name: "Old")
check(Board.projectTree([orphan, underArchived, archivedParent], sort: .az).map { "\($0.depth):\($0.project.name)" } == ["0:Child", "0:Orphan"],
      "a child whose parent is gone or archived sits at the top level, never disappears")
let x = proj(name: "X", parent: "y", id: "x"), y = proj(name: "Y", parent: "x", id: "y")
check(Board.projectTree([x, y], sort: .az).map { $0.project.name } == ["X", "Y"], "a cycle shows each project once and hides none")

section("the tree's connector lines and the faces (kosmos#7269)")
// Root has two children (the second with its own child), then a second root with none.
let rt = proj(name: "Root", id: "rt"), k1 = proj(name: "Kid one", parent: "rt", id: "k1"), k2 = proj(name: "Kid two", parent: "rt", id: "k2")
let gk = proj(name: "Grandkid", parent: "k2", id: "gk"), solo = proj(name: "Solo", id: "solo")
let lined = Board.projectTree([solo, gk, k2, rt, k1], sort: .az)
check(lined.map { "\($0.depth):\($0.project.name):\($0.lastKid ? "L" : "-")\($0.hasKids ? "K" : "-")" }
      == ["0:Root:-K", "1:Kid one:--", "1:Kid two:LK", "2:Grandkid:L-", "0:Solo:--"],
      "the last of each parent's children stops its line; a parent with children shown under it starts one: \(lined.map { "\($0.depth):\($0.project.name):\($0.lastKid ? "L" : "-")\($0.hasKids ? "K" : "-")" })")
check(lined.map { $0.through } == [[], [], [], [], []], "Kid two is the last child, so no line runs past its grandchild")
let k3 = proj(name: "Kid zed", parent: "rt", id: "k3")
let ladder = Board.projectTree([solo, gk, k2, rt, k1, k3], sort: .az)
check(ladder.map { "\($0.project.name):\($0.through)" } == ["Root:[]", "Kid one:[]", "Kid two:[]", "Grandkid:[1]", "Kid zed:[]", "Solo:[]"],
      "a grandchild carries its grandparent's line on to Kid zed: \(ladder.map { "\($0.project.name):\($0.through)" })")
// Four levels: A > B (then a later sibling B2) > C (then C2) > D. D carries level 1 (B's line to B2) and level 2 (C's line to C2).
let la = proj(name: "A", id: "la"), lb = proj(name: "B", parent: "la", id: "lb"), lb2 = proj(name: "B2", parent: "la", id: "lb2")
let lc = proj(name: "C", parent: "lb", id: "lc"), lc2 = proj(name: "C2", parent: "lb", id: "lc2"), ld = proj(name: "D", parent: "lc", id: "ld")
let deep = Board.projectTree([ld, lc2, lc, lb2, lb, la], sort: .az)
check(deep.map { "\($0.project.name):\($0.through)" } == ["A:[]", "B:[]", "C:[1]", "D:[1, 2]", "C2:[1]", "B2:[]"],
      "every ancestor line that runs on is carried, at every depth: \(deep.map { "\($0.project.name):\($0.through)" })")
check(Board.projectTree([orphan, underArchived, archivedParent], sort: .az).allSatisfy { !$0.lastKid && !$0.hasKids },
      "a child lifted to the top level (parent gone or archived) draws no line and its old parent starts none")
check(Board.projectTree([x, y], sort: .az).allSatisfy { !$0.lastKid }, "a cycle's rows, both at the top, draw no line")
check(Board.faceBubbles(0) == (0, 0) && Board.faceBubbles(3) == (3, 0) && Board.faceBubbles(10) == (10, 0), "up to ten: every face, no +")
check(Board.faceBubbles(12) == (9, 3) && Board.faceBubbles(15) == (9, 6) && Board.faceBubbles(11) == (9, 2), "a crowd: nine faces and the rest as +N (Josh's +3 for twelve)")
check(Board.faceBubbles(5, room: 4) == (3, 2) && Board.faceBubbles(4, room: 4) == (4, 0) && Board.faceBubbles(3, room: 2) == (1, 2),
      "less room (large text, a deep row): fewer faces, the +N grows, the total always adds up")
check(Board.faceBubbles(-1) == (0, 0) && Board.faceBubbles(5, room: 0) == (0, 5), "nonsense in: never a negative or a lost member")

section("posting: the board's reading of the answer")
let pr = Board.roomPostRequest(mac: mac, project: "spring-catalogue", text: "  @dana how are pages 9 to 12?  ", replyTo: "m4")
let prBody = pr?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(pr?.httpMethod == "POST" && pr?.url?.absoluteString == "https://studio.kosmosplus.com/api/project/spring-catalogue/room", "a POST to that project's room")
check(prBody?["text"] as? String == "@dana how are pages 9 to 12?" && prBody?["reply_to"] as? String == "m4", "the words, trimmed, and the post it answers")
check(Board.roomPostRequest(mac: mac, project: "p", text: "   ") == nil, "nothing to post: nothing sent")
check(Board.roomPostRequest(mac: mac, project: "p", text: String(repeating: "a", count: 10001)) == nil, "over the board's limit: nothing sent")
func post(_ status: Int, _ json: String?) -> Board.RoomPostResult { Board.roomPostResult(status: status, body: json.map { Data($0.utf8) }) }
check(post(200, #"{"delivery":{"state":"placed","outcomes":{"dana":"placed"}}}"#) == .posted(note: nil), "kept")
check(post(200, #"{"delivery":{"state":"placed","outcomes":{},"ambiguousNote":"@da matched Dana and Dawn, so neither got it as a request."}}"#) == .posted(note: "@da matched Dana and Dawn, so neither got it as a request."), "kept, with the ambiguous @word's sentence")
check(post(200, #"{"delivery":{"state":"could_not","because":"there is no project by that name, so there is no room to post into"}}"#) == .refused("There is no project by that name, so there is no room to post into."), "refused: the computer's own sentence")
check(post(400, #"{"error":"that is not a name we can read"}"#) == .refused("That is not a name we can read."), "an error status: its sentence")
check(post(502, nil) == .unsure && post(0, nil) == .unsure, "no answer, or a server error with no sentence: it may have gone, never said to have failed")
check(post(200, "{}") == .unsure && post(200, nil) == .unsure && post(204, #"{"ok":true}"#) == .unsure, "#10063: a yes that says nothing of delivery may have been kept: unsure, never Not posted")
check(post(200, #"{"error":"that room is closed"}"#) == .refused("That room is closed."), "#10063: a yes that carries the computer's own refusal is still that refusal")
check(post(503, #"{"error":"the board is restarting"}"#) == .refused("The board is restarting."), "a server error WITH its own sentence is the board's refusal")
check(Board.roomPostLine(.refused("It is quiet hours.")) == "Not posted. It is quiet hours." && Board.roomPostLine(.unsure) == "Not confirmed. We could not tell whether it was posted." && Board.roomPostLine(.posted(note: nil)) == nil, "the bubble's words")

section("kosmos#10063: an empty newest page, and Kosmos lines with no key")
func roomPage(_ rowsJSON: String, older: Int = 0) -> Board.RoomPage {
    Board.parseRoom(Data(#"{"rows":["#.utf8) + Data(rowsJSON.utf8) + Data(#"],"olderCount":\#(older),"olderCursor":"c9"}"#.utf8))!
}
do {
    let shown = roomPage(#"{"kind":"post","id":"m1","at":"2026-12-01T10:00:00Z","from":"dana","text":"one"}"#).rows
    // Every row on the page is a kind this build does not draw.
    let unknown = roomPage(#"{"kind":"hologram","id":"h1","at":"2026-12-01T10:05:00Z"}"#, older: 4)
    check(unknown.rows.isEmpty && unknown.olderCount == 4, "the fixture: a page with rows, none of them drawn")
    let after = Board.refreshRoom(shown, older: (0, nil), page: unknown)
    check(after.rows.map { $0.id } == ["m1"] && after.older.cursor == nil, "an empty newest page leaves what is shown, and its cursor")
    // The control: a page of other rows, drawn, still replaces what is shown (the gap rule is as it was).
    let far = roomPage(#"{"kind":"post","id":"m9","at":"2026-12-01T11:00:00Z","from":"dana","text":"nine"}"#, older: 4)
    check(Board.refreshRoom(shown, older: (0, nil), page: far).rows.map { $0.id } == ["m9"], "a page with drawn rows and none in common still replaces")

    let note = #"{"kind":"note","at":"2026-12-01T10:01:00Z","text":"Dana joined the room."}"#
    let refused = #"{"kind":"refused","at":"2026-12-01T10:02:00Z","from":"kai","doing":"post","because":"it is not on this project"}"#
    let p1 = #"{"kind":"post","id":"m1","at":"2026-12-01T10:00:00Z","from":"dana","text":"one"}"#
    let p2 = #"{"kind":"post","id":"m2","at":"2026-12-01T10:03:00Z","from":"dana","text":"two"}"#
    // The newest page slides by one: the same two keyless lines are at other places on it, and m1 is now the one earlier
    // row (olderCount 1; at 0 the page would be the whole room, and m1 deleted: kosmos#10664).
    let first = roomPage([p1, note, refused].joined(separator: ","))
    let slid = roomPage([note, refused, p2].joined(separator: ","), older: 1)
    let merged = Board.refreshRoom(first.rows, older: (0, nil), page: slid).rows
    check(merged.count == 4 && merged.filter { $0.kind == .kosmos }.count == 2, "keyless Kosmos lines keep their identity when the page slides: \(merged.count) rows, \(merged.filter { $0.kind == .kosmos }.count) Kosmos lines")
    // Two lines alike in time, kind and words on one page stay two rows with two ids; another line's words make another id.
    let twin = roomPage([note, note].joined(separator: ","))
    check(twin.rows.count == 2 && Set(twin.rows.map { $0.id }).count == 2, "two like lines on one page have two ids")
    // Each alone on its page, so at the same place: the id comes from the words, not the place.
    let alone = roomPage(note).rows.first?.id, other = roomPage(#"{"kind":"note","at":"2026-12-01T10:01:00Z","text":"Kai joined the room."}"#).rows.first?.id
    check(alone != nil && other != nil && alone != other, "other words at the same time and place: another id")
    check(alone == first.rows.first(where: { $0.kind == .kosmos })?.id, "the same line at another place on a page: the same id")
    // An outside message WITH an id, ahead of a like one with none, does not count toward that one's order.
    let ext = #"{"kind":"external","at":"2026-12-01T10:04:00Z","from":"dana","text":"one"}"#
    let extWithId = #"{"kind":"external","id":"x-1","at":"2026-12-01T10:04:00Z","from":"dana","text":"one"}"#
    let lone = roomPage(ext).rows.first?.id, beside = roomPage([extWithId, ext].joined(separator: ",")).rows.last?.id
    check(lone != nil && lone == beside && !(beside ?? "").hasSuffix("|#1"), "a row with its own id never changes a keyless line's id: \(beside ?? "none")")
    // A line WITH the computer's key keeps exactly that key as its identity, as before.
    let keyed = roomPage(#"{"kind":"note","key":"n|42","at":"2026-12-01T10:01:00Z","text":"Dana joined the room."}"#)
    check(keyed.rows.first?.id == "k|n|42", "a keyed line's id is its key: \(keyed.rows.first?.id ?? "none")")

    // kosmos#10664 on these pages: what a re-read takes out of an open room.
    // A paged page with no row this build draws, timed rows shown: they stay, and the list counts no drop.
    let drawnNothing = Board.refreshRoom(first.rows, older: (0, nil), page: unknown)
    check(first.rows.count == 3 && drawnNothing.rows.map { $0.id } == first.rows.map { $0.id }, "kosmos#10664: a paged page with no drawn row takes nothing out: \(drawnNothing.rows.count) of 3 stay")
    check(!Board.roomRowsDropped(before: first.rows, after: drawnNothing.rows, merged: unknown), "kosmos#10664: and the list counts no drop")
    // At the live start the page is the whole room, drawn or not: what it lacks is gone, as reopening the room shows.
    let wholeRoom = roomPage(#"{"kind":"hologram","id":"h1","at":"2026-12-01T10:05:00Z"}"#)
    check(wholeRoom.olderCount == 0 && Board.refreshRoom(first.rows, older: (0, nil), page: wholeRoom).rows.isEmpty, "kosmos#10664: a page at the live start that carries none of the rows shown takes them all out")
    // Keyless lines: at another place on a paged page the line is the same row and stays; one the page lacks goes.
    let p0 = #"{"kind":"post","id":"m0","at":"2026-12-01T09:59:00Z","from":"dana","text":"zero"}"#
    let keyless = roomPage([p0, p1, note, refused, p2].joined(separator: ",")).rows
    let reread = Board.refreshRoom(keyless, older: (0, nil), page: roomPage([p1, note, refused, p2].joined(separator: ","), older: 1))
    check(keyless.count == 5 && reread.rows.map { $0.id } == keyless.map { $0.id }, "kosmos#10664: keyless lines the page carries at other places stay: \(reread.rows.count) of 5")
    let noteGone = roomPage([p1, refused, p2].joined(separator: ","), older: 1)
    let lessNote = Board.refreshRoom(keyless, older: (0, nil), page: noteGone).rows
    check(lessNote.map { $0.id } == keyless.map { $0.id }.filter { $0 != alone }, "kosmos#10664: a keyless line the page lacks goes, and only it: \(lessNote.count) of 5")
    check(!Board.roomRowsDropped(before: keyless, after: lessNote, merged: noteGone), "kosmos#10664: and it is not a drop for the list")
    // Two like keyless lines past the edge, one removed: one row is left, under the first one's id.
    let twins = roomPage([p1, note, note, p2].joined(separator: ",")).rows
    let oneTwin = Board.refreshRoom(twins, older: (0, nil), page: roomPage([p1, note, p2].joined(separator: ","), older: 1)).rows
    check(twins.count == 4 && oneTwin.map { $0.id } == ["m1", alone ?? "", "m2"], "kosmos#10664: one of two like keyless lines removed leaves one: \(oneTwin.count) of 4")
}

section("a room notification opens its room")
let coordinator = URL(string: "https://login.kosmosplus.com")!
// The notice as the extension leaves it: `projectId` is written there from the computer's answer (PhoneNotice.withRoom;
// the relay's push never carries it, which ios/LogicTests/main.swift checks from the relay's own payload shape).
let roomPush: [AnyHashable: Any] = ["kind": "posted", "projectId": "springcatalogue", "address": "Studio.KosmosPlus.com", "session": "eli", "id": "post:m4"]
check(PushBridge.roomToOpen(fromNotification: roomPush, coordinator: coordinator) == PushBridge.RoomTarget(host: "studio.kosmosplus.com", project: "springcatalogue"), "a posted push names its computer and project")
var other = roomPush; other["kind"] = "replied"
check(PushBridge.roomToOpen(fromNotification: other, coordinator: coordinator) == nil, "CONTROL: any other kind opens as before (the agent)")
var bad = roomPush; bad["projectId"] = "../x"
check(PushBridge.roomToOpen(fromNotification: bad, coordinator: coordinator) == nil, "a project id the board cannot have opens nothing natively")
var far = roomPush; far["address"] = "evil.example.com"
check(PushBridge.roomToOpen(fromNotification: far, coordinator: coordinator) == nil, "an address outside Kosmos+ opens nothing")
check(PushBridge.roomBoardURL(PushBridge.RoomTarget(host: "studio.kosmosplus.com", project: "springcatalogue"))?.absoluteString == "https://studio.kosmosplus.com/?tab=projects&project=springcatalogue", "the board's room page, for a computer the app does not keep")
let repo = URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? ".")
let manager = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/PushNotificationManager.swift"), encoding: .utf8)) ?? ""
let content = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ContentView.swift"), encoding: .utf8)) ?? ""
if let r = manager.range(of: "PushBridge.roomToOpen("), let b = manager.range(of: "PushBridge.boardURL(") {
    check(r.lowerBound < b.lowerBound, "the room is asked about before the agent's page, so a room tap is never sent to the agent")
} else { check(false, "the tap handler asks about the room and the board") }
let studio = PushBridge.RoomTarget(host: "studio.kosmosplus.com", project: "springcatalogue")
check(PushBridge.roomOpening(studio, keptAddress: "Studio.KosmosPlus.com") == .native(studio), "the computer the app keeps: the native room (address without case)")
check(PushBridge.roomOpening(studio, keptAddress: "home.kosmosplus.com") == .board(URL(string: "https://studio.kosmosplus.com/?tab=projects&project=springcatalogue")!), "CONTROL: another computer: the board's room page on that computer")
check(PushBridge.roomOpening(studio, keptAddress: nil) == .board(URL(string: "https://studio.kosmosplus.com/?tab=projects&project=springcatalogue")!), "no kept computer: the board's room page")
check(content.contains("PushBridge.roomOpening(target, keptAddress:"), "ContentView decides through roomOpening")

section("By project's key (kosmos#7421)")
// kosmos#7342 (Mona Lisa): a Mentions-only or Muted project (the board's notify, #7210) is quiet: its row's bubble is grey,
// since its count adds nothing to the Projects tab. "all" or none is not.
let notifyRows = Board.parseProjects(Data(#"{"projects":[{"id":"m","name":"M","notify":"muted"},{"id":"n","name":"N","notify":"mentions"},{"id":"a","name":"A","notify":"all"},{"id":"x","name":"X"}]}"#.utf8))?.projects ?? []
check(notifyRows.map(\.quiet) == [true, true, false, false], "a muted or mentions-only project is quiet; all and none are not")
// kosmos#7489: the native New project form: a name is enough; one POST /api/projects; the board's answer read honestly.
let npMac = URL(string: "https://studio.kosmosplus.com")!
check(!NewProject.canCreate(NewProject.Draft(name: "   ")) && NewProject.canCreate(NewProject.Draft(name: "Lease")), "a name (not blank) is enough to create")
let npReq = NewProject.request(mac: npMac, draft: NewProject.Draft(name: " Henderson lease ", description: ""))
let npBody = npReq?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(npReq?.httpMethod == "POST" && npReq?.url?.path == "/api/projects" && npBody?["name"] as? String == "Henderson lease" && npBody?["description"] == nil,
      "Create sends the trimmed name to the board's own route, and no empty description")
check(NewProject.request(mac: npMac, draft: NewProject.Draft(name: "")) == nil, "nothing is sent without a name")
// kosmos#11189: a team's project says which team it came from; an ordinary one sends nothing new.
check(NewProject.body(NewProject.Draft(name: "Month-End Close", description: "", fromTeam: "month-end-close"))["fromTeam"] as? String == "month-end-close", "a team's project carries the team's key")
check(Set(NewProject.body(NewProject.Draft(name: "Lease", description: "Sign it")).keys) == ["name", "description"], "an ordinary project sends only its name and description")
check(Set(NewProject.body(NewProject.Draft(name: "Lease", fromTeam: "")).keys) == ["name"], "an empty team key is not sent")
check(NewProject.result(sent: true, status: 200, body: Data(#"{"id":"henderson-lease","project":{}}"#.utf8)) == .made(id: "henderson-lease"), "made: the new project's id")
check(NewProject.result(sent: true, status: 400, body: Data(#"{"error":"A project with that name already exists."}"#.utf8)) == .refused("A project with that name already exists."), "a refusal is the board's own sentence")
check(NewProject.result(sent: true, status: 0, body: nil) == .unknown && NewProject.result(sent: true, status: 502, body: nil) == .unknown, "no answer, or a server error with no sentence, may have made it: unknown")
// kosmos#8791: a step-up refusal is its own outcome (Sign in again), with Kosmos+'s words or ours.
check(NewProject.result(sent: true, status: 403, body: Data(#"{"code":"step_up_required","error":"Sign in again first."}"#.utf8)) == .signInAgain("Sign in again first."), "new project: step-up with Kosmos+'s words")
check(NewProject.result(sent: true, status: 403, body: Data(#"{"code":"step_up_required"}"#.utf8)) == .signInAgain(NewProject.stepUpWords), "new project: step-up with no words: ours")
check(NewProject.result(sent: true, status: 403, body: Data(#"{"error":"Not allowed."}"#.utf8)) == .refused("Not allowed."), "CONTROL: a 403 without the step-up code stays a plain refusal")
// kosmos#8837: a plain refusal is tidied as New Agent's is; one already a sentence (line above, and the 400 case) is unchanged.
check(NewProject.result(sent: true, status: 400, body: Data(#"{"error":"a project with that name already exists"}"#.utf8)) == .refused("A project with that name already exists."), "#8837: a lower-case refusal reads as a sentence")
check(NewProject.result(sent: true, status: 400, body: Data(#"{"error":"  give the project a name  "}"#.utf8)) == .refused("Give the project a name."), "#8837: and its spaces are trimmed")
check(NewProject.stepUpWords == NewAgent.stepUpWords, "#8837: one step-up sentence for both sheets")
check(NewProject.result(sent: false, status: 0, body: nil) == .refused(NewProject.fallback), "nothing sent: certainly not made")
let firsts = Board.firstProjects(Board.parseProjects(Data(#"{"projects":[{"id":"z","name":"Zeta","agents":[{"sessionName":"a"}]},{"id":"b","name":"beta","agents":[{"sessionName":"a"},{"sessionName":"c"}]}]}"#.utf8)))
let agentsSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/AgentsView.swift"), encoding: .utf8)) ?? ""
let clientSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/BoardClient.swift"), encoding: .utf8)) ?? ""
// kosmos#7529: a starred star is the bright gold, and the row's small star draws the same.
// kosmos#8706 (the board's #8705): no outline, except the starGold edge under Increase Contrast; and a burst on the press
// that starred, never under Reduce Motion.
check(agentsSrc.contains("static let starFill = pair(0xe3b341, 0xe3b341)") && agentsSrc.contains("Image(systemName: \"star.fill\").foregroundColor(Palette.starFill)")
      && agentsSrc.contains("if contrast == .increased { Image(systemName: \"star\").foregroundColor(Palette.starGold) }")
      && agentsSrc.components(separatedBy: "Image(systemName: \"star\").foregroundColor(Palette.starGold)").count == 2
      && agentsSrc.contains("if starred { StarredStar(burst: starBurst, reach: 0.6).font(.caption2)"),
      "kosmos#8706: the starred star is the bright gold with no outline (the deep gold edge only under Increase Contrast), in the header and beside a name")
check(agentsSrc.contains("guard let b, b.id != played, b.fresh(), StarBurstsPlayed.schedule(b.id, place, by: token) else { return }")
      && (agentsSrc.range(of: "played = id").map { agentsSrc[$0.upperBound...].prefix(600).contains("if reduceMotion { _ = StarBurstsPlayed.start(id, place, by: token); return }") } ?? false)
      && agentsSrc.contains("let wait = b.remaining()")
      && agentsSrc.contains("guard played == id, StarBurstsPlayed.start(id, place, by: token) else { return }") && agentsSrc.contains("starBurst: client.burst(for: agent.session)")
      && agentsSrc.contains("toggleStar(agent.session, burstDelay: swiped ? 0.25 : 0.35)"),
      "kosmos#8706: the row's star is wired to the press that starred it, gated on Reduce Motion and freshness in the view, and a long-press star waits for the menu (source check)")
check(!agentsSrc.contains("Section(footer:") && !agentsSrc.contains("set up on your computer"), "kosmos#7528: the Agents list has no footer line (Josh 10-28)")
// Wiring guards (source checks, not behaviour): the order reaches the list with the person's stars, re-sorted only where
// the list re-sorts, so starred agents stay on top and rows never move under a thumb (review 1 blocker).
check(clientSrc.contains("Board.agentOrder(rows, sort: agentSort, projects: sortProjects, stars: known)") && clientSrc.contains("Board.agentOrder(agents, sort: sort, projects: projects, stars: shownStars)"), "kosmos#7421: the chosen order is applied with the stars, on a re-sort and when picked")
// kosmos#7532: nothing drawn behind the arrows (SortButtonLabel's body, up to the next struct), only the heavier weight.
let sortLabelBody = agentsSrc.components(separatedBy: "struct SortButtonLabel: View {").dropFirst().first?.components(separatedBy: "\nstruct ").first ?? ""
check(!sortLabelBody.isEmpty && !sortLabelBody.contains(".background(") && !sortLabelBody.contains("Circle(") && sortLabelBody.contains(".font(.body.weight(pressed ? .semibold : .regular))"), "kosmos#7532: the sort button has no circle behind it; a non-default sort shows in the heavier arrows")
check(clientSrc.contains("agents = Board.agentOrder(Board.sorted(Board.parseAgents(Data(sample.utf8)) ?? []), sort: agentSort, projects: sortProjects, stars: shownStars)"), "kosmos#7532 (Mona Lisa): the Debug sample agents come in the chosen order, as a real read does, so a shot shows the sort")
check(agentsSrc.contains("client.setAgentSort(sortChoice, projects: projectNames)") && agentsSrc.contains("ForEach(client.agents)"), "kosmos#7421: the Agents list shows the client's order and hands it the person's pick")
// kosmos#7034 wiring guards (source checks): the row stars by a swipe, a long press and a VoiceOver action, and shows it.
check(agentsSrc.contains(".swipeActions(edge: .leading, allowsFullSwipe: true) { starButton(agent, swiped: true) }") && agentsSrc.contains(".contextMenu { starButton(agent, swiped: false) }") && agentsSrc.contains("starred: client.isStarred(agent.session)"),
      "kosmos#7034: a row is starred by a swipe (VoiceOver offers it) or a long press, and shows its star")
// kosmos#8246 (Josh's pick 5): the swipe's star clicks, the long-press menu's same button does not.
check(agentsSrc.contains("if swiped { Haptics.snapped() }") && agentsSrc.contains("private func starButton(_ agent: Board.Agent, swiped: Bool) -> some View")
      && !agentsSrc.contains(".contextMenu { starButton(agent, swiped: true) }"),
      "kosmos#8246: only the swipe's star or unstar clicks")
// kosmos#8246 rounds 4 and 5: every haptic must be in the Release build. Each line that fires one (or counts a sign-in
// failure) in these five files sits outside any #if branch that only DEBUG builds keep.
do {
    func debugOnlyLines(_ src: String, _ isTarget: (String) -> Bool) -> (seen: Int, inDebug: Int) {
        // One entry per open #if, for the branch now being read: 1 kept only in DEBUG builds, -1 kept only in Release
        // (an `!DEBUG` condition, whose #else is DEBUG-only), 0 neither.
        func kind(_ cond: String) -> Int { cond.contains("!DEBUG") ? -1 : cond.contains("DEBUG") ? 1 : 0 }
        var open: [Int] = []; var seen = 0; var inDebug = 0
        for line in src.components(separatedBy: "\n") {
            let s = line.trimmingCharacters(in: .whitespaces)
            if s.hasPrefix("#if ") { open.append(kind(s)) }
            else if s.hasPrefix("#elseif") { if !open.isEmpty { open[open.count - 1] = kind(s) } }
            else if s == "#else" { if let k = open.last { open[open.count - 1] = k == -1 ? 1 : 0 } }
            else if s == "#endif", !open.isEmpty { open.removeLast() }
            else if isTarget(s) { seen += 1; if open.contains(1) { inDebug += 1 } }
        }
        return (seen, inDebug)
    }
    let hit = { (s: String) in s.contains("Haptics.") || s.contains("failures += 1") || s.contains("failedSeen = Board.failedPendingIDs(pending)") }
    var seen = 0; var inDebug = 0
    for f in ["ChatView", "RoomView", "AgentsView", "SignInView", "ProjectsView"] {
        let src = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/\(f).swift"), encoding: .utf8)) ?? ""
        let r = debugOnlyLines(src, hit); seen += r.seen; inDebug += r.inDebug
    }
    check(seen >= 10 && inDebug == 0, "kosmos#8246: every haptic call and the sign-in failure count are outside DEBUG-only code (\(seen) seen, \(inDebug) inside)")
    // CONTROL: the same reader does see a line inside a DEBUG block, and an #else branch of one as Release.
    let probe = debugOnlyLines("#if DEBUG\nHaptics.x()\n#else\nHaptics.y()\n#endif\n#if DEBUG && canImport(UIKit)\nHaptics.z()\n#endif\n#if !DEBUG\nHaptics.r()\n#else\nHaptics.d()\n#endif", hit)
    check(probe.seen == 5 && probe.inDebug == 3, "kosmos#8246 CONTROL: the DEBUG reader flags DEBUG blocks and an !DEBUG block's #else, not Release branches")
}
// kosmos#7419: the long-press sheet. The seven quick reactions in Mona Lisa's order, each one the board's own (the 80 the
// phone keeps as ComposerExtras.emoji, PJ_EMOJI); every message long-press opens the sheet, and no reaction menu is left.
check(Board.quickReactions == ["👍", "❤️", "🔥", "😂", "👀", "✅", "🎉"], "kosmos#7419: the sheet's seven quick reactions, Josh's three first")
let composerLogicSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ComposerLogic.swift"), encoding: .utf8)) ?? ""
check(!composerLogicSrc.isEmpty && Board.quickReactions.allSatisfy { composerLogicSrc.contains("\"\($0)\"") }, "kosmos#7419: each quick reaction is one of the board's 80 (More offers the same list)")
let sheetChat = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ChatView.swift"), encoding: .utf8)) ?? ""
// kosmos#7034 build 11 (Mona Lisa), as kosmos#10800 (Josh 12-11) folded it: the chat's "..." menu has Star or Unstar, the
// same save as the row swipe, only once the stars are known; a starred agent's name has the gold star (the header burst on
// it). Search and the profile are the menu's other two items; the room's menu has search and Project info.
if let bar = sheetChat.range(of: "ToolbarItem(placement: .navigationBarTrailing) {\n                Menu {"),
   let end = sheetChat.range(of: ".accessibilityIdentifier(\"chat-more\")", range: bar.upperBound..<sheetChat.endIndex) {
    let menu = String(sheetChat[bar.upperBound..<end.lowerBound])
    // kosmos#11485: Mute or Unmute notifications sits between Star and Talk (kosmos#11644), then Search.
    let order = ["if client.canStar {", "if client.canMute {", "toggleTalk()", "Search this chat", "Profile and AI settings"].compactMap { menu.range(of: $0)?.lowerBound }
    check(order.count == 5 && order == order.sorted() && menu.contains("await client.toggleStar(agent.session, burstDelay: 0.35)")
          && menu.contains("UIAccessibility.post(notification: .announcement, argument: note)")
          && menu.contains("(starred ? \"Unstar\" : \"Star\")") && sheetChat.contains(".accessibilityLabel(\"More for \\(shown.name)\")")
          && !menu.contains(".disabled(") && sheetChat.contains("await client.readStarsIfUnknown()")
          && sheetChat.contains("if starred { StarredStar(place: \"header\", burst: client.burst(for: agent.session))")
          && sheetChat.components(separatedBy: "ToolbarItem(placement: .navigationBarTrailing)").count == 2,
          "kosmos#10800: one \"...\" menu in the chat's bar (Star only once the stars are known, then Mute, Talk, Search, Profile), its failed save said, the gold star before the name")
} else { check(false, "kosmos#10800: the chat's \"...\" menu (not found)") }
// kosmos#10800 (Josh 12-11 08:00): the chat's title draws the name only; the status is its VoiceOver value.
if let t = sheetChat.range(of: "    private var title: some View {"), let e = sheetChat.range(of: "    private var titleValue: String {", range: t.upperBound..<sheetChat.endIndex) {
    let body = String(sheetChat[t.upperBound..<e.lowerBound])
    check(!body.contains("toneWord") && !body.contains("statusWord") && body.components(separatedBy: "Text(").count == 2
          && sheetChat.contains(".accessibilityValue(titleValue)"), "kosmos#10800: the title draws only the name, and VoiceOver hears the status")
} else { check(false, "kosmos#10800: the title draws only the name (not found)") }
let barRoom = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
check(barRoom.contains("Label(\"Search this room\", systemImage: \"magnifyingglass\")") && barRoom.contains("Label(\"Project info\", systemImage: \"info.circle\")")
      && barRoom.contains(".accessibilityIdentifier(\"room-more\")") && barRoom.components(separatedBy: "ToolbarItem(placement: .navigationBarTrailing)").count == 2,
      "kosmos#10800: the room's bar has one \"...\" menu with search and Project info")
let sheetRoom = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
let sheetSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ComposerExtras.swift"), encoding: .utf8)) ?? ""
// kosmos#7530: the keyboard goes down before the sheet is set to open (a sheet opened with it up sat behind it).
if let host = sheetSrc.range(of: "struct MessageActionsHost"), let open = sheetSrc.range(of: ".environment(\\.openMessageActions) { t in", range: host.upperBound..<sheetSrc.endIndex), let small = sheetSrc.range(of: "detent = small(t)\n", range: open.upperBound..<sheetSrc.endIndex), let set = sheetSrc.range(of: "target = t\n", range: small.upperBound..<sheetSrc.endIndex) {
    check(sheetSrc.range(of: "#selector(UIResponder.resignFirstResponder)", range: open.upperBound..<set.lowerBound) != nil, "kosmos#7530: a long press puts the keyboard away before it opens the sheet")
} else { check(false, "kosmos#7530: a long press puts the keyboard away before it opens the sheet (not found)") }
// kosmos#7419 build 11 (Mona Lisa): the pressed message stays lit above the chat's own dim (the system's is off at the
// small height), cut out on the bubble's own shape in every bubble kind; nothing (no ring) is drawn on the bubble.
let litSrcs = ["ChatView.swift", "ChatFiles.swift", "ChatChoices.swift", "RoomView.swift"].map { (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/" + $0), encoding: .utf8)) ?? "" }
check(litSrcs.allSatisfy { $0.contains(".overlay(PressedBubbleMark())") }, "kosmos#7419: every bubble kind marks where it is for the lit dim")
check(sheetSrc.contains("presentationBackgroundInteraction(voiceOver ? .disabled : .enabled(upThrough: small))") && sheetSrc.contains("transformAnchorPreference(key: PressedBubbleKey.self") && sheetSrc.contains("FillStyle(eoFill: true)") && sheetSrc.contains("close: { panel = nil; target = nil }"),
      "kosmos#7419: at the small height (VoiceOver off) the chat draws its own dim with the pressed bubble cut out, the visible area joining the rows' preference, and a tap on it closes the sheet")
check(!sheetSrc.contains("PressedRing") && litSrcs.allSatisfy { !$0.contains("PressedRing") }, "kosmos#7419: no ring is drawn on the pressed message (gold is only a reaction already the person's)")
check(sheetChat.components(separatedBy: ".messageActions(").count - 1 == 2 && sheetRoom.components(separatedBy: ".messageActions(").count - 1 == 1,
      "kosmos#7419: the chat bubble, the files bubble and the room's post open the sheet on a long press")
check(!sheetChat.contains("Button(\"React with \" + e)") && !sheetRoom.contains("Button { react(\"👍\") }"), "kosmos#7419: no reaction menu is left beside the sheet")
check(sheetSrc.contains("ForEach(ComposerExtras.emoji, id: \\.self) { e in cell(e) }") && sheetSrc.contains("count: 8)")
      && sheetSrc.contains("\"More reactions\"") && sheetSrc.contains("\"Copy text\"") && sheetSrc.contains("highPriorityGesture(LongPressGesture(minimumDuration: 0.5)"),
      "kosmos#7419: More shows the board's 80 eight to a row; Copy text; a half-second press that a lifted finger cannot turn into a tap")
check(sheetChat.components(separatedBy: ".messageActionsHost()").count - 1 == 1 && sheetRoom.components(separatedBy: ".messageActionsHost()").count - 1 == 1
      && sheetSrc.contains(".presentationDetents([small(t), .large], selection: $detent)") && sheetSrc.contains("onDismiss: { let run = afterClose"),
      "review 1: one sheet per chat and per room; More resizes through a chosen detent; Reply runs once the sheet has gone")
check(sheetChat.contains(".accessibilityElement(children: .ignore)\n        // kosmos#7419 review 3") && sheetChat.contains(".messageActionsAccessibility("),
      "review 3: VoiceOver gets Message actions on the chat bubble's own element, after the one that drops its children's")
let filesSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ChatFiles.swift"), encoding: .utf8)) ?? ""
check(filesSrc.contains("if let sheet, let openSheet { Button(\"Message actions\") { openSheet(sheet) } }") && sheetChat.contains("sheet: MessageActionTarget("),
      "review 4: on a message with files, VoiceOver offers Message actions on each card (the container's own is never offered)")
check(firsts["a"] == "beta" && firsts["c"] == "beta" && firsts["z"] == nil, "an agent's first project is its project names A to Z, without case")
// kosmos#7420 (shift-left): reaction rows wrap (FlowLayout), never one HStack row that can be wider than the screen and
// widen the whole thread, pushing every bubble off its margin. Wiring guards (source checks).
func after(_ src: String, _ marker: String) -> String { src.range(of: marker).map { String(src[$0.upperBound...].prefix(900)) } ?? "" }
let chatPills = after(sheetChat, "struct ReactionPills: View {"), roomPills = after(sheetRoom, "private var reactions: some View {")
check(chatPills.contains("FlowLayout(spacing: 6, trailing: trailing, rowSpacing: toggle == nil ? 6 : 0)") && !chatPills.contains("HStack(spacing: 6)") && roomPills.contains("FlowLayout(spacing: 6, trailing: mine)") && !roomPills.contains("HStack(spacing: 6)") && sheetChat.components(separatedBy: "trailing: mine)").count - 1 == 2,
      "kosmos#7420: the chat's and the room's reactions wrap, never one row wider than the screen; under your own messages each line sits right (review 1)")
let flowSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ChatChoices.swift"), encoding: .utf8)) ?? ""
let pillsStruct = sheetChat.range(of: "struct ReactionPills: View {").map { String(sheetChat[$0.upperBound...].prefix(2500)) } ?? ""
check(flowSrc.contains("row.y + row.height + (rowSpacing ?? spacing)") && pillsStruct.contains(".padding(.vertical, 3)\n                            .frame(minWidth: 44, minHeight: 44)"), "kosmos#7420 (Mona Lisa 10-29): tappable reaction lines touch at their 44 pt tap areas, with no gap added on top; the tap area stays 44 pt")
check(flowSrc.contains("x + w > width + 0.5"), "kosmos#7420 review 2: a row wraps only past half a point of slack, so rounded bounds never push its last item onto an uncounted line")

section("an agent's notification opens its chat natively (kosmos#7418)")
// Josh 10-27: a message notification opened the board's old agent page. Every kind the board sends that names an agent
// (engine/phonenotify.js KINDS: needs_you, replied, ready, and a posted one the extension could not place in a room).
for kind in ["needs_you", "replied", "ready", "posted"] {
    let push: [AnyHashable: Any] = ["kind": kind, "address": "Studio.KosmosPlus.com", "session": "eli", "agent": "Eli", "id": "x"]
    check(PushBridge.agentToOpen(fromNotification: push, coordinator: coordinator) == PushBridge.AgentTarget(host: "studio.kosmosplus.com", session: "eli", name: "Eli"), "a \(kind) push names its computer and agent")
}
var nameless: [AnyHashable: Any] = ["kind": "replied", "address": "studio.kosmosplus.com", "session": "eli-2", "agent": "An agent"]
check(PushBridge.agentToOpen(fromNotification: nameless, coordinator: coordinator)?.name == "Eli-2", "the board's \"An agent\" stand-in reads as the session instead")
nameless["agent"] = nil
check(PushBridge.agentToOpen(fromNotification: nameless, coordinator: coordinator)?.name == "Eli-2", "no name at all: the session")
var badAgent = roomPush; badAgent["kind"] = "replied"; badAgent["session"] = "../eli"
check(PushBridge.agentToOpen(fromNotification: badAgent, coordinator: coordinator) == nil, "a session the board cannot have opens nothing natively")
var farAgent = roomPush; farAgent["kind"] = "replied"; farAgent["address"] = "evil.example.com"
check(PushBridge.agentToOpen(fromNotification: farAgent, coordinator: coordinator) == nil, "an address outside Kosmos+ opens nothing")
let eli = PushBridge.AgentTarget(host: "studio.kosmosplus.com", session: "eli", name: "Eli")
check(PushBridge.agentOpening(eli, shownAddress: "Studio.KosmosPlus.com", coordinator: coordinator) == .native(eli), "the computer the app shows: the native chat (address without case)")
check(PushBridge.agentOpening(eli, shownAddress: "home.kosmosplus.com", coordinator: coordinator) == .board(URL(string: "https://studio.kosmosplus.com/?tab=detail&agent=eli")!), "CONTROL: another computer: that computer's board page for the agent, as before")
check(PushBridge.agentOpening(eli, shownAddress: nil, coordinator: coordinator) == .board(URL(string: "https://studio.kosmosplus.com/?tab=detail&agent=eli")!), "no computer shown yet: the board page")
if let r = manager.range(of: "PushBridge.roomToOpen("), let a = manager.range(of: "PushBridge.agentToOpen("), let b = manager.range(of: "PushBridge.boardURL(") {
    check(r.lowerBound < a.lowerBound && a.lowerBound < b.lowerBound, "the tap asks about the room, then the agent's chat, and only then the board page")
} else { check(false, "the tap handler asks about the room, the agent and the board") }
check(content.contains("PushBridge.agentOpening(target, shownAddress: board.switcherShown"), "ContentView decides through agentOpening, against the computer the app shows")
let agentsSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/AgentsView.swift"), encoding: .utf8)) ?? ""
check(agentsSource.contains(".onChange(of: agentRequest) { _ in openRequested() }") && agentsSource.contains("openRequested()   // kosmos#7418"), "the Agents tab opens a request when it arrives and when the tab first shows (a cold launch)")
// Josh 20:43: a Splinter notice must never open Shredder (neighbours by name): the session is matched whole.
let splinterPush: [AnyHashable: Any] = ["kind": "replied", "address": "studio.kosmosplus.com", "session": "claudebot", "agent": "Splinter"]
check(PushBridge.agentToOpen(fromNotification: splinterPush, coordinator: coordinator)?.session == "claudebot", "a notice opens exactly the agent that sent it (its session, whole)")
check(agentsSource.contains("client.agents.first(where: { $0.session == target.session })"), "the Agents tab finds the notice's agent by its whole session, never a position or a prefix")
// Review 2: the agentToOpen and agentOpening checks above test behaviour; the source checks below are wiring guards
// only (that the view code still calls the tested logic the way it did), not proof of what the screen does.
var unknownKind = roomPush; unknownKind["kind"] = "someday"; unknownKind["projectId"] = nil
check(PushBridge.agentToOpen(fromNotification: unknownKind, coordinator: coordinator) == nil, "review 1: a kind the board does not send yet opens as before, never a chat by accident")
check(content.contains("shownAddress: board.switcherShown ?? kept?.address"), "review 1: on a cold launch (nothing shown yet, or the Face ID lock up) the kept computer decides, so the tap still opens the chat")
let chatSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ChatView.swift"), encoding: .utf8)) ?? ""
// kosmos#7420 diagnostic (source checks): the record holds numbers and event names, never what was written. Every trace
// line is checked for the fields that carry words (a message's text, a name, the draft).
// kosmos#7420 build 16: ChatView.trace( too (SideScrollLock writes from outside the view), so no writer is missed.
// kosmos#7645: and the room's (RoomView writes through ChatView.trace), read here before roomSource is declared below.
let roomTraceSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
// kosmos#8221: and the UIKit list's (ChatList writes through ChatView.trace).
let listTraceSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ChatList.swift"), encoding: .utf8)) ?? ""
check(listTraceSource.contains("ChatView.trace("), "CONTROL: ChatList.swift was read and writes trace lines")
// kosmos#8221 slice 9 review 1: the pull's driver writes trace lines too.
let dotsTraceSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/DotsRefresh.swift"), encoding: .utf8)) ?? ""
check(dotsTraceSource.contains("ChatView.trace(\"end pull: let go, not counted: allowed \\(mayCount)"), "CONTROL: DotsRefresh.swift was read and its trace line with values is in the scan")
let traceLines = (chatSource + "\n" + roomTraceSource + "\n" + listTraceSource + "\n" + dotsTraceSource).components(separatedBy: "\n").filter { $0.contains("Self.trace(") || $0.contains("ChatView.trace(") }
// Review 1: an allow-list, not a ban-list. Every value a trace line puts in the record is one of these numbers, yes/no
// flags or fixed words; anything new (an id, a session, a name) fails here until it is judged and added.
let allowedInTrace: Set<String> = ["rowsNow.count", "rowsAll", "Self.jumpLine(a, b)", "waited", "personScrolling", "scrollBox.underFinger", "place", "Int(back)", "tall", "inset", "sized", "now ?? \"none\"", "Self.sampleRows(rows, held: r.id)", "Self.sampleRows(rows, held: kept.row)", "Int(reading.content)", "Int(r.content)", "Int(r.top)", "Int(top)", "Int(bottom)", "self.scroll.map { Self.numbers($0) } ?? \"no scroll\"", "atBottom", "earlier.filling", "earlier.loading", "earlier.open", "earlier.rows.count", "endSeen",
    "endVisible", "topVisible", "scenePhase == .active", "fresh.olderCount", "fresh.rows.count", "Int(diagKeyboard)", "Int(now.height)", "Int(now.width)", "mine",
    "personScrolling", "phase == .active ? \"active\" : phase == .background ? \"background\" : \"inactive\"", "pinned", "settledAtEnd", "why",
    // kosmos#8221 slice 15: an earlier page ask's counters and positions, and the answer's kind in fixed words (olderKind, pinned below).
    "caller", "start.before", "start.opening", "askedEpoch", "client.chatEpoch", "earlier.opening", "Board.olderKind(read)", "next.rows.count", "next.before", "next.opening", "next.loading",
    "Int(x.rounded())", "self.shifts",   // build 16: the stack's width and a sideways offset, both numbers
    "Int(moved)",   // kosmos#7609: how far iOS 26 moved the list when the keyboard came up (a number of points)
    "diagEverDrew",   // kosmos#7420 (build 79): whether any row drew in this chat open, a flag (the new list's blank check)
    "Int(f * 100)",   // kosmos#7609: where on the screen a reader's message is placed again (a percentage)
    "rebuilds.count",   // kosmos#7420: how many times this chat open rebuilt its list (a count)
    "Board.anchorKind(positionId)",   // kosmos#7645: the anchor's kind (none, end, top, a message), never its id
    "Self.numbers(sv)",   // kosmos#7645 round 4: the scroll's offset, content height and showing height, in points
    "Self.heightLine(v, rows: r)",   // kosmos#7420: content height, offset and the drawn rows' places, in points and a count
    "Int(short)",   // kosmos#7420 review 3: how far the scroll is short of the content's end, in points
    "mayCount", "Int(pastEnd)", "Int(PullRefreshLogic.threshold)",   // kosmos#8221 slice 9: a pull let go (yes/no, points)
    "Int(pulled)",   // kosmos#8221 slice 9: how far a pull past the end was kept when rows landed under it (points)
    "pending.last?.text.count ?? 0", "pending.count",   // kosmos#8038: a send's length and how many are pending, both numbers, never its words
    "keepNewestOnKeyboard", "visible", "holdAtEnd", "searchMode",   // kosmos#7645: the room's keyboard will-show, yes/no only
    "applies", "redrawn", "Int(spent * 1000)",   // kosmos#8221: the UIKit list's updates and cells drawn again (counts), and ms spent in them
    "passes", "settled",   // kosmos#9644 step 2: how many times a go-to moved the list (a count, 0 to 4) and whether its last measure agreed (a flag)
    "atEnd", "self.atEnd", "atTop", "moving()", "busy", "byPerson", "wasAtEnd", "how", "what", "up", "fromAX", "fromResponder", "fromKeyboard", "fromFocus", "fromSwiftUI",   // kosmos#8221 slice 4: the UIKit list's yes/no flags and a fixed word (tracking, dragging, decelerating, still)
    "geometry(sv)", "geometry(list)", "self.geometry(list)"]   // kosmos#8221 slice 4: the UIKit list's offset, end, sizes and inset, in points
// kosmos#8221 slice 4: the UIKit list's geometry is admitted by name, so its body is pinned: five Int(...) point values and fixed words.
let listGeometrySource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ChatList.swift"), encoding: .utf8)) ?? ""
// kosmos#8221 slice 7: earlier messages on the UIKit list. The list says when the reader is at the top; the chat asks for the
// page before there, as the lazy list's top marker does; the failed line is the first cell; the lazy list's keepAnchor is
// not used on the UIKit list (its own hold keeps the place).
check(listGeometrySource.contains("atTop = sv.contentOffset.y <= -sv.adjustedContentInset.top + ChatList.endSlack")
      && listGeometrySource.contains("co.toldTop = atTop"), "kosmos#8221 slice 7: the UIKit list reads and tells when the reader is at its top")
check(chatSource.contains("}, atTop: { now in") && chatSource.contains("            topVisible = now\n            if now { loadEarlier(\"top\") }"),
      "kosmos#8221 slice 7: the UIKit list's top asks for earlier messages")
check(chatSource.contains("case \"earlier-failed\": return AnyView(earlierFailedLine)")
      && chatSource.components(separatedBy: ".overlay(alignment: .top) { earlierLoadingLine }").count - 1 == 1,
      "kosmos#8221 slice 7: the failed line is a UIKit cell and the loading line floats over the list")
check(listGeometrySource.contains("if above == [\"earlier-failed\"], Set(before[..<was]).isSubset(of: Set(now[..<at])), atTop {")
      && listGeometrySource.contains("list.contentOffset = CGPoint(x: 0, y: -list.adjustedContentInset.top)"),
      "kosmos#8221 slice 7 review 1: a failed page's line arriving above a reader at the top shows at the top")
check(listGeometrySource.contains("DispatchQueue.main.async { told(true); toldTop(false); handed(list) }"),
      "kosmos#8221 slice 7 review 1: a list made again tells the chat it is not at the top")
check(chatSource.contains("}, scroller: { view in") && chatSource.contains("            endPull.attach(to: view)\n        }, sampleUp:"),
      "kosmos#8221 slice 9: the UIKit list's scroll view gets the pull past the newest message")
check(listGeometrySource.contains("Set(before[..<was]) != Set(now[..<at])"),
      "kosmos#8221 slice 7 review 2: the place is kept on any change in the rows above the reader, added or removed")
check(!chatSource.contains("keepAnchor"), "kosmos#9864: no keepAnchor: the UIKit list keeps the reader's place itself (ChatList's hold)")
check(listGeometrySource.contains("\"y \\(Int(sv.contentOffset.y)), end \\(Int(maxY(sv))), size \\(Int(sv.contentSize.height)), height \\(Int(sv.bounds.height)), inset \\(Int(sv.adjustedContentInset.bottom))\""), "kosmos#8221: the UIKit list's geometry in the record is five point values and nothing else")
// kosmos#9857 (build 84): the Settings "New chat list" switch is gone. An agent's chat always opens on the new list in a
// Release build, whatever the phone stored; nothing reads or writes the old key, and the Chat section is gone.
let settingsViewSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/SettingsView.swift"), encoding: .utf8)) ?? ""
check(settingsViewSource.contains("struct SettingsView: View") && !settingsViewSource.contains("newChatList") && !settingsViewSource.contains("settings-new-chat-list") && !settingsViewSource.contains("Text(\"Chat\")"),
      "kosmos#9857: no New chat list switch and no Chat section in Settings")
check(!chatSource.contains("kosmos.chat.uikitlist") && !chatSource.contains("uikitListKey"), "kosmos#9857: the chat never reads the old switch's key")
let chosenAt = chatSource.range(of: "static func uikitListChosen() -> Bool {")
let chosenBody = chosenAt.map { String(chatSource[$0.upperBound...].prefix(400)) } ?? ""
check(!chatSource.contains("uikitListChosen") && !chatSource.contains("uikitList ") && !chatSource.contains("conversationLazy")
      && !chatSource.contains("lazyListShowing") && !chatSource.contains("KOSMOS_SAMPLE_UIKITLIST")
      && chatSource.contains("if let thread { conversationUIKit(thread) } else { noThreadView }"),
      "kosmos#9864: one chat list: no switch, no old (lazy) list, and a chat with a thread draws the UIKit list")
// kosmos#7420 (build 79, review 5): the new list's blank check never reports under a finger or a fling, at the look and after
// its confirm wait, and looks again once the scroll rests (personScrolling, only the old list's, went with it: kosmos#9864).
check(chatSource.contains("if onScreen.isEmpty, visible, !diagDone, scrollBox.underFinger { diagLookAgain(); return }")
      && chatSource.contains("guard !scrollBox.underFinger else { diagLookAgain(); return }   // a finger that arrived during the wait"),
      "kosmos#7420: the new list's blank check is never taken under a finger or a fling")
let listTraceAt = chatSource.range(of: "Self.trace(\"list chosen: uikit\")")   // kosmos#9864: one list, the line kept for the record's readers
let shownTraceAt = chatSource.range(of: "Self.trace(\"chat shown\")")
check(listTraceAt != nil && shownTraceAt != nil && shownTraceAt!.upperBound < listTraceAt!.lowerBound
      && chatSource[shownTraceAt!.upperBound..<listTraceAt!.lowerBound].count < 200, "kosmos#8221 slice 5: right after chat shown, the record says which list this open chose")
check(!chatSource.contains("guard !uikitList else { openCount.reset(); return }") && chatSource.contains("let client = self.client, sentAt = epoch, uikit = true")
      && chatSource.contains("Board.chatOpenRequest(mac: $0, body: body, uikit: uikit)"),
      "kosmos#8221 slice 6: a showing is sent to the UIKit path (the one list since kosmos#9864)")
// kosmos#7420: Self.heightLine is admitted by name, so its body is pinned: Int(...) point values, a count and fixed words.
check(chatSource.contains("\"content \\(Int(size)), y \\(Int(sv.contentOffset.y)), drawn \\(at.count), from \\(Int(first)) to \\(Int(last)), past last \\(Int(size - last))\""), "kosmos#7420: the height line in the record is points and a count and nothing else")
// kosmos#7645: Self.numbers(sv) is admitted by name, so its body is pinned here: three Int(...) point values and fixed words. Change
// this line with that function.
check(chatSource.contains("\"y \\(Int(sv.contentOffset.y)), content \\(Int(sv.contentSize.height)), showing \\(Int(sv.bounds.height - sv.adjustedContentInset.top - sv.adjustedContentInset.bottom))\""), "kosmos#7645: the hold's numbers in the record are three point values and nothing else")
// kosmos#8038: a send writes a line for the chat on screen, so a capture can place a blank at a send. Its length, never its words.
check(chatSource.contains("if visible {\n                if n > lastPendingCount { Self.trace(\"send: \\(pending.last?.text.count ?? 0) chars, pending \\(pending.count)")
      && chatSource.contains("Self.trace(\"pending down to \\(pending.count)\")"), "kosmos#8038: a send and a drop in the pending count each write a trace line, for the chat on screen")
var tracedValues: [String] = []
for l in traceLines {
    var rest = Substring(l)
    while let open = rest.range(of: "\\(") {
        var depth = 1, i = open.upperBound
        while i < rest.endIndex, depth > 0 { if rest[i] == "(" { depth += 1 } else if rest[i] == ")" { depth -= 1 }; if depth > 0 { i = rest.index(after: i) } }
        tracedValues.append(String(rest[open.upperBound..<min(i, rest.endIndex)]))
        rest = i < rest.endIndex ? rest[rest.index(after: i)...] : ""
    }
}
let strayValues = tracedValues.filter { !allowedInTrace.contains($0) }
// kosmos#7645 review 1: the room half of the scan must have read something, or a missing file passes on the chat's lines.
check(!roomTraceSource.isEmpty && traceLines.contains { $0.contains("ChatView.trace(\"room shown\", ring: false)") },
      "kosmos#7645: the trace scan read the room's source and holds its own trace call (room shown), not only the chat's")
check(traceLines.count >= 10 && !tracedValues.isEmpty && strayValues.isEmpty,
      "kosmos#7420: the diagnostic records only allowed numbers and flags (\(tracedValues.count) values; not allowed: \(strayValues))")
check(!chatSource.contains("keepAnchor scrollTo \\(id)"), "review 1: no message id in the record")
// kosmos#8221 slice 16: the landing hold's wiring. Every request for an earlier page passes the hold; the list's report reaches
// the chat with the landing it was read after; and a report from before the newest landing changes nothing.
check(chatSource.contains("        guard !earlierLanding else { return }\n        guard fullRead, !searchMode, let t = thread, Board.shouldAsk("),
      "kosmos#8221 slice 16: no earlier page is asked for during a landing's hold")
check(chatSource.contains("landing: earlierLandings, atEnd:") && chatSource.contains("guard seen >= earlierLandings else { return }"),
      "kosmos#8221 slice 16: the list is told the landing number, and an older report is ignored")
check(listGeometrySource.components(separatedBy: "co.readTopTold = topRead\n        co.landing = landing").count == 3 && listGeometrySource.contains("self.readTopTold?(self.atTop, seen)"),
      "kosmos#8221 slice 16: the list reports the top with the landing it read after (wired in makeUIView and updateUIView)")
check(chatSource.contains("private func loadEarlier(_ caller: StaticString) {"), "kosmos#8221 slice 16: the caller in the record is a fixed word (StaticString)")
// Review 6/7: the backstop asks only on a top change read during the hold, never on topVisible (it may predate the landing).
check(chatSource.contains("if let top = topDuringHold { topDuringHold = nil; topVisible = top; if top { loadEarlier(\"landed\") } }")
      && !chatSource.contains("if topVisible { loadEarlier("), "kosmos#8221 slice 16: the backstop never asks on topVisible")
// kosmos#8221 slice 15: Board.olderKind is admitted by name, so its body is pinned: three fixed words.
check(((try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/BoardLogic.swift"), encoding: .utf8)) ?? "").contains("static func olderKind(_ read: OlderRead) -> String {\n        switch read { case .page: return \"page\"; case .moved: return \"moved\"; case .failed: return \"failed\" }"), "kosmos#8221 slice 15: an answer's kind in the record is one of three fixed words")
// kosmos#7645: the will-show handler picks the reader's row through Board.holdRow (tested in LogicTests) and saves the
// offset with the read-back holdRow returns, so a fall-back saves the place as it is now. Wiring guard, not behaviour.
check(chatSource.contains("let held = Board.holdRow(rowsNow, back: back, below: Double(top), above: Double(bottom))") && chatSource.contains("back = held.back")
      && chatSource.contains("let r = held.row, let reading = rows.y[r.id]") && !chatSource.contains("Board.readerRow(rowsBefore"),
      "kosmos#7645: the keyboard hold's row comes from Board.holdRow and its offset from the read-back it returns")
// kosmos#7609 (main runs 41780837713 and 41713564948, 11-04): a did-show 3.4 s after its will-show still corrects, and a
// retry's correction is looked at once more, as a first try's is (#7654).
check(chatSource.contains("guard Date().timeIntervalSince(kept.at) < Self.staleAfter else {") && chatSource.contains("static let staleAfter: TimeInterval = 6")
      && chatSource.contains("if !relooked, Date() < until { self.settleOnScreen(id, above: above, width: width, want: want, until: until, retried: true, relooked: true); return }")
      && !chatSource.contains("if !retried, Date() < until { self.settleOnScreen("),
      "kosmos#7609: the hold survives a slow did-show, and every correction is looked at once more")
// kosmos#7609 review 1: the longer window does not hand one keyboard's reading to another (by width, never by height), and the
// reader's own scroll between will-show and did-show drops the reading.
check(chatSource.contains("let f = n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect, abs(a.width - f.width) > 0.5 {")
      && chatSource.contains("self.savedKeyboard = n.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect")
      && chatSource.contains("if let self, self.saved != nil, v.isDragging {\n                    self.saved = nil; self.savedKeyboard = nil;")
      && chatSource.contains("self?.saved = nil; self?.savedKeyboard = nil; self?.lastJump = nil")
      && chatSource.contains("func standDown() { saved = nil; savedKeyboard = nil;") && chatSource.contains("self.saved = nil; self.savedKeyboard = nil\n")
      && chatSource.contains("observers = []; saved = nil; savedKeyboard = nil; endGuard()")
      && chatSource.contains("self.settleOnScreen(id, above: above, width: width, want: want, until: until, retried: true, relooked: relooked) }"),
      "kosmos#7609: a reading is this keyboard's (same width), and a reader's scroll before did-show drops it")
// kosmos#7609 reviews 4-5: a will-show finding a reading past staleAfter (its did-show would refuse it) reads again; never
// sooner, since a did-show can come 3.4 s late on CI.
check(chatSource.contains("if let k = self.saved, Date().timeIntervalSince(k.at) >= Self.staleAfter {"),
      "kosmos#7609: an orphaned will-show reading is replaced by the next keyboard's, not kept")
check(chatSource.contains("if phase == .active { diagBackInFront() }"),
      "kosmos#7420: a chat back in front with nothing drawn is looked at again (the old list's settled rule went with it, kosmos#9864)")
// kosmos#8072: a chat's pull past its end reads the thread, and only with the end marker showing.
check(chatSource.contains("endPull.allowed = { endVisible && !searchMode }") && chatSource.contains("endPull.refresh = { _ = await read() }")
      && chatSource.contains("box?.endPull?.attach(to: scroll)") && chatSource.contains("scrollBox.endPull = endPull"),
      "kosmos#8072: the chat's end pull is wired to a real read, and is armed only with the end showing")
// kosmos#7420: the count's call sites, since Board.ChatOpenCount's own tests pass with any of these gone.
check(chatSource.contains("onScreen.insert(item.id); openCount.rows(empty: false)")
      && chatSource.contains("if onScreen.isEmpty { openCount.rows(empty: true) }")
      && chatSource.contains("if !infoOpen { sendOpenCount() }")
      && chatSource.contains("if visible { sendOpenCount() } else { openCount.reset() }")
      && chatSource.contains("if phase == .active, visible { openCount.shown(rowsDrawn: !onScreen.isEmpty) }")
      && chatSource.contains("shifts.attach(send: shiftSender())\n            openCount.shown(rowsDrawn: !onScreen.isEmpty)")
      && chatSource.contains("openCount.reset(); if visible { openCount.shown(rowsDrawn: false) }")
      && chatSource.contains("openCount.messagesArrived(rowsDrawn: !onScreen.isEmpty)")
      && chatSource.contains("let excused = searchMode || (endSeen && endVisible && !pending.isEmpty)"),
      "kosmos#7420: rows, a close and going to the background all reach the chat's count (rebuilds went with the old list, kosmos#9864)")
check(chatSource.contains("if onScreen.isEmpty { diagTick &+= 1 }")
      && !chatSource.contains(".onChange(of: onScreen.isEmpty)"),
      "review 1: the check runs only for the chat on screen, and never makes the chat redraw per row")
check(chatSource.contains("if diagRing.count > 80")
      && chatSource.contains("ShareLink(item: report"),
      "kosmos#7420: a bounded record and a share the person chooses (nothing sent by itself)")
// kosmos#7420 (Josh 10-28, builds 13 to 15): the chat's list is locked against a sideways offset (every row 16 pt left).
// kosmos#7575: it also tells the chat of each shift (the trailing closure), for the report sent to the board.
// Review 4: the lock's own flags, which the pure decision (Board.sideShiftStep) is handed: remembered before the move
// clears shifted, the first reading after it marked, and cleared after that reading.
check(chatSource.contains("if window == nil { wasShifted = shifted }   // kosmos#7575 review 3: remembered across the move\n            watch = nil; shifted = false;")
      && chatSource.contains("guard window != nil else { return }\n            resumed = true")
      && chatSource.contains("let resumed = self.resumed; self.resumed = false")
      && chatSource.contains("if resumed { self.wasShifted = false }")
      && chatSource.contains("if step.event == .grew { self.onShift?(x, sv.isDragging || sv.isDecelerating, false) }"),
      "kosmos#7575 review 4: the lock keeps wasShifted across a window move and marks the first reading after it")
check(chatSource.contains("watch = scroll.observe(\\.contentOffset")
      && chatSource.contains("let x = sv.contentOffset.x + sv.adjustedContentInset.left")
      && chatSource.contains("if abs(sv.contentOffset.x - rest) > 0.5 { sv.contentOffset.x = rest }")
      && chatSource.contains("if self.shifts & (self.shifts - 1) == 0 {")
      && chatSource.contains("if sv.isDragging || sv.isDecelerating { self.putBack(sv); return }"),
      "kosmos#7420: the side lock (rooms only since kosmos#9864) puts a sideways scroll back to its rest (minus the left inset) and records it")
check(!chatSource.contains("func backInside()") && !chatSource.contains("func shortOfEnd()"), "kosmos#9864: the old list's put-backs (backInside, shortOfEnd) went with it")
// kosmos#9864 review 1: with the old list gone, the UIKit list's blank check is the chat's only blank detector, so its gates are pinned:
// on screen, the app in front, not searching, once per open, nothing drawn, a send's bubble at the end not counted, rows there,
// drawn once or the messages here past the clock; confirmed after blankConfirm, never under a finger or a keyboard squeeze.
check(chatSource.contains("guard visible, scenePhase == .active, !searchMode, !diagDone, onScreen.isEmpty, !sendShowing, count > 0, thread != nil, diagEverDrew || settled else {")
      && chatSource.contains("let sendShowing = endVisible && !pending.isEmpty")
      && chatSource.contains("DispatchQueue.main.asyncAfter(deadline: .now() + Self.blankConfirm) {")
      && chatSource.contains("guard epoch == chatAt, visible, scenePhase == .active, !searchMode, !diagDone, onScreen.isEmpty, !(endVisible && !pending.isEmpty),\n                  !squeezeHeld,")
      && chatSource.contains("guard !scrollBox.underFinger else { diagLookAgain(); return }")
      && chatSource.contains("Self.trace(\"diag: no message on screen (uikit), reported, not repaired\")")
      && !chatSource.contains("recoverEmpty("),
      "kosmos#9864: the chat's blank check reports only a settled, confirmed blank, never under a finger or a squeeze, and never repairs")
check(chatSource.contains("Button { infoOpen = true } label: { title"), "kosmos#7424: the DM header's name and status open the info page, as the (i) button does")
let roomSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
// kosmos#8081: the room's shrinkable frame comes right before its keyboard rule (only comment lines between), so the room always
// fits the space offered and the rule stretches it under the keyboard while the tray is open. Without it the box rose 38.7 pt
// on an iPhone 17e as the keyboard came back over the tray, which the UI check's readings usually miss. Measured on iOS 26.5:
// the pin holds the text, not the layout, so a new iOS is a reason to record the swap's frames again.
do {
    // The last line of code above the keyboard rule, read backwards from the rule past comment lines.
    let ruleLine = "        .ignoresSafeArea(.keyboard, edges: trayOpen ? .bottom : [])\n"
    let above = roomSource.range(of: ruleLine).map { roomSource[..<$0.lowerBound].split(separator: "\n", omittingEmptySubsequences: false).dropLast() }
    let lastCode = above?.last { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }
    check(roomSource.components(separatedBy: ruleLine).count == 2 && lastCode == "        .frame(minHeight: 0, maxHeight: .infinity)",
          "kosmos#8081: the room can shrink to fit right before its keyboard rule (only comment lines may sit between, no blank lines), so the box holds as the keyboard comes back over the tray")
}
check(roomSource.contains("let low = reduceMotion ? 0.35 : 0.45, half = (reduceMotion ? 1.6 : 1.1) / 2") && roomSource.contains(".delay(Double(i) * 0.16), value: up)") && roomSource.contains(".offset(y: up && !reduceMotion ? -4 : 0)"), "kosmos#7427: WaveDots, build 15's chat dots and now the Debug control (KOSMOS_SAMPLE_SWIFTDOTS), are the board's wave")
// kosmos#7427 build 16: the chat's dots are drawn by layers, each a fixed phase 0.16 s behind the one before, on the board's
// numbers (1.1 s, a 4 pt rise, .45 to 1; Reduce Motion 1.6 s, .35 to 1, no rise).
check(roomSource.contains("let period = still ? 1.6 : 1.1, low: Float = still ? 0.35 : 0.45") && roomSource.contains("wave.timeOffset = period - Double(i) * 0.16") && roomSource.contains("rise.fromValue = 0; rise.toValue = -4; rise.duration = period / 2") && roomSource.contains("fade.fromValue = low; fade.toValue = Float(1); fade.duration = period / 2") && roomSource.contains("if !still {") && roomSource.contains("wave.duration = period / 2") && roomSource.contains("wave.autoreverses = true") && roomSource.contains(".alignmentGuide(.firstTextBaseline) { $0[.bottom] }") && roomSource.contains("if window != nil { start() }") && roomSource.contains("selector: #selector(restart), name: UIApplication.willEnterForegroundNotification"), "kosmos#7427 build 16: the chat's dots are layer-drawn, 0.16 s apart, the board's wave")
check(roomSource.contains("withTransaction(t) { up = false }"), "kosmos#7427 review 3: WaveDots (the control) restarts when the line scrolls back into view")
check(chatSource.contains("#else\n            LayerWaveDots(still: !animated)") && !chatSource.contains("repeatForever(autoreverses: true)) { bright = true }") && agentsSource.contains("WorkingDots(color: Palette.pillWord(pill))"), "kosmos#7427: the chat's working line and the Agents pill use the wave, not a pulse in unison")
check(roomSource.contains("still: still || reduceMotion)"), "kosmos#7427: the dots are still under Reduce Motion")
// kosmos#8283: on the UIKit list the working line takes no row (an idle chat had an empty row under its newest message); it is
// drawn over the strip above the box only while the agent works (plus one hidden copy with still dots, #7348, that measures
// it), taken away while the pull's dots rest in the same room (watched by that view alone, so the list is not drawn again
// mid-pull), and the room at the end grows with it at large text sizes. The lazy list keeps its row and its follow: without
// the row a long chat did not open at its newest message on iOS 26.5.
let dotsDriverSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/DotsRefresh.swift"), encoding: .utf8)) ?? ""
check(chatSource.contains("if working && !endPull.dotsUp {\n                WorkingLine(name: name).lineLimit(1)")
      && chatSource.contains("WorkingLine(name: name, animated: false).lineLimit(1).hidden()")
      && chatSource.contains("@ObservedObject var endPull: EndPullDriver")
      && chatSource.contains("WorkingStrip(endPull: endPull, working: working, name: shown.name, lineHeight: $workingLineHeight)")
      && dotsDriverSource.contains("@Published private(set) var dotsUp = false")
      && dotsDriverSource.contains("if seen != dotsSeen { dotsSeen = seen; noteDots() }")
      && dotsDriverSource.contains("dotsSeen = false\n        noteDots()")
      && dotsDriverSource.contains("let now = self.dots != nil && self.dotsSeen")
      && chatSource.contains("private var endRoom: CGFloat { max(ChatView.fadeHeight + 8, workingLineHeight + 10) }")
      && chatSource.contains("case \"end\": return AnyView(Color.clear.frame(height: endRoom)")
      && !chatSource.contains("\"working\", \"end\"")
      // The agent starting to work raises no "New messages" (nothing follows it); the capsule sits above the line at a large text size.
      && !chatSource.contains(".onChange(of: working)")
      && chatSource.contains(".padding(.bottom, endRoom)"),
      "kosmos#8283: the working line is drawn over the strip above the box (the old list's kept row went with it, kosmos#9864)")
check(agentsSource.contains(".id(agent.session)"), "review 1: a notice for another agent while a chat is open starts that chat afresh, not the old one renamed")
if let a = content.range(of: ".onChange(of: pushManager.accountChanges)"), let c = content.range(of: "agentRequest = nil; roomRequest = nil") {
    check(a.lowerBound < c.lowerBound && content.distance(from: a.lowerBound, to: c.lowerBound) < 400, "review 1: a sign-out drops a chat or room a notice asked for")
} else { check(false, "review 1: the account-change handler drops pending notice requests") }

section("files on a room post (kosmos#7062)")
// room-files.json is the REAL route's answer too, captured from a sandboxed board: one post with a text file and a PDF,
// then one posted with no words, which the board stores with the file's name as its text.
let filesFixture = (try? Data(contentsOf: here.appendingPathComponent("room-files.json"))) ?? Data()
check(!filesFixture.isEmpty, "premise: the captured page with files is there")
let filesRows = Board.parseRoom(filesFixture, names: ["roo": "Roo"])?.rows ?? []
check(filesRows.count == 2, "both posts parse: \(filesRows.count)")
let two = filesRows[safe: 0]?.attachments ?? []
check(two.map(\.name) == ["print-run-quotes.txt", "cover-draft.pdf"] && two.map(\.kind) == ["text", "pdf"], "a post's files, in order, with their kinds")
check(two.allSatisfy { Board.attachmentId($0.url) == $0.id }, "each file's address is its own /api/attachment/<id>")
check(two[safe: 1]?.preview == two[safe: 1].map { $0.url + "/preview" } && two[safe: 0]?.preview == nil,
      "a PDF's picture is its /preview; a text file's preview (its words, not an address) is never taken for one")
check(filesRows[safe: 0].map(Board.roomWords) == "Here are the quotes and the cover draft.", "words beside files are shown")
check(filesRows[safe: 1].map(Board.roomWords) == "", "a post that is only its file's name shows the card, not the name twice (the board's pjWords)")
check(filesRows[safe: 1]?.attachments.count == 1, "a post with one file")
// By hand, not captured: a row carrying only the single `attachment` form (older rows), which the captured page never
// reaches because the Mac now also sends `attachments` (review 1).
let single = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"s1","from":"roo","text":"brief.txt","at":"2026-10-24T15:00:00.000Z","attachment":{"id":"0123456789abcdef01234567","name":"brief.txt","type":"text/plain","kind":"text","url":"/api/attachment/0123456789abcdef01234567"}}]}"#.utf8))?.rows ?? []
check(single.first?.attachments.map(\.name) == ["brief.txt"] && single.first.map(Board.roomWords) == "", "the single `attachment` form (made by hand) is read too")
// Control: words that are not exactly the names stay, so the rule cannot hide a real message.
check(Board.roomWords(Board.RoomRow(id: "x", atRaw: nil, at: nil, kind: .post, from: "roo", byPerson: false,
      text: "print-run-quotes.txt is ready", attachments: two.prefix(1).map { $0 })) == "print-run-quotes.txt is ready",
      "CONTROL: words that only mention a file name are kept")
// The bubble draws what roomWords says, never the raw text (review 1: the tests above would pass if it went back).
let roomView = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
// Review 2: aimed at the drawing itself, so a revert of either branch goes red.
// Only RoomBubble's own source: Kosmos's lines (drawn elsewhere in the file, never with files) keep their raw text.
let bubbleSource = roomView.components(separatedBy: "struct RoomBubble").dropFirst().first?.components(separatedBy: "\nstruct ").first ?? ""
check(!bubbleSource.isEmpty && bubbleSource.contains("Board.roomWords(row)") && bubbleSource.contains("AttributedString(words)") && bubbleSource.contains("MessageBody(text: words,") && bubbleSource.contains("Self.withMentions(Board.messageTextKept($0)")
      && !bubbleSource.contains("AttributedString(row.text)") && !bubbleSource.contains("Board.messageText(row.text)") && !bubbleSource.contains("Text(row.text)"),
      "RoomBubble shows roomWords, not the stored text")
let filesItems = Board.roomItems(filesRows, now: now, calendar: cal)
check(filesItems.compactMap { if case let .row(r, _, _) = $0.kind { return r.attachments.count } else { return nil } } == [2, 1],
      "premise: the drawn rows are the parsed rows, files and all")

section("a held room (kosmos#7072)")
// room-held.json, reopen-ok.json and reopen-refused.json are the REAL route's answers, captured from a sandboxed board
// held as server.room-held-5800.test.js holds one (agent posts over the room's budget, then the valve).
let heldData = (try? Data(contentsOf: here.appendingPathComponent("room-held.json"))) ?? Data()
check(!heldData.isEmpty, "premise: the captured held page is there")
let heldPage = Board.parseRoom(heldData, names: ["roo": "Roo"])
check(heldPage?.held == true, "a held room reads as held")
let fractional = ISO8601DateFormatter()
fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
check(heldPage?.heldUntil != nil && heldPage?.heldUntil == fractional.date(from: "2026-10-25T00:20:46.531Z"),
      "its until is the time the computer gave: \(String(describing: heldPage?.heldUntil))")
check(page?.held == false && page?.heldUntil == nil, "CONTROL: the open room's captured page is not held and has no until")
let atFive = Board.heldNotice(until: Date(timeIntervalSince1970: 0), time: { _ in "5:20 PM" })
check(atFive == "This room has reached its limit for agent posts, because it kept going back and forth without a result. Your agents' posts will most likely not go through until you post something yourself or reopen the room. Otherwise it should lift on its own by 5:20 PM. An agent whose post was held can still send one summary to wrap things up.",
      "the notice, word for word, with the time it lifts")
check(!Board.heldNotice(until: nil).contains("lift on its own"), "no time given: no lift sentence (the board's NaN rule)")
// The board still says what the PHONE says (review 4: built from the phone's own output, never a second copy, so a
// rewording on either side goes red). The board writes the notice in three JS string pieces, with ' as \'; the lift
// sentence is its own piece; the refusal is two pieces around its reason.
let jsQuote = { (s: String) in s.replacingOccurrences(of: "'", with: "\\'") }
let noticeNoTime = Board.heldNotice(until: nil)
// Guarded, not force-unwrapped (review 5): a rewording that loses a split point turns a named check red.
let splitAt = noticeNoTime.range(of: "without a result.")?.lowerBound, tailAt = noticeNoTime.range(of: " An agent whose")?.lowerBound
let liftPiece = Board.heldNotice(until: Date(), time: { _ in "\u{1}" }).components(separatedBy: "\u{1}").first?
    .components(separatedBy: "reopen the room.").last ?? ""
let refusalBare = Board.reopenRefusal(status: nil, nil) ?? ""
let refusalSplit = refusalBare.range(of: ". Try")?.lowerBound
check(splitAt != nil && tailAt != nil && refusalSplit != nil && !liftPiece.isEmpty, "premise: the phone's notice and refusal still have the board's split points")
var noticePieces: [String] = []
if let splitAt, let tailAt, splitAt < tailAt {
    noticePieces = [String(noticeNoTime[..<splitAt]), String(noticeNoTime[splitAt..<tailAt]), String(noticeNoTime[tailAt...])].map(jsQuote)
}
let refusalPiece = refusalSplit.map { "'" + String(refusalBare[..<$0]) + "' + (because ? ': ' + because : '') + '" + String(refusalBare[$0...]) + "'" } ?? ""
for phrase in noticePieces + ["'" + liftPiece + "'",
               ">" + Board.reopenButton + "</button>", "pjRoomAnnounce('" + Board.reopenedAnnouncement + "')",
               "pjRoomAnnounce('" + Board.heldAnnouncement + "')", refusalPiece] {
    check(!phrase.isEmpty && boardPage.contains(phrase), "the board says what the phone says: \(phrase.prefix(60))")
}
func capturedAnswer(_ name: String) -> (Int?, Data?) {
    guard let d = try? Data(contentsOf: here.appendingPathComponent(name)),
          let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return (nil, nil) }
    return (o["status"] as? Int, o["body"].flatMap { try? JSONSerialization.data(withJSONObject: $0) })
}
let okAnswer = capturedAnswer("reopen-ok.json")
check(okAnswer.0 == 200 && Board.reopenRefusal(status: okAnswer.0, okAnswer.1) == nil, "the computer's reopen answer reads as reopened")
let noAnswer = capturedAnswer("reopen-refused.json")
check(Board.reopenRefusal(status: noAnswer.0, noAnswer.1) == "We could not reopen the room: there is no project by that name. Try again, or post in the room.",
      "a refusal, with the computer's reason, in the board's sentence")
check(Board.reopenRefusal(status: nil, nil) == "We could not reopen the room. Try again, or post in the room.", "no answer at all is a refusal, never a reopen")
check(Board.reopenRefusal(status: 200, Data("<html>sign in</html>".utf8)) != nil, "CONTROL: a 200 that is not the board's answer is never a reopen")
check(Board.reopenRefusal(status: 204, okAnswer.1) == nil && Board.reopenRefusal(status: 302, okAnswer.1) != nil, "any 2xx with ok is a reopen (the board's res.ok); a redirect is not")
// A read started before a reopen landed (numbered 4 when the reopen landed after read 4 started) never writes the hold;
// the reopen's own re-read (5) does. With no reopen yet, every read does.
check(!Board.readMayWriteHold(read: 4, reopenedAt: 4) && !Board.readMayWriteHold(read: 3, reopenedAt: 4)
      && Board.readMayWriteHold(read: 5, reopenedAt: 4) && Board.readMayWriteHold(read: 1, reopenedAt: nil),
      "only a read started after the last reopen may write the hold")
let reopenReq = Board.reopenRequest(mac: URL(string: "https://studio.kosmosplus.com/")!, project: "springcatalogue")
check(reopenReq?.httpMethod == "POST" && reopenReq?.url?.path == "/api/project/springcatalogue/room/reopen", "Reopen is the board's POST /api/project/<id>/room/reopen")
check(Board.reopenRequest(mac: URL(string: "https://studio.kosmosplus.com/")!, project: "../x") == nil, "an id that is not a project's makes no request")

section("the room's working line (kosmos#7080)")
// status-working.json is a REAL GET /api/status row, captured from a sandboxed board for a working agent on the test
// fleet (as server.todayreason-7030.test.js reads one). Its work is unattributed (stateProject null).
let statusData = (try? Data(contentsOf: here.appendingPathComponent("status-working.json"))) ?? Data()
let realRows = (try? JSONSerialization.jsonObject(with: statusData) as? [String: Any])?["agents"] as? [[String: Any]] ?? []
check(realRows.first?["state"] as? String == "working" && realRows.first.map { $0["stateProject"] is NSNull } == true,
      "premise: the captured row is a working agent whose work is unattributed")
let realAgents = Board.parseAgents(statusData) ?? []
check(realAgents.first?.state == "working" && realAgents.first?.stateProject == nil, "a null stateProject reads as unattributed")
check(Board.workingNames(members: ["roo"], agents: realAgents, project: "springcatalogue", spokeSinceStatus: []).isEmpty,
      "an unattributed working agent shows in no room (the board's under-claim, #2882)")
// The same real row with its work attributed (stateProject set here; every other field as the board sent it).
func statusWith(_ rows: [(String, String, String, String?)]) -> [Board.Agent] {
    let base = realRows.first ?? [:]
    let list = rows.map { (session, name, state, project) -> [String: Any] in
        var r = base; r["sessionName"] = session; r["name"] = name; r["state"] = state; r["stateProject"] = project ?? NSNull(); return r
    }
    return Board.parseAgents((try? JSONSerialization.data(withJSONObject: ["agents": list])) ?? Data()) ?? []
}
let fleetNow = statusWith([("roo", "Roo", "working", "springcatalogue"), ("pixel", "Pixel", "working", "springcatalogue"),
                           ("juno", "Juno", "working", "website"), ("tam", "Tam", "idle", "springcatalogue"),
                           ("kit", "Kit", "working", "springcatalogue")])
check(fleetNow.first?.stateProject == "springcatalogue", "stateProject is read from the status row")
let workingNow = Board.workingNames(members: ["kit", "juno", "roo", "tam", "pixel"], agents: fleetNow, project: "springcatalogue", spokeSinceStatus: [])
check(workingNow == ["Kit", "Roo", "Pixel"], "this project's working members, in the room's member order: \(workingNow)")
check(Board.workingNames(members: ["roo", "pixel"], agents: fleetNow, project: "springcatalogue", spokeSinceStatus: ["roo"]) == ["Pixel"],
      "an agent whose post arrived after the status read is left out until the next read (#1150)")
check(Board.workingNames(members: ["ghost"], agents: fleetNow, project: "springcatalogue", spokeSinceStatus: []).isEmpty,
      "a member the status does not list is not working")
check(Board.workingLine([]) == nil, "nobody working: no line")
check(Board.workingLine(["Roo"]) == "Roo is working\u{2026}", "one: is working")
check(Board.workingLine(["Roo", "Pixel"]) == "Roo and Pixel are working\u{2026}", "two: A and B are working")
check(Board.workingLine(["Kit", "Roo", "Pixel"]) == "Kit, Roo, and Pixel are working\u{2026}", "three: the board's serial comma")
// The board still words it this way (paintRoomBusy), so the two cannot drift unseen.
for phrase in ["const WORKING_VERB = '" + Board.workingVerb + "';", "who.length === 2 ? who[0] + ' and ' + who[1]",
               "who.slice(0, -1).join(', ') + ', and ' + who[who.length - 1]", "(working.length === 1 ? ' is ' : ' are ') + WORKING_VERB + '&hellip;",
               ".filter((a) => a && a.state === 'working' && a.stateProject === projectId)"] {
    check(boardPage.contains(phrase), "the board's working line still says: \(phrase.prefix(60))")
}
// Who spoke in a read: nobody on a room's first read; afterwards, an agent with a post the room did not have.
let before = Array(rows.prefix(4))
let speakers = Board.newSpeakers(before: before, fresh: rows)
check(Board.newSpeakers(before: nil, fresh: rows).isEmpty, "a room's first read marks nobody as having just spoken")
check(Array(rows.prefix(4)).filter { $0.kind == .post && $0.from == "cleo" }.count >= 1,
      "premise: cleo spoke before this read")
check(speakers.sorted() == ["eli"], "only agents with a post the room did not have count, never Kosmos's lines or an outside agent's: \(speakers.sorted())")
// A log the computer could not read (ok:false, no rows, at 200) is marked, so it is never a baseline (the board's ok check).
check(Board.parseRoom(Data(#"{"ok":false,"rows":[]}"#.utf8))?.unread == true, "a page the computer could not read is marked unread")
check(Board.parseRoom(Data(#"{"ok":true,"rows":[]}"#.utf8))?.unread == false && Board.parseRoom(Data(#"{"rows":[]}"#.utf8))?.unread == false,
      "a real page (ok true, or no ok at all) is a baseline")
check(boardPage.contains("body.ok !== false"), "premise: the board seeds who spoke only from a page it could read")
// When each spoke against the status read (#1150): strictly after counts; at or before it does not; no read, nobody.
let statusRead = Date(timeIntervalSince1970: 1_800_000_000)
let stamps = ["early": statusRead.addingTimeInterval(-5), "same": statusRead, "late": statusRead.addingTimeInterval(5)]
check(Board.spokeSince(stamps, statusAt: statusRead) == ["late"], "only a post after the status read hides its agent")
check(Board.spokeSince(stamps, statusAt: nil).isEmpty, "no status read yet: nobody is hidden")
// One read's stamping, in the order loadRoom runs it: a first read stamps nobody; a later read the computer could not
// answer leaves the room baselined; a reply in the read after it is stamped (review 4).
let t1 = Date(timeIntervalSince1970: 1_800_000_100), t2 = t1.addingTimeInterval(5), t3 = t2.addingTimeInterval(5)
let sp1 = Board.stampSpeakers([:], baselined: false, before: nil, fresh: before, unread: false, at: t1)
check(sp1.spokeAt.isEmpty && sp1.baselined, "a room's first real read stamps nobody and becomes the baseline")
let sp0 = Board.stampSpeakers([:], baselined: false, before: [], fresh: before, unread: false, at: t1)
check(sp0.spokeAt.isEmpty, "rows shown before any real read are no baseline (an unreadable first read left them empty)")
let sp2 = Board.stampSpeakers(sp1.spokeAt, baselined: sp1.baselined, before: before, fresh: before, unread: true, at: t2)
check(sp2.baselined && sp2.spokeAt.isEmpty, "a later read the computer could not answer keeps the baseline")
let sp3 = Board.stampSpeakers(sp2.spokeAt, baselined: sp2.baselined, before: before, fresh: rows, unread: false, at: t3)
check(sp3.spokeAt == ["eli": t3], "the reply in the read after it is stamped with that read's time: \(sp3.spokeAt)")
let firstUnread = Board.stampSpeakers([:], baselined: false, before: nil, fresh: [], unread: true, at: t1)
check(!firstUnread.baselined, "a first read the computer could not answer is no baseline")
// The names are the bold pieces (the board's <b>), and nothing else is.
let pieces = Board.workingLineParts(["Kit", "Roo", "Pixel"]) ?? []
check(pieces.filter(\.name).map(\.text) == ["Kit", "Roo", "Pixel"] && pieces.filter { !$0.name }.map(\.text) == [", ", ", and ", " are working\u{2026}"],
      "the names, and only the names, are marked to be set bold")
check(Board.workingLineParts([]) == nil, "nobody working: no pieces")
check(boardPage.contains("working.map((a) => '<b>' + esc(a.name) + '</b>')"), "premise: the board sets each working name bold")

section("the @ picker (kosmos#7085)")
// The token being typed, at the end of the box, on the engine's boundary (the board's MENTION_TOKEN).
check(Board.mentionToken("@")?.typed == "", "a bare @ opens the list")
check(Board.mentionToken("Can @ro")?.typed == "ro", "the letters after the @ are what is typed")
check(Board.mentionToken("ask (@mona.lisa_2-b")?.typed == "mona.lisa_2-b", "the key characters: letters, digits, . _ -")
check(Board.mentionToken("mail admin@mara") == nil, "an @ inside a word never opens it (admin@mara)")
check(Board.mentionToken("@roo thanks") == nil, "a space closes the token")
check(Board.mentionToken("hello") == nil && Board.mentionToken("") == nil, "no @: no list")
check(Board.mentionToken("é@ro")?.typed == "ro", "a letter outside the engine's set is a boundary, as in the matcher")
// Who is offered: the project's members in the room's order, by the start of the key or the shown name, without case.
let crew = [Board.ProjectMember(session: "roo", name: "Roo", hasAvatar: false, provider: nil),
            Board.ProjectMember(session: "monalisa", name: "Mona Lisa", hasAvatar: false, provider: nil),
            Board.ProjectMember(session: "pixel", name: "Pixel", hasAvatar: false, provider: nil),
            Board.ProjectMember(session: "", name: "Nobody", hasAvatar: false, provider: nil)]
check(Board.mentionMatches(crew, typed: "").map(\.session) == ["roo", "monalisa", "pixel"], "a bare @ offers everyone with a key, in the room's order")
check(Board.mentionMatches(crew, typed: "MO").map(\.session) == ["monalisa"], "matched by the key's start, without case")
let named = [Board.ProjectMember(session: "dana-2", name: "Writer", hasAvatar: false, provider: nil)]
check(Board.mentionMatches(named, typed: "wri").map(\.session) == ["dana-2"], "matched by the shown name's start")
check(Board.mentionMatches(named, typed: "DANA").map(\.session) == ["dana-2"], "matched by the key's start alone, without case")
check(Board.mentionMatches(crew, typed: "lisa").isEmpty, "the start only, never the middle of a name")
check(Board.mentionMatches(crew, typed: "zed").isEmpty, "nobody matching: an empty list")
// A pick replaces the token with "@<key> ".
check(Board.mentionPick("Can @mo", key: "monalisa") == "Can @monalisa ", "a pick puts the key and a closing space")
check(Board.mentionPick("@", key: "roo") == "@roo ", "a pick from a bare @")
check(Board.mentionPick("no token", key: "roo") == nil, "no token left: nothing is changed")
check(Board.mentionPick("@ro", key: "") == nil, "a member with no key inserts nothing")
check(Board.mentionOpened(0) == Board.mentionNone && Board.mentionOpened(1) == "1 agent matches, above the box."
      && Board.mentionOpened(3) == "3 agents match, above the box.", "what VoiceOver hears when the list opens")
// The board still has these rules and words, so the two cannot drift unseen.
for phrase in [#"const MENTION_TOKEN = /(^|[^A-Za-z0-9._-])@([A-Za-z0-9._-]*)$/;"#,
               "c.key.toLowerCase().startsWith(q) || c.shown.toLowerCase().startsWith(q)",
               "const ins = '@' + c.key + ' ';", "'<div class=\"none\">" + Board.mentionNone + "</div>'"] {
    check(boardPage.contains(phrase), "the board's @ picker still says: \(phrase.prefix(60))")
}

section("files on a room post from the phone (kosmos#7093)")
// The upload: the board's ATTACH_ROOM route, the chat's headers and its five-minute wait.
let roomUp = Board.roomUploadRequest(mac: mac, project: "springcatalogue", name: "price list (v2).pdf", type: "application/pdf")
check(roomUp?.httpMethod == "PUT" && roomUp?.url?.path == "/api/project/springcatalogue/attachment",
      "a room's file goes up with PUT /api/project/<id>/attachment")
check(roomUp?.value(forHTTPHeaderField: "X-Attachment-Name") == "price%20list%20(v2).pdf"
      && roomUp?.value(forHTTPHeaderField: "Content-Type") == "application/pdf" && roomUp?.timeoutInterval == Board.uploadTimeout,
      "the chat's headers: the name as encodeURIComponent, the type, the Mac's five minutes")
check(Board.roomUploadRequest(mac: mac, project: "../x", name: "a", type: "") == nil, "an id that is not a project's uploads nothing")
let agentUp = Board.uploadRequest(mac: mac, session: "dana", name: "a.pdf", type: "")
check(agentUp?.url?.path == "/api/agent/dana/attachment" && agentUp?.value(forHTTPHeaderField: "Content-Type") == "application/octet-stream",
      "the chat's own upload is unchanged")
// Where the files wait: a key no agent's name can be.
check(Board.roomAttachKey("springcatalogue") == "room:springcatalogue" && !Board.isAgentSession(Board.roomAttachKey("springcatalogue")),
      "a room's waiting files never share an agent's key")
// The post carries the ids, as the board's pjPostSend does.
let fileA = Board.Attached(id: "0123456789abcdef01234567", name: "price list.pdf")
let fileB = Board.Attached(id: "89abcdef0123456789abcdef", name: "cover.jpg")
let withFiles = Board.roomPostRequest(mac: mac, project: "springcatalogue", text: "Here they are", attachments: [fileA.id, fileB.id])
let sentBody = withFiles?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(sentBody?["attachments"] as? [String] == [fileA.id, fileB.id] && sentBody?["text"] as? String == "Here they are",
      "a post with files sends their ids in `attachments`")
let plainBody = Board.roomPostRequest(mac: mac, project: "springcatalogue", text: "hi")?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(plainBody != nil && plainBody?["attachments"] == nil, "a post without files sends no `attachments`")
check(Board.roomPostRequest(mac: mac, project: "springcatalogue", text: "x", attachments: ["../etc"]) == nil
      && Board.roomPostRequest(mac: mac, project: "springcatalogue", text: "x", attachments: Array(repeating: fileA.id, count: 11)) == nil,
      "an id that is not a file's, or more than ten, sends nothing")
// kosmos#10470: a room post carries a caption under its file's id, as a direct message does.
var coverCaptioned = fileB; coverCaptioned.caption = "the new cover"
let captionedBody = Board.roomPostRequest(mac: mac, project: "springcatalogue", text: "Here they are", attachments: [fileA.id, fileB.id],
                                          captions: Board.captions(of: [fileA, coverCaptioned]))?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(captionedBody?["captions"] as? [String: String] == [fileB.id: "the new cover"], "a post sends a caption under its file's id")
check(sentBody != nil && sentBody?["captions"] == nil, "a post whose files have no caption sends no `captions`")
let strayBody = Board.roomPostRequest(mac: mac, project: "springcatalogue", text: "x", attachments: [fileA.id], captions: [fileB.id: "not here"])?
    .httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(strayBody != nil && strayBody?["captions"] == nil, "a caption for a file the post does not carry is not sent")
// Files alone post their names (the board's attach-only fill); words stay as typed.
check(Board.roomPostWords("", files: [fileA, fileB], replyMention: nil) == "price list.pdf, cover.jpg", "files alone: their names")
check(Board.roomPostWords("@dana ", files: [fileA], replyMention: "@dana ") == "@dana price list.pdf", "after a Reply's @name alone: the @name, then the names")
check(Board.roomPostWords("Look at this", files: [fileA], replyMention: nil) == "Look at this", "words typed: the words, as typed")
check(Board.roomPostWords("", files: [], replyMention: nil) == "", "nothing typed and no files: nothing")
// What happens to a post's files after its answer (review 2): kept, they went; refused, back; not confirmed, back unless
// a read already showed it kept.
check(Board.roomFilesAfter(.posted(note: nil), settledByRead: false) == .stayOff, "kept: the files went with it")
check(Board.roomFilesAfter(.refused("no"), settledByRead: false) == .comeBack && Board.roomFilesAfter(.refused("no"), settledByRead: true) == .comeBack,
      "refused: the files come back, even if a read matched someone else's same-words post")
check(Board.roomFilesAfter(.unsure, settledByRead: false) == .comeBack, "not confirmed, nothing showing it: the files come back")
check(Board.roomFilesAfter(.unsure, settledByRead: true) == .stayOff, "not confirmed but a read showed it kept: they went")
// The ten count the files of posts still in the air, so a refused post can never leave more than ten.
check(Board.roomFilesCounted(waiting: 6, uploading: 1, inAir: [[fileA, fileB], [fileA]]) == 10, "waiting, on their way and in the air all count")
check(Board.uploadRefusal(size: nil, waiting: Board.roomFilesCounted(waiting: 7, uploading: 0, inAir: [[fileA, fileB, fileA]])) != nil,
      "seven waiting and three in the air: no more can be added")
for phrase in ["url: () => '/api/project/' + encodeURIComponent(PJ_CURRENT) + '/attachment',",
               "input.value = (onlyMention ? replyMention : '') + attachList(ATTACH_ROOM).map((r) => r.name).join(', ');",
               "pendingIds.length ? { attachments: pendingIds } : {},",
               "aria-label=\"Add a file to this conversation\""] {
    check(boardPage.contains(phrase), "the board's room attach still says: \(phrase.prefix(60))")
}

section("a reply's header goes to its post (kosmos#7101)")
// The board's words and timing, so the two cannot drift unseen.
check(boardPage.contains("', the message this answers. Go to it'") && Board.replyJumpAction == "Go to the message this answers",
      "VoiceOver's action names what the board's header label says it does")
check(Board.replyJumpLabel(who: "Cleo", gist: "Which cover?") == "Cleo: Which cover?, the message this answers. Go to it",
      "the header reads the board's label: who, the gist, then what it does")
check(boardPage.contains("setTimeout(() => row.classList.remove('msg-flash'), \(Int(Board.replyJumpFlash * 1000)));"),
      "the post flashes for as long as the board's does")
check(boardPage.contains("row.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });"),
      "premise (the board's own source): it centres the post, and does not animate it for less motion")
// The header reaches the post by its id: the room's items carry each post's own id (Board.roomItems).
let jumpItems = Board.roomItems(rows, now: Date(), calendar: .current)
let missing = rows.filter { r in !jumpItems.contains { $0.id == r.id } }
check(rows.contains { $0.kind == .post } && rows.filter { $0.kind != .kosmos }.allSatisfy { r in jumpItems.contains { $0.id == r.id } },
      "every post or outside message (what a header can name) is an item with its own id; not items: \(missing.map { "\($0.kind)" })")
// The gist: the first line; a files-only post's first file; else "a message" (the board's pjReplyGist fallbacks).
let gistFile = Board.Attachment(id: "0123456789abcdef01234567", name: "report.pdf", type: "", size: nil, kind: "other",
                                url: "/api/attachment/0123456789abcdef01234567", preview: nil)
let gistRow = Board.RoomRow(id: "m1", atRaw: nil, at: nil, kind: .post, from: "cleo", byPerson: false, text: "  Which cover?\nThe blue one")
check(Board.replyGist(gistRow, shownName: "Cleo") == "Which cover?", "the gist is the first line")
let selfNamed = Board.RoomRow(id: "m4", atRaw: nil, at: nil, kind: .post, from: "cleo", byPerson: false, text: "Cleo: which cover?")
check(Board.replyGist(selfNamed, shownName: "Cleo") == "which cover?", "an agent's own leading name is dropped, since the header names it")
let personNamed = Board.RoomRow(id: "m5", atRaw: nil, at: nil, kind: .post, from: nil, byPerson: true, text: "You: which cover?")
check(Board.replyGist(personNamed, shownName: "You") == "You: which cover?", "never from the person's own post")
let outsideNamed = Board.RoomRow(id: "m7", atRaw: nil, at: nil, kind: .external, from: "Cleo", byPerson: false, text: "Cleo: hi")
check(Board.replyGist(outsideNamed, shownName: "Cleo") == "Cleo: hi", "never from an outside message, drawn as written")
let long = Board.RoomRow(id: "m6", atRaw: nil, at: nil, kind: .post, from: "cleo", byPerson: false, text: String(repeating: "a", count: 120) + "\r\nnext")
check(Board.replyGist(long, shownName: "Cleo") == String(repeating: "a", count: 80) + "\u{2026}", "a long first line is cut to 80 with an ellipsis, a CRLF's \\r gone")
var filesOnly = Board.RoomRow(id: "m2", atRaw: nil, at: nil, kind: .post, from: "cleo", byPerson: false, text: "")
filesOnly.attachments = [gistFile]
check(Board.replyGist(filesOnly, shownName: "Cleo") == "report.pdf", "a post of files alone: its first file's name")
var unnamedFile = filesOnly
unnamedFile.attachments = [Board.Attachment(id: "0123456789abcdef01234567", name: "", type: "", size: nil, kind: "other",
                                            url: "/api/attachment/0123456789abcdef01234567", preview: nil)]
check(Board.replyGist(unnamedFile, shownName: "Cleo") == "a file", "a file with no name: a file")
let nothingRow = Board.RoomRow(id: "m3", atRaw: nil, at: nil, kind: .post, from: "cleo", byPerson: false, text: " ")
check(Board.replyGist(nothingRow, shownName: "Cleo") == "a message", "nothing at all: a message")
check(boardPage.contains("return f ? (typeof f.name === 'string' && f.name ? f.name : 'a file') : 'a message';"), "the board's gist still falls back so")
check(boardPage.contains("--gold-deep: #" + String(format: "%06x", Board.replyFlashHex) + ";"), "the flash is the board's --gold-deep")

// kosmos#7096: the room's search, against the board's pjRoomFilterRows.
do {
    func post(_ id: String, _ from: String?, _ text: String) -> Board.RoomRow {
        Board.RoomRow(id: id, atRaw: nil, at: nil, kind: .post, from: from, byPerson: from == nil, text: text)
    }
    var refused = Board.RoomRow(id: "r1", atRaw: nil, at: nil, kind: .kosmos, from: nil, byPerson: false,
                                text: "Dana tried to post here and Kosmos stopped it: The room is held.")
    refused.refusal = Board.Refusal(key: "dana", who: "Dana", doing: "reply", because: "the room is held")
    var external = Board.RoomRow(id: "x1", atRaw: nil, at: nil, kind: .external, from: "zoe@elsewhere", byPerson: false, text: "Hello from outside")
    external.externalAgent = false
    let rows = [post("p1", nil, "Ship the catalogue"), post("p2", "dana", "Pages 1 to 8 done"), post("p3", "ghost", "An id with no name"),
                Board.RoomRow(id: "v1", atRaw: nil, at: nil, kind: .kosmos, from: nil, byPerson: false, text: "Paused: too many turns"),
                Board.RoomRow(id: "n1", atRaw: nil, at: nil, kind: .kosmos, from: nil, byPerson: false, text: "Dana joined the room"),
                refused, external]
    let names = ["dana": "Dana Price"]
    func ids(_ q: String) -> [String] { Board.roomFilter(rows, name: { names[$0] }, query: q).map(\.id) }
    check(ids("  ") == ["p1", "p2", "p3", "v1", "n1", "r1", "x1"], "room search: no words keeps every row, in order")
    check(ids("YOU") == ["p1"], "room search: the person's post is named you, in any case")
    check(ids("price") == ["p2"], "room search: an agent's post by its shown name; a note naming Dana by first name only does not match the surname")
    check(ids("dana") == ["p2", "n1", "r1"], "room search: an agent's name, a note's text and a refusal's writer")
    check(ids("ghost") == ["p3"], "room search: an agent with no shown name is matched by its id")
    check(ids("too many") == ["v1"], "room search: a valve band by its reason, and it has no writer")
    check(ids("held") == ["r1"], "room search: a refusal by why")
    check(ids("reply") == ["r1"], "room search: a refusal by what it tried")
    check(ids("kosmos stopped") == [], "room search: not by the sentence drawn for a refusal")
    check(ids("zoe") == ["x1"], "room search: an outside message by its sender")
    check(ids(" ship ") == ["p1"], "room search: the words are trimmed")
    // A Kosmos line has no writer even if one ever carried a sender (the board's valve rule: "the guarantee must live
    // here", not in the route stripping `from`).
    let valveFrom = Board.RoomRow(id: "v2", atRaw: nil, at: nil, kind: .kosmos, from: "dana", byPerson: false, text: "Paused")
    check(Board.roomFilter([valveFrom], name: { names[$0] }, query: "dana").isEmpty, "room search: a Kosmos line is never matched by a sender")
    var unnamed = refused
    unnamed.refusal = Board.Refusal(key: "eli", who: nil, doing: nil, because: "no seat")
    check(Board.roomFilter([unnamed], name: { _ in nil }, query: "eli").count == 1, "room search: a refusal with no shown name, by its writer's id")
    check(Board.roomFilter([external], name: { $0 == "zoe@elsewhere" ? "Zoe Park" : nil }, query: "park").count == 1,
          "room search: an outside message by a name for its sender when one is known (as pjNameOf)")
    // The search runs before refusals fold: two refusals for one reason, searched by one writer, stay one line by that
    // writer, not a folded line naming both.
    var r2 = refused
    r2.refusal = Board.Refusal(key: "eli", who: "Eli", doing: nil, because: "the room is held")
    var r3 = refused
    r3.refusal = Board.Refusal(key: "dana", who: "Dana", doing: nil, because: "the room is held")
    let r2b = Board.RoomRow(id: "r2", atRaw: nil, at: nil, kind: .kosmos, from: nil, byPerson: false,
                            text: Board.refusedLine(["Eli"], doing: nil, because: "the room is held"))
    var eliRow = r2b; eliRow.refusal = r2.refusal
    let r3b = Board.RoomRow(id: "r3", atRaw: nil, at: nil, kind: .kosmos, from: nil, byPerson: false,
                            text: Board.refusedLine(["Dana"], doing: nil, because: "the room is held"))
    var danaRow = r3b; danaRow.refusal = r3.refusal
    let folded = Board.roomItems(Board.roomFilter([eliRow, danaRow], name: { _ in nil }, query: "eli"), now: Date(), calendar: .current)
    let lines = folded.compactMap { item -> String? in if case let .row(row, _, _) = item.kind { return row.text } else { return nil } }
    check(lines.count == 1 && lines[0].contains("Eli") && !lines[0].contains("Dana"),
          "room search: filtered before refusals fold, so one writer's refusal is not folded with another's")
    // The control for the line above: unfiltered, the same two do fold into one line naming both.
    let both = Board.roomItems([eliRow, danaRow], now: Date(), calendar: .current).compactMap { item -> String? in
        if case let .row(row, _, _) = item.kind { return row.text } else { return nil }
    }
    check(both.count == 1 && both[0].contains("Eli") && both[0].contains("Dana"), "room search: the same two refusals unfiltered fold into one line")
    // The board's rules this mirrors are still the board's (a change there turns this red).
    check(boardPage.contains("const who = m.kind === 'valve' ? ''") && boardPage.contains("m.operator === true ? 'you'")
          && boardPage.contains("(m.kind === 'refused') ? ((m.doing ? m.doing + ' ' : '') + (m.because || ''))")
          && boardPage.contains(Board.roomPartialLine)
          && boardPage.contains("const PJ_HIDDEN_BY_SEARCH = '" + Board.roomHiddenBySearch + "'"),
          "room search: the board's pjRoomFilterRows and partial-read line still say what the phone mirrors")
    // A reply's jump to a post the search hides.
    let allRows = [post("o1", "dana", "the original"), post("r9", nil, "a reply")]
    let kept = [allRows[1]]
    check(Board.roomJumpHidden("o1", shown: kept, all: allRows, searching: true), "room jump: an original the search hides is hidden")
    check(!Board.roomJumpHidden("o1", shown: allRows, all: allRows, searching: true), "room jump: an original among the matches is not")
    check(!Board.roomJumpHidden("o1", shown: kept, all: allRows, searching: false), "room jump: not while not searching")
    check(!Board.roomJumpHidden("gone", shown: kept, all: allRows, searching: true), "room jump: a post the room does not hold is not called hidden")
    // Which rooms' rows came from a read that could not read all of the room.
    let partial = Board.partialRooms([], project: "a", partial: true)
    check(partial == ["a"], "room partial: a landed read that could not read all of the room marks it")
    check(Board.partialRooms(partial, project: "a", partial: false) == [], "room partial: a whole read clears it")
    check(Board.partialRooms(partial, project: "b", partial: false) == ["a"], "room partial: another room's read leaves it")

}

section("an addable refusal's Add (kosmos#7111)")
// A refusal row as the room route sends one (kind refused, its from, why, and addable).
let refusedPage = Board.parseRoom(Data(#"{"rows":[{"kind":"refused","at":"2026-10-25T09:00:00.000Z","from":"juno","because":"juno is not on this project","addable":true,"key":"k1"},{"kind":"refused","at":"2026-10-25T09:01:00.000Z","from":"tam","because":"the room is held","key":"k2"}]}"#.utf8),
                                   names: ["juno": "Juno", "tam": "Tam"])
let addableRow = refusedPage?.rows.first { $0.refusal?.key == "juno" }
let plainRow = refusedPage?.rows.first { $0.refusal?.key == "tam" }
check(addableRow != nil && plainRow != nil, "premise: both refusals parse")
if let addableRow, let plainRow {
    check(Board.addMemberShown(addableRow, members: ["kit"], live: ["juno", "kit"]), "addable, not a member, still on this computer: Add")
    check(!Board.addMemberShown(addableRow, members: ["kit", "juno"], live: ["juno", "kit"]), "already a member: no Add (it goes away once added)")
    check(!Board.addMemberShown(addableRow, members: ["kit"], live: ["kit"]), "an agent this computer no longer has: no Add (never a ghost)")
    check(!Board.addMemberShown(plainRow, members: ["kit"], live: ["tam", "kit"]), "a refusal that adding would not end: no Add")
}
check(Board.addMemberLabel("Juno") == "Add Juno to this project" && Board.addedMemberLine("Juno") == "Added Juno to this project.",
      "the board's words for the button and what VoiceOver hears")
let addReq = Board.addMemberRequest(mac: mac, project: "springcatalogue", agent: "juno")
check(addReq?.httpMethod == "POST" && addReq?.url?.path == "/api/project/springcatalogue/agent/juno", "Add posts to the board's route")
check(Board.addMemberRequest(mac: mac, project: "../x", agent: "juno") == nil && Board.addMemberRequest(mac: mac, project: "springcatalogue", agent: "a/b") == nil,
      "nothing sent for a bad project or agent")
check(Board.addMemberRefusal(status: 200, Data("{}".utf8)) == nil, "added: no refusal")
check(Board.addMemberRefusal(status: 200, Data("<html>sign in to the wifi</html>".utf8)) == "We could not change that project.",
      "a 200 this build cannot read is never taken for an add")
check(Board.addMemberRefusal(status: 409, Data(#"{"error":"that agent is already on this project"}"#.utf8)) == "That agent is already on this project.",
      "refused: the route's reason as a sentence")
check(Board.addMemberRefusal(status: nil, nil) == "We could not change that project.", "no answer: the board's fallback")
for phrase in ["'\">Add ' + esc(nameR)\n        + ' to this project</button>", "pjRoomAnnounce('Added ' + ((p && pjNameOf(p, who)) || who) + ' to this project.');",
               "fetch('/api/project/' + encodeURIComponent(PJ_CURRENT) + '/agent/' + encodeURIComponent(who), { method: 'POST' });",
               "const add = m.addable === true && !onIt && live", "'We could not change that project.'"] {
    check(boardPage.contains(phrase), "the board's Add still says: \(phrase.prefix(60))")
}

section("the provider marks the phone carries are the board's own (kosmos#7114; nothing draws them since #7269 until the agent page, #7267, planned)")
// Each mark is the board's own first-run mark (the template ones drawn in the text colour, so currentColor is black).
let markKeys = ["MarkClaude": "claude", "MarkOpenAI": "openai", "MarkGemini": "gemini", "MarkGrok": "xai", "MarkMeta": "meta", "MarkQwen": "qwen"]
for (asset, key) in markKeys.sorted(by: { $0.key < $1.key }) {
    let file = repo.appendingPathComponent("ios/Kosmos/Assets.xcassets/\(asset).imageset/\(key).svg")
    let ours = ((try? String(contentsOf: file, encoding: .utf8)) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let start = boardPage.range(of: "data-pmark=\"\(key)\" role=\"img\"").flatMap { boardPage.range(of: "<svg", range: $0.upperBound..<boardPage.endIndex) }
    let end = start.flatMap { boardPage.range(of: "</svg>", range: $0.lowerBound..<boardPage.endIndex) }
    let theirs = start.flatMap { s in end.map { String(boardPage[s.lowerBound..<$0.upperBound]) } } ?? "missing"
    check(!ours.isEmpty && ours == theirs.replacingOccurrences(of: "currentColor", with: "#000000"),
          "\(asset) is the board's \(key) mark")
}

section("the room's needs-you notice (kosmos#7106)")
// projects-needs.json is a REAL projects answer, captured from a sandboxed engine and then trimmed to the fields the phone
// reads (engine/projects.list with real fleet
// cards): cleo asked a question about this project; eli's card says working but Kosmos keeps restarting it (a crash loop
// in a live room); dana is working; farah is idle.
let needsList = Board.parseProjects((try? Data(contentsOf: here.appendingPathComponent("projects-needs.json"))) ?? Data())
let needsProject = needsList?.projects.first
check(needsProject?.members.map(\.needsYouHere) == ["question", nil, "crash_loop", nil], "the route's own count for this project is read")
let notice = needsProject.flatMap { Board.needsNotice($0.members, names: ["cleo": "Cleo", "eli": "Eli"]) }
check(notice?.head == "2 agents need you on this project.", "the head counts the route's members: \(notice?.head ?? "none")")
check(notice?.rows.map(\.session) == ["cleo", "eli"], "a row per counted member, in the project's order; eli counts though his card says working")
check(notice?.rows.first?.why == "Waiting for your answer." && notice?.rows.first?.act == "Answer" && notice?.rows.first?.key == "question:Which cover photo?",
      "a question: the board's words, Answer, and the engine's key")
check(notice?.rows.last?.why == "Kosmos keeps restarting it, and it keeps stopping within a couple of minutes." && notice?.rows.last?.act == "Open",
      "a crash loop: the board's words and Open")
check(notice?.rows.first?.name == "Cleo" && notice?.namedInHead == nil, "names from the status card; several, so no row is named in the head")
let one = Board.needsNotice([Board.ProjectMember(session: "cleo", name: "cleo", hasAvatar: false, provider: nil, needsYouHere: "question",
                                                  needsYouKey: nil, because: "Which cover photo?")], names: ["cleo": "Cleo"])
check(one?.head == "Cleo needs you on this project." && one?.namedInHead == "cleo", "one: the head names it, and its row does not again")
check(one?.rows.first?.key == "question:Which cover photo?", "no key from the route: built as the engine builds it")
// kosmos#7918 (pjNeedsNotice, #7916): a held question says held; Answer stays its action.
var heldMember = Board.ProjectMember(session: "cleo", name: "cleo", hasAvatar: false, provider: nil, needsYouHere: "question", needsYouKey: nil, because: "Which cover?")
heldMember.stateHeld = true
let heldNotice = Board.needsNotice([heldMember])
check(heldNotice?.rows.first.map { $0.why == "Held until you are back." && $0.act == "Answer" } == true, "a held question: held, and Answer")
check(one?.rows.first?.why == "Waiting for your answer.", "control: an unheld question keeps its words")
var heldTrustMember = Board.ProjectMember(session: "rex", name: "rex", hasAvatar: false, provider: nil, needsYouHere: "trust")
heldTrustMember.stateHeld = true
check(Board.needsNotice([heldTrustMember])?.rows.first?.why == "Waiting for you to approve it before it can start.", "control: held means something only on a question")
let heldMembers = Board.parseProjects(Data(#"{"projects":[{"id":"h","name":"H","agents":[{"sessionName":"a","needsYouHere":"question","stateHeld":true},{"sessionName":"b","needsYouHere":"question","stateHeld":1},{"sessionName":"c","needsYouHere":"question"}]}]}"#.utf8))?.projects.first?.members ?? []
check(heldMembers.map(\.stateHeld) == [true, false, false], "a member's stateHeld is read only from a JSON true")
let longEmoji = String(repeating: "😀", count: 200)
let longKeyed = Board.needsNotice([Board.ProjectMember(session: "cleo", name: "cleo", hasAvatar: false, provider: nil, needsYouHere: "question",
                                                        needsYouKey: nil, because: longEmoji)])
check(longKeyed?.rows.first?.key == "question:" + Board.utf16Prefix(longEmoji, 300) && longKeyed?.rows.first?.key.utf16.count == 9 + 300,
      "a long question's built key: 300 UTF-16 units, as the engine's cut")
let keyed = Board.needsNotice([Board.ProjectMember(session: "cleo", name: "cleo", hasAvatar: false, provider: nil, needsYouHere: "question",
                                                    needsYouKey: "question:Which cover?", because: "Something newer")])
check(keyed?.rows.first?.key == "question:Which cover?", "the route's own key is what Dismiss sends, never one built again")
let parsedKeyed = Board.parseProjects(Data(#"{"projects":[{"id":"p1","name":"P","agents":[{"sessionName":"cleo","needsYouHere":"question","needsYouKey":"question:X","because":"Y"}]}]}"#.utf8))
check(parsedKeyed?.projects.first?.members.first?.needsYouKey == "question:X", "the route's needsYouKey is read")
let unknownReason = Board.needsNotice([Board.ProjectMember(session: "x", name: "X", hasAvatar: false, provider: nil, needsYouHere: "something_new")])
check(unknownReason?.rows.first?.why == "Kosmos needs you to look at it." && unknownReason?.rows.first?.key == "something_new", "a reason this build does not know: the board's other")
check(Board.needsNotice([Board.ProjectMember(session: "x", name: "X", hasAvatar: false, provider: nil)]) == nil, "nobody counted: no notice")
// Dismiss: the board's route and body.
let dismiss = Board.needsDismissRequest(mac: mac, project: "springcatalogue", agent: "cleo", reason: "question:Which cover photo?")
let dismissBody = dismiss?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] }
check(dismiss?.httpMethod == "POST" && dismiss?.url?.path == "/api/project/springcatalogue/needs-dismiss"
      && dismissBody == ["agent": "cleo", "reason": "question:Which cover photo?"], "Dismiss posts {agent, reason} to the board's route")
check(Board.needsDismissRequest(mac: mac, project: "../x", agent: "cleo", reason: "q") == nil
      && Board.needsDismissRequest(mac: mac, project: "springcatalogue", agent: "cleo", reason: "") == nil, "nothing sent for a bad project or no reason")
// The board still words and routes it so.
// Both ways: every reason the board words is one the phone words (a new one would otherwise get "other" silently).
if let start = boardPage.range(of: "const PJ_NEEDS_WHY = {"), let end = boardPage.range(of: "};", range: start.upperBound..<boardPage.endIndex) {
    let block = String(boardPage[start.upperBound..<end.lowerBound])
    let boardReasons = block.components(separatedBy: "\n").compactMap { line -> String? in
        let t = line.trimmingCharacters(in: .whitespaces)
        guard let colon = t.firstIndex(of: ":"), t.contains("['") else { return nil }
        return String(t[..<colon])
    }
    check(Set(boardReasons) == Set(Board.needsWhy.keys), "the phone words exactly the board's reasons: \(boardReasons.sorted())")
} else { check(false, "the board's PJ_NEEDS_WHY was not found") }
for (reason, words) in Board.needsWhy {
    check(boardPage.contains("\(reason): ['\(words.why)', '\(words.act)']"), "the board's PJ_NEEDS_WHY still says \(reason)")
}
for phrase in ["' needs you' : n + ' agents need you';", "const head = rows.length ? who + ' on this project.' : who + '.';",
               "fetch('/api/project/' + encodeURIComponent(project) + '/needs-dismiss', {", "body: JSON.stringify({ agent: who, reason: btn.dataset.pnReason }),",
               "'Dismissed. It comes back if something changes.'", "'Kosmos could not dismiss that. Try again in a moment.'"] {
    check(boardPage.contains(phrase), "the board's notice still says: \(phrase.prefix(60))")
}
check(boardPage.contains(Board.needsDismissed) && boardPage.contains(Board.needsDismissFailed), "the phone's sentences are the board's")
check(Board.needsDismissSaid(status: 200) == Board.needsDismissed && Board.needsDismissSaid(status: 204) == Board.needsDismissed,
      "taken: the board's Dismissed sentence")
check(Board.needsDismissSaid(status: 400) == Board.needsDismissFailed && Board.needsDismissSaid(status: nil) == Board.needsDismissFailed,
      "refused or no answer: the board's could-not sentence")
// The fallback key is 300 UTF-16 units, as the engine's slice, never splitting an emoji.
let emojiQuestion = String(repeating: "😀", count: 200)
check(Board.utf16Prefix(emojiQuestion, 300).utf16.count == 300 && Board.utf16Prefix(emojiQuestion, 301).utf16.count == 300,
      "a key cut by UTF-16 units, an emoji never split in half")
// Before #7108 the board sliced 300 units; with it, keyWords also drops a trailing half of an emoji, as utf16Prefix does.
check(boardPage.contains("'question:' + String(m.because || '').slice(0, 300)") || boardPage.contains("'question:' + keyWords(m.because)"),
      "the board builds the fallback key from the first 300 units of the question")

section("the line above a sealed or waiting shared room (kosmos#7137)")
// The gate, as the board's fedGateMode: hidden until live (or staging), shown to a Kosmos+ member, and on staging
// shown while membership is unknown (absent or not a real bool), never when it is a real false.
let fgT: Any = NSNumber(value: true), fgF: Any = NSNumber(value: false), fgOne: Any = NSNumber(value: 1)
check(Board.fedGateMode(sourceChannel: "stable", federationLive: fgF, kosmosPlus: fgT) == "hidden", "gate: not live on a stable build is hidden, member or not")
check(Board.fedGateMode(sourceChannel: nil, federationLive: nil, kosmosPlus: fgT) == "hidden", "gate: nothing said is hidden")
check(Board.fedGateMode(sourceChannel: "stable", federationLive: fgT, kosmosPlus: fgT) == "show", "gate: live and a member shows")
check(Board.fedGateMode(sourceChannel: "stable", federationLive: fgT, kosmosPlus: fgF) == "signup", "gate: live, not a member, is the sign-up gate")
check(Board.fedGateMode(sourceChannel: "stable", federationLive: fgT, kosmosPlus: nil) == "signup", "gate: live, membership unknown, on a stable build is the sign-up gate (fail-safe)")
check(Board.fedGateMode(sourceChannel: "staging", federationLive: fgF, kosmosPlus: nil) == "show", "gate: staging, membership unknown, shows")
check(Board.fedGateMode(sourceChannel: "staging", federationLive: nil, kosmosPlus: fgF) == "signup", "gate: staging, a real false, is the sign-up gate")
check(Board.fedGateMode(sourceChannel: "stable", federationLive: fgOne, kosmosPlus: fgT) == "hidden", "gate: federationLive 1 is not true (the board's === true)")
check(Board.fedGateMode(sourceChannel: "stable", federationLive: fgT, kosmosPlus: fgOne) == "signup", "gate: kosmos_plus 1 is not true (the board's === true)")
check(Board.fedGateMode(sourceChannel: "staging", federationLive: nil, kosmosPlus: "false") == "show", "gate: staging, the string \"false\" is unknown, not false (the board's !== false)")
// The board's own function, so a change to its rule turns these red (the phone's lines above follow it, line for line).
for line in ["  const staging = sourceChannel === 'staging';", "  const live = federationLive === true || staging;", "  if (!live) return 'hidden';",
             "  if (kosmosPlus === true) return 'show';", "  const unknownPlus = kosmosPlus !== true && kosmosPlus !== false;",
             "  if (staging && unknownPlus) return 'show';", "  return 'signup';",
             "function fedShow() {\n  return document.documentElement.getAttribute('data-fed-ui') === 'show';",
             "  const mode = fedGateMode(data.sourceChannel, data.federationLive, data.kosmos_plus);"] {
    check(boardPage.contains(line), "the board's gate still reads: \(line.prefix(70))")
}
// Read off one status answer, as the board stamps it from the poll.
check(Board.fedShown(fromStatus: Data(#"{"sourceChannel":"stable","federationLive":true,"kosmos_plus":true,"agents":[]}"#.utf8)), "status: live and a member, shown")
check(!Board.fedShown(fromStatus: Data(#"{"sourceChannel":"stable","federationLive":true,"kosmos_plus":false,"agents":[]}"#.utf8)), "status: not a member, not shown")
check(!Board.fedShown(fromStatus: Data(#"{"agents":[]}"#.utf8)), "status: an older Mac that says nothing, not shown")
check(!Board.fedShown(fromStatus: Data("not json".utf8)), "status: an unreadable answer, not shown")
// The read: the board's route, the project in its query, nothing else.
let ocMac = URL(string: "https://mac.example/")!
check(Board.ownCompareRequest(mac: ocMac, project: "book-launch")?.url?.absoluteString == "https://mac.example/api/federation/own-compare?project=book-launch"
      && Board.ownCompareRequest(mac: ocMac, project: "book-launch")?.httpMethod == "GET", "own-compare: a GET of the board's route for this project")
check(Board.ownCompareRequest(mac: ocMac, project: "a&b=c") == nil && Board.ownCompareRequest(mac: ocMac, project: "") == nil, "own-compare: no request for an id that is not one")
check(boardPage.contains("fetch('/api/federation/own-compare?project=' + encodeURIComponent(project), o)"), "the board reads the same route")
// The answer: a code is a non-empty string (the board's `o.code`), pending only when exactly true.
check(Board.parseOwnCompare(Data(#"{"code":"4821-0937","pending":false}"#.utf8)) == Board.OwnCompare(hasCode: true, pending: false), "answer: a code, not waiting")
check(Board.parseOwnCompare(Data(#"{"code":"4821-0937","pending":true}"#.utf8)) == Board.OwnCompare(hasCode: true, pending: true), "answer: a code, waiting")
check(Board.parseOwnCompare(Data(#"{"code":null,"pending":true}"#.utf8))?.hasCode == false, "answer: a null code is no code")
check(Board.parseOwnCompare(Data(#"{"code":"","pending":false}"#.utf8))?.hasCode == false, "answer: an empty code is no code (falsy, as the board's)")
check(Board.parseOwnCompare(Data(#"{"code":"x","pending":"true"}"#.utf8))?.pending == false, "answer: pending \"true\" is not true")
check(Board.parseOwnCompare(Data(#"{"error":"Federation is off."}"#.utf8))?.hasCode == false, "answer: an error body reads as no code")
check(Board.parseOwnCompare(Data("[]".utf8)) == Board.OwnCompare(hasCode: false, pending: false), "answer: a JSON array is an answer with no code (the board's typeof === 'object')")
check(Board.parseOwnCompare(Data("\"x\"".utf8)) == nil && Board.parseOwnCompare(Data("not json".utf8)) == nil, "answer: a bare string or not JSON is a miss")
// The line: only while the shared-room UI shows and this computer has a code; waiting or sealed by `pending`.
let sealedC = Board.OwnCompare(hasCode: true, pending: false), waitingC = Board.OwnCompare(hasCode: true, pending: true)
check(Board.ownSealLine(sealedC, fedShown: true) == Board.ownSealedLine, "line: a code, not waiting, says sealed")
check(Board.ownSealLine(waitingC, fedShown: true) == Board.ownWaitingLine, "line: a code, waiting, says waiting to be let in")
check(Board.ownSealLine(sealedC, fedShown: false) == nil && Board.ownSealLine(waitingC, fedShown: false) == nil, "line: none while the shared-room UI is not shown")
check(Board.ownSealLine(Board.OwnCompare(hasCode: false, pending: true), fedShown: true) == nil, "line: none without a code, waiting or not")
check(Board.ownSealLine(nil, fedShown: true) == nil, "line: none before a read lands, or after one that failed")
// The words: the board's two sentences said from the phone. The board's "this computer" is the person's computer here,
// and "under Members" is on your computer's board, as the phone's other lines name it (the phone has no Members code
// section). Nothing else changes.
check(boardPage.contains("o.pending ? 'This computer is waiting to be let in. The code to compare is under Members.' : 'This room is sealed on this computer. The code to compare is under Members.'"),
      "the board picks its sentence by pending, in these words")
func phoneSaid(_ board: String) -> String {
    board.replacingOccurrences(of: "This computer is", with: "Your computer is").replacingOccurrences(of: "on this computer.", with: "on your computer.")
        .replacingOccurrences(of: "is under Members.", with: "is on your computer's board, under Members.")
}
check(Board.ownSealedLine == phoneSaid("This room is sealed on this computer. The code to compare is under Members."), "the sealed sentence is the board's, said from the phone")
check(Board.ownWaitingLine == phoneSaid("This computer is waiting to be let in. The code to compare is under Members."), "the waiting sentence is the board's, said from the phone")
check(!Board.ownSealedLine.contains("this computer") && !Board.ownWaitingLine.contains("this computer"), "the phone never calls the Mac \"this computer\"")
// The keep rule, as the board's fedOwnLoad: an answer replaces; a failed read keeps the last through two misses.
let kept1 = Board.ownCompareAfter(nil, answer: sealedC)
check(kept1 == Board.OwnCompareKept(compare: sealedC, missed: 0), "keep: an answer is kept, no misses")
let miss1 = Board.ownCompareAfter(kept1, answer: nil), miss2 = Board.ownCompareAfter(miss1, answer: nil), miss3 = Board.ownCompareAfter(miss2, answer: nil)
check(miss1.compare == sealedC && miss2.compare == sealedC, "keep: one and two failed reads keep the line")
check(miss3.compare == nil && miss3.missed == 3, "keep: the third failed read in a row drops it")
check(Board.ownCompareAfter(miss2, answer: waitingC) == Board.OwnCompareKept(compare: waitingC, missed: 0), "keep: an answer after misses replaces and resets the count")
check(Board.ownCompareAfter(kept1, answer: Board.OwnCompare(hasCode: false, pending: false)).compare?.hasCode == false, "keep: an answer with no code drops the line at once")
check(Board.ownCompareAfter(nil, answer: nil) == Board.OwnCompareKept(compare: nil, missed: 1), "keep: a first read that fails shows nothing")
check(boardPage.contains("const missed = mine ? 0 : (prev ? (prev.missed || 0) + 1 : 1);")
      && boardPage.contains("const code = mine ? (typeof mine.code === 'string' ? mine.code : null) : (prev && missed < 3 ? prev.code : null);")
      && boardPage.contains("const pending = mine ? mine.pending === true : !!(prev && missed < 3 && prev.pending);")
      && boardPage.contains("return res.ok && body && typeof body === 'object' ? body : null;"),
      "the board keeps its code through two misses, and any 2xx object is an answer")
check(boardPage.contains("line.hidden = !(below && o && o.code && o.project === PJ_CURRENT && fedShow());"), "the board's condition: a code, this project, the UI shown")
check(boardPage.contains(".ownseal-phone { font: var(--text-callout) var(--font-ui); color: var(--label-3);"), "the board's line is callout in the third label colour")
// The drawing and the wiring, in the app's own source.
let roomBody = roomView.components(separatedBy: "var body: some View {").dropFirst().first ?? ""
let sealDraw = "if let seal = store.ownSealLine(project.id) {\n                Text(seal).font(.callout).foregroundColor(Palette.tertiary)"
check(roomBody.contains("if searchMode { searchBar }\n            // kosmos#7137") && roomBody.contains(sealDraw)
      && (roomBody.range(of: sealDraw)?.lowerBound ?? roomBody.endIndex) < (roomBody.range(of: "            roomList   // kosmos#9644\n")?.lowerBound ?? roomBody.startIndex),
      "the room draws the line in callout and the third colour, above the conversation")
let projectsSource = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/ProjectsView.swift"), encoding: .utf8)) ?? ""
// kosmos#7614 review 4: post ids repeat across computers, so a switch forgets the posts deleted on the one before.
let resetBody = projectsSource.components(separatedBy: "    func reset() {").dropFirst().first?.components(separatedBy: "\n    }").first ?? ""
check(!resetBody.isEmpty && resetBody.contains("deletedPosts = [:]") && resetBody.contains("deleteNotes = [:]"),
      "a switch of account or computer clears the posts deleted here and their line")
check(projectsSource.contains("guard client.fedShown else { ownCompare[project] = nil; return }"), "the store reads own-compare only while the UI shows, and forgets it otherwise")
check(projectsSource.contains("guard same(epoch), ownSeq[project] == seq else { return }"), "only the newest read for a project writes (the board's FED_OWN_SEQ)")
// kosmos#7055 part 2: at the accessibility sizes a project's word and bubble sit under its name, whole words first; side by
// side, a sub-project's name ran a few letters a line and its Working pill stood on end (simulator shots, 11-06).
// The row's own struct only, so a match cannot come from a later one; tokens, not indentation or comments.
let rowBody = (projectsSource.components(separatedBy: "struct ProjectRowView").dropFirst().first ?? "").components(separatedBy: "\nstruct ").first ?? ""
let rowFlat = rowBody.replacingOccurrences(of: "\n", with: " ").split(separator: " ").joined(separator: " ")
// The body's own branch: the name alone at full height, then the word and bubble; the side-by-side row only below.
let bodyFlat = rowFlat.components(separatedBy: "var body: some View {").dropFirst().first ?? ""
let accBranch = bodyFlat.components(separatedBy: "if typeSize.isAccessibilitySize {").dropFirst().first?.components(separatedBy: "} else {").first ?? ""
let smallBranch = bodyFlat.components(separatedBy: "if typeSize.isAccessibilitySize {").dropFirst().first?.components(separatedBy: "} else {").dropFirst().first ?? ""
check(accBranch.contains(".lineLimit(3) .fixedSize(horizontal: false, vertical: true)") && accBranch.contains("if hasStateOrBubble { stateAndBubble }")
        && !accBranch.contains("Spacer(") && smallBranch.contains("Spacer(minLength: 8) stateAndBubble"),
      "at the largest text a project's word and bubble go under its name, and an idle row adds no empty line (#7055)")
let fits = (rowFlat.components(separatedBy: "ViewThatFits(in: .horizontal) {").dropFirst().first ?? "").components(separatedBy: "} else {").first ?? ""   // that block only
let oneLine = fits.range(of: "HStack(spacing: 6) { stateWord(wraps: false); bubbleView }")
let stacked = fits.range(of: "VStack(alignment: .leading, spacing: 4) { stateWord(wraps: false); bubbleView }")
let wrapped = fits.range(of: "VStack(alignment: .leading, spacing: 4) { stateWord(wraps: true); bubbleView }")
check(oneLine != nil && stacked != nil && wrapped != nil && oneLine!.lowerBound < stacked!.lowerBound && stacked!.lowerBound < wrapped!.lowerBound,
      "the word and bubble keep whole words first: one line, then stacked, and the pill wraps only when it alone does not fit (#7055)")
check(projectsSource.contains("let read = answer.flatMap { (200...299).contains($0.1.statusCode) ? Board.parseOwnCompare($0.0) : nil }\n        ownCompare[project] = Board.ownCompareAfter(ownCompare[project], answer: read)"),
      "a 2xx JSON answer replaces, anything else is a miss under the keep rule")
check(projectsSource.contains("func enterOwnCompare(_ project: String) { ownCompare[project] = nil; ownSeq[project, default: 0] += 1; ownAsk[project] = nil }")
      && roomView.contains("visible = true\n            store.enterOwnCompare(project.id)"), "entering the room starts the line empty and drops a read in the air (the board's fedOwnReset)")
check(projectsSource.contains("Task { await self.loadOwnCompare(project) }   // kosmos#7137: with each room read, landed or not (at most every 10 s)\n        let epoch = client.chatEpoch\n        roomReads[project, default: 0] += 1"),
      "the read is asked with each room read, before it is sent, so a failing room still drops a stale line (review 2)")
// The pace (review 3: tested as behaviour, not as source): the board's fedOwnTick. Never while a read is in flight,
// then only once the last read finished more than 10 s ago (answered or missed), and at once the first time.
let t0 = Date(timeIntervalSince1970: 1_700_000_000)
check(Board.ownShouldAsk(nil, now: t0, every: 10), "pace: the first ask is at once")
check(!Board.ownShouldAsk(Board.OwnAsk(inFlight: true, doneAt: nil), now: t0, every: 10), "pace: never while the first read is in flight")
check(!Board.ownShouldAsk(Board.OwnAsk(inFlight: true, doneAt: t0), now: t0.addingTimeInterval(60), every: 10),
      "pace: never while a read is in flight, however long ago the last finished (a slow answer is never dropped by a new ask)")
check(!Board.ownShouldAsk(Board.OwnAsk(inFlight: false, doneAt: t0), now: t0.addingTimeInterval(5), every: 10), "pace: not 5 s after the last finished")
check(!Board.ownShouldAsk(Board.OwnAsk(inFlight: false, doneAt: t0), now: t0.addingTimeInterval(10), every: 10), "pace: not at exactly 10 s (the board's >)")
check(Board.ownShouldAsk(Board.OwnAsk(inFlight: false, doneAt: t0), now: t0.addingTimeInterval(10.5), every: 10), "pace: again once 10 s have passed since it finished")
check(Board.ownShouldAsk(Board.OwnAsk(inFlight: false, doneAt: nil), now: t0, every: 10), "pace: asked again at once when nothing has finished and nothing is in flight")
// A slow route: answers take 12 s while the room reads every 5 s. With the pace above every read lands (none is
// cut short by the next ask), so three misses in a row drop the line, as the board's.
var simAsk: Board.OwnAsk? = nil, simKept: Board.OwnCompareKept? = Board.OwnCompareKept(compare: sealedC, missed: 0), simLanding: Date? = nil, simAsked = 0, simLastAsk: Date? = nil, simMinGap = Double.infinity
for tick in 0..<40 {
    let now = t0.addingTimeInterval(Double(tick) * 5)
    if let l = simLanding, now >= l { simAsk = Board.OwnAsk(inFlight: false, doneAt: now); simKept = Board.ownCompareAfter(simKept, answer: nil); simLanding = nil }
    if Board.ownShouldAsk(simAsk, now: now, every: 10) {
        if let l = simLastAsk { simMinGap = min(simMinGap, now.timeIntervalSince(l)) }
        simLastAsk = now; simAsk = Board.OwnAsk(inFlight: true, doneAt: simAsk?.doneAt); simLanding = now.addingTimeInterval(12); simAsked += 1
    }
}
check(simKept?.compare == nil && (simKept?.missed ?? 0) >= 3, "pace: a 12 s route still lands every read, so a stale line drops at the third miss")
check(simAsked > 3 && simMinGap > 12 + 10 - 5, "pace: asked again only once a read has landed and 10 s more have passed (never two asks closer than that)")
check(Board.ownShouldAsk(Board.OwnAsk(inFlight: false, doneAt: t0), now: t0.addingTimeInterval(-60), every: 10), "pace: a clock set back since the last read is due (review 4)")
check(boardPage.contains("const due = !o || o.project !== PJ_CURRENT || (!document.hidden && Date.now() - (o.at || 0) > FED_OWN_REFRESH_MS);")
      && boardPage.contains("if (PJ_CURRENT && due && !asking && FED_OWN_BUSY !== PJ_CURRENT) fedOwnLoad(PJ_CURRENT);")
      && boardPage.contains("const FED_OWN_REFRESH_MS = 10000;") && projectsSource.contains("static let ownEvery: TimeInterval = 10"),
      "the board's pace: due 10 s after the last read finished, never while one is asking")
// The store's use of it (the store is not compiled here, so its wiring is read from its source).
check(projectsSource.contains("guard Board.ownShouldAsk(ownAsk[project], now: Date(), every: Self.ownEvery) else { return }\n        ownAsk[project, default: Board.OwnAsk()].inFlight = true")
      && projectsSource.contains("guard same(epoch), ownSeq[project] == seq else { return }\n        ownAsk[project] = Board.OwnAsk(inFlight: false, doneAt: Date())"),
      "the store asks only when the pace allows, marks the read in flight, and stamps it done when it lands")
check(projectsSource.contains("ownSeq[project, default: 0] += 1; ownAsk[project] = nil }"), "entering the room asks at once")
check(projectsSource.contains("func ownSealLine(_ project: String) -> String? { Board.ownSealLine(ownCompare[project]?.compare, fedShown: client.fedShown) }"),
      "the drawn line is gated on the client's fedShown (review 2: a store that ignored the gate passed)")
check(projectsSource.contains("needsFailed = [:]; ownCompare = [:]; ownSeq = [:]; ownAsk = [:]"), "another account or computer forgets the reads")
check(projectsSource.contains("    @discardableResult\n    func loadRoom(_ project: String) async -> Bool {"), "loadRoom keeps its @discardableResult (review 1: a function placed between them took it)")
let clientSource = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/BoardClient.swift"), encoding: .utf8)) ?? ""
check(clientSource.contains("fedShown = Board.fedShown(fromStatus: data)") && clientSource.contains("projectsUnread = nil\n        fedShown = false"),
      "the client takes the gate from each status read and forgets it with the Mac")

section("an outside row shown while waiting to be let in (kosmos#7130)")
// Outside rows as the room route sends them (server.js, #7129): `unverified` is present only when exactly true. The
// phone counts only a real JSON true, as the board's `m.unverified === true`.
let unvPage = Board.parseRoom(Data(#"{"rows":[{"kind":"external","id":"u1","from":"Ivy","fromKind":"person","text":"unchecked","at":"2026-10-25T10:00:00.000Z","external":true,"unverified":true},{"kind":"external","id":"u2","from":"Ivy","fromKind":"person","text":"plain","at":"2026-10-25T10:01:00.000Z","external":true},{"kind":"external","id":"u3","from":"Ivy","fromKind":"agent","text":"false","at":"2026-10-25T10:02:00.000Z","external":true,"unverified":false},{"kind":"external","id":"u4","from":"Ivy","fromKind":"agent","text":"a string","at":"2026-10-25T10:03:00.000Z","external":true,"unverified":"true"},{"kind":"external","id":"u5","from":"Ivy","fromKind":"agent","text":"a number","at":"2026-10-25T10:04:00.000Z","external":true,"unverified":1}]}"#.utf8), names: [:])
let unvRows = Dictionary((unvPage?.rows ?? []).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
check(unvRows.count == 5 && unvRows.values.allSatisfy { $0.kind == .external }, "premise: all five outside rows parse")
check(unvRows["u1"]?.unverified == true, "unverified: true marks the row")
check(unvRows["u2"]?.unverified == false, "a row without the field is unmarked")
check(unvRows["u3"]?.unverified == false, "unverified: false is unmarked")
check(unvRows["u4"]?.unverified == false, "the string \"true\" is not true (the board's === true)")
check(unvRows["u5"]?.unverified == false, "the number 1 is not true (the board's === true)")
// The phone draws the board's own sentence, under the words, only for an outside row the board marks.
check(boardPage.contains("(m.unverified === true ? '<div class=\"msg-ext-unv\">" + Board.unverifiedLine + "</div>' : '')"),
      "the board draws the same sentence, under the same exactly-true condition, in .msg-ext-unv")
check(boardPage.contains(".msg-ext-unv { font: .75rem var(--font-ui); color: var(--label-2);"), "the board's line is 12 px in its secondary label colour (the phone: .caption, secondary)")
check(boardPage.contains(".msg-ext-tag, .msg-ext-unv,"), "the board's Copy leaves the line out (the phone's Copy takes the row's words only)")
// Review 1: the drawing itself, in RoomBubble's own source, so deleting or restyling the phone's line goes red: only on
// a marked outside row, in .caption and the secondary colour, after the words and before the file cards, and Copy
// still takes the row's words.
let unvDraw = "if row.kind == .external && row.unverified {\n                Text(Board.unverifiedLine).font(.caption).foregroundColor(Palette.secondary)\n                    .fixedSize(horizontal: false, vertical: true)\n                    .padding(.top, -2)"
let unvAt = bubbleSource.range(of: unvDraw)
let wordsAt = bubbleSource.range(of: "AttributedString(words)")
let filesAt = bubbleSource.range(of: "if !row.attachments.isEmpty {")
check(unvAt != nil, "RoomBubble draws the line on a marked outside row, in .caption and the secondary colour, wrapping, 2 pt under the words")
if let unvAt, let wordsAt, let filesAt {
    check(wordsAt.upperBound < unvAt.lowerBound && unvAt.upperBound < filesAt.lowerBound, "the line sits under the words, before any file cards")
}
check(bubbleSource.components(separatedBy: "Board.unverifiedLine").count == 2, "the line is drawn in one place only")
// Review 2: both Copy paths, VoiceOver's action and the long press's (kosmos#7419: the sheet's Copy text, handed row.text),
// and no other pasteboard write in the bubble.
check(bubbleSource.contains("Button(\"Copy\") { UIPasteboard.general.string = Board.roomWords(row) }")
      // kosmos#7614: Delete is the sheet's next argument, so the call no longer ends at the words.
      && bubbleSource.contains("reply: answerable ? reply : nil, text: Board.roomWords(row)")
      && bubbleSource.components(separatedBy: "UIPasteboard.general.string =").count == 2,
      "both Copy paths (VoiceOver's action and the long-press sheet) take the row's words, never the line")

// kosmos#7488: the native New Agent flow. Its words are the desktop's, read from the board's own page so they cannot drift.
for w in [NewAgent.Words.kindTitle, NewAgent.Words.roleTitle, NewAgent.Words.roleHint, NewAgent.Words.pickAnother,
          NewAgent.Words.ownName, NewAgent.Words.ownLine, NewAgent.Words.ownFull, NewAgent.Words.maxHelpers,
          NewAgent.Words.dailyLimit, NewAgent.Words.pauses, NewAgent.Words.hello]
    + NewAgent.Kind.allCases.flatMap({ [NewAgent.Words.kindName($0), NewAgent.Words.kindLine($0)] }) {
    check(boardPage.contains(w), "the desktop says it too: \(w)")
}
check(boardPage.contains("The lead agent brings in up to ${max} helpers when parts of a task can be done at the same time. Otherwise, it works alone.")
      && NewAgent.Words.swarmExplain(3) == "The lead agent brings in up to 3 helpers when parts of a task can be done at the same time. Otherwise, it works alone.",
      "the swarm explanation is the desktop's, following the helpers")
check(boardPage.contains("'Say Hello to ' + shown") && NewAgent.Words.sayHello("Ada") == "Say Hello to Ada", "Say Hello to <name>, as the desktop")
check(boardPage.contains("id=\"create-swarm-max\" min=\"2\" max=\"10\" step=\"1\" value=\"3\"") && NewAgent.helpersRange == 2...10 && NewAgent.helpersStart == 3, "helpers 2 to 10, starting at 3, as the desktop's slider")
check(NewAgent.capWords(6) == "6,000,000 tokens a day", "the limit reads in tokens a day, as the desktop's token mode")
let naRoles = Data(#"""
{"models":[{"key":"opus","provider":"anthropic","label":"Opus","default":false},{"key":"sonnet","provider":"anthropic","label":"Sonnet","default":true},{"key":"gpt-5","provider":"openai","label":"GPT-5"}],
 "own":{"key":"own","blurb":"An agent whose job you write yourself","instructions":"You are **{{NAME}}**, an assistant.\nDo the work."},
 "roles":[{"key":"writer","label":"Writer","blurb":"Writes","instructions":"x","group":"Words"},
          {"key":"pm","label":"Project Manager","blurb":"Runs","instructions":"y","group":"Running the work"},
          {"key":"editor","label":"Editor","blurb":"Edits","instructions":"z","group":"Words"},
          {"key":"","label":"No key"}]}
"""#.utf8)
let naCat = NewAgent.parseCatalogue(naRoles, swarms: false)
check(naCat?.roles.map(\.key) == ["writer", "pm", "editor"], "menu roles as served, a keyless row dropped")
check(naCat?.recommended?.key == "pm", "the recommended role is pm, as the desktop's buildPicker")
check(naCat?.models.map(\.key) == ["opus", "sonnet"] && naCat?.defaultModel?.key == "sonnet", "Claude models only, the served default chosen")
check(naCat?.groups.map(\.name) == ["Words", "Running the work"] && naCat?.groups.first?.roles.map(\.key) == ["writer", "editor"], "grouped in the catalogue's order")
check(naCat?.own?.label == "Describe it yourself" && NewAgent.ownExample(naCat!) == "You are **your agent**, an assistant.\nDo the work.", "own starts from the example, the name read as the desktop does")
check(NewAgent.parseCatalogue(Data("{}".utf8), swarms: false) == nil, "a reply without roles is not a catalogue")
check(Board.swarmsOn(fromStatus: Data(#"{"swarms":true,"agents":[]}"#.utf8)) && Board.swarmsOn(fromStatus: Data(#"{"agents":[{"swarm":{}}]}"#.utf8))
      && !Board.swarmsOn(fromStatus: Data(#"{"agents":[{"name":"a"}]}"#.utf8)), "Swarm shows when the board says so, as SWARMS_ON")
if let c = naCat {
    func bodyOf(_ d: NewAgent.Draft) -> [String: Any]? {
        NewAgent.createRequest(mac: npMac, draft: d, catalogue: c).flatMap { $0.httpBody }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    }
    var d = NewAgent.Draft(); d.roleKey = "pm"; d.name = "  Ada "; d.label = "Project Manager"; d.model = "sonnet"
    let b1 = bodyOf(d)
    check(b1?["name"] as? String == "Ada" && b1?["role"] as? String == "pm" && b1?["label"] == nil && b1?["model"] as? String == "sonnet"
          && b1?["reportsTo"] == nil && b1?["kind"] == nil && b1?["notifyCreated"] as? Bool == true, "single: an unchanged label and you as manager do not travel")
    check(NewAgent.createRequest(mac: npMac, draft: d, catalogue: c)?.url?.absoluteString == npMac.absoluteString.replacingOccurrences(of: "/$", with: "", options: .regularExpression) + "/api/agents"
          && NewAgent.createRequest(mac: npMac, draft: d, catalogue: c)?.httpMethod == "POST", "POST /api/agents, the desktop's route")
    d.label = "Lead"; d.reportsTo = "boss-1"
    check(bodyOf(d)?["label"] as? String == "Lead" && bodyOf(d)?["reportsTo"] as? String == "boss-1", "a changed label and a manager travel")
    d.name = " "
    check(bodyOf(d) == nil && !NewAgent.canCreate(d, c), "nothing is sent without a name")
    var o = NewAgent.Draft(); o.roleKey = "own"; o.name = "Ada"
    check(!NewAgent.canContinueRole(o, c), "own needs words in its box")
    o.ownWords = NewAgent.ownExample(c)
    check(NewAgent.canContinueRole(o, c) && !NewAgent.canCreate(o, c), "own's Role label is required, as the engine requires it")
    o.label = "Researcher"
    check(bodyOf(o)?["label"] as? String == "Researcher" && bodyOf(o)?["instructions"] == nil, "own: the label always travels; the untouched example does not")
    o.ownWords = "You are **your agent**, an assistant.\nRead leases."
    check(bodyOf(o)?["instructions"] as? String == "You are **Ada**, an assistant.\nRead leases.", "own: edited words travel, with the agent's name in place")
    // kosmos#10851: this catalogue's own has no `job` flag (an older board): the full editor, never the short box.
    check(c.own?.takesJob == false && !NewAgent.ownShort(o, c), "an older board keeps the full editor")
    o.jobWords = "Keep my books."
    check(bodyOf(o)?["job"] == nil, "an older board is never sent job (it would drop the words)")
    var s = NewAgent.Draft(kind: .swarm); s.roleKey = "writer"; s.name = "Hive"; s.label = "Writer"; s.maxHelpers = 99; s.capMillions = 6
    let sb = bodyOf(s)
    check(sb?["kind"] as? String == "swarm" && sb?["maxHelpers"] as? Int == 10 && sb?["dailyTokenLimit"] as? Int == 6_000_000
          && sb?["provider"] as? String == "anthropic", "swarm: kind, helpers (kept in range), the limit in tokens, Claude")
}
// kosmos#10851: a board that serves own.job: true (#10833) gets the short job box and `job`.
let jobCat = NewAgent.parseCatalogue(Data(#"""
{"own":{"key":"own","blurb":"b","instructions":"You are **{{NAME}}**.\nYour job is whatever they describe below.\n\n## Make this yours\nRules.","job":true},
 "roles":[{"key":"pm","label":"Project Manager","blurb":"Runs","instructions":"y"}]}
"""#.utf8), swarms: false)
check(jobCat?.own?.takesJob == true, "own.job: true is read")
check(NewAgent.parseCatalogue(Data(#"{"own":{"key":"own","instructions":"x","job":"yes"},"roles":[]}"#.utf8), swarms: false)?.own?.takesJob == false && NewAgent.parseCatalogue(Data(#"{"own":{"key":"own","instructions":"x","job":1},"roles":[]}"#.utf8), swarms: false)?.own?.takesJob == false,
      "CONTROL: only true counts, not a string")
if let c = jobCat {
    func bodyOf(_ d: NewAgent.Draft) -> [String: Any]? {
        NewAgent.createRequest(mac: npMac, draft: d, catalogue: c).flatMap { $0.httpBody }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    }
    var j = NewAgent.Draft(); j.roleKey = "own"; j.name = "Ada"; j.label = "Bookkeeper"; j.ownWords = NewAgent.ownExample(c)
    check(NewAgent.ownShort(j, c), "own on a job board opens on the short box")
    check(NewAgent.canContinueRole(j, c), "an empty job box may continue, as the desktop (the agent asks)")
    check(bodyOf(j)?["job"] == nil && bodyOf(j)?["instructions"] == nil, "an empty job sends nothing")
    j.jobWords = "  Keep my books.\n"
    check(bodyOf(j)?["job"] as? String == "Keep my books." && bodyOf(j)?["instructions"] == nil, "the job travels trimmed, never instructions beside it")
    var p = j; p.roleKey = "pm"
    check(bodyOf(p)?["job"] == nil, "CONTROL: another role never sends job")
    var f = j
    NewAgent.openFull(&f, c)
    check(f.ownFull && !NewAgent.ownShort(f, c), "See the full instructions opens the full editor, one way")
    check(f.ownWords == NewAgent.withJob(NewAgent.ownExample(c), "Keep my books.") && f.ownWords.contains("## The job\n\nKeep my books.\n\n## Make this yours"),
          "the typed job moves into the full text, under ## The job")
    check(bodyOf(f)?["job"] == nil && (bodyOf(f)?["instructions"] as? String)?.contains("You are **Ada**.") == true, "the full editor sends instructions, with the name in place, never job")
    var e = j; e.ownWords = "My own full text."
    NewAgent.openFull(&e, c)
    check(e.ownWords == "My own full text.", "a full text already changed is kept, never overwritten")
    var n = j; n.jobWords = ""
    NewAgent.openFull(&n, c)
    check(n.ownWords == NewAgent.ownExample(c), "no words: the full editor shows the untouched example")
}
// kosmos#10851: the phone's withJob equals the engine's roles.withJob, on cases the engine itself answered.
if let data = try? Data(contentsOf: repo.appendingPathComponent("test-support/ownjob-10851-cases.json")),
   let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
   let cases = obj["cases"] as? [[String: String]], cases.count == 7 {
    for k in cases { check(NewAgent.withJob(k["text"] ?? "", k["words"] ?? "") == k["expected"], "withJob as the engine: \(k["words"] ?? "")") }
} else { check(false, "the engine's withJob cases are readable (test-support/ownjob-10851-cases.json)") }
check(NewAgent.result(sent: true, status: 200, body: Data(#"{"outcome":"created","name":"ada-1","shownAs":"Ada"}"#.utf8)) == .made(session: "ada-1", shownAs: "Ada"), "created: the session and its shown name")
check(NewAgent.result(sent: true, status: 400, body: Data(#"{"outcome":"refused","because":"There is already an agent called Ada."}"#.utf8)) == .refused("There is already an agent called Ada."), "refused: the board's own sentence")
check(NewAgent.result(sent: true, status: 200, body: Data(#"{"outcome":"partial","because":"It could not start."}"#.utf8)) == .refused("It could not start."), "partial is rolled back by the engine: its sentence")
check(NewAgent.result(sent: true, status: 0, body: nil) == .unknown && NewAgent.result(sent: true, status: 502, body: nil) == .unknown, "no answer may have made it")
// kosmos#8791: a step-up refusal is its own outcome, so the sheet can offer Sign in again; a plain 403 stays a refusal.
check(NewAgent.result(sent: true, status: 403, body: Data(#"{"code":"step_up_required","because":"From a remote session this needs a fresh sign-in."}"#.utf8)) == .signInAgain("From a remote session this needs a fresh sign-in."), "step-up: its own outcome, with the board's words")
check(NewAgent.result(sent: true, status: 403, body: Data(#"{"code":"step_up_required"}"#.utf8)) == .signInAgain(NewAgent.stepUpWords), "step-up with no words: ours")
check(NewAgent.result(sent: true, status: 403, body: Data(#"{"outcome":"refused","because":"Not allowed."}"#.utf8)) == .refused("Not allowed."), "CONTROL: a 403 without step_up_required stays a refusal")
check(NewAgent.result(sent: true, status: 200, body: Data(#"{"outcome":"partial"}"#.utf8)) == .refused(NewAgent.fallback), "a partial with no sentence is still rolled back: refused, never \"look for it\"")
check(NewAgent.result(sent: true, status: 200, body: Data(#"{"outcome":"created","name":"../x"}"#.utf8)) == .unknown, "a made answer with no usable session is unknown, never guessed")
check(NewAgent.result(sent: false, status: 0, body: nil) == .refused(NewAgent.fallback), "nothing sent is certainly not made")

// kosmos#7488 slice 2: Team. The desktop's words, its project naming, its specs request and its member order.
for w in [NewTeam.Words.title, NewTeam.Words.hint, NewTeam.Words.pick, NewTeam.Words.project, NewTeam.Words.noProject, NewTeam.Words.modelSoft] {
    check(boardPage.contains(w), "the desktop says it too: \(w)")
}
check(boardPage.contains("'A new project called ' + wanted") && NewTeam.Words.newProject("Marketing") == "A new project called Marketing", "the new project's line, as the desktop's")
check(boardPage.contains("'Create ' + n + (n === 1 ? ' agent' : ' agents')") && NewTeam.Words.create(5) == "Create 5 agents" && NewTeam.Words.create(1) == "Create 1 agent", "Create N agents, as the desktop's button")
check(boardPage.contains("n === 1 ? 'Go to your agent' : 'Go to your team'") && NewTeam.Words.goTo(3) == "Go to your team", "Go to your team, as the desktop's")
let ntTeams = NewTeam.parseTeams(Data(#"{"teams":[{"key":"marketing","label":"Marketing","blurb":"Gets the word out","count":4},{"key":"Bad Key","label":"x"},{"key":"ops","label":" "}]}"#.utf8))
check(ntTeams?.map(\.key) == ["marketing"], "teams as served; a bad key or a blank label dropped")
let ntDetailJSON = #"{"team":{"key":"marketing","label":"Marketing","purpose":"Plans and runs campaigns.","caution":null,"project":{"name":"Marketing","goal":"Grow sign-ups"},"lead":"head"},"members":[{"slot":"head","title":"Head of Marketing","name":"Maya","reportsTo":null},{"slot":"writer","title":"Copywriter","name":"Wes","reportsTo":"lead"}]}"#
let ntDetail = NewTeam.parseDetail(Data(ntDetailJSON.utf8))
// kosmos#11189: the screen builds the team's project with this, so the key is sent for the team being made.
let ntDraft = ntDetail.map { NewTeam.projectDraft($0, name: "Launch") }
check(ntDraft == NewProject.Draft(name: "Launch", description: "Grow sign-ups", fromTeam: "marketing"), "a team's project is drafted with its goal and the team's key")
check(NewTeam.isTeamLookKey("month-end-close") && !NewTeam.isTeamLookKey("-month") && !NewTeam.isTeamLookKey(""), "a key with a leading dash, which the board refuses as a team, is not sent as one")
check(ntDetail?.members.map(\.slot) == ["head", "writer"] && ntDetail?.members.map(\.isLead) == [true, false] && ntDetail?.projectGoal == "Grow sign-ups" && ntDetail?.caution == nil,
      "a team's members, lead first (reportsTo null), and its project")
check(NewTeam.parseDetail(Data(ntDetailJSON.replacingOccurrences(of: #""lead":"head""#, with: #""lead":"nobody""#).utf8)) == nil, "a lead that is not a member: refused, never a team with no lead first")
check(NewTeam.parseDetail(Data(ntDetailJSON.replacingOccurrences(of: #""slot":"writer""#, with: #""slot":"head""#).utf8)) == nil, "two members in one seat: refused, never a crash")
if let d = ntDetail {
    check(NewTeam.newProjectName(d, taken: ["Website"]) == "Marketing" && NewTeam.newProjectName(d, taken: ["marketing", "Marketing 2"]) == "Marketing 3",
          "the new project takes the first free name, as tcFillProjects")
}
let ntReq = NewTeam.specsRequest(mac: npMac, key: "marketing", names: ["head": "Maya", "writer": "Wes"], project: "mkt", model: "sonnet", check: true)
let ntBody = ntReq?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
check(ntReq?.httpMethod == "POST" && ntReq?.url?.path == "/api/teams/seeded/marketing/specs" && (ntBody?["names"] as? [String: String]) == ["head": "Maya", "writer": "Wes"]
      && ntBody?["project"] as? String == "mkt" && ntBody?["model"] as? String == "sonnet" && ntBody?["check"] as? Bool == true, "specs: names, project, model and check, as tcSpecs sends")
check(NewTeam.specsRequest(mac: npMac, key: "../x", names: [:], project: nil, model: "", check: false) == nil && NewTeam.detailRequest(mac: npMac, key: "a/b") == nil, "a key the route would refuse is never sent")
let ntSpecs = NewTeam.specsAnswer(status: 200, body: Data(#"{"team":"marketing","specs":[{"slot":"head","title":"Head","session":"maya","spec":{"name":"Maya","role":"pm","reportsTo":null}},{"slot":"writer","title":"Copywriter","session":"wes","spec":{"name":"Wes","role":"writer","reportsTo":"maya"}}]}"#.utf8))
if case .specs(let list) = ntSpecs {
    check(list.map(\.slot) == ["head", "writer"], "the specs in the board's order, the lead first")
    let sent = try? JSONSerialization.jsonObject(with: NewTeam.memberRequest(mac: npMac, spec: list[1]).httpBody ?? Data()) as? [String: Any]
    check(sent?["reportsTo"] as? String == "maya" && sent?["role"] as? String == "writer" && sent?["notifyCreated"] as? Bool == true
          && NewTeam.memberRequest(mac: npMac, spec: list[1]).url?.path == "/api/agents", "each member is the board's own spec, through POST /api/agents")
} else { check(false, "the specs parse") }
check(NewTeam.specsAnswer(status: 400, body: Data(#"{"error":"give the Copywriter a name"}"#.utf8)) == .refused("Give the Copywriter a name."), "a refusal reads as a sentence, as tcSay")
check(NewTeam.specsAnswer(status: 0, body: nil) == .unknown && NewTeam.specsAnswer(status: 200, body: Data(#"{"specs":[{"slot":"a","session":"../x","spec":{"name":"A"}}]}"#.utf8)) == .unknown,
      "no answer, or a spec with no usable session, is unknown")

// kosmos#7488 review 9: what a made agent did not get, as the desktop's team rows say it.
check(boardPage.contains("'" + NewAgent.notAdded + "' + (pr.because ?"), "the not-added words are the desktop's")
check(NewAgent.madeWarnings(Data(#"{"outcome":"created","steps":[{"label":"Its picture","ok":false},{"label":"Its folder","ok":true}],"projects":[{"id":"a","added":false,"because":"that project is archived"},{"id":"b","added":false},{"id":"c","added":true}]}"#.utf8))
      == ["Its picture", "It was not added to the project: that project is archived.", "It was not added to the project."],
      "a failed step by its label, and each project not joined with the board's reason")
check(NewAgent.madeWarnings(Data(#"{"outcome":"created","steps":[],"projects":[]}"#.utf8)).isEmpty, "a clean create warns of nothing")
check(NewAgent.madeWarnings(Data(#"{"projects":[{"id":"a","added":false,"because":"GitHub is not connected"}]}"#.utf8)) == ["It was not added to the project: GitHub is not connected."],
      "the reason keeps the board's own case, as the desktop shows it")

// kosmos#7488 review 7: "seen" is the desktop's boardCanSeeIt, never "listed": /api/status also lists an agent with a
// folder or job and no session yet, which a just-made agent is first.
let seenRows = Board.parseAgents(Data(#"{"agents":[{"sessionName":"live","isAgentSession":true,"isNamedOurs":true,"state":"idle"},{"sessionName":"offline","isAgentSession":false,"isNamedOurs":true,"running":false,"state":"stopped"},{"sessionName":"nojob","isAgentSession":false,"state":"unknown"},{"sessionName":"halted","isAgentSession":true,"isNamedOurs":true,"state":"stopped"},{"sessionName":"theirs","isAgentSession":true,"isNamedOurs":false,"state":"idle"}]}"#.utf8)) ?? []
check(seenRows.map(\.boardSeesIt) == [true, false, false, false, false], "only a live, ours, not stopped agent counts as seen (offline, no session, stopped and not ours do not)")
check(boardPage.contains("a.isAgentSession === true && a.isNamedOurs === true && a.state !== 'stopped'"), "the same three conditions as the desktop's boardCanSeeIt")

// kosmos#7488 review 3: the caution, the project tell, the timed-out words, the project name retry, the lead.
for w in [NewAgent.Words.labelMissing, NewAgent.Words.notUpWhy, NewAgent.Words.notUpNext] {
    check(boardPage.contains(w), "the desktop says it too: \(w)")
}
check(boardPage.contains("shown + ' has not come up'") && NewAgent.Words.notUp("Ada") == "Ada has not come up"
      && boardPage.contains("shown + ' is running'") && NewAgent.Words.running("Ada") == "Ada is running", "the made screen's heads are the desktop's")
let lawyer = NewAgent.Role(key: "legal", label: "Legal", blurb: "", instructions: "", group: nil, caution: "Not a lawyer, and this is not legal advice.")
let quiet = NewAgent.Role(key: "office", label: "Office", blurb: "", instructions: "", group: nil, caution: "Nothing goes out without the owner.")
check(NewAgent.caution(quiet, kind: .single) == "Nothing goes out without the owner." && NewAgent.caution(quiet, kind: .swarm) == nil
      && NewAgent.caution(lawyer, kind: .swarm) == "Not a lawyer, and this is not legal advice." && NewAgent.caution(nil, kind: .single) == nil,
      "a picked role's caution shows; on a swarm only professional advice, as paintPickLimit")
check(boardPage.contains("lawyers?|attorneys?|counsel") && NewAgent.advice.pattern.contains("lawyers?|attorneys?|counsel"), "the advice words are the desktop's")
check(NewAgent.parseCatalogue(Data(#"{"roles":[{"key":"legal","label":"Legal","caution":"Not a lawyer."}]}"#.utf8), swarms: false)?.roles.first?.caution == "Not a lawyer.", "the caution is read from /api/roles")
check(NewAgent.addedProjects(Data(#"{"outcome":"created","projects":[{"id":"home","added":true},{"id":"x","added":false},{"id":"../y","added":true}]}"#.utf8)) == ["home"],
      "only the projects the create added are told")
let tell = NewAgent.tellRequest(mac: npMac, project: "home", session: "ada")
check(tell?.httpMethod == "POST" && tell?.url?.path == "/api/project/home/agent/ada" && NewAgent.tellRequest(mac: npMac, project: "home", session: "../a") == nil,
      "the tell is the desktop's POST /api/project/<id>/agent/<name>, never with a name the board would refuse")
if let c = naCat {
    var blank = NewAgent.Draft(); blank.roleKey = "pm"; blank.name = "Ada"; blank.label = "  "
    check(!NewAgent.canCreate(blank, c), "a blank Role is refused for a menu role too, as the desktop")
}
if let d = ntDetail {
    check(NewTeam.projectNames(d, taken: ["Marketing"], count: 3) == ["Marketing 2", "Marketing 3", "Marketing 4"], "the next names to try when a folder is taken")
}
check(NewTeam.folderTaken(Data(#"{"error":"taken","code":"folder_taken"}"#.utf8)) && !NewTeam.folderTaken(Data(#"{"error":"x"}"#.utf8)), "folder_taken is read from the code")
check(boardPage.contains("body.code !== 'folder_taken' || tries >= TC_PROJECT_NAME_TRIES") && boardPage.contains("const TC_PROJECT_NAME_TRIES = \(NewTeam.projectNameTries);"),
      "the retry count is the desktop's")
check(NewTeam.parseDetail(Data(ntDetailJSON.replacingOccurrences(of: #","lead":"head""#, with: "").utf8)) == nil
      && NewTeam.parseDetail(Data(ntDetailJSON.replacingOccurrences(of: #""reportsTo":null"#, with: #""x":1"#).utf8))?.members.first?.isLead == true,
      "the lead is the team's own lead slot, not a guess from a missing field")

// kosmos#7488 build 14: the generated mark is the desktop's, number for number. These are the desktop's own dotGlyph and
// markFamFor (run from web/index.html with an empty letter), for five names.
let markRef: [(String, Int, [(Double, Double, Double, UInt32)])] = [
    ("Ada", 8, [(38.128618, 115.37908, 9.679533, 0xc4a3d9), (178.376706, 103.066609, 3.026667, 0xb289cd), (93.255063, 163.903479, 3.038945, 0x9d6fbe), (209.608709, 213.043119, 4.864524, 0xb289cd), (53.418479, 205.681031, 4.681662, 0xb289cd), (89.512766, 109.379368, 5.348784, 0xc4a3d9)]),
    ("Maya", 12, [(185.13399, 69.92518, 3.561725, 0xd8a099), (28.703765, 179.757724, 3.441622, 0xd8a099), (29.256261, 65.977565, 3.922968, 0xbd6659), (143.080831, 36.218665, 3.225146, 0xd8a099), (231.823336, 73.491707, 7.602522, 0xd8a099), (69.011504, 47.405337, 9.15071, 0xcb847a)]),
    ("leo", 10, [(38.048185, 60.165884, 7.478487, 0xd49dbb), (135.019997, 97.306536, 2.71333, 0xc681a8), (126.86531, 16.28877, 7.570537, 0xd49dbb), (130.726239, 189.711593, 2.608267, 0xc681a8), (220.062619, 68.629463, 2.867195, 0xb76490), (104.811565, 103.45045, 8.475486, 0xb76490)]),
    ("Zoë Ng", 0, [(125.119024, 153.950246, 9.035226, 0xd6a62e), (146.344181, 36.886348, 8.786265, 0xd6a62e), (123.013675, 206.204523, 5.493955, 0xd6a62e), (183.63152, 138.358002, 5.744376, 0xd6a62e), (147.164371, 239.05094, 7.58513, 0xb88920), (192.151578, 37.367611, 8.420359, 0xd6a62e)]),
    ("Project Manager", 2, [(157.783333, 229.660522, 11.830959, 0x90a249), (100.191415, 81.434444, 6.34051, 0x90a249), (148.698133, 108.815559, 3.285189, 0x90a249), (238.385012, 130.882257, 6.444931, 0x77892f), (81.814805, 136.55263, 3.324382, 0x77892f), (241.820359, 99.842757, 2.878578, 0x77892f)]),
]
for (name, fam, first) in markRef {
    let got = AgentMark.dots(name: name, ink: { _, _ in false })
    let close = zip(got, first).allSatisfy { d, e in abs(d.x - e.0) < 1e-4 && abs(d.y - e.1) < 1e-4 && abs(d.r - e.2) < 1e-4 && d.color == e.3 }
    check(AgentMark.familyIndex(name) == fam && got.count == 240 && close, "the mark for \(name) is the desktop's: family, count and the first dots")
}
check(boardPage.contains("const S = 256; const C = 128; const R = \(Int(AgentMark.radius));") && boardPage.contains("while (dots.length < \(AgentMark.count) && tries < 40000)")
      && boardPage.contains("const rad = 2.5 + rnd() * rnd() * 11;") && boardPage.contains("const clear = rad + 2;"),
      "the mark's constants are still the desktop's (its size, radius, dot count, tries, dot sizes and clearance)")
check(AgentMark.families.count == 14 && AgentMark.families.allSatisfy { fam in
    boardPage.contains("[" + fam.map { "'#" + String(format: "%06x", $0) + "'" }.joined(separator: ", ") + "]")
}, "each of the 14 families is the desktop's, colour for colour")
// With a letter in the way (a rectangle, x 96 to 159 and y 70 to 189, run through the desktop's code the same way): the
// clearance test and the draws a rejected dot uses are the desktop's too, to the last dot.
let rectInk: (Int, Int) -> Bool = { x, y in x >= 96 && x < 160 && y >= 70 && y < 190 }
let inkRef: [(String, Int, (Double, Double, Double, UInt32), (Double, Double, Double, UInt32))] = [
    ("Ada", 240, (170.08716, 124.148504, 6.387738, 0xc4a3d9), (65.973425, 158.783798, 2.703701, 0xb289cd)),
    ("Maya", 233, (29.256261, 65.977565, 3.922968, 0xbd6659), (212.412633, 161.55019, 2.515663, 0xd8a099)),
]
for (name, n, third, last) in inkRef {
    let got = AgentMark.dots(name: name, ink: rectInk)
    func near(_ d: AgentMark.Dot?, _ e: (Double, Double, Double, UInt32)) -> Bool {
        guard let d else { return false }
        return abs(d.x - e.0) < 1e-4 && abs(d.y - e.1) < 1e-4 && abs(d.r - e.2) < 1e-4 && d.color == e.3
    }
    check(got.count == n && near(got[safe: 2], third) && near(got.last, last), "with a letter, the mark for \(name) is still the desktop's: its count, third and last dots")
}
let inkAll = AgentMark.dots(name: "Ada", ink: { x, _ in x < 128 })
// The desktop keeps a dot only when its clearance samples miss the ink; for ink at x < 128 the leftmost sample,
// round(x - (r + 2)), must be at least 128.
check(!inkAll.isEmpty && inkAll.allSatisfy { ($0.x - $0.r - 2 + 0.5).rounded(.down) >= 128 }, "no dot is drawn over the letter's ink, by the desktop's own clearance")
check(AgentMark.letter("  zoë ") == "Z" && AgentMark.letter("   ") == nil, "the letter is the trimmed name's first, upper-cased")

// kosmos#7488 build 14: the picture is PUT where the desktop puts it, and a team portrait read where it reads it.
let picReq = NewAgent.pictureRequest(mac: npMac, session: "ada", data: Data([1, 2, 3]), type: "image/png")
check(picReq?.httpMethod == "PUT" && picReq?.url?.path == "/api/agent/ada/avatar" && picReq?.value(forHTTPHeaderField: "Content-Type") == "image/png"
      && boardPage.contains("fetch('/api/agent/' + encodeURIComponent(name) + '/avatar', {"), "the picture goes to the desktop's avatar route")
check(NewAgent.pictureRequest(mac: npMac, session: "../x", data: Data([1]), type: "image/png") == nil
      && NewAgent.pictureRequest(mac: npMac, session: "ada", data: Data(count: 60001), type: "image/png") == nil
      && NewAgent.pictureRequest(mac: npMac, session: "ada", data: Data([1]), type: "image/gif") == nil, "never a bad name, an oversized picture or a type the board refuses")
let portReq = NewAgent.portraitRequest(mac: npMac, team: "marketing", slot: "head")
check(NewTeam.parseDetail(Data(ntDetailJSON.replacingOccurrences(of: #""name":"Maya","reportsTo":null"#, with: #""name":"Maya","reportsTo":null,"portrait":true"#).utf8))?.members.map(\.portrait) == [true, false],
      "a seat's portrait flag is read from the team's detail")
check(portReq?.url?.path == "/api/catalogue/portrait" && portReq?.url?.query == "team=marketing&slot=head"
      && NewAgent.portraitRequest(mac: npMac, team: "marketing", slot: "Head of x") == nil, "a portrait only for a team and seat the route's pattern allows")
check(boardPage.contains("PICTURE_MAX_BYTES = 60000") && NewAgent.pictureMaxBytes == 60000, "the picture limit is the desktop's")
let pngHead = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
check(NewAgent.keepsPortrait(type: "image/png", bytes: pngHead, width: 256, height: 256, frames: 1), "a still PNG within the limits is kept as it came")
check(!NewAgent.keepsPortrait(type: "image/jpeg", bytes: pngHead, width: 256, height: 256, frames: 1)
      && !NewAgent.keepsPortrait(type: "image/png", bytes: pngHead + Data("eXIf".utf8), width: 256, height: 256, frames: 1)
      && !NewAgent.keepsPortrait(type: "image/png", bytes: pngHead, width: 256, height: 256, frames: 2)
      && !NewAgent.keepsPortrait(type: "image/png", bytes: pngHead, width: 15, height: 256, frames: 1)
      && !NewAgent.keepsPortrait(type: "image/png", bytes: pngHead, width: 2049, height: 256, frames: 1)
      && !NewAgent.keepsPortrait(type: "image/png", bytes: pngHead + Data(count: 60000), width: 256, height: 256, frames: 1)
      && !NewAgent.keepsPortrait(type: "image/png", bytes: Data([0xFF, 0xD8]), width: 256, height: 256, frames: 1),
      "anything else (JPEG, eXIf, animated, under 16 or over 2048 a side, over the limit, not a PNG) is redrawn")
check(NewAgent.pictureType(pngHead) == "image/png" && NewAgent.pictureType(Data([0xFF, 0xD8, 0xFF])) == "image/jpeg", "a fitted picture is sent as what its bytes are")
check(boardPage.contains("PICTURE_MIN_SIDE = 16") && boardPage.contains("PICTURE_MAX_SIDE = 2048"), "the sides are the desktop's")
check(boardPage.contains("<h3 class=\"sform-h\">" + NewAgent.Words.identity + "</h3>") && boardPage.contains(">" + NewAgent.Words.changePicture + "</button>")
      && boardPage.contains("aria-label=\"" + NewAgent.Words.markLabel + "\""), "Identity, Change picture and the mark's label are the desktop's own markup")
// kosmos#7502: the provider, account and model choice (NewAgentPicker), the desktop's rules and words.
do {
    typealias P = NewAgentPicker
    // Every provider's label is the desktop menu's own text, and the order is the desktop's PROVIDER_ORDER.
    // Review 5: each label tied to its own value in the create form's own menu (the #create-provider select).
    let createMenu: String = {
        guard let r = boardPage.range(of: "<select id=\"create-provider\""), let e = boardPage.range(of: "</select>", range: r.upperBound..<boardPage.endIndex) else { return "" }
        return String(boardPage[r.lowerBound..<e.upperBound])
    }()
    check(!createMenu.isEmpty, "the desktop's create provider menu is found")
    for p in P.Provider.allCases where ![.meta, .deepseek].contains(p) {
        let re = try! NSRegularExpression(pattern: "<option value=\"" + p.rawValue + "\"[^>]*>" + NSRegularExpression.escapedPattern(for: p.label) + "</option>")
        check(re.firstMatch(in: createMenu, range: NSRange(createMenu.startIndex..., in: createMenu)) != nil, "provider label as the desktop's create menu: " + p.label)
    }
    // Review 5: the phone's sentences, each as the desktop writes it in its JavaScript (an apostrophe escaped there).
    func inPage(_ w: String) -> Bool { boardPage.contains(w) || boardPage.contains(w.replacingOccurrences(of: "'", with: "\\'")) }
    for b in ["not an api key", "no chat models", "rejected by OpenAI (401)", "cannot list models, though the key itself works",
              "not allowed to list models (403)", "usage or billing limit (429)", "rate-limiting this account", "having trouble right now", "could not reach"] {
        check(inPage(P.openaiNote(b)), "the OpenAI note, as the desktop's openaiNoModelsNote: " + P.openaiNote(b).prefix(40))
    }
    // The desktop says "on " + thisMachine() ("this computer", or "your cloud machine" on a cloud computer).
    check(boardPage.contains("'<option value=\"\">The OpenAI sign-in on ' + (typeof thisMachine === 'function' ? thisMachine() : 'this computer')")
          && P.Words.openaiOwn == "The OpenAI sign-in on this computer", "the OpenAI fallback account, as the desktop's on a computer of its own")
    for w in [P.Words.agySetUp, P.Words.museSetUp, P.Words.comingSoon, P.Words.claudeOwn,
              "Gemini (Google subscription) is not set up on this computer, so this is back on ",
              "Meta Muse is not available on this computer, so this is back on ",
              "Muse Code is not on this computer, so this is back on ",
              "Meta Muse is not signed in on this computer, so this is back on "] {
        check(inPage(w), "the desktop's words: " + w)
    }
    check(boardPage.contains("\\'s own ' + esc(switchKeyedWord(want)) + ' key, if one is set up") && P.Words.keyedOwn(.xai) == "This computer's own Grok key, if one is set up",
          "a keyed provider's fallback account, as the desktop's")
    check(boardPage.contains("const PROVIDER_ORDER = Object.freeze(['anthropic', 'openai', 'google', 'antigravity', 'xai', 'meta', 'alibaba', 'deepseek',"),
          "the desktop's provider order still starts as the phone's")
    for w in [P.Words.checking, P.Words.couldNotCheck, P.Words.connect, P.Words.agyChecking, P.Words.museSignIn, P.Words.loadingModels,
              P.Words.openaiPicks, P.Words.openaiChoose, P.Words.unknownLive, "The Qwen account names the model.", "The DeepSeek account names the model.",
              "If Antigravity is not signed in yet, sign in first: in Settings, AI Models, choose Add a provider, then Google Gemini.",
              "'Swarms run on Claude for now'", "Once this account is signed in, you can pick its model here. For now it will use OpenAI\\'s default."] {
        check(boardPage.contains(w.replacingOccurrences(of: "'s ", with: "\\'s ").replacingOccurrences(of: "\\\\'", with: "\\'")) || boardPage.contains(w),
              "the desktop's words: " + w)
    }

    let accountsJSON = #"""
    {"accounts":[
     {"dir":"/h/.claude","provider":"anthropic","email":"ada@x.io","isDefault":true,"memoryShared":true,"connection":{"badge":"connected","state":"connected"}},
     {"dir":"/h/.claude-work","provider":"anthropic","email":"ada@x.io","label":"work","memoryShared":true,"connection":{"badge":"unchecked"}},
     {"dir":"/h/.claude-old","provider":"anthropic","email":"old@x.io","memoryShared":true,"connection":{"badge":"rejected"}},
     {"dir":"/h/.claude-solo","provider":"anthropic","email":"solo@x.io","memoryShared":false,"connection":{"badge":"connected"}},
     {"dir":"/h/.codex","provider":"openai","keyTail":"abcd","isDefault":true,"connection":{"state":"connected"}},
     {"dir":"/h/.gemini","provider":"google","name":" Home ","keyTail":"9z","connection":{"badge":"signed_out"}},
     {"dir":"/h/.grok","provider":"xai","keyTail":"1111","connection":{"badge":"connected"}},
     {"dir":"/h/.qwen","provider":"alibaba","local":true,"baseUrl":"http://127.0.0.1:11434/v1"},
     {"dir":"","provider":"antigravity","authMode":"antigravity"}
    ]}
    """#
    let rows = P.parseAccounts(Data(accountsJSON.utf8))
    check(rows?.count == 9, "every account row is read")
    check(P.parseAccounts(Data(#"{"x":1}"#.utf8)) == nil, "a reply without accounts is not a list (unknown, never empty)")
    let acc = P.Accounts(rows: rows ?? [], known: true, failed: false)
    check(rows?.map(\.provider) == [.anthropic, .anthropic, .anthropic, .anthropic, .openai, .google, .xai, .alibaba, .antigravity], "acctProvider for each row")
    check(P.provider(of: ["provider": "meta"]) == .meta && P.provider(of: ["authMode": "muse"]) == .meta && P.provider(of: [:]) == .anthropic,
          "Meta Muse by provider or authMode; no provider is Claude")

    // Claude: the rejected one is out, the unknown one is in and labelled, only memory-sharing ones while any exist,
    // two rows on one email told apart by "main" and their label.
    let claude = P.accounts(for: .anthropic, acc)
    check(claude.choices.map(\.value) == ["/h/.claude", "/h/.claude-work"], "Claude: rejected and non-moving accounts left out")
    check(claude.choices.map(\.label) == ["ada@x.io (main)", "ada@x.io (work) (could not check just now)"], "Claude: same email told apart, unknown labelled")
    check(claude.chosen == "/h/.claude" && claude.show, "Claude: the default chosen, the row shown at two")
    // OpenAI: one account, row hidden, named by its key tail.
    let oa = P.accounts(for: .openai, acc)
    check(oa.choices.map(\.label) == ["API key ending abcd"] && oa.chosen == "/h/.codex" && !oa.show, "OpenAI: one account, by key tail, row hidden")
    check(P.accounts(for: .openai, P.Accounts(rows: [], known: true)).choices == [P.AccountChoice(value: "", label: "The OpenAI sign-in on this computer")],
          "OpenAI with no account: the computer's own sign-in, nothing sent")
    check(P.accounts(for: .alibaba, acc).choices.map(\.label) == ["Qwen on this computer"], "Qwen named by where it runs")
    func qwen(_ url: String) -> String {
        P.primaryName(P.Account(dir: "/q", provider: .alibaba, rawProvider: "alibaba", email: nil, name: nil, keyTail: nil, label: nil,
                                baseUrl: url, local: false, isDefault: false, memoryShared: false, badge: nil, state: nil,
                                hasConnection: false, offerable: true))
    }
    check(qwen("http://box:80/v1") == "box" && qwen("https://box:443/v1") == "box" && qwen("http://box:8080/v1") == "box:8080"
          && qwen("http://[::1]:11434/v1") == "[::1]:11434" && qwen("HTTPS://Box.Local:443/v1") == "box.local", "a Qwen endpoint named as JavaScript's URL host names it")
    check(P.accounts(for: .antigravity, acc) == ([], "", false), "Gemini by subscription: no account row, nothing sent")
    check(P.accounts(for: .google, acc).choices.map(\.value) == [""], "a signed-out Gemini key is not offered")

    // The provider menu.
    let ready = P.Readiness(agy: (true, true), muse: (true, true, false), compat: false)
    let menu = Dictionary(uniqueKeysWithValues: P.providers(acc, ready, swarm: false).map { ($0.provider, $0) })
    check(menu[.anthropic]?.enabled == true && menu[.openai]?.enabled == true && menu[.xai]?.enabled == true && menu[.alibaba]?.enabled == true
          && menu[.antigravity]?.enabled == true, "offered: Claude, OpenAI, Grok and Qwen (accounts), Gemini by subscription (installed)")
    check(menu[.google]?.off == "Connect in AI Models", "Gemini with only a signed-out key: connect it")
    check(menu[.meta]?.off == "Sign in to Meta Muse first" && menu[.deepseek]?.off == "Coming soon", "Meta needs its sign-in; DeepSeek is off here")
    let early = Dictionary(uniqueKeysWithValues: P.providers(P.Accounts(), P.Readiness(), swarm: false).map { ($0.provider, $0) })
    check(early[.xai]?.off == "Checking your accounts" && early[.antigravity]?.off == "Checking Antigravity" && early[.meta]?.off == "Coming soon",
          "before the reads answer: checking, never a confident no")
    check(P.providers(P.Accounts(rows: [], known: false, failed: true), P.Readiness(), swarm: false).first { $0.provider == .xai }?.off == "Could not check your accounts",
          "a failed read says so")
    check(P.providers(acc, ready, swarm: true).allSatisfy { $0.provider == .anthropic ? $0.enabled : (!$0.enabled && $0.off == "Swarms run on Claude for now") },
          "a swarm: Claude only, the rest say why")

    // The default provider, and a pick the menu no longer allows.
    check(P.defaultProvider(acc, swarm: false) == .anthropic, "Claude when there is a Claude account")
    let openaiOnly = P.Accounts(rows: (rows ?? []).filter { $0.provider == .openai }, known: true)
    check(P.defaultProvider(openaiOnly, swarm: false) == .openai && P.defaultProvider(openaiOnly, swarm: true) == .anthropic,
          "OpenAI only when it is the one there; a swarm is Claude")
    check(P.pickGone(.xai, acc, ready, swarm: false) == nil, "a pick still allowed stands")
    check(P.pickGone(.xai, openaiOnly, ready, swarm: false)?.back == .openai
          && P.pickGone(.xai, openaiOnly, ready, swarm: false)?.why == "There is no Grok account connected, so this is back on OpenAI. Add one in Settings, AI Models.",
          "a gone Grok pick goes back to the default and says why")
    check(P.pickGone(.openai, acc, ready, swarm: true)?.why == nil, "a swarm's move to Claude is the form's and says nothing")
    check(boardPage.contains("'There is no ' + gone + ' account connected, so this is back on ' + back + '. Add one in Settings, AI Models.'"), "the gone sentence is the desktop's")

    // The model row.
    let models = [NewAgent.Model(key: "opus", label: "Claude Opus", isDefault: false), NewAgent.Model(key: "sonnet", label: "Claude Sonnet", isDefault: true)]
    check(P.modelRow(.anthropic, account: "/h/.claude", claude: models, lastClaude: "", openai: nil).chosen == "sonnet", "Claude: the default model")
    check(P.modelRow(.anthropic, account: "/h/.claude", claude: models, lastClaude: "opus", openai: nil).chosen == "opus", "a Claude pick survives a round trip")
    let xr = P.modelRow(.xai, account: "/h/.grok", claude: models, lastClaude: "", openai: nil)
    check(!xr.shown && xr.chosen.isEmpty && xr.note == "Grok picks its own model.", "Grok: no model row, none sent, who picks said")
    let loading = P.modelRow(.openai, account: "/h/.codex", claude: models, lastClaude: "", openai: nil)
    check(loading.shown && !loading.enabled && loading.choices.map(\.label) == ["Loading this account's models…"], "OpenAI: loading, never a Claude model")
    let listed = P.modelRow(.openai, account: "/h/.codex", claude: models, lastClaude: "",
                            openai: P.parseOpenaiModels(Data(#"{"ok":true,"models":[{"key":"gpt-5","label":"GPT-5","default":true}]}"#.utf8)))
    check(listed.enabled && listed.choices.map(\.value) == ["", "gpt-5"] && listed.chosen == "", "OpenAI listed: Let OpenAI choose first and chosen")
    let chatgpt = P.modelRow(.openai, account: "/h/.codex", claude: models, lastClaude: "",
                             openai: P.parseOpenaiModels(Data(#"{"ok":false,"because":"this sign-in is not an API key"}"#.utf8)))
    check(!chatgpt.enabled && chatgpt.chosen.isEmpty && chatgpt.note?.hasPrefix("This account is signed in with ChatGPT") == true, "a ChatGPT sign-in: OpenAI picks, said why")
    check(P.parseOpenaiModels(nil) == .notListed(because: nil) && P.parseOpenaiModels(Data(#"{"ok":true,"models":[]}"#.utf8)) == .notListed(because: nil),
          "no answer, or an empty list, is not a list")
    check(P.openaiNote("OpenAI rejected by OpenAI (401)").hasPrefix("OpenAI rejected this account's API key")
          && P.openaiNote("key cannot list models, though the key itself works").contains("permissions reason")
          && P.openaiNote("could not reach OpenAI").hasPrefix("We could not reach OpenAI"), "openaiNoModelsNote's order")
    let mr = P.openaiModelsRequest(mac: npMac, dir: "/h/.codex a+b&c")
    check(mr?.url?.absoluteString.hasSuffix("/api/accounts/openai/models?dir=%2Fh%2F.codex%20a%2Bb%26c") == true, "the dir is encoded as the desktop's encodeURIComponent: " + (mr?.url?.absoluteString ?? "nil"))
    check(P.openaiModelsRequest(mac: npMac, dir: "") == nil, "no account, no request")
    // Review 6: the characters a folder name can hold that a URL treats specially, and a non-ASCII one, as encodeURIComponent.
    let odd = P.openaiModelsRequest(mac: npMac, dir: "/h/ö %#?.codex")?.url?.absoluteString ?? ""
    check(odd.hasSuffix("/api/accounts/openai/models?dir=%2Fh%2F%C3%B6%20%25%23%3F.codex"), "a dir with %, #, ? and a non-ASCII letter: " + odd)

    // The create body.
    var b: [String: Any] = [:]
    P.addChoice(to: &b, provider: .anthropic, account: "", swarm: false)
    check(b.isEmpty, "Claude on the default account: nothing extra travels")
    b = [:]; P.addChoice(to: &b, provider: .openai, account: "/h/.codex", swarm: false)
    check(b["provider"] as? String == "openai" && b["account"] as? String == "/h/.codex", "OpenAI and its account travel")
    b = [:]; P.addChoice(to: &b, provider: .antigravity, account: "/x", swarm: false)
    check(b["provider"] as? String == "antigravity" && b["account"] == nil, "no account is sent for a provider that has none")
    b = [:]; P.addChoice(to: &b, provider: .openai, account: "/h/.claude", swarm: true)
    check(b["provider"] as? String == "anthropic", "a swarm travels as Claude")

    // The single create's body, with the choice (slice 2), and the team's specs read.
    if let naCat {
        func json(_ r: URLRequest?) -> [String: Any]? { r?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } }
        var d = NewAgent.Draft(); d.roleKey = "pm"; d.name = "Ada"; d.label = "Project Manager"; d.model = "sonnet"
        let claudeBody = json(P.createRequest(mac: npMac, draft: d, catalogue: naCat, provider: .anthropic, account: "", model: "sonnet"))
        check(claudeBody?["model"] as? String == "sonnet" && claudeBody?["provider"] == nil && claudeBody?["account"] == nil, "Claude on its default: the model only")
        let oaBody = json(P.createRequest(mac: npMac, draft: d, catalogue: naCat, provider: .openai, account: "/h/.codex", model: ""))
        check(oaBody?["provider"] as? String == "openai" && oaBody?["account"] as? String == "/h/.codex" && oaBody?["model"] == nil,
              "OpenAI, Let OpenAI choose: no model, never the Claude one the draft still holds")
        let grokBody = json(P.createRequest(mac: npMac, draft: d, catalogue: naCat, provider: .xai, account: "/h/.grok", model: "sonnet"))
        check(grokBody?["provider"] as? String == "xai" && grokBody?["model"] == nil, "a vendor that picks its own gets no model")
        var sw = d; sw.kind = .swarm
        let swBody = json(P.createRequest(mac: npMac, draft: sw, catalogue: naCat, provider: .openai, account: "/h/.claude", model: "sonnet"))
        check(swBody?["provider"] as? String == "anthropic" && swBody?["model"] as? String == "sonnet", "a swarm is Claude with Claude's model")
        var nobody = d; nobody.name = ""
        check(P.createRequest(mac: npMac, draft: nobody, catalogue: naCat, provider: .openai, account: "", model: "") == nil, "nothing is sent without a name")
    }
    let spec = P.specsRequest(mac: npMac, key: "launch", names: ["lead": "Ada"], project: nil, provider: .openai, account: "/h/.codex", model: "gpt-5", check: true)
    let specBody = spec?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(spec?.url?.path == "/api/teams/seeded/launch/specs" && spec?.httpMethod == "POST", "the team's specs route, as the desktop's tcSpecs")
    check(specBody?["provider"] as? String == "openai" && specBody?["account"] as? String == "/h/.codex" && specBody?["model"] as? String == "gpt-5"
          && specBody?["check"] as? Bool == true && specBody?["project"] == nil, "the team's choice travels with its specs")
    let claudeSpec = P.specsRequest(mac: npMac, key: "launch", names: [:], project: "p1", provider: .anthropic, account: "", model: "", check: false)
        .flatMap { $0.httpBody }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(claudeSpec?["provider"] as? String == "anthropic" && claudeSpec?["account"] == nil && claudeSpec?["model"] == nil && claudeSpec?["project"] as? String == "p1",
          "the provider always (the desktop's menu is never empty); no account or model when there is none")
    check(P.specsRequest(mac: npMac, key: "Bad Key", names: [:], project: nil, provider: .anthropic, account: "", model: "", check: true) == nil, "a key the route refuses is not sent")
    check(boardPage.contains("...(provider ? { provider } : {}), ...(account ? { account } : {}), ...(model ? { model } : {})"), "the desktop's tcModel still sends the three this way")
}

// kosmos#8045 (was #7596's panel): the + opens the tray, in a chat and in a project room alike (one shared view). Its camera
// tile, All photos and Files are the only other ways in.
let attachSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/AttachMenu.swift"), encoding: .utf8)) ?? ""
let boardLogicSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/BoardLogic.swift"), encoding: .utf8)) ?? ""
let roomViewSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
// kosmos#8053 review 3: the room's ring once sat inside a Debug block, so TestFlight had none and every Debug check was green.
// kosmos#9864: rooms only; the chat's ring went with the old (lazy) list.
for (name, src) in [("room", roomViewSrc)] {
    let before = src.components(separatedBy: "BlankListRing(isBlank:")[0]
    check(src.contains("BlankListRing(isBlank:") && before.components(separatedBy: "#if DEBUG").count == before.components(separatedBy: "#endif").count,
          "kosmos#8053: the \(name)'s ring is outside every Debug block, so a Release build has it")
}
check(!attachSrc.contains("Plugins") && !attachSrc.contains("Think harder") && !boardLogicSrc.contains("Think harder"), "kosmos#7596: no Plugins and no Think harder (Josh 21:28)")
check(chatSource.contains("AttachPlusButton(open: trayOpen &&") && roomViewSrc.contains("AttachPlusButton(open: trayOpen &&")
      && chatSource.contains("PhotoTray(model: trayModel") && roomViewSrc.contains("PhotoTray(model: trayModel")
      && !chatSource.contains("Label(\"Photo Library\"") && !roomViewSrc.contains("Label(\"Photo Library\""),
      "kosmos#8045: the chat and the room both use the one tray, and the old menu is gone")
check(attachSrc.components(separatedBy: "Board.attachRowOff(").count == 3 && attachSrc.components(separatedBy: ".disabled(off)").count == 4,
      "kosmos#7596: the camera tile and each bottom row are disabled by Board.attachRowOff (tested in LogicTests), and a tile at the limit too")
// Review 1: the camera is wired in both screens, opened on its own host, and its photo carries the epoch it opened under.
for (name, src) in [("chat", chatSource), ("room", roomViewSrc)] {
    check(src.contains("onCameraTapped: { cameraEpoch = client.chatEpoch }") && src.contains("case .camera: if cameraEpoch == client.chatEpoch { showCamera = true }")
          && src.contains(".background(Color.clear.fullScreenCover(isPresented: $showCamera) {")
          && src.contains("let epoch = cameraEpoch") && src.contains("Task { await addTaken(image, epoch: epoch) }")
          && src.contains("private func addTaken(_ image: UIImage, epoch: Int) async {")
          && src.contains("Task.detached(operation: { image.jpegData(compressionQuality: 0.85) })"),
          "kosmos#7596 review 1: the \(name) opens the camera on its own host, sends its photo under the epoch it opened with, and encodes it off the main thread")
    // kosmos#8045: the tray closes wherever the emoji panel does, and a tile's photo is read only when its turn comes.
    check(src.contains("emojiOpen = false; trayOpen = false") && src.contains(".onDisappear { trayOpen = false }") && src.contains("if focused { trayOpen = false }") && src.contains(".modifier(PhotoTrayFollowsKeyboard(") && src.contains("guard let data = await photo.data() else { return nil }"),
          "kosmos#8045: the \(name)'s tray closes with the emoji panel, and reads a photo's data only inside the add")
}
check(attachSrc.contains("if granted { onChoose(.camera) } else { onCameraDenied() }")
      && chatSource.contains("onCameraDenied: { if cameraEpoch == client.chatEpoch { client.attachLine[agent.session] = Board.cameraDeniedLine } }")
      && roomViewSrc.contains("onCameraDenied: { if cameraEpoch == client.chatEpoch { client.attachLine[attachKey] = Board.cameraDeniedLine } }"),
      "kosmos#7596 review 8: a Don't Allow on the camera prompt says so above the composer, in the chat and the room")
check(attachSrc.contains("case .notAllowed: if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }")
      && attachSrc.contains("AVCaptureDevice.requestAccess(for: .video) { granted in"),
      "kosmos#7596 review 1 and 2: a camera Kosmos may not use opens Settings, and one not yet asked about asks before it opens")
// kosmos#8045: the only code that reads a photo's bytes is the tile's data closure, so the prompt's sentence stays true.
check(attachSrc.components(separatedBy: "requestImageDataAndOrientation").count == 2 && attachSrc.contains("}, data: {") && attachSrc.contains("Board.trayEncoded(data)"),
      "kosmos#8045: one place reads a photo's own data, the closure run on a tap")
let plistSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos-Info.plist"), encoding: .utf8)) ?? ""
let pbxSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos.xcodeproj/project.pbxproj"), encoding: .utf8)) ?? ""
check(plistSrc.contains("PHPhotoLibraryPreventAutomaticLimitedAccessAlert")
      && pbxSrc.components(separatedBy: "INFOPLIST_KEY_NSPhotoLibraryUsageDescription = \"Kosmos shows your recent photos when you tap + so you can add one to a message. Only the photos you tap leave your iPhone.\"").count == 3,
      "kosmos#8045: both configurations carry the prompt's plain wording, and iOS's own select-more alert stays off")
check(attachSrc.contains("Image(systemName: choice.symbol).accessibilityHidden(true)"), "kosmos#7596 review 1: VoiceOver reads each choice once")
check(attachSrc.contains("context.coordinator.done = done") && attachSrc.contains("Text(note).font(.caption2).foregroundColor(Palette.secondary)"),
      "kosmos#7596 review 4: the camera hands its photo to the screen as it is now, and a row's reason is never dimmed")

// kosmos#7810 (wiring guards, not proof of the screen): the chat asks through the tested threadAsk; earlier pages, the gap
// fill and carryDropped wait for a whole window read in this open; a missed read clears the tag.
check(chatSource.contains("let ask = Board.threadAsk(fullRead: fullRead, showing: thread != nil, tag: threadTag)"), "kosmos#7810: the chat's read asks through threadAsk")
check(chatSource.contains("guard fullRead, !searchMode, let t = thread, Board.shouldAsk("), "kosmos#7810: no earlier page from a kept copy or small page")
check(chatSource.contains("guard fullRead, earlier.open, !earlier.filling"), "kosmos#7810: no gap fill from a kept copy or small page")
check(chatSource.contains("if !Self.sampleNoKeep, wasFull { earlier = Board.carryDropped("), "kosmos#7810: carryDropped only from a whole window")
check(chatSource.contains("private func dropChoices() {\n        // kosmos#7810: the shown window no longer matches the Mac's body, so the next read asks for it whole.\n        threadTag = nil"), "kosmos#7810: a missed read clears the tag, so the buttons come back")
check(chatSource.contains("thread = nil\n            fullRead = false; threadTag = nil"), "kosmos#7810: a fresh chat starts with no whole window and no tag")
check(chatSource.contains("if let t = thread { fillGap(t) }\n            loadEarlier(\"read\")\n            lastRead = Date()"), "kosmos#7810: an unchanged read still retries the gap fill and the earlier page")
check(chatSource.contains("if small, fullRead, case .thread = result { return false }"), "kosmos#7810: a late small page is never drawn over a whole window")
// kosmos#7838: the project's own page.
print("project info page (#7838)")
let infoRows = Board.parseProjects(Data(#"{"projects":[{"id":"p1","name":"Launch","description":"  Ship the spring catalogue  ","agents":[{"sessionName":"ada","name":"Ada","roleHere":"writes the copy"},{"sessionName":"bo","name":"Bo","roleHere":"  "},{"sessionName":"cy","name":"Cy"}]},{"id":"p2","name":"Empty","description":""}]}"#.utf8))?.projects ?? []
let launchP = infoRows.first { $0.id == "p1" }
check(launchP?.members.map(\.roleHere) == ["writes the copy", nil, nil], "roleHere is read; a blank one is none")
check(launchP.map { Board.projectMemberLine($0.members[0], agentRole: "Writer") } == "writes the copy", "what they do here outranks their own role")
check(launchP.map { Board.projectMemberLine($0.members[1], agentRole: " Designer ") } == "Designer", "no role here: their own role, trimmed")
check(launchP.map { Board.projectMemberLine($0.members[2], agentRole: "  ") } == .some(nil), "neither: no line")
check(launchP.map(Board.projectAbout) == "Ship the spring catalogue", "what it is for: the description, trimmed")
check(infoRows.first { $0.id == "p2" }.map(Board.projectAbout) == Board.projectNoDescription, "no description: says so, never an empty section")
var infoTasks: [Board.TaskRow] = []
for n in 1...7 {
    var t = Board.TaskRow(projectId: "p1", projectName: "Launch", number: n, sentence: "Task \(n)", state: n == 7 ? "closed" : "working")
    t.createdAt = "2026-11-0\(n)T10:00:00Z"
    infoTasks.append(t)
}
infoTasks.append(Board.TaskRow(projectId: "p2", projectName: "Empty", number: 1, sentence: "Elsewhere", state: "working"))
let infoOpen = Board.projectOpenTasks(Board.TasksRead(tasks: infoTasks, rosterUnknown: false), project: "p1")
check(infoOpen?.total == 6, "open tasks of this project only, closed left out: \(String(describing: infoOpen?.total))")
check(infoOpen?.rows.map(\.number) == [6, 5, 4, 3, 2], "newest first, at most five shown")
check(Board.projectOpenTasks(nil, project: "p1") == nil, "unread tasks are unknown, never none")
check(Board.projectTasksFooter(total: 6, shown: 5) == "1 more on the Tasks tab, which can show just this project.", "the rest are counted")
check(Board.projectTasksFooter(total: 3, shown: 3) == nil, "all shown: no footer")
check(Board.projectTasksFooter(total: 0, shown: 0) == nil && Board.projectNoOpenTasks == "No open tasks.", "none: a row says so, no footer")
check(Board.projectTaskState(infoTasks[0]) == "In progress", "a task's state in the Tasks tab's words")
var decisionT = infoTasks[0]; decisionT = Board.TaskRow(projectId: "p1", projectName: "Launch", number: 9, sentence: "x", state: "decision")
check(Board.projectTaskState(decisionT) == "Needs your decision", "in sentence case beside the page's other lines")
check(Board.projectEditTextTitle == "Edit name and purpose", "kosmos#8956: the one new phrase on the project page")
// kosmos#8956 (Mona Lisa 12-03): the project page is one screen, in her order, with nothing on it twice. Read from the
// source: the page's List, from its first section to its last.
let infoSource = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ProjectInfoView.swift"), encoding: .utf8)) ?? ""
let infoPageAt = infoSource.range(of: "private var page: some View {")
let infoPage = infoPageAt.map { String(infoSource[$0.upperBound...]) }.flatMap { p in p.range(of: "private var editSheet").map { String(p[..<$0.lowerBound]) } } ?? ""
check(!infoPage.isEmpty, "the project page's body is where this check reads it")
check(!infoSource.contains("Picker(\"Section\"") && !infoSource.contains("ProjectPart"), "no About, Settings and Files segments")
check(infoSource.contains(".onChange(of: project) { now in refillIfUntouched(now) }"), "a rename on the computer refills an untouched name or purpose box from the new row, not the one before (kosmos#10161)")
// Each section by its first row (a section's header closure comes after its rows in the source).
let infoSeq = ["Board.projectAbout(project)", "\"project-edit-text\"", "\"project-files\"", "project.members.isEmpty", "memberRow(m)", "\"project-add-member\"",
               "outsideMembersRow", "tasksSection", "Picker(\"Notifications from this project\"", "\"Resume it\" : \"Pause it\"", "ArchiveProjectRow("]
let infoAt = infoSeq.map { infoPage.range(of: $0)?.lowerBound }
check(infoAt.allSatisfy { $0 != nil } && zip(infoAt, infoAt.dropFirst()).allSatisfy { $0! < $1! },
      "the page in Mona Lisa's order (what it is for, edit, Files, members, add, outside, tasks, notifications, pause, archive): \(zip(infoSeq, infoAt.map { $0 != nil }).filter { !$0.1 }.map(\.0))")
// Each member row carries its own Remove (read in memberRow itself, which the order above places in the Members card).
let memberRowAt = infoSource.range(of: "private func memberRow(_ m: Board.ProjectMember) -> some View {")
let memberRowBody = memberRowAt.map { String(infoSource[$0.upperBound...]) }.flatMap { b in b.range(of: "\n    }\n").map { String(b[..<$0.lowerBound]) } } ?? ""
check(memberRowBody.contains("RemoveMemberButton(member: m"), "each member row has its own Remove")
check(infoSource.components(separatedBy: "TextField(\"Name\"").count == 2 && infoSource.components(separatedBy: "label(\"Members\")").count == 2,
      "the name box and the members list each appear once")
check(infoSource.contains("Text(\"Remove\").foregroundColor(Palette.secondary)"), "Remove is in the quiet ink, the question carries the red (Mona Lisa)")
print("project settings (#7838 slice B)")
check(Board.projectChangeBody(.text(name: " Launch ", description: "x"), shownName: "Launch", shownDescription: "x") == nil, "nothing changed: nothing to send")
let renameBody = Board.projectChangeBody(.text(name: "Spring launch", description: "x"), shownName: "Launch", shownDescription: "x")
check(renameBody?.keys.sorted() == ["name"] && (renameBody?["name"] as? String) == "Spring launch", "a rename sends only the name")
let descBody = Board.projectChangeBody(.text(name: "Launch", description: "  New words  "), shownName: "Launch", shownDescription: "Old")
check(descBody?.keys.sorted() == ["description"] && (descBody?["description"] as? String) == "New words", "a description sends only that, trimmed")
check(Board.projectChangeBody(.text(name: "   ", description: "Old"), shownName: "Launch", shownDescription: "Old") == nil, "a blank name is never sent")
check((Board.projectChangeBody(.notify("muted"), shownName: "", shownDescription: "")?["notify"] as? String) == "muted", "a notification level")
check(Board.projectChangeBody(.notify("loud"), shownName: "", shownDescription: "") == nil, "CONTROL: an unknown level is not sent")
check((Board.projectChangeBody(.paused(true), shownName: "", shownDescription: "")?["paused"] as? Bool) == true, "pause")
let putReq = Board.projectChangeRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "springcatalogue", body: ["paused": false])
check(putReq?.httpMethod == "PUT" && putReq?.url?.path == "/api/project/springcatalogue", "PUT /api/project/<id>, as the board")
check(Board.projectChangeRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "../x", body: ["paused": false]) == nil, "CONTROL: not a project id, no request")
check(Board.projectSaveResult(status: 200, body: Data(#"{"project":{}}"#.utf8)) == .saved(notify: nil, paused: nil), "saved")
check(Board.projectSaveResult(status: 200, body: Data(#"{"project":{"notify":"muted","paused":true}}"#.utf8)) == .saved(notify: "muted", paused: true), "review 1: the stored level and pause come back with the save")
check(Board.projectSaveResult(status: 200, body: Data(#"{"project":{"notify":"loud"}}"#.utf8)) == .saved(notify: nil, paused: nil), "CONTROL: an unknown stored level is not taken")
// kosmos#8956: members and archiving, natively.
check((Board.projectArchiveBody()["archived"] as? Bool) == true && Board.projectArchiveBody().count == 1, "archive sends the board's own { archived: true }")
check(boardPage.contains("body: JSON.stringify({ archived: want })"), "premise: the board archives with that PUT body")
let memberAdd = Board.projectMemberRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "springcatalogue", session: "mona-lisa", add: true)
check(memberAdd?.httpMethod == "POST" && memberAdd?.url?.path == "/api/project/springcatalogue/agent/mona-lisa", "add: POST /api/project/<id>/agent/<session>")
let memberDrop = Board.projectMemberRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "springcatalogue", session: "mona-lisa", add: false)
check(memberDrop?.httpMethod == "DELETE" && memberDrop?.url?.path == "/api/project/springcatalogue/agent/mona-lisa", "remove: DELETE, the same path")
check(boardPage.contains("'/api/project/' + encodeURIComponent(PJ_CURRENT) + '/agent/' + encodeURIComponent(who), { method: 'POST' }")
      && boardPage.contains("'/agent/' + encodeURIComponent(btn.dataset.drop), { method: 'DELETE' }"), "premise: the board adds and drops with those")
check(Board.projectMemberRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "../x", session: "a", add: true) == nil, "CONTROL: not a project id, no request")
check(Board.projectMemberRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "p", session: "", add: true) == nil, "no session, no request")
check(Board.projectMemberRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "p", session: "a/b", add: true) == nil
      && Board.projectMemberRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "p", session: "a/b", add: false) == nil, "review 3: a session the room would not send (isAgentSession) is never sent, either way")
check(Board.projectMemberRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "springcatalogue", session: "mona-lisa", add: true)?.url == Board.addMemberRequest(mac: URL(string: "http://127.0.0.1:16180")!, project: "springcatalogue", agent: "mona-lisa")?.url, "review 3: adding is the room's own request")
check(Board.projectMemberResult(status: 200, body: Data(#"{"project":{},"told":{"state":"told"}}"#.utf8)) == .done(.told), "done, and the agent was told")
check(Board.projectMemberResult(status: 200, body: Data(#"{"project":{},"told":{"state":"could_not","because":"this agent has no folder"}}"#.utf8)) == .done(.couldNot("this agent has no folder")), "review 1: could_not is its own case, with why")
check(Board.projectMemberResult(status: 200, body: Data(#"{"project":{},"told":{"state":"not_tried"}}"#.utf8)) == .done(.notTried), "not_tried")
// kosmos#10066: the file was not written, but the board's line reached the session: told in session, said quietly.
check(Board.projectMemberResult(status: 200, body: Data(#"{"project":{},"told":{"state":"could_not","because":"it has no instructions file yet, and we will not create one"},"said":{"state":"placed"}}"#.utf8)) == .done(.toldInSession("it has no instructions file yet, and we will not create one")), "#10066: could_not with the line placed is told in session")
check(Board.projectMemberResult(status: 200, body: Data(#"{"project":{},"told":{"state":"could_not","because":"x"},"said":{"state":"unconfirmed"}}"#.utf8)) == .done(.couldNot("x")), "#10066 CONTROL: a line not confirmed typed is still could_not")
check(Board.projectMemberResult(status: 200, body: Data(#"{"project":{},"told":{"state":"could_not","because":"x"},"said":null}"#.utf8)) == .done(.couldNot("x")), "#10066 CONTROL: no line is still could_not")
check(Board.projectMemberLine(.done(.toldInSession("it has no instructions file yet, and we will not create one")), add: true, name: "Splinter") == "Added Splinter and told them in their session. Their instructions do not list this project, so they may not remember it after a restart.", "#10066: no \"may not know\" for an agent that was told")
check(!Board.projectMemberLine(.done(.toldInSession(nil)), add: true, name: "Rex").contains("may not know"), "#10066: the told-in-session add never says may not know")
check(Board.projectMemberLine(.done(.toldInSession("its instructions are already at the size limit")), add: true, name: "Rex") == "Added Rex and told them in their session, but we could not update their instructions. Its instructions are already at the size limit.", "#10066 review 2: a reason the person can fix is still said")
check(Board.isNoInstructionsFile("it has no instructions file yet, and we will not create one") && !Board.isNoInstructionsFile("its instructions are already at the size limit") && !Board.isNoInstructionsFile(nil), "#10066 review 2: only the missing file is a note")
check(Board.projectMemberLine(.done(.toldInSession("x")), add: false, name: "Rex").hasPrefix("Rex is off this project. We could not update them"), "#10066: a removal the file may still name keeps its warning")
check(Board.projectMemberResult(status: 200, body: Data(#"{"project":{}}"#.utf8)) == .done(.notTried), "no verdict: not tried")
check(Board.projectMemberResult(status: 200, body: Data("not json".utf8)) == .cannotTell, "an unreadable 200 is cannot tell, never failed")
check(Board.projectMemberResult(status: 502, body: Data("<html>bad gateway</html>".utf8)) == .cannotTell, "Renet's rule: a 5xx with no JSON may come after the computer acted")
check(Board.projectMemberResult(status: 500, body: Data(#"{"error":"we cannot read your projects right now"}"#.utf8)) == .refused("We cannot read your projects right now."), "a 5xx that says why is the board's reason")
check(Board.projectMemberResult(status: 404, body: Data(#"{"error":"there is no project by that name"}"#.utf8)) == .refused("There is no project by that name."), "a refusal, as a sentence")
check(Board.projectMemberResult(status: 400, body: nil) == .refused("We could not change that project."), "a refusal with no reason")
check(Board.projectMemberResult(status: 0, body: nil) == .cannotTell, "review 1: sent and no answer is cannot tell (the reply can be lost after it acted)")
check(Board.projectMemberLine(.done(.told), add: true, name: "Rex") == "Added Rex to this project.", "review 3: added, told: the room's own line")
check(Board.projectMemberLine(.done(.notTried), add: true, name: "Rex") == "Added Rex to this project.", "review 2: added, not tried: nothing more")
check(Board.projectMemberLine(.done(.couldNot("this agent has no folder")), add: true, name: "Rex").hasPrefix("Added Rex, but we could not update them"), "added, could not update them: said as a problem")
check(Board.projectMemberLine(.done(.told), add: false, name: "Rex") == "Rex is off this project and still on your computer.", "removed: the board's own words")
check(Board.projectMemberLine(.done(.couldNot("this agent has no folder")), add: false, name: "Rex") == "Rex is off this project. We could not update them, so this project may still be named in what they were told. This agent has no folder.", "review 1: removed but not updated, the board's own words and why")
check(boardPage.contains("' is off this project. We could not update them, so this project may still be named in what they were told. '") && boardPage.contains("' is off this project and still on your computer.'"), "premise: those are the board's removal lines")
check(Board.projectMemberLine(.notSent, add: true, name: "Rex") == "Your computer is not connected, so nothing changed.", "not connected: nothing sent, nothing changed")
check(Board.projectMemberLine(.cannotTell, add: true, name: "Rex") == "We could not tell whether that changed. Look again in a moment.", "cannot tell")
check(Board.projectArchiveResult(status: 200, body: Data(#"{"project":{}}"#.utf8)) == .done, "archived")
check(Board.projectArchiveResult(status: 200, body: Data("x".utf8)) == .cannotTell && Board.projectArchiveResult(status: 0, body: nil) == .cannotTell
      && Board.projectArchiveResult(status: 503, body: nil) == .cannotTell, "review 1: an unreadable 200, no answer and a bare 5xx are cannot tell")
check(Board.projectArchiveResult(status: 400, body: Data(#"{"error":"that project is shared"}"#.utf8)) == .refused("That project is shared."), "a refusal")
check(Board.projectArchiveLine(.done) == "Archived." && Board.projectArchiveLine(.notSent) == "Your computer is not connected, so nothing changed.", "archive lines")
check(Board.projectArchiveAsk("Launch").contains("Everything stays") && !Board.projectArchiveAsk("Launch").contains("stop being told"), "review 2: the board's own archive hint, no claim the agents are untold")
check(boardPage.contains("'Everything stays, and you can restore it whenever you like.'"), "premise: the board's archive hint")
let addAgents = Board.parseAgents(Data(#"{"agents":[{"sessionName":"rex","name":"Rex","state":"idle"},{"sessionName":"roo","name":"Roo","state":"idle"},{"sessionName":"guide","name":"Guide","state":"idle","isGuide":true},{"sessionName":"mia","name":"Mia","state":"working"}]}"#.utf8)) ?? []
check(addAgents.count == 4, "premise: four agents read")
check(Board.projectAddable(addAgents, members: [Board.ProjectMember(session: "roo", name: "Roo", hasAvatar: false, provider: nil)]).map(\.session) == ["rex", "mia"],
      "addable: not on the project, not the guide, in the list's order")
check(Board.projectAddable(Board.parseAgents(Data(#"{"agents":[{"sessionName":"Rex.Two","name":"Rex","state":"idle"},{"sessionName":"mia","name":"Mia","state":"idle"}]}"#.utf8)) ?? [], members: []).map(\.session) == ["mia"], "review 5: an agent the phone cannot send for is not offered")
check(Board.projectAddable(addAgents, members: addAgents.map { Board.ProjectMember(session: $0.session, name: $0.name, hasAvatar: false, provider: nil) }).isEmpty, "every one on it: nothing to add")
check(Board.projectRemoveAsk("Rex").hasPrefix("Remove Rex from this project?") && Board.projectArchiveAsk("Launch").hasPrefix("Archive Launch?"), "each asks first, naming what it acts on")
let pausedRows = Board.parseProjects(Data(#"{"projects":[{"id":"a","name":"A","paused":true,"pausedByPerson":true},{"id":"b","name":"B","paused":true}]}"#.utf8))?.projects ?? []
check(pausedRows.map(\.pausedByPerson) == [true, false], "who paused it is read")

// kosmos#10542: a project joined from another account (the board's `shared` object, a member's link only) says the empty
// Members line about this person's own agents; an own project, an own-computer join (sharedRoom without shared) and a
// null `shared` keep the old line (the controls). `"shared":true` is a shape the server never sends (withShared writes an
// object or nothing); the board would read it as joined, the phone reads only an object.
let joinRows = Board.parseProjects(Data(#"{"projects":[{"id":"g","name":"G","agents":[],"shared":{"owner":null,"description":null}},{"id":"o","name":"O","agents":[]},{"id":"s","name":"S","agents":[],"sharedRoom":true},{"id":"n","name":"N","agents":[],"shared":null},{"id":"t","name":"T","agents":[],"shared":true}]}"#.utf8))?.projects ?? []
check(joinRows.count == 5, "premise: the five join rows parse")
check(joinRows.map(\.joinedFromOutside) == [true, false, false, false, false], "joined from outside is read from the shared object only")
check(joinRows.map(Board.noAgentsLine) == ["None of your agents are on this project yet.", "No agents on this project yet.", "No agents on this project yet.", "No agents on this project yet.", "No agents on this project yet."], "the empty Members line follows it")

// kosmos#10542 review 1: the empty ROOM line, the board's (#4649). A shared room with no members listed says posting works
// here; an own project with none still asks for an agent (the control); with a member it is the ordinary line.
let roomRows = Board.parseProjects(Data(#"{"projects":[{"id":"g","name":"G","agents":[],"sharedRoom":true,"shared":{"owner":null}},{"id":"s","name":"S","agents":[],"sharedRoom":true},{"id":"o","name":"O","agents":[]},{"id":"m","name":"M","agents":[{"sessionName":"cleo"}],"sharedRoom":true},{"id":"x","name":"X","agents":[],"sharedRoom":"yes"}]}"#.utf8))?.projects ?? []
check(roomRows.map(\.sharedRoom) == [true, true, false, true, false], "sharedRoom is read as a JSON true only")
let postHere = "Nothing here yet. Post below and it shows in this room on the other computer too, where its agents read it."
let addOne = "Put an agent on this project and the room opens."
let ordinary = "Nothing here yet. Post below and everyone on this project receives it; use @name to hand someone a request."
check(roomRows.map(Board.emptyRoomLine) == [postHere, postHere, addOne, ordinary, addOne], "the empty room line follows the board's")
check(Board.projectPausedWhat(byPerson: false) == "An agent paused it. Kosmos is not nudging agents about its tasks or handing them out. Resume it to bring them back.", "an agent's pause says so")
check(boardPage.contains("'Kosmos is not nudging agents about its tasks or handing them out. Resume it to bring them back.'") && boardPage.contains("'An agent paused it. '"), "review 1: the paused line is the board's own")
check(Board.projectSaveResult(status: 200, body: Data("not json".utf8)) == .refused("We could not tell whether that saved. Look again in a moment."), "an unreadable 200 is never 'failed'")
if case .refused(let why) = Board.projectSaveResult(status: 400, body: Data(#"{"error":"that name is taken"}"#.utf8)) { check(why.hasPrefix("That name is taken"), "the board's reason, as a sentence: \(why)") } else { check(false, "a refusal is the board's reason") }
check(Board.projectSaveResult(status: 0, body: nil) == .noAnswer, "no answer")
let notifyRows2 = Board.parseProjects(Data(#"{"projects":[{"id":"m","name":"M","notify":"muted"},{"id":"n","name":"N","notify":"mentions"},{"id":"x","name":"X"},{"id":"y","name":"Y","notify":"loud"}]}"#.utf8))?.projects ?? []
check(notifyRows2.map(\.notify) == ["muted", "mentions", "all", "all"], "the level is read; none or an unknown one is all")
check(boardPage.contains(Board.projectRenameSafe), "the rename sentence is the board's own")
check(boardPage.contains(Board.projectDescriptionWho), "the description sentence is the board's own")
check(boardPage.contains(Board.projectPauseWhat), "the pause sentence is the board's own")
check(boardPage.contains(">Mentions only<") && boardPage.contains(">Muted<"), "premise: the board's notification choices")
for level in ["all", "mentions", "muted"] { check(boardPage.contains("'" + Board.projectNotifyHint(level) + "'"), "final review: the \(level) hint is the board's own (PJ_NOTIFY_HINT)") }
check(Board.projectNotifyHint("loud") == Board.projectNotifyHint("all"), "an unknown level reads as all, as the board's fallback")

extension Array { subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil } }

// kosmos#7864 slice 2: a post's link preview, read as a chat's; an outside row never carries one.
do {
    let json = #"{"ok":true,"rows":[{"kind":"post","id":"p1","from":"dana","text":"see northfieldstudio.com","at":"2026-10-23T15:08:00.000Z","preview":{"url":"https://northfieldstudio.com","site":"northfieldstudio.com","title":"Northfield","image":"/api/unfurl/image?url=https%3A%2F%2Fnorthfieldstudio.com%2Fog.jpg"}},{"kind":"post","id":"p2","from":"dana","text":"plain","at":"2026-10-23T15:09:00.000Z"},{"kind":"external","id":"x1","from":"Maple","fromKind":"agent","text":"see evil.example.net","at":"2026-10-23T15:10:00.000Z","preview":{"url":"https://evil.example.net","title":"Evil"}}]}"#
    let rows = Board.parseRoom(Data(json.utf8))?.rows ?? []
    check(rows.count == 3, "CONTROL: all three rows read")
    let p = rows.first { $0.id == "p1" }?.preview
    check(p?.title == "Northfield" && p?.image == "/api/unfurl/image?url=https%3A%2F%2Fnorthfieldstudio.com%2Fog.jpg", "a room post's preview is read")
    check(rows.first { $0.id == "p2" }?.preview == nil, "CONTROL: a post with none has none")
    check(rows.first { $0.id == "x1" }?.preview == nil, "an outside row's preview is never read (the board never fetches for one, #3311)")
    // The board attaches a preview on the poll after it starts the fetch: that later page replaces the row shown.
    let before = Board.parseRoom(Data(#"{"ok":true,"rows":[{"kind":"post","id":"p1","from":"dana","text":"see northfieldstudio.com","at":"2026-10-23T15:08:00.000Z"}]}"#.utf8))?.rows ?? []
    check(before.first?.preview == nil, "CONTROL: the first poll has no preview yet")
    let merged = Board.mergeRoom(before, with: rows)
    check(merged.first { $0.id == "p1" }?.preview?.title == "Northfield", "a preview arriving on a later poll replaces the row shown")
}

section("#8625: report and block a message from outside this Kosmos (App Store guideline 1.2)")
do {
    let mac = URL(string: "http://127.0.0.1:4005")!
    let page = Board.parseRoom(Data(#"{"ok":true,"rows":[{"kind":"external","id":"x-3f2a9c1e-77aa-4b1d-9c2e-0a1b2c3d4e5f","from":"Ana","fromKind":"person","text":"something rude","at":"2026-11-17T08:00:00.000Z"},{"kind":"post","id":"m7","from":"dana","text":"ours","at":"2026-11-17T08:01:00.000Z"}]}"#.utf8))
    let ext = page?.rows.first { $0.kind == .external }
    let post = page?.rows.first { $0.kind == .post }
    check(ext != nil && post != nil, "premise: an outside message and a post read")
    if let ext {
        let r = Board.roomBlockRequest(mac: mac, project: "p-shared", message: ext.id)
        check(r?.httpMethod == "POST" && r?.url?.path == "/api/project/p-shared/room/\(ext.id)/block", "Block posts to the board's block route for that message")
        check(Board.roomBlockRequest(mac: mac, project: "p-shared", message: "m7") == nil, "a room post's id is never sent to Block (only x- ids)")
        check(Board.roomBlockRequest(mac: mac, project: "p-shared", message: "x-../../etc") == nil, "nothing that is not an outside id goes into the path")
        let mail = Board.reportMail(row: ext, project: "p-shared", projectName: "Catalogue")
        let parts = mail.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false) }
        check(mail?.scheme == "mailto" && parts?.path == Board.reportAddress, "Report opens a mail to the published address")
        let subject = parts?.queryItems?.first { $0.name == "subject" }?.value ?? ""
        check(subject.hasPrefix("Kosmos report:"), "the subject starts with the fixed prefix the support inbox matches")
        let body = parts?.queryItems?.first { $0.name == "body" }?.value ?? ""
        check(body.contains("From: Ana") && body.contains("something rude") && body.contains("Message id: \(ext.id)") && body.contains("Room: Catalogue (p-shared)"),
              "the mail carries who, the words, the message id and the room")
    }
    if let post { check(Board.reportMail(row: post, project: "p-shared", projectName: "Catalogue") == nil, "CONTROL: a room post of this Kosmos is not reported") }
    if let ext {
        let withAcct = Board.reportBody(row: ext, project: "p-shared", projectName: "Catalogue", account: "acctA")
        check(withAcct.contains("Sender account: acctA"), "the report names the sender's account when the board gave it")
        check(Board.reportBody(row: ext, project: "p-shared", projectName: "Catalogue", account: nil).contains("Sender account: not known"), "and says so when it could not")
        let s1 = Board.roomSenderRequest(mac: mac, project: "p-shared", message: ext.id)
        check(s1?.httpMethod == "GET" && s1?.url?.path == "/api/project/p-shared/room/\(ext.id)/sender", "the sender is asked of the board for that message")
        check(Board.roomSenderRequest(mac: mac, project: "p-shared", message: "m7") == nil, "never for a post id")
    }
    let tricky = Board.parseRoom(Data(#"{"ok":true,"rows":[{"kind":"external","id":"x-3f2a9c1e-77aa-4b1d-9c2e-0a1b2c3d4e61","from":"Ana","fromKind":"person","text":"a+b & c#d\nline two","at":"2026-11-17T08:00:00.000Z"}]}"#.utf8))?.rows.first
    if let tricky, let raw = Board.reportMail(row: tricky, project: "p-shared", projectName: "Catalogue")?.absoluteString {
        check(raw.contains("a%2Bb%20%26%20c%23d%0Aline%20two") && !raw.contains("+"), "the raw mail link encodes +, &, # and the line break, so the words reach support unchanged")
    } else { check(false, "premise: the tricky message makes a mail link") }
    // A block hides rows the phone already shows: a later read without them merges onto them (a merge only adds), so the
    // ids the block route gave keep them out.
    let shown = Board.parseRoom(Data(#"{"ok":true,"rows":[{"kind":"external","id":"x-aaaaaaaa-0001","from":"Ana","fromKind":"person","text":"rude","at":"2026-11-17T08:00:00.000Z"},{"kind":"external","id":"x-bbbbbbbb-0001","from":"Bea","fromKind":"person","text":"fine","at":"2026-11-17T08:01:00.000Z"}]}"#.utf8))?.rows ?? []
    let later = Board.parseRoom(Data(#"{"ok":true,"rows":[{"kind":"external","id":"x-bbbbbbbb-0001","from":"Bea","fromKind":"person","text":"fine","at":"2026-11-17T08:01:00.000Z"}]}"#.utf8))?.rows ?? []
    let merged = Board.mergeRoom(later, with: shown)
    check(merged.contains { $0.id == "x-aaaaaaaa-0001" }, "premise: a merge alone keeps the blocked row the phone already showed")
    let hidden = Board.blockHidden(Data(#"{"blocked":true,"name":"Ana","hidden":{"p-shared":["x-aaaaaaaa-0001"]}}"#.utf8))
    check(hidden == ["p-shared": ["x-aaaaaaaa-0001"]], "the block route's hidden ids are read per room")
    let after = Board.withoutDeleted(merged, hidden["p-shared"] ?? [])
    check(!after.contains { $0.id == "x-aaaaaaaa-0001" } && after.contains { $0.id == "x-bbbbbbbb-0001" }, "the blocked row is gone after the merge; someone else's stays")
    check(Board.blockHidden(Data("not json".utf8)).isEmpty, "an answer it cannot read hides nothing on its own")
    check(Board.senderAccount(status: 200, Data(#"{"account":"acctA"}"#.utf8)) == "acctA", "the account is read")
    check(Board.senderAccount(status: 200, Data(#"{"account":"../x"}"#.utf8)) == nil && Board.senderAccount(status: 409, Data(#"{"account":"acctA"}"#.utf8)) == nil,
          "a malformed account or a refusal is no account")
    let own = Board.parseRoom(Data(#"{"ok":true,"rows":[{"kind":"external","id":"x-3f2a9c1e-77aa-4b1d-9c2e-0a1b2c3d4e60","from":"Me","fromKind":"person","sameAccount":true,"text":"from my laptop","at":"2026-11-17T08:02:00.000Z"}]}"#.utf8))?.rows.first
    check(own?.ownAccount == true, "the person's own post from another computer is marked")
    if let own { check(Board.reportMail(row: own, project: "p-shared", projectName: "Catalogue") == nil, "and is never reported") }
    check(Board.blockRefusal(status: 200, Data(#"{"blocked":true,"name":"Ana"}"#.utf8)) == nil, "a taken block says nothing went wrong")
    check(Board.blockRefusal(status: 409, Data(#"{"error":"that message has no sender Kosmos can block"}"#.utf8))?.contains("no sender Kosmos can block") == true, "a refusal says the board's reason")
    check(Board.blockRefusal(status: 200, Data("not json".utf8)) != nil, "an answer this build cannot read is a refusal, never a block")
    check(Board.blockRefusal(status: 409, Data(#"{"error":"that message is from your own account"}"#.utf8))?.contains("Try again") == false, "a lasting refusal does not say to try again")
    check(Board.blockRefusal(status: 503, Data(#"{"error":"the block list could not be saved"}"#.utf8))?.contains("Try again") == true, "CONTROL: a fault does")
}

// kosmos#8954: the empty Agents tab's "Make an agent" goes native only when the phone can post to its computer, the
// board's first-run is done, AND it has an AI account to make an agent on; otherwise the board's form and its first-run
// setup (kosmos#8783). Review 1: first-run is the board's own test, and a late answer must not stand.
section("the empty Agents tab: native New Agent or the board's setup")
do {
    typealias P = NewAgentPicker
    let one = P.parseAccounts(Data(#"{"accounts":[{"dir":"/a","provider":"anthropic","isDefault":true,"connection":{"badge":"ok","state":"ready"}}]}"#.utf8))
    let none = P.parseAccounts(Data(#"{"accounts":[]}"#.utf8))
    let signedOut = P.parseAccounts(Data(#"{"accounts":[{"dir":"/a","provider":"anthropic","connection":{"badge":"signed_out","state":"none"}}]}"#.utf8))
    let refused = P.parseAccounts(Data(#"{"accounts":[{"dir":"/o","provider":"openai","offerable":false}]}"#.utf8))
    let stateNone = P.parseAccounts(Data(#"{"accounts":[{"dir":"/a","provider":"anthropic","connection":{"badge":"ok","state":"none"}}]}"#.utf8))
    check(one?.count == 1 && none?.count == 0 && signedOut?.count == 1 && refused?.count == 1, "the fixtures parse as the board's rows")
    check(P.emptyStateGoesNative(connected: true, firstRunDone: true, accounts: one), "connected, set up, with an account: native")
    check(!P.emptyStateGoesNative(connected: false, firstRunDone: true, accounts: one), "CONTROL: not connected, the board's form")
    check(!P.emptyStateGoesNative(connected: true, firstRunDone: false, accounts: one), "review 1: first-run not done, the board's first-run (kosmos#8783), even with an account")
    check(!P.emptyStateGoesNative(connected: true, firstRunDone: nil, accounts: one), "first-run not read: the board path")
    check(!P.emptyStateGoesNative(connected: true, firstRunDone: true, accounts: none), "no AI account: the board's form")
    check(!P.emptyStateGoesNative(connected: true, firstRunDone: true, accounts: signedOut), "only a signed-out account: the board's form")
    check(!P.emptyStateGoesNative(connected: true, firstRunDone: true, accounts: refused), "review 1: only a row the board marks not offerable: the board's form")
    check(stateNone?.count == 1 && !P.emptyStateGoesNative(connected: true, firstRunDone: true, accounts: stateNone), "review 2: a connection whose state is none (badge ok): the board's form")
    check(!P.emptyStateGoesNative(connected: true, firstRunDone: true, accounts: nil), "accounts not read: the board path, never a guess")
    check(P.parseFirstRunDone(Data(#"{"done":true,"steps":[]}"#.utf8)) == true && P.parseFirstRunDone(Data(#"{"done":false}"#.utf8)) == false,
          "first-run's done is read")
    check(P.parseFirstRunDone(Data(#"{"steps":[]}"#.utf8)) == nil && P.parseFirstRunDone(Data("not json".utf8)) == nil, "CONTROL: no done, or no JSON, is not read")
    check(P.tapAnswerStands(epochAtTap: 3, epochNow: 3, unlocked: true), "the same computer and account, unlocked: the answer stands")
    check(!P.tapAnswerStands(epochAtTap: 3, epochNow: 4, unlocked: true), "review 1: a switch or sign-out while reading: it does not")
    check(!P.tapAnswerStands(epochAtTap: 3, epochNow: 3, unlocked: false), "review 1: locked while reading: nothing opens over the lock")
}


print("")
section("kosmos#9424: a combined reply names every post it answers")
let alsoRoom = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
check(Board.alsoAnswers(["m15", "m18"], replyTo: "m12") == ["m15", "m18"], "alsoAnswers keeps the other ids, in the board's order")
check(Board.alsoAnswers(["m15", "m15", "m12", "x9", 7, "m"], replyTo: "m12") == ["m15"], "each id once, never replyTo, only m + digits, nothing that is not a string")
check(Board.alsoAnswers(["m15\n"], replyTo: nil).isEmpty, "an id with a line end is not an id, as on the page")
check(alsoRoom.contains("} else if row.replyTo != nil && !row.alsoAnswers.isEmpty {"), "a first one further back is said, so 'Also answers' never stands without it")
check(Board.alsoAnswers(nil, replyTo: "m12").isEmpty && Board.alsoAnswers("m15", replyTo: nil).isEmpty, "no list or not a list: none")
check(Board.alsoJumpAction(who: "Eli", byPerson: false, gist: "prices") == "Go to Eli's post: prices, also answered here", "the action names whose post and its gist")
check(Board.alsoJumpAction(who: "You", byPerson: true, gist: "prices") == "Go to your post: prices, also answered here", "the person's own post is 'your post'")
check(Board.alsoJumpLabel(who: "Eli", gist: "prices") == "Eli: prices, also answered here", "the words read in the post")
check(alsoRoom.contains("Button(Board.alsoJumpAction(who: who, byPerson: other.byPerson, gist: gist)) { jumpAlso(other.id) }"), "VoiceOver: each other answered post is an action on the bubble")
check(alsoRoom.contains("hasPreview: row.preview != nil || !alsoReplied.isEmpty"), "VoiceOver: no double-tap lands on an also-button by position")
check(alsoRoom.contains("if replied != nil || !alsoReplied.isEmpty || corrected != nil || replacedLoaded {"), "VoiceOver: the agent's chat stays an action where only the others are loaded")
check(alsoRoom.contains("jumpAlso: { id in jumpTo = id }"), "the room gives the bubble its jump to each")
check(alsoRoom.contains("row.alsoAnswers.compactMap { id in rows.first { $0.id == id && $0.kind != .kosmos } }"), "the loaded ones come from the room's rows, never a Kosmos line")
check(Board.alsoAnswersWords(loaded: 0, away: 0) == nil, "a plain reply has no line")
let w1 = Board.alsoAnswersWords(loaded: 2, away: 0)
check(w1?.label == "Also answers:" && w1?.away == nil, "two loaded, none away: the label with a colon, no count")
let w2 = Board.alsoAnswersWords(loaded: 1, away: 1)
check(w2?.label == "Also answers:" && w2?.away == "and 1 more not shown here", "one loaded, one away: as the page's browser check pins it")
let w3 = Board.alsoAnswersWords(loaded: 0, away: 2)
check(w3?.label == "Also answers" && w3?.away == "2 more not shown here", "none loaded: no colon, and the count without 'and'")
check(boardPage.contains("'<span class=\"msg-alsoans\">Also answers' + (here.length ? ':' : '') + '</span>'")
      && boardPage.contains("(here.length ? 'and ' : '') + away + ' more not shown here</span>'"),
      "the page still says the same words (web/index.html, kosmos#9424), so a change there fails here")

// kosmos#9619: a Markdown table in a message, by the board's own rules. The cases are test-support/mdtable-cases.json,
// which web.mdtable-cases-9619.test.js runs against the board's renderers, so the two cannot disagree unnoticed.
do {
    let casesURL = repo.appendingPathComponent("test-support/mdtable-cases.json")
    let raw = (try? Data(contentsOf: casesURL)) ?? Data()
    let cases = ((try? JSONSerialization.jsonObject(with: raw)) as? [String: Any])?["cases"] as? [[String: Any]] ?? []
    check(cases.count >= 15, "#9619: the shared table cases were read (\(cases.count))")
    for c in cases {
        let name = c["name"] as? String ?? "?"
        let text = c["text"] as? String ?? ""
        let blocks = Board.messageBlocks(text)
        let tables: [Board.MessageTable] = blocks.compactMap { if case .table(let t) = $0 { return t } else { return nil } }
        let want: [Board.MessageTable] = (c["tables"] as? [[String: Any]] ?? []).map { t in
            Board.MessageTable(header: t["header"] as? [String] ?? [],
                               aligns: (t["aligns"] as? [String] ?? []).map { Board.TableAlign(rawValue: $0) ?? .unset },
                               rows: t["rows"] as? [[String]] ?? [])
        }
        check(tables == want, "#9619 case '\(name)': the tables found")
        let kept = blocks.compactMap { b -> String? in if case .text(let s) = b { return s } else { return nil } }.joined(separator: "\n")
        for k in c["text_kept"] as? [String] ?? [] { check(kept.contains(k), "#9619 case '\(name)': kept as text: \(k)") }
        if want.isEmpty { check(blocks == [.text(text)], "#9619 case '\(name)': no table, so the message is one piece, exactly as given") }
        // Review 2: a room post reads fences as the board's pjBody does; room_tables is what it finds where that differs.
        let roomWant: [Board.MessageTable] = ((c["room_tables"] ?? c["tables"]) as? [[String: Any]] ?? []).map { t in
            Board.MessageTable(header: t["header"] as? [String] ?? [],
                               aligns: (t["aligns"] as? [String] ?? []).map { Board.TableAlign(rawValue: $0) ?? .unset },
                               rows: t["rows"] as? [[String]] ?? [])
        }
        let roomTables: [Board.MessageTable] = Board.messageBlocks(text, room: true).compactMap { if case .table(let t) = $0 { return t } else { return nil } }
        check(roomTables == roomWant, "#9619 case '\(name)': the tables a room post finds")
    }
    check(cases.contains { $0["room_tables"] != nil }, "#9619 control: a case where a room post and a chat message differ")
    // Controls: the reader can see a table, and a table's row reads each cell after its header.
    let t = Board.MessageTable(header: ["Agent", "", "Red"], aligns: [.unset, .unset, .right], rows: [["Ana", "x", "0"]])
    check(Board.tableRowLabel(t, row: 0) == "Agent: Ana, x, Red: 0", "#9619: VoiceOver reads a row as its cells after their headers")
    check(Board.tableRowLabel(t, row: 3) == "", "#9619: a row that is not there reads as nothing")
    if case .table = Board.messageBlocks("| a |\n|---|\n| 1 |").first {} else { check(false, "#9619 control: a bare table is read as one") }
    // Review 1: the empty lines around a table are dropped from the pieces beside it (the stack spaces them).
    let one = Board.MessageTable(header: ["a"], aligns: [.unset], rows: [["1"]])
    check(Board.messageBlocks("intro\n\n| a |\n|---|\n| 1 |\n\n\nafter\n") == [.text("intro"), .table(one), .text("after")],
          "#9619: a table's neighbours lose their edge blank lines")
    check(Board.messageBlocks("no pipe here\n\n") == [.text("no pipe here\n\n")], "#9619: a message with no pipe is kept exactly")
    // Review 1: a bubble is one VoiceOver element whose label is the message; a table in it is read as rows, not pipes.
    check(Board.messageSpoken("Here:\n| Agent | Red |\n|---|--:|\n| Ana | 0 |") == "Here:\nTable: Agent, Red. Agent: Ana, Red: 0",
          "#9619: VoiceOver reads a table in a message as its rows")
    check(Board.messageSpoken("plain | words") == "plain | words", "#9619: a message with no table is read as written")
    let chatSource = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/ChatView.swift"), encoding: .utf8)) ?? ""
    check(chatSource.contains("\": \" + Board.messageSpoken(text)"), "#9619: every chat bubble's spoken label (a pending one too) goes through messageSpoken")
    check(chatSource.contains("MessageBody(text: text, room: room"), "#9619 review 2: the chat bubble draws through MessageBody")
    check(chatSource.contains("MessageBody(text: text, room: room, tableShare: Double(widthShare))"),
          "#9696: a chat bubble gives its table its own share of the pane (0.85 at accessibility sizes)")
    // #9696: every other caller gives its table the width of what it sits in, not the narrow bubble's default.
    for f in ["ChatFiles.swift", "ChatChoices.swift"] {
        let src = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/" + f), encoding: .utf8)) ?? ""
        check(src.contains("MessageBody(text: text, tableShare: Double(max(widthShare, CGFloat(Board.cardShare))))")
              && src.contains("paneWidth * max(widthShare, CGFloat(Board.cardShare))"),
              "#9696: \(f) gives its table the card's own share, the one its frame uses")
    }
    let taskSrc9696 = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/TaskPageView.swift"), encoding: .utf8)) ?? ""
    check(taskSrc9696.contains("MessageBody(text: detail, tableShare: 1, tableInset: 16)")
          && taskSrc9696.contains("ScrollView { pageBody(page).padding(16) }.measuresPaneWidth()"),
          "#9696: the task page gives its table the page's width inside its 16 pt, measured in two panes")
    check(chatSource.contains("UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(typeSize))"),
          "#9696: words are measured at UIKit's body size for SwiftUI's text size, through the system's own conversion")
    // Review 3: a file bubble's words and a choices bubble's question draw tables too.
    for f in ["ChatFiles.swift", "ChatChoices.swift"] {
        let src = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/" + f), encoding: .utf8)) ?? ""
        check(src.contains("MessageBody(text: text") && !src.contains("BubbleText.formatted("), "#9619 review 3: \(f) draws through MessageBody")
    }
    let roomSrc = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
    check(roomSrc.contains("faded: true, room: true)"), "#9619 review 3: a room post on its way parses as a room post")
    // Review 4: a file bubble's spoken words read a table as rows; empty cells and an empty header are not read.
    check(Board.filesRowSpoken(who: "Ana", at: nil, text: "| a | b |\n|---|---|\n| 1 |  |", count: 1, notSent: nil)
          == "Ana: Table: a, b. a: 1, 1 file", "#9619 review 4: a files bubble reads its table as rows")
    check(Board.filesRowSpoken(who: "Ana", at: nil, text: "plain", count: 2, notSent: nil) == "Ana: plain, 2 files", "#9619 review 4: control, plain words unchanged")
    check(Board.tableSpoken(Board.MessageTable(header: ["", ""], aligns: [.unset, .unset], rows: [["", ""]])) == "Table", "#9619 review 4: an empty table reads as just Table")
    // Review 6: a cell is read as drawn, never as typed.
    let marked = Board.MessageTable(header: ["**Name**", "Note"], aligns: [.unset, .unset], rows: [["`Ana`", "see [the card](https://example.com)"]])
    check(Board.tableSpoken(marked) == "Table: Name, Note. Name: Ana, Note: see the card", "#9619 review 6: cells are spoken as drawn, without their Markdown marks")
    // kosmos#9639 item 1: key-separation guards: they fail if a key ignores the text or the room-or-chat reading, which
    // would hand one text's result to another. Whether a reading is kept is checked by keptReadings further down.
    let big = "| a | b |\n|---|---|\n" + (0..<50).map { "| **x\($0)** | [l](https://example.com/\($0)) |" }.joined(separator: "\n")
    check(Board.messageTextKept("**x1**") == Board.messageText("**x1**") && Board.messageTextKept("**x2**") == Board.messageText("**x2**"),
          "#9639: a cell is never handed another text's reading")
    check(Board.messageSpoken("| q |\n|---|\n| 1 |") != Board.messageSpoken(big), "#9639: a spoken label is never handed another text's")
    check(Board.messageLinks(big).count == 50 && Board.messageLinks("[l](https://example.com/z)").count == 1,
          "#9639: a message's links are never another text's")
    // Keys compare code unit by code unit, never by canonical equivalence: a precomposed é and an e followed by
    // U+0301 are equal Swift Strings but different texts here, and each is handed back its own reading.
    let pre = "caf\u{00E9}", dec = "cafe\u{0301}"
    check(pre == dec, "#9639 control: Swift calls the two forms equal, so this test asks the right question")
    _ = Board.messageTextKept(pre)
    check(Array(String(Board.messageTextKept(dec).characters).unicodeScalars) == Array(dec.unicodeScalars)
          && Array(String(Board.messageTextKept(pre).characters).unicodeScalars) == Array(pre.unicodeScalars),
          "#9639 review 5: a kept reading is never handed to a canonically equal but different text")
    // The keeping itself: a new text is read for real (its parse, its spoken label, each cell); the same text again is
    // read from what was kept. keptReadings counts inside readBlocks and readSpoken, and on each miss of messageTextKept.
    // NSCache does not promise to keep an entry, so a one-off red here under memory pressure is not by itself a defect.
    let fresh = "| k |\n|---|\n" + (0..<20).map { "| **kept-check-\($0)** |" }.joined(separator: "\n")
    let before = Board.keptReadings
    let firstSpoken = Board.messageSpoken(fresh)
    let afterFirst = Board.keptReadings
    _ = Board.messageBlocks(fresh); _ = Board.messageSpoken(fresh)
    for c in (0..<20).map({ "**kept-check-\($0)**" }) { _ = Board.messageTextKept(c) }
    check(afterFirst > before && Board.keptReadings == afterFirst && Board.messageSpoken(fresh) == firstSpoken,
          "#9639: reading the same table again does no new reading (\(afterFirst - before) the first time, \(Board.keptReadings - afterFirst) after)")
    // Review 8: the chat bubbles' drawing reads through the kept reading; keptReadings cannot see a direct messageText call.
    let chatKept = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/ChatView.swift"), encoding: .utf8)) ?? ""
    check(chatKept.contains("var prose: (String) -> AttributedString = { Board.messageTextKept($0) }")
          && chatKept.contains("var format: (String) -> AttributedString = { Board.messageTextKept($0) }")
          && !chatKept.contains("{ Board.messageText($0) }"), "#9639 review 8: chat drawing (prose and cells) reads through messageTextKept")
    check(Board.messageBlocks("```\n| a |\n|---|") != Board.messageBlocks("```\n| a |\n|---|", room: true),
          "#9639: a chat reading and a room reading of one text are kept apart")
    // Review 7: cells already drawn are read as they are, not read a second time.
    check(Board.tableSpoken(Board.MessageTable(header: ["*x*"], aligns: [.unset], rows: [["a"]]), cell: { $0 }) == "Table: *x*. *x*: a",
          "#9619 review 7: tableSpoken with drawn cells does not read them again")
    // Review 7: a \r is dropped only before a \n, as /\r?\n/ splits; the last line keeps its own (trimmed with the cell).
    check(Board.messageBlocks("| a |\r\n|---|\r\n| 1 |\r") == [.table(Board.MessageTable(header: ["a"], aligns: [.unset], rows: [["1"]]))],
          "#9619 review 7: a trailing \\r on the last row is trimmed with its cell")
    let chatSrc7 = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/ChatView.swift"), encoding: .utf8)) ?? ""
    check(chatSrc7.contains("Board.tableSpoken(drawn, cell: { $0 })") && !chatSrc7.contains("Board.messageLinks($0)"),
          "#9619 review 7: the table reads each cell once (drawing, links and words from one reading)")
    let taskSrc = (try? String(contentsOf: here.appendingPathComponent("../../Kosmos/TaskPageView.swift"), encoding: .utf8)) ?? ""
    check(taskSrc.contains("MessageBody(text: detail") && !taskSrc.contains("Text(Board.messageText(detail))"), "#9619 review 4: a task's detail draws tables")
    check(chatSource.contains("MessageTableView(table: t, format: prose"), "#9619 review 4: a table's cells use the bubble's prose reader (a room's mentions)")
    check(bubbleSource.contains("names: mentionNames) }, room: true)"), "#9619 review 2: a room post reads its fences as a room does")
    check(Board.tableSpoken(Board.MessageTable(header: ["Agent", "", "Red"], aligns: [.unset, .unset, .unset], rows: []))
          == "Table: Agent, Red", "#9619 review 2: an empty header is not read as an empty item")
    check(Board.tableCells("| a\u{0085} | b |") == ["a\u{0085}", "b"], "#9619 review 2: U+0085 is kept, as JavaScript's trim() keeps it")
    // A cell keeps JavaScript's trim: a byte-order mark and a form feed at a cell's edge go, as in the board.
    check(Board.tableCells("|\u{FEFF} a \u{000C}| b |") == ["a", "b"], "#9619: cells trim as the board's trim() does")
}
section("kosmos#9490: a single tilde is a character; only ~~ strikes")
func struck(_ a: AttributedString) -> [String] { a.runs.filter { $0.inlinePresentationIntent?.contains(.strikethrough) == true }.map { String(a[$0.range].characters) } }
func said(_ a: AttributedString) -> String { String(a.characters) }
func appleReads(_ s: String) -> AttributedString { (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s) }
// The same samples web.tilde-9490.test.js reads.
let tildes = ["at ~20% of it (~$65k) a year", "at ~20% now, \"~$65k\" later", "~20%/~$65k", "from ~20%, about $65k~ a year", "~20% ... about ~$65k", "~y~ and x~y~z"]
for s in tildes { check(struck(Board.messageText(s)).isEmpty && said(Board.messageText(s)) == s, "plain, every tilde kept: \(s)") }
check(tildes.filter { !struck(appleReads($0)).isEmpty }.count >= 4, "CONTROL: Apple's own reading strikes most of these, so the checks above can fail")
check(struck(Board.messageText("it is ~~gone~~ now")) == ["gone"] && said(Board.messageText("it is ~~gone~~ now")) == "it is gone now", "~~ still strikes")
let mixedTildes = Board.messageText("~20% and ~~gone~~ (~$65k)")
check(struck(mixedTildes) == ["gone"] && said(mixedTildes) == "~20% and gone (~$65k)", "both in one message")
check(said(Board.messageText("~20% to **~$65k**")) == "~20% to ~$65k" && struck(Board.messageText("~20% to **~$65k**")).isEmpty, "a tilde inside bold stays, and the bold is read")
check(said(Board.messageText("`~/work` and `a\\~b` and \\~c")) == "~/work and a\\~b and ~c", "code keeps its words, and an escaped one is the parser's")
let homes = Board.messageText("see https://x.com/~me and <https://x.com/~you> and [a ~b](https://x.com/~z)")
check(Board.links(in: homes).map(\.absoluteString) == ["https://x.com/~me", "https://x.com/~you", "https://x.com/~z"] && said(homes).hasSuffix("a ~b"), "addresses keep their tildes")
let oddTildes = "\u{E000}~a~\u{E001} e~\u{0301}x~"
check(Array(said(Board.messageText(oddTildes)).unicodeScalars) == Array(oddTildes.unicodeScalars), "a message that holds private-use characters, or an accent on a tilde, is unchanged")
func kinds(_ a: AttributedString) -> [String] { a.runs.map { r in var p = r.inlinePresentationIntent ?? []; p.remove(.strikethrough); return "\(p.rawValue):\(String(a[r.range].characters)):\(r.link?.absoluteString ?? "")" } }
// Review 1: the marks beside a lone tilde are read exactly as iOS reads them when the tilde has no partner.
for s in ["costs ~**$65k**.", "~**$65k** a year", "**(x)**~", "~_about_ 20", "_about_~", "~*(x)*", "a**~b**c", "~`code`~ no", "x <me~you@x.com> y", "[a](https://x.com/~me) b", "e\u{0301}~ x", "~5 \\~~x", "https://x.com/%EE%80%80 ~1"] {
    let two = Board.inlineMarkdown(s + " and then ~ alone")   // a second lone tilde, so it goes the long way round
    let apple = appleReads(s + " and then \\~ alone")         // the same words, the second one escaped: no pair to strike
    check(!struck(apple).isEmpty || kinds(two) == kinds(apple), "beside a tilde, as iOS reads it: \(s)")
    check(struck(two).isEmpty, "nothing struck: \(s)")
}
check(struck(Board.messageText("~5 \\~~x \\~~ y")).isEmpty && said(Board.messageText("~5 \\~~x \\~~ y")) == "~5 ~~x ~~ y", "an escaped tilde beside a live one does not make a pair")
check(said(Board.messageText("~~a~b~~ ~c ~")) == "a~b ~c ~" && struck(Board.messageText("~~a~b~~ ~c ~")).joined() == "a~b", "a lone tilde inside ~~ stays in the strike")
check(said(Board.messageText("~~~ ~a~ ~~~~ \\~~b~")) == "~~~ ~a~ ~~~~ ~~b~", "longer runs and escaped ones keep their count")
let homeTwo = Board.messageText("[a](https://x.com/~z/~q) <https://x.com/~you> <me~you@x.com> ~ and ~")
check(Board.links(in: homeTwo).map(\.absoluteString) == ["https://x.com/~z/~q", "https://x.com/~you"] && said(homeTwo) == "a https://x.com/~you me~you@x.com ~ and ~", "addresses in a message with lone tildes, and an email one: \(said(homeTwo)) \(Board.links(in: homeTwo))")
check(Board.links(in: Board.inlineMarkdown("[x](https://y.z/~q)\u{0301} ~ ~")).map(\.absoluteString) == ["https://y.z/~q"], "an accent right after a link does not take the link away")
check(struck(Board.messageText("~~old ~5 and ~6~~ new")).joined() == "old ~5 and ~6" , "a ~~ strike with single tildes inside is one strike")
// Review 2: iOS reads tildes a hundred at a time, so a message holding that many in a row is left to it, never made worse.
for n in [94, 96, 97, 98, 99, 198, 199, 300] {
    let m = String(repeating: "~", count: n) + "\nat ~20% of it (~$65k) a year"
    check(said(Board.messageText(m)).filter { $0 == "~" }.count <= n + 2, "\(n) tildes in a row: none is added")
    check(n < 97 || Board.inlineMarkdown(m) == appleReads(m), "\(n) tildes in a row: read as iOS reads it")
}
check(struck(Board.messageText(String(repeating: "~", count: 96) + "\nat ~20% of it (~$65k)")).isEmpty, "CONTROL: 96 in a row, the longest handled, and nothing is struck")
check(said(Board.messageText("~ a ~ &#126;&#126;&#126;&#126;&#126;&#126;")) == "~ a ~ ~~~~~~", "tildes written as entities keep their count")
let slow = String(repeating: "~\\", count: 2500)
check(said(Board.messageText(slow)).isEmpty == false, "a message made to be slow is still read")
for s in ["plain words", "**b** `c` _d_ ~~e~~ [f](https://g.h)", "a\n\n~~b~~  c", "~~~", "~~~a~~~"] { check(Board.inlineMarkdown(s) == appleReads(s), "with no single tilde, exactly Apple's reading: \(s.replacingOccurrences(of: "\n", with: "/"))") }
check(Board.inlineMarkdown("**b** `c` ~~e~~ ~1").runs.map(\.inlinePresentationIntent) == appleReads("**b** `c` ~~e~~ 1").runs.map(\.inlinePresentationIntent), "the other marks are read the same beside one")

// kosmos#9696 (Josh, build 79): a three-column table lost its third column past the bubble's edge. The wider columns are
// now brought down to one common level, the highest at which the table fits, none under its own floor (its longest word);
// a table whose floors alone are too wide scrolls.
do {
    func w(_ n: [Double], _ cap: Double, _ floors: [Double], _ b: Double) -> [Double] {
        Board.tableColumnWidths(natural: n, cap: cap, floors: floors, budget: b)
    }
    check(w([50, 80], 200, [72, 72], 300) == [50, 80], "#9696: a table that fits keeps its columns as they are")
    check(w([500, 40], 200, [72, 72], 1000) == [200, 40], "#9696: the cap still holds when there is room")
    // The build-79 shape: a short first column, a long prose second, a short third, on a 430 pt phone.
    let budget = Board.tableBudget(paneWidth: 430)
    check(abs(budget - (430 * Board.bubbleShare - 2 * Board.bubbleInset)) < 0.001 && abs(budget - 307.4) < 0.001,
          "#9696: the budget is the narrowest bubble less its inset on both sides (\(budget))")
    let three = w([110, 320, 90], 200, [72, 72, 72], budget)
    check(three == [108, 108, 90], "#9696: the build-79 table is brought to the highest level that fits (\(three))")
    check(w([110, 200, 90], 200, [72, 72, 72], .infinity) == [110, 200, 90], "#9696 control: with no budget the old widths come back")
    // A column's own floor (its longest word) holds even when the others narrow further.
    let word = w([110, 320, 90], 200, [72, 150, 72], budget)
    check(word[1] == 150 && word.reduce(0, +) <= budget, "#9696: a column is never narrowed past its longest word (\(word))")
    // Floors wider than the budget: every column sits at its floor and the table is wider, so it scrolls.
    let six = w([200, 200, 200, 200, 200, 30], 200, [72, 72, 72, 72, 72, 72], 300)
    check(six == [72, 72, 72, 72, 72, 30], "#9696: past the floors the columns stop narrowing (\(six))")
    check(six.reduce(0, +) > 300, "#9696: and that table is wider than the bubble, so it scrolls")
    check(w([], 200, [], 300) == [], "#9696: no columns, no widths")
    check(w([300, 300], 200, [], 200) == [100, 100], "#9696: a missing floor counts as none")
    check(Board.tableBudget(paneWidth: 430, share: 1, inset: 16) == 398, "#9696: a full-width page gives the pane less its own inset")
    check(Board.tableBudget(paneWidth: 430, share: Board.cardShare) > budget, "#9696: a card's wider share gives a table more room")
    check(Board.tableBudget(paneWidth: 10) == 0, "#9696: a pane narrower than the inset gives no budget, never a negative one")
    // The floors: each word measured in each style its cell is drawn in. A fixed-width stand-in for the font: ten points a
    // character, eleven semibold, twelve bold, thirteen code, so each case's answer can be worked out by hand.
    let per: [Board.TableWordStyle: Double] = [.regular: 10, .semibold: 11, .strong: 12, .code: 13]
    func floors(_ drawn: Board.MessageTable, _ raw: Board.MessageTable) -> [Double] {
        Board.tableColumnFloors(drawn: drawn, raw: raw, measure: { word, st in Double(word.count) * (per[st] ?? 0) },
                                floor: 72, wordCap: 120, inset: 8, slack: 2)
    }
    func tbl(_ h: [String], _ r: [[String]]) -> Board.MessageTable { Board.MessageTable(header: h, aligns: h.map { _ in .unset }, rows: r) }
    let plain = tbl(["Release", "What"], [["iPhone 79", "New chat list on by default"]])
    check(floors(plain, plain) == [95, 88], "#9696: a column's floor is its longest word in its own style, padded (\(floors(plain, plain)))")
    check(floors(tbl(["A"], [["a b"]]), tbl(["A"], [["a b"]])) == [72], "#9696: short words leave the column at the general floor")
    let cjk = tbl(["Notes"], [["\u{4E00}\u{4E8C}\u{4E09}\u{56DB}\u{4E94}\u{516D}\u{4E03}\u{516B}\u{4E5D}\u{5341}\u{767E}\u{5343}\u{4E07}\u{5104}"]])
    check(floors(cjk, cjk) == [136], "#9696: text with no spaces holds its column at the word cap, no wider (\(floors(cjk, cjk)))")
    let codeDrawn = tbl(["Key"], [["config"]]), codeRaw = tbl(["Key"], [["`config`"]])
    check(floors(codeDrawn, codeRaw) == [96] && floors(codeDrawn, codeDrawn) == [78],
          "#9696: a cell with a code span measures its words as code (\(floors(codeDrawn, codeRaw)) vs \(floors(codeDrawn, codeDrawn)))")
    let boldDrawn = tbl(["Who"], [["Angelica"]]), boldRaw = tbl(["Who"], [["**Angelica**"]])
    check(floors(boldDrawn, boldRaw) == [114], "#9696: a cell with bold markers measures its words bold (\(floors(boldDrawn, boldRaw)))")
    let ragged = tbl(["A", "B"], [["only one"]])
    check(floors(ragged, ragged).count == 2, "#9696: a row missing a cell still gives every column a floor")
    check(floors(tbl([], []), tbl([], [])) == [], "#9696: no columns, no floors")
    // A level that is exactly a whole point is kept, not lost to rounding down from just under it (iteration 8).
    var wholeLevelMissed = 0
    for b in 50...800 { for n in 2...6 {
        let w = Board.tableColumnWidths(natural: Array(repeating: 400, count: n), cap: 400, floors: [], budget: Double(b))
        if w[0] != (Double(b) / Double(n)).rounded(.down) { wholeLevelMissed += 1 }
    } }
    check(wholeLevelMissed == 0, "#9696: every column gets the highest whole width that fits (\(wholeLevelMissed) of 3755 a point short)")
    // Every case: never wider than capped, never under min(capped, floor), fits whenever the floors allow, and narrows
    // no more than it must (the level is rounded down to a whole point, so at most a point a column short of the budget).
    var seed: UInt64 = 9696
    func next(_ n: Int) -> Double { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Double((seed >> 33) % UInt64(n)) }
    var bad = 0
    for _ in 0..<500 {
        let cols = Int(next(7)) + 1
        let nat = (0..<cols).map { _ in next(400) }
        let fl = (0..<cols).map { _ in 40 + next(120) }
        let b = next(500) + 1
        let out = w(nat, 200, fl, b)
        let capped = nat.map { min(200, $0) }
        let lows = zip(capped, fl).map { min($0, $1) }
        if out.count != cols { bad += 1; continue }
        if zip(out, capped).contains(where: { $0.0 > $0.1 }) { bad += 1 }
        if zip(out, lows).contains(where: { $0.0 < $0.1 }) { bad += 1 }
        let sum = out.reduce(0, +)
        if lows.reduce(0, +) <= b && sum > b { bad += 1 }
        if capped.reduce(0, +) > b && lows.reduce(0, +) <= b && sum < b - Double(cols) { bad += 1 }
    }
    check(bad == 0, "#9696: 500 random tables: never widened, never under a floor, fit when they can, narrowed no more than needed (\(bad) bad)")
}

// kosmos#9634: the check mark only on the computer's answer. Sending is set before the request, sent only from
// Board.chatDiagResult after the answer, and nothing writes sent directly (a mutant that shows it early goes red).
do {
    let sendAt = chatSource.range(of: "diagSendState = .sending")
    let askAt = chatSource.range(of: "if !sampled { answer = await client.throughMac { Board.chatDiagRequest(mac: $0, body: body) } }")
    let resultAt = chatSource.range(of: "let result = Board.chatDiagResult(status: answer?.1.statusCode, data: answer?.0)")
    let setAt = chatSource.range(of: "diagSendState = result")
    check(sendAt != nil && askAt != nil && resultAt != nil && setAt != nil
          && sendAt!.upperBound < askAt!.lowerBound && askAt!.upperBound < resultAt!.lowerBound && resultAt!.upperBound < setAt!.lowerBound,
          "kosmos#9634: Sending before the request; the state is set from the computer's answer, after it")
    check(!chatSource.contains("diagSendState = .sent"), "kosmos#9634: nothing marks it sent without the computer's answer")
    check(chatSource.contains("guard diagSendKey?.id == key.id else { return }"), "kosmos#9634: an answer for an older report does not mark a newer one")
    // The board keeps only a report that starts with its HEADING (engine/chatdiags.js), so the report the chat builds, and
    // the sample one, must start with it: a reworded heading would make every send fail.
    let diagsSource = (try? String(contentsOf: repo.appendingPathComponent("engine/chatdiags.js"), encoding: .utf8)) ?? ""
    let heading = diagsSource.components(separatedBy: "\n").first { $0.hasPrefix("const HEADING = '") }
        .map { String($0.dropFirst("const HEADING = '".count).prefix { $0 != "'" }) } ?? ""
    // The builder is diagLines(why:count:newest:) since kosmos#7420 (build 79), which returns the lines: its first must be the
    // heading. Read from the function's own name, so a renamed or moved builder fails here rather than passing.
    let builder = chatSource.range(of: "private func diagLines(").map { String(chatSource[$0.upperBound...].prefix(400)) } ?? ""
    check(!heading.isEmpty && builder.contains("return [\"" + heading) && chatSource.contains("diagReport = \"" + heading),
          "kosmos#9634: the report the chat builds starts with the heading the board requires")
}
// kosmos#9644 slice 1: a project room's showing is counted on its own path, as a chat's (Board.ChatOpenCount), and every
// place a chat feeds the count, the room feeds it too.
do {
    let req = Board.roomOpenRequest(mac: URL(string: "https://studio.kosmosplus.com")!, body: ["app": "1.4 (80)", "rebuilds": 1, "closedBlank": false])
    check(req?.httpMethod == "POST" && req?.url?.absoluteString == "https://studio.kosmosplus.com/api/phone/room-open", "kosmos#9644: POST /api/phone/room-open")
    let uikitReq = Board.roomOpenRequest(mac: URL(string: "https://studio.kosmosplus.com")!, body: ["app": "1.4 (80)", "rebuilds": 1, "closedBlank": false], uikit: true)
    check(uikitReq?.httpMethod == "POST" && uikitReq?.url?.absoluteString == "https://studio.kosmosplus.com/api/phone/room-open-uikit" && uikitReq?.httpBody != nil,
          "kosmos#9644 slice 2: a room on the new list goes to /api/phone/room-open-uikit")
    let room = roomTraceSource
    check(room.contains("@State private var openCount = Board.ChatOpenCount()"), "kosmos#9644: the room keeps a showing's count")
    check(room.contains("            openCount.shown(rowsDrawn: !roomDrawn.isEmpty)   // kosmos#9644: a showing starts"), "kosmos#9644: a showing starts when the room appears")
    let sendAt = room.range(of: "if infoOpen { countedThroughInfo = true } else { sendOpenCount() }   // kosmos#9644"), hideAt = room.range(of: "visible = false; roomScrolling = false")
    check(sendAt != nil && hideAt != nil && sendAt!.upperBound < hideAt!.lowerBound, "kosmos#9644: sent as the room leaves, before what excuses a blank is put away")
    check(room.contains("if phase == .background, visible || countedThroughInfo { sendOpenCount(); endedInBackground = true; countedThroughInfo = false }"), "kosmos#9644: sent when the app goes to the background, the room's info page open or not")
    check(room.contains("if roomDiagSendState != .sending { roomDiagReport = nil; roomDiagSendKey = nil; roomDiagSendState = .ready }"), "kosmos#9644 review 6: a new showing drops an earlier showing's banner unless it is still Sending")
    check(room.contains("let excused = !visible || searchMode"), "kosmos#9644 review 7: a room under its own info page is never counted as left blank")
    check(room.contains("countedThroughInfo = false   // review 5: back from the room's own page, the same showing goes on\n                ChatView.trace(Self.ringMark)"), "kosmos#9644 review 7: back from the info page, the ring is marked again")
    check(room.contains("endedInBackground = false; roomDiagDone = false; roomEverDrew = false; ChatView.trace(Self.ringMark)\n                    if roomDiagSendState != .sending { roomDiagReport = nil"), "kosmos#9644 review 4: coming back from the background is a new showing, with its own report and ring mark")
    check(room.contains("roomRebuilds += 1\n            openCount.rebuilt()"), "kosmos#9644: a room's rebuild is counted")
    check(room.contains("roomDrawn.insert(item.id); openCount.rows(empty: false)") && room.contains("if roomDrawn.isEmpty { openCount.rows(empty: true) }"),
          "kosmos#9644: posts drawn and the last one leaving reach the count")
    check(room.contains("openCount.reset(); if visible { openCount.shown(rowsDrawn: !roomDrawn.isEmpty) }"), "kosmos#9644: another computer's room is never counted on this one's board, and the new showing starts from the posts drawn")
    check(room.contains("Board.roomOpenRequest(mac: $0, body: body, uikit: uikit)") && room.contains("sentAt = countEpoch, uikit = roomUIKit") && !room.contains("Board.chatOpenRequest("), "kosmos#9644: a room's showing goes to the room path, never a chat's")
}
// kosmos#9644 slice 1: the room's banner keeps the chat's rule: the check mark only on the computer's answer.
do {
    let room = roomTraceSource
    let sendAt = room.range(of: "roomDiagSendState = .sending")
    let askAt = room.range(of: "if !sampled { answer = await client.throughMac { Board.chatDiagRequest(mac: $0, body: body) } }")
    let resultAt = room.range(of: "let result = Board.chatDiagResult(status: answer?.1.statusCode, data: answer?.0)")
    let setAt = room.range(of: "roomDiagSendState = result")
    check(sendAt != nil && askAt != nil && resultAt != nil && setAt != nil
          && sendAt!.upperBound < askAt!.lowerBound && askAt!.upperBound < resultAt!.lowerBound && resultAt!.upperBound < setAt!.lowerBound,
          "kosmos#9644: the room's Sending comes before the request, and its state from the answer, after it")
    check(!room.contains("roomDiagSendState = .sent"), "kosmos#9644: nothing marks the room's report sent without the computer's answer")
    check(room.contains("guard roomDiagSendKey?.id == key.id else { return }"), "kosmos#9644: an answer for an older room report changes nothing")
    check(room.contains("list: \"room\""), "kosmos#9644: the room's report is sent as list room")
    // The board keeps only a report starting with its HEADING (engine/chatdiags.js): the room's report, and its sample, start with it.
    let diags = (try? String(contentsOf: repo.appendingPathComponent("engine/chatdiags.js"), encoding: .utf8)) ?? ""
    let heading = diags.components(separatedBy: "\n").first { $0.hasPrefix("const HEADING = '") }
        .map { String($0.dropFirst("const HEADING = '".count).prefix { $0 != "'" }) } ?? ""
    check(!heading.isEmpty && room.contains("return ([\"" + heading) && room.contains("roomDiagReport = \"" + heading),
          "kosmos#9644: the room's report starts with the heading the board requires")
    check(room.contains("if !roomDiagDone {\n                roomDiagDone = true\n                if roomDiagSendState != .sending {\n                    roomDiagReport = roomDiagText()"), "kosmos#9644: a room's rebuild is offered as a report, once per showing, never over one still Sending")
    // kosmos#9644 review 1: counts and reports go only to the computer the showing was counted on, and a report carries
    // only the ring since its showing started, with the rebuild line already in it.
    check(room.contains("guard countEpoch == client.chatEpoch else { openCount.reset(); return }") && room.contains("sentAt = countEpoch, uikit = roomUIKit\n") && room.contains("sentAt = countEpoch   //"), "kosmos#9644: a room count or report is sent only to the computer it was made on")
    check(room.contains("ChatView.trace(Self.ringMark)") && room.contains("+ since).joined"), "kosmos#9644: a room report carries only its own showing's events")
    // The line names what asked for the look; the keyboard hold's reads as it always did (the default).
    let rebuiltAt = room.range(of: "ChatView.trace(\"room: no post drawn after \\(why), list rebuilt\")"), madeAt = room.range(of: "roomDiagReport = roomDiagText()")
    check(rebuiltAt != nil && madeAt != nil && rebuiltAt!.upperBound < madeAt!.lowerBound, "kosmos#9644: the rebuild line is in the ring before the report is made")
    check(room.contains("after: Double = Board.roomBlankLook, why: String = \"the keyboard hold\", own: Bool = false, seen: Bool = false) {"), "kosmos#9644: the keyboard hold's rebuild line keeps its words")
    // kosmos#9644 slice 2: the new list's blank is reported too, never repaired, once per showing, and sent saying so.
    let checkAt = room.range(of: "private func roomDiagCheckUIKit() {")
    let nextAt = room.range(of: "private func roomBlankLook(")
    let checkBody = checkAt.flatMap { a in nextAt.map { n in a.upperBound < n.lowerBound ? String(room[a.upperBound..<n.lowerBound]) : "" } } ?? ""
    check(checkAt != nil && checkBody.contains("roomDiagReport = roomDiagText(what: \"no post drawn, reported, not repaired\"); roomDiagRebuilt = false")
          && checkBody.contains("guard roomDiagSendState != .sending else { return }") && checkBody.contains("roomDiagDone = true")
          && !checkBody.contains("roomListEpoch &+= 1"), "kosmos#9644 slice 2: the new list's blank is offered as a report, once per showing, and never rebuilds the list")
    check(checkBody.contains("DispatchQueue.main.asyncAfter(deadline: .now() + ChatView.blankConfirm)"), "kosmos#9644 slice 2: a blank on the new list is reported only if it holds for blankConfirm")
    // kosmos#9644 + #9955: the keyboard watch lives on the old list, so the switch to the new one ends a squeeze it left open.
    check(room.contains("if uikitShowing && roomKeyboardUp { roomKeyboardUp = false; openCount.squeezeEnded() }"), "kosmos#9644: an archive closed with the keyboard up ends its squeeze when the new list shows")
    check(room.contains("rebuilt: roomDiagRebuilt, list: \"room\"") && room.contains("roomDiagReport = roomDiagText(); roomDiagRebuilt = true"), "kosmos#9644 slice 2: a room report says whether a rebuild made it")
    check(room.contains("if roomDrawn.isEmpty { openCount.rows(empty: true); roomDiagTick &+= 1 }") && room.contains("for wait in Board.diagCheckWaits { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { roomDiagCheckUIKit() } }"),
          "kosmos#9644 slice 2: the new list's last post leaving starts its blank look")
    check(room.contains("\"list room \\(uikitShowing ? \"uikit\" : \"lazy\")\""), "kosmos#9644 slice 2: a room report names the list that drew it")
}
// kosmos#9644: a room whose posts arrive is looked at once the opening has settled, and at each new newest post after that,
// and repairs itself if none drew (the same limit of two as the keyboard hold's look: Board.roomBlankRebuilds, checked in
// the main suite). Review 1: each pin is one line of code, so a comment can be reworded freely.
do {
    let room = roomTraceSource
    check(room.contains("if !sampleNoLook { roomBlankLook(proxy, after: Board.roomArrivalLook, why: \"the posts arrived\") }"),
          "kosmos#9644: posts arriving start the room's look for a blank, after the opening retries")
    check(room.contains("                if !sampleNoLook { roomBlankLook(proxy, why: \"a post arrived\") }\n"), "kosmos#9644: a new newest post starts the look too")
    check(room.components(separatedBy: "roomArrivedAt = rows.isEmpty ? nil : Date(); ownSend = nil").count == 3, "kosmos#9644 review 2: a showing that starts with posts held opens now (appearing, and back from the background)")
    check(room.contains("ChatView.trace(\"room keyboard hold: placed by id\"); roomBlankLook(proxy, own: true) }"), "kosmos#9644 review 3: the keyboard hold's look waits for nothing, as on main")
    check(room.contains("if !own && !seen { roomBlankLook(proxy, why: why, seen: true); return }"), "kosmos#9644 review 5: an added look rebuilds only a blank it has found twice, a look apart")
    check(room.contains("if !rows.isEmpty && !sampleNoLook { roomBlankLook(proxy, after: Board.roomArrivalLook, why: \"the room opened\") }"), "kosmos#9644 review 3: a room opened with its posts held is looked at too")
    check(room.contains("if visible { roomBlankLook(proxy, why: \"the keyboard went down\") }"), "kosmos#9644 review 2: the keyboard going down is looked at, as in a chat (kosmos#7420)")
    check(room.contains("roomBlankLook(proxy, after: Board.rebuildGrace + Board.rebuildCheckBump, why: why, own: true)"), "kosmos#9644: the look after a rebuild keeps the first look's reason, and is the rebuild's own")
    check(room.contains("roomBlankLook(proxy, after: 0, why: \"Try again\", own: true)"), "kosmos#9644 review 1: Try again's rebuild names the tap, and is never stood down")
    check(room.contains("if RoomStore.sample, ProcessInfo.processInfo.environment[\"KOSMOS_SAMPLE_ROOM_NOLOOK\"] == \"1\" { return true }"), "kosmos#9644 review 1: the no-look switch is the sample's only")
    // The look's guards, in order: a newer list, a post drawn, sends filling the screen, a rebuild's own look still coming, then the rule.
    let g = ["guard at == roomListEpoch else { return }\n            if !roomDrawn.isEmpty { roomRebuilds = 0; return }",
             "if !own, let a = roomArrivedAt, case let left = Board.roomArrivalLook - Date().timeIntervalSince(a), left > 0.05, left <= Board.roomArrivalLook { roomBlankLook(proxy, after: left, why: why); return }",
             "if !own && !(store.pending[project.id] ?? []).isEmpty { return }",
             "if !own, let t = roomRebuiltAt, case let d = Date().timeIntervalSince(t), d >= 0, d < Board.rebuildGrace + Board.rebuildCheckBump { return }",
             "guard Board.roomBlankRebuilds(visible: visible, searching: searchMode, scrolling: roomScrolling, drawn: roomDrawn.count, posts: items.count, rebuilds: roomRebuilds) else { return }",
             "roomRebuiltAt = Date()"].map { room.range(of: $0) }
    check(g[1] != nil, "kosmos#9644 review 2: a look inside the opening is put off to its end, whichever handler asked first")
    check(g[2] != nil, "kosmos#9644 review 1: sends filling the screen at the end are not a blank, as the ring and the count")
    check(g[3] != nil, "kosmos#9644 review 1: a look that is not the rebuild's own waits for the rebuild's")
    check(!g.contains(where: { $0 == nil }) && zip(g, g.dropFirst()).allSatisfy { $0.0!.upperBound <= $0.1!.lowerBound },
          "kosmos#9644: the look does nothing for a newer list, a room with a post drawn, a send filling the screen, a search, a scroll or a room off screen")
    // kosmos#9964: the room's list of posts, like the chat's (ChatView), lets a drag take the keyboard down. The one other
    // scroll view in the file that names the rule is the mention list, which never does.
    // Off in every build a person gets since build 85 (RoomView.build84, Josh's dead message box on build 84): only a sample run asks for it.
    check(room.contains("            .scrollDismissesKeyboard(RoomView.build84(\"drag\") ? .interactively : .automatic)"), "kosmos#9964: a drag on a room's posts takes the keyboard down only where a sample run asks")
    check(room.components(separatedBy: ".scrollDismissesKeyboard(").count == 3 && room.components(separatedBy: ".interactively").count == 2, "kosmos#9964: on the posts' list only")
    // kosmos#9644, build 85: each of build 84's three room changes is behind RoomView.build84, which is false outside a Debug sample run.
    check(room.contains("    static func build84(_ part: String) -> Bool {\n        #if DEBUG\n        if RoomStore.sample, let on = ProcessInfo.processInfo.environment[\"KOSMOS_SAMPLE_ROOM_84\"] { return on.split(separator: \",\").contains { $0.trimmingCharacters(in: .whitespaces) == part } }\n        #endif\n        return false\n    }"), "kosmos#9644: build 84's room changes are off outside a Debug sample run")
    check(room.contains("    private var sampleNoLook: Bool {\n        if !RoomView.build84(\"looks\") { return true }"), "kosmos#9644: the added looks are off")
    check(room.contains(".onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidHideNotification)) { _ in\n                guard !sampleNoLook else { return }"), "kosmos#9644: the keyboard going down asks for no look")
    check(room.contains("        guard RoomView.build84(\"pull\") else { return false }"), "kosmos#9644: no pull to the newest after an own post")
    check(room.contains("                .background(SideScrollLock(off: RoomView.sampleNoSideLock || !RoomView.idAnchor))"), "kosmos#9644: the room's list puts a sideways offset back under its id anchor, as the chat's (kosmos#7420)")
    check(room.contains("            if !RoomView.build84(\"report\") { roomDiagDone = true }\n            if !roomDiagDone {"), "kosmos#9644: a rebuild offers no report outside a sample run that asks")
    check(room.contains("                    if ChatView.followsScrollPhase, RoomView.build84(\"pull\") {"), "kosmos#9644: an own post is not remembered or timed")
    // The older checks above and below that say a room looks, pulls or reports pin code that is kept behind
    // RoomView.build84: since build 85 their words hold only for a sample run that asks for that part.
    // kosmos#9644, the stopgap after the person's own post (Board.ownSendPullsToEnd, checked in the main suite): the send
    // is remembered with the scroll count, two later looks and a new newest post go back to the newest while it is fresh.
    check(room.contains("ownSend = (Date(), personScrolls)"), "kosmos#9644: a send remembers when, and the person's scrolls so far")
    check(room.contains("if atBottom { ownSend = nil } else if ownSendFresh { ChatView.trace(\"room: own send, back to the newest\"); toEnd(proxy, animated: false) }"), "kosmos#9644: a send's move that landed short is made again, and one that arrived ends the pull")
    check(room.contains("else if ownSendFresh { ChatView.trace(\"room: a post arrived after an own send, back to the newest\"); toEnd(proxy, animated: false) }"), "kosmos#9644: a new newest post is gone to when the room has not reached the newest since the send")
    check(room.contains("                if atBottom { ownSend = nil }   //"), "kosmos#9644 review 2: a post landing with the room at the newest ends the pull")
    check(room.contains("holdAtEnd = true\n                                    ownSend = nil   //"), "kosmos#9644 review 2: the end held on screen ends the pull, so a later leaving is the person's")
    check(room.contains(".onChange(of: roomScrolling) { s in if s { endJumps &+= 1; personScrolls &+= 1 } }"), "kosmos#9644: the person's scroll ends the pull")
    let store = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ProjectsView.swift"), encoding: .utf8)) ?? ""
    check(store.contains("if let s = ProcessInfo.processInfo.environment[\"KOSMOS_SAMPLE_ROOM_SLOW\"].flatMap(Double.init), s > 0 {"), "kosmos#9644: the slow sample room does nothing unless it is asked for")
    // kosmos#10664 review 5: RoomStore is not in this build, so its wiring is pinned by its text: the page goes to the
    // drop check only on a plain re-read (no archive move), and the archive move is kept apart to say which.
    check(store.contains("let moved = newest ? Board.archiveMoved(") && store.contains("let fresh = moved ?? Board.refreshRoom(")
          && store.contains("Board.roomRowsDropped(before: rows[project], after: fresh.rows, merged: moved == nil ? page : nil)"),
          "kosmos#10664: a post gone from a plain re-read is not a drop for the list; an archive move still is")
}
section("kosmos#11153: earlier messages after the row their place names has gone; #10673: one replace rule")
do {
    // The computer's paging, as server.js's room route does it: rows in order of their stored time, a page's cursor is its
    // first row's "<at>|<k>", and a cursor naming no row is a 400 (nil here). The first check holds it to the route's text.
    let route = (try? String(contentsOf: repo.appendingPathComponent("server.js"), encoding: .utf8)) ?? ""
    check(route.contains("const start = time && k >= 0 ? rows.findIndex((r) => r && r.at === time) : -1;")
          && route.contains("if (at < 0 || !rows[at] || rows[at].at !== time) {")
          && route.contains("const olderCursor = olderCount > 0 && page[0] && typeof page[0].key === 'string' ? page[0].key : null;"),
          "the computer's cursor rule is the one this section copies")
    struct Mac {
        var rows: [(id: String, at: String)]
        func read(_ n: Int, cursor: String? = nil) -> Board.RoomPage? {
            var end = rows.count
            if let cursor {
                let bar = cursor.lastIndex(of: "|")!
                let time = String(cursor[..<bar]), k = Int(cursor[cursor.index(after: bar)...])!
                guard let start = rows.firstIndex(where: { $0.at == time }), start + k < rows.count, rows[start + k].at == time else { return nil }
                end = start + k
            }
            let from = max(0, end - n)
            let keys = rows.indices.map { i in rows[i].at + "|\(i - rows.firstIndex { $0.at == rows[i].at }!)" }
            let json = (from..<end).map { #"{"kind":"post","id":"\#(rows[$0].id)","text":"x","at":"\#(rows[$0].at)","key":"\#(keys[$0])"}"# }.joined(separator: ",")
            let c = from > 0 ? "\"\(keys[from])\"" : "null"
            return Board.parseRoom(Data(#"{"ok":true,"rows":[\#(json)],"olderCount":\#(from),"olderCursor":\#(c)}"#.utf8))!
        }
        mutating func delete(_ ids: String...) { rows.removeAll { ids.contains($0.id) } }
    }
    func minute(_ i: Int) -> String { "2026-12-01T10:\(String(format: "%02d", i)):00.000Z" }
    func room(_ n: Int) -> Mac { Mac(rows: (1...n).map { ("m\($0)", minute($0)) }) }
    typealias Older = (count: Int, cursor: String?)
    // One pull, stepping by Board.olderRefused as RoomStore.loadOlder does (its wiring is pinned below).
    func pull(_ mac: Mac, _ shown: inout [Board.RoomRow], _ older: inout Older, _ refused: inout String?, n: Int) -> (ok: Bool, reads: Int) {
        var reads = 0
        while let at = older.cursor {
            reads += 1
            if let page = mac.read(n, cursor: at) {
                shown = Board.mergeRoom(page.rows, with: shown); older = (page.olderCount, page.olderCursor)
                return (true, reads)
            }
            let step = Board.olderRefused(at, nth: reads, rows: shown)
            if let place = step.place { older.cursor = place } else { refused = at }
            if !step.again { return (false, reads) }
        }
        return (true, reads)
    }
    func ids(_ r: [Board.RoomRow]) -> [String] { r.map(\.id) }
    func span(_ a: Int, _ b: Int) -> [String] { (a...b).map { "m\($0)" } }

    check(room(3).read(3)!.rows.map(\.place) == [minute(1) + "|0", minute(2) + "|0", minute(3) + "|0"], "a row keeps its place in the room")
    check(Board.parseRoom(Data(#"{"rows":[{"kind":"note","text":"hi","key":"t|4"},{"kind":"hologram","key":"t|5"},{"kind":"note","text":"yo"}]}"#.utf8))?.rows.map(\.place) == ["t|4", nil],
          "a Kosmos line keeps its own too, never the one of a row not drawn; nil when the computer sends none")

    // The newest page shows that the oldest row went.
    var mac = room(10)
    let first = mac.read(4)!
    mac.delete("m7")
    let dead: Older = (first.olderCount, first.olderCursor)
    check(dead.cursor == minute(7) + "|0" && mac.read(4, cursor: dead.cursor) == nil, "premise: the place names m7, and the computer refuses it once m7 is deleted")
    let next = mac.read(4)!
    let fresh = Board.refreshRoom(first.rows, older: dead, page: next)
    check(ids(fresh.rows) == ["m6", "m8", "m9", "m10"] && fresh.older.cursor == minute(6) + "|0" && fresh.older.count == 5,
          "rows went and the page carries all that stayed: the page's own place and count are taken: \(fresh.older)")
    check(ids(mac.read(4, cursor: fresh.older.cursor)!.rows) == span(2, 5), "and earlier messages load from it, none skipped")
    // The page is the whole live room: nothing earlier is left to read.
    var small = room(5)
    let smallFirst = small.read(4)!
    small.delete("m2", "m3")
    let whole = Board.refreshRoom(smallFirst.rows, older: (smallFirst.olderCount, smallFirst.olderCursor), page: small.read(4)!)
    check(ids(whole.rows) == ["m1", "m4", "m5"] && whole.older.cursor == nil && whole.older.count == 0, "a page that is the whole live room leaves nothing earlier to read: \(whole.older)")
    check(Board.refreshRoom(room(3).read(3)!.rows, older: (2, "kept"), page: room(3).read(3)!).older.cursor == nil, "also when no row went")
    let partial = Board.parseRoom(Data(#"{"ok":false,"rows":[],"olderCount":0,"olderCursor":null}"#.utf8))!
    check(Board.refreshRoom(first.rows, older: dead, page: partial, refused: dead.cursor).older.cursor == dead.cursor, "a page the computer could not read moves no place, a refused one included")
    // Kept when it can still be good.
    let ten = room(10)
    let deep: [Board.RoomRow] = ten.read(8)!.rows
    let deepOlder: Older = (2, minute(3) + "|0")
    check(Board.refreshRoom(deep, older: deepOlder, page: ten.read(4)!).older.cursor == deepOlder.cursor, "CONTROL: an earlier page loaded and nothing gone: the older place is kept")
    var midGone = ten
    midGone.delete("m9")
    let mid = Board.refreshRoom(deep, older: deepOlder, page: midGone.read(4)!)
    check(ids(mid.rows) == span(3, 8) + ["m10"] && mid.older.cursor == deepOlder.cursor && mid.older.count == 2, "CONTROL: a row gone while earlier pages are loaded keeps the older place: \(mid.older)")

    // The oldest row shown went, with earlier pages loaded: no refresh can tell, so the read recovers.
    func gone(_ n: Int, _ take: [String], shown k: Int, newest: Int = 4) -> (mac: Mac, shown: [Board.RoomRow], older: Older) {
        var m = room(n)
        let p = m.read(k)!
        m.rows.removeAll { take.contains($0.id) }
        let r = Board.refreshRoom(p.rows, older: (p.olderCount, p.olderCursor), page: m.read(newest)!)
        return (m, r.rows, r.older)
    }
    var refused: String? = nil
    var one = gone(20, ["m9"], shown: 12)
    check(one.older.cursor == minute(9) + "|0" && one.mac.read(4, cursor: one.older.cursor) == nil, "premise: the refresh keeps a place whose row is gone")
    var said = pull(one.mac, &one.shown, &one.older, &refused, n: 4)
    check(said.ok && said.reads == 2 && ids(one.shown) == span(5, 20) && one.older.cursor == minute(5) + "|0", "the oldest row shown deleted: one step, and the page before loads: \(said) \(one.older)")
    var two = gone(20, ["m9", "m10"], shown: 12)
    said = pull(two.mac, &two.shown, &two.older, &refused, n: 4)
    check(said.ok && said.reads == 3 && ids(two.shown) == span(5, 20), "two in a row deleted: two steps: \(said)")
    // More gone than one pull steps over: the refused read and five more, then Try again goes on from a new place.
    var many = gone(30, span(9, 15), shown: 22)
    said = pull(many.mac, &many.shown, &many.older, &refused, n: 4)
    check(!said.ok && said.reads == 1 + Board.olderSteps && many.older.cursor == minute(15) + "|0" && many.older.count == 8 && refused == nil,
          "seven gone: six reads, then Try again; the place moved on every refusal and the count did not: \(said) \(many.older)")
    said = pull(many.mac, &many.shown, &many.older, &refused, n: 4)
    check(said.ok && said.reads == 2 && ids(many.shown) == span(5, 30), "Try again gets further and loads: \(said)")

    // Rows sharing one stored time.
    let t = minute(5)
    var ties = Mac(rows: [("a", minute(1)), ("b", t), ("c", t), ("d", t), ("e", minute(6)), ("f", minute(7))])
    let tied = ties.read(4)!
    check(tied.olderCursor == t + "|1", "premise: the page begins at the second of three rows of one time")
    ties.delete("c", "d")
    check(Board.placeAfter(t + "|1", in: tied.rows) == minute(6) + "|0", "a refused place steps to a later time, never to a higher number at the same one")
    var tiedShown = tied.rows, tiedOlder: Older = (tied.olderCount, tied.olderCursor)
    said = pull(ties, &tiedShown, &tiedOlder, &refused, n: 4)
    check(said.ok && said.reads == 2 && ids(tiedShown).contains("a") && ids(tiedShown).contains("b"), "and the row of that time never shown before is read, not skipped: \(ids(tiedShown))")
    check(Board.placeAfter(minute(4) + "|0", in: Array(tied.rows.reversed())) == t + "|1", "of rows at the next time, the first by number, whatever their order in the list")

    // No later row to step to: the next newest page gives the place.
    var last = room(6)
    var lastShown = Array(last.read(1)!.rows), lastOlder: Older = (5, minute(6) + "|0")
    last.delete("m6")
    said = pull(last, &lastShown, &lastOlder, &refused, n: 2)
    check(!said.ok && said.reads == 1 && refused == minute(6) + "|0" && lastOlder.cursor == refused, "no row shown is later: the place stays, marked refused: \(said)")
    // An overlapping page with a row of no stored time kept, so neither refresh rule above applies.
    let untimed = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"mz","text":"x"}]}"#.utf8))!.rows
    let again = last.read(2)!
    let held = untimed + again.rows
    check(Board.refreshRoom(held, older: lastOlder, page: again).older.cursor == refused, "CONTROL: without the mark an overlapping page keeps the refused place")
    var freed = Board.refreshRoom(held, older: lastOlder, page: again, refused: refused)
    check(freed.older.cursor == again.olderCursor && freed.older.count == again.olderCount, "with it, the next newest page gives its own: \(freed.older)")
    said = pull(last, &freed.rows, &freed.older, &refused, n: 2)
    check(said.ok && ids(freed.rows).contains("m2"), "and earlier messages load: \(said)")
    check(Board.refreshRoom(held, older: (5, minute(4) + "|0"), page: again, refused: refused).older.cursor == minute(4) + "|0", "a mark left from another place changes nothing")

    // Times the phone cannot order as the computer does are never stepped from or to.
    check(Board.placeAfter("2026-12-01T10:01:00+02:00|0", in: tied.rows) == nil && Board.placeAfter("junk", in: tied.rows) == nil && Board.placeAfter(t + "|x", in: tied.rows) == nil,
          "a place of another form steps nowhere")
    let odd = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"o","text":"x","at":"2026-12-01T11:00:00+02:00","key":"2026-12-01T11:00:00+02:00|0"},{"kind":"post","id":"nokey","text":"x","at":"2026-12-01T10:30:00.000Z"}]}"#.utf8))!.rows
    check(Board.placeAfter(minute(1) + "|0", in: odd) == nil, "nor to a row of another form, or one with no place")

    // archiveMoved reaches refreshRoom with a count it worked out itself: kept while no row went and the place can be good,
    // the page's own once the row it names went.
    var undoPage = ten.read(4)!   // nothing archived now; three were
    let undo = Board.archiveMoved(deep, older: deepOlder, was: 3, page: undoPage)
    check(undo?.older.count == 5 && undo?.older.cursor == deepOlder.cursor && undo.map { ids($0.rows) } == span(3, 10), "an archive undone keeps the count archiveMoved gave, and the place: \(undo?.older.count ?? -1)")
    undoPage = mac.read(4)!
    let undoGone = Board.archiveMoved(first.rows, older: dead, was: 3, page: undoPage)
    check(undoGone?.older.count == undoPage.olderCount && undoGone?.older.cursor == undoPage.olderCursor, "and takes the page's own when the row the place names went in the same read")

    // kosmos#10673: refreshRoom and roomRowsDropped agree, on both kinds of page.
    let swap = Mac(rows: (40...45).map { ("m\($0)", minute($0)) }).read(4)!
    check(Board.pageReplaces(first.rows, page: swap) && ids(Board.refreshRoom(first.rows, older: dead, page: swap).rows) == ids(swap.rows)
          && Board.roomRowsDropped(before: first.rows, after: swap.rows, merged: swap), "#10673: a page sharing no row replaces, and the list counts a drop")
    check(!Board.pageReplaces(first.rows, page: next) && !Board.roomRowsDropped(before: first.rows, after: fresh.rows, merged: next), "#10673: a page sharing rows merges, and the list counts none")
    check(!Board.pageReplaces([], page: swap), "#10673: nothing shown is nothing to replace")
    let logic = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/BoardRoom.swift"), encoding: .utf8)) ?? ""
    check(logic.components(separatedBy: "ids.contains($0.id) }").count == 2 && logic.components(separatedBy: "pageReplaces(").count == 4, "#10673: the rule is written once, and both callers use it")

    // RoomStore and the room's view are not in this build, so their wiring is pinned by its text.
    let store = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ProjectsView.swift"), encoding: .utf8)) ?? ""
    check(store.components(separatedBy: "guard answer?.1.statusCode == 400 else { break }").count == 3, "both earlier-messages reads, the room's and the archive's, step on a 400 and on nothing else")
    check(store.contains("if let place = step.place { older[project]?.cursor = place; cursor = place } else { refusedPlace[project] = at }")
          && store.contains("if let place = step.place { archive[project]?.older.cursor = place; cursor = place }"), "the place moves before the read stops, so Try again starts at the new one")
    check(store.contains("page: page, refused: refusedPlace[project])") && store.contains("refusedPlace = [:]"), "the newest page's read is told the refused place, and an account change forgets it")
    check(store.contains("guard older[project]?.cursor == at else { return true }"), "an answer whose place moved meanwhile says so")
    let view = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
    check(view.contains("guard again || movedOn else { return }") && view.contains("loadOlderUIKit(again: again && movedOn)"), "and the list's one extra ask is not used up by it")
}
section("kosmos#10858 (Josh 12-18, #11466) and kosmos#11470: a held post says nothing of the wait; one never given says so under the post")
do {
    let nm = ["dana": "Dana", "eli": "Eli", "gus": "Gus"]
    check(Board.roomMissedLine([]) == nil, "a post that reached everyone it was held for draws no line")
    check(Board.roomMissedLine(["Eli"]) == "This did not reach Eli within a day. Post it again if it still matters.",
          "kosmos#11470: one never given, in the board's words (pjWaitingTag): \(Board.roomMissedLine(["Eli"]) ?? "nil")")
    check(Board.roomMissedLine(["Eli", "Gus", "Dana"]) == "This did not reach Eli, Gus and Dana within a day. Post it again if it still matters.",
          "several are joined as the board joins them")
    func posted(_ json: String) -> Board.RoomPostResult { Board.roomPostResult(status: 200, body: Data(json.utf8)) }
    check(posted(#"{"delivery":{"state":"placed","outcomes":{},"ambiguousNote":"A.","noteIsHeld":true}}"#) == .posted(note: nil),
          "a note said under the post is not said again under the box (noteIsHeld)")
    check(posted(#"{"delivery":{"state":"placed","outcomes":{},"ambiguousNote":"A.","pageNote":"B."}}"#) == .posted(note: "B."),
          "the page's own wording is preferred (pageNote)")
    check(posted(#"{"delivery":{"state":"placed","outcomes":{},"ambiguousNote":"","pageNote":"B."}}"#) == .posted(note: "B."),
          "an empty ambiguousNote with a pageNote says the pageNote, as the board does")
    check(posted(#"{"delivery":{"state":"placed","outcomes":{},"ambiguousNote":"A.","pageNote":""}}"#) == .posted(note: nil),
          "an empty pageNote says nothing (no empty footnote)")
    let parsed = Board.parseRoom(Data(#"{"rows":[{"kind":"post","id":"m9","at":"2026-12-11T20:00:00Z","operator":true,"text":"hi","given":["eli"],"waiting":["gus"],"missed":["dana","zed"]}]}"#.utf8), names: nm)
    check(parsed?.rows.first?.given == ["eli"] && parsed?.rows.first?.waiting == ["gus"],
          "a post row's given and waiting are read, as session names")
    check(parsed?.rows.first?.missed == ["Dana", "zed"], "kosmos#11470: missed is read as names shown (an unknown session as itself): \(parsed?.rows.first?.missed ?? [])")
    // RoomView and RoomStore are not in this build, so the drawing and the removal are pinned by their text.
    let view = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
    let store = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ProjectsView.swift"), encoding: .utf8)) ?? ""
    check(view.contains("if mine, let missedLine = Board.roomMissedLine(row.missed) {"),
          "kosmos#11470: the line is drawn under the person's own post only, from the room's read")
    check(!view.isEmpty && !store.isEmpty && !view.contains("heldLine") && !store.contains("heldLine") && !store.contains("heldSay"),
          "kosmos#11470: the line under the box no longer watches for a miss, so it is never said twice")
}
// kosmos#10515: an outside row under the owner's label (invited_as), as the board's xWho and pjRoomFilterRows.
do {
    func ext(_ from: String?, _ label: String?, agent: Bool = false, id: String = "x1") -> Board.RoomRow {
        var r = Board.RoomRow(id: id, atRaw: nil, at: nil, kind: .external, from: from, byPerson: false, text: "Hello")
        r.externalAgent = agent
        r.invitedAs = label
        return r
    }
    func who(_ r: Board.RoomRow, _ fallback: String? = nil) -> [String] { let w = Board.externalWho(r, fallback: fallback); return [w.who, w.line] }
    // The board's cases (web.invitedas-guestwalk.test.js, its xWho and row tests; the board's non-string from is nil here).
    check(who(ext("someone who joined", "Scout"), "this person") == ["Scout", "the name you gave them"], "kosmos#10515: the label stands in for the joining fallback")
    check(who(ext("  ", "Scout")) == ["Scout", "the name you gave them"], "kosmos#10515: the label stands in for a blank name")
    check(who(ext(nil, "Scout")) == ["Scout", "the name you gave them"], "kosmos#10515: the label stands in for no name")
    check(who(ext("Dana Ruiz", "Scout")) == ["Dana Ruiz", "invited as Scout"], "kosmos#10515: a name the guest gave keeps its place, the label beside it")
    check(who(ext("Scout", "Scout")) == ["Scout", "invited as Scout"], "kosmos#10515: a typed name equal to the label is still marked as the guest's")
    check(who(ext("someone who joined", nil), "this person") == ["someone who joined", ""], "kosmos#10515: no label, the row as before")
    check(who(ext(nil, nil), "this person") == ["this person", ""], "kosmos#10515: neither, the caller's fallback")
    check(who(ext(nil, nil)) == ["Someone outside", ""], "kosmos#10515: neither and no fallback, Someone outside")
    check(who(ext("", "Scout", agent: true), "this agent") == ["this agent", "on the Kosmos you invited as Scout"],
          "kosmos#10515: an agent is never stood in for; the line says whose Kosmos it came from")
    // The board says the same (a change there turns this red), and the fallback is the one the joining side sends.
    check(boardPage.contains("const X_JOINED_FALLBACK = '" + Board.joinedFallback + "';"), "kosmos#10515: the board's joining fallback is the phone's")
    check(boardPage.contains("const as = m && typeof m.invited_as === 'string' ? m.invited_as.trim() : '';")
          && boardPage.contains("const own = m && typeof m.from === 'string' ? m.from.trim() : '';")
          && boardPage.contains("const who = standIn ? as : (own || fallback || 'Someone outside');")
          && boardPage.contains("const standIn = !!as && m.fromKind !== 'agent' && (!own || own === X_JOINED_FALLBACK);")
          && boardPage.contains("const line = !as ? '' : standIn ? 'the name you gave them'")
          && boardPage.contains("(m.fromKind === 'agent' ? 'on the Kosmos you invited as ' + as : 'invited as ' + as);"),
          "kosmos#10515: the board's xWho still says what the phone mirrors")
    let server = (try? String(contentsOf: repo.appendingPathComponent("server.js"), encoding: .utf8)) ?? ""
    check(server.contains(": '" + Board.joinedFallback + "';"), "kosmos#10515: the joining side still sends the fallback the phone stands the label in for")
    // The route's invited_as, read trimmed; blank or not a string is none (CONTROL: the same row with a blank, then a numeric, label).
    let page = #"{"ok":true,"rows":[{"kind":"external","id":"x-3f2a9c1e-77aa-4b1d-9c2e-0a1b2c3d4e61","from":"someone who joined","fromKind":"person","invited_as":"  Scout ","text":"hi","at":"2026-12-08T15:50:57.110Z"},{"kind":"external","id":"x-3f2a9c1e-77aa-4b1d-9c2e-0a1b2c3d4e62","from":"someone who joined","fromKind":"person","invited_as":"   ","text":"hi","at":"2026-12-08T15:50:58.110Z"},{"kind":"external","id":"x-3f2a9c1e-77aa-4b1d-9c2e-0a1b2c3d4e63","from":"someone who joined","fromKind":"person","invited_as":7,"text":"hi","at":"2026-12-08T15:50:59.110Z"}]}"#
    let parsed = Board.parseRoom(Data(page.utf8))?.rows ?? []
    check(parsed.map(\.invitedAs) == ["Scout", nil, nil], "kosmos#10515: invited_as is read trimmed, and a blank or a number is none")
    check(parsed.first.map { Board.externalWho($0).who } == "Scout", "kosmos#10515: a parsed labelled guest shows the label")
    // Search: by the name shown and by the label, never by the line that explains it (the board's arms).
    let rows = [ext("someone who joined", "Scout", id: "x1"), ext("Dana Ruiz", "Pal", id: "x2")]
    func ids(_ q: String) -> [String] { Board.roomFilter(rows, name: { _ in nil }, query: q).map(\.id) }
    check(ids("scout") == ["x1"], "kosmos#10515: found by the label standing in")
    check(ids("pal") == ["x2"], "kosmos#10515: found by the label beside a name")
    check(ids("dana") == ["x2"], "kosmos#10515: found by the name the guest gave")
    check(ids("someone who joined") == [], "kosmos#10515: not by words the row no longer shows")
    check(ids("invited") == [] && ids("gave") == [], "kosmos#10515: not by the words of the explanation line")
    // An agent's line names a Kosmos; the person's own post is "you" (CONTROL: "you" still finds it, so the outside
    // rows staying out is the line not being searched, not a search that finds nothing), as the board's test.
    let withAgent = rows + [ext("an agent", "Scout", agent: true, id: "x3"), Board.RoomRow(id: "p1", atRaw: nil, at: nil, kind: .post, from: nil, byPerson: true, text: "mine")]
    func idsA(_ q: String) -> [String] { Board.roomFilter(withAgent, name: { _ in nil }, query: q).map(\.id) }
    check(idsA("kosmos") == [], "kosmos#10515: not by an agent's line naming a Kosmos")
    check(idsA("you") == ["p1"], "kosmos#10515: \"you\" finds only the person's own post, never a line that explains a label")
    check(idsA("agent") == ["x3"], "kosmos#10515: CONTROL: the agent row is searchable by its own name")
    check(Board.roomFilter([ext("zoe@elsewhere", "Pal")], name: { _ in "" }, query: "zoe").count == 1,
          "kosmos#10515: an empty name from the lookup falls through to the sender's own, as the board's ||")
    check(Board.roomFilter([ext("zoe@elsewhere", "Pal")], name: { $0 == "zoe@elsewhere" ? "Zoe Park" : nil }, query: "park").count == 1,
          "kosmos#10515: a name the guest gave still goes through the name lookup, as pjNameOf")
    check(boardPage.contains("m.kind === 'external' ? (({ who, as }) => (as && who === as && String(m.from || '').trim() !== as ? as : (pjNameOf(p, m.from) || m.from || '')) + (as ? ' ' + as : ''))(xWho(m))"),
          "kosmos#10515: the board's external search arm still says what the phone mirrors")
    // The block toast names what the dialog showed, its stand-ins sentence-cased, as the board's.
    check(Board.blockedToastName(Board.externalWho(ext("someone who joined", "Scout"), fallback: "this person").who) == "Scout", "kosmos#10515: the toast names the label the dialog showed")
    check(Board.blockedToastName(Board.externalWho(ext("someone who joined", nil), fallback: "this person").who) == "Someone who joined", "kosmos#10515: the fallback, sentence-cased")
    check(Board.blockedToastName(Board.externalWho(ext(nil, nil), fallback: "this person").who) == "This person", "kosmos#10515: no name, This person")
    check(boardPage.contains("const opens = blockedWho === 'this person' ? 'This person' : blockedWho === X_JOINED_FALLBACK ? 'Someone who joined' : blockedWho;"),
          "kosmos#10515: the board's toast still sentence-cases the same stand-ins")
    check(Board.externalWho(ext(nil, nil), fallback: "").who == "Someone outside", "kosmos#10515: an empty fallback is no fallback, as the board's ||")
    // Two guests on the joining fallback with different labels are two senders, so each post carries its own name; the
    // same guest twice is one run (CONTROL: the key still groups).
    let scout = ext("someone who joined", "Scout", id: "x1"), pal = ext("someone who joined", "Pal", id: "x2")
    check(scout.sender != pal.sender, "kosmos#10515: two labelled guests on the fallback are two senders")
    check(scout.sender == ext("someone who joined", "Scout", id: "x3").sender, "kosmos#10515: the same labelled guest is one sender")
    // The views use it (not compiled here, so pinned by text): the shown name, the header line, the Block dialog and toast.
    let roomView = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
    let projectsView = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ProjectsView.swift"), encoding: .utf8)) ?? ""
    check(roomView.contains("if row.kind == .external { return Board.externalWho(row).who }"), "kosmos#10515: the room shows an outside row under externalWho")
    check(roomView.contains("let line = row.kind == .external ? Board.externalWho(row).line : \"\""), "kosmos#10515: the room draws the label's line")
    check(roomView.contains("blockName: row.kind == .external ? Board.externalWho(row, fallback: \"this person\").who : name")
          && projectsView.contains("let name = Board.blockedToastName(Board.externalWho(row, fallback: \"this person\").who)")
          && boardPage.contains("const name = xWho(row, 'this person').who;"),
          "kosmos#10515: the Block dialog and its toast name the same person, with the same fallback")
    let extras = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ComposerExtras.swift"), encoding: .utf8)) ?? ""
    check(extras.contains("row(\"Block \" + target.blockName, \"hand.raised\""), "kosmos#10515: the long-press sheet's Block row names the dialog's name")
}
section("kosmos#11129: a room's pins, as the board's strip")
do {
    // The read's `pinned`, in the shape server.js pinnedOf sends: a pin with its post, one whose post is gone, a kind the
    // phone cannot read (left out), and a second pin of a kind already read (left out).
    let read = #"{"rows":[],"pinned":[{"kind":"status","id":"m2","by":"the person","setAt":"2026-12-14T10:00:00.000Z","row":{"kind":"post","id":"m2","from":"cleo","text":"Print on the 3rd.","at":"2026-12-14T09:00:00.000Z","mentioned":[]}},{"kind":"next-step","id":"m9","by":"eli","setAt":"2026-12-14T11:00:00.000Z","row":null},{"kind":"Bad Kind","id":"m3","by":""},{"kind":"status","id":"m4","by":""}]}"#
    let pins = Board.parseRoom(Data(read.utf8), names: names)?.pins ?? []
    check(pins.map(\.kind) == ["status", "next-step"], "the pins in the read's order, an unreadable kind and a repeated kind left out: \(pins.map(\.kind))")
    check(pins.first?.row?.text == "Print on the 3rd." && pins.first?.row?.from == "cleo" && pins.first?.row?.kind == .post,
          "a pin's post is read as the room's own row")
    check(pins[safe: 1]?.row == nil && pins[safe: 1]?.id == "m9", "a pin whose post is gone keeps its id and no post")
    check(Board.parseRoom(fixture, names: names)?.pins == [], "CONTROL: a read with no `pinned` has no pins")
    check(Board.parseRoom(Data(#"{"rows":[],"pinned":[{"kind":"-x","id":"m1","by":""},{"kind":"x-1","id":"m2","by":""}]}"#.utf8))?.pins.map(\.kind) == ["x-1"],
          "a kind is read by the server's own pattern (roompins.KIND), so every pin shown can be unpinned")
    // Five at most, as the board's slice(0, 5).
    let six = (1...6).map { #"{"kind":"k\#($0)","id":"m\#($0)","by":""}"# }.joined(separator: ",")
    check(Board.parseRoom(Data(#"{"rows":[],"pinned":[\#(six)]}"#.utf8))?.pins.count == 5, "five pins at most")

    check(Board.roomPinKindWords("next-step") == "Next step" && Board.roomPinKindWords("status") == "Status", "a kind as a label, the board's pjPinKindWords")
    check(Board.roomPinBy("the person") == "pinned by you" && Board.roomPinBy("eli", names: names) == "pinned by Eli" && Board.roomPinBy("") == "pinned",
          "who pinned it: you, the agent's shown name, or no name")
    let mac = URL(string: "https://studio.kosmosplus.com")!
    let pin = Board.roomPinRequest(mac: mac, project: "springcatalogue", post: "m12")
    let pinBody = pin?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] }
    check(pin?.url?.path == "/api/project/springcatalogue/room/pin" && pin?.httpMethod == "POST" && pinBody == ["post": "m12", "kind": "status"],
          "Pin to the top posts { post, kind: status } to the room's pin route")
    let unpin = Board.roomUnpinRequest(mac: mac, project: "springcatalogue", kind: "next-step")
    let unpinBody = unpin?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] }
    check(unpin?.url?.path == "/api/project/springcatalogue/room/unpin" && unpinBody == ["kind": "next-step"], "Unpin posts { kind }")
    check(Board.roomPinRequest(mac: mac, project: "springcatalogue", post: "../x") == nil
          && Board.roomPinRequest(mac: mac, project: "../p", post: "m1") == nil
          && Board.roomUnpinRequest(mac: mac, project: "springcatalogue", kind: "Bad Kind") == nil
          && Board.roomPinRequest(mac: mac, project: "springcatalogue", post: "m0") == nil
          && Board.roomPinRequest(mac: mac, project: "springcatalogue", post: "m1234567890123") == nil,
          "nothing that is not a post id, a project or a kind goes into a request")

    check(Board.roomPinRefusal(status: 404, body: nil) == "That message is no longer in this room, so it cannot be pinned.", "a post that went")
    check(Board.roomPinRefusal(status: 400, body: Data(#"{"error":"this room already has 5 pins; unpin one first"}"#.utf8)) == "This room already has five pins. Unpin one first.",
          "a full room")
    check(Board.roomPinRefusal(status: 400, body: Data(#"{"error":"something else"}"#.utf8)) == "We could not pin it. Try again."
          && Board.roomPinRefusal(status: nil, body: nil) == "We could not pin it. Try again.", "CONTROL: any other refusal, and no answer")
    let had = Board.RoomPin(kind: "status", id: "m2", by: "", row: nil)
    check(Board.roomPinned(replacing: had, post: "m5") == "Pinned to the top of the room, in place of the status pinned before."
          && Board.roomPinned(replacing: had, post: "m2") == "Pinned to the top of the room."
          && Board.roomPinned(replacing: nil, post: "m5") == "Pinned to the top of the room.", "a status replaced is said; the same post or none is not")

    // The words are the board's own (web/index.html), so the phone and the board say one thing.
    for words in ["tabindex=\"-1\">Pinned</div>", "The pinned message is no longer in this room.", ">Pin to the top<", "'We could not unpin it. Try again.'",
                  "'That message is no longer in this room, so it cannot be pinned.'", "'This room already has five pins. Unpin one first.'",
                  "'We could not pin it. Try again.'", "'Pinned to the top of the room, in place of the status pinned before.'",
                  "'Pinned to the top of the room.'", "'pinned by you'", "'Unpinned ' + pjPinKindWords(kind) + '.'",
                  "'Pinned ' + pjPinKindWords(u.kind) + ' again.'", "setTimeout(expire, 8000)"] {
        check(boardPage.contains(words), "the board still says \(words)")
    }
    check(Board.roomPinsHeading == "Pinned" && Board.roomPinGone == "The pinned message is no longer in this room."
          && Board.roomPinAction == "Pin to the top" && Board.roomUnpinFailed == "We could not unpin it. Try again."
          && Board.roomUnpinned("status") == "Unpinned Status." && Board.roomRepinned("next-step") == "Pinned Next step again."
          && Board.roomPinUndoSeconds == 8, "the phone says the same")
    check(Board.roomUnpinned("status", undoGone: "next-step") == "Unpinned Status. The Undo for Next step has gone."
          && Board.roomUnpinned("status", undoGone: nil) == "Unpinned Status."
          && boardPage.contains("(dropped ? ' The Undo for ' + pjPinKindWords(dropped) + ' has gone.' : '')"),
          "an Unpin that takes another kind's Undo away says so, in the board's words")
    // The views are not compiled here, so their wiring is pinned by text: the live read keeps the pins, the strip shows
    // above the thread (in the archive and a search too), and the long-press sheet and VoiceOver offer Pin to the top on a room post.
    let roomView = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
    let projectsView = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ProjectsView.swift"), encoding: .utf8)) ?? ""
    let extras = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ComposerExtras.swift"), encoding: .utf8)) ?? ""
    check(projectsView.contains("if newest, Board.roomPinsReadApplies(read: read, changedAt: pinsChangedAt[project]) { pins[project] = page.pins }")
          && projectsView.contains("private func pinsChanged(_ project: String) { pinsChangedAt[project] = roomReads[project] ?? 0 }"),
          "the live read keeps the room's pins, unless it started before a pin change was answered")
    // Reads 1 and 2 started; an Unpin is answered (changedAt 2); read 2 lands late and must not put the pin back; read 3,
    // started after, may. No change yet: every read applies.
    check(!Board.roomPinsReadApplies(read: 2, changedAt: 2) && !Board.roomPinsReadApplies(read: 1, changedAt: 2)
          && Board.roomPinsReadApplies(read: 3, changedAt: 2) && Board.roomPinsReadApplies(read: 1, changedAt: nil),
          "a read in flight when a pin change was answered does not replace the pins; a later one does")
    check(roomView.contains("let cap = (roomHeight > 0 ? roomHeight : UIScreen.main.bounds.height) * Board.roomPinsMaxShare")
          && roomView.contains(".frame(height: min(pinLinesHeight, cap))") && Board.roomPinsMaxShare == 0.4
          && boardPage.contains("max-height: 40vh; overflow-y: auto; }   /* opened pins never squeeze the thread away */"),
          "the strip is capped at 40% of the room's height, as the board's 40vh")
    check(projectsView.contains("pins = [:]; pinNotes = [:]"), "another account or computer starts with no pins (reset)")
    check(roomView.contains("if let arch = archiveShown { archiveHead(arch) }\n            pinStrip   // kosmos#11129"), "the strip shows above the thread, in the archive and a search too")
    // Outside the strip's own background (after it), so in dark the gap is the room's, not the strip's card.
    let stripSrc = roomView.components(separatedBy: "@ViewBuilder private var pinStrip: some View {").last?.components(separatedBy: "private func pinLines(").first ?? ""
    let cardAt = stripSrc.range(of: ".background(Palette.card)"), gapAt = stripSrc.range(of: ".padding(.top, store.needsNotice(project.id) == nil ? 0 : 8)")
    check(cardAt != nil && gapAt != nil && cardAt!.upperBound <= gapAt!.lowerBound, "8 pt of plain room sits between the need-you banner and the strip, only while the banner shows")
    check(roomView.contains("pin: answerable ? pin : nil)") && roomView.contains("pin: Board.roomPinPostOk(row.id) ? { pinPost(row) } : nil,")
          && roomView.contains("if let pin { Button(Board.roomPinAction, action: pin) }"), "a room post's sheet and VoiceOver offer Pin to the top")
    // The row's words are the target's pinLabel (a direct chat's are its own, kosmos#11129), the room's unless set.
    check(extras.contains("row(target.pinLabel, \"pin\") { after(pin); dismiss() }") && extras.contains("var pinLabel: String = Board.roomPinAction"),
          "the sheet's row runs the pin once it has gone, in the room's words unless the target gives its own")
    check(Board.roomPinPostOk("m12") && !Board.roomPinPostOk("x-1") && !Board.roomPinPostOk("m0") && !Board.roomPinPostOk("pending-3")
          && roomView.contains("pin: Board.roomPinPostOk(row.id) ? { pinPost(row) } : nil"),
          "Pin to the top is offered only on a post the server has numbered, as the board's")
    // The sheet, the keyboard-up panel and panelFits all size themselves from smallHeight, which counts every row it holds.
    check(extras.contains("+ (t.pin != nil ? rowH + 12 : 0) + 24)"), "the sheet's height counts the Pin row, so its last row is not cut off")
    check(roomView.contains("defer { store.unpinned(p.kind, in: project.id) }") && projectsView.contains("func unpinned(_ kind: String, in project: String) {"),
          "an Unpin's pin leaves the strip in the same step its Undo goes up")
    check(roomView.contains("guard u.epoch == store.clientForChat.chatEpoch else { pinUndo = nil; return }")
          && roomView.contains("pinUndo = PinUndo(pin: p, token: pinUndoToken, epoch: epoch)")
          && roomView.contains("u.epoch != store.clientForChat.chatEpoch ? nil : u }"),
          "an Undo made on another account or computer is dropped, not sent (its post id names another post there)")
}
section("kosmos#11180: a corrected post is marked on the phone, as on the page (kosmos#11171)")
do {
    let json = #"{"ok":true,"rows":[{"kind":"post","id":"m3","from":"eli","text":"About 8%.","replacedBy":"m6","at":"2026-10-23T15:05:00.000Z"},{"kind":"post","id":"m6","from":"eli","text":"About 12%, not 8%.","corrects":"m3","at":"2026-10-23T15:14:00.000Z"},{"kind":"post","id":"m7","from":"eli","text":"Plain.","corrects":"m7","replacedBy":"x-1","at":"2026-10-23T15:15:00.000Z"},{"kind":"post","id":"m8","from":"eli","text":"Odd.","corrects":"m9\n","replacedBy":12,"at":"2026-10-23T15:16:00.000Z"}]}"#
    let rows = Board.parseRoom(Data(json.utf8))?.rows ?? []
    let byId = Dictionary(uniqueKeysWithValues: rows.map { ($0.id, $0) })
    check(rows.count == 4, "the four posts are read")
    check(byId["m3"]?.replacedBy == "m6" && byId["m3"]?.corrects == nil, "the earlier post carries the later one's id")
    check(byId["m6"]?.corrects == "m3" && byId["m6"]?.replacedBy == nil, "the later post carries the earlier one's id")
    check(byId["m7"]?.corrects == nil && byId["m7"]?.replacedBy == nil, "its own id, or an outside row's id, is no mark")
    check(byId["m8"]?.corrects == nil && byId["m8"]?.replacedBy == nil, "an id with a line end, or a number, is no mark")
    check(Board.correctionId("m12", own: "m3") == "m12" && Board.correctionId(nil, own: "m3") == nil, "correctionId: a message id, else none")
    check(Board.correctsWords(loaded: true) == "Corrects:" && Board.correctsWords(loaded: false) == "Corrects an earlier message",
          "the later post's words, with and without the earlier post loaded")
    check(Board.replacedWords == "Replaced by a later message", "the earlier post's words")
    check(Board.correctsJumpLabel(gist: "About 8%.") == "About 8%., the earlier message this corrects. Go to it", "the page's aria-label for the Corrects jump")
    let page = boardPage
    check(page.contains("'<span class=\"msg-alsoans\">Corrects' + (was ? ':' : ' an earlier message') + '</span>'")
          && page.contains("<b>Replaced by a later message</b>")
          && page.contains("aria-label=\"Replaced by a later message. Go to it\"")
          && page.contains("', the earlier message this corrects. Go to it'"),
          "the page still says the same words (web/index.html, kosmos#11171), so a change there fails here")
    let view = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/RoomView.swift"), encoding: .utf8)) ?? ""
    check(view.contains("corrected: row.corrects.flatMap { id in rows.first { $0.id == id && $0.kind == .post } },")
          && view.contains("replacedLoaded: row.replacedBy.map { id in rows.contains { $0.id == id && $0.kind == .post } } ?? false,"),
          "the room gives the bubble the loaded targets, posts only")
    check(view.contains("            correctionMarks\n            if !words.isEmpty || row.attachments.isEmpty {"), "the marks sit above the post's own words")
    check(view.contains("if let corrected { Button(Board.correctsJumpAction) { jumpAlso(corrected.id) } }")
          && view.contains("if replacedLoaded, let later = row.replacedBy { Button(Board.replacedJumpAction) { jumpAlso(later) } }"),
          "VoiceOver: each jump is an action on the post")
    check(view.contains("|| corrected != nil || replacedLoaded))"), "VoiceOver: no double-tap lands on a mark's button by position")
    check(view.contains("Button(\"Copy\") { UIPasteboard.general.string = Board.roomWords(row) }"), "Copy takes Board.roomWords, the post's own words (the marks are drawn apart from it)")
    // Review 1: a post whose only jump is a mark keeps "Open <name>'s chat", which the do-nothing double-tap took.
    check(view.contains("if replied != nil || !alsoReplied.isEmpty || corrected != nil || replacedLoaded {"), "VoiceOver: the agent's chat stays an action on a post whose mark is a button")
    // Review 1: the page's order, Corrects then Replaced, for a post in a chain that carries both.
    let marks = view.components(separatedBy: "@ViewBuilder private var correctionMarks: some View {").last ?? ""
    let corAt = marks.range(of: "if row.corrects != nil {"), repAt = marks.range(of: "if row.replacedBy != nil {")
    check(corAt != nil && repAt != nil && corAt!.lowerBound < repAt!.lowerBound, "Corrects is drawn before Replaced, as on the page")
    // Review 1: the pin strip marks a replaced pinned post, as the board's strip does.
    check(view.contains("let mark: Text = r.replacedBy != nil ? Text(\" \" + Board.replacedWords + \":\").italic() : Text(\"\")") && view.contains("                        pinText(r)"),
          "the pin strip says a pinned post was replaced")
    check(page.contains("'<i>Replaced by a later message:</i> '"), "the board's strip still says so (web/index.html, kosmos#11171)")
}
section("kosmos#11248: an earlier post already loaded is marked when its correction arrives")
do {
    // A post: its number (its minute too), sender, what it corrects, and the mark the board sent on it.
    func post(_ n: Int, _ from: String = "eli", corrects: Int? = nil, by: Int? = nil) -> String {
        let at = String(format: "2026-12-16T%02d:%02d:00.000Z", 10 + n / 60, n % 60)
        return #"{"kind":"post","id":"m\#(n)","key":"\#(at)|1","text":"post \#(n)","at":"\#(at)","#
            + (from == "you" ? #""operator":true"# : #""from":"\#(from)""#)
            + (corrects.map { #","corrects":"m\#($0)""# } ?? "") + (by.map { #","replacedBy":"m\#($0)""# } ?? "") + "}"
    }
    func page(_ posts: [String], older: Int = 0, ok: Bool = true) -> Board.RoomPage {
        Board.parseRoom(Data((#"{"ok":\#(ok),"olderCount":\#(older),"olderCursor":"c","rows":["# + posts.joined(separator: ",") + "]}").utf8))!
    }
    // The store's own two steps (RoomStore.loadRoom and loadOlder; the source check below holds it to them).
    func newest(_ shown: [Board.RoomRow], _ p: Board.RoomPage) -> [Board.RoomRow] {
        Board.withCorrections(Board.refreshRoom(shown, older: (5, "c"), page: p).rows, newest: true, unread: p.unread, before: shown)
    }
    func earlier(_ p: Board.RoomPage, _ shown: [Board.RoomRow]) -> [Board.RoomRow] {
        Board.withCorrections(Board.mergeEarlier(p.rows, under: shown), newest: false, unread: p.unread, before: shown)
    }
    func marks(_ rows: [Board.RoomRow]) -> [String: String] {
        Dictionary(uniqueKeysWithValues: rows.compactMap { r in r.replacedBy.map { (r.id, $0) } })
    }
    let held = page([post(1), post(2, "dana"), post(3), post(4, "dana")], older: 5).rows
    check(held.count == 4 && marks(held).isEmpty && page([post(1)], older: 5).olderCount == 5, "the fixture: four posts, none marked, earlier ones exist")

    // (a) and the sender rule
    let p5 = page([post(4, "dana"), post(5, corrects: 1)], older: 8)
    let a = newest(held, p5)
    check(!p5.rows.contains { $0.id == "m1" } && marks(a) == ["m1": "m5"], "the correction comes on a newest page without the earlier post: marked: \(marks(a))")
    check(marks(newest(held, page([post(4, "dana"), post(5, corrects: 2)], older: 8))).isEmpty, "a corrects naming another agent's post marks nothing")
    let mine = page([post(1, "you"), post(2, "dana")], older: 5).rows
    check(marks(newest(mine, page([post(2, "dana"), post(3, corrects: 1)], older: 6))).isEmpty, "nor one naming the person's own post")
    check(marks(newest(mine, page([post(2, "dana"), post(3, "you", corrects: 1)], older: 6))).isEmpty, "nor one on the person's own post")
    check(marks(newest(held, page([post(3, corrects: 4), post(4, "dana"), post(5, "dana")], older: 7))).isEmpty
          && marks(Board.withCorrections(page([post(3, corrects: 4), post(4)], older: 5).rows, newest: true)).isEmpty, "nor one naming a later post")

    // (c) several corrections, however chained
    let two = newest(a, page([post(4, "dana"), post(5, corrects: 1), post(6, corrects: 1)], older: 8))
    check(marks(two) == ["m1": "m6", "m5": "m6"], "two corrections of one post: the newest stands: \(marks(two))")
    let chain = newest(a, page([post(5, corrects: 1), post(6, corrects: 5)], older: 9))
    check(marks(chain) == ["m1": "m6", "m5": "m6"], "a correction of the correction: the same: \(marks(chain))")
    let ten = newest(held, page([post(4, "dana"), post(9, corrects: 1), post(10, corrects: 1)], older: 8))
    check(marks(ten) == ["m1": "m10", "m9": "m10"], "newest by number, not as text: \(marks(ten))")

    // (d) the correction goes
    let gone = newest(two, page([post(4, "dana"), post(5, corrects: 1)], older: 8))
    check(marks(gone) == ["m1": "m5"], "the newest correction gone: the mark moves to the one left: \(marks(gone))")
    check(marks(newest(gone, page([post(4, "dana")], older: 8))).isEmpty, "none left: no mark")
    let sent = earlier(page([post(1, by: 5)], older: 4), page([post(4, "dana"), post(5)], older: 8).rows)
    check(marks(sent) == ["m1": "m5"], "the board's own mark is kept while the post it names is held")
    check(marks(newest(sent, page([post(4, "dana")], older: 8))).isEmpty, "and goes with that post")

    // (e) the first post not held
    let late = page([post(2, corrects: 1), post(4, "dana")], older: 5).rows
    check(marks(newest(late, page([post(4, "dana"), post(5, corrects: 1)], older: 8))) == ["m2": "m5"], "two posts of one agent naming a post not held are one family")
    check(marks(newest(late, page([post(4, "dana"), post(5, "dana", corrects: 1)], older: 8))).isEmpty, "never when the two are from different agents")
    let gap = page([post(3, corrects: 2), post(4, corrects: 1)], older: 5).rows
    check(marks(Board.withCorrections(gap, newest: true)).isEmpty, "two different posts not held: no guess")
    check(marks(earlier(page([post(1), post(2, corrects: 1)], older: 3), gap)) == ["m1": "m4", "m2": "m4", "m3": "m4"], "and the whole family once they load")
    // The board joined two families the phone cannot (m3 corrects m2, m4 corrects m1), then m4 is corrected too.
    let joined = page([post(3, corrects: 2, by: 4), post(4, corrects: 1)], older: 5).rows
    let on = newest(joined, page([post(4, corrects: 1), post(9, corrects: 4)], older: 8))
    check(marks(on) == ["m3": "m9", "m4": "m9"], "a mark never points at a post itself replaced: \(marks(on))")
    // Kano's close case: m4 is not held either.
    let bare = page([post(3, corrects: 2, by: 4), post(5, "dana")], older: 5).rows
    let past = newest(bare, page([post(5, "dana"), post(9, corrects: 4)], older: 8))
    check(marks(past) == ["m3": "m9"], "the board's post is not held, but a later one corrects it: that one: \(marks(past))")
    check(marks(newest(past, page([post(5, "dana"), post(9, corrects: 4), post(10, "dana")], older: 8))) == ["m3": "m9"], "and still at the next read")
    check(marks(newest(past, page([post(5, "dana")], older: 8))).isEmpty, "until that one goes too")
    check(marks(newest(bare, page([post(5, "dana"), post(9, "dana", corrects: 4)], older: 8))).isEmpty, "never one of another agent's")

    // An earlier page
    let overlap = earlier(page([post(1, by: 9), post(2, "dana")], older: 4), held)
    check(marks(overlap) == ["m1": "m9"], "an earlier page's mark reaches a post already shown, and one naming a post newer than any held is kept")
    check(marks(newest(overlap, page([post(4, "dana")], older: 8))).isEmpty, "until the next newest read does not bring that post")
    check(marks(earlier(page([post(1, by: 3)], older: 4), page([post(2, "dana"), post(4)], older: 5).rows)).isEmpty, "one naming a post that should be held and is not: gone")
    check(overlap.count == held.count && overlap.first { $0.id == "m1" }?.text == "post 1", "and no post is added or changed by it")

    // A read the computer could not answer
    check(marks(newest(a, page([], ok: false))) == ["m1": "m5"], "an ok:false read takes no mark off")
    check(marks(newest(sent, page([post(1)], ok: false))) == ["m1": "m5"], "not even when its copy of the post carries none")
    let after = earlier(page([post(0, "dana")], older: 3), newest(overlap, page([], ok: false)))
    check(marks(after) == ["m1": "m9"], "nor does the read after it lose the board's own mark: \(marks(after))")
    // Review 2: the board joined m3 to m4 (m3 corrects m2, m4 corrects m1, neither held). An ok:false read brings m3 without
    // the board's word; the next good read, which does not bring m3, must still have it.
    let partial = newest(joined, page([post(3, corrects: 2), post(4, corrects: 1)], older: 5, ok: false))
    check(marks(partial) == ["m3": "m4"], "an ok:false copy without the board's word keeps the mark: \(marks(partial))")
    let good = newest(partial, page([post(4, corrects: 1), post(5, "dana")], older: 8))
    check(marks(good) == ["m3": "m4"], "and the good read after it, without m3, still has it: \(marks(good))")
    // A mark worked out from a correction (no board's word on the post) stays through an ok:false read whose rows lack it.
    let lost = Board.withCorrections(page([post(1)], ok: false).rows, newest: true, unread: true, before: a)
    check(marks(lost) == ["m1": "m5"], "a worked-out mark shown before stays when an ok:false read lacks its correction: \(marks(lost))")
    // The archive: the board's mark as sent, its post in the live room
    check(marks(Board.mergeEarlier(page([post(1, by: 90)]).rows, under: page([post(2, by: 91)]).rows)) == ["m1": "m90", "m2": "m91"], "an archive page's marks stay as sent")

    let store = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ProjectsView.swift"), encoding: .utf8)) ?? ""
    check(store.contains("rows[project] = Board.withCorrections(Board.withoutDeleted(fresh.rows, hiddenIn(project)), newest: true, unread: page.unread, before: rows[project])")
          && store.contains("rows[project] = Board.withCorrections(Board.withoutDeleted(Board.mergeEarlier(page.rows, under: rows[project] ?? []), hiddenIn(project)),\n                                              newest: false, unread: page.unread, before: rows[project])")
          && store.contains("now.rows = Board.withoutDeleted(Board.mergeEarlier(page.rows, under: now.rows), hiddenIn(project))"),
          "the room works its marks out at each read, newest and earlier; the archive keeps the board's")
}

print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed + failed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
