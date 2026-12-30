'use strict';
/**
 * kosmos#7116 step 2, slice 2: /api/org/devkeys/members, /invite and /join, real requests against the board: the switch,
 * who may ask, what a body must name, and that each reaches engine/devkeyinvite.js with THIS computer's company.
 *   node --test server.devkeyinvite-7116.test.js
 */
require('./test-support/tmpscope');   // first, so every temp dir this file makes is contained and removed
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyinvite-7116-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyinvite-7116-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyinvite-7116-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyinvite-7116-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeyinvite-7116-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server, remoteStepUpRefusal } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const store = require('./engine/store');
const oe = require('./engine/orgenroll');
const ak = require('./engine/adminkey');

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
const enroll = (kind) => fs.writeFileSync(enrollmentFile(), JSON.stringify({ org: { id: 'org_1', name: 'Acme', slug: 'acme', ...(kind ? { kind } : {}) },
  role: 'admin', world: oe.worldId(), enrolledAt: '2026-10-07T00:00:00.000Z' }));
const REC = { v: 1, org: 'org_1', adminId: 'ada@example.com', personId: 'ada@example.com', keyType: 'se-p256',
  key: '046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5',
  keyFile: 'admin-0123456789abcdef.key', createdAt: 1 };


const di = require('./engine/devkeyinvite');
const real = { members: di.members, invite: di.invite, join: di.join };
const ON = (t) => { const was = process.env.KOSMOS_ORG_DEVKEY_ENROL; process.env.KOSMOS_ORG_DEVKEY_ENROL = '1';
  t.after(() => { if (was === undefined) delete process.env.KOSMOS_ORG_DEVKEY_ENROL; else process.env.KOSMOS_ORG_DEVKEY_ENROL = was; }); };
const INVITE = di.PREFIX + 'eyJvIjoib3JnXzEifQ';
function stub(t) {
  const seen = [];
  di.members = async (o) => { seen.push(['members', o]); return { ok: true, list: [{ member: 'acct_1', email: 'mia@example.com' }] }; };
  di.invite = async (m, o) => { seen.push(['invite', m, o]); return { ok: true, because: di.SAY.made, invite: 'x', email: 'mia@example.com' }; };
  di.join = async (x, o) => { seen.push(['join', x, o]); return { ok: true, because: di.SAY.sent, fingerprint: 'f' }; };
  t.after(() => { Object.assign(di, real); fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(recordFile(), { force: true }); });
  return seen;
}

