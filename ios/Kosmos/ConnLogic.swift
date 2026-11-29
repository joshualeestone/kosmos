import Foundation

/* kosmos#8959 slice D2b1: the computer's Connections, native and read only. It reads GET /api/connections/held, the disk
   only (server.js connectionsHeld): never GET /api/connections, which runs a live check on every service and bills the
   person's own search quota for each (#1636). So each row says what is SAVED on the computer, not whether it works, in
   the phone's own words (the page words a live check's answer, which the phone does not have): the plan on the card. */
enum Conn {
    enum Words {
        static let title = "Connections"
        static let reading = "Reading your connections…"
        static let failed = "We could not read the connections on this computer."
        static let empty = "No connections on this computer yet."
        static let footer = "Sign in to a service, check one, or remove one in Settings on your computer."
        static let savedToken = "Saved on your computer"
        static let savedSignIn = "Signed in on your computer"
        static let notConnected = "Not connected"
        // held null: a tool's own sign-in Kosmos does not keep, so the disk cannot say (review 1: not "cannot tell",
        // which reads as if nobody can; the computer's own Connections check can).
        static let unknown = "Not saved by Kosmos: check it on your computer"
    }

    enum State: String, Equatable { case saved, none, unknown }

    struct Service: Equatable {
        let name: String
        let signIn: Bool         // how === 'sign-in' (else a token)
        let state: State
        // D2b2: the token door's slug (connectionsHeld's `connect`), for a token service a key can be pasted into.
        // Only a slug the route's own pattern accepts ([a-z0-9-]+); Cloudflare's has a route of its own, not this one.
        var slug: String? = nil
        var takesKey: Bool { !signIn && slug != nil }
        var line: String {
            switch state {
            case .saved: return signIn ? Words.savedSignIn : Words.savedToken
            case .none: return Words.notConnected
            case .unknown: return Words.unknown
            }
        }
    }

    // The computer's cookie by hand and the board's header, as Settings' other screens sign theirs. The route's
    // cross-site guard lets a same-origin read through.
    static func request(_ mac: Settings.Mac) -> URLRequest {
        var r = URLRequest(url: URL(string: "/api/connections/held", relativeTo: mac.url)!.absoluteURL)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.timeoutInterval = 15
        r.httpShouldHandleCookies = false
        r.setValue("\(Board.macCookieName)=\(mac.cookie)", forHTTPHeaderField: "Cookie")
        r.setValue("same-origin", forHTTPHeaderField: Board.fetchSiteHeader)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        return r
    }

