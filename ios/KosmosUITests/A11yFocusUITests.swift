import XCTest

/// kosmos#8221 slice 12: on the UIKit list, assistive focus (VoiceOver's one-finger swipe to the element above) moving to a
/// message above the screen while the reader is at the newest: the reader is no longer held at the end, and that message is
/// on screen and stays there. VoiceOver does not run on a simulator, so the app posts the notification VoiceOver posts, 6 s
/// after the chat opens (KOSMOS_SAMPLE_A11YFOCUS), in one of ten modes (KOSMOS_SAMPLE_A11YFOCUS_MODE, see
/// ChatList.sampleA11yFocus), and reports what the list did. The UIKit list only: the lazy list has no such pin.
final class A11yFocusUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private struct Report { let found: Bool; let atEnd: Bool; let onScreen: Bool; let agrees: Bool; let pins: Int; let moved: Int; let kind: String; let label: String }

    private func focus(mode: String, fixOff: Bool = false, ruleOff: String? = nil, busy: String? = nil) throws -> Report {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "1",
                                 "KOSMOS_SAMPLE_A11YFOCUS": "6", "KOSMOS_SAMPLE_A11YFOCUS_MODE": mode]
        if fixOff { app.launchEnvironment["KOSMOS_SAMPLE_NOFOCUSFOLLOW"] = "1" }
        if let rule = ruleOff { app.launchEnvironment[rule] = "1" }
        if let busy { app.launchEnvironment["KOSMOS_SAMPLE_A11YFOCUS_BUSY"] = busy }
        app.launch()
        UIKitListArm.assertDrawn(app)
        let newest = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Message 260 of 260'")).firstMatch
        let marker = app.descendants(matching: .any).matching(identifier: "sample-a11y-scroll").firstMatch
        // kosmos#8221: the newest row, or the focus's report that the newest message was on screen when it acted.
        XCTAssertTrue(UIKitListArm.openedAtNewest(newest, orReported: marker), "CONTROL: the long chat did not open at its newest message")
        XCTAssertTrue(marker.waitForExistence(timeout: 20), "CONTROL: the focus never reported")
        // "sample a11y scroll focus found <bool>, at end <bool>, on screen <bool>, agrees <bool>, pins <n>, moved <n>, kind <name>, from the end <bool>"
        let label = marker.label
        let words = label.replacingOccurrences(of: ",", with: "").split(separator: " ").map(String.init)
        func after(_ key: String) -> String? { words.firstIndex(of: key).flatMap { $0 + 1 < words.count ? words[$0 + 1] : nil } }
        print("UI-NOTE kosmos#8221 slice 12 \(mode)\(fixOff ? ", fix off" : "")\(ruleOff.map { ", \($0)" } ?? ""): \(label)")
        XCTAssertFalse(label.contains("too few rows"), "CONTROL: the sample chat had too few rows for the check: \(label)")
        XCTAssertEqual(words.last, "true", "CONTROL: the focus did not start at the newest message: \(label)")
        XCTAssertFalse(after("kind") == "none", "CONTROL: no element was found to focus: \(label)")
        guard words.contains("focus"), let found = after("found"), let pins = after("pins").flatMap(Int.init),
              let moved = after("moved").flatMap(Int.init), let kind = after("kind"), let agrees = after("agrees"),
              let at = words.firstIndex(of: "at"), at + 2 < words.count, words[at + 1] == "end",
              let on = words.firstIndex(of: "on"), on + 2 < words.count, words[on + 1] == "screen" else {
            throw NSError(domain: "A11yFocusUITests", code: 1, userInfo: [NSLocalizedDescriptionKey: "unreadable report: \(label)"])
        }
        return Report(found: found == "true", atEnd: words[at + 2] == "true", onScreen: words[on + 2] == "true", agrees: agrees == "true", pins: pins,
                      moved: moved, kind: kind, label: label)
    }

    // The controls: before this slice the focus changed nothing, so the message stayed off screen with the reader at the end.
    // If a control reads the message on screen, the check beside it cannot see the defect.
    func testWithoutTheFixAFocusAboveTheScreenLeavesTheMessageOffIt() throws {
        let r = try focus(mode: "above", fixOff: true)
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on its row: \(r.label)")
        XCTAssertFalse(r.onScreen, "CONTROL: without the fix the message came on screen anyway: \(r.label)")
        XCTAssertTrue(r.atEnd, "CONTROL: without the fix the reader left the newest: \(r.label)")
    }

    // kosmos#8221 slice 18: controls for the two "leave it alone" rules, each taken away alone. Without the on-screen rule a
    // focus on screen moves the list; without the newest rule a focus on the newest message (an element taller than the
    // screen) takes the reader off the newest. So the checks that say they do not can fail.
    func testWithoutTheOnScreenRuleAFocusOnScreenMovesTheList() throws {
        let r = try focus(mode: "visible", ruleOff: "KOSMOS_SAMPLE_FOCUSNOONSCREEN")
        XCTAssertTrue(r.found, "CONTROL: the SwiftUI element was not traced to its row: \(r.label)")
        XCTAssertNotEqual(r.moved, 0, "CONTROL: without the on-screen rule a focus on screen still moved nothing, so its check cannot see it broken: \(r.label)")
    }

    func testWithoutTheNewestRuleAFocusOnATallNewestMessageMovesTheReader() throws {
        let r = try focus(mode: "newest", ruleOff: "KOSMOS_SAMPLE_FOCUSNONEWEST")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on the newest row: \(r.label)")
        XCTAssertFalse(r.atEnd, "CONTROL: without the newest rule the reader stayed at the newest, so its check cannot see it broken: \(r.label)")
    }

    func testWithoutTheFixVoiceOversScrollIsPutBackAtTheEnd() throws {
        let r = try focus(mode: "after", fixOff: true)
        XCTAssertFalse(r.onScreen, "CONTROL: without the fix VoiceOver's scroll kept the message on screen: \(r.label)")
        XCTAssertTrue(r.atEnd, "CONTROL: without the fix the reader left the newest: \(r.label)")
    }

    // A message above the screen, focused with no scroll of VoiceOver's: put on screen, the reader off the newest, never
    // pinned back.
    func testAFocusAboveTheScreenBringsTheMessageOnScreen() throws {
        let r = try focus(mode: "above")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on its row: \(r.label)")
        XCTAssertTrue(r.onScreen, "the focused message is not on screen: \(r.label)")
        XCTAssertFalse(r.atEnd, "the reader is still held at the newest: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end after the focus: \(r.label)")
        XCTAssertGreaterThan(r.moved, 40, "the list did not move up: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // VoiceOver's scroll first (pinned back by the list), then the focus: the focus brings the message back.
    func testVoiceOversScrollThenTheFocusKeepsTheMessageOnScreen() throws {
        let r = try focus(mode: "after")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on its row: \(r.label)")
        XCTAssertTrue(r.onScreen, "the focused message is not on screen: \(r.label)")
        XCTAssertFalse(r.atEnd, "the reader is still held at the newest: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end after the focus: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // The focus first, then VoiceOver's scroll: the scroll is followed, not pinned back.
    func testTheFocusThenVoiceOversScrollIsFollowed() throws {
        let r = try focus(mode: "first")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on its row: \(r.label)")
        XCTAssertTrue(r.onScreen, "the focused message is not on screen: \(r.label)")
        XCTAssertFalse(r.atEnd, "the reader is still held at the newest: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end during VoiceOver's scroll: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // The newest message, taller than the screen (a long reply), focused while the reader is at the newest: they stay there
    // and the list does not move, though the message does not fit.
    func testAFocusOnATallNewestMessageKeepsTheReaderAtTheNewest() throws {
        let r = try focus(mode: "newest")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on the newest row: \(r.label)")
        XCTAssertTrue(r.atEnd, "a focus on the newest message took the reader off it: \(r.label)")
        XCTAssertEqual(r.moved, 0, "a focus on the newest message moved the list: \(r.label)")
    }

    // A reader higher up, a message below the screen focused: it comes on screen from below, and the reader's place is
    // where the list then is.
    func testAFocusBelowTheScreenFromHigherUpBringsTheMessageOnScreen() throws {
        let r = try focus(mode: "below")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on its row: \(r.label)")
        XCTAssertTrue(r.onScreen, "the focused message is not on screen: \(r.label)")
        XCTAssertLessThan(r.moved, 0, "the list did not move down to the message: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end after the focus: \(r.label)")
    }

    // At the newest, a message cut off by only 20 pt at the top (inside the list's 40 pt of slack at the end): it comes on
    // screen and stays there through the next layout, not pinned back under the bar.
    func testAFocusOnAMessageJustCutOffStaysOnScreen() throws {
        let r = try focus(mode: "clipped")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on its row: \(r.label)")
        XCTAssertGreaterThanOrEqual(r.moved, 25, "the list did not bring the message down, or put it back: \(r.label)")
        XCTAssertEqual(r.pins, 0, "the list put itself back at the end after the focus: \(r.label)")
        XCTAssertFalse(r.atEnd, "the reader is still held at the newest: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // Up to a message above, then back to the newest with VoiceOver's own scroll made without animation (so no scroll end is
    // reported): the reader is at the newest again, so the next reply is followed.
    func testGoingBackToTheNewestPutsTheReaderAtTheNewestAgain() throws {
        let r = try focus(mode: "back")
        XCTAssertTrue(r.found, "CONTROL: the newest message's element was not placed on its row: \(r.label)")
        XCTAssertTrue(r.onScreen, "CONTROL: the newest message is not on screen after the scroll to it: \(r.label)")
        XCTAssertTrue(r.atEnd, "back on the newest message, the reader is still counted higher up: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // kosmos#9811: the same on a list that reads as still moving for 6 s after the scroll (a machine still settling), so
    // every timed read of the end finds it moving (due 0.6, 1.2, 1.8 and 2.4 s after it; the report is at 2.0 s). 6 s and
    // not just past the last read: a read run late by a stalled main thread would otherwise land after the list reads at
    // rest and before the report, and the control below would fail for that alone. With the fix this passes as the check above does, by the read at the
    // next layout; it is here for its control, which shows the timed reads alone miss. Hosted Macs failed the check above
    // on its first try in three jobs of three on 12-04, with "at end false" while the list sat at its end.
    func testGoingBackToTheNewestOnAListStillSettlingPutsTheReaderAtTheNewestAgain() throws {
        let r = try focus(mode: "back", busy: "6")
        XCTAssertTrue(r.found, "CONTROL: the newest message's element was not placed on its row: \(r.label)")
        XCTAssertTrue(r.onScreen, "CONTROL: the newest message is not on screen after the scroll to it: \(r.label)")
        XCTAssertTrue(r.atEnd, "back on the newest message on a list still settling, the reader is still counted higher up: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }

    // Its control: with the timed reads alone, the same list leaves the reader counted higher up while it sits at its end.
    // kosmos#11004: the list now reads as moving until the report is taken, not only for the 6 s, so a main thread stalled past
    // the 6 s (a slow hosted Mac, run 49099318936, "at end true") cannot run the timed reads against a list at rest.
    func testControlWithTimedReadsAloneAListStillSettlingLeavesTheReaderHigherUp() throws {
        let r = try focus(mode: "back", ruleOff: "KOSMOS_SAMPLE_NOSETTLENEWEST", busy: "6")
        XCTAssertTrue(r.found, "CONTROL: the newest message's element was not placed on its row: \(r.label)")
        XCTAssertTrue(r.onScreen, "CONTROL: the newest message is not on screen after the scroll to it: \(r.label)")
        XCTAssertFalse(r.atEnd, "CONTROL: the timed reads alone put the reader at the newest on a list still settling, so the check above proves nothing: \(r.label)")
        XCTAssertFalse(r.agrees, "CONTROL: the list is more than its 40 pt of slack short of its end (larger text, or a working line under the newest?), so this is not the miss the check above is about: \(r.label)")
    }

    // The same message focused again after an update redrew the cells (VoiceOver putting its focus back), with the reader
    // back at the newest in between: not followed. If the refocus rule were gone the list would move up 783 pt again.
    func testARefocusAfterAnUpdateIsNotFollowed() throws {
        let r = try focus(mode: "refocus")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on its row: \(r.label)")
        XCTAssertEqual(r.moved, 0, "a refocus after an update moved the list: \(r.label)")
        XCTAssertTrue(r.atEnd, "a refocus after an update took the reader off the newest: \(r.label)")
    }

    // A focus 0.3 s after a jump to the newest (VoiceOver's own, after a send or New messages): not followed.
    func testAFocusRightAfterAJumpToTheNewestIsNotFollowed() throws {
        let r = try focus(mode: "afterjump")
        XCTAssertTrue(r.found, "CONTROL: the focused element was not placed on its row: \(r.label)")
        XCTAssertEqual(r.moved, 0, "a focus right after a jump to the newest moved the list: \(r.label)")
        XCTAssertTrue(r.atEnd, "a focus right after a jump to the newest took the reader off it: \(r.label)")
    }

    // A message already on screen, focused with the element SwiftUI made for it: found by its cell, and nothing changes.
    func testAFocusOnScreenChangesNothing() throws {
        let r = try focus(mode: "visible")
        XCTAssertNotEqual(r.kind, "list", "CONTROL: no SwiftUI element was found in an on-screen cell: \(r.label)")
        XCTAssertTrue(r.found, "the SwiftUI element was not traced to its row: \(r.label)")
        XCTAssertTrue(r.atEnd, "a focus on screen took the reader off the newest: \(r.label)")
        XCTAssertEqual(r.moved, 0, "a focus on screen moved the list: \(r.label)")
        XCTAssertTrue(r.agrees, "at the newest or not disagrees with where the list is: \(r.label)")
    }
}
