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

const NONE = { state: 'none', running: false, startedAt: null };
async function ended(answer) {
  const c = children();
  await board.refresh({ look: async () => RELEASED });
  assert.equal(board.start(ID, 'k1', c.deps).ok, true);
  c.made[0].emit('message', { done: answer });
  await settle();
  return c;
}

test('a restore that arrived whole is not offered again, and its result goes when another code is made', async () => {
  await ended({ ok: true, restored: 41, finished: true });
  const { last, ...rest } = await board.status();
  assert.deepEqual([rest, last.restored], [NONE, 41]);
  assert.equal(board.start(ID, 'k1').code, 'another_restore');
  board.codeChanged();
  assert.deepEqual(await board.status(), { ...NONE, last: null });
});

test('a restore that ended another way is asked about at once, and can be started again', async () => {
  await ended({ ok: true, restored: 1, failed: 1 });
  let asks = 0;
  const s = await board.status({ fresh: true, deps: { look: async () => { asks += 1; return RELEASED; } } });
  assert.deepEqual([asks, s.state, s.last.failed], [1, 'released', 1]);
});

test('when Kosmos+ does not answer, what it said last stands; what it refuses is said, with whether the code was confirmed', async () => {
  const down = async () => ({ state: 'unreachable', because: 'Kosmos+ could not be reached.' });
  const no = async () => ({ state: 'unreachable', because: 'Kosmos+ says no.', code: 'restore_not_yours' });
  await board.refresh({ look: down });
  assert.deepEqual([(await board.status()).state, (await board.status()).confirmed], ['unreachable', undefined]);
  for (const said of [{ state: 'waiting' }, RELEASED]) {
    await board.refresh({ look: async () => said });
    await board.refresh({ look: down });
    assert.equal((await board.status()).state, said.state);
  }
  assert.equal(board.start(ID, 'k1', children().deps).ok, true);
  job._resetForTests();
  await board.refresh({ look: no });
  assert.deepEqual([(await board.status()).state, (await board.status()).confirmed], ['unreachable', true]);
  board.codeChanged();
  await board.refresh({ look: no });
  assert.equal((await board.status()).confirmed, undefined, 'a new code has not been confirmed');
});

test('an answer about a code that is gone is dropped, and the new code is asked about without waiting for it', async () => {
  let answer = null;
  const old = board.refresh({ look: () => new Promise((r) => { answer = r; }) });
  await settle();
  board.codeChanged();
  await board.refresh({ look: async () => ({ state: 'waiting' }) });
  answer(RELEASED);
  await old;
  assert.equal((await board.status()).state, 'waiting');
});

test('a list asked for an earlier code is not the answer for the next one', async () => {
  const c = children();
  await board.refresh({ look: async () => RELEASED });
  const first = board.list(ID, c.deps);
  board.codeChanged();
  const next = 'cd'.repeat(32);
  await board.refresh({ look: async () => ({ ...RELEASED, restore: { ...RELEASED.restore, id: next } }) });
  const second = board.list(next, c.deps);
  assert.deepEqual(c.made.map((x) => x.sent[0].run.id), [ID, next]);
  assert.equal(c.made[0].killed, true);
  c.made[1].emit('message', { done: { ok: true, backups: [{ key: 'b' }] } });
  assert.equal((await first).ok, false);
  assert.equal((await second).backups[0].key, 'b');
});

test('a personal restore is told when the one slot is the company\'s, and the other way round', async () => {
  await board.refresh({ look: async () => RELEASED });
  const c = children();
  assert.equal('otherRunning' in job.status(), false);
  board.start(ID, 'k1', c.deps);
  assert.deepEqual([job.status().running, job.status().otherRunning], [false, true]);
  assert.equal('otherRunning' in (await board.status()), false);
});

test('stopped while only telling Kosmos+ is left, the files that arrived are the answer', async () => {
  await board.refresh({ look: async () => RELEASED });
  const c = children();
  board.start(ID, 'k1', c.deps);
  c.made[0].emit('message', { arrived: { ok: true, restored: 7, world: { id: 'w', name: 'W' } } });
  await settle();
  assert.deepEqual([(await board.status()).running, (await board.status()).arrived], [true, true], 'not the end yet, and nothing left to stop');
  assert.equal(board.stop().ok, true);
  await settle();
  const { last } = await board.status();
  assert.deepEqual([last.ok, last.restored, last.world.id, last.code, last.finished], [true, 7, 'w', undefined, undefined]);
});
