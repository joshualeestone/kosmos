import SwiftUI
import UIKit

/// kosmos#9832: the app's text size control on screen. The rules (the five positions, the #8200 cap, what is saved)
/// are TextSize in TextSizeLogic.swift; this file only maps them to SwiftUI.
extension DynamicTypeSize {
    /// A place on iOS's ladder of twelve sizes (TextSize's numbering), in SwiftUI's own order, smallest first.
    static func atPlace(_ place: Int) -> DynamicTypeSize {
        let all = DynamicTypeSize.allCases
        return all[min(max(place, 0), all.count - 1)]
    }
    var place: Int { DynamicTypeSize.allCases.firstIndex(of: self) ?? 3 }   // allCases holds every case; 3 is large
}

/// The phone's own size, passed down by AppTextSize: below it, `dynamicTypeSize` is the app's size, and the Settings
/// row needs the phone's to know which steps would change anything (review 1).
private struct PhoneTypeSizeKey: EnvironmentKey { static let defaultValue: DynamicTypeSize = .large }
extension EnvironmentValues {
    var phoneTypeSize: DynamicTypeSize {
        get { self[PhoneTypeSizeKey.self] }
        set { self[PhoneTypeSizeKey.self] = newValue }
    }
}

/// Applied once, at the app's root. It reads the phone's own size from above itself and sets the app's size below.
/// ONE rule for every screen: ChatList's cells (UIKit hosting, which does not inherit this) carry the same value in from
/// its environment, and the Settings preview is a real chat bubble under this same modifier.
struct AppTextSize: ViewModifier {
    @Environment(\.dynamicTypeSize) private var phone
    @AppStorage(TextSize.storeKey) private var step = TextSize.defaultStep
    func body(content: Content) -> some View {
        content
            .dynamicTypeSize(.atPlace(TextSize.place(phone: phone.place, step: TextSize.step(stored: step))))
            .environment(\.phoneTypeSize, phone)
    }
}

/// The same size for a sheet or a full-screen cover. A presented screen does not get the root's size (measured on the
/// simulator: the Retire sheet's sentence stayed the same height at 137.5%), so each presentation's content carries this.
/// It reads the phone's own size from UIKit, not from its environment, so it gives the same answer whether or not a
/// presentation inherited anything, and applying it twice changes nothing. ios.textsize-sheets-9832.test.js checks that
/// every .sheet and .fullScreenCover in the app carries it.
struct PresentedTextSize: ViewModifier {
    @AppStorage(TextSize.storeKey) private var step = TextSize.defaultStep
    @State private var phone = Self.phoneNow()
    static func phoneNow() -> DynamicTypeSize { DynamicTypeSize(UIApplication.shared.preferredContentSizeCategory) ?? .large }
    func body(content: Content) -> some View {
        content
            .dynamicTypeSize(.atPlace(TextSize.place(phone: phone.place, step: TextSize.step(stored: step))))
            .environment(\.phoneTypeSize, phone)
            .onReceive(NotificationCenter.default.publisher(for: UIContentSizeCategory.didChangeNotification)) { _ in phone = Self.phoneNow() }
    }
}
extension View {
    func appTextSize() -> some View { modifier(PresentedTextSize()) }
}

/// Settings, "Text size" (Mona's design on the card): the control row first, at a fixed height, so the row itself does
/// not grow with a tap (the sections above it still do, so it can move down the screen: see the plan); then a preview
/// drawn by the chat's own bubble; then "Reset to default" only when not 100%.
struct TextSizeSection: View {
    static let rowId = "text-size-row"
    static let listSpace = "settings-list"
    /// Called when the size changes (a tap, the stepper, or Reset) with where the row was just before, in the list's own
    /// space (.null when unknown), so the list can put it back at the same height.
    var stepped: (CGRect) -> Void = { _ in }
    @AppStorage(TextSize.storeKey) private var stored = TextSize.defaultStep
    @State private var place = RowPlace()   // a reference: reading the row's place never redraws the section
    final class RowPlace {
        var frame: CGRect = .null; var before: CGRect = .null
        /// Runs 14 and 15: the list's scrollTo honours only top, centre and bottom (a row held at 11% down landed in the
        /// middle), so the hold is done on the list's own scroll view: the row's height on screen before the step, and
        /// the UIKit view inside the row that finds it again after.
        weak var hook: UIView?; var beforeY: CGFloat?
    }
    /// Every change of size goes through here, so the row's place is taken in the action itself, before the new size is
    /// laid out (SwiftUI does not promise onChange runs before a fresh frame arrives).
    private func set(_ s: Int) { place.before = place.frame; place.beforeY = RowHold.onScreenY(place.hook); stored = s }
    @Environment(\.phoneTypeSize) private var phone
    private var step: Int { TextSize.step(stored: stored) }
    private var smaller: Bool { TextSize.canGoSmaller(phone: phone.place, step: step) }
    private var larger: Bool { TextSize.canGoLarger(phone: phone.place, step: step) }
    private var valueText: String { TextSize.labels[step] + (step == TextSize.defaultStep ? " (default)" : "") }

