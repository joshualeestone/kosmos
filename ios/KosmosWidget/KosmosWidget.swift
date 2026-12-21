import Foundation
import Security
import SwiftUI
import UIKit
import WidgetKit

// kosmos#11095: the Team widget, small and medium, as drawn on 12-14 (the mock-ups in the card). It reads only the team the
// app kept for it (TeamWidgetLogic); it asks nothing of the computer and answers nothing. A tap opens Kosmos.

struct TeamEntry: TimelineEntry {
    let date: Date
    let shown: TeamWidget.Shown
}

struct TeamProvider: TimelineProvider {
    func placeholder(in context: Context) -> TeamEntry {
        let now = Date()
        return TeamEntry(date: now, shown: .team(TeamWidget.sample(at: now)))
    }

    func getSnapshot(in context: Context, completion: @escaping (TeamEntry) -> Void) {
        // The widget gallery shows the made-up team; the Home Screen shows the person's own.
        completion(context.isPreview ? placeholder(in: context) : TeamEntry(date: Date(), shown: Self.read()))
    }

    // The app reloads this timeline when the team changes (WidgetSnapshot.publish). The half-hourly read is only a
    // backstop, so the widget catches up with a keychain the app wrote while the widget could not be reloaded.
    func getTimeline(in context: Context, completion: @escaping (Timeline<TeamEntry>) -> Void) {
        let now = Date()
        let shown = Self.read()
        var entries = [TeamEntry(date: now, shown: shown)]
        // A second entry at the moment the team turns old. The system may read again sooner (the policy below), which
        // draws the same team, old or not by then.
        if case .team(let team) = shown {
            let old = Date(timeIntervalSince1970: team.at + TeamWidget.oldAfter + 1)
            if old > now { entries.append(TeamEntry(date: old, shown: shown)) }
        }
        // A keychain that could not be read is asked again in five minutes, not half an hour.
        completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(shown == .locked ? 5 * 60 : 30 * 60))))
    }

    // What to show from the keychain: errSecInteractionNotAllowed (not unlocked since the phone started) reads as locked;
    // nothing kept, and any other failure, as signed out.
    static func read() -> TeamWidget.Shown {
        switch kept() {
        case .some(.some(let text)): return TeamWidget.shown(text)
        case .some(.none): return .signedOut
        case .none: return .locked
        }
    }

    // The team the app kept, from the keychain group the two share: the text, .some(nil) when nothing is kept (or the
    // group is not this team's, an unsigned build, or any other failure), nil before the first unlock.
    static func kept() -> String?? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: TeamWidget.sharedGroupKey) as? String,
              TeamWidget.hasTeamPrefix(group) else { return .some(nil) }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: TeamWidget.keychainService,
            kSecAttrAccount as String: TeamWidget.keychainAccount,
            kSecAttrAccessGroup as String: group,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &out)
        if status == errSecInteractionNotAllowed { return nil }   // not unlocked since the phone started
        guard status == errSecSuccess, let data = out as? Data else { return .some(nil) }   // nothing kept, or unreadable
        return .some(String(data: data, encoding: .utf8))
    }
}

// The app's colours (Palette in Kosmos/AgentsView.swift), copied: a widget cannot reach the app's code.
enum TeamColours {
    static func pair(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? rgb(dark) : rgb(light) })
    }
    private static func rgb(_ v: UInt32) -> UIColor {
        UIColor(red: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255, blue: CGFloat(v & 0xff) / 255, alpha: 1)
    }
    static let ground = pair(0xfaf9f7, 0x0c0d0f)
    static let primary = pair(0x14161a, 0xf5f5f4)
    static let secondary = pair(0x4a4f57, 0xa9adb3)
    static let face = pair(0xececee, 0x2c2c2e)
    static let gold = pair(0xb07f12, 0xe3b341)   // the count: the app's gold, darkened in light so it clears 4.5:1 on the ground
    static func dot(_ s: TeamWidget.Status) -> Color {
        switch s {
        case .you: return pair(0xd6a62e, 0xe3b341)
        case .working: return pair(0x1f7a4d, 0x4ade80)
        case .quiet: return pair(0xa9adb3, 0x6e7278)
        }
    }
}

struct Face: View {
    let row: TeamWidget.Row
    let size: CGFloat
    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            Circle().fill(TeamColours.face)
                .overlay(Text(TeamWidget.initials(row.n)).font(.system(size: size * 0.38, weight: .semibold)).foregroundColor(TeamColours.secondary))
                .frame(width: size, height: size)
            Circle().fill(TeamColours.dot(TeamWidget.status(row.s)))
                .frame(width: size * 0.3, height: size * 0.3)
                .overlay(Circle().stroke(TeamColours.ground, lineWidth: 2))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(TeamWidget.spoken(row, line: false))   // the small widget's faces: names and states only
    }
}

