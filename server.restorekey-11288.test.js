'use strict';
/**
 * kosmos#11288 slice 2: /api/org/restorekey, real requests against the board.
 *   node --test server.restorekey-11288.test.js
 */
require('./test-support/tmpscope');   // first, so every temp dir this file makes is contained and removed
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-restorekey-11288-'));
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-restorekey-11288-home-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
process.env.AGENT_WORKFORCE_WORKERS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-restorekey-11288-work-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-restorekey-11288-proj-'));
process.env.AGENT_WORKFORCE_LAUNCH = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-restorekey-11288-launch-'));
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_CLAUDE_BIN = '/bin/echo';
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const sendertoken = require('./engine/sendertoken');
const store = require('./engine/store');
const oe = require('./engine/orgenroll');
const rk = require('./engine/restorekey');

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
const enroll = (id, kind) => fs.writeFileSync(path.join(store.ROOT, oe.ENROLLMENT_FILE), JSON.stringify({ org: { id, name: 'Acme', slug: 'acme', ...(kind ? { kind } : {}) },
  role: 'member', world: oe.worldId(), enrolledAt: '2026-10-07T00:00:00.000Z' }));
const R = '/api/org/restorekey', keyFile = () => path.join(store.ROOT, rk.RECORD);
test.beforeEach(() => {
  process.env.KOSMOS_ORG_RESTORE = '1';
  for (const f of [keyFile(), path.join(store.ROOT, oe.ENROLLMENT_FILE), path.join(store.ROOT, oe.LEAVE_PENDING_FILE), path.join(store.ROOT, oe.JOIN_UNKNOWN_FILE)]) fs.rmSync(f, { force: true });
});

test('#11288: off without the switch: nothing offered, nothing made', async () => {
  delete process.env.KOSMOS_ORG_RESTORE;
  enroll('org_1');
  assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: false, key: null });
  assert.equal((await call('POST', R, SCREEN, {})).status, 409);
  assert.equal(fs.existsSync(keyFile()), false);
});

test('#11288: a member\'s computer makes its key, sees the same code again, and removes it by that code only', async () => {
  enroll('org_1');
  assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: true, key: null });
  const made = await call('POST', R, SCREEN, {});
  assert.equal(made.status, 200);
  assert.deepEqual(Object.keys(made.json.key).sort(), ['code', 'createdAt', 'org']);
  assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: false, key: made.json.key });
  assert.deepEqual((await call('POST', R, SCREEN, {})).json, made.json, 'a second press makes no second key');
  for (const body of [{ remove: true }, { remove: true, code: '0'.repeat(64) }, { remove: true, code: 7 }]) assert.equal((await call('POST', R, SCREEN, body)).status, 409);
  assert.deepEqual((await call('GET', R, SCREEN)).json.key, made.json.key, 'still there');
  assert.equal((await call('POST', R, SCREEN, { remove: true, code: made.json.key.code })).status, 200);
  assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: true, key: null });
});

test('#11288: making or removing the key asks a remote session to sign in again; reading it does not', () => {
  const { needsRemoteStepUp } = require('./server');
  assert.equal(needsRemoteStepUp(R, 'POST'), true);
  assert.equal(needsRemoteStepUp(R, 'GET'), false);
});

