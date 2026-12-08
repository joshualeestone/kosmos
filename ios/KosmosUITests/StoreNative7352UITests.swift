import XCTest

// LOCAL ONLY (kosmos#7352 App Store frames by Mona Lisa, 11-17). Never committed.
// Shoots the NATIVE app's own screens on its built-in sample board (KOSMOS_SAMPLE_AGENTS), the screens TestFlight shows.
final class StoreNative7352UITests: XCTestCase {
    func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
        let t = XCTAttachment(string: app.debugDescription)
        t.name = name + "-tree"
        t.lifetime = .keepAlways
        add(t)
    }

    func tab(_ app: XCUIApplication, _ name: String) -> Bool {
        let b = app.tabBars.buttons[name]
        guard b.waitForExistence(timeout: 10) else { return false }
        b.tap()
        sleep(3)
        return true
    }

    func testStoreScreens() throws {
        let app = XCUIApplication()
        app.launchEnvironment["KOSMOS_SAMPLE_AGENTS"] = "1"
        app.launchEnvironment["KOSMOS_SAMPLE_STARS"] = "cleo,hana,ivy"
        app.launchEnvironment["KOSMOS_SHOT_AVATARS"] = "/Users/agent1/work/design-shots/appstore-1117/avatars"
        app.launch()
        sleep(5)
        shot(app, "00-launch")
        if tab(app, "Agents") { shot(app, "01-agents") }
        // an agent with a question: the sample's Cleo, if listed; else the first agent cell
        let cleo = app.staticTexts["Splinter"]
        if cleo.waitForExistence(timeout: 5) { cleo.tap() } else { app.cells.firstMatch.tap() }
        sleep(4)
        shot(app, "02-chat")
        // the agent's own page, AI Settings part (the info button at the top right of the chat)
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
        if tab(app, "Today") { shot(app, "03-today") }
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
}
