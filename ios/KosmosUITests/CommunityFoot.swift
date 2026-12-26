import XCTest

// Drags the screen's List by `fraction` of the window's height (positive shows what is below), the way
// AutomationUITests.nudge does: from x 0.12, clear of the rows' menus and switches, slowly, with a hold before release,
// so the List does not keep moving afterwards (a swipe moves it about 700 pt and has skipped rows, kosmos#10309).
func dragList(_ app: XCUIApplication, by fraction: CGFloat = 1.0 / 3) {
    let height = app.windows.firstMatch.frame.height
    let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.12, dy: 0.5))
    start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -fraction * height)),
                withVelocity: .slow, thenHoldForDuration: 0.3)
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

// Moves the Automation screen down to the Community box's last row, then puts that row near the top of the screen so
// the footer under it and the Language box after it fill the rest. Returns whether the row and Language are hittable.
@discardableResult
func showFootOfCommunity(_ app: XCUIApplication) -> Bool {
    let (fold, language) = footOfCommunity(app)
    untilDone(60, { fold.exists && fold.isHittable }) { dragList(app) }
    // How far, as a fraction of the window, the row sits below a fifth of the way down; each drag is capped at a third,
    // so a row found low on the screen takes more than one.
    func below() -> CGFloat {
        guard fold.exists else { return 0 }
        let window = app.windows.firstMatch.frame
        return (fold.frame.midY - (window.minY + window.height * 0.2)) / window.height
    }
    untilDone(4, { below() <= 0.05 }) { dragList(app, by: min(below(), 1.0 / 3)) }
    return fold.exists && fold.isHittable && language.exists && language.isHittable
}
