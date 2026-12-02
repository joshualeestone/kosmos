import Foundation
import CryptoKit

// kosmos#9727 (Josh 12-02 15:53): the iPhone makes no account. "New to Kosmos?" asks Kosmos+ to email the setup steps
// (ios/Kosmos/SignUpLogic.swift); the terms a company's first sign-in agrees to; and the no-computer screen.
var total = 0, failures = 0
func check(_ ok: Bool, _ what: String) { total += 1; if !ok { failures += 1; print("FAIL: " + what) } }

typealias U = SignUp

// The route and body agreed with Ice Cream Kitty (kosmos#9732, m8803): the address only. No device id, key or name, so
// nothing about this iPhone goes, and no account is made.
check(U.stepsPath == "/v1/setup-email", "the setup-steps route")
check(U.stepsPath != SignIn.startPath && U.stepsPath != SignIn.verifyPath, "CONTROL: not a sign-in door")
check(U.stepsBody(email: " Ada@Example.com") as NSDictionary == ["email": " Ada@Example.com"], "the body is the address alone")

// Its answers.
check(U.stepsAnswer(status: 202, json: ["sent": true]) == .sent && U.stepsAnswer(status: 200, json: nil) == .sent, "sent")
check(U.stepsAnswer(status: 400, json: ["error": "that address does not look right"]) == .refused("That address does not look right."),
      "a malformed address: Kosmos+'s own sentence")
check(U.stepsAnswer(status: 400, json: [:]) == .refused("That email address does not look right."), "a malformed address with no sentence")
check(U.stepsAnswer(status: 429, json: ["error": "wait a minute", "retry_after_secs": 42]) == .wait("Wait a minute.", seconds: 42), "too many: the wait")
check(U.stepsAnswer(status: 429, json: ["retry_after_secs": 999999]) == .wait("We just sent the steps. Try again in a minute.", seconds: 3600)
      && U.stepsAnswer(status: 429, json: ["retry_after_secs": -5]) == .wait("We just sent the steps. Try again in a minute.", seconds: 1),
      "a wait is held to between a second and an hour")
check(U.stepsAnswer(status: 429, json: ["error": "slow down", "code": "slow_down"]) == .wait("Slow down.", seconds: 60),
      "the coordinator's general limiter (Kitty m8817): no retry_after_secs, so a minute")
for st in [404, 500, 503, 302] { check(U.stepsAnswer(status: st, json: ["error": "x"]) == .unreachable, "\(st): could not reach") }

// Nothing on these screens sells or makes an account (Josh 15:53; App Store 3.1.3(f)).
let newWords = [U.newTitle, U.newIntro, U.sendSteps, U.sentTitle, U.sentLead, U.sentAfter, U.sendAgain, U.sentAgain, U.unreachable, U.noEmail, SignIn.newHere]
for w in newWords {
    let l = w.lowercased()
    check(!l.contains("$") && !l.contains("price") && !l.contains("buy") && !l.contains("subscri") && !l.contains("pay")
          && !l.contains("create") && !l.contains("account"), "kosmos#9727: no price, and no account made, in: \(w)")
}
check(U.newIntro.contains("computer") && U.newIntro.contains("email"), "kosmos#9727: it says to set up the computer first, and that the steps come by email")

// kosmos#9620: the version agreed to is the one Kosmos+ names, and one that moves mid-way asks again.
check(U.namedVersion(json: ["terms_version": "2030-01-02"]) == "2030-01-02", "a named version")
for bad: Any in ["", 7, "2030-01-02\nx", String(repeating: "9", count: 33), "a b"] {
    check(U.namedVersion(json: ["terms_version": bad]) == nil, "not a version: \(bad)")
}
check(U.namedVersion(json: ["ok": true]) == nil, "an older Kosmos+ names none")
var a = U.Agreement()
check(a.version == U.termsVersion && !a.agreed, "before start: the app's own version, unticked")
_ = a.started(named: nil)
check(a.version == U.termsVersion, "an older Kosmos+: the app's own version is sent")
_ = a.started(named: "2030-01-02"); a.agreed = true
check(a.version == "2030-01-02", "the version Kosmos+ named at start is the one sent")
let movedWords = a.refused(named: "2031-05-06")
check(a.version == "2031-05-06" && !a.agreed && movedWords == U.termsMoved && a.askedAgain,
      "moved mid-way: the new version, the box unticked, and the person asked again (the box then stays shown)")
