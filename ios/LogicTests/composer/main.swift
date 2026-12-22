import Foundation
// Tests for the composer's emoji button and dictation (kosmos#7268). Ends with one verdict line.
setvbuf(stdout, nil, _IOLBF, 0)
var passed = 0
var failed = 0
func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() { passed += 1; print("  ok   \(name)") } else { failed += 1; print("  FAIL \(name) (line \(line))") }
}
func section(_ name: String) { print(name) }
let repo = URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? ".")
let boardPage = (try? String(contentsOf: repo.appendingPathComponent("web/index.html"), encoding: .utf8)) ?? ""
check(boardPage.count > 100_000, "premise: the board's page was read")

section("the board's emoji, the same 80 in the same order")
if let start = boardPage.range(of: "const PJ_EMOJI = ["), let end = boardPage.range(of: "];", range: start.upperBound..<boardPage.endIndex) {
    let block = String(boardPage[start.upperBound..<end.lowerBound])
    let theirs = block.components(separatedBy: "'").enumerated().filter { $0.offset % 2 == 1 }.map(\.element)
    check(theirs.count == 80, "premise: the board's list was read (\(theirs.count))")
    check(theirs == ComposerExtras.emoji, "the phone's list is the board's")
} else { check(false, "the board's PJ_EMOJI was not found") }
check(Set(ComposerExtras.emoji).count == ComposerExtras.emoji.count, "no glyph twice")
check(boardPage.contains("aria-label=\"Add an emoji\"") && boardPage.contains("aria-label=\"Pick an emoji\""), "the board's words for the button and the panel")

section("a pick goes in at the cursor")
check(ComposerExtras.insert("👍", into: "ok then", selection: 2..<2) == ("ok👍 then", 3), "at the cursor, the cursor after it")
check(ComposerExtras.insert("👍", into: "ok then", selection: 3..<7) == ("ok 👍", 4), "a selection is replaced")
check(ComposerExtras.insert("👍", into: "ok", selection: nil) == ("ok👍", 3), "no cursor known: at the end")
check(ComposerExtras.insert("✌️", into: "", selection: nil) == ("✌️", 1), "an empty box; a two-scalar glyph is one character")
check(ComposerExtras.insert("👍", into: "ab", selection: 5..<9) == ("ab👍", 3), "a stale selection past the end: at the end, never a crash")
check(ComposerExtras.insert("👍", into: "a😀b", selection: 2..<2) == ("a😀👍b", 3), "counted in characters, not bytes or code units")

section("the send button (kosmos#7687)")
check(!ComposerExtras.showsSend(text: "", files: 0, dictating: false), "an empty box: the microphone, no send button")
check(!ComposerExtras.showsSend(text: " \n\t", files: 0, dictating: false), "spaces and new lines only: still the microphone")
check(ComposerExtras.showsSend(text: "ok", files: 0, dictating: false) && ComposerExtras.showsSend(text: "line one\nline two", files: 0, dictating: false),
      "words, one line or several: the send button")
check(ComposerExtras.showsSend(text: "", files: 1, dictating: false), "files with no words: the send button")
check(!ComposerExtras.showsSend(text: "ok", files: 1, dictating: true), "while dictating the microphone stays (it is the stop button)")
check(!ComposerExtras.showsSend(text: "ok", files: 0, dictating: true) && !ComposerExtras.showsSend(text: "", files: 0, dictating: true),
      "review 1: dictating alone keeps the microphone, with words or without")

section("dictation adds to the box")
check(ComposerExtras.dictated(base: "", heard: " send it today ") == "send it today", "an empty box: the words")
check(ComposerExtras.dictated(base: "Yes,", heard: "send it") == "Yes, send it", "one space between")
check(ComposerExtras.dictated(base: "Yes, ", heard: "send it") == "Yes, send it" && ComposerExtras.dictated(base: "Yes\n", heard: "ok") == "Yes\nok", "no second space after white space")
check(ComposerExtras.dictated(base: "Yes", heard: "  ") == "Yes", "nothing heard yet: the box as it was")
check(ComposerExtras.micLine(.ready) == nil && ComposerExtras.micLine(.listening) == nil, "no line while it can listen")
check(ComposerExtras.micLine(.denied)?.contains("Settings, Kosmos") == true, "refused: where to allow it")
check(ComposerExtras.micLine(.restricted) != nil && ComposerExtras.micLine(.unavailable)?.contains("Try again") == true, "restricted and unavailable each say so")
check(ComposerExtras.micLine(.unsupported)?.contains("language") == true && ComposerExtras.micLine(.unsupported)?.contains("Try again") != true, "an unsupported language never says try again")
check(!ComposerExtras.dictationOverridden(current: "Yes, send it", lastWritten: "Yes, send it"), "its own words: dictation goes on")
check(ComposerExtras.dictationOverridden(current: "", lastWritten: "ship it"), "Send cleared the box: dictation stops (no words come back)")
check(ComposerExtras.dictationOverridden(current: "ship it 👍", lastWritten: "ship it"), "an emoji or typing: dictation stops")
check(ComposerExtras.micLabel(listening: true) == "Stop dictating" && ComposerExtras.micLabel(listening: false) == "Dictate a message", "VoiceOver's words")

