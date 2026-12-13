import XCTest

// kosmos#8959 slice A: "Use text messages instead" on the second-step setup opens the phone's own number screen, not
// the web sign-in page (the page with a Close bar). The sample screens (KOSMOS_SAMPLE_SIGNIN) have no client, so nothing is
// sent. The shots take the simulator's own appearance: XCUIDevice.shared.appearance did not change it on an iOS 27.0
// simulator (two runs, both "dark" sets came out light), so dark shots come from `xcrun simctl ui <device> appearance dark`.
final class TextSetupUITests: XCTestCase {
    // kosmos#10946: upright before each test. In local runs a later test still launched on its side after a test that
    // turned the device (one launched mid-turn, one hung), so every test starts from portrait rather than trusting that.
    override func setUp() { super.setUp(); continueAfterFailure = false; upright() }
    override func tearDown() { upright(); super.tearDown() }   // portrait as DuoPanesUITests does, plus a wait
    /// Sets portrait every time and, when the device did not read upright, gives the turn time to finish.
    private func upright() {
        let was = XCUIDevice.shared.orientation
        XCUIDevice.shared.orientation = .portrait
        if was != .portrait { Thread.sleep(forTimeInterval: 2) }
    }

    private func launch(_ sample: String, largeText: Bool = false) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_SIGNIN"] = sample
        if largeText { app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"] }
        app.launch()
        return app
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = name; shot.lifetime = .keepAlways; add(shot)
    }

