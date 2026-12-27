import SwiftUI
import UIKit

// kosmos#7032 (slice 9 of #6838): the native Projects tab and a project's room, built to Mona Lisa's slice 9 spec
// (#6838, 24 Oct). The list is the board's Roadmap shape (sub-projects under their parent); the room reuses the chat's
// bubbles with a sender on every row. Members, files, tasks and settings stay on the board's project page, one tap away.

// What the Projects tab and a room read, through the client's own session (BoardClient.throughMac).
@MainActor
final class RoomStore: ObservableObject {
    enum ListState: Equatable { case reaching, shown, failed }
    @Published private(set) var list: Board.ProjectList?
    @Published private(set) var listState: ListState = .reaching
    @Published private(set) var rows: [String: [Board.RoomRow]] = [:]
    @Published private(set) var older: [String: (count: Int, cursor: String?)] = [:]
    // kosmos#9644 slice 2: bumped when a read takes away rows the room had loaded (Board.roomRowsDropped); the new list's dropped.
    @Published private(set) var dropped: [String: Int] = [:]
    @Published private(set) var roomFailed: Set<String> = []
    // kosmos#7096: rooms whose last read said it could not read all of it (ok false): a search there cannot say nothing
    // matches (the board's paint holds the sentence back on body.ok === false).
    @Published private(set) var roomPartial: Set<String> = []
    // kosmos#7080: when each agent's latest post reached each room (as this phone learned it), for the working line's
    // "spoke after the status was read" rule (the board's ROOM_SPOKE_AT).
    @Published private(set) var spokeAt: [String: [String: Date]] = [:]
    // The rooms that have had one real newest-page read: only then are the rows a baseline for who spoke since (review 2:
    // a first read an older computer could not answer, ok:false at 200, left an empty room, and the next read stamped
    // everyone in it; a current computer's 503 never reaches the stamping at all). Only
    // ever added to, as the board's ROOM_SPOKE_SEEDED (review 3: a later unreadable read leaves the rows as they were,
    // so they stay a baseline; dropping it would leave the next reply unstamped, under its own "is working").
    private var spokeBaseline: Set<String> = []
    // The agents whose post reached this room after `statusAt` (the status read the line is drawn from).
    func spokeSince(_ statusAt: Date?, in project: String) -> Set<String> {
        Board.spokeSince(spokeAt[project] ?? [:], statusAt: statusAt)
    }

    // kosmos#7072: the rooms held at their last newest-page read, with when each should lift (nil: it did not say).
    @Published private(set) var held: [String: Date?] = [:]
    // Each room's newest-page reads in the order they started, and the read count when a reopen landed: a read started
    // before the reopen never writes the hold back (review 1: an older poll landing late brought the notice back).
    private var roomReads: [String: Int] = [:]
    // kosmos#7365 slice 3c review 6: the newest live read applied, by project.
    private var roomLanded: [String: Int] = [:]
    // kosmos#11153: the earlier-messages place the computer refused with no later row shown to step to, by project. The
    // newest page's next read takes its own place instead (Board.refreshRoom); it matters only while it is the place kept.
    private var refusedPlace: [String: String] = [:]
    private var reopenedAt: [String: Int] = [:]
    @Published private(set) var loadingOlder: Set<String> = []
    // Rooms whose last older-page read failed: the top of the room offers it again rather than spinning.
    @Published private(set) var olderFailed: Set<String> = []
    // kosmos#7365 slice 3c: how many of each room's messages are archived, from its latest live read.
    @Published private(set) var archivedCount: [String: Int] = [:]
    // kosmos#11129: each room's pins (kosmos#11035), from its latest live read, oldest set first.
    @Published private(set) var pins: [String: [Board.RoomPin]] = [:]
    // The archive view, by project, its own state as the board's PJ_ARCH: its rows (newest at the bottom), its earlier
    // pages' cursor and count, whether its first page is on its way, and whether an earlier page failed. While a room
    // shows its archive, the live reads go on (the working line, the unread counts) and the live rows stay as they were.
    struct ArchiveView: Equatable {
        var rows: [Board.RoomRow] = []
        var older: (count: Int, cursor: String?) = (0, nil)
        var opening = true
        var loading = false
        var olderFailed = false
        // Review 1: the archive read's own count, which the header says (the board's PJ_ARCH.count), so a live poll
        // cannot put a new count over the old rows.
        var count = 0
        static func == (l: ArchiveView, r: ArchiveView) -> Bool {
            l.rows == r.rows && l.older.count == r.older.count && l.older.cursor == r.older.cursor && l.opening == r.opening
                && l.loading == r.loading && l.olderFailed == r.olderFailed && l.count == r.count
        }
    }
    @Published private(set) var archive: [String: ArchiveView] = [:]
    // Said once when opening the archive did not work (the board's toast): the room shows it for a few seconds and
    // clears it (review 1), and the next open clears it too.
    @Published var archiveNote: [String: String] = [:]
    // Review 2: each note's number, so a timer clears only the note it was started for.
    @Published private(set) var archiveNoteId: [String: Int] = [:]
    // Review 2 and 3: the count a refresh last failed to read and when, so a failing read is asked again every 30 s, not
    // on every poll and not never (the board's next poll catches a failed re-read).
    private var archiveRefreshFailed: [String: (count: Int, at: Date)] = [:]
    static let archiveRetry: TimeInterval = 30
    // A post in the air or one that did not go, by project: its words, the line under it once answered, and the ids of
    // the person's posts already in the room when Post was pressed (so an earlier post with the same words never
    // settles it).
    struct Pending: Equatable, Identifiable {
        let id: String; let text: String; var line: String?; var before: Set<String> = []
        // The newest row's time when Post was pressed: only a row after it can be this post.
        var after: Date? = nil
        // kosmos#7093: the files it carries, off the box's chips while it is in the air; and whether the computer kept
        // it (it may stay while the room cannot be re-read, but its files no longer count toward the ten: review 3).
        var files: [Board.Attached] = []
        var kept = false
    }
    @Published private(set) var pending: [String: [Pending]] = [:]
    // kosmos#11470: a post held for an agent and never given says so under the post itself (Board.roomMissedLine), on every
    // read of the room, so the line under the box no longer watches for it.
    @Published private(set) var notes: [String: String] = [:]
    // Words a post that did not go hands back to the box, by project, kept here (the board's PJ_ROOM_DRAFTS) so they
    // survive leaving the room before the answer comes; the room takes them when its box is empty.
    // kosmos#8246: `refused` when the computer said no; a post not confirmed (it may have gone) is not.
    struct Returned: Equatable { let text: String; let replyTo: Board.RoomRow?; let pendingId: String; var refused = false }
    @Published private(set) var returned: [String: Returned] = [:]
    // The words of a not-confirmed post the room now shows as kept: a box still holding exactly them is cleared, so
    // the same post is not sent twice (the board's pend.onKept).
    @Published private(set) var kept: [String: String] = [:]
    // The room's unsent box, by project (the board's PJ_ROOM_DRAFTS): what was typed, the reply and its @name, kept when
    // the person leaves the room or another room replaces it. Not published: the room writes it as the box changes.
    struct Draft { var text = ""; var replyTo: Board.RoomRow?; var mention: String? }
    var drafts: [String: Draft] = [:]
    // kosmos#7137: the own-compare read by project (whether this computer has a code and waits to be let in), for the
    // line above a shared room. Never the code itself.
    @Published private(set) var ownCompare: [String: Board.OwnCompareKept] = [:]
    private var ownSeq: [String: Int] = [:]
    private var ownAsk: [String: Board.OwnAsk] = [:]
    static let ownEvery: TimeInterval = 10
    static let pageSize = 50
    #if DEBUG
    // kosmos#7365 slice 3c: the sample room's archive (KOSMOS_SAMPLE_ARCHIVE=1), a Debug build only.
    static let sampleArchive = #"{"rows":[{"kind":"post","id":"a1","text":"Kickoff: the spring catalogue goes to print on 3 March.","from":null,"at":"2026-08-20T15:00:00.000Z"},{"kind":"post","id":"a2","text":"Noted. I will draft the page plan this week.","from":"cleo","at":"2026-08-20T15:04:00.000Z"},{"kind":"post","id":"a3","text":"The page plan is in the project folder: 48 pages, 6 sections.","from":"cleo","at":"2026-08-22T10:12:00.000Z"},{"kind":"post","id":"a4","text":"Looks right. Go ahead with the copy for section one.","from":null,"at":"2026-08-22T10:30:00.000Z"}],"olderCount":0,"olderCursor":null,"archivedCount":1240}"#
    #endif

    private let client: BoardClient
    init(client: BoardClient) {
        self.client = client
        // #8625: an Unblock in Settings lets that person's messages back: the ids a block hid are no longer kept out.
        unblockWatch = NotificationCenter.default.addObserver(forName: .kosmosUnblocked, object: nil, queue: .main) { [weak self] _ in
            self?.blockHidden = [:]
        }
    }
    private var unblockWatch: NSObjectProtocol?
    // #8625: the outside message ids a block hid, per room, kept apart from deletedPosts so an Unblock can let them back.
    private var blockHidden: [String: Set<String>] = [:]
    private func hiddenIn(_ project: String) -> Set<String> { (deletedPosts[project] ?? []).union(blockHidden[project] ?? []) }

    // Sign-out, another account or another Mac (the client's chatEpoch): nothing of the one before is kept, and a read
    // that was in the air when it moved is dropped (each read checks `same`).
    func reset() {
        list = nil; listState = .reaching
        rows = [:]; older = [:]; roomFailed = []; roomPartial = []; loadingOlder = []; olderFailed = []; pending = [:]; notes = [:]
        archivedCount = [:]; archive = [:]; archiveNote = [:]; archiveNoteId = [:]; archiveOpens = [:]; archiveRefreshing = []; archiveRefreshFailed = [:]   // kosmos#7365 slice 3c
        returned = [:]; kept = [:]; drafts = [:]; needsFailed = [:]; ownCompare = [:]; ownSeq = [:]; ownAsk = [:]
        held = [:]; roomReads = [:]; roomLanded = [:]; refusedPlace = [:]; reopenedAt = [:]; spokeAt = [:]; spokeBaseline = []; cameBack = [:]   // kosmos#7072 review 1: another account or computer's holds go too
        deletedPosts = [:]; deleteNotes = [:]   // kosmos#7614 review 4: post ids repeat across computers
        blockHidden = [:]   // #8625: likewise a block's hidden ids
        pins = [:]; pinNotes = [:]; pinsChangedAt = [:]   // kosmos#11129: a room id repeats across computers, and its pins are that computer's
    }
    private func same(_ epoch: Int) -> Bool { epoch == client.chatEpoch }
    private var listReads = 0
    private var listApplied = 0

    // True when a read landed and was applied (kosmos#7106: a dismiss is said done only once the list shows it).
    @discardableResult
    func loadList() async -> Bool {
        #if DEBUG
        // kosmos#7945 follow-up: KOSMOS_SAMPLE_REACHING=1 holds the first wait, as on the Agents tab, to measure it.
        if Self.sample && ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_REACHING"] == "1" { return false }
        if Self.sample { list = Board.parseProjects(Data(Board.sampleMissedProject(Board.sampleHeld(Self.sampleProjects, .projects)).utf8)); listState = .shown; return true }
        #endif
        // Not connected yet (a cold start, or the Mac asking for Allow): still reaching. Signed out, no Mac, or
        // unreachable is a failed read; the tab then shows the connection screen (kosmos#8054).
        if client.macURL == nil {
            switch client.phase {
            case .starting, .connecting, .waitingForAllow: return false
            default: if list == nil { listState = .failed }; return false
            }
        }
        let epoch = client.chatEpoch
        listReads += 1
        let read = listReads
        let answer = await client.throughMac { Board.projectsRequest(mac: $0) }
        // An older read landing after a newer one never replaces it (the 5-second poll and a notification's re-read
        // overlap).
        // A read cancelled (the tab left mid-read) is no answer, never "cannot read".
        guard same(epoch), read > listApplied, !Task.isCancelled else { return false }
        listApplied = read
        if let answer, answer.1.statusCode == 200, let parsed = Board.parseProjects(answer.0) {
            list = parsed; listState = .shown
            return true
        } else if list == nil {
            listState = .failed
        }
        return false
    }

