import Foundation

// kosmos#10691 (Josh, 12-10): ask for an App Store rating with Apple's own prompt on the 5th open. These are the rules,
// with no UIKit, so ios/LogicTests/review runs them on a Mac. ReviewAsker (ReviewAsk.swift) is the app's side: it keeps
// this record in UserDefaults, tells it the opens and the moment, and asks through SwiftUI's requestReview.
struct ReviewAskLogic: Codable, Equatable {
    static let opensNeeded = 5
    /// A return to the front counts as an open after this long in the background, so a busy person switching apps
    /// does not reach 5 in an hour.
    static let awayThatCounts: TimeInterval = 30 * 60
    /// The list must have been up and calm this long before the ask.
    static let settle: TimeInterval = 2
    /// No new ask sooner than this after the last one, and then only on a new app version.
    static let againAfter: TimeInterval = 120 * 24 * 60 * 60
    static let key = "kosmos.reviewAsk"

    var opens = 0
    var leftAt: Date? = nil
    var askedAt: Date? = nil
    var askedVersion: String? = nil
    /// The open an error was seen in: that open does not ask.
    var errorInOpen: Int? = nil

    init() {}

    // Each field is read if present and defaulted if not, so a record saved by an older or newer app keeps what it has
    // (above all askedAt) instead of reading as new and asking again.
    private enum CodingKeys: String, CodingKey { case opens, leftAt, askedAt, askedVersion, errorInOpen }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        opens = (try? c.decodeIfPresent(Int.self, forKey: .opens)) ?? 0
        leftAt = try? c.decodeIfPresent(Date.self, forKey: .leftAt)
        askedAt = try? c.decodeIfPresent(Date.self, forKey: .askedAt)
        askedVersion = try? c.decodeIfPresent(String.self, forKey: .askedVersion)
        errorInOpen = try? c.decodeIfPresent(Int.self, forKey: .errorInOpen)
    }

    /// The app came to the front. A cold start counts. A return counts only after `awayThatCounts` in the background.
    /// A return with no background before it (Control Center, Face ID, a call banner) does not count.
    mutating func cameToFront(cold: Bool, now: Date) {
        let away = leftAt.map { now.timeIntervalSince($0) } ?? 0
        if cold || away >= Self.awayThatCounts { opens += 1 }
        leftAt = nil
    }

    mutating func wentToBackground(now: Date) { leftAt = now }

    /// A new process: whatever left the app last time, this launch is a cold start, counted by `cameToFront(cold: true)`.
    /// A `leftAt` saved before iOS ended the app in the background must not count the same open a second time.
    mutating func processStarted() { leftAt = nil }

    /// Something failed in this open (a load failure, the board failing to reach the computer): this open does not ask.
    mutating func sawError() { errorInOpen = opens }

    /// What is on screen at the moment of a possible ask.
    struct Moment: Equatable {
        /// The Agents list, with at least one agent, no chat open, live and not marked stale.
        var onAgentsList = false
        /// How long that has been so, in seconds.
        var listUpFor: TimeInterval = 0
        var typing = false
        var signingIn = false
        var locked = false
        var settingUp = false
        var connectionFailed = false
    }

    static func calm(_ m: Moment) -> Bool {
        m.onAgentsList && m.listUpFor >= settle && !m.typing && !m.signingIn && !m.locked && !m.settingUp
            && !m.connectionFailed
    }

    /// Whether to ask now. If the 5th open is not a good moment, a later open that is will ask. One open never asks
    /// twice: a second ask needs 120 days and a new version, and a new version is a new launch.
    func shouldAsk(_ m: Moment, version: String, now: Date) -> Bool {
        guard opens >= Self.opensNeeded, Self.calm(m), errorInOpen != opens else { return false }
        guard let last = askedAt else { return true }
        return now.timeIntervalSince(last) >= Self.againAfter && version != askedVersion
    }

    mutating func asked(version: String, now: Date) {
        askedAt = now
        askedVersion = version
    }

    /// The saved record. A missing or unreadable value reads as a new one.
    static func load(_ d: UserDefaults) -> ReviewAskLogic {
        guard let data = d.data(forKey: key), let r = try? JSONDecoder().decode(ReviewAskLogic.self, from: data) else {
            return ReviewAskLogic()
        }
        return r
    }

    func save(_ d: UserDefaults, key: String = ReviewAskLogic.key) {
        if let data = try? JSONEncoder().encode(self) { d.set(data, forKey: key) }
    }
}
