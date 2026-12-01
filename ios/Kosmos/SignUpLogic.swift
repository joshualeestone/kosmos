import Foundation

// kosmos#9615 (b) slice 1: making a Kosmos+ account on the iPhone itself: the email and the terms, then the emailed code.
// UIKit-free, so ios/LogicTests/run-signup.sh proves it on a Mac. The routes are Kosmos+'s own sign-up, the ones its web
// sign-up page uses (kosmos-relay coordinator/src/signin.rs signup_start, signup_verify; docs/coordinator-api.md):
//   POST /v1/signup/start   { email, device_id }       a code for any address, and the same answer for any address
//   POST /v1/signup/verify  { email, device_id, device_name, code, device_key, device_sig, accepted_terms }
// verify makes the account when the address has none, and then answers exactly as sign-in's verify does: the enrol-only
// token for setting up a second step (SignIn.Answer.needsSetup), a second step's challenge for an address that already
// has one, or a session. So from the code on, SignIn's own steps take over (the second step's setup is native already).
// The code has its own "signup" purpose on the server, so a sign-in code cannot be spent here, or the other way round.
enum SignUp {
    static let startPath = "/v1/signup/start"
    static let verifyPath = "/v1/signup/verify"

    /// The Terms of Service and Privacy Policy version a new account agrees to: kosmos-relay signin.rs TERMS_VERSION, the
    /// date both pages last changed. Kosmos+ refuses an older one (never upgrades it silently), so when the pages change
    /// this changes too. ios/LogicTests/signup compares it with signin.rs when kosmos-relay is checked out beside.
    static let termsVersion = "2026-09-28"
    static let termsURL = URL(string: "https://installkosmos.com/terms")!
    static let privacyURL = URL(string: "https://installkosmos.com/privacy")!

    // MARK: - Request bodies

    /// start's body. The device id lets Kosmos+ offer a company's own sign-in, as sign-in's start does; no device name.
    static func startBody(email: String, deviceID: String) -> [String: Any] { ["email": email, "device_id": deviceID] }

    /// verify's body, with the device's proof signed for the "signup" door (a sign-in proof is refused here) over the
    /// email exactly as sent, and the terms version the person agreed to. Kosmos+ reads the terms only when this verify
    /// makes the account, and the body is the same either way, so nothing here differs for an address that has one.
    static func verifyBody(email: String, code: String, deviceName: String, key: SignIn.DeviceKey) throws -> [String: Any] {
        let sig = try key.sign(SignIn.proofMessage(door: "signup", email: email, code: code, deviceID: key.id))
        return ["email": email, "device_id": key.id, "device_name": deviceName, "code": code,
                "device_key": SignIn.base64url(key.spki), "device_sig": SignIn.base64url(sig), "accepted_terms": termsVersion]
    }

    // MARK: - Answers

    /// verify's answer. Everything but a terms refusal is sign-in's (SignIn.answer). A terms refusal here means the
    /// version this app sends is not the current one (the box was ticked; the pages changed since this app was made),
    /// so it stays on this screen with this app's own sentence: Kosmos+'s words for it are about reloading a web page.
    enum Verified: Equatable {
        case answer(SignIn.Answer)
        case termsChanged
    }

    static func verified(status: Int, json: Any?) -> Verified {
        if !(200..<300).contains(status), (json as? [String: Any])?["code"] as? String == "terms_required" { return .termsChanged }
        return .answer(SignIn.answer(status: status, json: json))
    }

    /// The step verify's answer leads to: sign-in's own (SignIn.next), except that a wrong or used-up code stays on this
    /// code step, not sign-in's (a sign-in code step would then send a sign-in code, which cannot be spent here).
    static func next(after verified: Verified, email: String) -> (step: SignIn.Step, session: SignIn.Session?, error: String?) {
        guard case .answer(let answer) = verified else { return (.signUpCode(email: email), nil, termsChanged) }
        let next = SignIn.next(after: answer, email: email)
        if case .code = next.step { return (.signUpCode(email: email), nil, next.error) }
        return next
    }

    // MARK: - Words

    static let title = "Make your Kosmos+ account"
    static let intro = "Type your email address. We will send you a six-digit code."
    static let agree = "I agree to the Terms of Service and Privacy Policy."
    static let mustAgree = "Tick the box to agree to the Terms of Service and Privacy Policy."
    static let termsChanged = "The Terms of Service and Privacy Policy have changed since this version of Kosmos was made. Update Kosmos from the App Store, then try again."
    static let haveAccount = "Already have an account? Sign in"
    /// The code step's button: the same for an address that has an account (it signs in) and one that has none.
    static let continueWord = "Continue"
}
