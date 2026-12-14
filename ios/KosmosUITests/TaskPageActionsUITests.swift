import XCTest

// kosmos#8958 slice B1: a task's page says something on the task, sets its due date, and edits its title or detail
// natively (the board's tk-say, Due and tk-editform), never through the board. Sample agents only (a Debug build): the
// sample Mac's task 4, "Pages 1 to 8", from the Tasks tab. Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, as the other
// sample-board UI tests are (ios/tools/ui-sample.sh runs them). Each runs once, in the
// simulator's own appearance: dark design shots come from `xcrun simctl ui <device> appearance dark` before the run
// (XCUIDevice.shared.appearance changes nothing on an iOS 27.0 simulator, TextSetupUITests).
final class TaskPageActionsUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func openTask(slowDraw ms: Int = 0) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_SLOWDRAW": String(ms)]
        app.launch()
        let tasks = app.tabBars.buttons["Tasks"]
        XCTAssertTrue(tasks.waitForExistence(timeout: 30), "no Tasks tab")
        tasks.tap()
        // Its group (Built but waiting) sits below the tiles and four groups, so on a small phone it is scrolled to.
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Pages 1 to 8")).firstMatch
        XCTAssertTrue(app.staticTexts.firstMatch.waitForExistence(timeout: 20), "the Tasks list did not draw")
        untilDone(8, { row.exists && row.isHittable }) { app.swipeUp() }
        XCTAssertTrue(row.exists && row.isHittable, "no sample task 4 on Tasks")
        row.tap()
        XCTAssertTrue(app.navigationBars["Task 4"].waitForExistence(timeout: 20), "task 4's page did not open")
        // The page drawn (the task read), not only its bar, before anything swipes or looks.
        XCTAssertTrue(app.buttons["Edit title or detail"].waitForExistence(timeout: 20), "task 4's page did not draw")
        return app
    }

    private func box(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Add a message to this task")).firstMatch
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    // The page's own controls: Edit title or detail, the due date with Clear, and the message box with Send.
    func testThePageHasItsActions() throws {
        let app = try openTask()
        XCTAssertTrue(app.buttons["Edit title or detail"].waitForExistence(timeout: 10), "no Edit title or detail")
        XCTAssertTrue(app.buttons["Clear the due date"].exists, "no due date to clear on a task that has one")
        XCTAssertTrue(app.buttons["Put on hold"].exists, "no Put on hold on an open task (kosmos#8958 slice B2)")
        let say = box(app)
        untilDone(6, { say.isHittable }) { app.swipeUp() }
        XCTAssertTrue(say.isHittable, "no message box within reach on the task")
        XCTAssertTrue(app.buttons["Send this message on the task"].exists, "no Send")
        shot(app, "task page actions")
    }

    // A message: typed, sent, the box empty again, and the message in the task's activity (the sample Mac records it).
    func testAMessageIsSent() throws {
        let app = try openTask()
        let say = box(app)
        untilDone(6, { say.isHittable }) { app.swipeUp() }
        XCTAssertTrue(say.waitForExistence(timeout: 10), "no message box")
        say.tap()
        say.typeText("Check the captions")
        app.buttons["Send this message on the task"].tap()
        let empty = NSPredicate(format: "NOT (value CONTAINS %@)", "Check the captions")
        expectation(for: empty, evaluatedWith: say)
        waitForExpectations(timeout: 10)
        // Any element: an activity row is one combined accessibility element, whatever type XCTest reports it as.
        let inActivity = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Check the captions")).firstMatch
        untilDone(4, { inActivity.exists }) { app.swipeDown() }
        XCTAssertTrue(inActivity.waitForExistence(timeout: 15), "the message is not in the task's activity")
        shot(app, "message sent")
    }

    // Edit title or detail opens the form with the task's words; Save closes it and the page shows the new title (the
    // sample Mac records it), so a Save that sent nothing cannot pass.
    func testEditOpensAndSaves() throws {
        let app = try openTask()
        let edit = app.buttons["Edit title or detail"]
        XCTAssertTrue(edit.waitForExistence(timeout: 10), "no Edit title or detail")
        edit.tap()
        let save = app.buttons["Save title and detail"]
        XCTAssertTrue(save.waitForExistence(timeout: 10), "the edit form did not open")
        // The form's own field, not the page's title behind the sheet.
        let title = app.textFields.matching(NSPredicate(format: "value CONTAINS %@", "Pages 1 to 8")).firstMatch
        XCTAssertTrue(title.exists, "the form did not open with the task's title")
        shot(app, "edit form")
        title.tap()
        title.typeText(" and the cover")
        save.tap()
        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: save)
        waitForExpectations(timeout: 10)
        XCTAssertTrue(app.staticTexts["Pages 1 to 8 and the cover"].waitForExistence(timeout: 15), "the page does not show the saved title")
    }

    // kosmos#10724: the sample's task 4 is built and repeats twice a day, so its page offers Accept the build beside Mark as done
    // and says that marking it done ends its runs. The press sends the accept (the sample Mac records it, as the engine does:
    // the build's mark comes off and buildAcceptedAt is set), and the task leaves Built: the button goes, the state line no
    // longer says marked built, the board's words say it keeps repeating, and a check reported before says so. Its controls
    // (a built one-off task and an unbuilt repeating one show no button) are the logic tests' (ios/LogicTests/taskpage).
    func testAcceptTheBuildKeepsItRepeating() throws {
        let app = try openTask()
        let any = app.descendants(matching: .any)
        let markedBuilt = any.matching(NSPredicate(format: "label CONTAINS %@", "marked built"))
        // The premise the absence below rests on: the state line says marked built before the press, so this query can see it.
        XCTAssertTrue(markedBuilt.firstMatch.waitForExistence(timeout: 10), "premise: task 4's state line says it is marked built")
        let accept = app.buttons["taskpage.accept"]
        untilDone(6, { accept.exists && accept.isHittable }) { app.swipeUp() }
        XCTAssertTrue(accept.exists && accept.isHittable, "no Accept the build on a built repeating task")
        XCTAssertEqual(accept.label, "Accept the build")
        XCTAssertTrue(app.buttons["Mark as done"].exists, "Accept the build is not beside Mark as done")
        XCTAssertTrue(any.matching(NSPredicate(format: "label CONTAINS %@", "It repeats, so marking it done also ends its runs.")).firstMatch.exists,
                      "the close note does not say that marking it done ends its runs")
        shot(app, "accept the build")
        accept.tap()
        XCTAssertTrue(app.staticTexts["Build accepted. Task 4 keeps repeating."].waitForExistence(timeout: 20), "no words after the accept")
        XCTAssertTrue(accept.waitForNonExistence(timeout: 10), "Accept the build is still offered after the build was accepted")
        XCTAssertEqual(markedBuilt.count, 0, "the task still reads marked built after the accept")
        XCTAssertTrue(app.buttons["Mark as done"].exists, "Mark as done went with it (the task is still open, and repeats)")
        XCTAssertTrue(any.matching(NSPredicate(format: "label CONTAINS %@", "reported before the build was accepted")).firstMatch.waitForExistence(timeout: 10),
                      "a check reported before the accept does not say so")
        // The activity is below this block and its rows are laid out lazily (a repeating task's history is long), so a row
        // off screen does not exist yet: scroll to it, as the message test does.
        let acceptedRow = any.matching(NSPredicate(format: "label CONTAINS %@", "You accepted the build; it keeps repeating")).firstMatch
        untilDone(10, { acceptedRow.exists }) { app.swipeUp() }
        XCTAssertTrue(acceptedRow.waitForExistence(timeout: 15), "the activity has no row for the accept")
        shot(app, "build accepted")
    }

    // kosmos#8958 slice B3: Repeats. Sample task 4 repeats twice a day; Every hour is chosen and saved, and the page's
    // line then says the saved rule and Save turns off (the sample Mac stores it), so a Save that sent nothing, or a page
    // that kept the old rule, cannot pass.
    func testRepeatIsChangedAndSaved() throws {
        let app = try openTask()
        let line = app.descendants(matching: .any)["taskpage.repeat.line"]
        untilDone(4, { line.exists && line.isHittable }) { app.swipeUp() }
        XCTAssertTrue(line.waitForExistence(timeout: 10), "no repeat line on a task that repeats")
        XCTAssertTrue(line.label.contains("Repeats every day at 9am and 5pm"), "the line is not the stored rule: \(line.label)")
        let save = app.buttons["taskpage.repeat.save"]
        XCTAssertTrue(save.exists && !save.isEnabled, "Save is on with nothing changed")
        // kosmos#8958 slice B3b: who is told of a missed run, its choice said as its value (Nobody on the sample).
        let reviewer = app.descendants(matching: .any)["taskpage.repeat.reviewer"]
        XCTAssertTrue(reviewer.exists, "no If missed, tell on a task that repeats")
        XCTAssertEqual(reviewer.value as? String, "Nobody", "the reviewer menu does not say its choice")
        shot(app, "repeats")
        let every = app.buttons["taskpage.repeat.every"]
        XCTAssertTrue(every.exists, "no How often control")
        every.tap()
        let hourly = app.buttons["Every hour"]
        XCTAssertTrue(hourly.waitForExistence(timeout: 5), "the How often menu did not open")
        hourly.tap()
        expectation(for: NSPredicate(format: "isEnabled == true"), evaluatedWith: save)
        waitForExpectations(timeout: 5)
        save.tap()
        expectation(for: NSPredicate(format: "label CONTAINS %@", "Repeats every hour"), evaluatedWith: line)
        waitForExpectations(timeout: 15)
        // Saved. is said only once the save and its reads are done, so Save being off after it is the rule being
        // unchanged, not the save still in flight.
        XCTAssertTrue(app.staticTexts["Saved."].waitForExistence(timeout: 15), "no Saved. under Repeats")
        XCTAssertFalse(save.isEnabled, "Save is still on after the rule was saved")
        shot(app, "repeat saved")
    }

    // Minutes typed, then saved: the number saved is the one typed. It does not show a Save tapped inside one draw (XCTest waits for
    // the page to settle first); that, and the box's own loss, are by reading and by the experiment in the plan.
    func testMinutesTypedThenSavedAreTheOnesSaved() throws {
        let app = try openTask(slowDraw: 150)
        let every = app.buttons["taskpage.repeat.every"]
        untilDone(6, { every.exists && every.isHittable && every.frame.maxY < app.frame.height * 0.5 }) { app.swipeUp(velocity: .slow) }
        every.tap()
        let some = app.buttons["Every so many minutes"]
        XCTAssertTrue(some.waitForExistence(timeout: 10), "no minutes choice")
        some.tap()
        let minutes = app.textFields["taskpage.repeat.minutes"]
        XCTAssertTrue(minutes.waitForExistence(timeout: 10), "no minutes box")
        untilDone(20, { !(some.exists) }) { usleep(200_000) }
        minutes.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no keyboard in the minutes box")
        let was = minutes.value as? String ?? ""
        minutes.typeText("45")
        untilDone(40, { !(minutes.value as? String != was + "45") }) { usleep(250_000) }
        XCTAssertEqual(minutes.value as? String, was + "45", "the box lost what was typed")
        let save = app.buttons["taskpage.repeat.save"]
        untilDone(4, { save.exists && save.isHittable }) { app.swipeUp(velocity: .slow) }
        save.tap()
        let line = app.descendants(matching: .any)["taskpage.repeat.line"]
        expectation(for: NSPredicate(format: "label CONTAINS %@", "every " + was + "45 minutes"), evaluatedWith: line)
        waitForExpectations(timeout: 20)
    }

    // kosmos#8958 slice B4: a task marked done draws its receipt under the activity: what each agent did with its cost, the
    // pull request as a link, the files opened by their count, and a line for an agent with nothing to read.
    func testADoneTaskShowsItsReceipt() throws {
        let app = try openTask()
        let done = app.buttons["Mark as done"]
        untilDone(4, { done.exists && done.isHittable }) { app.swipeUp() }
        XCTAssertTrue(done.exists, "no Mark as done")
        XCTAssertFalse(app.staticTexts["Edited 2 files, ran 12 commands, 1.2M tokens, $2.50 at API prices."].exists, "an open task shows a receipt")
        done.tap()
        let line = app.staticTexts["Edited 2 files, ran 12 commands, 1.2M tokens, $2.50 at API prices."]
        XCTAssertTrue(line.waitForExistence(timeout: 20), "no receipt on a task marked done")
        let files = app.buttons["2 files, Dana"]
        untilDone(6, { files.exists && files.isHittable }) { app.swipeUp() }
        XCTAssertTrue(files.isHittable, "no files under the agent's work")
        XCTAssertFalse(app.staticTexts["captions.md"].exists, "the files are open before they are asked for")
        files.tap()
        XCTAssertTrue(app.staticTexts["captions.md"].waitForExistence(timeout: 5), "the files did not open")
        XCTAssertTrue(app.staticTexts["In /Users/sam/Kosmos/Dana"].exists, "no folder under the files")
        XCTAssertTrue(app.links["catalogue#12"].exists, "the pull request is not a link")
        XCTAssertTrue(app.staticTexts["A receipt is not available for Grok agents yet."].exists, "no line for an agent whose work is not read")
        shot(app, "receipt")
    }
    // kosmos#8958 slice B5: under a done task's receipt, its file changes are undone from a list: each file chosen as the
    // Mac offers it (one another agent edited is off but can be chosen, one changed since cannot), Cancel undoes nothing,
    // and the undo says what it did where the offer was (the sample Mac answers with what it was sent).
    func testAFinishedTasksFilesAreUndone() throws {
        let app = try openTask()
        let done = app.buttons["Mark as done"]
        untilDone(4, { done.exists && done.isHittable }) { app.swipeUp() }
        XCTAssertTrue(done.exists, "no Mark as done")
        let offer = app.buttons["Undo this task\u{2019}s file changes"]
        XCTAssertFalse(offer.exists, "an open task offers an undo")
        done.tap()
        XCTAssertTrue(offer.waitForExistence(timeout: 20), "no undo under a done task's receipt")
        untilDone(6, { offer.isHittable }) { app.swipeUp() }
        offer.tap()
        func file(_ name: String) -> XCUIElement { app.switches.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch }
        XCTAssertTrue(file("captions.md").waitForExistence(timeout: 10), "the list did not open")
        XCTAssertEqual(file("captions.md").value as? String, "1", "a file that goes back is not chosen")
        XCTAssertEqual(file("pages-1-8.md").value as? String, "1", "a file the agent made is not chosen")
        XCTAssertEqual(file("prices.md").value as? String, "0", "a file another agent edited is chosen")
        XCTAssertTrue(file("prices.md").isEnabled, "a file another agent edited cannot be chosen")
        XCTAssertFalse(file("style.md").isEnabled, "a file changed after the close can be chosen")
        XCTAssertTrue(file("prices.md").label.contains("another agent also edited it"), "its reason is not read with it: \(file("prices.md").label)")
        shot(app, "undo list")
        app.buttons["Cancel"].tap()
        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: file("captions.md"))
        waitForExpectations(timeout: 10)
        XCTAssertTrue(offer.waitForExistence(timeout: 10), "Cancel took the offer away")
        offer.tap()
        let prices = file("prices.md")
        XCTAssertTrue(prices.waitForExistence(timeout: 10), "the list did not open again")
        prices.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        expectation(for: NSPredicate(format: "value == %@", "1"), evaluatedWith: prices)
        waitForExpectations(timeout: 5)
        let go = app.buttons["Undo the chosen files"]
        untilDone(4, { go.exists && go.isHittable }) { app.swipeUp() }
        go.tap()
        let said = app.staticTexts["Undone: 3 files. The versions from before the undo are saved in /Users/sam/Kosmos/undo-saved/2026-11-24."]
        XCTAssertTrue(said.waitForExistence(timeout: 15), "what was undone is not said")
        // Waited for: the list slides away after the words are there.
        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: go)
        waitForExpectations(timeout: 10)
        XCTAssertFalse(offer.exists, "the offer is still there after the undo")
        shot(app, "undone")
    }
    // kosmos#8958 slice B6: Add subtask opens the native New Task sheet for this task, its Project and Part of fixed and shown;
    // Cancel leaves the page as it was.
    func testAddSubtaskIsForThisTask() throws {
        let app = try openTask()
        let add = app.buttons["Add subtask"]
        untilDone(8, { add.exists && add.isHittable }) { app.swipeUp() }
        XCTAssertTrue(add.exists && add.isHittable, "no Add subtask")
        add.tap()
        XCTAssertTrue(app.navigationBars["New task"].waitForExistence(timeout: 10), "New task did not open")
        let create = app.buttons["Create"]
        XCTAssertTrue(create.waitForExistence(timeout: 10) && !create.isEnabled, "Create is on with nothing typed")
        // Both fixed and shown: Project first, which scrolling to Part of can take off screen.
        let sheet = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == %@ AND label CONTAINS %@", "newtask.under.project", "Spring catalogue"))
        XCTAssertTrue(sheet.firstMatch.waitForExistence(timeout: 10), "the task's project is not shown")
        XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Project")).firstMatch.exists, "Project can be picked")
        let partOf = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "#4 Pages 1 to 8")).firstMatch
        untilDone(4, { partOf.exists }) { app.swipeUp() }
        XCTAssertTrue(partOf.waitForExistence(timeout: 10), "Part of is not this task")
        shot(app, "add subtask")
        app.buttons["Cancel"].tap()
        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: app.navigationBars["New task"])
        waitForExpectations(timeout: 10)
        XCTAssertTrue(add.waitForExistence(timeout: 10), "Cancel did not come back to the task")
    }
    // kosmos#8958 slice B9: the checks with what an agent says of each, the task one moved to (opened, and what moved to it said
    // there), and the wake line; and nothing on the page opens the board.
    func testDoneWhenAndTheWakeLine() throws {
        let app = try openTask()
        XCTAssertEqual(app.navigationBars["Task 4"].buttons.count, 1, "the bar has more than its way back")
        func said(_ words: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", words)).firstMatch }
        let first = said("Check 1: Every caption matches the price sheet. Dana says met: checked all eight pages")
        untilDone(6, { first.exists && first.isHittable }) { app.swipeUp() }
        XCTAssertTrue(first.exists, "the first check, and what Dana says")
        XCTAssertTrue(said("Check 2: The proofs are signed off. Dana says not met: eli has the proofs").exists, "the second")
        shot(app, "done when")
        let wake = app.staticTexts["Waits for PR #12 in acme/catalogue to merge."]
        untilDone(6, { wake.exists && wake.isHittable }) { app.swipeUp() }
        XCTAssertTrue(wake.exists, "no wake line")
        shot(app, "wake line")
        let moved = app.buttons["Moved to task 8"]
        untilDone(8, { moved.exists && moved.isHittable }) { app.swipeDown() }
        moved.tap()
        XCTAssertTrue(app.navigationBars["Task 8"].waitForExistence(timeout: 15), "the task it moved to did not open")
        let there = app.buttons["Check 2 of task 4, reported not met there"]
        XCTAssertTrue(there.waitForExistence(timeout: 10), "what moved here is not said there")
        untilDone(6, { there.isHittable }) { app.swipeUp() }
        shot(app, "moved here")
        // Its folded runs open to show each, and close.
        let fold = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "2 runs found nothing new")).firstMatch
        untilDone(8, { fold.exists && fold.isHittable }) { app.swipeUp() }
        app.swipeUp()   // off the bottom edge: the runs open under it, and only what is on screen is there to find
        XCTAssertTrue(fold.isHittable, "the folded row went off the screen")
        fold.tap()
        let run = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Dana ran it, nothing new: no new prices")).firstMatch
        XCTAssertTrue(run.waitForExistence(timeout: 10), "the runs a row folds are not shown")
        shot(app, "folded runs")
        // The page reads again every 5 seconds, and what a person opened stays open through it.
        usleep(12_000_000)
        XCTAssertTrue(run.exists, "the runs closed by themselves when the page read again")
        fold.tap()
        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: run)
        waitForExpectations(timeout: 10)
        // The task it replaced, from its state line; and the one that replaced that, from its activity.
        let nine = app.buttons["Open task 9"]
        untilDone(16, { nine.exists && nine.isHittable }) { app.swipeDown() }
        XCTAssertTrue(nine.exists && nine.isHittable, "its state line has no link to the task it replaced")
        nine.tap()
        XCTAssertTrue(app.navigationBars["Task 9"].waitForExistence(timeout: 15), "the task it replaced did not open")
        XCTAssertTrue(app.buttons["Open task 8"].waitForExistence(timeout: 10), "its state line does not open the one that replaced it")
        untilDone(6, { !(app.buttons.matching(NSPredicate(format: "label == %@", "Open task 8")).count < 2) }) { app.swipeUp() }
        XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == %@", "Open task 8")).count, 2, "nor does its activity")
        shot(app, "replaced")
        app.navigationBars["Task 9"].buttons.firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Task 8"].waitForExistence(timeout: 10), "no way back")
        untilDone(16, { there.exists && there.isHittable }) { app.swipeUp() }
        there.tap()
        expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: app.navigationBars["Task 8"])
        waitForExpectations(timeout: 15)
        XCTAssertTrue(app.navigationBars["Task 4"].waitForExistence(timeout: 10), "the link there does not open task 4")
    }
    // kosmos#8958 slice B8: put on hold, then what it waits for and why are set here and read back from the sample Mac.
    // Drawn slowly on purpose (150 ms a draw, about what CI's runner did on 2026-11-25): Return straight after the words lost
    // their end in a box that read back what was last drawn, 6 of 6, and the page kept and saved the rest.
    func testAHoldSaysWhatItWaitsForAndWhy() throws {
        let app = try openTask(slowDraw: 150)
        let put = app.buttons["Put on hold"]
        untilDone(6, { put.exists && put.isHittable }) { app.swipeUp() }
        put.tap()
        XCTAssertTrue(app.buttons["Take off hold"].waitForExistence(timeout: 15), "it is not on hold")
        let kind = app.descendants(matching: .any).matching(identifier: "taskpage.hold.for").firstMatch
        XCTAssertTrue(kind.waitForExistence(timeout: 10), "no form on a held task")
        let save = app.buttons["taskpage.hold.save"]
        untilDone(6, { save.exists && save.isHittable }) { app.swipeUp() }
        XCTAssertFalse(save.isEnabled, "Save is on with nothing changed")
        kind.tap()
        let another = app.buttons["Another task to close"]
        XCTAssertTrue(another.waitForExistence(timeout: 10), "no choices of what it waits for")
        shot(app, "hold choices")
        another.tap()
        let which = app.descendants(matching: .any).matching(identifier: "taskpage.hold.task").firstMatch
        XCTAssertTrue(which.waitForExistence(timeout: 10), "no tasks to wait for")
        XCTAssertFalse(save.isEnabled, "Save is on with no task chosen")
        which.tap()
        let eight = app.buttons["#8 Pages 9 to 12"]
        XCTAssertTrue(eight.waitForExistence(timeout: 10), "the project's other task is not offered")
        XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "#4 ")).firstMatch.exists, "it is offered itself")
        shot(app, "hold tasks")
        eight.tap()
        // A tap made as the menu closes is taken by the menu, and one by the tab bar's edge by neither: wait, and bring the box up.
        let menu = app.buttons["Choose a task"]
        untilDone(20, { !(menu.exists) }) { usleep(200_000) }
        let why = app.textFields["taskpage.hold.why"]
        untilDone(4, { why.exists && why.isHittable && why.frame.maxY < app.frame.height * 0.75 }) { app.swipeUp(velocity: .slow) }
        why.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no keyboard in the box for why")
        why.typeText("Waiting on prices\n")
        untilDone(4, { save.exists && save.isHittable }) { app.swipeUp() }
        XCTAssertTrue(save.isEnabled, "Save is off with a whole change")
        shot(app, "hold form")
        save.tap()
        XCTAssertTrue(app.staticTexts["Saved."].waitForExistence(timeout: 15), "it does not say it was saved")
        XCTAssertFalse(save.isEnabled, "Save is still on")
        let waits = app.staticTexts["Waiting for task 8 to close."]
        untilDone(4, { waits.exists && waits.isHittable }) { app.swipeDown() }
        XCTAssertTrue(waits.exists && app.staticTexts["Why: Waiting on prices"].exists, "the page does not say it")
        shot(app, "held, waiting for a task")
        // A date and time: the picker, with a first time that can be saved.
        untilDone(6, { kind.exists && kind.isHittable }) { app.swipeUp() }
        kind.tap()
        let dated = app.buttons["A date and time"]
        XCTAssertTrue(dated.waitForExistence(timeout: 10), "no choices the second time")
        dated.tap()
        XCTAssertTrue(app.descendants(matching: .any).matching(identifier: "taskpage.hold.at").firstMatch.waitForExistence(timeout: 10), "no date and time")
        untilDone(4, { save.exists && save.isHittable }) { app.swipeUp() }
        XCTAssertTrue(save.isEnabled, "the first time cannot be saved")
        shot(app, "hold until a time")
        save.tap()
        XCTAssertTrue(app.staticTexts["Saved."].waitForExistence(timeout: 15), "a time does not say it was saved")
        // The box keeps 200 characters, and shows no more than it keeps.
        untilDone(4, { why.exists && why.isHittable }) { app.swipeUp() }
        why.tap()
        why.typeText(String(repeating: "x", count: 190) + "\n")
        // Each a draw or two later, so each is waited for: what is asked is what the box settles on.
        func settles(_ ok: () -> Bool) -> Bool { for _ in 0..<40 { if ok() { return true }; usleep(250_000) }; return false }
        XCTAssertTrue(settles { (why.value as? String)?.count == 200 }, "the box shows words it does not keep: \((why.value as? String)?.count ?? -1)")
        app.buttons["Cancel the change to this hold"].tap()
        XCTAssertTrue(settles { why.value as? String == "Waiting on prices" }, "Cancel does not bring back what is kept: \(why.value ?? "nil")")
        let kept = app.staticTexts["Why: Waiting on prices"]
        untilDone(4, { kept.exists && kept.isHittable }) { app.swipeDown() }
        let until = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Waiting until ")).firstMatch
        XCTAssertTrue(until.waitForExistence(timeout: 15), "the page does not say the time")
        XCTAssertTrue(app.staticTexts["Why: Waiting on prices"].exists, "the reason went when only the wait was changed")
    }
    // kosmos#8958 slice B7: a part added, somebody put on it, and it marked done; each read back from the sample Mac.
    func testAPartIsAddedGivenAndDone() throws {
        let app = try openTask()
        let field = app.textFields["Add a part to this task"]
        untilDone(8, { field.exists && field.isHittable }) { app.swipeUp() }
        XCTAssertTrue(field.exists && field.isHittable, "no Add a part")
        field.tap()
        field.typeText("Proofread")
        app.buttons["Add this part"].tap()
        let words = app.staticTexts["Proofread"]
        XCTAssertTrue(words.waitForExistence(timeout: 15), "the part is not in the list")
        let done = app.buttons["Done, Proofread"]
        XCTAssertTrue(done.waitForExistence(timeout: 10), "no Done on the part")
        untilDone(4, { done.isHittable }) { app.swipeUp() }
        let menus = app.buttons.matching(NSPredicate(format: "label == %@", "Change who is on this part"))
        XCTAssertEqual(menus.count, 2, "each part has its menu")
        shot(app, "parts")
        menus.element(boundBy: 1).tap()
        let eli = app.buttons["Eli"]
        XCTAssertTrue(eli.waitForExistence(timeout: 10), "no members to choose from")
        shot(app, "who is on it")
        eli.tap()
        XCTAssertTrue(app.staticTexts["Told Eli."].waitForExistence(timeout: 15), "it does not say who was told")
        done.tap()
        XCTAssertTrue(app.buttons["Put back, Proofread"].waitForExistence(timeout: 15), "the part is not done")
        XCTAssertEqual(menus.count, 1, "a done part can still be given")
        shot(app, "part done")
    }
}
