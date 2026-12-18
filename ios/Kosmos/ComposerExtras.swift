import SwiftUI
import Speech
import AVFoundation

// kosmos#7268: the emoji button, its panel and the dictation microphone, shared by a direct message's composer
// (ChatView) and a project room's (RoomView). The words and rules are in ComposerLogic.swift (tested).

// The greyed-out face inside the message box (the board's .emojibtn), 44pt to press.
struct ComposerEmojiButton: View {
    let open: Bool
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: open ? "keyboard" : "face.smiling")
                .font(.system(size: 20))
                .foregroundColor(Palette.tertiary)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(open ? "Back to the keyboard" : ComposerExtras.emojiLabel)
        .accessibilityHint(open ? "" : ComposerExtras.emojiHint)
    }
}

// The microphone beside it: grey at rest, red while listening (a press stops it). While the last words land after a
// stop (review 6), the simple dots, not pressable: a second press there would throw those words away.
struct ComposerMicButton: View {
    @ObservedObject var dictation: Dictation
    let action: () -> Void
    var body: some View {
        let on = dictation.active
        Button(action: action) {
            Group {
                if dictation.finishing { SweepDots(size: 16, scales: false) }   // kosmos#8058: the simple dots, at the orb's fixed 16 pt (the icon beside it does not grow either); the button says what is happening
                else {
                    Image(systemName: on ? "stop.circle.fill" : "mic")
                        .font(.system(size: 20))
                        .foregroundColor(on ? Palette.dangerWord : Palette.tertiary)
                }
            }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .disabled(dictation.finishing)
        .accessibilityLabel(dictation.finishing ? "Finishing dictation" : ComposerExtras.micLabel(listening: on))
        .accessibilityHint(on || dictation.finishing ? "" : ComposerExtras.micHint)
    }
}

// kosmos#7687: the send button in the microphone's place once there is something to send: a paper plane on a filled
// rounded square (Discord's, Josh 10-31), with a 44 pt tap area. Tapping it sends, or says why it cannot (the caller's).
struct ComposerSendButton: View {
    let label: String   // "Send" in a chat, "Post" in a project room
    let dictationEnded: Date?   // review 2: when dictation last ended (Dictation.endedAt)
    let action: () -> Void
    @Environment(\.colorScheme) private var scheme
    // Review 1 and 2: the button appears where the stop button was, so a quick second tap on Stop would send words nobody
    // has read. Only a tap within ComposerExtras.sendSettle of dictation ending is refused; typing, pasting, a file or Cmd-Return send at once.
    var body: some View {
        Button { if ComposerExtras.sendTakes(now: Date(), dictationEnded: dictationEnded) { action() } } label: {
            Image(systemName: "paperplane.fill")
                .font(.system(size: 15, weight: .semibold))
                // Review 1: Palette.link is light blue in dark mode, where white on it is about 2:1; black there is about 11:1.
                .foregroundColor(scheme == .dark ? .black : .white)
                .frame(width: 34, height: 34)
                .background(RoundedRectangle(cornerRadius: 9, style: .continuous).fill(Palette.link))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .keyboardShortcut(.return, modifiers: .command)   // review 1: a hardware keyboard sends with Cmd-Return
        .accessibilityLabel(label)
        .accessibilityIdentifier("composer-send")
    }
}

// The board's emoji panel (#pj-emoji): the 80 glyphs in a grid, in place of the keyboard while open.
struct EmojiPanel: View {
    let pick: (String) -> Void
    var body: some View {
        ScrollView {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 8), spacing: 2) {
                ForEach(ComposerExtras.emoji, id: \.self) { glyph in
                    Button { pick(glyph) } label: {
                        Text(glyph).font(.system(size: 28)).frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .accessibilityLabel(glyph)
                }
            }
            .padding(8)
        }
        .frame(height: 216)
        .background(Palette.card.ignoresSafeArea(edges: .bottom))   // review 8: down under the home indicator
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Pick an emoji")   // the board's aria-label
    }
}

// Dictation into the message box: the words heard so far go after what was already there (ComposerExtras.dictated).
// Asks for speech recognition and the microphone the first time, with the reasons in Info.plist. On this iPhone when it
// can (requiresOnDeviceRecognition), so what is said stays on the phone where the phone allows it.
// kosmos#7268 review 3: one emoji pick, with an id, so two quick taps on the same glyph are two picks.
extension ComposerExtras {
    struct Pick: Equatable { let id = UUID(); let glyph: String }
}

@MainActor final class Dictation: ObservableObject {
    @Published private(set) var state: ComposerExtras.Mic = .ready
    // A start in progress (awaiting permission or setup): the button already shows its stop look, and a press cancels.
    @Published private(set) var starting = false
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var base = ""
    private var lastWritten = ""
    private var heard = false
    // Review 6: kept for the whole session, as Apple's own sample does; nothing promises the task keeps it alive.
    private var recognizer: SFSpeechRecognizer?
    private var current: (() -> String)?
    private var onText: ((String) -> Void)?
    private var tapInstalled = false
    // Results are written while this is set: through listening, and after a stop by hand until the last words arrive.
    private var live = false
    // After a stop by hand, while the last words are still on their way (review 4: Send waits for them, a press ends it).
    @Published private(set) var finishing = false
    // kosmos#7687 review 2: when dictation last ended, so the send button (which appears where the stop button was) can
    // refuse only the taps that came right after it, not every first moment of the button.
    @Published private(set) var endedAt: Date?
    // Listening, starting or finishing: Send waits, so a message never goes without its last words (review 4).
    var busy: Bool { active || finishing }
    // A generation, so a second press, a stop or a leave during the awaits cancels a start, and an old recognition task
    // can never write for or stop a newer one (review 1).
    private var generation = 0
    // The app's audio session as it was before dictation, put back whenever dictation lets go (review 1 and 2: a video
    // played later must be heard, including after a failed start). Kept only once, never overwritten by our own. The
    // session is deactivated only after dictation's own setActive(true) succeeded (review 3); nothing else in the app
    // uses the audio session today, so that is also the only activation there is (review 5).
    private var savedSession: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
    private var didActivate = false
    private var observers: [NSObjectProtocol] = []

