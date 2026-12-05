import XCTest

// kosmos#7918: a question an agent holds until the person is back (kosmos report needs_you --held) reads held on the
// project's pill and on the Tasks row that waits on it. On the sample board with KOSMOS_SAMPLE_HELD=1 (BoardClient and
// ProjectsView, through the real parsers): the Spring catalogue's one need is Cleo's question, held. CONTROL: the same
// screens on the plain sample board, where Cleo's question is not held, never say held.
final class HeldQuestionUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = name; s.lifetime = .keepAlways; add(s)
    }

    private func launch(tab: String, held: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        var env = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": tab]
        if held { env["KOSMOS_SAMPLE_HELD"] = "1" }
        app.launchEnvironment = env
        app.launch()
        return app
    }

    private func any(_ app: XCUIApplication, containing words: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    // The project's row is there before its pill is read, so an absent word is a real absence.
    private func pill(held: Bool) -> (app: XCUIApplication, said: Bool) {
        let app = launch(tab: "projects", held: held)
        XCTAssertTrue(any(app, containing: "Spring catalogue").waitForExistence(timeout: 30), "the sample projects did not show")
        let word = any(app, containing: "Question held")
        return (app, held ? word.waitForExistence(timeout: 10) : word.exists)
    }

    func testAHeldQuestionReadsQuestionHeldOnTheProjectPill() {
        let (app, said) = pill(held: true)
        XCTAssertTrue(said, "the Spring catalogue's pill does not read Question held")
        shot(app, "projects-question-held")
        app.terminate()
        let control = pill(held: false)
        XCTAssertFalse(control.said, "CONTROL: the plain sample board says Question held")
        control.app.terminate()
    }

    func testAHeldQuestionReadsHeldOnTheTasksRow() {
        let app = launch(tab: "tasks", held: true)
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Choose the cover photo'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 30), "the sample tasks did not show")
        XCTAssertTrue(row.label.contains("Held until you are back."), "the cover-photo row does not say held: \(row.label)")
        shot(app, "tasks-held")
        app.terminate()
        let plain = launch(tab: "tasks", held: false)
        let again = plain.buttons.matching(NSPredicate(format: "label CONTAINS 'Choose the cover photo'")).firstMatch
        XCTAssertTrue(again.waitForExistence(timeout: 30), "the sample tasks did not show (control)")
        XCTAssertFalse(again.label.contains("Held until you are back."), "CONTROL: the plain sample board's row says held: \(again.label)")
        plain.terminate()
    }
}
