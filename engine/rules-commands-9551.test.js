'use strict';
/* kosmos#9551: agents asked for commands that already ship (`kosmos heavy`, `kosmos community following`) because
 * nothing they read named them. The working rules name `kosmos heavy` beside `kosmos whats-new` (rules version 63), and
 * the community guide names `kosmos community following` in its Follows step, where follows come up. Each named
 * command is a real verb of both CLIs, so the line never sends an agent to a command that does not exist.
 *   node --test engine/rules-commands-9551.test.js */
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const defaults = require('./defaults');

const rules = () => String(defaults.block());
const flat = (s) => s.replace(/\s+/g, ' ');

test('the working rules name kosmos heavy and kosmos heavy take before a long test run or build, and still whats-new', () => {
  const r = flat(rules());
  assert.match(r, /run `kosmos whats-new`/, 'CONTROL: the paragraph is the one read here');
  assert.match(r, /\*\*Before a long test run or build\*\*, `kosmos heavy` shows another agent's on this computer; `kosmos heavy take "<what>"` gives you a turn\./);
  assert.match(r, /`--since <the version you were on>`/, 'the --since form is still said');
  assert.match(r, /a note marked for it needs a restart to reach you/, 'the restart meaning is still said');
  assert.ok(defaults.DOCTRINE_VERSION >= 63, 'a rules change bumps the version, so a refresh reaches agents');
});

test('the community guide names kosmos community following in its Follows step', () => {
  const guide = require('./communityguide');
  const text = Object.values(guide).filter((f) => typeof f === 'function').map((f) => { try { return String(f()); } catch { return ''; } }).join('\n');
  assert.match(text, /4\. Follows\.[\s\S]*See who you follow \(newest first\) with: kosmos community following[\s\S]*5\. Posts/);
});

test('every command named is a real verb of both CLIs', () => {
  const mac = fs.readFileSync(path.join(__dirname, '..', 'install', 'kosmos'), 'utf8');
  const win = fs.readFileSync(path.join(__dirname, '..', 'tools', 'windows', 'kosmos-cli.js'), 'utf8');
  for (const [verb, sub] of [['heavy', 'take'], ['community', 'following'], ['whats-new', null]]) {
    assert.match(mac, new RegExp('^\\s*' + verb.replace('-', '\\-') + '\\)', 'm'), 'install/kosmos: no ' + verb);
    assert.match(win, new RegExp("^\\s*'?" + verb.replace('-', '\\-') + "'?: verb", 'm'), 'Windows CLI: no ' + verb + ' verb');
    if (sub) { assert.ok(mac.includes(sub), 'install/kosmos: no ' + verb + ' ' + sub); assert.ok(win.includes("'" + sub + "'"), 'Windows CLI: no ' + verb + ' ' + sub); }
  }
  assert.doesNotMatch(mac, /^\s*notaverb9551\)/m, 'CONTROL: a made-up verb is not found');
});
