import XCTest

// kosmos#9634 (Josh 12-01): the blank chat's banner sends its report to the person's own computer with one tap. Sample
// agents only (a Debug build): KOSMOS_SAMPLE_DIAG=1 shows the banner with a sample report, and the sample board, which
// has no computer, answers the send as a board would with KOSMOS_SAMPLE_DIAG_ANSWER=kept or refused. What the board does
// with it is server.chatdiags-9634.test.js's; when the check mark may show is ios/LogicTests' (Board.chatDiagResult, and
// the room suite's order check). Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, as the other sample-board UI tests are.
final class ChatDiagSendUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(answer: String) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_DIAG": "1",
                                 "KOSMOS_SAMPLE_DIAG_ANSWER": answer]
        UIKitListArm.set(app)   // kosmos#8221: runs on either list (TEST_RUNNER_KOSMOS_UIKITLIST)
        app.launch()
        UIKitListArm.assertDrawn(app)
        return app
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    // One tap: Sending, then a check mark and Sent, and no share sheet. The X still closes the banner.
    func testOneTapSendsAndShowsSent() throws {
        let app = try launch(answer: "kept")
        let send = app.buttons["chat-diag-send"]
        XCTAssertTrue(send.waitForExistence(timeout: 30), "no Send what happened on the banner")
        XCTAssertEqual(send.label, "Send what happened")
        XCTAssertFalse(app.buttons["Share what happened"].exists, "the old share button is still there")
        shot(app, "send what happened")
        send.tap()
        XCTAssertTrue(app.descendants(matching: .any)["chat-diag-sending"].waitForExistence(timeout: 5), "no Sending while the answer is awaited")
        XCTAssertFalse(app.descendants(matching: .any)["chat-diag-sent"].exists, "Sent showed before the computer answered")
        XCTAssertTrue(app.descendants(matching: .any)["chat-diag-sent"].waitForExistence(timeout: 10), "no Sent after the computer kept it")
        XCTAssertFalse(app.buttons["chat-diag-send"].exists, "Send is still offered after it was sent")
        shot(app, "sent")
        app.buttons["chat-diag-dismiss"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["chat-diag-sent"].waitForNonExistence(timeout: 5), "the X did not close the banner")
    }

    // Not kept: it says so, the report stays, and Try again and the share sheet are offered. No check mark.
    func testNotKeptSaysSoAndOffersShare() throws {
        let app = try launch(answer: "refused")
        let send = app.buttons["chat-diag-send"]
        XCTAssertTrue(send.waitForExistence(timeout: 30), "no Send what happened on the banner")
        send.tap()
        XCTAssertTrue(app.buttons["chat-diag-retry"].waitForExistence(timeout: 10), "no Try again after the computer did not keep it")
        XCTAssertTrue(app.buttons["chat-diag-share"].exists, "no Share instead after a failed send")
        XCTAssertFalse(app.descendants(matching: .any)["chat-diag-sent"].exists, "a check mark after a failed send")
        let said = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Could not send.")).firstMatch
        XCTAssertTrue(said.exists, "the banner does not say it could not send")
        shot(app, "not sent")
        // Try again sends again: Sending shows once more (the sample answers refused again, so it ends failed).
        app.buttons["chat-diag-retry"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["chat-diag-sending"].waitForExistence(timeout: 5), "Try again did not send again")
        XCTAssertTrue(app.buttons["chat-diag-retry"].waitForExistence(timeout: 10), "no Try again after the second refusal")
    }
}
