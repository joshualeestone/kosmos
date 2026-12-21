import AVFoundation
import Speech
import SwiftUI
import UIKit

// kosmos#11644 (slice 1 of kosmos#11642): Talk mode in a direct conversation. It drives the composer's own Dictation (the
// words land in the message box, where the person sees them) and the phone's own voice; every decision is in
// TalkLogic.swift, tested on a Mac. The chat (ChatView) feeds it the box, the rows and the dictation's state, and sends
// through its own send, so every guard a typed message meets still applies.
@MainActor final class TalkMode: NSObject, ObservableObject, AVSpeechSynthesizerDelegate {
    @Published private(set) var phase: Talk.Phase = .off
    // A refusal or an ending said in the bar until the next start (nil when there is none).
    @Published private(set) var note: String?
    var on: Bool { phase != .off }

    private let voice = AVSpeechSynthesizer()
    private weak var dictation: Dictation?
    private var box: () -> String = { "" }
    private var setBox: (String) -> Void = { _ in }
    private var send: () -> Bool = { false }
    private var agent = ""
    private var heardAt: Date?
    private var acted: Set<String> = []        // rows on screen when the words went, and rows already read
    private var asked: String?                 // the permission row waiting for a tap
    private var rows: [Talk.Row] = []
    private var ticker: Timer?
    private var quietEnds = 0                  // the microphone ended by itself with nothing heard, in a row
    private var savedSession: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
    private var speakingActivated = false

    private var leaving: NSObjectProtocol?

