import Foundation

var total = 0, failures = 0
func check(_ ok: Bool, _ what: String) { total += 1; if !ok { failures += 1; print("FAIL: " + what) } }

typealias E = AccountEmail
func data(_ o: Any) -> Data { try! JSONSerialization.data(withJSONObject: o) }

// MARK: requests
let base = URL(string: "https://login.example")!
let start = E.startRequest(coordinator: base, session: "S1", email: "new@example.com")
check(start.url?.absoluteString == "https://login.example/v1/account/email/start", "start goes to the start route")
check(start.httpMethod == "POST", "start is a POST")
check(start.value(forHTTPHeaderField: "Authorization") == "Bearer S1", "start carries this iPhone's session")
check(start.value(forHTTPHeaderField: "Content-Type") == "application/json", "start sends JSON")
let startSent = start.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
check(startSent?["email"] as? String == "new@example.com" && startSent?.count == 1, "start sends only the new address")
let confirm = E.confirmRequest(coordinator: base, session: "S2", email: "new@example.com", code: "123456")
check(confirm.url?.absoluteString == "https://login.example/v1/account/email/confirm", "confirm goes to the confirm route")
check(confirm.value(forHTTPHeaderField: "Authorization") == "Bearer S2", "confirm carries this iPhone's session")
let confirmSent = confirm.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
check(confirmSent?["email"] as? String == "new@example.com" && confirmSent?["code"] as? String == "123456" && confirmSent?.count == 2,
      "confirm sends the address the code went to and the code, nothing else")
check(start.httpShouldHandleCookies == false && confirm.cachePolicy == .reloadIgnoringLocalCacheData, "no cookies, no cache")

// MARK: what is typed
check(E.typed("  new@example.com \n") == "new@example.com", "the address is trimmed")
check(E.typed("   ") == nil && E.typed("") == nil, "a blank address is none")

// MARK: refusals
check(E.refusal(json: ["code": "session_not_allowed", "error": "x"], fallback: "F") == E.notAllowed, "not allowed: the page's words")
check(E.refusal(json: ["code": "email_managed_by_company", "error": "x"], fallback: "F") == E.company, "a company member: the page's words")
check(E.refusal(json: ["code": "sso_required", "error": "x"], fallback: "F") == E.sso, "company sign-in: the page's words")
check(E.refusal(json: ["code": "step_up_required", "error": "for this, sign in again the way you usually do, then do it within 10 minutes"],
                fallback: "F") == AccountSecurity.stepUp, "the usual step-up refusal: the passkey section's words")
check(E.refusal(json: ["code": "step_up_required", "error": "the review account cannot do this"], fallback: "F")
      == "The review account cannot do this.", "another step-up sentence is said as Kosmos+ wrote it")
check(E.refusal(json: ["error": "that is not an email address"], fallback: "F") == "That is not an email address.", "Kosmos+'s own sentence, as a sentence")
check(E.refusal(json: ["code": "whatever"], fallback: "F") == "F", "no sentence: the fallback")
check(E.refusal(json: nil, fallback: "F") == "F", "no body: the fallback")
check(E.refusal(json: ["error": "too many codes; try again in 300 seconds", "retry_after_secs": 300], fallback: "F")
      == "Too many codes; try again in 5 minutes.", "a long wait is said in minutes")
check(E.refusal(json: ["error": "too many codes; try again in 61 seconds", "retry_after_secs": 61], fallback: "F")
      == "Too many codes; try again in 61 seconds.", "a short wait stays in seconds")
check(E.plainWait("try again in 125 seconds", retryAfter: 125) == "try again in 3 minutes", "a part minute rounds up")
check(E.plainWait("try again in 300 seconds", retryAfter: "300") == "try again in 300 seconds", "a wait that is not a number changes nothing")

// MARK: what a confirm answer means
let to = "new@example.com"
check(E.confirmed(status: 200, data: data(["email": "New@Example.com"]), to: to) == .changed("New@Example.com"), "a change: the address Kosmos+ names")
check(E.confirmed(status: 200, data: data([:]), to: to) == .changed(to), "a change with no address named: the one asked for")
check(E.confirmed(status: 200, data: nil, to: to) == .changed(to), "a 200 with no body is still a change")
check(E.confirmed(status: 409, data: data(["code": "email_unavailable", "error": "that address is not available"]), to: to)
      == .backToAddress("That address is not available."), "taken: back to the address step with Kosmos+'s sentence")
check(E.confirmed(status: 409, data: data(["code": "email_unavailable"]), to: to) == .backToAddress(E.unavailable), "taken with no sentence: the page's")
check(E.confirmed(status: 409, data: data(["code": "email_moved", "error": "x"]), to: to) == .moved, "changed somewhere else")
check(E.confirmed(status: nil, data: nil, to: to) == .lost, "no answer at all: cannot tell")
check(E.confirmed(status: 502, data: data(["error": "bad gateway"]), to: to) == .lost, "a 5xx: cannot tell")
check(E.confirmed(status: 400, data: nil, to: to) == .lost, "an answer with no body: cannot tell")
check(E.confirmed(status: 400, data: Data("<html>".utf8), to: to) == .lost, "an answer that is not JSON: cannot tell")
check(E.confirmed(status: 400, data: data(["error": "that code is not right"]), to: to) == .refused("That code is not right."), "a wrong code stays on the code step")
check(E.confirmed(status: 403, data: data(["code": "step_up_required", "error": "for this, sign in again"]), to: to) == .refused(AccountSecurity.stepUp),
      "a stale sign-in at confirm: the step-up words")
