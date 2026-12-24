import XCTest

// kosmos#8958 slice A: an unsent draft (text Kosmos took out of the agent's input box) is drawn in the chat itself, with
// the board's "Put in the message box" and "Dismiss", and no longer opens the computer's board. Sample agents only (a
// Debug build): Dana's chat with KOSMOS_SAMPLE_DRAFT=1. Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, as the other
// sample-board UI tests are (ios/tools/ui-sample.sh runs them). Each runs once, in the
// simulator's own appearance: dark design shots come from `xcrun simctl ui <device> appearance dark` before the run
// (XCUIDevice.shared.appearance changes nothing on an iOS 27.0 simulator, TextSetupUITests).
final class UnsentDraftUITests: XCTestCase {
    private let words = "Also check the shipping weights before you publish"
    private let band = "This text sat unsent in its input box and kept messages from reaching it, so Kosmos took it out and saved it here. It was not sent."

    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch() throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_DRAFT": "1"]
        app.launch()
        UIKitListArm.assertDrawn(app)
        return app
    }

    // A predicate, not app.staticTexts[band]: XCUITest refuses a subscript identifier over 128 characters, and the band is
    // longer (CI run 45376693324: "Invalid query - string identifier ... exceeds maximum length of 128 characters").
    private func bandText(_ app: XCUIApplication) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label == %@", band)).firstMatch
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    // The row as the board draws it: the band, the words, both actions, and no link to the board.
    func testTheDraftIsDrawnInTheChat() throws {
        let app = try launch()
        XCTAssertTrue(bandText(app).waitForExistence(timeout: 30), "the draft's band is not in the chat")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch.exists,
                      "the draft's words are not shown")
        XCTAssertTrue(app.buttons["Put in the message box"].exists, "no Put in the message box")
        XCTAssertTrue(app.buttons["Dismiss"].exists, "no Dismiss")
        XCTAssertFalse(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "on your computer's board")).firstMatch.exists,
                       "the draft still offers the computer's board")
        shot(app, "unsent draft")
    }

    // Put in the message box: the words wait in the box, and the draft stays.
    func testPutInTheMessageBoxFillsTheBox() throws {
        let app = try launch()
        let put = app.buttons["Put in the message box"]
        XCTAssertTrue(put.waitForExistence(timeout: 30), "no Put in the message box")
        put.tap()
        let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 10), "no message box")
        let filled = NSPredicate(format: "value CONTAINS %@", words)
        expectation(for: filled, evaluatedWith: box)
        waitForExpectations(timeout: 10)
        // Waited for, and either part of the row will do: with the keyboard up the list may have moved the band away.
        XCTAssertTrue(app.buttons["Dismiss"].waitForExistence(timeout: 10) || bandText(app).exists,
                      "putting the words in the box took the draft away")
        shot(app, "draft put in the message box")
    }

    // Dismiss: the row goes, and a fresh read of the chat (closed and opened again, which reads before it draws) does
    // not bring it back, so the dismiss reached what the chat reads, not only what it was showing.
    func testDismissTakesTheDraftAway() throws {
        let app = try launch()
        let dismiss = app.buttons["Dismiss"]
        XCTAssertTrue(dismiss.waitForExistence(timeout: 30), "no Dismiss")
        // CONTROL: the band is on screen (hittable) before the tap, waited for so a chat still settling does not fail it.
        let band = bandText(app)
        let shown = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in band.exists && band.isHittable }, object: nil)
        XCTAssertEqual(XCTWaiter().wait(for: [shown], timeout: 10), .completed, "CONTROL: the draft's band is not on screen before the dismiss")
        dismiss.tap()
        // kosmos#11823: wait for the band to leave the screen, not only the tree. On a slow hosted runner the tree went on
        // finding the band for 10 s after the dismiss (#11795's run 51514399119; Mona Lisa's read of its recording: off the
        // screen within a second), so waiting on "exists" alone timed out. Not hittable also covers the band scrolled away or
        // covered, so this wait shows only that the row left the screen; the fresh read below is the check that the dismiss
        // stuck. isHittable is asked only after exists reads true; the band can still go between the two reads.
        let left = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in !band.exists || !band.isHittable }, object: nil)
        let result = XCTWaiter().wait(for: [left], timeout: 20)
        shot(app, "draft dismissed")   // before the check, so a red run still has the picture
        XCTAssertEqual(result, .completed, "the dismissed draft is still on the screen")
        let back = app.navigationBars.buttons.element(boundBy: 0)
        XCTAssertTrue(back.waitForExistence(timeout: 5), "no way back out of the chat")
        back.tap()
        let row = app.staticTexts["Dana"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Dana row on Agents")
        row.tap()
        let rest = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", ": Great. What is left?")).firstMatch
        XCTAssertTrue(rest.waitForExistence(timeout: 20), "Dana's chat did not draw again")
        XCTAssertFalse(bandText(app).exists, "the dismissed draft came back on a fresh read")
    }
}