    // kosmos#7137: the board's own-compare read for the line above a shared room, as its fedOwnLoad and fedOwnTick:
    // offered with each room read, landed or not, and asked only when Board.ownShouldAsk says (never while one is in
    // flight, then 10 s after the last finished). Only the newest read for a project writes (FED_OWN_SEQ); any 2xx JSON
    // answer replaces what is kept, and a failed read keeps it through two misses (Board.ownCompareAfter). While the
    // shared-room UI is not shown it is not asked and what was kept is forgotten (the board keeps it).
    func loadOwnCompare(_ project: String) async {
        guard client.fedShown else { ownCompare[project] = nil; return }
        guard Board.ownShouldAsk(ownAsk[project], now: Date(), every: Self.ownEvery) else { return }
        ownAsk[project, default: Board.OwnAsk()].inFlight = true
        let epoch = client.chatEpoch
        ownSeq[project, default: 0] += 1
        let seq = ownSeq[project]!
        let answer = await client.throughMac { Board.ownCompareRequest(mac: $0, project: project) }
        // A read from before an entry or an account change is dropped; those reset ownAsk, so nothing is left in flight.
        guard same(epoch), ownSeq[project] == seq else { return }
        ownAsk[project] = Board.OwnAsk(inFlight: false, doneAt: Date())
        let read = answer.flatMap { (200...299).contains($0.1.statusCode) ? Board.parseOwnCompare($0.0) : nil }
        ownCompare[project] = Board.ownCompareAfter(ownCompare[project], answer: read)
    }
    // Entering the room starts it empty, as the board's fedOwnReset on entering a project: a previous visit's answer is
    // not drawn before this visit's read lands, a read still in the air is dropped (a newer seq), and it asks at once.
    func enterOwnCompare(_ project: String) { ownCompare[project] = nil; ownSeq[project, default: 0] += 1; ownAsk[project] = nil }
    func ownSealLine(_ project: String) -> String? { Board.ownSealLine(ownCompare[project]?.compare, fedShown: client.fedShown) }

