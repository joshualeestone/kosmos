import XCTest

// kosmos#8055 (Josh 11-17 12:52, real iPhone): coming back to the app from another app, the open chat closed by itself
// about 2 s after the return. An open chat stays open across a return to the front: plainly, and when the connection
// reconnects with no agents yet on the way back (KOSMOS_SAMPLE_RETURN_FLIP). That flip is SYNTHETIC: it proves that
// swapping the page closes an open chat, but no real warm-return path is known to empty the list this way.
final class WarmReturnChatUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func composer(_ app: XCUIApplication) -> XCUIElement {
        // Cleo's own chat (the sample's), so a close followed by another chat opening still fails.
        app.textFields.matching(NSPredicate(format: "placeholderValue == %@", "Message Cleo")).firstMatch
    }

    private func mark(_ app: XCUIApplication, _ id: String) -> XCUIElement { app.descendants(matching: .any)[id] }
    private func heldLine(_ app: XCUIApplication) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Not updating. Kosmos+ isn't answering.")).firstMatch
    }

    /// kosmos#9856: `pageKept` checks what the fix DOES (the page under the chat never became the connection screen), read
    /// from the Debug mark sample-page-swapped, since the chat staying open does not depend on the fix on the simulator.
    /// `heldLineFor` > 0 holds the flip that long and checks the chat says so while it lasts, and stops saying so after.
    private func returnKeepsTheChat(flip: Bool, kind: String = "1", pageKept: Bool = false, heldLineFor: Int = 0) {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "cleo"]
        if flip { app.launchEnvironment["KOSMOS_SAMPLE_RETURN_FLIP"] = kind }
        app.launch()
        XCTAssertTrue(composer(app).waitForExistence(timeout: 20), "the chat did not open")
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 3)
        app.activate()
        XCTAssertTrue(composer(app).waitForExistence(timeout: 10), "the chat was not there on the return")
        if heldLineFor > 0 {
            XCTAssertTrue(heldLine(app).waitForExistence(timeout: 3), "the chat did not say it is not updating while Kosmos+ was not answering")
            let gone = NSPredicate(format: "exists == false")
            XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: gone, object: heldLine(app))], timeout: TimeInterval(heldLineFor) + 8), .completed,
                           "the chat still says it is not updating after the board answered again")
        }
        // Josh's chat closed 2 s after the return; the flip ends at 1 s. Watched for 6 s.
        Thread.sleep(forTimeInterval: 6)
        // Review 3: the flip really happened, so the flip test cannot pass by not testing. For the plain return this is only a
        // sanity check (the switch is not set there, so it cannot fire).
        let fired = app.descendants(matching: .any)["sample-flip-fired"].exists
        XCTAssertEqual(fired, flip, flip ? "the sample flip (\(kind)) never happened on the return" : "a flip happened on a plain return")
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = flip ? "after-return-flip" : "after-return"; a.lifetime = .keepAlways; add(a)
        XCTAssertTrue(composer(app).exists, "the open chat closed after the return\(flip ? " (sample flip \(kind))" : "")")
        if pageKept {
            // The mark is there at all (so its absence below means something): the page under the chat is reported.
            XCTAssertEqual(mark(app, "sample-page-under-chat").value as? String, "list", "the page under the open chat is not reported as the list")
            XCTAssertFalse(mark(app, "sample-page-swapped").exists, "the page under the open chat became the connection screen during the return (sample flip \(kind))")
        }
    }

    // kosmos#8055 (Josh 12-03 4:31 pm: dropped again, one second after the return). The return passes through a phase that
    // needs the person (Kosmos+ not answering) with the list still read, and the chat stays.
    // kosmos#9856: the chat staying open cannot fail on the simulator (measured 12-03 20:22: it stays with no page kept at
    // all), so this checks what the fix does: the page under the chat never became the connection screen, and the chat
    // said "Not updating. Kosmos+ isn't answering." while it lasted (held 4 s here) and stopped saying it afterwards.
    // It does not show that the swap closed his chat on a real phone; nothing on the simulator can.
    func testAReturnThroughKosmosPlusNotAnsweringKeepsTheChat() { returnKeepsTheChat(flip: true, kind: "down:4", pageKept: true, heldLineFor: 4) }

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
        XCTAssertEqual(mark(app, "sample-page-under-chat").value as? String, "list", "the page under a chat opened during the first connect is not the list")
    }

    // A plain return: no page swap at all, so it guards only that a return does not close a chat by some other route.
    func testAReturnKeepsTheOpenChat() throws { returnKeepsTheChat(flip: false) }
    // kosmos#9856: a brief reconnect with the list emptied. Checks the page was kept (the mark), not only that the chat
    // stayed. The brief phases were already kept before kosmos#8055, so this guards that older behaviour.
    func testAReturnThroughABriefWaitKeepsTheOpenChat() throws { returnKeepsTheChat(flip: true, pageKept: true) }
}