    // held: a JSON true is saved, false is none, null (or absent) is a tool's own sign-in Kosmos cannot see. A number
    // is not a boolean here (JSONSerialization bridges 1 to true).
    static func state(_ v: Any?) -> State {
        guard let n = v as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return .unknown }
        return n.boolValue ? .saved : .none
    }

    enum Read: Equatable { case got([Service]), failed(String) }

    // A 200 whose `services` is a list; each row needs a name. Anything else is the could-not-read sentence.
    static func read(status: Int, data: Data) -> Read {
        guard status == 200, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = obj["services"] as? [[String: Any]] else { return .failed(Words.failed) }
        let services = rows.compactMap { r -> Service? in
            guard let name = (r["name"] as? String).map({ $0.trimmingCharacters(in: .whitespacesAndNewlines) }), !name.isEmpty
            else { return nil }
            let route = r["route"] as? String ?? ""
            let connect = r["connect"] as? String ?? ""
            // Only a door served at /api/svc/<slug> takes a key at /api/svc/<slug>/token (server.js); review the route.
            let slug = route == "/api/svc/" + connect && connect.range(of: "^[a-z0-9-]+$", options: .regularExpression) != nil ? connect : nil
            return Service(name: name, signIn: r["how"] as? String == "sign-in", state: state(r["held"]), slug: slug)
        }
        return .got(services)
    }

    // MARK: D2b2, a pasted key

    enum SaveWords {
        static let saving = "Checking the key with the service…"
        static let saved = "Saved on your computer."
        static let failed = "We could not save the key. Nothing was changed."
        // Review 1: no answer (or a server error) may come after the server already saved it, so this says so.
        // Review 2: the list cannot tell an old key from a new one, so after a replace it is no proof either way.
        static let unsure = "We could not tell whether the key was saved. If you are not sure, save it again."
        /* The board's remote_step_up sentences say to sign out "on this page" or press a button "at the foot of the page",
           which are the board's; on the phone the sign-out is the app's own. Review 1: the route needs a sign-in WITH a
           second step, not a recent one, and a second step may be text messages, not an authenticator. With
           `signInAgain` the session can get one by signing in again; without it, this sign-in has no second step at all.
           The other step-up refusals (still starting, a clock) read right anywhere and are the board's. */
        static let stepUp = "Saving a key from your phone needs a sign-in with your second step. Sign out of Kosmos+ in Settings, sign in again with your email code and your second step, then save it again."
        // Review 2: the plain refusal also covers a request that did not come through the Kosmos+ gate, so "may not".
        static let stepUpNone = "Saving a key from your phone needs a Kosmos+ sign-in with a second step, which this one may not have. Set one up in Settings, or add the key at the computer itself."
        static let field = "Paste the key"
        static let stillChecking = "A key for this service is still being checked. Wait a moment, then look at the list."
    }

    // POST /api/svc/<slug>/token {"token": ...}, as the page's Connect. The server checks the key ONCE against the service
    // (one metered call, on the person's own press) and saves it mode 600 (engine/tokendoor.js connect).
    static func saveRequest(_ mac: Settings.Mac, slug: String, token: String) -> URLRequest? {
        guard slug.range(of: "^[a-z0-9-]+$", options: .regularExpression) != nil,
              let body = try? JSONSerialization.data(withJSONObject: ["token": token]) else { return nil }
        var r = URLRequest(url: URL(string: "/api/svc/\(slug)/token", relativeTo: mac.url)!.absoluteURL)
        r.httpMethod = "POST"
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.timeoutInterval = 30   // the server asks the service before it answers
        r.httpShouldHandleCookies = false
        r.setValue("\(Board.macCookieName)=\(mac.cookie)", forHTTPHeaderField: "Cookie")
        r.setValue("same-origin", forHTTPHeaderField: Board.fetchSiteHeader)
        r.setValue("application/json", forHTTPHeaderField: "Accept")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = body
        return r
    }

    // Review 3: the saves in flight, per computer and slug, kept outside any one screen (main actor only).
    @MainActor static var inFlight: Set<String> = []

    enum Saved: Equatable { case saved(String), refused(String) }

    // 200: saved (with the account the service answered for, when it says). 400: the door's own refusal sentence. 403:
    // a step-up refusal (the phone's sentence for remote_step_up, the board's for the rest) or the board's error.
    // Anything else, or a sentence missing: nothing was changed, as far as the phone can tell.
    static func saved(status: Int, data: Data) -> Saved {
        let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        func say(_ k: String) -> String? { (obj[k] as? String).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { $0.isEmpty ? nil : $0 } }
        if status == 200, obj["held"] as? Bool == true {
            // Review 1: name who said it, and never two full stops.
            if let who = say("who"), let svc = say("service") {
                return .saved(SaveWords.saved + " " + svc + " says it is for " + (who.hasSuffix(".") ? String(who.dropLast()) : who) + ".")
            }
            return .saved(SaveWords.saved)
        }
        if status == 400, let r = say("refused") { return .refused(sentence(r)) }
        if status == 403, obj["code"] as? String == "remote_step_up" {
            return .refused(obj["signInAgain"] as? Bool == true ? SaveWords.stepUp : SaveWords.stepUpNone)
        }
        if status == 403, let e = say("error") { return .refused(sentence(e)) }
        // No answer, or a server error: the server may have saved it before the answer was lost (tokendoor.js writes
        // first). A redirect, a 404 or another refusal: it did not.
        if status == 0 || status >= 500 { return .refused(SaveWords.unsure) }
        return .refused(SaveWords.failed)
    }

    // The board's refusals are lower-case phrases ("paste the token first"); said alone they start with a capital and end
    // with a full stop.
    static func sentence(_ s: String) -> String {
        guard let f = s.first else { return s }
        let head = String(f).uppercased() + s.dropFirst()
        return head.hasSuffix(".") || head.hasSuffix("?") || head.hasSuffix("!") ? head : head + "."
    }

    // The sample build's services: one of each state and both kinds.
    static let sampleList = #"""
    {"services":[
     {"name":"GitHub","route":"/api/github","how":"sign-in","held":true},
     {"name":"Vercel","route":"/api/vercel","how":"sign-in","held":null,"tool":true},
     {"name":"Cloudflare","route":"/api/cloudflare","how":"token","held":false,"connect":"cloudflare"},
     {"name":"Brave Search","route":"/api/svc/brave","how":"token","held":true,"connect":"brave"}
    ]}
    """#
}
