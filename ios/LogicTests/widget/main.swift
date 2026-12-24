import Foundation
import Security   // kosmos#11785: the keychain status names the widget's numbers are checked against

// kosmos#11095: the Home Screen widget's team, run on a Mac. The app's writer (Kosmos/WidgetSnapshot.swift) and the
// widget's reader (KosmosWidget/TeamWidgetLogic.swift) are compiled together, so a change to one side that the other
// cannot read fails here. Each rule carries a control that would fail if the rule never fired.
var failures = 0
func check(_ ok: Bool, _ what: String) { if ok { print("ok   " + what) } else { failures += 1; print("FAIL " + what) } }

func agent(_ name: String, _ state: String, task: String? = nil, reason: String? = nil, question: Bool = false) -> Board.Agent {
    var a = Board.Agent(session: name.lowercased(), name: name, role: nil, state: state, task: task, needsYou: state == "needs_you")
    a.askingQuestion = question
    a.needsReason = reason
    return a
}

check(WidgetSnapshot.kind == TeamWidget.kind, "the app reloads the widget by the widget's own kind")
check(WidgetSnapshot.version == TeamWidget.version, "the app writes the version the widget reads")
check(TeamWidget.keychainService == SessionKeychain.service && TeamWidget.keychainAccount == SessionKeychain.widgetTeam.account,
      "the widget reads the keychain item the app writes (service and account)")
check(TeamWidget.widgetGroupKey == SessionKeychain.widgetGroupKey && TeamWidget.widgetGroupKey == "KosmosWidgetKeychainGroup",
      "the widget finds its keychain group under the Info.plist key the app reads (kosmos-relay#1131)")
let T = "ABCDE12345.io.kosmos.app"
let wg = SessionKeychain.groups(.widget, shared: T + ".shared", widget: T + ".widget")
check(wg.group == T + ".widget" && wg.former == T + ".shared" && wg.own == T,
      "the widget's team is kept in the widget's group, and the copy in the shared group is the one an earlier build kept")
let sg = SessionKeychain.groups(.shared, shared: T + ".shared", widget: T + ".widget")
check(sg.group == T + ".shared" && sg.former == nil, "CONTROL: the Mac session stays in the shared group, with no earlier place")
check(SessionKeychain.groups(.own, shared: T + ".shared", widget: nil) == (T, T, nil), "a store of the app's own stays in the app's group")
let unsigned = SessionKeychain.groups(.widget, shared: "io.kosmos.app.shared", widget: "io.kosmos.app.widget")
check(unsigned.group == nil && unsigned.former == nil, "an unsigned build has no usable widget group and nothing to delete elsewhere")
let noShared = SessionKeychain.groups(.widget, shared: nil, widget: T + ".widget")
check(noShared.group == T + ".widget" && noShared.former == nil,
      "a build naming the widget's group but no shared one keeps the team in the widget's group, with nothing to delete")
check(SessionKeychain.dropsFormer(afterReading: errSecSuccess) && SessionKeychain.dropsFormer(afterReading: errSecItemNotFound),
      "the shared group's old copy goes once the widget's group has the team, or answers that it has none")
check(!SessionKeychain.dropsFormer(afterReading: errSecInteractionNotAllowed)
      && !SessionKeychain.dropsFormer(afterReading: errSecMissingEntitlement)
      && !SessionKeychain.dropsFormer(afterReading: errSecNotAvailable),
      "CONTROL: a locked phone, a missing entitlement or no keychain deletes nothing")
check(WidgetSnapshot.forgetsAtLaunch(.cleared, session: .present), "a first launch after an install forgets the team")
check(WidgetSnapshot.forgetsAtLaunch(.existing, session: .absent),
      "a launch with no sign-in forgets a team a sign-out on an earlier build left in the widget's group")
check(!WidgetSnapshot.forgetsAtLaunch(.existing, session: .present) && !WidgetSnapshot.forgetsAtLaunch(.locked, session: .unknown)
      && !WidgetSnapshot.forgetsAtLaunch(nil, session: .unknown),
      "CONTROL: a signed-in launch, or a locked phone, keeps the team")
let unnamed = SessionKeychain.groups(.widget, shared: T + ".shared", widget: nil)
check(unnamed.group == nil && unnamed.former == nil,
      "a build whose Info.plist names no widget group keeps no group for the widget's team, and deletes nothing elsewhere")

