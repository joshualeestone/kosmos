import XCTest
import UIKit

/// kosmos#11471: New agent opens the marketplace when the board's switch is on. Drawn from the sample
/// (KOSMOS_SAMPLE_NEWAGENT=market..., a Debug build) with the repo's own web/market-layout.json and web/market-art, read
/// from disk through KOSMOS_SAMPLE_MARKET_DIR, so the shots show the real layout and art.
final class MarketplaceUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    /// The repo's web/ folder. ui-sample.sh names it for this run (TEST_RUNNER_KOSMOS_MARKET_WEB), as the tests can be
    /// built on another runner at another path; a run from Xcode falls back to this file's place in the repo.
    private var webDir: String {
        if let dir = ProcessInfo.processInfo.environment["KOSMOS_MARKET_WEB"], !dir.isEmpty { return dir }
        return URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("web").path
    }

    private func launch(_ screen: String, dark: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_NEWAGENT": screen, "KOSMOS_SAMPLE_MARKET_DIR": webDir]
        app.launchEnvironment["KOSMOS_SAMPLE_THEME"] = dark ? "dark" : "light"   // as DesignShotsUITests: the system's own setting did nothing on CI
        app.launch()
        return app
    }

    /// Mona Lisa (m16854): "Module" is gone as a word everywhere a person reads it.
    private func noModule(_ app: XCUIApplication, _ screen: String) {
        let module = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", "module"))
        XCTAssertEqual(module.count, 0, "\(screen): the word Module is shown")
    }

    /// The mean brightness of the picture's top half, 0 to 1, as DesignShotsUITests reads it, so a shot named dark is dark.
    private func brightness(_ image: UIImage) -> CGFloat? {
        guard let whole = image.cgImage, whole.height >= 2,
              let cg = whole.cropping(to: CGRect(x: 0, y: 0, width: whole.width, height: whole.height / 2)),
              let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        let n = 16
        var px = [UInt8](repeating: 0, count: n * n * 4)
        guard let ctx = CGContext(data: &px, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: space,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.interpolationQuality = .high
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: n, height: n))
        var sum: CGFloat = 0
        for i in 0..<(n * n) { sum += 0.2126 * CGFloat(px[i * 4]) + 0.7152 * CGFloat(px[i * 4 + 1]) + 0.0722 * CGFloat(px[i * 4 + 2]) }
        return sum / CGFloat(n * n) / 255
    }

    /// Checked on the Finance page, a list on the ground colour; the other screens open on pictures, whose own colours
    /// would decide the reading.
    private func assertTheme(_ app: XCUIApplication, dark: Bool, _ screen: String) {
        guard let b = brightness(app.screenshot().image) else { return XCTFail("\(screen): the picture could not be read") }
        if dark { XCTAssertLessThan(b, 0.5, "\(screen): the picture named dark is not dark (mean brightness \(b))") }
        else { XCTAssertGreaterThan(b, 0.5, "\(screen): the picture named light is not light (mean brightness \(b))") }
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = "design-shot-marketplace-" + name; s.lifetime = .keepAlways; add(s)
    }

    /// Mona Lisa (m16932): the page's title is on screen in the top bar, on the bar's own row beside its first button (Cancel,
    /// or Back on a category). Run 50541253207 drew a large title that kosmosSolidTopBar() hid at rest, leaving an empty band
    /// under Cancel; a large title sits below that row, so this fails on that layout as well as on a missing title.
    private func assertTitleInBar(_ app: XCUIApplication, _ title: String, _ screen: String) {
        let bar = app.navigationBars[title]
        XCTAssertTrue(bar.waitForExistence(timeout: 5), "\(screen): no top bar titled \"\(title)\"")
        let text = bar.staticTexts[title].firstMatch
        XCTAssertTrue(text.exists, "\(screen): the top bar does not show \"\(title)\"")
        let first = bar.buttons.firstMatch
        XCTAssertTrue(first.exists, "\(screen): the top bar has no Cancel or Back")
        XCTAssertGreaterThan(text.frame.height, 0, "\(screen): the \"\(title)\" title has no height")
        XCTAssertLessThan(abs(text.frame.midY - first.frame.midY), 12,
                          "\(screen): the \"\(title)\" title is not on the bar's row beside \(first.label) (a large title, which the solid bar hides at rest)")
    }

    /// The darkest and the brightest pixel inside the bar's title, 0 to 1 (Mona Lisa m17015). Run 50555274785 drew the title
    /// near-white on the light bar after a scroll; it is ink on light and light on dark, so light's darkest pixel is dark and
    /// dark's brightest pixel is bright, at rest and while the page scrolls.
    private func assertTitleInk(_ app: XCUIApplication, _ title: String, dark: Bool, _ screen: String) {
        let text = app.navigationBars[title].staticTexts[title].firstMatch
        XCTAssertTrue(text.exists, "\(screen): the top bar does not show \"\(title)\"")
        let image = app.screenshot().image
        guard let whole = image.cgImage, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return XCTFail("\(screen): the picture could not be read") }
        let f = text.frame, k = image.scale
        let box = CGRect(x: f.minX * k, y: f.minY * k, width: f.width * k, height: f.height * k).integral
            .intersection(CGRect(x: 0, y: 0, width: whole.width, height: whole.height))
        guard !box.isEmpty, let cg = whole.cropping(to: box) else { return XCTFail("\(screen): the title \(f) is not on the picture") }
        let w = cg.width, h = cg.height
        var px = [UInt8](repeating: 0, count: w * h * 4)
        guard let ctx = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: space,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return XCTFail("\(screen): the title could not be read") }
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        var lo: CGFloat = 1, hi: CGFloat = 0
        for i in 0..<(w * h) {
            let l = (0.2126 * CGFloat(px[i * 4]) + 0.7152 * CGFloat(px[i * 4 + 1]) + 0.0722 * CGFloat(px[i * 4 + 2])) / 255
            lo = min(lo, l); hi = max(hi, l)
        }
        if dark { XCTAssertGreaterThan(hi, 0.65, "\(screen): the \"\(title)\" title is not light on the dark bar (brightest \(hi))") }
        else { XCTAssertLessThan(lo, 0.35, "\(screen): the \"\(title)\" title is not dark on the light bar (darkest \(lo))") }
    }

    /// Waits until the row stops moving: two reads of its frame a quarter second apart agree, for up to 5 seconds.
    private func waitForScrollToStop(_ row: XCUIElement) {
        var last = row.frame
        for _ in 0..<20 {
            Thread.sleep(forTimeInterval: 0.25)
            let now = row.frame
            if now == last { return }
            last = now
        }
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
            assertTitleInBar(app, "New agent", "\(look) Teams")
            shot(app, "teams-" + look)
            assertTitleInk(app, "New agent", dark: dark, "\(look) Teams")
            // Splinter (12-19): the page's foot, Build my own team (and Build a swarm, on a board with swarms), then Import.
            let importRow = app.buttons["market-import"]
            for _ in 0..<8 where !(importRow.exists && importRow.frame.maxY < app.frame.maxY - 40) { app.swipeUp() }
            XCTAssertTrue(importRow.exists && importRow.frame.maxY < app.frame.maxY - 40, "\(look): Import existing agent is not on the page")
            let buildRow = app.buttons["market-build-team"]
            XCTAssertLessThan(buildRow.frame.minY, importRow.frame.minY, "\(look): Import is not under Build my own team")
            // Mona Lisa (m17015): two pictures of the foot, one straight after the last swipe and one once the page has
            // stopped, and the title is drawn in its own colour in both.
            shot(app, "foot-" + look)
            assertTitleInk(app, "New agent", dark: dark, "\(look) foot, just after the swipe")
            waitForScrollToStop(importRow)
            shot(app, "foot-settled-" + look)
            assertTitleInk(app, "New agent", dark: dark, "\(look) foot, once the page stopped")
            app.terminate()

            app = launch("marketsingle", dark: dark)
            XCTAssertTrue(app.descendants(matching: .any)["market-category-Finance"].waitForExistence(timeout: 20), "\(look): no Finance category on the Single agents side")
            XCTAssertTrue(app.descendants(matching: .any)["market-build-agent"].exists, "\(look): no Build my own agent")
            noModule(app, "\(look) Single agents")
            assertTitleInBar(app, "New agent", "\(look) Single agents")
            shot(app, "single-" + look)
            assertTitleInk(app, "New agent", dark: dark, "\(look) Single agents")
            app.terminate()

            app = launch("marketfinance", dark: dark)
            XCTAssertTrue(app.descendants(matching: .any)["market-item-role:bookkeeper"].waitForExistence(timeout: 20), "\(look): the Finance page does not list the Bookkeeper")
            XCTAssertTrue(app.descendants(matching: .any)["market-item-invoice-reader"].exists, "\(look): the Finance page does not list its single agents")
            noModule(app, "\(look) Finance")
            assertTitleInBar(app, "Finance", "\(look) Finance")
            assertTheme(app, dark: dark, "\(look) Finance")
            shot(app, "finance-" + look)
            assertTitleInk(app, "Finance", dark: dark, "\(look) Finance")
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

    /// kosmos#11584: a team chosen after an import is not made under the imported file's provider. The sample file
    /// (KOSMOS_SAMPLE_IMPORT=1) names OpenAI: Set up shows OpenAI (the control: the file's pick did arrive), then back in
    /// the store a team is chosen, and the team screen shows the person's own provider again (Claude, the sample default).
    func testATeamChosenAfterAnImportDropsTheFilesProvider() {
        for dark in [false, true] {
            let look = dark ? "dark" : "light"
            let app = XCUIApplication()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_NEWAGENT": "market", "KOSMOS_SAMPLE_MARKET_DIR": webDir,
                                     "KOSMOS_SAMPLE_IMPORT": "1", "KOSMOS_SAMPLE_THEME": dark ? "dark" : "light"]
            app.launch()
            XCTAssertTrue(app.buttons["Teams"].waitForExistence(timeout: 20), "\(look): the store did not open")
            let importRow = app.buttons["market-import"]
            for _ in 0..<8 where !(importRow.exists && importRow.isHittable) { app.swipeUp() }
            XCTAssertTrue(importRow.exists && importRow.isHittable, "\(look): Import existing agent is not on the page")
            importRow.tap()

            let add = app.buttons["Add to Kosmos, Ledger Helper"]
            XCTAssertTrue(add.waitForExistence(timeout: 10), "\(look): the import screen does not list the sample file")
            assertTheme(app, dark: dark, "\(look) import")
            shot(app, "11584-import-" + look)
            add.tap()
            XCTAssertTrue(app.navigationBars["What should this agent do?"].waitForExistence(timeout: 10),
                          "\(look): Add to Kosmos did not open the role screen")
            let next = app.buttons["Continue"]
            XCTAssertTrue(next.waitForExistence(timeout: 10), "\(look): the role screen has no Continue")
            next.tap()
            // The row is a Menu, which XCTest sees as a button carrying the provider as its value.
            let provider = app.buttons.matching(NSPredicate(format: "label == %@", "Provider")).firstMatch
            XCTAssertTrue(app.navigationBars["Set up your agent"].waitForExistence(timeout: 10), "\(look): Continue did not open Set up")
            for _ in 0..<6 where !(provider.exists && provider.frame.maxY < app.frame.maxY - 120) { app.swipeUp() }   // a list draws its rows as they come on screen
            XCTAssertTrue(provider.exists && provider.frame.maxY < app.frame.maxY - 120, "\(look): Set up's Provider row is not clear of the Create bar")
            // The control: the file's provider did arrive, so the team screen's answer below is a change, not a default.
            XCTAssertEqual(provider.value as? String, "OpenAI (ChatGPT)", "\(look): Set up does not show the file's provider")
            shot(app, "11584-setup-from-file-" + look)

            // Back to the store: the bar's first button is Back on every screen above it (the store's own is Cancel).
            let team = app.buttons.matching(identifier: "market-item-month-end-close").firstMatch
            for _ in 0..<4 where !app.buttons["Teams"].exists {
                let back = app.navigationBars.buttons.firstMatch
                XCTAssertTrue(back.exists, "\(look): no Back on the way to the store")
                back.tap()
                _ = app.buttons["Teams"].waitForExistence(timeout: 3)
            }
            XCTAssertTrue(app.buttons["Teams"].exists, "\(look): Back did not reach the store")
            for _ in 0..<8 where !(team.exists && team.isHittable) { app.swipeDown() }
            XCTAssertTrue(team.exists && team.isHittable, "\(look): the featured team is not on screen")
            team.tap()
            XCTAssertTrue(app.textFields["Controller, Name"].waitForExistence(timeout: 10), "\(look): the team screen did not open")

            let teamProvider = app.buttons.matching(NSPredicate(format: "label == %@", "Provider")).firstMatch
            for _ in 0..<6 where !(teamProvider.exists && teamProvider.frame.maxY < app.frame.maxY - 120) { app.swipeUp() }
            XCTAssertTrue(teamProvider.exists && teamProvider.frame.maxY < app.frame.maxY - 120,
                          "\(look): the team screen's Provider row is not clear of the Create bar")
            XCTAssertEqual(teamProvider.value as? String, "Anthropic / Claude",
                           "\(look): the team was given the imported file's provider")
            shot(app, "11584-team-after-import-" + look)
            app.terminate()
        }
    }

    /// kosmos#11585: a scan the board never finishes ends in a sentence and Try again, never in a Loading mark that stays.
    /// KOSMOS_SAMPLE_IMPORT=scanning answers every ask with {"scanning":true,"importable":[]} through the real search and
    /// its real waits (Market.scanWait). Before the fix (kosmos#11594) this screen stayed on Loading.
    func testAScanThatNeverFinishesEndsInTryAgain() {
        for dark in [false, true] {
            let look = dark ? "dark" : "light"
            let app = XCUIApplication()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_NEWAGENT": "market", "KOSMOS_SAMPLE_MARKET_DIR": webDir,
                                     "KOSMOS_SAMPLE_IMPORT": "scanning", "KOSMOS_SAMPLE_THEME": dark ? "dark" : "light"]
            app.launch()
            XCTAssertTrue(app.buttons["Teams"].waitForExistence(timeout: 20), "\(look): the store did not open")
            let importRow = app.buttons["market-import"]
            for _ in 0..<8 where !(importRow.exists && importRow.isHittable) { app.swipeUp() }
            XCTAssertTrue(importRow.exists && importRow.isHittable, "\(look): Import existing agent is not on the page")
            importRow.tap()

            let sentence = app.staticTexts["Could not scan Documents, Downloads, or Desktop this time."]
            let tryAgain = app.buttons["Try again"]
            let loading = app.descendants(matching: .any)["Loading"]
            XCTAssertTrue(app.navigationBars["Import existing agent"].waitForExistence(timeout: 10), "\(look): the import screen did not open")
            // The control: while the asking goes on, Loading shows and the sentence does not, so the sentence below is the end.
            XCTAssertTrue(loading.waitForExistence(timeout: 5), "\(look): no Loading while the search was still asking")
            XCTAssertFalse(sentence.exists || tryAgain.exists, "\(look): the sentence showed before the asking had ended")
            XCTAssertTrue(sentence.waitForExistence(timeout: 75), "\(look): a scan that never finishes still shows Loading")
            XCTAssertTrue(tryAgain.exists, "\(look): the sentence has no Try again beside it")
            XCTAssertFalse(loading.exists, "\(look): Loading stayed beside the sentence")
            assertTheme(app, dark: dark, "\(look) import ended")
            shot(app, "11585-import-scan-never-finished-" + look)
            app.terminate()
        }
    }
}