    var body: some View {
        Section {
            HStack(spacing: 16) {
                Button { if let s = TextSize.smallerStep(phone: phone.place, step: step) { set(s) } } label: {
                    Image(systemName: "textformat.size.smaller").frame(width: 44, height: 44)
                }
                .disabled(!smaller)
                .accessibilityLabel("Smaller text")
                Spacer()
                Text(valueText)
                    .monospacedDigit()
                Spacer()
                Button { if let s = TextSize.largerStep(phone: phone.place, step: step) { set(s) } } label: {
                    Image(systemName: "textformat.size.larger").frame(width: 44, height: 44)
                }
                .disabled(!larger)
                .accessibilityLabel("Larger text")
            }
            .buttonStyle(.borderless)
            .frame(height: 52)
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            // Review 1: one adjustable control for VoiceOver (swipe up or down), which reads the new value each time.
            // Review 7: given to accessibility as the system's own Stepper, so Voice Control and Switch Control get the
            // standard stepper commands, not only VoiceOver's swipe.
            .accessibilityRepresentation {
                // Review 8: nil at an end, so the stepper says that way is unavailable, as the buttons are disabled.
                Stepper(
                    label: { Text("Text size") },
                    onIncrement: larger ? { if let s = TextSize.largerStep(phone: phone.place, step: step) { set(s) } } : nil,
                    onDecrement: smaller ? { if let s = TextSize.smallerStep(phone: phone.place, step: step) { set(s) } } : nil
                )
                .accessibilityValue(valueText)
                // Review 8: on the stepper itself, the element accessibility and UI tests see. TextSizeUITests drives it.
                .accessibilityIdentifier("settings-text-size-row")
            }
            .id(Self.rowId)
            .background(GeometryReader { g in
                Color.clear.preference(key: TextSizeRowFrameKey.self, value: g.frame(in: .named(Self.listSpace)))
            })
            .background(RowHook(place: place))
            .onPreferenceChange(TextSizeRowFrameKey.self) { place.frame = $0 }
            // The place taken in the action (set); a change from elsewhere (another screen, a restore) has none.
            // Held on the scroll view when the row can be found there after the new size is laid out; otherwise the
            // list's own scroll (stepped), which can put it at the top, the middle or the bottom.
            .onChange(of: stored) { _ in
                let was = place.before, y = place.beforeY
                place.before = .null; place.beforeY = nil
                guard !was.isNull else { return }
                guard let y else { stepped(was); return }
                DispatchQueue.main.async { if !RowHold.hold(place.hook, at: y) { stepped(was) } }
            }
            TextSizePreview()
                .accessibilityIdentifier("settings-text-size-preview")
            if TextSize.showsReset(step) {
                Button("Reset to default") { set(TextSize.defaultStep) }
                    .accessibilityIdentifier("settings-text-size-reset")
            }
        } header: {
            Text("Text size").id("text-size")
        } footer: {
            Text("Changes the size of most text in Kosmos on this phone, on top of the text size set for the phone.")
                .font(.footnote).foregroundColor(Palette.secondary)
        }
    }
}

struct TextSizeRowFrameKey: PreferenceKey {
    static var defaultValue: CGRect = .null
    static func reduce(value: inout CGRect, nextValue: () -> CGRect) { let n = nextValue(); if !n.isNull { value = n } }
}

/// Two message bubbles drawn by ChatBubble, the chat's own view, so the preview and a real message share one rule.
struct TextSizePreview: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    private static let rows = [
        Board.ChatRow(id: "text-size-preview-agent", atRaw: nil, at: nil, text: "Here is how your messages will read.", who: .agent),
        Board.ChatRow(id: "text-size-preview-person", atRaw: nil, at: nil, text: "Looks good.", who: .person),
    ]
    var body: some View {
        VStack(spacing: 4) {
            ForEach(Self.rows) { row in
                ChatBubble(row: row, firstOfRun: true, lastOfRun: true, widthShare: ChatView.bubbleWidthShare(typeSize), name: "Bo",   // the chat's own rule
                           failed: nil, sendAgain: {})
            }
        }
        .padding(.vertical, 8)
        .allowsHitTesting(false)
        // Review 1: read as one label, so no bubble action is offered where nothing would happen.
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Preview: Here is how your messages will read. Looks good.")
    }
}

/// kosmos#9832: keeps the Text size row at the same height on screen across a step, on the list's own UIScrollView.
enum RowHold {
    static func scroller(_ v: UIView?) -> UIScrollView? {
        var s = v?.superview
        while let x = s, !(x is UIScrollView) { s = x.superview }
        return s as? UIScrollView
    }
    /// The view's top in the scroll view's visible area, or nil when it is not on screen in one.
    static func onScreenY(_ v: UIView?) -> CGFloat? {
        guard let v, v.window != nil, let sv = scroller(v) else { return nil }
        return v.convert(v.bounds, to: sv).minY - sv.contentOffset.y
    }
    /// Scrolls so the view is back at `y`, with no animation; false when it cannot (the caller falls back).
    @discardableResult static func hold(_ v: UIView?, at y: CGFloat) -> Bool {
        guard let v, let sv = scroller(v) else { return false }
        sv.layoutIfNeeded()
        guard let now = onScreenY(v) else { return false }
        let lo = -sv.adjustedContentInset.top
        let hi = max(lo, sv.contentSize.height - sv.bounds.height + sv.adjustedContentInset.bottom)
        let target = min(max(sv.contentOffset.y + (now - y), lo), hi)
        #if DEBUG
        NSLog("TEXTSIZE-HOLD uikit before=%.1f now=%.1f offset %.1f -> %.1f", y, now, sv.contentOffset.y, target)
        #endif
        sv.setContentOffset(CGPoint(x: sv.contentOffset.x, y: target), animated: false)
        return true
    }
}

/// A UIKit view inside the row, so RowHold can find the list's scroll view from it.
private struct RowHook: UIViewRepresentable {
    let place: TextSizeSection.RowPlace
    func makeUIView(context: Context) -> UIView { let v = UIView(); v.isUserInteractionEnabled = false; v.isAccessibilityElement = false; place.hook = v; return v }
    func updateUIView(_ v: UIView, context: Context) { place.hook = v }
}
