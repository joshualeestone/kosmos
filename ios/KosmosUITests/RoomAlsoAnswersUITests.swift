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

    // The post bubble is one accessibility element (RoomView.swift, children: .combine), so the line is found in its
    // label, the way VoiceOver reads it; each jump is an action on it, which XCUITest cannot list.
    private func post(_ app: XCUIApplication, containing words: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    func testACombinedReplyNamesEveryPostItAnswers() throws {
        let app = try open(also: true)
        let reply = post(app, containing: "9 to 12 when they land")
        XCTAssertTrue(reply.waitForExistence(timeout: 10), "the person's last post is not in the room")
        let label = reply.label
        XCTAssertTrue(label.contains("Also answers:"), "the 'Also answers:' line is not read: " + label)
        XCTAssertTrue(label.contains("Eli: Competitor prices") && label.contains(", also answered here"), "Eli's post is not named as also answered: " + label)
        XCTAssertTrue(label.contains("and 1 more not shown here"), "the post that is not loaded is not counted: " + label)
    }

    // Control: the same post in a room without the setting is found by the same query, and has no such line, so the
    // test above can fail only on the line.
    func testAPlainRoomHasNoAlsoLine() throws {
        let app = try open(also: false)
        let reply = post(app, containing: "9 to 12 when they land")
        XCTAssertTrue(reply.waitForExistence(timeout: 10), "the person's last post is not in the room")
        XCTAssertFalse(reply.label.contains("Also answers"), "a post that answers one post drew the line: " + reply.label)
    }
}
