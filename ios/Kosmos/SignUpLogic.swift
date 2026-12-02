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

    /// The Terms of Service and Privacy Policy version this app was built with: kosmos-relay signin.rs TERMS_VERSION, the
    /// date both pages last changed. kosmos#9620: only a fallback, for a Kosmos+ that does not say its own version on
    /// start's answer (`terms_version`); the version sent back is the one Kosmos+ named (Agreement). ios/LogicTests/signup
    /// compares it with signin.rs when kosmos-relay is checked out beside.
    static let termsVersion = "2026-09-28"
    static let termsURL = URL(string: "https://installkosmos.com/terms")!
    static let privacyURL = URL(string: "https://installkosmos.com/privacy")!

    // MARK: - Request bodies

    /// start's body. The device id lets Kosmos+ offer a company's own sign-in, as sign-in's start does; no device name.
    static func startBody(email: String, deviceID: String) -> [String: Any] { ["email": email, "device_id": deviceID] }

    /// verify's body, with the device's proof signed for the "signup" door (a sign-in proof is refused here) over the
    /// email exactly as sent, and the terms version the person agreed to. Kosmos+ reads the terms only when this verify
    /// makes the account, and the body is the same either way, so nothing here differs for an address that has one.
    static func verifyBody(email: String, code: String, deviceName: String, key: SignIn.DeviceKey, terms: String) throws -> [String: Any] {
        let sig = try key.sign(SignIn.proofMessage(door: "signup", email: email, code: code, deviceID: key.id))
        return ["email": email, "device_id": key.id, "device_name": deviceName, "code": code,
                "device_key": SignIn.base64url(key.spki), "device_sig": SignIn.base64url(sig), "accepted_terms": terms]
    }

    /// kosmos#9620: the version Kosmos+ named (start's answer, or a terms refusal's), when it named one this app can
    /// send back: a short date-like word, nothing else.
    static func namedVersion(json: Any?) -> String? {
        guard let v = (json as? [String: Any])?["terms_version"] as? String, (1...32).contains(v.count),
              v.allSatisfy({ $0.isASCII && ($0.isNumber || $0.isLetter || $0 == "-" || $0 == ".") }) else { return nil }
        return v
    }

    /// kosmos#9620: what the person agreed to: the version current when this sign-up asked Kosmos+, and the tick. A
    /// version that moves mid-way (Kosmos+ refuses the old one, naming the new) unticks the box: the person is shown the
    /// pages again and asked, never signed up under a version they were not shown.
    struct Agreement: Equatable {
        private(set) var version: String = SignUp.termsVersion
        var agreed = false
        /// The version an earlier start named, if one did (an older Kosmos+ names none).
        private(set) var named: String? = nil
        /// Asked again after a move: the box then stays on the code step, ticked or not, so a tap can be taken back.
        private(set) var askedAgain = false
        /// How many starts answered (the first takes the named version; a later one compares).
        private(set) var starts = 0
        /// start's answer: the version Kosmos+ names now (an older Kosmos+ names none: this app's own is sent). The first
        /// start takes it. A later one (Send the code again) naming a different version than an earlier start did means
        /// the pages moved since the box was ticked, so it is unticked and asked again: the sentence it returns says so.
        mutating func started(named new: String?) -> String? {
            starts += 1
            guard let new else { return nil }
            // After an earlier start, the version the box was ticked under: the one that start named, or this app's own
            // when an older Kosmos+ named none.
            let earlier = named ?? (starts > 1 ? version : nil)
            named = new; version = new
            guard let earlier, earlier != new, agreed else { return nil }
            agreed = false; askedAgain = true
            return SignUp.termsMovedResend
        }
        /// A terms refusal. With a new version named: take it and ask again (the sentence says so). With none, or the
        /// same one again: this app cannot agree to anything newer, so it says to update.
        mutating func refused(named new: String?) -> String {
            guard let new, new != version else { return SignUp.termsChanged }
            named = new; version = new
            agreed = false; askedAgain = true
            return SignUp.termsMoved
        }
    }

    // MARK: - Answers

    /// verify's answer. Everything but a terms refusal is sign-in's (SignIn.answer). A terms refusal here means the
    /// version this app sends is not the current one (the box was ticked; the pages changed since this app was made),
    /// so it stays on this screen with this app's own sentence: Kosmos+'s words for it are about reloading a web page.
    enum Verified: Equatable {
        case answer(SignIn.Answer)
        /// kosmos#9620: with the version Kosmos+ names now, when it named one.
        case termsChanged(current: String?)
    }

    static func verified(status: Int, json: Any?) -> Verified {
        if !(200..<300).contains(status), (json as? [String: Any])?["code"] as? String == "terms_required" {
            return .termsChanged(current: namedVersion(json: json))
        }
        return .answer(SignIn.answer(status: status, json: json))
    }

    /// The step verify's answer leads to: sign-in's own (SignIn.next), except that a wrong or used-up code stays on this
    /// code step, not sign-in's (a sign-in code step would then send a sign-in code, which cannot be spent here).
    static func next(after verified: Verified, email: String) -> (step: SignIn.Step, session: SignIn.Session?, error: String?) {
        // A terms refusal stays on the code step (its code is still live); the model's Agreement words the line.
        guard case .answer(let answer) = verified else { return (.signUpCode(email: email), nil, nil) }
        // Only verify's own answer stays here: a step after it (a second sign-in step) is sign-in's, and its code is
        // spent at sign-in's verify, never at sign-up's.
        let next = SignIn.next(after: answer, email: email)
        if case .code = next.step { return (.signUpCode(email: email), nil, next.error) }
        return next
    }

    // MARK: - Words

    static let title = "Create your Kosmos+ account"
    static let intro = "Type your email address. We will send you a six-digit code."
    /// A pin, not the text shown: the screen's sentence is a literal with its two links, and the logic tests hold it to this.
    static let agree = "I agree to the Terms of Service and Privacy Policy."
    /// The code step's hint: sign-in's typo and spam check, without its "only addresses with an account" half.
    static let noCode = "No code yet? Check the address for a typo, and look in spam."
    static let mustAgree = "Tick the box to agree to the Terms of Service and Privacy Policy."
    static let termsChanged = "The Terms of Service and Privacy Policy have changed since this version of Kosmos was made. Update Kosmos, then try again."
    /// kosmos#9620: the pages changed while this person was signing up; the box is unticked and shown again.
    static let termsMoved = "The Terms of Service and Privacy Policy changed while you were signing up. Read them again, tick the box to agree, then tap Continue."
    /// The same, found on a resend: the old code is gone and a new one is on its way.
    static let termsMovedResend = "The Terms of Service and Privacy Policy changed while you were signing up. Read them again, tick the box to agree, then type the new code we sent."
    static let haveAccount = "Already have an account? Sign in"
    /// The code step's button: the same for an address that has an account (it signs in) and one that has none.
    static let continueWord = "Continue"

    // MARK: - No computer yet (kosmos#9615 (b) slice 2)

    // A new account has no computer, so sign-in's Allow step lands with hasComputer false. The same is true of any
    // account signed in before its computer is set up, so this is the one screen for both. It moves on by itself:
    // SignInModel.watchAllow turns it into the Allow code the moment Kosmos+ says a computer is connected.
    // Nothing here sells: no price, no plan, no link to a page that takes payment (the card's item 5 stays off the phone).

    /// The install page's downloads, Mac and Windows both (the share sheet cannot know which computer it goes to; Angel,
    /// m8140). Never /setup, the raw install script. The page sells nothing; its top bar links Kosmos+, one hop away.
    /// If App Review objects, the fix is a plain download page on the site, not this screen.
    static let installURL = URL(string: "https://installkosmos.com/#install")!
    static let setupTitle = "Set up your computer"
    /// "this iPhone can reach them" holds because a new account is made with full access. If sign-up ever stops granting
    /// that, the line needs a condition (Angel, m8140).
    /// What a computer is for, and what to do there. The email is the one just used, so the computer signs in to the
    /// same account; without one shown, it says which.
    static func setupWhat(email: String?) -> String {
        let who = email.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { $0.isEmpty ? nil : $0 }
        // Where to sign in, as the Account page says it (AccountLogic: Settings, then Kosmos+): the screen moves on only
        // once the computer has signed in.
        return "Kosmos runs your agents on a computer. On the computer you want to reach, open Kosmos, go to Settings, then Kosmos+, choose Sign in, and use "
            + (who ?? "the email you used here") + ". If Kosmos isn't on it yet, install it there first."
    }
    static let sendLink = "Send the link to your computer"
    /// What the share sheet carries beside the link (Messages, Mail, AirDrop).
    static let sendLinkMessage = "Install Kosmos on your computer"
    /// One footnote: the wait and that it ends by itself (the Allow step's wait is "Waiting for your computer").
    static let setupWaiting = "Waiting for your computer to sign in. This screen moves on by itself."
}
