import XCTest

/// kosmos#9644 step 2: the UIKit message list can be asked to go to one row and put it in the middle of what shows (a
/// reply's header and a search result will ask, once project rooms draw with this list). Nothing a person can reach asks
/// yet, so the sample chat asks through the list's own input, 6 s after it opens (KOSMOS_SAMPLE_GOTO, with
/// KOSMOS_SAMPLE_GOTO_MODE naming the row: see ChatView), and the list reports where it then is, after one more layout
/// pass (a list that would put the reader back at the end does it there). The UIKit list only.
///
/// What these do not show: that a real reply header or search result ends up centred (nothing passes the input yet), and
/// whether one move on estimated row places would already land right (KOSMOS_SAMPLE_GOTO_ONEPASS exists to measure that by
/// hand; no test here claims it).
final class GoToRowUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private struct Report { let found: Bool; let atEnd: Bool; let onScreen: Bool; let agrees: Bool; let pins: Int; let moved: Int; let off: Int?; let label: String }

    private func go(mode: String, largeText: Bool = false) throws -> Report {
        guard UIKitListArm.on else { throw XCTSkip("the go-to is the UIKit list's (the lazy list scrolls by its own proxy)") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "1",
                                 "KOSMOS_SAMPLE_GOTO": "6", "KOSMOS_SAMPLE_GOTO_MODE": mode]
        if largeText { app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"] }
        UIKitListArm.set(app)
        app.launch()
        UIKitListArm.assertDrawn(app)
        let marker = app.descendants(matching: .any).matching(identifier: "sample-a11y-scroll").firstMatch
        XCTAssertTrue(marker.waitForExistence(timeout: 25), "CONTROL: the list never reported its go-to")
        // "sample a11y scroll goto found <bool>, at end <bool>, on screen <bool>, agrees <bool>, pins <n>, moved <n>, off <n or none>, row ..."
        let label = marker.label
        let words = label.replacingOccurrences(of: ",", with: "").split(separator: " ").map(String.init)
        func after(_ key: String) -> String? { words.firstIndex(of: key).flatMap { $0 + 1 < words.count ? words[$0 + 1] : nil } }
        print("UI-NOTE kosmos#9644 step 2 \(mode)\(largeText ? ", large text" : ""): \(label)")
        guard words.contains("goto"), let found = after("found"), let agrees = after("agrees"), let pins = after("pins").flatMap(Int.init),
              let moved = after("moved").flatMap(Int.init), let off = after("off"),
              let at = words.firstIndex(of: "at"), at + 2 < words.count, words[at + 1] == "end",
              let on = words.firstIndex(of: "on"), on + 2 < words.count, words[on + 1] == "screen" else {
            throw NSError(domain: "GoToRowUITests", code: 1, userInfo: [NSLocalizedDescriptionKey: "unreadable report: \(label)"])
        }
        return Report(found: found == "true", atEnd: words[at + 2] == "true", onScreen: words[on + 2] == "true", agrees: agrees == "true",
                      pins: pins, moved: moved, off: Int(off), label: label)
    }

    // The 25th message from the end, above the screen when the chat opens at its newest: it ends in the middle of what
    // shows (within a point), the reader is no longer at the newest, and the next layout pass does not put them back.
    func testGoingToARowAboveTheScreenPutsItInTheMiddle() throws {
        let r = try go(mode: "above")
        XCTAssertTrue(r.found, "CONTROL: the row asked for is not in the list: \(r.label)")
        XCTAssertGreaterThan(r.moved, 40, "CONTROL: the list did not move up, so the row was not above the screen: \(r.label)")
        XCTAssertTrue(r.onScreen, "the row is not wholly on screen: \(r.label)")
        XCTAssertLessThanOrEqual(abs(r.off ?? 999), 1, "the row is not in the middle of what shows: \(r.label)")
        XCTAssertFalse(r.atEnd, "the reader is still held at the newest: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end after the go-to: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // The same at a large text size (Accessibility Large, set for the launch): rows are taller and their places before they
    // are drawn are further from the truth, so the row is measured again after it is drawn.
    func testGoingToARowAtALargeTextSizePutsItInTheMiddle() throws {
        let r = try go(mode: "above", largeText: true)
        XCTAssertTrue(r.found, "CONTROL: the row asked for is not in the list: \(r.label)")
        XCTAssertGreaterThan(r.moved, 40, "CONTROL: the list did not move up, so the row was not above the screen: \(r.label)")
        XCTAssertTrue(r.onScreen, "the row is not wholly on screen: \(r.label)")
        XCTAssertLessThanOrEqual(abs(r.off ?? 999), 1, "the row is not in the middle of what shows: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end after the go-to: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // The 3rd message from the end cannot reach the middle: the list goes to its end and no further, the row shows, and
    // the reader is at the newest.
    func testGoingToARowNearTheEndGoesToTheEnd() throws {
        let r = try go(mode: "near")
        XCTAssertTrue(r.found, "CONTROL: the row asked for is not in the list: \(r.label)")
        XCTAssertTrue(r.onScreen, "the row is not wholly on screen: \(r.label)")
        XCTAssertGreaterThan(r.off ?? 0, 1, "CONTROL: the row reached the middle, so this is not the near-the-end case: \(r.label)")
        XCTAssertTrue(r.atEnd, "the reader is not at the newest, though the list is at its end: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // An id no row has: nothing moves and the reader stays at the newest. Also the control for the others' "moved": this
    // report shows the check can read a list that did not move.
    func testGoingToARowThatIsNotThereMovesNothing() throws {
        let r = try go(mode: "missing")
        XCTAssertFalse(r.found, "CONTROL: a row was found for an id that no row has: \(r.label)")
        XCTAssertEqual(r.moved, 0, "the list moved for a row that is not there: \(r.label)")
        XCTAssertTrue(r.atEnd, "the reader left the newest for a row that is not there: \(r.label)")
    }
}
