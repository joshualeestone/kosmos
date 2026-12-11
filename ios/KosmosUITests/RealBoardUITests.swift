import XCTest

// kosmos#7840, #7842, #8626: the native agent screens against a REAL throwaway board (not the sample), on a hosted Mac
// (.github/workflows/ios-real-board.yml). Skipped unless the job gives the board's address: the runner passes
// TEST_RUNNER_KOSMOS_DEV_BOARD_URL, which reaches this process as KOSMOS_DEV_BOARD_URL, and the app is launched with it
// (BoardClient.devBoard, a Debug-only switch). KOSMOS_TEST_CONTROL_URL is the job's control server: POST /stop ends the
// board, so the screen can be seen as the board goes away.
// The shots are the deliverable (attached, kept); the assertions only say the screen is the one meant.
final class RealBoardUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = true }

    func testAgentScreensOnARealBoard() throws {
        let env = ProcessInfo.processInfo.environment
        guard let board = env["KOSMOS_DEV_BOARD_URL"], !board.isEmpty else { throw XCTSkip("no real board given (KOSMOS_DEV_BOARD_URL)") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_DEV_BOARD_URL": board]
        app.launch()
        defer { app.terminate() }

        let list = app.descendants(matching: .any).matching(identifier: "agents-list").firstMatch
        XCTAssertTrue(list.waitForExistence(timeout: 60), "the Agents list did not show from the real board")
        closeWebPage(app, wait: 20)
        shot(app, "1-agents")
        let ada = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Ada")).firstMatch
        XCTAssertTrue(ada.waitForExistence(timeout: 30), "no Ada row (the throwaway board's chat agent)")
        closeWebPage(app, wait: 0)
        ada.tap()

        let info = app.buttons["Ada\u{2019}s profile and AI settings"]
        XCTAssertTrue(info.waitForExistence(timeout: 30), "the chat did not open (no profile button)")
        shot(app, "2-chat")
        info.tap()
        XCTAssertTrue(app.navigationBars["Ada"].waitForExistence(timeout: 20), "the profile did not open")
        sleep(5)   // the profile's reads (instructions, skills, files, models) answer
        let cannot = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "We cannot read this right now"))
        print("REAL-BOARD #7840: 'We cannot read this right now' shown \(cannot.count) times on a working board")
        shot(app, "3-profile-top")
        // #7840's own line: on a working board neither part may say it cannot be read. Asserted after the shot, so a
        // failure still leaves the picture of it.
        XCTAssertEqual(cannot.count, 0, "the profile says 'We cannot read this right now' on a working board (#7840)")
        // Ada's own instructions and skill, seeded by real-board.js: the words themselves, not only no error.
        app.swipeUp()
        shot(app, "4-profile-instructions-skills")
        XCTAssertTrue(shows(app, "Keep every caption under twelve words"), "Ada's instructions are not on her Profile (#7840)")
        XCTAssertTrue(shows(app, "caption-check"), "Ada's skill is not on her Profile (#7840)")

        // #8626: where the provider and model are switched.
        part(app, "AI Settings")
        sleep(3)
        shot(app, "5-ai-settings")
        app.swipeUp()
        shot(app, "5-ai-settings-scrolled")

        // #7842: Files on screen first, then the board goes away; the list should stay.
        part(app, "Files")
        XCTAssertTrue(shows(app, "captions.md"), "Ada's files are not listed while the board answers")
        shot(app, "6-files")
        if let control = env["KOSMOS_TEST_CONTROL_URL"], let url = URL(string: control + "/stop") {
            var req = URLRequest(url: url); req.httpMethod = "POST"
            let done = expectation(description: "board stopped")
            URLSession.shared.dataTask(with: req) { _, r, e in
                print("REAL-BOARD stop: \((r as? HTTPURLResponse)?.statusCode ?? -1) \(e.map { String(describing: $0) } ?? "")")
                done.fulfill()
            }.resume()
            wait(for: [done], timeout: 20)
            sleep(20)   // more than one refresh (5 s) and a read's timeout
            print("REAL-BOARD #7842: after the stop, 'We cannot read this right now' shown \(cannot.count) times")
            shot(app, "7-files-after-stop")
            XCTAssertTrue(shows(app, "captions.md"), "the file list went away with the board (#7842)")
        }
    }

    /// The segmented control is at the top of the page, and may be scrolled under the bar.
    private func part(_ app: XCUIApplication, _ name: String) {
        app.swipeDown()
        let b = app.segmentedControls.buttons[name]
        XCTAssertTrue(b.waitForExistence(timeout: 10), "no \(name) segment")
        b.tap()
    }

    private func shows(_ app: XCUIApplication, _ text: String) -> Bool {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch.waitForExistence(timeout: 15)
    }

    /// Nobody is signed in to Kosmos+ here, so the app's web page lands on the sign-in and is shown over the tabs, some
    /// seconds after the list (run 48687958797: it covered Ada's row). Close it, as a person would.
    private func closeWebPage(_ app: XCUIApplication, wait: TimeInterval) {
        let close = app.buttons["Close this page"]
        guard wait > 0 ? close.waitForExistence(timeout: wait) : close.exists else { return }
        close.tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 10), "the web page stayed over the tabs after Close")
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }
}
