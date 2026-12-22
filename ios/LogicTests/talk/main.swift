import Foundation
// Tests for Talk mode's decisions (kosmos#11644). Ends with one verdict line.
setvbuf(stdout, nil, _IOLBF, 0)
var passed = 0
var failed = 0
func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() { passed += 1; print("  ok   \(name)") } else { failed += 1; print("  FAIL \(name) (line \(line))") }
}
func section(_ name: String) { print(name) }
let t0 = Date(timeIntervalSince1970: 1_000_000)
func at(_ s: Double) -> Date { t0.addingTimeInterval(s) }

section("the pause before a send")
check(Talk.countdownLeft(words: "", heardAt: t0, now: at(10)) == nil, "nothing heard: no countdown, however long the quiet")
check(Talk.countdownLeft(words: "  \n", heardAt: t0, now: at(10)) == nil, "spaces only: no countdown")
check(Talk.countdownLeft(words: "hi", heardAt: nil, now: at(10)) == nil, "no time heard: no countdown")
check(Talk.countdownLeft(words: "hi", heardAt: t0, now: at(1.49)) == nil, "under 1.5 s of quiet: still listening")
check(Talk.countdownLeft(words: "hi", heardAt: t0, now: at(1.5)) == 2, "at 1.5 s: Sending in 2")
check(Talk.countdownLeft(words: "hi", heardAt: t0, now: at(2.6)) == 1, "a second later: Sending in 1")
check(Talk.countdownLeft(words: "hi", heardAt: t0, now: at(3.5)) == 0, "at 3.5 s: send")
check(Talk.countdownLeft(words: "hi", heardAt: t0, now: at(9)) == 0, "past it: still send, never negative")
check(Talk.countdownLeft(words: "hi there", heardAt: at(3), now: at(3.5)) == nil, "talking again moves the time heard: the countdown goes")

section("which reply is read")
let you = Talk.Row(id: "1", fromAgent: false, text: "how is it going")
let old = Talk.Row(id: "0", fromAgent: true, text: "Earlier answer.")
let a1 = Talk.Row(id: "2", fromAgent: true, text: "Looking now.")
let a2 = Talk.Row(id: "3", fromAgent: true, text: "Done: **two** files changed.")
func nx(_ rows: [Talk.Row], read: Set<String>, asked: Set<String> = []) -> Talk.Next { Talk.next(rows: rows, read: read, asked: asked, agent: "Ana") }
check(nx([old, you], read: ["0"]) == .none, "nothing new from the agent: nothing read")
check(nx([old, you, a1], read: ["0", "1"]) == .read(id: "2", text: "Looking now."), "the new agent row is read")
check(nx([old, you, a1, a2], read: ["0", "1"]) == .read(id: "3", text: "Done: two files changed."), "two new rows: only the newest, its marks gone")
check(nx([old, you, a1], read: ["0", "1", "2"]) == .none, "a row already read is not read again")
check(nx([you], read: []) == .none, "the person's own row is never read")
let ask = Talk.Row(id: "4", fromAgent: true, text: "Run `rm build`?", asking: true, buttons: true)
check(nx([you, ask], read: ["1"]) == .askTap(id: "4", text: "Ana is asking permission. Run rm build? Answer with a tap on the screen."),
      "a permission question with buttons here: read, and it asks for a tap")
var noButtons = ask; noButtons.buttons = false
check(nx([you, noButtons], read: ["1"]) == .askTap(id: "4", text: "Ana is asking permission. Run rm build? Answer it on your computer."),
      "review 1: no buttons on the phone: it says the computer, never a tap that is not there")
var answeredAsk = ask; answeredAsk.asking = false
check(nx([you, answeredAsk], read: ["1"]) == .read(id: "4", text: "Run rm build?"), "control: the same row no longer asking is read as words")
check(nx([you, ask], read: ["1", "4"]) == .askTap(id: "4", text: "Ana is asking permission. Run rm build? Answer with a tap on the screen."),
      "review 1: a row read as words that becomes a permission is asked aloud (a spoken yes must not answer it)")
check(nx([you, ask], read: ["1", "4"], asked: ["4"]) == .none, "a permission already asked aloud is not asked again")
check(nx([ask, a1], read: ["4"]) == .askTap(id: "4", text: "Ana is asking permission. Run rm build? Answer with a tap on the screen."),
      "a permission comes before a newer reply")
check(nx([you, ask, a1], read: ["1"], asked: ["4"]) == .read(id: "2", text: "Looking now."), "once asked, the newer reply is read")
check(!Talk.answered("4", rows: [you, ask]) && Talk.answered("4", rows: [you, answeredAsk]) && Talk.answered("4", rows: [you]),
      "answered once it stops asking, or is gone")
