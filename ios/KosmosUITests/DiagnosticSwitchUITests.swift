import XCTest

// kosmos#9833 (Josh 12-03 4:34 pm): diagnostic notes show only while "Show diagnostic messages" is on, and it is off unless
// the person turned it on. The note here is the closed-chat one (kosmos#8055), started by KOSMOS_SAMPLE_CLOSED_NOTE in a
// Debug build. Two tests give the stored value per launch as an argument and leave nothing behind. The third turns the real
// switch and ends with it off; if it fails midway the switch can stay on, which the next launch of it forgets and which
// no other class looks at.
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

    private func fired(_ app: XCUIApplication) -> XCUIElement { app.descendants(matching: .any)["sample-closed-fired"] }

    private func assertNoNote(_ app: XCUIApplication, _ when: String) {
        // The sample close really was reported (review 5), so "no note" is the switch and not a hook that never ran.
        XCTAssertTrue(fired(app).waitForExistence(timeout: 10), "the sample close was never reported \(when)")
        Thread.sleep(forTimeInterval: 1)   // a note that was coming has had time to draw
        XCTAssertFalse(note(app).exists, "a diagnostic note showed \(when)")
        let sentence = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "your chat with Cleo closed")).firstMatch
        XCTAssertFalse(sentence.exists, "the closed-chat sentence showed \(when)")
    }

    func testOffShowsNoDiagnosticNote() { assertNoNote(launch(shown: false), "with the switch off") }

    private func settingsSwitch(_ app: XCUIApplication) -> XCUIElement {
        app.tabBars.buttons["Settings"].tap()
        let sw = app.switches["settings-show-diagnostics"]
        let top = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Your name and picture come from")).firstMatch
        XCTAssertTrue(top.waitForExistence(timeout: 10) || sw.exists, "Settings did not draw")
        for _ in 0..<8 where !(sw.exists && sw.isHittable) { app.swipeUp() }
        XCTAssertTrue(sw.waitForExistence(timeout: 10) && sw.isHittable, "no Show diagnostic messages switch in Settings")
        return sw
    }

    // After the swipes up to the switch, iOS 26 collapses the tab bar to the selected tab alone, so Agents is not in it
    // (measured 11-08, NewChatListSwitchUITests). Swiping back down brings the full bar back.
    private func backToAgents(_ app: XCUIApplication) {
        let agents = app.tabBars.buttons["Agents"]
        for _ in 0..<6 where !agents.exists { app.swipeDown() }
        XCTAssertTrue(agents.waitForExistence(timeout: 5), "no Agents tab to go back to")
        agents.tap()
    }

    private func turn(_ sw: XCUIElement, on: Bool) {
        // The knob is at the row's trailing end; a tap on the row's middle lands on the label and may not flip it.
        if (sw.value as? String == "1") != on { sw.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap() }
        let turned = expectation(for: NSPredicate(format: "value == %@", on ? "1" : "0"), evaluatedWith: sw)
        XCTAssertEqual(XCTWaiter().wait(for: [turned], timeout: 5), .completed, "the switch did not turn \(on ? "on" : "off")")
    }

    // Review 5: a phone that never set the switch (no launch argument, the stored value forgotten at launch) shows no note
    // and its switch reads off; turned on in Settings, the next close shows, and still does after the app starts again;
    // turned off again, the next one does not.
    // KOSMOS_SAMPLE_CLOSED_NOTE=each reports a close every time the Agents tab appears. Leaves the switch off.
    func testNeverSetIsOffAndTheSettingsSwitchTurnsNotesOnAndOff() {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_CLOSED_NOTE": "each", "KOSMOS_SAMPLE_DIAG_UNSET": "1"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Cleo"].waitForExistence(timeout: 20), "the agents list did not show")
        assertNoNote(app, "on a phone that never set the switch")
        var sw = settingsSwitch(app)
        XCTAssertEqual(sw.value as? String, "0", "the switch is not off on a phone that never set it")
        turn(sw, on: true)
        backToAgents(app)
        XCTAssertTrue(note(app).waitForExistence(timeout: 10), "no diagnostic note after the switch was turned on in Settings")
        // Review 7: kept through quitting. The app starts again WITHOUT forgetting the stored value and with no launch
        // argument, and the next close still shows.
        app.terminate()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_CLOSED_NOTE": "each"]
        app.launch()
        XCTAssertTrue(app.staticTexts["Cleo"].waitForExistence(timeout: 20), "the agents list did not show after starting again")
        XCTAssertTrue(note(app).waitForExistence(timeout: 10), "the switch was not kept when the app started again: no note")
        sw = settingsSwitch(app)
        XCTAssertEqual(sw.value as? String, "1", "the switch does not read on after the app started again")
        turn(sw, on: false)
        backToAgents(app)
        assertNoNote(app, "after the switch was turned off again")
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
