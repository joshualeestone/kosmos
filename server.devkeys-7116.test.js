'use strict';
/**
 * kosmos#7116 step 2, slice 1: /api/org/devkeys, real requests against the board: the switch, who may ask, what an approval must
 * name, and that it shares the one-approval-at-a-time guard. Listing and signing are engine/devkeyapprove-7116.test.js's.
 *   node --test server.devkeys-7116.test.js
 */
require('./test-support/tmpscope');   // first, so every temp dir this file makes is contained and removed
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeys-7116-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeys-7116-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeys-7116-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeys-7116-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-devkeys-7116-launch-'));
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

/* The route reads approve from the module at request time, so a test can stand it in. */
const da = require('./engine/devkeyapprove');
const realApprove = da.approve;
const ROW = { id: 'dk-1', challenge: 'c'.repeat(64), inviterChecked: false };
const realPending = da.pending;
const ON = (t) => { const was = process.env.KOSMOS_ORG_DEVKEY_ENROL; process.env.KOSMOS_ORG_DEVKEY_ENROL = '1';
  t.after(() => { if (was === undefined) delete process.env.KOSMOS_ORG_DEVKEY_ENROL; else process.env.KOSMOS_ORG_DEVKEY_ENROL = was; }); };

test('#7116: with the switch off nothing is listed, Kosmos+ is not asked, and nothing is signed', async (t) => {
  let calls = 0, asked = 0;
  da.approve = async () => { calls += 1; return { ok: true, because: da.SAY.added }; };
  // Review 1 W6: a real admin key record for this company, so the GET's only reason to answer nothing is the switch.
  // Round 2 W4: the stub carries `rows` with a prepared object, as the real one does; the page must never get it.
  da.pending = async () => { asked += 1; return { ok: true, list: [{ id: 'dk-1' }], rows: [{ id: 'dk-1', prepared: { secret: 1 } }] }; };
  t.after(() => { da.approve = realApprove; da.pending = realPending; fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(recordFile(), { force: true }); });
  delete process.env.KOSMOS_ORG_DEVKEY_ENROL;
  enroll();
  fs.writeFileSync(recordFile(), JSON.stringify(REC));
  assert.ok(ak.signingOpts('org_1'), 'the test\'s admin key record is read as this company\'s');
  assert.deepEqual((await call('GET', '/api/org/devkeys', SCREEN)).json, { key: false, list: [] });
  assert.equal(asked, 0, 'Kosmos+ was asked with the switch off');
  const r = await call('POST', '/api/org/devkeys', SCREEN, { approve: ROW });
  assert.equal(r.status, 409);
  assert.match(r.json.because, /cannot add a computer/);
  assert.equal(calls, 0, 'an approval reached the signer with the switch off');
  // CONTROL: with the switch on the same GET asks and lists, and the same POST reaches the signer.
  ON(t);
  assert.deepEqual((await call('GET', '/api/org/devkeys', SCREEN)).json, { key: true, join: true, org: 'org_1', list: [{ id: 'dk-1' }] });
  assert.equal(asked, 1);
  assert.equal((await call('POST', '/api/org/devkeys', SCREEN, { approve: ROW })).status, 200);
  assert.equal(calls, 1);
});

test('#7116: an agent and another computer are refused both ways; no admin key here lists nothing', async (t) => {
  ON(t);
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => { b.restore(); fs.rmSync(enrollmentFile(), { force: true }); });
  enroll();
  const token = { 'x-kosmos-agent-token': sendertoken.mint('leo').token };
  assert.equal((await call('GET', '/api/org/devkeys', { ...SCREEN, ...token })).status, 403);
  assert.equal((await call('POST', '/api/org/devkeys', { ...SCREEN, ...token }, { approve: ROW })).status, 403);
  const sibling = { 'sec-fetch-site': 'same-site' };
  assert.equal((await call('GET', '/api/org/devkeys', sibling)).status, 403, 'another computer read the list');
  assert.equal((await call('POST', '/api/org/devkeys', sibling, { approve: ROW })).status, 403, 'another computer approved');
  const got = await call('GET', '/api/org/devkeys', SCREEN);
  assert.equal(got.status, 200);
  // kosmos#7116 slice 2: no admin key, but in a company with the switch on, so this computer can paste an invite.
  assert.deepEqual(got.json, { key: false, list: [], join: true, org: 'org_1' });
});

