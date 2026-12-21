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
  // kosmos#7420: the init may span lines (build 79 adds a DEBUG-only reset after the statement); what matters is that the
  // fresh-install statement is FIRST, so nothing reads the session or writes the mark before it, and that every write in it
  // is under FreshInstall.run() (kosmos#9697 added a second step there). Comment lines dropped, spaces made single.
  const src = read('KosmosApp.swift');
  const init = src.match(/\n {4}init\(\) \{(.*)\}/) || src.match(/\n {4}init\(\) \{\n([\s\S]*?)\n {4}\}\n/);
  assert.ok(init, 'the app has an init');
  // kosmos#9857: the New chat list switch is gone, so nothing about it is captured or set here (#9697 and #9698 removed).
  const code = init[1].split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
  // kosmos#11662: the new-phone check runs only where FreshInstall settled, after the sort reset.
  const first = 'if FreshInstall.run() { Board.resetOldAgentSort(UserDefaults.standard) NewPhone.run() }';
  assert.ok(code.startsWith(first), `the init does not start with the fresh-install statement: ${code.slice(0, 400)}`);
});

test('#9471: the items a Sign out forgets are checked, and a sign-in marks the install', () => {
  const run = read('SessionKeychain.swift').split('static func run() -> Bool')[1];
  // kosmos#11095: the Home Screen widget's team is the third, forgotten by a Sign out (WidgetSnapshot.forget) as well.
  assert.match(run, /items: \[SessionKeychain\.live, SessionKeychain\.macSession, SessionKeychain\.widgetTeam\]\.map/);
  const take = read('PushNotificationManager.swift').split('private func take(')[1];
  assert.match(take, /if case \.signedIn = message \{ FreshInstall\.signedIn\(\) \}/);
  assert.match(take, /SessionKeychain\.macSession\.delete\(\)/, 'the Sign out it mirrors still forgets the Mac session');
  assert.match(take, /WidgetSnapshot\.forget\(\)/, 'the Sign out it mirrors forgets the widget\'s team');
});

test('#11662: the sign-in screen reads the new-phone note at start, on issue and when it starts over', () => {
  // The screen's wiring has no UI test of its own (the samples set the flag), so its three reads are pinned here.
  const src = read('SignInView.swift');
  assert.match(src, /@Published var newPhone = NewPhone\.shows\(issued: nil\)/, 'the first value');
  const issued = src.split('var issued')[1].split('\n    }\n')[0];
  assert.match(issued, /if issued != nil \{ NewPhone\.sessionIssued\(\) \}/, 'an issued session answers the note');
  assert.match(issued, /newPhone = NewPhone\.shows\(issued: issued\)/, 'the flag follows the issued session');
  const restart = src.split('func restart() {')[1].split('\n    }\n')[0];
  assert.match(restart, /newPhone = NewPhone\.shows\(issued: nil\)/, 'starting over reads the note again');
  assert.match(src, /if model\.newPhone \{ line\(NewPhone\.words\)\.accessibilityIdentifier\("signin-new-phone"\) \}/, 'the line is drawn');
});
