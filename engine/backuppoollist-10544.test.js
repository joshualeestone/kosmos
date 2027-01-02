'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolup slice c3a1 (plan poolseal-10544 sections 5 and 6): sendPoolList and listEnd
 * (engine/backuppoollist.js). A real name table in a sandbox. The test's own macRequest answers /manifest-pool (the
 * relay's exact-count rule, and the stale rule below) and hands /extend to test-support/poolfake-10544.js's
 * coordinator, whose bucket answers each retention PUT. Nothing leaves the machine.
 * Checks C4 (batches), C6 (stale), C8 (list outcomes). Every arm asserts first that the list was asked, and an arm about
 * the forced pass its own exact /extend and /manifest-pool counts (the plan's "Reaching the phase"). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poollist-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const pt = require('./backuppooltable');
const up = require('./backupupload');
const pl = require('./backuppoollist');
const fake = require('../test-support/poolfake-10544');
up.allowHttpForTests(true);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const DAY = 86400 * 1000;
const OWNER = 'org1/acct1';
const MKEY = `${OWNER}/1/2026-W53/manifest-abc`;
const FLOOR = Date.now() + 20 * DAY;   // the manifest lock: the relay's 30-day-plus lock is past it
const MK = 'ab'.repeat(16);
const pname = (i) => crypto.createHash('sha256').update(`list ${i}`).digest('hex');
const md5h = (i) => crypto.createHash('md5').update(`seal ${i}`).digest('hex');
const names = (n) => Array.from({ length: n }, (_, i) => pname(i));
const inBatches = (all) => { const out = []; for (let i = 0; i < all.length; i += up.MAX_POOL_BATCH) out.push(all.slice(i, i + up.MAX_POOL_BATCH)); return out; };
const refusal = (status, code, because) => ({ ok: false, because: because || code || `HTTP ${status}`, refusal: code ? { status, code } : { status } });
const STALE = () => refusal(409, 'backup_pool_stale');
const REPLAYED = () => ({ ok: false, because: 'replayed', refusal: { status: 401, code: 'replayed' } });
const ctx = { owner: OWNER, epoch: '1', floorMs: FLOOR };

let tn = 0;
const BLOCK = bs.forEpoch({}, '1', { memberKeyId: MK });
const templates = new Map();   // names count -> the file of a table built once, copied for each arm (each arm demotes its own)
/* A fresh table holding every name of `all` PROVED past the floor (so only a forced pass sends any). */
async function tableWith(all) {
  tn += 1;
  const [org, member] = [`o${tn}`, `m${tn}`];
  if (!templates.has(all.length)) {
    const t = await pt.startTable(org, member, BLOCK);
    for (let i = 0; i < all.length; i++) {
      await t.addSeal(all[i], { md5: md5h(i), size: 100 + i, period: '2026-W52' });
      await t.prove(all[i], { md5: md5h(i), size: 100 + i, lock: FLOOR + 2 * DAY });
    }
    templates.set(all.length, fs.readFileSync(pt.fileFor(org, member)));
    return t;
  }
  fs.mkdirSync(path.dirname(pt.fileFor(org, member)), { recursive: true });
  fs.writeFileSync(pt.fileFor(org, member), templates.get(all.length), { mode: 0o600 });
  const t = await pt.loadTable(org, member, BLOCK);
  assert.equal(t.names.size, all.length, 'premise: the copied table holds every name');
  return t;
}

/* The harness. o (every field optional):
     n            names in the list (1800)
     stale        Set of batch numbers (from 1) the fake's rule answers stale until /extend calls handed on to the
                  coordinator have named every name of the batch, then records
     alwaysStale  Set of batch numbers answered stale on every call, whatever /extend saw
     poolAnswer(k, body, batchNo)   answers the k-th /manifest-pool request itself when it returns a value
     extendDelivery(k, body)        answers the k-th /extend delivery itself when it returns a value (not handed on)
     rewriteExtend(k, answer)       edits the coordinator's answer to its k-th /extend call
     extendRemaining, gone          the coordinator's options
     worstCase    run.worstCase.objects (1000)
     noTable      an empty table (the list alone, no forced pass) */
async function harness(o = {}) {
  const b = await fake.bucket();
  const all = names(o.n === undefined ? 1800 : o.n);
  const batches = inBatches(all);
  const batchNo = new Map(batches.map((x, i) => [x[0], i + 1]));
  const c = fake.coordinator(b, { owner: OWNER, epoch: 1, rows: all, extendRemaining: o.extendRemaining || { objects: 100000, bytes: 2 ** 45 }, gone: o.gone });
  for (const n of all) b.stored.set(c.keyOf(n), Buffer.from('chunk'));
  const t = o.noTable ? await tableWith([]) : await tableWith(all);
  const log = { pool: [], extendDeliveries: 0, extendRefused: 0, unknown: [] };
  const recorded = new Set();
  const handedOn = new Set();
  let coordinatorCalls = 0;
  const macRequest = async (method, route, body) => {
    if (route === up.MANIFEST_POOL_ROUTE) {
      log.pool.push(body);
      const k = batchNo.get(body.names[0]);
      if (o.poolAnswer) { const x = o.poolAnswer(log.pool.length, body, k); if (x) return x; }
      if (o.alwaysStale && o.alwaysStale.has(k)) return STALE();
      if (o.stale && o.stale.has(k) && !batches[k - 1].every((n) => handedOn.has(n))) return STALE();
      for (const n of body.names) recorded.add(n);
      return { ok: true, data: { pool_count: all.length, recorded: recorded.size } };
    }
    if (route === up.EXTEND_ROUTE) {
      log.extendDeliveries++;
      if (o.extendDelivery) { const x = o.extendDelivery(log.extendDeliveries, body); if (x) { log.extendRefused++; return x; } }
      const a = await c.macRequest(method, route, body);
      coordinatorCalls++;
      for (const n of body.names) handedOn.add(n);
      if (a.ok) log.unknown.push(...a.data.unknown);
      if (o.rewriteExtend) o.rewriteExtend(coordinatorCalls, a);
      return a;
    }
    throw new Error(`unexpected route ${route}`);
  };
  const run = { charge: { objects: 0, bytes: 0 }, worstCase: { objects: o.worstCase === undefined ? 1000 : o.worstCase, bytes: 2 ** 30 }, weeklyCost: { objects: 10, bytes: 1000 } };
  const fig = { lastRem: { objects: 100000, bytes: 2 ** 50 }, lastAt: { objects: 0, bytes: 0 }, bucketPrefix: `${new URL(b.base).host}/bucket/` };
  const extendCalls = () => c.calls.filter(([r]) => r === up.EXTEND_ROUTE).map(([, x]) => x.names);
  const send = (deps) => pl.sendPoolList(Object.assign({ macRequest }, deps || {}), t, { manifestKey: MKEY, names: all }, ctx, run, fig);
  return { b, c, t, all, batches, log, run, fig, send, extendCalls, close: () => b.close() };
}
/* The premise before a forced-pass arm: every name of the batch has a relay row and a stored object. */
function premiseBefore(h, k, gone) {
  for (const n of h.batches[k - 1]) {
    assert.ok(h.c.rows.has(n), 'premise: a relay row for every batch name');
    assert.ok(h.b.stored.has(h.c.keyOf(n)), 'premise: a stored object for every batch name');
  }
  if (gone) assert.deepEqual([...gone], [...gone].filter((n) => h.batches[k - 1].includes(n)), 'premise: the gone name is a batch name');
}
/* The counts every forced-pass arm states: /manifest-pool requests, /extend calls at the coordinator (and their sizes). */
function counts(h, pool, extendSizes, unknown = 0) {
  assert.equal(h.log.pool.length, pool, `premise: /manifest-pool asked exactly ${pool} times`);
  assert.deepEqual(h.extendCalls().map((x) => x.length), extendSizes, 'premise: the /extend calls at the coordinator');
  assert.equal(h.log.unknown.length, unknown, `premise: ${unknown} unknown names`);
}

/* ---- C4: batches ---- */

test('C4: 1,801 names go in three batches (900, 900, 1) from 0, 900 and 1800; a replayed batch 2 is re-signed and batch 3 still starts at 1800', async () => {
  const h = await harness({ n: 1801, noTable: true, poolAnswer: (k) => (k === 2 ? REPLAYED() : null) });
  const seen = [];
  const real = up.askManifestPool;
  up.askManifestPool = (...a) => { seen.push([a[2].length, a[3], a[4]]); return real(...a); };
  let r;
  try { r = await h.send(); } finally { up.askManifestPool = real; await h.close(); }
  assert.equal(h.log.pool.length, 4, 'premise: four /manifest-pool requests (three batches and one re-sign)');
  assert.notEqual(h.log.pool[1].nonce, h.log.pool[2].nonce, 'the re-sign is a new nonce');
  assert.deepEqual(h.log.pool[1].names, h.log.pool[2].names, 'the same batch');
  assert.deepEqual(seen, [[900, 1801, 0], [900, 1801, 900], [1, 1801, 1800]], 'each batch and its count before');
  assert.equal(r.ok, true, r.because);
  assert.equal(r.complete, true);
  assert.equal(r.recorded, 1801);
  assert.equal('demoted' in r, false);
  // CONTROL: a fake answering recorded 1800 after batch 1 is refused (badAnswer) and the list abandons.
  const h2 = await harness({ n: 1801, noTable: true, poolAnswer: (k) => (k === 1 ? { ok: true, data: { pool_count: 1801, recorded: 1800 } } : null) });
  try {
    const r2 = await h2.send();
    assert.equal(h2.log.pool.length, 1, 'premise: the list was asked');
    assert.equal(r2.ok, false);
    assert.equal(r2.end, 'abandon', r2.because);
    assert.match(r2.because, /records 1800, not the 900/);
  } finally { await h2.close(); }
});

/* ---- C6: stale ---- */

test('C6 main: batch 2 stale once is extended whatever its lock (500 and 400 names), every retention PUT sent, resent at 900, and the list completes', async () => {
  const h = await harness({ stale: new Set([2]) });
  try {
    premiseBefore(h, 2);
    const r = await h.send();
    counts(h, 3, [500, 400]);
    assert.deepEqual(h.extendCalls().flat(), h.batches[1], 'the /extend calls carry exactly batch 2\'s names');
    for (const n of h.batches[1]) assert.ok(h.b.retained.has(h.c.keyOf(n)), 'every retention PUT sent');
    assert.deepEqual(h.log.pool[2].names, h.batches[1], 'batch 2 sent again');
    assert.equal(r.ok, true, r.because);
    assert.equal(r.complete, true);
    assert.equal(h.run.charge.objects, 900, 'one object a name, no replay');
  } finally { await h.close(); }
});

test('C6 (a): one name answered unknown in the forced pass abandons; that name is a CANDIDATE and the answer\'s demoted', async () => {
  const probe = names(1800)[900 + 17];
  const h = await harness({ stale: new Set([2]), gone: new Set([probe]) });
  try {
    premiseBefore(h, 2, [probe]);
    const r = await h.send();
    counts(h, 2, [500, 400], 1);
    assert.deepEqual(h.log.unknown, [probe]);
    assert.equal(r.ok, false);
    assert.equal(r.end, 'abandon', r.because);
    assert.deepEqual(r.demoted, [probe]);
    const e = h.t.names.get(probe);
    assert.ok(e && !e.proved && e.seals.length === 1, 'a CANDIDATE keeping its proved seal');
  } finally { await h.close(); }
});

test('C6 (b): a second stale on the same batch abandons and demotes all 900; a throwing or rejecting demote still reports all 900', async () => {
  for (const how of ['plain', 'throws', 'rejects']) {
    const h = await harness({ alwaysStale: new Set([2]) });
    try {
      premiseBefore(h, 2);
      const bad = h.batches[1][5];
      const calls = [];
      const real = h.t.demote.bind(h.t);
      h.t.demote = (n) => {
        calls.push(n);
        if (n === bad && how === 'throws') throw new Error('demote threw');
        if (n === bad && how === 'rejects') return Promise.reject(new Error('EIO'));
        return real(n);
      };
      const r = await h.send();
      assert.equal(h.log.pool.length, 3, `premise (${how}): /manifest-pool exactly three times`);
      assert.equal(h.log.pool.filter((x) => x.names[0] === h.batches[1][0]).length, 2, `premise (${how}): batch 2 sent twice`);
      counts(h, 3, [500, 400]);
      assert.equal(r.ok, false);
      assert.equal(r.end, 'abandon', `${how}: ${r.because}`);
      assert.equal(r.code, 'backup_pool_stale', `${how}: the second stale's code is handed on`);
      assert.deepEqual(r.demoted, h.batches[1], `${how}: every name of the batch is reported`);
      assert.deepEqual(calls, h.batches[1], `${how}: table.demote called for each`);
      const stillProved = h.batches[1].filter((n) => h.t.names.get(n).proved);
      assert.deepEqual(stillProved, how === 'plain' ? [] : [bad], `${how}: the failed demote left its name PROVED`);
    } finally { await h.close(); }
  }
});

test('C6 (c): a worst case one short of the forced pass ends budget with STALE_CHARGE_WHY and no /extend; at 900 it completes', async () => {
  const h = await harness({ stale: new Set([2]), worstCase: 899 });
  try {
    premiseBefore(h, 2);
    const r = await h.send();
    counts(h, 2, []);
    assert.equal(r.ok, false);
    assert.equal(r.end, 'budget');
    assert.equal(r.because, pl.STALE_CHARGE_WHY);
    assert.equal(h.run.charge.objects, 0);
  } finally { await h.close(); }
  // Both tests fail (no room on the figure AND one short of the charge): roomLeft is judged first, so STALE_ROOM_WHY.
  const h1 = await harness({ stale: new Set([2]), worstCase: 899 });
  try {
    h1.fig.lastRem = { objects: 100, bytes: 2 ** 50 };
    premiseBefore(h1, 2);
    const r1 = await h1.send();
    counts(h1, 2, []);
    assert.equal(r1.ok, false);
    assert.equal(r1.end, 'budget');
    assert.equal(r1.because, pl.STALE_ROOM_WHY);
  } finally { await h1.close(); }
  const h2 = await harness({ stale: new Set([2]), worstCase: 900 });
  try {
    const r2 = await h2.send();
    counts(h2, 3, [500, 400]);
    assert.equal(r2.ok, true, r2.because);
    assert.equal(r2.complete, true);
  } finally { await h2.close(); }
});

const OTHER = '127.0.0.1:1/bucket/';
const SAID = 'the extend pass: a sentence of its own';
/* Stale once by the relay answer alone (the harness's own stale rule clears only after a real /extend, which a stub skips). */
const staleOnce = (ks) => { const seen = new Map(); return (n, body, k) => { if (!ks.includes(k)) return null; seen.set(k, (seen.get(k) || 0) + 1); return seen.get(k) === 1 ? STALE() : null; }; };

/* (d) and its sub-arms: a stub pass, so the fake relay is never reached for /extend. */
async function stubArm(answerOf, sendDeps) {
  const h = await harness({ stale: new Set([2]) });
  let stubCalls = 0;
  try {
    const r = await h.send(Object.assign({ poolExtendPass: async (deps, table, predicted) => { stubCalls++; return answerOf(predicted.slice(), h, deps); } }, sendDeps || {}));
    assert.equal(stubCalls, 1, 'premise: the stub pass was called once');
    counts(h, 2, []);
    assert.equal(r.ok, false);
    return r;
  } finally { await h.close(); }
}

test('C6 (d): a forced pass answering ok under another bucket ends moved, moved bucket, and batch 2 is not sent again', async () => {
  const r = await stubArm((asked) => ({ ok: true, asked, demoted: [], remaining: { objects: 100000, bytes: 2 ** 45 }, bucketPrefix: OTHER }));
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.moved, 'bucket');
});