a.agreed = true
check(a.refused(named: "2031-05-06") == U.termsChanged && a.agreed, "refused again for the same version: update the app, nothing moved")
check(a.refused(named: nil) == U.termsChanged, "refused naming none (an older Kosmos+): update the app")
// kosmos#9620 review: Send the code again starts again, and the pages can move between the two starts.
var r = U.Agreement(); r.agreed = true   // the box is ticked before the first Send code
check(r.started(named: "2030-01-02") == nil && r.agreed && !r.askedAgain && r.version == "2030-01-02",
      "the first start takes the named version and keeps the tick (the links open the live pages)")
check(r.started(named: "2030-01-02") == nil && r.agreed && !r.askedAgain, "a resend naming the same version: nothing moved")
check(r.started(named: nil) == nil && r.agreed && r.version == "2030-01-02", "a resend naming none (an older Kosmos+): nothing moved")
let resent = r.started(named: "2031-05-06")
check(resent == U.termsMoved && !r.agreed && r.askedAgain && r.version == "2031-05-06",
      "a resend naming a new version: unticked, asked again, never sent under a version the person did not tick")
r.agreed = true
check(r.askedAgain, "ticked again after a move: the box stays shown, so the tick can be taken back")
// An older Kosmos+ at the first start (none named: this app's own version), a newer one at the resend.
var o = U.Agreement(); o.agreed = true
check(o.started(named: nil) == nil && o.agreed && o.version == U.termsVersion, "the first start names none: this app's own version")
check(o.started(named: "2031-05-06") == U.termsMoved && !o.agreed && o.version == "2031-05-06",
      "a resend naming a newer version straight after none: unticked and asked again")
var o2 = U.Agreement(); o2.agreed = true
_ = o2.started(named: nil)
check(o2.started(named: U.termsVersion) == nil && o2.agreed, "a resend naming the same version as this app's own: nothing moved")
// The words: no em dash anywhere, and every sentence ends with its stop.
let words = newWords + [U.agree, U.mustAgree, U.termsChanged, U.termsMoved, U.haveAccount, U.continueWord]
check(!words.joined().contains("\u{2014}"), "no em dash in the words")
for w in [U.newIntro, U.sentAfter, U.unreachable, U.noEmail, U.agree, U.mustAgree, U.termsChanged, U.termsMoved] { check(w.hasSuffix("."), "a full stop: \(w)") }

// The screen's terms line links the same two pages (Markdown links must be literal in SwiftUI's Text).
if let viewPath = ProcessInfo.processInfo.environment["KOSMOS_SIGNUP_VIEW"],
   let view = try? String(contentsOfFile: viewPath, encoding: .utf8) {
    check(view.contains("[Terms of Service](\(U.termsURL.absoluteString))"), "the screen links the Terms page this file names")
    check(view.contains("[Privacy Policy](\(U.privacyURL.absoluteString))"), "the screen links the Privacy page this file names")
    // The sentence shown is a literal in the view (Markdown links): it must read as SignUp.agree, links aside.
    check(view.contains("Text(\"I agree to the [Terms of Service](\(U.termsURL.absoluteString)) and [Privacy Policy](\(U.privacyURL.absoluteString)).\")")
          && U.agree == "I agree to the Terms of Service and Privacy Policy.", "the screen's sentence is SignUp.agree with its two links")
} else {
    check(false, "KOSMOS_SIGNUP_VIEW names SignInView.swift (run-signup.sh sets it)")
}

