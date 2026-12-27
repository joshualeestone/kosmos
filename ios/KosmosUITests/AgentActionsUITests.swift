import XCTest

// kosmos#8955: the agent page's AI Settings restart and remove the agent on the phone, each through its own confirmation,
// instead of sending the person to the board. Opt-in, with TEST_RUNNER_KOSMOS_UI_PLUS=1, as ProjectInfoUITests is; CI runs
// it in ios/tools/ui-sample.sh's lazy arm (2/3 since kosmos#11896). The screenshots are kept for design review on a run that keeps its
// bundle. The sample board has no computer, so no restart or removal is ever sent: both dialogs are answered with their
// harmless button.
final class AgentActionsUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = name; s.lifetime = .keepAlways; add(s)
    }

    // The harmless answer: its own button where the system draws one (an action sheet before iOS 26), else the
    // popover's outside region (UIKit names it PopoverDismissRegion), so the tap lands on no control behind it.
    private func leaveRunning(_ app: XCUIApplication, _ label: String) {
        let keep = app.buttons[label]
        if keep.exists { keep.tap(); return }
        let region = app.otherElements["PopoverDismissRegion"]
        XCTAssertTrue(region.waitForExistence(timeout: 3), "neither \(label) nor a popover outside to tap")
        region.tap()
    }

    func testRestartAndRemoveAskFirstOnThePhone() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_INFO": "ai"]
        app.launch()
        let restart = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Fresh start: Restart: stop and start '")).firstMatch
        // AI Settings opens at its top; the fresh start is below the fold, and the list builds only the rows on screen.
        // The sample opens the page itself a moment after the chat; when it has not, the chat's info button does.
        if !app.staticTexts["Runs on"].waitForExistence(timeout: 10) {
            // kosmos#10800: the profile is in the chat's "..." menu (the name opens it too).
            BarMenu.choose(app, more: BarMenu.chatMore(app), item: "Profile and AI settings")
            let ai = app.buttons["AI Settings"]
            if ai.waitForExistence(timeout: 5) { ai.tap() }
        }
        XCTAssertTrue(app.staticTexts["Runs on"].waitForExistence(timeout: 10), "AI Settings did not open")
        untilDone(4, { restart.exists && restart.isHittable }) { app.swipeUp() }
        XCTAssertTrue(restart.exists && restart.isHittable, "AI Settings has no Restart")
        // CONTROL: before the tap, no restart dialog is up, so the check after it can tell.
        let restartTitle = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Restart ' AND label ENDSWITH '?'")).firstMatch
        XCTAssertFalse(restartTitle.exists, "a restart dialog showed before Restart was pressed")
        shot(app, "agent-ai-fresh-start")
        restart.tap()
        XCTAssertTrue(restartTitle.waitForExistence(timeout: 5), "Restart did not ask first")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'part way through'")).firstMatch.exists, "the dialog does not say what a restart ends")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'They come back with nothing in their memory'")).firstMatch.exists, "the dialog does not say a restart forgets")
        shot(app, "agent-restart-dialog")
        // iOS 26 and later draw this as a popover with no cancel button: a tap outside it is "Leave it running" (the
        // page's other dialogs, Compact and Clear, close the same way).
        XCTAssertTrue(app.buttons["Restart Dana"].exists, "the dialog's answer does not name the agent")
        // kosmos#11536: the handoff is offered, above the plain restart.
        let handoff = app.buttons["Write a handoff, then restart"]
        XCTAssertTrue(handoff.exists, "the dialog does not offer a handoff first")
        // The order is read on the action sheet only: the order in iOS 26's popover is not measured.
        if app.buttons["Leave it running"].exists {
            XCTAssertLessThan(handoff.frame.minY, app.buttons["Restart Dana"].frame.minY, "the plain restart is above the handoff")
        }
        leaveRunning(app, "Leave it running")
        XCTAssertTrue(restartTitle.waitForNonExistence(timeout: 5), "Leave it running did not close the dialog")
        // Chosen, with no computer to ask: it says so, and offers Restart again rather than restarting.
        let refused = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'We could not reach Kosmos to ask Dana for a handoff.'")).firstMatch
        XCTAssertFalse(refused.exists, "CONTROL: the refusal showed before the handoff was chosen")
        restart.tap()
        XCTAssertTrue(handoff.waitForExistence(timeout: 5), "Restart did not ask again")
        handoff.tap()
        // It is drawn under Restart, and the list builds only the rows near the screen.
        if !refused.waitForExistence(timeout: 5) { untilDone(2, { refused.exists }) { app.swipeUp() } }
        XCTAssertTrue(refused.exists, "an ask that reached no computer was not reported")
        for _ in 0..<2 where !restart.exists { app.swipeDown() }
        XCTAssertTrue(restart.isEnabled, "Restart stayed off after the ask failed")

        // Remove, at the foot of the page, below the fresh start.
        let remove = app.buttons["Remove this agent\u{2026}"]
        untilDone(4, { remove.exists && remove.isHittable }) { app.swipeUp() }
        XCTAssertTrue(remove.exists && remove.isHittable, "AI Settings has no Remove this agent")
        // The board row's footer is the section below Remove, and the list builds only the rows on screen: swipe on until
        // it is drawn, rather than read it too soon.
        let footer = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Opens your computer\u{2019}s board, a web page.'")).firstMatch
        for _ in 0..<3 where !footer.exists { app.swipeUp() }
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'restart it, or remove it.'")).firstMatch.exists,
                       "the board row still promises restart and remove there")
        XCTAssertTrue(footer.exists, "the board row does not say it opens a web page")
        // Those swipes may have carried Remove under the navigation bar: bring it back before the shot and the tap.
        for _ in 0..<3 where !(remove.exists && remove.isHittable) { app.swipeDown() }
        XCTAssertTrue(remove.exists && remove.isHittable, "Remove this agent could not be brought back into view")
        shot(app, "agent-ai-remove")
        let question = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Are you sure you want to remove '")).firstMatch
        XCTAssertFalse(question.exists, "CONTROL: the removal question showed before Remove was pressed")
        remove.tap()
        XCTAssertTrue(question.waitForExistence(timeout: 5), "Remove did not ask first")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Loses: '")).firstMatch.exists, "the dialog does not say what it loses")
        shot(app, "agent-remove-dialog")
        XCTAssertTrue(app.buttons["Remove Dana"].exists, "the removal's answer does not name the agent")
        leaveRunning(app, "Leave Dana running")
        XCTAssertTrue(question.waitForNonExistence(timeout: 5), "Leave it running did not close the removal dialog")

        // kosmos#11536: while the agent writes its handoff the page says so, holds Restart, and can be told to leave it.
        app.terminate()
        app.launchEnvironment["KOSMOS_SAMPLE_HANDOFF"] = "waiting"
        app.launch()
        if !app.staticTexts["Runs on"].waitForExistence(timeout: 10) {
            BarMenu.choose(app, more: BarMenu.chatMore(app), item: "Profile and AI settings")
            let ai = app.buttons["AI Settings"]
            if ai.waitForExistence(timeout: 5) { ai.tap() }
        }
        let waiting = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Dana is writing its handoff'")).firstMatch
        let keep = app.buttons["Leave it running"]
        untilDone(4, { keep.exists && keep.isHittable }) { app.swipeUp() }
        XCTAssertTrue(waiting.exists && keep.exists && keep.isHittable, "the wait does not show, or cannot be left")
        XCTAssertTrue(restart.exists, "Restart is not drawn above the wait")
        XCTAssertFalse(restart.isEnabled, "Restart can be pressed during the wait")
        shot(app, "agent-handoff-waiting")
        keep.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Not restarted. Dana may have stopped work'")).firstMatch.waitForExistence(timeout: 5), "leaving it running says nothing")
        XCTAssertTrue(waiting.waitForNonExistence(timeout: 5), "the wait still shows after it was left")
        XCTAssertTrue(restart.isEnabled, "Restart stayed off after the wait was left")
    }
}
