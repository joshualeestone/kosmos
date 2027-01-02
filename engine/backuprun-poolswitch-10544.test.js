'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolswitch d1 (plan .claude/plans/poolswitch-10544.md section 7): the pool run through backuprun, with
   `deps.pool: true, deps.poolRun: true` unless a check says otherwise. The state file, the name table and the period
   logic are the real modules in a sandboxed data root; the relay is a stub macRequest or the shared fake
   (test-support/poolfake-10544.js); the take is a stub recording its inputs, or the real takeSnapshot behind a wrapper.
   Nothing leaves the machine. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-backuprun-poolswitch-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const snap = require('./backupsnapshot');
const up = require('./backupupload');
const pt = require('./backuppooltable');
const ps = require('./backuppoolswitch');
const run = require('./backuprun');
const fake = require('../test-support/poolfake-10544');
const { hpkeKeyPair } = require('./hpke');
up.allowHttpForTests(true);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const DAY = 86400 * 1000, WEEK_MS = 7 * DAY;
const PACE_MS = run.PACE_MS;
const MEMBER = hpkeKeyPair();
const PK = MEMBER.pk;
const MKID = snap.memberKeyIdOf(PK);
const ASKED_FOR = `1:${MKID}`;
const DEV = { ok: true, privateKey: crypto.generateKeyPairSync('ed25519').privateKey };
const NOW = Date.parse('2026-10-08T12:00:00Z');
const LABEL = snap.periodOf(NOW);
const hex = (n = 32) => crypto.randomBytes(n).toString('hex');
let pn = 0;
const newPair = () => { pn += 1; return { org: `ps${pn}`, member: 'acct1' }; };
const ensure = (P) => async () => ({ ok: true, epoch: 1, publicKey: PK, ...P });
const blockFor = (over) => Object.assign(bs.forEpoch({}, '1', { memberKeyId: MKID }), over || {});
const periodFor = (label, over) => Object.assign({ label, namingKey: crypto.randomBytes(32), bucket: null, index: new Map() }, over || {});
async function seed(P, { block, periods } = {}) {
  await bs.writeStateAsync(P.org, P.member, Object.assign({ job: {}, periods: periods || [] }, block ? { pool: block } : {}));
  const back = await bs.readStateAsync(P.org, P.member);
  assert.equal(back.ok, true, 'premise: the seeded state reads back');
  return back.state;
}
const readBack = async (P) => { const r = await bs.readStateAsync(P.org, P.member); assert.equal(r.ok, true); return r.state; };
const markOf = (block, label) => (block && Array.isArray(block.marks) ? block.marks.find((m) => m.period === label) : null) || null;
const reasonOf = (state, label) => { const m = markOf(state.pool, label); return m ? m.weekly : null; };
const slotOf = (state, label) => state.periods.find((x) => x.label === label) || null;

/* A stub relay: an admitting probe unless a route's answer is given (an object, or a function of the body answering
   one or undefined for the default). period/remaining shape the /extend answer; 'none' leaves the field out. */
function relayStub(o = {}) {
  const calls = [];
  const macRequest = async (m, route, body) => {
    calls.push([route, body]);
    const given = o[route];
    const r = typeof given === 'function' ? given(body, calls) : given;
    if (r) return r;
    if (route === up.EXTEND_ROUTE) {
      const data = { epoch: 1, extensions: [], unknown: body.names.slice() };
      if (o.period !== 'none') data.period = o.period === undefined ? LABEL : o.period;
      if (o.remaining !== 'none') data.remaining = o.remaining || { objects: 1000000, bytes: 2 ** 50 };
      return { ok: true, data };
    }
    if (route === up.POOL_HEAD_ROUTE) return { ok: true, data: { epoch: 1, heads: [], unknown: body.names.slice() } };
    throw new Error(`the stub relay got an unexpected route ${route}`);
  };
  return { macRequest, calls, routes: () => calls.map(([r]) => r), count: (route) => calls.filter(([r]) => r === route).length };
}
const WEEKLY_OK = () => ({ ok: true, manifestKey: 'm1', files: 1, added: new Map(), bucket: null, sealedHash: 'cd'.repeat(32) });
/* The pool stub's answers, built by the real poolAnswer with the snapshot's pool state shape and past set. */
const SP = (over) => Object.assign({ bucketPrefix: null, charge: { objects: 0, bytes: 0 }, demotedNames: new Set(), past: true }, over || {});
const built = (raw, sp) => snap.poolAnswer(raw, SP(sp), false);
const FALL = (end, over, sp) => built(Object.assign({ ok: false, because: `the pool run ended ${end}`, pool: { end, fallThrough: true, reason: 'failure' } }, over || {}), sp);
/* A take that records every input (and the state on disk at the call) and answers a pool take with `poolAns` and a
   weekly take with `weeklyAns` (default a weekly ok). */
function stubTake(poolAns, weeklyAns) {
  const calls = [];
  const fn = async (input, d) => {
    const rec = { pool: Object.hasOwn(input, 'pool'), input, deps: d, onDisk: bs.readState(input.ctx.org, input.ctx.member).state };
    calls.push(rec);
    const a = rec.pool ? (typeof poolAns === 'function' ? await poolAns(input, d, rec) : (poolAns === undefined ? FALL('weekly') : poolAns))
      : (typeof weeklyAns === 'function' ? await weeklyAns(input, d, rec) : (weeklyAns === undefined ? WEEKLY_OK() : weeklyAns));
    rec.answer = a;
    return a;
  };
  fn.calls = calls;
  return fn;
}
const runWith = (P, over) => run.runBackup({ roots: [] }, Object.assign({ now: () => NOW, deviceKey: () => DEV, ensureMemberKey: ensure(P), pool: true, poolRun: true }, over));
/* A writeStateAsync wrapper: answers through the real one, rejecting the call `rejectIf` picks (once), and logging
   each call's pool block. */
function wrapWrites(rejectIf, leftOut) {
  const real = bs.writeStateAsync;
  const log = [];
  let rejected = false;
  bs.writeStateAsync = async (org, member, state) => {
    const entry = { pool: state.pool ? Object.assign({}, state.pool) : null, state };
    log.push(entry);
    if (!rejected && rejectIf && rejectIf(state, log.length)) { rejected = true; entry.rejected = true; throw Object.assign(new Error('a test refusal'), { code: 'EIO' }); }
    const w = await real(org, member, state);
    if (leftOut && leftOut(log.length)) { entry.leftOut = true; return { poolLeftOut: true }; }
    return w;
  };
  log.restore = () => { bs.writeStateAsync = real; };
  return log;
}

