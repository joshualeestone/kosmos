import XCTest

// kosmos#10542: on a project this computer joined from another account (the board's `shared`, #10536), the project page's
// empty Members section says "None of your agents are on this project yet.", since the owner's agents are on it but not
// shown here; on an own project with no members it still says "No agents on this project yet." (the control). The sample
// board's KOSMOS_SAMPLE_JOINED=1 adds one of each, both with no members. Which line a row earns is the logic suite's
// (run-room.sh); this drives the sample build's page, where the line is drawn.
final class GuestMembersUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private static let guestLine = "None of your agents are on this project yet."
    private static let ownLine = "No agents on this project yet."

    func testAJoinedProjectSaysNoneOfYourAgents() {
        let app = openProjectPage("guestwork")
        defer { app.terminate() }
        let line = app.staticTexts[Self.guestLine]
        reveal(app, line)
        XCTAssertTrue(line.waitForExistence(timeout: 5), "the joined project's empty Members does not say none of YOUR agents")
        XCTAssertFalse(app.staticTexts[Self.ownLine].exists, "the joined project still says no agents at all")
        shot(app, "guest-members-joined")
    }

    // CONTROL: the same empty Members on an own project keeps the line it always had, so the check above can tell them apart.
    func testAnOwnProjectKeepsNoAgentsYet() {
        let app = openProjectPage("ownempty")
        defer { app.terminate() }
        let line = app.staticTexts[Self.ownLine]
        reveal(app, line)
        XCTAssertTrue(line.waitForExistence(timeout: 5), "the own project's empty Members lost its line")
        XCTAssertFalse(app.staticTexts[Self.guestLine].exists, "an own project says none of YOUR agents")
    }

    private func openProjectPage(_ id: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": id,
                                 "KOSMOS_SAMPLE_JOINED": "1"]
        app.launch()
        let info = BarMenu.roomMore(app)   // kosmos#10800: the room's "..." button, Project info inside it
        XCTAssertTrue(info.waitForExistence(timeout: 30), "the sample room \(id) did not open")
        BarMenu.openProjectInfo(app)
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "the project page did not open")
        return app
    }

    private func reveal(_ app: XCUIApplication, _ element: XCUIElement, swipes: Int = 6) {
        for _ in 0..<swipes where !(element.exists && element.isHittable) { app.swipeUp() }
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }
}
