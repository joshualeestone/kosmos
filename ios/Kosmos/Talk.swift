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
    private var startBox = ""                  // the box when the microphone last opened: only words added after it count
    private var heardAt: Date?
    private var read: Set<String> = []         // rows on screen at the start, and every row read since
    private var asked: Set<String> = []        // permission rows asked aloud
    private var waitingOn: String?             // the permission row waiting for a tap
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

    // Talk is on-device only (kosmos#11642): asked at the start and again before every opening of the microphone, since
    // the Dictation it drives uses server recognition where the phone has no on-device model.
    private static func refusalNow() -> String? {
        let recognizer = SFSpeechRecognizer()
        let auth = SFSpeechRecognizer.authorizationStatus()
        let allowed = auth != .denied && auth != .restricted && AVAudioSession.sharedInstance().recordPermission != .denied
        return Talk.refusal(recognizer: recognizer != nil, onDevice: recognizer?.supportsOnDeviceRecognition ?? false, allowed: allowed)
    }

    // Starts Talk, or says why it cannot. Rows on screen now are not read; a permission still asking is (it needs a tap).
    func start(dictation: Dictation, agent: String, rows: [Talk.Row], box: @escaping () -> String,
               setBox: @escaping (String) -> Void, send: @escaping () -> Bool) {
        guard phase == .off else { return }
        note = nil
        if let why = Self.refusalNow() {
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
        read = Set(rows.map(\.id))
        asked = []
        waitingOn = nil
        quietEnds = 0
        UIApplication.shared.isIdleTimerDisabled = true   // the screen stays awake while Talk is on (kosmos#11642)
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in Task { @MainActor in self?.tick() } }
        RunLoop.main.add(t, forMode: .common)   // review 1: the countdown keeps running while the chat is scrolled
        ticker = t
        phase = .listening
        listen()
        rowsChanged(rows)   // a permission already asking is read now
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
        waitingOn = nil
        UIApplication.shared.isIdleTimerDisabled = false
        note = saying
        UIAccessibility.post(notification: .announcement, argument: saying ?? "Talk ended")
    }

    // The box changed (dictated words, or typing): the quiet is counted from now, if anything was added.
    func boxChanged(to text: String) {
        switch phase {
        case .listening, .counting:
            heardAt = Talk.added(box: text, start: startBox) ? Date() : nil
            if isCounting { phase = .listening }   // talking again cancels the countdown
        case .waiting:
            // Review 1: a send that failed after it left puts the words back in the box: say so, no countdown.
            if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { phase = .notSent }
        default: break
        }
    }

    // The dictation stopped by itself while Talk listens: with new words, the countdown carries on (the ticker sends
    // them); with none, the microphone opens again, up to Talk.quietRestarts times in a row. Refused: said, Talk ends.
    func dictationChanged(busy: Bool, refusal: String?) {
        guard !busy, phase == .listening else { return }
        if let refusal { end(saying: refusal); return }
        if Talk.added(box: box(), start: startBox) {
            if heardAt == nil { heardAt = Date() }
        } else {
            quietEnds += 1
            if quietEnds >= Talk.quietRestarts { end(saying: "Talk ended after a quiet while"); return }
            listen()
        }
    }

    // New rows from the chat's read (and again after a reading or a refused send, review 1, so none is skipped).
    func rowsChanged(_ fresh: [Talk.Row]) {
        rows = fresh
        guard phase != .off else { return }
        if phase == .tapToAnswer, let id = waitingOn {
            if Talk.answered(id, rows: fresh) { waitingOn = nil; phase = .waiting } else { return }   // the agent goes on: wait for it
        }
        let next = Talk.next(rows: fresh, read: read, asked: asked, agent: agent)
        // A permission is asked whatever Talk is doing but reading (a spoken "yes" must never answer one, review 1); a
        // reply is read while waiting, or while listening with nothing said yet: never over the person's words.
        switch next {
        case .none: return
        case .askTap(let id, let text):
            guard phase != .reading else { return }
            asked.insert(id); read.insert(id); waitingOn = id
            speak(text, then: .tapToAnswer)
        case .read(let id, let text):
            let idle = phase == .waiting || (phase == .listening && !Talk.added(box: box(), start: startBox))
            guard idle else { return }
            read.insert(id)
            speak(text, then: .reading)
        }
    }

    // The bar's buttons.
    func cancelSend() {
        guard isCounting || phase == .notSent else { return }
        dictation?.stop()
        setBox("")
        heardAt = nil
        phase = .listening
        listen()
    }
    func sendNow() { if isCounting || phase == .notSent { go() } }
    func stopReading() { if phase == .reading, voice.isSpeaking { voice.stopSpeaking(at: .immediate) } }
    // While waiting for the agent: talk again now (another message goes; the agent sees both).
    func talkNow() { if phase == .waiting { phase = .listening; listen() } }

    private var isCounting: Bool { if case .counting = phase { return true }; return false }

    private func tick() {
        guard phase == .listening || isCounting else { return }
        let words = Talk.added(box: box(), start: startBox) ? box() : ""
        guard let left = Talk.countdownLeft(words: words, heardAt: heardAt, now: Date()) else {
            if isCounting { phase = .listening }
            return
        }
        if left == 0 { go(); return }
        // Review 1: the countdown is shown, never announced: VoiceOver through the speaker would be heard by the open
        // microphone and typed into the box (Dictation's own warning).
        if phase != .counting(left) { phase = .counting(left) }
    }

    private func go() {
        heardAt = nil
        if send() {
            quietEnds = 0
            phase = .waiting
            rowsChanged(rows)   // a reply that came while the person talked is read now
        } else {
            // Review 1: refused (the chat says why under the box): no countdown again until Send or Cancel is pressed.
            phase = .notSent
        }
    }

    private func listen() {
        guard let dictation, ticker != nil else { return }
        if let why = Self.refusalNow() { end(saying: why); return }   // review 1: on-device, checked every time
        if phase != .listening { phase = .listening }
        startBox = box()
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
            finishedSpeaking()   // nothing can be heard: the words are on screen; go on as if read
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
        if phase == .reading { listen() }   // the person's turn; a permission waits for its tap instead
        rowsChanged(rows)                   // review 1: anything that arrived during the reading
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        Task { @MainActor in if self.phase != .off { self.finishedSpeaking() } }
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
            case .notSent:
                Button("Cancel") { talk.cancelSend() }.accessibilityIdentifier("talk-cancel")
                Button("Try again") { talk.sendNow() }.accessibilityIdentifier("talk-send")
            case .waiting:
                Button("Talk") { talk.talkNow() }.accessibilityIdentifier("talk-now")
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

