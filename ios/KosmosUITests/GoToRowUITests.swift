import XCTest

/// kosmos#9644 step 2: the UIKit message list can be asked to go to one row and put it in the middle of what shows (a
/// reply's header and a search result). A project room's reply header asks since kosmos#9983; this check runs in a chat,
/// where nothing a person can reach asks, so the sample chat asks through the list's own input, 6 s after it opens (KOSMOS_SAMPLE_GOTO, with
/// KOSMOS_SAMPLE_GOTO_MODE naming the row: see ChatView), and the list reports where it then is, after one more layout
/// pass (a list that would put the reader back at the end does it there). The UIKit list only.
///
/// What these do not show: that a real reply header or search result ends up centred (a room's reply header asks since kosmos#9983; no check here
/// taps one); a
/// go-to during an animated scroll; and VoiceOver's focus after one.
final class GoToRowUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private struct Report {
        let found: Bool; let atEnd: Bool; let onScreen: Bool; let agrees: Bool; let pins: Int; let moved: Int; let off: Int?
        let rowTop: Int?; let rowBottom: Int?; let showsTop: Int?; let showsBottom: Int?; let label: String
        var rowHeight: Int? { if let a = rowTop, let b = rowBottom { return b - a }; return nil }
        var showsHeight: Int? { if let a = showsTop, let b = showsBottom { return b - a }; return nil }
        // In the middle of what shows (within a point); or, for a row taller than what shows, starting at its top: within
        // the list's own padding (12 pt) of the top of what shows, as the list rests.
        var placed: Bool {
            if let h = rowHeight, let s = showsHeight, h >= s, let t = rowTop, let st = showsTop { return t - st >= -1 && t - st <= 13 }
            return abs(off ?? 999) <= 1
        }
    }

    private func go(mode: String, largeText: Bool = false, passes: Int? = nil) throws -> Report {
        guard UIKitListArm.on else { throw XCTSkip("the go-to is the UIKit list's (the lazy list scrolls by its own proxy)") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "1",
                                 "KOSMOS_SAMPLE_GOTO": "6", "KOSMOS_SAMPLE_GOTO_MODE": mode]
        if let passes { app.launchEnvironment["KOSMOS_SAMPLE_GOTO_PASSES"] = String(passes) }
        if largeText { app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"] }
        UIKitListArm.set(app)
        app.launch()
        UIKitListArm.assertDrawn(app)
        let marker = app.descendants(matching: .any).matching(identifier: "sample-a11y-scroll").firstMatch
        XCTAssertTrue(marker.waitForExistence(timeout: 25), "CONTROL: the list never reported its go-to")
        // "sample a11y scroll goto found <bool>, at end <bool>, on screen <bool>, agrees <bool>, pins <n>, moved <n>, off <n or none>, row <a> to <b>, shows <c> to <d>"
        let label = marker.label
        let words = label.replacingOccurrences(of: ",", with: "").split(separator: " ").map(String.init)
        func after(_ key: String, _ skip: Int = 1) -> String? { words.firstIndex(of: key).flatMap { $0 + skip < words.count ? words[$0 + skip] : nil } }
        print("UI-NOTE kosmos#9644 step 2 \(mode)\(largeText ? ", large text" : "")\(passes.map { ", passes \($0)" } ?? ""): \(label)")
        guard words.contains("goto"), let found = after("found"), let agrees = after("agrees"), let pins = after("pins").flatMap(Int.init),
              let moved = after("moved").flatMap(Int.init), let off = after("off"),
              let at = words.firstIndex(of: "at"), at + 2 < words.count, words[at + 1] == "end",
              let on = words.firstIndex(of: "on"), on + 2 < words.count, words[on + 1] == "screen" else {
            throw NSError(domain: "GoToRowUITests", code: 1, userInfo: [NSLocalizedDescriptionKey: "unreadable report: \(label)"])
        }
        return Report(found: found == "true", atEnd: words[at + 2] == "true", onScreen: words[on + 2] == "true", agrees: agrees == "true",
                      pins: pins, moved: moved, off: Int(off),
                      rowTop: after("row").flatMap(Int.init), rowBottom: after("row", 3).flatMap(Int.init),
                      showsTop: after("shows").flatMap(Int.init), showsBottom: after("shows", 3).flatMap(Int.init), label: label)
    }

    // The control for the checks below: a go-to that is made and moves nothing (KOSMOS_SAMPLE_GOTO_PASSES=0). The row
    // stays above the screen with the reader at the newest, so "moved", "on screen" and "off" can each read a row left
    // where it was. If this reads the row on screen, the checks beside it cannot see a go-to that does nothing.
    func testWithNoMoveTheRowAboveStaysOffTheScreen() throws {
        let r = try go(mode: "above", passes: 0)
        XCTAssertTrue(r.found, "CONTROL: the row asked for is not in the list: \(r.label)")
        XCTAssertEqual(r.moved, 0, "CONTROL: the list moved though the go-to was told to move nothing: \(r.label)")
        XCTAssertFalse(r.onScreen, "CONTROL: the row was on screen without a move, so the other checks prove nothing: \(r.label)")
        XCTAssertGreaterThan(abs(r.off ?? 0), 40, "CONTROL: the row was near the middle without a move: \(r.label)")
        XCTAssertTrue(r.atEnd, "CONTROL: the reader left the newest without a move: \(r.label)")
    }

    // The control for measuring again (Angel's correction of 12-01): ONE move, on the places the rows have before they are
    // drawn (KOSMOS_SAMPLE_GOTO_PASSES=1). Measured 12-04 on the iPhone 17e simulator, iOS 27: the row lands 86 pt from the
    // middle at the usual text size, and 375 pt from it (off screen) at Accessibility Large. So a go-to that scrolled once
    // to an estimated place would be seen by the two checks below, and this one says they can see it. If a later iOS
    // lays rows out exactly before drawing them, this fails and the loop can go.
    func testWithOneMoveOnEstimatedPlacesTheRowMissesTheMiddle() throws {
        let r = try go(mode: "above", passes: 1)
        XCTAssertTrue(r.found, "CONTROL: the row asked for is not in the list: \(r.label)")
        XCTAssertGreaterThan(r.moved, 40, "CONTROL: the list did not move at all with one move allowed: \(r.label)")
        XCTAssertGreaterThan(abs(r.off ?? 0), 10, "CONTROL: one move on estimated places already put the row in the middle, so measuring again is not shown to matter: \(r.label)")
    }

    // The 25th message from the end, above the screen when the chat opens at its newest: it ends in the middle of what
    // shows (within a point), the reader is no longer at the newest, and the next layout pass does not put them back.
    func testGoingToARowAboveTheScreenPutsItInTheMiddle() throws {
        let r = try go(mode: "above")
        XCTAssertTrue(r.found, "CONTROL: the row asked for is not in the list: \(r.label)")
        XCTAssertGreaterThan(r.moved, 40, "the list did not move up to the row: \(r.label)")
        XCTAssertTrue(r.onScreen, "the row is not wholly on screen: \(r.label)")
        XCTAssertLessThanOrEqual(abs(r.off ?? 999), 1, "the row is not in the middle of what shows: \(r.label)")
        XCTAssertFalse(r.atEnd, "the reader is still held at the newest: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end after the go-to: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // The same at a large text size (Accessibility Large, set for the launch): rows are taller and their places before they
    // are drawn are further from the truth, so the row is measured again after it is drawn. Two launches: the first at the
    // usual size gives the row's height to compare with, so a launch argument that never reached the rows fails here and
    // is not read as a pass. A row grown taller than what shows starts at its top (Report.placed).
    func testGoingToARowAtALargeTextSizePutsItInTheMiddle() throws {
        let usual = try go(mode: "above")
        let r = try go(mode: "above", largeText: true)
        XCTAssertTrue(r.found, "CONTROL: the row asked for is not in the list: \(r.label)")
        guard let h0 = usual.rowHeight, let h1 = r.rowHeight else { return XCTFail("CONTROL: a report gave no row height: \(usual.label) / \(r.label)") }
        XCTAssertGreaterThan(h1, h0, "CONTROL: the row is no taller at the large size (\(h0) then \(h1)), so large text did not reach it: \(r.label)")
        XCTAssertGreaterThan(r.moved, 40, "the list did not move up to the row: \(r.label)")
        XCTAssertTrue(r.placed, "the row is neither in the middle of what shows nor, being taller than it, at its top: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end after the go-to: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // From up the chat (a first go-to to the 25th message from the end, not reported), the 3rd message from the end
    // cannot reach the middle: the list comes down to its end and no further, the row shows, and the reader is at the
    // newest again, so new messages are followed.
    func testGoingToARowNearTheEndGoesToTheEnd() throws {
        let r = try go(mode: "near")
        XCTAssertTrue(r.found, "CONTROL: the row asked for is not in the list: \(r.label)")
        XCTAssertLessThan(r.moved, -40, "the list did not come down from the first row it went to: \(r.label)")
        XCTAssertTrue(r.onScreen, "the row is not wholly on screen: \(r.label)")
        XCTAssertGreaterThan(r.off ?? 0, 1, "CONTROL: the row reached the middle, so this is not the near-the-end case: \(r.label)")
        XCTAssertTrue(r.atEnd, "the reader is not at the newest, though the list is at its end: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // An id no row has: nothing moves and the reader stays at the newest. Not a control: it would also pass with no go-to
    // at all, and leans on the tests above to show that a go-to moves the list.
    func testGoingToARowThatIsNotThereMovesNothing() throws {
        let r = try go(mode: "missing")
        XCTAssertFalse(r.found, "CONTROL: a row was found for an id that no row has: \(r.label)")
        XCTAssertEqual(r.moved, 0, "the list moved for a row that is not there: \(r.label)")
        XCTAssertTrue(r.atEnd, "the reader left the newest for a row that is not there: \(r.label)")
    }
}
