import SwiftUI
import UniformTypeIdentifiers
import AuthenticationServices
import Combine

// kosmos#7042 (iPhone slice 5a, #6838): the native sign-in. Email, the code, the second step, then "Allow this iPhone on
// your Mac" with the match code until the Mac answers. The steps are SignIn.next (SignInLogic.swift, proven in
// ios/LogicTests). A texted second step is set up here since kosmos#8959. Since kosmos#9727 (Josh 12-02) nothing goes to
// the web sign-in page: what the page used to take is said on these screens, and every step has Back, never Close.
@MainActor
final class SignInModel: ObservableObject {
    // kosmos#8246: the Mac saying no is a refusal too (it sets no error line). Counted when the step becomes
    // .denied(asking: false), the Mac's own no; .denied(asking: true) still waits on a fresh Allow (SignIn.Step), so it is
    // not a refusal yet.
    @Published var step: SignIn.Step = .email {
        didSet {
            if step == .denied(asking: false), oldValue != .denied(asking: false) { failures += 1 }
            if step == .email || step == .done { phone = "" }   // kosmos#8959
        }
    }
    @Published var email = ""
    /// kosmos#11662: this copy came across onto another phone; the email step says why the person is signed out.
    @Published var newPhone = NewPhone.shows(issued: nil)
    /// kosmos#8791/#8795 (Mona Lisa, 11-19): a fresh sign-in for the account already signed in. Its address is shown and
    /// cannot be changed, so no "Use a different email": that would sign into another account mid-action.
    @Published var fixedEmail = false
    @Published var code = ""
    /// kosmos#8959: the mobile number typed for text-message setup.
    @Published var phone = ""
    /// kosmos#9615 (b), kosmos#9620: the terms version this sign-up is agreeing to, and whether the box is ticked.
    @Published var agreement = SignUp.Agreement()
    // kosmos#8246: every message written into the error line counts (refusals, an unreachable service, and the person's
    // own input checks), the same words twice included (a value watch would miss the second); the person cancelling the
    // passkey prompt themselves does not.
    @Published var error: String? { didSet { if let e = error, e != SignIn.passkeyWords.notUsed { failures += 1 } } }
    /// kosmos#8246: how many sign-in failures this screen has had; SignInView buzzes on each.
    @Published var failures = 0
    @Published var busy = false
    /// kosmos#7045: Kosmos+ offered this address its company's own sign-in beside the code (a link on the code step).
    @Published private(set) var companyURL: URL?
    /// Whether this iPhone opens a company's sign-in in Apple's sheet (iOS 17.4+); earlier, the web page has it.
    var companySheet: Bool { client?.canUseCompanySheet ?? false }
    /// kosmos#7050 slice C: Kosmos+ offers passkey sign-in (its begin answered with an offer a passkey can use here).
    /// Asked when the email step shows (checkPasskeys), and again after a sign-out; with passkeys off on the coordinator
    /// it stays false and no passkey is offered.
    @Published private(set) var passkeys = false
    private var passkeysAsked = false
    /// Bumped by a sign-out: an availability answer asked before it is dropped.
    private var passkeysGen = 0
    /// The session Kosmos+ issued, once: ContentView hands it to the app (the web bridge's own path).
    @Published private(set) var issued: String? {
        didSet {   // kosmos#11662
            if issued != nil { NewPhone.sessionIssued() }
            newPhone = NewPhone.shows(issued: issued)
        }
    }
    /// kosmos#9111: the Mac the shown code came from, once its gate answered (an account can have more than one Mac).
    @Published private(set) var gateMac: String?
    /// kosmos#9731: this sign-in finished a texted second step, so the computer offers one tap (SignIn.oneTapAllow).
    @Published private(set) var oneTap = false
    /// Bumped when an issued session is dropped (backed out of, or ended): ContentView signs it out, and the web page
    /// forgets it (`lastAbandoned`).
    @Published private(set) var abandoned = 0
    private(set) var lastAbandoned: String?
    private let client: SignInClient?
    private var watch: Task<Void, Never>?
    /// Bumped by every new attempt and every way back: an answer for an older one changes nothing (the web page's
    /// `mine !== attempt`; review round 1).
    private var attempt = 0

    init(client: SignInClient?) {
        self.client = client
        #if DEBUG
        // The sample screens (a Debug build only): KOSMOS_SAMPLE_SIGNIN=newphone|newhere|stepssent|stepswait|companytermsmoved|email|code|second|sms|allow|allowlist|nomac|denied|deniedlist|companyterms|companycannot|error|company|companyerror|passkey|passkeyerror|review|password|setup|setupconfirm|setupphone|setuptext|setuptexterror.
        if let sample = ProcessInfo.processInfo.environment["KOSMOS_SAMPLE_SIGNIN"] { show(sample: sample); return }
        #endif
    }

    /// Whether Kosmos+ offers passkeys, asked the first time the email step shows (not at launch: a signed-in person
    /// never sees this step, and the store screenshots never show it). Only a clear answer is kept (an offer, or a 404
    /// for passkeys off); after a server error or no answer at all, the next time the email step appears asks again.
    func checkPasskeys() async {
        guard let client, !passkeysAsked else { return }
        passkeysAsked = true
        let gen = passkeysGen
        let begun = try? await client.passkeyOffer()
        guard gen == passkeysGen else { return }   // signed out meanwhile: restart() asks again
        switch begun {
        case .offer?: passkeys = true
        case .off?: passkeys = false
        case .unusable?, nil: passkeys = false; passkeysAsked = false
        }
    }

    /// kosmos#7357: the App Store review door is open (asked when the email step shows, like passkeys). Closed, which is
    /// always outside a review window, nobody sees a password sign-in at all.
    @Published private(set) var reviewDoor = false
    private var reviewAsked = false
    @Published var password = ""

    func checkReviewDoor() async {
        guard let client, !reviewAsked else { return }
        reviewAsked = true
        let gen = passkeysGen
        let open = await client.reviewDoorOpen()
        guard gen == passkeysGen else { return }   // signed out meanwhile: restart() asks again
        if let open { reviewDoor = open } else { reviewDoor = false; reviewAsked = false }
    }

    func usePassword() { guard !busy else { return }; error = nil; password = ""; step = .password }

    func passwordSignIn() {
        guard !busy, case .password = step else { return }
        let typed = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard SignIn.looksLikeEmail(typed) else { error = "That does not look like an email address."; return }
        guard !password.isEmpty else { error = "Enter the password."; return }
        guard let client else { return }
        attempt += 1; let mine = attempt
        busy = true; error = nil
        let secret = password
        Task {
            defer { if mine == attempt { busy = false } }
            do {
                let answer = try await client.reviewSignIn(email: typed, password: secret)
                guard mine == attempt else { return }
                // Review door (Ice Cream Kitty, m733): its session is a device the server makes (review-*), not this phone's
                // key. A key kept by an earlier code sign-in must not be proved under it at a computer's gate (#7337), so it
                // goes; a later code sign-in makes a new one, allowed once.
                if SignIn.reviewDropsKey(answer) { client.forgetDeviceKey() }
                switch answer {
                case .closed: reviewDoor = false; reviewAsked = false; password = ""; step = .email; error = SignIn.reviewClosed
                case .refused(let sentence): error = sentence   // stays here: no code was sent
                case .answered(let signedIn): password = ""; take(signedIn, email: typed)
                }
            } catch { if mine == attempt { fail(error) } }
        }
    }

    deinit { watch?.cancel() }

    func sendCode() {
        let typed = email.trimmingCharacters(in: .whitespacesAndNewlines)
        // kosmos#7050: not while a sign-in is out (a passkey's finish or verify, a company sheet): the field's return key
        // could otherwise drop an answer the coordinator already acted on, leaving a session nobody holds. Checked
        // before the address, so a press then leaves no sentence behind either.
        guard !busy else { return }
        guard SignIn.looksLikeEmail(typed) else { error = "That does not look like an email address."; return }
        guard let client else { return }
        attempt += 1; let mine = attempt
        busy = true; error = nil
        Task {
            // The company's sheet keeps busy itself once it is opened (its own task, same attempt): not cleared here
            // (review of #7045: the outer clear ran after it and let a second press throw the grant's answer away).
            var handedOver = false
            defer { if mine == attempt && !handedOver { busy = false } }
            do {
                let started = try await client.start(email: typed)
                guard mine == attempt else { return }
                companyURL = started.company
                if started.codeComing { email = typed; code = ""; step = .code(email: typed); return }
                // The company requires its own sign-in, so no code is coming: straight to Apple's sheet, or a sentence
                // saying why it cannot open here (kosmos#9727: never the web page).
                guard let url = started.company else { step = .email; error = companySheet ? SignIn.companyCannotOpen : SignIn.companyNeedsNewerIOS; return }
                email = typed
                handedOver = true
                companySignIn(url, mine: mine)
            } catch { if mine == attempt { fail(error) } }
        }
    }

