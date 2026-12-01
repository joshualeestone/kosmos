'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#9471: what ios/LogicTests cannot reach, read from the source: the fresh-install check runs FIRST in the app's init
   (the mark it looks for is written right after it, so the other order never clears anything), and on both kept items. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, 'ios', 'Kosmos', f), 'utf8');

test('#9471: the app init asks FreshInstall before it writes the mark, and only writes the mark if told to', () => {
  // kosmos#7420: the init may span lines (build 79 adds a DEBUG-only reset after this line); what matters is that this line
  // is the FIRST statement, so nothing reads the session or writes the mark before it.
  const src = read('KosmosApp.swift');
  const init = src.match(/\n {4}init\(\) \{(.*)\}/) || src.match(/\n {4}init\(\) \{\n([\s\S]*?)\n {4}\}\n/);
  assert.ok(init, 'the app has an init');
  const first = init[1].split('\n').map((l) => l.replace(/\s\/\/.*$/, '').trim()).filter(Boolean)[0];
  assert.equal(first, 'if FreshInstall.run() { Board.resetOldAgentSort(UserDefaults.standard) }');
});

test('#9471: both items a Sign out forgets are checked, and a sign-in marks the install', () => {
  const run = read('SessionKeychain.swift').split('static func run() -> Bool')[1];
  assert.match(run, /items: \[SessionKeychain\.live, SessionKeychain\.macSession\]\.map/);
  const take = read('PushNotificationManager.swift').split('private func take(')[1];
  assert.match(take, /if case \.signedIn = message \{ FreshInstall\.signedIn\(\) \}/);
  assert.match(take, /SessionKeychain\.macSession\.delete\(\)/, 'the Sign out it mirrors still forgets the Mac session');
});
