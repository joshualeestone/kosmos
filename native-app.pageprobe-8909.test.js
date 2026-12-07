'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#8909 (redo): --kosmos-app-page-probe loads a board in the Mac app's own board window (its real web view,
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
const PROBE = SRC.slice(at, SRC.indexOf('\nif CommandLine.arguments.contains("--kosmos-app-page-probe")', at));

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
