import XCTest
import UIKit

// kosmos#9923: a file copied in another app goes into a chat or a room as an attachment, through the + tray's Paste, never
// as text. The runner puts a PDF on the pasteboard as Files does (Files' private mark and the bytes as com.adobe.pdf,
// measured on the card 12-05);
// the sample chat and room add a file at once, so the waiting file is seen without a Mac. CONTROL: words copied as Safari
// copies them (with a web archive, which is data) offer no Paste in the tray. Skipped unless KOSMOS_UI_PLUS=1 is given to
// the test runner (TEST_RUNNER_KOSMOS_UI_PLUS). Run headless (as CI and xcodebuild run it): a Simulator app that syncs
// the Mac's pasteboard could replace what the runner put there, which the check before the tap names.
final class PasteFileUITests: XCTestCase {
    override func setUp() { super.setUp(); continueAfterFailure = false }
    override func tearDown() { UIPasteboard.general.items = []; super.tearDown() }

    private let pdf = Data("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n".utf8)

    private func shot(_ app: XCUIApplication, _ name: String) {
        let s = XCTAttachment(screenshot: app.screenshot()); s.name = name; s.lifetime = .keepAlways; add(s)
    }

    private func launch(room: Bool) throws -> XCUIApplication {
        guard ProcessInfo.processInfo.environment["KOSMOS_UI_PLUS"] == "1" else { throw XCTSkip("set TEST_RUNNER_KOSMOS_UI_PLUS=1") }
        let app = XCUIApplication()
        app.launchEnvironment = (room
            ? ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_TAB": "projects", "KOSMOS_SAMPLE_PROJECT": "springcatalogue"]
            : ["KOSMOS_SAMPLE_AGENTS": "1", "KOSMOS_SAMPLE_OPEN": "dana"]).merging(["KOSMOS_SAMPLE_PHOTOS": "all"]) { $1 }
        app.launch()
        return app
    }

    private func openTray(_ app: XCUIApplication, plus label: String) -> XCUIElement {
        let plus = app.buttons[label]
        XCTAssertTrue(plus.waitForExistence(timeout: 20), "the + did not show")
        plus.tap()
        let panel = app.descendants(matching: .any)["attach-panel"]
        XCTAssertTrue(panel.waitForExistence(timeout: 5), "the tray did not open")
        KeyboardSlideUITests.settle(panel)
        return panel
    }

    // The tray's Paste: iOS draws a PasteButton itself, so its identifier may not reach the test; its own label "Paste" is
    // the other way to find it (review 2). Either, in the tray.
    private func pasteButton(_ panel: XCUIElement) -> XCUIElement {
        panel.buttons.matching(NSPredicate(format: "identifier == 'attach-paste' OR label == 'Paste'")).firstMatch
    }

    private func pastesAFile(room: Bool, plus: String) throws {
        let app = try launch(room: room)
        // Set just before the tray reads it, and seen there: a pasteboard replaced from outside fails here, not as a missing Paste.
        // As Files copies it (measured on the card 12-05): its private mark first, then the PDF (review 7).
        UIPasteboard.general.items = [["com.apple.DocumentManager.FINode.File": Data(), "com.adobe.pdf": pdf]]
        XCTAssertTrue(UIPasteboard.general.types.contains("com.adobe.pdf"), "the PDF is not on the pasteboard: \(UIPasteboard.general.types)")
        let panel = openTray(app, plus: plus)
        let paste = pasteButton(panel)
        XCTAssertTrue(paste.waitForExistence(timeout: 5), "the tray offers no Paste with a PDF copied")
        shot(app, "tray-with-paste")
        let chip = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Remove ' AND label ENDSWITH '.pdf'")).firstMatch
        XCTAssertFalse(chip.exists, "CONTROL: a PDF was already waiting before Paste was tapped")
        paste.tap()
        // iOS's PasteButton is the person's own paste: no "Allow Paste" question. Looked for on SpringBoard only; the file
        // waiting below is what shows the paste went through. The chip is matched by its .pdf, not by the name iOS gives
        // the item (Pasted <date> when it gives none), so a named item still counts.
        XCTAssertFalse(XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow Paste"].waitForExistence(timeout: 2), "iOS showed Allow Paste on SpringBoard (it may draw it elsewhere: the chip below is the real evidence)")
        XCTAssertTrue(chip.waitForExistence(timeout: 10), "the pasted PDF is not waiting to be sent")
        shot(app, "pasted-file-waiting")
    }

    func testAPDFCopiedInFilesIsPastedIntoAChatAsAFile() throws { try pastesAFile(room: false, plus: "Add a photo or file") }
    func testAPDFCopiedInFilesIsPastedIntoARoomAsAFile() throws { try pastesAFile(room: true, plus: "Add a file to this conversation") }

    // CONTROL: words are words, even copied as Safari copies them, with a web archive beside the text (data, not text): the
    // tray offers no Paste (the box's own menu pastes them). Review 1: a plain string alone was refused by every version.
    func testCopiedWordsOfferNoPasteInTheTray() throws {
        let app = try launch(room: false)
        UIPasteboard.general.items = [["public.utf8-plain-text": "file:///var/mobile/Library/SMS/Attachments/a.pdf",
                                       "com.apple.webarchive": Data("<plist/>".utf8)]]
        XCTAssertTrue(UIPasteboard.general.types.contains("com.apple.webarchive"), "the words are not on the pasteboard as Safari puts them")
        let panel = openTray(app, plus: "Add a photo or file")
        XCTAssertTrue(panel.buttons["Files"].waitForExistence(timeout: 5), "the tray's row did not show")
        // Waited for, not read at once: whether Paste shows is set as the tray appears (review 6).
        XCTAssertFalse(pasteButton(panel).waitForExistence(timeout: 3), "the tray offered Paste for copied words")
    }
}