    func verify() {
        guard !busy, case .code(let email) = step else { return }
        guard let typed = SignIn.code(code) else { error = "The code is six digits."; return }
        guard let client else { return }
        attempt += 1; let mine = attempt
        busy = true; error = nil
        Task {
            defer { if mine == attempt { busy = false } }
            do {
                let answer = try await client.verify(email: email, code: typed)
                if mine == attempt { take(answer, email: email) }
            } catch { if mine == attempt { fail(error) } }
        }
    }

    func verifySecond() {
        guard !busy, case .second(let email, let kind, let challenge, _) = step else { return }
        guard let typed = SignIn.code(code) else { error = "The code is six digits."; return }
        guard let client else { return }
        attempt += 1; let mine = attempt
        busy = true; error = nil
        Task {
            defer { if mine == attempt { busy = false } }
            do {
                let answer = try await client.second(challenge: challenge, code: typed)
                guard mine == attempt else { return }
                // A wrong second code stays on the second step (the challenge is still good), never back to the email code.
                if case .refused(let message, false) = answer { error = message ?? "That code is not right."; return }
                take(answer, email: email)
                // After take: landing a new session resets it, and only this path sets it.
                if case .signedIn = answer { oneTap = SignIn.oneTapAllow(secondKind: kind, setUpNow: false) }
            } catch { if mine == attempt { fail(error) } }
        }
    }

    // MARK: - kosmos#7046: a required second step, set up here

    func startSetup() {
        guard !busy, case .setup(let token, _) = step, let client else { return }
        attempt += 1; let mine = attempt
        busy = true; error = nil
        Task {
            defer { if mine == attempt { busy = false } }
            do {
                let enrolled = try await client.enrol(token: token)
                guard mine == attempt else { return }
                switch enrolled {
                case .totp(let link, let secret): code = ""; step = .setupConfirm(token: token, otpauth: link, secret: secret)
                case .sms: error = "That did not work. Try again."   // not asked for: an authenticator was
                case .refused(let sentence):
                    // As confirm: a setup Kosmos+ says to start again (the token ran out) goes back to the email.
                    if SignIn.startsOver(sentence) { step = .email }
                    error = sentence
                }
            } catch { if mine == attempt { fail(error) } }
        }
    }

    // kosmos#8959: text messages as the second step, on the phone (it used to continue on the web sign-in page).
    func useTexts() {
        guard !busy, case .setup(let token, true) = step else { return }
        error = nil; step = .setupPhone(token: token)
    }

    /// Back from the number screen to the choice, where the authenticator app is offered.
    func useAuthenticator() {
        guard !busy, case .setupPhone(let token) = step else { return }
        error = nil; step = .setup(token: token, sms: true)
    }

    func sendText() {
        guard !busy, case .setupPhone(let token) = step, let client else { return }
        guard phone.contains(where: { $0.isASCII && $0.isNumber }) else { error = "Type your mobile number first."; return }
        let number = phone
        attempt += 1; let mine = attempt
        busy = true; error = nil
        Task {
            defer { if mine == attempt { busy = false } }
            do {
                let enrolled = try await client.enrol(token: token, phone: number)
                guard mine == attempt else { return }
                let next = SignIn.afterTextEnrol(enrolled, token: token)
                if let to = next.step { code = ""; step = to }
                error = next.error
            } catch {
                guard mine == attempt else { return }
                if case SignInClient.SignInError.timedOut = error { self.error = SignIn.textMayBeComing } else { fail(error) }
            }
        }
    }

    /// After a send that timed out (SignIn.textMayBeComing): the code screen for a text that came anyway. If Kosmos+ never
    /// staged it, confirm says to start again and the sign-in goes back to the email.
    func haveCode() {
        guard !busy, case .setupPhone(let token) = step else { return }
        code = ""; error = nil; step = .setupTextConfirm(token: token, sentTo: "your phone")
    }

    /// A new number: back to the number screen, the typed one kept to correct.
    func changeNumber() {
        guard !busy, case .setupTextConfirm(let token, _) = step else { return }
        code = ""; error = nil; step = .setupPhone(token: token)
    }

    func confirmSetup() {
        let token: String, texted: Bool
        switch step {
        case .setupConfirm(let t, _, _): token = t; texted = false
        case .setupTextConfirm(let t, _): token = t; texted = true
        default: return
        }
        guard !busy else { return }
        guard let typed = SignIn.code(code) else { error = "The code is six digits."; return }
        guard let client else { return }
        attempt += 1; let mine = attempt
        busy = true; error = nil
        Task {
            defer { if mine == attempt { busy = false } }
            do {
                let answer = try await client.confirmSetup(token: token, code: typed)
                guard mine == attempt else { return }
                // A wrong code stays here: the authenticator or the number is added already, only the code was wrong or late.
                if case .refused(let message, false) = answer {
                    // Kosmos+ says to start again (the setup expired): back to the email, with its sentence.
                    if SignIn.startsOver(message) { code = ""; step = .email }
                    error = message ?? SignIn.setupCodeRefused(texted: texted)
                    return
                }
                take(answer, email: email)
                // kosmos#9731: set up during this sign-in, so the computer still shows a code to match.
                if case .signedIn = answer { oneTap = SignIn.oneTapAllow(secondKind: texted ? "sms" : "totp", setUpNow: true) }
            } catch { if mine == attempt { fail(error) } }
        }
    }

    /// kosmos#7045: the company's own sign-in, in Apple's sheet. The grant it brings back is spent at verify in place of
    /// the code, for the email the provider vouched for, with this iPhone's own proof.
    func companySignIn() {
        guard !busy, let url = companyURL else { return }   // review 8: one request at a time
        attempt += 1
        companySignIn(url, mine: attempt)
    }

    private func companySignIn(_ url: URL, mine: Int) {
        guard let client else { return }
        busy = true; error = nil
        Task {
            defer { if mine == attempt { busy = false } }
            guard let back = await client.openCompanySignIn(url), mine == attempt else { return }   // closed: nothing changes
            switch SignIn.companyReturn(back, coordinator: KosmosConfig.coordinatorOrigin) {
            case .grant(let grant, let vouched)?:
                do {
                    email = vouched   // first, as passkeySignIn does: a later change would clear take()'s sentence
                    let answer = try await client.verify(email: vouched, code: grant)
                    guard mine == attempt else { return }
                    // kosmos#9727: a first company sign-in makes the account: its terms are agreed here, and the pass,
                    // not yet spent, goes again with them (companyTermsContinue).
                    if case .needsTerms(let version) = answer {
                        agreement = SignUp.Agreement()
                        if let version { _ = agreement.started(named: version) }
                        step = .companyTerms(email: vouched, grant: grant); return
                    }
                    take(answer, email: vouched)
                    // A refused grant is not a wrong code to retype: back to the email, with the sentence.
                    if case .code = step { step = .email }
                } catch { if mine == attempt { fail(error) } }
            case .refused(let sentence)?:
                step = .email; error = sentence
            case nil:
                step = .email; error = SignIn.companyWords["failed"]
            }
        }
    }

    /// kosmos#7050 slice C: the app went to the background (ContentView calls this): a passkey sheet still open is closed,
    /// so its press is answered (as not used) instead of leaving the screen busy.
    func appLeft() { client?.cancelPasskey() }

    /// kosmos#7050 slice C: back in front (ContentView calls this). On the email step, an availability answer that
    /// failed earlier (offline at launch, a server error) is asked again.
    func appReturned() {
        guard case .email = step else { return }
        Task { await checkPasskeys() }
        Task { await checkReviewDoor() }   // kosmos#7357: an answer missed before (offline, a 429) is asked again too
    }

