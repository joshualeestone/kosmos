import Foundation
import CryptoKit

// kosmos#7042 (iPhone slice 5a, #6838): the native sign-in's logic, UIKit-free so ios/LogicTests proves it on a Mac.
// The routes are Kosmos+'s phone sign-in (kosmos-relay coordinator/src/signin.rs, second.rs, websession.rs, devkey.rs):
//   POST /v1/signin/start   { email, device_id, device_name }            the same answer for any address
//   POST /v1/signin/verify  { email, device_id, device_name, code, device_key, device_sig }
//   POST /v1/signin/second  { challenge, code }
//   GET  /v1/account/me     the Allow, watched every 3 s while it is pending (as the web sign-in page does)
// A company's own sign-in (kosmos#7045), an authenticator app as the second step to set up (kosmos#7046) and passkeys
// (kosmos#7050) are native too; the web sign-in page is the fallback for what this app cannot do, such as a company sign-in before iOS 17.4.
enum SignIn {
    static let startPath = "/v1/signin/start"
    static let verifyPath = "/v1/signin/verify"
    static let secondPath = "/v1/signin/second"
    static let mePath = "/v1/account/me"

    // kosmos#7357: the App Store review door (kosmos-relay review.rs). ONE review account signs in with a password and
    // no second step; its session still waits for the review computer's Allow, like any sign-in. The door is closed
    // unless Kosmos+ is configured for a review window, and closed it answers like a path that does not exist (404);
    // open, it takes POST only, so a GET answers 405. Its answer is verify's, plus the server's own device id, which
    // the phone does not need (the session is the token).
    static let reviewPath = "/v1/signin/review"
    static func reviewBody(email: String, password: String, deviceName: String) -> [String: Any] {
        ["email": email, "password": password, "device_name": deviceName]
    }
    /// What a review sign-in's answer means for the screen. A refusal stays on the password step with its sentence (it
    /// is never a code step: no code was sent), and a 404 means the door closed since the link showed.
    enum ReviewAnswer: Equatable { case closed, refused(String), answered(Answer) }
    static let reviewRefused = "That email and password do not match."
    static let reviewTooMany = "Too many tries. Wait a minute, then try again."
    static let reviewNoAnswer = "Kosmos+ could not answer. Try again."
    static let reviewClosed = "Password sign-in is not open now. Sign in with a code instead."
    // Ice Cream Kitty, m733: a review sign-in's session is a device the server made (review-*), never this phone's key, so
    // a key kept by an earlier code sign-in is dropped when one is admitted (never proved under it, #7337).
    // Any answer that goes on to a review session counts (a second step or a setup too, should the door ever ask for
    // one; today the review account has none); a refusal, a closed door or an answer this cannot read keeps the key.
    static func reviewDropsKey(_ answer: ReviewAnswer) -> Bool {
        guard case .answered(let a) = answer else { return false }
        switch a {
        case .signedIn, .second, .needsSetup: return true
        default: return false
        }
    }
    static func reviewAnswer(status: Int, json: Any?) -> ReviewAnswer {
        if status == 404 { return .closed }
        let answer = answer(status: status, json: json)
        if case .refused(let message, _) = answer {
            // A 429 gets this screen's own sentence: the door's 429 is the code-send limiter's, whose words are about
            // codes this person never asked for. Any other refusal (a wrong password, an account being deleted, a
            // company sign-in required) is Kosmos+'s own sentence; with none, only a 401 says the password is wrong.
            if status == 429 { return .refused(reviewTooMany) }
            if let message { return .refused(sentence(message)) }
            return .refused(status == 401 ? reviewRefused : reviewNoAnswer)
        }
        return .answered(answer)
    }
    /// Kosmos+'s words as a sentence on this screen (App Review reads it): a capital first letter and a closing stop.
    static func sentence(_ s: String) -> String {
        guard let first = s.first else { return s }
        let capital = first.uppercased() + s.dropFirst()
        return ".!?".contains(capital.last!) ? capital : capital + "."
    }
    /// Whether the review door is open, from a GET's status: nil when the answer says neither (asked again later).
    static func reviewDoorOpen(status: Int) -> Bool? {
        switch status {
        case 405: return true
        case 404: return false
        default: return nil
        }
    }
    /// Where the sign-in page keeps its session (kosmos-relay signin.html restore(): localStorage only; the page never
    /// sends `x-kosmos-web`, so the server's HttpOnly cookie, websession.rs, is not what it reads).
    static let pageSessionKey = "kosmos_session"
    /// How often the Allow is asked about while it is pending: the web sign-in page's own interval.
    static let allowPollSeconds: Double = 3

    // MARK: - What the person typed

    /// The coordinator's own test, loosely: something@something.something, no spaces. The coordinator decides; this
    /// only keeps an obvious typo from costing a round trip.
    static func looksLikeEmail(_ raw: String) -> Bool {
        let email = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !email.contains(where: { $0.isWhitespace }), let at = email.firstIndex(of: "@"),
              email.filter({ $0 == "@" }).count == 1 else { return false }
        let local = email[..<at], domain = email[email.index(after: at)...]
        guard !local.isEmpty, let dot = domain.lastIndex(of: "."), dot != domain.startIndex else { return false }
        return domain.index(after: dot) != domain.endIndex
    }