test('S1 the memory gate is closed in production: the switch on and no seam, the take gets no pool and no probe is sent', async () => {
  const P = newPair();
  const before = await seed(P, { block: blockFor() });
  const relay = relayStub();
  const take = stubTake();
  const r = await runWith(P, { poolRun: undefined, macRequest: relay.macRequest, takeSnapshot: take });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(run.POOL_MEMORY_GATE_MET, false);
  assert.equal(take.calls.length, 1);
  assert.ok(Buffer.isBuffer(take.calls[0].input.poolNamingKey), 'premise: the switch is on, the slice (i) path ran');
  assert.equal(take.calls[0].pool, false, 'no pool input');
  assert.equal(relay.calls.length, 0, 'no /extend and no pool-head request');
  const after = await readBack(P);
  assert.equal(after.pool.runStarted, null);
  assert.deepEqual(after.pool.marks, before.pool.marks);
  assert.equal(after.pool.tableKeyId, before.pool.tableKeyId);
});

test('S2 the seam opens it, and the pool input is right (bucket null and { prefix }, the deadline, the ctx, lastSealed)', async () => {
  const t0 = Date.now();
  const label = snap.periodOf(t0);
  const b = await fake.bucket();
  try {
    for (const bucket of [null, 'X']) {
      const P = newPair();
      const sealed = 'ab'.repeat(32);
      await seed(P, { block: blockFor({ bucket }), periods: [periodFor(label, { manifestAsks: 1, askedAt: t0 - PACE_MS - 1000, askedFor: ASKED_FOR, sealed })] });
      const c = fake.coordinator(b, { owner: `${P.org}/${P.member}`, epoch: 1 });
      let before = null;
      const take = stubTake((input) => { before = c.calls.slice(); return FALL('weekly'); });
      const flags = [];
      await runWith(P, { now: () => t0, macRequest: c.macRequest, takeSnapshot: take, poolRunFlags: (f) => flags.push(f) });
      assert.deepEqual(before.map(([r]) => r), [up.EXTEND_ROUTE, up.POOL_HEAD_ROUTE], 'premise: one /extend and one pool-head before the take');
      assert.equal(before[0][1].names.length, 1);
      assert.deepEqual(before[1][1].names, before[0][1].names);
      const pc = take.calls.find((x) => x.pool);
      assert.ok(pc, 'a pool take ran');
      const rs = pc.onDisk.pool.runStarted;
      assert.equal(rs.kind, 'run');
      for (const m of ['peek', 'statOf', 'entry', 'prove', 'demote', 'drop', 'addSeal', 'setAside', 'setPending', 'setManifestNames', 'setStat', 'dropStat']) assert.equal(typeof pc.input.pool.table[m], 'function', m);
      assert.deepEqual(pc.input.pool.bucket, bucket === null ? null : { prefix: 'X' });
      assert.equal(pc.input.pool.deadlineMs, rs.started + 10 * 60 * 1000);
      assert.equal(pc.input.ctx.period, label);
      assert.equal(pc.input.ctx.org, P.org);
      assert.equal(pc.input.ctx.member, P.member);
      assert.equal(pc.input.lastSealed, sealed);
      assert.deepEqual(flags, [{ periodSkew: false }], 'the observer, once, no skew');
    }
  } finally { await b.close(); }
});

