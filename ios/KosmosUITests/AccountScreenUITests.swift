import XCTest

// kosmos#8959 slice B1a: Settings' "Your Kosmos+ account" opens the native account screen (AccountView), not the web
// page. In a sample run (KOSMOS_SAMPLE_AGENTS=1) the screen lists sample computers and never asks Kosmos+, so this check
// sees the rows, the Retire sheet with Kosmos+'s sentence and the sign-out buttons, and takes a screenshot of each.
final class AccountScreenUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    // kosmos#9471: Settings > Sign out opens the same screen with Sign out first, on screen without a scroll.
    func testSignOutRowOpensAtSignOut() {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "account"]
        app.launch()
        defer { app.terminate() }
        let row = app.buttons["settings-sign-out"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Sign out row in Settings")
        untilDone(6, { row.isHittable }) { app.swipeUp() }
        row.tap()
        XCTAssertTrue(app.navigationBars["Kosmos+ account"].waitForExistence(timeout: 10), "the account screen did not open")
        let out = app.buttons["account-sign-out"]
        XCTAssertTrue(out.waitForExistence(timeout: 5) && out.isHittable, "Sign out is not on screen without a scroll")
        shot(app, "account-sign-out-first")
        // Once, not at both ends: the list draws only the rows near the screen, so this reads it at its end. The top
        // Sign out is off screen there (the control: it is not hittable).
        for _ in 0..<8 { app.swipeUp() }
        XCTAssertFalse(out.exists && out.isHittable, "Sign out is drawn again at the end of the screen")
    }

    func testAccountRowOpensTheNativeScreen() {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "account"]
        app.launch()
        defer { app.terminate() }
        let row = app.buttons["settings-account"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Your Kosmos+ account row in Settings")
        untilDone(6, { row.isHittable }) { app.swipeUp() }
        row.tap()

        XCTAssertTrue(app.navigationBars["Kosmos+ account"].waitForExistence(timeout: 10), "the native account screen did not open")
        XCTAssertTrue(app.staticTexts["Answering now"].waitForExistence(timeout: 5), "the answering computer's words are missing")
        XCTAssertTrue(app.staticTexts["Retired."].exists, "the retired computer is not listed")
        XCTAssertTrue(app.staticTexts["Has not answered in 20 days. It may be off, or gone."].exists, "the silent computer's words are missing")
        // The retired one has no Retire; the three others each have their own. Two rows are named old-mini (one retired,
        // one silent), so exactly one "Retire old-mini" shows the retired row has none.
        XCTAssertTrue(app.buttons["Retire studio"].exists && app.buttons["Retire laptop"].exists, "Retire missing on a computer that answers")
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Retire old-mini'")).count, 1, "the retired old-mini has a Retire, or the silent one has none")
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Retire '")).count, 3, "Retire on every computer not retired, and only those")
        // Slice B3 review 4: checked here, where the computers section is on screen (the "Answering now" row is its control).
        XCTAssertFalse(app.descendants(matching: .any)["account-no-computer"].exists, "no-computer words beside computers that answer")
        shot(app, "account-screen")

        app.buttons["Retire studio"].tap()
        XCTAssertTrue(app.staticTexts["Type K7QX to retire studio; it will stop answering."].waitForExistence(timeout: 5),
                      "the Retire sheet does not show Kosmos+'s sentence")
        XCTAssertTrue(app.textFields["account-retire-code"].exists, "no field for the code")
        shot(app, "account-retire")
        app.buttons["Cancel"].tap()

        // A List builds its rows only near the screen (slice B1c added sections above these), so scroll until each shows.
        noSelling(app, "the plan, computers and second step")
        reveal(app, app.buttons["account-sign-out-everywhere"])
        XCTAssertTrue(app.buttons["account-sign-out"].exists && app.buttons["account-sign-out-everywhere"].exists, "no sign-out buttons")
        // kosmos#8959 slice B3: nothing on this screen opens the web page any more. Review 4: one more swipe so the end of
        // the List, where that row sat under Sign out, is built; the sign-out buttons are the control.
        app.swipeUp()
        XCTAssertTrue(app.buttons["account-sign-out-everywhere"].exists, "the end of the screen is not built")
        XCTAssertFalse(app.buttons["account-more"].exists, "the More on Kosmos+ row is still there")
        XCTAssertFalse(app.staticTexts["Anything not on this screen is on your Kosmos+ account page."].exists, "the More footer is still there")
        noSelling(app, "sign out")
        shot(app, "account-sign-out")
        // The plan line sits at the top: scroll back up to it. Review 4: full swipes, up to 25 (a pull to refresh at the
        // top only reads the sample again), and the row must be on screen, not only built.
        let plan = app.staticTexts["account-plan"]
        untilDone(25, { plan.exists && plan.isHittable }) { app.swipeDown() }
        // The sample answers as an active plan; reading /v1/account/me is LogicTests/account's (planLine, standingNote,
        // planAnswer). The label is the spoken form, so the drawn words (Account.planActive) are checked there too.
        XCTAssertTrue(plan.waitForExistence(timeout: 3) && plan.isHittable, "the plan section does not show its line after scrolling to the top")
        XCTAssertEqual(plan.label, "Kosmos+, Active", "VoiceOver does not read the plan line as words")
        XCTAssertFalse(app.staticTexts["account-standing"].exists, "a standing note for a plan in good standing")
        noSelling(app, "the plan, again")
        // Slice B3: who is signed in, shown once, in the Email address section (kosmos#11801 moved it there; the
        // simplification ruling); and the sample's account has no name yet, so it is offered one.
        XCTAssertFalse(app.staticTexts["Signed in as ada@example.com"].exists, "the address is shown twice again")
        XCTAssertFalse(app.staticTexts["account-email"].exists, "the old Signed in as line is back")
        let who = app.staticTexts["account-email-now"]
        reveal(app, who)
        XCTAssertEqual(who.label, "ada@example.com", "the account's address is not shown")
        let offer = app.buttons["account-name-offer"]
        reveal(app, offer)
        XCTAssertTrue(offer.waitForExistence(timeout: 3) && offer.label == "Choose your Kosmos+ address", "no offer of an address")
        shot(app, "account-plan")

        offer.tap()
        XCTAssertTrue(app.navigationBars["Set up your Kosmos+ address"].waitForExistence(timeout: 5), "the address sheet did not open")
        let field = app.textFields["account-name-field"]
        let suggested = (field.value as? String) ?? ""
        XCTAssertEqual(suggested.count, 8, "the field is not prefilled with an eight-character suggestion")
        XCTAssertTrue(app.staticTexts["We picked a private one. Type over it to choose your own."].exists, "the suggestion is not said")
        XCTAssertEqual(app.staticTexts["account-name-echo"].label, suggested + ".kosmosplus.com", "the preview does not echo the suggestion")
        noSelling(app, "the address sheet")
        shot(app, "account-name-suggested")
        // Tap at the end of the field, so every delete takes a character of the suggestion.
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 12))
        // An empty field reports its placeholder as its value.
        XCTAssertTrue(["", "Your address"].contains(field.value as? String ?? ""), "the suggestion was not cleared")
        XCTAssertEqual(app.staticTexts["account-name-echo"].label, "yourname.kosmosplus.com", "the empty preview is not the page's")
        XCTAssertFalse(app.buttons["account-name-save"].isEnabled, "Save works with no name")
        field.typeText("Ada Love!")
        XCTAssertEqual(field.value as? String, "ada-love", "the name is not cleaned as it is typed")
        XCTAssertFalse(app.staticTexts["We picked a private one. Type over it to choose your own."].exists, "the suggestion line stays after typing over it")
        XCTAssertEqual(app.staticTexts["account-name-echo"].label, "ada-love.kosmosplus.com", "the preview does not echo the cleaned name")
        XCTAssertTrue(app.buttons["account-name-save"].isEnabled, "Save does not work with a valid name")
        shot(app, "account-name-typed")
        app.buttons["account-name-save"].tap()
        let saved = app.staticTexts["account-address"]
        XCTAssertTrue(saved.waitForExistence(timeout: 5), "the saved address is not shown")
        XCTAssertEqual(saved.label, "ada-love.kosmosplus.com", "the saved address is not Kosmos+'s answer")
        XCTAssertFalse(app.buttons["account-name-offer"].exists, "still offered an address after saving one")
        shot(app, "account-name-saved")
    }

    // kosmos#8959 slice B2: nothing on the phone's account screen sells (kosmos#718's CAN_BUY_HERE). A List builds only the
    // rows near the screen, so this covers what is built where it is called: the top and the end (the account row test),
    // and the passkeys and new places (testPasskeysAndNewPlaces). The server's own standing sentence may name a
    // subscription or seats; the sample's plan is good, so it shows none, and the note's look is not UI-checked here.
    private func noSelling(_ app: XCUIApplication, _ place: String) {
        let selling = NSPredicate(format: "label CONTAINS[c] 'billing' OR label CONTAINS[c] 'subscription' OR label CONTAINS[c] 'payment' OR label CONTAINS[c] 'checkout' OR label CONTAINS[c] 'cloud machine' OR label CONTAINS[c] 'upgrade' OR label CONTAINS[c] 'buy ' OR label CONTAINS[c] 'renew' OR label CONTAINS[c] 'seats' OR label CONTAINS[c] 'price'")
        XCTAssertEqual(app.descendants(matching: .any).matching(selling).count, 0, "money words on the built rows near \(place) (kosmos#718)")
    }

    // kosmos#8959 slice B1b: with no second step set up (the sample's state), the screen offers one. Setting up an
    // authenticator shows the key, and a six-digit code turns it on: the section then says so, with the reset words.
    func testSecondStepOfferedThenOn() {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "account"]
        app.launch()
        defer { app.terminate() }
        let row = app.buttons["settings-account"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Your Kosmos+ account row in Settings")
        untilDone(6, { row.isHittable }) { app.swipeUp() }
        row.tap()
        XCTAssertTrue(app.navigationBars["Kosmos+ account"].waitForExistence(timeout: 10), "the native account screen did not open")

        let appButton = app.buttons["account-second-app"]
        // Slice B2 review 3: the plan section above the computers pushes this further down a lazy List; scroll to it first.
        reveal(app, appButton)
        XCTAssertTrue(appButton.waitForExistence(timeout: 5) && appButton.isHittable, "no offer to set up an authenticator app")
        XCTAssertTrue(app.buttons["account-second-sms"].exists, "texts can be sent in the sample, so they are offered too")
        let on = app.descendants(matching: .any)["account-second-on"]
        XCTAssertFalse(on.exists, "the step reads as on before it is set up")
        shot(app, "account-second-offer")

        appButton.tap()
        XCTAssertTrue(app.navigationBars["Add your key"].waitForExistence(timeout: 5), "the authenticator setup did not open")
        let key = app.staticTexts["account-second-key"]
        XCTAssertTrue(key.exists, "the key is not shown")
        XCTAssertEqual(key.label, "Key: J B S W Y 3 D P E H P K 3 P X P", "the key is not read out letter by letter")
        let field = app.textFields["account-second-code"]
        XCTAssertTrue(field.exists, "no field for the code")
        field.tap(); field.typeText("12345")
        app.buttons["Confirm"].tap()
        XCTAssertTrue(app.staticTexts["The code is six digits."].waitForExistence(timeout: 3), "five digits were not refused")
        shot(app, "account-second-key")
        field.tap(); field.typeText("6")
        app.buttons["Confirm"].tap()

        XCTAssertTrue(on.waitForExistence(timeout: 5), "the section does not say the step is on")
        XCTAssertTrue(on.label.contains("Two-step sign-in is on"), "the on row does not say so: \(on.label)")
        XCTAssertTrue(on.label.contains("From now on, signing in asks for the email code and then a code from your authenticator app."), "the words for an authenticator are missing: \(on.label)")
        XCTAssertFalse(app.buttons["account-second-app"].exists, "the offer is still there once the step is on")
        shot(app, "account-second-on")
    }

    // kosmos#8959 slice B1c: the sample lists two passkeys, each with Remove (which asks first, in the page's words), and
    // Add a passkey; and one sign-in from a new place, with Not me (which asks first). A sample never asks Kosmos+ or
    // Apple's sheet, so Add shows the page's "Passkey added." and nothing is removed or signed out.
    func testPasskeysAndNewPlaces() {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "account"]
        app.launch()
        defer { app.terminate() }
        let row = app.buttons["settings-account"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Your Kosmos+ account row in Settings")
        untilDone(6, { row.isHittable }) { app.swipeUp() }
        row.tap()
        XCTAssertTrue(app.navigationBars["Kosmos+ account"].waitForExistence(timeout: 10), "the native account screen did not open")

        let add = app.buttons["account-passkey-add"]
        // Slice B2: the plan section above the computers pushes Passkeys below the first screen of a lazy List, so it is
        // scrolled to before it is waited for (measured: the UI run of 5bdbe0e141 failed here, light and dark).
        let passkeys = app.staticTexts["Passkeys"]
        _ = passkeys.waitForExistence(timeout: 5)
        reveal(app, passkeys)
        XCTAssertTrue(passkeys.waitForExistence(timeout: 10), "no Passkeys section")
        // A List builds its rows only near the screen, so scroll until Add shows (it is below the fold).
        reveal(app, add)
        noSelling(app, "passkeys")
        XCTAssertTrue(add.exists, "no Add a passkey")
        let removeRow = app.buttons["account-passkey-remove-sample-1"]
        reveal(app, removeRow)   // review 4: scrolling to Add can leave the first row unbuilt
        XCTAssertTrue(removeRow.exists && app.buttons["account-passkey-remove-sample-2"].exists, "a passkey is listed without Remove")
        XCTAssertTrue(removeRow.label.hasPrefix("Remove iPhone, added "), "Remove does not say which passkey, dated: \(removeRow.label)")
        XCTAssertTrue(app.staticTexts["Not used yet."].exists || app.staticTexts.containing(NSPredicate(format: "label ENDSWITH 'Not used yet.'")).count == 1,
                      "the never-used passkey does not say so")
        shot(app, "account-passkeys")

        removeRow.tap()
        let question = app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'Remove iPhone, added ' AND label CONTAINS 'If it is saved on this iPhone, also delete it in'")).firstMatch
        XCTAssertTrue(question.waitForExistence(timeout: 5), "Remove does not ask first, naming the passkey and where a saved one is deleted")
        shot(app, "account-passkey-remove")
        closeDialog(app)
        // Review 1: the dialog's own button is also "Remove iPhone", so what proves it closed is its question gone, and
        // what proves nothing was removed is no "Passkey removed." (a sample run removes nothing either way).
        XCTAssertTrue(question.waitForNonExistence(timeout: 5), "the remove dialog did not close")
        XCTAssertFalse(app.staticTexts["Passkey removed."].exists, "closing the dialog removed the passkey")
        reveal(app, add)

        add.tap()
        XCTAssertTrue(app.staticTexts["Passkey added."].waitForExistence(timeout: 5), "Add does not say the passkey was added")

        let notMe = app.buttons["account-not-me-np-1"]
        reveal(app, notMe)
        noSelling(app, "sign-ins from new places")
        XCTAssertTrue(notMe.exists, "the new place has no Not me")
        XCTAssertTrue(notMe.label.hasPrefix("Not me: sign out everywhere, for the sign-in "), "Not me does not say which sign-in: \(notMe.label)")
        XCTAssertTrue(app.staticTexts["Safari on a Mac"].exists, "the new place is not listed")
        shot(app, "account-new-places")
        notMe.tap()
        XCTAssertTrue(app.staticTexts["This signs your account out everywhere, this iPhone included."].waitForExistence(timeout: 5),
                      "Not me does not ask first")
        shot(app, "account-not-me")
        closeDialog(app)
        XCTAssertTrue(app.staticTexts["This signs your account out everywhere, this iPhone included."].waitForNonExistence(timeout: 5),
                      "the Not me dialog did not close")
        XCTAssertTrue(app.navigationBars["Kosmos+ account"].exists, "closing the dialog left the account screen")
    }

    /// Closes a confirmation dialog without choosing. On a phone with a newer iOS the dialog is a popover with no Cancel
    /// button (it closes by a tap outside), so its dismiss region is tapped when there is no Cancel.
    private func closeDialog(_ app: XCUIApplication) {
        let cancel = app.buttons["Cancel"]
        if cancel.exists { cancel.tap(); return }
        let outside = app.otherElements["PopoverDismissRegion"]
        if outside.exists { outside.tap(); return }
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.02)).tap()
    }

    // kosmos#11801: the Email address section, walked through the sample (no network): Change, a new address, Send a
    // code, the code, Change my email address; the row then shows the new address. The sent line names the address
    // and the page's taken-address clause, and no minutes (Josh's simplification ruling).
    func testEmailChangeSample() {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "account"]
        app.launch()
        defer { app.terminate() }
        let row = app.buttons["settings-account"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Your Kosmos+ account row in Settings")
        untilDone(6, { row.isHittable }) { app.swipeUp() }
        row.tap()
        XCTAssertTrue(app.navigationBars["Kosmos+ account"].waitForExistence(timeout: 10), "the native account screen did not open")

        let now = app.staticTexts["account-email-now"]
        XCTAssertTrue(now.waitForExistence(timeout: 10), "no Email address section")
        XCTAssertEqual(now.label, "ada@example.com", "the section does not show the account's address")
        let change = app.buttons["account-email-change"]
        reveal(app, change)
        XCTAssertEqual(change.label, "Change email address", "Change does not say what it changes")
        change.tap()

        let field = app.textFields["account-email-new"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "Change did not open the address step")
        field.tap()
        field.typeText("ada.new@example.com")
        let send = app.buttons["account-email-send"]
        reveal(app, send)
        send.tap()

        let sent = app.staticTexts["account-email-sent"]
        XCTAssertTrue(sent.waitForExistence(timeout: 5), "Send a code did not move to the code step")
        XCTAssertEqual(sent.label, "We sent a code to ada.new@example.com, unless another Kosmos+ account already uses that address.",
                       "the sent line is not the address and the taken-address clause")
        let code = app.textFields["account-email-code"]
        reveal(app, code)
        code.tap()
        code.typeText("123456")
        shot(app, "account-email-code")
        let go = app.buttons["account-email-go"]
        reveal(app, go)
        go.tap()

        XCTAssertTrue(app.staticTexts["account-email-status"].waitForExistence(timeout: 5), "no line after the change")
        XCTAssertEqual(now.label, "ada.new@example.com", "the row does not show the new address after the change")
        XCTAssertTrue(app.buttons["account-email-change"].exists, "the section did not go back to its first step")
        XCTAssertFalse(app.textFields["account-email-code"].exists, "the code step stayed open after the change")
        shot(app, "account-email-changed")
    }

    /// Scrolls until `element` exists and can be tapped (rows below the fold are not built until they come near).
    private func reveal(_ app: XCUIApplication, _ element: XCUIElement, swipes: Int = 8) {
        untilDone(swipes, { element.exists && element.isHittable }) { app.swipeUp() }
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }
}