    // The newest page, merged into what is shown (a post written late can land inside it; ios/README.md).
    // True when the read landed. A read cancelled (the room left, a member's chat pushed over it) is no answer, never
    // "we cannot read this room".
    @discardableResult
    func loadRoom(_ project: String) async -> Bool {
        #if DEBUG
        if Self.sample {
            // kosmos#9644, KOSMOS_SAMPLE_ROOM_SLOW=<seconds>: the room's first read takes that long, as a read from a far
            // computer does, so the room is on screen with no posts and they land in one arrival. Counted from the first read
            // of that room in this launch: a read asked meanwhile waits for the same moment, later ones do not wait. A read
            // cancelled while waiting (the room left) is no answer, as a real one.
            if let s = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_SLOW"].flatMap(Double.init), s > 0 {
                let due = Self.sampleSlowDue[project] ?? Date().addingTimeInterval(s)
                Self.sampleSlowDue[project] = due
                let wait = due.timeIntervalSinceNow
                if wait > 0 {
                    try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000))
                    if Task.isCancelled { return false }
                }
            }
            // kosmos#9863, KOSMOS_SAMPLE_ROOM_READFAIL=1: the room's first read lands and every later one fails, as when the
            // computer stops answering under an open room. The posts already read stay, and the room says it may be behind.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_READFAIL"] == "1", rows[project] != nil {
                roomFailed.insert(project); return false
            }
            // kosmos#7111: KOSMOS_SAMPLE_REFUSAL=1 adds an addable refusal by Farah (not a member), for the Add shots.
            var room = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_REFUSAL"] == "1"
                ? Self.sampleRoom.replacingOccurrences(of: #"{"kind":"post","id":"m5""#, with: Self.sampleRefusal + #",{"kind":"post","id":"m5""#)
                : Self.sampleRoom
            // kosmos#7864 slice 2, KOSMOS_SAMPLE_PREVIEW=1: Dana's post carries a link and the preview the Mac attaches.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_PREVIEW"] == "1" {
                room = room.replacingOccurrences(of: #""text":"Copy for pages 1 to 8 is done. Pages 9 to 12 wait for the new photos.","mentioned":[],"#,
                    with: #""text":"Copy for pages 1 to 8 is done. Pages 9 to 12 wait for the new photos from northfieldstudio.com","mentioned":[],"preview":{"url":"https://northfieldstudio.com","site":"northfieldstudio.com","title":"Northfield Studio, product photography","description":"Catalogue and product photography for small brands, shot in natural light.","image":"/api/unfurl/image?url=https%3A%2F%2Fnorthfieldstudio.com%2Fog.jpg"},"#)
            }
            // kosmos#10858 and kosmos#11470, KOSMOS_SAMPLE_ROOM_MISSED=1: the person's last post (m5) is still held for Dana
            // (waiting), and a post of theirs from the day before was never given to Eli (missed). The board starts each
            // agent's day at about the same moment for one post, so these are two posts rather than one with both.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_MISSED"] == "1" {
                // A post still held for Dana is no silence of hers (engine/messages.js, kosmos#10782), so no unanswered line.
                assert(room.contains(#""unanswered":{"m5":["dana"]}"#) && room.contains(#""rows":[{"kind":"note""#),
                       "KOSMOS_SAMPLE_ROOM_MISSED: the sample room no longer starts or answers as it did")
                room = room.replacingOccurrences(of: #""unanswered":{"m5":["dana"]}"#, with: #""unanswered":{}"#)
                assert(room.contains(#""text":"@dana thanks, start on 9 to 12 when they land.","mentioned":["dana"],"at""#),
                       "KOSMOS_SAMPLE_ROOM_MISSED: the sample's m5 no longer reads as it did, so it would not be held")
                room = room.replacingOccurrences(of: #""text":"@dana thanks, start on 9 to 12 when they land.","mentioned":["dana"],"at""#,
                    with: #""text":"@dana thanks, start on 9 to 12 when they land.","mentioned":["dana"],"waiting":["dana"],"at""#)
                // m7: a board id (m and a number) no other switch uses; the phone draws rows in the order given, not by id.
                room = room.replacingOccurrences(of: #""rows":[{"kind":"note""#,
                    with: #""rows":[{"kind":"post","id":"m7","from":"operator","operator":true,"text":"@eli please add last spring's prices to the sheet.","mentioned":["eli"],"missed":["eli"],"at":"2026-10-22T15:00:00.000Z"},{"kind":"note""#)
            }
            // kosmos#9424, KOSMOS_SAMPLE_ALSO=1: the person's last post answers Dana's (replyTo) and also Eli's and one
            // post not in the sample (alsoAnswers), so the room draws "Also answers:", one jump and "and 1 more not shown here".
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ALSO"] == "1" {
                room = room.replacingOccurrences(of: #""text":"@dana thanks, start on 9 to 12 when they land.","mentioned":["dana"],"#,
                    with: #""text":"@dana thanks, start on 9 to 12 when they land.","mentioned":["dana"],"replyTo":"m4","alsoAnswers":["m3","m90"],"#)
            }
            // kosmos#11180, KOSMOS_SAMPLE_CORRECTS=1: Eli replaces his price post with a later one (replacedBy / corrects,
            // both loaded, so both marks jump), and Cleo's kick-off corrects a post not in the sample ("Corrects an
            // earlier message", no jump).
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_CORRECTS"] == "1" {
                room = room.replacingOccurrences(of: #"{"kind":"post","id":"m3","from":"eli","#, with: #"{"kind":"post","id":"m3","from":"eli","replacedBy":"m6","#)
                    .replacingOccurrences(of: #"{"kind":"post","id":"m2","from":"cleo","#, with: #"{"kind":"post","id":"m2","from":"cleo","corrects":"m0","#)
                    .replacingOccurrences(of: #""at":"2026-10-23T15:12:00.000Z"}]}"#,
                        with: #""at":"2026-10-23T15:12:00.000Z"},{"kind":"post","id":"m6","from":"eli","text":"Two of them undercut us on the linen range by about 12%, not 8%. The sheet is fixed.","corrects":"m3","mentioned":[],"at":"2026-10-23T15:14:00.000Z"}]}"#)
            }
            // kosmos#9644: posts kept under KOSMOS_SAMPLE_ROOM_SEND and rows KOSMOS_SAMPLE_ROOM_REPLY added stay across reads,
            // as the room's newest rows (inside the newest page when KOSMOS_SAMPLE_ROOM_PAGED pages it).
            let full = Board.withoutDeleted(Board.parseRoom(Data((Self.sampleLongRoom ?? room).utf8), names: names)?.rows ?? [], hiddenIn(project))
                + sampleKeptRows(project) + (Self.sampleAdded[project] ?? [])
            // kosmos#7072: KOSMOS_SAMPLE_HELD=1 shows the sample room held, for its screenshots (a Debug build only).
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_HELD"] == "1", !Self.sampleReopened.contains(project) {
                held[project] = .some(Self.sampleHeldUntil)
            }
            // kosmos#9644 slice 2: KOSMOS_SAMPLE_ROOM_PAGED=1 serves a long room as the computer does, its newest pageSize
            // posts and a cursor before them (loadOlder answers from samplePage), so earlier pages run in a check. A re-read
            // keeps the pages already read and their cursor, as a real re-read that overlaps them does (mergeRoom).
            if Self.samplePaged, full.count > Self.pageSize {
                let start = full.count - Self.pageSize
                let page = Array(full[start...])
                if let shown = rows[project], !shown.isEmpty, let kept = older[project] {
                    rows[project] = Board.withCorrections(Board.mergeRoom(shown, with: page), newest: true)
                    older[project] = kept
                } else {
                    rows[project] = page
                    older[project] = (start, "sample-\(start)")
                }
            } else {
                rows[project] = full
                older[project] = (0, nil)
            }
            // kosmos#7365 slice 3c: KOSMOS_SAMPLE_ARCHIVE=1 gives the sample room an archive, for its screenshots.
            archivedCount[project] = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ARCHIVE"] == "1" ? 1240 : 0
            // kosmos#11129: KOSMOS_SAMPLE_PINS=1 pins Cleo's kick-off as the status and a post that has gone as the next step,
            // for the strip's screenshots. Read once, so a pin or unpin made in the sample stays.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_PINS"] == "1", pins[project] == nil {
                pins[project] = [Board.RoomPin(kind: "status", id: "m2", by: "the person", row: full.first { $0.id == "m2" }),
                                 Board.RoomPin(kind: "next-step", id: "m90", by: "eli", row: nil)]
            }
            return true
        }
        #endif
        Task { await self.loadOwnCompare(project) }   // kosmos#7137: with each room read, landed or not (at most every 10 s)
        let epoch = client.chatEpoch
        roomReads[project, default: 0] += 1
        let read = roomReads[project]!
        let answer = await client.throughMac { Board.roomRequest(mac: $0, project: project, n: Self.pageSize) }
        guard same(epoch), !Task.isCancelled else { return false }
        guard let answer, answer.1.statusCode == 200, let page = Board.parseRoom(answer.0, names: names) else {
            roomFailed.insert(project); return false
        }
        roomFailed.remove(project)
        roomPartial = Board.partialRooms(roomPartial, project: project, partial: page.unread)
        if Board.readMayWriteHold(read: read, reopenedAt: reopenedAt[project]) { if page.held { held[project] = .some(page.heldUntil) } else { held[project] = nil } }
        // Review 3: the archive moved under the rows shown. Only rows that reach the start of the live part (no earlier
        // live page) can now be archived, so only then: k more archived drops the first k rows shown, the oldest (the
        // board's pjRoomDropArchived drops the leading run); fewer archived (an undo) takes the page and its cursor, so
        // the rows given back are reachable above. Otherwise the pages already read are kept, as the board's poll keeps
        // them (the automatic rule moves the count with every post in a room past 1,000).
        // Review 6: a read older than one already applied is dropped (it would put back rows a newer read took out).
        if read < (roomLanded[project] ?? 0) { return true }
        roomLanded[project] = read
        // Review 5: only the newest read started counts a move; an older one landing late must not read as an undo.
        let newest = read == roomReads[project]
        // Review 7: a read a newer one has overtaken, at another count than the rows shown, writes nothing (its rows and
        // its cursor are of another archive); the newer read will say.
        if !newest, let was = archivedCount[project], was != page.archivedCount { return true }
        let moved = newest ? Board.archiveMoved(rows[project], older: older[project], was: archivedCount[project], page: page) : nil
        let fresh = moved ?? Board.refreshRoom(rows[project], older: older[project], page: page, refused: refusedPlace[project])
        // Stamped before the rows are replaced: `before` must be what the room held until this read. The phone's clock,
        // as BoardClient.updatedAt is (its env.now() is Date() outside the tests).
        let stamped = Board.stampSpeakers(spokeAt[project] ?? [:], baselined: spokeBaseline.contains(project), before: rows[project],
                                          fresh: fresh.rows, unread: page.unread, at: Date())
        spokeAt[project] = stamped.spokeAt
        if stamped.baselined { spokeBaseline.insert(project) }
        // kosmos#10664 review 3: a post gone from the middle (deleted, or now hidden) is not a drop of earlier pages.
        if Board.roomRowsDropped(before: rows[project], after: fresh.rows, merged: moved == nil ? page : nil) { dropped[project, default: 0] &+= 1 }
        // kosmos#11248: marks worked out from every post now held, before the rows they replace are let go.
        rows[project] = Board.withCorrections(Board.withoutDeleted(fresh.rows, hiddenIn(project)), newest: true, unread: page.unread, before: rows[project])
        older[project] = fresh.older
        if newest { archivedCount[project] = page.archivedCount }
        // A read that started before a pin, Unpin or Undo was answered does not put back what that answer changed.
        if newest, Board.roomPinsReadApplies(read: read, changedAt: pinsChangedAt[project]) { pins[project] = page.pins }
        // Review 1: an archive set or undone elsewhere while this one shows: read it again, as the board's poll does
        // when the count it sees changes.
        let failed = archiveRefreshFailed[project]
        if let a = archive[project], !a.opening, a.count != page.archivedCount,
           !(failed?.count == page.archivedCount && Date().timeIntervalSince(failed!.at) < Self.archiveRetry) {
            let want = page.archivedCount
            Task { await self.refreshArchive(project, want: want) }
        }
        settle(project)
        return true
    }

    // kosmos#7365 slice 3c: the archive view, as the board's View archive: its newest page first, the room's live rows
    // left as they are. A failed first read leaves the room as it was and says so once. Each open is numbered, so a
    // read from an archive closed (or opened again) meanwhile is dropped.
    private var archiveOpens: [String: Int] = [:]
    func openArchive(_ project: String) async {
        archiveOpens[project, default: 0] += 1
        let open = archiveOpens[project]!
        archiveNote[project] = nil
        archive[project] = ArchiveView()
        #if DEBUG
        if Self.sample {
            archive[project] = ArchiveView(rows: Board.parseRoom(Data(Self.sampleArchive.utf8), names: names)?.rows ?? [], older: (0, nil), opening: false,
                                           count: archivedCount[project] ?? 0)
            return
        }
        #endif
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.roomRequest(mac: $0, project: project, n: Self.pageSize, part: .archive) }
        guard same(epoch), archiveOpens[project] == open, archive[project] != nil else { return }
        guard let answer, answer.1.statusCode == 200, let page = Board.parseRoom(answer.0, names: names) else {
            archive[project] = nil; archiveNote[project] = Board.Archive.couldNotOpen; archiveNoteId[project, default: 0] += 1; return
        }
        // Review 3: the archive's count stays the archive's; the live count is the live read's (it is what a move is
        // measured against).
        archive[project] = ArchiveView(rows: Board.withoutDeleted(page.rows, hiddenIn(project)), older: (page.olderCount, page.olderCursor), opening: false, count: page.archivedCount)
    }
    // The archive's newest page again, in place of what it showed (its count changed under it). Kept as it was when the
    // read fails; dropped when the archive was closed or opened again meanwhile.
    private var archiveRefreshing: Set<String> = []
    func refreshArchive(_ project: String, want: Int) async {
        guard archive[project] != nil, !archiveRefreshing.contains(project) else { return }
        archiveRefreshing.insert(project)
        defer { archiveRefreshing.remove(project) }
        let open = archiveOpens[project]
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.roomRequest(mac: $0, project: project, n: Self.pageSize, part: .archive) }
        guard same(epoch), archiveOpens[project] == open, archive[project] != nil else { return }
        guard let answer, answer.1.statusCode == 200, let page = Board.parseRoom(answer.0, names: names) else {
            archiveRefreshFailed[project] = (want, Date()); return
        }
        archiveRefreshFailed[project] = nil
        archive[project] = ArchiveView(rows: Board.withoutDeleted(page.rows, hiddenIn(project)), older: (page.olderCount, page.olderCursor), opening: false, count: page.archivedCount)
    }
    // Back to the room: the archive's rows go, and a read still on its way for it is dropped.
    func closeArchive(_ project: String) {
        archiveOpens[project, default: 0] += 1
        archive[project] = nil
        archiveRefreshFailed[project] = nil
    }
    // The archive's page before the oldest one shown.
    func loadArchiveOlder(_ project: String) async {
        guard var view = archive[project], !view.opening, !view.loading, var cursor = view.older.cursor else { return }
        let open = archiveOpens[project]
        view.loading = true; view.olderFailed = false
        archive[project] = view
        let epoch = client.chatEpoch
        var answer: (Data, HTTPURLResponse)?
        var refusals = 0
        // kosmos#11153: a refused place steps on, as loadOlder's. With no later row the Try again line stays: the archive's
        // count moving, or opening it again, reads its newest page in place of these rows (refreshArchive, openArchive).
        while true {
            let at = cursor
            answer = await client.throughMac { Board.roomRequest(mac: $0, project: project, n: Self.pageSize, cursor: at, part: .archive) }
            guard same(epoch), archiveOpens[project] == open, let held = archive[project], held.older.cursor == at else { return }
            guard answer?.1.statusCode == 400 else { break }
            refusals += 1
            let step = Board.olderRefused(at, nth: refusals, rows: held.rows)
            if let place = step.place { archive[project]?.older.cursor = place; cursor = place }
            if !step.again { break }
        }
        guard var now = archive[project] else { return }
        now.loading = false
        guard let answer, answer.1.statusCode == 200, let page = Board.parseRoom(answer.0, names: names) else {
            now.olderFailed = true; archive[project] = now; return
        }
        now.rows = Board.withoutDeleted(Board.mergeEarlier(page.rows, under: now.rows), hiddenIn(project))
        now.older = (page.olderCount, page.olderCursor)
        archive[project] = now
    }

    // The page before the oldest one shown, by the computer's own cursor.
    // True when the answer was dropped because a re-read moved the place meanwhile (kosmos#11153): nothing was loaded and
    // nothing failed, so a reader still at the top has to be asked again.
    @discardableResult
    func loadOlder(_ project: String, retried: Bool = false) async -> Bool {
        guard var cursor = older[project]?.cursor, !loadingOlder.contains(project) else { return false }
        loadingOlder.insert(project)
        olderFailed.remove(project)
        defer { loadingOlder.remove(project) }
        #if DEBUG
        // kosmos#9644 slice 2: the paged sample room's earlier pages (KOSMOS_SAMPLE_ROOM_PAGED, loadRoom), after a moment, as
        // a read through the computer takes one. The cursor is where the rows shown begin in the whole sample room.
        if Self.sample, let end = Self.sampleCursorEnd(cursor) {
            try? await Task.sleep(nanoseconds: 600_000_000)
            guard older[project]?.cursor == cursor, !Task.isCancelled else { return false }
            let full = Board.withoutDeleted(Board.parseRoom(Data((Self.sampleLongRoom ?? Self.sampleRoom).utf8), names: names)?.rows ?? [], hiddenIn(project))
            let start = max(0, min(end, full.count) - Self.pageSize)
            rows[project] = Board.withCorrections(Board.mergeRoom(rows[project] ?? [], with: Array(full[start..<min(end, full.count)])), newest: false)
            older[project] = (start, start > 0 ? "sample-\(start)" : nil)
            return false
        }
        #endif
        let epoch = client.chatEpoch
        var answer: (Data, HTTPURLResponse)?
        var refusals = 0
        // kosmos#11153: a place whose row has gone is refused (400), so the read steps to the next row shown and asks again
        // (Board.olderRefused). Only a 400: any other failure keeps the place. The count of earlier rows is left as it was,
        // as nothing unread went (archiveMoved measures by it).
        while true {
            let at = cursor
            answer = await client.throughMac { Board.roomRequest(mac: $0, project: project, n: Self.pageSize, cursor: at) }
            guard same(epoch) else { return false }
            guard older[project]?.cursor == at else { return true }   // a re-read moved the place, or replaced the room, meanwhile
            guard answer?.1.statusCode == 400 else { break }
            refusals += 1
            let step = Board.olderRefused(at, nth: refusals, rows: rows[project] ?? [])
            if let place = step.place { older[project]?.cursor = place; cursor = place } else { refusedPlace[project] = at }
            if !step.again { break }
        }
        guard let answer, answer.1.statusCode == 200, let page = Board.parseRoom(answer.0, names: names) else {
            olderFailed.insert(project); return false
        }
        // Review 7: a page read at another archived count than the rows shown were is not merged: the archive moved
        // between the two reads, and only the newest page can say where the live part now starts. That read reconciles
        // (Board.archiveMoved, on the cursor kept), then this read is tried once more on whatever cursor it left.
        if page.archivedCount != (archivedCount[project] ?? page.archivedCount) {
            loadingOlder.remove(project)
            await loadRoom(project)
            // Review 8: not when the room was left; and a retry used up shows the top's Try again, never a spinner that
            // nothing is loading.
            if !retried, same(epoch), !Task.isCancelled { return await loadOlder(project, retried: true) }
            else if retried { olderFailed.insert(project) }
            return false
        }
        rows[project] = Board.withCorrections(Board.withoutDeleted(Board.mergeEarlier(page.rows, under: rows[project] ?? []), hiddenIn(project)),
                                              newest: false, unread: page.unread, before: rows[project])
        older[project] = (page.olderCount, page.olderCursor)
        archivedCount[project] = page.archivedCount
        return false
    }

    // Posts the words. Kept: the room is re-read, then the bubble goes (so the post never blinks out). Otherwise, as the
    // board's pjPostSend: the bubble stays, marked Not posted or Not confirmed (with Delete), the words go back to the
    // box, and the sentence goes under it (the computer's own, or the board's unsure one). A not-confirmed post a read
    // then shows kept settles, and a box still holding those words is cleared (`kept`).
    // kosmos#7093: a pick for this room's next post goes through the chat's own upload (BoardClient.attach), waiting
    // under the room's key. The sample rooms (a Debug build only) add it at once, as the sample chats do.
    // The files of this room's posts still in the air, counted toward the ten (Board.roomFilesCounted).
    func filesInAir(_ project: String) -> [[Board.Attached]] { (pending[project] ?? []).filter { $0.line == nil && !$0.kept }.map(\.files) }
    // The ids a refused or not-confirmed post put back on the chips, so the room does not announce them as added.
    @Published private(set) var cameBack: [String: Set<String>] = [:]
    @discardableResult
    func attach(_ pick: BoardClient.Pick, epoch: Int, to project: String, marks: String? = nil) async -> String? {   // kosmos#10471: marks
        let key = Board.roomAttachKey(project)
        let counted = Board.roomFilesCounted(waiting: client.attached[key]?.count ?? 0, uploading: client.uploading[key] ?? 0,
                                             inAir: filesInAir(project))
        if let refusal = Board.uploadRefusal(size: nil, waiting: counted) { client.attachLine[key] = refusal; return nil }
        #if DEBUG
        let sample = Self.sample
        #else
        let sample = false
        #endif
        return await client.attach(pick, epoch: epoch, key: Board.roomAttachKey(project), sample: sample) { mac, name, type in
            Board.withMarks(Board.roomUploadRequest(mac: mac, project: project, name: name, type: type), marks)
        }
    }

    // `files` go with the words (kosmos#7093). They leave the box's chips at the press, as the chat's do, so a second
    // press or the next post can never carry them again (review 1: the board refuses a second send while one is in the
    // air, PJ_POSTING). Refused or not confirmed, they come back to the chips with the words; a not-confirmed post a
    // read then shows kept takes them off again (settle).
    #if DEBUG
    private func sampleKeptRows(_ project: String) -> [Board.RoomRow] {
        guard let kept = Self.sampleKept[project], !kept.isEmpty else { return [] }
        let body: [String: Any] = ["ok": true, "olderCount": 0, "olderCursor": NSNull(), "rows": kept]
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return [] }
        return Board.parseRoom(data, names: names)?.rows ?? []
    }
    // One more kept row, in the room in the same update that takes its pending bubble away.
    private func sampleKeep(_ fields: [String: Any], in project: String, replacing pendingId: String?) {
        var row = fields
        let stamp = ISO8601DateFormatter(); stamp.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        row["kind"] = "post"; row["id"] = "k\((Self.sampleKept[project]?.count ?? 0) + 1)"; row["at"] = stamp.string(from: Date()); row["mentioned"] = [String]()
        Self.sampleKept[project, default: []].append(row)
        let now = sampleKeptRows(project)
        if let pendingId { pending[project]?.removeAll { $0.id == pendingId } }
        if let last = now.last { rows[project, default: []].append(last) }
    }
    #endif
    /// `gif`: the post is /giphy's (kosmos#11478). Not posted, neither its line nor its file comes back to the box, as on the
    /// computer: the line is not the person's words, and /giphy typed again makes another.
    func post(_ text: String, to project: String, replyTo: Board.RoomRow?, files: [Board.Attached] = [], gif: Bool = false) async {
        let mine = Set((rows[project] ?? []).filter { $0.byPerson }.map { $0.id })
        let newest = (rows[project] ?? []).compactMap { $0.at }.max()
        let item = Pending(id: UUID().uuidString, text: text.trimmingCharacters(in: .whitespacesAndNewlines), line: nil, before: mine,
                           after: newest, files: files)
        guard !item.text.isEmpty else { return }
        for f in files { client.unattach(f.id, for: Board.roomAttachKey(project)) }
        notes[project] = nil   // the last post's line goes at the next press, as on the board
        pending[project, default: []].append(item)
        #if DEBUG
        if Self.sample {
            // kosmos#9644 (Josh 12-05, build 84): KOSMOS_SAMPLE_ROOM_REPLY=1, sampleConfirmAndAnswer below. Which switch wins:
            // REPLY, then SEND (with ANSWER), then KEEPPOST.
            if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_REPLY"] == "1" { sampleConfirmAndAnswer(item, in: project); return }
            // kosmos#9644 (Josh on build 84: "the messages are jumping up and down a bit as I send"), KOSMOS_SAMPLE_ROOM_SEND=<seconds>:
            // a sample post is kept as a real one is. It stays in the air that long, then its row is in the room in the same
            // update that takes the pending bubble away (a read showing it kept). Without the switch the post vanishes, as before.
            // KOSMOS_SAMPLE_ROOM_ANSWER=<seconds>: Dana answers each kept post that long after it, a few lines long.
            // kosmos#9644: KOSMOS_SAMPLE_ROOM_KEEPPOST=1 keeps the post on its way in the room, so a check can see where it is drawn.
            guard let wait = Self.sampleRoomSeconds("KOSMOS_SAMPLE_ROOM_SEND") else {
                if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_KEEPPOST"] != "1" { pending[project]?.removeAll { $0.id == item.id } }
                return
            }
            try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000))
            sampleKeep(["from": "operator", "operator": true, "text": item.text], in: project, replacing: item.id)
            if let answer = Self.sampleRoomSeconds("KOSMOS_SAMPLE_ROOM_ANSWER") {
                try? await Task.sleep(nanoseconds: UInt64(answer * 1_000_000_000))
                sampleKeep(["from": "dana", "text": "Answer to \"\(item.text)\". This one runs to a few lines, as an agent's answer in a room does, so the room has to make space for it under the post it answers and bring it into view."], in: project, replacing: nil)
            }
            return
        }
        #endif
        let epoch = client.chatEpoch
        let result: Board.RoomPostResult
        if let sure = Board.roomPostRefusedBeforeSending(text: item.text, connected: client.macURL != nil) {
            // Nothing was sent, so it is Not posted, never Not confirmed.
            result = sure
        } else {
            let answer = await client.throughMac { Board.roomPostRequest(mac: $0, project: project, text: item.text, replyTo: replyTo?.id,
                                                                         attachments: files.map(\.id), captions: Board.captions(of: files)) }
            guard same(epoch) else { return }
            // No answer because the connection went between the check and the send: nothing left, so Not posted.
            result = answer == nil && client.macURL == nil
                ? (Board.roomPostRefusedBeforeSending(text: item.text, connected: false) ?? .unsure)
                : Board.roomPostResult(status: answer?.1.statusCode ?? 0, body: answer?.0)
        }
        switch result {
        case let .posted(note):
            if let i = pending[project]?.firstIndex(where: { $0.id == item.id }) { pending[project]?[i].kept = true }
            // A read that shows the post settles its bubble (inside loadRoom). Once a re-read has landed, the bubble
            // goes even if it did not match (the board's #6168: kept is kept); a re-read that failed leaves it, so a
            // kept post never disappears while the room cannot be read.
            // kosmos#10858 (Josh 12-18, #11466): a post held for an agent is said as one that reached everyone; one it never
            // reached within a day says so under the post (kosmos#11470).
            notes[project] = note
            if await loadRoom(project) { pending[project]?.removeAll { $0.id == item.id } }
        case .refused, .unsure:
            let settledByRead = pending[project]?.contains(where: { $0.id == item.id }) != true
            if !gif, Board.roomFilesAfter(result, settledByRead: settledByRead) == .comeBack {
                cameBack[project] = Set(files.map(\.id))
                client.reattach(files, for: Board.roomAttachKey(project))
            }
            if settledByRead {
                // A read already settled it on a same-words row: not confirmed, that row is the post. Refused, it was
                // someone else's (or an older) post, so the bubble comes back, marked (the board's pjPostSend).
                guard case .refused = result else { return }
                pending[project, default: []].append(item)
            }
            guard let i = pending[project]?.firstIndex(where: { $0.id == item.id }) else { return }
            pending[project]?[i].line = Board.roomPostLine(result)
            if case let .refused(because) = result { notes[project] = gif ? Giphy.notSentAgain(because) : because } else { notes[project] = Board.roomUnsureLine }
            if gif { return }
            var back = Returned(text: item.text, replyTo: replyTo, pendingId: item.id)
            if case .refused = result { back.refused = true }
            returned[project] = back
        }
    }

    func discard(_ id: String, in project: String) {
        pending[project]?.removeAll { $0.id == id }
        if returned.values.contains(where: { $0.pendingId == id }) { returned = returned.filter { $0.value.pendingId != id } }
    }

    // The room's box is empty and takes the handed-back words (once).
    func takeReturned(_ project: String) -> Returned? { returned.removeValue(forKey: project) }
    func clearKept(_ project: String) { kept[project] = nil }

    // The room is seen while it is on screen (the board's pjMarkSeen).
    func markSeen(_ project: String) async {
        #if DEBUG
        if Self.sample { return }
        #endif
        _ = await client.throughMac { mac in
            guard Board.isProjectId(project) else { return nil }
            var r = URLRequest(url: URL(string: "/api/project/\(project)/seen", relativeTo: mac)!.absoluteURL)
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "Accept")
            return r
        }
    }

    // kosmos#7072: the board's Reopen the room. On a reopen the notice goes now, before the re-read, so a re-read that
    // fails cannot leave a held notice with a dead button (pjHeldReopenClick); a refusal carries the board's sentence.
    // kosmos#7111: an addable refusal's Add. Added: the project list and the room are read again, so the button goes with
    // the agent now a member (the board's pjReload). Refused: the route's sentence. Dropped: another account or computer.
    func addMember(_ agent: String, to project: String) async -> Board.AddMemberOutcome {
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.addMemberRequest(mac: $0, project: project, agent: agent) }
        guard same(epoch) else { return .dropped }
        if let refusal = Board.addMemberRefusal(status: answer?.1.statusCode, answer?.0) { return .refused(refusal) }
        await loadList()
        await loadRoom(project)
        guard same(epoch) else { return .dropped }
        return .added
    }

    func reopen(_ project: String) async -> Board.ReopenOutcome {
        #if DEBUG
        if Self.sample { Self.sampleReopened.insert(project); held[project] = nil; return .reopened }
        #endif
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.reopenRequest(mac: $0, project: project) }
        guard same(epoch) else { return .dropped }
        if let refusal = Board.reopenRefusal(status: answer?.1.statusCode, answer?.0) { return .refused(refusal) }
        held[project] = nil
        reopenedAt[project] = roomReads[project] ?? 0
        // The re-read is the caller's next step (RoomView announces first, then reads: review 2, so a hold found by
        // the re-read is said after "Reopened", never before it).
        return .reopened
    }

    // A pending or not-confirmed post the room now shows is dropped: the room's row replaces it. A refused one never
    // settles (it did not go).
    private func settle(_ project: String) {
        guard let list = pending[project], !list.isEmpty else { return }
        let unsure = Board.roomPostLine(.unsure)
        let open = list.enumerated().filter { $0.element.line == nil || $0.element.line == unsure }
        let done = Board.settledPosts(open.map { ($0.element.text, $0.element.before, $0.element.after) }, rows: rows[project] ?? [])
        let gone = Set(done.map { open[$0].element.id })
        guard !gone.isEmpty else { return }
        for p in list where gone.contains(p.id) && p.line != nil {
            // A not-confirmed post that was kept: its words are not handed back, and a box holding them is cleared.
            if returned[project]?.pendingId == p.id { returned[project] = nil }
            kept[project] = p.text
            for f in p.files { client.unattach(f.id, for: Board.roomAttachKey(project)) }   // they went with it
            if notes[project] == Board.roomUnsureLine { notes[project] = nil }
        }
        pending[project]?.removeAll { gone.contains($0.id) }
    }

    // A reaction toggles (the board's route adds it, or takes the person's own back); the room is re-read after.
    func react(_ emoji: String, to row: Board.RoomRow, in project: String) async {
        // Post ids are the room's m<digits>; anything else is never put into a path.
        guard row.kind == .post, Board.isProjectId(project), row.id.range(of: #"^m\d{1,15}$"#, options: .regularExpression) != nil else { return }
        #if DEBUG
        if Self.sample { return }
        #endif
        let epoch = client.chatEpoch
        let answer = await client.throughMac { mac in
            var r = URLRequest(url: URL(string: "/api/project/\(project)/room/\(row.id)/react", relativeTo: mac)!.absoluteURL)
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "Accept")
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = try? JSONSerialization.data(withJSONObject: ["emoji": emoji])
            return r
        }
        // The post's fresh pills from the answer itself: the re-read below reaches only the newest page.
        guard same(epoch) else { return }
        if let answer, answer.1.statusCode == 200, let got = Board.reacted(answer.0),
           let k = rows[project]?.firstIndex(where: { $0.id == got.of }) {
            rows[project]?[k].reactions = got.reactions
        }
        await loadRoom(project)
    }

    // kosmos#11129: the line a pin, Unpin or Undo refusal put under the composer, so a later one that works takes it away
    // (the board's pj-room-msg is emptied on success), and never a line something else put there since.
    private var pinNotes: [String: String] = [:]
    // kosmos#11129: the room's read count when a pin, Unpin or Undo was last answered; only a read started after it may
    // replace the pins (roomReads counts reads as they start).
    private var pinsChangedAt: [String: Int] = [:]
    private func pinsChanged(_ project: String) { pinsChangedAt[project] = roomReads[project] ?? 0 }
    private func pinNote(_ project: String, _ say: String?) {
        if let say { notes[project] = say; pinNotes[project] = say; return }
        if let was = pinNotes[project], notes[project] == was { notes[project] = nil }
        pinNotes[project] = nil
    }

    // kosmos#11129: "Pin to the top" pins a post as the room's status, as the board's pjPinPost. The line it says (a
    // refusal is also put under the composer); nil when the answer belongs to another account or computer.
    func pin(_ row: Board.RoomRow, in project: String) async -> (ok: Bool, say: String)? {
        guard row.kind == .post else { return nil }
        let had = pins[project]?.first { $0.kind == "status" }
        let ok: Bool
        let say: String
        #if DEBUG
        if Self.sample {
            pins[project] = (pins[project] ?? []).filter { $0.kind != "status" } + [Board.RoomPin(kind: "status", id: row.id, by: "the person", row: row)]
            return (true, Board.roomPinned(replacing: had, post: row.id))
        }
        #endif
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.roomPinRequest(mac: $0, project: project, post: row.id) }
        guard same(epoch) else { return nil }
        ok = (200..<300).contains(answer?.1.statusCode ?? 0)
        say = ok ? Board.roomPinned(replacing: had, post: row.id) : Board.roomPinRefusal(status: answer?.1.statusCode, body: answer?.0)
        pinNote(project, ok ? nil : say)
        // Shown now, as an Undo's re-pin is; the read that follows then shows what the room holds.
        if ok { pins[project] = (pins[project] ?? []).filter { $0.kind != "status" } + [Board.RoomPin(kind: "status", id: row.id, by: "the person", row: row)]; pinsChanged(project) }
        Task { await self.loadRoom(project) }   // the caller says what happened now; the read follows, as the board's
        return (ok, say)
    }

    // kosmos#11129: Unpin a kind. The pin stays until the caller calls unpinned, so the view can put its Undo up in the same
    // step and the strip never empties in between. nil: the answer is another account's.
    func unpin(_ kind: String, in project: String) async -> Bool? {
        #if DEBUG
        if Self.sample { return true }
        #endif
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.roomUnpinRequest(mac: $0, project: project, kind: kind) }
        guard same(epoch) else { return nil }
        let ok = (200..<300).contains(answer?.1.statusCode ?? 0)
        if ok { pinsChanged(project) }
        pinNote(project, ok ? nil : Board.roomUnpinFailed)
        if !ok { Task { await self.loadRoom(project) } }   // on success, unpinned starts the read
        return ok
    }

    // The pin an Unpin took off leaves the strip at once, without waiting for the read (the board's pjPinsSet after an
    // Unpin); the read then shows what the room holds.
    func unpinned(_ kind: String, in project: String) {
        pins[project]?.removeAll { $0.kind == kind }
        #if DEBUG
        if Self.sample { return }
        #endif
        Task { await self.loadRoom(project) }
    }

    // kosmos#11129: Undo after an Unpin pins the same post as the same kind again, and shows it back at once as pinned
    // by the person (the board's Undo).
    func repin(_ pin: Board.RoomPin, in project: String) async -> (ok: Bool, say: String)? {
        let back = Board.RoomPin(kind: pin.kind, id: pin.id, by: "the person", row: pin.row)
        #if DEBUG
        if Self.sample { pins[project] = (pins[project] ?? []).filter { $0.kind != pin.kind } + [back]; return (true, Board.roomRepinned(pin.kind)) }
        #endif
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.roomPinRequest(mac: $0, project: project, post: pin.id, kind: pin.kind) }
        guard same(epoch) else { return nil }
        let ok = (200..<300).contains(answer?.1.statusCode ?? 0)
        let say = ok ? Board.roomRepinned(pin.kind) : Board.roomPinRefusal(status: answer?.1.statusCode, body: answer?.0)
        if ok { pins[project] = (pins[project] ?? []).filter { $0.kind != pin.kind } + [back]; pinsChanged(project) }
        pinNote(project, ok ? nil : say)
        Task { await self.loadRoom(project) }
        return (ok, say)
    }

    // kosmos#7614: the person's own post deleted for everyone; the row goes at once and the room is re-read. Nil when the
    // answer belongs to another account or computer (switched meanwhile).
    // Review 2: the line a delete put under the room's composer, so a later delete that works can take it away.
    private var deleteNotes: [String: String] = [:]
    // Review 3: the posts deleted here, kept out of every later read (Board.withoutDeleted).
    private var deletedPosts: [String: Set<String>] = [:]
    func delete(_ row: Board.RoomRow, in project: String) async -> Board.DeleteResult? {
        // Review 3: said under the composer too, as every other refusal is (the sheet offers Delete only on the person's own).
        guard row.kind == .post, row.byPerson else {
            let why = "Only your own messages can be deleted."
            notes[project] = why; deleteNotes[project] = why
            return .refused(why)
        }
        #if DEBUG
        if Self.sample { rows[project]?.removeAll { $0.id == row.id }; return .deleted(told: []) }
        #endif
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.roomDeleteRequest(mac: $0, project: project, post: row.id) }
        guard same(epoch) else { return nil }
        let result = Board.deleteResult(status: answer?.1.statusCode ?? 0, body: answer?.0)
        // The room's own line under the composer says what happened: a refusal, or that an agent had already read it.
        switch result {
        case .deleted, .gone:
            // Mona Lisa's routes: `gone` (already deleted elsewhere) takes the post out the same way, and says so.
            var told: [String] = []
            if case .deleted(let t) = result { told = t }
            deletedPosts[project, default: []].insert(row.id)
            rows[project]?.removeAll { $0.id == row.id }
            // Review 1: only when there is something to say, so the room's "not confirmed" line is kept otherwise.
            if let note = result == .gone ? Board.deleteGoneNote : Board.deletedNote(told: told, names: names) {
                notes[project] = note; deleteNotes[project] = note
            } else {
                // Review 4: the earlier delete's line goes if it still shows; either way it is no longer this delete's.
                if let was = deleteNotes[project], notes[project] == was { notes[project] = nil }
                deleteNotes[project] = nil
            }
        case .refused(let why):
            notes[project] = why
            deleteNotes[project] = why
        }
        await loadRoom(project)
        return result
    }

    // #8625 (App Store guideline 1.2): block the person behind a message from outside this Kosmos. The board resolves who
    // sent it and hides them in every room on every computer, so the room is re-read rather than patched here; the line
    // under the composer says it was done, or why not.
    func block(_ row: Board.RoomRow, in project: String) async {
        guard row.kind == .external else { return }
        // kosmos#10515: the name the Block dialog showed (the owner's label for a guest with none), as the board's toast.
        let name = Board.blockedToastName(Board.externalWho(row, fallback: "this person").who)
        #if DEBUG
        if Self.sample { rows[project]?.removeAll { $0.kind == .external && $0.sender == row.sender }; notes[project] = Board.blockedNote(name); return }
        #endif
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.roomBlockRequest(mac: $0, project: project, message: row.id) }
        guard same(epoch) else { return }
        let refused = Board.blockRefusal(status: answer?.1.statusCode, answer?.0)
        notes[project] = refused ?? Board.blockedNote(name)
        if refused == nil {
            // Out of every room this phone holds, the live rows and an open archive, and kept out of later reads (a merge
            // only ever adds rows): the same set Delete uses.
            for (room, ids) in Board.blockHidden(answer?.0) {
                blockHidden[room, default: []].formUnion(ids)
                if let shown = rows[room] { rows[room] = Board.withoutDeleted(shown, ids) }
                if var a = archive[room] { a.rows = Board.withoutDeleted(a.rows, ids); archive[room] = a }
            }
        }
        await loadRoom(project)
    }

    // #8625: the report mail for one outside message, with the sender's account when the board names it (a report still
    // goes without it). The body is returned too, for when no mail app takes the mail (reportNotSent).
    func report(_ row: Board.RoomRow, in project: String, projectName: String) async -> (url: URL?, body: String) {
        var account: String?
        #if DEBUG
        if Self.sample { account = "sample-account" }
        #endif
        if account == nil {
            let epoch = client.chatEpoch
            let answer = await client.throughMac { Board.roomSenderRequest(mac: $0, project: project, message: row.id) }
            if same(epoch) { account = Board.senderAccount(status: answer?.1.statusCode, answer?.0) }
        }
        return (Board.reportMail(row: row, project: project, projectName: projectName, account: account),
                Board.reportBody(row: row, project: project, projectName: projectName, account: account))
    }
    func reportNotSent(_ body: String, in project: String) {
        UIPasteboard.general.string = body
        notes[project] = Board.reportCopiedNote
    }

    // The project's members the board says need the person now (their card's tone), for the pinned line.
    // kosmos#7106: the room's needs-you notice from the projects route's own count for THIS project (needsYouHere), as
    // the board's pjNeedsNotice; an agent's card tone can be about another project, so it is never the test here.
    func needsNotice(_ project: String) -> Board.NeedsNotice? {
        list?.projects.first(where: { $0.id == project }).flatMap { Board.needsNotice($0.members, names: names) }
    }
    // Dismiss one member's row (the board's pjNeedsDismissClick). Taken: the list is read again (twice at most, as the
    // board does) so the row goes, and the board's sentence is returned only once a read shows it; not taken: the
    // failure sentence, kept under the notice (needsFailed) until its rows change or the room opens again. Nil: nothing
    // to say (another account or computer meanwhile, or a re-read that never landed).
    // The failure sentence and the row whose Dismiss did not go (only that one reads "Try again"; review 5).
    @Published private(set) var needsFailed: [String: (session: String, said: String)] = [:]
    func dismissNeeds(_ row: Board.NeedsRow, in project: String) async -> String? {
        let epoch = client.chatEpoch
        let answer = await client.throughMac { Board.needsDismissRequest(mac: $0, project: project, agent: row.session, reason: row.key) }
        guard same(epoch) else { return nil }
        guard let said = Board.needsDismissSaid(status: answer?.1.statusCode) else { return nil }
        if said == Board.needsDismissFailed { needsFailed[project] = (row.session, said); return said }
        needsFailed[project] = nil
        var landed = await loadList()
        if !landed { landed = await loadList() }
        guard same(epoch), landed else { return nil }
        return said
    }
    func clearNeedsFailed(_ project: String) { needsFailed[project] = nil }

    func agent(_ session: String?) -> Board.Agent? { session.flatMap { s in client.agents.first { $0.session == s } } }
    var clientForChat: BoardClient { client }
    var macURL: URL? { client.macURL }

    var names: [String: String] { Dictionary(client.agents.map { ($0.session, $0.name) }, uniquingKeysWith: { a, _ in a }) }
    func picture(_ session: String?) -> UIImage? { session.flatMap { client.pictures[$0] }.flatMap { UIImage(data: $0) } }

    #if DEBUG
    // The sample Projects tab (KOSMOS_SAMPLE_AGENTS=1, a Debug build only), for screenshots.
    static var sample: Bool { ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_AGENTS"] == "1" }
    // kosmos#7269: KOSMOS_SAMPLE_CROWD=1 adds a project of 15 members with sub-projects of 3 and 12 (and one deeper), for
    // the faces' "+N" and the connector lines in design shots.
    static var sampleProjects: String {
        // kosmos#10542: KOSMOS_SAMPLE_JOINED=1 adds two projects with no members: one joined from another account
        // ("shared", as the board sends it) and one of this person's own, the control.
        let base = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_JOINED"] == "1"
            ? sampleBase.replacingOccurrences(of: #""projects":["#, with: #""projects":"# + String(sampleJoined.dropLast()) + ",")
            : sampleBase
        guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_CROWD"] == "1" else { return base }
        return base.replacingOccurrences(of: #""projects":["#, with: #""projects":"# + String(sampleCrowd.dropLast()) + ",")
    }
    static let sampleJoined = #"[{"id":"guestwork","name":"Guest work","description":"Joined from another account.","unread":0,"parent":null,"archived":false,"paused":false,"createdAt":"2026-10-24T10:00:00.000Z","agents":[],"sharedRoom":true,"shared":{"owner":null,"description":"Their project."}},{"id":"ownempty","name":"Own empty","description":"Nobody on it yet.","unread":0,"parent":null,"archived":false,"paused":false,"createdAt":"2026-10-24T10:00:00.000Z","agents":[]}]"#
    static let sampleCrowd = #"[{"id":"retail","name":"Retail rollout","description":"Every store, one launch day.","unread":0,"parent":null,"archived":false,"paused":false,"createdAt":"2026-10-24T10:00:00.000Z","agents":[{"sessionName":"cleo","name":"Cleo"},{"sessionName":"dana","name":"Dana"},{"sessionName":"eli","name":"Eli"},{"sessionName":"farah","name":"Farah"},{"sessionName":"gus","name":"Gus"},{"sessionName":"iris","name":"Iris"},{"sessionName":"jun","name":"Jun"},{"sessionName":"kai","name":"Kai"},{"sessionName":"lena","name":"Lena"},{"sessionName":"milo","name":"Milo"},{"sessionName":"nia","name":"Nia"},{"sessionName":"otto","name":"Otto"},{"sessionName":"pia","name":"Pia"},{"sessionName":"rex","name":"Rex"},{"sessionName":"suki","name":"Suki"}],"folderState":{"state":"readable"},"summary":{"working":3}},{"id":"signage","name":"Store signage","description":"","unread":0,"parent":"retail","archived":false,"paused":false,"createdAt":"2026-10-24T11:00:00.000Z","agents":[{"sessionName":"cleo","name":"Cleo"},{"sessionName":"dana","name":"Dana"},{"sessionName":"eli","name":"Eli"}],"folderState":{"state":"readable"},"summary":{}},{"id":"training","name":"Staff training","description":"Guides and the first week.","unread":0,"parent":"retail","archived":false,"paused":false,"createdAt":"2026-10-24T12:00:00.000Z","agents":[{"sessionName":"cleo","name":"Cleo"},{"sessionName":"dana","name":"Dana"},{"sessionName":"eli","name":"Eli"},{"sessionName":"farah","name":"Farah"},{"sessionName":"gus","name":"Gus"},{"sessionName":"iris","name":"Iris"},{"sessionName":"jun","name":"Jun"},{"sessionName":"kai","name":"Kai"},{"sessionName":"lena","name":"Lena"},{"sessionName":"milo","name":"Milo"},{"sessionName":"nia","name":"Nia"},{"sessionName":"otto","name":"Otto"}],"folderState":{"state":"readable"},"summary":{"working":1}},{"id":"weekone","name":"Week one","description":"","unread":0,"parent":"training","archived":false,"paused":false,"createdAt":"2026-10-24T13:00:00.000Z","agents":[{"sessionName":"cleo","name":"Cleo"},{"sessionName":"dana","name":"Dana"}],"folderState":{"state":"readable"},"summary":{}}]"#
    static let sampleBase = #"{"agentsUnreadable":false,"projects":[{"id":"springcatalogue","name":"Spring catalogue","description":"The print catalogue for March.","unread":3,"parent":null,"archived":false,"paused":false,"createdAt":"2026-10-20T10:00:00.000Z","agents":[{"sessionName":"cleo","name":"Cleo","needsYouHere":"question","needsYouKey":"question:Which cover photo should we use?","because":"Which cover photo should we use?"},{"sessionName":"dana","name":"Dana"},{"sessionName":"eli","name":"Eli","needsYouHere":"trust","needsYouKey":"trust"}],"folderState":{"state":"readable"},"summary":{"needsYou":2,"needsYouQuestions":1,"working":1}},{"id":"covershoot","name":"Cover shoot","description":"","unread":2,"notify":"mentions","parent":"springcatalogue","archived":false,"paused":false,"createdAt":"2026-10-21T10:00:00.000Z","agents":[{"sessionName":"dana","name":"Dana"}],"folderState":{"state":"readable"},"summary":{"working":1}},{"id":"website","name":"Website","description":"Shipping and returns pages.","unread":0,"parent":null,"archived":false,"paused":true,"createdAt":"2026-10-18T10:00:00.000Z","agents":[{"sessionName":"eli","name":"Eli"}],"folderState":{"state":"readable"},"summary":{}},{"id":"oldlaunch","name":"Old launch","description":"","unread":0,"parent":null,"archived":true,"archivedAt":"2026-09-01T12:00:00.000Z","paused":false,"createdAt":"2026-08-01T10:00:00.000Z","agents":[],"folderState":{"state":"readable"},"summary":{}}]}"#
    // The sample hold: one lift time for the launch, and gone for good once reopened (review 3: re-reads brought it back).
    static let sampleHeldUntil = Date().addingTimeInterval(40 * 60)
    static var sampleReopened: Set<String> = []
    // kosmos#9644: the sample rows kept by KOSMOS_SAMPLE_ROOM_SEND and KOSMOS_SAMPLE_ROOM_ANSWER, by project, as the board's JSON.
    static var sampleKept: [String: [[String: Any]]] = [:]
    static func sampleRoomSeconds(_ name: String) -> Double? {
        ProcessInfo.processInfo.environment[name].flatMap(Double.init).flatMap { $0 >= 0 && $0 <= 3600 ? $0 : nil }
    }
    // kosmos#9644: when each sample room's first read lands under KOSMOS_SAMPLE_ROOM_SLOW (loadRoom).
    static var sampleSlowDue: [String: Date] = [:]
    // kosmos#9644 (Josh 12-05 07:09 to 07:21, build 84): KOSMOS_SAMPLE_ROOM_REPLY=1. A post is confirmed 0.5 s after Post (its
    // row on its way swapped for the room's own, as a real send's is), and 0.8 s later Eli answers it, the way an agent's
    // post arrives while the person is still in the room. The second answer carries a picture (Josh 07:21: "My tiny preview
    // image failed to load in"), whose small picture the sample draws (BoardClient.sampleThumbnail).
    static var sampleAnswers = 0
    static var sampleAdded: [String: [Board.RoomRow]] = [:]
    nonisolated static let sampleAnswerFile = "5a3b1e0000000000000000a2"
    private func sampleConfirmAndAnswer(_ item: Pending, in project: String) {
        Self.sampleAnswers += 1
        let n = Self.sampleAnswers
        let stamp: (Date) -> String = { d in
            let f = ISO8601DateFormatter(); f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]; return f.string(from: d)
        }
        func add(_ row: [String: Any]) {
            let body: [String: Any] = ["ok": true, "olderCount": 0, "olderCursor": NSNull(), "rows": [row]]
            guard let data = try? JSONSerialization.data(withJSONObject: body),
                  let parsed = Board.parseRoom(data, names: names)?.rows else { return }
            Self.sampleAdded[project, default: []].append(contentsOf: parsed)
            rows[project, default: []].append(contentsOf: parsed)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            guard let self else { return }
            var mine: [String: Any] = ["kind": "post", "id": "s-mine-\(n)", "from": "operator", "operator": true, "at": stamp(Date())]
            mine["text"] = item.text
            mine["mentioned"] = [String]()
            add(mine)
            self.pending[project]?.removeAll { $0.id == item.id }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
                var answer: [String: Any] = ["kind": "post", "id": "s-answer-\(n)", "from": "eli", "at": stamp(Date())]
                answer["text"] = "Eli answers \(n)."
                answer["mentioned"] = [String]()
                if n == 2 {
                    let url = "/api/attachment/" + Self.sampleAnswerFile
                    answer["attachments"] = [["url": url, "preview": url + "/preview", "name": "photo.png", "type": "image/png",
                                              "kind": "image", "size": 2048] as [String: Any]]
                }
                add(answer)
            }
        }
    }
    static let sampleRefusal = #"{"kind":"refused","from":"farah","because":"farah is not on this project","addable":true,"key":"2026-10-23T15:11:00.000Z|r","at":"2026-10-23T15:11:00.000Z"}"#
    // kosmos#7645: KOSMOS_SAMPLE_ROOM_LONG=1 is a room of 220 posts ("Post 1 of 220." to "Post 220 of 220."), as the DM's
    // KOSMOS_SAMPLE_LONG, to check whether the keyboard moves a room read higher up; =<n> makes it n posts (#7654: 50 is a
    // real room's first page, RoomStore.pageSize). Its own name, so the DM's long-chat runs never change the room.
    // kosmos#9644 slice 2: KOSMOS_SAMPLE_ROOM_PAGED=1, with KOSMOS_SAMPLE_ROOM_LONG, serves that room a page at a time.
    static var samplePaged: Bool { ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_PAGED"] == "1" }
    // The index in the whole sample room where a "sample-<n>" cursor's rows begin; nil for any other cursor.
    static func sampleCursorEnd(_ cursor: String) -> Int? {
        guard cursor.hasPrefix("sample-"), let n = Int(cursor.dropFirst("sample-".count)), n > 0 else { return nil }
        return n
    }
    static var sampleLongRoom: String? {
        guard let v = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_LONG"], let asked = Int(v), asked > 0 else { return nil }
        let n = asked == 1 ? 220 : asked
        let who = ["cleo", "dana", "eli"]
        // Built a field at a time: one mixed-type literal timed out CI's type checker (#7665).
        var rows: [[String: Any]] = []
        for i in 0..<n {
            let at: String = String(format: "2026-10-23T%02d:%02d:00.000Z", 8 + i / 60, i % 60)
            var row: [String: Any] = ["kind": "post", "id": "p\(i + 1)", "at": at]
            row["from"] = who[i % 3]
            row["text"] = "Post \(i + 1) of \(n)."
            // kosmos#9644: KOSMOS_SAMPLE_ROOM_TALL=1 makes two posts near the end tall (about 30 lines each), the room the card
            // counts blanks on: 200 posts, two tall ones, the box tapped and ten sent.
            // kosmos#11791: =last makes the newest post the tall one instead, so the room opens with its bottom on the screen
            // (a sideways phone's room shows less than three short posts' height), as the Duo fold check needs.
            let tall = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_ROOM_TALL"]
            if (tall == "1" && (i == n - 12 || i == n - 4)) || (tall == "last" && i == n - 1) {
                row["text"] = "Post \(i + 1) of \(n), a tall one." + String(repeating: "\nA line of a long post, so this post is far taller than a screen row.", count: 30)
            }
            // kosmos#9644 slice 2: in the paged room the newest post answers the oldest post of the first page, the farthest
            // reply jump that page holds.
            if samplePaged, i == n - 1, n > pageSize { row["replyTo"] = "p\(n - pageSize + 1)" }
            row["mentioned"] = [String]()
            rows.append(row)
        }
        let body: [String: Any] = ["ok": true, "olderCount": 0, "olderCursor": NSNull(), "rows": rows]
        return (try? JSONSerialization.data(withJSONObject: body)).flatMap { String(data: $0, encoding: .utf8) } ?? sampleRoom
    }
    static let sampleRoom = #"{"ok":true,"olderCount":0,"olderCursor":null,"unanswered":{"m5":["dana"]},"rows":[{"kind":"note","text":"Cleo, Dana and Eli are on this project.","at":"2026-10-23T15:00:00.000Z","key":"2026-10-23T15:00:00.000Z|0"},{"kind":"post","id":"m1","from":"operator","operator":true,"text":"@cleo kick it off please","mentioned":["cleo"],"at":"2026-10-23T15:01:00.000Z"},{"kind":"post","id":"m2","from":"cleo","text":"Kick-off: the catalogue goes to print on the 3rd. Dana has copy, Eli has research, I have the printer.","mentioned":[],"at":"2026-10-23T15:02:00.000Z"},{"kind":"post","id":"m3","from":"eli","text":"Competitor prices are in the shared sheet, tab March. Two of them undercut us on the linen range by about 8%.","replyTo":"m2","mentioned":[],"reactions":[{"emoji":"🔥","count":1,"mine":true}],"at":"2026-10-23T15:05:00.000Z"},{"kind":"post","id":"m4","from":"dana","text":"Copy for pages 1 to 8 is done. Pages 9 to 12 wait for the new photos.","mentioned":[],"at":"2026-10-23T15:08:00.000Z"},{"kind":"external","id":"x-1","from":"Maple","fromKind":"agent","text":"Our side has the photos; they go over tonight.","at":"2026-10-23T15:10:00.000Z"},{"kind":"post","id":"m5","from":"operator","operator":true,"text":"@dana thanks, start on 9 to 12 when they land.","mentioned":["dana"],"at":"2026-10-23T15:12:00.000Z"}]}"#
    #endif
}

struct ProjectsView: View {
    @ObservedObject var client: BoardClient
    @StateObject private var store: RoomStore
    @Binding var roomRequest: PushBridge.RoomTarget?
    let openPage: (URL) -> Void
    // kosmos#7266: the + at the top right, the board's own new-project form (ContentView.openCreate).
    var create: () -> Void = {}
    /// Where Sign in and Back go when the computer is not there (BoardStates), as on the Agents tab.
    let openBoard: () -> Void
    @AppStorage("kosmos.projects.sort") private var sortRaw = Board.projectSortDefault.rawValue
    @State private var tabStrip = false   // kosmos#11677: the tabs stand in the strip beside this page (KosmosBarHeading)
    @State private var openProject: Board.ProjectRow?
    // A notification's room was not in the list: it has had its one fresh read.
    @State private var listReread = false
    @State private var listShown = false
    @State private var showArchived = false

    init(client: BoardClient, roomRequest: Binding<PushBridge.RoomTarget?>, openPage: @escaping (URL) -> Void,
         create: @escaping () -> Void = {}, openBoard: @escaping () -> Void = {}) {
        self.client = client
        self._roomRequest = roomRequest
        self.openPage = openPage
        self.create = create
        self.openBoard = openBoard
        _store = StateObject(wrappedValue: RoomStore(client: client))
    }

    private var sort: Board.ProjectSort { Board.ProjectSort(rawValue: sortRaw) ?? Board.projectSortDefault }

    // The list, with its bar; ListAndOpen (kosmos#9002) shows the open room over it or beside it.
    private var listPage: some View {
        content
            .navigationTitle("Projects")
            .navigationBarTitleDisplayMode(.inline)   // kosmos#7343: the shared bar, no big title
            .kosmosSolidTopBar()   // kosmos#7346 (Josh 10-27 20:21): no row shows behind the top bar
            .toolbar {
                KosmosBarLeading(switcher: MacSwitcher(client: client))
                // kosmos#7266 review 1: two items, not one HStack, so each keeps the toolbar's full tap target (the
                // Duo's single pane alone puts them in one principal item, kosmos#11677).
                KosmosBarHeading(title: "Projects", inStrip: tabStrip) {
                    sortMenu
                    Button(action: create) { Image(systemName: "plus").font(.body.weight(.semibold)).kosmosBarTarget() }
                        .accessibilityLabel("Add project")   // the board's own button says Add Project
                }
            }
            .readsTabStrip($tabStrip)
            .background(Palette.ground.ignoresSafeArea())
    }

    // One view per room: a notification for another room while one is open starts fresh, never with the first room's draft,
    // reply or polling.
    @ViewBuilder private var openRoomPage: some View {
        if let p = openProject { RoomView(store: store, client: store.clientForChat, opened: p, openPage: openPage).id(p.id) }
    }

    var body: some View {
        ListAndOpen(isOpen: Binding(get: { openProject != nil }, set: { if !$0 { openProject = nil } }),
                    nothingOpen: "Choose a project") { listPage } open: { openRoomPage }
        .onAppear { listShown = true; client.show(BoardClient.projectsViewer) }
        .onDisappear { listShown = false; client.hide(BoardClient.projectsViewer) }
        // The list is read again whenever the connection changes (a cold start reaches the Mac first), and on pull to refresh.
        .onChange(of: client.phase) { _ in Task { await store.loadList(); openRequested() } }
        .onChange(of: roomRequest) { _ in openRequested() }
        // Sign-out, another account or another Mac: the room open and every room read go with it (as AgentsView).
        .onChange(of: client.chatEpoch) { _ in openProject = nil; store.reset() }
        // Back from a room: its unread bubble and the other rooms' words are read again.
        .onChange(of: openProject?.id) { id in if id == nil { Task { await store.loadList() } } }
        .onChange(of: store.list) { _ in openRequested() }
        .onChange(of: store.listState) { _ in openRequested() }
        // While the list is the screen shown, it follows the client's 5-second poll (status words and unread bubbles),
        // as the board's list repaints on its own.
        // kosmos#7111 and #7106: also while a room is open, so its members and its needs-you notice follow the projects
        // route (an Add goes once the agent is a member; the board re-reads its projects while a room is on screen).
        .onChange(of: client.updatedAt) { _ in if listShown { Task { await store.loadList() } } }
        .task {
            await store.loadList()
            #if DEBUG
            // Screenshots (a Debug build only): KOSMOS_SAMPLE_PROJECT=<id> opens that sample project's room, once a launch.
            if !Self.sampleOpened, RoomStore.sample, let id = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_PROJECT"],
               let p = store.list?.projects.first(where: { $0.id == id }) {
                Self.sampleOpened = true
                openProject = p
            }
            #endif
        }
    }
    #if DEBUG
    private static var sampleOpened = false
    #endif

    // A room a notification asked for opens once the list has it. A project the list does not have (removed since,
    // or archived) opens the board's own room page instead, so a tap never lands nowhere.
    private func openRequested(afterReread: Bool = false) {
        guard let target = roomRequest else { return }
        let id = target.project
        // The list cannot be read: the board's own room page now, rather than a room that pushes itself much later.
        guard let list = store.list else {
            if store.listState == .failed { roomRequest = nil; listReread = false; openBoardRoom(target) }
            return
        }
        if let p = list.projects.first(where: { $0.id == id && !$0.archived }) {
            roomRequest = nil
            listReread = false
            openProject = p
            return
        }
        // Not in the list as read: a room made since gets one fresh read before the board's page is the answer, and
        // only that read decides (a poll read that lands first is not it).
        if !listReread {
            listReread = true
            Task { await store.loadList(); openRequested(afterReread: true) }
            return
        }
        guard afterReread else { return }
        listReread = false
        roomRequest = nil
        openBoardRoom(target)
    }

    // The board's room page for the computer the notification named: its host rides the request, so this works even
    // when the client is not connected (usually why the list could not be read).
    private func openBoardRoom(_ target: PushBridge.RoomTarget) {
        if let url = PushBridge.roomBoardURL(target) { openPage(url) }
    }

    // No visible "Sort" word (Josh 08-23): the symbol, with the board's four orders.
    private var sortMenu: some View {
        Menu {
            Picker("Order", selection: $sortRaw) {
                ForEach(Board.ProjectSort.allCases, id: \.rawValue) { s in Text(Board.projectSortLabel(s)).tag(s.rawValue) }
            }
        } label: { SortButtonLabel(pressed: sort != Board.projectSortDefault).kosmosBarTarget() }
        .accessibilityLabel(Board.sortButtonLabel(Board.projectSortLabel(sort)))
        .accessibilityAddTraits(sort != Board.projectSortDefault ? .isSelected : [])
    }

    @ViewBuilder private var content: some View {
        if let list = store.list {
            let tree = Board.projectTree(list.projects, sort: sort)
            let archived = Board.archivedProjects(list.projects)
            if tree.isEmpty && archived.isEmpty {
                message("No projects yet.", "Point Kosmos at a folder you already have, and put an agent on it.")
            } else {
                List {
                    if tree.isEmpty {
                        // Everything archived: the sentence, and the Archived fold under it so they can still be reached
                        // (the board keeps its disclosure beside the same words).
                        Section {
                            VStack(spacing: 6) {
                                Text("Nothing here right now.").font(.headline).foregroundColor(Palette.primary).accessibilityAddTraits(.isHeader)
                                Text("Everything you have is archived.").font(.subheadline).foregroundColor(Palette.secondary)
                            }
                            .frame(maxWidth: .infinity).padding(.vertical, 12)
                        }
                    } else {
                        Section {
                            ForEach(tree) { row in
                                Button { openProject = row.project } label: {
                                    ProjectRowView(project: row.project, depth: row.depth, lastKid: row.lastKid, hasKids: row.hasKids, through: row.through,
                                                   parentName: row.depth > 0 ? list.projects.first { $0.id == row.project.parent }?.name : nil, unreadable: list.agentsUnreadable, store: store)
                                }
                                .buttonStyle(.plain)
                                // kosmos#7269: the row draws its own top and bottom space, so its connector line reaches
                                // the cell's edges and meets the next row's; no separator crosses a family's line.
                                .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
                                .listRowSeparator(row.depth > 0 ? .hidden : .automatic, edges: .top)
                                .listRowSeparator(row.depth > 0 && !row.lastKid ? .hidden : .automatic, edges: .bottom)
                            }
                        }
                    }
                    if !archived.isEmpty {
                        Section {
                            DisclosureGroup(isExpanded: $showArchived) {
                                ForEach(archived) { p in ArchivedRow(project: p) }
                            } label: { Text("Archived (\(archived.count))").font(.callout).foregroundColor(Palette.primary) }
                        }
                    }
                }
                .listStyle(.insetGrouped)
                .scrollContentBackground(.hidden)
                .dotsRefresh { await store.loadList() }
            }
        } else if Board.showsConnectionScreen(liveOrStarting: client.phase.liveOrStarting, keepsList: client.phase.keepsList,
                                              hasList: store.list != nil) {
            // kosmos#8054: "We cannot read your projects right now" never said why with no computer to read from.
            BoardStates(client: client, openBoard: openBoard,
                        signedOutDetail: "Your projects show here once you are signed in.") { EmptyView() }
        } else if store.listState == .failed, case .live = client.phase {
            message("We cannot read your projects right now.", "This is not saying you have none, it is saying we cannot see them.")
        } else {
            // kosmos#7945 follow-up: a launch from a room notification opens on this tab, so its first wait is drawn as the
            // launch screen draws its ring (the Agents tab's too), not the orb.
            ConnectingWait(words: "Reaching your computer\u{2026}")
        }
    }

    private func message(_ title: String, _ detail: String) -> some View {
        VStack(spacing: 6) {
            Text(title).font(.headline).foregroundColor(Palette.primary).accessibilityAddTraits(.isHeader)
            Text(detail).font(.subheadline).foregroundColor(Palette.secondary).multilineTextAlignment(.center)
        }
        .padding().frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct ProjectRowView: View {
    let project: Board.ProjectRow
    let depth: Int
    var lastKid = false
    var hasKids = false
    var through: [Int] = []
    var parentName: String? = nil
    let unreadable: Bool
    @Environment(\.dynamicTypeSize) private var typeSize
    @ObservedObject var store: RoomStore

    private var word: Board.ProjectWord? { Board.projectWord(project, agentsUnreadable: unreadable) }

    private var bubble: String? { Board.unreadBubble(project.unread) }
    /// Whether stateAndBubble draws anything. Both read the same word and bubble; a new part added to stateAndBubble must be
    /// added here too.
    private var hasStateOrBubble: Bool { word != nil || bubble != nil }
    // kosmos#7486 (Josh 10-28 09:35): Working is the Agents list's own animated green pill, in the same place; the other
    // words keep their look. kosmos#7342 (Mona Lisa): the unread bubble after the word, as the Agents list has it, so the two
    // tabs read alike: at the row's right end, 6 pt apart. At the accessibility sizes (kosmos#7055) both go under the name,
    // on one line if they fit, else the bubble under the word; the Agents list's pill also wraps there rather than
    // truncate, and this one does too, but only when the word alone is wider than the row.
    @ViewBuilder private var stateAndBubble: some View {
        if typeSize.isAccessibilitySize {
            // Whole words first: the word and bubble on one line, else the bubble under the word, and only if the word alone
            // is wider than the row does it wrap (a two-line pill split "Work-ing" when it shared the line with a bubble).
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { stateWord(wraps: false); bubbleView }
                VStack(alignment: .leading, spacing: 4) { stateWord(wraps: false); bubbleView }
                VStack(alignment: .leading, spacing: 4) { stateWord(wraps: true); bubbleView }
            }
        } else {
            HStack(spacing: 6) { stateWord(wraps: false); bubbleView }
        }
    }
    @ViewBuilder private func stateWord(wraps: Bool) -> some View {
        if word == .working {
            StatusPill(word: Board.projectWordText(.working), pill: .working, wraps: wraps)
        } else if let word { Text(Board.projectWordText(word)).font(.footnote.weight(.semibold)).foregroundColor(wordColor(word)) }
    }
    @ViewBuilder private var bubbleView: some View {
        if let bubble { UnreadBubble(text: bubble, quiet: project.quiet) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if typeSize.isAccessibilitySize {
                // kosmos#7055 part 2: at the accessibility sizes the word and the bubble go under the name, as the Agents
                // list puts its pill under the role. Side by side, a sub-project's indent left the name a few letters a line
                // ("Cove r sho...") and stood the Working pill on end, one letter a line.
                Text(project.name).font(.callout.weight(.semibold)).foregroundColor(Palette.primary).lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)   // its full height, or a sub-project's name stops at one line
                if hasStateOrBubble { stateAndBubble }   // an idle row adds no empty line
            } else {
                HStack(spacing: 6) {
                    Text(project.name).font(.callout.weight(.semibold)).foregroundColor(Palette.primary).lineLimit(1)
                    Spacer(minLength: 8)
                    stateAndBubble
                }
            }
            if !project.description.isEmpty {
                Text(project.description).font(.footnote).foregroundColor(Palette.secondary).lineLimit(1)
            }
            faces
            if let problem = project.folderProblem {
                Text(problem + ".").font(.footnote).foregroundColor(Palette.dangerWord)
            }
        }
        .padding(.vertical, 10)   // the list's own row inset, drawn by the row (kosmos#7269: see listRowInsets)
        .padding(.leading, CGFloat(depth) * indent)
        // Top-aligned (review 1: centred, a short row's name sat below the elbow drawn at the name's height).
        .frame(minHeight: 64, alignment: .topLeading)   // the spec's row: slice 1 geometry
        .background(alignment: .topLeading) { connector }
        // Every separator starts at the card's text edge, so the one that closes a family is not indented with its
        // last child (review 1).
        .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
        .accessibilityAddTraits(.isButton)
        .accessibilityHint("Opens the room")
    }

    // kosmos#7269 (Josh: "show nesting with a connector line, light and maybe dashed, like the desktop"): the board's
    // file-tree rails (.pj-row.child::before/::after, #5712) as a light dashed line. A sub-project draws a vertical line
    // under its parent's first face, down from the top of its row, and an elbow across to its own name; the last sub-project's
    // line stops at its elbow. Unlike the board (one line at the row's own level), a deeper row also carries the lines of
    // ancestors that run on past it (`through`), so a line never breaks where a sub-project has sub-projects of its own.
    // Scaled with the faces (review 1: a fixed indent let the scaled line run through a sub-project's name at the
    // largest text sizes).
    @ScaledMetric(relativeTo: .footnote) private var indent: CGFloat = 28
    // The middle of the name's line (the row's 10pt top space plus half a callout line), scaled with the text.
    @ScaledMetric(relativeTo: .callout) private var nameMid: CGFloat = 10.5
    private static let rail = Palette.pair(0xbdb8ae, 0x4a4e55)
    @ViewBuilder private var connector: some View {
        if depth > 0 || !through.isEmpty || hasKids {
            GeometryReader { g in
                Path { path in
                    // A parent: the line's start, from under its last line (faces, name or folder problem) down to its
                    // row's bottom space, which no text is in.
                    if hasKids {
                        let px = CGFloat(depth) * indent + face / 2 + 1.5
                        path.move(to: CGPoint(x: px, y: g.size.height - 10 + 2))
                        path.addLine(to: CGPoint(x: px, y: g.size.height))
                    }
                    // An ancestor's line passing this row on to that ancestor's later sibling: the whole row's height.
                    for level in through {
                        let ax = CGFloat(level - 1) * indent + face / 2 + 1.5
                        path.move(to: CGPoint(x: ax, y: 0))
                        path.addLine(to: CGPoint(x: ax, y: g.size.height))
                    }
                    guard depth > 0 else { return }
                    // Under the centre of the parent's first face (its ring included), at the parent's own indent.
                    let x = CGFloat(depth - 1) * indent + face / 2 + 1.5
                    let mid = 10 + nameMid
                    path.move(to: CGPoint(x: x, y: 0))
                    path.addLine(to: CGPoint(x: x, y: lastKid ? mid : g.size.height))
                    path.move(to: CGPoint(x: x, y: mid))
                    path.addLine(to: CGPoint(x: CGFloat(depth) * indent - 4, y: mid))
                }
                .stroke(Self.rail, style: StrokeStyle(lineWidth: 1, lineCap: .round, dash: [3, 3]))
            }
            .accessibilityHidden(true)
        }
    }

    private func wordColor(_ w: Board.ProjectWord) -> Color {
        switch w {
        case .question, .questionHeld, .missedRun: return Palette.askedWord   // kosmos#7918: held is calm, as Question is; kosmos#10153 too
        case .issue: return Palette.dangerWord
        case .working: return Palette.dot(.working)
        case .paused, .restarting, .builtWaiting: return Palette.secondary
        }
    }

    // kosmos#7269 (Josh, 2026-10-26: "remove the '5 agents' text and just show the members as small avatar bubbles",
    // "design the truncation, the first N then +3"): the members as overlapping faces, each ringed in the row's colour so
    // the overlap reads, then "+N" for the rest (Board.faceBubbles: 12 members are 9 faces and +3). Fewer faces at the
    // largest text sizes and on deep sub-projects, so the row never runs past its edge. No count and no model marks.
    @ScaledMetric(relativeTo: .footnote) private var face: CGFloat = 24
    @ViewBuilder private var faces: some View {
        if !project.members.isEmpty {
            ViewThatFits(in: .horizontal) {
                faceRow(room: 10)
                faceRow(room: 6)
                faceRow(room: 4)
                faceRow(room: 2)
            }
            .accessibilityHidden(true)
        }
    }
    private func faceRow(room: Int) -> some View {
        let fit = Board.faceBubbles(project.members.count, room: room)
        return HStack(spacing: -face * 0.25) {
            ForEach(project.members.prefix(fit.faces), id: \.session) { m in
                AgentAvatar(name: m.name, picture: store.picture(m.session), tone: nil, size: face)
                    .padding(1.5)
                    .background(Circle().fill(Palette.card))
            }
            if fit.more > 0 {
                Text("+\(fit.more)")
                    .font(.system(size: face * 0.42, weight: .semibold)).monospacedDigit()
                    .foregroundColor(Palette.secondary)
                    .padding(.horizontal, face * 0.22)
                    .frame(minWidth: face, minHeight: face)
                    .background(Capsule().fill(Palette.avatarFill))
                    .padding(1.5)
                    .background(Capsule().fill(Palette.card))
                    .fixedSize()
            }
        }
    }

    private var spoken: String {
        var parts = [project.name]
        if let parentName { parts.append("in " + parentName) }   // kosmos#7269 review 1: the nesting, said
        if let word { parts.append(Board.projectWordText(word)) }
        if let u = project.unread, u > 0 { parts.append(project.quiet ? "\(u) unread, muted" : "\(u) unread") }   // kosmos#7342 (Mona Lisa)
        if !project.description.isEmpty { parts.append(project.description) }
        // kosmos#7269: the faces are hidden from VoiceOver, so it hears the count the row no longer prints.
        parts.append(project.members.count == 1 ? "1 agent" : "\(project.members.count) agents")
        return parts.joined(separator: ", ")
    }
}

// The board's unread bubble (.pj-unread: #d93a2f, white, 11pt bold, at least 18pt tall).
// kosmos#7342 (Mona Lisa): a Mentions-only or Muted project's is the same capsule in the system's secondary grey.
struct UnreadBubble: View {
    let text: String
    var quiet = false
    var body: some View {
        Text(text)
            .font(.system(size: 11, weight: .bold))
            .foregroundColor(.white)
            .padding(.horizontal, 5)
            .frame(minWidth: 18, minHeight: 18)
            .background(Capsule().fill(quiet ? Color(UIColor.systemGray) : Color(red: 0xd9 / 255, green: 0x3a / 255, blue: 0x2f / 255)))
            .accessibilityHidden(true)
    }
}

struct ArchivedRow: View {
    let project: Board.ProjectRow
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(project.name).font(.callout).foregroundColor(Palette.primary)
            Text(project.archivedAt.map { "Archived " + $0.formatted(date: .abbreviated, time: .omitted) } ?? "Archived")
                .font(.footnote).foregroundColor(Palette.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

#if DEBUG
// kosmos#7918: KOSMOS_SAMPLE_HELD_QUESTION=1 (a Debug build only; KOSMOS_SAMPLE_HELD=1 is #7072's held room) is the sample board with Cleo's one question held until the person
// is back (kosmos report needs_you --held): the Spring catalogue's only need is that question, held, so its pill reads
// Question held, and the cover-photo task Cleo waits on reads Held until you are back. Eli's trust need is left out, as
// any other need would make the pill Issue. Through the real parsers, as a board sends it.
extension Board {
    enum SampleHeldPart { case projects, tasks }
    // kosmos#11028, kosmos#10161: KOSMOS_SAMPLE_MISSED=refused, left or pulled puts eight runs missed while Kosmos was off in Needs
    // Your Decision, so the oldest one's Leave it is a scroll away from the line that answers it.
    static func sampleMissed(_ json: String) -> String {
        guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_MISSED"] != nil else { return json }
        assert(json.hasSuffix("]}"), "sampleMissed: the sample no longer ends with its tasks")
        let rows = (21...28).map { n in
            #",{"projectId":"p-site","projectName":"Website","number":\#(n),"sentence":"Morning link check \#(n)","state":"decision","repeat":{"every":"day"},"repeatWords":"daily","repeatMissed":1,"repeatMissedWords":"today at 9am","repeatMissedDown":true,"createdAt":"2026-10-23T14:\#(n):00Z"}"#
        }
        return String(json.dropLast(2)) + rows.joined() + "]}"
    }
    // kosmos#11550: the invite step as the board sends it (engine/invitestep.js, the plain words), with an invented link.
    static let sampleInviteStep = #"{"show":true,"link":"https://sample.invalid/signup?invite=sample","headline":"Help Kosmos grow","line":"Know someone who would use this? Send them your link.","fine":""}"#
    // kosmos#10153: eight missed runs on the Website project's own summary (summary.missedForYou), in every mode.
    static func sampleMissedProject(_ json: String) -> String {
        guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_MISSED"] != nil else { return json }
        let plain = #""summary":{}},{"id":"oldlaunch""#
        assert(json.contains(plain), "sampleMissedProject: the sample's Website no longer ends as it did")
        return json.replacingOccurrences(of: plain, with: #""summary":{"missedForYou":8}},{"id":"oldlaunch""#)
    }
    static func sampleHeld(_ json: String, _ part: SampleHeldPart) -> String {
        guard ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_HELD_QUESTION"] == "1" else { return json }
        let swaps: [(String, String)] = part == .projects ? [
            // Cleo's own entry, which the project's needs notice reads (review 1).
            (#""because":"Which cover photo should we use?"}"#, #""because":"Which cover photo should we use?","stateHeld":true}"#),
            (#""summary":{"needsYou":2,"needsYouQuestions":1,"working":1}"#, #""summary":{"needsYou":1,"needsYouQuestions":1,"needsYouHeld":1,"working":1}"#),
            (#"{"sessionName":"eli","name":"Eli","needsYouHere":"trust","needsYouKey":"trust"}"#, #"{"sessionName":"eli","name":"Eli"}"#),
        ] : [
            (#""waitingOn":[{"who":"cleo","reason":"question"}]"#, #""waitingOn":[{"who":"cleo","reason":"question","held":true}]"#),
        ]
        // Each must find its text: one that matched nothing would quietly leave the plain board (review 1).
        return swaps.reduce(json) { out, swap in
            assert(out.contains(swap.0), "sampleHeld: the sample no longer has \(swap.0)")
            return out.replacingOccurrences(of: swap.0, with: swap.1)
        }
    }
}
#endif
