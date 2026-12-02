import XCTest

/// kosmos#9639 item 3 (the done-when on #9619): what only a screen can show about a table in a chat bubble. Dana's chat with
/// KOSMOS_SAMPLE_TABLE=1 holds a narrow table (two short columns) and, newest, a wide one (eight columns, wider than any
/// phone). A bubble reads as one button, "<who>, <time>: <text>" (ChatBubble's spoken label), so each is found by its
/// opening words; the table inside it is not an element of its own, so a scroll is seen in the bubble's pixels.
final class TableBubbleUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_TABLE": "1"]
        UIKitListArm.set(app)
        app.launch()
        UIKitListArm.assertDrawn(app)
        return app
    }

    private func bubble(_ words: String, in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Dana' AND label CONTAINS %@", words)).firstMatch
    }

    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }

    /// FitWidth gives a table's sideways ScrollView the table's own width, so a narrow table does not stretch its bubble to
    /// the full width a ScrollView takes on its own (#9619 review 2). The wide table is the control: it does fill its bubble.
    func testANarrowTableKeepsItsBubbleNarrow() throws {
        let app = launch()
        let narrow = bubble("Mug prices by size", in: app), wide = bubble("Here is the full stock sheet", in: app)
        XCTAssertTrue(wide.waitForExistence(timeout: 20), "CONTROL: the wide table's bubble was not found")
        XCTAssertTrue(narrow.waitForExistence(timeout: 5), "CONTROL: the narrow table's bubble was not found")
        XCTAssertTrue(stillFrame(wide), "CONTROL: the list never came to rest")
        let said = "narrow \(narrow.frame.width), wide \(wide.frame.width), screen \(app.frame.width)"
        print("UI-NOTE kosmos#9639 " + said)
        shot(app, "table-bubble-widths")
        XCTAssertGreaterThan(wide.frame.width, app.frame.width * 0.6, "CONTROL: the wide table did not fill its bubble: " + said)
        XCTAssertLessThan(narrow.frame.width, app.frame.width * 0.6, "a narrow table stretched its bubble: " + said)
        XCTAssertLessThan(narrow.frame.width, wide.frame.width - 60, "a narrow table's bubble is as wide as a wide one's: " + said)
    }

    /// A sideways drag that starts on a table's cells scrolls the table, and does not open the bubble's actions sheet.
    /// Two controls: the narrow table has nothing to scroll, so the same drag leaves its pixels as they were (the comparison
    /// can tell a scroll from no scroll); and a real long press on that bubble does open the sheet, found by its "Copy text"
    /// button (MessageActionsSheet), so the sheet check can fail. The drag's press is 0.05 s, shorter than the long press,
    /// so this shows the table's pan wins once the finger moves, not that a slow press-then-drag is ignored.
    func testASidewaysDragOnAWideTableScrollsItAndOpensNoMenu() throws {
        let app = launch()
        let narrow = bubble("Mug prices by size", in: app), wide = bubble("Here is the full stock sheet", in: app)
        XCTAssertTrue(wide.waitForExistence(timeout: 20), "CONTROL: the wide table's bubble was not found")
        XCTAssertTrue(narrow.waitForExistence(timeout: 5), "CONTROL: the narrow table's bubble was not found")
        XCTAssertTrue(stillFrame(wide), "CONTROL: the list never came to rest")
        let sheet = app.buttons["Copy text"]

        XCTAssertFalse(dragChanges(narrow), "CONTROL: a drag on a table with nothing to scroll changed its pixels")
        XCTAssertFalse(sheet.exists, "CONTROL: a drag on the narrow table opened the actions sheet")

        XCTAssertTrue(dragChanges(wide), "a sideways drag on the wide table did not scroll it")
        shot(app, "table-bubble-after-drag")
        XCTAssertFalse(sheet.waitForExistence(timeout: 2), "a sideways drag on a table opened the actions sheet")

        narrow.press(forDuration: 1.0)
        XCTAssertTrue(sheet.waitForExistence(timeout: 5), "CONTROL: a long press opened no actions sheet, so its absence above proves nothing")
    }

    /// Waits until the element's frame reads the same twice, 0.5 s apart (the list scrolling to the newest message moves it).
    private func stillFrame(_ el: XCUIElement) -> Bool {
        var last = el.frame
        for _ in 0..<20 {
            Thread.sleep(forTimeInterval: 0.5)
            let now = el.frame
            if now == last { return true }
            last = now
        }
        return false
    }

    /// Drags right to left across the lower part of the bubble (the table, under its line of words) with a short press, and
    /// says whether the bubble's pixels changed. Waits out the scroll indicator before each picture.
    private func dragChanges(_ el: XCUIElement) -> Bool {
        let before = el.screenshot().pngRepresentation
        let from = el.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.8))
        let to = el.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.8))
        from.press(forDuration: 0.05, thenDragTo: to)
        Thread.sleep(forTimeInterval: 2.0)
        return el.screenshot().pngRepresentation != before
    }
}
