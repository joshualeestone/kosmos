import XCTest

// kosmos#9832: the Text size row in Settings, on a sample run (KOSMOS_SAMPLE_AGENTS=1, a Debug build). It checks what
// the code alone cannot: that the row is one stepper to accessibility with the right value, that a step really changes
// the size of the chat's own bubble in the preview, and that a sheet (the Retire sheet on the Kosmos+ account screen,
// presented separately from the root) follows the app's size and not only the phone's.
final class TextSizeUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(step: Int?, scroll: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": scroll]
        // The stored step, through the arguments domain (UserDefaults reads it before anything the app stored).
        app.launchArguments = ["-kosmos.textSizeStep", String(step ?? 1)]
        app.launch()
        return app
    }

    private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    // A stepper on iOS is driven by its two buttons (XCUIElement's increment() is macOS only): by name when the system
    // names them, else first is minus and second is plus. A missing button is a failure, never a skipped step.
    private func press(_ row: XCUIElement, up: Bool) {
        let named = row.buttons[up ? "Increment" : "Decrement"]
        let button = named.exists ? named : row.buttons.element(boundBy: up ? 1 : 0)
        XCTAssertTrue(button.exists, "the stepper has no \(up ? "Increment" : "Decrement") button (children: \(row.buttons.count))")
        button.tap()
    }

    func testTheRowIsOneStepperAndAStepGrowsThePreview() {
        let app = launch(step: 1, scroll: "text-size")
        defer { app.terminate() }
        let row = element(app, "settings-text-size-row")
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Text size row in Settings")
        XCTAssertEqual(row.value as? String, "100% (default)", "the row's value at the default")
        XCTAssertFalse(element(app, "settings-text-size-reset").exists, "Reset shows at the default")
        let preview = element(app, "settings-text-size-preview")
        XCTAssertTrue(preview.exists, "no preview")
        let before = preview.frame.height

        press(row, up: true)
        let grown = NSPredicate(format: "value == '112.5%'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: grown, evaluatedWith: row)], timeout: 5), .completed,
                       "one step up did not read 112.5% (it reads \(row.value as? String ?? "nothing"))")
        XCTAssertTrue(element(app, "settings-text-size-reset").waitForExistence(timeout: 5), "no Reset once off the default")
        let after = preview.frame.height
        print("TEXTSIZE preview-height default=\(before) up-one=\(after)")
        XCTAssertGreaterThan(after, before, "the preview's bubble did not grow with a step up")

        press(row, up: false); press(row, up: false)
        let shrunk = NSPredicate(format: "value == '87.5%'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: shrunk, evaluatedWith: row)], timeout: 5), .completed,
                       "two steps down did not read 87.5%")
        XCTAssertLessThan(preview.frame.height, before, "the preview's bubble did not shrink below the default")
    }

    // The sheet's sentence, measured at the default and at the largest step, in two launches.
    private func retireSentenceHeight(step: Int) -> CGFloat {
        let app = launch(step: step, scroll: "account")
        defer { app.terminate() }
        let row = app.buttons["settings-account"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Your Kosmos+ account row in Settings")
        for _ in 0..<6 where !row.isHittable { app.swipeUp() }
        row.tap()
        let retire = app.buttons["Retire studio"]
        XCTAssertTrue(retire.waitForExistence(timeout: 10), "no Retire on the account screen")
        for _ in 0..<6 where !retire.isHittable { app.swipeUp() }
        retire.tap()
        let words = app.staticTexts["Type K7QX to retire studio; it will stop answering and its name is free again after a day."]
        XCTAssertTrue(words.waitForExistence(timeout: 5), "the Retire sheet did not open")
        return words.frame.height
    }

    func testASheetFollowsTheAppSize() {
        let normal = retireSentenceHeight(step: 1)
        let large = retireSentenceHeight(step: 4)
        print("TEXTSIZE retire-sheet-sentence default=\(normal) largest-step=\(large)")
        XCTAssertGreaterThan(large, normal, "the Retire sheet's sentence is the same size at the largest step: sheets do not follow the app's size")
    }
}
