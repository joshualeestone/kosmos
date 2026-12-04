import SwiftUI
import UIKit
import UIKit.UIGestureRecognizerSubclass

// kosmos#7074: whether the person is doing anything on the page (the board's tkPresent counts pointer and key input),
// noted where the window receives events rather than through a SwiftUI gesture, which laid over a ScrollView can stop
// the scroll. The recognizer on the window notes each touch as it begins (a scroll or a tap is a new touch; one touch
// held for two minutes counts once, at its start) and fails at once, so it never claims, delays or cancels anything.
// It may also note key presses, if they reach the window; whether a hardware keyboard with nothing focused does is
// unproven here and is on the device check.
struct PresenceProbe: UIViewRepresentable {
    let onInput: () -> Void
    /// Train 1 review 3 (kosmos#8055): told true when the recognizer goes onto a window and false when it comes off, so a
    /// reader of "no input seen" can tell that from "nothing was watching".
    var onWatching: ((Bool) -> Void)? = nil

    func makeUIView(context: Context) -> ProbeView {
        let v = ProbeView()
        v.onInput = onInput
        v.onWatching = onWatching
        v.isUserInteractionEnabled = false
        return v
    }

    func updateUIView(_ v: ProbeView, context: Context) { v.onInput = onInput; v.onWatching = onWatching }

    static func dismantleUIView(_ v: ProbeView, coordinator: ()) { v.detach() }

    final class ProbeView: UIView {
        var onInput: (() -> Void)?
        var onWatching: ((Bool) -> Void)?
        private var recognizer: InputRecognizer?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            detach()
            guard let window else { return }
            let r = InputRecognizer(target: nil, action: nil)
            r.onInput = { [weak self] in self?.onInput?() }
            window.addGestureRecognizer(r)
            recognizer = r
            onWatching?(true)
        }

        func detach() {
            if let r = recognizer { r.view?.removeGestureRecognizer(r); onWatching?(false) }
            recognizer = nil
        }
    }

    final class InputRecognizer: UIGestureRecognizer, UIGestureRecognizerDelegate {
        var onInput: (() -> Void)?

        override init(target: Any?, action: Selector?) {
            super.init(target: target, action: action)
            cancelsTouchesInView = false
            delaysTouchesBegan = false
            delaysTouchesEnded = false
            delegate = self
        }

        // super first, as UIGestureRecognizerSubclass.h requires of any override (UIKit keeps its own bookkeeping per
        // touch and press).
        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
            super.touchesBegan(touches, with: event)
            onInput?()
            state = .failed
        }

        override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent) {
            super.pressesBegan(presses, with: event)
            onInput?()
            state = .failed
        }

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }
}
