import UIKit
import XCTest

// kosmos#9002: on an unfolded iPhone Duo (both size classes regular) the Agents list and the open chat are side by side, and
// a fold or an unfold keeps the chat and the words typed into it. Sample agents, with KOSMOS_SAMPLE_REGULAR standing in for
// Duo. Sideways, for a width two panes need. Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1. It runs in ios-duo.yml's
// iPhone-held-sideways job (kosmos#11770), not on the Duo simulator, which does not rotate.
class DuoPanesCase: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }
    override func tearDown() { XCUIDevice.shared.orientation = .portrait; super.tearDown() }

    func launch(_ regular: String?, _ env: [String: String] = ["KOSMOS_SAMPLE_OPEN": "dana"], arguments: [String] = []) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        XCUIDevice.shared.orientation = .landscapeLeft
        let app = XCUIApplication()
        app.launchArguments += arguments
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1"].merging(env) { $1 }
        if let regular { app.launchEnvironment["KOSMOS_SAMPLE_REGULAR"] = regular }
        app.launch()
        return app
    }
    func box(_ app: XCUIApplication) -> XCUIElement {
        // "Dana Montgomery" is Dana's name under KOSMOS_SAMPLE_LONGNAMES (kosmos#11800).
        app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana' OR label == 'Message Dana Montgomery'")).firstMatch
    }
    func row(_ app: XCUIApplication) -> XCUIElement { app.staticTexts["Cleo"].firstMatch }
    // Beside: the message box starts right of the list's row. Judged by frames, never by isHittable: asking that of a row a
    // fold is taking away fails the test by itself.
    func beside(_ app: XCUIApplication) -> Bool {
        guard box(app).exists, row(app).exists else { return false }
        let b = box(app).frame, r = row(app).frame
        return b.width > 0 && r.width > 0 && r.maxX > 0 && b.minX > r.maxX
    }
    // Alone: the box starts near the left edge, so the chat has the whole width.
    func alone(_ app: XCUIApplication) -> Bool { box(app).exists && box(app).frame.width > 0 && box(app).frame.minX < app.frame.width * 0.25 }
    // The most of that pane a bubble's text may take. The app allows 0.78 of its own measure of the pane, which is wider than
    // the navigation bar read here; a bubble sized to the whole screen still fails it.
    let bubbleShare: CGFloat = 0.85
    // The chat's pane: the right-most navigation bar (the list has its own in two panes; folded there is one).
    func chatPane(_ app: XCUIApplication) -> CGRect {
        let bars = app.navigationBars.allElementsBoundByIndex.map(\.frame).filter { $0.width > 0 }
        return bars.max { $0.minX < $1.minX } ?? app.frame
    }
    // A row of the list, by its whole label, left of the open chat's pane (the chat's own elements may name the agent too).
    func listRow(_ app: XCUIApplication, _ name: String) -> String? {
        let edge = chatPane(app).minX
        return app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name + ", ")).allElementsBoundByIndex
            .first { $0.frame.width > 0 && $0.frame.maxX <= edge }?.label
    }
    // The widest message text inside that pane.
    func widestMessage(_ app: XCUIApplication, in pane: CGRect) -> CGFloat {
        app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Message ' AND label CONTAINS ' of 260'")).allElementsBoundByIndex
            .map(\.frame).filter { $0.width > 0 && $0.minX >= pane.minX - 1 && $0.maxX <= pane.maxX + 1 }.map(\.width).max() ?? 0
    }
    // Folds or unfolds by the app's own control, then waits for the control to show its new state. The checks that follow
    // are what show the layout moved.
    func fold(_ app: XCUIApplication, _ want: String) {
        let c = app.descendants(matching: .any).matching(identifier: "duo-sample-fold").firstMatch
        XCTAssertTrue(c.waitForExistence(timeout: 10), "CONTROL: the sample fold control is not there")
        c.tap()
        XCTAssertTrue(holds(10) { c.label == want }, "the sample did not become \(want) (it reads \(c.label))")
    }
    func shot(_ app: XCUIApplication, _ name: String) {
        // The app's own picture of a sideways window is cut off, so the whole screen.
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        // Named as a design shot (kosmos#11800), so ios-duo.yml keeps it on a green run too. No dot in the name: the
        // result bundle takes everything after the first dot as the file's extension.
        a.name = "design-shot-panes-" + name.replacingOccurrences(of: ".", with: "_"); a.lifetime = .keepAlways; add(a)
    }
    // Polled, since the fold (a timer, or the test's own tap) takes effect a moment later: true as soon as it holds, false at the end of the wait.
    func holds(_ seconds: TimeInterval, _ what: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end { if what() { return true }; usleep(300_000) }
        return what()
    }
    // For a "never shows" check (review 23): true within `seconds`, then still true on every sample for `settle` more, so a
    // first sample taken mid-transition cannot pass it.
    func stays(_ seconds: TimeInterval, settle: TimeInterval = 2, _ what: () -> Bool) -> Bool {
        guard holds(seconds, what) else { return false }
        let end = Date().addingTimeInterval(settle)
        while Date() < end { if !what() { return false }; usleep(300_000) }
        return true
    }

    // Back belongs to one column: beside its list there is nothing to go back to.
    func backShows(_ app: XCUIApplication) -> Bool {
        app.navigationBars.buttons.matching(NSPredicate(format: "identifier == 'BackButton' OR label == 'Back'")).allElementsBoundByIndex.contains { $0.frame.width > 0 }
    }

    func back(_ app: XCUIApplication) {
        app.navigationBars.buttons.matching(NSPredicate(format: "identifier == 'BackButton' OR label == 'Back'")).firstMatch.tap()
    }

    // The tabs show beside a list and never over an open page on one column.
    func tabsShow(_ app: XCUIApplication) -> Bool {
        let b = app.tabBars.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Settings'")).firstMatch
        return b.exists && b.frame.width > 0 && b.frame.maxY <= app.frame.height && b.frame.minY >= 0
    }
    func words(_ app: XCUIApplication, _ text: String) -> XCUIElement { app.staticTexts[text].firstMatch }
    func labelled(_ app: XCUIApplication, _ format: String, _ arg: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: format, arg)).firstMatch
    }
    func pastMiddle(_ app: XCUIApplication, _ e: XCUIElement) -> Bool { e.exists && e.frame.width > 0 && e.frame.minX > app.frame.width * 0.25 }
    func atLeft(_ app: XCUIApplication, _ e: XCUIElement) -> Bool { e.exists && e.frame.width > 0 && e.frame.minX < app.frame.width * 0.25 }
}