    init() {
        // A phone call, Siri, the app going to the background (review 2), the engine's input changing or the media
        // services resetting (review 3), or the audio route changing, as headphones in or out (review 4), end the
        // microphone: stop and say so, never a red button over a dead microphone. A stop while idle does nothing.
        let nc = NotificationCenter.default
        let watch: [(Notification.Name, Any?)] = [
            (AVAudioSession.interruptionNotification, nil), (UIApplication.didEnterBackgroundNotification, nil),
            (AVAudioSession.mediaServicesWereResetNotification, nil), (.AVAudioEngineConfigurationChange, engine),
            (AVAudioSession.routeChangeNotification, nil),   // review 4: headphones in or out, said plainly
            (UIApplication.didBecomeActiveNotification, nil),   // review 6: back from Settings
        ]
        for (name, object) in watch {
            observers.append(nc.addObserver(forName: name, object: object, queue: .main) { [weak self] note in
                // Review 5: read the reason here, where the notification is; act on the main actor.
                let why = Dictation.reason(note)
                Task { @MainActor in self?.handle(why) }
            })
        }
    }
    deinit { observers.forEach { NotificationCenter.default.removeObserver($0) } }

    // Review 5: which notifications mean the microphone really ended. Dictation's own setup changes the category and the
    // route, and those notices must never stop the session it just started.
    private enum Ended { case interruptionBegan, background, mediaReset, engineChanged, headphones, active, ignore }
    nonisolated private static func reason(_ note: Notification) -> Ended {
        switch note.name {
        case AVAudioSession.interruptionNotification:
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            return raw.flatMap(AVAudioSession.InterruptionType.init) == .began ? .interruptionBegan : .ignore   // not .ended
        case UIApplication.didEnterBackgroundNotification: return .background
        case UIApplication.didBecomeActiveNotification: return .active
        case AVAudioSession.mediaServicesWereResetNotification: return .mediaReset
        case .AVAudioEngineConfigurationChange: return .engineChanged
        case AVAudioSession.routeChangeNotification:
            let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            switch raw.flatMap(AVAudioSession.RouteChangeReason.init) {
            case .oldDeviceUnavailable?, .newDeviceAvailable?:
                // In or out; never .categoryChange. Review 6: only when the microphone input itself changed (AirPods
                // connecting for output alone leave dictation's built-in microphone as it was).
                let before = (note.userInfo?[AVAudioSessionRouteChangePreviousRouteKey] as? AVAudioSessionRouteDescription)?.inputs.map(\.uid) ?? []
                let now = AVAudioSession.sharedInstance().currentRoute.inputs.map(\.uid)
                return before == now ? .ignore : .headphones
            default: return .ignore
            }
        default: return .ignore
        }
    }
    private func handle(_ why: Ended) {
        switch why {
        case .ignore: return
        case .interruptionBegan: if busy { stop(say: true) }
        case .background: if active { stop(say: true) }   // review 8: locking the phone leaves finishing to complete
        case .mediaReset, .headphones: if active { stop(say: true) }   // review 7: finishing is left to complete
        // The engine stops itself when its input really changed; a notice while it still runs is our own setup.
        case .engineChanged: if live && state == .listening && !engine.isRunning { stop(say: true) }   // not while finishing (review 6)
        // Review 6 and 7: back from Settings with both allowed, the old "not allowed" line goes. Only then: dismissing the
        // permission alert itself also makes the app active, and must never wipe the refusal just given.
        case .active:
            if state == .denied, !busy, SFSpeechRecognizer.authorizationStatus() == .authorized,
               AVAudioSession.sharedInstance().recordPermission == .granted { state = .ready }
        }
    }

    var active: Bool { starting || state == .listening }

    // `current` reads the box as it is now, so a result never writes over something typed since (review 3).
    func toggle(base: String, current: @escaping () -> String, onText: @escaping (String) -> Void) {
        if finishing { return }   // review 6: the last words are landing (at most 2 s); a press must not throw them away
        if starting { stop(); return }
        if state == .listening { finish(); return }
        generation += 1
        let mine = generation
        lastWritten = base   // review 5: boxChanged during starting compares against THIS start's box
        heard = false
        if state != .ready { state = .ready }   // review 3: an old refusal line goes while this start runs
        starting = true
        Task { await start(base: base, current: current, onText: onText, generation: mine) }
    }

    // The box changed by someone else (Send cleared it, typing, an emoji): stop at once, so no result rewrites the box
    // from the old snapshot (review 1). The composers call this from onChange of their text; each result also checks
    // the box itself before writing, for a change onChange has not delivered yet (review 3).
    func boxChanged(to text: String) {
        guard active || live, ComposerExtras.dictationOverridden(current: text, lastWritten: lastWritten) else { return }
        let wasStarting = starting
        stop(say: true)   // review 7: said
        // Review 8: a stop while still starting changes the button too; say it then as well.
        if wasStarting { UIAccessibility.post(notification: .announcement, argument: "Stopped dictating") }
    }

    // A refusal is said every time, not only when the state changes (review 2).
    private func refuse(_ m: ComposerExtras.Mic) {
        starting = false
        state = m
        if let line = ComposerExtras.micLine(m) { UIAccessibility.post(notification: .announcement, argument: line) }
    }

