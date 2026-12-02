'use strict';

/**
 * kosmos#9667: the Mac app's web view can be opened in Safari's Web Inspector.
 *
 * On 2026-12-01 the Kosmos+ notice's Review and the request sheet's buttons did nothing in the Mac app only (the same board
 * worked in Safari and Chrome), and nothing could say why: a shipped WKWebView cannot be inspected unless the app sets
 * isInspectable. Read from source, because the property is set where the app builds its web view (makeWebView), which no
 * page check runs.
 *
 *   node --test native-app.inspectable-9667.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const SRC = fs.readFileSync('native-app/main.swift', 'utf8');

/* The body of makeWebView, from its signature to the return of the web view it built. */
function makeWebViewBody(src) {
  const start = src.indexOf('static func makeWebView(');
  if (start === -1) return '';
  const end = src.indexOf('return web', start);
  return end === -1 ? '' : src.slice(start, end);
}

test('the instrument is reading something', () => {
  assert.ok(SRC.length > 40000, `main.swift read back only ${SRC.length} bytes`);
  const body = makeWebViewBody(SRC);
  assert.ok(body.includes('WKWebView(frame: frame, configuration: config)'), 'makeWebView no longer builds the web view where this test looks');
});

test('the web view makeWebView builds is inspectable', () => {
  const body = makeWebViewBody(SRC);
  // Code only: a commented-out line must not count.
  const code = body.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(code, /\bweb\.isInspectable\s*=\s*true\b/, 'makeWebView must set web.isInspectable = true (kosmos#9667)');
});

test('the property needs no availability check on the floor this app is built for', () => {
  // isInspectable arrived in macOS 13.3. If the floor ever drops below that, the line needs #available.
  const floor = fs.readFileSync('tools/macos-floor', 'utf8').trim().split('.').map(Number);
  const atLeast = floor[0] > 13 || (floor[0] === 13 && (floor[1] || 0) >= 3);
  assert.ok(atLeast, `tools/macos-floor is ${floor.join('.')}, below 13.3: wrap isInspectable in #available(macOS 13.3, *)`);
});
