import XCTest

/// kosmos#8957: a phone fallback that opens the computer's board says so, and the phone's own tabs no longer offer
/// "Back to Kosmos" (which opened the board) when the computer is not answering. Each screen keeps a screenshot.
final class BoardHandoffUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    private func launch(_ wait: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_AGENTS"] = "1"
        app.launchEnvironment["KOSMOS_SAMPLE_WAIT"] = wait
        app.launch()
        return app
    }

    func testNotAnsweringOffersTryAgainAndNoBackToKosmos() {
        let app = launch("unreachable")
        let tryAgain = app.buttons["Try again"]
        XCTAssertTrue(tryAgain.waitForExistence(timeout: 10), "the not-answering screen is not showing")
        keep(app, "unreachable")
        XCTAssertFalse(app.buttons["Back to Kosmos"].exists, "Back to Kosmos still opens the board from the phone's own tab")
    }

    func testSignInFallbacksSayWhereTheyGo() {
        // Refused (a 403 keeps the web session): Sign in opens the board page, and says so.
        let app = launch("refused")
        XCTAssertTrue(app.buttons["Sign in"].waitForExistence(timeout: 10), "refused: no Sign in button")
        keep(app, "signin-fallback-refused")
        XCTAssertTrue(app.staticTexts["Opens on your computer's board"].waitForExistence(timeout: 2), "refused: nothing says where Sign in goes")
    }

    // kosmos#9727 (Josh 12-02): signed out, the app is on its own sign-in screen, never the Agents tab's "Sign in to
    // Kosmos+ / Your agents show here once you are signed in" with a button to a web page.
    func testSignedOutOpensTheSignInScreenNotATab() {
        let app = launch("signedout")
        XCTAssertTrue(app.buttons["Create account"].waitForExistence(timeout: 10), "signed out: the sign-in screen did not come up")
        XCTAssertTrue(app.buttons["Send code"].exists, "signed out: the sign-in screen has no Send code")
        XCTAssertFalse(app.staticTexts["Your agents show here once you are signed in."].exists, "signed out: the Agents tab's sign-in screen shows")
        XCTAssertFalse(app.staticTexts["Opens the Kosmos+ sign-in page"].exists, "signed out: a web page is still offered")
        XCTAssertFalse(app.webViews.firstMatch.exists, "signed out: a web view is showing")
        keep(app, "signedout-signin-screen")
    }

    func testPlusAsksBeforeItOpensTheBoard() {
        // The sample board has no computer address (macURL), so + takes the board path, which now asks first.
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_AGENTS"] = "1"
        app.launch()
        let plus = app.buttons["Add agent"]
        XCTAssertTrue(plus.waitForExistence(timeout: 10), "no + on Agents")
        plus.tap()
        let open = app.buttons["Open your computer's board"]
        XCTAssertTrue(open.waitForExistence(timeout: 5), "+ opened the board without asking")
        XCTAssertTrue(app.staticTexts["Add an agent on your computer's board?"].exists, "the question is not shown")
        keep(app, "plus-asks")
        app.buttons["Cancel"].firstMatch.tap()
        XCTAssertTrue(open.waitForNonExistence(timeout: 5) && plus.exists, "Cancel did not keep the person on the phone's screen")
    }
}
