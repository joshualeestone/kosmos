'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#12121: a due reminder the sweep does not type gets a board log line saying why (reminders.heldLines), once
 * per reason, so a reminder held for a day is no longer silent. The data root is a sandbox set before any require.
 *
 *   node --test engine/reminders-heldlines-12121.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-reminders-12121-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');

const test = require('node:test');
const assert = require('node:assert/strict');
const rem = require('./reminders');

const T0 = Date.parse('2027-01-01T15:00:00Z');
const MIN = 60e3;
const held = (id, because, name = 'homer') => ({ name, id, act: 'held', because });

test('a held reminder is logged once with its reason, and not again while the reason stays the same', () => {
  const said = new Map();
  const first = rem.heldLines([held('r47', 'the agent is not running')], said, T0);
  assert.deepEqual(first, ['reminder: r47 to homer held: the agent is not running\n']);
  for (let i = 1; i <= 30; i += 1) {
    assert.deepEqual(rem.heldLines([held('r47', 'the agent is not running')], said, T0 + i * MIN), [], 'minute ' + i);
  }
});

test('a new reason is logged, but at most once per HELD_LINE_GAP_MS, so a flipping agent cannot fill the log', () => {
  const said = new Map();
  rem.heldLines([held('r1', 'the agent has only just gone idle')], said, T0);
  assert.deepEqual(rem.heldLines([held('r1', 'one line to an agent per minute')], said, T0 + MIN), [], 'too soon');
  const later = rem.heldLines([held('r1', 'one line to an agent per minute')], said, T0 + rem.HELD_LINE_GAP_MS);
  assert.deepEqual(later, ['reminder: r1 to homer held: one line to an agent per minute\n']);
});

test('missed and error are logged at once, even inside the gap; a typed reminder clears its mark', () => {
  const said = new Map();
  rem.heldLines([held('r2', 'the agent is not running')], said, T0);
  const missed = rem.heldLines([{ name: 'homer', id: 'r2', act: 'missed', because: 'not delivered within a day of its time' }], said, T0 + MIN);
  assert.deepEqual(missed, ['reminder: r2 to homer missed: not delivered within a day of its time\n']);
  rem.heldLines([held('r3', 'the agent is not running')], said, T0);
  assert.deepEqual(rem.heldLines([{ name: 'homer', id: 'r3', act: 'tell', reached: true }], said, T0 + MIN), []);
  assert.equal(said.has('homer#r3'), false);
});

test('keys for reminders no longer due are dropped; the same id for another agent is its own line', () => {
  const said = new Map();
  rem.heldLines([held('r1', 'x'), held('r1', 'x', 'mara')], said, T0);
  assert.equal(said.size, 2);
  rem.heldLines([held('r1', 'x', 'mara')], said, T0 + MIN);
  assert.deepEqual([...said.keys()], ['mara#r1']);
});

test('bad input never throws and logs nothing', () => {
  assert.deepEqual(rem.heldLines(null, new Map(), T0), []);
  assert.deepEqual(rem.heldLines([null, {}, { name: 1, id: 'r1', act: 'held' }], undefined, T0), []);
});

test('end to end: a reminder the sweep holds (Kosmos may not type now) comes out as one held line', () => {
  const now = Date.now();
  const r = rem.add('homer', { when: { in: '1m' }, text: 'probe' }, now - 5 * MIN);
  assert.equal(r.ok, true, JSON.stringify(r));
  const said = new Map();
  const swept = rem.sweep({ now, roster: [], allowed: false, DELIVERY: { PLACED: 'placed', UNCONFIRMED: 'unconfirmed' } });
  const lines = rem.heldLines(swept.results, said, now);
  assert.equal(lines.length, 1, JSON.stringify(swept.results));
  assert.match(lines[0], /^reminder: r\d+ to homer held: Kosmos does not type into agents now\n$/);
});

test('heldFor gives the current reason at once, inside the log gap too, with the time that reason began', () => {
  rem.heldLines([held('r9', 'the agent is not running')], undefined, T0);
  assert.equal(rem.heldFor('homer', 'r9').because, 'the agent is not running');
  assert.deepEqual(rem.heldLines([held('r9', 'the agent has only just gone idle')], undefined, T0 + MIN), [], 'the log waits for the gap');
  assert.deepEqual(rem.heldFor('homer', 'r9'), { because: 'the agent has only just gone idle', since: new Date(T0 + MIN).toISOString() });
  assert.deepEqual(rem.heldLines([held('r9', 'the agent has only just gone idle')], undefined, T0 + 5 * MIN), [], 'same reason, no line');
  assert.equal(rem.heldFor('homer', 'r9').since, new Date(T0 + MIN).toISOString(), 'since stays when the reason stays');
  rem.heldLines([], undefined, T0 + 6 * MIN);
  assert.equal(rem.heldFor('homer', 'r9'), null, 'no longer due: gone from the book');
});