section("the composers' wiring (review 2: a refactor that drops either line is caught)")
// Comments are dropped first (review 3), so a line that only mentions a call never stands in for it.
func code(_ name: String) -> String {
    let src = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/\(name).swift"), encoding: .utf8)) ?? ""
    return src.components(separatedBy: "\n").map { $0.components(separatedBy: "//").first ?? "" }.joined(separator: "\n")
}
// One function's body, up to the next function (review 3: not the rest of the file).
func body(of fn: String, in src: String) -> String {
    let after = src.components(separatedBy: fn).dropFirst().first ?? ""
    return after.components(separatedBy: "\n    private func ").first ?? after
}
for name in ["ChatView", "RoomView"] {
    let src = code(name)
    let body = body(of: "private func send() {", in: src)
    let stopAt = body.range(of: "dictation.stop()")?.lowerBound
    let clearAt = body.range(of: name == "ChatView" ? "draftText = \"\"" : "draft = \"\"")?.lowerBound
    check(stopAt != nil && clearAt != nil && stopAt! < clearAt!, "\(name): send() stops dictation before it clears the box")
    check(src.contains("dictation.boxChanged(to:"), "\(name): the box's changes reach dictation")
}
// kosmos#11478 (its design shot, 12-18): an open /giphy preview left the chat list no room for a row (the shot had the keyboard up;
// landscape or large text does it with the keyboard down), and the blank check said "This conversation did not draw properly". It
// stands down while a preview is open, in its first look and in its confirmed one, and looks again when the preview closes.
let blankCheck = body(of: "private func diagCheckUIKit(count: Int, newest: [String]) {", in: code("ChatView"))
check(blankCheck.contains("if onScreen.isEmpty, visible, count > 0, !diagDone, giphyWords != nil {")
      && blankCheck.contains("!squeezeHeld,\n                  giphyWords == nil,")
      && code("ChatView").contains(".onChange(of: giphyWords) { now in if now == nil, onScreen.isEmpty { diagLookAgain() } }"),
      "ChatView: the blank check stands down under an open GIF preview, and looks again when it closes")
check(code("GiphyPreview").contains("label: { Text(\"Send\").foregroundColor(Palette.card).padding(.vertical, 4).frame(minHeight: 30) }"),
      "GiphyPreview: Send's label is the card colour, readable on the dark mode's light fill")
// Mona's review (12-18), as the computer's preview on a phone (#10648): the three buttons are 44 pt tall (a 30 pt label inside
// the bordered styles' 7 pt above and below), side by side only when their words fit, and the conversation says whether the
// keyboard is up, so the picture is smaller then.
let preview = code("GiphyPreview")
check(preview.contains("Text(\"Shuffle\").padding(.vertical, 4).frame(minHeight: 30)") && preview.contains("Text(\"Cancel\").padding(.vertical, 4).frame(minHeight: 30)")
      && !preview.contains("Button(\"Shuffle\")") && !preview.contains("Button(\"Cancel\")"),
      "GiphyPreview: Shuffle and Cancel are 44 pt tall, as Send")
check(preview.contains("ViewThatFits(in: .horizontal) {\n            HStack(spacing: 8) { buttons }\n            VStack(alignment: .leading, spacing: gap) { buttons }"),
      "GiphyPreview: the buttons stack when their words do not fit in one row")
check(preview.contains("Giphy.pictureHeight(keyboardUp: keyboardUp, screenHeight:")
      && code("ChatView").contains("GiphyPreview(words: words, scope: .agent, keyboardUp: composerFocused || trayOpen || emojiOpen,")
      && code("RoomView").contains("GiphyPreview(words: words, scope: .project, keyboardUp: typing || trayOpen || emojiOpen,"),
      "GiphyPreview: both conversations pass the keyboard in, and the picture's height follows it")
// kosmos#11478 follow-ups: a refused /giphy keeps its line until the words change (the same blocked pair as a refused send),
// and /giphy records lastSent as a send does (kosmos#7348), after dictation stops and before the box is cleared.
let chatGiphy = code("ChatView"), roomGiphy = code("RoomView")
check(chatGiphy.contains("if let why = Giphy.refusal(words: words) { composerNote = why; blocked = (draftText, why); return }")
      && roomGiphy.contains("if let why = Giphy.refusal(words: words) { client.attachLine[attachKey] = why; blocked = (draft, why); Self.say(why); return }"),
      "a refused /giphy sets blocked, so its line clears when the words change")