// Status: the board's tones map to the widget's three colours.
check(WidgetSnapshot.status(agent("A", "working")) == "working", "a working agent is green")
check(WidgetSnapshot.status(agent("A", "needs_you", question: true)) == "you", "an agent asking a question is waiting on the person")
check(WidgetSnapshot.status(agent("A", "needs_you")) == "you", "an agent that needs the person is waiting on them")
check(WidgetSnapshot.status(agent("A", "idle")) == "quiet", "CONTROL: an idle agent is grey, not waiting on the person")

// The order: waiting on the person first, then working, then quiet, the board's order within each.
let board = [agent("Ada", "idle"), agent("Bo", "working"), agent("Cy", "needs_you"), agent("Di", "working"), agent("Ed", "needs_you", question: true)]
let p = WidgetSnapshot.payload(agents: board, waiting: nil, at: Date(timeIntervalSince1970: 1_700_000_000.4))
check(p.agents.map(\.n) == ["Cy", "Ed", "Bo", "Di", "Ada"], "waiting on you first, then working, then quiet, in the board's order (\(p.agents.map(\.n)))")
check(p.waiting == 2, "with no count from the board, the agents waiting on the person are counted (\(p.waiting))")
check(WidgetSnapshot.payload(agents: board, waiting: 5, at: Date()).waiting == 5, "CONTROL: the board's own count wins when it sent one")
check(WidgetSnapshot.payload(agents: board, waiting: -1, at: Date()).waiting == 0, "a count below zero is shown as zero")
check(p.at == 1_700_000_000, "the time is kept in whole seconds")
let many = (0..<20).map { agent("A\($0)", "working") }
check(WidgetSnapshot.payload(agents: many, waiting: 0, at: Date()).agents.count == WidgetSnapshot.maxAgents, "at most \(WidgetSnapshot.maxAgents) agents are kept")
check(WidgetSnapshot.payload(agents: Array(many.prefix(3)), waiting: 0, at: Date()).agents.count == 3, "CONTROL: fewer are all kept")

check(WidgetSnapshot.linesKept == TeamWidget.shownInMedium, "lines are kept for exactly the rows the medium widget shows")
let five = WidgetSnapshot.payload(agents: (0..<5).map { agent("W\($0)", "working", task: "Task \($0)") }, waiting: 0, at: Date())
check(five.agents.prefix(3).allSatisfy { !$0.l.isEmpty } && five.agents.dropFirst(3).allSatisfy { $0.l.isEmpty },
      "an agent past the shown rows is kept without its line (\(five.agents.map(\.l)))")
check(five.agents.count == 5 && five.agents.map(\.n) == ["W0", "W1", "W2", "W3", "W4"], "CONTROL: every agent is still kept, by name, in order")

// The line under the name.
check(WidgetSnapshot.line(agent("A", "working", task: "Matching invoices")) == "Matching invoices", "a working agent says what it is working on")
check(WidgetSnapshot.line(agent("A", "needs_you", reason: "Approve the close?")) == "Approve the close?", "an agent waiting says why")
check(WidgetSnapshot.line(agent("A", "working")) == "Working", "CONTROL: with nothing said, the board's word")
check(WidgetSnapshot.line(agent("A", "idle", task: "Old task")) == "Idle", "a quiet agent shows its word, not a stale task")
check(WidgetSnapshot.line(agent("A", "working", task: "  ")) == "Working", "a blank task reads as none")
check(WidgetSnapshot.line(agent("A", "working", task: "one\ntwo")) == "one two", "a task over two lines is one line")
let long = WidgetSnapshot.line(agent("A", "working", task: String(repeating: "x", count: 200)))
check(long.count == WidgetSnapshot.maxLine && long.hasSuffix("\u{2026}"), "a long line is cut to \(WidgetSnapshot.maxLine) characters, with an ellipsis")
check(WidgetSnapshot.line(agent("A", "working", task: String(repeating: "x", count: 60))).count == 60, "CONTROL: exactly the limit is not cut")

// What the app writes, the widget reads.
let text = WidgetSnapshot.encode(p)
check(text != nil, "the team encodes")
if case .team(let t) = TeamWidget.shown(text) {
    check(t.agents.map(\.n) == p.agents.map(\.n) && t.agents.map(\.s) == p.agents.map(\.s) && t.agents.map(\.l) == p.agents.map(\.l)
          && t.waiting == p.waiting && t.at == p.at, "the widget reads back every agent, the count and the time")
} else { check(false, "the widget reads the app's team as a team") }
let none = WidgetSnapshot.encode(WidgetSnapshot.payload(agents: [], waiting: 0, at: Date(timeIntervalSince1970: 5)))
check(TeamWidget.shown(none) == .noAgents, "a team with no agents says so, not signed out")
check(TeamWidget.shown(nil) == .signedOut, "nothing kept reads as signed out")
check(TeamWidget.shown("not json") == .signedOut, "a kept item that is not the form reads as signed out")
let later = text?.replacingOccurrences(of: "\"v\":1", with: "\"v\":2")
check(later != text && TeamWidget.shown(later) == .signedOut, "another version of the form reads as signed out, never as a team")

