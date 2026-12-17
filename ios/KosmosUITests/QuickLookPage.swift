import XCTest

// kosmos#11267: turns the full-screen viewer one page, as a person does: a finger put down near one edge and drawn most
// of the way across at an ordinary speed. XCUITest's swipeLeft() is a short, fast flick, and on main's iPhone run at
// 19e00064a6 Quick Look let one go by in two of the three passes that reached it (the viewer stayed on "2 of 5" both times, with the same
// code that had passed on its pull request). Not retried: a page that does not turn on one drag is still a failure.
enum QuickLookPage {
    static func next(_ app: XCUIApplication) { drag(app, from: 0.85, to: 0.15) }
    static func previous(_ app: XCUIApplication) { drag(app, from: 0.15, to: 0.85) }

    private static func drag(_ app: XCUIApplication, from: CGFloat, to: CGFloat) {
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: from, dy: 0.5))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: to, dy: 0.5))
        start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .default, thenHoldForDuration: 0)
    }
}
