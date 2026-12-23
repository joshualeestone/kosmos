import XCTest

// kosmos#11677: on the iPhone Duo simulator itself (not the size-class stand-in DuoPanesUITests use), unfolded and upright,
// the tabs stand in the trailing strip under the status, right of the agent list's rows, with no tab bar along the bottom;
// and with a chat open the message box lies in the window and can be tapped. Sample agents only.
// The Duo sideways is not checked: the hosted simulator reports the turn but neither its window nor its screen rotates
// (measured in runs 50974495910 and 50990105918), so only a real Duo can show it. An ordinary iPhone does rotate, and
// testPhoneSidewaysKeepsTheBar turns one.
// Run by .github/workflows/ios-duo.yml, which builds the app once per Xcode and runs this class on the Duo simulator, and
// once more on an ordinary iPhone for the phone test:
//   KOSMOS_UI_DUO=1           run at all (skipped in every other test run)
//   KOSMOS_DUO_EXPECT=side    assert the strip; =bottom assert the opposite, a bottom tab bar with the tabs side by side
//                             (the arm built with an older Xcode: the control that shows the strip check can tell the two)
//                             =phone runs only testPhoneSidewaysKeepsTheBar, on an ordinary iPhone simulator
//   KOSMOS_DUO_ARM=<name>     names the shots, so the arms' pictures do not collide
// kosmos#11800: testWorkingRowKeepsTheWholeName reads, with a chat open, that a Working agent's name is drawn whole.
final class DuoTabsUITests: XCTestCase {
    private var env: [String: String] { ProcessInfo.processInfo.environment }
    private var expect: String { env["KOSMOS_DUO_EXPECT"] ?? "" }
    private let tabNames = ["Agents", "Projects", "Tasks", "Settings"]

    override func setUp() { super.setUp(); continueAfterFailure = true }

