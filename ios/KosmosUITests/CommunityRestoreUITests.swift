import XCTest

// kosmos#10514: a board restored from a backup without its Kosmos+ community sign-in holds community sending until the
// person presses Start again on the computer's board. The phone's Automation screen says so under the Community switch:
// the board's own sentence, then where Start again is. The words are the logic suite's (ios/LogicTests/automation); this
// checks that a person sees them on the screen, under that switch. The sample answers as a held board only with
// KOSMOS_SAMPLE_RESTORE=1 (a Debug build), so the control (a sample without it) must show neither line.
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
        reveal(app, said)
        XCTAssertTrue(said.waitForExistence(timeout: 10), "a held board's sentence is not under the Community switch")
        let pointer = any.matching(NSPredicate(format: "label == %@", whereLine)).firstMatch
        reveal(app, pointer, swipes: 3)
        XCTAssertTrue(pointer.waitForExistence(timeout: 5), "the line saying where Start again is is missing")
        // Under Community, not under some other box: the sentence sits below the Community switch and above the next
        // box's switch (Language is the box after Community).
        let community = app.switches["automation-community-on"]
        XCTAssertTrue(community.exists, "no Community switch beside the sentence")
        XCTAssertEqual(community.value as? String, "1", "the held sample is a board with Community ON")
        XCTAssertGreaterThan(said.frame.minY, community.frame.minY, "the sentence is above the Community switch, not under it")
        XCTAssertGreaterThanOrEqual(pointer.frame.minY, said.frame.maxY - 1, "where Start again is comes before the sentence")
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = "community held after a restore"; a.lifetime = .keepAlways; add(a)
    }

    // The control: the same screen with a board that holds nothing shows the Community switch and neither line, so the
    // test above cannot pass on words that are always there.
    func testABoardThatHoldsNothingSaysNothing() throws {
        let app = try openAutomation(held: false)
        defer { app.terminate() }
        let community = app.switches["automation-community-on"]
        reveal(app, community)
        XCTAssertTrue(community.waitForExistence(timeout: 10), "no Community switch")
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
        reveal(app, row, swipes: 10)
        XCTAssertTrue(row.waitForExistence(timeout: 20) && row.isHittable, "no Automation row in Settings")
        row.tap()
        XCTAssertTrue(app.navigationBars["Automation"].waitForExistence(timeout: 10), "the native Automation screen did not open")
        XCTAssertTrue(app.switches["automation-autoSave-on"].waitForExistence(timeout: 10), "the Automation screen did not draw")
        return app
    }

    // The List builds rows lazily, so a row below the screen does not exist until it is scrolled to.
    private func reveal(_ app: XCUIApplication, _ element: XCUIElement, swipes: Int = 8) {
        untilDone(swipes, { element.exists && element.isHittable }) { app.swipeUp() }
    }
}
