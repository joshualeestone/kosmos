import SwiftUI
import UIKit

// kosmos#9002 (Josh's Duo, 12-23 02:25): unfolded and sideways, the agent list beside a chat drew its rows short of the
// divider, while upright, also two panes, it was right. The reports of 12-24 measured 100 pt: the window's 84 pt trailing
// safe inset, which reached the list's page, plus the row's 16 pt margin (kosmos#11836).
// Three readings of how the strip reaches the list were each wrong, and no simulator makes the strip, so this measures it
// on the phone itself: one report per launch, sent to the person's own computer on the chat diagnostic's road
// (engine/chatdiags.js, list "layout"), read by an agent there.
//
// It sends only on a phone whose window is wider than tall, regular in both size classes (the app's own two-pane rule,
// TwoPanes) and with the list beside something, which is the Duo unfolded and sideways: every other iPhone is compact
// sideways, and an iPad runs this iPhone app as a phone only in a window that is not both regular and sideways at once
// with a pane beside. It waits for the list's rows, and it never changes
// the layout. The report is numbers only: frames, insets and margins, and a fixed word for each kind of controller
// (nav, tab, split, host, other). No name, no text, no id from the board.
struct LayoutProbe: UIViewControllerRepresentable {
    @ObservedObject var client: BoardClient

    func makeUIViewController(context: Context) -> Probe { Probe(client: client) }
    // A change of the client (a computer admitted, rows arriving) is a fresh chance if the report has not been kept yet.
    func updateUIViewController(_ vc: Probe, context: Context) { vc.client = client; DispatchQueue.main.async { vc.look() } }

    static let heading = "Kosmos iPhone layout diagnostic (kosmos#9002)"
    // One report a launch: kept once the board says so. A failed send (no computer yet, a refusal) may try again, at most
    // three times a launch and 30 seconds apart.
    @MainActor static var sent = false
    @MainActor static var tries = 0
    @MainActor static var lastTry = Date.distantPast
    @MainActor static var inFlight = false
    // Debug's sample board has no computer; its report goes to the log (send). Never in a Release build.
    #if DEBUG
    static let sampled = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_OPEN"] != nil
    #else
    static let sampled = false
    #endif
    // Whether a try may start now: not kept, none on its way, tries left, 30 seconds since the last, and a computer to send to
    // (a list shown before the computer lets the phone in would spend its tries on nothing). A failed try waits for the next
    // layout pass or client change after the 30 seconds.
    @MainActor static func mayTry(_ client: BoardClient) -> Bool {
        !sent && !inFlight && tries < 3 && Date().timeIntervalSince(lastTry) > 30 && (client.admittedAddress != nil || sampled)
    }

    final class Probe: UIViewController {
        var client: BoardClient
        private var pending = false
        init(client: BoardClient) { self.client = client; super.init(nibName: nil, bundle: nil) }
        required init?(coder: NSCoder) { nil }