    private func launch(dark: Bool, open: Bool, arguments: [String] = [], environment: [String: String] = [:]) throws -> XCUIApplication {
        guard env["KOSMOS_UI_DUO"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_DUO=1 (the ios-duo workflow does)") }
        let app = XCUIApplication()
        app.launchArguments += arguments
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_THEME": dark ? "dark" : "light"]
        if open { app.launchEnvironment["KOSMOS_SAMPLE_OPEN"] = "dana" }
        app.launchEnvironment.merge(environment) { _, given in given }
        app.launch()
        if open {
            XCTAssertTrue(box(app).waitForExistence(timeout: 30), "the open chat's message box never appeared")
        } else {
            XCTAssertTrue(row(app).waitForExistence(timeout: 30), "the agent list never appeared")
        }
        sleep(2)   // the layout settling after launch
        return app
    }

    private func box(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
    }
    private func row(_ app: XCUIApplication) -> XCUIElement { app.staticTexts["Cleo"].firstMatch }

    // The tab buttons on screen, wherever the system drew them: in a tab bar along the bottom, or (built with the 27.2 SDK)
    // as plain buttons in the trailing strip. A navigation bar's button with the same label (the chat's back button reads
    // "Agents") is not a tab. Tasks is earned, so it may be absent.
    private func tabs(_ app: XCUIApplication) -> [(String, CGRect)] {
        tabNames.compactMap { name in tab(app, name).map { (name, $0.frame) } }
    }

    // One tab's button, found the same way: not a navigation bar's button, and the rightmost of that name.
    private func tab(_ app: XCUIApplication, _ name: String) -> XCUIElement? {
        // Not app.toolbars: built with 27.2 the strip's tab buttons are found there too (run 51083128961 found no tab).
        let navFrames = app.navigationBars.buttons.allElementsBoundByIndex.filter { $0.exists }.map(\.frame)
        return app.buttons.matching(NSPredicate(format: "label == %@", name)).allElementsBoundByIndex
            .filter { $0.exists && $0.frame.width > 0 && !navFrames.contains($0.frame) }
            .max { $0.frame.minX < $1.frame.minX }   // a page's own button of the same name sits left of the tabs
    }

    // Projects and Tasks share the bar code: open each (Tasks is earned, so it may be absent), check its bar, come back.
    private func otherBars(_ app: XCUIApplication, _ label: String) {
        let projects = tab(app, "Projects")
        XCTAssertNotNil(projects, "\(label): no Projects tab to open")
        if let projects {
            projects.tap()
            sleep(2)
            inBar(app, "projects, light", ["Add project", "Sort: "])
        }
        if let tasks = tab(app, "Tasks") {
            tasks.tap()
            sleep(2)
            inBar(app, "tasks, light", ["New task"])
        } else {
            print("UI-NOTE duo \(label): no Tasks tab, so the Tasks bar is not checked")
        }
        let back = tab(app, "Agents")
        XCTAssertNotNil(back, "\(label): no Agents tab to return to")
        back?.tap()
    }

    // An element that is not on screen has no frame to read (reading it fails the test), so it is noted as absent.
    private func where_(_ e: XCUIElement) -> String { e.exists ? "\(e.frame)" : "absent" }

    private func note(_ app: XCUIApplication, _ what: String) {
        print("UI-NOTE duo \(what): window \(app.windows.firstMatch.exists ? "\(app.windows.firstMatch.frame)" : "absent"), "
              + "box \(where_(box(app))), first row \(where_(row(app))), tab bars \(app.tabBars.count), tabs \(tabs(app))")
    }

    // Josh 2026-12-22 10:52: each named button is in the top bar, right of the computer picker.
    private func inBar(_ app: XCUIApplication, _ label: String, _ names: [String]) {
        // The bar is read afresh each time: after a tab switch the previous page's bar can still be in the tree for a moment.
        var bar: CGRect { app.navigationBars.firstMatch.frame }
        let picker = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Showing ")).firstMatch
        XCTAssertTrue(picker.exists, "\(label): no computer picker")
        for name in names {
            let b = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
            XCTAssertTrue(b.waitForExistence(timeout: 5), "\(label): no \(name) button")
            guard b.exists else { continue }
            // The bar is laid out again once the page has been measured, so wait for the button to settle in it.
            let settle = Date().addingTimeInterval(5)
            while !bar.contains(CGPoint(x: b.frame.midX, y: b.frame.midY)) && Date() < settle { usleep(200_000) }
            let now = bar
            print("UI-NOTE duo \(label): \(name) at \(b.frame), bar \(now)")
            XCTAssertTrue(now.contains(CGPoint(x: b.frame.midX, y: b.frame.midY)), "\(label): \(name) is not in the top bar (\(b.frame), bar \(now))")
            if picker.exists {
                XCTAssertGreaterThanOrEqual(b.frame.minX, picker.frame.maxX, "\(label): \(name) is not right of the picker (\(b.frame), picker \(picker.frame))")
            }
        }
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        // No dot in the name: the result bundle takes everything after the first dot as the file's extension.
        a.name = "design-shot-11677-" + (env["KOSMOS_DUO_ARM"] ?? "duo").replacingOccurrences(of: ".", with: "_") + "-" + name
        a.lifetime = .keepAlways
        add(a)
    }

    // Josh 2026-12-22: on the unfolded Duo the tabs belong in the trailing strip in the single-pane view too, a vertical
    // pill, as native apps put them. On the agent list (no chat open, so the app does not hide its tabs).
    func testUnfoldedListTabsInTheTrailingStrip() throws {
        for dark in [false, true] {
            let app = try launch(dark: dark, open: false)
            let label = "list, " + (dark ? "dark" : "light")
            keep(app, "list-" + (dark ? "dark" : "light"))   // first, so a failing check still leaves the picture
            note(app, label)
            let found = tabs(app)
            // kosmos#11800 item 2: with no chat open, no agent's row is marked. This catches a mark on every row; that the
            // mark shows at all is checked in DuoPanesUITests (the phone job), where a chat opens beside the list.
            let agentRows = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Dana,' OR label BEGINSWITH 'Farah,' OR label BEGINSWITH 'Cleo,'"))
                .allElementsBoundByIndex
            XCTAssertFalse(agentRows.isEmpty, "\(label): CONTROL, no agent rows found to check for a mark")
            XCTAssertEqual(agentRows.filter(\.isSelected).map(\.label), [], "\(label): a row is marked though no chat is open")
            // Josh 2026-12-22 10:52: sort and + stay in the top bar on both arms, never in the strip under the clock. The
            // 27.0 arm is the control (its bar keeps them already); on the 27.2 arm the old placement put them at y 180
            // and 232, under a bar ending at y 82 (run 51118423528).
            if expect == "side" || expect == "bottom" {
                // The Duo's one-item layout is on exactly when the tabs stand in the strip: present on 27.2, absent on 27.0.
                let strip = app.descendants(matching: .any)["kosmos-bar-strip"]
                if expect == "side" {
                    XCTAssertTrue(strip.waitForExistence(timeout: 5), "\(label): the bar's strip layout is not on")
                } else {
                    XCTAssertFalse(strip.exists, "\(label): the bar's strip layout is on with a bottom tab bar")
                }
                inBar(app, label, ["Add agent", "Sort: "])

                for name in ["Agents", "Projects", "Settings"] {
                    XCTAssertTrue(found.contains { $0.0 == name }, "\(label): the \(name) tab was not found (\(found))")
                }
            }
            let mids = found.map { $0.1.midX }
            let spread = (mids.max() ?? 0) - (mids.min() ?? 0)
            let window = app.windows.firstMatch.frame
            let cells = app.cells.allElementsBoundByIndex.filter { $0.exists && $0.frame.width > 0 }.map(\.frame)
                .filter { $0.intersects(window) }
            let edge = cells.map(\.maxX).max()
            if expect == "bottom" {
                print("UI-NOTE duo \(label): bottom bar checked, tabs spread \(spread) points across, rows end at \(edge.map { "x \($0)" } ?? "none")")
                XCTAssertGreaterThanOrEqual(app.tabBars.count, 1, "\(label): no tab bar along the bottom")
                XCTAssertGreaterThan(spread, 2, "\(label): the tabs stand in one column (\(found))")
                if let edge { XCTAssertTrue(found.contains { $0.1.minX < edge }, "\(label): no tab stands under the rows (\(found))") }
            }
            if expect == "side" {
                XCTAssertEqual(app.tabBars.count, 0, "\(label): a tab bar is drawn along the bottom")
                XCTAssertFalse(cells.isEmpty, "\(label): the agent list has no rows on screen")
                if let edge {
                    print("UI-NOTE duo \(label): the list's rows end at x \(edge)")
                    for (name, f) in found { XCTAssertGreaterThanOrEqual(f.minX, edge, "\(label): \(name) is not right of the list's rows (\(f), rows end at \(edge))") }
                }
                // Stacked down the strip, not side by side: their centres within 2 points of each other across.
                XCTAssertLessThanOrEqual(spread, 2, "\(label): the tabs are not in one column (\(found))")
            }
            // Last, so the checks above read the list as launched.
            if !dark && (expect == "side" || expect == "bottom") { otherBars(app, label) }
            app.terminate()
        }
    }

    // An ordinary iPhone held sideways is not the Duo: its bar keeps the heading and the trailing sort and +. A phone in
    // landscape is a compact width with a page narrower than its window (the safe area), which once read as the strip.
    func testPhoneSidewaysKeepsTheBar() throws {
        guard expect == "phone" else { throw XCTSkip("KOSMOS_DUO_EXPECT=phone only (the ios-duo workflow's phone arm)") }
        let app = try launch(dark: false, open: false)
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        sleep(3)
        keep(app, "phone-sideways")
        let window = app.windows.firstMatch.frame
        print("UI-NOTE duo phone sideways: window \(window)")
        XCTAssertGreaterThan(window.width, window.height, "the phone did not turn sideways (\(window))")
        XCTAssertFalse(app.descendants(matching: .any)["kosmos-bar-strip"].exists, "the Duo's strip layout showed on a phone held sideways")
        let heading = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Agents'"))
            .allElementsBoundByIndex.filter { $0.exists && $0.elementType != .button }
        // Not what tells the layouts apart (the strip keeps the heading too, for VoiceOver): it fails if the heading goes.
        XCTAssertFalse(heading.isEmpty, "no Agents heading")
        let bar = app.navigationBars.firstMatch.frame
        let add = app.buttons["Add agent"].firstMatch
        XCTAssertTrue(add.exists, "no Add agent button")
        if add.exists {
            print("UI-NOTE duo phone sideways: Add agent at \(add.frame), bar \(bar)")
            XCTAssertGreaterThan(add.frame.midX, bar.midX + bar.width / 4, "Add agent left the bar's trailing end (\(add.frame), bar \(bar))")
        }
    }

    // With a chat open, the message box lies inside the window and XCUITest finds it hittable.
    func testUnfoldedChatBoxInTheWindow() throws {
        let app = try launch(dark: false, open: true)
        keep(app, "chat-light")
        note(app, "chat")
        guard expect == "side" || expect == "bottom" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_DUO_EXPECT=side or =bottom") }
        let b = box(app).frame, w = app.windows.firstMatch.frame
        XCTAssertTrue(w.contains(b), "chat: the message box \(b) runs outside the window \(w)")
        XCTAssertTrue(box(app).isHittable, "chat: the message box is not hittable")
    }

    // kosmos#11800 (Josh 12-23, build 96): beside a Working pill the agent's name shrank to "S..." or "...". With Dana's chat
    // open the list is the narrow pane, and Dana is Working in the sample. Each row reports, in Debug builds only, whether
    // its name is drawn whole (not truncated and not under the pill) and which layout it is in (AgentRow's nameReading;
    // "name unmeasured" until measured, which fails here too).
    //   default and XXXL text: Dana's short name reads whole; Farah (idle, no pill) reads whole too, the per-run control.
    //   KOSMOS_SAMPLE_LONGNAMES: Dana's long name cannot share a line with her pill, so her row must be stacked (the pill
    //   under the role); Farah's name is too long for any row, and with no pill it truncates as before: "name cut", the
    //   check that the reading can say cut.
    func testWorkingRowKeepsTheWholeName() throws {
        var defaultHeight: CGFloat?
        let runs: [(String, [String], [String: String])] = [
            ("default", [], [:]),
            ("xxxl", ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryXXXL"], [:]),
            ("long", [], ["KOSMOS_SAMPLE_LONGNAMES": "1"]),
        ]
        for (size, args, environment) in runs {
            let app = try launch(dark: false, open: true, arguments: args, environment: environment)
            keep(app, "panes-working-row-" + size)
            guard expect == "side" || expect == "bottom" else { app.terminate(); throw XCTSkip("set TEST_RUNNER_KOSMOS_DUO_EXPECT=side or =bottom") }
            func agentRow(_ name: String) -> XCUIElement {
                app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
            }
            // The reading is set after layout: wait until it is measured and the same twice 0.5 s apart (or 10 s).
            func measured(_ row: XCUIElement) -> String {
                let until = Date().addingTimeInterval(10)
                var last = row.value as? String ?? "no value"
                while Date() < until {
                    usleep(500_000)
                    let now = row.value as? String ?? "no value"
                    if now == last && now != "name unmeasured" { return now }
                    last = now
                }
                return last
            }
            // Dana first, before any scrolling.
            let dana = agentRow(size == "long" ? "Dana Montgomery-Hale," : "Dana,")
            XCTAssertTrue(dana.waitForExistence(timeout: 10), "\(size): no row for Dana in the list beside the chat")
            XCTAssertLessThanOrEqual(dana.frame.width, 360, "\(size): the list is not the narrow pane beside the chat (row \(dana.frame.width) wide)")
            if size == "default" { defaultHeight = dana.frame.height }
            // The larger size must have taken: Dana's row is taller than at the default size.
            if size == "xxxl", let d = defaultHeight {
                XCTAssertGreaterThan(dana.frame.height, d + 4, "xxxl: the text size did not change (row \(dana.frame.height) tall, \(d) at the default)")
            }
            XCTAssertTrue(dana.label.contains("Working"), "\(size): Dana's row does not say Working, so this is not the case under test (\(dana.label))")
            let danaReading = measured(dana)
            print("UI-NOTE duo working row, \(size): Dana \(dana.frame) value \(danaReading), label \(dana.label)")
            if size == "long" {
                XCTAssertEqual(danaReading, "name whole, stacked", "long: Dana's long name should be whole, with her pill under the role")
            } else if size == "default" {
                // Her short name and the pill fit on one line, so the row must not stack (it would if the role's width counted).
                XCTAssertEqual(danaReading, "name whole, one line", "default: Dana's name is cut or under her Working pill, or her row stacked (\(danaReading), row \(dana.frame.width) wide)")
            } else {
                XCTAssertTrue(danaReading.hasPrefix("name whole"), "\(size): Dana's name is cut or under her Working pill (\(danaReading), row \(dana.frame.width) wide)")
            }
            // Then Farah. At XXXL the rows above may push her below the window; the list scrolls to her.
            let farah = agentRow(size == "long" ? "Farah Abernathy-Castellanos of the Accounts Office," : "Farah,")
            let window = app.windows.firstMatch.frame
            let x = dana.frame.midX - window.minX, h = window.height
            let top = app.windows.firstMatch.coordinate(withNormalizedOffset: .zero)
            for _ in 0..<4 where !(farah.exists && farah.isHittable) {
                top.withOffset(CGVector(dx: x, dy: h * 0.7)).press(forDuration: 0.05, thenDragTo: top.withOffset(CGVector(dx: x, dy: h * 0.35)))
            }
            XCTAssertTrue(farah.waitForExistence(timeout: 10), "\(size): no row for Farah in the list beside the chat")
            let farahReading = measured(farah)
            print("UI-NOTE duo working row, \(size): Farah value \(farahReading)")
            if size == "long" {
                XCTAssertEqual(farahReading, "name cut, one line", "long: Farah's name (no pill, longer than the row) should truncate on one line")
            } else {
                XCTAssertEqual(farahReading, "name whole, one line", "\(size): CONTROL, Farah's row (no pill) does not read whole on one line")
            }
            app.terminate()
        }
    }
}
