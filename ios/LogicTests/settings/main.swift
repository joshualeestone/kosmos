import Foundation
// Tests for the native Settings tab's logic (#7010), compiled for macOS with the app files run-settings.sh lists.
// It prints every case and ends with one verdict line; a missing verdict means the run did not finish.
setvbuf(stdout, nil, _IOLBF, 0)
var passed = 0
var failed = 0
func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() {
        passed += 1
        print("  ok   \(name)")
    } else {
        failed += 1
        print("  FAIL \(name) (line \(line))")
    }
}
func section(_ name: String) { print(name) }
let coordinator = URL(string: "https://login.kosmosplus.com")!
let repo = URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? FileManager.default.currentDirectoryPath)
func repoText(_ path: String) -> String { (try? String(contentsOf: repo.appendingPathComponent(path), encoding: .utf8)) ?? "" }

section("the kept computer: only this account's, only a computer under Kosmos+")
let session = "sess-abc"
func saved(_ address: String, cookie: String = "c00kie", owner: String = Board.owner(of: "sess-abc")) -> String {
    Board.encode(Board.SavedMacSession(name: "Studio Mac", address: address, cookie: cookie, owner: owner))!
}
let mac = Settings.keptMac(stored: saved("studio.kosmosplus.com"), session: session, coordinator: coordinator)
check(mac?.name == "Studio Mac" && mac?.url.absoluteString == "https://studio.kosmosplus.com/" && mac?.cookie == "c00kie", "this account's computer is kept")
check(Settings.keptMac(stored: saved("studio.kosmosplus.com", owner: Board.owner(of: "someone-else")), session: session, coordinator: coordinator) == nil, "another account's computer is never asked")
check(Settings.keptMac(stored: saved("evil.example.com"), session: session, coordinator: coordinator) == nil, "an address outside Kosmos+ is refused")
check(Settings.keptMac(stored: saved("studio.kosmosplus.com", cookie: ""), session: session, coordinator: coordinator) == nil, "no cookie, no computer")
check(Settings.keptMac(stored: saved("studio.kosmosplus.com"), session: nil, coordinator: coordinator) == nil, "signed out: no computer")
check(Settings.keptMac(stored: "not json", session: session, coordinator: coordinator) == nil, "an unreadable record: no computer")

