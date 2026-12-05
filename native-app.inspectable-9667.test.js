'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9667: the Mac app's web view can be opened in Safari's Web Inspector.
 *
 * A shipped WKWebView cannot be inspected unless the app sets isInspectable. Read from source, because the property is set
 * where the app builds its web view (makeWebView), which no page check runs.
 *
 *   node --test native-app.inspectable-9667.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');

/* The body of makeWebView, from its signature to the return of the web view it built. */
function makeWebViewBody(src) {
  const start = src.indexOf('static func makeWebView(');
  if (start === -1) return '';
  const m = /\breturn web\s*\n/.exec(src.slice(start));   // the bare "return web" line, not a longer name
  const end = m ? start + m.index : -1;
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
  const code = body.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  assert.match(code, /\bweb\.isInspectable\s*=\s*true\b/, 'makeWebView must set web.isInspectable = true (kosmos#9667)');
  // In every build, unconditionally: the line follows the constructor with nothing but comments between, so moving it
  // under #if DEBUG, an if, or an #available that never holds fails here.
  assert.match(code, /let web = KosmosWKWebView\(frame: frame, configuration: config\)\s*\n\s*web\.isInspectable\s*=\s*true\b/,
    'web.isInspectable = true must come straight after the web view is built, under no condition (kosmos#9667)');
  assert.doesNotMatch(code, /^\s*#if\b/m, 'makeWebView has a compile-time branch: a second WKWebView in it could skip isInspectable (kosmos#9667)');
});

test('the property needs no availability check on the floor this app is built for', () => {
  // isInspectable arrived in macOS 13.3. If the floor ever drops below that, the line needs #available. A backstop: the
  // app is compiled with -target arm64-apple-macos<tools/macos-floor> (tools/build-kosmos-bundle.sh), so swiftc refuses first.
  const floor = fs.readFileSync(path.join(__dirname, 'tools', 'macos-floor'), 'utf8').trim().split('.').map(Number);
  const atLeast = floor[0] > 13 || (floor[0] === 13 && (floor[1] || 0) >= 3);
  assert.ok(atLeast, `tools/macos-floor is ${floor.join('.')}, below 13.3: wrap isInspectable in #available(macOS 13.3, *)`);
});
