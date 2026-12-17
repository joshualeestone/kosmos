import XCTest

/// kosmos#8072: pulling a chat up past its newest message shows the dots and ends on its own, and the chat comes back where
/// it was. The dots are held by KOSMOS_SAMPLE_PULL_SECONDS, since a sample read ends before anything could look at it.
/// Not shown here: a new message arriving through a pull, and a real phone. That is the card's Done.
final class EndPullUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(_ extra: [String: String] = [:]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_PULL_SECONDS": "4"]
        // kosmos#9932: the oldest-iOS job (TEST_RUNNER_KOSMOS_UI_TRACE=1) traces every launch, so a red there prints why a pull did
        // not count; the main runs stay untraced, since each trace line is a file write that can shift these timed checks.
        if ProcessInfo.processInfo.environment["KOSMOS_UI_TRACE"] == "1" { app.launchEnvironment["KOSMOS_SAMPLE_TRACE"] = "1" }
        for (k, v) in extra { app.launchEnvironment[k] = v }
        app.launch()
        UIKitListArm.assertDrawn(app)
        return app
    }

    private func newest(_ app: XCUIApplication) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Pages 9 to 12 need the new photos'")).firstMatch
    }

    private func dots(_ app: XCUIApplication) -> XCUIElement { app.descendants(matching: .any)["Refreshing"] }

    private static func box(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
    }

    /// Waits for the row to stop moving before a pull: until it has not moved for `quiet` seconds, giving up after `limit`, and
    /// says what it saw, for a failure's message. Why it may be needed is a hypothesis: see .claude/plans/pullstill-8072.md.
    private func openFinished(_ row: XCUIElement, quiet: TimeInterval = 6, limit: TimeInterval = 45) -> String {
        let began = Date()
        var at = CGFloat.nan
        var stillSince = Date()
        var moved: CGFloat = 0
        var lastMove = 0
        var quietReached = false
        while Date().timeIntervalSince(began) < limit {
            let now = row.exists ? row.frame.minY : CGFloat.nan
            if !now.isFinite || !at.isFinite {
                at = now
                stillSince = Date()   // gone, or no position yet: not still
            } else if abs(now - at) > 1 {
                moved += abs(now - at)
                at = now
                stillSince = Date()
                lastMove = Int(Date().timeIntervalSince(began))
            }
            if at.isFinite && Date().timeIntervalSince(stillSince) >= quiet { quietReached = true; break }
            Thread.sleep(forTimeInterval: 1)
        }
        return "after waiting \(Int(Date().timeIntervalSince(began))) s for the row, which moved \(Int(moved)) pt, last at \(lastMove) s"
            + (quietReached ? "" : ", and was still not still")
    }

    private func pullUp(_ app: XCUIApplication, distance: CGFloat) {
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6))
        start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -distance)), withVelocity: .slow, thenHoldForDuration: 0.1)
    }

    func testAPullPastTheNewestShowsTheDotsEndsAndComesBack() {
        knownToFailOnIOS17WithoutDrags()   // kosmos#11349
        let app = launch()
        let row = newest(app)
        XCTAssertTrue(row.waitForExistence(timeout: 20), "CONTROL: the chat did not open")
        KeyboardSlideUITests.settle(row)
        XCTAssertFalse(dots(app).exists, "dots at rest, before any pull")
        let before = row.frame.minY
        pullUp(app, distance: 420)
        XCTAssertTrue(dots(app).waitForExistence(timeout: 3), "no dots after a long pull")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "end-pull-dots"; shot.lifetime = .keepAlways; add(shot)
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: dots(app))
        wait(for: [gone], timeout: 12)
        KeyboardSlideUITests.settle(row)
        XCTAssertTrue(row.exists, "the newest message went away")
        XCTAssertEqual(row.frame.minY, before, accuracy: 4, "the chat did not come back where it was")
    }

    // A chat long enough to fill the screen: the list bounces back under the dots, and stays where it was.
    // kosmos#10477: the read is held 20 s, not 10: on a loaded hosted simulator the checks below ran past a 10 s read and found
    // the dots rightly gone (their frame read -inf). 20 s is also the most a hold can give: PullRefreshLogic.longestHold ends
    // every read at 20 s, so a larger number here changes nothing. It costs 10 s in each arm's half 2/2 (#10345 is their
    // limit); the wait for the dots to go allows the longer hold.
    func testALongChatPullBouncesBackUnderTheDots() {
        knownToFailOnIOS17WithoutDrags()   // kosmos#11349
        let app = launch(["KOSMOS_SAMPLE_LONG": "1", "KOSMOS_SAMPLE_PULL_SECONDS": "20"])
        let row = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Message 260 of 260'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20), "CONTROL: the long chat did not open at its newest message")
        let waited = openFinished(row)
        let before = row.frame.minY
        // kosmos#8283: the working line shows before the pull (on the UIKit list, so its going under the dots below is a real
        // change; on the lazy list, as the dots' reference).
        let working = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Dana is working'")).firstMatch
        XCTAssertTrue(working.exists, "CONTROL: no working line before the pull, so its hiding is not checked")
        pullUp(app, distance: 420)
        XCTAssertTrue(dots(app).waitForExistence(timeout: 3), "no dots after a long pull, " + waited)
        KeyboardSlideUITests.settle(row)
        XCTAssertTrue(dots(app).exists, "the dots went before the read ended")
        // kosmos#7609: a long chat can open short of its true end until any touch: 103 to 129 pt measured on CI (#8072), so the landing
        // is allowed up to 160 pt above where it opened, and says so. Further up is a list that did not bounce back.
        let landed = row.frame.minY
        XCTAssertLessThanOrEqual(landed, before + 20, "the list landed below where it opened, " + waited)
        XCTAssertGreaterThanOrEqual(landed, before - 160, "the list did not bounce back, " + waited)
        if before - landed > 20 { print("UI-NOTE kosmos#8072: the long chat landed \(Int(before - landed)) pt above where it opened") }
        // kosmos#10477: the dots are still up here, or the checks below would blame the app (a working line back, a -inf place)
        // for a read that simply ended first on a loaded simulator.
        XCTAssertTrue(dots(app).exists, "the dots went before their place was read, " + waited)
        // kosmos#8283: on the UIKit list the working line is drawn over the strip above the box, in the room the dots rest in,
        // so it is taken away while they show. The dots rest clear of the newest message above them (its whole bubble, the
        // time line under it included), and of the box and its 18 pt fade below.
        XCTAssertFalse(working.exists, "the working line shows under the dots")
        let bubble = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'You' AND label CONTAINS 'Message 260 of 260'")).firstMatch
        XCTAssertTrue(bubble.exists, "CONTROL: the newest message's bubble was not found")
        let dot = dots(app).frame, above = dot.minY - bubble.frame.maxY, below = Self.box(app).frame.minY - dot.maxY
        let said = "\(above) under the newest message's bubble, \(below) above the box"
        print("UI-NOTE kosmos#8283 uikit: dots " + said)
        // 1 pt: at the true end they rest about 2.5 pt under it (restsAbove 11.5); measured 11-09, -0.5 at 14.5.
        XCTAssertGreaterThanOrEqual(above, 1, "the dots touch the newest message: " + said)
        XCTAssertGreaterThanOrEqual(below, 18, "the box's fade cuts the dots: " + said)
        // kosmos#7609: and not stuck high, which the allowance above cannot see.
        XCTAssertLessThanOrEqual(above, 40, "the list did not come back to its end: " + said)
        XCTAssertLessThanOrEqual(below, 40, "the list did not come back to its end: " + said)
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "end-pull-dots-long"; shot.lifetime = .keepAlways; add(shot)
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: dots(app))
        wait(for: [gone], timeout: 30)
        XCTAssertTrue(row.exists, "the newest message went away")
        XCTAssertEqual(row.frame.minY, landed, accuracy: 4, "the chat moved when the dots went")
        XCTAssertTrue(working.waitForExistence(timeout: 3), "the working line did not come back after the dots went")
    }

    // The next pull counts, even when the first read ended after the list had come back.
    func testASecondPullCountsToo() {
        knownToFailOnIOS17WithoutDrags()   // kosmos#11349
        let app = launch(["KOSMOS_SAMPLE_LONG": "1", "KOSMOS_SAMPLE_PULL_SECONDS": "3"])
        let row = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Message 260 of 260'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20), "CONTROL: the long chat did not open at its newest message")
        let waited = openFinished(row)
        pullUp(app, distance: 420)
        XCTAssertTrue(dots(app).waitForExistence(timeout: 3), "no dots after the first pull, " + waited)
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: dots(app))
        wait(for: [gone], timeout: 12)
        KeyboardSlideUITests.settle(row)
        pullUp(app, distance: 420)
        XCTAssertTrue(dots(app).waitForExistence(timeout: 3), "no dots after a second pull")
    }

    // KOSMOS_SAMPLE_GROW: every read brings a message, the 5 s reads too, so this is a message landing around a pull, not
    // proof that the pull fetched it. It must reach the screen, with the list still drawn and at its end.
    // kosmos#8221 slice 9: the 5 s reads put an arrival inside this pull in every measured run (10 of 10 on 11-09; the UIKit
    // list's trace says "rows landed under a pull"), which is the case that failed there. That is timing, not a guarantee.
    func testAMessageLandingAroundAPullShowsAndNothingBlanks() {
        knownToFailOnIOS17WithoutDrags()   // kosmos#11349
        let app = launch(["KOSMOS_SAMPLE_GROW": "1", "KOSMOS_SAMPLE_LONG": "1", "KOSMOS_SAMPLE_TRACE": "1"])
        // "New message " with the space: the "New messages" capsule is not a message.
        let grown = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'New message '"))
        XCTAssertTrue(grown.firstMatch.waitForExistence(timeout: 20), "CONTROL: no message arrived")
        pullUp(app, distance: 420)
        XCTAssertTrue(dots(app).waitForExistence(timeout: 3), "no dots after a long pull")
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: dots(app))
        wait(for: [gone], timeout: 12)
        // kosmos#8221: wait for the NEXT message by its number, not for more of them: the UIKit list keeps only the cells on
        // screen in the tree, so its count can stay level while messages arrive (an old one scrolls out as a new one lands).
        let numbers = grown.allElementsBoundByIndex.compactMap { Int($0.label.split(separator: " ").dropFirst(2).first ?? "") }
        let newest = numbers.max() ?? 0
        XCTAssertGreaterThan(newest, 0, "CONTROL: no numbered message to wait past: \(grown.allElementsBoundByIndex.map(\.label))")
        let last = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "New message \(newest + 1) ")).firstMatch
        XCTAssertTrue(last.waitForExistence(timeout: 15), "no later message reached the list (newest seen: \(newest))")
        KeyboardSlideUITests.settle(last)
        XCTAssertTrue(last.exists && last.isHittable, "the newest message is not on screen after a pull")
    }

    // kosmos#11220: a message landing while a pull past the newest bounces back, put there on purpose, not by timing:
    // KOSMOS_SAMPLE_BOUNCELAND has the list land a 300 pt message right after the finger lets go past the end, and report
    // when that scroll ends whether rows landed in the bounce (checked below, not assumed) and whether the reader is at the
    // newest.
    // The finger is held still at the end of the pull (pullUp), so the release carries nothing on into the chat.
    private func bounceLand(_ extra: [String: String] = [:]) -> (report: String, bottom: CGFloat, boxTop: CGFloat, said: String) {
        // The long chat: in a chat shorter than the screen the end does not move when a message lands, so both arms would pass.
        let app = launch(["KOSMOS_SAMPLE_LONG": "1", "KOSMOS_SAMPLE_BOUNCELAND": "1"].merging(extra) { _, new in new })
        let row = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Message 260 of 260'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20), "CONTROL: the long chat did not open at its newest message")
        let waited = openFinished(row)
        pullUp(app, distance: 420)
        let report = app.descendants(matching: .any).matching(identifier: "sample-a11y-scroll").firstMatch
        XCTAssertTrue(report.waitForExistence(timeout: 10), "CONTROL: the list never reported the bounce's end, " + waited)
        let landed = app.staticTexts["Landed in the bounce"]
        XCTAssertTrue(landed.waitForExistence(timeout: 5), "CONTROL: the sample message is not in the list")
        KeyboardSlideUITests.settle(landed)
        let bottom = landed.frame.maxY, boxTop = Self.box(app).frame.minY
        let said = "\(report.label); the message's bottom at \(Int(bottom)), the box's top at \(Int(boxTop)), " + waited
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "end-pull-bounce-land"; shot.lifetime = .keepAlways; add(shot)
        return (report.label, bottom, boxTop, said)
    }

    func testAMessageLandingInAPullsBounceBackLeavesTheChatAtTheNewest() {
        knownToFailOnIOS17WithoutDrags()   // kosmos#11349
        let r = bounceLand()
        XCTAssertTrue(r.report.contains("rows landed in the bounce true"), "CONTROL: the message did not land in the bounce: " + r.said)
        // Where the message rests is the check. The report's "at end" is not asserted here: with rows landed in the bounce and
        // the fix on, the list sets it true itself, so it could not fail (the control arm reads it, where it can).
        XCTAssertLessThanOrEqual(r.bottom, r.boxTop + 1, "the newest message came to rest behind the box: " + r.said)
    }

    // Its control: the list as before (KOSMOS_SAMPLE_NOBOUNCEKEEP) comes to rest one message short and stops following.
    func testControlWithoutTheBounceKeepAMessageLandingInTheBounceLeavesTheChatShort() {
        knownToFailOnIOS17WithoutDrags()   // kosmos#11349
        let r = bounceLand(["KOSMOS_SAMPLE_NOBOUNCEKEEP": "1"])
        XCTAssertTrue(r.report.contains("rows landed in the bounce true"), "CONTROL: the message did not land in the bounce: " + r.said)
        XCTAssertTrue(r.report.contains("at end false"), "CONTROL: without the fix the chat still followed, so the check above proves nothing: " + r.said)
        XCTAssertGreaterThan(r.bottom, r.boxTop + 1, "CONTROL: without the fix the newest message still rested above the box: " + r.said)
    }

    func testAShortPullDoesNothing() {
        let app = launch()
        let row = newest(app)
        XCTAssertTrue(row.waitForExistence(timeout: 20), "CONTROL: the chat did not open")
        KeyboardSlideUITests.settle(row)
        pullUp(app, distance: 60)
        XCTAssertFalse(dots(app).waitForExistence(timeout: 2), "dots from a pull that never reached the threshold")
    }

    // Not past the end at all. The end-marker gate itself is pinned by a source check in LogicTests/room.
    func testAPullHigherUpDoesNothing() {
        let app = launch(["KOSMOS_SAMPLE_LONG": "1", "KOSMOS_SAMPLE_SCROLLUP": "40"])
        let rested = app.descendants(matching: .any).matching(identifier: "sample-scroll-rested").firstMatch
        XCTAssertTrue(rested.waitForExistence(timeout: 30), "CONTROL: the sample never scrolled up")
        pullUp(app, distance: 420)
        XCTAssertFalse(dots(app).waitForExistence(timeout: 2), "dots from scrolling a list that is not at its end")
    }
}
