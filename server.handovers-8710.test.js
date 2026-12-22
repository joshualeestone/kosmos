'use strict';
/**
 * kosmos#8710 slice 5b: /api/org/handovers, real requests against the board: who may ask, what an approval must
 * name, and that one approval runs at a time. Listing and signing themselves are engine/handoverapprove-8710.test.js's.
 *   node --test server.handovers-8710.test.js
 */
require('./test-support/tmpscope');   // first, so every temp dir this file makes is contained and removed
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-handovers-8710-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-handovers-8710-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-handovers-8710-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-handovers-8710-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-handovers-8710-launch-'));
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
const ha = require('./engine/handoverapprove');
const realApprove = ha.approve;
const ROW = { id: 'ho-1', from: 'acct-a', to: 'acct-b', agents: ['notes'] };

test('#8710 5b: an agent is refused both ways; a computer with no admin key here is told nothing and asks nothing', async (t) => {
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => { b.restore(); fs.rmSync(enrollmentFile(), { force: true }); });
  enroll();
  const token = { 'x-kosmos-agent-token': sendertoken.mint('leo').token };
  assert.equal((await call('GET', '/api/org/handovers', { ...SCREEN, ...token })).status, 403);
  assert.equal((await call('POST', '/api/org/handovers', { ...SCREEN, ...token }, { approve: ROW })).status, 403);
  // A page on another of the account's computers (a same-site read the relay passes through) is refused both ways.
  const sibling = { 'sec-fetch-site': 'same-site' };
  assert.equal((await call('GET', '/api/org/handovers', sibling)).status, 403, 'another computer read the hand-overs');
  assert.equal((await call('POST', '/api/org/handovers', sibling, { approve: ROW })).status, 403, 'another computer approved a hand-over');
  // This checkout keeps no admin key, so signingOpts is null: nothing listed, and the coordinator is not asked.
  const got = await call('GET', '/api/org/handovers', SCREEN);
  assert.equal(got.status, 200);
  assert.deepEqual(got.json, { key: false, list: [] });
});

test('#8710 5b: an approval names a hand-over with string agents, in a company', async (t) => {
  t.after(() => fs.rmSync(enrollmentFile(), { force: true }));
  for (const body of [{}, { approve: { ...ROW, agents: 'notes' } }, { approve: { ...ROW, agents: ['notes', 7] } }, { approve: { ...ROW, id: 5 } }]) {
    const r = await call('POST', '/api/org/handovers', SCREEN, body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  // The largest hand-over the list accepts (50 agents of 512 characters) still fits the body limit.
  const big = { ...ROW, agents: Array.from({ length: 50 }, (_, i) => String(i).padStart(3, '0') + 'a'.repeat(509)) };
  const fits = await call('POST', '/api/org/handovers', SCREEN, { approve: big });
  assert.equal(fits.status, 409, 'the largest listed hand-over did not fit the body limit: ' + fits.status);
  // CONTROL: a well-formed body gets past that check, to the next refusal (no company here).
  const none = await call('POST', '/api/org/handovers', SCREEN, { approve: ROW });
  assert.equal(none.status, 409);
  assert.match(none.json.because, /not in a company/);
});

test('#11638: an id the list could never hold is refused before anything is signed', async (t) => {
  let calls = 0;
  ha.approve = async () => { calls += 1; return { ok: true, because: ha.SAY.approved }; };
  t.after(() => { ha.approve = realApprove; fs.rmSync(enrollmentFile(), { force: true }); });
  enroll();
  for (const id of ['', 'h/2', 'x'.repeat(129)]) {
    const r = await call('POST', '/api/org/handovers', SCREEN, { approve: { ...ROW, id } });
    assert.equal(r.status, 400, JSON.stringify(id));
  }
  assert.equal(calls, 0, 'an ill-formed id reached the signer');
  // CONTROL: a well-formed id gets through to it.
  assert.equal((await call('POST', '/api/org/handovers', SCREEN, { approve: ROW })).status, 200);
  assert.equal(calls, 1);
});

test('#8710 5b: one approval at a time on this computer, so Touch ID never asks twice', async (t) => {
  let release, calls = 0;
  // Only the first call waits (for Touch ID, as it were); any other answers at once, so a missing guard fails, not hangs.
  ha.approve = async () => { calls += 1; if (calls === 1) await new Promise((r) => { release = r; }); return { ok: true, because: ha.SAY.approved }; };
  t.after(() => { ha.approve = realApprove; fs.rmSync(enrollmentFile(), { force: true }); });
  enroll();
  const first = call('POST', '/api/org/handovers', SCREEN, { approve: ROW });
  // kosmos#11638: if the first is answered without reaching approve(), fail at once rather than poll until the timeout.
  let early = null;
  first.then((r) => { if (calls === 0) early = r.status; });
  while (calls === 0) { assert.equal(early, null, 'the first approval was answered before it reached approve()'); await new Promise((r) => setTimeout(r, 10)); }
  const second = await call('POST', '/api/org/handovers', SCREEN, { approve: { ...ROW, id: 'ho-2' } });
  assert.equal(second.status, 409);
  assert.match(second.json.because, /already under way/);
  assert.equal(calls, 1, 'a second approval started while one was out');
  release();
  assert.deepEqual((await first).json, { ok: true, because: ha.SAY.approved });
  // CONTROL: once the first is done the next one runs.
  ha.approve = async () => { calls += 1; return { ok: false, because: ha.SAY.gone }; };
  const third = await call('POST', '/api/org/handovers', SCREEN, { approve: ROW });
  assert.equal(third.status, 409);
  assert.equal(third.json.because, ha.SAY.gone);
  assert.equal(calls, 2);
});

test('#8710 5b: a remote session signs in again before it approves, as it does before making the admin key', () => {
  const t = Math.floor(Date.now() / 1000);
  const caps = new Set(['session-headers']);
  const remote = (second) => ({ method: 'POST', headers: { 'sec-fetch-site': 'same-origin', 'x-forwarded-host': 'hers.kosmos.invalid',
    'x-forwarded-for': '203.0.113.9', 'x-kosmos-session-iat': String(t - 60), 'x-kosmos-session-second': second ? '1' : '0' } });
  assert.notEqual(remoteStepUpRefusal(remote(false), '/api/org/handovers', t, caps), null, 'a remote approval went through without signing in again');
  assert.equal(remoteStepUpRefusal(remote(true), '/api/org/handovers', t, caps), null, 'CONTROL: a fresh full sign-in approves');
  assert.equal(remoteStepUpRefusal({ ...remote(false), method: 'GET' }, '/api/org/handovers', t, caps), null, 'CONTROL: reading the list is not held to it');
  assert.notEqual(remoteStepUpRefusal(remote(false), '/api/org/adminkey', t, caps), null, 'CONTROL: the same session is held at the admin key too');
});
