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
const fleet = require('../test-support/fleet');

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

test('pass: nothing due empties the held book and never asks for the board', () => {
  rem.heldLines([held('r8', 'x')], undefined, T0);
  let asked = 0;
  const p = rem.pass({ now: Date.parse('2000-01-01T00:00:00Z'), before: () => { asked += 1; return {}; } });
  assert.deepEqual(p, { results: [], lines: [] });
  assert.equal(asked, 0);
  assert.equal(rem.heldFor('homer', 'r8'), null);
});

test('pass: a due reminder to a running agent that cannot take it is held, logged and listed with the card\'s state', () => {
  const now = Date.now();
  const card = fleet.install([fleet.agent('pass-12121', { state: 'working' })]).agents[0];
  assert.equal(card.state, 'working', 'the fleet gave no working card');
  const name = card.sessionName;
  const r = rem.add(name, { when: { in: '1m' }, text: 'probe' }, now - 5 * MIN).reminder;
  const p = rem.pass({ now, before: () => ({ allowed: true, roster: [card] }), DELIVERY: { PLACED: 'placed', UNCONFIRMED: 'unconfirmed' }, deliver: () => { throw new Error('must not type'); } });
  const mine = p.results.find((x) => x.name === name);
  assert.equal(mine.act, 'held');
  assert.ok(p.lines.some((l) => l.startsWith('reminder: ' + r.id + ' to ' + name + ' held: the agent is not at its prompt, or cannot be typed into (its card reads working)')), p.lines.join(''));
  assert.match(rem.heldFor(name, r.id).because, /\(its card reads working\)$/);
  rem.cancel(name, r.id);
  rem.heldLines([]);
});

test('untellableWhy never blames the state itself: it names it beside the prompt reason, and for blocked or needs_you where to look', () => {
  assert.equal(rem.untellableWhy({ state: 'needs_you' }), 'the agent is not at its prompt, or cannot be typed into (its card reads needs_you, kosmos report show says on what)');
  assert.equal(rem.untellableWhy({ state: 'blocked' }), 'the agent is not at its prompt, or cannot be typed into (its card reads blocked, kosmos report show says on what)');
  assert.equal(rem.untellableWhy({ state: 'working' }), 'the agent is not at its prompt, or cannot be typed into (its card reads working)');
  assert.equal(rem.untellableWhy(null), 'the agent is not at its prompt, or cannot be typed into');
});

test('an error that changes its words every pass is logged at most once per gap', () => {
  const said = new Map();
  const err = (n) => ({ name: 'homer', id: 'r5', act: 'error', because: 'write failed .tmp-' + n });
  assert.equal(rem.heldLines([err(1)], said, T0).length, 1);
  assert.equal(rem.heldLines([err(2)], said, T0 + MIN).length, 0);
  assert.equal(rem.heldLines([err(3)], said, T0 + rem.HELD_LINE_GAP_MS).length, 1);
});

test('a reason with a newline in it is kept to one line', () => {
  const said = new Map();
  const lines = rem.heldLines([{ name: 'homer', id: 'r6', act: 'error', because: 'could not save\n  /tmp/x.tmp' }], said, T0);
  assert.deepEqual(lines, ['reminder: r6 to homer error: could not save /tmp/x.tmp\n']);
});