section("the requests: the computer's own setting, with its sign-in by hand")
if let mac {
    let r = Settings.readRequest(mac)!
    check(r.httpMethod == "GET" && r.url?.absoluteString == "https://studio.kosmosplus.com/api/phone-notify", "a read is GET /api/phone-notify on that computer")
    check(r.value(forHTTPHeaderField: "Cookie") == "__Host-kosmos_tunnel_session=c00kie" && r.httpShouldHandleCookies == false, "it carries the kept cookie and no other")
    check(r.value(forHTTPHeaderField: "Sec-Fetch-Site") == "same-origin" && Settings.writeRequest(mac, kind: nil, on: true)?.value(forHTTPHeaderField: "Sec-Fetch-Site") == "same-origin",
          "as the board's own, so Kosmos+ gives it the computer's token (kosmos#7075)")
    let master = Settings.writeRequest(mac, kind: nil, on: true)!
    check(master.httpMethod == "PUT" && String(data: master.httpBody ?? Data(), encoding: .utf8) == #"{"on":true}"#, "the master switch sends { on } alone")
    let room = Settings.writeRequest(mac, kind: .postedRoom, on: false)!
    check(String(data: room.httpBody ?? Data(), encoding: .utf8) == #"{"kind":"postedRoom","on":false}"#, "a kind sends { kind, on }")
    check(room.value(forHTTPHeaderField: "Content-Type") == "application/json", "as JSON")
} else { check(false, "the requests need a kept computer") }

section("the answer: what the computer says is on")
let body = #"{"available":true,"on":true,"connected":true,"kinds":{"needsYou":true,"replied":true,"postedMention":true,"ready":false,"postedRoom":false},"offByChoice":false,"defaultBecause":null}"#
let s = Settings.phoneNotify(status: 200, data: Data(body.utf8))
check(s?.on == true && s?.isOn(.needsYou) == true && s?.isOn(.ready) == false && s?.isOn(.postedRoom) == false, "each switch reads the computer's own value")
check(Settings.phoneNotify(status: 500, data: Data(body.utf8)) == nil, "a server error is not a setting")
check(Settings.phoneNotify(status: 200, data: Data("<html>".utf8)) == nil, "a page that is not the setting is not one")

section("refusals say why, and a read is not called a save")
check(Settings.refusal(status: 400, data: Data(#"{"error":"this computer is not connected to Kosmos+"}"#.utf8), writing: true) == "This computer is not connected to Kosmos+.", "the computer's own reason, as a sentence")
check(Settings.refusal(status: 401, data: Data(), writing: false).hasPrefix("Your computer did not let this phone in just now."), "a refused sign-in is not worded as final (a restart answers 401 for a few seconds)")
check(Settings.refusal(status: 0, data: Data(), writing: true) == "Your computer is not answering. Try again in a moment.", "no answer says so")
check(Settings.refusal(status: 404, data: Data("<html>".utf8), writing: false) == "Your computer did not send these settings. Try again in a moment.", "a failed read does not say 'did not save'")
check(Settings.refusal(status: 500, data: Data("<html>".utf8), writing: true) == "That did not save. Try again in a moment.", "a failed write does")

section("the master switch's line, and when it can be pressed")
func status(available: Bool = true, on: Bool, connected: Bool, because: String? = nil) -> Settings.PhoneNotify {
    Settings.PhoneNotify(available: available, on: on, connected: connected, kinds: [:], offByChoice: !on, defaultBecause: because)
}
check(Settings.masterNote(status(on: true, connected: true)) == "Kosmos will notify you when an agent sends you a message or needs something from you.", "on: Josh's words (kosmos#9671)")
check(Settings.masterNote(status(on: false, connected: false)).contains("not connected to Kosmos+"), "not connected: says so")
check(Settings.masterNote(status(on: false, connected: true, because: "Kosmos on this computer needs an update before phone notifications can be turned on")) == "Not on yet. Kosmos on this computer needs an update before phone notifications can be turned on.", "the computer's reason, after 'Not on yet.' as the board says it, made a sentence")
check(Settings.masterNote(status(available: false, on: false, connected: true)).contains("not available"), "not available on this computer")
check(Settings.masterEnabled(status(on: false, connected: true)), "off and connected: can turn on")
check(!Settings.masterEnabled(status(on: false, connected: false)), "off and not connected: nothing to turn on")
check(Settings.masterEnabled(status(on: true, connected: false)), "on but not connected: can still turn off")
check(!Settings.masterEnabled(status(available: false, on: false, connected: true)), "not available: no switch")
check(Settings.kindsShown(status(on: true, connected: true)), "on and connected: the per-kind switches show")
check(!Settings.kindsShown(status(on: true, connected: false)), "on but not connected: they do not (the board's paintKinds)")
check(!Settings.kindsShown(status(on: false, connected: true)), "off: they do not")

section("drift: the phone says what the computer says")
let page = repoText("web/index.html")
check(!page.isEmpty, "the board's page was read (KOSMOS_REPO)")
check(page.contains("<b>\(Settings.masterLabel)</b>"), "the master label is the board's")
// Each board row is "<div>label ... </div>" then its button with data-kind, so a label is checked against ITS OWN
// row's kind, and two labels swapped fail.
for kind in Settings.Kind.allCases {
    let row = page.range(of: "<div>\(kind.label)")
    let rest = row.map { String(page[$0.upperBound...].prefix(600)) } ?? ""
    let ownKind = rest.range(of: #"data-kind="([a-zA-Z]+)""#, options: .regularExpression).map { String(rest[$0]).dropFirst(11).dropLast() }
    check(ownKind.map(String.init) == kind.rawValue, "\(kind.rawValue): the board's row with these words is this switch")
    if let hint = kind.hint { check(rest.contains(hint), "\(kind.rawValue): the hint is the board's") }
}
let engine = repoText("engine/phonenotify.js")
if let r = engine.range(of: #"const KIND_DEFAULTS = \{([^}]*)\}"#, options: .regularExpression) {
    let keys = engine[r].split(separator: "{")[1].split(separator: ",").compactMap { $0.split(separator: ":").first?.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty && !$0.hasPrefix("}") }
    check(Set(keys) == Set(Settings.Kind.allCases.map(\.rawValue)), "the kinds are the computer's (KIND_DEFAULTS)")
} else { check(false, "KIND_DEFAULTS was found in engine/phonenotify.js") }

section("Kosmos+ pages")

// #8625 (App Store guideline 1.2): the Blocked list and Unblock.
do {
    let m = Settings.Mac(name: "Studio", url: URL(string: "https://mac.example.test")!, cookie: "c123")
    let r = Settings.blockedRequest(m)
    check(r?.httpMethod == "GET" && r?.url?.path == "/api/blocked" && r?.value(forHTTPHeaderField: "Cookie")?.hasSuffix("=c123") == true,
          "the Blocked list is read from the computer with its sign-in")
    let u = Settings.unblockRequest(m, account: "acctA")
    let sent = u?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] }
    check(u?.httpMethod == "POST" && u?.url?.path == "/api/blocked/unblock" && sent == ["account": "acctA"], "Unblock posts the account the list gave")
    check(Settings.unblockRequest(m, account: "../etc") == nil, "a malformed account is never sent")
    let list = Settings.blocked(status: 200, data: Data(#"{"blocked":[{"account":"acctA","name":"Ana","at":"x"},{"account":"acctB","name":""}]}"#.utf8))
    check(list == [Settings.Blocked(account: "acctA", name: "Ana"), Settings.Blocked(account: "acctB", name: "Someone from outside")], "the list, with a name for one that has none")
    check(Settings.blocked(status: 200, data: Data(#"{"blocked":[]}"#.utf8)) == [], "an empty list is no one")
    check(Settings.blocked(status: 503, data: Data(#"{"blocked":[]}"#.utf8)) == nil, "a failed read is not an empty list")
}

// kosmos#9725: Delete Account opens the Kosmos+ website's deletion page on the coordinator's host, never another.
do {
    let url = Settings.deleteAccountURL(coordinator: URL(string: "https://login.kosmosplus.com/")!)
    check(url.absoluteString == "https://login.kosmosplus.com/delete-account", "kosmos#9725: the delete row opens the website's /delete-account")
    check(Settings.deleteAccountURL(coordinator: URL(string: "https://login.kosmosplus.com/some/path")!).absoluteString
          == "https://login.kosmosplus.com/delete-account", "kosmos#9725: the page is at the host's root, whatever path the coordinator has")
}

section("kosmos#9832: the text size control's five positions, on top of the phone's own size")
do {
    let large = 3, xxxLarge = 6, ax4 = 10, ax5 = 11
    // At the phone's default (large), the five read 15, 17, 19, 21 and 23 pt: xSmall, large, xLarge, xxLarge, xxxLarge.
    check((0..<5).map { TextSize.place(phone: large, step: $0) } == [1, 3, 4, 5, 6],
          "at the phone's default: two smaller, its own, one, two and three larger")
    check(TextSize.place(phone: large, step: TextSize.defaultStep) == large, "100% is exactly the phone's own size")
    check(TextSize.moves.count == 5 && TextSize.labels.count == 5, "five positions, as on the board")
    check(TextSize.labels == ["87.5%", "100%", "112.5%", "125%", "137.5%"], "the board's labels, word for word")
    // The #8200 cap: never larger than accessibility 4 (place 10).
    check(TextSize.place(phone: xxxLarge, step: 4) == 9, "from xxxLarge, three larger is accessibility 3")
    check(TextSize.place(phone: 9, step: 4) == ax4, "a larger step stops at accessibility 4 (#8200)")
    check((0..<12).allSatisfy { ph in (0..<5).allSatisfy { TextSize.place(phone: ph, step: $0) <= max(ph, ax4) } },
          "no step ever makes the size larger than accessibility 4, unless the phone itself is")
    check(TextSize.place(phone: ax5, step: 4) == ax5, "a phone set to the largest size keeps it: the control never shrinks a larger step")
    check(TextSize.place(phone: ax5, step: 0) == 9, "and from there the smaller step still works")
    check((0..<12).allSatisfy { ph in (0..<4).allSatisfy { TextSize.place(phone: ph, step: $0) <= TextSize.place(phone: ph, step: $0 + 1) } },
          "every step is at least as large as the one before it, at every phone size")
    // The ends of the ladder.
    check(TextSize.place(phone: 0, step: 0) == 0, "the smallest phone size cannot go below the ladder")
    check(TextSize.place(phone: -3, step: 1) == 0 && TextSize.place(phone: 40, step: 1) == ax5, "an out-of-range phone size is held to the ladder")
    // Stored values.
    check(TextSize.step(stored: nil) == 1, "nothing saved: the default")
    check(TextSize.step(stored: 4) == 4 && TextSize.step(stored: 0) == 0, "a saved step is read back")
    check(TextSize.step(stored: 5) == 1 && TextSize.step(stored: -1) == 1 && TextSize.step(stored: "3") == 1 && TextSize.step(stored: 2.0) == 1,
          "anything else saved reads as the default")
    check(TextSize.place(phone: large, step: 9) == large, "an out-of-range step shows the phone's own size")
    // The row's buttons and reset.
    check(!TextSize.canGoSmaller(phone: large, step: 0) && TextSize.canGoSmaller(phone: large, step: 1)
          && TextSize.canGoLarger(phone: large, step: 3) && !TextSize.canGoLarger(phone: large, step: 4), "minus and plus stop at the ends")
    // Review 1: no dead taps. From accessibility 3, steps 2, 3 and 4 all reach the cap, so plus stops at step 2.
    check(TextSize.canGoLarger(phone: 9, step: 1) && !TextSize.canGoLarger(phone: 9, step: 2), "plus stops where the cap makes the next step the same size")
    check(!TextSize.canGoLarger(phone: ax5, step: 1), "a phone at the largest size gets no plus at all")
    check(!TextSize.canGoSmaller(phone: 0, step: 1), "a phone at the smallest size gets no minus")
    check((0..<12).allSatisfy { ph in (0..<5).allSatisfy { st in
        (TextSize.largerStep(phone: ph, step: st).map { TextSize.place(phone: ph, step: $0) > TextSize.place(phone: ph, step: st) } ?? true) &&
        (TextSize.smallerStep(phone: ph, step: st).map { TextSize.place(phone: ph, step: $0) < TextSize.place(phone: ph, step: st) } ?? true) } },
          "every offered tap changes the size, at every phone size and step")
    // Review 3: a size that exists in a direction is always reachable, and the tap lands on the nearest one.
    check(TextSize.canGoSmaller(phone: ax5, step: 4) && TextSize.smallerStep(phone: ax5, step: 4) == 0,
          "a phone at the largest size on the top step can still go smaller, straight to the first step that does")
    check(TextSize.canGoLarger(phone: 0, step: 0) && TextSize.largerStep(phone: 0, step: 0) == 2,
          "a phone at the smallest size on the bottom step can still go larger")
    check((0..<12).allSatisfy { ph in (0..<5).allSatisfy { st in
        let now = TextSize.place(phone: ph, step: st)
        let below = (0..<st).contains { TextSize.place(phone: ph, step: $0) != now }
        let above = (st + 1..<5).contains { TextSize.place(phone: ph, step: $0) != now }
        return TextSize.canGoSmaller(phone: ph, step: st) == below && TextSize.canGoLarger(phone: ph, step: st) == above } },
          "a button is on exactly when some step in its direction shows a different size")
    check(!TextSize.showsReset(1) && TextSize.showsReset(0) && TextSize.showsReset(4), "Reset to default shows only when not 100%")
}

section("kosmos#9832: after a step the size row is put back at the height it had (Mona Lisa 12-03)")
do {
    check(TextSize.holdAnchorY(rowTop: 0, rowHeight: 52, viewport: 752) == 0, "a row at the top stays at the top")
    check(TextSize.holdAnchorY(rowTop: 700, rowHeight: 52, viewport: 752) == 1, "a row at the bottom stays at the bottom")
    check(TextSize.holdAnchorY(rowTop: 350, rowHeight: 52, viewport: 752) == 0.5, "a row in the middle stays in the middle")
    check(TextSize.holdAnchorY(rowTop: -10, rowHeight: 52, viewport: 752) == nil, "partly above the screen: unknown, the caller uses the middle")
    check(TextSize.holdAnchorY(rowTop: 720, rowHeight: 52, viewport: 752) == nil, "partly below the screen: unknown")
    check(TextSize.holdAnchorY(rowTop: .infinity, rowHeight: 52, viewport: 752) == nil && TextSize.holdAnchorY(rowTop: .nan, rowHeight: 52, viewport: 752) == nil, "a place never read (CGRect.null is infinite): unknown")
    check(TextSize.holdPlace(rowTop: 77, rowHeight: 52, viewport: 729) == .top, "run 15's near-top row (11% down) goes to the top, not the middle")
    check(TextSize.holdPlace(rowTop: 0, rowHeight: 52, viewport: 752) == .top && TextSize.holdPlace(rowTop: 700, rowHeight: 52, viewport: 752) == .bottom, "the two ends")
    check(TextSize.holdPlace(rowTop: 350, rowHeight: 52, viewport: 752) == .middle && TextSize.holdPlace(rowTop: 400.7, rowHeight: 52, viewport: 729) == .middle, "the middle, and run 15's 59% row")
    check(TextSize.holdPlace(rowTop: 175, rowHeight: 52, viewport: 752) == .middle && TextSize.holdPlace(rowTop: 174, rowHeight: 52, viewport: 752) == .top, "the line between top and middle is a quarter of the way down")
    check(TextSize.holdPlace(rowTop: 525, rowHeight: 52, viewport: 752) == .middle && TextSize.holdPlace(rowTop: 526, rowHeight: 52, viewport: 752) == .bottom, "and between middle and bottom, three quarters")
    check(TextSize.holdPlace(rowTop: -10, rowHeight: 52, viewport: 752) == .top && TextSize.holdPlace(rowTop: 724, rowHeight: 52, viewport: 729) == .bottom, "partly past an edge is that end (run 17: the bottom row read as unknown jumped 324 points)")
    check(TextSize.holdPlace(rowTop: .infinity, rowHeight: 52, viewport: 752) == nil && TextSize.holdPlace(rowTop: 10, rowHeight: 52, viewport: 52) == nil, "never read, or no list height yet: unknown (the caller uses the middle)")
    check(TextSize.holdAnchorY(rowTop: 10, rowHeight: 52, viewport: 0) == nil && TextSize.holdAnchorY(rowTop: 10, rowHeight: 52, viewport: 52) == nil, "no list height yet: unknown, never a division by zero")
}

print("")
print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed + failed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