// Written again only when what the widget shows changed: the time alone is not a change; a count, an agent or an
// unreadable or missing kept item is.
let later2 = WidgetSnapshot.payload(agents: board, waiting: nil, at: Date(timeIntervalSince1970: 1_700_000_000 + 14 * 60))
check(WidgetSnapshot.same(later2, asKept: text), "the same team 14 minutes later is not rewritten")
let later3 = WidgetSnapshot.payload(agents: board, waiting: nil, at: Date(timeIntervalSince1970: 1_700_000_000 + 15 * 60))
check(!WidgetSnapshot.same(later3, asKept: text), "CONTROL: the same team 15 minutes later is rewritten, so its time stays current")
let earlier = WidgetSnapshot.payload(agents: board, waiting: nil, at: Date(timeIntervalSince1970: 1_700_000_000 - 60))
check(!WidgetSnapshot.same(earlier, asKept: text), "a kept team dated after now (the clock went back) is rewritten")
check(!WidgetSnapshot.same(WidgetSnapshot.payload(agents: board, waiting: 9, at: Date()), asKept: text), "CONTROL: another count is rewritten")
check(!WidgetSnapshot.same(WidgetSnapshot.payload(agents: Array(board.dropLast()), waiting: nil, at: Date()), asKept: text), "one agent fewer is rewritten")
check(!WidgetSnapshot.same(p, asKept: nil) && !WidgetSnapshot.same(p, asKept: "x"), "nothing kept, or an unreadable item, is written")
check(!TeamWidget.isOld(TeamWidget.Team(v: 1, at: 1000, waiting: 1, agents: []), now: Date(timeIntervalSince1970: 1000 + 3600)), "a team an hour old is not old yet")
check(TeamWidget.isOld(TeamWidget.Team(v: 1, at: 1000, waiting: 1, agents: []), now: Date(timeIntervalSince1970: 1000 + 3601)), "CONTROL: past an hour it is old")
check(TeamWidget.oldAfter > WidgetSnapshot.refreshAfter, "a team the app is reading is rewritten before it can turn old")

// The widget's own rules.
check(TeamWidget.status("you") == .you && TeamWidget.status("working") == .working, "the widget reads both coloured statuses")
check(TeamWidget.status("lost") == .quiet, "a status it does not know is grey")
check(TeamWidget.countWords(0) == "Nothing waiting for you" && TeamWidget.countWords(3) == "waiting for you", "the count's words")
check(TeamWidget.initials("Maya Chen") == "MC" && TeamWidget.initials("theo") == "T" && TeamWidget.initials("month-end close") == "MC",
      "initials: first and last word")
check(TeamWidget.initials("") == "" && TeamWidget.initials("42") == "4", "a name with no letters keeps its first character")
check(TeamWidget.spoken(TeamWidget.Row(n: "Maya", s: "you", l: "Approve?")) == "Maya, waiting for you, Approve?", "VoiceOver hears who waits and why")
check(TeamWidget.spoken(TeamWidget.Row(n: "Maya", s: "you", l: "Approve?"), line: false) == "Maya, waiting for you", "with private content hidden, VoiceOver hears who waits, not why")
check(TeamWidget.spoken(TeamWidget.Row(n: "Ines", s: "working", l: "Matching"), line: false) == "Ines, working"
      && TeamWidget.spoken(TeamWidget.Row(n: "Ravi", s: "quiet", l: "Idle"), line: false) == "Ravi", "and for working and quiet agents, no line either")
let drawn = Date(timeIntervalSince1970: 2_000_000_000)
check(!TeamWidget.isOld(TeamWidget.sample(at: drawn), now: drawn), "the gallery's sample team is never shown as old")
check(TeamWidget.isOld(TeamWidget.sample(at: Date(timeIntervalSince1970: 0)), now: drawn), "CONTROL: the same team stamped long ago would be")
for g in ["6563JLN5HF.io.kosmos.app.shared", "io.kosmos.app.shared", "6563jln5hf.io.kosmos.app.shared", "6563JLN5H.io.kosmos.app.shared", "6563JLN5HF.", ""] {
    check(TeamWidget.hasTeamPrefix(g) == (SessionKeychain.usableGroup(g) != nil), "the widget and the app agree on the group '\(g)'")
}
check(TeamWidget.hasTeamPrefix("6563JLN5HF.io.kosmos.app.shared"), "CONTROL: a signed build's group is usable")

