'use strict';
/**
 * kosmos#11786: a key kept for this company under another email than the Kosmos+ account this computer is signed in to
 * is not shown as this account's: no code or entry, a line saying why, and setting it aside offered.
 *   node --test server.adminkey-11786.test.js
 */
require('./test-support/tmpscope');   // first, so every temp dir this file makes is contained and removed
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-11786-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-11786-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-11786-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-11786-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-11786-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-adminkey-11786-state-'));
process.env.AGENT_WORKFORCE_TUNNEL_STATE = STATE;

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const store = require('./engine/store');
const oe = require('./engine/orgenroll');
const ak = require('./engine/adminkey');
const remote = require('./engine/remote');

test.before(async () => { await start(0); });
test.after(() => {
  server.closeAllConnections(); server.close();
  for (const d of [SANDBOX, process.env.HOME, process.env.AGENT_WORKFORCE_WORKERS, process.env.AGENT_WORKFORCE_PROJECTS, process.env.AGENT_WORKFORCE_LAUNCH]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ }
  }
  for (const d of [STATE]) {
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
const enroll = (kind) => fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme', ...(kind ? { kind } : {}) },
  role: 'admin', world: oe.worldId(), enrolledAt: '2026-10-07T00:00:00.000Z' }));
const REC = { v: 1, org: 'org_1', adminId: 'ada@example.com', personId: 'ada@example.com', keyType: 'se-p256',
  key: '046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5',
  keyFile: 'admin-0123456789abcdef.key', createdAt: 1 };
const keyDir = () => path.join(store.ROOT, 'admin-key');
// A kept record and the key file it names (a stand-in blob), as make() leaves them.
const keep = (rec) => {
  fs.writeFileSync(recordFile(), JSON.stringify(rec), { mode: 0o600 });
  fs.mkdirSync(keyDir(), { recursive: true });
  if (typeof rec.keyFile === 'string' && /^admin-[0-9a-f]{16}\.key$/.test(rec.keyFile)) fs.writeFileSync(path.join(keyDir(), rec.keyFile), 'a key blob', { mode: 0o600 });
};
const clear = () => { fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(recordFile(), { force: true }); fs.rmSync(keyDir(), { recursive: true, force: true }); };

// Signed in: the tunnel's identity files and a saved Kosmos+ email (remote access off, so nothing is started).
const signIn = (email) => {
  for (const f of ['address', 'tls.crt', 'tls.key']) fs.writeFileSync(path.join(STATE, f), 'x');
  fs.writeFileSync(path.join(STATE, 'mac_id'), 'mac-1');
  fs.mkdirSync(path.dirname(remote.FILE), { recursive: true });
  fs.writeFileSync(remote.FILE, JSON.stringify({ on: false, email }) + '\n');
};
const signOut = () => { for (const f of ['address', 'tls.crt', 'tls.key', 'mac_id']) fs.rmSync(path.join(STATE, f), { force: true }); };
const done = () => { clear(); signOut(); fs.rmSync(remote.FILE, { force: true }); };

test('kosmos#11786: premise: this checkout has no admin key helper, so the route says the no-make lines', () => {
  assert.equal(require('./engine/enrolsign').helperPath(), null);
});

test('kosmos#11786: a key kept under another email is not shown, says why, and offers setting it aside (CONTROL: the account\'s own key shows)', async (t) => {
  t.after(done);
  enroll();
  keep(REC);
  signIn('Ada@Example.com ');
  const own = (await call('GET', '/api/org/adminkey', SCREEN)).json;
  assert.deepEqual(own.key, ak.view(REC), 'control: the same address in another case is the account\'s own key');
  assert.equal(own.error, undefined);
  signIn('bo@example.com');
  const other = await call('GET', '/api/org/adminkey', SCREEN);
  assert.deepEqual([other.status, other.json], [200, { offer: false, key: null, error: ak.SAY.otherAccountNoMake, aside: true }]);
  assert.equal(JSON.stringify(other.json).includes('ada@example.com'), false, 'the other email\'s entry was sent');
});

test('kosmos#11786: setting it aside works from that state, and is refused for the account\'s own key', async (t) => {
  t.after(done);
  enroll();
  keep(REC);
  signIn('ada@example.com');
  const refused = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
  assert.deepEqual([refused.status, refused.json.ok], [409, false], 'the account\'s own working key was set aside');
  assert.ok(fs.existsSync(recordFile()));
  signIn('bo@example.com');
  const aside = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
  assert.deepEqual([aside.status, aside.json], [200, { ok: true, because: ak.SAY.asideNoMake }]);
  assert.equal(fs.existsSync(recordFile()), false);
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null });
});

test('kosmos#11786: not signed in, there is nothing to compare, so the kept key shows as before', async (t) => {
  t.after(done);
  enroll();
  keep(REC);
  signOut();
  fs.mkdirSync(path.dirname(remote.FILE), { recursive: true });
  fs.writeFileSync(remote.FILE, JSON.stringify({ on: false, email: 'bo@example.com' }) + '\n');
  assert.equal(remote.enrolled(), false);
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json.key, ak.view(REC));
});