    private func start(base: String, current: @escaping () -> String, onText: @escaping (String) -> Void, generation mine: Int) async {
        let speech = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) } }
        guard mine == generation else { return }
        switch speech {
        case .authorized: break
        case .restricted: refuse(.restricted); return
        default: refuse(.denied); return
        }
        let mic = await withCheckedContinuation { c in AVAudioSession.sharedInstance().requestRecordPermission { c.resume(returning: $0) } }
        guard mine == generation else { return }
        guard mic else { refuse(.denied); return }
        guard let recognizer = SFSpeechRecognizer() else { refuse(.unsupported); return }
        guard recognizer.isAvailable else { refuse(.unavailable); return }
        self.recognizer = recognizer
        do {
            let session = AVAudioSession.sharedInstance()
            if savedSession == nil { savedSession = (session.category, session.mode, session.categoryOptions) }
            try session.setCategory(.record, mode: .measurement, options: .duckOthers)
            try session.setActive(true, options: .notifyOthersOnDeactivation)
            didActivate = true
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            // Review 2: no input (a simulator with none, an unavailable route) has a 0-channel format, and installTap
            // with it is an exception do/catch cannot catch: say unavailable instead.
            guard format.channelCount > 0, format.sampleRate > 0 else { releaseAudio(); refuse(.unavailable); return }
            let req = SFSpeechAudioBufferRecognitionRequest()
            req.shouldReportPartialResults = true
            if recognizer.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
            req.addsPunctuation = true   // review 4: on-device text otherwise arrives as one run-on sentence
            // Review 4: anything left from an earlier session goes first, and this session's fields are set only now,
            // after every await has passed its generation check.
            task?.cancel(); request?.endAudio(); task = nil; request = nil
            input.removeTap(onBus: 0)
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in req.append(buffer) }
            tapInstalled = true
            engine.prepare()
            try engine.start()
            self.base = base
            self.current = current
            self.onText = onText
            request = req
            live = true
            starting = false
            // No spoken "Listening" (review 2): VoiceOver through the speaker would be heard by the open microphone and
            // typed into the box. The button's own label changes to "Stop dictating", which VoiceOver reads.
            state = .listening
            task = recognizer.recognitionTask(with: req) { [weak self] result, error in
                let words = result?.bestTranscription.formattedString
                let final = result?.isFinal ?? false
                let failed = error != nil
                // Review 4: Speech's "no speech detected" is not a refusal: nothing was said.
                // Review 7: 203 ("Retry") is how server recognition often reports silence too.
                let silent = (error as NSError?).map { $0.domain == "kAFAssistantErrorDomain" && [1110, 203].contains($0.code) } ?? false
                Task { @MainActor in
                    guard let self, self.generation == mine, self.live else { return }
                    if let words, !words.trimmingCharacters(in: .whitespaces).isEmpty {
                        // Review 3: the box as it is NOW; something typed since means stop, never write over it.
                        if let now = self.current?(), ComposerExtras.dictationOverridden(current: now, lastWritten: self.lastWritten) {
                            self.stop(); return
                        }
                        let text = ComposerExtras.dictated(base: self.base, heard: words)
                        self.heard = true
                        self.lastWritten = text
                        self.onText?(text)
                    }
                    if failed && !self.heard && !silent && self.state == .listening {
                        // Review 3: an error with nothing heard while listening (Siri and Dictation off, no network, no
                        // model yet) is a refusal, said. Review 4: never after a stop by hand, nor for "no speech".
                        self.stop()
                        self.refuse(.unavailable)
                    } else if final || failed {
                        self.stop(say: self.state == .listening)   // ended by itself while listening: say so
                    }
                }
            }
        } catch {
            stop()   // releases whatever was taken, the session included (review 2)
            refuse(.unavailable)
        }
    }

    // A stop by hand (review 3): the microphone closes now, but the last words, about half a second behind the speech,
    // still land. The final result (or an error) ends it; two seconds is the most it waits.
    private func finish() {
        let mine = generation
        finishing = true
        state = .ready
        UIAccessibility.post(notification: .announcement, argument: "Stopped dictating")
        if engine.isRunning { engine.stop() }
        if tapInstalled { engine.inputNode.removeTap(onBus: 0); tapInstalled = false }
        request?.endAudio()
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            guard let self, self.generation == mine else { return }
            self.stop()
        }
    }

    // Stops at once and lets go of the microphone: Send, leaving, another account, the box changed by someone else.
    // What was heard stays in the box. A start still awaiting is cancelled (the generation moves on). `say` announces
    // the stop: only when it ended by itself (review 3: not over Send's or a new screen's own announcements).
    func stop(say: Bool = false) {
        generation += 1
        starting = false
        if finishing || active { endedAt = Date() }
        finishing = false
        live = false
        task?.cancel()
        request?.endAudio()
        task = nil
        request = nil
        current = nil
        onText = nil
        recognizer = nil
        releaseAudio()
        if state == .listening {
            state = .ready
            if say { UIAccessibility.post(notification: .announcement, argument: "Stopped dictating") }
        }
    }

    // The audio half, always safe to call: the tap, the engine, and the session put back as it was (review 2: also after
    // a failed start, where nothing else was running yet).
    private func releaseAudio() {
        if engine.isRunning { engine.stop() }
        if tapInstalled { engine.inputNode.removeTap(onBus: 0); tapInstalled = false }
        let session = AVAudioSession.sharedInstance()
        if didActivate { try? session.setActive(false, options: .notifyOthersOnDeactivation); didActivate = false }
        if let (category, mode, options) = savedSession { try? session.setCategory(category, mode: mode, options: options) }
        savedSession = nil
    }

    // Leaving the composer: stop, and drop a refusal line so it is asked afresh next time (review 1: it was sticky).
    func reset() {
        stop()
        if state != .ready { state = .ready }
    }
}

// The message box's text field, able to put an emoji in at the cursor: on iOS 18, where SwiftUI says where the cursor
// is (TextSelection), the glyph goes there and the cursor lands after it; before iOS 18 it goes at the end. A parent sets
// `insert` to a pick; the field puts it in and clears it. ComposerExtras.insert (tested) does the placing.
struct CursorField: View {
    let placeholder: String
    @Binding var text: String
    var focus: FocusState<Bool>.Binding
    @Binding var insert: ComposerExtras.Pick?
    var prompt: Text? = nil   // review 1: the direct message box's own placeholder colour
    var body: some View {
        if #available(iOS 18.0, *) {
            CursorField18(placeholder: placeholder, text: $text, focus: focus, insert: $insert, prompt: prompt)
        } else {
            TextField(placeholder, text: $text, prompt: prompt, axis: .vertical)
                .focused(focus)
                .onChange(of: insert) { pick in
                    guard let pick else { return }
                    text = ComposerExtras.insert(pick.glyph, into: text, selection: nil).text
                    insert = nil
                }
        }
    }
}

