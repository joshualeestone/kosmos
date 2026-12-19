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

// kosmos#11478: `/giphy <words>` in the iPhone's composers, as on the computer (kosmos#10648). Sending the command posts
// nothing: a preview only this phone shows opens above the box, with Send, Shuffle and Cancel. The search, the pictures
// and the copy into the conversation all go through the board (engine/gifs.js), so the phone never contacts GIPHY.
enum Giphy {
    static let attribution = "Powered by GIPHY"
    static let onlyYou = "Only you can see this"
    static let maxWords = 50      // engine/gifs.js MAX_QUERY_CHARS
    static let maxOffset = 49     // engine/gifs.js MAX_OFFSET: Shuffle starts again from the first result past it

    /// The tallest the preview's picture may be, as the computer's page on a phone (web/index.html, .gif-preview-pic): 96 pt
    /// while the keyboard is up or on a screen 700 pt tall or less, so the line above, the buttons and the box still show
    /// (Mona's review, 12-18); 180 otherwise. The phone reads its whole screen where the page reads its viewport, so on a
    /// 736 pt phone the page shows 96 and the app 180; on the 667 pt SE both show 96.
    static func pictureHeight(keyboardUp: Bool, screenHeight: Double) -> Double {
        keyboardUp || screenHeight <= 700 ? 96 : 180
    }

    /// kosmos#11505 (Mona Lisa, 12-19): the GIF's largest height in the compact card, used when the card is too tall for its room
    /// even with the heading capped (an iPhone SE at the largest text sizes), with GIPHY's mark beside it; and in the card that
    /// scrolls, at 72 pt, so the person can still see what Send sends. A very wide GIF is held to `compactPictureWidth` instead
    /// (from about 2.4:1 in the compact card, 2.5:1 in the scrolling one), so it stays 72 pt or more up to 2.5:1 and is shorter
    /// past that (Mona Lisa: a very wide GIF is capped in width so the mark still fits beside it).
    static let compactPictureHeight: Double = 76
    static let scrollingPictureHeight: Double = 72
    /// The GIF's widest beside the mark: an iPhone SE's card has about 319 pt inside, less the 120 pt mark and an 8 pt gap.
    static let compactPictureWidth: Double = 180

