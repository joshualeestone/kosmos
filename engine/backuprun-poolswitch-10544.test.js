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
/* A writeStateAsync wrapper: answers through the real one, rejecting the call `rejectIf` picks (once), answering
   { poolLeftOut: true } (after the real write) for each call `leftOut(n, state)` picks, and logging each call's pool block. */
function wrapWrites(rejectIf, leftOut) {
  const real = bs.writeStateAsync;
  const log = [];
  let rejected = false;
  bs.writeStateAsync = async (org, member, state) => {
    const entry = { pool: state.pool ? Object.assign({}, state.pool) : null, state };
    log.push(entry);
    if (!rejected && rejectIf && rejectIf(state, log.length)) { rejected = true; entry.rejected = true; throw Object.assign(new Error('a test refusal'), { code: 'EIO' }); }
    const w = await real(org, member, state);
    if (leftOut && leftOut(log.length, state)) { entry.leftOut = true; return { poolLeftOut: true }; }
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
  // backuprun's own admit guard, past a probe (the seam) that admits with no period: weekly, no skew.
  const P = newPair();
  await seed(P, { block: blockFor() });
  const flags = [];
  const take = stubTake();
  await runWith(P, { poolProbe: async () => ({ admit: true, period: null, remaining: { objects: 1, bytes: 1 } }), takeSnapshot: take, poolRunFlags: (f) => flags.push(f) });
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
  assert.deepEqual(flags, [{ periodSkew: false }], 'a null period past the probe is not skew');
  // The probe's own rule, alone: a null period answers weekly, never admit.
  for (const period of ['none', 7]) {
    const r = await ps.probe(relayStub({ period }).macRequest, { owner: 'o/m', epoch: '1', bucket: null });
    assert.equal(r.admit, undefined, `probe(${period}) does not admit`);
    assert.equal(r.weekly, true);
  }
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
test('S5 an expired poolOffUntil no longer stops the pool run: one a millisecond past, and one exactly now, each probe and take the pool', async () => {
  for (const until of [NOW - 1, NOW]) {
    const P = newPair();
    await seed(P, { block: blockFor({ poolOffUntil: until }) });
    const relay = relayStub();
    const take = stubTake();
    const r = await runWith(P, { macRequest: relay.macRequest, takeSnapshot: take });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(relay.count(up.EXTEND_ROUTE), 1, `poolOffUntil ${until - NOW} ms from now: one /extend probe`);
    assert.equal(take.calls.filter((c) => c.pool).length, 1, `poolOffUntil ${until - NOW} ms from now: a pool take`);
  }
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
test('S13 a pool write left out (d1-7): on the run-mark write or on the fall-through ending write, the fallback and the granted week get no poolNamingKey', async () => {
  const isRunMark = (st) => !!(st.pool && st.pool.runStarted && st.pool.runStarted.kind === 'run');
  const arms = {
    // the run-mark write (writeKeep)
    'run mark': () => { let picked = 0; return (n, st) => { if (!picked && isRunMark(st)) picked = n; return n === picked; }; },
    // the first write after the run mark that clears it: the fall-through's ending write (writeClear)
    'ending': () => { let seenMark = false, picked = 0; return (n, st) => { if (isRunMark(st)) seenMark = true; else if (seenMark && !picked && st.pool && st.pool.runStarted === null) picked = n; return n === picked; }; },
  };
  for (const [name, mk] of Object.entries(arms)) {
    const P = newPair();
    await seed(P, { block: blockFor() });
    const next = snap.periodOf(NOW + WEEK_MS);
    const take = stubTake(FALL('weekly'), (input) => (input.ctx.period === LABEL ? { ok: false, newPeriod: true, grantedPeriod: next, because: 'next week', added: new Map(), bucket: null } : WEEKLY_OK()));
    const log = wrapWrites(null, mk());
    try { await runWith(P, { macRequest: relayStub().macRequest, takeSnapshot: take }); } finally { log.restore(); }
    const left = log.filter((e) => e.leftOut);
    assert.equal(left.length, 1, `premise (${name}): one write answered left out`);
    if (name === 'run mark') assert.equal(left[0].pool.runStarted && left[0].pool.runStarted.kind, 'run', 'premise: the run-mark write was the one left out');
    else {
      assert.equal(left[0].pool.runStarted, null, 'premise: the left-out write cleared the run mark');
      assert.equal(markOf(left[0].pool, LABEL).weekly, 'failure', 'premise: it is the ending write');
      assert.ok(take.calls[0].pool && Buffer.isBuffer(take.calls[0].input.poolNamingKey), 'premise: the pool take ran, with the key');
    }
    const later = take.calls.filter((c) => !c.pool);
    assert.equal(later.length, 2, `premise (${name}): the fallback and the granted week`);
    assert.equal(later[1].input.ctx.period, next, 'premise: the second is the granted week');
    for (const c of later) assert.equal(c.input.poolNamingKey, undefined, `${name}: ${c.input.ctx.period} gets no poolNamingKey`);
  }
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
test('S6 the header read gets 2d\'s deadline (4.4): 5 minutes from the run mark\'s time, and the run\'s clock', async () => {
  const P = newPair();
  await seed(P, { block: blockFor() });
  let opts = null;
  const clock = () => NOW;
  const t = tableSeam({ readHeader: (real, org, member, o) => { opts = o; return real(org, member, o); } });
  await runWith(P, { now: clock, macRequest: relayStub().macRequest, takeSnapshot: stubTake(), poolTable: t.seam });
  assert.equal(t.counts.readHeader, 1, 'premise: the header was read once');
  assert.equal(opts && opts.deadlineMs, NOW + 5 * 60 * 1000);
  assert.equal(opts && opts.now, clock, 'the run\'s own clock');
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
test('S8 the pool run is first pass only (4.1, D3): a fall-through, then a weekly take granted the next week, and that week\'s pass sends no probe', async () => {
  const P = newPair();
  await seed(P, { block: blockFor() });
  const next = snap.periodOf(NOW + WEEK_MS);
  const relay = relayStub();
  const take = stubTake(FALL('weekly'), (input) => (input.ctx.period === LABEL ? { ok: false, newPeriod: true, grantedPeriod: next, because: 'next week', added: new Map(), bucket: null } : WEEKLY_OK()));
  const r = await runWith(P, { macRequest: relay.macRequest, takeSnapshot: take });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(take.calls.length, 3, 'the pool take, the fallback, the granted week');
  assert.equal(take.calls.filter((c) => c.pool).length, 1, 'exactly one take with pool');
  assert.equal(take.calls[0].pool, true, 'premise: the first take is the pool take');
  assert.equal(take.calls[2].input.ctx.period, next, 'premise: the third take is the granted week');
  assert.equal(relay.count(up.EXTEND_ROUTE), 1, 'one /extend probe, in the first pass only');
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
  a = await endingArm(ROT(), { block: blockFor({ bucket: 'X' }) });
  assert.equal(a.seeded.pool.bucket, 'X', 'premise: the seeded bucket read back');
  assert.ok(!a.st.pool.namingKey.equals(a.seeded.pool.namingKey), 'premise: it rotated');
  assert.equal(a.st.pool.bucket, null, 'a rotation drops a learned bucket');
});
test('S9 row moved bucket: rotates, sealed deleted', async () => {
  let a = await rotatingArm(MOVED('bucket'), false);
  assert.ok(!a.st.pool.namingKey.equals(a.seeded.pool.namingKey));
  assert.equal(a.take.calls[1].input.lastSealed, undefined);
  a = await rotatingArm(MOVED('bucket'), true);
  assert.equal(slotOf(a.st, LABEL).sealed, undefined);
  a = await endingArm(MOVED('bucket'), { block: blockFor({ bucket: 'X' }) });
  assert.equal(a.seeded.pool.bucket, 'X', 'premise: the seeded bucket read back');
  assert.ok(!a.st.pool.namingKey.equals(a.seeded.pool.namingKey), 'premise: it rotated');
  assert.equal(a.st.pool.bucket, null, 'the moved bucket is dropped, not kept for the next period');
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
  const pre = built({ ok: false, tooLarge: true, because: 'too large', pool: { end: 'precheck', fallThrough: false, reason: null } });
  assert.equal(pre.pool.end, 'precheck', 'premise: a precheck answer');
  a = await endingArm(withPrefix(pre, 'P'));
  assert.equal(a.seeded.pool.bucket, null, 'premise: the seeded bucket is null');
  assert.equal(a.st.pool.bucket, 'P', 'precheck learns the bucket too');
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
    const x = await prepared(kind, { bucket: 'X' }, sealedSeed());
    assert.equal(x.seeded.pool.bucket, 'X', `premise (${kind}): the seeded bucket read back`);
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
    assert.equal(st.pool.bucket, null, `${kind}: the rotation drops the bucket`);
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
test('S11 ADOPT with an io load: the failure write keeps the tableKeyId just written (fail() reads ref.state, not the block as read)', async () => {
  const x = await prepared('ADOPT');
  assert.notEqual(x.seeded.pool.tableKeyId, x.nk, 'premise: the block as read has no tableKeyId for this key');
  const seen = [];
  const t = tableSeam({ loadTable: async () => { seen.push('io'); throw coded('io'); } });
  const take = stubTake();
  await runWith(x.P, { macRequest: relayStub().macRequest, takeSnapshot: take, poolTable: t.seam });
  assert.deepEqual(seen, ['io'], 'premise: the load failed io');
  const st = await readBack(x.P);
  assert.equal(st.pool.tableKeyId, x.nk, 'the tableKeyId written before the load is kept');
  assert.equal(st.pool.runStarted, null);
  assert.equal(reasonOf(st, LABEL), 'failure');
  assert.equal(st.pool.rotationOwed, null, 'io owes nothing');
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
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

test('S12 throws never cost the backup: each catch of the pool run, one arm each', async () => {
  const arms = [
    { name: 'consumeLeftover', block: () => blockFor({ runStarted: { period: snap.periodOf(NOW - WEEK_MS), started: NOW - WEEK_MS, kind: 'run' } }), over: (n) => ({ poolConsumeLeftover: () => { n.c += 1; throw new TypeError('x'); } }), marked: false },
    { name: 'probe', over: (n) => ({ poolProbe: async () => { n.c += 1; throw new TypeError('x'); } }), marked: false },
    { name: 'readHeader', over: (n) => ({ poolTable: tableSeam({ readHeader: async () => { n.c += 1; throw new TypeError('x'); } }).seam }), marked: true },
    { name: 'startTable', over: (n) => ({ poolTable: tableSeam({ startTable: async () => { n.c += 1; throw new TypeError('x'); } }).seam }), marked: true },
    { name: 'loadTable', kind: 'MATCH', over: (n) => ({ poolTable: tableSeam({ loadTable: async () => { n.c += 1; throw new TypeError('x'); } }).seam }), marked: true },
    { name: 'gateFor', over: (n) => ({ poolGateFor: () => { n.c += 1; throw new TypeError('x'); } }), marked: true },
  ];
  for (const a of arms) {
    const x = a.kind ? await prepared(a.kind) : null;
    const P = x ? x.P : newPair();
    const seeded = x ? x.seeded : await seed(P, { block: a.block ? a.block() : blockFor() });
    const n = { c: 0 };
    const relay = relayStub();
    const take = stubTake();
    const log = wrapWrites();
    let r;
    try { r = await runWith(P, Object.assign({ macRequest: relay.macRequest, takeSnapshot: take }, a.over(n))); } finally { log.restore(); }
    assert.equal(n.c, 1, `premise (${a.name}): the throw happened`);
    assert.equal(r.ok, true, `${a.name}: the backup ran (${r.because})`);
    assert.equal(take.calls.length, 1, a.name); assert.equal(take.calls[0].pool, false, a.name);
    const st = await readBack(P);
    if (a.marked) {
      assert.equal(st.pool.runStarted, null, a.name);
      assert.equal(reasonOf(st, LABEL), 'failure', a.name);
      assert.equal(st.pool.rotationOwed, null, `${a.name}: uncoded, no rotation owed`);
      const clearing = log.filter((e) => e.pool && e.pool.runStarted === null && (markOf(e.pool, LABEL) || {}).weekly === 'failure');
      assert.ok(clearing.length >= 1, `${a.name}: cleared with the failure in one write`);
    } else if (a.name === 'consumeLeftover') {
      assert.equal(relay.calls.length, 0, 'no probe after a throwing consumeLeftover');
      assert.deepEqual(st.pool.runStarted, seeded.pool.runStarted, 'the leftover stays on disk');
      assert.equal(reasonOf(st, seeded.pool.runStarted.period), null);
    } else {
      assert.equal(st.pool.runStarted, null); assert.equal(markOf(st.pool, LABEL), null, 'nothing pool-side written');
    }
  }
  // macRequest throwing on /extend: askSigned's own catch makes it a transient, weekly with no mark.
  const P = newPair();
  await seed(P, { block: blockFor() });
  const take = stubTake();
  await runWith(P, { macRequest: (m, route) => { if (route === up.EXTEND_ROUTE) throw new TypeError('sync'); return relayStub().macRequest(m, route, {}); }, takeSnapshot: take });
  assert.equal(take.calls.length, 1); assert.equal(markOf((await readBack(P)).pool, LABEL), null);
});

test('S17 a load past its deadline: loadTable\'s own re-check ends it deadline, weekly, the table unchanged', async () => {
  const t0 = Date.now();
  const label = snap.periodOf(t0);
  const x = await prepared('MATCH');
  const b0 = x.bytes();
  assert.ok(b0 && b0.length, 'premise: the prepared MATCH file, non-empty');
  let clock = t0, reads = 0, pastAtResolve = null;
  const real = fs.promises.readFile;
  fs.promises.readFile = function (p, ...rest) {
    if (p !== x.f) return real.call(this, p, ...rest);
    reads += 1;
    const held = real.call(this, p, ...rest);
    clock = t0 + 5 * 60 * 1000 + 1000;
    return held.then((v) => { pastAtResolve = clock > t0 + 5 * 60 * 1000; return v; });
  };
  const take = stubTake();
  let r;
  try { r = await runWith(x.P, { now: () => clock, macRequest: relayStub({ period: label }).macRequest, takeSnapshot: take }); } finally { fs.promises.readFile = real; }
  assert.equal(reads, 1, 'premise: the stubbed read was called for the table');
  assert.equal(pastAtResolve, true, 'premise: past the deadline when it resolved');
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false);
  assert.equal(r.ok, true);
  const st = await bs.readStateAsync(x.P.org, x.P.member);
  assert.equal(reasonOf(st.state, label), 'failure');
  assert.equal(st.state.pool.rotationOwed, null);
  assert.deepEqual(x.bytes(), b0, 'the table discards nothing');
});

/* S19: one minute before a Monday 00:00 UTC. */
const MONDAY = Date.parse('2026-10-12T00:00:00Z');
const BEFORE = MONDAY - 60 * 1000;
const OLD = snap.periodOf(BEFORE), NEW = snap.periodOf(MONDAY);
async function boundaryArm(raw, { move, seedSlot } = {}) {
  const P = newPair();
  await seed(P, { block: blockFor(), periods: seedSlot ? [periodFor(OLD, { manifestAsks: 0 })] : [] });
  let clock = BEFORE;
  let atFall = null, disk = null;
  const answer = built(raw);
  const take = stubTake(() => { if (move) clock = MONDAY + 60 * 60 * 1000 + 60 * 1000; return answer; }, (input) => {
    atFall = snap.periodOf(clock);
    disk = bs.readState(P.org, P.member).state;
    return Object.assign(WEEKLY_OK(), { manifestAsks: 1, askedAt: clock });
  });
  await runWith(P, { now: () => clock, poolProbe: async () => ({ admit: true, period: OLD, remaining: { objects: 1e6, bytes: 2 ** 50 } }), takeSnapshot: take });
  assert.equal(take.calls.length, 2, 'premise: the pool take, then the fallback');
  return { P, answer, take, atFall, disk, st: await readBack(P) };
}
test('S19 a newPeriod with no grantedPeriod: the fallback runs in this clock\'s new week, with its naming key on disk first', async () => {
  const a = await boundaryArm({ ok: false, newPeriod: true, because: 'the period ended', pool: { end: 'newPeriod', fallThrough: true, reason: 'failure' } }, { move: true });
  assert.equal(a.answer.newPeriod, undefined, 'premise: no top-level newPeriod'); assert.equal(a.answer.pool.newPeriod, true);
  assert.notEqual(a.atFall, OLD, 'premise: the clock is in another week at the fall-through');
  const fb = a.take.calls[1].input;
  assert.equal(fb.ctx.period, NEW);
  assert.equal(reasonOf(a.st, OLD), 'failure', 'the ending under the OLD label');
  assert.equal(slotOf(a.st, NEW).manifestAsks, 1, 'the fallback\'s request in the new week\'s slot');
  assert.ok(slotOf(a.disk, NEW), 'the new week\'s slot on disk before the fallback');
  assert.ok(slotOf(a.disk, NEW).namingKey.equals(fb.namingKey), 'with the naming key the fallback was handed');
});
test('S19 granted: the fallback runs in the pool answer\'s grantedPeriod, with no clock move', async () => {
  const a = await boundaryArm({ ok: false, newPeriod: true, grantedPeriod: NEW, because: 'next week', pool: { end: 'newPeriod', fallThrough: true, reason: 'failure' } });
  assert.equal(a.answer.grantedPeriod, undefined, 'premise: no top-level grantedPeriod'); assert.equal(a.answer.pool.grantedPeriod, NEW);
  assert.equal(a.atFall, OLD, 'premise: the clock still in the old week');
  assert.equal(a.take.calls[1].input.ctx.period, NEW);
});
test('S19 charged: the pool run\'s requests move to the charged week before the ending\'s write', async () => {
  const a = await boundaryArm({ ok: false, chargedPeriod: NEW, manifestAsks: 2, askedAt: BEFORE, because: 'stored next week', pool: { end: 'newPeriod', fallThrough: true, reason: 'failure', newPeriod: true, grantSpent: true } }, { seedSlot: true });
  assert.equal(a.answer.chargedPeriod, NEW, 'premise: top-level chargedPeriod'); assert.equal(a.answer.manifestAsks, 2);
  assert.equal(a.atFall, OLD, 'premise: the fall-through in the label');
  assert.equal(a.take.calls[1].input.ctx.period, OLD);
  assert.equal(slotOf(a.disk, NEW).manifestAsks, 2, 'the charged week holds the 2');
  assert.equal(slotOf(a.disk, OLD).manifestAsks || 0, 0, 'the label\'s slot holds none');
});
test('S19 the new week\'s pre-take write fails (4.9): the first write\'s answer, no fallback take, and no write after it', async () => {
  const P = newPair();
  await seed(P, { block: blockFor() });
  let clock = BEFORE;
  const answer = built({ ok: false, newPeriod: true, because: 'the period ended', pool: { end: 'newPeriod', fallThrough: true, reason: 'failure' } });
  const take = stubTake(() => { clock = MONDAY + 60 * 60 * 1000 + 60 * 1000; return answer; });
  const log = wrapWrites((s) => Array.isArray(s.periods) && s.periods.some((x) => x.label === NEW));
  let r;
  try {
    r = await runWith(P, { now: () => clock, poolProbe: async () => ({ admit: true, period: OLD, remaining: { objects: 1e6, bytes: 2 ** 50 } }), takeSnapshot: take });
  } finally { log.restore(); }
  const at = log.findIndex((e) => e.rejected);
  assert.ok(at >= 0, 'premise: a write naming the new week was rejected');
  assert.equal(log[at].pool.runStarted, null, 'premise: the rejected write is after the ending\'s');
  assert.equal(markOf(log[at].pool, OLD).weekly, 'failure', 'premise: the ending under the OLD label was written first');
  assert.equal(r.ok, false);
  assert.match(r.because, /could not keep the backup state/);
  assert.equal(take.calls.length, 1, 'no fallback take');
  assert.equal(log.length, at + 1, 'no write after the rejected one');
});
test('S19 CONTROL: a weekly ending with no clock move falls back in the pool run\'s label', async () => {
  const a = await boundaryArm({ ok: false, because: 'x', pool: { end: 'weekly', fallThrough: true, reason: 'failure' } });
  assert.equal(a.take.calls[1].input.ctx.period, OLD);
});

/* S7, S15, S16: the REAL takeSnapshot behind a wrapper (as C33's poolTaker), adding only the deps backuprun does not give.
   The weekly fallback cannot be ok on the fake (its grant route reads body.pool), so a take without pool is a stub ok. */
const SECRETS = ['a-known-secret-for-poolswitch-10544-Qz7'];
function realTaker(over) {
  const calls = [];
  const fn = async (input, d) => {
    const rec = { pool: Object.hasOwn(input, 'pool'), input: Object.assign({}, input), onDisk: bs.readState(input.ctx.org, input.ctx.member).state };
    calls.push(rec);
    if (!rec.pool) { rec.answer = (over && over.weekly) ? over.weekly(input) : WEEKLY_OK(); return rec.answer; }
    const dd = Object.assign({}, d, { statClock: () => Date.now() + 10_000, sleep: async () => {} }, over && over.deps);
    rec.answer = await snap.takeSnapshot(input, dd);
    return rec.answer;
  };
  fn.calls = calls;
  return fn;
}
function realTree(files) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbps-')));
  const root = path.join(base, 'kosmos');
  for (const [rel, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), b); }
  return { root, roots: [{ name: 'kosmos', path: root }], done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const textOf = (n, tag = '') => Buffer.from(Array.from({ length: n }, (_, i) => `line ${i}${tag} of a text file, ${i % 97} words\n`).join(''));
/* A deps.poolTable whose tables have compact wrapped (log the sealed record on disk, the options and, when `clock` is
   given, its last reading; then the real one unless `instead` is given). */
function compactSeam(instead, clock) {
  const log = [];
  const wrap = (t, P) => {
    const realCompact = t.compact.bind(t);
    t.compact = (o) => { log.push({ sealed: slotOf(bs.readState(P.org, P.member).state, snap.periodOf(Date.now())), o, clockAt: clock ? clock.last : undefined }); return instead ? instead(o) : realCompact(o); };
    return t;
  };
  const mk = (P) => ({
    startTable: async (...a) => wrap(await pt.startTable(...a), P),
    loadTable: async (...a) => wrap(await pt.loadTable(...a), P),
  });
  return { log, mk };
}
async function pushBackAsked(P) {
  const r = await bs.readStateAsync(P.org, P.member);
  for (const x of r.state.periods) if (x.askedAt) x.askedAt -= PACE_MS;
  await bs.writeStateAsync(P.org, P.member, r.state);
  const back = await readBack(P);
  for (const x of back.periods) if (x.askedAt) assert.ok(Date.now() - x.askedAt >= PACE_MS, 'premise: askedAt moved back');
}
const tableLines = (P) => fs.readFileSync(pt.fileFor(P.org, P.member), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
async function completePair(b, tree, o) {
  const P = newPair();
  await seed(P, { block: blockFor() });
  const c = fake.coordinator(b, Object.assign({ owner: `${P.org}/${P.member}`, epoch: 1 }, o && o.relay));
  const cs = compactSeam(o && o.compactInstead);
  const take = realTaker(o && o.taker);
  const flags = [];
  const d = () => Object.assign({ now: Date.now, macRequest: c.macRequest, takeSnapshot: take, poolTable: cs.mk(P), poolRunFlags: (f) => flags.push(f) }, o && o.deps);
  const r = await run.runBackup({ roots: tree.roots }, Object.assign({ deviceKey: () => DEV, ensureMemberKey: ensure(P), pool: true, poolRun: true }, d()));
  return { P, c, cs, take, r, d, flags };
}
test('S7 complete, then unchanged, end to end over the fake relay', async () => {
  require('./secretmask').setKnownSecrets(SECRETS);
  const b = await fake.bucket();
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const w = realTree({ 'a/A.txt': textOf(40, 'A'), 'a/B.txt': textOf(30, 'B') });
      try {
        const p0 = snap.periodOf(Date.now());
        const x = await completePair(b, w);
        assert.equal(x.r.ok, true, JSON.stringify(x.r));
        assert.ok(x.c.routes().includes(up.MANIFEST_POOL_ROUTE), 'premise: run 1 reached complete');
        assert.equal(x.take.calls.length, 1);
        assert.equal(x.take.calls[0].answer.pool.end, 'complete', x.take.calls[0].answer.pool.because);
        assert.equal('pool' in x.r, false, 'the caller sees no pool');
        let st = await readBack(x.P);
        assert.equal(slotOf(st, p0).sealed, x.take.calls[0].answer.sealedHash);
        let lines = tableLines(x.P);
        assert.ok(lines.some((l) => l.t === 'm') && lines.some((l) => l.t === 's'), 'the table holds m and s lines');
        assert.equal(x.cs.log.length, 1);
        assert.notEqual(x.cs.log[0].sealed && x.cs.log[0].sealed.sealed, x.take.calls[0].answer.sealedHash, 'compaction ran before the state write');
        assert.equal(x.cs.log[0].o.evict.indexCap, snap.indexCapFor(undefined), 'no plan: the company cap');
        assert.equal(x.cs.log[0].o.now, Date.now, 'the run\'s clock');
        // between the runs: askedAt back, and A touched with its content unchanged
        await pushBackAsked(x.P);
        const A = path.join(w.root, 'a/A.txt');
        const h0 = crypto.createHash('sha256').update(fs.readFileSync(A)).digest('hex');
        const m1 = fs.lstatSync(A).mtimeMs;
        fs.utimesSync(A, new Date(), new Date(m1 - 60_000));
        const mtimeNs = fs.lstatSync(A, { bigint: true }).mtimeNs.toString();
        assert.equal(crypto.createHash('sha256').update(fs.readFileSync(A)).digest('hex'), h0, 'premise: A\'s content unchanged');
        const sA1 = lines.find((l) => l.t === 's' && l.path.endsWith('A.txt'));
        assert.notEqual(sA1.mtimeNs, mtimeNs, 'premise: run 1\'s line for A has another mtime');
        const seen0 = b.seen.length, calls0 = x.c.calls.length;
        const take2 = realTaker();
        x.cs.log.length = 0;
        const r2 = await run.runBackup({ roots: w.roots }, Object.assign({ deviceKey: () => DEV, ensureMemberKey: ensure(x.P), pool: true, poolRun: true }, x.d(), { takeSnapshot: take2 }));
        assert.equal(r2.ok, true, JSON.stringify(r2));
        assert.equal(r2.unchanged, true, 'run 2 unchanged');
        assert.equal(take2.calls.length, 1);
        assert.ok(x.c.calls.slice(calls0).some(([r]) => r === up.EXTEND_ROUTE), 'premise: run 2 probed');
        assert.equal(x.c.calls.slice(calls0).filter(([r]) => r === up.MANIFEST_ROUTE).length, 0, 'zero manifest grant requests');
        assert.equal(b.seen.slice(seen0).filter(([k]) => k === 'PUT').length, 0, 'run 2 uploads nothing');
        assert.equal(x.cs.log.length, 1, 'compaction at unchanged');
        lines = tableLines(x.P);
        assert.equal(lines.find((l) => l.t === 's' && l.path.endsWith('A.txt')).mtimeNs, mtimeNs, 'A\'s line has the touched mtime');
        st = await readBack(x.P);
        assert.equal(reasonOf(st, snap.periodOf(Date.now())), null, 'no reason: the period stays in pool mode');
        if (snap.periodOf(Date.now()) === p0) break;
      } finally { w.done(); }
    }
  } finally { await b.close(); }
});

test('S15 a go-false gate is choice: the real take and the real gate, with the probe\'s remaining too small', async () => {
  require('./secretmask').setKnownSecrets(SECRETS);
  const b = await fake.bucket();
  const w = realTree({ 'a/A.txt': textOf(40, 'A'), 'a/B.txt': textOf(30, 'B') });
  try {
    const gateCalls = { n: 0 };
    const x = await completePair(b, w, { relay: { extendRemaining: { objects: 1, bytes: 1 } },
      deps: { poolGateFor: (o) => { gateCalls.n += 1; return ps.gateFor(o); } } });
    const label = snap.periodOf(Date.now());
    assert.equal(gateCalls.n, 1, 'premise: the gate closure was made once');
    assert.equal(x.take.calls.length, 2, 'premise: the pool take, then the stub fallback');
    assert.equal(x.take.calls[0].answer.pool.end, 'choice', `premise: the real snapshot's choice ending (${x.take.calls[0].answer.pool.because})`);
    assert.equal(x.take.calls[1].pool, false);
    const st = await readBack(x.P);
    assert.equal(reasonOf(st, label), 'choice');
    assert.equal(markOf(st.pool, label).weeklyByChoice, true, 'the fallback\'s ok sets weeklyByChoice');
  } finally { w.done(); await b.close(); }
});
test('S15 failure arm: a period marked failure takes only a weekly ok, and weeklyByChoice is not set', async () => {
  const P = newPair();
  const mk = { period: LABEL, weekly: 'failure', weeklyByChoice: null, poolListsUsedUp: null, fillDone: null };
  await seed(P, { block: blockFor({ marks: [mk] }) });
  const relay = relayStub();
  const take = stubTake();
  await runWith(P, { macRequest: relay.macRequest, takeSnapshot: take });
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false, 'premise: the one take had no pool');
  assert.equal(take.calls[0].answer.ok, true, 'premise: the stub answered ok');
  assert.equal(markOf((await readBack(P)).pool, LABEL).weeklyByChoice, null);
});
test('S15 unchanged arm: a choice period, a weekly unchanged answer, weeklyByChoice set and accessFaultSince kept', async () => {
  const P = newPair();
  const mk = { period: LABEL, weekly: 'choice', weeklyByChoice: null, poolListsUsedUp: null, fillDone: null };
  await seed(P, { block: blockFor({ marks: [mk], accessFaultSince: NOW - 1000 }), periods: sealedSeed() });
  const relay = relayStub();
  const take = stubTake(undefined, { ok: true, unchanged: true, sealedHash: SEED_SEALED, files: 1, added: new Map(), bucket: null, manifestAsks: 0 });
  const r = await runWith(P, { macRequest: relay.macRequest, takeSnapshot: take });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false, 'premise: one take, no pool');
  assert.equal(relay.calls.length, 0, 'premise: no probe, no grant');
  const st = await readBack(P);
  assert.equal(markOf(st.pool, LABEL).weeklyByChoice, true);
  assert.equal(st.pool.accessFaultSince, NOW - 1000);
});
test('S15 gate closed: a choice period and a weekly ok leave weeklyByChoice unset (the unchanged arm above is the control)', async () => {
  const P = newPair();
  const mk = { period: LABEL, weekly: 'choice', weeklyByChoice: null, poolListsUsedUp: null, fillDone: null };
  await seed(P, { block: blockFor({ marks: [mk] }) });
  const take = stubTake();
  const r = await runWith(P, { poolRun: undefined, takeSnapshot: take });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(take.calls.length, 1); assert.equal(take.calls[0].pool, false, 'premise: one take, no pool');
  assert.equal(markOf((await readBack(P)).pool, LABEL).weeklyByChoice, null);
});

/* S16: the caller's answer, and personalbackup's note through runJob (its harness as personalbackup-7404's). */
const pb = require('./personalbackup');
const cp = require('./computerprint');
const oe = require('./orgenroll');
const PB_UUID = '0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9';
const PB_DUMP = '+-o Mac  <class IOPlatformExpertDevice, id 0x1, registered>\n    {\n      "IOPlatformUUID" = "' + PB_UUID + '"\n    }\n';
const PB_ORG = { id: 'porg_1', name: 'Personal backup', slug: 'pb-x', kind: 'personal' };
const PB_WORDS = { reports: [], backsUp: ['your project folders'], readers: ['you, on your own computers'], never: ['keys and passwords'] };
const PB_HASH = 'ab'.repeat(32), PB_SALT = 'cd'.repeat(16);
function pbRemote() {
  let world = null;
  return { macRequest: async (m, route, body) => {
    if (route === pb.ROUTE) return { ok: true, data: { org: PB_ORG, role: 'member', consent: PB_WORDS, consentHash: PB_HASH, computerSalt: PB_SALT } };
    if (route === oe.ROUTES.enroll) { world = body.world; return { ok: true, data: { ok: true, org: PB_ORG, role: 'member', printPinned: true, enrolled: { computer: 'c1', world, thisComputer: true } } }; }
    if (route === oe.ROUTES.status) return { ok: true, data: { member: true, org: PB_ORG, role: 'member', computerSalt: PB_SALT, enrolled: world ? { computer: 'c1', world, thisComputer: true } : null } };
    return { ok: false, because: 'unexpected route ' + route };
  } };
}
async function noteFor(answer) {
  pb._TICKETS.clear();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolswitch-pb-'));
  cp._testRunner(() => PB_DUMP, { platform: 'darwin' });
  try {
    const remote = pbRemote();
    const p = await pb.preview({ root, remote });
    assert.equal(p.ok, true, JSON.stringify(p));
    const on = await pb.switchOn(p.ticket, true, { root, remote, personalbackupkey: { setUpPersonalKey: async () => ({ ok: true, code: 'TEST-CODE', epoch: 1 }) } });
    assert.equal(on.ok, true, JSON.stringify(on));
    await pb.runJob({ roots: [] }, { root, remote, offer: () => ({ shown: true }), personalbackupkey: { hasPendingCode: () => false }, runBackup: async () => answer });
    return JSON.parse(fs.readFileSync(path.join(root, 'personal-job.json'), 'utf8'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); cp._testRunner(); }
}
test('S16 the caller\'s answer has no pool, and runJob writes the same note as for a weekly ok of the same tree', async () => {
  require('./secretmask').setKnownSecrets(SECRETS);
  const b = await fake.bucket();
  const w = realTree({ 'a/A.txt': textOf(40, 'A'), 'a/B.txt': textOf(30, 'B') });
  try {
    const x = await completePair(b, w);
    assert.equal(x.take.calls[0].answer.pool.end, 'complete', 'premise: run 1 reached complete');
    assert.equal('pool' in x.r, false, 'the answer has no pool');
    // The weekly ok of the same tree: nothing is skipped in it, as the walk found (both files listed).
    const weekly = { ok: true, manifestKey: 'w1', files: 2, skipped: 0, skippedList: [] };
    const [a, c] = [await noteFor(x.r), await noteFor(weekly)];
    assert.ok(c.skippedFiles, 'premise: the weekly note has skippedFiles');
    for (const n of [a, c]) { delete n.lastTry; delete n.lastOk; delete n.world; }   // a time and a per-enrollment id
    assert.equal(typeof (await noteFor(x.r)).lastOk, 'string', 'lastOk set');
    assert.deepEqual(a, c);
    assert.equal(a.stopped, undefined);
  } finally { w.done(); await b.close(); }
});

/* S21: the pool run's table, answer and gate pair released before the fallback, in a child with --expose-gc. */
function s21Child(mode) {
  return `(async () => {
    process.env.AGENT_WORKFORCE_DATA = ${JSON.stringify(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolswitch-s21-')))};
    const crypto = require('node:crypto');
    const E = ${JSON.stringify(__dirname)};
    const bs = require(E + '/backupstate'), snap = require(E + '/backupsnapshot'), pt = require(E + '/backuppooltable');
    const ps = require(E + '/backuppoolswitch'), run = require(E + '/backuprun'), { hpkeKeyPair } = require(E + '/hpke');
    const MODE = ${JSON.stringify(mode)};
    const PK = hpkeKeyPair().pk, MKID = snap.memberKeyIdOf(PK);
    const P = { org: 's21', member: 'acct1' };
    const block = bs.forEpoch({}, '1', { memberKeyId: MKID });
    const t0 = await pt.startTable(P.org, P.member, block);
    await t0.addSeal('a1'.repeat(32), { md5: 'ab'.repeat(16), size: 100, period: snap.periodOf(Date.now()) });
    block.tableKeyId = require(E + '/backupkeys').namingKeyId(block.namingKey);
    await bs.writeStateAsync(P.org, P.member, { job: {}, periods: [], pool: block });
    const flags = { table: false, gate: false, calls: [] };
    let strong = null;
    const refs = {};
    const poolTable = { loadTable: async (...a) => { const t = await pt.loadTable(...a); refs.table = new WeakRef(t); if (MODE === 'holdTable') strong = t; return t; } };
    const poolGateFor = (o) => { const g = ps.gateFor(o); refs.poolGate = new WeakRef(g.poolGate); refs.poolRegate = new WeakRef(g.poolRegate); if (MODE === 'holdRegate') strong = g.poolRegate; return g; };
    const files = Object.freeze(Array.from({ length: 10000 }, (_, i) => Object.freeze({ path: 'f/' + i + '.txt', size: 5000 + i, dev: '1', ino: String(i + 1), mtimeNs: '1', ctimeNs: '1' })));
    const rows = Object.freeze(files.map((f) => Object.freeze({ path: f.path, predicted: false, skipped: false, chunks: null, sealedBytes: null, names: null, allProved: false, shortNames: [] })));
    const view = Object.freeze({ files, predictions: rows, skipped: Object.freeze([]), skippedExtra: 0, maxFile: 64 * 1024 * 1024, keyLen: 60, extendNames: Object.freeze([]) });
    const out = {};
    const take = async (input, d) => {
      const pool = Object.hasOwn(input, 'pool');
      flags.calls.push(pool);
      if (pool) {
        flags.table = !!(refs.table && input.pool.table === refs.table.deref());
        const g = d.poolGate(view);
        flags.gate = !!(g && typeof g.go === 'boolean');
        refs.deps = new WeakRef(d);
        const entries = Array.from({ length: 10000 }, (_, i) => ({ path: 'f/' + i + '.txt', size: 1, mtimeNs: '1', ctimeNs: '1', ino: String(i), scanKey: 'c'.repeat(64) }));
        refs.statEntries = new WeakRef(entries);
        return snap.poolAnswer({ ok: false, because: 'weekly', statEntries: entries, pool: { end: 'weekly', fallThrough: true, reason: 'failure' } }, { bucketPrefix: null, charge: { objects: 0, bytes: 0 }, demotedNames: new Set(), past: true }, false);
      }
      const turn = () => new Promise((r) => setImmediate(r));
      await turn(); global.gc(); await turn(); global.gc(); await turn();
      for (const k of ['table', 'statEntries', 'poolGate', 'poolRegate', 'deps']) out[k] = refs[k] ? refs[k].deref() !== undefined : 'none';
      return { ok: true, manifestKey: 'm', files: 1, added: new Map(), bucket: null };
    };
    await run.runBackup({ roots: [] }, { now: Date.now, deviceKey: () => ({ ok: true, privateKey: crypto.generateKeyPairSync('ed25519').privateKey }),
      ensureMemberKey: async () => ({ ok: true, epoch: 1, publicKey: PK, ...P }), pool: true, poolRun: true, takeSnapshot: take, poolTable, poolGateFor,
      poolProbe: async () => ({ admit: true, period: snap.periodOf(Date.now()), remaining: { objects: 1e9, bytes: 2 ** 50 } }) });
    console.log(JSON.stringify({ flags, held: out, strong: strong !== null }));
  })().catch((e) => { console.log(JSON.stringify({ error: String(e && e.stack) })); });`;
}
const s21 = (mode) => {
  const out = JSON.parse(execFileSync(process.execPath, ['--expose-gc', '-e', s21Child(mode)], { encoding: 'utf8', timeout: 120000 }).trim().split('\n').pop());
  assert.equal(out.error, undefined, out.error);
  assert.equal(out.flags.table, true, 'premise: the pool take received the wrapped table');
  assert.equal(out.flags.gate, true, 'premise: its deps.poolGate answered { go }');
  assert.deepEqual(out.flags.calls, [true, false], 'premise: the pool take, then the fallback without pool');
  return out;
};
test('S21 the table, statEntries, the gate pair and the take deps are released before the fallback', () => {
  const out = s21('plain');
  assert.deepEqual(out.held, { table: false, statEntries: false, poolGate: false, poolRegate: false, deps: false });
});
test('S21 CONTROLS: a held table and a held poolRegate are seen held', () => {
  let out = s21('holdTable');
  assert.equal(out.strong, true); assert.equal(out.held.table, true, 'a held table derefs');
  out = s21('holdRegate');
  assert.equal(out.strong, true); assert.equal(out.held.poolRegate, true, 'a held closure derefs');
});

test('S7 the compaction call (4.8): the plan\'s eviction cap, or the company\'s with no plan, and a deadline 5 minutes from the run\'s clock', async () => {
  const planGb = 500;
  assert.notEqual(snap.indexCapFor(planGb), snap.indexCapFor(undefined), 'premise: the plan\'s cap differs from the company\'s');
  for (const [name, over] of [['plan', { planGb }], ['no plan', {}]]) {
    let t = NOW;
    const clock = () => { t += 1; clock.last = t; return t; };
    const P = newPair();
    await seed(P, { block: blockFor() });
    const cs = compactSeam(async () => {}, clock);
    const take = stubTake(OK_POOL('complete'));
    const r = await runWith(P, Object.assign({ now: clock, macRequest: relayStub().macRequest, takeSnapshot: take, poolTable: cs.mk(P) }, over));
    assert.equal(take.calls.length, 1, `premise (${name}): one take`); assert.equal(take.calls[0].pool, true);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(cs.log.length, 1, `premise (${name}): compaction called once`);
    const { o, clockAt } = cs.log[0];
    assert.ok(clockAt > NOW, 'premise: the clock was read during the run');
    assert.equal(o.evict.indexCap, snap.indexCapFor(over.planGb), `${name}: the eviction cap`);
    assert.equal(o.deadlineMs, clockAt + 5 * 60 * 1000, `${name}: 5 minutes from the clock's reading at the call`);
    assert.equal(o.now, clock, `${name}: the run's clock`);
  }
});
test('S7 compaction that fails, rejecting or throwing, costs nothing: ok, sealed, no mark, one take', async () => {
  require('./secretmask').setKnownSecrets(SECRETS);
  const b = await fake.bucket();
  try {
    for (const how of ['reject', 'throw']) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const w = realTree({ 'a/A.txt': textOf(40, 'A'), 'a/B.txt': textOf(30, 'B') });
        try {
          const p0 = snap.periodOf(Date.now());
          const n = { c: 0 };
          const x = await completePair(b, w, { compactInstead: () => { n.c += 1; if (how === 'throw') throw Object.assign(new Error('x'), { code: 'io' }); return Promise.reject(Object.assign(new Error('x'), { code: 'io' })); } });
          if (snap.periodOf(Date.now()) !== p0) continue;
          assert.equal(n.c, 1, `premise (${how}): the wrapper was called once`);
          assert.ok(x.c.routes().includes(up.MANIFEST_POOL_ROUTE), 'premise: the run reached complete');
          assert.equal(x.r.ok, true, `${how}: ${JSON.stringify(x.r)}`);
          assert.equal(x.take.calls.length, 1, `${how}: no fallback`);
          const st = await readBack(x.P);
          assert.equal(slotOf(st, p0).sealed, x.take.calls[0].answer.sealedHash);
          assert.equal(st.pool.runStarted, null);
          assert.equal(reasonOf(st, p0), null);
          break;
        } finally { w.done(); }
      }
    }
  } finally { await b.close(); }
});

/* TWO PERIODS: Date.now moved for the arm so the run, the snapshot, statClock and poolfake read one clock. */
const bf = require('./backupformat');
const br = require('./backuprestore');
const { periodEndMs } = require('./backuppoolwalk');
const DEV2 = crypto.generateKeyPairSync('ed25519');
async function withClock(atMs, fn) {
  const real = Date.now;
  const off = atMs - real();
  Date.now = () => real() + off;
  try { return await fn(); } finally { Date.now = real; }
}
async function twoPeriods(b, tree, o = {}) {
  const P = newPair();
  await seed(P, { block: blockFor() });
  const copts = Object.assign({ owner: `${P.org}/${P.member}`, epoch: 1 }, o.relay);
  const c = fake.coordinator(b, copts);
  const answers = [];
  const macRequest = async (m, route, body) => { const a = await c.macRequest(m, route, body); answers.push([route, a]); return a; };
  const gates = [];
  const poolGateFor = (g0) => {
    const g = ps.gateFor(g0);
    return { poolGate: (view) => {
      const a = g.poolGate(view);
      gates.push({ predicted: view.predictions.filter((r) => r.predicted).length, allProved: view.predictions.filter((r) => r.allProved).length, extendNames: view.extendNames.length, go: a.go, worstCase: a.worstCase, weeklyCost: a.weeklyCost });
      return a;
    }, poolRegate: (...args) => {
      const a = g.poolRegate(...args);
      regates.push({ phase: args[0] && args[0].phase, worstCase: a && a.worstCase, go: a && a.go });
      return a;
    } };
  };
  const regates = [];
  const readings = [];
  const cs = compactSeam(o.skipCompact ? () => Promise.resolve() : null);
  const poolTable = Object.assign(cs.mk(P), { reading: (blk, h) => { const r = pt.reading(blk, h); readings.push(r); return r; } }, o.poolTable ? o.poolTable(P) : {});
  const start = periodEndMs(snap.periodOf(Date.now())) - WEEK_MS + 8 * DAY;
  const runOne = async (atMs) => withClock(atMs, async () => {
    const take = realTaker();
    const mark = { seen: b.seen.length, calls: c.calls.length, answers: answers.length, gates: gates.length, readings: readings.length, regates: regates.length };
    const r = await run.runBackup({ roots: tree.roots }, { now: () => Date.now(), deviceKey: () => ({ ok: true, privateKey: DEV2.privateKey }), ensureMemberKey: ensure(P), pool: true, poolRun: true,
      macRequest, takeSnapshot: take, poolTable, poolGateFor });
    return { r, take, label: snap.periodOf(Date.now()), seen: b.seen.slice(mark.seen), calls: c.calls.slice(mark.calls), answers: answers.slice(mark.answers), gates: gates.slice(mark.gates), readings: readings.slice(mark.readings), regates: regates.slice(mark.regates) };
  });
  const r1 = await runOne(start);
  if (o.between) o.between(r1, copts);
  const r2 = await runOne(start + WEEK_MS);
  return { P, c, copts, r1, r2 };
}
const poolPuts = (seen) => seen.filter(([k, key]) => k === 'PUT' && key.includes('/pool/'));
test('S7 two periods, same files: run 2 uploads no chunk, extends each once, stores under the new period, and restores', async () => {
  require('./secretmask').setKnownSecrets(SECRETS);
  const b = await fake.bucket();
  const files = { 'a/A.txt': textOf(40, 'A'), 'a/B.txt': textOf(30, 'B') };
  const w = realTree(files);
  try {
    const x = await twoPeriods(b, w);
    assert.equal(x.r1.take.calls[0].answer.pool.end, 'complete', x.r1.take.calls[0].answer.pool.because);
    const names = poolPuts(x.r1.seen).map(([, key]) => key.split('/').pop());
    assert.ok(names.length >= 2, 'premise: run 1 stored chunks');
    assert.notEqual(x.r1.label, x.r2.label, 'premise: a new label');
    assert.equal(x.r2.r.ok, true, JSON.stringify(x.r2.r));
    assert.equal(x.r2.take.calls[0].answer.pool.end, 'complete', x.r2.take.calls[0].answer.pool.because);
    assert.deepEqual(x.r2.readings, ['MATCH'], 'premise: run 2 read MATCH');
    assert.equal(x.r2.gates.length, 1);
    assert.equal(x.r2.gates[0].predicted, 2, 'premise: both files predicted');
    assert.equal(x.r2.gates[0].allProved, 2, 'premise: both all-proved');
    assert.equal(x.r2.gates[0].extendNames, names.length, 'premise: the pass sends every name');
    assert.equal(poolPuts(x.r2.seen).length, 0, 'no chunk PUT in run 2');
    const extended = x.r2.calls.filter(([r]) => r === up.EXTEND_ROUTE).slice(1).flatMap(([, body]) => body.names);
    for (const n of names) {
      assert.equal(extended.filter((e) => e === n).length, 1, `${n} extended once`);
      assert.equal(x.r2.seen.filter(([k, key]) => k === 'RETENTION' && key.endsWith('/pool/' + n)).length, 1, `${n} one RETENTION`);
    }
    const mput = x.r2.seen.filter(([k, key]) => k === 'PUT' && /\/manifest-\d+$/.test(key));
    assert.equal(mput.length, 1);
    const mkey = mput[0][1];
    assert.equal(mkey.split('/')[3], x.r2.label, 'stored under the new period');
    const listAnswers = x.r2.answers.filter(([r]) => r === up.MANIFEST_POOL_ROUTE).map(([, a]) => a);
    assert.ok(listAnswers.length >= 1 && listAnswers.every((a) => a.ok), 'the list calls answered ok');
    const last = listAnswers[listAnswers.length - 1].data;
    assert.ok(Number.isSafeInteger(last.pool_count) && last.pool_count > 0, 'premise: a declared pool_count');
    assert.equal(last.recorded, last.pool_count, 'the list recorded');
    const st = await readBack(x.P);
    assert.equal(slotOf(st, x.r2.label).sealed, x.r2.take.calls[0].answer.sealedHash);
    // RESTORE, byte for byte
    const ctx = x.r2.take.calls[0].input.ctx;
    const mbytes = b.stored.get(mkey);
    const opened = bf.openManifest(MEMBER.sk, DEV2.publicKey, ctx, mbytes);
    assert.ok(opened, 'the manifest opens');
    const committed = new Map();
    const sink = { begin(p) { const parts = []; return { write(bb) { parts.push(Buffer.from(bb)); }, commit() { committed.set(p, Buffer.concat(parts)); }, abort() {} }; } };
    const rr = await br.restoreSnapshot({ memberSk: MEMBER.sk, devicePubAtSnapshot: DEV2.publicKey, ctx, manifestObject: mbytes, fetchChunk: (n) => b.stored.get(opened.objects[n]) || null, sink, maxTotalBytes: 2 ** 40 });
    assert.equal(rr.failed.length, 0, JSON.stringify(rr.failed));
    for (const [rel, bytes] of Object.entries(files)) assert.ok(committed.get('kosmos/' + rel) && committed.get('kosmos/' + rel).equals(bytes), rel);
  } finally { w.done(); await b.close(); }
});

test('S7 all unknown at the pass: the gate admits at G, the PASS re-gate refuses (budget), the walk never runs, the weekly run fits', async () => {
  require('./secretmask').setKnownSecrets(SECRETS);
  const files = { 'a/A.txt': textOf(40, 'A'), 'a/B.txt': textOf(30, 'B') };
  // The stub weekly ok for the fallback (S15's wrapper): realTaker answers a take without pool with WEEKLY_OK.
  const add = (a, c) => ({ objects: a.objects + c.objects, bytes: a.bytes + c.bytes });
  let G;
  {
    const b = await fake.bucket(); const w = realTree(files);
    try {
      const ctl = await twoPeriods(b, w);
      assert.equal(ctl.r2.take.calls[0].answer.pool.end, 'complete', 'premise: the control pair completes');
      G = add(ctl.r2.gates[0].worstCase, ctl.r2.gates[0].weeklyCost);
    } finally { w.done(); await b.close(); }
  }
  const b = await fake.bucket(); const w = realTree(files);
  try {
    const x = await twoPeriods(b, w, { between: (r1, copts) => {
      copts.extendForget = poolPuts(r1.seen).map(([, key]) => key.split('/').pop());
      copts.extendRemaining = Object.assign({}, G);
    } });
    const r2 = x.r2;
    assert.equal(r2.gates.length, 1); assert.equal(r2.gates[0].go, true, 'the gate admits at exactly G');
    assert.deepEqual(add(r2.gates[0].worstCase, r2.gates[0].weeklyCost), G, 'premise: the same G as the control');
    assert.ok(r2.gates[0].weeklyCost.objects > 0 && r2.gates[0].weeklyCost.bytes > 0, 'premise: weeklyCost non-zero in both units');
    assert.ok(r2.gates[0].extendNames <= 500, 'premise: one pass request');
    assert.equal(r2.regates.length, 1, 'premise: one re-gate call');
    assert.equal(r2.regates[0].phase, 'pass', 'premise: the pass\'s');
    assert.ok(r2.regates[0].worstCase.bytes > r2.gates[0].worstCase.bytes, 'premise: the re-gate raised worstCase bytes');
    const pa = r2.take.calls[0].answer.pool;
    assert.equal(pa.end, 'budget'); assert.equal(pa.reason, 'failure');
    assert.equal(pa.because, 'the relay has too little left for what this run may still spend and a weekly backup', 'POOL_ROOM_WHY');
    assert.equal(r2.calls.filter(([r]) => r === up.POOL_HEAD_ROUTE).length, 1, 'one pool-head (the probe\'s)');
    const ext = r2.calls.filter(([r]) => r === up.EXTEND_ROUTE);
    assert.equal(ext.length, 2, 'the probe\'s and the pass\'s /extend');
    const passAns = r2.answers.filter(([r]) => r === up.EXTEND_ROUTE).map(([, a]) => a)[1];
    assert.equal(passAns.data.extensions.length, 0, 'premise: the pass answered no extension');
    assert.equal(passAns.data.unknown.length, ext[1][1].names.length, 'premise: every name unknown');
    const st = await readBack(x.P);
    assert.equal(st.pool.accessFaultSince, null);
    assert.equal(r2.seen.filter(([k]) => k === 'PUT').length, 0, 'no PUT in run 2');
    assert.equal(r2.take.calls.length, 2); assert.equal(r2.take.calls[1].pool, false);
    assert.equal(r2.r.ok, true, 'the stub ok is the tick\'s answer');
    assert.equal(reasonOf(st, r2.label), 'failure');
    // AND THE WEEKLY RUN FITS
    const R = passAns.data.remaining, C = r2.take.calls[0].answer.pool.charge;
    assert.deepEqual(C, { objects: ext[1][1].names.length, bytes: 0 }, 'the charge is the pass\'s');
    for (const u of ['objects', 'bytes']) assert.ok(R[u] - (C[u] - C[u]) >= r2.gates[0].weeklyCost[u], `R covers weeklyCost in ${u}`);
  } finally { w.done(); await b.close(); }
});
