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
  assert.equal(sn.words(at, { timeZone: 'America/Chicago' }), 'Its Claude sign-in ends Wednesday, Dec 9, 5:45 AM. Sign in again before then (Settings, AI Models), or its work stops.');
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
    cache.at = NOW; cache.value = [{ service: 's' }];
    assert.deepEqual(st.loginAdvisoriesKept(NOW + 60000), [{ service: 's' }]);
    assert.equal(st.loginAdvisoriesKept(NOW + 10 * 60000), null, 'two TTLs old');
    assert.equal(st.loginAdvisoriesKept(NOW - 1000), null, 'from the future');
    cache.at = 0;
    assert.equal(st.loginAdvisoriesKept(NOW), null, 'never read');
  } finally { Object.assign(cache, saved); }
});
