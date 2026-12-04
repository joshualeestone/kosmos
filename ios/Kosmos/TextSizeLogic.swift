import Foundation

/// kosmos#9832: the app's own text size control (Settings, "Text size"), on top of the phone's own setting.
/// SwiftUI-free on purpose, so the Settings logic suite compiles it for macOS. A size is its position on iOS's ladder of
/// twelve text sizes, smallest first: xSmall, small, medium, large (the phone's default), xLarge, xxLarge, xxxLarge,
/// then accessibility 1 to 5. TextSizeView maps a position to SwiftUI's DynamicTypeSize, in the same order.
enum TextSize {
    /// The five positions, as on the board: one smaller, the default, three larger. Each moves the phone's own size by
    /// this many places on the ladder. The smaller one moves two, because one place down (16 pt from 17) is too small a
    /// change to be worth a step.
    static let moves = [-2, 0, 1, 2, 3]
    /// The board's labels for the same five positions, so the words read the same everywhere. A label, not a measured
    /// ratio: the jump between places is not exactly 12.5%.
    static let labels = ["87.5%", "100%", "112.5%", "125%", "137.5%"]
    static let defaultStep = 1
    static let ladderCount = 12
    /// kosmos#8200: the chat's list can spin at the largest size (accessibility 5, place 11); place 10 and every smaller
    /// one ran cold in its measurements. The control never makes the size larger than place 10. A phone already set
    /// above it is left as the phone set it. Remove the cap once #8200 is fixed.
    static let largestAllowed = 10
    /// The key the chosen step is saved under, on this device only (UserDefaults).
    static let storeKey = "kosmos.textSizeStep"

    /// A stored step, read safely: anything that is not one of the five positions is the default.
    static func step(stored: Any?) -> Int {
        guard let n = stored as? Int, moves.indices.contains(n) else { return defaultStep }
        return n
    }

    /// The size to show, from the phone's own size and the chosen step.
    static func place(phone: Int, step: Int) -> Int {
        let p = min(max(phone, 0), ladderCount - 1)
        let s = moves.indices.contains(step) ? step : defaultStep
        let moved = min(max(p + moves[s], 0), ladderCount - 1)
        if moved <= p { return moved }                 // smaller, or the phone's own: never capped
        return max(p, min(moved, largestAllowed))      // larger: up to the cap, never below the phone's own
    }

    /// The step a tap moves to: the nearest step in that direction that shows a different size, or nil when none does.
    /// Review 1: a button that changes only the label is a dead tap, so it is off. Review 3: but it must not be off while a
    /// step further along would change the size (the phone's own size can move after a step was chosen), so a tap skips
    /// steps that the cap or the end of the ladder make equal.
    static func smallerStep(phone: Int, step: Int) -> Int? {
        let now = place(phone: phone, step: step)
        return stride(from: step - 1, through: 0, by: -1).first { place(phone: phone, step: $0) != now }
    }
    static func largerStep(phone: Int, step: Int) -> Int? {
        let now = place(phone: phone, step: step)
        return stride(from: step + 1, to: moves.count, by: 1).first { place(phone: phone, step: $0) != now }
    }
    static func canGoSmaller(phone: Int, step: Int) -> Bool { smallerStep(phone: phone, step: step) != nil }
    static func canGoLarger(phone: Int, step: Int) -> Bool { largerStep(phone: phone, step: step) != nil }
    static func showsReset(_ step: Int) -> Bool { step != defaultStep }

    /// Where the Settings list puts the size row back after a step (Mona Lisa, 12-03): at the height it had before the
    /// step, so nothing moves under the finger. A scroll anchor y of `a` lines the row's point at a of its height up with
    /// the list's point at a of its height, so a row whose top was `top` points down a list `viewport` high, `height`
    /// tall, holds its place at a = top / (viewport - height). nil when the row's place is unknown or not on screen, and
    /// the caller then uses the middle (Mona's fallback).
    /// Where the list puts the row back after a step (Mona Lisa and Splinter, 12-04, option (ii) on the card): the nearest
    /// of top, middle and bottom, because the list's scrollTo honours only those three (runs 14 and 15: a row held at 11%
    /// down landed in the middle, a 320-point jump). A row near the top moves a short way to the top once, then holds.
    enum HoldPlace: Equatable { case top, middle, bottom }
    /// A row partly past an edge counts as that end (run 17: a row the list had put at the bottom reaches a little past
    /// the measured height, and read as unknown it jumped 324 points to the middle on the next step).
    static func holdPlace(rowTop top: Double, rowHeight height: Double, viewport: Double) -> HoldPlace? {
        guard top.isFinite, height.isFinite, viewport.isFinite, height > 0, viewport > height else { return nil }
        if top < 0 { return .top }
        if top + height > viewport { return .bottom }
        guard let y = holdAnchorY(rowTop: top, rowHeight: height, viewport: viewport) else { return nil }
        return y < 0.25 ? .top : (y > 0.75 ? .bottom : .middle)
    }
    static func holdAnchorY(rowTop top: Double, rowHeight height: Double, viewport: Double) -> Double? {
        guard top.isFinite, height.isFinite, viewport.isFinite, height > 0, viewport > height else { return nil }
        guard top >= 0, top + height <= viewport else { return nil }
        return top / (viewport - height)
    }
}
