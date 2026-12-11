import Foundation
import CryptoKit

// kosmos#9727, a hand-run check: the iPhone app's sign-in conversation with the real Kosmos+ sign-in server, with the
// app's own request bodies and its own reading of each answer (SignInLogic.swift), and no simulator. It proves what the
// UI tests on sample data cannot: that the server accepts what this app sends and that this app understands what comes
// back. It does not prove the screens. The sign-in requests are sent as SignInClient.post sends them (that file needs
// UIKit); the sign-out is the app's own request, sent on this same session (the app sends it from its account screen).
// A TEST account only. No code, token or key is printed. A refusal's own sentence from the server is (one line,
// capped).
// One difference from the app that the server could see: the User-Agent is this Mac program's, not the iOS app's.
setvbuf(stdout, nil, _IOLBF, 0)   // each line as it happens, also into a pipe: the wait for the email is minutes
// Stopped by the script (TERM): end at once and say nothing, so no verdict follows the script's own STOPPED line.
signal(SIGTERM) { _ in _exit(143) }
signal(SIGINT) { _ in _exit(130) }
signal(SIGHUP) { _ in _exit(129) }
signal(SIGQUIT) { _ in _exit(131) }
func env(_ k: String) -> String { ProcessInfo.processInfo.environment[k] ?? "" }
func step(_ s: String) { print("signin-live: " + s) }
final class Fired: @unchecked Sendable {   // set on the watchdog's queue, read on the main one
    private let lock = NSLock(); private var on = false
    func set() { lock.lock(); on = true; lock.unlock() }
    var value: Bool { lock.lock(); defer { lock.unlock() }; return on }
}

// A run that fails after it was signed in still ends its session, as well as it can in 5 s, so a red run leaves no
// working session behind either. A run stopped by a signal cannot do this (see the handlers above).
// Unsafe by the compiler's rules, safe here: the steps run one after another, so it is never written while read.
nonisolated(unsafe) var liveSession: (URLSession, URLRequest)?
func fail(_ s: String) -> Never {
    print("FAIL  signin-live: " + s)
    if let (http, forget) = liveSession {
        let done = DispatchSemaphore(value: 0)
        let ended = Fired()
        http.dataTask(with: forget) { _, r, _ in
            if let code = (r as? HTTPURLResponse)?.statusCode, (200...299).contains(code) || code == 401 { ended.set() }
            done.signal()
        }.resume()
        _ = done.wait(timeout: .now() + 5)
        print("signin-live:    " + (ended.value ? "this run's session was ended" : "this run's session could NOT be ended: it stays signed in on the test account"))
    }
    exit(1)
}