test('C6 (d\'): a failing pass that also names another bucket keeps its own end (access), not moved', async () => {
  const r = await stubArm((asked) => ({ ok: false, end: 'access', because: SAID, asked, extended: [], demoted: [], bucketPrefix: OTHER }));
  assert.equal(r.end, 'access', r.because);
  assert.equal('moved' in r, false);
});

test('C6 (d\'\'): a failing pass ending moved hands on moved and its sentence', async () => {
  const r = await stubArm((asked) => ({ ok: false, end: 'moved', moved: 'bucket', code: null, because: SAID, asked, extended: [], demoted: [] }));
  assert.equal(r.end, 'moved');
  assert.equal(r.moved, 'bucket');
  assert.equal(r.because, SAID);
  const re = await stubArm((asked) => ({ ok: false, end: 'moved', moved: 'epoch', code: null, because: SAID, asked, extended: [], demoted: [] }));
  assert.equal(re.end, 'moved');
  assert.equal(re.moved, 'epoch');
});

test('C6 (d\'\'\'): a failing pass ending access hands on its code, its sentence and the names it demoted', async () => {
  let gone = null;
  const r = await stubArm((asked) => { gone = asked[0]; return { ok: false, end: 'access', code: 'backup_some_refusal', because: SAID, asked, extended: [], demoted: [gone] }; });
  assert.equal(r.end, 'access');
  assert.equal(r.code, 'backup_some_refusal');
  assert.equal(r.because, SAID);
  assert.equal(typeof gone, 'string', 'premise: the stub saw the batch');
  assert.deepEqual(r.demoted, [gone], 'a failing pass\'s demoted names reach the answer (section 6)');
});

