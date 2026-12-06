'use strict';
require('../test-support/tmpscope'); // required first in every suite file (#9104)
process.env.AGENT_WORKFORCE_LAUNCH = require('node:path').join(require('node:os').tmpdir(), 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs (this file's own temp folder)
/* kosmos#8048: the account of a running agent Kosmos did not start, read from its own session. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const o = require('./outsideagents');

const { agent, install } = require('../test-support/fleet');
const BOARD = install([agent('ada', { state: 'idle' }), agent('roo', { state: 'idle' }), agent('cy', { state: 'idle', runner: 'codex', command: 'node', screen: '› Ask Codex to do anything\n' })]);
test.after(() => BOARD.restore());
const ROSTER = BOARD.agents;
test.beforeEach(() => o.resetForTests());
const F = path.resolve('/acct/f');
const missing = (...names) => (n) => names.includes(n);
const login = (map) => async (target) => { const k = Object.keys(map).find((n) => String(target).startsWith(n)); const v = k ? map[k] : null; if (v instanceof Error) throw v; return v; };

test('fixture: ada and roo are running Claude agents of ours, cy is not Claude', () => {
  assert.deepEqual(o.outsideOf(ROSTER, { jobMissing: () => true }).map((x) => x.name).sort(), ['ada', 'roo']);
});

test('only an agent with no Kosmos job is read; one whose job cannot be read is left to the walk', () => {
  assert.deepEqual(o.outsideOf(ROSTER, { jobMissing: missing('ada') }).map((x) => x.name), ['ada']);
  assert.deepEqual(o.outsideOf(ROSTER, { jobMissing: () => { throw new Error('unreadable'); } }), []);
  assert.deepEqual(o.outsideOf(ROSTER.map((c) => ({ ...c, isNamedOurs: false })), { jobMissing: () => true }), [], 'a stranger\'s window');
  assert.deepEqual(o.outsideOf(null), []);
});

test('before a read every one is unread; after it, each is on its own account, the default when none is set', async () => {
  const jm = missing('ada', 'roo');
  assert.deepEqual(o.known(ROSTER, { jobMissing: jm }).unread.sort(), ['ada', 'roo']);
  assert.equal(await o.refresh(ROSTER, { jobMissing: jm, login: login({ ada: { ccd: '/acct/f/' }, roo: { ccd: undefined } }) }), 2);
  const k = o.known(ROSTER, { jobMissing: jm });
  assert.deepEqual(k.unread, []);
  assert.deepEqual(k.on(F, false), ['ada']);
  assert.deepEqual(k.on('/acct/other', false), [], 'CONTROL: another account');
  assert.deepEqual(k.on('/home/.claude', true), ['roo'], 'an unset folder is the default account');
  assert.deepEqual(k.on('/home/.claude', false), []);
  assert.deepEqual(o.known(ROSTER, { jobMissing: missing('roo') }).on(F, false), [], 'an agent that has a job again is the walk\'s');
});

test('a session on no login is on none and is not unread', async () => {
  const jm = missing('ada');
  await o.refresh(ROSTER, { jobMissing: jm, login: login({ ada: { none: true } }) });
  const k = o.known(ROSTER, { jobMissing: jm });
  assert.deepEqual([k.unread, k.on(F, false), k.on('/x/.claude', true)], [[], [], []]);
});

test('a failed look keeps the last answer for a while, then is unread, then is counted where it was last read', async () => {
  const jm = missing('ada');
  let t = 1000;
  const now = () => t;
  const look = (v) => o.refresh(ROSTER, { jobMissing: jm, now, login: login({ ada: v }) });
  const said = () => { const k = o.known(ROSTER, { jobMissing: jm, now }); return k.unread.length ? 'unread' : k.on(F, false).length ? 'f' : k.on('/x/.claude', true).length ? 'default' : 'none'; };
  await look(null);
  assert.equal(said(), 'unread', 'a first look that failed is not "on no account"');
  await look(new Error('ps failed'));
  assert.equal(said(), 'unread');
  await look({ ccd: '/acct/f' });
  assert.equal(said(), 'f');
  t += 60000; await look(null); await look(null); await look(null); await look(null);
  assert.equal(said(), 'f', 'failed looks keep the last answer while it is fresh');
  t = 2000 + 60000 + o.MAX_AGE_MS;
  assert.equal(said(), 'unread', 'too old to say');
  for (let i = 1; i < o.FAILS_MAX; i += 1) { await look(null); assert.equal(said(), 'unread', 'failed look ' + i + ' after the answer went stale'); }
  await look(null);
  assert.equal(said(), 'f', 'review 3: counted on the account it was last read on, so that account is still asked');
  t += 2 * o.MAX_AGE_MS; await look(null);
  assert.equal(said(), 'f', 'review 2: it stays there, rather than going unread again once that is old');
  await look({ ccd: undefined });
  assert.equal(said(), 'default', 'CONTROL: a good look is believed at once');
});

test('a link to an account folder is the account it points at', { skip: require('../test-support/skip-on-win32').skipOnWin32('it makes a symbolic link, which a Windows account may not') }, async () => {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'outside-8048-'));
  fs.mkdirSync(path.join(dir, 'real'));
  fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link'));
  const jm = missing('ada');
  try {
    await o.refresh(ROSTER, { jobMissing: jm, login: login({ ada: { ccd: path.join(dir, 'link') } }) });
    assert.deepEqual(o.known(ROSTER, { jobMissing: jm }).on(path.join(dir, 'real'), false), ['ada']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('review 4: a roster that could not be read keeps what was read, rather than forgetting every agent', async () => {
  const jm = missing('ada');
  await o.refresh(ROSTER, { jobMissing: jm, login: login({ ada: { ccd: '/acct/f' } }) });
  assert.equal(await o.refresh(null, { jobMissing: jm, login: login({}) }), 0);
  assert.deepEqual(o.known(ROSTER, { jobMissing: jm }).on(F, false), ['ada'], 'a failed roster read wiped the readings');
  await o.refresh([], { jobMissing: jm, login: login({}) });
  assert.deepEqual(o.known(ROSTER, { jobMissing: jm }).unread, ['ada'], 'CONTROL: a roster read as empty does replace them');
});

test('what the poll waits on always settles: a hung read ends at its bound, a throw costs only the read, and it is not read when not allowed', async () => {
  let asked = 0;
  const refresh = () => { asked += 1; return Promise.resolve(); };
  await o.settled({ allowed: () => false, roster: () => ROSTER, refresh });
  assert.equal(asked, 0);
  await o.settled({ allowed: () => true, roster: () => ROSTER, refresh });
  assert.equal(asked, 1, 'CONTROL: allowed, it is read');
  await o.settled({ allowed: () => { throw new Error('x'); }, roster: () => ROSTER, refresh });
  await o.settled({ allowed: () => true, roster: () => { throw new Error('x'); }, refresh });
  await o.settled({ allowed: () => true, roster: () => ROSTER, refresh: () => Promise.reject(new Error('x')) });
  await o.settled({ allowed: () => true, roster: () => ROSTER, refresh: () => new Promise(() => {}), ms: 20 });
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

test('review 2: the read runs only where the poll may run live and auto-balance is on; a throw in any part is no', () => {
  const yes = () => true, no = () => false, boom = () => { throw new Error('x'); };
  assert.equal(o.readAllowed({ live: yes, poll: yes, autobalanceOn: yes }), true, 'CONTROL: all three, it runs');
  for (const k of ['live', 'poll', 'autobalanceOn']) {
    assert.equal(o.readAllowed({ live: yes, poll: yes, autobalanceOn: yes, [k]: no }), false, k + ' off');
    assert.equal(o.readAllowed({ live: yes, poll: yes, autobalanceOn: yes, [k]: boom }), false, k + ' threw');
    assert.equal(o.readAllowed({ live: yes, poll: yes, autobalanceOn: yes, [k]: () => 1 }), false, k + ' not exactly true');
  }
});

test('review 2: the timed step reads first, ticks after the read settles, then schedules the next with what the tick did', async () => {
  const order = [];
  let open;
  const gate = new Promise((r) => { open = r; });
  const step = o.pollAfter({ allowed: () => true, roster: () => ROSTER, refresh: async () => { order.push('read'); await gate; order.push('read done'); },
    tick: () => { order.push('tick'); return true; }, next: (started) => order.push('next ' + started) });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(order, ['read'], 'the tick ran before the read settled');
  open();
  assert.equal(await step, true);
  assert.deepEqual(order, ['read', 'read done', 'tick', 'next true']);
});

test('review 2: the timed step always reaches next: a hung read, a throwing tick, a read not allowed', async () => {
  const seen = [];
  await o.pollAfter({ allowed: () => true, roster: () => ROSTER, refresh: () => new Promise(() => {}), ms: 20, tick: () => true, next: (s) => seen.push('hung ' + s) });
  await o.pollAfter({ allowed: () => true, roster: () => ROSTER, refresh: async () => {}, tick: () => { throw new Error('x'); }, next: (s) => seen.push('threw ' + s) });
  let read = 0;
  await o.pollAfter({ allowed: () => false, roster: () => ROSTER, refresh: async () => { read += 1; }, tick: () => false, next: (s) => seen.push('off ' + s) });
  assert.deepEqual(seen, ['hung true', 'threw false', 'off false']);
  assert.equal(read, 0, 'read while not allowed');
  assert.equal(await o.pollAfter({ allowed: () => true, roster: () => ROSTER, refresh: async () => {}, tick: () => true, next: () => { throw new Error('x'); } }), true, 'a throw in next rejected the step');
  assert.equal(await o.pollAfter({ allowed: () => true, roster: () => ROSTER, refresh: async () => {}, tick: () => true }), true, 'no next (the first read)');
});

test('one never read is none only after three failed looks in a row, and stays none', async () => {
  const jm = missing('ada');
  let t = 1000;
  const now = () => t;
  const look = () => o.refresh(ROSTER, { jobMissing: jm, now, login: login({ ada: null }) });
  const said = () => { const k = o.known(ROSTER, { jobMissing: jm, now }); return k.unread.length ? 'unread' : k.on(F, false).length || k.on('/x/.claude', true).length ? 'on one' : 'none'; };
  for (let i = 1; i < o.FAILS_MAX; i += 1) { await look(); assert.equal(said(), 'unread', 'failed look ' + i); }
  await look();
  assert.equal(said(), 'none', 'one that can never be read does not have every account asked for ever');
  t += 2 * o.MAX_AGE_MS; await look();
  assert.equal(said(), 'none', 'it stays none, rather than going unread again once its none is old');
});
