import Foundation
import UniformTypeIdentifiers

// kosmos#7268 (Josh, 2026-10-26 18:26, TestFlight build 4): an emoji button (the greyed-out face, as on the desktop)
// inside the message box, and a microphone for dictation, in a direct message and in a project room. The decisions
// are here (tested in LogicTests/composer); ComposerExtras.swift draws the button, the panel and the microphone.
enum ComposerExtras {
    // The board's PJ_EMOJI (web/index.html, #3744), the same 80 in the same order, so the phone offers what the
    // computer does. LogicTests checks they stay equal.
    static let emoji: [String] = [
        "😀", "😄", "😁", "😅", "😂", "🙂", "😉", "😊", "😍", "😘", "😎", "🤔", "😐", "😴", "😇", "🤗",
        "🙃", "😢", "😭", "😤", "😠", "😳", "🤯", "😱", "🥳", "🤩", "😏", "🙄", "😬", "🤨", "😮", "😲",
        "👍", "👎", "👏", "🙌", "🙏", "👌", "🤝", "💪", "👀", "🫡", "🤙", "✌️", "🫶", "👋", "🤞", "🤦",
        "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "💯", "🔥", "✨", "⭐", "🎉", "🚀", "✅", "❌", "⚠️",
        "💡", "📌", "📝", "🐛", "🔧", "🔒", "⏳", "📈", "☕", "🎯", "🧠", "🍕", "🐢", "🎈", "📎", "🗂️",
    ]

    // kosmos#7687 review 2: the send button refuses only a tap within sendSettle of dictation ending (it appears where the
    // stop button was, so a quick second tap on Stop would send words nobody has read). Never keyed on the button appearing.
    static let sendSettle: TimeInterval = 0.4
    static func sendTakes(now: Date, dictationEnded: Date?) -> Bool { dictationEnded.map { now.timeIntervalSince($0) >= sendSettle } ?? true }

    // kosmos#7687 (Josh 10-31, reversing #7346's no-arrow): the keyboard's return key puts in a new line and never sends;
    // a send button takes the microphone's place once there is something to send (words, or files with or without
    // words), as Discord's composer does. Not while dictating or while its last words land: the microphone is the stop
    // button then, and it stays until dictation ends.
    static func showsSend(text: String, files: Int, dictating: Bool) -> Bool {
        guard !dictating else { return false }
        return files > 0 || !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    // The board's pjEmojiInsert: the glyph replaces the selection (or goes in at the cursor), and the cursor lands
    // after it. `selection` is in Characters of `text`; nil (no cursor known: older iOS, or the box not focused) puts
    // it at the end. Returns the new text and the cursor's place in Characters.
    static func insert(_ glyph: String, into text: String, selection: Range<Int>?) -> (text: String, caret: Int) {
        let count = text.count
        let lo = min(max(selection?.lowerBound ?? count, 0), count)
        let hi = min(max(selection?.upperBound ?? count, lo), count)
        let start = text.index(text.startIndex, offsetBy: lo)
        let end = text.index(text.startIndex, offsetBy: hi)
        let out = String(text[..<start]) + glyph + String(text[end...])
        return (out, lo + glyph.count)
    }

    // Dictation adds to what was already in the box when the microphone was pressed, never replaces it: the words heard
    // so far go after it, with one space between when it does not already end in white space.
    static func dictated(base: String, heard: String) -> String {
        let words = heard.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return base }
        guard let last = base.last else { return words }
        return base + (last.isWhitespace ? "" : " ") + words
    }

    // What the microphone says when it cannot listen, in the person's words. nil: it can.
    enum Mic: Equatable { case ready, listening, denied, restricted, unavailable, unsupported }
    static func micLine(_ m: Mic) -> String? {
        switch m {
        case .ready, .listening: return nil
        case .denied: return "Kosmos is not allowed to use the microphone or speech recognition. You can allow both in Settings, Kosmos."
        case .restricted: return "This iPhone does not allow dictation here."
        case .unavailable: return "Dictation is not available right now. Try again in a moment."
        case .unsupported: return "Dictation is not available in this iPhone's language."
        }
    }
    // VoiceOver's words for the two buttons.
    static let emojiLabel = "Add an emoji"   // the board's aria-label
    static func micLabel(listening: Bool) -> String { listening ? "Stop dictating" : "Dictate a message" }
    static let emojiHint = "Shows emoji in place of the keyboard"
    static let micHint = "Types what you say into the box"
    // kosmos#7268 review 1: dictation rewrites the box as base + heard, so anyone else changing the box (Send clearing
    // it, typing, an emoji) means dictation must stop, or its next result would bring the old words back.
    static func dictationOverridden(current: String, lastWritten: String) -> Bool { current != lastWritten }
}