    /// kosmos#7050 slice C: sign in with a passkey, in Apple's passkey sheet. The grant finish brings back is spent at
    /// verify in place of the code, for the account's own email, with this iPhone's proof (as a company sign-in's is),
    /// so the second step and the Allow follow exactly as for a code.
    func passkeySignIn() {
        guard let client, !busy else { return }
        attempt += 1; let mine = attempt
        busy = true; error = nil
        Task {
            defer { if mine == attempt { busy = false } }
            do {
                // A fresh challenge for every press: each is good for one sign-in only.
                let begun = try await client.passkeyOffer()
                guard case .offer(let offer) = begun else {
                    guard mine == attempt else { return }
                    // Switched off since the screen asked: the link goes, and the sentence says to use the code.
                    switch begun {
                    case .off: passkeys = false; error = SignIn.passkeyWords.off
                    case .unusable(let sentence): error = sentence ?? SignIn.passkeyWords.failed
                    default: break
                    }
                    return
                }
                guard mine == attempt else { return }
                let assertion: ASAuthorizationPlatformPublicKeyCredentialAssertion
                switch await client.passkeyAssert(offer) {
                case .assertion(let got): assertion = got
                case .cancelled: if mine == attempt { error = SignIn.passkeyWords.notUsed }; return
                case .failed: if mine == attempt { error = SignIn.passkeyWords.failed }; return
                }
                guard mine == attempt else { return }
                switch try await client.passkeyFinish(assertion) {
                case .grant(let grant, let account):
                    // Superseded while finish was out (Send code, a sign-out): the grant is not spent and the field is
                    // not touched.
                    guard mine == attempt else { return }
                    // The address first: changing it later clears the error line (the email field's onChange) and
                    // would wipe the sentence take() sets for a refused grant.
                    email = account
                    let answer = try await client.verify(email: account, code: grant)
                    guard mine == attempt else { return }
                    take(answer, email: account)
                    // A refused grant is not a wrong code to retype: back to the email, with the sentence.
                    if case .code = step { step = .email }
                case .refused(let sentence):
                    guard mine == attempt else { return }
                    step = .email; error = sentence
                }
            } catch { if mine == attempt { fail(error) } }
        }
    }

    func differentEmail() {
        // kosmos#8791/#8795: a fresh sign-in keeps its address; its way out is Not now (closing it), never the email step.
        guard !fixedEmail else { return }
        client?.cancelPasskey()   // a passkey sheet still open is closed, never left waiting
        attempt += 1; busy = false; watch?.cancel(); code = ""; password = ""; error = nil; step = .email
        drop()
    }

    // MARK: - New to Kosmos? (kosmos#9727, Josh 12-02 15:53: no account is made on the iPhone)

    /// From the sign-in screen to "New to Kosmos?", keeping what was typed.
    func startSignUp() {
        guard !fixedEmail, !busy else { return }
        client?.cancelPasskey()
        attempt += 1; busy = false; code = ""; error = nil; companyURL = nil; step = .newHere
    }

    /// Back to signing in, keeping the address typed.
    func backToSignIn() {
        attempt += 1; busy = false; code = ""; error = nil; step = .email; endWait(); sentAgain = false
    }

    /// Review 3: Kosmos+ asked to wait (a 429's retry_after_secs). Both send buttons stay off until it passes.
    @Published var waiting = false
    /// Review 4: which wait is current, so an older wait's end never lifts a newer one.
    private var waitGen = 0
    /// Review 4: a wait belongs to the address and the screen it was for; a new address, Back or a restart ends it.
    func endWait() { waitGen += 1; waiting = false }
    /// Review 3: Send again went (the screen is the same one, so without this nothing shows it worked).
    @Published var sentAgain = false

    /// Kosmos+ emails the setup steps to the address (kosmos#9732); the same answer for any address, and nothing made.
    /// From "New to Kosmos?", and Send again from the screen after it.
    func sendSteps() {
        guard !busy, let client else { return }
        switch step { case .newHere, .stepsSent: break; default: return }
        let typed = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard SignIn.looksLikeEmail(typed) else { error = "Type your full email address, like ada@example.com."; return }
        guard !waiting else { return }
        attempt += 1; let mine = attempt
        busy = true; error = nil; sentAgain = false
        Task {
            defer { if mine == attempt { busy = false } }
            let answer = await client.sendSetupSteps(email: typed)
            guard mine == attempt else { return }
            switch answer {
            case .sent:
                if case .stepsSent(let to) = step, to == typed { sentAgain = true }
                email = typed; step = .stepsSent(email: typed)
            case .refused(let sentence): error = sentence
            case .wait(let sentence, let seconds):
                error = sentence; waitGen += 1; let gen = waitGen; waiting = true
                Task { try? await Task.sleep(nanoseconds: UInt64(seconds) * 1_000_000_000); if gen == waitGen { waiting = false } }
            case .unreachable: error = SignUp.unreachable
            }
        }
    }

    private func drop() {
        guard let token = issued else { return }
        issued = nil; lastAbandoned = token; abandoned += 1
    }

    /// kosmos#9727: the terms agreed on the app's own screen, and the company's pass sent again with them.
    func companyTermsContinue() {
        guard !busy, case .companyTerms(let vouched, let grant) = step, let client else { return }
        guard agreement.agreed else { error = SignUp.mustAgree; return }
        attempt += 1; let mine = attempt
        busy = true; error = nil
        let terms = agreement.version
        Task {
            defer { if mine == attempt { busy = false } }
            do {
                let answer = try await client.verify(email: vouched, code: grant, terms: terms)
                guard mine == attempt else { return }
                // The pages moved since the box was ticked: unticked, asked again, the same pass still good.
                if case .needsTerms(let version) = answer { error = agreement.refused(named: version); return }
                take(answer, email: vouched)
                if case .code = step { step = .email }   // a refused pass is not a code to retype, as in companySignIn
            } catch { if mine == attempt { fail(error) } }
        }
    }

    /// kosmos#9727: the previous step (SignIn.back), the address kept.
    func goBack() {
        // Review 2: never while a request is out (the button is disabled then too; this holds for any other caller).
        guard !busy, let to = SignIn.back(from: step, fixedEmail: fixedEmail) else { return }
        switch to {
        case .email: if case .newHere = step { backToSignIn() } else { differentEmail() }
        case .newHere: attempt += 1; busy = false; error = nil; endWait(); sentAgain = false; step = .newHere
        case .setup(let token): client?.cancelPasskey(); attempt += 1; busy = false; code = ""; error = nil; step = .setup(token: token, sms: setupSms)
        case .setupPhone(let token): attempt += 1; busy = false; code = ""; error = nil; step = .setupPhone(token: token)
        }
    }
    /// Whether the setup choice offered texts, kept so Back from a setup screen shows the same choice.
    private var setupSms = false

    /// Signed out later in the launch: the native sign-in starts over from the email (review round 5).
    func restart() {
        // The address goes too: the next sign-in here may be another person's (the web page clears it the same way).
        attempt += 1; busy = false; watch?.cancel(); email = ""; code = ""; error = nil; issued = nil; step = .email
        agreement = SignUp.Agreement(); companyURL = nil   // nothing of a sign-up carries into the next person's
        setupSms = false; oneTap = false
        passkeysAsked = false; passkeys = false; passkeysGen += 1   // asked again when the email step shows: it may have changed
        reviewAsked = false; reviewDoor = false; password = ""
        endWait(); sentAgain = false
        newPhone = NewPhone.shows(issued: nil)   // kosmos#11662: gone once a sign-in has answered it
        client?.cancelPasskey()
    }

    /// kosmos#9670: set while the board asks each computer in turn (ContentView), so an Allow on the first does not end
    /// this screen before the others are asked.
    var askingEach = false

    /// Signed in already; the app opens without waiting for the Allow (its tabs say so until the Mac answers).
    func continueToApp() { attempt += 1; watch?.cancel(); step = .done }

    /// kosmos#9111: the Mac's gate has said no for longer than an old no lasts (BoardClient.Phase.realNoSeconds).
    func macSaidNo() {
        switch step { case .allow(_, true), .denied(asking: true): break; default: return }
        attempt += 1; watch?.cancel(); step = .denied(asking: false)
    }

    /// kosmos#9111: the code the Mac's gate answered while this screen knocked there, which is the one the Mac shows.
    func showGateCode(_ code: String, mac: String) {
        guard case .allow(_, true) = step else { return }
        gateMac = mac
        step = .allow(matchCode: code, hasComputer: true)
    }

    /// A call that did not get an answer. A device key this iPhone cannot keep is not a network problem and would fail
    /// the same way every time, so that is said on the email step (kosmos#9727: no web page).
    private func fail(_ error: Error) {
        if let refusal = error as? SignInRefusal { self.error = refusal.message; return }
        if case SignInClient.SignInError.keyNotKept = error { step = .email; self.error = SignIn.keyNotKept; return }
        self.error = Self.unreachable
    }

    private func take(_ answer: SignIn.Answer, email: String) {
        let (next, session, message) = SignIn.next(after: answer, email: email)
        if case .refused(_, true) = answer { client?.forgetDeviceKey() }   // a new key, allowed once, next time
        land(next, session: session, error: message)
    }

    /// Where an answer leads, and the session it issued (kosmos#9615: shared by sign-in and sign-up).
    private func land(_ next: SignIn.Step, session: SignIn.Session?, error message: String?) {
        // The typed code stays when the step does (a wrong code is fixed in place); clearing it would also clear the
        // error just set, since a keystroke clears it.
        if next != step { code = "" }
        if case .setup(_, let sms) = next { setupSms = sms }   // kosmos#9727: for Back from the setup screens
        step = next
        error = message
        if let session {
            gateMac = nil   // a new sign-in: no Mac has answered it yet
            oneTap = false
            issued = session.token
            // Denied at sign-in is not final: Kosmos+ has turned it back into a fresh Allow on the Mac (signin.rs
            // issue_session_proven_at), so it is watched as the web page watches it (review round 2).
            switch next { case .allow, .denied: watchAllow(session.token); default: break }
        }
    }

