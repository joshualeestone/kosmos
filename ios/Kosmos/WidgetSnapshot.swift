import Foundation
#if canImport(WidgetKit)
import WidgetKit
#endif

// kosmos#11095 (Mona Lisa's call, 12-21; the 12-14 mock-ups): the Home Screen widget's team, written by the app on every
// read of the board and read by the widget extension (KosmosWidget), which never asks the computer itself. It is kept in
// a keychain group only the app and the widget hold (SessionKeychain.widgetTeam, kosmos-relay#1131), so the widget needs
// no sign-in and no App Group. The widget's reader is KosmosWidget/TeamWidgetLogic.swift; ios/LogicTests/run-widget.sh
// checks that what this writes, that reads.
//
// The form, kept small (a keychain item, not a file): {"v":1,"at":<seconds since 1970>,"waiting":N,"agents":[{"n":name,
// "s":"you"|"working"|"quiet","l":line}]}. "you" is waiting on the person (the board's needs-you and asked tones, gold on
// the widget), "working" green, "quiet" grey. Agents waiting on the person first, then working, then quiet, in the
// board's own order within each; at most `maxAgents`, each line at most `maxLine` characters.
enum WidgetSnapshot {
    static let version = 1
    static let kind = "KosmosTeam"   // the widget's kind (KosmosWidget/KosmosWidget.swift), whose timeline a change reloads
    static let maxAgents = 12
    static let maxLine = 60
    // Only the medium widget shows lines, for its first rows (TeamWidget.shownInMedium); the rest are kept without one.
    static let linesKept = 3
    // The widget says when the app last read the board ("As of"), so a team that has not changed is still written again
    // once it is this old, and the time it shows is never older than this while the app is reading.
    static let refreshAfter: TimeInterval = 15 * 60

    struct Row: Codable, Equatable { let n: String; let s: String; let l: String }
    struct Payload: Codable, Equatable { let v: Int; let at: Double; let waiting: Int; let agents: [Row] }

    static func status(_ a: Board.Agent) -> String {
        switch Board.tone(a) {
        case .needsYou, .asked: return "you"
        case .working: return "working"
        case .quiet: return "quiet"
        }
    }

    // The line under the name: why it waits (the Mac's own reason) or what it is working on, else the board's word for
    // its state, as the Agents list says it.
    static func line(_ a: Board.Agent) -> String {
        let said: String?
        switch status(a) {
        case "you": said = a.needsReason
        case "working": said = a.task
        default: said = nil
        }
        let text = (said?.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap { $0.isEmpty ? nil : $0 } ?? Board.toneWord(a)
        let flat = text.split(whereSeparator: \.isNewline).joined(separator: " ")
        return flat.count > maxLine ? String(flat.prefix(maxLine - 1)) + "…" : flat
    }

    static func payload(agents: [Board.Agent], waiting: Int?, at: Date) -> Payload {
        let rank = ["you": 0, "working": 1, "quiet": 2]
        let rows = agents.enumerated()
            .map { (i: $0.offset, row: Row(n: $0.element.name, s: status($0.element), l: line($0.element))) }
            .sorted { (rank[$0.row.s] ?? 3, $0.i) < (rank[$1.row.s] ?? 3, $1.i) }
            .prefix(maxAgents).enumerated().map { $0.offset < linesKept ? $0.element.row : Row(n: $0.element.row.n, s: $0.element.row.s, l: "") }
        // The board's own count when it sent one; else the agents waiting on the person, as the widget would count them.
        let count = waiting ?? agents.filter { status($0) == "you" }.count
        return Payload(v: version, at: at.timeIntervalSince1970.rounded(), waiting: max(0, count), agents: Array(rows))
    }

    static func encode(_ p: Payload) -> String? {
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys]
        return (try? e.encode(p)).flatMap { String(data: $0, encoding: .utf8) }
    }

    // Whether `kept` already shows what `p` would: the same count and agents, written less than `refreshAfter` before `p`.
    static func same(_ p: Payload, as kept: Payload) -> Bool {
        kept.v == p.v && kept.waiting == p.waiting && kept.agents == p.agents && p.at >= kept.at && p.at - kept.at < refreshAfter
    }

    // An agent's line follows its work and can change between any two reads; a change only there is written at most
    // once every `lineRefreshAfter`. A change to the count, a name or a state is written at once.
    static let lineRefreshAfter: TimeInterval = 60
    static func onlyLines(_ p: Payload, since kept: Payload) -> Bool {
        kept.v == p.v && kept.waiting == p.waiting && kept.agents.map { [$0.n, $0.s] } == p.agents.map { [$0.n, $0.s] }
            && p.at >= kept.at && p.at - kept.at < lineRefreshAfter
    }

