import XCTest

// kosmos#9932: a message box is a SwiftUI TextField with a vertical axis. iOS 18 and later report it to UI tests as
// a text field; iOS 17 reports the same box as a text view (measured on iOS 17.5, run 49972070091: the hierarchy held
// "TextView ... label: 'Post to everyone on this project'", and every query of app.textFields missed it).
extension XCUIApplication {
    /// The typing boxes matching `predicate`, whichever of the two element types the running iOS reports them as.
    func textBoxes(matching predicate: NSPredicate) -> XCUIElementQuery {
        let either = NSPredicate(format: "elementType == %lu OR elementType == %lu",
                                 XCUIElement.ElementType.textField.rawValue, XCUIElement.ElementType.textView.rawValue)
        return descendants(matching: .any).matching(NSCompoundPredicate(andPredicateWithSubpredicates: [either, predicate]))
    }
}
