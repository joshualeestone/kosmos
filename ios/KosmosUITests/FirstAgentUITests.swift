import XCTest

// kosmos#8954: the empty Agents tab's Make an agent, both ways it goes, on the sample board (a Debug build). The sample
// board has no real computer, so KOSMOS_SAMPLE_FIRSTAGENT (NewAgentPicker.sampleFirstAgent) gives it no agents and a
// computer that answers the two reads the tap makes, after 4 s so the reading state can be seen between polls; the answers
// go through the real rule. native: a computer that is
// set up, so the tap opens the native New Agent and the board note never shows. board: one not set up yet, so the note
// shows and the tap goes to the board. Each arm asserts what the other must not show, so each is the other's control.
// A screenshot of every screen is attached.
final class FirstAgentUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func launch(_ which: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_FIRSTAGENT": which, "KOSMOS_SAMPLE_FIRSTAGENT_WAIT": "4"]
        app.launch()
        return app
    }

    private func shoot(_ app: XCUIApplication, _ name: String) {
        let keep = XCTAttachment(screenshot: app.screenshot()); keep.name = name; keep.lifetime = .keepAlways; add(keep)
    }

    private let note = "Opens on your computer's board"   // Board.opensOnBoard

    /// The empty state's button while the tap reads the computer: its working dots' label (AgentsView).
    private func reading(_ button: XCUIElement) -> () -> Bool { { button.exists && button.label == "Checking your computer" } }

    private func waitFor(_ check: @escaping () -> Bool, _ seconds: TimeInterval) -> Bool {
        let done = expectation(for: NSPredicate { _, _ in check() }, evaluatedWith: nil)
        return XCTWaiter().wait(for: [done], timeout: seconds) == .completed
    }

    func testASetUpComputerOpensTheNativeNewAgent() {
        let app = launch("native")
        XCTAssertTrue(app.staticTexts["agents-empty"].waitForExistence(timeout: 20), "the empty Agents tab did not show")
        let button = app.buttons["agents-empty-setup"]
        XCTAssertTrue(button.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 6.0)   // past the sample's four-second read, so the note would have shown by now
        XCTAssertFalse(app.staticTexts[note].exists, "a set-up computer showed the board note")
        shoot(app, "firstagent-native-empty")
        let before = (button: button.frame, title: app.staticTexts["agents-empty"].frame, enabled: button.isEnabled)
        button.tap()
        // The working dots, once drawn: shot straight after the tap catches the button mid-fade (run 1, 12-01). Read by
        // the button's LABEL: a query by name matches identifiers only, and the button keeps "agents-empty-setup" (run 2).
        XCTAssertTrue(waitFor(reading(button), 3), "the button did not say it was reading (its label: \(button.exists ? button.label : "gone"))")
        // Design review 12-01: while reading nothing moves, the button keeps its size and the words above keep their place.
        let during = (button: button.frame, title: app.staticTexts["agents-empty"].frame)
        XCTAssertEqual(during.button.width, before.button.width, accuracy: 1, "the reading button changed width")
        XCTAssertEqual(during.button.height, before.button.height, accuracy: 1, "the reading button changed height")
        XCTAssertEqual(during.title.minY, before.title.minY, accuracy: 1, "No agents yet moved while the computer was read")
        // Design review 12-01: VoiceOver must hear it cannot be pressed yet (not enabled), and the idle button must be live.
        XCTAssertFalse(button.isEnabled, "the reading button is spoken as live")
        XCTAssertTrue(before.enabled, "the idle button is spoken as not enabled")
        Thread.sleep(forTimeInterval: 0.3)
        shoot(app, "firstagent-native-reading")
        // Where the reading button is in that shot, in points, so its dots' contrast can be measured from the pixels.
        let f = button.frame
        let at = XCTAttachment(string: "reading-button \(f.minX) \(f.minY) \(f.width) \(f.height) of \(app.frame.width)")
        at.name = "firstagent-native-reading-frame"; at.lifetime = .keepAlways; add(at)
        XCTAssertTrue(app.staticTexts["What would you like to create?"].waitForExistence(timeout: 10), "the native New Agent did not open")
        Thread.sleep(forTimeInterval: 0.5)
        shoot(app, "firstagent-native-newagent")
    }

    func testAComputerNotSetUpGoesToTheBoard() {
        let app = launch("board")
        XCTAssertTrue(app.staticTexts["agents-empty"].waitForExistence(timeout: 20), "the empty Agents tab did not show")
        XCTAssertTrue(app.staticTexts[note].waitForExistence(timeout: 10), "a computer not set up showed no board note")
        shoot(app, "firstagent-board-empty")
        let button = app.buttons["agents-empty-setup"]
        button.tap()
        // Review 1: see the tap's own read start and end (the button's label), then watch for 3 s, so a late native sheet
        // on a slow simulator is still seen. Seeing it start first is what keeps the wait for its end from passing on an
        // element that was never there (run 2: a by-name query never matched, so "gone" was always true).
        XCTAssertTrue(waitFor(reading(button), 3), "the button did not say it was reading (its label: \(button.exists ? button.label : "gone"))")
        XCTAssertTrue(waitFor({ !self.reading(button)() }, 15), "the read never ended")
        let title = app.staticTexts["What would you like to create?"]
        XCTAssertFalse(title.waitForExistence(timeout: 3), "a computer not set up opened the native New Agent")
        shoot(app, "firstagent-board-after-tap")
    }
}
