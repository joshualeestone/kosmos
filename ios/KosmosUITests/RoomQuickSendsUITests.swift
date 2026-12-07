import XCTest

// kosmos#9644, Josh on build 84 (12-05), a new short room with one agent, the keyboard up: "The messages are jumping up and
// down a bit as I send", then an agent's post "popped up and over to the left where we lost the margin", then "It keeps not
// letting me tap the input field and not bringing up the keyboard unless I go out and back in"; his phone's reports show the
// room saying it went blank and was rebuilt as the keyboard went down, each time just before the box went dead.
//
// What this stages: a short sample room, a sample post kept as a real one is (KOSMOS_SAMPLE_ROOM_SEND=<seconds>: in the air
// that long, then its row replaces the pending bubble) and Dana answering each one (KOSMOS_SAMPLE_ROOM_ANSWER=<seconds>).
// Four posts sent one after another with the keyboard up, the room read for 14 s, then a drag on the posts and a tap on the box.
//
// Three CHECKS, on the room as a person's build has it since build 85 (build 84's room changes off, RoomView.build84):
// the room never says it rebuilt or did not load (it cannot say it rebuilt with the report off, so whether the list WAS
// rebuilt is printed from the sample marker, not failed), an agent's words never move left of where they started, and the box
// goes on taking typing through the sends, the drag and a tap. What they do NOT show: a box coming back after its
// keyboard went down. With the drag off nothing in this staging takes the keyboard down, so the tap lands on a box that
// still has it; each check prints whether the keyboard went down, and a "down" there would be news.
// One more CHECK: a sideways shift given to the room's list (KOSMOS_SAMPLE_SIDEWAYS, the chat's own staging) is put back.
// Three PROBES, the same staging with build 84's changes on (KOSMOS_SAMPLE_ROOM_84=looks,drag,pull,report; the third without the looks): they print what
// that room does and do not fail on the product (a box that will not take typing is printed, not failed). Whether the
// simulator shows his dead box at all is not known; a probe that prints a working box does not show his phone was fine.
// What none of this shows: a phone. His room held an agent's very tall posts on iOS 26.7; this is a simulator's guess at it.
// Run by ios/tools/ui-sample.sh (the lazy arm), and by hand with TEST_RUNNER_KOSMOS_UI_PLUS=1 and
// -only-testing:KosmosUITests/RoomQuickSendsUITests.
// XCTest's null frame is (inf, inf, 0, 0), and Int(inf) traps, which would end the whole runner (TenSendsUITests met it on CI).
private func n(_ v: CGFloat) -> Int { v.isFinite ? Int(v) : -1 }