        override func loadView() { view = UIView(); view.isUserInteractionEnabled = false; view.isHidden = true }
        override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); look() }
        override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); look() }

        private func qualifies() -> (UINavigationController, UIWindow)? {
            guard UIDevice.current.userInterfaceIdiom == .phone, let nav = navigationController, let w = nav.view.window else { return nil }
            let size = w.bounds.size
            guard size.width > size.height, w.traitCollection.horizontalSizeClass == .regular,
                  w.traitCollection.verticalSizeClass == .regular else { return nil }
            // Beside something: the list's pane is narrower than the window by more than a divider.
            guard nav.view.convert(nav.view.bounds, to: nil).width < size.width - 40 else { return nil }
            // The rows are what is measured: none yet (the list still reaching its computer) is not a report.
            guard LayoutProbe.scrollViews(in: nav.view).contains(where: { (($0 as? UICollectionView)?.visibleCells.count ?? ($0 as? UITableView)?.visibleCells.count ?? 0) > 0 }) else { return nil }
            return (nav, w)
        }

        func look() {
            guard !pending, LayoutProbe.mayTry(client),
                  qualifies() != nil else { return }
            pending = true
            // Measured once the layout has settled (a fold or a turn passes through several sizes).
            Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                guard let self else { return }
                self.pending = false
                guard LayoutProbe.mayTry(self.client),
                      let held = self.qualifies() else { return }
                LayoutProbe.tries += 1
                LayoutProbe.inFlight = true
                LayoutProbe.lastTry = Date()
                self.send(LayoutProbe.report(nav: held.0, window: held.1))
            }
        }

        private func send(_ report: String) {
            let info = Bundle.main.infoDictionary
            let app = "\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
            let body = Board.chatDiagBody(id: UUID().uuidString, report: report, rebuilt: false, list: "layout", app: app,
                                          ios: UIDevice.current.systemVersion, model: Board.deviceModel())
            let client = self.client
            ChatView.trace("layout: sending the sideways report")
            Task { @MainActor in
                #if DEBUG
                // The sample board has no computer: the report goes to the app's log instead, for a person reading it.
                if LayoutProbe.sampled {
                    NSLog("%@", "KOSMOS-LAYOUT " + report.replacingOccurrences(of: "\n", with: " | "))
                    LayoutProbe.sent = true
                    LayoutProbe.inFlight = false
                    return
                }
                #endif
                let answer = await client.throughMac { Board.chatDiagRequest(mac: $0, body: body) }
                let kept = Board.chatDiagResult(status: answer?.1.statusCode, data: answer?.0) == .sent
                if kept { LayoutProbe.sent = true }
                LayoutProbe.inFlight = false
                ChatView.trace(kept ? "layout: report kept" : "layout: report not kept")
            }
        }
    }

    // MARK: the report: numbers only

    static func n(_ v: CGFloat) -> String { String(format: "%.1f", v) }
    static func rect(_ r: CGRect) -> String { "\(n(r.minX)) \(n(r.minY)) \(n(r.width))x\(n(r.height))" }
    static func ins(_ e: UIEdgeInsets) -> String { "t\(n(e.top)) l\(n(e.left)) b\(n(e.bottom)) r\(n(e.right))" }
    static func kind(_ vc: UIViewController) -> String {
        if vc is UINavigationController { return "nav" }
        if vc is UITabBarController { return "tab" }
        if vc is UISplitViewController { return "split" }
        if String(describing: type(of: vc)).contains("Hosting") { return "host" }
        return "other"
    }

    @MainActor static func report(nav: UINavigationController, window w: UIWindow) -> String {
        var lines = [heading]
        lines.append("window \(rect(w.bounds)) safe \(ins(w.safeAreaInsets)) margins \(ins(w.layoutMargins))")
        lines.append("traits h\(w.traitCollection.horizontalSizeClass.rawValue) v\(w.traitCollection.verticalSizeClass.rawValue)")
        var vc: UIViewController? = nav, depth = 0
        while let c = vc, depth < 8 {
            let f = c.view.convert(c.view.bounds, to: nil)
            lines.append("up\(depth) \(kind(c)) frame \(rect(f)) safe \(ins(c.view.safeAreaInsets)) extra \(ins(c.additionalSafeAreaInsets)) margins \(ins(c.view.layoutMargins))")
            if let t = c as? UITabBarController {
                let b = t.tabBar
                lines.append("up\(depth) tabbar frame \(rect(b.convert(b.bounds, to: nil))) hidden \(b.isHidden ? 1 : 0) alpha \(n(b.alpha))")
            }
            vc = c.parent; depth += 1
        }
        if let top = nav.topViewController {
            // kosmos#11836: the page's own extra inset too, which tells a trailing inset set on the page apart from one
            // handed down to it.
            lines.append("page frame \(rect(top.view.convert(top.view.bounds, to: nil))) safe \(ins(top.view.safeAreaInsets)) extra \(ins(top.additionalSafeAreaInsets)) margins \(ins(top.view.layoutMargins))")
        }
        let bar = nav.navigationBar
        lines.append("bar frame \(rect(bar.convert(bar.bounds, to: nil))) margins \(ins(bar.layoutMargins))")
        var lists = 0
        for s in scrollViews(in: nav.view) where lists < 3 {
            lists += 1
            lines.append("scroll\(lists) \(s is UICollectionView ? "collection" : s is UITableView ? "table" : "scroll") frame \(rect(s.convert(s.bounds, to: nil))) content \(n(s.contentSize.width))x\(n(s.contentSize.height))")
            lines.append("scroll\(lists) inset \(ins(s.contentInset)) adjusted \(ins(s.adjustedContentInset)) behavior \(s.contentInsetAdjustmentBehavior.rawValue)")
            lines.append("scroll\(lists) safe \(ins(s.safeAreaInsets)) margins \(ins(s.layoutMargins)) marginsFromSafe \(s.insetsLayoutMarginsFromSafeArea ? 1 : 0)")
            let cells: [UIView] = (s as? UICollectionView)?.visibleCells ?? (s as? UITableView)?.visibleCells ?? []
            for c in cells.sorted(by: { $0.frame.minY < $1.frame.minY }).prefix(2) {
                let cv = (c as? UICollectionViewCell)?.contentView ?? (c as? UITableViewCell)?.contentView ?? c
                lines.append("scroll\(lists) cell \(rect(c.convert(c.bounds, to: nil))) margins \(ins(c.layoutMargins)) content margins \(ins(cv.layoutMargins))")
            }
        }
        return lines.joined(separator: "\n")
    }

    static func scrollViews(in root: UIView) -> [UIScrollView] {
        var out: [UIScrollView] = [], stack = [root]
        while let v = stack.popLast(), out.count < 6 {
            if let s = v as? UIScrollView, s.bounds.height > 100 { out.append(s); continue }
            stack.append(contentsOf: v.subviews.reversed())
        }
        return out
    }
}
