// kosmos#11801: changing the account's email address on the native Kosmos+ account screen (AccountView.swift). The web
// account page's Email address row (kosmos-relay coordinator/src/signin.html: aeWords, aeSend, aeConfirm, aeLost,
// acctEmailChanged) is the model, and its words are used, less what Josh's simplification ruling (12-17) leaves out of
// the app: the page's "It works for N minutes".
//
// Routes (kosmos-relay coordinator/src/account_email.rs), with this iPhone's own session as the bearer:
//   POST /v1/account/email/start    { email }        -> { expires_in }
//   POST /v1/account/email/confirm  { email, code }  -> { email }
// Both need an allowed sign-in made in the last ten minutes: Kosmos+ answers `session_not_allowed` or
// `step_up_required`. A company member's address is its admin's (`email_managed_by_company`).
// UIKit-free, so ios/LogicTests/run-accountemail.sh proves it on a Mac.
import Foundation

enum AccountEmail {
    static let startPath = "/v1/account/email/start"
    static let confirmPath = "/v1/account/email/confirm"

    // MARK: - Words (the page's, kosmos-relay signin.html)

    static let title = "Email address"
    static let changeButton = "Change"
    static let changeSpoken = "Change email address"
    static let newLabel = "New email address"
    static let sendButton = "Send a code"
    static let codeLabel = "The code"
    static let goButton = "Change my email address"
    static let resendButton = "Send a new code"
    static let keepButton = "Keep my current address"
    static let wait = "One moment."
    static let needAddress = "Enter the new email address."
    static let needCode = "Enter the code we sent."
    static let notAllowed = "Allow this sign-in on one of your computers first, then try again."
    static let company = "Your company's admin manages your email address. Ask them to change it."
    static let sso = "That address belongs to a company that signs its people in with its own account, so it cannot be used here."
    static let reach = "Kosmos+ could not be reached. Try again in a moment."
    static let sendFailed = "A code could not be sent just now. Try again in a moment."
    static let unavailable = "That address cannot be used for this account. Try another."
    static let changeFailed = "Your email address could not be changed just now. Try again in a moment."
    static let moved = "Your email address was changed somewhere else while this was open."
    static let lost = "Kosmos+ could not be reached, so this screen cannot tell whether your address changed. Close it and open it again to see it."
    static let notYet = "Your email address has not changed yet. Send a new code to try again."

    /// What a sent code says. Kosmos+ answers the same whether or not another account has the address (no code is sent
    /// then), so the sentence keeps the page's clause; without it, it would be untrue for a taken address.
    static func sent(to: String, again: Bool) -> String {
        (again ? "We sent a new code to " : "We sent a code to ") + to + ", unless another Kosmos+ account already uses that address."
    }
    /// What a change says once it is made.
    static func changed(_ now: String) -> String {
        "Your email address is now \(now). Sign in with it from now on. We sent a note about the change to your old address."
    }

    /// A refused start or confirm in the page's words: the refusals with a code are said as the page says them (the
    /// step-up one as the passkey section says it); any other is Kosmos+'s sentence, a long wait said in minutes.
    static func refusal(json: Any?, fallback: String) -> String {
        let body = json as? [String: Any] ?? [:]
        switch body["code"] as? String {
        case "step_up_required": return AccountSecurity.refusal(json: json, fallback: AccountSecurity.stepUp)
        case "session_not_allowed": return notAllowed
        case "email_managed_by_company": return company
        case "sso_required": return sso
        default: break
        }
        guard let said = body["error"] as? String else { return fallback }
        return SignIn.refusal(plainWait(said, retryAfter: body["retry_after_secs"])) ?? fallback
    }

    /// The page's plainWait: a wait of two minutes or more, sent as "in N seconds", is said in minutes.
    static func plainWait(_ text: String, retryAfter: Any?) -> String {
        guard let s = AccountSecurity.seconds(retryAfter), s >= 120,
              let r = text.range(of: #"in \d+ seconds?"#, options: .regularExpression) else { return text }
        let minutes = (s + 59) / 60
        return text.replacingCharacters(in: r, with: "in \(minutes) minutes")
    }

    // MARK: - What an answer means

    /// What a confirm's answer means for the screen.
    enum Confirmed: Equatable {
        case changed(String)         // the account's address now: the screen shows it and the flow ends
        case backToAddress(String)   // the address cannot be used: back to the address step, with these words
        case moved                   // changed somewhere else while this was open: back to the address shown, with `moved`
        case lost                    // no usable answer (none, a 5xx, no body): it may have changed; read /me (`afterLost`)
        case refused(String)         // stays on the code step, with these words
    }

    /// `status` nil means Kosmos+ did not answer at all.
    static func confirmed(status: Int?, data: Data?, to: String) -> Confirmed {
        guard let status else { return .lost }
        let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) }
        let body = json as? [String: Any]
        if (200..<300).contains(status) {   // as the page's r.ok: a 2xx is a change, with or without a body
            let now = (body?["email"] as? String).map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
            return .changed(now.isEmpty ? to : now)
        }
        switch body?["code"] as? String {
        case "email_unavailable": return .backToAddress(refusal(json: json, fallback: unavailable))
        case "email_moved": return .moved
        default: break
        }
        // A gateway's 5xx, or an answer with no body, can come after Kosmos+ made the change: the screen cannot tell.
        if status >= 500 || body == nil { return .lost }
        return .refused(refusal(json: json, fallback: changeFailed))
    }

    /// After a lost confirm, what /me's address says: `.changed` when it is the new one, `notYet` words when it is still
    /// the one shown, else nil (leave `lost` as it is).
    static func afterLost(meEmail: String?, to: String, shown: String?) -> Confirmed? {
        guard let now = meEmail?.trimmingCharacters(in: .whitespaces), !now.isEmpty else { return nil }
        if now.lowercased() == to.lowercased() { return .changed(now) }
        if let shown, now.lowercased() == shown.lowercased() { return .refused(notYet) }
        return nil
    }

    /// The address a person typed, as it is sent: trimmed, nil when empty.
    static func typed(_ s: String) -> String? {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    // MARK: - Requests (built as AccountSecurity builds its own: server.ios-routes-6838 reads this form)

    static func startBody(email: String) -> [String: Any] { ["email": email] }
    static func confirmBody(email: String, code: String) -> [String: Any] { ["email": email, "code": code] }

    static func startRequest(coordinator: URL, session: String, email: String) -> URLRequest {
        request(startPath, coordinator: coordinator, session: session, body: startBody(email: email))
    }
    static func confirmRequest(coordinator: URL, session: String, email: String, code: String) -> URLRequest {
        request(confirmPath, coordinator: coordinator, session: session, body: confirmBody(email: email, code: code))
    }

    private static func request(_ path: String, coordinator: URL, session: String, body: [String: Any]) -> URLRequest {
        var r = URLRequest(url: coordinator.appendingPathComponent(String(path.dropFirst())))
        r.httpMethod = "POST"
        r.timeoutInterval = 15
        r.setValue("Bearer \(session)", forHTTPHeaderField: "Authorization")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: body)
        r.httpShouldHandleCookies = false
        r.cachePolicy = .reloadIgnoringLocalCacheData
        return r
    }
}