for (name, src, rec, clear) in [("ChatView", chatGiphy, "lastSent = (draftText, Date())", "draftText = \"\""),
                                ("RoomView", roomGiphy, "lastSent = (draft, Date())", "draft = \"\"; replyMention = nil")] {
    let giphy = src.components(separatedBy: "Giphy.refusal(words: words)").dropFirst().first ?? ""
    let stop = giphy.range(of: "dictation.stop()"), rec1 = giphy.range(of: rec), cl = giphy.range(of: clear)
    check(stop != nil && rec1 != nil && cl != nil && stop!.lowerBound < rec1!.lowerBound && rec1!.lowerBound < cl!.lowerBound,
          "\(name): /giphy stops dictation, records lastSent, then clears the box")
}
// Review 3: the room keeps its draft on every change of the box, so a stop there ended dictation after one word.
let keep = body(of: "private func keepDraft() {", in: code("RoomView"))
check(!keep.isEmpty && !keep.contains("dictation.stop") && !keep.contains("dictation.reset"), "RoomView: keeping the draft (on every keystroke) never stops dictation")
// Review 4: the other wiring sites, each pinned.
for name in ["ChatView", "RoomView"] {
    let src = code(name)
    check(src.contains("dictation.reset(); emojiOpen = false }"), "\(name): leaving resets dictation and closes the panel")
    check(src.components(separatedBy: "dictation.reset(); emojiOpen = false").count - 1 >= 2, "\(name): another account resets them too")
    // Inside the guard itself (review 5), not anywhere in the file. kosmos#7346: the guard reads the shared reason rule,
    // which takes dictation.busy right after it.
    let guardBody = src.components(separatedBy: name == "ChatView" ? "private var canSend: Bool {" : "private var canPost: Bool {").dropFirst().first.map { String($0.prefix(600)) } ?? ""
    check(guardBody.contains(name == "ChatView" ? "sendBlocked == nil" : "postBlocked == nil") && guardBody.contains("dictating: dictation.busy"), "\(name): Send waits while dictating or finishing")
}
// Review 5: dictation's own setup changes the category and the route; only headphones in or out may stop it, and an
// interruption only when it begins.
let extras = code("ComposerExtras")
check(extras.contains("case .oldDeviceUnavailable?, .newDeviceAvailable?:") && extras.contains("return before == now ? .ignore : .headphones") && !extras.contains(".categoryChange?"), "a route change stops dictation only when headphones change the microphone input")
check(extras.contains("== .began ? .interruptionBegan : .ignore"), "an interruption stops it only when it begins")
check(extras.contains("if live && state == .listening && !engine.isRunning"), "an engine change stops it only when the engine really stopped, never while finishing")
check(extras.contains("case .mediaReset, .headphones: if active") && extras.contains("case .background: if active"), "headphones, a media reset and locking the phone leave finishing to complete")
check(extras.contains("[1110, 203]"), "both of Speech's silence codes count as nothing said")
for name in ["ChatView", "RoomView"] { check(code(name).contains(".onChange(of: searchFocused) { focused in if focused { emojiOpen = false } }"), "\(name): opening search closes the emoji panel") }
check(extras.contains("if finishing { return }") && extras.contains(".disabled(dictation.finishing)"), "a press while the last words land does not throw them away, and the dots cannot be pressed")
check(extras.contains("if state == .denied, !busy, SFSpeechRecognizer.authorizationStatus() == .authorized"), "coming back clears a refusal only once both are really allowed (never on the alert's own dismissal)")
check(extras.contains("&& !silent && self.state == .listening"), "no refusal for silence or after a stop by hand")
// The few lines before the draft is saved on leaving must stop dictation first.
let chat = code("ChatView")
let beforeSave = chat.components(separatedBy: "client.drafts[agent.session] = draftText").first.map { String($0.suffix(400)) } ?? ""
check(chat.contains("client.drafts[agent.session] = draftText") && beforeSave.contains("dictation.stop()"), "ChatView: dictation stops before the draft is saved on leaving")

