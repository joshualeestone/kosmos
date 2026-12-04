import SwiftUI
import UIKit

/// kosmos#9873: keep the Text size row exactly where it was when its size changes, with no first move.
///
/// The list honours only top, centre and bottom in scrollTo (simulator runs 14 and 15), and a one-time shift of its scroll
/// view overshot, because the list moves the row again by itself over the next layout passes (run 16). So this watches the
/// row on every frame for a short while after a step and moves the list by whatever the row has moved, until the row has
/// been still for several frames in a row. It never fights the person: it stops the moment the list is touched.
enum TextSizeRowHold {
    /// The row's probe view now on screen (a cell can be rebuilt by a size change, so the newest one wins).
    static weak var probe: UIView?
    private static var link: CADisplayLink?
    private static var target: CGFloat = 0
    private static var frames = 0
    private static var stillFor = 0

    /// Frames with the row within half a point of its place before the hold ends, and the most frames it may run.
    static let stillFrames = 8
    static let maxFrames = 75

    /// Starts holding the row at `top` (its top in the list's visible space, as it was before the step). Returns false
    /// when there is nothing to hold with (no probe, or it is not in a scroll view), so the caller can fall back.
    @discardableResult
    static func start(top: CGFloat) -> Bool {
        guard top.isFinite, let p = probe, scrollView(of: p) != nil else { return false }
        target = top
        frames = 0
        stillFor = 0
        link?.invalidate()
        let l = CADisplayLink(target: Ticker.shared, selector: #selector(Ticker.tick))
        l.add(to: .main, forMode: .common)
        link = l
        return true
    }

    static func stop() { link?.invalidate(); link = nil }

    fileprivate static func tick() {
        frames += 1
        guard frames <= maxFrames, let p = probe, let sv = scrollView(of: p), p.window != nil else { stop(); return }
        // The person took the list: their scroll wins.
        if sv.isTracking || sv.isDragging || sv.isDecelerating { stop(); return }
        sv.layoutIfNeeded()
        let now = p.convert(p.bounds.origin, to: sv).y - sv.bounds.origin.y
        let off = now - target
        if abs(off) < 0.5 {
            stillFor += 1
            if stillFor >= stillFrames { stop() }
            return
        }
        stillFor = 0
        let lo = -sv.adjustedContentInset.top
        let hi = max(lo, sv.contentSize.height + sv.adjustedContentInset.bottom - sv.bounds.height)
        let y = min(max(sv.contentOffset.y + off, lo), hi)
        if y == sv.contentOffset.y { stillFor += 1; if stillFor >= stillFrames { stop() }; return }   // at an end: as close as it goes
        sv.setContentOffset(CGPoint(x: sv.contentOffset.x, y: y), animated: false)
    }

    static func scrollView(of v: UIView) -> UIScrollView? {
        var s = v.superview
        while let c = s { if let sv = c as? UIScrollView { return sv }; s = c.superview }
        return nil
    }

    private final class Ticker: NSObject {
        static let shared = Ticker()
        @objc func tick() { TextSizeRowHold.tick() }
    }
}

/// An empty view placed behind the Text size row, so the hold can find the row and its list.
struct TextSizeRowProbe: UIViewRepresentable {
    final class Probe: UIView {
        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window != nil { TextSizeRowHold.probe = self }
        }
    }
    func makeUIView(context: Context) -> Probe {
        let v = Probe()
        v.isUserInteractionEnabled = false
        v.isAccessibilityElement = false
        return v
    }
    func updateUIView(_ uiView: Probe, context: Context) {
        if uiView.window != nil { TextSizeRowHold.probe = uiView }
    }
}
