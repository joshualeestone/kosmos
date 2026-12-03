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

    /// Review 1: a step that would show the same size is not offered. At the ends of the ladder, or against the #8200
    /// cap, more than one step can give the same size, and a button that changes only the label is a dead tap.
    static func canGoSmaller(phone: Int, step: Int) -> Bool {
        step > 0 && place(phone: phone, step: step - 1) != place(phone: phone, step: step)
    }
    static func canGoLarger(phone: Int, step: Int) -> Bool {
        step < moves.count - 1 && place(phone: phone, step: step + 1) != place(phone: phone, step: step)
    }
    static func showsReset(_ step: Int) -> Bool { step != defaultStep }
}
