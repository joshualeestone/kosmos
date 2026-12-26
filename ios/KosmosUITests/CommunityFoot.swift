import XCTest

// A slow drag of about a third of the screen, which moves a List without the fling a swipe gives (a swipe moves the
// Automation List about 700 pt and has skipped rows: AutomationUITests.reveal, kosmos#10309). up: true moves the content
// up, showing what is below.
func dragList(_ app: XCUIApplication, up: Bool) {
    let window = app.windows.firstMatch
    let low = window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
    let high = window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.35))
    if up { low.press(forDuration: 0.1, thenDragTo: high) } else { high.press(forDuration: 0.1, thenDragTo: low) }
}

// kosmos#10514: the Community box's last row (its posts fold, found by identifier or by its words as AutomationUITests
// finds it) and the Language box after it (its picker, by identifier or label). A lazy List drops rows far off screen,
// so the Community box's footer between them is drawn only while both ends are near the screen. Callers assert.
func footOfCommunity(_ app: XCUIApplication) -> (fold: XCUIElement, language: XCUIElement) {
    let any = app.descendants(matching: .any)
    let language = any.matching(NSPredicate(format: "identifier == %@ OR label BEGINSWITH %@",
                                            "automation-language-choice", "The language your agents write to you in")).firstMatch
    let fold = any.matching(NSPredicate(format: "identifier == %@ OR label == %@ OR label == %@",
                                        "automation-mine-fold", "View all of them here, to delete one", "Hide them")).firstMatch
    return (fold, language)
}

// Moves the Automation screen, in short drags, until the Community box's last row and the Language box are both on
// screen: down until Language shows, then back while the fold is above the screen. Returns whether both are hittable.
@discardableResult
func showFootOfCommunity(_ app: XCUIApplication) -> Bool {
    let (fold, language) = footOfCommunity(app)
    untilDone(60, { language.exists && language.isHittable }) { dragList(app, up: true) }
    untilDone(4, { fold.exists && fold.isHittable }) { dragList(app, up: false) }
    return fold.exists && fold.isHittable && language.exists && language.isHittable
}
