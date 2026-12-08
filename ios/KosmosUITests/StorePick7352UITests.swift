import XCTest

// LOCAL ONLY (kosmos#7352 frame 5, Mona Lisa 11-17). Never committed.
// The agent's AI Settings on the built-in sample board, with the "Switch to" provider picker opened.
final class StorePick7352UITests: XCTestCase {
    func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
        let t = XCTAttachment(string: app.debugDescription); t.name = name + "-tree"; t.lifetime = .keepAlways; add(t)
    }
    func testPicker() throws {
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_AGENTS"] = "1"
        app.launchEnvironment["KOSMOS_SAMPLE_OPEN"] = "cleo"
        app.launchEnvironment["KOSMOS_SAMPLE_INFO"] = "ai"
        app.launchEnvironment["KOSMOS_SAMPLE_STARS"] = "cleo,hana,ivy"
        app.launchEnvironment["KOSMOS_SHOT_AVATARS"] = "/Users/agent1/work/design-shots/appstore-1117/avatars"
        app.launch()
        sleep(6)
        shot(app, "p0-open")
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
        shot(app, "p2-menu")
    }
}
