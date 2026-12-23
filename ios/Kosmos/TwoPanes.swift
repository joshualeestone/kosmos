import SwiftUI
import UIKit

// kosmos#9002: whether the app shows two panes (the list on the left, what is open on the right). Only where the width AND the
// height are regular, which an unfolded iPhone Duo is. The width alone would also take in a large iPhone turned sideways
// (regular width, compact height), which keeps the one column it has.
// Read where it is used, from the size classes UIKit gives each page. A page left under another keeps its old ones until it is
// shown again.
@propertyWrapper struct TwoPanes: DynamicProperty {
    @Environment(\.horizontalSizeClass) private var h
    @Environment(\.verticalSizeClass) private var v
    var wrappedValue: Bool { Self.shows(h, v) }
    // The one rule, also read where a view has the environment but no property wrapper (ChatList).
    static func shows(_ h: UserInterfaceSizeClass?, _ v: UserInterfaceSizeClass?) -> Bool { h == .regular && v == .regular }
}

// A tab's list and what is open from it. One column: the list, with the open page pushed on it, as always. Two panes: the list
// on the left, the open page on the right. Both are the SAME navigation and the same push: an unfold only moves the list out
// of its root into a pane of its own, so the open chat, its place and the words in its box are never taken down by a fold.
struct ListAndOpen<ListPage: View, Open: View>: View {
    let isOpen: Binding<Bool>
    let nothingOpen: String
    // Whether what is open covers the tab bar in one column (a task's page never has).
    var coversTabs = true
    @ViewBuilder let list: () -> ListPage
    @ViewBuilder let open: () -> Open
    @TwoPanes private var twoPanes
    @State private var width: CGFloat = 0

    var body: some View {
        HStack(spacing: 0) {
            if twoPanes {
                // kosmos#9002: the Duo sideways handed its strip's inset to this pane too (SpuriousInsetGuard).
                NavigationView { list().background(SpuriousInsetGuard()) }
                    .navigationViewStyle(.stack)
                    .frame(width: min(360, max(280, width * 0.4)))
                Divider().ignoresSafeArea()
            }
            NavigationView {
                ZStack {
                    if twoPanes { NothingOpen(words: nothingOpen) } else { list() }
                }
                .background(
                    NavigationLink(isActive: isOpen) {
                        // In two panes there is no list under it to go back to.
                        open().navigationBarBackButtonHidden(twoPanes)
                    } label: { EmptyView() }
                    .hidden()
                )
            }
            .navigationViewStyle(.stack)
        }
        // One owner for the bar, outside the navigation, so it follows a fold whatever is stacked on the page.
        .toolbar(isOpen.wrappedValue && coversTabs && !twoPanes ? .hidden : .automatic, for: .tabBar)
        .background(GeometryReader { g in
            Color.clear.onAppear { width = g.size.width }.onChange(of: g.size.width) { width = $0 }
        })
    }
}