/* S3: one arm per probe outcome, over the stub take and a stub relay. */
async function probeArm(relayOpts, expect) {
  const P = newPair();
  await seed(P, { block: blockFor() });
  const relay = relayStub(relayOpts);
  const take = stubTake();
  const flags = [];
  const r = await runWith(P, { macRequest: relay.macRequest, takeSnapshot: take, poolRunFlags: (f) => flags.push(f) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(take.calls.length, 1, 'premise: one take');
  assert.equal(take.calls[0].pool, false, 'premise: without pool, answered by the stub');
  const st = await readBack(P);
  assert.equal(st.pool.runStarted, null, 'no run mark');
  assert.equal(markOf(st.pool, LABEL), null, 'no mark');
  assert.equal(st.pool.poolOffUntil, expect.poolOff ? NOW + DAY : null, expect.poolOff ? 'pool-off for a day' : 'no pool-off');
  assert.deepEqual(flags, [{ periodSkew: expect.skew === true }], 'the observer, once');
  return relay;
}
const REF = (status, code, because) => ({ ok: false, because: because || `refused ${status} ${code || ''}`, refusal: Object.assign({ status }, code ? { code } : {}) });
test('S3 probe outcomes that turn the pool off for a day', async () => {
  let rl = await probeArm({ [up.EXTEND_ROUTE]: REF(409, 'backup_pool_off') }, { poolOff: true });
  assert.equal(rl.count(up.EXTEND_ROUTE), 1, 'premise: the stubbed answer was given once');
  rl = await probeArm({ [up.EXTEND_ROUTE]: { ok: false, because: `the tunnel does not sign POST "${up.EXTEND_ROUTE}"` } }, { poolOff: true });
  assert.equal(rl.count(up.EXTEND_ROUTE), 1);
  await probeArm({ [up.EXTEND_ROUTE]: REF(404) }, { poolOff: true });
  rl = await probeArm({ [up.POOL_HEAD_ROUTE]: REF(409, 'read_needs_escrowd') }, { poolOff: true });
  assert.equal(rl.count(up.POOL_HEAD_ROUTE), 1);
  await probeArm({ remaining: 'none' }, { poolOff: true });
  await probeArm({ remaining: { objects: 100, bytes: null } }, { poolOff: true });
  await probeArm({ remaining: { objects: -1, bytes: 100 } }, { poolOff: true });
  await probeArm({ remaining: { objects: 100, bytes: '100' } }, { poolOff: true });
});
test('S3 probe outcomes that are weekly this run only (a transient, replayed twice, another refusal, otherEpoch, the controls)', async () => {
  let rl = await probeArm({ [up.EXTEND_ROUTE]: { ok: false, because: 'Kosmos+ did not answer' } }, {});
  assert.equal(rl.count(up.EXTEND_ROUTE), 1, 'premise: the transient was given');
  rl = await probeArm({ [up.EXTEND_ROUTE]: REF(409, 'replayed') }, {});
  assert.equal(rl.count(up.EXTEND_ROUTE), 2, 'premise: askSigned retried once on replayed');
  await probeArm({ [up.EXTEND_ROUTE]: REF(403, 'backup_forbidden') }, {});
  rl = await probeArm({ [up.EXTEND_ROUTE]: (body) => ({ ok: true, data: { epoch: 2, period: LABEL, extensions: [], unknown: body.names.slice(), remaining: { objects: 1, bytes: 1 } } }) }, {});
  assert.equal(rl.count(up.POOL_HEAD_ROUTE), 0, 'otherEpoch: no pool-head');
  // CONTROL ROUTE: the tunnel's text naming another route is not pool-off, on /extend and on pool-head.
  await probeArm({ [up.EXTEND_ROUTE]: { ok: false, because: `the tunnel does not sign POST "${up.GRANT_ROUTE}"` } }, {});
  rl = await probeArm({ [up.POOL_HEAD_ROUTE]: { ok: false, because: `the tunnel does not sign POST "${up.EXTEND_ROUTE}"` } }, {});
  assert.equal(rl.count(up.POOL_HEAD_ROUTE), 1, 'premise: an admitting /extend, then the pool-head answer given');
  // A 404 CARRYING backup_off: not pool-off, on /extend and on pool-head.
  await probeArm({ [up.EXTEND_ROUTE]: REF(404, 'backup_off') }, {});
  await probeArm({ [up.POOL_HEAD_ROUTE]: REF(404, 'backup_off') }, {});
});
test('S3 a null period is not skew; a period unlike the label is, and the observer reads it', async () => {
  await probeArm({ period: 'none' }, {});
  await probeArm({ period: 7 }, {});
  await probeArm({ period: snap.periodOf(NOW + WEEK_MS) }, { skew: true });
});

test('S5 what stops a pool run before the probe: a weekly mark, poolListsUsedUp, poolOffUntil ahead, 33 requests; 32 probes', async () => {
  const mk = (over) => ({ period: LABEL, weekly: null, weeklyByChoice: null, poolListsUsedUp: null, fillDone: null, ...over });
  const arms = [
    { block: blockFor({ marks: [mk({ weekly: 'choice' })] }) },
    { block: blockFor({ marks: [mk({ weekly: 'failure' })] }) },
    { block: blockFor({ marks: [mk({ poolListsUsedUp: true })] }) },
    { block: blockFor({ poolOffUntil: NOW + 1000 }) },
    { block: blockFor(), asks: 33 },
  ];
  for (const a of arms) {
    const P = newPair();
    await seed(P, { block: a.block, periods: a.asks ? [periodFor(LABEL, { manifestAsks: a.asks, askedAt: NOW - PACE_MS - 1, askedFor: ASKED_FOR })] : [] });
    const relay = relayStub();
    const take = stubTake();
    const r = await runWith(P, { macRequest: relay.macRequest, takeSnapshot: take });
    assert.equal(relay.calls.length, 0, 'no probe');
    assert.equal(take.calls.length, 1, 'premise: one take');
    assert.equal(take.calls[0].pool, false);
    assert.equal(r.ok, true, 'the weekly take ran and its ok is the answer');
  }
  const P = newPair();
  await seed(P, { block: blockFor(), periods: [periodFor(LABEL, { manifestAsks: 32, askedAt: NOW - PACE_MS - 1, askedFor: ASKED_FOR })] });
  const relay = relayStub();
  await runWith(P, { macRequest: relay.macRequest, takeSnapshot: stubTake() });
  assert.equal(relay.count(up.EXTEND_ROUTE), 1, 'the boundary: 32 probes');
});

test('S13 a block left out: no probe and no poolNamingKey, seam on or gate closed, and for the granted week too', async () => {
  // SEAM ON
  let P = newPair();
  await seed(P, { block: blockFor() });
  let relay = relayStub();
  let take = stubTake();
  let log = wrapWrites(null, (n) => n === 1);
  try { await runWith(P, { macRequest: relay.macRequest, takeSnapshot: take }); } finally { log.restore(); }
  assert.equal(log[0].leftOut, true, 'premise: the first write answered left out');
  assert.equal(relay.calls.length, 0, 'no probe');
  assert.equal(take.calls.length, 1);
  assert.equal(take.calls[0].input.poolNamingKey, undefined);
  // GATE CLOSED
  P = newPair();
  await seed(P, { block: blockFor() });
  take = stubTake();
  log = wrapWrites(null, (n) => n === 1);
  try { await runWith(P, { poolRun: undefined, takeSnapshot: take }); } finally { log.restore(); }
  assert.equal(log[0].leftOut, true);
  assert.equal(take.calls[0].input.poolNamingKey, undefined);
  // CONTROL: the real answer passed through, the key is passed
  P = newPair();
  await seed(P, { block: blockFor() });
  take = stubTake();
  await runWith(P, { poolRun: undefined, takeSnapshot: take });
  assert.ok(Buffer.isBuffer(take.calls[0].input.poolNamingKey), 'CONTROL: the assertion can see the key');
  // GRANTED WEEK
  P = newPair();
  await seed(P, { block: blockFor() });
  const next = snap.periodOf(NOW + WEEK_MS);
  take = stubTake(undefined, (input) => (input.ctx.period === LABEL ? { ok: false, newPeriod: true, grantedPeriod: next, because: 'next week', added: new Map(), bucket: null } : WEEKLY_OK()));
  log = wrapWrites(null, (n) => n === 1);
  try { await runWith(P, { poolRun: undefined, takeSnapshot: take }); } finally { log.restore(); }
  assert.equal(take.calls.length, 2, 'premise: two takes');
  assert.equal(take.calls[1].input.ctx.period, next);
  assert.equal(take.calls[1].input.poolNamingKey, undefined, 'the run-level flag holds in the granted week');
});

/* A deps.poolTable that passes through to the real one, counting each call, with per-call overrides. */
function tableSeam(over) {
  const counts = { readHeader: 0, reading: 0, startTable: 0, loadTable: 0 };
  const log = [];
  const seam = {};
  for (const m of Object.keys(counts)) {
    seam[m] = (...a) => { counts[m] += 1; log.push(m); return over && over[m] ? over[m](pt[m], ...a) : pt[m](...a); };
  }
  return { seam, counts, log };
}

test('S6 the run mark is on disk before the first table call; a fall-through clears it with the failure in one write', async () => {
  const P = newPair();
  await seed(P, { block: blockFor() });
  let seen = null, readingSeen = null;
  const t = tableSeam({
    readHeader: (real, org, member, opts) => { seen = bs.readState(org, member).state.pool.runStarted; return real(org, member, opts); },
    reading: (real, b, info) => { readingSeen = real(b, info); return readingSeen; },
  });
  const log = wrapWrites();
  let betweenTakes = null;
  const take = stubTake((input) => { betweenTakes = log.length; return FALL('weekly'); }, () => { betweenTakes = log.length - betweenTakes; return WEEKLY_OK(); });
  try { await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take, poolTable: t.seam }); } finally { log.restore(); }
  assert.equal(t.counts.readHeader, 1, 'premise: the wrapper was called once');
  assert.equal(readingSeen, 'FRESH', 'premise: the reading was FRESH');
  assert.equal(t.counts.startTable, 1, 'premise: startTable passed through once');
  assert.equal(seen && seen.period, LABEL);
  assert.equal(seen && seen.kind, 'run');
  assert.equal(take.calls.length, 2);
  assert.equal(betweenTakes, 1, 'one write between the pool take and the fallback\'s take');
  const onDisk = take.calls[1].onDisk;
  assert.equal(onDisk.pool.runStarted, null);
  assert.equal(reasonOf(onDisk, LABEL), 'failure');
});
test('S6 a leftover run mark is consumed at the first write: failure when the period has no reason, choice kept, fill adds none', async () => {
  const PREV = snap.periodOf(NOW - WEEK_MS);
  const mk = (over) => ({ period: PREV, weekly: null, weeklyByChoice: null, poolListsUsedUp: null, fillDone: null, ...over });
  const cases = [
    { name: 'run, no reason', block: blockFor({ runStarted: { period: PREV, started: NOW - WEEK_MS, kind: 'run' }, accessFaultSince: NOW - 2 * WEEK_MS }), want: 'failure' },
    { name: 'run, choice', block: blockFor({ runStarted: { period: PREV, started: NOW - WEEK_MS, kind: 'run' }, marks: [mk({ weekly: 'choice' })] }), want: 'choice' },
    { name: 'fill', block: blockFor({ runStarted: { period: PREV, started: NOW - WEEK_MS, kind: 'fill' } }), want: null },
  ];
  for (const c of cases) {
    const P = newPair();
    const seeded = await seed(P, { block: c.block });
    assert.equal(seeded.pool.runStarted.period, PREV, `premise (${c.name}): the leftover is on disk`);
    const log = wrapWrites();
    try { await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: stubTake() }); } finally { log.restore(); }
    const first = log[0].pool;
    assert.equal(first.runStarted, null, `${c.name}: runStarted null at the first write`);
    const m = markOf(first, PREV);
    assert.equal(m ? m.weekly : null, c.want, c.name);
    assert.equal(first.accessFaultSince, seeded.pool.accessFaultSince, `${c.name}: accessFaultSince never changes`);
  }
});
test('S6 failed pool writes: the run mark, the rotation, the pool-off and tableKeyId, each rejected once', async () => {
  // the RUN-MARK write rejected
  let P = newPair();
  await seed(P, { block: blockFor() });
  let t = tableSeam();
  let take = stubTake();
  let log = wrapWrites((s) => s.pool && s.pool.runStarted && s.pool.runStarted.kind === 'run');
  try { await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take, poolTable: t.seam }); } finally { log.restore(); }
  assert.ok(log.find((e) => e.rejected && e.pool.runStarted), 'premise: the run-mark write was the one rejected');
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
  assert.equal(t.log.length, 0, 'no table step');
  let st = await readBack(P);
  assert.equal(st.pool.runStarted, null, 'runStarted null on disk');
  assert.equal(reasonOf(st, LABEL), null, 'no reason for the label');
  // the ROTATION write rejected
  P = newPair();
  const seededKey = (await seed(P, { block: blockFor({ rotationOwed: true }) })).pool.namingKey;
  take = stubTake();
  log = wrapWrites((s) => s.pool && !s.pool.namingKey.equals(seededKey));
  try { await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take }); } finally { log.restore(); }
  assert.ok(log.find((e) => e.rejected && !e.pool.namingKey.equals(seededKey)), 'premise: the rotation write was rejected');
  st = await readBack(P);
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
  assert.equal(st.pool.runStarted, null);
  assert.equal(reasonOf(st, LABEL), 'failure');
  assert.ok(!st.pool.namingKey.equals(seededKey), 'the rotated key on disk');
  assert.ok(st.pool.namingKey.equals(take.calls[0].input.poolNamingKey), 'equal to the take\'s poolNamingKey');
  // the POOL-OFF write rejected
  P = newPair();
  await seed(P, { block: blockFor() });
  take = stubTake();
  log = wrapWrites((s) => s.pool && s.pool.poolOffUntil !== null);
  try { await runWith(P, { macRequest: relayStub({ [up.EXTEND_ROUTE]: REF(409, 'backup_pool_off') }).macRequest, takeSnapshot: take }); } finally { log.restore(); }
  assert.ok(log.find((e) => e.rejected && e.pool.poolOffUntil), 'premise: the pool-off write was rejected');
  assert.equal(take.calls.length, 1);
  assert.equal((await readBack(P)).pool.poolOffUntil, null, 'poolOffUntil as seeded');
  // the tableKeyId write rejected (FRESH)
  P = newPair();
  await seed(P, { block: blockFor() });
  take = stubTake();
  log = wrapWrites((s) => s.pool && s.pool.tableKeyId !== null);
  try { await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take }); } finally { log.restore(); }
  assert.ok(log.find((e) => e.rejected && e.pool.tableKeyId), 'premise: the tableKeyId write was rejected');
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
  st = await readBack(P);
  assert.equal(st.pool.tableKeyId, null);
  assert.equal(st.pool.runStarted, null);
  assert.equal(reasonOf(st, LABEL), 'failure');
});

