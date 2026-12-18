import XCTest

/// kosmos#11146: after Unpin, a direct conversation's current-decision strip asks for VoiceOver's focus on its Undo, and
/// after Undo back on Unpin (ChatView.wantPinFocus). VoiceOver does not run on a simulator, so the app reports, on a hidden
/// element (KOSMOS_SAMPLE_DMPIN_FOCUS), each focus the strip set ("set undo") and each value its focus binding then held
/// ("now undo"). These checks assert only the "set" steps: which value the app set after each step. Which button each value
/// is bound to is checked by LogicTests' source checks, and the "now" lines are printed, not asserted. Neither can show
/// VoiceOver moving, or whether the announcement posted just before is cut short: that needs a phone.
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

    /// The steps in a report, in the order they happened.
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
        // The Undo goes after Board.dmPinUndoSeconds (8 s), so these waits stay short. The second is longer than a focus request
        // stands (Board.dmPinFocusWindow), so a late set on the wrong button is in the label read next.
        _ = read(app, within: 3) { self.steps($0).contains("set undo") }
        Thread.sleep(forTimeInterval: 1)
        let afterUnpin = report(app).label
        print("UI-NOTE kosmos#11146 after Unpin: \(afterUnpin)")
        XCTAssertTrue(steps(afterUnpin).contains("set undo"), "after Unpin, no focus was set on Undo: \(afterUnpin)")
        XCTAssertFalse(steps(afterUnpin).contains("set unpin"), "after Unpin, a focus was set on the Unpin that went: \(afterUnpin)")

        undo.tap()
        XCTAssertTrue(unpin.waitForExistence(timeout: 10), "Undo did not put the decision back")
        _ = read(app, within: 5) { self.steps($0).contains("set unpin") }
        Thread.sleep(forTimeInterval: 1)   // as after Unpin: a late set is in the label read next
        let afterUndo = report(app).label
        print("UI-NOTE kosmos#11146 after Undo: \(afterUndo)")
        let all = steps(afterUndo)
        guard let toUndo = all.firstIndex(of: "set undo"), let toUnpin = all.lastIndex(of: "set unpin") else {
            return XCTFail("after Undo, no focus was set back on Unpin: \(afterUndo)")
        }
        XCTAssertLessThan(toUndo, toUnpin, "the focus on Unpin came before the one on Undo: \(afterUndo)")
        XCTAssertEqual(all.filter { $0 == "set undo" }.count, steps(afterUnpin).filter { $0 == "set undo" }.count,
                       "after Undo, a focus was set again on the Undo that went: \(afterUndo)")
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
