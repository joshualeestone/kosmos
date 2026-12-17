import XCTest

/// kosmos#10691: the App Store rating ask on the 5th open, in the running app. KOSMOS_SAMPLE_REVIEW_OPENS (Debug only)
/// starts the count, so a launch seeded with 4 is the 5th open and one seeded with 3 is the 4th. The app
/// draws a mark (sample-review-asked) when it asks; DesignShotsUITests.testTheRatingAsk looks for Apple's own sheet.
final class ReviewAskUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(opens: Int) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_REVIEW_OPENS": String(opens)]
        app.launch()
        return app
    }

    private func mark(_ app: XCUIApplication) -> XCUIElement { app.descendants(matching: .any)["sample-review-asked"] }

    /// The 5th open, on the calm Agents list, asks once the list has been up for 2 seconds.
    func testTheFifthOpenAsks() {
        let app = launch(opens: 4)
        XCTAssertTrue(app.staticTexts["Cleo"].waitForExistence(timeout: 20), "the agents list did not show")
        XCTAssertTrue(mark(app).waitForExistence(timeout: 15), "the 5th open did not ask on the Agents list")
    }

    /// CONTROL: the 4th open never asks, however long the list stays up.
    func testTheFourthOpenDoesNotAsk() {
        let app = launch(opens: 3)
        // The list must be up, or this would pass for a list that never showed.
        XCTAssertTrue(app.staticTexts["Cleo"].waitForExistence(timeout: 20), "the agents list did not show")
        sleep(8)
        XCTAssertFalse(mark(app).exists, "the 4th open asked")
    }
}
