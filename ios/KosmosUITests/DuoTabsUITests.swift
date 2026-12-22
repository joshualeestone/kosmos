import XCTest

// kosmos#11677: on the iPhone Duo simulator itself (not the size-class stand-in DuoPanesUITests use), unfolded and turned
// sideways, the tabs stand in the trailing column beside the clock: right of both panes, over neither the agent list nor
// the message box. Upright, whatever bar the system draws covers neither. Sample agents only.
// Run by .github/workflows/ios-duo.yml, which builds the app once per Xcode and runs this class on the Duo simulator:
//   KOSMOS_UI_DUO=1           run at all (skipped everywhere else: an ordinary iPhone has no such column)
//   KOSMOS_DUO_EXPECT=side    assert the side column; =record only notes the frames and keeps the shots (the arm built
//                             with an older Xcode, kept as the control that shows what the check sees when the app is
//                             not given the column)
//   KOSMOS_DUO_ARM=<name>     names the shots, so the arms' pictures do not collide
final class DuoTabsUITests: XCTestCase {
    private var env: [String: String] { ProcessInfo.processInfo.environment }
    private var asserting: Bool { env["KOSMOS_DUO_EXPECT"] == "side" }
    private let tabNames = ["Agents", "Projects", "Tasks", "Settings"]

    override func setUp() { super.setUp(); continueAfterFailure = true }
    override func tearDown() { XCUIDevice.shared.orientation = .portrait; super.tearDown() }

    private func launch(dark: Bool) throws -> XCUIApplication {
        guard env["KOSMOS_UI_DUO"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_DUO=1 (the ios-duo workflow does)") }
        let app = XCUIApplication()
        app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana",
                                 "KOSMOS_SAMPLE_THEME": dark ? "dark" : "light"]
        app.launch()
        XCTAssertTrue(box(app).waitForExistence(timeout: 30), "the open chat's message box never appeared")
        // Turned once the app is up: set before the launch, run 50974495910 stayed upright in both arms.
        XCUIDevice.shared.orientation = .landscapeLeft
        sleep(2)   // the rotation's animation
        return app
    }

    private func box(_ app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
    }
    private func row(_ app: XCUIApplication) -> XCUIElement { app.staticTexts["Cleo"].firstMatch }

    // The tab buttons the app has (Tasks is earned, so it may be absent), wherever the system put them.
    private func tabs(_ app: XCUIApplication) -> [(String, CGRect)] {
        tabNames.compactMap { name in
            let b = app.tabBars.buttons[name].firstMatch
            return b.exists && b.frame.width > 0 ? (name, b.frame) : nil
        }
    }

    // The agent list's rows on screen: the cells left of the message box.
    private func listRows(_ app: XCUIApplication) -> [CGRect] {
        let edge = box(app).frame.minX
        return app.cells.allElementsBoundByIndex.map(\.frame).filter { $0.width > 0 && $0.maxX <= edge + 1 }
    }

    // An element that is not on screen has no frame to read (reading it fails the test), so it is noted as absent.
    private func where_(_ e: XCUIElement) -> String { e.exists ? "\(e.frame)" : "absent" }

    // The empty height between the message box and the bottom of the app's window, in points (a band Josh saw on the
    // unfolded Duo sits there). "unknown" when either is not on screen.
    private func gapBelowBox(_ app: XCUIApplication) -> String {
        let w = app.windows.firstMatch, b = box(app)
        guard w.exists, b.exists else { return "unknown" }
        return "\(Int((w.frame.maxY - b.frame.maxY).rounded()))"
    }

    private func note(_ app: XCUIApplication, _ what: String) {
        let screen = XCUIScreen.main.screenshot().image
        print("UI-NOTE duo \(what): orientation \(XCUIDevice.shared.orientation.rawValue), window \(app.windows.firstMatch.exists ? "\(app.windows.firstMatch.frame)" : "absent"), "
              + "screen \(screen.size) at scale \(screen.scale), box \(where_(box(app))), first row \(where_(row(app))), "
              + "cells \(app.cells.count), tabs \(tabs(app)), tab bars \(app.tabBars.count), "
              + "below the box to the window's bottom \(gapBelowBox(app))")
        // What is on screen, element by element, so a missing element can be read off the log rather than guessed at.
        for line in app.debugDescription.split(separator: "\n").prefix(250) { print("UI-TREE duo \(what): \(line)") }
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        // No dot in the name: the result bundle takes everything after the first dot as the file's extension.
        a.name = "design-shot-11677-" + (env["KOSMOS_DUO_ARM"] ?? "duo").replacingOccurrences(of: ".", with: "_") + "-" + name
        a.lifetime = .keepAlways
        add(a)
    }

