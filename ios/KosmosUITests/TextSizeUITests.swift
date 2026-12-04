import XCTest

// kosmos#9832: the Text size row in Settings, on a sample run (KOSMOS_SAMPLE_AGENTS=1, a Debug build). It checks what
// the code alone cannot: that the row is one stepper to accessibility with the right value, that a step really changes
// the size of the chat's own bubble in the preview, and that a sheet (the Retire sheet on the Kosmos+ account screen,
// presented separately from the root) follows the app's size and not only the phone's.
final class TextSizeUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(scroll: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": scroll]
        app.launch()
        return app
    }

    private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    // The row is one stepper to accessibility, with no child buttons a test can reach, so the test taps the real minus
    // (left end) and plus (right end) where a finger would. Its value is read from the stepper.
    private func press(_ row: XCUIElement, up: Bool, in app: XCUIApplication) {
        if !row.waitForExistence(timeout: 3) {
            print("TEXTSIZE-TREE the size row is gone before a tap:\n\(app.debugDescription)")
            XCTFail("the Text size row cannot be found after a size change"); return
        }
        row.coordinate(withNormalizedOffset: CGVector(dx: up ? 0.94 : 0.06, dy: 0.5)).tap()
    }

    // The step is stored on the simulator, so a test that changed it leaves it for the next launch: start at the default.
    private func resetIfNeeded(_ app: XCUIApplication) {
        let reset = element(app, "settings-text-size-reset")
        if reset.waitForExistence(timeout: 3) { reset.tap() }
    }

    // The row is held at the height it had (Mona Lisa 12-03): after a step settles, its top is within 2 points of before.
    private func heldAt(_ row: XCUIElement, _ top: CGFloat) -> Bool {
        let deadline = Date().addingTimeInterval(3)
        repeat {
            if row.exists, abs(row.frame.minY - top) <= 2 { return true }
            Thread.sleep(forTimeInterval: 0.2)
        } while Date() < deadline
        return false
    }

    private func waitValue(_ row: XCUIElement, _ value: String) -> Bool {
        XCTWaiter.wait(for: [expectation(for: NSPredicate(format: "value == %@", value), evaluatedWith: row)], timeout: 5) == .completed
    }

    func testTheRowIsOneStepperAndAStepGrowsThePreview() {
        let app = launch(scroll: "text-size")
        defer { app.terminate() }
        let row = element(app, "settings-text-size-row")
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Text size row in Settings")
        resetIfNeeded(app)
        XCTAssertTrue(waitValue(row, "100% (default)"), "the row's value at the default")
        XCTAssertFalse(element(app, "settings-text-size-reset").exists, "Reset shows at the default")
        let preview = element(app, "settings-text-size-preview")
        XCTAssertTrue(preview.exists, "no preview")
        let before = preview.frame.height
        let top = row.frame.minY

        press(row, up: true, in: app)
        if !waitValue(row, "112.5%") {
            print("TEXTSIZE-TREE after one tap on plus:\n\(app.debugDescription)")
            XCTFail("one tap on plus did not read 112.5% (the row \(row.exists ? "reads \(row.value as? String ?? "nothing")" : "is gone"))")
            return
        }
        XCTAssertTrue(element(app, "settings-text-size-reset").waitForExistence(timeout: 5), "no Reset once off the default")
        let after = preview.frame.height
        print("TEXTSIZE preview-height default=\(before) up-one=\(after)")
        XCTAssertGreaterThan(after, before, "the preview's bubble did not grow with a step up")
        XCTAssertTrue(heldAt(row, top), "the row moved on screen with a step up: \(top) before, \(row.exists ? "\(row.frame.minY)" : "gone") after")
        print("TEXTSIZE row-top before=\(top) after-up=\(row.frame.minY)")

        press(row, up: false, in: app); press(row, up: false, in: app)
        XCTAssertTrue(waitValue(row, "87.5%"), "two taps on minus did not read 87.5%")
        XCTAssertTrue(heldAt(row, top), "the row moved on screen with steps down: \(top) before, \(row.exists ? "\(row.frame.minY)" : "gone") after")
        XCTAssertLessThan(preview.frame.height, before, "the preview's bubble did not shrink below the default")
    }

    // The sheet's sentence, measured at the default and after taps on plus, in two launches. The size is set in Settings
    // the way a person sets it (a stored step given at launch arrives as text, which the app rightly ignores), and the
    // value is asserted before the sheet is measured, so an unchanged size cannot pass as "the sheet did not follow".
    private func retireSentenceHeight(taps: Int) -> (CGFloat, String) {
        let app = launch(scroll: "text-size")
        defer { app.terminate() }
        let size = element(app, "settings-text-size-row")
        XCTAssertTrue(size.waitForExistence(timeout: 20), "no Text size row in Settings")
        resetIfNeeded(app)
        for _ in 0..<taps { press(size, up: true, in: app); Thread.sleep(forTimeInterval: 0.4) }
        let value = size.value as? String ?? ""
        if taps > 0 { XCTAssertNotEqual(value, "100% (default)", "taps on plus did not change the size") }
        let row = app.buttons["settings-account"]
        for _ in 0..<8 where !row.isHittable { app.swipeUp() }
        for _ in 0..<14 where !row.isHittable { app.swipeDown() }
        XCTAssertTrue(row.isHittable, "no Your Kosmos+ account row in Settings")
        row.tap()
        let retire = app.buttons["Retire studio"]
        XCTAssertTrue(retire.waitForExistence(timeout: 10), "no Retire on the account screen")
        for _ in 0..<6 where !retire.isHittable { app.swipeUp() }
        retire.tap()
        let words = app.staticTexts["Type K7QX to retire studio; it will stop answering and its name is free again after a day."]
        XCTAssertTrue(words.waitForExistence(timeout: 5), "the Retire sheet did not open")
        return (words.frame.height, value)
    }

    func testASheetFollowsTheAppSize() {
        let (normal, _) = retireSentenceHeight(taps: 0)
        let (large, value) = retireSentenceHeight(taps: 3)
        print("TEXTSIZE retire-sheet-sentence default=\(normal) at-\(value)=\(large)")
        XCTAssertGreaterThan(large, normal, "the Retire sheet's sentence is the same size at \(value): sheets do not follow the app's size")
    }
}