@available(iOS 18.0, *)
private struct CursorField18: View {
    let placeholder: String
    @Binding var text: String
    var focus: FocusState<Bool>.Binding
    @Binding var insert: ComposerExtras.Pick?
    var prompt: Text?
    @State private var selection: TextSelection?
    // Review 3: where the cursor last was WHILE the box had focus, as character offsets, and the text it was in. The
    // panel only opens once the box has let go of focus, and nothing promises the selection survives that, so the
    // position is taken while focused and never read from an unfocused field. Text changed since: at the end.
    @State private var caret: Range<Int>?
    @State private var caretText = ""
    var body: some View {
        TextField(placeholder, text: $text, selection: $selection, prompt: prompt, axis: .vertical)
            .focused(focus)
            .onChange(of: selection) { sel in
                guard focus.wrappedValue else { return }
                if case .selection(let r)? = sel?.indices, r.lowerBound >= text.startIndex, r.upperBound <= text.endIndex {
                    caret = text.distance(from: text.startIndex, to: r.lowerBound)..<text.distance(from: text.startIndex, to: r.upperBound)
                } else if caretText != text { caret = nil }   // review 4: a nil on blur keeps the last good caret
                caretText = text
            }
            .onChange(of: insert) { pick in
                guard let pick else { return }
                let out = ComposerExtras.insert(pick.glyph, into: text, selection: caretText == text ? caret : nil)
                text = out.text
                // The next pick goes after this one. The field's own selection is set only while it has focus: setting it
                // on an unfocused field could take focus back and close the panel (review 3).
                caret = out.caret..<out.caret
                caretText = out.text
                if focus.wrappedValue { selection = TextSelection(insertionPoint: text.index(text.startIndex, offsetBy: min(out.caret, text.count))) }
                insert = nil
            }
    }
}

// kosmos#7419 (Josh 10-27 20:24, Mona Lisa's design on the card): long-press a message, in a direct message or a project
// room, for a bottom sheet as Discord has: a row of quick reactions and More (the board's whole list), then Reply and Copy
// text. A light haptic on the press. The sheet is sized to its content and grows to full height for More.
// Review 1: ONE sheet per chat or room (.messageActionsHost), not one per row, so a row recycled or replaced while the
// sheet is up cannot take it away; a row asks for it through the environment (.messageActions).
struct MessageActionTarget: Identifiable {
    let id = UUID()
    let mine: Set<String>                 // the reactions already the person's (marked; a tap takes one off)
    let react: ((String) -> Void)?        // nil where the message takes no reactions
    let reply: (() -> Void)?              // nil where it takes no reply
    let text: String                      // what Copy text copies: the words shown; empty hides Copy text
    // kosmos#7614: set only on the person's own message; asks before deleting it for everyone, then runs once the sheet
    // has gone. nil hides Delete.
    var delete: (() -> Void)? = nil
    // #8625 (App Store guideline 1.2): set only on a message from outside this Kosmos. Report opens a mail to Kosmos;
    // Block asks first, then blocks the person behind it. nil hides each.
    var report: (() -> Void)? = nil
    var block: (() -> Void)? = nil
    var blockName: String = ""
    // kosmos#11129: "Pin to the top" on a room's post (kosmos#11035); runs once the sheet has gone. nil hides it.
    var pin: (() -> Void)? = nil
    // kosmos#11129: the Pin row's words: the room's by default, "Pin as the current decision" in a direct chat (kosmos#11115).
    var pinLabel: String = Board.roomPinAction
}

private struct MessageActionsOpenKey: EnvironmentKey { static let defaultValue: ((MessageActionTarget) -> Void)? = nil }
// kosmos#7419 build 11: which sheet is up (its target's id), so the message it is for can mark itself; and, inside a
// message, whether its sheet is the one up (read by PressedBubbleMark on the bubble's own shape).
private struct MessageActionsShownKey: EnvironmentKey { static let defaultValue: UUID? = nil }
private struct MessagePressedKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    var openMessageActions: ((MessageActionTarget) -> Void)? {
        get { self[MessageActionsOpenKey.self] }
        set { self[MessageActionsOpenKey.self] = newValue }
    }
    var shownMessageActions: UUID? {
        get { self[MessageActionsShownKey.self] }
        set { self[MessageActionsShownKey.self] = newValue }
    }
    var messagePressed: Bool {
        get { self[MessagePressedKey.self] }
        set { self[MessagePressedKey.self] = newValue }
    }
}

// kosmos#7419 build 11 (Mona Lisa's design: "the message stays lit above a dim"): the bubble whose sheet is up says
// where it is, on its own 18 pt shape and before its width frame (review 1: outside it, the frame's empty side counted).
// The host draws the dim with that bubble cut out, so it stays at full brightness. Nothing is drawn on the bubble.
// Review 4: with the area messages are seen in (below the bar, above the composer's strip), so the hole lights only the
// part of the bubble that shows, never a patch of the composer a half-hidden bubble sits under.
// Not Equatable on purpose: an equality that compared less than the positions would let a moved bubble read as unchanged.
struct PressedBubble {
    var bubble: Anchor<CGRect>?
    var visible: Anchor<CGRect>?
}
struct PressedBubbleKey: PreferenceKey {
    static var defaultValue = PressedBubble()
    static func reduce(value: inout PressedBubble, nextValue: () -> PressedBubble) {
        let n = nextValue()
        value.bubble = value.bubble ?? n.bubble
        value.visible = value.visible ?? n.visible
    }
}
extension View {
    /// The area a chat's or room's messages are seen in, for the lit message's cut-out (kosmos#7419).
    func messagesVisibleArea() -> some View {
        // Review 5: a transform, so the rows' bubble inside this area is kept (a plain anchorPreference here would
        // replace their value, and no hole would be cut).
        transformAnchorPreference(key: PressedBubbleKey.self, value: .bounds) { $0.visible = $1 }
    }
}
struct PressedBubbleMark: View {
    @Environment(\.messagePressed) private var pressed
    var body: some View {
        Color.clear.allowsHitTesting(false).accessibilityHidden(true)
            .anchorPreference(key: PressedBubbleKey.self, value: .bounds) { PressedBubble(bubble: pressed ? $0 : nil, visible: nil) }
    }
}