// kosmos#9615 (b) slice 2: no computer yet. What it is, the link to send, and nothing that sells.
check(U.setupTitle == "Set up your computer", "the no-computer screen's title")
check(U.setupWhat(email: "ada@example.com") == "Kosmos runs your agents on a computer. On the computer you want to reach, open Kosmos, go to Settings, then Kosmos+, choose Sign in, and use ada@example.com. If Kosmos isn't on it yet, install it there first.", "it says what a computer is for and which email to use there")
check(U.setupWhat(email: "ada@example.com\n").contains("use ada@example.com. If Kosmos") && U.setupWhat(email: "\n").contains("the email you used here"), "a pasted address with a newline is still named (Angel m8153)")
check(U.setupWhat(email: nil).contains("the email you used here") && U.setupWhat(email: "  ").contains("the email you used here"), "with no email: says which")
check(U.installURL.absoluteString == "https://installkosmos.com/#install" && U.installURL.scheme == "https", "the link is the install page's downloads (both computers; never /setup, the raw script)")
let setupWords = [U.setupTitle, U.setupWhat(email: "ada@example.com"), U.sendLink, U.sendLinkMessage, U.setupWaiting]
check(!setupWords.joined().contains("\u{2014}"), "no em dash on the no-computer screen")
// The product's own name (Kosmos+, where the computer signs in) is not selling: what is checked is a price, a plan or
// a purchase, which an App Store app may not point to.
let selling = ["buy", "price", "subscri", "plan", "pay", "$", "trial", "upgrade", "purchase"]
for w in setupWords { for s in selling { check(!w.lowercased().contains(s), "nothing sells on the no-computer screen: \"\(s)\" in \(w)") } }
for w in [U.setupWhat(email: "ada@example.com"), U.setupWaiting] { check(w.hasSuffix("."), "a full stop: \(w)") }
check(!U.setupWhat(email: "a@b.c").contains("Mac"), "a computer, not a Mac (Windows too)")
// It moves on by itself: a session with no computer lands on this screen, and the watch turns it into the Allow code
// (SignInView.watchAllow). The view wires both: the screen's words and the one-way switch.
if let viewPath = ProcessInfo.processInfo.environment["KOSMOS_SIGNUP_VIEW"],
   let view = try? String(contentsOfFile: viewPath, encoding: .utf8) {
    check(view.contains("hasComputer ? \"Allow this iPhone on your computer\" : SignUp.setupTitle"), "the no-computer Allow step shows this screen")
    // kosmos#9727: nothing on the iPhone makes an account: no sign-up route is called and no step makes one.
    check(!view.contains("signUpVerify") && !view.contains("signUpStart") && view.contains("client.sendSetupSteps(email: typed)"),
          "kosmos#9727: New to Kosmos? asks for the steps by email, and nothing signs up")
    check(view.contains("ShareLink(item: SignUp.installURL"), "the screen shares the install link")
    check(view.contains("if case .allow(_, false) = self.step { self.step = .allow(matchCode: code, hasComputer: true) }"),
          "a computer connecting moves this screen on to the Allow code")
    check(!view.contains("No computer is connected to this account yet. Set up Kosmos"), "the old words are gone")
    // After a relaunch the Account page is where a person with no computer lands: it offers the same link.
    let accountPath = (viewPath as NSString).deletingLastPathComponent + "/AccountView.swift"
    if let account = try? String(contentsOfFile: accountPath, encoding: .utf8),
       let start = account.range(of: "if Account.sayNoComputer("),
       let end = account.range(of: "} else if", range: start.upperBound..<account.endIndex) {
        // The no-computer branch only, from its `if` to the next branch: a link in another branch does not count.
        let after = account[start.upperBound..<end.lowerBound]
        check(after.contains("account-no-computer") && after.contains("ShareLink(item: SignUp.installURL") && after.contains("account-send-link"),
              "the Account page's no-computer block offers the same link to send")
    } else {
        check(false, "AccountView.swift and its no-computer block are beside SignInView.swift")
    }
}

// The terms version is Kosmos+'s own: compared with kosmos-relay's signin.rs as its origin/main has it (run-signup.sh
// writes that file and names the commit; not on CI).
let signin = ProcessInfo.processInfo.environment["KOSMOS_RELAY_SIGNIN"] ?? ""
if !signin.isEmpty, let rs = try? String(contentsOfFile: signin, encoding: .utf8) {
    // Only a fallback since #9620 (an older Kosmos+ names none): a newer date there is a note, not a failure.
    if !rs.contains("pub const TERMS_VERSION: &str = \"\(U.termsVersion)\";") {
        print("NOTE: kosmos-relay's TERMS_VERSION is not \(U.termsVersion); this app's fallback is older (harmless: Kosmos+ names its own)")
    }
    check(rs.contains("respond_with(&[(\"terms_version\", serde_json::json!(TERMS_VERSION))])"),
          "a terms refusal still names the current version (verify's refusal takes it)")
    check(rs.contains("pub async fn signup_verify(") && rs.contains("require_terms(req.accepted_terms.as_deref(), false)"),
          "signup_verify still reads accepted_terms this way")
    check(rs.contains("terms_version: Some(TERMS_VERSION)"), "a sign-up start still names its terms version (the resend compares it)")
} else {
    print("NOTE: kosmos-relay's signin.rs is not beside this checkout; the terms version was not compared")
}

print(failures == 0 ? "VERDICT: PASS \(total)/\(total)" : "VERDICT: FAIL \(total - failures)/\(total)")
exit(failures == 0 ? 0 : 1)