// kosmos#9923: a file copied in another app (Files, a photo) and pasted into a chat goes in as an attachment, never as text.
// Measured on iOS 27 (card, 12-05): a PDF copied in Files puts its own bytes on the pasteboard (com.adobe.pdf, beside
// Files' private com.apple.DocumentManager.FINode.File), no words and no address, and a message box then offers no Paste.
// The + tray's Paste (AttachMenu.swift) reads it; these say what it reads and what the file is called.
enum PastedFile {
    // The mark Files puts beside a copied file: with it, even a text file is a file.
    static let filesMark = "com.apple.DocumentManager.FINode.File"
    // Words copied with their formatting (Safari, Mail) also carry these, which are data but are the same words.
    static let wordsAsData: Set<String> = ["com.apple.webarchive", "com.apple.flat-rtfd", "com.apple.rtfd"]

    // The type to read an item as: the first it offers that is a file's own bytes. Never an address (a pasted file://
    // line is text, and the box takes text), never a type the phone does not know (Files' private one). An item that
    // offers words in any form (plain, rich or a web archive) is words, unless Files marked it as a copied file.
    static func readType(_ offered: [String]) -> String? {
        let fromFiles = offered.contains(filesMark)
        let types = offered.compactMap { id -> (String, UTType)? in
            guard let t = UTType(id), !t.isDynamic else { return nil }
            return (id, t)
        }
        if !fromFiles, types.contains(where: { $0.1.conforms(to: .text) || wordsAsData.contains($0.0) }) { return nil }
        // Files' mark is never read, whether or not this phone knows its type (review 7: on a Mac it is unknown, which
        // alone kept it out, and an iPhone may know it).
        return types.first { $0.0 != filesMark && $0.1.conforms(to: .data) && !$0.1.conforms(to: .url) && !wordsAsData.contains($0.0) }?.0
    }

    // Whether the pasteboard's types hold a file at all (its types only: reading them never asks the person to allow a paste).
    static func holdsFile(_ types: [String]) -> Bool { readType(types) != nil }

    // The name it is sent under: the name the copying app gave it, with the type's extension unless the name already
    // ends in one of that type ("Report v1.2" is not a ".2" file); else "Pasted" and the time, as a photo's name carries
    // its time. Number 2 on are the second and later of one paste. The Mac judges a file by its name.
    static func name(suggested: String?, type: String, at date: Date, number: Int = 1, zone: TimeZone = .current) -> String {
        let t = UTType(type)
        let ext = t?.preferredFilenameExtension
        let given = (suggested ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !given.isEmpty {
            let own = (given as NSString).pathExtension
            let named = own.isEmpty ? nil : UTType(filenameExtension: own)
            let alreadyOfType: Bool = { guard let named, let t else { return false }; return named.conforms(to: t) }()
            if let ext, !alreadyOfType { return "\(given).\(ext)" }
            return given
        }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = zone
        f.dateFormat = "yyyy-MM-dd 'at' HH.mm.ss"
        return "Pasted \(f.string(from: date))\(number > 1 ? " (\(number))" : "")" + (ext.map { ".\($0)" } ?? "")
    }

    // The line above the composer when what was pasted could not be read as a file, or only some of it could.
    static let unreadableLine = "We could not read what was copied. Save it to Files, then add it with Files."
    static let partlyUnreadableLine = "Some of what was copied could not be added. Save it to Files, then add it with Files."
    // Words were copied (a Paste shown for an earlier file, then words copied in an app beside this one): the box takes them.
    static let wordsLine = "What was copied is words. Paste it in the message box."

    // What one paste does, decided here so the chat and the room decide it alike (review 5): which items are read (by
    // index), and the line above the composer. `waiting` is every file already counted toward the message's limit, as the
    // screen counts it (a room counts the files of its posts still going up too).
    struct Plan: Equatable { let take: [Int]; let line: String? }
    static func plan(_ items: [[String]], waiting: Int, maxFiles: Int, limitLine: String?) -> Plan {
        let files = items.indices.filter { readType(items[$0]) != nil }
        guard !files.isEmpty else {
            let words = items.contains { item in item.contains { id in wordsAsData.contains(id) || UTType(id)?.conforms(to: .text) == true } }
            return Plan(take: [], line: words ? wordsLine : unreadableLine)
        }
        let room = max(0, maxFiles - waiting)
        let take = Array(files.prefix(room))
        if files.count > room { return Plan(take: take, line: limitLine) }
        return Plan(take: take, line: take.count < items.count ? partlyUnreadableLine : nil)
    }
}
