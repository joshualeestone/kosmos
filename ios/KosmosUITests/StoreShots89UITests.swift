import XCTest

// THROWAWAY (App Store frames after App Review refused build 89 for missing screenshots; Mona Lisa 2026-12-09).
// Branch storeshots-89 only, never merged. The 12-03 frames' tree and names (kosmos#7352 apply-names), with every
// agent picture a made-up person (Josh 2026-12-09 18:22), loaded from KOSMOS_SHOT_AVATARS. Each screen is written as a
// PNG to STORE_SHOTS_DIR as well as attached.
final class StoreShots89UITests: XCTestCase {
    override func setUp() { continueAfterFailure = true }

    func shot(_ app: XCUIApplication, _ name: String) {
        let png = app.screenshot().pngRepresentation
        let a = XCTAttachment(data: png, uniformTypeIdentifier: "public.png"); a.name = name; a.lifetime = .keepAlways; add(a)
        let t = XCTAttachment(string: app.debugDescription); t.name = name + "-tree"; t.lifetime = .keepAlways; add(t)
        if let dir = ProcessInfo.processInfo.environment["STORE_SHOTS_DIR"], !dir.isEmpty {
            try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
            try? png.write(to: URL(fileURLWithPath: dir + "/" + name + ".png"))
            try? app.debugDescription.write(toFile: dir + "/" + name + "-tree.txt", atomically: true, encoding: .utf8)
        }
    }

    func tab(_ app: XCUIApplication, _ name: String) -> Bool {
        let b = app.tabBars.buttons[name]
        guard b.waitForExistence(timeout: 10) else { return false }
        b.tap(); sleep(3); return true
    }

    func launch(_ extra: [String: String] = [:]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_AGENTS"] = "1"
        app.launchEnvironment["KOSMOS_SAMPLE_STARS"] = "cleo,hana,ivy"
        let env = ProcessInfo.processInfo.environment
        if let dir = env["STORE_SHOTS_DIR"] { app.launchEnvironment["STORE_SHOTS_DIR"] = dir }
        if let av = env["KOSMOS_SHOT_AVATARS"] { app.launchEnvironment["KOSMOS_SHOT_AVATARS"] = av }
        for (k, v) in extra { app.launchEnvironment[k] = v }
        app.launch(); sleep(5); return app
    }

    func testAStoreScreens() throws {
        let app = launch()
        shot(app, "00-launch")
        if tab(app, "Agents") { shot(app, "01-agents") }
        let cleo = app.staticTexts["Splinter"]
        if cleo.waitForExistence(timeout: 5) { cleo.tap() } else { app.cells.firstMatch.tap() }
        sleep(4)
        shot(app, "02-chat")
        let info = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'profile and AI settings'")).firstMatch
        if info.waitForExistence(timeout: 5) {
            info.tap(); sleep(3)
            let ai = app.buttons["AI Settings"]
            if ai.waitForExistence(timeout: 5) { ai.tap(); sleep(2) }
            shot(app, "02b-ai-settings")
            if app.navigationBars.buttons.firstMatch.exists { app.navigationBars.buttons.firstMatch.tap(); sleep(2) }
            if app.buttons["Done"].exists { app.buttons["Done"].tap(); sleep(2) }
        }
        if app.navigationBars.buttons.firstMatch.exists { app.navigationBars.buttons.firstMatch.tap(); sleep(2) }
        if tab(app, "Projects") {
            shot(app, "04-projects")
            let proj = app.staticTexts["Spring catalogue"]
            if proj.waitForExistence(timeout: 5) {
                proj.tap(); sleep(4); shot(app, "05-project-room")
                let back = app.navigationBars.buttons.firstMatch
                if back.exists { back.tap() } else { app.buttons.element(boundBy: 0).tap() }
                sleep(2)
            }
        }
        if tab(app, "Tasks") { shot(app, "06-tasks") }
        if tab(app, "Settings") { shot(app, "07-settings") }
    }

    func testBPicker() throws {
        let app = launch(["KOSMOS_SAMPLE_OPEN": "cleo", "KOSMOS_SAMPLE_INFO": "ai"])
        let info = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'profile and AI settings'")).firstMatch
        if !app.buttons["AI Settings"].exists, info.waitForExistence(timeout: 5) { info.tap(); sleep(3) }
        let ai = app.buttons["AI Settings"]
        if ai.waitForExistence(timeout: 5) { ai.tap(); sleep(2) }
        var pick = app.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] 'Switch to'")).firstMatch
        var tries = 0
        while !(pick.exists && pick.isHittable) && tries < 6 { app.swipeUp(); sleep(1); tries += 1
            pick = app.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] 'Switch to'")).firstMatch }
        shot(app, "p1-section")
        if pick.exists { pick.tap(); sleep(2) }
        shot(app, "09-pick")
    }
}