    /// The Allow, asked every few seconds while this screen shows it, as the web sign-in page does.
    private func watchAllow(_ token: String) {
        watch?.cancel()
        let mine = attempt
        watch = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: UInt64(SignIn.allowPollSeconds * 1_000_000_000))
                guard let self, !Task.isCancelled, let client = self.client else { return }
                let read = await client.allowRead(token: token)
                // Re-checked after the wait: a way back pressed while the answer was coming wins (review round 1).
                guard !Task.isCancelled, mine == self.attempt else { return }
                switch read {
                // kosmos#9670: one computer's Allow makes the account's answer acked, but while the list asks the others
                // the screen stays (it ends on the list's own Done or Continue).
                case .status(.acked, _, _): if self.askingEach { continue }; self.step = .done; return
                // Denied at sign-in and still denied: the Mac said no again. Asked again from waiting: it said no now.
                // kosmos#9670: while the list asks each computer, one computer's no is that row's "Said no" and the next
                // is asked (BoardClient.runAllowList), so it does not end the screen either.
                case .status(.denied, _, _): if self.askingEach { continue }; self.step = .denied(asking: false); return
                case .status(.pending, let code, true):
                    // A computer connected meanwhile: show its code now (only ever from "no computer" to one; review
                    // round 3).
                    if case .allow(_, false) = self.step { self.step = .allow(matchCode: code, hasComputer: true) }
                    continue
                case .ended:
                    // An ended session is dropped like one backed out of (review round 7): signed out here, and
                    // forgotten by the web page, which would otherwise hand the dead one back.
                    self.drop()
                    self.step = .email
                    self.error = "This sign-in ended before your computer answered. Sign in again."
                    return
                case .status(.pending, _, false), .unknown: continue
                }
            }
        }
    }

    static let unreachable = "Could not reach Kosmos+. Check your connection and try again."

    #if DEBUG
    private func show(sample: String) {
        passkeysAsked = true; reviewAsked = true   // a sample screen never asks the live coordinator
        newPhone = false   // kosmos#11662: only the newphone sample shows the note, whatever this phone's own state
        email = "ada@example.com"
        switch sample {
        case "code": step = .code(email: email)
        case "second": step = .second(email: email, kind: "totp", challenge: "c", sentTo: nil)
        case "sms": step = .second(email: email, kind: "sms", challenge: "c", sentTo: "\u{2022}\u{2022}\u{2022} 0123")
        case "allow": step = .allow(matchCode: "K7Q2", hasComputer: true)
        case "onetap": oneTap = true; step = .allow(matchCode: "K7-3M", hasComputer: true)   // kosmos#9731
        // kosmos#9670: the list of computers (ContentView gives the sample rows).
        case "allowlist": step = .allow(matchCode: "QR-RX", hasComputer: true)
        case "nomac": step = .allow(matchCode: nil, hasComputer: false)
        case "denied": step = .denied(asking: true)
        case "deniedlist": step = .denied(asking: true)   // kosmos#9670: the asked-again step shows the list too
        // kosmos#9727: a first company sign-in's terms, and the company page this iPhone could not open.
        case "companyterms": step = .companyTerms(email: email, grant: "g")
        case "companycannot": error = SignIn.companyCannotOpen
        // kosmos#7357: the email step with the review door open, and the password step itself.
        case "review": reviewDoor = true
        case "password": reviewDoor = true; step = .password
        case "newphone": newPhone = true   // kosmos#11662
        // kosmos#7050 slice C: the email step with passkey sign-in offered, and a passkey that was not used.
        case "passkey": passkeys = true
        case "passkeyerror": passkeys = true; error = SignIn.passkeyWords.notUsed
        case "error": step = .code(email: email); code = "48291"; error = "That code is not right or has expired."
        // kosmos#7046: setting up a required second step.
        case "setup": step = .setup(token: "t", sms: true)
        case "setupphone": step = .setupPhone(token: "t"); phone = "+1 214 555 0123"
        case "setuptext": step = .setupTextConfirm(token: "t", sentTo: "\u{2022}\u{2022}\u{2022} 0123")
        case "setuptexterror": step = .setupPhone(token: "t"); phone = "214 555"; error = "The number needs the country code, like +12145551234."
        case "setupconfirm": step = .setupConfirm(token: "t", otpauth: "otpauth://totp/Kosmos:ada%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Kosmos", secret: "JBSWY3DPEHPK3PXP")
        // kosmos#7045: the code step with the company's own sign-in offered beside it, and a company refusal.
        case "company": step = .code(email: email); companyURL = URL(string: "https://login.kosmosplus.com/v1/sso/begin?email=x")
        case "companyerror": step = .email; error = SignIn.companyWords["not_provisioned"]
        // kosmos#9727: New to Kosmos?, the address it went to, and Kosmos+ asking to wait.
        case "newhere": step = .newHere
        case "stepssent": step = .stepsSent(email: email)
        case "stepswait": step = .newHere; error = "We just sent the steps. Try again in a minute."
        case "companytermsmoved": step = .companyTerms(email: email, grant: "g"); error = SignUp.termsMoved
        default: step = .email
        }
    }
    #endif
}