test('kosmos#11786: a member\'s computer says the member line, and a build with a helper the plain one', async (t) => {
  const es = require('./engine/enrolsign');
  const was = es.helperPath;
  t.after(() => { es.helperPath = was; done(); });
  enroll();
  keep(REC);
  signIn('bo@example.com');
  es.helperPath = () => '/stand-in/kosmos-se';
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.otherAccount, aside: true });
  const rec = JSON.parse(fs.readFileSync(enrollmentFile(), 'utf8'));
  fs.writeFileSync(enrollmentFile(), JSON.stringify({ ...rec, role: 'member' }));
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json, { offer: false, key: null, error: ak.SAY.otherAccountMember, aside: true, member: true });
});

test('kosmos#11786: adminIdOf folds only A to Z and trims, as make() names a key', () => {
  assert.equal(ak.adminIdOf(' Ada@Example.COM '), 'ada@example.com');
  assert.equal(ak.adminIdOf('ada@example.\u212Aom'), 'ada@example.\u212Aom');
});

test('kosmos#11786: a blank saved email is not signed in, so the kept key shows (as make() reads it)', async (t) => {
  t.after(done);
  enroll();
  keep(REC);
  signIn('   ');
  assert.equal(remote.enrolled(), true);
  assert.deepEqual((await call('GET', '/api/org/adminkey', SCREEN)).json.key, ak.view(REC));
  assert.equal(ak.otherAccount(REC, '  '), false);
  assert.equal(ak.otherAccount(REC, 'bo@example.com'), true);
});

test('kosmos#11786: the hand-overs block does not use a key made for another email (CONTROL: the account\'s own key reaches it)', async (t) => {
  const ha = require('./engine/handoverapprove');
  const was = ha.pending;
  let asked = 0;
  ha.pending = async () => { asked += 1; return { ok: true, list: [] }; };
  t.after(() => { ha.pending = was; done(); });
  enroll();
  keep(REC);
  signIn('ada@example.com');
  assert.deepEqual((await call('GET', '/api/org/handovers', SCREEN)).json, { key: true, list: [] }, 'control: the own key lists hand-overs');
  assert.equal(asked, 1);
  signIn('bo@example.com');
  assert.deepEqual((await call('GET', '/api/org/handovers', SCREEN)).json, { key: false, list: [] });
  assert.equal(asked, 1, 'Kosmos+ was asked with another email\'s key');
  const approve = await call('POST', '/api/org/handovers', SCREEN, { approve: { id: 'ho_1', from: 'a', to: 'b', agents: ['x'] } });
  assert.deepEqual([approve.status, approve.json], [409, { ok: false, because: 'This computer\'s admin key was made for another Kosmos+ email, so it cannot approve a hand-over.' }]);
});

test('kosmos#11786: the hand-overs block keeps the account\'s own key with the address in another case, and when signed out', async (t) => {
  const ha = require('./engine/handoverapprove');
  const was = ha.pending;
  let asked = 0;
  ha.pending = async () => { asked += 1; return { ok: true, list: [] }; };
  t.after(() => { ha.pending = was; done(); });
  enroll();
  keep(REC);
  signIn('Ada@Example.com ');
  assert.deepEqual((await call('GET', '/api/org/handovers', SCREEN)).json, { key: true, list: [] });
  signOut();
  assert.deepEqual((await call('GET', '/api/org/handovers', SCREEN)).json, { key: true, list: [] }, 'signed out: nothing to compare');
  assert.equal(asked, 2);
});

test('kosmos#11786: signed out, a key kept under another email cannot be set aside (the settings email is not proven)', async (t) => {
  t.after(done);
  enroll();
  keep(REC);
  signIn('bo@example.com');
  signOut();
  const r = await call('POST', '/api/org/adminkey', SCREEN, { setAside: true });
  assert.deepEqual([r.status, r.json.ok], [409, false]);
  assert.ok(fs.existsSync(recordFile()), 'a key was set aside on an unproven email');
});

test('kosmos#11786: an approval with the account\'s own key passes the gate (CONTROL for the refusal), the address in another case', async (t) => {
  const ha = require('./engine/handoverapprove');
  const was = ha.approve;
  let signed = 0;
  ha.approve = async () => { signed += 1; return { ok: true, because: 'approved' }; };
  t.after(() => { ha.approve = was; done(); });
  enroll();
  keep(REC);
  signIn('Ada@Example.com ');
  const r = await call('POST', '/api/org/handovers', SCREEN, { approve: { id: 'ho_1', from: 'a', to: 'b', agents: ['x'] } });
  assert.deepEqual([r.status, r.json.ok, signed], [200, true, 1]);
  signIn('bo@example.com');
  const no = await call('POST', '/api/org/handovers', SCREEN, { approve: { id: 'ho_1', from: 'a', to: 'b', agents: ['x'] } });
  assert.deepEqual([no.status, signed], [409, 1], 'another email\'s key signed');
});
