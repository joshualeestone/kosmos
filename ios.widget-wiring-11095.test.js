'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#11095: what ios/LogicTests cannot reach, read from the source: the three lines that hand the Home Screen widget
   its team, and the ones that take it away. Without the first the widget never gets one; without the others it keeps the
   old account's team. Each
   pattern is also run against the file with its line taken out, and must miss there, so the check can fail. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, 'ios', 'Kosmos', f), 'utf8');

// The body of `func <name>(`, up to the next line that starts a func at the same indent.
function body(src, name) {
  const at = src.indexOf('func ' + name + '(');
  assert.ok(at >= 0, name + ' is in the file');
  const indent = src.slice(src.lastIndexOf('\n', at) + 1, at).match(/^\s*/)[0];
  const next = src.indexOf('\n' + indent + 'func ', at + 1);
  return src.slice(at, next < 0 ? undefined : next);
}
// The pattern matches the source, and no longer matches once the matched line is removed (the control).
function pinned(src, re, what) {
  const m = src.match(re);
  assert.ok(m, what);
  const lineStart = src.lastIndexOf('\n', m.index) + 1;
  const lineEnd = src.indexOf('\n', m.index);
  const without = src.slice(0, lineStart) + src.slice(lineEnd < 0 ? src.length : lineEnd + 1);
  assert.doesNotMatch(without, re, 'CONTROL: ' + what + ' is gone once its line is');
}

test('#11095: the app hands the board\'s reads to the widget at launch', () => {
  pinned(read('KosmosApp.swift'), /BoardClient\.teamShown\s*=\s*WidgetSnapshot\.publish\(agents:waiting:\)/,
    'the init sets BoardClient.teamShown to WidgetSnapshot.publish');
});

test('#11095: a board read gives the widget its team', () => {
  pinned(read('BoardClient.swift'), /Self\.teamShown\?\(agents,\s*waitingCount\)/, 'a board read calls teamShown with the team');
});

test('#11095: forgetting the board (another account or computer, a 401) forgets the widget\'s team too', () => {
  pinned(body(read('BoardClient.swift'), 'forgetToday'), /if clearIcon \{ Self\.teamShown\?\(nil, nil\) \}/,
    'forgetToday clears the widget\'s team when it clears the icon');
});

test('#11095: a sign-out, or a session for another account, forgets the widget\'s team', () => {
  pinned(body(read('PushNotificationManager.swift'), 'take'), /^\s*WidgetSnapshot\.forget\(\)/m,
    'take() forgets the widget\'s team when the session changes');
});

test('#11095: a first launch after an install that cleared the old session forgets the old widget team', () => {
  // kosmos-relay#1131: and a launch with no sign-in; which launches forget is WidgetSnapshot.forgetsAtLaunch, whose
  // cases ios/LogicTests/widget checks.
  pinned(read('KosmosApp.swift'),
    /if WidgetSnapshot\.forgetsAtLaunch\(FreshInstall\.outcome, session: SessionKeychain\.live\.held\(\)\) \{ WidgetSnapshot\.forget\(\) \}/,
    'the init forgets the widget\'s team when FreshInstall cleared or no sign-in is held');
  pinned(read('WidgetSnapshot.swift'), /outcome == \.cleared \|\| session == \.absent/,
    'forgetsAtLaunch forgets on a cleared install');
});

test('#11095: a phone Kosmos+ refuses (403) forgets the widget\'s team', () => {
  pinned(body(read('BoardClient.swift'), 'kosmosPlusFailed'), /^\s*Self\.teamShown\?\(nil, nil\)/m,
    'kosmosPlusFailed clears the widget\'s team on a refusal');
});