    private func checkSideways(_ app: XCUIApplication, _ label: String) {
        note(app, label)
        guard asserting else { return }
        XCTAssertTrue(row(app).exists, "\(label): the agent list is not on screen beside the chat")
        guard row(app).exists else { return }
        let b = box(app).frame, r = row(app).frame
        XCTAssertTrue(b.width > 0 && r.width > 0 && b.minX > r.maxX, "\(label): the list and the chat are not side by side")
        let found = tabs(app)
        XCTAssertTrue(found.contains { $0.0 == "Agents" } && found.contains { $0.0 == "Settings" },
                      "\(label): the Agents and Settings tabs were not found (\(found))")
        let rows = listRows(app)
        for (name, f) in found {
            XCTAssertGreaterThanOrEqual(f.minX, b.maxX, "\(name) is not right of the chat pane: \(f) against the box \(b)")
            XCTAssertFalse(f.intersects(b), "\(name) covers the message box")
            for cell in rows { XCTAssertFalse(f.intersects(cell), "\(name) covers a row of the agent list (\(cell))") }
        }
    }

    func testUnfoldedSidewaysTabsInTheTrailingColumn() throws {
        let app = try launch(dark: false)
        keep(app, "sideways-light")   // first, so a failing check still leaves the picture
        checkSideways(app, "sideways, light")
    }

    func testUnfoldedSidewaysDark() throws {
        let app = try launch(dark: true)
        keep(app, "sideways-dark")
        checkSideways(app, "sideways, dark")
    }

    // Josh 12-22 04:57: on the unfolded Duo the tabs belong in the trailing strip in the single-pane view too. Upright on
    // the agent list (no chat open, so the app does not hide the tab bar), every element named after a tab is noted with
    // its kind and frame, wherever the system drew it, beside a picture.
    func testUnfoldedUprightListTabs() throws {
        guard env["KOSMOS_UI_DUO"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_DUO=1 (the ios-duo workflow does)") }
        for dark in [false, true] {
            let app = XCUIApplication()
            app.launchEnvironment = ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_THEME": dark ? "dark" : "light"]
            app.launch()
            XCTAssertTrue(row(app).waitForExistence(timeout: 30), "the agent list never appeared")
            XCUIDevice.shared.orientation = .portrait
            sleep(2)
            keep(app, "list-upright-" + (dark ? "dark" : "light"))
            for name in tabNames {
                let all = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name)).allElementsBoundByIndex
                let seen = all.filter { $0.exists }.map { "\($0.elementType.rawValue) \($0.frame)" }
                print("UI-NOTE duo list upright \(dark ? "dark" : "light"): \(name) -> \(seen.isEmpty ? "none" : seen.joined(separator: "; "))")
            }
            print("UI-NOTE duo list upright \(dark ? "dark" : "light"): window \(app.windows.firstMatch.frame), tab bars \(app.tabBars.count), tabs \(tabs(app))")
            if !dark { for line in app.debugDescription.split(separator: "\n").prefix(250) { print("UI-TREE duo list upright: \(line)") } }
            app.terminate()
        }
    }

    // Upright, Apple keeps a bar along the bottom; it must still leave the message box clear.
    func testUnfoldedUprightNothingCoversTheBox() throws {
        let app = try launch(dark: false)
        XCUIDevice.shared.orientation = .portrait
        XCTAssertTrue(box(app).waitForExistence(timeout: 10), "the message box went away on turning upright")
        sleep(2)   // the rotation's animation; frames read mid-turn describe neither layout
        keep(app, "upright-light")
        note(app, "upright")
        guard asserting else { return }
        let b = box(app).frame
        for (name, f) in tabs(app) { XCTAssertFalse(f.intersects(b), "upright: \(name) covers the message box") }
    }
}
