import XCTest

// kosmos#10964: a hold an agent set to wait for an outside event (#10951) can be cleared from the phone. The task page shows
// "Waiting for: <event>.", its Wait for menu offers "An outside event" while one is stored, and choosing Nothing in
// particular then Save clears the event and keeps the hold. Sample agents only (a Debug build): the sample Mac's task 4,
// started on that hold by KOSMOS_SAMPLE_HOLDEVENT=1 (TaskPageView.sampleHold). Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, as
// the other sample-board UI tests are (ios/tools/ui-sample.sh runs them).
final class TaskHoldEventUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    // The sample hold's words, as TaskPageView.sampleHoldEvent and sampleHoldEventWhy give them.
    static let event = "the printer sends the second quote"
    static let waitingLine = "Waiting for: " + event + "."
    static let whyLine = "Why: the cover price depends on it"

    // Task 4's page, opened from the Tasks tab, on the sample hold.
    static func openHeldTask() throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_HOLDEVENT": "1"]
        app.launch()
        let tasks = app.tabBars.buttons["Tasks"]
        XCTAssertTrue(tasks.waitForExistence(timeout: 30), "no Tasks tab")
        tasks.tap()
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Pages 1 to 8")).firstMatch
        XCTAssertTrue(app.staticTexts.firstMatch.waitForExistence(timeout: 20), "the Tasks list did not draw")
        untilDone(20, { row.exists && row.isHittable }) { dragList(app) }
        XCTAssertTrue(row.exists && row.isHittable, "no sample task 4 on Tasks")
        row.tap()
        XCTAssertTrue(app.navigationBars["Task 4"].waitForExistence(timeout: 20), "task 4's page did not open")
        XCTAssertTrue(app.buttons["Edit title or detail"].waitForExistence(timeout: 20), "task 4's page did not draw")
        XCTAssertTrue(app.buttons["Take off hold"].waitForExistence(timeout: 15), "the sample task is not on hold")
        return app
    }

    static func said(_ app: XCUIApplication, _ words: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label == %@", words)).firstMatch
    }

    // The Wait for menu and Save, both on screen, with the event line above them.
    static func showForm(_ app: XCUIApplication) -> (kind: XCUIElement, save: XCUIElement) {
        let kind = app.descendants(matching: .any).matching(identifier: "taskpage.hold.for").firstMatch
        let save = app.buttons["taskpage.hold.save"]
        untilDone(12, { kind.exists && kind.isHittable && save.exists && save.isHittable }) { dragList(app) }
        return (kind, save)
    }

    func testAHoldsOutsideEventIsClearedAndTheHoldKept() throws {
        let app = try Self.openHeldTask()
        let waiting = Self.said(app, Self.waitingLine)
        untilDone(12, { waiting.exists && waiting.isHittable }) { dragList(app) }
        XCTAssertTrue(waiting.exists && waiting.isHittable, "the page does not say what the hold waits for")
        XCTAssertTrue(Self.said(app, Self.whyLine).exists, "the page does not say why it is on hold")
        let (kind, save) = Self.showForm(app)
        XCTAssertTrue(kind.exists && kind.isHittable && save.exists && save.isHittable, "no hold form on the held task")
        XCTAssertFalse(save.isEnabled, "Save is on with nothing changed")
        kind.tap()
        // While an event is stored the menu names it, so choosing Nothing in particular is a change.
        let outside = app.buttons["An outside event"]
        XCTAssertTrue(outside.waitForExistence(timeout: 10), "the menu does not offer the stored outside event")
        let nothing = app.buttons["Nothing in particular"]
        XCTAssertTrue(nothing.exists, "the menu does not offer Nothing in particular")
        nothing.tap()
        // A tap made as the menu closes is taken by the menu: wait for it to go.
        untilDone(20, { !outside.exists || !outside.isHittable }) { usleep(200_000) }
        untilDone(8, { save.exists && save.isHittable && save.isEnabled }) { usleep(250_000) }
        XCTAssertTrue(save.isEnabled, "Save is off after choosing Nothing in particular")
        save.tap()
        XCTAssertTrue(Self.said(app, "Saved.").waitForExistence(timeout: 15), "it does not say it was saved")
        // Read back from the sample Mac: the event is gone, the hold and its reason stay.
        untilDone(20, { !Self.said(app, Self.waitingLine).exists }) { usleep(250_000) }
        XCTAssertFalse(Self.said(app, Self.waitingLine).exists, "the event is still shown after Save")
        XCTAssertTrue(app.buttons["Take off hold"].exists, "the task came off hold")
        let why = Self.said(app, Self.whyLine)
        untilDone(8, { why.exists && why.isHittable }) { app.swipeDown(velocity: .slow) }
        XCTAssertTrue(why.exists && why.isHittable, "the reason went with the event")
        // The page reads the task again every 5 seconds: wait past one read, so a stored event would be back by now.
        usleep(6_000_000)
        XCTAssertFalse(Self.said(app, Self.waitingLine).exists, "the event came back once the page read the hold again")
        // "Saved." goes once the stored hold reads as something other than what was saved, so it still standing means the
        // Mac kept the hold with no event.
        XCTAssertTrue(Self.said(app, "Saved.").exists, "the stored hold reads otherwise than what was saved")
        let again = Self.showForm(app).kind
        XCTAssertTrue(again.exists && again.isHittable, "no hold form after the save")
        again.tap()
        XCTAssertTrue(app.buttons["Nothing in particular"].waitForExistence(timeout: 10), "no menu after the save")
        XCTAssertFalse(app.buttons["An outside event"].exists, "the menu still offers the cleared event")
    }

    // The control: the same page and form, left as it is. The event stays, and Save stays off, so nothing is sent.
    func testAnUnchangedFormKeepsTheEvent() throws {
        let app = try Self.openHeldTask()
        let (kind, save) = Self.showForm(app)
        XCTAssertTrue(kind.exists && kind.isHittable && save.exists && save.isHittable, "no hold form on the held task")
        XCTAssertFalse(save.isEnabled, "Save is on with nothing changed")
        kind.tap()
        let outside = app.buttons["An outside event"]
        XCTAssertTrue(outside.waitForExistence(timeout: 10), "the menu does not offer the stored outside event")
        outside.tap()
        untilDone(20, { !app.buttons["Nothing in particular"].exists }) { usleep(200_000) }
        XCTAssertFalse(app.buttons["Nothing in particular"].exists, "the menu did not close")
        XCTAssertFalse(save.isEnabled, "choosing the stored event again turned Save on")
        let waiting = Self.said(app, Self.waitingLine)
        untilDone(12, { waiting.exists && waiting.isHittable }) { app.swipeDown() }
        XCTAssertTrue(waiting.exists, "the event went with nothing saved")
    }
}