    override init() {
        super.init()
        voice.delegate = self
        // The app going away ends Talk (the dictation stops itself then; it must not be reopened in the background).
        leaving = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.end(saying: "Talk ended when Kosmos left the screen") }
        }
    }
    deinit { if let leaving { NotificationCenter.default.removeObserver(leaving) } }

    // Starts Talk, or says why it cannot. The rows on screen now are never read: only replies that arrive after.
    func start(dictation: Dictation, agent: String, rows: [Talk.Row], box: @escaping () -> String,
               setBox: @escaping (String) -> Void, send: @escaping () -> Bool) {
        guard phase == .off else { return }
        note = nil
        let recognizer = SFSpeechRecognizer()
        let allowed = SFSpeechRecognizer.authorizationStatus() != .denied && SFSpeechRecognizer.authorizationStatus() != .restricted
            && AVAudioSession.sharedInstance().recordPermission != .denied
        if let why = Talk.refusal(recognizer: recognizer != nil, onDevice: recognizer?.supportsOnDeviceRecognition ?? false, allowed: allowed) {
            note = why
            UIAccessibility.post(notification: .announcement, argument: why)
            return
        }
        self.dictation = dictation
        self.agent = agent
        self.box = box
        self.setBox = setBox
        self.send = send
        self.rows = rows
        acted = Set(rows.map(\.id))
        asked = nil
        quietEnds = 0
        UIApplication.shared.isIdleTimerDisabled = true   // the screen stays awake while Talk is on (kosmos#11642)
        ticker = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
        listen()
    }

    // Ends Talk: leaving the conversation, pressing End, or the app going away. What is in the box stays there.
    func end(saying: String? = nil) {
        guard phase != .off else { return }
        ticker?.invalidate(); ticker = nil
        phase = .off
        if voice.isSpeaking { voice.stopSpeaking(at: .immediate) }
        releaseSpeaking()
        dictation?.stop()
        dictation = nil
        heardAt = nil
        asked = nil
        UIApplication.shared.isIdleTimerDisabled = false
        note = saying
        UIAccessibility.post(notification: .announcement, argument: saying ?? "Talk ended")
    }

    // The box changed (dictated words, or typing): the quiet is counted from now.
    func boxChanged(to text: String) {
        guard phase == .listening || isCounting else { return }
        heardAt = text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : Date()
        if isCounting { phase = .listening }   // talking again cancels the countdown
    }

    // The dictation stopped or started. Stopped by itself while Talk listens: with words, the countdown carries on (the
    // ticker sends them); with none, the microphone opens again, up to Talk.quietRestarts times in a row.
    func dictationChanged(busy: Bool, refusal: String?) {
        guard !busy, phase == .listening else { return }
        if let refusal { end(saying: refusal); return }   // refused (not allowed, no model): said, never retried
        if box().trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            quietEnds += 1
            if quietEnds >= Talk.quietRestarts { end(saying: "Talk ended after a quiet while"); return }
            listen()
        } else if heardAt == nil {
            heardAt = Date()
        }
    }

    // New rows from the chat's read.
    func rowsChanged(_ fresh: [Talk.Row]) {
        rows = fresh
        guard phase != .off else { return }
        if phase == .tapToAnswer, let id = asked {
            if Talk.answered(id, rows: fresh) { asked = nil; phase = .waiting } else { return }
        }
        // A reply is taken while waiting, and while listening with nothing said yet; never over the person's own words
        // or the countdown, and never over a reading.
        let idle = phase == .waiting || (phase == .listening && box().trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        guard idle else { return }
        switch Talk.next(rows: fresh, before: acted, agent: agent) {
        case .none: return
        case .read(let id, let text): acted.insert(id); speak(text, then: .reading)
        case .askTap(let id, let text): acted.insert(id); asked = id; speak(text, then: .tapToAnswer)
        }
    }

    // The bar's buttons.
    func cancelSend() {
        guard isCounting else { return }
        dictation?.stop()
        setBox("")
        heardAt = nil
        listen()
    }
    func sendNow() { if isCounting || (phase == .listening && heardAt != nil) { go() } }
    func stopReading() { if phase == .reading, voice.isSpeaking { voice.stopSpeaking(at: .immediate) } }

    private var isCounting: Bool { if case .counting = phase { return true }; return false }

    private func tick() {
        guard phase == .listening || isCounting else { return }
        guard let left = Talk.countdownLeft(words: box(), heardAt: heardAt, now: Date()) else {
            if isCounting { phase = .listening }
            return
        }
        if left == 0 { go(); return }
        if phase != .counting(left) {
            phase = .counting(left)
            UIAccessibility.post(notification: .announcement, argument: Talk.barLine(phase, agent: agent))
        }
    }

    private func go() {
        // The chat's send stops the dictation first, so the last words are in what goes.
        acted.formUnion(rows.map(\.id))
        heardAt = nil
        if send() {
            quietEnds = 0
            phase = .waiting
        } else {
            phase = .listening   // the chat says why under the box; the words stay, so the person can fix or cancel
        }
    }

    private func listen() {
        guard let dictation, phase != .off || ticker != nil else { return }
        phase = .listening
        heardAt = nil
        if !dictation.busy {
            dictation.toggle(base: box(), current: { [weak self] in self?.box() ?? "" }) { [weak self] in self?.setBox($0) }
        }
    }

    // Reads aloud with the phone's own voice (on-device; nothing leaves the phone). The microphone is closed first, so
    // the voice is never typed into the box.
    private func speak(_ text: String, then next: Talk.Phase) {
        dictation?.stop()
        phase = next
        let session = AVAudioSession.sharedInstance()
        if savedSession == nil { savedSession = (session.category, session.mode, session.categoryOptions) }
        do {
            try session.setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
            try session.setActive(true)
            speakingActivated = true
        } catch {
            // Nothing can be heard: the words are on screen; go on as if read.
            finishedSpeaking()
            return
        }
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: AVSpeechSynthesisVoice.currentLanguageCode())
        voice.speak(u)
    }

    private func releaseSpeaking() {
        let session = AVAudioSession.sharedInstance()
        if speakingActivated { try? session.setActive(false, options: .notifyOthersOnDeactivation); speakingActivated = false }
        if let (c, m, o) = savedSession { try? session.setCategory(c, mode: m, options: o) }
        savedSession = nil
    }

    private func finishedSpeaking() {
        releaseSpeaking()
        switch phase {
        case .reading: listen()        // the reply was read: the person's turn
        case .tapToAnswer: break       // waits for the tap; rowsChanged moves on once it is answered
        default: break
        }
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        Task { @MainActor in self.finishedSpeaking() }
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) {
        Task { @MainActor in if self.phase != .off { self.finishedSpeaking() } }
    }
}

// The bar above the message box while Talk is on: what it is doing, in words, and the one or two buttons that apply.
struct TalkBar: View {
    @ObservedObject var talk: TalkMode
    let agent: String
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "waveform").foregroundColor(Palette.primary).accessibilityHidden(true)
            Text(talk.on ? Talk.barLine(talk.phase, agent: agent) : (talk.note ?? ""))
                .font(.footnote).foregroundColor(Palette.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier("talk-line")
            switch talk.phase {
            case .counting:
                Button("Cancel") { talk.cancelSend() }.accessibilityIdentifier("talk-cancel")
                Button("Send") { talk.sendNow() }.accessibilityIdentifier("talk-send")
            case .reading:
                Button("Stop") { talk.stopReading() }.accessibilityIdentifier("talk-stop")
            default: EmptyView()
            }
            if talk.on { Button("End") { talk.end() }.accessibilityIdentifier("talk-end") }
        }
        .font(.footnote)
        .frame(minHeight: 44)
        .padding(.horizontal, 4)
    }
}