test('C6 (d4): an ok forced pass answering remaining: null adopts no figure and the list completes', async () => {
  const h = await harness({ poolAnswer: staleOnce([2]) });
  let stubCalls = 0;
  try {
    const r = await h.send({ poolExtendPass: async (deps, table, predicted) => { stubCalls++; return { ok: true, asked: predicted.slice(), demoted: [], remaining: null }; } });
    assert.equal(stubCalls, 1, 'premise: the stub pass was called once');
    counts(h, 3, []);
    assert.equal(r.ok, true, r.because);
    assert.equal(r.complete, true);
  } finally { await h.close(); }
});

test('C6 (e): a partial remaining on the last /extend answer ends budget, with no resend', async () => {
  const h = await harness({ stale: new Set([2]), rewriteExtend: (k, a) => { if (k === 2) a.data.remaining = { objects: null, bytes: 2 ** 45 }; } });
  try {
    premiseBefore(h, 2);
    const r = await h.send();
    counts(h, 2, [500, 400]);
    assert.equal(r.ok, false);
    assert.equal(r.end, 'budget', r.because);
    assert.match(r.because, /partial remaining/);
  } finally { await h.close(); }
});

test('C6 (f): the figure batch 1\'s forced pass adopted is what batch 2\'s forced pass judges: STALE_ROOM_WHY, no /extend for batch 2', async () => {
  const h = await harness({ stale: new Set([1, 2]), worstCase: 2000, extendRemaining: { objects: 500, bytes: 2 ** 45 } });
  try {
    premiseBefore(h, 1); premiseBefore(h, 2);
    const r = await h.send();
    counts(h, 3, [500, 400]);
    assert.ok(h.extendCalls().flat().every((n) => h.batches[0].includes(n)), 'premise: no /extend names a batch 2 name');
    assert.equal(r.ok, false);
    assert.equal(r.end, 'budget');
    assert.equal(r.because, pl.STALE_ROOM_WHY);
    assert.equal(h.run.charge.objects, 900);
    assert.deepEqual(h.fig.lastRem, { objects: 100000, bytes: 2 ** 50 }, 'the caller\'s fig is a copy, not written');
  } finally { await h.close(); }
});

