import XCTest

// kosmos#9644 slice 1 (Josh 12-04 18:45 to 19:18, a project room on his phone: "every time I type something, everything goes
// blank and it says Loading the conversation"): a project room on the chat's UIKit list, chosen here by
// KOSMOS_SAMPLE_ROOMLIST=1 (a Release build keeps rooms on the old list until slice 2 turns this one on). The Spring catalogue room made long (150 posts). Each check first asserts the room really is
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

    private static func open(_ test: XCTestCase) throws -> (XCUIApplication, XCUIElement, XCUIElement) {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_ROOM_LONG": "150", "KOSMOS_SAMPLE_ROOMLIST": "1",
                                 "KOSMOS_SAMPLE_ROOM_KEEPPOST": "1"]   // the sample room otherwise drops a post at once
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
        list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Post \(n) of 150.'")).firstMatch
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
