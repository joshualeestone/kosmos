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

// A process ended in the background: its saved leftAt is dropped at the next launch, so that launch is one open,
// whichever of the return and the cold start the app hears first.
var k = ReviewAskLogic(); k.cameToFront(cold: true, now: t0); k.wentToBackground(now: t0)
let hoursLater = t0.addingTimeInterval(5 * 3600)
var k1 = k; k1.processStarted(); k1.cameToFront(cold: false, now: hoursLater); k1.cameToFront(cold: true, now: hoursLater)
check(k1.opens == 2, "a launch after the process ended is one open, return heard first (\(k1.opens) opens)")
var k2 = k; k2.processStarted(); k2.cameToFront(cold: true, now: hoursLater); k2.cameToFront(cold: false, now: hoursLater)
check(k2.opens == 2, "a launch after the process ended is one open, cold start heard first (\(k2.opens) opens)")
var k3 = k; k3.cameToFront(cold: false, now: hoursLater); k3.cameToFront(cold: true, now: hoursLater)
check(k3.opens == 3, "CONTROL: without processStarted the same launch counts twice")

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
e.wentToBackground(now: t0); e.cameToFront(cold: false, now: t0.addingTimeInterval(60))
check(!e.shouldAsk(calm, version: "1.0", now: t0), "a short return does not start a new open, so the error still holds")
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

// kosmos#10703: ReviewAsker needs UIKit, so it is not compiled here; its background case is read from the source. A
// keyboard left "up" by a background with no hide notification would refuse every later ask in that process.
// The runner's source folder when it gives one (run-review.sh <folder> runs against a broken copy), else this checkout.
let srcDir = ProcessInfo.processInfo.environment["KOSMOS_REVIEW_SRC"].flatMap { $0.isEmpty ? nil : $0 }
    ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../Kosmos").standardized.path
let askerPath = URL(fileURLWithPath: srcDir).appendingPathComponent("ReviewAsk.swift").path
let asker = (try? String(contentsOfFile: askerPath, encoding: .utf8)) ?? ""
let background = (asker.components(separatedBy: "case .background:").dropFirst().first?.components(separatedBy: "case .active:").first ?? "")
    .components(separatedBy: "\n").map { $0.components(separatedBy: "//").first ?? "" }.joined(separator: "\n")   // `//` comments cut, trailing ones too
check(!background.isEmpty, "CONTROL: ReviewAsk.swift's background case was found (\(askerPath))")
check(background.contains("inFront = false"), "CONTROL: the slice is the background case's code (it sets inFront)")
check(background.range(of: #"\bkeyboardUp\s*=\s*false\b"#, options: .regularExpression) != nil, "a background resets the keyboard flag, outside a // comment")

print(failures == 0 ? "VERDICT: PASS (review)" : "VERDICT: FAIL (review: \(failures) failed)")
exit(failures == 0 ? 0 : 1)
