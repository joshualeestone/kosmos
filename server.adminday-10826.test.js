'use strict';
/**
 * kosmos#10826 (an admin's first day), the board's half of the app items, real requests against the board:
 *   item 3: /api/org/adminkey offers a key (and says "finish signing in" for one) only on an admin's computer;
 *   item 4: /api/policy names the AI providers the company's policy allows, so AI Policies can say so;
 *   item 5: /api/policy sends their ids too, so New agent can open on one the list allows without a GET of /api/org.
 *   node --test server.adminday-10826.test.js
 */
require('./test-support/tmpscope');   // first, so every temp dir this file makes is contained and removed
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminday-10826-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminday-10826-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminday-10826-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminday-10826-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminday-10826-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const store = require('./engine/store');
const oe = require('./engine/orgenroll');
const ak = require('./engine/adminkey');
const op = require('./engine/orgpolicy');
const es = require('./engine/enrolsign');
const remote = require('./engine/remote');

test.before(async () => { await start(0); });
test.after(() => {
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_LAUNCH]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ }
  }
});

async function call(method, p, headers, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { method, headers: { 'content-type': 'application/json', ...(headers || {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  let json = null; try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}
const SCREEN = { 'sec-fetch-site': 'same-origin' };
const enrollmentFile = () => path.join(store.ROOT, oe.ENROLLMENT_FILE);
const recordFile = () => path.join(store.ROOT, 'admin-key.json');
const keyDir = () => path.join(store.ROOT, 'admin-key');
const enroll = (role, kind) => fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme', ...(kind ? { kind } : {}) },
  role, world: oe.worldId(), enrolledAt: '2026-12-11T00:00:00.000Z' }));
const REC = { v: 1, org: 'org_1', adminId: 'ada@example.com', personId: 'ada@example.com', keyType: 'se-p256',
  key: '046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5',
  keyFile: 'admin-0123456789abcdef.key', createdAt: 1 };
const keep = (rec) => {
  fs.writeFileSync(recordFile(), JSON.stringify(rec), { mode: 0o600 });
  fs.mkdirSync(keyDir(), { recursive: true });
  fs.writeFileSync(path.join(keyDir(), rec.keyFile), 'a key blob', { mode: 0o600 });
};
const clear = () => { fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(recordFile(), { force: true }); fs.rmSync(keyDir(), { recursive: true, force: true }); };

// A build that can make a key, signed in or not: the two states the admin key block used to show to every member.
function stage(t, { signedIn }) {
  const was = { helperPath: es.helperPath, enrolled: remote.enrolled, read: remote.read };
  t.after(() => { es.helperPath = was.helperPath; remote.enrolled = was.enrolled; remote.read = was.read; clear(); });
  es.helperPath = () => '/stand-in/kosmos-se';
  remote.read = () => ({ ...was.read(), email: 'ada@example.com' });
  remote.enrolled = () => signedIn;
}

test('#10826 item 3: a member is not offered an admin key; CONTROL: an admin on the same computer is', async (t) => {
  stage(t, { signedIn: true });
  enroll('member');
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, member: true });
  enroll('admin');
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: true, key: null });
});

test('#10826 item 3: a member is not told to finish signing in for a key; CONTROL: an admin still is', async (t) => {
  stage(t, { signedIn: false });
  enroll('member');
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, member: true });
  enroll('admin');
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.signIn });
});

test('#10826 item 3: a key already kept here is still shown on a member\'s computer, and its stuck states still said', async (t) => {
  stage(t, { signedIn: true });
  enroll('member');
  keep(REC);
  const got = (await call('GET', '/api/org/adminkey', SCREEN)).json;
  assert.equal(got.offer, false);
  assert.ok(got.key && typeof got.key === 'object', 'a kept key was hidden from a member');
  keep({ ...REC, org: 'org_2' });
  // Said without the promise of a new key, which a member is never offered; CONTROL: an admin keeps the promise.
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.otherOrgMember, aside: true, member: true });
  enroll('admin');
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.otherOrg, aside: true });
});

test('#10826 item 3: setting a stuck key aside on a member\'s computer promises no new one; CONTROL: on an admin\'s it does', async (t) => {
  stage(t, { signedIn: true });
  for (const [role, want] of [['member', ak.SAY.asideMember], ['admin', ak.SAY.aside]]) {
    enroll(role);
    keep({ ...REC, org: 'org_2' });
    const r = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
    assert.equal(r.status, 200, role);
    assert.deepEqual(r.json, { ok: true, because: want }, role);
  }
});