test('S8 the fall-through in the same tick: two takes, the pool run\'s requests counted on disk, not paced', async () => {
  const P = newPair();
  await seed(P, { block: blockFor() });
  const take = stubTake(FALL('weekly', { manifestAsks: 2, askedAt: NOW }));
  const r = await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take });
  assert.equal(take.calls.length, 2, 'premise: the pool call was logged, then the fallback');
  assert.equal(take.calls[1].pool, false);
  assert.equal(slotOf(take.calls[1].onDisk, LABEL).manifestAsks, 2);
  assert.equal(take.calls[1].onDisk.pool.runStarted, null);
  assert.equal(r.ok, true, 'not paced: the fallback ran and answered');
});
test('S8 the fallback re-reads the count: 32 seeded plus the pool run\'s 5 is past the cap, overAllowance, no second take', async () => {
  const P = newPair();
  await seed(P, { block: blockFor(), periods: [periodFor(LABEL, { manifestAsks: 32, askedAt: NOW - PACE_MS - 1, askedFor: ASKED_FOR })] });
  const take = stubTake(FALL('weekly', { manifestAsks: 5, askedAt: NOW }));
  const r = await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take });
  assert.equal(take.calls.length, 1, 'premise: the pool call reached backuprun, and no second take');
  assert.equal(r.overAllowance, true, JSON.stringify(r));
});
test('S8 the checkpoint arm: the fallback\'s checkpoint keeps the pool run\'s requests and no sealed', async () => {
  const P = newPair();
  await seed(P, { block: blockFor(), periods: [periodFor(LABEL, { manifestAsks: 0, askedAt: NOW - PACE_MS - 1, askedFor: ASKED_FOR, sealed: 'ef'.repeat(32) })] });
  let disk = null;
  const take = stubTake(FALL('weekly', { manifestAsks: 2, askedAt: NOW }), async (input, d) => {
    await d.checkpoint(new Map(), null);
    disk = bs.readState(P.org, P.member).state;
    return WEEKLY_OK();
  });
  await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take, planGb: 5 });
  assert.equal(take.calls.length, 2);
  assert.equal(slotOf(disk, LABEL).manifestAsks, 2, 'the checkpoint wrote the re-read count');
  assert.equal(slotOf(disk, LABEL).sealed, undefined, 'and no sealed');
});
test('S8 the final count: the pool run\'s 2 plus the fallback\'s 3', async () => {
  const P = newPair();
  await seed(P, { block: blockFor(), periods: [periodFor(LABEL, { manifestAsks: 0 })] });
  const take = stubTake(FALL('weekly', { manifestAsks: 2, askedAt: NOW }), Object.assign(WEEKLY_OK(), { manifestAsks: 3, askedAt: NOW + 1 }));
  await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take });
  assert.equal(take.calls.length, 2); assert.equal(take.calls[1].pool, false);
  assert.equal(slotOf(take.calls[1].onDisk, LABEL).manifestAsks, 2, 'premise: 2 on disk inside the fallback');
  assert.equal(slotOf(await readBack(P), LABEL).manifestAsks, 5);
});