// kosmos#9002 (Josh's Duo, 12-23 02:25): unfolded and sideways the tabs stand in a strip down the trailing edge, and the
// list's pane, which does not reach that edge, carried the strip's inset anyway (about 84 points: its card and its bar's
// buttons both stopped short, measured from the picture), as a bottom tab bar's inset reaches every pane above it. Upright
// the tabs are a bottom bar and the pane was right. This cancels, on the list pane's navigation controller, an inset on a
// side where that pane does not touch the window's edge. Only an inset that should not be there is ever cancelled, so where
// there is none (upright, every iPhone, an iPad) nothing changes.
// Each pass works out what the pane is handed (its inset less this guard's own cancel) and sets the cancel to match, so it
// acts on the first look and converges in one step. An inset of 0 cannot tell "cancelled exactly" from "nothing handed",
// so it holds the cancel then, and looks again from nothing after the window changes size (a turn, a fold).
// Weakest premise: that the strip's inset reaches this pane as a safe-area inset (the bar's buttons moving with the rows
// says so); only the device can show it.
struct SpuriousInsetGuard: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Guard { Guard() }
    func updateUIViewController(_ c: Guard, context: Context) {}

    final class Guard: UIViewController {
        private var window: CGSize = .zero
        private var appliedLeft: CGFloat = 0, appliedRight: CGFloat = 0
        // DEBUG stand-in for the strip on a phone with none (KOSMOS_SAMPLE_STRIP=<points>), and its control with the
        // cancelling off (KOSMOS_SAMPLE_STRIP_NOFIX=1): DuoFoldUITests.testSidewaysTheListFillsItsPane.
        private var sample: CGFloat = 0
        private var off = false

        override func loadView() {
            view = UIView()
            view.isUserInteractionEnabled = false
            view.backgroundColor = .clear
        }
        override func viewDidLoad() {
            super.viewDidLoad()
            #if DEBUG
            let env = ProcessInfo.processInfo.environment
            sample = CGFloat(Double(env["KOSMOS_SAMPLE_STRIP"] ?? "") ?? 0)
            off = env["KOSMOS_SAMPLE_STRIP_NOFIX"] == "1"
            #endif
        }
        override func didMove(toParent parent: UIViewController?) { super.didMove(toParent: parent); check() }
        // Going away while the pane's controller lives on: give back its own share, so a guard made again starts clean.
        override func willMove(toParent parent: UIViewController?) {
            if parent == nil, let nav = navigationController, appliedLeft != 0 || appliedRight != 0 {
                var a = nav.additionalSafeAreaInsets
                a.left -= appliedLeft; a.right -= appliedRight
                appliedLeft = 0; appliedRight = 0
                nav.additionalSafeAreaInsets = a
            }
            super.willMove(toParent: parent)
        }
        override func viewDidAppear(_ animated: Bool) { super.viewDidAppear(animated); check() }
        override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); check() }
        override func viewSafeAreaInsetsDidChange() { super.viewSafeAreaInsetsDidChange(); check() }

        private func check() {
            guard let nav = navigationController, let w = nav.view.window else { return }
            standIn(nav)
            let mine = nav.additionalSafeAreaInsets
            // The guard's own share of the controller's extra insets: only that is ever changed, so an inset someone else
            // puts there (SwiftUI, UIKit) is left as it is.
            var left = appliedLeft, right = appliedRight
            // A turn or fold: clear the old cancel and look again (that change brings the next pass). The first look is not
            // a turn, so a guard made again over a living pane does not drop its cancel.
            let resized = window != .zero && w.bounds.size != window
            window = w.bounds.size
            if resized && (left != 0 || right != 0) {
                left = 0; right = 0
            } else if !off {
                let f = nav.view.convert(nav.view.bounds, to: w), s = nav.view.safeAreaInsets
                let atLeft = f.minX <= w.safeAreaInsets.left + 1
                let atRight = f.maxX >= w.bounds.width - w.safeAreaInsets.right - 1
                // The inset still handed on a side the pane does not touch (half a point or less is rounding) is added to the
                // cancel; at 0 the cancel holds, since 0 cannot tell "cancelled exactly" from "nothing handed".
                // Never more than a quarter of the window: if the cancel did not take, it stops there rather than chasing.
                let most = -w.bounds.width / 4
                if atRight { right = 0 } else if s.right > 0.5 { right = max(most, right - s.right) }
                if atLeft { left = 0 } else if s.left > 0.5 { left = max(most, left - s.left) }
            }
            guard left != appliedLeft || right != appliedRight else { return }
            var want = mine
            want.left += left - appliedLeft
            want.right += right - appliedRight
            appliedLeft = left; appliedRight = right
            #if DEBUG
            NSLog("[Duo] list pane: cancelling an inset of %.0f left, %.0f right", -left, -right)
            #endif
            nav.additionalSafeAreaInsets = want
        }

        // DEBUG: the stand-in strip is handed down from ABOVE the pane's navigation controller, as the Duo's is, so cancelling
        // it takes the same negative inset the device needs. The guard's own view carries the controller chain as its
        // accessibility value, so the UI test can show where the stand-in landed.
        private func standIn(_ nav: UINavigationController) {
            #if DEBUG
            guard sample > 0, let p = nav.parent else { return }
            if p.additionalSafeAreaInsets.right != sample { p.additionalSafeAreaInsets.right = sample }
            var chain: [String] = [], c: UIViewController? = nav
            while let v = c { chain.append("\(type(of: v)) \(v.view.frame.integral) safe \(v.view.safeAreaInsets) extra \(v.additionalSafeAreaInsets)"); c = v.parent }
            view.isAccessibilityElement = true
            view.accessibilityIdentifier = "duo-inset-guard"
            view.accessibilityValue = chain.joined(separator: " < ")
            #endif
        }
    }
}