test('#10826 item 3: withoutMake words the stuck lines for a member, and a build with no helper still wins', () => {
  for (const k of ['otherOrg', 'unreadable', 'keyGone', 'otherAccount', 'aside']) {
    assert.equal(ak.withoutMake(ak.SAY[k], true, false), ak.SAY[k + 'Member'], k);
    assert.ok(!/make a new one|make one for your company/.test(ak.SAY[k + 'Member']), k + ' still promises a key');
    assert.equal(ak.withoutMake(ak.SAY[k], true), ak.SAY[k], 'admin is the default: ' + k);
    assert.equal(ak.withoutMake(ak.SAY[k], false, false), ak.SAY[k + 'NoMake'], 'no helper: ' + k);
  }
  assert.equal(ak.withoutMake(ak.SAY.signIn, true, false), ak.SAY.signIn, 'other lines pass through');
});

function policyStub(t, providers) {
  const was = op.current;
  t.after(() => { op.current = was; clear(); });
  op.current = () => ({ providers_allowed: providers });
}

test('#10826 items 4 and 5: an enrolled computer gets the allowed providers on /api/policy (names and ids); /api/org keeps its names', async (t) => {
  policyStub(t, ['openai']);
  enroll('member');
  const pol = await call('GET', '/api/policy', SCREEN);
  assert.equal(pol.status, 200);
  assert.deepEqual(pol.json.providers, { names: [op.providerName('openai')], ids: ['openai'], kind: 'company' });
  const org = (await call('GET', '/api/org', SCREEN)).json;
  assert.deepEqual(org.allowedProviderNames, [op.providerName('openai')]);
});

test('#10826 item 5: reading /api/policy spends no one-time note; CONTROL: a GET of /api/org does', async (t) => {
  // The note a company left behind when it stopped naming this computer, so this computer is in no company now.
  clear();
  const was = { stoppedFor: oe.stoppedFor, clearStopped: oe.clearStopped };
  let cleared = 0;
  t.after(() => { oe.stoppedFor = was.stoppedFor; oe.clearStopped = was.clearStopped; });
  oe.stoppedFor = () => 'Acme';
  oe.clearStopped = () => { cleared += 1; };
  assert.equal((await call('GET', '/api/policy', SCREEN)).status, 200);
  assert.equal(cleared, 0, 'a policy read used up the stopped note');
  await call('GET', '/api/org', SCREEN);
  assert.equal(cleared, 1, 'premise: the /api/org GET spends it');
});

test('#10826 item 4: an agent caller (not the screen) is not sent the list on /api/policy; CONTROL: the screen is', async (t) => {
  policyStub(t, ['openai']);
  enroll('member');
  const agent = await call('GET', '/api/policy', {});
  assert.equal(agent.status, 200);
  assert.equal('providers' in agent.json, false, 'a caller that is not the screen was sent the list');
  assert.deepEqual((await call('GET', '/api/policy', SCREEN)).json.providers, { names: [op.providerName('openai')], ids: ['openai'], kind: 'company' });
});

test('#10826 item 4: a family\'s list is said as the family\'s', async (t) => {
  policyStub(t, ['openai', 'anthropic']);
  enroll('member', 'family');
  assert.deepEqual((await call('GET', '/api/policy', SCREEN)).json.providers, { names: [op.providerName('openai'), op.providerName('anthropic')], ids: ['openai', 'anthropic'], kind: 'family' });
});

test('#10826 items 4 and 5: nothing is sent with no list, off a company, or with an id no menu can name (CONTROLS)', async (t) => {
  policyStub(t, undefined);
  enroll('member');
  assert.equal('providers' in (await call('GET', '/api/policy', SCREEN)).json, false, 'no list in force, yet providers sent');
  assert.equal('allowedProviderNames' in (await call('GET', '/api/org', SCREEN)).json, false);
  op.current = () => ({ providers_allowed: ['openai', 'not-a-provider'] });
  assert.equal('providers' in (await call('GET', '/api/policy', SCREEN)).json, false, 'an unnameable id, yet a list was said');
  assert.equal('allowedProviderNames' in (await call('GET', '/api/org', SCREEN)).json, false);
  op.current = () => ({ providers_allowed: ['openai'] });
  clear();   // not enrolled: a policy file left behind says nothing
  assert.equal('providers' in (await call('GET', '/api/policy', SCREEN)).json, false, 'not in a company, yet providers sent');
  assert.equal('allowedProviderNames' in (await call('GET', '/api/org', SCREEN)).json, false);
});

test('#10826 item 6: the board asks for its company\'s policy at least once an hour (the console promises "usually within about an hour")', () => {
  // kosmos-relay coordinator/src/console.html, the policy editor, tells an admin a saved policy reaches each computer
  // "usually within about an hour". That holds only while this refresh stays at an hour or less.
  const src = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  const m = src.match(/^const ORG_REFRESH_MS = ([0-9* ]+);$/m);
  assert.ok(m, 'ORG_REFRESH_MS is gone or no longer a plain product of numbers');
  const ms = m[1].split('*').map((x) => Number(x.trim())).reduce((a, b) => a * b, 1);
  assert.ok(ms > 0 && ms <= 60 * 60 * 1000, 'the board now refreshes less than hourly; the console\'s "within about an hour" is false');
});
