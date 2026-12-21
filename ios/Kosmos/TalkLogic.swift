import Foundation

// kosmos#11644 (slice 1 of kosmos#11642): Talk mode's decisions, kept apart from the microphone and the voice so they are
// tested on a Mac (ios/LogicTests/run-talk.sh). Talk.swift does the audio and calls these.
//
// The loop: the person talks; when they stop, a short quiet starts a visible countdown; at its end the words are sent;
// the agent's reply is read aloud with the phone's own voice; then the microphone opens again. A permission question is
// read aloud and waits for a tap (a misheard "yes" must never approve anything). Decided on kosmos#11642.
enum Talk {
    // Quiet after the last word before the countdown starts, and the countdown shown after it ("Sending in 2").
    static let quiet: TimeInterval = 1.5
    static let countdown = 2
    // Characters read aloud, cut at a sentence end: the board's own Conversation mode limit (CONV_MAX, kosmos#5624).
    static let readMax = 600
    // Times in a row the microphone may end by itself with nothing heard before Talk ends (a phone left on a table).
    static let quietRestarts = 6

    enum Phase: Equatable {
        case off
        case listening              // the microphone is open
        case counting(Int)          // "Sending in N": talking again cancels it
        case waiting                // sent; the agent has not answered yet
        case reading                // the agent's reply is being read aloud
        case tapToAnswer            // a permission question was read; it waits for a tap on its buttons
    }

    // The countdown at `now`: nil while still listening (nothing heard, or not quiet long enough yet), 0 when it is time
    // to send, otherwise the whole seconds left. `heardAt` is when the words in the box last changed.
    static func countdownLeft(words: String, heardAt: Date?, now: Date) -> Int? {
        guard let heardAt, !words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
        let quietFor = now.timeIntervalSince(heardAt)
        guard quietFor >= quiet else { return nil }
        let left = Double(countdown) - (quietFor - quiet)
        return left > 0 ? Int(left.rounded(.up)) : 0
    }

    // One chat row, as much of it as Talk needs. `asking` is a permission question still waiting for its answer (the
    // chat's own Board.askingNow decides it).
    struct Row: Equatable {
        let id: String
        let fromAgent: Bool
        let text: String
        var asking: Bool = false
    }

    enum Next: Equatable {
        case none
        case read(id: String, text: String)
        case askTap(id: String, text: String)
    }

    // What to do with the rows now: the newest agent row that was not there when the words went (`before`), and was not
    // acted on already (also in `before`). Only the newest is read, as the board's Conversation mode does: an older one
    // the agent posted meanwhile is on screen.
    static func next(rows: [Row], before: Set<String>, agent: String) -> Next {
        guard let row = rows.last(where: { $0.fromAgent && !before.contains($0.id) }) else { return .none }
        let said = spoken(row.text)
        if row.asking { return .askTap(id: row.id, text: permissionLine(agent: agent, said: said)) }
        return said.isEmpty ? .none : .read(id: row.id, text: said)
    }

    // Whether the permission row Talk is waiting on has been answered (or has gone): then Talk waits for the reply.
    static func answered(_ id: String, rows: [Row]) -> Bool {
        !(rows.first(where: { $0.id == id })?.asking ?? false)
    }

    static func permissionLine(agent: String, said: String) -> String {
        let what = said.isEmpty ? "" : " \(said)"
        return "\(agent) is asking permission.\(what) Answer with a tap on the screen."
    }

    // The words read aloud for a message: code is announced, never spelled out; a link is "a link"; markdown marks go;
    // long text is cut at a sentence end within readMax, and says the rest is on screen.
    static func spoken(_ text: String) -> String {
        var s = text
        s = replacing(s, #"```[\s\S]*?(```|$)"#, with: " (code on screen) ")
        s = replacing(s, #"`([^`\n]*)`"#, with: "$1")
        s = replacing(s, #"\[([^\]\n]+)\]\((https?://[^)\s]+)\)"#, with: "$1")
        s = replacing(s, #"https?://\S+"#, with: "a link")
        s = replacing(s, #"(?m)^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+)"#, with: "")
        s = replacing(s, #"[*_~]{1,3}"#, with: "")
        s = replacing(s, #"\s+"#, with: " ").trimmingCharacters(in: .whitespaces)
        guard s.count > readMax else { return s }
        let head = String(s.prefix(readMax))
        let ends = [". ", "! ", "? "].compactMap { head.range(of: $0, options: .backwards)?.lowerBound }
        if let end = ends.max(), head.distance(from: head.startIndex, to: end) > readMax / 3 {
            return String(head[...end]) + " The rest is on screen."
        }
        let cut = head.range(of: " ", options: .backwards).map { String(head[..<$0.lowerBound]) } ?? head
        return cut + ". The rest is on screen."
    }

    // The line in the Talk bar, which VoiceOver also reads.
    static func barLine(_ phase: Phase, agent: String) -> String {
        switch phase {
        case .off: return ""
        case .listening: return "Listening. Talk, then pause to send."
        case .counting(let n): return "Sending in \(n)"
        case .waiting: return "Sent. Waiting for \(agent)."
        case .reading: return "Reading \(agent)\u{2019}s reply"
        case .tapToAnswer: return "\(agent) is asking permission. Answer with a tap."
        }
    }

    // Why Talk cannot start, in words; nil when it can. Talk is on-device only (kosmos#11642): a language with no
    // on-device recognition on this phone is refused, never sent to a server. Plain dictation is not changed by this.
    static func refusal(recognizer: Bool, onDevice: Bool, allowed: Bool) -> String? {
        if !allowed { return "Talk needs the microphone and speech recognition. Allow both in Settings." }
        if !recognizer { return "Talk is not available for this iPhone\u{2019}s language." }
        if !onDevice { return "Talk needs speech recognition on this iPhone itself, which it does not have for this language." }
        return nil
    }

    private static func replacing(_ s: String, _ pattern: String, with template: String) -> String {
        guard let re = try? NSRegularExpression(pattern: pattern) else { return s }
        return re.stringByReplacingMatches(in: s, range: NSRange(s.startIndex..., in: s), withTemplate: template)
    }
}