test('#7116: an approval names an id the list could hold and a code; only that reaches the signer', async (t) => {
  ON(t);
  const seen = [];
  da.approve = async (shown) => { seen.push(shown); return { ok: true, because: da.SAY.waiting }; };
  t.after(() => { da.approve = realApprove; fs.rmSync(enrollmentFile(), { force: true }); });
  enroll();
  for (const body of [{}, { approve: { id: 'dk-1' } }, { approve: { ...ROW, id: 'a/b' } }, { approve: { ...ROW, id: 'x'.repeat(129) } },
    { approve: { ...ROW, challenge: 7 } }, { approve: { ...ROW, challenge: 'C'.repeat(64) } }, { approve: { ...ROW, challenge: 'c'.repeat(63) } },
    { approve: { ...ROW, inviterChecked: 'true' } }, { approve: { id: 'dk-1', challenge: 'c'.repeat(64) } }]) {
    assert.equal((await call('POST', '/api/org/devkeys', SCREEN, body)).status, 400, JSON.stringify(body));
  }
  assert.equal(seen.length, 0, 'an ill-formed approval reached the signer');
  // CONTROL: a well-formed one does, with only its id, challenge and invite flag (nothing else the page sent).
  const ok = await call('POST', '/api/org/devkeys', SCREEN, { approve: { ...ROW, prepared: { evil: true } } });
  assert.equal(ok.status, 200);
  assert.deepEqual(seen, [ROW]);
});

test('#7116: it shares the hand-overs\' one-approval-at-a-time guard', async (t) => {
  ON(t);
  const ha = require('./engine/handoverapprove');
  const realHa = ha.approve;
  let release, calls = 0;
  ha.approve = async () => { calls += 1; await new Promise((r) => { release = r; }); return { ok: true, because: ha.SAY.approved }; };
  da.approve = async () => { calls += 1; return { ok: true, because: da.SAY.added }; };
  t.after(() => { ha.approve = realHa; da.approve = realApprove; fs.rmSync(enrollmentFile(), { force: true }); });
  enroll();
  const first = call('POST', '/api/org/handovers', SCREEN, { approve: { id: 'ho-1', from: 'a', to: 'b', agents: ['notes'] } });
  while (calls === 0) await new Promise((r) => setTimeout(r, 10));
  const second = await call('POST', '/api/org/devkeys', SCREEN, { approve: ROW });
  assert.equal(second.status, 409);
  assert.match(second.json.because, /already under way/);
  assert.equal(calls, 1, 'a computer approval started while a hand-over approval was out');
  release();
  await first;
  // CONTROL: once it is done, the computer approval runs.
  assert.equal((await call('POST', '/api/org/devkeys', SCREEN, { approve: ROW })).status, 200);
  assert.equal(calls, 2);
});

