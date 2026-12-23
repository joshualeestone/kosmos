import XCTest

// kosmos#9002: the Duo checks CI runs (ios/tools/ui-sample.sh): the fold, the list filling its pane sideways, and today's
// upright iPhone keeping its tabs as it always did; kosmos#11766: the open chat's count beside the list. The rest of
// DuoPanesUITests are by hand on a Mac.
final class DuoFoldUITests: DuoPanesCase {
    // kosmos#11766 (Josh 12-23): beside the list, the agent whose chat is open shows no count for its replies, which he is
    // reading; another agent keeps its count, and the open one's needs-you still counts. The sample's Mac never takes the
    // read cursor (there is no Mac), so Dana's 1 unread reply stays in the list read the whole time: only the phone leaving
    // it out can pass this.
    func testTheOpenChatsRepliesAreNotCountedBesideTheList() throws {
        let app = try launch("tap")
        XCTAssertTrue(box(app).waitForExistence(timeout: 30), "Dana's chat did not open")
        XCTAssertTrue(holds(8) { self.beside(app) }, "CONTROL: the list is not beside the chat")
        // A row of the list: its whole label, left of the open chat's pane (whichever chat is open; the chat's own elements may
        // name the agent too).
        func listRow(_ name: String) -> String? {
            let edge = chatPane(app).minX
            return app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name + ", ")).allElementsBoundByIndex
                .first { $0.frame.width > 0 && $0.frame.maxX <= edge }?.label
        }
        XCTAssertTrue(holds(10) { listRow("Cleo")?.contains("3 notifications") == true },
                      "CONTROL: another agent's count is not shown (Cleo's row reads \(listRow("Cleo") ?? "nothing"))")
        XCTAssertTrue(stays(10) { listRow("Dana").map { !$0.contains("notification") } == true },
                      "the open chat's reply is counted on its own row (Dana's row reads \(listRow("Dana") ?? "nothing"))")
        shot(app, "Dana open, her row without a count")
        // Another chat opened: Dana's reply counts again, and Cleo keeps the 1 for needing him without her 2 replies.
        let cleo = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Cleo, '")).firstMatch
        XCTAssertTrue(cleo.exists, "CONTROL: no Cleo row to open")
        cleo.tap()
        let cleoBox = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Cleo'")).firstMatch
        XCTAssertTrue(cleoBox.waitForExistence(timeout: 15), "Cleo's chat did not open")
        XCTAssertTrue(holds(10) { listRow("Dana")?.contains("1 notification") == true },
                      "a chat no longer open still shows no count (Dana's row reads \(listRow("Dana") ?? "nothing"))")
        XCTAssertTrue(holds(10) { listRow("Cleo")?.contains("1 notification") == true },
                      "the open chat's needs-you is not counted, or its replies are (Cleo's row reads \(listRow("Cleo") ?? "nothing"))")
        shot(app, "Cleo open, Dana counted again")
    }

    // kosmos#11766: one column (the standard iPhone) counts Dana's reply again after Back; this fails if closing the chat
    // leaves it in client.chatsShown.
    func testOneColumnShowsTheCountAfterBack() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"]
        app.launch()
        XCTAssertTrue(box(app).waitForExistence(timeout: 40), "Dana's chat did not open")
        XCTAssertTrue(holds(5) { self.backShows(app) }, "CONTROL: an upright phone has no back button")
        back(app)
        let dana = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Dana, '")).firstMatch
        XCTAssertTrue(dana.waitForExistence(timeout: 10), "CONTROL: no Dana row after Back")
        XCTAssertTrue(holds(10) { dana.label.contains("1 notification") }, "after Back the list does not count Dana's reply (it reads \(dana.label))")
        shot(app, "one column, after Back")
    }

    // The page is opened while folded, then the phone unfolds: the list comes back beside it with the tabs.
    func testAPageOpenedFoldedHasTheTabsBackOnAnUnfold() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"])
        let info = BarMenu.roomMore(app), plus = app.buttons["Add a file to this conversation"]
        XCTAssertTrue(info.waitForExistence(timeout: 30), "the room did not open")
        XCTAssertTrue(holds(8) { self.pastMiddle(app, plus) && self.tabsShow(app) }, "CONTROL: unfolded, the room is not beside its list with the tabs")
        fold(app, "sample folded")
        XCTAssertTrue(holds(10) { self.atLeft(app, plus) && !self.tabsShow(app) }, "folded, the room is not alone without the tabs")
        BarMenu.openProjectInfo(app)   // kosmos#10800: Project info is in the room's "..." menu
        let about = words(app, "What it is for")
        XCTAssertTrue(about.waitForExistence(timeout: 10) && !tabsShow(app), "the page opened folded has the tab bar over it")
        fold(app, "sample unfolded")
        XCTAssertTrue(holds(10) { self.pastMiddle(app, about) && self.tabsShow(app) }, "unfolded, the page is not beside its list with the tabs")
        shot(app, "opened folded, unfolded")
        // Three pages deep: a member's chat from that page.
        let member = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Cleo'")).firstMatch
        // kosmos#8956 made the page one scrolling screen with Members below what it is for and its settings, so on a folded
        // or landscape screen the members can start below the fold (train 2, run 47431774469). Up the page, in its own half,
        // a quarter of the screen at a time, slowly and held, so the page never coasts past them.
        untilDone(8, { member.exists && member.isHittable }) {
            let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.75, dy: 0.7))
            from.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.75, dy: 0.45)),
                       withVelocity: .slow, thenHoldForDuration: 0.3)
        }
        XCTAssertTrue(member.waitForExistence(timeout: 5) && member.isHittable, "CONTROL: no Cleo in the page's members (exists \(member.exists))")
        member.tap()
        let chat = labelled(app, "label == %@", "Message Cleo")
        XCTAssertTrue(holds(10) { self.pastMiddle(app, chat) && self.tabsShow(app) }, "a chat three pages deep is not beside the list with the tabs")
        shot(app, "three deep")
    }

    // kosmos#9002 (Josh 12-23 02:25): unfolded and sideways, the agent list's card stopped about 70% across its pane, with an
    // empty band between it and the chat. Upright it fills, and upright is two panes too on the device (with the tab bar along
    // the bottom; the hosted simulator's upright Duo is one column and is not representative), so the fix must leave upright
    // alone: only sideways is there a strip. The working theory: the Duo's strip (a trailing safe area, about
    // 84 points) reaches the LEFT pane's inset-grouped list, which does not touch that edge. An iPhone held sideways has a
    // safe area on BOTH sides (the camera's and its twin), so the same leak would show here as Cleo's row stopping about
    // 79 points short of the chat (59 of safe area plus the list's own margin; about 20 when right). A pass before any fix
    // means this stand-in does not leak, not that the Duo is right.
    // Measured against the chat's pane (the divider), not the list's own bar, which would shrink with a narrowed list.
    // Three launches: as the phone is; with a stand-in strip handed down to the list's pane (KOSMOS_SAMPLE_STRIP, 84 points
    // as on the Duo) and the fix off, the CONTROL that the stand-in narrows the list as Josh saw; and the stand-in with the fix.
    func testSidewaysTheListFillsItsPane() throws {
        let strip = ["KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_STRIP": "84"]
        for (name, env, wantShort) in [("as the phone is", ["KOSMOS_SAMPLE_OPEN": "dana"], false),
                                       ("stand-in strip, fix off", strip.merging(["KOSMOS_SAMPLE_STRIP_NOFIX": "1"]) { $1 }, true),
                                       ("stand-in strip", strip, false)] {
            let app = try launch("1", env)
            XCTAssertTrue(box(app).waitForExistence(timeout: 30), "\(name): Dana's chat did not open")
            XCTAssertTrue(holds(8) { self.beside(app) }, "CONTROL: \(name): the list is not beside the chat")
            sleep(2)
            shot(app, "sideways, " + name)
            XCTAssertGreaterThan(app.frame.width, app.frame.height, "CONTROL: \(name): the window is not sideways (\(app.frame))")
            let chat = chatPane(app)
            // Logged only: the row check below is what places Cleo in the left pane.
            let bars = app.navigationBars.allElementsBoundByIndex.map(\.frame).filter { $0.width > 0 }
            // The agent row is one element labelled "Cleo, <role>, ..." (AgentsView's AgentRow); its cell is the card when
            // the list reports cells, else the row element itself.
            let named = NSPredicate(format: "label BEGINSWITH 'Cleo,'")
            let inList: (CGRect) -> Bool = { $0.width > 0 && $0.maxX <= chat.minX + 1 }
            var cleo = app.cells.containing(named).allElementsBoundByIndex.map(\.frame).filter(inList)
            let byCell = !cleo.isEmpty
            if !byCell { cleo = app.descendants(matching: .any).matching(named).allElementsBoundByIndex.map(\.frame).filter(inList) }
            let edge = cleo.map(\.maxX).max() ?? 0
            // Only the stand-in launches carry it; reading the value of an element that is not there would fail the test.
            let g = app.descendants(matching: .any)["duo-inset-guard"]
            let chain = g.exists ? ((g.value as? String) ?? "none") : "none"
            print("UI-NOTE duo-fill \(name): window \(app.frame), bars \(bars), chat bar \(chat), Cleo's row \(cleo) (by \(byCell ? "cell" : "row element")), lists \(app.collectionViews.allElementsBoundByIndex.map(\.frame)), stand-in chain: \(chain)")
            XCTAssertFalse(cleo.isEmpty, "CONTROL: \(name): Cleo's row is not in the list's pane")
            if wantShort {
                XCTAssertGreaterThan(chat.minX - edge, 60, "CONTROL: \(name): the stand-in strip did not narrow the list (row ends at x \(edge), chat at x \(chat.minX)), so the fix's arm shows nothing: read the UI-NOTE stand-in chain for where the stand-in landed (a misplaced stand-in, not a broken fix)")
            } else {
                XCTAssertLessThanOrEqual(chat.minX - edge, 30, "\(name): Cleo's row ends at x \(edge), \(chat.minX - edge) points short of the chat at x \(chat.minX)")
            }
            app.terminate()
        }
    }

    // An upright phone, as it always was: no tabs in a room or its page, the tabs back with the list.
    func testAnUprightPhoneHidesTheTabsInAProjectAndShowsThemInTheList() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
        app.launch()
        XCTAssertTrue(BarMenu.roomMore(app).waitForExistence(timeout: 30), "the room did not open")
        XCTAssertTrue(stays(5) { !self.tabsShow(app) }, "an upright phone shows the tabs in a project's room")
        BarMenu.openProjectInfo(app)
        XCTAssertTrue(words(app, "What it is for").waitForExistence(timeout: 10) && stays(5) { !self.tabsShow(app) }, "an upright phone shows the tabs over a project's page")
        // A task opened from the project's page keeps the tabs hidden, as the rest of a project does (a change on purpose:
        // the task page used to bring them back; Josh 11-03, no nav inside a project).
        let inProject = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Choose the cover photo'")).firstMatch
        untilDone(4, { inProject.exists && inProject.isHittable }) { app.swipeUp() }
        XCTAssertTrue(inProject.waitForExistence(timeout: 10), "CONTROL: the project's page lists no task to open")
        inProject.tap()
        XCTAssertTrue(app.navigationBars["Task 7"].waitForExistence(timeout: 10), "CONTROL: the task did not open from the project's page")
        XCTAssertTrue(stays(5) { !self.tabsShow(app) }, "the tabs show over a task opened inside a project")
        back(app)
        back(app)
        XCTAssertTrue(BarMenu.roomMore(app).waitForExistence(timeout: 10), "CONTROL: back did not return to the room")
        XCTAssertTrue(stays(5) { !self.tabsShow(app) }, "the tabs show over the room on the way back")
        back(app)
        XCTAssertTrue(holds(8) { self.tabsShow(app) }, "the tabs did not come back with the list")
        shot(app, "upright, back in the list")
        // A task's page keeps its tabs, as it always has.
        app.tabBars.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Tasks'")).firstMatch.tap()
        let task = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Choose the cover photo'")).firstMatch
        XCTAssertTrue(task.waitForExistence(timeout: 10), "no tasks")
        task.tap()
        XCTAssertTrue(app.navigationBars["Task 7"].waitForExistence(timeout: 10) && tabsShow(app), "an upright phone lost the tabs on a task's page")
    }
}