/* S9: the ending table, one test per row, over stub pool answers built by poolAnswer. */
const OK_POOL = (end, over) => built(Object.assign({ ok: true, manifestKey: 'pm1', files: 1, added: new Map(), bucket: null, sealedHash: 'aa'.repeat(32), manifestAsks: 1, askedAt: NOW,
  pool: { end, fallThrough: false, reason: null } }, end === 'unchanged' ? { unchanged: true, manifestAsks: 0 } : {}, over || {}));
async function endingArm(answer, { block, periods, weekly } = {}) {
  const P = newPair();
  const seeded = await seed(P, { block: block || blockFor(), periods: typeof periods === 'function' ? periods(P) : periods });
  const relay = relayStub();
  const take = stubTake(answer, weekly);
  const r = await runWith(P, { macRequest: relay.macRequest, takeSnapshot: take });
  assert.equal(take.calls[0].pool, true, 'premise: the stub answered the pool take');
  return { P, seeded, take, r, st: await readBack(P), relay };
}
test('S9 row complete: accessFaultSince cleared, sealed the pool hash, one take', async () => {
  const a = await endingArm(OK_POOL('complete'), { block: blockFor({ accessFaultSince: NOW - 1000 }) });
  assert.equal(a.take.calls.length, 1);
  assert.equal(a.st.pool.accessFaultSince, null);
  assert.equal(reasonOf(a.st, LABEL), null);
  assert.equal(slotOf(a.st, LABEL).sealed, 'aa'.repeat(32));
});
test('S9 row unchanged: accessFaultSince cleared, sealed kept, one take', async () => {
  const sealed = 'aa'.repeat(32);
  const a = await endingArm(OK_POOL('unchanged', { sealedHash: sealed }), { block: blockFor({ accessFaultSince: NOW - 1000 }),
    periods: [periodFor(LABEL, { manifestAsks: 1, askedAt: NOW - PACE_MS - 1, askedFor: ASKED_FOR, sealed })] });
  assert.equal(a.take.calls.length, 1);
  assert.equal(a.st.pool.accessFaultSince, null);
  assert.equal(reasonOf(a.st, LABEL), null);
  assert.equal(slotOf(a.st, LABEL).sealed, sealed);
});
test('S9 row precheck, tooLarge: the label marked failure, and a second run in the period sends no probe', async () => {
  const ans = built({ ok: false, tooLarge: true, because: 'too large', pool: { end: 'precheck', fallThrough: false, reason: null } });
  assert.equal(ans.pool.end, 'precheck'); assert.equal(ans.tooLarge, true, 'premise: the flag at the top level');
  const a = await endingArm(ans);
  assert.equal(a.relay.count(up.EXTEND_ROUTE), 1, 'premise: the first run probed');
  assert.equal(a.take.calls.length, 1);
  assert.equal(reasonOf(a.st, LABEL), 'failure');
  const relay = relayStub();
  const take = stubTake();
  await runWith(a.P, { macRequest: relay.macRequest, takeSnapshot: take });
  assert.equal(relay.calls.length, 0, 'no /extend and no pool-head');
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
});
test('S9 row precheck, staleIndex: no reason, the index dropped, and a second run probes', async () => {
  const ans = built({ ok: false, staleIndex: true, because: 'stale', pool: { end: 'precheck', fallThrough: false, reason: null } });
  assert.equal(ans.staleIndex, true, 'premise: the flag at the top level');
  const idx = (P) => new Map([[hex(), { key: `${P.org}/${P.member}/1/${LABEL}/${hex(16)}`, lockedUntilMs: NOW + 40 * DAY, memberKeyId: MKID }]]);
  const a = await endingArm(ans, { periods: (P) => [periodFor(LABEL, { index: idx(P), bucket: 'h/b/' })] });
  assert.equal([...slotOf(a.seeded, LABEL).index].length, 1, 'premise: the index seeded');
  assert.equal(reasonOf(a.st, LABEL), null);
  assert.equal([...slotOf(a.st, LABEL).index].length, 0, 'the seeded index dropped');
  const relay = relayStub();
  await runWith(a.P, { macRequest: relay.macRequest, takeSnapshot: stubTake() });
  assert.equal(relay.count(up.EXTEND_ROUTE), 1, 'the second run probes');
});
test('S9 row choice: the label choice, two takes', async () => {
  const a = await endingArm(FALL('choice', { pool: { end: 'choice', fallThrough: true, reason: 'choice' } }));
  assert.equal(a.take.calls.length, 2);
  assert.equal(reasonOf(a.st, LABEL), 'choice');
});
test('S9 row access: failure and the fault noted; in the fault\'s own period kept with no pool-off; from an earlier period pool-off 7 days', async () => {
  let a = await endingArm(FALL('access'));
  assert.equal(reasonOf(a.st, LABEL), 'failure');
  assert.equal(a.st.pool.accessFaultSince, NOW);
  assert.equal(a.st.pool.poolOffUntil, null);
  a = await endingArm(FALL('access'), { block: blockFor({ accessFaultSince: NOW - 1000 }) });
  assert.equal(a.st.pool.accessFaultSince, NOW - 1000);
  assert.equal(a.st.pool.poolOffUntil, null);
  a = await endingArm(FALL('access'), { block: blockFor({ accessFaultSince: NOW - 2 * WEEK_MS }) });
  assert.equal(a.st.pool.poolOffUntil, NOW + 7 * DAY);
  assert.equal(a.take.calls.length, 2);
});
test('S9 row breaker: failure and pool-off 7 days', async () => {
  const a = await endingArm(FALL('breaker'));
  assert.equal(reasonOf(a.st, LABEL), 'failure'); assert.equal(a.st.pool.poolOffUntil, NOW + 7 * DAY);
});
test('S9 row poolOff: failure and pool-off a day', async () => {
  const a = await endingArm(FALL('poolOff'));
  assert.equal(reasonOf(a.st, LABEL), 'failure'); assert.equal(a.st.pool.poolOffUntil, NOW + DAY);
});
test('S9 row poolLists: failure and poolListsUsedUp', async () => {
  const a = await endingArm(FALL('poolLists'));
  assert.equal(reasonOf(a.st, LABEL), 'failure'); assert.equal(markOf(a.st.pool, LABEL).poolListsUsedUp, true);
});
/* The rotating rows and their epoch control, each seeded with a sealed the fallback would get as lastSealed. */
const SEED_SEALED = 'be'.repeat(32);
const sealedSeed = () => [periodFor(LABEL, { manifestAsks: 1, askedAt: NOW - PACE_MS - 1, askedFor: ASKED_FOR, sealed: SEED_SEALED })];
async function rotatingArm(ans, failingFallback) {
  const a = await endingArm(ans, { periods: sealedSeed(), weekly: failingFallback ? { ok: false, because: 'x', manifestAsks: 0, added: new Map(), bucket: null } : Object.assign(WEEKLY_OK(), { sealedHash: 'ce'.repeat(32) }) });
  assert.equal(slotOf(a.seeded, LABEL).sealed, SEED_SEALED, 'premise: the seed on disk before the run');
  assert.equal(a.take.calls.length, 2);
  return a;
}
const ROT = () => FALL('rotate');
const MOVED = (m) => FALL('moved', { pool: { end: 'moved', fallThrough: true, reason: 'failure', moved: m } });
test('S9 row rotate: a new key, bucket null, the label rotated and failed, sealed deleted (no lastSealed; none in the final record)', async () => {
  let a = await rotatingArm(ROT(), false);
  assert.ok(!a.st.pool.namingKey.equals(a.seeded.pool.namingKey));
  assert.equal(a.st.pool.bucket, null);
  assert.ok(a.st.pool.rotations.includes(LABEL));
  assert.equal(reasonOf(a.st, LABEL), 'failure');
  assert.equal(a.take.calls[1].input.lastSealed, undefined, 'the fallback has no lastSealed');
  a = await rotatingArm(ROT(), true);
  assert.equal(slotOf(a.st, LABEL).sealed, undefined, 'failing fallback: no sealed in the final record');
});
test('S9 row moved bucket: rotates, sealed deleted', async () => {
  let a = await rotatingArm(MOVED('bucket'), false);
  assert.ok(!a.st.pool.namingKey.equals(a.seeded.pool.namingKey));
  assert.equal(a.take.calls[1].input.lastSealed, undefined);
  a = await rotatingArm(MOVED('bucket'), true);
  assert.equal(slotOf(a.st, LABEL).sealed, undefined);
});
test('S9 row moved epoch: failure only, the key unchanged, sealed kept (the control that lastSealed can be seen)', async () => {
  let a = await rotatingArm(MOVED('epoch'), false);
  assert.ok(a.st.pool.namingKey.equals(a.seeded.pool.namingKey));
  assert.equal(reasonOf(a.st, LABEL), 'failure');
  assert.equal(a.take.calls[1].input.lastSealed, SEED_SEALED, 'CONTROL: a kept sealed reaches the fallback');
  a = await rotatingArm(MOVED('epoch'), true);
  assert.equal(slotOf(a.st, LABEL).sealed, SEED_SEALED);
});
test('S9 the 28-day breaker: a second rotation 3 periods after the first, and the boundary at 7, 8 and 9 periods', async () => {
  for (const [k, off] of [[3, true], [7, true], [8, false], [9, false]]) {
    const earlier = snap.periodOf(NOW - k * WEEK_MS);
    const { periodEndMs } = require('./backuppoolwalk');
    assert.equal(periodEndMs(LABEL) - periodEndMs(earlier), k * WEEK_MS, `premise: ${k} periods apart`);
    const a = await endingArm(ROT(), { block: blockFor({ rotations: [earlier] }) });
    assert.ok(!a.st.pool.namingKey.equals(a.seeded.pool.namingKey), 'premise: it rotated');
    assert.equal(a.st.pool.poolOffUntil, off ? NOW + 28 * DAY : null, `${k} periods`);
  }
});
test('S9 row newPeriod: failure', async () => {
  const a = await endingArm(FALL('newPeriod', { pool: { end: 'newPeriod', fallThrough: true, reason: 'failure', newPeriod: true } }));
  assert.equal(reasonOf(a.st, LABEL), 'failure'); assert.equal(a.take.calls.length, 2);
});
test('S9 every other end: failure', async () => {
  for (const end of ['input', 'predict', 'gate', 'deadline', 'budget', 'regate', 'weekly', 'member', 'abandon', 'tooManyPieces', 'tooLarge', 'nothing', 'threw', 'failed']) {
    const a = await endingArm(FALL(end));
    assert.equal(reasonOf(a.st, LABEL), 'failure', end);
    assert.equal(a.take.calls.length, 2, end);
  }
});
test('S9 demoted on a fall-through deletes sealed, and the fallback has no lastSealed', async () => {
  const ans = FALL('weekly', { manifestAsks: 0 }, { demotedNames: new Set([hex()]) });
  assert.equal(ans.pool.demoted, 1, 'premise: demoted under pool');
  const a = await endingArm(ans, { periods: sealedSeed() });
  assert.equal(a.take.calls[1].input.lastSealed, undefined);
  assert.equal(slotOf(a.st, LABEL).sealed, 'cd'.repeat(32), 'the fallback\'s own sealed');
});
test('S9 no pool in the answer: a fall-through with failure, the bucket left null, the fallback\'s answer', async () => {
  const a = await endingArm(null);
  assert.equal(a.seeded.pool.bucket, null, 'premise: the seeded bucket is null');
  assert.equal(a.take.calls[0].answer, null, 'premise: the stub answered null');
  assert.equal(a.take.calls.length, 2); assert.equal(a.take.calls[1].pool, false);
  assert.equal(reasonOf(a.st, LABEL), 'failure');
  assert.equal(a.st.pool.runStarted, null);
  assert.equal(a.st.pool.bucket, null);
  assert.equal(a.r.ok, true, 'the tick\'s answer is the fallback\'s');
});

