'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11766: the open chat marks its replies seen on every read of the agent list, and must read the list that read
 * brought. `@Published` sends before the property changes, so a closure that ignores the value it is given and reads
 * `client.agents` sees the read before: the read that brings a reply never moves the Mac's cursor. The UI tests run with
 * no Mac (the cursor never moves there), so this is checked from the Swift source.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'ios', 'Kosmos', 'ChatView.swift'), 'utf8');

test('kosmos#11766: the chat marks replies seen from the list it is handed', () => {
  const hooks = SRC.match(/\.onReceive\(client\.\$agents\)\s*\{[^}]*\}/g) || [];
  assert.equal(hooks.length, 1, 'CONTROL: one list hook in the chat, found ' + hooks.length);
  assert.match(hooks[0], /\{\s*markDmSeen\(in: \$0\)\s*\}/, 'the list hook does not pass the published list: ' + hooks[0]);
});

test('kosmos#11766: markDmSeen reads the list it is given before the client\'s', () => {
  const at = SRC.indexOf('private func markDmSeen(in agents: [Board.Agent]? = nil) {');
  assert.ok(at > 0, 'CONTROL: markDmSeen(in:) was not found');
  const body = SRC.slice(at, SRC.indexOf('\n    }\n', at));
  assert.match(body, /\(agents \?\? client\.agents\)\.first \{ \$0\.session == agent\.session \}/, 'the given list is not the one read');
  assert.doesNotMatch(body.replace(/\(agents \?\? client\.agents\)/, ''), /client\.agents/, 'the body reads client.agents elsewhere');
});

test('CONTROL: the old shape is what the first check refuses', () => {
  const old = '.onReceive(client.$agents) { _ in markDmSeen() }';
  assert.doesNotMatch(old, /\{\s*markDmSeen\(in: \$0\)\s*\}/);
});
