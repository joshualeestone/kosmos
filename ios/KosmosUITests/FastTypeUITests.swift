import XCTest

// kosmos#10145: does a box lose or double a key when a line is typed at full speed? ComposerSendUITests' room case once
// read "Rom one\nRoom twoo" (PR #9935's run 47459399494), and on main the room case went red or flaky 2 times in 15 UIKit
// runs while the chat case never did. The lead: the lost key was key 2, the moment the first letter brings the Post
// button in place of the microphone and the room's box lays itself out again.
//
// This is a measurement, not part of the sample run: it needs TEST_RUNNER_KOSMOS_UI_PLUS=1 and TEST_RUNNER_KOSMOS_FASTTYPE=1,
// and runs alone: xcodebuild test ... -only-testing:KosmosUITests/FastTypeUITests
// Each test types the same line `rounds` times into an empty box, one typeText each, and fails with how many came out wrong and
// at which character each first went wrong. Room wrong and chat right on the same run points at the room's box; both
// wrong at about the same rate points at XCTest's typing; wrong answers clustered at character 2 point at the Post swap.
final class FastTypeUITests: XCTestCase {
    private let line = "The quick brown fox jumps over a lazy dog"
    private let rounds = 8   // kosmos#10145 hosted run: 20 rounds can pass ui-sample's 420 s per-test limit

    override func setUp() { super.setUp(); continueAfterFailure = false }

    private func launch(_ env: [String: String]) throws -> XCUIApplication {
        let e = ProcessInfo.processInfo.environment
        guard e["KOSMOS_UI_PLUS"] == "1", e["KOSMOS_FASTTYPE"] == "1" else {
            throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1 and TEST_RUNNER_KOSMOS_FASTTYPE=1")
        }
        let app = XCUIApplication()
        app.launchEnvironment = env
        UIKitListArm.set(app)
        app.launch()
        return app
    }

    func testARoomBoxKeepsEveryKeyAtFullSpeed() throws {
        let app = try launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"])
        let field = app.textFields.matching(NSPredicate(format: "label == 'Post to everyone on this project'")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 30), "no room message box")
        measure(app, field, where: "room", empty: "Message Spring catalogue")
    }

    func testAChatBoxKeepsEveryKeyAtFullSpeed() throws {
        let app = try launch(["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"])
        let field = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Message Dana'")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 30), "no chat message box")
        measure(app, field, where: "chat", empty: "Message Dana")
    }

    private func text(_ field: XCUIElement) -> String { (field.value as? String) ?? "" }

    // The first character where `got` differs from the line, counted from 1 (past the end when one is a prefix).
    private func firstDifference(_ got: String) -> Int {
        let a = Array(line), b = Array(got)
        for i in 0..<min(a.count, b.count) where a[i] != b[i] { return i + 1 }
        return min(a.count, b.count) + 1
    }

    private func measure(_ app: XCUIApplication, _ field: XCUIElement, where place: String, empty placeholder: String) {
        field.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no on-screen keyboard")
        var wrong: [String] = []
        var leftovers: [String] = []   // review 2: a delete lost while clearing is not a key lost while typing
        var ran = 0
        for round in 1...rounds {
            ran = round
            field.typeText(line)
            // Settled: the box reads the line, or 2 s pass and what it reads then is the answer.
            let settled = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in self.text(field) == self.line }, object: nil)
            if XCTWaiter().wait(for: [settled], timeout: 2) != .completed {
                let got = text(field)
                wrong.append("round \(round): char \(firstDifference(got)), \(got.debugDescription)")
            }
            if let left = clear(field, placeholder) {
                leftovers.append("after round \(round): clearing left \(left.debugDescription)")
                if let still = clear(field, placeholder) {   // one more try; a box that will not empty ends the run with what it has
                    leftovers.append("after round \(round): still \(still.debugDescription), stopped")
                    break
                }
            }
        }
        let report = "\(place): \(wrong.count) of \(ran) lines came out wrong" + (wrong.isEmpty ? "" : "\n" + wrong.joined(separator: "\n"))
            + (leftovers.isEmpty ? "" : "\nclearing (not counted as typing): " + leftovers.joined(separator: "; "))
        let a = XCTAttachment(string: report); a.name = "fasttype \(place)"; a.lifetime = .keepAlways; add(a)
        print("fasttype " + report.replacingOccurrences(of: "\n", with: " | "))   // review 3: also in xcodebuild's log, beside the attachment
        XCTAssertTrue(wrong.isEmpty && leftovers.isEmpty, report)   // a leftover fails too, so the result bundle is uploaded
    }

    // Empty the box, one delete at a time, so the clearing cannot itself race. A box holding nothing can read its
    // placeholder, so empty means: nothing, or exactly that placeholder.
    // Review 2: a leftover ("T", "The") is returned, so it is reported as clearing and never read as the next round's
    // lost key; nothing here fails the test before its report is attached.
    private func clear(_ field: XCUIElement, _ placeholder: String) -> String? {
        for _ in 0..<(text(field).count + 5) { field.typeText(XCUIKeyboardKey.delete.rawValue) }
        // Review 3: empty is nothing, or exactly the box's own placeholder; any other text ("Te", "Thee", " ") is a leftover.
        // Review 4: the placeholder is named by the caller, as placeholderValue reads "" while the box still holds words.
        let empty: (String) -> Bool = { t in t.isEmpty || t == placeholder }
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in empty(self.text(field)) }, object: nil)
        return XCTWaiter().wait(for: [gone], timeout: 5) == .completed ? nil : text(field)
    }
}
