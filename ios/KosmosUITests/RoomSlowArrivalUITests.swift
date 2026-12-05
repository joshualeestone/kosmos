import XCTest

// kosmos#9644: a project room whose posts arrive late, after the room is on screen, with the keyboard already up or not.
// A room that has posts and has drawn none of them now looks for that a second after they arrive and rebuilds its list
// (RoomView.roomBlankLook, at most twice), where it used to wait 10 s for a tap on Try again.
//
// What this does and does not show: it stages ONE ORDER of events (the posts landing after the list is shown, with or
// without the keyboard). It is not known whether that order is what blanked a room on a real phone, and a pass on the
// simulator does not show the phone is fixed. Each check prints whether the list drew by itself or needed the repair.
//
// Sample room (a Debug build), Spring catalogue made 50 posts long (KOSMOS_SAMPLE_ROOM_LONG, a real room's first page).
// KOSMOS_SAMPLE_ROOM_SLOW=<seconds> holds the room's first read that long; KOSMOS_SAMPLE_ROOM_FOCUS=<seconds> puts the
// cursor in the message box that long after the room opens. Both count from the room opening, so 1 and 3 put the
// keyboard up about 2 s before the posts land. Run by ios/tools/ui-sample.sh (the lazy arm), and by hand with
// TEST_RUNNER_KOSMOS_UI_PLUS=1 and -only-testing:KosmosUITests/RoomSlowArrivalUITests.
final class RoomSlowArrivalUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private static let posts = 50

    private func launch(_ more: [String: String]) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_ROOM_LONG": String(Self.posts), "KOSMOS_SAMPLE_TRACE": "1"].merging(more) { _, new in new }
        app.launch()
        return app
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    // The room's message box, by its prompt: the room is on screen once it exists.
    private static func box(_ app: XCUIApplication) -> XCUIElement {
        app.textFields.matching(NSPredicate(format: "placeholderValue == 'Message Spring catalogue'")).firstMatch
    }

    // A drawn post of the sample room, as RoomOpensAtNewestUITests finds one (the lazy list keeps only drawn rows).
    private static func anyPost(_ app: XCUIApplication) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS ' of \(posts).'")).firstMatch
    }

    private static func mark(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    // The posts landed late: one is drawn, the room never says it did not load, and the log says how it came to draw.
    // Not looked at before 6 s after launch (the posts land 3 s after the room opens, the look is 1 s later, a rebuild
    // draws within about 1 s more); then up to 20 s, for a slow runner. A room left blank never draws without a tap, so
    // the long wait still fails on one.
    private func assertDrawn(_ app: XCUIApplication, launched: Date, staged: String, name: String) {
        let left = 6 - Date().timeIntervalSince(launched)
        if left > 0 { Thread.sleep(forTimeInterval: left) }
        let post = Self.anyPost(app)
        let drawn = post.waitForExistence(timeout: 20)
        let after = Int(Date().timeIntervalSince(launched))
        let rebuilt = Self.mark(app, "sample-room-rebuilt").exists
        let failed = Self.mark(app, "blank-failed").exists
        shot(app, name)
        print("UI-NOTE kosmos#9644 \(name): \(staged); a post drawn \(drawn) by \(after) s after launch; \(rebuilt ? "the list was REBUILT (the repair ran)" : "the list drew by itself (no rebuild)"); did-not-load line \(failed)")
        XCTAssertTrue(drawn, "\(name): no post of the \(Self.posts)-post room was drawn \(after) s after launch (list rebuilt: \(rebuilt), did-not-load line: \(failed))")
        XCTAssertFalse(failed, "\(name): the room says the conversation did not load")
    }

    // The order on a far computer: the keyboard is up first, the posts land after.
    func testPostsArrivingAfterTheKeyboardIsUpAreDrawn() throws {
        let launched = Date()
        let app = try launch(["KOSMOS_SAMPLE_ROOM_SLOW": "3", "KOSMOS_SAMPLE_ROOM_FOCUS": "1"])
        XCTAssertTrue(Self.box(app).waitForExistence(timeout: 30), "no message box")
        let keyboard = app.keyboards.firstMatch
        if !keyboard.waitForExistence(timeout: 20) {
            shot(app, "room-slow-no-keyboard")
            XCTFail("no on-screen keyboard 20 s after the room opened (KOSMOS_SAMPLE_ROOM_FOCUS=1); a hardware keyboard, or the box did not take the cursor")
            return
        }
        // Whether the order was really staged: no post yet when the keyboard is first seen. On a slow runner the posts can
        // land before this look; the checks below still hold then, and the note says the order was not shown.
        let early = Self.anyPost(app).exists
        let staged = early ? "ORDER NOT SHOWN: a post was already drawn when the keyboard was first seen" : "keyboard up before any post"
        assertDrawn(app, launched: launched, staged: staged, name: "room-slow-keyboard-first")
        XCTAssertTrue(keyboard.exists, "the keyboard went away while the posts landed")
    }

    // The control for the keyboard's part: the same late posts, nothing tapped.
    func testPostsArrivingLateWithNoKeyboardAreDrawn() throws {
        let launched = Date()
        let app = try launch(["KOSMOS_SAMPLE_ROOM_SLOW": "3"])
        XCTAssertTrue(Self.box(app).waitForExistence(timeout: 30), "no message box")
        let early = Self.anyPost(app).exists
        let staged = early ? "ORDER NOT SHOWN: a post was already drawn when the room was first seen" : "room on screen before any post"
        assertDrawn(app, launched: launched, staged: staged, name: "room-slow-no-keyboard")
        XCTAssertFalse(app.keyboards.firstMatch.exists, "a keyboard is up in the check that has none")
    }

    // The control for the new look: posts that are there when the room opens draw, and nothing is rebuilt.
    func testWithoutSlowArrivalNothingIsRebuilt() throws {
        let app = try launch([:])
        XCTAssertTrue(Self.box(app).waitForExistence(timeout: 30), "no message box")
        let post = Self.anyPost(app)
        XCTAssertTrue(post.waitForExistence(timeout: 15), "no posts of the \(Self.posts)-post room")
        // Past the look (1 s after the posts) and a rebuild's own look after it (1.8 s), so a rebuild would have shown.
        Thread.sleep(forTimeInterval: 4)
        shot(app, "room-not-slow")
        XCTAssertTrue(post.exists, "the post drawn at the open is gone 4 s later")
        XCTAssertFalse(Self.mark(app, "sample-room-rebuilt").exists, "a room that drew its posts was rebuilt")
        XCTAssertFalse(Self.mark(app, "blank-failed").exists, "the room says the conversation did not load")
    }
}
