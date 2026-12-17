import XCTest

// kosmos#9932 and kosmos#11349: on the iOS 17.5 simulator a drag never scrolls the chat or room list, so the checks that
// need one fail there (15 of the oldest-iOS job's 36, runs 49988678167 and 50000206624). Each such check calls this first.
// On iOS 18 and later it does nothing. On iOS 17 the check still runs and its failures are listed in the log as expected,
// naming #11349; the job's other checks fail it as before. Not strict: one of the 15 (a room jump) has passed once there.
// Take every call out when #11349 is fixed.
extension XCTestCase {
    func knownToFailOnIOS17WithoutDrags() {
        if #unavailable(iOS 18) {
            XCTExpectFailure("kosmos#11349: on iOS 17 a drag never scrolls the chat or room list", strict: false)
        }
    }
}