test('C6 (g): a replayed forced /extend is charged twice (1800), and the list completes', async () => {
  const h = await harness({ stale: new Set([2]), extendDelivery: (k) => (k % 2 === 1 ? REPLAYED() : null) });
  try {
    premiseBefore(h, 2);
    const r = await h.send();
    counts(h, 3, [500, 400]);
    assert.equal(h.log.extendDeliveries, 4, 'premise: four /extend deliveries');
    assert.equal(h.log.extendRefused, 2, 'premise: two refused replayed');
    assert.equal(r.ok, true, r.because);
    assert.equal(r.complete, true);
    assert.equal(h.run.charge.objects, 1800);
  } finally { await h.close(); }
});

test('C6 (g\'): a replayed first /extend whose retry is lost charges its names twice and ends weekly (1000); with no replay, 500', async () => {
  const lost = { ok: false, because: 'the coordinator is down', refusal: { status: 503 } };
  const h = await harness({ stale: new Set([2]), extendDelivery: (k) => (k === 1 ? REPLAYED() : lost) });
  try {
    const r = await h.send();
    counts(h, 2, []);
    assert.equal(h.log.extendDeliveries, 2, 'premise: two /extend deliveries');
    assert.equal(r.ok, false);
    assert.equal(r.end, 'weekly', r.because);
    assert.equal(h.run.charge.objects, 1000);
  } finally { await h.close(); }
  // CONTROL: the same 503 with no replay first.
  const h2 = await harness({ stale: new Set([2]), extendDelivery: () => lost });
  try {
    const r2 = await h2.send();
    counts(h2, 2, []);
    assert.equal(h2.log.extendDeliveries, 1, 'premise: one /extend delivery');
    assert.equal(r2.end, 'weekly', r2.because);
    assert.equal(h2.run.charge.objects, 500);
  } finally { await h2.close(); }
});