struct SignInView: View {
    @ObservedObject var model: SignInModel
    /// kosmos#8791/#8795: a fresh sign-in (model.fixedEmail) closes with Not now; the session held now was never ended.
    var notNow: (() -> Void)? = nil
    /// kosmos#9670: the account's computers, asked one by one (BoardClient.askEachComputer); nil until the list is read.
    var allowList: AllowList? = nil
    @FocusState private var focused: Bool
    @State private var spaceSize: CGSize = .zero   // the last space above the pad, to tell the pad opening from closing
    @Environment(\.verticalSizeClass) private var verticalSizeClass   // kosmos#10946: changes when the iPhone turns
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.openURL) private var openURL

    var body: some View {
        // Josh 2026-11-06 18:18: "on the iphone i want all the signin stuff to be vertically centered". The column is at
        // least as tall as the space it has and centred in it, so a short step sits in the middle and a long one still
        // scrolls. The space shrinks to above the keyboard when it opens, so the column re-centres there and the box it
        // is typing into stays in sight (ScrollView also scrolls a focused field into view).
        GeometryReader { space in
          ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    content
                    // Review 1: on EVERY step of a fresh sign-in (a cover cannot be swiped away, and a Mac's no or a
                    // second step to set up would otherwise leave no way out). After a session was issued it stays in use.
                    notNowLink
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 36)   // equal above and below, so a short step sits at the true centre (review 5)
                .frame(maxWidth: 480, alignment: .leading)
                .frame(maxWidth: .infinity)
                .frame(minHeight: space.size.height, alignment: .center)
            }
            .scrollDismissesKeyboard(.interactively)
            // kosmos#10937 (Mona m14532): at a large text size the column is taller than the space above the number pad;
            // when the code field takes focus, Sign in and Send again are scrolled into view above it. Once the pad is up:
            // the space shrinks as it opens, so a scroll made at the moment of focus would aim at the old height.
            // Review 1: on the step opening as well as on focus, since focus can stay true from the email field to the code
            // field in one update, and then onChange(of: focused) never fires.
            .onChange(of: focused) { now in if now { showCodeRow(proxy) } }
            .onChange(of: model.step) { _ in showCodeRow(proxy) }
            // Review 5: the space above the pad shrinks when the pad opens, so this one follows the pad itself, however
            // slowly it opens; the timed ones above cover a pad that was already open. Review 6: only when it SHRANK, so
            // a person dismissing the pad (or scrolling up to read the card after) is not pulled back to the row.
            // Review 7: a turn to landscape shrinks the height too; the width changes with it, so that is not the pad.
            .onChange(of: space.size) { now in
                let shrank = spaceSize.height > 0 && now.height < spaceSize.height && now.width == spaceSize.width
                spaceSize = now
                if shrank { showCodeRow(proxy, after: 0.1) }
            }
            .onAppear { spaceSize = space.size }
            // kosmos#10946: a turn with the code field focused brings the row back into view on the new layout (the size
            // change above is not read as the pad, so nothing else is sure to). Taken out once (CI's 17e on iOS 26.5, ios
            // run 49064725285) it changed nothing there; it stays for iPhones and versions no run has tried without it.
            .onChange(of: verticalSizeClass) { _ in if focused { showCodeRow(proxy) } }
            // Review 2: a failed verify or Send again puts an error line above the row and grows the column, with focus
            // and the step unchanged; bring the row back into view then too.
            .onChange(of: model.error) { now in if now != nil { showCodeRow(proxy) } }
          }
        }
        // kosmos#9727: Back to the step before, never Close. Review 2: pinned at the top left like a navigation bar's,
        // not inside the centred column, where it moved with each step's height. Review 3: an inset, not an overlay, so
        // the space under it is its own and a tall step's title never scrolls beneath it.
        // Review 5: on the ground colour, so text scrolled up stops at it rather than sliding under a tappable Back.
        .safeAreaInset(edge: .top, spacing: 0) {
            if SignIn.back(from: model.step, fixedEmail: model.fixedEmail) != nil {
                HStack { backButton; Spacer() }.padding(.leading, 12).background(Palette.ground)
            }
        }
        // kosmos#8246: the iPhone's error pattern on each sign-in failure SignInModel counts.
        .onChange(of: model.failures) { _ in Haptics.failed() }
        // Josh 2026-11-06 18:18: the desktop first run's floating dots behind it (FloatingDots.swift).
        .background(ZStack { Palette.ground; FloatingDots() }.ignoresSafeArea())
    }

    private static let codeRowID = "signin-code-row"
    private static let pairRadius: CGFloat = 12
    /// After the pad has opened (about 0.25 s; twice that, to be past it): a scroll made as it starts aims at the old height.
    /// If it lands early, the row may sit under the pad until the person scrolls; nothing else is lost. The step is read
    /// again when the timer fires, so a step left in that half second is not scrolled. Several triggers can queue more
    /// than one scroll for one opening (the step, then focus); all aim at the same place, so the later ones do nothing
    /// visible.
    /// A person who starts scrolling within that half second can be moved back to the row once. Later, a trigger
    /// in body (an error line, a turn of the iPhone) moves them back to the row again.
    /// kosmos#10946: in landscape too. Review 7 skipped it there, reasoning that the row at the bottom edge would push the
    /// code boxes off the top. Measured on an iPhone 17e simulator (iOS 27.0) at the default text size, it does not: the
    /// boxes stay below the Back bar, and the skip left Send again and Sign in under the pad, with no return key on the
    /// number pad and no submit at six digits, so Sign in is the only way on. Not measured: on its side, a company's
    /// sign-in link or an error line between the boxes and the row, or a smaller iPhone or larger size, can move the boxes
    /// partly or wholly under the Back bar; they keep focus, so typing still lands, and Sign in stays reachable.
    private func showCodeRow(_ proxy: ScrollViewProxy, after delay: Double = 0.5) {
        guard case .code = model.step, !model.fixedEmail else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            guard case .code = model.step, !model.fixedEmail else { return }
            withAnimation(reduceMotion ? nil : .default) { proxy.scrollTo(Self.codeRowID, anchor: .bottom) }
        }
    }

    @ViewBuilder private var content: some View {
        switch model.step {
        case .email where model.fixedEmail:
            // kosmos#8791/#8795 (Mona Lisa's words and buttons, 11-19): no address field, nothing sent until Send code.
            title("Sign in again")
            line(SignIn.Fresh.offer(email: model.email))
            errorLine
            primary("Send code", action: model.sendCode)
        case .email:
            title("Sign in to Kosmos+").task { async let passkeys: Void = model.checkPasskeys(); await model.checkReviewDoor(); await passkeys }
            if model.newPhone { line(NewPhone.words).accessibilityIdentifier("signin-new-phone") }   // kosmos#11662
            line("Use the email address of your Kosmos+ account. We will send you a six-digit code.")
            TextField("Email address", text: $model.email)
                .textContentType(.username).keyboardType(.emailAddress)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .submitLabel(.send).onSubmit(model.sendCode)
                .focused($focused).field()
                .onChange(of: model.email) { _ in model.error = nil }
            errorLine
            primary("Send code", action: model.sendCode)
            // kosmos#9727 (Josh 12-02): two buttons in one row, no blue text links. Left, outlined: App Review's password
            // while its window is open (kosmos#7357), or a passkey Kosmos+ offers (kosmos#7050); right, New to Kosmos+?. A
            // company that signs its people in with its own page needs no button: Send code opens it (Apple's sheet).
            HStack(spacing: 12) {
                if let other = SignIn.otherWay(passkeys: model.passkeys, reviewDoor: model.reviewDoor) {
                    pill(other, fill: true, action: model.reviewDoor ? model.usePassword : model.passkeySignIn).disabled(model.busy)
                } else {
                    // Review 4: an empty left half, so New to Kosmos+? stays on the right (Josh's layout) and does not
                    // jump when a passkey or the review door is found a moment later.
                    Color.clear.frame(maxWidth: .infinity, maxHeight: 1).accessibilityHidden(true)
                }
                pill(SignIn.newHere, filled: true, fill: true, action: model.startSignUp).disabled(model.busy)
            }
            // The row as tall as its taller pill, and no taller: both fill it (a wrapped label beside a one-line one).
            .fixedSize(horizontal: false, vertical: true)
        case .code(let email) where !model.fixedEmail:
            // kosmos#10937 (Josh 12-12): the rule is in the card above the boxes, so it shows with the number pad up (the
            // old footnote sat under it). New to Kosmos+? is in the card too, under the spam line (Splinter 12-12 17:12:
            // it is the way forward for exactly the person this screen fails). Send again beside Sign in. On an iPhone SE
            // the column is a little taller than the space above the pad, so the scroll below brings the row into view.
            title("Check your email")
            codeSentCard(email)
            codeField(submit: model.verify)
            errorLine
            // "Send again", as the steps-sent screen says it: "Send the code again" wrapped to two lines at half width
            // (Mona m14532; the longer words were ours, from #7042, not Josh's). VoiceOver reads Sign in first, straight
            // after the code (and any error line and company link); the eye reads the row as the email step's, outlined left, filled right. One shape for the
            // pair (Splinter 17:12): Send again is outlined in Sign in's rounded rectangle, not a capsule.
            // Review 6: the company link above the row, so it stays in view when the row is scrolled to just above the pad.
            if model.companyURL != nil { pill("Sign in with your company's account instead", rounded: true, action: model.companySignIn).disabled(model.busy) }
            HStack(spacing: 12) {
                pill(SignUp.sendAgain, fill: true, rounded: true, action: model.sendCode).disabled(model.busy)
                primary("Sign in", fill: true, action: model.verify).accessibilitySortPriority(1)
                    .buttonBorderShape(.roundedRectangle(radius: Self.pairRadius))
            }
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .contain)
            // kosmos#10946/#10986: real space under the row, inside the view the scroll aims at, so a scroll to it leaves
            // the row clear of the pad. CI's iPhone (17e, iOS 26.5, ios run 49064725285) put the row's bottom 4 pt under
            // the pad on its side, with or without the turn trigger. Two earlier tries (padding taken back outside the
            // id, and an overlaid mark) added no layout space, and the mark's frame read flush with the row.
            .padding(.bottom, 12)
            .id(Self.codeRowID)
        case .code(let email):
            // A fresh sign-in (fixedEmail): the signed-in account's own address, so no card and no New to Kosmos+?.
            title("Check your email")
            VStack(alignment: .leading, spacing: 2) {
                line("We sent a six-digit code to")
                // On its own line, whole when it fits; past that it breaks only after the @ or a dot (Mona Lisa).
                Text(SignIn.wrappable(email: email) + ".").font(.body.weight(.semibold)).foregroundColor(Palette.primary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            codeField(submit: model.verify)
            errorLine
            primary("Sign in", action: model.verify)
            // Review 1: no company link on a fresh sign-in: a company sign-in can come back as whoever signs in there.
            link("Send the code again", action: model.sendCode).disabled(model.busy)
        case .password:
            title("Sign in with a password")
            line("For the App Review account. Everyone else signs in with a code sent by email.")
            TextField("Email address", text: $model.email)
                .textContentType(.username).keyboardType(.emailAddress)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .field()
                .onChange(of: model.email) { _ in model.error = nil }
            SecureField("Password", text: $model.password)
                .textContentType(.password).submitLabel(.go).onSubmit(model.passwordSignIn)
                .focused($focused).field()
                .onChange(of: model.password) { _ in model.error = nil }
            errorLine
            primary("Sign in", action: model.passwordSignIn)
        case .second(_, let kind, _, let sentTo):
            title("One more step")
            line(SignIn.secondWords(kind: kind, sentTo: sentTo))
            codeField(submit: model.verifySecond)
            errorLine
            primary("Sign in", action: model.verifySecond)
        case .allow(let matchCode, true) where !(allowList?.rows.isEmpty ?? true):
            // kosmos#9670 (Josh 12-01 20:06): every computer, asked one by one, a check mark as each allows. Kept as is
            // under kosmos#9731's one tap (its plan): the list's words do not change.
            allowListSteps(allowList!, code: allowList!.code ?? matchCode)
        case .allow(let matchCode, let hasComputer):
            title(hasComputer ? "Allow this iPhone on your computer" : SignUp.setupTitle)
            if hasComputer {
                // The one thing to match comes first, at every text size (Mona Lisa's review).
                if model.oneTap {
                    // kosmos#9731: the computer shows one tap and no code, so there is nothing to match here. The code
                    // stays, small, for a computer that still shows one.
                    line(SignIn.allowOneTap)
                    if let mac = model.gateMac { Text("On \(mac)").font(.footnote).foregroundColor(Palette.secondary) }
                    if let matchCode {
                        Text(SignIn.allowCodeAside(matchCode)).font(.footnote).foregroundColor(Palette.secondary)
                            .accessibilityLabel(SignIn.allowCodeAside(matchCode.map { String($0) }.joined(separator: " ")))
                    }
                } else {
                    if let matchCode {
                        Text(matchCode).font(.system(.largeTitle, design: .monospaced).weight(.semibold))
                            .foregroundColor(Palette.primary).accessibilityLabel("Code \(matchCode.map { String($0) }.joined(separator: " "))")
                    }
                    // kosmos#9111: once the computer's own gate answered, the code is that computer's, so it is named.
                    if let mac = model.gateMac { Text("On \(mac)").font(.footnote).foregroundColor(Palette.secondary) }
                    line("Your computer is asking whether to let this iPhone in. Allow it there if it shows this code.")
                }
                HStack(spacing: 8) { SweepDots(scales: false); Text("Waiting for your computer").font(.footnote).foregroundColor(Palette.secondary) }
            } else {
                // kosmos#9615 (b) slice 2: no computer yet (a new account always). What it is, the link to send there,
                // and it moves on to the Allow code by itself (watchAllow). Nothing sells here.
                line(SignUp.setupWhat(email: model.email))
                ShareLink(item: SignUp.installURL, subject: Text("Kosmos"), message: Text(SignUp.sendLinkMessage)) {
                    // As primary(): the app's tint is ink, so the label takes the card colour to stay readable.
                    Text(SignUp.sendLink).foregroundColor(Palette.card).frame(maxWidth: .infinity).padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent).accessibilityIdentifier("signin-send-link")
                HStack(spacing: 8) { SweepDots(scales: false); Text(SignUp.setupWaiting).font(.footnote).foregroundColor(Palette.secondary) }
            }
            link("Continue to the app", action: model.continueToApp)
        case .denied(asking: true) where !(allowList?.rows.isEmpty ?? true):
            // kosmos#9670: a sign-in refused before is asked again, and every computer is asked again with it: the same
            // list, where a computer that says no again is marked so on its own row.
            allowListSteps(allowList!, code: allowList!.code)
        case .denied(let asking):
            title("Your computer said no")
            if asking {
                line("Your computer did not let this iPhone in before. It is asking again now: if that was a mistake, allow it there, and this screen moves on.")
                HStack(spacing: 8) { SweepDots(scales: false); Text("Waiting for your computer").font(.footnote).foregroundColor(Palette.secondary) }
            } else {
                line("Your computer did not let this iPhone in. If that was a mistake, sign in again and it will ask again.")
            }
        case .companyTerms:
            // kosmos#9727: a first company sign-in makes the account, so it is asked here, never on the web page.
            title(SignIn.companyTermsTitle)
            line(SignIn.companyTermsIntro)
            termsRow
            errorLine
            primary(SignUp.continueWord, action: model.companyTermsContinue)
        case .setup(_, let sms):
            title("Set up a second step")
            line(SignIn.setupWords)
            errorLine
            primary("Set up an authenticator app", action: model.startSetup)
            VStack(spacing: 8) {   // kosmos#9727: outlined pills need a gap
                if sms { link("Use text messages instead", action: model.useTexts) }
            }
        case .setupConfirm(_, let otpauth, let secret):
            title("Add your key")   // one short word per line at the largest sizes, no hyphen inside one
            line("Add Kosmos to your authenticator app with the button, or type this key into the app yourself. Then type the six-digit code it shows.")
            if let url = URL(string: otpauth) {
                Button { openURL(url) } label: { Text("Add to my authenticator app").frame(maxWidth: .infinity).padding(.vertical, 6) }
                    .buttonStyle(.bordered)
            }
            HStack(alignment: .firstTextBaseline) {
                Text(SignIn.grouped(secret: secret)).font(.system(.body, design: .monospaced)).foregroundColor(Palette.primary)
                    .textSelection(.enabled).accessibilityLabel("Key: \(secret.map { String($0) }.joined(separator: " "))")
                Spacer()
                // The key is the second step itself: kept on this iPhone only (no Universal Clipboard) and for two
                // minutes (review of #7046).
                Button {
                    UIPasteboard.general.setItems([[UTType.plainText.identifier: secret]],
                                                  options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(120)])
                } label: {
                    // kosmos#9727 review 6: a small outlined pill, not blue text (no blue links in sign-in, Josh 12-02).
                    Text("Copy").font(.subheadline.weight(.semibold)).foregroundColor(Palette.primary)
                        .padding(.horizontal, 14).frame(minHeight: 44)
                        .overlay(Capsule().stroke(Palette.tertiary, lineWidth: 1).padding(.vertical, 6))
                        .contentShape(Rectangle())
                }.buttonStyle(.plain)
            }
            codeField(submit: model.confirmSetup)
            errorLine
            primary("Confirm", action: model.confirmSetup)
        case .setupPhone:
            // kosmos#8959: text messages as the second step, set up here rather than on the web sign-in page.
            title("Your mobile number")
            line(SignIn.phoneWords)
            TextField("Mobile number", text: $model.phone)
                .textContentType(.telephoneNumber).keyboardType(.phonePad)
                .focused($focused).field()   // the phone pad has no return key: "Text me a code" sends
                .disabled(model.busy)   // the number shown is the number being texted
                .onChange(of: model.phone) { _ in model.error = nil }
                .accessibilityIdentifier("signin-phone")
            errorLine
            primary("Text me a code", action: model.sendText)
            VStack(spacing: 8) {   // kosmos#9727: outlined pills need a gap
                if model.error == SignIn.textMayBeComing { link("I got a code", action: model.haveCode).disabled(model.busy) }
            }
        case .setupTextConfirm(_, let sentTo):
            title("Type the code")
            line(SignIn.secondWords(kind: "sms", sentTo: sentTo))
            codeField(submit: model.confirmSetup)
            errorLine
            primary("Confirm", action: model.confirmSetup)
            VStack(spacing: 8) {   // kosmos#9727: outlined pills need a gap
                link("Use a different number", action: model.changeNumber)
            }
        case .done:
            HStack(spacing: 8) { SweepDots(scales: false); Text("Signed in").font(.footnote).foregroundColor(Palette.secondary) }
        // kosmos#9727 (Josh 12-02 15:53): no account is made here. Set Kosmos up on a computer first; Kosmos+ emails the
        // steps. The same screens for any address.
        case .newHere:
            title(SignUp.newTitle)
            line(SignUp.newIntro)
            TextField("Email address", text: $model.email)
                .textContentType(.username).keyboardType(.emailAddress)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .submitLabel(.send).onSubmit(model.sendSteps)
                .focused($focused).field()
                .onChange(of: model.email) { _ in model.error = nil; model.endWait() }
            errorLine
            primary(SignUp.sendSteps, action: model.sendSteps).disabled(model.busy || model.waiting)
        case .stepsSent(let email):
            title(SignUp.sentTitle)
            VStack(alignment: .leading, spacing: 2) {
                line(SignUp.sentLead)
                Text(SignIn.wrappable(email: email) + ".").font(.body.weight(.semibold)).foregroundColor(Palette.primary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            line(SignUp.sentAfter)
            errorLine
            if model.sentAgain {
                footnote(SignUp.sentAgain)
                    // Review 6: the screen does not change on a resend, so VoiceOver is told.
                    .onAppear { UIAccessibility.post(notification: .announcement, argument: SignUp.sentAgain) }
            }
            primary(SignUp.haveAccount, action: model.backToSignIn).disabled(model.busy)
            link(SignUp.sendAgain, action: model.sendSteps).disabled(model.busy || model.waiting)
            footnote(SignUp.noEmail)
        }
    }

    /// kosmos#9615 (b): the terms box, a 44pt target, and the sentence with its two pages as links.
    private var termsRow: some View {
        HStack(alignment: .top, spacing: 10) {
            Button { model.agreement.agreed.toggle(); model.error = nil } label: {
                Image(systemName: model.agreement.agreed ? "checkmark.square.fill" : "square")
                    .font(.title3).foregroundColor(model.agreement.agreed ? Palette.primary : Palette.secondary)
                    .frame(width: 44, height: 44, alignment: .topLeading)
            }
            .buttonStyle(.plain)
            .disabled(model.busy)   // a request already out carries what the box said when it left
            .accessibilityLabel("Agree to the terms")   // the sentence beside it reads the pages
            .accessibilityAddTraits(model.agreement.agreed ? [.isSelected] : [])
            // Literal links: Markdown is parsed only in a literal (an interpolated URL is not); signup logic tests pin both
            // against SignUp.termsURL and SignUp.privacyURL.
            Text("I agree to the [Terms of Service](https://installkosmos.com/terms) and [Privacy Policy](https://installkosmos.com/privacy).")
                // Review 7: the two links in ink (the sentence is grey), not blue (Josh 12-02: no blue links in sign-in). They
                // open the pages in Safari; the terms must be readable before they are agreed to.
                .font(.subheadline).foregroundColor(Palette.secondary).tint(Palette.primary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 10)
        }
    }

    /// kosmos#8791/#8795: only on a fresh sign-in (one with a way out that ends nothing), never once it is done.
    @ViewBuilder private var notNowLink: some View {
        if model.fixedEmail, model.step != .done, let notNow { link("Not now", action: notNow).disabled(model.busy) }
    }

    // kosmos#9670: the shared look (card comment 7332824265): the phone icon, one code for every computer in the code
    // chip's style, a row per computer, Kosmos+ blue for the spinner and the check marks.
    @ViewBuilder private func allowListSteps(_ list: AllowList, code: String?) -> some View {
        Image(systemName: "iphone").font(.system(size: 34, weight: .light)).foregroundColor(Palette.primary).accessibilityHidden(true)
        title(Board.allowTitle)
        if let code {
            Text(code).font(.system(.largeTitle, design: .monospaced).weight(.bold)).kerning(4.5)
                .foregroundColor(Palette.primary)
                .accessibilityLabel("Code \(code.map { String($0) }.joined(separator: " "))")
                .accessibilityIdentifier("allow-code")
        }
        line(Board.allowLine)
        VStack(spacing: 0) {
            ForEach(list.rows, id: \.address) { row in
                allowRow(row, skip: { list.skip(row.address) })
                if row.address != list.rows.last?.address { Divider().background(Palette.separator) }
            }
        }
        .padding(.horizontal, 14).background(Palette.card).clipShape(RoundedRectangle(cornerRadius: 12))
        if Board.allowDone(list.rows) && Board.allowOpens(list.rows, remembered: nil) == nil { line(Board.allowNoneLine) }
        if Board.allowDone(list.rows) && Board.allowOpens(list.rows, remembered: nil) == nil {
            primary("Ask again", action: list.again)
            link("Continue to the app", action: list.finish)
        } else if list.rows.contains(where: { $0.state == .allowed }) || Board.allowDone(list.rows) {
            primary(Board.allowDone(list.rows) ? "Done" : "Continue", action: list.finish)
        } else {
            link("Continue to the app", action: list.finish)
        }
    }

    private func allowRow(_ row: Board.AllowRow, skip: @escaping () -> Void) -> some View {
        HStack(alignment: .center, spacing: 12) {
          HStack(alignment: .center, spacing: 12) {
            Group {
                switch row.state {
                case .asking: SweepDots(colour: Palette.plusBlue, label: Board.allowWord(.asking), scales: false)
                case .allowed: Image(systemName: "checkmark.circle.fill").foregroundColor(Palette.plusBlue)
                case .saidNo: Image(systemName: "xmark.circle").foregroundColor(Palette.secondary)
                default: Image(systemName: "laptopcomputer").foregroundColor(Palette.secondary)
                }
            }
            .font(.title3).frame(width: 32).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(row.name).font(.body.weight(.semibold)).foregroundColor(Palette.primary)
                Text(row.state == .asking ? Board.allowAskingLine(row.name) : Board.allowWord(row.state))
                    .font(.footnote).foregroundColor(Palette.secondary)
            }
          }
          // The icon and the words are one element; Skip stays its own button for VoiceOver.
          .accessibilityElement(children: .combine)
          .accessibilityLabel("\(row.name), \(row.state == .asking ? Board.allowAskingLine(row.name) : Board.allowWord(row.state))")
          .accessibilityIdentifier("allow-row-\(row.name)")
            Spacer(minLength: 0)
            if row.state == .asking {
                // The 44 pt frame goes inside the label: outside it, the target stayed the word's 18 pt (AllowListUITests).
                Button(action: skip) {
                    Text("Skip").font(.subheadline).foregroundColor(Palette.link)
                        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityLabel("Skip \(row.name)").accessibilityIdentifier("allow-skip")
            }
        }
        .frame(minHeight: 56)
    }

    private func title(_ text: String) -> some View {
        Text(text).font(.largeTitle.weight(.bold)).foregroundColor(Palette.primary).accessibilityAddTraits(.isHeader)
    }
    private func line(_ text: String) -> some View {
        Text(text).font(.body).foregroundColor(Palette.secondary).fixedSize(horizontal: false, vertical: true)
    }
    /// kosmos#10937: a native card (Palette.card, radius 12, no outline, as the allow list's), Mona's look review m14528.
    private func codeSentCard(_ email: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "envelope").font(.body).foregroundColor(Palette.primary).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 6) {
                (Text(SignIn.codeSentLead).foregroundColor(Palette.secondary)
                    + Text(SignIn.wrappable(email: email)).fontWeight(.semibold).foregroundColor(Palette.primary)
                    + Text(SignIn.codeSentIfAccount).foregroundColor(Palette.secondary))
                    .font(.body).fixedSize(horizontal: false, vertical: true)
                Text(SignIn.noCodeCheck).font(.subheadline).foregroundColor(Palette.secondary).fixedSize(horizontal: false, vertical: true)
                // Outlined, not filled: a filled pill vanishes on the card (Mona m14528).
                pill(SignIn.newHere, rounded: true, action: model.startSignUp).disabled(model.busy).padding(.top, 2)   // 8 from the check line, as the mockup Mona reviewed
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .background(RoundedRectangle(cornerRadius: 12).fill(Palette.card))
    }
    private func footnote(_ text: String) -> some View {
        Text(text).font(.footnote).foregroundColor(Palette.tertiary).fixedSize(horizontal: false, vertical: true)
    }
    /// kosmos#9727 (Josh 12-02 15:28): six large boxes. Under them is ONE field, the code's oneTimeCode field, drawn
    /// invisible over the boxes: iOS's code from Mail or Messages, and a paste, fill all six at once, a backspace walks
    /// back, and VoiceOver reads one field, "Six-digit code". What is typed keeps only its first six digits
    /// (SignIn.typedCode), so "123 456" pasted from an email lands as six digits.
    private func codeField(submit: @escaping () -> Void) -> some View {
        let digits = Array(model.code)
        return HStack(spacing: 8) {
            ForEach(0..<6, id: \.self) { i in
                let here = focused && i == min(digits.count, 5)
                Text(i < digits.count ? String(digits[i]) : " ")
                    .font(.system(.title, design: .monospaced).weight(.semibold)).foregroundColor(Palette.primary)
                    .frame(maxWidth: .infinity, minHeight: 58)
                    .background(RoundedRectangle(cornerRadius: 10).fill(Palette.card))
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(here ? Palette.primary : Palette.tertiary, lineWidth: here ? 2 : 1))
            }
        }
        .accessibilityHidden(true)   // the field over them is what VoiceOver reads
        // Review 8: the digits grow with the text size up to a point the 58 pt boxes and the field over them still hold;
        // six boxes cannot grow wider on a phone anyway.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .overlay(
            TextField("", text: $model.code)
                .textContentType(.oneTimeCode).keyboardType(.numberPad)
                .foregroundColor(.clear).tint(.clear)
                // A one-line field is as tall as its font: a frame around it only centres the 22 pt field in a taller box
                // (the UI run of 12-02 19:00 measured 22 pt with a 58 pt frame). Its text is never seen, so a large fixed
                // font makes the field itself cover the boxes, and a long press anywhere on them reaches its Paste.
                .font(.system(size: 46))
                .focused($focused).onSubmit(submit)
                .frame(maxWidth: .infinity, minHeight: 58)
                .accessibilityLabel("Six-digit code").accessibilityIdentifier("Six-digit code")
                .accessibilityValue(model.code.isEmpty ? "Empty" : model.code.map { String($0) }.joined(separator: " "))
                // The person's edit clears the error line (a backspace to empty too).
                .onChange(of: model.code) { new in
                    let kept = SignIn.typedCode(new)
                    if kept != new { model.code = kept; return }   // the change it makes comes back here, once
                    model.error = nil
                }
        )
        .onTapGesture { focused = true }
        // Review 6: focused when its step opens, so the keyboard's code suggestion (Mail or Messages) needs no tap.
        .onAppear { focused = true }
    }
    /// The error, directly under the field it is about, in the danger colour; VoiceOver reads it when it appears.
    @ViewBuilder private var errorLine: some View {
        if let error = model.error {
            Text(error).font(.footnote).foregroundColor(Palette.dangerWord)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel("Error: \(error)")
                .id(error)   // a new error is a new line, so it is announced too
                .onAppear { UIAccessibility.post(notification: .announcement, argument: error) }
        }
    }

    /// kosmos#9727 (Josh 12-02: "they look like broken text links"): every other way on a step is a button, an outlined
    /// pill the width of the column, ink on the ground, 44pt tall. The name stays `link` for its many callers.
    private func link(_ label: String, action: @escaping () -> Void) -> some View { pill(label, action: action) }
    /// An outlined pill; `filled` takes the card colour inside its outline, for the row's main way (New to Kosmos+?).
    /// `rounded`: Sign in's rounded rectangle instead of a capsule (kosmos#10937): Send again beside it, and New to Kosmos+?
    /// in the card above it, so the code step's buttons are one shape. Other steps keep their capsules.
    private func pill(_ label: String, filled: Bool = false, fill: Bool = false, rounded: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) { pillLabel(label, filled: filled, fill: fill, rounded: rounded) }.buttonStyle(.plain)
    }
    /// `fill`: as tall as the row it is in (the email step's row, where one label can wrap and the other not).
    private func pillLabel(_ label: String, filled: Bool = false, fill: Bool = false, rounded: Bool = false) -> some View {
        let shape = rounded ? AnyShape(RoundedRectangle(cornerRadius: Self.pairRadius)) : AnyShape(Capsule())
        return Text(label).font(.subheadline.weight(.semibold)).foregroundColor(Palette.primary).multilineTextAlignment(.center)
            .padding(.horizontal, 14).padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 44, maxHeight: fill ? .infinity : nil)
            .background(shape.fill(filled ? Palette.card : Color.clear))
            .overlay(shape.stroke(Palette.tertiary, lineWidth: 1.5))   // separator is 1.24:1, under the 3:1 an outline needs
            .contentShape(shape)
    }
    /// kosmos#9727: Back at the top left of every step that has a step before it (SignIn.back), in ink, as iOS draws it.
    @ViewBuilder private var backButton: some View {
        if SignIn.back(from: model.step, fixedEmail: model.fixedEmail) != nil {
            Button(action: model.goBack) {
                HStack(spacing: 4) { Image(systemName: "chevron.left").font(.body.weight(.semibold)).accessibilityHidden(true); Text("Back") }
                    .foregroundColor(Palette.primary).frame(minWidth: 44, minHeight: 44, alignment: .leading)
            }
            .buttonStyle(.plain)
            // Review 1: not while a request is out. Ignoring its answer would not undo it: a verify that makes an account
            // and a session would leave both held by nobody (the steps' old links were disabled while busy too).
            .disabled(model.busy)
            .accessibilityIdentifier("signin-back")
        }
    }
    /// `fill`: as tall as the row it is in, beside a pill whose label wraps at a large text size (kosmos#10937).
    private func primary(_ label: String, fill: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            // Busy, the button is disabled and iOS greys its fill: the card colour would vanish on it (review round 7).
            HStack { Spacer(); if model.busy { SweepDots(colour: Palette.secondary, label: label, scales: false) } else { Text(label) }; Spacer() }
                // The app's tint is ink (near-white in dark), so the label takes the card colour to stay readable.
                .foregroundColor(Palette.card).padding(.vertical, 6)
                .frame(maxHeight: fill ? .infinity : nil)
        }
        .buttonStyle(.borderedProminent).disabled(model.busy)
    }
}

