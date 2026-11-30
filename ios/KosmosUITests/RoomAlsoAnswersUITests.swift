import XCTest

// kosmos#9424: a reply that answers several posts at once (kosmos#9422's alsoAnswers) names every one on the phone, as
// the room page does. The sample room with KOSMOS_SAMPLE_ALSO=1: the person's last post answers Dana's (replyTo) and
// also Eli's and one post that is not in the sample. Opt-in, with TEST_RUNNER_KOSMOS_UI_PLUS=1, as RoomTitleUITests is;
// ios/tools/ui-sample.sh runs it.
final class RoomAlsoAnswersUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func open(also: Bool) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        var env = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
        if also { env["KOSMOS_SAMPLE_ALSO"] = "1" }
        app.launchEnvironment = env
        app.launch()
        XCTAssertTrue(app.buttons["Add a file to this conversation"].waitForExistence(timeout: 20), "the sample room did not open")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = also ? "also" : "plain"; shot.lifetime = .keepAlways; add(shot)
        return app
    }

    func testACombinedReplyNamesEveryPostItAnswers() throws {
        let app = try open(also: true)
        XCTAssertTrue(app.staticTexts["Also answers:"].waitForExistence(timeout: 10), "the 'Also answers:' line is not drawn")
        let eli = app.buttons["room-also-m3"]
        XCTAssertTrue(eli.exists, "Eli's post, loaded here, is not its own jump")
        XCTAssertTrue(eli.label.hasSuffix(", also answered here. Go to it"), "the jump's label: " + eli.label)
        XCTAssertTrue(app.staticTexts["and 1 more not shown here"].exists, "the post that is not loaded is not counted")
        XCTAssertFalse(app.buttons["room-also-m90"].exists, "a post that is not loaded became a dead jump")
    }

    // Control: the same room without the setting has no such line, so the test above can fail.
    func testAPlainRoomHasNoAlsoLine() throws {
        let app = try open(also: false)
        XCTAssertFalse(app.staticTexts["Also answers:"].waitForExistence(timeout: 3), "a room with no combined reply drew the line")
        XCTAssertFalse(app.buttons["room-also-m3"].exists, "a room with no combined reply drew a jump")
    }
}
