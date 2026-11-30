import Foundation
// Tests for the computer's Connections, native and read only (kosmos#8959 slice D2b1), compiled for macOS with the app
// files run-conn.sh lists. It prints every case and ends with one verdict line; a missing verdict means it did not finish.
setvbuf(stdout, nil, _IOLBF, 0)
var passed = 0
var failed = 0
func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() { passed += 1; print("  ok   \(name)") } else { failed += 1; print("  FAIL \(name) (line \(line))") }
}
func section(_ name: String) { print(name) }
let repo = URL(fileURLWithPath: ProcessInfo.processInfo.environment["KOSMOS_REPO"] ?? FileManager.default.currentDirectoryPath)
func repoText(_ path: String) -> String { (try? String(contentsOf: repo.appendingPathComponent(path), encoding: .utf8)) ?? "" }
let server = repoText("server.js")
check(server.count > 100_000, "the server was read")
let C = Conn.self
let mac = Settings.Mac(name: "Studio Mac", url: URL(string: "https://studio.kosmosplus.com/")!, cookie: "c00kie")
func got(_ s: String, _ status: Int = 200) -> [Conn.Service]? { if case .got(let v) = C.read(status: status, data: Data(s.utf8)) { return v }; return nil }

section("the request: the disk-only read, never the billed sweep")
let q = C.request(mac)
check(q.httpMethod == "GET" && q.url?.absoluteString == "https://studio.kosmosplus.com/api/connections/held", "GET /api/connections/held on the computer")
check(q.value(forHTTPHeaderField: "Cookie") == "__Host-kosmos_tunnel_session=c00kie" && !q.httpShouldHandleCookies, "the computer's cookie, by hand only")
check(q.value(forHTTPHeaderField: "Sec-Fetch-Site") == "same-origin", "same-origin, which the route's cross-site guard lets through")
check(server.contains("if (pathname === '/api/connections/held' && (req.method === 'GET' || req.method === 'HEAD')) {")
      && server.contains("sendJson(res, 200, { services: connectionsHeld() });"), "the server answers the route with connectionsHeld()")
check(server.contains("#4451: the agents' read of what is connected: the disk only, never a verify()"), "the server says it reads the disk only, never a verify")

section("held: true, false, or a tool's own sign-in")
check(C.state(true) == .saved && C.state(false) == .none && C.state(nil) == .unknown && C.state(NSNull()) == .unknown, "true saved, false none, null or absent unknown")
check(C.state(1) == .unknown && C.state(0) == .unknown && C.state("true") == .unknown, "a number or a string is not a boolean")

