import XCTest

// kosmos#7645: KeyboardSlideUITests' two long-chat checks on a project room. With the room at its newest post, bringing the
// keyboard up keeps that post visible above the message box; a room read higher up stays where it was (iOS 26 moved a DM
// read higher up, #7609). Sample room (a Debug build), Spring catalogue made long (KOSMOS_SAMPLE_ROOM_LONG, 220 posts).
// Run in CI by the ios workflow's "ui tests (sample board)" job (ios/tools/ui-sample.sh, #7690), and by hand with
// -only-testing:KosmosUITests/RoomKeyboardUITests.
final class RoomKeyboardUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    // The swipes past the end are a person's scroll coming to rest at the newest post (KeyboardSlideUITests' long check).
    func testRoomNewestStaysAboveTheBox() throws {
        // kosmos#7645 (11-04): this check failed on main run 41780837713 and on PR #7917 with no trace of its own; it records one now.
        let app = Self.launch(["KOSMOS_SAMPLE_TRACE": "1"])
        let box = Self.box(app)
        for _ in 0..<6 { app.swipeUp(velocity: .fast) }
        let newest = Self.post(app, 220)
        XCTAssertTrue(newest.waitForExistence(timeout: 10), "the swipes did not reach the newest post")
        KeyboardSlideUITests.settle(newest)
        guard Self.still(app, newest, "after the swipes settled") else { return }
        XCTAssertLessThanOrEqual(newest.frame.maxY, box.frame.minY, "the newest post was not above the box before the keyboard")
        try KeyboardSlideUITests.keyboardUp(app, box, newest, shot: "room-long-keyboard-up", test: self)
        guard Self.still(app, newest, "after the keyboard came up") else { return }
        KeyboardSlideUITests.assertAbove(newest, box, app.keyboards.firstMatch)
    }

    // KOSMOS_SAMPLE_ROOM_SCROLLUP moves the reader up the room 3 s after opening, then a short real drag ends the move as a person's
    // does. kosmos#7872: the debug scroll names Post 181 as the row the list is pinned to, and that row came to rest 241 pt below the
    // screen (CI run 49700407906). iOS then put it at the bottom of the shorter list just before the keyboard's notice, moving the
    // reader 542 pt (241 and the keyboard's 301), past every row the keyboard hold could still read. Nothing in the app pins a post
    // by name; a person's drag does, and in the drag check below that was the row at the bottom of the screen.
    func testRoomReadHigherUpStaysWhereItWas() throws {
        let app = Self.launch(["KOSMOS_SAMPLE_ROOM_SCROLLUP": "40", "KOSMOS_SAMPLE_TRACE": "1"])
        let box = Self.box(app)
        let rows = app.staticTexts.matching(NSPredicate(format: "label CONTAINS ' of 220.'"))
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 15), "no sample posts")
        let rested = app.descendants(matching: .any).matching(identifier: "sample-scroll-rested").firstMatch
        XCTAssertTrue(rested.waitForExistence(timeout: 30), "the sample scroll-up never came to rest")
        let newest = Self.post(app, 220)
        XCTAssertFalse(newest.exists && newest.isHittable, "the scroll up never moved the reader off the newest post")
        KeyboardSlideUITests.settle(rows.firstMatch)
        // The highest post on screen below the top bar and the needs-you notice, found again after the keyboard by its label.
        var top = app.navigationBars.firstMatch.frame.maxY
        let notice = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'need you on this project'")).firstMatch
        if notice.exists { top = max(top, notice.frame.maxY) }
        // kosmos#7690: chosen once the list has gone still: on CI's runner it moved about 490 pt after the scroll-up marker, before the
        // keyboard was asked for, and a row read during that move was gone whatever the hold did. Two looks with no change.
        func firstRow() -> XCUIElement? { rows.allElementsBoundByIndex.filter({ $0.isHittable && $0.frame.minY > top }).min(by: { $0.frame.minY < $1.frame.minY }) }
        func stillRow() -> (String, CGFloat)? {
            var still: (String, CGFloat)?
            for _ in 0..<10 {
                guard let f = firstRow() else { Thread.sleep(forTimeInterval: 0.5); continue }
                let now = (f.label, f.frame.minY)
                if let s = still, s.0 == now.0, abs(s.1 - now.1) < 1 { break }
                still = now
                Thread.sleep(forTimeInterval: 1)
            }
            return still
        }
        guard let jumped = stillRow() else { XCTFail("no post on screen after the scroll up"); return }
        // The drag: 120 pt down the posts, held at its end so it does not fling. It must move the list, or this
        // is not a person's move. Which row is pinned after it is in the trace (ios/tools/ui-sample.sh prints it on a pass too).
        let origin = app.coordinate(withNormalizedOffset: .zero)
        let x = app.frame.midX, y = (top + box.frame.minY) / 2
        origin.withOffset(CGVector(dx: x, dy: y - 60)).press(forDuration: 0.05, thenDragTo: origin.withOffset(CGVector(dx: x, dy: y + 60)),
                                                             withVelocity: .slow, thenHoldForDuration: 0.3)
        guard let chosen = stillRow() else { XCTFail("no post on screen after the drag"); return }
        let dragged = app.staticTexts[jumped.0]
        XCTAssertTrue(!dragged.exists || abs(dragged.frame.minY - jumped.1) > 40, "the drag never moved the list: '\(jumped.0)' is still at \(Int(jumped.1))")
        let label = chosen.0, y0 = chosen.1
        let row = app.staticTexts[label]
        let beforeTap = row.exists ? Int(row.frame.minY) : -1
        try KeyboardSlideUITests.keyboardUp(app, box, row, shot: "room-read-higher-keyboard-up", test: self)
        if !(row.exists && row.isHittable) {   // what is on the screen, for a failure on CI's runner, where nothing else shows it (kosmos#7690)
            let seen = rows.allElementsBoundByIndex.filter { $0.isHittable }.map { "\($0.label.prefix(14)) at \(Int($0.frame.minY))" }.joined(separator: ", ")
            XCTFail("'\(label)', read higher up from \(Int(y0)), left the screen when the keyboard came up (at \(beforeTap) just before the tap, exists \(row.exists), keyboard top \(Int(app.keyboards.firstMatch.frame.minY)), on screen: \(seen))")
            return
        }
        XCTAssertEqual(row.frame.minY, y0, accuracy: 4, "'\(label)' moved from \(y0) to \(row.frame.minY)")
        XCTAssertFalse(newest.exists && newest.isHittable, "the reader was pulled down to the newest post")
    }

    // kosmos#7690: as a person does it: a real drag, no debug jump. The check above moves the reader with proxy.scrollTo, and on CI the tap
    // on the box then moved the list 488 pt with none of our code on the stack. This says whether a person can meet that.
    func testRoomReadHigherUpAfterADragStaysWhereItWas() throws {
        let app = Self.launch(["KOSMOS_SAMPLE_TRACE": "1"])
        let box = Self.box(app)
        let rows = app.staticTexts.matching(NSPredicate(format: "label CONTAINS ' of 220.'"))
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 15), "no sample posts")
        let list = app.scrollViews.containing(NSPredicate(format: "label CONTAINS ' of 220.'")).firstMatch
        XCTAssertTrue(list.waitForExistence(timeout: 15), "no room list")
        Thread.sleep(forTimeInterval: 3)
        list.swipeDown(velocity: .slow)
        list.swipeDown(velocity: .slow)
        var top = app.navigationBars.firstMatch.frame.maxY
        let notice = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'need you on this project'")).firstMatch
        if notice.exists { top = max(top, notice.frame.maxY) }
        func firstRow() -> XCUIElement? { rows.allElementsBoundByIndex.filter({ $0.isHittable && $0.frame.minY > top }).min(by: { $0.frame.minY < $1.frame.minY }) }
        var still: (String, CGFloat)?
        for _ in 0..<10 {
            guard let f = firstRow() else { Thread.sleep(forTimeInterval: 0.5); continue }
            let now = (f.label, f.frame.minY)
            if let s = still, s.0 == now.0, abs(s.1 - now.1) < 1 { break }
            still = now
            Thread.sleep(forTimeInterval: 1)
        }
        guard let chosen = still else { XCTFail("no post on screen after the drag"); return }
        let row = app.staticTexts[chosen.0]
        try KeyboardSlideUITests.keyboardUp(app, box, row, shot: "room-drag-keyboard-up", test: self)
        if !(row.exists && row.isHittable) {
            let seen = rows.allElementsBoundByIndex.filter { $0.isHittable }.map { "\($0.label.prefix(14)) at \(Int($0.frame.minY))" }.joined(separator: ", ")
            XCTFail("after a real drag '\(chosen.0)' from \(Int(chosen.1)) left the screen (on screen: \(seen))")
            return
        }
        XCTAssertEqual(row.frame.minY, chosen.1, accuracy: 4, "after a real drag the post moved")
    }

    // kosmos#9964: a drag on the posts takes the keyboard down, as in a chat with one agent (the room's list asked for
    // nothing, so only the chat did). A real drag, slow and held: the keyboard follows the finger once it is under it, and
    // goes when the finger lifts below its top. From the middle of the posts to well inside the keyboard, as
    // LongPressKeyboardUITests takes a chat's keyboard down. The posts are still drawn afterwards (the list did not blank).
    func testADragOnThePostsTakesTheKeyboardDown() throws {
        let app = Self.launch(["KOSMOS_SAMPLE_TRACE": "1", "KOSMOS_SAMPLE_ROOM_84": "looks,drag"])   // off in a person's build since build 85 (RoomView.build84)
        let box = Self.box(app)
        let rows = app.staticTexts.matching(NSPredicate(format: "label CONTAINS ' of 220.'"))
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 15), "no sample posts")
        try KeyboardSlideUITests.keyboardUp(app, box, rows.firstMatch, shot: "room-drag-down-keyboard-up", test: self)
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.exists, "no keyboard to take down")
        let kb = keyboard.frame, top = app.navigationBars.firstMatch.frame.maxY
        XCTAssertGreaterThan(box.frame.minY - top, 80, "no room between the top bar and the box to drag in")
        let origin = app.coordinate(withNormalizedOffset: .zero)
        let from = origin.withOffset(CGVector(dx: kb.midX, dy: (top + box.frame.minY) / 2))
        let to = origin.withOffset(CGVector(dx: kb.midX, dy: kb.minY + kb.height * 0.7))
        from.press(forDuration: 0.05, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 0.3)
        let down = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: keyboard)
        let gone = XCTWaiter().wait(for: [down], timeout: 3) == .completed
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-drag-down-after"; shot.lifetime = .keepAlways; add(shot)
        XCTAssertTrue(gone, "the keyboard was still up 3 s after a drag from the posts down into it")
        // 2 s for the list to come to rest under the drag's own scroll; a room left blank shows no post in that time.
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 2), "no post on screen after the keyboard went down: the room is blank")
        // Review 2: the loading dots show 1 s into a blank (the did-not-load line only after 10 s, so reading it here could not fail).
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertFalse(app.descendants(matching: .any).matching(identifier: "blank-ring").firstMatch.exists, "the room shows its loading dots after the keyboard went down")
    }

    private static func launch(_ env: [String: String]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_ROOM_LONG": "1"]
        for (k, v) in env { app.launchEnvironment[k] = v }
        app.launch()
        return app
    }

    // The room's message box, by its prompt.
    private static func box(_ app: XCUIApplication) -> XCUIElement {
        let box = app.textBoxes(matching: NSPredicate(format: "placeholderValue == 'Message Spring catalogue'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 30), "no message box")
        return box
    }

    // A frame read on a post that has gone fails with XCTest's "no matches", which names neither the step nor the screen.
    private static func still(_ app: XCUIApplication, _ post: XCUIElement, _ when: String) -> Bool {
        if post.exists { return true }
        let rows = app.staticTexts.matching(NSPredicate(format: "label CONTAINS ' of 220.'")).allElementsBoundByIndex
        let seen = rows.map { "\($0.label.prefix(12)) at \(Int($0.frame.minY))" }.joined(separator: ", ")
        // kosmos#7957: one empty listing can be a moment in a move, or a room gone blank. The room's own recovery brings a blank back
        // at the newest (roomBlankLook), so a post back in time passes, and says it blinked; one that stays gone fails.
        let back = post.waitForExistence(timeout: 5)
        let later = app.staticTexts.matching(NSPredicate(format: "label CONTAINS ' of 220.'")).allElementsBoundByIndex
        let again = later.map { "\($0.label.prefix(12)) at \(Int($0.frame.minY))" }.joined(separator: ", ")
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.name = "room-post-220-gone"; shot.lifetime = .keepAlways
        XCTContext.runActivity(named: back ? "post 220 gone \(when), back within 5 s" : "post 220 gone") { $0.add(shot) }
        if back { return true }
        XCTFail("Post 220 was gone \(when); on screen: \(seen); 5 s later: \(again.isEmpty ? "BLANK, no post at all" : again)")
        return false
    }

    private static func post(_ app: XCUIApplication, _ n: Int) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Post \(n) of 220.'")).firstMatch
    }
}