// A change only to an agent's line waits up to a minute; the count, a name or a state is written at once.
let base = WidgetSnapshot.payload(agents: [agent("Ada", "working", task: "Invoices")], waiting: 0, at: Date(timeIntervalSince1970: 1_700_000_000))
let lineOnly = WidgetSnapshot.payload(agents: [agent("Ada", "working", task: "Receipts")], waiting: 0, at: Date(timeIntervalSince1970: 1_700_000_030))
check(WidgetSnapshot.onlyLines(lineOnly, since: base), "a line that changed 30 s later waits")
check(!WidgetSnapshot.onlyLines(WidgetSnapshot.payload(agents: [agent("Ada", "working", task: "Receipts")], waiting: 0,
                                                       at: Date(timeIntervalSince1970: 1_700_000_061)), since: base),
      "CONTROL: a line that changed 61 s later is written")
check(!WidgetSnapshot.onlyLines(WidgetSnapshot.payload(agents: [agent("Ada", "needs_you")], waiting: 1,
                                                       at: Date(timeIntervalSince1970: 1_700_000_030)), since: base),
      "CONTROL: a change of state or count is written at once")
check(!WidgetSnapshot.onlyLines(WidgetSnapshot.payload(agents: [agent("Bo", "working", task: "Invoices")], waiting: 0,
                                                       at: Date(timeIntervalSince1970: 1_700_000_030)), since: base),
      "CONTROL: a different agent is written at once")

// publish and forget, against an in-memory store: what reaches the store, in what order, and what is skipped.
final class Kept { var text: String?; var ops: [String] = []; var saves = true; var deletes = true }
let kept = Kept()
WidgetSnapshot.store = WidgetSnapshot.Store(
    load: { kept.ops.append("load"); return kept.text },
    save: { kept.ops.append("save"); if kept.saves { kept.text = $0 }; return kept.saves },
    delete: { kept.ops.append("delete"); if kept.deletes { kept.text = nil }; return kept.deletes },
    reload: { kept.ops.append("reload") })
