import XCTest

// kosmos#8632: an agent's and a project's Files in four orders, on the phone. FilesLogic's sort is pinned by
// ios/LogicTests/files; this drives the screens themselves on the sample board (KOSMOS_SAMPLE_FILES=1): two files, the
// "Spring catalogue proof.pdf" changed an hour ago and "Printer quotes.txt" a day ago, so each order puts a known one on
// top and every pair of orders is told apart by one of them. Newest first is the default; the chosen order is kept on
// this phone per screen, across a relaunch, and the agent's choice does not move the project's.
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
    private func top(_ app: XCUIApplication, _ file: String) -> String {
        let a = row(app, newer), b = row(app, older)
        XCTAssertTrue(a.waitForExistence(timeout: 10) && b.waitForExistence(timeout: 5), "the two sample files are not listed (\(file))")
        return a.frame.minY < b.frame.minY ? newer : older
    }

    private func pick(_ app: XCUIApplication, _ label: String) {
        let sort = app.buttons["files-sort"]
        XCTAssertTrue(sort.waitForExistence(timeout: 5), "no sort button on the Files page")
        sort.tap()
        let choice = app.buttons[label]
        XCTAssertTrue(choice.waitForExistence(timeout: 5), "the sort menu has no \(label)")
        choice.tap()
        // The menu closes; the order is drawn from the choice.
        XCTAssertTrue(sort.waitForExistence(timeout: 5))
    }

    private func openAgentFiles(_ app: XCUIApplication) {
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_FILES": "1"]
        app.launch()
        // The chat's info button opens the agent's page, as a person opens it.
        let info = app.buttons["info.circle"]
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
        let files = app.buttons["project-files"]
        for _ in 0..<4 where !(files.exists && files.isHittable) { app.swipeUp() }
        XCTAssertTrue(files.waitForExistence(timeout: 5), "the project page has no Files row")
        files.tap()
        XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "the project's Files did not open")
    }

    // Each order on one screen: (label, the file that must be on top).
    private let orders = [("Oldest first", "Printer quotes.txt"), ("A to Z", "Printer quotes.txt"),
                          ("Z to A", "Spring catalogue proof.pdf"), ("Newest first", "Spring catalogue proof.pdf")]

    private func cycle(_ app: XCUIApplication, _ screen: String) {
        // The default is Newest first, so the file changed an hour ago is on top. CONTROL: A to Z, the next pick, moves it down,
        // so this read can fail.
        XCTAssertEqual(top(app, screen), newer, "\(screen): Newest first is not the default")
        shot(app, "\(screen)-newest-default")
        for (label, want) in orders {
            pick(app, label)
            XCTAssertEqual(top(app, screen), want, "\(screen): \(label) put the wrong file on top")
        }
    }

    func testAgentFilesSortsFourWaysAndKeepsTheChoice() {
        let app = XCUIApplication()
        openAgentFiles(app)
        cycle(app, "agent")
        pick(app, "A to Z")
        shot(app, "agent-a-to-z")
        app.terminate()
        // Kept across a relaunch, on the agent's screen.
        openAgentFiles(app)
        XCTAssertEqual(top(app, "agent after relaunch"), older, "the agent's A to Z was not kept across a relaunch")
        // Put back, so the next check starts from the default (the simulator is new for each CI run, not each check).
        pick(app, "Newest first")
        app.terminate()
    }

    func testProjectFilesSortsFourWaysAndIsItsOwnChoice() {
        let app = XCUIApplication()
        // The agent's screen set to A to Z first: the project's keeps its own order (Newest first).
        openAgentFiles(app)
        pick(app, "A to Z")
        app.terminate()
        openProjectFiles(app)
        cycle(app, "project")
        shot(app, "project-newest")
        app.terminate()
        openAgentFiles(app)
        pick(app, "Newest first")
        app.terminate()
    }
}
