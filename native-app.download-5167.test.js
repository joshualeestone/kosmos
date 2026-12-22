'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #5167: the macOS app saves a download the page asks for. Without this, an `<a download>` click (#4930's
 * attachments, #5165's Files lists over Kosmos+) did nothing in the app's window: WebKit saves nothing
 * without a download delegate.
 *
 * Which downloads are saved, and the file name they get, are pure Swift functions driven by
 * --kosmos-app-mode-selftest at bundle build (its #5167 rows). What no selftest reaches is the WebKit
 * wiring, read here from source: a wrong optional-method signature compiles and is never called, so the
 * selectors are pinned and checked.
 *
 *   node --test native-app.download-5167.test.js
 */
const test = require('node:test');
/* The Allow question's answer decides the download: yes downloads, no cancels. kosmos#8120 lets the no also tell the page
   (`failed`, under the click's own key), in the multi-line form; the decision itself is pinned the same either way. */
const ALLOW_OR_CANCEL = String.raw`mayDownload\(file: [^{}]*?willAsk: (?:asking|\{[^\n]*\})\) \{ \[weak self, weak webView\] yes in[^\n]*\n\s+if !yes \{ self\?\.tellPageKey\(webView, url: \w+, "failed", commits: clickCommits\) \}\n\s+decisionHandler\(yes \? \.download : \.cancel\)\n\s+\}`;
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
function body(sig) {
  const at = SRC.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from main.swift');
  return SRC.slice(at, SRC.indexOf('\n    }\n', at) + 6);
}

test('#5167: the instrument is reading the app', () => {
  assert.ok(SRC.length > 40000, 'main.swift read back only ' + SRC.length + ' bytes');
});

test('#5167: the app delegate is the download delegate', () => {
  assert.match(SRC, /\nfinal class AppDelegate: NSObject, [^{]*\bWKDownloadDelegate\b[^{]*\{/,
    'AppDelegate does not adopt WKDownloadDelegate, so no download has anywhere to go');
});

test('#5167: a same-origin <a download> becomes a download, BEFORE the connect-only link policy', () => {
  const b = body('@objc(webView:decidePolicyForNavigationAction:decisionHandler:)');
  const dl = b.indexOf('navigationAction.shouldPerformDownload');
  const guardAt = b.indexOf('guard computerMode == .connect');
  assert.notEqual(dl, -1, 'the action policy never looks at shouldPerformDownload');
  assert.notEqual(guardAt, -1, 'the connect policy guard moved; re-read this test');
  assert.ok(dl < guardAt, 'the download check sits after the connect guard, so a computer that runs agents never saves one');
  assert.match(b, new RegExp(String.raw`if navigationAction\.shouldPerformDownload, let url = navigationAction\.request\.url,\n\s+isBoardPage\(committedPageURL, board: badgeOrigin\), isSameOriginDownload\(url, page: committedPageURL\) \{\n[\s\S]*?` + ALLOW_OR_CANCEL + String.raw`\n\s+return\n\s+\}`),
    'a download is saved without the board-page and same-origin checks, or they no longer decide it');
});

test('#5167: the response policy saves only board files from a board page, refuses foreign attachments, and otherwise keeps WebKit\'s default', () => {
  const b = body('@objc(webView:decidePolicyForNavigationResponse:decisionHandler:)');
  assert.match(b, /func webView\(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse,\n\s+decisionHandler: @escaping \(WKNavigationResponsePolicy\) -> Void\)/);
  assert.match(b, new RegExp(String.raw`\.trimmingCharacters\(in: \.whitespaces\)\.lowercased\(\) == "attachment" \{\n\s+if isBoardPage\(committedPageURL, board: badgeOrigin\), isSameOriginDownload\(url, page: committedPageURL\) \{\n[\s\S]*?` + ALLOW_OR_CANCEL + String.raw`\n\s+\} else \{[\s\S]*?tellDownloadFailed\([\s\S]*?decisionHandler\(\.cancel\)\n\s+\}\n\s+return`),
    'an attachment is saved without the exact-token, board-page and same-origin checks, or a refused one loads in the window');
  assert.equal((b.match(/decisionHandler\(/g) || []).length, 6, 'the response policy has a path that never answers, or a new one');
  // With no such method WebKit shows what it can and cancels what it cannot; .allow for everything
  // would fail a provisional load (a "cannot show" error reaching handleNavigationFailure) instead.
  assert.match(b, /decisionHandler\(navigationResponse\.canShowMIMEType \? \.allow : \.cancel\)\n\s+\}$/,
    'the default is no longer WebKit\'s own (show what it can, cancel what it cannot)');
});

test('#5167: the origin a download must share is the COMMITTED page, set on every main-frame commit', () => {
  assert.match(SRC, /\n    fileprivate var committedPageURL: URL\?\n/);
  assert.match(body('func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!)'), /committedPageURL = webView\.backForwardList\.currentItem\?\.url/,
    'nothing records the committed page, so every download is refused (or a stale origin is trusted)');
  assert.equal((SRC.match(/(?<!d\.)committedPageURL = (?!nil)/g) || []).length, 1, 'something other than a main-frame commit sets the committed page');
  assert.match(body('private func switchToConnect(home: String)'), /committedPageURL = nil/, 'a computer switched to connect keeps judging downloads against its old board page');
  assert.match(body('func webViewWebContentProcessDidTerminate(_ webView: WKWebView)'), /committedPageURL = nil/, 'a crashed page is still treated as on screen');
});

test('#5167: a download\'s redirect to another origin is refused (pinned selector)', () => {
  const b = body('@objc(download:willPerformHTTPRedirection:newRequest:decisionHandler:)');
  assert.match(b, /if let to = request\.url, isSameOriginDownload\(to, page: download\.originalRequest\?\.url\) \{\n\s+decisionHandler\(\.allow\)\n\s+\} else \{[^}]*decisionHandler\(\.cancel\)/);
});

test('#5167: a saved file is marked as downloaded, so Gatekeeper checks it when opened', () => {
  const b = body('@objc(downloadDidFinish:)');
  assert.match(b, /values\.quarantineProperties = \[kLSQuarantineAgentNameKey as String: "Kosmos",\n\s+kLSQuarantineTypeKey as String: kLSQuarantineTypeWebDownload as String\]/);
  assert.match(b, /try marked\.setResourceValues\(values\)/);
});

test('#5167: two downloads of the same name at once never get the same destination', () => {
  const b = body('func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,');
  assert.match(b, /let taken = Set\(downloadsInFlight\.values\.map/);
  assert.match(b, /attributesOfItem\(atPath: \$0\.path\)\) != nil \|\| taken\.contains\(/);
});

test('#5167: both ways a navigation becomes a download hand it to this delegate (pinned selectors)', () => {
  for (const sel of ['webView:navigationAction:didBecomeDownload:', 'webView:navigationResponse:didBecomeDownload:']) {
    assert.match(body('@objc(' + sel + ')'), /download\.delegate = self/, sel + ' does not take the download');
  }
});

test('#5167: the destination is Downloads through downloadDestination, never replacing a file', () => {
  const b = body('func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,');
  assert.match(b, /FileManager\.default\.urls\(for: \.downloadsDirectory, in: \.userDomainMask\)/);
  // kosmos#7952: 9 with the refused (401/403) answer, said even on a Files list, and the busy (429) one; #5167 (11-18): 10 with the chosen place.
  assert.equal((b.match(/completionHandler\(/g) || []).length, 10, 'a destination path that never answers WebKit leaves the download hanging');
  assert.doesNotMatch(b, /logLine\([^\n]*dest\.path/, 'the log line carries the full path, home folder and user name included');
});

test('#5167: the end of a download is pinned and told to the Dock', () => {
  assert.match(body('@objc(downloadDidFinish:)'), /com\.apple\.DownloadFileFinished/);
  assert.match(SRC, /@objc\(download:didFailWithError:resumeData:\)\n\s+func download\(_ download: WKDownload, didFailWithError error: Error, resumeData: Data\?\)/);
});

test('#5167: the selftest runs the download rows and counts them', () => {
  const st = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-mode-selftest")'));
  assert.match(st, /isSameOriginDownload\(/, 'the mode selftest no longer drives isSameOriginDownload');
  assert.match(st, /downloadDestination\(dir: dir, suggested: suggested\)/, 'the mode selftest no longer drives downloadDestination');
  const dl = (st.slice(0, st.indexOf('let expected')).match(/\n    dl\(/g) || []).length;
  const dest = (st.slice(0, st.indexOf('let expected')).match(/\n    dest\(/g) || []).length;
  assert.equal(dl + dest, 29, 'the #5167 rows changed; update the expected count with them');
  assert.match(st, /let expected = 375\b/);   // kosmos#11750: +7 (the stall rows); kosmos#10448: +11 (what another computer's page is told); kosmos#10049: +28 (this computer's hosts, local loads, the window rules); kosmos#9093: +9 (replacedSinceLaunch, the real-file rows, the restart words)
  // kosmos#8125: +3 (quitMissesAfter); kosmos#8118: +61 (computerToRemember, rememberableHost, reopenAnswerKeeps, reopenMissesForget, reopenMissesAfter, reopenRetryAllowed, quitKeeps, reopenStep); kosmos#5167 (11-06): +6 (the failure reason rows); kosmos#7952: +12 (download-folder says rows, isFolderDownload rows, downloadAskedByPage rows, the marked request)
  // kosmos#5167 (2026-10-27): +9 refusalShouldShow rows; kosmos#6589: +14 tls-pin rows; #6585: +10 switchGoesHome rows; #5896: +14 config rows; #6411: +42 own-board, own-settings, address, board-start retry and advice-origin rows; #6358: +27 (sign-in-again, log redaction, sign-in-again page, decision)
});

const BUILD = fs.readFileSync(path.join(__dirname, 'tools', 'build-kosmos-bundle.sh'), 'utf8');

test('#5167: the live download selftest exists, measures the dangerous answers, and the bundle build runs it', () => {
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'),
    SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-filepanel-selftest")'));
  assert.ok(hatch.length > 1000, 'the --kosmos-app-download-selftest hatch is gone');
  assert.match(hatch, /AppDelegate\.downloadsDirOverride = dl/, 'the selftest would write into the real Downloads');
  assert.match(hatch, /d\.webView = web/, 'the hatch does not wire webView as the app does; a provisional failure would crash it');
  for (const row of ['A REDIRECT TO ANOTHER ORIGIN SAVES NOTHING', 'a download link to another origin saves nothing',
    'AN ATTACHMENT FROM ANOTHER ORIGIN SAVES NOTHING', 'a saved file carries THIS APP', 'a same-origin <a download> is saved']) {
    assert.ok(hatch.includes('"' + row), 'the selftest no longer checks: ' + row);
  }
  assert.match(hatch, /let expected = 74[^\n]*\n\s+if ran != expected \{/, 'the live selftest no longer counts its rows, so a dropped row still prints all good');
  assert.match(hatch, /d\.badgeOrigin = \("127\.0\.0\.1", Int\(p\)\)/, 'the selftest page is not the board, so every download would be refused');
  assert.match(hatch, /AppDelegate\.downloadAlertPresenter = \{ told\.append\(\$0\) \}/, 'the selftest would put up a real alert nobody can press');
  assert.match(SRC, /static var downloadsDirOverride: URL\?/);
  assert.equal((SRC.match(/downloadsDirOverride = /g) || []).length, 1, 'something outside the selftest redirects downloads');
  assert.match(BUILD, /"\$STAGE\/app\/bin\/kosmos-app" --kosmos-app-download-selftest/, 'the bundle build does not run the download selftest');
  const gate = BUILD.slice(BUILD.indexOf('--kosmos-app-download-selftest'));
  assert.ok(gate.indexOf('*"download selftest TIMED OUT"*') < gate.indexOf('*"download-check: all good"*'),
    'a timeout must be read before any verdict, or a hang is judged on partial output');
});

test('#5167 review 5: refused downloads stay out of the window, quarantine records hold no token, connect forgets the board', () => {
  const act = body('@objc(webView:decidePolicyForNavigationAction:decisionHandler:)');
  assert.match(act, /if navigationAction\.shouldPerformDownload \{\n[\s\S]*?tellDownloadFailed\([\s\S]*?\n\s+\}\n\s+decisionHandler\(\.cancel\)\n\s+return\n\s+\}/,
    'a download this app will not save falls through to .allow and loads in the window');
  const fin = body('@objc(downloadDidFinish:)');
  assert.doesNotMatch(fin, /kLSQuarantine(Data|Origin)URLKey/, 'the quarantine mark carries an address, which can carry the board token');
  assert.match(body('private func switchToConnect(home: String)'), /badgeOrigin = nil/, 'a computer switched to connect still treats its old board as one');
  assert.match(BUILD.slice(BUILD.indexOf('--kosmos-app-download-selftest')),
    /\*"rows ran, so this proved nothing"\*\)[\s\S]*?\*"download-check: all good"\*\)[\s\S]*?\*"download-check:"\*\)/,
    'a short run is read as a product verdict');
});

test('kosmos#8120: a Kosmos+ computer\'s own download keeps its Allow decision: no cancels, and is told to the page as failed', () => {
  const b = body('@objc(webView:decidePolicyForNavigationAction:decisionHandler:)');
  assert.match(b, /let asked = navigationAction\.request\n\s+mayDownload\(file: nil, willAsk: asking\) \{ \[weak self, weak webView\] yes in\n\s+decisionHandler\(\.cancel\)\n\s+if !yes \{ self\?\.tellPageKey\(webView, url: keyed, "failed", commits: clickCommits\) \}\n\s+guard yes, let self, let webView else \{ return \}/,
    'the Kosmos+ download path no longer cancels WebKit\'s own and starts only on Allow, or a Don\'t Allow is not told to the page');
  assert.match(b, /let keyed = navigationAction\.sourceFrame\.isMainFrame \? navigationAction\.request\.url : nil/,
    'a frame inside the page can answer the page\'s download click');
});

test('kosmos#8120: the response paths tell the page their refusals, and a frame cannot end the page\'s click', () => {
  const a = body('@objc(webView:decidePolicyForNavigationAction:decisionHandler:)');
  assert.match(a, /refused a download that is not from this board"\)\n\s+tellPageKey\(webView, url: navigationAction\.sourceFrame\.isMainFrame \? navigationAction\.request\.url : nil, "failed"\)/,
    'a refused download is not told to the page, or a frame inside the page can end its click');
  const r = body('@objc(webView:decidePolicyForNavigationResponse:decisionHandler:)');
  assert.match(r, /refused an attachment that is not from this board"\)\n\s+tellPageKey\(webView, url: url, "failed"\)/, 'a refused attachment is not told to the page');
  assert.match(r, /willAsk: \{ \[weak self, weak webView\] in self\?\.tellPageKey\(webView, url: url, "asking", commits: clickCommits\) \}/, 'the response path tells asking other than when the question is up');
});

test('#5167 review 6: a board file the window cannot show is saved; an unmarkable one is kept and said', () => {
  const b = body('@objc(webView:decidePolicyForNavigationResponse:decisionHandler:)');
  assert.match(b, new RegExp(String.raw`if !navigationResponse\.canShowMIMEType, let url = navigationResponse\.response\.url,\n\s+isBoardPage\(committedPageURL, board: badgeOrigin\), isSameOriginDownload\(url, page: committedPageURL\) \{\n[\s\S]*?` + ALLOW_OR_CANCEL + String.raw``),
    'a board file the window cannot show is cancelled with nothing said');
  assert.match(b, /String\(disposition\[\.\.<\(disposition\.firstIndex\(of: ";"\) \?\? disposition\.endIndex\)\]\)/, 'the attachment token is not read up to the first ;');
  const fin = body('@objc(downloadDidFinish:)');
  assert.doesNotMatch(fin, /removeItem/, 'a finished download is deleted when it cannot be marked');
  assert.match(fin, /could not be marked as downloaded, so macOS will not check it/);
});

test('#5167 review 7: Kosmos+ service sites are not boards; the unmarked-file message has its own title', () => {
  assert.match(body('func isBoardPage(_ page: URL?, board: (host: String, port: Int)?) -> Bool {'),
    /return !kosmosPlusReservedLabels\.contains\(label\)/, 'a Kosmos+ service site can save files');
  const reserved = (SRC.match(/\nlet kosmosPlusReservedLabels: Set<String> = \[([\s\S]*?)\n\]/) || [])[1] || '';
  for (const n of ['login', 'community', 'www', 'coordinator', 'api', 'status', 'docs', 'relay']) {
    assert.ok(reserved.includes('"' + n + '"'), n + ' is missing from the copy of the coordinator\'s RESERVED_NAMES');
  }
  assert.equal((reserved.match(/"[a-z0-9-]+"/g) || []).length, 45, 'the copy of RESERVED_NAMES changed size (this checks the count and eight names, not every name); re-copy it from kosmos-relay coordinator/src/signin.rs and re-diff');
  assert.match(SRC, /private func tellDownloadFailed\(_ detail: String, title: String\? = nil, refusal: Bool = false, always: Bool = false\)/);
  assert.match(body('@objc(downloadDidFinish:)'), /title: "Kosmos saved that file without its download mark"/,
    'a kept file is reported under a title saying it was not saved');
});

test('#5167 review 11: a run where nothing saves is judged, not timed out (the watchdog sits above the worst case, the gate above the watchdog)', () => {
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'));
  const watchdog = Number((hatch.match(/asyncAfter\(deadline: \.now\(\) \+ (\d+)\) \{\n[^\n]*\n\s+print\("download selftest TIMED OUT"\)/) || [])[1]);
  const alarm = Number((BUILD.match(/alarm (\d+); exec @ARGV; exit 127' "\$STAGE\/app\/bin\/kosmos-app" --kosmos-app-download-selftest/) || [])[1]);
  assert.ok(watchdog >= 300, 'the watchdog (' + watchdog + 's) is too close to a nothing-saves run (measured 146s; 213s on 11-21 with kosmos#8879\'s refused-folder waits also run out), so a total break can read as a timeout');
  assert.ok(alarm >= watchdog + 20, 'the gate\'s alarm (' + alarm + 's) does not sit above the hatch\'s own watchdog (' + watchdog + 's)');
  assert.match(hatch, /wait\(expect == nil \? 20 : 50\)/);
});

test('#5167 review 12: a foreign file the window cannot show is refused and said; an early stop is not blamed on a cause', () => {
  const b = body('@objc(webView:decidePolicyForNavigationResponse:decisionHandler:)');
  assert.match(b, /if !navigationResponse\.canShowMIMEType \{\n[^\n]*\n[^\n]*\n\s+if committedPageURL != nil \{ tellDownloadFailed\(isBoardPage[^\n]*\n[^\n]*not opened or saved\."\n[^\n]*not opened or saved\.", refusal: true\)/,
    'a foreign file the window cannot show is cancelled with nothing said, or said as a failure');
  assert.match(body('@objc(download:didFailWithError:resumeData:)'), /tellDownloadFailed\("The download stopped before it began, so nothing was saved\.", refusal: true\)/,
    'an early stop is said with a cause it may not have, or as a failure rather than a refusal');
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'));
  assert.ok(hatch.includes('"A FRAME LOADING AN ATTACHMENT SAVES NOTHING') && hatch.includes('"A FILE FROM ANOTHER ORIGIN THE WINDOW CANNOT SHOW IS NOT SAVED'));
});

test('#5167 review 13: response refusals name their cause', () => {
  const b = body('@objc(webView:decidePolicyForNavigationResponse:decisionHandler:)');
  assert.equal((b.match(/tellDownloadFailed\(isBoardPage\(committedPageURL, board: badgeOrigin\)\n\s+\? /g) || []).length, 2,
    'a response refusal blames the file when the page is the cause');
});

test('#5167 review 14: the board downloads are saved from is set only where the board is chosen, cleared on connect', () => {
  const sets = SRC.match(/\n[^\n]*\bbadgeOrigin = [^\n]*/g) || [];
  // kosmos#10049: +3, all inside the local-load selftest (its board, no board, its board again), counted there so they cannot hide a third.
  const ll = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-localload-selftest")'),
    SRC.indexOf('final class PageProbeMessageProxy'));
  // kosmos#8909 (redo): +1, the page probe names its board as loadBoard does, before its first load.
  const probe = SRC.slice(SRC.indexOf('func runPageProbe('), SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'));
  assert.equal((probe.match(/\n[^\n]*\bbadgeOrigin = [^\n]*/g) || []).length, 1, 'the page probe sets its board a different number of times');
  assert.match(probe, /\n    d\.badgeOrigin = board\n/, 'the page probe sets its board somewhere other than before its first load');
  assert.equal((ll.match(/\n[^\n]*\bbadgeOrigin = [^\n]*/g) || []).length, 3, 'the local-load selftest sets its board a different number of times');
  assert.equal(sets.length, 8, 'badgeOrigin (the board downloads are saved from) is now set somewhere else: ' + sets.join(' | '));
  assert.match(SRC, /badgeOrigin = \("127\.0\.0\.1", resolved\.port\)/);
  assert.match(SRC, /d\.badgeOrigin = \("127\.0\.0\.1", Int\(p\)\)/);
  assert.match(SRC, /\/\/\/ #5167: PURE, for --kosmos-app-mode-selftest\. Whether the page on screen is a board[^\n]*\n(\/\/\/[^\n]*\n)*func isBoardPage\(/,
    'isBoardPage lost its doc comment');
});

test('#5167 review 16: every early exit of the live selftest cleans up', () => {
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'),
    SRC.indexOf('// kosmos#1032: the + button opens a file picker'));
  const exits = hatch.split('exit(1)').length - 1;
  const cleaned = (hatch.match(/try\? FileManager\.default\.removeItem\(at: dl\)\n\s+print\([^\n]*\); exit\(1\)/g) || []).length;
  assert.equal(cleaned, 4, 'an early exit of the live selftest leaves its temporary folder behind');
  assert.ok(exits >= 4);
});

test('#5167 review 26: the "already said" record is weak, so a later download at a reused address never inherits it', () => {
  assert.match(SRC, /private let downloadsTold = NSHashTable<WKDownload>\.weakObjects\(\)/);
  assert.doesNotMatch(SRC, /downloadsTold[^\n]*ObjectIdentifier/);
});

test('#5167 review 29: a sign-in page is not saved as the file; a 4xx over Kosmos+ is said by the page, not twice; Reload asks again', () => {
  const b = body('func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,');
  assert.match(b, /if response\.mimeType\?\.lowercased\(\) == "text\/html", !wantsPage \{/, 'an expired sign-in\'s page is saved under the file\'s name');
  assert.match(b, /if pageSaysDownloadRefusal\(http\.url \?\? download\.originalRequest\?\.url\) \{\n\s+completionHandler\(nil\)/,
    'a Files-list refusal is said twice (the page says it), or an attachment\'s by nobody');
  assert.match(body('@objc func reloadBoard(_ sender: Any?) {'), /refusedDownloadHosts = \[\]/, 'a mistaken Don\'t Allow can only be undone by quitting');
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'));
  assert.ok(hatch.includes('nor a sign-in page answered for a .pptx'));
});

/* #5167, cut to the core (Baron's review on PR #5263): what the four real defects need, and nothing the loop added on
   top of it. Each test reads the shipped Swift. */
test('#5167 core: a Kosmos+ computer is asked once per run before it saves (round 17), modally, and Return never grants it (round 23)', () => {
  const b = body('fileprivate func mayDownload(file: String? = nil, willAsk: (() -> Void)? = nil, _ then: @escaping (Bool) -> Void) {');
  assert.match(b, /isKosmosPlusURL\(page\)/, 'only a Kosmos+ computer is asked; this computer\'s board is not');
  assert.match(b, /allowedDownloadHosts\.contains\(host\)/);
  assert.match(b, /refusedDownloadHosts\.contains\(host\)/);
  assert.match(b, /alert\.runModal\(\)/, 'the question must be modal: a dropped sheet would leave downloads waiting for good');
  assert.doesNotMatch(b, /beginSheetModal/);
  assert.match(b, /allow\.keyEquivalent = ""/, 'Return could answer Allow');
  assert.match(b, /refuse\.keyEquivalent = "\\r"/, 'Return does not answer Don\'t Allow');
  assert.doesNotMatch(SRC, /UserDefaults[^\n]*allowedDownloadHosts/, 'an Allow outlives the run: a later holder of the name would inherit it');
});

test('#5167 core: the board\'s 204/205 refusal is never saved as an empty file (round 31), and says nothing (the page says why)', () => {
  const b = body('func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,');
  const at = b.indexOf('http.statusCode == 204 || http.statusCode == 205');
  assert.notEqual(at, -1, 'the 204/205 rule is gone');
  const arm = b.slice(at, b.indexOf('return', at));
  assert.match(arm, /completionHandler\(nil\)/);
  assert.doesNotMatch(arm, /tellDownloadFailed/);
});

test('#5167 core: a policy refusal is SAID (2026-10-27: logged-only read as nothing happening), never over another or as a repeat; a real failure is one modal alert; the queueing machinery is gone', () => {
  const t = body('private func tellDownloadFailed(_ detail: String, title: String? = nil, refusal: Bool = false, always: Bool = false) {');
  assert.match(t, /if refusal \{\n\s+logLine\([^\n]*\)\n\s+AppDelegate\.refusalRequestedForSelftest\?\(detail\)\n\s+if refusalsShown\.commit != pageCommits \{ refusalsShown = \(pageCommits, \[:\]\) \}\n\s+guard refusalShouldShow\(up: alertsOnScreen > 0, asking: !downloadAsks\.isEmpty, lastAt: refusalLastAt, now: Date\(\),\n\s+window: AppDelegate\.refusalRepeatSeconds,\n\s+shownThisPage: refusalsShown\.by\[detail, default: 0\], perPage: AppDelegate\.refusalsPerPage\) else \{ return \}\n\s+refusalsShown\.by\[detail, default: 0\] \+= 1\n\s+\}/,
    'a refusal is no longer logged, or is said without the alert, Allow-question, window and per-page guard');
  // Review 1: the window holds for ANY refusal, so two alternating sentences cannot put one up after every OK.
  const pure = SRC.slice(SRC.indexOf('func refusalShouldShow('), SRC.indexOf('\n}\n', SRC.indexOf('func refusalShouldShow(')));
  assert.doesNotMatch(pure, /detail/, 'the window is keyed on the sentence again: a page alternating two refusals traps the person');
  assert.match(t, /\n\s+alertsOnScreen \+= 1   \/\//, 'the alert count is raised late (or not for every alert), so a refusal or the question can open over it');
  assert.match(t, /alert\.runModal\(\)\n\s+alertsOnScreen -= 1\n\s+if refusal \{ refusalLastAt = Date\(\) \}/,
    'the alert count is not lowered after the OK, or the window does not count from it');
  assert.match(t, /refusal \? "Kosmos did not save that file" : "Kosmos could not save that file"/, 'a refusal and a failure carry the same title');
  assert.match(t, /alert\.runModal\(\)/);
  assert.doesNotMatch(t, /beginSheetModal/, 'a sheet over a sheet can be dropped (#2807)');
  for (const gone of ['savesByHost', 'downloadQuietSeconds', 'downloadAlertsUp', 'pendingDownloadFailures', 'quietToldThisPage',
    'summaryToldForPage', 'schedulePendingSay', 'frontSince']) {
    assert.doesNotMatch(SRC, new RegExp('\\b' + gone + '\\b'), gone + ' is back: the cut machinery generated findings by construction');
  }
});

test('#5167 core: a page that is not a board cannot save (round 3), and the refusal is said as a refusal', () => {
  const nav = SRC.slice(SRC.indexOf('if navigationAction.shouldPerformDownload, let url = navigationAction.request.url,'));
  assert.match(nav.slice(0, 400), /isBoardPage\(committedPageURL, board: badgeOrigin\), isSameOriginDownload\(url, page: committedPageURL\)/);
  // kosmos#7952: the refusal branch's own cancel (the saved branch above it now cancels too, before it starts the download itself).
  const at = nav.indexOf('if navigationAction.shouldPerformDownload {');
  const refuse = nav.slice(at, nav.indexOf('decisionHandler(.cancel)', at));
  assert.match(refuse, /refusal: true/, 'a not-a-board refusal is said as a failure, or not at all');
});

test('#5167 core: a dangling symlink at the destination is taken, never written through', () => {
  assert.match(body('func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,'),
    /FileManager\.default\.attributesOfItem\(atPath: \$0\.path\)/);
});

test('#5167 core: an Allow counts only for the page that asked (a commit during the question voids an Allow, never a Don\'t Allow); the question waits a turn', () => {
  const b = body('fileprivate func mayDownload(file: String? = nil, willAsk: (() -> Void)? = nil, _ then: @escaping (Bool) -> Void) {');
  // kosmos#8121 review 3: the count is taken before the account list is read for the offer, so a commit then voids too.
  assert.match(b, /let commitsBefore = pageCommits\n\s+\/\* kosmos#8121 review 3: Always Allow is offered only/, 'the commit count is not taken when the question is asked');
  assert.match(b, /\n\s+decideOffer \{ offered in DispatchQueue\.main\.async \{ ask\(offered\) \} \}\n\s+\}$/, 'the question runs inside WebKit\'s policy callback');
  // Review 1 of the 2026-10-27 change: never over a refusal alert, where a Return meant as its OK would answer Don't Allow.
  assert.match(b, /func ask\(_ offersAlways: Bool\) \{\n\s+if alertsOnScreen > 0 \{ DispatchQueue\.main\.asyncAfter\(deadline: \.now\(\) \+ 0\.25\) \{ ask\(offersAlways\) \}; return \}/,
    'the Allow question can open over a download alert (a refusal or a failure)');
  assert.match(b, /if asked, committedPageURL\?\.host\?\.lowercased\(\) != host \|\| pageCommits != commitsBefore \{/,
    'a page change voids Don\'t Allow too (a reloading page could ask again and again), or no longer voids an Allow');
  assert.match(body('func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {'), /pageCommits \+= 1/);
});

test('#5167 (2026-10-27): every policy refusal is said, and a computer the person did not allow says how to be asked again', () => {
  assert.doesNotMatch(SRC, /quiet: true\)/, 'a refusal is logged only again: to the person that is "nothing happens"');
  assert.equal((SRC.match(/refusal: true\)/g) || []).length, 6, 'a refusal call site was added or lost; re-read each one');
  const ask = body('fileprivate func mayDownload(file: String? = nil, willAsk: (() -> Void)? = nil, _ then: @escaping (Bool) -> Void) {');
  assert.match(ask, /if refusedDownloadHosts\.contains\(host\) \{\n[^\n]*logLine[^\n]*\n\s+tellDownloadFailed\("Downloads from \\\(host\) are off until you choose View > Reload, which asks again\.", refusal: true\)\n\s+then\(false\); return/,
    'a download from a computer the person said Do not Allow to is refused with nothing on screen');
});

test('kosmos#7952 review 1: only a download the board page itself asked for is marked same-origin', () => {
  const nav = SRC.slice(SRC.indexOf('if navigationAction.shouldPerformDownload, let url = navigationAction.request.url,'));
  const branch = nav.slice(0, nav.indexOf('if navigationAction.shouldPerformDownload {'));
  assert.match(branch, /let source = navigationAction\.sourceFrame\n/, 'the page check reads some frame other than the one that ASKED (the source frame)');
  assert.match(branch, /let overKosmosPlus = \(committedPageURL\.map\(isKosmosPlusURL\) \?\? false\) \|\| AppDelegate\.markBoardDownloadsForSelftest\n/, 'the mark is no longer kept to a Kosmos+ computer\'s page');
  // Set only by the download selftest's own mark() arm, inside that hatch (review 5: the count alone did not say where).
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'),
    SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-filepanel-selftest")'));
  assert.equal((SRC.match(/markBoardDownloadsForSelftest = /g) || []).length, 2, 'the switch is set somewhere new (expected: its declaration and the selftest arm)');
  assert.match(hatch, /func mark\(_ on: Bool, then: @escaping \(\) -> Void\) \{ AppDelegate\.markBoardDownloadsForSelftest = on; then\(\) \}/, 'the selftest no longer sets the switch itself');
  assert.match(SRC, /static var markBoardDownloadsForSelftest = false\n/, 'the switch is on by default');
  assert.match(branch, /let byPage = overKosmosPlus && source\.isMainFrame\n\s+&& downloadAskedByPage\(frameIsMain: true, frameProtocol: source\.securityOrigin\.protocol,/, 'a frame inside the page is no longer refused on being a frame alone');
  const guard = branch.indexOf('guard byPage else');
  assert.ok(guard > 0, 'the marked download is no longer behind the page check');
  const starts = SRC.split('startDownload(using:').length - 1;
  /* #5167 (11-18): the second is the save to a place the person chose after macOS refused Downloads. It asks again for
     the request of a download that already passed every check: it is reached only from the failure of one that had
     been given a Downloads path (decideDestination's last step), and decideDestination checks its answer again. */
  assert.equal(starts, 2, 'a third place starts a download itself, outside the page check');
  const offerAt = SRC.indexOf('private func offerSaveElsewhere(');
  const secondAt = SRC.indexOf('startDownload(using:', SRC.indexOf('startDownload(using:') + 1);
  assert.ok(secondAt > offerAt && secondAt < SRC.indexOf('\n    }\n', offerAt), 'the second start is not the chosen-place restart');
  /* kosmos#9093: reached from two places, the Save panel question and the restart question's "Choose Where to Save...",
     and both only with a request from saveElsewhereRequest (the #5167 GET, same-page, main-frame, same-origin guard). */
  assert.equal((SRC.match(/offerSaveElsewhere\(error,/g) || []).length, 2, 'the chosen-place restart is reached from somewhere new');
  assert.equal((SRC.match(/saveElsewhereRequest\(download, dest: dest, begunOn: begunOn\)/g) || []).length, 2, 'a caller of offerSaveElsewhere skips the shared guard');
  // Review 1: a restarted download's own failure is never asked about again (its place is not Downloads).
  const fail = SRC.slice(SRC.indexOf('@objc(download:didFailWithError:resumeData:)'));
  assert.ok(fail.indexOf('} else if downloadsRestarted.contains(download) {') < fail.indexOf('downloadRefusedByMacOS(error)'),
    'a restarted download that fails is asked about again, as if it were Downloads');
  // kosmos#9093: the same limits, now in saveElsewhereRequest (pinned line by line in the #5167 (11-18) test), and the
  // Save panel branch takes its request only from there, with no other alert up.
  assert.match(SRC, /\} else if downloadRefusedByMacOS\(error\), alertsOnScreen == 0,\n\s+let again = saveElsewhereRequest\(download, dest: dest, begunOn: begunOn\) \{/,
    'the restart is no longer limited to a GET the page\'s main frame began, already given a Downloads path, on the page it began on');
  assert.match(body('private func saveElsewhereRequest('), /guard let dest, let request = download\.originalRequest, let webView = download\.webView,/,
    'the shared guard no longer needs a Downloads path (dest) and the original request');
  // Review 5: on a Kosmos+ page the restart is marked same-origin (the tunnel refuses an unmarked download) and is then one of
  // downloadsStartedHere, as kosmos#7952's marked starts are; on this computer's own board it is neither.
  const restartSrc = SRC.slice(SRC.indexOf('private func offerSaveElsewhere('), SRC.indexOf('@objc(download:didFailWithError:resumeData:)'));
  assert.match(restartSrc, /let overKosmosPlus = \(self\.committedPageURL\.map\(isKosmosPlusURL\) \?\? false\) \|\| AppDelegate\.markBoardDownloadsForSelftest\n/);
  assert.match(restartSrc, /webView\.startDownload\(using: overKosmosPlus \? sameOriginDownloadRequest\(request\) : request\)/);
  assert.match(restartSrc, /if overKosmosPlus \{ self\.downloadsStartedHere\.add\(dl\) \}/, 'a restart joins downloadsStartedHere unmarked, or a marked one does not');
  const start = branch.indexOf('startDownload(using: request)');
  const mark = branch.indexOf('sameOriginDownloadRequest(asked)');
  assert.ok(start > guard && mark > guard, 'the request is marked or started before the page check');
  const marks = SRC.split('sameOriginDownloadRequest(').length - 1;
  // #5167 (11-18) review 5: +1, the chosen-place restart on a Kosmos+ page (a board download that passed the checks).
  assert.equal(marks, 4, 'the mark is made somewhere else too (expected: its definition, this branch, its selftest row, the chosen-place restart)');
});

test('kosmos#8121 review 5: only a Don\'t Allow the person pressed forgets an always-allowed computer, never an Allow voided by a page change', () => {
  const b = body('fileprivate func mayDownload(file: String? = nil, willAsk: (() -> Void)? = nil, _ then: @escaping (Bool) -> Void) {');
  assert.match(b, /if personSaid && self\.alwaysAllowedHosts\.contains\(host\) \{ self\.forgetKept\(host\) \}/, 'a refusal forgets a kept computer whoever gave it');
  assert.match(b, /let answer: \(Bool\) -> Void = \{ yes in answerKept\(yes, false, false\) \}/, 'the void path counts as the person\'s answer');
  // Every other answer is the person's: exactly the two calls that pass true.
  assert.equal((b.match(/answerKept\([^)]*, true\)/g) || []).length, 2, 'an answerKept call that is not the person\'s answer, or one missing');
  // The void path still goes through answer(false), never through answerKept with the person's flag.
  assert.match(b, /if asked, committedPageURL\?\.host\?\.lowercased\(\) != host \|\| pageCommits != commitsBefore \{\n[^\n]*\n\s+answer\(false\)/);
});

/* #5167 (11-18): the operator's laptop said "Cannot create file: Operation not permitted": macOS refused the write to
   Downloads. The live selftest measures the question and the save to a chosen place (a read-only folder gives EACCES);
   these pin the wiring a selftest seam stands in for. */
test('#5167 (11-18): a download macOS refused in Downloads asks where else to save, not only says it failed', () => {
  const fail = body('@objc(download:didFailWithError:resumeData:)');
  const at = fail.indexOf('downloadRefusedByMacOS(error)');
  assert.ok(at > 0, 'the failure path no longer tells a refusal by macOS apart');
  assert.ok(at < fail.lastIndexOf('tellDownloadFailed("The file could not be saved to Downloads'),
    'the refusal by macOS is checked after the plain failure alert, so it is never reached');
  assert.match(fail, /offerSaveElsewhere\(error, request: again\.request, webView: again\.webView, name: again\.name\)/);
  // The #5167 reviews 2, 3 and 6, now in one place (kosmos#9093): a GET, on the page it began on, its main frame, same-origin.
  const guard = body('private func saveElsewhereRequest(');
  for (const need of ['(request.httpMethod ?? "GET") == "GET"', 'begunOn == pageCommits', 'downloadsFromMainFrame.contains(download)',
    'isBoardPage(committedPageURL, board: badgeOrigin)', 'isSameOriginDownload(asked, page: committedPageURL)']) {
    assert.ok(guard.includes(need), 'the shared guard lost: ' + need);
  }
});

test('#5167 (11-18): the restarted download is this app\'s, has this delegate, and goes where the person chose', () => {
  const offer = body('private func offerSaveElsewhere(');
  assert.match(offer, /webView\.startDownload\(using: overKosmosPlus \? sameOriginDownloadRequest\(request\) : request\) \{ dl in\s*\n\s*self\.saveElsewhereChoices\.setObject\(chosen as NSURL, forKey: dl\)\s*\n\s*self\.downloadsRestarted\.add\(dl\)/);
  assert.match(offer, /dl\.delegate = self; self\.noteDownload\(dl, fresh: true, mainFrame: false\)/, 'the restart answers the page\'s click, whose words say Downloads');
  // Review 1: a page that changed while the person chose voids the restart (as kosmos#7952 voids an allowed start).
  assert.match(offer, /let commits = pageCommits, page = committedPageURL[\s\S]*guard self\.pageCommits == commits, self\.committedPageURL == page else/);
  // Review 1: weak keys, so a later download at the same address never inherits a chosen place.
  assert.match(SRC, /private let saveElsewhereChoices = NSMapTable<WKDownload, NSURL>\.weakToStrongObjects\(\)/);
  assert.match(offer, /NSSavePanel\(\)/, 'no Save panel: the person has no way to pick a place macOS lets the app write to');
  const decide = SRC.slice(SRC.indexOf('decideDestinationUsing response: URLResponse'), SRC.indexOf('func downloadDidFinish'));
  // Review 1: taken before any check, so a restarted download that stops at one leaves nothing behind.
  const taken = decide.indexOf('saveElsewhereChoices.removeObject(forKey: download)');
  assert.ok(taken > 0 && taken < decide.indexOf('guard let dir'), 'the chosen place is not taken before the checks that can stop the download');
  const chosen = decide.indexOf('if let chosen = chosenPlace');
  assert.ok(chosen > decide.indexOf('!(200..<300).contains(http.statusCode)') && chosen > decide.indexOf('"text/html"'),
    'the chosen place is used before the response checks, so an error page or a sign-in page could be saved there');
  assert.match(decide.slice(chosen), /downloadDestination\(dir: chosen\.deletingLastPathComponent\(\)/, 'a chosen name already taken would be written over');
});

test('kosmos#8879: the refused-folder waits end by a clock, and one that runs out says so without taking the build\'s verdict', () => {
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'),
    SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-filepanel-selftest")'));
  assert.ok(hatch.length > 1000, 'the --kosmos-app-download-selftest hatch is gone');
  assert.match(hatch, /let refusedWaitSeconds = (\d+(\.\d+)?)/, 'the refused-folder waits have a time bound');
  assert.match(hatch, /func now8879\(\) -> TimeInterval \{ ProcessInfo\.processInfo\.systemUptime \}/, 'the bound reads the uptime clock, not the wall clock');
  for (const fn of ['whenAsked', 'whenDenied']) {
    const body = (hatch.match(new RegExp('func ' + fn + '\\([^\\n]*\\{\\n([\\s\\S]*?)\\n        \\}')) || [])[1] || '';
    assert.match(body, /if now8879\(\) - began >= refusedWaitSeconds \{ ranOut\(/, fn + ' ends by the clock and says so when it runs out');
  }
  const denied = (hatch.match(/func whenDenied\([^\n]*\{\n([\s\S]*?)\n        \}/) || [])[1] || '';
  assert.match(denied, /if now8879\(\) - began >= refusedWaitSeconds \{ ranOut\(3, began\); chmod\(dl\.path, 0o700\); then\(\)/,
    'whenDenied restores the folder when it runs out, before the run goes on');
  assert.doesNotMatch(hatch, /whenAsked\(\d+, \d+\)|whenDenied\(\d+\)/, 'a wait is bounded by a poll count again (150 polls measured about 34s, not 15s)');
  const line = (hatch.match(/print\("(download selftest WAIT RAN OUT \(kosmos#8879\)(?:[^"\\]|\\.)*)"\)/) || [])[1];
  assert.ok(line && line.includes('(seen '), 'the ran-out line is printed, read to its end');
  /* Each token is one of tools/build-kosmos-bundle.sh's case arms for this gate: the line must reach none of them,
     so the rows still decide. Read from the script, so a renamed arm cannot leave this checking an old list. */
  const arms = [...BUILD.slice(BUILD.indexOf('--kosmos-app-download-selftest 2>&1')).split('esac')[0].matchAll(/^\s*\*"([^"]+)"\*\)/gm)].map((m) => m[1]);
  assert.ok(arms.length >= 4, 'read the bundle build\'s case arms for the download gate (found ' + arms.length + ')');
  for (const a of arms) assert.ok(!line.includes(a), 'the ran-out line contains the build arm "' + a + '"');
  /* kosmos#11713: a wait that runs out also says whether the server was asked for each refused file, and the folder is
     listed again 5s after it is writable, with the asked flags read again then, so the next miss tells a lost click from
     a late download. Neither line reaches the build's arms or prints a request head. */
  const body = (name) => (hatch.match(new RegExp('func ' + name + '\\([^\\n]*\\{\\n([\\s\\S]*?)\\n        \\}')) || [])[1] || '';
  const ranOut = body('ranOut'), later = body('listLater'), listNow = body('listNow'), askedFn = body('asked');
  const holdsLine = (hatch.match(/func holds\([^\n]*/) || [''])[0];
  const detailAt = ranOut.indexOf('print("download selftest wait detail (kosmos#11713): ');
  assert.ok(detailAt > ranOut.indexOf('print("download selftest WAIT RAN OUT'), 'the wait detail is printed inside ranOut, after the ran-out line');
  assert.ok(/the test server was asked for " \+ asked\(n\)/.test(ranOut), 'the wait detail says what the server was asked for when the wait ran out');
  assert.ok(/if !listing \{ listing = true; listLater\(\) \}/.test(ranOut) && /if now8879\(\) - began < 60 \{ DispatchQueue\.main\.asyncAfter\(deadline: \.now\(\) \+ 0\.1\) \{ listLater\(began: began\) \} \}/.test(later)
    && /\.filter\(\{ \$0\.hasPrefix\("denied"\) \}\)/.test(holdsLine)
    && /asyncAfter\(deadline: \.now\(\) \+ 5\.0\) \{ listNow\("5s after the download folder was writable again it holds"\) \}/.test(later)
    && /guard listing && !listed else \{ return \}\n\s*listed = true\n\s*print\("download selftest wait detail \(kosmos#11713\): " \+ when \+ " \[" \+ holds\(dl\) \+ "\]; by then the test server was asked for " \+ asked\(3\)\)/.test(listNow),
    'the download folder is listed once (refused names only), 5s after it is writable again, only when a wait ran out, waiting at most 60s, with the asked flags read again');
  assert.match(hatch, /var bad = 0, ran = 0\n\s*listNow\("when the rows began the download folder holds"\)/,
    'a listing still waiting when the rows begin is printed then');
  assert.match(askedFn, /i >= n \? " \(not clicked yet\)" : heads\[p\] == nil \? " no" : " yes"/,
    'a refused file not clicked yet is not reported as a lost click');
  for (const p of ['"/denied.txt"', '"/denied2.txt"', '"/denied-att"']) assert.ok(askedFn.includes(p), 'the wait detail says whether ' + p + ' was asked for');
  assert.deepStrictEqual((ranOut + later + listNow + askedFn).match(/heads\b[^\n]*/g), ['heads[p] == nil ? " no" : " yes") }.joined(separator: ", ")'], 'the wait detail reads only whether a request head exists, never one');
  for (const a of arms) assert.ok(!ranOut.slice(detailAt).includes(a) && !later.includes(a) && !listNow.includes(a), 'the wait detail contains the build arm "' + a + '"');
});

// kosmos#9093: macOS refusing Downloads in a window whose app was replaced on disk (an update while it was open) offers
// Restart Kosmos, ahead of the Save panel question, because restarting onto the new app is the remedy.
test('#9093: a refusal in a replaced window offers a restart, before the Save panel question', () => {
  const fail = SRC.slice(SRC.indexOf('@objc(download:didFailWithError:resumeData:)'));
  const restartAt = fail.indexOf('replacedSinceLaunch(launched: launchedExecutableID, now: executableID(Bundle.main.executablePath))');
  const panelAt = fail.indexOf('offerSaveElsewhere(error, request: again.request');
  assert.ok(restartAt > 0, 'the failure path no longer checks whether the app was replaced since launch');
  assert.ok(panelAt > restartAt, 'the restart offer must come before the Save panel question');
  assert.match(fail.slice(restartAt - 200, restartAt), /downloadRefusedCode\(error\) == EPERM/, 'only "Operation not permitted" (EPERM) is offered a restart');
  assert.match(fail.slice(restartAt, panelAt), /offerRestartAfterUpdate\(webView: download\.webView, elsewhere:/);
  // Read at launch, once, from the file this process started from.
  assert.match(SRC, /^let launchedExecutableID = executableID\(Bundle\.main\.executablePath\)$/m);
  const offer = SRC.slice(SRC.indexOf('private func offerRestartAfterUpdate('));
  assert.match(offer.slice(0, 4000), /relaunchPageQuestion/, 'the page is asked whether a restart would lose words');
  assert.match(offer.slice(0, 4000), /relaunch\(mine: mine, theirs: onDisk, target: target, waited: 0, asked: true, askedBefore: true\)/,
    'Restart Kosmos goes through the stale-app relaunch (the new copy first, then this one quits)');
  // Round 2: guards that had no pin. Never with another alert up; Return and Escape go to Cancel; a same-version restart
  // clears the #1182 marker; only a page answer of false says words would be lost.
  assert.match(fail.slice(restartAt - 200, restartAt), /alertsOnScreen == 0/, 'the restart question can stack on another alert');
  assert.match(offer, /alert\.addButton\(withTitle: "Cancel"\)[\s\S]{0,400}for b in alert\.buttons \{ b\.keyEquivalent = "" \}\s*\n\s*alert\.buttons\.last\?\.keyEquivalent = "\\r"/,
    'Return (and Escape, by the title Cancel) no longer goes to the safe answer');
  assert.match(offer.slice(0, 4000), /if onDisk == mine \{ self\.relaunchedAtVersion = nil \}/);
  assert.match(offer.slice(0, 4000), /once\(\(result as\? Bool\) == false\)/);
  // Round 2: another place is voided by a page that changed while the person decided (as #5167 review 1 inside offerSaveElsewhere).
  const branch = fail.slice(restartAt, panelAt);
  assert.match(branch, /let failedOn = \(commits: pageCommits, page: committedPageURL\)/);
  assert.match(branch, /guard self\.pageCommits == failedOn\.commits, self\.committedPageURL == failedOn\.page else \{/);
  assert.ok(branch.indexOf('failedOn.page else {') < branch.indexOf('self.offerSaveElsewhere('), 'the page is checked after offerSaveElsewhere is called');
});
