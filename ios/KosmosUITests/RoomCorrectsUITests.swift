import XCTest

// kosmos#11180: a post an agent corrected is marked on the phone, as the room page marks it (kosmos#11171). The sample
// room with KOSMOS_SAMPLE_CORRECTS=1: Eli's price post is replaced by a later one (both loaded, so both marks jump), and
// Cleo's kick-off corrects a post that is not in the sample. Opt-in, with TEST_RUNNER_KOSMOS_UI_PLUS=1, as
// RoomAlsoAnswersUITests is; ios/tools/ui-sample.sh runs it.
final class RoomCorrectsUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func open(corrects: Bool) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        var env = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
        if corrects { env["KOSMOS_SAMPLE_CORRECTS"] = "1" }
        app.launchEnvironment = env
        app.launch()
        XCTAssertTrue(app.buttons["Add a file to this conversation"].waitForExistence(timeout: 20), "the sample room did not open")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = corrects ? "corrects" : "plain"; shot.lifetime = .keepAlways; add(shot)
        return app
    }

    // The post bubble is one accessibility element (RoomView.swift, children: .combine), so each mark is found in its
    // label, the way VoiceOver reads it; each jump is an action on it, which XCUITest cannot list.
    private func post(_ app: XCUIElement, containing words: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    func testBothPostsOfACorrectionAreMarked() throws {
        let app = try open(corrects: true)
        let later = post(app, containing: "by about 12%, not 8%")
        XCTAssertTrue(later.waitForExistence(timeout: 10), "the later post is not in the room")
        XCTAssertTrue(later.label.contains("Competitor prices are in the shared sheet") && later.label.contains("the earlier message this corrects"),
                      "the later post does not name the post it corrects: " + later.label)
        let earlier = post(app, containing: "Replaced by a later message. Go to it")
        XCTAssertTrue(earlier.waitForExistence(timeout: 10), "the earlier post is not marked as replaced")
        XCTAssertTrue(earlier.label.contains("Two of them undercut us on the linen range by about 8%"), "the earlier post's own words are not kept: " + earlier.label)
        let away = post(app, containing: "Corrects an earlier message")
        XCTAssertTrue(away.waitForExistence(timeout: 10), "a correction of a post not loaded here is not said")
        XCTAssertTrue(away.label.contains("Kick-off: the catalogue goes to print"), "the words were said on the wrong post: " + away.label)
        // Design shots (ios/tools/export-design-shots.sh): the later post at the newest end, then the earlier ones above.
        keep(app, "design-shot-corrects-later")
        for _ in 0..<4 where !(earlier.isHittable && away.isHittable) { app.swipeDown() }
        XCTAssertTrue(earlier.isHittable && away.isHittable, "the earlier posts did not come into view for the shot")   // review 2
        keep(app, "design-shot-corrects-earlier")
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = name; shot.lifetime = .keepAlways; add(shot)
    }

    // Control: the same posts in a room without the setting are found by the same query, and carry no mark, so the test
    // above can fail only on the marks.
    func testAPlainRoomHasNoMarks() throws {
        let app = try open(corrects: false)
        let eli = post(app, containing: "Competitor prices are in the shared sheet")
        XCTAssertTrue(eli.waitForExistence(timeout: 10), "Eli's post is not in the room")
        XCTAssertFalse(eli.label.contains("Replaced by a later message"), "a plain post drew the replaced mark: " + eli.label)
        // Review 2: the mark's whole phrase, so a sample post that only uses the word cannot turn this red.
        XCTAssertFalse(post(app, containing: "Corrects an earlier message").exists || post(app, containing: "the earlier message this corrects").exists,
                       "a plain room drew a Corrects mark")
    }
}