test('C6 (g2): the figure is adopted with lastAt the charge AFTER the second charge, so batch 2\'s forced pass still runs (3600)', async () => {
  const h = await harness({ stale: new Set([1, 2]), worstCase: 3000, extendRemaining: { objects: 1500, bytes: 2 ** 45 }, extendDelivery: (k) => (k % 2 === 1 ? REPLAYED() : null) });
  try {
    const r = await h.send();
    counts(h, 4, [500, 400, 500, 400]);
    assert.equal(h.log.extendDeliveries, 8, 'premise: eight /extend deliveries');
    assert.equal(h.log.extendRefused, 4, 'premise: four refused replayed');
    assert.equal(r.ok, true, r.because);
    assert.equal(r.complete, true);
    assert.equal(h.run.charge.objects, 3600);
  } finally { await h.close(); }
});

/* ---- C8: list outcomes ---- */

const TUNNEL = `the connector does not sign POST "${up.MANIFEST_POOL_ROUTE}"`;
test('C6 (h): the list\'s own weekly ends: names poolBatchesOf refuses (no request), and a pass that throws (resolves, never rejects)', async () => {
  const h = await harness({ stale: new Set([2]) });
  try {
    let asked = 0;
    const r = await pl.sendPoolList({ macRequest: async () => { asked++; throw new Error('not to be asked'); } }, h.t, { manifestKey: MKEY, names: [pname(0), pname(0)] }, ctx, h.run, h.fig);
    assert.equal(asked, 0, 'premise: no /manifest-pool request for names poolBatchesOf refuses');
    assert.equal(r.ok, false);
    assert.equal(r.end, 'weekly', r.because);
    assert.deepEqual(r.demoted, []);
  } finally { await h.close(); }
  const h2 = await harness({ stale: new Set([2]) });
  try {
    let stubCalls = 0;
    const p = h2.send({ poolExtendPass: async () => { stubCalls++; throw new Error('the pass threw'); } });
    await assert.doesNotReject(p);
    const r = await p;
    assert.equal(stubCalls, 1, 'premise: the throwing pass was reached');
    assert.equal(r.ok, false);
    assert.equal(r.end, 'weekly', r.because);
    assert.match(r.because, /the pass threw/);
  } finally { await h2.close(); }
});

