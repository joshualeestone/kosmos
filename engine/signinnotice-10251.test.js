'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#10251: one phone notice a few days before an agent's Claude sign-in ends. Advisories are built by the real
   loginexpiry.advisoriesFor from a stand-in credential reader, so each one has the shape the board's snapshot gives. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const le = require('./loginexpiry');
const sn = require('./signinnotice');
const pn = require('./phonenotice');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-06T21:00:00.000Z');

/** Real advisories for accounts: [{ ccd, agents, endsIn (ms from NOW) }]. */
function advisories(accounts) {
  const ends = new Map(accounts.map((a) => [le.serviceNameFor(a.ccd), NOW + a.endsIn]));
  const readCred = (service) => (ends.has(service)
    ? JSON.stringify({ claudeAiOauth: { refreshTokenExpiresAt: ends.get(service), expiresAt: NOW + 3600000 } }) : null);
  return le.advisoriesFor({ accounts: accounts.map((a) => ({ ccd: a.ccd, agents: a.agents })), now: NOW, readCred })
    .map((a) => ({ ...a, names: a.agents.map((n) => n.toUpperCase()) }));
}
test.beforeEach(() => sn.resetForTests());

function bookFile() { return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'signin-10251-')), 'signin-notices.json'); }
function recorder(answer = true) {
  const calls = [];
  return { calls, notify: (ev) => { calls.push(ev); return typeof answer === 'function' ? answer(ev) : answer; } };
}

test('kosmos#10251: a sign-in with 2 days left is told once, naming the agent and the date; a fresh one is not', () => {
  const file = bookFile();
  const advs = advisories([{ ccd: null, agents: ['ada', 'bo'], endsIn: 2 * DAY + 3600000 }, { ccd: '/x/fresh', agents: ['cy'], endsIn: 4 * DAY + 3600000 }]);
  assert.equal(advs.length, 2, 'both accounts are inside the board notice window');
  const r = recorder();
  const done = sn.sweepOnce({ advisories: advs, file, now: NOW, notify: r.notify });
  assert.equal(r.calls.length, 1);
  const ev = r.calls[0];
  assert.deepEqual({ kind: ev.kind, signin: ev.signin, agent: ev.agent, session: ev.session, project: ev.project },
    { kind: 'needs_you', signin: true, agent: 'ADA', session: 'ada', project: null });
  assert.equal(ev.id, 'signin:' + new Date(NOW + 2 * DAY + 3600000).toISOString() + ':ada');
  assert.deepEqual(done, [{ service: le.serviceNameFor(null), session: 'ada', act: 'told' }]);
  // the next minute, and after a board restart (a new read of the same book file): nothing more
  sn.sweepOnce({ advisories: advs, file, now: NOW + 60000, notify: r.notify });
  sn.sweepOnce({ advisories: advisories([{ ccd: null, agents: ['ada'], endsIn: 2 * DAY + 3600000 }]), file, now: NOW + 120000, notify: r.notify });
  assert.equal(r.calls.length, 1);
});

test('kosmos#10251: the fresh account is told once it reaches 3 days left, not before', () => {
  const file = bookFile();
  const r = recorder();
  const ends = 4 * DAY - 1;   // 3 whole days and a bit
  sn.sweepOnce({ advisories: advisories([{ ccd: '/x/a', agents: ['ada'], endsIn: 4 * DAY + 1 }]), file, now: NOW, notify: r.notify });
  assert.equal(r.calls.length, 0, '4 whole days left is not yet a warning');
  sn.sweepOnce({ advisories: advisories([{ ccd: '/x/a', agents: ['ada'], endsIn: ends }]), file, now: NOW, notify: r.notify });
  assert.equal(r.calls.length, 1);
});

test('kosmos#10251: a new sign-in moves the date, and its approach is told again', () => {
  const file = bookFile();
  const r = recorder();
  sn.sweepOnce({ advisories: advisories([{ ccd: null, agents: ['ada'], endsIn: DAY }]), file, now: NOW, notify: r.notify });
  sn.sweepOnce({ advisories: advisories([{ ccd: null, agents: ['ada'], endsIn: 2 * DAY }]), file, now: NOW, notify: r.notify });
  assert.equal(r.calls.length, 2);
  assert.notEqual(r.calls[0].id, r.calls[1].id);
});

test('kosmos#10251: a notice not handed on is not recorded, so it is sent once phone notices can take it', () => {
  const file = bookFile();
  let open = false;
  const r = recorder(() => open);
  const advs = advisories([{ ccd: null, agents: ['ada'], endsIn: DAY }]);
  assert.deepEqual(sn.sweepOnce({ advisories: advs, file, now: NOW, notify: r.notify }).map((d) => d.act), ['not-sent']);
  assert.equal(fs.existsSync(file), false, 'nothing recorded');
  open = true;
  sn.sweepOnce({ advisories: advs, file, now: NOW + 60000, notify: r.notify });
  sn.sweepOnce({ advisories: advs, file, now: NOW + 120000, notify: r.notify });
  assert.equal(r.calls.length, 2, 'tried until taken, then never again');
});

test('kosmos#10251: an ended sign-in, an unread snapshot or no agent sends nothing', () => {
  const file = bookFile();
  const r = recorder();
  sn.sweepOnce({ advisories: advisories([{ ccd: null, agents: ['ada'], endsIn: -60000 }]), file, now: NOW, notify: r.notify });
  sn.sweepOnce({ advisories: null, file, now: NOW, notify: r.notify });
  sn.sweepOnce({ advisories: advisories([{ ccd: null, agents: [], endsIn: DAY }]), file, now: NOW, notify: r.notify });
  assert.equal(r.calls.length, 0);
});

