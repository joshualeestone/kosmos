import SwiftUI
import UIKit

// kosmos#9002 (Josh's Duo, 12-23 02:25): unfolded and sideways, the agent list beside a chat drew its rows about 84 points
// short of the divider (the width of the strip the tabs stand in there), while upright, also two panes, it was right.
// Three readings of how the strip reaches the list were each wrong, and no simulator makes the strip, so this measures it
// on the phone itself: one report per launch, sent to the person's own computer on the chat diagnostic's road
// (engine/chatdiags.js, list "layout"), read by an agent there.
//
// It sends only on a phone (never an iPad) whose window is wider than tall with the list beside something, which is the
// Duo unfolded and sideways: every other iPhone is one column sideways. Otherwise it does nothing, and it never changes
// the layout. The report is numbers only: frames, insets and margins, and a fixed word for each kind of controller
// (nav, tab, split, host, other). No name, no text, no id from the board.
struct LayoutProbe: UIViewControllerRepresentable {
    @ObservedObject var client: BoardClient

    func makeUIViewController(context: Context) -> Probe { Probe(client: client) }
    func updateUIViewController(_ vc: Probe, context: Context) { vc.client = client }

    static let heading = "Kosmos iPhone layout diagnostic (kosmos#9002)"
    // One report a launch: the first that holds.
    @MainActor static var sent = false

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
            guard size.width > size.height else { return nil }
            // Beside something: the list's pane is narrower than the window by more than a divider.
            guard nav.view.convert(nav.view.bounds, to: nil).width < size.width - 40 else { return nil }
            return (nav, w)
        }

        private func look() {
            guard !LayoutProbe.sent, !pending, qualifies() != nil else { return }
            pending = true
            // Measured once the layout has settled (a fold or a turn passes through several sizes).
            Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                guard let self else { return }
                self.pending = false
                guard !LayoutProbe.sent, let held = self.qualifies() else { return }
                LayoutProbe.sent = true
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
                // The sample board has no computer: the report goes to the log instead (DuoFoldUITests reads it).
                if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_OPEN"] != nil {
                    NSLog("%@", "KOSMOS-LAYOUT " + report.replacingOccurrences(of: "\n", with: " | "))
                    return
                }
                #endif
                let answer = await client.throughMac { Board.chatDiagRequest(mac: $0, body: body) }
                ChatView.trace(Board.chatDiagResult(status: answer?.1.statusCode, data: answer?.0) == .sent ? "layout: report kept" : "layout: report not kept")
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
            lines.append("page frame \(rect(top.view.convert(top.view.bounds, to: nil))) safe \(ins(top.view.safeAreaInsets)) margins \(ins(top.view.layoutMargins))")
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
