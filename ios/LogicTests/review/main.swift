import Foundation

// kosmos#10691: the App Store rating ask's rules (ReviewAskLogic), run on a Mac. Every refusal has a calm control beside
// it, so a rule that never fires (or always fires) shows as a FAIL.
var failures = 0
func check(_ ok: Bool, _ what: String) { if ok { print("ok   " + what) } else { failures += 1; print("FAIL " + what) } }

let t0 = Date(timeIntervalSince1970: 1_800_000_000)
let calm = ReviewAskLogic.Moment(onAgentsList: true, listUpFor: 3)
check(ReviewAskLogic.calm(calm), "CONTROL: the calm moment the tests start from is calm")

// Opens: four cold starts do not ask, the fifth does.
var r = ReviewAskLogic()
for i in 1...4 {
    r.cameToFront(cold: true, now: t0)
    check(!r.shouldAsk(calm, version: "1.0", now: t0), "open \(i) does not ask")
}
r.cameToFront(cold: true, now: t0)
check(r.opens == 5 && r.shouldAsk(calm, version: "1.0", now: t0), "the 5th open asks on a calm Agents list")

// One ask per open: after asking, the same open does not ask again.
r.asked(version: "1.0", now: t0)
check(!r.shouldAsk(calm, version: "1.0", now: t0), "no second ask in the same open")

// What counts as an open.
var o = ReviewAskLogic()
o.cameToFront(cold: true, now: t0)
o.wentToBackground(now: t0); o.cameToFront(cold: false, now: t0.addingTimeInterval(60))
check(o.opens == 1, "a return after 1 minute away is not an open")
o.wentToBackground(now: t0); o.cameToFront(cold: false, now: t0.addingTimeInterval(29 * 60 + 59))
check(o.opens == 1, "a return after 29 min 59 s is not an open")
o.wentToBackground(now: t0); o.cameToFront(cold: false, now: t0.addingTimeInterval(30 * 60))
check(o.opens == 2, "CONTROL: a return after 30 minutes away is an open")
o.cameToFront(cold: false, now: t0.addingTimeInterval(99 * 60))
check(o.opens == 2, "a return with no background before it (Control Center, Face ID) is not an open")
o.wentToBackground(now: t0); o.cameToFront(cold: true, now: t0.addingTimeInterval(5))
check(o.opens == 3, "a cold start is an open however short the time away")

// Each excluded state refuses at the 5th open, and the calm moment beside it asks.
func atFifth() -> ReviewAskLogic { var x = ReviewAskLogic(); for _ in 1...5 { x.cameToFront(cold: true, now: t0) }; return x }
let five = atFifth()
var states: [(String, ReviewAskLogic.Moment)] = []
var m = calm; m.onAgentsList = false; states.append(("not on the Agents list (a chat open, no agents, or another tab)", m))
m = calm; m.listUpFor = 1.9; states.append(("the list up for less than 2 s", m))
m = calm; m.typing = true; states.append(("while typing", m))
m = calm; m.signingIn = true; states.append(("during sign-in", m))
m = calm; m.locked = true; states.append(("behind the lock", m))
m = calm; m.settingUp = true; states.append(("during setup (a new agent, a new project, an invite)", m))
m = calm; m.connectionFailed = true; states.append(("on a failed connection", m))
for (what, moment) in states {
    check(!five.shouldAsk(moment, version: "1.0", now: t0), "no ask \(what)")
}
check(five.shouldAsk(calm, version: "1.0", now: t0), "CONTROL: the same 5th open asks once calm")

// An error in the open: that open does not ask, and a later calm open does.
var e = atFifth()
e.sawError()
check(!e.shouldAsk(calm, version: "1.0", now: t0), "no ask in an open that had an error")
e.cameToFront(cold: true, now: t0)
check(e.shouldAsk(calm, version: "1.0", now: t0), "CONTROL: the next open, with no error, asks")

// A 5th open that is never calm: the ask waits for a later open that is.
var w = atFifth()
check(!w.shouldAsk(states[2].1, version: "1.0", now: t0), "the 5th open while typing does not ask")
w.cameToFront(cold: true, now: t0)
check(w.opens == 6 && w.shouldAsk(calm, version: "1.0", now: t0), "the 6th open, calm, asks")

// Asking again: 120 days AND a new version, both needed.
var a = atFifth(); a.asked(version: "1.0", now: t0)
let later = t0.addingTimeInterval(ReviewAskLogic.againAfter)
a.cameToFront(cold: true, now: t0.addingTimeInterval(86_400))
check(!a.shouldAsk(calm, version: "1.1", now: t0.addingTimeInterval(86_400)), "a new version a day later does not ask")
a.cameToFront(cold: true, now: later)
check(!a.shouldAsk(calm, version: "1.0", now: later), "120 days later on the same version does not ask")
check(!a.shouldAsk(calm, version: "1.1", now: later.addingTimeInterval(-1)), "a new version 1 s short of 120 days does not ask")
check(a.shouldAsk(calm, version: "1.1", now: later), "CONTROL: 120 days later on a new version asks")

// The saved record.
let suite = "kosmos.review.tests.\(getpid())"
let d = UserDefaults(suiteName: suite)!
d.removePersistentDomain(forName: suite)
check(ReviewAskLogic.load(d) == ReviewAskLogic(), "no record yet reads as a new one")
var s = atFifth(); s.wentToBackground(now: t0); s.asked(version: "1.0", now: t0); s.sawError()
s.save(d)
check(ReviewAskLogic.load(d) == s, "the record reads back as saved")
// A record missing some fields (one saved by another version of the app) keeps the ones it has.
d.set(Data(#"{"askedVersion":"1.0","askedAt":0,"extra":true}"#.utf8), forKey: ReviewAskLogic.key)
let partial = ReviewAskLogic.load(d)
check(partial.askedVersion == "1.0" && partial.askedAt != nil && partial.opens == 0,
      "a record missing fields keeps its last ask (\(String(describing: partial.askedVersion)))")
d.set(Data("not json".utf8), forKey: ReviewAskLogic.key)
check(ReviewAskLogic.load(d) == ReviewAskLogic(), "a bad stored value reads as a new record")
d.removePersistentDomain(forName: suite)

print(failures == 0 ? "VERDICT: PASS (review)" : "VERDICT: FAIL (review: \(failures) failed)")
exit(failures == 0 ? 0 : 1)