// The chat's own dim at the sheet's small height (the system's is turned off there, SheetGround): everything but the
// pressed bubble. A tap on it closes the sheet, as a tap on the system's dim does. At full height (More) the system's dim
// is back, so this one goes.
private struct LitDim: View {
    let anchor: PressedBubble
    let close: () -> Void
    var body: some View {
        // Review 3: the bubble is resolved in THIS reader, the one the dim is drawn in (it reaches under the bars), so the
        // cut-out sits on the bubble; resolved in another reader it was off by the top inset (about 100 pt).
        GeometryReader { g in
            let seen = anchor.visible.map { g[$0] }
            let whole = anchor.bubble.map { g[$0] }
            let shown = whole.map { b in seen.map { b.intersection($0) } ?? b }
            let bubble = shown.flatMap { $0.isNull || $0.isEmpty ? nil : $0 }
            let shape = Path { p in
                p.addRect(CGRect(origin: .zero, size: g.size).insetBy(dx: -400, dy: -400))
                if let bubble { p.addRoundedRect(in: bubble, cornerSize: CGSize(width: 18, height: 18), style: .continuous) }
            }
            shape.fill(Color.black.opacity(0.4), style: FillStyle(eoFill: true))
                // Review 3: the whole area takes the tap, the lit bubble too (as the system's dim does over it), so a
                // link in it never opens behind the sheet and no second press or scroll starts there.
                .contentShape(Rectangle())
                .onTapGesture(perform: close)
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
        .transition(.opacity)
    }
}

// kosmos#7678: the actions beside the pressed message, between the top of the area messages are seen in and the top of the
// keyboard (over the composer if it must: review 1, on a phone most positions fitted neither side of the composer's limit):
// above the bubble where it fits, else below it, else on whichever side has more room. Resolved in this reader, as LitDim's
// hole is (review 3 of #7419). An overlay takes no layout, so nothing in the chat moves.
struct ActionsPanel<Rows: View>: View {
    let anchor: PressedBubble
    let height: CGFloat
    let keyboardTop: CGFloat
    let close: () -> Void
    @ViewBuilder let rows: () -> Rows
    // Where it opened: it stays there, so a new message moving the bubble cannot move a row from under a finger (review 2).
    @State private var opened: CGFloat?
    var body: some View {
        GeometryReader { g in
            let seen = anchor.visible.map { g[$0] } ?? CGRect(origin: .zero, size: g.size)
            let area = CGRect(x: seen.minX, y: seen.minY, width: seen.width, height: max(0, keyboardTop - seen.minY))
            let bubble = anchor.bubble.map { g[$0] }
            let width = min(area.width - 24, 400)
            let gap: CGFloat = 8
            // Never taller than the room there is: the rows scroll rather than run under the keyboard (review 2).
            let shown = CGFloat(Board.actionsPanelHeight(wanted: Double(height), areaHeight: Double(area.height), gap: Double(gap)))
            let y: CGFloat = opened ?? CGFloat(Board.actionsPanelTop(bubbleTop: bubble.map { Double($0.minY) }, bubbleBottom: bubble.map { Double($0.maxY) }, areaTop: Double(area.minY), areaBottom: Double(area.maxY), height: Double(shown), gap: Double(gap)))
            ScrollView { rows() }
                .frame(width: width, height: shown, alignment: .top)
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Palette.ground))
                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                .shadow(color: .black.opacity(0.25), radius: 12, y: 4)
                .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                .onTapGesture {}   // a tap between the rows stays in the panel, not on the dim under it
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("messageActionsPanel")
                .accessibilityAddTraits(.isModal)
                .accessibilityAction(.escape) { close() }
                .position(x: area.midX, y: y + shown / 2)
                // Only once the bubble is known (review 3): its place can arrive a pass after the panel.
                .onAppear { if bubble != nil { opened = y } }
                .onChange(of: bubble != nil) { known in if known, opened == nil { opened = y } }
        }
        .ignoresSafeArea()
        .transition(.opacity)
    }
}

// The marking half, shared by the long press and the VoiceOver action: remembers which sheet this message opened, tells
// what is inside it while that sheet is up, and hands what is inside (a file card's own "Message actions") an opener
// that marks it too. The mark goes when that sheet goes (the host's id changes), and with the row if it is redrawn.
private struct MessagePressMark: ViewModifier {
    @Binding var opened: UUID?
    @Environment(\.openMessageActions) private var open
    @Environment(\.shownMessageActions) private var shown
    @Environment(\.messagePressed) private var outer
    func body(content: Content) -> some View {
        content
            .environment(\.messagePressed, outer || (opened != nil && opened == shown))
            .environment(\.openMessageActions) { t in opened = t.id; open?(t) }
    }
}

struct MessageActionsSheet: View {
    let target: MessageActionTarget
    @Binding var detent: PresentationDetent
    let small: PresentationDetent
    // What to run once the sheet has gone (Reply): run from the host's onDismiss, never on a guessed delay (review 1).
    let after: (@escaping () -> Void) -> Void
    // kosmos#7678: set when these rows are the in-chat panel (keyboard up) rather than the sheet: closing it and More.
    var panelClose: (() -> Void)? = nil
    var panelMore: (() -> Void)? = nil
    // The panel closes when the keyboard goes, and the question lowers it, so the host asks the question, not these rows.
    var panelDelete: (() -> Void)? = nil
    var panelBlock: (() -> Void)? = nil   // #8625: the same, for Block's question
    @Environment(\.dismiss) private var dismissSheet
    private func dismiss() { if let panelClose { panelClose() } else { dismissSheet() } }
    @State private var confirmingDelete = false   // kosmos#7614: Delete asks first, in the board's own words
    @State private var confirmingBlock = false    // #8625: Block asks first, as Delete does

    private var more: Bool { detent == .large }

    var body: some View {
        if more { picker } else { actions }
    }

    private func pick(_ e: String) {
        target.react?(e)
        dismiss()
    }

    // In the row: a 40 pt circle (smaller on the narrowest phones, review 1), the person's own ringed in gold on a warm fill.
    private func quick(_ e: String, size: CGFloat) -> some View {
        let mine = target.mine.contains(e)
        return Button { pick(e) } label: {
            Text(e).font(.system(size: size * 0.55))
                .frame(width: size, height: size)
                .background(Circle().fill(mine ? Palette.mineReaction : Palette.card))
                .overlay(Circle().strokeBorder(Palette.starGold, lineWidth: mine ? 2 : 0))
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(mine ? "Remove " + e : "React with " + e)
        .accessibilityAddTraits(mine ? .isSelected : [])
    }

    // In More: the bare emoji, as the mock; the person's own in a rounded square ringed in gold.
    private func cell(_ e: String) -> some View {
        let mine = target.mine.contains(e)
        return Button { pick(e) } label: {
            Text(e).font(.system(size: 26))
                .frame(width: 40, height: 40)
                .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(mine ? Palette.mineReaction : Color.clear))
                .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(Palette.starGold, lineWidth: mine ? 2 : 0))
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(mine ? "Remove " + e : "React with " + e)
        .accessibilityAddTraits(mine ? .isSelected : [])
    }