test('kosmos#10251: a told date a week gone is dropped from the book', () => {
  const file = bookFile();
  fs.writeFileSync(file, JSON.stringify({ old: { endsAt: NOW - 8 * DAY, toldAt: NOW - 10 * DAY }, kept: { endsAt: NOW - DAY, toldAt: NOW - 3 * DAY } }));
  sn.sweepOnce({ advisories: [], file, now: NOW, notify: () => true });
  assert.deepEqual(Object.keys(sn.readBook(file)), ['kept']);
});

test('kosmos#10251: the phone asks with the id and gets words naming the date; a broken date gets none', () => {
  const at = '2026-12-09T11:45:00.000Z';
  assert.deepEqual(pn.parseId('signin:' + at + ':ada'), { kind: 'signin', at, session: 'ada' });
  const got = pn.wordsFor('signin:' + at + ':ada');
  assert.equal(got.kind, 'signin');
  assert.equal(got.session, 'ada');
  assert.match(got.text, /^Its Claude sign-in ends .+\. Sign in again before then \(Settings, AI Models\), or its work stops\.$/);
  assert.equal(sn.words(at, { timeZone: 'America/Chicago' }), 'Its Claude sign-in ends Wednesday, Dec 9, 5:45 AM CST. Sign in again before then (Settings, AI Models), or its work stops.');
  assert.deepEqual(pn.explain('signin:soon:ada'), { got: null, why: 'malformed-id' });
});

test('kosmos#10251: the sign-in notice keeps its own phone window, and the flag never reaches the phone', () => {
  const pnf = require('./phonenotify');
  const own = pnf.routeFor({ kind: 'needs_you', session: 'a' });
  const signin = pnf.routeFor({ kind: 'needs_you', signin: true, session: 'a' });
  assert.equal(signin.cls, 'needs_you_signin');
  assert.notEqual(signin.cls, own.cls);
  assert.equal(signin.sw, own.sw, 'the same Settings switch as any needs-you');
  assert.ok(!('signin' in pnf.payload('n', { kind: 'needs_you', signin: true, id: 'x', agent: 'a', session: 'a' })));
});

test('kosmos#10251: status keeps the last read login notices for two TTLs, then says it has none', () => {
  const st = require('./status');
  const cache = st._loginAdvCacheForTests();
  const saved = { ...cache };
  try {
    cache.at = NOW; cache.value = [{ service: 's' }]; cache.gen = le.loginGeneration();
    assert.deepEqual(st.loginAdvisoriesKept(NOW + 60000), [{ service: 's' }]);
    assert.equal(st.loginAdvisoriesKept(NOW + 10 * 60000), null, 'two TTLs old');
    assert.equal(st.loginAdvisoriesKept(NOW - 1000), null, 'from the future');
    le.loginChanged();
    assert.equal(st.loginAdvisoriesKept(NOW + 60000), null, 'a sign-in since it was read');
    cache.at = 0;
    assert.equal(st.loginAdvisoriesKept(NOW), null, 'never read');
  } finally { Object.assign(cache, saved); }
});

test('kosmos#10251 review 1: a book that cannot be written still tells once per board run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signin-10251-'));
  const plain = path.join(dir, 'a-file');
  fs.writeFileSync(plain, 'x');
  const file = path.join(plain, 'signin-notices.json');   // under a file: never writable
  const r = recorder();
  const advs = advisories([{ ccd: null, agents: ['ada'], endsIn: DAY }]);
  for (let i = 0; i < 5; i++) sn.sweepOnce({ advisories: advs, file, now: NOW + i * 60000, notify: r.notify });
  assert.equal(r.calls.length, 1);
  assert.equal(fs.existsSync(file), false);
});

/** signinnotice.tick with fakes: what it called, in order. */
function board({ allowed = true, env = {}, roster = [], advs = null, sent = true } = {}) {
  const calls = [];
  const file = bookFile();
  return {
    calls,
    run: () => sn.tick({
      allowed: () => { calls.push('allowed'); return allowed; },
      env,
      roster: async () => { calls.push('roster'); return roster; },
      advisories: (now) => { calls.push('advisories@' + now); return advs; },
      happened: (ev) => { calls.push('happened ' + ev.id); return sent; },
      remember: (session, id) => calls.push('remember ' + session + ' ' + id),
      log: (line) => calls.push(line),
      file,
      now: () => NOW,
    }),
  };
}

test('kosmos#10251 review 1: the board tick reads the roster, then the notices, and remembers only a notice handed on', async () => {
  const advs = advisories([{ ccd: null, agents: ['ada'], endsIn: DAY }]);
  const id = sn.idFor(NOW + DAY, 'ada');
  const b = board({ advs });
  assert.deepEqual((await b.run()).map((d) => d.act), ['told']);
  assert.deepEqual(b.calls.slice(0, 5), ['allowed', 'roster', 'advisories@' + NOW, 'happened ' + id, 'remember ada ' + id]);
  assert.match(b.calls[5], /^signin-notice: told the phone that ada's Claude sign-in ends /);
  sn.resetForTests();
  const unsent = board({ advs, sent: false });
  await unsent.run();
  assert.ok(!unsent.calls.some((c) => c.startsWith('remember')), 'a notice not handed on is not remembered');
});

test('kosmos#10251 review 1: the board tick does nothing behind the brake, before live execution, or with no reading', async () => {
  const advs = advisories([{ ccd: null, agents: ['ada'], endsIn: DAY }]);
  for (const opts of [{ env: { AGENT_WORKFORCE_SIGNIN_NOTICE_OFF: '1' } }, { allowed: false }, { roster: null }]) {
    const b = board({ advs, ...opts });
    assert.equal(await b.run(), null, JSON.stringify(opts));
    assert.ok(!b.calls.some((c) => c.startsWith('happened') || c.startsWith('advisories')), JSON.stringify(opts));
  }
});
