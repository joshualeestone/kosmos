// Kosmos native app (#677) -- the compiled binary tools/build-kosmos-bundle.sh
// stages at app/bin/kosmos-app and install/setup.sh's build_app_bundle()
// places at Contents/MacOS/Kosmos, replacing the old bash-heredoc launcher.
//
// Phase 1 (done): the AppKit lifecycle mechanics (window, WKWebView, stay-
// running-on-close, the quit dialog) proven against a real running board.
//
// Phase 2 (done): the board-resolution and starting logic, reusing
// `bin/kosmos start`'s existing health-check-and-start-if-needed rather
// than reimplementing it -- this file stays DUMB about how a board comes
// up (retries, pidfiles, log tails, the "another process already owns
// this port" refusal) and only knows how to run that command and read
// its exit code, matching the app's whole reuse philosophy: the board
// itself is unchanged, this is a window pointed at it.
//
// Phase 3 (this pass): installer integration. build_app_bundle() writes
// Contents/Resources/kosmos-install.json per install (KosmosInstallConfig
// below reads it); the binary itself is identical across every install and
// carries no baked values. See .claude/plans/native-app-677.md for why
// ownership-proof (bundle_is_ours in install/setup.sh) had to move off the
// executable and onto that config file for this to be safe to ship.
//
// For local iteration, run directly:
//   swiftc main.swift -o kosmos-app-prototype && ./kosmos-app-prototype
//
// Env overrides for testing (mirror the real launcher's own contract):
//   KOSMOS_HOME   where the install lives (default ~/.local/share/kosmos)
//   KOSMOS_PORT   the board's port (default 16180 for uid 501, a
//                 uid-derived value 16181-20179 for any other account --
//                 see kosmosDefaultPort() below)
//   KOSMOS_APP_CONFIG   path to a kosmos-install.json to read instead of
//                       the account's own Library copy and the bundle's
//                       Contents/Resources copy (testing only). #5896:
//                       it replaces every other source, so it keeps a
//                       sandboxed launch off the account's own Library copy.
//   KOSMOS_APP_TEST_HOME   stands in for NSHomeDirectory() in the #664
//                       different-account fallback lookup (testing only --
//                       NSHomeDirectory() does not honor $HOME, so this is
//                       the only way to simulate a different account
//                       without a second real macOS account). #5896: it
//                       also picks whose Library the install config is
//                       read from, ahead of AGENT_WORKFORCE_HOME.

import Cocoa
import os                    // kosmos#9901: logToSystem marks its line public, so a person's Mac can read it
import WebKit
import Network
import ApplicationServices  // #2125 slice 3: AXIsProcessTrusted / AXIsProcessTrustedWithOptions
import UserNotifications    // #3996: whether the person turned Kosmos's badges off
import Speech               // #4409: dictation, on-device only
import AVFoundation         // #4409: the microphone, while the mic button is on
import IOKit.pwr_mgt         // kosmos#10116: a call, video or presentation keeps the display awake
import CoreAudio             // kosmos#10116: a microphone in use by any app
import CryptoKit             // kosmos#6589: SHA-256 of a certificate's key, to compare with what the computer vouches for

// MARK: - Install-time configuration
//
// The CURRENT bash launcher gets $KOSMOS_HOME/$owner_uid/$PORT baked in via
// heredoc string substitution at install time (install/setup.sh
// build_app_bundle). A compiled binary can't be re-baked that way without
// recompiling per install, and compiling on the user's own Mac is exactly
// the kind of surprise install/kosmos's own comments rule out (it can
// trigger an Xcode command-line-tools dialog). So: this binary is
// pre-built once, the same shape as the already-shipped Rust connector
// (kosmos-tunnel), and reads its install-time values from a small JSON
// file build_app_bundle will write into Contents/Resources/ (phase 3;
// not wired yet -- this struct and its fallback path are ready for it).
struct KosmosInstallConfig: Codable {
    let kosmosHome: String
    let ownerUid: UInt32
    let port: Int

    static func load() -> KosmosInstallConfig? {
        let env = ProcessInfo.processInfo.environment
        return load(from: installConfigCandidates(env: env, home: NSHomeDirectory(), resourcePath: Bundle.main.resourcePath),
                    uid: UInt32(getuid()))
    }

    /// The LAST candidate is the bundle's copy whenever there is more than one (installConfigCandidates). Order:
    /// a bundle copy that is THIS account's own (ownerUid == uid); else the first config whose install is usable (its
    /// bin/kosmos is executable, the #664 test); else the bundle's copy, then whatever else reads. Pinned by the "disk"
    /// rows of --kosmos-app-mode-selftest.
    static func load(from paths: [String], uid: UInt32,
                     isInstalled: (String) -> Bool = { FileManager.default.isExecutableFile(atPath: $0 + "/bin/kosmos") })
        -> KosmosInstallConfig? {
        let read = paths.map { path -> KosmosInstallConfig? in
            guard let data = FileManager.default.contents(atPath: path) else { return nil }
            return try? JSONDecoder().decode(KosmosInstallConfig.self, from: data)
        }
        if let last = read.last, let bundled = last, bundled.ownerUid == uid { return bundled }
        let decoded = read.compactMap { $0 }
        return decoded.first { isInstalled($0.kosmosHome) } ?? decoded.last
    }
}

/// #5896: where this account's install config is read from: the account's own file, then the bundle's copy (always
/// LAST; KosmosInstallConfig.load prefers it when it is this account's own). PURE, for --kosmos-app-mode-selftest.
/// A notarized, sealed Kosmos.app cannot be written to after it is signed, so the installer writes the config into
/// the RUNNING account's own Library (install/setup.sh write_install_config); the bundle's copy is what installs made
/// before that still carry. KOSMOS_APP_CONFIG names one file outright (tests).
let installConfigDirName = "com.chaoskosmos.kosmos"
func installConfigCandidates(env: [String: String], home: String, resourcePath: String?) -> [String] {
    if let only = env["KOSMOS_APP_CONFIG"] { return [only] }
    // The installer writes under ${AGENT_WORKFORCE_HOME:-$HOME} (install/setup.sh INSTALL_CONFIG_DIR).
    let set = { (k: String) in env[k].flatMap { $0.isEmpty ? nil : $0 } }
    let base = set("KOSMOS_APP_TEST_HOME") ?? set("AGENT_WORKFORCE_HOME") ?? home
    var out = [base + "/Library/Application Support/" + installConfigDirName + "/kosmos-install.json"]
    if let r = resourcePath { out.append(r + "/kosmos-install.json") }
    return out
}

// MARK: - Resolving which install to open (#664: another account clicked
// the shared /Applications icon)
//
// The bash launcher compares the CLICKING account's uid against the
// baked owner_uid; a mismatch means someone else's icon. It then checks
// whether the clicking account has ITS OWN install at the well-known
// default home, and opens that if so -- never assumes, never guesses. In
// Swift, `getuid()` and NSHomeDirectory() are already resolved against
// the REAL running identity (not an inherited, spoofable $HOME the way
// the bash version reads it), so this is if anything more robust than
// the shape it replaces, not just a port of it.
struct ResolvedInstall {
    let kosmosHome: String
    let port: Int
    // Wording parity with the bash launcher it replaces (#677 phase 3):
    // bash's own dialog says "your Kosmos" ONLY in the one branch below
    // where a different account is opening ITS OWN install, and the
    // generic "Kosmos" everywhere else, including a same-account
    // KOSMOS_HOME override. loadBoard() reads this to pick the wording.
    let isOwnAccount: Bool
}

enum InstallResolutionError: Error {
    case noOwnInstallForOtherUser
}

// 🔑 #910: PER ACCOUNT, NOT ONE VALUE FOR EVERY macOS USER ON THIS
// MACHINE. Every account defaulting to the identical port was the entire
// reason a second macOS account's Kosmos loaded the first account's real
// agents: 127.0.0.1 is machine-wide, so `install/kosmos`'s `healthy()`
// always found account A's board first and account B's install never
// needed a board of its own. Same formula as install/kosmos,
// install/setup.sh, and install/pkg-scripts/postinstall -- must move
// together, now four computing sites (server.js consumes an
// already-resolved port and never computes this formula itself). uid 501
// (the Setup Assistant's first created
// user account on every personal or family Mac -- macOS reserves
// anything below 500 for system accounts) is pinned to the LITERAL
// unchanged value: every real install today is hardcoded to exactly
// this, so the single most common Kosmos install on this planet changes
// zero observable bytes. Every other uid gets a deterministic, stable
// alternate -- `+1` on the modulo so it can never itself land back on
// 16180 by coincidence (uid % 4000 alone can be exactly 0). No probing,
// no persisted state: a pure function of the account's own uid.
func kosmosDefaultPort(uid: uid_t) -> Int {
    if uid == 501 { return 16180 }
    return 16180 + 1 + Int(uid % 3999)
}

// #965: the Reload decision as a pure function of the three observable
// facts, so the state machine is machine-checkable (the
// --kosmos-app-reload-decision-selftest hatch at the bottom prints the
// whole eight-row table) instead of living only inside an @objc method
// nothing outside a window server can call.
enum ReloadDecision: String {
    case ignore      // a board start is already in flight; drop (and beep)
    case reload      // a committed, un-failed page: plain page reload
    case startBoard  // no healthy page: re-run the resolve-and-start path
}

// Deliberately NOT an input: "a page load is in flight". A press landing in
// the ms-wide window between the start resolving and the first commit takes
// .startBoard while a healthy load is about to land -- costing one redundant
// `kosmos start` (its already-running path is a fast health-check) and a
// duplicate load whose superseded -999 the failure handler treats as benign.
// Accepted: a fourth input to guard a self-limiting cost buys complexity,
// not correctness.
func reloadDecision(startInFlight: Bool, hasCommittedPage: Bool, lastLoadFailed: Bool) -> ReloadDecision {
    if startInFlight { return .ignore }
    if hasCommittedPage && !lastLoadFailed { return .reload }
    return .startBoard
}

func resolveInstall(config: KosmosInstallConfig?) throws -> ResolvedInstall {
    // Test-only seam: NSHomeDirectory() reads the REAL account's passwd
    // record and does NOT honor an overridden $HOME (confirmed empirically
    // -- unlike the bash launcher it replaces, which read bash's own $HOME
    // variable directly). A genuinely different macOS account clicking the
    // shared icon gets ITS OWN true home this same way, with no override
    // needed -- this seam exists only so a test harness can simulate that
    // without provisioning a second real account.
    let realHome = testHomeOverride() ?? NSHomeDirectory()
    let defaultHome = realHome + "/.local/share/kosmos"
    // An explicit KOSMOS_HOME in the environment names the copy to open
    // outright (a self-host layout, or a harness pointing at a disposable
    // tree) -- same override contract as the bash launcher and `kosmos`
    // itself, checked FIRST so it can never be second-guessed by the
    // uid comparison below. Bash applies the same override for the
    // OWNING account too (its own top-level `KOSMOS_HOME:-baked`), always
    // with the generic wording -- so this branch is "own account" unless
    // a baked config says otherwise.
    if let overrideHome = ProcessInfo.processInfo.environment["KOSMOS_HOME"] {
        let port = ProcessInfo.processInfo.environment["KOSMOS_PORT"].flatMap { Int($0) }
            ?? config?.port ?? kosmosDefaultPort(uid: getuid())
        let isOwnAccount = config == nil || getuid() == config!.ownerUid
        return ResolvedInstall(kosmosHome: overrideHome, port: port, isOwnAccount: isOwnAccount)
    }
    guard let config else {
        // No baked config and no override: fall back to the well-known
        // default, same as a bare `kosmos` invocation would.
        let port = ProcessInfo.processInfo.environment["KOSMOS_PORT"].flatMap { Int($0) } ?? kosmosDefaultPort(uid: getuid())
        return ResolvedInstall(kosmosHome: defaultHome, port: port, isOwnAccount: true)
    }
    if getuid() == config.ownerUid {
        return ResolvedInstall(kosmosHome: config.kosmosHome, port: config.port, isOwnAccount: true)
    }
    // A different account clicked the shared icon (#664). If THEY have
    // their own install at the default home, open that -- never the
    // installing account's private tree. #910: never the INSTALLING
    // account's baked port either -- that is `config.port`, a value THIS
    // account chose, not necessarily the well-known default. THEIR port
    // is their own uid's derived value, same formula as their own
    // `kosmos start` would compute.
    let ownKosmosBin = defaultHome + "/bin/kosmos"
    if FileManager.default.isExecutableFile(atPath: ownKosmosBin) {
        logLine("resolveInstall: uid \(getuid()) != owner \(config.ownerUid), opening own install at \(defaultHome)")
        return ResolvedInstall(kosmosHome: defaultHome, port: kosmosDefaultPort(uid: getuid()), isOwnAccount: false)
    }
    throw InstallResolutionError.noOwnInstallForOtherUser
}

// MARK: - #4356: whether this computer runs agents, or connects to agents on another computer
//
// Josh chose one app with a first-screen choice (#4356, option A). The choice is stored per
// computer, in the install (KOSMOS_HOME), not per Kosmos instance: the instances of #1852 share one
// install, and the installer and the updater read this same file (install/setup.sh) so an update
// never starts a board on a computer that connects elsewhere. One word:
//   (no file)  never chosen: a fresh install (asked), or an install from before #4356 (an update of
//              one whose first run is done records `run`, install/setup.sh, so it is not asked).
//   run        this computer runs agents.
//   connect    this computer opens Kosmos Plus sign-in, and never starts its own board.
//   both       runs agents, as run does (the app, the installer and updates treat it as run), and
//              first run ends at Kosmos Plus sign-in (Josh's third button, 10:31 on the card).
//   anything else, or a file that cannot be read: UNREADABLE. The app asks again (the first screen);
//   it never quietly becomes one of the three. The app starts the board at launch so its page can
//   ask; the installer, which cannot ask, does not start it (an update's pause stops it), and an
//   answer of run or both starts it again if an update stopped it meanwhile (ensureBoardRunning).
enum ComputerMode: String {
    case unset, run, connect, both, unreadable
}

/* 🚦 KOSMOS_FIRSTRUN_CHOICE: the release switch for the whole of #4356 (Liu Kang m2647). OFF, first
   run is exactly today's: the app never asks, never reads a choice, never connects, so nothing
   below this line changes a Mac. ON, the full three-button screen Josh approved. It was held off
   until a connect Mac could update itself; #4382 (startUpdateLooks: `kosmos update --if-newer` at
   launch and daily, with no board) is what turns it on. Windows keeps its own switch
   (KosmosLauncher.cs FirstRunChoice) off until a connect Windows computer can update (#4381). */
let kosmosFirstRunChoice = true

func computerModePath(kosmosHome: String) -> String { kosmosHome + "/mode" }

/// PURE, so --kosmos-app-mode-selftest can drive it. nil is "no file". Trailing newlines are
/// dropped and nothing else, which is what the installer's `$(cat ...)` does, so the app and the
/// installer never read the same bytes two ways.
func computerMode(fromFile data: Data?) -> ComputerMode {
    guard let data else { return .unset }
    guard var text = String(data: data, encoding: .utf8) else { return .unreadable }
    while text.hasSuffix("\n") { text.removeLast() }
    switch text {
    case "run": return .run
    case "connect": return .connect
    case "both": return .both
    default: return .unreadable
    }
}

func readComputerMode(kosmosHome: String) -> ComputerMode {
    do {
        return computerMode(fromFile: try Data(contentsOf: URL(fileURLWithPath: computerModePath(kosmosHome: kosmosHome))))
    } catch {
        let ns = error as NSError
        if ns.domain == NSCocoaErrorDomain && ns.code == NSFileReadNoSuchFileError { return .unset }
        logLine("#4356: could not read \(computerModePath(kosmosHome: kosmosHome)): \(error.localizedDescription)")
        return .unreadable
    }
}

/// Only the three real choices can be written. Atomic, so a reader never sees half a word.
func writeComputerMode(_ mode: ComputerMode, kosmosHome: String) -> Bool {
    guard mode == .run || mode == .connect || mode == .both else { return false }
    do {
        try Data((mode.rawValue + "\n").utf8).write(to: URL(fileURLWithPath: computerModePath(kosmosHome: kosmosHome)), options: .atomic)
        return true
    } catch {
        logLine("#4356: could not save this computer's choice (\(mode.rawValue)): \(error.localizedDescription)")
        return false
    }
}

/* #4356: where a connect computer goes. The same origin the phone apps load (#2854): Kosmos Plus
   sign-in, which after sign-in hands the person on to their Mac's board at <name>.kosmosplus.com
   with a short token (#3837), and which also takes Sub-Zero's ?open=<address> for slice 2. */
let kosmosPlusSignIn = URL(string: "https://login.kosmosplus.com/")!

enum ConnectLink: String {
    case inApp, browser, block
}

/// Kosmos Plus itself or one of the person's computers, over https: the plain host, no user part,
/// no port but 443. A computer is one label directly under kosmosplus.com, never login itself, by
/// the iOS app's own rule (ios/Kosmos/ShellLogic.swift isOurs, PushBridgeLogic.swift isMacHost and
/// isHostLabel): 1 to 63 of a-z, 0-9 and "-", no "-" at either end, and no "xn--" (punycode
/// lookalikes are refused on purpose). A copy, not shared code: the selftest rows pin it.
func isKosmosPlusURL(_ url: URL) -> Bool {
    guard url.scheme?.lowercased() == "https", let host = url.host?.lowercased(), !host.isEmpty,
          url.user == nil, url.password == nil, url.port == nil || url.port == 443,
          host.unicodeScalars.allSatisfy({ $0.isASCII })
    else { return false }
    let coordinator = kosmosPlusSignIn.host!
    if host == coordinator { return true }
    // The computers live one label under the sign-in host's parent ("login.kosmosplus.com" gives
    // "kosmosplus.com"), derived as iOS derives it (relayDomain), so moving the sign-in moves both.
    let labels = coordinator.split(separator: ".")
    guard labels.count >= 3 else { return false }
    let suffix = "." + labels.dropFirst().joined(separator: ".")
    guard host.hasSuffix(suffix) else { return false }
    let label = String(host.dropLast(suffix.count))
    guard (1...63).contains(label.count), label.first != "-", label.last != "-", !label.hasPrefix("xn--")
    else { return false }
    return label.unicodeScalars.allSatisfy {
        ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-"
    }
}

/// kosmos#6589 (S-7c): the SHA-256 of a P-256 key's SubjectPublicKeyInfo, lowercase hex, from the key's X9.63 point
/// (what SecKeyCopyExternalRepresentation gives for an EC public key: 0x04, then 64 bytes). It is the same hash a
/// computer vouches for (kosmos-relay ctwatch::key_hash, over rcgen's DER). PURE, for --kosmos-app-mode-selftest.
/// nil for any other key: every computer's TLS key is P-256, so another shape can never match what one vouches for.
func p256SpkiSha256Hex(point: Data) -> String? {
    guard point.count == 65, point.first == 0x04 else { return nil }
    // SEQUENCE { SEQUENCE { id-ecPublicKey, prime256v1 }, BIT STRING (no unused bits) } before the point.
    let prefix: [UInt8] = [0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
                           0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00]
    return SHA256.hash(data: Data(prefix) + point).map { String(format: "%02x", $0) }.joined()
}

/// kosmos#6589: what to do with another computer's certificate, from what this computer's board says it vouches
/// for (`state`, `keys`: GET /api/remote/tls-pin) and the hash of the key the certificate carries (`leaf`). PURE, for
/// --kosmos-app-mode-selftest.
/// - pinned: the certificate's key must be one it vouches for; otherwise ask once more past the board's 5-minute
///   cache (a renewal), and refuse if it still does not match.
/// - required: ask once more (a passing failure is not cached), then refuse.
/// - none, or no answer from this computer's own board: ordinary checking only. A ticket into another computer is
///   made only by this computer's board, so with no board answering, no ticket is at risk.
enum TlsPinDecision: String { case allow, refuse, askFresh, ordinary }
func tlsPinDecision(state: String?, keys: [String], leaf: String?, fresh: Bool) -> TlsPinDecision {
    switch state {
    case "pinned":
        if let leaf, keys.contains(leaf) { return .allow }
        return fresh ? .refuse : .askFresh
    case "none", nil:
        return .ordinary
    default:
        // Review 8: "required", or any answer this app does not know, is never ordinary checking.
        return fresh ? .refuse : .askFresh
    }
}

/// kosmos#6589: the hash of the key a certificate chain's leaf carries, as p256SpkiSha256Hex gives it. Driven by
/// --kosmos-app-mode-selftest with a real certificate.
func tlsLeafKeyHash(_ trust: SecTrust) -> String? {
    // Review 11: the leaf at index 0, read WITHOUT evaluating the trust. SecTrustCopyCertificateChain evaluates it on
    // the calling thread (measured: 3 to 9 s on the main thread for a leaf naming unreachable issuer URLs, which the
    // party this check is against can serve). Deprecated since macOS 12, available at the 13.5 floor.
    guard SecTrustGetCertificateCount(trust) > 0, let cert = SecTrustGetCertificateAtIndex(trust, 0),
          let key = SecCertificateCopyKey(cert),
          let point = SecKeyCopyExternalRepresentation(key, nil) as Data? else { return nil }
    return p256SpkiSha256Hex(point: point)
}

/// #5169: PURE, for --kosmos-app-mode-selftest. The Kosmos+ SITE's OWN hosts only -- the sign-in
/// coordinator (login.kosmosplus.com) and the apex (kosmosplus.com), where signin.html is served and
/// starts the Stripe checkout hand-off by script. NOT a computer's board address (<name>.kosmosplus.com).
/// isKosmosPlusURL is true for BOTH the site and computer boards, so it must NOT decide the checkout
/// exception below: a connect computer's own board (josh.kosmosplus.com) would then count as a Kosmos+
/// page and a board page could script an unclicked foreign nav away -- which is the #5169 bug. Keyed to
/// the site, a board page (local 127.0.0.1 or a computer's kosmosplus.com address) stays blocked.
func isKosmosPlusSiteURL(_ url: URL?) -> Bool {
    guard let url = url, url.scheme?.lowercased() == "https",
          let host = url.host?.lowercased(), !host.isEmpty,
          url.user == nil, url.password == nil, url.port == nil || url.port == 443,
          host.unicodeScalars.allSatisfy({ $0.isASCII })
    else { return false }
    let coordinator = kosmosPlusSignIn.host!
    if host == coordinator { return true }
    let labels = coordinator.split(separator: ".")
    guard labels.count >= 2 else { return false }
    return host == labels.dropFirst().joined(separator: ".")   // "login.kosmosplus.com" -> apex "kosmosplus.com"
}

/// PURE, for --kosmos-app-mode-selftest. The main-frame navigation policy for EVERY computer that has
/// chosen a mode -- connect, run AND both (#5169: a run/both computer runs its own board in this window
/// too, and before this its main frame allowed every navigation, so a foreign link or redirect could
/// replace the board). Kosmos Plus and the person's computers stay in the window; this computer's own
/// local board (`board`, the host:port it serves) stays in the window; any other https site opens in the
/// browser ONLY from a click, and an UNCLICKED foreign navigation (a redirect or script nav) is refused
/// outright; plain http only from a click, and then in the browser; mail, phone and text links only from
/// a click; about:blank for the page's own use; every other scheme refused. So another site can never
/// REPLACE the window's page with a fake Kosmos screen. This decides main-frame navigations only: a frame
/// inside a Kosmos Plus page is that page's to choose (as on iOS, which adds an https-only rule for frames;
/// not ported here).
func connectLinkDecision(for url: URL, clicked: Bool, board: (host: String, port: Int)? = nil, fromKosmosPlusPage: Bool = false) -> ConnectLink {
    // #5169: a run/both computer runs its OWN board at a local host:port (badgeOrigin). That host is not a
    // Kosmos+ one, so without this it would fall to the rules below and be refused or opened in the browser --
    // the board replacing itself in its own window. A connect computer's board is a kosmosplus.com host, kept
    // in-app by isKosmosPlusURL below, so this only ever ADDS the local-board case; it never changes connect.
    if let board = board, url.user == nil, url.password == nil,
       let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
       let host = url.host?.lowercased(),
       host == board.host.lowercased(), (url.port ?? (scheme == "https" ? 443 : 80)) == board.port {
        return .inApp
    }
    switch url.scheme?.lowercased() ?? "" {
    case "https":
        if isKosmosPlusURL(url) { return .inApp }
        guard let host = url.host, !host.isEmpty else { return .block }
        // #5169: an UNCLICKED foreign https (a redirect or script nav) is refused, so a BOARD page cannot
        // replace itself or script-pop the browser. EXCEPTION: the Kosmos+ SITE (not a computer board,
        // fromKosmosPlusPage) legitimately hands off to foreign checkout by script (signin.html ->
        // checkout.stripe.com); that must still open in the browser or nobody can buy Kosmos+ in the Mac app.
        return (clicked || fromKosmosPlusPage) ? .browser : .block
    case "http":
        guard let host = url.host, !host.isEmpty else { return .block }
        return clicked ? .browser : .block
    case "mailto", "tel", "sms":
        return clicked ? .browser : .block
    case "about":
        return url.absoluteString == "about:blank" ? .inApp : .block
    default:
        return .block
    }
}

/// #5167: PURE, for --kosmos-app-mode-selftest. One of the two checks a saved download passes (the other
/// is isBoardPage): the file is from the page's own origin. Scheme, host and port must all match; a
/// missing port is the scheme's default, so `https://x.kosmosplus.com:443` is the same origin as
/// `https://x.kosmosplus.com`.
func isSameOriginDownload(_ target: URL, page: URL?) -> Bool {
    guard let page = page else { return false }
    func origin(_ u: URL) -> (String, String, Int)? {
        guard let scheme = u.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = u.host?.lowercased(), !host.isEmpty, u.user == nil
        else { return nil }
        return (scheme, host, u.port ?? (scheme == "https" ? 443 : 80))
    }
    guard let a = origin(target), let b = origin(page) else { return false }
    return a == b
}

/// kosmos#7952: PURE, for --kosmos-app-mode-selftest. Whether a download was asked for by the board page itself: its
/// main frame, at the page's own origin. A frame inside the page (another site's, or a sandboxed preview, whose origin
/// is opaque and has no scheme) is not the page. WebKit gives a default port as 0.
func downloadAskedByPage(frameIsMain: Bool, frameProtocol: String, frameHost: String, framePort: Int, page: URL?) -> Bool {
    guard frameIsMain, !frameProtocol.isEmpty, !frameHost.isEmpty else { return false }
    var c = URLComponents()
    c.scheme = frameProtocol
    c.host = frameHost
    if framePort > 0 { c.port = framePort }
    guard let frameURL = c.url else { return false }
    return isSameOriginDownload(frameURL, page: page)
}

/// kosmos#7952: PURE. The request this app starts for a board download the person allowed and the page itself asked
/// for (downloadAskedByPage, isSameOriginDownload): the page's own request, marked same-origin, so the Kosmos+ tunnel
/// presents the board's token. Only the one header is set; everything else is the page's request as WebKit made it.
func sameOriginDownloadRequest(_ asked: URLRequest) -> URLRequest {
    var r = asked
    r.setValue("same-origin", forHTTPHeaderField: "Sec-Fetch-Site")
    return r
}

/// #5167: the names the coordinator keeps for Kosmos+ itself, so a page under one is treated as a Kosmos+
/// service, not a board. A computer that held one of them before it was reserved keeps it, and is refused
/// here too. A COPY of RESERVED_NAMES in kosmos-relay coordinator/src/signin.rs (2026-10-03, c91521c1); add
/// a name there, add it here.
let kosmosPlusReservedLabels: Set<String> = [
    "www", "api", "app", "relay", "coordinator", "admin", "mail", "smtp", "mx", "ns", "ns1", "ns2", "dns",
    "status", "help", "support", "kosmos", "billing", "community", "docs", "forum", "blog", "news", "cdn", "static",
    "assets", "autodiscover", "autoconfig", "login", "log-in", "signin", "sign-in", "signup", "sign-up", "setup",
    "register", "auth", "account", "accounts", "checkout", "pay", "payment", "payments", "secure", "verify",
]

/// #5167 (2026-10-27): PURE, for --kosmos-app-mode-selftest. Whether a download refusal is put on screen: not while
/// any download alert or the Allow question is up; not within `window` seconds of the last refusal's OK, WHATEVER its
/// sentence (review 1: a page alternating two refusals otherwise put one up straight after every OK, and with a modal
/// up the menus are dead, so View > Reload and Quit were out of reach); and at most `perPage` of the SAME sentence on one
/// page (review 2: a page retrying on a timer otherwise put one up every window; review 3: per sentence, since the
/// board is one page for a whole session). Every refusal is logged either way. Accepted: a second click inside the
/// window, or past the page's limit for that sentence, looks like nothing on screen. The first was shown, so the person
/// has been told once, and the log still says why each time.
func refusalShouldShow(up: Bool, asking: Bool, lastAt: Date?, now: Date, window: TimeInterval,
                       shownThisPage: Int, perPage: Int) -> Bool {
    if up || asking || shownThisPage >= perPage { return false }
    if let lastAt = lastAt, now.timeIntervalSince(lastAt) < window { return false }
    return true
}

/// #5167: PURE, for --kosmos-app-mode-selftest. Whether the page on screen is a board this app may save
/// downloads from: a Kosmos+ computer (isKosmosPlusURL), or the board this app loaded (`board`, the
/// host and port it resolved; nil on a connect computer). A foreign site, or another local server, that
/// ends up in the window is neither, so it cannot save its own files.
func isBoardPage(_ page: URL?, board: (host: String, port: Int)?) -> Bool {
    guard let page = page else { return false }
    if isKosmosPlusURL(page) {
        let label = page.host?.lowercased().split(separator: ".").first.map(String.init) ?? ""
        return !kosmosPlusReservedLabels.contains(label)
    }
    return isOwnBoardPage(page, board: board)
}

/// #6411: PURE, for --kosmos-app-mode-selftest. Whether the page on screen is THIS app's own board: the host and
/// port it loaded (`board`; nil on a connect computer), not another computer reached through Kosmos+ (#6406).
/// Only there are the page's Settings this computer's. isBoardPage reads it for its own-board half.
func isOwnBoardPage(_ page: URL?, board: (host: String, port: Int)?) -> Bool {
    guard let page = page, let board = board, page.user == nil, let scheme = page.scheme?.lowercased(),
          scheme == "http" || scheme == "https", let host = page.host?.lowercased()
    else { return false }
    return host == board.host.lowercased() && (page.port ?? (scheme == "https" ? 443 : 80)) == board.port
}

/// kosmos#10049: PURE, for --kosmos-app-mode-selftest. Whether a host names THIS computer, in any spelling a web view
/// accepts: 127.<anything>, 0.0.0.0, localhost (with a label in front or a dot after), or an IPv6 literal (URL.host
/// gives one without its brackets, so a colon marks it). An IPv6 literal for somewhere else counts too: the board
/// window has no use for one, and the rule list below cannot tell them apart either.
func isThisComputerHost(_ host: String?) -> Bool {
    guard var h = host?.lowercased(), !h.isEmpty else { return false }
    if h.hasPrefix("["), h.hasSuffix("]") { h = String(h.dropFirst().dropLast()) }
    if h.contains(":") { return true }
    if h.hasSuffix(".") { h = String(h.dropLast()) }
    if h == "localhost" || h.hasSuffix(".localhost") || h == "0.0.0.0" { return true }
    let parts = h.split(separator: ".", omittingEmptySubsequences: false)
    return parts.count >= 2 && parts[0] == "127" && parts.allSatisfy { !$0.isEmpty && $0.allSatisfy(\.isNumber) }
}

/// kosmos#10049: PURE, for --kosmos-app-mode-selftest. Whether a load is to this computer but NOT to the board this
/// app loaded (`board`; nil on a connect computer, where no local address is the board's). Such a load is refused in
/// the board window, as the Windows window refuses it (#8909). A link the person clicks is not a load of the page's:
/// it opens in their browser (connectLinkDecision).
func isOtherLocalLoad(_ url: URL?, board: (host: String, port: Int)?) -> Bool {
    guard let url = url, isThisComputerHost(url.host) else { return false }
    return !isOwnBoardPage(url, board: board)
}

/// kosmos#10049: PURE, for --kosmos-app-mode-selftest. Whether a link activation counts as the person's own click
/// when it leads to another port on this computer. A page can "click" a link itself (a.click(), a made-up mouse
/// event) and the web view calls that a link activation too; it then reports no button, where a real click or key
/// press reports one (measured: 1 for both, 0 for the page's own). For any other address the answer is unchanged.
func isPersonsClick(linkActivated: Bool, buttonNumber: Int, otherLocal: Bool) -> Bool {
    linkActivated && (!otherLocal || buttonNumber != 0)
}

/// kosmos#10049: PURE, for --kosmos-app-mode-selftest. The content rules for the board window: every load to this
/// computer is refused, and then the board's own address is let through, only while the board itself is the page in
/// the window (so another computer's board shown here gets no way to this computer's). One rule per spelling: the
/// rule compiler takes no alternation. Each allows a `user@` part in front of the host, which the web view keeps in
/// the address it matches. `board` is let through only when it is a plain loopback address over http, which is
/// what the app loads; anything else (a board named as localhost, a ws:// address of the board's port) is refused.
/// These are rules on the TEXT of an address: some other name that resolves to this computer is not refused. The
/// board's cookie is kept for 127.0.0.1 alone, so a load by such a name does not carry it (as on Windows, #8909).
func localLoadRules(board: (host: String, port: Int)?) -> String {
    var rules = [
        #"{"trigger":{"url-filter":"^[a-z]+://([^/?#]*@)?127\\.[0-9.]+[:/]"},"action":{"type":"block"}}"#,
        #"{"trigger":{"url-filter":"^[a-z]+://([^/?#]*@)?0\\.0\\.0\\.0[:/]"},"action":{"type":"block"}}"#,
        #"{"trigger":{"url-filter":"^[a-z]+://([^/?#]*@)?([^/:@]*\\.)?localhost\\.?[:/]"},"action":{"type":"block"}}"#,
        #"{"trigger":{"url-filter":"^[a-z]+://([^/?#]*@)?\\[[0-9a-f:.]*\\][:/]"},"action":{"type":"block"}}"#,
    ]
    if let board = board, board.host == "127.0.0.1", (1...65535).contains(board.port) {
        let own = #"^http://127\\.0\\.0\\.1:"# + String(board.port) + "/"
        rules.append(#"{"trigger":{"url-filter":""# + own + #"","if-top-url":[""# + own + #""]},"action":{"type":"ignore-previous-rules"}}"#)
    }
    return "[" + rules.joined(separator: ",") + "]"
}

/// #6411: PURE, for --kosmos-app-mode-selftest. Whether the Settings on the page on screen are THIS computer's:
/// its own board (isOwnBoardPage), or its own Kosmos+ address (`ownPlusHost`, from ownKosmosPlusHost), which is
/// where another computer's switcher sends a person back to (#6406). Any other computer's address is not.
func isOwnSettingsPage(_ page: URL?, board: (host: String, port: Int)?, ownPlusHost: String?) -> Bool {
    if isOwnBoardPage(page, board: board) { return true }
    // isKosmosPlusURL holds the scheme, user, port and name rules for a Kosmos+ address; this adds only "its own".
    guard let page = page, let own = ownPlusHost?.lowercased(), isKosmosPlusURL(page),
          let host = page.host?.lowercased()
    else { return false }
    return host == own
}

/// #6411: PURE, for --kosmos-app-mode-selftest. Whether the window shows ANOTHER computer: a Kosmos+ computer
/// page (isBoardPage, which leaves out the Kosmos+ service sites) that is not this computer's own (isOwnSettingsPage).
/// Only then does View > Back to This Computer show.
func showsAnotherComputer(_ page: URL?, board: (host: String, port: Int)?, ownPlusHost: String?) -> Bool {
    guard let page = page, isKosmosPlusURL(page) else { return false }
    return isBoardPage(page, board: board) && !isOwnSettingsPage(page, board: board, ownPlusHost: ownPlusHost)
}

/// kosmos#10448: PURE, for --kosmos-app-mode-selftest. What the app tells another computer's page about the computer
/// the person is sitting at, as a script run when that page commits; nil when there is nothing to tell. The page
/// (web/index.html computersHomeHost) reads the window's home from sessionStorage under kosmos-home-computer, which
/// until now only a switch from this computer's own board filled in (#kfrom=). A window in connect mode starts on
/// Kosmos+ and never passes its own board, so there the far board could not say which row is the person's own.
/// - Only on another computer's page (showsAnotherComputer): never on this computer's own board, a Kosmos+ service
///   page or a foreign site. That rule knows a Kosmos+ computer's page, not whose computer it is: if the window ever
///   shows somebody else's, that page can read this computer's address (one host name; the app already keeps such a
///   page as the one to reopen, computerToRemember).
/// - Only an address of the shape a Kosmos+ computer has (isKosmosPlusURL: a-z, 0-9, "-" and dots), so the text put
///   between the quotes cannot end them. The page checks the shape again and only ever compares it with listed rows.
/// - The app's word replaces one a link carried (a kfrom is unsigned): the app knows where the person sits. The page
///   keeps a link's kfrom from a script far down its document, after a write made at the commit, so the app says it
///   again when the page has finished loading (tellHomeComputer), and when this computer's mode changes.
/// - Never a Kosmos+ service name (sign-in and the other reserved labels): those are no computer's address.
/// - `connect`: this computer runs no board now, so a click on its own row does NOT come home (#6585 applies to run
///   and both only) and would open an error page. kosmos-home-stays tells the page to leave an offline home a plain
///   row (computersHomeReturns); in run and both the mark is taken away again.
func homeComputerScript(page: URL?, board: (host: String, port: Int)?, ownPlusHost: String?, connect: Bool) -> String? {
    guard let own = ownPlusHost?.lowercased(), let ownURL = URL(string: "https://\(own)/"), ownURL.host == own,
          isKosmosPlusURL(ownURL), isBoardPage(ownURL, board: nil), showsAnotherComputer(page, board: board, ownPlusHost: own)
    else { return nil }
    let stays = connect ? "sessionStorage.setItem('kosmos-home-stays','1')" : "sessionStorage.removeItem('kosmos-home-stays')"
    return "try{sessionStorage.setItem('kosmos-home-computer','\(own)');\(stays)}catch(e){}"
}

/// kosmos#6585: PURE, for --kosmos-app-mode-selftest. Whether a navigation on another computer's page goes HOME
/// instead: the window is on another computer and the navigation leads to this computer's own Kosmos+ address. That
/// address is a sign-in in this window (Josh 2026-10-19 09:25: "when I tried to flip back to mine, I got the blue
/// login screen again"), because the other computer's board mints no ticket for a page seen through Kosmos+ (server.js
/// ticketCallerHere). Back to This Computer loads this computer's own board with no sign-in, so the navigation does
/// that. Any navigation, not only a click: the switcher reaches it through a script-made click (computersGo), and
/// going home loads nothing but this computer's own board.
func switchGoesHome(_ target: URL?, onAnotherComputer: Bool, ownPlusHost: String?) -> Bool {
    guard onAnotherComputer, let target = target, let own = ownPlusHost?.lowercased(),
          isKosmosPlusURL(target), let host = target.host?.lowercased()
    else { return false }
    return host == own
}

/// kosmos#8118: PURE, for --kosmos-app-mode-selftest. The computer to reopen at the next launch, for the page now on
/// screen: the HOST of another computer's page (showsAnotherComputer), lowercased, and nothing else (no path, no
/// fragment, so never a #kpt= ticket). nil when the window is home or on a page that is no computer. Only host
/// characters pass (letters, digits, dot, dash), so what is kept can never carry anything but a host.
func computerToRemember(_ page: URL?, board: (host: String, port: Int)?, ownPlusHost: String?) -> String? {
    guard showsAnotherComputer(page, board: board, ownPlusHost: ownPlusHost),
          let host = page?.host?.lowercased(), rememberableHost(host) else { return nil }
    return host
}

/// kosmos#8118: PURE. A kept host is used only if it is still a plain host: 1 to 253 of a-z, 0-9, dot and dash,
/// with a dot in it. A preference file someone edited by hand is read through this too.
func rememberableHost(_ h: String) -> Bool {
    guard !h.isEmpty, h.count <= 253, h.contains("."), !h.hasPrefix("."), !h.hasSuffix(".") else { return false }
    return h.unicodeScalars.allSatisfy { ($0 >= "a" && $0 <= "z") || ($0 >= "0" && $0 <= "9") || $0 == "." || $0 == "-" }
}

/// kosmos#8118 (review 2, 3): PURE, for --kosmos-app-mode-selftest. What a finished page load does to the kept host,
/// as one decision with rows, so the order of the rules is run rather than read. `awayHost` is computerToRemember's
/// answer for the page (nil at home); `onOwnBoard` is this computer's own board page; `asked` is whether this launch
/// has already asked for its one reopen.
enum ReopenStep: Equatable { case nothing, keep(String), forget, markAsked, forgetAndMarkAsked, ask(String) }
func reopenStep(mode: ComputerMode, awayHost: String?, onOwnBoard: Bool, asked: Bool, kept: String?) -> ReopenStep {
    if mode == .connect { return kept == nil ? .nothing : .forget }   // connect has no board of its own to come back to
    guard mode == .run || mode == .both else { return .nothing }      // unchosen: the first screen's question is showing
    if let h = awayHost { return .keep(h) }                           // on another computer: that one (and the reopen is settled)
    guard onOwnBoard else { return .nothing }                          // a sign-in or service page decides nothing
    if asked { return .nothing }                                       // home again after the ask: QUIT decides (round 3), not reloads
    guard let k = kept else { return .markAsked }
    return rememberableHost(k) ? .ask(k) : .forgetAndMarkAsked
}

/// kosmos#8118: PURE, for --kosmos-app-mode-selftest. What the page's answer to a reopen does to the kept host.
/// Round 3: what the window shows at QUIT decides what the next launch reopens (applicationWillTerminate), so an
/// answer forgets only what can never be reopened: not on the account, this computer, or a bad value (and an answer
/// nobody knows). Round 5: also forgotten at once when the person chose to stay (touched) or Kosmos+ is signed out or
/// remote access is off, so a crash or an update relaunch before the quit cannot bring it back. OPENING (a switch
/// under way) keeps the reopen outstanding until the other computer's page loads. A MISS (the computer asleep,
/// mid-update, on an older Kosmos, or the list slow or unreadable) keeps it outstanding too, so the next launch tries
/// again, but misses are counted across launches and REOPEN_MISS_LIMIT in a row forget it (reopenMissesForget), so a
/// computer that stays off does not toast at every launch for ever. A page with no reopen at all (a sign-in page on
/// the board's address) leaves the ask for the next load of the board, within REOPEN_RETRY_WINDOW_S of the ask.
/// Review 6: only the OTHER computer's own state is a miss (offline, updating, older Kosmos). When THIS computer
/// could not check (the list slow or unreadable, a script error), nothing is learned about the other one, so the
/// reopen stays outstanding and nothing is counted: a laptop offline for three launches keeps its choice.
enum ReopenAnswer { case opening, missed, notChecked, retryNextBoardLoad, forget }
func reopenAnswerKeeps(_ said: String) -> ReopenAnswer {
    switch said {
    case "opening", "busy": return .opening
    case "updating", "offline", "not-instant": return .missed
    case "slow", "unknown", "error": return .notChecked
    case "no-page-support": return .retryNextBoardLoad
    default: return .forget   // gone, home, bad, touched, signed-out, and anything new
    }
}

/// kosmos#8118 (review 5): PURE. Launches in a row whose reopen missed, after which the computer is forgotten.
let REOPEN_MISS_LIMIT = 3
func reopenMissesForget(_ misses: Int) -> Bool { misses >= REOPEN_MISS_LIMIT }
/// kosmos#8118 (review 6): PURE. The miss count after an answer. Only a miss counts; nothing here resets it except
/// a forget: the reset is the other computer's page LANDING (rememberOrReopenComputer's .keep), not a switch being
/// started, which can still fail and must not hide a computer that never opens.
func reopenMissesAfter(_ answer: ReopenAnswer, _ prior: Int) -> Int {
    switch answer {
    case .missed: return prior + 1
    case .forget: return 0
    case .opening, .notChecked, .retryNextBoardLoad: return prior
    }
}
/// kosmos#8118 (review 5, 6): a sign-in page's retry is taken only this soon after the ask, never hours later. PURE.
let REOPEN_RETRY_WINDOW_S: TimeInterval = 120
func reopenRetryAllowed(now: Date, until: Date?) -> Bool { until.map { now < $0 } ?? false }
/// kosmos#8125: PURE. The miss count at quit. A reopen that answered 'opening' but whose page never loaded (the list
/// said online, the ticket was made, then the load failed) is a miss too, counted when the launch ends; otherwise that
/// one path said "Going back to ..." at every launch, past REOPEN_MISS_LIMIT.
func quitMissesAfter(prior: Int, landingDue: Bool) -> Int { landingDue ? prior + 1 : prior }

/// kosmos#8118 (review 4): PURE, for --kosmos-app-mode-selftest. What a quit writes as the computer to reopen.
/// On another computer: that one. With no page on screen (the page process crashed): nothing is decided, so the
/// kept value stands (mid-switch the old page is still committed, so it counts as where the window is). At home with a reopen still outstanding (the person never chose home): the
/// kept value stands. At home otherwise: nothing, so the next launch opens here.
func quitKeeps(awayHost: String?, hasPage: Bool, reopenOutstanding: Bool, kept: String?) -> String? {
    if let h = awayHost { return h }
    if !hasPage || reopenOutstanding { return kept }
    return nil
}

/// #6411: what began a board start (loadBoard), which decides how its failure or hang says to try again.
/// launch: the app opening. reload: any start after a View > Reload (#965). backHome: View > Back to This Computer.
enum BoardStartOrigin: String { case launch, reload, backHome }

/// #6411: PURE, for --kosmos-app-mode-selftest. How to try a board start again, said once for the failure alert and
/// the watchdog. Cmd-R starts the board again only where Reload reaches loadBoard. A start from Back to This Computer
/// runs while the window still shows another computer, where Cmd-R usually just reloads that computer's page (only
/// if that reload's navigation fails does handleNavigationFailure fall through to loadBoard once, through
/// recoverOnReloadFailure, and start the board), so the way to try again is the same item.
func boardStartRetry(_ origin: BoardStartOrigin) -> String {
    origin == .backHome
        ? "choose View > Back to This Computer (Cmd-Shift-H) to try again"
        : "press Cmd-R (View > Reload) to try again"
}

/// #6411: PURE, for --kosmos-app-mode-selftest. What the "could not start" alert advises after it says what went
/// wrong. A launch suggests installing again; a press (Reload, #965) suggests trying again first, since a mid-session
/// failure can be a moment's port conflict or an upgrade window, then installing again if it keeps failing. A start
/// from Back to This Computer says the same, differing ONLY in the retry step (boardStartRetry): choose that item
/// again, not Cmd-R, which reloads the other computer. One string serves both, so they cannot drift. Which origin
/// to advise with is decided when the message is shown (boardStartAdviceOrigin).
func boardStartFailureRemedy(_ origin: BoardStartOrigin) -> String {
    let fixes = "usually fixes this: open installkosmos.com and click Download for macOS. Your agents and settings stay on this computer; installing again does not remove them."
    switch origin {
    case .launch: return "Installing it again \(fixes)"
    case .reload, .backHome: return "This can be temporary: click OK, then \(boardStartRetry(origin)). If it keeps failing, installing it again \(fixes)"
    }
}

/// #6411: PURE, for --kosmos-app-mode-selftest. The origin whose advice a failed or hung start gives, decided when
/// the alert or watchdog message is shown. "Choose Back to This Computer again" rests on the item still being shown:
/// after a failed start from it the window normally still shows the other computer (committedPageURL unchanged). When
/// it is not, the advice would point at a hidden item, so it is Reload's, which applies to the page on screen:
/// - the person moved to a page of this computer's own board: Cmd-R reloads it or starts the board; right.
/// - the address file now marks the page as this computer's own: Cmd-R reloads that page; harmless.
/// - the mode became connect: the start's RESULT is dropped (its completion returns before any alert), but
///   switchToConnect neither clears boardStartInFlight nor bumps boardStartGeneration, so a start still hung at
///   300 s still shows the watchdog alert, with Reload's advice (isOnAnotherComputer is false in connect). Older
///   behaviour, and barely reachable from this item; harmless.
/// - the page process ended (committedPageURL is nil): two steps, not one. Reasoned from WebKit behaviour, not
///   measured: the ended page keeps backForwardList.currentItem and loadBoard reset lastLoadFailed, so Cmd-R
///   reloads the OTHER computer's page, which brings View > Back to This Computer back, and choosing it then starts
///   the board. Kept so for a case this rare: a one-step answer needs a change to how a crashed page is handled.
/// Launch and Reload advice does not depend on the item.
func boardStartAdviceOrigin(_ origin: BoardStartOrigin, itemShown: Bool) -> BoardStartOrigin {
    origin == .backHome && !itemShown ? .reload : origin
}

/// #6411: this computer's own Kosmos+ address, as the board keeps it (engine/remote.js address(): `address` in
/// AGENT_WORKFORCE_TUNNEL_STATE when set, else the store's remote/ folder); nil when it has none. The override is
/// read from THIS app's environment, which a board started with it does not hand over (a test and development
/// setup): there the default file is read instead, so that setup's own Kosmos+ address may be refused, or another
/// install's address on the same account accepted. Read when asked, never cached: it appears when Kosmos+ is set up and goes when this computer is forgotten.
func ownKosmosPlusHost() -> String? {
    let env = ProcessInfo.processInfo.environment
    let file: URL?
    if let dir = env["AGENT_WORKFORCE_TUNNEL_STATE"], !dir.isEmpty {
        file = URL(fileURLWithPath: dir).appendingPathComponent("address")
    } else {
        file = storeFileURL("remote/address")
    }
    guard let f = file else { return nil }
    return ownPlusHostFrom(try? String(contentsOf: f, encoding: .utf8))
}

/// #6411: PURE, for --kosmos-app-mode-selftest. The host in the board's `address` file as written (a bare host,
/// perhaps with a newline): trimmed and lowercased, nil when there is no file or nothing in it.
func ownPlusHostFrom(_ raw: String?) -> String? {
    guard let raw = raw else { return nil }
    let host = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    return host.isEmpty ? nil : host
}

/// kosmos#7952: PURE. An agent's Download folder (the one route the board limits: ZIP_BUSY answers 429).
func isFolderDownload(_ url: URL?) -> Bool {
    let path = url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.percentEncodedPath } ?? ""
    let parts = path.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    return parts.count == 6 && parts[1] == "api" && parts[2] == "agent" && !parts[3].isEmpty && parts[4] == "files" && parts[5] == "download-folder"
}

/// #5167: PURE, for --kosmos-app-mode-selftest. Whether the board's page says a refusal of this download
/// itself: #5165's Files lists (kplusDownload) look at these two routes with ?check=1 and say the board's
/// own sentence, on any board. Nothing else (an attachment, say) is looked at by the page.
func pageSaysDownloadRefusal(_ url: URL?) -> Bool {
    let path = url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.percentEncodedPath } ?? ""   // an encoded / stays one part
    let parts = path.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    // ["", "api", "agent", <name>, "files", "download"] or ["", "api", "project", <id>, "file-download"]
    if parts.count == 6, parts[1] == "api", parts[2] == "agent", !parts[3].isEmpty, parts[4] == "files", parts[5] == "download" { return true }
    if parts.count == 5, parts[1] == "api", parts[2] == "project", !parts[3].isEmpty, parts[4] == "file-download" { return true }
    return false
}

/// kosmos#8121: PURE, for --kosmos-app-mode-selftest. The computers the person told "Always Allow", read from what was
/// saved: only names that are Kosmos+ computers by isKosmosPlusURL's own rule (never login, never another site), so a
/// hand-edited or damaged preference cannot let anything else save files unasked. `also` is the selftest's loopback
/// stand-in, and nothing else.
func keptDownloadHosts(_ raw: Any?, also: String? = nil) -> Set<String> {
    guard let list = raw as? [String] else { return [] }
    var out = Set<String>()
    for h in list.prefix(200) {   // a bound, not a feature: nobody owns 200 computers
        let host = h.lowercased()
        let coordinator = kosmosPlusSignIn.host!
        if host == also { out.insert(host); continue }
        guard host != coordinator, let u = URL(string: "https://" + host + "/"), u.host?.lowercased() == host,
              isKosmosPlusURL(u) else { continue }
        out.insert(host)
    }
    return out
}

/// kosmos#8121 (re-land after #8133): what this computer's own board says of an always-allowed computer.
enum AccountVerdict { case onAccount, notOnAccount, unknown }
/// kosmos#8121: PURE, for --kosmos-app-mode-selftest. Whether `host` is on THIS Kosmos+ account, read from this computer's
/// board's /api/remote/computers answer (the list the top-left menu and #8118's reopen use). A Kosmos+ name can pass to
/// another account (the relay frees a retired computer's name for anyone after 24 hours), so an Always Allow counts only
/// while its computer is on that list. Anything that does not read as the list is .unknown, and .unknown asks.
func accountVerdict(_ raw: Any?, host: String) -> AccountVerdict {
    guard let obj = raw as? [String: Any], (obj["ok"] as? Bool) == true, let list = obj["computers"] as? [Any],
          let domain = (obj["domain"] as? String)?.lowercased(), !domain.isEmpty else { return .unknown }
    let h = host.lowercased()
    guard h.hasSuffix("." + domain) else { return .notOnAccount }
    for c in list {
        if let c = c as? [String: Any], let a = c["address"] as? String, a.lowercased() == h { return .onAccount }
    }
    return .notOnAccount
}

/// kosmos#8121 review 3: PURE, for --kosmos-app-mode-selftest. What the Allow question's answer means: the buttons are
/// added Allow, Don't Allow, then (only when offered) Always Allow. Only Always Allow keeps, and only when it was offered.
func downloadAnswer(_ r: NSApplication.ModalResponse, offered: Bool) -> (allow: Bool, keep: Bool) {
    if r == .alertFirstButtonReturn { return (true, false) }
    if offered && r == .alertThirdButtonReturn { return (true, true) }
    return (false, false)
}

/// #5167 (11-06): PURE, for --kosmos-app-mode-selftest. The words a failed download's alert gives: WebKit's own, which for a
/// file it could not make is only "Cannot create file", then the system's reason when WebKit says one (a POSIX error under
/// NSUnderlyingErrorKey: "Permission denied", "File exists", "No space left on device"). Only that reason, in libc's fixed
/// words: the error's other details carry the download's address, and with it the board token.
func downloadFailureWords(_ error: Error) -> String {
    let ns = error as NSError
    // Review 1: the reason can sit a level further down (a Cocoa file error over the POSIX one); three levels at most.
    var under = ns.userInfo[NSUnderlyingErrorKey] as? NSError
    var depth = 0
    while let u = under, u.domain != NSPOSIXErrorDomain, depth < 2 { under = u.userInfo[NSUnderlyingErrorKey] as? NSError; depth += 1 }
    guard let u = under, u.domain == NSPOSIXErrorDomain, u.code > 0, u.code < 200 else { return ns.localizedDescription }
    return ns.localizedDescription + ": " + String(cString: strerror(Int32(u.code)))
}
/// #5167 (11-18): PURE, for --kosmos-app-mode-selftest. Whether a failed download was refused by macOS itself: the
/// system's reason under WebKit's error (found the way downloadFailureWords finds it) is EPERM ("Operation not
/// permitted", what the operator's laptop said on 11-18) or EACCES ("Permission denied"). Such a refusal is about
/// writing to that folder, not about the file, so a place the person picks in a Save panel can still take it.
func downloadRefusedByMacOS(_ error: Error) -> Bool { downloadRefusedCode(error) != nil }
/// #5167 review 7: the refusal's POSIX code (EPERM or EACCES), or nil when it is not a refusal by macOS.
func downloadRefusedCode(_ error: Error) -> Int32? {
    let ns = error as NSError
    var under = ns.userInfo[NSUnderlyingErrorKey] as? NSError
    var depth = 0
    while let u = under, u.domain != NSPOSIXErrorDomain, depth < 2 { under = u.userInfo[NSUnderlyingErrorKey] as? NSError; depth += 1 }
    guard let u = under, u.domain == NSPOSIXErrorDomain, u.code == Int(EPERM) || u.code == Int(EACCES) else { return nil }
    return Int32(u.code)
}
/// kosmos#11750: PURE, for --kosmos-app-mode-selftest. A download given its place in a folder this app cannot create a file in,
/// that has written no byte and left no file there by the time the watch looks, is stalled: WebKit has stopped without
/// saying it finished or failed. A folder that can be written is never judged stalled, so a server that is slow to send
/// its first byte is not failed for it. `folderRefusal` is the errno from trying to create a file in the folder. Only
/// the errnos that say the folder will not take a file count (refused, read-only, full); any other (out of file
/// descriptors, interrupted, a slow volume) says nothing about the folder, so the download is left alone.
let folderRefusalErrnos: Set<Int32> = [EPERM, EACCES, EROFS, ENOSPC, EDQUOT]
func downloadLooksStalled(bytes: Int64, fileThere: Bool, folderRefusal: Int32?) -> Bool {
    guard let e = folderRefusal else { return false }
    return bytes <= 0 && !fileThere && folderRefusalErrnos.contains(e)
}
/// kosmos#11750: PURE, for --kosmos-app-mode-selftest. The failure a stalled download is treated as, in the shape WebKit
/// gives when it cannot create the file, with the folder's own reason under it (`folderErrno`, from trying to create a
/// file there), so the same paths run as for WebKit's own failure.
func stalledDownloadError(folderErrno: Int32?) -> NSError {
    var info: [String: Any] = [NSLocalizedDescriptionKey: "Cannot create file"]
    if let e = folderErrno, e > 0 { info[NSUnderlyingErrorKey] = NSError(domain: NSPOSIXErrorDomain, code: Int(e)) }
    return NSError(domain: NSURLErrorDomain, code: NSURLErrorCannotCreateFile, userInfo: info)
}
/// #5167 (11-18): the words of the question asked when macOS refused a download (downloadRefusedByMacOS).
let downloadRefusedTitle = "macOS did not let Kosmos save to Downloads"
/// Review 7: the System Settings sentence is for EPERM only (macOS privacy refused it); EACCES is the folder's own
/// permissions, which that pane does not change.
func downloadRefusedWords(_ error: Error) -> String {
    let first = "The file could not be saved to Downloads (\(downloadFailureWords(error))). You can choose another place to save it."
    guard downloadRefusedCode(error) == EPERM else { return first }
    return first + " To let Kosmos save to Downloads again, allow it in System Settings, Privacy & Security, Files & Folders; "
        + "if Kosmos was updated while it was open, quitting and reopening it may be enough."
}

/// #9093: what identifies this app's executable on disk (its device and inode). Read at launch, and again when macOS
/// refuses a download. Measured 11-25 on Josh's Mac: a window opened on 0.8.11 kept running after an update replaced the
/// app (0.8.24) beneath it; `codesign --verify <pid>` then answered "No such file or directory" for that window, and
/// macOS refused its saves to Downloads ("Operation not permitted") with no prompt. Restarting onto the new app is the
/// remedy; System Settings is not.
struct ExecutableID: Equatable { let dev: UInt64; let ino: UInt64 }
func executableID(_ path: String?) -> ExecutableID? {
    guard let path else { return nil }
    var st = stat()
    guard stat(path, &st) == 0 else { return nil }
    return ExecutableID(dev: UInt64(st.st_dev), ino: UInt64(st.st_ino))
}
/// Read once, as main.swift's top-level code runs, before the app starts: the file this process was started from.
/// 🛑 This relies on main.swift being built in script mode (one file, no -parse-as-library): there a global is set when the
/// top-level code reaches it. In a library-mode build it would be set lazily on first use and read the NEW file.
let launchedExecutableID = executableID(Bundle.main.executablePath)
/// #9093: PURE. The app was replaced since launch: the file at its path is another file now, or there is none.
/// Not known at launch: never claimed (the person is then asked as before).
func replacedSinceLaunch(launched: ExecutableID?, now: ExecutableID?) -> Bool {
    guard let launched else { return false }
    return now != launched
}
let downloadUpdatedTitle = "Kosmos was updated or moved while it was open"
/// #9093: PURE. The restart question's words. Review 1 (#4356): "your agents keep running" is not true of a computer that
/// connects to another one, so it is said only where this computer runs them. Review 2: words not sent yet are named when
/// the page says a restart would lose them. Review 4: another place is offered when the Save panel question would be.
func downloadUpdatedWords(connect: Bool, losing: Bool, elsewhere: Bool) -> String {
    "macOS did not let this window save to Downloads. Restarting Kosmos onto the new version should let it save again: "
        + "restart, then download the file again."
        + (losing ? " If you restart, words you have not sent yet in this window will be lost." : "")
        + (connect ? "" : " Your agents keep running.")
        + (elsewhere ? " Or choose another place to save it now." : "")
}

/// An error domain as the unified log may show it: ASCII letters, digits and dots only (kosmos#9901 review 2 shares it).
func logSafeDomain(_ d: String) -> String { d.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == ".") } }

/// #5167 (11-06): PURE. A failed download for the unified log, in domains and numbers only (logToSystem's rule: no address,
/// no file): "NSURLErrorDomain -3000, NSPOSIXErrorDomain 13", or the one domain when nothing lies under it.
func downloadFailureCodes(_ error: Error) -> String {
    let ns = error as NSError
    func one(_ e: NSError) -> String { logSafeDomain(e.domain) + " " + String(e.code) }
    // Review 2: down to the same three levels the alert reads, so a POSIX reason under a Cocoa file error is logged too.
    var parts = [one(ns)]
    var under = ns.userInfo[NSUnderlyingErrorKey] as? NSError
    while let u = under, parts.count < 4 { parts.append(one(u)); under = u.userInfo[NSUnderlyingErrorKey] as? NSError }
    return parts.joined(separator: ", ")
}

/// #5167: PURE, for --kosmos-app-mode-selftest. Where a saved download goes: `dir` (the person's
/// Downloads), under the name the page or server suggested, made safe and never over an existing file.
/// WebKit already reduces the suggestion to a file name; this does not rely on that. A path separator,
/// a leading dot (a hidden file), control characters and an empty or `.`/`..` name are all refused into
/// something visible. A taken name gets " (2)", " (3)" before its extension, as Safari and Finder do.
func downloadDestination(dir: URL, suggested: String, exists: (URL) -> Bool) -> URL {
    var name = String(suggested.unicodeScalars.map { s -> Character in
        if s == "/" || s == ":" || s == "\\" { return "-" }
        if s.value < 0x20 || (0x7f...0x9f).contains(s.value) { return " " }
        return Character(s)
    }.filter { c in   // direction controls would let "x\u{202E}fdp.app" show as a .pdf in Finder
        !c.unicodeScalars.contains { (0x200B...0x200F).contains($0.value) || (0x2028...0x202E).contains($0.value)
                                     || (0x2060...0x2069).contains($0.value) || [0xFEFF, 0x061C, 0x00AD].contains($0.value) }
    }).trimmingCharacters(in: .whitespacesAndNewlines)
    // Until it stops changing: ". .zshrc" must not end as ".zshrc", nor ". ." as "." (Downloads itself).
    var before = ""
    while name != before {
        before = name
        while name.hasPrefix(".") { name.removeFirst() }
        name = name.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    if name.isEmpty { name = "Download" }
    if name.utf8.count > 200 {   // HFS+/APFS cap a name at 255 bytes; leave room for " (999)"
        var ext = (name as NSString).pathExtension
        var stem = (name as NSString).deletingPathExtension
        if ext.utf8.count > 20 { ext = ""; stem = name }   // not an extension anyone opens by; it must not starve the stem
        while !stem.isEmpty && stem.utf8.count + (ext.isEmpty ? 0 : ext.utf8.count + 1) > 200 { stem.removeLast() }
        while let last = stem.last, last == "." || last == " " { stem.removeLast() }   // a cut can end on either
        if stem.isEmpty { stem = "Download" }
        name = ext.isEmpty ? stem : stem + "." + ext
    }
    let first = dir.appendingPathComponent(name)
    if !exists(first) { return first }
    let ext = (name as NSString).pathExtension
    let stem = (name as NSString).deletingPathExtension
    var n = 2
    while true {
        let candidate = dir.appendingPathComponent(stem + " (\(n))" + (ext.isEmpty ? "" : "." + ext))
        if !exists(candidate) { return candidate }
        if n >= 10000 {   // never over an existing file, however many there are
            return dir.appendingPathComponent(stem + " " + UUID().uuidString + (ext.isEmpty ? "" : "." + ext))
        }
        n += 1
    }
}

/// What `kosmos stop` did. `notOurs` is the CLI's own refusal to stop a board it has no pid for:
/// usually another account's Kosmos on this port, possibly this install's own board with its pidfile
/// lost. Either way the marker is written, so it does not come back at the next login; the person is
/// not warned, because in the usual case nothing of theirs is running (review rounds 15, 16).
enum StopOutcome: Equatable {
    case stopped, notOurs, failed
    // No bin/kosmos to ask: nothing of this install could have started a board, and nothing can
    // stop one, so it is logged, not put to the person as "still running here" (review round 18).
    case missing
}

/// #4356: `bin/kosmos stop`, when a computer switches to connect. It writes board.stopped, which
/// launchd's KeepAlive, `kosmos board-run` and the watchdog all obey, so the board stays down
/// across logins until something runs `kosmos start`. Returns what it did (StopOutcome).
func stopBoard(kosmosHome: String, port: Int?) -> StopOutcome {
    let kosmosBin = kosmosHome + "/bin/kosmos"
    guard FileManager.default.isExecutableFile(atPath: kosmosBin) else {
        logLine("#4356: cannot stop the board: \(kosmosBin) is missing")
        holdBoardStopped(kosmosHome: kosmosHome)   // so a CLI restored later still finds the board held off
        return .missing
    }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: kosmosBin)
    process.arguments = ["stop"]
    var env = ProcessInfo.processInfo.environment
    env["KOSMOS_HOME"] = kosmosHome
    // The same port startBoard hands the CLI: the app's port comes from kosmos-install.json, not the
    // environment, and `kosmos stop` judges "running" on the port it is given (review round 9).
    if let port { env["KOSMOS_PORT"] = String(port) }
    process.environment = env
    // Output to the null device, as startBoard explains (an undrained Pipe can deadlock the wait);
    // stderr to a file, which has no buffer to fill, so the CLI's reason can be read afterwards.
    let errURL = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-stop-\(UUID().uuidString).err")
    FileManager.default.createFile(atPath: errURL.path, contents: nil)
    defer { try? FileManager.default.removeItem(at: errURL) }
    process.standardOutput = FileHandle.nullDevice
    process.standardError = (try? FileHandle(forWritingTo: errURL)) ?? FileHandle.nullDevice
    do { try process.run() } catch {
        logLine("#4356: could not run \(kosmosBin) stop: \(error.localizedDescription)")
        holdBoardStopped(kosmosHome: kosmosHome)   // as every non-stopped outcome does
        return .failed
    }
    process.waitUntilExit()
    let said = (try? String(contentsOf: errURL, encoding: .utf8)) ?? ""
    logLine("#4356: kosmos stop exited \(process.terminationStatus)")
    if process.terminationStatus == 0 { return .stopped }
    holdBoardStopped(kosmosHome: kosmosHome)
    if said.contains("not started by this command") {
        logLine("#4356: the board answering on this port is not this install's; left alone")
        return .notOurs
    }
    return .failed
}

/// #4356: a stop that failed removes board.stopped on purpose (install/kosmos: a stop it could not
/// finish must not strand a board it did not stop), and a board it did not start leaves none. On a
/// computer set not to run a board that is the wrong default: without the marker, launchd's login
/// item (`board-run`) and the watchdog start the board again at the next login. So the app writes it.
func holdBoardStopped(kosmosHome: String) {
    let marker = kosmosHome + "/board.stopped"
    if FileManager.default.createFile(atPath: marker, contents: Data()) {
        logLine("#4356: wrote \(marker) so nothing starts the board at the next login")
    } else {
        logLine("#4356: could not write \(marker)")
    }
}

// MARK: - #4382: a connect computer updates without a board

/// What `kosmos update --if-newer` said, from the last line it printed (install/kosmos cmd_update).
enum UpdateAnswer: Equatable {
    case current(String)    // nothing newer than this version, the one installed on disk
    case newer(String)      // newer, and updates are off here: offered, not installed
    case updated(String)    // installed
    case failed(String)     // the installer ran and failed
    case paused(String)     // #6781: newer, and the fleet's updates are paused: held, looked at again later
    case board              // a board runs here, and it updates itself
    case unknown            // the release host could not be reached or read, or the CLI said nothing usable
    case refused            // the CLI will not update here (not a connect computer, or an agent): no retry
}

/// PURE, so --kosmos-app-update-selftest can drive it. Only the LAST non-empty line counts, and
/// only a version of the board's own shape (a.b.c): anything else is unknown, never current, so a
/// garbled answer can neither hide an update nor offer one.
func updateAnswer(fromOutput text: String) -> UpdateAnswer {
    guard let last = text.split(whereSeparator: { $0 == "\n" || $0 == "\r" || $0 == "\r\n" }).last(where: { !$0.allSatisfy({ $0 == " " || $0 == "\t" }) })
    else { return .unknown }
    // `refused<TAB><why>`: the reason is for people and the log, so only the word and the tab are read.
    if last.hasPrefix("refused\t"), last.dropFirst("refused\t".count).contains(where: { $0 != " " && $0 != "\t" }) { return .refused }
    let words = last.split(separator: " ", omittingEmptySubsequences: true).map(String.init)
    func version(_ v: String) -> Bool {
        let p = v.split(separator: ".", omittingEmptySubsequences: false)
        return p.count == 3 && p.allSatisfy { !$0.isEmpty && $0.allSatisfy { ("0"..."9").contains($0) } }
    }
    switch (words.first, words.count) {
    case ("board", 1): return .board
    case ("current", 2) where version(words[1]): return .current(words[1])
    case ("newer", 2) where version(words[1]): return .newer(words[1])
    case ("updated", 2) where version(words[1]): return .updated(words[1])
    case ("failed", 2) where version(words[1]): return .failed(words[1])
    case ("paused", 2) where version(words[1]): return .paused(words[1])
    default: return .unknown
    }
}

/// #4382: `bin/kosmos update --if-newer`, off the main thread. On a connect computer the board is
/// stopped, so nothing else looks for updates; this runs the board's own look and, when updates are
/// on or the person chose Update, the board's own installer, which leaves a connect computer's board
/// stopped (install/setup.sh _kosmos_mode_keeps_board_off). It waits for the installer, which can
/// take minutes: the caller counts it in stopsInFlight, so Run agents cannot start a board under it.
func runKosmosUpdate(kosmosHome: String, port: Int?, install: Bool) -> UpdateAnswer {
    let kosmosBin = kosmosHome + "/bin/kosmos"
    guard FileManager.default.isExecutableFile(atPath: kosmosBin) else {
        logLine("#4382: cannot look for an update: \(kosmosBin) is missing")
        return .unknown
    }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: kosmosBin)
    process.arguments = install ? ["update", "--if-newer", "--install"] : ["update", "--if-newer"]
    var env = ProcessInfo.processInfo.environment
    env["KOSMOS_HOME"] = kosmosHome
    if let port { env["KOSMOS_PORT"] = String(port) }   // setup.sh reads KOSMOS_PORT
    process.environment = env
    // To files, as stopBoard explains: an undrained Pipe can deadlock the wait, and the installer's
    // output (it goes to logs/install.log, but a failure before that can still print) has no bound.
    let outURL = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-update-\(UUID().uuidString).out")
    FileManager.default.createFile(atPath: outURL.path, contents: nil)
    defer { try? FileManager.default.removeItem(at: outURL) }
    process.standardOutput = (try? FileHandle(forWritingTo: outURL)) ?? FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice
    do { try process.run() } catch {
        logLine("#4382: could not run \(kosmosBin) update: \(error.localizedDescription)")
        return .unknown
    }
    process.waitUntilExit()
    let said = (try? String(contentsOf: outURL, encoding: .utf8)) ?? ""
    let answer = updateAnswer(fromOutput: said)
    logLine("#4382: kosmos update --if-newer\(install ? " --install" : "") exited \(process.terminationStatus): \(answer)")
    if answer == .unknown || answer == .refused {
        // What it said, so an answer this app could not read (a version of another shape, say) can be found.
        let lastLine = said.split(whereSeparator: { $0 == "\n" }).last.map(String.init) ?? ""
        logLine("#4382: it said: \(String(lastLine.prefix(200)))")
    }
    return answer
}

// MARK: - Starting the board (delegates entirely to `bin/kosmos start`)

enum StartResult {
    case alreadyRunningOrStarted
    case failed(String) // stderr, the die() message, same wording a terminal user would see
}

// #4342: PURE, so --kosmos-app-wake-reclaim-selftest can drive the build gate without a window
// server. What a wake liveness probe of /api/health means for recovery:
//  - .alive: ANY HTTP answer at all, even a refusal or a 404 from an older board -- the board's
//    event loop is running, so nothing to do.
//  - .wedged: a TIMEOUT -- the board accepted the connection but never replied, the frozen-board
//    case launchd's KeepAlive cannot fix (the process has not exited) and a plain `kosmos start`
//    refuses (the port is held). This is the ONE case the fast wake reclaim acts on.
//  - .down: any OTHER failure (connection refused, host unreachable, reset). The common one is a
//    clean exit -- the port is then free and launchd's KeepAlive is already relaunching it, so the
//    wake path must NOT race that with a reclaim. A rarer non-refused error (e.g. a reset on a
//    process that did NOT exit) is left here too, on purpose: widening .wedged to cover it would
//    risk a fast reclaim on transient post-wake network noise, the #4466 false-kill. Those are
//    recovered by the watchdog's slower `kosmos status` path instead, which is the deliberate
//    trade -- this path only ever acts on the unambiguous timeout wedge.
enum WakeProbeOutcome: String { case alive, wedged, down }
func wakeProbeOutcome(hasHTTPResponse: Bool, errorCode: Int) -> WakeProbeOutcome {
    if hasHTTPResponse { return .alive }
    if errorCode == NSURLErrorTimedOut { return .wedged }
    return .down
}

/// kosmos#10445: PURE, for --kosmos-app-home-probe-selftest. What View > Back to This Computer does with what this
/// computer's own board said when asked /api/health (the wake path's probe and its three outcomes):
/// - it answered: go home (loadBoard). An answer is an answer however slow, so a busy board is never offered a restart.
/// - it is down (refused, unreachable): start it and go home, as before this card (loadBoard runs kosmos start).
/// - it holds its port and said nothing: ask once more (confirm), and only if it says nothing AGAIN offer the person
///   a restart. Nothing is restarted without their press. A plain kosmos start reads a held port as already running
///   and does nothing, so going home on such a board used to load a page that never came, with no words.
enum HomeStep: String { case goHome, startAndGoHome, confirm, offerRestart }
func homeProbeStep(first: WakeProbeOutcome, confirm: WakeProbeOutcome?) -> HomeStep {
    switch first {
    case .alive: return .goHome
    case .down: return .startAndGoHome
    case .wedged:
        guard let confirm = confirm else { return .confirm }
        switch confirm {
        case .alive: return .goHome
        case .down: return .startAndGoHome
        case .wedged: return .offerRestart
        }
    }
}

/// kosmos#10445: PURE. The offer's words when this computer's board held its port and answered neither probe.
let ownBoardNotAnsweringTitle = "Kosmos on this computer is not answering"
func ownBoardRestartOfferSaid() -> String {
    "Kosmos on this computer is running but did not answer, so its page cannot be shown. Restarting it can interrupt agents that are working there. Nothing is restarted unless you choose Restart Kosmos. You can stay on the other computer and try again later with View > Back to This Computer (Cmd-Shift-H)."
}

/// kosmos#10445: PURE. Said when the person asked to go home, or pressed Restart Kosmos, and by the time the asks
/// were done this computer's Kosmos was being started or updated (or had been stopped on purpose), so nothing was
/// done. Without it the press would end in a log line only.
func ownBoardBusySaid() -> String {
    "Kosmos on this computer is being started or updated right now, or was stopped on purpose, so nothing was changed. The window stays on the other computer. Try View > Back to This Computer (Cmd-Shift-H) again in a minute."
}

/// kosmos#10445: PURE. What is said when the page of this computer's own board did not load on a computer that runs
/// agents (a connect computer has its own sentence, about Kosmos+). The way to try again is the one that is on
/// screen: Back to This Computer while the window still shows another computer, Reload otherwise.
func ownBoardLoadFailedSaid(onAnotherComputer: Bool) -> String {
    let again = onAnotherComputer
        ? "The window is still on the other computer. Choose View > Back to This Computer (Cmd-Shift-H) to try again."
        : "Press Cmd-R (View > Reload) to try again."
    return "Kosmos on this computer did not answer, so its page could not be opened. Your agents are not stopped by this. \(again) If it keeps happening, quit Kosmos and open it again."
}

// MARK: kosmos#10493 slice 3: how the Mac app's last run ended

/* The app keeps two files in the Kosmos home, so the board always reads a FINISHED run:
   - app-run.json, this run, rewritten every APP_RUN_EVERY seconds (exit "running") and at a clean quit (exit "clean");
   - app-last.json, written once at launch from the app-run.json the run before left: an exit still "running" means
     that run never quit cleanly (a force quit, a crash, a power cut), so it reads "unclean".
   engine/remote-report.js appLast() reads app-last.json and sends it to the coordinator. Every value comes from a
   fixed list the board and the coordinator share (APP_LAST_VALUES there), and `at` is a whole minute, so no free text
   and no finer time leaves the Mac. Both files are written atomically (a temp file, then a rename), because the
   board reads app-last.json in one read and a half-written file would send nothing. */
let APP_RUN_FILE = "app-run.json"
let APP_LAST_FILE = "app-last.json"
let APP_RUN_EVERY: TimeInterval = 10
let APP_RUN_QUIT_WAIT: TimeInterval = 2
let APP_RUN_SLEPT: TimeInterval = 30   // the wall clock ran this much past uptime between two ticks: a sleep (or the clock was set)
let APP_RECORD_MAX_BYTES = 4096   // the board's APP_LAST_MAX_BYTES
let APP_LAST_LISTS: [(String, [String])] = [
    ("main", ["ok", "stalled-5s", "stalled-30s", "stalled-120s"]),
    ("page", ["ok", "stalled"]),
    ("window", ["own", "other"]),
    ("sinceWake", ["under-1m", "under-10m", "later", "none"]),
]

/// kosmos#10493: PURE. How long the main thread had not run a no-op sent to it, as the record's bucket.
func appMainBucket(stalledFor s: TimeInterval) -> String {
    if s >= 120 { return "stalled-120s" }
    if s >= 30 { return "stalled-30s" }
    if s >= 5 { return "stalled-5s" }
    return "ok"
}

/// kosmos#10493: PURE. Awake time since the Mac last woke (nil: no wake since this run started), as the record's bucket.
func appSinceWakeBucket(_ s: TimeInterval?) -> String {
    guard let s, s >= 0 else { return "none" }
    if s < 60 { return "under-1m" }
    if s < 600 { return "under-10m" }
    return "later"
}

/// kosmos#10493: PURE. Seconds since 1970 rounded DOWN to a whole minute, an integer (the board drops a fraction).
func appRecordMinute(_ epoch: TimeInterval) -> Int { Int((epoch / 60).rounded(.down)) * 60 }

/// kosmos#10493: PURE. The bytes of either file. Keys in a fixed order; every value is from a fixed list (the caller's),
/// and `at` is an integer or null, so building it by hand cannot produce text the board would mis-read.
func appRecordJSON(exit: String, main: String, page: String, window: String, sinceWake: String, at: Int?) -> Data {
    let a = at.map(String.init) ?? "null"
    return Data("{\"exit\":\"\(exit)\",\"main\":\"\(main)\",\"page\":\"\(page)\",\"window\":\"\(window)\",\"sinceWake\":\"\(sinceWake)\",\"at\":\(a)}\n".utf8)
}

/// kosmos#10493: PURE. What launch makes app-last.json from the bytes of the app-run.json the run before left: "running"
/// becomes "unclean", "clean" stays; any other exit, no file, an over-size file or text that is not a JSON object makes
/// none (the caller then removes app-last.json, so the board never resends a record older than the run before). A field
/// off its list reads "unknown", as the board reads it; `at` is kept only as a whole-minute integer.
func appLastFromRun(_ data: Data?) -> Data? {
    guard let data, data.count <= APP_RECORD_MAX_BYTES,
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    let exit: String
    switch obj["exit"] as? String {
    case "running": exit = "unclean"
    case "clean": exit = "clean"
    default: return nil
    }
    var v: [String: String] = [:]
    for (key, list) in APP_LAST_LISTS {
        let s = obj[key] as? String
        v[key] = s.flatMap { list.contains($0) ? $0 : nil } ?? "unknown"
    }
    var at: Int?
    if let n = obj["at"] as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(),
       let i = Int(exactly: n.doubleValue), i % 60 == 0 { at = i }
    return appRecordJSON(exit: exit, main: v["main"]!, page: v["page"]!, window: v["window"]!, sinceWake: v["sinceWake"]!, at: at)
}

/// kosmos#10493: reads at most APP_RECORD_MAX_BYTES + 1 bytes of a regular file, never through a symlink and never
/// blocking on a FIFO. nil when there is no such file.
func appRecordRead(_ url: URL) -> Data? {
    let fd = open(url.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    guard fd >= 0 else { return nil }
    defer { close(fd) }
    var st = stat()
    guard fstat(fd, &st) == 0, (st.st_mode & S_IFMT) == S_IFREG else { return nil }
    var buf = [UInt8](repeating: 0, count: APP_RECORD_MAX_BYTES + 1)
    let n = read(fd, &buf, buf.count)
    guard n >= 0 else { return nil }
    return Data(buf[0..<n])
}

/// kosmos#10493: keeps app-run.json and, once at launch, app-last.json. The writes run on one serial queue, so the
/// clean write at quit can never be overtaken by a "running" write. The main thread's stall is timed FROM that queue
/// (a no-op sent to main, and how long it waits), so a stuck main thread is still recorded while it is stuck.
final class AppRunRecorder {
    private let dir: URL
    private let queue = DispatchQueue(label: "kosmos.apprun", qos: .userInitiated)   // quit() waits on it from main
    private var timer: DispatchSourceTimer?
    private let lock = NSLock()
    // under lock
    private var mainPendingSince: TimeInterval?   // uptime a no-op was sent to main that has not run yet
    private var worstMain: TimeInterval = 0       // the longest wait main finished since the last write
    private var pagePendingSince: TimeInterval?   // uptime a script ping went to the page that has not answered yet
    private var window = "own"
    private var wakeUptime: TimeInterval?
    private var abandoned = false                 // a quit stopped waiting: a late write must not land
    // on queue only
    private var armed = false
    private var ended = false
    private var writeFailedSaid = false
    private var lastTick: (wall: TimeInterval, up: TimeInterval)?
    /// Read on main at each tick: whether the window shows another computer, and the page to ping (nil while the
    /// window is not on screen, where WebKit may throttle a hidden page).
    var mainState: (() -> (other: Bool, web: WKWebView?))?
    private let every: TimeInterval
    private let wallClock: () -> TimeInterval

    /// `every` and `wallClock` are the selftest's, to run ticks fast and to step the clock as a sleep does.
    init(home: String, every: TimeInterval = APP_RUN_EVERY, wallClock: @escaping () -> TimeInterval = { Date().timeIntervalSince1970 }) {
        dir = URL(fileURLWithPath: home, isDirectory: true)
        self.every = every
        self.wallClock = wallClock
    }

    private func uptime() -> TimeInterval { ProcessInfo.processInfo.systemUptime }

    /// At launch, AFTER the single-instance check: a duplicate that defers must not touch the running app's record.
    /// false, and nothing started, when the Kosmos home is not a folder.
    func start() -> Bool {
        let started: Bool = queue.sync {
            var isDir: ObjCBool = false
            guard !armed, FileManager.default.fileExists(atPath: dir.path, isDirectory: &isDir), isDir.boolValue else { return false }
            let last = dir.appendingPathComponent(APP_LAST_FILE)
            var kept = false
            if let record = appLastFromRun(appRecordRead(dir.appendingPathComponent(APP_RUN_FILE))) {
                do { try record.write(to: last, options: .atomic); kept = true }
                catch { logLine("kosmos#10493: could not write \(APP_LAST_FILE): \(error.localizedDescription)") }
            }
            if !kept { unlink(last.path) }   // a file only (unlink never removes a folder); a stale record never stays
            armed = true
            lastTick = (wallClock(), uptime())
            write(exit: "running")
            return true
        }
        if started { startTimer() }
        return started
    }

    private func startTimer() {
        let t = DispatchSource.makeTimerSource(queue: queue)
        t.schedule(deadline: .now() + every, repeating: every, leeway: .milliseconds(Int(every * 100)))
        t.setEventHandler { [weak self] in self?.tick() }
        timer = t
        t.resume()
    }

    /// At a clean quit, and before an update's relaunch starts the fresh copy (which reads this record at its launch).
    /// Waits up to APP_RUN_QUIT_WAIT for the write, so the process does not exit before it lands, and a stuck disk
    /// cannot hold the quit: past the wait the run reads unclean, an over-report, and a write that had not begun is
    /// dropped (one already inside the disk write can still land). Nothing writes after it unless resume().
    func quit() {
        timer?.cancel()
        timer = nil
        let done = DispatchSemaphore(value: 0)
        queue.async { self.write(exit: "clean"); done.signal() }
        if done.wait(timeout: .now() + APP_RUN_QUIT_WAIT) == .timedOut {
            lock.lock(); abandoned = true; lock.unlock()
            logLine("kosmos#10493: the clean write to \(APP_RUN_FILE) did not finish in \(Int(APP_RUN_QUIT_WAIT)) s; quitting anyway")
        }
    }

    /// When an update's relaunch failed and this run goes on: the record says running again. Queued, not waited on,
    /// so a stuck write from the quit before cannot hold main; the timer's ticks queue behind it on the same queue.
    func resume() {
        queue.async {
            guard self.armed, self.ended else { return }
            self.lock.lock(); self.abandoned = false; self.lock.unlock()
            self.ended = false
            self.write(exit: "running")
        }
        if timer == nil { startTimer() }
    }

    /// At a wake: one tick now, queued, rather than at the timer's next one.
    func woke() { queue.async { [weak self] in self?.tick() } }

    /// The selftest only: waits for every queued write, so it reads what landed.
    func drainForSelftest() { queue.sync {} }
    /// The selftest only: a force quit. The timer stops and nothing more is written, not even a clean record.
    func stopForSelftest() {
        timer?.cancel()
        timer = nil
        queue.sync { ended = true }
    }

    private func tick() {   // on queue
        guard armed, !ended else { return }   // a tick already queued when quit() cancelled the timer
        let sent = uptime(), wall = wallClock()
        // A sleep moves the wall clock and not uptime. Seen here, on this queue, so a main thread stuck after the wake
        // cannot hide it. The wake is dated at the tick before the sleep, the earliest uptime it can have had.
        let before = lastTick
        let slept = before.map { (wall - $0.wall) - (sent - $0.up) >= APP_RUN_SLEPT } ?? false
        lastTick = (wall, sent)
        lock.lock()
        if slept, let before { wakeUptime = before.up }
        let waiting = mainPendingSince != nil
        if !waiting { mainPendingSince = sent }
        lock.unlock()
        if !waiting { DispatchQueue.main.async { [weak self] in self?.mainRan(sentAt: sent) } }
        write(exit: "running")
    }

    private func mainRan(sentAt: TimeInterval) {   // on main
        let now = uptime()
        let state = mainState?()
        lock.lock()
        mainPendingSince = nil
        worstMain = max(worstMain, now - sentAt)
        if let state {
            window = state.other ? "other" : "own"
            if state.web == nil { pagePendingSince = nil }   // not on screen: an unanswered ping says nothing
        }
        let ping = state?.web != nil && pagePendingSince == nil
        if ping { pagePendingSince = now }
        lock.unlock()
        guard ping, let web = state?.web else { return }
        web.evaluateJavaScript("1") { [weak self] _, _ in
            guard let self else { return }
            self.lock.lock(); self.pagePendingSince = nil; self.lock.unlock()
        }
    }

    private func write(exit: String) {   // on queue
        guard armed, !ended else { return }
        if exit == "clean" { ended = true }
        let now = uptime()
        lock.lock()
        if abandoned { lock.unlock(); return }
        let stall = max(worstMain, mainPendingSince.map { now - $0 } ?? 0)
        worstMain = 0
        // The page's answer also needs main: page stalled with main ok is the page; with main stalled, either.
        let page = (pagePendingSince.map { now - $0 } ?? 0) >= every ? "stalled" : "ok"
        let w = window
        let sinceWake = wakeUptime.map { now - $0 }
        lock.unlock()
        let data = appRecordJSON(exit: exit, main: appMainBucket(stalledFor: stall), page: page, window: w,
                                 sinceWake: appSinceWakeBucket(sinceWake), at: appRecordMinute(wallClock()))
        do { try data.write(to: dir.appendingPathComponent(APP_RUN_FILE), options: .atomic); writeFailedSaid = false }
        catch {
            if !writeFailedSaid { logLine("kosmos#10493: could not write \(APP_RUN_FILE): \(error.localizedDescription)") }
            writeFailedSaid = true   // said once until a write works again, not every tick
        }
    }
}

// onSpawn hands the just-launched Process to the caller so the caller's
// watchdog can terminate a hung start (#965). Terminating a hung CHILD
// closes its stderr and unblocks the drain below via EOF; it cannot reach a
// GRANDCHILD holding an inherited fd (see the drain comment), where the
// caller's re-arm is the only guarantee. Called on the caller's queue,
// immediately after a successful run().
func startBoard(kosmosHome: String, port: Int, reclaim: Bool = false, onSpawn: ((Process) -> Void)? = nil) -> StartResult {
    let kosmosBin = kosmosHome + "/bin/kosmos"
    guard FileManager.default.isExecutableFile(atPath: kosmosBin) else {
        return .failed("Kosmos looks incomplete: \(kosmosBin) is missing.")
    }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: kosmosBin)
    // #4342: the plain start (reclaim == false) REFUSES a port held by a board
    // that is up but not answering -- it reads it as "already running" and does
    // nothing, which is the whole reason a wedged board survives a wake. The
    // reclaim form is the exact one board-watchdog.sh runs for its own busy/wedged
    // case: `KOSMOS_RECLAIM_BUSY=1 kosmos start --force` authorises the #3079
    // reclaim (a kill) of THIS user's own Kosmos holding 16180 before starting a
    // fresh board. --force also clears the #4466 agent-guard, which must not refuse
    // a start the app (not an agent) is driving. It only ever kills our own board.
    process.arguments = reclaim ? ["start", "--force"] : ["start"]
    var env = ProcessInfo.processInfo.environment
    if reclaim { env["KOSMOS_RECLAIM_BUSY"] = "1" }
    env["KOSMOS_PORT"] = String(port)
    // install/kosmos self-resolves KOSMOS_HOME from its own script location
    // when this is unset, so it is not strictly required for the real
    // command to work -- set explicitly anyway, matching the bash launcher
    // it replaces, as a defense-in-depth against ever invoking the wrong
    // install's copy by accident, and so a test double can observe which
    // home resolveInstall actually decided on.
    env["KOSMOS_HOME"] = kosmosHome
    process.environment = env
    let stderrPipe = Pipe()
    process.standardError = stderrPipe
    // The null device, NOT a Pipe(): a Pipe nobody drains has a ~64KB kernel
    // buffer, and a chatty child blocks on write against it, deadlocking the
    // wait below forever (#965 review). /dev/null has no buffer to fill.
    // Output is still discarded either way, matching the bash launcher's
    // >/dev/null 2>&1 for `say()` chatter.
    process.standardOutput = FileHandle.nullDevice
    do {
        try process.run()
    } catch {
        return .failed("Could not run \(kosmosBin): \(error.localizedDescription)")
    }
    onSpawn?(process)
    // Drain stderr BEFORE waiting, for the same deadlock reason: this read
    // consumes as the child writes, so stderr can never fill either, and it
    // returns at the child's EOF -- after which the wait is immediate.
    // ⚠️ Cross-file dependency: "EOF at child exit" holds only while nothing
    // `kosmos start` spawns inherits this stderr and outlives it. Today that
    // is true because install/kosmos starts the board daemon with
    // `nohup ... >> "$BOARD_LOG" 2>&1 &` (its fds re-pointed at the board
    // log). A future long-lived child that inherits stderr would hold this
    // read open past the child's exit -- the caller's watchdog (loadBoard)
    // re-arms Reload if that ever happens, and this comment is the pointer.
    let errData = stderrPipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    if process.terminationStatus == 0 {
        return .alreadyRunningOrStarted
    }
    let errText = String(data: errData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return .failed(errText.isEmpty ? "kosmos start exited \(process.terminationStatus)" : errText)
}

// MARK: - The one lifecycle seam (Splinter's explicit design requirement:
// window-close, Cmd-Q, and Dock "Quit" all route through ONE place, so
// Josh's still-open answer on "does closing the window quit" is a config
// change here, not a rewrite touching multiple call sites).
enum QuitBehavior {
    // Provisional (Splinter, pending Josh, 25 Aug): stay running, hide the
    // window on close -- the Mail/Slack pattern. Agents keep working while
    // the window is shut, which is the whole point of the product.
    static let closingWindowQuits = false
}

// Logs to a file rather than relying on stdout, which `open -a` detaches
// from the launching shell (testing-only path; the real app has no need
// for this once it's driven by the installer rather than by hand).
let logFilePath = ProcessInfo.processInfo.environment["KOSMOS_APP_LOG"] ?? "/tmp/kosmos-app-test/app.log"
func logLine(_ s: String) {
    let line = s + "\n"
    if let data = line.data(using: .utf8) {
        if let fh = FileHandle(forWritingAtPath: logFilePath) {
            fh.seekToEndOfFile()
            fh.write(data)
            fh.closeFile()
        } else {
            FileManager.default.createFile(atPath: logFilePath, contents: data)
        }
    }
}

/* #5481: a line that must be readable on a person's Mac. logLine writes only the test harness's file, and a real Mac has
   no /tmp/kosmos-app-test, so its lines are recorded nowhere there; this also writes macOS's unified log (read with
   log show --last 1d --predicate 'process == "Kosmos"'). 🛑 ONLY for lines built from fixed words, states, counts and
   times: never a URL (the board URL carries its token, #1946), a page title, a file name, a path or anything a person
   or a page wrote. The unified log is kept for days and any admin on the Mac can read it. A test pins its callers. */
func logToSystem(_ s: String) {
    // kosmos#9901: NSLog with "%@" stored the line as <private> in the unified log, so on a real Mac nobody could read
    // it (seen on the 0.8.50 update, 12-06). Every caller is fixed words, states, times and versions (#5481, pinned
    // in native-app.applog-5481.test.js), so the line is marked public.
    os_log("%{public}@", s)
    logLine(s)
}

// #1946: the board authenticates the loopback bind so another macOS account
// cannot reach it. The token lives in the per-account data dir the board writes
// it to, mode 600, readable only by this account. nil when there is no token (a
// board that does not enforce, e.g. a sandbox).
//
// This mirrors store.ROOT's macOS branch (`dataRootFor`): the base is
// `AGENT_WORKFORCE_DATA` when that override is set (so an operator who moved the
// data dir is followed rather than silently read at the default), otherwise the
// OS Application Support dir; the store-leaf subpath is APP (see storeLeaf()).
// Swift cannot require the node store module, so this is a faithful re-derivation
// of that one formula, not the single source itself -- the shipped app sets no
// override, so the two agree.
func boardTokenValue() -> String? {
    let env = ProcessInfo.processInfo.environment
    let base: URL
    if let dataOverride = env["AGENT_WORKFORCE_DATA"], !dataOverride.isEmpty {
        // store.ROOT: join(AGENT_WORKFORCE_DATA, APP)
        base = URL(fileURLWithPath: dataOverride)
    } else if let homeOverride = env["AGENT_WORKFORCE_HOME"], !homeOverride.isEmpty {
        // dataRootFor's home is AGENT_WORKFORCE_HOME || homedir(); honor the override.
        base = URL(fileURLWithPath: homeOverride).appendingPathComponent("Library/Application Support")
    } else if let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
        base = dir
    } else {
        return nil
    }
    let file = base.appendingPathComponent("\(storeLeaf(base: base))/board.token")
    guard let raw = try? String(contentsOf: file, encoding: .utf8) else { return nil }
    let tok = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    return tok.isEmpty ? nil : tok
}

// #2439: the on-disk store leaf. engine/store.js renamed its APP constant from
// 'AgentWorkforce' to 'Kosmos', with a one-time migration (maybeMigrateLegacyStore)
// that renames the whole legacy dir to the new leaf on the JS board's first store access
// and NEVER clobbers an existing new leaf. This native app resolves the same store dir
// independently, and several of its writers create the dir (writeA11yStatus,
// writeFileAccessStatus, the scan hatch, writeRelaunchHandoffToken). If it wrote to
// 'Kosmos' before the JS migration ran, it would pre-create the new leaf, make the
// migration skip on never-clobber, and ORPHAN the person's entire legacy store. So
// resolve the CURRENT leaf: legacy 'AgentWorkforce' when it exists and 'Kosmos' does not
// yet (the pre-migration update case), else 'Kosmos'. The JS migration then relocates the
// legacy dir -- with anything this app wrote into it -- to 'Kosmos', and later reads here
// resolve 'Kosmos'. Mirrors the same legacy-vs-new choice install/setup.sh's
// source-channel write makes, for the same reason. Swift cannot require the node store
// module, so this re-derives the one formula rather than being the single source itself.
//
// Residual, accepted: there is no lock across the language boundary, so a TOCTOU window
// exists during the one-time migration -- if this resolves the legacy leaf (Kosmos absent)
// and the JS renameSync(legacy -> Kosmos) completes before the caller's write lands, the
// write (which mkdir's first) re-creates base/AgentWorkforce/ holding one stale coordination
// file the board (now reading Kosmos) never sees. It is NOT data loss (the user's store was
// already relocated to Kosmos), the window is milliseconds and only during a migrating
// update, the file is an ephemeral status/handoff that is rewritten, and the next write here
// resolves Kosmos. Left as-is rather than adding cross-process locking for a self-correcting
// millisecond race.
func storeLeaf(base: URL) -> String {
    let fm = FileManager.default
    var isDir: ObjCBool = false
    let kosmosExists = fm.fileExists(atPath: base.appendingPathComponent("Kosmos").path, isDirectory: &isDir) && isDir.boolValue
    let legacyExists = fm.fileExists(atPath: base.appendingPathComponent("AgentWorkforce").path, isDirectory: &isDir) && isDir.boolValue
    if legacyExists && !kosmosExists { return "AgentWorkforce" }
    return "Kosmos"
}

// MARK: - #2125 slice 3: the native Accessibility trust writer
//
// Accessibility trust is a TCC fact the Node engine CANNOT read (#1344); only a
// native AXIsProcessTrusted call can. engine/a11ystatus.js reads the verdict this
// writes, at store.ROOT/a11y-status.json, and gates the first-run Continue button on
// a POSITIVE checkable:true+trusted:false (fail-safe in every other state). This is
// the writing side of that seam.

// 🔑 THE PATH MUST MATCH engine/store.js's ROOT, or the writer and reader miss each
// other silently (the two-copies-of-one-fact defect). Resolved the SAME way
// boardTokenValue() / relaunchHandoffURL() resolve their dir -- AGENT_WORKFORCE_DATA
// override, else AGENT_WORKFORCE_HOME + Library/Application Support, else the OS
// app-support dir -- plus the shared store-leaf subpath (storeLeaf()). A cross-language seam
// is INHERENTLY two copies (Swift here, JS there), so the guard is not code-sharing
// (impossible across languages) but a test that the two agree: a11ystatus.test.js
// pins the reader path, and the native-writer test pins THIS one against store.ROOT.
// One resolution of the shared store dir (engine/store.js's ROOT), so every file
// the native app and engine pass between them -- file-access-status.json and the
// prompt-request files -- lands in the SAME place: a new shared file names itself here
// rather than re-implementing (and risk mis-copying) the resolution. AGENT_WORKFORCE_DATA
// override, else AGENT_WORKFORCE_HOME + Library/Application Support, else the OS
// app-support dir -- plus the shared store-leaf subpath (storeLeaf()). Mirrors engine/store.js;
// the seam is cross-language so the guard is a test that the two agree, not code-sharing.
//
// a11yStatusURL predates this helper and keeps its OWN inline copy of the same
// resolution: its #2125 writer test pins that inline body, so it is a grandfathered
// exception, not a pattern to copy. New code uses storeFileURL.
func storeFileURL(_ name: String) -> URL? {
    let env = ProcessInfo.processInfo.environment
    let base: URL
    if let dataOverride = env["AGENT_WORKFORCE_DATA"], !dataOverride.isEmpty {
        base = URL(fileURLWithPath: dataOverride)
    } else if let homeOverride = env["AGENT_WORKFORCE_HOME"], !homeOverride.isEmpty {
        base = URL(fileURLWithPath: homeOverride).appendingPathComponent("Library/Application Support")
    } else if let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
        base = dir
    } else {
        return nil
    }
    return base.appendingPathComponent("\(storeLeaf(base: base))/\(name)")
}

func a11yStatusURL() -> URL? {
    let env = ProcessInfo.processInfo.environment
    let base: URL
    if let dataOverride = env["AGENT_WORKFORCE_DATA"], !dataOverride.isEmpty {
        base = URL(fileURLWithPath: dataOverride)
    } else if let homeOverride = env["AGENT_WORKFORCE_HOME"], !homeOverride.isEmpty {
        base = URL(fileURLWithPath: homeOverride).appendingPathComponent("Library/Application Support")
    } else if let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
        base = dir
    } else {
        return nil
    }
    return base.appendingPathComponent("\(storeLeaf(base: base))/a11y-status.json")
}

// The Accessibility trust reading. AXIsProcessTrusted() is the real source; the
// KOSMOS_AXCHECK_FORCE_TRUSTED env override exists ONLY for testing, because a dev
// box with Accessibility already granted returns true unconditionally, so the gating
// (trusted:false) path cannot otherwise be exercised locally (measured 2026-09-04).
// "1"/"true" force trusted, "0"/"false" force not-trusted; any other value -- and its
// absence -- falls through to the real call. The shipped app never sets it.
func axTrustReading() -> Bool {
    if let forced = ProcessInfo.processInfo.environment["KOSMOS_AXCHECK_FORCE_TRUSTED"] {
        let v = forced.lowercased()
        if v == "1" || v == "true" { return true }
        if v == "0" || v == "false" { return false }
    }
    return AXIsProcessTrusted()
}

// Write {"trusted":<bool>,"at":<ISO8601>} where a11ystatus.js reads it. The `at`
// timestamp is load-bearing: the reader treats a verdict older than its
// STALE_AFTER_MS as "cannot check" (fail-safe), so a fresh timestamp on every write
// is what keeps the gate live while the first-run screen polls. Returns false (never
// throws) on a write failure so the caller's exit code reflects it. Hand-built JSON
// so the shape is exactly what a11ystatus.js parses -- a boolean `trusted` and a
// Date.parse-able `at` -- with no encoder surprises; a Swift Bool interpolates as the
// bare `true`/`false` JSON literals.
func writeA11yStatus(trusted: Bool) -> Bool {
    guard let url = a11yStatusURL() else {
        logLine("axcheck: could not resolve the a11y-status path")
        return false
    }
    let at = ISO8601DateFormatter().string(from: Date())
    let json = "{\"trusted\":\(trusted),\"at\":\"\(at)\"}\n"
    do {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(),
                                                withIntermediateDirectories: true)
        try json.write(to: url, atomically: true, encoding: .utf8)
        return true
    } catch {
        logLine("axcheck: could not write a11y-status (\(error.localizedDescription))")
        return false
    }
}

func fileAccessStatusURL() -> URL? {
    storeFileURL("file-access-status.json")
}

// The bundled tmux the agents run under, resolved the SAME way the rest of the
// system resolves it. The bundle stages tmux at <kosmosHome>/tmux/bin/tmux
// (install/kosmos exports PATH="$KOSMOS_HOME/tmux/bin"; build-tmux-bundle.sh
// stages the binary at <bundle>/bin/tmux, and that bundle is $KOSMOS_HOME/tmux).
// An explicit AGENT_WORKFORCE_TMUX_BIN wins, matching how agent creation and the
// first-run machine check pick their tmux, so a test seam or a non-default layout
// is honoured identically for the app and the agents. Returns the first executable
// candidate, or nil (the caller stays fail-safe: no reading rather than a crash).
//
// 🛑 #2189 / #2347 REOPEN, and the whole cascade of Josh's 0.6.40 fresh-install
// re-test. This used to be the hardcoded bare bin/tmux path (kosmosHome plus
// slash-bin-slash-tmux), a path that exists on NO real install -- the bundle puts
// tmux at tmux/bin/tmux, and <kosmosHome>/bin holds only `kosmos`. (The literal is
// spelled out in prose here, not as code, so the regression guard in the test --
// which forbids that exact code literal anywhere in the source -- is not tripped by
// this comment.) So spawnAxHatchUnderTmux's guard was FALSE
// on every real install and EVERY under-tmux hatch silently skipped: the a11y
// prompt never fired (so nothing landed in the Accessibility list -> "no Tmux to
// enable"; note that even when it DOES fire it registers the kosmos-app, not tmux, per
// the #2125 attribution correction in startA11yTrustChecks, so "no Tmux to enable" has
// that second cause too), a11y-status.json was never written (-> promptrequest.nativePresent()
// false -> the on-demand a11y/file-access fires fell back to opening Settings), and
// the file-access prompt never fired on Allow Access. Meanwhile the AGENTS resolve
// tmux correctly (tmux/bin via PATH / AGENT_WORKFORCE_TMUX_BIN), so the prompt still
// fired later at Import -- exactly Josh's "prompts only appear at Import" symptom.
// Measured on a real install: <home>/bin/tmux ABSENT, <home>/tmux/bin/tmux PRESENT.
// Masked on dev boxes (a11y granted broadly) and by tests using a controlled home
// with tmux placed where they expect it. The path MUST match the bundle's real
// layout, not a path no install has.
func resolveBundledTmux(kosmosHome: String) -> String? {
    let fm = FileManager.default
    var candidates: [String] = []
    let env = ProcessInfo.processInfo.environment
    if let override = env["AGENT_WORKFORCE_TMUX_BIN"], !override.isEmpty {
        candidates.append(override)
    }
    candidates.append(kosmosHome + "/tmux/bin/tmux")
    for c in candidates where fm.isExecutableFile(atPath: c) { return c }
    return nil
}

// The file-access reading (#1/#2189, kosmos#2336's sibling seam). "Does the process
// macOS holds responsible for agent file access -- tmux, this hatch's parent -- hold
// the folder grants Screen 2 asks for?" We answer by ATTEMPTING to enumerate the
// protected folders; the attempt is also what makes macOS show the "would like to
// access" prompt on the first undecided access, so one operation both triggers the
// prompt and reads the verdict. Granted only if EVERY probed folder enumerates.
//
// 🛑 THE SAME LOAD-BEARING UNKNOWN AS THE a11y WRITER, and it must not promote to
// prod until the deferred fresh-install verify measures it. On a dev box the terminal
// already holds Full Disk Access, so contentsOfDirectory SUCCEEDS whether or not tmux
// itself holds the grant -- the DENIED arm (a real EPERM on a fresh install) cannot be
// observed here, so "granted:true on this Mac" is not evidence the fresh-install path
// works. The honest reading is emitted unconditionally (no bias default) precisely so
// Josh's fresh-account test CAN verify it. The KOSMOS_FILEACCESS_FORCE_GRANTED override
// exists ONLY for tests, to exercise the granted:false downstream (writer -> engine ->
// gate) without a fresh install. The shipped app never sets it.
//
// 🛑 A SECOND UNKNOWN FOR THE SAME VERIFY: TIMING/REFRESH. This assumes the enumerate
// BLOCKS until the user answers the TCC prompt (the usual behaviour for file-APIs, and
// unlike AXIsProcessTrustedWithOptions, which returns immediately). If it blocks, the
// one probe captures the grant and writes the true verdict. If instead it returns
// immediately while the prompt is async, this writes granted:false at probe time and
// there is NO periodic file-access refresh to correct it later -- unlike a11y, whose
// 60s axcheck timer catches an eventual grant. A re-click recovers (macOS remembers the
// answer, so the second probe reads the settled verdict without re-prompting), but the
// pill would stay red until then. The refresh is deliberately absent: the file-access
// probe IS the prompt, so running it periodically/at-launch would reintroduce the
// fresh-install prompt burst that permflood-2125 (#2125 slice 1) fixed. The correct
// hardening, IF the verify shows the call is async, is a bounded POST-CLICK re-probe
// (never launch-time) with the measured timing -- deferred until the verify says it is
// needed, because building it now needs that same fresh-Mac measurement.

// #3188: the REAL user home, NOT FileManager.homeDirectoryForCurrentUser -- which, under the
// launchd/app-exe hatch, can resolve to a redirected home (an inherited $HOME) so the folder-access
// probe and the scan-hatch clamp touch the wrong tree and false-green with no TCC prompt. This
// REUSES the exact mechanism resolveInstall() already relies on and this file empirically validated
// (see the KOSMOS_APP_TEST_HOME header note and resolveInstall's `realHome` at the same expression):
// NSHomeDirectory() is resolved against the REAL running identity and does NOT honor an inherited/
// spoofable $HOME, and KOSMOS_APP_TEST_HOME is the same testing-only override resolveInstall uses.
// One named place chooses "the real home" for #3188 so it cannot diverge from resolveInstall's copy.
/// KOSMOS_APP_TEST_HOME, with an empty value treated as unset, as installConfigCandidates treats it.
func testHomeOverride() -> String? {
    ProcessInfo.processInfo.environment["KOSMOS_APP_TEST_HOME"].flatMap { $0.isEmpty ? nil : $0 }
}

func realUserHome() -> URL {
    let path = testHomeOverride() ?? NSHomeDirectory()
    return URL(fileURLWithPath: path)
}

func fileAccessReading() -> Bool {
    if let forced = ProcessInfo.processInfo.environment["KOSMOS_FILEACCESS_FORCE_GRANTED"] {
        let v = forced.lowercased()
        if v == "1" || v == "true" { return true }
        if v == "0" || v == "false" { return false }
    }
    // #3188 FIX: resolve the REAL user home, not homeDirectoryForCurrentUser. Under the launchd /
    // app-exe hatch the latter can resolve to a redirected/container home, so the probe enumerates
    // container Documents/Downloads/Desktop (which exist and need no TCC) and never touches the real
    // protected trio -- granted:true with NO prompt, which is the fresh-box false-positive this
    // fixes. realUserHome() resolves the real home via NSHomeDirectory, unaffected by that redirection.
    let osHome = FileManager.default.homeDirectoryForCurrentUser
    let home = realUserHome()
    // #3188 DIAG (kept for the fresh-box fix-verify; removed in a follow-up once verified). Logs BOTH
    // homes so the read is definitive about the cause: osHome != realHome confirms (a) the redirected
    // home was the bug and this fix addresses it; osHome == realHome means the fix is a no-op there,
    // and an enumerate that STILL does not gate against the real home is a distinct macOS finding to
    // escalate, not a silent gap. Written to a store-dir FILE (see writeFileAccessDiag), the
    // proven-readable channel; NOT logLine (its app-log target does not exist on a real install).
    var diag = ["#3188 fileAccessReading diag",
                "osHome=\(osHome.path)",
                "realHome=\(home.path)"]
    // The three folders Screen 2's dialogs govern. Desktop/Documents/Downloads are the TCC-protected
    // trio agent files live in; enumerating each (against the REAL home) triggers ITS OWN prompt and
    // measures ITS grant -- they are three separate TCC services.
    var allGranted = true
    for folder in ["Documents", "Downloads", "Desktop"] {
        let dir = home.appendingPathComponent(folder)
        let enumResult: String
        do {
            let entries = try FileManager.default.contentsOfDirectory(atPath: dir.path)
            enumResult = "ok(entries=\(entries.count))"
        } catch let err as NSError {
            // Not granted (or unreadable). Record it but KEEP PROBING the rest: each
            // enumerate is what fires that folder's prompt, so a single grant-button
            // click must attempt all three or the user sees only the first folder's
            // prompt and has to click again for each remaining one -- the opposite of
            // Josh's #1 ("fire the prompts one after another to hit Allow"). An early
            // return here would surface exactly one of three prompts per click.
            allGranted = false
            enumResult = "THREW(domain=\(err.domain) code=\(err.code))"
        }
        diag.append("folder=\(folder) path=\(dir.path) enumerate=\(enumResult)")
    }
    writeFileAccessDiag(diag.joined(separator: "\n"))
    return allGranted
}

// Write {"granted":<bool>,"at":<ISO8601>} where fileaccessstatus.js reads it. Same
// shape and staleness contract as writeA11yStatus: a fresh `at` keeps the Screen 2
// gate live while the first-run screen polls.
func writeFileAccessStatus(granted: Bool) -> Bool {
    guard let url = fileAccessStatusURL() else {
        logLine("fileaccess: could not resolve the file-access-status path")
        return false
    }
    let at = ISO8601DateFormatter().string(from: Date())
    let json = "{\"granted\":\(granted),\"at\":\"\(at)\"}\n"
    do {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(),
                                                withIntermediateDirectories: true)
        try json.write(to: url, atomically: true, encoding: .utf8)
        return true
    } catch {
        logLine("fileaccess: could not write file-access-status (\(error.localizedDescription))")
        return false
    }
}

// #3188 DIAG (temporary): write the fileAccessReading detail to a store-dir file the test20 re-run
// can read. logLine() targets the app log ($KOSMOS_APP_LOG, else /tmp/kosmos-app-test/app.log),
// which does not exist on a real install (createFile fails silently), so the diagnostic must use the
// SAME store-dir channel writeFileAccessStatus uses -- file-access-status.json lands and is read
// there on test20. Best-effort; never throws. Read it with:
//   cat "$HOME/Library/Application Support/Kosmos/file-access-diag-3188.txt"
// Removed when the fix lands.
func writeFileAccessDiag(_ text: String) {
    guard let url = storeFileURL("file-access-diag-3188.txt") else { return }
    let at = ISO8601DateFormatter().string(from: Date())
    let body = "at=\(at)\n\(text)\n"
    try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(),
                                             withIntermediateDirectories: true)
    try? body.write(to: url, atomically: true, encoding: .utf8)
}

// MARK: - #3 / #2125 follow-up: the import-scan TCC-root walk, done by the APP identity
//
// The find-agents import scan must read the TCC-protected roots (~/Documents deep,
// ~/Downloads + ~/Desktop shallow). Doing that in the ENGINE (node) re-prompts, because
// the S2 grant was taken for the APP-EXE identity, not the engine's. So the ENGINE drops a
// `scan-request.json` and this hatch -- the SAME app-exe spawned under tmux that
// `--kosmos-app-fileaccessprompt` uses (the proven S2 grant path) -- does the readdir + head
// reads under the granted identity and writes `scan-result.json`. It emits RAW MATERIAL only
// (paths + head bytes); ALL agent-detection + dedup stays single-sourced in engine/discover.js
// so there is no Swift/Node divergence. See .claude/plans/scan-tcc-hatch-2125b.md for the
// contract. This walk mirrors the engine's SCAN_SKIP / depth / budget semantics.

// Folder NAMES never descended -- the engine's SCAN_SKIP, kept in sync deliberately (the
// engine still owns detection; this is only the walk shape). Documents/Downloads/Desktop are
// here because a NESTED occurrence during descent is skipped; they still walk as explicit ROOTS.
private let kScanSkip: Set<String> = [
    "node_modules", "target", "vendor", "dist", "build",
    "Library", "Applications", "Music", "Movies", "Pictures", "Downloads",
    "Public", "Desktop", "Documents", "Photos Library.photoslibrary",
]
private struct ScanBudgets {
    var maxDirs = 6000   // matches the engine's SCAN.MAX_DIRS; only used if a request omits budgets
    var maxMdPerDir = 40
    var maxMdReads = 3000
    var readCap = 4000
}

// Read the first `cap` bytes of a file as a UTF-8 string (lossy), never allocating the whole
// file (an agent .md is small, but a mis-placed huge file must not be slurped). Returns nil if
// unreadable (which, for a TCC root before the grant, is exactly the not-granted signal).
private func headBytes(_ path: String, cap: Int) -> String? {
    // O_NOFOLLOW closes the lstat->open TOCTOU atomically: a symlink swapped into a user-writable
    // TCC root between the lstatType check and this open is refused here (open fails with ELOOP)
    // rather than followed. O_NONBLOCK stops a fifo swapped into that same window from blocking.
    // (Parity with the engine's /api/agent-import-file read hardening.)
    let fd = open(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    if fd < 0 { return nil }
    defer { close(fd) }
    var buf = [UInt8](repeating: 0, count: cap)
    let n = read(fd, &buf, cap)
    if n <= 0 { return nil }
    return String(decoding: buf[0..<n], as: UTF8.self)
}

/* #3/#2125 -- THE NO-SYMLINK-ESCAPE GUARD (engine parity, discover.js). The TCC roots
   (~/Documents, ~/Downloads, ~/Desktop) are USER-WRITABLE, so a symlink dropped there could
   steer this privileged walk out of the tree -- a symlinked dir into /etc or another user's
   home, or a symlinked `foo.md` pointing at an arbitrary readable file whose first bytes would
   surface as a find-agents preview. The engine refuses exactly this with `lstat` (a symlinked
   dir reports isDirectory()===false and is not descended; readClaudeHead lstat-refuses a
   symlinked file). `attributesOfItem` does NOT follow a final symlink (lstat semantics), so it
   reports `.typeSymbolicLink` for a link; we descend only a real directory and read only a real
   regular file. This is the escape "this module family has shipped six times"; do not relax it. */
private func lstatType(_ path: String) -> FileAttributeType? {
    guard let attrs = try? FileManager.default.attributesOfItem(atPath: path) else { return nil }
    return attrs[.type] as? FileAttributeType
}

// Walk the requested roots under the granted app identity and write scan-result.json.
// Returns true on a written result (even an empty one); false only if the request/result
// paths cannot be resolved. Never throws out: a per-entry failure is recorded, not fatal --
// an unreadable TCC root simply yields no rows (the grant is not there), which is a valid
// answer, not an error.
func scanUnderGrant() -> Bool {
    // The watcher has already atomically renamed scan-request.json -> scan-request.inflight
    // (the consume, so successive 1.5s ticks cannot launch a second walk). This hatch reads
    // the claimed file and removes it when done.
    guard let reqURL = storeFileURL("scan-request.inflight"),
          let outURL = storeFileURL("scan-result.json") else {
        logLine("scan: could not resolve scan-request/scan-result paths")
        return false
    }
    // Parse the request. A missing/garbage request is not a crash: write a bounded-empty
    // result so the engine's poll never hangs waiting on a hatch that had nothing to do.
    var roots: [[String: Any]] = []
    var budgets = ScanBudgets()
    var nonce = ""
    if let data = try? Data(contentsOf: reqURL),
       let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
        roots = (obj["roots"] as? [[String: Any]]) ?? []
        nonce = (obj["req"] as? String) ?? ""
        if let b = obj["budgets"] as? [String: Any] {
            if let v = b["maxDirs"] as? Int { budgets.maxDirs = v }
            if let v = b["maxMdPerDir"] as? Int { budgets.maxMdPerDir = v }
            if let v = b["maxMdReads"] as? Int { budgets.maxMdReads = v }
            if let v = b["readCap"] as? Int { budgets.readCap = v }
        }
    } else {
        logLine("scan: no readable scan-request.json; writing bounded-empty result")
    }

    let fm = FileManager.default
    var dirsOut: [[String: Any]] = []
    var looseOut: [[String: Any]] = []
    var visited = Set<String>()      // canonical realpaths already walked
    var dirCount = 0
    var mdReads = 0
    var boundedDirs = false
    var boundedImportable = false

    // Resolve to a canonical realpath so three aliases of one physical dir are walked once
    // (the engine dedups by realpath for the same reason): $HOME re-reaching a curated parent,
    // a case-variant on the case-insensitive default FS, and a symlinked root.
    func canon(_ p: String) -> String { URL(fileURLWithPath: p).resolvingSymlinksInPath().path }

    // One directory: read its instruction-file heads (folder-agent material) and, when the
    // root is importOnly, its loose .md heads (importable material). Then descend, honouring
    // SCAN_SKIP, dotdirs, depth and budgets.
    func walk(_ dir: String, depth: Int, importOnly: Bool) {
        if dirCount >= budgets.maxDirs { boundedDirs = true; return }
        let real = canon(dir)
        if visited.contains(real) { return }
        visited.insert(real)
        dirCount += 1

        let entries: [String]
        do { entries = try fm.contentsOfDirectory(atPath: dir) }
        catch { return }   // unreadable (e.g. TCC not granted) -> no rows from here

        // Folder-agent material: the folder's CLAUDE.md head (engine parity -- the connect
        // scan's byDir path reads CLAUDE.md only; AGENTS.md/GEMINI.md folder-agents are owned
        // by found()/foundCodex/foundGemini, which do NOT walk here). Non-importOnly roots
        // only, matching the engine's `!cur.importOnly` gate.
        if !importOnly {
            let file = (dir as NSString).appendingPathComponent("CLAUDE.md")
            // Regular file ONLY (lstat, not fileExists which follows symlinks): a symlinked
            // CLAUDE.md must not have an out-of-tree file's bytes read into a preview.
            // NO detected-equivalent row cap here: DETECTION is single-sourced in the engine, so a
            // raw-emission cap (counting non-agent CLAUDE.mds too) would drop real agents enumerated
            // after the cap. Emission is bounded by the READ budgets (maxDirs folders, one CLAUDE.md
            // read each) -- the same bound the engine walk uses -- and the engine merge caps the
            // DETECTED rows.
            if lstatType(file) == .typeRegular, let head = headBytes(file, cap: budgets.readCap) {
                dirsOut.append(["dir": dir, "instr": ["file": file, "head": head]])
            }
        }

        // Importable loose agent FILES -- runs on BOTH normal and importOnly roots (engine
        // parity, #1652). `.md`/`.markdown`, excluding the folder-agent markers claude.md and
        // agents.md (lowercased), bounded per-dir and by the global head-read budget.
        var perDir = 0
        for name in entries {
            let lower = name.lowercased()
            guard lower.hasSuffix(".md") || lower.hasSuffix(".markdown") else { continue }
            if lower == "claude.md" || lower == "agents.md" { continue }
            if perDir >= budgets.maxMdPerDir { boundedImportable = true; break }
            if mdReads >= budgets.maxMdReads { boundedImportable = true; break }
            // NO detected-equivalent looseOut cap: emission is bounded by maxMdReads (the engine's
            // own loose-read budget); a raw cap counting non-agent .md files would drop real agent
            // files sorted after it (readdir order is arbitrary). The engine merge caps DETECTED rows.
            let file = (dir as NSString).appendingPathComponent(name)
            // Regular file ONLY (lstat) -- refuse a symlinked .md, same no-escape guard.
            guard lstatType(file) == .typeRegular else { continue }
            if let head = headBytes(file, cap: budgets.readCap) {
                mdReads += 1
                perDir += 1
                looseOut.append(["file": file, "head": head])
            }
        }

        // Descend.
        if depth <= 0 { return }
        for name in entries {
            if name.hasPrefix(".") { continue }          // every dotdir skipped by rule
            if kScanSkip.contains(name) { continue }     // build/vendor output + macOS homes
            let child = (dir as NSString).appendingPathComponent(name)
            // lstat, NOT fileExists: refuse a symlinked directory so the walk cannot be steered
            // OUT of the TCC tree by a symlink in a user-writable folder (engine parity). Only a
            // REAL directory is descended.
            guard lstatType(child) == .typeDirectory else { continue }
            walk(child, depth: depth - 1, importOnly: importOnly)
        }
    }

    // CONFUSED-DEPUTY GUARD: this hatch holds the app's broad Files-and-Folders grant, so it must
    // only ever walk the THREE expected TCC roots. scan-request.json lives in the user's own
    // Application Support, but a same-user process WITHOUT a Documents grant could still write one
    // naming arbitrary paths and harvest the head bytes from the world-of-same-user-readable
    // scan-result.json -- a within-user privilege escalation. Clamp to ~/Documents, ~/Downloads,
    // ~/Desktop (canonicalised), refusing anything else, so a forged request cannot redirect the
    // grant. The engine only ever sends these three.
    // #3188: the allowlist MUST use the REAL user home, not homeDirectoryForCurrentUser. The engine
    // computes the roots it sends from node's os.homedir() (engine/discover.js:968, 1018 -- the real
    // passwd home; node is not sandboxed), so a redirected/container homeDirectoryForCurrentUser here
    // would build a container-home allowlist that REFUSES the engine's real-home roots ("refusing
    // non-TCC-root") -> the scan walks nothing and finds no agents even after the check flips green.
    // realUserHome() (NSHomeDirectory) matches os.homedir(), so the clamp aligns with what the engine
    // sends; it still restricts to exactly the three real-home TCC roots, so the confused-deputy guard
    // holds.
    let home = realUserHome()
    // Test seam, mirroring the engine's AGENT_WORKFORCE_SCAN_ROOTS override: a path-delimited list
    // REPLACES the allowlist so a fixture tree can be walked under test. Unset in production ->
    // exactly the three TCC roots.
    let allowedRoots: Set<String>
    if let override = ProcessInfo.processInfo.environment["AGENT_WORKFORCE_SCAN_ALLOW_ROOTS"], !override.isEmpty {
        allowedRoots = Set(override.split(separator: ":").map {
            URL(fileURLWithPath: String($0)).resolvingSymlinksInPath().path
        })
    } else {
        allowedRoots = Set(["Documents", "Downloads", "Desktop"].map {
            home.appendingPathComponent($0).resolvingSymlinksInPath().path
        })
    }
    for r in roots {
        guard let dir = r["dir"] as? String else { continue }
        let canonDir = URL(fileURLWithPath: dir).resolvingSymlinksInPath().path
        guard allowedRoots.contains(canonDir) else {
            logLine("scan: refusing non-TCC-root \(dir) (confused-deputy guard)")
            continue
        }
        let maxDepth = (r["maxDepth"] as? Int) ?? 4
        let importOnly = (r["importOnly"] as? Bool) ?? false
        walk(canonDir, depth: maxDepth, importOnly: importOnly)
    }

    let result: [String: Any] = [
        "ok": true,
        "req": nonce,
        "dirs": dirsOut,
        "loose": looseOut,
        "bounded": ["dirs": boundedDirs, "count": false, "importable": boundedImportable, "visited": dirCount],
    ]
    do {
        let data = try JSONSerialization.data(withJSONObject: result, options: [])
        try fm.createDirectory(at: outURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: outURL, options: .atomic)   // atomic: the engine never reads a torn result
        // Remove the claimed request AFTER the result lands, not before: in the window between a
        // remove and the write, defaultTccScan would see no result AND no pending request/inflight
        // and drop a fresh scan-request.json -> a redundant second walk. (Non-fatal if it fails:
        // the watcher only ever renames a fresh scan-request.json into .inflight.)
        try? fm.removeItem(at: reqURL)
        return true
    } catch {
        logLine("scan: could not write scan-result.json (\(error.localizedDescription))")
        return false
    }
}

// MARK: - #2124 single-instance handoff
//
// A fresh install ran MULTIPLE Kosmos instances: the installer launches a copy,
// and the dragged /Applications copy is a DIFFERENT bundle PATH, which LaunchServices
// treats as a separate app (single-instance is keyed on path, not just bundle id). So
// applicationDidFinishLaunching now dedups by bundle id: if another instance is already
// running, it activates that one and exits, so the FIRST instance to launch stays THE
// app and later duplicates fold into it. (Whether that first launch is the /Applications
// copy depends on the installer's launch path -- the install-location tangle is the
// pre-existing, deliberately-deferred residual noted in the plan, not settled here.)
//
// 🛑 THE ONE EXCEPTION IS #2094's SELF-UPDATE RELAUNCH. There, the EXITING stale
// instance deliberately launches a fresh copy that shares its bundle id and then exits;
// if the fresh copy deduped-by-activation it would land on the stale one and, once the
// stale one terminates, quit to NOTHING. So the relaunch hands the fresh copy an EXPLICIT
// handoff signal, and the fresh copy skips the dedup when it sees it. The signal is
// carried TWO ways, and either one suffices, because the failure of the signal is the
// quit-to-nothing bug and must not depend on a single fragile channel:
//   1. A launch-environment variable set on the relaunch's OpenConfiguration -- handed
//      directly to the new process, no disk, no timing window, and PROCESS-SPECIFIC (only
//      the fresh copy inherits it). This is the robust primary.
//   2. A short-TTL token file the exiting instance writes -- a belt-and-suspenders
//      fallback in case the environment does not propagate, exactly the written token
//      the design called for.
// A NORMAL user launch (double-click, dock, installer) carries neither, so it dedups.
//
// ⚠️ The token is GLOBAL, not process-specific: it cannot be, because a process-targeted
// token would need a secret handed to the fresh copy, which is exactly what channel 1
// already is. So in a narrow race -- a manual launch double-clicked in the sub-second
// window between the exiting instance writing the token and the fresh copy consuming it --
// the manual launch could read the token and skip its own dedup, ending up as a second
// window. This is accepted deliberately: channel 1 protects the INTENDED fresh copy
// regardless (it is process-specific), the window is a coincidence of manual timing during
// an auto-update, and the harm is one recoverable extra window -- far less than the
// quit-to-nothing the token exists to prevent. Removing the token to close the race would
// drop the defense-in-depth the design called for, so it stays.

let kRelaunchHandoffEnvKey = "KOSMOS_RELAUNCH_HANDOFF"
let kRelaunchHandoffTTL: TimeInterval = 30  // a relaunch's fresh copy launches within a second or two

/* #6158: A RESTART NOBODY ASKED FOR NEVER TAKES FOCUS. The silent restart onto a new version runs while another app
   is in front once the Mac has had no input for relaunchQuietSeconds, and an agent driving the iOS Simulator from a
   script makes no input, so the new copy (opened activating, then activating itself at launch) took focus from the
   simulator mid-verification, once per new version. The fresh copy of such a restart is opened without activating and
   is told so in its launch environment; it then does not activate itself either. A restart the person pressed Restart
   for, or one made while Kosmos was already in front, comes to the front as before. */
let kRelaunchQuietEnvKey = "KOSMOS_RELAUNCH_QUIET"
/* kosmos#10116 review 4: a restart made while the window was put away (closed while Kosmos keeps running, or in the Dock)
   opens the fresh copy the same way, so a laptop that keeps Kosmos running with its window closed still moves onto the
   update without its window reappearing. "hidden", "mini" or "apphidden" (Cmd-H); one-shot, as the quiet key. */
let kRelaunchPutAwayEnvKey = "KOSMOS_RELAUNCH_PUTAWAY"
func consumePutAwayRelaunch() -> String? {
    let v = ProcessInfo.processInfo.environment[kRelaunchPutAwayEnvKey]
    unsetenv(kRelaunchPutAwayEnvKey)
    return v == "hidden" || v == "mini" || v == "apphidden" ? v : nil
}
/// Whether a relaunch may bring the fresh copy to the front: only if the person asked, or Kosmos was already in front.
func relaunchMayActivate(asked: Bool, wasActive: Bool) -> Bool { asked || wasActive }
/// One-shot, as the handoff: read, then unset, so the board this copy starts (it copies the environment) and any later
/// relaunch never inherit it. Unlike the handoff it has no token-file fallback: if the environment did not arrive, the
/// open itself still did not activate (conf.activates), and only this copy's own activate would bring it forward.
func consumeQuietRelaunch() -> Bool {
    let quiet = ProcessInfo.processInfo.environment[kRelaunchQuietEnvKey] == "1"
    unsetenv(kRelaunchQuietEnvKey)
    return quiet
}

// The handoff token file, resolved the SAME way boardTokenValue() resolves its dir, so
// the exiting instance and the fresh copy (same user, same env) agree on the path.
func relaunchHandoffURL() -> URL? {
    let env = ProcessInfo.processInfo.environment
    let base: URL
    if let dataOverride = env["AGENT_WORKFORCE_DATA"], !dataOverride.isEmpty {
        base = URL(fileURLWithPath: dataOverride)
    } else if let homeOverride = env["AGENT_WORKFORCE_HOME"], !homeOverride.isEmpty {
        base = URL(fileURLWithPath: homeOverride).appendingPathComponent("Library/Application Support")
    } else if let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
        base = dir
    } else {
        return nil
    }
    return base.appendingPathComponent("\(storeLeaf(base: base))/relaunch-handoff")
}

// Called by the EXITING instance right before it opens the fresh copy. Best-effort: a
// write failure is logged, not fatal, because the environment handoff (channel 1) is the
// primary and does not touch disk.
func writeRelaunchHandoffToken() {
    guard let url = relaunchHandoffURL() else { return }
    do {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(),
                                                withIntermediateDirectories: true)
        try String(Date().timeIntervalSince1970).write(to: url, atomically: true, encoding: .utf8)
    } catch {
        logLine("relaunch-handoff: could not write token (\(error.localizedDescription)); env handoff still stands")
    }
}

// Called by a FRESH instance at launch. Returns true iff this launch is a #2094 relaunch
// handoff (via the env var OR a fresh token file), and CONSUMES both so the signal is
// one-shot: the token FILE is removed, and the env var is unset in THIS process so it
// neither lingers nor propagates to descendants. That propagation matters -- the engine
// subprocess startBoard spawns copies the current environment, and a stale handoff carried
// into any descendant that later launched the GUI would wrongly skip the dedup.
func consumeFreshRelaunchHandoff(now: Date = Date()) -> Bool {
    var handoff = false
    if let raw = ProcessInfo.processInfo.environment[kRelaunchHandoffEnvKey], !raw.isEmpty {
        handoff = true
    }
    // Unset unconditionally: the signal is one-shot, and it must not survive to be
    // inherited by a descendant process (startBoard copies the current environment).
    unsetenv(kRelaunchHandoffEnvKey)
    if let url = relaunchHandoffURL() {
        if let raw = try? String(contentsOf: url, encoding: .utf8),
           let written = Double(raw.trimmingCharacters(in: .whitespacesAndNewlines)),
           now.timeIntervalSince1970 - written <= kRelaunchHandoffTTL,
           now.timeIntervalSince1970 - written >= 0 {
            handoff = true
        }
        // Always delete: the signal is one-shot, and a lingering token must not exclude
        // a later launch. That exclusion is NOT harmless when another instance is up --
        // it is exactly the duplicate #2124 prevents -- which is why the relaunch-failure
        // path removes the token too rather than letting it ride out its TTL.
        try? FileManager.default.removeItem(at: url)
    }
    return handoff
}

// Another running instance of THIS app (same bundle id, different process), or nil.
//
// ⚠️ ACCEPTED RESIDUAL: this is a runtime ENUMERATION, so it cannot close a truly
// simultaneous-launch race -- two copies opened in the same instant can each enumerate
// before the other has registered as running, see nil, and both proceed. Closing that
// window would need an OS-level launch lock, out of scope for #2124 and a launch-critical
// change of its own. It does NOT affect the reported #2124 bug, which is SEQUENTIAL: the
// installer launches its copy, then the user later drags to /Applications and opens that
// one -- seconds apart, so the second enumeration sees the first.
func otherRunningInstance() -> NSRunningApplication? {
    guard let bid = Bundle.main.bundleIdentifier else { return nil }
    let me = ProcessInfo.processInfo.processIdentifier
    return NSRunningApplication.runningApplications(withBundleIdentifier: bid)
        .first { $0.processIdentifier != me }
}

// The pure decision, factored out so both arms are unit-assertable without a window
// server: defer to (activate + exit for) an existing instance ONLY on a normal launch
// with another instance up. A relaunch handoff NEVER defers (that is the #2094 carve-out).
//   (a) duplicate launch:      handoff=false, other=true  -> true  (dedup fires)
//   (b) #2094 relaunch:        handoff=true,  other=true  -> false (excluded; fresh survives)
//   normal single launch:      handoff=false, other=false -> false
//   relaunch, stale already gone: handoff=true, other=false -> false
func shouldDeferToExistingInstance(handoff: Bool, otherRunning: Bool) -> Bool {
    return !handoff && otherRunning
}

// A board URL with the token added as a `?token=` query item, for a WebView load:
// the board validates it, sets an httpOnly cookie, and redirects to the clean URL,
// so subsequent same-origin requests carry the cookie automatically. Adds nothing
// when there is no token (a non-enforcing board) or when a `token` item is already
// present, and preserves any existing query rather than clobbering it (so a
// KOSMOS_URL override that already carries `?first-run=1` keeps it).
func tokenizedBoardURL(_ urlString: String) -> URL? {
    guard var comps = URLComponents(string: urlString) else { return URL(string: urlString) }
    if let tok = boardTokenValue(),
       !(comps.queryItems ?? []).contains(where: { $0.name == "token" }) {
        var items = comps.queryItems ?? []
        items.append(URLQueryItem(name: "token", value: tok))
        comps.queryItems = items
    }
    return comps.url ?? URL(string: urlString)
}

/// #6358: PURE, for --kosmos-app-mode-selftest. Whether the page's "signed out" message signs the window in again
/// now. The board ends every browser session when it restarts, and the app, which reads board.token itself, signs
/// back in by loading the board with `?token=`. At most once per `signInAgainMinGap`, so a token the board refuses
/// does not reload the window in a loop. `last` is nil when the app has not tried yet.
let signInAgainMinGap: TimeInterval = 60
func shouldSignInAgain(now: TimeInterval, last: TimeInterval?) -> Bool {
    guard let last = last else { return true }
    return now - last >= signInAgainMinGap
}

/// #6358: PURE, for --kosmos-app-mode-selftest. The page the window signs in again on, as the address the board
/// token is then added to. Only this board's OWN origin (plain http, its host and port, no user) keeps the page the
/// person was on; anything else, a Kosmos+ page included (isBoardPage counts those as board pages), becomes the board's
/// front page, so the token is never added to an address that is not this board. A `token`, `signin` or `boot` item
/// already in the kept page is dropped, so the token added next is the one in board.token now, not one the address
/// carried.
func signInAgainPage(_ committed: URL?, board: (host: String, port: Int)) -> String {
    let front = "http://\(board.host):\(board.port)/"
    guard let u = committed, u.user == nil, u.password == nil, u.scheme?.lowercased() == "http",
          let host = u.host?.lowercased(), host == board.host.lowercased(), (u.port ?? 80) == board.port,
          var comps = URLComponents(url: u, resolvingAgainstBaseURL: false)
    else { return front }
    if let items = comps.queryItems {
        let kept = items.filter { $0.name != "token" && $0.name != "signin" && $0.name != "boot" }
        comps.queryItems = kept.isEmpty ? nil : kept
    }
    return comps.url?.absoluteString ?? front
}

/// #6358: PURE, for --kosmos-app-mode-selftest. Whether the board REFUSED the window's last sign-in, from the board's
/// own answer: an accepted `?token=` is redirected to the clean address, a refused one is not, so the page the window
/// committed on this board still carries `token=`. A board that was down never commits a page at all (the board's
/// service worker leaves sign-in navigations to the network), which is no refusal. And only a refusal of the token
/// held NOW counts: if board.token changed since (rotated, or rewritten by a start), one more sign-in may work.
func signInWasRefused(_ committed: URL?, board: (host: String, port: Int), current: String?) -> Bool {
    guard let current = current, let u = committed, u.scheme?.lowercased() == "http",
          u.host?.lowercased() == board.host.lowercased(), (u.port ?? 80) == board.port,
          let items = URLComponents(url: u, resolvingAgainstBaseURL: false)?.queryItems else { return false }
    return items.contains { $0.name == "token" && $0.value == current }
}

/// #6358: PURE, for --kosmos-app-mode-selftest. What the app does with the page's "signed out": sign in again; wait
/// (inside the once-a-minute limit); or give up, once, when the board refused the sign-in (signInWasRefused), there
/// is no board token to sign in with, or `signInAgainTries` sign-ins in a row brought no good read (accepted, but the
/// window still ends up signed out, so another would only reload it for nothing). Giving up loads a page that says to quit and reopen Kosmos; the app then stays
/// out of it until a board read works (the page's badge post), which in practice means Kosmos is reopened.
enum SignInAgain { case signIn, wait, giveUp, stay }
let signInAgainTries = 3
func signInAgainDecision(now: TimeInterval, last: TimeInterval?, refused: Bool, haveToken: Bool, gaveUp: Bool,
                         triesWithoutRead: Int = 0) -> SignInAgain {
    if gaveUp { return .stay }
    if refused || !haveToken || triesWithoutRead >= signInAgainTries { return .giveUp }
    return shouldSignInAgain(now: now, last: last) ? .signIn : .wait
}

/* #6358: the page's "this window is signed out" message. Only the board's own page is heard, as for the badge
   below: a page from anywhere else cannot make the window load the board with its token. */
final class SigninMessageProxy: NSObject, WKScriptMessageHandler {
    weak var owner: AppDelegate?
    init(_ owner: AppDelegate) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let owner else { return }
        let origin = message.frameInfo.securityOrigin
        guard owner.isBoardOrigin(host: origin.host, port: origin.port, scheme: origin.protocol) else { return }
        owner.pageSaysSignedOut()
    }
}

/// #6358: PURE, for --kosmos-app-mode-selftest. A URL as the app's log may show it: a `token` query item (the one
/// tokenizedBoardURL adds) reads `token=hidden`, and everything else is kept.
func urlForLog(_ url: URL) -> String {
    guard var comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
          let items = comps.queryItems, items.contains(where: { $0.name == "token" }) else { return url.absoluteString }
    comps.queryItems = items.map { $0.name == "token" ? URLQueryItem(name: "token", value: "hidden") : $0 }
    return comps.url?.absoluteString ?? "(a board address)"
}

/* #3996: the page's waiting count, handed to the app. A separate object held WEAKLY to the app:
   WKUserContentController keeps its handlers alive, and holding the AppDelegate there would be a
   cycle. Only the board's own page is heard: the main frame at the board's own address and port
   (the app loads nothing else there, but a main frame could be sent to another local service). */
/// kosmos#10049: the board window's web view. Its only addition: it knows when the PERSON picked "Open Link" or
/// "Open Link in New Window" from the right-click menu. Such a pick reaches the app exactly as a page's own
/// window.open does (no link activation, no button), so without this a person's pick of a link to another port on
/// this computer could not be told from a page opening one by itself, and was refused (review 3, measured).
final class KosmosWKWebView: WKWebView {
    /// Until when a new window counts as the person's own pick from the menu (1 s from the pick). The next link
    /// navigation or new window of any kind ends it, whichever it is.
    var personPickedOpenLinkUntil = Date.distantPast
    private var menuRelays: [OpenLinkMenuRelay] = []
    /// Only the local-load selftest sets this: the menu item to pick as soon as the menu is about to open.
    static var menuPickForSelftest: String?
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        menuRelays = []
        for item in menu.items {
            guard let id = item.identifier?.rawValue, id == "WKMenuItemIdentifierOpenLink" || id == "WKMenuItemIdentifierOpenLinkInNewWindow",
                  let action = item.action, !(item.target is OpenLinkMenuRelay) else { continue }
            let relay = OpenLinkMenuRelay(web: self, target: item.target, action: action)
            menuRelays.append(relay)
            item.target = relay
            item.action = #selector(OpenLinkMenuRelay.picked(_:))
        }
        if let pick = KosmosWKWebView.menuPickForSelftest {
            if let item = menu.items.first(where: { $0.identifier?.rawValue == pick }), let action = item.action { NSApp.sendAction(action, to: item.target, from: item) }
            DispatchQueue.main.async { menu.cancelTrackingWithoutAnimation() }
            RunLoop.main.perform(inModes: [.eventTracking, .common, .default]) { menu.cancelTrackingWithoutAnimation() }
        }
    }
}
/// Stands between one menu item and the web view's own handler for it: notes the pick, then hands it on unchanged.
final class OpenLinkMenuRelay: NSObject {
    private weak var web: KosmosWKWebView?
    private weak var target: AnyObject?
    private let action: Selector
    init(web: KosmosWKWebView, target: AnyObject?, action: Selector) { self.web = web; self.target = target; self.action = action }
    @objc func picked(_ sender: Any?) {
        web?.personPickedOpenLinkUntil = Date().addingTimeInterval(1)
        NSApp.sendAction(action, to: target, from: sender)
    }
}

final class BadgeMessageProxy: NSObject, WKScriptMessageHandler {
    weak var owner: AppDelegate?
    init(_ owner: AppDelegate) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let owner else { return }
        let origin = message.frameInfo.securityOrigin
        guard owner.isBoardOrigin(host: origin.host, port: origin.port, scheme: origin.protocol) else { return }
        owner.pageSaidWaiting(message.body)
    }
}

/* #4356: the first screen's choice, handed to the app. Held weakly, as BadgeMessageProxy is, and
   heard only from the board's address in the main frame, and only while the app is asking
   (pageChoseMode): another origin cannot pick this computer's mode.
   ⚠️ The same trust as the Dock badge: "the page at 127.0.0.1:<this install's port>". A different
   process answering on that port (a stale or misconfigured install) would be trusted too. Accepted
   (review round 20): per-account ports make it rare, a choice is taken only while the app asks, and
   what posts it is the person's own click on the screen they see; only a hostile local process
   could post one unasked, and that computer is already not ours to defend here. */
/// kosmos#8120: PURE. "scheme://host[:port]" for a page's origin, the form a saved file's origin is kept in.
func pageOrigin(protocol scheme: String, host: String, port: Int) -> String {
    scheme.lowercased() + "://" + host.lowercased() + (port > 0 ? ":\(port)" : "")
}
func pageOrigin(of url: URL?) -> String? {
    guard let url, let scheme = url.scheme, let host = url.host else { return nil }
    // The scheme's own port is written as none, as WebKit's securityOrigin gives it (round 7: https://h:443 is https://h).
    let p = url.port ?? 0, s = scheme.lowercased()
    return pageOrigin(protocol: scheme, host: host, port: (s == "https" && p == 443) || (s == "http" && p == 80) ? 0 : p)
}
/// kosmos#8120: PURE. The id in the page's Show in Finder message, {reveal: <whole number>}, or nil for anything else
/// (true, a fraction, a string, a missing field): a page cannot name a download by any other shape.
func revealId(from body: Any) -> Int? {
    guard let d = body as? [String: Any], let n = d["reveal"] as? NSNumber, CFGetTypeID(n) == CFNumberGetTypeID(),
          n.doubleValue == n.doubleValue.rounded(), n.doubleValue >= 1, n.doubleValue < 1e9 else { return nil }
    return n.intValue
}
/// kosmos#8120: PURE. The page's key for one download click: the `kdl` query value it put on the address, digits and
/// letters only, at most 24, or nil. A download without one (a folder zip, a room link) is not told to the page.
func downloadKey(_ url: URL?) -> String? {
    guard let url, let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
          let v = items.first(where: { $0.name == "kdl" })?.value, !v.isEmpty, v.count <= 24,
          v.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber) }) else { return nil }
    return v
}

/* kosmos#8120 (Josh 11-06: "I hit it three times before I was like, Well I don't really see that anything's happening"):
   the page's half of saying a download saved. Its presence is how the page knows this app will tell it `saving`,
   `saved` and `failed` (tellPageDownload, tellPageKey), each carrying the page's own key for that click (the `kdl` query
   value it put on the download's address), so the page matches every answer to its own click and to nothing else. Its
   one message, {reveal: <id>}, shows in Finder a file THIS app saved, by the id it gave that download, and only for the
   page at the same origin that saved it. The page never names a path. Heard from the main frame of the board or of a Kosmos+
   computer's page: the two places a download is made from. */
final class DownloadMessageProxy: NSObject, WKScriptMessageHandler {
    weak var owner: AppDelegate?
    init(_ owner: AppDelegate) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let owner else { return }
        let origin = message.frameInfo.securityOrigin
        let page = URL(string: "\(origin.protocol)://\(origin.host)" + (origin.port > 0 ? ":\(origin.port)" : ""))
        guard owner.isBoardOrigin(host: origin.host, port: origin.port, scheme: origin.protocol)
                || (page.map(isKosmosPlusURL) ?? false) else { return }
        guard let id = revealId(from: message.body) else { return }
        if !owner.revealSavedDownload(id, from: pageOrigin(protocol: origin.protocol, host: origin.host, port: origin.port)) {
            // Said in the page: the file is not where it was saved any more (or was saved too long ago to be shown).
            message.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('kosmos-download', { detail: { state: 'revealfailed', id: \(id) } }))", completionHandler: nil)
        }
    }
}

/* kosmos#9827 (Josh 12-03 15:18: the ding on his Mac was the PHONE's push, mirrored by macOS, so a click opened iPhone
   Mirroring): the page says an agent's message arrived, and the app posts its OWN notification, whose click brings this
   window to the front on that conversation. Heard from the main frame of the board or of a Kosmos+ computer's page, the
   same two places DownloadMessageProxy hears: Josh's app usually shows another computer's board (connect mode), and the
   page's own poll is what sees the message there. The page sends {kind, session, agent, open}; never a message's words. */
final class NoticeMessageProxy: NSObject, WKScriptMessageHandler {
    weak var owner: AppDelegate?
    init(_ owner: AppDelegate) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let owner else { return }
        let origin = message.frameInfo.securityOrigin
        let page = URL(string: "\(origin.protocol)://\(origin.host)" + (origin.port > 0 ? ":\(origin.port)" : ""))
        guard owner.isBoardOrigin(host: origin.host, port: origin.port, scheme: origin.protocol)
                || (page.map(isKosmosPlusURL) ?? false) else { return }
        owner.pageSaidNotice(message.body, from: pageOrigin(protocol: origin.protocol, host: origin.host, port: origin.port))
    }
}

/// kosmos#9827: one notice the page asked for, read by AppDelegate.macNotice(from:) (PURE, for --kosmos-app-notice-selftest).
struct MacNotice: Equatable {
    let session: String
    let title: String
    let open: Bool   // the page has this agent's conversation open
    var ring = false  // the page's own pop left this message out (it never pops for the open agent), so the notice rings
}

/// kosmos#9827: what a click on a notice does, from what the window shows (PURE, for --kosmos-app-notice-selftest).
enum NoticeClick: Equatable { case open, hold, frontOnly }

extension AppDelegate: UNUserNotificationCenterDelegate {
    /* The words are the phone's (relay coordinator/src/push.rs notice_text and KIND_VERBS): "<Agent> <verb>", an empty
       name reads "An agent". A kind outside this list is refused here rather than given the phone's catch-all. The page
       sends `replied` for a direct message, and since kosmos#10611 the other three for the board's project, needs-you
       and ready pushes, whose session is "project:<id>", "needs:<session>" or "ready:<session>" (web/index.html macNoticeNew). */
    static let macNoticeVerbs: [String: String] = ["replied": "replied", "needs_you": "needs you", "posted": "posted",
                                                   "ready": "has work ready for you"]
    static func macNoticeSessionOK(_ s: String) -> Bool {
        !s.isEmpty && s.count <= 200 && !s.unicodeScalars.contains { CharacterSet.controlCharacters.contains($0) }
    }
    static func macNotice(from body: Any?) -> MacNotice? {
        guard let d = body as? [String: Any],
              let kind = d["kind"] as? String, let verb = macNoticeVerbs[kind],
              let session = d["session"] as? String, macNoticeSessionOK(session) else { return nil }
        let raw = (d["agent"] as? String) ?? ""
        let clean = String(String.UnicodeScalarView(raw.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) }))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let name = clean.isEmpty ? "An agent" : String(clean.prefix(80))
        // true only as a real boolean: 1 is an NSNumber too, and a page that sends a number has not said "open".
        let open = (d["open"] as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() && $0.boolValue } ?? false
        let ring = (d["ring"] as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() && $0.boolValue } ?? false
        return MacNotice(session: session, title: "\(name) \(verb)", open: open, ring: ring)
    }
    /* A click opens the conversation only on the page that posted the notice, once it has loaded. A click that launched
       Kosmos, or one made during a load, is held; and a page that finishes loading but is not that page (the own board,
       or the Kosmos+ sign-in, before the remembered computer) keeps holding it: the right page may load next. A fully
       loaded other page means the person is elsewhere now: Kosmos only comes to the front. */
    static func noticeClickAction(showing: String?, loading: Bool, pageJustLoaded: Bool, asked: String) -> NoticeClick {
        if showing == asked && (pageJustLoaded || !loading) { return .open }
        if pageJustLoaded || showing == nil || loading { return .hold }
        return .frontOnly
    }
    /// Whether to post: switched on, and not while the person is looking at that very conversation in Kosmos.
    static func shouldPostMacNotice(on: Bool, appFront: Bool, open: Bool) -> Bool { on && !(appFront && open) }

    /* kosmos#9827 slice 2 (Josh 12-05 12:39: his Mac's notices still opened iPhone Mirroring; Splinter's ruling 12:41): while
       the Mac is IN USE and CAN SHOW Kosmos's own notice, the page tells its board, which then holds the phone's push for
       a message the Mac shows, so macOS has no iPhone copy to mirror. In use: keyboard, mouse or trackpad touched within
       macInUseIdleSeconds and the screen not locked. Can show: the switch on, macOS allowing Kosmos, and its alerts not set
       to None (a notice that only goes to Notification Center is not seen). Anything else says no, and the phone's push
       goes as before. (PURE, for --kosmos-app-notice-selftest.) */
    static let macInUseIdleSeconds: Double = 120
    static func macInUse(idleSeconds: Double, screenLocked: Bool) -> Bool {
        !screenLocked && idleSeconds.isFinite && idleSeconds >= 0 && idleSeconds < macInUseIdleSeconds
    }
    static func macCanShow(on: Bool, authorized: Bool, alertsOn: Bool, bannerStyle: Bool) -> Bool {
        on && authorized && alertsOn && bannerStyle
    }

    /// kosmos#9827 slice 2: the page asked whether this Mac is in use and can show a notice; answered by an event.
    /// Whether a person is at this Mac now: touched in the last 2 minutes and not locked.
    func macInUseNow() -> Bool {
        let idle = CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
        let locked = ((CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool) ?? false
        return Self.macInUse(idleSeconds: idle, screenLocked: locked)
    }

    func tellPagePresence() {
        let use = macInUseNow()
        let on = macNoticesOn
        let send: (Bool) -> Void = { show in
            self.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('kosmos-notice-presence', { detail: { use: \(use ? "true" : "false"), show: \(show ? "true" : "false") } }))", completionHandler: nil)
        }
        // A bare binary posts nothing, so it can show nothing; not in use or switched off needs no settings read.
        guard Bundle.main.bundleIdentifier != nil, on, use else { send(false); return }
        UNUserNotificationCenter.current().getNotificationSettings { st in
            let show = Self.macCanShow(on: on, authorized: st.authorizationStatus == .authorized,
                                       alertsOn: st.alertSetting == .enabled, bannerStyle: st.alertStyle != .none)
            DispatchQueue.main.async { send(show) }
        }
    }

    /// kosmos#9827 slice 2: this Mac showed the message (or has it in front), so the board need not send it to the phone.
    /// Review 2: said only by a Mac a person is at. Another Mac viewing the same board (Josh's mini, idle or locked, while
    /// he works on his laptop) also posts its notice and macOS takes it, but nobody sees it; its "shown" would drop the
    /// phone push that the Mac in use, whose own notice failed, still needs.
    func tellPageShown(_ session: String) {
        guard macInUseNow() else { return }
        guard let data = try? JSONSerialization.data(withJSONObject: ["session": session]),
              let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('kosmos-notice-shown', { detail: \(json) }))", completionHandler: nil)
    }

    /// Settings, "Notifications on this computer" (the box before Sounds); never set means on (the card: on by default).
    static let macNoticesKey = "KosmosMacMessageNotices"
    var macNoticesOn: Bool {
        get { UserDefaults.standard.object(forKey: Self.macNoticesKey) as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: Self.macNoticesKey) }
    }

    /// Main thread (a script message). `origin` is the page that asked, so a click opens the conversation only there.
    func pageSaidNotice(_ body: Any, from origin: String) {
        // The page asks for the switch's state, or sets it (Settings, "Notifications on this computer").
        if let d = body as? [String: Any] {
            if let on = d["setting"] as? NSNumber, CFGetTypeID(on) == CFBooleanGetTypeID() {
                macNoticesOn = on.boolValue
                if on.boolValue { askOwedNoticePermission() }   // kosmos#10619: a question owed while it was off
            }
            // kosmos#9827: the box's three buttons. Only these exact words act; the settings pane is a fixed URL.
            if (d["ask"] as? String) == "permission" { askNoticePermission(); return }
            if (d["open"] as? String) == "settings" {
                if let url = Self.notificationSettingsURL(bundleId: Bundle.main.bundleIdentifier) { NSWorkspace.shared.open(url) }
                return
            }
            if (d["test"] as? NSNumber).map({ CFGetTypeID($0) == CFBooleanGetTypeID() && $0.boolValue }) == true { postTestNotice(); return }
            if d["setting"] != nil || d["ask"] != nil { tellPageNoticeSetting(); return }
            if d["presence"] != nil { tellPagePresence(); return }   // kosmos#9827 slice 2
        }
        // UNUserNotificationCenter needs a real bundle (as for the badge): a bare binary posts nothing.
        guard Bundle.main.bundleIdentifier != nil, let notice = Self.macNotice(from: body) else { return }
        let front = NSApp.isActive && (window?.isKeyWindow ?? false) && !(window?.isMiniaturized ?? true)
        guard Self.shouldPostMacNotice(on: macNoticesOn, appFront: front, open: notice.open) else {
            // kosmos#9827 slice 2: switched on, and the person is reading that conversation in Kosmos now: seen, so the
            // phone need not ring for it either.
            if macNoticesOn && front && notice.open { tellPageShown(notice.session) }
            return
        }
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .notDetermined:
                /* Asked here, the first time a notice is due, and never at launch (a system dialog nobody asked for).
                   .badge too: an app that has asked WITHOUT it reads badgeSetting .disabled, and badgesAllowed would
                   then hide the Dock badge that shows today. Asked once: notices due while the question is open are
                   dropped (the next message after an answer posts as usual).
                   kosmos#10619 (Josh 12-09: never shown the question, yet macOS says not allowed): asked only while
                   Kosmos's window is on screen in front (noticeQuestionSeen). Otherwise the notice is dropped and the
                   question is owed, asked when Kosmos or its window next comes to the front (askOwedNoticePermission). */
                DispatchQueue.main.async {
                    guard self.noticeQuestionSeen else { self.noticeAskOwed = true; self.tellPageNoticeSetting(); return }
                    self.askNoticePermissionOnce(from: "a message") { granted in
                        self.tellPageNoticeSetting()   // review 4: Settings, if open, shows the answer at once
                        if granted { self.postMacNotice(notice, from: origin) }
                    }
                }
            case .denied:
                return
            default:
                DispatchQueue.main.async { self.postMacNotice(notice, from: origin) }
            }
        }
    }

    /// kosmos#9827: the ONE place Kosmos posts a notification (#4382 counts it): an agent's message, a project
    /// post, a needs-you item or ready work (kosmos#10611), or the Settings box's test notice. An update offer never comes here.
    private func addMacNotification(_ req: UNNotificationRequest, done: @escaping (Error?) -> Void) {
        UNUserNotificationCenter.current().add(req) { err in done(err) }
    }

    private func postMacNotice(_ notice: MacNotice, from origin: String) {
        let content = UNMutableNotificationContent()
        content.title = notice.title
        /* The page's own pop already rings for a new agent message (it follows Kosmos's Sounds switch and Do Not
           Disturb), except for the agent left open in the window; for that one the page says ring, and the notice rings
           instead, so one message rings once. For a project post, a needs-you item or ready work the page decides the same
           way (web/index.html macNoticeListRings). */
        if notice.ring { content.sound = .default }
        content.threadIdentifier = notice.session
        content.userInfo = ["session": notice.session, "origin": origin]
        // One per target: a newer notice for the same agent (or, kosmos#10611, the same project, or the same agent's
        // needs-you or ready) replaces the older one rather than stacking.
        // Two computers with an agent of the same name share it (a known limit of this slice; the plan says so).
        let req = UNNotificationRequest(identifier: "kosmos-message-" + notice.session, content: content, trigger: nil)
        addMacNotification(req) { err in
            if let err { DispatchQueue.main.async { logLine("#9827: the notice was not posted: \(err.localizedDescription)") } }
            // kosmos#9827 slice 2: only a notice macOS took counts as shown; a failure leaves the phone's push to go.
            // Review 5: and only where it appears on screen (alerts on, a style other than None), the rule the hold uses.
            else {
                UNUserNotificationCenter.current().getNotificationSettings { st in
                    let onScreen = Self.macCanShow(on: true, authorized: st.authorizationStatus == .authorized,
                                                   alertsOn: st.alertSetting == .enabled, bannerStyle: st.alertStyle != .none)
                    DispatchQueue.main.async { if onScreen { self.tellPageShown(notice.session) } }
                }
            }
        }
    }

    /// The switch, and whether macOS refuses Kosmos's notifications (a Don't Allow, or turned off in System Settings),
    /// so Settings can say why nothing appears while the switch reads on.
    /// kosmos#9827 (Josh 12-05: never asked, and Settings could not tell him where things stood): the state is sent too,
    /// one of macNoticeState's words, so the box can say it and offer the one button that helps.
    private func tellPageNoticeSetting() {
        let on = macNoticesOn ? "true" : "false"
        let send: (Bool, String) -> Void = { refused, state in
            self.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('kosmos-notice-setting', { detail: { on: \(on), refused: \(refused ? "true" : "false"), state: '\(state)' } }))", completionHandler: nil)
        }
        guard Bundle.main.bundleIdentifier != nil else { send(false, "unknown"); return }
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let refused = settings.authorizationStatus == .denied
            let state = Self.macNoticeState(status: settings.authorizationStatus, alertsOn: settings.alertSetting == .enabled,
                                            bannerStyle: settings.alertStyle != .none)
            DispatchQueue.main.async { send(refused, state) }
        }
    }

    /* kosmos#9827: where macOS stands on Kosmos's notices, in the page's words. ask: never asked (or only quietly, which
       asking again upgrades); denied: Don't Allow, or turned off; quiet: allowed, but alerts off or set to None, so
       nothing shows on screen; allowed: they show. (PURE, for --kosmos-app-notice-selftest.) */
    static func macNoticeState(status: UNAuthorizationStatus, alertsOn: Bool, bannerStyle: Bool) -> String {
        switch status {
        case .notDetermined, .provisional: return "ask"
        case .denied: return "denied"
        default: return alertsOn && bannerStyle ? "allowed" : "quiet"
        }
    }

    /// kosmos#9827: System Settings > Notifications, on Kosmos where macOS supports naming the app. A fixed URL, never
    /// one from the page.
    static func notificationSettingsURL(bundleId: String?) -> URL? {
        guard let id = bundleId, !id.isEmpty, id.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "." || $0 == "-" }) else {
            return URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension")
        }
        return URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=\(id)")
    }

    /// kosmos#9827: the box's "Ask macOS now": the same question a first notice raises, asked when the person presses it.
    func askNoticePermission() {
        guard Bundle.main.bundleIdentifier != nil, !noticeAskOpen else { tellPageNoticeSetting(); return }
        NSApp.activate(ignoringOtherApps: true)   // the question shows in front of the person who asked for it
        askNoticePermissionOnce(from: "Settings") { _ in self.tellPageNoticeSetting() }
    }

    /// kosmos#10619: Kosmos is the active app, its window key and not minimised (the same test as a notice's `front`).
    var noticeQuestionSeen: Bool { NSApp.isActive && (window?.isKeyWindow ?? false) && !(window?.isMiniaturized ?? true) }

    /// kosmos#10619: Kosmos came to the front (its window becoming key, windowDidBecomeKey, asks too); ask the question
    /// a message notice could not ask while Kosmos's window was not in front.
    @objc func applicationDidBecomeActive(_ notification: Notification) { askOwedNoticePermission() }

    /// Main thread. With the switch off the question stays owed; switching it on asks it (pageSaidNotice), as does the
    /// next return to the front.
    func askOwedNoticePermission() {
        guard noticeAskOwed, macNoticesOn, Bundle.main.bundleIdentifier != nil else { return }
        UNUserNotificationCenter.current().getNotificationSettings { st in
            DispatchQueue.main.async {
                guard st.authorizationStatus == .notDetermined else { self.noticeAskOwed = false; return }
                guard self.noticeAskOwed, self.noticeQuestionSeen else { return }
                self.noticeAskOwed = false
                self.askNoticePermissionOnce(from: "a message") { _ in self.tellPageNoticeSetting() }
            }
        }
    }

    /// The ONE place Kosmos asks macOS for notification permission (#3996 counts it), on the main thread. .badge too: an
    /// app that has asked WITHOUT it reads badgeSetting .disabled, and badgesAllowed would then hide the Dock badge. While
    /// the question is open a second ask does nothing (its caller's work is dropped, as before).
    func askNoticePermissionOnce(from: String, then: @escaping (Bool) -> Void) {
        guard !noticeAskOpen else { return }
        noticeAskOpen = true
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, error in
            DispatchQueue.main.async {
                self.noticeAskOpen = false
                Self.badgeSettingAnswer = nil   // kosmos#10069: the kept answer is from before this one; the next count asks again
                /* kosmos#10619: in macOS's own log, so a person's Mac keeps the answer (logLine writes only the test
                   harness's file). Fixed words, and an error's domain and code only. */
                let answer: String = granted ? "given" : "not given"
                let asker: String = from == "Settings" ? "Settings" : "a message"
                var failure = ""
                if let ns = error as NSError? { failure = ", error " + logSafeDomain(ns.domain) + " " + String(ns.code) }
                logToSystem("#10619: macOS notification permission " + answer + " (asked from " + asker + failure + ")")
                then(granted)
            }
        }
    }

    /// kosmos#9827: the box's "Send a test notification": posted at once, whatever is in front, so the person sees one.
    func postTestNotice() {
        guard Bundle.main.bundleIdentifier != nil else { return }
        let content = UNMutableNotificationContent()
        content.title = "Kosmos"
        content.body = "Notifications from Kosmos show on this computer. Clicking one brings Kosmos forward."
        content.sound = .default
        let req = UNNotificationRequest(identifier: "kosmos-test-notice", content: content, trigger: nil)
        addMacNotification(req) { err in
            DispatchQueue.main.async {
                logLine(err == nil ? "#9827: test notice posted" : "#9827: the test notice was not posted: \(err!.localizedDescription)")
                self.tellPageNoticeSetting()
            }
        }
    }

    // Shown even while Kosmos is in front: the page already left out the conversation the person is reading.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.banner, .list, .sound])   // .sound plays only a notice that has one (notice.ring)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        let session = info["session"] as? String
        let origin = info["origin"] as? String
        DispatchQueue.main.async {
            self.openFromNotice(session: session, origin: origin)
            done()
        }
    }

    /// The click: Kosmos to the front, and on the agent's conversation when the window still shows the page that asked.
    /// `pageJustLoaded`: called from didFinish, where the page that asked has loaded, so a click is never held twice.
    func openFromNotice(session: String?, origin: String?, pageJustLoaded: Bool = false) {
        if !pageJustLoaded {
            if let w = window {
                if w.isMiniaturized { w.deminiaturize(nil) }
                w.makeKeyAndOrderFront(nil)
            }
            NSApp.activate(ignoringOtherApps: true)
        }
        guard let session, Self.macNoticeSessionOK(session), let origin,
              let data = try? JSONSerialization.data(withJSONObject: [session]),
              let arr = String(data: data, encoding: .utf8) else { pendingNoticeOpen = nil; return }
        switch Self.noticeClickAction(showing: pageOrigin(of: webView?.url), loading: webView?.isLoading ?? true,
                                      pageJustLoaded: pageJustLoaded, asked: origin) {
        case .hold:
            // Keep the first click's time, so a run of loads cannot hold it past its minute.
            let at: TimeInterval
            if let p = pendingNoticeOpen, p.session == session, p.origin == origin { at = p.at }
            else { at = ProcessInfo.processInfo.systemUptime }
            pendingNoticeOpen = (session, origin, at)
            return
        case .frontOnly:
            pendingNoticeOpen = nil
            logLine("#9827: a notice was clicked, but the window now shows another page; brought to the front only")
            return
        case .open:
            pendingNoticeOpen = nil
        }
        webView?.evaluateJavaScript("typeof kosmosOpenFromNotice === 'function' && kosmosOpenFromNotice(\(arr)[0])", completionHandler: nil)
    }
}

final class ModeMessageProxy: NSObject, WKScriptMessageHandler {
    weak var owner: AppDelegate?
    init(_ owner: AppDelegate) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let owner else { return }
        let origin = message.frameInfo.securityOrigin
        guard owner.isBoardOrigin(host: origin.host, port: origin.port, scheme: origin.protocol) else { return }
        owner.pageChoseMode(message.body)
    }
}

/* #4409: talking to an agent. The page's mic button asks this bridge to listen; the words come back
   into the composer as text, and nothing is sent. ON-DEVICE ONLY, by construction:
   `requiresOnDeviceRecognition = true`, and a language with no on-device model is REFUSED rather than
   handed to Apple's servers. Audio goes from the input tap straight to the recognizer and is never
   written anywhere.

   Why not the page's own `webkitSpeechRecognition`: it exists in our web view (measured on #4409), but the
   host app still needs the same two permissions and the same entitlement, and the page cannot ask for
   on-device recognition. Same cost, weaker promise.

   🛑 THE APP NEEDS THREE THINGS OUTSIDE THIS FILE, and missing any one fails SILENTLY:
     - `com.apple.security.device.audio-input` on the hardened-runtime signature
       (native-app/kosmos-app.entitlements, applied in tools/build-kosmos-bundle.sh);
     - `NSMicrophoneUsageDescription` and `NSSpeechRecognitionUsageDescription` in the Info.plist that
       install/setup.sh writes. With a usage string missing, macOS KILLS the process at the request, so
       `start` checks for both first and refuses with `not-set-up` instead of crashing.

   Same guard as the badge: only the board's own page, in the main frame, can start the mic. */
final class VoiceBridge: NSObject, WKScriptMessageHandler {
    weak var owner: AppDelegate?
    weak var webView: WKWebView?
    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    /// #4409 (review 1): held for the life of the task. A recognizer released while its task runs is a commonly
    /// reported way for the task to never call back; nothing else here owned it.
    private var recognizer: SFSpeechRecognizer?
    /// Which start the callbacks belong to. A callback from an older start is dropped, so a stop
    /// followed by a quick start can never be finished by the first one's late answer.
    private var session = 0
    /// #4409 (review 2): the page's own id for the start it asked for, echoed on every event. The page moves between
    /// mics with cancel-then-start in one turn, and the cancel's "stopped" arrives AFTER the page has begun the next
    /// session: without an id it switched the new button off while the mic went on listening.
    private var pageId = ""
    /// A start is waiting on a permission answer: nothing to stop yet, but a hidden window must still cancel it.
    private var pending = false
    private var limit: DispatchWorkItem?
    /// #5481: the page asked to open a privacy pane after a denial; when the app comes back to the front, look again and
    /// say "allowed" if both permissions are now on, so the page starts listening without another click.
    private var awaitingAllow = false
    private var settingsId = ""   // the Settings visit's own id, apart from the listening session's pageId
    private var settingsAt: Date?   // when the visit was opened (bounds how long it may start the mic by itself)
    private var settingsPane = ""   // which pane the visit opened
    private var settingsOpenedAt: Date?   // when Settings was last opened (the once-a-second limit)
    private var lastRefusal = ""   // the last refusal said to the page; Settings opens only after a denial
    private var activeObserver: NSObjectProtocol?
    init(_ owner: AppDelegate) {
        self.owner = owner
        super.init()
        activeObserver = NotificationCenter.default.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.recheckAfterSettings()
        }
        VoiceBridge.live.add(self)
    }
    deinit { if let o = activeObserver { NotificationCenter.default.removeObserver(o) } }
    /// kosmos#10116 review 3: the app's own word on dictation, whatever version the page it shows is: the microphone is
    /// running or about to. A restart onto an update waits for it.
    private static let live = NSHashTable<VoiceBridge>.weakObjects()
    static var anyListening: Bool { live.allObjects.contains { $0.engine != nil || $0.pending } }

    /// #5481: the exact System Settings pane for a denied permission, or nil for anything else (a WHITELIST: the page
    /// names a pane, never a URL). PURE, so --kosmos-app-voice-selftest drives it.
    static func settingsURL(pane: String) -> URL? {
        switch pane {
        case "speech": return URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition")
        case "mic": return URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")
        default: return nil
        }
    }
    /// #5481: restricted (Screen Time or a device profile) is told apart from denied, because the
    /// Privacy pane cannot undo it and the page must not offer that pane for it. PURE, selftested.
    static func speechRefusal(_ s: SFSpeechRecognizerAuthorizationStatus) -> String {
        switch s {
        case .notDetermined: return "speech-unanswered"
        case .restricted: return "speech-restricted"
        default: return "speech-denied"   // .denied; .authorized never reaches here (it is not a refusal)
        }
    }
    /// A mic refused while still never asked (the no-prompt case) is not "denied": the Microphone pane lists no app that
    /// never asked, so a pill there would open a pane with no switch for Kosmos.
    static func micRefusal(_ s: AVAuthorizationStatus) -> String {
        switch s {
        case .restricted: return "mic-restricted"
        case .notDetermined: return "mic-unanswered"
        default: return "mic-denied"
        }
    }
    static func statusName(_ s: SFSpeechRecognizerAuthorizationStatus) -> String {
        switch s {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "not-asked"
        @unknown default: return "unknown"
        }
    }
    static func statusName(_ s: AVAuthorizationStatus) -> String {
        switch s {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "not-asked"
        @unknown default: return "unknown"
        }
    }
    /// #5481: ready means a fresh start can only succeed or prompt. Speech is asked FIRST, so after a speech
    /// refusal the mic has usually never been asked; requiring it "authorized" here would leave the pill up forever (the
    /// Microphone pane does not list an app that never asked). Not asked is fine: the next start shows its prompt.
    static func readyToStart(speech: SFSpeechRecognizerAuthorizationStatus, mic: AVAuthorizationStatus) -> Bool {
        return speech == .authorized && (mic == .authorized || mic == .notDetermined)
    }
    /// #5481: the whole decision on coming back from Settings, PURE so the selftest pins the event and its
    /// id (the page matches it to the Settings visit by that id, never to the listening session's). With
    /// speech now on but the mic still refused (both were off; speech is asked first), it names the next pane, so the
    /// pill does not keep opening the Speech pane.
    /// `pane` is the pane this visit opened. "Speech on, mic refused" means move on only after a SPEECH visit;
    /// after a MIC visit it is the state before the switch is flipped, so nothing has changed yet. A restricted mic is
    /// said as that (the Privacy pane cannot undo it), so the page swaps the pill for the sentence.
    static func allowedEvent(awaiting: Bool, pane: String, speech: SFSpeechRecognizerAuthorizationStatus, mic: AVAuthorizationStatus, settingsId: String) -> [String: String]? {
        guard awaiting else { return nil }
        if readyToStart(speech: speech, mic: mic) { return ["kind": "allowed", "id": settingsId] }
        if speech == .restricted { return ["kind": "refused", "reason": "speech-restricted", "id": settingsId] }
        if speech == .authorized && mic == .restricted { return ["kind": "refused", "reason": "mic-restricted", "id": settingsId] }
        if speech == .authorized && mic == .denied && pane == "speech" { return ["kind": "settings-next", "pane": "mic", "id": settingsId] }
        return nil
    }
    /// how long a Settings visit may still start the mic by itself. Not "the first return": the app also
    /// comes back for a Dock click or a password sheet before the switch is flipped. Not forever: a return hours later,
    /// the permission turned on some other way, must not start the mic without a press.
    static let settingsVisitSeconds: TimeInterval = 600
    /// what one return to the app does with an open visit: the event to send, and whether the visit stays open
    /// (only while nothing has changed and it is not too old). PURE, selftested.
    static func visitOnReturn(ageSeconds: TimeInterval, pane: String, speech: SFSpeechRecognizerAuthorizationStatus, mic: AVAuthorizationStatus, settingsId: String) -> (event: [String: String]?, keepOpen: Bool) {
        guard ageSeconds >= 0, ageSeconds <= settingsVisitSeconds else { return (nil, false) }
        if let event = allowedEvent(awaiting: true, pane: pane, speech: speech, mic: mic, settingsId: settingsId) { return (event, false) }
        return (nil, true)
    }
    /// The cancels that mean the page itself is gone (reloaded or crashed), not merely out of sight. PURE, selftested.
    static func pageGone(_ why: String) -> Bool { why == "page process ended" || why == "new page loaded" }
    /// Settings is opened only in answer to a denial this app said (the page's pill exists for nothing else), and only a
    /// pane that answers it: after a speech denial either pane (the mic comes next), after a mic denial the mic's. PURE.
    static func settingsAccepted(lastRefusal: String, pane: String) -> Bool {
        (lastRefusal == "speech-denied" && (pane == "speech" || pane == "mic")) || (lastRefusal == "mic-denied" && pane == "mic")
    }
    /// The page may name a pane, never a URL; it also may not open Settings over and over (more than once a second; a
    /// clock moved backwards counts as a second gone by, which only ever allows one more open). PURE, selftested.
    static func settingsOpenAllowed(sinceLast: TimeInterval?) -> Bool { sinceLast.map { $0 < 0 || $0 >= 1 } ?? true }
    private func recheckAfterSettings() {
        guard awaitingAllow, let at = settingsAt else { return }
        let outcome = Self.visitOnReturn(ageSeconds: Date().timeIntervalSince(at), pane: settingsPane, speech: SFSpeechRecognizer.authorizationStatus(),
                                         mic: AVCaptureDevice.authorizationStatus(for: .audio), settingsId: settingsId)
        awaitingAllow = outcome.keepOpen
        // Says on the first real use whether the switch was seen without a relaunch (unmeasured until then).
        logToSystem("voice: back from Settings (" + (settingsPane == "mic" ? "mic" : "speech") + ", \(Int(Date().timeIntervalSince(at))) s): speech " + Self.statusName(SFSpeechRecognizer.authorizationStatus())
                + ", microphone " + Self.statusName(AVCaptureDevice.authorizationStatus(for: .audio)) + " -> " + (outcome.event?["kind"] ?? (outcome.keepOpen ? "still open" : "closed")))
        if let event = outcome.event { emit(event) }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let owner else { return }
        let origin = message.frameInfo.securityOrigin
        guard owner.isBoardOrigin(host: origin.host, port: origin.port, scheme: origin.protocol) else { return }
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return }
        switch op {
        case "start":
            pageId = (body["id"] as? String) ?? ""
            awaitingAllow = false   // a fresh start retires any Settings visit
            lastRefusal = ""
            start()
        case "stop": stop()
        case "cancel": cancel()
        case "settings":
            // #5481: open the exact pane for a denied permission (only the two named panes, never a URL from the page).
            guard let pane = body["pane"] as? String, let url = Self.settingsURL(pane: pane),
                  Self.settingsAccepted(lastRefusal: lastRefusal, pane: pane) else { return }
            // The visit is always the page's latest (its id, pane and time), so "allowed" carries the id the page now
            // holds; only re-opening the pane is limited to once a second (a press inside that second still refreshes the
            // visit and its 10 minutes, and opens nothing).
            let visit = String(((body["id"] as? String) ?? "").prefix(64))
            guard !visit.isEmpty else { return }   // an "allowed" with no id could never be matched by the page
            settingsId = visit
            settingsAt = Date()
            settingsPane = pane   // the pane the page last asked for, which is what it believes this visit is about
            awaitingAllow = true
            guard Self.settingsOpenAllowed(sinceLast: settingsOpenedAt.map { Date().timeIntervalSince($0) }) else {
                logLine("voice: Settings press within a second of the last, not opened again (" + pane + ")"); return
            }
            settingsOpenedAt = Date()
            NSWorkspace.shared.open(url)
        default: return
        }
    }

    /// The first language the person prefers that has an ON-DEVICE model, else nil. PURE, so
    /// --kosmos-app-voice-selftest drives it. `en-US` is the last resort only because it is the one
    /// on-device model every Mac we measured carries; it is still asked, never assumed.
    static func pickLocale(preferred: [String], onDevice: (String) -> Bool) -> String? {
        var seen = Set<String>()
        for raw in preferred + ["en-US"] {
            let id = raw.replacingOccurrences(of: "_", with: "-")
            if id.isEmpty || !seen.insert(id).inserted { continue }
            if onDevice(id) { return id }
        }
        return nil
    }

    /// What the page is told when listening ends on an error. PURE for the selftest. 1110 is the
    /// recognizer's "no speech detected", which is an ordinary silence, not a fault.
    static func endReason(domain: String, code: Int) -> String {
        if domain == "kAFAssistantErrorDomain" && code == 1110 { return "nothing-heard" }
        if domain == "kAFAssistantErrorDomain" && (code == 203 || code == 216 || code == 301) { return "" }   // cancelled or stopped by us
        // #5311 (measured 2026-10-05, the unified log): macOS refuses on-device recognition with
        // kLSRErrorDomain 201 "Siri and Dictation are disabled" when Dictation is off. Said as that, not as a fault.
        if domain == "kLSRErrorDomain" && code == 201 { return "dictation-off" }
        return "recognizer"
    }

    static func usageStringsPresent(_ info: [String: Any]?) -> Bool {
        guard let info else { return false }
        return (info["NSMicrophoneUsageDescription"] as? String)?.isEmpty == false
            && (info["NSSpeechRecognitionUsageDescription"] as? String)?.isEmpty == false
    }

    /// The id an event carries: its own when it names one (a Settings visit's), else the listening session's, read at
    /// emit time. PURE, selftested.
    static func stampId(_ event: [String: Any], pageId: String) -> [String: Any] {
        var event = event
        if event["id"] == nil { event["id"] = pageId }
        return event
    }
    private func emit(_ event: [String: Any]) {
        let event = Self.stampId(event, pageId: pageId)   // read NOW: a cancel's "stopped" carries the id of the session it ended
        guard let web = webView,
              let data = try? JSONSerialization.data(withJSONObject: event),
              let json = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.kosmosVoiceEvent && window.kosmosVoiceEvent(" + json + ")", completionHandler: nil)
    }

    private func refuse(_ reason: String) {
        pending = false
        lastRefusal = reason
        logLine("voice: not listening (" + reason + ")")
        // #5481: `canOpenSettings` says this app can open the System Settings pane, so the page may offer its pill. A page newer
        // than a still-running older app (an update replaces the binary, the running process keeps the old code) sees
        // no `canOpenSettings` and keeps the sentence with the directions instead of a button that does nothing.
        emit(["kind": "error", "reason": reason, "canOpenSettings": true])   // a capability, on every refusal; the page decides which reasons get the pill
        emit(["kind": "stopped"])
    }

    private func start() {
        stopAudio(); task?.cancel(); task = nil; request = nil
        session += 1
        let mine = session
        pending = true
        guard Self.usageStringsPresent(Bundle.main.infoDictionary) else { refuse("not-set-up"); return }
        // #5481: the raw answers and how long they took go to the log, so the next refusal says whether a
        // prompt was ever shown (an answer in a few milliseconds is macOS refusing without asking).
        let speechBefore = SFSpeechRecognizer.authorizationStatus()
        let asked = Date()
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                logToSystem("voice: speech permission " + Self.statusName(speechBefore) + " -> " + Self.statusName(status) + " in \(Int(Date().timeIntervalSince(asked) * 1000)) ms")
                guard mine == self.session else { return }
                guard status == .authorized else { self.refuse(Self.speechRefusal(status)); return }
                let micBefore = AVCaptureDevice.authorizationStatus(for: .audio)
                let micAsked = Date()
                AVCaptureDevice.requestAccess(for: .audio) { granted in
                    DispatchQueue.main.async {
                        let micAfter = AVCaptureDevice.authorizationStatus(for: .audio)
                        logLine("voice: microphone permission " + Self.statusName(micBefore) + " -> " + Self.statusName(micAfter) + " in \(Int(Date().timeIntervalSince(micAsked) * 1000)) ms")
                        guard mine == self.session else { return }
                        // A grant that lands between the answer and the re-read is a grant: never offer a pane already on.
                        guard granted || micAfter == .authorized else { self.refuse(Self.micRefusal(micAfter)); return }
                        self.begin(mine)
                    }
                }
            }
        }
    }

    private func begin(_ mine: Int) {
        pending = false
        lastRefusal = ""   // both allowed now: no denial left for a Settings press to answer
        let preferred = Locale.preferredLanguages + [Locale.current.identifier]
        guard let id = Self.pickLocale(preferred: preferred, onDevice: { SFSpeechRecognizer(locale: Locale(identifier: $0))?.supportsOnDeviceRecognition == true }),
              let recognizer = SFSpeechRecognizer(locale: Locale(identifier: id)), recognizer.isAvailable else {
            refuse("no-on-device"); return
        }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.requiresOnDeviceRecognition = true   // 🛑 the whole promise: never the network
        req.shouldReportPartialResults = true
        req.addsPunctuation = true
        let eng = AVAudioEngine()
        let input = eng.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0 else { refuse("no-mic"); return }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in req.append(buffer) }
        eng.prepare()
        do { try eng.start() } catch {
            input.removeTap(onBus: 0)
            refuse("no-mic"); return
        }
        engine = eng
        request = req
        self.recognizer = recognizer
        task = recognizer.recognitionTask(with: req) { [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let isFinal = result?.isFinal == true
            let ns = error.map { $0 as NSError }
            DispatchQueue.main.async {
                guard let self, mine == self.session else { return }
                if let text { self.emit(["kind": isFinal ? "final" : "partial", "text": text]) }
                if ns != nil || isFinal { self.finish(ns) }
            }
        }
        logLine("voice: listening, on-device, " + id)
        emit(["kind": "listening", "lang": id])
        // A mic left on by mistake does not listen forever.
        let cap = DispatchWorkItem { [weak self] in if mine == self?.session { self?.stop() } }
        limit = cap
        DispatchQueue.main.asyncAfter(deadline: .now() + 300, execute: cap)
    }

    /// Stop listening and let the recognizer deliver what it heard (a final result follows).
    private func stop() {
        guard let req = request else { session += 1; pending = false; stopAudio(); emit(["kind": "stopped"]); return }
        stopAudio()
        req.endAudio()
        // #4409 (review 1): the final answer normally follows at once; if it never comes, the button must not say
        // "Stop listening" for good. Bounded, then finished with whatever the page already has.
        let mine = session
        let wait = DispatchWorkItem { [weak self] in
            guard let self, mine == self.session, self.request != nil else { return }
            self.task?.cancel()
            self.finish(nil)
        }
        limit = wait
        DispatchQueue.main.asyncAfter(deadline: .now() + 5, execute: wait)
    }

    /// #4409 (review 1): the app itself ends listening when the page cannot show it: the window closed (stay-running
    /// mode only hides it, so the page gets no pagehide), minimised, or (review 3) the page's process died or a new
    /// page loaded, which would draw the mic as off while it listened. No-op when not listening.
    func hostCancel(_ why: String) {
        // A new page or a crashed one has seen no refusal: its Settings visit and the denial it answers go with it. A
        // hidden or minimised window keeps both: its page keeps its pill, and the visit may still come back.
        if Self.pageGone(why) { awaitingAllow = false; lastRefusal = "" }
        guard pending || engine != nil || request != nil || task != nil else { return }
        logLine("voice: cancelled, " + why)
        cancel()
    }

    /// Stop and throw away anything still coming (the person pressed Send).
    private func cancel() {
        session += 1
        pending = false
        stopAudio()
        task?.cancel(); task = nil; request = nil; recognizer = nil
        emit(["kind": "stopped"])
    }

    private func finish(_ error: NSError?) {
        stopAudio()
        task = nil; request = nil; recognizer = nil
        session += 1
        if let error {
            var reason = Self.endReason(domain: error.domain, code: error.code)
            /* #5311: the framework may hand the app a wrapper; the daemon's own error is underneath. Use it when it says more. */
            let under = error.userInfo[NSUnderlyingErrorKey] as? NSError
            if reason == "recognizer", let under {
                // Review 1: only a reason that SAYS something; our own stop underneath (empty) must not silence the error.
                let deeper = Self.endReason(domain: under.domain, code: under.code)
                if !deeper.isEmpty && deeper != "recognizer" { reason = deeper }
            }
            let said = "voice: ended, " + logSafeDomain(error.domain) + " " + String(error.code)
                + (under.map { ", under " + logSafeDomain($0.domain) + " " + String($0.code) } ?? "") + " -> " + (reason.isEmpty ? "(our own stop)" : reason)
            /* #5311: logLine writes to the test harness's log only when /tmp/kosmos-app-test exists, so on a person's
               computer this error was recorded nowhere. logToSystem writes the unified log too (the installed app's
               process is "Kosmos": log show --predicate 'process == "Kosmos"'). Domain and code only, never words. */
            logToSystem(said)
            if !reason.isEmpty {
                emit(["kind": "error", "reason": reason])
            }
        }
        emit(["kind": "stopped"])
    }

    private func stopAudio() {
        limit?.cancel(); limit = nil
        if let eng = engine {
            eng.stop()
            eng.inputNode.removeTap(onBus: 0)
        }
        engine = nil
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    var window: NSWindow!
    private var tlsPinToldAt: [String: TimeInterval] = [:]   // kosmos#6589: when the person was last told, per computer
    private var tlsPinAlertShowing = false   // kosmos#7193: a refusal alert is on screen now (any computer)
    private var tlsPinDismissedAt: TimeInterval = -1000   // kosmos#7193: when the person last dismissed one (any computer)
    private var tlsPinHeldSaid = false   // kosmos#7193 review 4: the held-back line is written once per alert on screen
    var webView: WKWebView!
    /// kosmos#9827: a notice clicked while the page was still loading (a click that relaunched Kosmos), for didFinish.
    var pendingNoticeOpen: (session: String, origin: String, at: TimeInterval)?
    /// kosmos#9827: the macOS permission question is on screen (main thread), so it is asked once.
    var noticeAskOpen = false
    /// kosmos#10619: a message notice came while Kosmos was behind other windows and macOS had never asked (main thread).
    var noticeAskOwed = false
    /// #4409: the mic's bridge, so closing or minimising the window can turn the mic off.
    var voice: VoiceBridge?
    private var isActuallyQuitting = false
    // #965: whether the most recent navigation ended in a delegate failure.
    // Read by reloadBoard() to decide between a plain page reload and a full
    // loadBoard() re-run; set/cleared ONLY in the three navigation delegate
    // methods below and at the top of loadBoard().
    private var lastLoadFailed = false
    // #965: set when a user-initiated reload takes the plain webView.reload()
    // branch, consumed by the shared failure handler to fall through to
    // loadBoard() ONCE -- so the "board died after a good load" case recovers
    // on a single Cmd-R instead of two. Cleared on any successful load.
    private var recoverOnReloadFailure = false
    // #965: the WKNavigation returned by that webView.reload(), so a failure
    // callback can be attributed: a failure OF the user's reload is not the
    // same event as a -999 for some navigation the reload just superseded,
    // and treating them alike either fires a surprise board restart or robs
    // the press of its single-press recovery.
    private var reloadNavigation: WKNavigation?
    // #965: the navigation loadBoard() itself started, so ITS failure also
    // counts as "the page on screen is not healthy" -- without this, a
    // recovery load failing over an old committed page left lastLoadFailed
    // false and the next press on the wrong branch.
    private var boardLoadNavigation: WKNavigation?
    // #965: after the first user reload, every board start is user-initiated
    // (loadBoard's callers: launch, Reload (and its navigation-failure
    // fall-through), runAgentsHere, a connect choice that could not be
    // saved, and Back to This Computer). The failure alert
    // reads differently for a press than for a launch: a press suggests
    // retrying before it suggests reinstalling. Never reset -- launch
    // happens once, before any press can. #6411: Back to This Computer also
    // calls loadBoard, and marks its own start (boardStartFromBackHome),
    // since this flag stays true after any Reload.
    private var boardRecoveryIsUserInitiated = false
    // #6411: the next loadBoard was asked for by View > Back to This Computer. Set by backToThisComputer just before
    // it calls loadBoard; loadBoard reads it into that start's origin and clears it before any of its returns, so it
    // belongs to exactly one start whichever way that start ends (it cannot outlive an early return, which never
    // sets boardStartInFlight). Main-thread only.
    private var boardStartFromBackHome = false
    /* kosmos#8118: the computer the window was on at quit (its host only, never a ticket or address with a token),
       so the next launch reopens it. Written at quit (applicationWillTerminate), and kept as soon as another
       computer's page finishes loading (so a crash still leaves the last one); forgotten on Back to This Computer
       (and the #6585 navigation home, which calls it, unless that call is refused during an update or a board
       start), in connect mode, when the page answers gone, home, bad, touched (the person chose to stay) or
       signed-out, and after REOPEN_MISS_LIMIT launches in a row whose reopen missed (reopenMissesAfter). UserDefaults, as relaunchedAtVersion: a value a launch branches on. */
    private static let reopenComputerKey = "kosmos.reopenComputerHost"
    private var reopenComputerHost: String? {
        get { UserDefaults.standard.string(forKey: Self.reopenComputerKey) }
        set { if let v = newValue { UserDefaults.standard.set(v, forKey: Self.reopenComputerKey) } else { UserDefaults.standard.removeObject(forKey: Self.reopenComputerKey) } }
    }
    // kosmos#8118: the reopen is asked at most once a launch, after this computer's own board has loaded.
    private var reopenAskedThisLaunch = false
    // kosmos#8118 (review 4, 5): true from the ask until the person chooses home, the answer forgets it, or another
    // computer's page finishes loading (reopenStep's .keep, the same computer included). While true, a quit keeps
    // the host (quitKeeps).
    private var reopenOutstanding = false
    // kosmos#8125: true from an 'opening' answer until the other computer's page loads. Still true at quit means the
    // switch never landed, which counts as a miss (quitMissesAfter).
    private var reopenLandingDue = false
    // kosmos#8118 (review 5): launches in a row whose reopen missed (reopenMissesForget), kept with the host.
    private static let reopenMissesKey = "kosmos.reopenComputerMisses"
    private var reopenMisses: Int {
        get { UserDefaults.standard.integer(forKey: Self.reopenMissesKey) }
        set { if newValue == 0 { UserDefaults.standard.removeObject(forKey: Self.reopenMissesKey) } else { UserDefaults.standard.set(newValue, forKey: Self.reopenMissesKey) } }
    }
    // kosmos#8118 (review 5): until when a sign-in page's retry may still ask (REOPEN_RETRY_WINDOW_S after the ask).
    private var reopenRetryUntil: Date?
    // #965: a board start is already running on the background queue; reload
    // requests are ignored until it resolves, so two Cmd-R presses (or the
    // test seam firing during a slow boot) cannot race two `kosmos start`
    // invocations. Guarded by a watchdog (see loadBoard) so a hung start can
    // never leave Reload permanently dead -- the generation counter ties each
    // watchdog to ITS start, so a stale watchdog cannot clear a newer one's
    // flag.
    private var boardStartInFlight = false
    // kosmos#10445: Back to This Computer is asking this computer's board whether it answers (up to two probes).
    // A second press meanwhile beeps, as one during a board start does.
    private var homeProbeInFlight = false
    private var boardStartGeneration = 0
    // #965: the live `kosmos start` Process of the current generation, kept
    // so the watchdog can TERMINATE a hung start rather than just abandon it
    // -- an abandoned start leaks its blocked drain thread and an orphan
    // child per attempt. Main-thread only, like every flag above.
    private var inFlightStart: (generation: Int, process: Process)?
    // #2125 slice 3: the repeating Accessibility-refresh timer (held so it survives).
    private var a11yTimer: Timer?
    // #1 / #2189: the watcher that turns a webview grant-button POST into a real,
    // under-tmux macOS prompt (see startPromptRequestWatcher).
    private var promptRequestTimer: Timer?
    // #3996: the Dock badge's poll (held so it survives), when the page last handed over its count,
    // and the order answers were asked in (an older answer never overwrites a newer one).
    private var badgeTimer: Timer?
    // #4356: this computer's choice, read once at launch (readComputerMode) and changed only by the
    // first screen or the menu. `modeHome` is the install it was read from and is written back to;
    // nil under the KOSMOS_URL test path, where there is no install and the app behaves as today.
    private(set) var computerMode: ComputerMode = .unset {
        // kosmos#10448: whether a click on the person's own row comes home follows the mode, so a page of another
        // computer already on screen is told again (nothing is said before there is a window, or on any other page).
        didSet { if oldValue != computerMode { tellHomeComputer() } }
    }
    private var modeAskedThisLaunch = false   // kosmos#7205: the page asked this computer's choice in this launch
    private var modeHome: String?
    private var modePort: Int?   // the resolved install's port, for `kosmos stop` (stopBoard)
    // #4356: how many `kosmos stop`s of ours are running: the switch to connect, a connect launch
    // stopping a board left running, a start that landed after Connect. "Run agents on this computer"
    // refuses, saying so, until all of them finish, or its `kosmos start` would race a stop (and the stop can win, leaving a
    // run computer's board down). A count, not a flag: two stops can overlap, and the first to finish
    // must not clear the wait for the second (review round 5).
    private var stopsInFlight = 0
    private var lastPageBadgeAt: TimeInterval?   // systemUptime: a clock that never steps backwards
    private var badgeAsked = 0
    private var badgeShown = 0
    /// kosmos#10069: the Dock badge's last state written to macOS's log, so a change is written once.
    private var badgeStateLogged: String?
    private var badgeReadFailing = false
    private var badgeEverAnswered = false
    private var badgeMisses = 0
    // The board's own origin, the only page allowed to hand over a count (set where the board is chosen).
    // #5167: also the board downloads are saved from (isBoardPage); a change made for the badge changes
    // downloads too. fileprivate so the download selftest can set it.
    fileprivate var badgeOrigin: (host: String, port: Int)? { didSet { applyLocalLoadRules() } }
    /// kosmos#10049: the rules now on the window (localLoadRules), and a count so a slow compile for an older board
    /// address can never replace a newer one's.
    private var localLoadRuleList: WKContentRuleList?
    private var localLoadRulesAsked = 0
    private var localLoadRulesText: String?
    /// Only --kosmos-app-download-selftest sets this: its stand-in for "a page that is not the board" and for "another
    /// site" is localhost on the board's own port, which kosmos#10049 refuses to load at all. That selftest measures
    /// downloads, so it runs with local loads allowed; --kosmos-app-localload-selftest measures the refusal.
    static var localLoadsAllowedForSelftest = false
    /// Only the local-load selftest sets this, for the arms that must show the RULES refuse a frame with the
    /// delegate's own check out of the way.
    static var frameCheckOffForSelftest = false
    /// Only the local-load selftest sets this: where a new window would open in the person's browser, it is told
    /// instead, so the selftest opens nothing on this computer.
    static var browserOpenForSelftest: ((URL) -> Void)?
    /// Only the local-load selftest reads this: how many times the rules were put on the window.
    fileprivate var localLoadRulesApplied = 0

    /// Only the local-load selftest calls this: the main-frame link policy applies on a computer that runs agents.
    fileprivate func runModeForSelftest() { computerMode = .run }

    /// kosmos#8909 (redo): the page probe's window counts as having asked about reopening a computer already, so a
    /// finished load never asks the page to reopen a kept computer (which would move the window mid-measurement) or
    /// forgets one on its answer.
    fileprivate func reopenSettledForPageProbe() { reopenAskedThisLaunch = true }

    /// kosmos#10049: puts localLoadRules for the board as it is NOW on the window, in place of the last ones. Rules
    /// added to a page already showing apply to what it loads next (measured), so nothing waits for the compile; for
    /// that moment (about a quarter of a second) the window has no rules. If the
    /// rules do not compile, the last ones are taken off and the window works as before this card, with a log line:
    /// rules for an old address would refuse the new board its own page.
    fileprivate func applyLocalLoadRules() {
        guard let webView = webView, !AppDelegate.localLoadsAllowedForSelftest else { return }
        let board = badgeOrigin
        let text = localLoadRules(board: board)
        if text == localLoadRulesText { return }   // the same board again (a reload): the rules on the window are right
        localLoadRulesText = text
        localLoadRulesAsked += 1
        let asked = localLoadRulesAsked
        // The rules for the LAST board come off at once, not when the new ones have compiled: they refuse the new
        // board its own page, and a board load can follow this call directly (measured: refused 5 times of 5).
        if let old = localLoadRuleList { webView.configuration.userContentController.remove(old); localLoadRuleList = nil }
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "kosmos-local-loads", encodedContentRuleList: text) { [weak self, weak webView] list, error in
            guard let self, let webView, asked == self.localLoadRulesAsked else { return }
            let controller = webView.configuration.userContentController
            if let old = self.localLoadRuleList { controller.remove(old) }
            self.localLoadRuleList = list
            if let list {
                controller.add(list)
                self.localLoadRulesApplied += 1
                logLine("#10049: local-load rules on the window, board port \(board.map { String($0.port) } ?? "none")")
            } else {
                self.localLoadRulesText = nil   // so the next call for the same board tries again
                logLine("#10049: the local-load rules did not compile, so none are on the window: \(error.map { String(describing: $0) } ?? "no error given")")
            }
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // kosmos#9827: a click on Kosmos's own notification comes back here (a bare binary has no notification center).
        if Bundle.main.bundleIdentifier != nil { UNUserNotificationCenter.current().delegate = self }
        // #2124: single-instance. A fresh install could run this app from two bundle
        // PATHS (the installer's launched copy + the dragged /Applications copy), which
        // LaunchServices treats as separate apps. Dedup by bundle id: if another instance
        // is already up, activate IT and exit, so the first instance stays the one app.
        // EXCEPT a #2094 self-update relaunch, which hands us a one-shot handoff signal so
        // it is not mistaken for a duplicate (deduping there would quit to nothing).
        let handoff = consumeFreshRelaunchHandoff()
        let launchedQuietly = consumeQuietRelaunch()   // #6158: a restart nobody asked for, made behind another app
        startPutAway = consumePutAwayRelaunch()   // kosmos#10116 review 4
        // review 4: read once, at launch, before this process restarts anything. review 5: and only when this launch IS a restart
        // (the handoff), since the marker is stored and nothing clears it in connect mode: a launch the person made later is not a came-back.
        cameBackAtLaunch = handoff ? relaunchedAtVersion : nil
        cameBackFor = handoff ? UserDefaults.standard.string(forKey: Self.relaunchedTargetKey) : nil
        // review 6: from launch, so the wake that starts an update look (connect looks on wake) is itself counted.
        connectWakeObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.lastWakeUptime = ProcessInfo.processInfo.systemUptime
            self?.connectBusySince = nil   // review 7: a wake starts the busy clock over
        }
        let other = otherRunningInstance()
        if shouldDeferToExistingInstance(handoff: handoff, otherRunning: other != nil) {
            logLine("#2124: another Kosmos instance is already running; activating it and exiting this duplicate")
            /* Raise the survivor's WINDOWS, not just its process: .activateAllWindows brings
               the existing instance's window forward so the person sees it after this
               duplicate exits, rather than a process that is frontmost with nothing on
               screen. Log the result so a declined activation is diagnosable.
               ⚠️ ACCEPTED RESIDUAL: if the survivor's window was CLOSED (this app hides via
               orderOut rather than quitting, closingWindowQuits=false), it is off the window
               server and activation cannot bring it back -- only the survivor's own
               applicationShouldHandleReopen re-shows it, and macOS does not route a reopen
               here because the duplicate is a different bundle PATH. In the reported #2124
               scenario the survivor's window is freshly shown (visible), so this surfaces it;
               the hidden-window edge is a rarer follow-up (a cross-process reopen/notify). */
            if let survivor = other, !survivor.activate(options: [.activateAllWindows]) {
                logLine("#2124: activation of the existing instance was declined by the OS")
            }
            /* 🛑 SET THIS BEFORE terminate, exactly as the #2094 relaunch path does.
               NSApp.terminate re-enters applicationShouldTerminate, which -- with this
               flag false -- shows the "Your agents keep running" quit dialog and, if the
               person dismisses it, returns .terminateCancel and the DUPLICATE STAYS OPEN,
               defeating this whole guard. The dedup is not a person-initiated quit; there
               is nothing to confirm, so terminate cleanly. */
            isActuallyQuitting = true
            NSApp.terminate(nil)
            return
        }
        NSApp.setActivationPolicy(.regular)
        // kosmos#10493: here, after the duplicate check above, so a duplicate that quits never rotates the record.
        startAppRunRecord()
        // #4356: read before anything starts, so a connect computer never starts its board.
        readLaunchComputerMode()
        buildMenu()
        buildWindow()
        if computerMode == .connect {
            logLine("#4356: this computer connects to agents on another computer; its own board is not started")
            loadConnect()
            stopBoardIfRunning()
        } else {
            loadBoard()
        }
        // #6158: a quiet restart stays behind the app the person (or an agent's simulator run) is using.
        if launchedQuietly { logLine("#6158: restarted onto a new version behind another app; not taking focus") }
        else { NSApp.activate(ignoringOtherApps: true) }
        if computerMode != .connect {
            // #2125 slice 3: keep the native Accessibility verdict fresh for the first-run
            // gate (spawned under the bundled tmux; see startA11yTrustChecks). Best-effort
            // and non-fatal -- if it cannot run, the gate stays fail-safe (Continue enabled).
            startA11yTrustChecks()
            // #1 / #2189: notice a webview grant-button's prompt request and fire the real
            // macOS prompt under tmux on demand. Best-effort, non-fatal.
            startPromptRequestWatcher()
            // #4342: from here on, a wake that leaves the board wedged recovers on its own.
            startBoardWakeWatch()
        }
        // #965 test seam, same testing-only contract as KOSMOS_APP_TEST_HOME:
        // fire reloadBoard() once after N seconds, so a harness can drive the
        // reload decision path end to end without Accessibility permission for
        // synthetic Cmd-R keystrokes. Never set by the installer.
        if let after = ProcessInfo.processInfo.environment["KOSMOS_APP_TEST_RELOAD_AFTER"] {
            if let seconds = Double(after), seconds >= 0, seconds.isFinite {
                logLine("KOSMOS_APP_TEST_RELOAD_AFTER=\(seconds): scheduling one test reload")
                DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in
                    self?.reloadBoard(nil)
                }
            } else {
                // A bad value logs its rejection rather than vanishing, in the
                // file's observe-everything style -- a harness with a typo'd
                // value should see WHY nothing fired.
                logLine("KOSMOS_APP_TEST_RELOAD_AFTER=\(after): rejected (not a non-negative number of seconds)")
            }
        }
    }

    // MARK: #2125 slice 3 -- keeping the native Accessibility verdict fresh
    //
    // The engine cannot read Accessibility trust (#1344); the native app does it via
    // AXIsProcessTrusted and writes the verdict where engine/a11ystatus.js reads it,
    // and the first-run Continue gate consumes it (fail-safe: it only ever BLOCKS on a
    // positive checkable:true+trusted:false). The hatches are spawned under the bundled
    // tmux on the BELIEF that this would make the verdict reflect TMUX's trust -- tmux
    // being the responsible process that owns the folder-TCC grant, and the process the
    // copy tells the user to grant ("Turn on Tmux in Accessibility"). ⚠️ THAT BELIEF IS
    // VERIFIED WRONG (see the correction below): accessibility is keyed on the CALLING
    // BINARY, so the under-tmux read reports the kosmos-APP's trust, not tmux's. The
    // spawn-under-tmux is retained only because the axPROMPT is the mechanism that
    // surfaces an Accessibility entry at all -- but by the SAME calling-binary rule that
    // entry is the kosmos-APP's, NOT tmux's, which is exactly why #2189 sees "no Tmux to
    // enable" when the pane opens Accessibility. The axCHECK's verdict likewise does not
    // describe tmux and must not be read as if it does. Check and prompt use the same AX
    // API family in the same binary; neither can be attributed to tmux.
    //
    // 🛑 THE ATTRIBUTION IS VERIFIED WRONG (2026-09-06, #2125), AND THE HARM WAS THE
    // OPPOSITE DIRECTION FROM WHAT THIS COMMENT ORIGINALLY ANTICIPATED. It read: the
    // one risk is a FALSE-BLOCK (app ungranted, tmux granted -> trusted:false ->
    // Continue stuck). Josh's 0.6.42 fresh-account re-test showed the real failure is a
    // FALSE-GREEN: the under-tmux AXIsProcessTrusted reports the APP's trust (accessibility
    // is keyed on the CALLING BINARY, not the responsible process), so on a fresh account
    // the tmux gate read ACTIVATED on arrival while tmux was ungranted and absent from the
    // Accessibility list. So the LOAD-BEARING UNKNOWN of #2125 is now resolved: an
    // under-tmux re-exec reports the APP's trust, NOT tmux's. This verdict therefore does
    // not describe tmux at all. #2189 (Open-Accessibility surfaces no Tmux to enable) is
    // the same seam. Fix = the pending #2125 keep/drop fork (KEEP: one-identity routing;
    // DROP: remove the ask, no synthetic-input API is used). Do not re-assume the tmux
    // attribution. Root: ~/work/Josh-Brain/Projects/kosmos-tcc-identity-root-2378-1-3-2026-09-06.md
    //
    // ⚠️ THE PROTECTION IS THE RELEASE PROCESS, NOT THIS CODE. There is no in-code guard
    // here (no feature flag, no channel check, no bias-to-trusted default): this writer
    // emits the REAL reading unconditionally, deliberately, so the attribution CAN be
    // verified on a fresh install (the bias-to-trusted mitigation in the plan would make
    // the writer inert and UNVERIFIABLE, which is why it is NOT applied). So a
    // #2125-carrying build MUST NOT promote to prod until the deferred fresh-install
    // verify on #2125 passes on staging. If that human gate is skipped, this code can
    // false-block. Ruled by Splinter (build-now + deferred-verify); do not silently
    // change it to a bias default without re-opening that decision, because it breaks
    // the verify.
    private func startA11yTrustChecks() {
        // The bundled tmux lives under the resolved install home, the same home
        // startBoard uses. resolveInstall is a pure, synchronous function; a failure
        // to resolve is non-fatal -- the gate is fail-safe, so no reading just means
        // Continue stays enabled.
        guard let home = try? resolveInstall(config: KosmosInstallConfig.load()).kosmosHome else {
            logLine("a11y: could not resolve the install home; skipping Accessibility checks (gate stays fail-safe)")
            return
        }
        // #2347 (Josh's 0.6.41 fresh-install re-test): NO a11y PROMPT at launch. #2371
        // fixed the bundled-tmux path so spawnAxHatchUnderTmux now actually fires; that
        // turned this once-at-launch axprompt into the FIRST thing a user saw on
        // install, before the Access screen -- and it activated accessibility at install
        // time, so the later Access-screen tmux step read "Activated" and the person
        // skipped the Turn-On flow. The prompt must fire ONLY on-demand: the Access
        // screen's tmux Turn-On POSTs /api/a11y-prompt and startPromptRequestWatcher
        // (below) fires the axprompt hatch then. So the launch-time axprompt is removed;
        // the on-demand watcher owns it. (File-access already fires on-demand only.)
        //
        // The axCHECK stays at launch + on a timer: it only READS trust
        // (AXIsProcessTrusted, no prompt) and writes a11y-status.json for the first-run
        // Continue gate to poll. Reading is not prompting.
        // Refresh now, then on a repeating timer well inside a11ystatus's staleness
        // window (5 min) so the first-run screen always polls a fresh verdict.
        spawnAxHatchUnderTmux(kosmosHome: home, hatch: "--kosmos-app-axcheck")
        a11yTimer?.invalidate()   // #4356: callable again after a switch back to run; never two timers
        a11yTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            self?.spawnAxHatchUnderTmux(kosmosHome: home, hatch: "--kosmos-app-axcheck")
        }
    }

    // (currentlyTrusted() was removed with the launch-time axprompt in #2347: it existed
    // only to decide that one-shot launch prompt, which no longer fires. The on-demand
    // axprompt is benign if the user is already trusted -- macOS no-ops it -- so no
    // pre-check is needed on that path.)

    // Spawn a native hatch UNDER the bundled tmux via a PRIVATE tmux server socket
    // (-L kosmos-axcheck), so this never touches the user's own tmux sessions. The
    // hatch runs detached, writes its verdict (axcheck) or triggers the system prompt
    // (axprompt), and exits; the private server winds down with its last session.
    // Not waited on: the hatch is detached and blocking the main thread on it would
    // beachball launch -- the reading lands within a moment and the poll picks it up
    // (fail-safe until it does).
    // MARK: On-demand permission prompts (#1 / #2189)
    //
    // The permission screens' grant buttons must fire the REAL macOS prompts on demand,
    // not just open Settings (Josh's 0.6.39 #1: "clicking the grant button ... didn't
    // actually ask for the correct permission"). The webview button POSTs to the engine
    // (server.js), which drops a request file in the shared store dir; this watcher --
    // running in the APP, the process that can spawn under the bundled tmux -- notices it
    // and fires the matching hatch under tmux, using the SAME under-tmux spawn the
    // launch-time axcheck uses. Firing through the app rather than letting the engine
    // spawn tmux keeps the spawn tree IDENTICAL to the proven launch (axcheck) path,
    // adding no new attribution assumption to the #2125 seam. (The attribution the
    // Accessibility API actually reports is now RESOLVED, not an open question: the AX
    // call is labelled by the calling binary, the kosmos-app, not tmux -- verified by
    // Josh's 0.6.42 fresh-account re-test, see the startA11yTrustChecks correction. This
    // watcher's job is only the on-demand FIRING, timing fixed in #2347.)
    private func startPromptRequestWatcher() {
        checkPromptRequests()
        checkScanRequest()
        // 1.5s: fast enough that a grant button feels like it fired the prompt, cheap
        // enough (a fileExists on two paths) to run continuously.
        promptRequestTimer?.invalidate()   // #4356: callable again after a switch back to run; never two timers
        promptRequestTimer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            self?.checkPromptRequests()
            self?.checkScanRequest()
        }
    }

    // #3 / #2125 follow-up: the import-scan TCC-root walk. The engine drops scan-request.json;
    // this claims it by an ATOMIC rename to scan-request.inflight (so two 1.5s ticks cannot
    // both launch a walk) and fires --kosmos-app-scan under tmux -- the SAME spawn path as the
    // file-access hatch, so the walk runs under the APP identity that holds the S2 grant and
    // fires no fresh Documents prompt. The hatch reads the .inflight file, writes
    // scan-result.json (atomic, nonce-tagged) and removes the .inflight file.
    private func checkScanRequest() {
        guard let req = storeFileURL("scan-request.json"),
              FileManager.default.fileExists(atPath: req.path),
              let inflight = storeFileURL("scan-request.inflight") else { return }
        // A request older than 60s is abandoned (the engine's poll times out well before
        // then); drop it rather than fire a walk nobody is waiting on.
        if let attrs = try? FileManager.default.attributesOfItem(atPath: req.path),
           let mtime = attrs[.modificationDate] as? Date,
           Date().timeIntervalSince(mtime) > 60 {
            try? FileManager.default.removeItem(at: req)
            logLine("scan-request: dropped stale request (older than 60s)")
            return
        }
        guard let home = try? resolveInstall(config: KosmosInstallConfig.load()).kosmosHome else { return }
        // The rename IS the consume: exactly one tick wins it, and a failure (already claimed,
        // or gone) means another tick got there first -- so bail without firing.
        do {
            // Replace any leftover .inflight from a crashed prior walk, then claim.
            try? FileManager.default.removeItem(at: inflight)
            try FileManager.default.moveItem(at: req, to: inflight)
        } catch {
            return
        }
        spawnAxHatchUnderTmux(kosmosHome: home, hatch: "--kosmos-app-scan")
    }

    private func checkPromptRequests() {
        // Steady state is cheap: only a fileExists per request name. Resolve the install
        // (config load + disk path resolution) ONLY when a request is actually pending,
        // rather than every 1.5s tick for the app's whole idle lifetime.
        let names = ["a11y-prompt-request", "file-access-prompt-request", "a11y-recheck-request"]
        let pending = names.contains { name in
            guard let u = storeFileURL(name) else { return false }
            return FileManager.default.fileExists(atPath: u.path)
        }
        guard pending else { return }
        // kosmosHome carries the bundled tmux; a failure to resolve means we cannot spawn
        // under tmux, so there is nothing to do (the button's Settings fallback covers it).
        guard let home = try? resolveInstall(config: KosmosInstallConfig.load()).kosmosHome else { return }
        consumeRequest(named: "a11y-prompt-request") { [weak self] in
            self?.spawnAxHatchUnderTmux(kosmosHome: home, hatch: "--kosmos-app-axprompt")
            // Refresh the verdict now. Accessibility is granted asynchronously (the user
            // toggles tmux in System Settings), so this does NOT flip the pill by itself
            // -- it just keeps the reading fresh; the 60s timer or a later re-request
            // captures the eventual grant. (Contrast the file-access hatch, where the TCC
            // prompt is synchronous and the one hatch can capture the grant.)
            self?.spawnAxHatchUnderTmux(kosmosHome: home, hatch: "--kosmos-app-axcheck")
        }
        consumeRequest(named: "file-access-prompt-request") { [weak self] in
            // One hatch both fires the Files-and-Folders prompt and writes the verdict
            // (see fileAccessReading / --kosmos-app-fileaccessprompt).
            self?.spawnAxHatchUnderTmux(kosmosHome: home, hatch: "--kosmos-app-fileaccessprompt")
        }
        // #3282: the "tmux-a11y-prompt-request" consumer (and spawnTmuxAutomationPrompt) were
        // removed. That onboarding pre-register was written only by the deleted
        // /api/tmux-a11y-prompt route, whose web trigger #3113/#3298 removed. The runtime
        // automation path (engine/terminal.js osascript under tmux) is separate and untouched.
        consumeRequest(named: "a11y-recheck-request") { [weak self] in
            // #2912: a manual "Check again" on the Access screen. Run ONLY the axcheck
            // (AXIsProcessTrusted, no prompt) so a just-granted permission is re-measured
            // and a11y-status.json is rewritten AT ONCE -- no axprompt (a re-check must not
            // re-surface the system dialog) and no wait on the 60s timer. The app reading
            // its OWN trust needs no Full Disk Access, which is exactly the fresh-install-
            // no-FDA case where the engine's appGrant() read is unavailable and the route
            // falls back to this native file -- so this is what makes "Check again" force a
            // fresh verdict there instead of re-reading the same stale 60s file.
            self?.spawnAxHatchUnderTmux(kosmosHome: home, hatch: "--kosmos-app-axcheck")
        }
    }

    // If a fresh request file is present, consume it (delete) and fire the hatch. A
    // request older than 30s is dropped unfired (it is from a previous run), and the
    // hatch fires only if the delete actually succeeded, so a failed delete cannot
    // re-fire the prompt every tick.
    private func consumeRequest(named name: String, fire: () -> Void) {
        guard let url = storeFileURL(name),
              FileManager.default.fileExists(atPath: url.path) else { return }
        // Drop a request older than 30s rather than fire it. Such a request reflects a
        // click from a PREVIOUS run: the app was up when the engine wrote it (so
        // nativePresent passed), then quit before this watcher's next tick consumed it,
        // and the file persisted to this launch. Firing a TCC prompt the user did not
        // just ask for is surprising -- and unlike the live case there is no button
        // click to explain it. 30s comfortably covers the POST -> 1.5s-tick latency of a
        // real click. (#2347: this now matters EQUALLY for both requests -- neither a11y
        // nor file-access fires at launch any more, so a leftover request of either kind
        // would be the only way an un-asked-for prompt could appear; the 30s drop is what
        // prevents it.)
        if let attrs = try? FileManager.default.attributesOfItem(atPath: url.path),
           let mtime = attrs[.modificationDate] as? Date,
           Date().timeIntervalSince(mtime) > 30 {
            // Log by what actually happened: an unconditional "dropped" would lie when
            // the delete failed (the file survives and the next tick retries).
            do {
                try FileManager.default.removeItem(at: url)
                logLine("prompt-request: dropped stale \(name) (older than 30s)")
            } catch {
                logLine("prompt-request: could not drop stale \(name) (\(error.localizedDescription)); will retry next tick")
            }
            return
        }
        // Delete before firing, and fire ONLY if the delete succeeded. The delete is
        // the consume: a hatch that takes a moment cannot be launched twice by
        // successive ticks -- but that guarantee holds only when the file is actually
        // gone. A best-effort `try?` that failed while still firing would leave the
        // request on disk and re-fire a real TCC prompt every 1.5s until the staleness
        // guard drops it (prompt spam). So on a delete failure we log and bail; the next
        // tick retries the delete, and staleness is the backstop. (A transient SPAWN
        // failure still loses the one request, but the gate poll never flips, so a
        // re-click re-requests it -- recovery without a double-prompt.)
        do {
            try FileManager.default.removeItem(at: url)
        } catch {
            logLine("prompt-request: could not consume \(name) (\(error.localizedDescription)); not firing to avoid a re-fire loop")
            return
        }
        logLine("prompt-request: consumed \(name); firing under tmux")
        fire()
    }

    // #3282: spawnTmuxAutomationPrompt was REMOVED. It ran an osascript automation op under
    // the bundled tmux to pre-register the tmux Accessibility/Automation grant during
    // onboarding, driven by the deleted /api/tmux-a11y-prompt route (web trigger removed by
    // #3113/#3298). With no caller it was dead code. The runtime path that actually acquires
    // the grant at first agent action (engine/terminal.js osascript under tmux) is separate
    // and unchanged; spawnAxHatchUnderTmux (the app-subject a11y/file-access hatch) also remains.

    private func spawnAxHatchUnderTmux(kosmosHome: String, hatch: String) {
        guard let exe = Bundle.main.executableURL?.path else {
            logLine("a11y: no executable path; cannot spawn \(hatch)")
            return
        }
        guard let tmux = resolveBundledTmux(kosmosHome: kosmosHome) else {
            logLine("a11y: no bundled tmux under \(kosmosHome) (looked at AGENT_WORKFORCE_TMUX_BIN and tmux/bin/tmux); skipping \(hatch) (gate stays fail-safe)")
            return
        }
        let p = Process()
        p.executableURL = URL(fileURLWithPath: tmux)
        // Single-quote the executable path so a space in the bundle path cannot split
        // the command tmux hands to /bin/sh; an app-bundle path carries no single quote.
        p.arguments = ["-L", "kosmos-axcheck", "new-session", "-d", "'\(exe)' \(hatch)"]
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        do {
            try p.run()
        } catch {
            logLine("a11y: could not spawn tmux for \(hatch): \(error.localizedDescription)")
        }
    }

    // MARK: Window

    private func buildWindow() {
        let contentRect = NSRect(x: 0, y: 0, width: 1200, height: 800)
        window = NSWindow(
            contentRect: contentRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Kosmos"
        window.center()
        window.delegate = self
        window.isReleasedWhenClosed = false // we hide, never dealloc, on close

        webView = AppDelegate.makeWebView(frame: contentRect, delegate: self, isMainWindow: true)
        applyLocalLoadRules()   // kosmos#10049: from the first page on; badgeOrigin's didSet keeps them current
        window.contentView = webView

        // kosmos#10116 review 4: a restart made while the window was put away opens it put away (the Dock icon brings it back).
        switch startPutAway {
        case "hidden": logLine("#10116: opened with the window closed, as it was before the restart"); windowClosedByPerson = true   // review 7
        case "mini": window.makeKeyAndOrderFront(nil); window.miniaturize(nil)   // shown, then to the Dock (it is seen briefly)
        case "apphidden": window.orderBack(nil); NSApp.hide(nil)   // review 5: Cmd-H, so Cmd-Tab brings it back; behind, so no flash
        default: window.makeKeyAndOrderFront(nil)
        }
    }

    private func loadBoard() {
        // #6411: what began THIS start, captured and the marker cleared first, before anything below can leave this
        // function. Captured now, as the alert wording belongs to what triggered this attempt, not to the flags when
        // the start resolves (boardStartAdvice still checks, when it shows, that the item is there to choose).
        let origin: BoardStartOrigin = boardStartFromBackHome ? .backHome : (boardRecoveryIsUserInitiated ? .reload : .launch)
        boardStartFromBackHome = false
        // #4356: every way into here (launch, Reload's fall-through, a navigation failure's one-shot)
        // would run `kosmos start`, which clears board.stopped. None of them may on a connect computer.
        guard computerMode != .connect else {
            logLine("#4356: loadBoard refused on a connect computer; loading sign-in instead")
            loadConnect()
            return
        }
        // A fresh attempt starts with a clean slate; the delegate methods
        // below re-set these if THIS attempt fails too (#965). Disarming the
        // one-shot here matters: without it, an armed fall-through from a
        // reload could survive into a later, unrelated navigation failure and
        // fire a full board restart the user never asked for. Known cost of
        // the clean slate: if THIS attempt's `kosmos start` fails over a
        // stale committed page, the next press burns one doomed reload()
        // round-trip before its own fall-through lands back here -- still
        // one press per recovery, just a slower first hop.
        lastLoadFailed = false
        recoverOnReloadFailure = false
        reloadNavigation = nil
        boardLoadNavigation = nil
        // Testing shortcut, unchanged from phase 1: point directly at an
        // already-running board (a hand-booted sandbox), skipping the real
        // resolve/start path entirely. Not present in the shipped app's
        // decision tree -- KOSMOS_URL is never set by the installer.
        if let urlString = ProcessInfo.processInfo.environment["KOSMOS_URL"] {
            // #1946: tokenize the override too, so pointing KOSMOS_URL at an
            // enforcing board loads a working board rather than a 403 shell. A
            // sandbox board has no token, so this is a no-op there (the test path's
            // usual target).
            guard let url = tokenizedBoardURL(urlString) else {
                showStartupFailureAlert(detail: "The address \(urlString) is not a valid URL.")
                return
            }
            logLine("LOADING \(urlForLog(url)) (KOSMOS_URL override, test path)")   // #6358: never the token
            /* #3996: the page on the chosen board still feeds the Dock badge (its origin is the board);
               the app's own poll needs the resolved port, so it stays off here. */
            if let host = url.host { badgeOrigin = (host, url.port ?? Self.defaultPort(url.scheme)) }
            logLine("dock badge: fed by the page only under KOSMOS_URL")
            boardLoadNavigation = webView.load(URLRequest(url: url))
            return
        }

        let config = KosmosInstallConfig.load()
        logLine("KosmosInstallConfig.load() -> \(config == nil ? "nil (no baked config; using defaults/overrides)" : "loaded")")

        let resolved: ResolvedInstall
        do {
            resolved = try resolveInstall(config: config)
            resolvedPort = resolved.port
            badgeOrigin = ("127.0.0.1", resolved.port)
            startDockBadge(port: resolved.port)
        } catch InstallResolutionError.noOwnInstallForOtherUser {
            // Logged before the modal so a test double can observe the
            // refusal without needing to click the dialog it is about to
            // block on (see the modal note on showStartupFailureAlert below).
            logLine("resolveInstall: refused, no own install for this account")
            // #664's dialog (see showForeignAccountAlert; #3114 gave it a Download button and
            // trimmed the wording, so it is no longer the bash launcher's text verbatim).
            showForeignAccountAlert()
            return
        } catch {
            showStartupFailureAlert(detail: "Could not determine which Kosmos to open: \(error.localizedDescription)")
            return
        }
        logLine("resolved kosmosHome=\(resolved.kosmosHome) port=\(resolved.port)")

        // #965: `bin/kosmos start` health-checks and, when the board is down,
        // runs a full boot -- seconds of wall clock. At launch that block was
        // invisible; now that Cmd-R re-enters this path mid-session, running
        // it on the main thread would beachball the app for the whole boot.
        // Run it off the main thread; every UI outcome marshals back.
        boardStartInFlight = true
        boardStartGeneration += 1
        let generation = boardStartGeneration
        // The alert wording follows `origin`, captured at the top of this
        // function for THIS attempt (#6411).
        // Watchdog: if the start never resolves (the drain in startBoard can
        // block past the child's exit if a future grandchild inherits stderr
        // -- see the comment there), a permanently-true flag would make every
        // future Cmd-R a silent no-op, which is the exact hole #965 fixes.
        // 300s is a ceiling chosen to sit far beyond any plausible boot,
        // cold first start included -- asserted, not measured; firing is
        // LOUD (an alert below), so a too-small value gets noticed in the
        // field rather than silently eating slow boots.
        DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self] in
            guard let self = self else { return }
            if self.boardStartInFlight && self.boardStartGeneration == generation {
                logLine("watchdog: board start gen \(generation) unresolved after 300s; re-arming Reload")
                self.boardStartInFlight = false
                // Best-effort reap. Terminating a hung CHILD closes its
                // stderr, unblocks startBoard's drain, and frees the queue
                // thread. If the hang is instead an inherited fd held open by
                // a GRANDCHILD (the cross-file case named in startBoard),
                // this SIGTERM cannot reach it and one drain thread stays
                // leaked for that attempt -- the re-arm, not this kill, is
                // the user-facing guarantee. ACCEPTED including accumulation:
                // if the cross-file invariant regresses, EVERY start hangs
                // this way and repeated presses leak one thread per 300s
                // cycle toward GCD's ~64-thread pool. That is hours of
                // retrying against an already-broken install whose tripwire
                // comment (startBoard) is the fix pointer; a firing cap here
                // would be machinery for a regression two layers deep.
                if let s = self.inFlightStart, s.generation == generation {
                    if s.process.isRunning {
                        logLine("watchdog: terminating hung kosmos start (pid \(s.process.processIdentifier))")
                        s.process.terminate()
                    } else {
                        // The child already exited; the hang is the drain
                        // (a grandchild holding stderr). Nothing to kill
                        // safely -- the isRunning check narrows the
                        // recycled-pid window to microseconds (it cannot
                        // close a TOCTOU entirely; nothing in userspace can).
                        logLine("watchdog: hung start's child already exited; drain blocked by an inherited fd, leaving it")
                    }
                    self.inFlightStart = nil
                }
                // Bump the generation so the hung start, if it EVER resolves,
                // is stale and reports nothing. Without this, its minutes-old
                // failure could surface a "could not start" alert over a
                // page the user has long since reloaded to health. Cost: a
                // late lone SUCCESS is also dropped -- acceptable, the user's
                // next retry reaches the now-running board anyway (Cmd-R, or
                // View > Back to This Computer for a start from that item,
                // as the alert below says: boardStartRetry).
                self.boardStartGeneration += 1
                // Say so; a silent blank window is the failure mode this
                // whole feature exists to end. Neutral headline: the start
                // did not conclusively fail, it is being given up on.
                let advise = self.boardStartAdvice(for: origin)
                self.showStartupFailureAlert(detail: "Kosmos is taking unusually long to start. Click OK, then \(boardStartRetry(advise)).", title: "Kosmos is still starting")
            }
        }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let result = startBoard(kosmosHome: resolved.kosmosHome, port: resolved.port) { process in
                // Register the live process for the watchdog, unless the
                // watchdog already gave up on this generation (spawn landing
                // that late is not a real timeline, but the guard is free).
                DispatchQueue.main.async { [weak self] in
                    guard let self = self, self.boardStartGeneration == generation else { return }
                    self.inFlightStart = (generation, process)
                }
            }
            DispatchQueue.main.async {
                guard let self = self else { return }
                // #4356: a start already running when the person chose Connect can finish after the
                // stop did. Undo it, before the stale-generation check below drops the result.
                if self.computerMode == .connect {
                    logLine("#4356: a board start finished after Connect; stopping it again")
                    // Retire this start as finished, or the 300 s watchdog says "still starting" on a
                    // computer that runs no board; and hold Run agents until this stop is done.
                    if let s = self.inFlightStart, s.generation == generation { self.inFlightStart = nil }
                    self.boardStartInFlight = false
                    self.boardStartGeneration += 1
                    self.stopsInFlight += 1
                    DispatchQueue.global(qos: .utility).async { [weak self] in
                        _ = stopBoard(kosmosHome: resolved.kosmosHome, port: resolved.port)
                        DispatchQueue.main.async { self?.stopsInFlight -= 1 }
                    }
                    return
                }
                // This generation's process is no longer the watchdog's
                // business once its start resolved, stale or not.
                if let s = self.inFlightStart, s.generation == generation {
                    self.inFlightStart = nil
                }
                // A start that resolves only after its watchdog re-armed (or
                // after a newer start superseded it) reports nothing: acting
                // on its outcome would race the newer attempt's load/alert.
                guard self.boardStartGeneration == generation else {
                    logLine("stale board start gen \(generation) resolved late; ignoring its outcome")
                    return
                }
                self.boardStartInFlight = false
                switch result {
                case .failed(let message):
                    logLine("startBoard failed: \(message)")
                    // Bash launcher wording verbatim, including its ONE distinction:
                    // "your Kosmos" only for a different account opening its OWN
                    // install (isOwnAccount == false); the generic "Kosmos" for
                    // every other failure, override included. The remedy after it
                    // follows what began this start (boardStartFailureRemedy: launch,
                    // Reload #965, or Back to This Computer #6411).
                    let whose = resolved.isOwnAccount ? "Kosmos" : "your Kosmos"
                    let advise = self.boardStartAdvice(for: origin)
                    self.showStartupFailureAlert(detail: "Something went wrong while \(whose) was starting. \(boardStartFailureRemedy(advise))")
                case .alreadyRunningOrStarted:
                    let urlString = "http://127.0.0.1:\(resolved.port)"
                    guard let url = self.withModeQuery(tokenizedBoardURL(urlString)) else {
                        self.showStartupFailureAlert(detail: "The address \(urlString) is not a valid URL.")
                        return
                    }
                    logLine("LOADING \(urlForLog(url))")   // #6358: never the token
                    self.boardLoadNavigation = self.webView.load(URLRequest(url: url))
                }
            }
        }
    }

    // MARK: #4356: this computer runs agents, or connects to agents on another computer

    /// Once, at launch, before anything starts. The KOSMOS_URL test path has no install to read,
    /// and an install that cannot be resolved is loadBoard's to explain: both behave as today.
    private func readLaunchComputerMode() {
        // The release switch (KOSMOS_FIRSTRUN_CHOICE): off, every Mac runs agents, as before #4356.
        guard kosmosFirstRunChoice else { computerMode = .run; return }
        guard ProcessInfo.processInfo.environment["KOSMOS_URL"] == nil,
              let install = try? resolveInstall(config: KosmosInstallConfig.load())
        else { computerMode = .run; return }
        let home = install.kosmosHome
        modeHome = home
        modePort = install.port
        computerMode = readComputerMode(kosmosHome: home)
        modeAskedThisLaunch = computerMode == .unset || computerMode == .unreadable
        logLine("#4356: this computer's mode is \(computerMode.rawValue)")
    }

    /// The board's address, plus what the page must know: `unset` shows the first screen before
    /// first run, `unreadable` shows it even after first run (web frChoiceWanted), and `both` ends
    /// first run at Kosmos Plus sign-in (web frPlusLast).
    func withModeQuery(_ url: URL?) -> URL? {
        guard let url, computerMode == .unset || computerMode == .unreadable || computerMode == .both,
              var comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
        else { return url }
        var items = comps.queryItems ?? []
        items.append(URLQueryItem(name: "mode", value: computerMode.rawValue))
        comps.queryItems = items
        return comps.url ?? url
    }

    /// #4356: after a run or both answer, the board is started if it is not running. The screen was
    /// served by the board, but an update can stop it while the screen waits (its pause, and it does
    /// not start a board for an unreadable choice), leaving the answer on a dead page. `kosmos start`
    /// on a healthy board only checks it, and it clears board.stopped, which a run computer wants.
    /// Known race: an answer given while the update is still copying files can start from a half
    /// copied tree and fail; the failure is said (Cmd-R), and the installer's own start or launchd
    /// restart at the end of its run brings the finished board up.
    private func ensureBoardRunning(home: String) {
        guard let port = resolvedPort ?? modePort, !boardStartInFlight else { return }
        // Counted as a board start, as loadBoard's is, so a Cmd-R meanwhile is ignored (reloadDecision)
        // rather than racing a second `kosmos start` (review round 12).
        boardStartInFlight = true
        boardStartGeneration += 1
        let generation = boardStartGeneration
        // The same 300 s watchdog loadBoard has: a start that never returns must not leave every
        // Cmd-R a silent beep (#965).
        DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self] in
            guard let self, self.boardStartInFlight, self.boardStartGeneration == generation else { return }
            logLine("#4356: the start after the choice gave no answer in 300s; re-arming Reload")
            self.boardStartInFlight = false
            self.boardStartGeneration += 1
        }
        DispatchQueue.global(qos: .utility).async {
            let result = startBoard(kosmosHome: home, port: port)
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                // kosmos#7205: Welcome's Back makes Run, then Connect possible in one launch, so this start can finish
                // after switchToConnect, which does not bump boardStartGeneration. Undo it as reclaimStuckBoard does,
                // before the generation guard, or a board is left running on a connect computer (or its failure
                // alert lands over Kosmos+ sign-in).
                if self.computerMode == .connect {
                    logLine("#7205: the start after the choice finished after Connect; stopping it again")
                    self.boardStartInFlight = false
                    self.boardStartGeneration += 1
                    self.stopsInFlight += 1
                    DispatchQueue.global(qos: .utility).async { [weak self] in
                        _ = stopBoard(kosmosHome: home, port: port)
                        DispatchQueue.main.async { self?.stopsInFlight -= 1 }
                    }
                    return
                }
                guard self.boardStartGeneration == generation else { return }
                self.boardStartInFlight = false
                if case .failed(let why) = result {
                    logLine("#4356: start after the choice failed: \(why)")
                    self.showStartupFailureAlert(detail: "Kosmos could not start its board on this computer after your choice. Click OK, then press Cmd-R (View > Reload) to try again.")
                }
            }
        }
    }

    private func showChoiceNotSaved(_ home: String) {
        showStartupFailureAlert(detail: "Kosmos could not save your choice on this computer, so it may ask you again, or carry on as if this computer runs agents. Check that you can make changes in the Kosmos folder in your home folder (\(home)).", title: "Kosmos could not save your choice")
    }

    /// #4356: `kosmos stop` did not stop the board (it did not die, or something else answers on the
    /// port). Said when it happens: at the switch to connect, or at a launch's retry (stopBoardIfRunning).
    private func showBoardStillRunning() {
        logLine("#4356: kosmos stop failed; the board may still be running on this computer")
        showStartupFailureAlert(detail: "Kosmos could not stop running in the background on this computer. You can connect to your other computer anyway. Kosmos will try again the next time it opens, and it will not start again when you restart this computer.", title: "Kosmos is still running here")
    }

    /// At every launch of a connect computer: `kosmos stop`, whatever the marker says. A board left
    /// running (a stop that failed, one started by hand) is stopped again; the marker cannot be the
    /// sign, since a failed stop leaves it written too (holdBoardStopped). With nothing running, the
    /// CLI says so and writes the marker, which costs a moment and nothing else.
    private func stopBoardIfRunning() {
        guard let home = modeHome else { return }
        logLine("#4356: connect computer launching; making sure its board is stopped")
        stopsInFlight += 1
        let port = modePort   // read here, on the main thread, not from the queue below
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let outcome = stopBoard(kosmosHome: home, port: port)
            DispatchQueue.main.async {
                self?.stopsInFlight -= 1
                if outcome == .failed { self?.showBoardStillRunning() }
                // #4382: after the stop, so the look never meets a board of ours mid-stop.
                self?.startUpdateLooks()
            }
        }
    }

    private func loadConnect() {
        lastLoadFailed = false
        // kosmos#10116: after a restart onto an update made while the person was away, open the page they had open.
        let kept = UserDefaults.standard.object(forKey: Self.connectReturnKey)
        // review 2: used once, by the new process only; a reload in the old process before it quits leaves it for the new one.
        if let rec = kept as? [String: Any], (rec["pid"] as? Int) != Int(ProcessInfo.processInfo.processIdentifier) {
            UserDefaults.standard.removeObject(forKey: Self.connectReturnKey)
        }
        let start = Self.connectReturnStart(record: kept, now: Date().timeIntervalSince1970,
                                            myPid: Int(ProcessInfo.processInfo.processIdentifier)) ?? kosmosPlusSignIn
        logLine("LOADING \(start == kosmosPlusSignIn ? kosmosPlusSignIn.absoluteString : "the page open before an update restart") (#4356 connect)")
        boardLoadNavigation = webView.load(URLRequest(url: start))
    }

    /// The first screen's button. Heard while no choice is saved (unset or unreadable), and for the rest of a
    /// launch that asked (kosmos#7205, Welcome's Back), until this computer switches to connect. An install from before #4356 has no file until its next update
    /// writes `run` (install/setup.sh, when its first run is done); only the board's own page in the
    /// main frame can post here.
    func pageChoseMode(_ body: Any) {
        /* kosmos#7205: Welcome's Back returns to the choice, so a second answer in the same launch is taken too (run and
           both write their mode again; connect switches as ever). Not once this computer has switched to connect: the
           window is Kosmos+'s then, and no board page is left to ask. */
        guard let choice = body as? String, let home = modeHome,
              computerMode == .unset || computerMode == .unreadable || (modeAskedThisLaunch && computerMode != .connect)
        else { logLine("#4356: ignored a mode message while not asking (\(body))"); return }
        switch choice {
        case "run":
            // First run carries on either way; a choice that could not be saved is said (showChoiceNotSaved),
            // and with no file the computer counts as run once its first run is done.
            if !writeComputerMode(.run, kosmosHome: home) { showChoiceNotSaved(home) }
            computerMode = .run
            ensureBoardRunning(home: home)
            logLine("#4356: this computer runs agents")
        case "both":
            // Runs agents like run; first run ends at Kosmos Plus sign-in, which the page does itself.
            if !writeComputerMode(.both, kosmosHome: home) { showChoiceNotSaved(home) }
            computerMode = .both
            ensureBoardRunning(home: home)
            logLine("#4356: this computer runs agents and connects to other computers")
        case "connect":
            guard writeComputerMode(.connect, kosmosHome: home) else {
                // kosmos#7205: after Welcome's Back, run or both is already saved, so nothing asks again; say what stays.
                let stays = computerMode == .run || computerMode == .both
                    ? "so this computer still runs agents" : "so it will ask again"
                showStartupFailureAlert(detail: "Kosmos could not save your choice, \(stays). Check that you can make changes in the Kosmos folder in your home folder (\(home)).", title: "Kosmos could not switch")
                loadBoard()
                return
            }
            switchToConnect(home: home)
        default:
            logLine("#4356: ignored an unknown mode message (\(choice))")
        }
    }

    /// Everything that belongs to a board here stops: the Dock badge, the Accessibility checks and
    /// the prompt watcher, then the board itself (`kosmos stop`, off the main thread). Sign-in loads
    /// after the stop has finished either way, and a stop that failed is said (showBoardStillRunning).
    private func switchToConnect(home: String) {
        computerMode = .connect
        modeAskedThisLaunch = false   // kosmos#7205: no later page answer in this launch, even after Run agents here

        stopsInFlight += 1
        logLine("#4356: switching this computer to connect")
        // The local board's port stops being this window's: #4347's stale-app check keys on it, and
        // the pages from here on are Kosmos Plus's (ensureBoardRunning falls back to modePort).
        resolvedPort = nil
        // A Reload still in flight must not fall through to a board start when the stop kills its page.
        recoverOnReloadFailure = false
        reloadNavigation = nil
        badgeTimer?.invalidate(); badgeTimer = nil
        badgeOrigin = nil   // #5167: no board of its own to save downloads from any more
        committedPageURL = nil
        a11yTimer?.invalidate(); a11yTimer = nil
        promptRequestTimer?.invalidate(); promptRequestTimer = nil
        stopBoardWakeWatch()   // #4342: no board of its own here any more; nothing to recover on wake
        NSApp.dockTile.badgeLabel = nil
        noteBadgeState("no number (this computer connects to agents on another computer)")   // kosmos#10069
        updateRunAgentsItem()
        let port = modePort   // read here, on the main thread, not from the queue below
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let outcome = stopBoard(kosmosHome: home, port: port)
            DispatchQueue.main.async {
                guard let self else { return }
                self.stopsInFlight -= 1
                guard self.computerMode == .connect else { return }
                self.loadConnect()
                if outcome == .failed { self.showBoardStillRunning() }
                self.startUpdateLooks()   // #4382: from now on this app, not a board, keeps this computer current
            }
        }
    }

    /// The Kosmos menu's "Run agents on this computer", shown only on a connect computer. It is
    /// here and not in Settings because the Settings on screen are the OTHER computer's (#4356,
    /// Liu Kang m2442). `kosmos start` (loadBoard) clears board.stopped, and first run, never
    /// finished on this computer, opens as it would on a fresh one.
    @objc func runAgentsHere(_ sender: Any?) {
        guard computerMode == .connect, let home = modeHome else { return }
        // #4382: an install this app started before it quit is not counted in stopsInFlight; its marker is.
        let installing = updateLookInFlight || Self.installUnderWay(kosmosHome: home)
        guard stopsInFlight == 0, !installing else {
            logLine("#4356: Run agents refused for now: a stop or an update is still running")
            let detail = installing
                ? "Kosmos is still updating on this computer. Try again when it has finished."
                : "Kosmos is still stopping the board on this computer. Try again in a moment."
            showStartupFailureAlert(detail: detail, title: "One moment")
            return
        }
        guard writeComputerMode(.run, kosmosHome: home) else {
            showStartupFailureAlert(detail: "Kosmos could not save that change on this computer, so it still connects to agents on another computer. Check that you can make changes in the Kosmos folder in your home folder (\(home)), then try again.", title: "Kosmos could not switch")
            return
        }
        computerMode = .run
        logLine("#4356: switching this computer to run agents")
        stopUpdateLooks()   // #4382: the board looks for updates again, every fifteen minutes
        updateRunAgentsItem()
        loadBoard()
        startA11yTrustChecks()
        startPromptRequestWatcher()
        startBoardWakeWatch()   // #4342: this computer now hosts a board; watch wakes for a wedged one
    }

    private func updateRunAgentsItem() {
        let items = NSApp.mainMenu?.items.first?.submenu?.items ?? []
        items.first(where: { $0.action == #selector(AppDelegate.runAgentsHere(_:)) })?.isHidden = computerMode != .connect
        // Settings… (Cmd-,) opens the page's own Settings, which on a connect computer is the OTHER
        // computer's; hidden there, as the plan says this computer's settings are not on that page.
        items.first(where: { $0.action == #selector(AppDelegate.openSettings(_:)) })?.isHidden = computerMode == .connect
        updateBackHomeItem()
    }

    /// #6411: whether the window is on another computer. True in any mode but connect (run, both, or not chosen
    /// yet): a connect computer has no board of its own to go back to. Read at every commit, every switch through
    /// updateRunAgentsItem (to connect, and Run agents here), and when the page goes away; each read reads the small
    /// address file (ownKosmosPlusHost), never a cached copy.
    private func isOnAnotherComputer() -> Bool {
        computerMode != .connect && showsAnotherComputer(committedPageURL, board: badgeOrigin, ownPlusHost: ownKosmosPlusHost())
    }

    /// #6411: the origin a failed or hung board start advises with, read when its message is shown: the one place
    /// that pairs boardStartAdviceOrigin with whether View > Back to This Computer is shown right now.
    private func boardStartAdvice(for origin: BoardStartOrigin) -> BoardStartOrigin {
        boardStartAdviceOrigin(origin, itemShown: isOnAnotherComputer())
    }

    private func updateBackHomeItem() {
        let view = NSApp.mainMenu?.items.first(where: { $0.submenu?.title == "View" })?.submenu
        view?.items.first(where: { $0.action == #selector(AppDelegate.backToThisComputer(_:)) })?.isHidden = !isOnAnotherComputer()
    }

    /// #6411: View > Back to This Computer. Loads this computer's own board the way a launch does (loadBoard: the
    /// board is found running, or started, and its page loaded) in place of the other computer's page.
    @objc func backToThisComputer(_ sender: Any?) {
        // Checked again: the item was shown for the page at its last commit, and the address file can change since,
        // so a press when the window is no longer on another computer beeps. The item also stays shown while a board
        // start is in flight (nothing hides it then), and a press during one beeps too: the start is already under way.
        guard !homeProbeInFlight else {
            NSSound.beep(); logLine("backToThisComputer: refused (already asking this computer's board whether it answers)"); return
        }
        guard isOnAnotherComputer(), !boardStartInFlight else {
            NSSound.beep(); logLine("backToThisComputer: refused (not on another computer, or a start is in flight)"); return
        }
        // runAgentsHere's update hold (updateLookInFlight, and the install marker under modeHome): no board start while
        // an update is copying files in (#4382). Not its stopsInFlight check, which applies only in connect, where
        // this item is refused anyway.
        let updating = updateLookInFlight || (modeHome.map { Self.installUnderWay(kosmosHome: $0) } ?? false)
        guard !updating else {
            logLine("backToThisComputer: refused for now, an update is still running")
            showStartupFailureAlert(detail: "Kosmos is still updating on this computer. Try again when it has finished.", title: "One moment")
            return
        }
        window.makeKeyAndOrderFront(nil)
        // kosmos#10445: ask this computer's board first. One that holds its port and says nothing is offered a
        // restart (homeProbeStep); every other answer goes home as before. No home or port to ask (the first-run
        // switch is off, or nothing resolved yet): go home as before.
        guard let home = modeHome, let port = resolvedPort ?? modePort else { goHomeNow(); return }
        homeProbeInFlight = true
        logLine("backToThisComputer: asking this computer's board whether it answers on \(port)")
        probeBoardHealth(port: port, timeout: Self.wakeStuckTimeout) { [weak self] first in
            guard let self = self else { return }
            guard homeProbeStep(first: first, confirm: nil) == .confirm else {
                self.homeProbeInFlight = false
                logLine("backToThisComputer: this computer's board is \(first.rawValue); going home")
                self.goHomeNow()
                return
            }
            logLine("backToThisComputer: this computer's board did not answer; asking once more before offering a restart")
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.wakeSettleBeforeConfirm) { [weak self] in
                guard let self = self else { return }
                self.probeBoardHealth(port: port, timeout: Self.wakeStuckTimeout) { [weak self] second in
                    guard let self = self else { return }
                    self.homeProbeInFlight = false
                    if homeProbeStep(first: first, confirm: second) == .offerRestart {
                        self.offerOwnBoardRestart(home: home, port: port)
                    } else {
                        logLine("backToThisComputer: this computer's board is \(second.rawValue) on the second ask; going home")
                        self.goHomeNow()
                    }
                }
            }
        }
    }

    /// kosmos#10445: the offer, and the restart only on the person's press. The restart is the wake path's own
    /// (reclaimStuckBoard), behind the wake path's gate, read again after the dialog: a board stopped on purpose, an
    /// update, or a start already under way is left alone.
    private func offerOwnBoardRestart(home: String, port: Int) {
        // Became a connect computer during the asks: its board is being stopped, and there is nothing to offer.
        guard computerMode != .connect else {
            logLine("backToThisComputer: this is a connect computer now; no restart offered")
            return
        }
        logLine("backToThisComputer: this computer's board held its port and answered neither ask; offering a restart")
        let alert = NSAlert()
        alert.messageText = ownBoardNotAnsweringTitle
        alert.informativeText = ownBoardRestartOfferSaid()
        alert.alertStyle = .warning
        alert.addButton(withTitle: "Restart Kosmos")
        alert.addButton(withTitle: "Not Now")
        guard alert.runModal() == .alertFirstButtonReturn else {
            logLine("backToThisComputer: restart not chosen; the window stays where it is")
            return
        }
        guard computerMode != .connect else { return }   // switched to connect while the offer was up: nothing here to restart
        guard wakeRecoveryGateOpen(home: home) else {   // the gate logs its reason; the person pressed, so it is said
            showStartupFailureAlert(detail: ownBoardBusySaid(), title: "One moment")
            return
        }
        logLine("backToThisComputer: restart chosen; restarting this computer's board")
        reclaimStuckBoard(home: home, port: port, thenGoHome: true)
    }

    /// #6411: the going home itself, once this computer's board has answered or is to be started (kosmos#10445 asks
    /// first). Checked again, quietly: the asks take time, and the window can have gone home, a start can have
    /// begun, or the computer can have become a connect one meanwhile.
    private func goHomeNow() {
        guard isOnAnotherComputer() else {
            logLine("backToThisComputer: no longer on another computer; nothing to do")
            return
        }
        // The asks (and the offer) take time: a start (the wake path's restart, say) or an update can have begun
        // since the action's own checks. No board start then (#4382), and the person is told, since they asked.
        let updatingNow = updateLookInFlight || (modeHome.map { Self.installUnderWay(kosmosHome: $0) } ?? false)
        guard !boardStartInFlight, !updatingNow else {
            logLine("backToThisComputer: a start or an update began meanwhile; not going home now")
            showStartupFailureAlert(detail: ownBoardBusySaid(), title: "One moment")
            return
        }
        logLine("backToThisComputer: loading this computer's board")
        // Marked as this start's origin: if it fails or hangs, the alert says to choose this item again. Cmd-R would
        // usually just reload the other computer's page (it starts the board only if that reload's navigation fails,
        // through handleNavigationFailure's one fall-through to loadBoard). boardRecoveryIsUserInitiated cannot keep
        // that wording away (it is never reset, so it is true after any Reload). The failure keeps Reload's fallback
        // (if it keeps failing, install again); only the retry step differs. loadBoard reads and clears the marker.
        // If the item has gone by the time the message shows, the advice is Reload's, for the page then on screen
        // (each way the item goes, and the two-step case, in boardStartAdviceOrigin).
        boardStartFromBackHome = true
        // kosmos#8118: going home on purpose is the person's choice, so the next launch opens here too.
        reopenOutstanding = false
        reopenLandingDue = false
        reopenMisses = 0
        if reopenComputerHost != nil { reopenComputerHost = nil; logLine("#8118: forgot the computer to reopen (back to this computer)") }
        loadBoard()
    }

    // MARK: #4382: a connect computer keeps itself current, with no board

    /// The look, at launch (after stopBoardIfRunning's stop), when a computer switches to connect, and
    /// once a day while it stays one. A look that could not reach the release host is tried again once,
    /// an hour later (the retry itself is not retried), and a Mac that wakes when its last look is a day
    /// old looks then.
    static let updateLookInterval: TimeInterval = 24 * 60 * 60
    static let updateRetryAfterUnknown: TimeInterval = 60 * 60
    private var updateTimer: Timer?
    private var updateLookInFlight = false
    /// When the last look finished, whatever it found; the wake look keys on it.
    private var lastUpdateLookAt: Date?
    /// The look in flight is the hour retry, which is not retried again: offline, the next look is the
    /// daily one (or a wake), not one an hour for as long as the app runs.
    private var updateLookIsRetry = false
    private var updateRetry: DispatchWorkItem?
    private var updateWakeObserver: NSObjectProtocol?
    /// #4342: the run-computer wake observer. The update observer above is a CONNECT-computer
    /// thing (it only looks for an app update on wake); a run computer, which hosts the board,
    /// had no wake observer at all, so a board left wedged by sleep stayed wedged until the
    /// person quit and reopened. This one checks the local board on wake and reclaim-restarts
    /// it when it is not answering. nil when not installed.
    private var boardWakeObserver: NSObjectProtocol?
    /// Serializes overlapping wake-recovery chains. boardStartInFlight is false for the whole
    /// probe+settle+confirm window (up to ~34s: a 20s first probe, a 4s settle, a 10s confirm), so a
    /// second didWake (or a wake mid-settle) could start a
    /// second chain and, once the first chain's reclaim finished, kill the freshly-restarted board on
    /// a confirm probe that was already in flight. Each chain captures this generation at entry and
    /// drops out at its next continuation if a newer wake has bumped it -- latest wake wins, and only
    /// one chain can ever reach the reclaim. Monotonic, so (unlike a boolean) it cannot latch.
    private var wakeRecoveryGeneration = 0
    /// #4342: the wake probe timeouts. URLRequest.timeoutInterval is an IDLE timeout (it resets when
    /// bytes arrive), so for a wedged board that accepts the connection and sends NOTHING it behaves
    /// as a wall-clock deadline from the request. The FIRST post-wake probe uses the longer catch-up
    /// grace, because right after a wake a healthy board can be busy with its own catch-up work and
    /// slow to answer (Sonya's #4342 review); the confirm probe uses the shorter #4562 stuck threshold.
    /// A healthy board pays neither -- it answers in milliseconds once its event loop frees -- so only
    /// a SYNCHRONOUS block fails the first probe. This is a BOUNDED mitigation, not full protection:
    /// it tolerates post-wake catch-up up to the whole window (first probe + settle + confirm, ~34s),
    /// after which a board still not answering is reclaimed -- and a board blocked synchronously for
    /// that long is itself effectively wedged. A board doing NORMAL async catch-up answers /api/health
    /// between its I/O callbacks and so is never reclaimed; the residual is a healthy board blocked
    /// synchronously past ~34s, which this does not cover. The categorical busy-vs-wedged fix is a
    /// CPU-busy check, deferred as the follow-up once the live sleep QA measures real post-wake
    /// behavior: a blind CPU threshold here, unmeasurable on a shared box, could silently disable
    /// recovery or protection, which a longer wait cannot, so the wait is the safe interim guard.
    static let wakeStuckTimeout: TimeInterval = 10
    static let wakeFirstProbeGrace: TimeInterval = 20
    /// #4342: the settle between the first probe and the confirm probe. Named like the two timeouts above so the
    /// whole pre-reclaim window is self-documenting: wakeFirstProbeGrace (20s) + wakeSettleBeforeConfirm (4s) +
    /// wakeStuckTimeout (10s) = ~34s of sustained no-answer before a wedge is reclaimed.
    static let wakeSettleBeforeConfirm: TimeInterval = 4
    /// A version the installer finished while nobody asked (updates are on). The new app waits for the
    /// person's Restart, so words being typed on the page are never lost to a restart nobody chose.
    private var installedUpdate: String?
    /// The version offered (updates are off, or an install failed), or nil when there is no offer.
    private var offeredUpdate: String?
    /// The slim native bar under the title bar. Native on purpose (Liu Kang, #4382): on a connect
    /// computer the page belongs to the other computer, so nothing is injected into it, and there is
    /// no macOS notification (this app never asks for that permission).
    private var updateBar: NSTitlebarAccessoryViewController?
    private var updateBarLabel: NSTextField?
    private var updateBarButton: NSButton?
    /// The version whose bar the person closed with Not Now; the menu item still offers it.
    private var updateBarDismissed: String?

    private func startUpdateLooks() {
        guard computerMode == .connect else { return }
        if updateTimer == nil {
            updateTimer = Timer.scheduledTimer(withTimeInterval: Self.updateLookInterval, repeats: true) { [weak self] _ in
                self?.lookForUpdate(install: false)
            }
        }
        if updateWakeObserver == nil {
            updateWakeObserver = NSWorkspace.shared.notificationCenter.addObserver(
                forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
                guard let self, self.computerMode == .connect else { return }
                if let last = self.lastUpdateLookAt, Date().timeIntervalSince(last) < Self.updateLookInterval { return }
                logLine("#4382: woke with the last update look a day old or more; looking now")
                self.lookForUpdate(install: false)
            }
        }
        lookForUpdate(install: false)
    }

    private func stopUpdateLooks() {
        updateTimer?.invalidate(); updateTimer = nil
        updateRetry?.cancel(); updateRetry = nil
        if let o = updateWakeObserver { NSWorkspace.shared.notificationCenter.removeObserver(o); updateWakeObserver = nil }
        installedUpdate = nil
        showUpdateOffer(nil)
    }

    // MARK: #4342 -- the board comes back on its own after the Mac wakes

    /// #4342: the run-computer analog of startUpdateLooks's wake observer. A Mac that slept with the
    /// board running can wake with the board process alive but no longer answering on 16180 (the
    /// "frozen board" of #4543/#4562, which still accepts the connection but never replies). launchd's
    /// KeepAlive cannot help -- the process has not exited -- and a plain `kosmos start` refuses the
    /// held port, so nothing recovers it and the window sits on "not answering" until the person quits
    /// and reopens. This is macOS's missing equivalent of the Windows launcher's ReplaceBoardIfStuck
    /// (#4543). On wake it checks the board and, only when it is genuinely not answering, runs the
    /// authorised reclaim-restart. The page heals itself from there: its own /api/status poll clears
    /// the offline note and the restart screen on the first answer, so the window reconnects with no
    /// quit. Registered once per run session; the handler re-checks the mode, so it no-ops if the
    /// computer later becomes a connect one.
    private func startBoardWakeWatch() {
        guard computerMode != .connect, boardWakeObserver == nil else { return }
        boardWakeObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self, self.computerMode != .connect else { return }
            self.recoverStuckBoardAfterWake()
        }
    }

    private func stopBoardWakeWatch() {
        if let o = boardWakeObserver { NSWorkspace.shared.notificationCenter.removeObserver(o); boardWakeObserver = nil }
    }

    /// Fired on wake on a run computer. Probes the local board and, only if it is genuinely WEDGED
    /// (holding the port but not answering), reclaim-restarts it. The decision of what a probe result
    /// means is the pure wakeProbeOutcome() above; this method is the policy around it. Deliberately
    /// gated so it never touches a board that is fine, down-and-relaunching, or off on purpose:
    ///  - .alive (any HTTP answer, even a refusal or 404) -> nothing to do;
    ///  - .down (connection refused / unreachable) -> the board EXITED, so its port is free and
    ///    launchd's KeepAlive is already relaunching it; reclaiming would race that and could kill a
    ///    board mid-boot, so stay out (the watchdog is the backstop if launchd somehow does not);
    ///  - .wedged -> confirm with a second probe after a short settle before any kill, because right
    ///    after wake the system is still resuming (CPU/disk/network thrash, timers re-arming) and ONE
    ///    missed probe is not yet proof of a wedge. Only a SUSTAINED no-answer reclaims, so a
    ///    healthy-but-slow board is not killed.
    /// wakeRecoveryGateOpen() is re-checked before each kill, not just once up front: the probe+confirm
    /// window is long enough for the person to stop the board or an update to begin. A wake is also why
    /// the 300s busy-grace the watchdog gives a steady-state busy board is bypassed here: right after
    /// wake the agents were asleep too, so a board still wedged across two probes is wedged, not busy.
    private func recoverStuckBoardAfterWake() {
        guard let home = modeHome, let port = resolvedPort ?? modePort else {
            logLine("#4342: woke but no resolved board home/port yet; nothing to check")
            return
        }
        guard wakeRecoveryGateOpen(home: home) else { return }   // logs its own reason
        // Capture this chain's generation. A later wake bumps it; every continuation below drops out
        // if a newer chain has superseded this one, so overlapping chains never both reach the kill.
        wakeRecoveryGeneration += 1
        let gen = wakeRecoveryGeneration
        logLine("#4342: woke on a run computer; checking whether the board answers on \(port)")
        probeBoardHealth(port: port, timeout: Self.wakeFirstProbeGrace) { [weak self] outcome in
            guard let self, self.wakeRecoveryGeneration == gen, self.computerMode != .connect else { return }
            switch outcome {
            case .alive:
                logLine("#4342: board answered after wake; no restart needed")
            case .down:
                logLine("#4342: board is down (not wedged) after wake; launchd relaunches it, leaving it")
            case .wedged:
                logLine("#4342: board did not answer after wake; confirming with a second probe before any restart")
                DispatchQueue.main.asyncAfter(deadline: .now() + Self.wakeSettleBeforeConfirm) { [weak self] in
                    guard let self, self.wakeRecoveryGeneration == gen, self.computerMode != .connect else { return }
                    guard self.wakeRecoveryGateOpen(home: home) else { return }
                    self.probeBoardHealth(port: port, timeout: Self.wakeStuckTimeout) { [weak self] confirm in
                        guard let self, self.wakeRecoveryGeneration == gen, self.computerMode != .connect else { return }
                        guard confirm == .wedged else {
                            logLine("#4342: board answered (or went down) on the confirm probe; no restart")
                            return
                        }
                        guard self.wakeRecoveryGateOpen(home: home) else { return }
                        logLine("#4342: board still wedged after the confirm probe; reclaim-restarting it")
                        self.reclaimStuckBoard(home: home, port: port)
                    }
                }
            }
        }
    }

    /// The conditions under which the wake path must NOT touch the board, each logged. Checked before
    /// the first probe AND again before the reclaim, because the probe+settle+confirm window (up to
    /// ~34s) is long enough for the person to stop the board or an update to begin after the first check.
    private func wakeRecoveryGateOpen(home: String) -> Bool {
        if boardStartInFlight {
            logLine("#4342: a board start/reclaim is already in flight, leaving it")
            return false
        }
        if FileManager.default.fileExists(atPath: home + "/board.stopped") {
            logLine("#4342: the board is stopped on purpose (board.stopped); staying out")
            return false
        }
        if Self.installUnderWay(kosmosHome: home) {
            logLine("#4342: an update is under way; its own restart owns the board, staying out")
            return false
        }
        return true
    }

    /// One liveness probe of the local board's public /api/health, resolving to a WakeProbeOutcome on
    /// the MAIN thread. /api/health, NOT /api/status, and the difference is load-bearing: health is
    /// public (before the token gate), a few-byte fixed body with no snapshot() work, so it answers
    /// fast even on a board BUSY with many agents. /api/status runs the heavy snapshot() path, which a
    /// loaded board can take seconds to serve -- long enough to blow the window and get a
    /// busy-but-alive board wrongly reclaimed, the exact #4466 harm this wake path must not cause. The
    /// `timeout` is the caller's (the longer catch-up grace for the first post-wake probe, the #4562
    /// stuck threshold for the confirm -- see wakeFirstProbeGrace/wakeStuckTimeout). The (response,
    /// error) -> outcome mapping is the pure wakeProbeOutcome() so the build gate verifies it without a
    /// window server.
    private func probeBoardHealth(port: Int, timeout: TimeInterval, completion: @escaping (WakeProbeOutcome) -> Void) {
        guard let url = URL(string: "http://127.0.0.1:\(port)/api/health") else { completion(.down); return }
        var req = URLRequest(url: url)
        req.timeoutInterval = timeout
        req.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: req) { _, response, error in
            let outcome = wakeProbeOutcome(hasHTTPResponse: response != nil, errorCode: (error as NSError?)?.code ?? 0)
            DispatchQueue.main.async { completion(outcome) }
        }.resume()
    }

    /// The reclaim start, run off the main thread and guarded by boardStartInFlight like
    /// ensureBoardRunning's start so a Cmd-R (or a second wake) meanwhile does not race it. On success
    /// the page's own poll reconnects; a failure is said quietly to the log (the watchdog remains the
    /// backstop, and the person can still Cmd-R).
    private func reclaimStuckBoard(home: String, port: Int, thenGoHome: Bool = false) {
        guard !boardStartInFlight else { return }
        boardStartInFlight = true
        boardStartGeneration += 1
        let generation = boardStartGeneration
        // The same 300s re-arm mechanism loadBoard/ensureBoardRunning use, so a reclaim that never returns
        // does not leave every later Cmd-R a silent no-op (#965).
        DispatchQueue.main.asyncAfter(deadline: .now() + 300) { [weak self] in
            guard let self, self.boardStartInFlight, self.boardStartGeneration == generation else { return }
            logLine("#4342: wake reclaim gen \(generation) unresolved after 300s; re-arming")
            self.boardStartInFlight = false
            self.boardStartGeneration += 1
        }
        DispatchQueue.global(qos: .userInitiated).async {
            let result = startBoard(kosmosHome: home, port: port, reclaim: true)
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                // #4356/#4342: the reclaim can finish AFTER the person switched this computer to
                // connect. Reachable on an unset first-run computer -- the wake watch runs while
                // unset, and a connect choice made during the background start lands here.
                // switchToConnect sets computerMode but does NOT bump boardStartGeneration, so the
                // generation guard below would not catch it. Undo the start exactly as loadBoard's
                // #4356 block does, or a reclaimed board is left running on a computer that no longer
                // hosts one. This runs before the generation guard, as loadBoard's does.
                if self.computerMode == .connect {
                    logLine("#4342: a wake reclaim finished after Connect; stopping it again")
                    self.boardStartInFlight = false
                    self.boardStartGeneration += 1
                    self.stopsInFlight += 1
                    DispatchQueue.global(qos: .utility).async { [weak self] in
                        _ = stopBoard(kosmosHome: home, port: port)
                        DispatchQueue.main.async { self?.stopsInFlight -= 1 }
                    }
                    return
                }
                guard self.boardStartGeneration == generation else { return }
                self.boardStartInFlight = false
                switch result {
                case .alreadyRunningOrStarted:
                    logLine("#4342: wake reclaim restarted the board; the page will reconnect on its next poll")
                    // kosmos#10445: asked for from Back to This Computer, where the window shows another
                    // computer and no page of this one is there to reconnect: load it.
                    if thenGoHome { self.goHomeNow() }
                case .failed(let why):
                    logLine("#4342: wake reclaim could not restart the board: \(why)")
                    // kosmos#10445: the person pressed Restart Kosmos and is waiting, so this is said.
                    if thenGoHome {
                        self.showStartupFailureAlert(detail: "Kosmos on this computer could not be restarted. The window stays on the other computer. If it keeps happening, quit Kosmos and open it again.", title: ownBoardNotAnsweringTitle)
                    }
                }
            }
        }
    }

    /// #4382: whether the version on disk is one to restart into: strictly newer than the running app.
    /// An app newer than its install (a hand-run build) is never offered a "Restart" into an older one, and a
    /// version either side cannot read offers nothing (isBehind's unknown). Pure, for the update selftest.
    static func restartWanted(running: String?, onDisk: String) -> Bool {
        guard let running else { return false }
        return isBehind(running, onDisk) == true
    }

    /// #4382: an install under way here, as `kosmos update` judges it: logs/install.started younger than
    /// 30 minutes. An interrupted install leaves an older marker behind, which is not in the way.
    static func installUnderWay(kosmosHome: String) -> Bool {
        let marker = kosmosHome + "/logs/install.started"
        guard let at = (try? FileManager.default.attributesOfItem(atPath: marker))?[.modificationDate] as? Date else { return false }
        let age = Date().timeIntervalSince(at)
        return age >= 0 && age < 30 * 60   // a marker from the future (a clock change) holds nothing off
    }

    /// One more look an hour after one that could not reach the release host, not a day later.
    private func retryUpdateLookSoon() {
        guard updateRetry == nil else { return }
        let work = DispatchWorkItem { [weak self] in
            self?.updateRetry = nil
            self?.lookForUpdate(install: false, retry: true)
        }
        updateRetry = work
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.updateRetryAfterUnknown, execute: work)
    }

    /// One look, and the install when it is due. `install` is the person's choice from the offer.
    private func lookForUpdate(install: Bool, retry: Bool = false) {
        guard computerMode == .connect, let home = modeHome else { return }
        guard !updateLookInFlight else { logLine("#4382: an update look is already running"); return }
        updateLookInFlight = true
        updateLookIsRetry = retry
        // Counted as a stop of ours: "Run agents on this computer" waits for an installer to finish
        // rather than starting a board in the middle of it.
        stopsInFlight += 1
        if install {
            // Shown even when the bar was put away with Not Now (the menu item is the other way to press
            // Update): the person is told the app restarts before it does.
            let bar = updateBar ?? makeUpdateBar()
            updateBarLabel?.stringValue = "Updating Kosmos. It restarts when the update is installed."
            updateBarButton?.isHidden = true   // pressed once is enough; it comes back with the answer
            bar.isHidden = false
            let items = NSApp.mainMenu?.items.first?.submenu?.items ?? []
            items.first(where: { $0.action == #selector(AppDelegate.updateKosmosNow(_:)) })?.isHidden = true
        }
        let port = modePort   // read here, on the main thread, not from the queue below
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let answer = runKosmosUpdate(kosmosHome: home, port: port, install: install)
            DispatchQueue.main.async {
                guard let self else { return }
                self.updateLookInFlight = false
                self.stopsInFlight -= 1
                self.lastUpdateLookAt = Date()
                self.updateLookDone(answer, asked: install)
            }
        }
    }

    private func updateLookDone(_ answer: UpdateAnswer, asked: Bool) {
        guard computerMode == .connect else { showUpdateOffer(nil); return }
        if !updateLookIsRetry {
            if case .unknown = answer { retryUpdateLookSoon() }
            // #6781: a pause is lifted by the people running the fleet, not by this computer: look once more within the
            // hour; after that, a pause still on is looked at again at the app's usual look.
            if case .paused = answer { retryUpdateLookSoon() }
            // An install another run of this app started may still be going: look again within the hour.
            if case .refused = answer, !asked { retryUpdateLookSoon() }
        }
        switch answer {
        case .newer(let v):
            // Replaces a waiting Restart offer, if any: pressing Update installs the newer one and restarts.
            showUpdateOffer(v)
        case .failed(let v):
            showUpdateOffer(v, note: "Kosmos could not update to \(v). Press Update to try again.")
        case .paused(let v):
            // #6781: held on purpose, not failed. An update already installed and waiting for Restart is not held by the
            // pause (it is on disk), so that offer stays; otherwise the newer one is offered with why it waits.
            if let installed = installedUpdate { showInstalledOffer(installed) }
            else { showUpdateOffer(v, note: "Updates are paused while Kosmos checks a problem with a release. Try again later.") }
        case .updated(let v) where asked && !ownDialogOpen:
            // The person pressed Update, and the bar said it restarts when done. The offer is kept
            // underneath, so a relaunch that fails leaves Restart on offer, not nothing.
            showInstalledOffer(v)
            relaunchAfterUpdate(to: v)
        case .updated(let v):
            /* Installed because updates are on, or a dialog of ours is open. The Restart offer stays; kosmos#10116: the app
               also restarts onto it by itself, but only once the person is away (connectRestartStep). This overturns
               "never restart unasked" (#4382), which assumed a restart here would cut a person off: on a connect computer
               nothing runs here, and the page says whether anything would be lost. */
            startConnectRestart(to: v)
            showInstalledOffer(v)
        case .unknown where asked:
            // The person pressed Update and the release host could not be reached: say so, keep the offer.
            showUpdateOffer(offeredUpdate, note: "Kosmos could not reach its update server. Check your internet connection and try again.")
        case .unknown:
            // Could not look: what is on offer stays on offer (a missed look is not "nothing newer").
            if let v = installedUpdate { showInstalledOffer(v) }
        case .board where asked, .refused where asked:
            // The person pressed Update and it could not start here (another install is under way, or a
            // board now runs): say so, and keep what was offered.
            showUpdateOffer(offeredUpdate, note: "Kosmos could not start the update right now. Try again in a few minutes.")
        case .current(let v) where installedUpdate == nil && Self.restartWanted(running: runningAppVersion(), onDisk: v)
                                   && Self.freshAppURL(theirs: v) != nil:
            // What is on disk is newer than what is running, and an app carrying it is there: an install this app
            // did not see finish (another run of it started it, or a relaunch failed). Offer the Restart.
            startConnectRestart(to: v)   // kosmos#10116: and restart onto it once the person is away
            showInstalledOffer(v)
        case .current, .board, .refused:
            // A later look finds the installed version current; an installed update still waits for Restart.
            if let v = installedUpdate { showInstalledOffer(v) } else { showUpdateOffer(nil) }
        }
    }

    /// The bar and the menu item, once a new version is installed and waits for a restart.
    private func showInstalledOffer(_ v: String) {
        installedUpdate = v
        // review 3: the self-restart is promised only while its loop runs for this version.
        let note = connectRestartFor == v && !connectPromiseDropped
            ? "Kosmos \(v) is installed. Kosmos can restart onto it by itself while you are away, or you can press Restart now."
            : "Kosmos \(v) is installed. Restart Kosmos to start using it."
        showUpdateOffer(v, note: note, installed: true)
    }

    /// kosmos#10116: the version a connect restart is waiting to restart onto; one loop at a time.
    private var connectRestartFor: String?
    /// review 4: how this process's window was asked to open after a restart, and the put-away state to pass to the next one.
    private var startPutAway: String?
    private var relaunchPutAway: String?
    /// review 4: the #1182 marker as it stood at launch. The live value is written by any restart this process tries.
    private var cameBackAtLaunch: String?
    private var cameBackFor: String?
    /// review 6/7/8: since when (systemUptime) the loop has waited with nobody using the Mac.
    private var connectBusySince: TimeInterval?
    /// review 7: set once the ceiling passed for this loop; the bar then says plainly to restart. The loop keeps going.
    private var connectPromiseDropped = false
    /// review 6/8: waiting this long with nobody at the Mac (a keep-awake app, the other computer switched off), the bar stops promising.
    static let connectBusyCeiling: TimeInterval = 24 * 3600
    /// review 7/8: the clock: starts when the loop waits with nobody using the Mac, keeps its start while that lasts, and a
    /// person using the Mac clears it.
    static func connectBusyClock(since: TimeInterval?, now: TimeInterval, heldBusyOnly: Bool) -> TimeInterval? {
        heldBusyOnly ? (since ?? now) : nil
    }
    /// review 8: nobody has used the Mac for the wait (2 min, 5 with Kosmos in front). Whatever the loop waits on, that is
    /// what the ceiling counts: a promise of a restart "while you are away" that has not come in 24 hours away is withdrawn.
    private func connectUnused(idle: TimeInterval) -> Bool {
        idle >= (NSApp.isActive ? max(Self.connectRestartIdle, Self.relaunchWhatsNewAttended) : Self.connectRestartIdle)
    }
    /// review 7/8: the clock runs on uptime (sleep stops it; a wake resets it) while the loop waits with nobody at the Mac, and a
    /// person clears it. At the ceiling only the bar's words change: the loop keeps going.
    private func connectWaitedUnused(_ v: String, idle: TimeInterval, why: String) {
        let now = ProcessInfo.processInfo.systemUptime
        connectBusySince = Self.connectBusyClock(since: connectBusySince, now: now, heldBusyOnly: connectUnused(idle: idle))
        guard let since = connectBusySince, !connectPromiseDropped, now - since >= Self.connectBusyCeiling else { return }
        connectPromiseDropped = true
        logLine("#10116: nobody has used this computer for 24 hours of uptime and the restart still waits (\(why)); the bar now says to restart")
        if installedUpdate == v { showInstalledOffer(v) }
    }

    /// review 6: refuse only the version the restart came back from; a later one gets its own try. A marker from before the
    /// target was stored (cameFor nil) refuses as before.
    static func cameBackRefuses(came: String?, cameFor: String?, running: String?, v: String) -> Bool {
        guard let came, came == running else { return false }
        return cameFor == nil || cameFor == v
    }
    /// review 4: the last wake from sleep (systemUptime), so time asleep never counts as a person away.
    private var lastWakeUptime: TimeInterval?
    /// kosmos#10493: keeps app-run.json and app-last.json in the Kosmos home (nil when there is no home folder to keep them in).
    private var appRun: AppRunRecorder?
    private var appRunWakeObserver: NSObjectProtocol?
    private func startAppRunRecord() {
        guard appRun == nil, let home = try? resolveInstall(config: KosmosInstallConfig.load()).kosmosHome else { return }
        let r = AppRunRecorder(home: home)
        r.mainState = { [weak self] in
            guard let self else { return (false, nil) }
            let onScreen = self.window?.isVisible == true && self.window?.occlusionState.contains(.visible) == true
            return (self.isOnAnotherComputer(), onScreen ? self.webView : nil)
        }
        guard r.start() else { return }
        appRun = r
        appRunWakeObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didWakeNotification, object: nil, queue: nil) { _ in r.woke() }
    }
    private var connectWakeObserver: NSObjectProtocol?
    /// review 4: why the loop last waited, so the log says it once per reason.
    private var connectLastWhy: String?

    /// review 4: no key or mouse input is not the whole of "nobody is here". A call, a video or a presentation holds the
    /// display awake (a power assertion), and a call or a recording runs the microphone in some app.
    static func macBusyWithoutInput() -> Bool { displayHeldAwake() || microphoneInUseSomewhere() }
    static func displayHeldAwake() -> Bool {
        var out: Unmanaged<CFDictionary>?
        guard IOPMCopyAssertionsStatus(&out) == kIOReturnSuccess, let d = out?.takeRetainedValue() as? [String: Any] else { return false }
        for key in [kIOPMAssertPreventUserIdleDisplaySleep as String, "PreventUserIdleDisplaySleep", "NoDisplaySleepAssertion"] {
            if let n = d[key] as? Int, n > 0 { return true }
        }
        return false
    }
    /// review 5: input only. A headset or audio interface is one device both ways, and "running somewhere" on it is also true
    /// while sound plays OUT, so the device reading alone would hold the restart for music. macOS 14 and later ask each
    /// process whether it is taking input; 13 trusts the device reading only for an input-only device.
    static func microphoneInUseSomewhere() -> Bool {
        if #available(macOS 14.0, *) {
            var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyProcessObjectList,
                                                  mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
            var size = UInt32(0)
            guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size) == noErr, size > 0 else { return false }
            var procs = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
            guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &procs) == noErr else { return false }
            addr.mSelector = kAudioProcessPropertyIsRunningInput
            for p in procs {
                var running = UInt32(0)
                var rs = UInt32(MemoryLayout<UInt32>.size)
                if AudioObjectGetPropertyData(p, &addr, 0, nil, &rs, &running) == noErr, running != 0 { return true }
            }
            return false
        }
        var dev = AudioObjectID(0)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        var addr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultInputDevice,
                                              mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &dev) == noErr, dev != 0
        else { return false }
        var outStreams = UInt32(0)
        addr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: kAudioObjectPropertyScopeOutput,
                                          mElement: kAudioObjectPropertyElementMain)
        if AudioObjectGetPropertyDataSize(dev, &addr, 0, nil, &outStreams) == noErr, outStreams > 0 { return false }
        var running = UInt32(0)
        size = UInt32(MemoryLayout<UInt32>.size)
        addr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyDeviceIsRunningSomewhere,
                                          mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        guard AudioObjectGetPropertyData(dev, &addr, 0, nil, &size, &running) == noErr else { return false }
        return running != 0
    }

    /// review 4: the Mac's idle time, never longer than the time since it last woke.
    private func idleSinceWake() -> TimeInterval {
        let idle = Self.systemIdleSeconds()
        guard let w = lastWakeUptime else { return idle }
        return min(idle, ProcessInfo.processInfo.systemUptime - w)
    }

    /// review 4: how the window was put away, for the next process to open it the same way: "mini" (in the Dock), "hidden"
    /// (closed while Kosmos stays running), or nil (shown).
    private var connectWindowPutAwayState: String? {
        guard let w = window else { return "hidden" }
        if w.isMiniaturized { return "mini" }
        // review 5: the whole app hidden (Cmd-H); its window reads not visible too. review 6: unless the window was closed first,
        // which isVisible cannot tell under Cmd-H, so windowShouldClose records it and the window coming back clears it.
        if NSApp.isHidden { return windowClosedByPerson ? "hidden" : "apphidden" }
        return !w.isVisible ? "hidden" : nil
    }

    /// review 5: the one reason the rule waits, read again from the same signals, so a Mac stuck on one can be told apart.
    private func connectWaitWhy(idle: TimeInterval) -> String {
        if ownDialogOpen { return "a dialog of Kosmos's own is open" }
        if !downloadsInFlight.isEmpty { return "a download is running" }
        if VoiceBridge.anyListening { return "dictation is on" }
        if Self.displayHeldAwake() { return "the display is held awake by " + (Self.displayHolders() ?? "another app") }
        if Self.microphoneInUseSomewhere() { return "a microphone is in use" }
        let quiet = NSApp.isActive ? max(Self.connectRestartIdle, Self.relaunchWhatsNewAttended) : Self.connectRestartIdle
        if idle < quiet { return "the Mac was used in the last \(Int(quiet / 60)) minutes" }
        return "the page or the app on disk"
    }
    /// review 5: which apps hold the display awake (names only), for the log.
    static func displayHolders() -> String? {
        var out: Unmanaged<CFDictionary>?
        guard IOPMCopyAssertionsByProcess(&out) == kIOReturnSuccess, let d = out?.takeRetainedValue() as? [NSNumber: [[String: Any]]] else { return nil }
        let names = d.compactMap { pid, list -> String? in
            guard list.contains(where: { [kIOPMAssertPreventUserIdleDisplaySleep as String, "NoDisplaySleepAssertion"].contains(($0["AssertType"] as? String) ?? "")
                                         && (($0["AssertLevel"] as? Int) ?? 255) > 0 }) else { return nil }
            return NSRunningApplication(processIdentifier: pid_t(pid.int32Value))?.localizedName ?? "pid \(pid)"
        }
        return names.isEmpty ? nil : names.sorted().joined(separator: ", ")
    }
    /// review 4: why the restart is waiting, logged once per reason (as #9901), so an app left on an old version can be explained.
    private func noteConnectWait(_ why: String) {
        guard connectLastWhy != why else { return }
        connectLastWhy = why
        logLine("#10116: waiting to restart onto the installed update: \(why)")
    }

    private func startConnectRestart(to v: String) {
        guard computerMode == .connect, connectRestartFor != v else { return }
        /* review 3 (#1182): this process is the one a restart came back to, at the version it started from. Restarting again
           cannot help and would repeat every few minutes, so only the offer stays. Read as it stood at launch (review 4). */
        if Self.cameBackRefuses(came: cameBackAtLaunch, cameFor: cameBackFor, running: runningAppVersion(), v: v) {
            logLine("#10116: this app came back from a restart at \(cameBackAtLaunch ?? "?"); \(v) is offered, not restarted onto")
            return
        }
        connectRestartFor = v
        connectLastWhy = nil
        connectBusySince = nil
        connectPromiseDropped = false
        logLine("#10116: \(v) is installed; restarting onto it once nobody has used this computer for \(Int(Self.connectRestartIdle)) s (\(Int(max(Self.connectRestartIdle, Self.relaunchWhatsNewAttended))) s with Kosmos in front) and the page says nothing would be lost")
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.connectRestartPoll) { [weak self] in self?.stepConnectRestart(to: v) }
    }

    private func stepConnectRestart(to v: String) {
        /* Stops for good when this computer leaves connect, or when the offer for v is gone (a newer install replaced it and its
           own loop takes over, or a look took it away). A Restart the person presses does not stop this loop: the idle check,
           read again just before any restart, is what keeps the two from both restarting. */
        guard computerMode == .connect, connectRestartFor == v, installedUpdate == v else {
            if connectRestartFor == v { connectRestartFor = nil }
            return
        }
        let again = {
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.connectRestartPoll) { [weak self] in self?.stepConnectRestart(to: v) }
        }
        let idle = idleSinceWake()
        // Asked first without the page: most polls are a person at the Mac, and the page is not bothered then.
        if Self.connectRestartStep(freshFound: true, page: .safe, idleSeconds: idle, dialogOpen: ownDialogOpen, front: NSApp.isActive,
                                   downloading: !downloadsInFlight.isEmpty, listening: VoiceBridge.anyListening,
                                   busy: Self.macBusyWithoutInput()) == .wait {
            let why = connectWaitWhy(idle: idle)
            connectWaitedUnused(v, idle: idle, why: why)
            noteConnectWait(why); again(); return
        }
        guard let web = webView else { again(); return }
        var decided = false
        let decide = { [weak self] (page: PageSays) in
            guard !decided, let self else { return }
            decided = true
            guard self.connectRestartFor == v, self.installedUpdate == v, self.computerMode == .connect else {
                // review 1: let go of v, or a later install answer for the same version could never start a loop for it again
                if self.connectRestartFor == v { self.connectRestartFor = nil }
                return
            }
            let target = Self.freshAppURL(theirs: v)
            let step = Self.connectRestartStep(freshFound: target != nil, page: page, idleSeconds: self.idleSinceWake(),
                                               dialogOpen: self.ownDialogOpen, front: NSApp.isActive,
                                               downloading: !self.downloadsInFlight.isEmpty, listening: VoiceBridge.anyListening,
                                               busy: Self.macBusyWithoutInput())
            guard step == .relaunchNow, let target else {
                // review 8: a wait on the page or the app on disk counts toward the ceiling too (the other computer switched off).
                self.connectWaitedUnused(v, idle: self.idleSinceWake(), why: page == .wouldLose ? "the page says something would be lost"
                    : page == .safe && target == nil ? "no app on disk carries it yet" : "the page cannot say")
                self.noteConnectWait(target == nil ? "no app on disk carries it yet" : page == .safe ? self.connectWaitWhy(idle: self.idleSinceWake())
                    : page == .wouldLose ? "the page says something would be lost" : "the page cannot say (not a board, or holding)")
                again(); return
            }
            self.relaunchPutAway = self.connectWindowPutAwayState
            if let back = Self.connectReturnURL(web.url) {
                UserDefaults.standard.set(["url": back, "at": Date().timeIntervalSince1970,
                                           "pid": Int(ProcessInfo.processInfo.processIdentifier)], forKey: Self.connectReturnKey)
            } else { UserDefaults.standard.removeObject(forKey: Self.connectReturnKey) }
            UserDefaults.standard.synchronize()   // review 2: as carryWhatsNewKey, written before this process goes
            logLine("#10116: nobody has used this computer for \(Int(NSApp.isActive ? max(Self.connectRestartIdle, Self.relaunchWhatsNewAttended) : Self.connectRestartIdle)) s and the page says nothing would be lost; restarting onto \(v)")
            logToSystem("#10116: restarting onto an installed update while idle")
            self.connectRestartFor = nil
            self.relaunch(mine: self.runningAppVersion() ?? "unknown", theirs: v, target: target, waited: 0, asked: false, askedBefore: true)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.relaunchPageReplyLimit) { decide(.noReply) }
        web.evaluateJavaScript(Self.relaunchPageQuestion) { result, error in
            if error != nil { decide(.noReply) }
            else if let b = result as? Bool { decide(b ? .safe : .wouldLose) }
            else { decide(.cannotTell) }   // "hold", "unknown", "loading", or a page that is not a board: wait
        }
    }

    /// Relaunch approved for #4382 (Liu Kang): the installer opens the app only when the board is
    /// its own (setup.sh), so without this a connect Mac would keep running the old app. The same
    /// relaunch the stale-app check uses (#2094/#4347), aimed at the copy that now carries `v`.
    private func relaunchAfterUpdate(to v: String) {
        guard let target = Self.freshAppURL(theirs: v) else {
            logLine("#4382: updated to \(v), but no Kosmos.app on disk carries it; not relaunching")
            showUpdateOffer(nil, note: "Kosmos \(v) is installed. Quit Kosmos and open it again to start using it.", menu: false)
            return
        }
        relaunch(mine: runningAppVersion() ?? "unknown", theirs: v, target: target, waited: 0, asked: true, askedBefore: true)
    }

    /// The menu item "Update Kosmos to X" and the bar. nil hides both, unless a note is given.
    /// `installed`: the version is already installed and the button restarts into it.
    private func showUpdateOffer(_ version: String?, note: String? = nil, menu: Bool = true, installed: Bool = false) {
        offeredUpdate = (menu && !installed) ? version : nil
        if !installed { installedUpdate = nil }
        let actionable: String? = installed ? version : offeredUpdate
        let items = NSApp.mainMenu?.items.first?.submenu?.items ?? []
        if let item = items.first(where: { $0.action == #selector(AppDelegate.updateKosmosNow(_:)) }) {
            item.isHidden = actionable == nil
            item.title = actionable.map { installed ? "Restart Kosmos to Use \($0)" : "Update Kosmos to \($0)" } ?? "Update Kosmos"
        }
        let text: String? = note ?? version.map { "Kosmos \($0) is available. Updates are off on this computer, so it was not installed." }
        // Not Now holds for that version whatever the bar would say about it (an install waiting for
        // Restart, a failure); the menu item still offers it, and a new version raises the bar again.
        guard let text, version == nil || version != updateBarDismissed else {
            updateBar?.isHidden = true
            return
        }
        let bar = updateBar ?? makeUpdateBar()
        updateBarLabel?.stringValue = text
        updateBarButton?.title = installed ? "Restart" : "Update"
        updateBarButton?.isHidden = actionable == nil
        bar.isHidden = false
    }

    private func makeUpdateBar() -> NSTitlebarAccessoryViewController {
        let label = NSTextField(labelWithString: "")
        label.lineBreakMode = .byTruncatingTail
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let update = NSButton(title: "Update", target: self, action: #selector(AppDelegate.updateKosmosNow(_:)))
        update.bezelStyle = .rounded
        update.keyEquivalent = ""
        let later = NSButton(title: "Not Now", target: self, action: #selector(AppDelegate.dismissUpdateBar(_:)))
        later.bezelStyle = .rounded
        let row = NSStackView(views: [label, update, later])
        row.orientation = .horizontal
        row.spacing = 8
        row.edgeInsets = NSEdgeInsets(top: 4, left: 12, bottom: 4, right: 12)
        row.translatesAutoresizingMaskIntoConstraints = false
        let host = NSView(frame: NSRect(x: 0, y: 0, width: 600, height: 32))
        host.addSubview(row)
        NSLayoutConstraint.activate([
            row.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            row.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            row.topAnchor.constraint(equalTo: host.topAnchor),
            row.bottomAnchor.constraint(equalTo: host.bottomAnchor),
        ])
        let bar = NSTitlebarAccessoryViewController()
        bar.layoutAttribute = .bottom
        bar.view = host
        window.addTitlebarAccessoryViewController(bar)
        updateBar = bar
        updateBarLabel = label
        updateBarButton = update
        return bar
    }

    /// kosmos#8121: Kosmos > Forget Always-Allowed Computers. Every computer the person answered Always Allow for is
    /// asked about again, from the next download (this run's plain Allows go too, so the next download asks now).
    @objc func forgetAlwaysAllowedComputers(_ sender: Any?) {
        let had = alwaysAllowedHosts.count
        AppDelegate.keptWrite(nil)
        allowedDownloadHosts = []
        keptConfirmedAt = [:]   // review 3: and a check still in flight finds the name gone, so it grants nothing
        checkedVerdict = [:]
        logLine("#8121: forgot \(had) always-allowed computer(s)")
        let alert = NSAlert()
        alert.messageText = had == 0 ? "No computers were always allowed" : "Kosmos will ask again"
        alert.informativeText = had == 0
            ? "Kosmos asks before it saves a file from any Kosmos+ computer."
            : "Kosmos asks before it saves a file from any Kosmos+ computer, including the ones you had always allowed."
        alert.addButton(withTitle: "OK")
        if AppDelegate.downloadAlertPresenter == nil {
            alertsOnScreen += 1   // review 1: a waiting Allow question does not open over this one
            alert.runModal()
            alertsOnScreen -= 1
        }
    }

    /// The menu item and the bar's button: restart into an installed version, or install the offered
    /// one whatever the Updates switch says, because the person chose it.
    @objc func updateKosmosNow(_ sender: Any?) {
        guard computerMode == .connect else { return }
        guard !updateLookInFlight else { logLine("#4382: Update pressed while a look is running; it answers shortly"); return }
        if let v = installedUpdate {
            updateBarDismissed = nil
            relaunchAfterUpdate(to: v)
            return
        }
        guard offeredUpdate != nil else { return }
        updateBarDismissed = nil   // asked for it: what follows is shown, even after a Not Now
        lookForUpdate(install: true)
    }

    @objc func dismissUpdateBar(_ sender: Any?) {
        updateBarDismissed = installedUpdate ?? offeredUpdate
        updateBar?.isHidden = true
    }

    /* kosmos#6589 (S-7c): another of the person's computers must present a certificate whose key is the one it
       vouches for with the key its pairing carries (kosmos-relay tlspin.rs). The service can get a certificate for any
       computer's name with a key of its own, which a browser would accept; this is what refuses it, before the
       window's page (and the ticket in its address) reaches whatever answered. The pin is judged first, and an allow hands the
       decision back to WebKit's own checking, so it adds to what a browser would check, never replaces it. Only computers' addresses;
       the Kosmos+ site itself is not a computer. ⚠️ WebKit asks for each NEW connection; whether a resumed TLS
       session or a coalesced one skips it is measured on the real app, not assumed (the card says how). */
    @objc(webView:didReceiveAuthenticationChallenge:completionHandler:)   // review 1: a near-miss signature would never be called
    func webView(_ webView: WKWebView, didReceive challenge: URLAuthenticationChallenge,
                 completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let space = challenge.protectionSpace
        // Review 4: one trailing dot is the same name (a.kosmosplus.com. is a.kosmosplus.com), so it is judged too.
        let named = space.host.lowercased()
        let host = named.hasSuffix(".") ? String(named.dropLast()) : named
        guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = space.serverTrust,
              space.port == 443 || space.port == 0,
              let target = URL(string: "https://" + host), isKosmosPlusURL(target), !isKosmosPlusSiteURL(target)
        else { completionHandler(.performDefaultHandling, nil); return }
        // Review 10: no trust evaluation of our own first. The leaf's key reads without one (the self-test reads it from
        // a trust never evaluated), and waiting on one (revocation lookups) could stall a page with no bound. WebKit
        // calls this on the main thread; an allow hands the decision back to WebKit's own checking (review 9), so an
        // untrusted certificate still fails there with WebKit's own error, and a pinned mismatch is refused here.
        judgePin(host: host, trust: trust, completionHandler: completionHandler)
    }

    /// kosmos#6589: the pin half of the challenge, on the main thread.
    private func judgePin(host: String, trust: SecTrust,
                          completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let leaf = tlsLeafKeyHash(trust)
        // The last answer decides the wording: a key that does not match, or a check that could not run (required).
        let finish: (TlsPinDecision, String?) -> Void = { [weak self] d, state in
            DispatchQueue.main.async {
                switch d {
                case .allow: completionHandler(.performDefaultHandling, nil)   // review 9: WebKit's own checking still runs
                case .ordinary: completionHandler(.performDefaultHandling, nil)
                case .refuse, .askFresh:
                    self?.tlsPinRefused(host, mismatch: state == "pinned")
                    completionHandler(.cancelAuthenticationChallenge, nil)
                }
            }
        }
        askTlsPin(host: host, fresh: false) { [weak self] state, keys in
            let first = tlsPinDecision(state: state, keys: keys, leaf: leaf, fresh: false)
            guard first == .askFresh, let self else { finish(first, state); return }
            /* kosmos#7193: a check that could not run is asked again after a short wait, not at once. The relay retires
               each computer's tunnel on an hourly schedule and the next one is up about two seconds later; requests
               caught in that gap failed here and raised the alert (12:49:38Z, Josh's seven). A key that does not match
               is asked again at once, as before (a renewal is already there to be read). */
            let wait: Double = state == "pinned" ? 0 : 3
            DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
                self.askTlsPin(host: host, fresh: true) { state2, keys2 in
                    finish(tlsPinDecision(state: state2, keys: keys2, leaf: leaf, fresh: true), state2)
                }
            }
        }
    }

    /// kosmos#6589: ask this computer's own board which key `host` vouches for. NO board at all (a connect-only Mac):
    /// (nil, []), ordinary checking: no board, no ticket. A board that is there but does not answer properly (a 403, a
    /// restart, a timeout, a body that does not read): "required" (review 1: the ticket may already be in flight).
    private func askTlsPin(host: String, fresh: Bool, done: @escaping (String?, [String]) -> Void) {
        // Review 1: resolvedPort and the token are main-thread state; the retry arrives on URLSession's queue.
        guard Thread.isMainThread else { DispatchQueue.main.async { self.askTlsPin(host: host, fresh: fresh, done: done) }; return }
        var parts = URLComponents()
        parts.scheme = "http"; parts.host = "127.0.0.1"; parts.port = resolvedPort; parts.path = "/api/remote/tls-pin"
        parts.queryItems = [URLQueryItem(name: "address", value: host)] + (fresh ? [URLQueryItem(name: "fresh", value: "1")] : [])
        guard resolvedPort != nil, let url = parts.url else { done(nil, []); return }
        var req = URLRequest(url: url)
        if let tok = boardTokenValue() { req.setValue(tok, forHTTPHeaderField: "x-kosmos-board-token") }
        req.timeoutInterval = 25   // the board's own call is bounded at 20 s
        req.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: req) { data, response, _ in
            let code = (response as? HTTPURLResponse)?.statusCode
            guard code == 200, let data,
                  let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  let state = obj["state"] as? String
            else {
                logToSystem("tls-pin: the board did not answer (status \(code.map(String.init) ?? "none")); treated as required")
                logLine("tls-pin: the board did not answer for \(host) (status \(code.map(String.init) ?? "none")); treated as required")
                done("required", []); return
            }
            done(state, (obj["spki"] as? [String]) ?? [])
        }.resume()
    }

    /// kosmos#6589: say so, once a minute per computer at most (a page may open several connections at once).
    private func tlsPinRefused(_ host: String, mismatch: Bool) {
        // kosmos#6589 follow-up: logLine alone writes only the test harness's file, which a person's Mac does not have, so a
        // refusal left no record there. The unified-log line is fixed words (no computer name: #5481's rule); the harness
        // line below keeps the host for tests.
        logToSystem(mismatch ? "tls-pin: refused a computer: its certificate's key is not the one it vouches for"
                             : "tls-pin: refused a computer: its certificate could not be checked")
        logLine(mismatch ? "tls-pin: refused \(host): its certificate's key is not the one it vouches for"
                         : "tls-pin: refused \(host): its certificate could not be checked (see the 'did not answer' line before it)")
        /* kosmos#7193: never a second alert while one is on screen. A sheet begun while another is up waits behind it
           (macOS queues sheets), so a page that kept retrying for minutes left one alert per minute stacked up, each
           appearing as the last was dismissed: Josh pressed OK seven times on 0.7.63. The minute below then counts from
           when the person dismissed it (the completion), so the next alert waits a minute after they last answered. */
        /* Review 1: the WINDOW decides, not only the mark. On macOS 26 a sheet begun over another can be dropped without
           its completion (#2807), which would leave the mark set for good; so the mark holds an alert back only while a
           sheet is really attached (or a runModal one is up, which clears its own mark). Held back is said, not silent. */
        /* Review 4: while this alert's mark is set, any sheet holds it back, not only this alert's: matching only our
           own would let this alert queue again behind another sheet, which is the stacking this prevents. Said once per alert. */
        if tlsPinAlertShowing, window == nil || window?.attachedSheet != nil {
            if !tlsPinHeldSaid { tlsPinHeldSaid = true; logToSystem("tls-pin: an alert or another sheet is already on screen, so this refusal is not shown") }
            return
        }
        tlsPinAlertShowing = false
        tlsPinHeldSaid = false   // review 5: a mark cleared here (a dropped sheet) clears its held-back note too
        let now = ProcessInfo.processInfo.systemUptime
        if now - tlsPinDismissedAt < 60 { return }   // review 1: a minute after the person last answered, whichever computer
        if let at = tlsPinToldAt[host], now - at < 60 { return }
        tlsPinToldAt[host] = now
        tlsPinAlertShowing = true
        let alert = NSAlert()
        alert.messageText = "Kosmos did not open \(host)"
        alert.informativeText = mismatch
            ? "That computer did not present the certificate it vouches for, so Kosmos stopped before sending it anything. If you just set that computer up again, pair it with this one again. If this keeps happening, contact Kosmos support."
            : "Kosmos could not check that computer's certificate just now, so it stopped before sending it anything. Try again in a moment. If this keeps happening, check that both computers are on and connected to the internet."
        alert.alertStyle = .warning
        alert.addButton(withTitle: "OK")
        let dismissed: () -> Void = { [weak self] in
            self?.tlsPinAlertShowing = false
            self?.tlsPinHeldSaid = false
            self?.tlsPinToldAt[host] = ProcessInfo.processInfo.systemUptime
            self?.tlsPinDismissedAt = ProcessInfo.processInfo.systemUptime
        }
        if let window { alert.beginSheetModal(for: window) { _ in dismissed() } } else { alert.runModal(); dismissed() }
    }
    /// #4356: a connect computer's main-frame navigations follow connectLinkDecision. #5167: on every
    /// computer, a download the page asks for is decided first.
    /* 📌 PINNED, as createWebViewWith is: an optional delegate method with a slightly wrong Swift
       signature compiles and is never called, which would switch the connect policy off silently.
       The selector is WebKit's own (WKNavigationDelegate.h). */
    @objc(webView:decidePolicyForNavigationAction:decisionHandler:)
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        /* kosmos#9673 (Josh, 12-01): WebKit's Backspace (the Mac keyboard's Delete key) outside a text field goes BACK in a
           WKWebView (Shift-Backspace goes forward), and showing another computer through Kosmos+ is a navigation, so Back
           left that computer for this one's board.
           This app never goes back or forward through its history (no Back control calls goBack; the page never calls
           history.back), so every back/forward navigation of the window's page is a stray key: refused. Leaving another
           computer is View > Back to This Computer. A text field still deletes: that never navigates. */
        if navigationAction.navigationType == .backForward, navigationAction.targetFrame?.isMainFrame ?? true, !AppDelegate.allowBackForwardForSelftest {
            logLine("#9673: refused a back/forward navigation (a stray key) to \(navigationAction.request.url.map(urlForLog) ?? "no URL")")   // #6358: never the token
            decisionHandler(.cancel)
            return
        }
        // kosmos#10049: "Open Link" on a link with no new window arrives here, not as a new window. It is this
        // navigation; the menu pick must not stay on for a new window the page asks for next (review 4, measured).
        // A page's own click() (no button) does not end it: that would let the page cancel the person's pick.
        if navigationAction.navigationType == .linkActivated, navigationAction.buttonNumber != 0, navigationAction.targetFrame != nil {
            (webView as? KosmosWKWebView)?.personPickedOpenLinkUntil = .distantPast
        }
        /* #5167: a download the page asked for (`<a download>`: #4930's attachments, #5165's Files lists
           over Kosmos+) is SAVED when the page is a board and the file is from its origin, after the person
           allows it for a Kosmos+ computer (mayDownload). */
        if navigationAction.shouldPerformDownload, let url = navigationAction.request.url,
           isBoardPage(committedPageURL, board: badgeOrigin), isSameOriginDownload(url, page: committedPageURL) {
            /* kosmos#7952: started by this app, not by `.download`. WebKit sends the download `.download` makes with no
               Sec-Fetch-Site (measured on WebKit 21624, http and https), and the Kosmos+ tunnel presents the board's token
               only for same-origin or none (kosmos-relay board_token_allowed, fail closed), so every download from another
               computer reached its board with no token and was refused 403. sameOriginDownloadRequest marks it
               same-origin, which the check above has just established; WebKit keeps that header, the Referer and the
               cookie on startDownload (measured). No name here: the name saved comes from the answer, which a page can
               make differ from its link. */
            // Marked only when the page's own main frame asked, at the page's own origin (downloadAskedByPage): never for
            // a frame inside it (another site's, or a sandboxed preview), whose download keeps WebKit's own unmarked one.
            // Review 3: the frame's origin is read only for a main frame, so a frame inside the page is judged on that alone.
            let source = navigationAction.sourceFrame
            // Review 4: only a Kosmos+ computer's page needs it (the tunnel is what wants the header); this computer's own
            // board keeps WebKit's own download, as before #7952.
            let overKosmosPlus = (committedPageURL.map(isKosmosPlusURL) ?? false) || AppDelegate.markBoardDownloadsForSelftest
            let byPage = overKosmosPlus && source.isMainFrame
                && downloadAskedByPage(frameIsMain: true, frameProtocol: source.securityOrigin.protocol,
                                       frameHost: source.securityOrigin.host, framePort: source.securityOrigin.port,
                                       page: committedPageURL)
            // kosmos#8120: the page's key for this click, if it put one on, and only for the page's own main frame (a frame
            // inside it, or a link in a message it shows, does not end or answer the page's click).
            let keyed = navigationAction.sourceFrame.isMainFrame ? navigationAction.request.url : nil
            let clickCommits = pageCommits   // the page that asked; an answer after it has gone is not sent
            // `asking` only when the Allow question is really up (round 5): an allowed computer answers at once.
            let asking: () -> Void = { [weak self, weak webView] in self?.tellPageKey(webView, url: keyed, "asking", commits: clickCommits) }
            guard byPage else {
                mayDownload(file: nil, willAsk: asking) { [weak self, weak webView] yes in
                    if !yes { self?.tellPageKey(webView, url: keyed, "failed", commits: clickCommits) }
                    decisionHandler(yes ? .download : .cancel)
                }
                return
            }
            let asked = navigationAction.request
            mayDownload(file: nil, willAsk: asking) { [weak self, weak webView] yes in
                decisionHandler(.cancel)
                if !yes { self?.tellPageKey(webView, url: keyed, "failed", commits: clickCommits) }
                guard yes, let self, let webView else { return }
                let request = sameOriginDownloadRequest(asked)
                // Review 2: the page as it was when the answer came; a commit before the start voids it, as one during
                // the question does (mayDownload), so a marked request never goes out for a page no longer showing.
                let commits = self.pageCommits, page = self.committedPageURL
                AppDelegate.beforeAllowedStartForSelftest?(request)
                // On the next turn: WebKit starts no download from inside its own policy callback (measured).
                DispatchQueue.main.async {
                    guard self.pageCommits == commits, self.committedPageURL == page else {
                        logLine("#7952: the page changed before an allowed download started, so it was not started")
                        self.tellDownloadFailed("The page changed before the download began, so the file was not saved. Try again.")
                        return   // no word to the page: it is not the page that asked any more
                    }
                    webView.startDownload(using: request) { self.downloadsStartedHere.add($0); $0.delegate = self; self.noteDownload($0, fresh: true, mainFrame: true) }   // only ever the page's main frame (byPage)
                }
            }
            return
        }
        // A download this app will not save is refused, not loaded in the window instead (from a board page's own
        // frame only a blob: or data: download gets here: WebKit makes a cross-origin `download` link a plain link).
        if navigationAction.shouldPerformDownload {
            logLine("#5167: refused a download that is not from this board")
            tellPageKey(webView, url: navigationAction.sourceFrame.isMainFrame ? navigationAction.request.url : nil, "failed")
            let boardPage = isBoardPage(committedPageURL, board: badgeOrigin)
            if navigationAction.targetFrame?.isMainFrame != false {
                tellDownloadFailed(boardPage
                    ? "That file is not from this board, so it was not saved."
                    : "This page is not a board Kosmos saves files from, so the file was not saved.", refusal: true)
            }
            decisionHandler(.cancel)
            return
        }
        // kosmos#10049: a frame inside the page is not taken to another port on this computer (the rules on the window
        // refuse it too; this says so in the log, and holds if the rules could not be compiled).
        if !AppDelegate.localLoadsAllowedForSelftest, !AppDelegate.frameCheckOffForSelftest, let frame = navigationAction.targetFrame, !frame.isMainFrame,
           isOtherLocalLoad(navigationAction.request.url, board: badgeOrigin) {
            logLine("#10049: refused a frame's load to another port on this computer")
            decisionHandler(.cancel)
            return
        }
        // #5169: run and both computers get the SAME main-frame policy as connect, so a foreign link or a
        // redirect cannot replace the board in the window. badgeOrigin keeps this computer's own local board
        // in-app (a connect board is a kosmosplus.com host, already kept in-app by connectLinkDecision).
        guard computerMode == .connect || computerMode == .run || computerMode == .both,
              let url = navigationAction.request.url,
              let frame = navigationAction.targetFrame, frame.isMainFrame
        else { decisionHandler(.allow); return }
        // kosmos#6585: on another computer's page, a navigation to THIS computer's own address goes home (its own
        // board) instead of opening a sign-in there. Same checks as View > Back to This Computer, which it calls: during a
        // board start or an update it beeps or says so, and the page's switching screen comes down on its own.
        if isOnAnotherComputer(), switchGoesHome(url, onAnotherComputer: true, ownPlusHost: ownKosmosPlusHost()) {
            logLine("#6585: a navigation to this computer's own address goes back to its board")
            decisionHandler(.cancel)
            backToThisComputer(nil)
            return
        }
        // #5169: fromKosmosPlusPage keys on the Kosmos+ SITE only (isKosmosPlusSiteURL), NOT a computer's
        // board address, so a board page stays blocked while the sign-in page's scripted checkout hand-off works.
        let otherLocal = !AppDelegate.localLoadsAllowedForSelftest && isOtherLocalLoad(url, board: badgeOrigin)
        let clicked = isPersonsClick(linkActivated: navigationAction.navigationType == .linkActivated, buttonNumber: navigationAction.buttonNumber, otherLocal: otherLocal)
        // The Kosmos+ site's scripted hand-off (checkout) is to a site out on the web, never to this computer.
        switch connectLinkDecision(for: url, clicked: clicked, board: badgeOrigin, fromKosmosPlusPage: isKosmosPlusSiteURL(committedPageURL) && !otherLocal) {
        case .inApp:
            decisionHandler(.allow)
        case .browser:
            logLine("#4356: opening in the browser: \(url.absoluteString)")
            if let opened = AppDelegate.browserOpenForSelftest { opened(url) } else { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        case .block:
            logLine("#4356: refused a navigation: \(url.absoluteString)")
            decisionHandler(.cancel)
        }
    }

    /* #5167: what each response does, in the order below: an attachment from the board's origin, on a board
       page, is saved (for a Kosmos+ computer, after the person allows it); any other attachment is refused and logged
       (a foreign file the window cannot show likewise); a board file the window cannot show is saved; anything
       else is shown if WebKit can show its type and cancelled if not.
       📌 PINNED selector, as above: a near-miss Swift signature compiles and is never called. */
    @objc(webView:decidePolicyForNavigationResponse:decisionHandler:)
    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        // A frame inside the page cannot save a file just by loading; only the page's own navigations can.
        guard navigationResponse.isForMainFrame else {
            decisionHandler(navigationResponse.canShowMIMEType ? .allow : .cancel)
            return
        }
        // A 204 or 205 has nothing to show or save; WebKit leaves the page as it is.
        if let http = navigationResponse.response as? HTTPURLResponse, http.statusCode == 204 || http.statusCode == 205 {
            decisionHandler(.allow)
            return
        }
        if let http = navigationResponse.response as? HTTPURLResponse, let url = http.url,
           let disposition = http.value(forHTTPHeaderField: "Content-Disposition"),
           String(disposition[..<(disposition.firstIndex(of: ";") ?? disposition.endIndex)])
               .trimmingCharacters(in: .whitespaces).lowercased() == "attachment" {
            if isBoardPage(committedPageURL, board: badgeOrigin), isSameOriginDownload(url, page: committedPageURL) {
                let clickCommits = pageCommits
                mayDownload(file: navigationResponse.response.suggestedFilename,
                            willAsk: { [weak self, weak webView] in self?.tellPageKey(webView, url: url, "asking", commits: clickCommits) }) { [weak self, weak webView] yes in
                    if !yes { self?.tellPageKey(webView, url: url, "failed", commits: clickCommits) }
                    decisionHandler(yes ? .download : .cancel)
                }
            } else {
                logLine("#5167: refused an attachment that is not from this board")
                tellPageKey(webView, url: url, "failed")
                if committedPageURL != nil { tellDownloadFailed(isBoardPage(committedPageURL, board: badgeOrigin)
                    ? "The file came from somewhere Kosmos does not save from, so it was not saved."
                    : "This page is not a board Kosmos saves files from, so the file was not saved.", refusal: true) }
                decisionHandler(.cancel)
            }
            return
        }
        if !navigationResponse.canShowMIMEType, let url = navigationResponse.response.url,
           isBoardPage(committedPageURL, board: badgeOrigin), isSameOriginDownload(url, page: committedPageURL) {
            let clickCommits = pageCommits
            mayDownload(file: navigationResponse.response.suggestedFilename,   // a board file the window cannot show (a .zip) is saved, as Safari does
                        willAsk: { [weak self, weak webView] in self?.tellPageKey(webView, url: url, "asking", commits: clickCommits) }) { [weak self, weak webView] yes in
                if !yes { self?.tellPageKey(webView, url: url, "failed", commits: clickCommits) }
                decisionHandler(yes ? .download : .cancel)
            }
            return
        }
        if !navigationResponse.canShowMIMEType {
            logLine("#5167: a response this window cannot show, not from this board, was not loaded")
            // No page yet (start-up, a crash, a switch to connect): the app's own load, not a file the person asked for.
            if committedPageURL != nil { tellDownloadFailed(isBoardPage(committedPageURL, board: badgeOrigin)
                ? "That file came from somewhere Kosmos does not save from, so it was not opened or saved."
                : "This page is not a board Kosmos saves files from, so the file was not opened or saved.", refusal: true) }
        }
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .cancel)
    }

    /// #5167: only --kosmos-app-download-selftest sets this, so a measured run never writes to the real Downloads.
    static var downloadsDirOverride: URL?

    /// #5167: the page on screen, as of its last main-frame commit. fileprivate for the download selftest.
    fileprivate var committedPageURL: URL?

    /// #5167: both ways a navigation becomes a download hand it to this delegate, which picks where it goes.
    @objc(webView:navigationAction:didBecomeDownload:)
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
        noteDownload(download, fresh: true, mainFrame: navigationAction.sourceFrame.isMainFrame)
    }

    @objc(webView:navigationResponse:didBecomeDownload:)
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
        noteDownload(download, fresh: true, mainFrame: navigationResponse.isForMainFrame)
    }

    /// #5167: how a failed download the board started is said (one modal alert). Swapped out by
    /// --kosmos-app-download-selftest, which has no one to press OK. A policy refusal is said too, through the guard in tellDownloadFailed.
    static var downloadAlertPresenter: ((String) -> Void)?

    /// #5167: downloads whose failure this app has already said, so the failure that follows is not said twice.
    // Weak keys: an entry goes with its download, so a later one at the same address never inherits it.
    private let downloadsTold = NSHashTable<WKDownload>.weakObjects()
    /// kosmos#7952: downloads this app started itself (startDownload, for a board download marked same-origin). WebKit
    /// does not pass such a download the page's `download` name, so its suggested name comes from the answer alone.
    private let downloadsStartedHere = NSHashTable<WKDownload>.weakObjects()

    /// #5167: whoever holds a Kosmos+ name runs that name's tunnel, so a Kosmos+ computer's page is only as
    /// trusted as its holder. The first time one asks to save a file, the person is asked, as Safari asks per
    /// site. Either answer holds for this run of the app only: nothing is kept that a later holder of the
    /// same name could inherit, and a page cannot ask again and again. This computer's own board, which this
    /// app loaded, is never asked about.
    static var downloadPermissionPresenter: ((String, @escaping (Bool) -> Void) -> Void)?
    /// Only --kosmos-app-download-selftest sets this: a loopback host to treat as a Kosmos+ computer, so the
    /// question can be driven through a real click.
    static var askAboutHostForSelftest: String?
    /// Only --kosmos-app-download-selftest sets this: it stands in for the Allow question's runModal (true is
    /// Allow), so the real question's own branch runs through a real click with no modal on the build box.
    static var allowAnswerForSelftest: (() -> Bool)?
    /// Only --kosmos-app-download-selftest sets this (kosmos#7952): runs after an allowed download's page is noted and
    /// before its start on the next turn, so the selftest can commit the page in between.
    static var beforeAllowedStartForSelftest: ((URLRequest) -> Void)?
    /// Only --kosmos-app-download-selftest sets this (kosmos#7952): its loopback page is treated as a Kosmos+ computer's
    /// for the same-origin mark, since no Kosmos+ computer can be served there.
    static var markBoardDownloadsForSelftest = false
    /// Only --kosmos-app-backspace-selftest sets this (kosmos#9673), for its CONTROL arm: with it on, the #9673 refusal is
    /// skipped, so the run shows a stray Backspace WOULD leave the page. Without that, `backspace:stayed` could also mean
    /// the key never reached WebKit's go-back at all.
    static var allowBackForwardForSelftest = false
    /* kosmos#8121 (Josh, 11-06: "always allow downloads from Kosmos or something"): the computers the person answered
       Always Allow for, kept across quits in the app's own preferences. Only an Allow is ever kept; a Don't Allow still
       lasts until the app quits, so nobody is stuck on a misclick. Kosmos > Forget Always-Allowed Computers clears it. */
    /* A new key (#8133 review): names kept under the old one by a #8130 build were never checked against an account,
       so they grant nothing and are wiped on the first read. */
    static let alwaysAllowedComputersKey = "kosmos.downloads.alwaysAllowedOnAccount"
    static let retiredAlwaysAllowedKey = "kosmos.downloads.alwaysAllowedComputers"
    /* Only --kosmos-app-download-selftest sets this: the kept list lives in memory for the run instead of the app's
       preferences (review 2: a named UserDefaults suite always leaves a file in ~/Library/Preferences, since the system
       writes it back after any delete), so the selftest never touches the disk or the person's preferences. */
    static var keptStoreForSelftest: [String: Any]?
    static func keptRead() -> Any? {
        if let mem = keptStoreForSelftest { return mem[alwaysAllowedComputersKey] }
        if UserDefaults.standard.object(forKey: retiredAlwaysAllowedKey) != nil { UserDefaults.standard.removeObject(forKey: retiredAlwaysAllowedKey) }
        return UserDefaults.standard.object(forKey: alwaysAllowedComputersKey)
    }
    static func keptWrite(_ v: [String]?) {
        if keptStoreForSelftest != nil { keptStoreForSelftest![alwaysAllowedComputersKey] = v; return }
        if let v { UserDefaults.standard.set(v, forKey: alwaysAllowedComputersKey) }
        else { UserDefaults.standard.removeObject(forKey: alwaysAllowedComputersKey) }
    }
    /// Only --kosmos-app-download-selftest sets this: an Allow from downloadPermissionPresenter counts as Always Allow.
    static var alwaysAnswerForSelftest = false
    fileprivate var alwaysAllowedHosts: Set<String> {
        keptDownloadHosts(AppDelegate.keptRead(),
                          also: AppDelegate.askAboutHostForSelftest)
    }
    fileprivate func keepAlwaysAllowed(_ host: String) {
        let now = alwaysAllowedHosts.union([host]).sorted()
        AppDelegate.keptWrite(now)
    }
    fileprivate func forgetKept(_ host: String) {
        let now = alwaysAllowedHosts.subtracting([host]).sorted()
        AppDelegate.keptWrite(now.isEmpty ? nil : now)
        keptConfirmedAt[host] = nil
    }
    /// Only --kosmos-app-download-selftest sets this: it stands in for the board's account list (no account is signed
    /// in on the build box). It may answer at once or hold `done` and answer later, as the real list does.
    static var accountListForSelftest: ((String, @escaping (AccountVerdict) -> Void) -> Void)?
    /* kosmos#8121 review 3: when a kept computer was last confirmed on the account (keptClock). A confirmation lasts
       an hour, then the list is read again before the next download: the app runs for days, and a name can pass to
       another account a day after it is retired, so a kept name is never trusted for the run on one reading. */
    fileprivate var keptConfirmedAt: [String: TimeInterval] = [:]
    /// Review 4: the kept check's own verdict, handed to the question that follows it so the list is not read twice.
    fileprivate var checkedVerdict: [String: (AccountVerdict, TimeInterval)] = [:]
    static var keptConfirmLasts: TimeInterval = 3600
    /* Review 5: the wall clock, not systemUptime, which stops while the Mac sleeps: a weekend asleep is more than the
       relay's 24 hours. A reading in the future (the clock was set back) counts as expired. The selftest swaps it. */
    static var keptClock: () -> TimeInterval = { Date().timeIntervalSince1970 }
    fileprivate func keptStillConfirmed(_ host: String) -> Bool {
        guard let at = keptConfirmedAt[host] else { return false }
        let age = AppDelegate.keptClock() - at
        return age >= 0 && age < AppDelegate.keptConfirmLasts
    }
    /// kosmos#8121: kept computers this run found not confirmed (not on the account, or the list unread): asked as any
    /// computer is, for the rest of the run, so a slow list is waited for once, not before every download.
    fileprivate var keptUnconfirmed: Set<String> = []
    private var accountChecks: [String: [(file: String?, willAsk: (() -> Void)?, then: (Bool) -> Void, commits: Int)]] = [:]   // review 7: each with its own page
    /// kosmos#8121: ask this computer's own board whether `host` is on its Kosmos+ account. Answers on the main thread.
    /// No board, no answer in 15 s, or an answer that does not read: .unknown (the person is asked; never a pass).
    private func askAccount(_ host: String, within: TimeInterval = 15, _ done: @escaping (AccountVerdict) -> Void) {
        if let stand = AppDelegate.accountListForSelftest { stand(host, done); return }
        var parts = URLComponents()
        parts.scheme = "http"; parts.host = "127.0.0.1"; parts.port = resolvedPort; parts.path = "/api/remote/computers"
        guard resolvedPort != nil, let url = parts.url else { done(.unknown); return }
        var req = URLRequest(url: url)
        if let tok = boardTokenValue() { req.setValue(tok, forHTTPHeaderField: "x-kosmos-board-token") }
        req.timeoutInterval = within   // the person waits on this; past it they are simply asked
        req.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: req) { data, response, _ in
            let ok = (response as? HTTPURLResponse)?.statusCode == 200
            let obj = ok ? data.flatMap { try? JSONSerialization.jsonObject(with: $0) } : nil
            let v = accountVerdict(obj, host: host)
            DispatchQueue.main.async { done(v) }
        }.resume()
    }
    fileprivate var allowedDownloadHosts: Set<String> = []
    private var refusedDownloadHosts: Set<String> = []
    fileprivate func resetDownloadAsks() { refusedDownloadHosts = []; keptUnconfirmed = []; keptConfirmedAt = [:]; checkedVerdict = [:] }   // the selftest, between its arms (and a quit)
    fileprivate var downloadAsks: [String: [(Bool) -> Void]] = [:]   // fileprivate: the selftest sees a question pending
    fileprivate var pageCommits = 0   // main-frame commits; the Allow answer counts only for the page that asked

    /// `willAsk` (kosmos#8120) runs only when this decision waits on the Allow question (a new one, or one already up).
    fileprivate func mayDownload(file: String? = nil, willAsk: (() -> Void)? = nil, _ then: @escaping (Bool) -> Void) {
        guard let page = committedPageURL, let host = page.host?.lowercased(),
              isKosmosPlusURL(page) || host == AppDelegate.askAboutHostForSelftest
        else { then(true); return }
        if allowedDownloadHosts.contains(host) { then(true); return }
        /* kosmos#8121: a computer the person answered Always Allow for is not asked again, this run or after a quit, while
           this computer's board lists it on this Kosmos+ account. Its name can pass to another account, so it is checked
           first: not on the account forgets it; a list that cannot be read keeps it; either way the person is asked. */
        if alwaysAllowedHosts.contains(host), !keptUnconfirmed.contains(host) {
            if keptStillConfirmed(host) { then(true); return }
            if accountChecks[host] != nil { accountChecks[host]!.append((file, willAsk, then, pageCommits)); return }   // one check at a time
            accountChecks[host] = [(file, willAsk, then, pageCommits)]
            askAccount(host) { verdict in
                let readAt = AppDelegate.keptClock()
                let waiting = self.accountChecks.removeValue(forKey: host) ?? []
                // Review 3: Forget pressed while the list was read wins: the name is gone, so it is asked as any computer.
                let stillKept = self.alwaysAllowedHosts.contains(host)
                if verdict == .notOnAccount && stillKept {
                    self.forgetKept(host)
                    logToSystem("#8121: an always-allowed computer is not on this Kosmos+ account any more, so it was forgotten and is asked about")
                } else if verdict == .unknown && stillKept {
                    logToSystem("#8121: this computer's Kosmos+ account list could not be read, so an always-allowed computer is asked about")
                }
                /* As for the question: an answer for a page no longer there saves nothing (the next page decides afresh).
                   Review 7: judged per download, by the page it was clicked on: one joined from the new page goes on. */
                let onHost = self.committedPageURL?.host?.lowercased() == host
                let gone = waiting.filter { !onHost || $0.commits != self.pageCommits }
                let live = waiting.filter { onHost && $0.commits == self.pageCommits }
                if !gone.isEmpty {
                    logLine("#8121: the page changed while \(host) was checked, so \(gone.count) of its downloads were not saved")
                    for w in gone { w.then(false) }
                    self.tellDownloadFailed("The page changed while Kosmos checked this computer, so the file was not saved. Try again.")
                }
                if live.isEmpty { return }
                if verdict == .onAccount && stillKept {
                    logLine("#8121: \(host) is on this Kosmos+ account, so its Always Allow holds")
                    self.keptConfirmedAt[host] = readAt
                    for w in live { w.then(true) }
                    return
                }
                logLine("#8121: \(host) was always allowed but is \(stillKept ? (verdict == .notOnAccount ? "not on this account" : "unconfirmed") : "forgotten meanwhile"), so it is asked about")
                if stillKept || verdict != .onAccount { self.keptUnconfirmed.insert(host) }
                self.checkedVerdict[host] = (verdict, readAt)
                for w in live { self.mayDownload(file: w.file, willAsk: w.willAsk, w.then) }
            }
            return
        }
        if refusedDownloadHosts.contains(host) {
            logLine("#5167: downloads from \(host) were not allowed this time (the person said so; View > Reload asks again)")
            tellDownloadFailed("Downloads from \(host) are off until you choose View > Reload, which asks again.", refusal: true)
            then(false); return
        }
        if downloadAsks[host] != nil { willAsk?(); downloadAsks[host]!.append(then); return }   // one question at a time
        willAsk?()
        downloadAsks[host] = [then]
        var offerReadAt: TimeInterval = 0   // review 5: when the list that offered Always Allow was read
        let answerKept: (Bool, Bool, Bool) -> Void = { yes, always, personSaid in   // strong: every waiting decision handler must be answered
            /* kosmos#8121 review 4: an Always Allow is confirmed for the hour from the reading that offered it (review 5),
               never allowed for the run, so the hour's re-read still runs while the app stays open for days. */
            if yes && always { self.keepAlwaysAllowed(host); self.keptConfirmedAt[host] = offerReadAt; self.keptUnconfirmed.remove(host) }
            else if yes { self.allowedDownloadHosts.insert(host) }
            else {
                self.refusedDownloadHosts.insert(host)
                /* Review 4: the person's latest answer wins: a Don't Allow forgets a kept computer, so Reload or a quit
                   asks. Review 5: only one the person pressed; an Allow voided by a page change forgets nothing. */
                if personSaid && self.alwaysAllowedHosts.contains(host) { self.forgetKept(host) }
            }
            self.checkedVerdict[host] = nil   // review 6: answered, so no later question reuses this reading
            logLine("#5167: downloads from \(host) \(yes ? (always ? "always allowed" : "allowed") : "not allowed")")
            for waiting in self.downloadAsks.removeValue(forKey: host) ?? [] { waiting(yes) }
        }
        let answer: (Bool) -> Void = { yes in answerKept(yes, false, false) }   // the void path only: nobody's answer
        let commitsBefore = pageCommits
        /* kosmos#8121 review 3: Always Allow is offered only for a computer the board lists on this account right now, so
           the button is never one that cannot hold (no board, signed out, a list that does not read, a name elsewhere). */
        func decideOffer(_ go: @escaping (Bool) -> Void) {
            guard host != kosmosPlusSignIn.host! else { go(false); return }
            /* Review 4: the kept check just read the list, so its answer is used; otherwise a bounded read. Review 7: 2 s.
               The page is already told "asking" (#8120), so the question must appear promptly; a list slowed by an
               offline computer's 4 s reach probe (engine/account-computers.js) only means no Always Allow this time
               (logged), and Allow still works. */
            let said: (AccountVerdict, TimeInterval) -> Void = { v, at in
                if v != .onAccount { logLine("#8121: Always Allow not offered for \(host): the account list said \(v)") }
                offerReadAt = at; go(v == .onAccount)
            }
            // Review 6: reused only fresh (a few seconds): one left behind by a question that never asked is not "right now".
            if let (v, at) = checkedVerdict.removeValue(forKey: host), AppDelegate.keptClock() - at >= 0, AppDelegate.keptClock() - at < 5 { said(v, at); return }
            askAccount(host, within: 2) { v in said(v, AppDelegate.keptClock()) }
        }
        if let ask = AppDelegate.downloadPermissionPresenter {
            decideOffer { offered in ask(host) { yes in answerKept(yes, AppDelegate.alwaysAnswerForSelftest && offered, true) } }
            return
        }
        // On the next turn, not inside WebKit's policy callback: that callback returns first (its handler waits in
        // downloadAsks). WebKit's calls (a commit, another policy) still arrive while the question is up, which
        // is why an Allow is checked against the page and pageCommits afterwards.
        /* Review 1 (W2): never over a refusal alert, where a Return meant as its OK would answer Don't Allow unread.
           It waits a quarter second at a time until every download alert is gone (review 2: a failure alert too). */
        func ask(_ offersAlways: Bool) {
        if alertsOnScreen > 0 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { ask(offersAlways) }; return }
        let alert = NSAlert()
        alert.messageText = "Allow downloads from \(host)?"
        // Cleaned as a saved name is (no direction controls or separators): the page chose this text.
        let clean = file.map { downloadDestination(dir: URL(fileURLWithPath: "/"), suggested: $0) { _ in false }.lastPathComponent }
        let shown = clean.map { $0.filter { !"\"\u{201C}\u{201D}\u{2018}\u{2019}'`".contains($0) } }   // cannot close the quotation
        let what = (shown.map { !$0.isEmpty && $0 != "Download" } ?? false) ? "\u{201C}\(shown!)\u{201D}" : "a file"
        alert.informativeText = "This Kosmos+ computer wants to save \(what) to your Downloads folder. Allow it only if it is one of your own computers. "
            + (offersAlways ? "Always Allow keeps the answer for this computer after you quit, while it is on your Kosmos+ account (Kosmos > Forget Always-Allowed Computers undoes it). " : "")
            + (alwaysAllowedHosts.contains(host) ? "You had always allowed this computer: Don't Allow also forgets that. " : "")   // review 6
            + "Allow lasts until you quit or choose Forget, and after Don't Allow, View > Reload asks you again."
        alert.alertStyle = .warning
        let allow = alert.addButton(withTitle: "Allow")
        let refuse = alert.addButton(withTitle: "Don't Allow")
        /* kosmos#8121 review 1: never offered for the sign-in itself, which keptDownloadHosts never keeps (it is not a
           computer): a button that silently did nothing past a quit would contradict the sentence above it. */
        if offersAlways {
            let always = alert.addButton(withTitle: "Always Allow")   // kept for this computer only
            always.keyEquivalent = ""   // never a keypress; Return stays Don't Allow
        }
        // Return answers Don't Allow: the page decides when this appears, so a keypress meant for the
        // composer must never grant it.
        allow.keyEquivalent = ""
        refuse.keyEquivalent = "\r"
        alert.window.initialFirstResponder = refuse   // with Full Keyboard Access a stray Space must not answer Allow either
        // Modal, not a sheet: every download from this computer waits on the answer, and a sheet over another
        // sheet can be dropped (#2807), which would leave them waiting for good.
        let asked: Bool
        var keep = false
        if let stand = AppDelegate.allowAnswerForSelftest { asked = stand(); keep = asked && offersAlways && AppDelegate.alwaysAnswerForSelftest } else {
            NSApp.activate(ignoringOtherApps: true)   // in front, where the person can read it
            alertsOnScreen += 1   // review 6: nothing of this app's opens over the question while it is up
            let r = alert.runModal()
            alertsOnScreen -= 1
            let a = downloadAnswer(r, offered: offersAlways)
            asked = a.allow
            keep = a.keep
        }
        // The page may have changed while it was asked (a switch to connect clears it). Don't Allow is always kept
        // (refusing is safe, and a page that reloads cannot ask again and again); only an Allow is void, since it
        // was given for a page no longer there, and the waiting downloads are not saved.
        if asked, committedPageURL?.host?.lowercased() != host || pageCommits != commitsBefore {
            logLine("#5167: the page changed while \(host) was asked about, so its downloads were not saved")
            answer(false)   // counted as Don't Allow for the run: a page that keeps reloading cannot keep asking (View > Reload asks again)
            tellDownloadFailed("The page changed while you were asked, so the file was not saved. Choose View > Reload to be asked again.")   // the person pressed Allow: say why nothing saved
            return
        }
        answerKept(asked, keep, true)   // a void Allow (the page changed) returned above, so it is never kept
        }
        decideOffer { offered in DispatchQueue.main.async { ask(offered) } }
    }

    /// #5167: a download the person started that did not save is said, one plain alert each. A refusal by policy
    /// (`refusal: true`: not a board, not this board's origin, WebKit stopping it, a computer the person did not allow)
    /// is said too (2026-10-27, an outside report: a refusal that was only logged read as "nothing happens", which is
    /// indistinguishable from broken). So a page that repeats one cannot pile alerts up or keep one on screen, a
    /// refusal is said only under refusalShouldShow's guard; the rest are logged only. The selftest sets
    /// downloadAlertPresenter to read what is said, and refusalRequestedForSelftest to read every refusal asked for.
    /// alertsOnScreen counts every alert this shows, failures too (review 2: the Allow question and a refusal must
    /// not open over a failure alert either); a count, not a flag, so one nested alert's OK cannot clear it early.
    fileprivate var alertsOnScreen = 0
    private var refusalLastAt: Date?
    /* Refusals shown on the page of commit `commit`, per sentence (review 3: the board is one page for a whole
       session, so one count for every sentence let two early refusals hide a later Don't Allow for the session). */
    private var refusalsShown: (commit: Int, by: [String: Int]) = (-1, [:])
    static let refusalRepeatSeconds: TimeInterval = 10
    static let refusalsPerPage = 2
    static var refusalRequestedForSelftest: ((String) -> Void)?
    private func tellDownloadFailed(_ detail: String, title: String? = nil, refusal: Bool = false, always: Bool = false) {
        if refusal {
            logLine("#5167: not saved (a refusal): \(detail)")
            AppDelegate.refusalRequestedForSelftest?(detail)
            if refusalsShown.commit != pageCommits { refusalsShown = (pageCommits, [:]) }
            guard refusalShouldShow(up: alertsOnScreen > 0, asking: !downloadAsks.isEmpty, lastAt: refusalLastAt, now: Date(),
                                    window: AppDelegate.refusalRepeatSeconds,
                                    shownThisPage: refusalsShown.by[detail, default: 0], perPage: AppDelegate.refusalsPerPage) else { return }
            refusalsShown.by[detail, default: 0] += 1
        }
        let title = title ?? (refusal ? "Kosmos did not save that file" : "Kosmos could not save that file")
        if let present = AppDelegate.downloadAlertPresenter {   // the selftest
            if refusal { refusalLastAt = Date() }
            present(title + ": " + detail)
            return
        }
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.alertStyle = .warning
        alert.addButton(withTitle: "OK")
        // Modal, never a sheet: a sheet over another sheet can be dropped (#2807), and a failure must be said.
        // Shown on the next turn, so the caller answers WebKit first rather than holding its decision under it.
        alertsOnScreen += 1   // now, not on the next turn: a refusal or a question before then waits too
        DispatchQueue.main.async { [self] in
            if always { NSApp.activate(ignoringOtherApps: true) }   // the one warning about a saved file is seen
            alert.runModal()
            alertsOnScreen -= 1
            if refusal { refusalLastAt = Date() }   // the window counts from the OK
        }
    }

    /// #5167: where each running download is being saved, so its end can be told to the Dock.
    private var downloadsInFlight: [ObjectIdentifier: URL] = [:]
    /// kosmos#8120: each download's id, the page's key for it, and the page it was started from (its commit count and
    /// origin); and the files this app saved, with the origin that saved each (the last 50).
    private var downloadInfo: [ObjectIdentifier: (id: Int, key: String?, commits: Int, origin: String?)] = [:]
    private var downloadNext = 1
    private var downloadsSaved: [(id: Int, url: URL, origin: String?)] = []
    /// kosmos#8120: test seams (--kosmos-app-download-selftest): the events the page would be sent, as JSON strings, and
    /// the files a Show in Finder would select.
    static var downloadEventRecorder: ((String) -> Void)?
    static var downloadEventDelivered: ((String) -> Void)?   // the page ran it (evaluateJavaScript finished without an error)
    static var revealRecorder: ((URL) -> Void)?

    /// kosmos#8120: noted when a download begins, from the page showing then.
    /// `mainFrame` (round 5): only a download the page's own main frame asked for carries the page's key; a frame inside
    /// the page (another site's, a preview) never answers the page's click, whatever its address carries.
    fileprivate func noteDownload(_ download: WKDownload, fresh: Bool = false, mainFrame: Bool = false) {
        let k = ObjectIdentifier(download)
        // A download beginning (fresh) is always noted anew: an entry left by an earlier one at the same address is not its.
        guard fresh || downloadInfo[k] == nil else { return }
        if fresh && mainFrame { downloadsFromMainFrame.add(download) }   // #5167 (11-18): only these are ever restarted
        downloadInfo[k] = (downloadNext, mainFrame ? downloadKey(download.originalRequest?.url) : nil, pageCommits, pageOrigin(of: committedPageURL))
        downloadNext += 1
    }
    /// kosmos#8120: sends one answer to the page, only for a click the page keyed, and only while that page still shows
    /// (a page that committed since would get another page's file name). The name is the file's name, never a path.
    private func sendToPage(_ webView: WKWebView?, key: String?, commits: Int, _ detail: [String: Any]) {
        guard let key, commits == pageCommits else { return }
        var d = detail; d["key"] = key
        guard let data = try? JSONSerialization.data(withJSONObject: d), let json = String(data: data, encoding: .utf8) else { return }
        AppDelegate.downloadEventRecorder?(json)
        webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('kosmos-download', { detail: \(json) }))") { _, error in
            if error == nil { AppDelegate.downloadEventDelivered?(json) }
        }
    }
    /// kosmos#8120: `saving` once it has a place in Downloads, `saved` only from downloadDidFinish (never on the click: a
    /// failed save must not claim success), `failed` on a failure.
    private func tellPageDownload(_ download: WKDownload, _ state: String, name: String?) {
        noteDownload(download)
        let k = ObjectIdentifier(download)
        guard let info = downloadInfo[k] else { return }
        if state != "saving" { downloadInfo.removeValue(forKey: k) }
        var detail: [String: Any] = ["state": state, "id": info.id]
        if let name { detail["name"] = name }
        sendToPage(download.webView, key: info.key, commits: info.commits, detail)
    }
    /// kosmos#8120: for a click that ends before any download exists (the Allow question, or a refusal): `asking` while
    /// the question is up, `failed` when nothing will be saved.
    /// `commits` is the page's commit count when the person clicked (a page that committed since gets nothing).
    fileprivate func tellPageKey(_ webView: WKWebView?, url: URL?, _ state: String, commits: Int? = nil) {
        sendToPage(webView, key: downloadKey(url), commits: commits ?? pageCommits, ["state": state])
    }

    /// kosmos#8120: Show in Finder, for a file this app saved and that is still where it put it.
    /// Only for the origin that saved it (another computer's page cannot bring Finder up over a file it did not save).
    @discardableResult
    func revealSavedDownload(_ id: Int, from origin: String?) -> Bool {
        guard let hit = downloadsSaved.first(where: { $0.id == id }), hit.origin != nil, hit.origin == origin,
              FileManager.default.fileExists(atPath: hit.url.path) else {
            logLine("#8120: Show in Finder was asked for a download this page did not save, or one not here any more")
            return false
        }
        if let rec = AppDelegate.revealRecorder { rec(hit.url) } else { NSWorkspace.shared.activateFileViewerSelecting([hit.url]) }
        return true
    }

    /// #5167: a download's redirect to another origin is refused. A backstop: WebKit itself stops a download
    /// redirected to another origin before asking (measured on WebKit 21624); this keeps the rule if it ever
    /// asks. Same-origin redirects do reach it (the selftest's same-origin redirect row).
    @objc(download:willPerformHTTPRedirection:newRequest:decisionHandler:)
    func download(_ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, decisionHandler: @escaping (WKDownload.RedirectPolicy) -> Void) {
        if let to = request.url, isSameOriginDownload(to, page: download.originalRequest?.url) {
            decisionHandler(.allow)
        } else {
            logLine("#5167: refused a download's redirect to another origin")
            downloadsTold.add(download)
            tellDownloadFailed("The file pointed somewhere Kosmos does not save from, so it was not saved.", refusal: true)
            decisionHandler(.cancel)
        }
    }

    /// #5167: into the person's Downloads folder, under a safe name that never replaces a file
    /// (downloadDestination). No Downloads folder: the download is cancelled rather than put elsewhere.
    /// #5167 (11-18): a download restarted after macOS refused Downloads goes to the place the person chose instead.
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        // #5167 (11-18) review 1: taken first, so a restarted download that stops below never leaves its place behind.
        let chosenPlace = saveElsewhereChoices.object(forKey: download) as URL?
        saveElsewhereChoices.removeObject(forKey: download)
        guard let dir = AppDelegate.downloadsDirOverride
                ?? FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first else {
            logLine("#5167: no Downloads folder, so a download was not saved")
            downloadsTold.add(download)
            tellDownloadFailed("This computer has no Downloads folder Kosmos can find, so the file was not saved.")
            completionHandler(nil)
            return
        }
        // Nothing to save: the board answers a refused download navigation with 204 (server.js refuseDownload),
        // and the page says why. Saving it would leave an empty file under the real name.
        if let http = response as? HTTPURLResponse, http.statusCode == 204 || http.statusCode == 205 {
            logLine("#5167: a download answered \(http.statusCode) (nothing to save), so nothing was saved")
            downloadsTold.add(download)
            completionHandler(nil)
            return
        }
        // An error page is not the file: a 404 or 500 saved under the file's name would look like success.
        if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
            logLine("#5167: a download answered \(http.statusCode), so nothing was saved")
            downloadsTold.add(download)
            /* kosmos#7952 review 3: a refusal of the download itself (401, 403) is said here even on a Files list. The
               page's look is a fetch, which the Kosmos+ tunnel can let in where it does not let the download in (#7952's
               own 403), so the look may have said nothing; staying quiet would leave nothing saved and nothing said. Only
               for a download this app started: those are the ones that reach the tunnel marked. */
            if (http.statusCode == 401 || http.statusCode == 403) && downloadsStartedHere.contains(download) {
                tellDownloadFailed("The download was refused (the answer was \(http.statusCode)), so nothing was saved. Try again, or sign in to Kosmos+ again.")
                completionHandler(nil)
                return
            }
            // The Files lists' page says any other answer that is not OK itself (pageSaysDownloadRefusal), so it is not said twice.
            if pageSaysDownloadRefusal(http.url ?? download.originalRequest?.url) {
                completionHandler(nil)
                return
            }
            // kosmos#7952: only a folder zip is limited by the board (ZIP_BUSY); a 429 anywhere else keeps the general sentence.
            if http.statusCode == 429, isFolderDownload(http.url ?? download.originalRequest?.url) {
                tellDownloadFailed("Another folder is still downloading, so nothing was saved. Try again when it has finished.")
                completionHandler(nil)
                return
            }
            tellDownloadFailed("The file is not available (the answer was \(http.statusCode)), so nothing was saved.")
            completionHandler(nil)
            return
        }
        // A web page where a file was expected: an expired Kosmos+ sign-in answers a download with its
        // sign-in page (200, text/html), which must not be saved under the file's name.
        let namedPage = ["html", "htm"].contains((suggestedFilename as NSString).pathExtension.lowercased())
        let disposition = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        let sentAsAttachment = String(disposition[..<(disposition.firstIndex(of: ";") ?? disposition.endIndex)])
            .trimmingCharacters(in: .whitespaces).lowercased() == "attachment"   // the same reading as the response policy
        // A web page sent as an attachment is the file (the board's attachments are); otherwise only a .html
        // off Kosmos+. Over Kosmos+ a signed-out computer answers with its sign-in page, never an attachment.
        // kosmos#7952: a download this app started has no `download` name from the page, so a page named .html by its
        // type alone (a sign-in page answered for a file) proves nothing: only an attachment counts as the file there.
        // Every such download is on a Kosmos+ page today, where the rule after it already refuses; this keeps it so if
        // the mark ever reaches another page (and keeps the selftest's loopback stand-in faithful).
        let startedHere = downloadsStartedHere.contains(download)
        let wantsPage = sentAsAttachment || (namedPage && !startedHere && !(committedPageURL.map(isKosmosPlusURL) ?? false))
        if response.mimeType?.lowercased() == "text/html", !wantsPage {
            logLine("#5167: a download answered with a web page, not a file, so nothing was saved")
            downloadsTold.add(download)
            // The Files lists' page says a signed-out answer itself (its look gets the sign-in's own sentence).
            if pageSaysDownloadRefusal(response.url ?? download.originalRequest?.url) {
                completionHandler(nil)
                return
            }
            tellDownloadFailed(committedPageURL.map(isKosmosPlusURL) == true
                ? "The answer was a web page, not the file, so nothing was saved. You may need to sign in to Kosmos+ again."
                : "The answer was a web page, not the file, so nothing was saved.")
            completionHandler(nil)
            return
        }
        let taken = Set(downloadsInFlight.values.map { $0.standardizedFileURL.path.lowercased() })   // Downloads is case-insensitive
        /* #5167 (11-18): a download restarted after macOS refused Downloads goes where the person chose. Never over a file:
           WebKit will not write over one, so a name taken there (a Replace in the panel included) gets " (2)" as here. */
        if let chosen = chosenPlace {
            let there = downloadDestination(dir: chosen.deletingLastPathComponent(), suggested: chosen.lastPathComponent) {
                (try? FileManager.default.attributesOfItem(atPath: $0.path)) != nil || taken.contains($0.standardizedFileURL.path.lowercased())
            }
            downloadsInFlight[ObjectIdentifier(download)] = there
            logLine("#5167: saving a download where the person chose, as \(there.lastPathComponent)")
            completionHandler(there)
            tellPageDownload(download, "saving", name: there.lastPathComponent)
            return
        }
        let dest = downloadDestination(dir: dir, suggested: suggestedFilename) {
            // The entry itself, not what it points to: a dangling symlink is taken, never written through.
            (try? FileManager.default.attributesOfItem(atPath: $0.path)) != nil || taken.contains($0.standardizedFileURL.path.lowercased())
        }
        downloadsInFlight[ObjectIdentifier(download)] = dest
        logLine("#5167: saving a download to Downloads as \(dest.lastPathComponent)")
        completionHandler(dest)
        tellPageDownload(download, "saving", name: dest.lastPathComponent)
        watchForStall(download, dest: dest)
    }

    /// #5167: a finished download bounces the Dock's Downloads stack, as Safari's do, so the person
    /// sees where it went. 📌 PINNED selector: an optional method with a wrong signature is never called.
    @objc(downloadDidFinish:)
    func downloadDidFinish(_ download: WKDownload) {
        downloadsTold.remove(download)
        // kosmos#11750: not expected, since its folder could not take a new file. It was already said as failed; it is put
        // back in flight so the file is still marked as downloaded and bounced. Its page record went with the failure, so
        // it is not listed as saved and the page is not told.
        if let place = downloadsStalled.object(forKey: download) {
            downloadsStalled.removeObject(forKey: download)
            logLine("kosmos#11750: a download the stall watch treated as failed finished after all: \((place as URL).lastPathComponent)")
            downloadsInFlight[ObjectIdentifier(download)] = place as URL
        }
        guard let dest = downloadsInFlight.removeValue(forKey: ObjectIdentifier(download)) else { return }
        logLine("#5167: download saved: \(dest.lastPathComponent)")
        if let info = downloadInfo[ObjectIdentifier(download)] {
            downloadsSaved.append((info.id, dest, info.origin)); if downloadsSaved.count > 50 { downloadsSaved.removeFirst() }
        }
        tellPageDownload(download, "saved", name: dest.lastPathComponent)
        /* Marked as downloaded, as Safari marks its own, so Gatekeeper checks it when it is opened: the
           file came from another computer or an agent, and may be an app or a script. */
        var values = URLResourceValues()
        // No addresses: a page's address carries the board token (?token=, #kst=).
        values.quarantineProperties = [kLSQuarantineAgentNameKey as String: "Kosmos",
                                       kLSQuarantineTypeKey as String: kLSQuarantineTypeWebDownload as String]
        var marked = dest
        do { try marked.setResourceValues(values) } catch {
            // Kept, as Safari keeps a download it cannot mark (a Downloads folder on a disk without the mark).
            logLine("#5167: could not mark \(dest.lastPathComponent) as downloaded: \(error.localizedDescription)")
            // WebKit marks what it downloads too; the person is told only if the file carries no mark at all.
            if getxattr(dest.path, "com.apple.quarantine", nil, 0, 0, 0) <= 0 {
                // Brought to the front (`always`): it is the one warning about a file that WAS saved.
                tellDownloadFailed("\(dest.lastPathComponent) was saved \(downloadsRestarted.contains(download) ? "where you chose" : "to Downloads"), but could not be marked as downloaded, so macOS will not check it when it is opened. Open it only if you expected it.",
                                   title: "Kosmos saved that file without its download mark", always: true)
            }
        }
        if AppDelegate.downloadsDirOverride == nil {   // the selftest does not bounce the build box's Dock
            DistributedNotificationCenter.default().post(name: Notification.Name("com.apple.DownloadFileFinished"),
                                                         object: dest.path)
        }
    }

    /// #5167 (11-18): where the person chose to save a download that macOS refused in Downloads, by the restarted download.
    /// Weak keys (review 1): an entry goes with its download, so a later download at the same address never inherits it.
    private let saveElsewhereChoices = NSMapTable<WKDownload, NSURL>.weakToStrongObjects()
    /// #5167 (11-18): the restarted downloads, so a failure of one is not asked about again and is not said as Downloads'.
    private let downloadsRestarted = NSHashTable<WKDownload>.weakObjects()
    /// #5167 (11-18) review 3: downloads begun for the page's main frame; only these are restarted. For an attachment this is
    /// the frame navigated, which a link inside a frame can target; the same-origin check on the request bounds that.
    private let downloadsFromMainFrame = NSHashTable<WKDownload>.weakObjects()
    /// Only --kosmos-app-download-selftest sets this: it stands in for the question and the Save panel, answering
    /// the file (nil: Cancel) for the words asked and the name offered.
    static var saveElsewhereForSelftest: ((_ asked: String, _ name: String) -> URL?)?

    /// #5167 (11-18): macOS refused the save to Downloads (downloadRefusedByMacOS). Asks once per refused download, says why and what to do, and
    /// on "Choose Where to Save..." asks where with a Save panel. A file picked there is expected to be writable (macOS lets
    /// an app write where the person chose in a panel); reasoned from macOS's rules, not measured on a refused Downloads.
    /// The same request is then downloaded again, so it passes decideDestination's checks again before anything is saved.
    private func offerSaveElsewhere(_ error: Error, request: URLRequest, webView: WKWebView, name: String) {
        logLine("#5167: macOS refused a save to Downloads, so the person is asked where to save it instead")
        // Review 1: the page as it was when the save failed; a page that changed while the person chose (another
        // computer, say) voids the restart, as kosmos#7952 voids an allowed start, so no request goes out for a page gone.
        let commits = pageCommits, page = committedPageURL
        let restart: (URL) -> Void = { [weak self, weak webView] chosen in
            guard let self, let webView else { return }
            guard self.pageCommits == commits, self.committedPageURL == page else {
                logLine("#5167: the page changed while the person chose where to save, so the file was not saved")
                self.tellDownloadFailed("The page changed while you chose where to save it, so the file was not saved. Try again.")
                return
            }
            /* Review 5: on a Kosmos+ computer's page the request goes out marked same-origin, as kosmos#7952's start does: the
               tunnel refuses a download without the mark (403), and this one was already a board download that passed the
               board and same-origin checks. A marked start is one of downloadsStartedHere, as #7952's are, so its answer is
               judged as theirs is; an unmarked one (this computer's own board) is not, as WebKit's own downloads are not. */
            let overKosmosPlus = (self.committedPageURL.map(isKosmosPlusURL) ?? false) || AppDelegate.markBoardDownloadsForSelftest
            webView.startDownload(using: overKosmosPlus ? sameOriginDownloadRequest(request) : request) { dl in
                self.saveElsewhereChoices.setObject(chosen as NSURL, forKey: dl)
                self.downloadsRestarted.add(dl)
                if overKosmosPlus { self.downloadsStartedHere.add(dl) }
                /* Not the page's main frame (review 1): the page was told this save failed, and its words for a saved file
                   say Downloads, so the restart answers no click; this app's question and panel carry it. */
                dl.delegate = self; self.noteDownload(dl, fresh: true, mainFrame: false)
            }
        }
        if let seam = AppDelegate.saveElsewhereForSelftest {
            if let chosen = seam(downloadRefusedTitle + ": " + downloadRefusedWords(error), name) { restart(chosen) }
            return
        }
        alertsOnScreen += 1
        DispatchQueue.main.async { [self] in
            let alert = NSAlert()
            alert.messageText = downloadRefusedTitle
            alert.informativeText = downloadRefusedWords(error)
            alert.alertStyle = .warning
            alert.addButton(withTitle: "Choose Where to Save\u{2026}")
            alert.addButton(withTitle: "Cancel")
            /* Review 3: the page decides when this appears (a failing download), so Return is the safe answer, as in the
               Allow question: Return cancels, and choosing takes a click. */
            alert.buttons[0].keyEquivalent = ""
            alert.buttons[1].keyEquivalent = "\r"
            let choose = alert.runModal() == .alertFirstButtonReturn
            var chosen: URL?
            if choose {
                let panel = NSSavePanel()
                panel.nameFieldStringValue = name
                // Review 4: not Downloads, the folder macOS just refused. Desktop is protected too: a file picked here
                // relies on the same premise as any panel choice (reasoned, not measured; see the plan).
                panel.directoryURL = FileManager.default.urls(for: .desktopDirectory, in: .userDomainMask).first
                // Review 2: a name already there is never replaced (WebKit will not write over a file), so it says so first.
                panel.message = "If a file with this name is already there, Kosmos saves the new one beside it with a number."
                panel.canCreateDirectories = true
                if panel.runModal() == .OK { chosen = panel.url }
            }
            alertsOnScreen -= 1
            if let chosen { restart(chosen) } else { logLine("#5167: the person did not choose another place, so nothing was saved") }
        }
    }

    /// #5167 (11-18), shared with #9093: the request a refused download may be asked for again, with the page it began on,
    /// or nil. Only a GET (a POST would be sent twice), only while the page it began on still shows, only one begun for the
    /// page's main frame, only on this computer's board, and only when the request ITSELF is same-origin (a redirect can
    /// make the request sent again differ from the answer that was checked): the #5167 reviews 2, 3 and 6.
    private func saveElsewhereRequest(_ download: WKDownload, dest: URL?, begunOn: Int?) -> (request: URLRequest, webView: WKWebView, name: String)? {
        guard let dest, let request = download.originalRequest, let webView = download.webView,
              (request.httpMethod ?? "GET") == "GET", begunOn == pageCommits, downloadsFromMainFrame.contains(download),
              isBoardPage(committedPageURL, board: badgeOrigin),
              let asked = request.url, isSameOriginDownload(asked, page: committedPageURL) else { return nil }
        return (request, webView, dest.lastPathComponent)
    }

    /// #9093: macOS refused a download because this window's app was replaced on disk. Asks once. Restart Kosmos restarts
    /// onto the app now on disk, as the stale-app restart does (relaunch: the new copy first, then this one quits). The
    /// page is asked first whether a restart would lose words not sent yet (the stale-app question), so the person is told.
    private func offerRestartAfterUpdate(webView: WKWebView?, elsewhere: (() -> Void)?) {
        alertsOnScreen += 1
        let ask: (Bool) -> Void = { [weak self] losing in
            guard let self else { return }
            let alert = NSAlert()
            alert.messageText = downloadUpdatedTitle
            alert.informativeText = downloadUpdatedWords(connect: self.computerMode == .connect, losing: losing, elsewhere: elsewhere != nil)
            alert.alertStyle = .warning
            alert.addButton(withTitle: "Restart Kosmos")
            if elsewhere != nil { alert.addButton(withTitle: "Choose Where to Save\u{2026}") }
            alert.addButton(withTitle: "Cancel")   // round 2: NSAlert gives Escape only to a button titled Cancel
            // As in #5167 review 3: a failing download decides when this appears, so Return is the safe answer.
            for b in alert.buttons { b.keyEquivalent = "" }
            alert.buttons.last?.keyEquivalent = "\r"
            let answer = alert.runModal()
            self.alertsOnScreen -= 1
            if answer == .alertSecondButtonReturn, let elsewhere { elsewhere(); return }
            guard answer == .alertFirstButtonReturn else { logLine("#9093: the person chose not to restart now"); return }
            let mine = self.runningAppVersion() ?? "unknown"
            let onDisk = Self.onDiskVersion(Bundle.main.bundleURL) ?? mine
            let target = Self.freshAppURL(theirs: onDisk) ?? Bundle.main.bundleURL
            self.relaunch(mine: mine, theirs: onDisk, target: target, waited: 0, asked: true, askedBefore: true)
            /* Review 3: relaunch records the version it restarted FROM, which #1182 reads as "reopening did not help" when the
               new window starts at that same version. A same-version replacement (a reinstall) is not that, so it is cleared. */
            if onDisk == mine { self.relaunchedAtVersion = nil }
        }
        guard let webView else { DispatchQueue.main.async { ask(false) }; return }
        var answered = false
        let once: (Bool) -> Void = { losing in DispatchQueue.main.async { if !answered { answered = true; ask(losing) } } }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { once(false) }   // a page that does not answer does not hold the question
        webView.evaluateJavaScript(Self.relaunchPageQuestion) { result, _ in once((result as? Bool) == false) }
    }

    /// kosmos#11750: the downloads the stall watch has already treated as failed, with the place each was given, so
    /// WebKit's own answer to the cancel is not said a second time, and one that finishes after all is still marked.
    /// Weak keys, as saveElsewhereChoices: a later download at that address never matches an entry (its place can stay
    /// in the table until it next resizes, a few bytes).
    private let downloadsStalled = NSMapTable<WKDownload, NSURL>.weakToStrongObjects()
    /// kosmos#11750: how long a download may hold its place with no byte written and no file there. Measured 12-22: WebKit
    /// gave the second of three refused saves its place and then never said it finished or failed (6 runs of 48), so the
    /// person saw nothing at all.
    static let downloadStallSeconds: TimeInterval = 10
    /// kosmos#11750: the errno from creating (then removing) a file in `dir`, or nil when it can be created. An open is
    /// what macOS privacy checks; access(2) does not ask it, so a folder privacy refuses could read as writable there.
    /// Run off the main queue: while macOS asks the person about the folder, the open can wait for their answer.
    /// `leftOver` names the check file when it could not be removed again.
    static func folderWriteRefusal(_ dir: URL) -> (refusal: Int32?, leftOver: String?) {
        let probe = dir.appendingPathComponent(".kosmos-write-check-\(UUID().uuidString)").path
        let fd = open(probe, O_WRONLY | O_CREAT | O_EXCL, 0o600)
        if fd < 0 { return (errno, nil) }
        close(fd)
        return (nil, unlink(probe) == 0 ? nil : probe)
    }
    /// kosmos#11750: after that time, a download still in flight to `dest`, with no byte and no file there, in a folder
    /// this app cannot write to, is treated as failed through the same paths as WebKit's own failure, then cancelled.
    /// Only Downloads is watched: a place the person picked is theirs to write to by their choice, which a new file
    /// beside it would not share, and every stall seen was in Downloads.
    private func watchForStall(_ download: WKDownload, dest: URL) {
        let key = ObjectIdentifier(download)
        DispatchQueue.main.asyncAfter(deadline: .now() + AppDelegate.downloadStallSeconds) { [weak self, weak download] in
            // A download that is gone reads as nil here, so another one later given the same address is never acted on.
            guard let self, let download, self.downloadsInFlight[key] == dest else { return }
            let fileThere = (try? FileManager.default.attributesOfItem(atPath: dest.path)) != nil
            guard download.progress.completedUnitCount <= 0, !fileThere else { return }
            let dir = dest.deletingLastPathComponent()
            DispatchQueue.global(qos: .utility).async { [weak self, weak download] in   // weak: the check can wait minutes
                let check = AppDelegate.folderWriteRefusal(dir)
                DispatchQueue.main.async {
                    if let f = check.leftOver { logLine("kosmos#11750: could not remove the folder check file \((f as NSString).lastPathComponent)") }
                    guard let self, let download else { return }
                    self.failIfStalled(download, dest: dest, refusal: check.refusal)
                }
            }
        }
    }
    /// kosmos#11750: the second half of the watch, back on the main queue after the folder check. Everything is read
    /// again here, since the download may have finished, failed or written its first byte while the check ran.
    private func failIfStalled(_ download: WKDownload, dest: URL, refusal: Int32?) {
        guard self.downloadsInFlight[ObjectIdentifier(download)] == dest else { return }
        let fileThere = (try? FileManager.default.attributesOfItem(atPath: dest.path)) != nil
        guard downloadLooksStalled(bytes: download.progress.completedUnitCount, fileThere: fileThere, folderRefusal: refusal) else { return }
        logLine("kosmos#11750: a download held its place at least \(Int(AppDelegate.downloadStallSeconds))s with nothing written, in a folder this app cannot create a file in, so it is treated as failed")
        self.download(download, didFailWithError: stalledDownloadError(folderErrno: refusal), resumeData: nil)
        self.downloadsStalled.setObject(dest as NSURL, forKey: download)   // after: if WebKit answers the cancel below, that is not said again
        download.cancel { _ in }
    }

    @objc(download:didFailWithError:resumeData:)
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        // kosmos#11750: the stall watch already treated it as failed; if WebKit answers its cancel, this is that answer.
        if downloadsStalled.object(forKey: download) != nil { downloadsStalled.removeObject(forKey: download); downloadsTold.remove(download); return }
        let dest = downloadsInFlight.removeValue(forKey: ObjectIdentifier(download))
        // #5167 (11-18) review 2: the page the download began on, read before tellPageDownload forgets it.
        let begunOn = downloadInfo[ObjectIdentifier(download)]?.commits
        tellPageDownload(download, "failed", name: dest?.lastPathComponent)
        logLine("#5167: a download failed (\(dest?.lastPathComponent ?? "no destination yet")): \(error.localizedDescription)")
        // 11-06: kept on a person's Mac too (logLine's file is the test harness's only), in codes alone.
        logToSystem("#5167: a download failed (" + downloadFailureCodes(error) + ")")
        // Said once per download: a refusal this app already told arrives here as a cancel too. A cancel
        // it did not start (WebKit refusing a download on its own) is said as a refusal; any other
        // failure always.
        let alreadySaid = downloadsTold.contains(download)
        downloadsTold.remove(download)
        if !alreadySaid {
            if dest == nil && (error as NSError).domain == NSURLErrorDomain && (error as NSError).code == NSURLErrorCancelled {
                // WebKit stopped it before it had anywhere to go (measured for a redirect to another origin, where
                // the window may then show the file: #5169). Said as a refusal, through its guard, so one click cannot put up two alerts.
                tellDownloadFailed("The download stopped before it began, so nothing was saved.", refusal: true)
            } else if downloadsRestarted.contains(download) {
                // Review 1: the place the person chose failed too: said as that place's, and not asked about again.
                tellDownloadFailed("The file could not be saved where you chose (\(downloadFailureWords(error))).")
            } else if downloadRefusedCode(error) == EPERM, alertsOnScreen == 0,
                      replacedSinceLaunch(launched: launchedExecutableID, now: executableID(Bundle.main.executablePath)) {
                /* #9093: this window's app was replaced on disk while it ran (an update). macOS will not let it save, and
                   another place or a Settings switch does not fix that: restarting onto the new app does. */
                logLine("#9093: macOS refused a save in a window whose app was replaced on disk, so a restart is offered")
                // Review 4: another place stays on offer when the Save panel question would be (not measured in such a window).
                let again = saveElsewhereRequest(download, dest: dest, begunOn: begunOn)
                // Review 2 round 2: the page as it was at the failure. The question takes time, and a page that changed
                // meanwhile voids the other place, as #5167 review 1 voids it inside offerSaveElsewhere (which reads the page
                // only when it is called, so it would compare the new page with itself).
                let failedOn = (commits: pageCommits, page: committedPageURL)
                offerRestartAfterUpdate(webView: download.webView, elsewhere: again.map { r in { [weak self] in
                    guard let self else { return }
                    guard self.pageCommits == failedOn.commits, self.committedPageURL == failedOn.page else {
                        logLine("#9093: the page changed while the person decided, so the file was not saved")
                        self.tellDownloadFailed("The page changed while you decided, so the file was not saved. Try again.")
                        return
                    }
                    self.offerSaveElsewhere(error, request: r.request, webView: r.webView, name: r.name) } })
            } else if downloadRefusedByMacOS(error), alertsOnScreen == 0,
                      let again = saveElsewhereRequest(download, dest: dest, begunOn: begunOn) {
                /* Review 2: only a GET is asked for again (a POST would be sent twice), and only while the page it began on
                   still shows; review 3: and only one begun for the page's main frame (for an attachment that is the frame it
                   loaded into, not necessarily the one that asked); review 4: and only with no other alert up, so a page cannot
                   stack the question and its panel; review 6: and only when the request ITSELF is this board's, same-origin
                   (a redirect can make the request that is sent again differ from the answer that was checked). Otherwise
                   the plain failure below. */
                // 11-18: macOS refused the write to Downloads ("Operation not permitted"); another place can still take it.
                offerSaveElsewhere(error, request: again.request, webView: again.webView, name: again.name)
            } else {
                tellDownloadFailed("The file could not be saved to Downloads (\(downloadFailureWords(error))).")   // 11-06: and why, when WebKit says
            }
        }
    }

    private func showStartupFailureAlert(detail: String, title: String = "Kosmos could not start") {
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.alertStyle = .critical
        alert.addButton(withTitle: "OK")
        alert.runModal()
    }

    // #664's dialog. The wording tracked the bash launcher's (install/setup.sh) verbatim until
    // #3114 gave it an actionable "Download Kosmos" button and trimmed the now-redundant "open
    // installkosmos.com and click Download" sentence, so it no longer matches the launcher text
    // 1:1. Still never sends anyone to a terminal; the button points at the .pkg download for
    // their own copy.
    private func showForeignAccountAlert() {
        let alert = NSAlert()
        alert.messageText = "Kosmos is installed on this computer for another user"
        alert.informativeText = "It was set up by a different account on this computer, and it runs for that account. To use Kosmos here, install your own copy. Yours will be separate, with your own agents and settings."
        alert.alertStyle = .critical
        // #3114 recovery: this alert used to carry only an "OK" button, so the one thing the
        // user could do was dismiss it -- onto a blank window (resolveInstall correctly refused
        // to open a foreign account's install, and the caller `return`s straight after this, so
        // nothing else fills the window). That dead-end is Josh's blocker. Give a real path:
        //   Download Kosmos (default) -> open installkosmos.com so the user lands on their own
        //     download, THEN quit -- the foreign-account app cannot run here, so leaving it up is
        //     exactly the blank window we are removing.
        //   Quit -> just close it.
        // Either button quits, so the foreign-account app never sits on a blank window. (Baron's
        // pkg-script fix prevents the mis-install at the root; this rescues a mis-install that
        // ALREADY happened -- Josh's current state and any user who hit it before that ships.)
        let downloadButton = alert.addButton(withTitle: "Download Kosmos")   // the default button
        alert.addButton(withTitle: "Quit")
        // Compare the clicked response against Download's ACTUAL index in alert.buttons, never a
        // hardcoded 0 -- so reordering the addButton calls moves the check WITH the button. This
        // is the genuinely swap-safe form of showQuitDialog's discipline (compare a semantic
        // index, not the literal .alertFirstButtonReturn): a future reorder cannot silently send
        // the Download action to the wrong button.
        let clickedIndex = alert.runModal().rawValue - NSApplication.ModalResponse.alertFirstButtonReturn.rawValue
        let downloadIndex = alert.buttons.firstIndex(of: downloadButton) ?? 0
        // Set isActuallyQuitting BEFORE terminate (the dedup discipline this file uses at its
        // Cmd-Q / #2124 sites): NSApp.terminate re-enters applicationShouldTerminate, which with
        // this flag false shows the "Your agents keep running" quit dialog -- nonsensical here
        // (resolveInstall refused before any agent started), and a Cancel/Escape there returns
        // .terminateCancel, leaving the exact blank-window dead end this alert exists to remove.
        // Nothing is running to confirm, so quit cleanly.
        isActuallyQuitting = true
        if clickedIndex == downloadIndex, let url = URL(string: "https://installkosmos.com") {
            // Download: open the page ASYNC and quit in the completion handler -- exactly as the
            // #2094 relaunch path does (NSWorkspace.openApplication there) -- so the app does not
            // exit before LaunchServices has launched the browser. A bare open(url) + immediate
            // terminate could kill this process mid-handoff and the download page would never
            // appear, defeating the one thing this button exists to do. The handler fires on
            // success OR failure, so the app always quits; on failure it leaves a log trace (there
            // is no window left to show an error, and quitting still beats the old blank dead-end).
            NSWorkspace.shared.open(url, configuration: NSWorkspace.OpenConfiguration()) { app, err in
                DispatchQueue.main.async {
                    if app == nil || err != nil {
                        logLine("showForeignAccountAlert: could not open \(url.absoluteString): \(err?.localizedDescription ?? "no browser launched") -- quitting anyway")
                    }
                    NSApp.terminate(nil)
                }
            }
        } else {
            // Quit, or the URL could not be built: nothing to open, quit now.
            NSApp.terminate(nil)
        }
    }

    // MARK: The webView, and the file picker (kosmos#1032)

    /// Both delegates in one place, so a webView can never be built with the
    /// navigation one wired and the UI one forgotten. That is not a
    /// hypothetical tidiness: it is exactly the bug this constructor was
    /// extracted to close.
    static func makeWebView(frame: NSRect, delegate: AppDelegate, isMainWindow: Bool = false) -> WKWebView {
        let config = WKWebViewConfiguration()
        /* kosmos#9827: the page's poll is what sees a message arrive, and WebKit slows the timers of a page nobody can
           see (a window behind other apps, minimised, or closed, which here only hides it), so the notice would come
           late or not at all exactly when the person is elsewhere. While message notifications are on, the page keeps
           its pace hidden. Costs, said so they are weighed: a hidden window polls its board every 5 s as a visible one
           does (through Kosmos+ on a connect computer), and macOS 13 has no such setting, so there a hidden window may
           still lag. Read at launch: turning the switch on later takes full effect from the next start. */
        if #available(macOS 14.0, *), delegate.macNoticesOn { config.preferences.inactiveSchedulingPolicy = .none }
        // #3996: the page hands the app its waiting count each time it polls the board.
        config.userContentController.add(BadgeMessageProxy(delegate), name: "kosmosBadge")
        // #6358: the page says this window's board session ended (the board restarted).
        config.userContentController.add(SigninMessageProxy(delegate), name: "kosmosSignin")
        // #4356: the first screen's choice (web/index.html frChoose).
        config.userContentController.add(ModeMessageProxy(delegate), name: "kosmosMode")
        // kosmos#8120: the page hears a download start, save or fail, and can show a saved one in Finder.
        config.userContentController.add(DownloadMessageProxy(delegate), name: "kosmosDownload")
        // kosmos#9827: the page says an agent's message arrived; the app posts its own notification.
        config.userContentController.add(NoticeMessageProxy(delegate), name: "kosmosNotify")
        // kosmos#9901: What's New cut short by the restart that started this process, shown again (carriedWhatsNewScript).
        // The main window only: a self-test's web view would otherwise take it and the person would never see it.
        if isMainWindow, let source = delegate.carriedWhatsNew() {
            config.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        // #4409: the mic button's bridge. Its presence is how the page knows it may draw the button.
        let voice = VoiceBridge(delegate)
        config.userContentController.add(voice, name: "kosmosVoice")
        let web = KosmosWKWebView(frame: frame, configuration: config)
        /* kosmos#9667: Safari's Web Inspector can open this web view (Safari > Develop > the computer's name > Kosmos).
           A shipped WKWebView cannot be inspected unless the app allows it, so a page fault seen only in the app could
           not be read while it happened. Deliberately in every build, not a debug switch: the fault worth reading is the
           one in the installed app (.claude/plans/inspectable-9667.md). native-app.inspectable-9667.test.js pins this line. */
        web.isInspectable = true
        voice.webView = web
        delegate.voice = voice
        web.navigationDelegate = delegate
        // 🛑 WITHOUT THIS LINE EVERY + BUTTON IN KOSMOS IS DEAD AND SILENT.
        // On macOS a WKWebView does not open a file picker itself: it ASKS the
        // host app, through WKUIDelegate.runOpenPanelWith below. With no
        // uiDelegate there is no receiver, so the click is dropped with no
        // error, no console line and no visible change. The app shipped that
        // way, and the report that found it (Josh, 2026-08-26) was "I can't
        // hit the + button to get it to spawn the file selector" on BOTH the
        // agent and the project boxes -- one cause, not two bugs.
        //
        // ⭐ WHY NO TEST CAUGHT IT, and this is the part worth keeping: every
        // browser check runs the page in Chromium or Playwright's WebKit, and
        // in a BROWSER the picker is the browser's own. The open-panel
        // handshake only exists when the page is hosted by an app. So the
        // entire failure lives in the one seam the whole suite is structurally
        // blind to. Drag-and-drop kept working throughout, because a drop
        // delivers files through the DOM and never asks the host for a panel.
        web.uiDelegate = delegate
        return web
    }

    /// Swapped out by `--kosmos-app-filepanel-selftest` so the gate can prove
    /// the delegate fires without a modal panel appearing on a build machine.
    /// nil in every shipped run, which is the only state a person ever sees.
    static var openPanelPresenter: ((WKOpenPanelParameters, @escaping ([URL]?) -> Void) -> Void)?

    /// One open panel at a time, because a second one is not queued -- it is
    /// dropped, and a dropped request is a crash.
    private var openPanelOutstanding = false
    /// #4412: the answer for the panel that is up, held HERE so WebKit's handler is never released
    /// un-called. Josh's 0.7.06 window aborted because NSOpenPanel.begin dropped its completion
    /// (never called it): with the handler reachable only through that completion, it was released
    /// at return and WebKit's checker aborted the app.
    /// Written and never read, on purpose: defensive. Today the local `respond` is also held by the watch
    /// closure (and by the stack frame through begin), so this duplicates that hold; it keeps the handler
    /// reachable if a later edit moves or drops the watch.
    private var openPanelHeld: (([URL]?) -> Void)?
    /// #4412: stands in for "is the picker on screen" when openPanelPresenter is set (the selftest).
    static var openPanelPresenterShowing: (() -> Bool)?
    /// #4412: how long a picker has to appear before it counts as never shown, then how often an
    /// open picker is looked at. A picker seen gone on two looks in a row without answering is answered
    /// with nil (two, so a panel that hides a moment before AppKit delivers its answer keeps the pick).
    /// A real panel shows within about 0.03 s of begin (measured); one slower than the first look would be
    /// answered nil under the person, the accepted cost of never leaving WebKit's handler unanswered.
    static let openPanelFirstLook: TimeInterval = 5
    static let openPanelLookEvery: TimeInterval = 0.5
    /// #4412: how many pickers the watch has answered nil itself. Only the selftest reads it: a picker still in
    /// use must never be counted here.
    static var openPanelWatchAnswers = 0
    /// #4412: after this many looks at a picker that stays up, the watch logs once, so a picker that never goes
    /// away (and keeps every later press refused) leaves a trace. It does not answer: the person may still be
    /// choosing a file. 1200 looks is 10 minutes.
    static let openPanelLongLooks = 1200
    /// #4412: whether a real NSOpenPanel still counts as up. A panel on screen is left alone. While
    /// Kosmos is not the active app the answer is deferred, whatever the panel reports: NSOpenPanel does
    /// not hide on deactivate (measured: hidesOnDeactivate=false, isVisible stays true), so this is not
    /// about a hidden panel. It keeps a picker Josh left up while he switched to the browser from being
    /// answered under him; a dropped one is answered within openPanelLookEvery of his coming back, and
    /// nothing can be pressed while he is away. Its own function so the selftest pins the rule.
    static func openPanelStillUp(visible: Bool, appActive: Bool) -> Bool { visible || !appActive }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping ([URL]?) -> Void) {
        /* 🛑 A RE-ENTRANT REQUEST IS ANSWERED IMMEDIATELY, NOT IGNORED.
           This delegate serves ONE open panel at a time: while a panel is
           outstanding (openPanelOutstanding, set below), a second runOpenPanel is
           refused with a single nil answer rather than opening a second picker.
           The nil answer is mandatory -- WebKit aborts the app if a runOpenPanel
           completion is not called exactly once (the rule two comments down) --
           and refusing costs the person nothing: the first panel is still up and
           still theirs. (Historically this also sidestepped a measured macOS-26
           bug where a second beginSheetModal on a window that already had a sheet
           was silently dropped; the panel path no longer uses beginSheetModal, so
           that specific mechanism no longer applies, but serialising open panels
           is the right invariant and this nil answer is required either way.) */
        /* ⚠️ SAID, NOT SILENT. This branch introduces the one state in the class
           (`openPanelOutstanding`) that could strand: if a future path ever
           presents without going through one of the two closures that clear it,
           every later + press is refused forever with no diagnostic -- #1032
           reproduced by the code that fixes it. Nothing exercises this branch,
           so a line in the log is the only thing that would ever name it.
           Main-thread only, like every other flag on this delegate: WebKit
           calls this method on the main thread and the panel's begin completion
           (and the presenter stub's) are main-thread, so the flag needs no
           synchronisation. */
        if openPanelOutstanding {
            logLine("runOpenPanelWith: refused, a panel is already up")
            // The OTHER panel still owns openPanelOutstanding; do NOT clear it
            // here. This is a single, direct answer for the refused request.
            completionHandler(nil)
            return
        }
        openPanelOutstanding = true
        /* 🛑 #2807: WebKit's CompletionHandlerCallChecker ABORTS THE WHOLE APP if
           this handler is called zero times OR more than once. The cancel path
           is answered below, but the pre-fix `beginSheetModal` could be SILENTLY
           DROPPED (now fixed below by presenting with the app-modal `panel.begin`),
           which left the handler released un-called -- exactly what crashed Josh's
           0.6.56 the moment he changed a profile picture. Wrap the handler so it
           is called EXACTLY ONCE on
           every path of THIS invocation: a repeat call is a no-op, and every
           branch routes through `respond`. It clears the flag THIS call set (not
           the refused-request path above, which never set it). Main-thread only,
           like the flag, so `answered` needs no synchronisation. */
        var answered = false
        let respond: ([URL]?) -> Void = { [weak self] urls in
            if answered { return }
            answered = true
            self?.openPanelOutstanding = false
            self?.openPanelHeld = nil
            completionHandler(urls)
        }
        openPanelHeld = respond
        /* #4412: if the picker never appears, or goes away without answering, answer nil ourselves.
           A picker the person is still using is left alone. `giveUp` closes a real panel the watch has
           answered for, so the screen matches what WebKit was told and no second picker opens beside it. */
        var looks = 0
        var giveUp: (() -> Void)?
        func watch(after: TimeInterval, goneBefore: Bool = false, _ showing: @escaping () -> Bool) {
            DispatchQueue.main.asyncAfter(deadline: .now() + after) {
                if answered { return }
                looks += 1
                if looks == AppDelegate.openPanelLongLooks {
                    logLine("runOpenPanelWith: the file picker has been up 10 minutes and has not answered (#4412)")
                }
                if showing() { watch(after: AppDelegate.openPanelLookEvery, showing); return }
                /* Gone once: look again before answering, in case its own answer is on the way. */
                if !goneBefore { watch(after: AppDelegate.openPanelLookEvery, goneBefore: true, showing); return }
                logLine("runOpenPanelWith: the file picker is not showing and never answered; answering nil (#4412)")
                AppDelegate.openPanelWatchAnswers += 1
                respond(nil)
                giveUp?()
            }
        }
        if let present = AppDelegate.openPanelPresenter {
            present(parameters) { urls in respond(urls) }
            watch(after: AppDelegate.openPanelFirstLook, AppDelegate.openPanelPresenterShowing ?? { false })
            return
        }
        let panel = NSOpenPanel()
        // The page decides these, not us: a composer that accepts several
        // files says so on its own input, and honouring the flag is what makes
        // `multiple` mean anything.
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = !parameters.allowsDirectories
        /* 🛑 #2807 + CANCEL MUST ANSWER. WebKit's CompletionHandlerCallChecker
           ABORTS THE WHOLE APP if this handler is not called EXACTLY once
           (measured: building this delegate with the cancel arm dropped raises
           NSInternalInconsistencyException, "Completion handler ... was not
           called", and the app TERMINATES mid-conversation). There are two ways
           to reach zero calls: not answering Cancel (the answer closure below
           answers both OK and Cancel), and #2807 -- beginSheetModal(for:) is
           SILENTLY DROPPED when the host window already has a sheet (or is
           otherwise unable to host one). A dropped sheet never presents, `answer`
           never fires, and at method return the panel + answer + completionHandler
           release un-called, so the checker aborts synchronously inside
           runOpenPanel. That is the crash Josh hit on 0.6.56 changing a profile
           picture.

           So present with the app-modal `panel.begin`, NOT beginSheetModal:
           begin does not attach to a window, so no window state can drop it.
           It was expected to always call its completion too, and #4412 showed
           it does not: Josh's 0.7.06 window aborted when begin dropped it. So
           begin alone no longer closes the abort class; the answer held past
           begin plus the watch above do, for any presenter. The cost is
           the picker is app-modal (centred) rather than a sheet on the window;
           for a path that otherwise aborts the app that is the right trade.
           `answer` routes through the call-once `respond`, so OK and Cancel each
           answer exactly once. */
        let answer: (NSApplication.ModalResponse) -> Void = { resp in
            respond(resp == .OK ? panel.urls : nil)
        }
        /* #7209 (Josh, 10102026: "+ in a DM does not open the file picker"). panel.begin shows a
           free-standing panel, not a sheet, at the normal window level, so one click on the Kosmos
           window put the window over it. The picker was then still open but out of sight, and
           WebKit drops every later file-input click while its own picker is unanswered: it never
           reaches runOpenPanelWith (measured: no "refused" line), so every + looked dead.
           Floating keeps the picker above Kosmos's windows. Accepted cost: a picker left open while
           the person switches to another app floats over that app too. hidesOnDeactivate would
           avoid that, but it hides the picker in the build gate's selftest (that process can never
           become the active app, measured), so the gate could not see the picker at all. */
        panel.level = .floating
        panel.begin(completionHandler: answer)
        giveUp = { panel.cancel(nil) }   // its own answer then arrives at a respond that has already answered
        /* See openPanelStillUp: on screen, or Kosmos in the background, counts as still up. */
        watch(after: AppDelegate.openPanelFirstLook) {
            AppDelegate.openPanelStillUp(visible: panel.isVisible, appActive: NSApp.isActive)
        }
    }

    /* 🛑 #3309: BOARD alert()/confirm()/prompt() WERE SILENTLY DROPPED IN THE APP.
       A WKWebView does not draw JavaScript dialogs itself: it ASKS the host through
       WKUIDelegate's runJavaScript{Alert,Confirm,TextInput}Panel. With those three
       unimplemented, WebKit's default is to DISMISS the request with no UI --
       alert() shows nothing, confirm() returns FALSE, prompt() returns nil -- so
       any board "are you sure?" confirm() quietly did NOTHING in the Mac app while
       the Windows native window showed it (destructive-action confirmations
       especially). The uiDelegate is already wired above and already answers file
       panels; these three add the JS panels. Found cross-machine by the Windows
       box building the Mac/Windows parity checklist (Homer, 2026-09-19).

       ⚠️ EACH COMPLETION MUST BE CALLED EXACTLY ONCE, or WebKit's
       CompletionHandlerCallChecker aborts the whole app -- the same rule
       runOpenPanel documents above. Present with the synchronous app-modal
       NSAlert.runModal(), which ALWAYS returns and so ALWAYS answers, NOT
       beginSheetModal: #2807 showed a sheet can be SILENTLY DROPPED on a window
       that already has one, leaving the handler released un-called and aborting the
       app. runModal is called on the main thread (WebKit calls these there). The
       call-once `respond` wrapper is belt-and-braces for the presenter-stub path.

       A presenter stub (nil in every shipped run, like openPanelPresenter) lets the
       build gate drive these headless without a real modal.

       No `outstanding` serialization flag (unlike runOpenPanel): runModal is a
       synchronous nested app-modal loop, so overlapping dialogs from two frames
       stack as nested modal sessions (AppKit supports this and each still answers
       its own completion exactly once) rather than dropping one -- so there is no
       dropped-request-is-a-crash hazard here to guard against. */
    static var jsAlertPresenter: ((String, @escaping () -> Void) -> Void)?
    static var jsConfirmPresenter: ((String, @escaping (Bool) -> Void) -> Void)?
    static var jsPromptPresenter: ((String, String?, @escaping (String?) -> Void) -> Void)?

    /* The OK/Cancel -> value mapping, pulled out as PURE functions so the button
       logic is testable WITHOUT presenting a modal. The real NSAlert.runModal()
       cannot be driven on a headless build box (it blocks the main thread and needs
       a window server), so a stub-only self-test would leave this mapping - the one
       place a logic inversion (Cancel answering true, or OK/Cancel swapped) would
       ship silently - uncovered. The --kosmos-app-jspanels-selftest arm asserts
       both responses against these, so the mapping is gated even though the modal
       itself is not. `.alertFirstButtonReturn` is the FIRST-added button (OK). */
    static func jsConfirmValue(_ resp: NSApplication.ModalResponse) -> Bool {
        resp == .alertFirstButtonReturn
    }
    static func jsPromptValue(_ resp: NSApplication.ModalResponse, fieldText: String) -> String? {
        resp == .alertFirstButtonReturn ? fieldText : nil   // Cancel -> nil (JS prompt() convention)
    }

    /* Build the confirm/prompt NSAlert. Extracted so the self-test can assert the
       button ORDER the mapping above depends on: jsConfirmValue/jsPromptValue read
       `.alertFirstButtonReturn` as OK, which is only correct if OK is the FIRST
       button added. If a future edit swapped these addButton lines, confirm/prompt
       would SILENTLY invert (Cancel answering true / the typed text) -- worse than
       "does nothing" -- and the stub-driven arms would still pass. So the self-test
       checks buttons[0].title == "OK" on the alert THIS builder produces, closing
       the order-vs-mapping link that source order alone would leave uncovered. */
    static func makeConfirmAlert(_ message: String) -> NSAlert {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")       // FIRST -> .alertFirstButtonReturn
        alert.addButton(withTitle: "Cancel")
        return alert
    }
    static func makePromptAlert(_ prompt: String, _ defaultText: String?) -> (NSAlert, NSTextField) {
        let alert = NSAlert()
        alert.messageText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 300, height: 24))
        field.stringValue = defaultText ?? ""
        alert.accessoryView = field
        alert.addButton(withTitle: "OK")        // FIRST -> .alertFirstButtonReturn
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = field   // focus so the person can type at once
        return (alert, field)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        var answered = false
        let respond: () -> Void = { if answered { return }; answered = true; completionHandler() }
        if let present = AppDelegate.jsAlertPresenter { present(message) { respond() }; return }
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "OK")
        alert.runModal()
        respond()
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        var answered = false
        let respond: (Bool) -> Void = { ok in if answered { return }; answered = true; completionHandler(ok) }
        if let present = AppDelegate.jsConfirmPresenter { present(message) { respond($0) }; return }
        respond(AppDelegate.jsConfirmValue(AppDelegate.makeConfirmAlert(message).runModal()))
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        var answered = false
        let respond: (String?) -> Void = { s in if answered { return }; answered = true; completionHandler(s) }
        if let present = AppDelegate.jsPromptPresenter { present(prompt, defaultText) { respond($0) }; return }
        let (alert, field) = AppDelegate.makePromptAlert(prompt, defaultText)
        // Split so the read of field.stringValue AFTER dismissal is visibly ordered, not
        // resting on Swift's left-to-right argument evaluation: we want the text the person
        // left in the field, which only exists once runModal() has returned.
        let resp = alert.runModal()
        respond(AppDelegate.jsPromptValue(resp, fieldText: field.stringValue))
    }

    /* 🛑 EVERY EXTERNAL LINK IN KOSMOS OPENED NOTHING IN THIS APP (#1416),
       INCLUDING FIRST RUN'S "Get a key".

       The board's outward links carry `target="_blank"` -- eleven of them,
       counted on web/index.html. WebKit hands a `_blank` navigation to THIS
       method so the host can decide where a new window goes. The method was
       not implemented, and the default is not "open it here": it is to DROP
       the navigation. No window, no in-place load, no error, no log line.

       ⚠️ WHY IT SURVIVED THIS LONG, and it is the part worth keeping: IT
       WORKS PERFECTLY IN A BROWSER. Anyone testing the board on localhost
       clicks the link and watches it open. Only the app a person actually
       runs is affected, so the environment that would reveal the bug is the
       one nobody tests in.

       📌 `NSWorkspace.shared.open` rather than loading it in the board's own
       web view: these are other people's sites (platform.openai.com,
       installkosmos.com). Navigating the board away from itself to reach one
       would strand the person outside Kosmos with no way back -- this window
       has no address bar and no Back button.

       🔑 THE SCHEME GUARD IS NOT DECORATION. A `_blank` is a request made by
       PAGE CONTENT, and `NSWorkspace.open` will act on any scheme the system
       knows, `file:` included. The eleven real links are all https, so the
       guard costs them nothing and closes the general case rather than the
       instances. Refusing is silent to the person by design; the log line is
       what makes it diagnosable.

       Returning nil tells WebKit no new web view was created, which is
       correct: the navigation has been handled somewhere else entirely. */
    /* 🔑 THE SELECTOR IS PINNED, AND THIS LINE IS THE ACTUAL GUARD.
       `WKUIDelegate`'s methods are OPTIONAL @objc requirements, so a method
       with a slightly wrong Swift signature COMPILES CLEANLY and is simply
       never called -- which is indistinguishable from the bug being fixed
       here. Measured, both arms: dropping `windowFeatures` still typechecks
       exit 0 WITHOUT this line, and fails with it, "'@objc' method name
       provides names for 4 arguments, but method has 3 parameters".
       ⇒ Without the pin, the compiler cannot tell a working fix from a
       decorative one. The selector is the SDK's own, from
       WebKit.framework/Headers/WKUIDelegate.h. */
    @objc(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:)
    func webView(_ webView: WKWebView,
                 createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        // kosmos#10049: read and ended here, before any return below, so one pick is one window on every path.
        // The menu's own new window arrives as "other"; a page's form or click arrives as a form or a link (measured),
        // so a pick that opened nothing (a link that goes nowhere) cannot be ridden by what the page asks for next.
        let pickedFromMenu = navigationAction.navigationType == .other
            && ((webView as? KosmosWKWebView)?.personPickedOpenLinkUntil ?? .distantPast) > Date()
        (webView as? KosmosWKWebView)?.personPickedOpenLinkUntil = .distantPast   // one pick, one window
        guard let url = navigationAction.request.url else {
            logLine("createWebViewWith: a target=_blank navigation carried no URL")
            showLinkRefusedAlert(detail:
                "A link on this page had no address behind it, so there was nothing to open.")
            return nil
        }
        let scheme = url.scheme?.lowercased() ?? ""
        guard scheme == "http" || scheme == "https" else {
            logLine("createWebViewWith: refused a non-web scheme, " + scheme)
            showLinkRefusedAlert(detail:
                "Kosmos only opens web links, and this one is a \(scheme) link, so it was not "
                + "opened.\n\n\(url.absoluteString)")
            return nil
        }
        // #4356: on a connect computer, a new window to Kosmos Plus or one of the person's computers
        // opens in this window, as a same-window link would (connectLinkDecision); others go on to
        // the browser as before. A new window is a click or a page's own window.open, so "clicked".
        if computerMode == .connect && connectLinkDecision(for: url, clicked: true) == .inApp {
            logLine("#4356: new window to Kosmos+ opened in the app window: \(url.absoluteString)")
            webView.load(URLRequest(url: url))
            return nil
        }
        // kosmos#10049: only a link the person clicks takes their browser to another port on this computer. A page
        // can ask for a new window with no click (a form it submits itself, a link it "clicks" itself); that is
        // refused, and quietly: nobody pressed anything, so there is nobody to tell. (A page's own window.open to
        // another port on this computer never gets this far while the rules are on the window: they refuse it first.)
        if !AppDelegate.localLoadsAllowedForSelftest, !pickedFromMenu, isOtherLocalLoad(url, board: badgeOrigin),
           !isPersonsClick(linkActivated: navigationAction.navigationType == .linkActivated, buttonNumber: navigationAction.buttonNumber, otherLocal: true) {
            logLine("#10049: refused a new window nobody clicked for, to another port on this computer")
            return nil
        }
        if let opened = AppDelegate.browserOpenForSelftest { opened(url); return nil }
        NSWorkspace.shared.open(url)
        return nil
    }

    /* 🛑 THE REFUSAL SPEAKS, AND THAT IS THE WHOLE POINT OF IT (Baron Draxum,
       reviewing #1416).

       A guard that drops a click SILENTLY is not a safer version of this bug,
       IT IS THIS BUG. The defect being fixed here is "the person clicks and
       nothing happens, with no error and no log line the person can see", and
       a scheme guard whose only output is a log line reproduces that exactly,
       for whoever meets it first.

       ⚠️ Measured today: every link the app can reach is https, so nothing
       hits this path now. That is precisely why it must speak: a branch that
       nothing exercises is one nobody will think to check, and the FIRST
       person to meet it would otherwise meet the original silence.

       📌 The address is in the alert on purpose, so a person who wanted that
       page can still get to it by copying the line, rather than being told
       only that they cannot. */
    private func showLinkRefusedAlert(detail: String) {
        let alert = NSAlert()
        alert.messageText = "Kosmos could not open that link"
        alert.informativeText = detail
        alert.alertStyle = .warning
        alert.addButton(withTitle: "OK")
        alert.runModal()
    }


    // MARK: The app and the board are different processes (kosmos#1042)

    /* 🛑 THERE IS NO SINGLE "VERSION OF KOSMOS", AND THAT IS THE WHOLE CARD.
       Measured by Ice Cream Kitty on the coordinator, 2026-08-26:

         an update           restarts the BOARD and leaves this app running
         a quit-and-reopen   restarts this APP and leaves the board running

       Neither half ever restarts the other, so the two can be, and normally
       are, different versions. Josh spent an hour on it: the page was current,
       the menu bar was a week old, and every version on screen was the BOARD's,
       so nothing he could look at would have told him.

       ⚠️ AND IT IS WHY THIS CANNOT SAY "RELOAD". Reloading updates one half.
       The remedy for a stale app is to quit and open it again, which Kitty also
       measured as a non-event on the coordinator: same mac id, every paired
       device stays paired, nothing to sign in to again. So it is safe advice,
       which is the only reason it is offered here. */
    /* 🔑 THE BUTTONS AS DATA, so a gate can read which one holds Return WITHOUT
       a window server. This file already argues the case at the menu bar: a key
       equivalent is invisible until somebody presses it, so the check has to be
       machine-run. The notice's own buttons were the one thing in this change
       no selftest could reach, because they were built at the use site.
       ⚠️ Kept PURE deliberately. Constructing an NSAlert here would make the
       #1042 gate need a window server, and it would then SKIP on a headless
       build box, which is exactly the property that makes this gate better than
       its sibling. */
    /* #4347: this prompt is now the fallback: shown when the page cannot say whether a restart would lose
       anything, or when something has held the restart for relaunchAskAfter, or (kosmos#9901) a plain hold once the
       Mac has had no input for relaunchHoldUnattendedLimit (with its own wording, and no
       Return key, when something unfinished would be lost). Restart is the default: Josh read the old grey "Quit and Open Again" beside a
       blue "Not Now" as the notice recommending the wrong thing, and a restart that reopens Kosmos is not
       the destructive quit the old Return rule guarded against. */
    static let relaunchButtons: (titles: [String], returnIndex: Int, restartIndex: Int) =
        (["Restart Kosmos", "Not Now"], 0, 0)

    /// The key equivalent for each button, DERIVED from the spec.
    ///
    /// 🛑 THIS FUNCTION EXISTS BECAUSE THE GATE WITHOUT IT COULD NOT FAIL. An
    /// earlier version assigned the key equivalents to hardcoded locals and had
    /// the selftest compare the spec's two indices -- a property of
    /// the tuple literal, not of the alert anyone sees. Measured by mutation:
    /// swapping the two hardcoded assignments makes a reflexive Return QUIT THE
    /// APP, and the gate printed "Return lands on Not Now" and passed. So did
    /// inverting the spec, and so did swapping the two titles. The only mutant
    /// it caught was a degenerate one nobody would write.
    /// ⭐ A check that reads one thing and vouches for another is worse than no
    /// check: it is a reassuring sentence over the defect it names.
    static func relaunchKeyEquivalents(_ spec: (titles: [String], returnIndex: Int, restartIndex: Int),
                                       wordsWaiting: Bool = false) -> [String] {
        /* #4347: when the page says words are waiting, the dialog came because someone typed, so a Return
           meant for a message box must not restart and lose them: no button answers to Return then. */
        spec.titles.indices.map { $0 == spec.returnIndex ? (wordsWaiting ? "" : "\r") : "\u{1b}" }
    }

    /* 🛑 THE QUIT DIALOG'S BUTTONS (#1316). Josh, 2026-08-28: "we also need a
       Cancel here, probably below Close the App... Right now I hit it and if I'm
       like 'Oh crap, I didn't mean to quit the app,' I'm stuck."

       It shipped with ONE button, and `showQuitDialog`'s own comment said the
       second was expected: "when the second button is added, branch here." It
       never was, and the code returned true for ANY dismissal.
       ⚠️ SO ESCAPE QUIT THE APP. Not "Escape did nothing" -- an NSAlert with one
       button returns on Escape too, and every return was read as confirmation.
       The only way out of a dialog about quitting was to quit.

       ⭐ ENTER STAYS ON THE DESTRUCTIVE BUTTON HERE. This dialog only appears
       because the person just pressed Cmd-Q, so Return confirming what they asked
       for is the expected thing, and moving it would silently break the deliberate
       quit that works today.
       ⇒ ESCAPE is what answers Josh's case, and it is the right key for it: he
       hit Cmd-Q, so his hands are already on the keyboard. */
    static let quitButtons: (titles: [String], returnIndex: Int, destructiveIndex: Int, cancelIndex: Int) =
        (["Close the app", "Cancel"], 0, 0, 1)

    /* The key equivalents, DERIVED, for the same reason `relaunchKeyEquivalents`
       exists: hardcoded assignments made the gate unable to fail. A separate
       function rather than a parameter on that one because this alert needs a
       SECOND key (Escape) that the relaunch alert has no button for. */
    static func quitKeyEquivalents(
        _ spec: (titles: [String], returnIndex: Int, destructiveIndex: Int, cancelIndex: Int)
    ) -> [String] {
        spec.titles.indices.map {
            if $0 == spec.cancelIndex { return "\u{1b}" }
            if $0 == spec.returnIndex { return "\r" }
            return ""
        }
    }

    /* 🛑 #1182: "QUIT AND OPEN AGAIN" LOOPS FOREVER WHEN THE BUNDLE IS THE STALE
       THING. Josh, 2026-08-27, on a fresh second macOS user: "I keep hitting Quit
       and Open Again and it just gets caught in a loop: it'll quit, it'll open
       again, and it'll pop up this message again. Eventually I just have to hit
       Not Now, which, as a user, makes me think I'm indicating I don't want to do
       the update."

       The notice above was already honest about this in its comment -- `make_app`
       failing is non-fatal to an install, "which leaves the icon on the old
       version while the board moves on. In that state reopening changes nothing,
       and this notice returns on every launch." THE CODE KNEW. It just kept
       offering the action anyway, because nothing carried the knowledge across
       the relaunch it had just performed.

       🔑 THE ONE FACT THAT SETTLES IT, AND THE APP CAN OBSERVE IT ALONE: if we
       relaunched because of this notice and the replacement came up at the SAME
       version, reopening demonstrably does not work HERE. That is measured on
       this machine, not inferred from a cause we cannot see -- which matters,
       because the three documented causes (a foreign app home, a failed bundle
       build, a TCC denial on /Applications) are indistinguishable from inside the
       app and we must not name one we have not established.

       ⚠️ SO THE SECOND NOTICE PROMISES NOTHING AND OFFERS NO ACTION THAT LOOPS.
       It says what is true, says the person is not losing anything, and stops. */
    enum StaleAdvice: Equatable {
        /// Not behind, or nothing we have a remedy for: the person is told nothing.
        case silent
        /// First time: reopening has not been tried at this version, and it usually works.
        case offerRelaunch
        /// We already reopened at this exact version and came back to it. Reopening
        /// is not the remedy and must not be offered a second time.
        case cannotSelfHeal
    }

    /// The whole #1182 decision, PURE so the headless gate can reach it.
    ///
    /// ⚠️ KEYED ON `mine`, NOT ON A BARE "we relaunched once" FLAG. The board
    /// moving 0.5.88 -> 0.5.89 while this window sits at 0.5.87 is the expected
    /// case, not an edge one, so a flag keyed on `theirs` would re-arm the loop
    /// on every board release. What we learned is about THIS bundle: reopening
    /// did not move `mine`. That stays true whatever the board does next.
    static func staleAdvice(mine: String, theirs: String,
                            relaunchedAt: String?) -> StaleAdvice {
        guard isBehind(mine, theirs) == true else { return .silent }
        return relaunchedAt == mine ? .cannotSelfHeal : .offerRelaunch
    }

    /* ⚠️ A SEPARATE SPEC, NOT A REUSE WITH A SWAPPED TITLE. This notice has NO
       destructive button: nothing here quits, because quitting is the action
       that did not help. `destructiveIndex` is deliberately -1 so that any code
       or gate that reaches for "the button that quits" finds nothing rather than
       finding the wrong one -- the exact failure the sibling spec's own comment
       records, where swapping two titles moved the quit and every index-only
       check still passed.
       🔑 AND THE DISMISS IS NOT "Not Now". That was the whole second half of the
       complaint: it is the only exit and it reads as declining the update. */
    static let cannotSelfHealButtons: (titles: [String], returnIndex: Int, destructiveIndex: Int) =
        (["Keep Working"], 0, -1)

    private var staleAppNoticeShown = false
    /* #1182. The version this app was running when it last relaunched itself onto a newer
       version. Survives the relaunch it describes, which is the
       whole point: the loop is only visible ACROSS a restart, so the one fact
       that breaks it has to outlive the process that learned it.
       ⚠️ UserDefaults, not the diagnostic log. The log is prose for a human to
       read after the fact; this is a value the next launch has to branch on, and
       parsing our own log back would make a sentence load-bearing. */
    private static let relaunchedAtKey = "kosmos.relaunchedAtVersion"
    /// kosmos#10116 review 6: the version that restart was for, so a came-back process refuses that one only, not every later one.
    private static let relaunchedTargetKey = "kosmos.relaunchedTargetVersion"
    private var relaunchedAtVersion: String? {
        get { UserDefaults.standard.string(forKey: Self.relaunchedAtKey) }
        set {
            UserDefaults.standard.set(newValue, forKey: Self.relaunchedAtKey)
            if newValue == nil { UserDefaults.standard.removeObject(forKey: Self.relaunchedTargetKey) }   // kosmos#10116 review 7
        }
    }
    /// The app-AHEAD-of-board case says nothing to the person, so nothing
    /// latches -- and the request repeats on every navigation, so without this
    /// the log line repeated with it, forever, in the app's single diagnostic
    /// file. Logged once, like the notice.
    private var loggedVersionMismatch: String?
    /* 🛑 ONE LINE PER REASON PER LAUNCH, NOT ONE PER NAVIGATION. `didFinish`
       fires on every main-frame navigation -- Cmd-R, the Settings item's
       location.assign, the board's own reloads -- so the check below repeats
       until the notice fires. Logging each quiet exit unlatched would bury the
       diagnostic file under the same sentence. Keyed like
       loggedVersionMismatch above rather than a bare flag, so a DIFFERENT
       reason later still gets its line. */
    private var loggedQuietStaleReasons = Set<String>()
    /// The port the board was resolved to, kept so the #1042 check can ask it
    /// its version after the page loads. Written once, where the install is
    /// resolved; nil until then, and the check simply does not run.
    private var resolvedPort: Int?

    /// This app's own version, from the bundle it was LAUNCHED from.
    /// ⚠️ MEASURED AGAINST THE MECHANISM THAT ACTUALLY HAPPENS, which is not a
    /// plist rewrite. `install/setup.sh` moves the whole bundle aside, moves a
    /// freshly built tree into place, and removes the aside: rename-and-replace.
    /// An earlier version of this comment claimed a measurement against an
    /// in-place rewrite, which is a different filesystem event and proved
    /// nothing about the shipped path. Both are now measured, in a real .app,
    /// in both read orders: `Bundle.main` reports the code actually RUNNING,
    /// never the newer bundle at the same path. That is the whole reason the
    /// comparison below means anything.
    private func runningAppVersion() -> String? {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String
    }

    /// `a.b.c` as integers, or nil when it is not that shape.
    /// 📌 No semver cleverness: a prerelease suffix or a hand-edited value gives
    /// nil, and nil means "differ, direction unknown", which shows nothing. An
    /// invented ordering would produce a confident instruction in the one case
    /// we cannot read.
    private static func versionParts(_ s: String) -> [Int]? {
        /* ⚠️ `omittingEmptySubsequences: false`, AND A DIGITS-ONLY CHECK, because
           the promise above is "nil, never a guess" and the obvious version was
           not keeping it. Measured on the same function: `.0.5.73`, `0..5.73`,
           `0.5.73.` and `0.5.73..` all parsed confidently as [0,5,73] (split
           drops empty pieces by default), and `0.5.-1` parsed as [0,5,-1],
           which then answers BEHIND. A promise a caller relies on has to be
           true for the inputs nobody expects, or it is decoration. */
        let bits = s.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        guard bits.count == 3 else { return nil }
        /* ⚠️ `isNumber` IS THE ONLY CLAUSE THAT DECIDES ANYTHING, and it is here
           alone for that reason. An earlier version also required non-empty and
           ASCII. Both were DEAD, proven by mutation: removing either, or both,
           leaves the selftest fully green, because `omittingEmptySubsequences:
           false` already turns a dotted edge case into four pieces that the
           count guard rejects, and Swift's `Int(String)` already accepts ASCII
           digits only. What `isNumber` catches that `Int` does not is a SIGN:
           `Int("-1")` and `Int("+5")` both succeed, and `0.5.-1` then answered
           BEHIND. Guards nothing can detect the removal of are not protection,
           they are decoration that makes a reader stop looking. */
        guard bits.allSatisfy({ $0.allSatisfy(\.isNumber) }) else { return nil }
        let nums = bits.compactMap { Int($0) }
        return nums.count == 3 ? nums : nil
    }

    /// The hatch's only door in. `private` otherwise: nothing in the product
    /// calls this except the check above.
    static func isBehindForTest(_ mine: String, _ theirs: String) -> Bool? { isBehind(mine, theirs) }

    /* 🛑 THE VERDICT IS THREE-STATE AND THE LOG USED TO BE TWO. `isBehind`
       returns `Bool?` on purpose -- the selftest below has an explicit row for
       it, "a shape we cannot read is UNKNOWN, never a guess" -- and then its
       ONLY caller wrote `== true` and sent both `false` and `nil` down one
       branch, which logged "not the behind case" either way.
       ⚠️ SO THE DIAGNOSTIC CLAIMED A COMPARISON THAT NEVER HAPPENED. A version
       neither side could parse was recorded as a measured not-behind, in the
       one file somebody reads when the notice failed to appear. The care taken
       to preserve UNKNOWN was undone one line after it was computed.
       📌 The BEHAVIOUR is unchanged and deliberately so: both cases still say
       nothing to the person, because we have a measured remedy for neither.
       Only the record of why becomes true.
       🔑 A PURE FUNCTION SO IT CAN BE TESTED. The caller is a URLSession
       callback and no selftest can reach it; this is the part that was wrong,
       and it is now the part that is reachable. Same trick as the hatch above. */
    /* The stale check's quiet exits, said once each.
       🛑 WHY THIS EXISTS AT ALL. #1042's symptom is "the notice did not
       appear", and this function had SIX ways to return having said nothing:
       no readable app version, an unbuildable URL, no answer from the board,
       an answer with no readable version, the versions being equal, and the
       notice already shown. Only the last two are correct silences. The other
       four left no trace, so a person debugging a missing notice could not
       tell WHICH of them happened -- or whether the check had run at all.
       ⚠️ A SILENCE WITH FOUR CAUSES AND ONE APPEARANCE is the same defect the
       fleet spent 2026-08-27 finding in its own instruments, and this one is
       in the product, on the card whose whole difficulty is that it cannot be
       tested on this machine.
       📌 Says the reason, never a remedy. We have no measured fix for any of
       these, and inventing one is the defect the card is about. */
    private func sayQuietStaleReason(_ reason: String) {
        DispatchQueue.main.async {
            guard self.loggedQuietStaleReasons.insert(reason).inserted else { return }
            logLine("stale check said nothing: " + reason)
        }
    }

    static func staleLogSentence(mine: String, theirs: String, verdict: Bool?) -> String {
        if verdict == nil {
            return "version mismatch, app \(mine) board \(theirs), COULD NOT COMPARE the two versions; saying nothing"
        }
        return "version mismatch, app \(mine) board \(theirs), not the behind case; saying nothing"
    }

    private static func isBehind(_ mine: String, _ theirs: String) -> Bool? {
        guard let a = versionParts(mine), let b = versionParts(theirs) else { return nil }
        for (x, y) in zip(a, b) where x != y { return x < y }
        return false
    }

    /* #3996 (Josh, 2026-09-26: "a total number of waiting notifications on the kosmos app icon in
       the dock, like Messages app shows"): the red number on the Dock icon. The board works the
       number out (engine/status.js waitingTotal: needs-you + unread DMs + tasks held for the person;
       unread project messages stay in the app, kosmos#9745) and serves it as counts.waiting on /api/status; this only
       shows it.
       TWO SOURCES, ONE NUMBER. While the page is polling the board (every 5 s) it hands the app its
       counts.waiting (pageSaidWaiting), so the app asks nothing extra of the board's heaviest
       route. When the page has not said anything for 8 s (the window closed, the page hidden or
       reloading), the app's own 10 s timer asks /api/status itself, the stale check's request
       (token header, no cache), so the badge keeps up with the window closed.
       ⚠️ macOS may slow a windowless app's timers (App Nap): with the window closed the badge can
       lag the ten seconds. The tolerance lets macOS batch it rather than skip it. Not measured on a
       served build yet. */
    private func startDockBadge(port: Int) {
        badgeTimer?.invalidate()
        refreshDockBadge(port: port)
        let t = Timer(timeInterval: 10, repeats: true) { [weak self] _ in
            self?.refreshDockBadge(port: port)
        }
        t.tolerance = 2
        RunLoop.main.add(t, forMode: .common)   // keeps counting while a dialog or a menu is open
        badgeTimer = t
    }

    private func refreshDockBadge(port: Int) {
        // 8 s: above the page's 5 s poll, below this timer's 10 s, so a page that went quiet costs one tick at most.
        if let at = lastPageBadgeAt, ProcessInfo.processInfo.systemUptime - at < 8 { return }   // the page is saying it
        guard let url = URL(string: "http://127.0.0.1:\(port)/api/status") else { return }
        var req = URLRequest(url: url)
        if let tok = boardTokenValue() {
            req.setValue(tok, forHTTPHeaderField: "x-kosmos-board-token")
        }
        req.timeoutInterval = 8
        req.cachePolicy = .reloadIgnoringLocalCacheData
        badgeAsked += 1
        let asked = badgeAsked
        URLSession.shared.dataTask(with: req) { [weak self] data, response, _ in
            let code = (response as? HTTPURLResponse)?.statusCode
            /* Answered means a 200 whose body READ as the board's status (round 6): a 200 cut off
               mid-body is a miss like any other, so it cannot skip the three-miss rule. A status
               that read but has no count (an older board) is an answer, and clears the badge. */
            let answered = code == 200 && Self.readsAsStatus(data)
            let label = answered ? Self.badgeLabel(fromStatusJSON: data) : nil
            DispatchQueue.main.async {
                guard let self else { return }
                /* Said once when the read starts failing and once when it recovers, so "the badge never
                   shows" can be told apart from "nothing is waiting" in the app's log. No answer at all
                   is not logged before the first answer (at a cold launch the board is still starting);
                   an answer that is a REFUSAL (a wrong token: 403) is logged at once, with its code. */
                if !answered && !self.badgeReadFailing && (self.badgeEverAnswered || code != nil) {
                    // kosmos#10069: to macOS's log too (fixed words and an HTTP code), so a failing read is not read there as nothing waiting.
                    logToSystem("dock badge: /api/status " + (code.map { "answered \($0)" } ?? "did not answer") + "; the badge clears if it keeps failing")
                }
                if answered && self.badgeReadFailing { logToSystem("dock badge: the board answers again") }
                if answered { self.badgeEverAnswered = true; self.badgeMisses = 0 } else { self.badgeMisses += 1 }
                self.badgeReadFailing = !answered && (self.badgeEverAnswered || code != nil)
                /* One slow answer on a busy board is not a board that is gone: the badge clears only after
                   three misses in a row (about 30 s), and until then the number stands. A board that is
                   really down still clears it, so a stale count never outlives it for long. */
                if answered || self.badgeMisses >= 3 { self.showBadge(label, asked: asked) }
            }
        }.resume()
    }

    /// #6358: the board no longer knows this window's session. Load the board's page again with `?token=` (read from
    /// board.token now, so a rotated token is used), which the board answers with a new session. Not on a connect
    /// computer (it has no local board here), and at most once per signInAgainMinGap. The URL is never logged: it
    /// carries the token.
    private var lastSignInAgainAt: TimeInterval?
    private var signInAgainGaveUp = false
    private var signInsWithoutRead = 0
    /// #6358: a board read that worked (the page's badge post) ends a give-up and the count of fruitless sign-ins.
    func boardAnsweredForSignIn() { signInAgainGaveUp = false; signInsWithoutRead = 0 }
    func pageSaysSignedOut() {
        guard computerMode != .connect, let board = badgeOrigin else { return }
        let now = ProcessInfo.processInfo.systemUptime
        let token = boardTokenValue()   // read once, so the refusal check and the sign-in use the same token
        let refused = signInWasRefused(committedPageURL, board: board, current: token)
        switch signInAgainDecision(now: now, last: lastSignInAgainAt, refused: refused, haveToken: token != nil,
                                   gaveUp: signInAgainGaveUp, triesWithoutRead: signInsWithoutRead) {
        case .stay:
            return
        case .wait:
            logLine("#6358: the page is still signed out; not signing in again within \(Int(signInAgainMinGap))s")
            return
        case .giveUp:
            signInAgainGaveUp = true
            logLine(token == nil ? "#6358: there is no board token to sign in with; showing the could-not-sign-in page"
                    : refused ? "#6358: the board refused the window's sign-in; showing the could-not-sign-in page"
                    : "#6358: \(signInAgainTries) sign-ins brought no board read; showing the could-not-sign-in page")
            if let url = URL(string: "http://\(board.host):\(board.port)/?signin=failed") { webView.load(URLRequest(url: url)) }
            return
        case .signIn:
            break
        }
        lastSignInAgainAt = now   // systemUptime stops while the Mac sleeps: the throttle only ever waits longer
        signInsWithoutRead += 1
        // signInAgainPage keeps the page only on this board's own origin, so the token is never added elsewhere.
        guard boardTokenValue() != nil, let url = tokenizedBoardURL(signInAgainPage(committedPageURL, board: board)) else {
            logLine("#6358: the page is signed out and there is no board token to sign in with; not reloading")
            return
        }
        logLine("#6358: the page is signed out; signing the window in again")
        webView.load(URLRequest(url: url))
    }

    /// Whether a page origin is this app's board (127.0.0.1 on the resolved port), for BadgeMessageProxy.
    // The scheme only resolves WebKit's port 0; it is not part of the trust check (the board is plain http).
    func isBoardOrigin(host: String, port: Int, scheme: String? = nil) -> Bool {
        guard let mine = badgeOrigin else { return false }
        // WebKit reports a URL's default port as 0; read it as the scheme's own (KOSMOS_URL without a port).
        let seen = port == 0 ? Self.defaultPort(scheme) : port
        return host == mine.host && seen == mine.port
    }
    static func defaultPort(_ scheme: String?) -> Int { scheme == "https" ? 443 : 80 }

    /// The page's own count (#3996), handed over by BadgeMessageProxy after every board poll.
    func pageSaidWaiting(_ body: Any) {
        // #4356: the board's page can still post while Connect is stopping it; a connect computer has
        // no waiting count to show.
        guard computerMode != .connect else { return }
        lastPageBadgeAt = ProcessInfo.processInfo.systemUptime
        /* A post is a board read that worked (the page posts only from a poll that succeeded), so the
           app's miss count starts again (round 7): misses from before a stretch the page fed do not
           add up to a later "three in a row". */
        badgeMisses = 0
        boardAnsweredForSignIn()   // #6358: a read that worked proves the window's last sign-in
        if badgeReadFailing { badgeReadFailing = false; logToSystem("dock badge: the board answers again (through the page)") }
        badgeAsked += 1
        showBadge(Self.badgeLabel(fromCount: body), asked: badgeAsked)
    }

    /// Main thread. `asked` orders the answers: one asked earlier never replaces one asked later.
    private func showBadge(_ label: String?, asked: Int) {
        Self.badgesAllowed { allowed in
            DispatchQueue.main.async {
                guard self.computerMode != .connect else { NSApp.dockTile.badgeLabel = nil; self.noteBadgeState("no number (this computer connects to agents on another computer)"); return }
                guard asked >= self.badgeShown else { return }
                self.badgeShown = asked
                let next = allowed ? label : nil
                if NSApp.dockTile.badgeLabel != next { NSApp.dockTile.badgeLabel = next }
                /* kosmos#10069: what the Dock now carries, in macOS's log, once per change, so "the Dock shows no number" can be
                   read on any Mac (log show --predicate 'process == "Kosmos"') without the test log or accessibility access.
                   The label is a whole number or "999+" (badgeLabel); the rest are fixed words. */
                self.noteBadgeState(Self.badgeStateWords(label: label, allowed: allowed))
            }
        }
    }

    /* kosmos#10069: every change of what the Dock carries goes through here, written once per change. Main thread only.
       At most one line per page post (about every 5 s) and only when the state differs, so a count that changes on every
       post is the worst case, a few thousand short lines a day; a steady count writes nothing. */
    private func noteBadgeState(_ state: String) {
        if state != badgeStateLogged { badgeStateLogged = state; logToSystem("dock badge: " + state) }
    }

    /* 🔑 PURE, so --kosmos-app-badge-selftest can drive it (the callers are a URLSession callback
       and a script message no selftest reaches). A whole number above zero is the label; over 999 it
       reads "999+" so the badge stays a badge. Zero, a missing, unreadable or non-number count
       clears it: nil. */
    /// Whether a body is the board's status at all (a JSON object carrying `counts`).
    static func readsAsStatus(_ data: Data?) -> Bool {
        guard let data, let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return obj["counts"] is [String: Any]
    }
    static func badgeLabel(fromStatusJSON data: Data?) -> String? {
        guard let data,
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let counts = obj["counts"] as? [String: Any] else { return nil }
        return badgeLabel(fromCount: counts["waiting"])
    }
    /// kosmos#10069: PURE. The Dock badge's state in fixed words and the count, for macOS's log.
    static func badgeStateWords(label: String?, allowed: Bool) -> String {
        guard let label, label == "999+" || (!label.isEmpty && label.allSatisfy({ $0.isASCII && $0.isNumber })) else { return "no number (nothing waiting, or the board gave no count)" }
        return allowed ? "shows " + label : "hidden, " + label + " waiting (notifications or badges are off for Kosmos in System Settings)"
    }
    static func badgeLabel(fromCount value: Any?) -> String? {
        guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }   // true is an NSNumber too
        let d = n.doubleValue
        guard d.isFinite, d >= 1, d == d.rounded() else { return nil }
        return d > 999 ? "999+" : String(Int(d))
    }

    /* A forward check, not a switch the person can reach today: macOS lists an app under
       Notifications (with its Badges switch) only once it has asked for notification permission,
       and since kosmos#9827 Kosmos asks. Until it has asked this reads .notSupported and the badge shows; after,
       badges turned off there hide it, and so does a refusal of notices (kosmos#10069, below). The in-app off
       switch is Settings > Computer > App icon (#4025): off, the board serves counts.waiting as null
       and the badge clears. UNUserNotificationCenter needs a real bundle, so a bare binary
       (a selftest, the prototype build) skips the question. */
    /* kosmos#10069: PURE. Whether macOS draws a Dock number for Kosmos. The two settings are asked apart: on the fleet Mac
       (0.8.62) macOS refused Kosmos's notifications and the app, asking only badgeSetting, still logged "shows 779";
       read once there, on an earlier version, the Dock itself had no number under that refusal. An app that has never
       asked (status .notDetermined, badge .notSupported) shows it, as it always did. */
    static func badgeAllowed(status: UNAuthorizationStatus, badge: UNNotificationSetting) -> Bool {
        return status != .denied && badge != .disabled
    }
    /// kosmos#10069: PURE. What macOS answered, in fixed words, for its log: which of the two settings hid the number.
    static func badgeAnswerWords(status: UNAuthorizationStatus, badge: UNNotificationSetting) -> String {
        let asked: String
        switch status {
        case .denied: asked = "refused"
        case .notDetermined: asked = "never asked"
        case .authorized: asked = "allowed"
        case .provisional: asked = "allowed quietly"
        default: asked = "in a state this app does not know"
        }
        let drawn: String
        switch badge {
        case .disabled: drawn = "off"
        case .enabled: drawn = "on"
        case .notSupported: drawn = "not supported"
        default: drawn = "in a state this app does not know"
        }
        return "notifications " + asked + ", badges " + drawn
    }
    /* Asked at most every five minutes (the setting almost never changes, and a badge update runs
       every few seconds): the last answer is kept and handed on in between. */
    private static var badgeSettingAnswer: (allowed: Bool, at: TimeInterval)?
    private static var badgeAnswerLogged = ""
    static func badgesAllowed(_ done: @escaping (Bool) -> Void) {
        dispatchPrecondition(condition: .onQueue(.main))   // badgeSettingAnswer is read and written only here
        guard Bundle.main.bundleIdentifier != nil else { done(true); return }
        if let last = badgeSettingAnswer, ProcessInfo.processInfo.systemUptime - last.at < 300 { done(last.allowed); return }
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let allowed = badgeAllowed(status: settings.authorizationStatus, badge: settings.badgeSetting)
            let words = badgeAnswerWords(status: settings.authorizationStatus, badge: settings.badgeSetting)
            DispatchQueue.main.async {
                badgeSettingAnswer = (allowed, ProcessInfo.processInfo.systemUptime)
                if words != badgeAnswerLogged { badgeAnswerLogged = words; logToSystem("dock badge: macOS says " + words) }
            }
            done(allowed)
        }
    }

    /// Ask the board what version it is, once, after the page has loaded.
    private func checkWhetherThisAppIsBehind(port: Int) {
        guard !staleAppNoticeShown else { return }
        // #4356: a connect computer runs no board of its own, so there is nothing here to be behind;
        // a board answering on this port is another install's, and its "restart to update, your
        // agents keep running" would be about agents this computer does not have (review round 18).
        // Belt and braces: switchToConnect clears resolvedPort, which is what keeps this from being
        // called on a connect computer today; this makes a future caller safe too (review round 24).
        guard computerMode != .connect else {
            sayQuietStaleReason("this computer connects to agents on another computer, so there is no board of its own to compare")
            return
        }
        guard let mine = runningAppVersion() else {
            sayQuietStaleReason("this app carries no CFBundleShortVersionString, so there is nothing to compare")
            return
        }
        guard let url = URL(string: "http://127.0.0.1:\(port)/api/status") else {
            sayQuietStaleReason("could not build the status URL for port \(port)")
            return
        }
        var req = URLRequest(url: url)
        // #1946: /api/status is gated on an enforcing board. URLSession.shared uses
        // its own cookie store (not the WKWebView's, which holds the bootstrap
        // cookie), so this probe must carry the token itself or it 403s on every
        // prod board and the stale-app notice can never fire. The header, not a
        // cookie, is the reliable channel across the two stores.
        if let tok = boardTokenValue() {
            req.setValue(tok, forHTTPHeaderField: "x-kosmos-board-token")
        }
        req.timeoutInterval = 8
        req.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
            guard let self else { return }
            guard let data else {
                self.sayQuietStaleReason("the board did not answer /api/status")
                return
            }
            guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let theirs = obj["version"] as? String, !theirs.isEmpty else {
                self.sayQuietStaleReason("the board's answer carried no readable version")
                return
            }
            /* The two CORRECT silences are left silent on purpose: equal
               versions below, and the notice already shown above. Logging a
               non-event is how a diagnostic file stops being read. */
            guard theirs != mine else { return }
            /* ⚠️ ONLY THE DIRECTION WE HAVE A MEASURED REMEDY FOR. A board that
               is BEHIND this app is a real mismatch and we have no verified fix
               for it, so it is logged and the person is told nothing. Inventing
               an instruction for the case we have not measured is how a screen
               starts saying things that are not true, which is the defect this
               card is about. */
            let verdict = Self.isBehind(mine, theirs)
            guard verdict == true else {
                /* ⚠️ ONTO THE MAIN THREAD TO LOG. `logLine` is open, seek, write,
                   close with no lock, and every other one of its ~30 call sites
                   is main-thread. This callback is a URLSession one, so writing
                   here directly made this the file's only concurrent writer to
                   the app's single diagnostic file: the file every other fault
                   would be read from. */
                DispatchQueue.main.async {
                    /* ⚠️ KEYED ON THE PAIR, not a bare flag. A plain latch also
                       silenced every LATER mismatch with a different board
                       version -- and the board restarting into a new version
                       while this app keeps running is this card's own premise,
                       so the second and third are the expected events, not edge
                       cases. The diagnostic file would have frozen on a pair
                       that had stopped being true. */
                    let pair = "\(mine)|\(theirs)"
                    guard self.loggedVersionMismatch != pair else { return }
                    self.loggedVersionMismatch = pair
                    logLine(Self.staleLogSentence(mine: mine, theirs: theirs, verdict: verdict))
                }
                return
            }
            DispatchQueue.main.async {
                guard !self.staleAppNoticeShown else { return }
                self.staleAppNoticeShown = true
                self.offerRelaunch(mine: mine, theirs: theirs)
            }
        }.resume()
    }

    /* #2094: which app to relaunch. The pure core, kept apart from the filesystem
       read so the selftest can drive it without real bundles on disk. Given
       (candidate url, its version-or-nil) pairs and the board's version `theirs`,
       return the FIRST candidate that carries `theirs` or a newer version (#4347) -- the
       fresh installed copy -- or nil when none does. First-match order is deliberate: the caller lists the
       canonical /Applications copy first. An unreadable candidate (version nil) is
       skipped, never chosen. */
    static func pickFresh(_ candidates: [(url: URL, version: String?)], theirs: String) -> URL? {
        /* An exact match anywhere beats a newer copy (#4347): on a shared Mac, another account's newer
           /Applications copy must not win over this account's own bundle that carries exactly `theirs`. */
        if let exact = candidates.first(where: { $0.version == theirs }) { return exact.url }
        for c in candidates {
            guard let v = c.version else { continue }
            if isBehind(theirs, v) == true { return c.url }
        }
        return nil
    }

    /* #2094 / #4347: the installed Kosmos.app that carries the board's version or newer, read
       from each candidate's Info.plist on disk. Reopening the path this process came from while
       it still held the old version is what made a person relaunch more than once. nil: no
       candidate has caught up yet. */
    static func onDiskVersion(_ app: URL) -> String? {
        let plist = app.appendingPathComponent("Contents/Info.plist")
        return NSDictionary(contentsOf: plist)?["CFBundleShortVersionString"] as? String
    }

    static func freshAppURL(theirs: String) -> URL? {
        let candidates = [
            URL(fileURLWithPath: "/Applications/Kosmos.app"),
            URL(fileURLWithPath: NSHomeDirectory() + "/Applications/Kosmos.app"),
            /* #4347: this window's own path last. Read from disk below, so an update that rewrote the
               bundle this process came from is seen as the new version it now holds. */
            Bundle.main.bundleURL,
        ]
        let pairs: [(url: URL, version: String?)] = candidates.map { url in
            guard FileManager.default.fileExists(atPath: url.path) else { return (url, nil) }
            /* #4347: the version ON DISK, never Bundle(url:), which hands back a CACHED Bundle for a
               path this process was launched from and so reports the old version after an update
               rewrote it. Reading the plist file is what lets the relaunch wait for the bundle. */
            return (url, onDiskVersion(url))
        }
        return pickFresh(pairs, theirs: theirs)
    }

    /* #4347: what the window does next after it learns the board is newer. PURE, for the stale selftest.
       Josh: the notice showed on every update, recommended the grey button, and took one or two
       relaunches to stick, because a relaunch could reopen the app before the update had rewritten it. */
    enum RelaunchStep: Equatable {
        /// No app on disk carries the board's version yet, or the page says a restart would lose something.
        case wait
        /// A fresh app is on disk and the page says nothing would be lost: restart with no question.
        case relaunchNow
        /// A fresh app is on disk but the page could not answer (an older page): ask the person.
        case askPerson
        /// The app on disk never caught up: reopening cannot help, say so once.
        case giveUp
    }
    /// What the page said when asked whether a restart would lose anything.
    enum PageSays: Equatable {
        case safe
        /// Something is being sent, typed or attached.
        case wouldLose
        /// The page answered but cannot tell (an older page, or the check itself failed).
        case cannotTell
        /// No answer at all (the page is mid-load or its process is gone): ask again shortly.
        case noReply
        /// Not now, for a reason other than What's New alone: the page answers 'hold'. Wait; kosmos#9901: on a Mac
        /// with no input for relaunchHoldUnattendedLimit, ask once rather than wait for ever.
        case hold
        /// kosmos#9901: the only thing holding is What's New, open in a window the person has not used lately. The app
        /// waits while the person is at the Mac (Kosmos in front, recent input), and otherwise restarts, carrying What's New
        /// over to the new window.
        case holdWhatsNew
    }
    /// What the window asks the page. A page still loading has not defined the function yet, so it
    /// answers "loading" (ask again), not "unknown" (ask the person). The name is pinned against the page's
    /// own assignment by native-app.stale-silences.test.js.
    static let relaunchPageQuestion = "(function(){ if (document.readyState !== 'complete') return 'loading';"
        + " if (typeof window.kosmosSafeToRestart !== 'function') return 'unknown';"
        + " var v = window.kosmosSafeToRestart(); return v === true ? true : v === false ? false : v === 'hold' ? ((typeof window.kosmosRestartHoldWhy === 'function' && window.kosmosRestartHoldWhy() === 'whatsnew') ? 'hold-whatsnew' : 'hold') : 'unknown'; })()"
    /// kosmos#9901: asked just before a restart that cuts an open What's New short; the page keeps it for the new window.
    static let carryWhatsNewQuestion = "(function(){ return (typeof window.kosmosCarryWhatsNew === 'function') ? window.kosmosCarryWhatsNew() : false; })()"
    static let carryWhatsNewKey = "kosmos9901CarriedWhatsNew"
    /// kosmos#9901: the page's answer at the hand-over. `false` means it took the hold back (someone came back or typed);
    /// anything else that is not a What's New the app keeps ('nothing', no answer) restarts without one.
    enum HandOver: Equatable { case kept(String), tookBack, restartWithout }
    static func handOver(_ result: Any?) -> HandOver {
        if let json = carriedWhatsNewJSON(fromPage: result) { return .kept(json) }
        if let n = result as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID(), n.boolValue == false { return .tookBack }
        return .restartWithout
    }
    /// What happens after the hand-over: the page taking the hold back, a person who came back to What's New, or a dialog
    /// of the app's own that opened meanwhile each send it back to waiting; otherwise the restart goes ahead.
    static func afterHandOver(_ answer: HandOver?, cameBack: Bool, dialogOpen: Bool) -> RelaunchStep {
        if answer == .tookBack || cameBack || dialogOpen { return .wait }
        return .relaunchNow
    }
    /// kosmos#9901: what the page handed over, re-checked and re-written so only a version and its highlights are kept.
    static func carriedWhatsNewJSON(fromPage result: Any?) -> String? {
        guard let text = result as? String, text.utf8.count <= 16_384, let data = text.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let version = obj["version"] as? String, version.range(of: #"\A[0-9]+\.[0-9]+\.[0-9]+\z"#, options: .regularExpression) != nil,
              let list = obj["highlights"] as? [[String: Any]], !list.isEmpty, list.count <= 5 else { return nil }
        let kept: [[String: String]] = list.map { h in
            var out: [String: String] = [:]
            for k in ["icon", "title", "line", "badge"] { if let v = h[k] as? String { out[k] = v } }   // badge: kosmos#10681
            return out
        }
        guard kept.allSatisfy({ !($0["title"] ?? "").isEmpty && !($0["line"] ?? "").isEmpty }) else { return nil }   // no empty tiles
        guard let back = try? JSONSerialization.data(withJSONObject: ["version": version, "highlights": kept], options: [.sortedKeys]) else { return nil }
        return String(data: back, encoding: .utf8)
    }
    /// kosmos#9901: the script the new process puts in front of the page, from what an earlier process kept: only when
    /// another process wrote it (a failed restart leaves this one running), and only when read within two hours of being
    /// written. The page then shows it only for that same version.
    static func carriedWhatsNewScript(record: Any?, now: TimeInterval, myPid: Int) -> String? {
        guard let rec = record as? [String: Any], let json = rec["json"] as? String, let at = rec["at"] as? Double,
              let pid = rec["pid"] as? Int, pid != myPid, now - at >= 0, now - at < 2 * 60 * 60,
              carriedWhatsNewJSON(fromPage: json) == json else { return nil }
        let until = Int64((at + 2 * 60 * 60) * 1000)   // the two hours hold on every load of this web view, not only at launch
        // Only on this computer's board (the window loads http://127.0.0.1:<port>), never a page it navigates to.
        return "try { if (location.hostname === '127.0.0.1' && Date.now() < \(until) && sessionStorage.getItem('kosmos-whatsnew-carried-shown') !== '1') window.kosmosWhatsNewCarried = \(json); } catch (e) {}"
    }
    static let relaunchWaitLimit: TimeInterval = 180
    /// With another app in front: how long the whole Mac must have had no input before a silent restart.
    static let relaunchQuietSeconds: TimeInterval = 30
    static func systemIdleSeconds() -> TimeInterval {
        CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!)
    }
    /// How often to look for the new app on disk, then to re-ask the page once it is there.
    static let relaunchPollForApp: TimeInterval = 3
    static let relaunchPollForPage: TimeInterval = 15
    /// After the person was told the app did not update: keep looking for it, less often.
    static let relaunchPollAfterGiveUp: TimeInterval = 30
    /// How long to wait for the page to answer before asking it again.
    static let relaunchPageReplyLimit: TimeInterval = 20
    /// With the new app ready, how long words left in a box hold the restart before the person is asked.
    static let relaunchAskAfter: TimeInterval = 600
    /// kosmos#9901: an open What's New holds the restart only while the person is at the Mac: Kosmos in front and some
    /// input on the Mac within this long. Otherwise the restart goes ahead and What's New is shown again in the new window.
    static let relaunchWhatsNewAttended: TimeInterval = 300   // the page's 30 s rule only decides whether it says What's New
    /* kosmos#9901, 0.8.51 on a fleet Mac: the 0.8.50 window waited on a plain hold for hours on a locked Mac nobody had
       touched for days, What's New open, with no question and one log line. Both the new app's time on disk and the
       Mac's time with no input must reach this before a plain hold becomes the one Restart question (askToRestart). */
    static let relaunchHoldUnattendedLimit: TimeInterval = 2 * 60 * 60
    /* kosmos#9901: the relaunch line is logged when it changes, and once an hour while it stays the same, so a loop that is
       still asking can be told from one that stopped (both used to leave one line and then nothing). */
    static let relaunchLogRepeat: TimeInterval = 60 * 60
    static func relaunchLogDue(line: String, last: String?, lastAt: TimeInterval?, now: TimeInterval) -> Bool {
        guard line == last, let lastAt else { return true }
        return now - lastAt >= relaunchLogRepeat
    }
    static func relaunchStep(freshFound: Bool, waited: TimeInterval, freshFor: TimeInterval,
                             page: PageSays, toldGaveUp: Bool = false, askedBefore: Bool = false,
                             seenFresh: Bool = false, attended: Bool = true, idleFor: TimeInterval) -> RelaunchStep {
        /* Give up only if the new app was never seen: one that was seen and is briefly unreadable (mid-swap) is
           waited for. Once the person has been told, keep looking quietly: a late app still wins. */
        guard freshFound else {
            return (waited >= relaunchWaitLimit && !toldGaveUp && !seenFresh) ? .giveUp : .wait
        }
        switch page {
        case .safe: return .relaunchNow
        case .hold:
            return (!askedBefore && idleFor >= relaunchHoldUnattendedLimit && freshFor >= relaunchHoldUnattendedLimit)
                ? .askPerson : .wait
        // kosmos#9901: never asks; waits only while someone is at the Mac (an unattended Mac used to wait for ever).
        case .holdWhatsNew: return attended ? .wait : .relaunchNow
        // The person is asked at most once: after a Not Now, only the silent restart remains.
        case .cannotTell: return askedBefore ? .wait : .askPerson
        case .wouldLose, .noReply: return (!askedBefore && freshFor >= relaunchAskAfter) ? .askPerson : .wait
        }
    }

    /* kosmos#10116: a connect computer restarts onto an update it has installed only when the person is away from it. The
       #4347 rule above, stricter in three ways: it never asks (the Restart bar is already the question), the whole Mac must
       have had no input for connectRestartIdle whether or not Kosmos is in front (a laptop in use often has another app in
       front), and anything but a page that says "safe" waits: a Kosmos+ page that is not a board (sign-in, the list of
       computers) cannot say, so it waits too. PURE, for the self-test. */
    static let connectRestartIdle: TimeInterval = 120
    static let connectRestartPoll: TimeInterval = 30
    static func connectRestartStep(freshFound: Bool, page: PageSays, idleSeconds: TimeInterval, dialogOpen: Bool,
                                   front: Bool = false, downloading: Bool = false, listening: Bool = false,
                                   busy: Bool = false) -> RelaunchStep {
        /* review 2: with Kosmos in front the person may be reading a long thread without touching anything, so the wait is
           #9901's attended time (5 minutes), not 2; and a download of the app's own is never cut off. */
        let quiet = front ? max(connectRestartIdle, relaunchWhatsNewAttended) : connectRestartIdle
        /* review 3: dictation by the app's own word (an older page may not hold for it). review 4: a call, video or
           presentation (the display held awake, or a microphone in use by any app) is someone here without input. A window
           put away no longer waits: the restart opens it put away (kRelaunchPutAwayEnvKey). */
        guard freshFound, !dialogOpen, !downloading, !listening, !busy, idleSeconds >= quiet else { return .wait }
        return page == .safe ? .relaunchNow : .wait
    }
    /* kosmos#10116: where the new window opens after such a restart, so the person comes back to the conversation they had
       open. Kept only for one of the person's computers (never the sign-in host). The board keeps its place in the query
       (syncUrl: tab, agent, project, task, docs, sec), so only those keys are kept and everything else goes (a sign-in's
       token or boot, #3837); a fragment carrying a ticket goes too. Read by another process within ten minutes, used once. */
    static let connectReturnKeys: Set<String> = ["tab", "agent", "project", "task", "docs", "sec"]
    static let connectReturnKey = "kosmos10116ConnectReturn"
    static func connectReturnURL(_ url: URL?) -> String? {
        guard let url, isKosmosPlusURL(url), url.host?.lowercased() != kosmosPlusSignIn.host,
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        let view = (parts.queryItems ?? []).filter { connectReturnKeys.contains($0.name) && !($0.value ?? "").isEmpty }
        parts.queryItems = view.isEmpty ? nil : view   // review 2: the board's place is in the query; nothing else is kept
        // review 1: a computer-switch ticket rides in the fragment (#kpt=, #8118); a fragment carrying one is not kept.
        if let frag = parts.fragment, frag.range(of: "kpt=", options: .caseInsensitive) != nil { parts.fragment = nil }
        guard let kept = parts.url, isKosmosPlusURL(kept) else { return nil }
        return kept.absoluteString
    }
    static func connectReturnStart(record: Any?, now: TimeInterval, myPid: Int) -> URL? {
        guard let rec = record as? [String: Any], let text = rec["url"] as? String, let at = rec["at"] as? Double,
              let pid = rec["pid"] as? Int, pid != myPid, now - at >= 0, now - at < 10 * 60,
              let url = URL(string: text), connectReturnURL(url) == text else { return nil }
        return url
    }

    private func offerRelaunch(mine: String, theirs: String) {
        // #4356: a status answer that lands after a switch to Connect offers nothing: the dialogs below
        // are about this computer's board and agents, which it no longer runs (review round 25).
        if computerMode == .connect { logLine("stale-app: an answer landed after Connect; nothing offered"); return }
        /* #1182. Reopening was already tried at this exact version and we are
           still here, so it is not the remedy. Say so, offer nothing that loops,
           and do not quit: the person keeps the working window they have. */
        if Self.staleAdvice(mine: mine, theirs: theirs,
                            relaunchedAt: relaunchedAtVersion) == .cannotSelfHeal {
            logLine("relaunch: already reopened at \(mine) and came back to it; "
                    + "reopening is not the remedy, showing the honest notice instead")
            showCannotSelfHeal(mine: mine, theirs: theirs)
            return
        }
        let told = relaunchGaveUpAt == "\(mine)|\(theirs)"
        if told { logLine("relaunch: already told the person about \(mine) -> \(theirs); looking for the new app quietly") }
        lastRelaunchLog = nil   // kosmos#9901: a new loop logs its first answer even if an earlier loop ended on the same one
        stepRelaunch(mine: mine, theirs: theirs, since: ProcessInfo.processInfo.systemUptime, freshSince: nil, toldGaveUp: told, askedBefore: told)
    }

    /// kosmos#9901: why the restart onto a new version is waiting, in words a person's Mac keeps (the unified log), so an
    /// app left on an old version can be explained afterwards. nil unless both versions have the board's a.b.c shape:
    /// only fixed words and those two versions reach the log (#5481).
    static func relaunchLogLine(mine: String, theirs: String, step: RelaunchStep, page: PageSays?, dialogOpen: Bool,
                                macBusy: Bool, carried: Bool? = nil, relaunchFailed: Bool = false) -> String? {
        let shape = #"\A[0-9]+\.[0-9]+\.[0-9]+\z"#
        guard mine.range(of: shape, options: .regularExpression) != nil,
              theirs.range(of: shape, options: .regularExpression) != nil else { return nil }
        let why: String
        if relaunchFailed { why = "the new app did not open; staying on this version" }
        else if dialogOpen { why = "waiting: a dialog of this app's own is open" }
        else if macBusy { why = "waiting: another app is in front and the Mac is in use" }
        else {
            switch page {
            case .none: why = step == .giveUp ? "no app on disk carries the new version" : "waiting: no app on disk carries the new version yet"
            case .some(.safe): why = "the page says nothing would be lost"
            case .some(.wouldLose): why = "the page says something would be lost"
            case .some(.cannotTell): why = "the page cannot tell"
            case .some(.noReply): why = "the page did not answer"
            case .some(.hold): why = "the page says hold (What's New pending, open over something that would be lost, reading aloud, "
                + "or the person just used the window)"
            case .some(.holdWhatsNew): why = step == .wait
                ? (carried == false ? "the page took back What's New's hold at the hand-over" : "What's New is open and the person is at the Mac")
                : carried == true ? "What's New was kept for the new window; restarting"
                : carried == false ? "the page did not hand What's New over; restarting without it"
                : "What's New is open and nobody is at the Mac; restarting, and keeping it for the new window if the page hands it over"
            }
        }
        let next: String
        switch step {
        case .wait: next = "wait"
        case .relaunchNow: next = "restart now"
        case .askPerson: next = "ask the person"
        case .giveUp: next = "give up and tell the person"
        }
        return "#9901: app \(mine), board \(theirs): \(why); next: \(next)"
    }
    /// The last line written and when, so a loop that asks every few seconds writes when its answer changes, and
    /// otherwise once per relaunchLogRepeat.
    private var lastRelaunchLog: String?
    private var lastRelaunchLogAt: TimeInterval?
    /// kosmos#9901: read once per process and removed, so a later start does not show it again; handed to the first web
    /// view only, since a web view built later starts with empty sessionStorage and would show it a second time.
    private var carriedWhatsNewRead = false
    private var carriedWhatsNewSource: String?
    func carriedWhatsNew() -> String? {
        if !carriedWhatsNewRead {
            carriedWhatsNewRead = true
            let rec = UserDefaults.standard.object(forKey: Self.carryWhatsNewKey)
            carriedWhatsNewSource = Self.carriedWhatsNewScript(record: rec, now: Date().timeIntervalSince1970, myPid: Int(getpid()))
            if rec != nil { UserDefaults.standard.removeObject(forKey: Self.carryWhatsNewKey) }
        }
        defer { carriedWhatsNewSource = nil }
        // The test harness's file only (logLine writes nothing on a person's Mac): there, a carry lost this way leaves no trace.
        if carriedWhatsNewSource != nil { logLine("#9901: a What's New kept by the restart that started this app was put in front of the first page") }
        return carriedWhatsNewSource
    }
    /// The one way a restart decision reaches the unified log: the line is always built by relaunchLogLine (fixed words and
    /// two a.b.c versions, #5481), never passed in, so no caller can put other text there.
    private func noteRelaunch(mine: String, theirs: String, step: RelaunchStep, page: PageSays?, dialogOpen: Bool, macBusy: Bool,
                              carried: Bool? = nil, relaunchFailed: Bool = false) {
        let line = Self.relaunchLogLine(mine: mine, theirs: theirs, step: step, page: page, dialogOpen: dialogOpen, macBusy: macBusy,
                                        carried: carried, relaunchFailed: relaunchFailed)
        let now = ProcessInfo.processInfo.systemUptime
        guard let line, Self.relaunchLogDue(line: line, last: lastRelaunchLog, lastAt: lastRelaunchLogAt, now: now) else { return }
        lastRelaunchLog = line
        lastRelaunchLogAt = now
        logToSystem(line)
    }

    private var loggedRelaunchPageError = false
    private static let relaunchGaveUpKey = "kosmos.relaunchGaveUpAt"
    /// #4347: the "mine|theirs" pair for which the wait for a new app timed out and the person was told once.
    private var relaunchGaveUpAt: String? {
        get { UserDefaults.standard.string(forKey: Self.relaunchGaveUpKey) }
        set { UserDefaults.standard.set(newValue, forKey: Self.relaunchGaveUpKey) }
    }

    /// #4347: a dialog, sheet or file picker of the app's own is open.
    private var ownDialogOpen: Bool { NSApp.modalWindow != nil || window?.attachedSheet != nil || openPanelOutstanding }
    /// #4347: silent restarts that failed to open the new window this launch; after the limit the person is told.
    private var silentRelaunchFailures = 0
    static let silentRelaunchFailureLimit = 3

    /// #4347: one step of the wait-then-restart. Re-arms itself until it relaunches, asks, or gives up.
    /// `since` and `freshSince` are systemUptime, which stops while the Mac sleeps, as the poll timers do: a Mac
    /// that slept through an update does not wake up "past the limit" before the install could finish.
    private func stepRelaunch(mine: String, theirs: String, since: TimeInterval, freshSince: TimeInterval?, toldGaveUp: Bool,
                              askedBefore: Bool = false) {
        // #4356: a loop begun on the board's page, before a switch to Connect, stops here: the page is
        // now Kosmos Plus's, it cannot say whether a restart is safe, and "your agents keep running"
        // is not true of a computer that runs none (review round 19).
        guard computerMode != .connect else { logLine("stale-app: stopped, this computer switched to connect"); return }
        /* A dialog, sheet or file picker of the app's own is open: do nothing now and look again later,
           without deciding anything, so no second dialog lands on top of it and no restart closes it. */
        if ownDialogOpen {
            noteRelaunch(mine: mine, theirs: theirs, step: .wait, page: nil, dialogOpen: true, macBusy: false)
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.relaunchPollForPage) { [weak self] in
                self?.stepRelaunch(mine: mine, theirs: theirs, since: since, freshSince: freshSince,
                                   toldGaveUp: toldGaveUp, askedBefore: askedBefore)
            }
            return
        }
        let target = Self.freshAppURL(theirs: theirs)
        let now = ProcessInfo.processInfo.systemUptime
        let waited = now - since
        let freshAt = freshSince ?? (target == nil ? nil : now)
        let freshFor = freshAt.map { now - $0 } ?? 0
        var decided = false
        let decide = { [weak self] (page: PageSays) in
            guard !decided, let self else { return }
            decided = true
            // The same test as `cameBack` after the hand-over below; change both together, or the two disagree and it flaps.
            let idleFor = Self.systemIdleSeconds()
            let attended = NSApp.isActive && idleFor < Self.relaunchWhatsNewAttended
            var step = Self.relaunchStep(freshFound: target != nil, waited: waited, freshFor: freshFor, page: page,
                                         toldGaveUp: toldGaveUp, askedBefore: askedBefore, seenFresh: freshAt != nil,
                                         attended: attended, idleFor: idleFor)
            // A dialog may have opened while the page was answering: never act under it.
            let underDialog = (step == .relaunchNow || step == .askPerson) && self.ownDialogOpen
            if underDialog { step = .wait }
            /* The page only sees activity inside Kosmos. With another app in front, a restart would pull the new
               window in front of what the person is typing there, so it also waits for the whole Mac to be idle. */
            let macBusy = step == .relaunchNow && !NSApp.isActive && Self.systemIdleSeconds() < Self.relaunchQuietSeconds
            if macBusy { step = .wait }
            self.noteRelaunch(mine: mine, theirs: theirs, step: step, page: target == nil ? nil : page,
                              dialogOpen: underDialog, macBusy: macBusy)
            switch step {
            case .wait:
                let again = target != nil ? Self.relaunchPollForPage
                    : (toldGaveUp ? Self.relaunchPollAfterGiveUp : Self.relaunchPollForApp)
                DispatchQueue.main.asyncAfter(deadline: .now() + again) { [weak self] in
                    self?.stepRelaunch(mine: mine, theirs: theirs, since: since, freshSince: freshAt, toldGaveUp: toldGaveUp,
                                       askedBefore: askedBefore)
                }
            case .relaunchNow:
                /* kosmos#9901: What's New was open and was recorded as seen when it opened, so the new window would not show
                   it. The app keeps it for the new process first (carryWhatsNewKey); a page that does not answer in 3 s does
                   not hold the restart, and a dialog of the app's own that opened meanwhile sends it back to waiting. */
                var kept = false   // set by the hand-over below, read when the restart goes ahead
                let go = { [weak self] in
                    guard let self else { return }
                    /* Asked again after the up-to-3 s hand-over (a page that never answered gets here too): a dialog of the
                       app's own, or a person who came back to a What's New hold, sends it back to waiting. */
                    let cameBack = page == .holdWhatsNew && NSApp.isActive && Self.systemIdleSeconds() < Self.relaunchWhatsNewAttended
                    if Self.afterHandOver(nil, cameBack: cameBack, dialogOpen: self.ownDialogOpen) == .wait {
                        // The restart logged as next is called off: say so, or the log's last word is a restart that never came.
                        self.noteRelaunch(mine: mine, theirs: theirs, step: .wait, page: cameBack ? .holdWhatsNew : nil,
                                          dialogOpen: self.ownDialogOpen, macBusy: false)
                        // The kept What's New is for this restart only: a later restart may come after it was closed.
                        UserDefaults.standard.removeObject(forKey: Self.carryWhatsNewKey)
                        DispatchQueue.main.asyncAfter(deadline: .now() + Self.relaunchPollForPage) { [weak self] in
                            self?.stepRelaunch(mine: mine, theirs: theirs, since: since, freshSince: freshAt, toldGaveUp: toldGaveUp,
                                               askedBefore: askedBefore)
                        }
                        return
                    }
                    // Whether What's New went with it, which the decide-time line could not know yet.
                    if page == .holdWhatsNew {
                        self.noteRelaunch(mine: mine, theirs: theirs, step: .relaunchNow, page: .holdWhatsNew, dialogOpen: false,
                                          macBusy: false, carried: kept)
                    }
                    self.relaunch(mine: mine, theirs: theirs, target: target!, waited: waited, asked: false,
                                  askedBefore: askedBefore)
                }
                if page == .holdWhatsNew, let web = self.webView {
                    var went = false
                    let once = { if !went { went = true; go() } }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { once() }
                    web.evaluateJavaScript(Self.carryWhatsNewQuestion) { [weak self] result, _ in
                        DispatchQueue.main.async {
                            guard !went, let self else { return }
                            let answer = Self.handOver(result)
                            if case .kept(let json) = answer {
                                UserDefaults.standard.set(["json": json, "at": Date().timeIntervalSince1970, "pid": Int(getpid())],
                                                          forKey: Self.carryWhatsNewKey)
                                UserDefaults.standard.synchronize()   // on disk before the new process starts and this one exits
                                kept = true
                            } else if Self.afterHandOver(answer, cameBack: false, dialogOpen: false) == .wait {
                                /* The page says What's New is no longer all that holds it (the person came back, or typed): back
                                   to waiting rather than restart over them. Only a page that does not answer is restarted anyway. */
                                went = true
                                self.noteRelaunch(mine: mine, theirs: theirs, step: .wait, page: .holdWhatsNew, dialogOpen: false,
                                                  macBusy: false, carried: false)
                                DispatchQueue.main.asyncAfter(deadline: .now() + Self.relaunchPollForPage) { [weak self] in
                                    self?.stepRelaunch(mine: mine, theirs: theirs, since: since, freshSince: freshAt,
                                                       toldGaveUp: toldGaveUp, askedBefore: askedBefore)
                                }
                                return
                            }
                            once()
                        }
                    }
                } else { go() }
            case .askPerson:
                let restarted = self.askToRestart(mine: mine, theirs: theirs, target: target!, waited: waited,
                                                  wordsWaiting: page != .cannotTell)
                if !restarted {
                    // Not Now: no more questions; the silent restart still happens once the page says safe.
                    DispatchQueue.main.asyncAfter(deadline: .now() + Self.relaunchPollForPage) { [weak self] in
                        self?.stepRelaunch(mine: mine, theirs: theirs, since: since, freshSince: ProcessInfo.processInfo.systemUptime, toldGaveUp: toldGaveUp,
                                           askedBefore: true)
                    }
                }
            case .giveUp:
                logLine("relaunch: \(ISO8601DateFormatter().string(from: Date())) no app on disk reached \(theirs) "
                        + "after \(Int(waited))s; not reopening")
                self.relaunchGaveUpAt = "\(mine)|\(theirs)"
                self.showCannotSelfHeal(mine: mine, theirs: theirs, reopened: false)
                // After this notice, only the silent restart remains: never a second question.
                DispatchQueue.main.asyncAfter(deadline: .now() + Self.relaunchPollAfterGiveUp) { [weak self] in
                    self?.stepRelaunch(mine: mine, theirs: theirs, since: since, freshSince: nil, toldGaveUp: true,
                                       askedBefore: true)
                }
            }
        }
        guard target != nil else { decide(.noReply); return }
        guard let web = webView else { decide(.cannotTell); return }
        let ask = Self.relaunchPageQuestion
        /* A completion WebKit never calls (a crashed page process) would otherwise stop the wait for
           good; this re-asks instead. `decided` makes whichever comes first the only one acted on. */
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.relaunchPageReplyLimit) { decide(.noReply) }
        web.evaluateJavaScript(ask) { [weak self] result, error in
            let page: PageSays
            if let error {
                page = .noReply
                // Once per window, not per poll: a page that keeps failing would bury the diagnostic file.
                if let self, !self.loggedRelaunchPageError {
                    self.loggedRelaunchPageError = true
                    logLine("relaunch: the page did not answer whether a restart is safe: \(error.localizedDescription); asking again")
                }
            }
            else if let b = result as? Bool { page = b ? .safe : .wouldLose }
            else if (result as? String) == "unknown" { page = .cannotTell }
            else if (result as? String) == "loading" { page = .noReply }
            else if (result as? String) == "hold" { page = .hold }
            else if (result as? String) == "hold-whatsnew" { page = .holdWhatsNew }
            else { page = .noReply }
            decide(page)
        }
    }

    /// #4347: when the page cannot say whether a restart is safe, or words have waited in a box for
    /// relaunchAskAfter, or (kosmos#9901) a plain hold once the Mac has had no input for relaunchHoldUnattendedLimit.
    /// Restart is the default (Josh: the recommended action is the blue one).
    @discardableResult
    private func askToRestart(mine: String, theirs: String, target: URL, waited: TimeInterval, wordsWaiting: Bool) -> Bool {
        window?.makeKeyAndOrderFront(nil)
        let alert = NSAlert()
        alert.messageText = "Restart Kosmos to finish updating"
        alert.informativeText = wordsWaiting
            ? "Your agents keep running. Anything unfinished in this window, such as words not sent yet, will be lost, so finish it first if you need it."
            : "Your agents keep running."
        alert.alertStyle = .informational
        let spec = AppDelegate.relaunchButtons
        let keys = AppDelegate.relaunchKeyEquivalents(spec, wordsWaiting: wordsWaiting)
        for (i, title) in spec.titles.enumerated() {
            alert.addButton(withTitle: title).keyEquivalent = keys[i]
        }
        let clicked = alert.runModal().rawValue - NSApplication.ModalResponse.alertFirstButtonReturn.rawValue
        guard clicked == spec.restartIndex else { return false }
        relaunch(mine: mine, theirs: theirs, target: target, waited: waited, asked: true, askedBefore: true)
        return true
    }

    private func relaunch(mine: String, theirs: String, target: URL, waited: TimeInterval, asked: Bool,
                          askedBefore: Bool) {
        logLine("relaunch: \(ISO8601DateFormatter().string(from: Date())) \(mine) -> \(theirs), "
                + "target \(target.path), waited \(Int(waited))s, \(asked ? "person pressed Restart" : "no question asked")")

        /* 🛑 #1182: WRITTEN BEFORE THE RELAUNCH, NOT AFTER IT. There is no after:
           this process calls NSApp.terminate a few lines down, so anything
           recorded "once the replacement is up" is recorded by nobody. If the
           relaunch fails instead, the value is still correct -- we DID try at
           this version. The failure path below clears it again for a silent restart (nothing reopened);
           after a restart the person asked for, it stays, and the next launch says so honestly. */
        relaunchedAtVersion = mine
        UserDefaults.standard.set(theirs, forKey: Self.relaunchedTargetKey)   // kosmos#10116 review 6: which version it was for

        /* 🛑 NEVER QUIT UNTIL THE REPLACEMENT IS ACTUALLY COMING. Terminating
           first and hoping is how a person ends up with no Kosmos at all, which
           is far worse than the stale menu bar this fixes. The new instance is
           launched FIRST, and this one only exits once macOS confirms it. */
        let conf = NSWorkspace.OpenConfiguration()
        /* 🛑 ALWAYS force a new instance -- do NOT try to dedup by activating an
           existing one. The fresh copy and this stale process share a
           CFBundleIdentifier, and LaunchServices keys "already running" on the
           BUNDLE ID, not the path: opening the fresh path with
           createsNewApplicationInstance=false would ACTIVATE this same stale
           instance instead of launching the fresh copy, the completion handler
           would read that as "replacement started" and terminate -- quitting to
           NOTHING. The pile-up Josh saw came from relaunching the SAME stale
           bundle over and over; targeting the FRESH copy (the target stepRelaunch found) already fixes that,
           and the old instance still exits below once the new one is confirmed, so
           this settles to a fresh window (two momentarily if a fresh one was already
           open, and the stale one then exits -- never zero) without the dedup that
           could leave him with none. */
        conf.createsNewApplicationInstance = true
        /* #2124: hand the fresh copy the relaunch handoff so its single-instance guard
           does NOT mistake this deliberate relaunch for a duplicate and defer back to
           this (exiting) instance -- which would quit to nothing. Two channels, either
           suffices: the launch ENVIRONMENT (handed directly to the new process, no disk),
           preserving the current environment and adding the handoff key (the merge below); and a
           token FILE written just below as a fallback. A normal user launch carries neither.
           #6158: before that merge, a restart nobody asked for, made while another app is in front, opens the fresh
           copy without activating it and tells it so with the quiet key (relaunchMayActivate). The quiet key is
           removed first, so it is only ever this restart's answer. */
        let mayActivate = relaunchMayActivate(asked: asked, wasActive: NSApp.isActive)
        conf.activates = mayActivate
        logLine("relaunch: the fresh copy opens " + (mayActivate ? "in front" : "behind the front app, not taking focus (#6158)"))
        // kosmos#10116 review 4: only an unattended connect restart passes a put-away state, and only this once.
        var relaunchEnv = ProcessInfo.processInfo.environment
        relaunchEnv.removeValue(forKey: kRelaunchQuietEnvKey)
        if !mayActivate { relaunchEnv[kRelaunchQuietEnvKey] = "1" }
        relaunchEnv.removeValue(forKey: kRelaunchPutAwayEnvKey)
        if !asked, let away = relaunchPutAway { relaunchEnv[kRelaunchPutAwayEnvKey] = away }
        relaunchPutAway = nil
        conf.environment = relaunchEnv
            .merging([kRelaunchHandoffEnvKey: String(Date().timeIntervalSince1970)]) { _, new in new }
        writeRelaunchHandoffToken()
        // kosmos#10493: the fresh copy starts BEFORE this one quits, and reads this run's record at its launch, so the
        // record is ended here, clean; resumed below if the fresh copy does not start.
        appRun?.quit()
        NSWorkspace.shared.openApplication(at: target, configuration: conf) { app, err in
            DispatchQueue.main.async {
                if app != nil, err == nil {
                    logLine("relaunch: replacement started, this instance is exiting")
                    /* 🛑 THE PERSON HAS ALREADY ANSWERED. `NSApp.terminate` re-enters
                       `applicationShouldTerminate`, which shows the quit dialog unless
                       this flag is set -- so without it the relaunch would hand the
                       person a SECOND, unrelated modal asking whether to close the app, with the replacement's window already on
                       screen behind it. Two windows, one of them modal, over a
                       question they did not ask. The file names this seam at the
                       Cmd-Q site; this call site is the one that did not. */
                    self.isActuallyQuitting = true
                    NSApp.terminate(nil)
                    return
                }
                logLine("relaunch FAILED: \(err?.localizedDescription ?? "no app handle"); staying open")
                self.appRun?.resume()   // kosmos#10493: still running, so the record says so again
                // kosmos#9901: otherwise the unified log's last word is "restart now", and a retry's identical line is dropped.
                let tellsPerson = asked || self.silentRelaunchFailures + 1 >= Self.silentRelaunchFailureLimit   // as decided below
                self.noteRelaunch(mine: mine, theirs: theirs, step: tellsPerson ? .giveUp : .wait, page: nil, dialogOpen: false,
                                  macBusy: false, relaunchFailed: true)
                /* #2124: the fresh copy never launched, so nothing will consume the
                   handoff token, and THIS instance stays open (below). A lingering token
                   would let a manual reopen within its TTL skip the single-instance guard
                   and run as a DUPLICATE alongside this window -- the exact bug #2124
                   fixes. Remove it now, before the blocking modal. The env channel needs
                   no cleanup: it was set only on this failed launch's configuration and
                   never reaches a manual reopen (a new process gets a fresh environment). */
                if let handoffURL = relaunchHandoffURL() {
                    try? FileManager.default.removeItem(at: handoffURL)
                }
                // kosmos#9901: no new process will show the carried What's New, and this window still has it open.
                UserDefaults.standard.removeObject(forKey: Self.carryWhatsNewKey)
                UserDefaults.standard.removeObject(forKey: Self.connectReturnKey)   // kosmos#10116: likewise the page to return to
                /* #4347: nobody asked for a silent restart, so a failure is tried again quietly. Nothing reopened,
                   so the #1182 marker is cleared; after silentRelaunchFailureLimit the person is told, below. */
                if !asked {
                    self.relaunchedAtVersion = nil
                    self.silentRelaunchFailures += 1
                    if self.silentRelaunchFailures < Self.silentRelaunchFailureLimit {
                        /* kosmos#10116 review 1: on a connect computer stepRelaunch stops at once, so the try again is the
                           connect loop's, which asks again whether the person is away and the page safe. */
                        if self.computerMode == .connect { self.startConnectRestart(to: theirs); return }
                        DispatchQueue.main.asyncAfter(deadline: .now() + Self.relaunchPollForPage) {
                            // A failure nobody saw is not a question anybody was asked: carry the real value.
                            self.stepRelaunch(mine: mine, theirs: theirs, since: ProcessInfo.processInfo.systemUptime, freshSince: ProcessInfo.processInfo.systemUptime,
                                              toldGaveUp: false, askedBefore: askedBefore)
                        }
                        return
                    }
                }
                // kosmos#10116 review 3: no loop runs for it now, so the bar stops promising a restart by itself.
                if self.computerMode == .connect, self.installedUpdate == theirs { self.showInstalledOffer(theirs) }
                let f = NSAlert()
                f.messageText = "Kosmos could not open a new window"
                f.informativeText = "This window is still working and still on version \(mine). "
                    + "Quit Kosmos and open it from your Applications folder when you get a moment."
                f.alertStyle = .warning
                f.addButton(withTitle: "OK")
                f.runModal()
            }
        }
    }

    /* 🛑 #1182: THE NOTICE FOR WHEN REOPENING HAS ALREADY BEEN TRIED AND FAILED.
       Three rules, each of them a thing the looping notice got wrong:

       Reached two ways: a relaunch came back at the SAME version (#1182), or no app on disk reached
       the board's version within relaunchWaitLimit (#4347, reopened: false).

       1. IT PROMISES NOTHING. There is no instruction we have measured. Saying "reinstall and it will be fixed"
          would be the screen asserting an outcome it cannot know -- the same
          defect, one step further along.

       2. IT NAMES NO CAUSE. `make_app`'s three documented failure causes are
          indistinguishable from inside this app. A sentence blaming permissions
          would be a guess printed as a finding, and a person acting on the wrong
          one is worse off than a person told plainly that we cannot tell.

       3. IT SAYS WHAT IS NOT BROKEN, because that is the part the person cannot
          see and the part they are actually worried about. Their agents are
          fine; this window is a stale viewer of a board that is up to date.

       ⚠️ AND IT SHOWS ONCE. `staleAppNoticeShown` already latches per launch, but
       the complaint was that the notice "returns on every launch" -- true, because
       every launch is a new process. Once we know reopening cannot fix it, saying
       so again next time is nagging about something the person cannot act on from
       here, so the marker is CLEARED after telling them once and the notice does
       not come back for this version pair. */
    private func showCannotSelfHeal(mine: String, theirs: String, reopened: Bool = true) {
        window?.makeKeyAndOrderFront(nil)
        let alert = NSAlert()
        /* #2101: Josh read the old wording ("This window cannot update itself ...
           Installing Kosmos again is what replaces this window") as hostile -- a
           dead-end. Same facts, calmer framing: it drops the "cannot update / already
           tried / we will stop asking" tone and names ONE reliable action.
           🔑 THE ACTION IS DOWNLOAD, NOT "open from Applications". Reaching here means
           no fresh copy is reachable (freshAppURL nil, or the /Applications copy is itself stale),
           so telling the person to open Applications is telling them to repeat the
           thing that just failed. Downloading the current build always works, which
           is what the design rules above mean by PROMISES NOTHING / NAMES NO CAUSE.
           The window still stops re-asking (relaunchedAtVersion cleared below). */
        alert.messageText = "This window is on an older version of Kosmos"
        alert.informativeText = "It is running version \(mine), and Kosmos is on \(theirs). "
            + (reopened ? "Reopening this window did not move it to the newer version. "
                        : "The Kosmos app on this computer was not updated with it. ")
            + "Your agents kept "
            + "running the whole time, and nothing needs signing in to again. To get the current "
            + "version, download the latest Kosmos from installkosmos.com and open it."
        alert.alertStyle = .informational
        let spec = AppDelegate.cannotSelfHealButtons
        for (i, title) in spec.titles.enumerated() {
            alert.addButton(withTitle: title).keyEquivalent = (i == spec.returnIndex) ? "\r" : ""
        }
        /* 🔑 CLEARED BEFORE THE MODAL, NOT AFTER. `runModal` blocks, and a person
           who force-quits the app while this is on screen would otherwise be told
           the same thing again next launch -- the nagging this exists to end. */
        relaunchedAtVersion = nil
        logLine("relaunch: told the person this window cannot self-update (\(mine) vs \(theirs)); not asking again")
        alert.runModal()
    }

    // MARK: WKNavigationDelegate -- instrumentation only, proves the request
    // actually landed rather than inferring it from process/network state.

    /// kosmos#10448: another computer's page is told which computer the person sits at (homeComputerScript), from the
    /// live address and the live mode. Said at the commit, again when the page has finished loading (after the page's
    /// own script has kept whatever a link carried), and when this computer's mode changes. The page reads it at every
    /// list, so a later telling corrects an earlier reading within one poll.
    private func tellHomeComputer() {
        guard let web = webView,
              let tell = homeComputerScript(page: committedPageURL, board: badgeOrigin, ownPlusHost: ownKosmosPlusHost(), connect: computerMode == .connect)
        else { return }
        web.evaluateJavaScript(tell, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        tellHomeComputer()   // kosmos#10448: after the page's own scripts, so the app's word is the one that stays
        // Blanket-clear, deliberately NOT attributed like the failure side:
        // any finished main-frame navigation means a healthy screen, and a
        // navigation that superseded the reload already disarmed it via its
        // attributed -999. Do not "fix" this into identity-checking.
        lastLoadFailed = false
        recoverOnReloadFailure = false
        reloadNavigation = nil
        boardLoadNavigation = nil
        // kosmos#9827: a notice clicked while this page loaded opens its conversation now, if this is the page that asked.
        if let p = pendingNoticeOpen {
            if ProcessInfo.processInfo.systemUptime - p.at < 60 {
                openFromNotice(session: p.session, origin: p.origin, pageJustLoaded: true)   // opens, or keeps holding
            } else {
                pendingNoticeOpen = nil
            }
        }
        webView.evaluateJavaScript("document.title") { result, _ in
            logLine("PAGE LOADED, document.title=\(result ?? "<nil>")")
        }
        /* #1042: asked after the board has answered, and the NOTICE is shown at
           most once per launch.
           ⚠️ NOT "once", which an earlier version of this comment claimed.
           `didFinish` fires on every main-frame navigation -- Cmd-R, the
           Settings item's location.assign, and the board's own reloads -- so
           the REQUEST repeats until the notice fires. That is cheap next to the
           board's own five-second poll of the same route, and it is stated
           rather than implied because the next reader will trust the sentence
           and not the code. */
        if let port = resolvedPort { checkWhetherThisAppIsBehind(port: port) }
        rememberOrReopenComputer(webView)
    }

    /// kosmos#8118: what a finished load does to the kept host (reopenStep's rows say it all). On another computer's
    /// page it is kept. On this computer's own board, the first load a launch gets asks the page to go back to the
    /// kept computer (after the board has loaded, so a slow or missing remote never holds up this computer's own
    /// start). A later own-board load decides nothing: the board reloads itself (updates, engine restarts), so quit
    /// decides instead (applicationWillTerminate, review 3). Only in run or both: connect forgets, and an unchosen
    /// mode shows the first screen's question. The page decides whether the computer can be opened (computersReopen,
    /// the switcher's own rule) and says why when it cannot.
    private func rememberOrReopenComputer(_ webView: WKWebView) {
        let page = committedPageURL
        let onOwnBoard: Bool = {
            guard let page, let host = page.host else { return false }
            return isBoardOrigin(host: host, port: page.port ?? 0, scheme: page.scheme)
        }()
        let away = isOnAnotherComputer() ? computerToRemember(page, board: badgeOrigin, ownPlusHost: ownKosmosPlusHost()) : nil
        switch reopenStep(mode: computerMode, awayHost: away, onOwnBoard: onOwnBoard, asked: reopenAskedThisLaunch, kept: reopenComputerHost) {
        case .nothing: return
        case .keep(let host):
            reopenOutstanding = false
            reopenLandingDue = false   // kosmos#8125: it landed
            reopenMisses = 0   // review 6: the other computer's page LANDED, so it is reachable; only this resets the count
            if host != reopenComputerHost { reopenComputerHost = host; logLine("#8118: will reopen \(host) at the next launch") }
        case .forget: reopenComputerHost = nil; logLine("#8118: forgot the computer to reopen (the window is home, or this computer connects)")
        case .markAsked: reopenAskedThisLaunch = true
        case .forgetAndMarkAsked: reopenAskedThisLaunch = true; reopenComputerHost = nil; logLine("#8118: forgot a kept computer that is not a plain host")
        case .ask(let host):
            // Review 7: a sign-in page's retry is bounded where the second ask would happen, not when its answer came.
            if reopenRetryUntil != nil, !reopenRetryAllowed(now: Date(), until: reopenRetryUntil) {
                reopenAskedThisLaunch = true
                reopenOutstanding = false
                logLine("#8118: no reopen within \(Int(REOPEN_RETRY_WINDOW_S)) s of the first ask; not asking again this launch")
            } else {
                askPageToReopen(host, webView)
            }
        }
    }

    /// kosmos#8118: the one reopen of a launch. The answer is read only if no page has committed since it was asked
    /// (review 2, 3: a reload tears the page down at the NEW page's commit, before it finishes, so the count is the
    /// commits one, #5167's pageCommits, not finished loads).
    private func askPageToReopen(_ host: String, _ webView: WKWebView) {
        reopenAskedThisLaunch = true
        reopenOutstanding = true
        if reopenRetryUntil == nil { reopenRetryUntil = Date().addingTimeInterval(REOPEN_RETRY_WINDOW_S) }
        let askedOn = pageCommits
        logLine("#8118: asking the page to reopen \(host)")
        webView.callAsyncJavaScript("return (typeof computersReopen === 'function') ? await computersReopen(host) : 'no-page-support'",
                                    arguments: ["host": host], in: nil, in: .page) { [weak self] result in
            guard let self else { return }
            let said: String
            switch result {
            case .success(let v): said = (v as? String) ?? "?"
            case .failure(let e): said = "error"; logLine("#8118: reopen of \(host) could not be asked: \(e.localizedDescription)")
            }
            guard self.pageCommits == askedOn else {
                logLine("#8118: reopen of \(host) answered \(said) from a page that has since been replaced; ignored")
                return
            }
            logLine("#8118: reopen of \(host) answered \(said)")
            let answer = reopenAnswerKeeps(said)
            self.reopenMisses = reopenMissesAfter(answer, self.reopenMisses)
            switch answer {
            case .opening:
                self.reopenLandingDue = true   // kosmos#8125: settled when the other computer's page loads, or a miss at quit
            case .notChecked:
                break   // still outstanding, not counted (this computer could not check)
            case .missed:
                if reopenMissesForget(self.reopenMisses) {
                    self.reopenOutstanding = false
                    if self.reopenComputerHost == host { self.reopenComputerHost = nil }
                    self.reopenMisses = 0
                    logLine("#8118: \(host) missed \(REOPEN_MISS_LIMIT) launches in a row, so it is forgotten")
                }
            case .retryNextBoardLoad:
                // Not the board page proper yet (a sign-in page): ask again at the next board load. Whether that is
                // still soon enough is decided there (the .ask arm, reopenRetryAllowed), review 7.
                self.reopenAskedThisLaunch = false
            case .forget:
                self.reopenOutstanding = false
                if self.reopenComputerHost == host { self.reopenComputerHost = nil }
            }
        }
    }

    // A cancelled navigation (NSURLErrorCancelled, -999) is delivered for
    // benign superseded loads -- a new request starting while one is still in
    // flight, some JS-driven redirects -- and says nothing about the page's
    // health. Counting it as a failure would leave a healthy page flagged,
    // and the next Cmd-R would take the heavy loadBoard() branch and throw
    // away the user's current place in the app (#965 review).
    private func isBenignCancellation(_ error: Error) -> Bool {
        let e = error as NSError
        return e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handleNavigationFailure(navigation, error, stage: "PAGE LOAD FAILED")
    }

    // A crashed WebContent process leaves a blank window with no navigation
    // callback at all; log it so the field case is diagnosable. Cmd-R's
    // reload() branch recovers it (reload relaunches the content process).
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        logLine("WEB CONTENT PROCESS TERMINATED (blank window until reload)")
        voice?.hostCancel("page process ended")   // #4409 (review 3): no page is left to show the mic is on
        committedPageURL = nil   // #5167: no page is on screen to save downloads from
        updateBackHomeItem()   // #6411
    }

    /// #4409 (review 3): a new page (a reload, a navigation) starts with every mic drawn off, so the old page's
    /// listening must end with it. Main-frame commits only reach this delegate method.
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        voice?.hostCancel("new page loaded")
        committedPageURL = webView.backForwardList.currentItem?.url   // #5167: the origin a download must share (moves only at a commit)
        updateBackHomeItem()   // #6411: shown only while the window is on another computer
        tellHomeComputer()   // kosmos#10448: early, so the page's first list can already name the person's own row
        pageCommits += 1   // #5167: an Allow asked before this commit does not count for the new page
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handleNavigationFailure(navigation, error, stage: "PROVISIONAL LOAD FAILED")
    }

    // ONE handler for both failure delegates -- they must never drift apart,
    // or single-press recovery quietly becomes two-press in whichever
    // delegate missed a future edit (#965).
    private func handleNavigationFailure(_ navigation: WKNavigation?, _ error: Error, stage: String) {
        logLine("\(stage): \(error.localizedDescription)")
        // Attribution: is this failure about the user's reload, about the
        // board load this app itself started, or about something else (most
        // often a navigation the reload superseded)? Identity against the
        // tokens the load calls returned answers it. The reload token is
        // always live while the one-shot is armed (the .reload branch
        // disarms immediately when reload() returns no navigation). A nil
        // navigation is treated as not-ours -- the safe direction.
        let isReloadNav = navigation != nil && navigation === reloadNavigation
        let isBoardLoadNav = navigation != nil && navigation === boardLoadNavigation
        if isBenignCancellation(error) {
            // -999 of the reload's OWN navigation means that reload is over,
            // disarm -- a stale one-shot would fire a surprise board restart
            // on some later unrelated failure. -999 of anything ELSE (the
            // navigation the reload just superseded) says nothing about the
            // reload still in flight, so the one-shot stays armed for it.
            if isReloadNav {
                recoverOnReloadFailure = false
                reloadNavigation = nil
            }
            return
        }
        // Flag the page only when this failure says something about what is
        // ON SCREEN: the reload's own navigation, the board load this app
        // started (a recovery load failing over an old committed page must
        // put the next press on the startBoard branch, not the reload
        // no-op), or a failure with no committed page behind it. An
        // unrelated navigation failing over a healthy committed page (a
        // JS-driven fetch of a dead endpoint) must not rob the next Cmd-R
        // of its plain reload -- the same user-cost the -999 carve-out
        // above prevents, for other codes.
        if isReloadNav || isBoardLoadNav || webView.backForwardList.currentItem == nil {
            lastLoadFailed = true
        }
        // #4356: a connect computer whose sign-in did not load would otherwise sit on a blank window.
        // A load our own policy sent to the browser ends as WebKit's "interrupted by policy change"
        // (WebKitErrorDomain 102); that is not Kosmos Plus failing to answer.
        let policyCancel = (error as NSError).domain == "WebKitErrorDomain" && (error as NSError).code == 102
        if computerMode == .connect && !policyCancel && (isBoardLoadNav || webView.backForwardList.currentItem == nil) {
            showStartupFailureAlert(detail: "Kosmos could not reach Kosmos+ (\(kosmosPlusSignIn.host!)). Check this computer's internet connection, then press Cmd-R (View > Reload) to try again.", title: "Kosmos+ did not answer")
            return
        }
        // kosmos#10445: on a computer that runs agents, a failed load of ITS OWN board's page said nothing, so a
        // window left on another computer looked as if the click had done nothing. Only the load loadBoard itself
        // began (isBoardLoadNav), once per attempt; a cancelled or superseded load returned above.
        // Not under KOSMOS_URL (the test path): that address is whatever was given, not this computer's board.
        let testAddress = ProcessInfo.processInfo.environment["KOSMOS_URL"] != nil
        if computerMode != .connect && !policyCancel && isBoardLoadNav && !testAddress {
            logLine("this computer's own board page did not load; saying so (kosmos#10445)")
            showStartupFailureAlert(detail: ownBoardLoadFailedSaid(onAnotherComputer: isOnAnotherComputer()), title: ownBoardNotAnsweringTitle)
            return
        }
        // One-shot fall-through: the user's reload hit a dead page (the
        // board died AFTER a good load, the likeliest field case). Recover
        // on THIS press instead of making them press twice, whichever
        // delegate delivered the failure. Consumed before the retry, so a
        // still-dead board cannot loop.
        if recoverOnReloadFailure && isReloadNav {
            recoverOnReloadFailure = false
            reloadNavigation = nil
            logLine("reload hit a dead page; falling through to loadBoard() once")
            loadBoard()
        }
    }

    // MARK: Reload (#965) -- Cmd-R / View > Reload

    // Two different kinds of "refresh", picked automatically:
    //   - The page is up and merely stale/stuck (a modal, an old screen):
    //     a plain webView.reload() is the browser-chrome behavior Josh
    //     asked for, and keeps the board process untouched.
    //   - Nothing ever loaded, or the last navigation FAILED (the board
    //     died, the install was mid-upgrade, the Mac just woke): reloading
    //     a failed page would only repeat the failure. Re-running
    //     loadBoard() retries the whole resolve-and-start path, so Cmd-R
    //     also RECOVERS a window whose board needs starting -- the actual
    //     "stuck in a spot" from the report, where relaunching the app was
    //     previously the only way out.
    //   - The page LOOKED fine but the board died after it loaded: the
    //     reload() branch runs, its navigation fails, and the provisional-
    //     failure delegate falls through to loadBoard() once -- so that case
    //     too recovers on a single press, not two.
    @objc func reloadBoard(_ sender: Any?) {
        refusedDownloadHosts = []   // #5167: the person's Reload asks again about a computer they refused
        keptUnconfirmed = []   // kosmos#8121 review 3: and checks an always-allowed one again
        checkedVerdict = [:]   // review 5: a verdict left by a question that never asked is not reused later
        // #4356: a connect computer has no board to start, so Reload reloads the page it is on, or
        // goes back to sign-in when there is none or the last load failed.
        if computerMode == .connect {
            if webView.backForwardList.currentItem == nil || lastLoadFailed { loadConnect() } else { webView.reload() }
            return
        }
        boardRecoveryIsUserInitiated = true
        // backForwardList.currentItem, not webView.url: the url is non-nil
        // during an UNCOMMITTED provisional load too, where reload() is a
        // documented no-op -- a press in that window would silently do
        // nothing. A committed page is what "reload" means.
        let committed = webView.backForwardList.currentItem != nil
        switch reloadDecision(startInFlight: boardStartInFlight,
                              hasCommittedPage: committed,
                              lastLoadFailed: lastLoadFailed) {
        case .ignore:
            // Dropped, not queued, by design: the in-flight start will end in
            // a load or an alert either way, and a queued second start could
            // only duplicate it. The beep is the user-visible half -- the
            // press registered, something is already happening -- without
            // which a slow boot makes Cmd-R look broken, the very complaint
            // this feature answers.
            NSSound.beep()
            logLine("reload: ignored, a board start is already in flight")
        case .reload:
            logLine("reload: webView.reload() of \(webView.url.map(urlForLog) ?? "<committed page>")")   // #6358: never the token
            recoverOnReloadFailure = true
            reloadNavigation = webView.reload()
            if reloadNavigation == nil {
                // reload() declined -- no navigation started, so there is
                // nothing to attribute and the one-shot must not survive to
                // claim some later unrelated failure. Effectively
                // unreachable (a committed page was verified by the check
                // just above, on this same runloop turn), but if it ever
                // happens the press must still DO something, so fall through
                // to the full path rather than dying silently.
                recoverOnReloadFailure = false
                logLine("reload: webView.reload() returned no navigation; falling through to loadBoard()")
                loadBoard()
            }
        case .startBoard:
            logLine("reload: no healthy page (committed=\(committed), lastLoadFailed=\(lastLoadFailed)), re-running loadBoard()")
            loadBoard()
        }
    }

    // MARK: Window-close vs. quit -- the one seam

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if QuitBehavior.closingWindowQuits {
            // Closing the window IS quitting in this mode: run the same
            // quit-confirmation path as Cmd-Q, don't just let it close.
            logLine("windowShouldClose: closingWindowQuits=true, routing to quit")
            NSApp.terminate(nil) // enters applicationShouldTerminate, the one seam
            return false // that call decides; never let AppKit close it directly
        }
        // Stay-running mode: hide, don't destroy. The board and every agent
        // are completely untouched -- this app has no say over them either
        // way, but the point of hiding rather than closing is that re-showing
        // the window later doesn't need to reload or re-authenticate anything.
        logLine("windowShouldClose: hiding (stay-running mode)")
        windowClosedByPerson = true   // kosmos#10116 review 6
        voice?.hostCancel("window hidden")   // #4409: a hidden window never leaves the mic on
        window.orderOut(nil)
        return false
    }

    /// kosmos#10116 review 6: the window was closed (kept running) and has not been shown since.
    private var windowClosedByPerson = false
    func windowDidBecomeKey(_ notification: Notification) { windowClosedByPerson = false; askOwedNoticePermission() }
    func windowDidChangeOcclusionState(_ notification: Notification) {
        if let w = notification.object as? NSWindow, w.occlusionState.contains(.visible) { windowClosedByPerson = false }
    }

    // #4409: minimised is out of sight too.
    func windowDidMiniaturize(_ notification: Notification) {
        voice?.hostCancel("window minimised")
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows {
            logLine("applicationShouldHandleReopen: re-showing hidden window")
            window.makeKeyAndOrderFront(nil)
        }
        return true
    }

    /// kosmos#8118 (Josh: "If I quit or restart the app ... persisting ... to the agents I was looking at"): what the
    /// window shows at quit decides what the next launch reopens (quitKeeps): on another computer, that computer; at
    /// home by choice, nothing; at home with a reopen outstanding or no page on screen, what was kept (review 4). Every
    /// normal way out ends here (Cmd-Q, the menu, the Dock, an update's relaunch); a crash writes nothing, so the last
    /// computer kept at a page load stands. Only in run or both, as the reopen. An update's relaunch starts the new
    /// copy before this runs, so that copy can read the value before this write (review 4 NIT): the same host in the
    /// common case.
    func applicationWillTerminate(_ notification: Notification) {
        // kosmos#10493: first, in every computer mode: this quit is clean. A duplicate that deferred never started one.
        appRun?.quit()
        guard computerMode == .run || computerMode == .both else { return }
        let away = isOnAnotherComputer() ? computerToRemember(committedPageURL, board: badgeOrigin, ownPlusHost: ownKosmosPlusHost()) : nil
        // kosmos#8125: a switch this launch started that never landed is a miss, so the limit applies to it too. A window
        // already on another computer has landed, even if that page has not finished loading (review 1: a quit between
        // its commit and its finish is not a miss), and with no computer kept there is nothing to count against.
        let neverLanded = reopenLandingDue && away == nil && reopenComputerHost != nil
        reopenLandingDue = false
        reopenMisses = quitMissesAfter(prior: reopenMisses, landingDue: neverLanded)
        if neverLanded, reopenMissesForget(reopenMisses), let gone = reopenComputerHost {
            reopenComputerHost = nil
            reopenOutstanding = false
            reopenMisses = 0
            logLine("#8125: the switch to \(gone) never landed, \(REOPEN_MISS_LIMIT) launches in a row, so it is forgotten")
        }
        let host = quitKeeps(awayHost: away, hasPage: committedPageURL != nil, reopenOutstanding: reopenOutstanding, kept: reopenComputerHost)
        if host != reopenComputerHost {
            if host != nil { reopenMisses = 0 }   // review 7: a different computer starts its own count
            reopenComputerHost = host
            logLine(host.map { "#8118: quitting on \($0), so the next launch reopens it" } ?? "#8118: quitting at home, so the next launch opens here")
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // Only relevant if AppKit itself ever closes the window without going
        // through windowShouldClose (it always goes through windowShouldClose
        // for a user-initiated close, so this is a backstop, not the main path).
        return QuitBehavior.closingWindowQuits
    }

    // MARK: Quit -- Cmd-Q, the app menu's Quit item, and Dock "Quit" all land here

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if isActuallyQuitting {
            logLine("applicationShouldTerminate: already confirmed, terminateNow")
            return .terminateNow
        }
        // #4356: "Your agents keep running" is false on a computer that runs none.
        if computerMode == .connect {
            logLine("applicationShouldTerminate: connect computer, no agents here, terminateNow")
            return .terminateNow
        }
        logLine("applicationShouldTerminate: showing quit dialog")
        // NSAlert.runModal() is synchronous, so this blocks the call and
        // returns the real decision directly -- no need for the async
        // reply(toApplicationShouldTerminate:) pattern, and (bug fixed while
        // adding this logging) NOT a second NSApp.terminate() call, which
        // would just re-enter this method rather than complete the
        // in-progress .terminateLater the AppKit docs describe for the
        // async path.
        return showQuitDialog() ? .terminateNow : .terminateCancel
    }

    // MARK: The quit dialog, Mona Lisa's spec verbatim (24 Aug 20:50)
    //
    // Title: "Your agents keep running"
    // Sentence: "Quitting closes this window. Your agents keep working in
    // the background, and Kosmos is still in your Applications folder when
    // you want it back."
    // Buttons: "Close the app" (default, Enter) -- and, once fleet-stop
    // exists in the engine, "Close the app and stop every agent". THAT
    // SECOND BUTTON CANNOT SHIP YET (her spec: it would stop less than it
    // says), so this ships with the first button only.
    //
    // Returns true if the app should actually terminate.
    private func showQuitDialog() -> Bool {
        let alert = NSAlert()
        alert.messageText = "Your agents keep running"
        alert.informativeText = "Quitting closes this window. Your agents keep working in the background, and Kosmos is still in your Applications folder when you want it back."
        alert.alertStyle = .informational
        let spec = AppDelegate.quitButtons
        let keys = AppDelegate.quitKeyEquivalents(spec)
        for (i, title) in spec.titles.enumerated() {
            alert.addButton(withTitle: title).keyEquivalent = keys[i]
        }
        /* ⚠️ THE ACCEPT BRANCH IS DERIVED, not a literal `.alertFirstButtonReturn`,
           the same discipline the relaunch alert states: with the literal,
           swapping the two TITLES inverts the product silently and the person
           pressing Cancel gets the quit. The button that quits is the one at
           destructiveIndex, by definition, and that is what is asked. */
        let clicked = alert.runModal().rawValue - NSApplication.ModalResponse.alertFirstButtonReturn.rawValue
        guard clicked == spec.destructiveIndex else {
            logLine("showQuitDialog: cancelled, the window stays open")
            return false
        }
        logLine("showQuitDialog: confirmed quit")
        isActuallyQuitting = true
        return true
    }

    // MARK: Menu

    /**
     ⚠️ THIS USED TO BE SIX SHORTCUTS AND THAT WAS THE WHOLE APP: Quit, Cut,
     Copy, Paste, Select All, Reload. Not six that worked out of a longer list
     -- six declared, in one function, and nothing else anywhere in the binary.
     So ⌘H did nothing, ⌘M did nothing, ⌘W did nothing, ⌘, did nothing, and
     ⌘Z did nothing in an app people type paragraphs of agent instructions
     into. Josh hit two of them in a row on 2026-08-26 and asked for "the most
     basic generic set of app features that have to exist" (#994).

     📌 CONSTRUCTED, NOT ASSIGNED, so it can be inspected without a window
     server: `--kosmos-app-menu-selftest` walks what this returns and prints
     it, and a release check diffs that against the expected table. The whole
     reason this card exists is that a nearly-empty menu bar is invisible
     until somebody presses a key, so the gate has to be machine-run.

     ⚠️ Most items here are AppKit-supplied ACTIONS with no code of ours
     behind them -- the item is only what carries the key equivalent. FOUR
     rows are not like that and each is flagged where it lives:
       · Reload   -- ours (#965), explicit target
       · Settings -- ours, drives the web page (see openSettings below)
       · Close    -- routes into OUR windowShouldClose, not AppKit's default
       · Undo/Redo -- reach the window's undo manager, and can be present and
                      inert; only a headed press settles them
     An earlier version of this paragraph named two, which would send a reader
     past exactly the rows the rest of this file says to check.
     */
    static func makeMainMenu(reloadTarget: AnyObject?, settingsTarget: AnyObject?) -> NSMenu {
        let mainMenu = NSMenu()

        // ── Kosmos ────────────────────────────────────────────────────────
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        // Titled "Kosmos" for the SELFTEST's benefit, not the screen's: AppKit
        // draws the application menu using the bundle name and ignores this
        // string, but an untitled menu dumps as `menu:` and a gate cannot diff
        // a blank name.
        let appMenu = NSMenu(title: "Kosmos")
        appMenuItem.submenu = appMenu
        /* About shows the bundle's CFBundleShortVersionString.
           📌 IT IS THE SAME NUMBER THE FOOTER SHOWS, and an earlier version
           of this comment said otherwise. Traced: install/setup.sh reads
           `app/package.json` `.version` into CFBundleShortVersionString, and
           tools/build-kosmos-bundle.sh reads the SAME field to substitute
           __KOSMOS_VERSION__ into web/index.html. `make_app` runs on every
           install, and the in-app update re-runs setup.sh, so it runs then
           too.
           ⚠️ SO A MISMATCH IS A DEFECT, NOT A SECOND QUESTION. The old
           comment told the next maintainer not to "fix" one, which would
           have suppressed the only signal that a make_app failed and left
           the previous bundle in place. If these two ever disagree, that
           IS the bug. */
        appMenu.addItem(withTitle: "About Kosmos",
                        action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
                        keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        let settingsItem = NSMenuItem(title: "Settings…",
                                      action: #selector(AppDelegate.openSettings(_:)),
                                      keyEquivalent: ",")
        settingsItem.target = settingsTarget
        appMenu.addItem(settingsItem)
        /* #4356: a computer that connects to agents elsewhere switches back here, not in Settings,
           whose page is the other computer's. Hidden unless this computer connects
           (AppDelegate.updateRunAgentsItem); the selftest lists hidden items too. */
        let runAgentsItem = NSMenuItem(title: "Run agents on this computer",
                                       action: #selector(AppDelegate.runAgentsHere(_:)),
                                       keyEquivalent: "")
        runAgentsItem.target = settingsTarget
        runAgentsItem.isHidden = true
        appMenu.addItem(runAgentsItem)
        /* #4382: on a connect computer with updates off, the offer of a newer version ("Update Kosmos
           to X", showUpdateOffer sets the title). Hidden otherwise; a board shows its own offer. */
        let updateItem = NSMenuItem(title: "Update Kosmos",
                                    action: #selector(AppDelegate.updateKosmosNow(_:)),
                                    keyEquivalent: "")
        updateItem.target = settingsTarget
        updateItem.isHidden = true
        appMenu.addItem(updateItem)
        /* kosmos#8121: the undo for Always Allow, named in the Allow question itself. Always shown: it is where a person
           who wonders whether they said yes can make sure they did not. */
        let forgetItem = NSMenuItem(title: "Forget Always-Allowed Computers",
                                    action: #selector(AppDelegate.forgetAlwaysAllowedComputers(_:)),
                                    keyEquivalent: "")
        forgetItem.target = settingsTarget
        appMenu.addItem(forgetItem)
        appMenu.addItem(NSMenuItem.separator())
        let servicesItem = NSMenuItem(title: "Services", action: nil, keyEquivalent: "")
        let servicesMenu = NSMenu(title: "Services")
        servicesItem.submenu = servicesMenu
        appMenu.addItem(servicesItem)
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Hide Kosmos",
                        action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        let hideOthers = NSMenuItem(title: "Hide Others",
                                    action: #selector(NSApplication.hideOtherApplications(_:)),
                                    keyEquivalent: "h")
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(hideOthers)
        appMenu.addItem(withTitle: "Show All",
                        action: #selector(NSApplication.unhideAllApplications(_:)), keyEquivalent: "")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit Kosmos",
                        action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        // ── Edit ──────────────────────────────────────────────────────────
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "Edit")
        editMenuItem.submenu = editMenu
        /* ⚠️ UNDO IS THE ONE ROW HERE THAT IS NOT A FORMALITY, and it is the
           one Mona Lisa said to fix first if only one got fixed: this is an
           app people type agent instructions and project descriptions into,
           and none of those fields could be undone.
           📌 There is no `NSText.undo:`. Undo inside a WKWebView comes from
           the WEB CONTENT's own undo manager, so these two are deliberately
           nil-targeted and travel the responder chain to the web view.
           🛑 A MENU ITEM THAT EXISTS IS NOT A MENU ITEM THAT WORKS, AND THERE
           IS NO SAFETY NET HERE. An earlier comment claimed that if nothing
           implemented `undo:` AppKit would grey the item out, so an inert Undo
           would at least be visible. MEASURED, and it is false:
           `WKWebView.instancesRespond(to: "undo:")` is FALSE while
           `NSWindow.instancesRespond(to: "undo:")` is TRUE. So the action
           always finds an implementor, the item never greys on that account,
           and its enabled state is driven by whichever undo manager the window
           returns. ⇒ These two rows can only be settled by a headed press. */
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        let redoItem = NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "z")
        redoItem.keyEquivalentModifierMask = [.command, .shift]
        editMenu.addItem(redoItem)
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

        // ── View ──────────────────────────────────────────────────────────
        // #965: standard macOS menu order puts View after Edit. The item
        // targets the delegate explicitly rather than relying on the
        // responder chain, so Reload works even when focus is inside the
        // web view (WKWebView swallows nil-targeted actions it doesn't
        // recognize on some macOS versions).
        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "View")
        viewMenuItem.submenu = viewMenu
        let reloadItem = NSMenuItem(title: "Reload",
                                    action: #selector(AppDelegate.reloadBoard(_:)), keyEquivalent: "r")
        reloadItem.target = reloadTarget
        viewMenu.addItem(reloadItem)
        /* #6411: since #6406 the window can show another computer, and the only way home was that computer's own
           switcher (to this computer's Kosmos+ address, a sign-in there once) or quitting. Shown only while the
           window is on another computer (updateBackHomeItem); hidden from the start, so a window on this computer
           never offers it. A hidden item's key equivalent is ignored (NSMenuItem.h), so the shortcut works exactly
           while the item shows; the action still checks again, in case what it was shown for has changed since. */
        let homeItem = NSMenuItem(title: "Back to This Computer",
                                  action: #selector(AppDelegate.backToThisComputer(_:)), keyEquivalent: "h")
        homeItem.keyEquivalentModifierMask = [.command, .shift]
        homeItem.target = reloadTarget
        homeItem.isHidden = true
        viewMenu.addItem(homeItem)

        // ── Window ────────────────────────────────────────────────────────
        let windowMenuItem = NSMenuItem()
        mainMenu.addItem(windowMenuItem)
        let windowMenu = NSMenu(title: "Window")
        windowMenuItem.submenu = windowMenu
        windowMenu.addItem(withTitle: "Minimize",
                           action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "Zoom",
                           action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        /* ⌘W goes through `performClose:`, which fires `windowShouldClose` --
           the SAME path the red button takes. That is deliberate: this app
           deliberately distinguishes closing the window from quitting
           (QuitBehavior.closingWindowQuits), and routing ⌘W anywhere else
           would give the keyboard a different meaning from the button. */
        windowMenu.addItem(withTitle: "Close",
                           action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        windowMenu.addItem(NSMenuItem.separator())
        /* ⚠️ A WAY BACK, because this branch just added a way out.
           `Close` orders the window out rather than quitting, and an
           ordered-out window leaves AppKit's window list -- so after ⌘W the
           Window menu is empty and offers no route back. Recovery existed
           (clicking the Dock icon, and now ⌘,) but neither is IN the menu
           bar, and a Mac user who has just been given a Window menu will
           look there. The behaviour is not new; the reflexive keyboard route
           to it is, which is what makes the gap reachable. */
        let showItem = NSMenuItem(title: "Kosmos",
                                  action: #selector(AppDelegate.showBoardWindow(_:)), keyEquivalent: "0")
        showItem.target = reloadTarget
        windowMenu.addItem(showItem)
        windowMenu.addItem(NSMenuItem.separator())
        windowMenu.addItem(withTitle: "Bring All to Front",
                           action: #selector(NSApplication.arrangeInFront(_:)), keyEquivalent: "")

        return mainMenu
    }

    private func buildMenu() {
        let mainMenu = AppDelegate.makeMainMenu(reloadTarget: self, settingsTarget: self)
        NSApp.mainMenu = mainMenu
        // Handed to AppKit by ROLE, not by title: it fills the Services
        // submenu and adds the window list, and it finds them by these
        // properties rather than by looking for a menu called "Window".
        if let appSub = mainMenu.items.first?.submenu {
            NSApp.servicesMenu = appSub.items.first(where: { $0.title == "Services" })?.submenu
        }
        NSApp.windowsMenu = mainMenu.items.first(where: { $0.submenu?.title == "Window" })?.submenu
        updateRunAgentsItem()
    }

    /**
     ⌘, opens Kosmos's own Settings, which lives in the WEB app, so this is
     not an AppKit action and there is no standard one to borrow.

     ⚠️ IT MUST NOT DISCARD A DRAFT. The obvious implementation -- navigate to
     `/?tab=settings` -- would throw away whatever the person had typed into
     an instructions or description field, and this app is full of them. So it
     asks the PAGE to switch tabs in place first (the same function the tabs
     themselves call) and only navigates when that function is not there,
     which would mean the page is an older build than this binary.
     */
    /* The counterpart to Close. Same call `applicationShouldHandleReopen`
       makes when the Dock icon is clicked, so there is one way to bring the
       window back and the menu item is not a second implementation of it. */
    @objc func showBoardWindow(_ sender: Any?) {
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc func openSettings(_ sender: Any?) {
        // #4356: hidden on a connect computer (updateRunAgentsItem), and refused here too, in case its
        // Cmd-, still fires: the page's Settings there are the OTHER computer's.
        guard computerMode != .connect else { NSSound.beep(); return }
        /* #6411: since #6406 a run or both Mac can show ANOTHER computer in this window, and its Settings tab is
           that computer's while this menu reads as this computer's. Refused the same way unless the window is on this
           computer: its own board, or its own Kosmos+ address (where the other computer's switcher sends a person
           back). Before the first page commits there is no page to drive, so that refuses too. The refusal comes
           before the window is brought forward: a hidden window stays hidden and beeps. */
        guard isOwnSettingsPage(committedPageURL, board: badgeOrigin, ownPlusHost: ownKosmosPlusHost()) else {
            NSSound.beep(); logLine("openSettings: refused, the window is not on this computer"); return
        }
        /* ⚠️ THE WINDOW MAY BE HIDDEN. ⌘W (new on this branch) routes through
           `windowShouldClose`, which orders the window out and returns false --
           the app keeps running with no window on screen. Switching a tab on an
           invisible window and reporting success is the "looks answered and is
           not" failure this menu bar exists to remove. */
        window.makeKeyAndOrderFront(nil)
        /* 🛑 THE `try` IS AROUND THE LOOKUP ONLY, NOT THE CALL.
           An earlier version wrapped `showTab('settings')` itself, so ANY
           exception thrown INSIDE showTab -- it reaches a dozen elements by id
           on a partly-painted page -- fell through to the navigation and threw
           away whatever the person had typed into an instructions field. That
           is the exact harm the fallback's own comment claims to avoid. Now a
           throw from showTab propagates and is REPORTED; only a genuinely
           missing function navigates. */
        /* 🛑 CLICK THE REAL CONTROL, DO NOT CALL showTab DIRECTLY.
           An earlier version called `showTab('settings')` and its comment
           claimed that was "the same function the tabs themselves call". The
           FUNCTION is the same; the CALL is not. The page's own tab handler
           does `WATCH += 1; topLevelReset(tab); showTab(tab); … burgerClose()`,
           and two of those matter here:

           · `WATCH` is the page's "the person walked away" token. index.html
             carries a comment recording that this exact omission already
             shipped once: leaving a panel without bumping it left the page
             polling /api/status every two seconds and repainting a hidden
             panel. Pressing ⌘, mid-agent-creation would reintroduce that
             through a new door the existing guard does not cover.
           · `burgerClose()` -- on the narrow layout the burger nav otherwise
             stays open over the Settings screen.

           The page states the rule itself: go through the real control "so
           aria-selected, WATCH, and everything else a tab change means stay
           in the one place that owns them."

           📌 GRADED, MOST-CORRECT FIRST. The control is absent during
           first-run, where `showTab` is still the honest second choice; the
           navigation is last because it is the only one that can discard
           typed text. */
        let js = """
        (function () {
          try {
            var tab = document.querySelector('.tab[data-tab="settings"]');
            if (tab) { tab.click(); return 'clicked'; }
          } catch (e) { /* fall to the next rung */ }
          var fn = null;
          try { fn = (typeof showTab === 'function') ? showTab : null; } catch (e) { fn = null; }
          if (fn) { fn('settings'); return 'in-place'; }
          location.assign('/?tab=settings');
          return 'navigated';
        })()
        """
        // logLine is a free function in this file, not a method: no `self`,
        // and so no capture list is needed either.
        webView.evaluateJavaScript(js) { result, error in
            if let error = error {
                /* ⚠️ NOT ONLY logLine. In a shipped install the log path
                   (/tmp/kosmos-app-test/app.log) does not exist and
                   FileManager.createFile fails, so a log-only failure is
                   invisible to the person AND to field diagnostics -- ⌘,
                   would silently do nothing on a window that never loaded
                   (about:blank after a startup-failure alert). The item is
                   enabled because THIS delegate implements the action, so it
                   never greys to warn anyone -- not the responder-chain
                   reason the Undo note gives, which is a different item's
                   story. A beep is what `reloadBoard`
                   already does for its own can't-act case. */
                NSSound.beep()
                logLine("openSettings: the page did not answer (\(error.localizedDescription))")
            } else {
                logLine("openSettings: \(result as? String ?? "no answer")")
            }
        }
    }
}

// kosmos#10144: a run of the binary inside an install's own app/Kosmos.app, from a shell. Measured once
// (kosmos#10144): such a run from an agent's shell left the com.apple.macl attribute on the bundle, and App Management then refuses the board's updater
// when it changes that bundle (kosmos#10082: a Mac lost an automatic update to one self-test). Not every run does it: the app's own runs of this
// binary under its tmux (below) do not stop installs updating, and what separates the two is not known. It happens as the
// program starts, so this cannot refuse; it says so and names the copy to run instead. app/bin/kosmos-app is this
// same program as a plain file, in no bundle (measured once, on kosmos#10144: running it left the bundle unmarked).
// Only a self-test flag counts. The app starts this same binary itself, under its own tmux, with --kosmos-app-axcheck,
// -scan, -axprompt and -fileaccessprompt (spawnAxHatchUnderTmux), on every install, and those runs must stay quiet;
// no part of Kosmos runs a self-test from the installed copy, so a self-test there is a person or an agent at a shell. The
// path is compared without regard to capitals, as the disk does. It reads no attribute: a build stage or an unpacked
// copy gets the same line, which is why the line says "if this copy belongs to the installed Kosmos".
func ownBundleRunWarning(arguments: [String], bundlePath: String) -> String? {
    guard arguments.dropFirst().contains(where: { $0.hasPrefix("--kosmos-app-") && $0.hasSuffix("selftest") }) else { return nil }
    // Any bundle named Kosmos.app: the installer also writes this binary into the copy it keeps in an Applications
    // folder (install/setup.sh), and that write is refused the same way. Beside the install's own copy the plain file
    // has a known path; from anywhere else the line names it by where Kosmos keeps it.
    let lower = bundlePath.lowercased()
    guard lower == "kosmos.app" || lower.hasSuffix("/kosmos.app") else { return nil }
    let plain = lower.hasSuffix("/app/kosmos.app")
        ? String(bundlePath.dropLast("Kosmos.app".count)) + "bin/kosmos-app"
        : "app/bin/kosmos-app in Kosmos's own folder (.local/share/kosmos in your home folder, unless it was moved)"
    return "kosmos-app: this ran from a copy of the Kosmos app (\(bundlePath)). A run like this from a shell has left a mark on such a copy before (kosmos#10144). If this copy belongs to the installed Kosmos, its next automatic update on this computer can be refused until the install line is pasted in Terminal. Run self-tests through \(plain): it is the same program, and running it did not mark anything when measured."
}
if let warning = ownBundleRunWarning(arguments: CommandLine.arguments, bundlePath: Bundle.main.bundlePath) {
    FileHandle.standardError.write(Data((warning + "\n").utf8))
}
// Every arm of that decision, diffed at bundle build (tools/build-kosmos-bundle.sh).
if CommandLine.arguments.contains("--kosmos-app-ownbundle-selftest") {
    let home = "/Users/x/.local/share/kosmos"
    let rows: [(String, [String], String)] = [
        ("own copy, a self-test", ["k", "--kosmos-app-mode-selftest"], home + "/app/Kosmos.app"),
        ("own copy, another self-test", ["k", "--kosmos-app-selftest"], home + "/app/Kosmos.app"),
        ("own copy, a check the app starts itself", ["k", "--kosmos-app-axcheck"], home + "/app/Kosmos.app"),
        ("own copy, spelled in other capitals", ["k", "--kosmos-app-selftest"], home + "/APP/kosmos.app"),
        ("own copy, opened with no flag", ["k"], home + "/app/Kosmos.app"),
        ("own copy, a flag that is not Kosmos's", ["k", "-NSDocumentRevisionsDebugMode"], home + "/app/Kosmos.app"),
        ("the plain file", ["k", "--kosmos-app-selftest"], home + "/app/bin"),
        ("the Applications copy", ["k", "--kosmos-app-selftest"], "/Applications/Kosmos.app"),
        ("a scratch copy outside an app folder", ["k", "--kosmos-app-selftest"], "/tmp/scratch/Kosmos.app"),
        ("a bundle of another name", ["k", "--kosmos-app-selftest"], home + "/app/NotKosmos.app"),
        ("a copy inside any app folder (a build stage)", ["k", "--kosmos-app-selftest"], "/tmp/stage/app/Kosmos.app"),
        ("the flag only as the program name", ["--kosmos-app-selftest"], home + "/app/Kosmos.app"),
    ]
    for (name, args, bundle) in rows {
        let w = ownBundleRunWarning(arguments: args, bundlePath: bundle)
        let dir = String(bundle.dropLast("Kosmos.app".count))
        print("\(name) -> \(w == nil ? "quiet" : "warns, naming " + (w!.contains(" through " + dir + "bin/kosmos-app:") ? "its bin/kosmos-app" : w!.contains(" through app/bin/kosmos-app in Kosmos's own folder") ? "the plain file by where Kosmos keeps it" : "NO PATH"))")
    }
    exit(0)
}

// Build-time self-test (tools/build-kosmos-bundle.sh): proves the signed
// binary loads and executes under hardened runtime -- the same purpose as
// kosmos-tunnel's `--help` check in that build script -- without needing a
// window server, which a build machine may not have. Exits before touching
// NSApplication/app.run() below, so it never opens a window.
if CommandLine.arguments.contains("--kosmos-app-selftest") {
    print("kosmos-app selftest ok")
    exit(0)
}
// #910: same shape as the selftest above, for a single pure function
// rather than the whole binary. Exists so a shell test can prove parity
// between THIS Swift formula and the identical one duplicated in
// install/kosmos / install/setup.sh / install/pkg-scripts/postinstall --
// the four shell sites can be cross-checked against each other by diffing
// their own output for the same $(id -u), but nothing outside a compiled
// Swift binary can invoke kosmosDefaultPort() directly to compare against
// THIS implementation, so it needs its own tiny, deliberate exit hatch.
if let uidArgIndex = CommandLine.arguments.firstIndex(of: "--kosmos-app-port-selftest"),
   CommandLine.arguments.count > uidArgIndex + 1,
   let uidArg = UInt32(CommandLine.arguments[uidArgIndex + 1]) {
    print(kosmosDefaultPort(uid: uidArg))
    exit(0)
}

// #965: same shape as the two hatches above, for the Reload state machine.
// Prints the whole eight-row decision table so a build-time check or a
// release walk can diff the machine at once, no window server needed.
if CommandLine.arguments.contains("--kosmos-app-reload-decision-selftest") {
    for startInFlight in [false, true] {
        for committed in [false, true] {
            for failed in [false, true] {
                let d = reloadDecision(startInFlight: startInFlight,
                                       hasCommittedPage: committed,
                                       lastLoadFailed: failed)
                print("startInFlight=\(startInFlight) committed=\(committed) lastLoadFailed=\(failed) -> \(d.rawValue)")
            }
        }
    }
    exit(0)
}

// #4342: same shape as the hatches above, for the wake-recovery decision. Prints the whole table
// (what a probe answer / a timeout / another failure means: alive, wedged or down) so the build
// gate diffs the machine that decides whether a woken board is reclaim-restarted, no window server
// needed. -1001 is NSURLErrorTimedOut (holds the port, never replied -> wedged); -1004 is
// NSURLErrorCannotConnectToHost (refused -> down, launchd relaunches it). Any HTTP answer -> alive.
if CommandLine.arguments.contains("--kosmos-app-wake-reclaim-selftest") {
    for hasResponse in [false, true] {
        for code in [NSURLErrorTimedOut, NSURLErrorCannotConnectToHost] {
            print("hasHTTPResponse=\(hasResponse) errorCode=\(code) -> \(wakeProbeOutcome(hasHTTPResponse: hasResponse, errorCode: code).rawValue)")
        }
    }
    exit(0)
}

// kosmos#10493: the run record's buckets and what launch makes of the run before, every arm, no window server.
// tools/test-scan-hatch-symlink-2125b.sh (CI's Mac) diffs this table and feeds each `last` line to the board's reader.
if CommandLine.arguments.contains("--kosmos-app-applast-selftest") {
    for s in [0, 4.9, 5, 29.9, 30, 119.9, 120] as [TimeInterval] {
        print("main stalledFor=\(s) -> \(appMainBucket(stalledFor: s))")
    }
    for w in [nil, -1, 0, 59.9, 60, 599.9, 600] as [TimeInterval?] {
        print("sinceWake=\(w.map { String($0) } ?? "nil") -> \(appSinceWakeBucket(w))")
    }
    print("minute 1796000039.9 -> \(appRecordMinute(1796000039.9))")
    let runs: [String?] = [
        "{\"exit\":\"running\",\"main\":\"stalled-30s\",\"page\":\"stalled\",\"window\":\"other\",\"sinceWake\":\"under-1m\",\"at\":1796000040}",
        "{\"exit\":\"clean\",\"main\":\"ok\",\"page\":\"ok\",\"window\":\"own\",\"sinceWake\":\"none\",\"at\":1796000040}",
        "{\"exit\":\"running\",\"main\":\"slow\",\"window\":7,\"at\":1796000041}",
        "{\"exit\":\"running\",\"at\":true}",
        "{\"exit\":\"unclean\"}",
        "[1,2]",
        "not json",
        nil,
    ]
    for r in runs {
        let last = appLastFromRun(r.map { Data($0.utf8) }).map { String(decoding: $0, as: UTF8.self).trimmingCharacters(in: .newlines) } ?? "none"
        print("run \(r ?? "missing") -> last \(last)")
    }
    let big = Data(("{\"exit\":\"running\"}" + String(repeating: " ", count: APP_RECORD_MAX_BYTES)).utf8)
    print("run over \(APP_RECORD_MAX_BYTES) bytes -> last \(appLastFromRun(big) == nil ? "none" : "kept")")
    // The recorder itself, in a throwaway folder: every way a run ends, as the next launch reads it.
    let fm = FileManager.default
    let tmp = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("kosmos-applast-selftest-\(getpid())")
    try? fm.createDirectory(at: tmp, withIntermediateDirectories: true)
    func exitIn(_ name: String) -> String {
        guard let d = appRecordRead(tmp.appendingPathComponent(name)) else { return "none" }
        return ((try? JSONSerialization.jsonObject(with: d)) as? [String: Any])?["exit"] as? String ?? "unreadable"
    }
    func files() -> String { "run=\(exitIn(APP_RUN_FILE)) last=\(exitIn(APP_LAST_FILE))" }
    let first = AppRunRecorder(home: tmp.path)
    print("recorder first launch: started=\(first.start()) \(files())")
    first.quit(); print("recorder quit: \(files())")
    first.resume(); first.drainForSelftest(); print("recorder relaunch failed, resumed: \(files())")
    first.quit(); print("recorder quit again: \(files())")
    try? appRecordJSON(exit: "running", main: "ok", page: "ok", window: "own", sinceWake: "none", at: nil).write(to: tmp.appendingPathComponent(APP_RUN_FILE))
    first.quit(); print("recorder a quit after the clean one writes nothing: \(files())")
    try? appRecordJSON(exit: "clean", main: "ok", page: "ok", window: "own", sinceWake: "none", at: nil).write(to: tmp.appendingPathComponent(APP_RUN_FILE))   // back to the clean run first.quit() left
    let second = AppRunRecorder(home: tmp.path)
    print("recorder next launch: started=\(second.start()) \(files())")
    let third = AppRunRecorder(home: tmp.path)   // second never quit: a force quit
    print("recorder launch after a force quit: started=\(third.start()) \(files())")
    second.stopForSelftest()   // its 10 s timer would otherwise rewrite the run file under the checks below
    third.quit()
    try? Data("not json".utf8).write(to: tmp.appendingPathComponent(APP_RUN_FILE))
    let fourth = AppRunRecorder(home: tmp.path)
    print("recorder launch after an unreadable run: started=\(fourth.start()) \(files())")
    fourth.quit()
    print("recorder no home folder: started=\(AppRunRecorder(home: tmp.appendingPathComponent("absent").path).start())")
    // The live measurements, ticks every 0.2 s: main is held here (nothing on main runs while this sleeps), so the
    // queue must see the stall; then the wall clock steps 100 s past uptime, as a sleep does, and the queue must see
    // the wake. Fields as the run file holds them.
    final class SelftestClock { let lock = NSLock(); var skew: TimeInterval = 0
        func now() -> TimeInterval { lock.lock(); defer { lock.unlock() }; return Date().timeIntervalSince1970 + skew } }
    let clock = SelftestClock()
    func field(_ k: String) -> String {
        guard let d = appRecordRead(tmp.appendingPathComponent(APP_RUN_FILE)) else { return "none" }
        return ((try? JSONSerialization.jsonObject(with: d)) as? [String: Any])?[k] as? String ?? "unreadable"
    }
    let live = AppRunRecorder(home: tmp.path, every: 0.2, wallClock: clock.now)
    _ = live.start()
    Thread.sleep(forTimeInterval: 0.5)
    print("live main held 0.5 s: main=\(field("main")) sinceWake=\(field("sinceWake"))")
    Thread.sleep(forTimeInterval: 8.5)   // held well past the 5 s bucket, so a slow CI Mac cannot read it as ok
    print("live main held 9 s: main=\(field("main"))")
    clock.lock.lock(); clock.skew = 100; clock.lock.unlock()
    Thread.sleep(forTimeInterval: 0.6)
    print("live wall clock stepped 100 s: sinceWake=\(field("sinceWake"))")
    live.quit()
    // A wake seen at once, before any timer tick: the timer here never fires, so only woke() ticks. The control has
    // no clock step behind its woke(); the other steps the clock after start, as a sleep straight after launch does.
    let still = AppRunRecorder(home: tmp.path, every: 3600, wallClock: clock.now)
    _ = still.start()
    still.woke(); still.drainForSelftest()
    print("woke, no sleep before it: sinceWake=\(field("sinceWake"))")
    still.quit()
    let waking = AppRunRecorder(home: tmp.path, every: 3600, wallClock: clock.now)
    _ = waking.start()
    clock.lock.lock(); clock.skew += 100; clock.lock.unlock()
    waking.woke(); waking.drainForSelftest()
    print("woke after a sleep before the first tick: sinceWake=\(field("sinceWake"))")
    waking.quit()
    // The read of the run before: a regular file only, never through a link, never blocking on a FIFO.
    let real = tmp.appendingPathComponent("real.json"), link = tmp.appendingPathComponent("link.json")
    let fifo = tmp.appendingPathComponent("fifo.json"), folder = tmp.appendingPathComponent("folder.json")
    try? Data("{}".utf8).write(to: real)
    try? fm.createSymbolicLink(at: link, withDestinationURL: real)
    _ = mkfifo(fifo.path, 0o600)
    try? fm.createDirectory(at: folder, withIntermediateDirectories: true)
    for (what, url) in [("regular file", real), ("symlink", link), ("fifo", fifo), ("folder", folder), ("missing", tmp.appendingPathComponent("gone.json"))] {
        print("read \(what) -> \(appRecordRead(url).map { "\($0.count) bytes" } ?? "nil")")
    }
    try? fm.removeItem(at: tmp)
    exit(0)
}

// kosmos#10445: the going-home decision and its words, every arm, no window server. The build gate and
// tools/test-scan-hatch-symlink-2125b.sh (which compiles the app on CI's Mac) diff this table.
if CommandLine.arguments.contains("--kosmos-app-home-probe-selftest") {
    let all: [WakeProbeOutcome] = [.alive, .wedged, .down]
    for first in all {
        print("first=\(first.rawValue) -> \(homeProbeStep(first: first, confirm: nil).rawValue)")
    }
    for second in all {
        print("first=wedged confirm=\(second.rawValue) -> \(homeProbeStep(first: .wedged, confirm: second).rawValue)")
    }
    print("offer: \(ownBoardNotAnsweringTitle) | \(ownBoardRestartOfferSaid())")
    print("busy: \(ownBoardBusySaid())")
    for away in [true, false] {
        print("load failed, on another computer=\(away): \(ownBoardLoadFailedSaid(onAnotherComputer: away))")
    }
    exit(0)
}

// #2124: the single-instance DEFER decision, every arm, no window server. A build-time
// gate diffs this against the expected table so BOTH arms are pinned: the duplicate-launch
// arm (dedup fires) AND the #2094 relaunch-handoff arm (dedup EXCLUDED, so the fresh copy
// is not deduped to nothing).
if CommandLine.arguments.contains("--kosmos-app-instance-selftest") {
    for handoff in [false, true] {
        for otherRunning in [false, true] {
            print("handoff=\(handoff) otherRunning=\(otherRunning) -> defer=\(shouldDeferToExistingInstance(handoff: handoff, otherRunning: otherRunning))")
        }
    }
    exit(0)
}

// #994: same shape as the three hatches above, for the MENU BAR. Prints every
// menu, every item and every shortcut so a build-time check or a release walk
// can diff the whole bar at once, no window server needed.
//
// 🛑 THIS GATE IS THE POINT OF THE CARD, not a nicety. The bar sat at six
// shortcuts for the life of the app and nobody noticed, because a missing menu
// item is invisible until somebody presses the key it does not have. A person
// remembering to check is exactly the mechanism that already failed.
if CommandLine.arguments.contains("--kosmos-app-menu-selftest") {
    // A SENTINEL, not nil: the dump records whether each item HAS a target,
    // and passing nil here would make every row read `-` and defeat the
    // column. Any object will do -- nothing is invoked.
    //
    // ⚠️ ONE LEVEL DEEP, and NSApp.servicesMenu / NSApp.windowsMenu are
    // assigned in buildMenu(), outside what this can see. So a DELETED
    // services/windows wiring, a future nested submenu, or buildMenu() not
    // being called at all, escapes this gate even though a rename would not.
    // Stated so the gate is not trusted for more than it checks.
    let sentinel = NSObject()
    let menu = AppDelegate.makeMainMenu(reloadTarget: sentinel, settingsTarget: sentinel)
    for top in menu.items {
        guard let sub = top.submenu else { continue }
        print("menu:\(sub.title)")
        for item in sub.items {
            // Separators are EMITTED, not skipped: their placement is part of
            // the bar a person reads, and skipping them let Quit land flush
            // against Show All without the gate noticing.
            if item.isSeparatorItem { print("  sep"); continue }
            var mods: [String] = []
            if item.keyEquivalentModifierMask.contains(.command) { mods.append("cmd") }
            if item.keyEquivalentModifierMask.contains(.shift) { mods.append("shift") }
            if item.keyEquivalentModifierMask.contains(.option) { mods.append("opt") }
            if item.keyEquivalentModifierMask.contains(.control) { mods.append("ctrl") }
            let key = item.keyEquivalent.isEmpty ? "-" : item.keyEquivalent
            let shortcut = key == "-" ? "-" : (mods.joined(separator: "+") + "+" + key)
            // ⚠️ `target:` IS THE POINT OF THIS COLUMN. Splitting buildMenu
            // into a constructor plus an assignment created a failure mode
            // that did not exist when the menu was built inline: the two
            // targets are now ARGUMENTS, and passing nil for either is a
            // silent regression -- ⌘R reverts to the nil-target behaviour
            // WKWebView swallows, and ⌘, resolves to nothing and greys out
            // permanently. Both are exactly the "appears and is inert"
            // failure this card exists to remove, and a target-blind dump
            // would stay byte-for-byte green through either. The selftest
            // passes a sentinel so this reads `set` for the rows that need
            // one and `-` for the rows that must not have one.
            let target = item.target == nil ? "-" : "set"
            print("  item:\(item.title)\tshortcut:\(shortcut)\taction:\(item.action.map { NSStringFromSelector($0) } ?? "-")\ttarget:\(target)")
        }
    }
    exit(0)
}

if CommandLine.arguments.contains("--kosmos-app-localload-selftest") {
    /* kosmos#10049: MEASURES, in a real WKWebView driven by this app's own delegate, that a board page's loads to
       another port on this computer do not arrive, and that the board's own still do. Two listeners on 127.0.0.1 (the
       "board" and "another app"), each keeping the paths asked of it. The same page fires the same loads in every
       arm, tagged with the arm's name. The first arm runs with local loads allowed and is the CONTROL: every load
       must arrive there, or "did not arrive" in the later arms would mean nothing. Offscreen, like the others. */
    setvbuf(stdout, nil, _IONBF, 0)
    DispatchQueue.main.asyncAfter(deadline: .now() + 120) { print("localload selftest TIMED OUT"); exit(1) }
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    var hits: [String: Set<String>] = ["board": [], "other": []]
    var ports: [String: UInt16] = [:]
    var listeners: [NWListener] = []
    func page() -> String {
        let b = "http://127.0.0.1:\(ports["board"] ?? 0)", o = "127.0.0.1:\(ports["other"] ?? 0)", n = "localhost:\(ports["other"] ?? 0)"
        return "<!doctype html><meta charset=utf-8><iframe name=sink></iframe><script>"
            + "function go(t){"
            + "new Image().src='http://\(o)/img-'+t; new Image().src='http://\(n)/name-'+t; new Image().src='http://x:y@\(o)/user-'+t;"
            + "var b=document.createElement('form'); b.method='post'; b.action='http://\(o)/blank-'+t; b.target='_blank'; document.body.appendChild(b); b.submit();"
            + "var f=document.createElement('iframe'); f.src='http://\(o)/frame-'+t; document.body.appendChild(f);"
            + "var m=document.createElement('form'); m.method='post'; m.action='http://\(o)/form-'+t; m.target='sink'; document.body.appendChild(m); m.submit();"
            + "var s=document.createElement('script'); s.src='http://\(o)/script-'+t; document.body.appendChild(s);"
            + "fetch('http://\(o)/fetch-'+t,{mode:'no-cors'}).catch(function(){});"
            + "try{new WebSocket('ws://\(o)/ws-'+t)}catch(e){}"
            + "new Image().src='\(b)/own-'+t; fetch('\(b)/ownfetch-'+t).catch(function(){});"
            + "window.__ran=t}"
            + "window.__probeReady=1</script>"
    }
    for name in ["board", "other"] {
        let params = NWParameters.tcp
        params.requiredInterfaceType = .loopback   // nothing off this computer can reach it during a build
        params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        guard let listener = try? NWListener(using: params, on: .any) else { print("localload selftest: no listener"); exit(1) }
        listener.newConnectionHandler = { conn in
            conn.start(queue: .main)
            conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, _, _ in
                let head = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                let target = head.split(separator: " ").dropFirst().first.map(String.init) ?? "/"
                hits[name, default: []].insert(target)
                let body = target == "/" && name == "board" ? page() : "ok"
                let type = body == "ok" ? "text/plain" : "text/html"
                let reply = "HTTP/1.1 200 OK\r\nContent-Type: \(type)\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n" + body
                conn.send(content: reply.data(using: .utf8), completion: .contentProcessed { _ in conn.cancel() })
            }
        }
        listener.stateUpdateHandler = { state in if case .ready = state { ports[name] = listener.port?.rawValue ?? 0 } }
        listener.start(queue: .main)
        listeners.append(listener)
    }
    let d = AppDelegate()
    let frame = NSRect(x: 0, y: 0, width: 600, height: 300)
    let web = AppDelegate.makeWebView(frame: frame, delegate: d)
    d.webView = web
    let win = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: frame.width, height: frame.height),
                       styleMask: [.titled], backing: .buffered, defer: false)
    win.contentView = web
    win.orderFrontRegardless()
    var ran = 0, bad = 0
    func row(_ ok: Bool, _ why: String) { ran += 1; if !ok { bad += 1 }; print((ok ? "PASS  " : "FAIL  ") + why) }
    let toOther = ["img", "name", "user", "frame", "form", "script", "fetch", "ws"]
    var browser: [String] = []   // new windows that would have opened in the person's browser
    AppDelegate.browserOpenForSelftest = { browser.append($0.path) }
    func arrived(_ kind: String, _ tag: String) -> Bool { hits["other"]?.contains("/\(kind)-\(tag)") ?? false }
    func own(_ tag: String) -> Bool { (hits["board"]?.contains("/own-\(tag)") ?? false) && (hits["board"]?.contains("/ownfetch-\(tag)") ?? false) }
    func wait(_ what: String, tries: Int = 150, until ready: @escaping () -> Bool, orFail: (() -> Void)? = nil, then: @escaping () -> Void) {
        if ready() { then(); return }
        guard tries > 0 else {
            if let orFail { orFail() }
            print("localload selftest NEVER HAPPENED: \(what)"); exit(1)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { wait(what, tries: tries - 1, until: ready, orFail: orFail, then: then) }
    }
    func load(then: @escaping () -> Void) {
        web.evaluateJavaScript("window.__probeReady = 0") { _, _ in
            web.load(URLRequest(url: URL(string: "http://127.0.0.1:\(ports["board"] ?? 0)/")!))
            var ready = false
            func poll() { web.evaluateJavaScript("window.__probeReady === 1") { r, _ in ready = (r as? Bool) == true; if !ready { DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { poll() } } } }
            poll()
            wait("the probe page loading", until: { ready }, then: then)
        }
    }
    /// The same load, judged as a ROW: a board that does not load within 10 s is a wrong row (the product refusing
    /// the board its own page), not a selftest that could not run.
    func loadRow(_ why: String, then: @escaping () -> Void) {
        web.evaluateJavaScript("window.__probeReady = 0") { _, _ in
            web.load(URLRequest(url: URL(string: "http://127.0.0.1:\(ports["board"] ?? 0)/")!))
            func poll(_ tries: Int) {
                web.evaluateJavaScript("window.__probeReady === 1") { r, _ in
                    if (r as? Bool) == true { row(true, why); then(); return }
                    if tries == 0 { row(false, why); print("\nlocalload-check: the board did not load its own page, so the rows after it did not run"); exit(1) }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { poll(tries - 1) }
                }
            }
            poll(100)
        }
    }
    /// A real Return key press on whatever the page has focused.
    func pressReturn() {
        for kind in [NSEvent.EventType.keyDown, .keyUp] {
            guard let e = NSEvent.keyEvent(with: kind, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                           windowNumber: win.windowNumber, context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36) else { continue }
            if kind == .keyDown { web.keyDown(with: e) } else { web.keyUp(with: e) }
        }
    }
    /// Puts a link to the other port on the page (in a new window or not) and activates it: by the page's own
    /// click() or by a real key press. Then `then`, 1.5 s later.
    func link(_ name: String, blank: Bool, real: Bool, then: @escaping () -> Void) {
        let o = "http://127.0.0.1:\(ports["other"] ?? 0)/\(name)"
        let make = "var a=document.createElement('a');a.href='\(o)';a.textContent='x';" + (blank ? "a.target='_blank';" : "") + "document.body.appendChild(a);"
        win.makeFirstResponder(web)
        web.evaluateJavaScript(make + (real ? "a.focus();1" : "a.click();1")) { _, _ in
            if real { pressReturn() }
            // What should reach the browser is waited for (up to 6 s); what should not is given 1.5 s to show up.
            func poll(_ tries: Int) {
                if tries == 0 || (real && browser.contains("/\(name)")) { then(); return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { poll(tries - 1) }
            }
            poll(real ? 60 : 15)
        }
    }
    /// A real right-click on a link to the other port that fills the top of the page, picking `item` from the menu.
    func menuPick(_ name: String, item: String, blank: Bool = true, href: String? = nil, tries: Int = 60, then: @escaping () -> Void) {
        let o = href ?? "http://127.0.0.1:\(ports["other"] ?? 0)/\(name)"
        let make = "var a=document.createElement('a');a.href='\(o)';a.textContent='XXXXXXXX';" + (blank ? "a.target='_blank';" : "") + "var old=document.getElementById('mp');if(old)old.remove();a.id='mp';a.style.cssText='position:fixed;left:0;top:0;width:400px;height:200px;display:block;background:#ccc;z-index:9';document.body.appendChild(a);1"
        win.makeFirstResponder(web)
        web.evaluateJavaScript(make) { _, _ in
            KosmosWKWebView.menuPickForSelftest = item
            let p = NSPoint(x: 50, y: 250)   // window coordinates from the bottom left: 50 px down the 300 px view
            for kind in [NSEvent.EventType.rightMouseDown, .rightMouseUp] {
                guard let e = NSEvent.mouseEvent(with: kind, location: p, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                                 windowNumber: win.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: kind == .rightMouseDown ? 1 : 0) else { continue }
                if kind == .rightMouseDown { web.rightMouseDown(with: e) } else { web.rightMouseUp(with: e) }
            }
            func poll(_ tries: Int) {
                if tries == 0 || browser.contains("/\(name)") { KosmosWKWebView.menuPickForSelftest = nil; then(); return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { poll(tries - 1) }
            }
            poll(tries)
        }
    }
    /// Fires the page's loads tagged `tag`, waits for `settled` (something this arm expects to arrive) and then two
    /// more seconds for anything that should not.
    func fire(_ tag: String, settled: @escaping () -> Bool, then: @escaping () -> Void) {
        // Under the rules (every arm after the first two) the only loads waited for are the board's own, so their
        // not arriving is the PRODUCT refusing the board its own page: a wrong row, not a selftest that could not run.
        let underRules = tag != "control" && tag != "delegate"
        let orFail: (() -> Void)? = !underRules ? nil : {
            row(false, "arm \(tag): the board's own image and fetch arrive")
            print("\nlocalload-check: the board did not load its own page, so the rows after it did not run"); exit(1)
        }
        web.evaluateJavaScript("go('\(tag)')") { _, _ in
            wait("the loads of arm \(tag) that should arrive", until: settled, orFail: orFail) {
                DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { then() }
            }
        }
    }
    func finish() {
        let expected = 47   // 10 control, 5 for the delegate alone, 10 late, 9 fresh, 2 with no board, 2 board after none, 1 from another page, 8 links
        if ran != expected { print("\nlocalload-check: only \(ran) of \(expected) rows ran, so this proved nothing"); exit(1) }
        if bad > 0 { print("\nlocalload-check: \(bad) row(s) wrong"); exit(1) }
        print("\nlocalload-check: all good (\(ran) rows)"); exit(0)
    }
    wait("both listeners starting", until: { (ports["board"] ?? 0) > 0 && (ports["other"] ?? 0) > 0 }) {
        let board = (host: "127.0.0.1", port: Int(ports["board"] ?? 0))
        // 1. CONTROL: local loads allowed, as before this card. Every load arrives.
        AppDelegate.localLoadsAllowedForSelftest = true
        d.badgeOrigin = board
        load {
            fire("control", settled: { toOther.allSatisfy { arrived($0, "control") } && own("control") }) {
                for kind in toOther { row(arrived(kind, "control"), "CONTROL, local loads allowed: \(kind) to another port arrives") }
                row(own("control"), "CONTROL: the board's own image and fetch arrive")
                row(browser.contains("/blank-control"), "CONTROL: a form the page sends to a new window reaches the browser hand-off")
                // 2. The delegate's own check, with no rules on the window yet: a frame is not taken to another port.
                AppDelegate.localLoadsAllowedForSelftest = false
                browser = []
                row(d.localLoadRulesApplied == 0, "no rules are on the window yet (so the next rows are the delegate's check alone)")
                fire("delegate", settled: { arrived("img", "delegate") && own("delegate") }) {
                    row(!arrived("frame", "delegate"), "delegate alone: a frame's load to another port does not arrive")
                    row(!arrived("form", "delegate"), "delegate alone: a form posted into a frame does not arrive")
                    row(arrived("img", "delegate"), "CONTROL: an image still arrives there, so it is the rules that stop the rest below")
                    row(!browser.contains("/blank-delegate"), "a new window nobody clicked for, to another port, is not handed to the browser")
                    browser = []
                    // 3. The rules ALONE (the delegate's frame check is off for this arm), put on a page already showing.
                    AppDelegate.frameCheckOffForSelftest = true
                    d.applyLocalLoadRules()
                    wait("the rules being put on the window", until: { d.localLoadRulesApplied == 1 }) {
                        fire("late", settled: { own("late") }) {
                            AppDelegate.frameCheckOffForSelftest = false
                            for kind in toOther { row(!arrived(kind, "late"), "the rules alone, put on a showing page: \(kind) to another port does not arrive") }
                            row(own("late"), "rules put on a showing page: the board's own image and fetch arrive")
                            row(browser.isEmpty && !arrived("blank", "late"), "rules put on a showing page: no new window was handed to the browser")
                            // 4. A page loaded with the rules already there.
                            load {
                                fire("fresh", settled: { own("fresh") }) {
                                    for kind in toOther { row(!arrived(kind, "fresh"), "a page loaded under the rules: \(kind) to another port does not arrive") }
                                    row(own("fresh"), "a page loaded under the rules: the board's own image and fetch arrive")
                                    // 5. No board of its own (a connect computer): nothing local is let through.
                                    d.badgeOrigin = nil
                                    wait("the rules for no board being put on the window", until: { d.localLoadRulesApplied == 2 }) {
                                        var ranNone = false
                                        web.evaluateJavaScript("go('none'); window.__ran") { r, _ in ranNone = (r as? String) == "none" }
                                        wait("the page firing arm none", until: { ranNone }) {
                                            DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                                                row(!(hits["board"]?.contains("/own-none") ?? false), "with no board of its own, a load to the old board's port does not arrive")
                                                row(!arrived("img", "none"), "with no board of its own, a load to another port does not arrive")
                                                // 6. A board again, loaded in the same breath: the rules for no board must not refuse it its own page.
                                                d.badgeOrigin = board
                                                loadRow("a board set after none loads its own page straight away") {
                                                    wait("the rules for the board being put on the window again", until: { d.localLoadRulesApplied == 3 }) {
                                                        fire("again", settled: { own("again") }) {
                                                            row(!arrived("img", "again") && !arrived("user", "again"), "and its rules are back: a load to another port does not arrive")
                                                            // 7. The board, loaded from a page that is not the board (as at launch), under its rules.
                                                            web.loadHTMLString("<p>not the board</p>", baseURL: nil)
                                                            DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
                                                                loadRow("under its rules, the board loads from a page that is not the board") {
                                                                    // 8. Links to another port, on a computer that runs agents: the person's own
                                                                    //    key press opens the browser; the page's own click() does not.
                                                                    d.runModeForSelftest()
                                                                    browser = []
                                                                    link("pageclick-same", blank: false, real: false) {
                                                                        link("pageclick-blank", blank: true, real: false) {
                                                                            row(!browser.contains("/pageclick-same") && !(hits["other"]?.contains("/pageclick-same") ?? false), "a link the PAGE clicks, to another port, is not handed to the browser")
                                                                            row(!browser.contains("/pageclick-blank") && !(hits["other"]?.contains("/pageclick-blank") ?? false), "nor one the page clicks into a new window")
                                                                            link("key-blank", blank: true, real: true) {
                                                                                row(browser.contains("/key-blank"), "CONTROL: a link the person presses, to another port in a new window, is handed to the browser")
                                                                                link("key-same", blank: false, real: true) {
                                                                                    row(browser.contains("/key-same"), "CONTROL: and so is one in the same window")
                                                                                    menuPick("menu-new-window", item: "WKMenuItemIdentifierOpenLinkInNewWindow") {
                                                                                        row(browser.contains("/menu-new-window"), "Open Link in New Window, picked by the person from the menu, is handed to the browser")
                                                                                        menuPick("menu-open-same", item: "WKMenuItemIdentifierOpenLink", blank: false) {
                                                                                            row(browser.contains("/menu-open-same"), "Open Link, picked on a link with no new window, is handed to the browser")
                                                                                            let ride = "var f=document.createElement('form');f.action='http://127.0.0.1:\(ports["other"] ?? 0)/ride';f.target='_blank';document.body.appendChild(f);f.submit();1"
                                                                                            web.evaluateJavaScript(ride) { _, _ in
                                                                                                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                                                                                                    row(!browser.contains("/ride"), "and a new window the page asks for right after that pick is not")
                                                                                                    // A pick that opens nothing (the link goes nowhere) is still on 0.3 s later.
                                                                                                    menuPick("menu-nowhere", item: "WKMenuItemIdentifierOpenLink", blank: false, href: "javascript:void(0)", tries: 3) {
                                                                                                        web.evaluateJavaScript(ride.replacingOccurrences(of: "/ride", with: "/second-ride")) { _, _ in
                                                                                                            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                                                                                                                row(!browser.contains("/second-ride"), "nor one it asks for after a pick that opened nothing")
                                                                                                                finish()
                                                                                                            }
                                                                                                        }
                                                                                                    }
                                                                                                }
                                                                                            }
                                                                                        }
                                                                                    }
                                                                                }
                                                                            }
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    app.run()
}

/* kosmos#8909 (redo): what a page's own security policy refuses INSIDE THE APP'S WINDOW. The page checks run in a
   plain browser and cannot see the board window, whose content rules (#10049) and web view differ from a browser's,
   so a policy measured only there ships unmeasured here. The app hands each refusal the page reports
   (securitypolicyviolation, from document start, in every frame) to this proxy. */
final class PageProbeMessageProxy: NSObject, WKScriptMessageHandler {
    private let onRefusal: (String) -> Void
    init(_ onRefusal: @escaping (String) -> Void) { self.onRefusal = onRefusal }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let parts = (message.body as? [Any])?.map { "\($0)" } ?? ["\(message.body)"]
        onRefusal(parts.joined(separator: " | "))
    }
}
/// The listener the probe puts on every page and frame: one message per refusal, naming whether the policy enforced
/// it or only reported it, the directive, what was refused, where in the page's code, and on which page. Every address
/// is printed as its origin and path only: never its query, fragment or user info, where a token or password can ride.
let pageProbeScript = "(function(){if(window.__kosmosPageProbe)return;window.__kosmosPageProbe=1;"
    + "function h(u){var s=String(u);if(!/^[a-z][a-z0-9+.-]*:/i.test(s))return s.split(/[?#]/)[0];"
    + "try{var x=new URL(s);if(!/^(https?|wss?):$/.test(x.protocol))return x.protocol;return x.protocol+'//'+x.host+x.pathname}"
    + "catch(_){return s.match(/^[a-z][a-z0-9+.-]*:/i)[0]+'(an address that could not be read)'}}"
    + "document.addEventListener('securitypolicyviolation',function(e){try{window.webkit.messageHandlers.kosmosPageProbe.postMessage("
    + "[e.disposition==='report'?'report-only':'enforced',e.effectiveDirective||e.violatedDirective||'',h(e.blockedURI||''),h(e.sourceFile||'')+':'+(e.lineNumber||0),h(location.href)])}catch(_){}},true)})();"

/// An address as the probe prints it: its origin and path only, never its query, fragment or user info.
func pageProbeShown(_ url: URL) -> String {
    guard let c = URLComponents(url: url, resolvingAgainstBaseURL: false), let scheme = c.scheme, let host = c.host else {
        return "(an address that could not be read)" }
    return scheme + "://" + host + (c.port.map { ":\($0)" } ?? "") + c.path
}

/// kosmos#8909 (redo): the board window's real web view (makeWebView, this app's own delegate, the #10049 content
/// rules for `board`), offscreen, loads each address in turn, waits `seconds` on each, and prints every refusal the
/// page's policy reports. Ends with "page-probe: done, N refusals on K pages" (exit 0), or exit 1 when a page never
/// finished loading at the address asked for, or when the #10049 rules were not on the window. Shared by --kosmos-app-page-probe-board-selftest and its selftest.
func runPageProbe(urls: [URL], seconds: Double, board: (host: String, port: Int)?,
                  done: @escaping (_ perPage: [Int], _ lines: [String]) -> Void) {
    let d = AppDelegate()
    let frame = NSRect(x: 0, y: 0, width: 1200, height: 800)
    let web = AppDelegate.makeWebView(frame: frame, delegate: d)
    d.webView = web
    var current: [String] = [], all: [String] = []
    let proxy = PageProbeMessageProxy { line in current.append(line); all.append(line); print((line.hasPrefix("report-only") ? "REPORTED " : "REFUSED ") + line) }
    web.configuration.userContentController.add(proxy, name: "kosmosPageProbe")
    web.configuration.userContentController.addUserScript(WKUserScript(source: pageProbeScript, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    AppDelegate.browserOpenForSelftest = { print("page-probe: would open in the browser (not opened): \(pageProbeShown($0))") }
    d.runModeForSelftest()   // a computer that runs agents: the board window's main-frame policy applies
    d.reopenSettledForPageProbe()
    /* The window is offscreen, so WebKit could treat the page as hidden and slow its timers, and a connect the page
       makes later (the board polls) would be missed. The selftest's late connect measures that this holds. */
    if #available(macOS 14.0, *) { web.configuration.preferences.inactiveSchedulingPolicy = .none }
    let win = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: frame.width, height: frame.height),
                       styleMask: [.titled], backing: .buffered, defer: false)
    win.contentView = web
    win.orderFrontRegardless()
    var perPage: [Int] = []
    func next(_ i: Int) {
        guard i < urls.count else {
            let own = d.localLoadRulesApplied > 0
            print("page-probe: the #10049 rules were on the window: \(own ? "yes" : "NO, so this window was not the app's")")
            if !own { exit(1) }
            done(perPage, all); return
        }
        current = []
        /* The page showing now is the last one: its marker is cleared first, so only a NEW document (whose listener sets
           it again at document start) at the address asked for can count as loaded. A navigation the window refused or
           never finished then reads as "never finished loading" (exit 1), never as 0 refusals. */
        /* Both sides are read by the page's own URL parser, so a missing trailing slash, a default port, capitals,
           percent-encoding or dot segments in the address asked for still match where the page landed. */
        let asked = (try? JSONSerialization.data(withJSONObject: [urls[i].absoluteString])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        let landed = "(function(w){if(document.readyState!=='complete'||window.__kosmosPageProbe!==1)return false;var a;try{a=new URL(w[0])}catch(_){return false}"
            + "return a.origin+a.pathname===location.origin+location.pathname?true:'another address: '+(/^(https?|wss?):$/.test(location.protocol)?location.origin+location.pathname:location.protocol)})(\(asked))"
        web.evaluateJavaScript("window.__kosmosPageProbe = 0") { _, _ in
        web.load(URLRequest(url: urls[i]))
        func poll(_ tries: Int) {
            web.evaluateJavaScript(landed) { r, _ in
                if (r as? Bool) == true {
                    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
                        perPage.append(current.count)
                        print("page-probe: \(current.count) refusals on \(pageProbeShown(urls[i]))")
                        next(i + 1)
                    }
                    return
                }
                if tries == 0, let other = r as? String {
                    print("page-probe: the page finished loading on \(other), not on \(pageProbeShown(urls[i])) (a redirect, or the page moved itself)")
                    exit(1)
                }
                if tries == 0 {
                    web.evaluateJavaScript("location.protocol + '//' + location.host + location.pathname + ' ' + document.readyState + ' ' + (window.__kosmosPageProbe === 1)") { r, e in
                        print("page-probe: the page never finished loading: \(pageProbeShown(urls[i])) (the window shows: \(r.map { "\($0)" } ?? e.map { $0.localizedDescription } ?? "nothing"))")
                        exit(1)
                    }
                    return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { poll(tries - 1) }
            }
        }
        poll(200)
        }
    }
    /* As loadBoard does: the board is named (which starts compiling the #10049 rules for it) and its page is loaded
       at once. The rules then hold for every load the page makes; waiting for them first would refuse the board its
       own first page, because the window's top address is still about:blank then. */
    d.badgeOrigin = board
    next(0)
}

if CommandLine.arguments.contains("--kosmos-app-page-probe-board-selftest") {
    /* kosmos#8909 (redo): --kosmos-app-page-probe-board-selftest <seconds> <address> [<address> ...]. Loads each address of a board
       (a throwaway one: never the person's own, whose session this would use) in the board window's real web view,
       offscreen, and prints each refusal its security policy reports. The board is the first address's host and
       port, as loadBoard would set it. Every address is printed as its origin and path only. */
    setvbuf(stdout, nil, _IONBF, 0)
    let args = CommandLine.arguments
    let at = args.firstIndex(of: "--kosmos-app-page-probe-board-selftest")!
    let rest = Array(args[(at + 1)...])
    guard rest.count >= 2, let seconds = Double(rest[0]), seconds >= 0, seconds <= 120 else {
        print("usage: kosmos-app --kosmos-app-page-probe-board-selftest <seconds, 0 to 120> <address> [<address> ...]"); exit(2)
    }
    let urls = rest.dropFirst().compactMap { URL(string: $0) }.filter { $0.scheme == "http" || $0.scheme == "https" }
    guard urls.count == rest.count - 1, let first = urls.first, let host = first.host else { print("page-probe: every address must be http or https"); exit(2) }
    /* Every address on the board's own origin: the window sends any other origin to the browser, so its page would
       never load here. */
    let origin = { (u: URL) in "\(u.scheme ?? "")://\(u.host ?? ""):\(u.port ?? (u.scheme == "https" ? 443 : 80))" }
    guard urls.allSatisfy({ origin($0) == origin(first) }) else { print("page-probe: every address must be on the first address's origin"); exit(2) }
    /* Two addresses in a row that differ only after # are one document: the second load starts no new page, so it
       could never be counted. */
    let noFragment = { (u: URL) -> String in u.absoluteString.split(separator: "#", maxSplits: 1).first.map(String.init) ?? "" }
    guard !zip(urls, urls.dropFirst()).contains(where: { $0.absoluteString != $1.absoluteString && noFragment($0) == noFragment($1) }) else {
        print("page-probe: two addresses in a row differ only after #, which loads no new page; put another address between them"); exit(2)
    }
    /* The window is the app's own, so a signed-out page can make it read this computer's board token and kept
       computer. Only with AGENT_WORKFORCE_DATA set to a scratch folder (the throwaway board's) does it read that
       instead. It shares the app's web data and log file either way. */
    /* Inside an app bundle this process shares that app's saved settings (UserDefaults), where the computer it
       reopens at launch is kept; run as the plain file (app/bin/kosmos-app), it has its own. */
    guard Bundle.main.bundleIdentifier == nil else {
        print("page-probe: run this from the plain app/bin/kosmos-app, not from inside an app bundle, whose saved settings it would share"); exit(2)
    }
    guard let data = ProcessInfo.processInfo.environment["AGENT_WORKFORCE_DATA"], !data.isEmpty else {
        print("page-probe: set AGENT_WORKFORCE_DATA to the throwaway board's data folder, so this never reads this computer's own board token"); exit(2)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 60 + Double(urls.count) * (seconds + 20)) { print("page-probe TIMED OUT"); exit(1) }
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    runPageProbe(urls: urls, seconds: seconds, board: (host, first.port ?? (first.scheme == "https" ? 443 : 80))) { perPage, _ in
        print("page-probe: done, \(perPage.reduce(0, +)) refusals on \(perPage.count) pages"); exit(0)
    }
    app.run()
}

if CommandLine.arguments.contains("--kosmos-app-page-probe-selftest") {
    /* kosmos#8909 (redo): the probe's own control. A local listener serves one page twice, the same script both
       times (a fetch and a WebSocket to another site), once under a policy of connect-src 'self' and once with no
       policy. Under the policy the probe must print refusals naming that site; with none it must print none, or a
       refusal line would mean nothing. */
    setvbuf(stdout, nil, _IONBF, 0)
    setenv("AGENT_WORKFORCE_DATA", FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-page-probe-selftest-\(getpid())").path, 1)
    DispatchQueue.main.asyncAfter(deadline: .now() + 90) { print("page-probe selftest TIMED OUT"); exit(1) }
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let params = NWParameters.tcp
    params.requiredInterfaceType = .loopback
    params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    guard let listener = try? NWListener(using: params, on: .any) else { print("page-probe selftest: no listener"); exit(1) }
    let script = "<!doctype html><meta charset=utf-8><script>fetch('https://probe-elsewhere.invalid/f').catch(function(){});"
        + "try{new WebSocket('wss://probe-elsewhere.invalid/w')}catch(e){}"
        + "setTimeout(function(){fetch('https://probe-elsewhere.invalid/late?token=SELFTESTSECRET#frag').catch(function(){})},1000);</script>"
    listener.newConnectionHandler = { conn in
        conn.start(queue: .main)
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, _, _ in
            let head = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
            let target = head.split(separator: " ").dropFirst().first.map(String.init) ?? "/"
            let policy = target.hasPrefix("/policy") ? "Content-Security-Policy: connect-src 'self'\r\n" : ""
            let reply = "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\(policy)Content-Length: \(script.utf8.count)\r\nConnection: close\r\n\r\n" + script
            conn.send(content: reply.data(using: .utf8), completion: .contentProcessed { _ in conn.cancel() })
        }
    }
    listener.stateUpdateHandler = { state in
        guard case .ready = state, let port = listener.port?.rawValue else { return }
        let base = "http://127.0.0.1:\(port)"
        runPageProbe(urls: [URL(string: base + "/policy")!, URL(string: base + "/plain")!], seconds: 1.5, board: ("127.0.0.1", Int(port))) { perPage, lines in
            var bad = 0
            func row(_ ok: Bool, _ why: String) { if !ok { bad += 1 }; print((ok ? "PASS  " : "FAIL  ") + why) }
            row(perPage.count == 2, "both pages ran (\(perPage.count))")
            row(perPage.first ?? 0 >= 1, "under connect-src 'self' the page's connects elsewhere are reported (\(perPage.first ?? 0))")
            row(lines.contains { $0.contains("probe-elsewhere.invalid") }, "a reported refusal names what was refused")
            row(lines.contains { $0.contains("probe-elsewhere.invalid/late") }, "a connect made a second after load, in the offscreen window, is reported too")
            row(!lines.contains { $0.contains("SELFTESTSECRET") || $0.contains("token=") || $0.contains("#frag") }, "no printed line carries an address's query or fragment")
            row(lines.allSatisfy { $0.hasPrefix("enforced") }, "each line says the policy enforced it (a report-only policy would say so)")
            row(perPage.count == 2 && perPage[1] == 0, "CONTROL: with no policy nothing is reported (\(perPage.count == 2 ? perPage[1] : -1))")
            print(bad == 0 ? "page-probe-check: all good" : "page-probe-check: \(bad) wrong"); exit(bad == 0 ? 0 : 1)
        }
    }
    listener.start(queue: .main)
    app.run()
}

if CommandLine.arguments.contains("--kosmos-app-download-selftest") {
    /* #5167: MEASURES the download path in a real WKWebView driven by this app's own delegate, which the
       mode selftest's pure rows and the source-reading test cannot: that WebKit actually calls the pinned
       selectors, that a same-origin `<a download>` and a same-origin attachment land as files, that a
       redirect to another origin and a link to another origin save nothing, and that a saved file carries
       the quarantine mark. The page is served over HTTP on 127.0.0.1 (an ephemeral port); "another
       origin" is `localhost` on the same port. Files go to a temporary folder (downloadsDirOverride), never
       the real Downloads. Offscreen, and driven from JavaScript, like the filepanel selftest. It runs as a
       computer that runs agents (computerMode stays unset, which the policy treats as run); a connect computer is
       not driven live here. */
    setvbuf(stdout, nil, _IONBF, 0)
    /* Above the worst case of a run where NOTHING saves (each expected-file wait, 5s, runs out, then the 20s
       settle: well under 300s), so a product that saves nothing is judged, not timed out. The 5s is nominal: it is
       counted in 0.1s polls, which ran over twice as long on Agent1s. The three refused-folder waits
       (refusedWaitSeconds each, kosmos#8879) count toward it too: a run where nothing saved and they all ran out
       measured 213s on Agent1s, 11-21. */
    let dl = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-download-selftest-\(getpid())")
    AppDelegate.localLoadsAllowedForSelftest = true   // kosmos#10049: this run's "other site" is localhost on the same port
    AppDelegate.keptStoreForSelftest = [:]   // kosmos#8121: the kept list in memory for this run, never on disk
    AppDelegate.accountListForSelftest = { _, done in done(.onAccount) }   // kosmos#8121: every computer on the account unless a row says not
    DispatchQueue.main.asyncAfter(deadline: .now() + 300) {
        try? FileManager.default.removeItem(at: dl)
        print("download selftest TIMED OUT"); exit(1)
    }
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    try? FileManager.default.createDirectory(at: dl, withIntermediateDirectories: true)
    AppDelegate.downloadsDirOverride = dl
    var told: [String] = []
    AppDelegate.downloadAlertPresenter = { told.append($0) }
    /* #5167 (11-18): the question and Save panel offered when macOS refuses Downloads: recorded with the other alerts, and
       answered with a file in a second folder, as a person choosing another place would. */
    let elsewhere = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-download-selftest-elsewhere-\(getpid())")
    try? FileManager.default.createDirectory(at: elsewhere, withIntermediateDirectories: true)
    var elsewhereNames: [String] = []
    var onChosen: (String) -> Void = { _ in }   // review 3: set once the app delegate exists (the page-change arm)
    AppDelegate.saveElsewhereForSelftest = { asked, name in
        told.append(asked); elsewhereNames.append(name); onChosen(name); return elsewhere.appendingPathComponent(name)
    }
    // kosmos#8120: what the page would be told about each download, in order.
    var pageEvents: [[String: Any]] = []
    AppDelegate.downloadEventRecorder = { json in
        if let d = json.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] { pageEvents.append(o) }
    }
    var delivered: [String] = []   // kosmos#8120: the events the page actually ran
    AppDelegate.downloadEventDelivered = { delivered.append($0) }
    // A real failure and a policy refusal carry different titles (2026-10-27: a refusal is said too, not only logged).
    func failures() -> [String] { told.filter { $0.hasPrefix("Kosmos could not save that file: ") } }
    func refusals() -> [String] { told.filter { $0.hasPrefix("Kosmos did not save that file: ") } }
    // Every refusal asked for, shown or not (review 1): which sentence each refusal path says, apart from the guard's timing.
    var requested: [String] = []
    AppDelegate.refusalRequestedForSelftest = { requested.append($0) }
    func refusalAsked(_ part: String) -> Bool { requested.contains { $0.contains(part) } }
    var port: UInt16 = 0
    var heads: [String: String] = [:]   // kosmos#7952: each path's request head, lowercased
    func reply(_ path: String) -> String {
        let body = "kosmos " + path
        func ok(_ extra: String) -> String {
            "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: \(body.utf8.count)\r\n" + extra + "Connection: close\r\n\r\n" + body
        }
        switch path {
        case "/":
            let page = "<!doctype html><meta charset=utf-8>"
                + "<a id=same href=/same.txt?kdl=s1 download>a</a>"
                + "<a id=denied href=/denied.txt download>z</a>"
                + "<a id=denied2 href=/denied2.txt download>z2</a>"
                + "<a id=deniedatt href=/denied-att>z3</a>"
                + "<a id=att href=/att>b</a>"
                + "<a id=redir href=/redir download>c</a>"
                + "<a id=redir2 href=/redir2 download>g</a>"
                + "<a id=missing href=/missing?kdl=m1 download=missing.txt>h</a>"
                + "<a id=zip href=/pack.zip>i</a>"
                + "<a id=attstar href=/attstar>j</a>"
                + "<a id=foreignzip href=http://localhost:\(port)/pack2.zip>k</a>"
                + "<button id=frames onclick=\"document.body.insertAdjacentHTML('beforeend', '<iframe src=/attframe></iframe><iframe src=http://localhost:\(port)/attframe2></iframe><iframe src=/framedl></iframe>')\">l</button>"
                + "<a id=foreign href=http://localhost:\(port)/foreign.txt download>d</a>"
                + "<a id=foreignatt href=http://localhost:\(port)/att2>e</a>"
                + "<a id=last href=/last.txt download>f</a>"
                + "<a id=startvoid href=/start-void.txt download>v</a>"
                + "<a id=refused href=/api/agent/ana/files/download?name=refused.txt download>w</a>"
                + "<a id=htmlpage href=/htmlpage download=report.pdf>x</a>"
                + "<a id=busyzip href=/api/agent/ana/files/download-folder?dir= download=Files.zip>y</a>"
                + "<a id=askno href=/asked-no.txt?kdl=n1 download>m</a>"
                + "<a id=empty href=/empty>o</a>"
                + "<a id=gone href=/gone download=gone.pptx>r</a>"
                + "<a id=signin href=/signin download=report.pptx>p</a>"
                + "<a id=askyes href=/asked-yes.txt?kdl=y1 download>n</a>"
                + "<a id=modalno href=/modal-no.txt download>s</a>"
                + "<a id=modalvoid href=/modal-void.txt download>t</a>"
                + "<a id=modalyes href=/modal-yes.txt download>u</a>"
                + "<script>window.__probeReady = 1;</script>"
            return "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(page.utf8.count)\r\nConnection: close\r\n\r\n" + page
        case "/att": return ok("Content-Disposition: attachment; filename=\"att.txt\"\r\n")
        case "/denied-att": return ok("Content-Disposition: attachment; filename=\"denied3.txt\"\r\n")   // #5167 (11-18) review 5
        case "/attframe": return ok("Content-Disposition: attachment; filename=\"attframe.txt\"\r\n")
        case "/framedl":   // kosmos#7952: a frame inside the board page that asks for a same-origin download itself
            let page = "<!doctype html><meta charset=utf-8><a id=fd href=/framed.txt?kdl=f1 download>q</a><script>document.getElementById('fd').click()</script>"
            return "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(page.utf8.count)\r\nConnection: close\r\n\r\n" + page
        case "/attframe2": return ok("Content-Disposition: attachment; filename=\"attframe2.txt\"\r\n")
        case "/pack2.zip":
            let z = "PK not really a zip"
            return "HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Length: \(z.utf8.count)\r\nConnection: close\r\n\r\n" + z
        case "/attstar": return ok("Content-Disposition: attachment; filename*=UTF-8''%E6%96%87.txt\r\n")   // the board's own shape (server.js)
        case "/elsewhere":
            let page = "<!doctype html><meta charset=utf-8><a id=nb href=/nb.txt download>x</a><script>window.__probeReady = 1;</script>"
            return "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(page.utf8.count)\r\nConnection: close\r\n\r\n" + page
        case "/att2": return ok("Content-Disposition: attachment; filename=\"att2.txt\"\r\n")
        case "/pack.zip":
            let z = "PK not really a zip"
            return "HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Length: \(z.utf8.count)\r\nConnection: close\r\n\r\n" + z
        case "/signin":
            let page = "<!doctype html><title>Sign in</title>"
            return "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(page.utf8.count)\r\nConnection: close\r\n\r\n" + page
        case "/gone": return "HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        case "/empty": return "HTTP/1.1 204 No Content\r\nContent-Disposition: attachment; filename=\"empty.txt\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        case "/missing2": return "HTTP/1.1 500 Internal Server Error\r\nContent-Type: text/plain\r\nContent-Length: 4\r\nConnection: close\r\n\r\nboom"
        case "/api/agent/ana/files/download": return "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}"
        case "/htmlpage":
            let page = "<!doctype html><title>Sign in</title>"
            return "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: \(page.utf8.count)\r\nConnection: close\r\n\r\n" + page
        case "/api/agent/ana/files/download-folder": return "HTTP/1.1 429 Too Many Requests\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}"
        case "/missing": return "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain\r\nContent-Length: 9\r\nConnection: close\r\n\r\nnot found"
        case "/redir2": return "HTTP/1.1 302 Found\r\nLocation: /ok2.txt\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        case "/redir": return "HTTP/1.1 302 Found\r\nLocation: http://localhost:\(port)/redirected.txt\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        default: return ok("")
        }
    }
    let params = NWParameters.tcp
    params.requiredInterfaceType = .loopback   // nothing off this computer can reach it during a build
    params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    guard let listener = try? NWListener(using: params, on: .any) else {
        try? FileManager.default.removeItem(at: dl)
        print("download selftest: no listener"); exit(1)
    }
    listener.newConnectionHandler = { conn in
        conn.start(queue: .main)
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, _, _ in
            let head = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
            let target = head.split(separator: " ").dropFirst().first.map(String.init) ?? "/"
            let path = String(target.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first ?? "/")
            heads[path] = head.lowercased()   // kosmos#7952: what each request carried
            conn.send(content: reply(path).data(using: .utf8), completion: .contentProcessed { _ in conn.cancel() })
        }
    }
    let d = AppDelegate()
    let frame = NSRect(x: 0, y: 0, width: 600, height: 300)
    let web = AppDelegate.makeWebView(frame: frame, delegate: d)
    d.webView = web   // as the app sets it: a navigation that becomes a download ends its provisional load
    let win = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: frame.width, height: frame.height),
                       styleMask: [.titled], backing: .buffered, defer: false)
    win.contentView = web
    win.orderFrontRegardless()
    func load(then: @escaping () -> Void) {
        // The old page's ready mark is cleared first, so the poll waits for the NEW page, never the old one.
        web.evaluateJavaScript("window.__probeReady = 0") { _, _ in
            web.load(URLRequest(url: URL(string: "http://127.0.0.1:\(port)/")!))
        }
        func poll(_ tries: Int) {
            web.evaluateJavaScript("window.__probeReady === 1 && location.host === '127.0.0.1:\(port)'") { r, _ in
                if (r as? Bool) == true { then(); return }
                guard tries > 0 else {
                    try? FileManager.default.removeItem(at: dl)
                    print("download selftest PAGE NEVER LOADED: the probe page (this can be the app's own response policy)"); exit(1)
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { poll(tries - 1) }
            }
        }
        poll(150)
    }
    var leftBoard: [String] = []
    var notBoardStayed = false
    var liveAsked: [String] = []
    var modalAsked = 0
    var questionWaited = false   // review 3: the Allow question did not open while a download alert was up
    /* Before the rows are read, the messages are waited for (up to 20s), so a busy build box cannot fail a good
       product on a message that came late. Four FAILURES come from the arms (the 404, the web page, the refused-Downloads voided choice, and the voided
       Allow), and only those are counted here: refusals are said too, but how many reach the screen depends on the
       guard's timing; a run that says fewer failures is judged as it stands. */
    func settled(_ go: @escaping () -> Void, tries: Int = 200) {
        // #5167 (11-06) review 2: the uncreatable file's failure came first; since 11-18 that is a question, and the fourth
        // failure is the refused-Downloads arm's voided choice ("The page changed while you chose").
        if failures().count >= 4 || tries == 0 { go(); return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { settled(go, tries: tries - 1) }
    }
    /* The per-computer question through a real click: the probe page is treated as a Kosmos+ computer that
       must be asked. Don't Allow saves nothing (and holds); then, asked fresh, Allow saves. */
    func askArm(then: @escaping () -> Void) {
        AppDelegate.askAboutHostForSelftest = "127.0.0.1"
        var reply = false
        AppDelegate.downloadPermissionPresenter = { host, answer in liveAsked.append(host); answer(reply) }
        click("askno") {
            d.allowedDownloadHosts = []
            reply = true
            d.resetDownloadAsks()
            click("askyes", expect: "asked-yes.txt") {
                AppDelegate.askAboutHostForSelftest = nil
                AppDelegate.downloadPermissionPresenter = nil
                d.allowedDownloadHosts = []
                d.resetDownloadAsks()
                then()
            }
        }
    }
    /* The real question's own branch (the one a Kosmos+ computer meets), with only runModal stood in for:
       Don't Allow saves nothing; an Allow given while the page committed again is void, saves nothing and is
       said; then, asked fresh, Allow saves. */
    var voidAlwaysKept = true   // kosmos#8121 review 1: read once the voided Always Allow has settled
    func modalArm(then: @escaping () -> Void) {
        AppDelegate.askAboutHostForSelftest = "127.0.0.1"
        var answer: () -> Bool = { false }
        AppDelegate.allowAnswerForSelftest = { modalAsked += 1; return answer() }
        click("modalno") {
            d.resetDownloadAsks()
            answer = { d.pageCommits += 1; return true }   // the page commits while the person is asked
            AppDelegate.alwaysAnswerForSelftest = true   // kosmos#8121 review 1: and it was Always Allow that was pressed
            click("modalvoid") {
                AppDelegate.alwaysAnswerForSelftest = false
                voidAlwaysKept = d.alwaysAllowedHosts.contains("127.0.0.1")
                d.resetDownloadAsks()
                answer = { true }
                /* Review 3: the question waits while a download alert is on screen. One stands up here until the
                   question has been REQUESTED (review 4: a timer started before the page load could pass before the
                   question existed), then for half a second more; it must not be asked meanwhile, and must be asked,
                   and save, once the alert is gone. Requested-but-never-seen fails the row rather than passing it. */
                let askedBefore = modalAsked
                d.alertsOnScreen = 1
                func holdUntilRequested(_ tries: Int) {
                    if d.downloadAsks["127.0.0.1"] != nil {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                            questionWaited = modalAsked == askedBefore && d.downloadAsks["127.0.0.1"] != nil
                            d.alertsOnScreen = 0
                        }
                    } else if tries > 0 {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { holdUntilRequested(tries - 1) }
                    } else {
                        d.alertsOnScreen = 0   // never requested: questionWaited stays false and the row fails
                    }
                }
                holdUntilRequested(400)   // 20 s, as `settled` allows a busy build box (review 5)
                click("modalyes", expect: "modal-yes.txt") {
                    AppDelegate.askAboutHostForSelftest = nil
                    AppDelegate.allowAnswerForSelftest = nil
                    d.allowedDownloadHosts = []
                    d.resetDownloadAsks()
                    then()
                }
            }
        }
    }
    /* A page that is not the board (localhost on the same port: not the host the board was loaded as)
       asking for a download from its own origin: refused (and said, as a refusal), and the page stays. */
    func notBoard(then: @escaping () -> Void) {
        web.load(URLRequest(url: URL(string: "http://localhost:\(port)/elsewhere")!))
        func poll(_ tries: Int) {
            web.evaluateJavaScript("window.__probeReady === 1 && location.host === 'localhost:\(port)'") { r, _ in
                if (r as? Bool) == true {
                    web.evaluateJavaScript("document.getElementById('nb').click()") { _, _ in }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                        notBoardStayed = web.url?.path == "/elsewhere"
                        then()
                    }
                    return
                }
                guard tries > 0 else {
                    try? FileManager.default.removeItem(at: dl)
                    print("download selftest PAGE NEVER LOADED: the non-board page (this can be the app's own response policy)"); exit(1)
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { poll(tries - 1) }
            }
        }
        poll(150)
    }
    func saved(_ name: String) -> Bool { FileManager.default.fileExists(atPath: dl.appendingPathComponent(name).path) }
    func all7952() -> [String] { ((try? FileManager.default.contentsOfDirectory(atPath: dl.path)) ?? []).sorted() }   // kosmos#7952: every saved name
    /* A click that should save a file waits for that file (up to 5s), so a busy build box cannot fail a
       good product on a fixed sleep. One that should save nothing waits 2s. The folder is read only after
       the arms that follow (kosmos#7952's, then the question arms) and their waits, so a late file from an
       earlier click is already there to be counted. */
    func click(_ id: String, expect: String? = nil, then: @escaping () -> Void) {
        load {
            web.evaluateJavaScript("document.getElementById('\(id)').click()") { _, _ in }
            func wait(_ tries: Int) {
                if let e = expect, saved(e) || tries == 0 { then(); return }
                if expect == nil && tries == 0 {
                    if web.url?.host != "127.0.0.1" { leftBoard.append(id) }
                    then(); return
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { wait(tries - 1) }
            }
            wait(expect == nil ? 20 : 50)
        }
    }
    listener.stateUpdateHandler = { state in
        guard case .ready = state, port == 0, let p = listener.port?.rawValue else { return }
        port = p
        d.badgeOrigin = ("127.0.0.1", Int(p))   // as loadBoard sets it: this page is the board
        // kosmos#7952 review 3: the page commits between an allowed download's answer and its start.
        AppDelegate.beforeAllowedStartForSelftest = { r in if r.url?.path == "/start-void.txt" { d.pageCommits += 1 } }
        // This loopback page stands in for a Kosmos+ computer's (markBoardDownloadsForSelftest) for the arms about the
        // mark: the page's own download, the frames, the voided start, the refused download, the web page answered
        // for one, and the Allow question (askArm). Every other arm runs the path this computer's own board ships on,
        // WebKit's own download.
        func mark(_ on: Bool, then: @escaping () -> Void) { AppDelegate.markBoardDownloadsForSelftest = on; then() }
        /* #5167 (11-06): a file WebKit could not create (the folder made unwritable for this one click) says the system's
           reason, as the operator's "Cannot create file" did not. Restored before every other arm. */
        chmod(dl.path, 0o500)
        /* Review 1: whenDenied restores the folder once the third failure is said, not after click's fixed wait, so a
           slow answer is still refused by the read-only folder rather than landing after it is writable again.
           whenAsked restores nothing: the folder stays 0500 until whenDenied ends.
           kosmos#8879: each wait ends by the uptime clock (not the wall clock), refusedWaitSeconds after it began, and
           one that runs out prints ranOut's line, with the time it waited, before going on. */
        let refusedWaitSeconds = 15.0
        func now8879() -> TimeInterval { ProcessInfo.processInfo.systemUptime }
        func cannotCreate() -> Int { told.filter({ $0.contains("Cannot create file") }).count }
        /* kosmos#11713: the 0.8.71 cut's third refusal never came, and its output could not say whether the click was
           lost or the download began late. Paths and file names only, never a request head; decides nothing. */
        var listing = false, listed = false
        func holds(_ u: URL) -> String { ((try? FileManager.default.contentsOfDirectory(atPath: u.path)) ?? []).filter({ $0.hasPrefix("denied") }).sorted().joined(separator: ", ") }
        func asked(_ n: Int) -> String {
            ["/denied.txt", "/denied2.txt", "/denied-att"].enumerated().map { i, p in
                p + (i >= n ? " (not clicked yet)" : heads[p] == nil ? " no" : " yes") }.joined(separator: ", ")
        }
        func listNow(_ when: String) {
            guard listing && !listed else { return }
            listed = true
            print("download selftest wait detail (kosmos#11713): " + when + " [" + holds(dl) + "]; by then the test server was asked for " + asked(3))
        }
        func listLater(began: TimeInterval = now8879()) {
            let mode = (try? FileManager.default.attributesOfItem(atPath: dl.path)[.posixPermissions] as? Int) ?? 0o700
            if mode & 0o200 == 0 {
                if now8879() - began < 60 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { listLater(began: began) } }
                return
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 5.0) { listNow("5s after the download folder was writable again it holds") }
        }
        func ranOut(_ n: Int, _ began: TimeInterval) {
            print("download selftest WAIT RAN OUT (kosmos#8879): waited \(Int(now8879() - began))s without \"Cannot create file\" number \(n) (seen \(cannotCreate()))")
            if !listing { listing = true; listLater() }
            print("download selftest wait detail (kosmos#11713): the test server was asked for " + asked(n)
                  + "; the Save-panel folder holds [" + holds(elsewhere) + "]")
        }
        func whenAsked(_ n: Int, began: TimeInterval = now8879(), _ then: @escaping () -> Void) {
            if cannotCreate() >= n { then(); return }
            if now8879() - began >= refusedWaitSeconds { ranOut(n, began); then(); return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { whenAsked(n, began: began, then) }
        }
        func whenDenied(began: TimeInterval = now8879(), _ then: @escaping () -> Void) {
            if cannotCreate() >= 3 { chmod(dl.path, 0o700); then(); return }
            if now8879() - began >= refusedWaitSeconds { ranOut(3, began); chmod(dl.path, 0o700); then(); return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { whenDenied(began: began, then) }
        }
        /* #5167 (11-18) review 3: a second refused file whose page changes while the person chooses (onChosen, as the
           start-void arm does for kosmos#7952) must not be saved: the restart's page guard can fail live. */
        onChosen = { name in if name == "denied2.txt" { d.pageCommits += 1 } }
        // One click at a time: two download clicks in one turn leave WebKit only the second (measured).
        load { web.evaluateJavaScript("document.getElementById('denied').click()") { _, _ in }; whenAsked(1) {
               web.evaluateJavaScript("document.getElementById('denied2').click()") { _, _ in }; whenAsked(2) {
               /* Review 5: an attachment (WebKit's own download, unmarked) refused on a Kosmos+ computer's page is restarted
                  marked same-origin, or the tunnel would refuse it (403). */
               mark(true) { web.evaluateJavaScript("document.getElementById('deniedatt').click()") { _, _ in }; whenDenied { mark(false) {
        mark(true) { click("same", expect: "same.txt") { mark(false) { click("att", expect: "att.txt") { click("redir2", expect: "ok2.txt") { click("missing") { click("empty") { click("gone") { click("signin") { click("zip", expect: "pack.zip") { click("attstar", expect: "\u{6587}.txt") { click("foreignzip") { mark(true) { click("frames") { mark(false) { notBoard { click("redir") { click("foreign") { click("foreignatt") { click("last", expect: "last.txt") { mark(true) { click("startvoid") { click("refused") { click("htmlpage") { mark(false) { click("busyzip") { mark(true) { askArm { mark(false) { modalArm { settled {
            var bad = 0, ran = 0
            listNow("when the rows began the download folder holds")
            func row(_ ok: Bool, _ why: String) { ran += 1; if !ok { bad += 1 }; print((ok ? "PASS  " : "FAIL  ") + why) }
            // The per-computer question (a Kosmos+ name's holder runs its tunnel), driven directly: no Kosmos+
            // computer can be served here. Its answers are held in memory only.
            var asked: [String] = []
            var reply = false
            AppDelegate.downloadPermissionPresenter = { host, answer in asked.append(host); answer(reply) }
            var got: [Bool] = []
            d.committedPageURL = URL(string: "http://127.0.0.1:\(port)/")
            d.mayDownload { got.append($0) }
            row(asked.isEmpty && got == [true], "this computer's own board is never asked about")
            d.committedPageURL = URL(string: "https://amy.kosmosplus.com/")
            d.mayDownload { got.append($0) }
            d.mayDownload { got.append($0) }
            row(asked == ["amy.kosmosplus.com"] && got == [true, false, false],
                "A KOSMOS+ COMPUTER IS ASKED ABOUT ONCE, and Don't Allow holds without asking again (asked \(asked), got \(got))")
            reply = true
            d.committedPageURL = URL(string: "https://josh.kosmosplus.com/#kst=x")
            d.mayDownload { got.append($0) }
            d.mayDownload { got.append($0) }
            row(asked.count == 2 && got.suffix(2) == [true, true] && d.allowedDownloadHosts == ["josh.kosmosplus.com"],
                "Allow holds for that computer only, for this run, and is not asked again (\(d.allowedDownloadHosts))")
            /* kosmos#8121: Always Allow, kept across a quit (a quit stood in for by clearing this run's answers, with the saved
               list left as it is), in its own preferences suite, never the person's. Saved and put back around these rows. */
            do {
                AppDelegate.keptWrite(nil)
                let keptAllowed = d.allowedDownloadHosts, keptAsked = asked, keptReply = reply, keptPage = d.committedPageURL
                func quit() { d.allowedDownloadHosts = []; d.resetDownloadAsks() }
                func on(_ host: String) { d.committedPageURL = URL(string: "https://\(host)/") }
                var g: [Bool] = []
                quit(); asked = []; reply = true; AppDelegate.alwaysAnswerForSelftest = true
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }
                quit(); d.mayDownload { g.append($0) }
                row(asked == ["nadia.kosmosplus.com"] && g == [true, true],
                    "kosmos#8121: ALWAYS ALLOW IS NOT ASKED AGAIN AFTER A QUIT (asked \(asked), got \(g))")
                AppDelegate.alwaysAnswerForSelftest = false; asked = []; g = []
                on("omar.kosmosplus.com"); d.mayDownload { g.append($0) }
                quit(); d.mayDownload { g.append($0) }
                row(asked == ["omar.kosmosplus.com", "omar.kosmosplus.com"] && g == [true, true],
                    "kosmos#8121: CONTROL: a plain Allow lasts this run only, and is asked again after a quit (asked \(asked))")
                AppDelegate.alwaysAnswerForSelftest = true; reply = false; asked = []; g = []
                on("pia.kosmosplus.com"); d.mayDownload { g.append($0) }
                quit(); d.mayDownload { g.append($0) }
                row(asked.count == 2 && g == [false, false] && !d.alwaysAllowedHosts.contains("pia.kosmosplus.com"),
                    "kosmos#8121: A DON'T ALLOW IS NEVER KEPT past a quit, so nobody is stuck on a misclick (asked \(asked.count))")
                reply = true; asked = []; g = []
                on("quinn.kosmosplus.com"); d.mayDownload { g.append($0) }
                row(asked == ["quinn.kosmosplus.com"] && d.alwaysAllowedHosts == ["nadia.kosmosplus.com", "quinn.kosmosplus.com"],
                    "kosmos#8121: Always Allow covers that computer only; another computer is still asked (\(d.alwaysAllowedHosts.sorted()))")
                AppDelegate.alwaysAnswerForSelftest = false
                asked = []; g = []
                on("rae.kosmosplus.com"); d.mayDownload { g.append($0) }   // a plain Allow, this run
                d.forgetAlwaysAllowedComputers(nil)
                d.mayDownload { g.append($0) }   // no quit: Forget itself must clear this run's Allow
                row(asked == ["rae.kosmosplus.com", "rae.kosmosplus.com"],
                    "kosmos#8121 review 1: FORGET ALSO CLEARS THIS RUN'S ALLOWS, so the next download asks now (asked \(asked))")
                quit(); asked = []; g = []
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }
                row(asked == ["nadia.kosmosplus.com"] && d.alwaysAllowedHosts.isEmpty,
                    "kosmos#8121: FORGET ALWAYS-ALLOWED COMPUTERS asks again (asked \(asked))")
                AppDelegate.keptStoreForSelftest?[AppDelegate.alwaysAllowedComputersKey] = (["evil.example.com", "login.kosmosplus.com", "x.kosmosplus.com.evil.com", "Nadia.KosmosPlus.com", "xn--80ak6aa92e.kosmosplus.com"]
                          as [String])
                row(d.alwaysAllowedHosts == ["nadia.kosmosplus.com"],
                    "kosmos#8121: a saved list keeps only Kosmos+ computers, never another site or the sign-in (\(d.alwaysAllowedHosts.sorted()))")
                /* kosmos#8121 re-land (#8133): a kept name counts only while the board lists it on THIS account. */
                var verdict = AccountVerdict.onAccount
                var checked: [String] = []
                AppDelegate.accountListForSelftest = { h, done in checked.append(h); done(verdict) }
                AppDelegate.keptWrite(["nadia.kosmosplus.com"])
                quit(); asked = []; g = []; reply = true
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }
                row(checked == ["nadia.kosmosplus.com"] && asked.isEmpty && g == [true],
                    "kosmos#8121: CONTROL: a kept computer on this account is checked and not asked (checked \(checked), asked \(asked))")
                verdict = .notOnAccount
                quit(); asked = []; g = []; checked = []; reply = false
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }
                row(checked == ["nadia.kosmosplus.com"] && asked == ["nadia.kosmosplus.com"] && g == [false] && d.alwaysAllowedHosts.isEmpty,   // review 4: one read, its answer reused for the offer
                    "kosmos#8121: A KEPT NAME NOW ON ANOTHER ACCOUNT IS ASKED ABOUT, AND FORGOTTEN (asked \(asked), kept \(d.alwaysAllowedHosts.sorted()))")
                verdict = .unknown
                AppDelegate.keptWrite(["nadia.kosmosplus.com"])
                quit(); asked = []; g = []; checked = []; reply = true
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }; d.mayDownload { g.append($0) }
                row(checked == ["nadia.kosmosplus.com"] && asked == ["nadia.kosmosplus.com"] && g == [true, true] && d.alwaysAllowedHosts == ["nadia.kosmosplus.com"],   // review 4: one read, its answer reused for the offer
                    "kosmos#8121: AN ACCOUNT LIST THAT CANNOT BE READ ASKS (once a run), and keeps the name (checked \(checked), asked \(asked))")
                /* Review 3: the real list answers later, so these hold the answer and give it after something happens. */
                var held: [(AccountVerdict) -> Void] = []
                AppDelegate.accountListForSelftest = { h, done in checked.append(h); held.append(done) }
                func land(_ v: AccountVerdict) { let h = held; held = []; for f in h { f(v) } }
                AppDelegate.keptWrite(["nadia.kosmosplus.com"])
                quit(); asked = []; g = []; checked = []; reply = true
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }; d.mayDownload { g.append($0) }
                let joined = checked.count == 1 && g.isEmpty
                land(.onAccount)
                row(joined && g == [true, true] && asked.isEmpty,
                    "kosmos#8121 review 3: A SECOND DOWNLOAD DURING THE CHECK WAITS FOR IT: one check, both answered (checked \(checked), got \(g))")
                quit(); asked = []; g = []; checked = []
                let toldBefore = told.count
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }
                d.pageCommits += 1   // the page commits again while the list is read
                land(.onAccount)
                row(g == [false] && asked.isEmpty && d.keptConfirmedAt["nadia.kosmosplus.com"] == nil && told.count == toldBefore + 1,
                    "kosmos#8121 review 3: A PAGE CHANGED DURING THE CHECK SAVES NOTHING, confirms nothing, and says so once (got \(g))")
                quit(); asked = []; g = []; checked = []
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }
                d.forgetAlwaysAllowedComputers(nil)   // Forget pressed while the list is read
                land(.onAccount)   // the check's answer
                land(.onAccount)   // nothing is held here: the question reuses the check's fresh reading (checked stays 1)
                row(g == [true] && asked == ["nadia.kosmosplus.com"] && d.keptConfirmedAt.isEmpty && checked.count == 1,   // review 6: one reading, reused
                    "kosmos#8121 review 3: FORGET PRESSED DURING THE CHECK WINS: the computer is asked about (asked \(asked))")
                AppDelegate.accountListForSelftest = { h, done in checked.append(h); done(.onAccount) }
                AppDelegate.keptWrite(["nadia.kosmosplus.com"])
                quit(); asked = []; g = []; checked = []
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }; d.mayDownload { g.append($0) }
                let withinHour = checked.count
                AppDelegate.keptConfirmLasts = 0   // the hour is up
                d.mayDownload { g.append($0) }
                AppDelegate.keptConfirmLasts = 3600
                row(withinHour == 1 && checked.count == 2 && g == [true, true, true] && asked.isEmpty,
                    "kosmos#8121 review 3: A CONFIRMATION LASTS AN HOUR, NOT THE RUN: read again once it is up (checked \(checked.count))")
                AppDelegate.accountListForSelftest = { h, done in checked.append(h); done(.unknown) }
                AppDelegate.keptWrite(nil); AppDelegate.alwaysAnswerForSelftest = true
                quit(); asked = []; g = []; checked = []
                on("sam.kosmosplus.com"); d.mayDownload { g.append($0) }
                row(asked == ["sam.kosmosplus.com"] && g == [true] && d.alwaysAllowedHosts.isEmpty,
                    "kosmos#8121 review 3: ALWAYS ALLOW IS NOT OFFERED for a computer the list does not confirm (kept \(d.alwaysAllowedHosts.sorted()))")
                /* Review 7 (#8120): what the page is told on the account-check path, counted through willAsk ("asking"). */
                do {
                    var asks = 0
                    func dl() { d.mayDownload(willAsk: { asks += 1 }) { g.append($0) } }
                    var held2: [(AccountVerdict) -> Void] = []
                    AppDelegate.accountListForSelftest = { h, done in checked.append(h); held2.append(done) }
                    func land2(_ v: AccountVerdict) { let h = held2; held2 = []; for f in h { f(v) } }
                    AppDelegate.keptWrite(["uma.kosmosplus.com"]); reply = true
                    quit(); asked = []; g = []; checked = []; asks = 0
                    on("uma.kosmosplus.com"); dl(); land2(.onAccount)
                    let confirmedAsks = asks
                    quit(); asked = []; g = []; checked = []; asks = 0
                    // The real question answers later, so the second download joins it: the presenter holds its answer here.
                    let realPresenter = AppDelegate.downloadPermissionPresenter
                    var heldAnswer: ((Bool) -> Void)?
                    AppDelegate.downloadPermissionPresenter = { h, answer in asked.append(h); heldAnswer = answer }
                    on("uma.kosmosplus.com"); dl(); dl(); land2(.unknown)
                    heldAnswer?(true)
                    AppDelegate.downloadPermissionPresenter = realPresenter
                    let unknownAsks = asks, unknownGot = g
                    quit(); asked = []; g = []; checked = []; asks = 0
                    on("uma.kosmosplus.com"); dl(); d.pageCommits += 1; land2(.onAccount)
                    let changedAsks = asks, changedGot = g
                    row(confirmedAsks == 0 && unknownAsks == 2 && unknownGot == [true, true] && changedAsks == 0 && changedGot == [false],
                        "kosmos#8121 review 7: THE PAGE IS TOLD asking ONLY WHEN IT IS ASKED: confirmed 0, two joined and unconfirmed 2, page changed 0 (\(confirmedAsks)/\(unknownAsks)/\(changedAsks))")
                    // Review 7: a download clicked on the new page joins the check and is judged by its own page.
                    quit(); asked = []; g = []; checked = []; asks = 0
                    on("uma.kosmosplus.com"); dl(); d.pageCommits += 1; dl(); land2(.onAccount)
                    row(g == [false, true] && checked.count == 1,
                        "kosmos#8121 review 7: A PAGE CHANGE VOIDS ONLY THE DOWNLOADS FROM THE OLD PAGE; one from the new page goes on (got \(g))")
                    AppDelegate.keptWrite(nil)
                }
                AppDelegate.accountListForSelftest = { h, done in checked.append(h); done(.onAccount) }
                // Review 4: an Always Allow pressed this run is re-read after the hour too, not allowed for the run.
                AppDelegate.accountListForSelftest = { h, done in checked.append(h); done(.onAccount) }
                quit(); asked = []; g = []; checked = []
                on("tess.kosmosplus.com"); d.mayDownload { g.append($0) }; d.mayDownload { g.append($0) }
                let beforeHour = checked.count
                AppDelegate.keptConfirmLasts = 0
                d.mayDownload { g.append($0) }
                AppDelegate.keptConfirmLasts = 3600
                row(asked == ["tess.kosmosplus.com"] && beforeHour == 1 && checked.count == 2 && g == [true, true, true] && !d.allowedDownloadHosts.contains("tess.kosmosplus.com"),
                    "kosmos#8121 review 4: AN ALWAYS ALLOW PRESSED THIS RUN IS READ AGAIN AFTER THE HOUR, never allowed for the run (checked \(checked.count))")
                AppDelegate.alwaysAnswerForSelftest = false
                /* Review 5: the hour is on the wall clock, so a Mac asleep for days reads the list again on waking, and a
                   clock set back (a confirmation in the future) is expired too. */
                let realClock = AppDelegate.keptClock
                var fake: TimeInterval = 1_000_000
                AppDelegate.keptClock = { fake }
                AppDelegate.keptWrite(["tess.kosmosplus.com"])
                quit(); asked = []; g = []; checked = []
                on("tess.kosmosplus.com"); d.mayDownload { g.append($0) }   // read and confirmed at 1,000,000
                fake += 3 * 86_400; d.mayDownload { g.append($0) }   // three days later (asleep: uptime would not have moved)
                fake = 1_000_000 - 60; d.mayDownload { g.append($0) }   // the clock set back past the reading
                AppDelegate.keptClock = realClock
                row(checked.count == 3 && g == [true, true, true] && asked.isEmpty,
                    "kosmos#8121 review 5: THE HOUR IS WALL-CLOCK TIME: read again after days asleep, and after the clock is set back (checked \(checked.count))")
                // Review 4: Don't Allow on a kept computer forgets it, so Reload asks, whatever the list says then.
                AppDelegate.keptWrite(["nadia.kosmosplus.com"])
                AppDelegate.accountListForSelftest = { h, done in checked.append(h); done(.unknown) }
                quit(); asked = []; g = []; checked = []; reply = false
                on("nadia.kosmosplus.com"); d.mayDownload { g.append($0) }
                AppDelegate.accountListForSelftest = { h, done in checked.append(h); done(.onAccount) }
                d.resetDownloadAsks()   // View > Reload clears the refusals and the unconfirmed
                reply = true; d.mayDownload { g.append($0) }
                row(asked == ["nadia.kosmosplus.com", "nadia.kosmosplus.com"] && g == [false, true] && d.alwaysAllowedHosts.isEmpty,
                    "kosmos#8121 review 4: DON'T ALLOW ON A KEPT COMPUTER FORGETS IT, so Reload asks (asked \(asked.count), kept \(d.alwaysAllowedHosts.sorted()))")
                AppDelegate.accountListForSelftest = { _, done in done(.onAccount) }
                AppDelegate.keptWrite(nil)
                quit(); d.allowedDownloadHosts = keptAllowed; asked = keptAsked; reply = keptReply; d.committedPageURL = keptPage
            }
            row(liveAsked == ["127.0.0.1", "127.0.0.1"] && !saved("asked-no.txt") && saved("asked-yes.txt"),
                "THROUGH A REAL CLICK: a computer that must be asked saves nothing on Don't Allow, and saves on Allow (asked \(liveAsked))")
            let voided = told.filter { $0.contains("The page changed while you were asked") }
            row(modalAsked == 3 && !saved("modal-no.txt"),
                "THE REAL ALLOW QUESTION (only its modal stood in for): Don't Allow saves nothing (asked \(modalAsked) of 3)")
            row(!voidAlwaysKept, "kosmos#8121 review 1: AN ALWAYS ALLOW PRESSED WHILE THE PAGE CHANGED IS VOID AND NOT KEPT")
            row(!saved("modal-void.txt") && voided.count == 1,
                "AN ALLOW GIVEN WHILE THE PAGE COMMITTED AGAIN IS VOID: nothing saved, and said once (\(voided.count))")
            row(saved("modal-yes.txt"), "asked fresh, the real question's Allow saves")
            let refusedSaid = told.filter { $0.contains("The download was refused (the answer was 403)") }
            row(!saved("refused.txt") && refusedSaid.count == 1,
                "kosmos#7952: A REFUSED (403) DOWNLOAD THE APP STARTED IS SAID, once, and saves nothing, EVEN ON A FILES ROUTE (\(refusedSaid.count))")
            row(!saved("report.pdf") && !all7952().contains { $0.hasSuffix(".html") },
                "kosmos#7952: A WEB PAGE ANSWERED FOR A DOWNLOAD THE APP STARTED IS NOT SAVED, under any name (saw: \(all7952().joined(separator: ", ")))")
            let busySaid = told.filter { $0.contains("Another folder is still downloading") }
            row(!saved("Files.zip") && busySaid.count == 1,
                "kosmos#7952: A BUSY DOWNLOAD FOLDER (429) IS SAID IN ITS OWN WORDS, once (\(busySaid.count))")
            let notStarted = told.filter { $0.contains("The page changed before the download began") }
            row(!saved("start-void.txt") && heads["/start-void.txt"] == nil && notStarted.count == 1,
                "kosmos#7952: A PAGE THAT COMMITS BEFORE AN ALLOWED DOWNLOAD STARTS VOIDS IT: nothing asked, nothing saved, said once (\(notStarted.count))")
            row(saved("same.txt"), "a same-origin <a download> is saved")
            row((heads["/same.txt"] ?? "").contains("\r\nsec-fetch-site: same-origin\r\n"), "kosmos#7952: THE PAGE'S OWN DOWNLOAD SAYS SAME-ORIGIN, so the Kosmos+ tunnel gives it the board's token")
            row(heads["/framed.txt"] != nil && !(heads["/framed.txt"] ?? "").contains("sec-fetch-site: same-origin"), "kosmos#7952: A FRAME INSIDE THE PAGE IS NEVER MARKED SAME-ORIGIN, even at the board's own origin (asked: \(heads["/framed.txt"] != nil))")
            row(saved("att.txt"), "a same-origin attachment response is saved, under its own name")
            row(saved("ok2.txt"), "a same-origin redirect is followed and saved")
            row(!saved("missing.txt") && !saved("empty.txt") && !saved("report.pptx") && !saved("gone.pptx"),
                "AN ERROR PAGE (404) IS NOT SAVED under the file's name, nor an empty 204 (a link or a download: the board's refusal), nor a sign-in page answered for a .pptx")
            row(saved("pack.zip"), "a board file the window cannot show (a plain link to a .zip) is saved, not dropped")
            row(!saved("redirected.txt"), "A REDIRECT TO ANOTHER ORIGIN SAVES NOTHING")
            row(!saved("foreign.txt"), "a download link to another origin saves nothing (WebKit treats it as a plain link)")
            row(!saved("att2.txt"), "AN ATTACHMENT FROM ANOTHER ORIGIN SAVES NOTHING")
            // WebKit marks every download itself, so the row reads THIS app's mark: its agent name.
            var qbuf = [UInt8](repeating: 0, count: 512)
            let qn = getxattr(dl.appendingPathComponent("same.txt").path, "com.apple.quarantine", &qbuf, qbuf.count, 0, 0)
            let qmark = qn > 0 ? String(decoding: qbuf[0..<qn], as: UTF8.self) : ""
            row(qmark.contains(";Kosmos;"), "a saved file carries THIS APP's quarantine mark (\(qmark))")
            let all = (try? FileManager.default.contentsOfDirectory(atPath: dl.path)) ?? []
            row(saved("\u{6587}.txt"), "the board's own attachment header (filename*=UTF-8'') is saved under its decoded name")
            row(!saved("pack2.zip") && !leftBoard.contains("foreignzip"), "A FILE FROM ANOTHER ORIGIN THE WINDOW CANNOT SHOW IS NOT SAVED, and the board stays")
            row(!saved("attframe.txt") && !saved("attframe2.txt"), "A FRAME LOADING AN ATTACHMENT SAVES NOTHING, from the board's origin or another")
            row(!saved("nb.txt") && notBoardStayed, "A PAGE THAT IS NOT THE BOARD CANNOT SAVE ITS OWN FILE, and stays in the window")
            row(all.sorted() == ["asked-yes.txt", "att.txt", "framed.txt", "last.txt", "modal-yes.txt", "ok2.txt", "pack.zip", "same.txt", "\u{6587}.txt"], "nothing else was saved (saw: \(all.sorted().joined(separator: ", ")))")
            let denied = told.filter { $0.contains("(Cannot create file: Permission denied)") }
            row(!saved("denied.txt") && !saved("denied2.txt") && !saved("denied3.txt") && denied.count == 3, "#5167 (11-06): A FILE WEBKIT COULD NOT CREATE SAYS WHY, in the system's words (\(denied.count))")
            /* #5167 (11-18): macOS refusing Downloads asks where else to save (one question, with where to allow it), and a
               place chosen there gets the file, marked as downloaded. CONTROL: nothing landed in the refused folder (row above). */
            let refusedAsk = denied.filter { $0.hasPrefix(downloadRefusedTitle + ": ") && !$0.contains("System Settings") }
            let there = elsewhere.appendingPathComponent("denied.txt")
            var tmark = [UInt8](repeating: 0, count: 256)
            let tn = getxattr(there.path, "com.apple.quarantine", &tmark, tmark.count, 0, 0)
            row(refusedAsk.count == 3 && elsewhereNames.sorted() == ["denied.txt", "denied2.txt", "denied3.txt"] && (try? String(contentsOf: there, encoding: .utf8)) == "kosmos /denied.txt"
                && tn > 0 && String(decoding: tmark[0..<tn], as: UTF8.self).contains(";Kosmos;"),
                "#5167 (11-18): REFUSED DOWNLOADS ASKS WHERE ELSE TO SAVE, and the place chosen gets the file, marked (asked \(refusedAsk.count), offered \(elsewhereNames.joined(separator: ", ")))")
            row(FileManager.default.fileExists(atPath: elsewhere.appendingPathComponent("denied3.txt").path)
                && (heads["/denied-att"] ?? "").contains("\r\nsec-fetch-site: same-origin\r\n"),
                "#5167 (11-18) review 5: ON A KOSMOS+ PAGE A REFUSED ATTACHMENT IS ASKED FOR AGAIN MARKED SAME-ORIGIN, and saved where chosen")
            // Review 6: CONTROL: on this computer's own board the restart goes out unmarked, so the row above can fail.
            row(heads["/denied.txt"] != nil && !(heads["/denied.txt"] ?? "").contains("\r\nsec-fetch-site: same-origin\r\n"),
                "#5167 (11-18) CONTROL: on this computer's own board the restart is NOT marked same-origin")
            let voidedChoice = failures().filter { $0.contains("The page changed while you chose where to save it") }
            row(voidedChoice.count == 1 && !FileManager.default.fileExists(atPath: elsewhere.appendingPathComponent("denied2.txt").path),
                "#5167 (11-18) review 3: A PAGE THAT CHANGED WHILE THE PERSON CHOSE SAVES NOTHING THERE, and says so (\(voidedChoice.count))")
            let fails = failures()   // #5167 (11-06): +1, the uncreatable file; kosmos#7952: +3 (the voided start, the refused 403, the busy folder) and the web page
            let checkVoid = fails.filter { $0.contains("changed while Kosmos checked this computer") }   // kosmos#8121 reviews 3 and 7: their own rows say it
            row(fails.count == 11 && checkVoid.count == 3 && denied.count == 3 && voided.count == 1 && notStarted.count == 1 && refusedSaid.count == 1 && busySaid.count == 1 && fails.contains { $0.contains("answer was 404") } && fails.contains { $0.contains("a web page, not the file") },
                "EVERY REAL FAILURE IS SAID, ONE ALERT EACH (the 404, two web pages answered for a file, the voided Allow, the voided start, the refused download, the busy folder; the three refused saves are questions) (failures \(fails.count): \(fails.joined(separator: " | ")))")
            let refused = refusals()
            let heard = " (asked \(requested.count): \(requested.joined(separator: " | ")))"
            row(refusalAsked("This page is not a board Kosmos saves files from"), "A REFUSAL IS SAID, NOT ONLY LOGGED: the page that is not a board" + heard)
            row(refusalAsked("are off until you choose View > Reload"), "a computer the person did not allow says so and how to be asked again" + heard)
            row(refusalAsked("came from somewhere Kosmos does not save from, so it was not saved"), "a foreign attachment says why" + heard)
            row(refusalAsked("not opened or saved"), "a foreign file the window cannot show says why" + heard)
            row(refusalAsked("pointed somewhere Kosmos does not save from") || refusalAsked("stopped before it began"), "a redirect to another origin says why (or that it stopped)" + heard)
            row(!refused.isEmpty, "the guard is not always closed: at least one refusal reaches the screen (shown \(refused.count))")
            row(questionWaited && saved("modal-yes.txt"), "THE ALLOW QUESTION WAITS WHILE A DOWNLOAD ALERT IS UP, and is asked (and saves) once it is gone")
            // #5167 (11-18): or the question asked when macOS refused Downloads, which has its own title.
            row(told.allSatisfy { $0.hasPrefix("Kosmos could not save that file: ") || $0.hasPrefix("Kosmos did not save that file: ")
                                  || $0.hasPrefix(downloadRefusedTitle + ": ") },
                "and each alert carries a failure, a refusal or a refused-Downloads title (a 204 says nothing)")
            // Only the attachment: WebKit ignores `download` on a link to another origin, so "foreign" is a
            // plain link that loads in the window here. This download selftest's board runs in computerMode
            // .unset (never set on `d`), where the nav-policy guard falls through to .allow -- a path #5169
            // leaves unchanged (it gates connect/run/both). So a foreign link still loads, which is what keeps
            // the other-origin rows below non-vacuous; the #5169 nav policy itself is pinned by the
            // connectLinkDecision / isKosmosPlusSiteURL rows in the mode-check, not here.
            row(leftBoard.contains("foreign"), "CONTROL: localhost answers here (a plain foreign link loads in .unset mode), so the other-origin rows are not vacuous")
            row(!leftBoard.contains("foreignatt"),
                "A REFUSED ATTACHMENT DOES NOT LOAD IN THE WINDOW instead (other arms that left the board, all #5169: \(leftBoard.joined(separator: ", ")))")
            // kosmos#8120: the page is told only about the clicks it keyed (kdl), each under its own key: saving then saved
            // for a saved file, failed (never saved) for one that was not, and failed for a click refused before any
            // download existed (Don't Allow). An unkeyed download (most links here) is told to nobody.
            func ev(_ key: String) -> [String] { pageEvents.filter { ($0["key"] as? String) == key }.compactMap { $0["state"] as? String } }
            row(ev("s1") == ["saving", "saved"] && pageEvents.first { ($0["key"] as? String) == "s1" && ($0["state"] as? String) == "saved" }?["name"] as? String == "same.txt",
                "kosmos#8120: A KEYED SAVED FILE NOBODY WAS ASKED ABOUT IS TOLD saving THEN saved (no asking), under its own key and name (\(ev("s1")))")
            row(ev("y1") == ["asking", "saving", "saved"],
                "kosmos#8120: ONE THE PERSON WAS ASKED ABOUT (Allow) IS TOLD asking, saving THEN saved (\(ev("y1")))")
            row(!ev("m1").contains("saved") && ev("m1").last == "failed",
                "kosmos#8120: A KEYED FAILED DOWNLOAD (404) IS TOLD failed, NEVER saved (\(ev("m1")))")
            row(ev("n1").first == "asking" && ev("n1").last == "failed" && !ev("n1").contains("saving"),
                "kosmos#8120: A CLICK REFUSED BEFORE ANY DOWNLOAD (Don't Allow) IS TOLD asking THEN failed (\(ev("n1")))")
            row(ev("f1").isEmpty && saved("framed.txt"),
                "kosmos#8120: A FRAME'S DOWNLOAD IS NEVER TOLD TO THE PAGE, even with a key on its address (told \(ev("f1")))")
            row(pageOrigin(of: URL(string: "https://amy.kosmosplus.com:443/x")) == "https://amy.kosmosplus.com" && pageOrigin(of: URL(string: "http://127.0.0.1:8080/")) == "http://127.0.0.1:8080",
                "kosmos#8120: A PAGE'S ORIGIN WRITES THE SCHEME'S OWN PORT AS NONE, as WebKit does (Show in Finder over Kosmos+)")
            let toldKeys = Set(pageEvents.compactMap { $0["key"] as? String })
            let savedTold = pageEvents.filter { ($0["state"] as? String) == "saved" }.compactMap { $0["name"] as? String }
            row(toldKeys.isSubset(of: ["s1", "m1", "n1", "y1"]) && savedTold.sorted() == ["asked-yes.txt", "same.txt"] && savedTold.allSatisfy { all.contains($0) },
                "kosmos#8120: ONLY KEYED CLICKS ARE TOLD, and saved only for files in the folder (told saved \(savedTold.sorted()), keys \(toldKeys.sorted()))")
            row(!pageEvents.isEmpty && delivered.count == pageEvents.count,
                "kosmos#8120: EVERY ANSWER THE PAGE IS SENT RUNS IN THE PAGE (evaluateJavaScript finished, no error: \(delivered.count) of \(pageEvents.count))")
            // Show in Finder: only for the origin that saved it, only a file this app saved.
            var revealed: [URL] = []
            AppDelegate.revealRecorder = { revealed.append($0) }
            let sid = pageEvents.first { ($0["key"] as? String) == "s1" && ($0["state"] as? String) == "saved" }?["id"] as? Int ?? -1
            let own = d.revealSavedDownload(sid, from: "http://127.0.0.1:\(port)")
            let other = d.revealSavedDownload(sid, from: "http://localhost:\(port)")
            let unknown = d.revealSavedDownload(99999, from: "http://127.0.0.1:\(port)")
            let shapes = [revealId(from: ["reveal": true]), revealId(from: ["reveal": 1.5]), revealId(from: ["reveal": "3"]),
                          revealId(from: ["other": 3]), revealId(from: "x"), revealId(from: ["reveal": 0])]
            row(shapes.allSatisfy { $0 == nil } && revealId(from: ["reveal": 7]) == 7,
                "kosmos#8120: SHOW IN FINDER TAKES ONLY A WHOLE NUMBER (true, 1.5, a string, 0 and no field are refused) (\(shapes))")
            row(own && !other && !unknown && revealed.map { $0.lastPathComponent } == ["same.txt"],
                "kosmos#8120: SHOW IN FINDER SELECTS A FILE THIS APP SAVED, ONLY FOR THE ORIGIN THAT SAVED IT, and nothing for an unknown id (\(own)/\(other)/\(unknown))")
            try? FileManager.default.removeItem(at: dl); try? FileManager.default.removeItem(at: elsewhere)
            let expected = 74   // kosmos#5167 (11-18): +4 (incl. the unmarked control) (refused Downloads asks where else; a page change voids it; a Kosmos+ restart is marked); kosmos#8121 (re-land, five reviews): +21 (Always Allow kept and checked against the account: on it, moved, unread, joined, page change, Forget, the hour, the wall clock, the offer, Don't Allow forgets); kosmos#8120: +10 (what the page is told, that it runs there, and Show in Finder); #5167 (11-06): +1 (the uncreatable file says why); kosmos#7952: +6 (start voided by a commit; refused, web page and busy-folder arms); the page's own download says same-origin, a frame's is never marked; 2026-10-27: the policy-refusal row became six (each refusal path's sentence, and the guard); +1 the question waits
            if ran != expected { print("\ndownload-check: only \(ran) of \(expected) rows ran, so this proved nothing"); exit(1) }
            print(bad == 0 ? "\ndownload-check: all good (\(ran) rows)" : "\ndownload-check: \(bad) row(s) wrong")
            exit(bad == 0 ? 0 : 1)
        } } } } } } } } } } } } } } } } } } } } } } } } } } } } } } } } } } } } }
    }
    listener.start(queue: .main)
    withExtendedLifetime((d, listener, win)) { app.run() }
}

/* kosmos#9673: Backspace (the Mac keyboard's Delete key) outside a text field must not leave the page (WebKit's
   Backspace goes Back in a WKWebView, and another computer is a navigation away from this one's board). The real web
   view and delegate, in an off-screen window: load page A, then page B (so Back has somewhere to go), press each key
   with nothing focused, and the page must still be B; CONTROL: in a text field Backspace still deletes a character.
   Prints one line per arm:
     back-history:<yes|no>  backspace:<stayed|left>  back-cursor:<B|other>  delete:<stayed|left>
     field-backspace:<deleted|not>  backspace-control:<left|stayed>
   Only backspace: discriminates (12-01: a build without the refusal prints backspace:left). back-cursor: says the
   cancelled Back left the history list on B too, since reload and recovery read currentItem. backspace-control: is
   the same key with the refusal switched off (allowBackForwardForSelftest): it must LEAVE, so the run itself proves
   the key reaches WebKit's go-back (review 3). delete: (forward Delete,
   fn-Delete) never navigated, with or without the refusal; it is kept so a WebKit that starts to is caught. There is
   no forward arm (Shift-Backspace): a forward entry exists only after a Back, and the refusal cancels every Back,
   so the app never has one to go to.
   Exit 0 once every arm printed (the build gate compares the lines); 3 when it timed out; 4 with no back history. */
if CommandLine.arguments.contains("--kosmos-app-backspace-selftest") {
    setvbuf(stdout, nil, _IONBF, 0)
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let d = AppDelegate()
    let frame = NSRect(x: 0, y: 0, width: 600, height: 300)
    let web = AppDelegate.makeWebView(frame: frame, delegate: d)
    let win = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: frame.width, height: frame.height),
                       styleMask: [.titled], backing: .buffered, defer: false)
    win.contentView = web
    win.orderFrontRegardless()
    win.makeFirstResponder(web)
    // Two real files, and B reached by the PAGE navigating (as showing another computer is), so Back has an entry:
    // loadHTMLString leaves no back history, which made a first version of this test unable to fail.
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-selftest-9673-\(ProcessInfo.processInfo.processIdentifier)")
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    for name in ["A", "B"] {
        let html = "<!doctype html><html><body><h1 id=n>\(name)</h1><input id=f value=abc></body></html>"
        try? html.write(to: dir.appendingPathComponent("\(name).html"), atomically: true, encoding: .utf8)
    }
    // exit() runs no defer, so every way out removes the folder itself.
    func finish(_ code: Int32) -> Never { try? FileManager.default.removeItem(at: dir); exit(code) }
    func runFor(_ seconds: Double) { RunLoop.current.run(until: Date().addingTimeInterval(seconds)) }
    func waitLoaded(_ name: String) -> Bool {
        for _ in 0..<100 {
            runFor(0.1)
            if !web.isLoading, let u = web.url, u.lastPathComponent == "\(name).html" { return true }
        }
        return false
    }
    func js(_ code: String) -> String {
        var out = "?"
        var done = false
        web.evaluateJavaScript(code) { v, _ in out = v.map { "\($0)" } ?? "nil"; done = true }
        for _ in 0..<50 where !done { runFor(0.05) }
        return out
    }
    func press(_ keyCode: UInt16, _ chars: String) {
        guard let e = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                       windowNumber: win.windowNumber, context: nil, characters: chars,
                                       charactersIgnoringModifiers: chars, isARepeat: false, keyCode: keyCode),
              let u = NSEvent.keyEvent(with: .keyUp, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                                       windowNumber: win.windowNumber, context: nil, characters: chars,
                                       charactersIgnoringModifiers: chars, isARepeat: false, keyCode: keyCode) else { return }
        web.keyDown(with: e)
        web.keyUp(with: u)
        runFor(1.0)
    }
    withExtendedLifetime(d) {
        web.loadFileURL(dir.appendingPathComponent("A.html"), allowingReadAccessTo: dir)
        guard waitLoaded("A") else { print("backspace selftest TIMED OUT loading A"); finish(3) }
        _ = js("location.href = 'B.html'; 1")
        guard waitLoaded("B") else { print("backspace selftest TIMED OUT loading B"); finish(3) }
        let hasBack = web.backForwardList.backItem != nil
        print("back-history:\(hasBack ? "yes" : "no")")
        guard hasBack else { print("backspace selftest SETUP INCONCLUSIVE: no back history, so a key could not leave"); finish(4) }
        _ = js("document.activeElement && document.activeElement.blur(); document.body.focus(); 1")
        press(51, "\u{7f}")                                  // Backspace (the Mac's Delete key)
        print("backspace:\(web.url?.lastPathComponent == "B.html" ? "stayed" : "left")")
        print("back-cursor:\(web.backForwardList.currentItem?.url.lastPathComponent == "B.html" ? "B" : "other")")
        // Reached only when Backspace left (no refusal), so this Forward is never cancelled: back to B for the next arm.
        if web.url?.lastPathComponent != "B.html" { web.goForward(); _ = waitLoaded("B") }
        _ = js("document.activeElement && document.activeElement.blur(); 1")
        press(117, "\u{F728}")                               // forward Delete (fn-Delete)
        print("delete:\(web.url?.lastPathComponent == "B.html" ? "stayed" : "left")")
        _ = js("var f=document.getElementById('f'); f.focus(); f.setSelectionRange(3,3); 1")
        press(51, "\u{7f}")
        let v = js("document.getElementById('f') ? document.getElementById('f').value : 'gone'")
        print("field-backspace:\(v == "ab" ? "deleted" : "not (\(v))")")
        // CONTROL (review 3): the refusal switched off, the same key with nothing focused must LEAVE B. Last, as it leaves.
        _ = js("document.activeElement && document.activeElement.blur(); document.body.focus(); 1")
        AppDelegate.allowBackForwardForSelftest = true
        press(51, "\u{7f}")
        AppDelegate.allowBackForwardForSelftest = false
        print("backspace-control:\(web.url?.lastPathComponent == "B.html" ? "stayed" : "left")")
    }
    finish(0)
}

// kosmos#1032: the + button opens a file picker, proven by pressing it.
//
// 🛑 THIS GATE EXISTS BECAUSE THE STRUCTURAL VERSION WOULD HAVE PASSED THE BUG.
// "AppDelegate implements runOpenPanelWith" is true of a build where nobody
// assigns `uiDelegate`, and that build is precisely the one that shipped. So
// this drives the real constructor, loads a real page, presses a real button
// and reports whether the app was actually asked for a panel.
//
// ⚠️ IT ALSO PINS THE `hidden` ROW ON PURPOSE. Kosmos's five file inputs all
// carry the bare `hidden` attribute under a global
// `[hidden]{display:none !important}`, and the first explanation for this bug
// was that WebKit refuses a picker for an unrendered input. MEASURED HERE AND
// IN A STANDALONE WKWebView: it does not. Both rows fire. Keeping the hidden
// row means a future reader who reaches for that theory is answered by the
// gate instead of rewriting five inputs for no reason.
if CommandLine.arguments.contains("--kosmos-app-filepanel-selftest") {
    /* #2807: make this hatch's stdout UNBUFFERED. The build gate captures this
       output through a pipe ($(...)), where Swift block-buffers stdout, so if an
       arm regresses and the app aborts (SIGABRT), the buffer is never flushed and
       every already-"printed" arm is LOST -- the gate then reads empty output and
       misattributes the failure to itself ("the product is NOT implicated")
       instead of to the #2807 regression. Unbuffered, each arm reaches the pipe
       the instant it prints, so it survives an abort and the gate attributes the
       failure correctly. */
    setvbuf(stdout, nil, _IONBF, 0)
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    /* ⚠️ `d` IS THE ONLY STRONG REFERENCE, AND BOTH DELEGATE PROPERTIES ARE
       WEAK. Nothing reads `d` after the webView is built, so at -O the
       optimizer is entitled to release it before the first press -- and the
       failure would be `asked-for-panel:no` on a GOOD build, stopping a
       release and blaming the product. It survives on Apple Swift 6.3.3 /
       macOS 26 today, which makes this latent rather than live, and a gate
       whose correctness depends on optimizer behaviour is not a gate.
       `withExtendedLifetime` around the run loop removes the dependence. */
    let d = AppDelegate()
    let frame = NSRect(x: 0, y: 0, width: 600, height: 300)
    let web = AppDelegate.makeWebView(frame: frame, delegate: d)
    print("uiDelegate:\(web.uiDelegate == nil ? "MISSING" : "set")")
    print("navigationDelegate:\(web.navigationDelegate == nil ? "MISSING" : "set")")

    var fired: [String: Bool] = ["hidden": false, "visible": false, "again": false]
    var current = "hidden"
    AppDelegate.openPanelPresenter = { _, done in
        fired[current] = true
        done(nil)   // answer, so the input is not left wedged
    }

    // OFFSCREEN ON PURPOSE: this runs inside a release build, and a window
    // flashing up mid-cut reads as the app launching by mistake. The press is
    // driven from JavaScript rather than from real input events, so nothing
    // here needs to be visible or focused.
    let win = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: frame.width, height: frame.height),
                       styleMask: [.titled], backing: .buffered, defer: false)
    win.contentView = web
    win.orderFrontRegardless()
    let probePage = "<!doctype html><meta charset=utf-8>"
        + "<style>[hidden] { display: none !important; }</style>"
        + "<button id=\"bhidden\">h</button><input id=\"fhidden\" type=\"file\" hidden>"
        + "<button id=\"bvisible\">v</button><input id=\"fvisible\" type=\"file\">"
        + "<script>for (const k of ['hidden','visible']) {"
        + "document.getElementById('b'+k).addEventListener('click',"
        + "() => document.getElementById('f'+k).click()); }"
        // ⚠️ SET LAST, AND POLLED INSTEAD OF THE BUTTON. The button exists in
        // the DOM before this script runs, so polling for it opens a window
        // where a press lands on a control with no listener -- and the gate
        // would report asked-for-panel:no, which is a false accusation.
        + "window.__probeReady = 1;</script>"
    web.loadHTMLString(probePage, baseURL: URL(string: "http://127.0.0.1/"))

    func press(_ k: String, then: @escaping () -> Void) {
        current = k
        web.evaluateJavaScript("document.getElementById('b\(k)').click()") { _, _ in }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2, execute: then)
    }
    /* ⚠️ WAIT FOR THE PAGE, DO NOT GUESS AT IT. A fixed sleep here is a race
       the gate loses by ACCUSING A GOOD BINARY: measured, at 0.05s an
       otherwise-unmodified build prints asked-for-panel:no and the shell
       renders that as "the + button will do nothing". This gate runs mid-build,
       after a Node download and a codesign, on whatever the box is doing. So
       it polls for the button the presses need and only then starts. */
    /* 🛑 THE GIVING-UP MESSAGE CARRIES THE WATCHDOG'S OWN TOKEN, AND THAT IS THE
       POINT OF IT. Exhausting this poll means the gate could not get started,
       not that the + button is dead -- and the previous version of this line
       said something the bundle gate classified as a PRODUCT failure, which is
       the exact defect the commit that added this poll set out to remove. The
       fix removed one instance and shipped another. `filepanel selftest TIMED
       OUT` is the unique string the shell keys its gate-fault arm on.
       Budget: 150 x 0.1s = 15s, inside the hatch's own 65s watchdog and the
       shell's 80s alarm. The page loads in well under half a second here, so
       this is ~30x the observed margin rather than the ~12x it was. The run's
       length is not restated here (it goes stale with every arm): the watchdog
       has to cover the arms plus this 15s, and tools.filepanel-gate.test.js
       pins the alarm at least 15s above the watchdog. */
    func whenReady(_ go: @escaping () -> Void, tries: Int = 150) {
        web.evaluateJavaScript("window.__probeReady === 1") { r, _ in
            if (r as? Bool) == true { go(); return }
            guard tries > 0 else {
                print("filepanel selftest TIMED OUT: the probe page never finished loading")
                exit(1)
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { whenReady(go, tries: tries - 1) }
        }
    }
    whenReady {
        press("hidden") {
            press("visible") {
                print("press:hidden-input\tasked-for-panel:\(fired["hidden"]! ? "yes" : "no")")
                print("press:visible-input\tasked-for-panel:\(fired["visible"]! ? "yes" : "no")")
                guard fired["hidden"]!, fired["visible"]! else { exit(1) }
                // ⭐ THE ARM THAT IS NOT A STUB. Everything above proves the app
                // was ASKED for a panel. It does not prove a panel appears,
                // because the presenter was swapped out. So: put the real one
                // back, press again, and look for an actual panel window. Without
                // this, a runOpenPanelWith that answered and then presented
                // nothing would pass every line above.
                AppDelegate.openPanelPresenter = nil
                current = "real"
                web.evaluateJavaScript("document.getElementById('bvisible').click()") { _, _ in }
                DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                    /* `isVisible`, not merely present in NSApp.windows: the
                       line is called panel-on-screen and it should mean it. A
                       panel constructed and never presented IS in that array. */
                    let panel = NSApp.windows.first { $0 is NSOpenPanel && $0.isVisible }
                    print("press:real-presenter\tpanel-on-screen:\((panel != nil) ? "yes" : "no")")
                    guard let p = panel as? NSOpenPanel else { exit(1) }
                    /* #7209: a click on the Kosmos window must not bury the open picker. Before the
                       fix the window came out on top, the picker sat unseen behind it, and WebKit
                       dropped every later + press. Bring the host window forward as that click does,
                       and the picker must still be in front of it. */
                    win.makeKeyAndOrderFront(nil)
                    /* The window server's own stacking order, front first. Not NSApp.orderedWindows,
                       which leaves panels out (measured: the open picker was not in it at all). */
                    let order = ((CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]) ?? [])
                        .compactMap { $0[kCGWindowNumber as String] as? Int }
                    let pAt = order.firstIndex(of: p.windowNumber), wAt = order.firstIndex(of: win.windowNumber)
                    /* The level is checked too, so the arm cannot pass on a reorder that never landed
                       (the picker then simply stays in front because it was shown last). */
                    let above = pAt != nil && wAt != nil && pAt! < wAt! && p.level.rawValue > win.level.rawValue
                    print("press:window-clicked-over-the-picker\tpicker-stays-in-front:\(above ? "yes" : "no")")
                    guard above else { exit(1) }
                    // Dismiss it, or the build hangs behind a dialog.
                    if let host = p.sheetParent { host.endSheet(p, returnCode: .cancel) } else { p.cancel(nil) }

                    /* ⭐ AND THEN PRESS AGAIN, because the one behaviour the fix
                       singles out is the one nothing here was watching. An
                       `NSOpenPanel` that is dismissed without calling the
                       completion handler leaves the file input WEDGED: WebKit
                       is still waiting for the last answer, and the NEXT press
                       does nothing for the rest of the session. So a cancel is
                       not the end of the check, it is the setup for it. This
                       arm fails if the cancel arm is ever dropped. */
                    AppDelegate.openPanelPresenter = { _, done in
                        fired["again"] = true
                        done(nil)
                    }
                    current = "again"
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                        web.evaluateJavaScript("document.getElementById('bvisible').click()") { _, _ in }
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                            let again = fired["again"] ?? false
                            print("press:after-a-cancel\treaches-the-app-again:\(again ? "yes" : "no")")
                            guard again else { exit(1) }
                            /* #2807: the file input fires while the host window
                               ALREADY HAS A SHEET. With the pre-fix delegate,
                               beginSheetModal(for:) on a window that already has
                               a sheet is SILENTLY DROPPED, the completion handler
                               is released un-called, and WebKit's
                               CompletionHandlerCallChecker aborts the app
                               synchronously inside runOpenPanel -- the exact
                               #2807 crash (Josh, changing a profile picture).
                               Reproduce it on the REAL panel path: put a sheet on
                               the window, fire the input, and require the app to
                               STILL BE ALIVE (reaching the print below AT ALL
                               proves no abort) AND a panel to have presented via
                               the app-modal `begin` fallback. This arm reds the
                               cut if the #2807 fix is ever dropped. */
                            AppDelegate.openPanelPresenter = nil
                            let blocker = NSOpenPanel()
                            blocker.beginSheetModal(for: win) { _ in }
                            current = "sheeted"
                            /* Setup control: the sheet MUST actually be attached
                               before we fire, or the arm would pass trivially
                               without exercising #2807. POLL for it rather than
                               assuming a fixed delay -- on a slow/busy build box
                               beginSheetModal can take a moment to attach, and a
                               fixed wait there would emit a spurious failure that
                               reds a real cut. If it genuinely never attaches that
                               is a HARNESS problem (not the product), so print an
                               INCONCLUSIVE token the build gate treats as "could
                               not run", never a product verdict -- and one that
                               does NOT begin with `press:`, or the gate's product
                               arm would still match it. */
                            func fireWithSheet(tries: Int) {
                                if win.attachedSheet != nil {
                                    web.evaluateJavaScript("document.getElementById('bvisible').click()") { _, _ in }
                                    DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                                        // Reaching here AT ALL means the app did not abort;
                                        // the pre-fix code aborts before this line runs.
                                        let modal = NSApp.windows.first { $0 is NSOpenPanel && $0.isVisible && $0 !== blocker }
                                        print("press:with-a-sheet-up\tno-abort-and-panel-presented:\((modal != nil) ? "yes" : "no")")
                                        if let m = modal as? NSOpenPanel { m.cancel(nil) }
                                        if let host = blocker.sheetParent { host.endSheet(blocker, returnCode: .cancel) } else { blocker.cancel(nil) }
                                        guard modal != nil else { exit(1) }
                                        /* 🛑 #4412: A PICKER THAT DROPS ITS CALLBACK. Josh's 0.7.06 window aborted
                                           because NSOpenPanel.begin released its completion without calling it,
                                           and the handler WebKit gave us was reachable only through it. This stub
                                           does the same: it throws the callback away. Before the fix WebKit's
                                           checker aborts the app right here (this line never prints); after it,
                                           the delegate holds the answer, answers nil once the picker is not
                                           showing, and the next press reaches the app again. */
                                        var dropped = false
                                        var afterDrop = false
                                        AppDelegate.openPanelPresenterShowing = { false }
                                        AppDelegate.openPanelPresenter = { _, _ in dropped = true }
                                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                                            web.evaluateJavaScript("document.getElementById('bvisible').click()") { _, _ in }
                                            DispatchQueue.main.asyncAfter(deadline: .now() + AppDelegate.openPanelFirstLook + 1.5) {
                                                print("press:dropped-callback\tno-abort:yes asked:\(dropped ? "yes" : "no")")
                                                AppDelegate.openPanelPresenter = { _, done in afterDrop = true; done(nil) }
                                                web.evaluateJavaScript("document.getElementById('bvisible').click()") { _, _ in }
                                                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                                                    print("press:after-a-dropped-callback\treaches-the-app-again:\(afterDrop ? "yes" : "no")")
                                                    guard dropped && afterDrop else { exit(1) }
                                                    /* 🛑 #4412 (Josh 17:09, "Change picture dead until an app restart"): a picker
                                                       that KEEPS its callback and never calls it. Nothing aborts, but before the
                                                       fix openPanelOutstanding stayed true, so every later press was refused
                                                       with nil and no picker ever opened again. The watch must answer it. */
                                                    var held: (([URL]?) -> Void)?
                                                    var afterHung = false
                                                    AppDelegate.openPanelPresenter = { _, done in held = done }   // kept, never called
                                                    web.evaluateJavaScript("document.getElementById('bvisible').click()") { _, _ in }
                                                    DispatchQueue.main.asyncAfter(deadline: .now() + AppDelegate.openPanelFirstLook + 1.5) {
                                                        AppDelegate.openPanelPresenter = { _, done in afterHung = true; done(nil) }
                                                        web.evaluateJavaScript("document.getElementById('bvisible').click()") { _, _ in }
                                                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                                                            print("press:after-a-hung-picker\treaches-the-app-again:\(afterHung ? "yes" : "no")")
                                                            _ = held
                                                            /* The real panel's rule, which these stubbed arms cannot reach (this
                                                               process is never the active app): all four cases, so a rule that
                                                               never answers, or answers under a person who is away, reads wrong. */
                                                            let r = { (v: Bool, a: Bool) in AppDelegate.openPanelStillUp(visible: v, appActive: a) ? "up" : "gone" }
                                                            let rule = "shown+here:\(r(true, true)) gone+here:\(r(false, true)) shown+away:\(r(true, false)) gone+away:\(r(false, false))"
                                                            print("rule:picker-still-up\t\(rule)")
                                                            let ruleOK = rule == "shown+here:up gone+here:gone shown+away:up gone+away:up"
                                                            /* 🛑 #4412: A PICKER STILL IN USE IS LEFT ALONE. The arms above only ever see a
                                                               picker that is gone. These two keep one up past the first look (and one that
                                                               reads gone, then back, then gone again), and the watch must not answer either: a watch
                                                               that did would throw away the person's pick. */
                                                            /* Judged after the watch has looked `looks` times (not after a fixed wait, which
                                                               can land before the look under test), within a 12 s budget. */
                                                            func leftAlone(_ label: String, looks: Int, _ showing: @escaping (Int) -> Bool, then: @escaping (Bool) -> Void) {
                                                                let before = AppDelegate.openPanelWatchAnswers
                                                                var keep: (([URL]?) -> Void)?
                                                                var seen = 0
                                                                AppDelegate.openPanelPresenterShowing = { seen += 1; return showing(seen) }
                                                                AppDelegate.openPanelPresenter = { _, done in keep = done }
                                                                web.evaluateJavaScript("document.getElementById('bvisible').click()") { _, _ in }
                                                                func judge(tries: Int) {
                                                                    if seen < looks && tries > 0 {
                                                                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { judge(tries: tries - 1) }
                                                                        return
                                                                    }
                                                                    let ok = keep != nil && seen >= looks && AppDelegate.openPanelWatchAnswers == before
                                                                    print("press:\(label)\tleft-alone:\(ok ? "yes" : "no")")
                                                                    keep?(nil)   // the person closes it; the next arm starts clean
                                                                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { then(ok) }
                                                                }
                                                                judge(tries: 120)
                                                            }
                                                            leftAlone("still-up-past-first-look", looks: 3, { _ in true }) { up in
                                                                /* Gone, back, gone again: each gone reading is a first look again once it was back, so a watch that
                                                               carried the first one over would answer on the second. */
                                                            leftAlone("gone-once-then-back", looks: 4, { n in n != 1 && n != 3 }) { back in
                                                                    AppDelegate.openPanelPresenterShowing = nil   // no later arm inherits the stub
                                                                    exit(afterHung && ruleOK && up && back ? 0 : 1)
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                    return
                                }
                                guard tries > 0 else {
                                    print("filepanel selftest SETUP INCONCLUSIVE: the host sheet never attached (harness, not the product)")
                                    if let host = blocker.sheetParent { host.endSheet(blocker, returnCode: .cancel) } else { blocker.cancel(nil) }
                                    exit(1)
                                }
                                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { fireWithSheet(tries: tries - 1) }
                            }
                            fireWithSheet(tries: 30)
                        }
                    }
                }
            }
        }
    }
    // A hung run loop must fail, not hang a release cut. The shell's alarm stays 15 s above this, so this fires first.
    DispatchQueue.main.asyncAfter(deadline: .now() + 65) {
        print("filepanel selftest TIMED OUT")
        exit(1)
    }
    withExtendedLifetime(d) { app.run() }
    /* 🛑 EVERY OTHER HATCH IN THIS FILE ENDS IN exit(). Without this, a run
       loop that ever returns falls straight through into the real app below --
       launched .accessory, and with `openPanelPresenter` still pointing at the
       stub that answers nil, which is this bug reproduced silently by the code
       that fixes it. I could not make app.run() return here, so this is latent
       rather than live; it is one line and the blast radius is the whole
       product. */
    exit(1)
}

// #3309: prove the board's JS alert()/confirm()/prompt() reach the app AND that
// their return values round-trip. Before this delegate, WKWebView dropped all
// three silently (confirm -> false with nothing on screen), so a "are you sure?"
// on the Mac did nothing. Mirrors the filepanel self-test: an in-process harness
// that swaps in presenter stubs (so it runs headless on a build box with no window
// server), loads a probe page that calls each dialog, and asserts each delegate
// fired and the page saw the scripted answer.
//
// ⚠️ LIMIT, STATED HONESTLY: unlike the filepanel gate, this does NOT have a
// "put the real presenter back and see a panel on screen" arm. The production
// path is NSAlert.runModal(), a SYNCHRONOUS nested modal loop -- once entered it
// blocks the main thread, so a headless gate cannot drive-then-dismiss it the way
// the async NSOpenPanel.begin path allowed, and a build box has no window server
// to present into anyway. So this proves WIRING + RETURN-VALUE round-trip (the
// exact regression: a missing delegate returned false/nil with no UI); the real
// NSAlert is standard AppKit API exercised the moment a person hits a confirm.
if CommandLine.arguments.contains("--kosmos-app-jspanels-selftest") {
    setvbuf(stdout, nil, _IONBF, 0)   // survive an abort through the gate's pipe (#2807)
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    let d = AppDelegate()
    let frame = NSRect(x: 0, y: 0, width: 600, height: 300)
    let web = AppDelegate.makeWebView(frame: frame, delegate: d)
    print("uiDelegate:\(web.uiDelegate == nil ? "MISSING" : "set")")

    // First, the PURE mapping the real (un-stubbed) NSAlert path uses. This is the one
    // place a logic inversion would ship silently past the stub-driven arms below, so
    // assert BOTH responses directly against the helpers (OK==first button, Cancel==second).
    let mapOkTrue = AppDelegate.jsConfirmValue(.alertFirstButtonReturn) == true
    let mapCancelFalse = AppDelegate.jsConfirmValue(.alertSecondButtonReturn) == false
    let mapPromptOk = AppDelegate.jsPromptValue(.alertFirstButtonReturn, fieldText: "hi") == "hi"
    let mapPromptCancel = AppDelegate.jsPromptValue(.alertSecondButtonReturn, fieldText: "hi") == nil
    print("mapping:confirm-ok-true:\(mapOkTrue ? "yes" : "no")")
    print("mapping:confirm-cancel-false:\(mapCancelFalse ? "yes" : "no")")
    print("mapping:prompt-ok-text:\(mapPromptOk ? "yes" : "no")")
    print("mapping:prompt-cancel-nil:\(mapPromptCancel ? "yes" : "no")")

    // The mapping above trusts OK to be the FIRST button; assert the real builders
    // actually make it so (a swapped addButton order would invert the semantics and
    // otherwise pass every stub-driven arm below). Checks the alert THIS delegate builds.
    let confirmOkFirst = AppDelegate.makeConfirmAlert("x").buttons.first?.title == "OK"
    let promptOkFirst = AppDelegate.makePromptAlert("x", nil).0.buttons.first?.title == "OK"
    print("buttons:confirm-ok-first:\(confirmOkFirst ? "yes" : "no")")
    print("buttons:prompt-ok-first:\(promptOkFirst ? "yes" : "no")")

    // Presenter stubs record that the delegate fired and answer programmatically
    // (no real modal). Scripted answers: confirm -> OK(true), prompt -> "typed".
    var alertFired = false, confirmFired = false, promptFired = false
    AppDelegate.jsAlertPresenter = { _, done in alertFired = true; done() }
    AppDelegate.jsConfirmPresenter = { _, done in confirmFired = true; done(true) }
    AppDelegate.jsPromptPresenter = { _, _, done in promptFired = true; done("typed") }

    let win = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: frame.width, height: frame.height),
                       styleMask: [.titled], backing: .buffered, defer: false)
    win.contentView = web
    win.orderFrontRegardless()
    // The probe records the RETURN VALUE the page observed for confirm/prompt, so a
    // delegate that fired but answered wrong (or on the wrong path) still fails.
    let probePage = "<!doctype html><meta charset=utf-8><script>"
        + "window.__r = {};"
        + "window.__run = function(){"
        + "  alert('a'); window.__r.alert = 'called';"
        + "  window.__r.confirm = confirm('c');"
        + "  window.__r.prompt = prompt('p','d');"
        + "  window.__done = 1;"
        + "};"
        + "window.__probeReady = 1;</script>"
    web.loadHTMLString(probePage, baseURL: URL(string: "http://127.0.0.1/"))

    func whenTrue(_ expr: String, _ go: @escaping () -> Void, _ label: String, tries: Int = 150) {
        web.evaluateJavaScript(expr) { r, _ in
            if (r as? Bool) == true { go(); return }
            guard tries > 0 else { print("jspanels selftest TIMED OUT: \(label)"); exit(1) }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { whenTrue(expr, go, label, tries: tries - 1) }
        }
    }
    whenTrue("window.__probeReady === 1", {
        // Kick __run(). alert/confirm/prompt are synchronous in the page but round-trip
        // to this host process, so poll window.__done rather than assuming completion.
        web.evaluateJavaScript("window.__run()") { _, _ in }
        whenTrue("window.__done === 1", {
            web.evaluateJavaScript("JSON.stringify(window.__r)") { r, _ in
                let seen = (r as? String) ?? ""
                print("delegate-fired:alert:\(alertFired ? "yes" : "no")")
                print("delegate-fired:confirm:\(confirmFired ? "yes" : "no")")
                print("delegate-fired:prompt:\(promptFired ? "yes" : "no")")
                print("return-value:confirm-true:\(seen.contains("\"confirm\":true") ? "yes" : "no")")
                print("return-value:prompt-typed:\(seen.contains("\"prompt\":\"typed\"") ? "yes" : "no")")
                // Gate the exit on the mapping/buttons arms too, not just the wiring arms:
                // otherwise an inverted jsConfirmValue prints `mapping:...:no` yet the binary
                // still exits 0, leaving the inversion protection only in the (headless-skipped)
                // build gate. Include every check so the binary itself self-fails on an inversion.
                let ok = alertFired && confirmFired && promptFired
                    && seen.contains("\"confirm\":true") && seen.contains("\"prompt\":\"typed\"")
                    && mapOkTrue && mapCancelFalse && mapPromptOk && mapPromptCancel
                    && confirmOkFirst && promptOkFirst
                exit(ok ? 0 : 1)
            }
        }, "the probe dialogs never resolved (a delegate never answered its completion)")
    }, "the probe page never finished loading")

    DispatchQueue.main.asyncAfter(deadline: .now() + 25) { print("jspanels selftest TIMED OUT: watchdog"); exit(1) }
    withExtendedLifetime(d) { app.run() }
    exit(1)   // app.run() must never fall through into the real app (see filepanel note above)
}

// #1042: the version comparison that decides whether a person is TOLD anything.
//
// 🛑 IT IS TESTED BECAUSE GETTING IT WRONG IS SILENT IN BOTH DIRECTIONS. Too
// eager and the app nags about a mismatch that is not there; too shy and it
// stays quiet on exactly the state that cost an hour. Neither shows up on any
// screen as a fault.
//
// ⭐ THE ROW THAT EARNS THIS FILE IS 0.5.9 vs 0.5.10. A string comparison says
// "0.5.9" > "0.5.10", because "9" sorts after "1". So a lexical check goes
// SILENT at exactly the version where the minor number gains a digit, and it
// would have looked correct on every version we have shipped so far.
if CommandLine.arguments.contains("--kosmos-app-stale-selftest") {
    var bad = 0
    var ran = 0
    var sawLexicalRow = false
    var sawUnknownLogRow = false
    func check(_ mine: String, _ theirs: String, _ want: Bool?, _ why: String) {
        ran += 1
        if mine == "0.5.9" && theirs == "0.5.10" { sawLexicalRow = true }
        let got = AppDelegate.isBehindForTest(mine, theirs)
        let ok = got == want
        if !ok { bad += 1 }
        let show = { (v: Bool?) in v == nil ? "unknown" : (v! ? "behind" : "not-behind") }
        print((ok ? "PASS  " : "FAIL  ") + mine.padding(toLength: 12, withPad: " ", startingAt: 0)
              + "vs " + theirs.padding(toLength: 12, withPad: " ", startingAt: 0)
              + "-> " + show(got).padding(toLength: 12, withPad: " ", startingAt: 0) + why)
    }
    check("0.5.71", "0.5.73", true,  "the reported case: the app is a release behind")
    check("0.5.73", "0.5.73", false, "same version is not behind")
    check("0.5.74", "0.5.73", false, "AHEAD is not behind, and gets no dialog")
    check("0.5.9",  "0.5.10", true,  "NUMERIC, not lexical: a string compare says otherwise")
    check("0.5.10", "0.5.9",  false, "and the inverse of that row")
    check("0.6.0",  "0.5.99", false, "the major-minor beats the patch")
    check("1.0.0",  "0.9.9",  false, "same, one level up")
    check("0.5.73-rc1", "0.5.73", nil, "a shape we cannot read is UNKNOWN, never a guess")
    check("nonsense", "0.5.73", nil,  "and so is a value nobody parsed")
    check("0.5.73", "",       nil,   "an empty answer from the board is unknown too")

    /* 🛑 THE SENTENCE THE DIAGNOSTIC GETS, which is where the three-state
       verdict used to die. These rows are not about the comparison -- the rows
       above already prove that -- they are about whether the RECORD of it
       distinguishes "we compared and it is not behind" from "we could not
       compare at all". It did not, and both read as the former. */
    func checkSentence(_ mine: String, _ theirs: String, _ mustSay: String, _ mustNotSay: String, _ why: String) {
        ran += 1
        let verdict = AppDelegate.isBehindForTest(mine, theirs)
        let line = AppDelegate.staleLogSentence(mine: mine, theirs: theirs, verdict: verdict)
        if mustSay == "COULD NOT COMPARE" { sawUnknownLogRow = true }
        let ok = line.contains(mustSay) && !line.contains(mustNotSay)
        if !ok { bad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "log ".padding(toLength: 4, withPad: " ", startingAt: 0)
              + mine.padding(toLength: 12, withPad: " ", startingAt: 0)
              + "vs " + theirs.padding(toLength: 12, withPad: " ", startingAt: 0)
              + "-> " + why)
        if !ok { print("      got: " + line) }
    }
    checkSentence("0.5.74", "0.5.73", "not the behind case", "COULD NOT COMPARE",
                  "a real not-behind still says not-behind")
    checkSentence("0.5.73-rc1", "0.5.73", "COULD NOT COMPARE", "not the behind case",
                  "an unreadable version must NOT be recorded as a measured not-behind")
    checkSentence("nonsense", "0.5.73", "COULD NOT COMPARE", "not the behind case",
                  "and neither must a value nobody parsed")
    checkSentence("0.5.73", "", "COULD NOT COMPARE", "not the behind case",
                  "nor an empty answer from the board")
    /* ⭐ THE ROWS THE PROMISE WAS FALSE ON, and stated exactly rather than
       broadly, because an earlier version of this comment claimed more than was
       measured. Run against the pre-fix parser:
         .0.5.73  0..5.73  0.5.73.   parsed as [0,5,73], answering NOT-BEHIND
         0.5.-1                      parsed as [0,5,-1], answering BEHIND
         0.+5.9                      parsed as [0,5,9],  answering BEHIND
         0.5.٧                       ALREADY nil before the fix
       So five were guesses, two of those were wrong in the dangerous
       direction, and the last row is a control rather than new coverage: it
       passes on the old parser too, and it is kept to pin that behaviour. */
    check(".0.5.73", "0.5.73", nil,  "a leading dot is not a version")
    check("0..5.73", "0.5.73", nil,  "nor is an empty middle")
    check("0.5.73.", "0.5.73", nil,  "nor a trailing dot")
    check("0.5.-1",  "0.5.73", nil,  "a NEGATIVE part used to answer behind")
    check("0.+5.9",  "0.5.10", nil,  "and a signed one used to parse")
    check("0.5.٧",   "0.5.73", nil,  "CONTROL: already nil before the fix, pinned so it stays nil")
    /* The notice's buttons, asserted through the SAME function the alert uses,
       so a change to either is visible here. Its own counter and its own token,
       because a button fault is not a wrong version comparison and was being
       reported as one. */
    var buttonsBad = 0
    let btn = AppDelegate.relaunchButtons
    let keys = AppDelegate.relaunchKeyEquivalents(btn)
    func btnCheck(_ ok: Bool, _ what: String) {
        if !ok { buttonsBad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "buttons: " + what)
    }
    btnCheck(btn.titles.indices.contains(btn.returnIndex)
             && btn.titles.indices.contains(btn.restartIndex),
             "both indices name a real button")
    btnCheck(keys.count == btn.titles.count, "every button gets a key equivalent")
    /* #4347: Return now RESTARTS, on purpose (Josh: the button the notice recommends must be the blue
       default). The rows pin that, and pin it by title, so swapping the two strings is caught. */
    if keys.count == btn.titles.count, btn.titles.indices.contains(btn.restartIndex) {
        btnCheck(keys[btn.restartIndex] == "\r",
                 "Return reaches the restart button (it is \"\(btn.titles[btn.restartIndex])\")")
        btnCheck(keys.enumerated().filter { $0.element == "\r" }.count == 1, "exactly one button answers to Return")
        btnCheck(keys.count == 2 && keys[1 - btn.restartIndex] == "\u{1b}", "Not Now answers to Escape")
        let wordsKeys = AppDelegate.relaunchKeyEquivalents(btn, wordsWaiting: true)
        btnCheck(!wordsKeys.contains("\r"), "with words waiting, NO button answers to Return (a Return meant for a message box must not restart)")
    }
    btnCheck(btn.titles.indices.contains(btn.restartIndex)
             && btn.titles[btn.restartIndex] == "Restart Kosmos",
             "the restart button is the one titled \"Restart Kosmos\"")
    btnCheck(btn.titles.count == 2 && btn.titles[1 - btn.restartIndex] == "Not Now",
             "the other button is \"Not Now\"")

    /* #4347: the wait-then-restart decision, as rows. Row 1 is the bug Josh hit: relaunching before the
       app on disk carries the new version put him back on the old one. */
    var stepBad = 0
    func stepCheck(_ got: AppDelegate.RelaunchStep, _ want: AppDelegate.RelaunchStep, _ why: String) {
        let ok = got == want
        if !ok { stepBad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "relaunch step: \(why) -> \(got)")
        ran += 1
    }
    typealias P = AppDelegate.PageSays
    func step(_ fresh: Bool, _ waited: TimeInterval, _ freshFor: TimeInterval, _ page: P) -> AppDelegate.RelaunchStep {
        AppDelegate.relaunchStep(freshFound: fresh, waited: waited, freshFor: freshFor, page: page, idleFor: 0)
    }
    stepCheck(step(false, 0, 0, .safe), .wait, "the app on disk is still old: wait, even if the page is safe")
    stepCheck(step(false, 179, 0, .cannotTell), .wait, "still inside the wait limit")
    stepCheck(step(false, AppDelegate.relaunchWaitLimit, 0, .safe), .giveUp, "the app never caught up: stop, do not reopen")
    stepCheck(step(true, 5, 0, .safe), .relaunchNow, "fresh app, nothing to lose: restart with no question")
    stepCheck(step(true, 5, 0, .wouldLose), .wait, "fresh app, but a draft or a send: wait, never interrupt")
    stepCheck(step(true, 5, 0, .noReply), .wait, "no answer (page mid-load): ask the page again, never the person")
    stepCheck(step(true, 900, AppDelegate.relaunchAskAfter - 1, .wouldLose), .wait,
              "words waiting, not yet for the ask-after time (a long wait for the app does not count)")
    stepCheck(step(true, 900, AppDelegate.relaunchAskAfter, .wouldLose), .askPerson,
              "words left in a box for the ask-after time: ask, rather than stay old forever")
    stepCheck(step(true, 900, AppDelegate.relaunchAskAfter, .noReply), .askPerson,
              "a page that never answers is asked about after the same time")
    stepCheck(step(true, 5, 0, .cannotTell), .askPerson, "the page cannot tell: ask, with Restart as the default")
    stepCheck(step(true, 9999, 9999, .hold), .wait,
              "What's New deciding or open, or the person just active: wait (asked only once the Mac has had no input for two hours)")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 900, freshFor: 15, page: .cannotTell, askedBefore: true, idleFor: 0), .wait,
              "after Not Now, a page that cannot tell is not asked again")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 9999, freshFor: 9999, page: .wouldLose, askedBefore: true, idleFor: 0), .wait,
              "after Not Now, words left for any length of time never bring the dialog back (asked at most once)")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 900, freshFor: 15, page: .safe, askedBefore: true, idleFor: 0), .relaunchNow,
              "after Not Now, once the words are sent the restart happens with no question")
    stepCheck(AppDelegate.relaunchStep(freshFound: false, waited: AppDelegate.relaunchWaitLimit + 1, freshFor: 30, page: .safe,
                                       seenFresh: true, idleFor: 0), .wait,
              "the new app was seen, then briefly unreadable (mid-swap) past the limit: wait, do not say it did not update")
    stepCheck(AppDelegate.relaunchStep(freshFound: false, waited: 9999, freshFor: 0, page: .safe, toldGaveUp: true, idleFor: 0), .wait,
              "after telling the person once, keep looking quietly: never a second notice")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 9999, freshFor: 9999, page: .cannotTell, toldGaveUp: true,
                                       askedBefore: true, idleFor: 0), .wait,
              "an app that lands after the notice, on a page that cannot tell: no second question for the same update")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 9999, freshFor: 0, page: .safe, toldGaveUp: true, idleFor: 0), .relaunchNow,
              "an app that lands after the notice still gets the silent restart")

    /* kosmos#9901: What's New open is a hold only while someone is at the Mac. On main an unattended Mac waited for ever. */
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 9999, freshFor: 9999, page: .holdWhatsNew, attended: true, idleFor: 0), .wait,
              "What's New open, the person at the Mac: wait, never ask")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 5, freshFor: 0, page: .holdWhatsNew, attended: false, idleFor: 0), .relaunchNow,
              "What's New open on a Mac nobody is at: restart, with no question (it is shown again afterwards)")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 9999, freshFor: 9999, page: .holdWhatsNew, askedBefore: true,
                                       attended: false, idleFor: 0), .relaunchNow,
              "after a Not Now, an unattended Mac still restarts silently")
    stepCheck(AppDelegate.relaunchStep(freshFound: false, waited: 5, freshFor: 0, page: .holdWhatsNew, attended: false, idleFor: 0), .wait,
              "no new app on disk yet: wait, whatever What's New is doing")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 9999, freshFor: 9999, page: .hold, attended: false, idleFor: 600), .wait,
              "CONTROL: any other hold (the person used the Mac in the last two hours) is not cut short")
    /* kosmos#9901, 0.8.51: a plain hold on a Mac nobody is at waited for ever. Past two hours of it, the person is asked
       once; with someone at the Mac, or after a Not Now, or before the two hours, it still waits. */
    let holdLimit = AppDelegate.relaunchHoldUnattendedLimit
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: holdLimit, freshFor: holdLimit, page: .hold, attended: false,
                                       idleFor: holdLimit), .askPerson,
              "a plain hold, the new app two hours on disk, no input on the Mac for two hours: ask once")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: holdLimit, freshFor: holdLimit - 1, page: .hold, attended: false,
                                       idleFor: 99999), .wait,
              "CONTROL: the new app on disk just under two hours: still waits")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 99999, freshFor: 99999, page: .hold, attended: false,
                                       idleFor: holdLimit - 1), .wait,
              "CONTROL: the last input on the Mac just under two hours ago: still waits")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 99999, freshFor: 99999, page: .hold, attended: true,
                                       idleFor: 60), .wait,
              "CONTROL: someone used the Mac a minute ago: a hold does not ask")
    stepCheck(AppDelegate.relaunchStep(freshFound: true, waited: 99999, freshFor: 99999, page: .hold, askedBefore: true,
                                       attended: false, idleFor: 99999), .wait,
              "CONTROL: after a Not Now, a hold is not asked about again")
    /* kosmos#9901: the relaunch line again once an hour while it stays the same, so a loop still asking leaves a trace. */
    func dueCheck(_ got: Bool, _ want: Bool, _ why: String) {
        let ok = got == want
        if !ok { stepBad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "relaunch log repeat: \(why) -> \(got)")
        ran += 1
    }
    let rep = AppDelegate.relaunchLogRepeat
    dueCheck(AppDelegate.relaunchLogDue(line: "a", last: nil, lastAt: nil, now: 10), true, "the first line is logged")
    dueCheck(AppDelegate.relaunchLogDue(line: "b", last: "a", lastAt: 10, now: 11), true, "a changed line is logged at once")
    dueCheck(AppDelegate.relaunchLogDue(line: "a", last: "a", lastAt: 10, now: 10 + rep - 1), false,
             "CONTROL: the same line within the hour is not repeated")
    dueCheck(AppDelegate.relaunchLogDue(line: "a", last: "a", lastAt: 10, now: 10 + rep), true, "the same line after an hour is logged again")

    /* kosmos#9901: What's New carried across the restart: only a version and its highlights, only from another process,
       only within two hours. */
    let carryIn = #"{"version":"0.8.46","highlights":[{"icon":"spark","title":"A thing","line":"It does a thing.","x":1}],"extra":"no"}"#
    let carryJSON = AppDelegate.carriedWhatsNewJSON(fromPage: carryIn)
    stepCheck(carryJSON == #"{"highlights":[{"icon":"spark","line":"It does a thing.","title":"A thing"}],"version":"0.8.46"}"# ? .wait : .giveUp, .wait,
              "the carry keeps only the version and each highlight's icon, title and line")
    stepCheck(AppDelegate.carriedWhatsNewJSON(fromPage: #"{"version":"0.8.46\n","highlights":[{"icon":"spark"}]}"#) == nil ? .wait : .giveUp, .wait,
              "a version of any other shape carries nothing")
    stepCheck(AppDelegate.carriedWhatsNewJSON(fromPage: false) == nil ? .wait : .giveUp, .wait, "a page with nothing open carries nothing")
    // The hand-over's answers and what each leads to.
    stepCheck(AppDelegate.handOver(carryIn) == .kept(carryJSON ?? "") ? .wait : .giveUp, .wait, "a What's New handed over is kept")
    stepCheck(AppDelegate.handOver(NSNumber(value: false)) == .tookBack ? .wait : .giveUp, .wait, "the page's false takes the hold back")
    stepCheck(AppDelegate.handOver(NSNumber(value: 0)) == .restartWithout ? .wait : .giveUp, .wait, "CONTROL: a number 0 is not the page's false")
    stepCheck(AppDelegate.handOver("nothing") == .restartWithout ? .wait : .giveUp, .wait, "nothing showable restarts without it, never waits for ever")
    stepCheck(AppDelegate.handOver(nil) == .restartWithout ? .wait : .giveUp, .wait, "no answer restarts without it")
    stepCheck(AppDelegate.afterHandOver(.tookBack, cameBack: false, dialogOpen: false), .wait, "a page that took the hold back is waited on")
    stepCheck(AppDelegate.afterHandOver(.kept("x"), cameBack: true, dialogOpen: false), .wait, "a person who came back is waited on")
    stepCheck(AppDelegate.afterHandOver(.kept("x"), cameBack: false, dialogOpen: true), .wait, "a dialog that opened meanwhile is waited on")
    stepCheck(AppDelegate.afterHandOver(.kept("x"), cameBack: false, dialogOpen: false), .relaunchNow, "otherwise the restart goes ahead")
    stepCheck(AppDelegate.afterHandOver(.restartWithout, cameBack: false, dialogOpen: false), .relaunchNow,
              "with nothing to carry it goes ahead too (an open What's New with nothing showable never holds for ever)")
    stepCheck(AppDelegate.afterHandOver(nil, cameBack: false, dialogOpen: false), .relaunchNow, "and when the page never answered")
    stepCheck(AppDelegate.carriedWhatsNewJSON(fromPage: #"{"version":"0.8.46","highlights":[{"icon":"spark"}]}"#) == nil ? .wait : .giveUp, .wait,
              "a highlight with no title or line is not carried (it would show an empty tile)")
    let rec: [String: Any] = ["json": carryJSON ?? "", "at": 1000.0, "pid": 41]
    stepCheck(AppDelegate.carriedWhatsNewScript(record: rec, now: 1060, myPid: 42)?.contains("window.kosmosWhatsNewCarried = {") == true ? .wait : .giveUp, .wait,
              "the new process puts it in front of the page")
    stepCheck(AppDelegate.carriedWhatsNewScript(record: rec, now: 1060, myPid: 42)?.contains("if (location.hostname === '127.0.0.1' && ") == true ? .wait : .giveUp,
              .wait, "and only on this computer's board, not a page the window navigates to")
    stepCheck(AppDelegate.carriedWhatsNewScript(record: rec, now: 1060, myPid: 42)?.contains("Date.now() < 8200000 &&") == true ? .wait : .giveUp, .wait,
              "and only until two hours after it was kept, on every load (a reload days later shows nothing)")
    stepCheck(AppDelegate.carriedWhatsNewScript(record: rec, now: 1060, myPid: 41) == nil ? .wait : .giveUp, .wait,
              "the process that wrote it (a restart that failed) does not show it again")
    stepCheck(AppDelegate.carriedWhatsNewScript(record: rec, now: 1000 + 2 * 60 * 60, myPid: 42) == nil ? .wait : .giveUp, .wait,
              "two hours later it is not shown")
    var tampered = rec; tampered["json"] = #"{"version":"0.8.46","highlights":[]};alert(1)//"#
    stepCheck(AppDelegate.carriedWhatsNewScript(record: tampered, now: 1060, myPid: 42) == nil ? .wait : .giveUp, .wait,
              "settings that are not exactly what the app wrote put nothing in front of the page")

    /* kosmos#9901: the line a person's Mac keeps for each change in the restart loop's answer. */
    func lineCheck(_ got: String?, _ want: String?, _ why: String) {
        let ok = got == want
        if !ok { stepBad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "relaunch log line: \(why) -> \(got ?? "nil")")
        ran += 1
    }
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .wait, page: .hold, dialogOpen: false, macBusy: false),
              "#9901: app 0.8.44, board 0.8.45: the page says hold (What's New pending, open over something that would be lost, "
              + "reading aloud, or the person just used the window); next: wait",
              "a page that holds names the hold and the wait")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .wait, page: nil, dialogOpen: true, macBusy: false),
              "#9901: app 0.8.44, board 0.8.45: waiting: a dialog of this app's own is open; next: wait",
              "a dialog of the app's own comes before anything the page says")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .wait, page: .safe, dialogOpen: false, macBusy: true),
              "#9901: app 0.8.44, board 0.8.45: waiting: another app is in front and the Mac is in use; next: wait",
              "a safe page held back by a Mac in use says so, not 'safe'")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .relaunchNow, page: .safe, dialogOpen: false, macBusy: false),
              "#9901: app 0.8.44, board 0.8.45: the page says nothing would be lost; next: restart now",
              "the restart itself is recorded")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .wait, page: nil, dialogOpen: false, macBusy: false),
              "#9901: app 0.8.44, board 0.8.45: waiting: no app on disk carries the new version yet; next: wait",
              "no new app on disk yet")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .relaunchNow, page: .holdWhatsNew, dialogOpen: false, macBusy: false),
              "#9901: app 0.8.44, board 0.8.45: What's New is open and nobody is at the Mac; restarting, and keeping it for the new window if the page hands it over; next: restart now",
              "the bounded What's New hold says why it restarted")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .relaunchNow, page: .holdWhatsNew, dialogOpen: false, macBusy: false,
                                          carried: true),
              "#9901: app 0.8.44, board 0.8.45: What's New was kept for the new window; restarting; next: restart now",
              "after the hand-over, the line says What's New went with the restart")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .relaunchNow, page: .holdWhatsNew, dialogOpen: false, macBusy: false,
                                          carried: false),
              "#9901: app 0.8.44, board 0.8.45: the page did not hand What's New over; restarting without it; next: restart now",
              "or that it did not")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .wait, page: nil, dialogOpen: false, macBusy: false,
                                          relaunchFailed: true),
              "#9901: app 0.8.44, board 0.8.45: the new app did not open; staying on this version; next: wait",
              "a restart that failed says so, so the log's last word is not 'restart now'")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .wait, page: .holdWhatsNew, dialogOpen: false, macBusy: false,
                                          carried: false),
              "#9901: app 0.8.44, board 0.8.45: the page took back What's New's hold at the hand-over; next: wait",
              "a restart the page called off at the hand-over says so")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "0.8.45", step: .wait, page: .holdWhatsNew, dialogOpen: false, macBusy: false),
              "#9901: app 0.8.44, board 0.8.45: What's New is open and the person is at the Mac; next: wait",
              "and why it waits")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44", theirs: "http://127.0.0.1/?t=x", step: .wait, page: .hold, dialogOpen: false, macBusy: false),
              nil, "a version of any other shape writes nothing (only fixed words and a.b.c reach the unified log)")
    lineCheck(AppDelegate.relaunchLogLine(mine: "0.8.44\n", theirs: "0.8.45", step: .wait, page: .hold, dialogOpen: false, macBusy: false),
              nil, "a version with a trailing line break writes nothing")

    /* #4347: a newer app than the board version we started waiting for is accepted: the board can
       move on again during the wait, and an exact match would then wait out the limit and wrongly
       say the app did not update. */
    let a1 = URL(fileURLWithPath: "/Applications/Kosmos.app")
    stepCheck(AppDelegate.pickFresh([(a1, "0.7.06")], theirs: "0.7.05") == a1 ? .wait : .giveUp, .wait,
              "an app NEWER than the awaited version is accepted")
    let own = URL(fileURLWithPath: "/Users/x/Applications/Kosmos.app")
    stepCheck(AppDelegate.pickFresh([(a1, "0.7.06"), (own, "0.7.05")], theirs: "0.7.05") == own ? .wait : .giveUp, .wait,
              "an EXACT match beats a newer copy listed first (another account's newer /Applications copy)")
    stepCheck(AppDelegate.pickFresh([(a1, "0.7.04")], theirs: "0.7.05") == nil ? .wait : .giveUp, .wait,
              "an app OLDER than the awaited version is not")

    /* #4347: the version is read from the plist ON DISK. A scratch bundle whose plist is rewritten must
       read as the new version, which the cached Bundle(url:) does not do for a path already loaded. */
    let tmpApp = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("kosmos-4347-\(getpid()).app")
    let plistDir = tmpApp.appendingPathComponent("Contents")
    try? FileManager.default.createDirectory(at: plistDir, withIntermediateDirectories: true)
    func writeVersion(_ v: String) {
        (["CFBundleShortVersionString": v] as NSDictionary).write(to: plistDir.appendingPathComponent("Info.plist"), atomically: true)
    }
    writeVersion("0.7.03")
    stepCheck(AppDelegate.onDiskVersion(tmpApp) == "0.7.03" ? .wait : .giveUp, .wait, "on-disk read sees the old version")
    _ = Bundle(url: tmpApp)?.infoDictionary   // load and cache it, as a running app has
    writeVersion("0.7.05")
    stepCheck(AppDelegate.onDiskVersion(tmpApp) == "0.7.05" ? .wait : .giveUp, .wait,
              "after the bundle is rewritten, the on-disk read sees the NEW version")
    try? FileManager.default.removeItem(at: tmpApp)
    if stepBad > 0 {
        print("\nstale-check: the wait-then-restart decision or the on-disk version read is wrong (#4347)")
        exit(1)
    }

    if buttonsBad > 0 {
        print("\nstale-check: the relaunch notice's buttons are wrong, which is not the version comparison")
        exit(1)
    }
    ran += 5

    /* 🛑 #1182: THE LOOP, AS ROWS. Josh hit "Quit and Open Again", got the same
       notice, hit it again, and the only exit was a button that reads as
       declining the update. These rows are the loop and its exit.

       ⚠️ ROW 2 IS THE ONE THAT FAILS ON THE OLD CODE, and rows 1 and 3 are what
       stop somebody "fixing" it by never offering the relaunch at all -- which
       would trade a loop for a window that can never catch up even when
       reopening WOULD have worked. */
    var adviceBad = 0
    func advCheck(_ got: AppDelegate.StaleAdvice, _ want: AppDelegate.StaleAdvice, _ what: String) {
        let ok = got == want
        if !ok { adviceBad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "advice: " + what + " -> \(got)")
    }
    advCheck(AppDelegate.staleAdvice(mine: "0.5.87", theirs: "0.5.89", relaunchedAt: nil),
             .offerRelaunch, "first sight of a newer board offers the reopen")
    advCheck(AppDelegate.staleAdvice(mine: "0.5.87", theirs: "0.5.89", relaunchedAt: "0.5.87"),
             .cannotSelfHeal, "reopened at this version and came back to it: STOP OFFERING IT")
    advCheck(AppDelegate.staleAdvice(mine: "0.5.87", theirs: "0.5.89", relaunchedAt: "0.5.80"),
             .offerRelaunch, "a relaunch recorded at a DIFFERENT version does not gag this one")
    /* 🔑 THE BOARD MOVING AGAIN IS THE EXPECTED CASE, NOT AN EDGE ONE. Josh's
       own screenshots show 0.5.88 then 0.5.89 against a window stuck at 0.5.87.
       Keyed on `theirs`, this row would re-arm the loop on every board release. */
    advCheck(AppDelegate.staleAdvice(mine: "0.5.87", theirs: "0.5.90", relaunchedAt: "0.5.87"),
             .cannotSelfHeal, "the board moving on again does not re-arm the loop")
    advCheck(AppDelegate.staleAdvice(mine: "0.5.89", theirs: "0.5.89", relaunchedAt: "0.5.89"),
             .silent, "not behind stays silent even with a relaunch recorded")
    advCheck(AppDelegate.staleAdvice(mine: "0.5.90", theirs: "0.5.89", relaunchedAt: nil),
             .silent, "AHEAD of the board still says nothing, the untouched direction")
    if adviceBad > 0 {
        print("\nstale-check: the #1182 relaunch advice is wrong, which is the loop Josh hit")
        exit(1)
    }
    ran += 6

    /* #6158: a restart nobody asked for, behind another app, never takes focus; the flag that says so is one-shot. */
    var quietBad = 0
    func quietCheck(_ ok: Bool, _ what: String) {
        if !ok { quietBad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "quiet: " + what)
    }
    quietCheck(!relaunchMayActivate(asked: false, wasActive: false), "a restart nobody asked for, behind another app, does not take focus")
    quietCheck(relaunchMayActivate(asked: true, wasActive: false), "the person pressed Restart: the fresh copy comes to the front")
    quietCheck(relaunchMayActivate(asked: false, wasActive: true), "Kosmos was already in front: it stays in front")
    setenv(kRelaunchQuietEnvKey, "1", 1)
    quietCheck(consumeQuietRelaunch(), "a fresh copy told it was a quiet restart reads it")
    quietCheck(!consumeQuietRelaunch() && ProcessInfo.processInfo.environment[kRelaunchQuietEnvKey] == nil,
               "and only once: the board it starts never inherits it")
    setenv(kRelaunchQuietEnvKey, "0", 1)
    quietCheck(!consumeQuietRelaunch(), "only the value 1 means quiet")
    if quietBad > 0 {
        print("\nstale-check: a restart nobody asked for would take focus, or its flag lingers (#6158)")
        exit(1)
    }
    ran += 6

    /* 🛑 #2094: THE RELAUNCH TARGET, AS ROWS. Josh's window ran a stale 0.6.26
       bundle against a 0.6.27 board; offerRelaunch reopened Bundle.main (that same
       stale bundle) forever. pickFresh chooses the installed copy that carries the
       board's version instead. Row 2 returns nil: no copy has caught up, so the caller
       waits for one (#4347) rather than reopening a stale bundle. */
    var freshBad = 0
    func freshCheck(_ got: URL?, _ want: URL?, _ what: String) {
        let ok = got?.path == want?.path
        if !ok { freshBad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "fresh-relaunch: " + what + " -> \(got?.path ?? "nil")")
    }
    let sysApp = URL(fileURLWithPath: "/Applications/Kosmos.app")
    let homeApp = URL(fileURLWithPath: "/Users/x/Applications/Kosmos.app")
    freshCheck(AppDelegate.pickFresh([(sysApp, "0.6.27"), (homeApp, "0.6.26")], theirs: "0.6.27"), sysApp,
               "the /Applications copy carrying the board version is chosen over a stale one")
    freshCheck(AppDelegate.pickFresh([(sysApp, "0.6.26"), (homeApp, "0.6.26")], theirs: "0.6.27"), nil,
               "no copy carries the board version -> nil, so the caller waits")
    freshCheck(AppDelegate.pickFresh([(sysApp, nil), (homeApp, "0.6.27")], theirs: "0.6.27"), homeApp,
               "an UNREADABLE candidate is skipped, not chosen")
    freshCheck(AppDelegate.pickFresh([(sysApp, "0.6.27"), (homeApp, "0.6.27")], theirs: "0.6.27"), sysApp,
               "with two matches the first listed (canonical /Applications) wins")
    if freshBad > 0 {
        print("\nstale-check: the #2094 fresh-copy relaunch target is wrong, which is the loop Josh hit")
        exit(1)
    }
    ran += 4

    /* 🛑 #1182: THE ESCAPE MUST NOT BE THE MISLEADING BUTTON. "Not Now" was the
       only way out of the loop and it reads as declining the update. This spec
       is checked BY TITLE, not by index: the sibling spec's own comment records
       that index-only checks passed while a swapped title inverted the product. */
    var exitBad = 0
    func exitCheck(_ ok: Bool, _ what: String) {
        if !ok { exitBad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "cannot-self-heal: " + what)
    }
    let cs = AppDelegate.cannotSelfHealButtons
    exitCheck(!cs.titles.contains("Not Now"),
              "the escape is not \"Not Now\", which read as declining the update")
    exitCheck(!cs.titles.contains("Quit and Open Again"),
              "the action that looped is NOT offered again")
    exitCheck(cs.titles.indices.contains(cs.returnIndex) && cs.titles[cs.returnIndex] == "Keep Working",
              "Return lands on the harmless dismiss")
    /* ⚠️ -1 ON PURPOSE. Nothing here quits, so anything reaching for "the button
       that quits" must find nothing rather than find the wrong one. */
    exitCheck(!cs.titles.indices.contains(cs.destructiveIndex),
              "there is no destructive button, because nothing here quits")
    if exitBad > 0 {
        print("\nstale-check: the #1182 exit notice would leave the person in the loop")
        exit(1)
    }
    ran += 4

    /* 🛑 A POPULATION FLOOR, because `bad == 0` is ALSO true of zero checks.
       An edit that deletes every row would print "all good" and pass the
       release gate having proved nothing: an instrument for silent failures
       with the exact failure mode it exists to catch. Mona Lisa found this
       shape in her own gate tonight and the lesson is hers.
       ⭐ And the load-bearing row is named, not merely counted: 0.5.9 vs
       0.5.10 is the one the whole file is justified by, so its absence must be
       a failure rather than a smaller number. */
    if ran < 35 { print("\nstale-check: only \(ran) checks ran, so this proved nothing"); exit(1) }
    if !sawLexicalRow { print("\nstale-check: the 0.5.9 vs 0.5.10 row is gone, which is the row this file exists for"); exit(1) }
    /* ⚠️ A COUNT FLOOR DOES NOT PROTECT A SPECIFIC ROW, which is why the line
       above exists and why this one has to. Deleting the four log rows and
       adding four others anywhere else leaves `ran` untouched and the floor
       satisfied. This pins the one the fix exists for: that an UNKNOWN verdict
       is recorded as unknown rather than as a measured not-behind. */
    if !sawUnknownLogRow { print("\nstale-check: the COULD NOT COMPARE log row is gone, and it is the row that keeps a three-state verdict from being logged as two"); exit(1) }
    print(bad == 0 ? "\nstale-check: all good, \(ran) checks" : "\nstale-check: \(bad) FAILED")
    exit(bad == 0 ? 0 : 1)
}

// #4356: this computer's mode, and where a connect computer's window may go. Pure, so no window
// server is needed; tools/build-kosmos-bundle.sh runs it at every bundle build.
if CommandLine.arguments.contains("--kosmos-app-mode-selftest") {
    var bad = 0
    var ran = 0
    func mode(_ bytes: [UInt8]?, _ want: ComputerMode, _ why: String) {
        ran += 1
        let got = computerMode(fromFile: bytes.map { Data($0) })
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + got.rawValue.padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    mode(nil, .unset, "no file: never chosen, behaves as today")
    mode(Array("run".utf8), .run, "run")
    mode(Array("run\n".utf8), .run, "run with the newline the app writes")
    mode(Array("run\n\n".utf8), .run, "trailing newlines dropped, as the installer's $(cat) does")
    mode(Array("connect\n".utf8), .connect, "connect")
    mode(Array("both\n".utf8), .both, "both (runs agents, and connects to other computers)")
    mode(Array(" run".utf8), .unreadable, "a space is not dropped (the installer would not match it either)")
    mode(Array("run\r\n".utf8), .unreadable, "a CR is not dropped either")
    mode(Array("RUN".utf8), .unreadable, "case matters, as in the installer")
    mode(Array("".utf8), .unreadable, "AN EMPTY FILE ASKS AGAIN, it does not become run")
    mode(Array("unset".utf8), .unreadable, "unset is not a stored choice")
    mode([0xff, 0xfe], .unreadable, "bytes that are not text")
    // #6358: the sign-in-again throttle.
    func again(_ now: TimeInterval, _ last: TimeInterval?, _ want: Bool, _ why: String) {
        ran += 1
        let got = shouldSignInAgain(now: now, last: last)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "again      " : "wait       ") + why)
    }
    again(100, nil, true, "never tried: sign in again")
    again(100, 100 - signInAgainMinGap + 1, false, "tried under a minute ago: wait (a refused token must not loop)")
    again(100, 100 - signInAgainMinGap, true, "a minute since the last try: again")
    // #6358: what the log may show of a board address.
    func logged(_ s: String, _ want: String, _ why: String) {
        ran += 1
        let got = URL(string: s).map(urlForLog) ?? "(not a URL)"
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "log        " + why + (got == want ? "" : " -- got " + got))
    }
    logged("http://127.0.0.1:16180/?token=abc123", "http://127.0.0.1:16180/?token=hidden", "the token is hidden")
    logged("http://127.0.0.1:16180/?first-run=1&token=abc123&mode=run", "http://127.0.0.1:16180/?first-run=1&token=hidden&mode=run", "other items are kept")
    logged("http://127.0.0.1:16180/", "http://127.0.0.1:16180/", "no token: unchanged")
    // #6358: the page the window signs in again on: never an address that is not this board.
    func againOn(_ s: String?, _ want: String, _ why: String) {
        ran += 1
        let got = signInAgainPage(s.flatMap { URL(string: $0) }, board: ("127.0.0.1", 16180))
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "again on   " + why + (got == want ? "" : " -- got " + got))
    }
    againOn("http://127.0.0.1:16180/?tab=projects#p1", "http://127.0.0.1:16180/?tab=projects#p1", "this board's page is kept")
    againOn("https://amy.kosmosplus.com/", "http://127.0.0.1:16180/", "A KOSMOS+ PAGE IS NOT THIS BOARD: the front page, never the token on a remote host")
    againOn("http://127.0.0.1:16200/", "http://127.0.0.1:16180/", "another port is not this board")
    againOn("http://user@127.0.0.1:16180/", "http://127.0.0.1:16180/", "a user in the address is refused")
    againOn(nil, "http://127.0.0.1:16180/", "no committed page: the front page")
    againOn("http://127.0.0.1:16180/?tab=a&token=OLD", "http://127.0.0.1:16180/?tab=a", "a stale token in the page is dropped (board.token's is added next)")
    againOn("http://127.0.0.1:16180/?signin=failed", "http://127.0.0.1:16180/", "the could-not-sign-in marker is dropped")
    againOn("http://127.0.0.1:16180/?boot=N&tab=a", "http://127.0.0.1:16180/?tab=a", "a stale boot= is dropped too")
    func decide(_ last: TimeInterval?, _ refused: Bool, _ haveToken: Bool, _ gaveUp: Bool, _ want: SignInAgain, _ why: String) {
        ran += 1
        let got = signInAgainDecision(now: 1000, last: last, refused: refused, haveToken: haveToken, gaveUp: gaveUp)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "decide     " + why)
    }
    decide(nil, false, true, false, .signIn, "first sign-out: sign in")
    decide(1000 - signInAgainMinGap, false, true, false, .signIn, "a minute later, not refused (a second restart): sign in again")
    decide(1000 - 1, false, true, false, .wait, "within the minute, not refused: wait")
    decide(1000 - 1, true, true, false, .giveUp, "THE BOARD REFUSED THE SIGN-IN: give up once, no reload loop")
    decide(nil, false, false, false, .giveUp, "no board token to sign in with: give up, say what to do")
    decide(1000 - signInAgainMinGap, true, true, true, .stay, "after giving up: stay out of it")
    func tries(_ n: Int, _ want: SignInAgain, _ why: String) {
        ran += 1
        let got = signInAgainDecision(now: 1000, last: 1000 - signInAgainMinGap, refused: false, haveToken: true, gaveUp: false, triesWithoutRead: n)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "tries      " + why)
    }
    tries(signInAgainTries - 1, .signIn, "two accepted sign-ins with no read yet: try once more")
    tries(signInAgainTries, .giveUp, "THREE ACCEPTED SIGN-INS AND STILL NO READ: give up, not a reload every minute forever")
    func refusedOn(_ s: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = signInWasRefused(s.flatMap { URL(string: $0) }, board: ("127.0.0.1", 16180), current: "T")
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "refused?   " + why)
    }
    refusedOn("http://127.0.0.1:16180/?tab=a&token=T", true, "the board kept ?token= (no redirect): refused")
    refusedOn("http://127.0.0.1:16180/?tab=a", false, "redirected to the clean address: accepted")
    refusedOn("https://amy.kosmosplus.com/?token=T", false, "another origin says nothing about this board")
    refusedOn(nil, false, "nothing committed (the board was down): not a refusal")
    refusedOn("http://127.0.0.1:16180/?token=OLD", false, "a refusal of an older token: board.token changed since, so try once more")
    func link(_ s: String, _ clicked: Bool, _ want: ConnectLink, _ why: String) {
        ran += 1
        let got = URL(string: s).map { connectLinkDecision(for: $0, clicked: clicked) }
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got?.rawValue ?? "nil").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    link("https://login.kosmosplus.com/", false, .inApp, "sign-in stays in the window")
    link("https://login.kosmosplus.com/signin?open=josh.kosmosplus.com", false, .inApp, "slice 2's open intent stays in the window")
    link("https://josh.kosmosplus.com/#kst=abc", false, .inApp, "a computer's board, after the handoff")
    link("https://LOGIN.KosmosPlus.com/", false, .inApp, "hosts are not case sensitive")
    link("https://josh.kosmosplus.com:443/", false, .inApp, "443 is the default port")
    // #5169: an UNCLICKED foreign https nav (a redirect or a script navigation) is now REFUSED, not sent
    // to the browser. These hosts are all foreign (not the person's computers), and unclicked, so they block.
    link("https://josh.kosmosplus.com:8443/", false, .block, "another port is not ours; an unclicked nav to it is refused")
    link("https://a.b.kosmosplus.com/", false, .block, "two labels deep is not a computer; refused unclicked")
    link("https://-x.kosmosplus.com/", false, .block, "a label must not start with a hyphen; refused unclicked")
    link("https://x-.kosmosplus.com/", false, .block, "nor end with one; refused unclicked")
    link("https://a_b.kosmosplus.com/", false, .block, "an underscore is not a host label (iOS refuses it too); refused unclicked")
    link("https://xn--80ak6aa92e.kosmosplus.com/", false, .block, "a punycode lookalike is refused (#5169), not sent to the browser")
    link("https://" + String(repeating: "a", count: 64) + ".kosmosplus.com/", false, .block, "a label over 63 characters is not a host; refused unclicked")
    link("https://kosmosplus.com.evil.example/", false, .block, "a lookalike suffix is refused unclicked, not browsered (#5169)")
    link("https://user@login.kosmosplus.com/", false, .block, "a user part is not ours; refused unclicked")
    link("https://stripe.com/pay", false, .block, "#5169: an UNCLICKED foreign nav (a redirect or script) is refused, not sent to the browser")
    link("https://stripe.com/pay", true, .browser, "#5169: a CLICKED foreign link still opens in the browser (only an unclicked nav is refused)")
    link("http://127.0.0.1:16180/", false, .block, "THIS COMPUTER'S STOPPED BOARD IS NEVER LOADED by a script or redirect")
    link("http://example.com/", true, .browser, "plain http, clicked, goes to the browser")
    link("mailto:help@kosmosplus.com", true, .browser, "a clicked mail link opens Mail")
    link("mailto:help@kosmosplus.com", false, .block, "a scripted mail link does not")
    link("javascript:alert(1)", true, .block, "javascript: is refused")
    link("file:///etc/passwd", true, .block, "file: is refused")
    link("about:blank", false, .inApp, "about:blank for the page's own use")
    // #5169: the board-aware rule + the Kosmos+-SITE checkout exception. navCase computes fromKosmosPlusPage
    // through isKosmosPlusSiteURL(page), so these pin the FULL chain (which page counts as the site), not just
    // the bool. The MERGE-GATE row is the checkout hand-off: it must stay .browser, and it fails on the pre-fix
    // WIP (where the logic was clicked ? .browser : .block, so an unclicked checkout blocked and Buy broke).
    func navCase(_ s: String, clicked: Bool = false, page: String? = nil, board: (host: String, port: Int)? = nil, _ want: ConnectLink, _ why: String) {
        ran += 1
        let got = URL(string: s).map { connectLinkDecision(for: $0, clicked: clicked, board: board, fromKosmosPlusPage: isKosmosPlusSiteURL(page.flatMap { URL(string: $0) })) }
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got?.rawValue ?? "nil").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    navCase("https://checkout.stripe.com/pay", page: "https://login.kosmosplus.com/signin", .browser, "#5169 MERGE GATE: an UNCLICKED checkout hand-off from the Kosmos+ sign-in page opens in the browser, so Buy works (fails on the pre-fix WIP, which blocked it)")
    navCase("https://checkout.stripe.com/pay", page: "https://kosmosplus.com/", .browser, "#5169: the apex is the site too; its scripted checkout hand-off opens in the browser")
    navCase("https://evil.example/", page: "https://josh.kosmosplus.com/", .block, "#5169: an unclicked foreign nav from a COMPUTER board (josh.kosmosplus.com, not the site) is still refused")
    navCase("https://evil.example/", page: "http://127.0.0.1:27500/", .block, "#5169: an unclicked foreign nav from the local board page is refused")
    navCase("https://evil.example/", page: nil, .block, "#5169: an unclicked foreign nav with no current page is refused")
    navCase("http://127.0.0.1:27500/", board: (host: "127.0.0.1", port: 27500), .inApp, "#5169: a run/both computer's OWN local board stays in-app, even unclicked")
    navCase("http://127.0.0.1:27501/", board: (host: "127.0.0.1", port: 27500), .block, "#5169: a DIFFERENT local port is not this computer's board; refused unclicked")
    navCase("https://checkout.stripe.com/", clicked: true, page: "http://127.0.0.1:27500/", .browser, "#5169: a CLICKED foreign link opens in the browser even from the board (the person chose it)")
    func siteIs(_ s: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = isKosmosPlusSiteURL(s.flatMap { URL(string: $0) })
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "site" : "not-site").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    siteIs("https://login.kosmosplus.com/signin", true, "#5169: the sign-in coordinator IS the Kosmos+ site")
    siteIs("https://josh.kosmosplus.com/", false, "#5169: a computer's board address is NOT the site (so a board page stays blocked)")
    siteIs("https://checkout.stripe.com/", false, "#5169: a foreign host is not the site")
    // #5167 (2026-10-27): a download refusal is said on screen, but never over another alert or soon after the last.
    func shows(up: Bool, asking: Bool, lastAgo: TimeInterval?, page: Int = 0, _ want: Bool, _ why: String) {
        ran += 1
        let now = Date(timeIntervalSince1970: 1_000_000)
        let got = refusalShouldShow(up: up, asking: asking, lastAt: lastAgo.map { now.addingTimeInterval(-$0) }, now: now, window: 10,
                                    shownThisPage: page, perPage: 2)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "shown" : "logged").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    shows(up: false, asking: false, lastAgo: nil, true, "A REFUSAL IS SAID ON SCREEN (an outside report: a logged-only refusal reads as nothing happening)")
    shows(up: true, asking: false, lastAgo: nil, false, "not while another download alert is on screen (a repeating page cannot pile them up)")
    shows(up: false, asking: true, lastAgo: nil, false, "not while the Allow question is up (a Return meant for one must not answer the other)")
    shows(up: true, asking: true, lastAgo: nil, false, "not while both are up")
    shows(up: false, asking: false, lastAgo: 3, false, "ANY refusal within the window after the last OK is logged only (review 1: two alternating sentences trapped the person)")
    shows(up: true, asking: false, lastAgo: 3, false, "not while an alert is up, inside the window too")
    shows(up: false, asking: false, lastAgo: 10, true, "CONTROL: once the window has passed, a refusal is said again")
    shows(up: false, asking: false, lastAgo: nil, page: 2, false, "AT MOST TWO OF ONE SENTENCE ON ONE PAGE (review 2: a page retrying on a timer put one up every window)")
    shows(up: false, asking: false, lastAgo: nil, page: 1, true, "CONTROL: the second of a sentence on a page is said")
    // #5167: which downloads the app saves, and where.
    func dl(_ target: String, _ page: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = URL(string: target).map { isSameOriginDownload($0, page: page.flatMap { URL(string: $0) }) } ?? false
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "save" : "policy").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    dl("https://josh.kosmosplus.com/api/attachment/0123", "https://josh.kosmosplus.com/#kst=abc", true, "an attachment over Kosmos+ is saved")
    dl("https://josh.kosmosplus.com/api/agent/a/files/download?name=x", "https://josh.kosmosplus.com/", true, "a Files-list download over Kosmos+ is saved")
    dl("https://JOSH.kosmosplus.com:443/x", "https://josh.kosmosplus.com/", true, "case and the default port are the same origin")
    dl("http://127.0.0.1:16180/api/attachment/1", "http://127.0.0.1:16180/", true, "this computer's own board is saved too")
    dl("https://amy.kosmosplus.com/x", "https://josh.kosmosplus.com/", false, "ANOTHER COMPUTER'S FILE IS NOT SAVED by this page")
    dl("https://evil.example/x.dmg", "https://josh.kosmosplus.com/", false, "A FOREIGN FILE IS NOT SAVED: a download attribute cannot pull it onto the disk")
    dl("http://josh.kosmosplus.com/x", "https://josh.kosmosplus.com/", false, "http is not the https origin")
    dl("http://127.0.0.1:3000/x", "http://127.0.0.1:16180/", false, "another local port is another origin")
    dl("https://user@josh.kosmosplus.com/x", "https://josh.kosmosplus.com/", false, "a user part is refused")
    dl("blob:https://josh.kosmosplus.com/1234", "https://josh.kosmosplus.com/", false, "blob: is not saved (nothing in the page makes one to download)")
    dl("https://josh.kosmosplus.com/x", nil, false, "no page yet: nothing is saved")
    func says(_ s: String, _ want: Bool, _ why: String) {
        ran += 1
        let got = pageSaysDownloadRefusal(URL(string: s))
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (want ? "page says" : "app says").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    says("https://josh.kosmosplus.com/api/agent/amy/files/download?name=a.pdf", true, "an agent's Files-list download: the page says its refusal")
    says("http://127.0.0.1:16180/api/project/p1/file-download?name=a.pdf", true, "a project's Files-list download, on this computer's board too")
    says("https://josh.kosmosplus.com/api/attachment/0123", false, "AN ATTACHMENT'S REFUSAL IS SAID BY THE APP (the page does not look)")
    says("https://josh.kosmosplus.com/api/agent/amy/files/download/extra", false, "only the exact route")
    says("https://josh.kosmosplus.com/api/agent/amy/files/download-folder?dir=", false, "kosmos#7952: DOWNLOAD FOLDER'S REFUSAL IS SAID BY THE APP (its look cannot see a busy answer after the Allow question)")
    says("https://josh.kosmosplus.com/api/agent/amy/files/download?name=a.txt", true, "kosmos#7952: CONTROL: a single file's refusal is still said by the page")
    do {
        ran += 2
        let folder = isFolderDownload(URL(string: "https://josh.kosmosplus.com/api/agent/amy/files/download-folder?dir=a"))
        let file = isFolderDownload(URL(string: "https://josh.kosmosplus.com/api/agent/amy/files/download?name=a"))
        if !folder { bad += 1 }
        if file { bad += 1 }
        print((folder ? "PASS  " : "FAIL  ") + "folder".padding(toLength: 11, withPad: " ", startingAt: 0) + "kosmos#7952: Download folder is the route a busy answer is said for")
        print((!file ? "PASS  " : "FAIL  ") + "file".padding(toLength: 11, withPad: " ", startingAt: 0) + "kosmos#7952: CONTROL: a single file's download is not")
    }
    // kosmos#7952: which downloads this app marks same-origin (the Kosmos+ tunnel then presents the board's token).
    func asked(_ main: Bool, _ proto: String, _ host: String, _ port: Int, _ page: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = downloadAskedByPage(frameIsMain: main, frameProtocol: proto, frameHost: host, framePort: port,
                                      page: page.flatMap { URL(string: $0) })
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "marked" : "unmarked").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    asked(true, "https", "josh.kosmosplus.com", 0, "https://josh.kosmosplus.com/", true, "the board page's own click over Kosmos+ is marked")
    asked(true, "http", "127.0.0.1", 16180, "http://127.0.0.1:16180/", true, "the origin match alone holds on a loopback page too (this computer's own board is kept out before it)")
    asked(false, "https", "josh.kosmosplus.com", 0, "https://josh.kosmosplus.com/", false, "A FRAME INSIDE THE PAGE IS NOT THE PAGE, even at its origin")
    asked(true, "https", "evil.example", 0, "https://josh.kosmosplus.com/", false, "A MAIN FRAME AT ANOTHER ORIGIN IS NOT THE BOARD PAGE")
    asked(true, "", "", 0, "https://josh.kosmosplus.com/", false, "AN OPAQUE ORIGIN (a sandboxed preview) IS NOT THE PAGE")
    asked(true, "https", "josh.kosmosplus.com", 8443, "https://josh.kosmosplus.com/", false, "another port is another origin")
    asked(true, "https", "josh.kosmosplus.com", 0, nil, false, "no page yet: nothing is marked")
    do {
        ran += 1
        var req = URLRequest(url: URL(string: "https://josh.kosmosplus.com/api/agent/a/files/download-folder?dir=")!)
        req.setValue("https://josh.kosmosplus.com/", forHTTPHeaderField: "Referer")
        let out = sameOriginDownloadRequest(req)
        let ok = out.value(forHTTPHeaderField: "Sec-Fetch-Site") == "same-origin" && out.url == req.url
            && out.value(forHTTPHeaderField: "Referer") == "https://josh.kosmosplus.com/"
        if !ok { bad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "marked".padding(toLength: 11, withPad: " ", startingAt: 0) + "kosmos#7952: the marked request is the page's own, with the one header added")
    }
    func board(_ s: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = isBoardPage(s.flatMap { URL(string: $0) }, board: (host: "127.0.0.1", port: 16180))
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "board" : "not").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    board("https://josh.kosmosplus.com/#kst=abc", true, "a Kosmos+ computer is a board page")
    board("https://login.kosmosplus.com/", false, "KOSMOS+ SIGN-IN IS NOT A BOARD")
    board("https://community.kosmosplus.com/", false, "THE PUBLIC COMMUNITY FEED IS NOT A BOARD")
    board("https://coordinator.kosmosplus.com/", false, "THE COORDINATOR (a live alias of sign-in) IS NOT A BOARD")
    board("https://status.kosmosplus.com/", false, "no reserved name is a board (the coordinator's own list)")
    board("http://127.0.0.1:16180/", true, "this computer's own board is a board page")
    board("https://stripe.com/pay", false, "A FOREIGN SITE IN THE WINDOW CANNOT SAVE ITS OWN FILES")
    board("http://example.com/", false, "nor can a foreign http site")
    board("https://127.0.0.1/", false, "loopback on another port is not the board")
    board("http://127.0.0.1:3000/", false, "ANOTHER LOCAL SERVER IN THE WINDOW CANNOT SAVE ITS OWN FILES")
    board("http://localhost:16180/", false, "the board is the host it was loaded as")
    ran += 1
    let connectBoard = isBoardPage(URL(string: "http://127.0.0.1:16180/"), board: nil)
    if connectBoard { bad += 1 }
    print((connectBoard ? "FAIL  board      " : "PASS  not        ") + "a connect computer has no board of its own to save from")
    board(nil, false, "no page yet")
    func own(_ s: String?, _ mine: (host: String, port: Int)?, _ want: Bool, _ why: String) {
        ran += 1
        let got = isOwnBoardPage(s.flatMap { URL(string: $0) }, board: mine)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "own board" : "not own").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    let here = (host: "127.0.0.1", port: 16180)
    own("http://127.0.0.1:16180/?tab=agents", here, true, "this computer's own board: its Settings are this computer's")
    own("https://josh.kosmosplus.com/#kst=abc", here, false, "ANOTHER COMPUTER IN THE WINDOW (#6406): ITS SETTINGS ARE NOT THIS COMPUTER'S")
    own("http://127.0.0.1:3000/", here, false, "another local server is not this board")
    own("http://localhost:16180/", here, false, "the board is the host it was loaded as")
    own("http://127.0.0.1:16180/", nil, false, "a connect computer has no board of its own")
    own(nil, here, false, "no page committed yet")
    own("http://u@127.0.0.1:16180/", here, false, "a user part on the board's address is not the board")
    own("ftp://127.0.0.1:16180/", here, false, "only http or https")
    own("https://127.0.0.1/", (host: "127.0.0.1", port: 443), true, "https with no port is port 443")
    own("http://localhost:16180/", (host: "LocalHost", port: 16180), true, "the loaded host in any case")
    func settings(_ s: String, _ ownPlus: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = isOwnSettingsPage(URL(string: s), board: here, ownPlusHost: ownPlus)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "ours" : "not ours").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    settings("https://home.kosmosplus.com/?tab=agents", "home.kosmosplus.com", true, "this computer's own Kosmos+ address: where the way back lands")
    settings("https://HOME.kosmosplus.com/", "home.kosmosplus.com", true, "its host in any case")
    settings("https://josh.kosmosplus.com/", "home.kosmosplus.com", false, "ANOTHER COMPUTER'S ADDRESS IS NOT THIS COMPUTER'S SETTINGS")
    settings("https://home.kosmosplus.com/", nil, false, "no address of its own (never set up, or forgotten): a Kosmos+ page is not ours")
    settings("http://home.kosmosplus.com/", "home.kosmosplus.com", false, "an http address is not a Kosmos+ page")
    settings("https://home.kosmosplus.com:8443/", "home.kosmosplus.com", false, "nor is one on another port")
    settings("https://u@home.kosmosplus.com/", "home.kosmosplus.com", false, "nor one with a user part")
    settings("https://evil.example/", "evil.example", false, "A FILE NAMING A HOST THAT IS NOT A KOSMOS+ ADDRESS ACCEPTS NOTHING")
    settings("http://127.0.0.1:16180/", nil, true, "CONTROL: the own board, with no address of its own")
    settings("http://127.0.0.1:16180/", "home.kosmosplus.com", true, "CONTROL: the own board, with an address of its own")
    settings("http://127.0.0.1:3000/", "home.kosmosplus.com", false, "ANOTHER LOCAL SERVER IS NOT OURS (the own-board half says no)")
    settings("https://home.kosmosplus.com/", "HOME.kosmosplus.com", true, "the file's host in any case")
    func file(_ raw: String?, _ want: String?, _ why: String) {
        ran += 1
        let got = ownPlusHostFrom(raw)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "address".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    file("home.kosmosplus.com\n", "home.kosmosplus.com", "the board's file as written: a bare host and a newline")
    file("  HOME.kosmosplus.com  ", "home.kosmosplus.com", "trimmed and lowercased")
    file("\n", nil, "an empty file is no address")
    file(nil, nil, "no file is no address")
    func away(_ s: String?, _ ownPlus: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = showsAnotherComputer(s.flatMap { URL(string: $0) }, board: here, ownPlusHost: ownPlus)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "away" : "home").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    away("https://amy.kosmosplus.com/", "home.kosmosplus.com", true, "ANOTHER COMPUTER: Back to This Computer shows")
    away("https://amy.kosmosplus.com/", nil, true, "another computer, with Kosmos+ never set up here")
    away("https://home.kosmosplus.com/", "home.kosmosplus.com", false, "this computer's own Kosmos+ address is home")
    away("http://127.0.0.1:16180/?tab=agents", "home.kosmosplus.com", false, "this computer's own board is home")
    away("https://login.kosmosplus.com/", "home.kosmosplus.com", false, "Kosmos+ sign-in is not a computer")
    away("https://example.com/", "home.kosmosplus.com", false, "a foreign site is not another computer")
    // kosmos#10448: what another computer's page is told about the computer the person sits at.
    func tell(_ s: String?, _ ownPlus: String?, _ connect: Bool, _ want: String?, _ why: String) {
        ran += 1
        let got = homeComputerScript(page: s.flatMap { URL(string: $0) }, board: here, ownPlusHost: ownPlus, connect: connect)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got == nil ? "untold" : "told").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    let toldRun = "try{sessionStorage.setItem('kosmos-home-computer','home.kosmosplus.com');sessionStorage.removeItem('kosmos-home-stays')}catch(e){}"
    let toldConnect = "try{sessionStorage.setItem('kosmos-home-computer','home.kosmosplus.com');sessionStorage.setItem('kosmos-home-stays','1')}catch(e){}"
    tell("https://amy.kosmosplus.com/", "home.kosmosplus.com", false, toldRun, "ANOTHER COMPUTER'S PAGE IS TOLD the person's own address (run or both: the row comes home)")
    tell("https://amy.kosmosplus.com/", "home.kosmosplus.com", true, toldConnect, "CONNECT: told too, and that its own row does not come home")
    tell("https://amy.kosmosplus.com/", "HOME.kosmosplus.com", false, toldRun, "the file's host in any case is told lowercased")
    tell("https://amy.kosmosplus.com/", nil, true, nil, "no address of its own: nothing to tell")
    tell("https://home.kosmosplus.com/", "home.kosmosplus.com", false, nil, "this computer's own Kosmos+ page is not told")
    tell("http://127.0.0.1:16180/", "home.kosmosplus.com", false, nil, "this computer's own board is not told (it starts the window's home itself)")
    tell("https://login.kosmosplus.com/", "home.kosmosplus.com", true, nil, "KOSMOS+ SIGN-IN IS NOT TOLD this computer's address")
    tell("https://example.com/", "home.kosmosplus.com", true, nil, "A FOREIGN SITE IS NOT TOLD this computer's address")
    tell("https://amy.kosmosplus.com/", "home.kosmosplus.com');alert(1);('", true, nil, "AN ADDRESS THAT COULD END THE QUOTES is never put in a script")
    tell("https://amy.kosmosplus.com/", "home.example.com", true, nil, "an address that is not a Kosmos+ computer's is not told")
    tell("https://amy.kosmosplus.com/", "login.kosmosplus.com", true, nil, "A KOSMOS+ SERVICE NAME is no computer's address and is not told")
    away(nil, "home.kosmosplus.com", false, "no page yet")
    // kosmos#8118: the computer kept for the next launch: only another computer's HOST, never a path or a ticket.
    func keep(_ s: String?, _ ownPlus: String?, _ want: String?, _ why: String) {
        ran += 1
        let got = computerToRemember(s.flatMap { URL(string: $0) }, board: here, ownPlusHost: ownPlus)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "reopen".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    keep("https://amy.kosmosplus.com/", "home.kosmosplus.com", "amy.kosmosplus.com", "ANOTHER COMPUTER IS KEPT, by its host")
    keep("https://Amy.kosmosplus.com/agents?tab=x#kpt=abcdefghijklmnopqrstuv", "home.kosmosplus.com", "amy.kosmosplus.com", "ONLY THE HOST: no path, no query, no #kpt= ticket, lowercased")
    keep("https://home.kosmosplus.com/", "home.kosmosplus.com", nil, "this computer's own address is home: nothing kept")
    keep("http://127.0.0.1:16180/", "home.kosmosplus.com", nil, "this computer's own board: nothing kept")
    keep("https://login.kosmosplus.com/", "home.kosmosplus.com", nil, "Kosmos+ sign-in is not a computer")
    keep("https://example.com/", "home.kosmosplus.com", nil, "a foreign site is not a computer")
    keep(nil, "home.kosmosplus.com", nil, "no page yet")
    func plain(_ h: String, _ want: Bool, _ why: String) {
        ran += 1
        let got = rememberableHost(h)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "kept host".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    plain("amy.kosmosplus.com", true, "a computer's host is used")
    plain("amy.kosmosplus.com\"); alert(1); (\"", false, "A HAND-EDITED VALUE WITH A QUOTE IS NOT USED")
    plain("Amy.kosmosplus.com", false, "upper case is not what the app writes, so it is not used")
    plain("amy", false, "a bare name is not a host")
    plain("", false, "empty is nothing")
    plain(".kosmosplus.com", false, "a leading dot is not a host")
    plain("amy.kosmosplus.com/agents", false, "a path is not a host")
    func answer(_ said: String, _ want: ReopenAnswer, _ why: String) {
        ran += 1
        let got = reopenAnswerKeeps(said)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "reopened".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    answer("opening", .opening, "a switch under way keeps the host")
    answer("busy", .opening, "a click already switching keeps it too")
    answer("offline", .missed, "OFFLINE IS A MISS: KEPT, SO THE NEXT LAUNCH TRIES AGAIN (COUNTED)")
    answer("updating", .missed, "the other computer mid-update: kept")
    answer("slow", .notChecked, "a slow list: kept")
    answer("unknown", .notChecked, "a list that could not be read: kept")
    answer("not-instant", .missed, "an older Kosmos there: kept (the toast says to update it)")
    answer("signed-out", .forget, "SIGNED OUT OR REMOTE ACCESS OFF: FORGOTTEN AT ONCE (no toast every launch)")
    answer("gone", .forget, "not on the account: forgotten")
    answer("home", .forget, "this computer itself: forgotten")
    answer("bad", .forget, "a bad value: forgotten")
    answer("touched", .forget, "THE PERSON CHOSE TO STAY: FORGOTTEN AT ONCE, so a crash before quit cannot bring it back")
    answer("no-page-support", .retryNextBoardLoad, "a page with no reopen (a sign-in page) asks again at the next board load")
    answer("error", .notChecked, "A SCRIPT ERROR DOES NOT RETRY (a retry could land hours later); quit decides")
    answer("something new", .forget, "AN ANSWER NOBODY KNOWS IS FORGOTTEN")
    func misses(_ n: Int, _ want: Bool, _ why: String) {
        ran += 1
        let got = reopenMissesForget(n)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "misses".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    misses(1, false, "one launch with the computer asleep: kept")
    misses(2, false, "two in a row: kept")
    misses(3, true, "THREE LAUNCHES IN A ROW MISSED: FORGOTTEN, so no toast for ever")
    func after(_ a: ReopenAnswer, _ prior: Int, _ want: Int, _ why: String) {
        ran += 1
        let got = reopenMissesAfter(a, prior)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "miss count".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    after(.missed, 2, 3, "a miss counts")
    after(.opening, 2, 2, "A SWITCH STARTED IS NOT A LANDING: THE COUNT STAYS (it resets when the page loads)")
    after(.notChecked, 2, 2, "THIS COMPUTER COULD NOT CHECK (OFFLINE LAPTOP): NOT COUNTED")
    after(.retryNextBoardLoad, 1, 1, "a sign-in page: not counted")
    after(.forget, 2, 0, "forgotten: the count goes with it")
    func retry(_ secs: TimeInterval?, _ want: Bool, _ why: String) {
        ran += 1
        let now = Date(timeIntervalSince1970: 1_000_000)
        let got = reopenRetryAllowed(now: now, until: secs.map { now.addingTimeInterval($0) })
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "retry".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    retry(60, true, "a sign-in page soon after the ask: ask again")
    retry(-1, false, "PAST THE WINDOW: NEVER HOURS LATER")
    retry(nil, false, "no ask yet: no retry")
    func landed(_ prior: Int, _ due: Bool, _ want: Int, _ why: String) {
        ran += 1
        let got = quitMissesAfter(prior: prior, landingDue: due)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "landing".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    landed(0, true, 1, "A SWITCH THAT NEVER LANDED IS A MISS AT QUIT")
    landed(2, true, 3, "the third such launch reaches the limit")
    landed(2, false, 2, "a switch that landed (or none) is not counted")
    func quit(_ away: String?, _ hasPage: Bool, _ outstanding: Bool, _ kept: String?, _ want: String?, _ why: String) {
        ran += 1
        let got = quitKeeps(awayHost: away, hasPage: hasPage, reopenOutstanding: outstanding, kept: kept)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "quit".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    quit("mini.kosmosplus.com", true, false, nil, "mini.kosmosplus.com", "QUIT ON ANOTHER COMPUTER: THAT ONE IS REOPENED")
    quit(nil, true, false, "mini.kosmosplus.com", nil, "QUIT AT HOME BY CHOICE: THE NEXT LAUNCH OPENS HERE")
    quit(nil, true, true, "mini.kosmosplus.com", "mini.kosmosplus.com", "QUIT WHILE THE REOPEN IS OUTSTANDING (ASLEEP, MID-UPDATE, MID-SWITCH): KEPT")
    quit(nil, false, false, "mini.kosmosplus.com", "mini.kosmosplus.com", "QUIT WITH NO PAGE (A CRASHED PAGE): KEPT, NOT READ AS HOME")
    quit("third.kosmosplus.com", true, true, "mini.kosmosplus.com", "third.kosmosplus.com", "on a third computer: that one, outstanding or not")
    quit(nil, true, false, nil, nil, "home with nothing kept: nothing")
    func step(_ mode: ComputerMode, _ away: String?, _ own: Bool, _ asked: Bool, _ kept: String?, _ want: ReopenStep, _ why: String) {
        ran += 1
        let got = reopenStep(mode: mode, awayHost: away, onOwnBoard: own, asked: asked, kept: kept)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "reopen step".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    let mini = "mini.kosmosplus.com"
    step(.run, nil, true, false, mini, .ask(mini), "LAUNCH: THE OWN BOARD'S FIRST LOAD ASKS FOR THE KEPT COMPUTER")
    step(.both, nil, true, false, mini, .ask(mini), "both mode asks too")
    step(.run, nil, true, true, mini, .nothing, "THE OWN BOARD AGAIN AFTER THE ASK (A RELOAD, AN UPDATE): NOTHING; QUIT DECIDES")
    step(.run, nil, true, true, nil, .nothing, "home again with nothing kept: nothing to do")
    step(.run, nil, true, false, nil, .markAsked, "a launch with nothing kept spends its ask (nothing to reopen)")
    step(.run, nil, true, false, "MINI\"x", .forgetAndMarkAsked, "a hand-edited value is forgotten, never asked")
    step(.run, mini, false, true, nil, .keep(mini), "on another computer: kept")
    step(.run, mini, false, false, nil, .keep(mini), "on another computer before this launch's ask: kept, the ask still waits for the board")
    step(.run, mini, false, true, mini, .keep(mini), "THE REOPENED COMPUTER LOADING SETTLES THE REOPEN (the wiring writes only a change)")
    step(.run, "third.kosmosplus.com", false, true, mini, .keep("third.kosmosplus.com"), "a third computer replaces the kept one")
    step(.run, nil, false, false, mini, .nothing, "A SIGN-IN OR SERVICE PAGE DECIDES NOTHING (the ask waits for the board)")
    step(.connect, nil, true, false, mini, .forget, "connect has no board to come back to: forgotten")
    step(.connect, nil, true, false, nil, .nothing, "connect with nothing kept: nothing")
    step(.unset, nil, true, false, mini, .nothing, "AN UNCHOSEN MODE SHOWS THE FIRST SCREEN: NO ASK, NOTHING FORGOTTEN")
    step(.unreadable, mini, false, false, nil, .nothing, "an unreadable mode decides nothing")
    // kosmos#6585: a click on another computer's page that leads to this computer's own address goes home instead.
    func goHome(_ s: String?, _ onAway: Bool, _ ownPlus: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = switchGoesHome(s.flatMap { URL(string: $0) }, onAnotherComputer: onAway, ownPlusHost: ownPlus)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "go home" : "load").padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    goHome("https://home.kosmosplus.com/", true, "home.kosmosplus.com", true, "THE SWITCHER'S ROW FOR THIS COMPUTER, ON ANOTHER ONE: home, no sign-in")
    goHome("https://HOME.kosmosplus.com/?tab=agents", true, "home.kosmosplus.com", true, "its host in any case, with a path")
    goHome("https://amy.kosmosplus.com/", true, "home.kosmosplus.com", false, "ANOTHER COMPUTER'S ROW LOADS IT (its ticket or sign-in)")
    goHome("https://home.kosmosplus.com/", false, "home.kosmosplus.com", false, "already on this computer: nothing to go back from")
    goHome("https://home.kosmosplus.com/", true, nil, false, "no address of its own: nothing is home")
    goHome("http://home.kosmosplus.com/", true, "home.kosmosplus.com", false, "an http address is not a Kosmos+ address")
    goHome("https://home.kosmosplus.com:8443/", true, "home.kosmosplus.com", false, "nor one on another port")
    goHome("https://u@home.kosmosplus.com/", true, "home.kosmosplus.com", false, "nor one with a user part")
    goHome("https://evil.example/", true, "evil.example", false, "A FILE NAMING A FOREIGN HOST SENDS NOTHING HOME")
    goHome(nil, true, "home.kosmosplus.com", false, "no address at all")
    // #6411: how a failed or hung board start says to try again, by what began it (one row per origin, each
    // reading both boardStartRetry, the watchdog's advice, and boardStartFailureRemedy, the failure alert's).
    func retry(_ origin: BoardStartOrigin, _ ok: Bool, _ why: String) {
        ran += 1
        if !ok { bad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + origin.rawValue.padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    // Each row's checks are named Bools, combined at the end, to keep every expression small for the compiler.
    let launchRetry = boardStartRetry(.launch), launchFix = boardStartFailureRemedy(.launch)
    let launchWatchdogCmdR = launchRetry.contains("press Cmd-R (View > Reload)")
    let launchSaysInstall = launchFix.hasPrefix("Installing it again usually fixes this")
    let launchNoCmdR = !launchFix.contains("Cmd-R")
    retry(.launch, launchWatchdogCmdR && launchSaysInstall && launchNoCmdR,
          "a launch: the watchdog says Cmd-R, the failure says install again")
    let reloadRetry = boardStartRetry(.reload), reloadFix = boardStartFailureRemedy(.reload)
    let reloadWatchdogCmdR = reloadRetry.contains("press Cmd-R (View > Reload)")
    let reloadTriesFirst = reloadFix.hasPrefix("This can be temporary: click OK, then press Cmd-R (View > Reload) to try again.")
    let reloadThenInstall = reloadFix.contains("If it keeps failing, installing it again usually fixes this")
    retry(.reload, reloadWatchdogCmdR && reloadTriesFirst && reloadThenInstall,
          "after a Reload: try Cmd-R again first, then install again")
    let homeRetry = boardStartRetry(.backHome), homeFix = boardStartFailureRemedy(.backHome)
    let homeWatchdogItem = homeRetry.contains("choose View > Back to This Computer (Cmd-Shift-H)")
    let homeWatchdogNoCmdR = !homeRetry.contains("Cmd-R")
    let homeFixItem = homeFix.contains("Back to This Computer")
    let homeFixInstall = homeFix.contains("install")
    let homeFixNoCmdR = !homeFix.contains("Cmd-R")
    let homeFixAsReload = homeFix.replacingOccurrences(of: homeRetry, with: reloadRetry) == reloadFix
    let homeWatchdogOK = homeWatchdogItem && homeWatchdogNoCmdR
    let homeFixOK = homeFixItem && homeFixInstall && homeFixNoCmdR && homeFixAsReload
    retry(.backHome, homeWatchdogOK && homeFixOK,
          "BACK TO THIS COMPUTER: choose it again, never Cmd-R (it reloads the other computer); else the same as Reload")
    // #6411: the advice follows the item: a back-home start whose item has gone (the page process ended)
    // advises Reload.
    func advise(_ origin: BoardStartOrigin, _ shown: Bool, _ want: BoardStartOrigin, _ why: String) {
        ran += 1
        let got = boardStartAdviceOrigin(origin, itemShown: shown)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + got.rawValue.padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    advise(.backHome, true, .backHome, "a back-home start, item shown: choose it again")
    advise(.backHome, false, .reload, "A BACK-HOME START WHOSE ITEM HAS GONE: Cmd-R (brings the item back), not a hidden item")
    advise(.launch, true, .launch, "a launch, item shown: unchanged")
    advise(.launch, false, .launch, "a launch, item hidden: unchanged")
    advise(.reload, true, .reload, "a Reload, item shown: unchanged")
    advise(.reload, false, .reload, "a Reload, item hidden: unchanged")
    func dest(_ suggested: String, _ taken: Set<String>, _ want: String, _ why: String) {
        ran += 1
        let dir = URL(fileURLWithPath: "/D", isDirectory: true)
        let got = downloadDestination(dir: dir, suggested: suggested) { taken.contains($0.lastPathComponent) }
        let ok = got.deletingLastPathComponent().path == "/D" && got.lastPathComponent == want
        if !ok { bad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + got.lastPathComponent.padding(toLength: 22, withPad: " ", startingAt: 0) + why)
    }
    dest("report.pdf", [], "report.pdf", "the suggested name, in Downloads")
    dest("report.pdf", ["report.pdf"], "report (2).pdf", "a taken name is never replaced")
    // #5167 (11-06): a failed download's alert says the system's reason; the log line carries only codes.
    do {
        func fail(_ under: NSError?) -> NSError {
            var info: [String: Any] = [NSLocalizedDescriptionKey: "Cannot create file", NSURLErrorFailingURLStringErrorKey: "http://127.0.0.1:1/x?token=SECRET"]
            if let under { info[NSUnderlyingErrorKey] = under }
            return NSError(domain: NSURLErrorDomain, code: NSURLErrorCannotCreateFile, userInfo: info)
        }
        func fr(_ ok: Bool, _ got: String, _ why: String) { ran += 1; if !ok { bad += 1 }; print((ok ? "PASS  " : "FAIL  ") + why + " (" + got + ")") }
        let eacces = fail(NSError(domain: NSPOSIXErrorDomain, code: 13))
        fr(downloadFailureWords(eacces) == "Cannot create file: Permission denied", downloadFailureWords(eacces), "#5167: Cannot create file says the system's reason")
        fr(downloadFailureWords(fail(NSError(domain: NSPOSIXErrorDomain, code: 17))) == "Cannot create file: File exists", downloadFailureWords(fail(NSError(domain: NSPOSIXErrorDomain, code: 17))), "#5167: and a name already taken says so")
        fr(downloadFailureWords(fail(nil)) == "Cannot create file", downloadFailureWords(fail(nil)), "#5167: CONTROL: with no reason under it, WebKit's words alone")
        let nested = fail(NSError(domain: NSCocoaErrorDomain, code: 513, userInfo: [NSUnderlyingErrorKey: NSError(domain: NSPOSIXErrorDomain, code: 13)]))
        fr(downloadFailureWords(nested) == "Cannot create file: Permission denied", downloadFailureWords(nested), "#5167: a reason one level further down is found")
        fr(downloadFailureCodes(nested) == "NSURLErrorDomain -3000, NSCocoaErrorDomain 513, NSPOSIXErrorDomain 13", downloadFailureCodes(nested), "#5167: and the log line names every level down to it")
        fr(downloadFailureWords(fail(NSError(domain: "SomeOtherDomain", code: 4))) == "Cannot create file", downloadFailureWords(fail(NSError(domain: "SomeOtherDomain", code: 4))), "#5167: a reason that is not the system's is not shown")
        fr(downloadFailureCodes(eacces) == "NSURLErrorDomain -3000, NSPOSIXErrorDomain 13", downloadFailureCodes(eacces), "#5167: the log line carries codes only")
        // #5167 (11-18): a refusal by macOS (EPERM, the operator's "Operation not permitted", or EACCES) offers a Save panel.
        let eperm = fail(NSError(domain: NSPOSIXErrorDomain, code: 1))
        fr(downloadRefusedByMacOS(eperm), downloadFailureWords(eperm), "#5167: Operation not permitted is a refusal by macOS")
        fr(downloadRefusedByMacOS(eacces), downloadFailureWords(eacces), "#5167: and so is Permission denied")
        fr(downloadRefusedByMacOS(nested), downloadFailureCodes(nested), "#5167: found a level further down too")
        fr(!downloadRefusedByMacOS(fail(NSError(domain: NSPOSIXErrorDomain, code: 28))), downloadFailureWords(fail(NSError(domain: NSPOSIXErrorDomain, code: 28))), "#5167: CONTROL: a full disk is not (another place would not help)")
        fr(!downloadRefusedByMacOS(fail(NSError(domain: NSPOSIXErrorDomain, code: 17))), "File exists", "#5167: CONTROL: nor a taken name")
        fr(!downloadRefusedByMacOS(fail(nil)) && !downloadRefusedByMacOS(fail(NSError(domain: "SomeOtherDomain", code: 1))), "no POSIX reason", "#5167: CONTROL: nor a failure with no system reason, or a 1 that is not the system's")
        // kosmos#11750: a download that wrote nothing and left no file is stalled; one that wrote or left anything is not.
        let refusing: [Int32] = [EPERM, EACCES, EROFS, ENOSPC, EDQUOT]
        fr(refusing.allSatisfy { downloadLooksStalled(bytes: 0, fileThere: false, folderRefusal: $0) } && folderRefusalErrnos == Set(refusing),
           "0 bytes, no file, each refusal", "#11750: a download with nothing written and no file is stalled in a folder refused for each of the five reasons (EACCES is the one measured)")
        fr(!downloadLooksStalled(bytes: 1, fileThere: false, folderRefusal: EPERM), "1 byte", "#11750: CONTROL: one that has written a byte is not")
        fr(!downloadLooksStalled(bytes: 0, fileThere: true, folderRefusal: EPERM), "a file there", "#11750: CONTROL: nor one that has made its file")
        fr(!downloadLooksStalled(bytes: 0, fileThere: false, folderRefusal: nil), "writable folder", "#11750: CONTROL: nor one whose folder can be written (a slow first byte)")
        fr(downloadRefusedCode(stalledDownloadError(folderErrno: EPERM)) == EPERM, "EPERM", "#11750: a stall in a folder macOS privacy refuses reads as EPERM, so the restart offer (#9093) can follow")
        let stalledRefused = stalledDownloadError(folderErrno: EACCES)
        fr(downloadFailureWords(stalledRefused) == "Cannot create file: Permission denied" && downloadRefusedByMacOS(stalledRefused),
           downloadFailureWords(stalledRefused), "#11750: a stall in a folder macOS refuses reads as that refusal, so another place is offered")
        fr(!downloadLooksStalled(bytes: 0, fileThere: false, folderRefusal: EMFILE), "EMFILE", "#11750: CONTROL: nor one whose folder check failed for a reason that says nothing about the folder")
        // #9093: a window whose app was replaced on disk is told to restart.
        let a = ExecutableID(dev: 1, ino: 10), b = ExecutableID(dev: 1, ino: 11)
        fr(!replacedSinceLaunch(launched: a, now: a), "same file", "#9093: CONTROL: the same file is not a replacement")
        fr(replacedSinceLaunch(launched: a, now: b), "another inode", "#9093: another file at the path is a replacement")
        fr(replacedSinceLaunch(launched: a, now: nil), "no file", "#9093: and so is no file at the path")
        fr(!replacedSinceLaunch(launched: nil, now: b), "unknown at launch", "#9093: CONTROL: unknown at launch is never claimed")
        let tmp = NSTemporaryDirectory() + "kosmos-9093-\(getpid())"
        FileManager.default.createFile(atPath: tmp, contents: Data("one".utf8))
        let before = executableID(tmp)
        FileManager.default.createFile(atPath: tmp + ".other", contents: Data("other".utf8))
        let unchanged = executableID(tmp)
        // Review 6: a rename OVER the existing file (as make_app's move-in does), checked, and the new file must exist.
        FileManager.default.createFile(atPath: tmp + ".new", contents: Data("two".utf8))
        let renamed = rename(tmp + ".new", tmp)
        let after = executableID(tmp)
        try? FileManager.default.removeItem(atPath: tmp); try? FileManager.default.removeItem(atPath: tmp + ".other")
        fr(before != nil && before == unchanged, "\(String(describing: before))", "#9093: CONTROL: a file read twice, another file beside it, is the same file")
        fr(renamed == 0 && after != nil && after != before && replacedSinceLaunch(launched: before, now: after), "\(String(describing: after))", "#9093: a file replaced by a rename over it, as an update does, reads as replaced")
        let plain = downloadUpdatedWords(connect: false, losing: false, elsewhere: false)
        fr(!plain.contains("System Settings") && plain.contains("Restarting Kosmos") && plain.contains("Your agents keep running")
           && !downloadUpdatedTitle.contains("\u{2014}") && !plain.contains("\u{2014}"), plain, "#9093: the restart question names the remedy, not Settings")
        let viaConnect = downloadUpdatedWords(connect: true, losing: false, elsewhere: false)
        fr(!viaConnect.contains("agents keep running"), viaConnect, "#9093 review 1: a connect computer is not told its agents keep running")
        let losing = downloadUpdatedWords(connect: false, losing: true, elsewhere: true)
        fr(losing.contains("will be lost") && losing.contains("another place") && !plain.contains("will be lost") && !plain.contains("another place"),
           losing, "#9093 reviews 2 and 4: unsent words and another place are said only when they hold (CONTROL: the plain words say neither)")
        fr(downloadRefusedWords(eperm).contains("(Cannot create file: Operation not permitted)") && downloadRefusedWords(eperm).contains("Privacy & Security, Files & Folders")
           && !downloadRefusedWords(eperm).contains("SECRET"), downloadRefusedWords(eperm), "#5167: the question names the reason and where to allow it, and no address")
        fr(downloadRefusedWords(eacces).contains("(Cannot create file: Permission denied)") && !downloadRefusedWords(eacces).contains("System Settings"),
           downloadRefusedWords(eacces), "#5167 review 7: CONTROL: Permission denied (the folder's own permissions) does not send the person to System Settings")
        fr(!downloadFailureCodes(eacces).contains("SECRET") && !downloadFailureWords(eacces).contains("SECRET") && !downloadFailureWords(eacces).contains("127.0.0.1"), downloadFailureCodes(eacces), "#5167: and neither carries the download's address or its token")
        // kosmos#8121 re-land: accountVerdict, the list an Always Allow is checked against.
        let mine: [String: Any] = ["ok": true, "domain": "kosmosplus.com", "computers": [["address": "nadia.kosmosplus.com", "this": true], ["address": "Omar.kosmosplus.com"]]]
        func av(_ raw: Any?, _ h: String, _ want: AccountVerdict, _ why: String) { let v = accountVerdict(raw, host: h); fr(v == want, "\(v)", "#8121: " + why) }
        av(mine, "nadia.kosmosplus.com", .onAccount, "a computer on this account's list is on it")
        av(mine, "OMAR.kosmosplus.com", .onAccount, "matched without regard to case")
        av(mine, "pia.kosmosplus.com", .notOnAccount, "A NAME NOT ON THIS ACCOUNT'S LIST (moved to another account) IS NOT ON IT")
        av(["ok": true, "domain": "other.example", "computers": [["address": "nadia.kosmosplus.com"]]], "nadia.kosmosplus.com", .notOnAccount, "a host under another domain is not on it")
        av(["ok": false, "because": "x"], "nadia.kosmosplus.com", .unknown, "no list (ok false) is unknown, never a pass")
        av(["ok": false, "signedIn": false], "nadia.kosmosplus.com", .unknown, "signed out is unknown")
        av(nil, "nadia.kosmosplus.com", .unknown, "no answer at all is unknown")
        av(["ok": true, "computers": [["address": "nadia.kosmosplus.com"]]], "nadia.kosmosplus.com", .unknown, "a list with no domain is unknown")
        av(["ok": true, "domain": "kosmosplus.com", "computers": "nadia.kosmosplus.com"], "nadia.kosmosplus.com", .unknown, "a list that is not a list is unknown")
        av(["ok": "true", "domain": "kosmosplus.com", "computers": [["address": "nadia.kosmosplus.com"]]], "nadia.kosmosplus.com", .unknown, "ok as a string is not ok")
        func da(_ r: NSApplication.ModalResponse, _ offered: Bool, _ want: (Bool, Bool), _ why: String) { let a = downloadAnswer(r, offered: offered); fr(a.allow == want.0 && a.keep == want.1, "\(a)", "#8121: " + why) }
        da(.alertFirstButtonReturn, true, (true, false), "Allow allows, and keeps nothing")
        da(.alertSecondButtonReturn, true, (false, false), "Don't Allow refuses")
        da(.alertThirdButtonReturn, true, (true, true), "ALWAYS ALLOW (the third button) allows and keeps")
        da(.alertThirdButtonReturn, false, (false, false), "a third answer with no Always Allow offered keeps nothing")
    }
    dest("report.pdf", ["report.pdf", "report (2).pdf"], "report (3).pdf", "and counts on")
    dest("notes", ["notes"], "notes (2)", "no extension")
    dest("../../.zshrc", [], "-..-.zshrc", "A PATH CANNOT LEAVE Downloads (separators become -)")
    dest(".zshrc", [], "zshrc", "a leading dot does not make a hidden file")
    dest(". .zshrc", [], "zshrc", "NOR DOES A DOT, A SPACE AND A DOT")
    dest(". .", [], "Download", "NOR CAN A NAME BECOME . (the Downloads folder itself)")
    dest("a:b", [], "a-b", "a colon is a separator to Finder")
    dest("a\nb.txt", [], "a b.txt", "control characters become spaces")
    dest("a\u{85}b.txt", [], "a b.txt", "so do C1 controls (invisible in Finder)")
    dest("invoice\u{202E}fdp.app", [], "invoicefdp.app", "A DIRECTION CONTROL CANNOT DISGUISE AN APP AS A PDF")
    dest("\u{200B}\u{FEFF}", [], "Download", "a name of invisible characters only gets one")
    dest("", [], "Download", "an empty name gets one")
    dest("..", [], "Download", "and so does ..")
    dest(String(repeating: "x", count: 300) + ".pdf", [], String(repeating: "x", count: 196) + ".pdf", "a long name is cut to 200 bytes, keeping its extension")
    dest("a." + String(repeating: "y", count: 210), [], "a." + String(repeating: "y", count: 198), "A LONG EXTENSION DOES NOT CRASH: it is not kept as one, and the name is cut")
    dest(String(repeating: "\u{6587}", count: 160) + ".txt", [], String(repeating: "\u{6587}", count: 65) + ".txt", "a long multi-byte name is cut by bytes, never mid-character")
    // The file itself: a write the reader reads back, a missing file, and one that cannot be read.
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-mode-selftest-\(getpid())")
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    // Removed before each exit below: exit() does not unwind, so a defer here would never run.
    func disk(_ got: Bool, _ why: String) {
        ran += 1
        if !got { bad += 1 }
        print((got ? "PASS  " : "FAIL  ") + "disk".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    disk(readComputerMode(kosmosHome: dir.path) == .unset, "no file reads unset")
    disk(writeComputerMode(.connect, kosmosHome: dir.path) && readComputerMode(kosmosHome: dir.path) == .connect, "connect written reads back connect")
    disk(writeComputerMode(.run, kosmosHome: dir.path) && readComputerMode(kosmosHome: dir.path) == .run, "run written reads back run")
    disk(writeComputerMode(.both, kosmosHome: dir.path) && readComputerMode(kosmosHome: dir.path) == .both, "both written reads back both")
    disk(!writeComputerMode(.unreadable, kosmosHome: dir.path) && !writeComputerMode(.unset, kosmosHome: dir.path), "only the three choices can be written")
    try? FileManager.default.removeItem(atPath: computerModePath(kosmosHome: dir.path))
    try? FileManager.default.createDirectory(atPath: computerModePath(kosmosHome: dir.path), withIntermediateDirectories: false)
    disk(readComputerMode(kosmosHome: dir.path) == .unreadable, "a mode that cannot be read (a folder in its place) reads unreadable, not unset")
    // #5896: the install config is read from this account's own Library first, then the bundle's copy.
    func cfg(_ got: [String], _ want: [String], _ why: String) {
        ran += 1
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "config".padding(toLength: 11, withPad: " ", startingAt: 0) + why)
    }
    let acct = "/Users/a/Library/Application Support/com.chaoskosmos.kosmos/kosmos-install.json"
    cfg(installConfigCandidates(env: [:], home: "/Users/a", resourcePath: "/Applications/Kosmos.app/Contents/Resources"),
        [acct, "/Applications/Kosmos.app/Contents/Resources/kosmos-install.json"], "this account's own file first, then the bundle's copy")
    cfg(installConfigCandidates(env: [:], home: "/Users/a", resourcePath: nil), [acct], "no bundle resources: only this account's file")
    cfg(installConfigCandidates(env: ["KOSMOS_APP_CONFIG": "/tmp/x.json"], home: "/Users/a", resourcePath: "/R"), ["/tmp/x.json"],
        "KOSMOS_APP_CONFIG names one file outright")
    cfg(installConfigCandidates(env: [:], home: "/Users/b", resourcePath: "/R").first.map { [$0] } ?? [],
        ["/Users/b/Library/Application Support/com.chaoskosmos.kosmos/kosmos-install.json"], "another account reads ITS OWN Library, never the installer's")
    cfg(installConfigCandidates(env: ["AGENT_WORKFORCE_HOME": "/sb"], home: "/Users/a", resourcePath: nil),
        ["/sb/Library/Application Support/com.chaoskosmos.kosmos/kosmos-install.json"], "AGENT_WORKFORCE_HOME moves the account file, as it moves the installer's write")
    cfg(installConfigCandidates(env: ["KOSMOS_APP_TEST_HOME": "/t", "AGENT_WORKFORCE_HOME": "/sb"], home: "/Users/a", resourcePath: nil),
        ["/t/Library/Application Support/com.chaoskosmos.kosmos/kosmos-install.json"], "KOSMOS_APP_TEST_HOME outranks AGENT_WORKFORCE_HOME")
    cfg(installConfigCandidates(env: ["KOSMOS_APP_TEST_HOME": "", "AGENT_WORKFORCE_HOME": ""], home: "/Users/a", resourcePath: nil),
        [acct], "empty overrides are unset, never the machine-wide /Library")
    let cdir = FileManager.default.temporaryDirectory.appendingPathComponent("kosmos-cfg-selftest-\(getpid())")
    try? FileManager.default.createDirectory(at: cdir, withIntermediateDirectories: true)
    let own = cdir.appendingPathComponent("own.json").path, bundled = cdir.appendingPathComponent("bundled.json").path
    FileManager.default.createFile(atPath: bundled, contents: Data(#"{"kosmosHome":"/b","ownerUid":502,"port":16200}"#.utf8))
    FileManager.default.createFile(atPath: own, contents: Data(#"{"kosmosHome":"/a","ownerUid":501,"port":16180}"#.utf8))
    disk(KosmosInstallConfig.load(from: [own, bundled], uid: 501, isInstalled: { _ in true })?.kosmosHome == "/a", "the account's own config wins over a bundle copy written for another account")
    let bundledOurs = cdir.appendingPathComponent("bundled-ours.json").path
    FileManager.default.createFile(atPath: bundledOurs, contents: Data(#"{"kosmosHome":"/c","ownerUid":501,"port":16180}"#.utf8))
    disk(KosmosInstallConfig.load(from: [own, bundledOurs], uid: 501, isInstalled: { _ in true })?.kosmosHome == "/c",
         "a bundle copy that is THIS account's own wins over an account file naming another of its installs")
    disk(KosmosInstallConfig.load(from: [own, cdir.appendingPathComponent("absent.json").path], uid: 502, isInstalled: { _ in false })?.kosmosHome == "/a",
         "no bundle copy: the account file is read even when it names another uid and its install is gone")
    disk(KosmosInstallConfig.load(from: [own, bundled], uid: 501, isInstalled: { $0 == "/b" })?.kosmosHome == "/b",
         "an account file whose install is gone (no runnable bin/kosmos) yields to another account's bundle copy (the #664 path)")
    disk(KosmosInstallConfig.load(from: [own, bundled], uid: 501, isInstalled: { _ in false })?.kosmosHome == "/b",
         "no usable install can be seen: the bundle's copy, not this account's file")
    // The default test, on real folders: a half-removed install (folder there, no bin/kosmos) is not usable.
    let half = cdir.appendingPathComponent("half").path, whole = cdir.appendingPathComponent("whole").path
    try? FileManager.default.createDirectory(atPath: half, withIntermediateDirectories: true)
    try? FileManager.default.createDirectory(atPath: whole + "/bin", withIntermediateDirectories: true)
    FileManager.default.createFile(atPath: whole + "/bin/kosmos", contents: Data("#!/bin/sh\n".utf8), attributes: [.posixPermissions: 0o755])
    let ownHalf = cdir.appendingPathComponent("own-half.json").path, foreignWhole = cdir.appendingPathComponent("foreign-whole.json").path
    FileManager.default.createFile(atPath: ownHalf, contents: Data(#"{"kosmosHome":"\#(half)","ownerUid":501,"port":16180}"#.utf8))
    FileManager.default.createFile(atPath: foreignWhole, contents: Data(#"{"kosmosHome":"\#(whole)","ownerUid":502,"port":16200}"#.utf8))
    disk(KosmosInstallConfig.load(from: [ownHalf, foreignWhole], uid: 501)?.kosmosHome == whole,
         "a half-removed install (folder there, no runnable bin/kosmos) yields to another account's usable one")
    FileManager.default.createFile(atPath: own, contents: Data("not json".utf8))
    disk(KosmosInstallConfig.load(from: [own, bundled], uid: 501, isInstalled: { _ in true })?.kosmosHome == "/b", "a damaged account file falls back to the bundle's copy")
    try? FileManager.default.removeItem(at: cdir)
    try? FileManager.default.removeItem(at: dir)
    // kosmos#6589: the key hash a computer vouches for (a real P-256 key, made with openssl: its SPKI's SHA-256), and
    // the decision table. A wrong prefix, or a point of another shape, must never produce a hash a statement names.
    func pin(_ got: String?, _ want: String?, _ why: String) {
        ran += 1
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "tls-pin     " + why)
    }
    func hexData(_ h: String) -> Data { var d = Data(); var i = h.startIndex
        while i < h.endIndex { let j = h.index(i, offsetBy: 2); d.append(UInt8(h[i..<j], radix: 16)!); i = j }; return d }
    let point = hexData("048152925fa8a4c2297b4b05beb4bde5ed7bd1baffbe0d0ba345c2fb4facfc147d20f7c6fc83690691bfdcc9bded2c7590adee4d4aac6ce66076585f210788260d")
    pin(p256SpkiSha256Hex(point: point), "012d1d2df841a050cda88d5afb40122df2ce90caed3a105cf5c9a08529e345a2", "a P-256 point hashes to its SPKI's SHA-256 (openssl's answer)")
    pin(p256SpkiSha256Hex(point: point.dropLast()), nil, "a point one byte short is no key")
    pin(p256SpkiSha256Hex(point: Data([0x02]) + point.dropFirst()), nil, "a point not in X9.63 uncompressed form is no key")
    let K = "012d1d2df841a050cda88d5afb40122df2ce90caed3a105cf5c9a08529e345a2", O = String(repeating: "b", count: 64)
    for (state, keys, leaf, fresh, want, why) in [
        ("pinned", [K], K, false, TlsPinDecision.allow, "pinned, and the certificate carries that key: allow"),
        ("pinned", [K], K, true, .allow, "the fresh answer after a renewal matches: allow (review 7)"),
        ("pinned", [O], K, false, .askFresh, "pinned to another key: ask once more past the cache (a renewal)"),
        ("pinned", [O], K, true, .refuse, "still another key when asked fresh: refuse"),
        ("pinned", [K], nil, true, .refuse, "a certificate whose key cannot be read, against a pin: refuse"),
        ("required", [], K, false, .askFresh, "required: ask once more (a passing failure is not cached)"),
        ("required", [], K, true, .refuse, "required again: refuse"),
        ("none", [], K, false, .ordinary, "none (an older computer): ordinary checking"),
        ("maybe", [K], K, false, .askFresh, "an unknown answer is never ordinary checking (review 8)"),
    ] as [(String, [String], String?, Bool, TlsPinDecision, String)] {
        pin(tlsPinDecision(state: state, keys: keys, leaf: leaf, fresh: fresh).rawValue, want.rawValue, why)
    }
    pin(tlsPinDecision(state: nil, keys: [], leaf: K, fresh: false).rawValue, TlsPinDecision.ordinary.rawValue, "no answer from this computer's own board: ordinary (no ticket is at risk)")
    // Review 3: the real API, with a real self-signed P-256 certificate (openssl): the leaf's key hashes as openssl
    // hashes its SPKI, from a trust that was never evaluated (review 10: the handler evaluates none).
    var certRows = 0
    if let cert = SecCertificateCreateWithData(nil, hexData("3082018d30820133a00302010202142dc5e2c04849c1bf623e99bd418c22de601b1221300a06082a8648ce3d040302301b3119301706035504030c10742e6b6f736d6f73706c75732e636f6d3020170d3236313032303033303431375a180f32313236303932363033303431375a301b3119301706035504030c10742e6b6f736d6f73706c75732e636f6d3059301306072a8648ce3d020106082a8648ce3d030107034200042be37a5cfde2fb4a03e4be23735418513c386216eb626fd6b1faadae11963b6625b2caf6eafbc00ab4fecde3575962214ea19afc4565a1a8862914794ce986c0a3533051301d0603551d0e041604142834cb5c01ce60992e4af123d51d620e8aa26162301f0603551d230418301680142834cb5c01ce60992e4af123d51d620e8aa26162300f0603551d130101ff040530030101ff300a06082a8648ce3d040302034800304502204046dbb0b563ad8631cdc27a828d68f4d858c94daabdaf0e8f77f1df0757013b022100fea25a806be786b1503393ef698c3d6ee48b03d5c73578f9555964db5baffe84") as CFData) {
        var trustOut: SecTrust?
        SecTrustCreateWithCertificates(cert, SecPolicyCreateSSL(true, "t.kosmosplus.com" as CFString), &trustOut)
        if let trust = trustOut {
            pin(tlsLeafKeyHash(trust), "d161c11eec9bb5a8dc633fe00020f1d0049348b446a02c00228000f8f5008d84", "a real certificate's leaf key hashes as openssl hashes its SPKI")
            certRows = 1
        }
    }
    while certRows < 1 { pin("missing", "present", "the test certificate could not be read"); certRows += 1 }
    // kosmos#10049: which hosts are this computer, which loads are to another port on it, and the rules for the window.
    for (host, want, why) in [
        ("127.0.0.1", true, "127.0.0.1 is this computer"), ("127.1", true, "so is the short spelling"),
        ("127.0.0.2", true, "and any other 127 address"), ("localhost", true, "localhost"),
        ("LOCALHOST.", true, "localhost in capitals with a dot after"), ("x.localhost", true, "a label in front of localhost"),
        ("::1", true, "an IPv6 literal, as URL.host gives it"), ("0.0.0.0", true, "0.0.0.0"),
        ("amy.kosmosplus.com", false, "CONTROL: a Kosmos+ computer is not this computer"),
        ("127.example.com", false, "CONTROL: a name that only starts with 127"),
        ("notlocalhost", false, "CONTROL: a name that only ends with localhost"),
        ("128.0.0.1", false, "CONTROL: another address"), ("1270.0.0.1", false, "CONTROL: 1270 is not 127"),
        ("", false, "CONTROL: no host"),
    ] as [(String, Bool, String)] {
        pin(String(isThisComputerHost(host)), String(want), "this computer's host: " + why)
    }
    let ownBoard = (host: "127.0.0.1", port: 16180)
    for (address, board, want, why) in [
        ("http://127.0.0.1:16181/x", true, true, "another port on this computer is refused"),
        ("ws://127.0.0.1:16181/x", true, true, "whatever the scheme"),
        ("http://localhost:16180/x", true, true, "the board's port under another spelling is not the board's address"),
        ("http://127.0.0.1:16180/x", true, false, "CONTROL: the board's own address is not refused"),
        ("https://amy.kosmosplus.com/x", true, false, "CONTROL: another computer is not a local load"),
        ("http://127.0.0.1:16180/x", false, true, "with no board of its own (a connect computer) every local load is refused"),
    ] as [(String, Bool, Bool, String)] {
        pin(String(isOtherLocalLoad(URL(string: address), board: board ? ownBoard : nil)), String(want), "local load: " + why)
    }
    func ruleCount(_ json: String) -> String {
        guard let rules = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [[String: Any]] else { return "not JSON" }
        let through = rules.filter { (($0["action"] as? [String: Any])?["type"] as? String) == "ignore-previous-rules" }.count
        return "\(rules.count) rules, \(through) let through"
    }
    pin(String(isPersonsClick(linkActivated: true, buttonNumber: 1, otherLocal: true)), "true", "a real click to another local port is the person's")
    pin(String(isPersonsClick(linkActivated: true, buttonNumber: 0, otherLocal: true)), "false", "a click with no button, to another local port, is the page's own")
    pin(String(isPersonsClick(linkActivated: true, buttonNumber: 0, otherLocal: false)), "true", "control: for any other address a link activation counts as before")
    pin(String(isPersonsClick(linkActivated: false, buttonNumber: 1, otherLocal: true)), "false", "what is not a link activation is no click")
    pin(ruleCount(localLoadRules(board: ownBoard)), "5 rules, 1 let through", "window rules: the board's own address is let through")
    pin(String(localLoadRules(board: ownBoard).contains(#"127\\.0\\.0\\.1:16180/"#)), "true", "window rules: and it is this board's port that is named")
    pin(ruleCount(localLoadRules(board: nil)), "4 rules, 0 let through", "window rules: with no board nothing local is let through")
    pin(ruleCount(localLoadRules(board: (host: "localhost", port: 16180))), "4 rules, 0 let through", "window rules: a board address that is not plain 127.0.0.1 is not let through")
    let expected = 375   // kosmos#11750: +7 (5 stall rows incl. 4 controls, 2 stall-error rows); kosmos#10448: +11 (homeComputerScript: 3 told rows, 8 untold incl. the quote-ending and service-name refusals); kosmos#10049: +28 (14 host rows incl. 6 controls, 6 local-load rows incl. 2 controls, 4 click rows, 4 window-rule rows); kosmos#9093: +9 (4 replacedSinceLaunch rows incl. 2 controls, 2 real-file rows incl. a control, 3 restart-words rows); kosmos#5167 (11-18): +8 (downloadRefusedByMacOS and its question, incl. the EACCES control); kosmos#8121 re-land: +10 (accountVerdict rows), +4 (downloadAnswer rows); kosmos#8125: +3 (quitMissesAfter rows); kosmos#8118: +61 (7 computerToRemember rows, 7 rememberableHost rows, 15 reopenAnswerKeeps rows, 3 reopenMissesForget rows, 5 reopenMissesAfter rows, 3 reopenRetryAllowed rows, 6 quitKeeps rows, 15 reopenStep rows); kosmos#5167 (11-06): +8 (downloadFailureWords and downloadFailureCodes); kosmos#7952: +12 (2 download-folder says rows, 2 isFolderDownload rows, 7 downloadAskedByPage rows, 1 marked request); kosmos#5167 (2026-10-27): +9 (refusalShouldShow: two shown and a control, six logged); kosmos#6589: +14 (3 key hash, 10 decision, 1 real-certificate); #6585: +10 (switchGoesHome); #6358: +27 (the sign-in-again throttle, the log redaction, the sign-in-again page, the decision); #6411: +42 (10 isOwnBoardPage, 12 isOwnSettingsPage, 4 ownPlusHostFrom, 7 showsAnotherComputer, 3 board-start retry, 6 advice-origin rows); #5896: +14 (7 config-order rows, 7 disk rows); #5169: +12 (1 clicked-foreign link arm, 8 navCase rows incl. the checkout merge-gate, 3 isKosmosPlusSiteURL rows)
    if ran != expected {
        print("\nmode-check: only \(ran) of \(expected) rows ran, so this proved nothing")
        exit(1)
    }
    if bad > 0 { print("\nmode-check: \(bad) row(s) wrong"); exit(1) }
    print("\nmode-check: all good (\(ran) rows)")
    exit(0)
}

// #4382: what `kosmos update --if-newer` said, read the way a connect computer's app reads it. Pure;
// tools/build-kosmos-bundle.sh runs it at every bundle build.
if CommandLine.arguments.contains("--kosmos-app-update-selftest") {
    var bad = 0
    var ran = 0
    func row(_ text: String, _ want: UpdateAnswer, _ why: String) {
        ran += 1
        let got = updateAnswer(fromOutput: text)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "\(got)".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    row("current 0.7.18\n", .current("0.7.18"), "nothing newer, and which version is on disk")
    row("newer 0.7.19\n", .newer("0.7.19"), "newer, updates off: offered")
    row("updated 0.7.19\n", .updated("0.7.19"), "installed: relaunch")
    row("failed 0.7.19\n", .failed("0.7.19"), "the installer failed")
    row("paused 0.7.19\n", .paused("0.7.19"), "#6781: the fleet's updates are paused: held, not failed")
    row("paused\n", .unknown, "#6781: paused with no version")
    row("paused 0.7.19 now\n", .unknown, "#6781: an extra word is not an answer")
    row("board\n", .board, "a board runs here and looks for itself")
    row("unknown\tthe release host could not be reached\n", .unknown, "the host could not be reached")
    row("", .unknown, "NO OUTPUT IS UNKNOWN, never current")
    row("Kosmos is starting\nnewer 0.7.19\n\n", .newer("0.7.19"), "only the last non-empty line is the answer")
    row("newer 0.7.19\nsomething else\n", .unknown, "a last line that is not an answer is unknown, even after one")
    row("newer 0.7.19-wedge\n", .unknown, "a version not of the board's shape is never offered")
    row("newer\n", .unknown, "newer with no version")
    row("updated 0.7\n", .unknown, "two parts is not a version")
    row("current 0.7.18 extra\n", .unknown, "an extra word is not an answer")
    row("Newer 0.7.19\n", .unknown, "case matters, as the CLI prints it")
    row("refused\tthis computer is not set to connect to agents elsewhere\n", .refused, "refused: nothing to retry")
    row("refused\n", .unknown, "refused with no reason is not the CLI's answer")
    row("refused\t   \n", .unknown, "a reason of only spaces is no reason")
    func want(_ running: String?, _ onDisk: String, _ expect: Bool, _ why: String) {
        ran += 1
        let got = AppDelegate.restartWanted(running: running, onDisk: onDisk)
        if got != expect { bad += 1 }
        print((got == expect ? "PASS  " : "FAIL  ") + "restart=\(got)".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    want("0.7.18", "0.7.19", true, "the install is newer than the running app: offer Restart")
    want("0.7.19", "0.7.19", false, "the same version: nothing to restart into")
    want("0.7.20", "0.7.19", false, "an app newer than its install is never offered an older one")
    want(nil, "0.7.19", false, "no running version: offer nothing")
    want("0.7.18-dev", "0.7.19", false, "a version that cannot be read offers nothing")
    row("Kosmos is starting\r\nnewer 0.7.19\r\n", .newer("0.7.19"), "CRLF lines split too (Swift reads CRLF as one Character)")
    // kosmos#10116: a connect computer restarts onto an installed update only when the person is away and the page says safe.
    func idle(_ fresh: Bool, _ page: AppDelegate.PageSays, _ idleS: TimeInterval, _ dialog: Bool, _ expect: AppDelegate.RelaunchStep, _ why: String) {
        ran += 1
        let got = AppDelegate.connectRestartStep(freshFound: fresh, page: page, idleSeconds: idleS, dialogOpen: dialog)
        if got != expect { bad += 1 }
        print((got == expect ? "PASS  " : "FAIL  ") + "\(got)".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    idle(true, .safe, 120, false, .relaunchNow, "#10116: away 2 min, page safe, new app on disk: restart")
    idle(true, .safe, 119, false, .wait, "#10116: CONTROL: used 119 s ago: wait")
    idle(true, .safe, 9999, true, .wait, "#10116: a dialog of the app's own is open: wait")
    func idleF(_ idleS: TimeInterval, front: Bool, downloading: Bool, _ expect: AppDelegate.RelaunchStep, _ why: String) {
        ran += 1
        let got = AppDelegate.connectRestartStep(freshFound: true, page: .safe, idleSeconds: idleS, dialogOpen: false, front: front, downloading: downloading)
        if got != expect { bad += 1 }
        print((got == expect ? "PASS  " : "FAIL  ") + "\(got)".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    idleF(299, front: true, downloading: false, .wait, "#10116 review 2: Kosmos in front, still 4 min 59 s: maybe reading, wait")
    idleF(300, front: true, downloading: false, .relaunchNow, "#10116 review 2: Kosmos in front, 5 min untouched: restart")
    idleF(9999, front: false, downloading: true, .wait, "#10116 review 2: a download of the app's own is running: wait")
    ran += 2
    for (got, why) in [(AppDelegate.connectRestartStep(freshFound: true, page: .safe, idleSeconds: 9999, dialogOpen: false, listening: true),
                        "#10116 review 3: the app's microphone is on (an older page may not say so): wait"),
                       (AppDelegate.connectRestartStep(freshFound: true, page: .safe, idleSeconds: 9999, dialogOpen: false, busy: true),
                        "#10116 review 4: a call, video or presentation (no input, someone here): wait")] {
        if got != .wait { bad += 1 }
        print((got == .wait ? "PASS  " : "FAIL  ") + "\(got)".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    idle(false, .safe, 9999, false, .wait, "#10116: no app on disk carries it: wait")
    for (pg, name) in [(AppDelegate.PageSays.wouldLose, "would lose"), (.cannotTell, "cannot tell"), (.noReply, "no reply"),
                       (.hold, "hold"), (.holdWhatsNew, "What's New")] {
        idle(true, pg, 9999, false, .wait, "#10116: page says \(name): wait, and never ask")
    }
    func back(_ url: String, _ expect: String?, _ why: String) {
        ran += 1
        let got = AppDelegate.connectReturnURL(URL(string: url))
        if got != expect { bad += 1 }
        print((got == expect ? "PASS  " : "FAIL  ") + "return=\(got != nil)".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    back("https://mini.kosmosplus.com/?tab=detail&agent=angel", "https://mini.kosmosplus.com/?tab=detail&agent=angel", "#10116 review 2: the board's place (its query) is kept")
    back("https://mini.kosmosplus.com/?token=abc&tab=detail&agent=angel&boot=1", "https://mini.kosmosplus.com/?tab=detail&agent=angel", "#10116 review 2: a token and boot go, the place stays")
    back("https://mini.kosmosplus.com/?tab=projects&project=p&task=3&sec=x&docs=1", "https://mini.kosmosplus.com/?tab=projects&project=p&task=3&sec=x&docs=1", "#10116 review 2: all six place keys are kept")
    back("https://mini.kosmosplus.com/?token=abc", "https://mini.kosmosplus.com/", "#10116: a query of only a token leaves the bare page")
    back("https://login.kosmosplus.com/computers", nil, "#10116: the sign-in host is not kept (it is where a launch goes anyway)")
    back("https://evil.example.com/", nil, "#10116: a page that is not Kosmos+ is never kept")
    back("http://mini.kosmosplus.com/", nil, "#10116: not https: never kept")
    back("https://mini.kosmosplus.com/#kpt=abc", "https://mini.kosmosplus.com/", "#10116 review 1: a fragment with a ticket is dropped")
    back("https://mini.kosmosplus.com/#/chat/x&KPT=abc", "https://mini.kosmosplus.com/", "#10116 review 1: in any case, anywhere in it")
    func start(_ rec: Any?, _ now: TimeInterval, _ pid: Int, _ expect: Bool, _ why: String) {
        ran += 1
        let got = AppDelegate.connectReturnStart(record: rec, now: now, myPid: pid) != nil
        if got != expect { bad += 1 }
        print((got == expect ? "PASS  " : "FAIL  ") + "start=\(got)".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    let kept: [String: Any] = ["url": "https://mini.kosmosplus.com/?tab=detail&agent=angel", "at": 1000.0, "pid": 7]
    start(kept, 1300, 8, true, "#10116: another process, 5 min later: opens it")
    start(kept, 1300, 7, false, "#10116: the same process (a restart that did not happen): not used")
    start(kept, 1000 + 600, 8, false, "#10116: ten minutes or more: not used")
    start(["url": "https://evil.example.com/", "at": 1000.0, "pid": 7], 1300, 8, false, "#10116: a record naming another site: not used")
    func came(_ c: String?, _ cFor: String?, _ running: String?, _ v: String, _ expect: Bool, _ why: String) {
        ran += 1
        let got = AppDelegate.cameBackRefuses(came: c, cameFor: cFor, running: running, v: v)
        if got != expect { bad += 1 }
        print((got == expect ? "PASS  " : "FAIL  ") + "refuse=\(got)".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    came("1.0", "1.1", "1.0", "1.1", true, "#10116 review 6: came back from the restart to 1.1: 1.1 is offered only")
    came("1.0", "1.1", "1.0", "1.2", false, "#10116 review 6: a later version gets its own try")
    came("1.0", nil, "1.0", "1.2", true, "#10116 review 6: a marker from before the target was kept refuses as before")
    came("1.0", "1.1", "1.1", "1.2", false, "#10116: the restart worked (running is not the marker): no refusal")
    came(nil, nil, "1.0", "1.1", false, "#10116 review 5: a launch the person made (no came-back): no refusal")
    func clock(_ since: TimeInterval?, _ now: TimeInterval, _ held: Bool, _ expect: TimeInterval?, _ why: String) {
        ran += 1
        let got = AppDelegate.connectBusyClock(since: since, now: now, heldBusyOnly: held)
        if got != expect { bad += 1 }
        print((got == expect ? "PASS  " : "FAIL  ") + "since=\(got.map { String(Int($0)) } ?? "nil")".padding(toLength: 18, withPad: " ", startingAt: 0) + why)
    }
    clock(nil, 500, true, 500, "#10116 review 7: waiting, nobody using it: the clock starts now")
    clock(500, 9000, true, 500, "#10116 review 7: still waiting unused: it keeps its start")
    clock(500, 9000, false, nil, "#10116 review 8: a person used the Mac: cleared")
    clock(nil, 9000, false, nil, "#10116 review 8: a person at the Mac with no clock running: none starts")
    let expected = 62
    if ran != expected { print("\nupdate-check: only \(ran) of \(expected) rows ran, so this proved nothing"); exit(1) }
    if bad > 0 { print("\nupdate-check: \(bad) row(s) wrong"); exit(1) }
    print("\nupdate-check: all good (\(ran) rows)")
    exit(0)
}

/* kosmos#9827: what the page's message becomes: the phone's words, and whether it is posted. */
if CommandLine.arguments.contains("--kosmos-app-notice-selftest") {
    var bad = 0
    var ran = 0
    func row(_ body: Any?, _ want: MacNotice?, _ why: String) {
        ran += 1
        let got = AppDelegate.macNotice(from: body)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + why + (got == want ? "" : "  (got \(String(describing: got)))"))
    }
    row(["kind": "replied", "session": "angel", "agent": "Angel"], MacNotice(session: "angel", title: "Angel replied", open: false), "a reply reads as the phone's: <Agent> replied")
    row(["kind": "replied", "session": "angel", "agent": "Angel", "open": true], MacNotice(session: "angel", title: "Angel replied", open: true), "open says the page shows that conversation")
    row(["kind": "replied", "session": "angel", "agent": "Angel", "open": 1], MacNotice(session: "angel", title: "Angel replied", open: false), "a number is not open: only a real true")
    row(["kind": "replied", "session": "angel", "agent": "   "], MacNotice(session: "angel", title: "An agent replied", open: false), "an empty name reads An agent, as on the phone")
    row(["kind": "replied", "session": "angel"], MacNotice(session: "angel", title: "An agent replied", open: false), "no name reads An agent")
    row(["kind": "needs_you", "session": "leo", "agent": "Leo"], MacNotice(session: "leo", title: "Leo needs you", open: false), "needs_you uses the phone's verb")
    row(["kind": "replied", "session": "a", "agent": "Ang\u{0007}el\n"], MacNotice(session: "a", title: "Angel replied", open: false), "control characters are dropped from the name")
    row(["kind": "replied", "session": "a", "agent": String(repeating: "x", count: 200)], MacNotice(session: "a", title: String(repeating: "x", count: 80) + " replied", open: false), "a name is cut at 80 characters")
    row(["kind": "test", "session": "angel", "agent": "Angel"], nil, "a kind the phone has no verb for is refused")
    row(["session": "angel", "agent": "Angel"], nil, "no kind is refused")
    row(["kind": "replied", "agent": "Angel"], nil, "no session is refused")
    row(["kind": "replied", "session": "", "agent": "Angel"], nil, "an empty session is refused")
    row(["kind": "replied", "session": "an\ngel", "agent": "Angel"], nil, "a session with a control character is refused")
    row(["kind": "replied", "session": String(repeating: "s", count: 201), "agent": "Angel"], nil, "a session over 200 characters is refused")
    row("replied", nil, "a body that is not an object is refused")
    row(nil, nil, "no body")
    func post(_ on: Bool, _ front: Bool, _ open: Bool, _ want: Bool, _ why: String) {
        ran += 1
        let got = AppDelegate.shouldPostMacNotice(on: on, appFront: front, open: open)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + why)
    }
    post(true, false, false, true, "Kosmos behind: posted")
    post(true, false, true, true, "Kosmos behind, even on that conversation: posted (nobody is looking)")
    post(true, true, false, true, "Kosmos in front on another conversation: posted")
    post(true, true, true, false, "CONTROL: Kosmos in front on that conversation: not posted")
    post(false, false, false, false, "switched off: never posted")
    row(["kind": "replied", "session": "angel", "agent": "Angel", "ring": true], MacNotice(session: "angel", title: "Angel replied", open: false, ring: true), "ring: the page's pop left this one out, so the notice rings")
    row(["kind": "replied", "session": "angel", "agent": "Angel", "ring": 1], MacNotice(session: "angel", title: "Angel replied", open: false), "ring only as a real true")
    func click(_ showing: String?, _ loading: Bool, _ justLoaded: Bool, _ want: NoticeClick, _ why: String) {
        ran += 1
        let got = AppDelegate.noticeClickAction(showing: showing, loading: loading, pageJustLoaded: justLoaded, asked: "https://a.kosmosplus.com")
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + why + (got == want ? "" : "  (got \(got))"))
    }
    click("https://a.kosmosplus.com", false, false, .open, "the window shows the page that asked: open")
    click("https://a.kosmosplus.com", false, true, .open, "that page just loaded: open")
    click("https://a.kosmosplus.com", true, true, .open, "that page just loaded though WebKit still says loading: open, never held again")
    click("https://a.kosmosplus.com", true, false, .hold, "that page still loading: hold")
    click(nil, true, false, .hold, "a click that launched Kosmos (nothing shown yet): hold")
    click("http://127.0.0.1:4317", false, true, .hold, "the own board loaded first, the computer comes next: keep holding")
    click("https://login.kosmosplus.com", false, true, .hold, "the Kosmos+ sign-in loaded first: keep holding")
    click("http://127.0.0.1:4317", false, false, .frontOnly, "CONTROL: a loaded other page, no load just finished: front only")
    // kosmos#9827 slice 2: when this Mac counts as in use, and when it can show a notice, for the phone's push to wait.
    func use(_ idle: Double, _ locked: Bool, _ want: Bool, _ why: String) {
        ran += 1
        let got = AppDelegate.macInUse(idleSeconds: idle, screenLocked: locked)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + why)
    }
    use(3, false, true, "touched 3 s ago, unlocked: in use")
    use(119, false, true, "touched 119 s ago: still in use")
    use(120, false, false, "CONTROL: 2 minutes untouched: not in use, the phone's push goes at once")
    use(3, true, false, "CONTROL: screen locked: not in use")
    use(Double.nan, false, false, "an idle time macOS could not read: not in use")
    use(-1, false, false, "a negative idle time: not in use")
    func show(_ on: Bool, _ auth: Bool, _ alerts: Bool, _ banner: Bool, _ want: Bool, _ why: String) {
        ran += 1
        let got = AppDelegate.macCanShow(on: on, authorized: auth, alertsOn: alerts, bannerStyle: banner)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + why)
    }
    show(true, true, true, true, true, "switched on, allowed, alerts shown as banners: can show")
    show(false, true, true, true, false, "CONTROL: Kosmos's switch off: cannot show")
    show(true, false, true, true, false, "CONTROL: macOS never allowed Kosmos (or refused): cannot show, the phone's push goes")
    show(true, true, false, true, false, "alerts turned off in System Settings: cannot show")
    show(true, true, true, false, false, "alert style None (Notification Center only): cannot show")
    // kosmos#9827: the state the Settings box says, and the one button it offers for it.
    func state(_ st: UNAuthorizationStatus, _ alerts: Bool, _ banner: Bool, _ want: String, _ why: String) {
        ran += 1
        let got = AppDelegate.macNoticeState(status: st, alertsOn: alerts, bannerStyle: banner)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + why + " (got " + got + ")")
    }
    state(.notDetermined, false, false, "ask", "never asked: ask (the box offers Ask macOS now)")
    state(.provisional, true, true, "ask", "allowed only quietly: ask, so asking again brings banners")
    state(.denied, false, false, "denied", "Don't Allow: denied (Open System Settings)")
    state(.authorized, true, true, "allowed", "allowed with banners: allowed (Send a test)")
    state(.authorized, false, true, "quiet", "CONTROL: allowed but alerts off: quiet, not allowed")
    state(.authorized, true, false, "quiet", "CONTROL: allowed but style None: quiet, not allowed")
    func url(_ id: String?, _ want: String, _ why: String) {
        ran += 1
        let got = AppDelegate.notificationSettingsURL(bundleId: id)?.absoluteString ?? "nil"
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + why)
    }
    url("com.kosmos.app", "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=com.kosmos.app", "settings opens Notifications on Kosmos")
    url("a&b=c", "x-apple.systempreferences:com.apple.Notifications-Settings.extension", "CONTROL: an id with other characters opens the Notifications pane, never a built query")
    url(nil, "x-apple.systempreferences:com.apple.Notifications-Settings.extension", "no bundle: the Notifications pane")
    if bad > 0 { print("\nnotice: \(bad) row(s) wrong"); exit(1) }
    print("\nnotice: all good (\(ran) rows)")
    exit(0)
}

/* #3996: the Dock badge's number, read from the board's own JSON the way the timer reads it. */
if CommandLine.arguments.contains("--kosmos-app-badge-selftest") {
    var bad = 0
    var ran = 0
    func check(_ json: String?, _ want: String?, _ why: String) {
        ran += 1
        let got = AppDelegate.badgeLabel(fromStatusJSON: json.map { Data($0.utf8) })
        let ok = got == want
        if !ok { bad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + (got ?? "(none)").padding(toLength: 7, withPad: " ", startingAt: 0) + why)
    }
    check(#"{"counts":{"waiting":3}}"#, "3", "a count is its number")
    check(#"{"counts":{"waiting":1}}"#, "1", "one is shown")
    check(#"{"counts":{"waiting":999}}"#, "999", "999 as it is")
    check(#"{"counts":{"waiting":1000}}"#, "999+", "over 999 stays a badge")
    check(#"{"counts":{"waiting":0}}"#, nil, "ZERO CLEARS IT: no badge when nothing is waiting")
    check(#"{"counts":{"waiting":-2}}"#, nil, "a negative is not a count")
    check(#"{"counts":{"waiting":2.5}}"#, nil, "nor a fraction")
    check(#"{"counts":{"waiting":"4"}}"#, nil, "a string is not read as a number")
    check(#"{"counts":{"waiting":true}}"#, nil, "nor is true (it is an NSNumber too)")
    check(#"{"counts":{"waiting":null}}"#, nil, "an unknown count clears it")
    check(#"{"counts":{"needsYou":2}}"#, nil, "a board from before #3996 has no count: no badge, not a guess")
    check(#"{"version":"0.6.98"}"#, nil, "no counts at all")
    check("not json", nil, "an answer that is not JSON")
    check(nil, nil, "no answer")
    // Whether an answer READ as the board's status (a miss otherwise, counted toward three).
    func reads(_ json: String?, _ want: Bool, _ why: String) {
        ran += 1
        let got = AppDelegate.readsAsStatus(json.map { Data($0.utf8) })
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + (got ? "reads " : "miss  ").padding(toLength: 7, withPad: " ", startingAt: 0) + why)
    }
    reads(#"{"counts":{"waiting":2}}"#, true, "a status with a count reads")
    reads(#"{"counts":{}}"#, true, "a status from an older board (no count) still reads: it clears, it is not a miss")
    reads(#"{"counts":{"wait"#, false, "A 200 CUT OFF MID-BODY IS A MISS, not a reason to clear at once")
    reads(#"{"version":"0.6.98"}"#, false, "an answer with no counts is not the status")
    // kosmos#10069: the state written to macOS's log. Only a whole number or "999+" ever reaches the line.
    func state(_ label: String?, _ allowed: Bool, _ want: String, _ why: String) {
        ran += 1
        let got = AppDelegate.badgeStateWords(label: label, allowed: allowed)
        if got != want { bad += 1 }
        print((got == want ? "PASS  " : "FAIL  ") + "state  " + why + (got == want ? "" : " (got: " + got + ")"))
    }
    state("232", true, "shows 232", "a number on the Dock is said with its count")
    state("999+", true, "shows 999+", "over 999 is said as the Dock shows it")
    state("3", false, "hidden, 3 waiting (notifications or badges are off for Kosmos in System Settings)", "HIDDEN BY THE SETTING is told apart from nothing waiting")
    state(nil, true, "no number (nothing waiting, or the board gave no count)", "no label is no number")
    state("<a>", true, "no number (nothing waiting, or the board gave no count)", "anything but a count never reaches the log")
    state("", true, "no number (nothing waiting, or the board gave no count)", "nor an empty label")
    // kosmos#10069: a refusal hides the number whatever the badge setting reads; so do badges turned off alone.
    func rule(_ status: UNAuthorizationStatus, _ badge: UNNotificationSetting, _ want: Bool, _ words: String, _ why: String) {
        ran += 1
        let got = AppDelegate.badgeAllowed(status: status, badge: badge)
        let said = AppDelegate.badgeAnswerWords(status: status, badge: badge)
        let ok = got == want && said == words
        if !ok { bad += 1 }
        print((ok ? "PASS  " : "FAIL  ") + "rule   " + why + (ok ? "" : " (got: \(got), " + said + ")"))
    }
    rule(.denied, .enabled, false, "notifications refused, badges on", "REFUSED WITH BADGES STILL READING ON HIDES IT")
    rule(.denied, .notSupported, false, "notifications refused, badges not supported", "refused, with no badge setting, hides it")
    rule(.denied, .disabled, false, "notifications refused, badges off", "refused with badges off hides it")
    rule(.authorized, .disabled, false, "notifications allowed, badges off", "badges turned off alone hide it")
    rule(.authorized, .enabled, true, "notifications allowed, badges on", "allowed shows it")
    rule(.notDetermined, .notSupported, true, "notifications never asked, badges not supported", "never asked shows it, as it always did")
    rule(.provisional, .enabled, true, "notifications allowed quietly, badges on", "allowed quietly is not a refusal")
    rule(.authorized, .notSupported, true, "notifications allowed, badges not supported", "no badge setting is not badges turned off")
    let expected = 32
    if ran != expected {
        print("\nbadge-check: only \(ran) of \(expected) rows ran, so this proved nothing")
        exit(1)
    }
    if bad > 0 { print("\nbadge-check: \(bad) row(s) wrong"); exit(1) }
    print("\nbadge-check: all good (\(ran) rows)")
    exit(0)
}

/* #4409: the dictation bridge's decisions that need no microphone and no permission: which language it
   listens in (on-device only, never a network fallback), what an ending is called, and the refusal that
   stands in for a crash when the bundle lacks a usage string. */
if CommandLine.arguments.contains("--kosmos-app-voice-selftest") {
    var bad = 0
    var ran = 0
    func row(_ ok: Bool, _ why: String) { ran += 1; if !ok { bad += 1 }; print((ok ? "PASS  " : "FAIL  ") + why) }
    let here: Set<String> = ["en-US", "en-GB"]
    let has = { (id: String) in here.contains(id) }
    row(VoiceBridge.pickLocale(preferred: ["en-GB", "en-US"], onDevice: has) == "en-GB", "the person's first language, when it has an on-device model")
    row(VoiceBridge.pickLocale(preferred: ["fr-FR", "en-GB"], onDevice: has) == "en-GB", "a language with no on-device model is skipped, not sent to a server")
    row(VoiceBridge.pickLocale(preferred: ["en_GB"], onDevice: has) == "en-GB", "Locale.current's en_GB spelling is the same language")
    row(VoiceBridge.pickLocale(preferred: ["fr-FR"], onDevice: has) == "en-US", "en-US is the last resort")
    row(VoiceBridge.pickLocale(preferred: ["fr-FR"], onDevice: { _ in false }) == nil, "NO ON-DEVICE MODEL AT ALL REFUSES: nil, never a network recognizer")
    row(VoiceBridge.pickLocale(preferred: [], onDevice: has) == "en-US", "no preference at all still asks for en-US")
    row(VoiceBridge.endReason(domain: "kAFAssistantErrorDomain", code: 1110) == "nothing-heard", "silence is not a fault")
    row(VoiceBridge.endReason(domain: "kAFAssistantErrorDomain", code: 216) == "", "a stop we asked for says nothing")
    row(VoiceBridge.endReason(domain: "NSOSStatusErrorDomain", code: -1) == "recognizer", "anything else is a recognizer error")
    row(VoiceBridge.endReason(domain: "kLSRErrorDomain", code: 201) == "dictation-off", "#5311: Dictation off is said as that")
    row(VoiceBridge.endReason(domain: "kLSRErrorDomain", code: 202) == "recognizer", "#5311 CONTROL: another kLSR code is not called Dictation")
    let both: [String: Any] = ["NSMicrophoneUsageDescription": "x", "NSSpeechRecognitionUsageDescription": "y"]
    row(VoiceBridge.usageStringsPresent(both), "both usage strings present")
    row(!VoiceBridge.usageStringsPresent(["NSMicrophoneUsageDescription": "x"]), "A MISSING SPEECH STRING REFUSES (macOS would kill the app at the request)")
    row(!VoiceBridge.usageStringsPresent(["NSSpeechRecognitionUsageDescription": "y"]), "a missing mic string refuses")
    row(!VoiceBridge.usageStringsPresent(["NSMicrophoneUsageDescription": "", "NSSpeechRecognitionUsageDescription": "y"]), "an empty string is missing")
    row(!VoiceBridge.usageStringsPresent(nil), "no Info.plist at all (an unbundled binary) refuses")
    // #5481: the Settings button opens exactly the two privacy panes, and nothing else the page could name.
    row(VoiceBridge.settingsURL(pane: "speech")?.absoluteString == "x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition", "#5481: speech opens the Speech Recognition pane")
    row(VoiceBridge.settingsURL(pane: "mic")?.absoluteString == "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone", "#5481: mic opens the Microphone pane")
    row(VoiceBridge.settingsURL(pane: "https://example.com") == nil && VoiceBridge.settingsURL(pane: "") == nil, "#5481: anything else opens nothing")
    row(VoiceBridge.readyToStart(speech: .authorized, mic: .authorized), "#5481: both allowed starts again")
    row(VoiceBridge.readyToStart(speech: .authorized, mic: .notDetermined), "#5481: speech allowed and the mic never asked starts again (its prompt comes next)")
    row(!VoiceBridge.readyToStart(speech: .authorized, mic: .denied) && !VoiceBridge.readyToStart(speech: .denied, mic: .authorized) && !VoiceBridge.readyToStart(speech: .notDetermined, mic: .authorized) && !VoiceBridge.readyToStart(speech: .authorized, mic: .restricted), "#5481: either still off does not")
    row(VoiceBridge.speechRefusal(.restricted) == "speech-restricted" && VoiceBridge.micRefusal(.restricted) == "mic-restricted", "#5481: restricted is said as restricted")
    row(VoiceBridge.speechRefusal(.denied) == "speech-denied" && VoiceBridge.micRefusal(.denied) == "mic-denied", "#5481 CONTROL: denied stays denied")
    row(VoiceBridge.speechRefusal(.notDetermined) == "speech-unanswered", "#5481: no answer stays unanswered")
    row(VoiceBridge.allowedEvent(awaiting: true, pane: "speech", speech: .authorized, mic: .notDetermined, settingsId: "set7") == ["kind": "allowed", "id": "set7"], "#5481: coming back ready says allowed with the Settings visit's own id")
    row(VoiceBridge.allowedEvent(awaiting: false, pane: "speech", speech: .authorized, mic: .authorized, settingsId: "set7") == nil, "#5481: no Settings visit, no allowed")
    row(VoiceBridge.allowedEvent(awaiting: true, pane: "speech", speech: .denied, mic: .authorized, settingsId: "set7") == nil, "#5481 CONTROL: still off says nothing")
    row(VoiceBridge.allowedEvent(awaiting: true, pane: "speech", speech: .authorized, mic: .denied, settingsId: "set7") == ["kind": "settings-next", "pane": "mic", "id": "set7"], "#5481: speech now on, the mic still refused: the next pane is the Microphone one")
    let still = VoiceBridge.visitOnReturn(ageSeconds: 5, pane: "speech", speech: .denied, mic: .notDetermined, settingsId: "set7")
    row(still.event == nil && still.keepOpen, "#5481: back before the switch is flipped (a Dock click) keeps the visit open")
    let ready = VoiceBridge.visitOnReturn(ageSeconds: 5, pane: "speech", speech: .authorized, mic: .notDetermined, settingsId: "set7")
    row(ready.event == ["kind": "allowed", "id": "set7"] && !ready.keepOpen, "#5481: back ready says allowed and closes the visit")
    let late = VoiceBridge.visitOnReturn(ageSeconds: VoiceBridge.settingsVisitSeconds + 1, pane: "mic", speech: .authorized, mic: .authorized, settingsId: "set7")
    row(late.event == nil && !late.keepOpen, "#5481: a return after the visit's time starts nothing, even with both allowed")
    row(!VoiceBridge.settingsOpenAllowed(sinceLast: 0.2) && VoiceBridge.settingsOpenAllowed(sinceLast: 1.5) && VoiceBridge.settingsOpenAllowed(sinceLast: nil) && VoiceBridge.settingsOpenAllowed(sinceLast: -5), "#5481: Settings opens at most once a second (a clock moved back allows one more)")
    let micStill = VoiceBridge.visitOnReturn(ageSeconds: 5, pane: "mic", speech: .authorized, mic: .denied, settingsId: "set7")
    row(micStill.event == nil && micStill.keepOpen, "#5481: back from the Microphone pane before the switch is flipped keeps the visit open")
    row(VoiceBridge.allowedEvent(awaiting: true, pane: "speech", speech: .authorized, mic: .restricted, settingsId: "set7") == ["kind": "refused", "reason": "mic-restricted", "id": "set7"], "#5481: a restricted mic is said as that, not left on a pill")
    row(VoiceBridge.stampId(["kind": "allowed", "id": "set7"], pageId: "s3")["id"] as? String == "set7", "#5481: a Settings visit's event keeps its own id")
    row(VoiceBridge.stampId(["kind": "stopped"], pageId: "s3")["id"] as? String == "s3", "#5481 CONTROL: any other event carries the listening session's id")
    row(VoiceBridge.allowedEvent(awaiting: true, pane: "speech", speech: .restricted, mic: .notDetermined, settingsId: "set7") == ["kind": "refused", "reason": "speech-restricted", "id": "set7"], "#5481: speech restricted is said as that, not left on a pill")
    row(VoiceBridge.settingsAccepted(lastRefusal: "speech-denied", pane: "speech") && VoiceBridge.settingsAccepted(lastRefusal: "speech-denied", pane: "mic") && VoiceBridge.settingsAccepted(lastRefusal: "mic-denied", pane: "mic"), "#5481: Settings opens the pane that answers the denial")
    row(!VoiceBridge.settingsAccepted(lastRefusal: "", pane: "mic") && !VoiceBridge.settingsAccepted(lastRefusal: "no-mic", pane: "mic") && !VoiceBridge.settingsAccepted(lastRefusal: "mic-restricted", pane: "mic") && !VoiceBridge.settingsAccepted(lastRefusal: "mic-denied", pane: "speech"), "#5481 CONTROL: and after nothing else, nor a pane that does not answer it")
    row(VoiceBridge.pageGone("page process ended") && VoiceBridge.pageGone("new page loaded"), "#5481: a reloaded or crashed page drops its Settings visit")
    row(!VoiceBridge.pageGone("window hidden") && !VoiceBridge.pageGone("window minimised"), "#5481 CONTROL: a hidden or minimised window keeps it (its page keeps the pill)")
    row(VoiceBridge.micRefusal(.notDetermined) == "mic-unanswered", "#5481: a mic refused with no prompt is not offered the Microphone pane")
    let expected = 43   // #5311: + Dictation off, + its control; #5481: + 27
    if ran != expected { print("\nvoice-check: only \(ran) of \(expected) rows ran, so this proved nothing"); exit(1) }
    if bad > 0 { print("\nvoice-check: \(bad) row(s) wrong"); exit(1) }
    print("\nvoice-check: all good (\(ran) rows)")
    exit(0)
}

// #2125 slice 3: the native Accessibility writer's two hatches, same
// exit-before-app.run() shape as the selftests above.
//
// --kosmos-app-axcheck: read AXIsProcessTrusted() (or the KOSMOS_AXCHECK_FORCE_TRUSTED
// mock) and write the verdict where engine/a11ystatus.js reads it. Spawned UNDER the
// bundled tmux (see applicationDidFinishLaunching) on the BELIEF that macOS would then
// attribute the AX read to tmux -- the responsible process that owns the folder-TCC
// grant -- not to the kosmos-app.
//
// 🛑 THE ATTRIBUTION IS VERIFIED WRONG (2026-09-06, #2125). It was the load-bearing
// UNKNOWN; Josh's 0.6.42 fresh-account re-test resolved it the WRONG way. An under-tmux
// re-exec does NOT report tmux's trust -- accessibility is keyed on the CALLING BINARY,
// so AXIsProcessTrusted here reports the kosmos-APP's trust regardless of the tmux
// parent. Observed harm is the OPPOSITE of the false-BLOCK the startA11yTrustChecks
// comment anticipated: it FALSE-GREENED -- the tmux gate read ACTIVATED on arrival on a
// fresh account while tmux was ungranted and absent from the Accessibility list (writing
// trusted:true = the app's state). So this hatch cannot answer "is tmux trusted"; the
// verdict it writes is the app's. Do not re-assume the tmux attribution. The fix is the
// pending #2125 fork: KEEP -> route the AX check + grant through one identity; DROP ->
// remove the accessibility ask (no synthetic-input API is used anywhere; agents run on
// tmux send-keys IPC). Root writeup:
// ~/work/Josh-Brain/Projects/kosmos-tcc-identity-root-2378-1-3-2026-09-06.md
// The FORCE-mock still exercises the trusted:false downstream (writer -> engine -> gate).
if CommandLine.arguments.contains("--kosmos-app-axcheck") {
    exit(writeA11yStatus(trusted: axTrustReading()) ? 0 : 1)
}
// --kosmos-app-axprompt: show the system Accessibility prompt, which ALSO adds an entry
// to the Accessibility list -- so the Open-Accessibility button then "gives something to
// enable" (Josh's bug #2). Fired once (under tmux) when the last reading is
// not-trusted/absent. ⚠️ CORRECTED (#2125, 2026-09-06): the entry it adds is the CALLING
// BINARY's (the kosmos-app), NOT tmux's -- accessibility is keyed on the calling binary,
// not the responsible process, and this prompt uses the same AX API family as the
// axcheck. That is exactly #2189's "no Tmux to enable": the prompt registers the app, so
// no tmux row appears to toggle.
if CommandLine.arguments.contains("--kosmos-app-axprompt") {
    let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
    _ = AXIsProcessTrustedWithOptions(opts)
    exit(0)
}
// --kosmos-app-fileaccessprompt: attempt to enumerate the protected folders, which
// fires the Files-and-Folders prompt for tmux (this hatch's responsible process) on
// the first undecided access, and write the resulting grant verdict where
// fileaccessstatus.js reads it. Spawned UNDER the bundled tmux (see the prompt-request
// watcher) so the grant is attributed to tmux -- the responsible process the running
// agents use -- not to the kosmos-app. One hatch does both the prompt and the verdict,
// exactly as attempting the access does both in macOS. (Folder-TCC uses the
// responsible-process model, which is why the under-tmux spawn works HERE. The
// Accessibility seam does NOT -- it is keyed on the calling binary, so its under-tmux
// read reports the app, not tmux; see the startA11yTrustChecks correction. Do not read
// this file-access attribution as evidence the a11y seam attributes to tmux too.)
if CommandLine.arguments.contains("--kosmos-app-fileaccessprompt") {
    exit(writeFileAccessStatus(granted: fileAccessReading()) ? 0 : 1)
}
// --kosmos-app-scan: the import-scan TCC-root walk, done by the APP identity (#3 / #2125
// follow-up). The engine drops scan-request.json; the prompt-request watcher claims it (rename
// -> scan-request.inflight) and fires this hatch UNDER tmux -- the SAME spawn path as
// --kosmos-app-fileaccessprompt, so the readdir runs under the app identity that holds the S2
// grant and fires no fresh Documents prompt. This walk emits RAW MATERIAL only (paths + head
// bytes) to scan-result.json; ALL agent detection + dedup stays in engine/discover.js so there
// is no Swift/Node divergence. Contract: .claude/plans/scan-tcc-hatch-2125b.md.
if CommandLine.arguments.contains("--kosmos-app-scan") {
    exit(scanUnderGrant() ? 0 : 1)
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
