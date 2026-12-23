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
    @Published private(set) var speaking = false   // the voice is reading: the bar offers Stop (review 3)
    // kosmos#11730: the reading is the answer to "How is it going?" (the bar says so), and the line it failed with, if any.
    @Published private(set) var progressReading = false
    @Published private(set) var progressNote: String?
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
    private var beforeAsk: Talk.Phase = .listening   // review 2: where Talk was when a permission interrupted it
    private var lastSent = ""                  // review 2: the words that went, to tell a failed send from new typing
    private var rows: [Talk.Row] = []
    private var ticker: Timer?
    private var quietEnds = 0                  // the microphone ended by itself with nothing heard, in a row
    private var savedSession: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
    private var speakingActivated = false
    private var leaving: NSObjectProtocol?
    // Review 3: the utterance Talk is reading now. Only its own end moves Talk on or releases the audio; an earlier one,
    // stopped to make way, ends silently.
    private var current: AVSpeechUtterance?
    private var afterProgress: Talk.Phase = .listening   // kosmos#11730: the turn "How is it going?" was pressed in
    private var progressSeq = 0                          // a newer ask, or a new Talk, drops an older answer
    private var replyFrom: Talk.Phase = .waiting         // kosmos#11756: the turn a reply reading started in
    private var replyFailed = false                      // kosmos#11756: a failed send came back during that reading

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
        progressSeq += 1; clearProgressNote(); choseWait = false
        lastSent = ""   // review 8: an earlier Talk's send is never this one's
        waitingOn = nil
        quietEnds = 0
        UIApplication.shared.isIdleTimerDisabled = true   // the screen stays awake while Talk is on (kosmos#11642)
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in Task { @MainActor in self?.tick() } }
        RunLoop.main.add(t, forMode: .common)   // review 1: the countdown keeps running while the chat is scrolled
        ticker = t
        phase = .listening
        startBox = box()
        rowsChanged(rows)   // a permission already asking is read now, before any microphone (review 3)
        if phase == .listening { listen() }
    }

    // Ends Talk: leaving the conversation, pressing End, or the app going away. What is in the box stays there.
    func end(saying: String? = nil) {
        guard phase != .off else { return }
        ticker?.invalidate(); ticker = nil
        phase = .off
        progressSeq += 1   // kosmos#11730: an answer on its way is not read
        choseWait = false
        stopVoice()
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
            if isCounting {
                phase = .listening   // talking again cancels the countdown
                // Review 2: the recognizer may have ended during the countdown; then listening means opening it again.
                if dictation?.busy == false { listen(rebase: false) }
            }
        case .waiting:
            // Review 1 and 2: a send that failed after it left puts its words back in the box: say so, no countdown. New
            // typing while waiting is left alone.
            let now = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !now.isEmpty && now == lastSent { phase = .notSent }
        case .askingProgress, .reading:
            // Review 6: the same failure during the ask or its reading is remembered now, so a later edit cannot hide it.
            guard phase == .askingProgress || progressReading || progressNote != nil else {
                // kosmos#11756: a reply reading. Kept the moment the words come back, so a later edit cannot hide it.
                replyFailed = Talk.replyFailed(replyFailed, from: replyFrom, box: text, lastSent: lastSent)
                break
            }
            if Talk.failedSendCameBack(afterProgress, box: text, lastSent: lastSent) { afterProgress = .notSent }
        case .tapToAnswer:
            // Review 7: a send that fails while a card is up comes back Not sent once the card is answered.
            if beforeAsk == .waiting, Talk.progressReturn(.waiting, box: text, lastSent: lastSent) == .notSent { beforeAsk = .notSent }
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
            guard Talk.answered(id, rows: fresh) else { return }
            waitingOn = nil
            stopVoice()   // review 3: answered while its question was still being read: the voice goes before the microphone
            // Review 2: back to where the permission found Talk. Words the person had said still count and still go.
            if beforeAsk == .waiting || beforeAsk == .reading {
                phase = .waiting   // the agent goes on: wait for its reply
            } else if beforeAsk == .notSent {
                phase = .notSent
            } else {
                phase = .listening
                listen(rebase: false)
                if Talk.added(box: box(), start: startBox) { heardAt = Date() }
            }
        }
        let next = Talk.next(rows: fresh, read: read, asked: asked, agent: agent)
        // A permission is asked whatever Talk is doing but reading (a spoken "yes" must never answer one, review 1); a
        // reply is read while waiting, or while listening with nothing said yet: never over the person's words.
        switch next {
        case .none: return
        case .askTap(let id, let text):
            guard phase != .reading else { return }
            asked.insert(id); read.insert(id); waitingOn = id
            // kosmos#11730: never back to the ask itself; review 2: a send that failed during the ask comes back Not sent.
            beforeAsk = Talk.beforeAsk(phase, afterProgress: Talk.progressReturn(afterProgress, box: box(), lastSent: lastSent))
            if phase == .askingProgress && beforeAsk == .listening { startBox = box(); heardAt = nil }   // review 4 to 6: typing during the ask is not a turn
            speak(text, then: .tapToAnswer)
        case .read(let id, let text):
            let idle = phase == .waiting || (phase == .listening && !Talk.added(box: box(), start: startBox))
            guard idle else { return }
            read.insert(id)
            replyFrom = phase; replyFailed = false
            speak(text, then: .reading)
        }
    }

    // The bar's buttons.
    func cancelSend() {
        clearProgressNote()
        guard isCounting || phase == .notSent else { return }
        dictation?.stop()
        setBox(startBox)   // review 2: the spoken words go; a draft typed before the microphone opened stays
        heardAt = nil
        phase = .listening; choseWait = false   // a press is the person ready, as go() takes it
        rowsChanged(rows)   // kosmos#11756: a reply that came meanwhile is read first
        if phase == .listening { listen() }
    }
    func sendNow() { if isCounting || phase == .notSent { go() } }
    // Stop the reading: a reply goes on to the person's turn (its own end does that); a permission line just stops and
    // waits for its tap.
    func stopReading() {
        guard speaking else { return }
        if phase == .reading {
            // Review 4: a voice that never started (or stuck after an interruption) sends no cancel: move on here.
            if voice.isSpeaking { voice.stopSpeaking(at: .immediate) } else { finishedSpeaking() }
        } else { stopVoice() }
    }
    // While waiting for the agent: talk again now (another message goes; the agent sees both).
    func talkNow() { if phase == .waiting { clearProgressNote(); choseWait = false; phase = .listening; listen() } }

    // kosmos#11730: whether the bar offers "How is it going?" now (`working`: the chat's own working state).
    func progressOffered(working: Bool) -> Bool {
        !choseWait && Talk.progressShown(phase, working: working, speaking: speaking, said: Talk.added(box: box(), start: startBox))
    }
    // kosmos#11730: asks the Mac how the agent is doing and reads the sentence. `fetch` reads the route (nil: no answer).
    // The microphone closes first; a failure, or no answer in Talk.progressGiveUp, is read too. An answer that lands after
    // Talk ended, a newer ask, or a card took the floor is dropped.
    func askProgress(working: Bool, fetch: @escaping () async -> Data?) {
        guard progressOffered(working: working) else { return }
        afterProgress = phase
        dictation?.stop()
        heardAt = nil
        clearProgressNote()
        progressSeq += 1
        let mine = progressSeq
        phase = .askingProgress
        // Review 1: said to VoiceOver (the mic is closed now, so it cannot be typed into the box); the pressed button is gone.
        UIAccessibility.post(notification: .announcement, argument: Talk.barLine(.askingProgress, agent: agent))
        let done: (String?) -> Void = { [weak self] sentence in
            guard let self, Talk.progressAnswerApplies(mine: mine, seq: self.progressSeq, phase: self.phase) else { return }
            self.progressSeq += 1   // once: the give-up and the answer cannot both be read
            let line = sentence ?? Talk.progressFailed(agent: self.agent)
            if sentence == nil { self.showProgressNote(line) }
            self.speak(line, then: .reading, progress: true)
        }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: UInt64(Talk.progressGiveUp * 1_000_000_000))
            done(nil)
        }
        Task { @MainActor in done(Talk.progressSentence(await fetch())) }
    }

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
        if phase != .counting(left) { clearProgressNote(); phase = .counting(left) }   // review 2: the countdown is never hidden
    }

    private func go() {
        clearProgressNote(); choseWait = false
        heardAt = nil
        let words = box().trimmingCharacters(in: .whitespacesAndNewlines)
        if send() {
            lastSent = words
            quietEnds = 0
            phase = .waiting
            rowsChanged(rows)   // a reply that came while the person talked is read now
        } else {
            // Review 1: refused (the chat says why under the box): no countdown again until Send or Cancel is pressed.
            phase = .notSent
        }
    }

    // `rebase`: words now in the box count as said before (a fresh turn). Not after a permission or a countdown that
    // lost its recognizer, where the person's words must still go (review 2).
    private func listen(rebase: Bool = true) {
        guard let dictation, ticker != nil else { return }
        if let why = Self.refusalNow() { end(saying: why); return }   // review 1: on-device, checked every time
        if phase != .listening { phase = .listening }
        choseWait = false   // review 5: the microphone is open, so the wait is over
        if rebase { startBox = box(); heardAt = nil }
        if !dictation.busy {
            dictation.toggle(base: box(), current: { [weak self] in self?.box() ?? "" }) { [weak self] in self?.setBox($0) }
        }
    }

    // Reads aloud with the phone's own voice (on-device; nothing leaves the phone). The microphone is closed first, so
    // the voice is never typed into the box.
    // kosmos#11730: a line the bar keeps for Talk.progressNoteFor after its reading (a failure, or an answer that could not
    // be heard), unless something newer is said first.
    private var noteSeq = 0
    // Review 4: Talk chose to wait (VoiceOver on, no audio): no automatic microphone and no new ask until Talk is pressed.
    @Published private(set) var choseWait = false
    private func showProgressNote(_ line: String) { progressNote = line; noteSeq += 1 }
    // Once the reading is over: the line goes after Talk.progressNoteFor, unless a newer one replaced it.
    private func holdProgressNote() {
        guard progressNote != nil, !choseWait else { return }
        let mine = noteSeq
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Talk.progressNoteFor * 1_000_000_000))
            if let self, self.noteSeq == mine { self.progressNote = nil }
        }
    }
    private func clearProgressNote() { progressNote = nil; noteSeq += 1 }

    private func speak(_ text: String, then next: Talk.Phase, progress: Bool = false) {
        dictation?.stop()
        progressReading = progress   // kosmos#11730
        if !progress { clearProgressNote() }
        if voice.isSpeaking { current = nil; voice.stopSpeaking(at: .immediate) }   // review 3: never two in the queue
        phase = next
        let session = AVAudioSession.sharedInstance()
        if savedSession == nil { savedSession = (session.category, session.mode, session.categoryOptions) }
        do {
            try session.setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
            try session.setActive(true)
            speakingActivated = true
        } catch {
            if progress {
                // Review 1: not heard, so shown. Review 2: VoiceOver says it through the speaker, which an open microphone
                // would type into the box: then Talk waits (the person taps Talk) instead of listening again.
                showProgressNote(text); progressReading = false
                if UIAccessibility.isVoiceOverRunning {
                    // Review 3: a wait Talk chose, not a send: the answer stays in the bar until Talk is pressed, never "Sent".
                    if afterProgress != .notSent { afterProgress = .waiting }; choseWait = true   // review 4 and 7: from waiting too, never over a latched Not sent
                    UIAccessibility.post(notification: .announcement, argument: text)
                }
            }
            finishedSpeaking()   // nothing can be heard: the words are on screen; a reply goes on, a permission waits
            return
        }
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: AVSpeechSynthesisVoice.currentLanguageCode())
        current = u
        speaking = true
        voice.speak(u)
    }

    // Stops the voice now and lets go of the audio, with no move to another phase (its end is ignored).
    private func stopVoice() {
        current = nil
        speaking = false
        progressReading = false
        if voice.isSpeaking { voice.stopSpeaking(at: .immediate) }
        releaseSpeaking()
    }

    private func releaseSpeaking() {
        let session = AVAudioSession.sharedInstance()
        if speakingActivated { try? session.setActive(false, options: .notifyOthersOnDeactivation); speakingActivated = false }
        if let (c, m, o) = savedSession { try? session.setCategory(c, mode: m, options: o) }
        savedSession = nil
    }

    private func finishedSpeaking() {
        current = nil
        speaking = false
        releaseSpeaking()
        if phase == .reading && (progressReading || progressNote != nil) {
            // kosmos#11730: back to the turn it was asked in. Anything that came meanwhile is read first (a card is asked);
            // only then does a listening turn open the microphone. A failure line stays in the bar a while
            // (showProgressNote). Review 1: a send that failed meanwhile is Not sent.
            progressReading = false
            holdProgressNote()
            phase = Talk.progressReturn(afterProgress, box: box(), lastSent: lastSent)
            // Review 4: nothing had been said when it was asked (the button needs that), so a fresh turn loses nothing,
            // and words typed during the ask or its reading wait for the person instead of counting down.
            // Review 5 and 6: a fresh turn only when listening; waiting and Not sent keep startBox for Cancel.
            if phase == .listening { startBox = box(); heardAt = nil }   // review 6: listening only; Cancel keeps a typed draft
            rowsChanged(rows)
            if phase == .listening { listen(rebase: false) }
            return
        }
        if phase == .reading {
            // Review 1 and 2: anything that arrived during the reading first; only with nothing to say, the person's turn
            // (so the microphone is not opened and closed again at once).
            // kosmos#11756: a send that failed during the reading is Not sent, and the microphone stays closed.
            phase = replyFailed ? .notSent : .waiting
            replyFailed = false
            rowsChanged(rows)
            if phase == .waiting && !choseWait { listen() }   // review 4: never over a VoiceOver announcement
        } else {
            rowsChanged(rows)
        }
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        let id = ObjectIdentifier(u)
        Task { @MainActor in if self.phase != .off, self.current.map(ObjectIdentifier.init) == id { self.finishedSpeaking() } }
    }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) {
        let id = ObjectIdentifier(u)
        Task { @MainActor in if self.phase != .off, self.current.map(ObjectIdentifier.init) == id { self.finishedSpeaking() } }
    }
}