check(E.confirmed(status: 400, data: data([:]), to: to) == .refused(E.changeFailed), "a refusal with nothing said: the page's fallback")

// MARK: after a lost confirm
check(E.afterLost(meEmail: "NEW@example.com", to: to, shown: "old@example.com") == .changed("NEW@example.com"), "/me has the new address: it changed")
check(E.afterLost(meEmail: "old@example.com", to: to, shown: "Old@Example.com") == .refused(E.notYet), "/me still has the shown one: not yet")
check(E.afterLost(meEmail: "third@example.com", to: to, shown: "old@example.com") == nil, "a third address: leave cannot-tell as it is")
check(E.afterLost(meEmail: nil, to: to, shown: "old@example.com") == nil && E.afterLost(meEmail: " ", to: to, shown: nil) == nil, "no address read: nothing")

// MARK: the lines shown
check(E.sent(to: to, again: false) == "We sent a code to new@example.com, unless another Kosmos+ account already uses that address.",
      "the sent line keeps the taken-address clause (Kosmos+ answers the same either way)")
check(E.sent(to: to, again: true).hasPrefix("We sent a new code to new@example.com, unless "), "the sent-again line")
check(!E.sent(to: to, again: false).contains("minutes"), "the simplification ruling: no minutes")

// MARK: the page's words, when kosmos-relay is at hand
// KOSMOS_RELAY: a folder holding coordinator/src/signin.html. Otherwise ~/work/kosmos-relay's origin/main through git.
func relayPage() -> String? {
    if let dir = ProcessInfo.processInfo.environment["KOSMOS_RELAY"] {
        if dir.isEmpty { return nil }   // set but empty: skip (CI sets it)
        return try? String(contentsOfFile: dir + "/coordinator/src/signin.html", encoding: .utf8)
    }
    let git = Process()
    git.executableURL = URL(fileURLWithPath: "/usr/bin/git")
    git.arguments = ["-C", NSHomeDirectory() + "/work/kosmos-relay", "show", "origin/main:coordinator/src/signin.html"]
    let out = Pipe()
    git.standardOutput = out
    git.standardError = FileHandle.nullDevice
    guard (try? git.run()) != nil else { return nil }
    let d = out.fileHandleForReading.readDataToEndOfFile()
    git.waitUntilExit()
    return git.terminationStatus == 0 ? String(data: d, encoding: .utf8) : nil
}
if let page = relayPage() {
    // The short words, with the page's own markup around them, so a near match elsewhere on the page cannot pass.
    for (n, w) in [("title", ">" + E.title + "</h2>"), ("changeButton", "aria-label=\"" + E.changeSpoken + "\">" + E.changeButton + "</button>"),
                   ("newLabel", ">" + E.newLabel + "</label>"), ("sendButton", ">" + E.sendButton + "</button>"),
                   ("codeLabel", ">" + E.codeLabel + "</label>"), ("goButton", ">" + E.goButton + "</button>"),
                   ("resendButton", ">" + E.resendButton + "</button>"), ("keepButton", ">" + E.keepButton + "</button>"),
                   ("wait", E.wait), ("needAddress", E.needAddress), ("needCode", E.needCode), ("notAllowed", E.notAllowed),
                   ("company", E.company), ("sso", E.sso), ("reach", E.reach), ("sendFailed", E.sendFailed),
                   ("unavailable", E.unavailable), ("changeFailed", E.changeFailed),
                   ("changed", E.changed("X").replacingOccurrences(of: "Your email address is now X. ", with: "")),
                   ("sent", "We sent a code to "), ("sentAgain", "We sent a new code to "),
                   ("sentClause", ", unless another Kosmos+ account already uses that address.")] {
        check(page.contains(w), "\(n) is the page's own words")
    }
    check(page.contains(E.moved + " "), "moved is the page's first sentence")
    check(page.contains("Kosmos+ could not be reached, so this page cannot tell whether your address changed.")
          && E.lost.hasPrefix("Kosmos+ could not be reached, so this screen cannot tell whether your address changed."),
          "lost is the page's sentence, with this screen for the page")
    check(page.contains("Your email address has not changed yet. Send a new code to try again"), "notYet starts as the page's")
} else {
    let skipped = ProcessInfo.processInfo.environment["KOSMOS_RELAY"].map { $0.isEmpty } ?? false
    print(skipped ? "NOTE: KOSMOS_RELAY is set empty (as on CI), so the words were not compared with the page"
                  : "NOTE: kosmos-relay's signin.html could not be read, so the words were not compared with the page")
}

print(failures == 0 ? "VERDICT: PASS \(total)/\(total)" : "VERDICT: FAIL \(total - failures)/\(total)")
exit(failures == 0 ? 0 : 1)
