import XCTest

// kosmos#9832: the Text size row in Settings, on a sample run (KOSMOS_SAMPLE_AGENTS=1, a Debug build). It checks what
// the code alone cannot: that the row is one stepper to accessibility with the right value, that a step really changes
// the size of the chat's own bubble in the preview, and that a sheet (the Retire sheet on the Kosmos+ account screen,
// presented separately from the root) follows the app's size and not only the phone's.
final class TextSizeUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    // Review 12: every test leaves the default behind, passing or not, so a class run after this one on the same simulator
    // (ui-sample.sh runs them all in one go) never launches at a size it did not choose.
    override func tearDown() {
        let app = launch(scroll: "text-size")
        let reset = element(app, "settings-text-size-reset")
        if reset.waitForExistence(timeout: 10) { reset.tap(); _ = reset.waitForNonExistence(timeout: 3) }
        app.terminate()
        super.tearDown()
    }

    private func launch(scroll: String) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": scroll]
        app.launch()
        return app
    }

    private func element(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    // The row is one stepper to accessibility, with no child buttons a test can reach, so the test taps the real minus
    // (left end) and plus (right end) where a finger would. Its value is read from the stepper.
    private func press(_ row: XCUIElement, up: Bool, in app: XCUIApplication) {
        if !row.waitForExistence(timeout: 3) {
            print("TEXTSIZE-TREE the size row is gone before a tap:\n\(app.debugDescription)")
            XCTFail("the Text size row cannot be found after a size change"); return
        }
        row.coordinate(withNormalizedOffset: CGVector(dx: up ? 0.94 : 0.06, dy: 0.5)).tap()
    }

    // The step is stored on the simulator, so a test that changed it leaves it for the next launch: start at the default.
    // #10068: read the row first. A 3 s wait for Reset at the default failed, XCTest then spent seconds on triage, and on
    // a loaded runner the value check after it timed out with the row reading the default. Off the default, Reset gets
    // the same 10 s as tearDown.
    // kosmos#11525: up to three tries, each ending when the row reads the default (a CI run on main failed "the row's value
    // at the default" after this helper and the 15 s wait). Reset is tapped again on each try the row is still off it.
    // failOnMiss false is for a cleanup call, which must not end a test before its own checks (tearDown resets again).
    private func resetIfNeeded(_ app: XCUIApplication, failOnMiss: Bool = true) {
        let row = element(app, "settings-text-size-row")
        let reset = element(app, "settings-text-size-reset")
        for n in 1...3 {
            if (row.value as? String) == "100% (default)" { if n > 1 { print("TEXTSIZE reset reached the default after \(n - 1) tries") }; return }
            let found = reset.waitForExistence(timeout: 10)
            if found { reset.tap() }
            if waitValue(row, "100% (default)", timeout: 5) { if n > 1 { print("TEXTSIZE reset reached the default after \(n) tries") }; return }
            print("TEXTSIZE reset try \(n): Reset \(found ? "tapped" : "not found"), the row \(reads(row))")
        }
        if failOnMiss { XCTFail("the row did not reach the default in 3 tries on Reset (the row \(reads(row)))") }
    }

    // kosmos#11525: run 52071192341 failed here once with no word on what the row read. A miss now names what the row
    // reads, taken before the tree is printed (printing it can take seconds), then prints the tree.
    private func atDefault(_ row: XCUIElement, in app: XCUIApplication) {
        let timeout: TimeInterval = 15
        if waitValue(row, "100% (default)", timeout: timeout) { return }
        let now = reads(row)
        print("TEXTSIZE-TREE at the default check:\n\(app.debugDescription)")
        XCTFail("the row's value at the default: not 100% (default) in \(Int(timeout)) s (the row \(now))")
    }

    // The row is held at the height it had (Mona Lisa 12-03): after a step settles, its top is within 2 points of before.
    private func heldAt(_ row: XCUIElement, _ top: CGFloat) -> Bool {
        let deadline = Date().addingTimeInterval(3)
        repeat {
            if row.exists, abs(row.frame.minY - top) <= 2 { return true }
            Thread.sleep(forTimeInterval: 0.2)
        } while Date() < deadline
        return false
    }

    private func reads(_ row: XCUIElement) -> String { row.exists ? "reads \(row.value as? String ?? "nothing")" : "is gone" }

    private func waitValue(_ row: XCUIElement, _ value: String, timeout: TimeInterval = 15) -> Bool {
        XCTWaiter.wait(for: [expectation(for: NSPredicate(format: "value == %@", value), evaluatedWith: row)], timeout: timeout) == .completed   // #10068: returns at the match, so only a miss pays the timeout
    }

    private func stepDown(_ row: XCUIElement, from: String, to: String, in app: XCUIApplication) {
        press(row, up: false, in: app)
        if !waitValue(row, to, timeout: 10), row.exists, (row.value as? String) == from {
            print("TEXTSIZE retap: a tap on minus from \(from) did not take in 10 s")
            press(row, up: false, in: app)
        }
        XCTAssertTrue(waitValue(row, to), "a tap on minus from \(from) did not read \(to) (the row \(reads(row)))")
    }

    func testTheRowIsOneStepperAndAStepGrowsThePreview() {
        let app = launch(scroll: "text-size")
        defer { app.terminate() }
        let row = element(app, "settings-text-size-row")
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Text size row in Settings")
        resetIfNeeded(app)
        atDefault(row, in: app)
        XCTAssertTrue(element(app, "settings-text-size-reset").waitForNonExistence(timeout: 3), "Reset shows at the default")
        let preview = element(app, "settings-text-size-preview")
        XCTAssertTrue(preview.exists, "no preview")
        let before = preview.frame.height

        press(row, up: true, in: app)
        if !waitValue(row, "112.5%") {
            print("TEXTSIZE-TREE after one tap on plus:\n\(app.debugDescription)")
            XCTFail("one tap on plus did not read 112.5% (the row \(reads(row)))")
            return
        }
        XCTAssertTrue(element(app, "settings-text-size-reset").waitForExistence(timeout: 5), "no Reset once off the default")
        let after = preview.frame.height
        print("TEXTSIZE preview-height default=\(before) up-one=\(after)")
        XCTAssertGreaterThan(after, before, "the preview's bubble did not grow with a step up")
        // The first step may move the row once, to the nearest of top, middle and bottom (testTheRowSettles... below).
        Thread.sleep(forTimeInterval: 0.5)
        let top = row.frame.minY

        // kosmos#11525: one step at a time. A step whose row still reads the size it had after 10 s is tapped once more,
        // and the log says so (TEXTSIZE retap), so a saved tap still shows in a count. A row reading any other size fails,
        // named by what it reads. A first tap applied after those 10 s, plus the retap, is two steps: from 112.5% the row
        // reads 87.5% and fails; from 100% the extra tap meets a disabled minus (87.5% is the smallest) and is not seen.
        // Half a second between the steps, as after the step up, in case the row is still settling (not observed).
        stepDown(row, from: "112.5%", to: "100% (default)", in: app)
        Thread.sleep(forTimeInterval: 0.5)
        stepDown(row, from: "100% (default)", to: "87.5%", in: app)
        XCTAssertTrue(heldAt(row, top), "the row moved on screen with steps down: \(top) before, \(row.exists ? "\(row.frame.minY)" : "gone") after")
        XCTAssertLessThan(preview.frame.height, before, "the preview's bubble did not shrink below the default")
    }

    // Mona Lisa and Splinter 12-04 (option (ii) on the card): the first step puts the row at the nearest of the top, middle
    // and bottom of the list, and the next steps do not move it again, at each of the three; at the top the whole row is
    // below the top bar, at the bottom above the tab bar. The row is dragged to each start place, slowly, so it stops there.
    func testTheRowSettlesAtTheNearestPlaceAndThenHolds() {
        let app = launch(scroll: "text-size")
        defer { app.terminate() }
        let row = element(app, "settings-text-size-row")
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Text size row in Settings")
        resetIfNeeded(app)
        atDefault(row, in: app)
        let win = app.windows.firstMatch.frame
        var settledAt: [String: CGFloat] = [:]
        for (name, f) in [("top", CGFloat(0.2)), ("middle", CGFloat(0.5)), ("bottom", CGFloat(0.78))] {
            for _ in 0..<5 {
                let dy = win.minY + win.height * f - row.frame.midY
                if abs(dy) < 20 { break }
                let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
                start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: dy)), withVelocity: .slow, thenHoldForDuration: 0.4)
            }
            // Review 14: the case runs from the place it names, or it fails (never "bottom" quietly testing the middle).
            XCTAssertLessThan(abs(win.minY + win.height * f - row.frame.midY), 20, "\(name): the row could not be dragged to its start place (it is at \(row.frame.midY))")
            let from = row.frame.minY
            press(row, up: true, in: app)
            XCTAssertTrue(waitValue(row, "112.5%"), "\(name): a tap on plus did not read 112.5%")
            Thread.sleep(forTimeInterval: 0.6)
            let settled = row.frame.minY
            print("TEXTSIZE settle \(name) start=\(from) first-step=\(settled)")
            settledAt[name] = settled
            // Review 14: the first step lands at the place it names (an always-centre scroll fails here): the top and
            // bottom quarters of the screen for the ends, and within a tenth of the screen of the middle for the middle.
            let mid = settled + row.frame.height / 2
            switch name {
            case "top": XCTAssertLessThan(mid, win.minY + win.height * 0.25, "top: the first step did not put the row near the top (\(settled))")
            case "bottom": XCTAssertGreaterThan(mid, win.minY + win.height * 0.75, "bottom: the first step did not put the row near the bottom (\(settled))")
            default: XCTAssertLessThan(abs(mid - (win.minY + win.height / 2)), win.height * 0.1, "middle: the first step did not put the row in the middle (\(settled))")
            }
            // Settings hides its navigation bar (review 14), so "below the top bar" is: clear of the status bar and
            // the notch or Dynamic Island, which end at a place that depends on the phone. These runs use two: the iPhone 17
            // Pro by hand (54 points down) and CI's iPhone 17e (a notch: 47 points down, where a fixed 54 failed a row
            // placed exactly right, train 2, run 47431774469). Known by the window's height; any other phone fails here and
            // says so, rather than being measured against another phone's number. (No list frame: a List runs up under
            // the status bar, so its top is not the safe area's.)
            if name == "top" {
                let clear: CGFloat? = abs(win.height - 844) < 1 ? 47 : (abs(win.height - 874) < 1 ? 54 : nil)
                guard let clear else { XCTFail("top: no status-bar height known for a window \(win.height) tall; add this phone"); return }
                XCTAssertGreaterThanOrEqual(row.frame.minY, win.minY + clear, "top: the row is under the status bar (\(row.frame.minY), clear from \(clear))")
            }
            if name != "middle" {
                let shot = XCTAttachment(screenshot: app.screenshot())
                shot.name = "textsize-row-\(name)"; shot.lifetime = .keepAlways; add(shot)
            }
            if name == "bottom" {
                let tabs = app.tabBars.firstMatch
                let limit = tabs.exists && tabs.frame.height > 0 ? tabs.frame.minY : win.maxY
                XCTAssertLessThanOrEqual(row.frame.maxY, limit + 1, "bottom: the row is under the tab bar or off screen (row bottom \(row.frame.maxY), limit \(limit))")
            }
            press(row, up: false, in: app)
            XCTAssertTrue(waitValue(row, "100% (default)"), "\(name): a tap on minus did not read 100%")
            XCTAssertTrue(heldAt(row, settled), "\(name): the second step moved the row \(row.exists ? "\(row.frame.minY - settled)" : "off screen") points")
            press(row, up: true, in: app)
            XCTAssertTrue(waitValue(row, "112.5%"), "\(name): a third tap did not read 112.5%")
            XCTAssertTrue(heldAt(row, settled), "\(name): the third step moved the row \(row.exists ? "\(row.frame.minY - settled)" : "off screen") points")
            print("TEXTSIZE hold \(name) settled=\(settled) after-three=\(row.frame.minY)")
            if let t = settledAt["top"], let b = settledAt["bottom"], let m = settledAt["middle"] {
                XCTAssertTrue(t < m && m < b, "the three places are not in order: top \(t), middle \(m), bottom \(b)")
            }
            press(row, up: false, in: app)
            XCTAssertTrue(waitValue(row, "100% (default)"), "\(name): back to the default")
        }
    }

    // The sheet's sentence, measured at the default and after taps on plus, in two launches. The size is set in Settings
    // the way a person sets it (a stored step given at launch arrives as text, which the app rightly ignores), and the
    // value is asserted before the sheet is measured, so an unchanged size cannot pass as "the sheet did not follow".
    private func retireSentenceHeight(taps: Int) -> (CGFloat, String) {
        let app = launch(scroll: "text-size")
        defer { app.terminate() }
        let size = element(app, "settings-text-size-row")
        XCTAssertTrue(size.waitForExistence(timeout: 20), "no Text size row in Settings")
        resetIfNeeded(app)
        for _ in 0..<taps { press(size, up: true, in: app); Thread.sleep(forTimeInterval: 0.4) }
        let value = size.value as? String ?? ""
        if taps > 0 { XCTAssertNotEqual(value, "100% (default)", "taps on plus did not change the size") }
        let row = app.buttons["settings-account"]
        untilDone(8, { row.isHittable }) { app.swipeUp() }
        untilDone(14, { row.isHittable }) { app.swipeDown() }
        XCTAssertTrue(row.isHittable, "no Your Kosmos+ account row in Settings")
        row.tap()
        let retire = app.buttons["Retire studio"]
        XCTAssertTrue(retire.waitForExistence(timeout: 10), "no Retire on the account screen")
        untilDone(6, { retire.isHittable }) { app.swipeUp() }
        retire.tap()
        let words = app.staticTexts["Type K7QX to retire studio; it will stop answering."]
        XCTAssertTrue(words.waitForExistence(timeout: 5), "the Retire sheet did not open")
        return (words.frame.height, value)
    }

    // A real chat, on the new list as every phone has it, after a size change: the newest message, one just off screen
    // (UIKit may build it ahead) and one further up, against the same messages in a chat opened in a fresh launch at that
    // size (plan reviews 3 to 5). On a phone an open chat hides the tab bar, so the size is changed with the chat closed
    // and the chat opened again in the same launch, which is the only way a phone can do it; a change with the chat still
    // open happens only in two panes, which this one-column simulator does not show.
    private func chatLaunch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "1"]
        app.launch()
        return app
    }
    private func message(_ app: XCUIApplication, _ n: Int) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Message \(n) of 260")).firstMatch
    }
    /* kosmos#10404: slow drags of at most a third of the screen, never a fling (on a slow runner a fling carried the
       list ten messages past the one asked for). The row's own frame aims the drag once it has one. */
    private func height(_ app: XCUIApplication, _ n: Int) -> CGFloat? {
        let m = message(app, n)
        let win = app.windows.firstMatch.frame
        let step = win.height / 3
        /* kosmos#10924: one search of the chat a pass. Each look at a message searches all 260 of them (about 3.4 s on a CI
           runner), and asking isHittable and then for a snapshot made it two. A row drawn wholly inside the middle band of
           the window is clear of the navigation bar above and the message box below, so its snapshot alone says it is
           reached, and the same snapshot gives its height. Every message in this sample chat is one line
           (KOSMOS_SAMPLE_LONG=1), far shorter than the band. */
        let band = win.insetBy(dx: 0, dy: win.height * 0.2)
        var seen: CGRect? = nil   // the row's last frame, for the side to look on if it is lost again
        var passes = 0
        while passes < 16 {
            let f = (try? m.snapshot())?.frame ?? .zero
            if !f.isEmpty, band.contains(f) { return f.height }   // reached
            passes += 1
            if passes == 16 { break }
            if !f.isEmpty { seen = f }
            let lost: CGFloat = (seen.map { $0.midY > win.midY } ?? false) ? -step : step
            let dy = f.isEmpty ? lost : max(-step, min(step, win.midY - f.midY))
            if abs(dy) < 20 { Thread.sleep(forTimeInterval: 0.5); continue }   // at the middle already: look again, no drag
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: dy)), withVelocity: .slow, thenHoldForDuration: 0.3)
        }
        print("TEXTSIZE message \(n) not reached; last frame seen \(seen.map { "\($0)" } ?? "none")")
        return nil
    }
    private func leaveChat(_ app: XCUIApplication) {
        let back = app.navigationBars.buttons.matching(NSPredicate(format: "identifier == 'BackButton' OR label == 'Back'")).firstMatch
        if back.waitForExistence(timeout: 5) { back.tap() } else { app.navigationBars.buttons.element(boundBy: 0).tap() }
        XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 10), "the tab bar did not come back after leaving the chat")
    }
    private func inSettings(_ app: XCUIApplication, _ act: (XCUIElement) -> Void) {
        app.tabBars.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Settings'")).firstMatch.tap()
        // The list builds rows near the screen only, so the row exists once it is scrolled to (it sits below the account).
        // #10924: wait, up to 10 s, until Settings has drawn: the profile's footer at its top, or the Text size row when it
        // opens scrolled there. Not an assertion: Settings opened part way down shows neither, and the swipes below and
        // their own assertion decide. It replaced a wait for a navigation bar Settings never shows (the full 10 s a
        // visit) and a check any list passed, the Agents list this tap leaves included.
        let top = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Your name and picture come from your computer")).firstMatch
        let row = element(app, "settings-text-size-row")
        let drawnBy = Date().addingTimeInterval(10)
        while !(top.exists || row.exists) && Date() < drawnBy { Thread.sleep(forTimeInterval: 0.3) }
        untilDone(12, { row.exists && row.isHittable }) { app.swipeUp(); _ = row.waitForExistence(timeout: 1) }
        XCTAssertTrue(row.exists && row.isHittable, "the Text size row could not be reached in Settings")
        act(row)
        // Run 12: after scrolling Settings down the tab bar was gone from the tree; scrolling back up brings it.
        let agents = app.tabBars.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Agents'")).firstMatch
        untilDone(8, { agents.exists && agents.isHittable }) { app.swipeDown(); _ = agents.waitForExistence(timeout: 1) }
        XCTAssertTrue(agents.exists && agents.isHittable, "no Agents tab after Settings")
        agents.tap()
    }

    private func openDana(_ app: XCUIApplication) {
        let dana = app.staticTexts["Dana"].firstMatch
        XCTAssertTrue(dana.waitForExistence(timeout: 10), "no Dana in the agents list")
        dana.tap()
        XCTAssertTrue(message(app, 260).waitForExistence(timeout: 20), "the chat did not open again")
    }

    func testAChatOpenedAgainAfterASizeChangeDrawsAtTheNewSize() {
        var app = chatLaunch()
        XCTAssertTrue(message(app, 260).waitForExistence(timeout: 30), "the sample chat did not open at its newest message")
        leaveChat(app)
        inSettings(app) { _ in resetIfNeeded(app) }   // start at the default, whatever an earlier run left
        openDana(app)
        let newestBefore = message(app, 260).frame.height
        leaveChat(app)
        inSettings(app) { row in press(row, up: true, in: app); Thread.sleep(forTimeInterval: 0.4); press(row, up: true, in: app)
            XCTAssertTrue(waitValue(row, "125%"), "two taps on plus did not read 125%") }
        openDana(app)
        let newestAfter = message(app, 260).frame.height
        let nearAfter = height(app, 252), farAfter = height(app, 230)
        app.terminate()

        app = chatLaunch()   // the step is kept on the simulator: this chat opens at 125%
        XCTAssertTrue(message(app, 260).waitForExistence(timeout: 30), "the sample chat did not open again in a new launch")
        let newestFresh = message(app, 260).frame.height
        let nearFresh = height(app, 252), farFresh = height(app, 230)
        leaveChat(app)
        inSettings(app) { _ in resetIfNeeded(app, failOnMiss: false) }   // leave the default for the next test
        app.terminate()

        print("TEXTSIZE chat newest default=\(newestBefore) again=\(newestAfter) fresh=\(newestFresh) near again=\(nearAfter ?? -1) fresh=\(nearFresh ?? -1) far again=\(farAfter ?? -1) fresh=\(farFresh ?? -1)")
        XCTAssertGreaterThan(newestAfter, newestBefore, "the newest message did not grow with the size")
        XCTAssertEqual(newestAfter, newestFresh, accuracy: 1, "the newest message is not the size a fresh launch at 125% draws")
        guard let nearAfter, let nearFresh, let farAfter, let farFresh else { return XCTFail("an older message could not be reached") }
        XCTAssertEqual(nearAfter, nearFresh, accuracy: 1, "a message just off screen kept a size from before the change")
        XCTAssertEqual(farAfter, farFresh, accuracy: 1, "a message further up kept a size from before the change")
    }

    func testASheetFollowsTheAppSize() {
        let (normal, _) = retireSentenceHeight(taps: 0)
        let (large, value) = retireSentenceHeight(taps: 3)
        print("TEXTSIZE retire-sheet-sentence default=\(normal) at-\(value)=\(large)")
        XCTAssertGreaterThan(large, normal, "the Retire sheet's sentence is the same size at \(value): sheets do not follow the app's size")
    }
}
