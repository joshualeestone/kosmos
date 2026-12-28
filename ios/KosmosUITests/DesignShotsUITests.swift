import XCTest

// Design shots a person looks at, taken on CI's hosted Mac so no simulator has to run on a fleet Mac. Each screenshot is
// kept under a name that starts with "design-shot-"; ios/tools/export-design-shots.sh copies those out of the run's result
// and the ios workflow uploads them as the design-shots-<run>-<attempt>-<index> artifact of the "uikit list (sample board) 1/3" job (1/2 until kosmos#11896).
// Sample board only: no account, no real messages. Each check asserts that the screen it photographs is the one named, so
// a shot is never of the wrong screen, and where it presses something, what the press did; how the screen looks is the
// person's call, not this file's.
// Opt-in with TEST_RUNNER_KOSMOS_UI_PLUS=1, on the UIKit list (the list every phone draws for a chat since build 84).
final class DesignShotsUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }

    // Each pass launches with KOSMOS_SAMPLE_THEME set to light or dark. A sample launch draws no web board, so ContentView
    // applies that theme itself when it appears (a Debug build, and only a launch that sets it).
    // XCUIDevice.shared.appearance changed nothing on CI's simulators, and a shot named "dark" that came out light
    // would mislead whoever looks at it. So the kept picture is also read: the mean brightness of its top half (above
    // any keyboard, whose own appearance is the system's to choose) must be on the side its name says. On its side the
    // sign-in's number pad starts below the middle too (its frame at 226 of a 390 pt window, kosmos#11885's run).
    private func launch(_ env: [String: String], dark: Bool, room: Bool = false, chat: Bool = true,
                        arguments: [String] = []) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments += arguments
        var env = env
        env["KOSMOS_SAMPLE_THEME"] = dark ? "dark" : "light"
        if room { env["KOSMOS_SAMPLE_ROOMLIST"] = "1" }   // a sample run that names no list draws a room on the old one
        app.launchEnvironment = env
        app.launch()
        if room {
            XCTAssertTrue(app.collectionViews["room-list-uikit"].waitForExistence(timeout: 30), "the room was not drawn by the UIKit list, the one a phone draws")
        } else if chat { UIKitListArm.assertDrawn(app) }
        return app
    }

    /// The picture as a viewer shows it: its own orientation applied. A turned screen's screenshot is stored with an
    /// orientation tag, so its raw pixels are a quarter-turn round and their "top half" is a side of the screen
    /// (kosmos#11889). An upright picture is returned as it is.
    private func upright(_ image: UIImage) -> CGImage? {
        guard image.imageOrientation != .up else { return image.cgImage }
        let format = UIGraphicsImageRendererFormat.default(); format.scale = image.scale; format.opaque = true
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))   // draw() applies the orientation
        }.cgImage
    }

    /// The picture drawn into an n by n sRGB bitmap, RGBA, row by row from the top.
    private func pixels(_ cg: CGImage, _ n: Int, sharp: Bool) -> [UInt8]? {
        guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        var px = [UInt8](repeating: 0, count: n * n * 4)
        guard let ctx = CGContext(data: &px, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: space,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.interpolationQuality = sharp ? .none : .high
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: n, height: n))
        return px
    }

    /// kosmos#11889: why a picture is not the screen, or nil when it is. On its side, XCTest's app.screenshot() once
    /// filled a portrait-shaped frame into a landscape canvas: the picture was the wrong shape, and half of it was solid
    /// black where the rest of the screen should be. The shape is checked on every picture keep() takes (as a viewer
    /// shows it, against the app's window). The black band only when `band` is set, for a turned screen: a photo
    /// viewer's own black is a real part of its screen. A window with no size skips the shape check rather than failing
    /// every picture. testNotTheScreenCanSayNo shows each reason can be returned.
    /// Measured on that run's pictures: the broken ones had 26 of 48 rows solid black, the good ones none, and a dark
    /// theme's darkest sample was 15 of 255, well clear of the 3 that counts as solid black here.
    func notTheScreen(_ image: UIImage, window: CGRect, band: Bool) -> String? {
        let s = image.size   // in points, with the orientation applied
        guard s.width >= 1, s.height >= 1 else { return "it has no size" }
        if window.width >= 1, window.height >= 1, (s.width > s.height) != (window.width > window.height) {
            return "it is \(Int(s.width)) by \(Int(s.height)) for a window \(Int(window.width)) by \(Int(window.height))"
        }
        guard band else { return nil }
        let n = 48
        guard let cg = upright(image), let px = pixels(cg, n, sharp: true) else { return "it could not be read" }
        func black(_ x: Int, _ y: Int) -> Bool { let i = (y * n + x) * 4; return max(px[i], px[i + 1], px[i + 2]) <= 3 }
        let rows = (0..<n).filter { y in (0..<n).allSatisfy { black($0, y) } }.count
        let cols = (0..<n).filter { x in (0..<n).allSatisfy { black(x, $0) } }.count
        if rows > n / 5 || cols > n / 5 { return "\(rows) of \(n) rows and \(cols) of \(n) columns are solid black" }
        return nil
    }

    /// The mean brightness of the picture's top half, as a viewer shows it, 0 (black) to 1 (white): drawn into a 16 by
    /// 16 sRGB bitmap and averaged here, so no single pixel stands for the screen.
    private func brightness(_ image: UIImage) -> CGFloat? {
        guard let whole = upright(image), whole.height >= 2,
              let cg = whole.cropping(to: CGRect(x: 0, y: 0, width: whole.width, height: whole.height / 2)) else { return nil }
        let n = 16
        guard let px = pixels(cg, n, sharp: false) else { return nil }
        var sum: CGFloat = 0
        for i in 0..<(n * n) { sum += 0.2126 * CGFloat(px[i * 4]) + 0.7152 * CGFloat(px[i * 4 + 1]) + 0.0722 * CGFloat(px[i * 4 + 2]) }
        return sum / CGFloat(n * n) / 255
    }

    /// `turned`: the screen is on its side (kosmos#11889). app.screenshot() has come out broken there, so the whole
    /// screen's screenshot is tried after it, and a picture is kept only if it is the screen. Each one that is not is
    /// attached under a name that is not a design shot's, for whoever reads the failure.
    private func keep(_ app: XCUIApplication, _ name: String, dark: Bool, side: Bool = true, turned: Bool = false) {
        let w0 = app.windows.firstMatch
        let window = w0.exists ? w0.frame : .zero   // no window: the shape check is skipped, not failed
        let theme = dark ? "-dark" : "-light"
        var tries: [(String, () -> XCUIScreenshot)] = [("app", { app.screenshot() })]
        if turned { tries.append(("screen", { XCUIScreen.main.screenshot() })) }
        var why: [String] = []
        var kept: XCUIScreenshot?
        var keptFrom = ""
        for (from, take) in tries {
            let s = take()
            // Both the image XCTest hands back and the PNG bytes it exports, decoded again: the broken side pictures
            // were broken in the exported file. Whether the decode applies an orientation tag is not shown by any
            // check here; the band check also looks at columns, which catches a band in untagged pixels.
            var reason = notTheScreen(s.image, window: window, band: turned)
            if reason == nil {
                if let exported = UIImage(data: s.pngRepresentation) {
                    if let w = notTheScreen(exported, window: window, band: turned) { reason = "as exported, " + w }
                } else {
                    reason = "its PNG could not be read"
                }
            }
            guard let w = reason else { kept = s; keptFrom = from; break }
            why.append("the \(from) screenshot: \(w)")
            let bad = XCTAttachment(screenshot: s); bad.name = name + theme + "-not-the-screen-" + from; bad.lifetime = .keepAlways; add(bad)
        }
        guard let shot = kept else { return XCTFail("\(name): no screenshot is the screen (\(why.joined(separator: "; ")))") }
        if turned { print("UI-NOTE design shot \(name)\(theme): kept the \(keptFrom) screenshot\(why.isEmpty ? "" : " (\(why.joined(separator: "; ")))")") }
        let a = XCTAttachment(screenshot: shot); a.name = "design-shot-" + name + (dark ? "-dark" : "-light"); a.lifetime = .keepAlways; add(a)
        guard let b = brightness(shot.image) else { return XCTFail("\(name): the picture could not be read") }
        print("UI-NOTE design shot \(a.name ?? name): mean brightness of the top half \(b)")
        // One cut at the middle: a picture is either on the side its name says or it is not.
        guard side else { return }
        if dark { XCTAssertLessThan(b, 0.5, "\(name): the picture named dark is not dark (mean brightness \(b))") }
        else { XCTAssertGreaterThan(b, 0.5, "\(name): the picture named light is not light (mean brightness \(b))") }
    }

    private func gate() throws {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
    }

    // kosmos#7348 (Josh's eye): the room kept under the newest message once a direct message has been sent and has settled,
    // with the keyboard up, in light and in dark.
    func testASentDirectMessage() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"], dark: dark)
            let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
            XCTAssertTrue(box.waitForExistence(timeout: 30), "no message box")
            box.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
            box.typeText("Sounds good, thank you.")
            let send = app.buttons["composer-send"]
            XCTAssertTrue(send.waitForExistence(timeout: 5), "no send button")
            send.tap()
            // A chat row is one accessibility element with a label, not static text, so look in every kind (as TenSends does).
            // In the chat's list only: an app-wide match can find a copy of the words outside it.
            let sent = app.collectionViews["chat-list-uikit"].descendants(matching: .any)
                .matching(NSPredicate(format: "label CONTAINS %@", "Sounds good, thank you.")).firstMatch
            XCTAssertTrue(sent.waitForExistence(timeout: 15), "the sent message is not in the chat")
            // Settled: the pending bubble has gone (the Mac's own row has replaced it) and the box is empty again.
            let pending = app.descendants(matching: .any).matching(identifier: "pending-send").firstMatch
            let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: pending)
            XCTAssertEqual(XCTWaiter.wait(for: [gone], timeout: 30), .completed, "the send never settled, so this would be a shot of a pending message")
            XCTAssertTrue(app.buttons["Dictate a message"].waitForExistence(timeout: 5), "the box did not empty after the send")
            Thread.sleep(forTimeInterval: 1.0)   // any move the settle makes has finished
            XCTAssertTrue(sent.exists && sent.isHittable, "the sent message is not on screen after the send settled")
            XCTAssertTrue(app.keyboards.firstMatch.exists, "the keyboard went with the send, so this would be a shot without it")
            keep(app, "7348-sent-dm", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11478: `/giphy high five` sent from a chat's box opens the preview only this phone shows, above the box, with
    // Send, Shuffle and Cancel. The GIF is the sample's own drawing (KOSMOS_SAMPLE_GIPHY), so no Mac and no GIPHY.
    func testGiphyPreviewAboveTheBox() throws {
        try gate()
        // kosmos#11505 (Mona Lisa, 12-18): the largest text size too, where the three buttons stack, so its picture shows
        // whether the card still fits above the keyboard.
        for (dark, largest) in [(false, false), (true, false), (false, true)] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_GIPHY": "1"], dark: dark,
                             arguments: largest ? ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"] : [])
            let box = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
            XCTAssertTrue(box.waitForExistence(timeout: 30), "no message box")
            box.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
            box.typeText("/giphy high five")
            let send = app.buttons["composer-send"]
            XCTAssertTrue(send.waitForExistence(timeout: 5), "no send button")
            send.tap()
            let only = app.staticTexts["Only you can see this"]
            XCTAssertTrue(only.waitForExistence(timeout: 10), "the preview did not open")
            XCTAssertTrue(app.buttons["giphy-send"].exists && app.buttons["giphy-shuffle"].exists && app.buttons["giphy-cancel"].exists, "the preview's three buttons")
            // kosmos#11505: GIPHY's mark (its words for VoiceOver) and the creator's credit, as the computer shows them.
            let mark = app.descendants(matching: .any)["giphy-attribution"]
            XCTAssertTrue(mark.exists && mark.label == "Powered by GIPHY", "GIPHY's mark, read as its words")
            XCTAssertEqual(app.staticTexts["giphy-creator"].label, "by sample-creator", "the creator's credit")
            let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isEnabled == true"), object: app.buttons["giphy-send"])
            XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 10), .completed, "Send waits for a picture that never came")
            let posted = app.collectionViews["chat-list-uikit"].descendants(matching: .any)
                .matching(NSPredicate(format: "label CONTAINS %@", "/giphy")).firstMatch
            XCTAssertFalse(posted.exists, "the command was posted as a message")
            // The chat's blank check reports within about 2 s of its last row leaving (Board.diagCheckWaits, then blankConfirm):
            // the preview and the keyboard leave the list no room for a row, which is not a blank (12-18's shot showed it as one).
            Thread.sleep(forTimeInterval: 3.0)
            XCTAssertFalse(app.buttons["chat-diag-dismiss"].exists, "the open preview was reported as a chat that did not draw")
            // Mona's review (12-18), measured here rather than reasoned from the button styles' padding: 44 pt buttons, and the
            // smaller picture while the keyboard is up.
            for id in ["giphy-send", "giphy-shuffle", "giphy-cancel"] {
                XCTAssertGreaterThanOrEqual(app.buttons[id].frame.height, 44, "\(id) is under 44 pt tall")
            }
            let pic = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'GIF for' OR label BEGINSWITH 'GIF: '")).firstMatch
            XCTAssertTrue(pic.exists, "no picture in the preview")
            guard largest else {
                XCTAssertLessThanOrEqual(pic.frame.height, 96.5, "the picture is over 96 pt tall with the keyboard up")
                // The control for the largest pass's "not drawn": at the ordinary size the line is drawn as text.
                XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Showing a GIF'")).firstMatch.exists,
                              "the line under the buttons is not drawn at the ordinary size")
                keep(app, "11478-giphy-preview", dark: dark)
                app.terminate()
                continue
            }
            // kosmos#11505 (Mona Lisa, 12-18), at the largest size: the keyboard went away as the preview opened, the GIF is in
            // view above Send, and "Showing a GIF for ..." (which repeats the buttons) is not drawn.
            let away = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: app.keyboards.firstMatch)
            XCTAssertEqual(XCTWaiter.wait(for: [away], timeout: 5), .completed, "the keyboard stayed up at the largest text size")
            // The bottom of the conversation's header (its bar, and the name in it), measured rather than guessed per phone.
            let header = max(app.navigationBars.firstMatch.frame.maxY, app.buttons["chat-title"].frame.maxY)
            XCTAssertGreaterThan(header, 0, "no conversation header to measure from")
            // What is in view ends at Send's top, or, when the card opened scrolling (allowed at this size), at the scroll area's
            // bottom, which sits a gap above Send: XCUITest does not clip a frame to its scroll view.
            let sendTop = app.buttons["giphy-send"].frame.minY
            let scroll = app.descendants(matching: .any)["giphy-scroll"]
            let visibleBottom = scroll.exists ? min(sendTop, scroll.frame.maxY) : sendTop
            XCTAssertGreaterThanOrEqual(pic.frame.minY, header, "the GIF starts above the screen")
            XCTAssertLessThanOrEqual(pic.frame.maxY, visibleBottom, "the GIF reaches below what is in view above Send")
            XCTAssertGreaterThanOrEqual(pic.frame.height, 71.5, "the GIF is under 72 pt at the largest size")   // Mona Lisa, 12-19 (a 4:3 sample)
            XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Showing a GIF'")).firstMatch.exists,
                           "the line repeating the buttons is drawn at the largest size")
            XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Showing a GIF'")).firstMatch.exists,
                          "the line repeating the buttons is gone for VoiceOver too, not only from the screen")
            // Mona Lisa (12-19): the credit and GIPHY's mark are in view with the GIF as the card opens, above Send.
            for (what, el) in [("the creator line", app.staticTexts["giphy-creator"]),
                               ("GIPHY's mark", app.descendants(matching: .any)["giphy-attribution"])] {
                XCTAssertTrue(el.exists, "\(what) is missing at the largest size")
                XCTAssertGreaterThanOrEqual(el.frame.minY, header, "\(what) starts above the screen")
                XCTAssertLessThanOrEqual(el.frame.maxY, visibleBottom, "\(what) is not in view above Send as the card opens")
            }
            // The card may open scrolling at this size on any phone, with the GIF, the credit and the mark in view above Send
            // (asserted above): Mona Lisa ruled that fine to ship (m16827, 12-19). The CI phone (taller than an SE) opened it
            // scrolling too (run 50497783760, with every check above passing), so "a taller phone opens it whole" is not asserted.
            keep(app, "11478-giphy-preview-largest", dark: dark)
            // A tap on the box brings the keyboard back; the card then scrolls above its buttons, which stay whole above the box.
            box.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "the keyboard did not come back")
            Thread.sleep(forTimeInterval: 1.0)
            for id in ["giphy-send", "giphy-shuffle", "giphy-cancel"] {
                let b = app.buttons[id].frame
                XCTAssertGreaterThanOrEqual(b.height, 44, "\(id) is under 44 pt tall")
                XCTAssertGreaterThanOrEqual(b.minY, header, "\(id) is above the screen with the keyboard back")
                XCTAssertLessThanOrEqual(b.maxY, box.frame.minY + 0.5, "\(id) is behind the box with the keyboard back")
            }
            // With the keyboard back the card scrolls on every phone (the CI phone already scrolls with it away, run 50497783760).
            // This also shows the scroll area is found by its identifier, which the in-view bound above relies on: lost, the bound
            // would quietly fall back to Send's top.
            XCTAssertTrue(app.descendants(matching: .any)["giphy-scroll"].exists, "the card is not scrolling with the keyboard back")
            XCTAssertGreaterThanOrEqual(pic.frame.height, 71.5, "the GIF is under 72 pt in the scrolling card")
            keep(app, "11478-giphy-preview-largest-typing", dark: dark)
            app.terminate()
        }
    }

    // kosmos#8058 (Josh 11-05): a file in a chat while it loads shows the simple dots, not the big Kosmos loader.
    // KOSMOS_SAMPLE_FILESTATE=loading leaves the first file card as a tap would, so the wait can be photographed.
    func testAFileLoadingInAChat() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "cleo", "KOSMOS_SAMPLE_FILESTATE": "loading"], dark: dark)
            let card = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Launch checklist.pdf'")).firstMatch
            // The chat opens at its newest message and the file is in its first: on a short screen the card can be above
            // the top, where this list has no row for it. One pull down brings the start of the chat on screen.
            if !card.waitForExistence(timeout: 15) { app.swipeDown() }
            XCTAssertTrue(card.waitForExistence(timeout: 15), "the file's card is not in Cleo's chat, so this would be a shot of no file")
            // The card's name is the same in every state; only its spoken value says it is loading (ChatFiles: "Opening").
            let loading = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == 'Opening'"), object: card)
            XCTAssertEqual(XCTWaiter.wait(for: [loading], timeout: 10), .completed,
                           "the file's card is not loading (its value reads \(String(describing: card.value))), so this would be a shot of a file that is not loading")
            XCTAssertTrue(card.isHittable, "the loading card is not on screen")
            Thread.sleep(forTimeInterval: 1.0)   // the dots have drawn
            keep(app, "8058-file-loading", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11267 (Josh 12-16): a message with several photos, and the viewer that swipes between them ("2 of 5", then the
    // next one after a swipe), in light and in dark.
    func testAMessagesFilesSwiped() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "cleo", "KOSMOS_SAMPLE_PHOTOS": "1"], dark: dark)
            let card = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Venue 2.jpg'")).firstMatch
            if !card.waitForExistence(timeout: 15) { app.swipeDown() }
            XCTAssertTrue(card.waitForExistence(timeout: 15), "Venue 2.jpg's card is not in Cleo's chat, so this would be a shot of no message")
            Thread.sleep(forTimeInterval: 1.0)   // the photos' small pictures have drawn
            keep(app, "11267-message-photos", dark: dark)
            card.tap()
            let place = { (w: String) in app.descendants(matching: .any).matching(NSPredicate(format: "label == %@ OR label BEGINSWITH %@", w, w + ",")).firstMatch }
            XCTAssertTrue(place("2 of 5").waitForExistence(timeout: 20), "the viewer did not open saying 2 of 5")
            Thread.sleep(forTimeInterval: 1.0)
            // Quick Look shows a photo on black in light and dark alike, so these two are not checked for their side.
            keep(app, "11267-viewer-2-of-5", dark: dark, side: false)
            QuickLookPage.next(app)
            XCTAssertTrue(place("3 of 5").waitForExistence(timeout: 10), "a drag left did not go to 3 of 5")
            Thread.sleep(forTimeInterval: 1.5)
            keep(app, "11267-viewer-3-of-5", dark: dark, side: false)
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()   // its bars, with Quick Look's own title
            Thread.sleep(forTimeInterval: 1.0)
            keep(app, "11267-viewer-bars", dark: dark, side: false)
            app.terminate()
        }
    }

    // kosmos#9863 (gap 3): what a project room says when its own reads start failing under it. KOSMOS_SAMPLE_ROOM_READFAIL=1
    // lets the first read land and fails every later one, so the posts stay and the line under them appears. The posts must
    // still be there with the line, or this would be a shot of an emptied room.
    func testARoomThatCannotBeRead() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                              "KOSMOS_SAMPLE_ROOM_READFAIL": "1"], dark: dark, room: true)
            // Any element, as RoomAlsoAnswersUITests finds it: a post can be one combined element.
            let post = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS '9 to 12 when they land'")).firstMatch
            XCTAssertTrue(post.waitForExistence(timeout: 30), "the room's posts are not showing")
            let line = app.staticTexts["We cannot read this room right now. What is shown may be behind."]
            // A row added under the last post. If the room did not stay at its end the row is below the screen, where this
            // list has none for it: one push up brings the end on screen.
            if !line.waitForExistence(timeout: 15) { app.swipeUp() }
            XCTAssertTrue(line.waitForExistence(timeout: 15), "the room never said it could not be read, so this would be a shot of a room that reads fine")
            XCTAssertTrue(line.isHittable, "the line is not on screen")
            XCTAssertTrue(post.exists, "the posts went when the read failed")
            Thread.sleep(forTimeInterval: 1.0)   // any move the new row makes has finished
            keep(app, "9863-room-cannot-be-read", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11129: a room's pinned strip (KOSMOS_SAMPLE_PINS=1: Cleo's kick-off as the status, and a next step whose post
    // has gone), then the Undo line after Unpin.
    func testARoomWithPins() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                              "KOSMOS_SAMPLE_PINS": "1"], dark: dark, room: true)
            let unpin = app.buttons["Unpin Status"]
            XCTAssertTrue(unpin.waitForExistence(timeout: 30), "the pinned strip is not showing")
            XCTAssertTrue(app.staticTexts["The pinned message is no longer in this room."].exists, "the pin whose post has gone is not showing")
            Thread.sleep(forTimeInterval: 1.0)
            keep(app, "11129-room-pins", dark: dark)
            unpin.tap()
            let undo = app.buttons["Undo unpin Status"]
            XCTAssertTrue(undo.waitForExistence(timeout: 10), "Unpin offered no Undo")
            keep(app, "11129-room-unpinned", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11129: a room post's long-press sheet with Pin to the top, and its last row can be tapped. KOSMOS_SAMPLE_SHEET=own
    // opens it on the person's own post (kosmos#11700: on the first post to appear, an agent's under the 27.2 SDK, it had no
    // Delete and no Block).
    func testARoomPostSheetWithPin() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                              "KOSMOS_SAMPLE_SHEET": "own"], dark: dark, room: true)
            let pin = app.buttons["Pin to the top"]
            XCTAssertTrue(pin.waitForExistence(timeout: 30),
                          "the sheet did not open with Pin to the top (KOSMOS_SAMPLE_SHEET=own opens it only on a post the person can delete)")
            // The sheet's last row on the person's own post is Delete, and it must be tappable, which it is not when the
            // sheet's height leaves out a row (smallHeight).
            let delete = app.buttons["Delete message"]
            XCTAssertTrue(delete.waitForExistence(timeout: 5), "the sheet on the person's own post has no Delete")
            XCTAssertTrue(delete.isHittable, "the sheet's last row cannot be tapped")
            Thread.sleep(forTimeInterval: 1.0)   // the sheet has finished rising
            keep(app, "11129-room-sheet", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11129 (the direct half): a conversation's current decision. KOSMOS_SAMPLE_DMPIN=1 pins Dana's newest reply, so
    // the strip shows closed, then opened (which goes to the message and rings it), then after Unpin with its Undo.
    func testADirectConversationPin() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_DMPIN": "1"], dark: dark)
            let unpin = app.buttons["Unpin the current decision"]
            XCTAssertTrue(unpin.waitForExistence(timeout: 30), "the current decision is not showing")
            XCTAssertTrue(app.staticTexts["Current decision"].exists, "the strip has no heading")
            XCTAssertTrue(app.staticTexts["pinned by you"].exists, "the strip does not say who pinned it")
            Thread.sleep(forTimeInterval: 1.0)
            keep(app, "11129-dm-pin", dark: dark)
            let line = app.buttons["dm-pin-line"]
            XCTAssertTrue(line.waitForExistence(timeout: 5), "the decision's line is not a button")
            line.tap()
            Thread.sleep(forTimeInterval: 0.6)   // opened, and the ring is on (it lasts 1.8 s)
            keep(app, "11129-dm-pin-open", dark: dark)
            unpin.tap()
            let undo = app.buttons["Undo unpin the current decision"]
            XCTAssertTrue(undo.waitForExistence(timeout: 10), "Unpin offered no Undo")
            XCTAssertTrue(app.staticTexts["Unpinned the current decision."].exists, "the strip does not say it was unpinned")
            keep(app, "11129-dm-unpinned", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11129: a direct message's long-press sheet, whose Pin row says the direct chat's words.
    func testADirectMessageSheetWithPin() throws {
        try gate()
        for dark in [false, true] {
            // KOSMOS_SAMPLE_DMPIN: only the pin shots' sample takes pins, so the sheet offers Pin.
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_SHEET": "1",
                              "KOSMOS_SAMPLE_DMPIN": "1"], dark: dark)
            let pin = app.buttons["Pin as the current decision"]
            XCTAssertTrue(pin.waitForExistence(timeout: 30), "the sheet did not open with Pin as the current decision")
            XCTAssertFalse(app.buttons["Pin to the top"].exists, "the direct chat's sheet says the room's words")
            let copy = app.buttons["Copy text"]
            XCTAssertTrue(copy.waitForExistence(timeout: 5) && copy.isHittable, "the sheet's last row is not on screen")
            Thread.sleep(forTimeInterval: 1.0)
            keep(app, "11129-dm-sheet", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11485: a muted agent, for the design review: its chat's "..." menu open on Unmute notifications, and the Agents
    // list with its row's bell-slash (another agent's row has none). TitleMenuUITests checks the same in the plain arm of the
    // suite, which exports no shots, so this is where they are kept.
    func testAMutedAgent() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_MUTED": "dana"], dark: dark)
            let more = BarMenu.chatMore(app)
            XCTAssertTrue(more.waitForExistence(timeout: 30), "the sample chat did not open")
            more.tap()
            XCTAssertTrue(app.buttons["Unmute notifications"].waitForExistence(timeout: 5), "a muted agent's menu has no Unmute notifications")
            Thread.sleep(forTimeInterval: 1.0)
            keep(app, "11485-muted-menu", dark: dark, side: false)   // the open menu dims the chat, so the top half is not the theme's
            app.terminate()
            let list = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_MUTED": "dana"], dark: dark, chat: false)
            let rows = list.collectionViews.matching(identifier: "agents-list").firstMatch
            let dana = rows.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Dana")).firstMatch
            XCTAssertTrue(dana.waitForExistence(timeout: 30) && dana.label.contains("notifications muted"), "Dana's row does not say it is muted")
            Thread.sleep(forTimeInterval: 1.0)
            keep(list, "11485-muted-list", dark: dark)
            list.terminate()
        }
    }

    // kosmos#11129: Pin tapped on the long-press sheet, in a room and in a direct conversation: the strip shows the pin, and
    // Undo puts back what Unpin took off.
    func testPinTapped() throws {
        try gate()
        let room = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                           "KOSMOS_SAMPLE_SHEET": "1"], dark: false, room: true)
        let pin = room.buttons["Pin to the top"]
        XCTAssertTrue(pin.waitForExistence(timeout: 30), "the sheet did not open with Pin to the top")
        XCTAssertFalse(room.buttons["Unpin Status"].exists, "CONTROL: a pin was there before one was made")
        pin.tap()
        let unpin = room.buttons["Unpin Status"]
        XCTAssertTrue(unpin.waitForExistence(timeout: 10), "Pin to the top put no pin in the strip")
        Thread.sleep(forTimeInterval: 1.0)   // the sheet has gone
        keep(room, "11129-room-pin-tapped", dark: false)
        unpin.tap()
        let undo = room.buttons["Undo unpin Status"]
        XCTAssertTrue(undo.waitForExistence(timeout: 10), "Unpin offered no Undo")
        XCTAssertFalse(unpin.exists, "Unpin left the pin up")
        undo.tap()
        XCTAssertTrue(unpin.waitForExistence(timeout: 10), "Undo did not put the pin back")
        room.terminate()

        let dm = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_SHEET": "1",
                         "KOSMOS_SAMPLE_DMPIN": "none"], dark: false)
        let decide = dm.buttons["Pin as the current decision"]
        XCTAssertTrue(decide.waitForExistence(timeout: 30), "the sheet did not open with Pin as the current decision")
        let off = dm.buttons["Unpin the current decision"]
        XCTAssertFalse(off.exists, "CONTROL: a decision was pinned before one was made")
        decide.tap()
        XCTAssertTrue(dm.buttons["dm-pin-line"].waitForExistence(timeout: 10), "no current decision after the tap")
        Thread.sleep(forTimeInterval: 1.0)   // the sheet has gone
        keep(dm, "11129-dm-pin-tapped", dark: false)
        off.tap()
        let back = dm.buttons["Undo unpin the current decision"]
        XCTAssertTrue(back.waitForExistence(timeout: 10), "Unpin offered no Undo in the chat")
        XCTAssertFalse(off.exists, "Unpin left the decision up")
        back.tap()
        XCTAssertTrue(off.waitForExistence(timeout: 10), "Undo did not put the decision back")
        dm.terminate()
    }

    // kosmos#10153: a project whose repeating task waits on the person for a missed run says Missed run on its row, above
    // Paused (the sample's Website is paused). CONTROL: the same row on the plain sample says Paused and no Missed run.
    func testAProjectSaysMissedRun() throws {
        try gate()
        for (missed, dark) in [(true, false), (true, true), (false, false)] {
            var env = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects"]
            if missed { env["KOSMOS_SAMPLE_MISSED"] = "left" }
            let app = launch(env, dark: dark, chat: false)
            let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Website'")).firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 30), "the sample projects did not show")
            XCTAssertEqual(row.label.contains("Missed run"), missed, "the Website row reads: \(row.label)")
            XCTAssertEqual(row.label.contains("Paused"), !missed, "the Website row reads: \(row.label)")
            let rows = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Missed run'")).count
            XCTAssertEqual(rows, missed ? 1 : 0, "Missed run is on \(rows) rows")
            keep(app, missed ? "10153-project-missed-run" : "10153-project-plain", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11550: the two main buttons shown outside the tabs wear the app's ink, not system blue: near black in light,
    // near white in dark. System blue is in the middle in both, so each bound also goes red on the old fill.
    func testMainButtonsOutsideTheTabs() throws {
        try gate()
        for (name, title, key) in [("invite", "Share your invite link", "KOSMOS_SAMPLE_INVITE"), ("locked", "Unlock", "KOSMOS_SAMPLE_LOCKED")] {
            for dark in [false, true] {
                let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", key: "1"], dark: dark, chat: false)
                let button = app.buttons[title]
                XCTAssertTrue(button.waitForExistence(timeout: 30), "\(title) did not show")
                Thread.sleep(forTimeInterval: 1.5)   // the sheet has come to rest
                keep(app, "11550-\(name)", dark: dark)
                guard let b = brightness(button.screenshot().image) else { return XCTFail("\(title): the button could not be read") }
                print("UI-NOTE 11550 \(name) \(dark ? "dark" : "light"): mean brightness of the button's top half \(b)")
                if dark { XCTAssertGreaterThan(b, 0.65, "\(title) is not the light ink in dark (\(b))") }
                else { XCTAssertLessThan(b, 0.38, "\(title) is not the dark ink in light (\(b))") }
                app.terminate()
            }
        }
    }

    private func missedRuns(_ mode: String, largest: Bool = false, dark: Bool = false) -> XCUIApplication {
        let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "tasks", "KOSMOS_SAMPLE_MISSED": mode], dark: dark,
                         chat: false, arguments: ["-kosmos.app.tasksTab", "YES"]
                             + (largest ? ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"] : []))
        XCTAssertTrue(app.descendants(matching: .any)["Needs you, 9"].waitForExistence(timeout: 30), "CONTROL: the sample does not start with nine tasks that need the person")
        if !largest { XCTAssertTrue(leaveIt(app, 28).exists, "the Tasks list is not showing its missed runs") }   // below the screen at the largest text
        return app
    }
    /// The line's whole frame between the bar's buttons and the middle of the screen: the scroll puts it at the top. isHittable alone said yes to a line hidden behind the bar.
    private func inView(_ app: XCUIApplication, _ words: String) -> Bool {
        let line = app.staticTexts[words], bar = app.buttons["New task"]
        XCTAssertTrue(bar.exists, "CONTROL: the bar's New task button is not there to measure against")
        guard line.exists else { return false }
        return line.frame.minY >= bar.frame.maxY && line.frame.maxY <= app.frame.midY
    }
    /// Up to 15 s for the answer to come into view, then a moment for the scroll to end and the list to be read again.
    private func settle(_ app: XCUIApplication, _ words: String) {
        let end = Date().addingTimeInterval(15)
        while !inView(app, words) && Date() < end { Thread.sleep(forTimeInterval: 0.5) }
        Thread.sleep(forTimeInterval: 2.0)
    }
    private func leaveIt(_ app: XCUIApplication, _ n: Int) -> XCUIElement { app.buttons["Leave it: task \(n) of Website, for its next run"] }

    // kosmos#11028 and kosmos#10161: Leave it on a run missed while Kosmos was off, on the oldest row, which has to be
    // scrolled to (the list is newest first). Refused (no answer came): the line that says so is brought into view and the row
    // stays. Left: the line says so and the row leaves Needs Your Decision.
    func testLeaveItOnAScrolledRow() throws {
        try gate()
        for dark in [false, true] {
            for (mode, words) in [("refused", "We could not reach Kosmos, so nothing was changed."), ("left", "Left task 21 for its next run.")] {
                let app = missedRuns(mode, dark: dark)
                let newest = leaveIt(app, 28), oldest = leaveIt(app, 21)
                XCTAssertFalse(oldest.exists && oldest.isHittable, "CONTROL: the oldest missed run is on screen before any scroll")
                for _ in 0..<12 where !(oldest.exists && oldest.isHittable) { app.swipeUp(velocity: .slow) }
                XCTAssertTrue(oldest.exists && oldest.isHittable, "the oldest missed run could not be scrolled to")
                XCTAssertFalse(newest.exists && newest.isHittable, "CONTROL: the list's top is still on screen")
                keep(app, "11028-leave-\(mode)-before", dark: dark)
                Thread.sleep(forTimeInterval: 1.5)   // the list has stopped moving: a press on a moving list only stops it
                oldest.tap()
                settle(app, words)
                keep(app, "11028-leave-\(mode)-after", dark: dark)
                XCTAssertTrue(inView(app, words), "Leave it's line is not on screen (\(mode))")
                let count = mode == "refused" ? 9 : 8
                XCTAssertTrue(app.descendants(matching: .any)["Needs you, \(count)"].exists, "Needs you is not \(count) after Leave it (\(mode))")
                app.terminate()
            }
        }
    }

    // kosmos#11028: the same at the largest text, where one row is taller than the phone.
    func testLeaveItsAnswerAtTheLargestText() throws {
        try gate()
        for dark in [false, true] {
            let app = missedRuns("refused", largest: true, dark: dark)
            let oldest = leaveIt(app, 21)
            for _ in 0..<40 where !(oldest.exists && oldest.isHittable) { app.swipeUp() }
            XCTAssertTrue(oldest.exists && oldest.isHittable, "the oldest missed run could not be scrolled to")
            keep(app, "11028-leave-largest-before", dark: dark)
            Thread.sleep(forTimeInterval: 1.5)
            oldest.tap()
            settle(app, "We could not reach Kosmos, so nothing was changed.")
            keep(app, "11028-leave-largest-after", dark: dark)
            XCTAssertTrue(inView(app, "We could not reach Kosmos, so nothing was changed."), "Leave it's line is not on screen at the largest text")
            app.terminate()
        }
    }

    // kosmos#10858 (Josh 12-18, as #11466) and kosmos#11470: the person's post still held for Dana says nothing of the wait,
    // and their post from the day before, never given to Eli, says so under it. A post is one combined element, so its
    // label carries every line under it; the missed line on the earlier post is the control that this reading finds one.
    // The line once drawn under the box after posting is covered by the room logic tests, not by these pictures.
    func testARoomPostSaysOnlyWhoItNeverReached() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue",
                              "KOSMOS_SAMPLE_ROOM_MISSED": "1"], dark: dark, room: true)
            let list = app.collectionViews["room-list-uikit"]
            func post(_ words: String) -> XCUIElement {
                list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
            }
            let held = post("9 to 12 when they land")
            XCTAssertTrue(held.waitForExistence(timeout: 30), "the person's held post is not showing")
            for words in ["has not got it", "passes it on", "waiting", "has not answered", "did not reach"] {
                XCTAssertFalse(held.label.localizedCaseInsensitiveContains(words), "the post still held for Dana says \"\(words)\": \(held.label)")
            }
            Thread.sleep(forTimeInterval: 1.0)
            XCTAssertTrue(held.isHittable, "the held post is not on screen, so this would be a shot without it")
            keep(app, "10858-room-post-held-says-nothing", dark: dark)
            let missed = post("last spring's prices")
            for _ in 0..<4 where !(missed.exists && missed.isHittable) { list.swipeDown() }
            XCTAssertTrue(missed.waitForExistence(timeout: 10), "the earlier post is not showing")
            XCTAssertTrue(missed.label.contains("This did not reach Eli within a day. Post it again if it still matters."),
                          "CONTROL: the post never given to Eli does not say so: \(missed.label)")
            Thread.sleep(forTimeInterval: 1.0)
            XCTAssertTrue(missed.isHittable, "the earlier post is not on screen, so this would be a shot without it")
            keep(app, "11470-room-post-missed", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11466 (Josh 12-18): a message the Mac holds to send by itself says nothing under it. A row is one accessibility
    // element (ChatBubble.spokenLabel) whose label ends with the message's words when no note follows them, so the held
    // row's label must end with its words; the undelivered message above it, whose label ends "message failed to
    // deliver", is the control that a note does reach the label. The reason text is drawn only under such a note, so the
    // same check covers it.
    func testAHeldMessageAddsNoNoteToItsLabel() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_HELD_DM": "1"], dark: dark)
            let list = app.collectionViews["chat-list-uikit"]
            func shown(_ words: String) -> XCUIElement {
                list.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", words)).firstMatch
            }
            let held = shown("And add the new logo to the footer.")
            XCTAssertTrue(held.waitForExistence(timeout: 30), "the held message is not in Dana's chat")
            XCTAssertTrue(shown("Can you resize the banner too?").exists, "CONTROL: the undelivered message is not in Dana's chat")
            XCTAssertTrue(shown("Message failed to deliver").waitForExistence(timeout: 10),
                          "CONTROL: the undelivered message has no failed line, so a missing note would prove nothing")
            XCTAssertTrue(held.label.hasSuffix("And add the new logo to the footer."), "the held message has a note after its words: \(held.label)")
            Thread.sleep(forTimeInterval: 1.0)
            XCTAssertTrue(held.isHittable && shown("Message failed to deliver").isHittable,
                          "the held message or the undelivered one is not on screen, so this would be a shot without it")
            keep(app, "11466-held-shows-nothing", dark: dark)
            app.terminate()
        }
    }

    // kosmos#10161: a pull to refresh lays the list out from the read it just made, so a task left on another screen leaves
    // Needs Your Decision.
    func testAPullLaysOutTheNewRead() throws {
        try gate()
        let app = missedRuns("pulled")
        let top = app.staticTexts["Needs Your Decision"]
        XCTAssertTrue(top.exists, "the group's heading is not showing")
        let from = top.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let eight = app.descendants(matching: .any)["Needs you, 8"]
        // DotsRefreshUITests' drag: slow, and held. One only: a list drawn from the read before would be right after a second.
        from.press(forDuration: 0.05, thenDragTo: from.withOffset(CGVector(dx: 0, dy: 320)), withVelocity: .slow, thenHoldForDuration: 0.3)
        XCTAssertTrue(eight.waitForExistence(timeout: 15), "the pull did not lay the list out from its own read")
        XCTAssertFalse(leaveIt(app, 28).exists, "a task back on its schedule is still offered Leave it")
        keep(app, "10161-pulled", dark: false)
        app.terminate()
    }

    // kosmos#10691: what the person sees on the 5th open. ReviewAskUITests holds when the app asks; Apple's sheet is another
    // process's, so this keeps the whole screen for a person to look at.
    func testTheRatingAsk() throws {
        try gate()
        let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_REVIEW_OPENS": "4"], dark: false, chat: false)
        XCTAssertTrue(app.descendants(matching: .any)["sample-review-asked"].waitForExistence(timeout: 40), "the 5th open did not ask")
        Thread.sleep(forTimeInterval: 4.0)   // Apple's sheet comes up in its own time
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = "design-shot-10691-rating-ask-light"; a.lifetime = .keepAlways; add(a)
        XCTAssertTrue(app.buttons["Not Now"].exists, "Apple's sheet is not up")
        app.terminate()
    }

    // kosmos#11662: the sign-in screen's email step of a copy restored onto another phone, with the line that says why it
    // is signed out (the DEBUG "newphone" sample). Light only, as #11662 asked; since kosmos#10937 the sample theme is
    // applied on the sign-in's sample screens too, and keep() still fails the picture if it is not light.
    func testTheNewPhoneNoteOnSignIn() throws {
        try gate()
        let app = launch(["KOSMOS_SAMPLE_SIGNIN": "newphone"], dark: false, chat: false)
        let note = app.staticTexts["signin-new-phone"]
        XCTAssertTrue(note.waitForExistence(timeout: 30), "the sign-in screen does not show the new-phone note")
        XCTAssertTrue(app.textFields["Email address"].exists, "the note is not on the email step")
        keep(app, "11662-signin-new-phone", dark: false)
        app.terminate()
    }

    // kosmos#10724: a built repeating task's page with Accept the build beside Mark as done, then the page after the press
    // (the board's words that it keeps repeating). TaskPageActionsUITests holds what the press sends; this keeps the two
    // screens for a person's eye, light and dark.
    func testAcceptTheBuildBeforeAndAfter() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1"], dark: dark, chat: false)
            let tasks = app.tabBars.buttons["Tasks"]
            XCTAssertTrue(tasks.waitForExistence(timeout: 30), "no Tasks tab")
            tasks.tap()
            XCTAssertTrue(app.staticTexts.firstMatch.waitForExistence(timeout: 20), "the Tasks list did not draw")
            let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Pages 1 to 8")).firstMatch
            untilDone(20, { row.exists && row.isHittable }) { dragList(app) }
            XCTAssertTrue(row.exists && row.isHittable, "no sample task 4 on Tasks")
            row.tap()
            XCTAssertTrue(app.navigationBars["Task 4"].waitForExistence(timeout: 20), "task 4's page did not open")
            XCTAssertTrue(app.buttons["Edit title or detail"].waitForExistence(timeout: 20), "task 4's page did not draw")
            let accept = app.buttons["taskpage.accept"]
            untilDone(12, { accept.exists && accept.isHittable && app.buttons["Mark as done"].isHittable }) { dragList(app) }
            XCTAssertTrue(accept.exists && accept.isHittable && app.buttons["Mark as done"].isHittable, "no Accept the build beside Mark as done")
            keep(app, "10724-accept-the-build", dark: dark)
            accept.tap()
            let accepted = app.staticTexts["Build accepted. Task 4 keeps repeating."]
            XCTAssertTrue(accepted.waitForExistence(timeout: 20) && accepted.isHittable, "no words on screen after the accept")
            XCTAssertTrue(accept.waitForNonExistence(timeout: 10), "Accept the build is still offered after the accept")
            keep(app, "10724-build-accepted", dark: dark)
            app.terminate()
        }
    }

    // kosmos#10514: the native Automation screen of a board held after a restore (KOSMOS_SAMPLE_RESTORE=1): at the
    // foot of the Community box, the board's sentence and where Start again is. CommunityRestoreUITests holds the words and their
    // control; this keeps the screen, light and dark.
    func testCommunityHeldAfterARestore() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "account",
                              "KOSMOS_SAMPLE_RESTORE": "1"], dark: dark, chat: false)
            let row = app.buttons["settings-automation"]
            untilDone(20, { row.exists && row.isHittable }) { dragList(app) }
            XCTAssertTrue(row.exists && row.isHittable, "no Automation row in Settings")
            row.tap()
            XCTAssertTrue(app.navigationBars["Automation"].waitForExistence(timeout: 10), "the native Automation screen did not open")
            XCTAssertTrue(app.switches["automation-autoSave-on"].waitForExistence(timeout: 10), "the Automation screen did not draw")
            // The foot of the Community box: its posts fold above the lines and the Language box below them, all on
            // screen, so the picture shows whose footer they are (CommunityRestoreUITests checks the order).
            XCTAssertTrue(showFootOfCommunity(app), "the Community box's last row and the Language box are not both on screen")
            let any = app.descendants(matching: .any)
            let said = any.matching(NSPredicate(format: "label BEGINSWITH %@", "This Kosmos came back from a backup without its community sign-in")).firstMatch
            let pointer = any.matching(NSPredicate(format: "label == %@", "Start again is in Settings > Automation, under Community, on your computer\u{2019}s board.")).firstMatch
            XCTAssertTrue(said.exists && said.isHittable, "the held board's sentence is not on screen for the picture")
            XCTAssertTrue(pointer.exists && pointer.isHittable, "where Start again is is not on screen for the picture")
            keep(app, "10514-community-held", dark: dark)
            app.terminate()
        }
    }

    // kosmos#10937, #10946, #10986: the sign-in's code step with the number pad up, as a person sees it after Send code
    // (the DEBUG "code" sample, ada@example.com; nothing is sent). Upright: the card with "No code yet?" and New to
    // Kosmos+? above the pad. Upright at a large text size, and on its side: Send again and Sign in scrolled into view
    // above the pad. Light and dark. Each prints where Sign in ends and where the pad's frame starts; upright, an iOS 27
    // pad is drawn about 17 pt above its frame (#10946), so only the side figure is the gap a person sees. A simulator is
    // not a phone: these are for a person's eye before the look on a phone the cards ask for, not instead of it.
    func testTheSignInCodeStep() throws {
        try gate()
        // Each failed check is recorded and the other pictures are still taken: the cards need all six.
        continueAfterFailure = true
        // A teardown block, not a defer: the next test (or the retry) must start upright however this one ends.
        addTeardownBlock { XCUIDevice.shared.orientation = .portrait; Thread.sleep(forTimeInterval: 2) }
        let large = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        for dark in [false, true] {
            for (name, text, side) in [("upright", [String](), false), ("upright-large-text", large, false), ("side", [String](), true)] {
                // Portrait every time, as TextSetupUITests does, with time to finish the turn when it did not read upright.
                let was = XCUIDevice.shared.orientation
                XCUIDevice.shared.orientation = .portrait
                if was != .portrait { Thread.sleep(forTimeInterval: 2) }
                let app = launch(["KOSMOS_SAMPLE_SIGNIN": "code"], dark: dark, chat: false, arguments: text)
                let boxes = app.textFields["Six-digit code"], pad = app.keyboards.firstMatch
                // A skipped shape keeps a plain picture (not a design shot) of what was on screen, as TextSetupUITests does.
                func skip(_ why: String) {
                    XCTFail("\(name): \(why), so no design shot was kept")
                    let a = XCTAttachment(screenshot: app.screenshot()); a.name = "signin-code-\(name)-skipped"; a.lifetime = .keepAlways; add(a)
                    app.terminate()
                }
                // No picture of the wrong screen: without the code step and its pad this shape is failed and skipped.
                guard boxes.waitForExistence(timeout: 30), pad.waitForExistence(timeout: 20) else {
                    skip("the code step with its number pad did not show"); continue
                }
                Thread.sleep(forTimeInterval: 1.5)   // the pad's slide and the scroll after it have finished
                if !side {
                    let window = app.windows.firstMatch.frame
                    guard window.height > window.width else { skip("the window is on its side"); continue }
                }
                if side {
                    XCUIDevice.shared.orientation = .landscapeLeft
                    Thread.sleep(forTimeInterval: 2)   // the turn, the pad's new height, and any scroll after them
                    let window = app.windows.firstMatch.frame
                    guard window.width > window.height else { skip("the window did not turn on its side"); continue }
                    guard pad.exists else { skip("the number pad went away on the turn"); continue }
                }
                let back = app.buttons["signin-back"], again = app.buttons["Send again"], signIn = app.buttons["Sign in"]
                XCTAssertTrue(back.exists, "\(name): no Back bar to measure the top against")
                for (what, button) in [("Send again", again), ("Sign in", signIn)] {
                    XCTAssertTrue(button.exists && button.isHittable, "\(name): \(what) is not in view on the code step")
                    XCTAssertGreaterThanOrEqual(button.frame.minY, back.frame.maxY, "\(name): \(what) is under the Back bar")
                    XCTAssertLessThanOrEqual(button.frame.maxY, pad.frame.minY + 1, "\(name): \(what) is under the number pad")
                    // kosmos#10986: on its side the frame is the drawn pad, so the row's 6 pt gap is checked too.
                    if side { XCTAssertGreaterThanOrEqual(pad.frame.minY - button.frame.maxY, 6, "\(name): \(what) is less than 6 pt above the number pad") }
                }
                // Upright, the card is checked only where the whole step fits above the pad (its title below the Back
                // bar), as TextSetupUITests does: on a smaller iPhone the row is scrolled up and the card goes under
                // the bar by design (#10946).
                let title = app.staticTexts["Check your email"]
                XCTAssertTrue(title.exists, "\(name): no Check your email title to read the step's fit from")
                let fits = title.exists && title.frame.minY >= back.frame.maxY
                // The large text took (as TextSetupUITests checks it): at that size the column does not fit above the pad,
                // so the title has gone up under the Back bar. Otherwise the picture would be of the default size.
                if name == "upright-large-text" { XCTAssertFalse(fits, "upright-large-text: the whole step fit, so the large text size did not take") }
                if name == "upright" && !fits {
                    XCTContext.runActivity(named: "upright: the whole step does not fit above the pad on this iPhone; the card is not checked") { _ in }
                } else if name == "upright" {
                    let check = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'No code yet?'")).firstMatch
                    for (what, el) in [("No code yet?", check), ("New to Kosmos+?", app.buttons["New to Kosmos+?"])] {
                        XCTAssertTrue(el.exists, "upright: \(what) is not on the code step")
                        XCTAssertGreaterThanOrEqual(el.frame.minY, back.frame.maxY, "upright: \(what) is under the Back bar")
                        XCTAssertLessThanOrEqual(el.frame.maxY, pad.frame.minY + 1, "upright: \(what) is under the number pad")
                    }
                }
                func pt(_ v: CGFloat) -> Int { Int(v.rounded()) }
                print("UI-NOTE design shot (kosmos#10986) \(name) \(dark ? "dark" : "light"): Sign in ends \(pt(signIn.frame.maxY)), pad frame starts \(pt(pad.frame.minY)), \(pt(pad.frame.minY - signIn.frame.maxY)) pt between\(side ? "" : " (frames; upright on iOS 27 the pad is drawn higher)")")
                // kosmos#11889: on its side the picture is checked to be the screen, and judged light or dark as it is
                // shown, not as its raw pixels are stored.
                keep(app, "10937-signin-code-\(name)", dark: dark, turned: side)
                app.terminate()
            }
        }
    }

    // kosmos#10470: the chat with a photo waiting on its box, that photo opened large with a caption written on it, then
    // the same sheet opened again with the caption still there, in light and dark. The chat's picture is checked for its
    // side; the two sheet pictures are not, because the sample photo is light and fills most of the sheet (as the
    // 11267 viewer shots).
    func testACaptionOnAWaitingPhoto() throws {
        try gate()
        let words = "Second proof page"
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_ATTACHED": "1"], dark: dark)
            let open = app.buttons.matching(identifier: "attached-preview-open").firstMatch
            XCTAssertTrue(open.waitForExistence(timeout: 20), "the waiting photo shows no picture to tap")
            keep(app, "10470-photo-waiting", dark: dark)
            open.tap()
            let field = app.textFields["attached-preview-caption"]
            XCTAssertTrue(field.waitForExistence(timeout: 5), "the preview has no caption field")
            XCTAssertTrue(app.staticTexts["Photo 2026-10-24 at 18.30.05.jpg"].exists, "the preview does not name the waiting photo")
            field.tap()
            XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard for the caption")
            // One key at a time (a fresh simulator once kept only the first letter of a full-speed typeText), then Return.
            typeKeyByKey(field, words)
            field.typeText("\n")
            XCTAssertEqual(field.value as? String, words, "the field does not hold the caption just typed")
            Thread.sleep(forTimeInterval: 1.0)   // the keyboard going down, for the picture only
            keep(app, "10470-caption-typed", dark: dark, side: false)
            let gone = NSPredicate(format: "exists == false")
            var closed = false
            for _ in 0..<3 where !closed {
                app.swipeDown(velocity: .fast)
                closed = XCTWaiter.wait(for: [expectation(for: gone, evaluatedWith: field)], timeout: 5) == .completed
            }
            XCTAssertTrue(closed, "the preview did not close")
            XCTAssertTrue(open.waitForExistence(timeout: 5), "the photo left the composer when its preview closed")
            open.tap()
            let again = app.textFields["attached-preview-caption"]
            XCTAssertTrue(again.waitForExistence(timeout: 5), "the preview did not open again")
            XCTAssertEqual(again.value as? String, words, "the caption was not kept on the waiting picture")
            Thread.sleep(forTimeInterval: 1.0)   // the sheet's slide up, for the picture only
            keep(app, "10470-caption-kept", dark: dark, side: false)
            app.terminate()
        }
    }

    // kosmos#11478: a GIF the person sent with /giphy (KOSMOS_SAMPLE_GIF), drawn inline and moving, in light and dark.
    // Inline: its card is far taller and wider than a file row's 64 pt picture. Moving: the picture shows at least three
    // different images across screenshots of the card (the sample's five frames each hold 0.23 s).
    func testASentGIFPlaysInline() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_GIF": "1"], dark: dark)
            let card = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'giphy-high-five.gif'")).firstMatch
            XCTAssertTrue(card.waitForExistence(timeout: 20), "the sent GIF's card is not in the chat")
            let tall = NSPredicate { _, _ in card.frame.height > 150 && card.frame.width > 150 }
            XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: tall, evaluatedWith: card)], timeout: 10), .completed,
                           "the GIF is drawn as a file row, not inline (card \(card.frame))")
            Thread.sleep(forTimeInterval: 1.0)   // time for the decoder before the motion check and the kept picture
            XCTAssertTrue(card.isHittable && app.windows.firstMatch.frame.contains(card.frame), "the GIF's card is not wholly on screen: \(card.frame)")
            if let why = stillness(card) { XCTFail(why) }
            keep(app, "11478-gif-inline", dark: dark)
            app.terminate()
        }
    }

    /// nil when the picture in `card` shows at least three different images across up to twelve screenshots of the card,
    /// compared as bytes, with the card where it was; otherwise what went wrong. Three, not two: the swap from the still to
    /// the first decoded frame can differ once by itself.
    private func stillness(_ card: XCUIElement) -> String? {
        let before = card.frame   // read once, so every crop is the same region
        let height = before.height
        guard height > 70 else { return "the GIF's card is too short to crop: \(before)" }
        var seen: Set<Data> = []
        for _ in 0..<12 {
            let shot = card.screenshot().image
            if let cg = shot.cgImage {
                let scale = CGFloat(cg.height) / height
                let top = CGRect(x: 0, y: 0, width: CGFloat(cg.width), height: (height - 60) * scale)   // above the name row
                if let png = cg.cropping(to: top.integral).flatMap({ UIImage(cgImage: $0).pngData() }) { seen.insert(png) }
            }
            if seen.count >= 3 {   // a card still moving on screen is not a GIF moving
                return card.frame == before ? nil : "the card moved on screen during the motion check: \(before) then \(card.frame)"
            }
            Thread.sleep(forTimeInterval: 0.1)
        }
        return "the inline GIF did not move: \(seen.count) different picture(s) in 12 screenshots"
    }

    /// Types `text` into `field` one key at a time, waiting up to 5 s after each for the field to read everything so far
    /// (ComposerSendUITests.typeSteadily's pattern, trailing whitespace left out of the comparison as there). Fails naming
    /// the key and what the field read instead.
    private func typeKeyByKey(_ field: XCUIElement, _ text: String) {
        var sofar = ""
        for ch in text {
            field.typeText(String(ch))
            sofar.append(ch)
            let want = sofar.trimmingCharacters(in: .whitespaces)
            let read = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
                ((field.value as? String) ?? "").trimmingCharacters(in: .whitespaces) == want
            }, object: nil)
            if XCTWaiter().wait(for: [read], timeout: 5) != .completed {
                XCTFail("after typing \(String(ch).debugDescription) the field should read \(want.debugDescription); it reads \((field.value as? String).debugDescription)")
                return
            }
        }
    }

    // kosmos#9091: Hop, the game under the offline screen (KOSMOS_SAMPLE_FAILURE=offline), in light and dark. Before the
    // first tap nothing moves (its clock is paused and HopLogic does not step while ready), so the game must be still (the
    // control) and, once tapped, show at least three different pictures. The picture of a run in play comes from a second
    // launch with KOSMOS_SAMPLE_HOP, HopModel's frozen mid-run frame (dots on the field, the K partly lit), so it is the
    // same every time rather than wherever a live run happened to be. The theme comes
    // from -kosmos.boardTheme, as in FailureScreensUITests; KOSMOS_SAMPLE_THEME, which launch() also sets, does nothing here.
    func testTheOfflineGame() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_FAILURE": "offline"], dark: dark, chat: false,
                             arguments: ["-kosmos.boardTheme", dark ? "dark" : "light"])
            let title = app.staticTexts["You're offline"].firstMatch
            XCTAssertTrue(title.waitForExistence(timeout: 20), "the offline screen did not show")
            let game = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Offline game'")).firstMatch
            XCTAssertTrue(game.waitForExistence(timeout: 5), "the offline screen has no game")
            if !game.isHittable { title.swipeUp() }   // a short screen scrolls to it; a drag on the game itself would hop
            XCTAssertTrue(game.isHittable && app.windows.firstMatch.frame.contains(game.frame), "the game is not wholly on screen: \(game.frame)")
            Thread.sleep(forTimeInterval: 1.0)   // the scroll settling
            XCTAssertEqual(pictures(game, shots: 6), 1, "the game moved before it was tapped")
            keep(app, "9091-offline-game", dark: dark)
            let tapped = Date()
            game.tap()
            print("UI-NOTE 9091 tap returned after \(Date().timeIntervalSince(tapped)) s")
            // A tap every fourth shot as well: a run that ended (or ended while XCTest waited for the app to settle)
            // starts again, so a still panel means the game does not run at all.
            XCTAssertGreaterThanOrEqual(pictures(game, shots: 12, tappingEvery: 4), 3, "the game did not run after a tap")
            print("UI-NOTE 9091 shots done \(Date().timeIntervalSince(tapped)) s after the tap")
            app.terminate()

            let frozen = launch(["KOSMOS_SAMPLE_FAILURE": "offline", "KOSMOS_SAMPLE_HOP": "7,1800"], dark: dark, chat: false,
                                arguments: ["-kosmos.boardTheme", dark ? "dark" : "light"])
            let title2 = frozen.staticTexts["You're offline"].firstMatch
            XCTAssertTrue(title2.waitForExistence(timeout: 20), "the offline screen did not show (frozen run)")
            let run = frozen.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Offline game'")).firstMatch
            XCTAssertTrue(run.waitForExistence(timeout: 5), "the offline screen has no game (frozen run)")
            if !run.isHittable { title2.swipeUp() }
            XCTAssertTrue(run.isHittable && frozen.windows.firstMatch.frame.contains(run.frame), "the frozen game is not wholly on screen: \(run.frame)")
            // That the frame is mid-run (not a finished run) is proven in ios/LogicTests/hop/main.swift for this seed.
            XCTAssertFalse(run.label.hasPrefix("Offline game, score 0,"), "the frozen run has no score: \(run.label)")
            Thread.sleep(forTimeInterval: 1.0)   // the scroll settling
            keep(frozen, "9091-offline-game-running", dark: dark)
            frozen.terminate()
        }
    }

    /// How many different pictures `element` shows across `shots` screenshots of it at least 0.1 s apart, compared as
    /// bytes; with `tappingEvery`, it is tapped after every that many shots (not after the last).
    private func pictures(_ element: XCUIElement, shots: Int, tappingEvery: Int = 0) -> Int {
        var seen: Set<Data> = []
        for i in 0..<shots {
            if let png = element.screenshot().image.pngData() { seen.insert(png) }
            if tappingEvery > 0 && i % tappingEvery == tappingEvery - 1 && i < shots - 1 { element.tap() }
            Thread.sleep(forTimeInterval: 0.1)
        }
        return seen.count
    }
    // kosmos#10964: task 4 on an agent's hold that waits for an outside event (KOSMOS_SAMPLE_HOLDEVENT=1), before and after
    // the person clears the event from the phone (Nothing in particular, then Save). TaskHoldEventUITests holds the behaviour
    // and its control; this keeps the two screens, light and dark.
    func testAHoldsOutsideEventClearedFromThePhone() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_HOLDEVENT": "1"], dark: dark, chat: false)
            let tasks = app.tabBars.buttons["Tasks"]
            XCTAssertTrue(tasks.waitForExistence(timeout: 30), "no Tasks tab")
            tasks.tap()
            XCTAssertTrue(app.staticTexts.firstMatch.waitForExistence(timeout: 20), "the Tasks list did not draw")
            let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "Pages 1 to 8")).firstMatch
            untilDone(20, { row.exists && row.isHittable }) { dragList(app) }
            XCTAssertTrue(row.exists && row.isHittable, "no sample task 4 on Tasks")
            row.tap()
            XCTAssertTrue(app.buttons["Edit title or detail"].waitForExistence(timeout: 20), "task 4's page did not draw")
            let waiting = TaskHoldEventUITests.said(app, TaskHoldEventUITests.waitingLine)
            let save = app.buttons["taskpage.hold.save"]
            // The event line and the form's Save both on screen, so the picture shows what is held and where it is changed.
            untilDone(12, { waiting.exists && waiting.isHittable && save.exists && save.isHittable }) { dragList(app, by: 0.2) }
            XCTAssertTrue(waiting.exists && waiting.isHittable && save.exists && save.isHittable,
                          "the event line and Save are not both on screen for the picture")
            keep(app, "10964-hold-waits-for-event", dark: dark)
            let kind = app.descendants(matching: .any).matching(identifier: "taskpage.hold.for").firstMatch
            XCTAssertTrue(kind.exists && kind.isHittable, "no Wait for menu")
            kind.tap()
            let nothing = app.buttons["Nothing in particular"]
            XCTAssertTrue(nothing.waitForExistence(timeout: 10), "the menu did not open")
            nothing.tap()
            untilDone(20, { !app.buttons["An outside event"].exists }) { usleep(200_000) }
            untilDone(8, { save.isEnabled }) { usleep(250_000) }
            XCTAssertTrue(save.isEnabled, "Save is off after choosing Nothing in particular")
            save.tap()
            let saved = TaskHoldEventUITests.said(app, "Saved.")
            XCTAssertTrue(saved.waitForExistence(timeout: 15), "it does not say it was saved")
            untilDone(20, { !waiting.exists }) { usleep(250_000) }
            XCTAssertFalse(waiting.exists, "the event is still shown after Save")
            XCTAssertTrue(app.buttons["Take off hold"].exists, "the task came off hold")
            let why = TaskHoldEventUITests.said(app, TaskHoldEventUITests.whyLine)
            untilDone(8, { why.exists && why.isHittable && saved.exists && saved.isHittable }) { app.swipeDown(velocity: .slow) }
            XCTAssertTrue(why.exists && why.isHittable && saved.exists && saved.isHittable,
                          "the kept reason and Saved. are not both on screen for the picture")
            // The page reads the task again every 5 seconds: wait past one read before the picture.
            usleep(6_000_000)
            XCTAssertFalse(waiting.exists, "the event came back once the page read the hold again")
            XCTAssertTrue(saved.exists, "the stored hold reads otherwise than what was saved")
            keep(app, "10964-event-cleared", dark: dark)
            app.terminate()
        }
    }

    // kosmos#10857: Dana's chat with Start's wake hellos (KOSMOS_SAMPLE_WAKE=1): the three Kosmos lines (placed, unconfirmed,
    // not reached), and below them Dana's answer naming Kosmos and the "hello" the person typed. WakeHelloUITests holds the
    // behaviour and its control; this keeps the chat with the first wake on screen, light and dark.
    func testTheWakeHelloInAChat() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_WAKE": "1"], dark: dark)
            let typed = WakeHelloUITests.helloFromYou(app).firstMatch
            XCTAssertTrue(typed.waitForExistence(timeout: 30), "the hello the person typed is not their message")
            let first = WakeHelloUITests.line(app, WakeHelloUITests.placed)
            WakeHelloUITests.bringUp(app, first)
            XCTAssertTrue(first.exists, "no first wake line")
            XCTAssertTrue(first.isHittable, "the first wake line is not on screen for the picture")
            keep(app, "10857-wake-hello", dark: dark)
            app.terminate()
        }
    }

    // kosmos#10699: Dana's newest reply with the two answers she offered as buttons under it (KOSMOS_SAMPLE_OPTIONS=1).
    // ReplyOptionsUITests holds the behaviour and its control; this keeps the screen, light and dark.
    func testAnswersOnAReply() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana", "KOSMOS_SAMPLE_OPTIONS": "1"], dark: dark)
            let b = app.buttons[ReplyOptionsUITests.second]
            XCTAssertTrue(b.waitForExistence(timeout: 30), "no answer buttons under Dana's reply")
            XCTAssertTrue(ReplyOptionsUITests.reply(app).exists, "Dana's reply is not drawn")
            XCTAssertTrue(app.buttons[ReplyOptionsUITests.first].exists, "no first answer button")
            untilDone(10, { b.isHittable }) { usleep(250_000) }
            XCTAssertTrue(b.isHittable, "the answer buttons are not on screen for the picture")
            keep(app, "10699-reply-answers", dark: dark)
            app.terminate()
        }
    }

    // kosmos#11889: notTheScreen can say no. A check that never fires would let a broken picture through looking exactly
    // like a good one, so each reason it gives is shown on a picture made here, with a clean one as the control. No app
    // is launched.
    func testNotTheScreenCanSayNo() throws {
        try gate()
        let side = CGRect(x: 0, y: 0, width: 844, height: 390)
        func picture(_ size: CGSize, blackRows: Int = 0, of rows: Int = 48) -> UIImage {
            let format = UIGraphicsImageRendererFormat.default(); format.scale = 1; format.opaque = true
            return UIGraphicsImageRenderer(size: size, format: format).image { r in
                UIColor(white: 0.06, alpha: 1).setFill()   // a dark theme's ground, which is not solid black
                r.fill(CGRect(origin: .zero, size: size))
                UIColor.black.setFill()
                r.fill(CGRect(x: 0, y: 0, width: size.width, height: size.height * CGFloat(blackRows) / CGFloat(rows)))
            }
        }
        let clean = picture(CGSize(width: 844, height: 390))
        XCTAssertNil(notTheScreen(clean, window: side, band: true), "CONTROL: a clean landscape picture is refused")
        XCTAssertNotNil(notTheScreen(picture(CGSize(width: 844, height: 390), blackRows: 26), window: side, band: true),
                        "26 of 48 rows solid black are not seen")
        // The column arm: a black band down one side, as untagged pixels a quarter-turn round would show it.
        let format = UIGraphicsImageRendererFormat.default(); format.scale = 1; format.opaque = true
        let blackSide = UIGraphicsImageRenderer(size: CGSize(width: 844, height: 390), format: format).image { r in
            UIColor(white: 0.06, alpha: 1).setFill(); r.fill(CGRect(x: 0, y: 0, width: 844, height: 390))
            UIColor.black.setFill(); r.fill(CGRect(x: 844 * 22 / 48, y: 0, width: 844 * 26 / 48, height: 390))
        }
        XCTAssertNotNil(notTheScreen(blackSide, window: side, band: true), "26 of 48 columns solid black are not seen")
        XCTAssertNil(notTheScreen(picture(CGSize(width: 844, height: 390), blackRows: 26), window: side, band: false),
                     "without band, a black band is judged (a photo viewer's black would fail)")
        XCTAssertNotNil(notTheScreen(picture(CGSize(width: 390, height: 844)), window: side, band: false),
                        "a portrait picture for a landscape window is not seen")
        guard let cg = clean.cgImage else { return XCTFail("the clean picture has no pixels") }
        let turned = UIImage(cgImage: cg, scale: 1, orientation: .left)   // landscape pixels shown a quarter-turn round
        XCTAssertNotNil(notTheScreen(turned, window: side, band: false), "an orientation tag that turns it portrait is not seen")
        XCTAssertNil(notTheScreen(clean, window: .zero, band: false), "a window with no size fails a picture instead of skipping")
    }

    // kosmos#9832: Settings' Text size row with its preview, at the default size, light and dark. TextSizeUITests holds the
    // steps and the reset; this keeps the screen. A step here would be stored on the simulator and change every later
    // shot's text, so this one only reads the row and stops if it is not at the default.
    func testTheTextSizeRow() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "text-size"],
                             dark: dark, chat: false)
            let any = app.descendants(matching: .any)
            let row = any.matching(identifier: "settings-text-size-row").firstMatch
            let preview = any.matching(identifier: "settings-text-size-preview").firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 20), "no Text size row in Settings")
            XCTAssertEqual(row.value as? String, "100% (default)", "the row is not at the default size, so the picture would not show it")
            // The preview takes no touches (allowsHitTesting(false)), so isHittable may read false while it is in full view;
            // both are judged by their frames instead. Top: the row clear of the status bar, by the same per-phone clearance
            // TextSizeUITests measured (Settings hides its navigation bar; 47 points on CI's iPhone 17e, 54 on a 17 Pro).
            // Bottom: the preview above the tab bar. The sample scroll lands 0.5 s after Settings appears, so wait for the
            // row's top to stop moving first; then drag (content up) only while the preview hangs below the bar.
            let win = app.windows.firstMatch.frame
            guard let clear: CGFloat = abs(win.height - 844) < 1 ? 47 : (abs(win.height - 874) < 1 ? 54 : nil) else {
                return XCTFail("no status-bar height known for a window \(win.height) tall; add this phone")
            }
            var last = row.frame.minY
            for _ in 0..<8 {   // up to 2 s: done once two reads 0.25 s apart agree
                usleep(250_000)
                let now = row.frame.minY
                if abs(now - last) < 1 { break }
                last = now
            }
            let tabs = app.tabBars.firstMatch
            let bottom = { tabs.exists && tabs.frame.height > 0 ? tabs.frame.minY : win.maxY }
            untilDone(4, { preview.exists && preview.frame.maxY <= bottom() }) { dragList(app, by: 1.0 / 8) }
            XCTAssertTrue(preview.exists, "no Text size preview")
            // Half a point of slack: a row sitting exactly on the line reads 46.99999 (kosmos#11938 run 52347721166), while a row
            // really under the status bar is points under it, so the check can still fail.
            XCTAssertGreaterThanOrEqual(row.frame.minY, win.minY + clear - 0.5, "the row is under the status bar (\(row.frame.minY), clear from \(clear))")
            XCTAssertLessThanOrEqual(preview.frame.maxY, bottom() + 1, "the preview is under the tab bar (bottom \(preview.frame.maxY), limit \(bottom()))")
            keep(app, "9832-text-size", dark: dark)
            app.terminate()
        }
    }

    // kosmos#9577: the native Updates screen with a held manual offer (KOSMOS_SAMPLE_UPDATE=held): the sentence that the
    // version is out and why this board leaves the install alone, and a Check for Update button, no install. UpdatesUITests
    // holds the words; this keeps the screen, light and dark.
    func testTheHeldUpdateOffer() throws {
        try gate()
        for dark in [false, true] {
            let app = launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "settings", "KOSMOS_SAMPLE_SCROLL": "account",
                              "KOSMOS_SAMPLE_UPDATE": "held"], dark: dark, chat: false)
            let row = app.buttons["settings-updates"]
            untilDone(20, { row.exists && row.isHittable }) { dragList(app) }
            XCTAssertTrue(row.exists && row.isHittable, "no Updates row in Settings")
            row.tap()
            XCTAssertTrue(app.navigationBars["Updates"].waitForExistence(timeout: 10), "the native Updates screen did not open")
            let line = app.staticTexts["updates-line"]
            XCTAssertTrue(line.waitForExistence(timeout: 5), "the held offer's sentence is missing")
            XCTAssertTrue(line.label.hasPrefix("Version 0.8.22 is out. Kosmos does not update this install from here"),
                          "the Updates screen is not showing the held offer")
            let button = app.buttons["updates-button"]
            XCTAssertTrue(button.waitForExistence(timeout: 5), "the Updates screen has no button")
            XCTAssertEqual(button.label, "Check for Update", "a held offer offers an install")
            // The line is part of the switch's own label (a Toggle joins its texts), so search every kind, not staticTexts.
            let heldHere = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "this setting has no effect here")).firstMatch
            XCTAssertTrue(heldHere.waitForExistence(timeout: 5), "the automatic-updates switch does not say it is held here, as a held board's does")
            keep(app, "9577-updates-held", dark: dark)
            app.terminate()
        }
    }
}
