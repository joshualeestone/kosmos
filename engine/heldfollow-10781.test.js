'use strict';
require('../test-support/tmpscope-outside-home');   // first: every mkdtemp in this file lands in a per-process dir removed on exit (#4273)

/*
 * kosmos#10781 slice 4a: a per-agent "follow the newest" choice. With the hold on, an agent the person chose starts on
 * their own Claude Code (which updates itself), whatever state the held copy is in; with the hold off nothing is
 * written; turning the hold off and on keeps the choice, and so does removing the agent (Put back can undo it);
 * dropFollow clears it, which deleting what is left of the agent and making a new agent of the name both call.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { skipOnWin32 } = require('../test-support/skip-on-win32');
const HOLD_OFFERED = skipOnWin32('it turns the hold on, and the hold is not offered on Windows in this slice (isOn is false there)');
const held = require('./heldclaude');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'heldfollow-10781-'));
let n = 0;
function board({ on = true, current = '2.1.353' } = {}) {
  const r = path.join(SANDBOX, 'b' + (n++), held.DIR);
  fs.mkdirSync(path.join(r, current), { recursive: true });
  fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
  fs.writeFileSync(path.join(r, 'current'), current + '\n');
  fs.writeFileSync(path.join(r, current, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
  return r;
}
const hold = (r, on) => fs.writeFileSync(path.join(r, 'settings.json'), JSON.stringify({ on }));
const OWN = '/usr/local/bin/claude-own';

test('an agent that follows the newest starts on the person\'s own copy; the others keep the held one', { skip: HOLD_OFFERED }, () => {
  const r = board();
  assert.strictEqual(held.pick(OWN, { root: r, name: 'ava' }).copy, 'held', 'CONTROL: before the choice, the held copy');
  assert.strictEqual(held.setFollow('ava', true, { root: r }), true);
  const got = held.pick(OWN, { root: r, name: 'ava' });
  assert.deepStrictEqual([got.copy, got.bin, got.why, got.version], ['own', OWN, held.WHY.FOLLOW, null], 'a follower\'s record names no held version: it never looked at one');
  assert.strictEqual(held.pick(OWN, { root: r, name: 'bo' }).copy, 'held', 'another agent is not affected');
  assert.strictEqual(held.pick(OWN, { root: r }).copy, 'held', 'no name, no choice to honour');
  assert.strictEqual(held.pick(OWN, { root: r, name: 'ava+blue' }).why, held.WHY.FOLLOW, 'the agent\'s session in a named world follows its choice');
  assert.strictEqual(held.pick(OWN, { root: r, name: 'bo+blue' }).copy, 'held', 'CONTROL: another agent\'s world session does not');
  assert.strictEqual(held.setFollow('ava', false, { root: r }), true);
  assert.strictEqual(held.pick(OWN, { root: r, name: 'ava' }).copy, 'held', 'turned off again');
  assert.ok(!fs.existsSync(path.join(r, 'follow.json')), 'the last name removed removes the file');
});

test('a follower never depends on the held copy: a missing program is still the follow reason', { skip: HOLD_OFFERED }, () => {
  const r = board();
  held.setFollow('ava', true, { root: r });
  fs.unlinkSync(path.join(r, '2.1.353', 'claude'));
  assert.strictEqual(held.pick(OWN, { root: r, name: 'bo' }).why, held.WHY.MISSING, 'CONTROL: the held copy is missing');
  assert.strictEqual(held.pick(OWN, { root: r, name: 'ava' }).why, held.WHY.FOLLOW);
});

test('nothing is written while the hold is off, and turning it off and on keeps the choice', { skip: HOLD_OFFERED }, () => {
  const off = board({ on: false });
  assert.strictEqual(held.setFollow('ava', true, { root: off }), false);
  assert.ok(!fs.existsSync(path.join(off, 'follow.json')));
  assert.strictEqual(held.pick(OWN, { root: off, name: 'ava' }).why, held.WHY.OFF);
  const r = board();
  held.setFollow('ava', true, { root: r });
  hold(r, false);
  held.forget('ava', { root: r });   // what a start with the hold off does (the CLI forgets the record)
  hold(r, true);
  assert.strictEqual(held.follows('ava', { root: r }), true, 'the choice survives the hold being off for a while');
});

test('dropFollow clears the choice by its exact name; forget never does; bad names are refused', { skip: HOLD_OFFERED }, () => {
  const r = board();
  held.setFollow('ava', true, { root: r });
  held.setFollow('bo', true, { root: r });
  held.forget('ava', { root: r });
  held.forget('ava', { root: r, removed: true });
  assert.strictEqual(held.follows('ava', { root: r }), true, 'forget (at a start, or at a removal Put back can undo) keeps the choice');
  assert.strictEqual(held.dropFollow('ava', { root: r }), true);
  assert.deepStrictEqual([held.follows('ava', { root: r }), held.follows('bo', { root: r })], [false, true]);
  assert.strictEqual(held.dropFollow('bo+blue', { root: r }), true);
  assert.strictEqual(held.follows('bo', { root: r }), true, 'a world session\'s leftovers never clear its agent\'s choice');
  assert.strictEqual(held.dropFollow('../x', { root: r }), false);
  assert.strictEqual(require('./create').NAME_RE.test('ava+blue'), false, 'an agent\'s own name never holds a +, so pick may split on it');
  for (const [file, re] of [['create.js', /require\('\.\/heldclaude'\)\.dropFollow\(name\)/], ['delete-leftover.js', /require\('\.\/heldclaude'\)\.dropFollow\(p\.name\)/]]) {
    assert.match(fs.readFileSync(path.join(__dirname, file), 'utf8'), re, file + ' clears the choice (a new agent of the name; deleting what is left)');
  }
  held.setFollow('bo', true, { root: r });
  for (const bad of ['', '../x', 'a/b', '.hidden', 'x'.repeat(200), null]) assert.strictEqual(held.setFollow(bad, true, { root: r }), false, String(bad));
  fs.writeFileSync(path.join(r, 'follow.json'), JSON.stringify({ agents: ['bo', '../evil', 7] }));
  assert.strictEqual(held.follows('../evil', { root: r }), false, 'a bad name in the file is ignored');
  assert.strictEqual(held.follows('bo', { root: r }), true);
  fs.writeFileSync(path.join(r, 'follow.json'), '{ not json');
  assert.strictEqual(held.follows('bo', { root: r }), false, 'an unreadable file follows nobody');
  assert.strictEqual(held.setFollow('bo', true, { root: r }), true, 'and a new choice replaces it');
  assert.strictEqual(held.follows('bo', { root: r }), true);
});

test('the supervisor\'s call passes the agent\'s name, so its choice is honoured and recorded', { skip: HOLD_OFFERED }, () => {
  const r = board();
  held.setFollow('ava', true, { root: r });
  const out = (name) => execFileSync(process.execPath, [path.join(__dirname, 'heldclaude.js'), 'pick', name, OWN, r, ''], { encoding: 'utf8' });
  assert.match(out('bo'), /^BIN .*2\.1\.353/, 'CONTROL: another agent gets the held copy');
  assert.strictEqual(out('ava'), 'BIN ' + OWN + '\n');
  assert.strictEqual(held.read('ava', { root: r }).why, held.WHY.FOLLOW, 'the record says why');
});

