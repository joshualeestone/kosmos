import XCTest

// kosmos#9644 slice 1: a project room's blank banner sends its report to the person's own computer with one tap, as a chat's
// does (ChatDiagSendUITests, #9634). Sample agents only (a Debug build): the springcatalogue room with
// KOSMOS_SAMPLE_ROOM_DIAG=1 shows the banner with a sample report, and KOSMOS_SAMPLE_DIAG_ANSWER=kept or refused answers the
// send as a board would. Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, as the other sample-board UI tests are.
final class RoomDiagSendUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(answer: String) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_ROOM_DIAG": "1", "KOSMOS_SAMPLE_DIAG_ANSWER": answer]
        app.launch()
        return app
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    // One tap: Sending, then a check mark and Sent. The X closes the banner.
    func testOneTapSendsAndShowsSent() throws {
        let app = try launch(answer: "kept")
        let send = app.buttons["room-diag-send"]
        XCTAssertTrue(send.waitForExistence(timeout: 30), "no Send what happened on the room's banner")
        XCTAssertEqual(send.label, "Send what happened")
        XCTAssertTrue(app.staticTexts["This room went blank and was rebuilt."].exists, "the room's banner words are not shown")
        shot(app, "room send what happened")
        send.tap()
        XCTAssertTrue(app.descendants(matching: .any)["room-diag-sending"].waitForExistence(timeout: 5), "no Sending while the answer is awaited")
        XCTAssertFalse(app.descendants(matching: .any)["room-diag-sent"].exists, "Sent showed before the computer answered")
        XCTAssertTrue(app.descendants(matching: .any)["room-diag-sent"].waitForExistence(timeout: 10), "no Sent after the computer kept it")
        shot(app, "room sent")
        app.buttons["room-diag-dismiss"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["room-diag-sent"].waitForNonExistence(timeout: 5), "the X did not close the banner")
    }

    // Not kept: it says so, the report stays, and Try again and the share sheet are offered. No check mark.
    func testNotKeptSaysSoAndOffersShare() throws {
        let app = try launch(answer: "refused")
        let send = app.buttons["room-diag-send"]
        XCTAssertTrue(send.waitForExistence(timeout: 30), "no Send what happened on the room's banner")
        send.tap()
        XCTAssertTrue(app.buttons["room-diag-retry"].waitForExistence(timeout: 10), "no Try again after the computer did not keep it")
        XCTAssertTrue(app.buttons["room-diag-share"].exists, "no Share instead after a failed send")
        XCTAssertFalse(app.descendants(matching: .any)["room-diag-sent"].exists, "a check mark after a failed send")
        shot(app, "room not sent")
    }
}
