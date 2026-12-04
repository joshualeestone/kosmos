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
    /// Where the row was at the tap, read from the probe itself, so the target and every later reading are in one space.
    private static var marked: CGFloat?
    /// The last correction and where the row was before it, to see that a correction moves the row at all.
    private static var lastShift: CGFloat = 0
    private static var lastTop: CGFloat?

    /// Called in the tap's own action, before the new size is laid out: remembers where the row is on screen.
    static func mark() {
        marked = probe.flatMap { p in scrollView(of: p).map { visibleTop(p, in: $0) } }
        #if DEBUG
        NSLog("HOLD9873 mark=%@ probe=%@ window=%d", String(describing: marked), String(describing: probe.map { ObjectIdentifier($0) }), probe?.window != nil ? 1 : 0)
        #endif
    }

    static func visibleTop(_ p: UIView, in sv: UIScrollView) -> CGFloat {
        p.convert(p.bounds.origin, to: sv).y - sv.bounds.origin.y
    }

    /// Frames with the row within half a point of its place before the hold ends, and the most frames it may run.
    static let stillFrames = 8
    static let maxFrames = 75

    /// Starts holding the row where mark() found it at the tap. Returns false
    /// when there is nothing to hold with (no probe, or it is not in a scroll view), so the caller can fall back.
    @discardableResult
    static func start() -> Bool {
        if ProcessInfo.processInfo.environment["HOLD9873_OFF"] == "1" { marked = nil; return false }   // DIAGNOSTIC, remove
        guard let top = marked, top.isFinite, let p = probe, scrollView(of: p) != nil else { marked = nil; return false }
        marked = nil
        target = top
        lastShift = 0
        lastTop = nil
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
        let now = visibleTop(p, in: sv)
        #if DEBUG
        NSLog("HOLD9873 f=%d now=%.1f target=%.1f off=%.1f inset=%.1f size=%.1f h=%.1f probes=%@ cell=%@", frames, now, target, sv.contentOffset.y, sv.adjustedContentInset.top, sv.contentSize.height, sv.bounds.height, String(describing: ObjectIdentifier(p)), String(describing: type(of: p.superview ?? p)))
        #endif
        // A correction that did not move the row by at least half of itself is moving something else (a probe left in an
        // old cell): stop rather than keep scrolling the list away.
        if let was = lastTop, abs(lastShift) >= 1, abs((was - now) - lastShift) > abs(lastShift) / 2 { stop(); return }
        let off = now - target
        if abs(off) < 0.5 {
            lastShift = 0; lastTop = nil
            stillFor += 1
            if stillFor >= stillFrames { stop() }
            return
        }
        stillFor = 0
        let lo = -sv.adjustedContentInset.top
        let hi = max(lo, sv.contentSize.height + sv.adjustedContentInset.bottom - sv.bounds.height)
        let y = min(max(sv.contentOffset.y + off, lo), hi)
        if y == sv.contentOffset.y { stillFor += 1; if stillFor >= stillFrames { stop() }; return }   // at an end: as close as it goes
        lastShift = y - sv.contentOffset.y
        lastTop = now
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
            #if DEBUG
            NSLog("HOLD9873 probe %@ window=%d", String(describing: ObjectIdentifier(self)), window != nil ? 1 : 0)
            #endif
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
