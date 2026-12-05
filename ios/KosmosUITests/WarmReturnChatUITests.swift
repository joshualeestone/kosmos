import XCTest

// kosmos#8055 (Josh 11-17 12:52, real iPhone): coming back to the app from another app, the open chat closed by itself
// about 2 s after the return. An open chat stays open across a return to the front: plainly, and when the connection
// reconnects with no agents yet on the way back (KOSMOS_SAMPLE_RETURN_FLIP). That flip is SYNTHETIC: no real warm-return
// path is known to empty the list this way, and on the simulator swapping the page does not close the chat (measured
// 12-03 20:22). So (kosmos#9856) the tests read the page under the chat from two Debug marks, not only the chat staying.
// The marks say what the Agents tab decided to draw in one column, not what is on the glass; the Today and Tasks tabs ask
// the same rule and are not marked.
final class WarmReturnChatUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func composer(_ app: XCUIApplication, _ who: String = "cleo") -> XCUIElement {
        // The named agent's own chat (the sample's Cleo unless told), so a close followed by another chat opening still
        // fails. The app names the field "Message " and the session name with its first letter raised (AgentsView,
        // KOSMOS_SAMPLE_OPEN). First simulator run of the "issue" return, 12-04: this looked for Cleo's field in Dana's chat
        // and failed "the chat did not open" before any return, a fault of the test and no finding about the app.
        app.textFields.matching(NSPredicate(format: "placeholderValue == %@", "Message " + who.prefix(1).uppercased() + who.dropFirst())).firstMatch
    }

    private func mark(_ app: XCUIApplication, _ id: String) -> XCUIElement { app.descendants(matching: .any)[id] }
    /// kosmos#9856: `pageKept` checks what the fix DOES (the page under the chat never became the connection screen), read
    /// from the Debug mark sample-page-swapped, since the chat staying open does not depend on the fix on the simulator.
    /// Review 2: `moved` first checks the STAGE (the list's order really changed across the flip, read from the mark's
    /// value), so the "issue" return cannot pass on a row that only changed in place.
    private func returnKeepsTheChat(flip: Bool, kind: String = "1", pageKept: Bool = false, open: String = "cleo", moved: Bool = false) {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": open]
        if flip { app.launchEnvironment["KOSMOS_SAMPLE_RETURN_FLIP"] = kind }
        app.launch()
        XCTAssertTrue(composer(app, open).waitForExistence(timeout: 20), "the chat did not open")
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 3)
        app.activate()
        XCTAssertTrue(composer(app, open).waitForExistence(timeout: 10), "the chat was not there on the return")
        // Josh's chat closed 2 s after the return; the flip ends at 1 s. Watched for 6 s.
        Thread.sleep(forTimeInterval: 6)
        // Review 3: the flip really happened, so the flip test cannot pass by not testing. For the plain return this is only a
        // sanity check (the switch is not set there, so it cannot fire).
        let fired = app.descendants(matching: .any)["sample-flip-fired"].exists
        XCTAssertEqual(fired, flip, flip ? "the sample flip (\(kind)) never happened on the return" : "a flip happened on a plain return")
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = flip ? "after-return-flip" : "after-return"; a.lifetime = .keepAlways; add(a)
        if moved {
            let order = app.descendants(matching: .any)["sample-flip-fired"].value as? String
            XCTAssertEqual(order, "moved", "THE STAGE DID NOT HAPPEN, so this says nothing about the app: the list's order did not change when the open agent turned (sample flip \(kind)); the test's setup is at fault, not the product")
        }
        XCTAssertTrue(composer(app, open).exists, "the open chat closed after the return\(flip ? " (sample flip \(kind))" : "")")
        if pageKept {
            // The mark is there at all (so its absence below means something): the page under the chat is reported.
            XCTAssertTrue(mark(app, "sample-page-under-chat").waitForExistence(timeout: 2), "the page under the open chat is not reported")
            XCTAssertEqual(mark(app, "sample-page-under-chat").value as? String, "list", "the page under the open chat is not reported as the list")
            XCTAssertFalse(mark(app, "sample-page-swapped").exists, "the page under the open chat became the connection screen during the return (sample flip \(kind))")
        }
    }

    // kosmos#8055 (Josh 12-03 4:31 pm: dropped again, one second after the return). The return passes through a phase that
    // needs the person (Kosmos+ not answering) with the list still read, and the chat stays.
    // kosmos#9856: the chat staying open cannot fail on the simulator (measured 12-03 20:22: it stays with no page kept at
    // all), so this checks what the fix does: the page under the chat never became the connection screen.
    // NOT CHECKED HERE: the chat's "Not updating. Kosmos+ isn't answering." line. It shows only after the chat's own reads
    // have failed three times (ChatView.lost), and the sample chat's reads never fail (measured 12-04 00:07: a 4 s hold
    // showed no line). It does not show that the swap closed his chat on a real phone; nothing on the simulator can.
    func testAReturnThroughKosmosPlusNotAnsweringKeepsTheChat() { returnKeepsTheChat(flip: true, kind: "down", pageKept: true) }

    // Review 1: the return finds no session to read for a second (the Keychain not readable yet). The app used to put the
    // sign-in screen up at once, in place of the tabs and the chat on them; it now reads again first.
    // PROVEN BOTH WAYS: with the fix switched off this fails, "the chat was not there on the return" (control 12-03 19:12).
    func testAReturnThatCannotReadTheSessionForAMomentKeepsTheChat() { returnKeepsTheChat(flip: true, kind: "nosession") }

    // Review 5: opening a chat while the page shows the first connect with no agents yet (KOSMOS_SAMPLE_REACHING) now swaps
    // the page to a list as the chat opens; the chat opens and stays. A guard against the fix's own swap, not proof of the
    // fix. kosmos#9856: it now reads that swap itself (the mark says "list" under the open chat).
    func testAChatOpenedDuringTheFirstConnectStaysOpen() throws {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "cleo", "KOSMOS_SAMPLE_REACHING": "1"]
        app.launch()
        XCTAssertTrue(composer(app).waitForExistence(timeout: 20), "the chat did not open during the first connect")
        Thread.sleep(forTimeInterval: 4)
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = "opened-while-reaching"; a.lifetime = .keepAlways; add(a)
        XCTAssertTrue(composer(app).exists, "the chat opened during the first connect closed again")
        XCTAssertTrue(mark(app, "sample-page-under-chat").waitForExistence(timeout: 2), "the page under the open chat is not reported")
        XCTAssertEqual(mark(app, "sample-page-under-chat").value as? String, "list", "the page under a chat opened during the first connect is not the list")
        XCTAssertFalse(mark(app, "sample-page-swapped").exists, "the page under a chat opened during the first connect was the connection screen for a moment")
    }

    // A plain return: no page swap at all. It guards that a return does not close a chat by some other route, and
    // (kosmos#9856) that the page under the chat is never the connection screen on the way.
    // kosmos#8055 (Josh 12-04 5:06 pm, his second drop: the agent's row read Issue with 4 unread in his screenshot, and
    // the board classed that agent as needing him at about that minute). One second after the return the open agent
    // turns from working to needing the person with more unread, so the list re-sorts her row under the open chat.
    // NOT KNOWN: whether this is what closed his chat. If this fails on "the open chat closed", it is.
    // Review 2: the first 6 of 6 (head 0369cb1fb1) was a row that changed in place and never moved. The sample now gives
    // her a fresh last-talked time, and the test first requires the mark to say the order changed.
    func testAReturnWhereTheOpenAgentTurnsToIssueKeepsTheChat() { returnKeepsTheChat(flip: true, kind: "issue", open: "dana", moved: true) }

    func testAReturnKeepsTheOpenChat() throws { returnKeepsTheChat(flip: false, pageKept: true) }
    // kosmos#9856: a brief reconnect with the list emptied. Checks the page was kept (the mark), not only that the chat
    // stayed. The rule before kosmos#8055 (open and passing) already kept the brief phases, so this guards that behaviour.
    func testAReturnThroughABriefWaitKeepsTheOpenChat() throws { returnKeepsTheChat(flip: true, pageKept: true) }
}
