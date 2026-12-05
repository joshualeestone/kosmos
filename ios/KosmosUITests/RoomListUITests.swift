import XCTest

// kosmos#9644 slice 1 (Josh 12-04 18:45 to 19:18, a project room on his phone: "every time I type something, everything goes
// blank and it says Loading the conversation"): a project room on the chat's UIKit list (ChatList, KOSMOS_SAMPLE_ROOMLIST=1),
// the default from this slice. The Spring catalogue room made long (150 posts). Each check first asserts the room really is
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
        while !Self.read(firstOfPage, list, box).0 && swipes < 12 { list.swipeDown(velocity: .fast); swipes += 1 }
        XCTAssertTrue(Self.onScreenWithin(3, firstOfPage, list, box).0, "\(swipes) swipes did not reach the first page's oldest post")
        let earlier = Self.post(list, 100)
        XCTAssertTrue(earlier.waitForExistence(timeout: 10), "the earlier page (posts 51 to 100) never arrived")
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
        let opened = Self.onScreenWithin(5, newest, list, box)
        XCTAssertTrue(opened.0, "a search started from higher up did not open at the newest match: \(opened.1)")
        XCTAssertTrue(app.collectionViews["room-list-uikit"].exists, "the search swapped the UIKit list for the old one")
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
        XCTAssertFalse(newest.exists, "post 150 is still in the room under a search for post 7")
        // Review 2: the posts around it are gone too, not merely 150 undrawn (one label can sit on several elements, so no count).
        for n in [6, 8, 17, 70, 149] { XCTAssertFalse(Self.post(list, n).exists, "post \(n) is still in the room under a search for post 7") }
        field.typeText("zzz")
        let none = list.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Nothing here matches \"Post 7 ofzzz\"'")).firstMatch
        XCTAssertTrue(none.waitForExistence(timeout: 5), "no no-match line naming the words typed")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-list-search-none"; shot.lifetime = .keepAlways; add(shot)
    }

    private static func open(_ test: XCTestCase, paged: Bool = false, archive: Bool = false) throws -> (XCUIApplication, XCUIElement, XCUIElement) {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_ROOM_LONG": "150", "KOSMOS_SAMPLE_ROOMLIST": "1",
                                 "KOSMOS_SAMPLE_ROOM_KEEPPOST": "1"]   // the sample room otherwise drops a post at once
        if paged { app.launchEnvironment["KOSMOS_SAMPLE_ROOM_PAGED"] = "1" }
        if archive { app.launchEnvironment["KOSMOS_SAMPLE_ARCHIVE"] = "1" }
        // The control arm, passed through from the runner's environment (TEST_RUNNER_ prefix stripped by xcodebuild).
        if ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_NOARCHIVEBACK"] == "1" { app.launchEnvironment["KOSMOS_SAMPLE_NOARCHIVEBACK"] = "1" }
        for k in ["KOSMOS_SAMPLE_NOSEARCHNEWEST", "KOSMOS_SAMPLE_NOSEARCHBACK"] where ProcessInfo.processInfo.environment[k] == "1" { app.launchEnvironment[k] = "1" }
        UIKitListArm.set(app)
        app.launch()
        let list = app.collectionViews["room-list-uikit"]
        XCTAssertTrue(list.waitForExistence(timeout: 30), "the room was not drawn by the UIKit list")
        // By its label: the placeholder goes once the box holds words (ComposerSendUITests).
        let box = app.textFields.matching(NSPredicate(format: "label == 'Post to everyone on this project'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 10), "no message box")
        return (app, list, box)
    }

    private static func post(_ list: XCUIElement, _ n: Int) -> XCUIElement {
        // Not a reply's quote of the post (slice 2: the paged room's newest post quotes post 101), which reads its words too.
        list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Post \(n) of 150.' AND NOT (label CONTAINS 'the message this answers')")).firstMatch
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
