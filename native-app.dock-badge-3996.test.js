'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #3996: the waiting count on the Mac Dock icon.
 *
 * The number itself is the board's (engine/status.js waitingTotal, served as counts.waiting and
 * tested in engine/status.waiting-3996.test.js and server.test.js). How the app READS it is a pure
 * Swift function the --kosmos-app-badge-selftest rows drive at bundle build. What neither can
 * reach is the wiring in an AppKit delegate and a URLSession callback, so that is read here from
 * source: the timer starts when the board's port is known, the badge is set on the main thread,
 * a board that did not answer clears it, and the person's own badge setting wins.
 *
 *   node --test native-app.dock-badge-3996.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const BUILD = fs.readFileSync(path.join(__dirname, 'tools', 'build-kosmos-bundle.sh'), 'utf8');
function body(sig) {
  const at = SRC.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from main.swift');
  return SRC.slice(at, SRC.indexOf('\n    }\n', at) + 6);
}

test('#3996: the instrument is reading the app', () => {
  assert.ok(SRC.length > 40000, 'main.swift read back only ' + SRC.length + ' bytes');
});

test('#3996: the badge starts once the board\'s port is known, and keeps polling on its own timer', () => {
  assert.match(SRC, /resolvedPort = resolved\.port\n\s+badgeOrigin = \("127\.0\.0\.1", resolved\.port\)\n\s+startDockBadge\(port: resolved\.port\)/,
    'the badge is not started where the port is resolved');
  const start = body('private func startDockBadge(port: Int)');
  assert.match(start, /badgeTimer\?\.invalidate\(\)/, 'a second start would leave two timers polling');
  assert.match(start, /refreshDockBadge\(port: port\)\n\s+let t = Timer\(timeInterval: 10, repeats: true\)/, 'no first read, or not a repeating 10 s timer');
  assert.match(start, /RunLoop\.main\.add\(t, forMode: \.common\)/, 'the badge stops counting while a dialog or menu is open');
});

