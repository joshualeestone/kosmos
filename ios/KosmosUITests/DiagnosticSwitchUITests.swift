import XCTest

// kosmos#9833 (Josh 12-03 4:34 pm): diagnostic notes show only while "Show diagnostic messages" is on, and it is off unless
// the person turned it on. The note here is the closed-chat one (kosmos#8055), started by KOSMOS_SAMPLE_CLOSED_NOTE in a
// Debug build. The stored value is given per launch as an argument, so neither arm leaves anything behind on the simulator.
final class DiagnosticSwitchUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(shown: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_CLOSED_NOTE": "1"]
        // A property-list boolean, so the stored value the app reads is a real Bool (review 1: the string "YES" may not be).
        app.launchArguments = ["-kosmos.showDiagnostics", shown ? "<true/>" : "<false/>"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Cleo"].waitForExistence(timeout: 20), "the agents list did not show")
        return app
    }

    private func note(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "chat-closed-note").firstMatch
    }

    func testOffShowsNoDiagnosticNote() {
        let app = launch(shown: false)
        Thread.sleep(forTimeInterval: 2)   // a note that was coming has had time to draw
        XCTAssertFalse(note(app).exists, "a diagnostic note showed with the switch off")
        let word = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "your chat with Cleo closed")).firstMatch
        XCTAssertFalse(word.exists, "the closed-chat sentence showed with the switch off")
    }

    // The control for the test above: the same launch with the switch on shows the note, so "off" hid something real.
    func testOnShowsTheNoteUnderItsWord() {
        let app = launch(shown: true)
        let n = note(app)
        XCTAssertTrue(n.waitForExistence(timeout: 10), "no diagnostic note with the switch on")
        XCTAssertTrue(n.label.contains("Diagnostic"), "the note does not carry the word Diagnostic: \(n.label)")
        XCTAssertTrue(n.label.contains("your chat with Cleo closed"), "the note does not say what closed: \(n.label)")
        app.buttons["chat-closed-note-dismiss"].tap()
        // Wait for it to go (review 3: a read mid-animation would fail a note that is leaving).
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: n)
        wait(for: [gone], timeout: 5)
    }
}
