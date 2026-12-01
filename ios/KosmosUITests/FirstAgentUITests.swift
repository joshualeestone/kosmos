import XCTest

// kosmos#8954: the empty Agents tab's Make an agent, both ways it goes, on the sample board (a Debug build). The sample
// board has no real computer, so KOSMOS_SAMPLE_FIRSTAGENT (NewAgentPicker.sampleFirstAgent) gives it no agents and a
// computer that answers the two reads the tap makes; the answers go through the real rule. native: a computer that is
// set up, so the tap opens the native New Agent and the board note never shows. board: one not set up yet, so the note
// shows and the tap goes to the board. Each arm asserts what the other must not show, so each is the other's control.
// A screenshot of every screen is attached.
final class FirstAgentUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func launch(_ which: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_FIRSTAGENT": which]
        app.launch()
        return app
    }

    private func shoot(_ app: XCUIApplication, _ name: String) {
        let keep = XCTAttachment(screenshot: app.screenshot()); keep.name = name; keep.lifetime = .keepAlways; add(keep)
    }

    private let note = "Opens on your computer's board"   // Board.opensOnBoard

    func testASetUpComputerOpensTheNativeNewAgent() {
        let app = launch("native")
        XCTAssertTrue(app.staticTexts["agents-empty"].waitForExistence(timeout: 20), "the empty Agents tab did not show")
        let button = app.buttons["agents-empty-setup"]
        XCTAssertTrue(button.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 2.0)   // past the sample's one-second read, so the note would have shown by now
        XCTAssertFalse(app.staticTexts[note].exists, "a set-up computer showed the board note")
        shoot(app, "firstagent-native-empty")
        button.tap()
        // The working dots, once drawn: shot straight after the tap catches the button mid-fade (run 1, 12-01).
        XCTAssertTrue(app.descendants(matching: .any)["Checking your computer"].waitForExistence(timeout: 2), "the button did not say it was reading")
        Thread.sleep(forTimeInterval: 0.3)
        shoot(app, "firstagent-native-reading")
        XCTAssertTrue(app.staticTexts["What would you like to create?"].waitForExistence(timeout: 10), "the native New Agent did not open")
        Thread.sleep(forTimeInterval: 0.5)
        shoot(app, "firstagent-native-newagent")
    }

    func testAComputerNotSetUpGoesToTheBoard() {
        let app = launch("board")
        XCTAssertTrue(app.staticTexts["agents-empty"].waitForExistence(timeout: 20), "the empty Agents tab did not show")
        XCTAssertTrue(app.staticTexts[note].waitForExistence(timeout: 5), "a computer not set up showed no board note")
        shoot(app, "firstagent-board-empty")
        app.buttons["agents-empty-setup"].tap()
        // Review 1: wait for the tap's own read to end (its working dots go), then watch for 3 s, so a late native sheet
        // on a slow simulator is still seen; a fixed sleep shorter than a loaded read could pass a wrong answer.
        let reading = app.descendants(matching: .any)["Checking your computer"]
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: reading)
        wait(for: [gone], timeout: 15)
        let title = app.staticTexts["What would you like to create?"]
        XCTAssertFalse(title.waitForExistence(timeout: 3), "a computer not set up opened the native New Agent")
        shoot(app, "firstagent-board-after-tap")
    }
}