test('#11288: with the company not read (a Leave or a join waiting, a damaged record) a good key is neither shown nor removed', async () => {
  enroll('org_1');
  const made = (await call('POST', R, SCREEN, {})).json.key;
  const file = path.join(store.ROOT, oe.ENROLLMENT_FILE);
  const waiting = path.join(store.ROOT, oe.LEAVE_PENDING_FILE);
  const joining = path.join(store.ROOT, oe.JOIN_UNKNOWN_FILE);
  for (const lose of [() => { fs.rmSync(file); fs.writeFileSync(waiting, '{}'); }, () => { fs.rmSync(file); fs.writeFileSync(joining, '{}'); },
    () => { enroll('fam_1', 'family'); fs.writeFileSync(joining, '{}'); }, () => fs.writeFileSync(file, '{')]) {
    lose();
    assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: false, key: null });
    for (const body of [{ remove: true }, { remove: true, code: made.code }, {}]) {
      const r = await call('POST', R, SCREEN, body);
      assert.equal(r.status, 409);
      assert.match(r.json.because, /cannot tell which company/);
    }
    for (const f of [waiting, joining]) fs.rmSync(f, { force: true });
    enroll('org_1');
    assert.deepEqual((await call('GET', R, SCREEN)).json.key, made, 'and it is there when the company is back');
  }
});

test('#11288: a key left from a company this computer is no longer in is offered for removal, its code not shown', async () => {
  for (const after of [() => fs.rmSync(path.join(store.ROOT, oe.ENROLLMENT_FILE)), () => enroll('fam_1', 'family')]) {
    enroll('org_1');
    assert.equal((await call('POST', R, SCREEN, {})).status, 200);
    after();
    assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: false, key: null, error: rk.SAY.left, remove: true });
    assert.equal((await call('POST', R, SCREEN, {})).status, 409, 'no new one is made');
    assert.equal((await call('POST', R, SCREEN, { remove: true })).status, 200);
    assert.equal(fs.existsSync(keyFile()), false);
    assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: false, key: null });
  }
});

test('#11288: a key the disk would not give just now is not called damaged, and stays', async () => {
  enroll('org_1');
  const made = (await call('POST', R, SCREEN, {})).json.key;
  const open = fs.openSync;
  fs.openSync = (f, ...rest) => { if (f === keyFile()) throw Object.assign(new Error('too many open files'), { code: 'EMFILE' }); return open(f, ...rest); };
  try {
    assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: false, key: null, error: rk.SAY.notNow });
    for (const body of [{ remove: true }, { remove: true, code: made.code }, {}]) {
      const r = await call('POST', R, SCREEN, body);
      assert.deepEqual([r.status, r.json.because], [409, rk.SAY.notNow]);
    }
    assert.throws(() => rk.remove(), (e) => e.message === rk.SAY.notNow);
  } finally { fs.openSync = open; }
  assert.deepEqual((await call('GET', R, SCREEN)).json.key, made);
});

test('#11288: an agent sees and makes nothing', async (t) => {
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => b.restore());
  enroll('org_1');
  const token = { 'x-kosmos-agent-token': sendertoken.mint('leo').token };
  assert.equal((await call('GET', R, { ...SCREEN, ...token })).status, 403);
  assert.equal((await call('POST', R, { ...SCREEN, ...token }, {})).status, 403);
  assert.equal((await call('GET', R, {})).status, 403);
  assert.equal(fs.existsSync(keyFile()), false);
});

test('#11288: no company or a family makes none; a key for another company, or a damaged one, shows no code and can be removed', async () => {
  assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: false, key: null });
  assert.equal((await call('POST', R, SCREEN, {})).status, 409);
  enroll('org_1', 'family');
  assert.equal((await call('POST', R, SCREEN, {})).status, 409);
  assert.equal(fs.existsSync(keyFile()), false);
  enroll('org_1');
  for (const [spoil, say] of [[() => { rk.make({ org: 'org_2' }); }, rk.SAY.otherOrg], [() => fs.writeFileSync(keyFile(), '{'), rk.SAY.unreadable]]) {
    spoil();
    assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: false, key: null, error: say, remove: true });
    const made = await call('POST', R, SCREEN, {});
    assert.equal(made.status, 409);
    assert.equal(made.json.because, say);
    assert.equal((await call('POST', R, SCREEN, { remove: true })).status, 200);
    assert.deepEqual((await call('GET', R, SCREEN)).json, { offer: true, key: null });
  }
});

