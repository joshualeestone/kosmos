import XCTest

// kosmos#8221: which list draws the chat in a check: the UIKit list (ChatList) unless TEST_RUNNER_KOSMOS_UIKITLIST=0 asks
// for the old lazy SwiftUI list (kosmos#9864; it was the other way round before). Set just before launch, after any whole-dictionary assignment of the launch environment.
// A check of something the UIKit list does not have yet skips itself on that arm (XCTSkip), so a UIKit run's failures are
// all about what it does have. A launch that opens a project room is unaffected by the list choice.
// Both ios/tools/ui-sample.sh arms run the UIKit list since kosmos#9864; --uikit (CI's "uikit list (sample board)" jobs)
// picks the classes written to switch lists, and its header names them.
enum UIKitListArm {
    // kosmos#9864: the UIKit list unless TEST_RUNNER_KOSMOS_UIKITLIST=0 asks for the old one.
    static var on: Bool { ProcessInfo.processInfo.environment["KOSMOS_UIKITLIST"] != "0" }
    static func set(_ app: XCUIApplication) {
        // Both arms set it, so a check that calls this picks its list. A sample run that does not call it opens the UIKit
        // list too (ChatView.uikitListChosen, kosmos#9864), as every phone has since kosmos#9857.
        app.launchEnvironment["KOSMOS_SAMPLE_UIKITLIST"] = on ? "1" : "0"
    }
    // kosmos#8221 slice 8: on the UIKit arm, that the chat really is drawn by the UIKit list (ChatList's identifier), so a
    // pass on this arm is never the lazy list's pass under another name. A launch that opens no chat need not call it.
    static func assertDrawn(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        guard on else { return }
        let list = app.descendants(matching: .any).matching(identifier: "chat-list-uikit").firstMatch
        XCTAssertTrue(list.waitForExistence(timeout: 20), "the UIKit arm opened a chat not drawn by the UIKit list", file: file, line: line)
    }
    // kosmos#8221 (CI flake, 11-12): a check whose sample acts by itself a few seconds after the chat opens (A11YSCROLL,
    // A11YFOCUS) cannot ask for the newest row only AFTER that: the action scrolls it off, and a UIKit row off screen does
    // not exist, so on a slow runner whose first look comes later than the action (launch alone took 13 to 26 s on CI's
    // hosted Mac) the row is never seen (main's ios job, red 3 of 5). The chat opened at its newest message if that row
    // shows, or if the action's report says the newest message was on screen when it acted ("newest shown true", read from
    // where the list is, ChatList.newestShown). Neither within `timeout` fails as before.
    static func openedAtNewest(_ newest: XCUIElement, orReported report: XCUIElement, timeout: TimeInterval = 20) -> Bool {
        let end = Date().addingTimeInterval(timeout)
        while true {
            if newest.exists { return true }
            if report.exists { return report.label.contains("newest shown true") }
            if Date() >= end { return false }
            Thread.sleep(forTimeInterval: 0.25)
        }
    }
}

// kosmos#9889 (lever 4, B): the earlier-pages checks start near the top of the long chat's latest messages. They used to
// get there by swiping up through about 200 rows, which was most of each check's 156 to 200 s on a hosted Mac (ten checks,
// 28.7 Mac minutes a run, measured 12-04). KOSMOS_SAMPLE_SCROLLUP, the app's own fixed start place (kosmos#7265, #8221
// slice 2), puts the 200th row from the end at the top 3 s after the chat opens: in the sixties, where the swipes used
// to stop. What each check is about starts there: the slow drags into the top, the page asked for, the place kept. One
// check keeps the whole climb by hand (EarlierPagesUITests.testReachingTheTopLoadsEarlierMessagesAndKeepsThePlace), so
// a long real scroll up to the top is still made once a run.
enum EarlierStart {
    static func set(_ app: XCUIApplication) { app.launchEnvironment["KOSMOS_SAMPLE_SCROLLUP"] = "200" }
    private static func label(_ app: XCUIApplication, _ prefix: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
    }
    // The long chat is open: its newest message shows, or (the start place already taken, on a slow machine) the sixties do.
    static func opened(_ app: XCUIApplication) -> Bool {
        let newest = label(app, "Message 260 of 260"), near = label(app, "Message 6")
        let until = Date().addingTimeInterval(20)
        while Date() < until { if newest.exists || near.exists { return true }; Thread.sleep(forTimeInterval: 0.25) }
        return false
    }
    // Near the top: the app says when its start place has been taken and has come to rest ("sample-scroll-rested", 3.6 s
    // after the list is made). Asserted, so a start place that is never taken is a red that says so, not a silent climb by
    // hand at the old cost, and so no check drags while the jump is still to come.
    static func arrived(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        UIKitListArm.assertDrawn(app, file: file, line: line)   // the chat is open and this list draws it: no other screen's text counts
        let rested = app.descendants(matching: .any).matching(identifier: "sample-scroll-rested").firstMatch
        XCTAssertTrue(rested.waitForExistence(timeout: 20), "CONTROL: the start place (KOSMOS_SAMPLE_SCROLLUP) was never taken", file: file, line: line)
        XCTAssertTrue(label(app, "Message 6").waitForExistence(timeout: 5), "CONTROL: the start place is not in the sixties", file: file, line: line)
    }
}