check(nx([Talk.Row(id: "5", fromAgent: true, text: "  ")], read: []) == .none, "an empty reply reads nothing")

section("whether a permission is still waiting (review 2: the chat's own rule)")
check(Talk.asking(permission: true, newestAsk: true, liveButtons: true, agentWaiting: true), "the newest permission, buttons live, agent waiting: asking")
check(Talk.asking(permission: true, newestAsk: true, liveButtons: false, agentWaiting: true), "no buttons on the phone but the agent waits: asking")
check(Talk.asking(permission: true, newestAsk: true, liveButtons: true, agentWaiting: false), "buttons live before the agent's state arrives: asking")
check(!Talk.asking(permission: true, newestAsk: true, liveButtons: false, agentWaiting: false), "answered (buttons gone, agent no longer waiting): not asking, so Talk moves on")
check(!Talk.asking(permission: true, newestAsk: false, liveButtons: true, agentWaiting: true), "an older permission in the history: not asking")
check(!Talk.asking(permission: false, newestAsk: true, liveButtons: true, agentWaiting: true), "a plain question: not a permission")

section("only words said since the microphone opened count (review 1)")
check(!Talk.added(box: "an old draft", start: "an old draft"), "a draft already in the box is not heard words")
check(!Talk.added(box: "an old draft ", start: "an old draft"), "a trailing space is not words")
check(Talk.added(box: "an old draft and more", start: "an old draft"), "words added after it are")
check(Talk.added(box: "hello", start: ""), "an empty box, then words")
check(!Talk.added(box: "  ", start: ""), "spaces only are not words")

section("what is said aloud")
check(Talk.spoken("Here:\n```swift\nlet x = 1\n```\nThat is all.") == "Here: (code on screen) That is all.", "a code block is announced, not spelled")
check(Talk.spoken("Run `make test` now") == "Run make test now", "inline code keeps its words")
check(Talk.spoken("See https://example.com/a?b=1 for more") == "See a link for more", "a bare link is a link")
check(Talk.spoken("See [the docs](https://example.com/d) first") == "See the docs first", "a named link says its name")
check(Talk.spoken("# Title\n- one\n- two\n> quoted") == "Title one two quoted", "headings, bullets and quotes lose their marks")
let long = String(repeating: "This sentence is ten words long and it ends here. ", count: 20)
let cut = Talk.spoken(long)
check(cut.count <= Talk.readMax + 30 && cut.hasSuffix("ends here. The rest is on screen."), "a long reply stops at a sentence end and says the rest is on screen")
let runOn = String(repeating: "word ", count: 200)
check(Talk.spoken(runOn).hasSuffix("word. The rest is on screen.") && Talk.spoken(runOn).count <= Talk.readMax + 30, "no sentence end: cut at a word")
check(Talk.spoken("Short.") == "Short.", "a short reply is read whole")
check(Talk.spoken("set snake_case and _italic_ here") == "set snake_case and italic here", "review 1: an underscore inside a word stays")

section("the bar's words")
check(Talk.barLine(.counting(2), agent: "Ana") == "Sending in 2", "the countdown")
check(Talk.barLine(.waiting, agent: "Ana") == "Sent. Waiting for Ana.", "waiting names the agent")
check(Talk.barLine(.tapToAnswer, agent: "Ana").contains("Answer it above"), "a permission points at its row")
check(Talk.barLine(.notSent, agent: "Ana") == "Not sent. Check the words, then try again or cancel.", "review 1 and 3: a refused send says so, without promising a reason line")
check(Talk.barLine(.off, agent: "Ana").isEmpty, "off: no bar")
let every: [Talk.Phase] = [.off, .listening, .counting(1), .waiting, .reading, .tapToAnswer, .notSent]
check(every.allSatisfy { !Talk.barLine($0, agent: "Ana").contains("\u{2014}") }, "no em dash in any line")

section("on-device only")
check(Talk.refusal(recognizer: true, onDevice: true, allowed: true) == nil, "on-device and allowed: Talk starts")
check(Talk.refusal(recognizer: true, onDevice: false, allowed: true)?.contains("on this iPhone itself") == true, "no on-device recognition: refused, never a server")
check(Talk.refusal(recognizer: false, onDevice: false, allowed: true) != nil, "no recognizer for the language: refused")
check(Talk.refusal(recognizer: true, onDevice: true, allowed: false)?.contains("Settings") == true, "not allowed: says where to allow it")

print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed + failed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
