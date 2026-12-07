'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10049: in the macOS app, a board page's loads to other ports on this computer are refused, as the Windows
 * window refuses them (#8909). A link the person clicks still opens, in their browser.
 *
 * Which hosts are this computer, which loads are refused and the rules for the window are pure Swift functions,
 * driven by --kosmos-app-mode-selftest at bundle build. That the loads really do not arrive is measured in a real
 * web view by --kosmos-app-localload-selftest, also at bundle build. Neither runs here: this file reads the source
 * for the wiring no selftest can see is missing (the rules put on the real window, the build running the gate).
 *
 *   node --test native-app.localload-10049.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const BUILD = fs.readFileSync(path.join(__dirname, 'tools', 'build-kosmos-bundle.sh'), 'utf8');

test('#10049: the rules go on the real window, and follow the board address', () => {
  assert.match(SRC, /fileprivate var badgeOrigin: \(host: String, port: Int\)\? \{ didSet \{ applyLocalLoadRules\(\) \} \}/,
    'a change of board address no longer renews the rules, so a new board would be refused its own page');
  assert.match(SRC, /webView = AppDelegate\.makeWebView\(frame: contentRect, delegate: self, isMainWindow: true\)\n\s+applyLocalLoadRules\(\)/,
    'the main window is made without the rules, so a computer with no board of its own never gets them');
  const apply = SRC.slice(SRC.indexOf('fileprivate func applyLocalLoadRules()'));
  const fn = apply.slice(0, apply.indexOf('\n    }\n') + 6);
  assert.match(fn, /let text = localLoadRules\(board: board\)[\s\S]*?encodedContentRuleList: text\)/, 'the window gets other rules than the ones the selftest reads');
  assert.match(fn, /if text == localLoadRulesText \{ return \}/, 'the same board set again recompiles the rules');
  assert.match(fn, /if let old = localLoadRuleList \{ webView\.configuration\.userContentController\.remove\(old\); localLoadRuleList = nil \}\n\s+WKContentRuleListStore/,
    'the last board\'s rules stay on while the new ones compile, and refuse the new board its own page');
  assert.match(fn, /asked == self\.localLoadRulesAsked/, 'a slow compile for an old address can replace a newer one');
  assert.match(fn, /if let old = self\.localLoadRuleList \{ controller\.remove\(old\) \}/, 'old rules stay on the window');
  assert.match(fn, /controller\.add\(list\)/, 'the compiled rules are never put on the window');
});

test('#10049: only the download selftest allows local loads', () => {
  assert.equal((SRC.match(/localLoadsAllowedForSelftest = true/g) || []).length, 2,
    'local loads are allowed somewhere besides the download selftest and the local-load selftest\'s control arm');
  const dl = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'));
  assert.match(dl.slice(0, 3000), /AppDelegate\.localLoadsAllowedForSelftest = true/, 'the download selftest no longer allows them; its other site is localhost on the same port');
  assert.match(SRC, /static var localLoadsAllowedForSelftest = false/, 'local loads are allowed by default');
});

