import XCTest

// kosmos#7420 (build 79; Josh 12-01 13:44 on build 78: "every send goes blank"): ten sends in a row in a long chat of varied
// messages, on the UIKit list (the default from build 79). After each send its message is on screen, and still on screen
// 2 s later (the post has answered by then; the Mac's row may or may not have taken the pending one's place yet, see
// kosmos#9811). The UIKit arm only (ui-sample.sh --uikit): the lazy list is the one that went blank, and this checks
// the list that replaces it. Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1.
final class TenSendsUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    func testTenSendsInALongChatEachStaysOnScreen() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        guard UIKitListArm.on else { throw XCTSkip("the UIKit arm only (ui-sample.sh --uikit)") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_LONG": "varied",
                                 "KOSMOS_SAMPLE_SEND_SLOW": "1"]
        UIKitListArm.set(app)
        app.launch()
        UIKitListArm.assertDrawn(app)
        let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 30), "no message box")
        box.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        Thread.sleep(forTimeInterval: 1.5)   // the keyboard's own move has finished
        let send = app.buttons["composer-send"]
        let list = app.collectionViews["chat-list-uikit"]
        XCTAssertTrue(list.waitForExistence(timeout: 10), "the UIKit list was not found")
        for i in 1...10 {
            // Distinct words per send: "Send 1 here" never matches inside "Send 10 here".
            let words = "Send \(i) here"
            box.typeText(words)
            XCTAssertTrue(send.waitForExistence(timeout: 5), "send \(i): no send button")
            send.tap()
            // Inside the list only: an app-wide match can find a copy of the words outside it (CI run 46790579401 read
            // (inf, inf, 0, 0), XCTest's null frame, at send 1).
            let mine = list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
            XCTAssertTrue(mine.waitForExistence(timeout: 10), "send \(i): the sent message never appeared")
            let shown = onScreenWithin(3, mine, list, box)
            XCTAssertTrue(shown.0, "send \(i): the sent message is not on screen: \(shown.1)")
            Thread.sleep(forTimeInterval: 2)   // past the sample's 1 s answer; the Mac's row lands 0.5 s later and is swapped in on the chat's next 5 s read
            let settled = onScreenOnceDrawn(1, mine, list, box)
            XCTAssertTrue(settled.0, "send \(i): the sent message is not on screen 2 s after the send: \(settled.1)")
        }
        let shot = XCTAttachment(screenshot: app.screenshot()); shot.name = "ten-sends-uikit"; shot.lifetime = .keepAlways; add(shot)
    }

    /// On screen by position, not isHittable. CI (iOS 26.5, run 46773264334) threw "Failed to determine hittability ...
    /// Activation point invalid" on the newest bubble while its own hierarchy showed it whole and inside the list, at send 3
    /// on one try and send 9 on the other: the hit test raced the row growing its time line (40.3 to 57.7 tall). The question
    /// here is whether the message is drawn where the person looks: a real, non-empty frame inside the list's visible band
    /// and above the message box. A blank (no row, or a row with no size) fails both halves.
    /// The row can exist a moment before it has a frame (inserted, not yet laid out). Allow that moment, no more: a
    /// message still not drawn after 3 s fails. (kosmos#9811: a row taken out in the middle of a reading is now a failed
    /// reading, taken again inside those 3 s; it used to end the test in XCTest's own words.) The settled check 2 s later reads it again (onScreenOnceDrawn).
    private func onScreenWithin(_ seconds: TimeInterval, _ el: XCUIElement, _ list: XCUIElement, _ box: XCUIElement) -> (Bool, String) {
        let deadline = Date().addingTimeInterval(seconds)
        let first = onScreen(el, list, box)
        if first.0 { return first }
        var last = first
        while Date() < deadline {
            Thread.sleep(forTimeInterval: 0.25)
            last = onScreen(el, list, box)
            if last.0 { return last }
        }
        return (false, "first read \(first.1); after \(seconds) s \(last.1)")
    }

    /// kosmos#9811: the settled read. When a send settles, the Mac's own row takes the pending row's place, and it is
    /// another row (its own id), put in while the pending one is taken out. Most likely (read from the code, not seen
    /// on a simulator) the words then belong, for a moment, to a row that cannot be read: XCTest's null frame,
    /// (inf, inf, 0, 0), which is what the single read here met on PRs that touch no part of the chat (send 3, 4, 6 and
    /// 8 across #9729, #9759 and #9763, 12-03). The swap is made by the chat's own reading loop, which turns every 5 s,
    /// so it can fall on this read on any Mac. A reading that gives no frame says nothing about where the message is,
    /// so it is taken again, for `seconds` (and four readings at least): a null or empty frame (a row under 1 pt
    /// too), no matching row at that instant, or XCTest failing to read the app.
    /// A frame that CAN be read and is off screen fails at once, with no grace. A message with
    /// nothing to read for the whole wait fails too: a blank that stays (what build 78 showed), or a message gone from
    /// the list, which is also how one scrolled far off screen reads (its row is no longer there to find).
    /// What this gives up, knowingly (reviews 1 and 4 pulled opposite ways): a message that vanishes and is back, on
    /// screen, inside that one second now passes. The single read before caught that only if it fell on that instant.
    private func onScreenOnceDrawn(_ seconds: TimeInterval, _ el: XCUIElement, _ list: XCUIElement, _ box: XCUIElement) -> (Bool, String) {
        // At least four readings, however long each takes: one reading of a long chat can take a few hundred ms on a
        // busy Mac, so the clock alone could allow only two (review 6).
        let deadline = Date().addingTimeInterval(seconds)
        var read = onScreenRead(el, list, box), reads = 1
        while !read.drawn, reads < 4 || Date() < deadline {
            Thread.sleep(forTimeInterval: 0.25)
            read = onScreenRead(el, list, box); reads += 1
        }
        return read.drawn ? (read.ok, read.what) : (false, "nothing could be read in \(reads) readings over \(Int(seconds)) s or more: \(read.what)")
    }

    private func onScreen(_ el: XCUIElement, _ list: XCUIElement, _ box: XCUIElement) -> (Bool, String) {
        let read = onScreenRead(el, list, box)
        return (read.ok, read.what)
    }

    /// `drawn`: the element was read and has a real frame (not XCTest's null frame, not an empty one), so `ok` is a
    /// reading of where it is. Not drawn is never ok.
    private func onScreenRead(_ el: XCUIElement, _ list: XCUIElement, _ box: XCUIElement) -> (ok: Bool, drawn: Bool, what: String) {
        // One reading of the element for both questions (review 2): `exists` and then `frame` are two, and a row taken
        // out between them makes `frame` fail the test in XCTest's own words. The error is kept in the words (review
        // 3), so "no matches" (the message is not in the list) can be told from XCTest failing to read the app.
        let f: CGRect
        do { f = try el.snapshot().frame } catch { return (false, false, "no reading: \(error.localizedDescription)") }
        let band = list.frame
        let drawn = !f.isNull && !f.isInfinite && f.width > 1 && f.height > 1
        let bottom = min(band.maxY, box.frame.minY)
        let ok = drawn && f.minY >= band.minY - 1 && f.maxY <= bottom + 1
        return (ok, drawn, "\(f), visible band \(band.minY) to \(bottom)")
    }
}
