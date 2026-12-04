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

    private func returnKeepsTheChat(flip: Bool, kind: String = "1") {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "cleo"]
        if flip { app.launchEnvironment["KOSMOS_SAMPLE_RETURN_FLIP"] = kind }
        app.launch()
        XCTAssertTrue(composer(app).waitForExistence(timeout: 20), "the chat did not open")
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 3)
        app.activate()
        XCTAssertTrue(composer(app).waitForExistence(timeout: 10), "the chat was not there on the return")
        // Josh's chat closed 2 s after the return; the flip ends at 1 s. Watched for 6 s.
        Thread.sleep(forTimeInterval: 6)
        // Review 3: the flip really happened, so the flip test cannot pass by not testing. For the plain return this is only a
        // sanity check (the switch is not set there, so it cannot fire).
        let fired = app.descendants(matching: .any)["sample-flip-fired"].exists
        XCTAssertEqual(fired, flip, flip ? "the sample flip (\(kind)) never happened on the return" : "a flip happened on a plain return")
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = flip ? "after-return-flip" : "after-return"; a.lifetime = .keepAlways; add(a)
        XCTAssertTrue(composer(app).exists, "the open chat closed after the return\(flip ? " (sample flip \(kind))" : "")")
    }

    // kosmos#8055 (Josh 12-03 4:31 pm: dropped again, one second after the return). The return passes through a phase that
    // needs the person (Kosmos+ not answering) with the list still read, and the chat stays.
    // A GUARD, NOT PROOF: with the fix switched off this still passes (control run 12-03 19:12: the chat stayed open through
    // the one-second swap to the connection screen). So it does not show that this swap closed his chat, and the cause of
    // the 12-03 drop is not found. It guards that keeping the page breaks nothing on such a return.
    // CANNOT FAIL ON THE SIMULATOR (measured 12-03 20:22, iOS 27.0: with no page kept under a chat at all, it still passes).
    // Kept as a guard against a compile-level regression only. Do not count it as coverage.
    func testAReturnThroughKosmosPlusNotAnsweringKeepsTheChat() { returnKeepsTheChat(flip: true, kind: "down") }

    // Review 1: the return finds no session to read for a second (the Keychain not readable yet). The app used to put the
    // sign-in screen up at once, in place of the tabs and the chat on them; it now reads again first.
    // PROVEN BOTH WAYS: with the fix switched off this fails, "the chat was not there on the return" (control 12-03 19:12).
    func testAReturnThatCannotReadTheSessionForAMomentKeepsTheChat() { returnKeepsTheChat(flip: true, kind: "nosession") }

    // Review 5: opening a chat while the page shows the first connect with no agents yet (KOSMOS_SAMPLE_REACHING) now swaps
    // the page to a list as the chat opens; the chat opens and stays. A guard against the fix's own swap, not proof of the
    // fix (it passes with the fix off too).
    // Not run with the page keeping off, so not shown able to fail either; treat as the same kind of guard.
    func testAChatOpenedDuringTheFirstConnectStaysOpen() throws {
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "cleo", "KOSMOS_SAMPLE_REACHING": "1"]
        app.launch()
        XCTAssertTrue(composer(app).waitForExistence(timeout: 20), "the chat did not open during the first connect")
        Thread.sleep(forTimeInterval: 4)
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = "opened-while-reaching"; a.lifetime = .keepAlways; add(a)
        XCTAssertTrue(composer(app).exists, "the chat opened during the first connect closed again")
    }

    // A plain return: no page swap at all, so it guards only that a return does not close a chat by some other route.
    func testAReturnKeepsTheOpenChat() throws { returnKeepsTheChat(flip: false) }
    // CANNOT FAIL ON THE SIMULATOR (measured 12-03 20:22, iOS 27.0: with no page kept under a chat at all, it still passes).
    // Kept as a guard against a compile-level regression only. Do not count it as coverage.
    func testAReturnThroughABriefWaitKeepsTheOpenChat() throws { returnKeepsTheChat(flip: true) }
}
