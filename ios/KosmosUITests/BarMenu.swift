import XCTest

// kosmos#10800 (Josh 12-11): the agent chat's and the project room's bar fold their buttons into one "..." menu
// ("chat-more", "room-more"). A check that used to tap a bar button opens the menu and taps the item in it.
enum BarMenu {
    // The room's "..." button; its existence is how a check knows the room is open (it replaced room-info there).
    static func roomMore(_ app: XCUIApplication) -> XCUIElement { app.buttons["room-more"] }
    static func chatMore(_ app: XCUIApplication) -> XCUIElement { app.buttons["chat-more"] }

    // Opens `more` and taps the item named `item` (its identifier or its label). Fails the check, naming which, when
    // either is missing.
    static func choose(_ app: XCUIApplication, more: XCUIElement, item: String, timeout: TimeInterval = 10,
                       file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(more.waitForExistence(timeout: timeout), "no \"...\" button in the bar", file: file, line: line)
        more.tap()
        let entry = app.buttons[item].firstMatch
        XCTAssertTrue(entry.waitForExistence(timeout: 5), "the \"...\" menu has no \(item)", file: file, line: line)
        entry.tap()
    }
    static func openProjectInfo(_ app: XCUIApplication, timeout: TimeInterval = 10, file: StaticString = #filePath, line: UInt = #line) {
        choose(app, more: roomMore(app), item: "Project info", timeout: timeout, file: file, line: line)
    }
}
