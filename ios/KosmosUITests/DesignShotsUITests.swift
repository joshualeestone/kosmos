import XCTest

// Design shots a person looks at, taken on CI's hosted Mac so no simulator has to run on a fleet Mac. Each screenshot is
// kept under a name that starts with "design-shot-"; ios/tools/export-design-shots.sh copies those out of the run's result
// and the ios workflow uploads them as the "design-shots" artifact of the "uikit list (sample board) 2/2" job.
// Sample board only: no account, no real messages. Each check asserts only that the screen it photographs is the one
// named, so a shot is never of the wrong screen; how the screen looks is the person's call, not this file's.
// Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, on the UIKit list (the list every phone draws for a chat since build 84).
final class DesignShotsUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = "design-shot-" + name; a.lifetime = .keepAlways; add(a)
    }

    private func gate() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        guard UIKitListArm.on else { throw XCTSkip("design shots are taken on the UIKit list, the one a phone draws; UIKit arm only") }
    }

    // kosmos#7348 (Josh's eye): the room kept under the newest message once a direct message has been sent and has settled,
    // with the keyboard up, in light and in dark.
    func testASentDirectMessage() throws {
        try gate()
        for dark in [false, true] {
            XCUIDevice.shared.appearance = dark ? .dark : .light
            let app = XCUIApplication()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"]
            UIKitListArm.set(app)
            app.launch()
            UIKitListArm.assertDrawn(app)
            let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
            XCTAssertTrue(box.waitForExistence(timeout: 30), "no message box")
            box.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
            box.typeText("Sounds good, thank you.")
            let send = app.buttons["composer-send"]
            XCTAssertTrue(send.waitForExistence(timeout: 5), "no send button")
            send.tap()
            let sent = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Sounds good, thank you.'")).firstMatch
            XCTAssertTrue(sent.waitForExistence(timeout: 15), "the sent message is not in the chat")
            // Settled: the pending bubble has gone (the Mac's own row has replaced it) and the box is empty again.
            let pending = app.descendants(matching: .any).matching(identifier: "pending-send").firstMatch
            let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: pending)
            XCTAssertEqual(XCTWaiter.wait(for: [gone], timeout: 30), .completed, "the send never settled, so this would be a shot of a pending message")
            XCTAssertTrue(app.buttons["Dictate a message"].waitForExistence(timeout: 5), "the box did not empty after the send")
            Thread.sleep(forTimeInterval: 1.0)   // any move the settle makes has finished
            keep(app, "7348-sent-dm-" + (dark ? "dark" : "light"))
            app.terminate()
        }
        XCUIDevice.shared.appearance = .light
    }

    // kosmos#8058 (Josh 11-05): a file in a chat while it loads shows the simple dots, not the big Kosmos loader.
    // KOSMOS_SAMPLE_FILESTATE=loading leaves the first file card as a tap would, so the wait can be photographed.
    func testAFileLoadingInAChat() throws {
        try gate()
        for dark in [false, true] {
            XCUIDevice.shared.appearance = dark ? .dark : .light
            let app = XCUIApplication()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "cleo", "KOSMOS_SAMPLE_FILESTATE": "loading"]
            UIKitListArm.set(app)
            app.launch()
            UIKitListArm.assertDrawn(app)
            let card = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Launch checklist.pdf' OR label BEGINSWITH 'Opening Launch checklist.pdf'")).firstMatch
            XCTAssertTrue(card.waitForExistence(timeout: 30), "the file's card is not in Cleo's chat, so this would be a shot of no file")
            Thread.sleep(forTimeInterval: 1.0)   // the dots have drawn
            keep(app, "8058-file-loading-" + (dark ? "dark" : "light"))
            app.terminate()
        }
        XCUIDevice.shared.appearance = .light
    }
}