    // kosmos#9615: no code ever comes to an address without an account, so the email and code steps both offer a way to
    // make one. The same line for every address. Since (b) slice 1, tapping it opens the app's own sign-up step: no web
    // view, and the app stays in front. Nothing is sent by the tap.
    func testANewPersonHasAWayOutOnTheEmailAndCodeSteps() {
        let label = "New to Kosmos+?"   // kosmos#9727: a button, no longer a blue line; kosmos#10937: with the plus
        var app = launch("email")
        XCTAssertTrue(app.buttons[label].waitForExistence(timeout: 10), "the email step offers no way to make an account")
        keep(app, "email-new-here")
        app.terminate()
        app = launch("code")
        // kosmos#10937: the rule is in the sentence that names the address, in a card above the boxes.
        let rule = app.staticTexts.matching(NSPredicate(format: "label ENDSWITH %@", ", if it has a Kosmos+ account.")).firstMatch
        XCTAssertTrue(rule.waitForExistence(timeout: 10), "the code step does not say codes go only to addresses with an account")
        // kosmos#10946: the whole sentence as the view joins it (the logic test checks SignIn.codeSentWords, which the view
        // does not call: it joins the parts itself for the bold address). The sample address, with the view's break points.
        XCTAssertEqual(rule.label, "We sent a six-digit code to ada@\u{200B}example.\u{200B}com, if it has a Kosmos+ account.",
                       "the code step's sentence is not the lead, the address and the rule joined")
        XCTAssertTrue(app.staticTexts["No code yet? Check the address for a typo, and look in spam."].exists, "the code step has no typo and spam check")
        let boxes = app.textFields["Six-digit code"], again = app.buttons["Send again"], signIn = app.buttons["Sign in"]
        XCTAssertLessThan(rule.frame.maxY, boxes.frame.minY, "the rule is not above the code boxes")
        XCTAssertTrue(again.exists && signIn.exists, "Send again or Sign in is missing")
        // New to Kosmos+? is in the card, under the rule and above the boxes (Splinter 12-12 17:12).
        let out0 = app.buttons["New to Kosmos+?"]
        let check = app.staticTexts["No code yet? Check the address for a typo, and look in spam."]
        XCTAssertTrue(out0.exists && out0.frame.minY > check.frame.maxY && out0.frame.maxY < boxes.frame.minY, "New to Kosmos+? is not in the card, under the check")
        // With the number pad up (the code field takes focus as the step opens), all three stay above it. ui-sample.sh
        // refuses a simulator with a hardware keyboard, so no pad is a failure, not a skip; CI pads have taken over 10 s
        // to show (KeyboardSlideUITests, kosmos#7872), so the wait is 20.
        let pad = app.keyboards.firstMatch
        if !pad.waitForExistence(timeout: 20) { keep(app, "code-no-pad"); XCTFail("the number pad did not show on the code step") }
        else {
            Thread.sleep(forTimeInterval: 1.5)   // the pad's slide (and the view's scroll after it) has finished: frames at rest
            // Review 7: the pair read at rest, after the scrolls, not while the pad slides in.
            XCTAssertEqual(again.frame.midY, signIn.frame.midY, accuracy: 2, "Send again is not beside Sign in")
            XCTAssertEqual(again.frame.height, signIn.frame.height, accuracy: 1, "Send again and Sign in are not one height (a wrapped label)")
            // Review 3: not under the pad, and not scrolled off the top either (the scroll moves the column up). The top
            // is the Back bar's bottom: content scrolls under that bar, never past the window's own edge.
            let back = app.buttons["signin-back"]
            XCTAssertTrue(back.exists, "no Back bar to measure the top against")
            let top = back.frame.maxY
            assertRowAbovePad(again, signIn, pad: pad, top: top)
            // kosmos#10946: New to Kosmos+? is in view only where the whole step fits above the pad. On the iPhone CI chose
            // when this was written it did, with room to spare; on a smaller one the row is scrolled up into view and the
            // title and the card's top go under the Back bar, by design (the large-text test checks that case). So a
            // different CI iPhone is not a red here: the check follows the step's fit, read from the title. Where it fits,
            // this checks New to Kosmos+? is in view and can be tapped; where it does not, it only records that (the row
            // check above still holds). The default-text fit is no longer pinned, and a scroll that went too far on an
            // iPhone where the step fits would also take the second branch.
            let title = app.staticTexts["Check your email"]
            XCTAssertTrue(title.exists, "no Check your email title to read the step's fit from")
            if title.frame.minY >= top {
                XCTAssertTrue(out0.isHittable && out0.frame.minY >= top && out0.frame.maxY <= pad.frame.minY + 1,
                              "the whole step fits above the pad, yet New to Kosmos+? is not in view")
            } else {
                XCTContext.runActivity(named: "the step is taller than the space above the pad on this iPhone: New to Kosmos+? is reached by scrolling up") { _ in }
            }
            keep(app, "code-pad-up")
        }
        let out = app.buttons[label]
        XCTAssertTrue(out.exists, "the code step offers no way to make an account")
        // kosmos#10946: where the step does not fit, New to Kosmos+? can be under the Back bar, and a tap there lands on
        // Back. Bring it down into view first (a swipe down also lowers the pad, which this tap does not need). Not run
        // yet: on the iPhone this was measured on the step fits, so no swipe happens there.
        let backBar = app.buttons["signin-back"]
        let scroller = app.scrollViews.firstMatch
        for _ in 0..<3 where backBar.exists && out.frame.minY < backBar.frame.maxY {
            // From just below the Back bar, not the scroll view's centre, which can sit over the pad.
            let start = scroller.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: scroller.frame.width / 2, dy: backBar.frame.maxY - scroller.frame.minY + 20))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: 150)))
            Thread.sleep(forTimeInterval: 1)
        }
        XCTAssertTrue(out.isHittable && (!backBar.exists || out.frame.minY >= backBar.frame.maxY), "New to Kosmos+? could not be brought into view to tap it")
        keep(app, "code-new-here")
        out.tap()
        XCTAssertTrue(app.staticTexts["Check your email"].waitForNonExistence(timeout: 10), "tapping it did not leave the sign-in screen")
        XCTAssertTrue(app.staticTexts["New to Kosmos+?"].waitForExistence(timeout: 10), "New to Kosmos+? did not open")
        XCTAssertTrue(app.buttons["Email me the steps"].exists, "New to Kosmos+? has no Email me the steps")
        XCTAssertFalse(app.webViews.firstMatch.exists, "a web view opened")
        XCTAssertEqual(app.state, .runningForeground, "it left the app")
        keep(app, "code-new-here-tapped")
        // kosmos#9727: Back, never Close, to the sign-in screen it came from.
        XCTAssertFalse(app.buttons["Close this page"].exists, "a Close bar is showing")
        app.buttons["signin-back"].tap()
        XCTAssertTrue(app.staticTexts["Sign in to Kosmos+"].waitForExistence(timeout: 5), "Back did not return to the sign-in screen")
    }

    // kosmos#10937 (Mona m14532): at a large text size the column is taller than the space above the number pad on
    // every iPhone CI uses, so this is where the scroll that brings Send again and Sign in into view is tested.
    func testTheCodeRowScrollsAboveThePadAtLargeText() {
        let app = launch("code", largeText: true)
        let signIn = app.buttons["Sign in"], again = app.buttons["Send again"], pad = app.keyboards.firstMatch
        XCTAssertTrue(signIn.waitForExistence(timeout: 10) && again.exists, "the code step is not showing")
        guard pad.waitForExistence(timeout: 20) else { keep(app, "code-large-text-no-pad"); return XCTFail("the number pad did not show") }
        Thread.sleep(forTimeInterval: 1.5)   // the pad's slide and the view's scroll after it have finished
        let back = app.buttons["signin-back"]
        XCTAssertTrue(back.exists, "no Back bar to measure the top against")
        let top = back.frame.maxY
        // The column must have been too tall for the space, or this test checks nothing: the title has scrolled under
        // the Back bar (this proves the overflow, not the scroll; the checks below, buttons above the pad, test that).
        XCTAssertLessThan(app.staticTexts["Check your email"].frame.minY, top, "the column fit at this size, so the scroll was not tested")
        XCTAssertEqual(again.frame.height, signIn.frame.height, accuracy: 1, "at large text Send again and Sign in are not one height")
        assertRowAbovePad(again, signIn, pad: pad, top: top)
        keep(app, "code-large-text-pad-up")
    }

    /// Send again and Sign in in view and not under the pad. kosmos#10946: upright, an iOS 27.0 pad is drawn about 17 pt
    /// above the frame XCTest reports for it (a screenshot showed a row flush with the drawn pad 17 pt clear of the frame),
    /// so "not under the frame" upright still allows a row up to about 17 pt under the pad as drawn: the upright callers
    /// cannot see a row partly covered by the pad's top. On its side the two agree (measured on iOS 27.0; on iOS 26.5
    /// only the frame has been read), so the landscape caller can, and it asks for `gap` points of room between the row and the pad (kosmos#10986). A `gap` of 0,
    /// the default, keeps the old check instead: not under the pad, with 1 pt of slack.
    private func assertRowAbovePad(_ again: XCUIElement, _ signIn: XCUIElement, pad: XCUIElement, top: CGFloat, gap: CGFloat = 0,
                                   file: StaticString = #filePath, line: UInt = #line) {
        for (el, what) in [(again, "Send again"), (signIn, "Sign in")] {
            XCTAssertTrue(el.isHittable && el.frame.minY >= top, "\(what) is not in view with the number pad up", file: file, line: line)
            let room = pad.frame.minY - el.frame.maxY
            if gap > 0 {
                XCTAssertGreaterThanOrEqual(room, gap, "\(what) is less than \(Int(gap)) pt above the number pad (it ends at \(Int(el.frame.maxY.rounded())), the pad's top is \(Int(pad.frame.minY.rounded())))", file: file, line: line)
            } else {
                XCTAssertGreaterThanOrEqual(room, -1, "\(what) is under the number pad (it ends \(Int((-room).rounded())) pt below its top)", file: file, line: line)
            }
        }
    }

    // kosmos#10946: turned on its side with the code field focused and the pad up, the row is scrolled into view above
    // the pad, and the code boxes, which have focus, stay in view above it. Before, the step did not scroll on its side
    // and left Sign in under the pad (measured: Send again at 235 pt with the pad at 219 on an iPhone 17e); the number pad
    // has no return key, so Sign in is the only way on. The turn comes after the pad is up, as a person turns the phone;
    // this checks where the row ends up, not which of the view's triggers moved it (the turn's, or the pad's new height).
    func testOnItsSideTheCodeBoxesAndTheRowAreInView() {
        let app = launch("code")
        let boxes = app.textFields["Six-digit code"], pad = app.keyboards.firstMatch
        XCTAssertTrue(boxes.waitForExistence(timeout: 10), "the code step is not showing")
        guard pad.waitForExistence(timeout: 20) else { keep(app, "code-side-no-pad"); return XCTFail("the number pad did not show") }
        Thread.sleep(forTimeInterval: 1.5)   // upright, the pad's slide and the scroll after it have finished
        XCUIDevice.shared.orientation = .landscapeLeft
        Thread.sleep(forTimeInterval: 2)   // the turn, the pad's new height, and any scroll after them have finished
        let back = app.buttons["signin-back"]
        XCTAssertTrue(back.exists, "no Back bar to measure the top against")
        XCTAssertTrue(pad.exists, "the number pad went away on the turn")
        let again = app.buttons["Send again"], sv = app.scrollViews.firstMatch
        func pt(_ v: CGFloat) -> Int { Int(v.rounded()) }
        print("UI-NOTE kosmos#10946 on its side: boxes \(pt(boxes.frame.minY))-\(pt(boxes.frame.maxY)); Send again ends \(again.exists ? pt(again.frame.maxY) : -1); pad \(pt(pad.frame.minY)); Back bar ends \(pt(back.frame.maxY)); scroll view \(sv.exists ? "\(pt(sv.frame.minY))-\(pt(sv.frame.maxY))" : "absent")")
        XCTAssertTrue(app.windows.firstMatch.frame.width > app.windows.firstMatch.frame.height, "the window is not on its side")
        XCTAssertLessThanOrEqual(boxes.frame.maxY, pad.frame.minY + 1, "on its side the code boxes end under the pad (boxes end \(pt(boxes.frame.maxY)), pad \(pt(pad.frame.minY)))")
        // The boxes' top below the Back bar is pinned only where the space is at least 170 pt (the iPhone 17e measured 177
        // on iOS 27.0 and 194 on CI's iOS 26.5): there the boxes, the row and the 12 pt under it, about 151 pt on iOS 27.0
        // and 131 on iOS 26.5, fit with some margin. On a smaller space they may go partly under the bar, the trade the
        // plan names, so it is not a red; wholly under it still is.
        let space = pad.frame.minY - back.frame.maxY
        if space >= 170 {
            XCTAssertGreaterThanOrEqual(boxes.frame.minY, back.frame.maxY, "on its side, with \(pt(space)) pt above the pad, the code boxes start under the Back bar (boxes \(pt(boxes.frame.minY)), top \(pt(back.frame.maxY)))")
        } else {
            XCTContext.runActivity(named: "on its side only \(pt(space)) pt above the pad on this iPhone: the boxes' top is not checked") { _ in }
            XCTAssertGreaterThan(boxes.frame.maxY, back.frame.maxY, "on its side the code boxes are wholly under the Back bar (boxes end \(pt(boxes.frame.maxY)), top \(pt(back.frame.maxY)))")
        }
        // kosmos#10986: at least 6 pt above the pad on its side. CI's iPhone 17e on iOS 26.5 measured 8 (row 218, pad 226,
        // ios run 49081566702) with the 12 pt under the row in SignInView.swift.
        assertRowAbovePad(app.buttons["Send again"], app.buttons["Sign in"], pad: pad, top: back.frame.maxY, gap: 6)
        keep(app, "code-side-pad-up")
    }

    // kosmos#9727 (Josh 12-02): the email step's buttons in one row, no blue links; the code is six boxes that a paste
    // fills at once; a company's first sign-in asks for the terms on the app's own screen.
    func testTheSignInScreenIsButtonsAndSixBoxes() {
        var app = launch("review")
        let password = app.buttons["Sign in with password"], create = app.buttons["New to Kosmos+?"]
        XCTAssertTrue(create.waitForExistence(timeout: 10) && password.exists, "the row's two buttons are not both there")
        XCTAssertEqual(password.frame.midY, create.frame.midY, accuracy: 2, "the two buttons are not in one row")
        XCTAssertLessThan(password.frame.minX, create.frame.minX, "the password button is not on the left")
        // The UI run of 12-02: "Sign in with password" wraps and New to Kosmos? does not; the row keeps them one height.
        XCTAssertEqual(password.frame.height, create.frame.height, accuracy: 1, "the row's two buttons are not one height")
        XCTAssertFalse(app.staticTexts["It opens the Kosmos+ sign-in page here in the app. Choose Create one there."].exists, "the web-page note is still there")
        keep(app, "email-buttons")
        app.terminate()
        app = launch("code")
        let field = app.textFields["Six-digit code"]
        XCTAssertTrue(field.waitForExistence(timeout: 10), "no code field")
        XCTAssertGreaterThan(field.frame.height, 50, "the code field does not cover the large boxes")
        // Review 6: the step opens focused, so the keyboard's code suggestion needs no tap. Before any tap here.
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "the code step did not open with the keyboard up")
        Thread.sleep(forTimeInterval: 1.5)   // kosmos#10937: the step's scroll after the pad opens has finished before the press
        // A paste fills all six at once (done-when 7). No typing fallback: if Paste never shows, this fails.
        UIPasteboard.general.string = "Your code: 482 913"
        field.tap()
        field.press(forDuration: 1.0)
        let paste = app.menuItems["Paste"]
        XCTAssertTrue(paste.waitForExistence(timeout: 5), "no Paste on the code boxes")
        paste.tap()
        // iOS can ask before an app reads what another put on the clipboard; the system draws that question.
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow Paste"]
        if allow.waitForExistence(timeout: 3) { allow.tap() }
        XCTAssertEqual(field.value as? String, "4 8 2 9 1 3", "a pasted code did not fill all six boxes")
        keep(app, "code-six-boxes")
        app.terminate()
        app = launch("companyterms")
        XCTAssertTrue(app.staticTexts["Agree to the terms"].waitForExistence(timeout: 10), "the company terms step is not showing")
        XCTAssertTrue(app.buttons["Agree to the terms"].exists && app.buttons["Continue"].exists, "the company terms step has no box or Continue")
        XCTAssertFalse(app.webViews.firstMatch.exists, "a web view is showing")
        keep(app, "company-terms")
    }

    // kosmos#9620, on a company's first sign-in (kosmos#9727): the terms moved while the person was agreeing. The sentence
    // shows with the box, and ticking the box clears it. The sample has no client, so nothing is sent.
    func testTheTermsMovedSentenceShowsUntilThePersonTicks() {
        let app = launch("companytermsmoved")
        // A label over 128 characters cannot be a subscript (XCUITest refuses it), so it is matched by predicate.
        let movedLabel = "Error: The Terms of Service and Privacy Policy changed while you were signing in. Read them again, tick the box to agree, then tap Continue."
        let moved = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", movedLabel)).firstMatch
        XCTAssertTrue(moved.waitForExistence(timeout: 10), "the moved sentence is not shown on the terms step")
        let box = app.buttons["Agree to the terms"]
        XCTAssertTrue(box.exists, "the terms box is not shown with the sentence")
        keep(app, "company-terms-moved")
        box.tap()
        XCTAssertTrue(moved.waitForNonExistence(timeout: 5), "ticking did not clear the moved sentence")
    }

    // kosmos#9727 (Josh 12-02 15:53): New to Kosmos? makes no account. It asks for an email and Kosmos+ emails the setup
    // steps; then the address they went to, with Sign in, Send again and Back. Nothing on either screen sells.
    func testNewToKosmosEmailsTheStepsAndMakesNoAccount() {
        var app = launch("newhere")
        XCTAssertTrue(app.staticTexts["New to Kosmos+?"].waitForExistence(timeout: 10), "New to Kosmos+? is not showing")
        XCTAssertTrue(app.textFields["Email address"].exists && app.buttons["Email me the steps"].exists, "no email field or send button")
        XCTAssertFalse(app.buttons["Send code"].exists || app.buttons["Agree to the terms"].exists, "it still signs up (a code or terms box)")
        keep(app, "new-here")
        app.terminate()
        app = launch("stepssent")
        XCTAssertTrue(app.staticTexts["Check your email"].waitForExistence(timeout: 10), "the sent screen is not showing")
        XCTAssertTrue(app.buttons["Sign in"].exists && app.buttons["Send again"].exists, "the sent screen has no Sign in or Send again")
        XCTAssertFalse(app.textFields["Six-digit code"].exists, "the sent screen asks for a code")
        keep(app, "steps-sent")
        app.buttons["signin-back"].tap()
        XCTAssertTrue(app.buttons["Email me the steps"].waitForExistence(timeout: 5), "Back did not return to New to Kosmos+?")
    }

    // kosmos#9615 (b) slice 2, kept by kosmos#9727 (review 7): an account with no computer yet sees what a computer is for, a link to send to it, and that
    // the screen moves on by itself. The share sheet opens on the button (nothing is sent: the sample has no client).
    func testNoComputerYetSaysWhatToDoAndSharesTheLink() {
        let app = launch("nomac")
        XCTAssertTrue(app.staticTexts["Set up your computer"].waitForExistence(timeout: 10), "the no-computer screen is not showing")
        XCTAssertTrue(app.staticTexts["Waiting for your computer to sign in. This screen moves on by itself."].exists, "it does not say it waits for the sign-in and moves on by itself")
        XCTAssertFalse(app.staticTexts["Waiting for your computer"].exists, "the Allow step's wait shows with no computer")
        let send = app.buttons["signin-send-link"]
        XCTAssertTrue(send.exists, "no link to send to the computer")
        keep(app, "no-computer")
        send.tap()
        // The system share sheet: its list view, or its Copy (no Kosmos screen on this path draws a Copy button; if one
        // ever does, this fallback stops proving the sheet opened).
        let sheet = app.otherElements["ActivityListView"]
        XCTAssertTrue(sheet.waitForExistence(timeout: 10) || app.buttons["Copy"].waitForExistence(timeout: 5), "the share sheet did not open")
        keep(app, "no-computer-share")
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
        // And Back to the choice, where the authenticator app is offered (kosmos#9727: Back, not a second link).
        app.buttons["signin-back"].tap()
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
