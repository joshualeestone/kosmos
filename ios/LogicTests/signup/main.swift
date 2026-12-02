import Foundation
import CryptoKit

// kosmos#9615 (b) slice 1: making a Kosmos+ account on the iPhone (ios/Kosmos/SignUpLogic.swift).
var total = 0, failures = 0
func check(_ ok: Bool, _ what: String) { total += 1; if !ok { failures += 1; print("FAIL: " + what) } }

typealias U = SignUp

// The routes: Kosmos+'s own sign-up doors (kosmos-relay coordinator/src/signin.rs), never sign-in's.
check(U.startPath == "/v1/signup/start", "start's route")
check(U.verifyPath == "/v1/signup/verify", "verify's route")
check(U.startPath != SignIn.startPath && U.verifyPath != SignIn.verifyPath, "not the sign-in doors")

// start: the address and the device id (so a company's own sign-in can be offered); nothing else, no device name.
check(U.startBody(email: "ada@example.com", deviceID: "k1.abc") as NSDictionary == ["email": "ada@example.com", "device_id": "k1.abc"],
      "start's body")

// verify: the device's proof for the "signup" door, over the email exactly as typed, and the terms version.
let key = SignIn.DeviceKey.software(P256.Signing.PrivateKey())
func verifies(_ sig: String?, door: String, email: String, code: String) -> Bool {
    guard let sig, let raw = SignIn.fromBase64url(sig), let pub = try? P256.Signing.PublicKey(derRepresentation: key.spki),
          let s = try? P256.Signing.ECDSASignature(rawRepresentation: raw) else { return false }
    return pub.isValidSignature(s, for: SignIn.proofMessage(door: door, email: email, code: code, deviceID: key.id))
}
let typed = " Ada@Example.com"
let body = (try? U.verifyBody(email: typed, code: "123456", deviceName: "Ada's iPhone", key: key, terms: "2030-01-02")) ?? [:]
check(Set(body.keys) == ["email", "device_id", "device_name", "code", "device_key", "device_sig", "accepted_terms"], "verify's fields")
check(body["email"] as? String == typed, "the email goes exactly as typed and signed (Kosmos+ checks the proof before it normalises)")
check(body["device_id"] as? String == key.id && body["device_key"] as? String == SignIn.base64url(key.spki), "the device's id and key")
check(body["accepted_terms"] as? String == "2030-01-02", "the terms version agreed to, as given (kosmos#9620: not the one built in)")
check(body["phone"] == nil, "no phone: a sign-up must never set one (coordinator-api.md, the sign-up section)")
check(verifies(body["device_sig"] as? String, door: "signup", email: typed, code: "123456"), "the proof is for the sign-up door")
check(!verifies(body["device_sig"] as? String, door: "signin", email: typed, code: "123456"), "CONTROL: not for the sign-in door")

// The same request for any address: nothing in it depends on whether the address has an account.
let other = (try? U.verifyBody(email: "someone@else.org", code: "654321", deviceName: "Ada's iPhone", key: key, terms: "2030-01-02")) ?? [:]
check(Set(other.keys) == Set(body.keys) && other["accepted_terms"] as? String == body["accepted_terms"] as? String,
      "the same fields and terms for any address")

// verify's answers: sign-in's own, but a terms refusal stays here with this app's sentence.
check(U.verified(status: 400, json: ["code": "terms_required", "error": "tick the box"]) == .termsChanged(current: nil), "a terms refusal from an older Kosmos+")
check(U.verified(status: 400, json: ["code": "terms_required", "terms_version": "2030-01-02"]) == .termsChanged(current: "2030-01-02"), "a terms refusal naming the current version (kosmos#9620)")
check(U.verified(status: 200, json: ["enrol": true, "token": "KST1.x", "sms_available": true]) == .answer(.needsSetup(token: "KST1.x", sms: true)),
      "a new account: the enrol-only token for the second step")
check(U.verified(status: 200, json: ["second": "totp", "challenge": "ch"]) == .answer(.second(kind: "totp", challenge: "ch", sentTo: nil)),
      "an address that already has an account with a second step: its challenge, as a sign-in")
