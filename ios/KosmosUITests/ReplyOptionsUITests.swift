import XCTest

// kosmos#10699: answers an agent offers on its reply (kosmos reply --option) are drawn as buttons under that reply; a tap
// sends the answer's words as the person's own message (not as a reply to a message), and once the person has written
// after the reply its buttons are gone. Sample agents only (a Debug build): Dana's chat with KOSMOS_SAMPLE_OPTIONS=1.
// Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, as the other sample-board UI tests are (ios/tools/ui-sample.sh runs them).
final class ReplyOptionsUITests: XCTestCase {
    static let ask = "Shall I publish them on Friday, or wait for the photos?"
    static let first = "Publish on Friday"
    static let second = "Wait for the photos"

    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(options: Bool) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        var env = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"]
        if options { env["KOSMOS_SAMPLE_OPTIONS"] = "1" }
        app.launchEnvironment = env
        app.launch()
        UIKitListArm.assertDrawn(app)
        return app
    }

    // A message bubble is one element labelled "<who>, <time>: <text>" (ChatBubble.spoken), the person's "You"; a reply
    // to a message starts "Answers ..." instead.
    static func fromYou(_ app: XCUIApplication, _ words: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ AND label ENDSWITH %@", "You, ", ": " + words)).firstMatch
    }

    static func reply(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "Dana, ", ask)).firstMatch
    }

    func testATappedAnswerIsSentAndTheButtonsGo() throws {
        let app = try launch(options: true)
        XCTAssertTrue(Self.reply(app).waitForExistence(timeout: 30), "Dana's reply with answers is not in the chat")
        let a = app.buttons[Self.first], b = app.buttons[Self.second]
        XCTAssertTrue(a.waitForExistence(timeout: 10), "no \"\(Self.first)\" button under the reply")
        XCTAssertTrue(b.exists, "no \"\(Self.second)\" button under the reply")
        untilDone(10, { b.isHittable }) { usleep(250_000) }
        XCTAssertTrue(b.isHittable, "the \"\(Self.second)\" button is not on screen to tap")
        b.tap()
        // The answer is the person's own message ("You, ..."; a reply to Dana's would be labelled "Answers Dana: ...").
        let sent = Self.fromYou(app, Self.second)
        XCTAssertTrue(sent.waitForExistence(timeout: 15), "the tapped answer is not sent as the person's message")
        // The person has written after the reply, so its answers are drawn no more (the chat reads again after the send).
        untilDone(40, { !a.exists && !b.exists }) { usleep(250_000) }
        XCTAssertFalse(a.exists || b.exists, "the answers are still drawn after the person answered")
        XCTAssertTrue(Self.reply(app).exists, "Dana's reply is not drawn, so the answers' absence says nothing")
        XCTAssertFalse(Self.fromYou(app, Self.first).exists, "the answer not tapped was sent too")
    }

    // The control: the same chat without KOSMOS_SAMPLE_OPTIONS, where Dana's replies offer no answers and no button
    // with their words is drawn.
    func testWithoutAnswersNoButtons() throws {
        let app = try launch(options: false)
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "What is left?")).firstMatch
            .waitForExistence(timeout: 30), "CONTROL: Dana's sample chat did not draw")
        XCTAssertFalse(Self.reply(app).exists, "the reply with answers is drawn without KOSMOS_SAMPLE_OPTIONS")
        XCTAssertFalse(app.buttons[Self.first].exists, "an answer button with no answers offered")
        XCTAssertFalse(app.buttons[Self.second].exists, "an answer button with no answers offered")
    }
}