final class DuoPanesUITests: DuoPanesCase {
    // CONTROL: an upright phone with no stand-in (regular height, compact width) is one column, with its back button.
    func testAnUprightPhoneIsOneColumn() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"]
        app.launch()
        XCTAssertTrue(box(app).waitForExistence(timeout: 40), "Dana's chat did not open")
        sleep(2)
        shot(app, "control, upright")
        XCTAssertTrue(alone(app) && !beside(app), "an upright phone is not one column (box \(box(app).frame))")
        XCTAssertFalse(tabsShow(app), "an upright phone shows the tabs over an open chat")
        XCTAssertTrue(backShows(app), "an upright phone has no back button on an open chat")
    }

    // CONTROL: the same phone, sideways, with no stand-in, keeps its one column.
    func testSidewaysWithoutTheStandInIsOneColumn() throws {
        let app = try launch(nil)
        XCTAssertTrue(box(app).waitForExistence(timeout: 40), "Dana's chat did not open")
        sleep(2)
        shot(app, "control, one column")
        XCTAssertTrue(alone(app) && !beside(app), "without the stand-in the chat does not have the whole width (box \(box(app).frame))")
    }

    func testTheListIsBesideTheChatAndAFoldKeepsTheChatAndTheDraft() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_THEME": "light"])
        var lightBars: [(String, CGFloat?)] = []   // read at each picture, judged at the end so a bad read stops no check
        XCTAssertTrue(box(app).waitForExistence(timeout: 30), "Dana's chat did not open")
        XCTAssertTrue(holds(5) { self.tabsShow(app) }, "CONTROL: unfolded, no tabs beside the chat")
        // Beside its list the tabs show, so the message box must sit above them, not under (#7847's 170 pt stacking).
        let bar = app.tabBars.firstMatch
        XCTAssertTrue(box(app).frame.maxY <= bar.frame.minY + 1, "unfolded, the message box is under the tab bar (box \(box(app).frame), bar \(bar.frame))")
        XCTAssertFalse(backShows(app), "unfolded, the chat has a back button with no list under it")
        shot(app, "unfolded")
        XCTAssertTrue(holds(8) { self.beside(app) }, "unfolded, the list is not beside the chat (row \(row(app).frame), box \(box(app).frame))")
        lightBars.append(("unfolded", barBrightness(app)))
        box(app).tap()
        box(app).typeText("kept words")
        XCTAssertTrue(((box(app).value as? String) ?? "").contains("kept words"), "CONTROL: the words were not typed")
        fold(app, "sample folded")
        XCTAssertTrue(holds(50) { self.alone(app) }, "the fold never came, or Dana's chat is gone (box exists \(box(app).exists))")
        XCTAssertTrue(holds(5) { self.backShows(app) }, "folded, the open chat has no back button to its list")
        XCTAssertTrue(stays(5) { !self.tabsShow(app) }, "folded, the tab bar is over the chat")
        shot(app, "folded")
        lightBars.append(("folded", barBrightness(app)))
        XCTAssertTrue(((box(app).value as? String) ?? "").contains("kept words"), "folded, the draft is gone (the box reads \((box(app).value as? String ?? "").debugDescription))")
        fold(app, "sample unfolded")
        XCTAssertTrue(holds(60) { self.beside(app) }, "the unfold never came, or Dana's chat is gone (box exists \(box(app).exists))")
        XCTAssertTrue(((box(app).value as? String) ?? "").contains("kept words"), "unfolded again, the draft is gone")
        shot(app, "unfolded again")
        lightBars.append(("unfolded again", barBrightness(app)))
        // kosmos#11800 item 2 (Josh 12-23): the open agent's row is marked in the list beside the chat (selected), the
        // others are not, and the mark moves to the row tapped next. Rows are dragged into view first (the window is short).
        // A fresh launch, so the keyboard from the typing above is not over the list.
        app.terminate()
        do {
            let app = try launch("tap")
            XCTAssertTrue(box(app).waitForExistence(timeout: 30) && holds(8) { self.beside(app) }, "CONTROL: relaunched, the list is not beside Dana's chat")
            // A list row, not a chat bubble: a bubble's label is "<name>, <time>: <words>", so it has a colon.
            func agentRow(_ name: String) -> XCUIElement {
                app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@ AND NOT (label CONTAINS ':')", name + ",")).firstMatch
            }
            // Drags toward the row: by its frame when it is in the tree, else the way `up` says (true: it is higher in the list).
            func reveal(_ row: XCUIElement, up: Bool = false) {
                let low = app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.7)), high = app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.35))
                for _ in 0..<8 where !(row.exists && row.isHittable) {
                    let towardTop = row.exists ? row.frame.midY < app.frame.midY : up
                    if towardTop { high.press(forDuration: 0.05, thenDragTo: low) } else { low.press(forDuration: 0.05, thenDragTo: high) }
                }
            }
            let dana = agentRow("Dana"), farah = agentRow("Farah")
            reveal(dana)
            XCTAssertTrue(dana.exists && dana.isHittable, "Dana's row cannot be read in the list beside her chat")
            XCTAssertTrue(dana.isSelected, "Dana's chat is open but her row is not marked")
            reveal(farah)
            XCTAssertTrue(farah.exists && farah.isHittable, "Farah's row cannot be read in the list beside the chat")
            XCTAssertFalse(farah.isSelected, "Farah's row is marked though her chat is not open")
            farah.tap()
            let moved = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isSelected == true"), object: farah)
            XCTAssertEqual(XCTWaiter().wait(for: [moved], timeout: 10), .completed, "tapping Farah did not mark her row")
            let farahBox = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Farah'")).firstMatch
            XCTAssertTrue(farahBox.waitForExistence(timeout: 10) && farahBox.frame.minX > app.frame.width * 0.25, "CONTROL: Farah's chat did not open in the chat's pane (box \(farahBox.frame))")
            XCTAssertTrue(stays(3) { !self.box(app).exists }, "CONTROL: Dana's chat is still shown after tapping Farah")
            shot(app, "mark moved to Farah")
            reveal(dana, up: true)
            XCTAssertTrue(dana.exists, "Dana's row cannot be found again after Farah's chat opened")
            XCTAssertFalse(dana.isSelected, "Dana's row is still marked after Farah's chat opened")
        }
        // The control for the dark test's reading of the same bar: light here, so that reading can come out either way.
        for (name, b) in lightBars {
            XCTAssertNotNil(b, "\(name): the chat's bar could not be read")
            if let b { XCTAssertGreaterThan(b, 0.5, "\(name): the chat's bar in a light picture is not light (mean brightness \(b))") }
        }
    }


    // A reader higher up a long chat is still looking at the same message after a fold and after the unfold.
    func testAFoldKeepsTheReadersPlaceInALongChat() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "1"])
        XCTAssertTrue(box(app).waitForExistence(timeout: 30), "Dana's chat did not open")
        XCTAssertTrue(holds(8) { self.beside(app) }, "CONTROL: the list is not beside the chat")
        let newest = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Message 260 of 260'")).firstMatch
        XCTAssertTrue(newest.waitForExistence(timeout: 15), "CONTROL: the chat did not open at its newest message")
        for _ in 0..<3 {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.3)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.65)))
        }
        sleep(3)
        XCTAssertFalse(newest.exists && newest.frame.minY < app.frame.height && newest.isHittable, "CONTROL: the drags did not move the reader up")
        let rows = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Message ' AND label CONTAINS ' of 260'")).allElementsBoundByIndex
        let middle = app.frame.height * 0.35
        guard let held = rows.filter({ $0.frame.minY > 60 && $0.frame.maxY < app.frame.height * 0.7 }).min(by: { abs($0.frame.midY - middle) < abs($1.frame.midY - middle) })?.label
        else { XCTFail("CONTROL: no message in the middle of the screen"); return }
        let row = app.staticTexts.matching(NSPredicate(format: "label == %@", held)).firstMatch
        let y0 = row.frame.midY
        shot(app, "scrolled, unfolded")
        func kept(_ when: String) {
            sleep(2)
            shot(app, "scrolled, " + when)
            XCTAssertTrue(row.exists && row.frame.minY > 0 && row.frame.maxY < app.frame.height, "\(when): '\(held)' is no longer on screen (exists \(row.exists))")
            print("UI-NOTE kosmos#9002 \(when): '\(held)' moved \(Int((row.exists ? row.frame.midY : 9999) - y0)) pt")
            if row.exists { XCTAssertLessThan(abs(row.frame.midY - y0), 130, "\(when): '\(held)' moved") }
        }
        fold(app, "sample folded")
        XCTAssertTrue(holds(60) { self.alone(app) }, "the fold never came, or the chat is gone")
        kept("folded")
        fold(app, "sample unfolded")
        XCTAssertTrue(holds(70) { self.beside(app) }, "the unfold never came, or the chat is gone")
        kept("unfolded again")
    }

    // A project's room beside its list, then its info page: a fold and an unfold keep the page; another project picked in the
    // list while that page is open shows that project's room, with the page gone.
    func testAProjectsPagesStayThroughAFoldAndAnotherProjectReplacesThem() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"])
        let info = BarMenu.roomMore(app)   // kosmos#10800: the room's "..." button, Project info inside it
        XCTAssertTrue(info.waitForExistence(timeout: 30), "the room did not open")
        XCTAssertTrue(holds(8) { self.pastMiddle(app, app.buttons["Add a file to this conversation"]) }, "unfolded, the room is not beside the list")
        shot(app, "project, unfolded")
        BarMenu.openProjectInfo(app)
        let about = words(app, "What it is for")
        XCTAssertTrue(about.waitForExistence(timeout: 10) && holds(5) { self.pastMiddle(app, about) }, "the project's page is not beside the list")
        fold(app, "sample folded")
        XCTAssertTrue(holds(50) { self.atLeft(app, about) }, "folded, the project's page is gone (exists \(about.exists))")
        XCTAssertTrue(stays(5) { !self.tabsShow(app) }, "folded, the tab bar is over the project's page")
        shot(app, "project page, folded")
        fold(app, "sample unfolded")
        XCTAssertTrue(holds(60) { self.pastMiddle(app, about) }, "unfolded again, the project's page is gone")
        XCTAssertTrue(holds(5) { self.tabsShow(app) }, "unfolded again, the tabs are gone beside the project's page")
        shot(app, "project page, unfolded again")
        let other = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Website'")).firstMatch
        XCTAssertTrue(other.exists, "CONTROL: no Website row in the list")
        other.tap()
        XCTAssertTrue(holds(10) { !about.exists && self.pastMiddle(app, app.buttons["Add a file to this conversation"]) },
                      "another project did not replace the page (page still there \(about.exists))")
        sleep(2)
        shot(app, "another project")
    }

    // A task's page beside the list, kept through a fold; an agent's Answer in the list then takes its place.
    func testATaskStaysThroughAFoldAndAnswerReplacesIt() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_TAB": "tasks"])
        let task = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Choose the cover photo'")).firstMatch
        XCTAssertTrue(task.waitForExistence(timeout: 30), "no tasks")
        XCTAssertTrue(words(app, "Choose a task").waitForExistence(timeout: 10), "unfolded, nothing says to choose a task")
        shot(app, "tasks, nothing open")
        task.tap()
        sleep(3)
        shot(app, "task, unfolded")
        // The page's own bar title, so this does not depend on the sample task's contents.
        let bar = app.navigationBars.matching(identifier: "Task 7").firstMatch
        print("UI-NOTE kosmos#9002 bars: \(app.navigationBars.allElementsBoundByIndex.map(\.identifier))")
        XCTAssertTrue(pastMiddle(app, bar) && !words(app, "Choose a task").exists, "the task is not beside the list")
        fold(app, "sample folded")
        XCTAssertTrue(holds(50) { self.atLeft(app, bar) }, "folded, the task is gone")
        shot(app, "task, folded")
        fold(app, "sample unfolded")
        XCTAssertTrue(holds(60) { self.pastMiddle(app, bar) }, "unfolded again, the task is gone")
        let answer = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Answer'")).firstMatch
        XCTAssertTrue(answer.exists, "CONTROL: no Answer in the list")
        answer.tap()
        let cleo = labelled(app, "label == %@", "Message Cleo")
        XCTAssertTrue(holds(10) { self.pastMiddle(app, cleo) && !bar.exists }, "Answer did not put Cleo's chat in the task's place")
        sleep(2)
        shot(app, "answer")
    }

    // A long message's bubble is sized to its pane, not the screen.
    func testALongBubbleIsSizedToItsPane() throws {
        let app = try launch("1", ["KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "varied"])
        XCTAssertTrue(box(app).waitForExistence(timeout: 30) && holds(8) { self.beside(app) }, "CONTROL: the list is not beside the chat")
        UIKitListArm.assertDrawn(app)
        sleep(3)
        shot(app, "long bubbles")
        let pane = chatPane(app)
        let widest = widestMessage(app, in: pane)
        print("UI-NOTE kosmos#9002 widest bubble text \(Int(widest)) in a pane of \(Int(pane.width)), window \(Int(app.frame.width))")
        XCTAssertGreaterThan(widest, 0, "CONTROL: no messages drawn in the chat's pane")
        XCTAssertLessThan(pane.width, app.frame.width * 0.9, "CONTROL: the chat's navigation bar spans the window, so the pane was not measured")
        let limit = pane.width * bubbleShare
        print("UI-NOTE kosmos#9002 bound \(Int(limit))")
        XCTAssertLessThanOrEqual(widest, limit, "a bubble's text is wider than its pane's share")
    }

    // kosmos#11800 (Josh 12-23, build 96): beside a Working pill the agent's name shrank to "S..." or "...". The list beside
    // Dana's open chat, and Dana is Working in the sample. Each row reports, in Debug builds only, whether its name is drawn
    // whole (not truncated and not under the pill) and which layout it is in (AgentRow's nameReading; "name unmeasured"
    // until measured, which fails here too).
    //   default and XXXL text: Dana's short name reads whole; Farah (idle, no pill) reads whole too, the per-run control.
    //   KOSMOS_SAMPLE_LONGNAMES: Dana's long name cannot share a line with her pill, so her row must be stacked (the pill
    //   under the role); Farah's name is too long for any row, and with no pill it truncates as before: "name cut", the
    //   check that the reading can say cut.
    func testAWorkingRowKeepsTheWholeName() throws {
        var defaultHeight: CGFloat?
        let runs: [(String, [String], [String: String])] = [
            ("default", [], [:]),
            ("xxxl", ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryXXXL"], [:]),
            ("long", [], ["KOSMOS_SAMPLE_LONGNAMES": "1"]),
        ]
        for (size, args, extra) in runs {
            let app = try launch("1", ["KOSMOS_SAMPLE_OPEN": "dana"].merging(extra) { $1 }, arguments: args)
            XCTAssertTrue(box(app).waitForExistence(timeout: 30) && holds(8) { self.beside(app) }, "CONTROL, \(size): the list is not beside the chat")
            // A list row, not a chat bubble: a bubble's label is "<name>, <time>: <words>", so it has a colon.
            func agentRow(_ name: String) -> XCUIElement {
                app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@ AND NOT (label CONTAINS ':')", name)).firstMatch
            }
            // The window is short sideways: drag the list (its pane is the window's left part) until the row can be read.
            func reveal(_ row: XCUIElement) {
                let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.7)), to = app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.35))
                for _ in 0..<5 where !(row.exists && row.isHittable) { from.press(forDuration: 0.05, thenDragTo: to) }
                for _ in 0..<5 where !(row.exists && row.isHittable) { to.press(forDuration: 0.05, thenDragTo: from) }
            }
            // The reading is set after layout: wait until it is measured and the same twice 0.5 s apart (or 10 s).
            func measured(_ row: XCUIElement) -> String {
                let until = Date().addingTimeInterval(10)
                var last = row.value as? String ?? "no value"
                while Date() < until {
                    usleep(500_000)
                    let now = row.value as? String ?? "no value"
                    if now == last && now != "name unmeasured" { return now }
                    last = now
                }
                return last
            }
            let dana = agentRow(size == "long" ? "Dana Montgomery," : "Dana,")
            reveal(dana)
            XCTAssertTrue(dana.waitForExistence(timeout: 10) && dana.isHittable, "\(size): Dana's row cannot be read in the list beside the chat")
            XCTAssertLessThanOrEqual(dana.frame.width, 360, "\(size): the list is not the narrow pane beside the chat (row \(dana.frame.width) wide)")
            if size == "default" { defaultHeight = dana.frame.height }
            // The larger size must have taken: Dana's row is taller than at the default size.
            if size == "xxxl", let d = defaultHeight {
                XCTAssertGreaterThan(dana.frame.height, d + 4, "xxxl: the text size did not change (row \(dana.frame.height) tall, \(d) at the default)")
            }
            XCTAssertTrue(dana.label.contains("Working"), "\(size): Dana's row does not say Working, so this is not the case under test (\(dana.label))")
            let danaReading = measured(dana)
            print("UI-NOTE kosmos#11800 working row, \(size): Dana \(dana.frame) value \(danaReading), label \(dana.label)")
            shot(app, "working row " + size)
            if size == "long" {
                XCTAssertEqual(danaReading, "name whole, stacked", "long: Dana's long name should be whole, with her pill under the role")
            } else if size == "default" {
                // Her short name and the pill fit on one line, so the row must not stack (it would if the role's width counted).
                XCTAssertEqual(danaReading, "name whole, one line", "default: Dana's name is cut or under her Working pill, or her row stacked (\(danaReading), row \(dana.frame.width) wide)")
            } else {
                XCTAssertTrue(danaReading.hasPrefix("name whole"), "\(size): Dana's name is cut or under her Working pill (\(danaReading), row \(dana.frame.width) wide)")
            }
            let farah = agentRow(size == "long" ? "Farah Abernathy-Castellanos of the Accounts Office," : "Farah,")
            reveal(farah)
            XCTAssertTrue(farah.waitForExistence(timeout: 10) && farah.isHittable, "\(size): Farah's row cannot be read in the list beside the chat")
            let farahReading = measured(farah)
            print("UI-NOTE kosmos#11800 working row, \(size): Farah value \(farahReading)")
            if size == "long" {
                XCTAssertEqual(farahReading, "name cut, one line", "long: Farah's name (no pill, longer than the row) should truncate on one line")
            } else {
                XCTAssertEqual(farahReading, "name whole, one line", "\(size): CONTROL, Farah's row (no pill) does not read whole on one line")
            }
            app.terminate()
        }
    }

    // kosmos#11836 (item 1 of #9002, Josh 12-24): beside the open page, a list's rows fill their pane, ending a row's own margin
    // short of the divider; folded to one column, the list keeps clear of the camera. On the Duo held sideways the window's
    // trailing safe area reached the list's page and its rows stopped about 100 pt short of the divider. The simulators here do
    // not show that (the hosted Duo does not turn, and in two panes this stand-in's list page takes no trailing inset), so these guard the
    // layout around the fix in TwoPanes.swift; the phone's layout report (LayoutProbe) is what saw the bug.
    // The pane is the left-most list (a collection) on the screen; the row is the top cell in it (an inset-grouped card).
    func listRead(_ app: XCUIApplication, _ what: String) -> (row: CGRect, pane: CGRect)? {
        let lists: [XCUIElement] = app.collectionViews.allElementsBoundByIndex.filter { (e: XCUIElement) -> Bool in e.frame.width > 0 && e.frame.minX >= -1 }
        guard let list = lists.min(by: { (a: XCUIElement, b: XCUIElement) -> Bool in a.frame.minX < b.frame.minX }) else { return nil }
        let pane = list.frame
        let frames: [CGRect] = list.cells.allElementsBoundByIndex.map { (c: XCUIElement) -> CGRect in c.frame }
        let cards: [CGRect] = frames.filter { (f: CGRect) -> Bool in f.width > 0 && f.height >= 40 && f.minY >= 0 }
        guard let row = cards.min(by: { (a: CGRect, b: CGRect) -> Bool in a.minY < b.minY }) else { return nil }
        print("UI-NOTE kosmos#11836 \(what): row \(row), pane \(pane), left \(row.minX - pane.minX), right \(pane.maxX - row.maxX), window \(app.frame)")
        return (row, pane)
    }
    // The list's rows load on their own: read until a row is there (or 10 s).
    func listReadWhenLoaded(_ app: XCUIApplication, _ what: String) -> (row: CGRect, pane: CGRect)? {
        var got: (row: CGRect, pane: CGRect)?
        _ = holds(10) { got = self.listRead(app, what); return got != nil }
        return got
    }
    // Beside: the row ends 8 to 28 pt short of the pane's right edge (its own 16 pt margin, and slack), and no more than 30 pt
    // short of the open page's left edge (the right-most navigation bar), so a list narrower than its pane fails too. When the
    // list fills its pane the two are expected to differ only by the Divider (under 1 pt; the UI-NOTE line shows it): tighten
    // one bound, tighten both. The phone showed 100.
    func assertFillsItsPane(_ app: XCUIApplication, _ what: String) {
        guard let r = listReadWhenLoaded(app, what) else { XCTFail("CONTROL, \(what): no list with a row in it"); return }
        XCTAssertLessThan(r.pane.width, app.frame.width * 0.6, "CONTROL, \(what): the list is not a pane beside the open page (\(r.pane))")
        let right = r.pane.maxX - r.row.maxX
        XCTAssertLessThanOrEqual(right, 28, "\(what): the rows stop \(right) pt short of the list's right edge")
        XCTAssertGreaterThanOrEqual(right, 8, "\(what): the rows run to the list's right edge (\(right) pt to spare)")
        let open = chatPane(app)
        XCTAssertGreaterThan(open.minX, r.pane.minX + 100, "CONTROL, \(what): the right-most bar is not the open page's (\(open))")
        let toDivider = open.minX - r.row.maxX
        print("UI-NOTE kosmos#11836 \(what): open page's bar \(open), rows end \(toDivider) pt short of it")
        XCTAssertLessThanOrEqual(toDivider, 30, "\(what): the rows stop \(toDivider) pt short of the open page")
    }

    func testTheAgentListFillsItsPaneAndKeepsClearOfTheCameraFolded() throws {
        let app = try launch("tap")
        XCTAssertTrue(box(app).waitForExistence(timeout: 30) && holds(15) { self.beside(app) }, "CONTROL: the list is not beside the chat")
        sleep(2)
        shot(app, "list rows, agents")
        assertFillsItsPane(app, "agents")
        // Folded: one column, the chat over the list; back to the list, whose rows keep the window's inset on the right (the
        // stand-in's sideways inset is about 60 pt, so more than 40 pt is kept), as the phone keeps its camera's room.
        fold(app, "sample folded")
        XCTAssertTrue(holds(50) { self.alone(app) } && holds(5) { self.backShows(app) }, "CONTROL: folded, the chat is not alone with a way back")
        back(app)
        XCTAssertTrue(holds(10) { self.atLeft(app, self.row(app)) && !self.box(app).exists }, "CONTROL: folded, back did not show the list")
        sleep(2)
        shot(app, "list rows, folded")
        guard let f = listReadWhenLoaded(app, "agents, folded") else { XCTFail("CONTROL: folded, no list with a row in it"); return }
        XCTAssertGreaterThan(f.pane.width, app.frame.width * 0.8, "CONTROL: folded, the list is not the whole width (\(f.pane))")
        XCTAssertGreaterThanOrEqual(app.frame.maxX - f.row.maxX, 40, "folded, the rows run under the camera (\(app.frame.maxX - f.row.maxX) pt kept on the right)")
    }

    func testTheProjectListFillsItsPane() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"])
        let add = app.buttons["Add a file to this conversation"]
        XCTAssertTrue(add.waitForExistence(timeout: 30) && holds(15) { self.pastMiddle(app, add) }, "CONTROL: the room is not beside the project list")
        sleep(2)
        shot(app, "list rows, projects")
        assertFillsItsPane(app, "projects")
    }

    // The tab bar floats over the list: its last row can still be read above it.
    func testTheListsLastRowClearsTheTabBar() throws {
        let app = try launch("1")
        XCTAssertTrue(box(app).waitForExistence(timeout: 30) && holds(8) { self.beside(app) }, "CONTROL: the list is not beside the chat")
        for _ in 0..<4 {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.7)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.2)))
        }
        sleep(2)
        shot(app, "list's end")
        // The lowest row drawn in the list's own pane (the chat is another list), and the list is at its end: nothing is under it.
        let pane = app.collectionViews.allElementsBoundByIndex.flatMap { $0.cells.allElementsBoundByIndex }.filter { $0.frame.maxX < app.frame.width * 0.5 && $0.frame.width > 0 }
        let last = pane.max { $0.frame.maxY < $1.frame.maxY }
        let bar = app.tabBars.firstMatch
        print("UI-NOTE kosmos#9002 last row \(String(describing: last?.frame)), tab bar \(bar.exists ? String(describing: bar.frame) : "none"), buttons \(app.tabBars.buttons.allElementsBoundByIndex.map(\.frame))")
        XCTAssertTrue(bar.exists, "CONTROL: no tab bar beside the chat")
        guard let last else { XCTFail("CONTROL: no rows in the list's pane"); return }
        XCTAssertTrue(last.staticTexts["Ivy"].exists, "CONTROL: the drags did not reach the list's last row (\(last.staticTexts.allElementsBoundByIndex.map(\.label)))")
        // Only where they share a column: a bar narrower than the window covers nothing beside it.
        let covered = app.tabBars.buttons.allElementsBoundByIndex.contains { $0.frame.intersects(last.frame) }
        XCTAssertFalse(covered, "the tab bar covers the list's last row (\(last.frame))")
    }

    // On 11-26 (kosmos#9002), on CI's iPhone 17e with iOS 26.5, it timed out reading the screen at the first fold with this
    // long chat open, 3 runs of 3. ios-duo.yml runs it on iOS 27.2 (kosmos#11770).
    // A long bubble follows its pane: bounded beside the list, wider when folded alone, bounded again on the unfold.
    func testALongBubbleFollowsItsPaneThroughAFoldAndAnUnfold() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "varied"])
        XCTAssertTrue(box(app).waitForExistence(timeout: 30) && holds(8) { self.beside(app) }, "CONTROL: unfolded, the list is not beside the chat")
        UIKitListArm.assertDrawn(app)
        func widest() -> (text: CGFloat, pane: CGFloat) { let p = chatPane(app); return (widestMessage(app, in: p), p.width) }
        sleep(3)
        let open = widest()
        XCTAssertGreaterThan(open.text, 0, "CONTROL: no messages drawn in the chat's pane")
        XCTAssertLessThan(open.pane, app.frame.width * 0.9, "CONTROL: unfolded, the chat's pane was not measured apart from the list")
        XCTAssertLessThanOrEqual(open.text, open.pane * bubbleShare, "unfolded, a bubble's text is wider than its pane's share")
        fold(app, "sample folded")
        XCTAssertTrue(holds(10) { self.alone(app) }, "CONTROL: folded, the chat is not alone")
        sleep(3)
        let folded = widest()
        print("UI-NOTE kosmos#9002 widest bubble text unfolded \(Int(open.text)) of \(Int(open.pane)), folded \(Int(folded.text)) of \(Int(folded.pane))")
        // kosmos#9002 item 2: red without the fix on some runs (run 51421088194: 340 of 511 unfolded, still 340 of 874 folded).
        shot(app, "long bubbles folded")   // before the check, so a red run still has the picture
        XCTAssertGreaterThan(folded.text, open.text + 20, "folded, the bubbles kept the narrow pane's width")
        fold(app, "sample unfolded")
        XCTAssertTrue(holds(10) { self.beside(app) }, "CONTROL: unfolded again, the list is not beside the chat")
        sleep(3)
        let again = widest()
        XCTAssertGreaterThan(again.text, 0, "CONTROL: no messages drawn after the unfold")
        XCTAssertLessThanOrEqual(again.text, again.pane * bubbleShare, "unfolded again, the bubbles kept the whole screen's width")
        shot(app, "long bubbles unfolded again")
    }

    // kosmos#11791: a project's room through a fold, as the chat's check above. The room's list once took the pane's width
    // only from the environment and kept the narrow width after a fold (run 51638384737); RoomView now hands it. Nine posts, the
    // newest one tall (KOSMOS_SAMPLE_ROOM_TALL=last): 30 lines of about 500 pt each (an estimate), so a bubble on the
    // unfolded pane's width wraps each line in two and a bubble on the folded width keeps each on one. On the UIKit room
    // list a post is one accessibility element (RoomBubble combines its children, the avatar among them) that fills its
    // row, so its width says nothing about the bubble (RoomListUITests); its HEIGHT follows the bubble's width, and that
    // is what is measured.
    func testARoomsLongPostFollowsItsPaneThroughAFoldAndAnUnfold() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                     "KOSMOS_SAMPLE_ROOM_LONG": "9", "KOSMOS_SAMPLE_ROOM_TALL": "last", "KOSMOS_SAMPLE_ROOMLIST": "1"])
        // The room list people get: a sample run that names no list draws the old SwiftUI one (RoomView.uikitRoomChosen).
        XCTAssertTrue(app.collectionViews["room-list-uikit"].waitForExistence(timeout: 30), "CONTROL: the room was not drawn by the UIKit list, the one a phone draws")
        let roomBox = app.textBoxes(matching: NSPredicate(format: "label == 'Post to everyone on this project'")).firstMatch
        // The tall post's element in the room's pane: of every element carrying its words, the smallest, never a cell or
        // container around it (RoomListUITests' smallest). n is how many matched, h its height, w its width, x where it starts.
        func tall() -> (h: CGFloat, w: CGFloat, x: CGFloat, n: Int, pane: CGFloat) {
            let p: CGRect = chatPane(app)
            for _ in 0..<3 {
                let query = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Post 9 of 9, a tall one"))
                // Read by snapshot, as RoomListUITests' frame(): a cell recycled between the count and the read gives no frame
                // here, where a plain .frame read records a failure of its own.
                let frames: [CGRect] = query.allElementsBoundByIndex
                    .compactMap { (e: XCUIElement) -> CGRect? in try? e.snapshot().frame }
                    .filter { (f: CGRect) -> Bool in !f.isNull && !f.isInfinite && f.height > 1 && f.minX >= p.minX - 1 && f.maxX <= p.maxX + 1 }
                if let post = frames.min(by: { (a: CGRect, b: CGRect) -> Bool in a.width * a.height < b.width * b.height }) {
                    return (post.height, post.width, post.minX, frames.count, p.width)
                }
                sleep(1)
            }
            return (0, 0, 0, 0, p.width)
        }
        // The room opens at its newest post, which is the tall one, so its bottom is at the list's end on the screen however
        // little of the room a sideways phone shows (three short posts under it filled that strip, kosmos#11791 run 2), and
        // every reading takes the post where it sits. No drag, ever: a drag lets the list pin its place to the top of the tall
        // post, far above the screen, and the fold's shorter post then leaves the screen, so a dragged run could never read the
        // folded post; and a drag after the fold makes the list lay its cells out again, which could put right the lag itself.
        func note(_ state: String, _ r: (h: CGFloat, w: CGFloat, x: CGFloat, n: Int, pane: CGFloat)) {
            // By snapshot, as tall() reads: zero when the list was not there to read, never a failure of its own.
            let list: CGRect = (try? app.collectionViews["room-list-uikit"].snapshot().frame) ?? .zero
            print("UI-NOTE kosmos#11791 tall post \(state): \(Int(r.h)) tall, \(Int(r.w)) wide at x\(Int(r.x)), of \(r.n) matches, pane \(Int(r.pane)), list x\(Int(list.minX)) w\(Int(list.width))")
        }
        XCTAssertTrue(roomBox.waitForExistence(timeout: 30) && holds(8) { self.pastMiddle(app, roomBox) }, "CONTROL: unfolded, the room is not beside the list")
        sleep(3)
        let open = tall()
        note("unfolded", open)
        shot(app, "room long post")   // before the checks, so a red run still has the picture
        XCTAssertLessThan(open.pane, app.frame.width * 0.9, "CONTROL: unfolded, the room's pane was not measured apart from the list")
        // By estimate (not measured; the UI-NOTE heights are the measurement) the tall post is about 700 pt folded (31 lines
        // of about 22 pt, with its padding and time) and about twice that unfolded; a short post is under 100. The floor is
        // also above the sideways window's height, so a frame clipped to the window reads under it and fails a CONTROL here,
        // never the fold check.
        let floor: CGFloat = max(500, app.frame.height * 1.25)
        XCTAssertGreaterThan(open.h, floor, "CONTROL: unfolded, the tall post was not found whole in the room's pane (\(open.n) matches), so this run cannot measure the fold")
        fold(app, "sample folded")
        XCTAssertTrue(holds(50) { self.atLeft(app, roomBox) }, "CONTROL: folded, the room is not alone")   // the project page's fold wait
        sleep(3)
        let folded = tall()
        note("folded", folded)
        shot(app, "room long post folded")   // before the check, so a red run still has the picture
        XCTAssertGreaterThan(folded.h, floor, "CONTROL: folded, the tall post was not found whole in the room's pane")
        // Each line back on one line is about half the height; a bubble still on the unfolded width keeps the same height.
        XCTAssertLessThan(folded.h, open.h * 0.8, "folded, the room's tall post kept the narrow pane's width (as tall as unfolded)")
        fold(app, "sample unfolded")
        XCTAssertTrue(holds(60) { self.pastMiddle(app, roomBox) }, "CONTROL: unfolded again, the room is not beside the list")
        sleep(3)
        let again = tall()
        note("unfolded again", again)
        shot(app, "room long post unfolded again")
        XCTAssertGreaterThan(again.h, floor, "CONTROL: unfolded again, the tall post was not found whole in the room's pane")
        // Only the folded check above can see a lag. Unfolded again, a bubble on a stale wide width is squeezed by the narrow row
        // to the same wrap, and a row left at the folded width is wider than the pane, so tall() drops it and the CONTROL just
        // above fails. This reads the post's own height, which shows it wrapping at the narrow width again.
        XCTAssertGreaterThan(again.h, folded.h * 1.25, "CONTROL: unfolded again, the tall post did not wrap at the narrow pane again (as short as folded)")
    }

    // kosmos#11770 and #11766, dark (testTheListIsBesideTheChatAndAFoldKeepsTheChatAndTheDraft is the light one): beside the list the open chat's row shows no count while
    // another agent's does, and a fold and an unfold keep the chat and its draft.
    func testInDarkTheOpenChatIsUncountedBesideTheListAndAFoldKeepsTheDraft() throws {
        let app = try launch("tap", ["KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_THEME": "dark"])
        XCTAssertTrue(box(app).waitForExistence(timeout: 30), "dark: Dana's chat did not open")
        XCTAssertTrue(holds(8) { self.beside(app) }, "CONTROL: dark, the list is not beside the chat")
        XCTAssertTrue(holds(10) { listRow(app, "Cleo")?.contains("3 notifications") == true },
                      "CONTROL: dark, another agent's count is not shown (Cleo's row reads \(listRow(app, "Cleo") ?? "nothing"))")
        XCTAssertTrue(stays(10) { listRow(app, "Dana").map { !$0.contains("notification") } == true },
                      "dark, the open chat's reply is counted on its own row (Dana's row reads \(listRow(app, "Dana") ?? "nothing"))")
        darkShot(app, "dark, unfolded")
        box(app).tap()
        box(app).typeText("kept words")
        XCTAssertTrue(((box(app).value as? String) ?? "").contains("kept words"), "CONTROL: dark, the words were not typed")
        fold(app, "sample folded")
        XCTAssertTrue(holds(50) { self.alone(app) }, "dark, the fold never came, or Dana's chat is gone")
        XCTAssertTrue(((box(app).value as? String) ?? "").contains("kept words"), "dark, folded, the draft is gone")
        darkShot(app, "dark, folded")
        fold(app, "sample unfolded")
        XCTAssertTrue(holds(60) { self.beside(app) }, "dark, the unfold never came, or Dana's chat is gone")
        XCTAssertTrue(((box(app).value as? String) ?? "").contains("kept words"), "dark, unfolded again, the draft is gone")
        darkShot(app, "dark, unfolded again")
    }

    // The picture kept first, so a failure below still leaves it; then the theme is read on the chat's own navigation bar,
    // which is above the keyboard (the keyboard's look is the system's) in every layout.
    private func darkShot(_ app: XCUIApplication, _ name: String) {
        shot(app, name)
        assertBar(app, name)
    }
    // The chat's own navigation bar (the right-most, as chatPane), read whole; the light test reads it the same way.
    private func barBrightness(_ app: XCUIApplication) -> CGFloat? {
        let bar = app.navigationBars.allElementsBoundByIndex.filter { $0.frame.width > 0 }.max { $0.frame.minX < $1.frame.minX }
        return bar.flatMap { brightness($0.screenshot().image) }
    }
    private func assertBar(_ app: XCUIApplication, _ name: String) {
        guard let b = barBrightness(app) else { return XCTFail("\(name): the chat's bar could not be read") }
        XCTAssertLessThan(b, 0.5, "\(name): the chat's bar in a dark picture is not dark (mean brightness \(b))")
    }

    private func brightness(_ image: UIImage) -> CGFloat? {
        guard let cg = image.cgImage, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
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
}
