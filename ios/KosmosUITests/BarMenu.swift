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
        tapItem(entry, named: item, file: file, line: line)
    }
    // kosmos#11541: on a hosted simulator a tap on an open menu's item is sometimes ignored, and the menu stays open with
    // its action never run (both iterations of one run, then a clean re-run). When the menu is still open (the item still
    // there) 3 s after the tap, the item is tapped once more, and the line below says so in the log. A menu still open
    // after that fails here, naming the item, rather than as a missing screen later. Each item's label is found only in
    // its menu, and each action can safely run twice.
    static func tapItem(_ entry: XCUIElement, named item: String, file: StaticString = #filePath, line: UInt = #line) {
        entry.tap()
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: entry)
        guard XCTWaiter.wait(for: [gone], timeout: 3) != .completed, entry.exists else { return }
        print("kosmos#11541: the menu ignored a tap on \(item); tapped it again")
        entry.tap()
        let goneNow = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: entry)
        XCTAssertEqual(XCTWaiter.wait(for: [goneNow], timeout: 3), .completed,
                       "the menu stayed open after two taps on \(item)", file: file, line: line)
    }
    static func openProjectInfo(_ app: XCUIApplication, timeout: TimeInterval = 10, file: StaticString = #filePath, line: UInt = #line) {
        choose(app, more: roomMore(app), item: "Project info", timeout: timeout, file: file, line: line)
    }
}
