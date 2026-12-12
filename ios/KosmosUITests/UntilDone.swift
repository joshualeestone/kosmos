import Foundation

// kosmos#10927: runs `step` up to `times` times, stopping as soon as `done` is true (asked before each step).
// It replaces `for _ in 0..<n where !done { step }`: a Swift `where` filters each pass and never ends the loop, so the
// condition (an XCUITest query of the whole accessibility tree, seconds each on a long screen) was asked on every
// remaining pass after the row was reached. Same step count as the old loop when the row is never reached.
// One difference, kept on purpose (named in #10925's review): the old loop stepped again if `done` went back to false
// after being true. XCUITest waits for the app to settle after each step, and the assert after each loop still fails
// a row that is not there.
func untilDone(_ times: Int, _ done: () -> Bool, _ step: () -> Void) {
    var n = 0
    while n < times && !done() { n += 1; step() }
}