test('S10 the bucket rules: learned once, never over another, on fall-throughs too; a rotation wins; the length test', async () => {
  let a = await endingArm(OK_POOL('complete'), {});
  assert.equal(a.st.pool.bucket, null, 'premise: no prefix given');
  const withPrefix = (ans, prefix) => { ans.pool.bucketPrefix = prefix; return ans; };
  a = await endingArm(withPrefix(OK_POOL('complete'), 'P'));
  assert.equal(a.st.pool.bucket, 'P');
  a = await endingArm(withPrefix(OK_POOL('unchanged', { sealedHash: SEED_SEALED }), null), { block: blockFor({ bucket: 'X' }), periods: sealedSeed() });
  assert.equal(a.st.pool.bucket, 'X'); assert.equal(slotOf(a.st, LABEL).sealed, SEED_SEALED);
  a = await endingArm(withPrefix(OK_POOL('complete'), 'X'), { block: blockFor({ bucket: 'X' }) });
  assert.equal(a.st.pool.bucket, 'X');
  for (const end of ['choice', 'budget', 'abandon']) {
    a = await endingArm(FALL(end, undefined, { bucketPrefix: 'B' }));
    assert.equal(a.take.calls[0].answer.pool.bucketPrefix, 'B', 'premise: the prefix stated');
    assert.equal(a.st.pool.bucket, 'B', end);
  }
  a = await endingArm(FALL('rotate', undefined, { bucketPrefix: 'B' }));
  assert.equal(a.st.pool.bucket, null, 'the rotation wins');
  const long = 'h'.repeat(1025), edge = 'h'.repeat(1024);
  assert.equal(long.length, 1025); assert.equal(edge.length, 1024);
  a = await endingArm(withPrefix(OK_POOL('complete'), long));
  assert.equal(a.st.pool.bucket, null); assert.equal(a.st.pool.rotationOwed, null);
  a = await endingArm(withPrefix(OK_POOL('complete'), edge));
  assert.equal(a.st.pool.bucket, edge); assert.equal(a.st.pool.rotationOwed, null);
});
test('S10 the next run in the next period passes the learned bucket in its pool input and its probe', async () => {
  const P = newPair();
  await seed(P, { block: blockFor() });
  const next = snap.periodOf(NOW + WEEK_MS);
  const probes = [];
  const probeAs = (label) => async (m, o) => { probes.push(o); return { admit: true, period: label, remaining: { objects: 1e6, bytes: 2 ** 50 } }; };
  await runWith(P, { poolProbe: probeAs(LABEL), takeSnapshot: stubTake(FALL('budget', undefined, { bucketPrefix: 'B' })) });
  const mid = await readBack(P);
  assert.equal(mid.pool.bucket, 'B');
  assert.equal(reasonOf(mid, next), null, 'premise: no reason for the next label');
  const take = stubTake();
  await runWith(P, { now: () => NOW + WEEK_MS, poolProbe: probeAs(next), takeSnapshot: take });
  const pc = take.calls.find((x) => x.pool);
  assert.ok(pc && pc.input.ctx.period === next, 'premise: a pool take in the next period');
  assert.ok(pc.input.poolNamingKey.equals(mid.pool.namingKey), 'premise: the block was kept');
  assert.deepEqual(pc.input.pool.bucket, { prefix: 'B' });
  assert.deepEqual(probes[1].bucket, { prefix: 'B' });
});