const A = '/api/org/restore', board = require('./engine/companyrestoreboard');
test('#11288 slice 6: the restore itself is the screen\'s only, off without the switch, and a remote session signs in again to act on it', async (t) => {
  const b = fleet.install([fleet.agent('leo', { state: 'idle' })]);
  t.after(() => b.restore());
  board._resetForTests();
  const none = { state: 'none', running: false, startedAt: null, last: null };
  assert.deepEqual((await call('GET', A, SCREEN)).json, none);
  const agent = { ...SCREEN, 'x-kosmos-agent-token': sendertoken.mint('leo').token };
  for (const h of [agent, {}]) {
    assert.equal((await call('GET', A, h)).status, 403);
    assert.equal((await call('POST', A, h, { stop: true })).status, 403);
  }
  for (const body of [{ id: 'x', list: true }, { id: 'x', key: 'k' }]) assert.equal((await call('POST', A, SCREEN, body)).json.code, 'another_restore');
  assert.equal((await call('POST', A, SCREEN, { stop: true })).json.code, 'not_running');
  const { needsRemoteStepUp } = require('./server');
  assert.deepEqual([needsRemoteStepUp(A, 'POST'), needsRemoteStepUp(A, 'GET')], [true, false]);
  delete process.env.KOSMOS_ORG_RESTORE;
  assert.deepEqual((await call('GET', A, SCREEN)).json, none);
  assert.equal((await call('POST', A, SCREEN, { id: 'x', list: true })).status, 409);
});

test('#11288 slice 6: a new code is told to Kosmos+ at once, and the code stays while a restore runs with it', async (t) => {
  enroll('org_1');
  let asks = 0;
  const { refresh, running } = board;
  t.after(() => Object.assign(board, { refresh, running }));
  board.refresh = async () => { asks += 1; };
  const { code } = (await call('POST', R, SCREEN, {})).json.key;
  assert.equal(asks, 1);
  await call('POST', R, SCREEN, {});
  assert.equal(asks, 1, 'the code already there was told already');
  board.running = () => true;
  const no = await call('POST', R, SCREEN, { remove: true, code });
  assert.deepEqual([no.status, /Stop it first/.test(no.json.because)], [409, true]);
  assert.ok(rk.read());
  assert.equal((await call('POST', R, SCREEN, {})).json.key.code, code, 'the one that is here is still shown');
  rk.remove();   // as the run does when the files have arrived
  const wait = await call('POST', R, SCREEN, {});
  assert.deepEqual([wait.status, /just finishing/.test(wait.json.because), rk.read()], [409, true, null]);
  board.running = running;
  const again = (await call('POST', R, SCREEN, {})).json.key.code;
  assert.equal((await call('POST', R, SCREEN, { remove: true, code: again })).status, 200);
});

test('#11288 slice 6: through Kosmos+ a finished restore shows its counts and no file name', async (t) => {
  const job = require('./engine/personalrestorejob').forKind('company');
  const { EventEmitter } = require('node:events');
  const { status, refresh } = board;
  t.after(() => { Object.assign(board, { status, refresh }); job.drop(); });
  const child = Object.assign(new EventEmitter(), { send() {}, kill() {} });
  assert.equal(job.start('k', 'ab'.repeat(32), { fork: () => child, base: store.ROOT }).ok, true);
  child.emit('message', { done: { ok: true, restored: 1, failed: 1, details: { failed: [{ path: 'workers/ann/secret.md', why: 'x' }], leftOutAtBackup: 0, leftOut: [] } } });
  await new Promise((r) => setImmediate(() => setImmediate(r)));
  board._resetForTests();
  const here = (await call('GET', A, SCREEN)).json, away = (await call('GET', A, { ...SCREEN, 'x-forwarded-for': '203.0.113.9' })).json;
  assert.equal(here.last.details.failed[0].path, 'workers/ann/secret.md');
  assert.equal(away.last.restored, 1);
  assert.equal(JSON.stringify(away).includes('secret.md'), false);
});
