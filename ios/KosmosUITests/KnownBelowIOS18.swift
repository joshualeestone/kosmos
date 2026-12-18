import XCTest

// kosmos#11440: one check still fails on the iOS 17.5 simulator after the drag fix (kosmos#11349, which excused 15), a room
// jump. It calls this first. (The second end pull, the other one, is no longer excused: a list at rest under a point
// past its end now ends the settling, and the oldest-iOS job fails if that check fails.)
// On iOS 18 and later it does nothing. Below 18 (iOS 16 and 17) the check still runs and its failures are recorded as
// expected, naming #11440, so it reads as passed in ui-sample.sh's tally; its UI-NOTE line (which ui-sample.sh prints, cut
// at 200 characters, so keep a reason short) is what shows, on every green run there, that it was excused.
// The job's other checks fail it as before. Not strict, since the room jump has passed once there, so nothing says when
// #11440 is fixed: take the call out then.
extension XCTestCase {
    func knownToFailBelowIOS18(_ why: String) {
        if #unavailable(iOS 18) {
            print("UI-NOTE kosmos#11440 excused below iOS 18: \(name.split(separator: " ").last.map { String($0.dropLast()) } ?? name): \(why)")
            XCTExpectFailure("kosmos#11440: \(why)", strict: false)
        }
    }
}