private struct TabBarBesideOnly: ViewModifier {
    @TwoPanes private var twoPanes
    // Never .visible: a page left under another after a fold keeps the sizes it was drawn with, and would ask for the bar back
    // over the page on top (measured 11-25). ListAndOpen says whether it shows; this keeps a phone as it was.
    func body(content: Content) -> some View { content.toolbar(twoPanes ? .automatic : .hidden, for: .tabBar) }
}

extension View {
    // An open chat, room or page has no tab bar on a phone (#7847); beside its list, the tabs stay.
    func hidesTabBarInOneColumn() -> some View { modifier(TabBarBesideOnly()) }
}

// What the right pane says while nothing is open.
struct NothingOpen: View {
    let words: String
    var body: some View {
        Text(words).font(.body).foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Palette.ground.ignoresSafeArea())
    }
}

#if DEBUG
// A stand-in for Duo's unfolded screen, since this Mac's Xcode has no Duo simulator (a Debug build only).
// KOSMOS_SAMPLE_REGULAR=1: both size classes regular. =fold:<seconds>: regular, then as the device is after that long, then
// regular again, so one run shows a fold and an unfold. =tap: regular, then each tap of the test's own control
// (DuoSampleFoldControl, "duo-sample-fold") folds or unfolds, so a slow runner cannot race a clock.
enum DuoSample {
    @MainActor static func apply() {
        guard let want = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_REGULAR"], #available(iOS 17.0, *) else { return }
        set(true)
        guard want.hasPrefix("fold:"), let s = Double(want.dropFirst(5)) else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + s) { set(false) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2 * s) { set(true) }
    }
    @available(iOS 17.0, *) @MainActor static func set(_ regular: Bool) {
        for w in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap(\.windows) {
            if regular { w.traitOverrides.horizontalSizeClass = .regular; w.traitOverrides.verticalSizeClass = .regular }
            else { w.traitOverrides.remove(UITraitHorizontalSizeClass.self); w.traitOverrides.remove(UITraitVerticalSizeClass.self) }
        }
        NSLog("[Duo] sample size classes: %@", regular ? "regular" : "the device's own")
    }
}
// The test's own fold control (KOSMOS_SAMPLE_REGULAR=tap only): a small target at the top of the window. Its label says
// which state the app is in, so a check waits on the app rather than on a clock.
struct DuoSampleFoldControl: View {
    @State private var folded = false
    var body: some View {
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_REGULAR"] == "tap" {
            Color.clear.frame(width: 24, height: 12).contentShape(Rectangle())
                .onTapGesture {
                    folded.toggle()
                    if #available(iOS 17.0, *) { DuoSample.set(!folded) }
                }
                .accessibilityElement()
                .accessibilityLabel(folded ? "sample folded" : "sample unfolded")
                .accessibilityIdentifier("duo-sample-fold")
                .accessibilityAddTraits(.isButton)
        }
    }
}
#endif