private extension View {
    func field() -> some View {
        padding(12).background(Palette.card).cornerRadius(10)
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Palette.separator))
            .foregroundColor(Palette.primary)
    }
}

/// kosmos#8791/#8795: the fresh sign-in a step-up refusal asks for (SignIn.Fresh). A second SignInModel, its address the
/// signed-in account's own (read from Kosmos+, fixed), shown over whatever asked for it. Nothing is ended before Kosmos+
/// issues the new session (Mona Lisa, 11-19): Not now just closes it. The new session goes to the app the way the main
/// sign-in's does (`onIssued`), so the usual account change follows; the screen goes once the step is done, and `taken`
/// moves so the refused action is tried once more.
@MainActor
final class FreshSignInCenter: ObservableObject {
    enum Place: Equatable { case root, newAgent, newProject }
    @Published private(set) var model: SignInModel?
    @Published private(set) var place: Place = .root
    /// Bumped once a fresh sign-in has finished (issued and done): the action that asked tries again, once.
    @Published private(set) var taken = 0
    @Published private(set) var opening = false
    var passes = SignIn.FreshPasses()
    /// kosmos#8795: the cloud machine's Open (BoardStates .signInAgain). A fresh sign-in finished for it already, so a
    /// refusal before it ever opened says so, with no second offer; and why none could be offered.
    @Published private(set) var openTried = false
    @Published private(set) var openWhy: String?
    var onIssued: (String) -> Void = { _ in }
    var onAbandoned: (String?) -> Void = { _ in }
    private let client = SignInClient()
    private var watching: [AnyCancellable] = []
    private var issuedOne = false
    /// Review 3: bumped by end() and close(), so a begin() whose address read outlived a Not now, a closed sheet or
    /// another sign-in shows nothing.
    private var gen = 0

