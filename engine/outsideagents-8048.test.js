'use strict';
require('../test-support/tmpscope'); // required first in every suite file (#9104)
/* kosmos#8048: the account of a running agent Kosmos did not start, read from its own session. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const o = require('./outsideagents');

const { agent, install } = require('../test-support/fleet');
const BOARD = install([agent('ada', { state: 'idle' }), agent('ben', { state: 'idle' }), agent('cy', { state: 'idle', runner: 'codex', command: 'node', screen: '› Ask Codex to do anything\n' })]);
test.after(() => BOARD.restore());
const ROSTER = BOARD.agents;
test.beforeEach(() => o.resetForTests());
const F = path.resolve('/acct/f');
const missing = (...names) => (n) => names.includes(n);
const login = (map) => async (target) => { const k = Object.keys(map).find((n) => String(target).startsWith(n)); const v = k ? map[k] : null; if (v instanceof Error) throw v; return v; };

test('fixture: ada and ben are running Claude agents of ours, cy is not Claude', () => {
  assert.deepEqual(o.outsideOf(ROSTER, { jobMissing: () => true }).map((x) => x.name).sort(), ['ada', 'ben']);
});

test('only an agent with no Kosmos job is read; one whose job cannot be read is left to the walk', () => {
  assert.deepEqual(o.outsideOf(ROSTER, { jobMissing: missing('ada') }).map((x) => x.name), ['ada']);
  assert.deepEqual(o.outsideOf(ROSTER, { jobMissing: () => { throw new Error('unreadable'); } }), []);
  assert.deepEqual(o.outsideOf(ROSTER.map((c) => ({ ...c, isNamedOurs: false })), { jobMissing: () => true }), [], 'a stranger\'s window');
  assert.deepEqual(o.outsideOf(null), []);
});

test('before a read every one is unread; after it, each is on its own account, the default when none is set', async () => {
  const jm = missing('ada', 'ben');
  assert.deepEqual(o.known(ROSTER, { jobMissing: jm }).unread.sort(), ['ada', 'ben']);
  assert.equal(await o.refresh(ROSTER, { jobMissing: jm, login: login({ ada: { ccd: '/acct/f/' }, ben: { ccd: undefined } }) }), 2);
  const k = o.known(ROSTER, { jobMissing: jm });
  assert.deepEqual(k.unread, []);
  assert.deepEqual(k.on(F, false), ['ada']);
  assert.deepEqual(k.on('/acct/other', false), [], 'CONTROL: another account');
  assert.deepEqual(k.on('/home/.claude', true), ['ben'], 'an unset folder is the default account');
  assert.deepEqual(k.on('/home/.claude', false), []);
  assert.deepEqual(o.known(ROSTER, { jobMissing: missing('ben') }).on(F, false), [], 'an agent that has a job again is the walk\'s');
});

test('a session that names no sure account is on none and is not unread; a failed read keeps the last answer, then goes stale', async () => {
  const jm = missing('ada', 'ben');
  let t = 1000;
  const now = () => t;
  await o.refresh(ROSTER, { jobMissing: jm, now, login: login({ ada: { ccd: '/acct/f' }, ben: null }) });
  let k = o.known(ROSTER, { jobMissing: jm, now });
  assert.deepEqual([k.unread, k.on(F, false)], [[], ['ada']]);
  t += 60000;
  await o.refresh(ROSTER, { jobMissing: jm, now, login: login({ ada: new Error('ps failed'), ben: null }) });
  assert.deepEqual(o.known(ROSTER, { jobMissing: jm, now }).on(F, false), ['ada'], 'one failed read kept the last answer');
  t = 1000 + o.MAX_AGE_MS;
  k = o.known(ROSTER, { jobMissing: jm, now });
  assert.deepEqual(k.on(F, false), [], 'too old to say');
  assert.ok(k.unread.includes('ada'), 'too old is unread again, so its account is asked');
});

test('a reading belongs to the pane it was taken from: the agent in another pane is unread', async () => {
  const jm = missing('ada');
  await o.refresh(ROSTER, { jobMissing: jm, login: login({ ada: { ccd: '/acct/f' } }) });
  const moved = ROSTER.map((c) => (c.sessionName === 'ada' ? { ...c, target: 'ada-new:0.0' } : c));
  assert.deepEqual(o.known(moved, { jobMissing: jm }).unread, ['ada']);
});

test('one refresh at a time: a second call joins the first', async () => {
  let asked = 0, open;
  const gate = new Promise((r) => { open = r; });
  const deps = { jobMissing: missing('ada'), login: async () => { asked += 1; await gate; return { ccd: '/acct/f' }; } };
  const a = o.refresh(ROSTER, deps), b = o.refresh(ROSTER, deps);
  open();
  await Promise.all([a, b]);
  assert.equal(asked, 1);
});