    private var actions: some View {
        VStack(spacing: 12) {
            if target.react != nil {
                // Eight across whatever width there is: 40 pt each where they fit, smaller on a 320 pt screen.
                GeometryReader { g in
                    let size = min(40, g.size.width / 8 - 4)
                    HStack(spacing: 0) {
                        ForEach(Board.quickReactions, id: \.self) { e in quick(e, size: size) }
                        Button { if let panelMore { panelMore() } else { detent = .large } } label: {
                            Image(systemName: "face.smiling").font(.system(size: size * 0.5)).foregroundColor(Palette.secondary)
                                .overlay(Image(systemName: "plus").font(.system(size: size * 0.22, weight: .bold)).foregroundColor(Palette.secondary)
                                    .offset(x: size * 0.22, y: -size * 0.22))
                                .frame(width: size, height: size)
                                .background(Circle().fill(Palette.card))
                                .frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("More reactions")
                    }
                }
                .frame(height: 44)
            }
            if let reply = target.reply {
                row("Reply", "arrowshape.turn.up.left") { after(reply); dismiss() }
            }
            if let pin = target.pin {
                row(target.pinLabel, "pin") { after(pin); dismiss() }
            }
            if !target.text.isEmpty {
                row("Copy text", "doc.on.doc") {
                    UIPasteboard.general.string = target.text
                    dismiss()
                }
            }
            // #8625: on a message from outside this Kosmos only. Block is red and asks once, as Delete does.
            if let report = target.report {
                row("Report message", "flag") { after(report); dismiss() }
            }
            if target.block != nil {
                row("Block " + target.blockName, "hand.raised", destructive: true) { if let panelBlock { panelBlock() } else { confirmingBlock = true } }
            }
            // kosmos#7614: last and red, on the person's own message only; it asks once, as the board does.
            if target.delete != nil {
                row(Board.deleteConfirmYes + " message", "trash", destructive: true) { if let panelDelete { panelDelete() } else { confirmingDelete = true } }
            }
        }
        // An alert, not a confirmation dialog: on iOS 26 and later a dialog is a popover that drops its cancel button, and
        // the agreed question shows both answers, Delete and Keep it (seen on the iOS 27 simulator, 10-30).
        .alert(Board.deleteConfirmTitle, isPresented: $confirmingDelete) {
            Button(Board.deleteConfirmYes, role: .destructive) {
                if let delete = target.delete { after(delete) }
                dismiss()
            }
            Button(Board.deleteConfirmNo, role: .cancel) {}
        } message: {
            Text(Board.deleteConfirmBody)
        }
        .alert(Board.blockAskTitle, isPresented: $confirmingBlock) {
            Button("Block", role: .destructive) {
                if let block = target.block { after(block) }
                dismiss()
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(Board.blockAskBody(target.blockName))
        }
        .padding(.horizontal, 16).padding(.top, panelClose == nil ? 20 : 12).padding(.bottom, 12)
        // kosmos#7419 build 11 (Mona Lisa): fill the sheet to its bottom edge, so the sheet's own background (ground)
        // reaches it and no strip of the system's sheet grey shows under Copy text.
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    private func row(_ title: String, _ symbol: String, destructive: Bool = false, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            HStack(spacing: 12) {
                Image(systemName: symbol).font(.body).foregroundColor(destructive ? Palette.dangerWord : Palette.primary).accessibilityHidden(true)
                Text(title).font(.body).foregroundColor(destructive ? Palette.dangerWord : Palette.primary)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16).frame(minHeight: 50)
            .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Palette.card))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // More: the board's 80 (ComposerExtras.emoji, PJ_EMOJI), eight to a row, in its order.
    private var picker: some View {
        VStack(spacing: 8) {
            HStack {
                Text("Reactions").font(.headline).foregroundColor(Palette.primary).accessibilityAddTraits(.isHeader)
                Spacer()
                // Review 1: Done only closes; it does not shrink the sheet on the way out.
                Button("Done") { dismiss() }.font(.body.weight(.semibold)).foregroundColor(Palette.starGold)
            }
            .padding(.horizontal, 16).padding(.top, 16)
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 8), spacing: 4) {
                    ForEach(ComposerExtras.emoji, id: \.self) { e in cell(e) }
                }
                .padding(.horizontal, 8).padding(.bottom, 16)
            }
        }
    }
}

// kosmos#7419 build 11: where the system offers it (iOS 16.4+), the sheet's own surface is ground too, so nothing of
// its default grey shows at any height, including during a drag between the two heights.
// kosmos#7419 build 11: also, at the small height, no system dim (the chat draws its own, LitDim, with the pressed
// message lit). Before iOS 16.4 the system's dim stays and nothing is lit.
// Review 3: with VoiceOver on, the system's dim stays (the sheet stays modal, so focus cannot wander into the chat).
private struct SheetGround: ViewModifier {
    let small: PresentationDetent
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    func body(content: Content) -> some View {
        if #available(iOS 16.4, *) {
            content.presentationBackground(Palette.ground)
                .presentationBackgroundInteraction(voiceOver ? .disabled : .enabled(upThrough: small))
        } else { content }
    }
}

// The one sheet of a chat or a room: rows ask for it with .messageActions; Reply runs once it has gone.
struct MessageActionsHost: ViewModifier {
    @State private var target: MessageActionTarget?
    // kosmos#7678 (Josh 10-31): with the keyboard up the actions open in the chat, beside the message, and the keyboard
    // stays: lowering it grew the shown height and the chat (anchored at its end) jumped. The sheet cannot stay with the
    // keyboard up: it rises behind it (#7530). More, which needs the room, still lowers it and opens the sheet.
    @State private var panel: MessageActionTarget?
    @State private var askDelete: MessageActionTarget?   // the panel's Delete question: see panelDelete
    @State private var askBlock: MessageActionTarget?    // #8625: the panel's Block question, for the same reason
    @State private var keyboardUp = false
    @State private var keyboardTop: CGFloat = 0
    @State private var detent: PresentationDetent = .large
    @State private var afterClose: (() -> Void)?
    @Environment(\.dynamicTypeSize) private var typeSize
    #if DEBUG
    static var sampleOpened = false
    // kosmos#7530: KOSMOS_SAMPLE_KEEPKBD=1 leaves the keyboard up as the sheet opens, the control.
    static let sampleKeepKeyboard = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_KEEPKBD"] == "1"
    // kosmos#7678: KOSMOS_SAMPLE_NOPANEL=1 opens the sheet with the keyboard up as before (lowering it), the control.
    static let sampleNoPanel = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOPANEL"] == "1"
    #else
    static let sampleKeepKeyboard = false
    static let sampleNoPanel = false
    #endif