func settle() { WidgetSnapshot.writer.sync {}; RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
func fresh(_ text: String? = nil) {
    kept.deletes = true; kept.saves = true; WidgetSnapshot.publish(agents: [agent("Fresh", "idle")], waiting: 0); settle()   // so the forget below reaches the store
    WidgetSnapshot.forget(); settle(); kept.text = text; kept.ops = []; kept.saves = true
}
let teamA = [agent("Ada", "working", task: "Invoices")], teamB = [agent("Bo", "needs_you")]

fresh()
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
check(kept.ops == ["load", "save", "reload"], "a first read with nothing kept writes the team and reloads the widget (\(kept.ops))")
kept.ops = []
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
check(kept.ops.isEmpty, "the same team again reaches the store not at all (\(kept.ops))")
WidgetSnapshot.publish(agents: teamB, waiting: 1); settle()
check(kept.ops == ["save", "reload"], "CONTROL: a changed team is written (\(kept.ops))")

kept.ops = []
WidgetSnapshot.publish(agents: teamA, waiting: 0); WidgetSnapshot.forget(); settle()
check(kept.ops == ["save", "reload", "delete", "reload"] && kept.text == nil,
      "a write then a sign-out land in that order, and nothing is left kept (\(kept.ops))")
check(WidgetSnapshot.lastWritten == nil, "a sign-out forgets what this launch wrote, so the next read writes again")

let old = WidgetSnapshot.payload(agents: teamA, waiting: 0, at: Date().addingTimeInterval(-600))
fresh(WidgetSnapshot.encode(old))
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
check(kept.ops == ["load"], "a first read whose team is already kept writes nothing (\(kept.ops))")
check(WidgetSnapshot.lastWritten?.at == old.at, "and the kept team's own time is what the next rewrite counts from")
fresh(WidgetSnapshot.encode(old))
WidgetSnapshot.publish(agents: teamB, waiting: 1); settle()
check(kept.ops == ["load", "save", "reload"], "CONTROL: a first read whose team differs from the kept one writes it (\(kept.ops))")

fresh(WidgetSnapshot.encode(old))
WidgetSnapshot.publish(agents: teamA, waiting: 0); WidgetSnapshot.publish(agents: teamB, waiting: 1); settle()
check(kept.ops == ["load", "save", "reload"] && WidgetSnapshot.lastWritten?.agents == WidgetSnapshot.payload(agents: teamB, waiting: 1, at: Date()).agents,
      "a team that changes before the first read's check comes back is written, and the kept time does not overwrite it (\(kept.ops))")

fresh(WidgetSnapshot.encode(old))
WidgetSnapshot.publish(agents: teamA, waiting: 0); WidgetSnapshot.forget(); WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
check(kept.text != nil && WidgetSnapshot.lastWritten?.at != old.at,
      "a sign-out between a first read and its check: the deleted team's time is not taken back (\(kept.ops))")

fresh()
kept.saves = false
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
check(kept.ops == ["load", "save"], "a save that fails does not reload the widget (\(kept.ops))")
kept.ops = []
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
check(kept.ops.isEmpty, "and is not tried again until the team changes (\(kept.ops))")

// kosmos#11785: a signed-out or refused board calls forget() on every read; the store hears it once.
fresh()
WidgetSnapshot.publish(agents: teamB, waiting: 1); settle()
kept.ops = []
WidgetSnapshot.forget(); settle()
check(kept.ops == ["delete", "reload"] && WidgetSnapshot.knownEmpty, "a sign-out after a team was kept deletes it and reloads the widget (\(kept.ops))")
kept.ops = []
WidgetSnapshot.forget(); WidgetSnapshot.forget(); settle()
check(kept.ops.isEmpty, "further sign-outs with nothing written since reach the store not at all (\(kept.ops))")
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
check(!WidgetSnapshot.knownEmpty && kept.ops == ["load", "save", "reload"], "a team written after them is kept as usual (\(kept.ops))")
kept.ops = []
WidgetSnapshot.forget(); settle()
check(kept.ops == ["delete", "reload"], "CONTROL: a sign-out after that write reaches the store again (\(kept.ops))")

fresh(WidgetSnapshot.encode(old))
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
kept.ops = []
WidgetSnapshot.forget(); settle()
check(kept.ops == ["delete", "reload"], "a sign-out after a first read that found its team already kept still deletes it (\(kept.ops))")
fresh()
kept.saves = false
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
kept.ops = []
WidgetSnapshot.forget(); settle()
check(kept.ops == ["delete", "reload"], "a sign-out after a save that failed still reaches the store (\(kept.ops))")
fresh()
WidgetSnapshot.publish(agents: teamA, waiting: 0); settle()
kept.deletes = false; kept.ops = []
WidgetSnapshot.forget(); settle()
check(kept.ops == ["delete", "reload"] && kept.text != nil && !WidgetSnapshot.knownEmpty,
      "a delete that failed is tried, the team stays, and it is not known gone (\(kept.ops))")
kept.deletes = true; kept.ops = []
WidgetSnapshot.forget(); settle()
check(kept.ops == ["delete", "reload"] && kept.text == nil, "so the next sign-out tries the delete again, and it takes (\(kept.ops))")
kept.ops = []
WidgetSnapshot.forget(); settle()
check(kept.ops.isEmpty, "CONTROL: once it took, further sign-outs reach the store not at all (\(kept.ops))")

// kosmos#11785: how a keychain read's status reads in the widget.
check(TeamWidget.lockedStatuses == [errSecInteractionNotAllowed, errSecNotAvailable] && TeamWidget.readOK == errSecSuccess
      && errSecItemNotFound == -25300, "the widget's status numbers are Security's own")
let keptText = WidgetSnapshot.encode(WidgetSnapshot.payload(agents: teamA, waiting: 0, at: Date()))
check(TeamWidget.shown(status: errSecNotAvailable, text: nil) == .locked, "a keychain not available for now reads as locked, not signed out")
check(TeamWidget.shown(status: errSecInteractionNotAllowed, text: nil) == .locked, "a phone not unlocked since it started reads as locked")
check(TeamWidget.shown(status: errSecItemNotFound, text: nil) == .signedOut, "CONTROL: nothing kept reads as signed out")
check(TeamWidget.shown(status: errSecMissingEntitlement, text: nil) == .signedOut, "another failure reads as signed out")
if case .team = TeamWidget.shown(status: errSecSuccess, text: keptText) { check(true, "a read that worked shows the team") }
else { check(false, "a read that worked shows the team") }

print(failures == 0 ? "VERDICT: PASS" : "VERDICT: FAIL (\(failures))")
exit(failures == 0 ? 0 : 1)
