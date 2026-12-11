import XCTest

// kosmos#8053: the ring over a list with messages and none drawn. A simulator cannot blank on demand, so KOSMOS_SAMPLE_BLANKRING=<seconds>
// makes the list read as blank that long; the ring's timing and words are the real ones. A normal open has no switch and stays clean.
// kosmos#9864: the new chat list draws no ring, so on it the chat-only checks skip (see chatHasRing); rooms keep the ring.
final class BlankRingUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(_ hold: String?, room: Bool = false) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = room
            ? ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
            : ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"]
        if let hold { app.launchEnvironment["KOSMOS_SAMPLE_BLANKRING"] = hold }
        if !room { UIKitListArm.set(app) }   // kosmos#9864 review: the app draws the list chatHasRing assumes
        app.launch()
        return app
    }

    /* kosmos#9864: the ring is attached to the old (lazy) chat list and to a room's list (RoomView), never to the new
       (UIKit) chat list, which every phone draws since kosmos#9857. On the new list an agent's chat has no ring to show,
       so its two chat-only checks skip, naming why, and the give-up check runs in a room, the same modifier. */
    private var chatHasRing: Bool { !UIKitListArm.on }
    private func chatOnly() throws {
        if !chatHasRing { throw XCTSkip("the new chat list draws no blank ring (only the old list and rooms do; kosmos#9864)") }
    }

    private func gone(_ element: XCUIElement, timeout: TimeInterval) {
        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: element)
        waitForExpectations(timeout: timeout)
    }

    func testANormalOpenNeverShowsIt() throws {
        try chatOnly()
        let app = try launch(nil)
        let newest = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Pages 9 to 12 need the new photos'")).firstMatch
        XCTAssertTrue(newest.waitForExistence(timeout: 20), "CONTROL: the chat did not open")
        Thread.sleep(forTimeInterval: 2)
        XCTAssertFalse(app.descendants(matching: .any)["blank-ring-was-shown"].exists, "a ring during a normal open")
    }

    func testANormalRoomOpenNeverShowsIt() throws {
        let app = try launch(nil, room: true)
        XCTAssertTrue(app.descendants(matching: .any)["room-title"].waitForExistence(timeout: 20), "CONTROL: the room did not open")
        Thread.sleep(forTimeInterval: 3)
        XCTAssertFalse(app.descendants(matching: .any)["blank-ring-was-shown"].exists, "a ring during a normal room open")
    }

    func testTheRingComesAndGoes() throws {
        // kosmos#7609: held as long as it can be before the ring gives up (Board.blankRingGivesUp is 10 s): CI's first look
        // once came after a 6 s ring had gone.
        try chatOnly()
        let app = try launch("9")
        let ring = app.descendants(matching: .any)["blank-ring"]
        XCTAssertTrue(ring.waitForExistence(timeout: 20), "no ring")
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = "ring"; a.lifetime = .keepAlways; add(a)
        gone(ring, timeout: 15)
        XCTAssertTrue(app.descendants(matching: .any)["blank-ring-was-shown"].exists, "CONTROL: the marker this file's first check reads")
    }

    func testTheRingComesAndGoesInARoom() throws {
        let app = try launch("9", room: true)   // as testTheRingComesAndGoes
        let ring = app.descendants(matching: .any)["blank-ring"]
        XCTAssertTrue(ring.waitForExistence(timeout: 20), "no ring in a room")
        gone(ring, timeout: 15)
        // kosmos#9864: the control testANormalRoomOpenNeverShowsIt reads, now that the chat's own may skip.
        XCTAssertTrue(app.descendants(matching: .any)["blank-ring-was-shown"].exists, "CONTROL: the marker the room's normal-open check reads")
    }

    func testItGivesUpAndTryAgainStartsOver() throws {
        let app = try launch("600", room: !chatHasRing)   // kosmos#9864: in a room when the chat list has no ring
        let again = app.buttons["Try again"]
        XCTAssertTrue(again.waitForExistence(timeout: 30), "it did not stop")
        XCTAssertFalse(app.descendants(matching: .any)["blank-ring"].exists, "still spinning")
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = "failed"; a.lifetime = .keepAlways; add(a)
        again.tap()
        XCTAssertTrue(app.descendants(matching: .any)["blank-ring"].waitForExistence(timeout: 10), "Try again did nothing")
    }
}
