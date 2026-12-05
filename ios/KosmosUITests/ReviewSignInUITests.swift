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
        let password = try String(contentsOfFile: passFile, encoding: .utf8).trimmingCharacters(in: .newlines)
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
        XCTAssertTrue(signIn.waitForExistence(timeout: 5), "no Sign in button on the password step")
        let started = Date()
        // Behind the keyboard on a small screen the button cannot be tapped; the password field's Go does the same.
        if signIn.isHittable { signIn.tap() } else { passField.typeText("\n") }
        // The clock time of the tap in UTC (the trailing Z), so a board record of the allow can be matched to this run.
        print("TIMING signin-tapped \(ISO8601DateFormatter().string(from: started))")
        func since() -> String { String(format: "%.1f", Date().timeIntervalSince(started)) }

        let agentsTab = app.tabBars.buttons["Agents"]
        let named = { (id: String) in app.descendants(matching: .any).matching(identifier: id).firstMatch.exists }
        let boardAnswered = { agentsTab.exists && agentsTab.isSelected && (named("agents-list") || named("agents-empty")) }
        // Both Allow titles: one computer ("... on your computer") or the allow list ("Allow this iPhone").
        let askedAllow = { app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Allow this iPhone'")).firstMatch.exists }
        // Every sign-in error line is labelled "Error: <sentence>" (SignInView.errorLine): a wrong password, Kosmos+'s
        // own words, too many tries, or the door closing (which goes back to the email step with its sentence).
        let errorShown = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Error: '")).firstMatch
        // The same title shows while a refused device is asked again ("Waiting for your computer"); only the final no stops.
        let saidNo = { app.staticTexts["Your computer said no"].exists && !app.staticTexts["Waiting for your computer"].exists }
        let noComputer = { app.buttons["Continue to the app"].exists && app.staticTexts["Set up your computer"].exists }
        var allowSeen: String? = nil
        var tabsSeen: String? = nil
        var noComputerSince: Date? = nil
        var listSeen: String? = nil
        var stop: String? = nil   // why the wait ended early, recorded at the moment it ended
        // The approver checks every 30 s, so up to about a minute is expected; three minutes is the outer bound.
        let deadline = Date().addingTimeInterval(180)
        while Date() < deadline {
            if boardAnswered() { listSeen = since(); break }
            if errorShown.exists { stop = "the sign-in was refused (\(errorShown.label))"; break }
            if saidNo() { stop = "the review computer said no to this iPhone"; break }
            if noComputer() { noComputerSince = noComputerSince ?? Date() } else { noComputerSince = nil }
            if let waitingSince = noComputerSince, Date().timeIntervalSince(waitingSince) > 5 {
                stop = "signed in, but the review account has no computer connected"; break
            }
            if allowSeen == nil, askedAllow() { allowSeen = since() }
            if tabsSeen == nil, agentsTab.exists { tabsSeen = since() }
            // Bring the Agents tab forward if the app opened on another one.
            if agentsTab.exists && !agentsTab.isSelected { agentsTab.tap() }
            Thread.sleep(forTimeInterval: 0.5)
        }
        print("TIMING allow-screen-at=\(allowSeen ?? "never") tabs-at=\(tabsSeen ?? "never") agents-list-at=\(listSeen ?? "never")")
        if let stop { XCTFail(stop); return }
        XCTAssertNotNil(listSeen, "no agents list within 180 s of Sign in" + (askedAllow() ? ", still waiting on the review computer's Allow" : ""))
    }
}
