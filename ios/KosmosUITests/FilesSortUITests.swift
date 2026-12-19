import XCTest

// kosmos#8632: an agent's and a project's Files in four orders, on the phone. FilesLogic's sort is pinned by
// ios/LogicTests/files; this drives the screens themselves on the sample board (KOSMOS_SAMPLE_FILES=1): two files, the
// "Spring catalogue proof.pdf" changed an hour ago and "Printer quotes.txt" a day ago. With two files, Newest first and
// Z to A put the same one on top, and so do Oldest first and A to Z. So every pick is read twice: the sort button's own
// label names the saved order (which tells each pair apart), and the order picked next always moves the other file
// to the top (so a pick that did not take, or a menu that drew nothing new, fails). The files alone cannot tell Oldest
// first from A to Z: that each comparator is right is ios/LogicTests/files' job, not this check's.
// Newest first is the default; the chosen order is kept on this phone per screen, across a relaunch, and the agent's
// choice does not move the project's. The sample hands both screens the files newest first, so the default's top file
// alone cannot fail: the button's label is what reads the default, and the agent's A to Z after a relaunch is what
// shows a saved order is applied on opening.
final class FilesSortUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private let newer = "Spring catalogue proof.pdf"
    private let older = "Printer quotes.txt"

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = name; s.lifetime = .keepAlways; add(s)
    }

    // The file's row on the page on screen. The agent page under View All lists the same two files, newest first, and
    // a page pushed over may stay in the tree, so only a row that can be tapped counts, and there must be one.
    private func row(_ app: XCUIApplication, _ name: String, _ screen: String) -> XCUIElement? {
        let all = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name))
        XCTAssertTrue(all.firstMatch.waitForExistence(timeout: 10), "\(name) is not listed (\(screen))")
        // A push settles over a moment: poll until exactly one row can be tapped, rather than read the tree once mid-push
        // (0 before the new page draws, 2 while both are on screen).
        var shown = all.allElementsBoundByIndex.filter { $0.isHittable }
        let deadline = Date().addingTimeInterval(10)
        while shown.count != 1 && Date() < deadline {
            RunLoop.current.run(until: Date().addingTimeInterval(0.25))
            shown = all.allElementsBoundByIndex.filter { $0.isHittable }
        }
        XCTAssertEqual(shown.count, 1, "\(screen): \(shown.count) rows on screen for \(name), not 1")
        return shown.first
    }

    // The name of the file drawn higher on the Files page. A re-sort can animate the rows past each other, so with `want`
    // it reads again (both rows found afresh each time) until that file is on top or 5 s pass, then gives what it saw.
    private func top(_ app: XCUIApplication, _ screen: String, want: String? = nil) -> String {
        let deadline = Date().addingTimeInterval(5)
        while true {
            guard let a = row(app, newer, screen), let b = row(app, older, screen) else { return "" }
            let seen = a.frame.minY < b.frame.minY ? newer : older
            if want == nil || seen == want || Date() >= deadline { return seen }
            RunLoop.current.run(until: Date().addingTimeInterval(0.25))
        }
    }

    // The order in force, as the sort button says it ("Sort: A to Z", Board.sortButtonLabel).
    private func assertOrder(_ app: XCUIApplication, _ label: String, _ screen: String) {
        let sort = app.buttons["files-sort"]
        XCTAssertTrue(sort.waitForExistence(timeout: 5), "no sort button on the Files page (\(screen))")
        let want = "Sort: \(label)"
        let shown = expectation(for: NSPredicate(format: "label == %@", want), evaluatedWith: sort)
        _ = XCTWaiter.wait(for: [shown], timeout: 5)
        XCTAssertEqual(sort.label, want, "\(screen): the sort button does not name \(label)")
    }

    private func pick(_ app: XCUIApplication, _ label: String, _ screen: String) {
        let sort = app.buttons["files-sort"]
        XCTAssertTrue(sort.waitForExistence(timeout: 5), "no sort button on the Files page (\(screen))")
        sort.tap()
        let choice = app.buttons[label]
        XCTAssertTrue(choice.waitForExistence(timeout: 5), "the sort menu has no \(label)")
        // kosmos#11541 (Mona Lisa, run 50537978937): a hosted simulator sometimes ignores a tap on an open menu's item, so the
        // tap goes through BarMenu.tapItem, which taps once more when the menu is still open 3 s later and fails here, naming
        // the item, if it stays open. The sort button's own label ("Sort: <order>") never matches an item's label exactly.
        BarMenu.tapItem(choice, named: label)
        assertOrder(app, label, screen)
    }

    // `fresh`: this launch forgets both saved orders first (review 4), so a check starts on Newest first whatever a run
    // before it left (one killed before its teardown). Only a check's first launch: a relaunch must keep what it reads.
    private func openAgentFiles(_ app: XCUIApplication, fresh: Bool = false) {
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_FILES": "1"]
        if fresh { app.launchEnvironment["KOSMOS_SAMPLE_FILES_SORT_UNSET"] = "1" }
        app.launch()
        // kosmos#10800: the agent's page is in the chat's "..." menu, as a person opens it. The "..." button appearing is
        // how this knows Dana's chat opened.
        XCTAssertTrue(BarMenu.chatMore(app).waitForExistence(timeout: 20), "Dana's chat did not open")
        BarMenu.choose(app, more: BarMenu.chatMore(app), item: "Profile and AI settings")
        // The page opens on Profile; its Files part lists the newest files and View All.
        let part = app.segmentedControls.buttons["Files"]
        XCTAssertTrue(part.waitForExistence(timeout: 10), "the agent page has no Files part")
        part.tap()
        let all = app.buttons["agent-files-all"]
        for _ in 0..<6 where !(all.exists && all.isHittable) {
            if all.waitForExistence(timeout: 3), all.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(all.exists && all.isHittable, "the agent page has no View All under Files that can be tapped")
        all.tap()
        XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "the agent's Files did not open")
    }

    private func openProjectFiles(_ app: XCUIApplication) {
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue", "KOSMOS_SAMPLE_FILES": "1"]
        app.launch()
        // kosmos#10800: the room's "..." button replaced room-info; Project info is in its menu.
        XCTAssertTrue(BarMenu.roomMore(app).waitForExistence(timeout: 20), "the sample room did not open")
        BarMenu.openProjectInfo(app)
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "the project page did not open")
        let files = app.buttons["project-files"]
        for _ in 0..<4 where !(files.exists && files.isHittable) {
            if files.waitForExistence(timeout: 3), files.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(files.exists && files.isHittable, "the project page has no Files row that can be tapped")
        files.tap()
        XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "the project's Files did not open")
    }

    // A check that stops early would leave its order saved on the simulator, which ui-sample.sh keeps for the retry
    // (-retry-tests-on-failure) and for the classes after it. One launch that forgets both orders puts it back, with no
    // screen to drive (as DiagnosticSwitchUITests does; review 3: a reset that tapped through the screens could stop
    // partway). A check that passes ends on Newest first itself.
    private func resetOrdersIfFailed() {
        addTeardownBlock { [self] in
            guard testRun?.hasSucceeded == false else { return }
            let app = XCUIApplication()
            app.terminate()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_FILES_SORT_UNSET": "1"]
            app.launch()
            _ = app.staticTexts["Cleo"].waitForExistence(timeout: 20)
            app.terminate()
        }
    }

    // Each pick moves the other file to the top: (label, the file that must then be on top).
    private let orders = [("Oldest first", "Printer quotes.txt"), ("Z to A", "Spring catalogue proof.pdf"),
                          ("A to Z", "Printer quotes.txt"), ("Newest first", "Spring catalogue proof.pdf")]

    private func cycle(_ app: XCUIApplication, _ screen: String) {
        assertOrder(app, "Newest first", screen)
        XCTAssertEqual(top(app, screen, want: newer), newer, "\(screen): Newest first is not the default")
        shot(app, "\(screen)-newest-default")
        for (label, want) in orders {
            pick(app, label, screen)
            XCTAssertEqual(top(app, screen, want: want), want, "\(screen): \(label) put the wrong file on top")
        }
    }

    func testAgentFilesSortsFourWaysAndKeepsTheChoice() {
        resetOrdersIfFailed()
        let app = XCUIApplication()
        openAgentFiles(app, fresh: true)
        cycle(app, "agent")
        pick(app, "A to Z", "agent")
        shot(app, "agent-a-to-z")
        app.terminate()
        // Kept across a relaunch, on the agent's screen: the button names it and the files are in that order.
        openAgentFiles(app)
        assertOrder(app, "A to Z", "agent after relaunch")
        XCTAssertEqual(top(app, "agent after relaunch", want: older), older, "the agent's A to Z was not kept across a relaunch")
        pick(app, "Newest first", "agent")
        app.terminate()
    }

    func testProjectFilesSortsFourWaysAndIsItsOwnChoice() {
        resetOrdersIfFailed()
        let app = XCUIApplication()
        // The agent's screen set to A to Z first, and seen to take: the project's keeps its own order (Newest first).
        openAgentFiles(app, fresh: true)
        pick(app, "A to Z", "agent")
        XCTAssertEqual(top(app, "agent", want: older), older, "the agent's A to Z did not take")
        app.terminate()
        openProjectFiles(app)
        cycle(app, "project")
        shot(app, "project-newest")
        // The project's choice is kept across a relaunch too.
        pick(app, "Z to A", "project")
        app.terminate()
        openProjectFiles(app)
        assertOrder(app, "Z to A", "project after relaunch")
        XCTAssertEqual(top(app, "project after relaunch", want: newer), newer, "the project's Z to A was not kept across a relaunch")
        pick(app, "Newest first", "project")
        app.terminate()
        // The agent's screen kept its own A to Z through the project's picks (review 3), then back on Newest first.
        openAgentFiles(app)
        assertOrder(app, "A to Z", "agent after the project's picks")
        pick(app, "Newest first", "agent")
        app.terminate()
    }
}