    static func same(_ p: Payload, asKept text: String?) -> Bool {
        guard let text, let kept = try? JSONDecoder().decode(Payload.self, from: Data(text.utf8)) else { return false }
        return same(p, as: kept)
    }

    // The team this launch last gave the store, so an unchanged board costs one comparison here and nothing more. Nil at
    // launch and after forget(). Main thread only. Set before the save is tried, so a save that fails is tried again only
    // when the team changes or refreshAfter passes.
    private(set) static var lastWritten: Payload?
    // Counts forget()s, so a first read's check that comes back after one never sets lastWritten. Main thread only.
    private static var forgets = 0
    // kosmos#11785: true once forget() has asked the store to forget and nothing has been written since, so a signed-out
    // (401) or refused (403) board, which calls forget() on every read, deletes the item and reloads the widget once, not
    // every 5 s. False at launch, so the first forget() of a launch always reaches the store, and false again after a
    // delete that failed. Main thread only.
    private(set) static var knownEmpty = false

    // Where the team is kept, and how the widget is told: the keychain item and WidgetKit in the app, an in-memory copy
    // in ios/LogicTests/widget, which runs publish and forget against it. Read on the writer queue only.
    struct Store {
        var load: () -> String?
        var save: (String) -> Bool
        var delete: () -> Bool   // whether the team is gone afterwards
        var reload: () -> Void
    }
    static var store = Store(load: { SessionKeychain.widgetTeam.load() }, save: { SessionKeychain.widgetTeam.save($0) },
                             delete: { SessionKeychain.widgetTeam.remove() }, reload: reloadWidget)

    // The store's work runs here, off the main thread, which reads the board every 5 s. One serial queue: a write and
    // a later forget land in the order they were asked for.
    static let writer = DispatchQueue(label: "io.kosmos.app.widget-team", qos: .utility)

    // Whether a launch forgets the kept team: the first launch after an install cleared it (kosmos#11095), or no sign-in
    // is held (kosmos-relay#1131: a sign-out on an earlier build, which could not reach the widget's group, left it). A
    // locked phone or any other unclear answer forgets nothing.
    static func forgetsAtLaunch(_ outcome: FreshInstall.Outcome?, session: FreshInstall.Held) -> Bool {
        outcome == .cleared || session == .absent
    }

    // The app's hook (BoardClient.teamShown, set at launch): nil agents is a sign-out or another account or computer, and
    // the widget forgets the team. Written, and the widget reloaded, only when what it shows changed.
    static func publish(agents: [Board.Agent]?, waiting: Int?) {
        assert(Thread.isMainThread, "WidgetSnapshot.publish off the main thread")
        guard let agents else { forget(); return }
        let p = payload(agents: agents, waiting: waiting, at: Date())
        if let last = lastWritten, same(p, as: last) || onlyLines(p, since: last) { return }
        let first = lastWritten == nil, asked = forgets
        lastWritten = p
        knownEmpty = false   // a team is about to be kept (or is kept already), so the next forget() must reach the store
        writer.async {
            // The first read of a launch: a team the store already keeps is not written again, and its own time stays
            // the one refreshAfter counts from.
            if first, let text = store.load(), let kept = try? JSONDecoder().decode(Payload.self, from: Data(text.utf8)),
               same(p, as: kept) {
                DispatchQueue.main.async { if forgets == asked, lastWritten == p { lastWritten = kept } }
                return
            }
            guard let text = encode(p), store.save(text) else { NSLog("[Widget] the team could not be kept"); return }
            store.reload()
        }
    }

    static func forget() {
        assert(Thread.isMainThread, "WidgetSnapshot.forget off the main thread")
        lastWritten = nil
        forgets += 1
        if knownEmpty { return }
        knownEmpty = true
        writer.async {
            // A delete that did not take (a phone not unlocked since it started) is tried again by the next forget(). At
            // worst that is one more delete of an item already gone.
            if !store.delete() { DispatchQueue.main.async { knownEmpty = false } }
            store.reload()
        }
    }

    private static func reloadWidget() {
        #if canImport(WidgetKit) && canImport(UIKit)
        WidgetCenter.shared.reloadTimelines(ofKind: kind)
        #endif
    }
}