section("the reasons iOS shows the first time")
let pbx = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos.xcodeproj/project.pbxproj"), encoding: .utf8)) ?? ""
check(pbx.components(separatedBy: "INFOPLIST_KEY_NSSpeechRecognitionUsageDescription = ").count - 1 == 2, "speech recognition has a reason, in both builds")
check(pbx.components(separatedBy: "you dictate a message or record a video").count - 1 == 2, "the microphone's reason names dictation, in both builds")
// kosmos#11677 (1.1 review check): Talk mode opens the microphone and sends by itself after a pause, so both reasons say so,
// and the speech reason no longer promises that nothing is ever sent until the person sends it.
check(pbx.components(separatedBy: "and in Talk mode, when you talk with an agent hands-free").count - 1 == 2, "the microphone's reason names Talk mode, in both builds")
check(pbx.components(separatedBy: "In Talk mode, your words are sent when you pause").count - 1 == 2, "the speech reason says Talk mode sends after a pause, in both builds")
check(pbx.components(separatedBy: "not sent until you send it").count - 1 == 2 && pbx.components(separatedBy: "When you press the microphone, your message is not sent until you send it.").count - 1 == 2, "the speech reason promises not-sent-until-you-send only for the microphone, in both builds")

print("")
section("the send button's wiring (kosmos#7687 review 1)")
do {
    let chat = code("ChatView"), room = code("RoomView"), extras = code("ComposerExtras")
    check(chat.contains("showsSend(text: draftText, files: attachedHere.count, dictating: dictation.busy) {") && chat.contains("ComposerSendButton(label: \"Send\", dictationEnded: dictation.endedAt) { sendOrSayWhy() }"),
          "the chat shows the send button from its own words, files and dictation, and it sends through sendOrSayWhy")
    check(room.contains("showsSend(text: Board.isOnlyMention(draft, mention: replyMention) ? \"\" : draft, files: attachedHere.count, dictating: dictation.busy) {") && room.contains("ComposerSendButton(label: \"Post\", dictationEnded: dictation.endedAt) { postOrSayWhy() }"),
          "the room does too, with a reply's @name alone counted as no words, and it posts through postOrSayWhy")
    check(extras.contains(".keyboardShortcut(.return, modifiers: .command)") && extras.contains("if ComposerExtras.sendTakes(now: Date(), dictationEnded: dictationEnded) { action() }"),
          "Cmd-Return sends, and a tap in the button's first moment is not taken")
    check(extras.contains("scheme == .dark ? .black : .white"), "a dark glyph on the light dark-mode fill")
    // Review 3: stop() stamps when dictation ended, before it clears finishing (finish()'s path), so the guard has a time.
    let stamp = extras.range(of: "if finishing || active { endedAt = Date() }"), cleared = extras.range(of: "        finishing = false\n        live = false")
    check(stamp != nil && cleared != nil && stamp!.lowerBound < cleared!.lowerBound, "stop() records when dictation ended, before clearing finishing")
    // Review 2: the guard is keyed on dictation ending, never on the button appearing.
    let t0 = Date(timeIntervalSince1970: 1000)
    check(ComposerExtras.sendTakes(now: t0, dictationEnded: nil), "no dictation: a send right after the first character goes through")
    check(!ComposerExtras.sendTakes(now: t0.addingTimeInterval(0.2), dictationEnded: t0), "a tap 0.2 s after dictation ended is refused (the second tap on Stop)")
    check(ComposerExtras.sendTakes(now: t0.addingTimeInterval(0.5), dictationEnded: t0), "and 0.5 s after it goes through")
}
section("kosmos#9923: a pasted file is read as its own bytes, and named")
do {
    // As Files put a copied PDF on the pasteboard on iOS 27 (measured, card 12-05): its private type first, then the PDF.
    check(PastedFile.readType(["com.apple.DocumentManager.FINode.File", "com.adobe.pdf"]) == "com.adobe.pdf", "a PDF copied in Files is read as the PDF, past Files' private type")
    check(PastedFile.holdsFile(["com.apple.DocumentManager.FINode.File", "com.adobe.pdf"]), "and the tray offers Paste for it")
    check(PastedFile.readType(["public.png"]) == "public.png", "a copied picture is read as itself")
    // CONTROLS: words and addresses stay words; the box takes those.
    check(PastedFile.readType(["public.utf8-plain-text"]) == nil, "CONTROL: copied words are not a file")
    check(PastedFile.readType(["public.file-url", "public.utf8-plain-text"]) == nil, "CONTROL: a file:// address is not the file")
    check(PastedFile.readType(["public.url"]) == nil, "CONTROL: a web address is not a file")
    check(PastedFile.readType(["com.apple.DocumentManager.FINode.File"]) == nil, "CONTROL: Files' private type alone is nothing to read")
    check(PastedFile.readType(["public.html"]) == nil, "CONTROL: copied rich text (HTML) is words, not a file")
    // Review 1: words copied in Safari or Mail carry a web archive too, which is data but is the same words.
    check(PastedFile.readType(["public.rtf", "public.html", "com.apple.webarchive", "public.utf8-plain-text"]) == nil, "CONTROL: words copied in Safari are words (their web archive is not a file)")
    check(PastedFile.readType(["com.apple.flat-rtfd", "public.rtf", "public.utf8-plain-text"]) == nil, "CONTROL: words copied with pictures (rtfd) are words")
    // Review 4: the web archive and rtfd rule on its own, with no text type beside it to refuse first.
    check(PastedFile.readType([PastedFile.filesMark]) == nil && PastedFile.readType([PastedFile.filesMark, "com.adobe.pdf"]) == "com.adobe.pdf",
          "Files' mark is never the type read, known to this machine or not (review 7)")
    check(PastedFile.readType(["com.apple.webarchive"]) == nil, "CONTROL: a web archive alone is words, not a file")
    check(PastedFile.readType(["com.apple.flat-rtfd"]) == nil, "CONTROL: rtfd alone is words, not a file")
    check(PastedFile.readType(["public.png", "public.utf8-plain-text"]) == nil, "CONTROL: a picture offered beside words is words (the box pastes them)")
    check(PastedFile.readType([PastedFile.filesMark, "public.plain-text"]) == "public.plain-text", "a text file copied in Files is a file")
    check(!PastedFile.holdsFile([]), "an empty pasteboard offers no Paste")
    let t0 = Date(timeIntervalSince1970: 1_764_900_000)   // 2025-12-05 02:00:00 UTC
    let utc = TimeZone(identifier: "UTC")!
    check(PastedFile.name(suggested: "Contract draft.pdf", type: "com.adobe.pdf", at: t0) == "Contract draft.pdf", "the copying app's name is kept")
    check(PastedFile.name(suggested: "Contract draft", type: "com.adobe.pdf", at: t0) == "Contract draft.pdf", "with the type's extension when it has none")
    check(PastedFile.name(suggested: "Report v1.2", type: "com.adobe.pdf", at: t0) == "Report v1.2.pdf", "a dot in the name is not the extension (Report v1.2 is a PDF)")
    check(PastedFile.name(suggested: "Scan.PDF", type: "com.adobe.pdf", at: t0) == "Scan.PDF", "a name already of the type keeps its own extension")
    check(PastedFile.name(suggested: "  ", type: "public.png", at: t0, zone: utc) == "Pasted 2025-12-05 at 02.00.00.png", "no name: Pasted and the time")
    check(PastedFile.name(suggested: nil, type: "public.png", at: t0, number: 2, zone: utc) == "Pasted 2025-12-05 at 02.00.00 (2).png", "the second of one paste is numbered")
}
section("kosmos#9923 review 5: one paste's plan, as the chat and the room both decide it")
do {
    let pdf = [PastedFile.filesMark, "com.adobe.pdf"], png = ["public.png"], words = ["public.utf8-plain-text"]
    let limit = "A message can carry 10 files."
    check(PastedFile.plan([pdf, png], waiting: 0, maxFiles: 10, limitLine: limit) == .init(take: [0, 1], line: nil), "two files, room for both: both, no line")
    check(PastedFile.plan([pdf, words, png], waiting: 0, maxFiles: 10, limitLine: limit) == .init(take: [0, 2], line: PastedFile.partlyUnreadableLine), "words among files: the files, and the line says some could not be added")
    check(PastedFile.plan([pdf, png, pdf], waiting: 8, maxFiles: 10, limitLine: limit) == .init(take: [0, 1], line: limit), "room for two of three: the first two, and the limit's words")
    check(PastedFile.plan([pdf], waiting: 10, maxFiles: 10, limitLine: limit) == .init(take: [], line: limit), "no room: nothing read, the limit's words")
    check(PastedFile.plan([words], waiting: 0, maxFiles: 10, limitLine: limit) == .init(take: [], line: PastedFile.wordsLine), "only words: nothing read, and it says to paste them in the box")
    check(PastedFile.plan([["com.apple.DocumentManager.FINode.File"]], waiting: 0, maxFiles: 10, limitLine: limit) == .init(take: [], line: PastedFile.unreadableLine), "nothing readable and no words: could not read")
    check(PastedFile.plan([pdf], waiting: 12, maxFiles: 10, limitLine: limit).take.isEmpty, "more waiting than the limit is no room, not a negative count")
}
section("kosmos#11478: /giphy, read and asked as the computer does (kosmos#10648)")
do {
    let gifsJS = (try? String(contentsOf: repo.appendingPathComponent("engine/gifs.js"), encoding: .utf8)) ?? ""
    check(gifsJS.contains("const MAX_QUERY_CHARS = \(Giphy.maxWords);") && gifsJS.contains("const MAX_OFFSET = \(Giphy.maxOffset);")
          && gifsJS.contains("const ATTRIBUTION = '\(Giphy.attribution)';"), "the limits and the attribution are the board's")
    check(Giphy.command("/giphy high five") == "high five" && Giphy.command("  /GIPHY   high \n five ") == "high five", "the command and its words, any case, folded")
    check(Giphy.command("/giphy") == "" && Giphy.command("/giphy   ") == "", "the command with no words")
    // The computer's .gif-preview-pic: 96 with the keyboard up or at max-height 700px, 220 (180 here, the phone's own) otherwise.
    check(Giphy.pictureHeight(keyboardUp: true, screenHeight: 932) == 96, "keyboard up: the small picture, even on a tall phone")
    check(Giphy.pictureHeight(keyboardUp: false, screenHeight: 667) == 96 && Giphy.pictureHeight(keyboardUp: false, screenHeight: 700) == 96,
          "a screen 700 pt tall or less: the small picture")
    check(Giphy.pictureHeight(keyboardUp: false, screenHeight: 701) == 180 && Giphy.pictureHeight(keyboardUp: false, screenHeight: 844) == 180,
          "CONTROL: a taller screen with the keyboard down keeps the larger picture")
    check(Giphy.command("/giphys party") == nil && Giphy.command("say /giphy party") == nil && Giphy.command("hello") == nil, "anything else is ordinary text")
    check(Giphy.command("/giphy a\u{0007}b") == "a b", "control characters become spaces")
    check(Giphy.refusal(words: "") == "Type some words after /giphy, like /giphy high five."
          && boardPage.contains("'Type some words after /giphy, like /giphy high five.'"), "no words: the computer's line")
    check(Giphy.refusal(words: String(repeating: "a", count: 51)) == "Keep the words after /giphy to 50 characters or fewer."
          && Giphy.refusal(words: String(repeating: "a", count: 50)) == nil, "fifty characters at most")
    check(Giphy.next(after: 0) == 1 && Giphy.next(after: 49) == 0, "Shuffle walks on, then starts again from the first")
    check(Giphy.showing("high five") == "Showing a GIF for \"high five\". Send, Shuffle or Cancel."
          && boardPage.contains("'\". Send, Shuffle or Cancel.'"), "showing: the computer's line, with what to do next")
    for line in [Giphy.onlyYou, Giphy.looking(), Giphy.didNotLoad, Giphy.stillSending, Giphy.pressInAir, "No more GIFs for \"", "Could not search for a GIF. Try again in a moment.",
                 "Could not send that GIF. Try again.", "Cancel and try other words.", " Shuffle starts again from the first."] {
        check(boardPage.contains(line), "the computer's words: \(line)")
    }
    let mac = URL(string: "https://studio.kosmosplus.com")!
    let s = Giphy.searchRequest(mac: mac, words: "high five", offset: 3)
    let sb = s?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(s?.url?.absoluteString == "https://studio.kosmosplus.com/api/gifs/search" && s?.httpMethod == "POST" && sb?["q"] as? String == "high five" && sb?["offset"] as? Int == 3,
          "a search asks the board, never GIPHY")
    check(boardPage.contains("fetch('/api/gifs/search', { method: 'POST'"), "the computer's page asks the same route")
    check(Giphy.searchRequest(mac: mac, words: "", offset: 0) == nil && Giphy.searchRequest(mac: mac, words: "x", offset: 50) == nil, "nothing to ask, or past the last result: not asked")
    let one = Data(#"{"ok":true,"attribution":"Powered by GIPHY","gif":{"id":"abc123","title":"High Five","preview":{"src":"/api/gifs/image?url=https%3A%2F%2Fmedia.giphy.com%2Fa.gif","width":200,"height":150},"send":{"url":"https://media.giphy.com/b.gif","width":480,"height":360}}}"#.utf8)
    let gFound: Giphy.Gif? = { if case .gif(let x) = Giphy.found(status: 200, data: one) { return x }; return nil }()
    let g = gFound ?? Giphy.Gif(id: "", title: "", preview: "", width: 0, height: 0, sendURL: "")
    check(gFound != nil && g.preview.hasPrefix("/api/gifs/image?url=") && g.width == 200 && g.sendURL == "https://media.giphy.com/b.gif", "a found GIF is read")
    // kosmos#11505: GIPHY's creator credit, by the board's rule (engine/gifs.js userOf), shown as the computer shows it.
    check(Giphy.user("dana_k") == "dana_k" && Giphy.user("A-1") == "A-1" && Giphy.user(String(repeating: "a", count: 50)).count == 50,
          "a username GIPHY names is kept")
    check(Giphy.user("@all") == "" && Giphy.user("a.b") == "" && Giphy.user("a b") == "" && Giphy.user("_a") == "" && Giphy.user("a__b") == ""
          && Giphy.user("a-_b") == "" && Giphy.user(String(repeating: "a", count: 51)) == "" && Giphy.user(nil) == "" && Giphy.user(7) == ""
          && Giphy.user("dana\n") == "" && Giphy.user("a\nb") == "" && Giphy.user("\u{e9}") == "",
          "anything else is left out, never cleaned")
    check(Giphy.creatorLine("dana_k") == "by dana_k" && Giphy.creatorLine("") == nil, "the creator's line, only when GIPHY names one")
    let previewView = code("GiphyPreview")
    check(previewView.contains("if let by = gif.flatMap({ Giphy.creatorLine($0.user) }) {")
          && previewView.contains("Image(colorScheme == .dark ? \"GiphyMarkDark\" : \"GiphyMarkLight\")")
          && previewView.contains(".accessibilityLabel(Giphy.attribution)")
          && !previewView.contains("Text(Giphy.attribution)"),
          "GiphyPreview shows the creator's line and GIPHY's mark (read as its words), not the words as text")
    // Mona Lisa (12-19): never under 72 pt, a 16:9 GIF included, and the widest still leaves the mark room on an SE.
    check(min(Giphy.scrollingPictureHeight, Giphy.compactPictureWidth * 9 / 16) >= 72
          && Giphy.compactPictureHeight >= Giphy.scrollingPictureHeight && Giphy.compactPictureWidth + 8 + 120 <= 375 - 56,
          "a 16:9 GIF stays 72 pt or more beside the mark, and the row fits inside an iPhone SE's card")
    // Mona Lisa (12-18), the largest text sizes on a small phone: the keyboard goes as the preview opens, the card falls back to
    // scrolling above whole buttons, the credit wraps, and the line that repeats the buttons is left to VoiceOver.
    check(code("ChatView").contains("if typeSize.isAccessibilitySize { composerFocused = false }\n            giphyWords = words")
          && code("RoomView").contains("if typeSize.isAccessibilitySize { typing = false }\n            giphyWords = words"),
          "both conversations put the keyboard away as a preview opens at the accessibility sizes")
    check(previewView.contains("ViewThatFits(in: .vertical) {") && previewView.contains("ScrollView {")
          && previewView.contains("@ViewBuilder private func top(capped: Bool, compactPicture: Double? = nil) -> some View {")
          && previewView.contains("                top(capped: true, compactPicture: Giphy.compactPictureHeight)\n                buttonRow(gap: 6)")
          && previewView.contains("                        top(capped: true, compactPicture: Giphy.scrollingPictureHeight)")
          && previewView.contains("let wide = maxWidth.map { min($0, capped * ratio) } ?? capped * 4 / 3")
          && previewView.contains("let tall = maxWidth == nil ? capped : min(capped, wide / ratio)")
          && previewView.contains(".frame(maxWidth: CGFloat(wide), maxHeight: CGFloat(tall), alignment: .leading)")
          && previewView.contains("HStack(alignment: .bottom, spacing: 8) {\n                gifView(maxHeight: compactPicture, maxWidth: Giphy.compactPictureWidth)\n                mark\n            }\n            credit")
          && previewView.contains(".dynamicTypeSize(...(capped ? DynamicTypeSize.accessibility1 : DynamicTypeSize.accessibility5))")
          && previewView.contains("                top(capped: false)\n                buttonRow(gap: 8)")
          && previewView.contains("                top(capped: true)\n                buttonRow(gap: 8)")
          && previewView.contains(".accessibilityIdentifier(\"giphy-scroll\")\n                buttonRow(gap: 6)")
          && previewView.contains("private var lineRepeatsButtons: Bool { typeSize.isAccessibilitySize && line == Giphy.showing(words) }")
          && previewView.contains("if let line, !lineRepeatsButtons {") && previewView.contains("if let line, lineRepeatsButtons { Color.clear")
          && previewView.contains("Text(by).font(.footnote).foregroundColor(Palette.secondary).fixedSize(horizontal: false, vertical: true)"),
          "GiphyPreview: scrolls above its buttons when too tall, wraps the credit, and draws no repeat of the buttons at the largest sizes")
    check(boardPage.contains("from.textContent = body.gif.user ? 'by ' + body.gif.user : '';"), "the computer's creator line is the same words")
    let withUser = Data(#"{"ok":true,"gif":{"id":"a","title":"","user":"dana_k","preview":{"src":"/api/gifs/image?url=x","width":1,"height":1},"send":{"url":"https://media.giphy.com/b.gif"}}}"#.utf8)
    let gUser: String = { if case .gif(let x) = Giphy.found(status: 200, data: withUser) { return x.user }; return "?" }()
    let withBad = Data(#"{"ok":true,"gif":{"id":"a","user":"@all","preview":{"src":"/api/gifs/image?url=x","width":1,"height":1},"send":{"url":"https://media.giphy.com/b.gif"}}}"#.utf8)
    let gBad: String = { if case .gif(let x) = Giphy.found(status: 200, data: withBad) { return x.user }; return "?" }()
    check(gUser == "dana_k" && gBad == "" && g.user == "", "the board's creator is read, a bad one is left out, and none is none")
    check(Giphy.found(status: 200, data: Data(#"{"ok":true,"gif":null}"#.utf8)) == Giphy.Found.none, "nothing (more) found")
    check(Giphy.found(status: 409, data: Data(#"{"ok":false,"because":"GIF search is off"}"#.utf8)) == .refused("GIF search is off"), "the board's reason")
    check(Giphy.found(status: 404, data: Data("<!doctype html>".utf8)) == .unanswered && Giphy.found(status: nil, data: nil) == .unanswered, "an older board's page, or no answer")
    let elsewhere = Data(#"{"ok":true,"gif":{"id":"a","preview":{"src":"https://media.giphy.com/a.gif","width":1,"height":1},"send":{"url":"https://media.giphy.com/b.gif"}}}"#.utf8)
    check(Giphy.found(status: 200, data: elsewhere) == .unanswered, "a preview not served by the board is never fetched")
    check(Giphy.imageRequest(mac: mac, gif: g)?.url?.absoluteString == "https://studio.kosmosplus.com/api/gifs/image?url=https%3A%2F%2Fmedia.giphy.com%2Fa.gif", "the picture comes from the board")
    check(Giphy.isGif(Data("GIF89a....".utf8)) && Giphy.isGif(Data("GIF87a".utf8)) && !Giphy.isGif(Data("<!doct".utf8)) && !Giphy.isGif(Data()), "only GIF bytes are shown")
    let a = Giphy.attachRequest(mac: mac, scope: .project, owner: "spring catalogue", gif: g, words: "high five")
    let ab = a?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(a?.url?.absoluteString == "https://studio.kosmosplus.com/api/project/spring%20catalogue/gif" && a?.httpMethod == "POST"
          && ab?["url"] as? String == g.sendURL && ab?["words"] as? String == "high five", "Send copies the GIF into the conversation")
    var gc = g; gc.user = "dana_k"
    let cb = Giphy.attachRequest(mac: mac, scope: .agent, owner: "cleo", gif: gc, words: "x")?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(cb?["user"] as? String == "dana_k" && ab?["user"] as? String == "", "kosmos#11505: Send carries the creator, so the board puts the credit in the message")
    check(boardPage.contains("JSON.stringify({ url: st.gif.send.url, words, user: st.gif.user || '' })"), "the computer's Send carries it the same way")
    check(Giphy.attachRequest(mac: mac, scope: .agent, owner: "cleo", gif: g, words: "x")?.url?.path == "/api/agent/cleo/gif" && Giphy.attachRequest(mac: mac, scope: .agent, owner: "", gif: g, words: "x") == nil,
          "an agent's chat too; no owner, no request")
    check(boardPage.contains("fetch('/api/' + scope + '/' + encodeURIComponent(owner) + '/gif'"), "the computer's page copies by the same route")
    check(Giphy.attached(status: 200, data: Data(#"{"ok":true,"attachment":{"id":"f1","name":"giphy-high-five.gif"},"text":"GIF: high five (Powered by GIPHY)"}"#.utf8))
          == .copied(.init(id: "f1", name: "giphy-high-five.gif", text: "GIF: high five (Powered by GIPHY)")), "the copy's file and the words it is sent with")
    check(Giphy.attached(status: 409, data: Data(#"{"ok":false,"because":"that GIF is too large to send; Shuffle for another"}"#.utf8)) == .refused("that GIF is too large to send; Shuffle for another")
          && Giphy.attached(status: 500, data: Data("{}".utf8)) == .unanswered, "a refusal and a failure")
    check(Giphy.attached(status: 500, data: Data(#"{"error":"we could not add that GIF; try again"}"#.utf8)) == .refused("we could not add that GIF; try again")
          && Giphy.found(status: 400, data: Data(#"{"error":"GIF search failed; try again"}"#.utf8)) == .refused("GIF search failed; try again"),
          "the board's own words on a failure, as the computer shows them")
    check(Giphy.attachRequest(mac: mac, scope: .agent, owner: "café", gif: g, words: "x")?.url?.path == "/api/agent/café/gif",
          "a name with a letter outside ASCII is encoded, never a crash")
    check(Giphy.notSentAgain("Not posted: the room is archived") == "Not posted: the room is archived. To send a GIF again, type /giphy again."
          && Giphy.notSentAgain("Not posted. ") == "Not posted. To send a GIF again, type /giphy again."
          && boardPage.contains("' To send a GIF again, type /giphy again.'"), "a refused room GIF: the computer's line, and no words back in the box")
    check(Giphy.couldNotSearch("x") == "Could not search: x." && Giphy.couldNotSend(nil) == "Could not send that GIF. Try again.", "the lines around the board's reason")
}
print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed + failed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
