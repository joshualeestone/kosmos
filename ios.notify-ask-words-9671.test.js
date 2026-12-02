'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
// kosmos#9671: Josh's words for the iPhone notifications card (12-01 20:11 CST), word for word. Any change to them is his.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, 'ios', 'Kosmos', 'AgentsView.swift'), 'utf8');
const ask = (() => {
  const at = SRC.indexOf('private var notifyAsk: some View');
  assert.ok(at > 0, 'PRE-CONTROL: the notifications card (notifyAsk) is in AgentsView.swift');
  return SRC.slice(at, SRC.indexOf('\n    }\n', at));
})();
const texts = [...ask.matchAll(/Text\("((?:[^"\\]|\\.)*)"\)|Button\("((?:[^"\\]|\\.)*)"\)/g)].map((m) => m[1] || m[2]);

test('the notifications card says exactly Josh\'s words, in his order', () => {
  assert.deepStrictEqual(texts, [
    'Get notifications from your agents',
    'Kosmos will notify you when an agent sends you a message or needs something from you.',
    'Turn on notifications',
    'Not now',
  ]);
});

test('the old words are gone from the iPhone app', () => {
  const dir = path.join(__dirname, 'ios', 'Kosmos');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.swift'))) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.ok(!/Get a buzz when an agent needs you|asks you something or needs your permission/.test(s), f + ' still has the old words');
  }
});

test('the board\'s main phone-notifications switch says Josh\'s words (second change, 12-01 20:13)', () => {
  const page = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
  const row = page.slice(page.indexOf('id="phone-notify-row"'), page.indexOf('id="phone-notify-toggle"'));
  assert.ok(row.length > 0 && row.length < 2000, 'PRE-CONTROL: the board\'s switch row was found');
  assert.ok(row.includes('<b>Agent Notifications</b>'), 'the label: ' + row);
  assert.ok(row.includes('>Kosmos will notify you when an agent sends you a message or needs something from you. '), 'the line: ' + row);
  assert.ok(!/Buzz my phone|never what they said/.test(row), 'the old words are gone: ' + row);
});
