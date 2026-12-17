'use strict';
/**
 * kosmos#11288 slice 6: the board's record of a company restore, and the one slot it shares with a personal one
 * (engine/companyrestoreboard.js, engine/personalrestorejob.js).
 *
 *   node --test engine/companyrestoreboard-11288.test.js
 */
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#4273)
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-crboard-11288-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.HOME = SANDBOX;
fs.mkdirSync(process.env.AGENT_WORKFORCE_DATA, { recursive: true });
const job = require('./personalrestorejob');
const board = require('./companyrestoreboard');

const ID = 'ab'.repeat(32);
const RELEASED = { state: 'released', org: 'o1', restore: { id: ID, member: 'pat', email: 'pat@company.test', epochs: ['1'], releasedAt: 5, until: 6 } };
const settle = () => new Promise((r) => setImmediate(() => setImmediate(r)));

/* A child that records what it was sent and answers only when told. */
function children() {
  const made = [];
  const fork = () => {
    const c = new EventEmitter();
    Object.assign(c, { sent: [], send(m) { this.sent.push(m); }, kill() { this.killed = true; this.emit('close', null, 'SIGTERM'); } });
    made.push(c);
    return c;
  };
  return { made, deps: { fork, base: SANDBOX, macRequest: async (m, route) => ({ ok: true, data: route }) } };
}

test.beforeEach(() => { process.env.KOSMOS_ORG_RESTORE = '1'; board._resetForTests(); job._resetForTests(); });

test('off without the switch: nothing is asked and nothing is said', async () => {
  delete process.env.KOSMOS_ORG_RESTORE;
  let asks = 0;
  const look = async () => { asks += 1; return RELEASED; };
  assert.equal((await board.refresh({ look })).state, 'none');
  board.startHere();
  assert.deepEqual(await board.status({ fresh: true, deps: { look } }), { state: 'none', running: false, startedAt: null, last: null });
  assert.equal(asks, 0);
});

test('the screen asks at most once a minute, and gets the member\'s email and no member id, company or epoch', async () => {
  let asks = 0;
  const deps = { look: async () => { asks += 1; return RELEASED; } };
  const s = await board.status({ fresh: true, deps });
  assert.deepEqual(s, { state: 'released', restore: { id: ID, email: 'pat@company.test' }, running: false, startedAt: null, last: null });
  await board.status({ fresh: true, deps });
  assert.equal(asks, 1);
});

test('a restore that is over is said until a new code is made', async () => {
  await board.refresh({ look: async () => ({ state: 'finished' }) });
  assert.equal((await board.status()).over, true);
  await board.refresh({ look: async () => ({ state: 'none' }) });
  assert.equal((await board.status()).over, true, 'the next ask finds no code, which is not news');
  board.codeChanged();
  assert.equal((await board.status()).over, undefined);
});

test('only the restore Kosmos+ answered is listed or run, as its own kind, and only its routes are signed', async () => {
  const c = children();
  assert.equal(board.start(ID, 'k1', c.deps).code, 'another_restore');
  await board.refresh({ look: async () => RELEASED });
  assert.equal((await board.list('cd'.repeat(32), c.deps)).code, 'another_restore');
  assert.equal(c.made.length, 0);
  assert.equal(board.start(ID, 'k1', c.deps).ok, true);
  assert.deepEqual(c.made[0].sent[0], { run: { op: 'restore', kind: 'company', key: 'k1', base: SANDBOX, id: ID } });
  const routes = [...job.COMPANY_ROUTES, ...job.ROUTES].map((r) => r.split(' '));
  routes.forEach(([method, route], id) => c.made[0].emit('message', { mac: { id, method, route, body: {} } }));
  await settle();
  const signed = c.made[0].sent.slice(1).filter((m) => m.macAnswer.got.ok).map((m) => 'POST ' + m.macAnswer.got.data);
  assert.deepEqual(signed.sort(), ['done', 'keys', 'manifests', 'mine', 'read'].map((r) => 'POST /v1/mac/org/restore/' + r));
});

test('one restore at a time, whichever kind, and each kind sees and stops only its own', async () => {
  await board.refresh({ look: async () => RELEASED });
  const c = children();
  assert.equal(job.start('p1', c.deps).ok, true);
  assert.equal(board.start(ID, 'k1', c.deps).code, 'restore_running');
  assert.equal((await board.status()).running, false);
  assert.equal(board.stop().code, 'not_running');
  assert.equal(job.status().running, true);
  c.made[0].emit('message', { done: { ok: true, restored: 1 } });
  await settle();
  assert.equal(board.start(ID, 'k1', c.deps).ok, true);
  assert.equal(job.start('p1', c.deps).code, 'restore_running');
  assert.equal(job.stop().code, 'not_running');
  assert.equal(job.status().last.restored, 1, 'and the personal one keeps its own answer');
  // Turning personal backup off touches neither the company's run nor its answer.
  job.offStarting();
  assert.equal(await job.untilIdle(5), true);
  job.forget();
  job.offDone();
  assert.equal(c.made[1].killed, undefined);
  let busy = null;
  await board.refresh({ look: async (o) => { busy = o.busy; return RELEASED; } });
  assert.equal(busy, true, 'the look must know a run is going, or it could take the key from under it');
  c.made[1].emit('message', { done: { ok: true, restored: 2, finished: true, secret: 'x' } });
  await settle();
  const { last } = await board.status();
  assert.deepEqual([last.restored, last.finished, 'secret' in last], [2, true, false]);
  assert.equal(job.status().last, null, 'Off dropped the personal answer');
});
