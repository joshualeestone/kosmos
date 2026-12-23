import Foundation
#if canImport(WidgetKit)
import WidgetKit
#endif

// kosmos#11095 (Mona Lisa's call, 12-21; the 12-14 mock-ups): the Home Screen widget's team, written by the app on every
// read of the board and read by the widget extension (KosmosWidget), which never asks the computer itself. It is kept in
// the keychain group the app already shares with its extensions (SessionKeychain.widgetTeam), so the widget needs no
// sign-in and no App Group. The widget's reader is KosmosWidget/TeamWidgetLogic.swift; ios/LogicTests/run-widget.sh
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
            .prefix(maxAgents).map(\.row)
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

    static func same(_ p: Payload, asKept text: String?) -> Bool {
        guard let text, let kept = try? JSONDecoder().decode(Payload.self, from: Data(text.utf8)) else { return false }
        return same(p, as: kept)
    }

    // The team this launch last handed to the keychain, so an unchanged board costs one comparison on the main thread and
    // nothing more. Nil at launch and after forget(). Read and written on the main thread only.
    private static var lastWritten: Payload?

    // The keychain and the widget reload, kept off the main thread: the board is read every 5 s, and a keychain call
    // there waits on the system's keychain service, which kept a busy phone's taps and keyboard waiting (#11660's UI-test
    // reds, 12-22). One serial queue, so a sign-out's delete never lands before a write that was asked for earlier.
    private static let keychain = DispatchQueue(label: "io.kosmos.app.widget-team", qos: .utility)

    // The app's hook (BoardClient.teamShown, set at launch): nil agents is a sign-out or another account or computer, and
    // the widget forgets the team. Written, and the widget reloaded, only when what it shows changed.
    static func publish(agents: [Board.Agent]?, waiting: Int?) {
        assert(Thread.isMainThread, "WidgetSnapshot.publish off the main thread")
        guard let agents else { forget(); return }
        let p = payload(agents: agents, waiting: waiting, at: Date())
        if let last = lastWritten, same(p, as: last) { return }
        let first = lastWritten == nil
        lastWritten = p
        keychain.async {
            // The first read of a launch: a team the widget already shows (kept from the last launch) is not written again.
            if first, same(p, asKept: SessionKeychain.widgetTeam.load()) { return }
            guard let text = encode(p), SessionKeychain.widgetTeam.save(text) else { return }
            reload()
        }
    }

    static func forget() {
        assert(Thread.isMainThread, "WidgetSnapshot.forget off the main thread")
        lastWritten = nil
        keychain.async {
            SessionKeychain.widgetTeam.delete()
            reload()
        }
    }

    private static func reload() {
        #if canImport(WidgetKit) && canImport(UIKit)
        WidgetCenter.shared.reloadTimelines(ofKind: kind)
        #endif
    }
}
