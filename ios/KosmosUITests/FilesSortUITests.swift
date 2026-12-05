import XCTest

// kosmos#8632: an agent's and a project's Files in four orders, on the phone. FilesLogic's sort is pinned by
// ios/LogicTests/files; this drives the screens themselves on the sample board (KOSMOS_SAMPLE_FILES=1): two files, the
// "Spring catalogue proof.pdf" changed an hour ago and "Printer quotes.txt" a day ago. With two files, Newest first and
// Z to A put the same one on top, and so do Oldest first and A to Z. So every pick is read twice: the sort button's own
// label names the order in force (which tells each pair apart), and the order picked next always moves the other file
// to the top (so a pick that did not take, or a menu that drew nothing new, fails). Newest first is the default; the
// chosen order is kept on this phone per screen, across a relaunch, and the agent's choice does not move the project's.
final class FilesSortUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private let newer = "Spring catalogue proof.pdf"
    private let older = "Printer quotes.txt"

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = name; s.lifetime = .keepAlways; add(s)
    }

    private func row(_ app: XCUIApplication, _ name: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
    }

    // The name of the file drawn higher on the Files page.
    private func top(_ app: XCUIApplication, _ screen: String) -> String {
        let a = row(app, newer), b = row(app, older)
        XCTAssertTrue(a.waitForExistence(timeout: 10) && b.waitForExistence(timeout: 5), "the two sample files are not listed (\(screen))")
        return a.frame.minY < b.frame.minY ? newer : older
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
        choice.tap()
        assertOrder(app, label, screen)
    }

    private func openAgentFiles(_ app: XCUIApplication) {
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_FILES": "1"]
        app.launch()
        // The chat's info button opens the agent's page, as a person opens it.
        let info = app.buttons["Dana\u{2019}s profile and AI settings"]
        XCTAssertTrue(info.waitForExistence(timeout: 20), "Dana's chat did not open")
        info.tap()
        // The page opens on Profile; its Files part lists the newest files and View All.
        let part = app.segmentedControls.buttons["Files"]
        XCTAssertTrue(part.waitForExistence(timeout: 10), "the agent page has no Files part")
        part.tap()
        let all = app.buttons["agent-files-all"]
        for _ in 0..<6 where !(all.exists && all.isHittable) {
            if all.waitForExistence(timeout: 3), all.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(all.exists, "the agent page has no View All under Files")
        all.tap()
        XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "the agent's Files did not open")
    }

    private func openProjectFiles(_ app: XCUIApplication) {
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue", "KOSMOS_SAMPLE_FILES": "1"]
        app.launch()
        XCTAssertTrue(app.buttons["room-info"].waitForExistence(timeout: 20), "the sample room did not open")
        app.buttons["room-info"].tap()
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "the project page did not open")
        let files = app.buttons["project-files"]
        for _ in 0..<4 where !(files.exists && files.isHittable) {
            if files.waitForExistence(timeout: 3), files.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(files.exists, "the project page has no Files row")
        files.tap()
        XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "the project's Files did not open")
    }

    // A check that stops early would leave its order saved on the simulator, which ui-sample.sh keeps for the retry
    // (-retry-tests-on-failure) and for the classes after it: put both screens back on Newest first, whatever happened.
    private func resetOrdersAfterwards() {
        addTeardownBlock { [self] in
            continueAfterFailure = true
            let app = XCUIApplication()
            for open in [openAgentFiles, openProjectFiles] {
                app.terminate()
                open(app)
                let sort = app.buttons["files-sort"]
                if sort.waitForExistence(timeout: 5), sort.label != "Sort: Newest first" {
                    sort.tap()
                    if app.buttons["Newest first"].waitForExistence(timeout: 5) { app.buttons["Newest first"].tap() }
                }
            }
            app.terminate()
        }
    }

    // Each pick moves the other file to the top: (label, the file that must then be on top).
    private let orders = [("Oldest first", "Printer quotes.txt"), ("Z to A", "Spring catalogue proof.pdf"),
                          ("A to Z", "Printer quotes.txt"), ("Newest first", "Spring catalogue proof.pdf")]

    private func cycle(_ app: XCUIApplication, _ screen: String) {
        assertOrder(app, "Newest first", screen)
        XCTAssertEqual(top(app, screen), newer, "\(screen): Newest first is not the default")
        shot(app, "\(screen)-newest-default")
        for (label, want) in orders {
            pick(app, label, screen)
            XCTAssertEqual(top(app, screen), want, "\(screen): \(label) put the wrong file on top")
        }
    }

    func testAgentFilesSortsFourWaysAndKeepsTheChoice() {
        resetOrdersAfterwards()
        let app = XCUIApplication()
        openAgentFiles(app)
        cycle(app, "agent")
        pick(app, "A to Z", "agent")
        shot(app, "agent-a-to-z")
        app.terminate()
        // Kept across a relaunch, on the agent's screen: the button names it and the files are in that order.
        openAgentFiles(app)
        assertOrder(app, "A to Z", "agent after relaunch")
        XCTAssertEqual(top(app, "agent after relaunch"), older, "the agent's A to Z was not kept across a relaunch")
    }

    func testProjectFilesSortsFourWaysAndIsItsOwnChoice() {
        resetOrdersAfterwards()
        let app = XCUIApplication()
        // The agent's screen set to A to Z first, and seen to take: the project's keeps its own order (Newest first).
        openAgentFiles(app)
        pick(app, "A to Z", "agent")
        XCTAssertEqual(top(app, "agent"), older, "the agent's A to Z did not take")
        app.terminate()
        openProjectFiles(app)
        cycle(app, "project")
        shot(app, "project-newest")
    }
}
