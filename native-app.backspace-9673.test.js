'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9673 (Josh, 2026-12-01): in the Mac app, the Delete key outside a text box, while showing another
 * computer through Kosmos+, went back to this computer's board. WebKit's Backspace goes Back in a WKWebView,
 * and showing another computer is a navigation. The app now refuses every main-frame back/forward navigation.
 *
 * The behaviour is measured at bundle build by --kosmos-app-backspace-selftest (a real web view and delegate,
 * with a no-fix control run by hand on 12-01: `backspace:left`). What that cannot keep is the premise the
 * refusal rests on (the app never goes back on purpose) and the wiring, read here from source.
 *
 *   node --test native-app.backspace-9673.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const BUILD = fs.readFileSync(path.join(__dirname, 'tools', 'build-kosmos-bundle.sh'), 'utf8');
const WEB = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const HATCH = '--kosmos-app-backspace-selftest';
const SELFTEST = (() => {
  const at = SRC.indexOf('if CommandLine.arguments.contains("' + HATCH + '")');
  assert.notEqual(at, -1, 'the #9673 selftest hatch is gone from main.swift');
  const end = SRC.indexOf('\n    finish(0)\n}\n', at);
  assert.notEqual(end, -1, 'the #9673 selftest no longer ends in finish(0); the premise scan would lose everything after it');
  return SRC.slice(at, end);
})();

test('#9673: the instrument is reading the app, the build script and the page', () => {
  assert.ok(SRC.length > 40000, 'main.swift read back only ' + SRC.length + ' bytes');
  assert.ok(BUILD.length > 10000, 'build-kosmos-bundle.sh read back only ' + BUILD.length + ' bytes');
  assert.ok(WEB.length > 100000, 'web/index.html read back only ' + WEB.length + ' bytes');
});

test('#9673: a main-frame back/forward navigation is refused FIRST in the navigation policy', () => {
  const sig = 'func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,\n                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {';
  const at = SRC.indexOf(sig);
  assert.notEqual(at, -1, 'the navigation-action policy is gone or its signature changed');
  const head = SRC.slice(at + sig.length, SRC.indexOf('\n    }\n', at));
  const firstCode = head.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
  assert.match(firstCode[0] || '', /^if navigationAction\.navigationType == \.backForward, navigationAction\.targetFrame\?\.isMainFrame \?\? true, !AppDelegate\.allowBackForwardForSelftest \{$/,
    'the #9673 refusal is not the first statement of decidePolicyFor; a branch above it could let Back through. First: ' + firstCode[0]);
  assert.match(head, /navigationType == \.backForward[^{]*\{\s*\n\s*logLine\([^\n]*\)[^\n]*\n\s*decisionHandler\(\.cancel\)\s*\n\s*return\s*\n\s*\}/,
    'the #9673 branch no longer cancels and returns');
});

test('#9673: the premise holds: neither the app nor the page goes back or forward on purpose', () => {
  const outside = SRC.replace(SELFTEST, '');
  assert.ok(outside.length < SRC.length && outside.length > SRC.length - 8000, 'the premise scan removed more than the selftest');
  assert.doesNotMatch(outside, /\bgoBack\s*\(|\bgoForward\s*\(|\bgo\s*\(\s*to:|goBack:|goForward:|history\s*(?:\.\s*(?:back|forward|go)|\[\s*['"`](?:back|forward|go)['"`]\s*\])\s*\(/,
    'the app now navigates its history on purpose; the #9673 refusal would cancel it. Give that path its own exception');
  // Only THIS repo's page: the Kosmos+ sign-in site, a checkout hand-off and another computer's (maybe older) board
  // are out of its reach, and a Back there is refused too (the plan's weakest premise).
  assert.doesNotMatch(WEB, /history\s*(?:\.\s*(?:back|forward|go)|\[\s*['"`](?:back|forward|go)['"`]\s*\])\s*\(|\bnavigation\s*\.\s*(?:back|forward|traverseTo)\s*\(/,
    'this repo\'s page now navigates its history; in the Mac app the #9673 refusal cancels it. Give that path its own exception');
});

test('#9673: the selftest can fail: it builds back history, presses both keys outside a field, and has a field control', () => {
  assert.match(SELFTEST, /location\.href = 'B\.html'/, 'B must be reached by the PAGE navigating, or Back has no entry');
  assert.match(SELFTEST, /backForwardList\.backItem != nil/, 'the back-history arm is gone');
  assert.match(SELFTEST, /SETUP INCONCLUSIVE[^\n]*finish\(4\)/, 'no back history must stop the run, not pass it');
  assert.match(SELFTEST, /press\(51, "\\u\{7f\}"\)[^\n]*\n\s*print\("backspace:/, 'the Backspace arm is gone');
  assert.match(SELFTEST, /press\(117, "\\u\{F728\}"\)[^\n]*\n\s*print\("delete:/, 'the forward Delete arm is gone');
  assert.match(SELFTEST, /f\.focus\(\)[\s\S]*press\(51[\s\S]*field-backspace:/, 'the in-field control is gone');
  assert.match(SELFTEST, /AppDelegate\.makeWebView\(frame: frame, delegate: d\)/, 'the selftest must use the real web view and delegate');
  assert.match(SELFTEST, /print\("back-cursor:[^\n]*backForwardList\.currentItem/, 'the history-cursor arm is gone (review 3)');
  assert.match(SELFTEST, /allowBackForwardForSelftest = true\s*\n\s*press\(51, "\\u\{7f\}"\)\s*\n\s*AppDelegate\.allowBackForwardForSelftest = false\s*\n\s*print\("backspace-control:/,
    'the control arm (the refusal off, the key must leave) is gone; without it backspace:stayed cannot tell a held refusal from a key that never arrived');
  assert.equal((SRC.match(/allowBackForwardForSelftest = true/g) || []).length, 1, 'only the selftest\'s control arm may switch the refusal off');
  // Review 4: the switch is declared off, and every assignment anywhere is `= true` (that one) or `= false`, so no other
  // spelling (`: Bool = true`, a computed default) can leave the refusal off in the shipped app.
  assert.match(SRC, /\n    static var allowBackForwardForSelftest = false\n/, 'the #9673 switch must be declared off');
  const assigns = [...SRC.matchAll(/allowBackForwardForSelftest\s*(?::[^=\n]*)?=(?!=)\s*([^\n]*)/g)].map((m) => m[1].trim());
  assert.deepEqual(assigns.sort(), ['false', 'false', 'true'], 'the #9673 switch is set somewhere new: ' + JSON.stringify(assigns));
});

test('#9673: the bundle build runs the selftest and compares every line to a table', () => {
  assert.ok(BUILD.includes('"$STAGE/app/bin/kosmos-app" ' + HATCH), 'the bundle build does not run ' + HATCH);
  const m = BUILD.match(/_bs_expected='([^']*)'/);
  assert.ok(m, 'the #9673 expected table is gone');
  assert.deepEqual(m[1].split('\n'), ['back-history:yes', 'backspace:stayed', 'back-cursor:B', 'delete:stayed', 'field-backspace:deleted', 'backspace-control:left']);
  assert.match(BUILD, /if \[ "\$_bs_out" != "\$_bs_expected" \]; then[^\n]*\n[^\n]*\n\s*exit 1/, 'a mismatch must fail the build');
  assert.match(BUILD, /SKIPPED \(no console session\): the #9673 gate/, 'a skip must say so loudly');
});