/* S11: each reading prepared on disk. */
const NAME = 'a1'.repeat(32);
const { namingKeyId } = require('./backupkeys');
async function prepared(kind, over, periods) {
  const P = newPair();
  const other = blockFor();
  const block = blockFor(over);
  const nk = namingKeyId(block.namingKey);
  if (kind === 'STRAY' || kind === 'MISMATCH') await pt.startTable(P.org, P.member, other);
  if (kind === 'ADOPT' || kind === 'MATCH') {
    const t = await pt.startTable(P.org, P.member, block);
    await t.addSeal(NAME, { md5: 'ab'.repeat(16), size: 100, period: LABEL });
  }
  if (kind === 'MOVED') block.tableKeyId = namingKeyId(other.namingKey);
  if (kind === 'MATCH' || kind === 'MISSING' || kind === 'MISMATCH') block.tableKeyId = nk;
  if (kind === 'owed') block.rotationOwed = true;
  const seeded = await seed(P, { block, periods });
  if (kind !== 'owed') assert.equal(pt.reading(seeded.pool, await pt.readHeader(P.org, P.member)), kind, `premise: the prepared reading is ${kind}`);
  const f = pt.fileFor(P.org, P.member);
  return { P, seeded, nk, f, bytes: () => (fs.existsSync(f) ? fs.readFileSync(f) : null) };
}
function countTableReads(f) {
  const real = fs.promises.readFile;
  const log = { n: 0 };
  fs.promises.readFile = function (p, ...rest) { if (p === f) log.n += 1; return real.call(this, p, ...rest); };
  log.restore = () => { fs.promises.readFile = real; };
  return log;
}
test('S11 FRESH, STRAY and MOVED start a table before tableKeyId is written; ADOPT sets tableKeyId and loads; MATCH loads the prepared table', async () => {
  for (const kind of ['FRESH', 'STRAY', 'MOVED']) {
    const x = await prepared(kind);
    let keyAtStart;
    const t = tableSeam({ startTable: (real, org, member, b) => { keyAtStart = bs.readState(org, member).state.pool.tableKeyId; return real(org, member, b); } });
    const take = stubTake();
    await runWith(x.P, { macRequest: relayStub().macRequest, takeSnapshot: take, poolTable: t.seam });
    assert.equal(t.counts.startTable, 1, kind);
    assert.equal(keyAtStart, x.seeded.pool.tableKeyId, `${kind}: the OLD tableKeyId when the file was made`);
    const st = await readBack(x.P);
    assert.equal(st.pool.tableKeyId, x.nk, kind);
    assert.equal(st.pool.rotationOwed, null, kind);
    assert.ok(take.calls[0].pool, `${kind}: the pool take ran`);
  }
  let x = await prepared('ADOPT');
  let t = tableSeam();
  await runWith(x.P, { macRequest: relayStub().macRequest, takeSnapshot: stubTake(), poolTable: t.seam });
  assert.equal(t.counts.loadTable, 1);
  assert.equal(t.counts.startTable, 0);
  assert.equal((await readBack(x.P)).pool.tableKeyId, x.nk);
  x = await prepared('MATCH');
  const b0 = x.bytes();
  assert.ok(b0 && b0.length > 0, 'premise: the prepared file is non-empty');
  let peeked = null, same = null;
  t = tableSeam();
  await runWith(x.P, { macRequest: relayStub().macRequest, poolTable: t.seam, takeSnapshot: stubTake((input) => { peeked = input.pool.table.peek(NAME); same = x.bytes().equals(b0); return FALL('weekly'); }) });
  assert.equal(t.counts.loadTable, 1); assert.equal(t.counts.startTable, 0);
  assert.ok(peeked, 'the take\'s table holds the prepared name');
  assert.equal(same, true, 'the file unchanged before the take');
  assert.equal((await readBack(x.P)).pool.rotationOwed, null);
});
test('S11 MISSING, MISMATCH and rotationOwed rotate in one write, then a second run in the period sends nothing; after a rotation the take has the new key and no lastSealed', async () => {
  for (const kind of ['MISSING', 'MISMATCH', 'owed']) {
    const x = await prepared(kind, undefined, sealedSeed());
    const b0 = x.bytes();
    const relay = relayStub();
    const take = stubTake();
    const log = wrapWrites();
    try { await runWith(x.P, { macRequest: relay.macRequest, takeSnapshot: take }); } finally { log.restore(); }
    const st = await readBack(x.P);
    assert.ok(!st.pool.namingKey.equals(x.seeded.pool.namingKey), `premise (${kind}): it rotated`);
    assert.equal(relay.count(up.EXTEND_ROUTE), 1, `premise (${kind}): the probe admitted`);
    const rot = log.filter((e) => e.pool && !e.pool.namingKey.equals(x.seeded.pool.namingKey));
    assert.ok(rot.length >= 1 && rot[0].pool.runStarted === null, `${kind}: the rotation write clears the run mark`);
    assert.equal(st.pool.runStarted, null, kind);
    assert.equal(reasonOf(st, LABEL), 'failure', kind);
    assert.ok(st.pool.rotations.includes(LABEL), kind);
    assert.equal(st.pool.rotationOwed, null, kind);
    assert.deepEqual(x.bytes(), b0, `${kind}: no table file made or changed`);
    assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
    assert.equal(take.calls[0].input.lastSealed, undefined, `${kind}: no lastSealed after a rotation`);
    assert.ok(take.calls[0].input.poolNamingKey.equals(st.pool.namingKey), `${kind}: the take has the NEW key`);
    assert.notEqual(slotOf(st, LABEL).sealed, SEED_SEALED, `${kind}: the old sealed is gone`);
    // the second run in the same period
    const mid = await bs.readStateAsync(x.P.org, x.P.member);
    const slot = slotOf(mid.state, LABEL);
    if (slot.askedAt) { slot.askedAt -= PACE_MS; await bs.writeStateAsync(x.P.org, x.P.member, mid.state); }
    const relay2 = relayStub();
    const take2 = stubTake();
    await runWith(x.P, { macRequest: relay2.macRequest, takeSnapshot: take2 });
    assert.equal(relay2.calls.length, 0, `${kind}: no probe in the same period`);
    assert.equal(take2.calls.length, 1); assert.equal(take2.calls[0].pool, false);
    assert.ok((await readBack(x.P)).pool.namingKey.equals(st.pool.namingKey), `${kind}: the key the rotation wrote`);
  }
});
const coded = (code) => Object.assign(new Error(`a ${code} load`), { code });
async function loadFails(code, extra) {
  const x = await prepared('MATCH');
  const seen = [];
  const t = tableSeam({ loadTable: async (real, org, member, b, o) => {
    if (code === 'mismatch') {
      const lines = fs.readFileSync(x.f, 'utf8').split('\n');
      const h = JSON.parse(lines[0]); h.namingKeyId = 'ee'.repeat(16); lines[0] = JSON.stringify(h);
      fs.writeFileSync(x.f, lines.join('\n'));
      try { return await real(org, member, b, o); } catch (e) { seen.push(e.code); throw e; }
    }
    seen.push(code); throw coded(code);
  } });
  const take = stubTake();
  await runWith(x.P, Object.assign({ macRequest: relayStub().macRequest, takeSnapshot: take, poolTable: t.seam }, extra));
  assert.deepEqual(seen, [code], `premise: the wrapper's log holds ${code}`);
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
  const st = await readBack(x.P);
  assert.equal(st.pool.runStarted, null); assert.equal(reasonOf(st, LABEL), 'failure');
  return { x, st };
}
test('S11 a corrupt, mismatch or toolarge load sets rotationOwed; an io load does not', async () => {
  for (const code of ['corrupt', 'mismatch', 'toolarge']) assert.equal((await loadFails(code)).st.pool.rotationOwed, true, code);
  assert.equal((await loadFails('io')).st.pool.rotationOwed, null, 'io owes nothing');
});
test('S11 after a toolarge load the next run, in the next period, rotates at 2d and makes no table', async () => {
  const { x } = await loadFails('toolarge');
  const b0 = x.bytes();
  const next = snap.periodOf(NOW + WEEK_MS);
  await runWith(x.P, { now: () => NOW + WEEK_MS, poolProbe: async () => ({ admit: true, period: next, remaining: { objects: 1e6, bytes: 2 ** 50 } }), takeSnapshot: stubTake() });
  const st = await readBack(x.P);
  assert.ok(!st.pool.namingKey.equals(x.seeded.pool.namingKey), 'rotated');
  assert.equal(st.pool.rotationOwed, null);
  assert.deepEqual(x.bytes(), b0, 'the table file unchanged');
});
test('S11 the cap: N - 1 refuses before the read and owes a rotation; N loads; production passes POOL_TABLE_LOAD_MAX on MATCH and ADOPT; a bad cap is io', async () => {
  let x = await prepared('MATCH');
  const N = fs.lstatSync(x.f).size;
  let reads = countTableReads(x.f);
  let take = stubTake();
  try { await runWith(x.P, { macRequest: relayStub().macRequest, takeSnapshot: take, poolTableLoadMax: N - 1 }); } finally { reads.restore(); }
  assert.equal(reads.n, 0, 'the cap, not a read, refused it');
  let st = await readBack(x.P);
  assert.equal(st.pool.rotationOwed, true); assert.equal(st.pool.runStarted, null); assert.equal(reasonOf(st, LABEL), 'failure');
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
  x = await prepared('MATCH');
  take = stubTake();
  await runWith(x.P, { macRequest: relayStub().macRequest, takeSnapshot: take, poolTableLoadMax: fs.lstatSync(x.f).size });
  assert.equal(take.calls[0].pool, true, 'the boundary loads');
  assert.equal((await readBack(x.P)).pool.rotationOwed, null);
  for (const kind of ['MATCH', 'ADOPT']) {
    x = await prepared(kind);
    const caps = [];
    const t = tableSeam({ loadTable: (real, org, member, b, o) => { caps.push(o.maxBytes); return real(org, member, b, o); } });
    await runWith(x.P, { macRequest: relayStub().macRequest, takeSnapshot: stubTake(), poolTable: t.seam });
    assert.deepEqual(caps, [ps.POOL_TABLE_LOAD_MAX], `${kind}: the production figure`);
  }
  for (const bad of ['268435456', 268435456.5, 0, Infinity]) {
    x = await prepared('MATCH');
    const t = tableSeam();
    reads = countTableReads(x.f);
    take = stubTake();
    try { await runWith(x.P, { macRequest: relayStub().macRequest, takeSnapshot: take, poolTable: t.seam, poolTableLoadMax: bad }); } finally { reads.restore(); }
    assert.equal(t.counts.loadTable, 0, `${String(bad)}: loadTable not called`);
    assert.equal(reads.n, 0);
    st = await readBack(x.P);
    assert.equal(reasonOf(st, LABEL), 'failure'); assert.equal(st.pool.runStarted, null); assert.equal(st.pool.rotationOwed, null, String(bad));
    assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
  }
});
test('S11 the 28-day breaker at 2d: a rotation 7 periods after another turns the pool off; 8 does not; over rotationOwed and over MISSING', async () => {
  const { periodEndMs } = require('./backuppoolwalk');
  for (const kind of ['owed', 'MISSING']) {
    for (const [k, off] of [[7, true], [8, false]]) {
      const earlier = snap.periodOf(NOW - k * WEEK_MS);
      assert.equal(periodEndMs(LABEL) - periodEndMs(earlier), k * WEEK_MS, 'premise: the difference');
      const x = await prepared(kind, { rotations: [earlier] });
      await runWith(x.P, { macRequest: relayStub().macRequest, takeSnapshot: stubTake() });
      const st = await readBack(x.P);
      assert.ok(!st.pool.namingKey.equals(x.seeded.pool.namingKey), 'premise: it rotated');
      assert.equal(st.pool.poolOffUntil, off ? NOW + 28 * DAY : null, `${kind} ${k}`);
    }
  }
});
