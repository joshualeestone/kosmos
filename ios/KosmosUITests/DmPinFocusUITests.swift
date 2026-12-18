import XCTest

/// kosmos#11146: after Unpin, a direct conversation's current-decision strip asks for VoiceOver's focus on its Undo, and
/// after Undo back on Unpin (ChatView.wantPinFocus). VoiceOver does not run on a simulator, so the app reports, on a hidden
/// element (KOSMOS_SAMPLE_DMPIN_FOCUS), each focus the strip set ("set undo"). These checks assert which value the app set
/// after each step. Which button each value is bound to is checked by LogicTests' source checks. Neither can show
/// VoiceOver moving, or whether the announcement posted just before is cut short: that needs a phone.
/// Each report is read as soon as the step it waits for appears, so a set that lands later is not seen.
final class DmPinFocusUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func open(_ extra: [String: String] = [:]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_DMPIN": "1",
                                 "KOSMOS_SAMPLE_DMPIN_FOCUS": "1"].merging(extra) { $1 }
        app.launch()
        return app
    }

    private func report(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "sample-dm-pin-focus").firstMatch
    }

    /// The report's label once `done` holds, or when `seconds` have passed, whichever is first.
    private func read(_ app: XCUIApplication, within seconds: TimeInterval, until done: (String) -> Bool) -> String {
        let r = report(app)
        let end = Date().addingTimeInterval(seconds)
        var label = r.exists ? r.label : "(no report)"
        while !done(label), Date() < end {
            Thread.sleep(forTimeInterval: 0.25)
            label = r.exists ? r.label : "(no report)"
        }
        return label
    }

    /// The steps in a report, oldest first.
    private func steps(_ label: String) -> [String] {
        let prefix = "sample dm pin focus "
        guard label.hasPrefix(prefix) else { return [] }
        return label.dropFirst(prefix.count).components(separatedBy: ", ")
    }

    func testUnpinAsksFocusForUndoAndUndoAsksItBackForUnpin() throws {
        let app = open()
        let unpin = app.buttons["Unpin the current decision"]
        XCTAssertTrue(unpin.waitForExistence(timeout: 30), "the current decision is not showing")
        XCTAssertTrue(report(app).waitForExistence(timeout: 5), "CONTROL: the focus report is not drawn")
        XCTAssertEqual(report(app).label, "sample dm pin focus nothing", "CONTROL: a focus was set before any Unpin")

        unpin.tap()
        let undo = app.buttons["Undo unpin the current decision"]
        XCTAssertTrue(undo.waitForExistence(timeout: 10), "Unpin offered no Undo")
        let afterUnpin = read(app, within: 5) { self.steps($0).contains("set undo") }
        print("UI-NOTE kosmos#11146 after Unpin: \(afterUnpin)")
        XCTAssertTrue(steps(afterUnpin).contains("set undo"), "after Unpin, no focus was set on Undo: \(afterUnpin)")
        let beforeUndo = report(app).label
        XCTAssertFalse(steps(beforeUndo).contains("set unpin"), "after Unpin, a focus was set on Unpin: \(beforeUndo)")

        undo.tap()
        XCTAssertTrue(unpin.waitForExistence(timeout: 10), "Undo did not put the decision back")
        let afterUndo = read(app, within: 5) { self.steps($0).contains("set unpin") }
        print("UI-NOTE kosmos#11146 after Undo: \(afterUndo)")
        // Only the steps after Undo's tap: the report keeps every step since launch.
        let sinceUndo = steps(afterUndo).dropFirst(steps(beforeUndo).count)
        XCTAssertTrue(sinceUndo.contains("set unpin"), "after Undo, no focus was set back on Unpin: \(afterUndo)")
        app.terminate()
    }

    // The control: with the focus request switched off (KOSMOS_SAMPLE_NOPINFOCUS), the same steps set no focus, so the
    // check above can see focus code that never runs.
    func testWithoutTheFocusRequestUnpinAndUndoSetNoFocus() throws {
        let app = open(["KOSMOS_SAMPLE_NOPINFOCUS": "1"])
        let unpin = app.buttons["Unpin the current decision"]
        XCTAssertTrue(unpin.waitForExistence(timeout: 30), "the current decision is not showing")
        XCTAssertTrue(report(app).waitForExistence(timeout: 5), "CONTROL: the focus report is not drawn")
        unpin.tap()
        let undo = app.buttons["Undo unpin the current decision"]
        XCTAssertTrue(undo.waitForExistence(timeout: 10), "Unpin offered no Undo")
        Thread.sleep(forTimeInterval: 1.5)
        undo.tap()
        XCTAssertTrue(unpin.waitForExistence(timeout: 10), "Undo did not put the decision back")
        Thread.sleep(forTimeInterval: 2)
        let label = report(app).label
        print("UI-NOTE kosmos#11146 control: \(label)")
        XCTAssertFalse(steps(label).contains { $0.hasPrefix("set ") }, "CONTROL: with the request off, a focus was still set: \(label)")
        app.terminate()
    }
}
