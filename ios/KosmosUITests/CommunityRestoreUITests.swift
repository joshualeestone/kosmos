import XCTest

// kosmos#10514: a board restored from a backup without its Kosmos+ community sign-in holds community sending until the
// person presses Start again on the computer's board. The phone's Automation screen says so in the Community box's
// footer: the board's own sentence, then where Start again is. The words are the logic suite's (ios/LogicTests/automation);
// this checks that a person sees them on the screen, at the foot of the Community box. The sample answers as a held board
// only with KOSMOS_SAMPLE_RESTORE=1 (a Debug build), so the control (a sample without it) must show neither line.
// Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, as the other sample-board UI tests are (ios/tools/ui-sample.sh runs it).
final class CommunityRestoreUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private let sentence = "This Kosmos came back from a backup without its community sign-in"
    private let whereLine = "Start again is in Settings > Automation, under Community, on your computer\u{2019}s board."

    func testAHeldBoardSaysSoUnderCommunity() throws {
        let app = try openAutomation(held: true)
        defer { app.terminate() }
        let any = app.descendants(matching: .any)
        let said = any.matching(NSPredicate(format: "label BEGINSWITH %@", sentence)).firstMatch
        let pointer = any.matching(NSPredicate(format: "label == %@", whereLine)).firstMatch
        let (fold, language) = footOfCommunity(app)
        XCTAssertTrue(said.exists, "a held board's sentence is not at the foot of the Community box")
        XCTAssertTrue(pointer.exists, "the line saying where Start again is is missing")
        // Between the Community box's last row and the next box (Language), in that order.
        XCTAssertGreaterThanOrEqual(said.frame.minY, fold.frame.maxY - 1, "the sentence is above the Community box's last row")
        XCTAssertGreaterThanOrEqual(pointer.frame.minY, said.frame.maxY - 1, "where Start again is comes before the sentence")
        XCTAssertLessThanOrEqual(pointer.frame.maxY, language.frame.minY + 1, "the lines are not above the Language box")
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = "community held after a restore"; a.lifetime = .keepAlways; add(a)
    }

    // The control: the same place on a board that holds nothing (the Community box's last row and the Language box both
    // on screen, so the footer between them is drawn) shows neither line.
    func testABoardThatHoldsNothingSaysNothing() throws {
        let app = try openAutomation(held: false)
        defer { app.terminate() }
        _ = footOfCommunity(app)
        let any = app.descendants(matching: .any)
        XCTAssertFalse(any.matching(NSPredicate(format: "label BEGINSWITH %@", sentence)).firstMatch.exists, "a board holding nothing shows the restore sentence")
        XCTAssertFalse(any.matching(NSPredicate(format: "label == %@", whereLine)).firstMatch.exists, "a board holding nothing says where Start again is")
    }

    private func openAutomation(held: Bool) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        var env = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "account"]
        if held { env["KOSMOS_SAMPLE_RESTORE"] = "1" }
        app.launchEnvironment = env
        app.launch()
        let row = app.buttons["settings-automation"]
        untilDone(10, { row.exists && row.isHittable }) { app.swipeUp() }
        XCTAssertTrue(row.exists && row.isHittable, "no Automation row in Settings")
        row.tap()
        XCTAssertTrue(app.navigationBars["Automation"].waitForExistence(timeout: 10), "the native Automation screen did not open")
        XCTAssertTrue(app.switches["automation-autoSave-on"].waitForExistence(timeout: 10), "the Automation screen did not draw")
        // Community reads ON in both samples (read here, near its switch: the List drops rows scrolled far off).
        let community = app.switches["automation-community-on"]
        untilDone(12, { community.exists && community.isHittable }) { app.swipeUp() }
        XCTAssertTrue(community.exists && community.isHittable, "no Community switch")
        XCTAssertEqual(community.value as? String, "1", "the sample's Community is not ON")
        return app
    }

    // Scrolls down to the Language box, then back a little until the Community box's last row (its posts fold) is on
    // screen too, and returns both. The List builds rows lazily and drops rows far off screen, so the footer between them
    // exists only while both ends are near the screen.
    private func footOfCommunity(_ app: XCUIApplication) -> (XCUIElement, XCUIElement) {
        // Each found by its identifier OR its words, as AutomationUITests finds the fold: in a List a control's label
        // becomes the row's own button, and an identifier set on an inner view may not reach it.
        let language = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ OR label BEGINSWITH %@",
                                                                          "automation-language-choice", "The language your agents write to you in")).firstMatch
        untilDone(20, { language.exists && language.isHittable }) { app.swipeUp() }
        XCTAssertTrue(language.exists && language.isHittable, "the Language box after Community was not reached")
        let fold = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ OR label == %@ OR label == %@",
                                                                      "automation-mine-fold", "View all of them here, to delete one", "Hide them")).firstMatch
        let window = app.windows.firstMatch
        untilDone(4, { fold.exists && fold.isHittable && language.isHittable }) {
            window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35))
                .press(forDuration: 0.05, thenDragTo: window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55)))
        }
        XCTAssertTrue(fold.exists && fold.isHittable, "the Community box's last row is not on screen with the Language box")
        XCTAssertTrue(language.exists && language.isHittable, "the Language box went off screen")
        return (fold, language)
    }
}
