import XCTest

// kosmos#11662: a copy restored onto another phone opens signed out, and the sign-in screen's email step says why
// (NewPhone.words). The sample sign-in (KOSMOS_SAMPLE_SIGNIN, a Debug build) shows the email step; "newphone" turns the
// note on, "email" is the same screen without it, the control.
final class NewPhoneUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testAMovedCopySaysWhyItIsSignedOut() {
        let plain = XCUIApplication()
        plain.launchEnvironment["KOSMOS_SAMPLE_SIGNIN"] = "email"
        plain.launch()
        XCTAssertTrue(plain.textFields["Email address"].waitForExistence(timeout: 15), "the sign-in screen is not showing")
        XCTAssertFalse(plain.staticTexts["signin-new-phone"].waitForExistence(timeout: 2), "CONTROL: the plain sign-in screen shows the new-phone note")
        plain.terminate()

        let moved = XCUIApplication()
        moved.launchEnvironment["KOSMOS_SAMPLE_SIGNIN"] = "newphone"
        moved.launch()
        let note = moved.staticTexts["signin-new-phone"]
        XCTAssertTrue(note.waitForExistence(timeout: 15), "a moved copy's sign-in screen does not say why it is signed out")
        XCTAssertTrue(note.label.contains("Sign in again here"), "the note's words: \(note.label)")
        XCTAssertTrue(moved.textFields["Email address"].exists, "the note is not on the email step")
        moved.terminate()
    }
}
