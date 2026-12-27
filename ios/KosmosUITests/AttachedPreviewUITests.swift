import XCTest

// kosmos#7944 (Josh 11-04): tapping a picture waiting on the composer opens it large, with Remove as the only action.
// The sample chat (KOSMOS_SAMPLE_ATTACHED) has a PDF and a photo waiting. Opt-in, with TEST_RUNNER_KOSMOS_UI_PLUS=1, as
// the other composer tests are; screenshots kept for design review.
final class AttachedPreviewUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = name; s.lifetime = .keepAlways; add(s)
    }

    func testTapAWaitingPictureThenRemoveIt() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_ATTACHED": "1"]
        app.launch()
        let photo = "Photo 2026-10-24 at 18.30.05.jpg"
        let open = app.buttons.matching(identifier: "attached-preview-open").firstMatch
        XCTAssertTrue(open.waitForExistence(timeout: 20), "the waiting photo shows no picture to tap")
        // CONTROL: the PDF beside it is a plain chip (only the photo is tappable), and no sheet is open yet.
        XCTAssertEqual(app.buttons.matching(identifier: "attached-preview-open").count, 1, "more than the photo is tappable")
        XCTAssertFalse(app.buttons["attached-preview-remove"].exists, "the preview showed before a tap")
        shot(app, "composer-with-thumbnail")
        open.tap()
        let remove = app.buttons["attached-preview-remove"]
        XCTAssertTrue(remove.waitForExistence(timeout: 5), "the preview did not open")
        XCTAssertTrue(app.staticTexts[photo].exists, "the preview does not name the file")
        sleep(1)   // the sheet's slide up, for the screenshot only
        shot(app, "preview-open")
        remove.tap()
        let gone = NSPredicate(format: "exists == false")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: gone, evaluatedWith: remove)], timeout: 5), .completed, "the preview stayed after Remove")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: gone, evaluatedWith: open)], timeout: 5), .completed, "the photo is still waiting after Remove")
        XCTAssertTrue(app.buttons["Remove Catalogue pages 1-8.pdf"].exists, "CONTROL: Remove took the other file too")
        shot(app, "after-remove")
    }

    // kosmos#10470: a caption typed on a waiting picture is kept on that file. The sheet reads the file's caption each
    // time it opens, so closing and opening it again shows whether the typing reached the file. (The request that
    // carries it is covered by the logic tests, and the agent's note by server.attachment-marks-10471.test.js.)
    func testACaptionTypedOnAWaitingPictureIsKeptWithIt() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_ATTACHED": "1"]
        app.launch()
        let photo = "Photo 2026-10-24 at 18.30.05.jpg"
        let words = "Second proof page"
        let open = app.buttons.matching(identifier: "attached-preview-open").firstMatch
        XCTAssertTrue(open.waitForExistence(timeout: 20), "the waiting photo shows no picture to tap")
        open.tap()
        let field = app.textFields["attached-preview-caption"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the preview has no caption field")
        field.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard for the caption")
        // One key at a time (a fresh simulator once kept only the first letter of a full-speed typeText), then Return.
        typeKeyByKey(field, words)
        field.typeText("\n")
        XCTAssertEqual(field.value as? String, words, "the field does not hold the caption just typed")
        shot(app, "caption-typed")
        XCTAssertTrue(app.staticTexts[photo].exists, "the preview does not name the file")
        let gone = NSPredicate(format: "exists == false")
        var closed = false
        for _ in 0..<3 where !closed {
            app.swipeDown(velocity: .fast)
            closed = XCTWaiter.wait(for: [expectation(for: gone, evaluatedWith: field)], timeout: 5) == .completed
        }
        XCTAssertTrue(closed, "the preview did not close")
        XCTAssertTrue(open.waitForExistence(timeout: 5), "the photo left the composer when its preview closed")
        open.tap()
        let again = app.textFields["attached-preview-caption"]
        XCTAssertTrue(again.waitForExistence(timeout: 5), "the preview did not open again")
        XCTAssertEqual(again.value as? String, words, "the caption was not kept on the waiting picture")
        shot(app, "caption-kept")
    }

    /// Types `text` into `field` one key at a time, waiting up to 5 s after each for the field to read everything so far
    /// (ComposerSendUITests.typeSteadily's pattern, trailing whitespace left out of the comparison as there). Fails naming
    /// the key and what the field read instead.
    private func typeKeyByKey(_ field: XCUIElement, _ text: String) {
        var sofar = ""
        for ch in text {
            field.typeText(String(ch))
            sofar.append(ch)
            let want = sofar.trimmingCharacters(in: .whitespaces)
            let read = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                ((field.value as? String) ?? "").trimmingCharacters(in: .whitespaces) == want
            }, object: nil)
            if XCTWaiter().wait(for: [read], timeout: 5) != .completed {
                XCTFail("after typing \(String(ch).debugDescription) the field should read \(want.debugDescription); it reads \((field.value as? String).debugDescription)")
                return
            }
        }
    }
}