test('#3996: while the page polls, the app asks the board nothing extra; otherwise it reads /api/status with the token', () => {
  const refresh = body('private func refreshDockBadge(port: Int)');
  assert.match(refresh, /if let at = lastPageBadgeAt, ProcessInfo\.processInfo\.systemUptime - at < 8 \{ return \}/,
    'the app polls the heaviest route even while the page is already handing it the count');
  assert.match(refresh, /\/api\/status/);
  assert.match(refresh, /x-kosmos-board-token/, 'an enforcing board refuses a request without its token');
  assert.match(refresh, /answered \? Self\.badgeLabel\(fromStatusJSON: data\) : nil/, 'a refused or failed read does not clear the badge');
  assert.match(refresh, /let answered = code == 200 && Self\.readsAsStatus\(data\)/, 'a 200 cut off mid-body skips the three-miss rule');
  // kosmos#10069: logToSystem, which writes the test log too and macOS's log, readable on a person's Mac.
  assert.match(refresh, /logToSystem\("dock badge: \/api\/status " \+ \(code\.map/, 'a missing badge leaves no trace in the log');
  assert.match(refresh, /self\.badgeEverAnswered \|\| code != nil/, 'a board that refuses from the start is never logged');
  assert.match(refresh, /if answered \|\| self\.badgeMisses >= 3 \{ self\.showBadge\(label, asked: asked\) \}/, 'one slow answer blanks the badge');
  const said = body('func pageSaidWaiting(_ body: Any)');
  assert.match(said, /lastPageBadgeAt = ProcessInfo\.processInfo\.systemUptime/);
  assert.match(said, /badgeMisses = 0/, 'misses from before a page stretch add up to a later "three in a row"');
  assert.match(said, /badgeLabel\(fromCount: body\)/, 'the page\'s count is not read by the same rule as the board\'s');
  const show = body('private func showBadge(_ label: String?, asked: Int)');
  assert.match(show, /guard asked >= self\.badgeShown else \{ return \}/, 'an older answer can overwrite a newer one');
  assert.match(show, /DispatchQueue\.main\.async \{/);
  assert.match(show, /let next = allowed \? label : nil\n\s+if NSApp\.dockTile\.badgeLabel != next \{ NSApp\.dockTile\.badgeLabel = next \}/);
});

test('#3996: only the board\'s own page can hand over a count, and the page hands it on every poll', () => {
  assert.match(SRC, /config\.userContentController\.add\(BadgeMessageProxy\(delegate\), name: "kosmosBadge"\)/);
  const at = SRC.indexOf('final class BadgeMessageProxy');
  assert.notEqual(at, -1);
  const proxy = SRC.slice(at, SRC.indexOf('\n}\n', at));
  assert.match(proxy, /weak var owner: AppDelegate\?/, 'the handler holds the app strongly (a cycle)');
  assert.match(proxy, /guard message\.frameInfo\.isMainFrame, let owner else \{ return \}/, 'a subframe could set the badge');
  assert.match(proxy, /owner\.isBoardOrigin\(host: origin\.host, port: origin\.port, scheme: origin\.protocol\)/, 'the origin is not checked');
  const board = body('func isBoardOrigin(host: String, port: Int, scheme: String? = nil) -> Bool');
  assert.match(board, /return host == mine\.host && seen == mine\.port/, 'another local service on another port could set the badge');
  assert.match(board, /let seen = port == 0 \? Self\.defaultPort\(scheme\) : port/, 'a default-port board (port 0 in WebKit) never feeds the badge');
  assert.match(SRC, /badgeOrigin = \("127\.0\.0\.1", resolved\.port\)/, 'the board\'s own origin is not the one allowed');
  assert.match(SRC, /if let last = badgeSettingAnswer, ProcessInfo\.processInfo\.systemUptime - last\.at < 300 \{ done\(last\.allowed\); return \}/, 'the badge setting is asked on every update');
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const tickAt = page.indexOf('async function tick(');
  assert.notEqual(tickAt, -1, 'tick() moved');
  const tick = page.slice(tickAt, page.indexOf('\n}\n', tickAt));
  const counts = tick.indexOf('const c = data.counts');
  const post = tick.indexOf('if (h) h.postMessage(typeof c.waiting === \'number\' ? c.waiting : null);');
  assert.ok(counts !== -1 && post > counts, 'the page does not hand the count over on every poll (inside tick(), after the counts are read)');
});

test('#3996: a macOS badge setting of off would win (a forward check), and the one notification ask keeps the badge', () => {
  const allowed = body('static func badgesAllowed(');
  assert.match(allowed, /let allowed = badgeAllowed\(status: settings\.authorizationStatus, badge: settings\.badgeSetting\)\n/);
  assert.match(allowed, /done\(allowed\)/, 'the answer handed on is not the rule\'s');
  assert.match(allowed, /Bundle\.main\.bundleIdentifier != nil/, 'UNUserNotificationCenter outside a bundle crashes');
  /* #4409: the notification centre's call carries options (`requestAuthorization(options:`); speech recognition's
     `SFSpeechRecognizer.requestAuthorization { }` is the mic button's own ask, made only when the person presses it. */
  /* kosmos#9827: Kosmos now asks, ONCE, in one place: the first time one of its own message notifications is due
     (pageSaidNotice), never at launch. The ask must include .badge: an app that has asked WITHOUT it reads
     badgeSetting .disabled, and badgesAllowed above would then hide the Dock badge this card shows. */
  const asks = SRC.match(/requestAuthorization\(options[^\n]*/g) || [];
  assert.equal(asks.length, 1, 'Kosmos asks for notification permission in more than one place: ' + asks.join(' | '));
  assert.match(asks[0], /\.badge/, 'the notification ask leaves out .badge, which would turn the Dock badge off');
  // kosmos#9827 (Josh 12-05): the one ask lives in askNoticePermissionOnce, used by the message notice path and by the
  // Settings button "Ask macOS now" (the person's own press), still never at launch.
  assert.match(body('func askNoticePermissionOnce('), /requestAuthorization\(options: \[\.alert, \.sound, \.badge\]\)/, 'the one ask moved');
  assert.match(body('func pageSaidNotice('), /self\.askNoticePermissionOnce\(from: "a message"\)/, 'the ask is not in the message notice path');
  assert.doesNotMatch(body('func applicationDidFinishLaunching('), /requestAuthorization/, 'Kosmos asks at launch (a system dialog nobody asked for)');
  assert.match(SRC, /SFSpeechRecognizer\.requestAuthorization \{/, 'control: the one requestAuthorization in the app is speech recognition\'s');
});

test('#3996: the bundle build runs the badge selftest and requires its verdict', () => {
  assert.match(SRC, /--kosmos-app-badge-selftest/);
  assert.match(SRC, /ZERO CLEARS IT/, 'the zero row is gone');
  assert.match(BUILD, /"\$STAGE\/app\/bin\/kosmos-app" --kosmos-app-badge-selftest/, 'the build never runs it');
  assert.match(BUILD, /\*"badge-check: all good"\*\) ;;/, 'the build accepts an exit 0 with no verdict');
});

test('#3996: the board serves the one number the badge shows', () => {
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  // #4025: behind the Settings switch (null when off); the served value is pinned by server.test.js '#4025'.
  assert.match(server, /counts\.waiting = waitingBadgeOn\(badgeSettings\) \? waitingTotal\(counts, rows\) : null;/);
});

test('kosmos#10069: what the Dock carries is written to macOS\'s log once per change, in fixed words and the count', () => {
  const show = body('private func showBadge(');
  const set = show.indexOf('NSApp.dockTile.badgeLabel = next');
  const said = show.indexOf('self.noteBadgeState(Self.badgeStateWords(label: label, allowed: allowed))');
  assert.ok(set > -1 && said > set, 'the state is not logged after the label is set, or not from the label and the setting');
  assert.match(body('private func noteBadgeState('), /if state != badgeStateLogged \{ badgeStateLogged = state; logToSystem\("dock badge: " \+ state\) \}/, 'it is not logged once per change');
  // Review 1: every place that clears the Dock says so, so the log never says "shows N" over an empty Dock.
  const CONN = 'noteBadgeState("no number (this computer connects to agents on another computer)")';
  assert.match(show, /guard self\.computerMode != \.connect else \{ NSApp\.dockTile\.badgeLabel = nil; self\.noteBadgeState\("no number \(this computer connects/, 'the connect guard in showBadge clears the Dock unsaid');
  const clears = SRC.split('NSApp.dockTile.badgeLabel = nil').length - 1;
  assert.equal(SRC.split(CONN).length - 1, clears, 'a place that clears the Dock does not say so in the log (' + clears + ' clears)');
  const words = body('static func badgeStateWords(');
  assert.match(words, /label == "999\+" \|\| \(!label\.isEmpty && label\.allSatisfy\(\{ \$0\.isASCII && \$0\.isNumber \}\)\)/, 'a label that is not a count could reach the log');
  // kosmos#10069: an answer to macOS's question drops the kept one, so the Dock follows it at the next count.
  assert.match(body('func askNoticePermissionOnce('), /self\.noticeAskOpen = false\n\s*Self\.badgeSettingAnswer = nil/);
  // kosmos#10069 again: what macOS answered is logged once per change, in fixed words only.
  assert.match(body('static func badgesAllowed('), /if words != badgeAnswerLogged \{ badgeAnswerLogged = words; logToSystem\("dock badge: macOS says " \+ words\) \}/);
  // The rows that drive it run at bundle build (--kosmos-app-badge-selftest).
  assert.match(SRC, /rule\(\.denied, \.enabled, false, /, 'the selftest has no row for a refusal whose badge setting still reads on');
  assert.match(SRC, /state\("3", false, "hidden, 3 waiting \(notifications or badges are off for Kosmos in System Settings\)"/, 'the selftest has no row for a badge hidden by the setting');
});
