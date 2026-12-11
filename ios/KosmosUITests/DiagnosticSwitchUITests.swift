import XCTest

// kosmos#9833 (Josh 12-03 4:34 pm): diagnostic notes show only while "Show diagnostic messages" is on, and it is off unless
// the person turned it on. The note here is the closed-chat one (kosmos#8055), started by KOSMOS_SAMPLE_CLOSED_NOTE in a
// Debug build. Two tests give the stored value per launch as an argument. The Settings test turns the real switch, and forgets
// the stored value when it ends, so nothing is left behind even when it fails midway.
final class DiagnosticSwitchUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    // Review 8: the Settings test turns the real switch. If it failed midway the switch could stay on, and a later class that
    // closes a chat would meet a card. One launch that forgets the stored value puts the simulator back.
    // kosmos#9889 (Mac minutes): only that test, which registers it. The other two give the value as a launch argument, which
    // the app reads over its stored value for that launch only and never writes back (the switch in Settings is the one thing
    // that sets it, SettingsView's @AppStorage), so they leave nothing to forget; this relaunch ran after them too, two launches a run.
    private func forgetTheStoredSwitchAfterwards() {
        addTeardownBlock {
            let app = XCUIApplication()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_DIAG_UNSET": "1"]
            app.launch()
            _ = app.staticTexts["Cleo"].waitForExistence(timeout: 20)
            app.terminate()
        }
    }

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
        // kosmos#9889 (Mac minutes): a fast flick, which coasts, in place of a plain swipe. Each gesture costs about 3 s whatever it
        // covers (XCUITest waits for the list to rest; measured on a local iPhone 17e), and plain swipes took three or four here, twice a test. Going back up
        // a flick cannot overshoot: any scroll toward the top brings the full bar back (.onScrollDown), and past the top it bounces. (Going down to the switch keeps plain
        // swipes, which stop near it; a flick could carry the switch past the screen.) The loop still looks before each one.
        for _ in 0..<6 where !agents.exists { app.swipeDown(velocity: .fast) }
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
        forgetTheStoredSwitchAfterwards()   // before the first step, so a failure at any step still puts the simulator back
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
