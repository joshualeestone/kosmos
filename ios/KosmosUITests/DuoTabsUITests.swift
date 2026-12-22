import XCTest

// kosmos#11677: on the iPhone Duo simulator itself (not the size-class stand-in DuoPanesUITests use), unfolded and upright,
// the tabs stand in the trailing strip under the status, right of the agent list's rows, with no tab bar along the bottom;
// and with a chat open the message box lies in the window and can be tapped. Sample agents only.
// Sideways is not checked here: the hosted simulator reports the turn but neither its window nor its screen rotates
// (measured in runs 50974495910 and 50990105918), so only a real Duo can show it.
// Run by .github/workflows/ios-duo.yml, which builds the app once per Xcode and runs this class on the Duo simulator:
//   KOSMOS_UI_DUO=1           run at all (skipped everywhere else: an ordinary iPhone has no such strip)
//   KOSMOS_DUO_EXPECT=side    assert the strip; =bottom assert the opposite, a bottom tab bar with the tabs side by side
//                             (the arm built with an older Xcode: the control that shows the strip check can tell the two)
//   KOSMOS_DUO_ARM=<name>     names the shots, so the arms' pictures do not collide
final class DuoTabsUITests: XCTestCase {
    private var env: [String: String] { ProcessInfo.processInfo.environment }
    private var expect: String { env["KOSMOS_DUO_EXPECT"] ?? "" }
    private let tabNames = ["Agents", "Projects", "Tasks", "Settings"]

    override func setUp() { super.setUp(); continueAfterFailure = true }

    private func launch(dark: Bool, open: Bool) throws -> XCUIApplication {
        guard env["KOSMOS_UI_DUO"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_DUO=1 (the ios-duo workflow does)") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_THEME": dark ? "dark" : "light"]
        if open { app.launchEnvironment["KOSMOS_SAMPLE_OPEN"] = "dana" }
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
        // Not app.toolbars: built with 27.2 the strip's tab buttons are found there too (run 51083128961 found no tab).
        let navFrames = app.navigationBars.buttons.allElementsBoundByIndex.filter { $0.exists }.map(\.frame)
        return tabNames.compactMap { name in
            let b = app.buttons.matching(NSPredicate(format: "label == %@", name)).allElementsBoundByIndex
                .filter { $0.exists && $0.frame.width > 0 && !navFrames.contains($0.frame) }
                .max { $0.frame.minX < $1.frame.minX }   // a page's own button of the same name sits left of the tabs
            return b.map { (name, $0.frame) }
        }
    }

    // An element that is not on screen has no frame to read (reading it fails the test), so it is noted as absent.
    private func where_(_ e: XCUIElement) -> String { e.exists ? "\(e.frame)" : "absent" }

    private func note(_ app: XCUIApplication, _ what: String) {
        print("UI-NOTE duo \(what): window \(app.windows.firstMatch.exists ? "\(app.windows.firstMatch.frame)" : "absent"), "
              + "box \(where_(box(app))), first row \(where_(row(app))), tab bars \(app.tabBars.count), tabs \(tabs(app))")
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        // No dot in the name: the result bundle takes everything after the first dot as the file's extension.
        a.name = "design-shot-11677-" + (env["KOSMOS_DUO_ARM"] ?? "duo").replacingOccurrences(of: ".", with: "_") + "-" + name
        a.lifetime = .keepAlways
        add(a)
    }

    // PROBE ONLY (never merged): where each toolbar placement puts sort and + on the unfolded Duo.
    func testProbeBar() throws {
        guard env["KOSMOS_UI_DUO"] == "1" else { throw XCTSkip("probe") }
        for v in ["", "after", "principal"] {
            let app = XCUIApplication()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_THEME": "light", "KOSMOS_DUO_BAR": v]
            app.launch()
            _ = row(app).waitForExistence(timeout: 30); sleep(2)
            keep(app, "bar-" + (v.isEmpty ? "now" : v))
            let add = app.buttons["Add agent"].firstMatch
            let sort = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sort'")).firstMatch
            print("UI-NOTE probe \(v.isEmpty ? "now" : v): add \(where_(add)), sort \(where_(sort)), navbar \(where_(app.navigationBars.firstMatch)), tabs \(tabs(app)), window \(app.windows.firstMatch.frame), traits \(app.descendants(matching: .any)["probe-traits"].firstMatch.exists ? app.descendants(matching: .any)["probe-traits"].firstMatch.label : "absent")")
            app.terminate()
        }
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
            if expect == "side" || expect == "bottom" {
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
            app.terminate()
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
}
