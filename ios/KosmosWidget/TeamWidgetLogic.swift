import Foundation

// kosmos#11095: what the Home Screen widget shows, from the team the app keeps for it (Kosmos/WidgetSnapshot.swift, the
// writer, which documents the form). No WidgetKit or SwiftUI here, so ios/LogicTests/run-widget.sh compiles this file with
// the app's writer on a Mac and checks that what one writes, the other reads.
enum TeamWidget {
    static let keychainService = "io.kosmos.app.coordinator-session"   // SessionKeychain's service
    static let keychainAccount = "widget-team"                         // SessionKeychain.widgetTeam
    // The Info.plist key, as the app reads it (kosmos-relay#1131).
    static let widgetGroupKey = "KosmosWidgetKeychainGroup"
    static let kind = "KosmosTeam"   // WidgetSnapshot.kind: the app reloads this timeline by it
    static let version = 1
    static let shownInSmall = 4    // portraits in the small widget
    static let shownInMedium = 3   // rows in the medium widget: two lines each, so a fourth would not fit its height
    // The app rewrites the team at least every 15 minutes while it reads the board (WidgetSnapshot.refreshAfter). Older
    // than this, the app has not read it for a while, and the widget says how old it is instead of passing it off as now.
    static let oldAfter: TimeInterval = 60 * 60

    struct Row: Decodable, Equatable { let n: String; let s: String; let l: String }
    struct Team: Decodable, Equatable { let v: Int; let at: Double; let waiting: Int; let agents: [Row] }

    enum Status: Equatable { case you, working, quiet }

    enum Shown: Equatable {
        case signedOut           // nothing kept: never signed in, signed out, or a fresh install
        case locked              // the keychain could not be read for now (a phone not unlocked since it started)
        case noAgents            // signed in, no agents yet
        case team(Team)
    }

    // A form this build does not know (another version, or not the form at all) reads as nothing kept, never as a team.
    static func decode(_ text: String?) -> Team? {
        guard let text, let team = try? JSONDecoder().decode(Team.self, from: Data(text.utf8)), team.v == version else { return nil }
        return team
    }

    static func shown(_ text: String?) -> Shown {
        guard let team = decode(text) else { return .signedOut }
        return team.agents.isEmpty ? .noAgents : .team(team)
    }

    // How a keychain read's status reads (kosmos#11785). Locked, asked again in five minutes: not unlocked since the phone
    // started (errSecInteractionNotAllowed, -25308) and a keychain not available for now (errSecNotAvailable, -25291),
    // which before this read as signed out and said "Open Kosmos" for up to half an hour. Signed out: nothing kept
    // (errSecItemNotFound, -25300) and any other failure. The numbers are Security's, written here so this file needs no
    // Security import; ios/LogicTests/widget checks them against Security's own names.
    static let lockedStatuses: Set<Int32> = [-25308, -25291]
    static let readOK: Int32 = 0   // errSecSuccess

    static func shown(status: Int32, text: String?) -> Shown {
        if lockedStatuses.contains(status) { return .locked }
        guard status == readOK else { return .signedOut }
        return shown(text)
    }

    // A status this build does not know is grey, never gold or green.
    static func status(_ s: String) -> Status {
        switch s {
        case "you": return .you
        case "working": return .working
        default: return .quiet
        }
    }

    // The words under the big number. The number itself is the count; these say what it counts.
    static func countWords(_ waiting: Int) -> String {
        waiting == 0 ? "Nothing waiting for you" : "waiting for you"
    }

    static func isOld(_ team: Team, now: Date) -> Bool {
        now.timeIntervalSince1970 - team.at > oldAfter
    }

    // What VoiceOver says for one agent. With `line` false (the system asked for private content to be hidden, on a
    // locked phone) only the name and the state, never what the agent is doing or why it waits.
    static func spoken(_ row: Row, line: Bool = true) -> String {
        switch (status(row.s), line) {
        case (.you, true): return "\(row.n), waiting for you, \(row.l)"
        case (.you, false): return "\(row.n), waiting for you"
        case (.working, true): return "\(row.n), working, \(row.l)"
        case (.working, false): return "\(row.n), working"
        case (.quiet, true): return "\(row.n), \(row.l)"
        case (.quiet, false): return row.n
        }
    }

    // One or two letters for the circle in place of a picture: the first letters of the first and last words.
    static func initials(_ name: String) -> String {
        let words = name.split(whereSeparator: { $0.isWhitespace || $0 == "-" || $0 == "_" }).filter { $0.first?.isLetter == true }
        guard let first = words.first?.first else { return String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased() }
        guard words.count > 1, let last = words.last?.first else { return String(first).uppercased() }
        return (String(first) + String(last)).uppercased()
    }

    // "<10-character team id>.<rest>": the same check the app (SessionKeychain.usableGroup) and the notice
    // (PhoneNotice.hasTeamPrefix) make. An unsigned build's group has no team and is not one.
    static func hasTeamPrefix(_ group: String) -> Bool {
        let parts = group.split(separator: ".", maxSplits: 1)
        return parts.count == 2 && parts[0].count == 10 && !parts[1].isEmpty
            && parts[0].unicodeScalars.allSatisfy { ("A"..."Z").contains($0) || ("0"..."9").contains($0) }
    }

    // The gallery's and the placeholder's team: made up, never a real one. Stamped with the moment it is drawn, so it is
    // never shown as old.
    static func sample(at now: Date) -> Team { Team(v: version, at: now.timeIntervalSince1970, waiting: 2, agents: sampleAgents) }
    static let sampleAgents = [
        Row(n: "Maya", s: "you", l: "Approve the March close?"),
        Row(n: "Theo", s: "you", l: "Which bank file is current?"),
        Row(n: "Ines", s: "working", l: "Matching invoices to payments"),
        Row(n: "Ravi", s: "quiet", l: "Idle"),
    ]
}