test('#7116: a computer approval holds the guard too, against a second one and a hand-over', async (t) => {
  ON(t);
  const ha = require('./engine/handoverapprove');
  const realHa = ha.approve;
  let release, calls = 0, hoCalls = 0;
  da.approve = async () => { calls += 1; if (calls === 1) await new Promise((r) => { release = r; }); return { ok: true, because: da.SAY.added }; };
  ha.approve = async () => { hoCalls += 1; return { ok: true, because: ha.SAY.approved }; };
  t.after(() => { ha.approve = realHa; da.approve = realApprove; fs.rmSync(enrollmentFile(), { force: true }); });
  enroll();
  const first = call('POST', '/api/org/devkeys', SCREEN, { approve: ROW });
  while (calls === 0) await new Promise((r) => setTimeout(r, 10));
  const second = await call('POST', '/api/org/devkeys', SCREEN, { approve: { ...ROW, id: 'dk-2' } });
  const ho = await call('POST', '/api/org/handovers', SCREEN, { approve: { id: 'ho-1', from: 'a', to: 'b', agents: ['notes'] } });
  assert.equal(second.status, 409);
  assert.equal(ho.status, 409);
  assert.match(ho.json.because, /already under way/);
  assert.equal(calls, 1);
  assert.equal(hoCalls, 0, 'a hand-over approval started while a computer approval was out');
  release();
  await first;
  // CONTROL: once it is done, a hand-over approval runs.
  assert.equal((await call('POST', '/api/org/handovers', SCREEN, { approve: { id: 'ho-1', from: 'a', to: 'b', agents: ['notes'] } })).status, 200);
  assert.equal(hoCalls, 1);
});

test('#7116: a computer whose admin key was made for another email lists nothing and approves nothing', async (t) => {
  ON(t);
  let calls = 0;
  da.approve = async () => { calls += 1; return { ok: true, because: da.SAY.added }; };
  t.after(() => { da.approve = realApprove; fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(recordFile(), { force: true }); });
  enroll();
  fs.writeFileSync(recordFile(), JSON.stringify(REC));
  const ak2 = require('./engine/adminkey');
  const realOther = ak2.otherAccount;
  ak2.otherAccount = () => true;
  t.after(() => { ak2.otherAccount = realOther; });
  assert.deepEqual((await call('GET', '/api/org/devkeys', SCREEN)).json, { key: false, list: [], join: true, org: 'org_1' });
  const r = await call('POST', '/api/org/devkeys', SCREEN, { approve: ROW });
  assert.equal(r.status, 409);
  assert.match(r.json.because, /another Kosmos\+ email/);
  assert.equal(calls, 0);
  // CONTROL: the same record for this account's email approves.
  ak2.otherAccount = () => false;
  assert.equal((await call('POST', '/api/org/devkeys', SCREEN, { approve: ROW })).status, 200);
  assert.equal(calls, 1);
});

test('#7116 slice 2a round 5: an admin key record that cannot be read is named as that when approving', async (t) => {
  ON(t);
  let calls = 0;
  da.approve = async () => { calls += 1; return { ok: true, because: da.SAY.added }; };
  t.after(() => { da.approve = realApprove; fs.rmSync(enrollmentFile(), { force: true }); fs.rmSync(recordFile(), { force: true }); });
  enroll();
  fs.writeFileSync(recordFile(), JSON.stringify(REC));
  const realSigning = ak.signingOpts;
  ak.signingOpts = () => { throw new Error('damaged'); };
  t.after(() => { ak.signingOpts = realSigning; });
  const r = await call('POST', '/api/org/devkeys', SCREEN, { approve: ROW });
  assert.deepEqual([r.status, r.json.because], [500, 'This computer\'s admin key could not be read. Nothing was signed.']);
  assert.equal(calls, 0);
  // CONTROL: the same record, readable, approves.
  ak.signingOpts = realSigning;
  assert.equal((await call('POST', '/api/org/devkeys', SCREEN, { approve: ROW })).status, 200);
});

test('#7116: a remote session signs in again before it approves a computer', () => {
  const t = Math.floor(Date.now() / 1000);
  const caps = new Set(['session-headers']);
  const remote = (second) => ({ method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid',
    'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-iat': String(t - 60), 'x-kosmos-session-second': second ? '1' : '0' } });
  assert.notEqual(remoteStepUpRefusal(remote(false), '/api/org/devkeys', t, caps), null, 'a remote approval went through without signing in again');
  assert.equal(remoteStepUpRefusal(remote(true), '/api/org/devkeys', t, caps), null, 'CONTROL: a fresh full sign-in approves');
});
