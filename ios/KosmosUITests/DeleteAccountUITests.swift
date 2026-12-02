import XCTest

// kosmos#9725 (Josh 12-02 15:21 and 15:22): the iPhone app deletes nothing. Settings' last row, "Delete Account" with the
// open-outside icon, opens the Kosmos+ website's deletion page in Safari (App Review 5.1.1(v) asks for an entry in the
// app and lets it send people to a website to finish). The first check: the row is below every other row, and tapping
// it brings Safari to the front. The second: back in the app nothing was deleted or signed out, and no delete screen
// opened in the app. Sample run (KOSMOS_SAMPLE_AGENTS=1), so the app itself never asks Kosmos+.
final class DeleteAccountUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "delete"]
        app.launch()
        return app
    }

    private func reachRow(_ app: XCUIApplication) -> XCUIElement {
        let row = app.buttons["settings-delete-account"]
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Delete Account row in Settings")
        for _ in 0..<8 where !row.isHittable { app.swipeUp() }
        XCTAssertTrue(row.isHittable, "the Delete Account row could not be reached")
        return row
    }

    func testDeleteAccountIsTheLastRowAndOpensTheWebsite() {
        let app = launch()
        defer { app.terminate() }
        let row = reachRow(app)
        XCTAssertTrue(row.staticTexts["Delete Account"].exists, "the row does not read Delete Account")
        XCTAssertTrue(app.staticTexts["Opens the Kosmos+ website, where you confirm with a code we email you."].exists,
                      "the line saying it opens the website is missing")
        // The very bottom: below the About credit, the section that was last before it.
        let about = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Font Awesome Free")).firstMatch
        XCTAssertTrue(about.exists, "the About credit is not on screen with the row")
        XCTAssertGreaterThan(row.frame.minY, about.frame.maxY, "Delete Account is not below the About section")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "settings-delete-account-row"; shot.lifetime = .keepAlways; add(shot)

        row.tap()
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 20), "tapping Delete Account did not open the website in Safari")
        XCTAssertFalse(app.textFields["delete-email"].exists, "a delete screen opened inside the app")
    }

    func testOpeningTheWebsiteDeletesNothingHere() {
        let app = launch()
        defer { app.terminate() }
        reachRow(app).tap()
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 20), "Safari did not open")
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10), "the app did not come back")
        // Still signed in, on the same Settings: the account rows are there and no delete screen is.
        let account = app.buttons["settings-account"]
        for _ in 0..<8 where !account.exists { app.swipeDown() }
        XCTAssertTrue(account.waitForExistence(timeout: 10), "the account row is gone: the app signed out or deleted")
        XCTAssertTrue(app.buttons["settings-sign-out"].exists, "Sign out is gone: the app is no longer signed in")
        XCTAssertFalse(app.textFields["delete-email"].exists, "a delete screen opened inside the app")
    }
}
