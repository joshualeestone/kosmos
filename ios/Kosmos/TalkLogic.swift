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
        case notSent                // the chat refused the send (its reason is under the box); no countdown until asked
        case askingProgress         // kosmos#11730: "How is it going?" asked the Mac; the microphone is closed
    }

    // Whether the person has said anything since the microphone opened: the box differs from what was in it then. A draft
    // already in the box never starts a send by itself; once words are added, it goes with them, as it would by hand.
    static func added(box: String, start: String) -> Bool {
        let now = box.trimmingCharacters(in: .whitespacesAndNewlines)
        return !now.isEmpty && now != start.trimmingCharacters(in: .whitespacesAndNewlines)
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

    // Review 2: whether a permission row is still waiting for its answer, as the chat decides it (Board.liveChoices and
    // Board.askingNow): the newest question or permission row, and either its buttons are live (the Mac serves them only
    // while its menu is open) or the agent's own state is a wait on the person. Answered, both go, so this turns false.
    static func asking(permission: Bool, newestAsk: Bool, liveButtons: Bool, agentWaiting: Bool) -> Bool {
        permission && newestAsk && (liveButtons || agentWaiting)
    }

    // One chat row, as much of it as Talk needs. `asking`: a permission prompt not answered yet (Talk.asking).
    // `buttons`: the phone draws its answer buttons.
    struct Row: Equatable {
        let id: String
        let fromAgent: Bool
        let text: String
        var asking: Bool = false
        var buttons: Bool = false
    }

    enum Next: Equatable {
        case none
        case read(id: String, text: String)
        case askTap(id: String, text: String)
    }

    // What to do with the rows now. A permission still asking that was not asked aloud yet comes first, even one already
    // read as words (it became a permission later) or on screen when Talk started. Otherwise the newest agent row not
    // read yet (`read` holds the rows on screen at the start and every row read since); only the newest, as the board's
    // Conversation mode does: an older one the agent posted meanwhile is on screen.
    static func next(rows: [Row], read: Set<String>, asked: Set<String>, agent: String) -> Next {
        if let ask = rows.last(where: { $0.fromAgent && $0.asking && !asked.contains($0.id) }) {
            return .askTap(id: ask.id, text: permissionLine(agent: agent, said: spoken(ask.text), buttons: ask.buttons))
        }
        guard let row = rows.last(where: { $0.fromAgent && !$0.asking && !read.contains($0.id) }) else { return .none }
        let said = spoken(row.text)
        return said.isEmpty ? .none : .read(id: row.id, text: said)
    }

    // Whether the permission row Talk is waiting on has been answered (or has gone): then Talk waits for the reply.
    static func answered(_ id: String, rows: [Row]) -> Bool {
        !(rows.first(where: { $0.id == id })?.asking ?? false)
    }

    // Where to answer, as the chat says it (Board.askedLine): a tap where the phone has the buttons, else the computer.
    static func permissionLine(agent: String, said: String, buttons: Bool) -> String {
        let what = said.isEmpty ? "" : " \(said)"
        return "\(agent) is asking permission.\(what) " + (buttons ? "Answer with a tap on the screen." : "Answer it on your computer.")
    }

    // The words read aloud for a message: a code block is announced, never spelled out (inline code keeps its words); a
    // link is "a link"; markdown marks go (an underscore inside a word stays);
    // long text is cut at a sentence end within readMax, and says the rest is on screen.
    static func spoken(_ text: String) -> String {
        var s = text
        s = replacing(s, #"```[\s\S]*?(```|$)"#, with: " (code on screen) ")
        s = replacing(s, #"`([^`\n]*)`"#, with: "$1")
        s = replacing(s, #"\[([^\]\n]+)\]\((https?://[^)\s]+)\)"#, with: "$1")
        s = replacing(s, #"https?://\S+"#, with: "a link")
        s = replacing(s, #"(?m)^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+)"#, with: "")
        s = replacing(s, #"[*~]{1,3}|(?<!\w)_{1,3}|_{1,3}(?!\w)"#, with: "")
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

    // The line in the Talk bar, which VoiceOver also reads. `progress`: the reading is the answer to "How is it going?".
    static func barLine(_ phase: Phase, agent: String, progress: Bool = false) -> String {
        switch phase {
        case .off: return ""
        case .listening: return "Listening. Talk, then pause to send."
        case .counting(let n): return "Sending in \(n)"
        case .waiting: return "Sent. Waiting for \(agent)."
        case .reading: return progress ? "Reading how \(agent) is doing" : "Reading \(agent)\u{2019}s reply"
        case .tapToAnswer: return "\(agent) is asking permission. Answer it above."
        case .notSent: return "Not sent. Check the words, then try again or cancel."
        case .askingProgress: return "Asking how \(agent) is doing\u{2026}"
        }
    }

    // ---- kosmos#11730 (slice 2 of kosmos#11642, the iPhone's copy of the Mac's #11727): "How is it going?" ----
    // While the agent works, a press asks the Mac for one sentence on what it is doing (GET /api/agent/<session>/progress,
    // kosmos#11697) and reads it aloud with the microphone closed, then Talk goes back to the turn it was on. It only reads:
    // nothing is sent to the agent.

    // How long the answer may take before Talk says it could not find out.
    static let progressGiveUp: TimeInterval = 8

    // Whether the bar offers the button: the agent is working, nothing is being read, and it is the person's turn with
    // nothing said yet (a press would cut a sentence being dictated) or Talk is waiting for the agent.
    static func progressShown(_ phase: Phase, working: Bool, speaking: Bool, said: Bool) -> Bool {
        guard working, !speaking else { return false }
        switch phase {
        case .waiting: return true
        case .listening: return !said
        default: return false
        }
    }

    // The route's sentence, or nil when the body is not a good answer (a refusal is never read out as if it were one).
    static func progressSentence(_ data: Data?) -> String? {
        guard let data, let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              o["ok"] as? Bool == true, let s = o["sentence"] as? String else { return nil }
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    // Said, and shown, when the Mac gave no sentence.
    static func progressFailed(agent: String) -> String { "Could not find out how \(agent) is doing just now." }

    // The read. The session is percent-encoded as one path segment; nil for an empty one.
    static func progressRequest(mac: URL, session: String) -> URLRequest? {
        guard !session.isEmpty, let seg = session.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/?#"))),
              let url = URL(string: "/api/agent/\(seg)/progress", relativeTo: mac)?.absoluteURL else { return nil }
        var r = URLRequest(url: url)
        r.httpMethod = "GET"
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.timeoutInterval = progressGiveUp
        return r
    }

    // Review 1: whether an answer (or the give-up) still applies: the newest ask, and Talk still asking. Anything else (Talk
    // ended or restarted, a newer ask, a permission card that took the floor, the answer already read) drops it.
    static func progressAnswerApplies(mine: Int, seq: Int, phase: Phase) -> Bool { mine == seq && phase == .askingProgress }

    // Review 1: the turn to go back to once the answer has been read. A send that failed while it was asked or read put its
    // words back in the box: that is Not sent, never "Sent. Waiting".
    // Review 7 and 8: the box CHANGED to the last sent words during the ask or its reading, so the send failed: Not sent,
    // from listening too. Only a change counts: a draft that already matched an earlier send is not a failure.
    static func failedSendCameBack(_ afterProgress: Phase, box: String, lastSent: String) -> Bool {
        let now = box.trimmingCharacters(in: .whitespacesAndNewlines)
        return (afterProgress == .waiting || afterProgress == .listening) && !now.isEmpty && now == lastSent
    }

    // kosmos#11756: during a reply reading, whether a failed send has come back. Once true it stays true for that reading,
    // so typing after the words came back cannot hide it; the same change rule as the ask (failedSendCameBack).
    static func replyFailed(_ already: Bool, from: Phase, box: String, lastSent: String) -> Bool {
        already || failedSendCameBack(from, box: box, lastSent: lastSent)
    }

    static func progressReturn(_ afterProgress: Phase, box: String, lastSent: String) -> Phase {
        let now = box.trimmingCharacters(in: .whitespacesAndNewlines)
        if afterProgress == .waiting, !now.isEmpty, now == lastSent { return .notSent }
        return afterProgress
    }

    // Review 2: the bar's line. While the answer is read: the failure line, or "Reading how X is doing". A held failure
    // line only while it is the person's turn with nothing under way (listening or waiting): a countdown, a send, Not sent
    // and a card always say their own words.
    // Review 4: a wait Talk chose itself (VoiceOver on, no audio) is never "Sent": it says to tap Talk.
    static func barText(_ phase: Phase, agent: String, progressReading: Bool, note: String?, choseWait: Bool = false) -> String {
        if progressReading { return note ?? barLine(phase, agent: agent, progress: true) }
        if let note, phase == .listening || phase == .waiting { return note }
        if choseWait, phase == .waiting { return "Tap Talk when you are ready." }
        return barLine(phase, agent: agent)
    }

    // How long a failure line stays in the bar after it was read (as the Mac's, #11727).
    static let progressNoteFor: TimeInterval = 6

    // Where a permission that came while the answer was on its way goes back to once it is answered: the turn before the
    // ask, never the ask itself (its answer is dropped by then).
    static func beforeAsk(_ phase: Phase, afterProgress: Phase) -> Phase {
        switch phase {
        case .counting: return .listening
        case .askingProgress: return afterProgress
        default: return phase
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
