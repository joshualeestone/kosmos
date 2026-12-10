import CallKit
import SwiftUI
import UIKit

// kosmos#10691: the app's side of ReviewAskLogic. ContentView tells it the opens and what covers the screen. AgentsView
// tells it when its list is calm and hands it SwiftUI's requestReview (StoreKit's review request: Apple's own sheet,
// shown at most 3 times in 365 days, and sometimes silently nothing). It asks through that, never with a screen of its own:
// App Review guideline 5.6.1.
@MainActor
final class ReviewAsker {
    static let shared = ReviewAsker()

    private let defaults: UserDefaults
    private var record: ReviewAskLogic
    private let calls = CXCallObserver()
    private var keyboardUp = false
    private var coldCounted = false
    private var listSince: Date?
    private var waiting: Task<Void, Never>?
    /// A Debug run started by a test (any KOSMOS_ launch setting) never asks unless it seeds the count, so a UI test's
    /// 5th launch does not put Apple's sheet over a test about something else.
    private var off = false

    // What covers the screen, kept current by ContentView.
    var signingIn = false
    var locked = false
    var settingUp = false
    var connectionFailed = false

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        record = ReviewAskLogic.load(defaults)
        #if DEBUG
        // A Debug build only: KOSMOS_SAMPLE_REVIEW_OPENS=4 starts the count there, so this launch is the 5th open.
        let env = ProcessInfo.processInfo.environment
        if let s = env["KOSMOS_SAMPLE_REVIEW_OPENS"], let n = Int(s) {
            record = ReviewAskLogic(); record.opens = n
        } else if env.keys.contains(where: { $0.hasPrefix("KOSMOS_") }) {
            off = true
        }
        #endif
        let center = NotificationCenter.default
        center.addObserver(forName: UIResponder.keyboardWillShowNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.keyboardUp = true }
        }
        center.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.keyboardUp = false }
        }
    }

    /// The launch's first appearance. Counted once, however often the root view appears.
    func launched() {
        guard !coldCounted else { return }
        coldCounted = true
        record.cameToFront(cold: true, now: Date()); save()
    }

    func phase(_ p: ScenePhase) {
        switch p {
        case .background:
            listCalm(false, ask: nil)
            record.wentToBackground(now: Date()); save()
        case .active:
            // Only after a real background, which left `leftAt` set; the logic ignores any other return.
            record.cameToFront(cold: false, now: Date()); save()
        default: break
        }
    }

    /// Something failed in this open: this open does not ask.
    func sawError() {
        record.sawError(); save()
        listCalm(false, ask: nil)
    }

    /// The Agents list is calm (or no longer is). When it has stayed calm through the settle time, and the record says
    /// so, ask once.
    func listCalm(_ calm: Bool, ask: (() -> Void)?) {
        waiting?.cancel(); waiting = nil
        guard calm, !off, let ask else { listSince = nil; return }
        let since = listSince ?? Date()
        listSince = since
        waiting = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(ReviewAskLogic.settle * 1_000_000_000) + 100_000_000)
            guard !Task.isCancelled, let self else { return }
            let now = Date()
            let moment = ReviewAskLogic.Moment(onAgentsList: true, listUpFor: now.timeIntervalSince(since), typing: self.keyboardUp,
                                               inCall: self.calls.calls.contains { !$0.hasEnded }, signingIn: self.signingIn,
                                               locked: self.locked, settingUp: self.settingUp,
                                               connectionFailed: self.connectionFailed)
            let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
            guard self.record.shouldAsk(moment, version: version, now: now) else { return }
            self.record.asked(version: version, now: now); self.save()
            NSLog("[Review] asked for a rating at open %d (version %@)", self.record.opens, version)
            ask()
        }
    }

    private func save() { record.save(defaults) }
}
