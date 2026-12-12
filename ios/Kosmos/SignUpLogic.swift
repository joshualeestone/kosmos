import Foundation

// kosmos#9727 (Josh 12-02 15:53): the iPhone app makes no Kosmos+ account. "New to Kosmos?" is one screen that takes an
// email, and Kosmos+ emails the setup steps (the download, and how to turn on Kosmos+ there); it creates nothing and
// names no price. The route is kosmos-relay's, kosmos#9732 (shape agreed with Ice Cream Kitty, m8803):
//   POST /v1/setup-email  { email }   no auth
//   202 { sent: true }      the same for every well-formed address, so it says nothing about which have an account
//   400 { error }           a malformed address, the sentence shown under the field
//   429 { error, retry_after_secs } too many for this address or network, or { error, code: "slow_down" } from the
//       coordinator's general limiter (no wait named: a minute). The app never reads code (Kitty m8826).
// Also here: the terms a company's first sign-in agrees to (Step.companyTerms), and the screen for an account with no
// computer yet. UIKit-free, so ios/LogicTests/run-signup.sh proves it on a Mac.
enum SignUp {
    /// The Terms of Service and Privacy Policy version this app was built with: kosmos-relay signin.rs TERMS_VERSION, the
    /// date both pages last changed. Sent with a company's first sign-in (Step.companyTerms) unless Kosmos+ names
    /// its own (`terms_version`, Agreement). ios/LogicTests/signup
    /// compares it with signin.rs when kosmos-relay is checked out beside.
    static let termsVersion = "2026-09-28"
    static let termsURL = URL(string: "https://installkosmos.com/terms")!
    static let privacyURL = URL(string: "https://installkosmos.com/privacy")!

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
            return SignUp.termsMoved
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

    // MARK: - New to Kosmos? (kosmos#9727)

    static let stepsPath = "/v1/setup-email"
    static func stepsBody(email: String) -> [String: Any] { ["email": email] }

    enum StepsAnswer: Equatable {
        case sent
        /// Kosmos+'s own sentence (a malformed address), or this app's when it sent none.
        case refused(String)
        /// Too many: the sentence, and the seconds before Send again (at least 1).
        case wait(String, seconds: Int)
        /// Not reached, or an answer this app does not know.
        case unreachable
    }
    static func stepsAnswer(status: Int, json: Any?) -> StepsAnswer {
        let body = json as? [String: Any] ?? [:]
        let said = SignIn.refusal(body["error"])
        switch status {
        case 200..<300: return .sent
        case 400: return .refused(said ?? "That email address does not look right.")
        case 429:
            let after = (body["retry_after_secs"] as? NSNumber)?.intValue ?? 60
            return .wait(said ?? "We just sent the steps. Try again in a minute.", seconds: max(1, min(after, 3600)))
        default: return .unreachable
        }
    }

    static let newTitle = "New to Kosmos+?"   // kosmos#10937 (Josh 12-12 17:06): with the plus
    static let newIntro = "Kosmos runs your agents on a computer, so you set it up there first. Type your email address and we will send you the steps."
    static let sendSteps = "Email me the steps"
    static let sentTitle = "Check your email"
    /// The address on its own line, as the code steps show it (SignIn.wrappable).
    static let sentLead = "We sent the steps to"
    static let sentAfter = "Open the email on your computer and follow it there. Then come back here and sign in."
    static let sendAgain = "Send again"
    static let sentAgain = "Sent again."
    static let unreachable = "Kosmos+ could not be reached. Try again in a minute."
    static let haveAccount = "Sign in"
    /// The typo and spam check, as the sign-in code step gives it.
    static let noEmail = "No email yet? Check the address for a typo, and look in spam."

    /// What the person agreed to on a company's first sign-in (Step.companyTerms).
    static let agree = "I agree to the Terms of Service and Privacy Policy."
    static let mustAgree = "Tick the box to agree to the Terms of Service and Privacy Policy."
    static let termsChanged = "The Terms of Service and Privacy Policy have changed since this version of Kosmos was made. Update Kosmos, then try again."
    /// kosmos#9620: the pages changed while this person was agreeing; the box is unticked and shown again.
    static let termsMoved = "The Terms of Service and Privacy Policy changed while you were signing in. Read them again, tick the box to agree, then tap Continue."
    static let continueWord = "Continue"

    // MARK: - No computer yet (kosmos#9615 (b) slice 2)

    // An account signed in before its computer is set up lands on sign-in's Allow step with hasComputer false. It moves on by itself:
    // SignInModel.watchAllow turns it into the Allow code the moment Kosmos+ says a computer is connected.
    // Nothing here sells: no price, no plan, no link to a page that takes payment (the card's item 5 stays off the phone).

    /// The install page's downloads, Mac and Windows both (the share sheet cannot know which computer it goes to; Angel,
    /// m8140). Never /setup, the raw install script. The page sells nothing; its top bar links Kosmos+, one hop away.
    /// If App Review objects, the fix is a plain download page on the site, not this screen.
    static let installURL = URL(string: "https://installkosmos.com/#install")!
    static let setupTitle = "Set up your computer"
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