guard let origin = URL(string: env("SIGNIN_LIVE_ORIGIN")), origin.scheme == "https", origin.host != nil else { fail("the server address is not an https address with a host (--origin)") }
let email = env("SIGNIN_LIVE_EMAIL")
step("server: \(origin.host ?? "?")")   // seen at once if --origin was mistyped: the proof and the session go there
let codeCmd = env("SIGNIN_LIVE_CODE_CMD"), anchor = env("SIGNIN_LIVE_ANCHOR"), otpFile = env("SIGNIN_LIVE_OTP_FILE")
// The authenticator is read into memory and its file removed at once (the script writes it just before starting this),
// so the secret is on disk for a moment only.
let otpText = (try? String(contentsOfFile: otpFile, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
try? FileManager.default.removeItem(atPath: otpFile)

let config = URLSessionConfiguration.ephemeral
config.timeoutIntervalForRequest = 15
config.httpCookieAcceptPolicy = .never
config.httpShouldSetCookies = false
// As the app: no redirect is followed. None of these calls expects one, and following it could carry a code or the
// session to another host; it would also let this check pass on an answer the app itself refuses.
final class RefuseRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
let http = URLSession(configuration: config, delegate: RefuseRedirects(), delegateQueue: nil)

// Why a request got no answer. Only "this Mac is offline or cannot find the server" is excused; a timeout, a refused
// TLS handshake or a broken answer can be the server's or the app's, so those are named and left to the reader.
func why(_ error: Error) -> String {
    guard let e = error as? URLError else { return "\(error)" }
    switch e.code {
    case .notConnectedToInternet, .cannotFindHost, .cannotConnectToHost: return "this Mac could not reach the server (URLError \(e.code.rawValue)); not the app's failure"
    default: return "URLError \(e.code.rawValue)"
    }
}

func post(_ path: String, _ body: [String: Any]) async -> (Int, Any?) {
    var request = URLRequest(url: origin.appendingPathComponent(path))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    guard let sent = try? JSONSerialization.data(withJSONObject: body) else { fail("the request to \(path) could not be written") }
    request.httpBody = sent
    let data: Data, response: URLResponse
    do { (data, response) = try await http.data(for: request) } catch { fail("no answer from \(path): \(why(error))") }
    guard let answer = response as? HTTPURLResponse else { fail("no answer from \(path): not an http answer") }
    return (answer.statusCode, try? JSONSerialization.jsonObject(with: data))
}

// The fetcher has its own time limit; this one is for a fetcher that hangs past it. 124 is "stopped here".
// Its answer goes to a file in the run's own folder, not a pipe: a pipe stays open while any program the fetcher
// started still runs, so reading it could wait past the limit. The file is removed as soon as it is read.
func run(_ cmd: String, _ args: [String], limit: TimeInterval) -> (Int32, String) {
    let path = env("SIGNIN_LIVE_WORK") + "/fetched"
    guard FileManager.default.createFile(atPath: path, contents: nil, attributes: [.posixPermissions: 0o600]),
          let out = FileHandle(forWritingAtPath: path) else { return (127, "") }
    defer { try? FileManager.default.removeItem(atPath: path) }
    let p = Process(); p.executableURL = URL(fileURLWithPath: cmd); p.arguments = args
    p.standardOutput = out; p.standardError = FileHandle.nullDevice; p.standardInput = FileHandle.nullDevice
    // The fetcher can print where the email landed after the code when this is set; the code alone is wanted here.
    var environment = ProcessInfo.processInfo.environment; environment["KOSMOS_SIGNIN_PLACEMENT"] = nil
    for k in environment.keys where k.hasPrefix("SIGNIN_LIVE_") { environment[k] = nil }   // it needs none of this run's own
    p.environment = environment
    do { try p.run() } catch { return (127, "") }
    let fired = Fired()
    let watchdog = DispatchWorkItem {
        fired.set()
        p.terminate()
        Thread.sleep(forTimeInterval: 3)
        if p.isRunning { kill(p.processIdentifier, SIGKILL) }   // a fetcher that ignores TERM
    }
    DispatchQueue.global().asyncAfter(deadline: .now() + limit, execute: watchdog)
    p.waitUntilExit(); watchdog.cancel(); try? out.close()
    // Ended by a signal: this limit's doing (124), or its own crash (125). Never read as a code.
    if p.terminationReason == .uncaughtSignal { return (fired.value ? 124 : 125, "") }
    let text = (try? String(contentsOfFile: path, encoding: .utf8)) ?? ""
    return (p.terminationStatus, text.trimmingCharacters(in: .whitespacesAndNewlines))
}

// RFC 6238, SHA1, 6 digits, 30 s: the standard Kosmos+ authenticator. The secret is read from a 0600 file.
func base32(_ s: String) -> Data? {
    let alphabet = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"); var bits = 0, value = 0; var out = Data()
    for ch in s.uppercased() where ch != "=" && !ch.isWhitespace {   // a secret filed in groups of four reads too
        guard let i = alphabet.firstIndex(of: ch) else { return nil }
        value = ((value << 5) | i) & 0x1fff; bits += 5   // only the low 13 bits are ever read
        if bits >= 8 { out.append(UInt8((value >> (bits - 8)) & 0xff)); bits -= 8 }
    }
    return out
}
func totp(_ secret: Data, at: Date) -> String {
    var counter = UInt64(at.timeIntervalSince1970 / 30).bigEndian
    let mac = Array(HMAC<Insecure.SHA1>.authenticationCode(for: Data(bytes: &counter, count: 8), using: SymmetricKey(data: secret)))
    let o = Int(mac[19] & 0x0f)
    let n = (UInt32(mac[o] & 0x7f) << 24) | (UInt32(mac[o + 1]) << 16) | (UInt32(mac[o + 2]) << 8) | UInt32(mac[o + 3])
    return String(format: "%06d", n % 1_000_000)
}
// The RFC's own vector, so a wrong code is never this function's doing: 59 s, the 8-digit answer's last six.
guard totp(Data("12345678901234567890".utf8), at: Date(timeIntervalSince1970: 59)) == "287082" else { fail("the authenticator code function is wrong (RFC 6238 vector)") }

let key = SignIn.DeviceKey.software(P256.Signing.PrivateKey())
let name = "iPhone"

// The authenticator is read BEFORE anything is sent, so one this check cannot use costs no email and no code.
guard let text = otpText, !text.isEmpty else { fail("no authenticator file") }
var secretText = text
if text.hasPrefix("otpauth://") {
    let items = URLComponents(string: text)?.queryItems ?? []
    func item(_ n: String) -> String? { items.first(where: { $0.name == n })?.value }
    // Only the standard Kosmos+ kind is computed here; another kind would give a wrong code that reads as the app's.
    guard (item("algorithm") ?? "SHA1").uppercased() == "SHA1", (item("digits") ?? "6") == "6", (item("period") ?? "30") == "30" else {
        fail("the authenticator filed for this account is not SHA1, 6 digits, 30 s, which is all this check computes")
    }
    secretText = item("secret") ?? ""
}
guard let secret = base32(secretText), !secret.isEmpty else { fail("the authenticator filed for this account is not one this check reads") }

step("1. start: asking Kosmos+ to email a code")
let (s1, j1) = await post(SignIn.startPath, SignIn.startBody(email: email, deviceID: key.id, deviceName: name))
if !(200..<300).contains(s1), let whose = notTheApps(s1) { fail("start answered \(s1): \(whose)") }
guard (200..<300).contains(s1) else { fail("start answered \(s1): \(SignIn.refusal((j1 as? [String: Any])?["error"]) ?? "no sentence")") }
if SignIn.companySignInRequired(json: j1) { fail("start says a company sign-in is required for this test account") }
step("   start answered \(s1); a code is on its way")

// Read with the app's own SignIn.code, as a person's typing is.
let (rc, fetched) = run(codeCmd, ["code", email, anchor, "180"], limit: 200)
guard rc == 0 else {
    switch rc {
    case 2: fail("the code fetcher refused what it was asked (exit 2: an address it does not list, or its own setup); not the app's failure")
    case 127: fail("the code fetcher could not be run (\(codeCmd)); not the app's failure")
    case 125: fail("the code fetcher crashed (ended by a signal); not the app's failure")
    case 124: fail("the code fetcher was stopped after 200 s without an answer; this is the fetcher or the email, not the app")
    default: fail("the emailed code did not arrive in time (fetcher exit \(rc)); this is the fetcher or the email, not the app")
    }
}
guard let code = SignIn.code(fetched) else { fail("the fetcher answered, but not with six digits; this is the fetcher, not the app") }
step("2. the emailed code arrived (6 digits, not shown)")

step("3. verify: the code, signed with this run's device key")
let body: [String: Any]
do { body = try SignIn.verifyBody(email: email, code: code, deviceName: name, key: key) } catch { fail("the app could not build the verify request: \(error)") }
let (s2, j2) = await post(SignIn.verifyPath, body)
var answer = SignIn.answer(status: s2, json: j2)
// A limit or a server error is the server's, whatever sentence comes with it.
func notTheApps(_ status: Int) -> String? {
    if status == 429 { return "the server's limit on tries (too many runs close together); wait and run again. Not the app's failure" }
    if status >= 500 { return "a server error (\(status)); not the app's failure" }
    return nil
}
func say(_ a: SignIn.Answer) -> String {
    switch a {
    case .signedIn(let s): return "signed in (device \(s.deviceStatus.rawValue), a computer connected: \(s.hasComputer), a match code: \(s.matchCode != nil))"
    case .second(let kind, _, _): return "a second step is asked for (\(kind))"
    case .needsSetup(_, let sms): return "a second step must be set up first (texts possible: \(sms))"
    case .refused(let m, let proof): return "refused (\(m ?? "no sentence"); device key refused: \(proof))"
    case .unknown: return "an answer this app does not understand"
    case .needsTerms: return "terms must be agreed first"
    }
}
// Wherever an answer is "signed in", its session is remembered at once, so every FAIL after it can end it.
func remember(_ a: SignIn.Answer) {
    if case .signedIn(let s) = a, !s.token.isEmpty { liveSession = (http, Account.forgetRequest(coordinator: origin, session: s.token)) }
}
remember(answer)
step("   verify answered \(s2): the app reads it as: \(say(answer))")
if case .refused = answer, let whose = notTheApps(s2) { fail("verify answered \(s2): \(whose)") }
if case .refused(_, let proof) = answer, !proof {
    fail("verify was refused (the server's sentence is on the line above). It is the app's, unless the code itself was old: the fetcher can hand over an earlier code when the new one is late. One more run after a minute tells the two apart")
}

if case .second(let kind, let challenge, _) = answer {
    guard kind == "totp" else { fail("the second step is \(kind), which this check cannot answer (it only has an authenticator); not the app's failure") }
    // A code sent in the last seconds of its 30 can arrive in the next step and be refused: wait for a fresh one.
    let left = 30 - Int(Date().timeIntervalSince1970) % 30
    if left < 5 { try? await Task.sleep(nanoseconds: UInt64(left) * 1_000_000_000 + 500_000_000) }
    step("4. second: the authenticator's code (kind \(kind), not shown)")
    let (s3, j3) = await post(SignIn.secondPath, SignIn.secondBody(challenge: challenge, code: totp(secret, at: Date())))
    answer = SignIn.answer(status: s3, json: j3)
    remember(answer)
    step("   second answered \(s3): the app reads it as: \(say(answer))")
    if case .refused = answer, let whose = notTheApps(s3) { fail("second answered \(s3): \(whose)") }
    if case .refused = answer {
        fail("the second step was refused (the server's sentence is on the line above). It is the app's, unless the code was already used (a code is good once, so another run in the same 30 s spends it), the filed authenticator is not the account's, or this Mac's clock is off. One more run after a minute tells the two apart")
    }
} else if case .signedIn = answer {
    // Every run signs with a new device key, so no device is trusted, and an authenticator is filed for the account (the
    // script requires that): a sign-in that skipped it is the failure this check exists to catch.
    fail("signed in without the authenticator being asked for, on an account that has one")
}

if case .refused(_, let proof) = answer, proof { fail("the server refused the device key's proof, which is the app's own signing (see the line above)") }
guard case .signedIn(let session) = answer else { fail("the conversation did not end signed in: \(say(answer))") }

step("5. the session is used: asking Kosmos+ who this is")
var me = URLRequest(url: origin.appendingPathComponent(SignIn.mePath))
me.cachePolicy = .reloadIgnoringLocalCacheData   // as the app asks it; asked three times here, each must be the server's own answer
me.setValue("Bearer " + session.token, forHTTPHeaderField: "Authorization")
let data: Data, response: URLResponse
do { (data, response) = try await http.data(for: me) } catch { fail("no answer from \(SignIn.mePath): \(why(error))") }
guard let got = response as? HTTPURLResponse else { fail("no answer from \(SignIn.mePath): not an http answer") }
if let whose = notTheApps(got.statusCode) { fail("\(SignIn.mePath) answered \(got.statusCode): \(whose)") }
let json = try? JSONSerialization.jsonObject(with: data)
let who = SignIn.accountEmail(status: got.statusCode, json: json)
guard who?.lowercased() == email.lowercased() else { fail("the session's account address differs from the one typed, or was not given (status \(got.statusCode))") }
let allow = SignIn.allowRead(status: got.statusCode, json: json)
var allowWords = "unknown"
if case .status(let d, _, let has) = allow { allowWords = "device \(d.rawValue), a computer connected: \(has)" } else if case .ended = allow { allowWords = "ended" }
step("   the account is the one that signed in; the app reads the Allow as: \(allowWords)")

// Control: the same question with the session's own token, one character changed in the middle of its last part (its
// signature, in today's prefix.payload.signature form), must be refused. The prefix and the shape are kept, so it is
// the check of the token itself that refuses it, not a reader that never got that far.
var parts = session.token.components(separatedBy: ".")
var lastPart = Array(parts[parts.count - 1])
guard lastPart.count >= 3 else { fail("control: the token's last part is too short to change") }
let at = lastPart.count / 2
// Swapped for another character the part already holds, so the token keeps its own alphabet.
guard let other = lastPart.first(where: { $0 != lastPart[at] }) else { fail("control: the token's last part is one repeated character") }
lastPart[at] = other
parts[parts.count - 1] = String(lastPart)
let wrong = parts.joined(separator: ".")
guard wrong != session.token, wrong.count == session.token.count else { fail("control: could not make a different token") }
var bad = URLRequest(url: origin.appendingPathComponent(SignIn.mePath))
bad.cachePolicy = .reloadIgnoringLocalCacheData
bad.setValue("Bearer " + wrong, forHTTPHeaderField: "Authorization")
let r2: URLResponse
do { (_, r2) = try await http.data(for: bad) } catch { fail("no answer to the control: \(why(error))") }
guard let badGot = r2 as? HTTPURLResponse else { fail("no answer to the control: not an http answer") }
if let whose = notTheApps(badGot.statusCode) { fail("the control was answered \(badGot.statusCode): \(whose)") }
guard SignIn.allowRead(status: badGot.statusCode, json: nil) == .ended else { fail("control: a token one character off was answered \(badGot.statusCode), not the 401 the app reads as signed out") }
step("   control: a token one character off is refused (\(badGot.statusCode))")

// The run's session is ended as the app's Sign out ends one, so runs do not pile up working sessions on the account;
// the same token must then be refused, which is the control once more with the real token.
step("6. signing out: the app's own sign-out request")
let forget = Account.forgetRequest(coordinator: origin, session: session.token)
let r4: URLResponse
do { (_, r4) = try await http.data(for: forget) } catch { fail("no answer to sign-out: \(why(error))") }
let forgot = (r4 as? HTTPURLResponse)?.statusCode ?? 0
// The app also takes a 401 as signed out (nothing left to end); here the session was just shown working, so only a
// plain success is the sign-out doing its job.
if let whose = notTheApps(forgot) { fail("sign-out was answered \(forgot): \(whose)") }
guard (200...299).contains(forgot), Account.forgetAnswer(status: forgot) == .signOutHere else { fail("sign-out was answered \(forgot), not a success") }
liveSession = nil
step("   sign-out answered \(forgot)")
let r3: URLResponse
do { (_, r3) = try await http.data(for: me) } catch { fail("no answer after sign-out: \(why(error))") }
let after = (r3 as? HTTPURLResponse)?.statusCode ?? 0
if (200...299).contains(after) { fail("after sign-out the session still works (status \(after)); the sign-out did not end it") }
if let whose = notTheApps(after) { fail("after sign-out the question was answered \(after): \(whose)") }
guard SignIn.allowRead(status: after, json: nil) == .ended else { fail("after sign-out the question was answered \(after), which the app does not read as signed out (it reads only 401 so)") }
step("   the signed-out session is refused (\(after))")

print("PASS  signin-live: start, emailed code, verify, the second step, a working session and sign-out (\(allowWords)), against \(origin.host ?? "?")")