test('C6 (i): a pass end outside the pass ends (abandon), or no answer, reads as weekly', async () => {
  const r = await stubArm((asked) => ({ ok: false, end: 'abandon', because: SAID, asked, demoted: [] }));
  assert.equal(r.end, 'weekly', r.because);
  let h2 = null;
  let seen = null;
  const fetch = async () => { throw new Error('not to be fetched'); };
  const now = () => 0;
  const r2 = await stubArm((asked, h, deps) => { h2 = h; seen = deps; return null; }, { fetch, now });
  assert.equal(r2.end, 'weekly');
  assert.equal(r2.because, 'the stale extend gave no answer');
  assert.equal(h2.run.charge.objects, 900, 'an answer with no asked gives nothing back: all 900 stay charged');
  assert.equal(seen.fetch, fetch, 'the forced pass gets the list\'s fetch');
  assert.equal(seen.now, now, 'the forced pass gets the list\'s now');
});

test('C6 (j): a pass that asked nothing adopts no figure, so a small figure on it does not stop the next batch\'s pass', async () => {
  const h = await harness({ poolAnswer: staleOnce([1, 2]) });
  try {
    let stubCalls = 0;
    const r = await h.send({ poolExtendPass: async (deps, table, predicted) => {
      stubCalls++;
      return stubCalls === 1 ? { ok: true, asked: [], demoted: [], remaining: { objects: 1, bytes: 1 } } : { ok: true, asked: predicted.slice(), demoted: [], remaining: null };
    } });
    assert.equal(stubCalls, 2, 'batch 2 still got its pass, judged on the figure it started with');
    assert.equal(r.ok, true, r.because);
    assert.equal(r.complete, true);
  } finally { await h.close(); }
  // The real extendPass leaves remaining out when it asks nothing: an absent figure is not a partial one.
  const h2 = await harness({ poolAnswer: staleOnce([1, 2]) });
  try {
    let stubCalls = 0;
    const r = await h2.send({ poolExtendPass: async (deps, table, predicted) => { stubCalls++; return stubCalls === 1 ? { ok: true, asked: [], demoted: [] } : { ok: true, asked: predicted.slice(), demoted: [] }; } });
    assert.equal(stubCalls, 2);
    assert.equal(r.ok, true, r.because);
    assert.equal(r.complete, true);
  } finally { await h2.close(); }
});

