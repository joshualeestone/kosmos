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
        if let control = env["KOSMOS_TEST_CONTROL_URL"], !control.isEmpty {
            switchProvider(app, control, to: "OpenAI / Codex", runs: "codex", note: "OpenAI cannot read Claude", shots: "5a-to-openai")
            switchProvider(app, control, to: "Anthropic / Claude", runs: "claude", note: "Claude cannot read OpenAI", shots: "5b-back-to-claude")
            // What the switch says is kept: her instructions are still there after both.
            part(app, "Profile")
            XCTAssertTrue(reach(app, "Keep every caption under twelve words"), "Ada's instructions are gone after the two switches (#8626)")
            shot(app, "5c-instructions-after-both")
        }

        // #7842: Files on screen first, then the board goes away; the list should stay.
        part(app, "Files")
        XCTAssertTrue(shows(app, "captions.md"), "Ada's files are not listed while the board answers")
        shot(app, "6-files")
        guard let control = env["KOSMOS_TEST_CONTROL_URL"], !control.isEmpty else { return }
        // #7842's own case: the board answers, with an error and words of its own. Before the fix those words replaced
        // the list. The count says the phone really was given that answer.
        // The page reads once when it opens and again only on a pull, so without one the list would stay whatever the rule.
        _ = ask(control + "/fail", "POST")
        pull(app)
        let given = Int(ask(control + "/failed", "GET")) ?? 0
        print("REAL-BOARD #7842: the phone was given the 503 \(given) times")
        shot(app, "7-files-while-refused")
        XCTAssertGreaterThan(given, 0, "the pull did not ask the board again, so this says nothing about #7842")
        XCTAssertTrue(shows(app, "captions.md"), "the file list went away on a 503 (#7842)")
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "the folder is busy just now")).firstMatch.exists,
                       "the board's refusal replaced the file list (#7842)")

        print("REAL-BOARD stop: " + ask(control + "/stop", "POST"))
        sleep(15)   // the board ends and deletes its data
        pull(app)
        let unanswered = (Int(ask(control + "/failed", "GET")) ?? 0) - given
        print("REAL-BOARD #7842: after the stop, the phone asked \(unanswered) times and got no answer")
        shot(app, "8-files-after-stop")
        XCTAssertGreaterThan(unanswered, 0, "the pull did not ask the stopped board, so this says nothing about #7842")
        XCTAssertTrue(shows(app, "captions.md"), "the file list went away with the board (#7842)")
    }

    /// #8626: from AI Settings, pick a provider, confirm, and read the BOARD's saved job for what Ada now runs on. The
    /// board here restarts nothing (real-board.js says why), so it answers "saved, but could not start it again", and
    /// /come-back stands in for the restart, from that saved job; the next switch is then offered from the new provider.
    private func switchProvider(_ app: XCUIApplication, _ control: String, to label: String, runs: String, note: String, shots: String) {
        // The button, not the row's own words: those are a label of their own, and a tap on them is refused.
        let picker = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Switch to")).firstMatch
        bring(app, picker)
        guard picker.waitForExistence(timeout: 15) else { shot(app, shots + "-no-picker"); return XCTFail("no 'Switch to' on AI Settings (#8626)") }
        picker.tap()
        let choice = app.buttons[label]
        guard choice.waitForExistence(timeout: 10) else { shot(app, shots + "-no-choice"); return XCTFail("\(label) is not offered (#8626)") }
        shot(app, shots + "-1-menu")
        choice.tap()
        let go = app.buttons["Switch and restart"].firstMatch
        bring(app, go)
        XCTAssertTrue(go.waitForExistence(timeout: 15), "no 'Switch and restart' after picking \(label) (#8626)")
        XCTAssertTrue(shows(app, note), "the screen does not say the conversation stays behind (#8626)")
        shot(app, shots + "-2-picked")
        go.tap()
        sleep(2)
        shot(app, shots + "-3-confirm")
        // The dialog's button has the same words as the one that opened it, and is the later of the two.
        let same = app.buttons.matching(NSPredicate(format: "label == %@", "Switch and restart"))
        XCTAssertGreaterThan(same.count, 1, "no confirmation was asked (#8626)")
        same.element(boundBy: same.count - 1).tap()
        XCTAssertTrue(shows(app, "We saved the switch to"), "the board's answer is not on the screen (#8626)")
        shot(app, shots + "-4-answer")
        let now = ask(control + "/come-back", "POST")
        print("REAL-BOARD #8626: after picking \(label), the board's job for Ada runs: \(now)")
        XCTAssertEqual(now, runs, "the board did not save the switch the phone asked for (#8626)")
        app.swipeDown(); app.swipeDown()
        pull(app)
        shot(app, shots + "-5-runs-on")
    }

    /// Scrolls, either way, until the element is clear of the top bar and the bottom edge: a row half under the bar
    /// still counts as hittable, and one above the page is never reached by scrolling down.
    private func bring(_ app: XCUIApplication, _ e: XCUIElement) {
        let page = app.frame
        for i in 0..<10 {
            // A row far off the page is not in the tree at all: look down the page first, then back up it.
            guard e.exists else { if i < 4 { app.swipeUp(velocity: .slow) } else { app.swipeDown(velocity: .slow) }; continue }
            if e.frame.midY < page.height * 0.2 { app.swipeDown(velocity: .slow) }
            else if e.frame.midY > page.height * 0.85 { app.swipeUp(velocity: .slow) }
            else { return }
        }
    }

    /// Scrolls until the words are on the page.
    private func reach(_ app: XCUIApplication, _ text: String) -> Bool {
        let e = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        for _ in 0..<4 where !e.exists { app.swipeUp() }
        return e.waitForExistence(timeout: 10)
    }

    /// A pull to refresh, slow and held, from below the top bar; then long enough for the reads to end.
    private func pull(_ app: XCUIApplication) {
        let top = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
        top.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9)),
                  withVelocity: .slow, thenHoldForDuration: 0.4)
        sleep(12)
    }

    /// Asks the job's control server and returns its answer's text, trimmed; "" when there was none.
    private func ask(_ address: String, _ method: String) -> String {
        guard let url = URL(string: address) else { return "" }
        var req = URLRequest(url: url); req.httpMethod = method
        let done = expectation(description: method + " " + address)
        var text = ""
        URLSession.shared.dataTask(with: req) { d, _, _ in
            if let d = d { text = String(decoding: d, as: UTF8.self) }
            done.fulfill()
        }.resume()
        wait(for: [done], timeout: 20)
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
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