test('#7116 slice 2: with the switch off, no member list, no invite and no join, and Kosmos+ is not asked', async (t) => {
  const seen = stub(t);
  delete process.env.KOSMOS_ORG_DEVKEY_ENROL;
  enroll();
  fs.writeFileSync(recordFile(), JSON.stringify(REC));
  assert.equal((await call('GET', '/api/org/devkeys/members', SCREEN)).status, 409);
  assert.equal((await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' })).status, 409);
  assert.equal((await call('POST', '/api/org/devkeys/join', SCREEN, { invite: INVITE })).status, 409);
  assert.equal(seen.length, 0);
  // CONTROL: on, the same three reach the engine, each with this computer's company.
  ON(t);
  assert.equal((await call('GET', '/api/org/devkeys/members', SCREEN)).status, 200);
  const inv = await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' });
  assert.equal(inv.status, 200);
  assert.equal(inv.json.invite, 'x');
  // The signed-in email reaches join (it guards another member's waiting request); signed in here as mia.
  const rm = require('./engine/remote');
  t.mock.method(rm, 'enrolled', () => true);
  t.mock.method(rm, 'read', () => ({ email: 'mia@example.com' }));
  assert.equal((await call('POST', '/api/org/devkeys/join', SCREEN, { invite: INVITE })).status, 200);
  assert.deepEqual(seen.map((s) => s[0]), ['members', 'invite', 'join']);
  assert.equal(seen[1][1], 'acct_1');
  assert.equal(seen[1][2].org, 'org_1');
  assert.equal(seen[1][2].signing.adminId, 'ada@example.com', 'the invite names this computer\'s admin key');
  assert.equal(seen[2][1], INVITE);
  assert.equal(seen[2][2].org, 'org_1', 'join is for this computer\'s own company, never one a body names');
  assert.equal(seen[2][2].email, 'mia@example.com', 'join is given this computer\'s signed-in email to check the invite against');
  // 2b round 6: this computer's own failure on join is 500; a refusal is 409.
  di.join = async () => ({ ok: false, because: di.SAY.keyUnread });
  assert.equal((await call('POST', '/api/org/devkeys/join', SCREEN, { invite: INVITE })).status, 500);
  di.join = async () => ({ ok: false, because: di.SAY.ended });
  assert.equal((await call('POST', '/api/org/devkeys/join', SCREEN, { invite: INVITE })).status, 409, 'CONTROL: a refusal is 409');
  // 2a round 3: a code that could not be kept here is this computer's failure (500), not a refusal (409).
  di.invite = async () => ({ ok: false, because: di.SAY.notSaved });
  const notKept = await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' });
  assert.deepEqual([notKept.status, notKept.json.because], [500, di.SAY.notSaved]);
  di.invite = async () => ({ ok: false, because: di.SAY.gone });
  assert.equal((await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' })).status, 409, 'CONTROL: a refusal is 409');
});

test('#7116 slice 2: an agent and another computer are refused; a malformed body is 400; no company is 409', async (t) => {
  const seen = stub(t);
  ON(t);
  enroll();
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => b.restore && b.restore());
  const token = { 'x-kosmos-agent-token': sendertoken.mint('leo').token };
  const sibling = { 'sec-fetch-site': 'same-site' };
  for (const h of [token, sibling]) {
    assert.equal((await call('GET', '/api/org/devkeys/members', { ...SCREEN, ...h })).status, 403);
    assert.equal((await call('POST', '/api/org/devkeys/invite', { ...SCREEN, ...h }, { member: 'acct_1' })).status, 403);
    assert.equal((await call('POST', '/api/org/devkeys/join', { ...SCREEN, ...h }, { invite: INVITE })).status, 403);
  }
  for (const body of [{}, { member: '../x' }, { member: 7 }]) assert.equal((await call('POST', '/api/org/devkeys/invite', SCREEN, body)).status, 400, JSON.stringify(body));
  for (const body of [{}, { invite: '' }, { invite: 'x'.repeat(3000) }]) assert.equal((await call('POST', '/api/org/devkeys/join', SCREEN, body)).status, 400);
  assert.equal(seen.length, 0);
  fs.rmSync(enrollmentFile(), { force: true });
  assert.equal((await call('POST', '/api/org/devkeys/join', SCREEN, { invite: INVITE })).status, 409);
  assert.equal((await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' })).status, 409);
  assert.equal(seen.length, 0, 'not in a company: nothing reached the engine');
});

test('#7116 slice 2: without an admin key here the invite is refused by the engine, and the join still works', async (t) => {
  stub(t);
  Object.assign(di, { invite: real.invite, members: real.members });
  ON(t);
  enroll();
  const r = await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' });
  assert.deepEqual([r.status, r.json.because], [409, di.SAY.noKey]);
  assert.deepEqual((await call('GET', '/api/org/devkeys/members', SCREEN)).json, { ok: false, because: di.SAY.noKey, final: true });
  assert.equal((await call('POST', '/api/org/devkeys/join', SCREEN, { invite: INVITE })).status, 200);
});

test('#7116 slice 2 round 12: an admin key record that cannot be read still routes the paste to join (stubbed engine)', async (t) => {
  const seen = stub(t);
  ON(t);
  enroll();
  fs.writeFileSync(recordFile(), '{ damaged');   // adminkey.read throws on it
  assert.throws(() => ak.signingOpts('org_1'), 'CONTROL: the record here cannot be read');
  assert.deepEqual((await call('GET', '/api/org/devkeys', SCREEN)).json, { key: false, keyUnread: true, list: [], join: true, org: 'org_1' }, 'a failed read says so: not the key gone');
  const r = await call('POST', '/api/org/devkeys/join', SCREEN, { invite: INVITE });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(seen.map((x) => [x[0], x[2] && x[2].org]), [['join', 'org_1']]);
  // Round 39: the join is handed this computer's signed-in email as a value (never the function, never dropped).
  assert.ok(Object.prototype.hasOwnProperty.call(seen[0][2], 'email') && seen[0][2].email !== undefined && typeof seen[0][2].email !== 'function', 'join gets the signed-in email');
  const iv = await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' });
  assert.deepEqual([iv.status, iv.json.because], [500, 'This computer\'s admin key could not be read.'], 'an invite needs the key: said, not made');
  assert.equal((await call('GET', '/api/org/devkeys/members', SCREEN)).json.because, 'This computer\'s admin key could not be read.', 'the key, not the company (round 14)');
});

test('#7116 slice 2a round 4: an admin key made for another email reaches the engine as that, for the list and the invite', async (t) => {
  stub(t);
  Object.assign(di, { invite: real.invite, members: real.members });
  ON(t);
  enroll();
  fs.writeFileSync(recordFile(), JSON.stringify(REC));
  const realOther = ak.otherAccount;
  ak.otherAccount = () => true;
  t.after(() => { ak.otherAccount = realOther; });
  assert.deepEqual((await call('GET', '/api/org/devkeys/members', SCREEN)).json, { ok: false, because: di.SAY.otherEmail, final: true });
  const r = await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' });
  assert.deepEqual([r.status, r.json.because], [409, di.SAY.otherEmail]);
  // CONTROL: the same key made for this email is not refused for that reason.
  ak.otherAccount = () => false;
  assert.notEqual((await call('GET', '/api/org/devkeys/members', SCREEN)).json.because, di.SAY.otherEmail);
});

test('#7116 slice 2 round 13: a computer in no company is told so by the member list, and Kosmos+ is not asked', async (t) => {
  const seen = stub(t);
  ON(t);
  fs.writeFileSync(recordFile(), JSON.stringify(REC));
  assert.deepEqual((await call('GET', '/api/org/devkeys/members', SCREEN)).json, { ok: false, because: 'This computer is not in a company.' });
  assert.equal(seen.length, 0);
  enroll();
  assert.equal((await call('GET', '/api/org/devkeys/members', SCREEN)).status, 200, 'CONTROL: in a company, the list is read');
});

test('#7116 slice 2 round 12: a family is not a company here: no paste box, no member list, no invite, no join', async (t) => {
  const seen = stub(t);
  ON(t);
  enroll('family');
  fs.writeFileSync(recordFile(), JSON.stringify(REC));
  assert.deepEqual((await call('GET', '/api/org/devkeys', SCREEN)).json, { key: false, list: [] });
  assert.equal((await call('POST', '/api/org/devkeys/join', SCREEN, { invite: INVITE })).status, 409);
  assert.equal((await call('POST', '/api/org/devkeys/invite', SCREEN, { member: 'acct_1' })).status, 409);
  assert.equal((await call('GET', '/api/org/devkeys/members', SCREEN)).status, 409);
  assert.equal(seen.length, 0);
});

test('#7116 slice 2: a remote session signs in again before it makes an invite or starts a join', () => {
  const t = Math.floor(Date.now() / 1000);
  const caps = new Set(['session-headers']);
  const remote = (second) => ({ method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid',
    'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-iat': String(t - 60), 'x-kosmos-session-second': second ? '1' : '0' } });
  for (const p of ['/api/org/devkeys/invite', '/api/org/devkeys/join']) {
    assert.notEqual(remoteStepUpRefusal(remote(false), p, t, caps), null, p + ' went through without signing in again');
    assert.equal(remoteStepUpRefusal(remote(true), p, t, caps), null, 'CONTROL: a fresh full sign-in, ' + p);
  }
});

test('#7116 slice 2 round 19: a remote session signs in again before it reads the member list (every member\'s email)', () => {
  const t = Math.floor(Date.now() / 1000);
  const caps = new Set(['session-headers']);
  const remote = (second) => ({ method: 'GET', headers: { 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid',
    'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-iat': String(t - 60), 'x-kosmos-session-second': second ? '1' : '0' } });
  assert.notEqual(remoteStepUpRefusal(remote(false), '/api/org/devkeys/members', t, caps), null, 'read without signing in again');
  assert.equal(remoteStepUpRefusal(remote(true), '/api/org/devkeys/members', t, caps), null, 'CONTROL: a fresh full sign-in');
});