    /// The words of `/giphy <words>`, folded as the board folds them ("" for none), or nil when the text is not the
    /// command. Only the exact word, first in the text, any case: "/giphys" is ordinary text.
    static func command(_ text: String) -> String? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let head = t.prefix(6)
        guard head.lowercased() == "/giphy" else { return nil }
        let rest = t.dropFirst(6)
        if let first = rest.unicodeScalars.first, !CharacterSet.whitespacesAndNewlines.contains(first) { return nil }
        return fold(String(rest))
    }
    /// Control characters out, runs of space folded (engine/gifs.js foldWords).
    static func fold(_ raw: String) -> String {
        let plain = String(String.UnicodeScalarView(raw.unicodeScalars.map { $0.value < 0x20 || $0.value == 0x7f ? " " : $0 }))
        return plain.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    }
    /// What stops the command before anything opens: nil when it can be searched.
    static func refusal(words: String) -> String? {
        if words.isEmpty { return "Type some words after /giphy, like /giphy high five." }
        if words.utf16.count > maxWords { return "Keep the words after /giphy to \(maxWords) characters or fewer." }
        return nil
    }
    /// The next place in the results for Shuffle: past the last one, back to the first.
    static func next(after offset: Int) -> Int { offset + 1 > maxOffset ? 0 : offset + 1 }

    struct Gif: Equatable {
        let id: String
        let title: String
        let preview: String       // the board's own address for the picture, "/api/gifs/image?url=..."
        let width: Int
        let height: Int
        let sendURL: String       // goes back to the board on Send, where it is checked again
        var user = ""             // kosmos#11505: the GIPHY account it came from, for GIPHY's creator credit, or ""
    }

    /// kosmos#11505: the creator credit's username, by the board's own rule (engine/gifs.js userOf): a letter or digit first,
    /// then letters, digits, _ and -, at most 50, and no "__" or "-_". Anything else is left out, never cleaned.
    static func user(_ v: Any?) -> String {
        guard let s = v as? String, (1...50).contains(s.count),
              s.range(of: "^[A-Za-z0-9][A-Za-z0-9_-]*$", options: .regularExpression) == s.startIndex..<s.endIndex,   // the whole name: ICU's $ also matches before a final newline
              !s.contains("__"), !s.contains("-_") else { return "" }
        return s
    }
    /// The line under the picture naming the GIF's creator, as the computer's ("by <name>"), or nil when GIPHY names none.
    static func creatorLine(_ user: String) -> String? { user.isEmpty ? nil : "by " + user }
    enum Found: Equatable {
        case gif(Gif)
        case none                 // nothing (more) for these words
        case refused(String)      // the board's reason, as a sentence
        case unanswered           // no answer, or one we could not read
    }

    static func searchRequest(mac: URL, words: String, offset: Int) -> URLRequest? {
        guard !words.isEmpty, words.utf16.count <= maxWords, (0...maxOffset).contains(offset),
              let body = try? JSONSerialization.data(withJSONObject: ["q": words, "offset": offset]) else { return nil }
        var r = URLRequest(url: URL(string: "/api/gifs/search", relativeTo: mac)!.absoluteURL)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = body
        return r
    }
    static func found(status: Int?, data: Data?) -> Found {
        guard let status, let data, let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return .unanswered }
        if status == 409, obj["ok"] as? Bool == false, let why = obj["because"] as? String, !why.isEmpty { return .refused(why) }
        if status != 200, let why = obj["error"] as? String, !why.isEmpty { return .refused(why) }   // the board's own words (400, 500)
        guard status == 200, obj["ok"] as? Bool == true else { return .unanswered }
        if obj["gif"] is NSNull || obj["gif"] == nil { return .none }
        guard let g = obj["gif"] as? [String: Any], let id = g["id"] as? String, !id.isEmpty,
              let p = g["preview"] as? [String: Any], let src = p["src"] as? String, src.hasPrefix(imagePrefix),
              let w = p["width"] as? Int, let h = p["height"] as? Int, w > 0, h > 0,
              let s = g["send"] as? [String: Any], let url = s["url"] as? String, url.hasPrefix("https://") else { return .unanswered }
        return .gif(Gif(id: id, title: g["title"] as? String ?? "", preview: src, width: w, height: h, sendURL: url, user: user(g["user"])))
    }
    static let imagePrefix = "/api/gifs/image?url="
    static func imageRequest(mac: URL, gif: Gif) -> URLRequest? {
        guard gif.preview.hasPrefix(imagePrefix), let u = URL(string: gif.preview, relativeTo: mac) else { return nil }
        let r = URLRequest(url: u.absoluteURL)
        return r
    }
    /// A GIF's bytes start GIF87a or GIF89a; anything else (an older board's page, say) is not shown.
    static func isGif(_ data: Data) -> Bool {
        let head = String(decoding: data.prefix(6), as: UTF8.self)
        return head == "GIF87a" || head == "GIF89a"
    }

    enum Scope: String { case agent, project }
    struct Copied: Equatable { let id: String; let name: String; let text: String }
    enum Attach: Equatable { case copied(Copied), refused(String), unanswered }

    /// Send copies the GIF into the conversation's files (POST /api/<agent|project>/<name>/gif); the message then goes
    /// as any message with a file does, carrying the text the board gives it.
    static func attachRequest(mac: URL, scope: Scope, owner: String, gif: Gif, words: String) -> URLRequest? {
        // ASCII letters and digits only stay as they are; everything else is percent-encoded, so the URL always parses.
        let unreserved = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.")
        guard !owner.isEmpty, owner.count <= 200,
              let name = owner.addingPercentEncoding(withAllowedCharacters: unreserved),
              let body = try? JSONSerialization.data(withJSONObject: ["url": gif.sendURL, "words": words, "user": gif.user]),   // kosmos#11505: the board puts the credit in the message
              let url = URL(string: "/api/\(scope.rawValue)/\(name)/gif", relativeTo: mac)?.absoluteURL else { return nil }
        var r = URLRequest(url: url)
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = body
        return r
    }
    static func attached(status: Int?, data: Data?) -> Attach {
        guard let status, let data, let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return .unanswered }
        if status == 409, let why = obj["because"] as? String, !why.isEmpty { return .refused(why) }
        if status != 200, let why = obj["error"] as? String, !why.isEmpty { return .refused(why) }
        guard status == 200, obj["ok"] as? Bool == true, let a = obj["attachment"] as? [String: Any],
              let id = a["id"] as? String, !id.isEmpty, let text = obj["text"] as? String, !text.isEmpty else { return .unanswered }
        return .copied(Copied(id: id, name: a["name"] as? String ?? "giphy.gif", text: text))
    }

    // The preview's lines (the composer logic test holds each to web/index.html).
    static func looking() -> String { "Looking for a GIF…" }
    static func showing(_ words: String) -> String { "Showing a GIF for \"\(words)\". Send, Shuffle or Cancel." }
    static let stillSending = "Sending, one moment."
    static let pressInAir = "Still sending. Press Send again in a moment."
    /// A GIF post the room refused: the reason, ended as a sentence, and how to send one again (the computer's verdict).
    static func notSentAgain(_ line: String) -> String {
        var s = line.replacingOccurrences(of: "\\s+$", with: "", options: .regularExpression)
        if let last = s.last, !".?!".contains(last) { s += "." }
        return s + " To send a GIF again, type /giphy again."
    }
    static func nothing(_ words: String) -> String { "No GIF found for \"\(words)\". Cancel and try other words." }
    static func noMore(_ words: String, holding: Bool) -> String {
        "No more GIFs for \"\(words)\"." + (holding ? " You can still send this one, or Shuffle to start again from the first." : " Shuffle starts again from the first.")
    }
    static func couldNotSearch(_ why: String?) -> String { why.map { "Could not search: \($0)." } ?? "Could not search for a GIF. Try again in a moment." }
    static func couldNotSend(_ why: String?) -> String { why.map { "Could not send: \($0)." } ?? "Could not send that GIF. Try again." }
    static let didNotLoad = "That GIF did not load. Shuffle for another, or Cancel."
}