check(U.verified(status: 401, json: ["error": "that code is not right; 4 tries left"]) == .answer(.refused(message: "That code is not right; 4 tries left.", proofRefused: false)),
      "a wrong code: Kosmos+'s own sentence")
check(U.verified(status: 400, json: ["code": "device_proof_refused"]) == .answer(.refused(message: nil, proofRefused: true)), "a refused proof")
check(U.verified(status: 200, json: ["surprise": 1]) == .answer(.unknown), "an answer this app does not know")

// Where each answer leads.
let e = "ada@example.com"
let setup = U.next(after: .answer(.needsSetup(token: "KST1.x", sms: false)), email: e)
check(setup.step == .setup(token: "KST1.x", sms: false) && setup.session == nil && setup.error == nil,
      "slice 1 ends here: the enrol answer goes to the native second-step setup")
let wrong = U.next(after: .answer(.refused(message: "That code is not right.", proofRefused: false)), email: e)
check(wrong.step == .signUpCode(email: e) && wrong.error == "That code is not right.", "a wrong code stays on the sign-up code step")
check(U.next(after: .answer(.refused(message: nil, proofRefused: false)), email: e).step != .code(email: e),
      "CONTROL: never sign-in's code step (it would send a sign-in code, which cannot be spent here)")
let terms = U.next(after: .termsChanged(current: "2030-01-02"), email: e)
check(terms.step == .signUpCode(email: e) && terms.session == nil, "a terms refusal stays on the code step (its code is still live)")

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
check(resent == U.termsMovedResend && !r.agreed && r.askedAgain && r.version == "2031-05-06",
      "a resend naming a new version: unticked, asked again, never sent under a version the person did not tick")
r.agreed = true
check(r.askedAgain, "ticked again after a move: the box stays shown, so the tick can be taken back")
// An older Kosmos+ at the first start (none named: this app's own version), a newer one at the resend.
var o = U.Agreement(); o.agreed = true
check(o.started(named: nil) == nil && o.agreed && o.version == U.termsVersion, "the first start names none: this app's own version")
check(o.started(named: "2031-05-06") == U.termsMovedResend && !o.agreed && o.version == "2031-05-06",
      "a resend naming a newer version straight after none: unticked and asked again")
var o2 = U.Agreement(); o2.agreed = true
_ = o2.started(named: nil)
check(o2.started(named: U.termsVersion) == nil && o2.agreed, "a resend naming the same version as this app's own: nothing moved")
check(U.next(after: .answer(.refused(message: nil, proofRefused: true)), email: e).step == .web(reason: SignIn.webForKey),
      "a refused key goes to the web page, as on sign-in")
check(U.next(after: .answer(.second(kind: "sms", challenge: "c", sentTo: "x")), email: e).step == .second(email: e, kind: "sms", challenge: "c", sentTo: "x"),
      "an existing account's second step, as on sign-in")
let session = SignIn.Session(token: "t", deviceStatus: .pending, matchCode: "K7Q2", hasComputer: false)
let signedIn = U.next(after: .answer(.signedIn(session)), email: e)
check(signedIn.step == .allow(matchCode: "K7Q2", hasComputer: false) && signedIn.session == session, "a session, as on sign-in")

// The words: no em dash anywhere, and every sentence ends with its stop.
let words = [U.title, U.intro, U.agree, U.noCode, U.mustAgree, U.termsChanged, U.termsMoved, U.termsMovedResend, U.haveAccount, U.continueWord]
check(!words.joined().contains("\u{2014}"), "no em dash in the words")
for w in [U.intro, U.agree, U.noCode, U.mustAgree, U.termsChanged, U.termsMoved, U.termsMovedResend] { check(w.hasSuffix("."), "a full stop: \(w)") }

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
check(U.setupWhat(email: "ada@example.com") == "Kosmos runs your agents on a computer. If Kosmos isn't on it yet, install it there first. Then open Kosmos, go to Settings, then Kosmos+, and sign in with ada@example.com. After that, allow this iPhone there.", "it says what a computer is for and which email to use there")
check(U.setupWhat(email: "ada@example.com\n").contains("sign in with ada@example.com. After that") && U.setupWhat(email: "\n").contains("the email you used here"), "a pasted address with a newline is still named (Angel m8153)")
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