    /// A six-digit code, as the web page checks before sending (spaces a person may type between groups dropped).
    /// kosmos#9727: what the six boxes keep of what was typed, pasted or filled in by iOS: its ASCII digits, the first six.
    static func typedCode(_ raw: String) -> String { String(raw.filter { $0.isASCII && $0.isNumber }.prefix(6)) }

    static func code(_ raw: String) -> String? {
        let digits = raw.filter { !$0.isWhitespace }
        return digits.count == 6 && digits.allSatisfy({ $0.isASCII && $0.isNumber }) ? digits : nil
    }

    // MARK: - The device's proof (kosmos#5422)

    /// The coordinator's device id for a public key (devkey.rs derive_id): "k1." and the first 32 characters of the
    /// base64url SHA-256 of the key's SPKI DER.
    static func deviceID(spki: Data) -> String {
        "k1." + String(base64url(Data(SHA256.hash(data: spki))).prefix(32))
    }

    /// What a device signs (devkey.rs message): one field per line. `email` exactly as the request carries it.
    static func proofMessage(door: String = "signin", email: String, code: String, deviceID: String) -> Data {
        Data("kosmos-device-v1\n\(door)\n\(email)\n\(code)\n\(deviceID)".utf8)
    }

    /// base64url with no padding, the coordinator's written form.
    static func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    static func fromBase64url(_ text: String) -> Data? {
        var s = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while s.count % 4 != 0 { s += "=" }
        return Data(base64Encoded: s)
    }

    /// A key that can sign the proof: the app's Secure Enclave key on a device, a software key on the simulator and in
    /// the tests. `spki` is the public key as SPKI DER; `sign` gives ECDSA P-256 SHA-256 as raw r||s (64 bytes).
    struct DeviceKey {
        let spki: Data
        let sign: (Data) throws -> Data
        var id: String { SignIn.deviceID(spki: spki) }

        static func software(_ key: P256.Signing.PrivateKey) -> DeviceKey {
            DeviceKey(spki: key.publicKey.derRepresentation, sign: { try key.signature(for: $0).rawRepresentation })
        }
    }

    // MARK: - Request bodies

    static func startBody(email: String, deviceID: String, deviceName: String) -> [String: Any] {
        ["email": email, "device_id": deviceID, "device_name": deviceName]
    }

    /// The verify body, with the proof. The email goes exactly as signed: the coordinator checks the proof over the
    /// email as sent, before it normalises it.
    /// kosmos#9727: `terms`, the version agreed on the app's own screen, only for a first company sign-in that makes the
    /// account (the relay's sign-in page sends the same field with the company's pass).
    static func verifyBody(email: String, code: String, deviceName: String, key: DeviceKey, terms: String? = nil) throws -> [String: Any] {
        let sig = try key.sign(proofMessage(email: email, code: code, deviceID: key.id))
        var body: [String: Any] = ["email": email, "device_id": key.id, "device_name": deviceName, "code": code,
                                   "device_key": base64url(key.spki), "device_sig": base64url(sig)]
        if let terms { body["accepted_terms"] = terms }
        return body
    }

    static func secondBody(challenge: String, code: String) -> [String: Any] { ["challenge": challenge, "code": code] }

    // MARK: - Answers

    /// What a signed-in answer carries that the screens use. The token is the session the web bridge hands over.
    struct Session: Equatable {
        let token: String
        let deviceStatus: DeviceStatus
        let matchCode: String?
        let hasComputer: Bool
    }

    enum DeviceStatus: String { case pending, acked, denied }

    /// One of verify's (or second's) answers.
    enum Answer: Equatable {
        case signedIn(Session)
        /// A second step is set up: the email code opened a challenge. `sentTo` is where an SMS went.
        case second(kind: String, challenge: String, sentTo: String?)
        /// A second step is required and not set up yet: that happens on the web sign-in page for now.
        /// kosmos#7046: the token is good only for setting up the step (never a session); `sms` whether texts can be sent.
        case needsSetup(token: String, sms: Bool)
        /// Refused, with the coordinator's own sentence when it sent one. `proofRefused`: the device key was refused.
        case refused(message: String?, proofRefused: Bool)
        /// Not an answer this screen understands (a newer coordinator): the app says to update (kosmos#9727).
        case unknown
        /// kosmos#7045: a first company sign-in makes the account, and its terms must be agreed first. Since kosmos#9727
        /// on the app's own screen (Step.companyTerms). `version`: the Terms version if Kosmos+ names one; today's relay
        /// names none (review 1), so the app's own is sent, and a later refusal says to update.
        case needsTerms(version: String?)
    }

