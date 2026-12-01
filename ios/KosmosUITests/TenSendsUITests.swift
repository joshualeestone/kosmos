import XCTest

// kosmos#7420 (build 79; Josh 12-01 13:44 on build 78: "every send goes blank"): ten sends in a row in a long chat of varied
// messages, on the UIKit list (the default from build 79). After each send its message is on screen, and still on screen
// once the send has settled (the post answered, the Mac's row read). The UIKit arm only (ui-sample.sh --uikit): the lazy
// list is the one that went blank, and this checks the list that replaces it. Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1.
final class TenSendsUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    func testTenSendsInALongChatEachStaysOnScreen() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "varied",
                                 "KOSMOS_SAMPLE_SEND_SLOW": "1"]
        UIKitListArm.set(app)
        app.launch()
        UIKitListArm.assertDrawn(app)
        let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 30), "no message box")
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        Thread.sleep(forTimeInterval: 1.5)   // the keyboard's own move has finished
        let send = app.buttons["composer-send"]
        for i in 1...10 {
            // Distinct words per send: "Send 1 here" never matches inside "Send 10 here".
            let words = "Send \(i) here"
            box.typeText(words)
            XCTAssertTrue(send.waitForExistence(timeout: 5), "send \(i): no send button")
            send.tap()
            let mine = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
            XCTAssertTrue(mine.waitForExistence(timeout: 10), "send \(i): the sent message never appeared")
            XCTAssertTrue(mine.isHittable, "send \(i): the sent message is not on screen")
            Thread.sleep(forTimeInterval: 2)   // past the sample's 1 s answer and the read after it
            XCTAssertTrue(mine.exists && mine.isHittable, "send \(i): the sent message left the screen as the send settled")
        }
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "ten-sends-uikit"; shot.lifetime = .keepAlways; add(shot)
    }
}
