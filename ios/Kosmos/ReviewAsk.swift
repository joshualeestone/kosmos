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
    private var key = ReviewAskLogic.key
    private var record: ReviewAskLogic
    private var coldCounted = false
    /// An error seen before the cold start was counted, applied to that open once it is.
    private var errorBeforeLaunch = false
    /// The ask AgentsView handed over while its list is calm; nil when it is not.
    private var pendingAsk: (() -> Void)?
    private var waiting: Task<Void, Never>?
    /// A Debug run started by a test (any KOSMOS_ launch setting) never asks unless it seeds the count, so a UI test's
    /// 5th launch does not put Apple's sheet over a test about something else.
    private var off = false
    /// The scene is active. Notification Center, Control Center, Face ID and an incoming call make it inactive, where
    /// Apple's sheet would not show and the ask would be spent for nothing.
    private var inFront = true

    // What covers the screen; each one ending starts the settle time again. ContentView keeps signingIn, locked,
    // settingUp and connectionFailed current.
    private var keyboardUp = false { didSet { coverChanged(was: oldValue, now: keyboardUp) } }
    var signingIn = false { didSet { coverChanged(was: oldValue, now: signingIn) } }
    var locked = false { didSet { coverChanged(was: oldValue, now: locked) } }
    var settingUp = false { didSet { coverChanged(was: oldValue, now: settingUp) } }
    var connectionFailed = false { didSet { coverChanged(was: oldValue, now: connectionFailed) } }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        record = ReviewAskLogic.load(defaults)
        record.processStarted()
        #if DEBUG
        // A Debug build only: KOSMOS_SAMPLE_REVIEW_OPENS=4 starts the count there, so this launch is the 5th open.
        let env = ProcessInfo.processInfo.environment
        if let s = env["KOSMOS_SAMPLE_REVIEW_OPENS"], let n = Int(s) {
            // Its own key, so a seeded run never replaces the record of the person using this build.
            key = ReviewAskLogic.key + ".sample"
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
        record.cameToFront(cold: true, now: Date())
        if errorBeforeLaunch { record.sawError() }
        save()
    }

    /// The scene's phase. `failing`: the board or the page is failing now, which marks this open (one that a return
    /// just counted, too) as having had an error.
    func phase(_ p: ScenePhase, failing: Bool) {
        switch p {
        case .background:
            // The list's ask is kept: a list still calm on the return changes nothing that would hand it over again.
            // kosmos#10703: the keyboard counts as gone too. iOS can background the app with it up and post no hide
            // notification, which left `typing` true and refused every ask until the next hide notification, which
            // may never come. The trade, taken on purpose: a return that restores the keyboard with no show
            // notification now reads as not typing, so one ask could open over it.
            inFront = false; keyboardUp = false; waiting?.cancel(); waiting = nil
            record.wentToBackground(now: Date()); save()
        case .active:
            // Only after a real background, which left `leftAt` set; the logic ignores any other return.
            record.cameToFront(cold: false, now: Date())
            if failing && coldCounted { record.sawError() }
            save()
            inFront = true; arm()
        default:
            inFront = false; waiting?.cancel(); waiting = nil
        }
    }

    /// Something failed in this open: this open does not ask.
    func sawError() {
        guard coldCounted else { errorBeforeLaunch = true; return }
        record.sawError(); save()
        waiting?.cancel(); waiting = nil
    }

    /// The Agents list is calm (or no longer is). Once it has stayed calm, with nothing over it, through the settle time,
    /// and the record says so, ask once.
    func listCalm(_ calm: Bool, ask: (() -> Void)?) {
        pendingAsk = calm ? ask : nil
        arm()
    }

    private func coverChanged(was: Bool, now: Bool) {
        if was && !now { arm() } else if now { waiting?.cancel(); waiting = nil }
    }

    /// Start the settle time again from now: the list just became calm, or the last thing over it went away.
    private func arm() {
        waiting?.cancel(); waiting = nil
        guard !off, inFront, let ask = pendingAsk else { return }
        let since = Date()
        waiting = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(ReviewAskLogic.settle * 1_000_000_000) + 100_000_000)
            guard !Task.isCancelled, let self, self.inFront else { return }
            let now = Date()
            let moment = ReviewAskLogic.Moment(onAgentsList: true, listUpFor: now.timeIntervalSince(since), typing: self.keyboardUp,
                                               signingIn: self.signingIn,
                                               locked: self.locked, settingUp: self.settingUp,
                                               connectionFailed: self.connectionFailed)
            let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?"
            guard self.record.shouldAsk(moment, version: version, now: now) else { return }
            self.record.asked(version: version, now: now); self.save()
            NSLog("[Review] asked for a rating at open %d (version %@)", self.record.opens, version)
            ask()
        }
    }

    private func save() { record.save(defaults, key: key) }
}

extension BoardClient.Phase {
    /// kosmos#10691: the board could not reach the computer, or Kosmos+ or the computer refused it: an error in this open.
    var failedForReviewAsk: Bool {
        switch self {
        case .unreachable, .kosmosPlusDown, .kosmosPlusRefused, .macRefused: return true
        default: return false
        }
    }
}