test('#10049: a frame inside the page is refused by the delegate too', () => {
  const at = SRC.indexOf('@objc(webView:decidePolicyForNavigationAction:decisionHandler:)');
  const act = SRC.slice(at, SRC.indexOf('@objc(webView:decidePolicyForNavigationResponse:decisionHandler:)'));
  assert.match(act, /!frame\.isMainFrame,\n\s+isOtherLocalLoad\(navigationAction\.request\.url, board: badgeOrigin\) \{\n[^\n]*\n\s+decisionHandler\(\.cancel\)\n\s+return/,
    'a frame\'s load to another port on this computer is no longer cancelled');
  assert.ok(act.indexOf('isOtherLocalLoad(') > 0 && act.indexOf('isOtherLocalLoad(') < act.indexOf('guard computerMode == .connect || computerMode == .run'),
    'the frame check comes after the guard that allows every frame');
});

test('#10049: a new window nobody clicked for is not handed to the browser; every rule allows a user@ part', () => {
  const at = SRC.indexOf('createWebViewWith configuration: WKWebViewConfiguration');
  const fn = SRC.slice(at, SRC.indexOf('THE REFUSAL SPEAKS', at));
  const endsPick = fn.search(/\n        \(webView as\? KosmosWKWebView\)\?\.personPickedOpenLinkUntil = \.distantPast/);   // the code line, at the start of its line
  const firstReturn = fn.indexOf('guard let url = navigationAction.request.url');
  assert.ok(endsPick > 0 && firstReturn > 0 && endsPick < firstReturn, 'the pick is no longer ended before the first return, so it can outlive its window');
  assert.match(fn, /!pickedFromMenu, isOtherLocalLoad\(url, board: badgeOrigin\),\n\s+!isPersonsClick\(linkActivated: navigationAction\.navigationType == \.linkActivated, buttonNumber: navigationAction\.buttonNumber, otherLocal: true\) \{\n[^\n]*\n\s+return nil/,
    'a form the page submits to a new window, or a link it clicks itself, reaches the browser');
  const nav = SRC.slice(SRC.indexOf('@objc(webView:decidePolicyForNavigationAction:decisionHandler:)'), SRC.indexOf('@objc(webView:decidePolicyForNavigationResponse:decisionHandler:)'));
  assert.match(nav, /let otherLocal = !AppDelegate\.localLoadsAllowedForSelftest && isOtherLocalLoad\(url, board: badgeOrigin\)\n\s+let clicked = isPersonsClick\(linkActivated: navigationAction\.navigationType == \.linkActivated, buttonNumber: navigationAction\.buttonNumber, otherLocal: otherLocal\)\n[^\n]*\n\s+switch connectLinkDecision\(for: url, clicked: clicked, board: badgeOrigin, fromKosmosPlusPage: isKosmosPlusSiteURL\(committedPageURL\) && !otherLocal\)/,
    'in the same window, a link the page clicks itself counts as the person\'s click');
  assert.match(SRC, /func isPersonsClick\(linkActivated: Bool, buttonNumber: Int, otherLocal: Bool\) -> Bool \{\n    linkActivated && \(!otherLocal \|\| buttonNumber != 0\)\n\}/);
  assert.match(SRC, /self\.localLoadRulesText = nil   \/\/ so the next call/, 'a failed compile is never tried again for the same board');
  assert.ok(fn.indexOf('isOtherLocalLoad(') > 0 && fn.indexOf('isOtherLocalLoad(') < fn.indexOf('NSWorkspace.shared.open(url)'), 'the check comes after the browser is opened');
  // kosmos#8909 (redo): the page probe (a selftest-named flag, for a throwaway board) prints the address instead of opening it: the second.
  assert.equal((SRC.match(/browserOpenForSelftest = \{/g) || []).length, 2, 'something outside the selftests takes over the browser hand-off');
  const probe = SRC.slice(SRC.indexOf('func runPageProbe('), SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-page-probe-board-selftest")'));
  assert.match(probe, /AppDelegate\.browserOpenForSelftest = \{ print\("page-probe: would open in the browser \(not opened\)/, 'the page probe no longer only prints what it would open');
  assert.equal((SRC.match(/frameCheckOffForSelftest = true/g) || []).length, 1, 'the frame check is turned off somewhere besides the one selftest arm');
  const rules = SRC.slice(SRC.indexOf('func localLoadRules('), SRC.indexOf('/// #6411: PURE', SRC.indexOf('func localLoadRules(')));
  assert.equal((rules.match(/\"action\":\{\"type\":\"block\"\}/g) || []).length, 4);
  assert.equal((rules.match(/\^\[a-z\]\+:\/\/\(\[\^\/\?#\]\*@\)\?/g) || []).length, 4, 'a rule does not allow a user@ part in front of the host, so such an address gets through');
});

test('#10049: the person\'s pick from the right-click menu is known, once, and only the selftest picks for them', () => {
  const cls = SRC.slice(SRC.indexOf('final class KosmosWKWebView: WKWebView {'), SRC.indexOf('final class BadgeMessageProxy'));
  assert.ok(cls.length > 500, 'the board window\'s web view class is gone');
  assert.match(cls, /id == "WKMenuItemIdentifierOpenLink" \|\| id == "WKMenuItemIdentifierOpenLinkInNewWindow"/, 'one of the two menu items is no longer watched');
  assert.match(cls, /web\?\.personPickedOpenLinkUntil = Date\(\)\.addingTimeInterval\(1\)\n\s+NSApp\.sendAction\(action, to: target, from: sender\)/, 'the pick is not noted, or not handed on to the web view');
  assert.match(SRC, /let web = KosmosWKWebView\(frame: frame, configuration: config\)/, 'the board window is a plain web view again, so a menu pick is refused');
  assert.match(SRC, /\n        \(webView as\? KosmosWKWebView\)\?\.personPickedOpenLinkUntil = \.distantPast   \/\/ one pick, one window/, 'one pick lets more than one window through');
  assert.match(SRC, /if navigationAction\.navigationType == \.linkActivated, navigationAction\.buttonNumber != 0, navigationAction\.targetFrame != nil \{\n\s+\(webView as\? KosmosWKWebView\)\?\.personPickedOpenLinkUntil = \.distantPast\n/, 'a link navigation no longer ends the pick');
  const ends = SRC.indexOf('if navigationAction.navigationType == .linkActivated, navigationAction.buttonNumber != 0, navigationAction.targetFrame != nil {');
  assert.ok(ends > 0 && ends < SRC.indexOf('if navigationAction.shouldPerformDownload, let url = navigationAction.request.url'), 'the pick is ended after a return for a download, so a picked download link leaves it on');
  assert.match(SRC, /let pickedFromMenu = navigationAction\.navigationType == \.other\n\s+&& \(\(webView as\? KosmosWKWebView\)\?\.personPickedOpenLinkUntil \?\? \.distantPast\) > Date\(\)/, 'a form or a link the page makes can be taken for the menu pick again');
  assert.match(cls, /!\(item\.target is OpenLinkMenuRelay\)/, 'a menu shown twice would wrap its own relay');
  assert.equal((SRC.match(/menuPickForSelftest = /g) || []).length, 2, 'the menu is picked from somewhere besides the selftest (set, then cleared)');
});

test('#10049: the live selftest counts its rows and has its control, and the bundle build reads it as a gate', () => {
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-localload-selftest")'),
    SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'));
  assert.ok(hatch.length > 1000, 'the --kosmos-app-localload-selftest hatch is gone');
  assert.match(hatch, /let expected = 47[^\n]*\n\s+if ran != expected \{/, 'the live selftest no longer counts its rows, so a dropped row still prints all good');
  for (const row of ['CONTROL, local loads allowed: ', 'delegate alone: a frame', 'the rules alone, put on a showing page: ', 'a page loaded under the rules: ', 'with no board of its own, a load to the old board',
    'a new window nobody clicked for', 'a board set after none loads its own page straight away',
    'under its rules, the board loads from a page that is not the board', 'a link the PAGE clicks, to another port', 'CONTROL: a link the person presses',
    'Open Link in New Window, picked by the person from the menu', 'Open Link, picked on a link with no new window',
    'and a new window the page asks for right after that pick is not', 'nor one it asks for after a pick that opened nothing']) {
    assert.ok(hatch.includes('"' + row), 'the selftest no longer checks: ' + row);
  }
  assert.match(hatch, /d\.webView = web/, 'the hatch does not wire webView as the app does, so no rules would be put on it');
  assert.match(BUILD, /"\$STAGE\/app\/bin\/kosmos-app" --kosmos-app-localload-selftest/, 'the bundle build does not run the local-load selftest');
  const gate = BUILD.slice(BUILD.indexOf('--kosmos-app-localload-selftest'));
  assert.match(gate, /\*"localload selftest TIMED OUT"\*[\s\S]*?\*"rows ran, so this proved nothing"\*\)[\s\S]*?\*"localload-check: all good"\*\)[\s\S]*?\*"localload-check:"\*\)/,
    'a timeout or a short run must be read before any verdict');
  const st = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-mode-selftest")'));
  for (const fn of ['isThisComputerHost(host)', 'isOtherLocalLoad(URL(string: address)', 'localLoadRules(board: ownBoard)', 'localLoadRules(board: nil)']) {
    assert.ok(st.includes(fn), 'the mode selftest no longer drives ' + fn);
  }
});