final class RoomQuickSendsUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = true }

    private func words(_ app: XCUIApplication, _ part: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }
    /* kosmos#10294: where a post's WORDS start, read now. A room row is one combined element (the avatar slot and the
       bubble, RoomView's `.accessibilityElement(children: .combine)`), which is a static text carrying the same words and
       starts at the list's 12 pt edge, so `words(...).firstMatch` was the words (x62) on one look and the whole row (x12,
       340 wide) on the next: an x62 to x12 "move" with nothing on screen moving (PR #10299's probe, runs of 12-07).
       Each frame is read once (every read of an XCUIElement queries again). A match whose frame holds another match's
       frame is a row around words, never the words; of the rest, the narrowest. A look that exposes the row ALONE still
       reads the row's edge: nothing here tells a lone row from words, and no run has shown such a look (the trace's
       match count says whether one happened). x is nil when nothing matching is drawn; count is how many matches were
       drawn on this same read. With several matching posts the narrowest may be a different post's words each look;
       their words share one leading edge. */
    private func wordsRead(_ app: XCUIApplication, _ part: String) -> (x: CGFloat?, count: Int) {
        let frames = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).allElementsBoundByIndex
            .map { $0.frame }.filter { !$0.isEmpty }
        // A frame that holds another (and is not equal to it) is a row around words.
        let inner = frames.enumerated().filter { (i, f) in !frames.enumerated().contains { (k, g) in k != i && f.contains(g) && f != g } }
        return (inner.map { $0.element }.min(by: { $0.width < $1.width })?.minX, frames.count)
    }
    private func wordsX(_ app: XCUIApplication, _ part: String) -> CGFloat? { wordsRead(app, part).x }
    private func shot(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a)
    }
    private func f(_ e: XCUIElement) -> String { e.exists ? "x\(n(e.frame.minX)) y\(n(e.frame.minY))-\(n(e.frame.maxY))" : "none" }

    // The sample room as it ships: seven rows.
    func testQuickSendsInAShortRoom() throws { try stage("short", long: nil, tall: false, build84: false) }
    // Three one-line posts, which fit above the keyboard with space to spare.
    func testQuickSendsInAThreePostRoom() throws { try stage("three", long: "3", tall: false, build84: false) }
    // Nine posts with one about 30 lines tall near the end, as his room had an agent's long posts: the lazy list's guesses
    // at heights it has not drawn are far off there.
    func testQuickSendsInARoomWithATallPost() throws { try stage("tall", long: "9", tall: true, build84: false) }
    // Probes: build 84's room, printed only.
    func testProbeBuild84ShortRoom() throws { try stage("probe84-short", long: nil, tall: false, build84: true) }
    func testProbeBuild84RoomWithATallPost() throws { try stage("probe84-tall", long: "9", tall: true, build84: true) }
    // The split (kosmos#9644): the drag with every added look off (the looks asked when posts arrive and when the room
    // opens, and the one asked when the keyboard goes down). A rebuild can still come from the keyboard hold's own look
    // once the tap brings the keyboard back, as in build 83; the sample marker line says whether one did. The other half
    // (the looks with the drag off) is not here: with the drag off this test's drag only scrolls and the keyboard stays
    // up, so the arrival looks would run but the keyboard-down sequence would not be reached. It needs another way to
    // take the keyboard down that leaves the room's layout alone, which this test does not have.
    func testProbeBuild84DragOnly() throws { try stage("probe84-dragonly", long: "9", tall: true, build84: true, parts: "drag,pull,report") }

    private func stage(_ name: String, long: String?, tall: Bool, build84: Bool, parts: String = "looks,drag,pull,report") throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        // A check fails; a probe prints what a check would have failed on.
        func expect(_ ok: Bool, _ what: String) {
            if build84 { if !ok { print("UI-NOTE \(name): PROBE SAW: \(what)") } } else { XCTAssertTrue(ok, what) }
        }
        // A probe only prints: a failure XCTest records by itself there (a row gone between two reads, say) is expected, not a red.
        if build84 { XCTExpectFailure("a probe of build 84's room only prints", strict: false) }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_ROOM_SEND": "1.2", "KOSMOS_SAMPLE_ROOM_ANSWER": "3", "KOSMOS_SAMPLE_TRACE": "1"]
        if let long { app.launchEnvironment["KOSMOS_SAMPLE_ROOM_LONG"] = long }
        if tall { app.launchEnvironment["KOSMOS_SAMPLE_ROOM_TALL"] = "1" }
        if build84 { app.launchEnvironment["KOSMOS_SAMPLE_ROOM_84"] = parts }
        app.launch()
        let box = app.textFields.matching(NSPredicate(format: "label == 'Post to everyone on this project'")).firstMatch   // by label: the placeholder goes once the box holds words (ComposerSendUITests)
        guard box.waitForExistence(timeout: 30) else { XCTFail("no message box"); return }
        let anchorWords = long == nil ? "Copy for pages 1 to 8" : (long == "3" ? "Post 2 of 3." : "Post 8 of 9.")
        let agentPost = words(app, anchorWords)
        guard agentPost.waitForExistence(timeout: 15) else { XCTFail("no sample posts"); return }
        Thread.sleep(forTimeInterval: 3)   // the opening's own moves are over
        let start = wordsRead(app, anchorWords)
        guard let x0 = start.x else { XCTFail("the anchor post's words are not drawn after the opening"); return }
        // A start read that met only the row (1 match, at the list's edge) would make the left-move check unable to fail;
        // printed so a green run says which it met.
        print("UI-NOTE \(name): the start read took x\(n(x0)) of \(start.count) matches")
        box.tap()
        guard app.keyboards.firstMatch.waitForExistence(timeout: 10) else { XCTFail("no on-screen keyboard"); return }
        Thread.sleep(forTimeInterval: 1.5)
        print("UI-NOTE \(name): keyboard up, an agent's words \(f(agentPost)) (words x\(wordsX(app, anchorWords).map { n($0) } ?? -1)), box \(f(box)), keyboard top \(n(app.keyboards.firstMatch.frame.minY))")
        shot(app, "\(name)-1-keyboard-up")
        // Typing only into a box that has the keyboard: XCTest fails a typeText on its own otherwise, which a probe must not.
        func typeIn(_ text: String) -> Bool {
            guard app.keyboards.firstMatch.exists, box.exists else { return false }
            // Only a probe asks the box whether it has the keyboard (a private reading, used nowhere else here): a check types as every other test does.
            if build84, (box.value(forKey: "hasKeyboardFocus") as? Bool) != true { return false }
            box.typeText(text)
            return true
        }
        let send = app.buttons["composer-send"]
        let t0 = Date()
        var sent = 0
        for i in 1...4 {
            guard typeIn("Quick \(i)") else { expect(false, "the box had no keyboard for post \(i)"); break }
            guard send.waitForExistence(timeout: 5) else { expect(false, "no send button for post \(i): the box did not take the words"); break }
            send.tap()
            sent = i
        }
        print(String(format: "UI-NOTE \(name): sent \(sent) of 4 posts in %.1f s", Date().timeIntervalSince(t0)))
        shot(app, "\(name)-2-after-sends")
        let rebuilt = words(app, "went blank and was rebuilt"), loading = words(app, "Loading the conversation"), failed = words(app, "did not load")
        var sawRebuilt = false, sawLoading = false, sawFailed = false, minX = x0, lastY = -1, lastDir = 0, turns = 0, blankLooks = 0, looks = 0
        var gap = -1
        let until = Date().addingTimeInterval(14)
        // The watch only reads and prints, and makes no assertion of its own: a row that leaves the lazy list between two
        // reads makes XCTest record a failure by itself, which is not a fault of the room. So expected here, not strict.
        XCTExpectFailure("a row can leave the list between two reads of the watch", strict: false) {
        while Date() < until {
            let drawn = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Quick ' OR label CONTAINS 'Answer to'")).allElementsBoundByIndex.filter { $0.exists }
            let newest = drawn.max(by: { $0.frame.maxY < $1.frame.maxY })
            let answer = words(app, "Answer to")
            let answerRead = wordsRead(app, "Answer to"), postRead = wordsRead(app, anchorWords)
            if let x = answerRead.x { minX = min(minX, x) }
            if let x = postRead.x { minX = min(minX, x) }
            if rebuilt.exists { sawRebuilt = true }
            if loading.exists { sawLoading = true }
            if failed.exists { sawFailed = true }
            looks += 1
            if newest == nil { blankLooks += 1 }
            let y = newest.map { n($0.frame.maxY) } ?? -1
            if lastY >= 0, y >= 0, abs(y - lastY) > 3 {
                let dir = y > lastY ? 1 : -1
                if lastDir != 0, dir != lastDir { turns += 1 }
                lastDir = dir
            }
            if y >= 0 { lastY = y; gap = n(box.frame.minY) - y }
            // Not a UI-NOTE: the runner prints those, and this is a line per look.
            print(String(format: "UI-TRACE \(name) %.1fs newest bottom %d, box top %d, answer first match %@ (its words x%d of %d matches, post words x%d of %d)%@%@%@", Date().timeIntervalSince(t0), y, n(box.frame.minY), f(answer), answerRead.x.map { n($0) } ?? -1, answerRead.count, postRead.x.map { n($0) } ?? -1, postRead.count,
                         rebuilt.exists ? " REBUILT" : "", loading.exists ? " LOADING" : "", failed.exists ? " DID-NOT-LOAD" : ""))
            Thread.sleep(forTimeInterval: 0.15)
        }
        }
        shot(app, "\(name)-3-after-watching")
        print("UI-NOTE \(name): an agent's words started at x\(n(x0)), least x seen \(n(minX)); the newest words changed direction \(turns) times")
        print("UI-NOTE \(name): no sent or answered words drawn in \(blankLooks) of \(looks) looks; the newest ended \(gap) pt above the box")
        print("UI-NOTE \(name): while watching: rebuilt \(sawRebuilt), loading \(sawLoading), did not load \(sawFailed)")
        // The box still takes typing with the keyboard up.
        let typed1 = typeIn("still typing")
        let v1 = (box.value as? String) ?? ""
        // A drag from the middle of the posts down into the keyboard, as RoomKeyboardUITests' drag (build 84 takes the
        // keyboard down on it; before and since, it only scrolls), then a tap on the box.
        let kb = app.keyboards.firstMatch
        if kb.exists {
            let origin = app.coordinate(withNormalizedOffset: .zero)
            let top = app.navigationBars.firstMatch.frame.maxY
            let from = origin.withOffset(CGVector(dx: kb.frame.midX, dy: (top + box.frame.minY) / 2))
            let to = origin.withOffset(CGVector(dx: kb.frame.midX, dy: kb.frame.minY + kb.frame.height * 0.7))
            from.press(forDuration: 0.05, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 0.3)
        }
        Thread.sleep(forTimeInterval: 4)   // past a keyboard-down look and its second sighting
        let downAfterDrag = !app.keyboards.firstMatch.exists
        if rebuilt.exists { sawRebuilt = true }
        shot(app, "\(name)-4-after-drag")
        // kosmos#9644: what separates "the tap never reached the box" from "the box was tapped and no keyboard came".
        let tappable = box.exists && box.isHittable
        print("UI-NOTE \(name): before the tap the box was \(f(box)), tappable \(tappable)\(tappable ? "" : " (THE TAP WAS SKIPPED)")")
        if tappable { box.tap() }
        let up = app.keyboards.firstMatch.waitForExistence(timeout: 5)
        // The same private reading typeIn uses, a probe only: a keyboard up for something other than the box reads false here.
        if build84, box.exists { print("UI-NOTE \(name): after the tap the box says it has the keyboard: \((box.value(forKey: "hasKeyboardFocus") as? Bool).map { "\($0)" } ?? "unknown"), box \(f(box))") }
        let typed2 = up && typeIn(" again")
        let v2 = (box.value as? String) ?? ""
        Thread.sleep(forTimeInterval: 3)
        if rebuilt.exists { sawRebuilt = true }
        if failed.exists { sawFailed = true }
        print("UI-NOTE \(name): typed with the keyboard up \(typed1); after the drag the keyboard was \(downAfterDrag ? "down" : "up"); after a tap on the box it was \(up ? "up" : "DOWN")")
        // With the report off the room's words never show; the sample marker still says a rebuild happened (the keyboard
        // hold's own, as build 83 had). Printed, not failed: whether that rebuild is a fault is not agreed.
        let marked = app.descendants(matching: .any).matching(identifier: "sample-room-rebuilt").firstMatch.exists
        print("UI-NOTE \(name): the list was rebuilt at some point (the sample marker): \(marked)")
        print("UI-NOTE \(name): typed after the tap \(typed2), the box held '\(v2.suffix(24))'; rebuilt by the end \(sawRebuilt), did not load \(sawFailed)")
        shot(app, "\(name)-5-end")
        expect(!sawRebuilt, "the room said it went blank and was rebuilt")
        expect(!sawLoading && !sawFailed, "the room showed its loading or did-not-load words")
        expect(minX >= x0 - 2, "an agent's words moved left of where they started (x\(n(x0)) to x\(n(minX)))")
        expect(typed1 && v1.contains("still typing"), "the box did not take typing after the sends (it held '\(v1)')")
        expect(up, "no keyboard after a tap on the box")
        expect(typed2 && v2.contains("again"), "the box did not take typing after the drag and the tap (it held '\(v2)')")
    }

    // The room's list is given a sideways offset of 16 pt, as the chat's staging does (KOSMOS_SAMPLE_SIDEWAYS=<seconds>,
    // the lock's own probe), and an agent's words are back where they started. Not run here: the control without the
    // lock (by hand, TEST_RUNNER_KOSMOS_NOLOCK=1), where they stay 16 pt left. Two limits, each printed when met: below
    // iOS 26 the room has no lock, so nothing is checked; and the staging gives its one shift to the first list with a
    // lock that reaches a window, so if no shift was seen here the check passes having shown nothing.
    func testASidewaysShiftOfTheRoomIsPutBack() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        guard #available(iOS 26.0, *) else { print("UI-NOTE sideways: below iOS 26 the room has no lock, nothing checked"); return }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                                 "KOSMOS_SAMPLE_SIDEWAYS": "8", "KOSMOS_SAMPLE_TRACE": "1"]
        if let v = ProcessInfo.processInfo.environment["KOSMOS_NOLOCK"] { app.launchEnvironment["KOSMOS_SAMPLE_NOLOCK"] = v }
        let launched = Date()
        app.launch()
        let agentPost = words(app, "Copy for pages 1 to 8")
        guard agentPost.waitForExistence(timeout: 30) else { XCTFail("no sample posts"); return }
        Thread.sleep(forTimeInterval: 2)
        let x0 = agentPost.frame.minX
        // The shift comes 8 s after the list is found, which is after the launch: read from 1 s before that could be to 6 s after.
        var least = x0, last = x0
        while Date().timeIntervalSince(launched) < 45 {
            if agentPost.exists { let x = agentPost.frame.minX; if x.isFinite { last = x; least = min(least, x) } }
            Thread.sleep(forTimeInterval: 0.1)
            if Date().timeIntervalSince(launched) > 20, abs(last - x0) < 1 { break }
        }
        print("UI-NOTE sideways: an agent's words started at x\(n(x0)), least x seen \(n(least)), ended at x\(n(last))")
        if least > x0 - 8 { print("UI-NOTE sideways: no shifted position was read (the lock may put it back before one can be), so only the end position is shown") }
        XCTAssertEqual(last, x0, accuracy: 1, "an agent's words stayed \(n(x0 - last)) pt left of where they started")
    }
}