    static func answer(status: Int, json: Any?) -> Answer {
        let body = json as? [String: Any] ?? [:]
        guard (200..<300).contains(status) else {
            let code = body["code"] as? String
            // kosmos#7045: a first company sign-in creates the account, and the terms are agreed on the page.
            if code == "terms_required" { return .needsTerms(version: body["terms_version"] as? String) }
            return .refused(message: refusal(body["error"]), proofRefused: code == "device_proof_refused")
        }
        if body["enrol"] as? Bool == true {
            guard let token = body["token"] as? String, !token.isEmpty else { return .unknown }
            return .needsSetup(token: token, sms: body["sms_available"] as? Bool == true)
        }
        if let kind = body["second"] as? String, !kind.isEmpty {
            guard let challenge = body["challenge"] as? String, !challenge.isEmpty else { return .unknown }
            return .second(kind: kind, challenge: challenge, sentTo: cleanMessage(body["sent_to"]))
        }
        guard let token = body["token"] as? String, !token.isEmpty else { return .unknown }
        // A status this app does not know is read as still waiting: the watch then asks again, and nothing says allowed.
        let status = (body["device_status"] as? String).flatMap(DeviceStatus.init(rawValue:)) ?? .pending
        let match = (body["match_code"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let hasComputer = !((body["addresses"] as? [Any]) ?? []).isEmpty
        return .signedIn(Session(token: token, deviceStatus: status, matchCode: match, hasComputer: hasComputer))
    }

    /// start's answer: whether this address's company signs in through its own provider and requires it. Then no code
    /// is coming, and the web sign-in page (with its company sign-in) takes over.
    static func companySignInRequired(json: Any?) -> Bool {
        (json as? [String: Any])?["sso_required"] as? Bool == true
    }

    // MARK: - A company's own sign-in (kosmos#7045), in Apple's sign-in sheet

    /// Where Kosmos+ returns a company sign-in (kosmos-relay sso.rs callback): its own /signin page, the grant in the
    /// fragment. Apple's sheet finishes there (an https callback, iOS 17.4+) only for an app associated with the host
    /// (webcredentials, the app's entitlement and Kosmos+'s apple-app-site-association), so no other app can receive
    /// it. (A custom-scheme return was built first and abandoned: any app can register a scheme; #7045.)
    static let returnPath = "/signin"
    /// What a company sign-in's grant starts with (sso.rs GRANT_PREFIX); it is spent at verify in place of the code.
    static let grantPrefix = "ksso1_"

    /// start's company sign-in address (`sso_url`), as the page to open in Apple's sheet. Only Kosmos+'s own begin path
    /// on the coordinator: an address anywhere else is never opened. Kept byte for byte (rebuilding its query would
    /// decode `%2B` in an address like ann+work@ into a `+`, which the server reads as a space).
    static func companySignInURL(json: Any?, coordinator: URL) -> URL? {
        guard let path = (json as? [String: Any])?["sso_url"] as? String, path.hasPrefix("/v1/sso/begin?"),
              !path.contains("#"),
              let url = URL(string: path, relativeTo: coordinator)?.absoluteURL,
              url.scheme == coordinator.scheme, url.host == coordinator.host, url.port == coordinator.port else { return nil }
        return url
    }

    /// What Apple's sheet brought back.
    enum CompanyReturn: Equatable {
        /// The grant, and the email the provider vouched for (sign in with exactly this one, as the page does).
        case grant(String, email: String)
        /// The coordinator's one-word refusal, already in the page's sentence.
        case refused(String)
    }

    /// Only Kosmos+'s own /signin on the coordinator, the grant in the fragment, a refusal in the query. Nil for anything
    /// else (nothing is guessed).
    static func companyReturn(_ url: URL, coordinator: URL) -> CompanyReturn? {
        guard url.scheme?.lowercased() == "https", url.host?.lowercased() == coordinator.host?.lowercased(),
              url.port == coordinator.port, url.path == returnPath else { return nil }
        let pairs = { (text: String?) -> [String: String] in
            var out: [String: String] = [:]
            for kv in (text ?? "").split(separator: "&") {
                let p = kv.split(separator: "=", maxSplits: 1).map(String.init)
                if p.count == 2, let v = p[1].removingPercentEncoding { out[p[0]] = v }
            }
            return out
        }
        let fragment = pairs(url.fragment), query = pairs(URLComponents(url: url, resolvingAgainstBaseURL: false)?.query)
        if let word = query["sso_error"] { return .refused(companyWords[word] ?? companyWords["failed"]!) }
        if let grant = fragment["sso_grant"], grant.hasPrefix(grantPrefix), let email = fragment["email"], looksLikeEmail(email) {
            return .grant(grant, email: email)
        }
        return nil
    }

    /// The page's sentences for each refusal (kosmos-relay signin.html ssoReturn SSO_WORDS), word for word.
    static let companyWords: [String: String] = [
        "cancelled": "You did not finish signing in with your company's account. Try again, or use your email code.",
        "expired": "That company sign-in took too long or was already used. Try again.",
        "not_provisioned": "Your company has not given you access to Kosmos+. Ask the people who run your company's accounts.",
        "not_member": "Your company's sign-in vouched for this address, but it is not a member of that company in Kosmos+. Sign in with your email code.",
        "wrong_person": "Your company's sign-in said you are someone else. Sign in again with the account for this address.",
        "unavailable": "Your company's sign-in is turned off right now. Sign in with your email code.",
        "failed": "Signing in with your company's account did not work. Try again, or use your email code.",
    ]

    // MARK: - Passkey sign-in (kosmos#7050 slice C)

    // Kosmos+'s passkey routes (kosmos-relay passkey.rs): begin answers a signed challenge and takes nothing; finish
    // checks the assertion and answers a one-time grant, spent at verify in place of the code, as a company sign-in's
    // is. With passkeys off on the coordinator both routes answer 404, and the app offers no passkey.
    static let passkeyBeginPath = "/v1/signin/passkey/begin"
    static let passkeyFinishPath = "/v1/signin/passkey/finish"
    static let passkeyGrantPrefix = "kpk1_"

    /// What begin offered: the challenge to sign and the relying party it is for.
    struct PasskeyOffer: Equatable {
        let challenge: Data
        let rpID: String
    }

    /// begin's answer, only when a passkey can work here: a 200 with a challenge, user verification required, and the
    /// relying party exactly the coordinator's host (the app's webcredentials association is for that host, and the
    /// coordinator checks the origin and the rpId hash against its own spelling, which iOS builds from what it is
    /// given). Anything else: no passkey offered.
    static func passkeyOffer(status: Int, json: Any?, coordinator: URL) -> PasskeyOffer? {
        guard status == 200, let body = json as? [String: Any],
              let challenge = (body["challenge"] as? String).flatMap(fromBase64url), !challenge.isEmpty,
              let rp = body["rp_id"] as? String, let host = coordinator.host, rp == host,
              body["user_verification"] as? String == "required" else { return nil }
        return PasskeyOffer(challenge: challenge, rpID: rp)
    }

    /// finish's body: the assertion as the page sends it (base64url), and this iPhone's device id, which the grant is
    /// bound to and which verify then proves.
    static func passkeyFinishBody(credentialID: Data, authenticatorData: Data, clientDataJSON: Data, signature: Data,
                                  userHandle: Data?, deviceID: String) -> [String: Any] {
        var body: [String: Any] = [
            "credential_id": base64url(credentialID),
            "authenticator_data": base64url(authenticatorData),
            "client_data_json": base64url(clientDataJSON),
            "signature": base64url(signature),
            "device_id": deviceID,
        ]
        if let userHandle, !userHandle.isEmpty { body["user_handle"] = base64url(userHandle) }
        return body
    }

    /// What finish said.
    enum PasskeyFinish: Equatable {
        /// The grant, and the account's email to spend it with at verify.
        case grant(String, email: String)
        /// A sentence to show on the email step.
        case refused(String)
    }

    static func passkeyFinish(status: Int, json: Any?) -> PasskeyFinish {
        let body = json as? [String: Any]
        if status == 200, let code = body?["code"] as? String, code.hasPrefix(passkeyGrantPrefix),
           let email = body?["email"] as? String, looksLikeEmail(email) {
            return .grant(code, email: email)
        }
        if body?["code"] as? String == "sso_required" { return .refused(passkeyWords.company) }
        return .refused(refusal(body?["error"]) ?? passkeyWords.failed)
    }

    /// The page's sentences for passkey sign-in (kosmos-relay signin.html), in the app's words for its own buttons.
    static let passkeyWords = (
        notUsed: "The passkey was not used. Try again, or use the code we email you.",
        failed: "That passkey sign-in did not work. Try again, or use the code we email you.",
        company: "Your company asks you to sign in with its own account. Enter your email and press Send code.",
        off: "Passkey sign-in is not available right now. Use the code we email you."
    )

    /// The Allow, read from /v1/account/me.
    enum AllowRead: Equatable {
        /// With what the same answer says about the account's computers (signin.rs session_view carries addresses and
        /// the match code), so a computer connected meanwhile shows its code (review round 3).
        case status(DeviceStatus, matchCode: String?, hasComputer: Bool)
        /// The session itself was refused (signed out everywhere, the account going): the watch stops, as the web
        /// page's does on a 401.
        case ended
        /// Nothing usable (no answer, a server error): asked again on the next tick.
        case unknown
    }

    static func allowRead(status: Int?, json: Any?) -> AllowRead {
        guard let status else { return .unknown }
        if status == 401 { return .ended }
        let body = json as? [String: Any]
        guard (200..<300).contains(status), let s = body?["device_status"] as? String,
              let known = DeviceStatus(rawValue: s) else { return .unknown }
        let match = (body?["match_code"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        return .status(known, matchCode: match, hasComputer: !((body?["addresses"] as? [Any]) ?? []).isEmpty)
    }

    /// kosmos#8791/#8795: the signed-in account's own address, from the same GET /v1/account/me (its `email`), for the
    /// fresh sign-in that sends a code to it. Only a 2xx with a non-empty address counts; anything else is nil, and the
    /// caller then offers no inline code step (the person signs in again from Settings, as before).
    static func accountEmail(status: Int?, json: Any?) -> String? {
        guard let status, (200..<300).contains(status), let e = (json as? [String: Any])?["email"] as? String else { return nil }
        let t = e.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.contains("@") ? t : nil
    }

    /// kosmos#8791/#8795: a fresh sign-in, asked for by a step-up refusal (Kosmos+ wants a recent sign-in for this). Mona
    /// Lisa's ruling (11-19): the account's own address, shown and fixed; Send code and Not now; the session held now is
    /// kept until the new one is issued; the refused thing is tried once more; a second refusal says so, with no loop.
    enum Fresh {
        // Mona Lisa's trim (m5173, 11-20): the title already says Sign in again, so the line does not echo it.
        static func offer(email: String) -> String { "This needs a fresh sign-in. We will send a code to \(email)." }
        /// The relay page's FRESH_STILL (#850), for the app: a fresh sign-in was done for this and it was still refused.
        static let still = "Kosmos+ still sees an older sign-in, so this cannot be done right now. Log out under Settings, Kosmos+, sign in again, then try it straight away."
        /// The account's address could not be read, so no code can be sent to it (a typed address could be another account's).
        static let noAddress = "This needs you to sign in again, and Kosmos+ could not be reached to send the code. Check your connection and try again."
        /// No session on this iPhone at all: not a connection problem (review 1).
        static let signedOut = "This iPhone is not signed in to Kosmos+ now. Sign in under Settings, Kosmos+, then try again."
        /// The fresh sign-in needed the web page (a key this iPhone cannot keep): it cannot finish over this screen.
        static let notHere = "This sign-in cannot finish here. Log out under Settings, Kosmos+, sign in again, then try it straight away."
        /// Review 1: the refused thing is tried again only once the fresh sign-in finished AND the board was let in again
        /// under the session it issued: the one held now, and not the one held when it started. A board still showing
        /// its connection from before the account change (or none yet) is not tried on.
        static func retryNow(finished: Bool, startedUnder: String?, admittedUnder: String?, heldNow: String?) -> Bool {
            guard finished, let admittedUnder, admittedUnder == heldNow else { return false }
            return admittedUnder != startedUnder
        }

        /// Review 3: once retryNow holds, where the board was let in decides it. The reconnect after an account change
        /// picks a computer afresh (the remembered one is forgotten), so it may be another: the sheet, built from the
        /// refused computer's roles and projects, never sends there; it closes, as for any change of computer.
        enum Landing: Equatable { case retry, otherComputer, edited }
        static func landing(refusedOn: String?, admittedOn: String?, unchangedForm: Bool) -> Landing {
            guard let refusedOn, refusedOn == admittedOn else { return .otherComputer }
            return unchangedForm ? .retry : .edited
        }
        /// The form was changed while signing in: not sent unseen.
        static let edited = "You are signed in again. Press Create to make it as it is now."
        enum Next: Equatable { case offer, still }
        /// After a step-up refusal: offer a fresh sign-in, or, one already done for this same action, say so (no loop).
        static func afterRefusal(alreadyFresh: Bool) -> Next { alreadyFresh ? .still : .offer }
    }

    /// kosmos#8791: a fresh sign-in issues a NEW session for the SAME account (its address was fixed), and the app's usual
    /// account change follows (the kept Mac session forgotten, the board connected again: what a recent sign-in needs).
    /// The New Agent sheet normally closes on that change, so it never outlives an account; it may stay through exactly
    /// the one change this fresh sign-in makes, once for the account change and once for the board's chats moving on,
    /// and never through a sign-out.
    struct FreshPasses: Equatable {
        private(set) var account = false
        private(set) var epoch = false
        mutating func arm() { account = true; epoch = true }
        mutating func clear() { account = false; epoch = false }
        /// true: this account change is the fresh sign-in's own, and the sheet stays.
        mutating func spendAccount(signedOut: Bool) -> Bool {
            if signedOut { clear(); return false }
            defer { account = false }
            return account
        }
        /// true: the board's chats moved on because of the fresh sign-in, and the sheet stays.
        mutating func spendEpoch() -> Bool { defer { epoch = false }; return epoch }
    }

    /// Kosmos+'s refusal as a sentence on screen: one line, as cleanMessage, then a capital and a closing stop. Kosmos+
    /// writes its errors lowercase and unstopped ("that code is not right; 4 tries left"); the password door already
    /// tidied them (`sentence`), and the code sign-in showed them raw (found on a real sign-in, 11-05).
    static func refusal(_ value: Any?) -> String? { cleanMessage(value).map(sentence) }

    /// The coordinator's sentence, kept short and on one line; nil when it sent none.
    static func cleanMessage(_ value: Any?) -> String? {
        guard let s = value as? String else { return nil }
        let one = s.components(separatedBy: .newlines).joined(separator: " ").trimmingCharacters(in: .whitespaces)
        if one.isEmpty { return nil }
        return one.count > 200 ? String(one.prefix(200)) : one
    }

    // MARK: - The web view, signed in too

    /// A URL's origin as a browser's `location.origin` writes it: scheme://host, and :port only when it is not the
    /// scheme's default. Lowercased, as browsers give it.
    static func pageOrigin(_ url: URL) -> String? {
        guard let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased() else { return nil }
        let defaultPort = scheme == "https" ? 443 : scheme == "http" ? 80 : nil
        if let port = url.port, port != defaultPort { return "\(scheme)://\(host):\(port)" }
        return "\(scheme)://\(host)"
    }

    /// A script for the start of every main-frame document (WKUserScript, atDocumentStart): on the sign-in page's own
    /// origin it puts the app's session where the page keeps its own (localStorage, `pageSessionKey`; the page reads no
    /// cookie, review round 1), BEFORE the page's restore() reads it. Run later (at didFinish, as rounds 1 to 3 did) it
    /// loses to restore(), which has already sent the old value to /v1/account/me, and a dead old value then signs out
    /// the fresh native session (review round 4). The app's keychain is the source: every session the page makes it
    /// hands to the app, so a page holding anything else holds one the app no longer has and is overwritten. Nothing
    /// reloads. The token goes in as a JSON string literal, never spliced as text.
    /// `token` nil (the app holds no session): a value the app dropped (`forget`: sessions backed out of, or ended) is
    /// removed from the page instead, so the page cannot hand it back to the app (review round 7). Anything else the
    /// page holds is left as it is. Nil when there is nothing to do.
    static func sessionScript(token: String?, forget: [String] = [], origin: String) -> String? {
        if token == nil && forget.isEmpty { return nil }
        let held: Any = token ?? NSNull()
        guard let data = try? JSONSerialization.data(withJSONObject: [held, pageSessionKey, origin, forget], options: []),
              let array = String(data: data, encoding: .utf8) else { return nil }
        return "(function () { var a = \(array); if (location.origin !== a[2]) return; try { var v = localStorage.getItem(a[1]); "
            + "if (a[0] !== null) { if (v !== a[0]) localStorage.setItem(a[1], a[0]); } "
            + "else if (v !== null && a[3].indexOf(v) >= 0) localStorage.removeItem(a[1]); } catch (e) {} })();"
    }

    // MARK: - The screens' steps

    enum Step: Equatable {
        case email
        case code(email: String)
        /// kosmos#7357: the review account's email and password, offered only while the review door is open.
        case password
        case second(email: String, kind: String, challenge: String, sentTo: String?)
        /// Signed in; the Mac has not answered the Allow yet (or has no computer to answer it).
        case allow(matchCode: String?, hasComputer: Bool)
        /// The Mac said no. `asking`: told at sign-in, when Kosmos+ has already made it a fresh Allow on the Mac
        /// (signin.rs), so the screen still waits; false once the Mac has said no to that one too.
        case denied(asking: Bool)
        /// kosmos#7046: a second step must be set up before this sign-in finishes. `token` is the enrol-only one.
        case setup(token: String, sms: Bool)
        /// The authenticator's secret to add, then its first code to confirm.
        case setupConfirm(token: String, otpauth: String, secret: String)
        /// kosmos#8959: text messages as the second step. The number to text, then the code texted to it (`sentTo` is
        /// the masked tail Kosmos+ sends back, never the whole number).
        case setupPhone(token: String)
        case setupTextConfirm(token: String, sentTo: String)
        /// kosmos#9727: a first company sign-in makes the account, so the terms are agreed here first; `grant` is the
        /// company's pass, still unspent (Kosmos+ spends it only once the terms are agreed).
        case companyTerms(email: String, grant: String)
        case done
        /// kosmos#9727 (Josh 12-02 15:53): no account is made here. "New to Kosmos?" takes an email and Kosmos+ emails
        /// the setup steps (SignUpLogic.swift); then the address they went to.
        case newHere
        case stepsSent(email: String)
    }

    /// The step a verify or second answer leads to, and the session to hand over when there is one.
    static func next(after answer: Answer, email: String) -> (step: Step, session: Session?, error: String?) {
        switch answer {
        case .signedIn(let s):
            switch s.deviceStatus {
            case .acked: return (.done, s, nil)
            case .denied: return (.denied(asking: true), s, nil)
            case .pending: return (.allow(matchCode: s.matchCode, hasComputer: s.hasComputer), s, nil)
            }
        case .second(let kind, let challenge, let sentTo):
            return (.second(email: email, kind: kind, challenge: challenge, sentTo: sentTo), nil, nil)
        case .needsSetup(let token, let sms):
            return (.setup(token: token, sms: sms), nil, nil)
        case .refused(let message, let proofRefused):
            return (proofRefused ? .email : .code(email: email), nil,
                    proofRefused ? keyRefused : (message ?? "That code is not right or has expired."))
        case .unknown:
            return (.email, nil, unknownAnswer)
        case .needsTerms:
            // Only a company's pass makes an account at sign-in's verify, and that path asks for the terms itself
            // (SignInModel.companySignIn); an emailed code never reaches here, so this is said, not shown as a step.
            return (.email, nil, companyTermsLost)
        }
    }

    /// kosmos#9615: Kosmos+ sends no sign-in code to an address without an account (so nobody can learn which addresses
    /// have one). The email and code steps therefore offer every address alike "New to Kosmos+?" (since kosmos#9727, the
    /// setup steps by email; no account is made on the iPhone). On the code step it sits in the card, under the rule and
    /// the typo and spam check (kosmos#10937), as the board's own sign-up link follows its check (web/index.html,
    /// "Nothing yet? Check the address above for a typo, and look in spam.").
    /// kosmos#9727: the email step's right button (Josh 15:53: no account is made here, so it does not say "Create").
    /// kosmos#10937 (Josh 12-12 17:06): with the plus, "New to Kosmos+?".
    static let newHere = "New to Kosmos+?"
    /// kosmos#9727: the email step's left button: a passkey on this iPhone, or App Review's password while its window is
    /// open (passwords exist for no other account). Nil leaves "New to Kosmos+?" alone in the row.
    static func otherWay(passkeys: Bool, reviewDoor: Bool) -> String? {
        reviewDoor ? "Sign in with password" : passkeys ? "Use a passkey" : nil
    }
    /// kosmos#10937 (Josh 12-12: the old footnote was too easy to miss; it sat under the number pad). The code step's own
    /// sentence carries the rule, in a card above the code boxes: "We sent a six-digit code to <address>, if it has a
    /// Kosmos+ account." It is true for every address and the same for every address, so it says nothing about whether
    /// this one has an account (kosmos#2664). The view sets the address in bold between the two halves.
    static let codeSentLead = "We sent a six-digit code to "   // its space is the view's too: one join, here
    static let codeSentIfAccount = ", if it has a Kosmos+ account."
    /// The whole sentence, joined from the same three parts the view joins (it cannot call this: the address is bold
    /// there). It checks the words, not the view's join; the UI test reads the view's whole sentence (kosmos#10946).
    static func codeSentWords(email: String) -> String { codeSentLead + wrappable(email: email) + codeSentIfAccount }
    static let noCodeCheck = "No code yet? Check the address for a typo, and look in spam."

    // kosmos#9727 (Josh 12-02): no web page anywhere in signing in. Each case the page used to take is said here instead.
    /// The address's company signs it in with its own page. Apple's sheet that shows it needs iOS 17.4 (review 1: an
    /// iPhone 8 or X cannot update, so it names the version, not "update"), and an address Kosmos+ gave that this app does
    /// not open is a different sentence.
    static let companyNeedsNewerIOS = "Your company signs you in with its own page, which needs iOS 17.4 or later on this iPhone."
    static let companyCannotOpen = "Your company's sign-in page could not open on this iPhone. Try again in a minute."
    /// kosmos#9731 (Angel m8987): a computer offers a one-tap Allow, with no code to match, only for a sign-in that
    /// finished the second step by a text, on an account whose second step was already texts. So only then does the
    /// phone say to press Allow; a phone that set texts up during this sign-in (`setUpNow`) keeps the match-the-code
    /// words. The computer also falls back to a code in states the phone cannot see (a recheck, a wait, a relay older
    /// than the one-tap change), so this approximates its rule; the code stays on screen, small, for those.
    static func oneTapAllow(secondKind: String, setUpNow: Bool) -> Bool { !setUpNow && secondKind == "sms" }
    static let allowOneTap = "Press Allow on your computer."
    /// Under it, small: the computer's card lasts a day and an older computer still shows a code (Angel m8982).
    static func allowCodeAside(_ code: String) -> String { "If your computer shows a code, it is \(code)." }

    /// The key was refused (a new one is made, so another try works) and the key could not be kept (nothing changes
    /// between tries, so it names what can: review 1).
    static let keyRefused = "Kosmos+ could not check this iPhone's sign-in key. Send a new code to try again."
    static let keyNotKept = "This iPhone could not keep its sign-in key. Check that it has a passcode set, restart it, then try again."
    static let unknownAnswer = "Kosmos+ answered in a way this version of Kosmos does not know. Update Kosmos from the App Store, then try again."
    static let companyTermsLost = "Your company's sign-in needs to make your account first. Sign in with your company's account again."
    /// Josh 12-02 15:53: the iPhone makes no account, so these say finish signing in (the company's own sign-in made the
    /// account; Kosmos+ asks for the terms before its first session).
    static let companyTermsTitle = "Agree to the terms"
    static let companyTermsIntro = "Your company's sign-in worked. Agree to the terms to finish signing in."

    // MARK: - Setting up a required second step (kosmos#7046)

    static let enrolPath = "/v1/second/enrol"
    static let confirmPath = "/v1/second/confirm"

    static func enrolBody() -> [String: Any] { ["kind": "totp"] }
    /// kosmos#8959: text messages, with the number as typed. Kosmos+ reads the digits and the country code, and says why
    /// when it cannot use the number (second.rs normalize_phone), so the phone does not judge it first.
    static func enrolBody(phone: String) -> [String: Any] { ["kind": "sms", "phone": phone.trimmingCharacters(in: .whitespacesAndNewlines)] }
    /// Seconds to wait for Kosmos+ to answer a text enrol (SignInClient.enrol).
    static let textSendTimeout: TimeInterval = 45
    /// The request's own timeout for an enrol: the text one waits textSendTimeout, the authenticator one keeps the
    /// session's (nil).
    static func enrolTimeout(phone: String?) -> TimeInterval? { phone == nil ? nil : textSendTimeout }
    /// No answer to "Text me a code": Kosmos+ may have sent the text all the same, so the line says so before a retry.
    static let textMayBeComing = "Kosmos+ did not answer in time. A text may still arrive: if it does, tap I got a code."
    static func confirmBody(code: String) -> [String: Any] { ["code": code] }

    /// enrol's answer (kosmos-relay second.rs EnrolResp): for an authenticator the otpauth link and the secret (only an
    /// otpauth://totp/ link is taken), for texts where the code went, or the coordinator's own sentence.
    enum Enrolled: Equatable { case totp(otpauth: String, secret: String), sms(sentTo: String), refused(String) }

    static func enrolled(status: Int, json: Any?) -> Enrolled {
        let body = json as? [String: Any] ?? [:]
        guard (200..<300).contains(status) else { return .refused(refusal(body["error"]) ?? "That did not work. Try again.") }
        // kosmos#8959: a text was sent. Only the masked tail comes back; with none, the screen still says "your phone".
        if body["kind"] as? String == "sms" { return .sms(sentTo: cleanMessage(body["sent_to"]) ?? "your phone") }
        guard body["kind"] as? String == "totp", let link = body["otpauth"] as? String, link.hasPrefix("otpauth://totp/"),
              let secret = body["secret"] as? String, !secret.isEmpty else { return .refused("That did not work. Try again.") }
        return .totp(otpauth: link, secret: secret)
    }

    /// The secret as a person types it: groups of four.
    static func grouped(secret: String) -> String {
        stride(from: 0, to: secret.count, by: 4).map { i -> String in
            let start = secret.index(secret.startIndex, offsetBy: i)
            return String(secret[start..<(secret.index(start, offsetBy: 4, limitedBy: secret.endIndex) ?? secret.endIndex)])
        }.joined(separator: " ")
    }

    static let setupWords = "Your account needs a second sign-in step. Set up an authenticator app now: it shows a new six-digit code every 30 seconds."
    /// kosmos#8959: the text-message setup, said on the phone itself (it used to continue on the web sign-in page).
    /// The sample number has non-breaking spaces.
    static let phoneWords = "Type your mobile number with its country code, like +1\u{00A0}214\u{00A0}555\u{00A0}1234. We text a code to it."

    /// kosmos#8959: where an answer to "Text me a code" leads. A text sent: the code screen. A refusal that says start
    /// again (SignIn.startsOver): back to the email, with its sentence. Any other refusal (no country code, texts not
    /// available here, too many): the number screen stays, with its sentence. An authenticator's answer was not asked
    /// for, so it is refused rather than shown. `step` nil means stay on the number screen.
    static func afterTextEnrol(_ enrolled: Enrolled, token: String) -> (step: Step?, error: String?) {
        switch enrolled {
        case .sms(let sentTo): return (.setupTextConfirm(token: token, sentTo: sentTo), nil)
        case .totp: return (nil, "That did not work. Try again.")
        case .refused(let sentence): return (startsOver(sentence) ? .email : nil, sentence)
        }
    }

    /// The line under the code field when Kosmos+ refuses a setup code and sends no sentence of its own.
    static func setupCodeRefused(texted: Bool) -> String {
        texted ? "That code is not right or has expired." : "That code is not what the app shows right now."
    }

    /// A refusal no new code can fix: Kosmos+ says to start again (the enrol-only token expired, nothing is being set
    /// up any more, the setup is damaged) or the account is gone (second.rs). The person goes back to the email rather
    /// than retrying here. A wrong code says neither, and stays.
    static func startsOver(_ message: String?) -> Bool {
        let m = message ?? ""
        // "sign in again": signed out everywhere, or this device removed, since the setup began (second.rs refuse_signed_out).
        return ["start again", "sign in again", "no such account", "no longer exists", "being deleted"].contains { m.range(of: $0, options: .caseInsensitive) != nil }
    }

    /// The second step's line, as the web page words it (secondWords). The authenticator shows "Kosmos" (the issuer
    /// in kosmos-relay totp.rs). A masked number stays whole on one line (non-breaking spaces; Mona Lisa's review).
    static func secondWords(kind: String, sentTo: String?) -> String {
        let to = sentTo.map { $0.replacingOccurrences(of: " ", with: "\u{00A0}") } ?? "your phone"
        return kind == "sms" ? "Type the six-digit code we texted to \(to). It is good for ten minutes."
            : "Type the six-digit code your authenticator app shows for Kosmos."
    }

    /// An email address that wraps only after its @ or a dot, never inside a word with an inserted hyphen (an inserted
    /// hyphen reads as part of the address; Mona Lisa's review). Zero-width spaces give the line those breaks.
    static func wrappable(email: String) -> String {
        email.replacingOccurrences(of: "@", with: "@\u{200B}").replacingOccurrences(of: ".", with: ".\u{200B}")
    }

    /// kosmos#9727 (Josh 12-02): every step has Back, to the step before it, never Close. Nil where nothing is behind it:
    /// the first screen, the finished sign-in, and a fresh sign-in's fixed address (its way out is Not now). Review 4:
    /// the Allow and its answers have Back too, to the email with the address kept: it lets go of the session just
    /// issued (SignInModel.drop), which is what a person who signed in to the wrong account needs.
    enum Back: Equatable { case email, newHere, setup(token: String), setupPhone(token: String) }
    static func back(from step: Step, fixedEmail: Bool) -> Back? {
        switch step {
        case .email, .done: return nil
        case .setupConfirm(let token, _, _): return .setup(token: token)
        case .setupPhone(let token): return .setup(token: token)
        case .setupTextConfirm(let token, _): return .setupPhone(token: token)
        case .stepsSent: return fixedEmail ? nil : .newHere
        case .code, .password, .second, .allow, .denied, .setup, .newHere, .companyTerms: return fixedEmail ? nil : .email
        }
    }
}
