'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#8909 (redo): --kosmos-app-page-probe-board-selftest loads a board in the Mac app's own board window (its real web view,
 * offscreen) and prints every refusal the page's security policy reports there, which the page checks (a plain
 * browser) cannot see. Its control, --kosmos-app-page-probe-selftest, runs only where the app is built (it needs
 * swiftc and a window server), so this file reads the source for the parts that make the probe the app's window
 * and not a lookalike.
 *
 *   node --test native-app.pageprobe-8909.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const at = SRC.indexOf('func runPageProbe(');
const PROBE = SRC.slice(at, SRC.indexOf('\nif CommandLine.arguments.contains("--kosmos-app-page-probe-board-selftest")', at));

test('#8909 redo: the probe is the board window, not a plain web view', () => {
  assert.ok(at > 0 && PROBE.length > 500, 'runPageProbe is gone');
  assert.match(PROBE, /AppDelegate\.makeWebView\(frame: frame, delegate: d\)/, 'the probe builds its own web view, not the board window\'s');
  assert.match(PROBE, /d\.badgeOrigin = board\n\s+next\(0\)/, 'the board is not named before the first load, so the #10049 rules are not on the window');
  assert.match(PROBE, /the #10049 rules were on the window/, 'the probe no longer says whether the window\'s rules were on');
});

test('#8909 redo: every refusal is heard, from document start, in every frame', () => {
  assert.match(SRC, /addEventListener\('securitypolicyviolation'/, 'the listener is gone or listens for something else');
  assert.match(PROBE, /injectionTime: \.atDocumentStart, forMainFrameOnly: false/, 'the listener starts late or only in the main frame');
});

test('#8909 redo: the control can see the probe fail', () => {
  const self = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-page-probe-selftest")'));
  assert.match(self, /Content-Security-Policy: connect-src 'self'/, 'the control page no longer carries a policy');
  assert.match(self, /CONTROL: with no policy nothing is reported/, 'the no-policy arm is gone, so a refusal line could mean nothing');
  assert.match(self, /probe-elsewhere\.invalid/, 'the control no longer checks what was refused');
});

test('#8909 redo, review: the probe prints origin and path only, and stops on what it cannot trust', () => {
  // A token or password rides in a query, fragment or user info; every printed address drops all three.
  const shown = SRC.slice(SRC.indexOf('func pageProbeShown('), SRC.indexOf('func runPageProbe('));
  assert.match(shown, /return scheme \+ ":\/\/" \+ host \+ \(c\.port\.map \{ ":\\\(\$0\)" \} \?\? ""\) \+ c\.path/,
    'the summary line prints more of the address than its origin and path');
  assert.match(SRC, /return x\.protocol\+'\/\/'\+x\.host\+x\.pathname/, 'the refusal line prints more of the address than its origin and path');
  // The rules are applied by the delegate only to the web view it holds.
  assert.match(PROBE, /d\.webView = web\n/, 'the delegate no longer holds the probe\'s web view, so the #10049 rules never reach it');
  assert.match(PROBE, /if !own \{ exit\(1\) \}/, 'a window without the app\'s rules no longer fails the probe');
  // A page counts only once a NEW document at the address asked for has loaded.
  assert.match(PROBE, /window\.__kosmosPageProbe = 0/, 'the last page\'s marker is not cleared, so a refused navigation reads as 0 refusals');
  assert.match(PROBE, /return a\.origin\+a\.pathname===location\.origin\+location\.pathname\?true:'another address: '/,
    'the probe no longer checks, with the page\'s own URL parser, that it is on the address asked for');
  const cli = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-page-probe-board-selftest")'),
    SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-page-probe-selftest")'));
  assert.match(cli, /AGENT_WORKFORCE_DATA/, 'the probe runs without a scratch data folder, so it can read this computer\'s own board token');
  assert.match(cli, /every address must be on the first address's origin/, 'an address on another origin is no longer refused');
});

test('#8909 redo, review 2: the refusal line\'s address function keeps no query, fragment, user info or payload', () => {
  // The function is pulled out of the Swift string literal and run, so this tests what the page runs.
  const i = SRC.indexOf('"function h(u){'), j = SRC.indexOf('"document.addEventListener', i);
  assert.ok(i > 0 && j > i, 'the address function is gone');
  const js = [...SRC.slice(i, j).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse('"' + m[1] + '"')).join('');
  const h = new Function(js + '; return h;')();
  const cases = {
    'https://a.b/p?token=x#f': 'https://a.b/p', 'http://u:pw@h/p': 'http://h/p', '/rel/p?token=x': '/rel/p',
    'data:text/html,secret': 'data:', 'mailto:me@x.com': 'mailto:', 'inline': 'inline', '': '',
    'wss://e.invalid/w?k=v': 'wss://e.invalid/w',
  };
  for (const [u, want] of Object.entries(cases)) assert.equal(h(u), want, 'the refusal line prints ' + JSON.stringify(u) + ' as ' + JSON.stringify(h(u)));
  assert.equal(h('http://u:pa/ss@host/p'), 'http:(an address that could not be read)', 'an address the parser rejects prints more than its scheme');
});

test('#8909 redo, review 3: the probe never touches the computer the person\'s app reopens', () => {
  assert.match(PROBE, /d\.runModeForSelftest\(\)[^\n]*\n\s+d\.reopenSettledForPageProbe\(\)/, 'the probe can ask a page to reopen a kept computer, or forget it');
  assert.match(SRC, /fileprivate func reopenSettledForPageProbe\(\) \{ reopenAskedThisLaunch = true \}/);
  const cli = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-page-probe-board-selftest")'),
    SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-page-probe-selftest")'));
  assert.match(cli, /guard Bundle\.main\.bundleIdentifier == nil else/, 'the probe runs inside an app bundle, sharing its saved settings');
});