    // The sheet's height before More: the reaction row, Reply, Copy text, Delete (kosmos#7614), Report and Block (#8625) and
    // Pin to the top (kosmos#11129), at the person's text size.
    private func small(_ t: MessageActionTarget) -> PresentationDetent { .height(smallHeight(t)) }
    private func smallHeight(_ t: MessageActionTarget) -> CGFloat {
        let rowH: CGFloat = typeSize.isAccessibilitySize ? 76 : 50
        return (32 + (t.react != nil ? 56 : 0) + (t.reply != nil ? rowH + 12 : 0) + (t.text.isEmpty ? 0 : rowH)
                       // Review 2: the reaction row's 56 and Reply's +12 carry the gap after them; Copy text's row does not.
                       + (t.delete != nil ? rowH + (t.text.isEmpty ? 0 : 12) : 0)
                       // #8625: Report and Block, each a row with the gap before it.
                       + (t.report != nil ? rowH + 12 : 0) + (t.block != nil ? rowH + 12 : 0)
                       // kosmos#11129: Pin to the top, a row with the gap after it, as Reply.
                       + (t.pin != nil ? rowH + 12 : 0) + 24)
    }

    // kosmos#7419 build 11: our dim stands in for the system's only where the system's is off (16.4+, small height).
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver
    private var litDim: Bool {
        if panel != nil { return true }
        guard target != nil, detent != .large, !voiceOver else { return false }
        if #available(iOS 16.4, *) { return true } else { return false }
    }

    // kosmos#7678: the panel only where it can show every row: not with VoiceOver or Switch Control, not at an accessibility text
    // size (a row can wrap and be clipped), not where the keyboard leaves too little height (landscape). The sheet takes those, as today.
    private func panelFits(_ t: MessageActionTarget) -> Bool {
        guard keyboardUp, !voiceOver, !UIAccessibility.isSwitchControlRunning, !Self.sampleNoPanel, !typeSize.isAccessibilitySize else { return false }
        return keyboardTop - Self.panelTopBar >= smallHeight(t) - 28 + 16
    }
    private static let panelTopBar: CGFloat = 100   // the status and top bars, about

    // kosmos#7678: the sheet's own rows (one source, so the panel and the sheet cannot drift). Reply and Delete run at
    // once (no sheet to wait for); More closes the panel, lowers the keyboard and opens the sheet at full height. The panel
    // is always the small rows: the sheet's own detent rests at .large, which would open it on the Reactions grid.
    private func panelRows(_ t: MessageActionTarget) -> some View {
        MessageActionsSheet(target: t, detent: .constant(small(t)), small: small(t), after: { $0() },
                            panelClose: { panel = nil },
                            panelMore: {
                                panel = nil
                                UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                                detent = .large
                                target = t
                            },
                            panelDelete: { askDelete = t; panel = nil },
                            panelBlock: { askBlock = t; panel = nil })
    }

    func body(content: Content) -> some View {
        content
            .overlayPreferenceValue(PressedBubbleKey.self) { anchor in
                // Review 3: only the dim fades; the chat's own changes in the same update are not animated.
                ZStack {
                    if litDim { LitDim(anchor: anchor, close: { panel = nil; target = nil }) }
                    if let p = panel { ActionsPanel(anchor: anchor, height: smallHeight(p) - 28, keyboardTop: keyboardTop, close: { panel = nil }) { panelRows(p) }.id(p.id) }
                }
                    .animation(.easeOut(duration: 0.2), value: litDim)
            }
            .alert(Board.deleteConfirmTitle, isPresented: Binding(get: { askDelete != nil }, set: { if !$0 { askDelete = nil } }), presenting: askDelete) { t in
                Button(Board.deleteConfirmYes, role: .destructive) { t.delete?(); askDelete = nil }
                Button(Board.deleteConfirmNo, role: .cancel) { askDelete = nil }
            } message: { _ in
                Text(Board.deleteConfirmBody)
            }
            .alert(Board.blockAskTitle, isPresented: Binding(get: { askBlock != nil }, set: { if !$0 { askBlock = nil } }), presenting: askBlock) { t in
                Button("Block", role: .destructive) { t.block?(); askBlock = nil }
                Button("Cancel", role: .cancel) { askBlock = nil }
            } message: { t in
                Text(Board.blockAskBody(t.blockName))
            }
            .environment(\.shownMessageActions, (panel ?? target ?? askDelete ?? askBlock)?.id)
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { note in
                keyboardUp = true
                if let f = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect { keyboardTop = f.minY }
            }
            // Review 2: the keyboard can move without a hide (the emoji keyboard, a rotation): the top stays true, and an open
            // panel closes rather than sit behind it.
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) { note in
                guard let f = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect, f.minY != keyboardTop else { return }
                keyboardTop = f.minY
                panel = nil
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
                keyboardUp = false
                panel = nil   // the panel is for a raised keyboard; whatever lowered it closes it
            }
            .environment(\.openMessageActions) { t in
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                if panelFits(t) {
                    target = nil
                    panel = t
                    return
                }
                // kosmos#7530 (Josh 10-28): the keyboard goes first. A sheet opened with it up sat behind it, only the dim
                // showing. Reply puts the cursor back in the box.
                if !Self.sampleKeepKeyboard {
                    UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                }
                detent = small(t)
                target = t
            }
            .sheet(item: $target, onDismiss: { let run = afterClose; afterClose = nil; run?() }) { t in Group {
                MessageActionsSheet(target: t, detent: $detent, small: small(t), after: { afterClose = $0 })
                    // Review 1: both heights always offered, the current one chosen, so More resizes on iOS 16 too.
                    .presentationDetents([small(t), .large], selection: $detent)
                    .presentationDragIndicator(.visible)
                    #if DEBUG
                    .onReceive(NotificationCenter.default.publisher(for: .sampleSheetMore)) { _ in detent = .large }
                    #endif
                    .background(Palette.ground.ignoresSafeArea())
                    .modifier(SheetGround(small: small(t)))
            }.appTextSize() }
    }
}

