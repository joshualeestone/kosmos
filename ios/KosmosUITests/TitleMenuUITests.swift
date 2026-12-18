import XCTest

// kosmos#10800 (Josh 12-11 07:59, option 2 of the drawing): the agent chat's bar has the name only (a gold star before it
// when starred) and one "..." menu: Star or Unstar, Mute or Unmute notifications (kosmos#11485), Talk (kosmos#11644), Search this chat, Profile and AI settings. The project room's bar has
// the same menu with Search this room and Project info. A state the title no longer says is a line in the chat.
// Screenshots, closed and open, are the design shots (the simulator's appearance, light or dark, is set before the run).
final class TitleMenuUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func launch(_ env: [String: String]) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1"].merging(env) { $1 }
        app.launch()
        return app
    }
    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = "10800 " + name; s.lifetime = .keepAlways; add(s)
    }
    // A bar item's size: 44 points wide and tall, except that iOS 26 draws every navigation-bar item 36 points tall (CI's
    // first run measured 36.0 for the "..." button, run 150555013116), so there the height asked for is 36. iOS 26 also takes
    // a tap only inside those 36 points: taps 19 points above (the status bar's strip) and below the centre both opened
    // nothing (CI jobs 150633286332 and 150683297922). That is the system's glass bar button, not ours to widen.
    private func barTarget(_ e: XCUIElement, _ what: String) {
        XCTAssertGreaterThanOrEqual(e.frame.width, 44, "\(what) is narrower than 44 points")
        let tall: CGFloat
        if #available(iOS 26.0, *) { tall = 36 } else { tall = 44 }
        XCTAssertGreaterThanOrEqual(e.frame.height, tall, "\(what) is shorter than \(Int(tall)) points")
    }

    // Opens the chat's "..." menu with a plain tap (see barTarget for why no wider tap is asked for on iOS 26).
    private func openMore(_ more: XCUIElement) {
        more.tap()
    }

    func testTheChatBarIsTheNameAndOneMenu() throws {
        let app = launch(["KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_STARS": "dana"])
        let more = BarMenu.chatMore(app), title = app.buttons["chat-title"]
        XCTAssertTrue(more.waitForExistence(timeout: 30), "the sample chat did not open with a \"...\" button")
        XCTAssertTrue(title.waitForExistence(timeout: 5), "no title")
        barTarget(more, "the \"...\" button")
        barTarget(title, "the title")
        // The name only on screen; VoiceOver hears the status, and the star, with it.
        XCTAssertEqual(title.label, "Dana")
        let heard = NSPredicate(format: "value == %@", "Starred, Working")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: heard, object: title)], timeout: 10), .completed,
                       "the title's value is \(String(describing: title.value)), not the star and the status")
        XCTAssertFalse(app.buttons["Search this conversation"].exists, "a search button is still in the bar")
        XCTAssertEqual(more.label, "More for Dana")
        shot(app, "chat closed")
        openMore(more)
        for item in ["Unstar", "Mute notifications", "Talk", "Search this chat", "Profile and AI settings"] {   // kosmos#11644, kosmos#11485
            XCTAssertTrue(app.buttons[item].waitForExistence(timeout: 5), "the menu has no \(item)")
        }
        shot(app, "chat open")
        // (Its save is BoardClient.toggleStar, unchanged; the sample has no computer, so a press here saves nothing.)
        BarMenu.tapItem(app.buttons["Search this chat"].firstMatch, named: "Search this chat")
        XCTAssertTrue(app.textFields["Search this conversation"].firstMatch.waitForExistence(timeout: 5), "Search this chat opened no field")
    }
    // kosmos#11485: a muted agent's menu offers Unmute, and the Agents list shows its bell-slash (said as "notifications
    // muted"); another agent's row does not. KOSMOS_SAMPLE_MUTED mutes sample agents (the sample has no computer, so a
    // press saves nothing). Screenshots, menu open and the list, are the design shots.
    func testAMutedAgentSaysSoInTheMenuAndTheList() throws {
        let app = launch(["KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_MUTED": "dana"])
        let more = BarMenu.chatMore(app)
        XCTAssertTrue(more.waitForExistence(timeout: 30), "the sample chat did not open")
        openMore(more)
        XCTAssertTrue(app.buttons["Unmute notifications"].waitForExistence(timeout: 5), "a muted agent's menu has no Unmute notifications")
        XCTAssertFalse(app.buttons["Mute notifications"].exists, "a muted agent's menu still offers Mute")
        shot(app, "11485 muted menu")
        app.buttons["Search this chat"].tap()   // closes the menu
        let back = app.navigationBars.buttons.matching(NSPredicate(format: "identifier == 'BackButton' OR label == 'Back'")).firstMatch
        XCTAssertTrue(back.waitForExistence(timeout: 5), "no Back button")
        back.tap()
        let list = app.collectionViews.matching(identifier: "agents-list").firstMatch
        let dana = list.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Dana")).firstMatch
        let cleo = list.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Cleo")).firstMatch
        XCTAssertTrue(dana.waitForExistence(timeout: 10), "Dana's row is not showing")
        XCTAssertTrue(dana.label.contains("notifications muted"), "Dana's row does not say it is muted: \(dana.label)")
        XCTAssertTrue(cleo.waitForExistence(timeout: 5) && !cleo.label.contains("notifications muted"), "CONTROL: an unmuted agent's row says muted: \(cleo.label)")
        shot(app, "11485 muted list")
    }
    // Before this computer's stars are known there is no star item (and the menu still has the other two).
    func testNoStarItemUntilTheStarsAreKnown() throws {
        let app = launch(["KOSMOS_SAMPLE_OPEN": "dana"])
        let more = BarMenu.chatMore(app)
        XCTAssertTrue(more.waitForExistence(timeout: 30), "the sample chat did not open")
        more.tap()
        XCTAssertTrue(app.buttons["Search this chat"].waitForExistence(timeout: 5), "CONTROL: the menu did not open")
        XCTAssertFalse(app.buttons["Star"].exists || app.buttons["Unstar"].exists, "a star item before the stars are known")
    }

    // A state the title no longer says is a line in the chat; a working agent's is not (it has its own line).
    func testANotRunningAgentSaysSoInTheChat() throws {
        let app = launch(["KOSMOS_SAMPLE_OPEN": "gus"])   // review 1: Gus has a sample conversation for this
        XCTAssertTrue(BarMenu.chatMore(app).waitForExistence(timeout: 30), "the sample chat did not open")
        XCTAssertTrue(app.staticTexts["Status: Not running"].waitForExistence(timeout: 10), "a stopped agent's chat does not say it is not running")
        shot(app, "not running")
    }
    func testAWorkingAgentHasNoStatusLine() throws {
        let app = launch(["KOSMOS_SAMPLE_OPEN": "dana"])
        XCTAssertTrue(BarMenu.chatMore(app).waitForExistence(timeout: 30), "the sample chat did not open")
        // Review 3: the banner is drawn once the conversation is read, so the absence counts only after a message shows.
        let message = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Pages 1 to 8'")).firstMatch
        XCTAssertTrue(message.waitForExistence(timeout: 20), "CONTROL: Dana's conversation did not load")
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Status: '")).firstMatch.exists, "a working agent has a status line")
    }

    func testTheRoomBarIsOneMenu() throws {
        let app = launch(["KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"])
        let more = BarMenu.roomMore(app)
        XCTAssertTrue(more.waitForExistence(timeout: 30), "the sample room did not open with a \"...\" button")
        barTarget(more, "the room's \"...\" button")
        XCTAssertTrue(app.descendants(matching: .any)["room-title"].exists, "the room's title is gone")
        shot(app, "room closed")
        more.tap()
        XCTAssertTrue(app.buttons["Search this room"].waitForExistence(timeout: 5) && app.buttons["Project info"].exists, "the room's menu is not search and Project info")
        shot(app, "room open")
        BarMenu.tapItem(app.buttons["Project info"].firstMatch, named: "Project info")
        XCTAssertTrue(app.staticTexts["What it is for"].waitForExistence(timeout: 10), "Project info did not open the project's page")
    }

}
