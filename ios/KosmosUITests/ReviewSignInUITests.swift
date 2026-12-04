import XCTest

/// kosmos#7352: App Review's way in, walked as the reviewer and timed. A fresh simulator, the review account's email and
/// password through "Sign in with password", then the wait for the review computer to let this phone in (the approver on
/// the Review Mac allows a device once the app knocks at its board), then the Agents list. Run by
/// ios/tools/ui-review-signin.sh, which gives the account; skipped otherwise. Prints "TIMING" lines with the seconds
/// from tapping Sign in.
final class ReviewSignInUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testReviewPasswordSignInReachesTheAgentsList() throws {
        let env = ProcessInfo.processInfo.environment
        guard let email = env["KOSMOS_UI_REVIEW_EMAIL"], !email.isEmpty,
              let passFile = env["KOSMOS_UI_REVIEW_PASSWORD_FILE"], !passFile.isEmpty else {
            throw XCTSkip("run by ios/tools/ui-review-signin.sh, which gives the account")
        }
        let password = try String(contentsOfFile: passFile, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
        let app = XCUIApplication()
        app.launch()

        // The email step offers the password way only while the review door answers open (a GET 405).
        let other = app.buttons["Sign in with password"]
        XCTAssertTrue(other.waitForExistence(timeout: 30), "the sign-in screen did not offer \"Sign in with password\" (is the review door open?)")
        other.tap()
        XCTAssertTrue(app.staticTexts["Sign in with a password"].waitForExistence(timeout: 10), "the password step did not open")

        let emailField = app.textFields["Email address"]
        emailField.tap()
        emailField.typeText(email)
        let passField = app.secureTextFields["Password"]
        passField.tap()
        passField.typeText(password)

        let signIn = app.buttons["Sign in"]
        XCTAssertTrue(signIn.exists, "no Sign in button on the password step")
        let started = Date()
        signIn.tap()
        // The clock time of the tap, so a reviewer-board record of the allow can be matched to this run.
        print("TIMING signin-tapped \(ISO8601DateFormatter().string(from: started))")
        func since() -> String { String(format: "%.1f", Date().timeIntervalSince(started)) }

        let agentsTab = app.tabBars.buttons["Agents"]
        let named = { (id: String) in app.descendants(matching: .any).matching(identifier: id).firstMatch.exists }
        let boardAnswered = { agentsTab.exists && agentsTab.isSelected && (named("agents-list") || named("agents-empty")) }
        let askedAllow = { app.staticTexts["Allow this iPhone on your computer"].exists }
        let refused = { app.staticTexts["That email and password do not match."].exists }
        var allowSeen: String? = nil
        var tabsSeen: String? = nil
        // The approver checks every 30 s, so up to about a minute is expected; three minutes is the outer bound.
        let deadline = Date().addingTimeInterval(180)
        while Date() < deadline && !boardAnswered() {
            if refused() { break }
            if allowSeen == nil, askedAllow() { allowSeen = since() }
            if tabsSeen == nil, agentsTab.exists { tabsSeen = since() }
            if agentsTab.exists && !agentsTab.isSelected { agentsTab.tap() }
            Thread.sleep(forTimeInterval: 0.5)
        }
        print("TIMING allow-screen-at=\(allowSeen ?? "never") tabs-at=\(tabsSeen ?? "never") agents-list-at=\(boardAnswered() ? since() : "never")")
        XCTAssertFalse(refused(), "the review password was refused")
        XCTAssertTrue(boardAnswered(), "no agents list within 180 s of Sign in" + (askedAllow() ? ", still waiting on the review computer's Allow" : ""))
    }
}
