import Foundation
import Security
import CryptoKit
import ImageIO
import CoreGraphics
import UniformTypeIdentifiers
import JavaScriptCore
import UserNotifications

// Tests for the iOS app's UIKit-free logic (#718), compiled for macOS together
// with the app files run.sh lists and run on a Mac:
// there is no iOS simulator runtime on the build box, so XCTest cannot run.
// Run with ios/LogicTests/run.sh. It prints every case and ends with one
// verdict line; a missing verdict means the run did not finish.

// Line-buffered, so a crash mid-run still shows every case printed before it.
setvbuf(stdout, nil, _IOLBF, 0)

var passed = 0
var failed = 0

func check(_ cond: @autoclosure () -> Bool, _ name: String, line: Int = #line) {
    if cond() {
        passed += 1
        print("  ok   \(name)")
    } else {
        failed += 1
        print("  FAIL \(name) (line \(line))")
    }
}

func section(_ name: String) { print(name) }

let coordinator = URL(string: "https://login.kosmosplus.com")!

// WebKit hands a posted object over as Foundation types; build bodies the same way.
func jsonBody(_ json: String) -> Any {
    try! JSONSerialization.jsonObject(with: Data(json.utf8), options: [.fragmentsAllowed])
}

// MARK: - Origin gate

section("origin gate")
func trusted(_ main: Bool, _ scheme: String, _ host: String, _ port: Int) -> Bool {
    PushBridge.isTrustedSender(isMainFrame: main, scheme: scheme, host: host, port: port, coordinator: coordinator)
}
check(trusted(true, "https", "login.kosmosplus.com", 0), "main frame, coordinator origin, default port: accepted")
check(trusted(true, "https", "login.kosmosplus.com", 443), "explicit 443 is the same origin: accepted")
check(trusted(true, "HTTPS", "LOGIN.kosmosplus.com", 0), "case differences: accepted")
check(!trusted(false, "https", "login.kosmosplus.com", 0), "a subframe on the coordinator origin: refused")
check(!trusted(true, "http", "login.kosmosplus.com", 0), "plain http: refused")
check(!trusted(true, "http", "login.kosmosplus.com", 443), "http on 443 is not https: refused")
check(!trusted(true, "https", "login.kosmosplus.com.evil.example", 0), "suffix lookalike: refused")
check(!trusted(true, "https", "evil-login.kosmosplus.com", 0), "sibling subdomain: refused")
check(!trusted(true, "https", "kosmosplus.com", 0), "parent domain: refused")
check(!trusted(true, "https", "login.kosmosplus.com", 8443), "another port: refused")
check(!trusted(true, "https", "", 0), "empty host: refused")
check(!trusted(true, "file", "", 0), "file URL: refused")

// MARK: - Message parse

section("session message parse")
check(PushBridge.parseSessionMessage(jsonBody(#"{"token":"KST1.abc"}"#)) == .signedIn("KST1.abc"), "{token: string} is a sign-in")
check(PushBridge.parseSessionMessage(jsonBody(#"{"token":null}"#)) == .signedOut, "{token: null} is a sign-out")
check(PushBridge.parseSessionMessage(jsonBody(#"{}"#)) == nil, "no token key: refused")
check(PushBridge.parseSessionMessage(jsonBody(#"{"token":""}"#)) == nil, "empty token: refused")
check(PushBridge.parseSessionMessage(jsonBody(#"{"token":5}"#)) == nil, "numeric token: refused")
check(PushBridge.parseSessionMessage(jsonBody(#""KST1.abc""#)) == nil, "bare string body: refused")
check(PushBridge.parseSessionMessage(jsonBody(#"["KST1.abc"]"#)) == nil, "array body: refused")

// MARK: - Device token

section("device token hex")
check(PushBridge.hexToken(Data([0x0a, 0xff, 0x00])) == "0aff00", "lowercase, zero padded")
let token32 = Data((0..<32).map { UInt8($0 * 7 & 0xff) })
let hex32 = PushBridge.hexToken(token32)
check(hex32.count == 64 && hex32.allSatisfy { "0123456789abcdef".contains($0) }, "32 bytes -> 64 lowercase hex chars (the server's minimum)")

// MARK: - Environment

section("aps environment")
func profile(_ env: String?) -> Data {
    var ents = "<key>application-identifier</key><string>T.io.kosmos.app</string>"
    if let env = env { ents += "<key>aps-environment</key><string>\(env)</string>" }
    let xml = """
    <?xml version="1.0" encoding="UTF-8"?>
    <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
    <plist version="1.0"><dict><key>Name</key><string>p</string>
    <key>Entitlements</key><dict>\(ents)</dict></dict></plist>
    """
    // A CMS envelope around the plist, as in a real embedded.mobileprovision.
    return Data([0x30, 0x82, 0x1f, 0x00, 0x06, 0x09]) + Data(xml.utf8) + Data([0xa0, 0x82, 0x00, 0xff])
}
check(PushBridge.environment(isSimulator: true, provisioningProfile: nil) == .sandbox, "simulator: sandbox")
check(PushBridge.environment(isSimulator: true, provisioningProfile: profile("production")) == .sandbox, "simulator wins over a profile: sandbox")
check(PushBridge.environment(isSimulator: false, provisioningProfile: nil) == .production, "no profile (App Store install): production")
check(PushBridge.environment(isSimulator: false, provisioningProfile: profile("development")) == .sandbox, "development profile: sandbox")
check(PushBridge.environment(isSimulator: false, provisioningProfile: profile("production")) == .production, "production profile: production")
check(PushBridge.apsEnvironment(inProfile: profile(nil)) == nil, "profile without push: no aps-environment read")
check(PushBridge.apsEnvironment(inProfile: Data([1, 2, 3])) == nil, "garbage profile: nothing read, no crash")

// MARK: - Requests

section("register / unregister requests")
let reg = PushBridge.registerRequest(coordinator: coordinator, session: "KST1.s", token: hex32, bundleID: "io.kosmos.app", environment: .sandbox)
check(reg.url?.absoluteString == "https://login.kosmosplus.com/v1/push/apns/register", "register URL is the coordinator origin + /v1/push/apns/register")
check(reg.httpMethod == "POST", "register is a POST")
check(reg.value(forHTTPHeaderField: "Authorization") == "Bearer KST1.s", "register carries the Bearer session")
check(reg.value(forHTTPHeaderField: "Content-Type") == "application/json", "register is JSON")
check(reg.httpShouldHandleCookies == false, "register sends no cookies")
let regBody = (try? JSONSerialization.jsonObject(with: reg.httpBody ?? Data())) as? [String: String]
check(regBody == ["token": hex32, "bundle_id": "io.kosmos.app", "environment": "sandbox"], "register body is exactly {token, bundle_id, environment}")
let unreg = PushBridge.unregisterRequest(coordinator: coordinator, session: "KST1.s", token: hex32)
check(unreg.url?.absoluteString == "https://login.kosmosplus.com/v1/push/apns/unregister", "unregister URL")
check(unreg.value(forHTTPHeaderField: "Authorization") == "Bearer KST1.s", "unregister carries the Bearer session")
let unregBody = (try? JSONSerialization.jsonObject(with: unreg.httpBody ?? Data())) as? [String: String]
check(unregBody == ["token": hex32], "unregister body is exactly {token}")
let slashed = PushBridge.registerRequest(coordinator: URL(string: "https://login.kosmosplus.com/")!, session: "s", token: hex32, bundleID: "b", environment: .production)
check(slashed.url?.absoluteString == "https://login.kosmosplus.com/v1/push/apns/register", "a trailing slash on the origin does not double up")

section("notification tap target")
func tapURL(_ info: [AnyHashable: Any]) -> String? {
    PushBridge.boardURL(fromNotification: info, coordinator: coordinator)?.absoluteString
}
check(tapURL(["address": "hers.kosmosplus.com"]) == "https://hers.kosmosplus.com/", "a Mac address opens that board over https")
check(tapURL(["address": "Hers.KosmosPlus.com"]) == "https://hers.kosmosplus.com/", "case is normalised")
check(tapURL(["address": "my-mac-2.kosmosplus.com"]) == "https://my-mac-2.kosmosplus.com/", "hyphens and digits inside a label: accepted")
check(tapURL([:]) == nil, "no address: nothing opens")
check(tapURL(["address": NSNull()]) == nil, "null address: nothing opens")
check(tapURL(["address": 5]) == nil, "non-string address: nothing opens")
check(tapURL(["address": "evil.example.com"]) == nil, "another domain: refused")
check(tapURL(["address": "hers.kosmosplus.com.evil.example"]) == nil, "suffix lookalike: refused")
check(tapURL(["address": "evilkosmosplus.com"]) == nil, "glued lookalike: refused")
check(tapURL(["address": "kosmosplus.com"]) == nil, "bare relay domain: refused")
check(tapURL(["address": ".kosmosplus.com"]) == nil, "empty label: refused")
check(tapURL(["address": "a.b.kosmosplus.com"]) == nil, "two labels deep: refused")
check(tapURL(["address": "hers.kosmosplus.com/steal"]) == nil, "a path: refused")
check(tapURL(["address": "hers.kosmosplus.com:8443"]) == nil, "a port: refused")
check(tapURL(["address": "https://hers.kosmosplus.com"]) == nil, "a full URL: refused")
check(tapURL(["address": "u@hers.kosmosplus.com"]) == nil, "userinfo: refused")
check(tapURL(["address": "-hers.kosmosplus.com"]) == nil, "leading hyphen: refused")
check(tapURL(["address": "hers-.kosmosplus.com"]) == nil, "trailing hyphen: refused")
check(tapURL(["address": String(repeating: "a", count: 64) + ".kosmosplus.com"]) == nil, "64-char label: refused")
check(tapURL(["address": String(repeating: "a", count: 63) + ".kosmosplus.com"]) != nil, "63-char label: accepted")
check(tapURL(["address": "h\u{0435}rs.kosmosplus.com"]) == nil, "non-ASCII lookalike letter: refused")
check(tapURL(["address": "xn--hrs-8cd.kosmosplus.com"]) == nil, "punycode label: refused")
check(tapURL(["address": "evil-kosmosplus.com"]) == nil, "hyphen-glued lookalike: refused")
check(tapURL(["address": "hers.kosmosplus.com.evil.com"]) == nil, "relay domain as a subdomain of another: refused")
check(tapURL(["address": ""]) == nil, "empty string: refused")
check(tapURL(["address": "hers.kosmosplus.com."]) == nil, "trailing dot: refused")
check(tapURL(["address": "javascript:alert(1)//.kosmosplus.com"]) == nil, "script scheme smuggled in the label: refused")
check(tapURL(["address": "hers.kosmosplus.com", "url": "https://evil.example.com/"]) == "https://hers.kosmosplus.com/", "other payload fields never steer navigation")
check(tapURL(["address": "login.kosmosplus.com"]) == nil, "the coordinator's own host is not a Mac: refused")
check(tapURL(["address": "\u{212A}ate.kosmosplus.com"]) == nil, "a non-ASCII letter that lowercases to ASCII (Kelvin sign): refused")
check(PushBridge.relayDomain(ofCoordinatorHost: "login.kosmosplus.com") == "kosmosplus.com", "relay domain is the coordinator host minus its first label")
check(PushBridge.relayDomain(ofCoordinatorHost: "kosmosplus.com") == nil, "a two-label coordinator host yields no relay domain")
check(PushBridge.relayDomain(ofCoordinatorHost: "login..com") == nil, "an empty label yields no relay domain")
check(PushBridge.boardURL(fromNotification: ["address": "hers.kosmosplus.com"], coordinator: URL(string: "https://kosmosplus.com")!) == nil, "a misconfigured coordinator origin refuses every tap")
check(PushBridge.boardURL(fromNotification: ["address": "hers.example.org"], coordinator: URL(string: "https://login.example.org")!)?.absoluteString == "https://hers.example.org/", "repointing the coordinator origin repoints the tap domain with it")

section("tap deep link to the agent (kosmos#718, agreed with Kano)")
check(tapURL(["address": "hers.kosmosplus.com", "session": "leo"]) == "https://hers.kosmosplus.com/?tab=detail&agent=leo", "a plain session opens that agent")
check(tapURL(["address": "hers.kosmosplus.com", "session": "release-notes_2"]) == "https://hers.kosmosplus.com/?tab=detail&agent=release-notes_2", "hyphens, underscores and digits: kept")
check(tapURL(["address": "hers.kosmosplus.com"]) == "https://hers.kosmosplus.com/", "no session: the board home")
for bad in ["", "Leo", "leo.x", "a/b", "../x", "leo?tab=settings", "leo&agent=x", "leo#x", "http://evil", "leo%2Fx", "le o", "l\u{0435}o", "-leo", "_leo", String(repeating: "a", count: 65)] {
    check(tapURL(["address": "hers.kosmosplus.com", "session": bad]) == "https://hers.kosmosplus.com/", "session \(bad.debugDescription.prefix(24)): refused, the board home")
}
check(tapURL(["address": "hers.kosmosplus.com", "session": String(repeating: "a", count: 64)]) != "https://hers.kosmosplus.com/", "a 64-character session: accepted (control)")
check(tapURL(["address": "hers.kosmosplus.com", "session": "a"]) == "https://hers.kosmosplus.com/?tab=detail&agent=a", "a 1-character session: accepted (the length is deliberately wider than NAME_RE)")
check(tapURL(["address": "hers.kosmosplus.com", "session": 7]) == "https://hers.kosmosplus.com/", "a non-string session: the board home")
check(tapURL(["address": "hers.kosmosplus.com", "session": NSNull()]) == "https://hers.kosmosplus.com/", "session null (the coordinator's value for an invalid one, kosmos-relay #113): the board home")
check(tapURL(["address": "evil.example.com", "session": "leo"]) == nil, "a good session cannot rescue a bad address")

section("shell: a page that failed to load")
// kosmos#9101 review: the board's theme words, and only those.
check(Shell.boardTheme("dark") == .dark && Shell.boardTheme("light") == .light && Shell.boardTheme("system") == .system, "the board's three theme words")
check(Shell.boardTheme("Dark") == nil && Shell.boardTheme("blue") == nil && Shell.boardTheme(1) == nil && Shell.boardTheme(nil) == nil, "CONTROL: any other body is ignored")
check(Shell.loadFailure(domain: NSURLErrorDomain, code: NSURLErrorNotConnectedToInternet) == .offline, "no internet: offline")
check(Shell.loadFailure(domain: NSURLErrorDomain, code: NSURLErrorNetworkConnectionLost) == .unreachable, "connection lost: unreachable (the phone may still be online)")
check(Shell.loadFailure(domain: NSURLErrorDomain, code: NSURLErrorCannotConnectToHost) == .unreachable, "cannot connect: unreachable")
check(Shell.loadFailure(domain: NSURLErrorDomain, code: NSURLErrorTimedOut) == .unreachable, "timed out: unreachable")
check(Shell.loadFailure(domain: NSURLErrorDomain, code: NSURLErrorServerCertificateUntrusted) == .unreachable, "bad certificate: unreachable")
check(Shell.loadFailure(domain: NSURLErrorDomain, code: NSURLErrorCancelled) == nil, "a cancelled load is not a failure page")
check(Shell.loadFailure(domain: "WebKitErrorDomain", code: 102) == nil, "a load handed to Safari is not a failure page")
check(Shell.loadFailure(domain: "WebKitErrorDomain", code: 204) == nil, "media handled by a plug-in is not a failure page")
check(Shell.loadFailure(domain: NSURLErrorDomain, code: NSURLErrorFileDoesNotExist) == .other, "anything else: other")
check(Shell.loadFailure(domain: "SomeDomain", code: 1) == .other, "another domain: other")

section("shell: which end did not answer (#718 state 2)")
func failed(_ code: Int, _ host: String?) -> Shell.LoadFailure? {
    Shell.loadFailure(domain: NSURLErrorDomain, code: code, failingHost: host, coordinator: coordinator)
}
check(failed(NSURLErrorTimedOut, "leo.kosmosplus.com") == .macUnreachable, "a Mac's own address timing out: the Mac is not answering")
check(failed(NSURLErrorCannotConnectToHost, "Leo.KosmosPlus.com") == .macUnreachable, "a Mac's address in any case: the Mac")
check(failed(NSURLErrorSecureConnectionFailed, "leo.kosmosplus.com") == .macUnreachable, "a failed secure connection to a Mac: the Mac")
check(failed(NSURLErrorTimedOut, "login.kosmosplus.com") == .unreachable, "the coordinator timing out: Kosmos+, not a Mac")
check(failed(NSURLErrorTimedOut, "example.com") == .unreachable, "another host: Kosmos+ wording, never a Mac")
check(failed(NSURLErrorTimedOut, "a.b.kosmosplus.com") == .unreachable, "two labels deep is not a Mac's address")
check(failed(NSURLErrorTimedOut, nil) == .unreachable, "no failing address: Kosmos+ wording")
check(failed(NSURLErrorNetworkConnectionLost, "leo.kosmosplus.com") == .macUnreachable, "a Mac dropping the connection: the Mac")
check(failed(NSURLErrorServerCertificateUntrusted, "leo.kosmosplus.com") == .unreachable, "a certificate error on a Mac means the Mac answered: not asleep")
check(failed(NSURLErrorServerCertificateHasBadDate, "leo.kosmosplus.com") == .unreachable, "an expired Mac certificate: the Mac answered")
check(failed(NSURLErrorBadServerResponse, "leo.kosmosplus.com") == .unreachable, "a bad response from a Mac: it answered")
check(failed(NSURLErrorCannotFindHost, "leo.kosmosplus.com") == .unreachable, "a DNS failure is the phone's lookup, not the Mac asleep")
check(failed(NSURLErrorNotConnectedToInternet, "leo.kosmosplus.com") == .offline, "the phone offline stays offline, whichever address")
check(failed(NSURLErrorCancelled, "leo.kosmosplus.com") == nil, "a cancelled load on a Mac is still not a failure page")
check(!Shell.retriesOnShow(failure: .macUnreachable, online: true, alreadyRetried: false), "a Mac not answering is not auto-retried as if the phone came back online")

section("shell: where a link goes")
let reserved9028 = Download.reservedLabels
let mine = Shell.Known(own: ["hers.kosmosplus.com"], listRead: true, reserved: reserved9028, pages: [URL(string: "https://other.kosmosplus.com/")!])
func link(_ s: String, _ o: Shell.Origin = .tapped, _ k: Shell.Known = mine) -> Shell.LinkDecision { Shell.linkDecision(for: URL(string: s)!, coordinator: coordinator, origin: o, known: k) }
// kosmos#9028: an address that only looks like a computer's goes to Safari.
let board9028 = URL(string: "https://hers.kosmosplus.com/")!
let signIn9028 = URL(string: "https://login.kosmosplus.com/signin")!
let every9028: [Shell.Origin] = [.tapped, .newWindow, .pageFlow, .history]
func known9028(own: Set<String> = [], read: Bool = false, pages: [URL] = [], shown: Set<String> = []) -> Shell.Known {
    Shell.Known(own: own, listRead: read, reserved: reserved9028, pages: pages, shown: shown)
}
for label in reserved9028.sorted() where label != "login" {
    let h = label + ".kosmosplus.com"
    for o in every9028 {
        check(link("https://" + h + "/agent/x", o) == .external, "a name Kosmos+ keeps (" + label + "): Safari")
        check(link("https://" + h + "/", o, known9028(own: [h], pages: [signIn9028, URL(string: "https://" + h + "/")!], shown: [h])) == .external, "and whatever else would let it in: " + label)
    }
}
check(reserved9028.contains("community"), "the community is one of them")
for o in every9028 {
    let out: Shell.LinkDecision = o == .history ? .block : .external   // a step back never opens Safari on a computer
    check(link("https://stranger.kosmosplus.com/", o) == out, "a computer that is not the person's: Safari")
    check(link("https://stranger.kosmosplus.com/", o, known9028(pages: [board9028])) == out, "and before the list is read, from a board")
    check(link("https://stranger.kosmosplus.com/", o, known9028(own: ["hers.kosmosplus.com"], read: true, pages: [signIn9028])) == out, "and from a Kosmos+ page once the list is read")
    check(link("https://hers.kosmosplus.com/x", o, known9028(pages: [board9028])) == .inApp, "the page showing stays in, list read or not (a reload too)")
    check(link("https://hers.kosmosplus.com/x", o, known9028(own: ["hers.kosmosplus.com"], read: true)) == .inApp, "the person's own computer with no page showing")
    check(link("https://new-mac.kosmosplus.com/", o, known9028(pages: [signIn9028])) == .inApp, "where a Kosmos+ page sends it before the list is read")
    check(link("https://new-mac.kosmosplus.com/", o, known9028(pages: [URL(string: "http://login.kosmosplus.com/")!])) == out, "not from a plain http page of that name")
    check(link("https://new-mac.kosmosplus.com/", o, known9028()) == out, "no page and not the person's: Safari")
    check(link("https://evil.example.com/", o, known9028(own: ["evil.example.com"], pages: [URL(string: "https://evil.example.com/")!], shown: ["evil.example.com"])) == .external, "another site is never in the app")
}
check(link("https://was-shown.kosmosplus.com/", .history, known9028(read: true, pages: [board9028], shown: ["was-shown.kosmosplus.com"])) == .inApp, "back to a page that was shown")
for o in [Shell.Origin.tapped, .newWindow, .pageFlow] { check(link("https://was-shown.kosmosplus.com/", o, known9028(read: true, pages: [board9028], shown: ["was-shown.kosmosplus.com"])) == .external, "shown once is not a reason for a link") }
check(link("https://stranger.kosmosplus.com/", .history, known9028(read: true, pages: [board9028], shown: ["was-shown.kosmosplus.com"])) == .block, "a redirect of a back step to a stranger: nothing opens")
// The bookkeeping.
func trail9028(_ steps: (inout Shell.LinkTrail) -> Void) -> Shell.LinkTrail { var t = Shell.LinkTrail(); steps(&t); return t }
func knows9028(_ t: Shell.LinkTrail, _ addresses: [String] = []) -> Shell.Known { t.known(addresses: addresses, connected: nil, remembered: nil, reserved: reserved9028) }
let macC9028 = URL(string: "https://c.kosmosplus.com/")!
check(knows9028(trail9028 { $0.letIn(signIn9028) }).pages == [signIn9028], "a page on its way is one a redirect leaves")
check(knows9028(trail9028 { $0.committed(signIn9028); $0.letIn(macC9028) }).pages == [signIn9028, macC9028], "and so is the page still on screen")
check(link("https://d.kosmosplus.com/", .tapped, knows9028(trail9028 { $0.committed(signIn9028); $0.letIn(macC9028) })) == .inApp, "Open on D while C hangs is judged by the Kosmos+ page on screen")
check(knows9028(trail9028 { $0.letIn(macC9028); $0.ended(macC9028) }).pages.isEmpty && knows9028(trail9028 { $0.letIn(macC9028); $0.ended(nil) }).pages.isEmpty, "a load that failed is not left behind")
check(knows9028(trail9028 { $0.letIn(macC9028); $0.letIn(signIn9028); $0.ended(macC9028) }).pages == [signIn9028], "a stopped load reported late does not clear the one that replaced it")
func newOne9028(_ s: String) -> Bool { Shell.mayBeNewComputer(URL(string: s)!, coordinator: coordinator, reserved: reserved9028) }
check(newOne9028("https://just-added.kosmosplus.com/x") && newOne9028("https://JUST-added.kosmosplus.com/"), "a computer-shaped address is worth a fresh list")
for s in ["https://community.kosmosplus.com/", "https://login.kosmosplus.com/", "https://evil.example.com/", "http://just-added.kosmosplus.com/", "https://just-added.kosmosplus.com:8443/", "https://a.b.kosmosplus.com/"] {
    check(!newOne9028(s), "not worth one: " + s)
}
let other9028 = URL(string: "https://start.example.org")!
check(!Shell.mayBeNewComputer(URL(string: "https://start.example.org/x")!, coordinator: other9028, reserved: reserved9028)
      && Shell.mayBeNewComputer(URL(string: "https://mac.example.org/x")!, coordinator: other9028, reserved: reserved9028), "Kosmos+ itself is never a computer, whatever its name")
check(knows9028(trail9028 { $0.letIn(signIn9028); $0.committed(macC9028) }).pages == [macC9028], "once the next page shows, the Kosmos+ page is no longer being left")
check(knows9028(trail9028 { $0.committed(macC9028) }).shown == ["c.kosmosplus.com"] && knows9028(trail9028 { $0.committed(nil) }).shown.isEmpty, "a page that shows is remembered for back")
check(knows9028(trail9028 { $0.opened(macC9028) }).own == ["c.kosmosplus.com"], "the page the app opened is let in before the list is read")
check(knows9028(trail9028 { $0.opened(macC9028); $0.committed(macC9028); $0.accountChanged() }).own.isEmpty && knows9028(trail9028 { $0.committed(macC9028); $0.accountChanged() }).shown.isEmpty, "another account forgets what the last one opened and saw")
check(!knows9028(Shell.LinkTrail()).listRead && knows9028(Shell.LinkTrail(), ["a.kosmosplus.com"]).listRead, "the list is read when it has computers")
check(Shell.LinkTrail().known(addresses: ["Hers.KosmosPlus.com", ""], connected: URL(string: "https://b.kosmosplus.com/"), remembered: "C.kosmosplus.com", reserved: []).own
      == ["hers.kosmosplus.com", "b.kosmosplus.com", "c.kosmosplus.com"], "own computers: the account's, the connected and the remembered, lowercased")
check(link("https://login.kosmosplus.com/signin") == .inApp, "the coordinator: in the app")
check(link("https://hers.kosmosplus.com/?tab=detail&agent=leo") == .inApp, "a Mac's board: in the app")
check(link("HTTPS://LOGIN.KOSMOSPLUS.COM/signin") == .inApp, "an uppercase scheme and host: still the coordinator")
check(link("https://billing.stripe.com/p/session/x") == .external, "tapped: Stripe's billing page goes to Safari")
check(link("https://billing.stripe.com/p/session/x", .newWindow) == .external, "a new window to Stripe: Safari")
check(link("https://checkout.stripe.com/c/pay/x", .pageFlow) == .external, "a redirect or script to another site: Safari (no third-party page inside the app)")
check(link("https://kosmosplus.com/help") == .external, "tapped: the marketing site goes to Safari (not a Mac, not the coordinator)")
check(link("https://evil.example.com/") == .external, "tapped: another site goes to Safari, never inside the app")
check(link("https://login.kosmosplus.com.evil.example/") == .external, "tapped: a lookalike of the coordinator goes to Safari")
check(link("https://a.b.kosmosplus.com/") == .external, "tapped: two labels deep is not a Mac")
check(link("http://login.kosmosplus.com/") == .external, "tapped plain http, even to Kosmos+: Safari, not the app")
check(link("http://login.kosmosplus.com/", .pageFlow) == .block, "a redirect to plain http: refused, never loaded in the app")
check(link("mailto:help@kosmosplus.com") == .external, "mail: the Mail app")
check(link("tel:+12145551234") == .external, "phone: the Phone app")
check(link("javascript:alert(1)") == .block, "javascript: refused")
check(link("javascript:alert(1)", .pageFlow) == .block, "javascript: refused in a flow too")
check(link("file:///etc/passwd") == .block, "file: refused")
check(link("data:text/html,hi") == .block, "data: refused (no data: downloads on the board today)")
check(link("blob:https://hers.kosmosplus.com/1234") == .block, "blob: refused (no blob: downloads on the board today)")
check(link("kosmos://open") == .block, "a custom scheme: refused")
check(link("about:blank", .pageFlow) == .inApp, "about:blank for the page's own use: allowed")
check(link("about:blank", .newWindow) == .block, "about:blank as a new window: refused (it would blank the board)")
check(link("about:srcdoc") == .block, "other about: pages refused")
check(link("sms:+12145551234") == .external, "text: the Messages app")
check(link("https://hers.kosmosplus.com/", .newWindow) == .inApp, "a new window to a Mac: in the one WebView")
check(link("http://evil.example.com/", .pageFlow) == .block, "a redirect to a third-party plain http page: refused")
check(link("https://hers.kosmosplus.com:8443/") == .external, "a Mac host with a port is not ours: Safari")
check(link("https://x@login.kosmosplus.com/") == .external, "the coordinator with a user part is not ours: Safari")
check(link("https://accounts.example-idp.com/other", .tapped) == .external, "tapped on OUR page: another site goes to Safari")
check(link("https://terms.example.org/tos", .newWindow) == .external, "a new window to another site: Safari")
check(link("http://accounts.example-idp.com/", .tapped) == .external, "plain http tapped: Safari, never loaded in the app")
check(link("mailto:x@y.z", .pageFlow) == .block, "a script cannot open Mail")
check(link("tel:+1", .pageFlow) == .block, "a script cannot open Phone")
check(link("sms:+1", .pageFlow) == .block, "a script cannot open Messages")
check(link("tel:+1", .newWindow) == .external, "a new window to tel: the person asked: Phone")
check(Shell.isOurs(URL(string: "https://login.kosmosplus.com:443/")!, coordinator: coordinator), "an explicit :443 on the coordinator: still ours")
check(Shell.isOurs(URL(string: "https://dev.example.org:8443/x")!, coordinator: URL(string: "https://dev.example.org:8443")!), "a coordinator on a port: its own port is ours")
check(!Shell.isOurs(URL(string: "https://dev.example.org/x")!, coordinator: URL(string: "https://dev.example.org:8443")!), "a coordinator on a port: another port is not ours")
check(Shell.retryAction(failed: URL(string: "https://hers.kosmosplus.com/?tab=detail&agent=leo")!, current: URL(string: "https://hers.kosmosplus.com/")!, home: coordinator) == .load(URL(string: "https://hers.kosmosplus.com/?tab=detail&agent=leo")!), "Try again loads the page that FAILED, not the one showing")
check(Shell.retryAction(failed: nil, current: nil, home: coordinator) == .load(coordinator), "nothing loaded yet: the home page")
check(Shell.retryAction(failed: nil, current: URL(string: "https://hers.kosmosplus.com/")!, home: coordinator) == .reload, "otherwise: reload the page showing")
check(Shell.backAction(provisional: true, current: URL(string: "https://mac-a.kosmosplus.com/")!, canGoBack: true) == .stay, "Back after a failed tap: stay on the page still loaded (Mac A), not skip it")
check(Shell.backAction(provisional: false, current: URL(string: "https://mac-c.kosmosplus.com/")!, canGoBack: true) == .goBack, "Back after a committed page failed: go back one page")
check(Shell.backAction(provisional: true, current: nil, canGoBack: false) == .home, "Back when nothing ever loaded: the board home")
check(Shell.backAction(provisional: false, current: nil, canGoBack: false) == .home, "Back with no history: the board home")
// kosmos#6850: a Mac that did not answer offers another computer; nothing else does.
check(Shell.offersOtherComputer(.macUnreachable), "a Mac not answering offers Choose another computer")
check(!Shell.offersOtherComputer(.offline), "offline: another computer would fail the same way")
check(!Shell.offersOtherComputer(.unreachable), "Kosmos+ not answering: the computer list is on Kosmos+ too")

// kosmos#7197 (Josh, 10-26, with two Macs): the Mac that is not answering is named.
check(Shell.macName(fromHost: "10102026.kosmosplus.com") == "10102026", "a Mac's name is its address label")
check(Shell.macName(fromHost: nil) == nil && Shell.macName(fromHost: "") == nil, "no host, no name")
check(Shell.macUnreachableTitle("10102026") == "10102026 isn't answering", "the title names the Mac")
check(Shell.macUnreachableMessage("tmnt").contains("the computer called tmnt didn't reply"), "the message names the Mac")
check(Shell.macUnreachableTitle(nil) == "Your computer isn't answering" && Shell.macUnreachableTitle("  ") == "Your computer isn't answering",
      "CONTROL: no name says \"Your computer\" (kosmos#9064)")
check(Shell.macUnreachableMessage(nil) == "Your phone is online, but your computer didn't reply. It may be asleep, off or offline. Wake it, then try again.",
      "kosmos#7416: the unnamed message with no time, word for word (Mona Lisa's first sentence)")
// kosmos#7416 slice 2: when Kosmos+ last heard from the Mac, in the person's clock and Mona Lisa's words. A fixed
// calendar, zone and locale, so the words do not depend on the Mac running the tests.
do {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "America/Chicago")!
    let en = Locale(identifier: "en_US")
    func at(_ y: Int, _ mo: Int, _ d: Int, _ h: Int, _ mi: Int) -> Date {
        cal.date(from: DateComponents(year: y, month: mo, day: d, hour: h, minute: mi))!
    }
    // The clock's space before AM/PM is a narrow no-break space on newer systems; compare words, not that byte.
    func heard(_ t: Date?, _ now: Date) -> String? {
        Shell.lastHeardSentence(t?.timeIntervalSince1970, now: now, calendar: cal, locale: en)?
            .replacingOccurrences(of: "\u{202F}", with: " ")
    }
    let now = at(2026, 10, 27, 22, 0)   // a Tuesday
    check(heard(at(2026, 10, 27, 20, 12), now) == "We last heard from it at 8:12 PM.", "today: the time alone")
    check(heard(at(2026, 10, 26, 20, 12), now) == "We last heard from it yesterday at 8:12 PM.", "yesterday: yesterday at the time")
    check(heard(at(2026, 10, 22, 9, 5), now) == "We last heard from it on Thursday at 9:05 AM.", "within the week: the weekday spelled out, and the time")
    check(heard(at(2026, 10, 21, 9, 5), now) == "We last heard from it on Wednesday at 9:05 AM.", "six days back is still within the week")
    check(heard(at(2026, 10, 20, 9, 5), now) == "We last heard from it on Oct 20.", "a week or more: the date, and no time")
    check(heard(at(2026, 10, 27, 23, 50), at(2026, 10, 28, 0, 10)) == "We last heard from it yesterday at 11:50 PM.", "twenty minutes over midnight is yesterday: calendar days, not hours")
    check(heard(at(2026, 11, 1, 0, 30), at(2026, 11, 2, 10, 0)) == "We last heard from it yesterday at 12:30 AM.", "the day the clocks went back is one calendar day, not two")
    // Review 1: the fall-back day (25 h) rounds to one day even when counted in hours; the spring-forward day (23 h)
    // is the case that tells calendar days from hours.
    // (8 March is the 23 h day: midnight to midnight from the 8th to the 9th.)
    check(heard(at(2026, 3, 8, 22, 0), at(2026, 3, 9, 10, 0)) == "We last heard from it yesterday at 10:00 PM.", "the evening of the day the clocks went forward is yesterday the next morning, not today")
    check(Board.lastHeard(listed: 100, heard: Date(timeIntervalSince1970: 500)) == 500 && Board.lastHeard(listed: 900, heard: Date(timeIntervalSince1970: 500)) == 900,
          "the later of the list's last_seen and the app's own last good read")
    check(Board.lastHeard(listed: 0, heard: nil) == nil && Board.lastHeard(listed: nil, heard: nil) == nil && Board.lastHeard(listed: nil, heard: Date(timeIntervalSince1970: 7)) == 7,
          "neither: no time; only the app's read: that one")
    check(Board.lastHeard(listed: 9_000, heard: Date(timeIntervalSince1970: 500), now: Date(timeIntervalSince1970: 1_000)) == 500,
          "review 5: a last_seen ahead of this phone's clock (a phone set behind) does not hide the phone's own read")
    check(Board.lastHeard(listed: 1_050, heard: Date(timeIntervalSince1970: 500), now: Date(timeIntervalSince1970: 1_000)) == 1_050,
          "CONTROL: a last_seen within the minute's allowance is still taken")
    check(heard(nil, now) == nil && Shell.lastHeardSentence(0, now: now, calendar: cal, locale: en) == nil, "no time (none, or 0: never seen): no sentence")
    check(heard(now.addingTimeInterval(2 * 3600), now) == nil, "a time ahead of now says nothing")
    check(heard(now.addingTimeInterval(30), now) == "We last heard from it at 10:00 PM.", "CONTROL: a clock a few seconds ahead is still now")
    let seen = at(2026, 10, 27, 20, 12).timeIntervalSince1970
    check(Shell.macUnreachableMessage("tmnt", lastSeen: seen, now: now, calendar: cal, locale: en).replacingOccurrences(of: "\u{202F}", with: " ")
            == "Your phone is online, but the computer called tmnt didn't reply. It may be asleep, off or offline. We last heard from it at 8:12 PM. Wake it, then try again.",
          "the message: the Mac named, Mona's first sentence, then the time")
    check(Shell.macUnreachableMessage("tmnt", lastSeen: 0, now: now) == "Your phone is online, but the computer called tmnt didn't reply. It may be asleep, off or offline. Wake it, then try again.",
          "CONTROL: no time leaves the sentence out, nothing else")
    // Which computer's time: by address, else by a name only one computer has.
    let listed = [Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true, lastSeen: 300),
                  Board.Mac(name: "Mac", address: "a.kosmosplus.com", usable: true, lastSeen: 100),
                  Board.Mac(name: "Mac", address: "b.kosmosplus.com", usable: true, lastSeen: 200)]
    check(Board.lastSeen(listed, address: "B.KosmosPlus.com", name: "Mac") == 200, "by the failed page's address, in any case")
    check(Board.lastSeen(listed, address: nil, name: "Studio") == 300, "by name when only one computer has it")
    check(Board.lastSeen(listed, address: nil, name: "Mac") == nil, "two of one name: no time rather than the other one's")
    check(Board.lastSeen(listed, address: "gone.kosmosplus.com", name: nil) == nil && Board.lastSeen(listed, address: nil, name: nil) == nil, "a computer not listed: no time")
    // The switcher's Offline row says when it was last seen; an online one does not.
    // Review 2: the switcher takes the app's own reads too, so it says the screen's time, and a Mac read in the last
    // 15 s is online whatever the list said.
    let stale = [Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true, connected: false, lastSeen: 100)]
    let readAt = at(2026, 10, 27, 21, 40)
    check(Board.switcherRows(stale, shown: nil, heard: ["studio.kosmosplus.com": readAt], now: readAt.addingTimeInterval(5), calendar: cal, locale: en).map(\.status) == ["Online"],
          "a Mac the app read 5 s ago is online, whatever the list said")
    check(Board.switcherRows(stale, shown: nil, heard: ["studio.kosmosplus.com": readAt], now: now, calendar: cal, locale: en)
            .map { $0.status.replacingOccurrences(of: "\u{202F}", with: " ") } == ["Not answering since 9:40 PM"],
          "an offline row says the app's later read, as the screen does, not the list's older time")
    let sw = Board.switcherRows([Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true, connected: false, lastSeen: seen),
                                 Board.Mac(name: "Mini", address: "mini.kosmosplus.com", usable: true, lastSeen: seen),
                                 Board.Mac(name: "Old", address: "old.kosmosplus.com", usable: true, connected: false)],
                                shown: nil, now: now, calendar: cal, locale: en)
    check(sw.map { $0.status.replacingOccurrences(of: "\u{202F}", with: " ") } == ["Online", "Not answering", "Not answering since 8:12 PM"],
          "the switcher (Mona Lisa): \"Not answering since 8:12 PM\"; Online alone; \"Not answering\" alone when never heard from")
    // Focused review: "Last checked" (how old the screen is) stays unless it says the same minute as "last heard".
    let checkedAt = at(2026, 10, 27, 20, 12)
    check(!Shell.saysLastChecked(checkedAt.addingTimeInterval(20), lastHeard: seen) && Shell.saysLastChecked(at(2026, 10, 27, 19, 40), lastHeard: seen),
          "Last checked is left out only when it is the same minute as last heard; an older list still says how old it is")
    check(Shell.saysLastChecked(checkedAt, lastHeard: nil) && !Shell.saysLastChecked(nil, lastHeard: seen),
          "no last heard: Last checked as before; nothing checked: no Last checked")
    // Mona Lisa's time words, bare (switcher, list line) and in a sentence (the message, as the board).
    func words(_ t: Date) -> String? { Board.heardWhen(t.timeIntervalSince1970, now: now, calendar: cal, locale: en)?.words.replacingOccurrences(of: "\u{202F}", with: " ") }
    check(words(at(2026, 10, 27, 20, 12)) == "8:12 PM" && words(at(2026, 10, 26, 20, 12)) == "yesterday at 8:12 PM"
            && words(at(2026, 10, 22, 9, 5)) == "Thursday at 9:05 AM" && words(at(2026, 10, 20, 9, 5)) == "Oct 20",
          "the bare time words are Mona Lisa's four: 8:12 PM, yesterday at 8:12 PM, Thursday at 9:05 AM, Oct 20")
    check(Shell.notUpdatingLine("Studio", lastHeard: seen, now: now, calendar: cal, locale: en).replacingOccurrences(of: "\u{202F}", with: " ")
            == "Not updating. Studio isn't answering, last heard 8:12 PM.",
          "the list's line (Mona Lisa): the Mac named (#7197), then \"last heard 8:12 PM\"")
    check(Shell.notUpdatingLine("Studio", lastHeard: nil) == "Not updating. Studio isn't answering." && Shell.notUpdatingLine("Studio", lastHeard: 0) == "Not updating. Studio isn't answering.",
          "CONTROL: with no time the list's line is as before")
}
check(Shell.notUpdatingLine("tmnt") == "Not updating. tmnt isn't answering." && Shell.notUpdatingLine(nil) == "Not updating. Your computer isn't answering.",
      "the banner over a list names the computer, and says \"Your computer\" with no name (kosmos#9064)")
check(BoardClient.Phase.unreachable(mac: "10102026").macName == "10102026" && BoardClient.Phase.live(mac: Board.Mac(name: "tmnt", address: "tmnt.kosmosplus.com", usable: true)).macName == "tmnt"
      && BoardClient.Phase.starting.macName == nil, "a phase names its Mac, or none")
check(Board.sessionRequest(mac: URL(string: "https://studio.kosmosplus.com")!, handoffToken: "t").timeoutInterval == 8, "a session request waits 8 s, so three tries take about 30 s")
// Review 3: a shown list and its chat belong to their Mac, even after the app moved on to the account's other one.
check(Board.failingMacName(shown: "tmnt", phase: "10102026") == "tmnt", "the shown Mac is named, not the one the app moved on to")
check(Board.failingMacName(shown: nil, phase: "10102026") == "10102026" && Board.failingMacName(shown: "", phase: "10102026") == "10102026",
      "with nothing shown, the phase's Mac")
check(Board.failingMacName(shown: nil, phase: nil) == nil, "neither: no name (the old words)")
check(!Shell.offersOtherComputer(.other), "any other failure: no computer was at fault")
check(Shell.otherComputerURL(coordinator: URL(string: "https://login.kosmosplus.com")!).absoluteString == "https://login.kosmosplus.com/account", "Choose another computer opens /account, which never opens a computer by itself")
check(Shell.otherComputerURL(coordinator: URL(string: "https://login.kosmosplus.com/")!).absoluteString == "https://login.kosmosplus.com/account", "a coordinator with a trailing slash gives the same address")
check(Shell.retriesOnShow(failure: .offline, online: true, alreadyRetried: false), "offline page while already online: retry by itself")
check(!Shell.retriesOnShow(failure: .offline, online: true, alreadyRetried: true), "only once per failure (a captive portal cannot loop)")
check(!Shell.retriesOnShow(failure: .offline, online: false, alreadyRetried: false), "really offline: wait for the reconnect")
check(!Shell.retriesOnShow(failure: .unreachable, online: true, alreadyRetried: false), "not answering is not offline: no automatic retry")
check(Shell.allowsSubframe(URL(string: "https://js.stripe.com/v3/")!), "a frame over https: allowed")
check(Shell.allowsSubframe(URL(string: "about:srcdoc")!), "about:srcdoc in a frame: allowed (WebKit uses it)")
check(!Shell.allowsSubframe(URL(string: "about:config")!), "any other about: page in a frame: refused")
for bad in ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "blob:https://x/1", "http://evil.example/", "kosmos://x"] {
    check(!Shell.allowsSubframe(URL(string: bad)!), "a frame to \(bad.prefix(18)): refused")
}

section("response outcomes")
check(PushBridge.outcome(status: 200) == .ok, "200 ok")
check(PushBridge.outcome(status: 401) == .sessionRejected, "401 session rejected")
check(PushBridge.outcome(status: 403) == .deviceRefused, "403 device refused")
check(PushBridge.outcome(status: 400) == .failed(400), "400 failed")
check(PushBridge.outcome(status: 500) == .failed(500), "500 failed")
check(PushBridge.outcome(status: nil) == .unreachable, "no answer unreachable")

// MARK: - Registrar

final class MemoryStore: SessionStore {
    var value: String?
    var failSaves = false
    var saves = 0
    init(_ value: String? = nil) { self.value = value }
    func load() -> String? { value }
    func save(_ session: String) -> Bool {
        saves += 1
        if failSaves { return false }
        value = session
        return true
    }
    func delete() { value = nil }
}

extension Array {
    // Out-of-range reads return nil, so a missing request fails a check instead of
    // trapping the whole run.
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}

struct Sent {
    let path: String
    let auth: String
    let body: [String: String]
}

final class Harness {
    let store: MemoryStore
    let pending: MemoryStore
    var sent: [Sent] = []
    var logs: [String] = []
    // Status to answer each request with, in order; default 200. A pending
    // completion is kept when holdReplies is set, to test in-flight changes.
    var replies: [Int?] = []
    var holdReplies = false
    var held: [(Int?) -> Void] = []
    var registrar: PushRegistrar!

    init(stored: String? = nil, pendingStored: String? = nil) {
        store = MemoryStore(stored)
        pending = MemoryStore(pendingStored)
        registrar = PushRegistrar(
            coordinator: coordinator,
            bundleID: "io.kosmos.app",
            environment: .sandbox,
            store: store,
            pendingStore: pending,
            transport: { [unowned self] req, done in
                let body = (try? JSONSerialization.jsonObject(with: req.httpBody ?? Data())) as? [String: String] ?? [:]
                self.sent.append(Sent(path: req.url?.path ?? "", auth: req.value(forHTTPHeaderField: "Authorization") ?? "", body: body))
                if self.holdReplies {
                    self.held.append(done)
                } else {
                    done(self.replies.isEmpty ? 200 : self.replies.removeFirst())
                }
            },
            log: { [unowned self] in self.logs.append($0) }
        )
    }

    var paths: [String] { sent.map { $0.path } }
}

let R = PushBridge.registerPath
let U = PushBridge.unregisterPath
let tokA = String(repeating: "a1", count: 32)
let tokB = String(repeating: "b2", count: 32)

section("registrar: ordering")
do {
    let h = Harness()
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.sent.isEmpty, "token alone sends nothing")
    h.registrar.didReceive(.signedIn("KST1.one"))
    check(h.paths == [R], "session arriving second registers once")
    check(h.sent.first?.auth == "Bearer KST1.one" && h.sent.first?.body["token"] == tokA, "with that session and token")
    check(h.sent.first?.body["environment"] == "sandbox" && h.sent.first?.body["bundle_id"] == "io.kosmos.app", "with the bundle id and environment")
    check(h.store.value == "KST1.one", "session stored")
}
do {
    let h = Harness()
    h.registrar.didReceive(.signedIn("KST1.one"))
    check(h.sent.isEmpty, "session alone sends nothing")
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [R], "token arriving second registers once")
}
do {
    let h = Harness(stored: "KST1.saved")
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [R] && h.sent[safe: 0]?.auth == "Bearer KST1.saved", "relaunch: a stored session registers before the page loads")
}

section("registrar: repeats (the page re-posts on every signed-in load)")
do {
    let h = Harness()
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [R], "same session and token again: no second register")
    h.registrar.didReceive(.signedIn("KST1.two"))
    check(h.paths == [R, R] && h.sent[safe: 1]?.auth == "Bearer KST1.two", "a different session registers again")
    h.registrar.didReceiveDeviceToken(tokB)
    check(h.paths == [R, R, R] && h.sent[safe: 2]?.body["token"] == tokB, "a rotated device token registers again")
}
do {
    let h = Harness()
    h.replies = [nil]
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedIn("KST1.one"))
    check(h.paths == [R, R], "after an unreachable register, the next post retries")
    check(h.store.value == "KST1.one", "unreachable keeps the session")
}

section("registrar: sign-out")
do {
    let h = Harness()
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedOut)
    check(h.paths == [R, U], "sign-out unregisters")
    check(h.sent[safe: 1]?.auth == "Bearer KST1.one" && h.sent[safe: 1]?.body == ["token": tokA], "with the OLD session and the token")
    check(h.store.value == nil && h.registrar.session == nil, "and forgets the session")
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [R, U], "a later token delivery registers nothing")
    h.registrar.didReceive(.signedOut)
    check(h.paths == [R, U], "a second sign-out (null on a signed-out page) sends nothing")
    h.registrar.didReceive(.signedIn("KST1.one"))
    check(h.paths == [R, U, R], "signing back in with the same session registers again")
}
do {
    let h = Harness()
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedOut)
    check(h.sent.isEmpty, "sign-out before APNs gave a token: nothing to send yet")
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [U] && h.sent[safe: 0]?.auth == "Bearer KST1.one", "when the token arrives, unregister with the signed-out session, no register")
}
do {
    let h = Harness()
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedOut)
    h.registrar.didReceive(.signedIn("KST1.two"))
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [R] && h.sent[safe: 0]?.auth == "Bearer KST1.two", "sign-out then a new sign-in before the token: just register the new one")
}

section("registrar: in-flight races")
do {
    let h = Harness()
    h.holdReplies = true
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [R], "repeat posts while a register is in flight: still one register")
    check(h.store.saves == 1, "a repeat post of the same session does not rewrite the Keychain")
    h.held[safe: 0]?(nil)
    h.registrar.didReceive(.signedIn("KST1.one"))
    check(h.paths == [R, R], "once the in-flight one fails, the next post retries")
}
do {
    let h = Harness()
    h.holdReplies = true
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedOut)
    check(h.paths == [R, U], "sign-out while the register is in flight unregisters at once")
    h.held[safe: 1]?(200)
    h.held[safe: 0]?(200)
    check(h.paths == [R, U, U], "the register landing after the sign-out is unregistered again")
    check(h.sent[safe: 2]?.auth == "Bearer KST1.one" && h.sent[safe: 2]?.body == ["token": tokA], "with the signed-out session and the token")
}
do {
    let h = Harness()
    h.holdReplies = true
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedOut)
    h.registrar.didReceive(.signedIn("KST1.two"))
    h.held[safe: 0]?(200)
    check(!h.paths.dropFirst(2).contains(U), "a late register with a newer session signed in sends no extra unregister")
    check(h.paths.last == R && h.sent.last?.auth == "Bearer KST1.two", "the newer session registers")
}

section("registrar: an owed unregister survives a relaunch")
do {
    let h = Harness()
    h.registrar.didReceive(.signedIn("KST1.one"))
    h.registrar.didReceive(.signedOut)
    check(h.pending.value == "KST1.one", "sign-out before the token persists the owed unregister")
    check(h.store.value == nil, "while the live session is gone")
    // Relaunch: a fresh registrar over the same stores.
    let h2 = Harness(stored: h.store.value, pendingStored: h.pending.value)
    h2.replies = [nil]
    h2.registrar.didReceiveDeviceToken(tokA)
    check(h2.paths == [U] && h2.sent[safe: 0]?.auth == "Bearer KST1.one", "the relaunch sends the owed unregister, and no register")
    check(h2.pending.value == "KST1.one", "unreachable: still owed")
    let h3 = Harness(pendingStored: h2.pending.value)
    h3.registrar.didReceiveDeviceToken(tokA)
    check(h3.paths == [U] && h3.pending.value == nil, "answered: no longer owed")
}
do {
    let h = Harness(pendingStored: "KST1.old")
    h.registrar.didReceive(.signedIn("KST1.new"))
    check(h.pending.value == nil, "a new sign-in drops the owed unregister")
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [R] && h.sent[safe: 0]?.auth == "Bearer KST1.new", "and only the new session registers")
}

section("registrar: refusals")
do {
    let h = Harness()
    h.replies = [401]
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.dead"))
    check(h.store.value == nil && h.registrar.session == nil, "401 forgets the session")
    h.registrar.didReceiveDeviceToken(tokA)
    check(h.paths == [R], "and does not retry it")
}
do {
    let h = Harness()
    h.replies = [403]
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    check(h.store.value == "KST1.one", "403 keeps the session")
}
do {
    let h = Harness()
    h.replies = [400]
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    check(h.store.value == "KST1.one", "400 keeps the session")
    check(h.logs.contains { $0.contains("HTTP 400") }, "and logs the status")
}
do {
    let h = Harness()
    h.holdReplies = true
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.old"))
    h.registrar.didReceive(.signedIn("KST1.new"))
    // The old session's register comes back 401 AFTER the new sign-in.
    h.held[safe: 0]?(401)
    check(h.registrar.session == "KST1.new" && h.store.value == "KST1.new", "a stale 401 does not forget a newer session")
    h.held[safe: 1]?(200)
}
do {
    let h = Harness()
    h.store.failSaves = true
    h.registrar.didReceiveDeviceToken(tokA)
    h.registrar.didReceive(.signedIn("KST1.one"))
    check(h.paths == [R], "a Keychain write failure still registers for this launch")
}

section("registrar: never logs secrets")
do {
    let h = Harness()
    h.replies = [200, 401, 403, 400, nil, 200]
    h.registrar.didReceiveDeviceToken(tokA)
    for s in ["KST1.aaaa", "KST1.bbbb", "KST1.cccc", "KST1.dddd", "KST1.eeee"] {
        h.registrar.didReceive(.signedIn(s))
    }
    h.registrar.didReceive(.signedOut)
    let all = h.logs.joined(separator: "\n")
    check(!h.logs.isEmpty, "the arms above did log something (control)")
    check(!all.contains("KST1"), "no session material in any log line")
    check(!all.contains(tokA) && !all.contains(String(tokA.prefix(8))), "no token material in any log line")
}

// MARK: - The real URLSession transport against a stubbed network

final class StubProtocol: URLProtocol {
    static var status: Int = 200
    static var fail = false
    static var seen: [URLRequest] = []
    static var seenBodies: [Data] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        StubProtocol.seen.append(request)
        // URLSession moves httpBody into a stream before a protocol sees it.
        var body = Data()
        if let stream = request.httpBodyStream {
            stream.open()
            var buf = [UInt8](repeating: 0, count: 4096)
            while stream.hasBytesAvailable {
                let n = stream.read(&buf, maxLength: buf.count)
                if n <= 0 { break }
                body.append(buf, count: n)
            }
            stream.close()
        }
        StubProtocol.seenBodies.append(body)
        if StubProtocol.fail {
            client?.urlProtocol(self, didFailWithError: URLError(.cannotConnectToHost))
            return
        }
        let resp = HTTPURLResponse(url: request.url!, statusCode: StubProtocol.status, httpVersion: "HTTP/1.1", headerFields: nil)!
        client?.urlProtocol(self, didReceive: resp, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(#"{"ok":true}"#.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

section("URLSession transport")
func runTransport(status: Int, fail: Bool) -> (Int?, Bool) {
    StubProtocol.status = status
    StubProtocol.fail = fail
    let config = URLSessionConfiguration.ephemeral
    config.protocolClasses = [StubProtocol.self]
    let transport = PushRegistrar.urlSessionTransport(URLSession(configuration: config))
    var got: Int?? = .none
    var onMain = false
    transport(reg) { s in got = .some(s); onMain = Thread.isMainThread }
    let deadline = Date().addingTimeInterval(5)
    while got == nil && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.01)) }
    return (got ?? -1, onMain)
}
do {
    let (s, main) = runTransport(status: 200, fail: false)
    check(s == 200, "reports the HTTP status")
    check(main, "completes on the main thread")
    let r = StubProtocol.seen.last
    check(r?.httpMethod == "POST" && r?.value(forHTTPHeaderField: "Authorization") == "Bearer KST1.s", "the wire request is the POST with the Bearer session")
    let b = (try? JSONSerialization.jsonObject(with: StubProtocol.seenBodies.last ?? Data())) as? [String: String]
    check(b?["token"] == hex32, "the wire body carries the token")
    check(runTransport(status: 401, fail: false).0 == 401, "a 401 comes through as 401")
    check(runTransport(status: 200, fail: true).0 == nil, "a connection failure comes through as no status")
}

// MARK: - Notification categories (#3870)

// Approve and Deny did nothing when tapped, so the first store build shows no
// action buttons at all: a notification's only action is the plain tap.
section("notification categories")
do {
    let cats = NotificationCategories.all()
    let perm = cats.first { $0.identifier == "AGENT_PERMISSION" }
    check(perm != nil, "the agent-permission category is still registered, so a push's category still matches")
    // #7017: Reply is the one live button (PushNotificationManager handles it); the rule stays "no dead buttons".
    check(perm?.actions.isEmpty == true, "the coordinator's permission category still offers no buttons: it rides pushes the computer was never asked about (#3870)")
    // #7017 part 2: Allow and Deny join it, each handled by the app (run-actions.sh checks the handler for every one).
    check(Set(cats.flatMap { $0.actions }.map(\.identifier)) == [NotificationCategories.replyAction, NotificationCategories.allowAction, NotificationCategories.denyAction], "the only actions anywhere are Reply, Allow and Deny, which the app handles: no dead buttons (#3870)")
    check(cats.allSatisfy { $0.options.isEmpty }, "no category asks for dismiss delivery, which the handler has no branch for")
}

// MARK: - kosmos#6838: the native Agents tab

section("native board: requests")
do {
    let mac = URL(string: "https://studio.kosmosplus.com/")!
    let macs = Board.macsRequest(coordinator: coordinator, session: "kst1")
    check(macs.url?.absoluteString == "https://login.kosmosplus.com/v1/account/macs", "the Mac list is asked of Kosmos+")
    check(macs.value(forHTTPHeaderField: "Authorization") == "Bearer kst1", "with the Kosmos+ session as a bearer")
    check(macs.httpShouldHandleCookies == false, "and no cookies")
    let h = Board.handoffRequest(coordinator: coordinator, session: "kst1", address: "studio.kosmosplus.com")
    check(h.httpMethod == "POST" && h.url?.path == "/v1/account/handoff", "a handoff is a POST to /v1/account/handoff")
    let hb = (try? JSONSerialization.jsonObject(with: h.httpBody ?? Data())) as? [String: String]
    check(hb == ["address": "studio.kosmosplus.com"], "naming the Mac's address and nothing else")
    let s = Board.sessionRequest(mac: mac, handoffToken: "hand1")
    check(s.url?.absoluteString == "https://studio.kosmosplus.com/_kosmos/session" && s.httpMethod == "POST", "the gate's session door")
    check(s.value(forHTTPHeaderField: "Origin") == nil, "with no Origin header (the gate refuses only a foreign one)")
    let sb = (try? JSONSerialization.jsonObject(with: s.httpBody ?? Data())) as? [String: String]
    check(sb == ["token": "hand1"], "carrying the handoff token as the gate page does")
    check(Board.statusRequest(mac: mac).url?.absoluteString == "https://studio.kosmosplus.com/api/status", "the board snapshot")
    check(Board.statusRequest(mac: mac).value(forHTTPHeaderField: "Accept") == "application/json", "asking for JSON, so an ended session is a 401, not the sign-in page at 200")
}

section("native board: which Mac")
do {
    check(Board.macURL(address: "studio.kosmosplus.com", coordinator: coordinator)?.absoluteString == "https://studio.kosmosplus.com/", "a Mac under the relay domain")
    check(Board.macURL(address: "STUDIO.kosmosplus.com", coordinator: coordinator)?.host == "studio.kosmosplus.com", "case does not matter")
    check(Board.macURL(address: "login.kosmosplus.com", coordinator: coordinator) == nil, "the coordinator itself is not a Mac")
    check(Board.macURL(address: "evil.example.com", coordinator: coordinator) == nil, "another domain is refused")
    check(Board.macURL(address: "a.b.kosmosplus.com", coordinator: coordinator) == nil, "a deeper name is refused")
    let json = #"{"macs":[{"name":"Old","address":"old.kosmosplus.com","retired_at":1700000000},{"name":"Off","address":"off.kosmosplus.com","remote_off":true},{"name":"Studio","address":"studio.kosmosplus.com","retired_at":null},{"name":"","address":"laptop.kosmosplus.com"},{"name":"No address"}]}"#
    let macs = Board.parseMacs(Data(json.utf8)) ?? []
    check(macs.count == 4, "a row with no address is dropped")
    check(macs.map(\.usable) == [false, false, true, true], "retired and switched-off Macs are not usable; a null retired_at is")
    check(Board.parseMacs(Data(#"{"macs":[{"address":"c.kosmosplus.com","hosted":true},{"address":"m.kosmosplus.com"}]}"#.utf8))?.map(\.hosted) == [true, false],
          "kosmos#4903: hosted is read, and a row without it is not hosted")
    let heldRefused = Board.parseMacs(Data(#"{"macs":[{"address":"h.kosmosplus.com","held":true},{"address":"r.kosmosplus.com","refused":true}]}"#.utf8)) ?? []
    check(heldRefused.map(\.usable) == [false, false], "a held or refused Mac is not usable either")
    check(macs[3].name == "laptop.kosmosplus.com", "an empty name falls back to the address")
    check(Board.pickMac(macs, remembered: nil)?.address == "laptop.kosmosplus.com", "a usable Mac (none has a last-seen time here, so by address)")
    check(Board.pickMac(macs, remembered: "studio.kosmosplus.com")?.address == "studio.kosmosplus.com", "the remembered Mac while it is usable")
    check(Board.pickMac(macs, remembered: "old.kosmosplus.com")?.address == "laptop.kosmosplus.com", "not a remembered Mac that was retired")
    let ranked = #"{"macs":[{"name":"Old laptop","address":"old.kosmosplus.com","last_seen":100,"not_connected":true},{"name":"Studio","address":"studio.kosmosplus.com","last_seen":300},{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
    let r = Board.parseMacs(Data(ranked.utf8)) ?? []
    check(Board.pickMac(r, remembered: nil)?.address == "studio.kosmosplus.com", "a connected Mac, most recently seen first, not simply the oldest")
    check(Board.pickMac(r, remembered: "mini.kosmosplus.com")?.address == "mini.kosmosplus.com", "the remembered Mac while it is connected")
    check(Board.pickMac(r, remembered: "old.kosmosplus.com")?.address == "studio.kosmosplus.com", "not a remembered Mac that is not connected, while another is")
    let allDown = #"{"macs":[{"address":"a.kosmosplus.com","last_seen":5,"not_connected":true},{"address":"b.kosmosplus.com","last_seen":9,"not_connected":true}]}"#
    check(Board.pickMac(Board.parseMacs(Data(allDown.utf8)) ?? [], remembered: nil)?.address == "b.kosmosplus.com", "with none connected, the most recently seen, so the screen can say it is not answering")
    let mixed = [Board.Mac(name: "Bad", address: "evil.example.com", usable: true, lastSeen: 999), Board.Mac(name: "Good", address: "good.kosmosplus.com", usable: true, lastSeen: 1)]
    check(Board.pickMac(Board.reachableMacs(mixed, coordinator: coordinator), remembered: nil)?.address == "good.kosmosplus.com", "a row with an address the app may not open never hides a good Mac")
    let tie = [Board.Mac(name: "z", address: "z.kosmosplus.com", usable: true), Board.Mac(name: "a", address: "a.kosmosplus.com", usable: true)]
    check(Board.pickMac(tie, remembered: nil)?.address == "a.kosmosplus.com", "equal last-seen: by address, the same answer every time")

    // kosmos#9670: allowing this iPhone on each computer, one by one (Josh 12-01 20:06).
    do {
        let tmnt = Board.Mac(name: "tmnt", address: "tmnt.kosmosplus.com", usable: true, connected: true, lastSeen: 100)
        let other = Board.Mac(name: "10102026", address: "x1.kosmosplus.com", usable: true, connected: true, lastSeen: 300)
        let away = Board.Mac(name: "Attic", address: "attic.kosmosplus.com", usable: true, connected: false, lastSeen: 50)
        let gone = Board.Mac(name: "Old", address: "old.kosmosplus.com", usable: false)
        let said = Board.Mac(name: "Annex", address: "annex.kosmosplus.com", usable: true, connected: true, refusedThisDevice: true)
        var rows = Board.allowRows([other, away, gone, tmnt, said], remembered: nil)
        check(rows.map(\.address) == ["x1.kosmosplus.com", "tmnt.kosmosplus.com", "attic.kosmosplus.com", "annex.kosmosplus.com"],
              "every usable computer listed: connected by name, then offline, then one that said no before; an unusable one is not listed")
        check(rows.map(\.state) == [.waiting, .waiting, .offline, .waiting], "an offline computer is marked at once, never asked")
        check(Board.allowRows([other, tmnt], remembered: "tmnt.kosmosplus.com").first?.address == "tmnt.kosmosplus.com",
              "the computer used last is asked first")
        check(Board.allowRows([away, tmnt], remembered: "attic.kosmosplus.com").map(\.state) == [.offline, .waiting],
              "the one used last leads the list even offline, and is still not asked")

        check(Board.nextToAsk(rows) == 0, "the first waiting row is asked first")
        rows = Board.settle(rows, address: "x1.kosmosplus.com", as: .asking)
        check(Board.nextToAsk(rows) == nil, "only one computer is asked at a time")
        rows = Board.settle(rows, address: "tmnt.kosmosplus.com", as: .notAnswering)
        check(rows[1].state == .waiting, "an answer for a row not being asked moves nothing")
        rows = Board.settle(rows, address: "x1.kosmosplus.com", as: .allowed)
        check(rows[0].state == .allowed && Board.nextToAsk(rows) == 1, "a check mark, then the next computer")
        rows = Board.settle(rows, address: "tmnt.kosmosplus.com", as: .asking)
        rows = Board.settle(rows, address: "tmnt.kosmosplus.com", as: .skipped)
        check(rows[1].state == .skipped && Board.nextToAsk(rows) == 3, "Skip moves on, past the offline one, to the next waiting row")
        rows = Board.settle(rows, address: "tmnt.kosmosplus.com", as: .saidNo)
        check(rows[1].state == .skipped, "a late no for a skipped row is dropped")
        check(Board.settle(rows, address: "x1.kosmosplus.com", as: .skipped)[0].state == .allowed,
              "Skip on a computer that already allowed keeps its check mark")
        check(!Board.allowDone(rows), "not done while a row still waits")
        rows = Board.settle(rows, address: "annex.kosmosplus.com", as: .asking)
        rows = Board.settle(rows, address: "annex.kosmosplus.com", as: .saidNo)
        check(Board.allowDone(rows), "done when every row is settled, an offline one included")
        check(rows.filter(\.state.askLater).map(\.address) == ["tmnt.kosmosplus.com", "attic.kosmosplus.com"],
              "skipped and offline can be asked later from Settings; a no is not offered again here")

        check(Board.allowOpens(rows, remembered: nil) == "x1.kosmosplus.com", "the first that allowed opens")
        var both = Board.settle(rows, address: "tmnt.kosmosplus.com", as: .allowed)
        check(both[1].state == .allowed, "an allow that arrives late still counts: that computer did allow")
        check(Board.allowOpens(both, remembered: "tmnt.kosmosplus.com") == "tmnt.kosmosplus.com", "the one used last opens when it allowed")
        check(Board.allowOpens(rows, remembered: "tmnt.kosmosplus.com") == "x1.kosmosplus.com", "the one used last does not open when it did not allow")
        both = Board.allowRows([away], remembered: nil)
        check(Board.allowDone(both) && Board.allowOpens(both, remembered: nil) == nil && Board.nextToAsk(both) == nil,
              "with every computer offline: nothing asked, nothing opened, the screen does not hang")
        check(Board.allowRows([], remembered: nil).isEmpty && Board.allowDone([]), "no computer: no rows, nothing to wait for")
        let states: [Board.AllowState] = [.waiting, .asking, .allowed, .offline, .notAnswering, .skipped, .saidNo, .signInAgain]
        check(Set(states.map(Board.allowWord)).count == states.count, "each state has its own word on the row")
        for w in states.map(Board.allowWord) + [Board.allowTitle, Board.allowLine, Board.allowNoneLine, Board.allowAskingLine("tmnt")] {
            check(!w.contains("\u{2014}") && !w.contains("\u{2013}") && !w.contains(" - "), "no dash in the Allow step's words: \(w)")
        }
        check(Board.allowAskingLine("tmnt") == "Press Allow on tmnt.", "the asking row names the computer to press Allow on")
    }
    // kosmos#9670 slice 3: Settings, Kosmos+ lists each computer and whether it allowed this iPhone, with Ask on one that has not.
    do {
        let parsed = Board.parseMacs(Data(#"{"macs":[{"name":"A","address":"a.kosmosplus.com","this_device":"acked"},{"name":"B","address":"b.kosmosplus.com","this_device":"held"},{"name":"C","address":"c.kosmosplus.com"}]}"#.utf8)) ?? []
        check(parsed.map(\.allowedThisDevice) == [true, false, false], "only this_device \"acked\" reads as allowed: held and absent are not")
        let ok = Board.Mac(name: "tmnt", address: "tmnt.kosmosplus.com", usable: true, allowedThisDevice: true)
        let fresh = Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true)
        let away = Board.Mac(name: "attic", address: "attic.kosmosplus.com", usable: true, connected: false)
        let no = Board.Mac(name: "Annex", address: "annex.kosmosplus.com", usable: true, refusedThisDevice: true)
        let gone = Board.Mac(name: "Old", address: "old.kosmosplus.com", usable: false)
        var rows = Board.settingsAllowRows([ok, fresh, away, no, gone], asked: [])
        check(rows.map(\.name) == ["Annex", "attic", "Studio", "tmnt"], "every usable computer, by name; an unusable one is not listed")
        check(rows.map(\.state) == [.saidNo, .offline, .waiting, .allowed], "Kosmos+'s own answer is where each row starts")
        check(rows.map { Board.settingsCanAsk($0, in: rows) } == [true, false, true, false],
              "Ask on one not allowed (a no included); never on one offline or already allowed")
        check(Board.settingsAllowWord(.waiting) == "Not allowed yet" && Board.settingsAllowWord(.waiting) != Board.settingsAllowWord(.saidNo),
              "a computer not asked yet never reads as one that said no")
        var asked = [Board.AllowRow(name: "Studio", address: "studio.kosmosplus.com", state: .asking)]
        rows = Board.settingsAllowRows([ok, fresh, away, no], asked: asked)
        check(rows[2].state == .asking, "a row being asked shows it")
        check(!rows.contains { Board.settingsCanAsk($0, in: rows) }, "one at a time: no Ask anywhere while one is asked")
        asked[0].state = .notAnswering
        rows = Board.settingsAllowRows([ok, fresh, away, no], asked: asked)
        check(rows[2].state == .notAnswering && Board.settingsCanAsk(rows[2], in: rows), "not answering: Ask again")
        let stale = [Board.AllowRow(name: "tmnt", address: "tmnt.kosmosplus.com", state: .skipped)]
        check(Board.settingsAllowRows([ok], asked: stale)[0].state == .allowed, "an allow on Kosmos+ wins over an older ask's state")
        check(Board.settingsAllowRows([fresh], asked: [Board.AllowRow(name: "Studio", address: "studio.kosmosplus.com", state: .allowed)])[0].state == .allowed,
              "an allow from the ask shows before the list is read again")
        let all: [Board.AllowState] = [.waiting, .asking, .allowed, .offline, .notAnswering, .skipped, .saidNo, .signInAgain]
        let cloud = [Board.AllowRow(name: "Cloud", address: "cloud.kosmosplus.com", state: .signInAgain)]
        check(!Board.settingsCanAsk(cloud[0], in: cloud) && cloud[0].state.settled && !cloud[0].state.askLater,
              "item 6: a cloud computer that wants a fresh sign-in is settled and never offered Ask: asking cannot cure it")
        for w in all.map(Board.settingsAllowWord) + [Board.settingsAllowFooter] {
            check(!w.contains("\u{2014}") && !w.contains("\u{2013}") && !w.contains(" - "), "no dash in Settings' computer words: \(w)")
        }
    }
    let refused = #"{"macs":[{"address":"new.kosmosplus.com","last_seen":900,"this_device":"denied"},{"address":"old.kosmosplus.com","last_seen":100}]}"#
    check(Board.pickMac(Board.parseMacs(Data(refused.utf8)) ?? [], remembered: nil)?.address == "old.kosmosplus.com", "a Mac that refused this iPhone is passed over while another can be tried")
    let onlyRefused = #"{"macs":[{"address":"new.kosmosplus.com","last_seen":900,"this_device":"denied"}]}"#
    // kosmos#7266: the switcher's choice wins while usable, connected or not, and never a Mac that cannot be opened.
    check(Board.pickMac(r, remembered: "mini.kosmosplus.com", chosen: "old.kosmosplus.com")?.address == "old.kosmosplus.com", "a chosen Mac wins even when it is not connected (its own screen says so)")
    check(Board.pickMac(Board.parseMacs(Data(refused.utf8)) ?? [], remembered: nil, chosen: "new.kosmosplus.com")?.address == "new.kosmosplus.com", "a chosen Mac wins even when it refused this iPhone (the person asked for it)")
    check(Board.pickMac(macs, remembered: nil, chosen: "old.kosmosplus.com")?.address == "laptop.kosmosplus.com", "a chosen Mac that was retired is not opened")
    check(Board.pickMac(r, remembered: nil, chosen: "gone.kosmosplus.com")?.address == "studio.kosmosplus.com", "a chosen Mac no longer listed falls back to the usual pick")
    let rows = Board.switcherRows(macs + r, shown: "mini.kosmosplus.com")
    check(rows.map(\.name) == ["laptop.kosmosplus.com", "Mini", "Old laptop", "Studio", "Studio"], "the switcher lists the usable Macs by name, retired and switched-off ones left out")
    let twins = [Board.Mac(name: "Mac", address: "b.kosmosplus.com", usable: true), Board.Mac(name: "Mac", address: "a.kosmosplus.com", usable: true)]
    check(Board.switcherRows(twins, shown: nil).map(\.address) == ["a.kosmosplus.com", "b.kosmosplus.com"], "two of one name keep the order of their addresses")
    check(rows.filter(\.shown).map(\.address) == ["mini.kosmosplus.com"], "only the shown Mac is checked")
    check(rows.first(where: { $0.name == "Old laptop" })?.status != "Online" && rows.first(where: { $0.name == "Mini" })?.status == "Online", "each row says online or offline from not_connected")
    check(Board.switcherRows(heldRefused, shown: nil).isEmpty, "a held or refused Mac is not offered")
    // kosmos#7266 slice B: the person's name and picture.
    let mac0 = URL(string: "https://studio.kosmosplus.com/")!
    check(Board.youRequest(mac: mac0).url?.path == "/api/you" && Board.youPictureRequest(mac: mac0).url?.path == "/api/you/avatar", "the person's record and picture are the board's own routes")
    check(Board.parseYouName(Data(#"{"state":"saved","you":{"name":"  Sam Carter ","does":"x"}}"#.utf8)) == "Sam Carter", "a saved name, trimmed")
    check(Board.parseYouName(Data(#"{"state":"absent","you":null}"#.utf8)) == nil && Board.parseYouName(Data(#"{"state":"saved","you":{"name":"   "}}"#.utf8)) == nil, "no name when none is saved, or it is blank")
    check(Board.parseYouName(Data(#"{"state":"unknown","you":{"name":"Old"}}"#.utf8)) == nil && Board.parseYouName(Data("<html>".utf8)) == nil, "nor from an unreadable record or a page")
    // Mona Lisa's review: no picture shows the person's letter, as an agent with none; never a letter for no name.
    check(Board.youLetter("Sam Carter") == "S" && Board.youLetter("  sam ") == "S", "the name's first letter, upper-cased, spaces ignored")
    check(Board.youLetter(nil) == nil && Board.youLetter("   ") == nil, "no letter while the name is not known (the gear shows then)")
    check(Board.youLetter("élodie") == "É" && Board.youLetter("李明") == "李", "a first letter outside A to Z is kept whole")
    // Review 1: only "no record" or a saved blank name clears the name; anything that is not the record keeps it.
    check(Board.youName(Data(#"{"state":"saved","you":{"name":"Sam"}}"#.utf8)) == .name("Sam"), "a saved name")
    check(Board.youName(Data(#"{"state":"absent","you":null}"#.utf8)) == .none && Board.youName(Data(#"{"state":"saved","you":{"name":" "}}"#.utf8)) == .none, "absent or blank: no name")
    check(Board.youName(Data("<html>sign in</html>".utf8)) == .unknown && Board.youName(Data(#"{"state":"unknown","you":null}"#.utf8)) == .unknown, "the gate's page or an unreadable record learns nothing")
    let png = Data([0x89, 0x50, 0x4e, 0x47])
    check(Board.youPicture(status: 200, contentType: "image/png", data: png) == .picture(png), "a picture")
    check(Board.youPicture(status: 204, contentType: nil, data: Data()) == .none && Board.youPicture(status: 404, contentType: "text/plain", data: Data("x".utf8)) == .none, "204 (none yet) and an older board's 404 are no picture")
    check(Board.youPicture(status: 200, contentType: "text/html", data: Data("<html>".utf8)) == .unknown, "the gate's sign-in page at 200 is not a picture, and does not clear one")
    check(Board.youPicture(status: 500, contentType: nil, data: nil) == .unknown && Board.youPicture(status: nil, contentType: nil, data: nil) == .unknown, "a 5xx or no answer learns nothing")
    check(Board.switcherRows([Board.Mac(name: "b", address: "b.kosmosplus.com", usable: true), Board.Mac(name: "A", address: "a.kosmosplus.com", usable: true)], shown: nil).map(\.name) == ["A", "b"], "by name, whatever its case")
    check(Board.pickMac(Board.parseMacs(Data(onlyRefused.utf8)) ?? [], remembered: nil)?.address == "new.kosmosplus.com", "and still picked when it is the only one, so the screen can say it refused")
    check(Board.parseMacs(Data("[]".utf8)) == nil, "a body that is not the list reads as nothing")
    check(Board.parseHandoffToken(Data(#"{"token":"t"}"#.utf8)) == "t" && Board.parseHandoffToken(Data(#"{"token":""}"#.utf8)) == nil, "the handoff token, never an empty one")
}

section("native board: the Mac's answer")
do {
    func a(_ status: Int, _ body: String?, waiting: Bool = false) -> Board.SessionAnswer {
        Board.classifySession(status: status, body: body.map { Data($0.utf8) }, waiting: waiting)
    }
    check(a(200, nil) == .admitted, "200 is in")
    check(a(403, #"{"pending":true,"code":"4821"}"#) == .pending(code: "4821"), "pending, with the match code the Mac shows")
    check(a(403, #"{"pending":true}"#) == .pending(code: nil), "pending with no code")
    check(a(403, #"{"denied":true}"#) == .denied, "the Mac said no")
    check(a(400, nil, waiting: true) == .retry, "a 400 while waiting is a slow network, asked again")
    check(a(400, #"{"because":"that link expired"}"#) == .refused(because: "that link expired"), "a 400 before waiting is a refusal, with the reason")
    check(a(403, #"{"because":"wrong key"}"#) == .refused(because: "wrong key"), "a 403 that is neither pending nor denied is a refusal")
    check(a(502, "not json") == .refused(because: nil), "anything else is a refusal with no reason")
}

section("native board: agents")
do {
    let json = #"{"agents":[{"sessionName":"eli","name":"Eli","role":"Researcher","state":"idle"},{"sessionName":"cleo","name":"Cleo","role":"","state":"needs_you","stateReportedBy":"agent"},{"sessionName":"dana","name":"Dana","state":"working","task":"Pages 9 to 12"},{"name":"No key","state":"working"},{"sessionName":"farah","name":"Farah","state":"needs_you","awaitingApproval":true},{"sessionName":"gus","name":"Gus","state":"working","running":false},{"sessionName":"hal","name":"Hal","state":"connection_lost","reconnect":{"phase":"waiting"}},{"sessionName":"ida","name":"Ida","state":"idle","crashLoop":{"looping":true}}]}"#
    let agents = Board.parseAgents(Data(json.utf8)) ?? []
    let word = { (s: String) in Board.statusWord(agents.first { $0.session == s }!) }
    check(agents.count == 7, "a row with no sessionName is dropped")
    check(agents.first { $0.session == "cleo" }?.role == nil, "an empty role is no role")
    check(word("cleo") == "Question" && word("farah") == "Needs permission", "a question and a permission prompt, in the board's words")
    check(agents.first { $0.session == "farah" }?.needsYou == true && agents.first { $0.session == "dana" }?.needsYou == false, "needs you is marked, working is not")
    // The board's needsPerson (engine/status.js), case by case.
    check(Board.needsPerson(["state": "needs_trust"]), "a trust prompt needs you")
    check(Board.needsPerson(["state": "connection_lost", "reconnect": ["phase": "gave_up"]]) && !Board.needsPerson(["state": "connection_lost", "reconnect": ["phase": "waiting"]]), "a connection Kosmos gave up on needs you; one still reconnecting does not")
    check(Board.needsPerson(["state": "idle", "crashLoop": ["looping": true]]), "a crash loop needs you")
    check(Board.needsPerson(["state": "auth_failed", "stuckError": ["stuck": true]]) && !Board.needsPerson(["state": "auth_failed"]), "an error it is stuck on needs you; a passing one does not (as on the board)")
    check(Board.needsPerson(["state": "working", "ownBound": ["raised": true]]), "a helper that gave up needs you")
    check(!Board.needsPerson(["state": "working"]) && !Board.needsPerson(["state": "idle", "running": false]), "working, and plain not running, do not")
    check(word("gus") == "Not running", "an agent that is not running says so, whatever its last state")
    check(word("hal") == "Reconnecting\u{2026}", "a lost connection that is retrying says Reconnecting")
    check(word("ida") == "Keeps stopping", "a crash loop says Keeps stopping")
    check(Board.sorted(agents).prefix(2).map(\.session) == ["cleo", "farah"], "what needs you first, by name")
    let twins = [Board.Agent(session: "b", name: "Ann", role: nil, state: "idle", task: nil, needsYou: false), Board.Agent(session: "a", name: "ann", role: nil, state: "idle", task: nil, needsYou: false)]
    check(Board.sorted(twins).map(\.session) == ["a", "b"] && Board.sorted(twins.reversed()).map(\.session) == ["a", "b"], "names equal but for case keep one order")
    let w = { (s: String) in Board.statusWord(Board.Agent(session: "x", name: "x", role: nil, state: s, task: nil, needsYou: false)) }
    check(w("working") == "Working" && w("idle") == "Idle" && w("stopped") == "Not running" && w("blocked") == "Waiting", "the same words as engine/cardlabel.js for the plain states")
    check(w("needs_trust") == "Waiting on a trust prompt", "including a trust prompt")
    let off = { (s: String, trust: Bool, unseen: Bool) in Board.statusWord(Board.Agent(session: "x", name: "x", role: nil, state: s, task: nil, needsYou: false, running: false, needsTrust: trust, jobRunningUnseen: unseen)) }
    check(off("working", true, false) == "Waiting on a trust prompt", "not running at a trust prompt says so")
    check(off("working", false, true) == "Can't tell", "not running with a job Kosmos cannot see is Can't tell")
    check(off("restarting", false, false) == "Restarting agent", "a restarting agent is not called Not running")
    check(w("restarting") == "Restarting agent" && w("question") == "Question" && w("approval") == "Needs permission", "restarting while running, and the question and approval states, in the board's words")
    let stuck = Board.parseAgents(Data(#"{"agents":[{"sessionName":"r","name":"R","state":"restarting","disruption":{"timedOut":true}}]}"#.utf8)) ?? []
    check(stuck.first.map(Board.statusWord) == "Restarting agent, not back yet", "a restart that timed out says so, as the board does")
    check(w("connection_lost") == "Connection lost" && w("rate_limited") == "Rate Limit" && w("needs_you") == "Issue", "including the plain ones")
    check(w("something_new") == "Can't tell", "a state the phone does not know says what the board says for it, never blank")
    check(Board.parseAgents(Data(#"{"counts":{}}"#.utf8)) == nil, "a snapshot with no agents list reads as nothing")
    check(Board.parseAgents(Data("<html>sign in</html>".utf8)) == nil, "the gate's sign-in page reads as nothing, not an empty list")
    check(Board.sessionEnded(status: 401, contentType: "application/json"), "a 401 is an ended session")
    check(Board.sessionEnded(status: 200, contentType: "text/html; charset=utf-8"), "the sign-in page at 200 is an ended session")
    check(!Board.sessionEnded(status: 200, contentType: "application/json"), "a JSON answer that is not the list (a board starting) is only a missed refresh")
    check(!Board.sessionEnded(status: 502, contentType: "text/html") && !Board.sessionEnded(status: 302, contentType: nil), "a 5xx or a redirect is a missed refresh, not a sign-out")
}

section("native board: the Mac's own word and tone (kosmos#7004)")
do {
    // A newer Mac sends cardWord and cardTone; they win over the phone's own table, including words the table cannot
    // make (a restart's cause) and a tone the phone's rule would not give.
    let json = #"{"agents":[{"sessionName":"a","name":"A","state":"restarting","cardWord":"Switching to Opus","cardTone":"quiet"},{"sessionName":"b","name":"B","state":"idle","cardWord":"Idle","cardTone":"needs_you"},{"sessionName":"c","name":"C","state":"auth_failed","cardWord":"","cardTone":"sparkly"},{"sessionName":"d","name":"D","state":"auth_failed"},{"sessionName":"e","name":"E","state":"idle","cardWord":"A word added later","cardTone":"future"},{"sessionName":"f","name":"F","state":"idle","crashLoop":{"looping":true},"cardWord":"Keeps stopping","cardTone":"future"},{"sessionName":"g","name":"G","state":"idle","cardWord":"Issue","cardTone":"future"}]}"#
    let agents = Board.parseAgents(Data(json.utf8)) ?? []
    let one = { (s: String) in agents.first { $0.session == s }! }
    check(Board.statusWord(one("a")) == "Switching to Opus", "the Mac's word wins, one the phone's table cannot make")
    check(Board.tone(one("b")) == .needsYou, "the Mac's tone wins over the phone's own rule")
    check(Board.statusWord(one("c")) == "Sign-in Issue" && Board.tone(one("c")) == .needsYou,
          "an empty word and a tone name the phone does not know fall back to the phone's own table")
    check(Board.statusWord(one("d")) == "Sign-in Issue", "an older Mac (no cardWord): the phone's table, now in the Mac's current word")
    check(one("d").macWord == nil && one("d").macTone == nil, "nothing ready-made from an older Mac")
    check(Board.tone(named: "asked") == .asked && Board.tone(named: "working") == .working && Board.tone(named: nil) == nil,
          "each tone name the Mac sends, and none")
    // The Mac's word with a tone name the phone does not know: the word is shown, the phone's own rule picks the tone.
    check(Board.statusWord(one("e")) == "A word added later" && Board.tone(one("e")) == .quiet,
          "a new word with an unknown tone is shown, quiet, never red at the top")
    check(Board.statusWord(one("f")) == "Keeps stopping" && Board.tone(one("f")) == .needsYou,
          "an unknown tone on an agent the board counts as needing the person is still needs you")
    check(Board.statusWord(one("g")) == "Issue" && Board.tone(one("g")) == .needsYou,
          "an unknown tone with a needs-you word from the Mac: the phone's own table reads it as needs you")
    // The order follows the Mac's tone too.
    check(Board.sorted(agents).first?.session == "b", "a needs-you tone from the Mac sorts first")
}

section("Today: the model (kosmos#7030)")
do {
    // The fields part 1 sends, parsed; an older Mac sends none of them.
    let json = #"{"agents":["#
        + #"{"sessionName":"cleo","name":"Cleo","state":"needs_you","cardWord":"Question","cardTone":"asked","needsReason":"question","stateProjectName":"Spring catalogue","waitingSince":"2026-10-24T05:00:00.000Z"},"#
        + #"{"sessionName":"ada","name":"Ada","state":"needs_trust","cardWord":"Waiting on a trust prompt","cardTone":"needs_you","needsReason":"trust","waitingSince":"2026-10-24T04:00:00.000Z"},"#
        + #"{"sessionName":"bo","name":"Bo","state":"auth_failed","cardWord":"Sign-in Issue","cardTone":"needs_you","needsReason":"other"},"#
        + #"{"sessionName":"abe","name":"Abe","state":"rate_limited","cardWord":"Rate Limit","cardTone":"needs_you","needsReason":"brand_new_reason"},"#
        + #"{"sessionName":"wes","name":"Wes","state":"working","cardWord":"Working","cardTone":"working"},"#
        + #"{"sessionName":"una","name":"Una","state":"working","cardWord":"Working","cardTone":"working"},"#
        + #"{"sessionName":"ivo","name":"Ivo","state":"idle","cardWord":"Idle","cardTone":"quiet"},"#
        + #"{"sessionName":"old","name":"Old","state":"needs_you","stateReportedBy":"agent"}"#
        + #"]}"#
    let agents = Board.parseAgents(Data(json.utf8)) ?? []
    let one = { (s: String) in agents.first { $0.session == s }! }
    check(one("cleo").needsReason == "question" && one("cleo").stateProjectName == "Spring catalogue" && one("cleo").waitingSince != nil,
          "the reason, the project's name and when the wait began are read")
    check(one("old").needsReason == nil && one("old").stateProjectName == nil && one("old").waitingSince == nil, "an older Mac sends none")

    let m = Board.today(agents: agents, tasks: [])
    check(m.needsYou.map(\.session) == ["ada", "cleo", "abe", "bo", "old"],
          "needs you: longest waiting first, then the ones with no known start by name")
    check(m.working.map(\.session) == ["una", "wes"], "working now: by name")
    check(!m.needsYou.contains { $0.session == "ivo" } && !m.working.contains { $0.session == "ivo" }, "an idle agent is on neither")
    check(m.subhead == "5 things need you", "the subhead counts the needs-you cards")
    // #7034: the person's starred agents first, each group still longest waiting first.
    let starred = Board.today(agents: agents, tasks: [], stars: ["bo", "cleo", "wes"])
    check(starred.needsYou.map(\.session) == ["cleo", "bo", "ada", "abe", "old"], "needs you: starred first, each group in its own order")
    check(starred.working.map(\.session) == ["una", "wes"], "working now is not reordered by stars")
    check(Board.today(agents: agents, tasks: [], stars: nil).needsYou.map(\.session) == m.needsYou.map(\.session), "no stars known: the same order")

    // The sentence and button per reason: the spec's table.
    let why = { (s: String) in Board.todayReason(one(s)) }
    check(why("cleo") == ("Waiting for your answer.", .answer), "its own question: Answer")
    check(why("ada") == ("Waiting for you to approve it before it can start.", .open), "a trust prompt: Open")
    check(why("bo") == ("Kosmos needs you to look at it.", .open), "other")
    check(why("abe") == ("Kosmos needs you to look at it.", .open), "a reason the phone does not know reads as other, never a question")
    check(why("old") == ("Kosmos needs you to look at it.", .open), "an older Mac (no reason) reads as other, never a question")
    for (reason, action) in [("question", Board.TodayAction.answer), ("permission", .answer), ("waiting", .open), ("restart_failed", .open),
                             ("trust", .open), ("gave_up", .open), ("crash_loop", .open), ("stuck_auth", .open), ("stuck_rate", .open),
                             ("own_bound", .open), ("kos_refused", .open), ("delivery_stall", .open), ("other", .open)] {
        check(Board.todayWhy[reason]?.1 == action, "\(reason): \(action.title)")
    }
    check(Board.todayWhy.count == 14, "one row per reason the Mac sends (engine/cardlabel.js NEEDS_REASONS), and delivery_stall, which the phone reads from the card")
    // kosmos#11212: the Mac's answer for an agent whose messages are stuck is needsReason "other" beside a deliveryStall.
    let stallRow = { (session: String, reason: String, stall: String) in
        #"{"sessionName":"\#(session)","name":"\#(session)","state":"idle","cardWord":"Messages stuck","cardTone":"needs_you"\#(reason),"deliveryStall":\#(stall)}"#
    }
    let realStall = #"{"since":"2026-12-16T00:54:44.356Z","count":7,"lastWhy":"refused","words":"Kosmos could not type into it","next":"Open it to see what it shows, or restart it"}"#
    let stalls = Board.parseAgents(Data((#"{"agents":["# + [
        stallRow("stuck", #","needsReason":"other""#, realStall),
        stallRow("newer", #","needsReason":"brand_new_reason""#, realStall),
        stallRow("none", "", realStall),
        stallRow("loop", #","needsReason":"crash_loop""#, realStall),
        stallRow("plain", #","needsReason":"other""#, "null"),
    ].joined(separator: ",") + "]}").utf8)) ?? []
    let stallWhy = { (s: String) in stalls.first { $0.session == s }.map(Board.todayReason) ?? ("not read", .answer) }
    let stuckWords = "Messages sent to it are not getting through. Open it to see what it shows."
    check(stallWhy("stuck") == (stuckWords, .open), "kosmos#11212: other beside a stalled delivery says the messages are stuck")
    check(stallWhy("newer") == (stuckWords, .open), "kosmos#11212: so does a reason the phone does not know, as on the board")
    check(stallWhy("none") == (stuckWords, .open), "kosmos#11212: and no reason at all")
    check(stallWhy("loop") == (Board.todayWhy["crash_loop"]!.0, .open), "kosmos#11212: an exact reason is kept beside a stall")
    check(stallWhy("plain") == ("Kosmos needs you to look at it.", .open), "kosmos#11212 control: other with no stall keeps the general line")
    check(Board.todayWhy["held"]?.0 == "Held until you are back." && Board.todayWhy["held"]?.1 == .answer, "kosmos#7924: a held question says so")
    let heldOnly = Board.parseAgents(Data(#"{"agents":[{"sessionName":"hal","name":"Hal","state":"needs_you","cardWord":"Question held","cardTone":"asked","needsReason":"held","waitingSince":"2026-10-24T05:00:00.000Z"}]}"#.utf8)) ?? []
    check(heldOnly.count == 1 && Board.todayReason(heldOnly[0]) == ("Held until you are back.", .answer), "kosmos#7924: a held question on Today, in the board's words")
    check(heldOnly.count == 1 && Board.todayWaitingSince(heldOnly[0]) == nil, "kosmos#7924: and no age presses it")
    check(Board.todayWaitingSince(one("cleo")) != nil, "kosmos#7924 control: an asked question keeps its age")
    // A held question sorts after every wait that presses (it has no age here), even one that began later.
    let mixed = Board.parseAgents(Data(#"{"agents":[{"sessionName":"hal","name":"Hal","state":"needs_you","cardWord":"Question held","cardTone":"asked","needsReason":"held","waitingSince":"2026-10-24T01:00:00.000Z"},{"sessionName":"zed","name":"Zed","state":"needs_you","cardWord":"Question","cardTone":"asked","needsReason":"question","waitingSince":"2026-10-24T05:00:00.000Z"}]}"#.utf8)) ?? []
    check(Board.today(agents: mixed, tasks: []).needsYou.map(\.session) == ["zed", "hal"], "kosmos#7924: a held question sorts after a pressing one: \(Board.today(agents: mixed, tasks: []).needsYou.map(\.session))")
    check(Board.todayWhy["permission"]?.0 == "Waiting for you to allow or deny something.", "the spec's permission words")
    check(Board.todayWhy["waiting"]?.0 == "Waiting for you. Open it to see what it shows.", "the spec's words for a wait read off the screen")
    check(Board.todayWhy["restart_failed"]?.0 == "Kosmos restarted it, and it did not come back.", "pjAlsoWhy's words for a failed restart")

    // The subhead's three forms.
    check(Board.today(agents: [], tasks: []).subhead == "Nothing needs you right now.", "nothing")
    check(Board.today(agents: [one("cleo")], tasks: []).subhead == "1 thing needs you", "one")
    check(Board.today(agents: [], tasks: nil).subhead == nil, "review 1: nobody needs you and the tasks are unknown: no claim at all")
    check(Board.today(agents: [one("cleo")], tasks: nil).subhead == "1 thing needs you", "an unknown tasks list still counts the agents")
}

section("Today: when the held order is taken (kosmos#7034)")
do {
    var o = Board.TodayOrder()
    o.updated(["a", "b"])
    check(o.sessions == ["a", "b"], "an empty order is taken at the first list")
    o.updated(["b", "a"])
    check(o.sessions == ["a", "b"], "a live update never moves a card under the thumb")
    o.resorted(["b", "a"])
    check(o.sessions == ["b", "a"], "a re-sort re-takes the order with the stars it read, even when one is held")
    o.pullStarted()
    o.updated(["a", "b"])
    check(o.sessions.isEmpty, "during a pull a live read landing (old stars) takes no order")
    o.resorted(["a", "b"])
    o.pullEnded(["b", "a"])
    check(o.sessions == ["a", "b"], "the pull's own re-sort decides it, not the state when the pull ends")
    o.pullStarted()
    o.pullEnded(["b", "a"])
    check(o.sessions == ["b", "a"] && !o.pulling, "a pull that re-sorted nothing settles the order when it ends")
    o.resorted(["a", "b"])
    check(o.sessions == ["a", "b"], "and the reconnect's re-sort after it still re-takes it")
    o.updated(["b", "a"])
    check(o.sessions == ["a", "b"], "CONTROL: after the pull a live update keeps the order again")
    o.clear()
    o.updated([])
    check(o.sessions.isEmpty, "nothing needing you leaves the order empty")
    o.updated(["b"])
    check(o.sessions == ["b"], "so the first card to arrive later is taken")

    let agent = { (s: String) in Board.Agent(session: s, name: s, role: nil, state: "needs_you", task: nil, needsYou: true) }
    let m = Board.TodayModel(needsYou: ["c", "a", "b", "d"].map(agent), ready: nil, working: [])
    var held = Board.TodayOrder()
    check(held.apply(m) == m, "no held order: the model's own")
    held.resorted(["b", "a"])
    check(held.apply(m).needsYou.map(\.session) == ["b", "a", "c", "d"], "held cards keep their places; new ones follow in the model's order")
}

section("Today: ready to check (kosmos#7030)")
do {
    let json = #"{"tasks":["#
        + #"{"projectId":"p1","projectName":"Catalogue","number":4,"sentence":"Pages 1 to 8","state":"built","builtAt":"2026-10-24T06:00:00.000Z","builtBy":"dana","builtNote":"Ready for a look"},"#
        + #"{"projectId":"p1","projectName":"Catalogue","number":2,"sentence":"Cover","state":"built","builtAt":"2026-10-24T05:00:00.000Z","builtByPerson":true,"builtBy":"dana"},"#
        + #"{"projectId":"p2","projectName":"Site","number":9,"sentence":"Footer","state":"decision","builtAt":"2026-10-24T04:00:00.000Z","builtBy":"eli"},"#
        + #"{"projectId":"p2","projectName":"Site","number":3,"sentence":"Header","state":"working"},"#
        + #"{"projectId":"p2","projectName":"Site","number":7,"sentence":"Menu","state":"built"}"#
        + #"]}"#
    let ready = Board.readyTasks(Data(json.utf8)) ?? []
    check(ready.map(\.id) == ["p1#2", "p1#4", "p2#7"], "only state built, oldest built first, one with no time last")
    check(ready.first { $0.number == 2 }?.byPerson == true && ready.first { $0.number == 2 }?.builtBy == nil, "marked by the person: by you, no agent")
    check(ready.first { $0.number == 4 }?.builtBy == "dana" && ready.first { $0.number == 4 }?.note == "Ready for a look", "the agent and its note")
    check(!ready.contains { $0.number == 9 }, "a built task whose agent needs the person is a decision, under that agent's card instead")
    check(Board.readyTasks(Data(#"{"error":"we cannot read your tasks right now"}"#.utf8)) == nil, "an error answer is not zero tasks")
    check(Board.readyTasks(Data("<html>sign in</html>".utf8)) == nil, "the gate's page is not zero tasks")
    // Review 1: a Mac that could not read who is running cannot tell built from a decision, so it is not read as tasks.
    check(Board.readyTasks(Data(#"{"tasks":[{"projectId":"p","number":1,"sentence":"S","state":"built"}],"rosterUnreadable":true}"#.utf8)) == nil,
          "rosterUnreadable: not known, never a list")
    check(Board.readyTasks(Data(#"{"tasks":[{"projectId":"p","number":1,"sentence":"S","state":"built"}],"rosterUnreadable":false}"#.utf8))?.count == 1,
          "CONTROL: a readable roster reads the task")
    // The badge: counts.waiting, a whole number at 0 or more; null (turned off) or anything else is none.
    let badge = { (s: String) in Board.waitingCount(Data(s.utf8)) }
    check(badge(#"{"counts":{"waiting":4}}"#) == 4 && badge(#"{"counts":{"waiting":0}}"#) == 0, "the board's number, 0 included")
    check(badge(#"{"counts":{"waiting":null}}"#) == nil, "turned off: no badge")
    check(badge(#"{"counts":{"waiting":-1}}"#) == nil && badge(#"{"counts":{"waiting":2.5}}"#) == nil && badge(#"{"counts":{"waiting":true}}"#) == nil,
          "negative, fractional or not a number: none")
    check(badge(#"{"counts":{}}"#) == nil && badge("<html>sign in</html>") == nil, "missing, or not an answer: none")
    let m = Board.today(agents: [], tasks: ready)
    check(m.subhead == "3 things need you", "ready cards count in the subhead")
    let req = Board.readyTasksRequest(mac: URL(string: "https://studio.kosmosplus.com/")!)
    check(req.url?.absoluteString == "https://studio.kosmosplus.com/api/tasks?view=tasks", "the board's own Tasks view read")
}

section("native chat: requests (kosmos#7008)")
do {
    let mac = URL(string: "https://studio.kosmosplus.com/")!
    let get = Board.threadRequest(mac: mac, session: "dana")
    check(get?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/dana/thread" && get?.httpMethod == "GET",
          "the conversation is the board chat's own route")
    check(Board.threadRequest(mac: mac, session: "../status") == nil, "a name the app does not accept builds no request")
    // kosmos#7810: a small newest page, and the shown window's ETag.
    let small = Board.threadRequest(mac: mac, session: "dana", tail: Board.threadFirstPage)
    check(small?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/dana/thread?tail=30", "the first read asks for the newest 30")
    check(small?.value(forHTTPHeaderField: "If-None-Match") == nil && get?.value(forHTTPHeaderField: "If-None-Match") == nil,
          "a read with no tag names none")
    let tagged = Board.threadRequest(mac: mac, session: "dana", tag: #""abc""#)
    check(tagged?.value(forHTTPHeaderField: "If-None-Match") == #""abc""# && tagged?.url?.query == nil, "a poll names the shown window's tag, whole window")
    let firstAsk = Board.threadAsk(fullRead: false, showing: false, tag: #""t""#)
    check(firstAsk.tail == 30 && firstAsk.tag == nil, "nothing shown yet: the newest 30, naming no tag")
    let keptAsk = Board.threadAsk(fullRead: false, showing: true, tag: #""t""#)
    check(keptAsk.tail == nil && keptAsk.tag == nil, "a kept copy or small page shown: the whole window, naming no tag (it is not that body)")
    let pollAsk = Board.threadAsk(fullRead: true, showing: true, tag: #""t""#)
    check(pollAsk.tail == nil && pollAsk.tag == #""t""#, "a whole window shown: the whole window, naming its tag")
    check(Board.threadAsk(fullRead: true, showing: true, tag: nil).tag == nil, "a tag cleared (a missed read): the whole body again")
    check(Board.threadRequest(mac: mac, session: "dana", tail: 900)?.url?.query == "tail=200"
          && Board.threadRequest(mac: mac, session: "dana", tail: 0)?.url?.query == "tail=1", "a tail is kept to what the Mac accepts")
    let post = Board.sendRequest(mac: mac, session: "dana", text: "  Hello there \n")
    let body = post?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(post?.httpMethod == "POST" && post?.url?.path == "/api/agent/dana/thread" && body?["text"] as? String == "Hello there",
          "a send posts {text}, trimmed, to the same route")
    check(body?.count == 1, "nothing else rides with a plain message")
    check(Board.sendRequest(mac: mac, session: "dana", text: "   ") == nil, "a blank message is not sent")
    // Counted as the board counts: UTF-16 units of the words with whitespace runs made one space.
    check(Board.fitsBoard(String(repeating: "a", count: Board.maxMessage)) && !Board.fitsBoard(String(repeating: "a", count: Board.maxMessage + 1)),
          "the board's own longest message, and not one character more")
    check(!Board.fitsBoard(String(repeating: "\u{1F44D}", count: 6000)), "6000 emoji are 12000 UTF-16 units: too long for the board, so not sent")
    check(Board.fitsBoard(String(repeating: "a      ", count: 2000)), "spaces the board folds away do not count against the length")
    check(Board.sameWords(" Thanks,\n\n\n\nsee   you\tFriday ") == "Thanks, see you Friday", "words compared as the board compares them")
}

section("native chat: reading the conversation")
do {
    let json = #"{"messages":[{"at":"2026-10-23T13:32:00Z","text":"Morning","from":null,"delivery":{"state":"placed"}},{"at":"2026-10-23T13:33:00Z","text":"Hi","from":"dana"},{"at":"2026-10-23T13:33:00Z","text":"And again","from":"dana"},{"at":"2026-10-23T13:40:00Z","text":"Paused","from":null,"kind":"kosmos"},{"at":"2026-10-23T13:41:00Z","text":"Tue or Wed?","from":"dana","kind":"question","id":"q1"},{"at":"2026-10-23T13:42:00Z","text":"May I run it?","from":"dana","kind":"question","permission":{"title":"x"}},{"at":"2026-10-23T13:43:00Z","text":"File","from":"dana","attachments":[{"id":"a"}]},{"at":"2026-10-23T13:44:00Z","text":"Lost","from":null,"delivery":{"state":"could_not","retryable":true}},{"at":"2026-10-23T13:45:00Z","text":"Later","from":null,"delivery":{"state":"held","because":"held: its input box holds text not yet sent"}},{"at":"2026-10-23T13:46:00Z","text":"Maybe","from":null,"delivery":{"state":"unconfirmed"}},{"from":"dana"}],"olderCount":12}"#
    let t = Board.parseThread(Data(json.utf8))
    let rows = t?.rows ?? []
    check(rows.count == 10, "a row with no text is dropped")
    check(rows[0].who == .person && rows[1].who == .agent && rows[3].who == .kosmos, "no from is the person's, a from is the agent's, kind kosmos is Kosmos's own")
    check(rows[1].id != rows[2].id && Set(rows.map(\.id)).count == rows.count, "two rows at the same time keep different ids")
    check(rows[4].id.hasPrefix("id|q1"), "the Mac's own id is used where it gives one")
    check(rows[0].atRaw == "2026-10-23T13:32:00Z", "the Mac's own time is kept as sent, to match a sent message to its row")
    check(rows[4].wayThrough == .question && rows[5].wayThrough == .permission && rows[6].wayThrough == .attachment && rows[1].wayThrough == nil,
          "a question, a permission card and a file each get their way-through row")
    check(rows[0].notSent == nil && rows[7].notSent == "Message failed to deliver" && rows[9].notSent == "Not confirmed",
          "placed reached the agent; could_not (the board's failed line, #7136) and unconfirmed (it may have arrived) say which")
    check(rows[8].notSent == nil && rows[8].because == nil,
          "kosmos#11466: held (the Mac sends it itself) shows nothing under it: no note, no reason")
    check(rows[7].canSendAgain && !rows[8].canSendAgain && !rows[0].canSendAgain,
          "only a message the Mac could not deliver can be sent again; one it holds goes by itself")
    check(!rows[9].canSendAgain, "one not confirmed is not offered again: it may have arrived, and a second copy would duplicate it")
    // Not every could_not is a plain message to send again: a copy the Mac already marked as one, and a menu answer.
    let odd = Board.parseThread(Data(#"{"messages":[{"at":"T1","text":"Hello","from":null,"delivery":{"state":"could_not","duplicateOf":"T0","because":"the same message was already kept above"}},{"at":"T2","text":"Yes, and don't ask again","wire":"2","from":null,"delivery":{"state":"could_not"}},{"at":"T3","text":"Plain","from":null,"delivery":{"state":"could_not","because":"Dana is not running","retryable":true}}]}"#.utf8))?.rows ?? []
    check(!odd[0].canSendAgain && !odd[1].canSendAgain && odd[2].canSendAgain, "a duplicate and a menu answer are not sent again; a plain one is")
    check(odd[0].notSent == "Not sent", "a copy the Mac kept as one keeps its own word, not the failed line (#6774, as the board)")
    check(odd[0].because == "the same message was already kept above" && odd[2].because == "Dana is not running", "the Mac's own reason is kept, to show as the board shows it")
    check(t?.olderCount == 12, "older messages are counted")
    check(Board.parseThread(Data("{}".utf8)) == nil && Board.parseThread(Data("not json".utf8)) == nil, "an answer that is not a conversation is nil")
    let empty = Board.parseThread(Data(#"{"messages":[]}"#.utf8))
    check(empty?.rows.isEmpty == true && empty?.olderCount == 0, "an empty conversation is one, not a failure")

    // kosmos#7136: the board's failed line and Try again (web/index.html dmFailedLine, dmRetrySend).
    do {
        let rowsJSON = #"{"messages":[{"at":"A1","text":"Plain","from":null,"delivery":{"state":"could_not","because":"dana is not running","retryable":true}},{"at":"A2","text":"Old","from":null,"delivery":{"state":"could_not"}},{"at":"A3","text":"Going","from":null,"delivery":{"state":"unconfirmed","retrying":true,"retryable":true}},{"at":"A4","text":"Copy","from":null,"delivery":{"state":"could_not","duplicateOf":"A1","retryable":true}},{"at":"A5","text":"Yes","wire":"1","from":null,"delivery":{"state":"could_not","retryable":true}}]}"#
        let r = Board.parseThread(Data(rowsJSON.utf8))?.rows ?? []
        check(r.count == 5 && r[0].retryable && !r[1].retryable && r[2].retrying && !r[0].retrying, "retryable and retrying are read from the Mac's delivery")
        check(Board.newestMineAt(r) == "A5", "the person's newest message is the last of theirs in the thread")
        check(Board.newestMineAt(r + [Board.ChatRow(id: "k", atRaw: "A6", at: nil, text: "Paused", who: .kosmos)]) == "A5",
              "a Kosmos line is not the person's (the board's DM_NEWEST_MINE_AT skips kind kosmos, questions and from)")
        let newest = Board.failedLine(r[0], newestMineAt: "A1", flying: false)
        check(newest == Board.FailedLine(button: "try again", canRetry: true, because: "Dana is not running."),
              "a retryable plain message that is the newest: try again, the reason as a sentence")
        check(newest?.text == "Message failed to deliver, try again.", "and the line reads as the board's")
        let behind = Board.failedLine(r[0], newestMineAt: "A9", flying: false)
        check(behind == Board.FailedLine(button: nil, canRetry: false, because: "Dana is not running.") && behind?.text == "Message failed to deliver.",
              "behind a newer message of the person's: no try again, and the line ends at deliver")
        check(Board.failedLine(r[1], newestMineAt: "A2", flying: false)?.canRetry == false, "not marked retryable by the Mac: no try again")
        check(Board.failedLine(r[1], newestMineAt: "A2", flying: false)?.because == "We could not reach them.", "no reason from the Mac: the board's own words")
        var reply = r[0]; reply.replyTo = "Z"
        var files = r[0]
        files.attachments = [Board.Attachment(id: "f", name: "f.txt", type: "text/plain", size: 1, kind: "file", url: "/api/attachment/f", preview: nil)]
        check(Board.failedLine(reply, newestMineAt: "A1", flying: false)?.canRetry == false
              && Board.failedLine(files, newestMineAt: "A1", flying: false)?.canRetry == false,
              "a reply or a message with files: no try again")
        check(Board.failedLine(r[4], newestMineAt: "A5", flying: false)?.canRetry == false, "a menu answer (wire): no try again")
        check(Board.failedLine(r[3], newestMineAt: "A4", flying: false) == nil, "a copy the Mac kept as one gets no failed line")
        check(Board.failedLine(r[0], newestMineAt: "A1", flying: true) == Board.FailedLine(button: "sending\u{2026}", canRetry: false, because: "Dana is not running."),
              "while this phone sends it again: sending…, not pressable")
        check(Board.failedLine(r[2], newestMineAt: "A3", flying: true)?.button == "sending\u{2026}" && Board.failedLine(r[2], newestMineAt: "A3", flying: false) == nil,
              "a row being sent again shows sending… only while this phone is the one sending it")
        let agentRow = Board.ChatRow(id: "g", atRaw: "A7", at: nil, text: "hi", who: .agent, notSent: Board.failedWords, resendable: true, retryable: true)
        check(Board.failedLine(agentRow, newestMineAt: nil, flying: false) == nil, "only the person's own messages")
        let mac = URL(string: "https://mac.example")!
        let req = Board.retryRequest(mac: mac, session: "dana", text: " Plain ", retryOf: "A1")
        let body = req?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        check(req?.httpMethod == "POST" && req?.url?.absoluteString == "https://mac.example/api/agent/dana/thread"
              && body?["text"] as? String == " Plain " && body?["retry_of"] as? String == "A1" && body?.count == 2,
              "Try again posts {text, retry_of} to the thread, the words exactly as the row holds them")
        check(Board.retryRequest(mac: mac, session: "dana", text: "x", retryOf: "") == nil && Board.retryRequest(mac: mac, session: "../x", text: "x", retryOf: "A1") == nil,
              "no row named, or a name the app does not accept: no request")
        check(Board.retryResult(status: 200, body: Data(#"{"delivery":{"state":"placed"}}"#.utf8)) == Board.RetrySaid(said: "Sent.", refused: false)
              && Board.retryResult(status: 200, body: Data(#"{"delivery":{"state":"unconfirmed"}}"#.utf8)).said == "We could not confirm it went. Check its window before sending it again."
              && Board.retryResult(status: 200, body: Data(#"{"delivery":{"state":"could_not"}}"#.utf8)) == Board.RetrySaid(said: "Message failed to deliver.", refused: false),
              "placed, unconfirmed and failed again are said as the board says them")
        check(Board.retryResult(status: 400, body: Data(#"{"error":"that message cannot be sent again"}"#.utf8)) == Board.RetrySaid(said: "That message cannot be sent again.", refused: true)
              && Board.retryResult(status: 503, body: nil) == Board.RetrySaid(said: "We could not send it again.", refused: true)
              && Board.retryResult(status: 0, body: nil) == Board.RetrySaid(said: Board.retryNoAnswer, refused: true),
              "a refusal says the Mac's words; no words, the board's; no answer, the board's no-answer line")
    }

    // What a read says: the conversation, the Mac's own reason, or no answer.
    let read = { (s: Int, b: String?) in Board.readThread(status: s, data: b.map { Data($0.utf8) }) }
    if case .thread = read(200, #"{"messages":[]}"#) { check(true, "a conversation") } else { check(false, "a conversation") }
    check(read(304, nil) == .unchanged && read(304, "") == .unchanged, "kosmos#7810: a 304 is the shown conversation, unchanged, never no answer")
    check(read(200, #"{"messages":null,"historyBecause":"we could not read this conversation"}"#) == .refused("we could not read this conversation"),
          "a history the Mac could not read says so, not that the Mac is not answering")
    check(read(404, #"{"error":"that name belongs to another session"}"#) == .refused("that name belongs to another session"),
          "a name the Mac refuses says the Mac's words")
    check(read(0, nil) == .noAnswer && read(502, "<html>") == .noAnswer && read(200, "<html>") == .noAnswer,
          "no answer, a gateway error or a page that is not the conversation are no answer")
    check(read(200, #"{"messages":[],"historyUnfilable":true,"historyBecause":"this conversation cannot be filed"}"#) == .refused("this conversation cannot be filed"),
          "a conversation the Mac cannot file says why, not that there are no messages")
    let draft = Board.parseThread(Data(#"{"messages":[{"at":"T","text":"git push --force","from":null,"kind":"kosmos","draft":true,"draftId":"d1"}]}"#.utf8))?.rows.first
    check(draft?.wayThrough == .draft, "words that sat unsent in the agent's box are a way-through row, never drawn as Kosmos speaking")
    // kosmos#8958: the draft's id, only in the Mac's shape and only on Kosmos's own draft row.
    func draftRow(_ json: String) -> Board.ChatRow? { Board.parseThread(Data(json.utf8))?.rows.first }
    let withId = draftRow(#"{"messages":[{"at":"T","text":"git push","from":null,"kind":"kosmos","draft":true,"draftId":"0123456789ab"}]}"#)
    check(withId?.draftId == "0123456789ab" && withId?.text == "git push", "a draft row carries its id and its words")
    check(draftRow(#"{"messages":[{"at":"T","text":"x","from":null,"kind":"kosmos","draft":true,"draftId":"d1"}]}"#)?.draftId == nil,
          "an id not in the Mac's shape is not taken (nothing could dismiss it)")
    check(draftRow(#"{"messages":[{"at":"T","text":"x","from":null,"kind":"kosmos","draftId":"0123456789ab"}]}"#)?.draftId == nil,
          "CONTROL: a row that is not a draft has no draft id")
    check(draftRow(#"{"messages":[{"at":"T","text":"x","from":"dana","kind":"agent","draft":true,"draftId":"0123456789ab"}]}"#)?.draftId == nil,
          "only Kosmos's own row is a draft to dismiss, as the board's m.kind === 'kosmos'")
    let dismiss = Board.draftDismissRequest(mac: URL(string: "http://mac.local:7777")!, session: "dana", id: "0123456789ab")
    check(dismiss?.httpMethod == "POST" && dismiss?.url?.path == "/api/agent/dana/unsent-draft/dismiss"
          && (dismiss?.httpBody).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: String] } == ["id": "0123456789ab"],
          "Dismiss posts the draft's id to the Mac's route")
    check(Board.draftDismissRequest(mac: URL(string: "http://mac.local:7777")!, session: "dana", id: "../x") == nil
          && Board.draftDismissRequest(mac: URL(string: "http://mac.local:7777")!, session: "dana", id: "0123456789ab\n") == nil,
          "no request for an id the Mac would refuse (a trailing newline included)")
    check(Board.draftDismissRequest(mac: URL(string: "http://mac.local:7777")!, session: "../x", id: "0123456789ab") == nil,
          "no request for a name that is not an agent's")
    check(Board.draftDismissed(status: 200) && Board.draftDismissed(status: 404), "dismissed, or already dismissed: gone either way")
    check(!Board.draftDismissed(status: 500) && !Board.draftDismissed(status: 403) && !Board.draftDismissed(status: 0),
          "a refusal or no answer: it stays")
    check(Board.usingDraft("", words: "git push") == "git push" && Board.usingDraft("  \n", words: "git push") == "git push",
          "into an empty box, the words alone")
    check(Board.usingDraft("first, \n", words: "git push") == "first,\ngit push", "after typed words, on a new line, as the board's dmDraftUse")
    check(Board.overOneMessage(Board.usingDraft("", words: String(repeating: "a", count: Board.maxMessage + 1)))
          && !Board.overOneMessage(Board.usingDraft("", words: String(repeating: "a", count: Board.maxMessage))),
          "a draft longer than one message is over (the chat then says draftTooLong); one exactly at the limit is not")
    check(!Board.overOneMessage("") && !Board.overOneMessage("  \n"), "an empty draft is not called too long, as the board's length test")
    if let t = Board.parseThread(Data(#"{"messages":[{"at":"A","text":"hi","from":"dana","kind":"agent"},{"at":"T","text":"x","from":null,"kind":"kosmos","draft":true,"draftId":"0123456789ab"}]}"#.utf8)) {
        let after = Board.withoutDraft(t, id: "0123456789ab")
        check(after.rows.count == 1 && after.rows.first?.text == "hi", "a dismissed draft goes at once, the agent's message stays")
    } else { check(false, "the draft thread parses") }
}

section("native chat: runs, times and day lines (Mona Lisa's slice 3a spec)")
do {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: "America/Chicago")!
    cal.locale = Locale(identifier: "en_GB")
    let at = { (s: String) in Board.isoDate(s)! }
    let now = at("2026-10-23T20:00:00Z")   // Friday 23 October, 3 pm in Chicago
    let row = { (id: String, when: String, who: Board.ChatRow.Who, way: Board.ChatRow.WayThrough?) in
        Board.ChatRow(id: id, atRaw: when, at: at(when), text: id, who: who, wayThrough: way)
    }
    let rows = [
        row("old", "2026-10-21T15:00:00Z", .agent, nil),
        row("y1", "2026-10-22T15:00:00Z", .person, nil),
        row("y2", "2026-10-22T15:01:00Z", .person, nil),
        row("t1", "2026-10-23T15:00:00Z", .person, nil),
        row("t2", "2026-10-23T15:01:00Z", .agent, nil),
        row("t3", "2026-10-23T15:02:00Z", .agent, nil),
        row("k", "2026-10-23T15:03:00Z", .kosmos, nil),
        row("t4", "2026-10-23T15:04:00Z", .agent, nil),
        row("q", "2026-10-23T15:05:00Z", .agent, .question),
        row("t5", "2026-10-23T15:06:00Z", .agent, nil),
    ]
    let items = Board.chatItems(rows, now: now, calendar: cal)
    let days = items.compactMap { if case .day(let s) = $0.kind { return s } else { return nil } }
    check(days == ["Wednesday 21 October", "Yesterday", "Today"], "a day line whenever the day changes: a date, Yesterday, Today")
    let runs = Dictionary(uniqueKeysWithValues: items.compactMap { item -> (String, (Bool, Bool))? in
        if case .row(let r, let first, let last) = item.kind { return (r.id, (first, last)) } else { return nil }
    })
    check(runs["y1"]! == (true, false) && runs["y2"]! == (false, true), "two from the same side are one run: the time goes on the last")
    check(runs["t1"]! == (true, true), "a new day starts a new run, even from the same side")
    check(runs["t2"]! == (true, false) && runs["t3"]! == (false, true), "the side changing ends a run")
    check(runs["t4"]! == (true, true) && runs["t5"]! == (true, true), "Kosmos's line and a way-through row stand alone and end the runs around them")
    check(Board.dayLine(at("2025-12-31T18:00:00Z"), now: now, calendar: cal) == "Wednesday 31 December 2025", "another year says the year")
    check(Set(items.map(\.id)).count == items.count, "every item has its own id")
}

section("native chat: what follows a new message down")
do {
    func r(_ id: String, _ at: String?) -> Board.ChatRow { Board.ChatRow(id: id, atRaw: at, at: Board.isoDate(at), text: id, who: .agent) }
    // kosmos#7265 (Josh 10-27): an open chat keeps the rows a read slides out of the latest window (carryDropped), and its
    // eager stack starts where it started at opening (eagerStart), so nothing above the reader moves.
    do {
        func rows(_ ids: ClosedRange<Int>) -> [Board.ChatRow] { ids.map { r("m\($0)", nil) } }
        let before = Board.Thread(rows: rows(10...14), olderCount: 10)   // m10..m14 at positions 10..14
        let slid = Board.Thread(rows: rows(12...16), olderCount: 12)     // two new messages pushed m10, m11 out
        let kept = Board.carryDropped(Board.Earlier(), previous: before, fresh: slid)
        check(kept.open && kept.rows.map(\.id) == ["m10", "m11"] && kept.before == 10 && kept.end == 12,
              "kosmos#7265: rows a read slid out are kept above the window (\(kept.rows.map(\.id)), \(kept.before)..<\(kept.end))")
        check(Board.shownRows(kept, thread: slid).map(\.id) == (10...16).map { "m\($0)" }, "and the chat still shows every row it showed, in order")
        check(!Board.hasGap(end: kept.end, olderCount: slid.olderCount), "with no gap left for a page to fetch")
        // Open already (a page loaded up to the window): only the new part is added, never a duplicate.
        var open = Board.Earlier(); open.open = true; open.rows = rows(5...9); open.before = 5; open.end = 10
        let more = Board.carryDropped(open, previous: before, fresh: slid)
        check(more.rows.map(\.id) == (5...11).map { "m\($0)" } && more.end == 12, "an open chat appends only what left: \(more.rows.map(\.id))")
        // CONTROLS: reads that do not overlap by id, a window that did not slide, and a page in flight change nothing.
        let other = Board.Thread(rows: [r("x1", nil), r("x2", nil)], olderCount: 12)
        check(Board.carryDropped(Board.Earlier(), previous: before, fresh: other) == Board.Earlier(), "CONTROL: reads that do not overlap carry nothing")
        check(Board.carryDropped(Board.Earlier(), previous: before, fresh: before) == Board.Earlier(), "CONTROL: an unchanged window carries nothing")
        var loading = Board.Earlier(); loading.loading = true
        check(Board.carryDropped(loading, previous: before, fresh: slid) == loading, "CONTROL: nothing is carried while a page is loading")
        check(Board.carryDropped(Board.Earlier(), previous: nil, fresh: slid) == Board.Earlier(), "CONTROL: nothing before the first read")
        // The eager stack keeps its first row as messages arrive: no row moves back to the lazy rows above the reader.
        let items = Board.chatItems(rows(1...50), now: Date(), calendar: .current)
        let from = items[Board.eagerStart(items, from: nil, eager: 40)].id
        let grown = Board.chatItems(rows(1...53), now: Date(), calendar: .current)
        check(grown[Board.eagerStart(grown, from: from, eager: 40)].id == from, "kosmos#7265: new messages leave the eager stack's first row where it was")
        check(grown[Board.eagerStart(grown, from: nil, eager: 40)].id != from, "CONTROL: without the kept start the boundary moves with each new message")
        check(Board.eagerStart(grown, from: "gone", eager: 40) == grown.count - 40, "a start no longer shown falls back to the last 40")
    }
    // kosmos#7346 review: with no send arrow, a Send that cannot go says why; nothing to send says nothing.
    do {
        let long = String(repeating: "word ", count: 2500)
        check(Board.dmSendBlocked(said: long, files: 0, uploading: 0, dictating: false, finishing: false) == Board.tooLongLine, "kosmos#7346: a message over the board's limit says it is too long")
        check(Board.dmSendBlocked(said: "hi", files: 0, uploading: 0, dictating: false, finishing: false) == nil, "CONTROL: a message that can go has no reason")
        check(Board.dmSendBlocked(said: "  ", files: 0, uploading: 0, dictating: false, finishing: false) == nil, "an empty box says nothing")
        check(Board.dmSendBlocked(said: "hi", files: 0, uploading: 0, dictating: true, finishing: false) == Board.sendStopDictating, "dictating says stop first")
        check(Board.dmSendBlocked(said: "a.png", files: 1, uploading: 1, dictating: false, finishing: false) == Board.stillAddingLine, "a file on its way says so")
        check(Board.dmSendBlocked(said: "hi", files: 0, uploading: 1, dictating: false, finishing: false) == nil, "CONTROL: words alone go while another upload runs (no file of theirs waits)")
        check(Board.roomPostBlocked(words: "@ann ", mentionOnly: true, read: true, files: 0, uploading: 0, dictating: false, finishing: false) == Board.roomOnlyMentionLine, "a room post of only the @name asks for words")
        check(Board.roomPostBlocked(words: "hello", mentionOnly: false, read: false, files: 0, uploading: 0, dictating: false, finishing: false) == Board.roomNotReadLine, "a room not read yet says it is loading")
        check(Board.roomPostBlocked(words: "hello", mentionOnly: false, read: true, files: Board.maxFiles + 1, uploading: 0, dictating: false, finishing: false) != nil, "too many files says so")
        // kosmos#9923: a file's address on the phone, pasted as words, is held with a reason (both composers).
        let sms = "file:///var/mobile/Library/SMS/Attachments/ab/11/ABC/report.pdf"
        check(Board.dmSendBlocked(said: sms, files: 0, uploading: 0, dictating: false, finishing: false) == Board.phoneFileLine, "kosmos#9923: a pasted SMS attachment address is held")
        check(Board.dmSendBlocked(said: "here it is " + sms + " thanks", files: 0, uploading: 0, dictating: false, finishing: false) == Board.phoneFileLine, "kosmos#9923: held among other words too")
        check(Board.dmSendBlocked(said: "FILE:///private/var/mobile/Library/Mobile%20Documents/x.pdf", files: 0, uploading: 0, dictating: false, finishing: false) == Board.phoneFileLine, "kosmos#9923: the /private form and an upper-case scheme are held")
        check(Board.dmSendBlocked(said: "file:///private/var/mobile/Containers/Shared/AppGroup/X/File%20Provider%20Storage/a.pdf", files: 0, uploading: 0, dictating: false, finishing: false) == Board.phoneFileLine, "kosmos#9923: a Files app (File Provider) address is held")
        let crash = "The file couldn't be opened: file:///private/var/mobile/Containers/Data/Application/X/Documents/a.json"
        check(Board.dmSendBlocked(said: crash, files: 0, uploading: 0, dictating: false, finishing: false) == Board.phoneFileLine, "kosmos#9923: a quoted error is held on the first Send")
        check(Board.dmSendBlocked(said: crash, files: 0, uploading: 0, dictating: false, finishing: false, warned: true) == nil, "kosmos#9923: Send again on the same words sends them (a quoted error, say)")
        check(Board.roomPostBlocked(words: sms, mentionOnly: false, read: true, files: 0, uploading: 0, dictating: false, finishing: false, warned: true) == nil, "kosmos#9923: a room post goes on the second Send")
        check(Board.dmSendBlocked(said: sms, files: 0, uploading: 0, dictating: true, finishing: false, warned: true) == Board.sendStopDictating, "kosmos#9923: being warned lifts only this hold, not dictation's")
        check(!Board.holdsPhoneFileAddress("FILE:///VAR/MOBILE/x"), "kosmos#9923: only the scheme's case varies; the path is matched as written")
        check(Board.phoneFileWarned(warnedText: sms, text: sms), "kosmos#9923: the same words after the line count as warned")
        check(!Board.phoneFileWarned(warnedText: sms, text: sms + " "), "kosmos#9923: changed words are warned again")
        check(!Board.phoneFileWarned(warnedText: nil, text: sms), "CONTROL kosmos#9923: never warned, not warned")
        check(Board.dmSendBlocked(said: sms, files: 1, uploading: 1, dictating: false, finishing: false) == Board.phoneFileLine, "kosmos#9923: the phone-file line comes before still adding")
        check(Board.dmSendBlocked(said: sms, files: 1, uploading: 1, dictating: false, finishing: false, warned: true) == Board.stillAddingLine, "kosmos#9923: once warned, a file on its way still holds")
        check(!Board.holdsPhoneFileAddress("file://localhost/var/mobile/x"), "CONTROL kosmos#9923: the localhost form is not held (rare; in the plan)")
        check(Board.holdsPhoneFileAddress("file:///private/var/containers/Bundle/Application/X/App.app/a.pdf"), "kosmos#9923: an app bundle's file under /var/containers is held")
        check(!Board.holdsPhoneFileAddress("file:///private/var/Containers/Bundle/a.pdf"), "CONTROL kosmos#9923: /var/containers is matched as written too")
        check(!Board.holdsPhoneFileAddress("myfile:///var/mobile/x"), "kosmos#9923: file:// inside a longer scheme is not an address")
        check(Board.holdsPhoneFileAddress("(file:///var/mobile/x)"), "kosmos#9923: an address in brackets is still held")
        check(Board.roomPostBlocked(words: sms, mentionOnly: false, read: false, files: 0, uploading: 0, dictating: false, finishing: false, warned: true) == Board.roomNotReadLine, "kosmos#9923: being warned does not lift the room's loading hold")
        check(Board.roomPostBlocked(words: sms, mentionOnly: false, read: true, files: 0, uploading: 0, dictating: false, finishing: false) == Board.phoneFileLine, "kosmos#9923: a room post is held the same way")
        check(Board.dmSendBlocked(said: "open file:///Users/me/notes.md please", files: 0, uploading: 0, dictating: false, finishing: false) == nil, "CONTROL kosmos#9923: a Mac path goes; the agent can open it")
        check(Board.dmSendBlocked(said: "the folder /var/mobile/ on a phone", files: 0, uploading: 0, dictating: false, finishing: false) == nil, "CONTROL kosmos#9923: words about the folder, with no address, go")
        check(Board.roomPostBlocked(words: "file:///private/var/folders/x/T/a.txt", mentionOnly: false, read: true, files: 0, uploading: 0, dictating: false, finishing: false) == nil, "CONTROL kosmos#9923: a Mac temp folder is not a phone folder")
        check(Board.roomPostBlocked(words: "hello", mentionOnly: false, read: true, files: 1, uploading: 0, dictating: false, finishing: false) == nil, "CONTROL: a room post that can go has no reason")
        check(Board.roomPostBlocked(words: "", mentionOnly: false, read: false, files: 0, uploading: 0, dictating: false, finishing: false) == nil, "an empty room box says nothing")
        check(Board.dmSendBlocked(said: long, files: 1, uploading: 1, dictating: true, finishing: true) == Board.sendWaitWords, "the last words landing comes first, before every other reason")
        check(Board.roomPostBlocked(words: "hi", mentionOnly: true, read: false, files: 1, uploading: 1, dictating: true, finishing: true) == Board.sendWaitWords, "and in a room")
        check(Board.roomPostBlocked(words: "hi", mentionOnly: true, read: false, files: 1, uploading: 1, dictating: true, finishing: false) == Board.sendStopDictating, "then dictating")
    }
    // kosmos#7348 (Josh 10-27): the sent text filling back into the box just after a send is caught; anything else is not.
    do {
        let t0 = Date(timeIntervalSince1970: 1_000_000)
        let sent = "Let's add a little margin inside the bubbles"
        check(Board.refilledWithSent(sent, was: "", sent: sent, sentAt: t0, now: t0.addingTimeInterval(1)), "kosmos#7348: the sent text back in the box a second later is caught")
        check(Board.refilledWithSent(sent + " ", was: "", sent: sent, sentAt: t0, now: t0.addingTimeInterval(4)), "and with a trailing space, as dictation leaves it")
        check(!Board.refilledWithSent(sent, was: "", sent: sent, sentAt: t0, now: t0.addingTimeInterval(6)), "CONTROL: after the window it is the person typing it again")
        check(!Board.refilledWithSent("Let's add a little", was: "", sent: sent, sentAt: t0, now: t0.addingTimeInterval(1)), "CONTROL: different words are the person's")
        check(!Board.refilledWithSent("", was: "", sent: sent, sentAt: t0, now: t0.addingTimeInterval(1)), "CONTROL: an empty box is not a refill")
        check(!Board.refilledWithSent(sent, was: "", sent: nil, sentAt: nil, now: t0), "CONTROL: nothing sent, nothing to catch")
        // Review: typing a longer word that begins with the sent text passes through it one letter at a time.
        check(!Board.refilledWithSent("ok", was: "o", sent: "ok", sentAt: t0, now: t0.addingTimeInterval(1)), "kosmos#7348 review: typing through the sent text is not a refill")
        check(Board.refilledWithSent("ok", was: "", sent: "ok", sentAt: t0, now: t0.addingTimeInterval(1)), "CONTROL: the same text from an empty box in one change is")
    }
    let before = Board.Thread(rows: [r("a", "T1"), r("b", "T2")], olderCount: 5)
    let shifted = Board.Thread(rows: [r("b", "T2"), r("c", "T3")], olderCount: 6)
    check(Board.followKey(before) != Board.followKey(shifted), "at the Mac's 200-row cap the count stays the same, and the key still moves")
    let withQuestion = Board.Thread(rows: [r("a", "T1"), r("b", "T2"), r("q", nil)], olderCount: 5)
    let newUnderQuestion = Board.Thread(rows: [r("a", "T1"), r("b", "T2"), r("c", "T3"), r("q", nil)], olderCount: 5)
    check(Board.followKey(withQuestion) != Board.followKey(newUnderQuestion), "a new message above the Mac's untimed question row moves the key")
    check(Board.followKey(before) == Board.followKey(Board.Thread(rows: [r("a", "T1"), r("b", "T2")], olderCount: 5)), "the same conversation read again does not")
    // kosmos#7420 review 5 and 7: a read moves a drawn list only when the end of the list changed, or the list is not held there.
    let quietRead = { (from: Board.Thread?, to: Board.Thread, pinned: Bool, end: Bool, seen: Bool, anchored: Bool, drawn: Bool, settled: Bool) in
        Board.readLeavesDrawnEndAlone(before: from, after: to, pinned: pinned, endVisible: end, endSeen: seen, anchorAtEnd: anchored, drawn: drawn, settled: settled)
    }
    let olderLanded = Board.Thread(rows: [r("z", "T0"), r("a", "T1"), r("b", "T2")], olderCount: 4)
    check(quietRead(before, before, true, true, true, true, true, true), "the same newest row at a drawn, settled end: not moved")
    check(quietRead(before, olderLanded, true, true, true, true, true, true), "older rows landing above the same newest row: not moved")
    check(!quietRead(before, shifted, true, true, true, true, true, true), "a new newest row is followed")
    check(!quietRead(withQuestion, newUnderQuestion, true, true, true, true, true, true), "a new message above the untimed question row is followed")
    check(!quietRead(before, withQuestion, true, true, true, true, true, true), "a question row arriving last is followed")
    check(!quietRead(nil, before, true, true, true, true, true, true), "the first rows of a chat are followed")
    check(!quietRead(before, before, false, true, true, true, true, true), "a reader who is not kept at the newest is not this case")
    check(!quietRead(before, before, true, false, true, true, true, true), "the end not showing: taken back")
    check(!quietRead(before, before, true, true, false, true, true, true), "a chat whose end was never drawn is still taken there")
    check(!quietRead(before, before, true, true, true, false, true, true), "with the anchor let go nothing holds the list: put back")
    check(!quietRead(before, before, true, true, true, true, false, true), "nothing drawn: not left alone")
    check(!quietRead(before, before, true, true, true, true, true, false), "a chat still opening is still taken to the newest")
}

section("native chat: what a send's answer means")
do {
    let res = { (s: Int, b: String?) in Board.sendResult(status: s, body: b.map { Data($0.utf8) }) }
    check(res(200, #"{"delivery":{"state":"placed","at":"T1"},"recorded":true}"#) == .kept(at: "T1"), "placed and kept: the row is at T1")
    check(res(200, #"{"delivery":{"state":"held","at":"T2","because":"held: x"},"recorded":true}"#) == .kept(at: "T2"),
          "kosmos#11466: held is kept and shown as sent (the Mac sends it itself), so the app never offers to send it twice")
    check(res(200, #"{"delivery":{"state":"could_not","at":"T3","because":"x"},"recorded":true}"#) == .keptUndelivered(at: "T3", note: "Message failed to deliver")
          && res(200, #"{"delivery":{"state":"could_not","at":"T4","duplicateOf":"T1"},"recorded":true}"#) == .keptUndelivered(at: "T4", note: "Not sent"),
          "could_not is kept, undelivered: never shown as sent; its row says the board's failed words (a kept copy, Not sent), as the row will once read")
    check(res(200, #"{"delivery":{"state":"placed","at":"T4"},"recorded":false}"#) == .taken, "placed but no row kept: shown as sent until a read holds the words")
    check(res(200, #"{"delivery":{"state":"unconfirmed","at":"T5"},"recorded":true}"#) == .keptUndelivered(at: "T5", note: "Not confirmed"),
          "unconfirmed is never shown as sent: it reads Not confirmed, as the board says it could not confirm")
    check(res(200, #"{"delivery":{"state":"unconfirmed"},"recorded":false}"#) == .unconfirmed, "unconfirmed and not kept: Not confirmed, never sent and never offered again (it may have arrived)")
    check(res(200, #"{"delivery":{"state":"held"},"recorded":false}"#) == .refused(nil), "held and not kept typed nothing")
    check(res(409, #"{"error":"Dana is at its trust prompt"}"#) == .refused("Dana is at its trust prompt"), "a refusal keeps the Mac's words")
    check(res(0, nil) == .noAnswer, "no answer is no answer")
    check(res(502, #"{"error":"the tunnel dropped"}"#) == .noAnswer && res(504, nil) == .noAnswer && res(500, #"{"error":"x"}"#) == .noAnswer,
          "a 5xx, words or not, is no answer (it may have arrived), so a retry reads first")
    check(res(400, #"{"error":"x"}"#) == .refused("x") && res(499, nil) == .refused(nil), "CONTROL: a 4xx is still a refusal")
    check(Board.isWebLink(URL(string: "https://example.com/a")!) && Board.isWebLink(URL(string: "HTTP://example.com")!),
          "web addresses stay links")
    check(!Board.isWebLink(URL(string: "tel:+15555550100")!) && !Board.isWebLink(URL(string: "mailto:a@example.com")!)
          && !Board.isWebLink(URL(string: "shortcuts://run-shortcut?name=x")!) && !Board.isWebLink(URL(string: "https:nohost")!),
          "any other address behind a message's words is not a link")
    check(Board.pendingState(after: .kept(at: "T")) == .kept(at: "T") && Board.pendingState(after: .noAnswer) == .failed(reason: nil)
          && Board.pendingState(after: .refused("x")) == .failed(reason: "x"), "each answer's pending state")
    // kosmos#8246: the chat buzzes when this set gains an id: refused and no-answer sends are in it, the rest are not.
    do {
        var a = Board.PendingSend(id: "a", text: "x", at: Date()); a.state = .failed(reason: "no")
        var b = Board.PendingSend(id: "b", text: "y", at: Date()); b.state = .failed(reason: nil)
        var c = Board.PendingSend(id: "c", text: "z", at: Date()); c.state = .unconfirmed
        let d = Board.PendingSend(id: "d", text: "w", at: Date())
        var e = Board.PendingSend(id: "e", text: "v", at: Date()); e.state = .keptUndelivered(at: "T", note: Board.failedWords)
        var f = Board.PendingSend(id: "f", text: "u", at: Date()); f.state = .kept(at: "T")
        check(Board.failedPendingIDs([a, b, c, d, e, f]) == ["a", "b", "e"],
              "refused, unanswered and Not sent are failed; not confirmed, sending and kept (held to send included) are not")
        check(Board.failedPendingIDs([]).isEmpty, "CONTROL: nothing pending, nothing failed")
    }
    check(Board.notSentLine(agentRunning: true, name: "Dana") == ("Not sent. Tap to try again.", true)
          && Board.notSentLine(agentRunning: false, name: "Dana") == ("Not sent. Dana isn't running on your computer.", false),
          "the spec's not-sent line, with no retry while the agent is not running")
}

section("native chat: a message's links (kosmos#7014)")
do {
    let links = { (s: String) in Board.messageLinks(s).map(\.absoluteString) }
    check(links("The report is at https://example.com/q3") == ["https://example.com/q3"], "a plain web address is a link")
    check(links("See [the **full** report](https://example.com/q3) now") == ["https://example.com/q3"], "a Markdown link's address")
    // One link in two runs, built by hand: Foundation does not style link words today, so no message text splits one.
    var split = AttributedString("the full report")
    split.link = URL(string: "https://example.com/q3")
    let mid = split.index(split.startIndex, offsetByCharacters: 4)
    split[mid..<split.index(mid, offsetByCharacters: 4)].inlinePresentationIntent = .stronglyEmphasized
    check(split.runs.count == 3 && split.runs.allSatisfy { $0.link != nil }, "CONTROL: the hand-built link really is in three runs, each carrying it")
    check(Board.links(in: split).map(\.absoluteString) == ["https://example.com/q3"], "one link split into runs by its styling counts once")
    check(links("[one](https://a.example) and [two](https://a.example)") == ["https://a.example", "https://a.example"],
          "two links to the same place, apart, are two")
    check(links("[call us](tel:+15555550100), [mail](mailto:a@example.com) or [open](shortcuts://run)").isEmpty,
          "an address that is not a web page is not a link, whatever its words")
    check(links("write to a@example.com").isEmpty, "an email address in the text is not a link (the detector reads it as mailto:)")
    check(links("[site](https://example.com) and http://b.example/x") == ["https://example.com", "http://b.example/x"], "links in order")
    // kosmos#10659: an address written hard against a table pipe. The detector alone finds nothing in "https://a.example|".
    check(links("| site |\n|---|\n|https://a.example|") == ["https://a.example"], "an address hard against a table's pipes is a link")
    check(links("x |https://a.example| y |https://b.example/p?q=1|") == ["https://a.example", "https://b.example/p?q=1"],
          "two such addresses, in order, each without its pipe")
    // Foundation's Markdown links an address with a query itself, and took the pipe in (https://b.example/p?q=1%7C on main).
    check(links("|https://b.example/p?q=1|") == ["https://b.example/p?q=1"], "an address Markdown linked keeps no pipe")
    check(links("[the | sheet](https://b.example/a%7Cb)") == ["https://b.example/a%7Cb"],
          "CONTROL: a Markdown link whose words have an inner pipe keeps its address, pipe and all")
    check(links("|https://b.example/\u{FC}?q=1|") == ["https://b.example/%C3%BC?q=1"], "a non-ASCII address Markdown linked keeps no pipe")
    // A pipe inside an address is part of it, as on main: only a pipe at a cell's edge is cut.
    check(links("https://fonts.example/css?family=Roboto|Open+Sans") == ["https://fonts.example/css?family=Roboto%7COpen+Sans"],
          "a pipe inside an address stays in it")
    check(links("see https://maps.example/s?m=red|40.7,-74.0 ok") == ["https://maps.example/s?m=red%7C40.7,-74.0"],
          "a pipe inside a bare address with no query of Markdown's stays in it")
    // A www. address is the detector's alone (Markdown leaves it), and main took its edge pipe in: http://www.a.example/p%7C.
    check(links("|www.a.example/p|") == ["http://www.a.example/p"], "a www. address the detector links keeps no edge pipe")
    check(links("go www.a.example/p|q now") == ["http://www.a.example/p%7Cq"], "a pipe inside an address only the detector links stays in it")
    check(links("see google.com/a|b") == ["http://google.com/a%7Cb"], "a pipe inside an address with no scheme stays in it")
    check(links("see google.com/a||b now") == ["http://google.com/a%7C%7Cb"], "two pipes inside an address stay in it")
    check(links("| x |https://a.example||") == ["https://a.example"], "an address before a run of edge pipes is a link")
    check(links("[site|](https://b.example/a%7C)") == ["https://b.example/a%7C"], "a Markdown link with words of its own keeps its address")
    check(links("<https://a.example/p|q>") == ["https://a.example/p%7Cq"], "an autolink with a pipe inside keeps it")
    check(links("[https://a.example/p|q](https://a.example/p%7Cq)") == ["https://a.example/p%7Cq"],
          "a Markdown link whose words are its address keeps its address")
    check(links("| https://a.example |") == ["https://a.example"], "CONTROL: with spaces round it, as before")
    check(links("a|b and c|d").isEmpty, "pipes alone make no link")
    // The link sits on the address's own letters in the drawn text, not on the pipes beside it.
    let piped = Board.messageText("|https://a.example|")
    check(piped.runs.filter { $0.link != nil }.map { String(piped[$0.range].characters) } == ["https://a.example"],
          "the link covers the address, not its pipes")
}

section("native chat: the links VoiceOver can open from a message (kosmos#10605)")
do {
    let names = { (s: String, p: Board.LinkPreview?) in Board.messageLinkChoices(s, preview: p).map(\.name) }
    let card = { (u: String) in Board.LinkPreview(url: URL(string: u)!, site: "Made Up", title: "T", description: nil, image: nil) }
    check(names("no links here", nil).isEmpty, "a message with no link offers none")
    check(names("see https://example.com/q3", nil) == ["Open link to example.com"], "one link is not numbered")
    check(names("[a](https://a.example) then http://b.example/x", nil) == ["Open link 1 to a.example: a", "Open link 2 to b.example"],
          "two links are numbered, in order, named by host (kosmos#12082: [a] reads its words, the bare address none)")
    check(Board.messageLinkChoices("[a](https://a.example/p)", preview: nil).map(\.url.absoluteString) == ["https://a.example/p"],
          "each choice opens its own address")
    check(names("plain words", card("https://c.example:8443/x")) == ["Open link to c.example:8443"],
          "the preview card's address is offered, named by its host and port, never the page's site name")
    check(names("[a](https://www.c.example/y)", card("https://C.example/x")) == ["Open link to www.c.example: a"],
          "no second choice for a card whose site a message link already opens (case and www. aside)")
    check(names("[a](https://a.example) and http://b.example", card("https://c.example/x"))
          == ["Open link 1 to a.example: a", "Open link 2 to b.example", "Open link 3 to c.example"],
          "review 1: the card is numbered on after the message's links, one list")
    check(names("see https://x.example:8443/a", nil) == ["Open link to x.example:8443"],
          "review 1: a message link keeps its port in its name, as the sheet shows its host")
    check(Board.linkChoices([URL(string: "https://t.example/1")!, URL(string: "https://t.example/2")!]).map(\.name)
          == ["Open link 1 to t.example", "Open link 2 to t.example"], "a room table's links are named the same way")
    check(Board.linkChoices([]).isEmpty, "review 3: a table with no link offers no choice")
    check(Board.linkChoices(items: [(URL(string: "https://t.example/1")!, "one"), (URL(string: "https://t.example/2")!, nil)]).map(\.name)
          == ["Open link 1 to t.example: one", "Open link 2 to t.example"], "#12082: a table's cell links carry their words (MessageTableView)")
    check(names("", card("https://c.example/x")) == ["Open link to c.example"],
          "review 3: an outside room post (no linked words) still offers its card")
    check(Board.linksActionName == "Links in this message" && Board.linksTitle == "Links", "the Android chat's words")
    let table = (1...60).map { "| row \($0) | https://t\($0).example |" }.joined(separator: "\n")
    let many = Board.messageLinkChoices("| a | b |\n|---|---|\n" + table, preview: nil)
    check(many.count == 60 && many.first?.name == "Open link 1 to t1.example" && many.last?.name == "Open link 60 to t60.example",
          "a 60-link table gives all 60 choices, numbered")
    // kosmos#12082: a link's own words are read after its number; a bare address keeps today's wording.
    check(names("[release notes](https://g.example/r) and https://g.example/s", nil)
          == ["Open link 1 to g.example: release notes", "Open link 2 to g.example"], "#12082: words when the link has them")
    check(names("[notes](https://a.example/n)", card("https://c.example/x")) == ["Open link 1 to a.example: notes", "Open link 2 to c.example"],
          "#12082: the preview card's address is read with no words (its title is the page's)")
    check(Board.linkWords("  release \n notes ", url: URL(string: "https://g.example/r")!) == "release notes", "#12082: spaces made one")
    check(Board.linkWords("   ", url: URL(string: "https://g.example/r")!) == nil, "#12082: blank words are none")
    check(Board.linkWords("G.example/r/", url: URL(string: "https://g.example/r")!) == nil, "#12082: words that are the address are none")
    check(Board.linkWords("www.g.example", url: URL(string: "https://g.example/r")!) == nil, "#12082: words that are the host are none")
    check(Board.linkWords("g.example/other", url: URL(string: "https://g.example/r")!) == "g.example/other", "#12082: another address is words")
    let emoji = Board.linkWords(String(repeating: "\u{1F600}", count: 70), url: URL(string: "https://g.example/r")!) ?? ""
    check(emoji.unicodeScalars.count == Board.linkWordsMax + 1 && emoji.hasSuffix("\u{1F600}\u{2026}"), "#12082: cut by unicode scalars, as Android counts code points")
    // The cases Android's ChatMarkdownTest reads too (test-support/linkwords-12082-cases.json).
    let repo12082 = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let raw12082 = (try? Data(contentsOf: repo12082.appendingPathComponent("test-support/linkwords-12082-cases.json"))) ?? Data()
    let cases12082 = ((try? JSONSerialization.jsonObject(with: raw12082)) as? [String: Any])?["cases"] as? [[String: Any]] ?? []
    check(Board.linkHost(URL(string: "http://[::1]/a")!) == "::1" && Board.linkHost(URL(string: "http://x.example:0080/a")!) == "x.example:80",
          "#12083: an IPv6 host without brackets, a port read as a number (Android's ChatMarkdownTest pins the same)")
    check(cases12082.count >= 10, "#12082: the shared link word cases were read (\(cases12082.count))")
    for c in cases12082 {
        let got = names(c["text"] as? String ?? "", nil)
        check(got == (c["labels"] as? [String] ?? ["?"]), "#12082 case '\(c["name"] as? String ?? "?")': \(got)")
    }
}

section("native chat: a question's buttons and a permission card (kosmos#7016)")
do {
    func thread(_ json: String) -> Board.Thread? { Board.parseThread(Data(json.utf8)) }
    let q = #"{"messages":[{"at":null,"text":"Tuesday or Wednesday?","from":"cleo","kind":"question"}],"question":{"text":"Launch email\nTuesday or Wednesday?\n❯ 1. Tuesday"},"asking":true,"asked":"Tuesday or Wednesday?","presence":"on","options":[{"n":1,"label":"Tuesday"},{"n":2,"label":"Wednesday","lasting":true},{"n":"3","label":"bad"}]}"#
    let t = thread(q)!
    check(t.choices?.options == [Board.ChoiceOption(n: 1, label: "Tuesday", lasting: false), Board.ChoiceOption(n: 2, label: "Wednesday", lasting: true)]
          && t.choices?.asked == "Tuesday or Wednesday?", "the options and the question's identity, an unreadable option dropped")
    check(Board.choices(for: t.rows[0], in: t) != nil, "the question row takes the buttons")
    check(thread(q.replacingOccurrences(of: #""asking":true"#, with: #""asking":false"#))?.choices == nil, "not asking now: no buttons")
    check(thread(q.replacingOccurrences(of: #""presence":"on""#, with: #""presence":"off""#))?.choices == nil, "composer closed: no buttons")
    check(thread(q.replacingOccurrences(of: #""presence":"on""#, with: #""presence":"unsure""#))?.choices != nil, "CONTROL: presence unsure keeps them")
    check(thread(q.replacingOccurrences(of: #""asked":"Tuesday or Wednesday?""#, with: #""asked":"""#))?.choices == nil, "no identity: no buttons")
    let reported = thread(q.replacingOccurrences(of: #""kind":"question"}"#, with: #""kind":"question","reported":true}"#))!
    check(Board.choices(for: reported.rows[0], in: reported) == nil, "the agent's own reported words take no buttons")
    // The key: the same words with other options, or another header, are a new question.
    let other = thread(q.replacingOccurrences(of: #""label":"Wednesday""#, with: #""label":"Thursday""#))!
    let header = thread(q.replacingOccurrences(of: "Launch email", with: "Newsletter"))!
    let cursor = thread(q.replacingOccurrences(of: "❯ 1. Tuesday", with: "  1. Tuesday"))!
    check(other.choices!.key != t.choices!.key && header.choices!.key != t.choices!.key, "other options or another header: a new question")
    check(cursor.choices!.key == t.choices!.key, "a highlight moving below the question line is the same question")
    check(Board.choiceHead("Launch email\nTuesday or Wednesday?\n 1. Tuesday", asked: "Tuesday or Wednesday?") == "Launch email\nTuesday or Wednesday?",
          "the head is the lines up to the question line")

    // The permission card.
    let p = #"{"messages":[{"at":null,"text":"Do you want to proceed?","from":"eli","kind":"question","permission":{"kind":"delete","says":"Clear the export","target":"rm -rf exports","detail":"Bash command","reason":"Deletes always ask.","allow":1,"deny":3}}],"asking":true,"asked":"Do you want to proceed?","presence":"on","options":[{"n":3,"label":"No"},{"n":2,"label":"Yes, and don't ask again","lasting":true},{"n":1,"label":"Yes"}]}"#
    let pt = thread(p)!
    let perm = pt.rows[0].permission!
    check(perm == Board.Permission(kind: "delete", says: "Clear the export", target: "rm -rf exports", detail: "Bash command", reason: "Deletes always ask.", allow: 1, deny: 3),
          "the Mac's reading of the prompt")
    check(Board.permissionAsk(perm) == "Wants to run a command that deletes files: rm -rf exports.", "the ask, in the board's words")
    let noTarget = Board.Permission(kind: "mystery", says: nil, target: nil, detail: nil, reason: nil, allow: 1, deny: 2)
    check(Board.permissionAsk(noTarget) == "Wants to do something that needs your permission.", "an unknown kind and no target")
    let card = Board.cardButtons(pt.choices!, perm)
    check(card?.allow.label == "Yes" && card?.deny.label == "No" && card?.more.map(\.n) == [2],
          "Allow and Deny are the prompt's own options by number; the rest are under Show details")
    let noDeny = Board.Permission(kind: "edit", says: nil, target: nil, detail: nil, reason: nil, allow: 1, deny: 9)
    check(Board.cardButtons(pt.choices!, noDeny) == nil, "no card unless both Allow and Deny are among the options")
    let notQuestion = thread(#"{"messages":[{"at":null,"text":"x","from":"eli","permission":{"allow":1,"deny":2}}]}"#)!.rows[0]
    check(notQuestion.permission == nil && notQuestion.wayThrough == nil, "a permission only on a question row, and it takes no buttons")
    check(thread(#"{"messages":[{"at":null,"text":"x","from":"eli","kind":"question","permission":null}]}"#)!.rows[0].wayThrough == .question,
          "a question with permission null is a plain question")
    // The board's strictness: a whole number, and only true.
    let loose = thread(#"{"messages":[],"asking":1,"asked":"Q","options":[{"n":1,"label":"a"}]}"#)
    check(loose?.choices == nil, "asking 1 is not true")
    let boolN = thread(#"{"messages":[],"asking":true,"asked":"Q","options":[{"n":true,"label":"a"},{"n":1.5,"label":"b"},{"n":2,"label":"c","lasting":1}]}"#)
    check(boolN?.choices?.options == [Board.ChoiceOption(n: 2, label: "c", lasting: false)], "n true or 1.5 is no option; lasting 1 is not lasting")

    // A press, as the board sends it.
    let mac = URL(string: "https://studio.kosmosplus.com")!
    let plain = Board.pressRequest(mac: mac, session: "cleo", option: .init(n: 1, label: "Tuesday", lasting: false), asked: "Q?")!
    let body = try! JSONSerialization.jsonObject(with: plain.httpBody!) as! [String: Any]
    check(plain.httpMethod == "POST" && plain.url?.path == "/api/agent/cleo/thread" && body["text"] as? String == "1" && body["chose"] as? String == "Tuesday"
          && body["asked"] as? String == "Q?" && body["lasting"] == nil && plain.value(forHTTPHeaderField: "Content-Type") == "application/json",
          "the digit typed, the option's words, the question it answers; no lasting")
    let lasting = Board.pressRequest(mac: mac, session: "cleo", option: .init(n: 2, label: "W", lasting: true), asked: "Q?")!
    check((try! JSONSerialization.jsonObject(with: lasting.httpBody!) as! [String: Any])["lasting"] as? Bool == true, "a lasting choice confirms it")
    check(Board.pressRequest(mac: mac, session: "../x", option: .init(n: 1, label: "a", lasting: false), asked: "Q") == nil, "not an agent's name: no request")

    // kosmos#7020: a permission card's press names its request; the request is part of the question's identity.
    let reqA = String(repeating: "a", count: 64), reqB = String(repeating: "b", count: 64)
    let named = Board.pressRequest(mac: mac, session: "cleo", option: .init(n: 1, label: "Yes", lasting: false), asked: "Q?", request: reqA)!
    check((try! JSONSerialization.jsonObject(with: named.httpBody!) as! [String: Any])["request"] as? String == reqA, "#7020: the press names its request")
    check(body["request"] == nil, "#7020 CONTROL: a press with no request names none")
    let permThread = { (req: String, reported: Bool) in thread(#"{"messages":[{"at":"2026-10-24T05:00:00Z","kind":"question","from":"cleo","text":"Do you want to proceed?","reported":"#
        + (reported ? "true" : "false") + #","permission":{"kind":"command","allow":1,"deny":2,"request":""# + req
        + #""}}],"asking":true,"asked":"Q","options":[{"n":1,"label":"Yes"},{"n":2,"label":"No"}]}"#) }
    let tA = permThread(reqA, false), tB = permThread(reqB, false)
    check(tA?.choices?.request == reqA, "#7020: the live question row's request is read")
    check(tA?.choices?.key != nil && tA?.choices?.key != tB?.choices?.key, "#7020: the same words with another request are another question")
    check(tA?.choices?.key == permThread(reqA, false)?.choices?.key, "#7020 CONTROL: the same request keeps its key")
    check(permThread(reqA, true)?.choices?.request == nil, "#7020: a reported question's request is not used")
    check(permThread("not-a-request", false)?.choices?.request == nil && permThread(reqA.uppercased(), false)?.choices?.request == nil,
          "#7020: only a request the Mac makes (64 lowercase hex)")
    check(thread(#"{"messages":[],"asking":true,"asked":"Q","options":[{"n":1,"label":"a"}]}"#)?.choices?.request == nil, "#7020: no card, no request")

    // What its answer means.
    let res = { (s: Int, b: String?) in Board.pressResult(status: s, body: b.map { Data($0.utf8) }) }
    check(res(200, #"{"delivery":{"state":"placed"}}"#) == .sent, "placed is sent")
    check(res(200, #"{"delivery":{"state":"could_not","because":"a message is being typed to it right now"}}"#)
          == .refused("A message is being typed to it right now."), "could_not typed nothing: the Mac's reason, as a sentence")
    check(res(200, #"{"delivery":{"state":"unconfirmed","because":"its question was still on its screen"}}"#)
          == .notSure(Board.choiceUnsure + " Its question was still on its screen."), "unconfirmed may have gone: the board's sentence and its reason")
    check(res(200, #"{}"#) == .notSure(Board.choiceUnsure) && res(0, nil) == .notSure(Board.choiceUnsure) && res(502, #"{"error":"x"}"#) == .notSure(Board.choiceUnsure),
          "a 200 with no verdict, no answer, or a 5xx may have gone")
    check(res(409, #"{"error":"its question is no longer on its screen, so we did not send the answer."}"#)
          == .refused("Its question is no longer on its screen, so we did not send the answer."), "a refusal keeps the Mac's words")
    check(res(409, nil) == .refused("That did not go; try again."), "a refusal with no words")
    check(Board.PressResult.sent.mayHaveSent && Board.PressResult.notSure("x").mayHaveSent && !Board.PressResult.refused("x").mayHaveSent, "which may have gone")
    check(Board.sentence("ok!") == "Ok!" && Board.sentence("  ") == "" && Board.sentence(nil) == "", "a sentence keeps its own stop")

    // What the buttons show (dmChoicesHtml).
    func st(_ part: Board.ChoicesPart, pressing: Bool = false, typing: Bool = false, answered: (sure: Bool, n: Int)? = nil,
            armedN: Int? = nil, unsure: Bool = false) -> Board.ChoicesState {
        Board.choicesState(part, pressing: pressing, typing: typing, answered: answered, armedN: armedN, unsure: unsure)
    }
    let main = Board.ChoicesPart.main(allow: 1, deny: 3)
    check(st(.plain) == Board.ChoicesState(), "nothing happening: pressable, no line")
    check(st(.plain, typing: true) == Board.ChoicesState(off: true), "a typed send in the air: off, nothing said")
    check(st(.plain, pressing: true).note == "Sending\u{2026}" && st(.plain, pressing: true).off, "a press in the air: off, Sending…")
    check(st(.more, pressing: true).note == nil && st(main, pressing: true).note == "Sending\u{2026}", "on a card, Sending… is said once, under Allow and Deny")
    check(st(.plain, answered: (true, 1)) == Board.ChoicesState(off: true, note: "Sent."), "sure: off, Sent.")
    check(st(main, answered: (true, 1)) == Board.ChoicesState(off: true, note: "Allowed.", settled: true)
          && st(main, answered: (true, 3)).note == "Denied." && st(main, answered: (true, 2)) == Board.ChoicesState(off: true, note: "Sent."),
          "a card says what was chosen, in place of the buttons; a lasting choice says Sent.")
    check(st(.more, answered: (true, 2)).note == nil, "Show details says nothing after a press")
    check(st(.plain, answered: (false, 1), unsure: true) == Board.ChoicesState(off: true, note: Board.choiceUnsure, danger: true),
          "not sure: off for the lock, and the danger line")
    check(st(.plain, armedN: 2).note == Board.choiceArmNote && st(.more, armedN: 2).note == Board.choiceArmNote && st(main, armedN: 1).note == Board.choiceArmNote
          && st(main).note == nil, "the arm note goes with the part that holds the armed choice")
    check(st(.plain, armedN: 2, unsure: true).note == Board.choiceArmNote, "a new arm outranks an old not-sure line")
    check(st(.more, unsure: true).note == nil, "Show details never says the not-sure line")

    // Arm and confirm (#6172).
    let t0 = Date(timeIntervalSince1970: 1000)
    let last = Board.ChoiceOption(n: 2, label: "W", lasting: true)
    check(Board.armStep(nil, option: .init(n: 1, label: "T", lasting: false), key: "k", now: t0) == .send, "an ordinary choice sends at once")
    let armed = Board.Armed(key: "k", n: 2, at: t0)
    check(Board.armStep(nil, option: last, key: "k", now: t0) == .arm(armed), "a lasting choice's first press arms it")
    check(Board.armStep(armed, option: last, key: "k", now: t0 + 0.3) == .ignore, "a second press inside 0.6 s is the same tap: nothing")
    check(Board.armStep(armed, option: last, key: "k", now: t0 + 2) == .send, "the second press sends it")
    check(Board.armStep(armed, option: last, key: "k", now: t0 + 15) == .arm(Board.Armed(key: "k", n: 2, at: t0 + 15)), "after 15 s it arms again")
    check(Board.armStep(armed, option: last, key: "other", now: t0 + 2) == .arm(Board.Armed(key: "other", n: 2, at: t0 + 2)), "another question: arms again")
    check(Board.armStep(armed, option: .init(n: 4, label: "Z", lasting: true), key: "k", now: t0 + 2) == .arm(Board.Armed(key: "k", n: 4, at: t0 + 2)),
          "another lasting option: arms that one")
    check(Board.isArmed(armed, n: 2, key: "k", now: t0 + 14.9) && !Board.isArmed(armed, n: 2, key: "k", now: t0 + 15)
          && !Board.isArmed(armed, n: 1, key: "k", now: t0 + 1) && !Board.isArmed(armed, n: 2, key: "x", now: t0 + 1), "what shows as armed")
}

section("native chat: replying and reacting (kosmos#7083)")
do {
    let mac = URL(string: "https://studio.kosmosplus.com")!
    let json = #"{"messages":[{"at":"2026-10-24T10:00:00.000Z","text":"Here are pages 1 to 8.","from":"dana","reactions":[{"emoji":"\#u{1F44D}","count":1,"who":["you"],"mine":true}]},{"at":"2026-10-24T10:01:00.000Z","text":"Thanks, the captions next?","from":null,"replyTo":"2026-10-24T10:00:00.000Z","delivery":{"state":"placed"}},{"at":"2026-10-24T10:02:00.000Z","text":"On it","from":"dana","replyTo":"2026-10-20T09:00:00.000Z"},{"at":"2026-10-24T10:03:00.000Z","text":"ok","from":null,"replyTo":"2026-10-24T10:00:30.000Z"}],"olderCount":4}"#
    let rows = Board.parseThread(Data(json.utf8))?.rows ?? []
    check(rows.count == 4, "premise: four rows")
    check(rows[0].reactions == [Board.ChatReaction(emoji: "\u{1F44D}", count: 1, mine: true)] && rows[1].replyTo == "2026-10-24T10:00:00.000Z",
          "a row carries its reaction pills and the `at` of what it answers")
    check(Board.replyHead(to: rows[1].replyTo, in: rows, agentName: "Dana", olderLeft: 4) == .answers(who: "Dana", gist: "Here are pages 1 to 8."),
          "a reply names who and what it answers")
    check(Board.replyHead(to: rows[2].replyTo, in: rows, agentName: "Dana", olderLeft: 4) == .furtherBack,
          "an original older than the oldest row, with older messages left out: further back")
    check(Board.replyHead(to: rows[3].replyTo, in: rows, agentName: "Dana", olderLeft: 4) == .unavailable,
          "an original that should be here but is not: unavailable")
    check(Board.replyHead(to: rows[2].replyTo, in: rows, agentName: "Dana", olderLeft: 0) == .unavailable, "nothing older left out: unavailable, never further back")
    check(Board.replyHead(to: rows[0].replyTo, in: rows, agentName: "Dana", olderLeft: 4) == nil, "a message that answers nothing has no header")
    check(Board.repliesUnderOriginal(rows) == [rows[1].id], "a reply right under what it answers has its header left out; others keep theirs")
    var chained = rows
    var second = Board.ChatRow(id: "second", atRaw: "2026-10-24T10:01:30.000Z", at: nil, text: "and the cover", who: .person)
    second.replyTo = "2026-10-24T10:00:00.000Z"
    chained.insert(second, at: 2)
    check(Board.repliesUnderOriginal(chained) == [rows[1].id, "second"], "a second reply to the same message, right under the first, is left out too (the chain)")
    let filesOnly = Board.ChatRow(id: "f", atRaw: "T", at: nil, text: "deck.pdf", who: .agent,
                                  attachments: [Board.Attachment(id: "0123456789abcdef01234567", name: "deck.pdf", type: "application/pdf", size: 1, kind: "pdf", url: "/api/attachment/0123456789abcdef01234567", preview: nil)])
    check(Board.replyGist(filesOnly) == "deck.pdf" && Board.replyGist(Board.ChatRow(id: "e", atRaw: "T", at: nil, text: "  ", who: .agent)) == "a message"
          && Board.replyGist(Board.ChatRow(id: "w", atRaw: "T", at: nil, text: "\n  two\nlines", who: .agent)) == "two",
          "the gist: the first line with words, else the file's name, else a message (pjReplyWords)")
    check(Board.replyWords(String(repeating: "a", count: 90)) == String(repeating: "a", count: 80) + "\u{2026}" && Board.replyWords("ok") == "ok", "cut to 80 with an ellipsis")
    check(Board.replyWords("e\u{301}\u{301}\u{301}\u{301}x") == "e\u{301}\u{301}x", "at most two marks on a letter")
    check(Board.dropSelfName("Dana: here it is", names: ["Dana", "dana"]) == "here it is" && Board.dropSelfName("**Dana**: hi", names: ["Dana"]) == "hi"
          && Board.dropSelfName("Dana - hi", names: ["Dana"]) == "hi", "the agent's own leading name is dropped (colon, bold, dash)")
    check(Board.dropSelfName("Dana-style copy", names: ["Dana"]) == "Dana-style copy" && Board.dropSelfName("dana: x", names: ["Dana"]) == "dana: x"
          && Board.dropSelfName("Dana:", names: ["Dana"]) == "Dana:" && Board.dropSelfName("Dana:/x", names: ["Dana"]) == "Dana:/x",
          "kept when it is part of a word, another case, the whole message, or a colon before a slash")
    check(Board.replyGist(Board.ChatRow(id: "n", atRaw: "T", at: nil, text: "Dana: pages are in", who: .agent), agentName: "Dana", session: "dana") == "pages are in",
          "a gist drops the agent's own name, which the header says beside it")
    // Parity edges (review 2): code points, not characters; CRLF and the BOM trimmed; inner colon and __ forms; longest first.
    let flags = String(repeating: "a", count: 79) + "\u{1F1FA}\u{1F1F8}" + "bbb"
    check(Board.replyWords(flags) == String(repeating: "a", count: 79) + "\u{1F1FA}" + "\u{2026}", "the cut is by code point (a flag can be split, as the board's Array.from)")
    check(Board.replyWords("\r\n\u{FEFF}  \r\nhello\r\nworld") == "hello", "a CRLF or a byte-order mark line is blank, as JavaScript's trim reads it")
    check(Board.dropSelfName("**Dana:** hi", names: ["Dana"]) == "hi" && Board.dropSelfName("__Dana__: hi", names: ["Dana"]) == "hi",
          "the bold forms with the colon inside or after")
    check(Board.dropSelfName("Dana Claude: hi", names: ["Dana", "Dana Claude"]) == "hi", "the longest name first")
    check(Board.dropSelfName("Dana:\u{663}", names: ["Dana"]) == "\u{663}", "a colon before a non-ASCII digit is still a name's colon (JavaScript's \\d is ASCII)")
    let fromOther = Board.parseThread(Data(#"{"messages":[{"at":"T1","text":"hi","from":"dana"},{"at":"T2","text":"from elsewhere","from":"cleo"},{"at":"T3","text":"Tue or Wed?","from":"dana","kind":"question"},{"at":"T4","text":"me","from":null}]}"#.utf8))?.rows ?? []
    check(fromOther.count == 4 && fromOther[0].answerable(by: "dana") && !fromOther[1].answerable(by: "dana") && !fromOther[2].answerable(by: "dana")
          && !fromOther[3].answerable(by: "dana"),
          "Reply and reactions only on this agent's own messages: not another sender's, not a question, not the person's")
    check(Board.replyRefusedForGood("That message is no longer in this conversation. Press \u{00D7} to send this as a new message.")
          && Board.replyRefusedForGood("This conversation is not kept on this computer, so there is no message to reply to. Send it as a new message.")
          && !Board.replyRefusedForGood("Dana is at its trust prompt") && !Board.replyRefusedForGood(nil),
          "Send as a new message only for the Mac's two refusals that ask for it")
    check(Board.withoutStripInstruction("That message is no longer in this conversation. Press \u{00D7} to send this as a new message.")
          == "That message is no longer in this conversation.", "the board's Press x is dropped where the bubble has its own button")
    // A pending reply right under its original (the newest shown row) draws no header, as the kept row will not.
    var pendingReply = Board.PendingSend(id: "pr", text: "yes", at: Date())
    pendingReply.replyTo = rows.last!.atRaw
    var pendingOther = Board.PendingSend(id: "po", text: "and", at: Date())
    pendingOther.replyTo = "2026-10-24T10:00:00.000Z"
    check(Board.pendingRepliesUnderOriginal([pendingReply], after: rows) == ["pr"] && Board.pendingRepliesUnderOriginal([pendingOther], after: rows).isEmpty,
          "a pending reply right under its original is left out; one answering something further up is not")
    // The chain through pending bubbles: a second pending reply to the same original follows the first's left-out header.
    var pendingSecond = Board.PendingSend(id: "ps", text: "also", at: Date())
    pendingSecond.replyTo = rows.last!.atRaw
    check(Board.pendingRepliesUnderOriginal([pendingReply, pendingSecond], after: rows) == ["pr", "ps"],
          "two pending replies to the newest message: both left out (the chain)")
    // Rows ending in a reply whose header was left out: a pending reply to the same original continues the chain.
    var ended = Array(rows.prefix(2))
    var tail = Board.PendingSend(id: "pt", text: "one more", at: Date())
    tail.replyTo = "2026-10-24T10:00:00.000Z"
    check(Board.repliesUnderOriginal(ended).contains(ended[1].id) && Board.pendingRepliesUnderOriginal([tail], after: ended) == ["pt"],
          "a pending reply under a left-out reply to the same message is left out too")
    ended.removeLast()

    let reply = Board.sendRequest(mac: mac, session: "dana", text: "yes", replyTo: "2026-10-24T10:00:00.000Z")
    let replyBody = reply?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(replyBody?["reply_to"] as? String == "2026-10-24T10:00:00.000Z", "a reply sends reply_to, the message's `at` (the board's form)")
    let plainBody = Board.sendRequest(mac: mac, session: "dana", text: "yes", replyTo: "")?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(plainBody?["reply_to"] == nil, "no reply: no reply_to key")

    let react = Board.reactRequest(mac: mac, session: "dana", at: "2026-10-24T10:00:00.000Z", emoji: "\u{1F525}")
    let reactBody = react?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(react?.httpMethod == "POST" && react?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/dana/thread/react"
          && reactBody?["at"] as? String == "2026-10-24T10:00:00.000Z" && reactBody?["emoji"] as? String == "\u{1F525}",
          "a reaction: POST the agent's thread/react with the message's `at` and the emoji")
    check(Board.reactRequest(mac: mac, session: "../x", at: "T", emoji: "x") == nil && Board.reactRequest(mac: mac, session: "dana", at: "", emoji: "x") == nil,
          "no agent name the app accepts, or no `at`: no request")
    check(Board.reactResult(status: 200, body: Data(#"{"ok":true,"op":"add","emoji":"x","at":"T1","reactions":[{"emoji":"x","count":1,"who":["you"],"mine":true}]}"#.utf8))
          == .reacted(at: "T1", pills: [Board.ChatReaction(emoji: "x", count: 1, mine: true)]), "added: the message's fresh pills")
    check(Board.reactResult(status: 400, body: Data(#"{"ok":false,"because":"there is no message from this agent at that time to react to"}"#.utf8))
          == .refused("There is no message from this agent at that time to react to."), "refused: the Mac's reason, as a sentence")
    check(Board.reactResult(status: 404, body: Data(#"{"error":"no agent by that name"}"#.utf8)) == .refused("No agent by that name.")
          && Board.reactResult(status: 0, body: nil) == .refused("We could not react to that just now."), "the route's error, or no answer")
    let after = Board.withReactions(rows, at: "2026-10-24T10:00:00.000Z", pills: [])
    check(after[0].reactions.isEmpty && after[1] == rows[1], "a react answer repaints only the agent's row it names")
    check(Board.withReactions(rows, at: "2026-10-24T10:01:00.000Z", pills: [Board.ChatReaction(emoji: "x", count: 1, mine: true)])[1].reactions.isEmpty,
          "never a row of the person's (the Mac reacts only on the agent's)")

    // kosmos#7614: deleting the person's own message (Mona Lisa's route, contract on the card).
    let del = Board.deleteRequest(mac: mac, session: "dana", at: "2026-10-24T10:01:00.000Z")
    let delBody = del?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(del?.httpMethod == "POST" && del?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/dana/thread/delete"
          && delBody?["at"] as? String == "2026-10-24T10:01:00.000Z" && delBody?.count == 1,
          "a delete: POST the agent's thread/delete with only the message's `at`")
    check(Board.deleteRequest(mac: mac, session: "../x", at: "T") == nil && Board.deleteRequest(mac: mac, session: "dana", at: "") == nil,
          "no agent name the app accepts, or no `at`: no request")
    check(Board.deleteResult(status: 200, body: Data(#"{"deleted":true,"told":["dana"],"at":"T1"}"#.utf8)) == .deleted(told: ["dana"])
          && Board.deleteResult(status: 200, body: Data(#"{"deleted":true,"told":[]}"#.utf8)) == .deleted(told: []),
          "deleted: who was told, or nobody")
    check(Board.deleteResult(status: 200, body: Data(#"{"deleted":false}"#.utf8)) == .refused("We could not delete that just now."),
          "CONTROL: a 200 that does not say deleted is not a delete")
    check(Board.deleteResult(status: 403, body: Data(#"{"error":"that is not your message"}"#.utf8)) == .refused("That is not your message.")
          && Board.deleteResult(status: 409, body: Data(#"{"error":"that message is in an earlier part of the conversation"}"#.utf8))
             == .refused("That message is in an earlier part of the conversation.")
          && Board.deleteResult(status: 0, body: nil) == .refused("We could not delete that just now.")
          && Board.deleteResult(status: 404, body: Data("{}".utf8)) == .refused("We could not delete that just now."),
          "refused: the route's own words as a sentence (403 not yours, 409 earlier part), or the fallback with no answer")
    check(Board.deletedNote(told: [], names: [:]) == nil, "nobody had read it: nothing to say")
    check(Board.deletedNote(told: ["dana"], names: ["dana": "Dana"]) == "Deleted. Dana had already read it, so Kosmos told them you withdrew it."
          && Board.deletedNote(told: ["a", "b", "c"], names: ["a": "Ann", "b": "Bo"]) == "Deleted. Ann, Bo and c had already read it, so Kosmos told them you withdrew it.",
          "an agent had read it: named by the shown name (the session where none is known)")
    check(Board.canDelete(rows[1]) && !Board.canDelete(rows[0]), "only the person's own message offers Delete, never the agent's")
    // Mona Lisa's routes (PR #7637): a 404 that says gone is "already deleted"; any other 404 is a refusal like the rest.
    check(Board.deleteResult(status: 404, body: Data(#"{"error":"there is no message of yours at that time here","gone":true}"#.utf8)) == .gone,
          "a 404 with gone: true reads as already deleted")
    check(Board.deleteResult(status: 404, body: Data(#"{"error":"we could not find that conversation"}"#.utf8)) == .refused("We could not find that conversation.")
          && Board.deleteResult(status: 404, body: Data(#"{"error":"x","gone":false}"#.utf8)) == .refused("X.")
          && Board.deleteResult(status: 409, body: Data(#"{"error":"x","gone":true}"#.utf8)) == .refused("X."),
          "CONTROL: a 404 without the flag, a false flag, or the flag on another status, is a refusal")
    check(Board.deleteResult(status: 409, body: Data(#"{"error":"that message is being sent again right now, so wait a moment and try deleting it again"}"#.utf8))
          == .refused("That message is being sent again right now, so wait a moment and try deleting it again."),
          "a 409 (Try again sending it now) says the route's own sentence")
    // A row from an earlier part of the conversation (`earlierPart`, kept as it was) offers no Delete, as on the board.
    let partThread = Board.parseThread(Data(#"{"messages":[{"at":"2026-10-24T09:00:00.000Z","text":"old one","earlierPart":true},{"at":"2026-10-24T09:01:00.000Z","text":"new one"}]}"#.utf8))
    let partRows = partThread?.rows ?? []
    check(partRows.count == 2 && partRows[0].earlierPart && !partRows[1].earlierPart, "earlierPart is read from the row")
    check(!Board.canDelete(partRows[0]) && Board.canDelete(partRows[1]), "an earlier-part row offers no Delete; CONTROL: the newer one does")
    // Review: an earlier page (the older route) marks its rows the same way, read by the same parser.
    if case .page(let olderRows, _, _) = Board.readOlder(status: 200, data: Data(#"{"olderCount":0,"messages":[{"at":"2026-10-24T08:00:00.000Z","text":"older one","earlierPart":true}]}"#.utf8), before: 1) {
        check(olderRows.count == 1 && olderRows[0].earlierPart && !Board.canDelete(olderRows[0]), "an earlier page's earlier-part row offers no Delete")
    } else { check(false, "an earlier page's earlier-part row offers no Delete (the page did not read)") }
    let gone = Board.withoutMessage(rows, at: "2026-10-24T10:01:00.000Z")
    check(gone.count == rows.count - 1 && gone.contains(rows[0]), "the deleted row goes, the agent's stays")
    check(Board.withoutMessage(rows, at: "2026-10-24T10:00:00.000Z").count == rows.count,
          "CONTROL: an agent's message at the given time is never taken out")
    check(!Board.deleteConfirmBody.contains("\u{2014}") && Board.deleteConfirmYes == "Delete" && Board.deleteConfirmNo == "Keep it",
          "the confirm uses the board's words, and no em dash")
}

section("native chat: a message's files (kosmos#7016 part 2)")
do {
    func row(_ json: String) -> Board.ChatRow? { Board.parseThread(Data(("{\"messages\":[" + json + "]}").utf8))?.rows.first }
    let r = row(#"{"at":"2026-10-22T16:10:00Z","text":"a.pdf, b.docx","from":"cleo","attachments":[{"id":"aaaaaaaaaaaaaaaaaaaaaaaa","name":" a.pdf ","type":"application/pdf","size":2516582,"kind":"pdf","url":"/api/attachment/aaaaaaaaaaaaaaaaaaaaaaaa","preview":"/api/attachment/aaaaaaaaaaaaaaaaaaaaaaaa/preview"},{"id":"bbbbbbbbbbbbbbbbbbbbbbbb","name":"b.docx","type":"application/vnd.openxmlformats-officedocument.wordprocessingml.document","size":48211,"kind":"weird","url":"/api/attachment/bbbbbbbbbbbbbbbbbbbbbbbb","preview":null},{"id":"cc","name":"evil","url":"https://elsewhere.example/x"}],"attachment":{"id":"cccccccccccccccccccccccc","url":"/api/attachment/cccccccccccccccccccccccc"}}"#)!
    check(r.attachments.map(\.id) == ["aaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbb"], "attachments in order, a file at another address dropped, attachment ignored when attachments has any")
    check(r.attachments[0].name == "a.pdf" && r.attachments[1].kind == "other" && r.wayThrough == .attachment, "names trimmed, an unknown kind is other")
    check(row(#"{"text":"x","from":"cleo","attachment":{"id":"cccccccccccccccccccccccc","name":"z.png","kind":"image","url":"/api/attachment/cccccccccccccccccccccccc"}}"#)!.attachments.map(\.id) == ["cccccccccccccccccccccccc"],
          "a lone attachment when there is no list")
    check(row(#"{"text":"x","from":"cleo","attachment":{"id":"q","url":"/api/attachment/dddddddddddddddddddddddd","name":""}}"#)!.attachments[0].name == "a file", "no name: a file")
    check(Board.isBoardPath("/api/attachment/aaaaaaaaaaaaaaaaaaaaaaaa") && !Board.isBoardPath("/api/../secret") && !Board.isBoardPath("//evil.example/api/x")
          && !Board.isBoardPath("/apix") && !Board.isBoardPath("https://h/api/x") && !Board.isBoardPath("/api/a\\b"), "only the board's own routes")
    let lead = row(#"{"text":"x","from":"c","attachment":{"url":"/api/attachment/dddddddddddddddddddddddd","preview":"https://elsewhere.example/p.png","kind":"image"}}"#)!.attachments[0]
    check(lead.preview == nil && !Board.hasThumbnail(lead), "a preview at another address is no preview")
    check(Board.hasThumbnail(r.attachments[0]) && !Board.hasThumbnail(r.attachments[1]), "a picture only for an image or PDF with a preview")
    // kosmos#10095: the wait after the phone gave up on a picture.
    let gave = Date(timeIntervalSince1970: 1_000_000)
    check(!Board.thumbnailWaitOver(gaveUp: gave, now: gave.addingTimeInterval(119), after: 120)
          && Board.thumbnailWaitOver(gaveUp: gave, now: gave.addingTimeInterval(120), after: 120)
          && !Board.thumbnailWaitOver(gaveUp: gave, now: gave, after: 120),
          "a picture given up on is asked again only once the wait is over")
    check(Board.thumbnailWaitOver(gaveUp: gave, now: gave.addingTimeInterval(-1), after: 120), "a clock set back before it gave up ends the wait")
    func img(_ size: Int?) -> Board.Attachment {
        Board.Attachment(id: "x", name: "p.jpg", type: "image/jpeg", size: size, kind: "image", url: "/api/attachment/x", preview: "/api/attachment/x/preview")
    }
    check(Board.hasThumbnail(img(12 * 1024 * 1024)) && !Board.hasThumbnail(img(12 * 1024 * 1024 + 1)) && !Board.hasThumbnail(img(nil)),
          "an image's picture is the whole image, so one over 12 MB (or of unknown size) draws the symbol")
    // kosmos#10095: a 4.1 MB phone screenshot drew the symbol at the old 3 MB limit; it draws its picture now.
    check(Board.hasThumbnail(img(4_300_000)), "a 4.1 MB phone screenshot draws its picture")
    // kosmos#11478 (Josh 12-23): a GIF draws inline on its card, decided by its own bytes; every other file keeps its card.
    let gifBytes = Data("GIF89a".utf8) + Data([0, 1, 0, 1])
    let pngBytes = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0])
    func gifFile(kind: String = "image", size: Int? = 426_000, preview: String? = "/api/attachment/x/preview", gone: String? = nil) -> Board.Attachment {
        var a = Board.Attachment(id: "x", name: "giphy-yes.gif", type: "image/gif", size: size, kind: kind, url: "/api/attachment/x", preview: preview)
        a.gone = gone
        return a
    }
    let shape = Board.gifShape(gifBytes)
    check(shape == Board.GIFShape(width: 256, height: 256) && Board.drawsGIFInline(gifFile(), shape: shape), "a GIF whose shape is known draws inline")
    check(Board.gifShape(pngBytes) == nil && !Board.drawsGIFInline(gifFile(), shape: Board.gifShape(pngBytes)),
          "CONTROL: a PNG's bytes under a .gif name have no GIF shape and keep the card")
    check(!Board.drawsGIFInline(img(4_300_000), shape: nil), "CONTROL: a photo has no GIF shape (gifShapes holds GIFs only), so it keeps its 64 pt picture")
    check(!Board.drawsGIFInline(gifFile(gone: "removed"), shape: shape), "a GIF the computer no longer holds is not drawn")
    check(!Board.drawsGIFInline(gifFile(kind: "other"), shape: shape), "only an image attachment")
    check(!Board.drawsGIFInline(gifFile(size: 12 * 1024 * 1024 + 1), shape: shape), "a GIF too large for a picture keeps the symbol")
    // The phone keeps a GIF whole as the card's picture (BoardClient.loadThumbnail), else the 192 px still it always kept.
    check(Board.keepsWholeGIF(gifFile(), data: gifBytes), "a GIF is kept whole, so its card can play it")
    check(!Board.keepsWholeGIF(gifFile(), data: pngBytes) && !Board.keepsWholeGIF(img(4_300_000), data: pngBytes),
          "CONTROL: a PNG, under a .gif name or a photo's own, is shrunk to the still as before")
    let bigGIF = gifBytes + Data(count: Board.gifInlineMaxBytes)
    check(!Board.keepsWholeGIF(gifFile(), data: bigGIF), "a GIF over 5 MB (more than the computer fetches) is shrunk to the still")
    check(Board.keepsWholeGIF(gifFile(), data: gifBytes + Data(count: Board.gifInlineMaxBytes - gifBytes.count)),
          "a GIF of exactly 5 MB is kept whole")
    // One card's decoded frames stay within the budget.
    let small = Board.gifDecodePlan(frames: 40, width: 480, height: 270)
    check(small.side == 480 && small.frames == 40, "a typical GIF decodes at its own size, every frame")
    let wide = Board.gifDecodePlan(frames: 10, width: 1920, height: 1080)
    check(wide.side == 720 && wide.frames == 10, "a large GIF decodes at 720 px")
    let heavy = Board.gifDecodePlan(frames: 100, width: 480, height: 480)
    let heavyBytes = Double(heavy.side * heavy.side * 4) * Double(heavy.frames)
    check(heavy.side < 480 && heavy.side >= 160 && heavy.frames == 100 && heavyBytes <= Double(Board.gifFrameBudgetBytes),
          "many frames: decoded smaller, all of them, within the budget")
    let huge = Board.gifDecodePlan(frames: 5000, width: 480, height: 480)
    check(huge.side == 160 && huge.frames < 5000 && Double(160 * 160 * 4) * Double(huge.frames) <= Double(Board.gifFrameBudgetBytes),
          "past what 160 px allows: fewer frames, still within the budget")
    check(Board.gifDecodePlan(frames: 0, width: 10, height: 10).frames == 0 && Board.gifDecodePlan(frames: 3, width: 0, height: 10).frames == 0,
          "no frames or no size: nothing to decode")
    check(Board.gifFrameSeconds(Double(Float(0.02))) == 0.02 && Board.gifFrameSeconds(Double(Float(0.07))) == 0.07,
          "a 32-bit float delay (as ImageIO gives it) is read back as its whole hundredths, so 20 ms stays 20 ms")
    check(!Board.drawsGIFInline(gifFile(), shape: nil), "CONTROL: a GIF whose file is not here yet keeps the card")
    let s48 = Board.GIFShape(width: 48, height: 32)
    check(Board.gifFramesTask(id: "a", shape: s48, hasFile: false, still: false) != Board.gifFramesTask(id: "a", shape: s48, hasFile: true, still: false),
          "a card whose GIF file comes back asks for its frames again")
    check(Board.gifFramesKey(id: "a", shape: s48, still: false) != Board.gifFramesKey(id: "a", shape: s48, still: true)
          && Board.gifFramesTask(id: "a", shape: nil, hasFile: true, still: false) == nil,
          "Reduce Motion's one frame is kept apart; no shape, no frames asked")
    check(Board.gifFrameSeconds(0) == 0.1 && Board.gifFrameSeconds(0.01) == 0.1 && Board.gifFrameSeconds(nil) == 0.1
          && Board.gifFrameSeconds(0.02) == 0.02 && Board.gifFrameSeconds(0.5) == 0.5 && Board.gifFrameSeconds(.nan) == 0.1,
          "a frame under 20 ms plays at 100 ms, as browsers play it; longer ones keep their time")
    let tl = Board.gifTimeline([0.1, 0.3, 0.1])
    check(tl.slots == [0, 1, 1, 1, 2] && abs(tl.duration - 0.5) < 0.0001, "each frame held for its own time at one even pace")
    let even = Board.gifTimeline([0.1, 0.1])
    check(even.slots == [0, 1] && abs(even.duration - 0.2) < 0.0001, "even frames are listed once each")
    let long = Board.gifTimeline([0.01, 10.0], maxSlots: 600)
    check(long.slots.count == 600 && long.slots.filter { $0 == 0 }.count == 1 && abs(long.duration - 10.01) < 0.0001,
          "past the slot cap the counts scale down in proportion: the long hold stays long, every frame kept, the total time kept")
    let hold = Board.gifTimeline(Array(repeating: 0.07, count: 60) + [3.0])
    check(hold.slots.filter { $0 == 60 }.count >= 290 && hold.slots.count <= 2000, "a 3 s end hold after many 70 ms frames stays about 3 s")
    check(Board.gifShape(Data("GIF89a".utf8) + Data([0xE0, 0x01, 0x0E, 0x01])) == Board.GIFShape(width: 480, height: 270),
          "a GIF's canvas is read from its header, little-endian")
    check(Board.gifShape(pngBytes) == nil && Board.gifShape(Data("GIF89a".utf8) + Data([0, 0, 1, 0])) == nil && Board.gifShape(Data("GIF8".utf8)) == nil,
          "CONTROL: not a GIF, an empty canvas, or a cut header has no shape")
    let vast = Data("GIF89a".utf8) + Data([0xFF, 0xFF, 0xFF, 0xFF])
    check(!Board.keepsWholeGIF(gifFile(), data: vast), "a GIF on a canvas past 4096 x 4096 is not kept whole")
    check(Board.gifTimeline([]).slots.isEmpty, "no frames, no timeline")
    check(!Board.savedName(String(repeating: "A", count: 190) + ".html..z").hasSuffix("."), "a cut name never ends in a dot")
    let cjk = Board.savedName(String(repeating: "報", count: 100) + ".pdf")
    check(cjk.utf8.count <= 200 && cjk.hasSuffix(".pdf") && cjk.hasPrefix("報報"), "a long name in Japanese fits iOS's 255 bytes and keeps its extension")
    check(Board.savedName("short.pdf") == "short.pdf" && Board.savedName(String(repeating: "x", count: 300)).utf8.count == 200, "short names unchanged; long ones cut to 200 bytes")
    check(Board.attachmentMeta(r.attachments[0]) == "PDF \u{00B7} 2.4 MB" && Board.attachmentMeta(r.attachments[1]) == "Word document \u{00B7} 47 KB",
          "the kind word and size, as the board writes them")
    // kosmos#9016: a file the Mac marks incomplete says so under its name; a false or missing field does not.
    do {
        func one(_ extra: String) -> Board.Attachment? {
            let body = #"{"attachments":[{"url":"/api/attachment/0123456789abcdef01234567","name":"deck.xlsx","type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","size":65536"# + extra + "}]}"
            guard let o = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any] else { return nil }
            return Board.parseAttachments(o).first
        }
        check(one(#","incomplete":true"#)?.incomplete == true, "kosmos#9016: incomplete: true is read")
        check(Board.attachmentMeta(one(#","incomplete":true"#)!).hasSuffix(" \u{00B7} incomplete upload, please send again"),
              "kosmos#9016: and the card says it after the kind and size")
        check(one("")?.incomplete == false && !Board.attachmentMeta(one("")!).contains("incomplete"), "kosmos#9016: no field: not incomplete")
        check(one(#","incomplete":"yes""#)?.incomplete == false, "kosmos#9016: only a real true counts")
        check(one(#","incomplete":1"#)?.incomplete == false, "kosmos#9016: a number 1 is not true (the board checks === true)")
        // kosmos#11014: a file the Mac no longer holds (kosmos#10780's gone) is read, and the card says it in the board's words.
        check(one(#","gone":"backup""#)?.gone == "backup" && Board.attachmentMeta(one(#","gone":"backup""#)!).hasSuffix(" \u{00B7} This file was not in the backup"),
              "kosmos#11014: gone backup is read and said")
        check(one(#","gone":"removed""#)?.gone == "removed" && Board.attachmentMeta(one(#","gone":"removed""#)!).hasSuffix(" \u{00B7} This file is no longer here"),
              "kosmos#11014: gone removed is read and said")
        check(one("")?.gone == nil && Board.goneWords(one("")!) == nil && !Board.attachmentMeta(one("")!).contains("This file"),
              "kosmos#11014: control, no field: the file is there")
        check(one(#","gone":"elsewhere""#)?.gone == nil && one(#","gone":true"#)?.gone == nil, "kosmos#11014: only the two words the Mac writes count")
        check(!Board.attachmentMeta(one(#","incomplete":true,"gone":"backup""#)!).contains("send again")
              && Board.attachmentMeta(one(#","incomplete":true,"gone":"backup""#)!).hasSuffix("This file was not in the backup"),
              "kosmos#11014: a file both cut short and gone says only that it is gone, as the board's card does")
    }
    let fw = { (t: String, n: String, k: String) in Board.fileWord(type: t, name: n, kind: k) }
    check(fw("", "x.XLSX", "other") == "Excel spreadsheet" && fw("application/vnd.ms-powerpoint", "x", "other") == "PowerPoint"
          && fw("image/png", "x", "other") == "Image" && fw("", "data.csv", "other") == "CSV" && fw("text/markdown", "x", "text") == "Text"
          && fw("", "archive.zip", "other") == "ZIP file" && fw("", "noext", "other") == "File", "pjFileWord's words")
    check(Board.sizeText(512) == "512 bytes" && Board.sizeText(1536) == "2 KB" && Board.sizeText(nil) == "" && Board.sizeText(-1) == "", "pjSize")
    check(Board.wordsShown("a.pdf, b.docx", files: r.attachments) == "" && Board.wordsShown("Here it is", files: r.attachments) == "Here it is",
          "a post whose words are only the file names draws no words")
    let web = { (n: String, t: String) in Board.isWebDocument(name: n, type: t) }
    check(web("report.html", "text/plain") && web("report.HTM", "application/octet-stream") && web("pic.svg", "image/png")
          && web("page", "text/html") && web("feed", "application/xhtml+xml") && web("a.webarchive", "") && web("data.xml", "")
          && web("saved.mht", "") && web("saved.mhtml", "application/octet-stream")
          && web("page.html.", "application/octet-stream") && web("pic.svg. ", "") && web("x.webarchive..", "")
          && web("page.html\u{0}", "application/octet-stream") && web("page.html\u{0}\u{0}", "") && web("page.ht\u{200B}ml", ""),
          "a page or markup document, by its name or its type, whatever type the sender gave")
    check(!web("plan.pdf", "application/pdf") && !web("notes.txt", "text/plain") && !web("photo.png", "image/png") && !web("deck.pptx", "")
          && !web("noext", "application/octet-stream"), "CONTROL: ordinary files are not")
    // kosmos#8953: how a page or markup file is shown on the phone (WebFileView), never on the board.
    let kind = { (n: String, t: String) in Board.webFileKind(name: n, type: t) }
    check(kind("report.html", "") == .page && kind("a.HTM", "text/plain") == .page && kind("x.xhtml", "") == .page && kind("x.shtml", "") == .page
          && kind("page", "text/html") == .page, "a page is drawn as a page, by its name or, with none, its type")
    check(kind("pic.svg", "image/png") == .svg && kind("a.webarchive", "") == .archive && kind("data.xml", "text/html") == .text
          && kind("saved.mht", "") == .unreadable && kind("saved.mhtml", "") == .unreadable && kind("pic.svgz", "") == .unreadable,
          "an SVG and a web archive are drawn; XML is text; MHTML and a compressed SVG have no reader here")
    check(kind("page.html.", "") == .page && kind("page.html\u{0}", "") == .page, "judged on the saved name, as isWebDocument is")
    check(kind("old.xht", "") == .page && kind("feed.rss", "") == .text, "an extension known as a page by its type (.xht) is drawn; other markup is text")
    // kosmos#8953: what the locked web view draws. A page as it is; an SVG only as a picture (base64 inside an <img>, so no
    // markup of the file is ever parsed as a document); a web archive's own page; nothing for text or an unreadable kind.
    let pageBytes = Data("<h1>Hi</h1><a href=\"http://x/\">x</a>".utf8)
    let strip = { (h: String) in String(decoding: Board.withoutLinks(Data(h.utf8)), as: UTF8.self) }
    check(strip("<a href=x>go</a><AREA href=y><Form action=z><input></form><link rel=preconnect href=w><a\nhref=v>v</a>")
          == "<x-a href=x>go</x-a><x-AREA href=y><x-Form action=z><input></x-form><x-link rel=preconnect href=w><x-a\nhref=v>v</x-a>",
          "links, image map areas, forms and <link> are renamed, in any case and with any white space, closing tags too")
    check(strip("<abbr>A</abbr><aside>B</aside><label>C</label><linkage>D</linkage><formula>E</formula> 1 <a> 2")
          == "<abbr>A</abbr><aside>B</aside><label>C</label><linkage>D</linkage><formula>E</formula> 1 <x-a> 2",
          "CONTROL: tags that only start with those names are left alone")
    check(strip("<a") == "<x-a" && strip("<") == "<" && strip("") == "" && strip("a < b") == "a < b", "a page cut short ends cleanly")
    check(strip("<iframe srcdoc=x></iframe><FRAME src=y><object data=z></object><embed src=w><math href=v><mi>m</mi></math>")
          == "<x-iframe srcdoc=x></x-iframe><x-FRAME src=y><x-object data=z></x-object><x-embed src=w><x-math href=v><mi>m</mi></x-math>",
          "frames, objects, embeds and MathML are renamed too: a frame's own document could hold a link, and MathML's href is one")
    check(strip("<frameset><mathematics><objective>") == "<frameset><mathematics><objective>", "CONTROL: longer names that start the same are left alone")
    check(Board.fileName("x.dat", type: "text/html; charset=utf-8") == "x.dat.html" && Board.isWebDocument(name: "x.dat", type: "TEXT/HTML ; charset=utf-8"),
          "kosmos#8966: a type with parameters is judged as its bare type, so a page sent as one opens in WebFileView")
    check(Board.bareType(" Text/HTML; charset=utf-8") == "text/html" && Board.bareType("application/pdf") == "application/pdf" && Board.bareType("") == "",
          "bareType drops the parameters and the case")
    check(Board.bareType("a;b;c") == "a", "bareType takes what is before the FIRST ';'")
    check(!Board.isWebDocument(name: "x.dat", type: "text/plain; x=text/html"), "CONTROL: a page type after the ';' is a parameter, not the type")
    check(Board.isWebDocument(name: "x.dat", type: ";text/html") && Board.bareType(" ; ;;text/html") == "text/html"
          && !Board.fileAnswerAccepted(webDocument: false, contentType: ";text/html", disposition: "")
          && !Board.fileAnswerAccepted(webDocument: false, contentType: ";;;text/html", disposition: ""),
          "a malformed type starting with ';' (any number) reads as what follows: a page to the viewer, and a refused answer to the fetch")
    check(Board.savedName("report", type: "application/pdf; charset=binary") == "report.pdf"
          && Board.fileWord(type: "application/pdf; x=y", name: "report", kind: "file") == "PDF"
          && Board.isPreviewableImage(type: "image/jpeg; q=1", name: "x.bin"),
          "kosmos#8966: savedName, fileWord and isPreviewableImage read a type with parameters as its bare type too")
    check(Board.isDeliberateCancel(domain: NSURLErrorDomain, code: NSURLErrorCancelled) && Board.isDeliberateCancel(domain: "WebKitErrorDomain", code: 102),
          "kosmos#8966: a cancelled navigation and WebKit's frame-load-interrupted are not a failed page")
    check(!Board.isDeliberateCancel(domain: NSURLErrorDomain, code: NSURLErrorCannotDecodeContentData)
          && !Board.isDeliberateCancel(domain: "WebKitErrorDomain", code: 101) && !Board.isDeliberateCancel(domain: "WebKitErrorDomain", code: NSURLErrorCancelled)
          && !Board.isDeliberateCancel(domain: NSURLErrorDomain, code: 102),
          "CONTROL: any other error, or a matching code in the other domain, is a failed page")
    do {
        // kosmos#8966: the locked web view's state, stepped as WebKit reports to it.
        var w = Board.WebPageState()
        let decode = NSURLErrorCannotDecodeContentData
        check(!w.allows(mainFrame: false) && w.allows(mainFrame: true) && !w.allows(mainFrame: true),
              "a frame before the page is refused; the page's own load is allowed once; a refresh after it is refused")
        check(w.errorShowsCard(domain: NSURLErrorDomain, code: decode) && !w.errorShowsCard(domain: NSURLErrorDomain, code: NSURLErrorCancelled),
              "before the page draws, a real error shows the card and a refused navigation does not")
        check(w.processEnded() == .showCard, "a page process that ends before the page ever drew shows the card")
        var d = Board.WebPageState(); _ = d.allows(mainFrame: true); d.finished()
        check(!d.errorShowsCard(domain: NSURLErrorDomain, code: decode), "once the page has drawn, no error shows the card")
        check(d.processEnded() == .drawAgain && d.allows(mainFrame: true) && !d.allows(mainFrame: true),
              "a page process that ends after the page drew draws it again: the reload is let through, once")
        check(d.errorShowsCard(domain: NSURLErrorDomain, code: decode), "a real error while drawing again shows the card")
        check(d.processEnded() == .showCard, "a process that ends again before the redraw finished shows the card")
        var l = Board.WebPageState(); var ends: [Board.WebPageState.ProcessEnd] = []
        for _ in 0...Board.WebPageState.maxRedraws { _ = l.allows(mainFrame: true); l.finished(); ends.append(l.processEnded()) }
        check(ends == Array(repeating: .drawAgain, count: Board.WebPageState.maxRedraws) + [.showCard],
              "a page drawn again each time its process ends, up to maxRedraws, then the card: no loop")
    }
    check(Board.inertPage(pageBytes, kind: .page) == Board.withoutLinks(pageBytes), "a page is drawn with its links taken out")
    // A UTF-16 page (its byte order mark wins over the UTF-8 the web view is told) is converted, so its links are found too.
    var utf16 = Data([0xFF, 0xFE]); utf16.append("<a href=x>go</a>".data(using: .utf16LittleEndian)!)
    check(Board.inertPage(utf16, kind: .page) == Data("<x-a href=x>go</x-a>".utf8), "a UTF-16 page is converted, then its links taken out")
    check(Board.inertPage(Data([0x3C, 0x00, 0x61, 0x00, 0x20, 0x00]), kind: .page) == nil, "a page with zero bytes and no byte order mark is not drawn")
    check(Board.inertPage(Data(repeating: 0x41, count: Board.webFileMaxBytes + 1), kind: .page) == nil
          && Board.inertPage(Data(repeating: 0x41, count: Board.webFileMaxBytes), kind: .page) != nil, "a file over the size cap is not drawn; one at it is")
    // A page or markup file whose name does not say so is saved under its type's extension, so it opens in WebFileView.
    check(Board.fileName("x.dat", type: "text/html") == "x.dat.html" && Board.fileName("chart", type: "image/svg+xml") == "chart.svg"
          && Board.fileName("feed.bin", type: "application/xml") == "feed.bin.xml", "a page under a plain name takes its type's extension")
    check(Board.fileName("page.html", type: "text/plain") == "page.html" && Board.fileName("plan.pdf", type: "application/pdf") == "plan.pdf"
          && Board.fileName("notes", type: "") == "notes", "CONTROL: a page named as one, and any other file, keeps savedName's name")
    check(Board.isWebDocument(name: Board.fileName("x.dat", type: "text/html"), type: ""), "and the saved name alone routes it to WebFileView")
    var xml16 = Data([0xFF, 0xFE]); xml16.append("<a>z</a>".data(using: .utf16LittleEndian)!)
    check(Board.shownText(xml16, limit: 9)?.text == "<a>" && Board.shownText(xml16, limit: 9)?.cut == true,
          "UTF-16 text cut at an odd byte is cut to whole characters and converted, and says it was cut")
    check(Board.shownText(Data("bplist00".utf8) + Data([0, 1, 2]), limit: 100) == nil, "a binary property list is not shown as text")
    var emoji16 = Data([0xFF, 0xFE]); emoji16.append("ab\u{1F600}cd".data(using: .utf16LittleEndian)!)
    check(Board.shownText(emoji16, limit: 8)?.text == "ab", "a cut inside an emoji (between its two halves) drops the first half, and the rest shows")
    var emoji16be = Data([0xFE, 0xFF]); emoji16be.append("ab\u{1F600}cd".data(using: .utf16BigEndian)!)
    check(Board.shownText(emoji16be, limit: 8)?.text == "ab" && Board.shownText(emoji16be, limit: 10)?.text == "ab\u{1F600}",
          "the same in big-endian; CONTROL: a cut after the whole emoji keeps it")
    check(Board.shownText(Data("<r>ok</r>".utf8), limit: 100).map { $0.text == "<r>ok</r>" && !$0.cut } == true
          && Board.shownText(Data("<r>ok</r>".utf8), limit: 3).map { $0.text == "<r>" && $0.cut } == true, "CONTROL: plain text, whole and cut")
    let svgBytes = Data("<svg xmlns=\"http://www.w3.org/2000/svg\"><a href=\"http://x/\"><rect width=\"1\" height=\"1\"/></a></svg>".utf8)
    let drawnSvg = Board.inertPage(svgBytes, kind: .svg).map { String(decoding: $0, as: UTF8.self) } ?? ""
    check(drawnSvg.contains("<img alt=\"\" src=\"data:image/svg+xml;base64," + svgBytes.base64EncodedString() + "\">") && !drawnSvg.contains("<svg"),
          "an SVG is drawn only as a picture of itself")
    let archive = try! PropertyListSerialization.data(fromPropertyList: ["WebMainResource": ["WebResourceData": pageBytes, "WebResourceMIMEType": "text/html"]],
                                                      format: .binary, options: 0)
    check(Board.inertPage(archive, kind: .archive) == Board.withoutLinks(pageBytes), "a web archive is drawn as its own page, links taken out")
    let latin = try! PropertyListSerialization.data(fromPropertyList: ["WebMainResource": ["WebResourceData": Data([0x63, 0x61, 0x66, 0xE9]),
                                                    "WebResourceTextEncodingName": "ISO-8859-1"]], format: .binary, options: 0)
    check(Board.inertPage(latin, kind: .archive) == Data("caf\u{E9}".utf8), "an archive saved in another encoding is drawn as UTF-8")
    check(Board.inertPage(Data("not a plist".utf8), kind: .archive) == nil && Board.inertPage(pageBytes, kind: .text) == nil
          && Board.inertPage(pageBytes, kind: .unreadable) == nil, "nothing is drawn for a broken archive, text or an unreadable kind")
    // kosmos#8953: a page is taken only when the Mac served it as a download, which a sign-in page never is.
    let took = { (w: Bool, t: String, d: String) in Board.fileAnswerAccepted(webDocument: w, contentType: t, disposition: d) }
    check(took(true, "text/html", "attachment; filename*=UTF-8''Launch%20page.html") && took(true, "application/octet-stream", "Attachment; filename=\"a.svg\""),
          "a page or markup file served as a download is taken, whatever its type")
    check(!took(true, "text/html; charset=utf-8", "") && !took(true, "text/html", "inline") && !took(true, "image/svg+xml", "inline; filename=a.svg"),
          "a page answer that is not a download (a sign-in page) is refused")
    check(took(false, "application/pdf", "attachment") && took(false, "application/pdf", "") && took(false, "", ""),
          "CONTROL: any other file is taken as before")
    check(!took(false, "text/html", "attachment") && !took(false, "TEXT/HTML; charset=utf-8", "") && !took(false, "image/svg+xml", ""),
          "any other file is still refused when the answer is a page, download or not")
    check(Board.fileSymbol(r.attachments[0]) == "doc.richtext" && Board.fileSymbol(r.attachments[1]) == "doc", "the symbol for a file with no picture")
    check(Board.savedName("../etc/passwd") == "-etc-passwd" && Board.savedName(".hidden") == "hidden" && Board.savedName("  ") == "file"
          && Board.savedName("a:b.pdf") == "a-b.pdf", "a saved name is never a path, never hidden, never empty")
    check(Board.savedName("page.html\u{0}") == "page.html" && Board.savedName("a\u{202E}b.pdf") == "ab.pdf" && Board.savedName("x\u{7}y.txt") == "xy.txt",
          "control and format characters never reach the saved name")
    check(Board.savedName("\u{1F468}\u{200D}\u{1F4BB} notes.pdf") == "\u{1F468}\u{200D}\u{1F4BB} notes.pdf", "joiners stay: an emoji keeps its spelling")
    check(Board.savedName("Z" + String(repeating: "\u{301}", count: 300) + ".pdf") == "file.pdf", "a stem that cannot fit keeps its extension")
    check(Board.savedName("Q3.final", type: "application/pdf") == "Q3.final.pdf" && Board.savedName("v1.2 report", type: "application/pdf") == "v1.2 report.pdf",
          "a dot in the name is not an extension unless an app knows it")
    check(Board.savedName("report", type: "application/pdf") == "report.pdf" && Board.savedName("report.txt", type: "application/pdf") == "report.txt"
          && Board.savedName("notes", type: "") == "notes", "a name with no extension takes one from its type, so Quick Look can open it")
    check(Board.attachmentId("/api/attachment/" + String(repeating: "a", count: 24)) != nil && Board.attachmentId("/api/attachment/AAAAAAAAAAAAAAAAAAAAAAAA") == nil
          && Board.attachmentId("/api/attachment/" + String(repeating: "a", count: 24) + "/preview") == nil && Board.attachmentId("/api/status") == nil,
          "a file's route is exactly /api/attachment/<24 hex>")
    let otherPreview = row(#"{"text":"x","from":"c","attachment":{"url":"/api/attachment/dddddddddddddddddddddddd","preview":"/api/attachment/aaaaaaaaaaaaaaaaaaaaaaaa/preview","kind":"image"}}"#)!.attachments[0]
    check(otherPreview.preview == nil, "a picture from another file's route is no picture")
    let mac = URL(string: "https://studio.kosmosplus.com")!
    check(Board.attachmentRequest(mac: mac, path: "/api/attachment/aaaaaaaaaaaaaaaaaaaaaaaa")?.url?.absoluteString == "https://studio.kosmosplus.com/api/attachment/aaaaaaaaaaaaaaaaaaaaaaaa"
          && Board.attachmentRequest(mac: mac, path: "//evil.example/api/x") == nil, "a file is fetched only from the connected Mac")
}

section("native chat: sending a photo or a file (kosmos#7071)")
do {
    let mac = URL(string: "https://studio.kosmosplus.com")!
    let up = Board.uploadRequest(mac: mac, session: "dana", name: "Q3 report (final) \u{00FC}.pdf", type: "application/pdf")
    check(up?.httpMethod == "PUT" && up?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/dana/attachment",
          "an upload is a PUT to the agent's own attachment route on the connected Mac")
    check(up?.value(forHTTPHeaderField: "Content-Type") == "application/pdf", "with the file's type")
    check(up?.value(forHTTPHeaderField: "X-Attachment-Name") == "Q3%20report%20(final)%20%C3%BC.pdf",
          "and its name as encodeURIComponent writes it (the Mac decodes it with decodeURIComponent)")
    check(Board.headerName("a&b+c/d#e?f=g") == "a%26b%2Bc%2Fd%23e%3Ff%3Dg" && Board.headerName("it's!~*()-_.") == "it's!~*()-_.",
          "encodeURIComponent's own set: reserved characters escaped, its unreserved ones kept")
    check(Board.uploadRequest(mac: mac, session: "dana", name: "x", type: "")?.value(forHTTPHeaderField: "Content-Type") == "application/octet-stream",
          "no type: the board's octet-stream")
    check(Board.uploadRequest(mac: mac, session: "../status", name: "x", type: "text/plain") == nil, "a name the app does not accept: no request")

    check(Board.uploadRefusal(size: 100 * 1024 * 1024, waiting: 9) == nil, "exactly 100 MB, and a tenth file: allowed")
    check(Board.uploadRefusal(size: 100 * 1024 * 1024 + 1, waiting: 0) == "That file is over 100 MB, which is the most a message can carry.",
          "one byte over: the board's sentence, before any byte is sent")
    check(Board.uploadRefusal(size: 10, waiting: 10) == "A message can carry 10 files; send these first.", "an eleventh file: the board's sentence")
    check(Board.uploadRefusal(size: nil, waiting: 0) == nil, "a size the phone could not read is left to the Mac")
    // kosmos#9016: a copy that is not the whole of the person's file is refused before a byte goes.
    check(Board.copyIsWhole(sourceBefore: 65_537, sourceAfter: 65_537, copy: 65_537), "a whole copy goes")
    check(!Board.copyIsWhole(sourceBefore: 112_000, sourceAfter: 112_000, copy: 65_536), "a copy cut at 64 KiB is refused")
    check(!Board.copyIsWhole(sourceBefore: 65_536, sourceAfter: 70_000, copy: 70_000), "a source still growing under the copy is refused")
    check(!Board.copyIsWhole(sourceBefore: 65_536, sourceAfter: 65_536, copy: 65_537), "a copy longer than its source is refused")
    check(Board.copyIsWhole(sourceBefore: nil, sourceAfter: nil, copy: 10), "sizes the phone could not read are not held against the file")
    check(Board.notWhole == "That file did not arrive whole; please send it again.", "the board's words for it (#9016)")
    // kosmos#9016 review 1: the check, through prepareUpload itself (a size reader handed in makes the source change).
    do {
        let fm = FileManager.default
        let base = fm.temporaryDirectory.appendingPathComponent("attach9016-\(UUID().uuidString)")
        let root = base.appendingPathComponent("uploads")
        try? fm.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: base) }
        let src = base.appendingPathComponent("sheet.xlsx")
        try? Data(count: 65_537).write(to: src)
        func left() -> [String] { (try? fm.contentsOfDirectory(atPath: root.path)) ?? [] }
        func clear() { for n in left() { try? fm.removeItem(at: root.appendingPathComponent(n)) } }
        let isCopy: (URL) -> Bool = { $0.path.contains("/uploads/") }

        if case .ready(_, _, _, let size) = Board.prepareUpload(from: src, root: root) {
            check(size == 65_537, "a whole file goes, with its size")
        } else { check(false, "a whole file goes, with its size") }
        clear()

        var reads = 0
        let growing = Board.prepareUpload(from: src, root: root) { u in
            if isCopy(u) { return Board.freshSize(u) }
            reads += 1
            return reads == 1 ? 65_537 : 70_000
        }
        check(growing == .refused(Board.notWhole) && left().isEmpty, "a source that grows under the copy is refused, and its copy is gone")
        check(reads == 2, "the source is read before and after the copy")

        let cut = Board.prepareUpload(from: src, root: root) { u in isCopy(u) ? 65_536 : 65_537 }
        check(cut == .refused(Board.notWhole) && left().isEmpty, "a copy cut at 64 KiB is refused, and its copy is gone")

        let link = base.appendingPathComponent("link.xlsx")
        try? fm.createSymbolicLink(at: link, withDestinationURL: src)
        if case .ready(let file, _, _, let size) = Board.prepareUpload(from: link, root: root) {
            let kind = (try? fm.attributesOfItem(atPath: file.path))?[.type] as? FileAttributeType
            check(size == 65_537 && kind == .typeRegular && Board.freshSize(file) == 65_537,
                  "a link is followed: the file behind it is measured and copied, so the size said is the bytes sent")
        } else { check(false, "a link is followed: the file behind it is measured and copied") }
        clear()

        let dir = base.appendingPathComponent("plain-folder")
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let dirLink = base.appendingPathComponent("folder-link")
        try? fm.createSymbolicLink(at: dirLink, withDestinationURL: dir)
        check(Board.prepareUpload(from: dirLink, root: root) == .refused("folder-link is a folder, so it cannot go in a message. Add the files inside it, or a zip of it.")
              && left().isEmpty, "a link to a folder is refused as a folder is, never copied whole")
    }
    let sized = Board.withSize(URLRequest(url: URL(string: "https://mac.example/api/agent/dana/attachment")!), 65_537)
    check(sized.value(forHTTPHeaderField: "X-Attachment-Size") == "65537", "the request says how many bytes it carries, in digits")

    // kosmos#10471: a marked copy of a waiting photo.
    check(Board.markedName("IMG_0042.HEIC") == "IMG_0042 (marked).jpg", "marked: the photo's name, its ending replaced")
    check(Board.markedName("shot.png") == "shot (marked).jpg" && Board.markedName(".jpg") == ".jpg (marked).jpg"
          && Board.markedName("  .png") == "photo (marked).jpg", "marked: a name with nothing before its ending still reads as a name")
    check(Board.isMarkedName(Board.markedName("IMG_0042.HEIC")) && !Board.isMarkedName("IMG_0042.HEIC")
          && !Board.isMarkedName("marked.jpg") && !Board.isMarkedName("x (marked).png"), "marked: a marked copy is told by its name")
    check(Board.offersMark(name: "IMG_0042.HEIC", atFileLimit: false), "marked: a plain photo offers Mark")
    check(!Board.offersMark(name: "IMG_0042.HEIC", atFileLimit: true), "marked: not at the file limit, where the copy would be refused")
    check(!Board.offersMark(name: Board.markedName("IMG_0042.HEIC"), atFileLimit: false), "marked: not on a copy already marked")
    let bare = URLRequest(url: URL(string: "https://mac.example/api/agent/dana/attachment")!)
    check(Board.withMarks(bare, "0123456789abcdef01234567").value(forHTTPHeaderField: "X-Attachment-Marks") == "0123456789abcdef01234567",
          "marked: the upload names the photo it marks")
    let room: URLRequest? = URLRequest(url: URL(string: "https://mac.example/api/project/p1/attachment")!)   // as the room's
    check(Board.withMarks(room, "0123456789abcdef01234567")?.value(forHTTPHeaderField: "X-Attachment-Marks") == "0123456789abcdef01234567"
          && Board.withMarks(room, nil)?.value(forHTTPHeaderField: "X-Attachment-Marks") == nil
          && Board.withMarks(nil as URLRequest?, "0123456789abcdef01234567") == nil,
          "marked: the room's upload names the photo too; no id, no header; no request, none")
    // Review 5: the Mark sheet's history (Int stands for a drawing: its number of strokes, scaled by 10 on a resize).
    do {
        var h = Board.MarkHistory(0)
        h.drew(1)                       // draw A
        h.replace(with: 0)              // Clear
        h.drew(1)                       // draw B (one stroke on the cleared canvas)
        check(h.undo() == 0 && h.now == 0, "marked: draw A, Clear, draw B, Undo: B goes, the canvas is clear")
        check(h.undo() == 1 && h.now == 1, "marked: a second Undo takes back the Clear: A returns")
        check(h.undo() == 0 && !h.canUndo && h.undo() == nil, "marked: then A goes, and Undo has nothing more")
        var r = Board.MarkHistory(0)
        r.drew(1); r.replace(with: 0); r.rescale { $0 * 10 }
        check(r.undo() == 10, "marked: draw, Clear, turn the phone, Undo: the marks come back at the new size")
        var late = Board.MarkHistory(0)
        late.catchUp(strokes: 2, count: { $0 }, prefix: { $0 })   // two strokes told at once (or not yet told)
        late.catchUp(strokes: 2, count: { $0 }, prefix: { $0 })   // told again: nothing more
        check(late.now == 2 && late.undo() == 1 && late.undo() == 0 && !late.canUndo,
              "marked: strokes told late or together are one step each, and never counted twice")
        var held = Board.MarkHistory(1)   // review 7: counted from what the history holds, not from an empty one
        held.catchUp(strokes: 3, count: { $0 }, prefix: { $0 })
        check(held.now == 3 && held.undo() == 2 && held.undo() == 1 && !held.canUndo, "marked: catching up from a held drawing adds only the new strokes")
        var short = Board.MarkHistory(0)
        short.catchUp(strokes: 3, count: { $0 }, prefix: { _ in 0 })   // a prefix that comes back short: it still returns
        check(short.canUndo, "marked: a short prefix never hangs the catch-up")
        var f = Board.MarkHistory(0)
        f.drew(1); f.drew(2); f.forget()
        check(!f.canUndo && f.now == 2, "marked: forget keeps what is drawn and drops the steps")
    }
    check(Board.markFit(CGSize(width: 4000, height: 3000), in: CGSize(width: 390, height: 600)) == CGSize(width: 390, height: 292.5)
          && Board.markFit(CGSize(width: 3000, height: 4000), in: CGSize(width: 844, height: 300)) == CGSize(width: 225, height: 300)
          && Board.markFit(.zero, in: CGSize(width: 10, height: 10)) == .zero,
          "marked: the photo is drawn as large as fits, at its own shape")
    check(Board.withMarks(bare, "../etc").value(forHTTPHeaderField: "X-Attachment-Marks") == nil
          && Board.withMarks(bare, "").value(forHTTPHeaderField: "X-Attachment-Marks") == nil,
          "marked: anything but an attachment id is never sent")
    func solid(_ w: Int, _ h: Int, _ rgba: (CGFloat, CGFloat, CGFloat, CGFloat), alpha: Bool) -> CGImage? {
        guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: (alpha ? CGImageAlphaInfo.premultipliedLast : CGImageAlphaInfo.noneSkipLast).rawValue) else { return nil }
        c.clear(CGRect(x: 0, y: 0, width: w, height: h))
        c.setFillColor(red: rgba.0, green: rgba.1, blue: rgba.2, alpha: rgba.3)
        c.fill(CGRect(x: 0, y: 0, width: w, height: h))
        return c.makeImage()
    }
    // A white photo 4000 by 3000, and marks the same shape: clear but for a red block in the top-left quarter.
    func markLayer() -> CGImage? {
        guard let c = CGContext(data: nil, width: 400, height: 300, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        c.clear(CGRect(x: 0, y: 0, width: 400, height: 300))
        c.setFillColor(red: 1, green: 0, blue: 0, alpha: 1)
        c.fill(CGRect(x: 0, y: 150, width: 200, height: 150))   // CG's origin is the bottom left: this is the top-left quarter
        return c.makeImage()
    }
    func pixel(_ data: Data?, _ x: Int, _ y: Int) -> (Int, Int, Int, Int, Int)? {   // (r, g, b, width, height), y from the top
        guard let data, let src = CGImageSourceCreateWithData(data as CFData, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return nil }
        var px = [UInt8](repeating: 0, count: 4)
        guard let c = CGContext(data: &px, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        c.draw(img, in: CGRect(x: -x, y: -(img.height - 1 - y), width: img.width, height: img.height))
        return (Int(px[0]), Int(px[1]), Int(px[2]), img.width, img.height)
    }
    if let photo = solid(4000, 3000, (1, 1, 1, 1), alpha: false) {
        let out = Board.markedJPEG(photo: photo, marks: markLayer())
        let tl = pixel(out, 100, 100), br = pixel(out, 1500, 1100)
        check(tl.map { $0.3 == 1600 && $0.4 == 1200 } == true, "marked: the copy's longest side is 1600, at the photo's shape")
        check(tl.map { $0.0 > 200 && $0.1 < 60 && $0.2 < 60 } == true, "marked: the mark is drawn where it was put (top left)")
        check(br.map { $0.0 > 200 && $0.1 > 200 && $0.2 > 200 } == true, "marked: the photo shows where nothing was drawn (bottom right)")
        let none = pixel(Board.markedJPEG(photo: photo, marks: nil), 100, 100)
        check(none.map { $0.0 > 200 && $0.1 > 200 } == true, "marked: no marks, the photo as it is (control)")
    } else { check(false, "marked: the test photo could be drawn") }
    if let small = solid(300, 200, (1, 1, 1, 1), alpha: false) {
        check(pixel(Board.markedJPEG(photo: small, marks: nil), 0, 0).map { $0.3 == 300 && $0.4 == 200 } == true,
              "marked: a photo already small is never made larger")
    }

    func res(_ status: Int, _ body: String?, size: Int? = 1000) -> Board.UploadResult {
        Board.uploadResult(status: status, body: body.map { Data($0.utf8) }, name: "deck.pdf", size: size)
    }
    let id = "0123456789abcdef01234567"
    check(res(200, #"{"attachment":{"id":"\#(id)","name":"deck (1).pdf"}}"#) == .added(Board.Attached(id: id, name: "deck (1).pdf")),
          "added: the Mac's id and the name it kept")
    check(res(200, #"{"attachment":{"id":"\#(id)"}}"#) == .added(Board.Attached(id: id, name: "deck.pdf")), "no name back: the one sent")
    check(res(200, #"{"attachment":{"id":"\#(id)","name":"deck.xlsx","incomplete":true}}"#)
            == .added(Board.Attached(id: id, name: "deck.xlsx", incomplete: true)),
          "kosmos#9016: an upload the Mac found cut short waits marked incomplete")
    check(res(200, #"{"attachment":{"id":"\#(id)","name":"deck.xlsx","incomplete":1}}"#)
            == .added(Board.Attached(id: id, name: "deck.xlsx")), "kosmos#9016: only a real true marks it (a number 1 does not)")
    check(res(200, #"{"attachment":{"id":"../../x"}}"#) == .refused("We could not add that file (status 200)."),
          "an id that is not the Mac's shape is never sent on (control for the shape check)")
    check(res(200, "{}") == .refused("We could not add that file (status 200)."), "a 200 with no attachment is not added")
    check(res(408, #"{"error":"it took too long"}"#) == .refused("We could not finish adding deck.pdf: it took too long to arrive. Try again on a faster connection."),
          "408: too slow, in the board's words (before the Mac's own)")
    check(res(413, #"{"error":"that file is over 100 MB"}"#) == .refused("that file is over 100 MB"), "a refusal: the Mac's own words")
    check(res(502, nil, size: 30 * 1024 * 1024) == .refused("We could not reach Kosmos to add deck.pdf. If your connection is slow, a file this large can take longer than Kosmos waits for one."),
          "a relay's 502 on a large file: maybe too slow")
    check(res(502, nil) == .refused("We could not add that file (status 502)."), "the same 502 on a small file: the status")
    check(res(0, nil) == .refused("We could not reach Kosmos to add that file."), "no answer: not reached")
    check(res(0, nil, size: 30 * 1024 * 1024) == .refused("We could not reach Kosmos to add deck.pdf. If your connection is slow, a file this large can take longer than Kosmos waits for one."),
          "no answer on a large file: maybe too slow")

    let files = [Board.Attached(id: id, name: "a.pdf"), Board.Attached(id: id, name: "b.png")]
    check(Board.sendWords("  see these \n", files: files) == "see these", "words typed: the words")
    check(Board.sendWords("  \n", files: files) == "a.pdf, b.png", "no words: the files' names, as the board sends them")
    check(Board.wordsShown("a.pdf, b.png", names: ["a.pdf", "b.png"]) == "" && Board.wordsShown("see these", names: ["a.pdf"]) == "see these",
          "a bubble on its way draws no words that are only its files' names")

    let withFiles = Board.sendRequest(mac: mac, session: "dana", text: "a.pdf", attachments: [id])
    let sent = withFiles?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(sent?["text"] as? String == "a.pdf" && sent?["attachments"] as? [String] == [id], "a send with files carries their ids")
    let plain = Board.sendRequest(mac: mac, session: "dana", text: "hi")?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(plain?["attachments"] == nil, "and one with none carries no attachments key (the board's own shape)")
    check(Board.sendRequest(mac: mac, session: "dana", text: "x", attachments: Array(repeating: id, count: 11)) == nil, "eleven files: not sent")
    check(Board.sendRequest(mac: mac, session: "dana", text: "x", attachments: ["nope"]) == nil, "an id not of the Mac's shape: not sent")

    // kosmos#10470: a caption written on a waiting file goes with the message, by the file's id.
    let captionOther = "89abcdef0123456789abcdef"
    var captionHinge = Board.Attached(id: id, name: "IMG_2.jpg"); captionHinge.caption = "  the cracked\n hinge  "
    let captionBare = Board.Attached(id: captionOther, name: "IMG_3.jpg")
    check(Board.captions(of: [captionHinge, captionBare]) == [id: "the cracked hinge"], "captions: one line each, and a file with none is left out")
    check(Board.captions(of: [captionBare]).isEmpty, "no caption written: nothing")
    check(Board.captionClean(String(repeating: "a", count: Board.captionMax + 40)).count == Board.captionMax, "a caption is cut at the Mac's limit")
    check(Board.captionClean(" \n\t ") == "", "only spaces is no caption")
    let captionFlags = String(repeating: "\u{1F1EB}\u{1F1F7}", count: Board.captionMax)   // each flag is one letter to a person, two to the Mac
    check(Board.captionClean(captionFlags).unicodeScalars.count == Board.captionMax && Board.captionCut("short") == "short", "the limit is counted as the Mac counts it")
    let captionSent = Board.sendRequest(mac: mac, session: "dana", text: "which one?", attachments: [id, captionOther], captions: Board.captions(of: [captionHinge, captionBare]))?
        .httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(captionSent?["captions"] as? [String: String] == [id: "the cracked hinge"], "a send carries the caption under its file's id")
    check(plain != nil && plain?["captions"] == nil && sent?["captions"] == nil, "and one with no caption carries no captions key")
    let captionStray = Board.sendRequest(mac: mac, session: "dana", text: "x", attachments: [id], captions: [captionOther: "not here", id: ""])?
        .httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(captionStray != nil && captionStray?["captions"] == nil, "a caption for a file the message does not carry, or an empty one, is not sent")

    check(Board.mimeType(forName: "deck.pdf") == "application/pdf" && Board.mimeType(forName: "Photo.jpg") == "image/jpeg"
          && Board.mimeType(forName: "notes") == "application/octet-stream", "the type from the name, octet-stream when there is none")
    check(Board.photoName(at: Date(timeIntervalSince1970: 1_761_330_605), ext: "jpg", zone: TimeZone(identifier: "UTC")!) == "Photo 2025-10-24 at 18.30.05.jpg",
          "a photo is named by when it was added, with no slash or colon")
    check(Board.photoName(at: Date(timeIntervalSince1970: 1_761_330_605), ext: "png", number: 2, zone: TimeZone(identifier: "UTC")!) == "Photo 2025-10-24 at 18.30.05 (2).png",
          "the second photo of one pick is numbered, so no two share a name")
    check(Board.imageExtension(Data([0xFF, 0xD8, 0xFF, 0xE0])) == "jpg" && Board.imageExtension(Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) == "png"
          && Board.imageExtension(Data([0, 0, 0, 24] + Array("ftypheic".utf8))) == "heic" && Board.imageExtension(Data("GIF89a".utf8)) == "gif"
          && Board.imageExtension(Data("RIFF\0\0\0\0WEBP".utf8)) == "webp" && Board.imageExtension(Data("hello".utf8)) == nil,
          "the image type from its own bytes")
    let six = Date(timeIntervalSince1970: 1_761_330_605)
    check(Board.filesRowSpoken(who: "You", at: six, text: "", count: 2, notSent: "Not sent")
          == "You, " + six.formatted(date: .omitted, time: .shortened) + ": 2 files, not sent",
          "a row of files says who sent it, when, how many, and that it was not sent")
    check(Board.filesRowSpoken(who: "Dana", at: nil, text: "the deck", count: 1, notSent: nil) == "Dana: the deck, 1 file", "and its words, when it has any")
    check(Board.filesSpoken(["a.pdf"]) == "1 file: a.pdf" && Board.filesSpoken(["a.pdf", "b.png"]) == "2 files: a.pdf, b.png", "VoiceOver names the files")
}

section("native chat: earlier messages (kosmos#7016 part 3)")
do {
    let mac = URL(string: "https://studio.kosmosplus.com")!
    let r = Board.olderRequest(mac: mac, session: "cleo", before: 412)!
    check(r.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/cleo/thread/older?before=412" && r.httpMethod == "GET",
          "a page before a position counted from the oldest message")
    check(Board.olderRequest(mac: mac, session: "cleo", before: 0) == nil && Board.olderRequest(mac: mac, session: "../x", before: 5) == nil,
          "no page before the first message, and only an agent's name")
    func page(_ n: Int, older: Int) -> Data {
        let rows = (0..<n).map { i in ["at": "2026-10-2\(i % 3)T10:00:00Z", "text": "m\(older + i)", "from": "cleo"] }
        return try! JSONSerialization.data(withJSONObject: ["messages": rows, "olderCount": older])
    }
    func pageOf(_ r: Board.OlderRead) -> (rows: [Board.ChatRow], older: Int) {
        if case .page(let rows, _, let older) = r { return (rows, older) }
        return ([], -1)
    }
    func pos(_ r: Board.OlderRead) -> [Int] { if case .page(_, let p, _) = r { return p }; return [] }
    let (rows, older) = pageOf(Board.readOlder(status: 200, data: page(200, older: 212), before: 412))
    check(older == 212 && rows.count == 200 && rows[0].text == "m212" && rows[0].id.hasPrefix("older|212|"), "the page, oldest first, ids by its position")
    check(Board.readOlder(status: 200, data: page(200, older: 200), before: 412) == .moved, "a range that is not the one asked for: the thread moved")
    check(Board.readOlder(status: 503, data: Data(#"{"error":"we could not read all of the earlier messages just now. Try again in a moment."}"#.utf8), before: 5)
          == .failed("We could not read all of the earlier messages just now. Try again in a moment."), "a failure in the Mac's own words")
    check(Board.readOlder(status: 0, data: nil, before: 5) == .failed(Board.olderFailed) && Board.readOlder(status: 200, data: Data("{}".utf8), before: 5) == .failed(Board.olderFailed),
          "no answer, or an answer with no messages, in the board's words")
    check(Board.readOlder(status: 200, data: Data(#"{"messages":[],"olderCount":5}"#.utf8), before: 5) == .failed(Board.olderFailed),
          "an empty page that makes no progress is a failure, not a page to ask again on every read")
    // Two pages never share an id, and neither shares the latest read's.
    let p1 = pageOf(Board.readOlder(status: 200, data: page(3, older: 0), before: 3)).rows
    let p2 = pageOf(Board.readOlder(status: 200, data: page(3, older: 3), before: 6)).rows
    check(p1.count == 3 && p2.count == 3, "CONTROL: both pages read")
    let latest = Board.parseThread(page(3, older: 6))!.rows
    check(Set((p1 + p2 + latest).map(\.id)).count == 9, "ids are unique across pages and the latest read")

    // Loading, as the board does.
    var e = Board.Earlier()
    check(!Board.shouldLoadEarlier(e, olderCount: 0) && Board.shouldLoadEarlier(e, olderCount: 12), "only when there is something before")
    func load(_ e: Board.Earlier, _ olderCount: Int, _ read: Board.OlderRead) -> Board.Earlier {
        let s = Board.startLoad(e, olderCount: olderCount)
        return Board.finishLoad(s, with: read, opening: s.opening)!
    }
    let page2 = Board.OlderRead.page(rows: p2, positions: [3, 4, 5], olderCount: 3)
    let page1 = Board.OlderRead.page(rows: p1, positions: [0, 1, 2], olderCount: 0)
    let s0 = Board.startLoad(e, olderCount: 12)
    check(s0.open && s0.before == 12 && s0.end == 12 && s0.loading && !Board.shouldLoadEarlier(s0, olderCount: 12), "the first load opens at the read's olderCount; one at a time")
    e = load(e, 12, page2)
    check(!e.loading && e.before == 3 && e.rows == p2 && Board.shouldLoadEarlier(e, olderCount: 12), "a page is prepended, and the next one can load")
    e = load(e, 12, page1)
    check(e.rows == p1 + p2 && e.before == 0 && !Board.shouldLoadEarlier(e, olderCount: 12), "down to the first message, then nothing more")
    var f = load(Board.Earlier(), 12, .failed("No."))
    check(f.because == "No." && !Board.shouldLoadEarlier(f, olderCount: 12), "a failure stops the loading until Try again")
    f = Board.retryEarlier(f)
    check(f.because == nil && f.open && f.before == 12 && Board.shouldLoadEarlier(f, olderCount: 12), "Try again lets it load, from where it was")
    var m = load(Board.Earlier(), 12, .moved)
    check(!m.open && m.moved == 1 && Board.shouldLoadEarlier(m, olderCount: 12), "the thread moved: start again, once")
    m = load(m, 12, .moved)
    check(m.because == Board.olderFailed && m.movedOut && !Board.shouldLoadEarlier(m, olderCount: 12), "moved twice running is a failure, so it is not asked for ever")
    let again = Board.retryEarlier(m)
    check(again.moved == 0 && !again.open && again.opening > m.opening && Board.shouldLoadEarlier(again, olderCount: 9)
          && Board.startLoad(again, olderCount: 9).before == 9, "Try again after a thread that kept moving starts from the latest read")
    // An answer for an older opening is dropped.
    let first = Board.startLoad(Board.Earlier(), olderCount: 12)
    let reset = Board.resetEarlier(first)
    let second = Board.startLoad(reset, olderCount: 12)
    check(Board.finishLoad(second, with: page2, opening: first.opening) == nil && Board.finishLoad(second, with: page2, opening: second.opening) != nil,
          "an answer that belongs to a reset before is dropped")
    check(Board.finishLoad(Board.Earlier(open: true, before: 3, end: 12), with: page1, opening: 0) == nil, "and so is one when no load is in flight")

    // The item kept in place when a page lands: a message row, never a day line whose id can vanish.
    let sameDay = Board.parseThread(Data(#"{"messages":[{"at":"2026-10-23T10:00:00Z","text":"a","from":"c"},{"at":"2026-10-23T10:05:00Z","text":"b","from":"c"}]}"#.utf8))!.rows
    let latestItems = Board.chatItems(sameDay, now: Date(), calendar: .current)
    let dayId = latestItems[0].id
    let firstRow = latestItems[1].id
    check(Board.anchorItem(latestItems, onScreen: [dayId, firstRow]) == firstRow, "the day line at the top is passed over for the row it labels")
    let earlierSameDay = Board.parseRows([["at": "2026-10-23T09:00:00Z", "text": "z", "from": "c"]], idPrefix: "older|0|")
    let combined = Board.chatItems(earlierSameDay + sameDay, now: Date(), calendar: .current)
    check(!combined.map(\.id).contains(dayId) && combined.map(\.id).contains(firstRow),
          "CONTROL: a page ending on the same day takes the old day line's id away, and keeps the row's")
    check(Board.anchorItem(latestItems, onScreen: [dayId]) == nil, "nothing on screen but a day line: nothing kept")

    // The chat's gate.
    let closed = Board.Earlier()
    check(!Board.shouldAsk(settled: false, topVisible: true, earlier: closed, olderCount: 12), "not before the first scroll has settled (the first layout shows the top)")
    check(!Board.shouldAsk(settled: true, topVisible: false, earlier: closed, olderCount: 12), "not while the top is off screen")
    check(Board.shouldAsk(settled: true, topVisible: true, earlier: closed, olderCount: 12), "at the top after settling: it asks")
    check(!Board.shouldAsk(settled: true, topVisible: true, earlier: Board.startLoad(closed, olderCount: 12), olderCount: 12), "never while one is loading")

    // The gap: messages that left the latest 200 while the chat was open.
    check(!Board.hasGap(end: 12, olderCount: 12) && Board.hasGap(end: 12, olderCount: 15), "a gap only when messages left the latest 200")
    check(Board.gapRows(p2, positions: [3, 4, 5], end: 4).map(\.text) == ["m4", "m5"] && Board.gapRows(p2, positions: [3, 4, 5], end: 3) == p2,
          "only the rows at or after the gap's start")
    // A row the phone cannot draw (no text) keeps the others' positions.
    let holey = try! JSONSerialization.data(withJSONObject: ["messages": [["at": "x", "from": "c"], ["at": "y", "text": "kept", "from": "c"]], "olderCount": 10])
    let hr = Board.readOlder(status: 200, data: holey, before: 12)
    check(pos(hr) == [11] && Board.gapRows(pageOf(hr).rows, positions: pos(hr), end: 11).map(\.text) == ["kept"], "positions come from the Mac's rows, not the drawn ones")
    let t = Board.Thread(rows: latest, olderCount: 6)
    check(Board.shownRows(e, thread: t) == p1 + p2 + latest && Board.shownRows(Board.Earlier(), thread: t) == latest, "earlier rows, then the latest read")
}

section("native chat: a sent message until the conversation holds it")
do {
    let t0 = Board.isoDate("2026-10-23T15:00:00Z")!
    func p(_ id: String, _ text: String, _ state: Board.PendingSend.State) -> Board.PendingSend { Board.PendingSend(id: id, text: text, at: t0, state: state) }
    func person(_ at: String, _ text: String, notSent: String? = nil) -> Board.ChatRow {
        Board.ChatRow(id: at, atRaw: at, at: Board.isoDate(at), text: text, who: .person, notSent: notSent)
    }
    let thread = Board.Thread(rows: [person("2026-10-23T15:00:01.000Z", "Hello"), person("2026-10-23T15:00:02.000Z", "Thanks,\n\nsee you Friday"),
                                     person("2026-10-23T14:00:00Z", "Old words")], olderCount: 0)
    let kept = p("k", "Hello", .kept(at: "2026-10-23T15:00:01.000Z"))
    let keptElsewhere = p("k2", "Hello", .kept(at: "2026-10-23T15:09:00.000Z"))
    check(Board.settled([kept, keptElsewhere], with: thread).map(\.id) == ["k2"], "a kept message goes when its own row (by the Mac's time) is read, and only then")
    let taken = p("t", "Thanks,\n\n\n\nsee you Friday", .taken)
    check(Board.settled([taken], with: thread).isEmpty, "a taken message matches the row the Mac tidied (blank lines folded)")
    let lost = p("n", "Thanks, see you   Friday", .failed(reason: nil))
    check(Board.settled([lost], with: thread).isEmpty, "a send that got no answer but arrived is cleared by the read, never left as Not sent")
    let refused = p("r", "Hello", .failed(reason: "Dana is at its trust prompt"))
    check(Board.settled([refused], with: thread).map(\.id) == ["r"], "one the Mac refused with a reason kept no row, so it stays")
    let sending = p("s", "Hello", .sending)
    check(Board.settled([sending], with: thread).map(\.id) == ["s"], "one still sending stays")
    let oldWords = p("o", "Old words", .taken)
    check(Board.settled([oldWords], with: thread).map(\.id) == ["o"], "a row written long before the send does not clear it")
    let twice = [p("a", "Hello", .taken), p("b", "Hello", .taken)]
    check(Board.settled(twice, with: thread).map(\.id) == ["b"], "one row clears one pending message")
    let agentSaid = Board.Thread(rows: [Board.ChatRow(id: "x", atRaw: nil, at: t0, text: "Hello", who: .agent)], olderCount: 0)
    check(Board.settled([p("a", "Hello", .taken)], with: agentSaid).map(\.id) == ["a"], "the agent saying the same words does not clear the person's message")
    // A send with no answer is cleared only by a row newer than what the chat had already shown when it was sent.
    var short = Board.PendingSend(id: "ok", text: "ok", at: Board.isoDate("2026-10-23T15:00:30Z")!, state: .failed(reason: nil))
    short.after = "2026-10-23T15:00:00.000Z"
    let earlierOk = Board.Thread(rows: [person("2026-10-23T15:00:00.000Z", "ok")], olderCount: 0)
    check(Board.settled([short], with: earlierOk).map(\.id) == ["ok"], "an earlier ok the chat had already shown never stands in for one that was never sent")
    let laterOk = Board.Thread(rows: [person("2026-10-23T15:00:00.000Z", "ok"), person("2026-10-23T15:00:31.000Z", "ok")], olderCount: 0)
    check(Board.settled([short], with: laterOk).isEmpty, "a newer ok clears it")
    // Rows named by the Mac settle first: a no-answer "ok" must not take the row of a later kept "ok".
    var fuzzy = Board.PendingSend(id: "f", text: "ok", at: Board.isoDate("2026-10-23T15:00:30Z")!, state: .failed(reason: nil)); fuzzy.after = "2026-10-23T15:00:00.000Z"
    let exact = Board.PendingSend(id: "e", text: "ok", at: Board.isoDate("2026-10-23T15:00:40Z")!, state: .kept(at: "2026-10-23T15:00:41.000Z"))
    let one = Board.Thread(rows: [person("2026-10-23T15:00:41.000Z", "ok")], olderCount: 0)
    check(Board.settled([fuzzy, exact], with: one).map(\.id) == ["f"], "the kept one takes its own row; the never-sent one stays")
    // Delivered but never written down: dropped once a read holds a newer row and still not it.
    var unrecorded = Board.PendingSend(id: "u", text: "done", at: Board.isoDate("2026-10-23T15:01:00Z")!, state: .taken); unrecorded.after = "2026-10-23T15:00:41.000Z"
    check(Board.settled([unrecorded], with: one).map(\.id) == ["u"], "no newer row yet: it stays")
    let newer = Board.Thread(rows: [person("2026-10-23T15:00:41.000Z", "ok"), Board.ChatRow(id: "r", atRaw: "2026-10-23T15:02:00.000Z", at: Board.isoDate("2026-10-23T15:02:00.000Z"), text: "reply", who: .agent)], olderCount: 0)
    check(Board.settled([unrecorded], with: newer).isEmpty, "a newer row and still not it: it goes, as the board never shows it")
}

section("native board: the Mac's session kept between launches")
do {
    let rec = Board.SavedMacSession(name: "Studio", address: "studio.kosmosplus.com", cookie: "c1", owner: Board.owner(of: "kst1"))
    let stored = Board.encode(rec)
    check(stored != nil && !(stored ?? "").contains("kst1"), "kept as a record that holds a fingerprint of the Kosmos+ session, never the session")
    check(Board.usableSaved(stored, session: "kst1", coordinator: coordinator) == rec, "reused under the same Kosmos+ session")
    check(Board.usableSaved(stored, session: "kst2", coordinator: coordinator) == nil, "never under another account or a new sign-in")
    check(Board.usableSaved(stored, session: nil, coordinator: coordinator) == nil, "never when signed out")
    check(Board.usableSaved(nil, session: "kst1", coordinator: coordinator) == nil && Board.usableSaved("not json", session: "kst1", coordinator: coordinator) == nil, "nothing kept, or something unreadable, is nothing")
    // kosmos#8959 slice B1b: a renewed session of the same account carries the kept Mac session across, and nothing else does.
    let moved = Board.rekeyed(stored, from: "kst1", to: "kst1b")
    check(Board.usableSaved(moved, session: "kst1b", coordinator: coordinator)?.cookie == "c1", "a renewal moves the kept Mac session to the fresh session")
    check(Board.usableSaved(moved, session: "kst1", coordinator: coordinator) == nil, "and it is no longer the old one's")
    check(Board.rekeyed(stored, from: "kst9", to: "kst1b") == nil, "only one kept under the old session moves")
    check(Board.rekeyed(stored, from: "kst1", to: "") == nil && Board.rekeyed(stored, from: "kst1", to: "kst1") == nil, "no empty or unchanged session")
    check(Board.rekeyed(nil, from: "kst1", to: "kst1b") == nil && Board.rekeyed("not json", from: "kst1", to: "kst1b") == nil, "nothing kept moves nothing")
    let foreign = Board.encode(Board.SavedMacSession(name: "x", address: "evil.example.com", cookie: "c1", owner: Board.owner(of: "kst1")))
    check(Board.usableSaved(foreign, session: "kst1", coordinator: coordinator) == nil, "a kept record naming a host outside the relay is refused")
    let empty = Board.encode(Board.SavedMacSession(name: "x", address: "studio.kosmosplus.com", cookie: "", owner: Board.owner(of: "kst1")))
    check(Board.usableSaved(empty, session: "kst1", coordinator: coordinator) == nil, "an empty cookie is not a session")
    check(Board.owner(of: "kst1") != Board.owner(of: "kst2") && Board.owner(of: "kst1").count == 64, "fingerprints differ per session")
}

// MARK: - kosmos#6838: the connect, poll and reconnect loop, against a fake Kosmos+ and Mac

// A fake world: Kosmos+ answers the Mac list and handoffs, the Mac's gate admits (setting its cookie in the client's
// jar, as a real Set-Cookie would), and /api/status answers from a queue. Waiting advances a fake clock, so the 15 s
// grace and the 30 s reconnect gap are real arithmetic, not real seconds.
extension Data {
    // kosmos#7337: unpadded base64url, for checking a signature the client sent.
    init?(base64URLForTests text: String) {
        var b = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b.count % 4 != 0 { b += "=" }
        self.init(base64Encoded: b)
    }
}

final class FakeBoardWorld {
    var clock = Date(timeIntervalSince1970: 1_000_000)
    var requests: [String] = []
    var handoffAnswer: (Int, String) = (200, #"{"token":"hand"}"#)
    // kosmos#7337: the gate's nonces (nil: the route answers 404, as an older tunnel), each one new; the session
    // bodies posted; answers taken before sessionAnswer; and this iPhone's device key (nil: none).
    var issuesNonces = false
    var noncesIssued = 0
    // The nonce route's other answers: none at all, or this status (nil: as issuesNonces says).
    var nonceNoAnswer = false
    var nonceStatus: Int? = nil
    // Review 4: the nonce route answered by an older gate's sign-in page (200 HTML).
    var nonceHTML = false
    var sessionBodies: [[String: Any]] = []
    var sessionQueue: [(Int, String)] = []
    var deviceKey: SignIn.DeviceKey? = nil
    var handoffBodies: [[String: Any]] = []
    var macsBody = #"{"macs":[{"name":"Studio","address":"studio.kosmosplus.com","last_seen":100}]}"#
    var sessionAnswer: (Int, String) = (200, #"{"ok":true}"#)
    // kosmos#9670: an answer for one computer's gate (by host), ahead of sessionAnswer; counts each host's knocks.
    var sessionByHost: [String: (Int, String)] = [:]
    var knocksByHost: [String: Int] = [:]
    var sessionNoAnswer = false
    // kosmos#7197: this many session requests get no answer before the gate answers as usual.
    var sessionNoAnswerFirst = 0
    // Each status request takes the first queued answer; nil is no answer at all. Empty queue: statusDefault.
    var statusQueue: [(Int, String)?] = []
    var statusDefault: (Int, String)? = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"}]}"#)
    // kosmos#7030: the tasks read (GET /api/tasks?view=tasks); nil is no answer at all.
    var tasksAnswer: (Int, String)? = (200, #"{"tasks":[{"projectId":"p1","projectName":"Catalogue","number":4,"sentence":"Pages 1 to 8","state":"built","builtBy":"dana"}]}"#)
    // #7034: the board's starred agents (GET /api/agent-stars); nil answers nothing, as before the route.
    var starsAnswer: (Int, String)? = nil
    // kosmos#7034: the answer to a star pressed on the phone (PUT /api/agent-stars), and the last body it carried.
    var starWriteAnswer: (Int, String)? = nil
    var starWriteBodies: [String] = []
    var starWriteYields = 0   // review 2: hold a star's save this many turns
    // kosmos#11485: the answer to a mute pressed on the phone (PUT /api/agent-notify), and the bodies it carried.
    var muteWriteAnswer: (Int, String)? = nil
    var muteWriteBodies: [String] = []
    // Each stars read waits the first count's yields before it answers; empty: none.
    var starsYields: [Int] = []
    // Each status read waits the first count's yields before it is sent; statusStarted counts the status reads begun.
    var statusYields: [Int] = []
    var statusStarted = 0
    // kosmos#9869: an order a test needs is held by what has happened, not by yield counts alone (how many turns one
    // task gets before another is not fixed on a busy runner). The first stars read to finish its yields while
    // starsUntil is set also waits until it is true (whichever read that is), and the status read begun as number N
    // waits until statusUntil[N] is; each at most HOLD_TURNS, and each hold is used once.
    var starsUntil: (() -> Bool)? = nil
    var statusUntil: [Int: () -> Bool] = [:]
    static let HOLD_TURNS = 200_000
    var admitted = 0
    // The Mac cookie each status request carried, as the real session would send it from the jar.
    var presented: [String] = []
    var macsStatus = 200
    // kosmos#7416 review 4: when not empty, each list read takes the first: it waits that many yields, then answers
    // that body (nil: no answer at all). The body is the one queued, not macsBody when it answers.
    var macsQueue: [(Int, String?)] = []
    var macsAnswered = 0
    // kosmos#7266 slice B: the person's record and picture (nil: no answer at all).
    var youAnswer: (Int, String)? = nil
    var youPictureAnswer: (Int, String, Data)? = nil
    // The gate's own cookie keyed apart from the one the app restored (a leading-dot domain), as a real host-only
    // Set-Cookie might be: both then sit in the jar side by side.
    var admitKeyedApart = false
    // Pictures: an image, or (pictureAsPage) the gate's sign-in page at 200, as an ended session would answer.
    var pictureAsPage = false
    var pictureBytes = Data([0x89, 0x50, 0x4e, 0x47])   // kosmos#7677 review 1: a test can tell one version's picture from another's
    // kosmos#7008: one agent's conversation (GET) and the answers to sends (POST, each takes the first queued; nil is no
    // answer at all), with the texts posted.
    var threadAnswer: (Int, String)? = (200, #"{"messages":[],"olderCount":0}"#)
    // kosmos#7810: the conversation's ETag (answered with every read, and a 304 to a read naming it), and every read's
    // query and If-None-Match.
    var threadETag: String?
    var threadReads: [(query: String, tag: String)] = []
    var sendQueue: [(Int, String)?] = []
    var posted: [String] = []
    // kosmos#7020: each post's `request` ("" when it named none), beside `posted`.
    var postedRequests: [String] = []
    // Runs as a conversation read is answered, for a change that lands while a read is in flight.
    var onThreadRead: (() -> Void)?
    // Runs as a POST to a conversation is answered (taken once), for a change while a send or press is in flight.
    var onPost: (() -> Void)?
    // When set, a POST yields this many times before it is answered, so a test can act while it is in the air.
    var postYields = 0
    // kosmos#7016 part 2: what a file route answers (nil: no answer), and the paths asked for.
    var attachmentAnswer: (Int, String, Data)? = (200, "application/pdf", Data("%PDF-1.4 sample".utf8))
    var attachmentAsks: [String] = []
    // kosmos#8953: the Content-Disposition the attachment route answers with; nil sends none (as a sign-in page does).
    var attachmentDisposition: String?
    var attachmentYields = 0
    // kosmos#7016 part 3: what the earlier-messages route answers, and the queries asked.
    var olderAnswer: (Int, String)? = (200, #"{"messages":[{"at":"2026-10-20T10:00:00Z","text":"first","from":"dana"}],"olderCount":0}"#)
    var olderAsks: [String] = []
    var onOlder: (() -> Void)?
    // File requests that have started (before any yield), so a test can act while one is on its way.
    var attachmentStarted: [String] = []
    var threadYields = 0
    // Runs as a status read is answered (taken once), for a change that lands while a read is in flight.
    var onStatusRead: (() -> Void)?
    // kosmos#7071: uploads (each takes the first queued answer; nil is no answer; empty queue: a new id each time), what
    // each carried (path, type, name header, the bytes read from the file), and each post's `attachments`.
    var uploadQueue: [(Int, String)?] = []
    var uploads: [(path: String, type: String, name: String, bytes: Data, file: String)] = []
    var uploadSizes: [String] = []   // kosmos#9016: each upload's X-Attachment-Size ("" when it had none)
    var uploadMarks: [String] = []   // kosmos#10471: each upload's X-Attachment-Marks ("" when it had none)
    var uploadYields = 0
    var uploadsCancelled = 0   // kosmos#7682
    var uploadsStarted = 0     // kosmos#7682
    var uploadIgnoresCancel = false
    var holdUploads: Set<String> = []
    var postedAttachments: [[String]] = []
    // kosmos#7083: each post's reply_to ("" when none), and each reaction asked for ("at|emoji") with its answer.
    var postedReplies: [String] = []
    var postedRetryOf: [String] = []
    var postedCaptions: [[String: String]] = []   // kosmos#10470
    var reacted: [String] = []
    var reactAnswer: (Int, String)? = (200, #"{"ok":true,"reactions":[]}"#)
    // kosmos#7075: each request's Sec-Fetch-Site, by "METHOD path" ("" when it had none).
    var fetchSites: [(String, String)] = []
    let cookies = URLSessionConfiguration.ephemeral.httpCookieStorage!

    func count(_ path: String) -> Int { requests.filter { $0.hasSuffix(path) }.count }

    func upload(_ r: URLRequest, _ file: URL) -> (Data, HTTPURLResponse)? {
        let url = r.url!
        requests.append("\(r.httpMethod ?? "GET") \(url.host ?? "")\(url.path)")
        fetchSites.append(("\(r.httpMethod ?? "GET") \(url.host ?? "")\(url.path)", r.value(forHTTPHeaderField: "Sec-Fetch-Site") ?? ""))
        uploads.append((url.path, r.value(forHTTPHeaderField: "Content-Type") ?? "", r.value(forHTTPHeaderField: "X-Attachment-Name") ?? "",
                        (try? Data(contentsOf: file)) ?? Data(), file.standardizedFileURL.path))
        uploadSizes.append(r.value(forHTTPHeaderField: "X-Attachment-Size") ?? "")
        uploadMarks.append(r.value(forHTTPHeaderField: "X-Attachment-Marks") ?? "")
        let next: (Int, String)? = uploadQueue.isEmpty
            ? (200, #"{"attachment":{"id":"\#(String(format: "%024lx", uploads.count))","name":"\#(r.value(forHTTPHeaderField: "X-Attachment-Name")?.removingPercentEncoding ?? "")"}}"#)
            : uploadQueue.removeFirst()
        return next.map { (Data($0.1.utf8), HTTPURLResponse(url: url, statusCode: $0.0, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!) }
    }

    func send(_ r: URLRequest) -> (Data, HTTPURLResponse)? {
        let url = r.url!
        requests.append("\(r.httpMethod ?? "GET") \(url.host ?? "")\(url.path)")
        fetchSites.append(("\(r.httpMethod ?? "GET") \(url.host ?? "")\(url.path)", r.value(forHTTPHeaderField: "Sec-Fetch-Site") ?? ""))
        func answer(_ code: Int, _ body: String) -> (Data, HTTPURLResponse) {
            (Data(body.utf8), HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!)
        }
        switch url.path {
        case "/v1/account/macs": return answer(macsStatus, macsStatus == 200 ? macsBody : "{}")
        case "/v1/account/handoff":
            // kosmos#4903: each handoff's body, and an answer a test can set (a step-up refusal, say).
            handoffBodies.append(r.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:])
            return answer(handoffAnswer.0, handoffAnswer.1)
        case "/_kosmos/nonce":
            if nonceNoAnswer { return nil }
            if nonceHTML { return answer(200, "<!doctype html><title>Sign in</title>") }
            if let code = nonceStatus { return answer(code, #"{"retry":true}"#) }
            guard issuesNonces else { return answer(404, "{}") }
            noncesIssued += 1
            return answer(200, #"{"nonce":"n\#(noncesIssued)"}"#)
        case "/_kosmos/session":
            if sessionNoAnswer { return nil }
            if sessionNoAnswerFirst > 0 { sessionNoAnswerFirst -= 1; return nil }
            sessionBodies.append(r.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:])
            knocksByHost[url.host!, default: 0] += 1
            if let byHost = sessionByHost[url.host!] {
                if byHost.0 == 200 {
                    admitted += 1
                    cookies.setCookie(HTTPCookie(properties: [.name: Board.macCookieName, .value: "fresh-\(admitted)", .domain: url.host!, .path: "/", .secure: "TRUE"])!)
                }
                return answer(byHost.0, byHost.1)
            }
            if !sessionQueue.isEmpty { let next = sessionQueue.removeFirst(); return answer(next.0, next.1) }
            if sessionAnswer.0 == 200 {
                admitted += 1
                cookies.setCookie(HTTPCookie(properties: [.name: Board.macCookieName, .value: "fresh-\(admitted)", .domain: (admitKeyedApart ? "." : "") + url.host!, .path: "/", .secure: "TRUE"])!)
            }
            return answer(sessionAnswer.0, sessionAnswer.1)
        case "/api/tasks":
            return tasksAnswer.map { answer($0.0, $0.1) }
        case "/api/agent-stars":
            if r.httpMethod == "PUT" {
                starWriteBodies.append(r.httpBody.map { String(decoding: $0, as: UTF8.self) } ?? "")
                return starWriteAnswer.map { answer($0.0, $0.1) }
            }
            return starsAnswer.map { answer($0.0, $0.1) }
        case "/api/agent-notify":
            if r.httpMethod == "PUT" { muteWriteBodies.append(r.httpBody.map { String(decoding: $0, as: UTF8.self) } ?? "") }
            return muteWriteAnswer.map { answer($0.0, $0.1) }
        case "/api/you":
            return youAnswer.map { answer($0.0, $0.1) }
        case "/api/you/avatar":
            return youPictureAnswer.map { (code, type, body) in (body, HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: ["Content-Type": type])!) }
        case "/api/status":
            presented.append((cookies.cookies(for: url) ?? []).filter { $0.name == Board.macCookieName }.map(\.value).joined(separator: ","))
            if let hook = onStatusRead { onStatusRead = nil; hook() }
            let next: (Int, String)? = statusQueue.isEmpty ? statusDefault : statusQueue.removeFirst()
            return next.map { answer($0.0, $0.1) }
        default:
            if url.path.hasPrefix("/api/agent/") && url.path.hasSuffix("/thread/react") {
                let body = r.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
                reacted.append((body?["at"] as? String ?? "") + "|" + (body?["emoji"] as? String ?? ""))
                return reactAnswer.map { answer($0.0, $0.1) }
            }
            if url.path.hasPrefix("/api/agent/") && url.path.hasSuffix("/thread") {
                if r.httpMethod == "POST" {
                    let body = r.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
                    posted.append(body?["text"] as? String ?? "")
                    postedRequests.append(body?["request"] as? String ?? "")
                    postedAttachments.append(body?["attachments"] as? [String] ?? [])
                    postedReplies.append(body?["reply_to"] as? String ?? "")
                    postedRetryOf.append(body?["retry_of"] as? String ?? "")
                    postedCaptions.append(body?["captions"] as? [String: String] ?? [:])
                    if let hook = onPost { onPost = nil; hook() }
                    let next: (Int, String)? = sendQueue.isEmpty ? (200, #"{"delivery":{"state":"placed","at":"2026-10-23T20:00:00.000Z"},"recorded":true}"#) : sendQueue.removeFirst()
                    return next.map { answer($0.0, $0.1) }
                }
                let named = r.value(forHTTPHeaderField: "If-None-Match") ?? ""
                threadReads.append((url.query ?? "", named))
                onThreadRead?()
                if let tag = threadETag {
                    if named == tag { return (Data(), HTTPURLResponse(url: url, statusCode: 304, httpVersion: nil, headerFields: ["ETag": tag])!) }
                    return threadAnswer.map { (Data($0.1.utf8), HTTPURLResponse(url: url, statusCode: $0.0, httpVersion: nil, headerFields: ["Content-Type": "application/json", "ETag": tag])!) }
                }
                return threadAnswer.map { answer($0.0, $0.1) }
            }
            if url.path.hasSuffix("/thread/older") {
                olderAsks.append(url.query ?? "")
                if let hook = onOlder { onOlder = nil; hook() }
                return olderAnswer.map { answer($0.0, $0.1) }
            }
            // kosmos#7864: a link preview's picture comes the same way, recorded with its query (the address it names).
            if url.path == "/api/unfurl/image" {
                attachmentAsks.append(url.path + "?" + (URLComponents(url: url, resolvingAgainstBaseURL: true)?.percentEncodedQuery ?? ""))
                guard let (code, type, body) = attachmentAnswer else { return nil }
                return (body, HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: ["Content-Type": type])!)
            }
            if url.path.hasPrefix("/api/attachment/") {
                attachmentAsks.append(url.path)
                guard let (code, type, body) = attachmentAnswer else { return nil }
                var fields = ["Content-Type": type]
                if let d = attachmentDisposition { fields["Content-Disposition"] = d }
                return (body, HTTPURLResponse(url: url, statusCode: code, httpVersion: nil, headerFields: fields)!)
            }
            if url.path.hasPrefix("/api/agent/") && url.path.hasSuffix("/avatar") {
                if pictureAsPage {
                    return (Data("<html>sign in</html>".utf8), HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "text/html"])!)
                }
                return (pictureBytes, HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "image/png"])!)
            }
            return nil
        }
    }
}

// The loop tests' own folder for opened files (#7016), so no test writes into this Mac's folders.
let testFiles = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-logic-tests-files-\(getpid())", isDirectory: true)
// And for copies of picked files (#7071), a folder apart from it, as in the app (so neither's clearing hides the other's).
let testUploads = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-logic-tests-uploads-\(getpid())", isDirectory: true)
// And for kept agent pictures (#7677), one folder per client under it.
let testAvatars = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-logic-tests-avatars-\(getpid())", isDirectory: true)
// kosmos#7810: and for kept conversations, one folder per client under it.
let testThreads = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-logic-tests-threads-\(getpid())", isDirectory: true)

@MainActor
func boardLoopTests() async {
    defer { try? FileManager.default.removeItem(at: testAvatars) }   // kosmos#7677 review 2: every client's picture folder
    defer { try? FileManager.default.removeItem(at: testThreads) }   // kosmos#7810
    // kosmos#7677: every client keeps pictures in a folder of its own (a fresh one unless `avatars` names one, as a relaunch
    // of the same phone would), never in this Mac's caches folder.
    func make(_ session: String?, kept: String? = nil, avatars: URL? = nil, threads: URL? = nil) -> (BoardClient, FakeBoardWorld, MemoryStore, MemoryStore) {
        let world = FakeBoardWorld()
        let sessions = MemoryStore(session)
        let macs = MemoryStore(kept)
        // One fixed suite, emptied for every case: the runs leave one small plist, never one per run.
        let defaults = UserDefaults(suiteName: "kosmos-board-loop-tests")!
        defaults.removePersistentDomain(forName: "kosmos-board-loop-tests")
        let client = BoardClient(coordinator: coordinator, sessionStore: sessions, macStore: macs, cookies: world.cookies,
                                 env: .init(send: { r in
                                                if r.httpMethod == "POST" { for _ in 0..<world.postYields { await Task.yield() } }
                                                else if r.url?.path.hasSuffix("/thread") == true { for _ in 0..<world.threadYields { await Task.yield() } }
                                                if r.url?.path == "/api/agent-stars", r.httpMethod == "PUT" { for _ in 0..<world.starWriteYields { await Task.yield() } }
                                                else if r.url?.path == "/api/agent-stars", r.httpMethod != "PUT", (!world.starsYields.isEmpty || world.starsUntil != nil) { if !world.starsYields.isEmpty { for _ in 0..<world.starsYields.removeFirst() { await Task.yield() } }; if let until = world.starsUntil { world.starsUntil = nil; for _ in 0..<FakeBoardWorld.HOLD_TURNS { if until() { break }; await Task.yield() } } }
                                                else if r.url?.path == "/v1/account/macs", !world.macsQueue.isEmpty {
                                                    let (n, body) = world.macsQueue.removeFirst()
                                                    _ = world.send(r)   // recorded as asked
                                                    for _ in 0..<n { await Task.yield() }
                                                    world.macsAnswered += 1
                                                    return body.map { (Data($0.utf8), HTTPURLResponse(url: r.url!, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!) }
                                                }
                                                else if r.url?.path == "/api/status" { world.statusStarted += 1; let nth = world.statusStarted; if !world.statusYields.isEmpty { for _ in 0..<world.statusYields.removeFirst() { await Task.yield() } }; if let until = world.statusUntil.removeValue(forKey: nth) { for _ in 0..<FakeBoardWorld.HOLD_TURNS { if until() { break }; await Task.yield() } } }
                                                else if r.url?.path.hasPrefix("/api/attachment/") == true || r.url?.path == "/api/unfurl/image" { world.attachmentStarted.append(r.url!.path); for _ in 0..<world.attachmentYields { await Task.yield() } }
                                                return world.send(r)
                                            },
                                            sleep: { world.clock += $0; await Task.yield() },
                                            now: { world.clock },
                                            defaults: defaults,
                                            files: testFiles,
                                            upload: { r, file in
                                                world.uploadsStarted += 1   // kosmos#7682
                                                var counted = false
                                                for _ in 0..<world.uploadYields {
                                                    // kosmos#7682: a cancelled upload ends here, as URLSession's does,
                                                    // unless this one ignores cancellation (it then answers late).
                                                    if Task.isCancelled && !counted { world.uploadsCancelled += 1; counted = true }
                                                    if Task.isCancelled && !world.uploadIgnoresCancel { return nil }
                                                    await Task.yield()
                                                }
                                                // kosmos#7682 review 2: a file held by name waits until released.
                                                while world.holdUploads.contains(file.lastPathComponent) {
                                                    if Task.isCancelled && !counted { world.uploadsCancelled += 1; counted = true }
                                                    if Task.isCancelled && !world.uploadIgnoresCancel { return nil }
                                                    await Task.yield()
                                                }
                                                return world.upload(r, file)
                                            },
                                            uploads: testUploads,
                                            deviceKey: { world.deviceKey },
                                            avatars: avatars ?? testAvatars.appendingPathComponent(UUID().uuidString, isDirectory: true),
                                            threads: threads ?? testThreads.appendingPathComponent(UUID().uuidString, isDirectory: true)))
        return (client, world, sessions, macs)
    }
    func settle(_ cond: () -> Bool) async -> Bool {
        for _ in 0..<5000 { if cond() { return true }; await Task.yield() }
        return cond()
    }
    func isLive(_ c: BoardClient) -> Bool { if case .live = c.phase { return !c.agents.isEmpty }; return false }
    func keptRecord(_ owner: String, cookie: String) -> String {
        Board.encode(Board.SavedMacSession(name: "Studio", address: "studio.kosmosplus.com", cookie: cookie, owner: Board.owner(of: owner)))!
    }

    section("native board: the spec's tones and order (Mona Lisa, slice 1)")
do {
    func a(_ s: String, _ name: String, state: String, needs: Bool = false, agent: Bool = false, approval: Bool = false) -> Board.Agent {
        Board.Agent(session: s, name: name, role: nil, state: state, task: nil, needsYou: needs, awaitingApproval: approval, reportedByAgent: agent)
    }
    check(Board.tone(a("q", "Q", state: "needs_you", needs: true, agent: true)) == .asked, "Question is asked (gold)")
    check(Board.tone(a("p", "P", state: "needs_you", needs: true, approval: true)) == .needsYou, "Needs permission is needs you (red)")
    check(Board.tone(a("r", "R", state: "rate_limited")) == .needsYou && Board.tone(a("s", "S", state: "stopped")) == .needsYou, "Rate Limit and Not running are needs you")
    check(Board.tone(a("w", "W", state: "working")) == .working && Board.tone(a("i", "I", state: "idle")) == .quiet, "Working is working, Idle is quiet")
    check(Board.tone(a("c", "C", state: "idle", needs: true)) == .needsYou, "a word the table does not list is needs you when the board counts the agent as needing the person")
    check(Board.tone(a("n", "N", state: "something_new")) == .quiet && Board.tone(a("u", "U", state: "unknown")) == .needsYou, "a state the phone does not know yet is quiet; the board's own unknown (Can't tell) is needs you")
    let mixed = [a("i", "Ivy", state: "idle"), a("w", "Wes", state: "working"), a("q", "Quinn", state: "needs_you", needs: true, agent: true), a("p", "Pat", state: "rate_limited")]
    check(Board.sorted(mixed).map(\.session) == ["p", "q", "w", "i"], "needs you and asked first (by name), then working, then quiet")
    let shown = [a("w", "Wes", state: "working"), a("i", "Ivy", state: "idle")]
    let fresh = [a("i", "Ivy", state: "needs_you", needs: true, agent: true), a("w", "Wes", state: "idle"), a("z", "Zed", state: "working"), a("b", "Bo", state: "idle")]
    let kept = Board.keepingOrder(shown, with: fresh)
    check(kept.map(\.session) == ["w", "i", "z", "b"], "a live update keeps the shown order and adds new agents at the end, sorted among themselves")
    check(kept[1].state == "needs_you", "while each kept row takes its new state")
    check(Board.keepingOrder(shown, with: [a("i", "Ivy", state: "idle")]).map(\.session) == ["i"], "an agent that is gone is dropped")
    // #7034: the person's starred agents first, each group in its own order.
    check(Board.sorted(mixed, stars: ["i", "q"]).map(\.session) == ["q", "i", "p", "w"], "starred first, then the rest, each in the tone order")
    check(Board.sorted(mixed, stars: nil).map(\.session) == ["p", "q", "w", "i"] && Board.sorted(mixed, stars: []).map(\.session) == ["p", "q", "w", "i"], "no stars known, or none, change no order")
    check(Board.sorted(mixed, stars: ["nobody"]).map(\.session) == ["p", "q", "w", "i"], "a star for an agent not listed changes no order")
    // kosmos#7684: a list shown under stars is already starred first (every star change re-sorts it, BoardClient.showStars),
    // so the shown list here is too; the starred newcomer "b" must join "i" at the top, not land below "w".
    let shownStarred = [a("i", "Ivy", state: "idle"), a("w", "Wes", state: "working")]
    check(Board.keepingOrder(shownStarred, with: fresh, stars: ["i", "b"]).map(\.session) == ["i", "b", "w", "z"], "kosmos#7684 (Josh 11-03): a starred agent that joins on a live update goes up with the starred rows; each group keeps its order")
    check(Board.keepingOrder(shown, with: fresh, stars: ["nobody"]).map(\.session) == ["w", "i", "z", "b"], "CONTROL: a star for no listed agent moves nothing on a live update")
    check(Board.parseStars(Data(#"{"names":["dana","wes"],"ok":true}"#.utf8)) == ["dana", "wes"], "the stars are read from the board's answer")
    check(Board.parseStars(Data(#"{"names":["dana"],"ok":false}"#.utf8)) == nil, "an answer the board could not read its list for is no stars")
    check(Board.parseStars(Data(#"{"names":"dana","ok":true}"#.utf8)) == nil && Board.parseStars(Data("not json".utf8)) == nil, "nor is one in another shape")
    check(Board.starsRequest(mac: URL(string: "https://studio.kosmosplus.com/")!).url?.absoluteString == "https://studio.kosmosplus.com/api/agent-stars", "from the board's own route")
    check(Board.starsRequest(mac: URL(string: "https://studio.kosmosplus.com/")!).timeoutInterval == Board.starsTimeout && Board.starsTimeout < 15, "and gives up sooner than the session's 15 s, since the list waits for it")
    let mac = URL(string: "https://studio.kosmosplus.com/")!
    check(Board.avatarRequest(mac: mac, session: "dana")?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/dana/avatar", "an agent's picture comes from its Mac")
    check(Board.avatarRequest(mac: mac, session: "../x") == nil && Board.avatarRequest(mac: mac, session: "a/b") == nil, "never for a name outside the agent-name characters")
    // kosmos#7677: when a kept picture is fetched again, and the folder a computer's pictures are kept in.
    do {
        let t0 = Date(timeIntervalSince1970: 1_000_000)
        check(Board.avatarNeedsFetch(keptVer: nil, fetchedAt: nil, ver: "1", now: t0), "nothing kept: fetched")
        check(!Board.avatarNeedsFetch(keptVer: "1", fetchedAt: t0, ver: "1", now: t0.addingTimeInterval(Board.avatarRefresh - 1)), "same version, under a day: not fetched")
        check(Board.avatarNeedsFetch(keptVer: "1", fetchedAt: t0, ver: "1", now: t0.addingTimeInterval(Board.avatarRefresh)), "a day old: fetched")
        check(Board.avatarNeedsFetch(keptVer: "1", fetchedAt: t0, ver: "2", now: t0), "a new version: fetched at once")
        check(Board.avatarNeedsFetch(keptVer: "1", fetchedAt: nil, ver: "1", now: t0), "a version with no fetch time: fetched")
        check(Board.avatarNeedsFetch(keptVer: "1", fetchedAt: t0, ver: "1", now: t0.addingTimeInterval(-60)), "a clock set back before the fetch: fetched")
        check(Board.avatarFolder(address: "Studio.KosmosPlus.com") == "studio.kosmosplus.com", "a computer's folder is its address in lower case")
        check(Board.avatarFolder(address: "../../etc") == ".._.._etc" && Board.avatarFolder(address: "a/b") == "a_b", "no address names a path outside the folder")
        check(Board.avatarFolder(address: "") == "_" && Board.avatarFolder(address: "..") == "_", "an empty or dots-only address gets a folder of its own")
    }
    let pic = Board.parseAgents(Data(#"{"agents":[{"sessionName":"d","name":"D","state":"idle","hasAvatar":true,"avatarVer":3}]}"#.utf8))?.first
    check(pic?.hasAvatar == true && pic?.avatarVer == "3", "the picture flag and version are read from the snapshot")
}

section("muting an agent from the phone (kosmos#11485)")
    do {
        // The row: muted only when the computer says "muted"; absent (an older computer) or anything else is not.
        let rows = Board.parseAgents(Data(#"{"agents":[{"sessionName":"a","name":"A","state":"idle","notify":"muted"},{"sessionName":"b","name":"B","state":"idle"},{"sessionName":"c","name":"C","state":"idle","notify":"all"}]}"#.utf8)) ?? []
        check(rows.map(\.muted) == [true, false, false], "a row is muted only when it says notify muted")
        let mac = URL(string: "https://studio.kosmosplus.com/")!
        let put = Board.muteWriteRequest(mac: mac, name: "wes", muted: true)
        let sent = put?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        check(put?.httpMethod == "PUT" && put?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent-notify" && sent?["name"] as? String == "wes" && sent?["notify"] as? String == "muted",
              "a mute is the desktop's own write: PUT /api/agent-notify { name, notify: muted }")
        let unput = Board.muteWriteRequest(mac: mac, name: "wes", muted: false)
        check((unput?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] })?["notify"] as? String == "all", "an unmute sends notify all")
        check(Board.parseMuted(Data(#"{"muted":["wes"],"ok":true}"#.utf8)) == ["wes"] && Board.parseMuted(Data(#"{"muted":["wes"],"ok":false}"#.utf8)) == nil
              && Board.parseMuted(Data("not json".utf8)) == nil, "the answer's list is read only from an ok answer in its shape")
        check(Board.muteFailure(muted: true, status: 400, data: Data(#"{"error":"too many muted agents"}"#.utf8)).contains("500 agents are muted already")
              && Board.muteFailure(muted: true, status: 500, data: nil).hasPrefix("Notifications cannot be changed right now")
              && Board.muteFailure(muted: false, status: 502, data: nil) == "That agent could not be unmuted. Try again in a moment."
              && Board.muteFailure(muted: true, status: 404, data: nil).hasPrefix("This computer's Kosmos cannot mute an agent yet")
              && Board.muteFailure(muted: true, status: 405, data: nil).hasPrefix("This computer's Kosmos cannot mute an agent yet"),
              "a mute that did not save says why, and asks for a retry only where one can help")
        let (c, w, _, _) = make("kmu1")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"},{"sessionName":"wes","name":"Wes","state":"working"}]}"#)
        c.start()
        let ok = await settle { isLive(c) }
        check(ok && !c.isMuted("wes") && !c.isMuted("dana") && c.canMute, "premise: nobody muted, and there is a computer to save on")
        w.muteWriteAnswer = (200, #"{"muted":["wes"],"ok":true}"#)
        await c.toggleMute("wes")
        check(c.isMuted("wes") && !c.isMuted("dana") && c.muteNote == nil, "a mute pressed on the phone saves and shows, for that agent only")
        check(w.muteWriteBodies.last?.contains("\"notify\":\"muted\"") == true && w.muteWriteBodies.last?.contains("\"name\":\"wes\"") == true, "it sends the agent and the level")
        check(c.agents.first { $0.session == "wes" }?.muted == true && c.isMuted("wes", now: Date().addingTimeInterval(BoardClient.muteHoldSeconds + 1)),
              "the row takes the saved level, so the end of the hold changes nothing on screen")
        check(c.agents.first { $0.session == "dana" }?.muted == false, "CONTROL: another agent's row is not touched")
        // A poll the computer answered before the save lands now (its rows say nothing of wes): the hold keeps the press.
        await c.refreshNow()
        check(c.agents.first { $0.session == "wes" }?.muted == false, "premise: the late poll's row says not muted")
        check(c.isMuted("wes", now: Date().addingTimeInterval(BoardClient.muteHoldSeconds - 1)), "a poll that has not caught up does not undo the press inside the hold")
        check(!c.isMuted("wes", now: Date().addingTimeInterval(BoardClient.muteHoldSeconds + 1)), "after the hold the row decides (CONTROL: that row says not muted)")
        w.muteWriteAnswer = (500, #"{"error":"we could not save that setting"}"#)
        await c.toggleMute("wes")
        check(c.muteNote?.hasPrefix("Notifications cannot be changed right now") == true && c.muteNoteAgent == "wes",
              "an unmute that did not save says why, about that agent")
        check(c.isMuted("wes", now: Date().addingTimeInterval(1)), "and it goes back to muted")
        // A 200 whose list does not have what was pressed is not a quiet success.
        w.muteWriteAnswer = (200, #"{"muted":[],"ok":true}"#)
        await c.toggleMute("dana")
        check(!c.isMuted("dana") && c.muteNote == "That agent could not be muted. Try again in a moment." && c.muteNoteAgent == "dana",
              "a save the computer answered without the agent in its list says it did not mute")
        // The note stays while the list agrees it did not mute (the earlier failed unmute of wes leaves nothing behind)...
        await c.refreshNow()
        check(c.muteNoteAgent == "dana" && c.muteNote != nil, "a list still showing dana not muted keeps the note")
        // ...and goes when a later list shows dana muted after all (the save landed).
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","notify":"muted"},{"sessionName":"wes","name":"Wes","state":"working"}]}"#)
        await c.refreshNow()
        check(c.muteNote == nil && c.muteNoteAgent == nil, "a list showing the level the failed press asked for clears its note")
    }

section("starring from the phone (kosmos#7034)")
    do {
        let mac = URL(string: "https://studio.kosmosplus.com/")!
        let put = Board.starWriteRequest(mac: mac, name: "wes", on: true)
        let sent = put?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
        check(put?.httpMethod == "PUT" && put?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent-stars" && sent?["name"] as? String == "wes" && sent?["on"] as? Bool == true,
              "a star is the board's own write: PUT /api/agent-stars { name, on }")
        check(Board.starFailure(on: true, status: 400, data: Data(#"{"error":"too many starred agents"}"#.utf8)).contains("500 agents are starred already")
              && Board.starFailure(on: true, status: 400, data: Data(#"{"error":"x"}"#.utf8)) == "That agent cannot be starred."
              && Board.starFailure(on: false, status: 500, data: Data(#"{"error":"we could not save that star"}"#.utf8)).hasPrefix("Stars cannot be changed right now")
              && Board.starFailure(on: false, status: 502, data: nil) == "That star could not be removed. Try again in a moment.",
              "a star that did not save says why in the board's words (STAR_MSG), retry only where a retry can help")
        let (c, w, _, _) = make("kst1")
        c.setAgentSort(.name, projects: [:])
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"},{"sessionName":"wes","name":"Wes","state":"working"}]}"#)
        w.starsAnswer = (200, #"{"names":[],"ok":true}"#)
        c.start()
        let ok = await settle { isLive(c) }
        check(ok && c.agents.map(\.session) == ["dana", "wes"] && !c.isStarred("wes"), "premise: nobody starred, Name A to Z")
        w.starWriteAnswer = (200, #"{"names":["wes"],"ok":true}"#)
        await c.toggleStar("wes")
        check(c.isStarred("wes") && c.agents.map(\.session) == ["wes", "dana"] && c.starNote == nil, "a star pressed on the phone saves, and the agent moves to the top at once")
        // kosmos#8706: the press that starred plays a burst on that agent's star only, and only while fresh.
        let pressed = c.starBurst?.at ?? .distantPast
        check(c.burst(for: "wes") != nil && c.burst(for: "wes")?.delay == 0 && c.burst(for: "dana") == nil,
              "a press that stars an agent marks its star for the burst, with no wait by default, and no other agent's")
        check(c.burst(for: "wes")?.fresh(now: pressed.addingTimeInterval(0.05)) == true,
              "a star view drawn just after the press may still start the burst (the control for the check below)")
        check(c.burst(for: "wes")?.fresh(now: pressed.addingTimeInterval(BoardClient.starBurstWindow + 0.05)) == false,
              "a star view built again after the window does not replay the burst (asked when the view would play)")
        check(w.starWriteBodies.last?.contains("\"on\":true") == true && w.starWriteBodies.last?.contains("\"name\":\"wes\"") == true, "it sends the agent and on")
        w.starWriteAnswer = (500, #"{"error":"we could not save that star"}"#)
        await c.toggleStar("wes")
        check(c.isStarred("wes") && c.agents.map(\.session) == ["wes", "dana"] && c.starNote?.hasPrefix("Stars cannot be changed right now") == true,
              "an unstar that did not save goes back, with the board's words why")
        check(c.starBurst == nil, "kosmos#8706: an unstar press (this one fails) clears the burst its star had from the press before")
        w.starWriteAnswer = (200, #"{"names":[],"ok":true}"#)
        await c.toggleStar("wes")
        check(!c.isStarred("wes") && c.agents.map(\.session) == ["dana", "wes"] && c.starNote == nil, "an unstar that saves takes the agent back to its place, and the note goes")
        check(c.starBurst == nil, "kosmos#8706: an unstar plays no burst, and clears the one its star had")
        w.starWriteAnswer = (200, #"{"names":["dana","wes"],"ok":true}"#)
        await c.toggleStar("dana", burstDelay: 0.35)
        check(c.isStarred("wes") && c.isStarred("dana"), "the board's answer decides: a star set elsewhere meanwhile shows too")
        let danaAt = c.burst(for: "dana")?.at ?? .distantPast
        check(c.burst(for: "dana")?.fresh(now: danaAt.addingTimeInterval(0.5)) == true
              && c.burst(for: "dana")?.fresh(now: danaAt.addingTimeInterval(0.35 + BoardClient.starBurstWindow + 0.05)) == false,
              "kosmos#8708: a burst with a wait stays fresh until its wait plus the window, so a view rebuilt during the wait can take it over")
        // kosmos#8708: the ledger the star views share. A view rebuilt during the wait takes the press over, the press
        // starts once, and never again in that place; the other place keeps its own.
        do {
            let first = UUID(), rebuilt = UUID(), header = UUID()
            check(StarBurstsPlayed.schedule(-8708, "row", by: first) && StarBurstsPlayed.schedule(-8708, "row", by: rebuilt),
                  "both the first row view and its rebuild may schedule a press that has not started")
            check(!StarBurstsPlayed.start(-8708, "row", by: first), "the view replaced during the wait does not start it")
            check(StarBurstsPlayed.start(-8708, "row", by: rebuilt), "the view that took it over does")
            check(!StarBurstsPlayed.schedule(-8708, "row", by: UUID()) && !StarBurstsPlayed.start(-8708, "row", by: rebuilt),
                  "a press that has started never starts again in that place")
            check(StarBurstsPlayed.schedule(-8708, "header", by: header) && StarBurstsPlayed.start(-8708, "header", by: header),
                  "the header keeps its own: the row starting a press does not use it up there")
        }
        check(c.burst(for: "dana")?.remaining(now: danaAt) == 0.35 && abs((c.burst(for: "dana")?.remaining(now: danaAt.addingTimeInterval(0.2)) ?? -1) - 0.15) < 0.0001
              && c.burst(for: "dana")?.remaining(now: danaAt.addingTimeInterval(1)) == 0,
              "kosmos#8708: a view scheduling during the wait waits only what is left of it, and none once the burst is due")
        do {   // the owner list keeps the newest 16: an abandoned press does not hold its owner forever
            let v = UUID()
            for i in 0..<20 { _ = StarBurstsPlayed.schedule(-9000 - i, "row", by: v) }
            check(!StarBurstsPlayed.start(-9000, "row", by: v) && StarBurstsPlayed.start(-9019, "row", by: v),
                  "kosmos#8708: an owner from long ago is dropped (its press cannot start), the newest still starts")
        }
        check(c.burst(for: "dana")?.delay == 0.35 && c.burst(for: "wes") == nil,
              "kosmos#8706: a star from the long-press menu carries its wait, and wes, starred by the board's answer, has no burst")
        // Review 1: a pull whose stars read began before a press never undoes the press.
        w.starsAnswer = (200, #"{"names":["dana","wes"],"ok":true}"#)   // the stars as they were when the pull began
        w.starsYields = [400]
        let epochBefore = c.sortEpoch
        let starGets = w.requests.filter { $0 == "GET studio.kosmosplus.com/api/agent-stars" }.count
        async let pull: () = c.refreshNow()
        let inRead = await settle { w.requests.filter { $0 == "GET studio.kosmosplus.com/api/agent-stars" }.count > starGets }
        check(inRead, "premise: the pull's stars read is out (held) before the press")
        w.starWriteAnswer = (200, #"{"names":["dana"],"ok":true}"#)
        await c.toggleStar("wes")
        await pull
        check(!c.isStarred("wes") && c.isStarred("dana"), "a pull that was already reading when wes was unstarred does not put his star back")
        check(c.sortEpoch > epochBefore, "review 1: a star tells Today to re-take its order")
        // Review 1: a failed save puts back only its own agent, never another star the board confirmed meanwhile.
        w.starWriteAnswer = (502, "{}")
        await c.toggleStar("dana")
        check(c.isStarred("dana") && !c.isStarred("wes"), "a failed unstar puts back only that agent")
        // kosmos#8706: a star that did not save leaves no burst behind (the star went back), a fresh press's included.
        w.starWriteAnswer = (502, "{}")
        await c.toggleStar("wes")
        check(!c.isStarred("wes") && c.starBurst == nil, "a star that did not save is not marked for the burst")
        w.starWriteAnswer = (200, #"{"names":["dana"],"ok":true}"#)   // saved, but the board's list leaves wes out
        await c.toggleStar("wes")
        check(!c.isStarred("wes") && c.starBurst == nil, "a star the board answered without that agent is not marked for the burst either")
        c.stop()
    }

    do {
        // Review 2: a pull that begins while a star is still saving never undoes it (its read may predate the save).
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"},{"sessionName":"wes","name":"Wes","state":"working"}]}"#)
        w.starsAnswer = (200, #"{"names":[],"ok":true}"#)
        c.start()
        let ok = await settle { isLive(c) }
        w.starsAnswer = (200, #"{"names":[],"ok":true}"#)   // the board's list before it applied the press
        // The save is out first; the pull begins while it is out; the save ends; only then does the pull's stars read land.
        w.starWriteYields = 60
        w.starWriteAnswer = (200, #"{"names":["wes"],"ok":true}"#)
        async let press: () = c.toggleStar("wes")
        let outNow = await settle { c.starring.contains("wes") }
        check(ok && outNow && c.isStarred("wes"), "premise: the star is out (held) and already shown")
        w.starsYields = [600]
        async let pull: () = c.refreshNow()
        await press
        await pull
        check(c.isStarred("wes"), "review 2: a pull begun while the star was saving does not take it away")
        // Review 3: a computer switch while a save is out leaves nothing pending for the next computer.
        w.starWriteYields = 400
        async let late: () = c.toggleStar("dana")
        let out2 = await settle { c.starring.contains("dana") }
        c.showMac(address: "laptop.kosmosplus.com")
        check(out2 && c.starring.isEmpty, "review 3: switching computers drops a save still out, so the next computer's stars are read")
        await late
        check(c.starring.isEmpty, "and its late answer leaves nothing behind")
        c.stop()
    }

section("native board loop: connecting")
    do {
        // #7034: the list comes starred first; an unreadable answer on a later pull keeps the order; a pull re-reads.
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"},{"sessionName":"wes","name":"Wes","state":"working"}]}"#)
        w.starsAnswer = (200, #"{"names":["wes"],"ok":true}"#)
        c.start()
        let okS = await settle { isLive(c) }
        check(okS && c.agents.map(\.session) == ["wes", "dana"], "a starred agent comes first in the list")
        w.starsAnswer = (200, #"{"names":[],"ok":false}"#)
        await c.refreshNow()
        check(c.agents.map(\.session) == ["wes", "dana"], "a pull while the stars cannot be read keeps the last ones")
        w.starsAnswer = (200, #"{"names":["dana"],"ok":true}"#)
        await c.refreshNow()
        check(c.agents.map(\.session) == ["dana", "wes"], "a pull reads the stars again")
        check(c.shownStars == ["dana"], "Today reads the shown Mac's stars")
        c.stop()
    }
    do {
        // #7034: one Mac's stars never order another's list.
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"},{"sessionName":"wes","name":"Wes","state":"working"}]}"#)
        w.starsAnswer = (200, #"{"names":["wes"],"ok":true}"#)
        c.start()
        let okA = await settle { isLive(c) }
        check(okA && c.agents.map(\.session) == ["wes", "dana"], "CONTROL: the first Mac's star orders its list")
        w.starsAnswer = nil
        w.macsBody = #"{"macs":[{"name":"Office","address":"office.kosmosplus.com","last_seen":100}]}"#
        c.retry()
        let moved = await settle { if case .live(let m) = c.phase { return m.address == "office.kosmosplus.com" }; return false }
        check(moved && c.agents.map(\.session) == ["dana", "wes"], "another Mac whose stars cannot be read is listed without the first Mac's")
        check(c.shownStars == nil, "and Today is not given the first Mac's stars")
        c.stop()
    }
    do {
        // #7034: a sign-out forgets the stars with everything else learned under it.
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"},{"sessionName":"wes","name":"Wes","state":"working"}]}"#)
        w.starsAnswer = (200, #"{"names":["wes"],"ok":true}"#)
        c.start()
        let okF = await settle { isLive(c) }
        check(okF && c.agents.map(\.session) == ["wes", "dana"], "CONTROL: the star orders the list")
        w.starsAnswer = nil
        c.accountChanged(why: "a test account change")
        let back = await settle { isLive(c) }
        check(back && c.agents.map(\.session) == ["dana", "wes"], "after a sign-out, stars that cannot be read are no stars")
        c.stop()
        // kosmos#7416 review 2: an account change (forget, the loop stopped so nothing restarts) keeps no read times.
        let hadRead = !c.heardFrom.isEmpty
        c.accountChanged(why: "a test account change")
        check(hadRead && c.heardFrom.isEmpty, "kosmos#7416: another account starts with no read times (CONTROL: there were some)")
        // kosmos#8055: an account change keeps that a chat was open, but not its agent's name or the kept name on this phone.
        c.chatOpen = (session: "dana", name: "Dana", epoch: 7)
        UserDefaults.standard.set("Dana", forKey: Board.openChatKey)
        c.accountChanged(why: "a test account change")
        check(c.chatOpen?.name == "" && c.chatOpen?.epoch == 7 && UserDefaults.standard.string(forKey: Board.openChatKey) == nil,
              "kosmos#8055: another account's agent name is dropped, the open chat's record kept")
        c.chatOpen = nil
    }
    do {
        // #7034: a read that started before the list now shown never puts its older rows back over it.
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"idle"}]}"#)
        w.starsAnswer = (200, #"{"names":[],"ok":true}"#)
        c.start()
        _ = await settle { isLive(c) }
        let reads = w.requests.filter { $0.hasSuffix("/api/status") }.count
        w.statusQueue = [(200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"needs_you"}]}"#)]
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"}]}"#)
        w.starsYields = [2000]
        await c.refreshNow()
        check(w.requests.filter { $0.hasSuffix("/api/status") }.count >= reads + 2, "CONTROL: a newer read answered while the pull waited for its stars")
        check(c.agents.first?.state == "working", "the pull's older rows are not put back over the newer list")
        c.stop()
    }
    do {
        // #7034: a pull that read nothing leaves no re-sort behind, even when a read already in the air landed meanwhile.
        let (c, w, _, _) = make("kst1")
        c.setAgentSort(.needs, projects: [:])   // kosmos#7421: the re-sort mechanics, under Needs you first
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"},{"sessionName":"wes","name":"Wes","state":"working"}]}"#)
        w.starsAnswer = (200, #"{"names":[],"ok":true}"#)
        c.start()
        _ = await settle { isLive(c) }
        check(c.agents.map(\.session) == ["dana", "wes"], "CONTROL: the list starts by name")
        let epoch = c.sortEpoch
        check(epoch >= 1, "CONTROL: the first list was a re-sort, counted for Today")
        // Wes now needs the person: a re-sort would move him first, a live update keeps him where he is.
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"},{"sessionName":"wes","name":"Wes","state":"needs_you"}]}"#)
        let started = w.statusStarted
        // Status reads take these yields in the order they begin: the read in the air lands at about 1000, the pull's
        // own read answers at once (a 500) and the pull ends when its stars answer, at about 1100; the loop's next read,
        // begun while the pull waited, lands at about 3000, after the pull ended.
        w.statusYields = [1000, 0, 2000]
        let inAir = await settle { w.statusStarted > started }
        w.statusQueue = [(500, "{}")]
        w.starsYields = [1100]
        // kosmos#9869: the yield counts above are only the usual pace. The order itself is held: no stars read answers
        // before the read in the air has landed and the loop's next read (the third begun from here) has begun, and
        // that third read answers only once the pull has ended. Either stars read may be the one that waits: the
        // pull's when it runs ahead (the order that flaked), the third read's own when the pace is the usual one, in
        // which case the read in the air has landed already and nothing waits.
        var pullEnded = false
        w.starsUntil = { c.agents.first(where: { $0.session == "wes" })?.state == "needs_you" && w.statusStarted >= started + 3 }
        w.statusUntil[started + 3] = { pullEnded }
        // Dana is starred meanwhile: the loop read begun during the pull reads that, but its re-sort is withdrawn.
        w.starsAnswer = (200, #"{"names":["dana"],"ok":true}"#)
        await c.refreshNow()
        pullEnded = true
        check(inAir && c.agents.first(where: { $0.session == "wes" })?.state == "needs_you", "CONTROL: the read in the air landed while the pull waited")
        let reads = w.statusStarted
        _ = await settle { w.statusStarted > reads + 2 }
        check(c.agents.map(\.session) == ["dana", "wes"], "the next live updates keep the order: the failed pull left no re-sort")
        check(c.sortEpoch == epoch, "Today is told of no re-sort: neither the read in the air nor the withdrawn one sorted")
        check(c.shownStars == [], "a read whose re-sort was withdrawn takes no new stars, so Today never orders by them alone")
        let starReads = w.requests.filter { $0.hasSuffix("/api/agent-stars") }.count
        let more = w.statusStarted
        _ = await settle { w.statusStarted > more + 2 }
        check(w.requests.filter { $0.hasSuffix("/api/agent-stars") }.count == starReads, "a live update does not read the stars")
        w.starsAnswer = (200, #"{"names":[],"ok":true}"#)
        await c.refreshNow()
        check(c.agents.map(\.session) == ["wes", "dana"], "CONTROL: a pull that reads re-sorts, moving Wes first")
        check(c.sortEpoch == epoch + 1, "and Today is told of exactly that re-sort")
        c.stop()
    }
    do {
        // kosmos#7337: with a device key, every session request carries the gate's proof, signed over exactly
        // gateproof::message (relay crates/tunnel/src/gateproof.rs), and it verifies with the key sent beside it.
        let k = P256.Signing.PrivateKey()
        let (c, w, _, _) = make("kst1")
        w.deviceKey = .software(k)
        w.issuesNonces = true
        c.start()
        let live = await settle { isLive(c) }
        check(live, "a keyed iPhone opens a computer whose gate issues nonces")
        let b = w.sessionBodies.first ?? [:]
        check(b["token"] as? String == "hand" && b["nonce"] as? String == "n1" && b["key"] as? String == SignIn.base64url(k.publicKey.derRepresentation),
              "the session carries the token, the nonce and the key")
        let tokenHash = SignIn.base64url(Data(SHA256.hash(data: Data("hand".utf8))))
        let keyID = SignIn.deviceID(spki: k.publicKey.derRepresentation)
        func verifies(_ text: String) -> Bool {
            guard let sigText = b["sig"] as? String, let sig = Data(base64URLForTests: sigText),
                  let signature = try? P256.Signing.ECDSASignature(rawRepresentation: sig) else { return false }
            return k.publicKey.isValidSignature(signature, for: Data(text.utf8))
        }
        check(verifies("kosmos-gate-v2\nstudio.kosmosplus.com\nn1\n\(tokenHash)\n\(keyID)"), "the signature verifies over the gate's message")
        check(!verifies("kosmos-gate-v2\nother.kosmosplus.com\nn1\n\(tokenHash)\n\(keyID)"), "CONTROL: and not over another computer's")
        c.stop()
        // A hosted box that has just allowed the key answers 409 retry: the iPhone signs again with a NEW nonce and is let in.
        let (c2, w2, _, _) = make("kst1")
        w2.deviceKey = .software(k)
        w2.issuesNonces = true
        w2.sessionQueue = [(409, #"{"retry":true}"#)]
        c2.start()
        let in2 = await settle { isLive(c2) }
        check(in2, "after a 409 retry the iPhone signs again and is let in")
        check(w2.sessionBodies.map { $0["nonce"] as? String ?? "" } == ["n1", "n2"], "each try signs a new nonce: \(w2.sessionBodies.map { $0["nonce"] as? String ?? "" })")
        c2.stop()
        // CONTROL: no key asks for no nonce and sends the token alone, as before #7337.
        let (c3, w3, _, _) = make("kst1")
        w3.issuesNonces = true
        c3.start()
        let in3 = await settle { isLive(c3) }
        check(in3 && w3.count("/_kosmos/nonce") == 0 && w3.sessionBodies.first?.keys.sorted() == ["token"], "CONTROL: with no key, the token alone and no nonce asked")
        c3.stop()
        // Review 1: a nonce that gets no answer, or a 503, is a miss: no session post, and three end at not answering.
        for (label, configure) in [("no answer", { (w: FakeBoardWorld) in w.nonceNoAnswer = true }),
                                   ("a 503", { (w: FakeBoardWorld) in w.nonceStatus = 503 })] {
            let (cm, wm, _, _) = make("kst1")
            wm.deviceKey = .software(k)
            configure(wm)
            cm.start()
            let gone = await settle { cm.phase == .unreachable(mac: "Studio") }
            check(gone && wm.count("/_kosmos/session") == 0, "a nonce with \(label) is a miss: no session sent, and it says not answering (phase \(cm.phase))")
            cm.stop()
        }
        // Review 1: a gate that answers 409 retry for ever, or 503 busy for ever, ends at not answering, not Connecting.
        for (label, code, body) in [("409 retry", 409, #"{"retry":true}"#), ("503 busy", 503, #"{"retry":true}"#)] {
            let (cl, wl, _, _) = make("kst1")
            wl.deviceKey = .software(k)
            wl.issuesNonces = true
            wl.sessionAnswer = (code, body)
            cl.start()
            let stopped = await settle { cl.phase == .unreachable(mac: "Studio") }
            check(stopped, "a gate answering \(label) for ever ends at not answering (phase \(cl.phase))")
            // 409: three misses of six posts each (the first and five re-signs); 503: one post per miss.
            let expected = code == 409 ? 18 : 3
            check(wl.sessionBodies.count == expected, "\(label): \(expected) posts before not answering, not \(wl.sessionBodies.count)")
            cl.stop()
        }
        check(Board.classifySession(status: 409, body: Data(#"{"because":"no"}"#.utf8), waiting: false) == .refused(because: "no"),
              "CONTROL: a 409 without retry is still a refusal")
        // Review 3: a session 429, and a 403 paused or keep, are the gate page's "not taking new sign-ins now" (gate.html):
        // held, with the gate's sentence, never a refusal that asks for fresh handoffs.
        check(Board.classifySession(status: 429, body: Data(#"{"because":"too many waiting"}"#.utf8), waiting: false) == .held(because: "too many waiting"),
              "review 3: a session 429 is held, not refused")
        check(Board.classifySession(status: 403, body: Data(#"{"because":"this computer cannot check sign-ins right now","keep":true}"#.utf8), waiting: false)
              == .held(because: "this computer cannot check sign-ins right now"), "a 403 keep is held (the gate's own body)")
        check(Board.classifySession(status: 403, body: Data(#"{"paused":true}"#.utf8), waiting: false) == .held(because: nil), "a 403 paused is held")
        check(Board.classifySession(status: 403, body: Data(#"{"because":"no"}"#.utf8), waiting: false) == .refused(because: "no"),
              "CONTROL: a plain 403 is still a refusal")
        check(Board.gateSentence("too many waiting") == "Too many waiting." && Board.gateSentence("Done.") == "Done.", "the gate's words read as a sentence")
        check(Board.sessionRequest(mac: URL(string: "https://studio.kosmosplus.com")!, handoffToken: "t").value(forHTTPHeaderField: "User-Agent")?.contains("iPhone") == true
              && Board.nonceRequest(mac: URL(string: "https://studio.kosmosplus.com")!).value(forHTTPHeaderField: "User-Agent")?.contains("iPhone") == true,
              "review 3: the session and nonce requests say iPhone, so the Mac's Allow card names it (gatev2 ua_class)")
        // A held answer ends the connect at once: no fresh handoffs.
        do {
            let (c6, w6, _, _) = make("kst1")
            w6.sessionAnswer = (429, #"{"because":"too many waiting"}"#)
            c6.start()
            let held = await settle { if case .macHeld = c6.phase { return true } else { return false } }
            check(held, "a 429 at the session ends at held (phase \(c6.phase))")
            check(w6.handoffBodies.count == 1 && w6.sessionBodies.count == 1, "held asks for no fresh handoff and posts once (\(w6.handoffBodies.count) handoffs, \(w6.sessionBodies.count) posts)")
            c6.stop()
        }
        // Review 2: a nonce route an older gate refuses with 401 is no nonce route: the token alone, and still let in.
        let (c5, w5, _, _) = make("kst1")
        w5.deviceKey = .software(k)
        w5.nonceStatus = 401
        c5.start()
        let in5 = await settle { isLive(c5) }
        check(in5 && w5.sessionBodies.first?.keys.sorted() == ["token"], "a 401 on the nonce route sends the token alone and is let in")
        c5.stop()
        // Review 2: a long Allow wait with nonces does not end on misses: busy, busy, then pending resets the count.
        let (c6, w6, _, _) = make("kst1")
        w6.deviceKey = .software(k)
        w6.issuesNonces = true
        w6.sessionQueue = [(503, #"{"retry":true}"#), (503, #"{"retry":true}"#), (403, #"{"pending":true,"code":"K7-3M"}"#),
                           (503, #"{"retry":true}"#), (503, #"{"retry":true}"#), (403, #"{"pending":true,"code":"K7-3M"}"#)]
        c6.start()
        let in6 = await settle { isLive(c6) }
        check(in6, "busy answers between Allow polls do not end the wait (phase \(c6.phase))")
        check(w6.sessionBodies.allSatisfy { $0["nonce"] != nil }, "every Allow poll carries a fresh proof")
        c6.stop()
        // An older tunnel with no nonce route (404): the token alone, still let in.
        let (c4, w4, _, _) = make("kst1")
        w4.deviceKey = .software(k)
        c4.start()
        let in4 = await settle { isLive(c4) }
        check(in4 && w4.sessionBodies.first?.keys.sorted() == ["token"], "a gate that issues no nonce gets the token alone, as before")
        c4.stop()
    }
    do {
        // kosmos#4903: a Kosmos cloud machine (hosted in the Mac list) is asked with a fresh handoff, and a step-up
        // refusal says sign in again, naming it, rather than "Kosmos+ did not let this iPhone in".
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Your cloud machine","address":"josh.kosmosplus.com","last_seen":100,"hosted":true}]}"#
        c.start()
        let live = await settle { isLive(c) }
        check(live, "a hosted computer whose fresh handoff is granted opens as any other")
        check(w.handoffBodies.first?["fresh"] as? Bool == true, "the hosted computer is asked with a fresh handoff")
        c.stop()
        let (c2, w2, _, _) = make("kst1")
        w2.macsBody = w.macsBody
        w2.handoffAnswer = (403, #"{"error":"sign in again for this","code":"step_up_required"}"#)
        c2.start()
        let again = await settle { c2.phase == .signInAgain(mac: "Your cloud machine") }
        check(again, "a step-up refusal on a hosted computer says sign in again, naming it (phase: \(c2.phase))")
        check(w2.count("/_kosmos/session") == 0, "and nothing goes to the gate with no handoff")
        c2.stop()
        // CONTROL: a Mac (no hosted field) is asked as before, with no fresh key, and the same 403 stays Kosmos+'s refusal.
        let (c3, w3, _, _) = make("kst1")
        w3.handoffAnswer = w2.handoffAnswer
        c3.start()
        let refused = await settle { c3.phase == .kosmosPlusRefused }
        check(refused, "CONTROL: a Mac's 403 is still Kosmos+ refusing (phase: \(c3.phase))")
        check(!w3.handoffBodies.isEmpty && w3.handoffBodies.first?["address"] != nil && w3.handoffBodies.first?["fresh"] == nil,
              "CONTROL: a Mac is asked with no fresh key")
        c3.stop()
        // Review 4: a key-less phone refused by a cloud machine (the gate's NO_KEY) says sign in again at once: no fresh
        // handoff cures a missing key.
        let noKey = #"{"because":"this browser has not shown the key this computer allowed; sign in again on this browser, and allow it on this computer if it asks"}"#
        let (c4, w4, _, _) = make("kst1")
        w4.macsBody = w.macsBody
        w4.sessionAnswer = (403, noKey)
        c4.start()
        let signAgain = await settle { c4.phase == .signInHere(mac: "Your cloud machine") }
        check(signAgain && w4.handoffBodies.count == 1, "review 5: a hosted refusal of a key-less phone says sign in on this iPhone (not recent) after one handoff (\(w4.handoffBodies.count) asked, phase \(c4.phase))")
        c4.stop()
        // CONTROL: a Mac's same refusal still gets the fresh handoffs it always did.
        let (c7, w7, _, _) = make("kst1")
        w7.sessionAnswer = (403, noKey)
        c7.start()
        let macRefused = await settle { c7.phase == .macRefused(mac: "Studio") }
        check(macRefused && w7.handoffBodies.count > 1, "CONTROL: a Mac refusing still retries fresh handoffs (\(w7.handoffBodies.count) asked)")
        c7.stop()
        // Review 4: an older gate answers the nonce route with its sign-in page (200 HTML): no nonce, the token alone.
        let (c8, w8, _, _) = make("kst1")
        w8.deviceKey = .software(P256.Signing.PrivateKey())
        w8.nonceHTML = true
        c8.start()
        let in8 = await settle { isLive(c8) }
        check(in8 && w8.sessionBodies.first?.keys.sorted() == ["token"], "review 4: an HTML page on the nonce route sends the token alone and is let in")
        c8.stop()
    }
    do {
        let (c, w, _, macs) = make("kst1")
        c.start()
        let ok1 = await settle { isLive(c) }
        check(ok1, "a fresh connect lists the agents")
        check(w.count("/v1/account/macs") == 1 && w.count("/v1/account/handoff") == 1 && w.count("/_kosmos/session") == 1, "by the Mac list, one handoff and one gate session")
        check(Board.usableSaved(macs.value, session: "kst1", coordinator: coordinator)?.cookie == "fresh-1", "and keeps the Mac's session for the next launch")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1", kept: keptRecord("kst1", cookie: "kept"))
        c.start()
        let ok2 = await settle { isLive(c) }
        check(ok2, "a kept Mac session is used at launch")
        check(w.count("/v1/account/handoff") == 0 && w.count("/_kosmos/session") == 0, "without a new sign-in to the Mac")
        c.stop()
    }
    do {
        // The bug review found (iteration 12): the reconnect restored the very record that had just ended.
        let (c, w, _, macs) = make("kst1", kept: keptRecord("kst1", cookie: "kept"))
        w.statusQueue = [(401, "{}")]
        c.start()
        let ok3 = await settle { isLive(c) }
        check(ok3, "a kept session the Mac has ended is replaced and the list comes back")
        check(w.count("/v1/account/handoff") == 1, "by one fresh sign-in, not by restoring the ended record again")
        check(Board.usableSaved(macs.value, session: "kst1", coordinator: coordinator)?.cookie == "fresh-1", "and the new session is the one kept")
        c.stop()
    }

    section("the Kosmos switcher (kosmos#7266 slice C)")
    do {
        // Review 2 (a blocker): the common launch restores the kept session and never ran chooseMac, so the list was empty.
        let (c, w, _, _) = make("kst1", kept: keptRecord("kst1", cookie: "kept"))
        w.macsBody = #"{"macs":[{"name":"Studio","address":"studio.kosmosplus.com","last_seen":300},{"name":"Laptop","address":"laptop.kosmosplus.com","last_seen":100}]}"#
        c.start()
        let listed = await settle { isLive(c) && c.macs.count == 2 }
        check(listed, "a launch from the kept session still lists the account's computers for the switcher")
        check(w.count("/v1/account/handoff") == 0 && w.count("/_kosmos/session") == 0, "without a new sign-in to the Mac")
        c.stop()
    }
    do {
        let (c, w, sessions, _) = make("kst1", kept: keptRecord("kst1", cookie: "kept"))
        w.macsBody = #"{"macs":[{"name":"Studio","address":"studio.kosmosplus.com","last_seen":300},{"name":"Laptop","address":"laptop.kosmosplus.com","last_seen":100,"not_connected":true}]}"#
        w.starsAnswer = (200, #"{"stars":["dana"]}"#)
        c.start()
        let live = await settle { isLive(c) }
        check(live && c.switcherShown == "studio.kosmosplus.com", "on Studio, from its kept session")
        // The kept session skips the Mac list, so a first Try again asks Kosmos+ for it.
        c.retry(); c.retry()
        let listed = await settle { c.macs.count == 2 && isLive(c) }
        check(listed, "the switcher has the account's two computers once Kosmos+ is asked")
        let before = Board.switcherRows(c.macs, shown: c.switcherShown)
        check(before.map(\.name) == ["Laptop", "Studio"] && before.filter(\.shown).map(\.name) == ["Studio"], "Studio checked, Laptop listed")
        let epoch = c.chatEpoch
        let studioReads = w.requests.filter { $0 == "GET studio.kosmosplus.com/api/status" }.count
        c.showMac(address: "studio.kosmosplus.com")
        check(c.chatEpoch == epoch && isLive(c), "choosing the computer already shown does nothing")
        w.sessionNoAnswer = true   // Laptop does not answer
        w.clock += 120   // kosmos#7416 review 3: Studio's earlier list read is over a minute old, so only the switch's counts
        c.showMac(address: "laptop.kosmosplus.com")
        check(c.agents.isEmpty && c.shownMacName == nil && c.chatEpoch > epoch, "a switch clears Studio's list and chats at once")
        check(c.switcherShown == "laptop.kosmosplus.com", "and the switcher checks Laptop while it opens")
        let down = await settle { if case .unreachable = c.phase { return true }; return false }
        check(down && c.phase.macName == "Laptop" && c.failingMacName == "Laptop", "an offline choice says Laptop is not answering, never Studio")
        // kosmos#7416 review 2: a Mac that never let the session in is the failing address too (openSession), its time is
        // the list's, and the not-answering screen asks Kosmos+ for the list again (once a minute at most).
        check(c.failingAddress == "laptop.kosmosplus.com" && c.lastHeard(address: c.failingAddress, name: "Laptop") == 100,
              "kosmos#7416: Laptop, by address, with the list's time (the app never read it)")
        let lists0 = w.count("/v1/account/macs")
        w.macsBody = w.macsBody.replacingOccurrences(of: #""last_seen":100"#, with: #""last_seen":5000"#)
        c.refreshLastSeen()
        _ = await settle { w.count("/v1/account/macs") > lists0 }
        check(w.count("/v1/account/macs") == lists0, "kosmos#7416 review 3: not read again within a minute of the switch's own read")
        w.clock += 61
        c.refreshLastSeen()
        let fresher = await settle { c.lastHeard(address: c.failingAddress, name: "Laptop") == 5000 }
        check(fresher && w.count("/v1/account/macs") == lists0 + 1, "kosmos#7416: the screen reads the list again and says its fresher time")
        c.refreshLastSeen()
        _ = await settle { w.count("/v1/account/macs") > lists0 + 1 }
        check(w.count("/v1/account/macs") == lists0 + 1, "kosmos#7416: and not again within the minute")
        // kosmos#9028: a page opened a computer the list does not have: one fresh list, at once, shared by two who ask together.
        let macs0 = w.macsBody, lists9028 = w.count("/v1/account/macs")
        w.macsBody = w.macsBody.replacingOccurrences(of: #"{"macs":["#, with: #"{"macs":[{"name":"Added","address":"added.kosmosplus.com","last_seen":400},"#)
        check(!c.macs.contains { $0.address == "added.kosmosplus.com" }, "kosmos#9028 CONTROL: not on the list yet")
        async let one: Void = c.rereadMacs()
        async let two: Void = c.rereadMacs()
        _ = await (one, two)
        check(c.macs.contains { $0.address == "added.kosmosplus.com" } && w.count("/v1/account/macs") == lists9028 + 1, "kosmos#9028: on it once the read is awaited, with one read for both")
        w.macsBody = macs0
        await c.rereadMacs()
        check(!c.macs.contains { $0.address == "added.kosmosplus.com" } && w.count("/v1/account/macs") == lists9028 + 2, "kosmos#9028: and asked again the next time")
        // The bug review 1 found: any later start restored Studio's kept session and undid the choice.
        c.retry()
        _ = await settle { if case .unreachable = c.phase { return true }; return false }
        c.start()
        _ = await settle { if case .unreachable = c.phase { return true }; return false }
        check(c.phase.macName == "Laptop" && c.agents.isEmpty && c.switcherShown == "laptop.kosmosplus.com", "a Try again or a return to the app stays on Laptop")
        check(w.requests.filter { $0 == "GET studio.kosmosplus.com/api/status" }.count == studioReads, "and never reads Studio again")
        w.sessionNoAnswer = false
        c.retry()
        let onLaptop = await settle { isLive(c) && c.shownMacName == "Laptop" }
        check(onLaptop, "once Laptop answers, its list shows")
        check(UserDefaults(suiteName: "kosmos-board-loop-tests")!.string(forKey: Board.rememberedMacKey) == "laptop.kosmosplus.com", "and Laptop is remembered for the next launch")
        sessions.value = nil
        c.start()
        check(c.macs.isEmpty && c.switcherShown == nil, "a sign-out clears the switcher")
        c.stop()
    }
    section("kosmos#7416 review 4: the list read again for its time, in order and for the right account")
    do {
        let (c, w, sessions, _) = make("kst1")
        func listed(_ laptop: Int) -> String {
            #"{"macs":[{"name":"Studio","address":"studio.kosmosplus.com","last_seen":300},{"name":"Laptop","address":"laptop.kosmosplus.com","last_seen":\#(laptop)}]}"#
        }
        w.macsBody = listed(100)
        c.start()
        _ = await settle { isLive(c) && c.macs.count == 2 }
        func laptop() -> Double? { c.macs.first { $0.address == "laptop.kosmosplus.com" }?.lastSeen }
        // An older answer never lands over a newer one: the screen's slow read, then the switch's fast one.
        w.clock += 61
        w.sessionNoAnswer = true
        w.macsQueue = [(3000, listed(111)), (0, listed(222))]
        c.refreshLastSeen()
        c.showMac(address: "laptop.kosmosplus.com")
        _ = await settle { w.macsAnswered == 2 }
        let older = await settle { laptop() == 111 }
        check(w.macsAnswered == 2 && !older && laptop() == 222, "the switch's newer list stays when the screen's older read lands after it")
        // A newer read that fails never costs an older good answer.
        _ = await settle { if case .unreachable = c.phase { return true }; return false }
        w.clock += 61
        w.macsQueue = [(3000, listed(333)), (0, nil)]
        c.refreshLastSeen()
        c.showMac(address: "studio.kosmosplus.com")
        let kept = await settle { w.macsAnswered == 4 && laptop() == 333 }
        check(kept, "a newer list read with no answer does not drop the older good one")
        // A read that lands after another account signed in is not shown.
        c.stop()
        w.clock += 61
        w.macsQueue = [(3000, listed(444))]
        c.refreshLastSeen()
        sessions.value = "kst2"
        _ = await settle { w.macsAnswered == 5 }
        let wrong = await settle { laptop() == 444 }
        check(w.macsAnswered == 5 && !wrong, "a list that lands after another account signed in is not shown under the first")
        sessions.value = "kst1"
        // CONTROL: the same slow read for the same account is shown.
        w.clock += 61
        w.macsQueue = [(3000, listed(555))]
        c.refreshLastSeen()
        let shown = await settle { w.macsAnswered == 6 && laptop() == 555 }
        check(shown, "CONTROL: the same slow read for the account still signed in is shown")
        // Review 6: the other order: a switch's slow list read lands after a newer refresh read; the newer list stays,
        // and the switch still opens the computer from its own answer.
        // Review 7: the newer list leaves Laptop out, so the switch opening Laptop proves it picked from its own answer.
        w.clock += 61
        let studioOnly = #"{"macs":[{"name":"Studio","address":"studio.kosmosplus.com","last_seen":777}]}"#
        w.macsQueue = [(3000, listed(666)), (0, studioOnly)]
        c.showMac(address: "laptop.kosmosplus.com")
        _ = await settle { w.macsAnswered >= 6 && w.macsQueue.count == 1 }   // the switch's read has been sent
        c.refreshLastSeen()
        _ = await settle { w.macsAnswered == 8 }
        let reverted = await settle { laptop() == 666 }
        let opened = await settle { c.phase.macName == "Laptop" }
        check(w.macsAnswered == 8 && !reverted && laptop() == nil && c.macs.first?.lastSeen == 777 && opened,
              "a switch's older list never lands over a newer refresh, and the switch still opens its computer from its own answer")
        // Review 7: a refresh already in flight is not sent twice.
        w.clock += 61
        let before = w.count("/v1/account/macs")
        w.macsQueue = [(3000, listed(888))]
        c.refreshLastSeen()
        c.refreshLastSeen()
        _ = await settle { w.macsAnswered == 9 }
        _ = await settle { w.count("/v1/account/macs") > before + 1 }
        check(w.count("/v1/account/macs") == before + 1, "a second refresh while one is in flight sends nothing")
    }

    section("the person's name and picture (kosmos#7266 slice B)")
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Studio","address":"studio.kosmosplus.com","last_seen":300},{"name":"Laptop","address":"laptop.kosmosplus.com","last_seen":100}]}"#
        let face = Data([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
        w.youAnswer = (200, #"{"state":"saved","you":{"name":"Sam Carter","does":"runs the shop"}}"#)
        w.youPictureAnswer = (200, "image/png", face)
        c.start()
        let got = await settle { c.youName == "Sam Carter" && c.youPicture == face }
        check(got, "the shown computer's name and picture are read with its first list")
        let reads = w.count("/api/you/avatar"), names = w.count("/api/you")
        w.youPictureAnswer = (200, "text/html", Data("<html>sign in</html>".utf8))
        w.youAnswer = (200, "<html>sign in</html>")
        for _ in 0..<3 { await c.refreshNow() }
        check(w.count("/api/you/avatar") == reads && w.count("/api/you") == names, "and not on every 5-second read")
        w.clock += Board.youEvery + 1
        await c.refreshNow()
        // No idle settle here: each pass of the poll advances the fake clock 5 s, so idling would pass 30 minutes.
        _ = await settle { w.count("/api/you") > names }
        check(w.count("/api/you") > names, "after 5 minutes the name is read again (\(w.count("/api/you")) after \(names))")
        check(w.count("/api/you/avatar") == reads, "and the picture is not (review 1: every 30 minutes; \(w.count("/api/you/avatar")) after \(reads))")
        check(c.youName == "Sam Carter", "a name read that is the gate's page keeps the name (review 1)")
        w.clock += Board.youPictureEvery + 1
        await c.refreshNow()
        _ = await settle { w.count("/api/you/avatar") > reads }
        _ = await settle { false }
        check(w.count("/api/you/avatar") > reads && c.youPicture == face, "after 30 minutes the picture is read; the gate's page keeps the picture shown")
        w.youPictureAnswer = (204, "text/plain", Data())
        w.youAnswer = (200, #"{"state":"absent","you":null}"#)
        c.showMac(address: "laptop.kosmosplus.com")
        check(c.youName == nil && c.youPicture == nil, "a switch forgets the other computer's person at once")
        let laptop = await settle { isLive(c) && c.shownMacName == "Laptop" }
        _ = await settle { w.requests.contains("GET laptop.kosmosplus.com/api/you/avatar") }
        check(laptop && c.youName == nil && c.youPicture == nil, "a computer with no name or picture shows none (the gear and You)")
        c.stop()
    }
    do {
        // Review 4: a first read that learns nothing (the Mac's startup sign-in window) is tried again after youRetry, not
        // after 5 minutes; the elapsed fake time is checked so a 5-minute re-read cannot pass this.
        let (c, w, _, _) = make("kst1")
        let face = Data([0x89, 0x50, 0x4e, 0x47, 4, 5])
        w.youAnswer = (200, "<html>sign in</html>")
        w.youPictureAnswer = (200, "text/html", Data("<html>sign in</html>".utf8))
        c.start()
        _ = await settle { w.count("/api/you/avatar") > 0 }
        check(c.youName == nil && c.youPicture == nil, "a first read that is the sign-in page shows nothing yet")
        let from = w.clock
        w.youAnswer = (200, #"{"state":"saved","you":{"name":"Sam Carter"}}"#)
        w.youPictureAnswer = (200, "image/png", face)
        let got = await settle { c.youName == "Sam Carter" && c.youPicture == face }
        check(got && w.clock.timeIntervalSince(from) <= Board.youRetry + 10, "both are read again after youRetry plus up to two polls, not 5 minutes later (\(w.clock.timeIntervalSince(from)) s)")
        // The picture alone: a name read that worked, then a picture read that learned nothing, retries the picture by itself.
        let names = w.count("/api/you"), pics = w.count("/api/you/avatar")
        w.youPictureAnswer = (500, "text/plain", Data())
        w.clock += Board.youPictureEvery + 1
        await c.refreshNow()
        _ = await settle { w.count("/api/you/avatar") > pics }
        let mid = w.clock, namesMid = w.count("/api/you")
        w.youPictureAnswer = (200, "image/png", Data([0x89, 0x50, 0x4e, 0x47, 6]))
        let again = await settle { c.youPicture == Data([0x89, 0x50, 0x4e, 0x47, 6]) }
        check(again && w.clock.timeIntervalSince(mid) <= Board.youRetry + 10, "a picture read that failed is retried on its own after youRetry plus up to two polls (\(w.clock.timeIntervalSince(mid)) s)")
        check(w.count("/api/you") == namesMid && namesMid > names, "and the name is not read again with it")
        // Review 5: an older board answers the name read with 404; that is no name, learned, so it is not asked every 30 s.
        // CONTROL first: the same loop with the sign-in page (nothing learned) does ask again, so the loop can see a retry.
        // Each arm on its own client: a read still in flight from one arm would otherwise land in the next.
        func namesAfterRetries(_ answer: (Int, String)) async -> Int {
            let (c, w, _, _) = make("kst1")
            w.youAnswer = answer
            w.youPictureAnswer = (204, "text/plain", Data())
            c.start()
            _ = await settle { isLive(c) && w.count("/api/you") > 0 }
            defer { c.stop() }
            w.clock += Board.youEvery + 1
            let before = w.count("/api/you")
            await c.refreshNow()
            _ = await settle { w.count("/api/you") > before }
            let first = w.count("/api/you"), start = w.clock
            for _ in 0..<2 {
                w.clock += Board.youRetry + 1
                await c.refreshNow()
                // A bounded wait: settle idles through enough 5 s polls to reach the 5-minute re-read itself.
                for _ in 0..<40 where w.count("/api/you") == first { await Task.yield() }
            }
            check(w.clock.timeIntervalSince(start) < Board.youEvery, "#7266 review 5: the retry loop stays inside 5 minutes (\(w.clock.timeIntervalSince(start)) s)")
            return w.count("/api/you") - first
        }
        let signInAgain = await namesAfterRetries((200, "<html>sign in</html>"))
        check(signInAgain > 0, "#7266 review 5: CONTROL: a sign-in page answer is asked again after youRetry (\(signInAgain) more)")
        let olderAgain = await namesAfterRetries((404, "not found"))
        check(olderAgain == 0, "#7266 review 5: a 404 (an older board) is not asked again every 30 s (\(olderAgain) more)")
        do {
            // Review 6: a 404 keeps a name already shown (something other than the board may answer 404).
            let (c, w, _, _) = make("kst1")
            w.youAnswer = (200, #"{"state":"saved","you":{"name":"Sam Carter"}}"#)
            w.youPictureAnswer = (204, "text/plain", Data())
            c.start()
            let named = await settle { c.youName == "Sam Carter" }
            w.youAnswer = (404, "not found")
            let before = w.count("/api/you")
            w.clock += Board.youEvery + 1
            await c.refreshNow()
            _ = await settle { w.count("/api/you") > before }
            for _ in 0..<40 { await Task.yield() }
            check(named && w.count("/api/you") > before && c.youName == "Sam Carter", "#7266 review 6: a 404 read keeps the name shown")
            c.stop()
        }
        c.stop()
    }
    do {
        // Review 1: a sign-out forgets the person too, not only a switch.
        let (c, w, sessions, _) = make("kst1")
        w.youAnswer = (200, #"{"state":"saved","you":{"name":"Sam Carter"}}"#)
        w.youPictureAnswer = (200, "image/png", Data([0x89, 0x50, 0x4e, 0x47, 9]))
        c.start()
        let got = await settle { c.youName == "Sam Carter" && c.youPicture != nil }
        sessions.value = nil
        c.start()
        check(got && c.youName == nil && c.youPicture == nil, "a sign-out forgets the person's name and picture")
        c.stop()
    }

    section("a long conversation opens fast: a small first page, an unchanged poll costs no body, a kept copy (kosmos#7810)")
    do {
        let folder = testThreads.appendingPathComponent("relaunch-7810", isDirectory: true)
        let body = #"{"messages":[{"at":"2026-11-02T20:00:01.000Z","text":"Morning Dana","from":null}],"olderCount":420}"#
        let (c, w, sessions, _) = make("kst1", threads: folder)
        c.start()
        _ = await settle { isLive(c) }
        check(c.keptThread(for: "dana") == nil, "nothing kept before any read")
        w.threadETag = #""t1""#
        w.threadAnswer = (200, body)
        let first = await c.threadRead(for: "dana", tail: Board.threadFirstPage)
        check(w.threadReads.last?.query == "tail=30" && w.threadReads.last?.tag == "", "the first read asks for 30, naming no tag")
        if case .thread = first.read { check(true, "the small page is a conversation") } else { check(false, "the small page is a conversation") }
        check(c.keptThread(for: "dana") == nil, "a small page is never kept (it is not the window the next open shows)")
        // A question with its buttons: the read carries them, the kept copy never does.
        w.threadAnswer = (200, #"{"messages":[{"at":"2026-11-02T20:00:01.000Z","text":"Morning Dana","from":null}],"olderCount":420,"asking":true,"asked":"Proceed?","presence":"on","options":[{"n":1,"label":"Yes"}]}"#)
        if case .thread(let withButtons) = (await c.threadRead(for: "dana")).read { check(withButtons.choices != nil, "CONTROL: the read itself carries the buttons") }
        else { check(false, "CONTROL: the read itself carries the buttons") }
        check(c.keptThread(for: "dana") != nil && c.keptThread(for: "dana")?.choices == nil, "the kept copy never carries a question's buttons")
        // kosmos#8952 slice (c): nor a row's Deny.
        w.threadAnswer = (200, #"{"messages":[{"at":"2026-11-02T20:00:01.000Z","text":"Morning Dana","from":null},{"at":null,"kind":"question","from":"dana","text":"Do you want to proceed?","denyOnly":{"n":3,"label":"No","asked":"tail"}}],"olderCount":420,"asking":true,"presence":"on"}"#)
        if case .thread(let withDeny) = (await c.threadRead(for: "dana")).read {
            check(withDeny.rows.last.flatMap { Board.choices(for: $0, in: withDeny) }?.denyOnly == true, "CONTROL: the read itself carries the Deny")
        } else { check(false, "CONTROL: the read itself carries the Deny") }
        let keptDeny = c.keptThread(for: "dana")
        check(keptDeny != nil && keptDeny!.rows.allSatisfy { $0.denyOnly == nil } && keptDeny!.rows.compactMap { Board.choices(for: $0, in: keptDeny!) }.isEmpty,
              "the kept copy never carries a row's Deny")
        check(keptDeny?.rows.last?.wayThrough == .permission, "a kept cut prompt's row is still a permission row")
        w.threadAnswer = (200, body)
        let full = await c.threadRead(for: "dana")
        check(full.tag == #""t1""#, "the whole window comes with its ETag")
        check(c.keptThread(for: "dana")?.rows.first?.text == "Morning Dana" && c.keptThread(for: "dana")?.olderCount == 420,
              "the whole window is kept on the phone")
        let poll = await c.threadRead(for: "dana", tag: full.tag)
        check(poll.read == .unchanged && w.threadReads.last?.tag == #""t1""#, "a poll naming the tag is told it is unchanged, with no body")
        w.threadETag = #""t2""#
        let changed = await c.threadRead(for: "dana", tag: full.tag)
        if case .thread = changed.read { check(changed.tag == #""t2""#, "a changed conversation comes whole, with its new tag") }
        else { check(false, "a changed conversation comes whole") }
        c.stop()
        // Another launch of the same phone, same account and computer: the kept copy is there before any read.
        let (c2, w2, _, _) = make("kst1", threads: folder)
        c2.start()
        _ = await settle { isLive(c2) }
        let readsBefore = w2.threadReads.count
        check(c2.keptThread(for: "dana")?.rows.first?.text == "Morning Dana" && w2.threadReads.count == readsBefore,
              "the next launch draws the kept conversation without asking the Mac")
        check(c2.keptThread(for: "../status") == nil, "a name the app does not accept reads nothing kept")
        c2.stop()
        // Another computer chosen while a whole window is on its way: the switch removes what was kept, and the read
        // that lands after it keeps nothing (it is the computer before's). Removing the epoch guard fails this.
        let (c4, w4, _, _) = make("kst1", threads: folder)
        c4.start()
        _ = await settle { isLive(c4) }
        w4.threadAnswer = (200, body)
        w4.onThreadRead = { c4.showMac(address: "elsewhere.kosmosplus.com") }
        if case .thread = (await c4.threadRead(for: "dana")).read { check(true, "CONTROL: the read in flight still answered") }
        else { check(false, "CONTROL: the read in flight still answered") }
        let afterSwitch = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        check(afterSwitch.isEmpty, "a read landing after another computer was chosen keeps nothing: \(afterSwitch)")
        c4.stop()
        // Two whole reads on their way: the one asked first lands last and is not kept over the newer one.
        let (c6, w6, _, _) = make("kst1", threads: testThreads.appendingPathComponent("order-7810", isDirectory: true))
        c6.start()
        _ = await settle { isLive(c6) }
        let older = #"{"messages":[{"at":"2026-11-02T20:00:01.000Z","text":"Older read","from":null}],"olderCount":0}"#
        let newer = #"{"messages":[{"at":"2026-11-02T20:00:02.000Z","text":"Newer read","from":null}],"olderCount":0}"#
        w6.threadAnswer = (200, older)
        var second: Task<(read: Board.ThreadRead, tag: String?), Never>? = nil
        w6.onThreadRead = {
            w6.onThreadRead = nil
            w6.threadAnswer = (200, newer)
            second = Task { await c6.threadRead(for: "dana") }
        }
        w6.threadYields = 20
        let firstAsked = Task { await c6.threadRead(for: "dana") }
        _ = await settle { second != nil }
        _ = await second?.value
        _ = await firstAsked.value
        check(c6.keptThread(for: "dana")?.rows.first?.text == "Newer read", "the read asked last is the one kept, whatever order they land in")
        c6.stop()
        // Kept again for the account checks below.
        let (c5, w5, _, _) = make("kst1", threads: folder)
        c5.start()
        _ = await settle { isLive(c5) }
        w5.threadAnswer = (200, body)
        _ = await c5.threadRead(for: "dana")
        check(c5.keptThread(for: "dana") != nil, "CONTROL: kept again with no switch")
        c5.stop()
        // Another account on the same phone never sees it, and a sign-out removes it.
        let (c3, _, _, _) = make("kst-other", threads: folder)
        c3.start()
        _ = await settle { isLive(c3) }
        check(c3.keptThread(for: "dana") == nil, "another account's phone shows nothing kept under the first account")
        c3.stop()
        // A sign-out (accountChanged) removes it.
        sessions.value = nil
        c.accountChanged(why: "a test account change")
        let left = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        check(left.isEmpty, "a sign-out leaves no kept conversation on the phone: \(left)")
        c.stop()
    }

    section("every request to the computer says it is the board's own; Kosmos+ itself is left alone (kosmos#7075)")
    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        _ = await c.thread(for: "dana")
        await c.post("hello", to: dana)
        let file = testFiles.appendingPathComponent("fs-7075.txt")
        try? FileManager.default.createDirectory(at: testFiles, withIntermediateDirectories: true)
        try? Data("x".utf8).write(to: file)
        await c.attach(.file(file), epoch: c.chatEpoch, to: dana)
        let toMac = w.fetchSites.filter { $0.0.contains(" studio.kosmosplus.com/") }
        let toCoordinator = w.fetchSites.filter { $0.0.contains(" " + (coordinator.host ?? "") + "/") }
        check(toMac.count >= 4 && toMac.allSatisfy { $0.1 == "same-origin" }, "the gate, status, chat read, send and upload all say same-origin: \(toMac.filter { $0.1 != "same-origin" }.map(\.0))")
        check(toMac.contains { $0.0.hasSuffix("/_kosmos/session") } && toMac.contains { $0.0.hasSuffix("/attachment") }, "premise: the sign-in to the computer and an upload were among them")
        check(!toCoordinator.isEmpty && toCoordinator.allSatisfy { $0.1.isEmpty }, "requests to Kosmos+ itself carry none")
        c.stop()
    }
    check(Board.forMac(URLRequest(url: URL(string: "https://LOGIN.kosmosplus.com/v1/x")!), coordinator: URL(string: "https://login.kosmosplus.com")!)
            .value(forHTTPHeaderField: "Sec-Fetch-Site") == nil, "the coordinator is matched without regard to case")

    section("native chat: a reply and a reaction through the client, against a fake Mac (kosmos#7083)")
    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        w.sendQueue = [(409, #"{"error":"Dana is at its trust prompt"}"#), (200, #"{"delivery":{"state":"placed","at":"2026-10-24T11:00:00.000Z"},"recorded":true}"#)]
        await c.post("yes", replyTo: "2026-10-24T10:00:00.000Z", to: dana)
        check(w.postedReplies.last == "2026-10-24T10:00:00.000Z" && c.pending["dana"]?.last?.replyTo == "2026-10-24T10:00:00.000Z",
              "a reply posts its reply_to, and the bubble keeps it")
        await c.retry(c.pending["dana"]!.last!.id, to: dana)
        check(w.postedReplies.suffix(2) == ["2026-10-24T10:00:00.000Z", "2026-10-24T10:00:00.000Z"], "a retry sends the same reply_to")
        // The Mac refuses a reply whose original has gone: "Send as a new message" sends it without one.
        w.sendQueue = [(409, #"{"error":"That message is no longer in this conversation."}"#), (200, #"{"delivery":{"state":"placed","at":"2026-10-24T11:01:00.000Z"},"recorded":true}"#)]
        await c.post("about that", replyTo: "2026-10-20T09:00:00.000Z", to: dana)
        let stale = c.pending["dana"]!.last!
        check(stale.failed && stale.replyTo == "2026-10-20T09:00:00.000Z", "premise: the stale reply failed and keeps its reply_to")
        let before = w.posted.count
        // Dana stopped: the retry does not go, and the reply stays on the bubble.
        let wasStatus = w.statusDefault
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"stopped","running":false}]}"#)
        await c.refreshNow()
        check(!c.isRunning(dana), "premise: Dana is not running now")
        await c.retryWithoutReply(stale.id, to: dana)
        check(w.posted.count == before && c.pending["dana"]?.first(where: { $0.id == stale.id })?.replyTo == "2026-10-20T09:00:00.000Z",
              "a retry that does not go (the agent stopped) keeps the reply")
        w.statusDefault = wasStatus
        await c.refreshNow()
        await c.retryWithoutReply(stale.id, to: dana)
        check(w.postedReplies.last == "" && w.posted.last == "about that", "Send as a new message: the same words, with no reply_to")
        // kosmos#7136: a reply that failed is not offered again (the board's rule; the Mac refuses retry_of on a reply).
        var lostReply = Board.ChatRow(id: "lr", atRaw: "T8", at: nil, text: "still yes", who: .person, notSent: Board.failedWords,
                                      resendable: true, retryable: true)
        lostReply.replyTo = "2026-10-24T10:00:00.000Z"
        let postsBeforeReply = w.posted.count
        let replyAgain = await c.sendAgain(lostReply, newestMineAt: nil, to: dana)
        check(replyAgain == nil && w.posted.count == postsBeforeReply, "a failed reply is not sent again, as on the board")
        w.reactAnswer = (200, #"{"ok":true,"op":"add","emoji":"x","at":"T1","reactions":[{"emoji":"x","count":1,"who":["you"],"mine":true}]}"#)
        let r = await c.react("x", at: "T1", to: dana)
        check(r == .reacted(at: "T1", pills: [Board.ChatReaction(emoji: "x", count: 1, mine: true)]) && w.reacted.last == "T1|x",
              "a reaction goes to the agent's thread/react and comes back with the pills")
        c.stop()
    }

    section("native chat: adding files and sending them, against a fake Mac (kosmos#7071)")
    do {
        // A copy an earlier run never finished sending (the app was closed mid-upload).
        let stale = testUploads.appendingPathComponent("earlier-run", isDirectory: true)
        try? FileManager.default.createDirectory(at: stale, withIntermediateDirectories: true)
        try? Data("half sent".utf8).write(to: stale.appendingPathComponent("deck.pdf"))
        let staleWritten = FileManager.default.fileExists(atPath: stale.appendingPathComponent("deck.pdf").path)
        let (c, w, _, _) = make("kst1")
        check(staleWritten && !FileManager.default.fileExists(atPath: stale.path), "a copy left by an earlier run is removed at launch")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        let uploadsRoot = testUploads
        func pending() -> [Board.PendingSend] { c.pending["dana"] ?? [] }
        func attached() -> [Board.Attached] { c.attached["dana"] ?? [] }
        func leftOver() -> [String] { (try? FileManager.default.contentsOfDirectory(atPath: uploadsRoot.path)) ?? [] }
        func picked(_ name: String, _ bytes: String = "bytes") -> URL {
            let folder = testFiles.appendingPathComponent("picked-\(UUID().uuidString)", isDirectory: true)
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent(name)
            try? Data(bytes.utf8).write(to: file)
            return file
        }
        func add(_ url: URL) async { await c.attach(.file(url), epoch: c.chatEpoch, to: dana) }

        let a = picked("deck.pdf", "%PDF-1.4 deck")
        await add(a)
        check(w.uploads.count == 1 && w.uploads[0].path == "/api/agent/dana/attachment" && w.uploads[0].type == "application/pdf"
              && w.uploads[0].name == "deck.pdf" && w.uploads[0].bytes == Data("%PDF-1.4 deck".utf8),
              "a picked file goes up at once: the agent's route, its type from its name, its name and its bytes")
        check(w.uploadSizes == [String(Data("%PDF-1.4 deck".utf8).count)], "kosmos#9016: and says its size, the bytes it carries")
        check(attached().map(\.name) == ["deck.pdf"] && c.uploading["dana"] == 0, "and waits on the composer")
        check(FileManager.default.fileExists(atPath: a.path), "the person's own file is never removed (the client sends a copy)")
        check(w.uploads[0].file.hasPrefix(uploadsRoot.standardizedFileURL.path + "/") && w.uploads[0].file != a.standardizedFileURL.path,
              "what was sent is the client's copy, in the app's uploads folder (control for the checks that it is gone)")
        check(leftOver().isEmpty, "and the copy, with its folder, is gone once sent")

        w.uploadQueue = [(413, #"{"error":"that file is over 100 MB"}"#)]
        await add(picked("big.mov"))
        check(attached().count == 1 && c.attachLine["dana"] == "that file is over 100 MB", "a refused file is not added, and the line says the Mac's words")
        check(leftOver().isEmpty, "its copy is removed too")

        // Too large: refused before any copy or byte is sent (a sparse file, so the test writes nothing large).
        let huge = picked("huge.mov")
        if let h = try? FileHandle(forWritingTo: huge) { try? h.truncate(atOffset: UInt64(Board.maxFileBytes + 1)); try? h.close() }
        let uploadsBefore = w.uploads.count
        await add(huge)
        check(w.uploads.count == uploadsBefore && c.attachLine["dana"] == "That file is over 100 MB, which is the most a message can carry." && leftOver().isEmpty,
              "too large: refused before it is copied or sent")

        // A folder (a package from Files): said plainly, never sent as a failed upload.
        let folderPick = testFiles.appendingPathComponent("Report.pages", isDirectory: true)
        try? FileManager.default.createDirectory(at: folderPick, withIntermediateDirectories: true)
        await add(folderPick)
        check(w.uploads.count == uploadsBefore && c.attachLine["dana"] == "Report.pages is a folder, so it cannot go in a message. Add the files inside it, or a zip of it.",
              "a folder is refused with its own sentence")

        // A photo: its name and bytes from the picker.
        await c.attach(.photo(load: { ("Photo 2026-10-24 at 18.30.05.jpg", Data([0xFF, 0xD8, 0xFF, 0xE0])) }), epoch: c.chatEpoch, to: dana)
        check(w.uploads.last?.type == "image/jpeg" && w.uploads.last?.name == "Photo%202026-10-24%20at%2018.30.05.jpg" && w.uploads.last?.bytes == Data([0xFF, 0xD8, 0xFF, 0xE0]),
              "a photo goes up as a JPEG under its own name")
        check(w.uploadMarks.last == "", "kosmos#10471: a plain photo names no photo it marks (control)")
        // kosmos#10471: a marked copy names the waiting photo it was drawn on; the same count and path as any photo.
        let markedOf = attached().last?.id ?? ""
        let markedId = await c.attach(.photo(load: { (Board.markedName("Photo 2026-10-24 at 18.30.05.jpg"), Data([0xFF, 0xD8, 0xFF, 0xE0])) }),
                                      epoch: c.chatEpoch, to: dana, marks: markedOf)
        check(Board.isAttachmentId(markedOf) && w.uploadMarks.last == markedOf && w.uploads.last?.name == "Photo%202026-10-24%20at%2018.30.05%20(marked).jpg",
              "kosmos#10471: the marked copy names the photo it marks, under the marked name")
        if let markedId { c.unattach(markedId, for: "dana") }
        check(attached().count == 2 && c.attachLine["dana"] == "Report.pages is a folder, so it cannot go in a message. Add the files inside it, or a zip of it.",
              "a refusal stays while the next file goes up (the screen clears the line once per pick)")
        c.attachLine["dana"] = nil
        await c.attach(.photo(load: { nil }), epoch: c.chatEpoch, to: dana)
        check(c.attachLine["dana"] == "We could not read that photo." && c.uploading["dana"] == 0, "a photo that cannot be read is said, and nothing waits")
        check(c.attachedPreviews[attached()[1].id] == nil, "kosmos#7944: bytes that are not a readable picture keep no copy (a plain chip)")
        c.unattach(attached()[1].id, for: "dana")
        check(attached().map(\.name) == ["deck.pdf"], "the x takes one off the composer")

        // kosmos#9923 (review 6): a pasted file, in a folder of its own as PastedFile.load leaves it. It goes up as a picked
        // file does, and its folder goes once it is read; a refused one says its own words and sends nothing.
        do {
            let folder = testFiles.appendingPathComponent("pasted-9923", isDirectory: true)
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let pasted = folder.appendingPathComponent("Contract.pdf")
            try? Data("%PDF-1.4 contract".utf8).write(to: pasted)
            check(FileManager.default.fileExists(atPath: pasted.path), "premise: the pasted file is there before it is added")
            let before = w.uploads.count
            await c.attach(.pasted(load: { .success(pasted) }), epoch: c.chatEpoch, to: dana)
            check(w.uploads.count == before + 1 && w.uploads.last?.name == "Contract.pdf" && w.uploads.last?.type == "application/pdf"
                  && w.uploads.last?.bytes == Data("%PDF-1.4 contract".utf8), "a pasted file goes up under its name, its type from it, with its bytes")
            check(!FileManager.default.fileExists(atPath: folder.path), "and the pasted file's own folder is gone once it is read")
            check(leftOver().isEmpty && attached().map(\.name) == ["deck.pdf", "Contract.pdf"], "the client's copy is gone too, and it waits on the composer")
            c.unattach(attached()[1].id, for: "dana")
            c.attachLine["dana"] = nil
            await c.attach(.pasted(load: { .failure(Board.PasteRefusal(line: "We could not read what was copied.")) }), epoch: c.chatEpoch, to: dana)
            check(c.attachLine["dana"] == "We could not read what was copied." && c.uploading["dana"] == 0 && w.uploads.count == before + 1,
                  "a paste that could not be read says its own words (never photo), sends nothing, and nothing waits")
            c.attachLine["dana"] = nil
        }

        // kosmos#9923 (review 7): Board.loadPasted and removeUnsent, with real item providers.
        do {
            let root = testFiles.appendingPathComponent("paste-root-9923", isDirectory: true)
            func folders() -> [String] { ((try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []).filter { $0.hasPrefix("pasted-") } }
            let bytes = Data("%PDF-1.4 pasted".utf8)
            let ok = await Board.loadPasted(NSItemProvider(item: bytes as NSData, typeIdentifier: "com.adobe.pdf"), as: "com.adobe.pdf",
                                            name: "Contract.pdf", root: root, unreadable: "could not read")
            if case .success(let url) = ok {
                check(url.lastPathComponent == "Contract.pdf" && url.deletingLastPathComponent().deletingLastPathComponent().standardizedFileURL == root.standardizedFileURL
                      && (try? Data(contentsOf: url)) == bytes, "a pasted item lands under its name, in a folder of its own under the uploads folder, with its bytes")
            } else { check(false, "a pasted PDF was not read: \(ok)") }
            check(folders().count == 1, "one folder for the one item")
            let none = await Board.loadPasted(NSItemProvider(item: bytes as NSData, typeIdentifier: "com.adobe.pdf"), as: "public.png",
                                              name: "Nothing.png", root: root, unreadable: "could not read")
            check(none == .failure(Board.PasteRefusal(line: "could not read")) && folders().count == 1, "a type the item does not have: its own words, and no folder left")
            let big = await Board.loadPasted(NSItemProvider(item: bytes as NSData, typeIdentifier: "com.adobe.pdf"), as: "com.adobe.pdf",
                                             name: "Big.pdf", root: root, unreadable: "could not read", sizeOf: { _ in Board.maxFileBytes + 1 })
            check(big == .failure(Board.PasteRefusal(line: "That file is over 100 MB, which is the most a message can carry.")) && folders().count == 1,
                  "over 100 MB: the limit's words, never could not read, and nothing copied")
            // Review 8: the copying app names the item. A name that climbs out of its folder stays in it, and one with a
            // slash is still read, never "could not read".
            for given in ["../escape.pdf", "a/b.pdf"] {
                let r = await Board.loadPasted(NSItemProvider(item: bytes as NSData, typeIdentifier: "com.adobe.pdf"), as: "com.adobe.pdf",
                                               name: given, root: root, unreadable: "could not read")
                if case .success(let url) = r {
                    check(url.deletingLastPathComponent().deletingLastPathComponent().standardizedFileURL == root.standardizedFileURL
                          && url.deletingLastPathComponent().lastPathComponent.hasPrefix("pasted-") && !url.lastPathComponent.contains("/"),
                          "a pasted item named \(given) is written inside its own folder, as \(url.lastPathComponent)")
                    await Board.removeUnsent([Task { r }])
                } else { check(false, "a pasted item named \(given) was not read: \(r)") }
            }
            check(folders().count == 1 && FileManager.default.fileExists(atPath: root.path), "and removing it took only its own folder, never the uploads folder")
            let unsent = Task { ok }
            await Board.removeUnsent([unsent, Task { none }])
            check(folders().isEmpty, "the folder of an item never taken is removed once the adds end")
        }

        // kosmos#7944: a real photo keeps a small copy for the composer while it waits, and only while it waits.
        func realJPEG() -> Data {
            let ctx = CGContext(data: nil, width: 2400, height: 1800, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
            ctx.setFillColor(CGColor(red: 0.6, green: 0.45, blue: 0.1, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: 2400, height: 1800))
            let out = NSMutableData(); let d = CGImageDestinationCreateWithData(out, "public.jpeg" as CFString, 1, nil)!
            CGImageDestinationAddImage(d, ctx.makeImage()!, nil); _ = CGImageDestinationFinalize(d); return out as Data
        }
        var atCopy: (onItsWay: Int, waiting: Int)?
        c.beforePictureCopy = { atCopy = (c.uploading["dana", default: 0], c.attached["dana"]?.count ?? 0) }
        await c.attach(.photo(load: { ("Photo 2026-11-04 at 08.27.39.jpg", realJPEG()) }), epoch: c.chatEpoch, to: dana)
        c.beforePictureCopy = nil
        check(atCopy.map { $0.onItsWay == 0 && $0.waiting == 2 } == true,
              "kosmos#7944 review 5: when the copy starts the photo is on the composer and no longer counted as on its way (\(String(describing: atCopy)))")
        let kept = attached().last!.id
        check(attached().count == 2 && (c.attachedPreviews[kept]?.large.count ?? 0) > 0, "a real photo waiting on the composer keeps a copy to show")
        if let small = c.attachedPreviews[kept]?.small, let src = CGImageSourceCreateWithData(small as CFData, nil),
           let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] {
            let w = props[kCGImagePropertyPixelWidth] as? Int ?? 0, h = props[kCGImagePropertyPixelHeight] as? Int ?? 0
            check(max(w, h) == Board.attachThumbnailMaxPixels && min(w, h) >= 168, "and a small one for its square: 336 px long, at least 168 short (\(w)x\(h))")
        } else {
            check(false, "and a small one for its square: 336 px long, at least 168 short (none kept)")
        }
        check(c.attachedPreviews[attached()[0].id] == nil, "CONTROL: the PDF beside it keeps none")
        c.unattach(kept, for: "dana")
        check(c.attachedPreviews.isEmpty, "the x (or Remove) drops the copy with the file")

        // kosmos#7944 review 3: the copy is made after the file is on the composer, and kept only if it still waits there.
        let latePicture = Board.AttachedPicture(large: realJPEG(), small: realJPEG())
        c.keepPicture(latePicture, for: kept, epoch: c.chatEpoch)
        check(c.attachedPreviews.isEmpty, "a copy that finishes after its file was taken off is not kept")
        c.keepPicture(latePicture, for: attached()[0].id, epoch: c.chatEpoch - 1)
        check(c.attachedPreviews.isEmpty, "nor one from before another account or computer")
        c.keepPicture(latePicture, for: attached()[0].id, epoch: c.chatEpoch)
        check(c.attachedPreviews[attached()[0].id] != nil, "CONTROL: a file still waiting, same chats, keeps it")

        // Sent with no words: the names are the words, the ids ride along, and the composer is free again.
        let deckId = attached()[0].id
        await c.post("  ", files: attached(), to: dana)
        check(w.posted.last == "deck.pdf" && w.postedAttachments.last == [deckId], "files with no words: their names as the words, and their ids")
        check(attached().isEmpty && pending().last?.files.map(\.id) == [deckId], "the files leave the composer and ride the bubble")
        await c.attach(.photo(load: { ("Photo 2026-11-04 at 08.35.32.jpg", realJPEG()) }), epoch: c.chatEpoch, to: dana)
        check(c.attachedPreviews.count == 1, "kosmos#7944: a second photo keeps its copy")
        let photoOnly = attached()
        await c.post("", files: photoOnly, to: dana)
        check(attached().isEmpty && c.attachedPreviews.isEmpty, "kosmos#7944: sending it drops the copy (it left the composer)")

        // A failed send keeps its files on the bubble, and the retry sends them again.
        await add(picked("shot.png"))
        let shot = attached()
        w.sendQueue = [(409, #"{"error":"Dana is at its trust prompt"}"#), (200, #"{"delivery":{"state":"placed","at":"2026-10-23T21:00:00.000Z"},"recorded":true}"#)]
        await c.post("look at this", files: shot, to: dana)
        check(pending().last?.failed == true && pending().last?.files == shot, "a refused send keeps its files")
        await c.retry(pending().last!.id, to: dana)
        check(w.postedAttachments.suffix(2) == [shot.map(\.id), shot.map(\.id)] && w.posted.last == "look at this",
              "the retry sends the same words and the same files")
        check(w.postedCaptions.suffix(2) == [[:], [:]], "kosmos#10470: files with no caption send no captions")
        // kosmos#10470: a caption written on a waiting file goes with the send, and with its retry.
        await add(picked("hinge.png"))
        if let waiting = attached().first { c.caption("the cracked hinge", on: waiting.id, for: "dana") }
        let hinged = attached()
        w.sendQueue = [(409, #"{"error":"Dana is at its trust prompt"}"#), (200, #"{"delivery":{"state":"placed","at":"2026-10-23T21:05:00.000Z"},"recorded":true}"#)]
        await c.post("which part?", files: hinged, to: dana)
        await c.retry(pending().last!.id, to: dana)
        let hingeCaption = Dictionary(uniqueKeysWithValues: hinged.map { ($0.id, "the cracked hinge") })
        check(hinged.count == 1 && w.postedCaptions.suffix(2) == [hingeCaption, hingeCaption] && w.posted.last == "which part?",
              "kosmos#10470: the send and its retry carry the caption under its file's id")

        // Ten waiting: the eleventh is refused before it is sent.
        for i in 0..<10 { await add(picked("f\(i).txt")) }
        let tenth = w.uploads.count
        await add(picked("f10.txt"))
        check(attached().count == 10 && w.uploads.count == tenth && c.attachLine["dana"] == "A message can carry 10 files; send these first.",
              "an eleventh file is refused, and nothing is sent")
        for f in attached().dropFirst() { c.unattach(f.id, for: "dana") }

        // A send with the composer's files waits while another file is on its way; one sent again from a row does not.
        w.uploadYields = 50
        let going = Task { await add(picked("slow.pdf")) }
        _ = await settle { c.uploading["dana"] == 1 }
        let postsBefore = w.posted.count
        let sentWithChips = await c.post("now", files: attached(), to: dana)
        check(!sentWithChips && w.posted.count == postsBefore && attached().count == 1, "the composer's files are not sent while another is still going up")
        let wordsOnly = await c.post("words only", to: dana)
        check(wordsOnly && w.posted.last == "words only", "words alone still go, as on the board")
        // kosmos#7136: a failed message with a file is not offered again (the board's rule; retry_of takes words only).
        var lost = Board.ChatRow(id: "y", atRaw: "T9", at: nil, text: "deck.pdf", who: .person, notSent: Board.failedWords,
                                 resendable: true, retryable: true)
        lost.attachments = [Board.Attachment(id: deckId, name: "deck.pdf", type: "application/pdf", size: 13, kind: "pdf",
                                             url: "/api/attachment/" + deckId, preview: nil)]
        let postsBeforeLost = w.posted.count
        let lostAgain = await c.sendAgain(lost, newestMineAt: nil, to: dana)
        check(lostAgain == nil && w.posted.count == postsBeforeLost, "a failed message with a file is not sent again, as on the board")
        await going.value
        w.uploadYields = 0
        check(attached().map(\.name) == ["f0.txt", "slow.pdf"] && c.uploading["dana"] == 0, "and the file that was going up lands on the composer")

        // Another account meanwhile: an upload that answers late adds nothing, and a pick made before is never sent.
        w.uploadYields = 50
        let before = c.chatEpoch
        let late = Task { await add(picked("late.pdf")) }
        _ = await settle { c.uploading["dana"] == 1 }
        c.accountChanged(why: "a test account change")
        await late.value
        w.uploadYields = 0
        check(c.attached.isEmpty && c.uploading.isEmpty && c.attachLine.isEmpty, "a sign-out drops the waiting files, and a late answer adds nothing")
        let afterSignOut = w.uploads.count
        await c.attach(.file(picked("queued.pdf")), epoch: before, to: dana)
        check(w.uploads.count == afterSignOut && c.attached.isEmpty && (c.uploading["dana"] ?? 0) == 0,
              "a pick from before the sign-out is never sent under the new one, and leaves nothing counted as on its way")
        check(leftOver().isEmpty, "and no copy is left on the phone")
        c.stop()
    }

    final class Gate7682: @unchecked Sendable { var open = false }
    section("native chat: an add that hangs can be stopped, and only in its own chat (kosmos#7682)")
    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        func picked(_ name: String) -> URL {
            let folder = testFiles.appendingPathComponent("picked-\(UUID().uuidString)", isDirectory: true)
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent(name)
            try? Data("bytes".utf8).write(to: file)
            return file
        }
        // A stalled upload: the x clears it at once, and its late answer lands nothing.
        w.uploadYields = 400
        let started = w.uploadsStarted
        let stuck = Task { await c.attach(.file(picked("stuck.pdf")), epoch: c.chatEpoch, to: dana) }
        _ = await settle { c.uploading["dana"] == 1 && w.uploadsStarted > started }   // the upload itself is going
        check(c.uploading["dana"] == 1 && (c.uploading["eli"] ?? 0) == 0, "premise: dana's add is going, eli's chat shows none")
        c.attachLine["dana"] = "an earlier file's refusal"
        let cancelledBefore = w.uploadsCancelled
        c.cancelAdding(for: "dana")
        check((c.uploading["dana"] ?? 0) == 0, "the x clears the adding line at once")
        check(c.attachLine["dana"] == "an earlier file's refusal", "review 1: and leaves an earlier file's refusal under the composer")
        // A new add after the x is counted on its own, and the cancelled one ending does not take it down.
        let fresh = Task { await c.attach(.file(picked("fresh.pdf")), epoch: c.chatEpoch, to: dana) }
        _ = await settle { c.uploading["dana"] == 1 }
        await stuck.value
        check(w.uploadsCancelled == cancelledBefore + 1, "review 1: the x CANCELS the upload going, not only ignores it")
        check(c.attachLine["dana"] == "an earlier file's refusal", "review 2: and the cancelled upload's empty answer writes no line")
        check(c.uploading["dana"] == 1, "the cancelled add ending leaves the new add's count alone")
        check(!(c.attached["dana"] ?? []).contains { $0.name == "stuck.pdf" }, "and lands nothing")
        w.uploadYields = 0
        await fresh.value
        check((c.uploading["dana"] ?? 0) == 0 && (c.attached["dana"] ?? []).map(\.name) == ["fresh.pdf"],
              "the new add lands, and the count is back to none")
        // "Still being added" (a Send refused while adding) no longer holds after the x.
        w.holdUploads = ["stale.pdf"]
        let staleStarted = w.uploadsStarted
        let stale = Task { await c.attach(.file(picked("stale.pdf")), epoch: c.chatEpoch, to: dana) }
        _ = await settle { w.uploadsStarted > staleStarted }
        c.attachLine["dana"] = Board.stillAddingLine
        c.cancelAdding(for: "dana")
        check(c.attachLine["dana"] == nil, "review 6: the x takes away a line saying the file is still being added")
        w.holdUploads = []
        await stale.value
        // Another chat's x touches only its own.
        w.uploadYields = 400
        let other = Task { await c.attach(.file(picked("other.pdf")), epoch: c.chatEpoch, to: dana) }
        _ = await settle { c.uploading["dana"] == 1 }
        c.cancelAdding(for: "eli")
        check(c.uploading["dana"] == 1, "eli's x leaves dana's add going")
        w.uploadYields = 0
        await other.value
        check((c.attached["dana"] ?? []).contains { $0.name == "other.pdf" } && (c.uploading["dana"] ?? 0) == 0,
              "and it lands")
        // The one batch loop, the chat's and the room's: it stops on its own key's x, not another's.
        var reached: [Int] = []
        await c.addEach([0, 1, 2], key: "room:p") { i, _ in
            reached.append(i)
            if i == 0 { c.cancelAdding(for: "dana") }
            if i == 1 { c.cancelAdding(for: "room:p") }
        }
        check(reached == [0, 1], "a batch sees its own key's x, not another's, and stops at the next item")
        // Review 1: a photo still loading when the x is tapped sends nothing once it loads (the first guard).
        let gate = Gate7682()
        let uploadsBefore = w.uploads.count
        let loading = Task {
            await c.attach(.photo(load: {
                while !gate.open { await Task.yield() }
                return ("held.jpg", Data([0xFF, 0xD8, 0xFF, 0xE0]))
            }), epoch: c.chatEpoch, to: dana)
        }
        _ = await settle { c.uploading["dana"] == 1 }
        c.cancelAdding(for: "dana")
        gate.open = true
        await loading.value
        check(w.uploads.count == uploadsBefore && !(c.attached["dana"] ?? []).contains { $0.name == "held.jpg" },
              "a photo that finishes loading after the x is never sent")
        // Review 1: a multi-file pick stops at the next file once the x is tapped during the first.
        w.uploadYields = 400
        let batchBefore = w.uploads.count
        let batch = Task { await c.attachAll([.file(picked("b1.pdf")), .file(picked("b2.pdf")), .file(picked("b3.pdf"))],
                                             epoch: c.chatEpoch, to: dana) }
        _ = await settle { c.uploading["dana"] == 1 }
        c.cancelAdding(for: "dana")
        w.uploadYields = 0
        await batch.value
        check(w.uploads.count == batchBefore && (c.attached["dana"] ?? []).allSatisfy { !$0.name.hasPrefix("b") },
              "the rest of the pick is never sent once the x is tapped")
        // Review 2: an upload that ignores cancellation and answers SUCCESS after the x lands nothing (the second guard).
        w.uploadIgnoresCancel = true
        w.holdUploads = ["late-ok.pdf"]
        let lateStarted = w.uploadsStarted
        let lateOk = Task { await c.attach(.file(picked("late-ok.pdf")), epoch: c.chatEpoch, to: dana) }
        _ = await settle { w.uploadsStarted > lateStarted }
        c.attachLine["dana"] = "kept"
        c.cancelAdding(for: "dana")
        w.holdUploads = []
        await lateOk.value
        check(!(c.attached["dana"] ?? []).contains { $0.name == "late-ok.pdf" } && c.attachLine["dana"] == "kept",
              "a late success after the x attaches nothing and writes no line")
        w.uploadIgnoresCancel = false
        // Review 2: a sign-out cancels the uploads still going.
        w.holdUploads = ["signout.pdf"]
        let soStarted = w.uploadsStarted, soCancelled = w.uploadsCancelled
        let so = Task { await c.attach(.file(picked("signout.pdf")), epoch: c.chatEpoch, to: dana) }
        _ = await settle { w.uploadsStarted > soStarted }
        c.accountChanged(why: "a test account change")
        _ = await settle { isLive(c) }
        // Settle with a limit, then release: without the cancel this hold never ends and awaiting it first would hang.
        _ = await settle { w.uploadsCancelled > soCancelled }
        let soCancelledCount = w.uploadsCancelled
        w.holdUploads = []
        await so.value
        check(soCancelledCount == soCancelled + 1, "a sign-out cancels an upload still going")
        // Review 2: an add from before a sign-out that ENDS after a later add is counted leaves that count alone.
        w.uploadIgnoresCancel = true
        w.holdUploads = ["held-before.pdf", "held-after.pdf"]
        let hbStarted = w.uploadsStarted
        let hb = Task { await c.attach(.file(picked("held-before.pdf")), epoch: c.chatEpoch, to: dana) }
        _ = await settle { w.uploadsStarted > hbStarted }
        check(w.uploadsStarted == hbStarted + 1, "premise: the add from before the sign-out reached its upload")
        c.accountChanged(why: "a test account change")
        _ = await settle { isLive(c) }
        let haStarted = w.uploadsStarted
        let ha = Task { await c.attach(.file(picked("held-after.pdf")), epoch: c.chatEpoch, to: dana) }
        _ = await settle { w.uploadsStarted > haStarted }
        check(w.uploadsStarted == haStarted + 1, "premise: the later add reached its upload")
        w.holdUploads.remove("held-before.pdf")
        await hb.value
        check(c.uploading["dana"] == 1, "the add from before the sign-out ending leaves the later add's count at one")
        w.holdUploads = []
        await ha.value
        check((c.uploading["dana"] ?? 0) == 0, "and the later add ends at none")
        w.uploadIgnoresCancel = false
        c.stop()
    }

    section("native chat: the client's sends and reads, against a fake Mac (kosmos#7008)")
    // kosmos#7093: a project room's files go through the same attach, under the room's own key and its own request
    // (this suite compiles without BoardRoom.swift, so the room's route and key are written out here), and a post that
    // did not go puts its files back in front of any added since, never twice.
    do {
        let (c, w, _, _) = make("kst-room")
        c.start()
        _ = await settle { isLive(c) }
        let key = "room:springcatalogue"
        let folder = testFiles.appendingPathComponent("picked-\(UUID().uuidString)", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent("cover.jpg")
        try? Data("jpeg bytes".utf8).write(to: file)
        await c.attach(.file(file), epoch: c.chatEpoch, key: key, sample: false) { mac, name, type in
            var r = URLRequest(url: URL(string: "/api/project/springcatalogue/attachment", relativeTo: mac)!.absoluteURL)
            r.httpMethod = "PUT"
            return Board.uploadHeaders(r, name: name, type: type)
        }
        check(w.uploads.last?.path == "/api/project/springcatalogue/attachment" && c.attached[key]?.map(\.name) == ["cover.jpg"]
              && (c.attached["dana"] ?? []).isEmpty, "a room's pick goes to the project's route and waits under the room's key, not an agent's")
        let sent = c.attached[key] ?? []
        for f in sent { c.unattach(f.id, for: key) }
        let later = Board.Attached(id: "0000000000000000000000ff", name: "later.pdf")
        c.reattach([later], for: key)
        c.reattach(sent, for: key)
        c.reattach(sent, for: key)
        check(c.attached[key]?.map(\.name) == ["cover.jpg", "later.pdf"], "files put back go in front of those added since, and never twice")
        // kosmos#10470: a caption is kept on the waiting file, cleaned, and comes back with the file.
        c.caption("  the new\n cover ", on: later.id, for: key)
        check(c.attached[key]?.map(\.caption) == ["", "the new cover"], "a caption goes on its own file only, as one line")
        c.caption("nobody", on: "00000000000000000000dead", for: key)
        c.caption("wrong room", on: later.id, for: "dana")
        check(c.attached[key]?.map(\.caption) == ["", "the new cover"] && (c.attached["dana"] ?? []).isEmpty, "a caption for a file not waiting there changes nothing")
        let captionedBack = c.attached[key] ?? []
        for f in captionedBack { c.unattach(f.id, for: key) }
        c.reattach(captionedBack, for: key)
        check(Board.captions(of: c.attached[key] ?? []) == [later.id: "the new cover"], "files put back keep their captions")
        c.caption("   ", on: later.id, for: key)
        check(Board.captions(of: c.attached[key] ?? []).isEmpty, "a caption cleared is no caption")
    }

    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        func pending() -> [Board.PendingSend] { c.pending["dana"] ?? [] }

        // Kept: shown until a read brings the Mac's own row for it, then gone with no copy left.
        w.sendQueue = [(200, #"{"delivery":{"state":"placed","at":"2026-10-23T20:00:01.000Z"},"recorded":true}"#)]
        await c.post("  Morning Dana \n", to: dana)
        check(w.posted.last == "Morning Dana", "the trimmed words are posted")
        check(pending().count == 1 && pending()[0].state == .kept(at: "2026-10-23T20:00:01.000Z"), "a kept send waits for its row")
        w.threadAnswer = (200, #"{"messages":[{"at":"2026-10-23T20:00:01.000Z","text":"Morning Dana","from":null,"delivery":{"state":"placed"}}]}"#)
        if case .thread(let t) = await c.thread(for: "dana") { c.settle(t, for: "dana") }
        check(pending().isEmpty, "the read that holds its row clears it: one bubble, not two")

        // Held: kosmos#11466, it reads as sent, with nothing under it; the app never sends it again (it would be typed twice).
        w.sendQueue = [(200, #"{"delivery":{"state":"held","at":"2026-10-23T20:00:02.000Z"},"recorded":true}"#)]
        await c.post("Pages 9 to 12?", to: dana)
        check(pending().last?.state == Board.PendingSend.State.kept(at: "2026-10-23T20:00:02.000Z") && pending().last?.failed == false
              && pending().last?.shownAsSent == true, "a held send is kept and shown as sent: not failed")
        let before = w.posted.count
        await c.retry(pending().last!.id, to: dana)
        check(w.posted.count == before, "and a retry of it sends nothing")
        w.threadAnswer = (200, #"{"messages":[{"at":"2026-10-23T20:00:02.000Z","text":"Pages 9 to 12?","from":null,"delivery":{"state":"held","because":"held: its input box holds text not yet sent"}}]}"#)
        if case .thread(let t) = await c.thread(for: "dana") {
            c.settle(t, for: "dana")
            check(pending().isEmpty && t.rows.first?.notSent == nil && t.rows.first?.because == nil && t.rows.first?.canSendAgain == false,
                  "its row reads as sent, with nothing under it and nothing to tap")
        } else { check(false, "the held row is read") }

        // Refused with the Mac's words: failed, says why, and is tried again by a tap.
        w.sendQueue = [(409, #"{"error":"Dana is at its trust prompt"}"#), (200, #"{"delivery":{"state":"placed","at":"2026-10-23T20:00:03.000Z"},"recorded":true}"#)]
        await c.post("Go on", to: dana)
        check(pending().last?.state == .failed(reason: "Dana is at its trust prompt"), "a refusal keeps the Mac's words")
        await c.retry(pending().last!.id, to: dana)
        check(w.posted.suffix(2) == ["Go on", "Go on"] && pending().last?.state == .kept(at: "2026-10-23T20:00:03.000Z"), "a tap tries again, and this time it is kept")
        c.discard(pending().last!.id, for: "dana")

        // No answer, but it arrived: the next read clears it instead of leaving "Not sent" for a message the agent has.
        w.sendQueue = [nil]
        await c.post("Thanks,\n\n\n\nsee you Friday", to: dana)
        check(pending().last?.state == .failed(reason: nil), "no answer is not sent, for now")
        w.threadAnswer = (200, #"{"messages":[{"at":"2026-10-23T20:00:04.000Z","text":"Thanks,\n\nsee you Friday","from":null,"delivery":{"state":"placed"}}]}"#)
        if case .thread(let t) = await c.thread(for: "dana") { c.settle(t, for: "dana") }
        check(pending().isEmpty, "a read that holds the same words (tidied by the Mac) clears it")

        // No answer, then a tap: the conversation is read first, and a message that did arrive is not sent again.
        w.threadAnswer = (200, #"{"messages":[]}"#)
        w.sendQueue = [nil]
        await c.post("Arrived after all", to: dana)
        let failedId = pending().last!.id
        w.threadAnswer = (200, #"{"messages":[{"at":"2026-10-23T20:00:09.000Z","text":"Arrived after all","from":null,"delivery":{"state":"placed"}}]}"#)
        let postsBeforeRetry = w.posted.count
        await c.retry(failedId, to: dana)
        check(w.posted.count == postsBeforeRetry && !pending().contains { $0.id == failedId },
              "a retry after no answer finds it in the conversation and sends nothing")

        // kosmos#7136: a message the Mac could not deliver is sent again into the SAME row (retry_of), as the board's
        // dmRetrySend, so the person sees one message, not two.
        let lostRow = Board.ChatRow(id: "x", atRaw: "T", at: nil, text: "Are you there?", who: .person, notSent: Board.failedWords,
                                    resendable: true, retryable: true)
        let postedBefore = w.posted.count
        w.postYields = 50
        let first = Task { await c.sendAgain(lostRow, newestMineAt: "T", to: dana) }
        let going = await settle { c.isSendingAgain(lostRow, for: "dana") }
        let busyMeanwhile = c.isSending("dana")
        let second = await c.sendAgain(lostRow, newestMineAt: "T", to: dana)
        let firstSaid = await first.value
        w.postYields = 0
        check(going && second == nil, "while it is going the row is marked as going (\"sending…\"), and a second tap sends nothing")
        check(w.posted.last == "Are you there?" && w.postedRetryOf.last == "T" && w.postedReplies.last == "" && w.postedAttachments.last == [],
              "Try again sends the same words with retry_of naming the row, and no reply or files")
        check(w.posted.count == postedBefore + 1, "it posted once")
        check(busyMeanwhile && !c.isSending("dana"), "a Try again counts as a send in the air while it goes (so a press waits), and not after")
        check(firstSaid == Board.RetrySaid(said: "Sent.", refused: false) && !c.isSendingAgain(lostRow, for: "dana"),
              "placed says Sent., and the row is no longer marked as going")
        let behind = await c.sendAgain(lostRow, newestMineAt: "T-later", to: dana)
        check(behind == nil && w.posted.count == postedBefore + 1, "not the newest message of the person's: not sent again (it would arrive out of order)")
        w.sendQueue = [(409, #"{"error":"that message is being sent again now"}"#)]
        let busy = await c.sendAgain(lostRow, newestMineAt: "T", to: dana)
        check(busy == Board.RetrySaid(said: "That message is being sent again now.", refused: true), "a refusal keeps the Mac's words, as a sentence")

        // Reads say the Mac's reason, or no answer.
        w.threadAnswer = (404, #"{"error":"that name belongs to another session"}"#)
        let refusedRead = await c.thread(for: "dana")
        check(refusedRead == .refused("that name belongs to another session"), "a refused read keeps the Mac's words")
        w.threadAnswer = nil
        let silentRead = await c.thread(for: "dana")
        check(silentRead == .noAnswer, "no answer is no answer")
        c.stop()
    }
    do {
        // A read that finds no session (a Keychain that cannot be read yet) keeps the chats; a sign-out the web view
        // reports drops every chat's pending messages, unsent words and sent-again marks at once; and a session that
        // comes back as someone else's drops them too. Nothing typed or failed under one account is shown, or sent,
        // under the next.
        let (c, w, sessions, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        func hold() async {
            w.sendQueue = [(409, #"{"error":"no"}"#)]
            await c.post("send the wire details", to: dana)
            c.drafts["dana"] = "half a thought"
        }
        await hold()
        check(c.pending["dana"]?.isEmpty == false && c.drafts["dana"] != nil, "CONTROL: a failed message and a draft are held")
        let epoch = c.chatEpoch
        c.stop()
        sessions.value = nil
        c.start()
        check(c.pending["dana"]?.isEmpty == false && c.drafts["dana"] == "half a thought" && c.chatEpoch == epoch,
              "no session read: the chats, the draft and the open chat stay")
        sessions.value = "kst1"
        c.start()
        check(c.pending["dana"]?.isEmpty == false && c.drafts["dana"] == "half a thought" && c.chatEpoch == epoch,
              "and the same session back keeps them")
        c.stop()
        sessions.value = nil
        c.start()
        sessions.value = "kst2"
        c.start()
        check(c.pending.isEmpty && c.drafts.isEmpty && c.resending.isEmpty && c.chatEpoch > epoch,
              "another session after a read with none: all of it is gone, and the open chat resets")
        _ = await settle { isLive(c) }
        await hold()
        let before = c.chatEpoch
        c.accountChanged(why: "a test account change")
        check(c.pending.isEmpty && c.drafts.isEmpty && c.resending.isEmpty && c.chatEpoch > before,
              "a sign-out the web view reports: all of it is gone at once")
        c.stop()
    }
    do {
        // Another Mac: the chats opened on the one before go, before any chat call reaches the new one.
        let (c, w, sessions, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        w.sendQueue = [(409, #"{"error":"no"}"#)]
        await c.post("send the wire details", to: dana)
        c.drafts["dana"] = "half a thought"
        let epoch = c.chatEpoch
        c.retry()
        _ = await settle { isLive(c) }
        check(c.pending["dana"]?.isEmpty == false && c.chatEpoch == epoch, "CONTROL: the same Mac again keeps them")
        w.macsBody = #"{"macs":[{"name":"Office","address":"office.kosmosplus.com","last_seen":100}]}"#
        c.retry()
        let moved = await settle { if case .live(let m) = c.phase { return m.address == "office.kosmosplus.com" }; return false }
        check(moved, "CONTROL: the client moved to the other Mac")
        check(c.pending.isEmpty && c.drafts.isEmpty && c.chatEpoch > epoch, "another Mac: the chats from the one before are gone")
        // A draft on the new Mac, then a read with no session, then someone else's: the account check still holds.
        c.drafts["dana"] = "for the office Mac"
        c.stop()
        sessions.value = nil
        c.start()
        check(c.drafts["dana"] == "for the office Mac", "CONTROL: a read with no session keeps it")
        sessions.value = "kst2"
        c.start()
        check(c.drafts.isEmpty, "another account after a Mac change and a read with none: the draft is gone")
        c.stop()
    }
    do {
        // A sign-out reported while a status read is in flight: that read writes nothing back, and the tab shows signed out.
        let (c, w, sessions, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        w.onStatusRead = { MainActor.assumeIsolated { sessions.value = nil; c.accountChanged(why: "a test account change") } }
        let out = await settle { c.phase == .signedOut }
        check(out && c.agents.isEmpty && c.updatedAt == nil, "a read in flight at the sign-out does not put the old list back")
        c.stop()
    }
    do {
        // A retry's read that comes back after the chats were forgotten settles nothing into the new account's chat.
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        w.sendQueue = [nil]
        await c.post("are you there", to: dana)
        let id = c.pending["dana"]!.last!.id
        w.threadAnswer = (200, #"{"messages":[{"at":"2026-10-23T20:00:09.000Z","text":"old account's words","from":null,"delivery":{"state":"placed"}}]}"#)
        w.onThreadRead = { MainActor.assumeIsolated { c.accountChanged(why: "a test account change") } }
        await c.retry(id, to: dana)
        w.onThreadRead = nil
        await c.post("hello", to: dana)
        check(c.pending["dana"]?.last?.after == nil, "and the old read did not set the new chat's newest row")
        c.stop()
    }
    do {
        // kosmos#7030: Today's tasks and badge through the client, against the fake Mac.
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, #"{"counts":{"waiting":3},"agents":[{"sessionName":"dana","name":"Dana","state":"working"}]}"#)
        c.show(BoardClient.agentsViewer)
        _ = await settle { isLive(c) }
        check(c.waitingCount == 3, "the badge is the Mac's counts.waiting")
        // Two more reads, and time for anything they would start in the background to run, before looking.
        await c.refreshNow(); await c.refreshNow()
        for _ in 0..<50 { await Task.yield() }
        check(w.count("/api/status") >= 3, "CONTROL: the reads happened")
        check(w.count("/api/tasks") == 0 && c.readyTasks == nil, "no tasks read while only Agents is on screen")
        c.show(BoardClient.todayViewer)
        let read = await settle { c.readyTasks != nil }
        check(read && c.readyTasks?.map(\.number) == [4] && !c.tasksFailed, "Today arriving reads its tasks")
        c.hide(BoardClient.agentsViewer)
        // Review 2: the loop really keeps going for Today (the list alone would stay up even if it stopped).
        let readsBefore = w.count("/api/status")
        await c.refreshNow()
        check(w.count("/api/status") > readsBefore, "CONTROL: Today keeps the loop reading after Agents goes")
        // Review 2: tasks read longer ago than a tick are unknown when Today comes back, until the read answers.
        c.hide(BoardClient.todayViewer)
        c.show(BoardClient.agentsViewer)
        w.clock += BoardClient.tasksEvery + 1
        w.tasksAnswer = nil   // the read now does not answer, so what shows is what show() left
        c.show(BoardClient.todayViewer)
        check(c.readyTasks == nil, "old tasks are not shown as current when Today comes back")
        c.hide(BoardClient.agentsViewer)
        w.tasksAnswer = (200, #"{"tasks":[{"projectId":"p1","projectName":"Catalogue","number":4,"sentence":"Pages 1 to 8","state":"built","builtBy":"dana"}]}"#)
        // A failed read: the old list goes, and it says so (never an old list shown as current).
        w.tasksAnswer = (500, #"{"error":"we cannot read your tasks right now"}"#)
        await c.refreshTasks()
        check(c.readyTasks == nil && c.tasksFailed, "a failed read drops the old list and says it failed")
        w.tasksAnswer = (200, #"{"tasks":[]}"#)
        await c.refreshTasks()
        check(c.readyTasks == [] && !c.tasksFailed, "and a good one brings it back")
        // Another account: nothing of the old one's count or tasks is kept.
        w.tasksAnswer = (200, #"{"tasks":[{"projectId":"p1","projectName":"Catalogue","number":4,"sentence":"Pages 1 to 8","state":"built"}]}"#)
        await c.refreshTasks()
        check(c.readyTasks?.count == 1, "CONTROL: a list to forget")
        c.accountChanged(why: "a test account change")
        check(c.waitingCount == nil && c.readyTasks == nil && !c.tasksFailed, "another account: no count, no tasks")
        // Review 2: Kosmos+ ending the session (a 401 on the Mac list) drops the badge and the tasks too.
        let (c2, w2, _, _) = make("kst1")
        w2.statusDefault = (200, #"{"counts":{"waiting":2},"agents":[{"sessionName":"dana","name":"Dana","state":"working"}]}"#)
        c2.show(BoardClient.todayViewer)
        _ = await settle { isLive(c2) && c2.readyTasks != nil }
        check(c2.waitingCount == 2 && c2.readyTasks?.count == 1, "CONTROL: a badge and tasks to drop")
        w2.macsStatus = 401
        c2.retry(); c2.retry()
        let out = await settle { if case .signedOut = c2.phase { return true }; return false }
        check(out && c2.waitingCount == nil && c2.readyTasks == nil, "signed out by Kosmos+: no badge, no tasks under Sign in")
        c2.hide(BoardClient.todayViewer)
        c2.stop()
        c.hide(BoardClient.todayViewer)
        c.stop()
    }
    do {
        // kosmos#7016: a press through the client, against the fake Mac.
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let dana = c.agents.first { $0.session == "dana" }!
        let choices = Board.Choices(options: [.init(n: 1, label: "Tuesday", lasting: false)], asked: "Q?", key: "k1")
        let tue = choices.options[0]
        w.sendQueue = [(200, #"{"delivery":{"state":"placed"}}"#)]
        let sent = await c.press(tue, of: choices, to: dana)
        check(sent == .sent && w.posted.last == "1", "a press types the option's digit and comes back sent")
        check(w.postedRequests.last == "", "#7020 CONTROL: a press with no card names no request")
        check(c.answeredNow("dana", key: "k1") == BoardClient.Answered(key: "k1", at: w.clock, sure: true, n: 1), "and locks that question")
        check(c.answeredNow("dana", key: "k2") == nil, "but not another question")
        w.clock += 6
        check(c.answeredNow("dana", key: "k1") == nil, "the lock ends after 6 s")
        w.sendQueue = [(409, #"{"error":"its question is no longer on its screen"}"#)]
        let refused = await c.press(tue, of: choices, to: dana)
        check(refused == .refused("Its question is no longer on its screen.") && c.answeredNow("dana", key: "k1") == nil,
              "a refusal typed nothing: no lock, the buttons come back")
        w.sendQueue = [nil]
        let unsure = await c.press(tue, of: choices, to: dana)
        check(unsure == .notSure(Board.choiceUnsure) && c.answeredNow("dana", key: "k1")?.sure == false, "no answer may have gone: locked, not sure")
        check(c.pressing.isEmpty, "nothing left in the air")
        let carded = Board.Choices(options: choices.options, asked: "Q?", key: "k9", request: String(repeating: "c", count: 64))
        w.sendQueue = [(200, #"{"delivery":{"state":"placed"}}"#)]
        _ = await c.press(tue, of: carded, to: dana)
        check(w.postedRequests.last == String(repeating: "c", count: 64), "#7020: the client's press sends the card's request")
        w.clock += 6

        // One at a time, and never across a typed send.
        w.postYields = 50
        w.sendQueue = [(200, #"{"delivery":{"state":"placed"}}"#)]
        let inFlight = Task { await c.press(tue, of: choices, to: dana) }
        let flying = await settle { c.pressing.contains("dana") }
        check(flying, "CONTROL: the first press is in the air")
        let second = await c.press(tue, of: choices, to: dana)
        let posts = w.posted.count
        await c.post("typed meanwhile", to: dana)
        check(second == nil && w.posted.count == posts && c.pending["dana"]?.isEmpty != false,
              "while a press is in the air, a second press and a typed send send nothing")
        let first = await inFlight.value
        check(first == .sent && !c.pressing.contains("dana"), "and the first comes back sent")
        w.sendQueue = [(200, #"{"delivery":{"state":"placed"}}"#)]
        let pressAgain = Task { await c.press(tue, of: choices, to: dana) }
        _ = await settle { c.pressing.contains("dana") }
        let lostRow = Board.ChatRow(id: "lost", atRaw: "T", at: nil, text: "Are you there?", who: .person, notSent: Board.failedWords,
                                    resendable: true, retryable: true)
        let pressPosts = w.posted.count
        let duringPress = await c.sendAgain(lostRow, newestMineAt: "T", to: dana)
        check(duringPress == nil && w.posted.count == pressPosts && !c.isSendingAgain(lostRow, for: "dana"),
              "Try again while a press is in the air does nothing, and the row still offers it")
        _ = await pressAgain.value
        // And a retry of a failed message while a press is in the air sends nothing.
        w.sendQueue = [(409, #"{"error":"no"}"#)]
        await c.post("try me", to: dana)
        let f1 = c.pending["dana"]!.last!.id
        w.sendQueue = [(200, #"{"delivery":{"state":"placed"}}"#)]
        let pressThird = Task { await c.press(tue, of: choices, to: dana) }
        _ = await settle { c.pressing.contains("dana") }
        let postsBefore = w.posted.count
        await c.retry(f1, to: dana)
        check(w.posted.count == postsBefore && c.pending["dana"]?.first(where: { $0.id == f1 })?.failed == true,
              "a retry while a press is in the air sends nothing and the message stays not sent")
        _ = await pressThird.value
        c.discard(f1, for: "dana")
        let typed = Task { await c.post("a typed reply", to: dana) }
        let typing = await settle { c.isSending("dana") }
        check(typing, "CONTROL: a typed send is in the air")
        let during = await c.press(tue, of: choices, to: dana)
        check(during == nil, "a press while a typed send is in the air presses nothing")
        await typed.value
        // A retry still reading before it sends counts as a send in the air.
        w.sendQueue = [nil]
        await c.post("will fail", to: dana)
        let failedId = c.pending["dana"]!.last!.id
        w.threadAnswer = (200, #"{"messages":[]}"#)
        w.threadYields = 500
        w.postYields = 0
        w.sendQueue = [(200, #"{"delivery":{"state":"placed","at":"2026-10-23T20:00:10.000Z"},"recorded":true}"#)]
        let retrying = Task { await c.retry(failedId, to: dana) }
        let reading = await settle { c.isSending("dana") }
        check(reading && c.pending["dana"]?.first(where: { $0.id == failedId })?.failed == true,
              "CONTROL: a retry still reading (the message still reads as failed) is a send in the air")
        let duringRetry = await c.press(tue, of: choices, to: dana)
        check(duringRetry == nil, "a press during a retry's read presses nothing")
        await retrying.value
        w.threadYields = 0
        w.postYields = 0

        // A reset while a press is in the air: its answer is dropped.
        w.onPost = { MainActor.assumeIsolated { c.accountChanged(why: "a test account change") } }
        w.sendQueue = [(200, #"{"delivery":{"state":"placed"}}"#)]
        let across = await c.press(tue, of: choices, to: dana)
        w.onPost = nil
        check(across == nil && c.answered.isEmpty && c.pressing.isEmpty, "a press that crossed a reset leaves nothing behind")
        c.stop()
    }
    do {
        // kosmos#7016 part 2: files opened in an earlier run do not outlive it (whose they were is not known any more).
        let leftover = testFiles.appendingPathComponent("7777777777777777777777aa", isDirectory: true)
        try? FileManager.default.createDirectory(at: leftover, withIntermediateDirectories: true)
        try? Data("old".utf8).write(to: leftover.appendingPathComponent("old.pdf"))
        check(FileManager.default.fileExists(atPath: leftover.path), "CONTROL: a file from an earlier run is on disk")
        // Opening a file and its picture, against the fake Mac.
        let (c, w, _, _) = make("kst1")
        check(!FileManager.default.fileExists(atPath: leftover.path), "a new client removes it")
        c.start()
        _ = await settle { isLive(c) }
        let pdf = Board.Attachment(id: "111111111111111111111111", name: "../Plan.pdf", type: "application/pdf", size: 10, kind: "pdf",
                                   url: "/api/attachment/111111111111111111111111", preview: "/api/attachment/111111111111111111111111/preview")
        let file = await c.fetchFile(pdf)
        check(file?.lastPathComponent == "-Plan.pdf" && file.map { $0.path.hasPrefix(testFiles.path) } == true
              && (file.flatMap { try? Data(contentsOf: $0) }) == Data("%PDF-1.4 sample".utf8),
              "the file is saved under its own name, in the client's own folder, with the Mac's bytes")
        w.attachmentAnswer = (200, "text/html", Data("<html>sign in</html>".utf8))
        let page = await c.fetchFile(pdf)
        check(page == nil, "the gate's sign-in page in place of the file is no file")
        // kosmos#8953: a web page is fetched now, and taken only when the Mac served it as a download.
        w.attachmentAnswer = (200, "application/octet-stream", Data("<html>".utf8))
        let html = Board.Attachment(id: "444444444444444444444444", name: "page.html", type: "text/html", size: 1, kind: "other", url: "/api/attachment/444444444444444444444444", preview: nil)
        let htmlFile = await c.fetchFile(html)
        check(htmlFile == nil, "a web page answered without a download disposition (a sign-in page could be one) is no file")
        w.attachmentAnswer = (200, "text/html", Data("<html>sign in</html>".utf8))
        let signInPage = await c.fetchFile(html)
        check(signInPage == nil, "the gate's sign-in page in place of a web page is no file")
        w.attachmentDisposition = "attachment; filename*=UTF-8''page.html"
        w.attachmentAnswer = (200, "text/html", Data("<h1>Launch</h1>".utf8))
        let served = await c.fetchFile(html)
        check(served?.lastPathComponent == "page.html" && (served.flatMap { try? Data(contentsOf: $0) }) == Data("<h1>Launch</h1>".utf8),
              "a web page the Mac served as a download is saved under its own name, for WebFileView")
        w.attachmentDisposition = nil
        // The Mac's answer is itself markup, under an ordinary name and type.
        w.attachmentAnswer = (200, "image/svg+xml ; charset=utf-8", Data("<svg/>".utf8))
        let svgAnswer = await c.fetchFile(Board.Attachment(id: "aaaaaaaaaaaaaaaaaaaaaa01", name: "chart.png", type: "image/png", size: 1, kind: "image",
                                                           url: "/api/attachment/aaaaaaaaaaaaaaaaaaaaaa01", preview: nil))
        check(svgAnswer == nil, "an answer that is markup is no file, whatever the row said")
        let disguised = Board.Attachment(id: "8888888888888888888888aa", name: "report.html", type: "text/plain", size: 1, kind: "text",
                                         url: "/api/attachment/8888888888888888888888aa", preview: nil)
        let asksBefore = w.attachmentAsks.count
        w.attachmentAnswer = (200, "text/plain", Data("<html>".utf8))
        let disguisedFile = await c.fetchFile(disguised)
        check(disguisedFile == nil && w.attachmentAsks.count == asksBefore + 1, "a page sent under another type is judged by its name: fetched, and refused when not a download")
        w.attachmentDisposition = "attachment"
        let disguisedServed = await c.fetchFile(disguised)
        check(disguisedServed?.lastPathComponent == "report.html", "and taken, under its page name, when it is a download")
        w.attachmentDisposition = nil
        // Quick Look closed: that file goes, and only its own folder.
        w.attachmentAnswer = (200, "application/pdf", Data("%PDF-1.4 sample".utf8))
        let opened = await c.fetchFile(pdf)!
        let other = await c.fetchFile(Board.Attachment(id: "555555555555555555555555", name: "o.pdf", type: "application/pdf", size: 1, kind: "pdf", url: "/api/attachment/555555555555555555555555", preview: nil))!
        c.closed(opened)
        check(!FileManager.default.fileExists(atPath: opened.path) && FileManager.default.fileExists(atPath: other.path), "closing removes that file only")
        c.closed(testFiles.appendingPathComponent("loose.pdf"))
        c.closed(URL(fileURLWithPath: "/tmp/x/y.pdf"))
        check(FileManager.default.fileExists(atPath: other.path), "a path that is not a file's own folder removes nothing")
        w.attachmentAnswer = (404, "application/json", Data(#"{"error":"no such attachment"}"#.utf8))
        let missing = await c.fetchFile(pdf)
        check(missing == nil, "a 404 is no file")
        w.attachmentAnswer = nil
        let silent = await c.fetchFile(pdf)
        check(silent == nil, "no answer is no file")
        // A whole 1200 x 800 picture comes back from the preview route (an image's preview is the image itself).
        let big: Data = {
            let ctx = CGContext(data: nil, width: 1200, height: 800, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            ctx.setFillColor(CGColor(red: 1, green: 0, blue: 0, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: 1200, height: 800))
            let out = NSMutableData()
            let dest = CGImageDestinationCreateWithData(out, "public.png" as CFString, 1, nil)!
            CGImageDestinationAddImage(dest, ctx.makeImage()!, nil); _ = CGImageDestinationFinalize(dest)
            return out as Data
        }()
        w.attachmentAnswer = (200, "image/png", Data([0x89, 0x50]))
        await c.loadThumbnail(pdf)
        check(c.thumbnails["111111111111111111111111"] == nil, "bytes that are not a picture are no picture")
        w.attachmentAnswer = (200, "image/png", big)
        let pdf2 = Board.Attachment(id: "333333333333333333333333", name: "x.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                    url: "/api/attachment/333333333333333333333333", preview: "/api/attachment/333333333333333333333333/preview")
        await c.loadThumbnail(pdf2)
        let kept = c.thumbnails["333333333333333333333333"].flatMap { CGImageSourceCreateWithData($0 as CFData, nil) }.flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) }
        check(kept.map { max($0.width, $0.height) } == 192 && (c.thumbnails["333333333333333333333333"]?.count ?? .max) < big.count,
              "the picture kept is drawn at 192 px (a 64 pt square at @3x), never the whole file")
        check(w.attachmentAsks.last == "/api/attachment/333333333333333333333333/preview", "the picture comes from its preview route")
        let flaky = Board.Attachment(id: "9999999999999999999999aa", name: "f.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                     url: "/api/attachment/9999999999999999999999aa", preview: "/api/attachment/9999999999999999999999aa/preview")
        w.attachmentAnswer = (503, "application/json", Data("{}".utf8))
        await c.loadThumbnail(flaky)
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadThumbnail(flaky)
        check(c.thumbnails[flaky.id] != nil, "a picture that failed with a 5xx is asked again")
        // kosmos#11478: a GIF's file is kept whole for its card to play, beside the still; a PNG is not (the control).
        let gifFile2: Data = {
            let ctx = CGContext(data: nil, width: 48, height: 32, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
            ctx.setFillColor(CGColor(red: 0, green: 0, blue: 1, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: 48, height: 32))
            let out = NSMutableData()
            let dest = CGImageDestinationCreateWithData(out, "com.compuserve.gif" as CFString, 2, nil)!
            CGImageDestinationAddImage(dest, ctx.makeImage()!, nil); CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
            _ = CGImageDestinationFinalize(dest)
            return out as Data
        }()
        let gifAtt = Board.Attachment(id: "4444444444444444444444aa", name: "giphy-yes.gif", type: "image/gif", size: gifFile2.count, kind: "image",
                                      url: "/api/attachment/4444444444444444444444aa", preview: "/api/attachment/4444444444444444444444aa/preview")
        w.attachmentAnswer = (200, "image/gif", gifFile2)
        await c.loadThumbnail(gifAtt)
        check(c.gifPictures[gifAtt.id] == gifFile2 && c.thumbnails[gifAtt.id] != nil && c.gifShapes[gifAtt.id] == Board.GIFShape(width: 48, height: 32)
              && Board.drawsGIFInline(gifAtt, shape: c.gifShapes[gifAtt.id]), "a GIF's whole file and shape are kept beside its still, and its card draws it inline")
        let pngAtt = Board.Attachment(id: "4444444444444444444444bb", name: "p.png", type: "image/png", size: big.count, kind: "image",
                                      url: "/api/attachment/4444444444444444444444bb", preview: "/api/attachment/4444444444444444444444bb/preview")
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadThumbnail(pngAtt)
        check(c.gifPictures[pngAtt.id] == nil && c.gifShapes[pngAtt.id] == nil && c.thumbnails[pngAtt.id] != nil, "CONTROL: a PNG keeps only its still")
        c.dropPreviewImages()
        check(c.gifPictures[gifAtt.id] == gifFile2, "a memory warning keeps the GIF files (its card would shrink under the reader)")
        w.attachmentAnswer = (200, "image/gif", gifFile2)
        for n in 0..<BoardClient.gifPictureCap {
            let id = String(format: "5555555555555555555555%02d", n)
            await c.loadThumbnail(Board.Attachment(id: id, name: "g.gif", type: "image/gif", size: gifFile2.count, kind: "image",
                                                   url: "/api/attachment/" + id, preview: "/api/attachment/" + id + "/preview"))
        }
        check(c.gifPictures.count == BoardClient.gifPictureCap && c.gifPictures[gifAtt.id] == nil && c.gifShapes[gifAtt.id] != nil,
              "past the cap the oldest GIF file goes, and its shape stays so its card keeps its room")
        await c.loadThumbnail(gifAtt)
        check(c.gifPictures[gifAtt.id] == gifFile2, "a GIF that went is fetched again when its card is drawn again")
        // Drawing a held GIF again makes it the newest, so the next one to come pushes out another, not it.
        for n in 0..<(BoardClient.gifPictureCap - 1) {
            let id = String(format: "6666666666666666666666%02d", n)
            await c.loadThumbnail(Board.Attachment(id: id, name: "g.gif", type: "image/gif", size: gifFile2.count, kind: "image",
                                                   url: "/api/attachment/" + id, preview: "/api/attachment/" + id + "/preview"))
        }
        await c.loadThumbnail(gifAtt)
        let lateGIF = Board.Attachment(id: "777777777777777777777700", name: "g.gif", type: "image/gif", size: gifFile2.count, kind: "image",
                                    url: "/api/attachment/777777777777777777777700", preview: "/api/attachment/777777777777777777777700/preview")
        await c.loadThumbnail(lateGIF)
        check(c.gifPictures[gifAtt.id] != nil && c.gifPictures["666666666666666666666600"] == nil,
              "a GIF drawn again stays; the oldest one not drawn again goes")
        // kosmos#10095: but not forever: after BoardClient.thumbnailTries failures it is not downloaded again for a while.
        // The client's poll is stopped for these checks (it keeps the Mac it holds), so only the test moves the clock.
        c.stop()
        for _ in 0..<5 { await Task.yield() }   // a poll turn already under way finishes before the clock is read
        let stubborn = Board.Attachment(id: "9999999999999999999999ee", name: "s.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                        url: "/api/attachment/9999999999999999999999ee", preview: "/api/attachment/9999999999999999999999ee/preview")
        w.attachmentAnswer = (503, "application/json", Data("{}".utf8))
        let beforeStubborn = w.attachmentAsks.count
        for _ in 0..<(BoardClient.thumbnailTries + 2) { await c.loadThumbnail(stubborn) }
        let gaveUp = w.clock
        check(w.attachmentAsks.count - beforeStubborn == BoardClient.thumbnailTries,
              "a picture that keeps failing is downloaded thumbnailTries times, then not again")
        // A row scrolled away (its task cancelled, the download with it: no answer) is not a failure: it uses up no try.
        // The fake send ignores cancellation, so "no answer" here is set by the test (attachmentAnswer nil), with the task
        // cancelled before it starts; a cancellation arriving mid-download is not modelled.
        let scrolled = Board.Attachment(id: "999999999999999999999a11", name: "c.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                        url: "/api/attachment/999999999999999999999a11", preview: "/api/attachment/999999999999999999999a11/preview")
        w.attachmentAnswer = nil
        let beforeScrolled = w.attachmentAsks.count
        for _ in 0..<(BoardClient.thumbnailTries + 1) {
            let t = Task { @MainActor in await c.loadThumbnail(scrolled) }
            t.cancel(); await t.value
        }
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadThumbnail(scrolled)
        check(w.attachmentAsks.count - beforeScrolled == BoardClient.thumbnailTries + 2 && c.thumbnails[scrolled.id] != nil,
              "cancelled loads ask again and count no try (the load after them still downloads, and draws)")
        // A download that finished as its row scrolled away is kept, not fetched again (the fake send answers despite the
        // cancel: this guards the cancel branch from being widened to answers that arrived).
        let lateDone = Board.Attachment(id: "999999999999999999999a22", name: "l.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                    url: "/api/attachment/999999999999999999999a22", preview: "/api/attachment/999999999999999999999a22/preview")
        let tLate = Task { @MainActor in await c.loadThumbnail(lateDone) }
        tLate.cancel(); await tLate.value
        let afterLate = w.attachmentAsks.count
        await c.loadThumbnail(lateDone)
        check(c.thumbnails[lateDone.id] != nil && w.attachmentAsks.count == afterLate, "a finished download is kept even when its row has scrolled away")
        // No answer at all counts the same way.
        let silentPic = Board.Attachment(id: "9999999999999999999999ff", name: "n.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                         url: "/api/attachment/9999999999999999999999ff", preview: "/api/attachment/9999999999999999999999ff/preview")
        w.attachmentAnswer = nil
        let beforeSilent = w.attachmentAsks.count
        for _ in 0..<(BoardClient.thumbnailTries + 2) { await c.loadThumbnail(silentPic) }
        check(w.attachmentAsks.count - beforeSilent == BoardClient.thumbnailTries, "no answer: downloaded thumbnailTries times, then not again")
        // Before thumbnailRetryAfter has passed it is still not asked; after it, it has thumbnailTries fresh tries, and it draws
        // when the Mac answers.
        w.attachmentAnswer = (503, "application/json", Data("{}".utf8))
        check(w.clock == gaveUp, "CONTROL: nothing else moved the clock")
        w.clock = gaveUp.addingTimeInterval(BoardClient.thumbnailRetryAfter - 1)
        let beforeWait = w.attachmentAsks.count
        await c.loadThumbnail(stubborn)
        check(w.attachmentAsks.count == beforeWait, "a picture that gave up is not asked again before the wait is over")
        w.clock = gaveUp.addingTimeInterval(BoardClient.thumbnailRetryAfter)
        let beforeFresh = w.attachmentAsks.count
        for _ in 0..<(BoardClient.thumbnailTries + 2) { await c.loadThumbnail(stubborn) }
        check(w.attachmentAsks.count - beforeFresh == BoardClient.thumbnailTries, "after the wait: thumbnailTries fresh downloads, then not again")
        w.clock += BoardClient.thumbnailRetryAfter
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadThumbnail(stubborn)
        check(c.thumbnails[stubborn.id] != nil, "after the next wait it is asked again, and draws")
        c.start()
        _ = await settle { isLive(c) }
        let gone = Board.Attachment(id: "9999999999999999999999bb", name: "g.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                    url: "/api/attachment/9999999999999999999999bb", preview: "/api/attachment/9999999999999999999999bb/preview")
        w.attachmentAnswer = (404, "application/json", Data("{}".utf8))
        await c.loadThumbnail(gone)
        let after404 = w.attachmentAsks.count
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadThumbnail(gone)
        check(w.attachmentAsks.count == after404 && c.thumbnails[gone.id] == nil, "a picture the Mac does not have (404) is not asked again")
        let svg = Board.Attachment(id: "9999999999999999999999cc", name: "logo.svg", type: "image/svg+xml", size: 1, kind: "image",
                                   url: "/api/attachment/9999999999999999999999cc", preview: "/api/attachment/9999999999999999999999cc/preview")
        w.attachmentAnswer = (200, "image/svg+xml", Data("<svg/>".utf8))
        await c.loadThumbnail(svg)
        let afterSvg = w.attachmentAsks.count
        await c.loadThumbnail(svg)
        check(w.attachmentAsks.count == afterSvg && c.thumbnails[svg.id] == nil, "a picture the phone cannot draw is not downloaded again")
        let signIn = Board.Attachment(id: "9999999999999999999999dd", name: "p.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                    url: "/api/attachment/9999999999999999999999dd", preview: "/api/attachment/9999999999999999999999dd/preview")
        w.attachmentAnswer = (200, "text/html", Data("<html>sign in</html>".utf8))
        await c.loadThumbnail(signIn)
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadThumbnail(signIn)
        check(c.thumbnails[signIn.id] != nil, "the gate's sign-in page in place of a picture is asked again")
        let asks = w.attachmentAsks.count
        await c.loadThumbnail(pdf2)
        check(w.attachmentAsks.count == asks, "and is asked for once")
        let doc = Board.Attachment(id: "222222222222222222222222", name: "b.docx", type: "", size: nil, kind: "other", url: "/api/attachment/222222222222222222222222", preview: nil)
        await c.loadThumbnail(doc)
        check(w.attachmentAsks.count == asks && c.thumbnails["222222222222222222222222"] == nil, "no preview: no request")
        // kosmos#7864: a link preview's picture, by the thumbnail loader's rules, decoded at most 900 px, the newest
        // BoardClient.previewImageCap kept.
        func lp(_ n: String) -> Board.LinkPreview {
            Board.LinkPreview(url: URL(string: "https://p\(n).example.com/")!, site: "p\(n).example.com", title: "P\(n)", description: nil,
                              image: "/api/unfurl/image?url=https%3A%2F%2Fp\(n).example.com%2Fog.png")
        }
        w.attachmentAnswer = (200, "image/png", Data([0x89, 0x50]))
        await c.loadPreviewImage(lp("bad"))
        check(c.previewImages[lp("bad").image!] == nil, "preview: bytes that are not a picture are no picture")
        let badAsks = w.attachmentAsks.count
        await c.loadPreviewImage(lp("bad"))
        check(w.attachmentAsks.count == badAsks, "preview: a picture the phone cannot draw is not downloaded again")
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadPreviewImage(lp("ok"))
        check(c.previewImages[lp("ok").image!].map { max($0.width, $0.height) } == 900, "preview: the 1200 px picture is kept at 900 px")
        check(w.attachmentAsks.last == lp("ok").image!, "preview: the picture comes from the Mac's unfurl route")
        w.attachmentAnswer = (503, "application/json", Data("{}".utf8))
        await c.loadPreviewImage(lp("flaky"))
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadPreviewImage(lp("flaky"))
        check(c.previewImages[lp("flaky").image!] != nil, "preview: a 5xx is asked again")
        w.attachmentAnswer = (404, "application/json", Data("{}".utf8))
        await c.loadPreviewImage(lp("gone"))
        let goneAsks = w.attachmentAsks.count
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadPreviewImage(lp("gone"))
        check(w.attachmentAsks.count == goneAsks && c.previewImages[lp("gone").image!] == nil, "preview: a 404 is not asked again")
        w.attachmentAnswer = (200, "text/html", Data("<html>sign in</html>".utf8))
        await c.loadPreviewImage(lp("gate"))
        w.attachmentAnswer = (200, "image/png", big)
        await c.loadPreviewImage(lp("gate"))
        check(c.previewImages[lp("gate").image!] != nil, "preview: the gate's sign-in page in place of a picture is asked again")
        let onceAsks = w.attachmentAsks.count
        await c.loadPreviewImage(lp("ok"))
        check(w.attachmentAsks.count == onceAsks, "preview: a picture kept is asked for once")
        let noPic = Board.LinkPreview(url: URL(string: "https://np.example.com/")!, site: "np.example.com", title: "NP", description: nil, image: nil)
        await c.loadPreviewImage(noPic)
        check(w.attachmentAsks.count == onceAsks, "preview: no picture, no request")
        for i in 0..<(BoardClient.previewImageCap + 1) { await c.loadPreviewImage(lp("cap\(i)")) }
        check(c.previewImages.count == BoardClient.previewImageCap, "preview: at most \(BoardClient.previewImageCap) pictures are kept")
        check(c.previewImages[lp("cap0").image!] == nil && c.previewImages[lp("cap\(BoardClient.previewImageCap)").image!] != nil, "preview: the oldest goes first")
        let capAsks = w.attachmentAsks.count
        await c.loadPreviewImage(lp("cap0"))
        check(w.attachmentAsks.count == capAsks + 1 && c.previewImages[lp("cap0").image!] != nil, "preview: one dropped for room is fetched again when drawn")
        let keyKept = c.previewTaskKey(lp("cap0"))
        check(keyKept?.hasSuffix("#kept#\(c.previewGeneration)") == true, "preview: a kept picture's task key says kept")
        check(c.previewTaskKey(nil) == nil && c.previewTaskKey(Board.LinkPreview(url: URL(string: "https://n.example.com/")!, site: "n", title: "N", description: nil, image: nil)) == nil, "preview: no picture, no task key")
        c.dropPreviewImages()
        check(c.previewImages.isEmpty, "preview: a memory warning drops every picture")
        check(c.previewTaskKey(lp("cap0")) != keyKept && c.previewTaskKey(lp("cap0"))?.contains("#missing#") == true, "preview: after a drop the key changes, so a drawn card loads again")
        let dropAsks = w.attachmentAsks.count
        await c.loadPreviewImage(lp("cap0"))
        check(w.attachmentAsks.count == dropAsks + 1 && c.previewImages[lp("cap0").image!] != nil, "preview: and a card drawn after it fetches its picture again")
        // A picture on its way when the pictures are dropped is not kept after the drop.
        w.attachmentYields = 50
        let inFlight = Task { await c.loadPreviewImage(lp("inflight")) }
        _ = await settle { w.attachmentStarted.last == "/api/unfurl/image" && w.attachmentAsks.last == lp("inflight").image! }
        c.dropPreviewImages()
        await inFlight.value
        w.attachmentYields = 0
        check(c.previewImages[lp("inflight").image!] == nil, "preview: a picture on its way across a memory-warning drop is not kept")
        // A chat closing releases its pictures without the drop generation: a picture on its way for the next chat is kept.
        w.attachmentYields = 50
        let nextChat = Task { await c.loadPreviewImage(lp("nextchat")) }
        _ = await settle { w.attachmentAsks.last == lp("nextchat").image! }
        c.releasePreviewImages()
        await nextChat.value
        w.attachmentYields = 0
        check(c.previewImages[lp("nextchat").image!] != nil, "preview: closing a chat keeps a picture on its way for the next one")
        // A sign-out while a picture is on its way: it lands in nobody's chat.
        w.attachmentYields = 50
        w.attachmentAnswer = (200, "image/png", big)
        let latePic = Board.Attachment(id: "6666666666666666666666bb", name: "l.pdf", type: "application/pdf", size: 1, kind: "pdf",
                                       url: "/api/attachment/6666666666666666666666bb", preview: "/api/attachment/6666666666666666666666bb/preview")
        let picTask = Task { await c.loadThumbnail(latePic) }
        _ = await settle { w.attachmentStarted.last == "/api/attachment/6666666666666666666666bb/preview" }
        c.accountChanged(why: "a test account change")
        await picTask.value
        check(c.thumbnails[latePic.id] == nil, "a picture fetched across a sign-out is not kept for the next account")
        _ = await settle { isLive(c) }
        // kosmos#7864: the same for a link preview's picture on its way.
        w.attachmentYields = 50
        w.attachmentAnswer = (200, "image/png", big)
        let latePreview = Board.LinkPreview(url: URL(string: "https://late.example.com/")!, site: "late.example.com", title: "Late", description: nil,
                                            image: "/api/unfurl/image?url=https%3A%2F%2Flate.example.com%2Fog.png")
        let previewTask = Task { await c.loadPreviewImage(latePreview) }
        _ = await settle { w.attachmentStarted.last?.hasPrefix("/api/unfurl/image") == true }
        c.accountChanged(why: "a test account change")
        await previewTask.value
        check(c.previewImages[latePreview.image!] == nil, "preview: a picture fetched across a sign-out is not kept for the next account")
        w.attachmentYields = 0
        _ = await settle { isLive(c) }
        // A sign-out while a file is on its way: nothing is written afterwards.
        w.attachmentYields = 50
        w.attachmentAnswer = (200, "application/pdf", Data("%PDF-1.4 late".utf8))
        let late = Task { await c.fetchFile(Board.Attachment(id: "6666666666666666666666aa", name: "late.pdf", type: "application/pdf", size: 1,
                                                             kind: "pdf", url: "/api/attachment/6666666666666666666666aa", preview: nil)) }
        _ = await settle { w.attachmentStarted.last == "/api/attachment/6666666666666666666666aa" }
        c.accountChanged(why: "a test account change")
        let lateFile = await late.value
        check(lateFile == nil && !FileManager.default.fileExists(atPath: testFiles.appendingPathComponent("6666666666666666666666aa").path),
              "a file fetched across a sign-out is not written")
        w.attachmentYields = 0
        _ = await settle { isLive(c) }
        _ = await c.fetchFile(pdf)
        check(FileManager.default.fileExists(atPath: testFiles.path), "CONTROL: the opened file's folder exists")
        c.accountChanged(why: "a test account change")
        check(!FileManager.default.fileExists(atPath: testFiles.path) && c.thumbnails.isEmpty, "a sign-out removes opened files and pictures")
        check(c.previewImages.isEmpty, "preview: a sign-out removes the link preview pictures too")
        c.stop()
    }
    do {
        // kosmos#7016 part 3: a page of earlier messages through the client, against the fake Mac.
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        let first = await c.olderPage("dana", before: 1)
        if case .page(let rows, _, let older) = first {
            check(rows.map(\.text) == ["first"] && older == 0 && w.olderAsks.last == "before=1", "a page before position 1")
        } else { check(false, "a page before position 1") }
        w.olderAnswer = (200, #"{"messages":[],"olderCount":0}"#)
        let moved = await c.olderPage("dana", before: 5)
        check(moved == .moved, "an answer that is not the range asked for is the thread moving")
        w.olderAnswer = nil
        let silent = await c.olderPage("dana", before: 5)
        check(silent == .failed(Board.olderFailed), "no answer is a failure in the board's words")
        // A reset while a page is on its way: the page belongs to the chat before.
        w.olderAnswer = (200, #"{"messages":[{"at":"2026-10-20T10:00:00Z","text":"x","from":"dana"}],"olderCount":0}"#)
        w.onOlder = { MainActor.assumeIsolated { c.accountChanged(why: "a test account change") } }
        let across = await c.olderPage("dana", before: 1)
        check(across == nil, "a page that crossed a sign-out is dropped")
        c.stop()
    }
    do {
        // An agent that is not running: a failed send cannot be retried until it runs again (the spec, state 5).
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"gus","name":"Gus","state":"stopped","running":false}]}"#)
        c.start()
        _ = await settle { isLive(c) }
        let gus = c.agents.first { $0.session == "gus" }!
        w.sendQueue = [(409, #"{"error":"Gus is not running"}"#)]
        await c.post("Hello", to: gus)
        let sent = w.posted.count
        await c.retry(c.pending["gus"]!.last!.id, to: gus)
        check(w.posted.count == sent && !c.isRunning(gus), "no retry while it is not running")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"gus","name":"Gus","state":"idle"}]}"#)
        _ = await settle { c.isRunning(gus) }
        await c.retry(c.pending["gus"]!.last!.id, to: gus)
        check(w.posted.count == sent + 1, "and once it runs, a tap sends it again")
        c.stop()
    }
    do {
        // Not connected: a read is no answer and a send is not sent, never a crash or a silent drop.
        let (c, w, _, _) = make(nil)
        let dana = Board.Agent(session: "dana", name: "Dana", role: nil, state: "working", task: nil, needsYou: false)
        let noMacRead = await c.thread(for: "dana")
        check(noMacRead == .noAnswer, "no Mac, no conversation")
        await c.post("Hello", to: dana)
        check(c.pending["dana"]?.first?.state == .failed(reason: nil) && w.posted.isEmpty, "no Mac: shown as not sent, nothing posted")
        c.drafts["dana"] = "half a thought"
        check(c.drafts["dana"] == "half a thought", "a chat's unsent words are kept by the client")
    }

    section("native board loop: a Mac that has just started")
    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        w.statusQueue = [(401, "{}"), (401, "{}")]
        let before = w.count("/api/status")
        let ok4 = await settle { w.count("/api/status") >= before + 4 }
        check(ok4, "it keeps polling through 401s")
        check(w.count("/v1/account/handoff") == 1 && isLive(c), "two 401s within 15 s of a working session keep it (no new sign-in)")
        w.statusDefault = (401, "{}")
        let ok5 = await settle { w.count("/v1/account/handoff") == 2 }
        check(ok5, "401s past the 15 s grace sign in again")
        c.stop()
    }

    section("native board loop: a renewed session of the same account (kosmos#8959 slice B1b)")
    do {
        // Setting up a second step hands back a fresh session for the SAME account. Moved across first, start() then
        // reads it as the same account: the list, an open draft and the kept Mac session stay, with no new sign-in to
        // the Mac and no admission counted. (The "another account" case below is the control: the same swap without
        // sessionRenewed clears the list and signs in to the Mac again.)
        let (c, w, sessions, macs) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        c.drafts["dana"] = "half a thought"
        w.threadAnswer = (200, #"{"messages":[{"at":"2026-11-02T20:00:01.000Z","text":"Morning Dana","from":null}],"olderCount":3}"#)
        _ = await c.threadRead(for: "dana")
        check(c.keptThread(for: "dana")?.rows.first?.text == "Morning Dana", "CONTROL: a thread is kept before the renewal")
        let admissionsBefore = c.admissions, handoffsBefore = w.count("/v1/account/handoff")
        c.sessionRenewed(from: "kst9", to: "kst2")   // not the session held: nothing moves
        check(Board.usableSaved(macs.value, session: "kst1", coordinator: coordinator) != nil, "CONTROL: a renewal from a session not held moves nothing")
        c.sessionRenewed(from: "kst1", to: "kst2")
        sessions.value = "kst2"
        c.start()
        check(!c.agents.isEmpty, "a renewal keeps the list")
        check(c.drafts["dana"] == "half a thought", "and the open draft")
        check(Board.usableSaved(macs.value, session: "kst2", coordinator: coordinator) != nil, "and the kept Mac session, now under the fresh session")
        check(c.admissions == admissionsBefore, "a renewal is not a new admission")
        _ = await settle { isLive(c) }
        check(w.count("/v1/account/handoff") == handoffsBefore, "no new sign-in to the Mac")
        check(c.admittedUnder == "kst2", "the board is held under the fresh session")
        check(c.keptThread(for: "dana")?.rows.first?.text == "Morning Dana", "the kept thread is found under the fresh session")
        c.stop()
    }
    section("native board loop: sign-out and another account")
    do {
        let (c, w, sessions, macs) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        sessions.value = "kst2"
        c.start()
        check(c.agents.isEmpty, "another account's sign-in clears the old list at once")
        let ok6 = await settle { isLive(c) && Board.usableSaved(macs.value, session: "kst2", coordinator: coordinator) != nil }
        check(ok6, "and connects again under the new account")
        check(w.count("/v1/account/handoff") == 2, "with its own sign-in to the Mac")
        let readBefore = !c.heardFrom.isEmpty
        sessions.value = nil
        c.start()
        let ok7 = await settle { c.phase == .signedOut } && c.agents.isEmpty
        check(ok7, "signed out: nothing shown")
        check(readBefore && c.heardFrom.isEmpty && c.lastHeard(address: "studio.kosmosplus.com", name: "Studio") == nil,
              "kosmos#7416 review 2: signed out, no read times are kept for the next account (CONTROL: there were some)")
        check(macs.value != nil, "the kept Mac session is left for the sign-out itself to delete (PushNotificationManager)")
        c.stop()
    }

    section("native board loop: not answering, and Try again")
    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        w.statusDefault = nil
        let ok8 = await settle { c.phase == .unreachable(mac: "Studio") }
        check(ok8, "three refreshes with no answer say the Mac is not answering")
        // kosmos#7416 review 1: the time is this app's own last good read (the fake clock, about 1,000,000), not the
        // list's last_seen (100), which is as old as the list's one read.
        let heard = c.lastHeard(address: c.failingAddress, name: "Studio") ?? 0
        check(c.failingAddress == "studio.kosmosplus.com" && heard > 100 && heard <= w.clock.timeIntervalSince1970,
              "kosmos#7416: the not-answering time is the app's last good read of that Mac, not the list's older last_seen")
        let lists = w.count("/v1/account/macs")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"}]}"#)
        c.retry()
        let ok9 = await settle { isLive(c) } && w.count("/v1/account/macs") == lists
        check(ok9, "the first Try again reuses the Mac session (the Mac may only have slept)")
        w.statusDefault = nil
        _ = await settle { c.phase == .unreachable(mac: "Studio") }
        c.retry()
        _ = await settle { c.phase == .unreachable(mac: "Studio") }
        c.retry()
        let ok10 = await settle { w.count("/v1/account/macs") == lists + 1 }
        check(ok10, "a second Try again in a row asks Kosmos+ for the Macs afresh")
        c.stop()
    }

    section("native board loop: one or two missed session requests are not \"not answering\" (kosmos#7197)")
    do {
        // Josh, 10-26 08:29: the relay delivered the request to his Mac and the app said "isn't answering" on the first
        // miss. Two misses, then the gate answers: the board opens, and the screen never said the Mac was not answering.
        let (c, w, _, _) = make("kst1")
        w.sessionNoAnswerFirst = 2
        var saidUnreachable = false
        c.start()
        let opened = await settle {
            if case .unreachable = c.phase { saidUnreachable = true }
            return isLive(c)
        }
        check(opened && !saidUnreachable && w.sessionNoAnswerFirst == 0, "two misses then an answer: live, never \"not answering\"")
        check(c.shownMacName == "Studio", "the shown Mac is named for a chat that stops updating while the phase names none")
        c.stop()
        // CONTROL: three misses in a row still say it, naming the Mac.
        let (c2, w2, _, _) = make("kst1")
        w2.sessionNoAnswer = true
        c2.start()
        let said = await settle { c2.phase == .unreachable(mac: "Studio") }
        check(said, "CONTROL: three misses in a row say the Mac (Studio) is not answering")
        check(w2.count("/_kosmos/session") == 3, "after exactly three session requests, not one: \(w2.count("/_kosmos/session"))")
        c2.stop()
    }

    section("native board loop: an ended session is never restored")
    do {
        // Review iteration 13: after the Mac ended the kept session and the reconnect found no answer, the first Try
        // again restored the same ended cookie.
        let (c, w, _, macs) = make("kst1", kept: keptRecord("kst1", cookie: "kept"))
        w.statusQueue = [(401, "{}")]
        w.sessionNoAnswer = true
        c.start()
        let ok20 = await settle { c.phase == .unreachable(mac: "Studio") }
        check(ok20 && macs.value == nil, "a kept session the Mac ended is deleted, not kept for later")
        w.sessionNoAnswer = false
        c.retry()
        let ok21 = await settle { isLive(c) }
        check(ok21 && w.count("/v1/account/handoff") >= 2, "Try again then signs in fresh rather than restoring the ended cookie")
        c.stop()
    }

    section("native board loop: the cookie sent, and the failure screens")
    do {
        let (c, w, _, _) = make("kst1", kept: keptRecord("kst1", cookie: "kept"))
        c.start()
        let ok30 = await settle { isLive(c) }
        check(ok30 && w.presented.first == "kept", "a kept session's cookie is the one presented to the Mac")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1", kept: keptRecord("kst1", cookie: "kept"))
        w.statusQueue = [(401, "{}")]
        w.admitKeyedApart = true
        c.start()
        let ok31 = await settle { isLive(c) }
        check(ok31 && w.presented.last == "fresh-1", "after the Mac ends it, only the new cookie is presented, never the ended one beside it")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1")
        w.macsStatus = 401
        c.start()
        let ok32 = await settle { c.phase == .signedOut }
        check(ok32, "Kosmos+ answering 401 means signed out")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1")
        w.macsStatus = 403
        c.start()
        let ok33 = await settle { c.phase == .kosmosPlusRefused }
        check(ok33, "Kosmos+ answering 403: its own refusal, not the Mac's")
        c.stop()
    }
    // kosmos#9863: the tries under an open chat, counted in the client itself (BoardClient.heldRetries, heldGaveUp), not only
    // through the pure functions they feed. A counter that never counted, never stopped or never reset would pass those.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsStatus = 403
        c.start()
        let refused = { await settle { c.phase == .kosmosPlusRefused } }
        var ok = await refused()
        check(ok && c.heldRefusalTries == 0 && c.heldStillTrying && c.heldHasStep && !c.releasesHeldPage, "#9863: a refusal under a chat starts with every try left")
        let limit = Board.heldRetryLimit(refusal: true)
        var asked = w.count("/v1/account/macs")
        var eachAsked = true
        for n in 1...limit {
            c.retryUnderChat()
            ok = await settle { w.count("/v1/account/macs") > asked }
            eachAsked = eachAsked && ok && c.heldRefusalTries == n
            _ = await refused()
            eachAsked = eachAsked && w.count("/v1/account/macs") == asked + 1   // one ask a try, so no try rides on the last one's
            asked = w.count("/v1/account/macs")
        }
        check(eachAsked && c.heldRefusalTries == limit, "#9863: each try under the chat is counted and really asks Kosmos+ again (\(c.heldRefusalTries) of \(limit))")
        check(!c.heldStillTrying && c.heldHasStep && !c.heldGaveUp && !c.releasesHeldPage, "#9863: out of tries, one step is left (giving up) and the page is still kept")
        c.retryUnderChat()
        let stillRefused = c.phase == .kosmosPlusRefused   // read at once: a try would have set the phase to starting
        for _ in 0..<200 { await Task.yield() }
        check(stillRefused && c.heldGaveUp && c.releasesHeldPage && c.heldRefusalTries == limit && !c.heldHasStep && w.count("/v1/account/macs") == asked,
              "#9863: the next step gives up: the page is released, nothing more is asked, nothing is left to do (asked \(w.count("/v1/account/macs")) vs \(asked))")
        c.retryUnderChat()
        let stillRefusedAfter = c.phase == .kosmosPlusRefused   // read at once, as above
        for _ in 0..<200 { await Task.yield() }
        check(stillRefusedAfter && c.heldRefusalTries == limit && c.heldGaveUp && w.count("/v1/account/macs") == asked, "#9863: a further step after giving up changes nothing and asks nothing")
        // The person's own Try again starts the count over and the give-up no longer stands.
        c.retry()
        check(c.heldRefusalTries == 0 && !c.heldGaveUp, "#9863: Try again resets the count and the give-up")
        ok = await refused()
        check(ok && c.heldStillTrying && c.heldHasStep && !c.releasesHeldPage, "#9863: and a refusal after it has every try again, with the page kept")
        // Live again resets both, with nobody pressing anything: use up the tries and give up first, so the give-up is
        // standing when the board answers.
        var refilled = true
        for _ in 0..<limit { c.retryUnderChat(); let back = await refused(); refilled = refilled && back }
        c.retryUnderChat()
        check(refilled && c.heldRefusalTries == limit && c.heldGaveUp, "#9863 premise: out of tries and given up before the board answers (\(c.heldRefusalTries), gave up \(c.heldGaveUp))")
        w.macsStatus = 200
        // A plain restart (as a return to the front makes) resets nothing itself; it is the board turning live that does.
        c.start()
        check(c.heldRefusalTries == limit && c.heldGaveUp && !c.releasesHeldPage, "#9863 premise: a restart alone resets nothing, and outside a refusal a give-up releases no page")
        ok = await settle { isLive(c) }
        check(ok && c.heldRefusalTries == 0 && !c.heldGaveUp, "#9863: the board answering again starts the tries over (live \(ok), count \(c.heldRefusalTries))")
        c.stop()
    }
    // kosmos#9863: where the cause is outside this phone (Kosmos+ not answering) the tries stop at their limit and never give up.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsStatus = 503
        c.start()
        let down = { await settle { c.phase == .kosmosPlusDown } }
        var ok = await down()
        check(ok && c.heldOutageTries == 0 && c.heldStillTrying, "#9863: not answering under a chat starts with every try left")
        let limit = Board.heldRetryLimit(refusal: false)
        var askedDown = w.count("/v1/account/macs"); var eachAskedDown = true
        for n in 1...limit {
            c.retryUnderChat()
            ok = await settle { w.count("/v1/account/macs") > askedDown }
            eachAskedDown = eachAskedDown && ok && c.heldOutageTries == n
            ok = await down()
            eachAskedDown = eachAskedDown && ok && w.count("/v1/account/macs") == askedDown + 1
            askedDown = w.count("/v1/account/macs")
        }
        check(ok && eachAskedDown && c.heldOutageTries == limit && !c.heldStillTrying && !c.heldHasStep && !c.heldGaveUp, "#9863: not answering stops at \(limit) tries with nothing left to do (\(c.heldOutageTries))")
        let asked = w.count("/v1/account/macs")
        c.retryUnderChat()
        let stillDown = c.phase == .kosmosPlusDown   // read at once: a try would have set the phase to starting
        for _ in 0..<200 { await Task.yield() }
        check(stillDown && c.heldOutageTries == limit && !c.heldGaveUp && !c.releasesHeldPage && w.count("/v1/account/macs") == asked, "#9863: a step past the limit neither counts nor gives up, and nothing more is asked, so the chat stays")
        // Train 1 reviews 3 and 4: those twenty tries were not a refusal's. Kosmos+ comes back and the computer refuses for
        // a moment: the first step under the chat is a try on the refusal's own count, never an immediate give-up, and
        // the outage's count is untouched.
        w.macsStatus = 403
        c.start()
        ok = await settle { c.phase == .kosmosPlusRefused }
        let askedBefore = w.count("/v1/account/macs")
        check(ok && c.heldStillTrying && c.heldRetries == 0, "train 1 review 4: in the refusal, before any step, the count that applies is the refusal's (\(c.heldRetries))")
        c.retryUnderChat()
        let tried = await settle { w.count("/v1/account/macs") > askedBefore }
        check(ok && tried && c.heldRefusalTries == 1 && c.heldOutageTries == limit && !c.heldGaveUp,
              "train 1 review 3: a refusal after an outage starts its own tries (refusal \(c.heldRefusalTries), outage \(c.heldOutageTries), gave up \(c.heldGaveUp))")
        // Alternating does not start either count over: back in the outage, nothing is left to try there.
        w.macsStatus = 503
        c.start()
        ok = await settle { c.phase == .kosmosPlusDown }
        check(ok && !c.heldStillTrying && c.heldRetries == limit && c.heldRefusalTries == 1, "train 1 review 4: back in the outage its count still stands at the limit, so a connection that alternates cannot ask for ever")
        // Train 1 review 5: both counts start over on Try again, when a chat comes on screen, and when the board answers.
        c.retry()
        check(c.heldOutageTries == 0 && c.heldRefusalTries == 0, "train 1 review 5: Try again starts both counts over")
        ok = await settle { c.phase == .kosmosPlusDown }
        c.retryUnderChat(); _ = await settle { c.heldOutageTries == 1 && c.phase == .kosmosPlusDown }
        w.macsStatus = 403; c.start(); _ = await settle { c.phase == .kosmosPlusRefused }
        c.retryUnderChat(); _ = await settle { c.heldRefusalTries == 1 && c.phase == .kosmosPlusRefused }
        check(c.heldOutageTries == 1 && c.heldRefusalTries == 1, "train 1 review 5 premise: one try counted of each kind")
        c.heldStartOver()
        check(c.heldOutageTries == 0 && c.heldRefusalTries == 0 && !c.heldGaveUp && c.phase == .kosmosPlusRefused, "train 1 review 5: a chat coming on screen starts both counts over and asks nothing")
        c.retryUnderChat(); _ = await settle { c.heldRefusalTries == 1 && c.phase == .kosmosPlusRefused }
        w.macsStatus = 503; c.start(); _ = await settle { c.phase == .kosmosPlusDown }
        c.retryUnderChat(); _ = await settle { c.heldOutageTries == 1 && c.phase == .kosmosPlusDown }
        w.macsStatus = 200; c.start()
        ok = await settle { isLive(c) }
        check(ok && c.heldOutageTries == 0 && c.heldRefusalTries == 0, "train 1 review 5: the board answering starts both counts over (live \(ok), outage \(c.heldOutageTries), refusal \(c.heldRefusalTries))")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1")
        w.sessionAnswer = (403, #"{"pending":false,"denied":true}"#)
        c.start()
        let ok34 = await settle { c.phase == .denied(mac: "Studio") }
        check(ok34, "the Mac denying this iPhone says so")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1")
        w.sessionAnswer = (403, #"{"because":"that sign-in is not valid any more"}"#)
        c.start()
        let ok35 = await settle { c.phase == .macRefused(mac: "Studio") }
        check(ok35 && w.count("/v1/account/handoff") == 7, "a gate that keeps refusing gets six fresh handoffs, then says it did not accept the sign-in")
        c.stop()
    }

    section("native board loop: rows hold still until pull to refresh")
    do {
        let (c, w, _, _) = make("kst1")
        check(c.agentSort == .talked, "kosmos#7421: a new phone starts on the desktop's default, Last talked to")
        c.setAgentSort(.needs, projects: [:])   // kosmos#7421: the order these rows are held in, Needs you first
        w.statusDefault = (200, #"{"agents":[{"sessionName":"zed","name":"Zed","state":"working"},{"sessionName":"amy","name":"Amy","state":"idle"}]}"#)
        c.start()
        let ok40 = await settle { isLive(c) }
        check(ok40 && c.agents.map(\.session) == ["zed", "amy"], "on appear the list is sorted (working before quiet)")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"zed","name":"Zed","state":"idle"},{"sessionName":"amy","name":"Amy","state":"needs_you","stateReportedBy":"agent"}]}"#)
        let polls = w.count("/api/status")
        let ok41 = await settle { w.count("/api/status") >= polls + 2 && c.agents.first?.state == "idle" }
        check(ok41 && c.agents.map(\.session) == ["zed", "amy"], "a live update changes the rows in place and does not move them")
        await c.refreshNow()
        check(c.agents.map(\.session) == ["amy", "zed"], "pull to refresh re-sorts (Amy's question first)")
        c.stop()
    }

    section("native board loop: pictures")
    do {
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","hasAvatar":true,"avatarVer":1}]}"#)
        c.start()
        let ok50 = await settle { c.pictures["dana"] != nil }
        check(ok50 && w.count("/api/agent/dana/avatar") == 1, "an agent's picture is fetched once for its version")
        let polls = w.count("/api/status")
        _ = await settle { w.count("/api/status") >= polls + 3 }
        check(w.count("/api/agent/dana/avatar") == 1, "and not again while the version is the same")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1")
        w.pictureAsPage = true
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","hasAvatar":true,"avatarVer":1}]}"#)
        c.start()
        let ok51 = await settle { w.count("/api/agent/dana/avatar") >= 2 }
        check(ok51 && c.pictures["dana"] == nil, "the gate's sign-in page is never taken for a picture, and it is asked for again")
        w.pictureAsPage = false
        let ok52 = await settle { c.pictures["dana"] != nil }
        check(ok52, "and the picture arrives once the Mac answers with one")
        c.stop()
    }

    do {
        let (c, w, _, _) = make("kst1")
        w.pictureAsPage = true
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","hasAvatar":true,"avatarVer":7}]}"#)
        c.start()
        _ = await settle { w.count("/api/agent/dana/avatar") >= 3 }
        let polls = w.count("/api/status")
        _ = await settle { w.count("/api/status") >= polls + 4 }
        check(w.count("/api/agent/dana/avatar") == 3, "a picture that keeps failing is asked for three times per version, then left")
        c.stop()
    }
    // kosmos#7677: pictures kept on the phone between launches.
    do {
        let kept = testAvatars.appendingPathComponent("relaunch-\(UUID().uuidString)", isDirectory: true)
        let status = #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","hasAvatar":true,"avatarVer":1}]}"#
        let (c1, w1, _, _) = make("kst1", avatars: kept)
        w1.statusDefault = (200, status)
        c1.start()
        let fetched = await settle { c1.pictures["dana"] != nil }
        c1.stop()
        check(fetched && w1.count("/api/agent/dana/avatar") == 1, "the first launch fetches the picture")
        // A relaunch: a new client on the same folder, the same version, the same day.
        let (c2, w2, _, _) = make("kst1", avatars: kept)
        w2.statusDefault = (200, status)
        w2.clock = w1.clock
        c2.start()
        // Review 3: the first moment the list is there, the kept picture is already there with it (loaded before, not after).
        let listed = await settle { !c2.agents.isEmpty }
        check(listed && c2.pictures["dana"] != nil, "the kept picture is in place when the first list is")
        let shown = await settle { c2.pictures["dana"] != nil }
        check(shown && w2.count("/api/agent/dana/avatar") == 0, "a relaunch shows the kept picture with no picture request")
        let polls = w2.count("/api/status")
        _ = await settle { w2.count("/api/status") >= polls + 3 }
        check(w2.count("/api/agent/dana/avatar") == 0, "and asks for none while the version is the same and the picture is under a day old")
        c2.stop()
        // A day later: asked once again. Review 1: the Mac's picture route fails here, so a picture shown can only have come
        // from the phone's kept copy (a fresh fetch would also have made it non-nil).
        let (c3, w3, _, _) = make("kst1", avatars: kept)
        w3.statusDefault = (200, status)
        w3.pictureAsPage = true
        w3.clock = w1.clock.addingTimeInterval(Board.avatarRefresh + 60)
        c3.start()
        _ = await settle { w3.count("/api/agent/dana/avatar") >= 1 }
        check(c3.pictures["dana"] == w1.pictureBytes && w3.count("/api/agent/dana/avatar") >= 1,
              "a day later the kept picture shows and is asked for again")
        c3.stop()
        // A new version: asked at once, and the new picture replaces the kept one, in memory and on disk.
        let v2 = #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","hasAvatar":true,"avatarVer":2}]}"#
        let (c4, w4, _, _) = make("kst1", avatars: kept)
        w4.statusDefault = (200, v2)
        w4.pictureBytes = Data([0x89, 0x50, 0x4e, 0x47, 0x02])
        w4.clock = w3.clock
        c4.start()
        let replaced = await settle { c4.pictures["dana"] == w4.pictureBytes }
        check(replaced && w4.count("/api/agent/dana/avatar") == 1, "a new avatar version is fetched at once and replaces the picture")
        c4.stop()
        let (c5, w5, _, _) = make("kst1", avatars: kept)
        w5.statusDefault = (200, v2)
        w5.clock = w4.clock
        c5.start()
        let shown5 = await settle { c5.pictures["dana"] != nil }
        check(shown5 && c5.pictures["dana"] == w4.pictureBytes && w5.count("/api/agent/dana/avatar") == 0,
              "the next launch shows the new version's picture from the phone, with no picture request")
        c5.stop()
        // Review 3: a list that comes back empty (a board just restarted) keeps the kept pictures: the launch after it,
        // with the Mac's picture route failing, still shows dana's from the phone.
        let (ce, we, _, _) = make("kst1", avatars: kept)
        we.statusDefault = (200, #"{"agents":[]}"#)
        we.clock = w4.clock
        ce.start()
        let answered = await settle { we.count("/api/status") >= 2 }
        ce.stop()
        let (cf, wf, _, _) = make("kst1", avatars: kept)
        wf.statusDefault = (200, v2)
        wf.pictureAsPage = true
        wf.clock = w4.clock
        cf.start()
        _ = await settle { isLive(cf) }
        check(answered && cf.pictures["dana"] == w4.pictureBytes, "an empty list leaves the kept pictures for the next launch")
        cf.stop()
        // Review 1 (W1): the Mac drops the picture (hasAvatar false): it goes from memory and from the phone, and the
        // launch after that shows none.
        let none = #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","hasAvatar":false,"avatarVer":3}]}"#
        let (c6, w6, _, _) = make("kst1", avatars: kept)
        w6.statusDefault = (200, none)
        w6.clock = w4.clock
        c6.start()
        _ = await settle { isLive(c6) }
        check(isLive(c6) && c6.pictures["dana"] == nil, "a picture the Mac no longer has is not shown")
        c6.stop()
        let (c7, w7, _, _) = make("kst1", avatars: kept)
        w7.statusDefault = (200, status)   // listed with a picture again, so a kept file would be loaded and shown
        w7.pictureAsPage = true            // and the Mac cannot send it, so anything shown came from the phone
        w7.clock = w4.clock
        c7.start()
        _ = await settle { isLive(c7) }
        check(isLive(c7) && c7.pictures["dana"] == nil, "the dropped picture is gone from the phone too (no kept copy comes back)")
        c7.stop()
        try? FileManager.default.removeItem(at: kept)
    }
    // kosmos#7677 review 1 (W2, W3): a sign-out or another account deletes the kept pictures; a moment with no readable
    // session (the Keychain before the first unlock) does not.
    do {
        let kept = testAvatars.appendingPathComponent("account-\(UUID().uuidString)", isDirectory: true)
        let status = #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","hasAvatar":true,"avatarVer":1}]}"#
        let (c1, w1, _, _) = make("kst1", avatars: kept)
        w1.statusDefault = (200, status)
        c1.start()
        let fetched = await settle { c1.pictures["dana"] != nil }
        c1.stop()
        func keptFiles() -> Int { (FileManager.default.enumerator(atPath: kept.path)?.allObjects as? [String])?.filter { $0.hasSuffix(".img") }.count ?? 0 }
        check(fetched && keptFiles() == 1, "the picture is kept on the phone (the control for the two checks below)")
        let (c2, _, _, _) = make(nil, avatars: kept)
        c2.start()
        _ = await settle { false }   // a while with no session
        c2.stop()
        check(keptFiles() == 1, "no readable session (the Keychain not yet open) leaves the kept pictures")
        let (c3, w3, _, _) = make("kst1", avatars: kept)
        w3.statusDefault = (200, status)
        c3.start()
        _ = await settle { c3.pictures["dana"] != nil }
        c3.stop()            // stopped first: accountChanged restarts a running client, which could keep a picture again
        c3.accountChanged(why: "a test account change")
        check(!FileManager.default.fileExists(atPath: kept.path), "a sign-out or another account deletes the kept pictures")
        try? FileManager.default.removeItem(at: kept)
    }
    // kosmos#7677 review 3: another computer never shows this one's picture under the same agent name. The second computer
    // lists dana with a picture and cannot send one, so a picture shown there could only be the first computer's.
    do {
        let status = #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working","hasAvatar":true,"avatarVer":1}]}"#
        let (c, w, _, _) = make("kst1")
        w.statusDefault = (200, status)
        w.macsBody = #"{"macs":[{"name":"Studio","address":"studio.kosmosplus.com","last_seen":100},{"name":"Laptop","address":"laptop.kosmosplus.com","last_seen":90}]}"#
        c.start()
        let first = await settle { c.pictures["dana"] != nil }
        w.pictureAsPage = true
        c.showMac(address: "laptop.kosmosplus.com")
        func onLaptop() -> Bool { if case .live(let mac) = c.phase, !c.agents.isEmpty { return mac.address == "laptop.kosmosplus.com" }; return false }
        let moved = await settle { onLaptop() }
        check(first && moved && c.pictures["dana"] == nil, "switching computers never shows the first computer's picture of a same-named agent")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1")
        w.sessionAnswer = (403, #"{"pending":true,"code":"77"}"#)
        c.start()
        _ = await settle { c.phase == .waitingForAllow(mac: "Studio", code: "77") }
        let handoffs = w.count("/v1/account/handoff")
        await c.refreshNow()
        check(c.phase == .waitingForAllow(mac: "Studio", code: "77") && w.count("/v1/account/handoff") == handoffs, "pull to refresh while waiting for Allow changes nothing (no new sign-in, no second Allow)")
        c.stop()
    }

    section("kosmos#9111: the sign-in screen knocks while it waits, and the tab's start replaces that run")
    do {
        // The sign-in screen starts the run (ContentView.knockIfWaiting); then the tab appears and starts it again.
        let (c, w, _, _) = make("kst1")
        w.sessionAnswer = (403, #"{"pending":true,"code":"K7"}"#)
        c.start()
        let knocked = await settle { c.phase == .waitingForAllow(mac: "Studio", code: "K7") }
        check(knocked && w.count("/_kosmos/session") >= 1, "started from the sign-in screen, the run knocks at the Mac's gate and waits for Allow")
        c.start()   // the tab
        _ = await settle { w.count("/v1/account/handoff") == 2 }
        w.sessionAnswer = (200, #"{"ok":true}"#)
        let inside = await settle { isLive(c) }
        for _ in 0..<3000 { await Task.yield() }   // room for a second run, if one were left, to be let in too
        check(inside && w.admitted == 1 && w.count("/v1/account/handoff") == 2, "the tab's start replaced the sign-in screen's run: let in once, one handoff each (admitted \(w.admitted))")
        c.stop()
    }
    do {
        // Stopped when the person backs out of the wait: no more knocks.
        let (c, w, _, _) = make("kst1")
        w.sessionAnswer = (403, #"{"pending":true,"code":"K7"}"#)
        c.start()
        _ = await settle { c.phase == .waitingForAllow(mac: "Studio", code: "K7") }
        c.stop()
        let asked = w.count("/_kosmos/session")
        for _ in 0..<3000 { await Task.yield() }
        check(w.count("/_kosmos/session") == asked, "BoardClient.stop() (what the sign-in screen calls when the person backs out) ends the knocking")
    }
    do {
        typealias P = BoardClient.Phase
        let mac = Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true, lastSeen: 100)
        let waiting = SignIn.Step.allow(matchCode: "AB12", hasComputer: true)
        check(P.waitingForAllow(mac: "Studio", code: "K7").allowScreen(step: waiting) == .code("K7", mac: "Studio"), "the gate's code replaces Kosmos+'s, named with its Mac: it is the one that Mac shows (a v2 gate keys its own)")
        check(P.waitingForAllow(mac: "Studio", code: "AB12").allowScreen(step: waiting) == .keep, "the same code: nothing to change")
        check(P.waitingForAllow(mac: "Studio", code: nil).allowScreen(step: waiting) == .keep, "a gate with no code: Kosmos+'s stays")
        check(P.live(mac: mac).allowScreen(step: waiting) == .done, "let in: the screen moves on to the app")
        check(P.denied(mac: "Studio").allowScreen(step: waiting) == .knockAgain, "the gate's first no is knocked again: it can be old (a no turned into a fresh Allow reaches the Mac at its next poll)")
        check(P.denied(mac: "Studio").allowScreen(step: waiting, gateNoFor: 59) == .knockAgain, "a no for under a minute: still knocked again (an old no lasts one poll, 25 s at most)")
        check(P.denied(mac: "Studio").allowScreen(step: waiting, gateNoFor: 60) == .denied, "a no for a minute without a break is real (a v2 Mac's Not me, never told to Kosmos+): the screen says so")
        check(P.denied(mac: "Studio").allowScreen(step: .denied(asking: true), gateNoFor: 60) == .denied, "asked again and a lasting no: the screen says so")
        check(P.waitingForAllow(mac: "Studio", code: "K7").allowScreen(step: waiting, gateNoFor: 600) == .code("K7", mac: "Studio") && P.live(mac: mac).allowScreen(step: waiting, gateNoFor: 600) == .done, "how long a no lasted changes nothing for another answer")
        check(P.live(mac: mac).allowScreen(step: .denied(asking: true)) == .done, "asked again after a no, then let in: the screen moves on")
        check(P.denied(mac: "Studio").allowScreen(step: .denied(asking: true)) == .knockAgain, "asked again and the gate still says no: knocked again, not final (its denied list catches up at the next poll; a real no is Kosmos+'s to say)")
        for phase in [P.starting, .connecting(mac: "Studio"), .signedOut, .kosmosPlusRefused, .signInAgain(mac: "Studio"), .signInHere(mac: "Studio")] {
            check(phase.allowScreen(step: waiting) == .keep, "\(phase.word) while waiting: the screen keeps waiting, nothing knocks again (Continue to the app is still there)")
        }
        // Review 1: a run that gave up knocks again, or the wait is endless once more.
        for phase in [P.unreachable(mac: "Studio"), .macRefused(mac: "Studio"), .macHeld(mac: "Studio", because: nil), .kosmosPlusDown, .noMac] {
            check(phase.allowScreen(step: waiting) == .knockAgain, "\(phase.word) while waiting: knock again")
            check(phase.allowScreen(step: .denied(asking: true)) == .knockAgain, "\(phase.word) while asked again: knock again")
            check(phase.allowScreen(step: .email) == .keep, "\(phase.word) on another step: nothing")
        }
        check(P.live(mac: mac).allowScreen(step: .allow(matchCode: nil, hasComputer: false)) == .keep, "no computer yet: nothing knocks, nothing moves")
        check(P.live(mac: mac).allowScreen(step: .email) == .keep && P.live(mac: mac).allowScreen(step: .done) == .keep, "not waiting: the run's phase changes nothing on the sign-in screen")
        check(P.knocks(during: waiting) && P.knocks(during: .denied(asking: true)), "the steps that wait for the Mac knock")
        check(!P.knocks(during: .allow(matchCode: nil, hasComputer: false)) && !P.knocks(during: .denied(asking: false))
              && !P.knocks(during: .email) && !P.knocks(during: .done), "no computer, a final no, the email step, done: no knock")
    }

    section("native board loop: not answering clears by itself")
    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        w.statusDefault = nil
        _ = await settle { c.phase == .unreachable(mac: "Studio") }
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"}]}"#)
        let ok53 = await settle { isLive(c) }
        check(ok53 && w.count("/v1/account/handoff") == 1, "the next good read clears not answering, with no Try again and no new sign-in")
        c.stop()
    }

    section("native board loop: an old list is never shown as current")
    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) && c.fresh }
        c.stop()
        w.statusDefault = nil
        c.start()
        check(!c.fresh && !c.agents.isEmpty, "back on the tab, the earlier list is shown as not current until a new read")
        w.statusDefault = (200, #"{"agents":[{"sessionName":"dana","name":"Dana","state":"working"}]}"#)
        let ok60 = await settle { c.fresh }
        check(ok60, "and current again after one")
        c.stop()
    }
    do {
        // Review iteration 20: after a refusal or not answering, admitted is unset, so the account check must look at
        // whose list is on screen.
        let (c, w, sessions, _) = make("kst1")
        c.start()
        _ = await settle { isLive(c) }
        w.statusDefault = nil
        _ = await settle { c.phase == .unreachable(mac: "Studio") }
        c.retry()
        _ = await settle { c.phase == .unreachable(mac: "Studio") }
        c.retry()
        c.stop()
        sessions.value = "kst2"
        c.start()
        check(c.agents.isEmpty, "another account's sign-in clears the old list even when no Mac session is held")
        c.stop()
    }

    section("native board loop: waiting for Allow")
    do {
        let (c, w, _, _) = make("kst1")
        w.sessionAnswer = (403, #"{"pending":true,"code":"4821"}"#)
        c.start()
        let ok11 = await settle { c.phase == .waitingForAllow(mac: "Studio", code: "4821") }
        check(ok11, "the Mac showing Allow shows its code")
        w.sessionAnswer = (200, #"{"ok":true}"#)
        let ok12 = await settle { isLive(c) }
        check(ok12, "and once Allow is pressed the list comes")
        c.stop()
    }

    // kosmos#9670: the Allow list asks each computer in turn at its own gate, and leaves the app's screen alone.
    section("allow list: one computer at a time (kosmos#9670)")
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Studio","address":"studio.kosmosplus.com","last_seen":300},{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200},{"name":"Attic","address":"attic.kosmosplus.com","last_seen":50,"not_connected":true}]}"#
        w.sessionByHost["studio.kosmosplus.com"] = (200, #"{"ok":true}"#)
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"pending":true,"code":"QRRX"}"#)
        c.askEachComputer()
        let asked = await settle { c.allowCode == "QRRX" }
        check(asked, "the code to match comes from the gate being asked")
        let byName = Dictionary(uniqueKeysWithValues: c.allowRows.map { ($0.name, $0.state) })
        check(c.allowRows.map(\.name) == ["Mini", "Studio", "Attic"], "connected computers by name, then the offline one")
        check(byName["Mini"] == .asking && byName["Studio"] == .waiting && byName["Attic"] == .offline,
              "a spinner on the one asked, the next one waiting its turn, the offline one marked")
        check(w.knocksByHost["studio.kosmosplus.com"] == nil && w.knocksByHost["attic.kosmosplus.com"] == nil,
              "only the computer being asked is knocked on: the next waits, the offline one never is")
        check(c.phase == .starting, "asking the list never changes the app's own screen (no Allow this iPhone on Mini over it)")
        w.sessionByHost["mini.kosmosplus.com"] = (200, #"{"ok":true}"#)
        let done = await settle { Board.allowDone(c.allowRows) }
        check(done && c.allowRows.map(\.state) == [.allowed, .allowed, .offline],
              "Mini allows: a check mark, then Studio is asked and allows; the list ends with the offline one left for later")
        check(Board.allowOpens(c.allowRows, remembered: "studio.kosmosplus.com") == "studio.kosmosplus.com",
              "the one used last opens when it allowed")
        c.stop()
    }
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200},{"name":"Studio","address":"studio.kosmosplus.com","last_seen":300}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"pending":true,"code":"QRRX"}"#)
        w.sessionByHost["studio.kosmosplus.com"] = (403, #"{"denied":true}"#)
        c.askEachComputer()
        let asking = await settle { c.allowRows.first?.state == .asking }
        check(asking && c.allowRows.first?.name == "Mini", "by name: Mini is asked first")
        c.skipAllow("mini.kosmosplus.com")
        let next = await settle { Board.allowDone(c.allowRows) }
        check(next && c.allowRows.map(\.state) == [.skipped, .saidNo], "Skip leaves Mini for later and asks Studio, which says no")
        let knocks = w.knocksByHost["mini.kosmosplus.com"] ?? 0
        let after = await settle { false }
        check(!after && (w.knocksByHost["mini.kosmosplus.com"] ?? 0) == knocks, "a skipped computer is not knocked on again")
        c.stop()
    }
    // kosmos#9670 item 6: a cloud computer that refuses a key-less phone (the gate's NO_KEY) reads Sign in again, not
    // "not answering, ask later"; the next computer is still asked.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Your cloud machine","address":"josh.kosmosplus.com","last_seen":300,"hosted":true},{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["josh.kosmosplus.com"] = (403, #"{"because":"this browser has not shown the key this computer allowed; sign in again on this browser, and allow it on this computer if it asks"}"#)
        w.sessionByHost["mini.kosmosplus.com"] = (200, #"{"ok":true}"#)
        c.askEachComputer()
        let done = await settle { !c.allowRows.isEmpty && Board.allowDone(c.allowRows) }   // an empty list is done too: wait for the rows
        let byName = Dictionary(uniqueKeysWithValues: c.allowRows.map { ($0.name, $0.state) })
        check(done && byName["Your cloud machine"] == .signInAgain && byName["Mini"] == .allowed,
              "item 6: the cloud computer reads Sign in again and Mini is still asked (\(c.allowRows.map(\.state)))")
        c.stop()
    }
    // Review (challenge loop): a start() in the middle of an ask (the app back from the lock screen, Continue) ends the
    // run, and the row it was asking is left "not answering", which Settings offers to ask again: never a spinner for good.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"pending":true,"code":"QRRX"}"#)
        c.askOne("mini.kosmosplus.com")
        let asking = await settle { c.allowRows.first?.state == .asking }
        check(asking, "Settings' Ask puts a spinner on Mini")
        c.start()
        let settledRow = await settle { c.allowRows.first.map { $0.state != .asking } ?? false }
        check(settledRow && c.allowRows.first?.state == .notAnswering, "a start() mid-ask leaves Mini not answering (\(c.allowRows.map(\.state)))")
        let rowsNow = Board.settingsAllowRows(c.macs.isEmpty ? (Board.parseMacs(Data(w.macsBody.utf8)) ?? []) : c.macs, asked: c.allowRows)
        check(rowsNow.contains { Board.settingsCanAsk($0, in: rowsNow) }, "and Settings offers Ask again, nothing stuck asking (\(rowsNow.map(\.state)))")
        c.stop()
    }
    // Review: the end of the sign-in list clears it, so Settings reads each computer from Kosmos+ again.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200},{"name":"Attic","address":"attic.kosmosplus.com","last_seen":50,"not_connected":true}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (200, #"{"ok":true}"#)
        c.askEachComputer()
        let done = await settle { !c.allowRows.isEmpty && Board.allowDone(c.allowRows) }
        check(done, "the list settles (Mini allowed, Attic offline)")
        c.finishAllowing()
        check(c.allowRows.isEmpty && c.allowCode == nil, "finishing the list clears its rows and code")
        let attic = Board.Mac(name: "Attic", address: "attic.kosmosplus.com", usable: true, connected: true)
        check(Board.settingsAllowRows([attic], asked: [Board.AllowRow(name: "Attic", address: attic.address, state: .offline)]).first?.state == .waiting,
              "an asked offline never outlives the list: Attic online now reads Not allowed yet")
        check(Board.settingsAllowRows([attic], asked: [], in: attic.address).first?.state == .allowed,
              "review iteration 5: the computer the app is in reads allowed, whatever Kosmos+ recorded")
        check(Board.settingsAllowRows([attic], asked: [], in: "other.kosmosplus.com").first?.state == .waiting, "CONTROL: another computer does not")
        var refusedMini = Board.Mac(name: "Mini", address: "mini.kosmosplus.com", usable: true); refusedMini.refusedThisDevice = true
        let studio = Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true)
        check(Board.allowRows([refusedMini, studio], remembered: "mini.kosmosplus.com").map(\.name) == ["Studio", "Mini"],
              "review iteration 5: one that refused is asked last, even the one used last")
        c.stop()
    }
    // Review: Settings' Ask whose read of the computers fails leaves the app's own screen alone.
    do {
        let (c, w, _, _) = make("kst1")
        c.start()
        let live = await settle { isLive(c) }
        check(live, "the app is showing Studio")
        w.macsStatus = 503
        c.askOne("studio.kosmosplus.com")
        let after = await settle { false }
        check(!after && isLive(c), "a failed read for Settings' Ask does not cover the app with Kosmos+ is down (phase \(c.phase))")
        check(c.allowRows.map(\.state) == [.notAnswering], "and the row says to ask later, not nothing (\(c.allowRows.map(\.state)))")
        c.stop()
    }
    // Review iteration 2: a Settings Ask's row is not shown on a new sign-in's list, even for a moment.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"denied":true}"#)
        c.askOne("mini.kosmosplus.com")
        let no = await settle { c.allowRows.first?.state == .saidNo }
        check(no, "Settings' Ask: Mini says no")
        c.askEachComputer()
        check(c.allowRows.isEmpty, "a new sign-in list starts empty, never with Settings' old row (\(c.allowRows.map(\.state)))")
        c.stop()
    }
    // Review iteration 2: no computer the list can ask (every one retired): the board's own one-computer wait starts.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Old","address":"old.kosmosplus.com","last_seen":200,"retired_at":5}]}"#
        c.askEachComputer()
        let fell = await settle { c.allowNoList }
        check(fell && c.allowRows.isEmpty, "an empty list hands over to the board's own run")
        let moved = await settle { c.phase != .starting }
        check(moved, "and the run starts, so the screen says what it found (phase \(c.phase))")
        c.stop()
    }
    // Review iteration 3: the sign-in that starts the list changes the account just after (ContentView's issued, then
    // accountChanges): the list is asked again under the new account and still knocks.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"pending":true,"code":"QRRX"}"#)
        c.askEachComputer()
        c.accountChanged(why: "signed in")
        let asked = await settle { c.allowRows.first?.state == .asking && (w.knocksByHost["mini.kosmosplus.com"] ?? 0) > 0 }
        check(asked, "after the account change the list still lists Mini and knocks (\(c.allowRows.map(\.state)))")
        c.stop(); c.stopAllowing()
    }
    // Review iteration 6: an account change after the list ended (Ask again showing) asks the list again under the new
    // account; the rows read waiting until it is read.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"denied":true}"#)
        c.askEachComputer()
        let no = await settle { c.allowRows.map(\.state) == [.saidNo] }
        check(no, "Mini says no; the list has ended")
        w.sessionByHost["mini.kosmosplus.com"] = (200, #"{"ok":true}"#)
        c.accountChanged(why: "signed in")
        let yes = await settle { c.allowRows.map(\.state) == [.allowed] }
        check(yes, "the account change asks the ended list again (\(c.allowRows.map(\.state)))")
        // Review iteration 8: an allow from the old account is not carried onto the new one's list.
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"pending":true,"code":"QRRX"}"#)
        c.accountChanged(why: "another account")
        check(c.allowRows.allSatisfy { $0.state == .waiting }, "under the new account Mini starts waiting, not allowed (\(c.allowRows.map(\.state)))")
        c.stop(); c.stopAllowing()
        c.resumeAllowing()
        let stray = await settle { !c.allowRows.isEmpty }
        check(!stray, "review iteration 8: after the list is stopped, a stray resume starts nothing")
    }
    // Review iteration 3: a start() mid-list leaves no row waiting for a run that is gone: the list reads done.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200},{"name":"Studio","address":"studio.kosmosplus.com","last_seen":300}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"pending":true,"code":"QRRX"}"#)
        c.askEachComputer()
        let asking = await settle { c.allowRows.first?.state == .asking }
        check(asking, "Mini is asked")
        c.start()
        let done = await settle { Board.allowDone(c.allowRows) }
        check(done && c.allowRows.map(\.state) == [.notAnswering, .notAnswering], "both rows settle, so Ask again shows (\(c.allowRows.map(\.state)))")
        c.stop()
    }
    // Review iteration 3: a failed read for the sign-in list hands over to the board's run, and Ask again keeps the rows.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsStatus = 503
        c.askEachComputer()
        let down = await settle { c.phase == .kosmosPlusDown }
        check(down && !c.allowNoList, "a failed read says Kosmos+ is down and keeps the list in charge")
        let reads = w.count("/v1/account/macs")
        let retried = await settle { w.count("/v1/account/macs") >= reads + 2 }
        check(retried, "review iteration 6: the list retries the read on its own, more than once (\(w.count("/v1/account/macs")) reads)")
        w.macsStatus = 200
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"pending":true,"code":"QRRX"}"#)
        let back = await settle { c.allowRows.first?.state == .asking }
        check(back, "and once Kosmos+ answers, Mini is listed and asked (\(c.allowRows.map(\.state)))")
        c.stopAllowing()
        w.macsStatus = 200
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"denied":true}"#)
        c.askEachComputer()
        let no = await settle { Board.allowDone(c.allowRows) && !c.allowRows.isEmpty }
        check(no && c.allowRows.map(\.state) == [.saidNo], "Mini says no")
        c.resumeAllowing()
        let still = await settle { false }
        check(!still && c.allowRows.map(\.state) == [.saidNo], "review iteration 7: a return to the front leaves a list that ended alone (\(c.allowRows.map(\.state)))")
        c.askEachComputer(again: true)
        check(c.allowRows.map(\.state) == [.waiting], "Ask again keeps Mini on screen, waiting, not an empty list (\(c.allowRows.map(\.state)))")
        c.stop(); c.stopAllowing()
    }
    // Review iteration 7: a list that ended by itself with a computer not answering is not asked again on a return; only
    // the person's Ask again does that.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (502, "not json")
        c.askEachComputer()
        let ended = await settle { c.allowRows.map(\.state) == [.notAnswering] && !c.allowRows.isEmpty }
        check(ended, "Mini ends not answering (\(c.allowRows.map(\.state)))")
        let knocks = w.knocksByHost["mini.kosmosplus.com"] ?? 0, reads = w.count("/v1/account/macs")
        c.resumeAllowing()
        let again = await settle { (w.knocksByHost["mini.kosmosplus.com"] ?? 0) > knocks || w.count("/v1/account/macs") > reads }
        check(!again, "a return leaves a list that ended alone: no read, no knock")
        c.stop(); c.stopAllowing()
    }
    // Review iteration 7: a list interrupted mid-run is asked again on a return, keeping its answers: a computer that
    // said no is not asked again, the one left not answering is.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Attic","address":"attic.kosmosplus.com","last_seen":300},{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200}]}"#
        w.sessionByHost["attic.kosmosplus.com"] = (403, #"{"denied":true}"#)
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"pending":true,"code":"QRRX"}"#)
        c.askEachComputer()
        let asking = await settle { c.allowRows.map(\.state) == [.saidNo, .asking] }
        check(asking, "Attic says no, Mini is asked (\(c.allowRows.map(\.state)))")
        c.start()
        let cut = await settle { c.allowRows.map(\.state) == [.saidNo, .notAnswering] }
        check(cut, "a start() mid-ask leaves Mini not answering")
        let atticKnocks = w.knocksByHost["attic.kosmosplus.com"] ?? 0
        w.sessionByHost["mini.kosmosplus.com"] = (200, #"{"ok":true}"#)
        c.resumeAllowing()
        let back = await settle { c.allowRows.map(\.state) == [.saidNo, .allowed] }
        check(back && (w.knocksByHost["attic.kosmosplus.com"] ?? 0) == atticKnocks,
              "the return asks Mini again and leaves Attic's no alone (\(c.allowRows.map(\.state)))")
        c.stop(); c.stopAllowing()
    }
    // Review iteration 4: every computer asleep at sign-in: the screen keeps looking, and one that wakes is asked.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200,"not_connected":true}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (200, #"{"ok":true}"#)
        c.askEachComputer()
        let off = await settle { c.allowRows.map(\.state) == [.offline] }
        check(off && (w.knocksByHost["mini.kosmosplus.com"] ?? 0) == 0, "Mini asleep: offline, not knocked on")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":900}]}"#
        let woke = await settle { c.allowRows.map(\.state) == [.allowed] }
        check(woke, "Mini wakes: the list reads it again, asks it, and it allows (\(c.allowRows.map(\.state)))")
        c.stop(); c.stopAllowing()
    }
    // Review iteration 5: Ask again while the list is still reading for a sleeping computer asks again, never ignored.
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200},{"name":"Attic","address":"attic.kosmosplus.com","last_seen":50,"not_connected":true}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (403, #"{"denied":true}"#)
        c.askEachComputer()
        let no = await settle { c.allowRows.map(\.state) == [.saidNo, .offline] }
        check(no, "Mini says no, Attic asleep (\(c.allowRows.map(\.state)))")
        w.sessionByHost["mini.kosmosplus.com"] = (200, #"{"ok":true}"#)
        c.askEachComputer(again: true)
        let yes = await settle { c.allowRows.first(where: { $0.name == "Mini" })?.state == .allowed }
        check(yes, "Ask again asks Mini again and it allows (\(c.allowRows.map(\.state)))")
        c.stop(); c.stopAllowing()
    }
    // CONTROL: once one computer allowed, an offline one is not waited for (the list ends; Settings asks it later).
    do {
        let (c, w, _, _) = make("kst1")
        w.macsBody = #"{"macs":[{"name":"Mini","address":"mini.kosmosplus.com","last_seen":200},{"name":"Attic","address":"attic.kosmosplus.com","last_seen":50,"not_connected":true}]}"#
        w.sessionByHost["mini.kosmosplus.com"] = (200, #"{"ok":true}"#)
        c.askEachComputer()
        let done = await settle { c.allowRows.map(\.state) == [.allowed, .offline] }
        let reads = w.count("/v1/account/macs")
        let after = await settle { false }
        check(done && !after && w.count("/v1/account/macs") == reads, "CONTROL: one allowed, the offline one is not read for again")
        c.stop(); c.stopAllowing()
    }
}

// MARK: - The app's tab bar (#6846 part b)

section("app tabs: the bar")
check(AppTabs.visible(tasksTab: true, todayTab: true) == [.today, .agents, .projects, .tasks, .settings], "five tabs in Mona Lisa's order once Tasks is earned")
check(AppTabs.visible(tasksTab: false, todayTab: true) == [.today, .agents, .projects, .settings], "four before it, Tasks left out (#3559)")
check(AppTabs.keep(.tasks, tasksTab: false, todayTab: true) == .today, "Tasks leaving the bar while showing goes to Today")
check(AppTabs.keep(.projects, tasksTab: false) == .projects, "any other tab stays where it is")
check(AppTabs.keep(.tasks, tasksTab: true) == .tasks, "Tasks stays while it is in the bar")
check(AppTabs.Tab.today.boardName == "agents", "Today opens the board's home, its agents tab")
check(AppTabs.Tab.agents.boardName == nil && AppTabs.pressScript(.agents) == nil, "Agents is native: no press on the board")
check(AppTabs.pressScript(.settings)?.contains("window.kosmosAppTab('settings')") == true, "a press asks the door for that tab's board name")

section("app tabs: the door's answer")
struct DoorError: Error {}
check(AppTabs.answer("opened", error: nil) == .opened, "opened is opened")
check(AppTabs.answer("refused", error: nil) == .refused, "refused is refused: the bar goes back")
check(AppTabs.answer("absent", error: nil) == .noDoor, "the script's absent is a page without the door")
check(AppTabs.answer(nil, error: nil) == .absent && AppTabs.answer(true, error: nil) == .absent, "anything else is no answer, never opened")
check(AppTabs.answer("opened", error: DoorError()) == .absent, "an error (a page mid-navigation) is no answer, whatever came with it")

section("app tabs: the press, run")
func pressIn(_ door: String?, _ tab: AppTabs.Tab) -> (AppTabs.DoorAnswer, String?) {
    let js = JSContext()!
    js.evaluateScript("var window = {}; var pressed = null;")
    if let door = door { js.evaluateScript("window.kosmosAppTab = function (n) { pressed = n; return \(door); };") }
    let result = js.evaluateScript(AppTabs.pressScript(tab)!)?.toObject()
    let threw = js.exception != nil
    let pressed = js.evaluateScript("pressed")?.toString()
    return (threw ? .absent : AppTabs.answer(result, error: nil), threw ? "threw" : pressed)
}
check(pressIn("true", .projects) == (.opened, "projects"), "a board that opens the section answers opened, for the name asked")
check(pressIn("true", .today) == (.opened, "agents"), "Today asks for the board's home")
check(pressIn("false", .projects) == (.refused, "projects"), "a board that says no answers refused")
check(pressIn("1", .projects) == (.refused, "projects"), "only a real true is opened (a number 1 is refused)")
check(pressIn("undefined", .settings) == (.refused, "settings"), "a door that answers nothing is refused, not opened")
check(pressIn(nil, .today) == (.noDoor, "null"), "a page without the door answers absent, and asking does not throw")
check(pressIn("(function () { throw new Error('broken'); })()", .projects) == (.refused, "projects"), "a door that throws is refused, so the press ends")

section("app tabs: what an answer does")
let roomURL = URL(string: "https://studio.kosmosplus.com/?tab=projects&project=x")
let settingsURL = URL(string: "https://studio.kosmosplus.com/?tab=settings&sec=you")
let tasksURL = URL(string: "https://studio.kosmosplus.com/?tab=tasks")
check(AppTabs.afterAnswer(.opened, pageURL: roomURL) == (true, nil), "opened: the press is over, the bar stays")
check(AppTabs.afterAnswer(.absent, pageURL: roomURL) == (false, nil), "absent: the press waits, the bar stays")
check(AppTabs.afterAnswer(.refused, pageURL: roomURL) == (true, .projects), "refused: the bar goes to the section the page is on (a project room: Projects)")
check(AppTabs.afterAnswer(.refused, pageURL: settingsURL) == (true, .settings), "on Settings: Settings")
check(AppTabs.afterAnswer(.refused, pageURL: nil) == (true, .today), "no address: Today")
check(AppTabs.afterAnswer(.noDoor, pageURL: URL(string: "https://\(AppTabs.signInHost)/")) == (false, nil), "no door on the sign-in page: the press waits for the Mac")
check(AppTabs.afterAnswer(.noDoor, pageURL: nil) == (false, nil), "no door and no address: it waits")
check(AppTabs.afterAnswer(.noDoor, pageURL: roomURL) == (true, .projects), "no door on a Mac's page (an older board): the press ends and the bar goes where the page is")
check(AppTabs.signInHost == "login.kosmosplus.com", "the sign-in host is the coordinator's (KosmosConfig.coordinatorOrigin)")
let anyURL = ["?tab=agents", "?tab=detail&agent=a", "?tab=projects", "?tab=tasks", "?tab=settings", "", "?tab=zzz"].map { URL(string: "https://m.kosmosplus.com/" + $0) }
check(anyURL.allSatisfy { AppTabs.afterAnswer(.refused, pageURL: $0).barTo != .agents }, "no refusal ever puts the bar on Agents, where the box would be out of sight")

section("app tabs: the bar's labels")
check(AppTabs.visible(tasksTab: true, todayTab: true).map(\.title) == ["Today", "Agents", "Projects", "Tasks", "Settings"], "the bar's words, in order")
check(AppTabs.visible(tasksTab: true, todayTab: true).map(\.symbol) == ["sun.max", "person.2", "briefcase", "checklist", "gearshape"], "the spec's symbols (#7266: a briefcase for Projects)")
check(AppTabs.Tab.agents.asset == "TabAgent" && AppTabs.Tab.allCases.filter { $0 != .agents }.allSatisfy { $0.asset == nil }, "#7266: Agents draws its own icon, the rest SF Symbols")

section("app tabs: press bookkeeping")
do {
    var t = PressTracker()
    // kosmos#7032 + #7031: every tab in the bar is native now (Projects and Tasks too), so a board press is a section
    // press (section: true), the way a native screen opens the board's own section; the board's Tasks section is the
    // example.
    check(t.press(.tasks, page: .noView, section: true) == nil && t.pending == .tasks, "with no web view yet (a signed-in launch on Agents) the tracker keeps the press (BoardWeb runs it at the load)")
    check(t.press(.tasks, page: .loading, section: true) == nil && t.pending == .tasks, "a page still loading: the press waits")
    var native = PressTracker()
    check(native.press(.projects, page: .ready) == nil && native.pending == nil, "#7032: the native Projects tab runs nothing")
    check(native.press(.tasks, page: .ready) == nil && native.pending == nil, "#7031: the native Tasks tab runs nothing")
    let serialBefore = t.serial
    let run = t.press(.tasks, page: .ready, section: true)
    check(run != nil && run?.script == AppTabs.pressScript(.tasks) && run?.serial == serialBefore + 1, "a ready page: the press runs, with a new number")
    check(t.answered(serial: run!.serial, .absent, pageURL: nil) == nil && t.pending == .tasks, "no door: it still waits")
    let waiting = t.press(.tasks, page: .ready, section: true)!
    check(t.running, "the press is running while it waits for its answer")
    check(t.answered(serial: waiting.serial, .absent, pageURL: nil) == nil && !t.running && t.pending == .tasks, "no answer: it waits for a load, but no longer holds the bar")
    let again = t.press(.tasks, page: .ready, section: true)!
    check(t.answered(serial: again.serial, .opened, pageURL: nil) == .tasks && t.pending == nil && !t.running, "opened: over, and the bar goes to the tab pressed")

    var u = PressTracker()
    let first = u.press(.tasks, page: .ready, section: true)!
    let second = u.press(.tasks, page: .ready, section: true)!
    check(u.answered(serial: first.serial, .refused, pageURL: roomURL) == nil && u.pending == .tasks, "a late answer to an earlier press moves nothing and ends nothing")
    check(u.answered(serial: second.serial, .refused, pageURL: roomURL) == .projects && u.pending == nil, "the latest press's refusal ends it and moves the bar to the page's tab")

    var v = PressTracker()
    let shown = v.press(.tasks, page: .ready, section: true)!
    v.loadingOwnPage()
    check(v.pending == nil && v.answered(serial: shown.serial, .refused, pageURL: settingsURL) == nil, "an agent tap ends a press, and a late refusal of it cannot move the bar")
    _ = v.press(.tasks, page: .loading, section: true)
    check(v.press(.agents, page: .ready) == nil && v.pending == nil, "the native tab ends a waiting press")
    _ = v.press(.tasks, page: .loading, section: true)
    check(v.press(.settings, page: .ready) == nil && v.pending == nil, "#7010: the native Settings tab runs nothing and ends a waiting press too")
    _ = v.press(.tasks, page: .loading, section: true)
    check(v.press(.projects, page: .ready) == nil && v.pending == nil, "#7032: the native Projects tab runs nothing and ends a waiting press too")
    _ = v.press(.tasks, page: .loading, section: true)
    check(v.press(.tasks, page: .ready) == nil && v.pending == nil, "#7031: the native Tasks tab (a tab press, not the board's section) runs nothing and ends a waiting press too")
    let section = v.press(.settings, page: .ready, section: true)
    check(section?.script == AppTabs.pressScript(.settings) && v.pending == .settings, "#7010: the board's own Settings, pressed on purpose (the native screen's row), runs")
    check(v.answered(serial: section?.serial ?? -1, .opened, pageURL: nil) == .settings && AppTabs.barTab(forPage: .settings, tasksTab: true) == .today, "#7010: and the bar ends on Today, with the board's Settings showing")
    var cold = PressTracker()
    check(cold.press(.settings, page: .noView, section: true) == nil && cold.pending == .settings, "#7010: pressed on purpose with no page yet, it waits for the board (and replays as a section press)")
    check(cold.press(.settings, page: .loading, section: true) == nil && cold.pending == .settings, "#7010: and while a page loads (the board loaded over a Kosmos+ page)")
    var lockedOnSettings = PressTracker()
    lockedOnSettings.drop(selected: .settings)
    check(lockedOnSettings.pending == nil, "#7010: a lock on the native Settings tab replays nothing on the fresh page")

    var w = PressTracker()
    let before = w.press(.tasks, page: .ready, section: true)!
    let page = w.generation
    check(w.read(true, generation: page) == true && w.readThisLaunch, "a read before the lock counts")
    w.drop(selected: .tasks)
    check(w.pending == nil && !w.readThisLaunch, "#7031: after a lock the fresh page reads again; on the native Tasks tab there is nothing to replay")
    check(w.answered(serial: before.serial, .opened, pageURL: nil) == nil && w.pending == nil, "a late answer from the dropped page moves nothing")
    check(w.read(true, generation: page) == nil && !w.readThisLaunch, "nor does a late Tasks read from it count")
    check(AppTabs.Tab.allCases.allSatisfy { tab in var x = PressTracker(); x.drop(selected: tab); return x.pending == nil }, "#7032 + #7031: a lock on any tab leaves nothing to press, since every tab in the bar is native")
}

section("app tabs: the bar follows the page")
do {
    let home = URL(string: "https://studio.kosmosplus.com/")
    let signIn = URL(string: "https://\(AppTabs.signInHost)/")
    func f(_ from: URL?, _ to: URL?, _ selected: AppTabs.Tab, held: Bool = false, tasks: Bool = false) -> AppTabs.Tab? {
        AppTabs.follow(from: from, to: to, selected: selected, barHeld: held, tasksTab: tasks)
    }
    // kosmos#7032: Projects is native, so the board's project pages show under Today and never move the native list.
    check(f(home, roomURL, .today) == nil, "#7032: a link from the board's home into a project room stays under Today")
    check(f(roomURL, home, .projects) == nil, "#7032: the native Projects tab is not moved by the hidden page")
    check(f(roomURL, home, .tasks, tasks: true) == nil, "#7031: the native Tasks tab is not moved by the hidden page")
    let tasksURL = URL(string: "https://studio.kosmosplus.com/?tab=tasks")
    // kosmos#7031: with Tasks native as well as Projects (#7032), every board section shows under Today (the board's own
    // "agents" section IS Today), so the hidden page can no longer move the bar from any tab. No control can show a move
    // because none exists; this sweeps every section against every tab instead, so a section that starts lighting a
    // tab again fails here by name.
    let sections = ["", "?tab=agents", "?tab=detail&agent=a", "?tab=projects", "?tab=projects&project=x", "?tab=tasks", "?tab=settings"]
    for q in sections {
        for tab in AppTabs.Tab.allCases {
            for offered in [false, true] {
                check(f(signIn, URL(string: "https://studio.kosmosplus.com/" + q), tab, tasks: offered) == nil, "#7031: the page \(q.isEmpty ? "home" : q) moves nothing from \(tab.title) (Tasks \(offered ? "offered" : "not offered"))")
            }
        }
    }
    check(f(home, settingsURL, .today, held: true) == nil, "the bar held for a press: its answer decides, not the address")
    check(f(home, settingsURL, .agents) == nil, "never from Agents, which shows no page")
    check(f(home, nil, .settings) == nil, "no address: nothing moves")
    check(f(home, signIn, .today) == nil, "never on the sign-in page")
    let roomTwo = URL(string: "https://studio.kosmosplus.com/?tab=projects&project=y")
    check(f(roomURL, roomTwo, .settings) == nil, "an address rewritten within one section (Settings opened over the consolidated layout keeps ?tab=projects) moves nothing")
    check(f(home, tasksURL, .today) == nil && f(home, tasksURL, .today, tasks: true) == nil, "#7032 + #7031: the board's Tasks section shows under Today, whether or not the bar offers Tasks")
    check(f(roomURL, tasksURL, .today, tasks: true) == nil, "#7031: a project's View all onto the board's Tasks section stays under Today")
    check(f(signIn, roomURL, .today) == nil, "from the sign-in page to a project page keeps Today")
    check(AppTabs.barTab(forPage: .tasks, tasksTab: false) == .today && AppTabs.barTab(forPage: .tasks, tasksTab: true) == .today && AppTabs.barTab(forPage: .projects, tasksTab: false) == .today, "#7032 + #7031: the board's Tasks section and its project pages show under Today")
    check(AppTabs.barTab(forPage: .agents, tasksTab: true) == .agents, "the board's Agents page lights the Agents tab, which the bar offers")
    check(AppTabs.barTab(forPage: .settings, tasksTab: true) == .today, "#7010: the board's Settings section shows under Today, since the Settings tab is native")
    check(f(home, URL(string: "https://mac.kosmosplus.com/?tab=settings")!, .settings) == nil, "#7010: native Settings is not moved by the hidden page")
    check(f(home, URL(string: "https://studio.kosmosplus.com/?tab=settings")!, .today) == nil, "#7010: a board link into its Settings (a chat's fix button) keeps the bar on Today, so the page shows")
}

section("app tabs: Tasks read rounds")
do {
    var t = PressTracker()
    let g = t.generation
    let r1 = t.loaded() ?? -1
    let r2 = t.loaded() ?? -2
    check(r1 > 0 && r2 > 0 && r1 != r2, "each load starts a round")
    check(!t.shouldRead(round: r1, generation: g) && t.shouldRead(round: r2, generation: g), "only the latest round reads, so they do not stack")
    check(t.read(nil, generation: g) == nil && !t.readThisLaunch, "the sign-in page's nothing does not end the launch's reads")
    check(t.read(false, generation: g) == false && !t.readThisLaunch && t.shouldRead(round: r2, generation: g), "a launch's 0 is applied but the round reads on (it can be last session's flag)")
    check(t.read(true, generation: g) == true && t.readThisLaunch, "a 1 sets the bar and ends the launch's reads")
    do {
        var z = PressTracker()
        let zr = z.loaded()!
        _ = z.read(false, generation: z.generation)
        check(z.shouldRead(round: zr, generation: z.generation) && z.loaded() == nil, "after a launch's 0 its round reads on, but a later load (an agent tap) starts no new round")
        z.drop(selected: .today)
        check(z.loaded() != nil, "a lock's fresh page reads again, as at launch")
        var y = PressTracker()
        let yr = y.loaded(host: "mac-a.example")!
        _ = y.read(true, generation: y.generation)
        check(y.loaded(host: "mac-a.example") == nil, "the same Mac again: no new round")
        let other = y.loaded(host: "mac-b.example")
        check(other != nil && other != yr && !y.readThisLaunch, "another Mac (switched in the page): its flag is read again")
    }
    check(!t.shouldRead(round: r2, generation: g) && t.loaded() == nil, "and then the rounds stop, and loads start none")
    let back = t.returned()
    check(t.shouldRead(round: back, generation: g) && t.read(false, generation: g) == false, "a return to the front starts a round, and its answers count")
    check(t.shouldRead(round: back, generation: g), "and it keeps reading after an answer (its first reads can predate the board's next poll)")
    check(t.loaded() == nil && t.shouldRead(round: back, generation: g), "once the launch has an answer, a load during it starts no launch round and does not cut it")
    check(PressTracker.returnReads.min()! > 5 && PressTracker.returnReads.count >= 2, "a return reads only after a board poll (every 5 s) could have written the flag, more than once")
    check(PressTracker.launchReads.first == 0 && PressTracker.launchReads.last == 20, "a launch reads from the load for 20 s")
    t.drop(selected: .today)
    check(!t.readThisLaunch && !t.shouldRead(round: back, generation: g), "after a lock the dropped page's reads do not run")
    let fresh = t.loaded()
    check(fresh != nil && t.shouldRead(round: fresh!, generation: t.generation), "and the fresh page reads again, as at launch")
}
func marked(rootLater: Bool) -> Bool {
    let js = JSContext()!
    js.evaluateScript("""
    var observers = [];
    function MutationObserver(cb) { this.cb = cb; this.on = false; observers.push(this); }
    MutationObserver.prototype.observe = function () { this.on = true; };
    MutationObserver.prototype.disconnect = function () { this.on = false; };
    var root = { classes: [], classList: { add: function (c) { root.classes.push(c); } } };
    var document = { documentElement: \(rootLater ? "null" : "root") };
    """)
    js.evaluateScript(AppTabs.markScript)
    if rootLater {
        js.evaluateScript("observers.forEach(function (o) { if (o.on) o.cb([], o); }); document.documentElement = root; observers.forEach(function (o) { if (o.on) o.cb([], o); }); observers.forEach(function (o) { if (o.on) o.cb([], o); });")
    }
    return js.exception == nil && js.evaluateScript("root.classes.join(',')").toString() == "kapptabs"
}
check(marked(rootLater: false), "the page's root gets kapptabs at once when it exists")
check(marked(rootLater: true), "and once, when it arrives, when the script runs before <html> exists")
func pageFlag(_ stored: String?, storage: Bool = true) -> FlagRead {
    let js = JSContext()!
    if storage {
        js.evaluateScript("var localStorage = { getItem: function (k) { return k === 'kosmos.tasksTab' ? \(stored.map { "'\($0)'" } ?? "null") : 'wrong key'; } };")
    } else {
        js.evaluateScript("var localStorage = { getItem: function () { throw new Error('blocked'); } };")
    }
    let answer = js.evaluateScript(AppTabs.tasksReadScript)?.toObject()
    return js.exception == nil ? .read(AppTabs.tasksTab(fromPage: answer)) : .threw
}
enum FlagRead: Equatable { case read(Bool?), threw }
check(pageFlag("1") == .read(true), "the board's flag 1 shows Tasks")
check(pageFlag("0") == .read(false), "0 hides it")
check(pageFlag(nil) == .read(nil), "no flag (the sign-in page, an older board) says nothing")
check(pageFlag(nil, storage: false) == .read(nil), "blocked storage says nothing, and does not throw")
check(AppTabs.tasksTab(fromPage: NSNull()) == nil && AppTabs.tasksTab(fromPage: 1) == nil, "only the strings 1 and 0 count")

section("app tabs: the tab an address belongs to")
func tabFor(_ s: String) -> AppTabs.Tab { AppTabs.tab(forBoardURL: URL(string: s)) }
check(tabFor("http://10.0.0.2:8080/?tab=projects&project=launchthespringcatalogue") == .projects, "a project room lights Projects")
check(tabFor("http://10.0.0.2:8080/?tab=tasks") == .tasks && tabFor("http://10.0.0.2:8080/?tab=settings&sec=you") == .settings, "tasks and settings light their own")
check(tabFor("http://10.0.0.2:8080/?tab=detail&agent=cleo") == .today, "an agent's chat lights Today, where chats show")
check(tabFor("http://10.0.0.2:8080/") == .today && tabFor("http://10.0.0.2:8080/?tab=agents") == .today, "the home lights Today")
check(tabFor("http://10.0.0.2:8080/?tab=nonsense") == .today && AppTabs.tab(forBoardURL: nil) == .today, "anything else lights Today")

// MARK: - kosmos#6487: a notification's words, asked of the person's own computer

section("phone notice: the request for a notification's words")
let savedMac = #"{"name":"Studio","address":"m-abc123.kosmosplus.com","cookie":"c00kie","owner":"x"}"#
let pushed: [AnyHashable: Any] = ["id": "report:2026-10-22T18:28:40.123Z:irma", "address": "m-abc123.kosmosplus.com", "session": "irma", "kind": "needs_you"]
if let r = PhoneNotice.wordsRequest(userInfo: pushed, stored: savedMac) {
    check(r.url?.absoluteString == "https://m-abc123.kosmosplus.com/api/phone/notice?id=report:2026-10-22T18:28:40.123Z:irma", "asks the computer the push names, for that push's id: \(r.url?.absoluteString ?? "-")")
    check(r.value(forHTTPHeaderField: "Cookie") == "__Host-kosmos_tunnel_session=c00kie" && !r.httpShouldHandleCookies, "with the kept session's cookie, by hand")
    check(r.value(forHTTPHeaderField: "Sec-Fetch-Site") == "same-origin", "as the board's own, so Kosmos+ gives it the computer's token (kosmos#7075)")
} else { check(false, "a push with a kept session for its computer makes a request") }
var otherMac = pushed; otherMac["address"] = "m-other.kosmosplus.com"
check(PhoneNotice.wordsRequest(userInfo: otherMac, stored: savedMac) == nil, "a push from a computer the kept session is not for: no request (the notice shows as it came)")
check(PhoneNotice.wordsRequest(userInfo: pushed, stored: nil) == nil, "no kept session: no request")
check(PhoneNotice.wordsRequest(userInfo: pushed, stored: "not json") == nil, "an unreadable kept session: no request")
check(PhoneNotice.wordsRequest(userInfo: pushed, stored: #"{"name":"S","address":"m-abc123.kosmosplus.com","cookie":"","owner":"x"}"#) == nil, "an empty cookie: no request")

// kosmos#11088: a notice that shows plain says why, and a try with no answer is tried again.
section("phone notice: tries, and the pushes the phone could not ask about (kosmos#11088)")
if let r = PhoneNotice.wordsRequest(userInfo: pushed, stored: savedMac, attempt: 2, missed: #"[{"id":"post:m1","why":"no-answer"}]"#),
   let items = URLComponents(url: r.url!, resolvingAgainstBaseURL: false)?.queryItems {
    check(items.first { $0.name == "try" }?.value == "2", "a second try says so")
    check(items.first { $0.name == "missed" }?.value == #"[{"id":"post:m1","why":"no-answer"}]"#, "and carries what the phone could not ask about")
    check(items.first { $0.name == "id" }?.value == "report:2026-10-22T18:28:40.123Z:irma", "the id is still the push's")
} else { check(false, "a second try makes a request") }
check(PhoneNotice.wordsRequest(userInfo: pushed, stored: savedMac, attempt: 1)?.url?.query == "id=report:2026-10-22T18:28:40.123Z:irma", "CONTROL: a first try with nothing kept asks exactly as before")
check(PhoneNotice.wordsRequest(userInfo: pushed, stored: savedMac, attempt: 10)?.url?.query?.contains("try=") == false, "a try number past 9 is not sent")
if let r = PhoneNotice.wordsRequest(userInfo: pushed, stored: savedMac, attempt: 2, missed: #"[{"id":"report:2026-10-22T18:28:40.123Z:a+b","why":"status"}]"#) {
    check(r.url?.query?.contains("+") == false && r.url?.query?.contains("%2B") == true, "a + in the record is sent as %2B, so the board does not read it as a space")
    check(URLComponents(url: r.url!, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "missed" }?.value?.contains("a+b") == true, "CONTROL: and it decodes back to +")
} else { check(false, "a record with a + makes a request") }
check(PhoneNotice.wordsRequest(userInfo: pushed, stored: savedMac, missed: String(repeating: "x", count: PhoneNotice.missedQueryMax + 1))?.url?.query?.contains("missed=") == false, "a record too long for the query is not sent")

// The schedule: 10 s, then a 1 s wait, then a 2 s wait, inside 18 s; never a try with less than 2 s.
if let t2 = PhoneNotice.nextTry(after: 1, elapsed: 0.2) {
    check(t2.wait == 1 && t2.within == 10, "a fast failure: wait 1 s, then a full try (\(t2))")
} else { check(false, "a fast failure is tried again") }
if let t2 = PhoneNotice.nextTry(after: 1, elapsed: 10) {
    check(t2.wait == 1 && t2.within == 7, "a first try that timed out: the second gets what is left of 18 s (\(t2))")
} else { check(false, "a timed-out first try is tried again") }
if let t3 = PhoneNotice.nextTry(after: 2, elapsed: 1.4) {
    check(t3.wait == 2 && t3.within == 10, "a third try after a 2 s wait (\(t3))")
} else { check(false, "two fast failures get a third try") }
check(PhoneNotice.nextTry(after: 2, elapsed: 18) == nil, "no time left: no third try")
check(PhoneNotice.nextTry(after: 2, elapsed: 14.5) == nil, "less than 2 s left after the wait: no try")
check(PhoneNotice.nextTry(after: 2, elapsed: 13.9) != nil, "CONTROL: 2.1 s left after the wait is a try")
check(PhoneNotice.nextTry(after: 3, elapsed: 0) == nil, "three tries at most")
check(PhoneNotice.nextTry(after: 0, elapsed: 0) == nil && PhoneNotice.nextTry(after: 1, elapsed: -1) == nil, "nonsense asks for no try")
var worst: TimeInterval = 0
var n = 1
var spent = PhoneNotice.firstTry
while let next = PhoneNotice.nextTry(after: n, elapsed: spent) { spent += next.wait + next.within; n += 1 }
worst = spent
check(worst <= PhoneNotice.wordsBudget && worst + 8 < 30, "the tries' own limits, all timing out, plus the picture's 8 s stay under iOS's 30 (\(worst) s with the waits; the keychain reads are not counted)")

// The record: newest last, one per id, five at most for each computer, sent only to its own computer.
let here = "m-abc123.kosmosplus.com"
var kept: String? = nil
for i in 0..<7 { kept = PhoneNotice.missedAdding(PhoneNotice.Missed(id: "post:m\(i)", why: "no-answer", code: -1009, address: here), to: kept) }
check(PhoneNotice.missedList(kept).map(\.id) == ["post:m2", "post:m3", "post:m4", "post:m5", "post:m6"], "five kept, the newest")
kept = PhoneNotice.missedAdding(PhoneNotice.Missed(id: "post:m3", why: "out-of-time", address: here), to: kept)
check(PhoneNotice.missedList(kept).map(\.id) == ["post:m2", "post:m4", "post:m5", "post:m6", "post:m3"] && PhoneNotice.missedList(kept).last?.why == "out-of-time", "one entry per id, the latest reason")
kept = PhoneNotice.missedAdding(PhoneNotice.Missed(id: "reply:2026-12-14T13:58:04.093Z:claudebot", why: "no-session", address: "m-other.kosmosplus.com"), to: kept)
if let q = PhoneNotice.missedQuery(kept, forAddress: "M-ABC123.kosmosplus.com") {
    check(!q.value.contains("claudebot") && !q.value.contains("m-other") && !q.value.contains("address"), "another computer's entry, and any address, never leave for this one: \(q.value)")
    check(q.ids == ["post:m2", "post:m4", "post:m5", "post:m6", "post:m3"], "this computer's entries, in order, none pushed out by the other computer's (\(q.ids))")
    check(q.value.hasPrefix(#"[{"code":-1009,"id":"post:m2","why":"no-answer"}"#), "as the board reads them: \(q.value.prefix(60))")
    let left = PhoneNotice.missedRemoving(ids: q.ids, from: kept)
    check(PhoneNotice.missedList(left).map(\.id) == ["reply:2026-12-14T13:58:04.093Z:claudebot"], "an answer removes only what it carried")
    check(PhoneNotice.missedRemoving(ids: ["reply:2026-12-14T13:58:04.093Z:claudebot"], from: left) == nil, "nothing left: nothing to keep")
} else { check(false, "this computer's entries are sent") }
check(PhoneNotice.missedQuery(kept, forAddress: "m-third.kosmosplus.com") == nil, "a computer with no entries is sent none")
var crowded: String? = nil
for n in 1...3 { crowded = PhoneNotice.missedAdding(PhoneNotice.Missed(id: "post:m\(n)", why: "status", address: here), to: crowded) }
for n in 10...19 { crowded = PhoneNotice.missedAdding(PhoneNotice.Missed(id: "post:m\(n)", why: "no-session", address: "m-other.kosmosplus.com"), to: crowded) }
check(PhoneNotice.missedQuery(crowded, forAddress: here)?.ids == ["post:m1", "post:m2", "post:m3"], "pushes from another computer never push out this computer's entries")
check(PhoneNotice.missedList(crowded).filter { $0.address == "m-other.kosmosplus.com" }.map(\.id) == ["post:m15", "post:m16", "post:m17", "post:m18", "post:m19"], "CONTROL: that computer keeps its own newest five")
var many: String? = nil
for n in 1...30 { many = PhoneNotice.missedAdding(PhoneNotice.Missed(id: "post:m\(n)", why: "status", address: "m-c\(n).kosmosplus.com"), to: many) }
check(PhoneNotice.missedList(many).count == PhoneNotice.missedKeptAll && PhoneNotice.missedList(many).last?.id == "post:m30", "at most twenty in all, newest kept")
check(PhoneNotice.boardReadMissed(Data(#"{"error":"no words","missedRead":2}"#.utf8), count: 2), "the board's answer says it read the record")
check(!PhoneNotice.boardReadMissed(Data(#"{"error":"no words","missedRead":1}"#.utf8), count: 2) && !PhoneNotice.boardReadMissed(Data(#"{"missedRead":0}"#.utf8), count: 2), "a board that read fewer than were carried keeps the record")
check(!PhoneNotice.boardReadMissed(Data(#"{"error":"we have no words for that notification"}"#.utf8), count: 2) && !PhoneNotice.boardReadMissed(Data(), count: 2) && !PhoneNotice.boardReadMissed(Data(#"{"missedRead":"2"}"#.utf8), count: 2), "an answer without it (an older board, a gateway, no body) keeps the record")
let truer = PhoneNotice.missedAdding(PhoneNotice.Missed(id: "post:m9", why: "status", code: 502, address: here), to: nil)
let late = PhoneNotice.missedAdding(PhoneNotice.Missed(id: "post:m9", why: "out-of-time", address: here), to: truer, replacing: false)
check(PhoneNotice.missedList(late).map(\.why) == ["status"], "the time limit never overwrites a truer reason already kept")
check(PhoneNotice.missedList(PhoneNotice.missedAdding(PhoneNotice.Missed(id: "post:m8", why: "out-of-time", address: here), to: truer, replacing: false)).map(\.id) == ["post:m9", "post:m8"], "CONTROL: it is kept for an id with no entry")
check(PhoneNotice.missedAdding(PhoneNotice.Missed(id: "crashloop:irma:2026-10-26T17:23:00.000Z", why: "no-session", address: here), to: nil) == nil, "an id the phone never asks about is not kept")
check(PhoneNotice.missedQuery(nil, forAddress: here) == nil && PhoneNotice.missedList("not json").isEmpty, "nothing kept, or unreadable: nothing")
check(PhoneNotice.missedList(String(repeating: " ", count: PhoneNotice.missedStoredMax + 1)).isEmpty, "a kept record past its size is not read")
check(PhoneNotice.MissedWhy.allCases.map(\.rawValue).sorted() == ["no-answer", "no-session", "other-computer", "out-of-time", "status", "too-big", "unreadable"], "the reasons engine/phonenotice.js MISSED_WHY reads")

// Why there is no request.
check(PhoneNotice.whyNoRequest(userInfo: pushed, stored: savedMac) == nil, "a request can be made: nothing to keep")
check(PhoneNotice.whyNoRequest(userInfo: pushed, stored: nil) == .noSession, "no session kept")
check(PhoneNotice.whyNoRequest(userInfo: pushed, stored: "not json") == .noSession, "an unreadable session")
check(PhoneNotice.whyNoRequest(userInfo: otherMac, stored: savedMac) == .otherComputer, "a session for another computer")
var unaskable = pushed; unaskable["id"] = "crashloop:irma:2026-10-26T17:23:00.000Z"
check(PhoneNotice.whyNoRequest(userInfo: unaskable, stored: nil) == nil, "a push the phone never asks about is not a miss")
var badHost = pushed; badHost["address"] = "https://evil/x"
check(PhoneNotice.whyNoRequest(userInfo: badHost, stored: nil) == nil, "an address that is not a host name is not kept")

// Whose answer it was.
check(PhoneNotice.boardAnswered(status: 200, contentType: "application/json; charset=utf-8") && PhoneNotice.boardAnswered(status: 404, contentType: "application/json"), "the board's 200 and 404")
check(!PhoneNotice.boardAnswered(status: 200, contentType: "text/html"), "a sign-in page on the way is not the board")
check(!PhoneNotice.boardAnswered(status: 302, contentType: "application/json") && !PhoneNotice.boardAnswered(status: 502, contentType: nil), "nor a redirect or a gateway error")
check(PhoneNotice.worthRetrying(status: 502, contentType: "text/html") && PhoneNotice.worthRetrying(status: 503, contentType: nil) && PhoneNotice.worthRetrying(status: 504, contentType: "text/plain"), "a gateway error on the way is tried again")
check(!PhoneNotice.worthRetrying(status: 404, contentType: "application/json") && !PhoneNotice.worthRetrying(status: 200, contentType: "application/json"), "the board's own answer never is")
check(!PhoneNotice.worthRetrying(status: 500, contentType: "text/html") && !PhoneNotice.worthRetrying(status: 302, contentType: nil) && !PhoneNotice.worthRetrying(status: 401, contentType: nil), "nor any other status (a sign-in page, a redirect, a server error)")
var crashloop = pushed; crashloop["id"] = "crashloop:2026-10-22T18:28:40.123Z:irma"
check(PhoneNotice.wordsRequest(userInfo: crashloop, stored: savedMac) == nil, "a kind of push the computer has no words for: no request")
for bad in ["m-abc123.kosmosplus.com/x", "m-abc123.kosmosplus.com:444", "user@m-abc123.kosmosplus.com", "", ".kosmosplus.com", "m..x.com"] {
    var b = pushed; b["address"] = bad
    let stored = #"{"name":"S","address":"\#(bad)","cookie":"c","owner":"x"}"#
    check(PhoneNotice.wordsRequest(userInfo: b, stored: stored) == nil, "an address that is not a bare host name is refused: \(bad)")
}
var upper = pushed; upper["address"] = "M-ABC123.kosmosplus.com"
check(PhoneNotice.wordsRequest(userInfo: upper, stored: savedMac)?.url?.host == "m-abc123.kosmosplus.com", "the address compared without case")

section("phone notice: reading the answer")
let json = "application/json; charset=utf-8"
let answer = Data(#"{"kind":"report","session":"irma","agent":"Irma","text":"Can I send the lease?","picture":"/api/agent/irma/avatar"}"#.utf8)
let w = PhoneNotice.words(status: 200, contentType: json, data: answer, userInfo: pushed)
check(w?.agent == "Irma" && w?.text == "Can I send the lease?", "a 200 JSON answer gives the agent and the words")
check(PhoneNotice.words(status: 404, contentType: json, data: answer, userInfo: pushed) == nil, "a 404 (no words for it): nothing")
check(PhoneNotice.words(status: 200, contentType: "text/html", data: answer, userInfo: pushed) == nil, "a page that is not JSON (a sign-in page): nothing")
var otherAgent = pushed; otherAgent["session"] = "leo"
check(PhoneNotice.words(status: 200, contentType: json, data: answer, userInfo: otherAgent) == nil, "words for another agent than the push named: nothing")
check(PhoneNotice.words(status: 200, contentType: json, data: Data(#"{"kind":"report","session":"irma","agent":"Irma","text":"  ","picture":null}"#.utf8), userInfo: pushed) == nil, "blank words: nothing")
check(PhoneNotice.words(status: 200, contentType: json, data: Data(repeating: 0x20, count: PhoneNotice.maxAnswerBytes + 1), userInfo: pushed) == nil, "an oversized answer is not read")

section("no banner for the conversation on screen (kosmos#7420)")
// Josh 10-27: a banner for the chat he had open dropped over it. The relay's push shape (kind, session, address).
let openDana = PushBridge.OpenChat(host: "M-ABC123.kosmosplus.com", session: "dana")
let danaReplied: [AnyHashable: Any] = ["kind": "replied", "id": "reply:x:dana", "address": "m-abc123.kosmosplus.com", "session": "dana"]
check(!PushBridge.showsBanner(danaReplied, openChat: openDana), "an answer from the chat on screen: no banner (address without case)")
var danaAsks = danaReplied; danaAsks["kind"] = "needs_you"
check(!PushBridge.showsBanner(danaAsks, openChat: openDana), "a question from the chat on screen: no banner")
check(PushBridge.showsBanner(danaReplied, openChat: nil), "CONTROL: no chat open: the banner shows")
var eliReplied = danaReplied; eliReplied["session"] = "eli"
check(PushBridge.showsBanner(eliReplied, openChat: openDana), "another agent: the banner shows")
var danaElsewhere = danaReplied; danaElsewhere["address"] = "m-zzz999.kosmosplus.com"
check(PushBridge.showsBanner(danaElsewhere, openChat: openDana), "the same name on another computer: the banner shows")
for kind in ["posted", "ready"] {
    var k = danaReplied; k["kind"] = kind
    check(PushBridge.showsBanner(k, openChat: openDana), "a \(kind) notice from that agent is not the conversation itself: the banner shows")
}
var noKind = danaReplied; noKind["kind"] = nil
check(PushBridge.showsBanner(noKind, openChat: openDana), "a notice with no kind shows, as before")

section("phone notice: a room post names its room (kosmos#7032)")
// The push exactly as the relay sends it (kosmos-relay coordinator/src/apns.rs payload): no project in it.
let postPush: [AnyHashable: Any] = ["aps": ["alert": ["title": "Dana posted"], "mutable-content": 1], "kind": "posted", "id": "post:m901", "address": "m-abc123.kosmosplus.com", "session": "dana"]
check(PushBridge.roomToOpen(fromNotification: postPush, coordinator: coordinator) == nil, "CONTROL: the push alone opens no room (it never names one)")
let postAnswer = Data(#"{"kind":"post","session":"dana","agent":"Dana","text":"Copy is done.","picture":null,"project":"springcatalogue"}"#.utf8)
if let pw = PhoneNotice.words(status: 200, contentType: json, data: postAnswer, userInfo: postPush) {
    check(pw.project == "springcatalogue", "the computer's answer names the room")
    let filled = PhoneNotice.withRoom(pw, userInfo: postPush)
    check(PushBridge.roomToOpen(fromNotification: filled, coordinator: coordinator) == PushBridge.RoomTarget(host: "m-abc123.kosmosplus.com", project: "springcatalogue"), "once the extension writes it, a tap opens that room")
    var replied = postPush; replied["kind"] = "replied"
    check(PhoneNotice.withRoom(pw, userInfo: replied)[PhoneNotice.roomInfoKey] == nil, "CONTROL: only a posted notice is given a room")
    check(PhoneNotice.conversation(pw) == "room|springcatalogue", "a room post joins its room's thread in Notification Center, not the agent's")
} else { check(false, "a room post's answer is read") }
if let rw = PhoneNotice.words(status: 200, contentType: json, data: Data(#"{"kind":"post","session":"dana","agent":"Dana","text":"Copy is done.","picture":null}"#.utf8), userInfo: postPush) {
    check(PhoneNotice.withRoom(rw, userInfo: postPush)[PhoneNotice.roomInfoKey] == nil, "an older computer that names no room: the notice opens the agent, as before")
    check(PhoneNotice.conversation(rw) == "dana", "CONTROL: with no room named, the agent's thread")
} else { check(false, "an answer with no project is still read") }
check(PhoneNotice.words(status: 200, contentType: json, data: Data(#"{"kind":"post","session":"dana","agent":"Dana","text":"Hi","picture":null,"project":7}"#.utf8), userInfo: postPush)?.text == "Hi", "a project this build cannot read costs only the room, never the words")

section("phone notice: the agent's picture")
if let w {
    check(PhoneNotice.pictureRequest(w, userInfo: pushed, stored: savedMac)?.url?.absoluteString == "https://m-abc123.kosmosplus.com/api/agent/irma/avatar", "the picture comes from the same computer's avatar route")
    check(PhoneNotice.pictureRequest(w, userInfo: pushed, stored: savedMac)?.value(forHTTPHeaderField: "Sec-Fetch-Site") == "same-origin", "and says it is the board's own (kosmos#7075)")
    for bad in ["https://evil.example/api/agent/irma/avatar", "//evil.example/api/agent/irma/avatar", "/api/agent/../../etc/avatar", "/api/status", "/api/agent/irma/avatar?x=1"] {
        let b = PhoneNotice.Words(kind: w.kind, session: w.session, agent: w.agent, text: w.text, picture: bad)
        check(PhoneNotice.pictureRequest(b, userInfo: pushed, stored: savedMac) == nil, "a picture address off that route is refused: \(bad)")
    }
    check(PhoneNotice.pictureRequest(PhoneNotice.Words(kind: "report", session: "irma", agent: "Irma", text: "x", picture: nil), userInfo: pushed, stored: savedMac) == nil, "no picture: no request")
}
// kosmos#7345: a "ready" (work waiting for the person's check) has no words to ask for, and still shows its agent's picture.
do {
    // Shaped as the relay sends it (kosmos-relay apns.rs payload: kind, id, address, session; no shown name).
    let ready: [AnyHashable: Any] = ["id": "built:p1:4:1793000000000", "address": "m-abc123.kosmosplus.com", "session": "irma", "kind": "ready"]
    check(PhoneNotice.wordsRequest(userInfo: ready, stored: savedMac) == nil, "kosmos#7345: a ready push has no words to ask for (its id is not askable)")
    check(PhoneNotice.pictureOnlyRequest(userInfo: ready, stored: savedMac)?.url?.absoluteString == "https://m-abc123.kosmosplus.com/api/agent/irma/avatar",
          "its picture comes from the same computer's avatar route, for the session the push names")
    check(PhoneNotice.pictureOnlyRequest(userInfo: ready, stored: savedMac)?.value(forHTTPHeaderField: "Sec-Fetch-Site") == "same-origin", "and says it is the board's own")
    for bad in ["../x", "Irma", "", "a/b", "a.b", "a%2Fb", String(repeating: "a", count: 65)] {
        var b = ready; b["session"] = bad
        check(PhoneNotice.pictureOnlyRequest(userInfo: b, stored: savedMac) == nil, "CONTROL: a session the app would not accept is never asked for: \(bad)")
    }
    var other = ready; other["address"] = "m-other.kosmosplus.com"
    check(PhoneNotice.pictureOnlyRequest(userInfo: other, stored: savedMac) == nil, "CONTROL: never another computer's")
    check(PhoneNotice.pictureOnlyRequest(userInfo: ready, stored: nil) == nil, "CONTROL: nothing without the app's kept session")
    // The extension's copy of the app's session rule agrees with the app's on every case here.
    for s in ["irma", "a-b_c", "9x", "Irma", "-a", "_a", "a.b", "", String(repeating: "a", count: 64), String(repeating: "a", count: 65)] {
        check(PhoneNotice.isAgentSession(s) == PushBridge.isAgentSession(s), "the extension's session rule matches the app's: \(s.prefix(10))")
    }
    check(PhoneNotice.soundName == "bubble-pop.caf", "the notification sound is the bubble pop shipped in the app")
}
check(PhoneNotice.pictureData(status: 200, contentType: "image/png", data: Data([1, 2, 3])) != nil, "a 200 image is shown")
check(PhoneNotice.pictureData(status: 200, contentType: "text/html", data: Data([1])) == nil && PhoneNotice.pictureData(status: 404, contentType: "image/png", data: Data([1])) == nil, "anything else is not")

section("phone notice: a picture as an attachment needs a file type iOS shows")
check(PhoneNotice.attachmentExtension(contentType: "image/png") == "png" && PhoneNotice.attachmentExtension(contentType: "image/jpeg; charset=binary") == "jpg", "png and jpeg get their endings")
check(PhoneNotice.attachmentExtension(contentType: "image/webp") == nil && PhoneNotice.attachmentExtension(contentType: nil) == nil, "a kind an attachment cannot show has no ending of its own")
// A 1x1 PNG, sent as if it were WebP: redrawn as a PNG iOS can attach. Not a picture at all: nothing.
let onePixel = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")!
let redrawn = PhoneNotice.attachable(onePixel, contentType: "image/webp")
check(redrawn?.1 == "png" && redrawn.map { CGImageSourceCreateWithData($0.0 as CFData, nil) != nil } == true, "a picture in a type iOS cannot attach is redrawn as a PNG")
check(PhoneNotice.attachable(Data("not a picture".utf8), contentType: "image/webp") == nil, "bytes that are not a picture: no attachment")
check(PhoneNotice.attachable(onePixel, contentType: "image/png")?.0 == onePixel, "a small PNG goes as it came")
// A large picture is drawn small, never decoded whole.
func pngOf(_ w: Int, _ h: Int) -> Data {
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let out = NSMutableData()
    let dest = CGImageDestinationCreateWithData(out, "public.png" as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, ctx.makeImage()!, nil)
    _ = CGImageDestinationFinalize(dest)
    return out as Data
}
if let (big, ext) = PhoneNotice.attachable(pngOf(3000, 1500), contentType: "image/png"),
   let src = CGImageSourceCreateWithData(big as CFData, nil),
   let p = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] {
    check(ext == "png" && (p[kCGImagePropertyPixelWidth] as? Int) == PhoneNotice.pictureMaxPixels && (p[kCGImagePropertyPixelHeight] as? Int) == PhoneNotice.pictureMaxPixels / 2,
          "a 3000x1500 picture is drawn at 300x150")
} else { check(false, "a large picture gives a small one") }

section("phone notice: the shared keychain group, checked the same in the app and the extension")
for (group, ok) in [("6563JLN5HF.io.kosmos.app.shared", true), ("io.kosmos.app.shared", false), (".io.kosmos.app.shared", false), ("$(AppIdentifierPrefix)io.kosmos.app.shared", false), ("6563jln5hf.io.kosmos.app.shared", false), ("6563JLN5HF.", false), ("", false)] {
    check(PhoneNotice.hasTeamPrefix(group) == ok && (SessionKeychain.usableGroup(group) != nil) == ok, "\(group.isEmpty ? "(empty)" : group): \(ok ? "held" : "not held")")
}


// MARK: - kosmos#7042: native sign-in

section("sign-in: the device proof matches the coordinator's own WebCrypto vector (devkey.rs a_webcrypto_vector_verifies)")
do {
    let spki = SignIn.fromBase64url("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEg3kVSogZ6EsxikmCEN0Ayo7wzD4OVBGegXurZ-XzpB-CWClbfd9GflpSkK5gkDfjipboV234X0qmNfDCEaIAkA")!
    let id = "k1.nIuw38MT55xf0l4wuLmgpkKs-q53DRza"
    let sig = SignIn.fromBase64url("dJAzYXFx8mds36DkO6aAsWf8ALONWju7lMcfFAKvqP1iQJZl3ZPclUez-Z5lRV4JOw8RLGjbAYymUc-_8fuLhQ")!
    check(SignIn.deviceID(spki: spki) == id, "the id is the one the coordinator derives from that key")
    if let key = try? P256.Signing.PublicKey(derRepresentation: spki),
       let signature = try? P256.Signing.ECDSASignature(rawRepresentation: sig) {
        check(key.isValidSignature(signature, for: SignIn.proofMessage(email: "Her@X.test", code: "482913", deviceID: id)),
              "the message bytes are the ones WebCrypto signed")
        check(!key.isValidSignature(signature, for: SignIn.proofMessage(email: "Her@X.test", code: "482914", deviceID: id)),
              "control: the same proof for another code does not verify")
        check(!key.isValidSignature(signature, for: SignIn.proofMessage(email: "her@x.test", code: "482913", deviceID: id)),
              "control: the email is signed exactly as sent (lowercased does not verify)")
    } else { check(false, "the vector's key and signature read") }
}

section("sign-in: a fresh key's proof verifies, raw r||s, and the body carries the key and id the coordinator checks")
do {
    let priv = P256.Signing.PrivateKey()
    let key = SignIn.DeviceKey.software(priv)
    check(key.id.hasPrefix("k1.") && key.id.count == 35, "a keyed id: k1. and 32 characters")
    if let body = try? SignIn.verifyBody(email: "Ada@Example.com", code: "123456", deviceName: "Ada's iPhone", key: key),
       let sigText = body["device_sig"] as? String, let sig = SignIn.fromBase64url(sigText),
       let keyText = body["device_key"] as? String {
        check(sig.count == 64, "the signature is 64 raw bytes, not DER")
        check(SignIn.fromBase64url(keyText) == key.spki && body["device_id"] as? String == key.id, "the key and id travel together")
        check(!sigText.contains("=") && !sigText.contains("+") && !sigText.contains("/"), "base64url with no padding")
        let s = try? P256.Signing.ECDSASignature(rawRepresentation: sig)
        check(s.map { priv.publicKey.isValidSignature($0, for: SignIn.proofMessage(email: "Ada@Example.com", code: "123456", deviceID: key.id)) } == true,
              "it verifies over the email as typed")
        check(body["email"] as? String == "Ada@Example.com" && body["code"] as? String == "123456", "the email and code go as signed")
    } else { check(false, "the verify body is built") }
    check(SignIn.startBody(email: "a@b.co", deviceID: key.id, deviceName: "n").count == 3, "start sends the email, the id and the name only")
}

section("sign-in: the App Store review door (kosmos#7357)")
do {
    check(SignIn.reviewDoorOpen(status: 405) == true, "open: the door takes POST only, so a GET answers 405 (kosmos-relay review.rs)")
    check(SignIn.reviewDoorOpen(status: 404) == false, "closed: it answers like a path that does not exist")
    check(SignIn.reviewDoorOpen(status: 200) == nil && SignIn.reviewDoorOpen(status: 429) == nil && SignIn.reviewDoorOpen(status: 503) == nil,
          "CONTROL: any other answer is not read as open (no password sign-in on a guess)")
    let body = SignIn.reviewBody(email: "review@example.com", password: "p", deviceName: "iPhone")
    check(body.count == 3 && body["email"] as? String == "review@example.com" && body["password"] as? String == "p"
          && body["device_name"] as? String == "iPhone", "the review sign-in sends the email, the password and the name only")
    check(body["device_id"] == nil, "and no device id: the server makes its own review device")
    check(SignIn.reviewPath == "/v1/signin/review", "the door's path")
    // Its answer is verify's: a session that waits for the computer's Allow, and the server's device id is ignored.
    let admitted = SignIn.answer(status: 200, json: ["token": "t", "device_status": "pending", "match_code": "K7Q2",
                                                     "addresses": ["a"], "device_id": "review-1"] as [String: Any])
    check(admitted == .signedIn(SignIn.Session(token: "t", deviceStatus: .pending, matchCode: "K7Q2", hasComputer: true)),
          "an admitted review sign-in waits for the review computer's Allow, as any sign-in does")
    // Review 1: a refusal stays on the password step (never the code step: no code was sent), a 404 is the door closed.
    // The server's real bodies (kosmos-relay review.rs REFUSED, ratelimit::code_sends_refused).
    check(SignIn.reviewAnswer(status: 401, json: ["error": "that email and password do not match"]) == .refused("That email and password do not match."),
          "a wrong password stays on the password step, in Kosmos+'s words as a sentence")
    check(SignIn.reviewAnswer(status: 429, json: ["error": "too many codes asked for from this network; wait a moment and try again", "retry_after_secs": 20] as [String: Any]) == .refused(SignIn.reviewTooMany),
          "review 3: the door's rate limit says wait, never the code limiter's words about codes")
    check(SignIn.reviewAnswer(status: 401, json: ["error": "this account is being deleted"]) == .refused("This account is being deleted."),
          "CONTROL: a 401 that is not about the password keeps its own sentence")
    check(SignIn.sentence("Done already.") == "Done already." && SignIn.sentence("") == "", "a sentence that already ends is left as it is")
    check(SignIn.reviewAnswer(status: 403, json: ["error": "this account signs in through its company"]) == .refused("This account signs in through its company."),
          "and so does any other refusal")
    check(SignIn.reviewAnswer(status: 503, json: [:] as [String: Any]) == .refused(SignIn.reviewNoAnswer) && SignIn.reviewAnswer(status: 400, json: [:] as [String: Any]) == .refused(SignIn.reviewNoAnswer),
          "and a server error or a bad request says try again")
    check(SignIn.reviewAnswer(status: 401, json: [:] as [String: Any]) == .refused(SignIn.reviewRefused), "with no sentence from Kosmos+, the phone's own")
    check(SignIn.reviewAnswer(status: 404, json: nil) == .closed, "a 404 is the door closed since the link showed")
    // m733: on the very value the password step switches on (SignIn.reviewAnswer), from the server's answers.
    let admittedReview = SignIn.reviewAnswer(status: 200, json: ["token": "t", "device_status": "pending", "device_id": "review-1"] as [String: Any])
    check(SignIn.reviewDropsKey(admittedReview), "m733: an admitted review sign-in drops a key kept by an earlier code sign-in (its device is the server's review-*)")
    check(SignIn.reviewDropsKey(.answered(.second(kind: "totp", challenge: "c", sentTo: nil))), "and so would one going on to a second step, should the door ever ask")
    check(!SignIn.reviewDropsKey(SignIn.reviewAnswer(status: 401, json: ["error": "that email and password do not match"])), "CONTROL: a wrong password keeps the key")
    check(!SignIn.reviewDropsKey(SignIn.reviewAnswer(status: 404, json: nil)), "CONTROL: a closed door keeps the key")
    check(!SignIn.reviewDropsKey(SignIn.reviewAnswer(status: 200, json: ["nothing": true] as [String: Any])), "CONTROL: an answer this cannot read keeps the key")
    check(SignIn.reviewAnswer(status: 200, json: ["token": "t", "device_status": "pending"] as [String: Any]) == .answered(.signedIn(SignIn.Session(token: "t", deviceStatus: .pending, matchCode: nil, hasComputer: false))),
          "an admitted sign-in goes on to the Allow")
}

section("sign-in: what was typed")
for (e, ok) in [("ada@example.com", true), ("  ada@example.com ", true), ("ada@example", false), ("ada example.com", false), ("@example.com", false), ("ada@@example.com", false), ("ada@.com", false), ("ada@example.", false), ("", false)] {
    check(SignIn.looksLikeEmail(e) == ok, "\(e.isEmpty ? "(empty)" : e): \(ok ? "an email" : "not an email")")
}
check(SignIn.code("482913") == "482913" && SignIn.code("482 913") == "482913", "six digits, a space between groups dropped")
check(SignIn.code("48291") == nil && SignIn.code("4829131") == nil && SignIn.code("48291a") == nil && SignIn.code("４８２９１３") == nil, "not six ASCII digits: refused")

section("sign-in: verify's four answers")
check(SignIn.answer(status: 200, json: jsonBody(#"{"token":"t1","device_status":"acked","match_code":"AB12","addresses":["x.kosmosplus.com"]}"#))
      == .signedIn(.init(token: "t1", deviceStatus: .acked, matchCode: "AB12", hasComputer: true)), "a session, already allowed")
check(SignIn.answer(status: 200, json: jsonBody(#"{"token":"t1","device_status":"weird","addresses":[]}"#))
      == .signedIn(.init(token: "t1", deviceStatus: .pending, matchCode: nil, hasComputer: false)), "an unknown status reads as still waiting, never allowed")
check(SignIn.answer(status: 200, json: jsonBody(#"{"second":"sms","challenge":"c1","sent_to":"+1 *** 0123"}"#))
      == .second(kind: "sms", challenge: "c1", sentTo: "+1 *** 0123"), "a second step")
check(SignIn.answer(status: 200, json: jsonBody(#"{"second":"totp"}"#)) == .unknown, "a second step with no challenge is not guessed at")
check(SignIn.answer(status: 200, json: jsonBody(#"{"enrol":true,"token":"enrol-only","sms_available":true}"#)) == .needsSetup(token: "enrol-only", sms: true), "an enrol-only token is never taken as a session")
check(SignIn.answer(status: 200, json: jsonBody(#"{"enrol":true}"#)) == .unknown, "enrol with no token is not guessed at")
check(SignIn.answer(status: 400, json: jsonBody(#"{"error":"That code is not right.","code":"bad_code"}"#)) == .refused(message: "That code is not right.", proofRefused: false), "a refusal keeps the coordinator's sentence")
check(SignIn.answer(status: 400, json: jsonBody(#"{"error":"x","code":"device_proof_refused"}"#)) == .refused(message: "X.", proofRefused: true), "a refused proof is told apart (its words tidied as every refusal is)")
check(SignIn.answer(status: 200, json: jsonBody(#"{}"#)) == .unknown && SignIn.answer(status: 500, json: nil) == .refused(message: nil, proofRefused: false), "no token, or no body")
check(SignIn.companySignInRequired(json: jsonBody(#"{"ok":true,"sso_required":true}"#)) && !SignIn.companySignInRequired(json: jsonBody(#"{"ok":true,"sso_url":"https://x"}"#)), "a company sign-in only when it is required")
check(SignIn.allowRead(status: 200, json: jsonBody(#"{"device_status":"acked"}"#)) == .status(.acked, matchCode: nil, hasComputer: false), "the Allow, from an answer that is ok")
check(SignIn.allowRead(status: 200, json: jsonBody(#"{"device_status":"pending","match_code":"K7Q2","addresses":["mini.kosmosplus.com"]}"#)) == .status(.pending, matchCode: "K7Q2", hasComputer: true), "a computer connected meanwhile, and its code")
check(SignIn.allowRead(status: 401, json: jsonBody(#"{"device_status":"acked"}"#)) == .ended, "a refused session ends the watch, whatever else the answer says")
check(SignIn.allowRead(status: 503, json: nil) == .unknown && SignIn.allowRead(status: nil, json: nil) == .unknown && SignIn.allowRead(status: 200, json: jsonBody(#"{"device_status":"new"}"#)) == .unknown, "no answer, a server error, or a status not known: asked again")
// kosmos#8791/#8795: the account's own address from GET /v1/account/me, for a fresh sign-in's code step.
check(SignIn.accountEmail(status: 200, json: ["email": "  ada@example.com\n"]) == "ada@example.com", "account email: read and trimmed")
check(SignIn.accountEmail(status: 200, json: ["email": "not-an-address"]) == nil && SignIn.accountEmail(status: 200, json: ["email": ""]) == nil, "account email: only an address counts")
check(SignIn.accountEmail(status: 401, json: ["email": "ada@example.com"]) == nil && SignIn.accountEmail(status: nil, json: nil) == nil && SignIn.accountEmail(status: 200, json: [String: Any]()) == nil, "CONTROL: no 2xx, no answer or no field gives nil (then no inline code step)")
// kosmos#8791/#8795: the fresh sign-in's words, its no-loop rule, and the one account change the sheet may stay through.
check(SignIn.Fresh.offer(email: "ada@example.com") == "This needs a fresh sign-in. We will send a code to ada@example.com.", "fresh: Mona Lisa's words (her trim), with the account's address")
check([SignIn.Fresh.offer(email: "a@b.c"), SignIn.Fresh.still, SignIn.Fresh.noAddress, SignIn.Fresh.signedOut, SignIn.Fresh.notHere,
       SignIn.Fresh.edited].allSatisfy { !$0.contains("\u{2014}") && !$0.isEmpty }, "fresh: no em dash in any of its words")
check(SignIn.Fresh.afterRefusal(alreadyFresh: false) == .offer, "fresh: a first step-up refusal offers the fresh sign-in")
check(SignIn.Fresh.afterRefusal(alreadyFresh: true) == .still, "CONTROL: a refusal after a fresh sign-in for the same action says so, and offers no second one")
do {
    var p = SignIn.FreshPasses()
    check(!p.spendAccount(signedOut: false) && !p.spendEpoch(), "fresh passes: none until a fresh sign-in arms them (the sheet closes as before)")
    p.arm()
    check(p.spendAccount(signedOut: false), "fresh passes: the fresh sign-in's own account change keeps the sheet")
    check(!p.spendAccount(signedOut: false), "CONTROL: a second account change closes it (spent once)")
    check(p.spendEpoch() && !p.spendEpoch(), "fresh passes: the chats moving on keeps it once, then closes it")
    var q = SignIn.FreshPasses(); q.arm()
    check(!q.spendAccount(signedOut: true) && !q.spendEpoch(), "CONTROL: a sign-out never keeps the sheet, and spends both passes")
    var r = SignIn.FreshPasses(); r.arm(); r.clear()
    check(r == SignIn.FreshPasses(), "fresh passes: Not now (or a fresh sign-in that issued nothing) clears them")
}
// Review 1: the retry waits for the board let in under the NEW session (phase can still read .live from before).
check(SignIn.Fresh.retryNow(finished: true, startedUnder: "old", admittedUnder: "new", heldNow: "new"), "fresh retry: finished, and let in under the new session held now")
check(!SignIn.Fresh.retryNow(finished: true, startedUnder: "old", admittedUnder: "old", heldNow: "new"), "CONTROL: a board still on its connection from before the reset is not tried on")
check(!SignIn.Fresh.retryNow(finished: true, startedUnder: "old", admittedUnder: nil, heldNow: "new"), "fresh retry: not while the board is not let in yet")
check(!SignIn.Fresh.retryNow(finished: false, startedUnder: "old", admittedUnder: "new", heldNow: "new"), "fresh retry: not before the fresh sign-in finished (the code screen still up)")
check(!SignIn.Fresh.retryNow(finished: true, startedUnder: "old", admittedUnder: "other", heldNow: "new"), "fresh retry: not on a connection under a session no longer held")
check(!SignIn.Fresh.retryNow(finished: true, startedUnder: "same", admittedUnder: "same", heldNow: "same"), "CONTROL: nothing new issued, nothing retried")
check(!SignIn.Fresh.signedOut.contains("reached") && SignIn.Fresh.noAddress.contains("reached"), "fresh: signed out is not said as a connection problem")
// Review 3: the retry goes only to the computer that refused, and never sends a form changed meanwhile.
check(SignIn.Fresh.landing(refusedOn: "mac-a", admittedOn: "mac-a", unchangedForm: true) == .retry, "fresh landing: same computer, same form: tried once more")
check(SignIn.Fresh.landing(refusedOn: "mac-a", admittedOn: "mac-b", unchangedForm: true) == .otherComputer, "CONTROL: let in on another computer: the sheet closes, nothing is sent")
check(SignIn.Fresh.landing(refusedOn: nil, admittedOn: "mac-b", unchangedForm: true) == .otherComputer, "fresh landing: no computer recorded at the refusal: never sent")
check(SignIn.Fresh.landing(refusedOn: "mac-a", admittedOn: "mac-a", unchangedForm: false) == .edited, "fresh landing: the form changed: said, not sent")

section("sign-in: the steps")
// kosmos#9731: one tap only after a texted second step on an account already on texts.
check(SignIn.oneTapAllow(secondKind: "sms", setUpNow: false), "a texted second step: press Allow on the computer")
check(!SignIn.oneTapAllow(secondKind: "sms", setUpNow: true), "texts set up during this sign-in: match the code as before")
check(!SignIn.oneTapAllow(secondKind: "totp", setUpNow: false), "an authenticator's second step: match the code as before")
check(!SignIn.oneTapAllow(secondKind: "", setUpNow: false), "no kind: match the code as before")
check(SignIn.allowCodeAside("K7-3M") == "If your computer shows a code, it is K7-3M.", "the code, small, for a computer that still shows one")
check(!SignIn.allowOneTap.contains("\u{2014}") && !SignIn.allowCodeAside("1").contains("\u{2014}"), "no em dash")
let s1 = SignIn.Session(token: "t", deviceStatus: .pending, matchCode: "AB12", hasComputer: true)
check(SignIn.next(after: .signedIn(s1), email: "e").step == .allow(matchCode: "AB12", hasComputer: true) && SignIn.next(after: .signedIn(s1), email: "e").session == s1, "pending: the session is handed over, and the Allow is waited for")
check(SignIn.next(after: .signedIn(.init(token: "t", deviceStatus: .denied, matchCode: nil, hasComputer: true)), email: "e").step == .denied(asking: true), "denied at sign-in: the Mac is asked again, so the screen still waits")
check(SignIn.next(after: .needsSetup(token: "t", sms: false), email: "e").step == .setup(token: "t", sms: false) && SignIn.next(after: .needsSetup(token: "t", sms: false), email: "e").session == nil, "a second step to set up: set up here, and still no session")
check(SignIn.enrolled(status: 200, json: jsonBody(#"{"kind":"totp","otpauth":"otpauth://totp/Kosmos:a%40b.co?secret=ABCD","secret":"ABCDEFGHIJ"}"#)) == .totp(otpauth: "otpauth://totp/Kosmos:a%40b.co?secret=ABCD", secret: "ABCDEFGHIJ"), "the authenticator's link and secret")
check(SignIn.enrolled(status: 200, json: jsonBody(#"{"kind":"totp","otpauth":"https://evil.example/?secret=ABCD","secret":"ABCD"}"#)) == .refused("That did not work. Try again.") && SignIn.enrolled(status: 200, json: jsonBody(#"{"kind":"webauthn"}"#)) == .refused("That did not work. Try again."), "only an otpauth://totp/ link for an authenticator, and no kind the phone does not know")
// kosmos#8959: text messages set up on the phone. enrol's sms answer (kosmos-relay second.rs EnrolResp: kind, sent_to,
// expires_in) is the masked tail; with no tail the words still read.
// sent_to is kosmos-relay second.rs phone_tail: three bullets, a space, the last four digits.
check(SignIn.enrolled(status: 200, json: jsonBody(#"{"kind":"sms","sent_to":"\#u{2022}\#u{2022}\#u{2022} 0123","expires_in":600}"#)) == .sms(sentTo: "\u{2022}\u{2022}\u{2022} 0123"), "a text sent: where it went")
check(SignIn.enrolled(status: 200, json: jsonBody(#"{"kind":"sms"}"#)) == .sms(sentTo: "your phone") && SignIn.enrolled(status: 200, json: jsonBody(#"{"kind":"sms","sent_to":""}"#)) == .sms(sentTo: "your phone"), "a text sent with no tail: your phone")
check(SignIn.enrolled(status: 400, json: jsonBody(#"{"error":"text messages are not set up on this coordinator; choose the authenticator app"}"#)) == .refused("Text messages are not set up on this coordinator; choose the authenticator app.")
      && SignIn.enrolled(status: 400, json: jsonBody(#"{"error":"the number needs the country code, like +12145551234"}"#)) == .refused("The number needs the country code, like +12145551234."), "texts unavailable, or a number Kosmos+ cannot use: its own sentence")
check(SignIn.enrolBody(phone: " +1 214 555 0123\n")["kind"] as? String == "sms" && SignIn.enrolBody(phone: " +1 214 555 0123\n")["phone"] as? String == "+1 214 555 0123" && SignIn.enrolBody(phone: "x").count == 2, "the text setup carries the kind and the number as typed, trimmed, and nothing else")
check(SignIn.secondWords(kind: "sms", sentTo: "\u{2022}\u{2022}\u{2022} 0123").contains("\u{2022}\u{2022}\u{2022}\u{00A0}0123") && SignIn.secondWords(kind: "sms", sentTo: "your phone").contains("ten minutes"), "the texted code's line: the real masked tail kept whole, and how long it lasts")
check(SignIn.afterTextEnrol(.sms(sentTo: "x"), token: "t").step == .setupTextConfirm(token: "t", sentTo: "x") && SignIn.afterTextEnrol(.sms(sentTo: "x"), token: "t").error == nil, "a text sent: the code screen, with the same token")
check(SignIn.afterTextEnrol(.refused("The number needs the country code, like +12145551234."), token: "t").step == nil && SignIn.afterTextEnrol(.refused("The number needs the country code, like +12145551234."), token: "t").error == "The number needs the country code, like +12145551234.", "a number refused: the number screen stays, with Kosmos+'s sentence")
check(SignIn.afterTextEnrol(.refused("Token invalid or expired; start again from the email."), token: "t").step == .email && SignIn.afterTextEnrol(.refused("Token invalid or expired; start again from the email."), token: "t").error == "Token invalid or expired; start again from the email.", "a setup that must start again: back to the email, with its sentence")
check(SignIn.afterTextEnrol(.totp(otpauth: "otpauth://totp/x", secret: "S"), token: "t").step == nil && SignIn.afterTextEnrol(.totp(otpauth: "otpauth://totp/x", secret: "S"), token: "t").error == "That did not work. Try again.", "an authenticator's answer to a text request is refused, not shown")
check(SignIn.textMayBeComing.contains("I got a code") && SignIn.textSendTimeout > 30, "no answer to a text send: the way to the code is named; and the wait outlasts Kosmos+'s own (about 28 s, second.rs)")
check(SignIn.enrolTimeout(phone: "+12145550123") == SignIn.textSendTimeout && SignIn.enrolTimeout(phone: nil) == nil, "a text enrol waits the longer time; an authenticator enrol keeps the session's")
check(SignIn.setupCodeRefused(texted: true).contains("expired") && SignIn.setupCodeRefused(texted: false).contains("app shows"), "a refused setup code with no sentence: words for a text, words for the app")
check(!SignIn.startsOver("the number needs the country code, like +12145551234") && !SignIn.startsOver("text messages are not set up on this coordinator; choose the authenticator app"), "a number refused, or texts not available: stays on the number screen")
check(SignIn.enrolled(status: 429, json: jsonBody(#"{"error":"Too many tries; wait a minute."}"#)) == .refused("Too many tries; wait a minute."), "a refusal keeps the coordinator's sentence")
check(SignIn.grouped(secret: "ABCDEFGHIJ") == "ABCD EFGH IJ" && SignIn.grouped(secret: "") == "", "the secret in groups of four")
check(SignIn.answer(status: 200, json: jsonBody(#"{"ok":true,"kind":"totp","token":"real","device_status":"pending","match_code":"K7Q2","addresses":["mini.kosmosplus.com"]}"#))
      == .signedIn(.init(token: "real", deviceStatus: .pending, matchCode: "K7Q2", hasComputer: true)), "confirm's answer (a session with ok and kind) is the first real session")
check(SignIn.startsOver("token invalid or expired; start again from the email") && SignIn.startsOver("nothing is being enrolled; Start again")
      && SignIn.startsOver("no such account") && SignIn.startsOver("this Kosmos+ account no longer exists")
      && SignIn.startsOver("this account signed out everywhere since; sign in again") && !SignIn.startsOver("that code is not the one we texted")
      && !SignIn.startsOver("that code is not what the app shows right now; wait for the next one and try again") && !SignIn.startsOver(nil), "only a refusal that says start again, or that the account is gone, leaves the screen")
check(SignIn.enrolBody()["kind"] as? String == "totp" && SignIn.confirmBody(code: "123456")["code"] as? String == "123456" && SignIn.confirmBody(code: "1").count == 1, "the setup requests carry only the kind, then only the code")
check(SignIn.next(after: .refused(message: nil, proofRefused: false), email: "e").step == .code(email: "e"), "a wrong code stays on the code")
check(SignIn.next(after: .refused(message: nil, proofRefused: true), email: "e").step == .email && SignIn.next(after: .refused(message: nil, proofRefused: true), email: "e").error == SignIn.keyRefused,
      "kosmos#9727: a refused key goes back to the email with a sentence, never the web page")
check(SignIn.secondWords(kind: "sms", sentTo: nil).contains("your phone") && SignIn.secondWords(kind: "totp", sentTo: nil).contains("authenticator"), "the second step's words, as the web page's")
check(SignIn.secondWords(kind: "sms", sentTo: "\u{2022}\u{2022}\u{2022} 0123").contains("\u{2022}\u{2022}\u{2022}\u{00A0}0123"), "a masked number stays whole (no breaking space inside it)")
check(SignIn.wrappable(email: "ada@example.com") == "ada@\u{200B}example.\u{200B}com" && SignIn.wrappable(email: "ada@example.com").replacingOccurrences(of: "\u{200B}", with: "") == "ada@example.com", "an address breaks only after @ or a dot, and reads unchanged")
// kosmos#9727 (Josh 12-02): no web page in signing in. What it used to take is said instead, each saying what to do.
for (n, w) in [("company", SignIn.companyCannotOpen), ("old iOS", SignIn.companyNeedsNewerIOS), ("key", SignIn.keyRefused), ("key kept", SignIn.keyNotKept),
               ("unknown", SignIn.unknownAnswer), ("terms", SignIn.companyTermsLost)] {
    check(!w.lowercased().contains("sign-in page") || n == "company", "kosmos#9727: the \(n) sentence sends nobody to a web page")
    check(w.hasSuffix(".") && !w.contains("\u{2014}"), "kosmos#9727: the \(n) sentence is a sentence, no dash")
}
check(SignIn.companyNeedsNewerIOS.contains("17.4") && !SignIn.companyNeedsNewerIOS.contains("Update") && SignIn.keyNotKept != SignIn.keyRefused,
      "kosmos#9727 review 1: an iPhone that cannot update is told the version, and a key that cannot be kept is not told to resend")
check(SignIn.next(after: .unknown, email: "e").step == .email && SignIn.next(after: .unknown, email: "e").error == SignIn.unknownAnswer, "kosmos#9727: an answer this app does not know says to update")
// Back, to the step before, never Close; none where a session was issued (Back would sign out) or the address is fixed.
check(SignIn.back(from: .email, fixedEmail: false) == nil && SignIn.back(from: .done, fixedEmail: false) == nil
      && SignIn.back(from: .allow(matchCode: "K", hasComputer: true), fixedEmail: true) == nil && SignIn.back(from: .denied(asking: true), fixedEmail: true) == nil,
      "kosmos#9727: no Back on the first screen or after a session was issued")
check(SignIn.back(from: .code(email: "e"), fixedEmail: false) == .email && SignIn.back(from: .password, fixedEmail: false) == .email
      && SignIn.back(from: .newHere, fixedEmail: false) == .email && SignIn.back(from: .stepsSent(email: "e"), fixedEmail: false) == .newHere
      && SignIn.back(from: .companyTerms(email: "e", grant: "g"), fixedEmail: false) == .email
      && SignIn.back(from: .allow(matchCode: nil, hasComputer: false), fixedEmail: false) == .email
      && SignIn.back(from: .denied(asking: true), fixedEmail: false) == .email
      && SignIn.back(from: .setupConfirm(token: "t", otpauth: "o", secret: "s"), fixedEmail: false) == .setup(token: "t")
      && SignIn.back(from: .setupTextConfirm(token: "t", sentTo: "x"), fixedEmail: false) == .setupPhone(token: "t"),
      "kosmos#9727: Back goes to the step before")
check(SignIn.back(from: .code(email: "e"), fixedEmail: true) == nil && SignIn.back(from: .setupPhone(token: "t"), fixedEmail: true) == .setup(token: "t"),
      "kosmos#9727: a fixed address never goes back to the email (its way out is Not now); its setup screens still step back")
// The six boxes keep the first six ASCII digits of what is typed, pasted or filled in.
check(SignIn.typedCode("123 456") == "123456" && SignIn.typedCode("Your code: 987654.") == "987654" && SignIn.typedCode("12345678") == "123456"
      && SignIn.typedCode("١٢٣") == "" && SignIn.typedCode("") == "", "kosmos#9727: a paste fills all six boxes, digits only")
check(SignIn.otherWay(passkeys: false, reviewDoor: true) == "Sign in with password" && SignIn.otherWay(passkeys: true, reviewDoor: false) == "Use a passkey"
      && SignIn.otherWay(passkeys: false, reviewDoor: false) == nil && SignIn.newHere == "New to Kosmos+?",
      "kosmos#9727: the email step's row: password in a review window, else a passkey, else only New to Kosmos+? (kosmos#10937)")
// kosmos#10937: the code step's sentence carries the rule, the same words for every address (kosmos#2664): only the
// address itself differs between two addresses, and nothing says whether this one has an account.
do {
    let a = SignIn.codeSentWords(email: "ada@example.com"), b = SignIn.codeSentWords(email: "bo@example.org")
    check(a == "We sent a six-digit code to ada@\u{200B}example.\u{200B}com, if it has a Kosmos+ account."
          && a.replacingOccurrences(of: SignIn.wrappable(email: "ada@example.com"), with: "X") == b.replacingOccurrences(of: SignIn.wrappable(email: "bo@example.org"), with: "X"),
          "kosmos#10937: the code step says codes go only to an account, in the same words for every address")
    check(SignIn.noCodeCheck == "No code yet? Check the address for a typo, and look in spam.", "kosmos#10937: the check under it")
}

section("sign-in: the document-start script puts the token where the sign-in page keeps it, as a string, never as script")
do {
    let origin = "https://login.kosmosplus.com"
    func page(_ at: String) -> JSContext {
        let ctx = JSContext()!
        ctx.evaluateScript("var location = { origin: " + "'" + at + "'" + " }; var writes = 0; var store = {}; var localStorage = { setItem: function (k, v) { writes++; store[k] = String(v); }, getItem: function (k) { return store.hasOwnProperty(k) ? store[k] : null; }, removeItem: function (k) { delete store[k]; } };")
        return ctx
    }
    func run(_ ctx: JSContext, _ token: String) { ctx.evaluateScript(SignIn.sessionScript(token: token, origin: origin) ?? "throw 'no script'") }
    let evil = #"t"]; localStorage.setItem("x", "pwned"); var b = [" "#
    let ctx = page(origin)
    run(ctx, evil)
    check(ctx.exception == nil && ctx.evaluateScript("store['kosmos_session']")?.toString() == evil, "the token arrives exactly, under the page's own key")
    check(ctx.evaluateScript("Object.keys(store).join(',')")?.toString() == "kosmos_session", "nothing else is written: a quote in the token is not script")
    check(SignIn.pageSessionKey == "kosmos_session", "the key signin.html restore() reads (kosmos-relay, localStorage only)")
    run(ctx, evil)
    check(ctx.evaluateScript("writes")?.toInt32() == 1, "the same session again writes nothing")
    ctx.evaluateScript("store['kosmos_session'] = 'dead-token-from-before';")
    run(ctx, "fresh")
    check(ctx.evaluateScript("store['kosmos_session']")?.toString() == "fresh", "a different session left on the page is replaced by the app's, before the page reads it")
    let other = page("https://mac-mini.kosmosplus.com")
    run(other, "fresh")
    check(other.evaluateScript("Object.keys(store).length")?.toInt32() == 0, "on another origin nothing is written")
    let throwing = JSContext()!
    throwing.evaluateScript("var location = { origin: '" + origin + "' }; var localStorage = { getItem: function () { throw new Error('denied'); }, setItem: function () { throw new Error('denied'); } };")
    throwing.evaluateScript(SignIn.sessionScript(token: "t", origin: origin) ?? "")
    check(throwing.exception == nil, "storage that throws breaks nothing on the page")
    let forgot = page(origin)
    forgot.evaluateScript("store['kosmos_session'] = 'abandoned';")
    forgot.evaluateScript(SignIn.sessionScript(token: nil, forget: ["abandoned"], origin: origin) ?? "")
    check(forgot.evaluateScript("store.hasOwnProperty('kosmos_session')")?.toBool() == false, "a session the app dropped is removed from the page")
    forgot.evaluateScript("store['kosmos_session'] = 'theirs';")
    forgot.evaluateScript(SignIn.sessionScript(token: nil, forget: ["abandoned"], origin: origin) ?? "")
    check(forgot.evaluateScript("store['kosmos_session']")?.toString() == "theirs", "any other session the page holds is left as it is")
    check(SignIn.sessionScript(token: nil, forget: [], origin: origin) == nil, "nothing held and nothing dropped: no script")
    check(SignIn.pageOrigin(coordinator) == origin && SignIn.pageOrigin(URL(string: "https://LOGIN.kosmosplus.com:443/x?y")!) == origin
          && SignIn.pageOrigin(URL(string: "https://login.kosmosplus.com:8443/")!) == "https://login.kosmosplus.com:8443",
          "the coordinator's origin is written as location.origin writes it (no slash, no default port)")
}

section("sign-in: a company's own sign-in in Apple's sheet (kosmos#7045)")
do {
    let begin = SignIn.companySignInURL(json: jsonBody(#"{"ok":true,"sso_url":"/v1/sso/begin?email=ann%40acme.test&device_id=k1.abc"}"#), coordinator: coordinator)
    check(begin?.absoluteString == "https://login.kosmosplus.com/v1/sso/begin?email=ann%40acme.test&device_id=k1.abc", "Kosmos+'s begin address, on the coordinator, as given")
    check(SignIn.companySignInURL(json: jsonBody(#"{"sso_url":"/v1/sso/begin?email=ann%2Bwork%40acme.test&device_id=k1.abc"}"#), coordinator: coordinator)?.absoluteString
          == "https://login.kosmosplus.com/v1/sso/begin?email=ann%2Bwork%40acme.test&device_id=k1.abc", "an address with a + is kept exactly as Kosmos+ encoded it")
    for bad in [#"{"sso_url":"https://evil.example/v1/sso/begin?x"}"#, #"{"sso_url":"//evil.example/v1/sso/begin?x"}"#, #"{"sso_url":"/v1/other?x"}"#, #"{"sso_url":"/v1/sso/begin?x#y"}"#, #"{"ok":true}"#, #"{"sso_url":7}"#] {
        check(SignIn.companySignInURL(json: jsonBody(bad), coordinator: coordinator) == nil, "not opened: \(bad)")
    }
    let ret = { (s: String) in SignIn.companyReturn(URL(string: s)!, coordinator: coordinator) }
    check(ret("https://login.kosmosplus.com/signin#sso_grant=ksso1_abc&email=ann%40acme.test") == .grant("ksso1_abc", email: "ann@acme.test"), "the grant and the vouched email, from Kosmos+'s own /signin")
    check(ret("https://login.kosmosplus.com/signin?sso_error=not_member") == .refused(SignIn.companyWords["not_member"]!), "a refusal, in the page's sentence")
    check(ret("https://login.kosmosplus.com/signin?sso_error=whatever") == .refused(SignIn.companyWords["failed"]!), "a word not known: the general sentence")
    for bad in ["https://login.kosmosplus.com/signin#sso_grant=abc&email=ann%40acme.test", "https://login.kosmosplus.com/signin#sso_grant=ksso1_abc",
                "https://evil.example/signin#sso_grant=ksso1_abc&email=a%40b.co", "https://login.kosmosplus.com/other#sso_grant=ksso1_abc&email=a%40b.co",
                "http://login.kosmosplus.com/signin#sso_grant=ksso1_abc&email=a%40b.co", "kosmos-signin://sso#sso_grant=ksso1_abc&email=a%40b.co",
                "https://login.kosmosplus.com/signin#sso_grant=ksso1_abc&email=not-an-email"] {
        check(ret(bad) == nil, "nothing taken from \(bad)")
    }
    check(SignIn.answer(status: 400, json: jsonBody(#"{"error":"agree first","code":"terms_required"}"#)) == .needsTerms(version: nil)
          && SignIn.answer(status: 400, json: jsonBody(#"{"error":"agree first","code":"terms_required","terms_version":"2027-01-01"}"#)) == .needsTerms(version: "2027-01-01")
          && SignIn.next(after: .needsTerms(version: nil), email: "e").step == .email,
          "kosmos#9727: a first company sign-in needs the terms, with the version named; asked on the app's own step (companySignIn), never the web page")
    let tb = try! SignIn.verifyBody(email: "e", code: "ksso1_g", deviceName: "iPhone", key: .software(P256.Signing.PrivateKey()), terms: "2026-09-28")
    let nb = try! SignIn.verifyBody(email: "e", code: "123456", deviceName: "iPhone", key: .software(P256.Signing.PrivateKey()))
    check(tb["accepted_terms"] as? String == "2026-09-28" && nb["accepted_terms"] == nil, "kosmos#9727: the terms go with the company's pass only when agreed")
}

section("sign-in: passkey sign-in (kosmos#7050 slice C)")
do {
    let challenge = Data([1, 2, 3, 250, 251, 252])
    let ok = #"{"challenge":"\#(SignIn.base64url(challenge))","rp_id":"login.kosmosplus.com","timeout_ms":300000,"user_verification":"required"}"#
    check(SignIn.passkeyOffer(status: 200, json: jsonBody(ok), coordinator: coordinator) == SignIn.PasskeyOffer(challenge: challenge, rpID: "login.kosmosplus.com"),
          "control: begin's offer for the coordinator's own host is taken, the challenge decoded")
    for (why, status, json) in [
        ("passkeys off (404)", 404, #"{}"#),
        ("another host's relying party", 200, ok.replacingOccurrences(of: "login.kosmosplus.com", with: "kosmosplus.com")),
        ("the host in another case (the coordinator would refuse every assertion)", 200, ok.replacingOccurrences(of: "login.kosmosplus.com", with: "LOGIN.kosmosplus.com")),
        ("a lookalike host", 200, ok.replacingOccurrences(of: "login.kosmosplus.com", with: "login.kosmosplus.com.evil.example")),
        ("user verification not required", 200, ok.replacingOccurrences(of: "required", with: "preferred")),
        ("no challenge", 200, #"{"rp_id":"login.kosmosplus.com","user_verification":"required"}"#),
        ("an empty challenge", 200, #"{"challenge":"","rp_id":"login.kosmosplus.com","user_verification":"required"}"#),
        ("no relying party", 200, #"{"challenge":"AQID","user_verification":"required"}"#),
        ("no user verification", 200, #"{"challenge":"AQID","rp_id":"login.kosmosplus.com"}"#),
        ("a challenge that is not base64url", 200, ok.replacingOccurrences(of: SignIn.base64url(challenge), with: "%%%")),
    ] {
        check(SignIn.passkeyOffer(status: status, json: jsonBody(json), coordinator: coordinator) == nil, "no passkey offered: \(why)")
    }

    let body = SignIn.passkeyFinishBody(credentialID: Data([9, 9]), authenticatorData: Data([1]), clientDataJSON: Data("{}".utf8),
                                        signature: Data([2, 3]), userHandle: Data("acct".utf8), deviceID: "k1.dev")
    check(body["authenticator_data"] as? String == SignIn.base64url(Data([1])) && body["signature"] as? String == SignIn.base64url(Data([2, 3])),
          "finish's body: authenticator data and signature each in their own field (a swap would fail every assertion)")
    check(body["credential_id"] as? String == SignIn.base64url(Data([9, 9])) && body["client_data_json"] as? String == SignIn.base64url(Data("{}".utf8))
          && body["user_handle"] as? String == SignIn.base64url(Data("acct".utf8)) && body["device_id"] as? String == "k1.dev",
          "finish's body: the assertion in base64url and this iPhone's device id")
    let noHandle = SignIn.passkeyFinishBody(credentialID: Data([9]), authenticatorData: Data([1]), clientDataJSON: Data([1]), signature: Data([1]),
                                            userHandle: nil, deviceID: "k1.dev")
    check(noHandle["user_handle"] == nil, "no user handle: none sent (the coordinator accepts its absence)")

    check(SignIn.passkeyFinish(status: 200, json: jsonBody(#"{"email":"ada@example.com","code":"kpk1_abc"}"#)) == .grant("kpk1_abc", email: "ada@example.com"),
          "control: the grant and the account's email")
    check(SignIn.passkeyFinish(status: 200, json: jsonBody(#"{"email":"ada@example.com","code":"ksso1_abc"}"#)) == .refused(SignIn.passkeyWords.failed),
          "a code that is not a passkey grant is not spent")
    check(SignIn.passkeyFinish(status: 200, json: jsonBody(#"{"email":"not-an-email","code":"kpk1_abc"}"#)) == .refused(SignIn.passkeyWords.failed),
          "a grant without a usable email is not spent")
    check(SignIn.passkeyFinish(status: 403, json: jsonBody(#"{"error":"your company requires signing in through its own provider","code":"sso_required"}"#)) == .refused(SignIn.passkeyWords.company),
          "a company that requires its own sign-in: the app's sentence, which says what to do here")
    check(SignIn.passkeyFinish(status: 401, json: jsonBody(#"{"error":"that passkey sign-in did not work. Try again, or sign in with your email"}"#)) == .refused("That passkey sign-in did not work. Try again, or sign in with your email."),
          "any other refusal: the coordinator's sentence, cleaned as every refusal is")
    check(SignIn.passkeyFinish(status: 500, json: nil) == .refused(SignIn.passkeyWords.failed), "no words at all: the general sentence")
}

// kosmos#7089: the chat's search, against the board's talkFilterRows and pjNoMatchSentence.
do {
    func row(_ id: String, _ text: String, _ who: Board.ChatRow.Who) -> Board.ChatRow {
        Board.ChatRow(id: id, atRaw: nil, at: nil, text: text, who: who)
    }
    let rows = [row("a", "Pushed the fix to main", .agent), row("p", "Thanks, ship it", .person),
                row("k", "Mona Lisa joined the chat", .kosmos), row("q", "Which branch?", .agent),
                row("b", "Build finished", .kosmos)]
    func ids(_ q: String) -> [String] { Board.chatFilter(rows, agentName: "Mona Lisa", query: q).map(\.id) }
    check(ids("") == ["a", "p", "k", "q", "b"], "chat search: no words keeps every row, in order")
    check(ids("   \n") == ["a", "p", "k", "q", "b"], "chat search: only spaces is no search")
    check(!Board.chatSearching("  ") && Board.chatSearching(" x "), "chat search: searching only when words are left after trimming")
    check(ids("FIX") == ["a"], "chat search: any case matches the text")
    check(ids("  ship  ") == ["p"], "chat search: the words are trimmed before matching")
    check(ids("lisa") == ["a", "k", "q"], "chat search: the agent's name keeps every one of its rows; a Kosmos line only by its text (b has no name in it)")
    check(ids("mona lisa j") == ["k"], "chat search: words past the name match only text")
    check(ids("nothing like this") == [], "chat search: no match gives no rows")
    check(Board.chatNoMatch("  fix  ") == "Nothing here matches \"fix\". Clearing the search brings the conversation back.",
          "chat search: the board's no-match sentence, with the words trimmed")
    check(Board.chatFilter(rows, agentName: "MONA LISA", query: "lisa").map(\.id) == ["a", "k", "q"],
          "chat search: the agent's name matches in any case")
    check(Board.chatFilter(rows, agentName: "", query: "lisa").map(\.id) == ["k"], "chat search: with no name known, an agent's row matches by text only")
    check(Board.chatSentWhileSearching == "Once it arrives, your message shows only if it matches the search.",
          "chat search: the line under a message sent while searching")
}

// kosmos#7120: the context ring, against the board's pctOf, memBand and memPrint.
do {
    func ctx(_ json: String) -> Any? { (try? JSONSerialization.jsonObject(with: Data(json.utf8))) }
    check(Board.contextPercent(ctx(#"{"percent":82}"#)) == 82, "context: a number is the percent")
    check(Board.contextPercent(ctx(#"{"percent":12.5}"#)) == 12.5, "context: a fraction is kept")
    check(Board.contextPercent(ctx(#"{"percent":true}"#)) == nil, "context: true is not a percent (the board's Number.isFinite)")
    check(Board.contextPercent(ctx(#"{"percent":"82"}"#)) == nil, "context: a string is not a percent")
    check(Board.contextPercent(ctx(#"{}"#)) == nil && Board.contextPercent(nil) == nil, "context: none is unknown")
    check(Board.memBand(nil) == nil, "memory band: unknown draws nothing")
    check(Board.memBand(59.9) == .ok && Board.memBand(60) == .warn && Board.memBand(79.9) == .warn && Board.memBand(80) == .high,
          "memory band: amber from 60, red from 80, as the board's WARM and NEARLY_FULL")
    // In an array: JSONSerialization reads no bare true or 1 without fragments allowed.
    check(Board.isRealTrue(ctx(#"[true]"#).flatMap { ($0 as? [Any])?.first }) && !Board.isRealTrue(ctx(#"[1]"#).flatMap { ($0 as? [Any])?.first }),
          "overCeiling: a real true, never a 1 (the board's === true)")
    check(Board.memoryWords(82, full: false) == "memory 82%" && Board.memoryWords(12.5, full: false) == "memory 12.5%",
          "memory words: the percent, as the board's memPrint")
    check(Board.memoryWords(95, full: true) == "memory Full" && Board.memoryWords(nil, full: true) == nil,
          "memory words: Full over the ceiling; nothing when unknown")
    let row = #"{"agents":[{"sessionName":"cleo","name":"Cleo","state":"working","context":{"percent":83,"overCeiling":false}}]}"#
    let parsed = Board.parseAgents(Data(row.utf8))?.first
    check(parsed?.contextPercent == 83 && parsed?.contextFull == false, "status: an agent's context is read from /api/status")
    let full = #"{"agents":[{"sessionName":"eli","state":"working","context":{"percent":100,"overCeiling":true}}]}"#
    check(Board.parseAgents(Data(full.utf8))?.first?.contextFull == true, "status: overCeiling true reads as Full")
    check(Board.contextPercent(ctx(#"{"percent":1e300}"#)) == 100 && Board.contextPercent(ctx(#"{"percent":-5}"#)) == 0,
          "context: held to 0...100")
    // The board's page, found from this file (ios/LogicTests/main.swift), so the check runs wherever run.sh is called from.
    let page = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("web/index.html")
    let boardPage = (try? String(contentsOf: page, encoding: .utf8)) ?? ""
    check(boardPage.contains("const NEARLY_FULL = 80;") && boardPage.contains("const WARM = 60;"),
          "the board's bands are still 60 and 80 (read from web/index.html)")
    // kosmos#7421: the eight orders are the desktop's own, keys and words in its order (read from web/index.html).
    let deskKeys = boardPage.range(of: "const AGENT_SORTS = [").map { String(boardPage[$0.upperBound...].prefix(while: { $0 != "]" })) } ?? ""
    check(deskKeys.replacingOccurrences(of: "'", with: "").split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) } == Board.AgentSort.allCases.map(\.rawValue), "the phone's orders are the desktop's AGENT_SORTS, in its order")
    check(Board.AgentSort.allCases.allSatisfy { boardPage.contains("['\($0.rawValue)', '\(Board.agentSortLabel($0))']") }, "each order's words are the desktop's menu words (agentSortControlHtml)")
    // kosmos#7421 build 11 (Mona Lisa): one spoken label on both tabs, and "pressed" keyed on each tab's own default.
    check(Board.sortButtonLabel(Board.agentSortLabel(.newest)) == "Sort: Newest first", "the Agents sort button says Sort: <order> (Projects: room tests)")
    check(Board.agentSortDefault == .talked && Board.agentSort(saved: "") == Board.agentSortDefault, "the pressed look is off at Last talked to, and a fresh install reads as it")
    check(boardPage.contains("const AGENT_SORT_DEFAULT = '\(Board.agentSortDefault.rawValue)';"), "the default order is the desktop's")
    // kosmos#7341: the avatar dot's presence table is the board's CARD_ST pres, state for state (read from web/index.html).
    do {
        var board: [String: Board.Presence] = [:]
        if let start = boardPage.range(of: "const CARD_ST = {"), let end = boardPage.range(of: "\n};", range: start.upperBound..<boardPage.endIndex) {
            let block = String(boardPage[start.upperBound..<end.lowerBound])
            let rx = try! NSRegularExpression(pattern: #"^\s*([a-z_]+):\s*\{[^}]*pres:\s*'(on|off|unsure)'"#, options: [.anchorsMatchLines])
            for m in rx.matches(in: block, range: NSRange(block.startIndex..., in: block)) {
                let key = String(block[Range(m.range(at: 1), in: block)!]), pres = String(block[Range(m.range(at: 2), in: block)!])
                board[key] = pres == "on" ? .on : pres == "off" ? .off : .unsure
            }
        }
        check(board.count >= 10, "kosmos#7341: the board's CARD_ST was read (\(board.count) states)")
        check(board == Board.presenceOf, "kosmos#7341: the phone's presence table is the board's CARD_ST pres for every state")
        func a(_ state: String, running: Bool = true, trust: Bool = false, failed: Bool = false) -> Board.Agent {
            var x = Board.Agent(session: "s", name: "S", role: nil, state: state, task: nil, needsYou: false)
            x.running = running; x.needsTrust = trust; x.restartFailed = failed
            return x
        }
        check(Board.presence(a("idle")) == .on && Board.presence(a("working")) == .on && Board.presence(a("needs_you")) == .on,
              "kosmos#7341: idle, working and stuck agents that run are green (Josh: every agent looked red or grey)")
        check(Board.presence(a("stopped")) == .off, "a stopped agent is grey")
        check(Board.presence(a("working", running: false)) == .off, "an agent not running is grey whatever its last state")
        check(Board.presence(a("restarting", running: false)) == .on, "CONTROL: except while restarting")
        check(Board.presence(a("idle", trust: true)) == .unsure, "an agent waiting on a trust prompt is hollow, never green")
        check(Board.presence(a("idle", running: false, trust: true)) == .unsure, "and the trust prompt comes before not running")
        check(Board.presence(a("needs_you", failed: true)) == .off, "a failed restart is grey (the board's CARD_ST_FAILED_RESTART)")
        check(Board.presence(a("working", failed: true)) == .on, "CONTROL: only on needs_you, as the board")
        check(Board.presence(a("unknown")) == .unsure && Board.presence(a("something_new")) == .unsure,
              "unknown, and a state the phone does not know, are hollow")
        let parsed = Board.parseAgents(Data(#"{"agents":[{"sessionName":"f","state":"needs_you","disruption":{"failed":true}}]}"#.utf8))
        check(parsed?.first?.restartFailed == true, "kosmos#7341: disruption.failed is read from /api/status")
        // kosmos#7342: a pill only when there is something to see; its colour follows the state the word comes from.
        func q(_ x: Board.Agent, _ f: (inout Board.Agent) -> Void) -> Board.Agent { var y = x; f(&y); return y }
        check(Board.pill(a("idle")) == nil, "kosmos#7342: Idle shows no pill (Josh: no pill means all is well)")
        // Mona Lisa's ruling (10-27 15:4x): a red pill never says Idle or Working; it says Issue. Other words stay as sent.
        let redIdle = q(a("idle")) { $0 = Board.Agent(session: $0.session, name: $0.name, role: nil, state: "idle", task: nil, needsYou: true) }
        let redWorking = q(a("working")) { $0.macTone = .needsYou }
        check(Board.pill(redIdle) == .problem && Board.pillWord(redIdle) == "Issue", "kosmos#7342: a red pill that would say Idle says Issue")
        check(Board.pill(redWorking) == .problem && Board.pillWord(redWorking) == "Issue", "kosmos#7342: a red pill that would say Working says Issue")
        check(Board.pillWord(a("working")) == "Working" && Board.pillWord(a("idle")) == "Idle", "CONTROL: a green Working and a plain Idle keep their words")
        let stuckWord = q(a("working")) { $0.macTone = .needsYou; $0.macWord = "Messages stuck" }
        check(Board.pillWord(stuckWord) == "Messages stuck", "kosmos#7342: a word the Mac sent other than Idle or Working stays as sent")
        // Review 1: the word and its colour never disagree, by either rule, over every red route found.
        let routes: [Board.Agent] = [redIdle, redWorking, q(a("idle")) { $0.crashLooping = true }, q(a("working")) { $0.crashLooping = true },
                                     a("idle", failed: true), q(a("idle")) { $0 = Board.Agent(session: $0.session, name: $0.name, role: nil, state: "idle", task: nil, needsYou: true, macTone: .quiet) },
                                     a("working"), a("idle"), stuckWord]
        check(routes.allSatisfy { r in (Board.pillWord(r) == "Issue") == (Board.pill(r) == .problem && ["Idle", "Working"].contains(Board.statusWord(r)))
                                    && (Board.toneWord(r) == "Issue") == (Board.tone(r) == .needsYou && ["Idle", "Working"].contains(Board.statusWord(r))) },
              "review 1: Issue appears exactly where its colour is red, for the pill and for the tone (\(routes.count) routes)")
        let quietTone = Board.Agent(session: "z", name: "Z", role: nil, state: "idle", task: nil, needsYou: true, macTone: .quiet)
        check(Board.pillWord(quietTone) == "Issue" && Board.toneWord(quietTone) == "Idle" && Board.tone(quietTone) == .quiet,
              "review 2: a red pill (Issue) on the row, and the Mac's quiet tone (Idle, grey) on Today and the header: each word matches its own colour")
        // kosmos#10800 (Josh 12-11): the chat's title is the name only, so a state the chat says nowhere else is a line
        // where its banner is. Working (its own line), idle and a quiet blocked Waiting say nothing; a question or a
        // permission says nothing while its card is in the chat and its word when it is not.
        let line = { (x: Board.Agent, card: Bool) in Board.chatStateLine(x, cardShown: card) }
        let question = q(a("needs_you")) { $0.reportedByAgent = true }, permission = q(a("needs_you")) { $0.awaitingApproval = true }
        check(line(a("working"), false) == nil && line(a("idle"), false) == nil && line(a("blocked"), false) == nil,
              "kosmos#10800: Working, Idle and a quiet Waiting get no line in the chat")
        check(line(question, true) == nil && line(permission, true) == nil, "kosmos#10800: a question or permission with its card in the chat gets no line")
        check(line(question, false) == "Status: Question" && line(permission, false) == "Status: Needs permission",
              "kosmos#10800: a question or permission with no card in the chat is said")
        check(line(a("idle", running: false), false) == "Status: Not running" && line(a("idle", running: true, trust: false, failed: false), true) == nil,
              "kosmos#10800: not running is said (CONTROL: an idle agent is not, card or no card)")
        let cantTell = q(a("idle", running: false)) { $0.jobRunningUnseen = true }
        check(line(cantTell, false) == "Status: Can't tell", "kosmos#10800: can't tell is said")
        check(line(a("idle", running: false, trust: true), true) == "Status: Waiting on a trust prompt", "kosmos#10800: a trust prompt is said, card or no card")
        var looping = Board.Agent(session: "s", name: "S", role: nil, state: "working", task: nil, needsYou: true); looping.crashLooping = true
        check(line(looping, false) == "Status: Keeps stopping" && line(q(a("working")) { $0.crashLooping = true }, false) == "Status: Keeps stopping",
              "kosmos#10800: a crash loop is said, whether or not the board also counts it as needing the person")
        check(line(a("needs_you"), true) == "Status: Issue", "kosmos#10800: a plain needs-you (Issue) is said even beside a card")
        check(line(a("restarting", running: false), false)?.hasPrefix("Status: Restarting") == true, "kosmos#10800: a restart is said")
        check(line(q(a("restarting")) { $0.macWord = "Switching to Opus"; $0.macTone = .quiet }, false) == "Status: Switching to Opus",
              "kosmos#10800: a restart the Mac words its own way is said in its words")
        check(line(q(a("idle")) { $0.macWord = "Compacting"; $0.macTone = .quiet }, false) == nil,
              "kosmos#10800: CONTROL: another quiet word the Mac sends says nothing")
        check(line(stuckWord, false) == "Status: Messages stuck", "kosmos#10800: a needs-you word the Mac sends is said as sent")
        check(line(q(a("connection_lost")) { $0.reconnecting = true; $0.macTone = .quiet }, false) == "Status: Reconnecting\u{2026}",
              "kosmos#10800 review 1: a reconnect is said")
        check(line(q(a("idle")) { $0.macWord = "Not reporting"; $0.macTone = .quiet }, false) == "Status: Not reporting"
              && line(q(a("idle")) { $0.macWord = "Not started yet"; $0.macTone = .quiet }, false) == "Status: Not started yet",
              "kosmos#10800 review 1: the Mac's Not reporting and Not started yet are said (only the title said them)")
        check(line(q(a("something_new")) { $0.macWord = "Can't tell"; $0.macTone = .quiet }, false) == "Status: Can't tell",
              "kosmos#10800 review 2: the Mac's quiet Can't tell is said")
        check(Board.pill(a("working")) == .working, "working is the green pill with the Sweep")
        check(Board.pill(q(a("needs_you")) { $0.reportedByAgent = true }) == .asks, "an agent's question is blue")
        check(Board.pill(q(a("needs_you")) { $0.awaitingApproval = true }) == .asks, "a permission waiting is blue")
        // kosmos#11183: on Claude Code's own question form (the Mac's askingQuestion), a Question, blue, as the agent's own question.
        let onForm = Board.parseAgents(Data(#"{"agents":[{"sessionName":"q","name":"Q","state":"needs_you","askingQuestion":true},{"sessionName":"r","name":"R","state":"needs_you"}]}"#.utf8)) ?? []
        check(onForm.count == 2 && onForm[0].askingQuestion && !onForm[1].askingQuestion, "kosmos#11183: askingQuestion is read off the row (CONTROL: absent reads false)")
        check(onForm.count == 2 && Board.statusWord(onForm[0]) == "Question" && Board.pill(onForm[0]) == .asks, "kosmos#11183: Claude Code's question form is a blue Question")
        check(onForm.count == 2 && Board.statusWord(onForm[1]) == "Issue" && Board.pill(onForm[1]) == .problem, "kosmos#11183: CONTROL: without it the same row is a red Issue")
        check(Board.pill(a("needs_you")) == .problem, "CONTROL: a plain needs_you (the board's Issue) is a real problem, red")
        check(Board.pill(a("idle", running: false, trust: true)) == .asks, "a trust prompt is the person's to answer: blue")
        check(Board.pill(a("rate_limited")) == .held && Board.pill(a("restarting", running: false)) == .held,
              "rate limited and restarting are amber: held by something outside the agent")
        // kosmos#7342 (Josh 10-28 09:34): "Waiting" told him nothing: a blocked agent shows no pill, as an idle one does,
        // unless it needs him (then the red pill, from needsYou).
        check(Board.pill(a("blocked")) == nil, "a blocked agent shows no Waiting pill")
        check(Board.pill(Board.Agent(session: "x", name: "x", role: nil, state: "blocked", task: nil, needsYou: true)) == .problem, "CONTROL: a blocked agent that needs him still shows the red pill")
        // Review 1: a current Mac sends a blocked agent's tone as needs-you; on the phone it is still no pill, and quiet.
        check(Board.pill(q(a("blocked")) { $0.macTone = .needsYou }) == nil, "the Mac's needs-you tone does not bring back a Waiting pill")
        check(Board.tone(q(a("blocked")) { $0.macTone = .needsYou }) == .quiet, "a blocked agent is not sorted or listed as needing him on the phone")
        check(Board.pill(q(a("idle")) { $0.macTone = .needsYou }) == .problem, "CONTROL: the Mac's needs-you tone still reddens any other quiet state")
        check(Board.pill(a("idle", running: false)) == .problem && Board.pill(a("stopped")) == .problem, "not running is red")
        check(Board.pill(q(a("idle", running: false)) { $0.jobRunningUnseen = true }) == .cantTell, "a job Kosmos cannot see is grey, not red")
        check(Board.pill(q(a("working")) { $0.crashLooping = true }) == .problem, "a crash loop is red")
        check(Board.pill(a("unknown")) == .cantTell && Board.pill(a("something_new")) == .cantTell, "unknown and unrecognised states are grey")
        // kosmos#7354: the red count on each avatar is the Mac's waiting total (engine/status.js waitingTotal), agent by agent.
        do {
            let rows = Board.parseAgents(Data(#"{"agents":[{"sessionName":"a","state":"needs_you","dmUnread":2},{"sessionName":"b","state":"idle","dmUnread":3},{"sessionName":"g","state":"needs_you","dmUnread":4,"isGuide":true},{"sessionName":"c","state":"working","dmUnread":null},{"sessionName":"d","state":"idle"},{"sessionName":"e","state":"working","deliveryStall":{"since":"2026-10-27T10:00:00Z"}},{"sessionName":"f","state":"idle","deliveryStall":null}]}"#.utf8)) ?? []
            check(rows.map(\.dmUnread) == [2, 3, 4, 0, 0, 0, 0] && rows.map(\.isGuide) == [false, false, true, false, false, false, false],
                  "kosmos#7354: dmUnread and isGuide are read; a null or missing count is 0")
            // Expected values written out from the Mac's rules (engine/status.js needsPerson and waitingTotal, server.js
            // countAgents over non-guide rows), not from the phone's own needsYou: a needs_you agent counts 1, each unread
            // reply 1, a stalled delivery 1, the guide nothing, a null stall nothing.
            check(rows.map(Board.noticeCount) == [3, 3, 0, 0, 0, 1, 0], "review: each avatar's count is its share of the Mac's total (\(rows.map(Board.noticeCount)))")
            check(rows.map(Board.noticeCount).reduce(0, +) == 7, "the rows add up to the Mac's total for agents: 7")
            check(Board.jsTruthy(["since": "x"]) && !Board.jsTruthy(NSNull()) && !Board.jsTruthy(nil) && !Board.jsTruthy(false) && !Board.jsTruthy(0) && !Board.jsTruthy(""),
                  "a field reads as the Mac's Boolean() reads it")
            check(Board.noticeCount(Board.Agent(session: "x", name: "x", role: nil, state: "idle", task: nil, needsYou: false)) == 0,
                  "CONTROL: an agent with nothing waiting shows no count")
            check(Board.noticeWords(3) == "3 notifications" && Board.noticeWords(1) == "1 notification" && Board.noticeWords(0) == nil,
                  "VoiceOver hears the count as notifications (Mona Lisa, #7342), never a zero")
            // kosmos#7342 (Mona Lisa): the bubble's number in full to 99, then 99+; nothing at 0.
            check(Board.noticeBubbleText(0) == nil && Board.noticeBubbleText(7) == "7" && Board.noticeBubbleText(99) == "99" && Board.noticeBubbleText(100) == "99+",
                  "the bubble shows 1 to 99 in full, then 99+ (never 9+)")
            // kosmos#7342: the Agents tab is the rows' bubbles added up, so the rows always explain it; off is none.
            let rowsA = [Board.Agent(session: "a", name: "A", role: nil, state: "idle", task: nil, needsYou: true),
                         Board.Agent(session: "b", name: "B", role: nil, state: "idle", task: nil, needsYou: false)]
            let sum = rowsA.reduce(0) { $0 + Board.noticeCount($1) }
            check(Board.agentsTabBadge(waiting: 292, agents: rowsA) == sum && sum == 1,
                  "the Agents tab is the sum of its rows' counts, not the Mac's total (292 was all project-room posts)")
            check(Board.agentsTabBadge(waiting: nil, agents: rowsA) == 0, "with the count switched off, no Agents badge")
            check(Board.agentsTabBadge(waiting: 292, agents: rowsA, stale: true) == 0, "review 1: a list shown as not updating shows no bubbles, so no tab badge")
            // kosmos#11766 (Josh 12-23): the agent whose chat is on screen beside the list counts no replies, since he is reading
            // them; a needs-you still counts, and every other agent keeps its count.
            check(rows.map { Board.noticeCount($0, open: "b") } == [3, 0, 0, 0, 0, 1, 0], "the open chat's replies are not counted (\(rows.map { Board.noticeCount($0, open: "b") }))")
            check(Board.noticeCount(rows[0], open: "a") == 1, "the open chat's needs-you still counts, its 2 replies do not")
            check(rows.map { Board.noticeCount($0, open: "nobody") } == [3, 3, 0, 0, 0, 1, 0], "CONTROL: a name on no row changes no count")
            check(Board.agentsTabBadge(waiting: 7, agents: rows, open: "b") == 4 && Board.agentsTabBadge(waiting: 7, agents: rows) == 7,
                  "the Agents tab is the rows' counts as shown, the open chat's replies left out")
            let seen = Board.dmSeenRequest(mac: URL(string: "https://studio.kosmosplus.com")!, session: "dana")
            check(seen?.httpMethod == "POST" && seen?.url?.path == "/api/agent/dana/seen", "opening the chat moves the board's read cursor (server.js dmSeen)")
            check(Board.dmSeenRequest(mac: URL(string: "https://studio.kosmosplus.com")!, session: "../x") == nil, "CONTROL: a name the board would refuse is never sent")
        }
        check(Board.presenceWords(.off, word: "Issue") == "not running", "review: a grey dot beside another word is spoken")
        check(Board.presenceWords(.off, word: "Not running") == nil, "CONTROL: not said twice when the word says it")
        check(Board.presenceWords(.unsure, word: "Idle") != nil && Board.presenceWords(.on, word: "Idle") == nil, "a hollow dot is spoken; a green one adds nothing")
        // Review: the pill is never calmer than what the board counts as needing the person.
        func needing(_ s: String) -> Board.Agent { Board.Agent(session: "x", name: "x", role: nil, state: s, task: nil, needsYou: true) }
        check(Board.pill(needing("connection_lost")) == .problem, "review: a reconnect that gave up is red, not amber")
        check(Board.pill(a("connection_lost")) == .held, "CONTROL: a connection still being retried stays amber")
        check(Board.pill(needing("rate_limited")) == .problem, "review: a rate limit stuck on its error is red")
        check(Board.pill(needing("idle")) == .problem, "review: an idle agent whose helper gave up shows a red pill, not none")
        check(Board.pill(q(a("working")) { $0.macWord = "Messages stuck"; $0.macTone = .needsYou }) == .problem,
              "review: a word the Mac counts as needs you (Messages stuck) is red, not a green Working pill")
        check(Board.pill(q(a("unknown")) { $0.macWord = "Can't tell"; $0.macTone = .needsYou }) == .cantTell,
              "review: Can't tell stays grey though the Mac's tone for it is needs you")
        check(Board.pill(q(a("idle", running: false)) { $0.jobRunningUnseen = true; $0.macWord = "Can't tell"; $0.macTone = .needsYou }) == .cantTell,
              "review: and so does a job Kosmos cannot see, as a current Mac sends it")
        check(Board.pill(q(a("rate_limited")) { $0.macTone = .needsYou }) == .held, "CONTROL: the Mac's needs-you tone leaves a held state amber")
        check(Board.pill(q(needing("needs_you")) { $0.reportedByAgent = true }) == .asks,
              "CONTROL: an agent's question stays blue though the board counts it as needing the person")
        // kosmos#7421: the desktop's eight orders (web/index.html sortAgents), each with a tie on name and on position.
        func ag(_ s: String, _ n: String, state: String = "idle", needs: Bool = false, role: String? = nil, model: String? = nil,
                talked: Double? = nil, active: Double? = nil, made: Double? = nil) -> Board.Agent {
            var a = Board.Agent(session: s, name: n, role: role, state: state, task: nil, needsYou: needs)
            a.model = model
            a.lastTalkedAt = talked.map { Date(timeIntervalSince1970: $0) }
            a.lastActiveAt = active.map { Date(timeIntervalSince1970: $0) }
            a.createdAt = made.map { Date(timeIntervalSince1970: $0) }
            return a
        }
        let crew = [ag("b", "bea", state: "working", role: "writer", model: "Claude Opus 5", talked: 100, active: 50, made: 1),
                    ag("a", "Al", state: "blocked", role: nil, model: nil, talked: 300, active: nil, made: 3),
                    ag("c", "al", needs: true, role: "Analyst", model: "codex", talked: nil, active: 90, made: 2),
                    ag("d", "Dee", role: "writer", model: "Claude Opus 5", talked: 100, active: 50, made: nil)]
        func order(_ s: Board.AgentSort, projects: [String: String] = [:], stars: Set<String>? = nil) -> [String] {
            Board.agentOrder(crew, sort: s, projects: projects, stars: stars).map(\.session)
        }
        check(order(.name) == ["a", "c", "b", "d"], "Name A to Z: without case, a tie keeps the computer's order")
        check(order(.talked) == ["a", "b", "d", "c"], "Last talked to: newest first, a tie by name, never talked to last")
        check(order(.active) == ["c", "b", "d", "a"], "Recently active: newest first, unknown last")
        check(order(.newest) == ["a", "c", "b", "d"], "Newest first: by when it was made, unknown last")
        check(order(.needs) == ["c", "a", "b", "d"], "Needs you first: needs you, blocked, working, idle (the desktop's needsRank)")
        check(order(.model) == ["b", "d", "c", "a"], "By model: A to Z, no model last")
        check(order(.role) == ["c", "b", "d", "a"], "By role: A to Z by the role line, none last")
        check(order(.project, projects: ["d": "Alpha", "a": "beta"]) == ["d", "a", "c", "b"], "By project: the first project A to Z, none last (by name)")
        check(order(.name, stars: ["d"]) == ["d", "a", "c", "b"] && order(.talked, stars: ["d", "c"]) == ["d", "c", "a", "b"], "starred agents first in every order, the order applied within each group (#6719)")
        check(Board.agentSort(saved: "board") == .needs && Board.agentSort(saved: "name") == .name && Board.agentSort(saved: "x") == .talked, "the phone's older saved choice still means Needs you first; anything unknown is the desktop's default")
        check(Board.sortModel(["earlierModelName": "Opus 4.5"]) == "Claude Opus 4.5" && Board.sortModel(["modelName": "Claude Sonnet 5", "plannedModelName": "x"]) == "Claude Sonnet 5" && Board.sortModel(["runner": "claude"]) == nil && Board.sortModel(["runner": "codex"]) == "OpenAI", "the model the order reads: live, then planned, then the earlier session's")
        check(Board.sortModel(["runner": "codex", "modelName": "o3"]) == "OpenAI o3" && Board.sortModel(["runner": "codex", "modelName": "GPT 5.6"]) == "GPT 5.6"
              && Board.sortModel(["runner": "codex", "account": ["provider": "alibaba"], "modelName": "3 Max"]) == "Qwen 3 Max"
              && Board.sortModel(["runner": "antigravity"]) == "Gemini (Google subscription)" && Board.sortModel(["runner": "muse"]) == "Meta Muse"
              && Board.sortModel(["runner": "gemini", "modelName": "Gemini 3.8 Flash", "settingModelName": "Gemini 3 Pro"]) == "Gemini 3.8 Flash (set to Gemini 3 Pro)"
              && Board.sortModel(["state": "stopped", "modelName": "Haiku 4.5", "plannedModelName": "Opus 5"]) == "Claude Opus 5"
              && Board.sortModel(["state": "working", "modelName": "Haiku 4.5", "plannedModelName": "Opus 5"]) == "Claude Haiku 4.5",
              "review 1: By model reads the desktop's own model line (modelLine), provider words and a stopped agent's planned model included")
        let row = #"{"agents":[{"sessionName":"eli","name":"Eli","state":"idle","lastTalkedAt":"2026-10-27T20:00:00Z","lastActiveAt":"2026-10-27T21:00:00Z","createdAt":"2026-10-01T09:00:00Z","modelName":"Opus 5","role":"writes copy","profile":{"role":"Designer"},"deliveryStall":{"since":"2026-10-27T20:00:00Z"}}]}"#
        let parsedRow = Board.parseAgents(Data(row.utf8))?.first
        check(parsedRow?.lastTalkedAt == Board.isoDate("2026-10-27T20:00:00Z") && parsedRow?.lastActiveAt == Board.isoDate("2026-10-27T21:00:00Z")
              && parsedRow?.createdAt == Board.isoDate("2026-10-01T09:00:00Z") && parsedRow?.model == "Claude Opus 5"
              && parsedRow?.profileRole == "Designer" && parsedRow?.deliveryStall == true && parsedRow?.lastTalkedAt != nil,
              "review 1: the status row's times, model, picked role and stuck messages are read")
        var picked = ag("e", "Eve", role: "zz parsed"); picked.profileRole = "Aa picked"
        check(Board.agentOrder([crew[0], picked], sort: .role).map(\.session) == ["e", "b"], "review 1: By role reads the role picked on the profile before the parsed line (the desktop's roleLine)")
        check(Board.keepingOrder([crew[0]], with: [crew[0], crew[3], crew[1]], sort: .name).map(\.session) == ["b", "a", "d"], "review 2: agents new on a live update join the end in the chosen order, the shown rows held still")
        check(Board.sortModel(["state": "needs_you", "disruption": ["failed": true], "modelName": "Haiku 4.5", "plannedModelName": "Opus 5"]) == "Claude Opus 5", "review 2: a failed restart counts as not running, as on the desktop (its planned model)")
        var stuck = ag("f", "Fay", state: "idle"); stuck.deliveryStall = true
        check(Board.agentOrder([crew[0], stuck], sort: .needs).map(\.session) == ["f", "b"], "review 1: stuck messages rank with needs you (the desktop's agentNeedsAttention)")
    }
}

await boardLoopTests()

// MARK: - kosmos#9745: Settings says when the icon number is off in iOS

do {
    typealias P = PushBridge.Permission
    check(PushBridge.badgesOff(permission: .allowed, badgeDisabled: true), "#9745 allowed, Badges off in iOS: the line shows")
    check(!PushBridge.badgesOff(permission: .allowed, badgeDisabled: false), "#9745 allowed, Badges on: no line")
    for p in [P.notDetermined, .denied, .unknown] {
        check(!PushBridge.badgesOff(permission: p, badgeDisabled: true), "#9745 \(p): no line (the ask or iOS Settings covers it)")
    }
}

// MARK: - kosmos#7222: notification permission is asked on the Agents tab, not at launch

do {
    typealias P = PushBridge.Permission
    // A launch registers only a phone that already said yes; it never asks.
    check(PushBridge.registersAtLaunch(.allowed), "#7222 launch: an allowed phone re-registers with APNs")
    for p in [P.notDetermined, .denied, .unknown] {
        check(!PushBridge.registersAtLaunch(p), "#7222 launch: \(p) does not register (and nothing at launch asks)")
    }
    // The ask is offered only when it can mean something.
    check(PushBridge.offersAsk(permission: .notDetermined, agentsCurrent: true, dismissed: false),
          "#7222 never asked, agents of a connected Mac current on screen: offered")
    check(!PushBridge.offersAsk(permission: .notDetermined, agentsCurrent: false, dismissed: false),
          "#7222 no current agents list (signed out, no Mac, reaching, not updating): not offered")
    check(!PushBridge.offersAsk(permission: .notDetermined, agentsCurrent: true, dismissed: true),
          "#7222 the person said not now: not offered again")
    for p in [P.allowed, .denied, .unknown] {
        check(!PushBridge.offersAsk(permission: p, agentsCurrent: true, dismissed: false),
              "#7222 permission \(p) (already answered, or not read yet): not offered")
    }
}

// MARK: - kosmos#7252: the Today tab switched off (Josh, 2026-10-26: "kill the today tab for now")

check(AppTabs.todayTab == false, "#7252: the shipped app has the Today tab switched off")
check(AppTabs.visible(tasksTab: true) == [.agents, .projects, .tasks, .settings], "#7252: no Today in the bar, Tasks earned")
check(AppTabs.visible(tasksTab: false) == [.agents, .projects, .tasks, .settings], "#7266: four tabs, Tasks shown whether or not the board has earned it")
check(AppTabs.keep(.tasks, tasksTab: false) == .tasks, "#7266: Tasks never leaves the four-tab bar")
check(AppTabs.visible(tasksTab: false, todayTab: true) == [.today, .agents, .projects, .settings], "#7266: the five-tab bar (screenshot build) still earns Tasks")
check(AppTabs.keep(.today, tasksTab: true) == .agents, "#7252: a selection on the hidden Today goes to Agents")
check(AppTabs.barTab(forPage: .today, tasksTab: true) == .today, "#7252: the board's home page is still the board page (shown over the tabs)")
check(AppTabs.barTab(forPage: .settings, tasksTab: true) == .today, "#7252: the board's Settings is the board page, not the native Settings")
// Review 2: with Today off every tab the bar offers is native, so the board page moving by itself never moves the bar.
for sel in AppTabs.visible(tasksTab: true) {
    let a = URL(string: "https://mac.example/#agents"), b = URL(string: "https://mac.example/#settings")
    check(AppTabs.follow(from: a, to: b, selected: sel, barHeld: false, tasksTab: true) == nil, "#7252: a page move leaves \(sel) where it is")
}

// MARK: - kosmos#7266: the + buttons ask the board's door for a create

check(AppTabs.pressScript(door: "new-agent").contains("window.kosmosAppTab('new-agent')"), "#7266: the create name goes to the door")
check(AppTabs.pressScript(door: "settings-plus").contains("if (window.kosmosAppTab('settings-plus') === true || window.kosmosAppTab('settings') === true) return 'opened';"),
      "#8959 D2c review 3: a Settings section an older board does not know falls back to plain Settings")
check(!AppTabs.pressScript(door: "settings").contains("|| window.kosmosAppTab") && !AppTabs.pressScript(door: "new-agent").contains("|| window.kosmosAppTab"),
      "#8959 D2c review 3: only a settings-* name has the fallback")
check(AppTabs.pressScript(.agents) == nil && AppTabs.pressScript(.projects) == AppTabs.pressScript(door: "projects"), "#7266: a section press is unchanged")
check(AppTabs.pressScript(door: "new-agent").contains("return 'covered'; return 'refused'") && !AppTabs.pressScript(door: "projects").contains(".rm-back"), "#7266 review 2: only a create reads a covered board as covered; a section press is unchanged")
// Review 3 (switcher): a + goes to the computer the switcher shows.
let studioURL = URL(string: "https://studio.kosmosplus.com/")!, laptopURL = URL(string: "https://laptop.kosmosplus.com/")!
check(AppTabs.createTarget(pageURL: URL(string: "https://studio.kosmosplus.com/?tab=agents"), shown: laptopURL) == laptopURL, "#7266 review 3: the page on Studio while Laptop is shown loads Laptop's board first")
check(AppTabs.createTarget(pageURL: URL(string: "https://LAPTOP.kosmosplus.com/?tab=agents"), shown: laptopURL) == nil && AppTabs.createTarget(pageURL: studioURL, shown: nil) == nil, "#7266 review 3: already there, or no computer shown: press where the page is")
// Review 3: through the real answer parsing, the covered answer waits and never falls back (review 2 returned 'absent',
// which answer() reads as .noDoor and the fallback fired).
let coveredMac = URL(string: "https://studio.kosmosplus.com/?tab=agents")!
check(AppTabs.answer("covered", error: nil) == .absent && AppTabs.createFallback(door: "new-agent", AppTabs.answer("covered", error: nil), pageURL: coveredMac) == nil, "#7266 review 3: a covered create's own answer string waits and has no fallback")
check(AppTabs.createFallback(door: "new-agent", AppTabs.answer("refused", error: nil), pageURL: coveredMac) != nil, "#7266 review 3: CONTROL: a plain refusal through the same parsing does fall back")
var lateT = PressTracker()
let firstRun = lateT.press(.projects, page: .ready, section: true, door: "new-project")
_ = lateT.press(.tasks, page: .ready, section: true)
check(firstRun.map { !lateT.isCurrent($0.serial) } == true, "#7266 review 3: an answer to an earlier press is not current (its fallback is skipped)")
do {
    var t = PressTracker()
    let waited = t.press(.agents, page: .loading, section: true, door: AppTabs.Create.agent.rawValue)
    check(waited == nil && t.pending == .agents && t.pendingDoor == "new-agent", "#7266: a create on a loading page waits, with its door kept for the replay")
    // Review 1: through the tracker's own replay rule (ContentView.loaded uses it), not a hand-built door.
    check(t.replay?.tab == .agents && t.replay?.door == "new-agent", "#7266: a waiting create has a replay with its door")
    let replay = t.replay ?? (tab: .agents, door: nil, host: nil)
    let run = t.press(replay.tab, page: .ready, section: true, door: replay.door)
    check(run?.script.contains("'new-agent'") == true, "#7266: the replay presses the create, not the bare section")
    _ = t.press(.agents, page: .ready)   // the native Agents tab
    check(t.pending == nil && t.pendingDoor == nil, "#7266: the native tab ends a waiting create")
    _ = t.press(.projects, page: .loading, section: true, door: AppTabs.Create.project.rawValue)
    t.loadingOwnPage()
    check(t.pendingDoor == nil, "#7266: a page the app loads itself clears a waiting create")
    // Review 1: a create the board turned down falls back; a waiting or opened press, or no create, does not.
    let mac = URL(string: "https://studio.kosmosplus.com/?tab=agents#x")!
    check(AppTabs.createFallback(door: "new-project", .refused, pageURL: mac) == .projects, "#7266: a refused project create opens the board's Projects")
    check(AppTabs.createFallback(door: "new-agent", .refused, pageURL: mac) == .load(URL(string: "https://studio.kosmosplus.com/?tab=create")!), "#7266: a refused agent create loads the board's create page on the same Mac")
    check(AppTabs.createFallback(door: "new-agent", .noDoor, pageURL: mac) != nil, "#7266: an older board without the door falls back too")
    check(AppTabs.createFallback(door: "new-agent", .opened, pageURL: mac) == nil && AppTabs.createFallback(door: "new-agent", .absent, pageURL: mac) == nil, "#7266: an opened or still-waiting create has no fallback")
    check(AppTabs.createFallback(door: "new-agent", .noDoor, pageURL: URL(string: "https://login.kosmosplus.com/")!) == nil, "#7266: on the sign-in page the create still waits")
    check(AppTabs.createFallback(door: nil, .refused, pageURL: mac) == nil, "#7266: a plain section press has no create fallback")
}
do {
    // Review 5: a create meant for one computer (its board loaded for it) replays only on that computer's board.
    var t = PressTracker()
    _ = t.press(.agents, page: .loading, section: true, door: "new-agent", host: "laptop.kosmosplus.com")
    check(t.replay(host: "studio.kosmosplus.com") == nil, "#7266 review 5: a load on another computer does not replay the create")
    check(t.pending == .agents && t.pendingDoor == "new-agent", "#7266 review 5: and the create keeps waiting (a sign-in hop on the way is not a drop)")
    let back = t.replay(host: "laptop.kosmosplus.com")
    check(back?.door == "new-agent" && back?.host == "laptop.kosmosplus.com", "#7266 review 5: the named computer's load replays it, its host carried")
    _ = t.press(.agents, page: .ready, section: true, door: back?.door, host: back?.host)
    check(t.pendingHost == "laptop.kosmosplus.com", "#7266 review 5: a replayed create that waits again keeps its computer")
    t.loadingOwnPage()
    check(t.pendingHost == nil, "#7266 review 5: a page the app loads itself clears it")
    var any = PressTracker()
    _ = any.press(.agents, page: .loading, section: true, door: "new-agent")
    check(any.replay(host: "studio.kosmosplus.com")?.door == "new-agent", "#7266 review 5: CONTROL: a create with no computer named replays on any page")
}
do {
    // Review 6: a failed load of the named computer ends its create; a failed load elsewhere does not (the control).
    var t = PressTracker()
    _ = t.press(.agents, page: .loading, section: true, door: "new-agent", host: "laptop.kosmosplus.com")
    t.loadFailed(host: "studio.kosmosplus.com")
    check(t.pending == .agents && t.pendingHost == "laptop.kosmosplus.com", "#7266 review 6: CONTROL: a failed load of another computer leaves the create waiting")
    t.loadFailed(host: "Laptop.KosmosPlus.com")
    check(t.pending == nil && t.pendingDoor == nil && t.pendingHost == nil, "#7266 review 6: a failed load of the named computer (any case) ends the create")
    var u = PressTracker()
    _ = u.press(.agents, page: .loading, section: true, door: "new-agent", host: "laptop.kosmosplus.com")
    check(u.replay(host: "LAPTOP.kosmosplus.com")?.door == "new-agent", "#7266 review 6: the replay's host match ignores case, as createTarget's does")
    let run = u.press(.agents, page: .ready, section: true, door: "new-agent", host: "laptop.kosmosplus.com")
    _ = u.answered(serial: run?.serial ?? -1, .opened, pageURL: URL(string: "https://laptop.kosmosplus.com/"))
    check(u.pendingHost == nil, "#7266 review 6: an opened create clears its computer")
    var d = PressTracker()
    _ = d.press(.agents, page: .loading, section: true, door: "new-agent", host: "laptop.kosmosplus.com")
    d.drop(selected: .agents)
    check(d.pendingHost == nil, "#7266 review 6: a dropped page clears it")
    var n = PressTracker()
    _ = n.press(.agents, page: .loading, section: true, door: "new-agent", host: "laptop.kosmosplus.com")
    _ = n.press(.agents, page: .ready)
    check(n.pendingHost == nil, "#7266 review 6: the native tab clears it")
}

section("kosmos#7389: a Kosmos+ download, saved through the share sheet (the Mac's #5167 rules)")
do {
    let coord = URL(string: "https://login.kosmosplus.com")!
    let page = URL(string: "https://studio.kosmosplus.com/?tab=files")!
    let file = URL(string: "https://studio.kosmosplus.com/api/files/report.pdf")!
    check(Download.isBoardPage(page, coordinator: coord), "a computer's Kosmos+ address is a board")
    for bad in ["https://login.kosmosplus.com/", "https://www.kosmosplus.com/", "https://billing.kosmosplus.com/", "https://evil.example/",
                "http://studio.kosmosplus.com/", "https://a.b.kosmosplus.com/", "https://studio.kosmosplus.com:8443/", "https://u@studio.kosmosplus.com/"] {
        check(!Download.isBoardPage(URL(string: bad)!, coordinator: coord), "CONTROL: not a board: \(bad)")
    }
    check(!Download.isBoardPage(nil, coordinator: coord), "no page is not a board")
    check(Download.isSameOrigin(file, page: page) && Download.isSameOrigin(URL(string: "https://studio.kosmosplus.com:443/x")!, page: page),
          "the same origin, the default port written or not")
    check(!Download.isSameOrigin(URL(string: "https://other.kosmosplus.com/x")!, page: page) && !Download.isSameOrigin(URL(string: "http://studio.kosmosplus.com/x")!, page: page),
          "CONTROL: another computer or another scheme is not the same origin")
    // A download the page asked for (<a download>).
    check(Download.decideAction(target: file, page: page, coordinator: coord) == .save, "a board's own file is saved")
    check(Download.decideAction(target: URL(string: "https://other.kosmosplus.com/x")!, page: page, coordinator: coord) == .refuse(Download.notFromThisBoard),
          "CONTROL: a file from another address is refused, in the Mac's words")
    check(Download.decideAction(target: file, page: URL(string: "https://evil.example/")!, coordinator: coord) == .refuse(Download.notABoard),
          "CONTROL: a page that is not a board cannot save")
    // A main-frame answer.
    func resp(_ status: Int, attachment: Bool = true, canShow: Bool = false, target: URL? = file, page p: URL? = page) -> Download.ResponseDecision {
        Download.decideResponse(status: status, attachment: attachment, canShow: canShow, target: target, page: p, coordinator: coord)
    }
    check(resp(200) == .save, "an attachment from the board is saved")
    check(resp(200, attachment: false, canShow: false) == .save, "a board file the window cannot show (a .zip) is saved")
    check(resp(200, attachment: false, canShow: true) == .show, "CONTROL: a page the window can show is shown, not saved")
    check(resp(204) == .show && resp(205) == .show, "a 204 or 205 has nothing to save")
    check(resp(200, target: URL(string: "https://other.kosmosplus.com/x")!) == .refuse(Download.fromElsewhere), "an attachment from elsewhere is refused")
    check(resp(200, attachment: false, target: URL(string: "https://other.kosmosplus.com/x")!) == .refuse(Download.notOpenedElsewhere),
          "review 1: a file the window cannot show, from elsewhere, is said as not opened or saved (the Mac's words)")
    check(resp(200, page: URL(string: "https://evil.example/")!) == .refuse(Download.notABoard)
          && resp(200, attachment: false, page: URL(string: "https://evil.example/")!) == .refuse(Download.notOpenedNotABoard),
          "a page that is not a board cannot save, in the Mac's two wordings")
    check(resp(200, page: nil) == .refuse(nil), "no page yet (the app's own load): refused and not said")
    // Review 1: every board download is an <a download>, which never reaches the response policy: what arrives is judged
    // at its destination (Download.decideDestination), the Mac's decideDestinationUsing.
    let dl = URL(string: "https://studio.kosmosplus.com/api/attachments/a1")!
    let filesDl = URL(string: "https://studio.kosmosplus.com/api/agent/dana/files/download?path=x")!
    check(Download.decideDestination(status: 200, mimeType: "application/pdf", attachment: true, url: dl) == .keep, "a file that arrived is kept")
    check(Download.decideDestination(status: 204, mimeType: nil, attachment: false, url: dl) == .drop(nil),
          "review 1: a 204 (the board refused the download and its page says why) keeps nothing and says nothing")
    check(Download.decideDestination(status: 404, mimeType: "application/json", attachment: false, url: dl) == .drop(Download.couldNotGet),
          "an error answer is never kept as the file, and is said")
    check(Download.decideDestination(status: 200, mimeType: "text/html", attachment: false, url: dl) == .drop(Download.couldNotGet),
          "review 1: a web page where a file was expected (a signed-out computer's sign-in page) is never kept")
    check(Download.decideDestination(status: 200, mimeType: "text/html", attachment: true, url: dl) == .keep,
          "review 1: CONTROL: a web page sent as an attachment IS the file (an agent's .html attachment)")
    check(Download.decideDestination(status: 500, mimeType: "text/html", attachment: false, url: filesDl) == .drop(nil),
          "the Files lists' own routes say a refusal on the page, so the app says nothing")
    check(Download.pageSaysRefusal(filesDl) && Download.pageSaysRefusal(URL(string: "https://s.kosmosplus.com/api/project/p1/file-download")!)
          && !Download.pageSaysRefusal(dl), "the routes whose page says it themselves (the Mac's pageSaysDownloadRefusal)")
    check(Download.pageSaysRefusal(URL(string: "https://s.kosmosplus.com/api/agent/dana/files/download-folder?path=x")!),
          "review 3: the folder download (#6724) says its refusals on the page too")
    check(Download.redirectedElsewhere == "The file pointed somewhere Kosmos does not save from, so it was not saved.", "a redirect elsewhere in the Mac's words")
    // The name.
    check(Download.fileName("report.pdf") == "report.pdf" && Download.fileName(nil) == "download" && Download.fileName("../../etc/x") == "-..-etc-x"
          && Download.fileName(".hidden") == "hidden" && Download.fileName("   ") == "download", "the name is safe for a file")
    // The Mac's guard.
    let t0 = Date(timeIntervalSince1970: 1_000_000)
    check(Download.shouldSay(up: false, refusal: true, lastAt: nil, now: t0, shownThisPage: 0), "the first refusal is said")
    check(!Download.shouldSay(up: true, refusal: true, lastAt: nil, now: t0, shownThisPage: 0), "none while one is on screen")
    check(!Download.shouldSay(up: false, refusal: true, lastAt: t0, now: t0.addingTimeInterval(5), shownThisPage: 1), "none within 10 s of the last, whatever its sentence")
    check(Download.shouldSay(up: false, refusal: true, lastAt: t0, now: t0.addingTimeInterval(10), shownThisPage: 1), "CONTROL: said again after 10 s")
    check(!Download.shouldSay(up: false, refusal: true, lastAt: nil, now: t0, shownThisPage: 2), "at most twice for one sentence on one page")
    check(Download.fileName(String(repeating: "a", count: 130) + "." + String(repeating: "b", count: 119)).first != "." && Download.fileName(String(repeating: "a", count: 200)).count == 120,
          "review 4: a long name is cut to 120 and never starts on a dot")
    check(Download.fileName("photo\u{202E}gpj.exe") == "photogpj.exe" && Download.fileName("a\u{2028}b") == "ab", "review 1: no direction or separator characters in a name")
    check(Download.getting("report.pdf") == "Getting report.pdf" && Download.failed("The network connection was lost.") == "The file could not be downloaded (The network connection was lost.).",
          "Mona Lisa's words")
}

section("a chat showing, counted for the board (kosmos#7420)")
do {
    let t0 = Date(timeIntervalSince1970: 1000)
    let plain = Board.ChatOpenCount()
    check(plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0) == nil, "never shown: nothing to count")
    plain.shown(rowsDrawn: false, now: t0)
    check(plain.finish(hasRows: false, excused: false, app: "0.1.0 (53)", now: t0 + 60) == nil, "a chat with no messages is not counted")
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.rows(empty: true, now: t0 + 30)
    let closing = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 30.1)
    check((closing?["closedBlank"] as? Bool) == false && (closing?["rebuilds"] as? Int) == 0, "rows leaving as the chat closes are not a blank")
    check(plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 31) == nil, "a finished showing cannot be sent twice")
    plain.shown(rowsDrawn: false, now: t0); plain.rebuilt(); plain.rebuilt(); plain.rows(empty: false, now: t0 + 2); plain.rows(empty: true, now: t0 + 10)
    let stuck = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 13)
    check((stuck?["closedBlank"] as? Bool) == true && (stuck?["rebuilds"] as? Int) == 2, "blank at close for 3 s, with its rebuilds")
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.rebuilt(now: t0 + 20)
    let rebuiltBlank = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 24)
    check((rebuiltBlank?["closedBlank"] as? Bool) == true, "a rebuilt list that drew no row by close is blank")
    // kosmos#9955: the keyboard squeezed the list at t0 + 2 and the rows left with it; the squeeze ended at t0 + 20.
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.squeezeStarted(now: t0 + 2); plain.rows(empty: true, now: t0 + 2); plain.squeezeEnded(now: t0 + 20)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 21)?["closedBlank"] as? Bool) == false, "a list closed 1 s after a squeeze ended is not a blank")
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.squeezeStarted(now: t0 + 2); plain.rows(empty: true, now: t0 + 2); plain.squeezeEnded(now: t0 + 20)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 24)?["closedBlank"] as? Bool) == true, "CONTROL: still blank 4 s after the squeeze ended is a blank")
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.squeezeStarted(now: t0 + 15); plain.squeezeEnded(now: t0 + 20); plain.rows(empty: true, now: t0 + 30)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 30.1)?["closedBlank"] as? Bool) == false, "CONTROL: a squeeze ending with rows drawn starts no blank clock")
    // A blank already running when the keyboard rose (t0 + 2, squeeze at t0 + 5) keeps its clock: closed 2 s after the squeeze
    // ended it has been blank 10 s, and counts.
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.rows(empty: true, now: t0 + 2); plain.squeezeStarted(now: t0 + 5); plain.squeezeEnded(now: t0 + 10)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 12)?["closedBlank"] as? Bool) == true, "a blank that began before the squeeze keeps its clock and counts")
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.rows(empty: true, now: t0 + 2); plain.squeezeEnded(now: t0 + 10)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 12)?["closedBlank"] as? Bool) == true, "CONTROL: an end with no start heard restarts nothing")
    // The rows leave in the layout pass just before the size change reports the squeeze (0.2 s): still the squeeze's blank.
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.rows(empty: true, now: t0 + 9.8); plain.squeezeStarted(now: t0 + 10); plain.squeezeEnded(now: t0 + 20)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 21)?["closedBlank"] as? Bool) == false, "rows leaving 0.2 s before the squeeze is reported are the squeeze's")
    // Closed during the squeeze: the squeeze's blank is not counted, one already running is.
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.squeezeStarted(now: t0 + 2); plain.rows(empty: true, now: t0 + 2)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 30)?["closedBlank"] as? Bool) == false, "closed during the squeeze that blanked it: not counted")
    plain.squeezeEnded(now: t0 + 31)
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.rows(empty: true, now: t0 + 2); plain.squeezeStarted(now: t0 + 10)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 12)?["closedBlank"] as? Bool) == true, "CONTROL: closed during a squeeze, a blank already running before it counts")
    plain.squeezeEnded(now: t0 + 13)
    // A showing that opens squeezed (the squeeze outlives the previous showing's reset).
    plain.squeezeStarted(now: t0); plain.reset(); plain.shown(rowsDrawn: false, now: t0 + 1); plain.squeezeEnded(now: t0 + 20)
    check((plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 21)?["closedBlank"] as? Bool) == false, "a showing that opens squeezed restarts its clock when the squeeze ends")
    // kosmos#9955: a list not yet laid out after the keyboard went down is held for squeezeGrace (1.5 s), then checked.
    check(Board.squeezeHeld(listHeight: 0, keyboardUp: false, endedAgo: 1.0), "keyboard down 1 s ago, list not laid out: held")
    check(!Board.squeezeHeld(listHeight: 0, keyboardUp: false, endedAgo: 2.0), "CONTROL: 2 s after, a list with no height is checked as a fault")
    check(!Board.squeezeHeld(listHeight: 400, keyboardUp: false, endedAgo: 0.2), "CONTROL: a list laid out again is not held")
    check(!Board.squeezeHeld(listHeight: 0, keyboardUp: false, endedAgo: nil), "CONTROL: no squeeze ever, no height: a fault")
    check(Board.squeezeHeld(listHeight: 0, keyboardUp: true, endedAgo: nil), "a squeeze is held")
    check(!Board.squeezeHeld(listHeight: 0, keyboardUp: false, endedAgo: Board.squeezeGrace), "CONTROL: at the grace exactly, it is checked")
    check(Board.squeezeGrace < Board.squeezeLookEvery * Double(Board.squeezeLooks), "the grace ends before the last look after the squeeze")
    check(Board.keyboardCover(frameHeight: 309, frameMinY: 121, screenHeight: 430) == 309, "a keyboard on screen covers its height (Josh's landscape 309)")
    check(Board.keyboardCover(frameHeight: 336, frameMinY: 430, screenHeight: 430) == 0 && Board.keyboardCover(frameHeight: 0, frameMinY: 100, screenHeight: 430) == 0,
          "CONTROL: a frame below the screen (hardware keyboard) or with no height covers nothing")
    // kosmos#8221 slice 6: the list is named by the path, never the body, which stays the same three fields.
    let mac = URL(string: "http://127.0.0.1:7777")!
    let body: [String: Any] = ["app": "0.1.0 (53)", "rebuilds": 0, "closedBlank": false]
    let uikitReq = Board.chatOpenRequest(mac: mac, body: body, uikit: true)
    let lazyReq = Board.chatOpenRequest(mac: mac, body: body)
    check(uikitReq?.url?.path == "/api/phone/chat-open-uikit", "kosmos#8221: a UIKit-list showing goes to its own path")
    check(lazyReq?.url?.path == "/api/phone/chat-open", "kosmos#8221 CONTROL: a lazy-list showing goes where it always did")
    let sent = uikitReq?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(sent?.count == 3 && sent?["list"] == nil, "kosmos#8221: the UIKit body is the same three fields, no list word")
    // kosmos#9857: the #9697 switch report is gone with the switch (build 84); its tests went with it.
    plain.shown(rowsDrawn: false, now: t0); plain.rows(empty: false, now: t0 + 1); plain.rebuilt(now: t0 + 20); plain.rows(empty: false, now: t0 + 20.2)
    let rebuiltBack = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 24)
    check((rebuiltBack?["closedBlank"] as? Bool) == false && (rebuiltBack?["rebuilds"] as? Int) == 1, "a rebuild that drew rows is counted, not blank at close")
    plain.shown(rowsDrawn: false, now: t0)
    let never = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 2)
    check((never?["closedBlank"] as? Bool) == false, "closed within 3 s of opening, before it could draw: not a blank")
    plain.shown(rowsDrawn: false, now: t0)
    let neverDrew = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 5)
    check((neverDrew?["closedBlank"] as? Bool) == true && (neverDrew.map { Set($0.keys) }) == ["app", "rebuilds", "closedBlank"], "never drew in 5 s is a blank; the body holds only what the board keeps")
    plain.shown(rowsDrawn: true, now: t0)
    let backDrawn = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 60)
    check((backDrawn?["closedBlank"] as? Bool) == false, "back in front with rows already drawn, none reporting in again: not a blank")
    plain.shown(rowsDrawn: true, now: t0); plain.rows(empty: true, now: t0 + 1)
    let searched = plain.finish(hasRows: true, excused: true, app: "0.1.0 (53)", now: t0 + 30)
    check((searched?["closedBlank"] as? Bool) == false && searched != nil, "excused (a search, unsent messages): a showing, not a blank")
    plain.shown(rowsDrawn: true, now: t0); plain.rows(empty: true, now: t0 + 1)
    let unsearched = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 30)
    check((unsearched?["closedBlank"] as? Bool) == true, "the control: the same rows gone with no excuse is a blank")
    plain.shown(rowsDrawn: false, now: t0); plain.messagesArrived(rowsDrawn: false, now: t0 + 10)
    let slow = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 11)
    check((slow?["closedBlank"] as? Bool) == false, "a slow load: the clock starts when the messages arrive")
    plain.shown(rowsDrawn: false, now: t0); plain.messagesArrived(rowsDrawn: false, now: t0 + 10)
    let slowBlank = plain.finish(hasRows: true, excused: false, app: "0.1.0 (53)", now: t0 + 14)
    check((slowBlank?["closedBlank"] as? Bool) == true, "the control: messages there for 4 s and nothing drawn is a blank")
    let r = Board.chatOpenRequest(mac: URL(string: "https://studio.kosmosplus.com")!, body: neverDrew ?? [:])
    check(r?.httpMethod == "POST" && r?.url?.absoluteString == "https://studio.kosmosplus.com/api/phone/chat-open", "POST /api/phone/chat-open")
}

section("kosmos#7575: the chat's sideways-shift report")
do {
    var r = Board.ChatShiftReport()
    var snaps = 0
    r.add(offset: 8, isNew: true, dragging: false) { snaps += 1; return (402, 410, false, ["message": 3]) }
    r.add(offset: -16, isNew: true, dragging: true) { snaps += 1; return (402, 434, true, ["reactions": 1, "working": 1]) }
    r.add(offset: 4, isNew: true, dragging: false) { snaps += 1; return (300, 300, false, ["day": 1]) }
    check(r.shifts == 3 && r.largest == 16 && r.whileDragging, "every new shift counted; the largest kept by size; any shift while scrolling marked")
    check(r.listWidth == 402 && r.contentWidth == 434 && r.keyboardUp && r.rows == ["reactions": 1, "working": 1],
          "the widths, keyboard and rows are those at the largest shift, not the last")
    check(snaps == 2, "review 1: a smaller shift takes no snapshot (the rows are not walked)")
    r.add(offset: 40, isNew: false, dragging: false) { snaps += 1; return (402, 480, true, ["file": 1]) }
    check(r.shifts == 3 && r.largest == 40 && r.contentWidth == 480 && snaps == 3, "review 1: a shift growing past the largest is its peak, not a new shift")
    var early = Board.ChatShiftReport()
    early.add(offset: 30, isNew: false, dragging: true) { (402, 450, false, ["message": 1]) }
    check(early.shifts == 0 && early.largest == 0 && !early.whileDragging, "review 2: a shift that began before the count does not enter it")
    let body = r.body(app: "1.4 (18)", ios: "27.0", model: "iPhone17,1", countSeconds: 41.5)
    check(Set(body.keys) == ["app", "ios", "model", "shifts", "largest", "whileDragging", "listWidth", "contentWidth", "keyboardUp", "countSeconds", "rows"],
          "the body holds only the fields the board keeps (engine/chatshifts.js)")
    let req = Board.chatShiftRequest(mac: URL(string: "https://studio.kosmosplus.com")!, body: body)
    check(req?.httpMethod == "POST" && req?.url?.absoluteString == "https://studio.kosmosplus.com/api/phone/chat-shift", "POST /api/phone/chat-shift")
    let sent = (req?.httpBody).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check((sent?["shifts"] as? Int) == 3 && (sent?["rows"] as? [String: Int]) == ["file": 1], "the body is sent as JSON")

    let msg = Board.ChatRow(id: "m", atRaw: "A1", at: nil, text: "hi", who: .agent)
    var reacted = Board.ChatRow(id: "r", atRaw: "A2", at: nil, text: "hi", who: .agent); reacted.reactions = [Board.ChatReaction(emoji: "x", count: 1, mine: false)]
    var asked = Board.ChatRow(id: "q", atRaw: "A3", at: nil, text: "pick", who: .agent); asked.wayThrough = .question
    let items = [Board.ChatItem(id: "d", kind: .day("Today")), Board.ChatItem(id: "m", kind: .row(msg, firstOfRun: true, lastOfRun: true)),
                 Board.ChatItem(id: "r", kind: .row(reacted, firstOfRun: true, lastOfRun: true)),
                 Board.ChatItem(id: "q", kind: .row(asked, firstOfRun: true, lastOfRun: true))]
    check(Board.chatRowKinds(items, onScreen: ["d", "m", "r", "q"], working: true) == ["day": 1, "message": 1, "reactions": 1, "choice": 1, "working": 1],
          "each row on screen by its kind, and the working line")
    check(Board.chatRowKinds(items, onScreen: ["m"], working: false) == ["message": 1], "CONTROL: rows off screen are not counted")
    check(Board.ChatShiftReport.kinds.contains("other") && Set(Board.chatRowKinds(items, onScreen: ["d", "m", "r", "q"], working: true).keys).isSubset(of: Set(Board.ChatShiftReport.kinds)),
          "every kind it names is one the board keeps")
    check(!Board.deviceModel().isEmpty, "a device model is read")

    // Review 3: the lock's decision, reading by reading.
    var st = (shifted: false, peak: 0.0, event: Board.ShiftEvent.none)
    func step(_ x: Double, resumed: Bool = false, was: Bool = false) -> Board.ShiftEvent {
        st = Board.sideShiftStep(x: x, shifted: st.shifted, wasShifted: was, resumed: resumed, peak: st.peak); return st.event
    }
    check(step(16) == .new && step(16) == .none && step(30) == .grew && step(0) == .none && step(16) == .new,
          "a shift is new once, grows past its peak, and after going back a shift is new again")
    st = (false, 0, .none); _ = step(16); _ = step(0)
    check(step(16, resumed: true, was: false) == .new, "review 3: a fresh 16 pt shift after the info page is counted (the old one had gone back)")
    st = (false, 16, .none)   // the window move clears shifted; the lock remembered it as wasShifted
    check(step(16, resumed: true, was: true) == .none && st.shifted, "review 2: the same shift still in place after the info page is not counted again")
    st = (false, 16, .none)
    check(step(32, resumed: true, was: true) == .grew && st.peak == 32, "review 4: a shift in place that grew during the move is the same shift, grown")
    st = (false, 16, .none)
    check(step(10, resumed: true, was: true) == .none && st.peak == 16, "review 4: one that shrank is the same shift, not a new one")
    check(Board.sideShiftStep(x: 0.4, shifted: true, wasShifted: false, resumed: false, peak: 16) == (false, 0, .none), "back at rest clears the shift and its peak")

    // kosmos#7645: the keyboard put-back's anchor decisions.
    check(Board.letGoAfterPutBack("m1") && Board.letGoAfterPutBack("top"), "a reader's place (a message, or the top) is let go after a put-back")
    check(!Board.letGoAfterPutBack("end") && !Board.letGoAfterPutBack(nil), "the keep on the newest message stays, and nothing is let go twice")
    check(Board.keepPageByScroll(idAnchor: true, letGo: true, anchor: nil), "after a let-go, a page landing above is kept by scrolling to its row")
    check(!Board.keepPageByScroll(idAnchor: true, letGo: true, anchor: "m2") && !Board.keepPageByScroll(idAnchor: true, letGo: false, anchor: nil),
          "with a row named again, or no let-go, the id anchor keeps the page (no scroll)")
    check(Board.keepPageByScroll(idAnchor: false, letGo: false, anchor: nil), "without the id anchor (iOS 16) the page is always kept by scrolling")
    check([nil, "end", "top", "m1"].map(Board.anchorKind) == ["none", "end", "top", "a message"], "the record names the anchor's kind, never a message's id")
    // kosmos#7645: where the hold puts the offset (will-show offset 10534 in a 14008 pt content, as CI's runner measured).
    func target(_ content: Double, kept: Double = 5000, offset: Double = 10534, height: Double = 15249) -> Double {
        Board.holdTarget(offset: offset, content: content, keptContent: kept, insetTop: 100, insetBottom: 80, contentHeight: height, viewHeight: 346)
    }
    check(target(5000) == 10534, "the row not moved in the content (iOS moved only the offset): back to the will-show offset")
    check(target(6113) == 11647, "rows above measured again, the row 1113 pt lower in the content: the offset follows it, as iOS had")
    check(target(4000) == 9534, "a row that moved up in the content: the offset follows it up")
    check(target(5000, offset: -300) == -100, "never above the top (minus the top inset)")
    check(target(9000, offset: 14800) == 14983, "never past the end (content plus the bottom inset, less the view)")
    check(target(5000, offset: 50, height: 100) == -100, "content (with its bottom inset) shorter than the view: its end is its top")
    // kosmos#7645 round 5: the reader's row is the highest one whose top is in what shows, by its own top on the screen.
    check(Board.readerRow(["a": 80, "b": 140, "c": 30, "d": 300], below: 100, above: 600)! == ("b", 140), "the highest row whose top is below the bar")
    check(Board.readerRow(["a": 100, "b": 99.7, "c": 99], below: 100, above: 600)! == ("b", 99.7), "a row at the bar's edge counts; one a point behind the bar does not")
    check(Board.readerRow(["a": 50, "b": -400], below: 100, above: 600)! == ("a", 50), "no row top below the bar (one long message): the row the reader is inside")
    check(Board.readerRow(["a": 50, "next": 700], below: 100, above: 600)! == ("a", 50), "a row laid out below the screen is never the reader's: the long message is")
    check(Board.readerRow(["a": 50, "edge": 600], below: 100, above: 600)! == ("a", 50) && Board.readerRow(["a": 50, "in": 599.5], below: 100, above: 600)! == ("in", 599.5),
          "a top exactly at the bottom of what shows is below the screen; one just above it counts")
    check(Board.readerRow(["next": 700], below: 100, above: 600) == nil && Board.readerRow([:], below: 100, above: 600) == nil, "only rows below the screen, or none drawn: nothing to hold")
    // kosmos#7645 (CI run 41691914906): a read-back that puts every row below the screen falls back to the rows as they are.
    let band: [String: Double] = ["p204": 114, "p205": 204, "p206": 293]
    let kept = Board.holdRow(band, back: -100, below: 165, above: 427)
    check(kept.row! == ("p206", 193) && kept.back == -100 && !kept.fellBack, "a read-back that leaves a row on the screen is used as before (#7690)")
    let fell = Board.holdRow(band, back: 538, below: 165, above: 427)
    check(fell.row! == ("p205", 204) && fell.back == 0 && fell.fellBack, "a read-back of 538 puts every row below the screen: the rows are read where they are, the jump not undone")
    let none = Board.holdRow(["below": 700], back: 538, below: 165, above: 427)
    check(none.row == nil && none.back == 538 && !none.fellBack, "no row on the screen either way: nothing to hold, the read-back kept for the trace")
    let flat = Board.holdRow(["below": 700], back: 0, below: 165, above: 427)
    check(flat.row == nil && !flat.fellBack, "no read-back and no row: nothing to hold, no fall-back")
    check(Board.readerRow(["m2": 140, "m1": 140], below: 100, above: 600)! == ("m1", 140), "a tie is broken the same way every time")
    // kosmos#7684: a sort saved before this build is forgotten once; a choice made after that is kept.
    do {
        // Fixed suites, emptied first and after, as the loop tests' (no plist left behind per run).
        let d = UserDefaults(suiteName: "kosmos-logic-7684")!
        d.removePersistentDomain(forName: "kosmos-logic-7684")
        d.set("board", forKey: Board.agentSortKey)
        Board.resetOldAgentSort(d)
        check(d.string(forKey: Board.agentSortKey) == nil && Board.agentSort(saved: d.string(forKey: Board.agentSortKey) ?? Board.agentSortDefault.rawValue) == .talked,
              "an old saved \"board\" is forgotten: the list opens on Last talked to")
        d.set("name", forKey: Board.agentSortKey)
        Board.resetOldAgentSort(d)
        check(d.string(forKey: Board.agentSortKey) == "name", "a choice made after the reset is kept (the reset runs once)")
        let fresh = UserDefaults(suiteName: "kosmos-logic-7684b")!
        fresh.removePersistentDomain(forName: "kosmos-logic-7684b")
        Board.resetOldAgentSort(fresh)
        check(fresh.string(forKey: Board.agentSortKey) == nil && fresh.bool(forKey: Board.agentSortResetKey), "a phone with nothing saved is only marked")
        d.removePersistentDomain(forName: "kosmos-logic-7684"); fresh.removePersistentDomain(forName: "kosmos-logic-7684b")
    }
    // kosmos#9471: a first launch after an install signs out; an update, a later launch and an unclear phone do not.
    do {
        let names = ["a", "b", "c", "d", "e", "f"].map { "kosmos-logic-9471" + $0 }
        func suite(_ i: Int) -> UserDefaults { let d = UserDefaults(suiteName: names[i])!; d.removePersistentDomain(forName: names[i]); return d }
        final class Kept { var held: FreshInstall.Held = .present; var deletes = 0; var stuck = false
            var item: (held: () -> FreshInstall.Held, delete: () -> Void) { (held: { self.held }, delete: { self.deletes += 1; if !self.stuck { self.held = .absent } }) } }
        func run(_ d: UserDefaults, _ file: Bool, _ k: [Kept]) -> FreshInstall.Outcome { FreshInstall.check(d, preferencesFile: file, items: k.map(\.item)) }

        let fresh = suite(0), one = Kept(), two = Kept()
        for unclear in 0...1 {
            (unclear == 0 ? one : two).held = .unknown
            check(run(fresh, false, [one, two]) == .locked && one.deletes + two.deletes == 0 && !fresh.bool(forKey: FreshInstall.key),
                  "item \(unclear) the keychain cannot answer for: nothing is deleted, no flag")
            (unclear == 0 ? one : two).held = .present
        }
        check(run(fresh, false, [one, two]) == .cleared && one.held == .absent && two.held == .absent && fresh.bool(forKey: FreshInstall.key),
              "a reinstalled app forgets both items, and is marked")
        one.held = .present; two.held = .present
        check(run(fresh, false, [one, two]) == .existing && one.held == .present && two.held == .present, "the next launch keeps the new sign-in")

        let update = suite(1), held = Kept()
        Board.resetOldAgentSort(update)   // what every build since 10-31 leaves there
        check(run(update, false, [held]) == .existing && held.deletes == 0 && update.bool(forKey: FreshInstall.key), "an update over an installed app stays signed in, and is marked")
        let emptyRead = suite(2)          // UserDefaults read empty, but the preferences file is there
        check(run(emptyRead, true, [held]) == .existing && held.deletes == 0, "preferences that read empty beside their own file are not a fresh install")

        let stuck = suite(3), kept = Kept(); kept.stuck = true
        check(run(stuck, false, [kept]) == .stillThere && kept.deletes == 1 && !stuck.bool(forKey: FreshInstall.key), "a delete that did not take sets no flag")
        let first = suite(4), none = Kept(); none.held = .absent
        check(run(first, false, [none]) == .cleared && first.bool(forKey: FreshInstall.key), "a first install with nothing kept is marked")
        check(FreshInstall.held(status: errSecSuccess) == .present && FreshInstall.held(status: errSecItemNotFound) == .absent, "the keychain's two clear answers")
        for s in [errSecInteractionNotAllowed, errSecNotAvailable, errSecInternalComponent, errSecMissingEntitlement] {
            check(FreshInstall.held(status: s) == .unknown, "keychain answer \(s) is unknown, never absent")
        }
        names.forEach { UserDefaults.standard.removePersistentDomain(forName: $0) }
    }
    // kosmos#11662: a copy restored onto another phone says why it is signed out; a first install, a reinstall, an update
    // on the same phone, a locked phone and a failed keychain write do not.
    do {
        let names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o"].map { "kosmos-logic-11662" + $0 }
        func suite(_ i: Int) -> UserDefaults { let d = UserDefaults(suiteName: names[i])!; d.removePersistentDomain(forName: names[i]); return d }
        final class Mark { var value: String?; var unknown = false; var refuse = false; var unreadable = false; var n = 0
            func held() -> FreshInstall.Held { unknown ? .unknown : (value == nil && !unreadable ? .absent : .present) }
            func load() -> String? { unreadable ? nil : value }
            func save(_ v: String) -> Bool { if refuse { return false }; value = v; return true }
            func next() -> String { n += 1; return "mark-\(n)" } }
        func run(_ d: UserDefaults, _ k: Mark, session: FreshInstall.Held = .absent) -> NewPhone.Outcome {   // the test's own default
            NewPhone.check(d, held: k.held, load: k.load, save: k.save, session: session, newMark: k.next)
        }

        let phone = suite(0), kc = Mark()
        check(run(phone, kc) == .marked && kc.value == "mark-1" && phone.string(forKey: NewPhone.markKey) == "mark-1" && !NewPhone.noteDue(phone),
              "a first launch (a first install, a reinstall, or the first launch of this build) only marks the phone")
        check(run(phone, kc) == .same && kc.value == "mark-1" && !NewPhone.noteDue(phone), "the next launch on the same phone changes nothing")

        // The restore: UserDefaults came across, the keychain did not.
        let moved = suite(1); moved.set("mark-1", forKey: NewPhone.markKey)
        let newKC = Mark(); newKC.n = 1
        check(run(moved, newKC) == .moved && NewPhone.noteDue(moved) && newKC.value == "mark-2" && moved.string(forKey: NewPhone.markKey) == "mark-2",
              "settings with a mark and a keychain without one: a moved copy, re-marked, with the note due")
        check(run(moved, newKC) == .same && NewPhone.noteDue(moved), "the next launch there is the same phone; the note waits for a sign-in")
        // A phone whose keychain kept another copy's mark after the app was deleted reads as moved too.
        let other = suite(2); other.set("mark-1", forKey: NewPhone.markKey)
        let leftover = Mark(); leftover.value = "mark-9"; leftover.n = 2
        check(run(other, leftover) == .moved && NewPhone.noteDue(other) && leftover.value == "mark-3", "a keychain mark that differs from the settings' is a moved copy")

        let locked = suite(3); locked.set("mark-1", forKey: NewPhone.markKey)
        let lk = Mark(); lk.unknown = true
        check(run(locked, lk) == .locked && lk.value == nil && locked.string(forKey: NewPhone.markKey) == "mark-1" && !NewPhone.noteDue(locked),
              "a keychain that cannot answer: nothing written, no note")
        let refused = suite(4); refused.set("mark-1", forKey: NewPhone.markKey)
        let rk = Mark(); rk.refuse = true; rk.n = 7   // its new marks differ from the saved one
        check(run(refused, rk) == .unsaved && refused.string(forKey: NewPhone.markKey) == "mark-1" && !NewPhone.noteDue(refused),
              "a keychain write that fails changes nothing, so the next launch decides again")
        rk.refuse = false
        check(run(refused, rk) == .moved && NewPhone.noteDue(refused), "CONTROL: the same phone once the write succeeds is a moved copy")
        // A reinstall: iOS deleted the settings with the app, but the keychain kept the old mark.
        let reinstall = suite(5), oldKC = Mark(); oldKC.value = "old"; oldKC.n = 3
        check(run(reinstall, oldKC) == .marked && oldKC.value == "old" && reinstall.string(forKey: NewPhone.markKey) == "old" && !NewPhone.noteDue(reinstall) && oldKC.n == 3,
              "a reinstall (no settings, an old keychain mark) keeps the keychain's mark, with no note")
        check(run(reinstall, oldKC) == .same, "CONTROL: the next launch there is the same phone")
        // A moved copy that is still signed in (a leftover sign-in on a phone that had Kosmos): no note, an old one cleared.
        let held = suite(6); held.set("mark-1", forKey: NewPhone.markKey); held.set(true, forKey: NewPhone.noteKey)
        let heldKC = Mark(); heldKC.value = "mark-8"; heldKC.n = 4
        check(run(held, heldKC, session: .present) == .moved && !NewPhone.noteDue(held) && heldKC.value == "mark-5",
              "a moved copy with a sign-in held at launch is re-marked, and sets or keeps no note")
        let heldCtl = suite(7); heldCtl.set("mark-1", forKey: NewPhone.markKey)
        let heldCtlKC = Mark(); heldCtlKC.value = "mark-8"; heldCtlKC.n = 5
        check(run(heldCtl, heldCtlKC, session: .absent) == .moved && NewPhone.noteDue(heldCtl), "CONTROL: the same copy signed out gets the note")
        // The same phone, signed in, with a note left from before: the note goes.
        let sameHeld = suite(9); sameHeld.set("mark-1", forKey: NewPhone.markKey); sameHeld.set(true, forKey: NewPhone.noteKey)
        let shKC = Mark(); shKC.value = "mark-1"
        check(run(sameHeld, shKC, session: .present) == .same && !NewPhone.noteDue(sameHeld), "the same phone with a sign-in held clears an old note")
        let sameDoubt = suite(10); sameDoubt.set("mark-1", forKey: NewPhone.markKey); sameDoubt.set(true, forKey: NewPhone.noteKey)
        check(run(sameDoubt, shKC, session: .unknown) == .locked && NewPhone.noteDue(sameDoubt), "a sign-in read that is unclear decides nothing and keeps an old note")
        let sameOut = suite(11); sameOut.set("mark-1", forKey: NewPhone.markKey); sameOut.set(true, forKey: NewPhone.noteKey)
        check(run(sameOut, shKC) == .same && NewPhone.noteDue(sameOut), "CONTROL: the same phone signed out keeps its note")
        let movedDoubt = suite(12); movedDoubt.set("mark-1", forKey: NewPhone.markKey)
        let mdKC = Mark(); mdKC.n = 6
        check(run(movedDoubt, mdKC, session: .unknown) == .locked && !NewPhone.noteDue(movedDoubt) && mdKC.value == nil && movedDoubt.string(forKey: NewPhone.markKey) == "mark-1",
              "a moved copy with an unclear sign-in read writes nothing, so the next launch decides")
        check(run(movedDoubt, mdKC) == .moved && NewPhone.noteDue(movedDoubt), "CONTROL: the next launch, sign-in read clear, finds the move and sets the note")
        // The sign-in screen: the note shows while due; a session issued there answers it, dropped or not.
        let screen = suite(13); screen.set(true, forKey: NewPhone.noteKey)
        check(NewPhone.shows(issued: nil, screen), "a note due, signed out: it shows")
        NewPhone.sessionIssued(screen)
        check(!NewPhone.shows(issued: "s", screen) && !NewPhone.shows(issued: nil, screen), "after a session is issued, the note is gone, dropped or not")
        let none = suite(14)
        check(!NewPhone.shows(issued: nil, none), "CONTROL: no note due, nothing shows")
        // A keychain that says it holds a mark but cannot read it decides nothing.
        let unread = suite(8); unread.set("mark-1", forKey: NewPhone.markKey)
        let ur = Mark(); ur.unreadable = true
        check(run(unread, ur) == .unreadable && unread.string(forKey: NewPhone.markKey) == "mark-1" && !NewPhone.noteDue(unread),
              "a mark held but unreadable: nothing written, no note")
        // A sign-in answers the note.
        FreshInstall.signedIn(moved)
        check(!NewPhone.noteDue(moved) && moved.bool(forKey: FreshInstall.key), "a sign-in clears the note")
        check(!NewPhone.words.isEmpty && !NewPhone.words.contains("\u{2014}") && NewPhone.words.contains("Sign in again"), "the note's words")
        names.forEach { UserDefaults.standard.removePersistentDomain(forName: $0) }
    }
    // kosmos#7420: where an empty chat's scroll sits against its content.
    check(Board.scrollPlace(offset: 400, content: 2000, view: 700, insetTop: 0, insetBottom: 80) == ("within", 0, 1380), "a scroll inside the content is within; its end counts the bottom inset")
    check(Board.scrollPlace(offset: 1380, content: 2000, view: 700, insetTop: 0, insetBottom: 80).place == "within", "at the end exactly is within")
    check(Board.scrollPlace(offset: 3000, content: 2000, view: 700, insetTop: 0, insetBottom: 80).place == "past the end", "a scroll beyond the content's end is past the end (the empty list's suspect)")
    check(Board.scrollPlace(offset: -150, content: 2000, view: 700, insetTop: 100, insetBottom: 0).place == "before the top", "above the top inset is before the top")
    check(Board.scrollPlace(offset: 0, content: 300, view: 700, insetTop: 0, insetBottom: 0) == ("within", 0, 0), "content shorter than the view: its end is its top")
    check(Board.scrollPlace(offset: 1380.8, content: 2000, view: 700, insetTop: 0, insetBottom: 80).place == "within", "under a point over is not outside (rounding)")
    check(Board.scrollPlace(offset: -101, content: 2000, view: 700, insetTop: 100, insetBottom: 0).place == "within" && Board.scrollPlace(offset: -101.5, content: 2000, view: 700, insetTop: 100, insetBottom: 0).place == "before the top", "the same point of tolerance at the top")
    do {
        // kosmos#7678 review 2: the panel stays above the keyboard wherever the message is.
        let top = { (t: Double?, b: Double?, h: Double) in Board.actionsPanelTop(bubbleTop: t, bubbleBottom: b, areaTop: 100, areaBottom: 500, height: h, gap: 8) }
        check(top(400, 450, 200) == 192, "panel: above the bubble where it fits")
        check(top(120, 170, 200) == 178, "panel: below where only that fits")
        check(top(280, 330, 300) == 108, "panel: neither fits, the upper side is roomier, kept inside the area")
        check(top(180, 230, 300) == 192, "panel: neither fits, the lower side is roomier, kept inside the area")
        check(top(nil, nil, 200) == 292, "panel: no bubble, the bottom of the area")
        check(Board.actionsPanelHeight(wanted: 258, areaHeight: 200, gap: 8) == 184, "panel: never taller than the room there is")
        check(Board.actionsPanelHeight(wanted: 196, areaHeight: 400, gap: 8) == 196, "panel: its own height where it fits")
        let shown = Board.actionsPanelHeight(wanted: 300, areaHeight: 120, gap: 8)
        let tight = Board.actionsPanelTop(bubbleTop: 150, bubbleBottom: 190, areaTop: 100, areaBottom: 220, height: shown, gap: 8)
        check(tight >= 108 && tight + shown <= 212, "panel: in the tightest area it is inside both ends")
    }
    do {
        // kosmos#7654: shaped on CI's run (a reader at Post 176, a stale reading of Post 102 still inside the band); offset is the scroll's plus its top inset.
        let rows: [String: (top: Double, content: Double)] = ["p102": (top: 120, content: 8500), "p176": (top: 185, content: 13800), "p177": (top: 274, content: 13889)]
        let here = Board.readingsHere(rows, offset: 13735, bandTop: 120, slack: Board.readingSlack)
        check(Board.readingsHere(["p179": (top: 125, content: 14270)], offset: 13735, bandTop: 120, slack: Board.readingSlack).isEmpty, "keyboard hold: a stale reading six rows away is not on the screen either")
        check(here["p102"] == nil, "keyboard hold: a stale reading 5000 pt from the list is not a row on the screen")
        check(here["p176"] == 185 && here["p177"] == 274, "keyboard hold: CONTROL: the rows really there stay")
        check(Board.readerRow(rows.mapValues(\.top), below: 120, above: 382)?.id == "p102", "keyboard hold: CONTROL: without the filter the stale row is chosen, the failure on CI")
        check(Board.readerRow(here, below: 120, above: 382)?.id == "p176", "keyboard hold: with it, the reader's row is chosen")
        check(Board.readingsHere(["a": (top: 200, content: 1110)], offset: 1000, bandTop: 120, slack: Board.readingSlack)["a"] == 200, "keyboard hold: 30 pt off still agrees")
        check(Board.readingsHere(["a": (top: 200, content: 1111)], offset: 1000, bandTop: 120, slack: Board.readingSlack).isEmpty, "keyboard hold: 31 pt off does not")
    }
    // kosmos#7690: shaped on CI's red: the list moved 13589 to 14079 20 ms before will-show.
    check(Board.jumpBack(from: 13589, to: 14079, now: 14079, age: 0.02, within: 0.25, settle: 20) == 490, "keyboard hold: a jump just before will-show is read from before it")
    check(Board.jumpBack(from: 13589, to: 14079, now: 14083, age: 0.02, within: 0.25, settle: 20) == 494, "keyboard hold: a settle after the jump counts from where the list was")
    check(Board.jumpBack(from: 14079, to: 13589, now: 13589, age: 0.02, within: 0.25, settle: 20) == -490, "keyboard hold: either way")
    check(Board.jumpBack(from: 13589, to: 14079, now: 14079, age: 0.3, within: 0.25, settle: 20) == 0, "keyboard hold: CONTROL: an older jump is where the reader is")
    check(Board.jumpBack(from: 13589, to: 14079, now: 14300, age: 0.02, within: 0.25, settle: 20) == 0, "keyboard hold: CONTROL: the list has moved on since, the jump does not apply")
    check(Board.jumpBack(from: 13589, to: 14079, now: 14079, age: -1, within: 0.25, settle: 20) == 0, "keyboard hold: a clock set back does not count as just now")
    do {
        let rows = ["p174": -231.0, "p175": -142.0, "p179": 165.0, "p180": 254.0]
        check(Board.readerRow(rows, below: 165, above: 427)?.id == "p179", "keyboard hold: CONTROL: read after the jump, the moved row is chosen, the red on CI")
        check(Board.readerRow(rows.mapValues { $0 + 490 }, below: 165, above: 427)?.id == "p174", "keyboard hold: read from before the jump, the reader's row is")
    }
    check(Board.holdReadingFar(moved: 1281, showing: 262), "keyboard hold: moved past the view's height, the reading is not trusted")
    check(Board.holdReadingFar(moved: -1281, showing: 262), "keyboard hold: either way")
    check(!Board.holdReadingFar(moved: 200, showing: 262), "keyboard hold: CONTROL: within a screenful, the reading stands")
    check(Board.emptyRecovery(later: false, place: "within", scrolling: false) == .rebuild && Board.emptyRecovery(later: false, place: nil, scrolling: false) == .newest,
          "kosmos#7420 (TestFlight 37): the first empty list within the content is rebuilt whatever the anchor; unread goes to the newest")
    check(Board.emptyRecovery(later: false, place: "within", scrolling: false, canRebuild: false) == .newest,
          "CONTROL: with the Debug no-rebuild switch the first one goes to the newest as before")
    check(Board.emptyRecovery(later: true, place: "within", scrolling: false, atNewest: true, canRebuild: false) == .none,
          "and a later look at the newest does not rebuild with the switch either")
    check(Board.emptyRecovery(later: false, place: "past the end", scrolling: false) == .backInsideThenNewest && Board.emptyRecovery(later: false, place: "before the top", scrolling: false) == .backInsideThenNewest,
          "the first one puts a scroll outside its content back first")
    check(Board.emptyRecovery(later: false, place: "past the end", scrolling: true) == .newest, "never moves the scroll under a finger")
    // kosmos#7688 (1): the check after a rebuild reads no earlier than a second rebuild is allowed.
    check(Board.rebuildTimingHolds, "a rebuilt list's first check comes after the rebuild spacing, so a list still empty can be rebuilt again")
    check(Board.rebuildGrace + Board.rebuildCheckBump + (Board.diagCheckWaits.min() ?? 0) - Board.rebuildSpacing < 1,
          "and not so long after that a list still empty waits a noticeable extra second")
    check(Board.emptyRecovery(later: true, place: "past the end", scrolling: false) == .backInsideThenNewest, "a later empty list past the content's end is put right")
    check(Board.emptyRecovery(later: true, place: "within", scrolling: false) == .none && Board.emptyRecovery(later: true, place: "before the top", scrolling: false) == .none && Board.emptyRecovery(later: true, place: nil, scrolling: false) == .none,
          "a later one within, before the top (maybe a bounce) or unread pulls nobody to the newest")
    check(Board.emptyRecovery(later: true, place: "past the end", scrolling: true) == .none, "and never while the person scrolls")
    check(Board.emptyRecovery(later: true, place: Board.scrollPlace(offset: 3000, content: 2000, view: 700, insetTop: 0, insetBottom: 80).place, scrolling: false) == .backInsideThenNewest,
          "the place word scrollPlace gives for past the end is the one emptyRecovery acts on")
    check(Board.emptyRecovery(later: false, place: Board.scrollPlace(offset: -150, content: 2000, view: 700, insetTop: 100, insetBottom: 0).place, scrolling: false) == .backInsideThenNewest
          && Board.emptyRecovery(later: false, place: "before the top", scrolling: true) == .newest,
          "and the word for before the top too; under a finger the first one only goes to the newest")
    check(Board.emptyRecovery(later: false, place: nil, scrolling: true) == .newest, "the first one with no scroll view while someone scrolls still goes to the newest, as before")
    // kosmos#7609: where a reader's row is placed again, and how far a settle may move the list.
    check(Board.bandFraction(150, bandTop: 100, bandBottom: 300) == 0.25, "a row a quarter of the way down the band")
    check(Board.bandFraction(100, bandTop: 100, bandBottom: 300) == 0 && Board.bandFraction(300, bandTop: 100, bandBottom: 300) == 1, "the band's top is 0, its bottom 1")
    check(Board.bandFraction(40, bandTop: 100, bandBottom: 300) == 0 && Board.bandFraction(700, bandTop: 100, bandBottom: 300) == 1, "a row above or below the band is held to its edge")
    check(Board.bandFraction(150, bandTop: 300, bandBottom: 300) == 0 && Board.bandFraction(150, bandTop: 300, bandBottom: 100) == 0, "an empty band is 0, never a division by nothing")
    func settle(_ offset: Double, _ moved: Double) -> Double {
        Board.settleOffset(offset: offset, moved: moved, insetTop: 100, insetBottom: 80, contentHeight: 15249, viewHeight: 346)
    }
    check(settle(10534, 1241) == 11775 && settle(10534, -23) == 10511, "inside the content the offset moves by exactly what the row is off")
    check(settle(14900, 1241) == 14983, "never past the end (content plus the bottom inset, less the view): the 1,241 pt case at the end")
    check(settle(-50, -400) == -100, "never above the top (minus the top inset)")
    check(Board.settleOffset(offset: 0, moved: 500, insetTop: 0, insetBottom: 0, contentHeight: 100, viewHeight: 346) == 0, "content shorter than the view: its end is its top")
    // kosmos#7420 (build 24): empty within the content with the reader at the newest is rebuilt, first or later; never under
    // a finger, never for a reader higher up, never outside the content (those keep the arms above).
    check(Board.emptyRecovery(later: false, place: "within", scrolling: false, atNewest: true) == .rebuild
          && Board.emptyRecovery(later: true, place: "within", scrolling: false, atNewest: true) == .rebuild, "within at the newest: rebuilt")
    check(Board.emptyRecovery(later: false, place: "within", scrolling: true, atNewest: true) == .newest
          && Board.emptyRecovery(later: true, place: "within", scrolling: true, atNewest: true) == .none, "not under a finger")
    check(Board.emptyRecovery(later: false, place: "within", scrolling: false, atNewest: false) == .rebuild
          && Board.emptyRecovery(later: true, place: "within", scrolling: false, atNewest: false) == .none,
          "TestFlight 37: the reported blank is rebuilt for a reader higher up too; a later automatic look leaves them")
    check(Board.emptyRecovery(later: true, place: "past the end", scrolling: false, atNewest: true) == .backInsideThenNewest
          && Board.emptyRecovery(later: false, place: nil, scrolling: false, atNewest: true) == .newest, "outside the content or unread: as before")

    // kosmos#7420 build 43: where drawn rows sit against the screen, as numbers, so a capture tells a blink from a blank.
    check(Board.rowsAgainstScreen([22900, 22400, 22650], showing: (top: 22919, bottom: 23337)) == "row tops 22400 to 22900, screen shows 22919 to 23337", "the span of the rows and of the screen")
    check(Board.rowsAgainstScreen([], showing: (top: 1, bottom: 2)) == "no row read its place", "no readings say so, never a made-up span")
    check(Board.rowsAgainstScreen([5], showing: nil) == "row tops 5 to 5, screen unread", "no scroll view says so")
    check(Board.rowsAgainstScreen([100, 200], showing: (top: 250, bottom: 500), ends: [150, 300]).hasSuffix(", 1 reach the screen"), "a tall last row whose top is above the screen still reaches it")
    check(Board.rowsAgainstScreen([100, 200], showing: (top: 250, bottom: 500), ends: [150, 240]).hasSuffix(", 0 reach the screen"), "CONTROL: every row above the screen")
    // kosmos#7420 (12-01): a blank capture says the newest rows' last measured heights, so a tall reply the list never drew shows.
    check(Board.newestHeights(["a", "b", "c"], heights: ["a": 88.4, "c": 2310]) == "newest rows, height as last recorded (oldest first): 88 pt, no height recorded, 2310 pt", "each newest row: its height, or that none was recorded")
    check(Board.newestHeights(["a"], heights: ["a": 140]) != Board.newestHeights(["a"], heights: [:]), "CONTROL: a drawn row and an undrawn one read differently")
    check(Board.newestHeights([], heights: ["a": 1]) == "newest rows: none", "an empty chat claims no rows")
    check(Board.newestHeights(["a"], heights: ["a": 140], kept: false) == "newest rows: heights not recorded (keyboard hold off)", "nothing recording is never reported as a row with no height")
    check(Board.newestHeights(["a"], heights: ["a": .infinity]) == "newest rows, height as last recorded (oldest first): no height recorded", "a height that is not a number is not claimed")
    // kosmos#9002: the column line says where a short list's room went.
    check(Board.columnLine(column: 600.4, window: (1046, 700), safe: (24, 20.6), twoPanes: true, above: 40, list: 23, strip: 537)
          == "column 600 in window 1046x700 (safe area 24/21), two panes true: above the list 40, list 23, box strip 537, left over 0",
          "each part, rounded, and what the three parts leave")
    check(Board.columnLine(column: 600, window: (1046, 700), safe: (24, 20), twoPanes: false, above: 40, list: 480, strip: 80)
          != Board.columnLine(column: 600, window: (1046, 700), safe: (24, 20), twoPanes: false, above: 40, list: 23, strip: 80), "CONTROL: a squeezed list and a full one read differently")
    check(Board.columnLine(column: .nan, window: (.infinity, 1), safe: (0, 0), twoPanes: false, above: 0, list: 0, strip: 0).hasPrefix("column ? in window ?x1"), "a number that is not finite is not claimed")
    check(Board.columnLine(column: .nan, window: (1, 1), safe: (0, 0), twoPanes: false, above: 0, list: 0, strip: 0).hasSuffix("left over ?"), "nor is what it leaves")
    check(Board.columnLine(column: 600.4, window: (1, 1), safe: (0, 0), twoPanes: false, above: 40.4, list: 23.4, strip: 437.4).hasSuffix("above the list 40, list 23, box strip 437, left over 100"),
          "what is left is the printed parts' difference, so the line adds up as read")
    check(Board.columnLine(column: 1e300, window: (1, 1), safe: (0, 0), twoPanes: false, above: 0, list: 0, strip: 0).hasPrefix("column 1000000000000000 in window 1x1 (safe area 0/0), two panes false: above the list 0, list 0, box strip 0, left over 1000000000000000"),
          "a huge number is clamped, never a crash")
    let dayAndRows = [Board.ChatItem(id: "d1", kind: .day("Today")), Board.ChatItem(id: "m1", kind: .row(Board.ChatRow(id: "m1", atRaw: "A1", at: nil, text: "hi", who: .agent), firstOfRun: true, lastOfRun: true)),
                      Board.ChatItem(id: "d2", kind: .day("Now")), Board.ChatItem(id: "m2", kind: .row(Board.ChatRow(id: "m2", atRaw: "A1", at: nil, text: "hi", who: .agent), firstOfRun: true, lastOfRun: true))]
    check(Board.newestRowIds(dayAndRows) == ["m1", "m2"], "the newest rows are message rows: a day line takes no place")
    check(Board.newestRowIds(dayAndRows, count: 1) == ["m2"], "CONTROL: the count bounds it, newest kept")
    check(Board.rowsAgainstScreen([100], showing: (top: 0, bottom: 500), ends: []) == "row tops 100 to 100, screen shows 0 to 500", "CONTROL: no ends read, the line as before")
    check(!Board.rowsAgainstScreen([100, 200], showing: (top: 0, bottom: 500), ends: [150]).contains("reach"), "ends that do not match the rows say nothing")
    check(Board.rowsAgainstScreen([5, .nan, .infinity], showing: (top: .nan, bottom: 1)) == "row tops 5 to 5, screen unread", "a broken number never traps a report about a broken scroll")
    check(Board.rowsAgainstScreen([.nan], showing: (top: 1, bottom: 2)) == "no row read its place", "control: nothing finite")
    check(Board.rowsAgainstScreen([1e300, -1e300], showing: (top: .greatestFiniteMagnitude, bottom: 1)) == "row tops -1000000000000000 to 1000000000000000, screen shows 1000000000000000 to 1", "a huge finite value is clamped, never a crash in the report")

    // kosmos#7957: a room left blank by the keyboard hold is rebuilt; nothing else is.
    check(Board.roomBlankRebuilds(visible: true, searching: false, scrolling: false, drawn: 0, posts: 220, rebuilds: 0), "blank with posts: rebuilt")
    check(!Board.roomBlankRebuilds(visible: true, searching: false, scrolling: false, drawn: 1, posts: 220, rebuilds: 0), "a post drawn: a reader is never moved")
    check(!Board.roomBlankRebuilds(visible: true, searching: false, scrolling: false, drawn: 0, posts: 0, rebuilds: 0), "an empty room is not blank")
    check(!Board.roomBlankRebuilds(visible: false, searching: false, scrolling: false, drawn: 0, posts: 220, rebuilds: 0), "another screen on top")
    check(!Board.roomBlankRebuilds(visible: true, searching: true, scrolling: false, drawn: 0, posts: 220, rebuilds: 0), "a search with no match")
    check(!Board.roomBlankRebuilds(visible: true, searching: false, scrolling: true, drawn: 0, posts: 220, rebuilds: 0), "under a finger")
    check(Board.roomBlankRebuilds(visible: true, searching: false, scrolling: false, drawn: 0, posts: 220, rebuilds: 1), "a second try")
    check(!Board.roomBlankRebuilds(visible: true, searching: false, scrolling: false, drawn: 0, posts: 220, rebuilds: 2), "never a third, so it cannot loop")
    // kosmos#9644 review 1: the look after a room's posts first arrive comes after the opening retries (2.3 s, RoomView.endRetries,
    // which this suite does not compile) and before the ring gives up.
    check(Board.roomArrivalLook > 2.3 && Board.roomArrivalLook < Board.blankRingGivesUp, "the arrival look waits out the opening and comes before the give-up")
    // kosmos#9644: after the person's own post the room keeps to the newest until they scroll, for a bounded time.
    check(Board.ownSendPullsToEnd(sinceSend: 3, scrolledSince: false, visible: true, searching: false, archive: false), "just posted, not scrolled: kept to the newest")
    check(!Board.ownSendPullsToEnd(sinceSend: nil, scrolledSince: false, visible: true, searching: false, archive: false), "no post of theirs")
    check(!Board.ownSendPullsToEnd(sinceSend: Board.ownSendWindow, scrolledSince: false, visible: true, searching: false, archive: false) && !Board.ownSendPullsToEnd(sinceSend: 600, scrolledSince: false, visible: true, searching: false, archive: false), "at 20 s and beyond it is over")
    check(!Board.ownSendPullsToEnd(sinceSend: -1, scrolledSince: false, visible: true, searching: false, archive: false), "a clock set back is not a fresh send")
    check(!Board.ownSendPullsToEnd(sinceSend: 3, scrolledSince: true, visible: true, searching: false, archive: false), "they scrolled since: their place is theirs")
    check(!Board.ownSendPullsToEnd(sinceSend: 3, scrolledSince: false, visible: false, searching: false, archive: false), "another screen on top")
    check(!Board.ownSendPullsToEnd(sinceSend: 3, scrolledSince: false, visible: true, searching: true, archive: false), "in a search")
    check(!Board.ownSendPullsToEnd(sinceSend: 3, scrolledSince: false, visible: true, searching: false, archive: true), "in the archive")

    // kosmos#7596: the + panel's rules.
    check(AttachChoice.allCases.map(\.title) == ["Camera", "All photos", "Files"], "the tray offers Camera, All photos and Files, in that order")
    check(Board.cameraState(available: true, auth: .authorized) == .ready && Board.cameraState(available: true, auth: .notDetermined) == .notAsked,
          "a camera allowed is ready; one not yet asked about asks first")
    check(Board.cameraState(available: true, auth: .denied) == .notAllowed && Board.cameraState(available: true, auth: .restricted) == .blocked,
          "a camera turned off for Kosmos (Settings can undo it) is kept apart from one restricted on the device (it cannot)")
    check(Board.cameraState(available: false, auth: .authorized) == .unavailable, "CONTROL: no camera on the device wins over any permission")
    check(!Board.attachRowOff(.camera, atLimit: false, camera: .ready) && !Board.attachRowOff(.camera, atLimit: false, camera: .notAllowed),
          "Camera stays on when ready, and when not allowed (it opens Settings)")
    check(Board.attachRowOff(.camera, atLimit: false, camera: .unavailable) && !Board.attachRowOff(.photos, atLimit: false, camera: .unavailable),
          "no camera dims only Camera")
    check(Board.attachRowOff(.camera, atLimit: false, camera: .blocked) && Board.cameraNote(.blocked) != Board.cameraNote(.notAllowed),
          "a restricted camera is dimmed (Settings cannot undo it) and says something other than the Settings line")
    check(AttachChoice.allCases.allSatisfy { Board.attachRowOff($0, atLimit: true, camera: .ready) }, "at the file limit every row is off")
    check(Board.cameraDeniedLine.contains("Settings") && !Board.cameraDeniedLine.contains("\u{2014}"), "a Don't Allow says where the camera is turned back on")
    check(([Board.cameraDeniedLine] + [CameraState.notAllowed, .blocked, .unavailable].compactMap { Board.cameraNote($0) } + AttachChoice.allCases.map(\.title))
            .allSatisfy { !$0.contains("\u{2014}") }, "none of the panel's words has an em dash")
    check(Board.cameraNote(.ready) == nil && Board.cameraNote(.notAsked) == nil && Board.cameraNote(.notAllowed) != nil
          && Board.cameraNote(.blocked) != nil && Board.cameraNote(.unavailable) != nil,
          "Camera says why only when it will not open the camera")

    // kosmos#7420 (Josh 11-05 12:57, a 6.6 s blank through three looks): when a chat that has drawn nothing is blank.
    check(Board.endNeverShown(endSeen: false, messagesFor: 2.1), "no end 2 s after the messages: blank, whichever check reads it")
    check(!Board.endNeverShown(endSeen: false, messagesFor: 1.9), "CONTROL: still within a normal open")
    check(!Board.endNeverShown(endSeen: false, messagesFor: nil), "CONTROL: no messages yet is not a blank")
    check(!Board.endNeverShown(endSeen: true, messagesFor: 9), "CONTROL: an end that showed has its own rules")
    check(Board.settledBlankActs(endVisible: true, endSeen: false, everDrew: false, messagesFor: 3.2), "the 12:57 capture: end flag still at its start, nothing ever drawn, 3 s on: the look acts")
    check(Board.settledBlankActs(endVisible: true, endSeen: false, everDrew: true, messagesFor: 3.2), "the same with a first row drawn and lost: the flag still means nothing")
    check(!Board.settledBlankActs(endVisible: true, endSeen: false, everDrew: false, messagesFor: 1.9), "CONTROL: the same within a normal open: it waits")
    check(!Board.settledBlankActs(endVisible: true, endSeen: true, everDrew: true, messagesFor: 9), "CONTROL: the end really showing (a pending bubble can fill the list): it waits")
    check(!Board.settledBlankActs(endVisible: false, endSeen: false, everDrew: false, messagesFor: 1.0), "CONTROL: a list that never drew, rebuilt, within its 2 s: it waits")
    check(Board.settledBlankActs(endVisible: false, endSeen: false, everDrew: false, messagesFor: 3.0), "the same list 3 s on: it acts")
    check(Board.settledBlankActs(endVisible: false, endSeen: false, everDrew: true, messagesFor: 1.0), "a list that drew, rebuilt: it acts at once, as before; the grace and the spacing hold it")
    check(Board.settledBlankActs(endVisible: false, endSeen: true, everDrew: true, messagesFor: 9), "a list that drew, with its end gone and nothing on screen: it acts, as before")
    // kosmos#8045: every answer to iOS's photo prompt still has a way to add a photo.
    check(Board.trayShowsGrid(.all) && Board.trayShowsGrid(.limited) && !Board.trayShowsGrid(.off) && !Board.trayShowsGrid(.blocked) && !Board.trayShowsGrid(.notAsked),
          "only an answer that lets Kosmos read photos draws the grid")
    check(Board.trayLine(.notAsked, loaded: false, count: 0) == nil && Board.trayLine(.all, loaded: true, count: 5) == nil, "nothing to say while asking, or with the photos showing")
    check(Board.trayLine(.all, loaded: false, count: 0) == nil && Board.trayLine(.all, loaded: true, count: 0) != nil, "No photos only once the read has answered")
    check(Board.trayLine(.off, loaded: true, count: 0)?.settings == true && Board.trayLine(.limited, loaded: true, count: 3)?.settings == true,
          "access off, or limited, says where to change it")
    check(Board.trayLine(.blocked, loaded: true, count: 0)?.settings == false, "CONTROL: a device that blocks it has no Settings switch to send anyone to")
    check(Board.trayLine(.limited, loaded: true, count: 0)?.words != Board.trayLine(.limited, loaded: true, count: 3)?.words, "limited with nothing chosen says so")
    // Which tile's tap owns what.
    do {
        var t = TrayTaps()
        check(t.tap("a", generation: 0, waiting: []) == .add(number: 1) && t.isChecked("a", generation: 0, waiting: []), "a tap adds, and its tile shows it at once")
        check(t.ended("a", number: 1, file: "f1") == nil && t.isChecked("a", generation: 0, waiting: ["f1"]), "its file lands: still checked")
        check(!t.isChecked("a", generation: 0, waiting: []), "CONTROL: the chip's own x took the file off: the check goes")
        check(t.tap("a", generation: 0, waiting: ["f1"]) == .remove(file: "f1"), "a second tap takes the file back")
        var w = TrayTaps()
        _ = w.tap("a", generation: 0, waiting: [])
        check(w.tap("a", generation: 0, waiting: []) == .letGo && !w.isChecked("a", generation: 0, waiting: []), "a second tap on its way lets go at once")
        check(w.ended("a", number: 1, file: "f1") == "f1", "and the file comes off when it lands")
        var x = TrayTaps()
        _ = x.tap("a", generation: 0, waiting: [])
        check(!x.isChecked("a", generation: 1, waiting: []), "the composer's x lets go of a tile still adding")
        check(x.tap("a", generation: 1, waiting: []) == .add(number: 2), "and a tap after it adds again")
        check(x.ended("a", number: 1, file: nil) == nil && x.isChecked("a", generation: 1, waiting: []), "the stopped add ending does not take the tile from the later tap")
        check(x.ended("a", number: 2, file: "f2") == nil && x.picked["a"] == "f2", "the later tap owns the tile")
    }

    // What goes up: measured on real bytes, with a location in them.
    func trayImage(_ type: UTType, _ extra: [CFString: Any]) -> Data {
        let ctx = CGContext(data: nil, width: 8, height: 8, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil) else { return Data() }   // no encoder here: the CONTROL says so
        CGImageDestinationAddImage(dest, ctx.makeImage()!, extra as CFDictionary)
        _ = CGImageDestinationFinalize(dest)
        return out as Data
    }
    func trayProps(_ d: Data?) -> [CFString: Any] {
        guard let d, let s = CGImageSourceCreateWithData(d as CFData, nil) else { return [:] }
        return CGImageSourceCopyPropertiesAtIndex(s, 0, nil) as? [CFString: Any] ?? [:]
    }
    func trayKind(_ d: Data?) -> String? {
        guard let d, let s = CGImageSourceCreateWithData(d as CFData, nil) else { return nil }
        return CGImageSourceGetType(s) as String?
    }
    let trayGPS: [CFString: Any] = [kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSLatitude: 33.0, kCGImagePropertyGPSLatitudeRef: "N"], kCGImagePropertyOrientation: 6,
                                    kCGImagePropertyExifDictionary: [kCGImagePropertyExifLensModel: "a lens"], kCGImagePropertyTIFFDictionary: [kCGImagePropertyTIFFMake: "a maker"]]
    let trayJPEG = trayImage(.jpeg, trayGPS), trayPNG = trayImage(.png, trayGPS), trayHEIC = trayImage(.heic, trayGPS)
    func trayTIFFMake(_ d: Data?) -> Any? { (trayProps(d)[kCGImagePropertyTIFFDictionary] as? [CFString: Any])?[kCGImagePropertyTIFFMake] }
    func trayLens(_ d: Data?) -> Any? { (trayProps(d)[kCGImagePropertyExifDictionary] as? [CFString: Any])?[kCGImagePropertyExifLensModel] }
    check(trayTIFFMake(trayJPEG) != nil && trayLens(trayJPEG) != nil, "CONTROL: the test JPEG does carry a maker and a lens")
    check(trayTIFFMake(Board.trayEncoded(trayJPEG)) == nil && trayLens(Board.trayEncoded(trayJPEG)) == nil, "a tray photo's other metadata stays behind too")
    check(trayProps(trayHEIC)[kCGImagePropertyGPSDictionary] != nil, "CONTROL: the test HEIC, an iPhone's usual format, does carry a location")
    check(trayKind(Board.trayEncoded(trayHEIC)) == UTType.jpeg.identifier && trayProps(Board.trayEncoded(trayHEIC))[kCGImagePropertyGPSDictionary] == nil, "a HEIC goes up as a JPEG, with its location left behind")
    check(trayProps(trayJPEG)[kCGImagePropertyGPSDictionary] != nil && trayProps(trayPNG)[kCGImagePropertyGPSDictionary] != nil, "CONTROL: the test photos do carry a location")
    check(trayProps(Board.trayEncoded(trayJPEG))[kCGImagePropertyGPSDictionary] == nil && trayKind(Board.trayEncoded(trayJPEG)) == UTType.jpeg.identifier, "a tray JPEG goes up as a JPEG with its location left behind")
    check(trayProps(Board.trayEncoded(trayPNG))[kCGImagePropertyGPSDictionary] == nil && trayKind(Board.trayEncoded(trayPNG)) == UTType.png.identifier, "a tray PNG stays a PNG, with its location left behind")
    check((trayProps(Board.trayEncoded(trayJPEG))[kCGImagePropertyOrientation] as? Int) == 6, "a tray photo keeps its turn, or it would arrive sideways")
    let trayGIF = trayImage(.gif, [:])
    check(Board.trayEncoded(trayGIF) == trayGIF, "a GIF is kept whole")
    check(Board.trayEncoded(Data("not a picture".utf8)) == nil, "bytes that are no picture say so, and the add's line reports it")
    check(Board.trayPhotoLabel(nil) == "Photo" && Board.trayPhotoLabel(Date(timeIntervalSince1970: 0), zone: TimeZone(identifier: "UTC")!).contains("1970"), "a tile says when it was taken")
    check(([Board.trayPhotosRow(.off), Board.trayPhotosRow(.all)] + [TrayAccess.limited, .off, .blocked].compactMap { Board.trayLine($0, loaded: true, count: 0)?.words }).allSatisfy { !$0.contains("\u{2014}") }, "none of the tray's words has an em dash")
    check(Board.trayPhotosRow(.all) == "All photos" && Board.trayPhotosRow(.limited) == "All photos" && Board.trayPhotosRow(.off) == "Choose photos" && Board.trayPhotosRow(.blocked) == "Choose photos",
          "the row names what it opens: a grid above it, or none")

    // kosmos#8053: when the ring can show.
    func blankFor(rows: Int = 5, drawn: Int = 0, end: Bool = false, sending: Bool = false, visible: Bool = true, searching: Bool = false) -> Bool {
        Board.listBlank(rows: rows, drawn: drawn, endShowing: end, sending: sending, visible: visible, searching: searching)
    }
    check(blankFor(), "messages and none drawn: blank")
    check(blankFor(end: true), "the end flag alone does not hide a real blank: it can read as showing with nothing drawn")
    check(!blankFor(rows: 0), "CONTROL: no messages is not a blank")
    check(!blankFor(drawn: 1), "CONTROL: a message drawn is not a blank")
    check(!blankFor(end: true, sending: true), "CONTROL: a pending bubble can fill a list whose end is showing, and is not counted as a row")
    check(!blankFor(visible: false) && !blankFor(searching: true), "CONTROL: not under another screen, and not over a search with no results")
    // kosmos#9955: Josh's 12-04 capture, landscape with the keyboard up: "list 814x0, keyboard 309".
    check(Board.squeezedByKeyboard(listHeight: 0, keyboardUp: true), "the keyboard leaving the list no height (landscape): not a blank")
    check(Board.squeezedByKeyboard(listHeight: 0.5, keyboardUp: true), "under a point is no height")
    check(!Board.squeezedByKeyboard(listHeight: 0, keyboardUp: false), "CONTROL: a list with no height and no keyboard is still checked (a collapse is a fault)")
    check(!Board.squeezedByKeyboard(listHeight: 1, keyboardUp: true) && !Board.squeezedByKeyboard(listHeight: 270, keyboardUp: false), "CONTROL: a list with any height is checked as before (270: his list with the keyboard down)")
    check(Board.squeezeEnded(before: true, after: false), "the squeeze ending (list grows, or the keyboard goes down first): look again")
    check(!Board.squeezeEnded(before: false, after: false) && !Board.squeezeEnded(before: true, after: true) && !Board.squeezeEnded(before: false, after: true),
          "CONTROL: no look for a squeeze that has not ended, or one starting")
    check(Board.blankRing(blankFor: 0.75) == .none, "the slowest normal open in the 11-05 captures, 0.76 s, rounded to a tick: no ring")
    check(Board.blankRing(blankFor: 1) == .ring && Board.blankRing(blankFor: 9.75) == .ring, "the ring, from a second")
    check(Board.blankRing(blankFor: 10) == .failed, "it does not spin for ever")

    // Review 3: the box over a chat's life.
    var sends: [Int] = []
    var box: Board.ShiftBox? = Board.ShiftBox()
    let t0 = Date(timeIntervalSince1970: 1000)
    box!.add(offset: 16, isNew: true, dragging: false) { (402, 434, false, [:]) }   // before the chat appears
    box!.attach { r, _ in sends.append(r.shifts) }                                  // onAppear: the count is kept
    box!.add(offset: 16, isNew: true, dragging: false) { (402, 434, false, [:]) }
    box!.flush(now: t0)                                                             // background
    check(sends == [2], "review 3: a shift before onAppear is in the first report")
    box!.flush(now: t0)                                                             // close with nothing new
    check(sends == [2], "nothing more is sent for a count with no shift")
    box!.add(offset: 16, isNew: true, dragging: false) { (402, 434, false, [:]) }   // under the info page, then torn down
    box = nil
    check(sends == [2, 1], "review 2: a box thrown away sends what it counted")
    let other = Board.ShiftBox(); var otherSends = 0
    other.attach { _, _ in otherSends += 1 }
    other.add(offset: 16, isNew: true, dragging: false) { (402, 434, false, [:]) }
    other.reset()                                                                  // another computer
    other.flush()
    check(otherSends == 0, "review 1: a count dropped on a computer switch is never sent")
}

// kosmos#7864: the link preview the Mac attaches to a row, read by the board's pjPreviewCard rules.
do {
    let rowJSON = #"{"messages":[{"at":"T1","text":"see joshualeestone.com","from":"dana","preview":{"url":"https://joshualeestone.com/","title":"Josh Stone","description":"Founder","site":"joshualeestone.com","image":"/api/unfurl/image?url=https%3A%2F%2Fjoshualeestone.com%2Fog.png"}},{"at":"T2","text":"plain","from":"dana"}]}"#
    let rows = Board.parseThread(Data(rowJSON.utf8))?.rows ?? []
    check(rows.count == 2, "CONTROL: both rows read")
    let p = rows.first?.preview
    check(p?.url.absoluteString == "https://joshualeestone.com/" && p?.title == "Josh Stone" && p?.description == "Founder"
          && p?.site == "joshualeestone.com" && p?.image == "/api/unfurl/image?url=https%3A%2F%2Fjoshualeestone.com%2Fog.png",
          "a row's preview is read whole")
    check(rows.last?.preview == nil, "CONTROL: a row with no preview has none")
    func lp(_ json: String) -> Board.LinkPreview? { Board.parseLinkPreview(try? JSONSerialization.jsonObject(with: Data(json.utf8))) }
    check(lp(#"{"url":"javascript:alert(1)","title":"x"}"#) == nil, "an address that is not http(s) is no preview")
    check(lp(#"{"url":"ftp://x.example.com/","title":"x"}"#) == nil, "nor ftp")
    check(lp(#"{"url":"https://x.example.com/"}"#) == nil, "no title, words or picture: no card (the board's rule)")
    check(lp(#"{"url":"https://x.example.com/","description":"words"}"#)?.title == "https://x.example.com/", "no title: the address stands in")
    check(lp(#"{"url":"https://x.example.com/a","title":"T"}"#)?.site == "x.example.com", "no site: the host stands in")
    check(lp(#"{"url":"https://x.example.com:8443/a","title":"T"}"#)?.site == "x.example.com:8443", "with its port, as the board's")
    for (img, why) in [("https://evil.example.net/p.png", "a picture from anywhere but the Mac's unfurl route is dropped"),
                       ("/api/agent/x/files/download", "another Mac route is not a preview picture"),
                       ("/api/unfurl/image?url=a/../../b", "a path with .. is dropped")] {
        let got = lp(#"{"url":"https://x.example.com/","title":"T","image":""# + img + #""}"#)
        check(got?.title == "T" && got?.image == nil, why + ", and the card stays")
    }
    check(lp(#"{"url":"https://x.example.com/","title":"   "}"#) == nil, "a blank title is no title")
    check(Board.linkPreviewSpoken(lp(#"{"url":"https://x.example.com/","title":"T"}"#)!) == "Link: T, x.example.com", "VoiceOver hears the title and the site")
    check(Board.linkPreviewSpoken(lp(#"{"url":"https://x.example.com/","title":"x.example.com","site":"x.example.com"}"#)!) == "Link: x.example.com", "and once when they are the same")
    check(Board.linkPreviewSpoken(lp(#"{"url":"https://evil.example.net/","title":"Sign in","site":"apple.com"}"#)!) == "Link: Sign in, evil.example.net", "VoiceOver hears the address's host, not a site name the page made up")
    check(Board.linkPreviewSiteLine(lp(#"{"url":"https://evil.example.net/","title":"Sign in","site":"apple.com"}"#)!) == "apple.com \u{00B7} evil.example.net", "the card shows the real host beside a site name that differs")
    check(Board.linkPreviewSiteLine(lp(#"{"url":"https://www.northfield.example.com/","title":"N","site":"northfield.example.com"}"#)!) == "northfield.example.com", "CONTROL: the same site (www. aside) is said once")
    check(Board.linkPreviewSpoken(lp(#"{"url":"https://x.example.com:8443/","title":"T"}"#)!) == "Link: T, x.example.com:8443", "VoiceOver keeps the port")
    check(Board.linkPreviewSpoken(lp(#"{"url":"https://x.example.com/","title":"T","description":"Words here"}"#)!) == "Link: T, x.example.com. Words here", "VoiceOver hears the page's words too")
    let longWords = String(repeating: "a", count: 200)
    check(Board.linkPreviewSpoken(lp(#"{"url":"https://x.example.com/","title":"T","description":""# + longWords + #""}"#)!) == "Link: T, x.example.com. " + String(repeating: "a", count: 160) + "\u{2026}", "shortened as the card's lines are")
}

section("kosmos#7944: a picture waiting on the composer keeps a small copy of itself")
do {
    check(Board.isPreviewableImage(type: "image/jpeg", name: "x.bin"), "a JPEG by its type")
    check(Board.isPreviewableImage(type: "image/heic", name: "IMG_1.HEIC"), "a HEIC (the iPhone camera's own)")
    check(Board.isPreviewableImage(type: "", name: "Photo.PNG"), "no type: by the name's ending, any case")
    check(Board.isPreviewableImage(type: "application/octet-stream", name: "scan.jpeg"), "the generic type: by the name's ending")
    check(!Board.isPreviewableImage(type: "application/pdf", name: "Catalogue pages 1-8.pdf"), "CONTROL: a PDF is not a picture")
    check(!Board.isPreviewableImage(type: "application/pdf", name: "trick.png"), "a stated non-picture type wins over the name")
    check(!Board.isPreviewableImage(type: "image/svg+xml", name: "logo.svg"), "an SVG (a page, not a picture) gets no copy")

    // A real picture through ImageIO: 3000 by 2000, so the copy must come down to 1600 on its long side.
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-7944-\(UUID().uuidString)")
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: dir) }
    func write(_ w: Int, _ h: Int, orientation: Int? = nil) -> URL {
        let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(CGColor(red: 0.6, green: 0.45, blue: 0.1, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        let url = dir.appendingPathComponent("p\(w)x\(h)-\(orientation ?? 1).jpg")
        let dest = CGImageDestinationCreateWithURL(url as CFURL, "public.jpeg" as CFString, 1, nil)!
        CGImageDestinationAddImage(dest, ctx.makeImage()!, orientation.map { [kCGImagePropertyOrientation: $0] as CFDictionary })
        _ = CGImageDestinationFinalize(dest)
        return url
    }
    func size(_ d: Data?) -> (Int, Int)? {
        guard let d, let src = CGImageSourceCreateWithData(d as CFData, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] else { return nil }
        return (props[kCGImagePropertyPixelWidth] as? Int ?? 0, props[kCGImagePropertyPixelHeight] as? Int ?? 0)
    }
    let big = Board.attachPreview(of: write(3000, 2000))
    check(size(big).map { $0 == (1600, 1067) || $0 == (1600, 1066) } == true, "a large picture comes down to 1600 on its long side, shape kept (\(String(describing: size(big))))")
    check((big?.count ?? Int.max) < 600_000, "and stays small (\(big?.count ?? -1) bytes)")
    let small = Board.attachPreview(of: write(400, 300))
    check(size(small).map { $0 == (400, 300) } == true, "a small picture is not blown up (\(String(describing: size(small))))")
    // EXIF 6: the camera held sideways. The copy is turned upright, so a 3000x2000 file reads as tall.
    let turned = Board.attachPreview(of: write(3000, 2000, orientation: 6))
    check(size(turned).map { $0.0 < $0.1 } == true, "a sideways camera photo is turned upright (\(String(describing: size(turned))))")
    let notPicture = dir.appendingPathComponent("notes.jpg")
    try? Data("not a picture".utf8).write(to: notPicture)
    check(Board.attachPreview(of: notPicture) == nil, "a file that only claims to be a picture gets no copy (a plain chip)")
}

print("")
// kosmos#7348: sends on their way are grouped as the rows they will become; one with no row coming stays out.
do {
    var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "UTC")!
    let now = ISO8601DateFormatter().date(from: "2026-11-05T12:00:00Z")!
    func real(_ id: String, _ at: String) -> Board.ChatRow {
        Board.ChatRow(id: id, atRaw: at, at: ISO8601DateFormatter().date(from: at), text: id, who: .person)
    }
    func send(_ id: String, _ state: Board.PendingSend.State = .sending) -> Board.PendingSend {
        Board.PendingSend(id: id, text: id, at: now, state: state)
    }
    func isRun(_ items: [Board.ChatItem], _ id: String, first: Bool, last: Bool) -> Bool {
        items.contains { if case .row(let r, let f, let l) = $0.kind { return r.id == id && f == first && l == last } else { return false } }
    }
    let today = real("a", "2026-11-05T11:00:00Z")
    let yesterday = real("y", "2026-11-04T11:00:00Z")
    let joined = Board.chatItems([today], pending: [send("p")], now: now, calendar: cal)
    check(joined.items.count == 2 && joined.items.allSatisfy { !$0.id.contains("pending|") }, "only the real rows and their day line are in the list")
    check(isRun(joined.items, "a", first: true, last: false), "the message before a send the same day is no longer last, as it will not be once read")
    check(joined.places["p"] == Board.PendingPlace(day: nil, first: false, last: true), "a send the same day joins the run and is its last")
    let newDay = Board.chatItems([yesterday], pending: [send("p")], now: now, calendar: cal)
    check(newDay.places["p"] == Board.PendingPlace(day: "Today", first: true, last: true), "a send on a new day has the day line and starts a run")
    check(isRun(newDay.items, "y", first: true, last: true), "yesterday's message keeps its time line")
    let two = Board.chatItems([yesterday], pending: [send("p"), send("q", .kept(at: "2026-11-05T12:00:00Z"))], now: now, calendar: cal)
    check(two.places["p"] == Board.PendingPlace(day: "Today", first: true, last: false), "the first of two sends has the day line and is not the last")
    check(two.places["q"] == Board.PendingPlace(day: nil, first: false, last: true), "the second of two sends joins it, with no second day line")
    for (state, why) in [(Board.PendingSend.State.taken, "taken"), (.keptUndelivered(at: "2026-11-05T12:00:00Z", note: "Held"), "kept, not delivered")] {
        let coming = Board.chatItems([today], pending: [send("p", state)], now: now, calendar: cal)
        check(coming.places["p"] == Board.PendingPlace(day: nil, first: false, last: true), "a send that is \(why) joins the run and is its last")
        check(isRun(coming.items, "a", first: true, last: false), "the message before a send that is \(why) is no longer last")
    }
    var withFile = send("f")
    withFile.files = [Board.Attached(id: "x", name: "x.pdf")]
    let filed = Board.chatItems([today], pending: [withFile, send("p")], now: now, calendar: cal)
    check(filed.places["f"] == Board.PendingPlace(day: nil, first: true, last: true), "a send with files stands alone, as its row will")
    check(isRun(filed.items, "a", first: true, last: true), "the message before a send with files keeps its time line")
    check(filed.places["p"] == Board.PendingPlace(day: nil, first: true, last: true), "a send after a send with files starts its own run")
    for (state, why) in [(Board.PendingSend.State.failed(reason: nil), "failed"), (.unconfirmed, "unconfirmed")] {
        let gone = Board.chatItems([today], pending: [send("p", state)], now: now, calendar: cal)
        check(gone.places["p"] == nil, "a send that is \(why) has no row coming, so no place")
        check(isRun(gone.items, "a", first: true, last: true), "the message before a send that is \(why) keeps its time line")
    }
    let afterFailed = Board.chatItems([today], pending: [send("p"), send("f", .failed(reason: nil)), send("q")], now: now, calendar: cal)
    check(afterFailed.places["p"] == Board.PendingPlace(day: nil, first: false, last: true), "a send before a failed one is still grouped")
    check(afterFailed.places["f"] == nil && afterFailed.places["q"] == nil, "a send drawn after a failed one stays out too, as it is not next to the rows")
    let failedFirst = Board.chatItems([today], pending: [send("f", .failed(reason: nil)), send("q")], now: now, calendar: cal)
    check(isRun(failedFirst.items, "a", first: true, last: true), "the message before a failed send keeps its time line when another follows it")
    let empty = Board.chatItems([today], pending: [], now: now, calendar: cal)
    check(empty.items == Board.chatItems([today], now: now, calendar: cal) && empty.places.isEmpty, "with nothing pending, the list is the plain one")
}

// kosmos#8052: Kosmos+'s refusals on every sign-in step read as sentences.
do {
    // 11-05, a real sign-in: the code steps showed Kosmos+'s words raw ("that code is not right; 4 tries left").
    check(SignIn.answer(status: 401, json: ["error": "that code is not right; 4 tries left"]) == .refused(message: "That code is not right; 4 tries left.", proofRefused: false),
          "a wrong code reads as a sentence: a capital and a closing stop")
    check(SignIn.answer(status: 401, json: ["error": "that code is not what the app shows right now, or it was already used; wait for the next one; 4 tries left"]) == .refused(message: "That code is not what the app shows right now, or it was already used; wait for the next one; 4 tries left.", proofRefused: false),
          "a wrong authenticator code too")
    check(SignIn.refusal("a code was sent moments ago; you can ask for another in 55 seconds") == "A code was sent moments ago; you can ask for another in 55 seconds.",
          "the send-again wait too (start's refusal)")
    check(SignIn.refusal("That code is not right.") == "That code is not right." && SignIn.refusal(nil) == nil && SignIn.refusal("  ") == nil,
          "CONTROL: a sentence already tidy is left as it is, and no words stay no words")
    check(SignIn.answer(status: 200, json: ["second": "sms", "challenge": "c", "sent_to": "ending 42"] as [String: Any]) == .second(kind: "sms", challenge: "c", sentTo: "ending 42"),
          "CONTROL: where a text went is not a refusal, so it is left as Kosmos+ wrote it")
}

// kosmos#8054: when a list tab (Tasks, Projects) shows the Agents tab's connection screen.
do {
    let mac = Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true)
    let liveOrFirst: [BoardClient.Phase] = [.starting, .live(mac: mac)]
    let others: [BoardClient.Phase] = [.signedOut, .noMac, .waitingForAllow(mac: "Studio", code: nil), .connecting(mac: "Studio"),
                                       .denied(mac: "Studio"), .kosmosPlusDown, .kosmosPlusRefused, .unreachable(mac: "Studio"),
                                       .macRefused(mac: "Studio"), .signInAgain(mac: "Studio"), .signInHere(mac: "Studio"),
                                       .macHeld(mac: "Studio", because: nil)]
    check(liveOrFirst.allSatisfy { $0.liveOrStarting }, "live and the first connect count as live or starting")
    check(others.allSatisfy { !$0.liveOrStarting }, "the 12 other phases listed here do not")
    func shows(_ p: BoardClient.Phase, list: Bool) -> Bool {
        Board.showsConnectionScreen(liveOrStarting: p.liveOrStarting, keepsList: p.keepsList, hasList: list)
    }
    check(others.allSatisfy { shows($0, list: false) },
          "with no list, each of them shows the connection screen, so no tab waits for good (no Mac, signed out, a Mac asleep)")
    let keeping: [BoardClient.Phase] = [.connecting(mac: "Studio"), .unreachable(mac: "Studio")]
    check(keeping.allSatisfy { !shows($0, list: true) }, "a list already shown stays while connecting or unreachable")
    check(others.filter { !$0.keepsList }.count == 10 && others.filter { !$0.keepsList }.allSatisfy { shows($0, list: true) },
          "in the 10 others the list gives way to the connection screen, as Agents' list does (shownList)")
    check(liveOrFirst.allSatisfy { $0.keepsList && !shows($0, list: false) && !shows($0, list: true) },
          "CONTROL: live or on its first connect, the tab's own list or wait")
}

// kosmos#8055: the brief states (in two panes, the only ones an open chat's page is kept through), then the page kept in
// every state but a Deny in one column, the sign-in re-read, and the tries under a held chat.
do {
    let mac = Board.Mac(name: "Studio", address: "studio.kosmosplus.com", usable: true)
    let all: [BoardClient.Phase] = [.starting, .live(mac: mac), .signedOut, .noMac, .waitingForAllow(mac: "Studio", code: "7K3Q"),
                                    .connecting(mac: "Studio"), .denied(mac: "Studio"), .kosmosPlusDown, .kosmosPlusRefused,
                                    .unreachable(mac: "Studio"), .macRefused(mac: "Studio"), .signInAgain(mac: "Studio"),
                                    .signInHere(mac: "Studio"), .macHeld(mac: "Studio", because: nil)]
    check(all.allSatisfy { $0.keepsList == $0.passing }, "the states an open chat is kept through are exactly the list-keeping ones (AgentsView then needs only the empty-list arm)")
    check(all.filter { $0.passing }.count == 4, "four states the client leaves by itself: the list-keeping ones (a new phase defaults to closing)")
    let closing: [BoardClient.Phase] = [.signedOut, .noMac, .waitingForAllow(mac: "Studio", code: "7K3Q"), .denied(mac: "Studio"), .kosmosPlusDown,
                                        .kosmosPlusRefused, .macRefused(mac: "Studio"), .signInAgain(mac: "Studio"),
                                        .signInHere(mac: "Studio"), .macHeld(mac: "Studio", because: nil)]
    check(closing.allSatisfy { !$0.passing }, "Kosmos+ not answering, a refusal, signed out, no computer and a wait for Allow are not states the client leaves by itself")
    // kosmos#8055 (Josh 12-03 4:31 pm): with a chat open the Agents tab draws a list in EVERY phase, so no phase swaps the page
    // under the chat and closes it. Walked over every phase, with the list read and with it empty.
    func page(_ p: BoardClient.Phase, open: Bool, hasAgents: Bool, twoPanes: Bool = false, stale: Bool = false) -> Bool? {
        var live = false
        if case .live = p { live = true }
        return Board.agentsPage(chatOpen: open, hasAgents: hasAgents, keepsList: p.keepsList, passing: p.passing, twoPanes: twoPanes, revoked: p.revoked, live: live, stale: stale)
    }
    let turnedAway = all.filter { $0.revoked }
    check(turnedAway == [.denied(mac: "Studio")] && turnedAway.allSatisfy { !$0.passing && !$0.retriesUnderChat },
          "8055 review 6: Deny is the one state that turns this phone away; a refusal that can pass is not")
    check(all.filter { !$0.revoked }.allSatisfy { page($0, open: true, hasAgents: true) != nil && page($0, open: true, hasAgents: false) != nil },
          "8055: in one column with a chat open, every phase but a turning-away keeps a list under it (none swaps the page and closes the chat)")
    check(turnedAway.allSatisfy { page($0, open: true, hasAgents: true) == nil },
          "8055 review 5 CONTROL: the computer or Kosmos+ turning this phone away still closes an open chat, as before")
    check(closing.filter { !$0.revoked }.allSatisfy { page($0, open: true, hasAgents: true) == true },
          "8055: under an open chat, a phase that needs the person draws the list marked not updating")
    let heldWhy = BoardClient.Phase.macHeld(mac: "Studio", because: "this computer cannot check sign-ins right now")
    check(all.filter { $0.retriesUnderChat }.count == 5 && !BoardClient.Phase.unreachable(mac: "Studio").retriesUnderChat && !BoardClient.Phase.signedOut.retriesUnderChat
          && !heldWhy.retriesUnderChat,
          "8055 review 5: an open chat tries again in the five states waiting can cure, not where the run retries itself, the person must act, or the computer said why")
    check(all.filter { $0.refusal }.count == 2 && all.filter { $0.refusal }.allSatisfy { $0.retriesUnderChat && !$0.revoked },
          "8055 review 7: the two refusals are held and tried again, with their own shorter limit")
    check([0, 1, 2, 3, 4, 50].map { Board.heldRetryWait(done: $0) } == [15, 30, 60, 120, 120, 120], "8055 review 5: the retry under a chat waits 15, 30, 60 then 120 s")
    check(Board.heldRetryLimit(refusal: true) == 5 && Board.heldRetryLimit(refusal: false) == 20, "8055 review 7: the tries stop, sooner for a refusal")
    check((0..<5).allSatisfy { Board.heldStep(done: $0, refusal: true, gaveUp: false) == .tryAgain } && Board.heldStep(done: 5, refusal: true, gaveUp: false) == .giveUp
          && Board.heldStep(done: 5, refusal: true, gaveUp: true) == .rest,
          "8055 review 8: a refusal is tried 5 times, then gives up once (the chat closes), then rests")
    check(Board.heldStep(done: 19, refusal: false, gaveUp: false) == .tryAgain && Board.heldStep(done: 20, refusal: false, gaveUp: false) == .rest
          && Board.heldStep(done: 6, refusal: false, gaveUp: true) == .tryAgain,
          "8055 review 8: another held state is tried 20 times and never gives the chat up, whatever a refusal did before")
    check(Board.heldTryingWords == "Not updating. Trying again.", "8055 review 8: the line while a held chat's own try is in flight")
    check(all.allSatisfy { ($0.heldChatLine(twoPanes: false) == nil) == $0.passing } && all.allSatisfy { !($0.heldChatLine(twoPanes: true) ?? "").contains("Go back") }
          && all.allSatisfy { !($0.heldChatLine(twoPanes: true, trying: false) ?? "").contains("Go back") }
          && all.allSatisfy { ($0.heldChatLine(twoPanes: false) ?? "Not updating.").hasPrefix("Not updating.") }
          && all.filter { $0.retriesUnderChat }.allSatisfy { $0.heldChatLine(twoPanes: false)!.hasSuffix("Kosmos keeps trying.") }
          && all.filter { !$0.retriesUnderChat }.allSatisfy { !($0.heldChatLine(twoPanes: false) ?? "").contains("keeps trying") }
          && all.allSatisfy { !($0.heldChatLine(twoPanes: false, trying: false) ?? "").contains("keeps trying") }
          && all.filter { $0.retriesUnderChat }.allSatisfy { $0.heldChatLine(twoPanes: false, trying: false)!.hasSuffix("Go back to try again.") },
          "8055 review 5: a held chat's line: none in the brief states, never Go back in two panes, keeps trying only while it does")
    check(heldWhy.heldChatLine(twoPanes: false) == "Not updating. This computer cannot check sign-ins right now. Go back to try again.",
          "8055 review 7: a computer that said why it is not taking sign-ins has its reason shown, and no promise to keep trying")
    check(closing.allSatisfy { page($0, open: false, hasAgents: true) == nil && page($0, open: false, hasAgents: false) == nil },
          "8055 CONTROL: with no chat open, the same phases still show the connection screen")
    check(page(.live(mac: mac), open: false, hasAgents: true) == false && page(.starting, open: false, hasAgents: false) == nil,
          "8055 CONTROL: with no chat open, a live list is drawn fresh and a first connect with nothing read shows the wait")
    check(page(.live(mac: mac), open: true, hasAgents: false, stale: true) == true && page(.live(mac: mac), open: true, hasAgents: true, stale: true) == true,
          "8055: a chat open over a live list not read again yet draws it marked not updating")
    // Review 1: two panes (an unfolded Duo). The list has its own pane, so the connection screen may show beside the chat.
    check(closing.allSatisfy { page($0, open: true, hasAgents: true, twoPanes: true) == nil },
          "8055: in two panes a phase that needs the person shows its connection screen beside the open chat")
    check(all.filter { $0.passing }.allSatisfy { page($0, open: true, hasAgents: false, twoPanes: true) != nil },
          "8055: in two panes the list is still kept under an open chat through the brief phases, as before")
    check(Board.keepsPageUnderOpen(open: true, passing: false, twoPanes: false, revoked: false) && !Board.keepsPageUnderOpen(open: true, passing: false, twoPanes: true, revoked: false)
          && !Board.keepsPageUnderOpen(open: false, passing: true, twoPanes: false, revoked: false) && !Board.keepsPageUnderOpen(open: true, passing: false, twoPanes: false, revoked: true),
          "Agents, Today and Tasks keep their page while a chat or task is open (one column: always; two panes: brief phases), never with nothing open")
    check(Board.listNotFreshWords(keepsList: true) == "Checking for updates." && Board.listNotFreshWords(keepsList: false) == "Not updating.",
          "8055: a list held in a phase that needs the person does not say it is checking")
    // Review 1: signed out. The sign-in screen replaces the whole app, so it waits while "no session read" may pass.
    func so(_ noSession: Bool, _ read: Bool, deliberate: Bool = false, front: Bool = true, rereads: Int = 0, restarts: Int = 0) -> Board.SignedOutStep {
        Board.signedOutStep(noSession: noSession, sessionRead: read, deliberate: deliberate, inFront: front, rereadsDone: rereads, restartsDone: restarts)
    }
    check(so(false, true) == .raise && so(true, false, deliberate: true) == .raise && so(false, true, front: false) == .raise,
          "8055 CONTROL: a session Kosmos+ refused, or a sign-out the person made, raises the sign-in screen at once")
    check(so(true, false) == .readAgain(after: 1) && so(true, false, rereads: 1) == .readAgain(after: 2),
          "8055: no session read in front: read again after 1 s, then 2 s, before the sign-in screen replaces the tabs")
    check(so(true, false, rereads: 2) == .raise, "8055: still no session after the re-reads: the sign-in screen comes up (about 3 s late, not never)")
    check(so(true, true, rereads: 1) == .startAgain && so(true, true, restarts: 1) == .startAgain,
          "8055: the session readable again: the board starts again and the sign-in screen never came up")
    check(so(true, true, restarts: 2) == .raise, "8055: a session read here that the board's own run keeps missing is not restarted without end")
    check(so(true, false, front: false) == .wait && so(true, false, front: false, rereads: 2) == .wait && so(true, true, front: false) == .wait,
          "8055: away from the front nothing is decided, a readable session included: it waits for the return")
    check(all.allSatisfy { !$0.word.isEmpty && !$0.word.contains("Studio") && !$0.word.contains("7K3Q") && !$0.word.contains("\u{2014}") },
          "each phase has words for the device log, with no computer's name, no Allow code and no em dash")
}

// kosmos#8055: the line that says why an open chat closed, and when one is written.
do {
    check(Board.chatClosedLine(name: "Dana", why: "under 1 s after the app came back", at: "2:14 PM")
          == "At 2:14 PM, your chat with Dana closed: under 1 s after the app came back.", "the line names the time, the agent and the cause")
    // kosmos#9833: "Show diagnostic messages" is off unless set, and is its own key (an account change clears others).
    // Review 3: the views read the stored value themselves (@AppStorage), so no helper is pinned here; that the note
    // follows the switch is DiagnosticSwitchUITests, through the path a real close takes.
    do {
        check(Board.showDiagnosticsDefault == false, "9833: diagnostic notes are off when the person never set the switch (the one default both views start from)")
        check(![Board.openChatKey, Board.openChatKeptKey, Board.rememberedMacKey, Board.agentSortKey].contains(Board.showDiagnosticsKey),
              "9833: the switch has its own key, none of the ones an account or computer change removes")
        check(Board.diagnosticsSwitchWord == "Show diagnostic messages" && Board.diagnosticWord == "Diagnostic", "9833: Josh's words for the switch, and the note's word")
    }
    check(Board.chatClosedLine(name: "Dana", why: "x", at: "2:20 PM", noticedLater: true) == "Found at 2:20 PM: your chat with Dana had closed: x.",
          "a close found later says when it was found, not when it happened")
    check(Board.chatClosedCause(.forgotten(why: "the sign-in page ended the sign-in (by you, or by itself)", byPerson: false)) == "the sign-in page ended the sign-in (by you, or by itself)", "an account change is named")
    check(Board.chatClosedCause(.forgotten(why: "", byPerson: false)) == "the app did not record why", "with no cause recorded it says so")
    check(Board.chatClosedCause(.forgotten(why: "you picked another computer", byPerson: true)) == nil, "a computer the person picked writes no line")
    check(Board.chatClosedCause(.popped(secondsSinceReturn: 1.2)) == "1 s after the app came back"
          && Board.chatClosedCause(.popped(secondsSinceReturn: 2.9)) == "2 s after the app came back"
          && Board.chatClosedCause(.popped(secondsSinceReturn: 0.4)) == "under 1 s after the app came back",
          "the screen's own close right after a return is named, its seconds never shown as 3")
    check(Board.chatClosedCause(.popped(secondsSinceReturn: 40)) == nil && Board.chatClosedCause(.popped(secondsSinceReturn: nil)) == nil
          && Board.chatClosedCause(.popped(secondsSinceReturn: -1)) == nil, "a close long after a return, with no return seen, or a clock gone back: no line")
    check(Board.chatClosedCause(.popped(secondsSinceReturn: Board.chatClosedSoonAfterReturn)) == nil, "the window is under 3 s, not at it")
    check(Board.chatClosedCause(.lostWithTab(forgottenSince: true, why: "the Kosmos+ session on this iPhone changed", byPerson: false)) == "the Kosmos+ session on this iPhone changed",
          "a tab drawn again after the chats were forgotten names the forgetting, not the redraw")
    check(Board.chatClosedCause(.lostWithTab(forgottenSince: true, why: "you picked another computer", byPerson: true)) == nil,
          "a computer picked from another tab writes no line either")
    check(Board.chatClosedCause(.lostWithTab(forgottenSince: false, why: "old reason", byPerson: false)) == Board.chatClosedRebuilt
          && Board.chatClosedCause(.lostWithTab(forgottenSince: true, why: "", byPerson: false)) == Board.chatClosedRebuilt, "otherwise, the tab drawn again")
    check(Board.chatClosedCause(.relaunched) == nil, "a relaunch writes no line (Josh 11-07: it read as an error); the chat is reopened instead")
    // kosmos#8055 (Angel's read, 12-04): a press on back and the screen's own close no longer read the same.
    check(Board.chatClosedSeen(touchSecondsBefore: 0.3, watching: true) == "a touch began under 1 s before it, so it may be a press on back",
          "a touch just before the close is named")
    check(Board.chatClosedSeen(touchSecondsBefore: 2.5, watching: true) == "a touch began 2 s before it, so it may be a press on back"
          && Board.chatClosedSeen(touchSecondsBefore: 3, watching: true).hasPrefix("a touch began 3 s"), "a touch up to 3 s before counts")
    check(Board.chatClosedSeen(touchSecondsBefore: 3.1, watching: true) == "the last touch began 3 s before it, so probably not a press on back"
          && Board.chatClosedSeen(touchSecondsBefore: 400, watching: true) == "the last touch began 400 s before it, so probably not a press on back"
          && Board.chatClosedSeen(touchSecondsBefore: nil, watching: true) == "no touch was seen before it"
          && Board.chatClosedSeen(touchSecondsBefore: -1, watching: true) == "no touch was seen before it", "an older touch gives its number; none this run, or a clock step back, says none was seen")
    check(Board.chatClosedSeen(touchSecondsBefore: nil, watching: true, assistive: true) == "no touch was seen before it; VoiceOver or Switch Control is on, and a press made with them may not be seen as a touch"
          && Board.chatClosedSeen(touchSecondsBefore: 0.3, watching: true, assistive: true).hasSuffix("may not be seen as a touch"), "train 1 review 1: with assistive input on, the line says a press may not show")
    check(Board.chatClosedSeen(touchSecondsBefore: nil, watching: false) == "touches were not being watched"
          && Board.chatClosedSeen(touchSecondsBefore: 0.3, watching: false) == "touches were not being watched", "train 1 review 2: with no watcher on a window, the line does not claim no touch")
    check(Board.reopenedGoneWhy(keptHost: nil, hostNow: "a", session: "s", sessions: ["s"]) == "the computer's address was not known when it reopened",
          "train 1 review 3: an address never recorded is not called a different one")
    check(Board.reopenedGoneWhy(keptHost: "a", hostNow: "a", session: "s", sessions: ["s", "t"]) == "the app did not record why", "train 1 review 2: the fall-through says the app did not record why")
    check(Board.chatClosedCause(.gaveUp(tries: 5)) == "the app closed it after trying 5 times; the last answer was a refusal",
          "train 1 review 1: the app's own close after the tries ran out writes a line")
    check(!(Board.chatClosedCause(.popped(secondsSinceReturn: 0.4)) ?? "x").contains("press on back"), "train 1 review 1: the cause gives no verdict on a press on back; the touch words do")
    check(Board.reopenedGoneWhy(keptHost: "a", hostNow: nil, session: "s", sessions: ["s"]) == "the first list came in with no computer address"
          && Board.reopenedGoneWhy(keptHost: "a", hostNow: "b", session: "s", sessions: ["s"]) == "the first list came from a different computer address"
          && Board.reopenedGoneWhy(keptHost: "a", hostNow: "a", session: "s", sessions: []) == "the first list came in empty"
          && Board.reopenedGoneWhy(keptHost: "a", hostNow: "a", session: "s", sessions: ["t"]) == "its agent was not on the first list",
          "a reopened chat's close names which of the four conditions it was")
    check(Board.chatClosedCause(.reopenGone(why: "the first list came in empty")) == "the app reopened it after starting again, then closed it: the first list came in empty",
          "a reopened chat's close writes a line (it wrote none before)")
    check(!Board.chatClosedSeen(touchSecondsBefore: 0.2, watching: true).contains("\u{2014}") && !Board.reopenedGoneWhy(keptHost: nil, hostNow: nil, session: "", sessions: []).contains("\u{2014}"),
          "no em dash in the new words")
    // kosmos#8055: the chat kept across a cold start reopens on the same computer and account only, and not long after.
    let keptAt = Date(timeIntervalSince1970: 1_000_000)
    let keptAda = Board.keptChat(host: "mac1.example", session: "ada", name: "Ada", at: keptAt, owner: "own1")
    check(keptAda == Board.keptHostKey("mac1.example") + "\nada\nAda\n1000000\nown1", "kept as computer (hashed), agent, name, time, account")
    check(keptAda?.contains("mac1.example") == false && Board.keptHostKey("mac1.example") != Board.keptHostKey("mac2.example"),
          "the computer's address itself is not kept, and two computers keep different keys")
    let re = { (kept: String?, host: String?, owner: String?, secs: Double) in Board.chatReopen(kept: kept, hostNow: host, ownerNow: owner, now: keptAt.addingTimeInterval(secs)) }
    check(re(keptAda, "mac1.example", "own1", 60) == .reopen(session: "ada", name: "Ada"), "the same computer and account, a minute later, reopens it")
    check(re(keptAda, "mac2.example", "own1", 0) == .not("this launch opened on another computer"), "another computer does not, and says why")
    check(re(keptAda, "mac1.example", "own2", 0) == .not("another account is signed in"), "another account does not")
    check(re(keptAda, nil, "own1", 0) == .not("no computer was reached yet") && re(keptAda, "", "own1", 0) == .not("no computer was reached yet")
          && re(keptAda, "mac1.example", nil, 0) == .not("no computer was reached yet"), "no computer or account yet: nothing reopens")
    check(re(keptAda, "mac1.example", "own1", Board.chatReopenWithin) == .reopen(session: "ada", name: "Ada")
          && re(keptAda, "mac1.example", "own1", Board.chatReopenWithin + 1) == .not("it was opened more than 12 hours ago"), "reopens up to 12 hours after, not after that")
    check(re(keptAda, "mac1.example", "own1", -1) == .not("its time is in the future"), "a kept time in the future: nothing")
    check(re(nil, "mac1.example", "own1", 0) == nil && re("", "mac1.example", "own1", 0) == nil, "nothing kept: nothing to say")
    check(re("Eli", "mac1.example", "own1", 0) == .not("the kept record could not be read")
          && re(Board.keptHostKey("mac1.example") + "\n\nEli\n1000000\nown1", "mac1.example", "own1", 0) == .not("the kept record could not be read")
          && re(Board.keptHostKey("mac1.example") + "\nada\nAda\n1000000", "mac1.example", "own1", 0) == .not("the kept record could not be read"),
          "a bare name, no agent, or no account: not reopened (malformed records fail closed)")
    check(Board.keptOpenedAt(keptAda, session: "ada", host: "mac1.example", owner: "own1") == keptAt, "the same chat keeps its first time")
    check(Board.keptOpenedAt(keptAda, session: "bo", host: "mac1.example", owner: "own1") == nil && Board.keptOpenedAt(keptAda, session: "ada", host: "mac2.example", owner: "own1") == nil
          && Board.keptOpenedAt(keptAda, session: "ada", host: "mac1.example", owner: "own2") == nil && Board.keptOpenedAt(nil, session: "ada", host: "mac1.example", owner: "own1") == nil,
          "another agent, computer or account, or nothing kept: a new time")
    check(Board.keptChat(host: "", session: "ada", name: "Ada", at: keptAt, owner: "own1") == nil
          && Board.keptChat(host: "mac1.example", session: "", name: "Ada", at: keptAt, owner: "own1") == nil
          && Board.keptChat(host: "mac1.example", session: "ada", name: "Ada", at: keptAt, owner: "") == nil
          && Board.keptChat(host: "mac1.example", session: "a\nb", name: "Ada", at: keptAt, owner: "own1") == nil,
          "no computer, agent or account, or a line break in one: not kept")
    check(re(Board.keptChat(host: "mac1.example", session: "ada", name: "A\nda", at: keptAt, owner: "own1"), "mac1.example", "own1", 0) == .reopen(session: "ada", name: "A da"),
          "a line break in the name is kept as a space, so the record still reads")
    // kosmos#8055 review 4: the launch decisions themselves, not only the record.
    let lc = { (first: Bool, onAgents: Bool, open: Bool, onWay: Bool, kept: String?, keptName: String?, host: String?) in
        Board.launchChat(firstLook: first, startsOnAgents: onAgents, chatOpen: open, chatOnItsWay: onWay, kept: kept, keptName: keptName,
                         hostNow: host, ownerNow: "own1", now: keptAt.addingTimeInterval(60)) }
    check(lc(true, true, false, false, keptAda, "Ada", "mac1.example").action == .reopen(session: "ada", name: "Ada")
          && lc(true, true, false, false, keptAda, "Ada", "mac1.example").log == "the app started again with a chat open on this computer: reopened",
          "a launch on Agents with a kept chat on this computer reopens it, and logs it")
    check(lc(false, true, false, false, keptAda, "Ada", "mac1.example") == (.nothing, nil), "not this client's first look (a tab drawn again): nothing")
    check(lc(true, false, false, false, keptAda, "Ada", "mac1.example") == (.nothing, nil), "an app that opens on another tab: a later first visit never reopens")
    check(lc(true, true, true, false, keptAda, "Ada", "mac1.example") == (.nothing, nil), "a chat already open (a notification's, opened first): nothing")
    check(lc(true, true, false, true, keptAda, "Ada", "mac1.example").action == .dropKept
          && lc(true, true, false, true, keptAda, "Ada", "mac1.example").log == "a notification's chat is opening, so the kept chat was not reopened",
          "a notification's chat still on its way: the kept one is dropped, and logged")
    check(lc(true, true, false, true, nil, nil, "mac1.example") == (.dropKept, nil), "nothing kept, a notification on its way: dropped quietly")
    check(lc(true, true, false, false, keptAda, "Ada", "mac2.example") == (.nothing, "a chat kept from before the app started again was not reopened: this launch opened on another computer"),
          "another computer: not reopened, and the log says why")
    check(lc(true, true, false, false, nil, "Ada", "mac1.example") == (.nothing, "a chat was open before the app started again, with no computer recorded for it (or kept by an older build): not reopened"),
          "an older build's bare name: not reopened, and logged")
    check(lc(true, true, false, false, nil, nil, "mac1.example") == (.nothing, nil), "CONTROL: nothing kept at all: nothing to say")
    // The quiet close, once a list read this run has come in.
    let stays = { (host: String?, read: Bool, sessions: [String]) in
        Board.reopenedChatStays(session: "ada", keptHost: "mac1.example", hostNow: host, listRead: read, sessions: sessions) }
    check(stays("mac1.example", false, []) == nil, "no list read yet: not decided")
    check(stays("mac1.example", true, ["bo", "ada"]) == true, "its agent on this computer's list: it stays")
    check(stays("mac1.example", true, ["bo"]) == false && stays("mac1.example", true, []) == false, "its agent gone, or an empty list: it closes")
    check(stays("mac2.example", true, ["ada"]) == false && stays(nil, true, ["ada"]) == false, "another computer's list, or none: it closes")
    check(Board.reopenedChatStays(session: "ada", keptHost: nil, hostNow: "mac1.example", listRead: true, sessions: ["ada"]) == false,
          "no computer recorded for the reopen: it closes")
    let lost = Board.chatFoundClosed(was: (name: "Dana", epoch: 3), epochNow: 4, forgottenWhy: "another computer answered", forgottenByPerson: false, keptName: "Eli")
    check(lost?.name == "Dana" && lost?.close == .lostWithTab(forgottenSince: true, why: "another computer answered", byPerson: false),
          "a chat lost while the tab was gone wins over a kept name, with the forget since it opened")
    check(Board.chatFoundClosed(was: (name: "Dana", epoch: 4), epochNow: 4, forgottenWhy: "x", forgottenByPerson: false, keptName: nil)?.close
          == .lostWithTab(forgottenSince: false, why: "x", byPerson: false), "no forget since it opened: the redraw")
    let kept = Board.chatFoundClosed(was: nil, epochNow: 0, forgottenWhy: "", forgottenByPerson: false, keptName: "Eli")
    check(kept?.name == "Eli" && kept?.close == .relaunched, "a name kept from before the app started again is a relaunch (which writes no line now)")
    check(Board.chatFoundClosed(was: (name: "Dana", epoch: 4), epochNow: 4, forgottenWhy: "", forgottenByPerson: false, closedAway: true, keptName: nil)?.close == .poppedAway
          && Board.chatClosedCause(.poppedAway) == "the screen closed it while the app was not in front", "a close while the app was not in front is named on the next appear")
    check(Board.chatClosedLine(name: "", why: "the sign-in page ended the sign-in (by you, or by itself)", at: "2:20 PM", noticedLater: true)
          == "Found at 2:20 PM: a chat had closed: the sign-in page ended the sign-in (by you, or by itself).", "after an account change the line names no agent")
    check(Board.chatFoundClosed(was: nil, epochNow: 0, forgottenWhy: "", forgottenByPerson: false, keptName: nil) == nil
          && Board.chatFoundClosed(was: nil, epochNow: 0, forgottenWhy: "", forgottenByPerson: false, keptName: "") == nil,
          "CONTROL: nothing open and nothing kept finds nothing")
    check(Board.chatClosedWhy("1 s after the app came back", lastChange: "the Tasks tab joined the bar", secondsBefore: 0.6)
          == "1 s after the app came back; just before (under 1 s), the Tasks tab joined the bar",
          "the line names what changed the tabs just before")
    check(Board.chatClosedWhy("x", lastChange: "the Tasks tab joined the bar", secondsBefore: 0.6, connection: "starting") == "x; just before (under 1 s), the Tasks tab joined the bar; the connection was: starting"
          && Board.chatClosedWhy("x", lastChange: nil, secondsBefore: nil, connection: "live") == "x; the connection was: live",
          "8055: the note names the connection's state at the close, after the change just before it or alone")
    check(Board.chatClosedWhy("x", lastChange: nil, secondsBefore: nil, connection: "") == "x", "8055 CONTROL: no state word, nothing added")
    check(Board.chatClosedWhy("x", lastChange: "the lock shut", secondsBefore: 40) == "x" && Board.chatClosedWhy("x", lastChange: nil, secondsBefore: nil) == "x"
          && Board.chatClosedWhy("x", lastChange: "", secondsBefore: 1) == "x", "CONTROL: an old change, or none, adds nothing")
    check(Board.accountChangeWhy(source: "the sign-in page", signedOut: true, heldBefore: true, readBefore: true) == "the sign-in page ended the sign-in (by you, or by itself)"
          && Board.accountChangeWhy(source: "the sign-in page", signedOut: false, heldBefore: true, readBefore: false) == "the sign-in page signed in again while the app could not read its own sign-in"
          && Board.accountChangeWhy(source: "the sign-in page", signedOut: false, heldBefore: false, readBefore: false) == "the sign-in page signed in"
          && Board.accountChangeWhy(source: "the sign-in page", signedOut: false, heldBefore: true, readBefore: true) == "the sign-in page signed in with a different session",
          "each kind of account change has its own words")
}

// kosmos#6255: the share step is offered only with a usable link and words.
do {
    let good = #"{"show":true,"link":"https://login.example.test/signup?invite=a","headline":"H","line":"L","fine":""}"#.data(using: .utf8)
    check(Board.inviteStep(good)?.line == "L", "a due step with a link is offered")
    check(Board.inviteStep(#"{"show":false}"#.data(using: .utf8)) == nil, "not due, no step")
    check(Board.inviteStep(#"{"show":true,"link":"http://x.test/","headline":"H","line":"L"}"#.data(using: .utf8)) == nil, "not https, no step")
    check(Board.inviteStep(nil) == nil, "no answer, no step")
}
// kosmos#8952: a question or permission row with no buttons opens nothing; it says where to answer only while it is the
// one being asked.
do {
    let row = { (id: String, way: Board.ChatRow.WayThrough?) in
        Board.ChatRow(id: id, atRaw: nil, at: nil, text: id, who: .agent, wayThrough: way)
    }
    let rows = [row("q1", .question), row("a", nil), row("p1", .permission), row("f", .attachment), row("p2", .permission), row("b", nil)]
    check(Board.askingNow(rows[4], in: rows, waiting: true, approval: false), "the newest permission row is the one being asked while the agent needs you")
    check(!Board.askingNow(rows[2], in: rows, waiting: true, approval: false) && !Board.askingNow(rows[0], in: rows, waiting: true, approval: false),
          "an older question or permission is past, even while the agent needs you")
    check(!Board.askingNow(rows[4], in: rows, waiting: false, approval: false), "CONTROL: nothing is being asked when the agent is not waiting on an answer")
    check(!Board.askingNow(rows[3], in: rows, waiting: true, approval: false), "a file row is never a question")
    // kosmos#10800 review 3: a permission row with no buttons already says where to answer, so the banner does not repeat it.
    var asking = Board.Agent(session: "e", name: "E", role: nil, state: "needs_you", task: nil, needsYou: false); asking.awaitingApproval = true
    let idleOne = Board.Agent(session: "e", name: "E", role: nil, state: "idle", task: nil, needsYou: false)
    check(Board.chatSaysTheAsk(Board.Thread(rows: rows, olderCount: 0), agent: asking)
          && Board.chatStateLine(asking, cardShown: Board.chatSaysTheAsk(Board.Thread(rows: rows, olderCount: 0), agent: asking)) == nil,
          "kosmos#10800: a permission asked by a row with no buttons is said once, by the row")
    check(!Board.chatSaysTheAsk(Board.Thread(rows: rows, olderCount: 0), agent: idleOne)
          && !Board.chatSaysTheAsk(Board.Thread(rows: [row("a", nil)], olderCount: 0), agent: asking),
          "kosmos#10800: CONTROL: nothing is asked by an agent not waiting, or in a chat with no question or permission row")
    let reply = Board.ChatRow(id: "y", atRaw: nil, at: nil, text: "yes", who: .person, wayThrough: nil)
    let typedAfter = rows + [reply]
    check(Board.askingNow(typedAfter[4], in: typedAfter, waiting: true, approval: false),
          "a permission is still asked after the person typed: typed words do not answer one")
    let asked = [row("p0", .permission), row("q2", .question)]
    check(Board.askingNow(asked[1], in: asked, waiting: true, approval: false), "premise: the newest question is asked")
    check(!Board.askingNow(asked[1], in: asked + [reply], waiting: true, approval: false), "a question the person replied to is past")
    var unsent = reply; unsent.notSent = Board.failedWords
    check(Board.askingNow(asked[1], in: asked + [unsent], waiting: true, approval: false),
          "a reply that did not go does not end the question")
    // Review 5: the case this was built for. A permission with no buttons arrives as a plain question row.
    check(Board.askingNow(asked[1], in: asked + [reply], waiting: true, approval: true),
          "a question row while the agent waits on its permission prompt stays asked after the person types")
    check(Board.askedWay(.question, approval: true) == .permission && Board.askedWay(.question, approval: false) == .question
          && Board.askedWay(.attachment, approval: true) == .attachment,
          "a question row is worded as a permission only while the agent waits on its permission prompt")
    let agent = { (s: String, stuck: Bool) in
        Board.Agent(session: "x", name: "x", role: nil, state: s, task: nil, needsYou: true, crashLooping: stuck)
    }
    check(Board.waitsOnAnswer(agent("needs_you", false)) && Board.waitsOnAnswer(agent("question", false))
          && Board.waitsOnAnswer(agent("approval", false)), "needs_you, question and approval wait on an answer")
    check(!Board.waitsOnAnswer(agent("working", true)) && !Board.waitsOnAnswer(agent("needs_trust", false))
          && !Board.waitsOnAnswer(agent("connection_lost", false)),
          "CONTROL: needing the person for a crash loop, a trust prompt or a lost connection is not an open question")
    var noRestart = agent("needs_you", false); noRestart.restartFailed = true
    check(!Board.waitsOnAnswer(agent("needs_you", true)) && !Board.waitsOnAnswer(noRestart),
          "a needs_you agent that keeps stopping or failed to restart is not waiting on its question")
    check(Board.askedLine(.permission, now: true) == " needs your permission. Answer it on your computer."
          && Board.askedLine(.permission, now: false) == " asked for your permission."
          && Board.askedLine(.question, now: true) == " asked you something. Reply here or on your computer."
          && Board.askedLine(.question, now: false) == " asked you something.",
          "the words: where to answer while asked, only what was asked once past")
    check(Board.askedLine(.attachment, now: true) == nil && Board.askedLine(.draft, now: false) == nil,
          "a file and unsent words keep their link to the board")
    for way in [Board.ChatRow.WayThrough.question, .permission] {
        for now in [true, false] {
            let line = Board.askedLine(way, now: now) ?? ""
            check(!line.contains("board") && !line.contains("\u{203A}") && !line.contains("Esc"), "no board, no chevron, no terminal words: \(line)")
        }
    }
}
// kosmos#8957: every phone control that opens the computer's board says so, in one wording with one icon.
do {
    check(Board.opensOnBoard == "Opens on your computer's board" && Board.boardIcon == "arrow.up.forward.square",
          "the one hand-off: its words and its icon")
    check(Board.opensSignInPage.contains("Kosmos+") && !Board.opensSignInPage.contains("board"),
          "the sign-in fallbacks name the Kosmos+ page, never the board (it is not the board)")
    check(AppTabs.createOnBoardQuestion(.agent) == "Add an agent on your computer's board?"
          && AppTabs.createOnBoardQuestion(.project) == "Add a project on your computer's board?"
          && AppTabs.createOnBoardOpen == "Open your computer's board",
          "+ before the computer lets the phone in asks first, in the same words")
    let listed = [Board.Agent(session: "dana", name: "Dana", role: nil, state: "idle", task: nil, needsYou: false)]
    check(!Board.opensBoardFor("dana", agents: listed) && Board.opensBoardFor("eli", agents: listed)
          && Board.opensBoardFor("dana", agents: []),
          "the board is named only when the agents list lacks the agent (its native chat opens otherwise)")
    for w in [Board.opensOnBoard, Board.opensSignInPage, AppTabs.createOnBoardQuestion(.agent),
              AppTabs.createOnBoardQuestion(.project), AppTabs.createOnBoardOpen] {
        check(!w.contains("\u{2014}") && !w.contains("\u{203A}") && !w.contains("Mac"), "no em dash, no chevron, no Mac: \(w)")
    }
}
// kosmos#8952 slice (c): a permission prompt too long to show whole can be refused from the phone, never approved.
do {
    func thread(_ json: String) -> Board.Thread? { Board.parseThread(Data(json.utf8)) }
    let cut = thread(#"{"messages":[{"at":"2026-11-24T09:00:00Z","kind":"question","from":"cleo","text":"Do you want to proceed?","denyOnly":{"n":4,"label":"No","asked":"tail of the command"}}],"asking":true,"asked":null,"options":[{"n":1,"label":"Yes"},{"n":4,"label":"No"}]}"#)!
    let row = cut.rows[0]
    check(cut.choices == nil, "premise: no whole-request buttons without `asked`")
    check(row.denyOnly == Board.DenyOnly(n: 4, label: "No", asked: "tail of the command") && row.wayThrough == .permission,
          "the row's denyOnly is read, and the row is a permission")
    let c = Board.choices(for: row, in: cut)
    check(c?.denyOnly == true && c?.options == [Board.ChoiceOption(n: 4, label: "No", lasting: false)] && c?.asked == "tail of the command",
          "its one choice is the prompt's own No, named by the visible identity")
    var reported = row; reported.reported = true
    check(Board.choices(for: reported, in: cut) == nil, "an agent's own reported words take no Deny")
    let whole = thread(#"{"messages":[{"at":"2026-11-24T09:00:00Z","kind":"question","from":"cleo","text":"Q","denyOnly":{"n":2,"label":"No","asked":"x"}}],"asking":true,"asked":"Q","options":[{"n":1,"label":"Yes"},{"n":2,"label":"No"}]}"#)!
    check(Board.choices(for: whole.rows[0], in: whole)?.denyOnly == false, "CONTROL: the whole request's buttons win when the Mac serves them")
    for bad in [#"{"n":0,"label":"No","asked":"x"}"#, #"{"n":true,"label":"No","asked":"x"}"#, #"{"n":2,"label":"","asked":"x"}"#, #"{"n":2,"label":"No","asked":""}"#, #"{"n":2,"label":"No"}"#] {
        let t = thread(#"{"messages":[{"at":null,"kind":"question","from":"cleo","text":"Q","denyOnly":"# + bad + "}]}")!
        check(t.rows[0].denyOnly == nil && Board.choices(for: t.rows[0], in: t) == nil, "a denyOnly the Mac never makes is no Deny: \(bad)")
    }
    let mac = URL(string: "https://studio.kosmosplus.com")!
    let pressed = Board.pressRequest(mac: mac, session: "cleo", option: c!.options[0], asked: c!.asked, request: c!.request, denyOnly: c!.denyOnly)!
    let b = try! JSONSerialization.jsonObject(with: pressed.httpBody!) as! [String: Any]
    check(b["denyOnly"] as? Bool == true && b["text"] as? String == "4" && b["chose"] as? String == "No" && b["asked"] as? String == "tail of the command" && b["request"] == nil,
          "the press says it is the deny-only card, with the No's digit and words and the visible identity")
    let plainPress = Board.pressRequest(mac: mac, session: "cleo", option: c!.options[0], asked: "Q")!
    check((try! JSONSerialization.jsonObject(with: plainPress.httpBody!) as! [String: Any])["denyOnly"] == nil, "CONTROL: any other press does not")
    check(Board.liveChoices(cut)?.key == c?.key && Board.liveChoices(whole)?.key == whole.choices?.key,
          "the choices a press was for: the row's Deny on a cut thread, the thread's buttons otherwise")
    let twoRows = thread(#"{"messages":[{"at":"2026-11-24T08:00:00Z","kind":"question","from":"cleo","text":"Q","denyOnly":{"n":2,"label":"No","asked":"x"}},{"at":"2026-11-24T09:00:00Z","kind":"question","from":"cleo","text":"Q","denyOnly":{"n":2,"label":"No","asked":"x"}}]}"#)!
    check(Board.choices(for: twoRows.rows[0], in: twoRows) == nil && Board.choices(for: twoRows.rows[1], in: twoRows)?.denyOnly == true,
          "only the live (last) question row gets a Deny; CONTROL: the live one does")
    let dropped = Board.withoutChoices(cut)
    check(dropped.choices == nil && dropped.rows.allSatisfy { $0.denyOnly == nil } && Board.choices(for: dropped.rows[0], in: dropped) == nil
          && dropped.rows.count == cut.rows.count,
          "no thread read, no buttons: the row's Deny goes too, the rows stay")
    check(Board.choicesState(.main(allow: -1, deny: 4), pressing: false, typing: false, answered: (sure: true, n: 4), armedN: nil, unsure: false).note == "Denied.",
          "a sure press reads Denied.")
    for words in [Board.denyOnlyAsk, Board.denyOnlyYesNote] {
        check(!words.contains("\u{2014}") && !words.contains("board") && !words.contains("Esc"), "plain words, no dash, no terminal: \(words)")
    }
}

section("kosmos#9745: the app icon's red number")
do {
    func said(_ body: String, _ status: Int = 200, _ type: String? = "application/json; charset=utf-8") -> Int? {
        PhoneNotice.badge(status: status, contentType: type, data: Data(body.utf8))
    }
    check(said(#"{"kind":"report","text":"x","badge":7}"#) == 7, "a words answer's number is read")
    check(said(#"{"error":"we have no words for that notification","badge":3}"#, 404) == 3, "a no-words answer (404) still gives the number")
    check(said(#"{"badge":0}"#) == 0, "0 is a number: the icon clears")
    check(said(#"{"kind":"report","text":"x"}"#) == nil, "CONTROL: no number in the answer, nothing (the icon stays as it is)")
    for bad in [#"{"badge":-1}"#, #"{"badge":1.5}"#, #"{"badge":"4"}"#, #"{"badge":true}"#, #"{"badge":null}"#, "[4]", "not json"] {
        check(said(bad) == nil, "not a whole number at 0 or more: nothing (\(bad))")
    }
    check(said(#"{"badge":1e9}"#) == 99_999, "a count past any icon's room shows at the cap, never dropped")
    check(said(#"{"badge":4}"#, 302) == nil && said(#"{"badge":4}"#, 500) == nil, "a redirect or an error page: nothing")
    check(said(#"{"badge":4}"#, 200, "text/html") == nil && said(#"{"badge":4}"#, 200, nil) == nil, "not JSON: nothing")
    let huge = #"{"badge":4,"pad":""# + String(repeating: "a", count: PhoneNotice.maxAnswerBytes) + #""}"#
    check(said(huge) == nil, "an answer over the size limit: nothing")
    check(Board.iconBadge(5) == 5 && Board.iconBadge(0) == 0, "the app icon shows the Dock's number")
    check(Board.iconBadge(nil) == 0, "the count turned off, or no computer's count: the icon clears")
    check(Board.iconBadge(-2) == 0, "never below 0")
    func status(_ counts: String) -> Data { Data(("{\"counts\":" + counts + "}").utf8) }
    check(Board.iconBadge(fromStatus: status(#"{"waiting":4}"#)) == 4, "a status's count goes on the icon")
    check(Board.iconBadge(fromStatus: status(#"{"waiting":null}"#)) == 0, "the count switched off: 0, the icon clears")
    check(Board.iconBadge(fromStatus: status(#"{"needsYou":2}"#)) == nil, "no waiting field (an older Mac): nil, the icon stays")
    check(Board.iconBadge(fromStatus: Data("{}".utf8)) == nil && Board.iconBadge(fromStatus: Data("x".utf8)) == nil, "no counts, or not JSON: nil")
    check(Board.iconBadge(fromStatus: status(#"{"waiting":-1}"#)) == nil, "a negative count: nil")
}
// kosmos#9857: the #9698 once-only move to the New chat list is gone with the switch (build 84); its tests went with it.

// kosmos#9634: the blank chat's "Send what happened": the body, the route, and when the check mark may show.
do {
    section("kosmos#9634: Send what happened")
    let report = "Kosmos iPhone chat diagnostic (kosmos#7420)\nwhat: no message on screen"
    let body = Board.chatDiagBody(id: "a1b2c3d4-0000", report: report, rebuilt: true, uikit: true, app: "1.4 (79)", ios: "27.0", model: "iPhone17,1")
    check(Set(body.keys) == ["id", "report", "rebuilt", "list", "app", "ios", "model"], "the body holds only the fields the board keeps (engine/chatdiags.js)")
    check(body["list"] as? String == "uikit" && Board.chatDiagBody(id: "x", report: report, rebuilt: false, uikit: false, app: "1", ios: "1", model: "m")["list"] as? String == "lazy",
          "which list drew the chat is sent (Angel, m8168)")
    check(body["report"] as? String == report, "the report goes out exactly as the chat built it")
    let req = Board.chatDiagRequest(mac: URL(string: "https://studio.kosmosplus.com")!, body: body)
    check(req?.httpMethod == "POST" && req?.url?.absoluteString == "https://studio.kosmosplus.com/api/phone/chat-diag", "POST /api/phone/chat-diag")
    let sent = (req?.httpBody).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    check(sent?["id"] as? String == "a1b2c3d4-0000" && sent?["rebuilt"] as? Bool == true, "the body is sent as JSON")
    // The check mark: only on the computer's answer that it kept it.
    let ok = Data(#"{"ok":true}"#.utf8)
    check(Board.chatDiagResult(status: 200, data: ok) == .sent, "200 with ok true: sent")
    check(Board.chatDiagResult(status: nil, data: nil) == .failed, "no answer (the phone could not reach its computer): not sent")
    check(Board.chatDiagResult(status: 404, data: Data("{}".utf8)) == .failed, "an older board without the route: not sent")
    check(Board.chatDiagResult(status: 400, data: Data(#"{"error":"report is too long"}"#.utf8)) == .refused, "a refusal of the report itself: not sent, and not offered again")
    check(Board.chatDiagResult(status: 500, data: Data(#"{"error":"we could not keep that report"}"#.utf8)) == .failed, "the board could not keep it: not sent")
    check(Board.chatDiagResult(status: 200, data: Data("{}".utf8)) == .failed && Board.chatDiagResult(status: 200, data: Data(#"{"ok":false}"#.utf8)) == .failed,
          "a 200 that does not say ok: not sent")
    check(Board.chatDiagResult(status: 200, data: Data("not json".utf8)) == .failed && Board.chatDiagResult(status: 200, data: nil) == .failed, "an unreadable 200: not sent")
    for w in [Board.chatDiagSendWord, Board.chatDiagSendingWord, Board.chatDiagSentWord, Board.chatDiagFailedWord, Board.chatDiagShareWord, Board.chatDiagRetryWord] {
        check(!w.contains("\u{2014}"), "no em dash: \(w)")
    }
}
// kosmos#9644 step 2: where the list goes to put one row in the middle of what shows.
do {
    // A list 800 high with 100 of bars above and 60 below shows 640; its last row rests at the bottom at offset 5000.
    func at(_ top: Double, _ h: Double, end: Double = 5000) -> Double { Board.centredOffset(rowTop: top, rowHeight: h, height: 800, insetTop: 100, insetBottom: 60, end: end) }
    // The row's middle (2040) on the middle of what shows (offset + 100 + 320).
    check(at(2000, 80) == 1620, "kosmos#9644: a row is put in the middle of what shows, between the bars")
    // The list's own 12 pt above its first row is part of the top inset and is not a bar: 652 show, from 88 down.
    check(Board.centredOffset(rowTop: 2000, rowHeight: 80, height: 800, insetTop: 100, insetBottom: 60, end: 5000, padTop: 12) == 1626,
          "kosmos#9644: the list's own padding at the top is not counted as a bar when finding the middle")
    check(Board.centredOffset(rowTop: 20, rowHeight: 80, height: 800, insetTop: 100, insetBottom: 60, end: 5000, padTop: 12) == -100
          && Board.centredOffset(rowTop: 2000, rowHeight: 700, height: 800, insetTop: 100, insetBottom: 60, end: 5000, padTop: 12) == 1900,
          "kosmos#9644: the start still counts the padding, and a tall row keeps it above its top")
    check(at(2000, 640) == 1900 && at(2000, 900) == 1900, "kosmos#9644: a row as tall as what shows, or taller, shows from its top")
    check(Board.centredOffset(rowTop: 2000, rowHeight: 652, height: 800, insetTop: 100, insetBottom: 60, end: 5000, padTop: 12) == 1900,
          "kosmos#9644: a row exactly as tall as what shows, with padding, shows from its top (centred would be 1912)")
    check(at(2000, 639) == 1899.5, "kosmos#9644: a row one point shorter than what shows is still centred")
    check(at(20, 80) == -100, "kosmos#9644: a row near the start: the list stays at its start, not above it")
    check(at(5500, 80) == 5000, "kosmos#9644: a row near the end: the list goes to its end, not past it")
    check(at(300, 80, end: -100) == -100 && at(300, 80, end: -400) == -100, "kosmos#9644: a list shorter than what shows stays at its start")
    check(Board.centredOffset(rowTop: 500, rowHeight: 50, height: 100, insetTop: 80, insetBottom: 80, end: 900) == 420, "kosmos#9644: bars taller than the list leave nothing showing; the row goes to the top")
}
// kosmos#9644 slice 1: a room's report names its list.
do {
    let b = Board.chatDiagBody(id: "a1b2c3d4-0001", report: "Kosmos iPhone chat diagnostic (kosmos#9644, a project room)", rebuilt: true, list: "room", app: "1", ios: "1", model: "m")
    check(b["list"] as? String == "room" && Set(b.keys) == ["id", "report", "rebuilt", "list", "app", "ios", "model"], "kosmos#9644: a room's report says list room, with the board's fields only")
    check(Board.chatDiagBody(id: "x", report: "r", rebuilt: false, uikit: true, app: "1", ios: "1", model: "m")["list"] as? String == "uikit", "kosmos#9644: a chat's report still names its list")
    check(!Board.roomDiagWords.contains("\u{2014}") && Board.roomDiagWords.hasSuffix("."), "kosmos#9644: the room's words")
}
// kosmos#10699: answer buttons an agent offered on its reply (kosmos reply --option), as the board draws them.
do {
    let json = #"{"messages":[{"at":"A1","text":"Ready?","from":null},{"at":"A2","text":"Send it tonight?","from":"dana","options":["Yes","Not yet"]},{"at":"A3","text":"Q","from":"dana","kind":"question","options":["x"]},{"at":"A4","text":"bad","from":"dana","options":["Yes","yes"]},{"at":"A5","text":"long","from":"dana","options":["\#(String(repeating: "x", count: 81))"]},{"at":"A6","text":"mine","from":null,"options":["Yes"]}]}"#
    let r = Board.parseThread(Data(json.utf8))?.rows ?? []
    check(r.count == 6 && r[1].options == ["Yes", "Not yet"], "kosmos#10699: an agent reply's answers are read, in order")
    check(r[2].options.isEmpty && r[5].options.isEmpty, "kosmos#10699: never on a question row or the person's row")
    check(r[3].options == ["Yes", "yes"] && r[4].options.count == 1, "kosmos#10699: drawn as the row carries them, as the page draws them (the Mac checks the list before keeping it)")
    check(Board.parseReplyOptions(["a", 1, "", "b"]) == ["a", "b"] && Board.parseReplyOptions(nil).isEmpty && Board.parseReplyOptions("a").isEmpty,
          "kosmos#10699: a non-word or empty entry is left out, as on the page; no list draws none")
    let open = Board.parseThread(Data(#"{"messages":[{"at":"B1","text":"Ready?","from":null},{"at":"B2","text":"Tonight?","from":"dana","options":["Yes","No"]},{"at":"B3","text":"Also this","from":"dana"},{"at":"B4","text":"Paused","from":null,"kind":"kosmos"},{"at":"B5","text":"a forwarded line","from":null,"automatic":true}]}"#.utf8))?.rows ?? []
    check(Board.openOptionsRow(open) == open[1].id, "kosmos#10699: the newest reply with answers stays open past the agent's own follow-up, Kosmos's line and an automatic row")
    let answered = Board.parseThread(Data(#"{"messages":[{"at":"C1","text":"Tonight?","from":"dana","options":["Yes","No"]},{"at":"C2","text":"Yes","from":null}]}"#.utf8))?.rows ?? []
    check(Board.openOptionsRow(answered) == nil, "kosmos#10699: once the person writes after it, the buttons go")
    let two = Board.parseThread(Data(#"{"messages":[{"at":"D1","text":"A?","from":"dana","options":["1"]},{"at":"D2","text":"B?","from":"dana","options":["2"]}]}"#.utf8))?.rows ?? []
    check(Board.openOptionsRow(two) == two[1].id, "kosmos#10699: only the newest question's buttons")
    check(Board.openOptionsRow([]) == nil, "kosmos#10699: CONTROL: nothing open in an empty conversation")
}
// kosmos#10857: the wake hello Kosmos sends when an agent is started reads as Kosmos's line, in the board's words (#10835).
do {
    func rows(_ list: [[String: Any]]) -> [Board.ChatRow] {
        let d = try! JSONSerialization.data(withJSONObject: ["messages": list, "olderCount": 0])
        return Board.parseThread(d)!.rows
    }
    let wake: [String: Any] = ["at": "2026-12-11T10:00:00.000Z", "text": "hello", "automatic": true, "delivery": ["state": "placed"]]
    func with(_ extra: [String: Any]) -> [String: Any] { wake.merging(extra) { $1 } }
    let r = rows([wake])[0]
    check(r.who == .kosmos && r.wake == .placed, "kosmos#10857: the wake row is Kosmos's, placed")
    check(Board.wakeLine(r.wake!, name: "Casey") == "Kosmos said hello to wake Casey.", "kosmos#10857: placed, the board's words")
    let un = rows([with(["delivery": ["state": "unconfirmed"]])])[0]
    check(un.wake == .unconfirmed && Board.wakeLine(un.wake!, name: "Casey") == "Kosmos said hello to wake Casey. It may not have reached them.", "kosmos#10857: unconfirmed")
    let no = rows([with(["delivery": ["state": "could_not", "because": "the agent is not running"]])])[0]
    check(Board.wakeLine(no.wake!, name: "Casey") == "Kosmos tried to say hello to wake Casey, but it did not reach them. The agent is not running.", "kosmos#10857: not reached, with the reason as a sentence")
    let none = rows([with(["delivery": NSNull()])])[0]
    check(none.wake == .notReached(nil) && Board.wakeLine(none.wake!, name: "") == "Kosmos tried to say hello to wake them, but it did not reach them.", "kosmos#10857: no delivery reads as not reached, and no name as them")
    // Controls, each one field away from the wake: drawn as before.
    check(rows([with(["automatic": false])])[0].who == .person && rows([with(["automatic": false])])[0].wake == nil, "kosmos#10857: the person's own typed hello is still theirs")
    check(rows([with(["text": "hello there"])])[0].who == .person, "kosmos#10857: another automatic line is still the person's row")
    check(rows([with(["attachments": [["name": "a.pdf", "path": "a.pdf"]]])])[0].who == .person, "kosmos#10857: an automatic hello with a file is not the wake")
    check(rows([with(["from": "casey"])])[0].who == .agent, "kosmos#10857: the agent's own hello is the agent's")
    check(rows([with(["kind": "question", "from": "casey"])])[0].wake == nil, "kosmos#10857: a question is never the wake")
    let q = rows([with(["kind": "question"])])[0]
    check(q.wake == nil && q.who == .agent, "kosmos#10857: a question with no sender is still a question, never the wake")
    let k = rows([with(["kind": "kosmos"])])[0]
    check(k.wake == nil && k.who == .kosmos, "kosmos#10857: a Kosmos-kind row keeps its own text, never the wake line")
    let nullFile = rows([with(["attachment": NSNull()])])[0]
    check(nullFile.wake == .placed && nullFile.wayThrough == nil, "kosmos#10857: a null attachment is no file, as the board's !m.attachment, and draws no file line")
    check(rows([with(["automatic": 1])])[0].wake == nil, "kosmos#10857: automatic must be true itself, as the board's === true")
    // A reply quoting the wake names Kosmos; a reply quoting the person's hello still says You.
    let quoted = rows([wake, with(["at": "2026-12-11T10:01:00.000Z", "automatic": false])])
    check(Board.replyHead(to: "2026-12-11T10:00:00.000Z", in: quoted, agentName: "Casey", olderLeft: 0) == .answers(who: "Kosmos", gist: "hello"), "kosmos#10857: a reply to the wake names Kosmos")
    check(Board.replyHead(to: "2026-12-11T10:01:00.000Z", in: quoted, agentName: "Casey", olderLeft: 0) == .answers(who: "You", gist: "hello"), "kosmos#10857: a reply to the person's hello still says You")
    check(![Board.wakeLine(.placed, name: "x"), Board.wakeLine(.unconfirmed, name: "x"), Board.wakeLine(.notReached("y"), name: "x")].contains { $0.contains("\u{2014}") }, "kosmos#10857: no em dash")
}
section("kosmos#11129: a direct conversation's current decision, as the board's strip (kosmos#11115)")
do {
    let mac = URL(string: "https://studio.kosmosplus.com")!
    let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let page = (try? String(contentsOf: repo.appendingPathComponent("web/index.html"), encoding: .utf8)) ?? ""
    let chatView = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/ChatView.swift"), encoding: .utf8)) ?? ""
    check(page.count > 100_000 && chatView.count > 10_000, "the board's page and ChatView.swift were read (the checks below read them)")

    // The thread read's `pinned`, as server.js sends it (dmPinnedOf), on the agent's message.
    let read = #"{"messages":[{"at":"2026-12-14T10:00:00.000Z","text":"Ship on Friday.","from":"dana"},{"at":"2026-12-14T10:01:00.000Z","text":"Agreed.","from":null}],"pinned":{"at":"2026-12-14T10:00:00.000Z","from":"dana","by":"the person","setAt":"2026-12-14T10:05:00.000Z","excerpt":"Ship on Friday.","cut":false}}"#
    let t = Board.parseThread(Data(read.utf8))
    check(t?.pinned == Board.DMPin(at: "2026-12-14T10:00:00.000Z", from: "dana", by: "the person", setAt: "2026-12-14T10:05:00.000Z", excerpt: "Ship on Friday.", cut: false),
          "a read's pin is read whole")
    check(Board.parseThread(Data(#"{"messages":[],"pinned":null}"#.utf8))?.pinned == nil
          && Board.parseThread(Data(#"{"messages":[]}"#.utf8))?.pinned == nil
          && Board.parseThread(Data(#"{"messages":[],"pinned":{"at":"","excerpt":"x"}}"#.utf8))?.pinned == nil
          && Board.parseThread(Data(#"{"messages":[],"pinned":{"excerpt":"x"}}"#.utf8))?.pinned == nil,
          "no pin, a null one, or one with no time to name it by, is none (the board's dmPinSet)")
    check(Board.parseThread(Data(#"{"messages":[],"pinned":{"at":"T","excerpt":"x"}}"#.utf8))?.pinned
          == Board.DMPin(at: "T", from: "", by: "", setAt: "", excerpt: "x", cut: nil), "missing fields read as empty, and `cut` as unsaid")
    // The helpers that rebuild a thread keep its pin, so a reaction, a delete or a dismissed draft never blinks the strip away.
    if let t {
        check(Board.withReactions(t, at: "2026-12-14T10:00:00.000Z", pills: []).pinned == t.pinned
              && Board.withoutMessage(t, at: "2026-12-14T10:01:00.000Z").pinned == t.pinned
              && Board.withoutDraft(t, id: "d1").pinned == t.pinned && Board.withoutChoices(t).pinned == t.pinned,
              "a thread rebuilt after a reaction, a delete, a dismissed draft or for a kept copy keeps its pin")
    }

    // Cut: the server's word, else the board's length rule (code points, as Array.from).
    let p = Board.DMPin(at: "T", from: "", by: "", setAt: "", excerpt: String(repeating: "\u{1F600}", count: 280), cut: nil)
    check(Board.dmPinMayBeCut(p) && !Board.dmPinMayBeCut(Board.DMPin(at: "T", from: "", by: "", setAt: "", excerpt: String(repeating: "a", count: 279), cut: nil))
          && !Board.dmPinMayBeCut(Board.DMPin(at: "T", from: "", by: "", setAt: "", excerpt: String(repeating: "a", count: 300), cut: false))
          && Board.dmPinMayBeCut(Board.DMPin(at: "T", from: "", by: "", setAt: "", excerpt: "short", cut: true)),
          "may be cut: `cut` when said; else 280 code points or more (280 emoji count 280, not 560)")
    check(Board.dmPinExcerptMax == 280 && page.contains("const DM_PIN_EXCERPT = 280;"), "the excerpt's length is the board's")

    // Which rows offer the pin: the board's hasDmPin (and the server's chatpins.hitsIn skipping kosmos: true).
    func row(_ who: Board.ChatRow.Who, at: String? = "T1", text: String = "x") -> Board.ChatRow { Board.ChatRow(id: "r", atRaw: at, at: nil, text: text, who: who) }
    var notice = row(.agent); notice.kosmosNotice = true
    var earlierMine = row(.person); earlierMine.earlierPart = true
    var question = row(.agent); question.wayThrough = .question
    var permission = row(.agent); permission.wayThrough = .permission
    var earlierAgent = row(.agent); earlierAgent.earlierPart = true
    check(Board.dmPinOk(row(.person)) && Board.dmPinOk(row(.agent)) && Board.dmPinOk(earlierAgent),
          "the person's message and the agent's (an earlier part's agent row too, which the server finds) can be pinned")
    check(!Board.dmPinOk(row(.kosmos)) && !Board.dmPinOk(notice) && !Board.dmPinOk(earlierMine) && !Board.dmPinOk(question)
          && !Board.dmPinOk(permission) && !Board.dmPinOk(row(.agent, at: nil)) && !Board.dmPinOk(row(.person, at: "")),
          "never Kosmos's line, its notice in the agent's name, the person's earlier-part row, a question, or a row with no time")
    let parsedNotice = Board.parseThread(Data(#"{"messages":[{"at":"T","text":"x","from":"dana","kosmos":true},{"at":"T2","text":"y","from":"dana"}]}"#.utf8))
    check(parsedNotice?.rows.map(\.kosmosNotice) == [true, false], "an agent row's `kosmos: true` is read")
    check(page.contains("const hasDmPin = host === 'd-dmthread' && row.getAttribute('data-kosmos') !== '1' && !!(row.querySelector && row.querySelector('.rxns[data-at]'));"),
          "the board's own rule still reads that way")
    check(Board.dmPinFrom(row(.person), session: "dana") == "" && Board.dmPinFrom(row(.agent), session: "dana") == "dana",
          "the person's row is sent as from '', the agent's as the conversation's name")
    let mine = row(.person, at: "T", text: "mine")
    let theirs = row(.agent, at: "T", text: "theirs")
    let pinAgent = Board.DMPin(at: "T", from: "dana", by: "", setAt: "", excerpt: "", cut: nil)
    let pinMine = Board.DMPin(at: "T", from: "", by: "", setAt: "", excerpt: "", cut: nil)
    check(Board.dmPinRow(pinAgent, in: [mine, theirs])?.text == "theirs" && Board.dmPinRow(pinMine, in: [theirs, mine])?.text == "mine"
          && Board.dmPinRow(pinAgent, in: [mine]) == nil, "the strip goes to the row its pin names, never one of the other side's at the same time")

    // The requests.
    func body(_ r: URLRequest?) -> [String: Any]? { r?.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } }
    let pin = Board.dmPinRequest(mac: mac, session: "dana", at: "T1", from: "")
    check(pin?.httpMethod == "POST" && pin?.url?.absoluteString == "https://studio.kosmosplus.com/api/agent/dana/thread/pin"
          && body(pin)?["at"] as? String == "T1" && body(pin)?["from"] as? String == "" && body(pin)?.count == 2,
          "Pin: POST thread/pin { at, from }")
    let again = body(Board.dmPinRequest(mac: mac, session: "dana", at: "T1", from: nil, agentRow: true))
    check(again?["from"] == nil && again?["agentRow"] as? Bool == true && again?["ifNone"] == nil, "asked again among the agent's rows: no from, agentRow")
    let undo = body(Board.dmPinRequest(mac: mac, session: "dana", at: "T1", from: "dana", ifNone: true))
    check(undo?["ifNone"] as? Bool == true && undo?["from"] as? String == "dana", "Undo: ifNone")
    let unpin = Board.dmUnpinRequest(mac: mac, session: "dana", at: "T1", from: "")
    check(unpin?.url?.path == "/api/agent/dana/thread/unpin" && body(unpin)?["at"] as? String == "T1" && body(unpin)?["from"] as? String == "",
          "Unpin: POST thread/unpin naming the pin shown")
    let whole = Board.dmPinWholeRequest(mac: mac, session: "dana")
    check(whole?.httpMethod == "GET" && whole?.url?.path == "/api/agent/dana/thread/pin" && whole?.timeoutInterval == 10, "the whole message: GET thread/pin, 10 s at most")
    check(Board.dmPinRequest(mac: mac, session: "../x", at: "T", from: "") == nil && Board.dmPinRequest(mac: mac, session: "dana", at: "", from: "") == nil
          && Board.dmPinRequest(mac: mac, session: "dana", at: String(repeating: "1", count: 65), from: "") == nil
          && Board.dmUnpinRequest(mac: mac, session: "../x", at: "T", from: "") == nil && Board.dmPinWholeRequest(mac: mac, session: "a/b") == nil,
          "no agent name the app accepts, no time, or a time past the server's 64: no request")

    // The answers.
    let ok = Board.dmPinAnswer(status: 200, body: Data(#"{"ok":true,"pin":{"at":"T1","from":"","by":"the person","setAt":"S","excerpt":"hi","cut":false},"replaced":{"at":"T0"}}"#.utf8))
    check(ok.ok && ok.pin?.at == "T1" && ok.replaced && !ok.newer, "a pin: the pin kept, and that it replaced one")
    check(!Board.dmPinAnswer(status: 200, body: Data(#"{"ok":true,"pin":{"at":"T1"}}"#.utf8)).replaced, "CONTROL: no `replaced`, nothing replaced")
    let newer = Board.dmPinAnswer(status: 409, body: Data(#"{"error":"a newer decision was pinned meanwhile","newer":true}"#.utf8))
    check(!newer.ok && newer.newer && Board.dmPinRefusal(newer) == "A newer decision was pinned meanwhile, so the earlier one was not put back.", "an Undo after a newer pin")
    check(Board.dmPinRefusal(Board.dmPinAnswer(status: 404, body: nil)) == "That message is no longer in this conversation, so it cannot be pinned."
          && Board.dmPinRefusal(Board.dmPinAnswer(status: 409, body: Data(#"{"error":"two"}"#.utf8))) == "Two messages here share that time, so we could not tell which one to pin."
          && Board.dmPinRefusal(Board.dmPinAnswer(status: 0, body: nil)) == "We could not pin it. Try again."
          && Board.dmPinRefusal(Board.dmPinAnswer(status: 503, body: nil)) == "We could not pin it. Try again.",
          "refusals in the board's words (dmPinRefusal)")
    check(Board.dmUnpinAnswer(status: 200, body: nil) == .done && Board.dmUnpinAnswer(status: 409, body: Data(#"{"newer":true}"#.utf8)) == .newer
          && Board.dmUnpinAnswer(status: 409, body: Data("{}".utf8)) == .failed && Board.dmUnpinAnswer(status: 0, body: nil) == .failed,
          "an Unpin: done, a newer one left pinned, or failed")
    let key = Board.dmPinKey(Board.DMPin(at: "T1", from: "", by: "x", setAt: "S", excerpt: "", cut: nil))
    check(key == "T1||S", "a pin's key is its message and when it was set (the board's dmPinKey)")
    check(Board.dmPinWhole(status: 200, body: Data(#"{"pinned":{"at":"T1","from":"","setAt":"S"},"words":"all of it"}"#.utf8), key: key) == .words("all of it")
          && Board.dmPinWhole(status: 200, body: Data(#"{"pinned":{"at":"T1","from":"","setAt":"S"},"words":null,"ambiguous":true}"#.utf8), key: key) == .ambiguous
          && Board.dmPinWhole(status: 200, body: Data(#"{"pinned":{"at":"T2","from":"","setAt":"S"},"words":"another"}"#.utf8), key: key) == .failed
          && Board.dmPinWhole(status: 200, body: Data(#"{"pinned":null}"#.utf8), key: key) == .failed
          && Board.dmPinWhole(status: 503, body: nil, key: key) == .failed,
          "the whole message: its words, two at its time, or failed (another pin answered, none, or no answer)")

    // Who, and who pinned it, by the chat's names.
    let byYou = Board.DMPin(at: "T", from: "", by: "the person", setAt: "", excerpt: "", cut: nil)
    let byAgent = Board.DMPin(at: "T", from: "dana", by: "dana", setAt: "", excerpt: "", cut: nil)
    let byNobody = Board.DMPin(at: "T", from: "dana-old", by: "", setAt: "", excerpt: "", cut: nil)
    check(Board.dmPinWho(byYou, session: "dana", name: "Dana") == "You" && Board.dmPinWho(byAgent, session: "dana", name: "Dana") == "Dana"
          && Board.dmPinWho(byNobody, session: "dana", name: "Dana") == "dana-old", "who wrote it: You, the agent's shown name, or an earlier name as kept")
    check(Board.dmPinBy(byYou, session: "dana", name: "Dana") == "pinned by you" && Board.dmPinBy(byAgent, session: "dana", name: "Dana") == "pinned by Dana"
          && Board.dmPinBy(byNobody, session: "dana", name: "Dana") == "pinned", "who pinned it: you, the agent, or no name")

    // The words are the board's own, so the phone and the board say one thing.
    for words in ["tabindex=\"-1\">Current decision</div>", "id=\"msg-menu-dmpin\">Pin as the current decision</button>",
                  "'Pinned as the current decision, in place of the one before.'", "'Pinned as the current decision.'",
                  "'A newer decision was pinned meanwhile, so the earlier one was not put back.'",
                  "'That message is no longer in this conversation, so it cannot be pinned.'",
                  "'Two messages here share that time, so we could not tell which one to pin.'", "'We could not pin it. Try again.'",
                  "Unpinned the current decision.</span>", "'Pinned the current decision again.'",
                  "'A newer decision was pinned meanwhile, so it was left pinned.'", "'We could not unpin it. Try again.'",
                  "'Shortened: reading the whole message.'",
                  "'Shortened to its first ' + DM_PIN_EXCERPT + ' characters: two messages now share its time, so the whole one cannot be told apart.'",
                  "'Shortened to its first ' + DM_PIN_EXCERPT + ' characters: the whole message could not be read just now. Close it and open it again to try again.'",
                  "pin.by === 'the person' ? 'pinned by you'", "aria-label=\"Unpin the current decision\"", "aria-label=\"Undo unpin the current decision\"",
                  "u.timer = setTimeout(expire, 8000)", "setTimeout(() => { if (stop) stop.abort(); }, 10000)"] {
        check(page.contains(words), "the board still says \(words)")
    }
    check(Board.dmPinHeading == "Current decision" && Board.dmPinAction == "Pin as the current decision"
          && Board.dmPinned(replaced: true) == "Pinned as the current decision, in place of the one before." && Board.dmPinned(replaced: false) == "Pinned as the current decision."
          && Board.dmUnpinned == "Unpinned the current decision." && Board.dmRepinned == "Pinned the current decision again."
          && Board.dmUnpinNewer == "A newer decision was pinned meanwhile, so it was left pinned." && Board.dmUnpinFailed == "We could not unpin it. Try again."
          && Board.dmPinShortened(nil) == "Shortened: reading the whole message."
          && Board.dmPinShortened(.ambiguous) == "Shortened to its first 280 characters: two messages now share its time, so the whole one cannot be told apart."
          && Board.dmPinShortened(.failed) == "Shortened to its first 280 characters: the whole message could not be read just now. Close it and open it again to try again."
          && Board.dmPinUndoSeconds == 8, "the phone says the same")

    // The sample pin the Debug chats keep, as the Mac keeps one.
    let long = row(.agent, at: "T9", text: String(repeating: "b", count: 300))
    let sp = Board.localDMPin(long, session: "dana")
    check(sp.at == "T9" && sp.from == "dana" && sp.by == "the person" && sp.excerpt.count == 280 && sp.cut == true, "a sample pin: cut to 280, marked cut")

    // The view is not compiled here, so its wiring is pinned by text: the pin comes from a read unless a change was answered
    // after it started, Undo puts back only while nothing is pinned, the sheet and VoiceOver offer the pin on the rows that
    // take one, and the agent's row is asked again among the agent's rows on a 404.
    check(chatView.contains("let pinApplied = Board.roomPinsReadApplies(read: mine, changedAt: dmPinChangedAt)\n            if pinApplied { applyPin(fresh.pinned) }")
          && chatView.contains("dmPinChangedAt = readsStarted"), "a read in flight when a pin change was answered does not replace the strip")
    check(chatView.contains("await client.pinDecision(at: u.pin.at, from: u.pin.from, ifNone: true, to: asked)"), "Undo pins again with ifNone")
    check(chatView.contains("if row.who == .agent, got.status == 404 { got = await client.pinDecision(at: at, from: nil, agentRow: true, to: asked) }"),
          "an agent's row that answers 404 is asked again by time among the agent's rows")
    check(chatView.components(separatedBy: "pin: pinAction(row)").count - 1 == 4
          && chatView.contains("dmPinRoutes && Board.dmPinOk(row) ? { pinRow(row) } : nil"),
          "the pin is offered on all four kinds of message bubble (two plain, the files bubble's sheet and its long-press), on the rows that take one")
    check(chatView.contains("dmPinRoutes = fresh.pinKnown") && chatView.contains("+ (pinAction(row).map { [(name: Board.dmPinAction, run: $0)] } ?? [])"),
          "only once a fresh read shows the Mac takes a pin; the files bubble's VoiceOver list has it too")
    // A Mac from before the pin routes sends no `pinned` key: no Pin is offered there (it would answer 404).
    check(Board.parseThread(Data(#"{"messages":[],"pinned":null}"#.utf8))?.pinKnown == true
          && Board.parseThread(Data(#"{"messages":[]}"#.utf8))?.pinKnown == false,
          "a read's `pinned` key, null or not, says the Mac takes a pin; no key, it does not")
    if let t {
        check(Board.withReactions(t, at: "x", pills: []).pinKnown && Board.withoutMessage(t, at: "x").pinKnown
              && Board.withoutDraft(t, id: "x").pinKnown && Board.withoutChoices(t).pinKnown, "a rebuilt thread keeps pinKnown")
    }
    check(chatView.contains("if let pin { Button(Board.dmPinAction, action: pin) }") && chatView.contains("pin: pin, pinLabel: Board.dmPinAction)   // kosmos#11129: and Pin"),
          "VoiceOver offers it too, by its own words")
    check(chatView.contains("pinStrip   // kosmos#11129") && chatView.contains("expireUndo(token, after: Board.dmPinUndoSeconds)"),
          "the strip is drawn above the conversation, and the Undo expires after eight seconds")
    let boardClientSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/Kosmos/BoardClient.swift"), encoding: .utf8)) ?? ""
    check(boardClientSrc.contains("sampleDMPins[\"dana\"] = Board.localDMPin(row, session: \"dana\")"), "BoardClient.swift was read")
    // Every design shot that looks for Pin launches the sample that takes pins.
    let shotsSrc = (try? String(contentsOf: repo.appendingPathComponent("ios/KosmosUITests/DesignShotsUITests.swift"), encoding: .utf8)) ?? ""
    let pinShots = shotsSrc.components(separatedBy: "func test").filter { $0.contains("\"Pin as the current decision\"") || $0.contains("dm-pin-") }
    check(!pinShots.isEmpty && pinShots.allSatisfy { $0.contains("\"KOSMOS_SAMPLE_DMPIN\": \"1\"") || $0.contains("\"KOSMOS_SAMPLE_DMPIN\": \"none\"") },
          "every design shot that looks for Pin or the strip launches a sample that takes pins: =1 with one made, =none with none yet")
    // PR #11160's CI: a bubble the strip did not go to draws no ring, and only the pin shots' sample takes pins.
    check(chatView.contains("ZStack {\n            if on {\n                RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(RoomBubble.flashGold, lineWidth: 2).padding(-4)")
          && !chatView.contains(".opacity(on ? 1 : 0)")
          && boardClientSrc.contains("sample.pinKnown = [\"1\", \"none\"].contains(ProcessInfo.processInfo.environment[\"KOSMOS_SAMPLE_DMPIN\"] ?? \"\")")
          && !boardClientSrc.contains("sample.pinKnown = true"),
          "a chat with no pin shown draws no ring around any bubble, and a sample run without the pin shots offers no Pin")
    // kosmos#11146: under the cap the frame is the lines' last measured height, a fixed height (a maxHeight frame grows to
    // what the chat offers), so a long decision just opened is drawn at the height it had until its own is measured.
    let dmStripBody = chatView.components(separatedBy: "@ViewBuilder private var pinStrip: some View {").dropFirst().first?
        .components(separatedBy: "private var pinGapAbove").first ?? ""
    check(dmStripBody.contains("if pinLinesHeight > cap { ScrollView { lines }.frame(height: cap) }")
          && dmStripBody.contains("lines.fixedSize(horizontal: false, vertical: true)\n                        .frame(height: pinLinesHeight > 0 ? pinLinesHeight : nil, alignment: .top).clipped()")
          && !dmStripBody.contains("frame(maxHeight"),
          "the direct strip's plain branch is held at its lines' last measured height, never a frame that can grow")
    // PR #11160's CI: the chat's height is kept in a reference, never in @State, so a size change never redraws the chat.
    check(chatView.contains("@State private var chatHeight = HeightBox()") && chatView.contains(".onChange(of: g.size.height) { chatHeight.value = $0 }")
          && !chatView.contains("@State private var chatHeight: CGFloat"),
          "the strip's cap reads the chat's height from a reference, so measuring it never redraws the conversation")
    // kosmos#9002: the column line is in the report, and each measurement reaches its own label.
    check(chatView.contains("Board.newestHeights(newest, heights: rowTops.height, kept: !KeyboardHold.Probe.off),\n                     diagColumnLine(),")
          && chatView.contains("Board.columnLine(column: Double(chatHeight.value), window: (Double(size.width), Double(size.height)),")
          && chatView.contains("Color.clear.onAppear { diagStrip.value = g.size.height }.onChange(of: g.size.height) { diagStrip.value = $0 }")
          && chatView.contains(".onChange(of: g.frame(in: .named(Self.diagColumnSpace)).minY) { diagAbove.value = $0 }")
          && chatView.contains(".coordinateSpace(name: Self.diagColumnSpace)")
          && chatView.contains("safe: (Double(safe.top), Double(safe.bottom)), twoPanes: twoPanes,")
          && chatView.contains("above: Double(diagAbove.value), list: Double(diagViewport.height), strip: Double(diagStrip.value))"),
          "the report carries the column line, with the column, window, above, list and strip each in its own place")
    // Design ruling on PR #11160 (as #11137's room strip): 8 pt of plain chat background above the strip, after its own card
    // so in dark the gap is the chat's, only when the banner or the diagnostics line is directly above (not the search bar).
    let dmStripSrc = chatView.components(separatedBy: "@ViewBuilder private var pinStrip: some View {").last?.components(separatedBy: "private func pinLines(").first ?? ""
    let dmCardAt = dmStripSrc.range(of: ".background(Palette.card)"), dmGapAt = dmStripSrc.range(of: ".padding(.top, pinGapAbove ? 8 : 0)")
    check(dmCardAt != nil && dmGapAt != nil && dmCardAt!.upperBound <= dmGapAt!.lowerBound
          && chatView.contains("private var pinGapAbove: Bool { !searchMode && ((thread != nil && bannerText != nil) || diagReport != nil) }")
          && chatView.contains("if thread != nil, let note = bannerText { banner(note) }\n            if let diagReport { diagLine(diagReport) }   // kosmos#7420\n            if searchMode { searchBar }\n            pinStrip"),
          "8 pt of plain chat sits between a banner or the diagnostics line and the strip, never under the search bar")
    check(chatView.contains("dmPin = nil; dmPinOpen = false; dmPinFull = nil; dmPinUndo = nil; dmPinUndoBusy = nil; dmPinChangedAt = nil")
          && chatView.components(separatedBy: "resetPin()").count - 1 == 3,
          "another agent in place, or another account or computer, starts with no pin (resetPin, defined once and called twice)")
    // The generation, not the agent: a task's copy of the view keeps the agent it started for, so comparing agents
    // could never fail. resetPin bumps it, and each of the four answers compares the value it started under.
    check(chatView.contains("dmPinGen &+= 1\n        dmPin = nil")
          && chatView.components(separatedBy: "asked = agent, gen = dmPinGen").count - 1 == 4
          && chatView.components(separatedBy: "Board.dmPinAnswerApplies(startedIn: startedIn, epoch: client.chatEpoch, startedGen: gen, gen: dmPinGen)").count - 1 == 4
          && !chatView.contains("asked.session == agent.session"),
          "a pin, Unpin, Undo or whole-message answer started before another agent or computer is dropped")

    // kosmos#11146: the race rules themselves, run (the view only applies them: the wiring checks below).
    let pa = Board.DMPin(at: "a", from: "", by: "the person", setAt: "1", excerpt: "A", cut: false)
    let pb = Board.DMPin(at: "b", from: "dana", by: "the person", setAt: "2", excerpt: "B", cut: false)
    let pa2 = Board.DMPin(at: "a", from: "", by: "the person", setAt: "3", excerpt: "A", cut: false)   // the same message, pinned again
    check(Board.dmPinApply(shown: pa, incoming: pb, undoToken: nil, undoBusy: nil) == Board.DMPinApply(pin: pb, endsUndo: false, changed: true, closes: false)
          && Board.dmPinApply(shown: pa, incoming: pa, undoToken: nil, undoBusy: nil) == Board.DMPinApply(pin: pa, endsUndo: false, changed: false, closes: false),
          "a different pin replaces the strip's; the same one changes nothing")
    check(Board.dmPinApply(shown: pa, incoming: nil, undoToken: nil, undoBusy: nil) == Board.DMPinApply(pin: nil, endsUndo: false, changed: true, closes: true)
          && !Board.dmPinApply(shown: nil, incoming: nil, undoToken: nil, undoBusy: nil).closes,
          "no pin empties and closes the strip; an empty strip stays as it is")
    check(Board.dmPinApply(shown: nil, incoming: pb, undoToken: 7, undoBusy: nil).endsUndo
          && Board.dmPinApply(shown: nil, incoming: pb, undoToken: 7, undoBusy: 6).endsUndo
          && !Board.dmPinApply(shown: nil, incoming: pb, undoToken: 7, undoBusy: 7).endsUndo
          && !Board.dmPinApply(shown: pa, incoming: nil, undoToken: 7, undoBusy: nil).endsUndo
          && !Board.dmPinApply(shown: nil, incoming: pb, undoToken: nil, undoBusy: nil).endsUndo
          && Board.dmPinApply(shown: pa, incoming: pa, undoToken: 7, undoBusy: nil) == Board.DMPinApply(pin: pa, endsUndo: true, changed: false, closes: false),
          "a pin ends a waiting Undo unless that Undo's own re-pin is on its way, the pin already shown included; no pin, or no Undo, ends nothing")
    check(Board.dmUnpinOffersUndo(shown: nil, unpinned: pa) && Board.dmUnpinOffersUndo(shown: pa, unpinned: pa)
          && !Board.dmUnpinOffersUndo(shown: pb, unpinned: pa) && !Board.dmUnpinOffersUndo(shown: pa2, unpinned: pa),
          "an Unpin offers the Undo on an empty strip or the pin it took off, never over a newer pin (the same message pinned again included)")
    check(Board.dmUndoDeadline(token: 3, current: 3, busy: nil) == .expire && Board.dmUndoDeadline(token: 3, current: 3, busy: 3) == .wait
          && Board.dmUndoDeadline(token: 3, current: 4, busy: nil) == .gone && Board.dmUndoDeadline(token: 3, current: nil, busy: 3) == .gone
          && Board.dmUndoDeadline(token: 3, current: 3, busy: 2) == .expire,
          "an Undo expires at its deadline, waits while its own re-pin is on its way, and an older Undo's timer touches nothing")
    check(Board.dmPinAnswerApplies(startedIn: 1, epoch: 1, startedGen: 5, gen: 5) && !Board.dmPinAnswerApplies(startedIn: 1, epoch: 2, startedGen: 5, gen: 5)
          && !Board.dmPinAnswerApplies(startedIn: 1, epoch: 1, startedGen: 5, gen: 6),
          "an answer is used only under the computer and the agent it was asked under")
    check(Board.dmPinReadTag("\"t1\"", pinApplied: true) == "\"t1\"" && Board.dmPinReadTag("\"t1\"", pinApplied: false) == nil
          && Board.dmPinReadTag(nil, pinApplied: true) == nil,
          "a read whose pin was turned away keeps no ETag, so the next read takes the whole body and its pin")
    check(chatView.contains("            let pinApplied = Board.roomPinsReadApplies(read: mine, changedAt: dmPinChangedAt)\n            if pinApplied { applyPin(fresh.pinned) }\n")
          && chatView.contains("if !small { fullRead = true; threadTag = Board.dmPinReadTag(tag, pinApplied: pinApplied); windowReadShown = mine }")
          && !chatView.contains("fullRead = true; threadTag = tag;"),
          "the conversation's read keeps the tag only of a read whose pin it used")
    check(chatView.contains("    private func applyPin(_ p: Board.DMPin?) {\n        let a = Board.dmPinApply(shown: dmPin, incoming: p, undoToken: dmPinUndo?.token, undoBusy: dmPinUndoBusy)\n        if a.endsUndo { dmPinUndo = nil }\n        guard a.changed else { return }\n        if a.closes { dmPinOpen = false }\n        dmPin = a.pin\n        if dmPinOpen, let now = a.pin { readWholeIfCut(now) }\n    }\n")
          && chatView.contains("    private func expireUndo(_ token: Int, after seconds: TimeInterval) {\n        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {\n            switch Board.dmUndoDeadline(token: token, current: dmPinUndo?.token, busy: dmPinUndoBusy) {\n            case .gone: return\n            case .wait: expireUndo(token, after: 0.25)\n            case .expire: dmPinUndo = nil\n            }\n        }\n    }\n")
          && chatView.contains("guard Board.dmUnpinOffersUndo(shown: dmPin, unpinned: p) else { pinChanged(); return }")
          && chatView.contains("switch Board.dmUndoDeadline(token: token, current: dmPinUndo?.token, busy: dmPinUndoBusy)")
          && !chatView.contains("dmPinUndoBusy != u.token { dmPinUndo = nil }"),
          "ChatView applies those rules rather than deciding them itself")
    // VoiceOver focus waits for its button (kosmos#11146): the whole of each focus function, and each button's modifiers
    // down to its appear and disappear, so a guard dropped, a clear moved or a hook put on another view fails here.
    check(chatView.contains("    private func wantPinFocus(_ f: PinFocus) {\n        if Self.sampleNoPinFocus { return }\n        pinFocus = nil\n        pinFocusWanted = f\n        pinFocusToken &+= 1\n        let token = pinFocusToken\n        if (pinDrawn[f] ?? 0) > 0 { setPinFocusSoon(f) }\n        DispatchQueue.main.asyncAfter(deadline: .now() + Board.dmPinFocusWindow) { if pinFocusToken == token { pinFocusWanted = nil } }\n    }\n")
          && chatView.contains("    private func pinShown(_ f: PinFocus) {\n        pinDrawn[f, default: 0] += 1\n        guard pinFocusWanted == f else { return }\n        pinFocus = nil   // a rebuilt copy: the value may already be f, and setting an equal value moves nothing\n        setPinFocusSoon(f)\n    }\n")
          && chatView.contains("    private func pinGone(_ f: PinFocus) { pinDrawn[f] = max(0, (pinDrawn[f] ?? 0) - 1) }\n")
          && chatView.contains("    private func setPinFocusSoon(_ f: PinFocus) {\n        let token = pinFocusToken\n        DispatchQueue.main.asyncAfter(deadline: .now() + Board.dmPinFocusSet) {\n            guard pinFocusToken == token, pinFocusWanted == f else { return }\n            pinFocus = f\n            #if DEBUG\n            if Self.samplePinFocusReport { samplePinFocusLog.append(\"set \\(f)\") }\n            #endif\n        }\n    }\n")
          // kosmos#11146: the control flag reads false outside Debug, so a release build always asks for the focus.
          && chatView.contains("    #else\n    static let sampleNoPinFocus = false\n    #endif\n")
          && chatView.contains("                        .accessibilityLabel(\"Undo unpin the current decision\")   // the board's aria-label\n                        .accessibilityFocused($pinFocus, equals: .undo)\n                        .onAppear { pinShown(.undo) }\n                        .onDisappear { pinGone(.undo) }\n")
          && chatView.contains("                        .accessibilityLabel(\"Unpin the current decision\")   // the board's aria-label\n                        .accessibilityFocused($pinFocus, equals: .unpin)\n                        .onAppear { pinShown(.unpin) }\n                        .onDisappear { pinGone(.unpin) }\n")
          && chatView.contains("pinFocusWanted = nil; pinFocusToken &+= 1; pinFocus = nil")
          && chatView.contains("wantPinFocus(.undo)") && chatView.contains("wantPinFocus(.unpin)")
          && !chatView.contains("DispatchQueue.main.async { pinFocus = .undo }") && !chatView.contains("DispatchQueue.main.async { pinFocus = .unpin }"),
          "focus goes to Undo after an Unpin, and to Unpin after an Undo, on each drawn copy while the request stands; an unused request is dropped")
    // kosmos#11146: the chat's body never reads the focus state itself. An onChange on it made the end-pull UI checks time
    // out reading the screen on three CI runs, while every other branch passed them.
    check(!chatView.contains("onChange(of: pinFocus)") && chatView.contains("@AccessibilityFocusState private var pinFocus: PinFocus?"),
          "the chat's body does not watch the VoiceOver focus state")
    // Mona Lisa's ruling on PR #11160: open, the words get 4 pt above and below, inside the line's 44 pt minimum (before the
    // frame), so a single line is unchanged and only wrapped words get the room.
    check(chatView.contains(".multilineTextAlignment(.leading)\n                        // Open, 4 pt above and below the words")
          && chatView.contains("                        .padding(.vertical, dmPinOpen ? 4 : 0)\n                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)"),
          "the open strip gives wrapped words 4 pt above and below, and leaves one line where it was")
    check(Board.dmPinFocusSet > 0 && Board.dmPinFocusSet * 10 <= Board.dmPinFocusWindow, "focus is set after its clear, well inside the request's window (a tenth of it at most)")
}
// kosmos#11267: the files one full-screen viewer swipes through, its "3 of 6", and the order the rest are fetched in.
do {
    func f(_ id: String, _ name: String, _ type: String, gone: String? = nil) -> Board.Attachment {
        var a = Board.Attachment(id: id, name: name, type: type, size: 1, kind: type.hasPrefix("image/") ? "image" : "other",
                                 url: "/api/attachment/" + id, preview: nil)
        a.gone = gone
        return a
    }
    let p1 = f("1", "one.jpg", "image/jpeg"), p2 = f("2", "two.png", "image/png"), pdf = f("3", "deck.pdf", "application/pdf")
    let page = f("4", "site.html", "text/html"), lost = f("5", "lost.jpg", "image/jpeg", gone: "removed"), p3 = f("6", "three.heic", "image/heic")
    let msg = [p1, page, p2, lost, pdf, p3]
    let s = Board.swipeFiles(msg, tapped: pdf)
    check(s?.files.map(\.id) == ["1", "2", "3", "6"] && s?.start == 2,
          "pictures and other Quick Look files swipe in the message's order; a web page and a file the Mac lost are left out")
    check(Board.swipeFiles(msg, tapped: page) == nil && Board.swipeFiles(msg, tapped: lost) == nil,
          "a web page, or a lost file, opens alone as before (never into the swipe)")
    check(Board.swipeFiles([p1, page], tapped: p1) == nil && Board.swipeFiles([p1], tapped: p1) == nil,
          "with nothing else to swipe to, the file opens alone")
    check(Board.swipeFiles([p1, p2, p1], tapped: p1)?.files.map(\.id) == ["1", "2"] && Board.swipeFiles([p1, p2, p1], tapped: p1)?.start == 0,
          "a file the message names twice is swiped once, at its first place")
    check(Board.swipeFiles([p1, p2], tapped: p2)?.start == 1, "the control: it starts at the one tapped, not the first")
    check(Board.swipePlace(2, of: 6) == "3 of 6" && Board.swipePlace(0, of: 2) == "1 of 2", "the viewer's place counts from one")
    check(Board.swipeFetchOrder(start: 2, count: 6) == [3, 1, 4, 0, 5] && Board.swipeFetchOrder(start: 0, count: 3) == [1, 2]
          && Board.swipeFetchOrder(start: 3, count: 4) == [2, 1, 0],
          "the rest are fetched nearest first, the next before the one before at each distance, each once, never the tapped one")
    check(Board.swipeFetchOrder(start: 0, count: 1) == [] && Board.swipeFetchOrder(start: 5, count: 3) == [] && Board.swipeFetchOrder(start: 0, count: 0) == [],
          "nothing to fetch for one file or a place outside the list")
}
print(failed == 0 ? "VERDICT: PASS \(passed)/\(passed + failed)" : "VERDICT: FAIL \(failed) of \(passed + failed)")
exit(failed == 0 ? 0 : 1)
