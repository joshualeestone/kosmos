import XCTest

/// kosmos#9670 slice 3: Settings, Kosmos+ lists each computer and whether it allowed this iPhone, with Ask on one that has
/// not (the sign-in list's "ask them again later in Settings, Kosmos+"). Drawn from the sample (KOSMOS_SAMPLE_COMPUTERS=1,
/// a Debug build): Annex said no, Attic offline, Studio Mac not allowed yet, tmnt allowed.
final class SettingsComputersUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testEachComputerSaysWhetherItAllowedAndAsksOne() {
        for dark in [false, true] {
            let app = XCUIApplication()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "plus",
                                     "KOSMOS_SAMPLE_COMPUTERS": "1"]
            app.launchArguments += ["-AppleInterfaceStyle", dark ? "Dark" : "Light"]
            app.launch()
            let look = dark ? "dark" : "light"
            let said = ["Annex": "Annex, Said no", "Attic": "Attic, Offline", "Studio Mac": "Studio Mac, Not allowed yet", "tmnt": "tmnt, Allowed"]
            for (name, words) in said {
                let row = app.descendants(matching: .any)["settings-computer-\(name)"]
                XCTAssertTrue(row.waitForExistence(timeout: 20), "\(look): no row for \(name)")
                XCTAssertEqual(row.label, words, "\(look): \(name)'s row says the wrong thing")
            }
            // Ask only where it can do something: not offline, not already allowed.
            XCTAssertTrue(app.buttons["settings-ask-Studio Mac"].exists, "\(look): no Ask on a computer not allowed yet")
            XCTAssertTrue(app.buttons["settings-ask-Annex"].exists, "\(look): no Ask on a computer that said no")
            XCTAssertFalse(app.buttons["settings-ask-Attic"].exists, "\(look): Ask on an offline computer")
            XCTAssertFalse(app.buttons["settings-ask-tmnt"].exists, "\(look): Ask on a computer that already allowed")
            let ask = app.buttons["settings-ask-Studio Mac"]
            XCTAssertGreaterThanOrEqual(ask.frame.height, 44, "\(look): Ask is under 44 pt tall: \(ask.frame)")
            XCTAssertFalse(app.staticTexts["settings-allow-code"].exists, "\(look): a code shows before anything is asked")
            let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "settings-computers-" + look; shot.lifetime = .keepAlways; add(shot)

            ask.tap()
            let row = app.descendants(matching: .any)["settings-computer-Studio Mac"]
            let asking = NSPredicate(format: "label == %@", "Studio Mac, Press Allow on Studio Mac.")
            expectation(for: asking, evaluatedWith: row)
            waitForExpectations(timeout: 5)
            XCTAssertTrue(app.descendants(matching: .any)["settings-allow-code"].exists, "\(look): no code while a computer is asked")
            XCTAssertEqual(app.descendants(matching: .any)["settings-allow-code"].label, "Code Q R - R X", "\(look): the code is read a character at a time")
            XCTAssertFalse(app.buttons["settings-ask-Annex"].exists, "\(look): a second Ask while one computer is asked")
            let after = XCTAttachment(screenshot: app.screenshot()); after.name = "settings-computers-asking-" + look; after.lifetime = .keepAlways; add(after)
            app.terminate()
        }
    }
}
