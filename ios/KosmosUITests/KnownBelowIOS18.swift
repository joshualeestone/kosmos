import XCTest

// kosmos#9932 and kosmos#11349: on the iOS 17.5 simulator a drag never scrolls the chat or room list, so the checks that
// need one fail there (15 of the oldest-iOS job's 36, runs 49988678167 and 50000206624). Each such check calls this first.
// On iOS 18 and later it does nothing. Below 18 (iOS 16 and 17) the check still runs, its failures are listed in the log
// as expected, naming #11349, and a UI-NOTE line says it was excused, so every green run there shows what it did not test.
// The job's other checks fail it as before. Not strict, since one of the 15 (a room jump) has passed once there, so nothing
// says when #11349 is fixed: take every call out then.
extension XCTestCase {
    func knownToFailBelowIOS18(_ why: String = "a drag never scrolls the chat or room list") {
        if #unavailable(iOS 18) {
            print("UI-NOTE kosmos#11349 excused below iOS 18: \(name): \(why)")
            XCTExpectFailure("kosmos#11349: \(why)", strict: false)
        }
    }
}