// The bar above the message box while Talk is on: what it is doing, in words, and the one or two buttons that apply.
struct TalkBar: View {
    @ObservedObject var talk: TalkMode
    let agent: String
    var progress: Bool = false              // kosmos#11730: offer "How is it going?" (TalkMode.progressOffered)
    var askProgress: () -> Void = {}
    // kosmos#11730: while the answer is read, the bar says so (or the failure line); a failure line stays a while after.
    private var line: String {
        talk.on ? Talk.barText(talk.phase, agent: agent, progressReading: talk.progressReading, note: talk.progressNote, choseWait: talk.choseWait) : (talk.note ?? "")
    }
    @Environment(\.dynamicTypeSize) private var typeSize
    private var words: some View {
        Text(line)
            .font(.footnote).foregroundColor(Palette.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityIdentifier("talk-line")
    }
    @ViewBuilder private var buttons: some View {
        switch talk.phase {
        case .counting:
            Button("Cancel") { talk.cancelSend() }.accessibilityIdentifier("talk-cancel")
            Button("Send") { talk.sendNow() }.accessibilityIdentifier("talk-send")
        case .notSent:
            Button("Cancel") { talk.cancelSend() }.accessibilityIdentifier("talk-cancel")
            Button("Try again") { talk.sendNow() }.accessibilityIdentifier("talk-send")
        case .waiting:
            Button("Talk") { talk.talkNow() }.accessibilityIdentifier("talk-now").fixedSize().layoutPriority(1)
        case .reading, .tapToAnswer:
            if talk.speaking { Button("Stop") { talk.stopReading() }.accessibilityIdentifier("talk-stop") }
        default: EmptyView()
        }
        if progress {
            // Review 1: End and Talk keep their room; when the full label does not fit it becomes an icon with the same name.
            ViewThatFits(in: .horizontal) {
                Button("How is it going?") { askProgress() }.lineLimit(1).fixedSize()
                Button { askProgress() } label: {
                    Image(systemName: "questionmark.bubble").frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())   // review 2: the whole 44 pt takes the tap
                }
                .accessibilityLabel("How is it going?")
            }
            .accessibilityIdentifier("talk-progress")
        }
        if talk.on { Button("End") { talk.end() }.accessibilityIdentifier("talk-end").fixedSize().layoutPriority(1) }
    }
    var body: some View {
        Group {
            if typeSize.isAccessibilitySize {
                // Review 3: at the accessibility sizes the words get their own row, so the buttons cannot squeeze them.
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) { Image(systemName: "waveform").foregroundColor(Palette.primary).accessibilityHidden(true); words }
                    HStack(spacing: 8) { Spacer(minLength: 0); buttons }
                }
            } else {
                HStack(spacing: 8) {
                    Image(systemName: "waveform").foregroundColor(Palette.primary).accessibilityHidden(true)
                    words
                    buttons
                }
            }
        }
        .font(.footnote)
        .frame(minHeight: 44)
        .padding(.horizontal, 4)
    }
}