// kosmos#10605: the one Links sheet of a chat or a room. A message's "Links in this message" action asks for it with
// .openMessageLinks; held here, not by the row, so a lazy list dropping the row, or a sending row replaced by its kept
// row, cannot close it while VoiceOver is in it. The keyboard goes first, as for the actions sheet (#7530).
private struct MessageLinksOpenKey: EnvironmentKey { static let defaultValue: (([Board.LinkChoice]) -> Void)? = nil }
// Review 3: set by a room post, which offers one Links action for the whole post (its text, its tables and its card),
// so a table inside it adds none of its own (two tables would be two same-named actions, each with half the links).
private struct MessageLinksOwnedKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    var openMessageLinks: (([Board.LinkChoice]) -> Void)? {
        get { self[MessageLinksOpenKey.self] }
        set { self[MessageLinksOpenKey.self] = newValue }
    }
    var messageLinksOwnedAbove: Bool {
        get { self[MessageLinksOwnedKey.self] }
        set { self[MessageLinksOwnedKey.self] = newValue }
    }
}
struct MessageLinksTarget: Identifiable {
    let id = UUID()
    let choices: [Board.LinkChoice]
}
struct MessageLinksHost: ViewModifier {
    @State private var target: MessageLinksTarget?
    @State private var chosen: URL?   // review 3: opened once the sheet has gone, so nothing it presents meets the sheet
    @Environment(\.openURL) private var openURL
    func body(content: Content) -> some View {
        content
            .environment(\.openMessageLinks) { choices in
                UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
                target = MessageLinksTarget(choices: choices)
            }
            .sheet(item: $target, onDismiss: { if let u = chosen { chosen = nil; openURL(u) } }) { t in
                MessageLinksSheet(choices: t.choices, open: { chosen = $0 })
                    .modifier(LinksSheetGround())
                    .appTextSize()
            }
    }
}
// The app's sheet surface where the system offers it, iOS 16.4 and later: SheetGround's background, without its
// small-height interaction, which belongs to the actions sheet's two heights.
private struct LinksSheetGround: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 16.4, *) { content.presentationBackground(Palette.ground) } else { content }
    }
}

// On a message view: a long press opens the host's sheet for it. High priority, so lifting the finger after it cannot
// also tap a file card, a reply header or a link inside the bubble; a short tap still goes to them, and a scroll still
// wins (the press fails once the finger moves). The system's half second (review 1).
struct MessageActions: ViewModifier {
    let target: () -> MessageActionTarget
    @Environment(\.openMessageActions) private var open
    @State private var opened: UUID?   // kosmos#7419 build 11: the sheet this message opened (MessagePressMark)

    private func show() {
        let t = target()
        opened = t.id
        open?(t)
    }

    func body(content: Content) -> some View {
        content
            .modifier(MessagePressMark(opened: $opened))
            .modifier(DiagPress11440(show: show))
            // Review 2: VoiceOver reaches the sheet (Copy text, More) as an action, since a long press is not one.
            .accessibilityAction(named: "Message actions") { show() }
            #if DEBUG
            // Design shots only: KOSMOS_SAMPLE_SHEET=1 (or =more) opens the sheet on the first message that takes reactions.
            .onAppear {
                let t = target()
                if let want = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SHEET"], var t = Optional(t), t.react != nil, !MessageActionsHost.sampleOpened {
                    MessageActionsHost.sampleOpened = true
                    // KOSMOS_SAMPLE_MINE=<emoji> (Mona Lisa's #7419 shot): that quick reaction shows as already the person's.
                    if let mine = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_MINE"], !mine.isEmpty {
                        t = MessageActionTarget(mine: t.mine.union([mine]), react: t.react, reply: t.reply, text: t.text, delete: t.delete,
                                                report: t.report, block: t.block, blockName: t.blockName, pin: t.pin, pinLabel: t.pinLabel)
                    }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { opened = t.id; open?(t) }
                    if want == "more" { DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { NotificationCenter.default.post(name: .sampleSheetMore, object: nil) } }
                }
            }
            #endif
    }
}

#if DEBUG
extension Notification.Name { static let sampleSheetMore = Notification.Name("kosmos.sampleSheetMore") }
#endif

// Review 3: the same action on an element that reads its children as one (ChatBubble's children: .ignore drops the
// inner one), applied after that element is formed.
struct MessageActionsAccessibility: ViewModifier {
    let target: () -> MessageActionTarget
    @Environment(\.openMessageActions) private var open
    @State private var opened: UUID?   // build 11 review 1: a sheet opened from VoiceOver marks (lights) its message too
    func body(content: Content) -> some View {
        content.modifier(MessagePressMark(opened: $opened))
            .accessibilityAction(named: "Message actions") { let t = target(); opened = t.id; open?(t) }
    }
}

extension View {
    func messageActions(mine: Set<String>, react: ((String) -> Void)?, reply: (() -> Void)?, text: String,
                        delete: (() -> Void)? = nil, report: (() -> Void)? = nil, block: (() -> Void)? = nil,
                        blockName: String = "", pin: (() -> Void)? = nil, pinLabel: String = Board.roomPinAction) -> some View {
        modifier(MessageActions(target: { MessageActionTarget(mine: mine, react: react, reply: reply, text: text, delete: delete,
                                                                report: report, block: block, blockName: blockName, pin: pin, pinLabel: pinLabel) }))
    }
    func messageActionsHost() -> some View { modifier(MessageActionsHost()) }
    func messageLinksHost() -> some View { modifier(MessageLinksHost()) }   // kosmos#10605
    func messageActionsAccessibility(mine: Set<String>, react: ((String) -> Void)?, reply: (() -> Void)?, text: String,
                                     delete: (() -> Void)? = nil, pin: (() -> Void)? = nil, pinLabel: String = Board.roomPinAction) -> some View {
        modifier(MessageActionsAccessibility(target: { MessageActionTarget(mine: mine, react: react, reply: reply, text: text, delete: delete,
                                                                           pin: pin, pinLabel: pinLabel) }))
    }
}

// DIAGNOSTIC ONLY (kosmos#11440): below iOS 18 the long press is an ordinary gesture, so a button inside the post wins its tap.
private struct DiagPress11440: ViewModifier {
    let show: () -> Void
    func body(content: Content) -> some View {
        if #available(iOS 18, *) {
            content.highPriorityGesture(LongPressGesture(minimumDuration: 0.5).onEnded { _ in show() })
        } else {
            content.onLongPressGesture(minimumDuration: 0.5) { ChatView.trace("DIAG11440 onLongPress fired", ring: false); show() }
        }
    }
}