struct Count: View {
    let waiting: Int
    var old = false   // an old count is grey, not gold: it may no longer be true (TeamWidget.isOld)
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if waiting > 0 {
                Text("\(waiting)").font(.system(size: 40, weight: .bold, design: .rounded)).foregroundColor(old ? TeamColours.secondary : TeamColours.gold)
            }
            Text(TeamWidget.countWords(waiting)).font(.footnote.weight(.medium)).foregroundColor(TeamColours.primary)
                .lineLimit(2).minimumScaleFactor(0.8)
        }
        .accessibilityElement(children: .combine)
    }
}

// When the app last read the board. A time today; a date before that, so a team from another day never reads as today's.
struct AsOf: View {
    let at: Double
    let now: Date   // the entry's date, not the clock, so the day it is compared with is the one the entry is for
    var body: some View {
        let when = Date(timeIntervalSince1970: at)
        (Text("As of ") + (Calendar.current.isDate(when, inSameDayAs: now) ? Text(when, style: .time) : Text(when, style: .date)))
            .font(.caption2).foregroundColor(TeamColours.secondary).lineLimit(1).minimumScaleFactor(0.8)
    }
}

struct Note: View {
    let words: String
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Kosmos").font(.caption.weight(.semibold)).foregroundColor(TeamColours.secondary)
            Text(words).font(.footnote).foregroundColor(TeamColours.primary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

struct TeamWidgetView: View {
    @Environment(\.widgetFamily) private var family
    // .privacy: the system asked for private content to be hidden (a locked phone). The rows then show names and dots
    // only, and VoiceOver says the same, never what an agent is doing or why it waits.
    @Environment(\.redactionReasons) private var redaction
    let entry: TeamEntry

    var body: some View {
        Group {
            switch entry.shown {
            case .signedOut: Note(words: "Open Kosmos to see your team here.")
            case .locked: Note(words: "Your team shows here once this phone is unlocked.")
            case .noAgents: Note(words: "No agents yet. Open Kosmos to make one.")
            case .team(let team): family == .systemMedium ? AnyView(medium(team)) : AnyView(small(team))
            }
        }
        .widgetGround(TeamColours.ground)
    }

    private func small(_ team: TeamWidget.Team) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Count(waiting: team.waiting, old: TeamWidget.isOld(team, now: entry.date))
            if TeamWidget.isOld(team, now: entry.date) { AsOf(at: team.at, now: entry.date).padding(.top, 2) }
            Spacer(minLength: 6)
            HStack(spacing: -6) {
                ForEach(Array(team.agents.prefix(TeamWidget.shownInSmall).enumerated()), id: \.offset) { _, row in Face(row: row, size: 30) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private func medium(_ team: TeamWidget.Team) -> some View {
        // What each agent is doing shows only for a team the app read in the last hour, and never when the system hides
        // private content (a locked phone). An old team may outlive the session it came from, so it keeps names and dots.
        let lines = !redaction.contains(.privacy) && !TeamWidget.isOld(team, now: entry.date)
        return HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 0) {
                Count(waiting: team.waiting, old: TeamWidget.isOld(team, now: entry.date))
                Spacer(minLength: 4)
                AsOf(at: team.at, now: entry.date)
            }
            .frame(width: 92, alignment: .leading)
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(team.agents.prefix(TeamWidget.shownInMedium).enumerated()), id: \.offset) { _, row in
                    HStack(spacing: 8) {
                        Face(row: row, size: 24)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(row.n).font(.caption.weight(.semibold)).foregroundColor(TeamColours.primary).lineLimit(1)
                            if lines {
                                Text(row.l).font(.caption2).foregroundColor(TeamColours.secondary).lineLimit(1).privacySensitive()
                            }
                        }
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(TeamWidget.spoken(row, line: lines))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }
}

extension View {
    // iOS 17 draws a widget's ground itself (and says "Please adopt containerBackground" without this); iOS 16 does not.
    @ViewBuilder func widgetGround(_ colour: Color) -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(colour, for: .widget)
        } else {
            padding().background(colour)
        }
    }
}

@main
struct KosmosTeamWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: TeamWidget.kind, provider: TeamProvider()) { TeamWidgetView(entry: $0) }
            .configurationDisplayName("Your team")
            .description("Who is working, and what is waiting for you.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}
