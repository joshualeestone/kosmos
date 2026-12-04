import XCTest

// kosmos#8055 (Angel's read, 12-04): the line a close soon after a return writes says whether the screen was touched just
// before it, so a press on back and the screen's own close no longer read the same (comment on #8055).
final class ChatCloseSeenUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }
    // kosmos#9833: the note is one combined element under the word "Diagnostic", so it is found by its identifier alone.
    private func note(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "chat-closed-note").firstMatch
    }

    private func openAndReturn(_ env: [String: String] = [:]) -> XCUIApplication {
        let app = XCUIApplication()
        // KOSMOS_SAMPLE_CLOSE_SOON: the close counts as soon after the return however slow the simulator is (train 1 review 1).
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "cleo", "KOSMOS_SAMPLE_CLOSE_SOON": "1"].merging(env) { $1 }
        // kosmos#9833: a diagnostic note shows only while "Show diagnostic messages" is on, and it is off until turned on.
        app.launchArguments = ["-kosmos.showDiagnostics", "<true/>"]
        app.launch()
        let composer = app.textFields.matching(NSPredicate(format: "placeholderValue == %@", "Message Cleo")).firstMatch
        XCTAssertTrue(composer.waitForExistence(timeout: 20), "the chat did not open")
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 3)
        app.activate()
        // With the screen's own close switched on the chat goes 1 s after the return, so it is not looked for here.
        if env["KOSMOS_SAMPLE_SCREENCLOSE"] != "1" {
            XCTAssertTrue(composer.waitForExistence(timeout: 10), "the chat was not there on the return")
        }
        return app
    }

    private func read(_ app: XCUIApplication, _ shot: String) -> String {
        let found = note(app).waitForExistence(timeout: 10)
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = shot; a.lifetime = .keepAlways; add(a)
        let text = found ? note(app).label : ""
        print("SEEN8055 \(shot): \(text)")
        return text
    }

    // A press on back right after the return: a touch, so the line names it.
    func testABackPressSoonAfterAReturnNamesTheTouch() {
        let app = openAndReturn()
        defer { app.terminate() }
        app.navigationBars.buttons.element(boundBy: 0).tap()
        let text = read(app, "seen-back")
        // Not the number: on a slow simulator the close can land a second after the touch began.
        XCTAssertTrue(text.contains("a touch began") && text.contains("so it may be a press on back"), "the line: \(text)")
        XCTAssertFalse(text.contains("probably not a press on back"), "the line says both: \(text)")
    }

    // The screen's own close (KOSMOS_SAMPLE_SCREENCLOSE: what the link's setter does, one second after the return): no touch.
    func testTheScreensOwnCloseSaysNoTouch() {
        let app = openAndReturn(["KOSMOS_SAMPLE_SCREENCLOSE": "1"])
        defer { app.terminate() }
        let text = read(app, "seen-screen")
        // The only touch this run was the press on Home before the return, if the window saw it at all: none, or over 3 s ago.
        XCTAssertTrue(text.contains("no touch was seen before it") || text.contains("so probably not a press on back"), "the line: \(text)")
        XCTAssertFalse(text.contains("may be a press on back"), "the line: \(text)")
        XCTAssertTrue(text.contains("after the app came back"), "not the return's close: \(text)")
    }
}
