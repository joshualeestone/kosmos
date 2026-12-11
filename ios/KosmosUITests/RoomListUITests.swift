import XCTest

// kosmos#9644 slice 1 (Josh 12-04 18:45 to 19:18, a project room on his phone: "every time I type something, everything goes
// blank and it says Loading the conversation"): a project room on the chat's UIKit list, chosen here by
// KOSMOS_SAMPLE_ROOMLIST=1 (a sample run names its list; a Release build opens rooms on this one since 12-05). The Spring catalogue room made long (150 posts), or short (3) for the quick-posts check. Each check first asserts the room really is
// drawn by that list ("room-list-uikit"), so a pass here is never the old list's pass under another name. The UIKit arm only
// (ui-sample.sh --uikit), as TenSendsUITests: the old list is the one that blanks, and this checks the list that replaces it.
final class RoomListUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    // Opened on its newest post, then the box tapped and twelve words typed one at a time with the keyboard up: after every
    // word the newest post is still drawn above the box. A room that blanks on typing fails at the word it blanked on.
    func testRoomOnTheNewListKeepsItsNewestPostWhileTyping() throws {
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let (app, list, box) = try Self.open(self)
        let newest = Self.post(list, 150)
        let opened = Self.onScreenWithin(10, newest, list, box)
        XCTAssertTrue(opened.0, "the room did not open on its newest post: \(opened.1)")
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        Thread.sleep(forTimeInterval: 1.5)   // the keyboard's own move has finished
        let up = Self.onScreenWithin(3, newest, list, box)
        XCTAssertTrue(up.0, "with the keyboard up the newest post is not on screen: \(up.1)")
        for i in 1...12 {
            box.typeText("word\(i) ")
            let still = Self.onScreenWithin(2, newest, list, box)
            XCTAssertTrue(still.0, "after typing word \(i) the newest post is not on screen: \(still.1)")
        }
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-list-typing"; shot.lifetime = .keepAlways; add(shot)
    }

    // Five posts in a row with the keyboard up: each is on screen once posted, and still 2 s later.
    func testRoomOnTheNewListShowsEachPost() throws {
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let (app, list, box) = try Self.open(self)
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        Thread.sleep(forTimeInterval: 1.5)
        let post = app.buttons["composer-send"]
        for i in 1...5 {
            // Distinct words per post: "Room post 1 here" never matches inside "Room post 10 here".
            let words = "Room post \(i) here"
            box.typeText(words)
            XCTAssertTrue(post.waitForExistence(timeout: 5), "post \(i): no Post button")
            post.tap()
            let mine = list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
            XCTAssertTrue(mine.waitForExistence(timeout: 10), "post \(i): it never appeared in the room")
            let shown = Self.onScreenWithin(3, mine, list, box)
            XCTAssertTrue(shown.0, "post \(i): not on screen: \(shown.1)")
            Thread.sleep(forTimeInterval: 2)
            let settled = Self.onScreenWithin(2, mine, list, box)
            XCTAssertTrue(settled.0, "post \(i): not on screen 2 s after it was posted: \(settled.1)")
        }
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-list-posts"; shot.lifetime = .keepAlways; add(shot)
    }

    // Josh 12-04 19:32: "right after I post in the project room, the list sits far back in time and I scroll a long way to
    // reach my own new message". Scrolled well up the room (the newest post off screen), then a post: it is on screen at once
    // and still 2 s later (no late move takes it away; the sample keeps it on its way, KOSMOS_SAMPLE_ROOM_KEEPPOST).
    func testRoomOnTheNewListGoesToMyPostFromHigherUp() throws {
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let (app, list, box) = try Self.open(self)
        let newest = Self.post(list, 150)
        XCTAssertTrue(Self.onScreenWithin(10, newest, list, box).0, "the room did not open on its newest post")
        for _ in 0..<4 { list.swipeDown(velocity: .fast) }
        Thread.sleep(forTimeInterval: 1.5)   // the fling has come to rest
        // Away from the newest post, and still drawing posts: a blank list would also read "not on screen" (review 1).
        XCTAssertFalse(Self.read(newest, list, box).0, "the swipes did not take the reader away from the newest post")
        let some = list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS ' of 150.'")).firstMatch
        XCTAssertTrue(some.waitForExistence(timeout: 5), "after the swipes the room shows no post at all")
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        let words = "From higher up here"
        box.typeText(words)
        let post = app.buttons["composer-send"]
        XCTAssertTrue(post.waitForExistence(timeout: 5), "no Post button")
        post.tap()
        let mine = list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
        let shown = Self.onScreenWithin(5, mine, list, box)
        XCTAssertTrue(shown.0, "the post made from higher up is not on screen: \(shown.1)")
        Thread.sleep(forTimeInterval: 2)
        let settled = Self.onScreenWithin(2, mine, list, box)
        XCTAssertTrue(settled.0, "2 s later the post is not on screen: \(settled.1)")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-list-post-from-higher-up"; shot.lifetime = .keepAlways; add(shot)
    }

    // Josh 12-05 07:09 to 07:13, build 84, a new short room: "The messages are jumping up and down a bit as I send", then
    // another member's post drawn hard left with no margin. A short room (3 posts, eli's newest on the left with an avatar),
    // the keyboard up, five posts one after another. From each tap of Post, the post just sent and the
    // one before it (the room's own newest for the first send) are read for 2 s, longer (up to 6 s) until each has 6 readings
    // (a reading is a query, slow on a busy simulator: 2.4 to 3.8 s each on #10156's CI, kosmos#10689, so past 6 s
    // while under 4 passes were made); at least 3 must come. One move in one direction (the room filling, a post pushed
    // up) is allowed; a move back the way it came by more than `bounce` points is the jump. Once each send has settled, each
    // member's post still drawn must keep its inset: a post is one accessibility element (RoomBubble combines its children,
    // the avatar among them), whose left edge is its avatar's, 16 pt in on the new list and 12 on the old; under 8 is a post
    // drawn hard left. At least one is drawn after the first send; later sends may scroll them all off a short screen.
    // What this cannot see: a move that starts and ends inside one animation, since XCUITest reads between idle moments; and
    // the swap of a post on its way for the room's own row, which KOSMOS_SAMPLE_ROOM_KEEPPOST never makes. Another member's
    // post arriving while the room is open is not in the sample either. Each send also waits its 2 s of readings, so posts
    // sent faster than that are not covered.
    // TEST_RUNNER_KOSMOS_UITEST_ROOMLIST_OLD=1 (xcodebuild passes it to the runner without the prefix) runs it on the old list,
    // the one his build draws: the control, which must fail on a "jumped" or inset line, not on "too few readings".
    func testRoomShortRoomQuickPostsHoldStill() throws {
        let old = ProcessInfo.processInfo.environment["KOSMOS_UITEST_ROOMLIST_OLD"] == "1"
        if !old { guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") } }
        let (app, list, box) = try Self.open(self, long: "3", newList: !old)
        let theirs = Self.post(list, 3, of: 3)
        XCTAssertTrue(theirs.waitForExistence(timeout: 10), "the short room's newest post (Post 3 of 3.) is not drawn")
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        Thread.sleep(forTimeInterval: 1.5)
        let post = app.buttons["composer-send"]
        let bounce: CGFloat = 4
        var before = theirs
        for i in 1...5 {
            let words = "Quick post \(i) here"
            box.typeText(words)
            XCTAssertTrue(post.waitForExistence(timeout: 5), "post \(i): no Post button")
            post.tap()
            let mine = list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
            var tops: [CGFloat] = [], prevTops: [CGFloat] = []
            let start = Date()
            var passes = 0
            // kosmos#10689: past 6 s only while the reading itself is slow (under 4 passes made), and no pass starts after 30 s.
            // By passes, not readings: a row missing on a simulator that reads at its usual speed is red at 6 s, as before.
            func readAgain() -> Bool {
                let waited = Date().timeIntervalSince(start)
                if waited < 6 { return waited < 2 || tops.count < 6 || prevTops.count < 6 }
                return waited < 30 && passes < 4
            }
            while readAgain() {
                passes += 1
                if let f = Self.frame(mine) { tops.append(f.minY) }
                if let f = Self.frame(before) { prevTops.append(f.minY) }
                Thread.sleep(forTimeInterval: 0.1)
            }
            let readFor = Date().timeIntervalSince(start)
            if passes <= 4 { print("UI-NOTE: post \(i): slow readings, \(passes) passes in \(Int(readFor)) s (kosmos#10689)") }
            if prevTops.count <= 2 || tops.count <= 2 {
                /* #9983's CI (run 47555199800, 12-05): the post before was read once in 6 s on both tries while its screen
                   recording shows it on screen throughout. Keep what the test saw, so a red says whether the row was missing
                   from the accessibility tree or the reading failed. kosmos#10689: on #10156 the rows were there and one
                   reading took seconds, hence the longer wait above. */
                let tree = XCTAttachment(string: list.debugDescription); tree.name = "post \(i) too few readings: the list's tree"
                tree.lifetime = .keepAlways; add(tree)
                let seen = XCTAttachment(screenshot: app.screenshot()); seen.name = "post \(i) too few readings: the screen"
                seen.lifetime = .keepAlways; add(seen)
            }
            XCTAssertGreaterThan(prevTops.count, 2, "post \(i): too few readings of the post before it (\(prevTops.count))")
            XCTAssertGreaterThan(tops.count, 2, "post \(i): too few readings of its position (\(tops.count))")
            let j1 = Self.jump(tops, bounce), j2 = Self.jump(prevTops, bounce)
            XCTAssertTrue(j1.isEmpty, "post \(i) jumped: \(j1); tops \(tops.map { Int($0) })")
            XCTAssertTrue(j2.isEmpty, "the post before post \(i) jumped as it was sent: \(j2); tops \(prevTops.map { Int($0) })")
            let theirsNow: [CGRect] = (1...3).compactMap { Self.smallest(list, "Post \($0) of 3.") }
            if i == 1 { XCTAssertFalse(theirsNow.isEmpty, "after post 1: no member's post drawn to measure") }
            let edge = list.frame.minX
            XCTAssertTrue(theirsNow.allSatisfy { $0.minX >= edge + 8 },
                          "after post \(i), a member's post lost its inset: posts at x \(theirsNow.map { Int($0.minX) }), list edge \(Int(edge))")
            let shown = Self.onScreenWithin(2, mine, list, box)
            XCTAssertTrue(shown.0, "post \(i): not on screen after it settled: \(shown.1)")
            before = mine
        }
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = old ? "room-short-quick-old" : "room-short-quick"
        shot.lifetime = .keepAlways; add(shot)
    }

    /// The smallest element carrying `words`: the post itself, never a cell or container that also carries its label (a
    /// cell starts at the list's edge, so measuring it would fail a correct post).
    private static func smallest(_ list: XCUIElement, _ words: String) -> CGRect? {
        list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words))
            .allElementsBoundByIndex.compactMap { frame($0) }.min { $0.width * $0.height < $1.width * $1.height }
    }

    // Josh 12-05 07:09 to 07:21 (build 84, a short room), on the new list: four posts one after another, each confirmed as the
    // room's own row and answered by Eli (KOSMOS_SAMPLE_ROOM_REPLY), Eli's second answer with a picture, and Eli shown
    // working (KOSMOS_SAMPLE_ROOM_WORKING). After each post: the room is still drawn (never "Loading the conversation"), the
    // post and its answer are on screen, and every answer keeps its inset. The picture's small preview arrives. Then the
    // box, tapped with Eli working, takes typing. The sample's answers and picture are local: a real Mac's timing (a preview
    // not made yet when the post first shows) is not here.
    func testRoomJoshSequenceStaysLoadedAndTakesTyping() throws {
        let old = ProcessInfo.processInfo.environment["KOSMOS_UITEST_ROOMLIST_OLD"] == "1"
        if !old { guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") } }
        let (app, list, box) = try Self.open(self, long: "3", newList: !old,
                                             extra: ["KOSMOS_SAMPLE_ROOM_REPLY": "1", "KOSMOS_SAMPLE_ROOM_WORKING": "1"])
        let loading = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Loading the conversation'")).firstMatch
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'is working'")).firstMatch.waitForExistence(timeout: 10),
                      "Eli is not shown working")
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        Thread.sleep(forTimeInterval: 1.5)
        let post = app.buttons["composer-send"]
        for i in 1...4 {
            let words = "Josh post \(i) here"
            box.typeText(words)
            XCTAssertTrue(post.waitForExistence(timeout: 5), "post \(i): no Post button")
            post.tap()
            let answer = list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Eli answers \(i).")).firstMatch
            XCTAssertTrue(answer.waitForExistence(timeout: 10), "post \(i): Eli's answer never arrived")
            XCTAssertFalse(loading.exists, "post \(i): the room went to Loading the conversation")
            if !old { XCTAssertTrue(app.collectionViews["room-list-uikit"].exists, "post \(i): the new list is gone") }
            let shown = Self.onScreenWithin(3, answer, list, box)
            XCTAssertTrue(shown.0, "post \(i): Eli's answer is not on screen: \(shown.1)")
            let edge = list.frame.minX
            let answers = (1...i).compactMap { Self.smallest(list, "Eli answers \($0).") }
            XCTAssertFalse(answers.isEmpty, "post \(i): no answer drawn to measure")
            XCTAssertTrue(answers.allSatisfy { $0.minX >= edge + 8 },
                          "post \(i): an answer lost its inset: x \(answers.map { Int($0.minX) }), list edge \(Int(edge))")
            if i == 2 {
                // RoomView.samplePictureMark: the bubble's one element hides its file cards, so the mark beside it is read.
                let picture = app.descendants(matching: .any).matching(identifier: "room-picture-shown").firstMatch
                XCTAssertTrue(picture.waitForExistence(timeout: 5), "Eli's picture showed no small preview")
            }
        }
        // kosmos#9644 (Mona, from Josh's four build 84 reports: every dead box came after the keyboard was dragged down
        // and, 2 s later, the list was replaced): drag the posts to put the keyboard away, wait 3 s, then the box. On the
        // new list the scroll view must be the same one throughout (ChatList's Debug "made" mark).
        let madeBefore = old ? "" : ((list.value as? String) ?? "")
        if !old { XCTAssertTrue(madeBefore.hasPrefix("made "), "the new list carries no made mark: \"\(madeBefore)\"") }
        list.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35))
            .press(forDuration: 0.05, thenDragTo: list.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9)))
        let gone = NSPredicate(format: "exists == false")
        let wentDown = XCTWaiter.wait(for: [expectation(for: gone, evaluatedWith: app.keyboards.firstMatch)], timeout: 5) == .completed
        // The old list's SwiftUI .automatic is reasoned to dismiss on a drag, not measured: on the control a keyboard that
        // stays up is printed, so the run still reaches the box (the step that died on build 84) instead of stopping here.
        if old { if !wentDown { print("UI-NOTE: the old list's drag did not put the keyboard away") } }
        else { XCTAssertTrue(wentDown, "the drag did not put the keyboard away") }
        // Watched through the 3 s, not read once at the end: a Loading that comes and goes inside the wait still counts.
        let watchEnd = Date().addingTimeInterval(3)
        while Date() < watchEnd {
            XCTAssertFalse(loading.exists, "the room went to Loading the conversation after the keyboard went down")
            if loading.exists { break }
            Thread.sleep(forTimeInterval: 0.25)
        }
        if !old {
            let madeAfter = (list.value as? String) ?? ""
            XCTAssertEqual(madeAfter, madeBefore, "the room's list was replaced after the keyboard went down")
        }
        // The box, with Eli still working, takes a tap and typing.
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5), "the box did not bring the keyboard up")
        box.typeText("still typing")
        let value = (box.value as? String) ?? ""
        XCTAssertTrue(value.contains("still typing"), "the box did not take typing: its value is \"\(value)\"")
        XCTAssertFalse(loading.exists, "the room went to Loading the conversation while typing")
        if !old { XCTAssertEqual((list.value as? String) ?? "", madeBefore, "the room's list was replaced while typing") }
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = old ? "room-josh-sequence-old" : "room-josh-sequence"
        shot.lifetime = .keepAlways; add(shot)
    }

    // kosmos#9964 (Josh: in a room, dragging the posts left the keyboard up): with words waiting in the box, a drag on the
    // posts takes the keyboard down and the words stay; tapped again, the box takes typing. The @ list of members is the
    // one place in a room where a drag must leave the keyboard up (closing it would close the list), so it is dragged first.
    // The sample project of 15 members, so that list must scroll, and it is checked to have scrolled.
    func testRoomDragLowersTheKeyboardAndKeepsTheDraft() throws {
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let (app, list, box) = try Self.open(self, long: "30", extra: ["KOSMOS_SAMPLE_CROWD": "1", "KOSMOS_SAMPLE_PROJECT": "retail"])
        let keyboard = app.keyboards.firstMatch
        box.tap()
        XCTAssertTrue(keyboard.waitForExistence(timeout: 10), "no on-screen keyboard")
        Thread.sleep(forTimeInterval: 1.5)   // the keyboard's own move has finished
        box.typeText("Half a thought @")
        let members = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Agents on this project'")).firstMatch
        XCTAssertTrue(members.waitForExistence(timeout: 5), "typing @ did not open the list of members")
        let first = members.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Cleo'")).firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 5), "the list of members does not start with Cleo")
        let before = first.frame.minY
        members.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.85))
            .press(forDuration: 0.05, thenDragTo: members.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15)))
        Thread.sleep(forTimeInterval: 1)   // a keyboard on its way down has gone
        // A row scrolled far off may be dropped from the tree: gone counts as moved.
        XCTAssertTrue(!first.exists || first.frame.minY < before - 20, "the drag did not scroll the list of members, so it proves nothing about the keyboard")
        XCTAssertTrue(keyboard.exists, "dragging the list of members took the keyboard down")
        XCTAssertTrue(members.exists, "dragging the list of members closed it")
        let typed = (box.value as? String) ?? ""
        XCTAssertTrue(typed.contains("Half a thought") && typed.hasSuffix("@"), "a member was picked by the drag, or the keyboard changed the words: \"\(typed)\"")
        box.typeText(XCUIKeyboardKey.delete.rawValue)
        let closed = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: members)
        XCTAssertEqual(XCTWaiter.wait(for: [closed], timeout: 5), .completed, "setup for the drag on the posts: the list of members stayed after the @ was deleted")

        list.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35))
            .press(forDuration: 0.05, thenDragTo: list.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9)))
        let gone = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: keyboard)
        XCTAssertEqual(XCTWaiter.wait(for: [gone], timeout: 5), .completed, "the drag on the posts did not put the keyboard away")
        let kept = (box.value as? String) ?? ""
        XCTAssertTrue(kept.contains("Half a thought"), "the words in the box were lost with the keyboard: \"\(kept)\"")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-drag-keeps-draft"
        shot.lifetime = .keepAlways; add(shot)

        box.tap()
        XCTAssertTrue(keyboard.waitForExistence(timeout: 5), "the box did not bring the keyboard back")
        box.typeText("more")
        let after = (box.value as? String) ?? ""
        XCTAssertTrue(after.contains("Half a thought") && after.contains("more"), "the box lost its words or took no typing: \"\(after)\"")
    }

    private static func frame(_ el: XCUIElement) -> CGRect? {
        guard let f = try? el.snapshot().frame, !f.isNull, !f.isInfinite, f.height > 1 else { return nil }
        return f
    }

    /// The first move past `bounce` sets the direction; a later move against it by more than `bounce` is a jump.
    private static func jump(_ tops: [CGFloat], _ bounce: CGFloat) -> String {
        var dir: CGFloat = 0, peak = tops.first ?? 0
        for y in tops.dropFirst() {
            if dir == 0 { if abs(y - peak) > bounce { dir = y < peak ? -1 : 1; peak = y }; continue }
            if (y - peak) * dir > 0 { peak = y } else if abs(y - peak) > bounce { return "moved \(y - peak) back after \(peak)" }
        }
        return ""
    }

    // kosmos#9644 slice 2: the room a page at a time (KOSMOS_SAMPLE_ROOM_PAGED: posts 101 to 150 first, then 51 to 100, then 1
    // to 50). Swiped up to the top of the first page: the earlier page lands above the reader, who stays where they were (the
    // post they were reading is still on screen once it has landed, and 2 s later), and swiping on reaches the room's first post.
    func testRoomOnTheNewListReadsEarlierPagesInPlace() throws {
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let (app, list, box) = try Self.open(self, paged: true)
        XCTAssertTrue(Self.onScreenWithin(10, Self.post(list, 150), list, box).0, "the room did not open on its newest post")
        // Before any swipe only the newest page is there: the check below is about a page that arrives, not one held all along.
        XCTAssertFalse(Self.post(list, 100).exists, "post 100 is in the room before any earlier page was asked for")
        let firstOfPage = Self.post(list, 101)
        var swipes = 0
        /* Held drags of a third of the list, so post 101 cannot be flown past. Fast flicks (run 47555199800, 12-05) and then
           slow swipes (run 48356467006, 12-09) both did: the slow ones still carried about 7 rows (more than the list shows)
           and the second try's recording shows 101 passing between two looks, on to post 1. A held drag stops where it ends. */
        while !Self.read(firstOfPage, list, box).0 && swipes < 60 { Self.nudge(list, by: 0.33); swipes += 1 }
        XCTAssertTrue(Self.onScreenWithin(3, firstOfPage, list, box).0, "\(swipes) short drags did not reach the first page's oldest post")
        /* Post 101 is read the moment it clears the top edge, so a page landing in place puts post 100 just above the list,
           where it is not drawn (run 48356467006's first try: about 1,160 pt of rows above 101 and no post 100 in the tree).
           So post 100 is looked for, and after 3 s one short drag brings the row above 101 into view, keeping 101 on screen.
           That drag cannot be what asks for the page: ChatList tells the room "at the top" only when that changes, and a drag
           at the very top stretches and springs back without leaving it. It can change it only if rows were already above
           101, that is, if the page had landed. */
        let earlier = Self.post(list, 100)
        var arrived = earlier.waitForExistence(timeout: 3)
        if !arrived { Self.nudge(list, by: 0.2); arrived = earlier.waitForExistence(timeout: 7) }
        XCTAssertTrue(arrived, "the earlier page (posts 51 to 100) never arrived")
        let kept = Self.onScreenWithin(3, firstOfPage, list, box)
        XCTAssertTrue(kept.0, "once the earlier page landed, the post being read left the screen: \(kept.1)")
        Thread.sleep(forTimeInterval: 2)
        let still = Self.onScreenWithin(2, firstOfPage, list, box)
        XCTAssertTrue(still.0, "2 s after the earlier page landed, the post being read is not on screen: \(still.1)")
        let first = Self.post(list, 1)
        swipes = 0
        while !first.exists && swipes < 30 { list.swipeDown(velocity: .fast); swipes += 1; Thread.sleep(forTimeInterval: 0.3) }
        XCTAssertTrue(first.waitForExistence(timeout: 10), "\(swipes) more swipes did not reach the room's first post")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-list-earlier-pages"; shot.lifetime = .keepAlways; add(shot)
    }

    // kosmos#9644 slice 2: in the paged room the newest post answers post 101, the first page's oldest. Its "the message this
    // answers" jump takes the reader there: post 101 on screen, and still 2 s later (no late move back to the newest).
    func testRoomOnTheNewListJumpsToTheMessageAReplyAnswers() throws {
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let (app, list, box) = try Self.open(self, paged: true)
        XCTAssertTrue(Self.onScreenWithin(10, Self.post(list, 150), list, box).0, "the room did not open on its newest post")
        let target = Self.post(list, 101)
        XCTAssertFalse(Self.read(target, list, box).0, "post 101 is already on screen, so a jump to it would prove nothing")
        let jump = list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'the message this answers. Go to it'")).firstMatch
        XCTAssertTrue(jump.waitForExistence(timeout: 10), "the newest post shows no jump to the message it answers")
        jump.tap()
        let there = Self.onScreenWithin(5, target, list, box)
        XCTAssertTrue(there.0, "the jump did not bring post 101 on screen: \(there.1)")
        Thread.sleep(forTimeInterval: 2)
        let stays = Self.onScreenWithin(2, target, list, box)
        XCTAssertTrue(stays.0, "2 s after the jump, post 101 is not on screen: \(stays.1)")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-list-reply-jump"; shot.lifetime = .keepAlways; add(shot)
    }

    // kosmos#9644 slice 2: the room with an archive (KOSMOS_SAMPLE_ARCHIVE). Swiped up to the boundary row, View archive, then
    // Back to the room: the reader is at the boundary row they left from (on screen, and still 2 s later), not at the newest
    // post. Control: KOSMOS_SAMPLE_NOARCHIVEBACK=1 (back at the newest, as before) must fail it.
    func testRoomOnTheNewListComesBackFromTheArchiveToTheBoundary() throws {
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let (app, list, box) = try Self.open(self, archive: true)
        XCTAssertTrue(Self.onScreenWithin(10, Self.post(list, 150), list, box).0, "the room did not open on its newest post")
        let boundary = list.staticTexts["Older messages are archived."]
        var swipes = 0
        while !Self.read(boundary, list, box).0 && swipes < 30 { list.swipeDown(velocity: .fast); swipes += 1; Thread.sleep(forTimeInterval: 0.3) }
        XCTAssertTrue(Self.onScreenWithin(3, boundary, list, box).0, "\(swipes) swipes did not reach the boundary row")
        let view = app.buttons["View archive"]
        XCTAssertTrue(view.waitForExistence(timeout: 5), "the boundary row has no View archive")
        view.tap()
        // Two buttons say it (the archive's header and the bar in place of the box); both run backToRoom, so the hittable one.
        let backs = app.buttons.matching(NSPredicate(format: "label == 'Back to the room'"))
        XCTAssertTrue(backs.firstMatch.waitForExistence(timeout: 10), "the archive did not open")
        guard let back = backs.allElementsBoundByIndex.first(where: { $0.isHittable }) else { return XCTFail("no Back to the room on screen") }
        // The archive is the old list: the UIKit list is gone while it shows, so coming back is a new list (the case under test).
        XCTAssertTrue(app.collectionViews["room-list-uikit"].waitForNonExistence(timeout: 5), "the UIKit list stayed up under the archive")
        back.tap()
        let list2 = app.collectionViews["room-list-uikit"]
        XCTAssertTrue(list2.waitForExistence(timeout: 10), "back from the archive, the room is not on the UIKit list")
        let boundary2 = list2.staticTexts["Older messages are archived."]
        let there = Self.onScreenWithin(5, boundary2, list2, box)
        XCTAssertTrue(there.0, "back from the archive, the boundary row is not on screen: \(there.1)")
        Thread.sleep(forTimeInterval: 2)
        let stays = Self.onScreenWithin(2, boundary2, list2, box)
        XCTAssertTrue(stays.0, "2 s after coming back, the boundary row is not on screen: \(stays.1)")
        XCTAssertFalse(Self.read(Self.post(list2, 150), list2, box).0, "back from the archive the newest post is on screen too, so the room is short enough to prove nothing")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-list-archive-back"; shot.lifetime = .keepAlways; add(shot)
    }

    // kosmos#9644 slice 2: the room's search on the new list, read from higher up so each move can be seen.
    // 1. Swiped up (the newest post off screen), a search that keeps every post ("of 150.") opens at the newest match, still
    //    on "room-list-uikit" (before this slice a search swapped in the old list). Control: KOSMOS_SAMPLE_NOSEARCHNEWEST=1.
    // 2. Swiped up in the results, Cancel is back at the newest post. Control: KOSMOS_SAMPLE_NOSEARCHBACK=1.
    // 3. A search for one post shows it alone; more letters that match nothing show the no-match line with the words typed.
    func testRoomOnTheNewListSearchesOnTheSameList() throws {
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let (app, list, box) = try Self.open(self)
        let newest = Self.post(list, 150)
        XCTAssertTrue(Self.onScreenWithin(10, newest, list, box).0, "the room did not open on its newest post")
        for _ in 0..<4 { list.swipeDown(velocity: .fast) }
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertFalse(Self.read(newest, list, box).0, "the swipes did not take the reader away from the newest post")
        let magnifier = app.buttons.matching(NSPredicate(format: "label == 'Search this conversation'")).firstMatch
        XCTAssertTrue(magnifier.waitForExistence(timeout: 5), "no search button")
        magnifier.tap()
        let field = app.textFields.matching(NSPredicate(format: "label == 'Search this conversation'")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the search field did not open")
        field.typeText("of 150.")
        XCTAssertTrue(app.collectionViews["room-list-uikit"].exists, "the search swapped the UIKit list for the old one")
        let opened = Self.onScreenWithin(5, newest, list, box)
        XCTAssertTrue(opened.0, "a search started from higher up did not open at the newest match: \(opened.1)")
        for _ in 0..<4 { list.swipeDown(velocity: .fast) }
        Thread.sleep(forTimeInterval: 1.5)
        XCTAssertFalse(Self.read(newest, list, box).0, "the swipes did not take the reader away from the newest match")
        app.buttons["Cancel"].tap()
        let back = Self.onScreenWithin(5, newest, list, box)
        XCTAssertTrue(back.0, "after Cancel the newest post is not on screen: \(back.1)")
        Thread.sleep(forTimeInterval: 2)
        let stays = Self.onScreenWithin(2, newest, list, box)
        XCTAssertTrue(stays.0, "2 s after Cancel the newest post is not on screen: \(stays.1)")
        magnifier.tap()
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the search field did not open again")
        field.typeText("Post 7 of")
        let seven = Self.post(list, 7)
        XCTAssertTrue(Self.onScreenWithin(5, seven, list, box).0, "the search did not show post 7")
        // Its neighbours would sit beside it on screen if the filter failed (cells off screen are not in the tree, so only
        // these two can fail; review 3).
        for n in [6, 8] { XCTAssertFalse(Self.post(list, n).exists, "post \(n) is still in the room under a search for post 7") }
        field.typeText("zzz")
        let none = list.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Nothing here matches \"Post 7 ofzzz\"'")).firstMatch
        XCTAssertTrue(none.waitForExistence(timeout: 5), "no no-match line naming the words typed")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-list-search-none"; shot.lifetime = .keepAlways; add(shot)
    }

    // `long` is the sample room's length; `newList` false opens the old list (the short-room check's control), whose list is
    // then the window, so positions are still read against a real band.
    private static func open(_ test: XCTestCase, long: String = "150", newList: Bool = true,
                             extra: [String: String] = [:], paged: Bool = false, archive: Bool = false) throws -> (XCUIApplication, XCUIElement, XCUIElement) {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_ROOM_LONG": long, "KOSMOS_SAMPLE_ROOMLIST": newList ? "1" : "0",
                                 "KOSMOS_SAMPLE_ROOM_KEEPPOST": "1"]   // the sample room otherwise drops a post at once
        app.launchEnvironment.merge(extra) { _, new in new }
        if paged { app.launchEnvironment["KOSMOS_SAMPLE_ROOM_PAGED"] = "1" }
        if archive { app.launchEnvironment["KOSMOS_SAMPLE_ARCHIVE"] = "1" }
        // The control arm, passed through from the runner's environment (TEST_RUNNER_ prefix stripped by xcodebuild).
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOARCHIVEBACK"] == "1" { app.launchEnvironment["KOSMOS_SAMPLE_NOARCHIVEBACK"] = "1" }
        for k in ["KOSMOS_SAMPLE_NOSEARCHNEWEST", "KOSMOS_SAMPLE_NOSEARCHBACK"] where ProcessInfo.processInfo.environment[k] == "1" { app.launchEnvironment[k] = "1" }
        UIKitListArm.set(app)
        app.launch()
        let list = newList ? app.collectionViews["room-list-uikit"] : app.windows.firstMatch
        XCTAssertTrue(list.waitForExistence(timeout: 30), newList ? "the room was not drawn by the UIKit list" : "no window")
        if !newList {
            XCTAssertFalse(app.collectionViews["room-list-uikit"].waitForExistence(timeout: 3), "the control opened the new list")
        }
        // By its label: the placeholder goes once the box holds words (ComposerSendUITests).
        let box = app.textFields.matching(NSPredicate(format: "label == 'Post to everyone on this project'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 10), "no message box")
        return (app, list, box)
    }

    /// Toward older posts by `fraction` of the list's height, held at the end so it carries no further (no fling).
    private static func nudge(_ list: XCUIElement, by fraction: CGFloat) {
        list.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
            .press(forDuration: 0.05, thenDragTo: list.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3 + fraction)),
                   withVelocity: .slow, thenHoldForDuration: 0.3)
    }

    private static func post(_ list: XCUIElement, _ n: Int, of total: Int = 150) -> XCUIElement {
        // Not a reply's quote of the post (slice 2: the paged room's newest post quotes post 101), which reads its words too.
        list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Post \(n) of \(total).' AND NOT (label CONTAINS 'the message this answers')")).firstMatch
    }

    /// On screen by position (TenSendsUITests' reading): a real, non-empty frame inside the list's visible band and above the
    /// box. A reading that gives no frame is taken again until `seconds` pass; a blank fails both halves.
    private static func onScreenWithin(_ seconds: TimeInterval, _ el: XCUIElement, _ list: XCUIElement, _ box: XCUIElement) -> (Bool, String) {
        let deadline = Date().addingTimeInterval(seconds)
        var last = read(el, list, box)
        while !last.0 && Date() < deadline {
            Thread.sleep(forTimeInterval: 0.25)
            last = read(el, list, box)
        }
        return last
    }

    private static func read(_ el: XCUIElement, _ list: XCUIElement, _ box: XCUIElement) -> (Bool, String) {
        let f: CGRect
        do { f = try el.snapshot().frame } catch { return (false, "no reading: \(error.localizedDescription)") }
        let band = list.frame
        let drawn = !f.isNull && !f.isInfinite && f.width > 1 && f.height > 1
        let bottom = min(band.maxY, box.frame.minY)
        let ok = drawn && f.minY >= band.minY - 1 && f.maxY <= bottom + 1
        return (ok, "\(f), visible band \(band.minY) to \(bottom)")
    }
}