test('C6 (l): the forced pass gets weeklyCost: too little left after its first /extend stops it before the second (500 charged)', async () => {
  const h = await harness({ stale: new Set([2]), extendRemaining: { objects: 405, bytes: 2 ** 45 } });
  try {
    premiseBefore(h, 2);
    const r = await h.send();
    counts(h, 2, [500]);
    assert.equal(r.ok, false);
    assert.equal(r.end, 'budget', r.because);
    assert.match(r.because, /too little left for the next batch/);
    assert.equal(h.run.charge.objects, 500);
  } finally { await h.close(); }
});

test('C6 (k): the second charge for a replayed pass is never more than the names it asked (100 asked, 900 replayed: 200)', async () => {
  const h = await harness({ poolAnswer: staleOnce([2]) });
  try {
    let stubCalls = 0;
    const r = await h.send({ poolExtendPass: async (deps, table, predicted) => { stubCalls++; return { ok: true, asked: predicted.slice(0, 100), replayed: predicted.slice(), demoted: [], remaining: null }; } });
    assert.equal(stubCalls, 1, 'premise: the stub pass was called once');
    assert.equal(r.ok, true, r.because);
    assert.equal(h.run.charge.objects, 200);
  } finally { await h.close(); }
});

test('C8: each row of the list classifier, through the real askManifestPool and askSigned', async () => {
  const arms = [
    ['backup_pool_budget', () => refusal(400, 'backup_pool_budget'), 'abandon', 'backup_pool_budget'],
    ['backup_bad_size', () => refusal(400, 'backup_bad_size'), 'abandon', 'backup_bad_size'],
    ['backup_bad_hash', () => refusal(400, 'backup_bad_hash'), 'abandon', 'backup_bad_hash'],
    ['backup_pool_off', () => refusal(409, 'backup_pool_off'), 'poolOff', 'backup_pool_off'],
    ['the tunnel text, no status', () => ({ ok: false, because: TUNNEL }), 'poolOff', undefined],
    ['own_lineage', () => refusal(409, 'own_lineage'), 'member', 'own_lineage'],
    ['org_consent_changed', () => refusal(409, 'org_consent_changed'), 'member', 'org_consent_changed'],
    ['backup_not_member', () => refusal(403, 'backup_not_member'), 'member', 'backup_not_member'],
    ['no status (a thrown macRequest)', () => { throw new Error('socket hang up'); }, 'weekly', undefined],
    ['notSent', () => ({ ok: false, because: 'the board is busy', notSent: true }), 'weekly', undefined],
    ['503', () => refusal(503), 'weekly', undefined],
    ['429', () => refusal(429, 'backup_quota'), 'weekly', 'backup_quota'],
    ['a 401 with no code', () => refusal(401), 'weekly', undefined],
    ['an unparseable answer', () => ({ ok: true, data: 'not an answer' }), 'abandon', undefined],
    // CONTROL: a 400 whose sentence carries the tunnel text is the relay's refusal, not the connector's.
    ['a 400 carrying the tunnel text', () => ({ ok: false, because: `${TUNNEL} (HTTP 400 on ${up.MANIFEST_POOL_ROUTE})` }), 'abandon', undefined],
  ];
  for (const [what, answer, end, code] of arms) {
    const h = await harness({ n: 3, noTable: true, poolAnswer: answer });
    try {
      const r = await h.send();
      assert.equal(h.log.pool.length, 1, `premise (${what}): the list was asked`);
      assert.equal(r.ok, false, what);
      assert.equal(r.end, end, `${what}: ${r.because}`);
      assert.equal(r.code, code, what);
      assert.deepEqual(r.demoted, []);
    } finally { await h.close(); }
  }
  // CONTROL: the clean list.
  const h = await harness({ n: 3, noTable: true });
  try {
    const r = await h.send();
    assert.equal(h.log.pool.length, 1, 'premise: the list was asked');
    assert.equal(r.ok, true, r.because);
    assert.equal(r.complete, true);
  } finally { await h.close(); }
});

test('C8: listEnd reads a refused relay answer (badAnswer, no status) carrying the tunnel text as abandon, and the connector\'s refusal as poolOff', () => {
  assert.deepEqual(pl.listEnd({ because: TUNNEL, badAnswer: true }), { end: 'abandon' });
  assert.deepEqual(pl.listEnd({ because: TUNNEL, retryLater: true }), { end: 'poolOff' });
  assert.deepEqual(pl.listEnd({ because: 'x', code: 'backup_pool_stale', status: 409 }), { end: 'stale', code: 'backup_pool_stale' });
  assert.deepEqual(pl.listEnd({ because: 'x', status: 302 }), { end: 'abandon' });
  assert.deepEqual(pl.listEnd({ because: 'x', status: 408 }), { end: 'weekly' });
  assert.deepEqual(pl.listEnd({ because: 'x', status: 401, code: 'replayed' }), { end: 'weekly', code: 'replayed' });
  assert.deepEqual(pl.listEnd({ because: 'x', status: 401, code: 'x' }), { end: 'abandon', code: 'x' });
  assert.deepEqual(pl.listEnd({ because: 'x', status: 401 }), { end: 'weekly' });
});
