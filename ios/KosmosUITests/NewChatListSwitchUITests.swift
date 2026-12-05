import XCTest

// kosmos#8221 slice 5: Settings' "New chat list" switch. Off, a chat opens on the lazy list; on, the next chat opened is drawn
// by the UIKit list (ChatList's collection view, "chat-list-uikit"). This check deliberately does NOT call UIKitListArm.set:
// KOSMOS_SAMPLE_UIKITLIST, when set, wins over the switch, so the switch is only what decides here. It puts the switch back
// to its default, ON since build 79 (kosmos#7420), in its teardown, which runs whether or not the check passed. A sample run
// reads the switch only with KOSMOS_SAMPLE_UIKITLIST_SWITCH=1, which only this class sets.
final class NewChatListSwitchUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    // A fresh launch straight onto the Chat section (KOSMOS_SAMPLE_SCROLL=chat), and the switch put back on (the default) if it is off.
    override func tearDown() {
        // A test that failed midway left continueAfterFailure false; the reset must still run to the end.
        continueAfterFailure = true
        let app = XCUIApplication()
        defer { app.terminate(); super.tearDown() }
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "chat"]
        app.launch()
        let sw = app.switches["settings-new-chat-list"]
        _ = sw.waitForExistence(timeout: 20)
        for _ in 0..<6 where !(sw.exists && sw.isHittable) { app.swipeUp() }
        if sw.exists, sw.isHittable, sw.value as? String == "0" {
            sw.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        }
        let on = expectation(for: NSPredicate(format: "value == %@", "1"), evaluatedWith: sw)
        XCTAssertTrue(sw.exists && XCTWaiter().wait(for: [on], timeout: 5) == .completed, "teardown could not put the New chat list switch back on")
        // kosmos#9644 slice 2: the room's switch, the row below, back on too.
        let room = app.switches["settings-new-room-list"]
        for _ in 0..<3 where !(room.exists && room.isHittable) { app.swipeUp() }
        if room.exists, room.isHittable, room.value as? String == "0" {
            room.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        }
        let roomOn = expectation(for: NSPredicate(format: "value == %@", "1"), evaluatedWith: room)
        XCTAssertTrue(room.exists && XCTWaiter().wait(for: [roomOn], timeout: 5) == .completed, "teardown could not put the New room list switch back on")
    }

    private func openDana(_ app: XCUIApplication, _ when: String) {
        // Measured 11-08: after the swipes up to the switch, iOS 26 collapses the tab bar to the selected tab alone ("Settings",
        // value Collapsed), so Agents is not in it. Swiping back down brings the full bar back.
        let agents = app.tabBars.buttons["Agents"]
        for _ in 0..<6 where !agents.exists { app.swipeDown() }
        XCTAssertTrue(agents.waitForExistence(timeout: 5), "no Agents tab, \(when)")
        agents.tap()
        let row = app.staticTexts["Dana"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20), "no Dana row on Agents, \(when)")
        row.tap()
        let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 20), "Dana's chat did not open, \(when)")
    }

    /// The lazy list drew the chat: a message bubble inside a scroll view (the UIKit list is a collection view, so its bubbles
    /// are never under a scroll-view element), and no UIKit list on screen.
    private func assertLazyDrew(_ app: XCUIApplication, _ when: String) {
        let lazyRow = app.scrollViews.buttons.matching(NSPredicate(format: "label CONTAINS %@", ": ")).firstMatch
        XCTAssertTrue(lazyRow.waitForExistence(timeout: 10), "no message drawn by the lazy list, \(when)")
        XCTAssertFalse(app.collectionViews["chat-list-uikit"].exists, "the UIKit list drew the chat, \(when)")
    }

    private func closeChat(_ app: XCUIApplication) {
        let back = app.navigationBars.buttons.element(boundBy: 0)
        XCTAssertTrue(back.waitForExistence(timeout: 5), "no way back out of the chat")
        back.tap()
    }

    private func toggle(_ app: XCUIApplication, _ id: String = "settings-new-chat-list") -> XCUIElement {
        app.tabBars.buttons["Settings"].tap()
        let sw = app.switches[id]
        // Settings draws first: swiping before the switch exists would spend every swipe on a list still loading. Its top
        // line is the anchor (the lower sections are not in the tree until scrolled to).
        let top = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Your name and picture come from")).firstMatch
        XCTAssertTrue(top.waitForExistence(timeout: 10) || sw.exists, "Settings did not draw")
        for _ in 0..<6 where !(sw.exists && sw.isHittable) { app.swipeUp() }
        XCTAssertTrue(sw.waitForExistence(timeout: 10) && sw.isHittable, "no \(id) switch in Settings")
        return sw
    }

    private func set(_ sw: XCUIElement, on: Bool) {
        // The knob is at the row's trailing end; a tap on the row's middle lands on the label and may not flip it.
        if (sw.value as? String == "1") != on { sw.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap() }
        let turned = expectation(for: NSPredicate(format: "value == %@", on ? "1" : "0"), evaluatedWith: sw)
        XCTAssertEqual(XCTWaiter().wait(for: [turned], timeout: 5), .completed, "the switch did not turn \(on ? "on" : "off")")
    }

    // kosmos#7420 (build 79): a phone that never touched the switch. KOSMOS_SAMPLE_UIKITLIST_UNSET=1 forgets the key at launch;
    // the switch then shows on without being touched, and a chat opens on the UIKit list. Before build 79 both read off.
    // It sets no KOSMOS_SAMPLE_UIKITLIST, which would win over the switch; so it means something only in a run that sets none,
    // which is ui-sample.sh's lazy arm, where this class runs.
    // Review 3: the switch is first stored OFF, so a reused simulator's stored on cannot pass this; only the launch that forgets
    // the key (the unset) can bring it back to on.
    func testANeverTouchedSwitchIsOnAndTheChatOpensOnTheNewList() {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_UIKITLIST_SWITCH": "1"]
        app.launch()
        set(toggle(app), on: false)
        app.terminate()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_UIKITLIST_SWITCH": "1", "KOSMOS_SAMPLE_UIKITLIST_UNSET": "1"]
        app.launch()
        let sw = toggle(app)
        XCTAssertEqual(sw.value as? String, "1", "a switch never touched does not show on")
        openDana(app, "switch never touched")
        XCTAssertTrue(app.collectionViews["chat-list-uikit"].waitForExistence(timeout: 10), "a switch never touched and the chat was not drawn by the UIKit list")
    }

    func testTheSwitchChoosesTheListForTheNextChat() {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_UIKITLIST_SWITCH": "1"]
        app.launch()
        let uikit = app.collectionViews["chat-list-uikit"]

        // Off (a person's choice since build 79 made on the default): the lazy list.
        set(toggle(app), on: false)
        openDana(app, "switch off")
        assertLazyDrew(app, "switch off")
        closeChat(app)

        // On: the next chat opened is the UIKit list.
        set(toggle(app), on: true)
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "settings-new-chat-list-on"; shot.lifetime = .keepAlways; add(shot)
        openDana(app, "switch on")
        XCTAssertTrue(uikit.waitForExistence(timeout: 10), "the switch is on and the chat was not drawn by the UIKit list")
        closeChat(app)

        // Off once more, then back to the default (on) for whatever runs next on this simulator: each choice holds for the next chat.
        set(toggle(app), on: false)
        openDana(app, "switch off again")
        assertLazyDrew(app, "switch off again")
        closeChat(app)
        set(toggle(app), on: true)
        openDana(app, "switch back on")
        XCTAssertTrue(uikit.waitForExistence(timeout: 10), "back on (the default) and the chat was not drawn by the UIKit list")
    }

    // kosmos#9644 slice 2: Settings' "New room list" switch reaches the room. Each arm is its own launch, straight into the long
    // Spring catalogue room, so the switch is read where a person's phone reads it: when the room opens. It sets no
    // KOSMOS_SAMPLE_ROOMLIST, which would win over the switch; KOSMOS_SAMPLE_ROOMLIST_SWITCH=1 lets this sample run read it.
    private func openRoom(_ on: Bool) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_ROOMLIST_SWITCH": "1", "KOSMOS_SAMPLE_UIKITLIST_SWITCH": "1"]
        app.launch()
        set(toggle(app, "settings-new-room-list"), on: on)
        app.terminate()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_ROOMLIST_SWITCH": "1", "KOSMOS_SAMPLE_TAB": "projects",
                                 "KOSMOS_SAMPLE_PROJECT": "springcatalogue", "KOSMOS_SAMPLE_ROOM_LONG": "150"]
        app.launch()
        let box = app.textFields.matching(NSPredicate(format: "label == 'Post to everyone on this project'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 30), "the room did not open, switch \(on ? "on" : "off")")
        return app
    }

    func testTheRoomSwitchChoosesTheListForTheNextRoom() {
        // Off: the old list, a scroll view holding the room's posts, and no UIKit list.
        var app = openRoom(false)
        let oldPost = app.scrollViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'of 150.'")).firstMatch
        XCTAssertTrue(oldPost.waitForExistence(timeout: 20), "switch off and no post drawn by the old room list")
        XCTAssertFalse(app.collectionViews["room-list-uikit"].exists, "switch off and the room was drawn by the UIKit list")
        app.terminate()
        // On (the default, left so for whatever runs next): the UIKit list.
        app = openRoom(true)
        XCTAssertTrue(app.collectionViews["room-list-uikit"].waitForExistence(timeout: 20), "switch on and the room was not drawn by the UIKit list")
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "room-new-list-switch-on"; shot.lifetime = .keepAlways; add(shot)
    }
}
