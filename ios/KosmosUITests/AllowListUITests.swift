import XCTest

/// kosmos#9670 (Josh 12-01 20:06): the sign-in's Allow step lists every computer on the account and asks them one by one,
/// a spinner on the one asked and a check mark as each allows; an offline one is marked and never blocks. Drawn from the
/// sample list (KOSMOS_SAMPLE_SIGNIN=allowlist, a Debug build): tmnt allowed, 10102026 asked, Studio Mac waiting, Attic
/// offline. Each appearance keeps a screenshot, for the Mac's request beside it (the shared look, card comment 7332824265).
final class AllowListUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    private func launch(dark: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_SIGNIN"] = "allowlist"
        app.launchArguments += ["-AppleInterfaceStyle", dark ? "Dark" : "Light"]
        app.launch()
        return app
    }

    /// A row's own words for a failure message; reading the label of a row that is not there would fail on its own.
    private func said(_ row: XCUIElement) -> String { row.exists ? "'\(row.label)'" : "a row is missing" }

    func testEveryComputerIsListedAndAskedOneByOne() {
        var spareTaps = 1   // for both appearances together; why is at the tap below (kosmos#11526)
        for dark in [false, true] {
            let app = launch(dark: dark)
            let look = dark ? "dark" : "light"
            XCTAssertTrue(app.staticTexts["Allow this iPhone"].waitForExistence(timeout: 20), "\(look): the Allow list is not showing")
            // Found by its identifier: VoiceOver reads the code a character at a time, so its label is not the code.
            let code = app.staticTexts["allow-code"]
            XCTAssertTrue(code.exists, "\(look): the code to match is not showing")
            XCTAssertEqual(code.label, "Code Q R - R X", "\(look): the code is read a character at a time")
            XCTAssertEqual(app.staticTexts.matching(identifier: "allow-code").count, 1, "\(look): the code shows once, not per computer")
            // Each row says its own state in words; the words, not the icon, are what is checked.
            let rows = ["tmnt": "tmnt, Allowed", "10102026": "10102026, Press Allow on 10102026.",
                        "Studio Mac": "Studio Mac, Waiting", "Attic": "Attic, Offline, ask later"]
            for (name, said) in rows {
                let row = app.otherElements["allow-row-\(name)"].exists ? app.otherElements["allow-row-\(name)"] : app.descendants(matching: .any)["allow-row-\(name)"]
                XCTAssertTrue(row.waitForExistence(timeout: 5), "\(look): no row for \(name)")
                XCTAssertEqual(row.label, said, "\(look): \(name)'s row says the wrong thing")
            }
            // Only the asked computer has Skip, and it is a real target.
            let skip = app.buttons["allow-skip"]
            XCTAssertTrue(skip.exists, "\(look): no Skip on the asked computer")
            XCTAssertEqual(app.buttons.matching(identifier: "allow-skip").count, 1, "\(look): Skip on more than the one being asked")
            // 43.99 and not 44: the frame comes back as a sum of fractions (43.99999999999994 on the pool's run, 12-03).
            XCTAssertGreaterThanOrEqual(skip.frame.height, 43.99, "\(look): Skip is under 44 pt tall: \(skip.frame)")
            // One allowed: Continue is offered as the main button.
            XCTAssertTrue(app.buttons["Continue"].exists, "\(look): no Continue once a computer allowed")
            keep(app, "allowlist-" + look)

            skip.tap()
            let next = app.descendants(matching: .any)["allow-row-Studio Mac"]
            let asked = app.descendants(matching: .any)["allow-row-10102026"]
            func moved() -> Bool {
                XCTWaiter().wait(for: [XCTNSPredicateExpectation(
                    predicate: NSPredicate(format: "label == %@", "Studio Mac, Press Allow on Studio Mac."), object: next)], timeout: 20) == .completed
            }
            // kosmos#11526: on an overloaded simulator iOS can cancel a tap after it has reached the app (1 of 121 recorded
            // on a hosted Mac), and Skip then rightly does nothing. So one tap may be made again, in the whole test: a Skip
            // that always needs two taps needs them in both appearances, and still fails. One that loses a single tap a
            // run passes, and only the UI-NOTE shows it (ui-sample.sh prints it, ui-flaky-count.sh counts it). Only while
            // both rows are unchanged, so a tap that did work is not followed by one on the next computer's Skip
            // (a tap landing between that look and the second tap would fail this test, not pass it).
            var done = moved()
            if !done, spareTaps > 0, asked.exists, asked.label == rows["10102026"], next.exists, next.label == rows["Studio Mac"] {
                spareTaps -= 1
                print("UI-NOTE kosmos#11526 \(look): nothing moved 20 s after a tap on Skip; tapping once more")
                skip.tap()
                done = moved()
            }
            XCTAssertTrue(done, "\(look): the asking did not move on 20 s after a tap on Skip (\(spareTaps) spare left). 10102026: \(said(asked)). Studio Mac: \(said(next)).")
            XCTAssertEqual(app.descendants(matching: .any)["allow-row-10102026"].label, "10102026, Skipped",
                           "\(look): the skipped computer is not marked Skipped")
            XCTAssertEqual(app.descendants(matching: .any)["allow-row-Attic"].label, "Attic, Offline, ask later",
                           "\(look): the offline computer was asked after a Skip")
            keep(app, "allowlist-after-skip-" + look)
            app.terminate()
        }
    }

    /// A sign-in refused before and asked again shows the same list, not the old one-computer screen.
    func testAskedAgainShowsTheList() {
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_SIGNIN"] = "deniedlist"
        app.launch()
        XCTAssertTrue(app.staticTexts["Allow this iPhone"].waitForExistence(timeout: 20), "the asked-again step does not show the list")
        XCTAssertFalse(app.staticTexts["Your computer said no"].exists, "the asked-again step still shows the old screen")
        XCTAssertTrue(app.descendants(matching: .any)["allow-row-Studio Mac"].exists, "the asked-again list has no rows")
        keep(app, "allowlist-asked-again")
    }
}
