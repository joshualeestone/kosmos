import XCTest

// kosmos#9955 (Josh 12-04, landscape: "list 814x0, keyboard 309"): with the phone on its side and the keyboard up, a long
// message in the box can leave the chat list no height at all. No row can be on screen then, and that is not a blank chat,
// so the "no message on screen" check must not report it (its banner read to Josh as a failed send). Sample agents only
// (a Debug build): Dana's chat. Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, as the other sample-board UI tests are.
final class SqueezedChatUITests: XCTestCase {
    // Upright before and after each test, as TextSetupUITests does (kosmos#10946: a later test launched on its side
    // otherwise).
    override func setUp() { super.setUp(); continueAfterFailure = false; upright() }
    override func tearDown() { upright(); super.tearDown() }
    private func upright() {
        let was = XCUIDevice.shared.orientation
        XCUIDevice.shared.orientation = .portrait
        if was != .portrait { Thread.sleep(forTimeInterval: 2) }
    }

    private func launch(_ extra: [String: String] = [:]) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"].merging(extra) { $1 }
        app.launch()
        UIKitListArm.assertDrawn(app)
        return app
    }

    static func list(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "chat-list-uikit").firstMatch
    }

    static func banner(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: "chat-diag-dismiss").firstMatch
    }

    // Landscape, the keyboard up and eight short lines typed (Return starts a new line in this box, kosmos#7687), past the
    // box's six: it grows to its most and the list gives up its height. Returns the box.
    private func squeeze(_ app: XCUIApplication) -> XCUIElement {
        XCUIDevice.shared.orientation = .landscapeLeft
        let window = app.windows.firstMatch
        untilDone(10, { window.frame.width > window.frame.height }) { usleep(250_000) }
        XCTAssertGreaterThan(window.frame.width, window.frame.height, "the phone did not turn to landscape")
        let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 30), "no message box")
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        box.typeText((1...8).map { "Line \($0) of the captions note." }.joined(separator: "\n"))
        return box
    }

    // A skip must mean only a simulator that does not reach the case: no banner, the keyboard is up and the box is at its
    // most (two more lines leave its height as it is).
    private func assertBoxAtItsMost(_ app: XCUIApplication, _ box: XCUIElement) -> CGFloat {
        // Not reached is no excuse for the false report itself: a banner here is the same blank report Josh saw.
        usleep(4_000_000)   // past the check's confirmation and its look again, as below
        XCTAssertFalse(Self.banner(app).exists, "a blank-chat banner showed with the keyboard up and the box grown (UI-NOTE has the heights)")
        XCTAssertTrue(app.keyboards.firstMatch.exists, "the keyboard went down before the list was read")
        let before = box.frame.height
        XCTAssertGreaterThan(before, 60, "the box did not grow past one line")
        box.typeText("\nLine 9.\nLine 10.")
        usleep(500_000)
        XCTAssertEqual(box.frame.height, before, accuracy: 1, "the box was still growing, so it had not reached its most")
        return before
    }

    func testAListTheKeyboardLeavesNoHeightIsNotReportedBlank() throws {
        let app = try launch()
        let list = Self.list(app)
        XCTAssertTrue(list.waitForExistence(timeout: 10), "the chat list is not in the tree, so its height cannot be read")
        let box = squeeze(app)
        untilDone(10, { !list.exists || list.frame.height < 1 }) { usleep(250_000) }
        let kb = app.keyboards.firstMatch.frame.height, win = app.windows.firstMatch.frame
        guard list.exists else {
            // Josh's phone read 0 here; XCUITest may simply stop listing a list with no height, so its height cannot be read.
            print("UI-NOTE kosmos#9955 landscape: list not listed, window \(Int(win.width))x\(Int(win.height)), keyboard \(Int(kb)) pt, box \(Int(box.frame.height)) pt, banner \(Self.banner(app).exists)")
            let b = assertBoxAtItsMost(app, box)
            throw XCTSkip("kosmos#9955: the chat list left the tree once squeezed, so its height cannot be read (box \(Int(b)) pt, window \(Int(win.width))x\(Int(win.height)), keyboard \(Int(kb)) pt)")
        }
        let h = list.frame.height
        print("UI-NOTE kosmos#9955 landscape: list \(Int(h)) pt, window \(Int(win.width))x\(Int(win.height)), keyboard \(Int(kb)) pt, box \(Int(box.frame.height)) pt, banner \(Self.banner(app).exists)")
        guard h < 1 else {
            let b = assertBoxAtItsMost(app, box)
            throw XCTSkip("kosmos#9955 not reached on this simulator: the list kept \(Int(h)) pt, box \(Int(b)) pt (window \(Int(win.width))x\(Int(win.height)), keyboard \(Int(kb)) pt)")
        }
        // Well past the check's half-second confirmation and its one-second look again, with the list still squeezed.
        usleep(4_000_000)
        XCTAssertFalse(Self.banner(app).exists, "a blank-chat banner showed while the box grew or the list had no height (UI-NOTE has the heights)")
        guard Self.list(app).exists else { throw XCTSkip("kosmos#9955: no banner, but the chat list left the tree during the wait") }
        XCTAssertLessThan(Self.list(app).frame.height, 1, "the list got its height back, so the wait proves nothing")
        // The Debug mark the check leaves when it skips a squeezed list (sample-squeeze-skip in ChatView): without it, no
        // banner could also mean the check never looked (hosted cells can stay counted as on screen).
        let looked = app.descendants(matching: .any).matching(identifier: "sample-squeeze-skip").firstMatch
        guard looked.exists else {
            throw XCTSkip("kosmos#9955: no banner, but the skip mark was not seen (the check never looked, backed off later, or the mark is not listed)")
        }
    }

    // The control: the banner query finds the sample banner, upright and again after the same turn, keyboard and eight
    // lines (the banner takes room above the list here, so the list's height is printed, not assumed).
    func testTheBannerQueryFindsTheSampleBanner() throws {
        let app = try launch(["KOSMOS_SAMPLE_DIAG": "1"])
        XCTAssertTrue(Self.banner(app).waitForExistence(timeout: 30), "CONTROL: the sample banner is not found by the query")
        let box = squeeze(app)
        usleep(1_000_000)
        let list = Self.list(app)
        print("UI-NOTE kosmos#9955 control: list \(list.exists ? "\(Int(list.frame.height)) pt" : "not listed"), box \(Int(box.frame.height)) pt")
        XCTAssertTrue(Self.banner(app).exists, "CONTROL: the sample banner is not found once the layout is squeezed")
    }
}
