'use strict';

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
  assert.match(fn, /encodedContentRuleList: localLoadRules\(board: board\)/, 'the window gets other rules than the ones the selftest reads');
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
  assert.ok(act.indexOf('isOtherLocalLoad(') < act.indexOf('guard computerMode == .connect || computerMode == .run'),
    'the frame check comes after the guard that allows every frame');
});

test('#10049: the live selftest counts its rows and has its control, and the bundle build reads it as a gate', () => {
  const hatch = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-localload-selftest")'),
    SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-download-selftest")'));
  assert.ok(hatch.length > 1000, 'the --kosmos-app-localload-selftest hatch is gone');
  assert.match(hatch, /let expected = 30[^\n]*\n\s+if ran != expected \{/, 'the live selftest no longer counts its rows, so a dropped row still prints all good');
  for (const row of ['CONTROL, local loads allowed: ', 'delegate alone: a frame', 'rules put on a showing page: ', 'a page loaded under the rules: ', 'with no board of its own, a load to the old board']) {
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