    /// nil when the fresh sign-in shows; otherwise the sentence to say instead.
    func begin(at place: Place) async -> String? {
        guard model == nil, !opening else { return nil }
        guard let token = SessionKeychain.live.load() else { return SignIn.Fresh.signedOut }
        opening = true
        defer { opening = false }
        let mine = gen
        guard let email = await client.accountEmail(token: token) else { return SignIn.Fresh.noAddress }
        // Review 3: still the same request, and still the account the address was read for.
        guard mine == gen, model == nil, SessionKeychain.live.load() == token else { return nil }
        show(email: email, client: client, at: place)
        return nil
    }

    private func show(email: String, client: SignInClient?, at place: Place) {
        let m = SignInModel(client: client)
        m.email = email
        m.fixedEmail = true
        issuedOne = false
        watching = [
            m.$issued.dropFirst().sink { [weak self] token in
                guard let self, let token else { return }
                self.issuedOne = true
                self.passes.arm()
                // Review 2: the cloud Open counts as tried from here, before the board reconnects and reaches .live
                // (which clears it), so the order of the two never leaves it set over an Open that worked.
                if self.place == .root { self.openTried = true; self.openWhy = nil }
                self.onIssued(token)
            },
            // An issued session that then ended before the Mac answered (watchAllow's .ended): signed out, as the main
            // sign-in's is. The session held before was already replaced at `issued`, so this is a full sign-out.
            m.$abandoned.dropFirst().sink { [weak self, weak m] _ in self?.onAbandoned(m?.lastAbandoned) },
            m.$step.dropFirst().sink { [weak self] step in
                guard let self, step == .done else { return }
                // Published before the value is set: the next turn of the run loop sees it done.
                DispatchQueue.main.async { self.finish() }
            },
        ]
        self.place = place
        model = m
    }

    private func finish() {
        let did = issuedOne
        close()
        if did { taken += 1 }
    }

    /// The cloud Open's Sign in again: the account change the fresh sign-in makes connects the board again
    /// (BoardClient.accountChanged), which is its one retry.
    func beginOpen() async { openWhy = await begin(at: .root) }

    /// Opened, or signed out: a later refusal of the Open is a new one.
    func openSettled() { openTried = false; openWhy = nil }

    /// Not now, or the screen dismissed: nothing was ended. Passes not yet spent go too unless a session was issued.
    func end() {
        if !issuedOne { passes.clear() }
        close()
    }

    private func close() { watching = []; model = nil; issuedOne = false; gen &+= 1 }

    #if DEBUG
    /// Design shots (KOSMOS_SAMPLE_FRESH=1): the first step, with a sample address and no client (nothing is sent).
    func showSample(at place: Place) { show(email: "ada@example.com", client: nil, at: place) }
    #endif
}

/// kosmos#9670: what the sign-in screen needs from the board for the Allow list.
struct AllowList {
    let rows: [Board.AllowRow]
    let code: String?
    let skip: (String) -> Void
    let finish: () -> Void
    // kosmos#9670 review: every computer settled and none allowed: ask the list again.
    var again: () -> Void = {}
}
