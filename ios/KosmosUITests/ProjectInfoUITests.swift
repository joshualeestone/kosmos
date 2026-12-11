import XCTest

// kosmos#7838: the room's info button opens the native project page (ProjectInfoView), not the board in a sheet.
// kosmos#8956: one screen, no segments (Mona Lisa 12-03): what it is for, Files as a row, Members with Remove, tasks,
// notifications, pause, archive. Opt-in, with TEST_RUNNER_KOSMOS_UI_PLUS=1, as RoomTitleUITests is; screenshots kept for design review.
final class ProjectInfoUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = name; s.lifetime = .keepAlways; add(s)
    }

    func testInfoOpensTheOneProjectPageThenFiles() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue", "KOSMOS_SAMPLE_FILES": "1"]
        app.launch()
        XCTAssertTrue(app.buttons["Add a file to this conversation"].waitForExistence(timeout: 20), "the sample room did not open")
        // CONTROL: before the tap, the project page is not on screen.
        XCTAssertFalse(app.staticTexts["What it is for"].exists, "the project page showed before Project info was tapped")
        XCTAssertFalse(app.buttons["Files"].exists, "the room still has a separate Files button")
        BarMenu.openProjectInfo(app)   // kosmos#10800: Project info is in the room's "..." menu
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "the project page did not open")
        // kosmos#8956: no segments; the members and their controls are on the one page.
        XCTAssertFalse(app.segmentedControls.buttons["About"].exists || app.segmentedControls.buttons["Settings"].exists, "the About and Settings segments are still there")
        XCTAssertTrue(app.staticTexts["Members"].exists || app.staticTexts["MEMBERS"].exists, "no Members section")
        XCTAssertTrue(app.buttons["project-remove-member"].firstMatch.waitForExistence(timeout: 5), "no Remove beside the members")
        XCTAssertTrue(app.buttons["project-edit-text"].exists, "no Edit name and purpose row")
        shot(app, "project-info-top")
        app.swipeUp()
        shot(app, "project-info-middle")
        app.swipeUp()
        shot(app, "project-info-lower")
        app.swipeDown(); app.swipeDown()
        let files = app.buttons["project-files"]
        XCTAssertTrue(files.waitForExistence(timeout: 5), "no Files row")
        files.tap()
        // The Files page's own top bar: a page pushed over may stay in the tree, so its absence is not asserted.
        XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "Files did not open as its own page")
        sleep(2)
        shot(app, "project-info-files")
        app.navigationBars["Files"].buttons.element(boundBy: 0).tap()
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "Back from Files did not return to the project page")
    }

    // kosmos#8956: "Edit name and purpose" opens the two boxes in a sheet; Cancel closes it with nothing changed.
    func testEditNameAndPurposeIsASheet() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
        app.launch()
        XCTAssertTrue(app.buttons["Add a file to this conversation"].waitForExistence(timeout: 20), "the sample room did not open")
        BarMenu.openProjectInfo(app)   // kosmos#10800: Project info is in the room's "..." menu
        let edit = app.buttons["project-edit-text"]
        XCTAssertTrue(edit.waitForExistence(timeout: 10), "no Edit name and purpose row")
        edit.tap()
        let bar = app.navigationBars["Edit name and purpose"]
        XCTAssertTrue(bar.waitForExistence(timeout: 5), "the sheet did not open")
        XCTAssertTrue(app.staticTexts["Renaming is safe. Agents stay on the project, and Kosmos tells them the new name."].exists, "the name box's footer is missing")
        XCTAssertFalse(bar.buttons["Save"].isEnabled, "Save is on with nothing changed")
        shot(app, "project-edit-sheet")
        // Typed and cancelled is thrown away: the box is back to the stored name and Save is off on the next open.
        let name = app.textFields["Name"]
        XCTAssertTrue(name.exists, "no Name box")
        let stored = (name.value as? String) ?? ""
        XCTAssertFalse(stored.isEmpty, "the Name box opened empty")
        name.tap(); name.typeText(" draft")
        XCTAssertTrue(bar.buttons["Save"].isEnabled, "CONTROL: Save did not turn on after typing")
        bar.buttons["Cancel"].tap()
        XCTAssertTrue(bar.waitForNonExistence(timeout: 5), "Cancel did not close the sheet")
        XCTAssertTrue(app.staticTexts["What it is for"].exists, "the project page is not under the sheet")
        edit.tap()
        XCTAssertTrue(bar.waitForExistence(timeout: 5), "the sheet did not open again")
        XCTAssertEqual(app.textFields["Name"].value as? String, stored, "Cancel kept the typed text")
        XCTAssertFalse(bar.buttons["Save"].isEnabled, "Save is on after Cancel and reopen")
        bar.buttons["Cancel"].tap()
    }

    // kosmos#8956: adding a member, removing one and archiving are native screens, and none of them opens the board page.
    // The sample board admits no computer, so these stop at the screens (PigeonPete, #8954): what the taps send is covered
    // in ios/LogicTests/room. On iOS 26+ a confirmationDialog is a popover with no Cancel button (Renet, #8955).
    private func dismissDialog(_ app: XCUIApplication) {
        let cancel = app.buttons["Cancel"]
        if cancel.waitForExistence(timeout: 2) && cancel.isHittable { cancel.tap(); return }
        let outside = app.otherElements["PopoverDismissRegion"]
        if outside.waitForExistence(timeout: 2) { outside.tap() }
    }

    func testMembersAndArchiveAreNative() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
        app.launch()
        XCTAssertTrue(app.buttons["Add a file to this conversation"].waitForExistence(timeout: 20), "the sample room did not open")
        BarMenu.openProjectInfo(app)   // kosmos#10800: Project info is in the room's "..." menu
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "the project page did not open")
        // Review 1: the general board row is gone (only the labelled hand-off is left). Review 3: the page is loaded and
        // carries the labelled hand-off first, so the absence below is about a page that is there.
        // (No web-view check: the sample board admits no computer, so the board page could not open here either way.)
        let handoff = app.buttons["project-outside-members"]
        for _ in 0..<4 where !handoff.exists { app.swipeUp() }
        XCTAssertTrue(handoff.waitForExistence(timeout: 5), "no labelled hand-off")
        XCTAssertFalse(app.buttons["Open on your computer\u{2019}s board"].exists, "the general board row is still there")
        let add = app.buttons["project-add-member"]
        for _ in 0..<4 where !(add.exists && add.isHittable) { app.swipeUp() }
        XCTAssertTrue(add.waitForExistence(timeout: 5), "no Add a member")
        shot(app, "project-members")
        add.tap()
        XCTAssertTrue(app.navigationBars["Add a member"].waitForExistence(timeout: 5), "Add a member did not open natively")
        shot(app, "project-add-member")
        app.navigationBars["Add a member"].buttons["Cancel"].tap()
        XCTAssertTrue(app.navigationBars["Add a member"].waitForNonExistence(timeout: 5), "Cancel did not close Add a member")
        let remove = app.buttons["project-remove-member"].firstMatch
        XCTAssertTrue(remove.waitForExistence(timeout: 5), "no member to remove")
        // kosmos#8956: Remove shares its row with the button that opens the member's chat; its tap must open only the question.
        let who = remove.label.components(separatedBy: ": ").dropFirst().joined(separator: ": ")
        XCTAssertFalse(who.isEmpty, "the Remove button does not name its member")
        remove.tap()
        XCTAssertTrue(app.buttons["Remove from this project"].waitForExistence(timeout: 5), "Remove did not ask first")
        XCTAssertFalse(app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Message " + who)).firstMatch.waitForExistence(timeout: 2),
                       "the tap on Remove also opened \(who)'s chat")
        shot(app, "project-remove-member-ask")
        dismissDialog(app)
        XCTAssertTrue(app.buttons["Remove from this project"].waitForNonExistence(timeout: 5), "the Remove question stayed after Cancel")
        let archive = app.buttons["project-archive"]
        for _ in 0..<4 where !(archive.exists && archive.isHittable) { app.swipeUp() }
        XCTAssertTrue(archive.waitForExistence(timeout: 5), "no Archive project")
        archive.tap()
        // Review 1: the question's own words (the row's button is also called Archive project, so a button count proves nothing).
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Archive Spring'")).firstMatch.waitForExistence(timeout: 5), "Archive did not ask first")
        shot(app, "project-archive-ask")
        dismissDialog(app)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Archive Spring'")).firstMatch.waitForNonExistence(timeout: 5), "the Archive question stayed after Cancel")
        XCTAssertTrue(app.buttons["project-outside-members"].waitForExistence(timeout: 5), "the labelled hand-off for members from other computers is missing")
        XCTAssertFalse(app.buttons["Open on your computer\u{2019}s board"].exists, "the general board row is still there")
        shot(app, "project-page-lower")
    }

    // kosmos#7847: a project's room has no tab bar (as a direct conversation has none); Back to the list brings it back.
    func testTheRoomHasNoTabBar() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
        app.launch()
        XCTAssertTrue(app.buttons["Add a file to this conversation"].waitForExistence(timeout: 20), "the sample room did not open")
        sleep(1)
        XCTAssertFalse(app.tabBars.buttons["Projects"].isHittable, "the tab bar shows inside the room")
        shot(app, "room-no-tab-bar")
        // CONTROL: back on the Projects list, the bar is there, so the check above can see one.
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(app.tabBars.buttons["Projects"].waitForExistence(timeout: 10), "CONTROL: no tab bar on the Projects list")
        XCTAssertTrue(app.tabBars.buttons["Projects"].isHittable, "CONTROL: the list's tab bar is not on screen")
    }

    // kosmos#7847 final review: a task opened from the project page keeps the bar hidden too. Measured on iOS 27.0 and
    // 26.5: the room's hidden bar carries down the stack to every screen pushed from it, so the task page needs no rule
    // of its own (a per-screen flag was tried and changed nothing, both arms passing). This guards that behaviour: a
    // screen pushed here that set the bar visible would fail it.
    func testATaskOpenedFromTheProjectPageHasNoTabBar() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
        app.launch()
        XCTAssertTrue(app.buttons["Add a file to this conversation"].waitForExistence(timeout: 20), "the sample room did not open")
        BarMenu.openProjectInfo(app)   // kosmos#10800: Project info is in the room's "..." menu
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "the project page did not open")
        app.swipeUp()
        let task = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Pages 9 to 12'")).firstMatch
        XCTAssertTrue(task.waitForExistence(timeout: 10), "no open task row")
        task.tap()
        XCTAssertTrue(app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'Task '")).firstMatch.waitForExistence(timeout: 10)
                      || app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Task '")).firstMatch.waitForExistence(timeout: 2), "the task page did not open")
        sleep(1)
        XCTAssertFalse(app.tabBars.buttons["Projects"].isHittable, "the tab bar came back on a task opened from the project")
        shot(app, "project-task-no-tab-bar")
    }

    // Review 1: tapping a member opens their chat on top of the project page.
    func testAMemberOpensTheirChat() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue", "KOSMOS_SAMPLE_FILES": "1"]
        app.launch()
        XCTAssertTrue(app.buttons["Add a file to this conversation"].waitForExistence(timeout: 20), "the sample room did not open")
        BarMenu.openProjectInfo(app)   // kosmos#10800: Project info is in the room's "..." menu
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "the project page did not open")
        let dana = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Dana'")).firstMatch
        XCTAssertTrue(dana.waitForExistence(timeout: 5), "no member row for Dana")
        dana.tap()
        // Only Dana's own chat has this composer (the room's reads "Message Spring catalogue", a name a post also shows).
        let danaComposer = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
        XCTAssertTrue(danaComposer.waitForExistence(timeout: 10), "Dana's chat did not open")
        XCTAssertFalse(app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Spring catalogue'")).firstMatch.exists,
                       "the room is on top, not Dana's chat")
        shot(app, "project-info-member-chat")
    }
}
