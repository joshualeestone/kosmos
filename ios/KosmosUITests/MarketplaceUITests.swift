import XCTest

/// kosmos#11471: New agent opens the marketplace when the board's switch is on. Drawn from the sample
/// (KOSMOS_SAMPLE_NEWAGENT=market..., a Debug build) with the repo's own web/market-layout.json and web/market-art, read
/// from disk through KOSMOS_SAMPLE_MARKET_DIR, so the shots show the real layout and art.
final class MarketplaceUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// The repo's web/ folder: this file is ios/KosmosUITests/MarketplaceUITests.swift.
    private var webDir: String {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("web").path
    }

    private func launch(_ screen: String, dark: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_NEWAGENT": screen, "KOSMOS_SAMPLE_MARKET_DIR": webDir]
        app.launchArguments += ["-AppleInterfaceStyle", dark ? "Dark" : "Light"]
        app.launch()
        return app
    }

    /// Mona Lisa (m16854): "Module" is gone as a word everywhere a person reads it.
    private func noModule(_ app: XCUIApplication, _ screen: String) {
        let module = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", "module"))
        XCTAssertEqual(module.count, 0, "\(screen): the word Module is shown")
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = "design-shot-marketplace-" + name; s.lifetime = .keepAlways; add(s)
    }

    func testTheMarketplaceShowsBothSidesAndAnAgentsPage() {
        XCTAssertTrue(FileManager.default.fileExists(atPath: webDir + "/market-layout.json"), "no layout file at \(webDir)")
        for dark in [false, true] {
            let look = dark ? "dark" : "light"

            var app = launch("market", dark: dark)
            XCTAssertTrue(app.buttons["Teams"].waitForExistence(timeout: 20), "\(look): no Teams | Single agents switch")
            XCTAssertTrue(app.descendants(matching: .any)["market-item-month-end-close"].waitForExistence(timeout: 5), "\(look): the featured team is not on the first shelf")
            XCTAssertTrue(app.buttons["market-build-team"].exists || app.descendants(matching: .any)["market-build-team"].exists, "\(look): no Build my own team")
            noModule(app, "\(look) Teams")
            shot(app, "teams-" + look)
            app.terminate()

            app = launch("marketsingle", dark: dark)
            XCTAssertTrue(app.descendants(matching: .any)["market-category-Finance"].waitForExistence(timeout: 20), "\(look): no Finance category on the Single agents side")
            XCTAssertTrue(app.descendants(matching: .any)["market-build-agent"].exists, "\(look): no Build my own agent")
            noModule(app, "\(look) Single agents")
            shot(app, "single-" + look)
            app.terminate()

            app = launch("marketfinance", dark: dark)
            XCTAssertTrue(app.descendants(matching: .any)["market-item-role:bookkeeper"].waitForExistence(timeout: 20), "\(look): the Finance page does not list the Bookkeeper")
            XCTAssertTrue(app.descendants(matching: .any)["market-item-invoice-reader"].exists, "\(look): the Finance page does not list its single agents")
            noModule(app, "\(look) Finance")
            shot(app, "finance-" + look)
            app.terminate()

            // Mona Lisa (m16854): Add skips the old role screen, so the role's caution shows on its page, before Add.
            app = launch("marketagent", dark: dark)
            let caution = app.descendants(matching: .any)["market-caution"]
            XCTAssertTrue(caution.waitForExistence(timeout: 20), "\(look): the Bookkeeper's caution is not shown before Add")
            XCTAssertTrue(caution.label.contains("Not an accountant"), "\(look): the caution says \(caution.label)")
            let add = app.buttons["market-add"]
            XCTAssertTrue(add.exists, "\(look): no Add this agent")
            XCTAssertLessThan(caution.frame.minY, add.frame.minY, "\(look): the caution is not above Add")
            shot(app, "agent-" + look)
            add.tap()
            XCTAssertTrue(app.staticTexts["Set up your agent"].waitForExistence(timeout: 10)
                          || app.navigationBars["Set up your agent"].waitForExistence(timeout: 1), "\(look): Add did not open Set up your agent")
            app.terminate()
        }
    }
}
