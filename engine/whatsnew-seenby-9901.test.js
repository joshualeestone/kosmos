'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9901: board.log says which kind of window recorded What's New as seen, so a Mac app held on an old version by
   an open What's New can be told apart from a browser that opened it. Fixed words only: no address, no user agent text. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { seenBy } = require('./whatsnew');

const ROOT = path.join(__dirname, '..');

test('#9901: the three kinds of window, in fixed words', () => {
  const app = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  assert.equal(seenBy(true, app), 'the Kosmos app window on this computer');
  const firefox = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0';
  assert.equal(seenBy(true, safari), 'a browser or other program on this computer');
  assert.equal(seenBy(true, chrome), 'a browser or other program on this computer');
  assert.equal(seenBy(true, firefox), 'a browser or other program on this computer', 'Firefox sends no Safari/ and is not the app');
  assert.equal(seenBy(true, 'curl/8.7.1'), 'a browser or other program on this computer');
  assert.equal(seenBy(true, undefined), 'a browser or other program on this computer', 'no user agent is not the app, and not a crash');
  assert.equal(seenBy(false, app), 'a page through remote access', 'off this computer, the user agent is not trusted to say which');
  assert.equal(seenBy(false, chrome), 'a page through remote access');
});

test('#9901: the app window keeps WKWebView\'s own user agent, which is what tells it from a browser', () => {
  const src = fs.readFileSync(path.join(ROOT, 'native-app', 'main.swift'), 'utf8');
  assert.ok(src.includes('WKWebView'), 'CONTROL: this is not the app\'s source');
  assert.doesNotMatch(src, /applicationNameForUserAgent|customUserAgent/,
    'the app sets its own user agent: if it now carries "Safari/", board.log names the app window as a browser');
});

test('#9901: the board writes the line where a seen record is saved, with nothing a page chose', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const at = src.indexOf("pathname === '/api/whats-new/seen'");
  assert.ok(at > 0, 'CONTROL: the seen route is gone from server.js');
  const route = src.slice(at, src.indexOf('return;\n  }', at));
  const line = route.split('\n').find((l) => l.includes("'whats-new: '"));
  assert.ok(line, 'the seen route writes no board.log line');
  // Kosmos+ remote access reaches the board over loopback, so loopback alone would call a phone "this computer".
  assert.match(line, /seenBy\(isLoopbackPeer\(req\) && !isRemoteRequest\(req\), req\.headers\['user-agent'\]\)/,
    'the line does not tell this computer from remote access by the forwarder headers');
  assert.ok(route.indexOf('saveFlushed') < route.indexOf(line), 'FAILS WHEN the line comes before saveFlushed: it would then claim a save that failed');
  // v is the version the route has already checked against a.b.c; nothing else a page sent is written.
  assert.doesNotMatch(line.replace("require('./engine/whatsnew').seenBy(isLoopbackPeer(req) && !isRemoteRequest(req), req.headers['user-agent'])", ''), /req\.|body\./,
    'the line writes something from the request besides the checked version');
});
