import XCTest

// kosmos#8959 slice A: "Use text messages instead" on the second-step setup opens the phone's own number screen, not
// the web sign-in page (the page with a Close bar). The sample screens (KOSMOS_SAMPLE_SIGNIN) have no client, so nothing is
// sent. The shots take the simulator's own appearance: XCUIDevice.shared.appearance did not change it on an iOS 27.0
// simulator (two runs, both "dark" sets came out light), so dark shots come from `xcrun simctl ui <device> appearance dark`.
final class TextSetupUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(_ sample: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_SIGNIN"] = sample
        app.launch()
        return app
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = name; shot.lifetime = .keepAlways; add(shot)
    }

    // kosmos#9615: no code ever comes to an address without an account, so the email and code steps both offer a way to
    // make one. The same line for every address. Tapping it opens the Kosmos+ page in the app's own web view (never
    // Safari): the sign-in screen goes, a web view shows, and the app stays in front. That page loads the Kosmos+ root
    // (a plain GET, nothing submitted); what the page then says is the server's, not asserted here.
    func testANewPersonHasAWayOutOnTheEmailAndCodeSteps() {
        let label = "New to Kosmos+? Make your account"
        let note = "It opens the Kosmos+ sign-in page here in the app. Choose Create one there."
        var app = launch("email")
        XCTAssertTrue(app.buttons[label].waitForExistence(timeout: 10), "the email step offers no way to make an account")
        XCTAssertTrue(app.staticTexts[note].exists, "the email step does not say where the line goes")
        keep(app, "email-new-here")
        app.terminate()
        app = launch("code")
        XCTAssertTrue(app.staticTexts["No code yet? Check the address for a typo, and look in spam. Codes go only to addresses with a Kosmos+ account."].waitForExistence(timeout: 10),
                      "the code step does not say why a new address gets no code")
        let out = app.buttons[label]
        XCTAssertTrue(out.exists, "the code step offers no way to make an account")
        XCTAssertTrue(app.staticTexts[note].exists, "the code step does not say where the line goes")
        keep(app, "code-new-here")
        out.tap()
        XCTAssertTrue(app.staticTexts["Check your email"].waitForNonExistence(timeout: 10), "tapping it did not leave the sign-in screen")
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 10), "no web view showed: the Kosmos+ page did not open in the app")
        XCTAssertEqual(app.state, .runningForeground, "it left the app (Safari?), where the page cannot tell it is in the app")
        keep(app, "code-new-here-tapped")
    }

    func testTextsOpenTheNumberScreen() {
        let app = launch("setup")
        let texts = app.buttons["Use text messages instead"]
        XCTAssertTrue(texts.waitForExistence(timeout: 10), "the setup screen does not offer text messages")
        texts.tap()
        let phone = app.textFields["signin-phone"]
        XCTAssertTrue(phone.waitForExistence(timeout: 5), "the number screen did not open")
        XCTAssertFalse(app.buttons["Close this page"].exists, "a web page opened over the sign-in")   // ContentView.swift's label
        XCTAssertTrue(app.buttons["Text me a code"].exists, "the number screen has no send button")
        keep(app, "setup-phone")
        // And back to the choice, where the authenticator app is offered.
        app.buttons["Use an authenticator app instead"].tap()
        XCTAssertTrue(app.buttons["Set up an authenticator app"].waitForExistence(timeout: 5), "the way back to the authenticator did not return")
    }

    func testTheTextScreens() {
        // With the phone pad up (it has no return key), the send button must still be reachable. A Mac whose Simulator
        // uses the hardware keyboard shows no pad, so this fails there (ios/tools/ui-sample.sh refuses to run on one).
        var app = launch("setupphone")
        let phone = app.textFields["signin-phone"]
        XCTAssertTrue(phone.waitForExistence(timeout: 10), "the number screen is not showing")
        phone.tap()
        if app.keyboards.firstMatch.waitForExistence(timeout: 5) {
            Thread.sleep(forTimeInterval: 0.8)   // the keyboard's slide
            keep(app, "setup-phone-keyboard")
            let send = app.buttons["Text me a code"]
            XCTAssertTrue(send.isHittable, "the phone pad covers Text me a code")
            XCTAssertLessThanOrEqual(send.frame.maxY, app.keyboards.firstMatch.frame.minY, "the phone pad covers Text me a code: \(send.frame)")
        } else {
            XCTFail("no phone pad appeared, so whether it covers Text me a code was not measured")
        }
        app.terminate()
        app = launch("setuptext")
        XCTAssertTrue(app.staticTexts["Type the code"].waitForExistence(timeout: 10), "the texted-code screen is not showing")
        XCTAssertTrue(app.buttons["Use a different number"].exists, "no way to correct the number")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "0123")).firstMatch.exists, "the masked number is not shown")
        keep(app, "setup-text")
        app.terminate()
        app = launch("setuptexterror")
        let refusal = "Error: The number needs the country code, like +12145551234."
        XCTAssertTrue(app.descendants(matching: .any)[refusal].waitForExistence(timeout: 10), "Kosmos+'s refusal is not shown under the number")
        keep(app, "setup-text-error")
    }
}
