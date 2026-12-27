import XCTest

// kosmos#10857: Start's wake hello (no sender, automatic, exactly "hello") is drawn in an agent's chat as Kosmos's line in
// the board's words, not as a "hello" the person typed; a "hello" the person does type stays their own message; and a
// reply to the wake names Kosmos. Sample agents only (a Debug build): Dana's chat with KOSMOS_SAMPLE_WAKE=1, which adds
// three wakes (placed, unconfirmed, not reached), Dana's answer to the first and a typed "hello". Opt-in with
// TEST_RUNNER_KOSMOS_UI_PLUS=1, as the other sample-board UI tests are (ios/tools/ui-sample.sh runs them).
final class WakeHelloUITests: XCTestCase {
    static let placed = "Kosmos said hello to wake Dana."
    static let unconfirmed = "Kosmos said hello to wake Dana. It may not have reached them."
    static let notReached = "Kosmos tried to say hello to wake Dana, but it did not reach them. Dana is not running."

    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(wake: Bool) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        var env = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"]
        if wake { env["KOSMOS_SAMPLE_WAKE"] = "1" }
        app.launchEnvironment = env
        app.launch()
        UIKitListArm.assertDrawn(app)
        return app
    }

    // A message bubble is one element whose label is "<who>, <time>: <text>" (ChatBubble.spoken), the person's "You".
    static func helloFromYou(_ app: XCUIApplication) -> XCUIElementQuery {
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ AND label ENDSWITH %@", "You, ", ": hello"))
    }

    static func line(_ app: XCUIApplication, _ words: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label == %@", words)).firstMatch
    }

    // Scrolls up in slow swipes until the element is on the screen (the chat opens at its newest message).
    static func bringUp(_ app: XCUIApplication, _ e: XCUIElement) {
        untilDone(10, { e.exists && e.isHittable }) { app.swipeDown(velocity: .slow) }
    }

    func testTheWakeHelloIsKosmossLineNotTheirs() throws {
        let app = try launch(wake: true)
        // Newest first: the typed "hello" is the person's own bubble, and it is the only one.
        let typed = Self.helloFromYou(app)
        XCTAssertTrue(typed.firstMatch.waitForExistence(timeout: 30), "the hello the person typed is not their message")
        // Dana's answer to the placed wake names Kosmos in its header (heard first in its label).
        let answer = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Answers Kosmos: hello. Dana, ")).firstMatch
        Self.bringUp(app, answer)
        XCTAssertTrue(answer.exists, "the reply to the wake does not name Kosmos")
        XCTAssertFalse(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Answers You: hello")).firstMatch.exists,
                       "the reply to the wake names the person")
        // Each wake is Kosmos's line, in the board's words for how far it got.
        for words in [Self.notReached, Self.unconfirmed, Self.placed] {
            let l = Self.line(app, words)
            Self.bringUp(app, l)
            XCTAssertTrue(l.exists, "no Kosmos line \"\(words)\"")
        }
        // Scrolled up to the wakes, still one "hello" from the person: none of the three wakes, drawn around here, reads as theirs.
        XCTAssertEqual(Self.helloFromYou(app).count, 1, "a wake hello is drawn as the person's own message")
    }

    // The control: the same chat without the wakes has no Kosmos line and no hello from the person, so the queries above
    // match only what KOSMOS_SAMPLE_WAKE adds.
    func testWithoutTheWakesThereIsNoKosmosLine() throws {
        let app = try launch(wake: false)
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "What is left?")).firstMatch
            .waitForExistence(timeout: 30), "CONTROL: Dana's sample chat did not draw")
        for _ in 0..<4 { app.swipeDown(velocity: .slow) }
        XCTAssertFalse(Self.line(app, Self.placed).exists, "a Kosmos wake line with no wake in the chat")
        XCTAssertEqual(Self.helloFromYou(app).count, 0, "a hello from the person with none in the chat")
    }
}