section("the read")
let rows = got(#"{"services":[{"name":"GitHub","how":"sign-in","held":true},{"name":"Vercel","how":"sign-in","held":null,"tool":true},{"name":"Cloudflare","how":"token","held":false},{"name":"Exa","how":"token","held":true},{"name":"  ","held":true},{"held":true}]}"#)
check(rows?.map(\.name) == ["GitHub", "Vercel", "Cloudflare", "Exa"], "every named row, in the board's order; a row with no name is skipped")
check(rows?.map(\.line) == [Conn.Words.savedSignIn, Conn.Words.unknown, Conn.Words.notConnected, Conn.Words.savedToken], "each state's line, a sign-in and a token worded apart")
check(got(#"{"services":[]}"#) == [], "an empty list is a list")
check(C.read(status: 503, data: Data(#"{"services":[]}"#.utf8)) == .failed(Conn.Words.failed), "a refusal is the could-not-read sentence")
check(C.read(status: 403, data: Data(#"{"error":"cross-site"}"#.utf8)) == .failed(Conn.Words.failed), "the cross-site refusal too")
check(C.read(status: 200, data: Data("nope".utf8)) == .failed(Conn.Words.failed) && C.read(status: 200, data: Data(#"{"services":{}}"#.utf8)) == .failed(Conn.Words.failed), "a body that does not parse, or no list")

section("the shape the server builds (connectionsHeld)")
check(server.contains("{ name: 'GitHub', route: '/api/github', how: 'sign-in', held: true }") && server.contains("how: 'token', held: fileHeld(cloudflare.FILE)"), "a sign-in row and a token row, with name, how and held")
check(server.contains("held: signedin.github() ? true : null") && server.contains("held: signedin.vercel() ? true : null"), "a tool's sign-in is true or null, never false")

section("D2b2: which rows take a pasted key")
let doors = got(#"{"services":[{"name":"GitHub","route":"/api/github","how":"sign-in","held":true},{"name":"Cloudflare","route":"/api/cloudflare","how":"token","held":false,"connect":"cloudflare"},{"name":"Exa","route":"/api/svc/exa","how":"token","held":false,"connect":"exa"},{"name":"Odd","route":"/api/svc/x","how":"token","held":false,"connect":"y"},{"name":"Bad","route":"/api/svc/A B","how":"token","held":false,"connect":"A B"}]}"#) ?? []
check(doors.map(\.takesKey) == [false, false, true, false, false], "only a token door served at /api/svc/<slug>: not a sign-in, not Cloudflare's own route, not a mismatch or an odd slug")
check(doors[2].slug == "exa", "the slug is connectionsHeld's connect")
check(server.contains("connect: route.replace(/^\\/api\\/svc\\//, '')"), "the server's connect is the route's /api/svc/ suffix")

section("D2b2: the save request")
let sr = C.saveRequest(mac, slug: "exa", token: "k3y-\"quoted\"")
check(sr?.httpMethod == "POST" && sr?.url?.absoluteString == "https://studio.kosmosplus.com/api/svc/exa/token", "POST /api/svc/<slug>/token on the computer")
check(sr?.value(forHTTPHeaderField: "Cookie") == "__Host-kosmos_tunnel_session=c00kie" && sr?.httpShouldHandleCookies == false && sr?.value(forHTTPHeaderField: "Sec-Fetch-Site") == "same-origin", "signed as the other Settings writes")
let sentBody = sr?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] }
check(sentBody == ["token": "k3y-\"quoted\""], "the body is {token}, the key as typed, JSON-escaped")
check(C.saveRequest(mac, slug: "../x", token: "k") == nil && C.saveRequest(mac, slug: "", token: "k") == nil, "no request for a slug the route would not match")
check(server.contains("const m = /^\\/api\\/svc\\/([a-z0-9-]+)(?:\\/(token|forget))?$/.exec(pathname);") && server.contains("return door.connect(body.token).then((st) => sendJson(res, st.refused ? 400 : 200, st));"), "the server's route: the same pattern, 400 when refused, 200 when saved")

section("D2b2: what the save answers")
func sv(_ st: Int, _ s: String) -> Conn.Saved { C.saved(status: st, data: Data(s.utf8)) }
check(sv(200, #"{"service":"Exa","connected":true,"held":true,"who":"dana"}"#) == .saved("Saved on your computer. Exa says it is for dana."), "saved, with the account the service names")
check(sv(200, #"{"service":"Exa","held":true,"who":"Team Ltd."}"#) == .saved("Saved on your computer. Exa says it is for Team Ltd."), "never two full stops")
check(sv(200, #"{"connected":true,"held":true,"who":null}"#) == .saved("Saved on your computer."), "saved, no account named")
check(sv(200, #"{"held":false}"#) == .refused(Conn.SaveWords.failed), "a 200 that holds nothing is not a save")
check(sv(400, #"{"held":false,"refused":"paste the token first"}"#) == .refused("Paste the token first."), "the door's refusal, said as a sentence")
check(sv(400, #"{"refused":"Exa did not accept that token: invalid key."}"#) == .refused("Exa did not accept that token: invalid key."), "a refusal that is already a sentence is kept")
check(sv(400, #"{"error":"we could not read that request"}"#) == .refused(Conn.SaveWords.failed), "a 400 with no refusal: nothing was changed")
check(sv(403, #"{"code":"remote_step_up","signInAgain":true,"error":"From a remote session ... on this page ..."}"#) == .refused(Conn.SaveWords.stepUp), "the step-up refusal in the phone's words (its sign-out is the app's, not the page's)")
check(sv(403, #"{"code":"remote_step_up","error":"From a remote session ..."}"#) == .refused(Conn.SaveWords.stepUpNone), "without signInAgain this sign-in has no second step: set one up, or at the computer")
check(!Conn.SaveWords.stepUp.contains("recent") && !Conn.SaveWords.stepUp.contains("authenticator"), "not 'recent' (the route is not time-bounded) and not only an authenticator (a second step may be text messages)")
check(sv(403, #"{"code":"remote_step_up_unavailable","error":"Kosmos+ is still starting on this computer, so it cannot check a remote sign-in yet. Try again in a minute."}"#) == .refused("Kosmos+ is still starting on this computer, so it cannot check a remote sign-in yet. Try again in a minute."), "the other step-up refusals in the board's words")
check(sv(500, "") == .refused(Conn.SaveWords.unsure) && sv(0, "") == .refused(Conn.SaveWords.unsure), "no answer or a server error: it may have been saved, so the phone says it cannot tell")
check(sv(302, "") == .refused(Conn.SaveWords.failed) && sv(404, #"{"error":"no such door"}"#) == .refused(Conn.SaveWords.failed), "a redirect or a missing door: nothing was changed")
// Review 3: the plain refusal really has no signInAgain, and its siblings do (the phone's two sentences rest on it).
func objectText(_ name: String) -> String {
    guard let a = server.range(of: "const " + name + " = Object.freeze({"), let b = server.range(of: "});", range: a.upperBound..<server.endIndex) else { return "" }
    return String(server[a.upperBound..<b.lowerBound])
}
check(!objectText("REMOTE_STEP_UP").isEmpty && !objectText("REMOTE_STEP_UP").contains("signInAgain"), "the plain step-up refusal carries no signInAgain")
check(objectText("REMOTE_STEP_UP_SIGNIN").contains("signInAgain: true") && objectText("REMOTE_STEP_UP_LOGOUT").contains("signInAgain: true"), "the sign-in-again refusals carry it")
check(server.contains("/^\\/api\\/svc\\/[a-z0-9-]+\\/token$/") && server.contains("code: 'remote_step_up',") && server.contains("Sign out of Kosmos+ on this page"), "the route is step-up gated, and the board's sentence names its own page (why the phone words it)")
check(repoText("engine/tokendoor.js").contains("if (t.length < (spec.minLength || 16)) return { ok: false, because: 'that is too short to be a token' };"), "the door refuses a short key itself (the phone does not pre-judge it)")

section("the sample")
let sample = got(Conn.sampleList) ?? []
check(sample.map(\.state) == [.saved, .unknown, .none, .saved] && sample.count == 4, "one of each state, both kinds")
check(sample.map(\.takesKey) == [false, false, false, true], "in the sample only the search door takes a key")

print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
