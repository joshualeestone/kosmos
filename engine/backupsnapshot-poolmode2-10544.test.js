'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#10544 poolup slice c2c: pool mode end to end (plan .claude/plans/poolmode-10544.md "Checks to write"): the
 * real extend pass and storeBatch against the shared fake relay and S3 bucket (test-support/poolfake-10544.js), a real
 * name table in a sandbox, and the real clock (the fake's periods and locks follow Date.now). Nothing leaves the machine.
 * Also storeBatch's and extendPass's c2c fields as units. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-poolmode2-10544-'));
process.env.AGENT_WORKFORCE_DATA = SANDBOX;
const bs = require('./backupstate');
const pt = require('./backuppooltable');
const bf = require('./backupformat');
const { hpkeKeyPair } = require('./hpke');
const sm = require('./secretmask');
const snap = require('./backupsnapshot');
const up = require('./backupupload');
const pw = require('./backuppoolwalk');
const px = require('./backuppoolextend');
const fake = require('../test-support/poolfake-10544');
up.allowHttpForTests(true);
test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));
const SECRETS = ['a-known-secret-for-poolmode2-10544-Hk3'];
sm.setKnownSecrets(SECRETS);

const DAY = 86400 * 1000, WEEK = 7 * DAY, MONDAY = Date.UTC(1970, 0, 5);
const AHEAD = () => Date.now() + 10_000;
// One clock reading per test (review round 13 N5): PERIOD, OLD_WEEK, FLOOR() and keys()'s period all come from it.
let T0 = Date.now(), PERIOD = snap.periodOf(T0), OLD_WEEK = snap.periodOf(T0 - 70 * DAY);
test.beforeEach(() => { T0 = Date.now(); PERIOD = snap.periodOf(T0); OLD_WEEK = snap.periodOf(T0 - 70 * DAY); });
const lockAt = (t) => MONDAY + (Math.floor((t - MONDAY) / WEEK) + 1) * WEEK + 30 * DAY + 15 * 60 * 1000;
const FLOOR = () => lockAt(T0);
const SHORT_LOCK = () => Math.floor((Date.now() + 29.5 * DAY) / 1000) * 1000;   // at least LOCK_MIN_MS after a grant, below FLOOR
const WC = { objects: 100, bytes: 2 ** 30 }, WK = { objects: 10, bytes: 1000 }, REM = { objects: 100000, bytes: 2 ** 50 };
const GO = (over) => Object.assign({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK }, remaining: { ...REM } }, over);
const ECHO = () => ({ go: true, worstCase: { ...WC }, weeklyCost: { ...WK } });
const OWNER = 'o1/m1';
const keyOf = (n) => `${OWNER}/1/pool/${n}`;
const EXPIRED = [403, {}, '<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>'];
const DENIED = [403, {}, '<Error><Code>AccessDenied</Code></Error>'];

function keys(ctxOver) {
  const member = hpkeKeyPair(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519');
  return { member, nk, nkId: require('./backupkeys').namingKeyId(nk), dev, poolKey: crypto.randomBytes(32),
    ctx: Object.assign({ org: 'o1', member: 'm1', epoch: '1', period: PERIOD, snapshot: 's-' + crypto.randomBytes(4).toString('hex') }, ctxOver) };
}
function tree(files) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kbpool2-')));
  const root = path.join(base, 'kosmos');
  fs.mkdirSync(root, { recursive: true });
  for (const [rel, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), b); }
  return { base, root, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const text = (n, tag = '') => Buffer.from(Array.from({ length: n }, (_, i) => `line ${i}${tag} of a text file, ${i % 97} words\n`).join(''));
let tn = 0;
const newTable = async () => { tn += 1; return pt.startTable(`qo${tn}`, `qm${tn}`, bs.forEpoch({}, '1', { memberKeyId: 'ab'.repeat(16) })); };
const namesOf = (k, data) => [...bf.chunkBuffer(data)].map((p) => bf.chunkName(k.poolKey, p));
const nameOfFile = (k, w, rel) => namesOf(k, fs.readFileSync(path.join(w.root, rel)))[0];
const at = async (fn) => { const b = await fake.bucket(); try { return await fn(b); } finally { await b.close(); } };
const relay = (b, opts) => fake.coordinator(b, Object.assign({ owner: OWNER, epoch: 1 }, opts));
const spy = (real, log) => async (...a) => { log.push(a); return real(...a); };
const noUpload = async () => { throw new Error('a pool run called a weekly uploader'); };

/* kosmos#10544 c3a2 (Reaching the phase): a worst case and a weekly cost set through BOTH hooks, one pair for every
   phase, so the pass re-gate cannot put the file's default back. wc is a pair or a function of the gate's view. */
function budget(wc, weeklyCost = WK, remaining = REM) {
  let pair = null;
  return {
    poolGate: (v) => { pair = typeof wc === 'function' ? wc(v) : wc; return GO({ worstCase: { ...pair }, weeklyCost: { ...weeklyCost }, remaining: { ...remaining } }); },
    poolRegate: () => ({ go: true, worstCase: { ...pair }, weeklyCost: { ...weeklyCost } }),
  };
}
/* kosmos#10544 c3a2: pool.stored is no longer answered, so the chunks each run handed the real uploadManifest are kept
   beside its answer (a WeakMap from the answer to the spy's record); storedOf rebuilds name -> { key, lockedUntilMs }. */
const chunksOf = new WeakMap();
function storedOf(r) {
  const rec = chunksOf.get(r);
  // Every priming run completes (Reaching the phase): one that ended early would hand later runs a short table and relay.
  assert.equal(r.pool && r.pool.end, 'complete', `premise: the priming run completed (${r.pool && r.pool.because})`);
  assert.ok(rec && rec.chunks, 'premise: the run reached uploadManifest');
  const out = {};
  for (const c of rec.chunks) out[c.key.split('/pool/')[1]] = c;
  return out;
}
function take(k, w, table, c, input, deps) {
  const inp = Object.assign({ memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx, poolNamingKey: k.poolKey, root: w.root,
    pool: { table, bucket: null, deadlineMs: Date.now() + 10 * 60 * 1000 } }, input);
  const d = Object.assign({ now: Date.now, statClock: AHEAD, poolGate: () => GO(), poolRegate: ECHO, macRequest: c.macRequest, sleep: async () => {},
    uploadChunks: noUpload, uploadManifest: up.uploadManifest }, deps);
  const rec = { chunks: null };
  const realUm = d.uploadManifest;
  d.uploadManifest = (dd, bytes, opts) => { rec.chunks = opts && opts.chunks ? [...opts.chunks] : null; rec.opts = opts; rec.bytes = bytes; return realUm(dd, bytes, opts); };
  return snap.takeSnapshot(inp, d).then((r) => { chunksOf.set(r, rec); return r; });
}
/* The whole pool form for a run that sends no request (Reaching the phase): its bucket given, or it ends at step 4. */
const poolForm = (b, table) => ({ pool: { table, bucket: { prefix: `${new URL(b.base).host}/bucket/` }, deadlineMs: Date.now() + 10 * 60 * 1000 } });
/* A table primed from a first run's answer and table: every file predicted, each name PROVED with its real seal at
   lockOf(name) (the real lock when lockOf answers null). */
async function primedFrom(r1, t1, lockOf) {
  const t = await newTable();
  for (const e of r1.statEntries) t.setStat(e);
  for (const name of Object.keys(storedOf(r1))) {
    const p = (await t1.entry(name)).proved;
    await t.addSeal(name, { md5: p.md5, size: p.size, period: p.period });
    const lock = lockOf ? lockOf(name) : null;
    assert.equal(await t.prove(name, { md5: p.md5, size: p.size, lock: lock === null || lock === undefined ? p.lock : lock }), true, 'premise: proved');
  }
  return t;
}
const routes = (c) => c.routes();
/* Reaching the phase (c3a2): a run expected to reach the manifest phase asserts it before its subject. */
const reached = (r) => assert.ok(r.manifestAsks >= 1, `premise: reached the manifest phase (${r.pool.end}: ${r.pool.because})`);
/* The bucket as it stands now, to put back after an arm that stores new names (a second PUT of one would 412 and ROTATE). */
const keepOf = (b) => { const keep = new Set(b.stored.keys()); return () => { for (const key of [...b.stored.keys()]) if (!keep.has(key)) b.stored.delete(key); }; };
/* A relay that knows every name an earlier run stored (the fake keeps rows per coordinator). */
const relayK = (b, r1, opts) => relay(b, Object.assign({}, opts, { rows: Object.keys(storedOf(r1)).concat((opts && opts.rows) || []) }));
/* This tree's stat entries, from a pool run whose storeBatch is stood in for (nothing sent). */
async function statsOf(k, w) {
  const r = await take(k, w, await newTable(), { macRequest: async () => { throw new Error('no relay here'); } }, {}, {
    poolStoreBatch: async (d, t, items) => ({ ok: true, proved: new Map(items.map((x) => [x.name, { key: keyOf(x.name), lockedUntilMs: FLOOR() + DAY }])), bucketPrefix: null, remaining: null, chargeAtRemaining: null, demoted: [] }) });
  // c3a2: nothing names a bucket, so the run ends at the no-bucket check (a walk broken partway also ends weekly, with
  // another sentence).
  assert.equal(r.pool.end, 'weekly', `premise: ${r.pool.because}`);
  assert.equal(r.pool.because, snap.NO_BUCKET_WHY, 'premise: the walk finished and only the bucket was missing');
  return r.statEntries;
}
// The pool chunk PUTs (a /pool/ key); the manifest's PUTs are counted apart (c3a2).
const puts = (b) => b.seen.filter(([kind, key]) => kind === 'PUT' && key.includes('/pool/'));
const manifestPuts = (b) => b.seen.filter(([kind, key]) => kind === 'PUT' && !key.includes('/pool/'));

test('C20 end to end: run 1 stores every name once and completes with its manifest; run 2 extends the short half in the pass only', () => at(async (b) => {
  const files = { 'a/1.txt': text(30, '1'), 'a/2.txt': text(30, '2'), 'a/3.txt': text(30, '3'), 'a/4.txt': text(30, '4'), 'a/dup.txt': text(30, '1') };
  const w = tree(files);
  const k = keys();
  try {
    const t1 = await newTable(), c1 = relay(b);
    const r1 = await take(k, w, t1, c1);
    assert.ok(r1.manifestAsks >= 1, `premise: reached the manifest phase (${r1.pool.end}: ${r1.pool.because})`);
    assert.equal(r1.ok, true);
    assert.equal(r1.added.size, 0);
    assert.equal(r1.pool.end, 'complete', `${r1.pool.end}: ${r1.pool.because}`);
    assert.equal(r1.pool.fallThrough, false);
    assert.equal(r1.statEntries.length, 5);
    const distinct = [...new Set(Object.keys(files).map((p) => nameOfFile(k, w, p)))];
    assert.equal(distinct.length, 4);
    assert.deepEqual(puts(b).map(([, key]) => key).sort(), distinct.map(keyOf).sort(), 'each distinct pool name PUT once');
    const floor = FLOOR();
    assert.equal(manifestPuts(b).length, 1, 'one manifest PUT');
    const st1 = storedOf(r1);
    assert.deepEqual(Object.keys(st1).sort(), distinct.slice().sort());
    for (const n of distinct) {
      assert.equal(st1[n].key, keyOf(n));
      assert.equal(st1[n].lockedUntilMs, Date.parse(b.locks.get(keyOf(n))), 'the lock the bucket recorded');
      assert.ok(st1[n].lockedUntilMs >= floor);
    }
    // Run 2: half the names PROVED at floor - 1, the rest at their real lock; u.txt is unpredicted and short.
    const u = 'a/u.txt';
    fs.writeFileSync(path.join(w.root, u), text(30, 'u'));
    const short = new Set(distinct.slice(0, 2));
    const t2 = await primedFrom(r1, t1, (n) => (short.has(n) ? floor - 1 : null));
    const pass = [], store = [];
    // store u's object first (outside the runs), then prove it short with no stat entry
    const nu = nameOfFile(k, w, u);
    const rU = await take(k, tree({ 'a/u.txt': text(30, 'u') }), await newTable(), relay(b));
    assert.equal(rU.pool.end, 'complete', `${rU.pool.end}: ${rU.pool.because}`);
    assert.ok(storedOf(rU)[nu], 'premise: u stored');
    const stored = b.stored.get(keyOf(nu));
    await t2.addSeal(nu, { md5: crypto.createHash('md5').update(stored).digest('hex'), size: stored.length, period: PERIOD });
    await t2.prove(nu, { md5: crypto.createHash('md5').update(stored).digest('hex'), size: stored.length, lock: floor - 1 });
    const before = puts(b).length, mBefore = manifestPuts(b).length;
    const c2 = relayK(b, r1, { rows: [nu] });
    // The figure is the whole run's, through both hooks (Reaching the phase, c3a2).
    const r2 = await take(k, w, t2, c2, {}, Object.assign(budget((v) => ({ objects: v.extendNames.length + 1, bytes: 2 ** 30 })),
      { poolExtendPass: spy(px.extendPass, pass), poolStoreBatch: spy(pw.storeBatch, store) }));
    assert.ok(r2.manifestAsks >= 1, `premise: reached the manifest phase (${r2.pool.end}: ${r2.pool.because})`);
    assert.equal(r2.pool.end, 'complete', `${r2.pool.end}: ${r2.pool.because}`);
    assert.equal(puts(b).length, before, 'zero PUTs');
    assert.equal(manifestPuts(b).length, mBefore + 1, 'its manifest PUT');
    assert.equal(routes(c2).filter((r) => r === up.GRANT_ROUTE).length, 0, 'zero grants');
    const extended = c2.calls.filter(([r]) => r === up.EXTEND_ROUTE).map(([, body]) => body.names);
    assert.deepEqual(extended[0].slice().sort(), [...short].sort(), 'the pass extends each short name exactly once');
    assert.deepEqual(extended.slice(1), [[nu]], 'the unpredicted short name: one in-walk extend');
    assert.equal(pass[0][3].floorMs, floor, 'extendPass floor');
    for (const s of store) assert.equal(s[3].floorMs, floor, 'storeBatch floor');
    fs.rmSync(path.join(w.root, u));
    // Run 3: N PROVED at floor - 1 and unknown to /extend, so the pass demotes it and its file is stored again.
    const N = distinct[0];
    const t3 = await primedFrom(r1, t1, (n) => (n === N ? floor - 1 : null));
    assert.ok((await t3.entry(N)).proved.lock < floor, 'premise: N is short before run 3');
    const store3 = [];
    const c3 = relayK(b, r1, { extendForget: [N] });
    const r3 = await take(k, w, t3, c3, {}, { batchBytes: 1, poolStoreBatch: spy(pw.storeBatch, store3), poolRegate: () => ({ go: true, worstCase: { objects: 100, bytes: 2 ** 30 }, weeklyCost: { ...WK } }) });
    assert.equal(r3.pool.end, 'complete', `${r3.pool.end}: ${r3.pool.because}`);
    assert.ok(store3.length >= 2, 'premise: two storeBatch calls or more');
    for (const s of store3) assert.deepEqual(s[3].demotedBefore, new Set([N]));
    assert.equal(r3.pool.demoted, 1);
  } finally { w.done(); }
}));

test('C3 the owner: keys under o1/m1 complete; a relay answering under o1/other ends before any PUT', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, 'o') });
  const k = keys();
  try {
    const r = await take(k, w, await newTable(), relay(b));
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    const b2 = await fake.bucket();
    try {
      const r2 = await take(k, w, await newTable(), fake.coordinator(b2, { owner: 'o1/other', epoch: 1 }));
      assert.equal(r2.pool.end, 'access', `${r2.pool.end}: ${r2.pool.because}`);
      assert.match(r2.pool.because, /not under o1\/m1, this run's account/);
      assert.equal(puts(b2).length, 0);
    } finally { await b2.close(); }
  } finally { w.done(); }
}));

test('C5 the order: statOf and the gate, then the pass, then the re-gate, then pool-head and grant', () => at(async (b) => {
  const w = tree({ 'a/s.txt': text(20, 's'), 'a/c.txt': text(20, 'c'), 'a/n.txt': text(20, 'n') });
  const k = keys();
  try {
    const t1 = await newTable();
    const r1 = await take(k, tree({ 'a/s.txt': text(20, 's') }), t1, relay(b));
    const t = await primedFrom(r1, t1, () => FLOOR() - 1);
    for (const e of await statsOf(k, w)) t.setStat(e);
    const nc = nameOfFile(k, w, 'a/c.txt');
    await t.addSeal(nc, { md5: 'c'.repeat(32), size: 5000, period: PERIOD });   // a CANDIDATE: asks the pool-head route
    const log = [];
    const realStat = t.statOf;
    t.statOf = (p) => { log.push('statOf'); return realStat.call(t, p); };
    const c = relayK(b, r1, { after: (route) => log.push(route) });
    const r = await take(k, w, t, c, {}, { poolGate: () => { log.push('gate'); return GO(); }, poolRegate: () => { log.push('regate'); return ECHO(); } });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    const i = (x) => log.indexOf(x);
    assert.ok(i('statOf') >= 0 && i('statOf') < i('gate'));
    assert.ok(i('gate') < i(up.EXTEND_ROUTE), 'the gate before the first /extend');
    const firstWalk = Math.min(...[i(up.POOL_HEAD_ROUTE), i(up.GRANT_ROUTE)].filter((x) => x >= 0));
    const lastPassExtend = log.slice(0, firstWalk).lastIndexOf(up.EXTEND_ROUTE);
    assert.ok(Number.isFinite(firstWalk), 'premise: the walk sent a pool-head or a grant');
    assert.ok(lastPassExtend >= 0, 'premise: the pass sent an /extend before the walk');
    assert.ok(lastPassExtend < i('regate') && i('regate') < firstWalk, 'the re-gate after the pass and before the walk');
  } finally { w.done(); }
}));

test('C8 the pass is charged before it is sent: one below the short count ends budget; a 503 keeps 500 of 600', () => at(async (b) => {
  const files = {};
  for (let i = 0; i < 600; i++) files[`s/${i}.txt`] = Buffer.from(`short file ${i} ${'x'.repeat(40)}\n`);
  files['s/lapsed.txt'] = Buffer.from('a lapsed one\n');
  const w = tree(files);
  const k = keys();
  try {
    const st = await statsOf(k, w);
    const t = await newTable();
    for (const e of st) t.setStat(e);
    const names = [...new Set(st.map((e) => e.names[0]))];
    const lapsed = st.find((e) => e.path === 's/lapsed.txt').names[0];
    for (const n of names) {
      await t.addSeal(n, { md5: 'd'.repeat(32), size: 5000, period: PERIOD });
      await t.prove(n, { md5: 'd'.repeat(32), size: 5000, lock: n === lapsed ? Date.now() - DAY : Date.now() + 2 * DAY });
    }
    // worstCase one below the short count: budget, zero /extend requests.
    const c1 = relay(b);
    const r1 = await take(k, w, t, c1, {}, { poolGate: (v) => GO({ worstCase: { objects: v.extendNames.length - 1, bytes: 2 ** 30 } }) });
    assert.equal(r1.pool.end, 'budget');
    assert.equal(routes(c1).filter((r) => r === up.EXTEND_ROUTE).length, 0);
    // At exactly the count, and a 503 on the first /extend: 500 charged, 100 refunded.
    let view = null;
    const c2 = relay(b, { extendRefuseSeq: [{ ok: false, status: 503, because: 'busy' }] });
    const r2 = await take(k, w, t, c2, {}, { poolGate: (v) => { view = v; return GO({ worstCase: { objects: v.extendNames.length, bytes: 2 ** 30 }, remaining: { objects: 100000, bytes: 2 ** 50 } }); } });
    assert.equal(view.extendNames.length, 601, 'premise: 601 short names (600 and the lapsed one)');
    assert.equal(r2.pool.end, 'weekly', `${r2.pool.end}: ${r2.pool.because}`);
    assert.equal(r2.pool.charge.objects, 500);
    const sent = c2.calls.filter(([r]) => r === up.EXTEND_ROUTE).map(([, body]) => body.names).flat();
    assert.deepEqual(sent, view.extendNames.slice(0, 500), 'the view\'s extendNames are what the pass sends, in order');
    assert.ok(view.extendNames.includes(lapsed), 'the lapsed PROVED name is sent');
    assert.ok(!view.predictions.some((row) => row.shortNames.includes(lapsed)), 'and no row\'s shortNames holds it');
    // Charged BEFORE it is sent: a pass that throws mid-flight leaves the whole pre-charge on the answer.
    const r3 = await take(k, w, t, relay(b), {}, { poolGate: (v) => GO({ worstCase: { objects: v.extendNames.length, bytes: 2 ** 30 } }), poolExtendPass: async () => { throw new Error('lost mid-pass'); } });
    assert.equal(r3.pool.end, 'threw');
    assert.equal(r3.pool.charge.objects, 601, 'the pre-charge stands when the pass never answered');
    // D16 through takeSnapshot (review round 7 W2): the pass gets the gate's weeklyCost, so after the first 500 the
    // relay's figure, one short of the next 101 and the weekly fallback, stops it: one /extend, end budget.
    const wk = { objects: 10, bytes: 0 };
    const c4 = relay(b, { extendRemaining: { objects: wk.objects + 101 - 1, bytes: 2 ** 40 } });
    const r4 = await take(k, w, t, c4, {}, { poolGate: (v) => GO({ worstCase: { objects: v.extendNames.length + 1000, bytes: 2 ** 40 }, weeklyCost: { ...wk }, remaining: { objects: 100000, bytes: 2 ** 50 } }) });
    assert.equal(r4.pool.end, 'budget', `${r4.pool.end}: ${r4.pool.because}`);
    assert.equal(routes(c4).filter((r) => r === up.EXTEND_ROUTE).length, 1);
  } finally { w.done(); }
}));

test('C9 shortNamesOf against a literal list, and the real pass sends exactly that', () => at(async (b) => {
  const t = await newTable();
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const [A, B, C, D, E] = ['A', 'B', 'C', 'D', 'E'].map(h);
  const floor = FLOOR();
  for (const [n, lock] of [[A, floor - 1], [B, floor], [C, Date.now() - DAY]]) {
    await t.addSeal(n, { md5: 'e'.repeat(32), size: 5000, period: PERIOD });
    await t.prove(n, { md5: 'e'.repeat(32), size: 5000, lock });
  }
  await t.addSeal(D, { md5: 'e'.repeat(32), size: 5000, period: PERIOD });
  assert.deepEqual(await px.shortNamesOf(t, [A, B, C, D, E, A], floor), [A, C]);
  const c = relay(b, { rows: [A, C] });
  await px.extendPass({ macRequest: c.macRequest, now: Date.now }, t, [A, B, C, D, E, A], { owner: OWNER, epoch: '1', floorMs: floor, bucket: null });
  assert.deepEqual(c.calls.filter(([r]) => r === up.EXTEND_ROUTE).map(([, body]) => body.names), [[A, C]]);
}));

test('C10 the bucket: the pass fixes X and a grant under Y is moved; a second grant under another bucket too', () => at(async (b) => {
  const w = tree({ 'a/s.txt': text(20, 's'), 'a/n.txt': text(20, 'n') });
  const k = keys();
  try {
    const t1 = await newTable();
    const r1 = await take(k, tree({ 'a/s.txt': text(20, 's') }), t1, relay(b));
    const stW = await statsOf(k, w);
    const mk = async () => { const t = await primedFrom(r1, t1, () => FLOOR() - 1); for (const e of stW) if (e.path === 'a/s.txt') t.setStat(e); return t; };
    const cX = relayK(b, r1, { extendBucket2: true });
    const r = await take(k, w, await mk(), cX);
    assert.equal(routes(cX)[0], up.EXTEND_ROUTE, 'premise: the pass\'s /extend names X first');
    assert.equal(r.pool.end, 'moved', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(r.pool.moved, 'bucket');
    const back = keepOf(b);
    // The manifest grant names bucket2 as well, or the manifest would be otherBucket and the control end moved (c3a2).
    const rc = await take(k, w, await mk(), relayK(b, r1, { extendBucket2: true, grantBucket: 'bucket2', manifestBucket: 'bucket2' }));
    reached(rc); assert.equal(rc.pool.end, 'complete', `CONTROL: ${rc.pool.because}`);
    // A GIVEN pool bucket reaches the pass and storeBatch (review round 9 W1): input.pool.bucket is this relay's
    // <host>/bucket/, so an /extend under /bucket2/ is moved, and with no short names a grant under /bucket2/ is too.
    const X = { prefix: `${new URL(b.base).host}/bucket/` };
    const withX = async (t) => ({ pool: { table: t, bucket: X, deadlineMs: Date.now() + 10 * 60 * 1000 } });
    back();
    const cP = relayK(b, r1, { extendBucket2: true });
    const rP = await take(k, w, null, cP, await withX(await mk()));
    assert.equal(routes(cP)[0], up.EXTEND_ROUTE, 'premise: the pass asked /extend');
    assert.equal(rP.pool.end, 'moved', `${rP.pool.end}: ${rP.pool.because}`);
    assert.equal(rP.pool.moved, 'bucket');
    const rPc = await take(k, w, null, relayK(b, r1), await withX(await mk()));
    reached(rPc); assert.equal(rPc.pool.end, 'complete', `CONTROL: the pass and a grant under the given bucket go on: ${rPc.pool.because}`);
    back();
    const u = tree({ 'a/u.txt': text(20, 'u') });
    try {
      const cG = relay(b, { grantBucket: 'bucket2' });
      const rG = await take(k, u, null, cG, await withX(await newTable()));
      assert.equal(routes(cG).includes(up.EXTEND_ROUTE), false, 'premise: no short names, no /extend');
      assert.equal(rG.pool.end, 'moved', `${rG.pool.end}: ${rG.pool.because}`);
      assert.equal(rG.pool.moved, 'bucket');
      const rGc = await take(k, u, null, relay(b), await withX(await newTable()));
      reached(rGc); assert.equal(rGc.pool.end, 'complete', `CONTROL: a grant under the given bucket goes on: ${rGc.pool.because}`);
    } finally { u.done(); back(); }
    // Two batches, no pool bucket and nothing to extend: batch 2's grant under /bucket2/ is moved.
    const v = tree({ 'a/x.txt': text(20, 'x'), 'a/y.txt': text(20, 'y') });
    const c2 = relay(b, { altBucket: true });
    const calls = [];
    const r2 = await take(k, v, await newTable(), c2, {}, { batchBytes: 1, poolStoreBatch: async (...a) => { calls.push(routes(c2).length); return pw.storeBatch(...a); } });
    v.done();
    assert.equal(routes(c2).filter((x) => x === up.GRANT_ROUTE).length, 2);
    assert.equal(calls[1], 1, 'premise: batch 1 made exactly one grant');
    assert.equal(r2.pool.end, 'moved', `${r2.pool.end}: ${r2.pool.because}`);
    assert.equal(r2.pool.moved, 'bucket');
  } finally { w.done(); }
}));

test('C13 a re-gate worst case below the charge plus the first group ends budget with no PUT; an echo goes on', () => at(async (b) => {
  const w = tree({ 'a/n.txt': text(20, 'n') });
  const k = keys();
  try {
    const before = puts(b).length;
    const r = await take(k, w, await newTable(), relay(b), {}, { poolRegate: () => ({ go: true, worstCase: { objects: 0, bytes: 0 }, weeklyCost: { ...WK } }) });
    assert.equal(r.pool.end, 'budget', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(puts(b).length, before);
    const rc = await take(k, w, await newTable(), relay(b));
    reached(rc); assert.equal(rc.pool.end, 'complete', 'CONTROL');
  } finally { w.done(); }
}));

test('C14 walk demotion: a kept-stat edit and a skipped row are demoted before their batch; an exact walk is not', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, '1'), 'a/2.txt': text(20, '2'), 'a/3.txt': text(20, '3') });
  const k = keys();
  try {
    const t1 = await newTable();
    const r1 = await take(k, w, t1, relay(b));
    const t = await primedFrom(r1, t1);
    const e1 = t.statOf('a/1.txt');
    const cK = relayK(b, r1);
    t.setStat(Object.assign({}, e1, { names: [crypto.createHash('sha256').update('o').digest('hex')] }));   // (a) other names
    const e2 = t.statOf('a/2.txt');
    t.setStat({ path: e2.path, size: e2.size, mtimeNs: e2.mtimeNs, ctimeNs: e2.ctimeNs, ino: e2.ino, scanKey: e2.scanKey, skipped: true });   // (b)
    const log = [];
    const store = [];
    // Every name is PROVED at its real lock, so nothing names a bucket: it is given (c3a2, Reaching the phase).
    const r = await take(k, w, null, cK, poolForm(b, t), { batchBytes: 1,
      poolStoreBatch: async (...a) => { log.push(['store', a[2].map((x) => x.name), a[4] && a[4].charge]); store.push(a); return pw.storeBatch(...a); },
      poolRegate: (v) => { log.push(['regate', v.phase, v.demoted.map((d) => [d.path, d.kind]), v.remaining]); return ECHO(); } });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    const n1 = nameOfFile(k, w, 'a/1.txt'), n2 = nameOfFile(k, w, 'a/2.txt');
    const iR1 = log.findIndex((x) => x[0] === 'regate' && x[2].some((d) => d[0] === 'a/1.txt'));
    const iS1 = log.findIndex((x) => x[0] === 'store' && x[1].includes(n1));
    assert.ok(iR1 >= 0 && iR1 < iS1, '(a) the re-gate before the batch holding the differing name');
    assert.equal(log[iR1][1], 'walk');
    const iR2 = log.findIndex((x) => x[0] === 'regate' && x[2].some((d) => d[0] === 'a/2.txt'));
    assert.ok(iR2 >= 0 && iR2 < log.findIndex((x) => x[0] === 'store' && x[1].includes(n2)), '(b) a skipped row now stored is demoted');
    assert.ok(!log.some((x) => x[0] === 'regate' && x[2].some((d) => d[0] === 'a/3.txt')), '(c) CONTROL: an exact walk is not demoted');
  } finally { w.done(); }
}));

test('C14 (d) a known-secrets reload between prediction and walk: no masked change demotes nothing, a masked string demotes', () => at(async (b) => {
  const secret = 'masked-later-Qz81-secret-value';
  const w = tree({ 'a/plain.txt': text(20, 'p'), 'a/holds.txt': Buffer.from(`a line that holds ${secret} inside it\n`) });
  const k = keys();
  try {
    const t1 = await newTable();
    const r1 = await take(k, w, t1, relay(b));
    // Each arm gets a FRESH primed table (c3a2): arm a now completes and writes its stat entries (under the reloaded
    // set's tag) into its table, so arm c would predict nothing on a reused one. Nothing names a bucket: it is given.
    const run = async (newSet) => {
      const seen = [];
      const t = await primedFrom(r1, t1);
      const r = await take(k, w, null, relayK(b, r1), poolForm(b, t), {
        poolGate: () => { sm.setKnownSecrets(newSet); return GO(); },
        poolRegate: (v) => { seen.push(...v.demoted.filter((d) => d.kind === 'names').map((d) => d.path)); return ECHO(); } });
      sm.setKnownSecrets(SECRETS);
      return { r, seen };
    };
    const a = await run(SECRETS.concat(['an-unrelated-secret-Pw9-not-in-any-file']));
    reached(a.r); assert.equal(a.r.pool.end, 'complete', `${a.r.pool.end}: ${a.r.pool.because}`);
    assert.deepEqual(a.seen, [], 'no masked byte changed: nothing demoted');
    const c = await run(SECRETS.concat([secret]));
    assert.deepEqual(c.seen, ['a/holds.txt'], 'the file now masked is demoted');
  } finally { sm.setKnownSecrets(SECRETS); w.done(); }
}));

test('C14 (e) (f) (g) (h) (i) (k) the walk re-gate: the last full figure, a raised weekly cost, its answers, a raise', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, '1'), 'a/2.txt': text(20, '2'), 'a/3.txt': text(20, '3') });
  const k = keys();
  try {
    const t1 = await newTable();
    const r1 = await take(k, tree({ 'a/1.txt': text(20, '1'), 'a/2.txt': text(20, '2') }), t1, relay(b));
    // (e) w2 walks 0.txt (new: its batch is granted and answers R), then 1.txt (PROVED past the floor: its batch asks
    // nothing and answers no figure), then 3.txt, whose stat entry names another name: demoted before its batch.
    const mk = async () => {
      const t = await primedFrom(r1, t1);
      t.setStat(Object.assign({}, st3.find((e) => e.path === 'a/3.txt'), { names: [crypto.createHash('sha256').update('z').digest('hex')] }));
      for (const e of st3) if (e.path === 'a/0.txt') t.setStat(e);
      return t;
    };
    const R = { objects: 900, bytes: 2 ** 40 };
    const w2 = tree({ 'a/0.txt': text(20, '0'), 'a/1.txt': text(20, '1'), 'a/3.txt': text(20, '3') });
    const st3 = await statsOf(k, w2);
    const reset = keepOf(b);
    const t2 = await mk();
    const seen = [];
    const rE = await take(k, w2, t2, relayK(b, r1, { remainingSeq: [R] }), {}, { batchBytes: 1, poolRegate: (v) => { seen.push(v); return ECHO(); } });
    reached(rE); assert.equal(rE.pool.end, 'complete', `${rE.pool.end}: ${rE.pool.because}`);
    const walk = seen.filter((v) => v.phase === 'walk');
    assert.equal(walk.length, 1);
    assert.deepEqual(walk[0].remaining, R, '(e) the last full figure, not the free batch\'s null');
    reset();
    // (f) a walk re-gate raising weeklyCost above the last remaining ends budget with no grant for that batch.
    const c3 = relayK(b, r1, { remainingSeq: [R] });
    const rF = await take(k, w2, await mk(), c3, {}, { batchBytes: 1, poolRegate: (v) => (v.phase === 'walk' ? { go: true, worstCase: { ...WC }, weeklyCost: { objects: R.objects + 1, bytes: 1000 } } : ECHO()) });
    assert.equal(rF.pool.end, 'budget');
    assert.equal(routes(c3).filter((r) => r === up.GRANT_ROUTE).length, 1, '(f) only batch 1\'s grant');
    reset();
    // (f2) weeklyCost equal to the last remaining and worstCase above the charge: budget, though lowLeft alone passes it.
    const c3b = relayK(b, r1, { remainingSeq: [R] });
    const rF2 = await take(k, w2, await mk(), c3b, {}, { batchBytes: 1, poolRegate: (v) => (v.phase === 'walk' ? { go: true, worstCase: { ...WC }, weeklyCost: { objects: R.objects, bytes: 1000 } } : ECHO()) });
    assert.equal(rF2.pool.end, 'budget', `${rF2.pool.end}: ${rF2.pool.because}`);
    assert.equal(routes(c3b).filter((r) => r === up.GRANT_ROUTE).length, 1, '(f2) only batch 1\'s grant');
    reset();
    // (g) go false, (h) a throw: regate; (i) a worst case below the charge plus the next group: budget. No grant for that batch.
    for (const [label, ans, end] of [['g', { go: false }, 'regate'], ['h', null, 'regate'], ['i', { go: true, worstCase: { objects: 1, bytes: 2 ** 30 }, weeklyCost: { ...WK } }, 'budget']]) {
      const c = relayK(b, r1, { remainingSeq: [R] });
      const r = await take(k, w2, await mk(), c, {}, { batchBytes: 1, poolRegate: (v) => { if (v.phase !== 'walk') return ECHO(); if (!ans) throw new Error('x'); return ans; } });
      assert.equal(r.pool.end, end, label);
      assert.equal(routes(c).filter((x) => x === up.GRANT_ROUTE).length, 1, `${label}: no grant for the demoted file's batch`);
      reset();
    }
    // (k) a raise: the gate's worstCase covers only batch 1; the walk re-gate raises it to cover file 3: complete.
    const small = { objects: 1, bytes: 2 ** 30 };
    const rK = await take(k, w2, await mk(), relayK(b, r1, { remainingSeq: [R] }), {}, { batchBytes: 1, poolGate: () => GO({ worstCase: { ...small } }),
      poolRegate: (v) => ({ go: true, worstCase: v.phase === 'walk' ? { objects: 2, bytes: 2 ** 30 } : { ...small }, weeklyCost: { ...WK } }) });
    reached(rK); assert.equal(rK.pool.end, 'complete', `(k) ${rK.pool.because}`);
    reset();
    const rK2 = await take(k, w2, await mk(), relayK(b, r1, { remainingSeq: [R] }), {}, { batchBytes: 1, poolGate: () => GO({ worstCase: { ...small } }),
      poolRegate: () => ({ go: true, worstCase: { ...small }, weeklyCost: { ...WK } }) });
    assert.equal(rK2.pool.end, 'budget', '(k) CONTROL: the old worst case');
    w2.done();
  } finally { w.done(); }
}));

test('C14 (j) the charge a figure was read at is storeBatch\'s; (l) the gate figure alone judges a raise before any grant', () => at(async (b) => {
  const k = keys();
  const reset0 = keepOf(b);
  // (j): batch 1 is a new name PUT short (grantLockMs), so its trailing extend follows its grant and answers no remaining.
  const w = tree({ 'a/0.txt': text(20, '0'), 'a/3.txt': text(20, '3') });
  try {
    const n0 = nameOfFile(k, w, 'a/0.txt');
    const st = await statsOf(k, w);
    const mk = async () => { const t = await newTable(); t.setStat(Object.assign({}, st.find((e) => e.path === 'a/3.txt'), { names: [crypto.createHash('sha256').update('j').digest('hex')] })); return t; };
    const R = { objects: 900, bytes: 2 ** 40 };
    const c = relay(b, { remainingSeq: [R], extendRemaining: 'none', grantLockMs: (n) => (n === n0 ? SHORT_LOCK() : null) });
    const seen = [];
    const store = [];
    const r = await take(k, w, await mk(), c, {}, { batchBytes: 1, poolStoreBatch: async (...a) => { const x = await pw.storeBatch(...a); store.push({ ...a[4].charge }); return x; },
      poolRegate: (v) => { seen.push(v); return ECHO(); } });
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    const rs = routes(c);
    assert.ok(rs.indexOf(up.EXTEND_ROUTE) > rs.indexOf(up.GRANT_ROUTE), 'premise: the extend follows the grant');
    const walk = seen.find((v) => v.phase === 'walk');
    assert.deepEqual(walk.remaining, R);
    assert.notDeepEqual(walk.chargeAtRemaining, store[0], 'premise: the extend charged after the grant');
    assert.equal(walk.chargeAtRemaining.objects, store[0].objects - 1, 'the charge right after the grant, not after the extend');
  } finally { w.done(); }
  reset0();
  // (l): every name new, no pass figure: the gate's G alone judges a walk re-gate's raise before batch 1.
  const v = tree({ 'a/3.txt': text(20, '3'), 'a/4.txt': text(20, '4') });
  try {
    const st = await statsOf(k, v);
    const mk = async () => { const t = await newTable(); t.setStat(Object.assign({}, st.find((e) => e.path === 'a/3.txt'), { names: [crypto.createHash('sha256').update('l').digest('hex')] })); return t; };
    const G = { objects: 200, bytes: 2 ** 40 };
    const reset = keepOf(b);
    const c = relay(b);
    const r = await take(k, v, await mk(), c, {}, { batchBytes: 1, poolGate: () => GO({ remaining: { ...G } }), poolRegate: (x) => (x.phase === 'walk' ? { go: true, worstCase: { objects: 200, bytes: 2 ** 30 }, weeklyCost: { ...WK } } : ECHO()) });
    assert.equal(r.pool.end, 'budget');
    assert.equal(routes(c).filter((x) => x === up.GRANT_ROUTE).length, 0);
    reset();
    const c2 = relay(b);
    const r2 = await take(k, v, await mk(), c2, {}, { batchBytes: 1, poolGate: () => GO({ remaining: { ...G } }), poolRegate: (x) => (x.phase === 'walk' ? { go: true, worstCase: { objects: 150, bytes: 2 ** 30 }, weeklyCost: { ...WK } } : ECHO()) });
    reached(r2); assert.equal(r2.pool.end, 'complete', `CONTROL: ${r2.pool.because}`);
  } finally { v.done(); }
}));

test('C15 memory: a 32 MiB file\'s items hold copies, not the file buffer; a seal opens to its piece, twice', () => {
  const child = `
    process.env.AGENT_WORKFORCE_DATA = ${JSON.stringify(SANDBOX)};
    const crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path');
    const E = ${JSON.stringify(__dirname)};
    const bs = require(path.join(E, 'backupstate')), pt = require(path.join(E, 'backuppooltable')), bf = require(path.join(E, 'backupformat'));
    const { hpkeKeyPair } = require(path.join(E, 'hpke')), sm = require(path.join(E, 'secretmask')), snap = require(path.join(E, 'backupsnapshot'));
    sm.setKnownSecrets(['a-known-secret-for-the-child-Jx']);
    (async () => {
      const base = fs.mkdtempSync(path.join(${JSON.stringify(SANDBOX)}, 'kbpool15-')), root = path.join(base, 'kosmos');   // the parent's test.after removes it
      fs.mkdirSync(path.join(root, 'a'), { recursive: true });
      const buf = crypto.randomBytes(32 * 1024 * 1024); for (const i of [10, 333, 4097]) buf[i] = 0;   // NULs in the first 8 KiB, not UTF-16: looksLikeText is false
      fs.writeFileSync(path.join(root, 'a', 'big.bin'), buf);
      const member = hpkeKeyPair(), nk = crypto.randomBytes(32), dev = crypto.generateKeyPairSync('ed25519'), poolKey = crypto.randomBytes(32);
      const ctx = { org: 'o1', member: 'm1', epoch: '1', period: snap.periodOf(Date.now()), snapshot: 's1' };
      const table = await pt.startTable('c15', 'c15', bs.forEpoch({}, '1', { memberKeyId: 'ab'.repeat(16) }));
      let kept = null, items = 0, opened = 0;
      global.gc(); const base0 = process.memoryUsage().arrayBuffers;
      const r = await snap.takeSnapshot({ memberPk: member.pk, namingKey: nk, namingKeyId: require(path.join(E, 'backupkeys')).namingKeyId(nk), deviceKey: dev.privateKey, ctx, poolNamingKey: poolKey, root,
        pool: { table, bucket: { prefix: 'h/bucket/' }, deadlineMs: Date.now() + 600000 } }, { macRequest: async () => ({ ok: false, status: 503 }), now: Date.now,
        // c3a2: the manifest phase stood in for (the stub storeBatch names no bucket, so the given one is the run's).
        uploadManifest: async (d) => { d.onManifestAsk(); return { ok: true, key: 'o1/m1/1/' + ctx.period + '/manifest-c15' }; },
        poolSendList: async () => ({ ok: true, complete: true, recorded: 0 }), statClock: () => Date.now() + 10000, batchBytes: 1024 * 1024, maxFile: 64 * 1024 * 1024,
        scanFile: (p, b) => ({ action: 'store', data: b }),
        poolGate: () => ({ go: true, worstCase: { objects: 1000, bytes: 2 ** 40 }, weeklyCost: { objects: 1, bytes: 1 }, remaining: { objects: 100000, bytes: 2 ** 50 } }),
        poolRegate: () => ({ go: true, worstCase: { objects: 1000, bytes: 2 ** 40 }, weeklyCost: { objects: 1, bytes: 1 } }),
        poolStoreBatch: async (d, t, list) => {
          items += list.length;
          if (!kept) {
            kept = list;
            for (let i = 0; i < 2; i++) { const o = list[0].seal(); const got = bf.openVerifiedChunk(member.sk, poolKey, list[0].name, o); if (got) opened += 1; }
          }
          return { ok: true, proved: new Map(list.map((x) => [x.name, { key: 'o1/m1/1/pool/' + x.name, lockedUntilMs: Date.now() + 38 * 86400000 }])), bucketPrefix: null, remaining: null, chargeAtRemaining: null, demoted: [] };
        } });
      global.gc(); await new Promise((res) => setTimeout(res, 50)); global.gc();
      const extra = process.memoryUsage().arrayBuffers - base0;
      console.log(JSON.stringify({ end: r.pool.end, because: r.pool.because, manifestAsks: r.manifestAsks, entries: (r.statEntries || []).length, items, kept: kept ? kept.length : 0, opened, extraMiB: extra / 1048576 }));
      fs.rmSync(base, { recursive: true, force: true });
    })();`;
  const out = JSON.parse(execFileSync(process.execPath, ['--expose-gc', '-e', child], { encoding: 'utf8', timeout: 120000 }).trim().split('\n').pop());
  assert.equal(out.manifestAsks, 1, `premise: reached the manifest phase (${out.end}: ${out.because})`);
  assert.equal(out.end, 'complete', out.because);
  assert.equal(out.entries, 1, 'premise: the file\'s stat entry is written');
  assert.ok(out.items >= 8, `premise: at least eight items (${out.items})`);
  assert.equal(out.opened, 2, 'a seal opens under its pool name, twice');
  assert.ok(out.extraMiB < 8, `the kept batch holds copies only (${out.extraMiB.toFixed(1)} MiB)`);
});

test('C19 demotedBefore seeds demotedOnce: one /extend with it, two without; a repeated piece is one item', () => at(async (b) => {
  const obj = crypto.randomBytes(up.MIN_OBJECT + 7);
  const N = crypto.createHash('sha256').update('N19').digest('hex');
  const md5 = crypto.createHash('md5').update(obj).digest('hex');
  const ctx = { owner: OWNER, epoch: '1', period: PERIOD, floorMs: FLOOR() };
  const runOf = () => ({ charge: { objects: 0, bytes: 0 }, worstCase: { objects: 1000, bytes: 2 ** 40 }, weeklyCost: { objects: 10, bytes: 0 } });
  const go = async (demotedBefore) => {
    const t = await newTable();
    b.stored.set(keyOf(N), obj);
    await t.addSeal(N, { md5, size: obj.length, period: OLD_WEEK });
    const c = relay(b, { rows: [N], extendForget: [N] });
    const r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, t, [{ name: N, seal: () => obj }], Object.assign({}, ctx, demotedBefore ? { demotedBefore } : {}), runOf());
    const heads = c.calls.filter(([x]) => x === up.POOL_HEAD_ROUTE);
    return { r, extends: c.calls.filter(([x]) => x === up.EXTEND_ROUTE).length, heads: heads.length };
  };
  const a = await go(new Set([N]));
  assert.ok(a.heads >= 1, 'premise: the pool-head answer proves N');
  assert.equal(a.r.end, 'access', a.r.because);
  assert.equal(a.extends, 1);
  const bb = await go(null);
  assert.equal(bb.r.end, 'access');
  assert.equal(bb.extends, 2);
  // a repeated piece across two files is one item in one batch (D10)
  const w = tree({ 'a/1.txt': text(20, 'r'), 'a/2.txt': text(20, 'r') });
  try {
    const calls = [];
    const r = await take(keys(), w, await newTable(), relay(b), {}, { poolStoreBatch: spy(pw.storeBatch, calls) });
    reached(r); assert.equal(r.pool.end, 'complete');
    assert.equal(calls.length, 1);
    assert.equal(calls[0][2].length, 1);
  } finally { w.done(); }
}));

test('C27 storeBatch\'s c2a round 9 arms: a refused regrant gives its charge back; a retry past the deadline regrants without a sleep', () => at(async (b) => {
  const obj = crypto.randomBytes(up.MIN_OBJECT + 11);
  const N = crypto.createHash('sha256').update('N27').digest('hex');
  const ctx = { owner: OWNER, epoch: '1', period: PERIOD, floorMs: FLOOR() };
  const runOf = () => ({ charge: { objects: 0, bytes: 0 }, worstCase: { objects: 1000, bytes: 2 ** 40 }, weeklyCost: { objects: 10, bytes: 0 } });
  // (i) the first PUT expired, the regrant refused before it was sent: the charge is as before the regrant.
  let t = await newTable();
  const c = relay(b);
  let grants = 0;
  const mac = async (m, route, body) => { if (route === up.GRANT_ROUTE && ++grants === 2) return { ok: false, notSent: true, because: 'not connected' }; return c.macRequest(m, route, body); };
  b.script.set(`PUT ${keyOf(N)}`, [EXPIRED]);
  let run = runOf();
  let r = await pw.storeBatch({ macRequest: mac, sleep: async () => {} }, t, [{ name: N, seal: () => obj }], ctx, run);
  assert.equal(r.ok, false);
  assert.deepEqual(run.charge, { objects: 1, bytes: obj.length }, 'the regrant\'s charge given back');
  // (ii) the PUT sent before its deadline, the clock moved past it in flight, the answer a retry: a regrant, no sleep.
  t = await newTable();
  const N2 = crypto.createHash('sha256').update('N27b').digest('hex');
  const c2 = relay(b);
  let shift = 0, sleeps = 0, putsBefore = null;
  b.script.set(`PUT ${keyOf(N2)}`, [[503, {}, '<Error><Code>SlowDown</Code></Error>']]);
  const fetchFn = async (url, init) => { if (init && init.method === 'PUT' && String(url).includes(N2)) shift = 20 * 60 * 1000; return fetch(url, init); };
  const mac2 = async (m, route, body) => { if (route === up.GRANT_ROUTE && putsBefore === null && c2.calls.length) putsBefore = puts(b).filter(([, k]) => k === keyOf(N2)).length; return c2.macRequest(m, route, body); };
  run = runOf();
  r = await pw.storeBatch({ macRequest: mac2, fetch: fetchFn, now: () => Date.now() + shift, sleep: async () => { sleeps += 1; } }, t, [{ name: N2, seal: () => obj }], ctx, run);
  assert.equal(putsBefore, 1, 'one PUT before the regrant');
  assert.ok(routes(c2).filter((x) => x === up.GRANT_ROUTE).length >= 2, 'a regrant asked');
  assert.equal(sleeps, 0);
}));

test('C29 the pass figure: one below weeklyCost ends budget; an all-free tree at equality passes the walk to the manifest charge', () => at(async (b) => {
  const w = tree({ 'a/s.txt': text(20, 's'), 'a/f.txt': text(20, 'f') });
  const k = keys();
  try {
    const t1 = await newTable();
    const r1 = await take(k, w, t1, relay(b));
    const ns = nameOfFile(k, w, 'a/s.txt');
    const mk = () => primedFrom(r1, t1, (n) => (n === ns ? Date.now() + 2 * DAY : null));
    for (const field of ['objects', 'bytes']) {
      const rem = { objects: 1000, bytes: 2 ** 40 };
      rem[field] = WK[field] - 1;
      const c = relayK(b, r1, { extendRemaining: rem });
      const r = await take(k, w, await mk(), c);
      assert.equal(r.pool.end, 'budget', field);
      assert.equal(routes(c).filter((x) => x === up.GRANT_ROUTE).length, 0);
    }
    const c = relayK(b, r1, { extendRemaining: { ...WK } });
    const r = await take(k, w, await mk(), c, {}, { poolGate: () => GO({ worstCase: { objects: 1, bytes: 0 } }), poolRegate: () => ({ go: true, worstCase: { objects: 1, bytes: 0 }, weeklyCost: { ...WK } }) });
    // c3a2: the walk passed at equality and the run now reaches the manifest's charge, where D3's 0 + 8 x size > 0 ends
    // it (worstCase.bytes 0 holds the pass at equality); the sentence says the walk passed, nothing was asked.
    assert.equal(r.pool.end, 'budget', `CONTROL: ${r.pool.because}`);
    assert.equal(r.pool.because, snap.MANIFEST_BYTES_WHY, 'CONTROL: the walk passed; the manifest charge ended it');
    assert.equal(r.manifestAsks, 0);
    // The null arm (the trace in the plan): the pass carries no figure; the gate's G and a zero charge judge the re-gate.
    const S = 1, W = { ...WK }, G = { objects: W.objects + S, bytes: W.bytes };
    for (const [label, over] of [['worst objects', { worstCase: { objects: S + 1, bytes: 0 } }], ['weekly objects', { weeklyCost: { objects: W.objects + 1, bytes: W.bytes } }],
      ['worst bytes', { worstCase: { objects: S, bytes: 1 } }], ['weekly bytes', { weeklyCost: { objects: W.objects, bytes: W.bytes + 1 } }], ['CONTROL', {}]]) {
      const cn = relayK(b, r1, { extendRemaining: 'none' });
      const store = [];
      const rn = await take(k, w, await mk(), cn, {}, { poolGate: () => GO({ worstCase: { objects: S, bytes: 0 }, weeklyCost: { ...W }, remaining: { ...G } }),
        poolRegate: () => Object.assign({ go: true, worstCase: { objects: S, bytes: 0 }, weeklyCost: { ...W } }, over), poolStoreBatch: spy(pw.storeBatch, store) });
      assert.equal(routes(cn).filter((x) => x === up.EXTEND_ROUTE).length, 1, `${label}: premise, one /extend`);
      if (label === 'CONTROL') {
        assert.equal(rn.pool.end, 'budget', `${rn.pool.end}: ${rn.pool.because}`);
        assert.equal(rn.pool.because, snap.MANIFEST_BYTES_WHY, 'CONTROL: the walk passed; the manifest charge ended it');
        assert.equal(rn.manifestAsks, 0);
        assert.ok(store.length >= 1);
      } else { assert.equal(rn.pool.end, 'budget', label); assert.equal(store.length, 0, label); }
    }
  } finally { w.done(); }
}));

test('C29 D16: the pass stops between batches when the next would leave too little; the 403 rule comes first', () => at(async (b) => {
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  // A table in memory, as the c1 extend tests use (engine/backuppoolextend-10544.test.js): every name PROVED short.
  const mkTable = (n) => {
    const names = [], map = new Map();
    for (let i = 0; i < n; i++) { const x = h(`d16 ${n} ${i}`); names.push(x); map.set(x, { proved: { md5: 'f'.repeat(32), size: 5000, lock: Date.now() + 2 * DAY }, seals: [] }); }
    const t = { names: map, demote: async (x) => { const e = map.get(x); if (!e || !e.proved) return false; e.proved = null; return true; }, prove: async (x, p) => { map.get(x).proved = p; return true; } };
    return { t, names };
  };
  const wk = { objects: 10, bytes: 1000 };
  let t, names;
  const pass = async (rem, over) => {
    ({ t, names } = mkTable(600));
    const c = relay(b, Object.assign({ extendRemaining: rem }, over));
    const r = await px.extendPass({ macRequest: c.macRequest, now: Date.now }, t, names, { owner: OWNER, epoch: '1', floorMs: FLOOR(), bucket: null, weeklyCost: wk });
    return { r, n: routes(c).filter((x) => x === up.EXTEND_ROUTE).length };
  };
  let x = await pass({ objects: wk.objects + 99, bytes: 2 ** 40 });
  assert.equal(x.r.end, 'budget');
  assert.equal(x.n, 1);
  assert.equal(x.r.asked.length, 500);
  x = await pass({ objects: wk.objects + 100, bytes: 2 ** 40 });
  assert.equal(x.n, 2, 'CONTROL: + 100 sends the second batch');
  x = await pass({ objects: 10 ** 6, bytes: wk.bytes - 1 });
  assert.equal(x.n, 1, 'bytes one below');
  x = await pass({ objects: 10 ** 6, bytes: wk.bytes });
  assert.equal(x.n, 2, 'CONTROL: bytes equal');
  x = await pass('none');
  assert.equal(x.n, 1, 'a null remaining stops (fail closed)');
  // 501 short names; the first batch: 499 unknown and one extension answering 403; a remaining below the next batch.
  const m = mkTable(501);
  const one = m.names[0];
  b.stored.set(keyOf(one), Buffer.alloc(10));
  b.script.set(`RETENTION ${keyOf(one)}`, [DENIED]);
  const c = relay(b, { rows: [one], extendRemaining: { objects: wk.objects, bytes: 2 ** 40 } });
  const r = await px.extendPass({ macRequest: c.macRequest, now: Date.now }, m.t, m.names, { owner: OWNER, epoch: '1', floorMs: FLOOR(), bucket: null, weeklyCost: wk });
  assert.equal(r.end, 'access', r.because);
  // The D16 stop with ONE 403 among successes: the batch is not all denied, so the denied name reads as missing; it is
  // demoted (its proof dropped) before the budget stop. A demote that fails ends weekly instead.
  const partial = async (failDemote) => {
    const names = [], map = new Map();
    for (let i = 0; i < 600; i++) { const x = h(`d16p ${failDemote} ${i}`); names.push(x); map.set(x, { proved: { md5: 'f'.repeat(32), size: 5000, lock: Date.now() + 2 * DAY }, seals: [] }); }
    const t = { names: map, prove: async (x, q) => { map.get(x).proved = q; return true; },
      demote: async (x) => { if (failDemote) throw new Error('the journal could not be written'); const e = map.get(x); if (!e || !e.proved) return false; e.proved = null; return true; } };
    const first = names.slice(0, 500);
    for (const x of first) b.stored.set(keyOf(x), Buffer.alloc(10));
    const bad = first[250];
    b.script.set(`RETENTION ${keyOf(bad)}`, [DENIED]);
    const c = relay(b, { rows: first, extendRemaining: { objects: wk.objects + 99, bytes: 2 ** 40 } });
    const r = await px.extendPass({ macRequest: c.macRequest, now: Date.now }, t, names, { owner: OWNER, epoch: '1', floorMs: FLOOR(), bucket: null, weeklyCost: wk });
    assert.equal(routes(c).filter((x) => x === up.EXTEND_ROUTE).length, 1, 'premise: one /extend');
    assert.equal(r.extended.length, 499, 'premise: every other extension answered 200');
    return { r, t, bad };
  };
  const pb = await partial(false);
  assert.equal(pb.r.end, 'budget', pb.r.because);
  assert.ok(pb.r.demoted.includes(pb.bad), 'the denied name is demoted');
  assert.equal(pb.t.names.get(pb.bad).proved, null, 'and its entry lost its proof');
  const pf = await partial(true);
  assert.equal(pf.r.end, 'weekly', pf.r.because);
}));

test('C29 D16 in the walk: storeBatch\'s in-walk extend stops between batches', () => at(async (b) => {
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const wk = { objects: 10, bytes: 0 };
  const go = async (extra) => {
    const items = [];
    for (let i = 0; i < 600; i++) { const n = h(`iw ${extra} ${i}`); const o = Buffer.concat([crypto.randomBytes(up.MIN_OBJECT), Buffer.from(String(i))]); items.push({ name: n, seal: () => o }); }
    const c = relay(b, { grantLockMs: () => SHORT_LOCK(), extendRemaining: { objects: wk.objects + extra, bytes: 2 ** 40 }, remaining: { objects: 100000, bytes: 2 ** 45 } });
    const r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, await newTable(), items, { owner: OWNER, epoch: '1', period: PERIOD, floorMs: FLOOR() },
      { charge: { objects: 0, bytes: 0 }, worstCase: { objects: 5000, bytes: 2 ** 40 }, weeklyCost: wk });
    return { r, n: routes(c).filter((x) => x === up.EXTEND_ROUTE).length };
  };
  const a = await go(99);
  assert.equal(a.r.end, 'budget', a.r.because);
  assert.equal(a.n, 1);
  const c = await go(100);
  assert.equal(c.n, 2, 'CONTROL: + 100 sends two');
}));

test('C29 between storeBatch calls: a figure one object short after batch 1 stops batch 2', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, 'b1'), 'a/2.txt': text(20, 'b2') });
  const k = keys();
  try {
    const reset = keepOf(b);
    for (const [R, want] of [[10, 1], [11, 2]]) {
      reset();
      const store = [];
      const r = await take(k, w, await newTable(), relay(b, { remaining: { objects: R, bytes: 2 ** 40 } }), {}, { batchBytes: 1,
        poolGate: () => GO({ worstCase: { objects: 2, bytes: 2 ** 30 } }), poolRegate: () => ({ go: true, worstCase: { objects: 2, bytes: 2 ** 30 }, weeklyCost: { ...WK } }),
        poolStoreBatch: spy(pw.storeBatch, store) });
      assert.equal(store.length, want, `R ${R}: ${r.pool.because}`);
      if (want === 2) reached(r);
      assert.equal(r.pool.end, want === 1 ? 'budget' : 'complete', `${r.pool.end}: ${r.pool.because}`);
    }
  } finally { w.done(); }
}));

test('C30 bucketPrefix from failing answers: a failing first batch, and a failing pass', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, 'c30') });
  const k = keys();
  try {
    const n = nameOfFile(k, w, 'a/1.txt');
    b.script.set(`PUT ${keyOf(n)}`, [[503, {}, ''], [503, {}, ''], [503, {}, ''], [503, {}, '']]);
    const r = await take(k, w, await newTable(), relay(b));
    assert.equal(r.pool.end, 'weekly', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(r.pool.bucketPrefix, `${new URL(b.base).host}/bucket/`);
    b.script.delete(`PUT ${keyOf(n)}`);
    const r2 = await take(k, w, await newTable(), relay(b), {}, { poolExtendPass: async () => ({ ok: false, end: 'weekly', because: 'x', asked: [], extended: [], demoted: [], bucketPrefix: 'host/X/' }) });
    assert.equal(r2.pool.end, 'weekly');
    assert.equal(r2.pool.bucketPrefix, 'host/X/');
  } finally { w.done(); }
}));

test('C31 demoted: the pass\'s and the walk\'s demotions are counted once each, ok or not', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, 'd1'), 'a/2.txt': text(20, 'd2') });
  const k = keys();
  try {
    const t1 = await newTable();
    const r1 = await take(k, tree({ 'a/1.txt': text(20, 'd1') }), t1, relay(b));
    const N1 = nameOfFile(k, w, 'a/1.txt'), N2 = nameOfFile(k, w, 'a/2.txt');
    const stW = await statsOf(k, w);
    const mk = async () => {
      const t = await primedFrom(r1, t1, () => FLOOR() - 1);
      for (const e of stW) if (e.path === 'a/1.txt') t.setStat(e);   // file 1 predicted here, so the PASS extends N1
      assert.equal((await t.entry(N1)).proved.period, PERIOD, 'premise: N1\'s seal is this period\'s');
      return t;
    };
    const reset = keepOf(b);
    const lock = SHORT_LOCK();
    assert.ok(lock - Date.now() >= 29 * DAY - 60000 && lock < FLOOR(), 'premise: the short lock is at least LOCK_MIN_MS and below the floor');
    const c = relayK(b, r1, { extendForget: [N1, N2], grantLockMs: (n) => (n === N2 ? lock : null) });
    const r = await take(k, w, await mk(), c);
    reached(r); assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(r.pool.demoted, 2);
    reset();
    const r0 = await take(k, w, await primedFrom(r1, t1), relayK(b, r1));
    reached(r0); assert.equal(r0.pool.end, 'complete', `${r0.pool.end}: ${r0.pool.because}`);   // any early end would answer demoted 0 too
    assert.equal(r0.pool.demoted, 0);
    reset();
    let scans = 0;
    const rt = await take(k, w, await mk(), relayK(b, r1, { extendForget: [N1] }), {}, { scanFile: (p, data) => { scans += 1; if (scans === 2) throw new Error('scan'); return { action: 'store', data }; } });
    assert.equal(rt.pool.end, 'threw', `${rt.pool.end}: ${rt.pool.because}`);
    assert.equal(rt.pool.demoted, 1, JSON.stringify(rt.pool));
    // (i) and (ii): a failing pass and a failing storeBatch still count what they demoted.
    const ri = await take(k, w, await mk(), relayK(b, r1), {}, { poolExtendPass: async (d, t, names) => ({ ok: false, end: 'weekly', because: 'x', asked: names, extended: [], demoted: [N1], bucketPrefix: null }) });
    assert.equal(ri.pool.demoted, 1);
    const rii = await take(k, w, await primedFrom(r1, t1), relayK(b, r1), {}, { poolStoreBatch: async () => ({ ok: false, end: 'weekly', because: 'x', proved: new Map(), bucketPrefix: null, remaining: null, chargeAtRemaining: null, demoted: [N2] }) });
    assert.equal(rii.pool.demoted, 1);
  } finally { w.done(); }
  // Unit on storeBatch: demoted lists exactly the in-walk extend's, less demotedBefore, on a failing answer too.
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const t = await newTable();
  const [A, B2, C2] = ['u1', 'u2', 'u3'].map(h);
  for (const n of [A, B2, C2]) { await t.addSeal(n, { md5: 'a'.repeat(32), size: 5000, period: PERIOD }); await t.prove(n, { md5: 'a'.repeat(32), size: 5000, lock: Date.now() + 2 * DAY }); }
  for (const n of [B2, C2]) { b.stored.set(keyOf(n), Buffer.alloc(5000)); b.script.set(`RETENTION ${keyOf(n)}`, [DENIED]); }
  const c = relay(b, { rows: [B2, C2] });
  const item = (n) => ({ name: n, seal: () => Buffer.alloc(up.MIN_OBJECT) });
  const run = { charge: { objects: 0, bytes: 0 }, worstCase: { objects: 1000, bytes: 2 ** 40 }, weeklyCost: { objects: 1, bytes: 0 } };
  const r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, t, [item(A), item(B2), item(C2)], { owner: OWNER, epoch: '1', period: PERIOD, floorMs: FLOOR(), demotedBefore: new Set([h('other')]) }, run);
  assert.equal(r.ok, false);
  assert.deepEqual(r.demoted, [A], 'the unknown name, on a failing answer');
  // demotedBefore's name demoted again (HEAD-proved from an old seal, then unknown): access, and not listed.
  const obj = crypto.randomBytes(up.MIN_OBJECT + 3);
  const D = h('u4');
  const t2 = await newTable();
  b.stored.set(keyOf(D), obj);
  await t2.addSeal(D, { md5: crypto.createHash('md5').update(obj).digest('hex'), size: obj.length, period: OLD_WEEK });
  const c2 = relay(b, { rows: [D], extendForget: [D] });
  const r2 = await pw.storeBatch({ macRequest: c2.macRequest, sleep: async () => {} }, t2, [{ name: D, seal: () => obj }], { owner: OWNER, epoch: '1', period: PERIOD, floorMs: FLOOR(), demotedBefore: new Set([D]) }, { ...run, charge: { objects: 0, bytes: 0 } });
  assert.equal(r2.end, 'access');
  assert.deepEqual(r2.demoted, []);
}));

test('C32 moved at every site, and the hooks that never answer', () => at(async (b) => {
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const ctx = { owner: OWNER, epoch: '1', period: PERIOD, floorMs: FLOOR() };
  const run = () => ({ charge: { objects: 0, bytes: 0 }, worstCase: { objects: 1000, bytes: 2 ** 40 }, weeklyCost: { objects: 1, bytes: 0 } });
  // the in-walk extend answering another epoch
  let t = await newTable();
  const P = h('m1');
  await t.addSeal(P, { md5: 'a'.repeat(32), size: 5000, period: PERIOD });
  await t.prove(P, { md5: 'a'.repeat(32), size: 5000, lock: Date.now() + 2 * DAY });
  let c = fake.coordinator(b, { owner: OWNER, epoch: 2, rows: [P] });
  let r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, t, [{ name: P, seal: () => Buffer.alloc(up.MIN_OBJECT) }], ctx, run());
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.moved, 'epoch');
  // the pool-head answer under another bucket
  t = await newTable();
  const Q = h('m2');
  await t.addSeal(Q, { md5: 'a'.repeat(32), size: 5000, period: PERIOD });
  c = relay(b, { rows: [Q], headBucket2: true });
  r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, t, [{ name: Q, seal: () => Buffer.alloc(up.MIN_OBJECT) }], Object.assign({}, ctx, { bucket: { prefix: `${new URL(b.base).host}/bucket/` } }), run());
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.moved, 'bucket');
  // the grant answering another epoch
  c = fake.coordinator(b, { owner: OWNER, epoch: 2 });
  r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, await newTable(), [{ name: h('m3'), seal: () => Buffer.alloc(up.MIN_OBJECT) }], ctx, run());
  assert.equal(r.end, 'moved', r.because);
  assert.equal(r.moved, 'epoch');
  // hooks that never answer
  const w = tree({ 'a/1.txt': text(20, 'h') });
  const k = keys();
  try {
    // The gate's race: a deadline 5 s ahead and a gate that REJECTS 8 s after the call, long after the race, so a
    // gate awaited bare ends gate (the reject) and fails here cleanly (review round 7 W1). The arm waits for the reject
    // itself, not for a fixed sleep (review round 9 W2).
    let late = false, rejected = null;
    const rejectedNow = new Promise((res) => { rejected = res; });
    const cg = relay(b);
    const rg = await take(k, w, await newTable(), cg, { pool: { table: await newTable(), bucket: null, deadlineMs: Date.now() + 5000 } }, { poolGate: () => new Promise((res, rej) => setTimeout(() => { late = true; rej(new Error('the gate answered too late')); rejected(); }, 8000)) });
    assert.equal(rg.pool.end, 'deadline', `${rg.pool.end}: ${rg.pool.because}`);
    assert.equal(rg.pool.because, 'the pool gate did not answer before the deadline');
    assert.equal(late, false, 'premise: the run ended before the gate answered');
    await rejectedNow;
    assert.equal(late, true, 'the late reject came, and was ignored');
    assert.equal(routes(cg).length, 0);
    const cr = relay(b);
    // The re-gate's timer (review round 8 W1): a hook that RESOLVES a valid go 500 ms after the call, against
    // poolHookMs 50. Untimed, or timed on POOL_HOOK_MS, the run would take the go and go on. No wall-clock bound: the
    // run must have returned before the hook answered (review round 9 W3).
    let answered = false;
    const rr = await take(k, w, await newTable(), cr, {}, { poolHookMs: 50, poolRegate: () => new Promise((res) => setTimeout(() => { answered = true; res(ECHO()); }, 500)) });
    assert.equal(answered, false, 'the run returned before the re-gate answered');
    assert.equal(rr.pool.end, 'regate', `${rr.pool.end}: ${rr.pool.because}`);
    assert.equal(routes(cr).filter((x) => x === up.GRANT_ROUTE).length, 0);
    // a gate that moves the clock past the deadline before answering go
    const t1 = await newTable();
    const r1 = await take(k, w, t1, relay(b));
    const ns = nameOfFile(k, w, 'a/1.txt');
    let shift = 0;
    const ca = relayK(b, r1);
    const dl = Date.now() + 60000;
    const tA = await primedFrom(r1, t1, (n) => (n === ns ? FLOOR() - 1 : null));
    const rA = await take(k, w, tA, ca, { pool: { table: tA, bucket: null, deadlineMs: dl } }, { now: () => Date.now() + shift, poolGate: () => { shift = 120000; return GO(); } });
    assert.equal(rA.pool.end, 'deadline');
    assert.equal(routes(ca).filter((x) => x === up.EXTEND_ROUTE).length, 0);
    const cb = relayK(b, r1);
    const tB = await primedFrom(r1, t1, (n) => (n === ns ? FLOOR() - 1 : null));
    await take(k, w, tB, cb, { pool: { table: tB, bucket: null, deadlineMs: dl } });
    assert.equal(routes(cb).filter((x) => x === up.EXTEND_ROUTE).length, 1, 'CONTROL: the pass is sent');
  } finally { w.done(); }
}));

test('C35 (a) (b) (e) (f) storeBatch\'s demotedBefore shape, its last figure, a regrant\'s period, a seal under another name', () => at(async (b) => {
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const ctx = { owner: OWNER, epoch: '1', period: PERIOD, floorMs: FLOOR() };
  const run = () => ({ charge: { objects: 0, bytes: 0 }, worstCase: { objects: 1000, bytes: 2 ** 40 }, weeklyCost: { objects: 1, bytes: 0 } });
  const it = (n) => ({ name: n, seal: () => Buffer.concat([Buffer.alloc(up.MIN_OBJECT), Buffer.from(n)]) });
  // (a)
  let c = relay(b);
  let r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, await newTable(), [it(h('a1'))], Object.assign({}, ctx, { demotedBefore: 'abc' }), run());
  assert.equal(r.end, 'weekly');
  assert.equal(c.calls.length, 0);
  for (const db of [new Set(), []]) {
    c = relay(b);
    r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, await newTable(), [it(h(`a2 ${Array.isArray(db)}`))], Object.assign({}, ctx, { demotedBefore: db }), run());
    assert.equal(r.ok, true, r.because);
  }
  // (b) a grant answering R, then an in-walk extend answering none: the answer carries R.
  const R = { objects: 700, bytes: 2 ** 41 };
  const nb = h('b1');
  c = relay(b, { remaining: R, extendRemaining: 'none', grantLockMs: () => SHORT_LOCK() });
  r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, await newTable(), [it(nb)], ctx, run());
  assert.equal(r.ok, true, r.because);
  assert.ok(routes(c).indexOf(up.EXTEND_ROUTE) > routes(c).indexOf(up.GRANT_ROUTE), 'premise: the extend after the grant');
  assert.deepEqual(r.remaining, R);
  // (e) a regrant in another period ends newPeriod carrying it.
  const ne = h('e1');
  const next = snap.periodOf(Date.now() + 7 * DAY);
  c = relay(b, { grantPeriodSeq: [PERIOD, next] });
  b.script.set(`PUT ${keyOf(ne)}`, [EXPIRED]);
  r = await pw.storeBatch({ macRequest: c.macRequest, sleep: async () => {} }, await newTable(), [it(ne)], ctx, run());
  assert.equal(r.end, 'newPeriod');
  assert.equal(r.grantedPeriod, next);
  // (f) a poolSeal answering another name: weekly, and no PUT of that name.
  const w = tree({ 'a/1.txt': text(20, 'f') });
  const k = keys();
  try {
    const n = nameOfFile(k, w, 'a/1.txt');
    const rf = await take(k, w, await newTable(), relay(b), {}, { poolSeal: (pk, key, piece) => ({ name: 'f'.repeat(64), object: bf.sealNamedChunk(pk, key, piece).object }) });
    assert.equal(rf.pool.end, 'weekly', `${rf.pool.end}: ${rf.pool.because}`);
    assert.equal(puts(b).filter(([, key]) => key === keyOf(n)).length, 0);
  } finally { w.done(); }
}));

/* ---- kosmos#10544 c3a2 (plan .claude/plans/poolseal-10544.md "Checks to write"): the manifest phase end to end, the
   real uploadManifest and sendPoolList against poolfake's MANIFEST_ROUTE and MANIFEST_POOL_ROUTE. Every arm follows
   "Reaching the phase". ---- */
const pl = require('./backuppoollist');
const FALL_BACK = 'the backup could not use the shared store this time, so it runs the usual way';
const refusalOf = (status, code, because) => ({ ok: false, because: because || code || `refused (HTTP ${status})`, refusal: Object.assign({ status }, code ? { code } : {}) });
const count = (c, route) => routes(c).filter((x) => x === route).length;
const countAfter = (c, route, first) => { const rs = routes(c); const i = rs.indexOf(first); return i < 0 ? 0 : rs.slice(i + 1).filter((x) => x === route).length; };
const bodiesOf = (c, route) => c.calls.filter(([r]) => r === route).map(([, body]) => body);
const storeAll = (p, b) => ({ action: 'store', data: b });
/* The table's phase writes, recorded with where the relay's log stood at each (c3a C5, C12). */
function spyTable(t, c, b) {
  const log = { pending: [], names: [], stats: [] };
  const sp = t.setPending.bind(t), sn = t.setManifestNames.bind(t), ss = t.setStat.bind(t);
  t.setPending = (p) => { log.pending.push({ rec: p ? { ...p, names: [...p.names] } : null, at: routes(c).length, puts: manifestPuts(b).length, lists: count(c, up.MANIFEST_POOL_ROUTE) }); return sp(p); };
  t.setManifestNames = (n) => { log.names.push({ names: [...n], at: routes(c).length }); return sn(n); };
  t.setStat = (e) => { log.stats.push({ e, at: routes(c).length }); return ss(e); };
  return log;
}
/* C2's tree: two files, three distinct names, one repeated piece (a/2.bin is a/1.bin's first piece, whole). */
function c2Tree(k) {
  for (;;) {
    const big = crypto.randomBytes(3 * 1024 * 1024);
    for (const i of [10, 333, 4097]) big[i] = 0;   // NULs in the first 8 KiB: not text
    const pieces = bf.chunkBuffer(big);
    if (pieces.length !== 3) continue;
    const w = tree({ 'a/1.bin': big, 'a/2.bin': Buffer.from(pieces[0]) });
    const names = namesOf(k, big);
    assert.deepEqual(namesOf(k, Buffer.from(pieces[0])), [names[0]], 'premise: the first piece alone is one piece, the same name');
    return { w, names };
  }
}

test('c3a C2 end to end: the pool manifest names only pool keys under the pool naming key; one list batch of three', () => at(async (b) => {
  const k = keys();
  const { w, names } = c2Tree(k);
  // A third listed file the scan skips (code round 3 N1): the answer's files counts the manifest's files, not the listing.
  fs.writeFileSync(path.join(w.root, 'a/3.txt'), 'a listed file the scan skips\n');
  // a/2.bin is stored with a redaction recorded (code round 4 W2): its bytes are unchanged, so its names are too.
  const RED = [{ kind: 'github_token', count: 1 }];
  const storeTwo = (p, data) => (p === 'a/3.txt' ? { action: 'skip', why: 'skipped by the test' }
    : p === 'a/2.bin' ? Object.assign(storeAll(p, data), { redacted: RED }) : storeAll(p, data));
  try {
    const reset = keepOf(b);
    const c = relay(b);
    const r = await take(k, w, await newTable(), c, {}, { scanFile: storeTwo });
    reached(r);
    assert.ok(count(c, up.MANIFEST_POOL_ROUTE) >= 1, 'premise: the list was asked');
    assert.equal(r.manifestAsks, 1);
    assert.equal(r.ok, true, `${r.pool.end}: ${r.pool.because}`);
    assert.equal(r.pool.end, 'complete', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(r.pool.fallThrough, false);
    const grants = bodiesOf(c, up.MANIFEST_ROUTE);
    assert.equal(grants.length, 1);
    assert.equal(grants[0].pool_count, 3);
    // D9's pool fields on the complete answer (code round 3 W1); C12's throwing setStat arm is statsWritten's other side.
    assert.equal(r.pool.reason, null, 'a complete run gives no reason');
    assert.equal(r.pool.poolCount, 3, 'poolCount is the list the grant declared');
    assert.equal(r.pool.statsWritten, true, 'the table writes ran');
    // D9: the ok answer's counts are a stored snapshot's (the files counted before step 7 released them): the skipped
    // file is listed but not stored, so files counts two.
    assert.deepEqual(r.skippedList.map((x) => x.path), ['a/3.txt'], `premise: the third file was listed and skipped (${JSON.stringify(r.skippedList)})`);
    assert.equal(r.skipped, 1);
    assert.equal(r.files, 2, 'the answer counts its two stored files');
    // Section 4: the snapshot id travels with the grant, so a restore can open the manifest (code round 2 W2).
    assert.match(String(k.ctx.snapshot), /^s-[0-9a-f]{8}$/, 'premise: the context has a snapshot id');
    assert.equal(grants[0].snapshot, k.ctx.snapshot, 'the grant carries the snapshot id');
    const lists = bodiesOf(c, up.MANIFEST_POOL_ROUTE);
    assert.equal(lists.length, 1, 'one batch');
    assert.deepEqual([...lists[0].names].sort(), [...names].sort());
    const sealed = chunksOf.get(r).bytes;
    const om = bf.openManifest(k.member.sk, crypto.createPublicKey(k.dev.privateKey), k.ctx, sealed);
    assert.ok(om, 'the sealed manifest opens');
    assert.equal(om.namingKeyId, require('./backupkeys').namingKeyId(k.poolKey));
    assert.equal(om.namingKey, k.poolKey.toString('base64'));
    // CONTROL for the proofKey arm below: a run given no proofKey writes no memberProof.
    assert.equal(Object.hasOwn(om, 'memberProof'), false, 'no proofKey, no memberProof');
    assert.deepEqual(Object.keys(om.objects).sort(), [...names].sort());
    for (const [n, key] of Object.entries(om.objects)) { assert.match(key, /\/pool\/[0-9a-f]{64}$/); assert.equal(key, keyOf(n)); }
    const byPath = new Map(om.files.map((f) => [f.path, f.chunks]));
    assert.deepEqual(byPath.get('a/1.bin'), names);
    assert.deepEqual(byPath.get('a/2.bin'), [names[0]]);
    // The manifest keeps its record of what was skipped and redacted (code round 4 W2). Premise: the answer saw both.
    assert.equal(r.skipped, 1, 'premise: one file skipped');
    assert.deepEqual(om.skipped.map((x) => x.path), ['a/3.txt'], 'the manifest names the skipped file');
    assert.equal(om.skippedNotListed, 0);
    assert.deepEqual(om.redacted, [{ path: 'a/2.bin', kinds: RED }], 'the manifest names the redacted file and its kinds');
    // The seal writes keys sorted; the hash was taken over the walk's own field order (path, size, sha256, chunks; a
    // redaction's path, kinds, and each kind's kind, count).
    const inOrder = Object.assign({}, om, { files: om.files.map((f) => ({ path: f.path, size: f.size, sha256: f.sha256, chunks: f.chunks })),
      redacted: om.redacted.map((x) => ({ path: x.path, kinds: x.kinds.map((y) => ({ kind: y.kind, count: y.count })) })) });
    assert.equal(r.sealedHash, snap.poolContentHash(k.ctx, k.member.pk, om.namingKeyId, inOrder), 'sealedHash is the pool hash');
    assert.notEqual(r.sealedHash, snap.contentHash(k.ctx, k.member.pk, om.namingKeyId, inOrder), 'not the weekly hash');
    // The answer's top-level keys are a weekly ok answer's, minus poolNames, plus pool.
    const rw = await snap.takeSnapshot({ memberPk: k.member.pk, namingKey: k.nk, namingKeyId: k.nkId, deviceKey: k.dev.privateKey, ctx: k.ctx, poolNamingKey: k.poolKey, root: w.root }, {
      now: Date.now, statClock: AHEAD, scanFile: storeTwo,
      uploadChunks: async (d, batch) => ({ ok: true, keys: new Map(batch.map((x, i) => [x.name, `o1/m1/1/${PERIOD}/k${i}${crypto.randomBytes(3).toString('hex')}`])), lockedUntil: new Map(batch.map((x) => [x.name, FLOOR()])), bucket: 'bucket/' }),
      // One counted ask, as the real weekly uploader makes (it is what sets manifestAsks and askedAt).
      uploadManifest: async (d) => { d.onManifestAsk(); return { ok: true, key: `o1/m1/1/${PERIOD}/mw`, lockedUntilMs: FLOOR() }; } });
    assert.equal(rw.ok, true, rw.because);
    assert.equal(rw.manifestAsks, 1, 'premise: the weekly run counted its ask');
    assert.ok(rw.poolNames !== undefined, 'premise: the weekly answer carries poolNames');
    const want = Object.keys(rw).filter((x) => x !== 'poolNames').concat('pool').sort();
    assert.deepEqual(Object.keys(r).sort(), want);
    // CONTROL: an index entry for the repeated piece, keyed by its POOL name with a weekly-shaped key, changes nothing.
    reset();
    const mkid = snap.memberKeyIdOf(k.member.pk);
    const ci = relay(b);
    const rc = await take(k, w, await newTable(), ci, { index: new Map([[names[0], { key: `o1/m1/1/${PERIOD}/kW`, lockedUntilMs: FLOOR(), memberKeyId: mkid }]]), bucket: 'bucket/' }, { scanFile: storeTwo });
    reached(rc); assert.equal(rc.pool.end, 'complete', `${rc.pool.end}: ${rc.pool.because}`);
    const oc = bf.openManifest(k.member.sk, crypto.createPublicKey(k.dev.privateKey), k.ctx, chunksOf.get(rc).bytes);
    assert.equal(oc.objects[names[0]], keyOf(names[0]), 'the pool key, not the index entry');
    // Section 2: a personal backup's proofKey puts its memberProof in the pool manifest (code round 2 W1).
    reset();
    const proofKey = bf.memberProofKey(k.member.sk);
    const cp = relay(b);
    const rpk = await take(k, w, await newTable(), cp, { proofKey }, { scanFile: storeTwo });
    reached(rpk); assert.equal(rpk.pool.end, 'complete', `${rpk.pool.end}: ${rpk.pool.because}`);
    const sealedPk = chunksOf.get(rpk).bytes;
    const op = bf.openManifest(k.member.sk, crypto.createPublicKey(k.dev.privateKey), k.ctx, sealedPk);
    assert.ok(op, 'premise: the proofKey run\'s manifest opens');
    assert.ok(op.memberProof, 'the pool manifest carries a memberProof');
    assert.deepEqual(op.memberProof, bf.memberProof(proofKey, k.ctx, crypto.createPublicKey(k.dev.privateKey)));
    assert.ok(bf.openManifestByProof(k.member.sk, k.ctx, sealedPk), 'a restore by proof opens it');
    // c3b code round 1 W2: the same tree with the first run's hash answers unchanged, and its skip fields are the first
    // run's (the listed file the scan skips counted and listed, the files counting the two stored).
    reset();
    const ru = await take(k, w, await newTable(), relay(b), { lastSealed: r.sealedHash }, { scanFile: storeTwo });
    assert.equal(ru.pool.end, 'unchanged', `${ru.pool.end}: ${ru.pool.because} / ${ru.because}`);
    assert.equal(r.skipped, 1, 'premise: the first run skipped one file');
    assert.equal(ru.skipped, r.skipped, 'unchanged: skipped counts the skipped file');
    assert.deepEqual(ru.skippedList, r.skippedList, 'unchanged: the same skipped file listed');
    assert.equal(ru.files, r.files, 'unchanged: files counts the two stored files');
  } finally { w.done(); }
}));

/* A primed run for C3, C9's boundary row and C13: one name PROVED at the floor itself, the rest a day later. */
async function floorPrimed(b, k, w) {
  const t1 = await newTable();
  const r1 = await take(k, w, t1, relay(b));
  const n = Object.keys(storedOf(r1)).length;
  assert.equal(n, 2, 'premise: two names stored');
  const lowest = Object.keys(storedOf(r1))[0];
  const t = await primedFrom(r1, t1, (name) => (name === lowest ? FLOOR() : FLOOR() + DAY));
  return { r1, t, lowest };
}

test('c3a C3 the floor: a manifest lock one second past the lowest PROVED lock ends weekly; at it, complete', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, 'f1'), 'a/2.txt': text(20, 'f2') });
  const k = keys();
  try {
    const p = await floorPrimed(b, k, w);
    const c = relayK(b, p.r1, { manifestLockMs: FLOOR() + 1000 });
    const r = await take(k, w, null, c, poolForm(b, p.t));
    reached(r);
    assert.equal(r.manifestAsks, 1);
    assert.equal(count(c, up.GRANT_ROUTE) + count(c, up.EXTEND_ROUTE) + count(c, up.POOL_HEAD_ROUTE), 0, 'premise: every name PROVED, nothing else sent');
    const rec = chunksOf.get(r);
    assert.deepEqual(rec.chunks.map((x) => x.key).sort(), Object.keys(storedOf(p.r1)).map(keyOf).sort(), 'uploadManifest got every stored chunk');
    assert.equal(Math.min(...rec.chunks.map((x) => x.lockedUntilMs)), FLOOR(), 'its floor is the lowest PROVED lock');
    assert.equal(r.pool.end, 'weekly', `${r.pool.end}: ${r.pool.because}`);
    assert.match(r.pool.because, /past the earliest chunk it names/);
    // C13's fall-through arm: a manifest asked and not stored drops the kept sealed hash.
    const period = { label: PERIOD, bucket: 'bucket/', index: new Map(), sealed: 'a'.repeat(64) };
    const fell = bs.withRun({ periods: [period] }, period, r).periods[0];
    assert.equal(Object.hasOwn(fell, 'sealed'), false, 'C13: sealed dropped over a fall-through that asked');
    // CONTROL: the lock at the lowest PROVED lock completes.
    const cc = relayK(b, p.r1, { manifestLockMs: FLOOR() });
    const rc = await take(k, w, null, cc, poolForm(b, await primedFrom(p.r1, p.t, (name) => (name === p.lowest ? FLOOR() : FLOOR() + DAY))));
    reached(rc); assert.equal(rc.pool.end, 'complete', `CONTROL: ${rc.pool.because}`);
    // C13 over the ok answer: sealed is the pool hash; the index and bucket stay.
    const ok = bs.withRun({ periods: [period] }, period, rc).periods[0];
    assert.match(String(ok.sealed), /^[0-9a-f]{64}$/, 'C13: a sealed hash is kept');
    assert.equal(ok.sealed, rc.sealedHash);
    assert.equal(ok.bucket, 'bucket/');
    assert.equal(ok.index.size, 0);
  } finally { w.done(); }
}));

test('c3a C5 pending: recorded once after the manifest PUT and before the list; cleared on every end', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, 'p1'), 'a/2.txt': text(20, 'p2') });
  const k = keys();
  try {
    const reset = keepOf(b);
    const arm = async (opts, deps) => {
      reset();
      const t = await newTable(), c = relay(b, opts);
      const puts0 = manifestPuts(b).length;
      const log = spyTable(t, c, b);
      const r = await take(k, w, t, c, {}, deps);
      return { r, c, log, puts0 };
    };
    const shape = (log) => log.pending.map((x) => (x.rec ? 'record' : null));
    const recOk = (a) => {
      const rec = a.log.pending[0];
      assert.ok(rec.rec, 'the first call is the record');
      assert.equal(rec.puts, a.puts0 + 1, 'after the manifest PUT');
      assert.equal(rec.lists, 0, 'before the first batch');
      assert.deepEqual(Object.keys(rec.rec).sort(), ['bucket', 'epoch', 'manifestKey', 'memberKeyId', 'names', 'period', 'poolCount'], 'no stat entries in it');
      assert.deepEqual(rec.rec.names, bodiesOf(a.c, up.MANIFEST_POOL_ROUTE)[0].names, 'its names are the list');
      // Every field's value, not only its name (code round 2 N1).
      const putKey = manifestPuts(b).at(-1)[1];
      assert.match(putKey, /\/manifest-\d+$/, 'premise: the last manifest PUT is this run\'s');
      assert.deepEqual(rec.rec, { manifestKey: putKey, period: k.ctx.period, epoch: k.ctx.epoch, memberKeyId: snap.memberKeyIdOf(k.member.pk),
        bucket: `${new URL(b.base).host}/bucket/`, names: rec.rec.names, poolCount: rec.rec.names.length }, 'the record\'s values');
      assert.equal(rec.rec.names.length, 2, 'premise: two distinct names');
    };
    const a = await arm({});
    reached(a.r); assert.ok(count(a.c, up.MANIFEST_POOL_ROUTE) >= 1, 'premise: the list was asked');
    assert.equal(a.r.pool.end, 'complete', `${a.r.pool.end}: ${a.r.pool.because}`);
    assert.deepEqual(shape(a.log), ['record', null, null]);
    recOk(a);
    for (const [label, refuse, end] of [['abandon', refusalOf(409, 'backup_pool_budget'), 'abandon'], ['transient', refusalOf(503), 'weekly']]) {
      const x = await arm({ refuse: { [up.MANIFEST_POOL_ROUTE]: refuse } });
      assert.ok(count(x.c, up.MANIFEST_POOL_ROUTE) >= 1, `${label}: premise, the list was asked (${x.r.pool.end}: ${x.r.pool.because})`);
      assert.equal(x.r.pool.end, end, `${label}: ${x.r.pool.because}`);
      assert.deepEqual(shape(x.log), ['record', null], label);
      recOk(x);
    }
    let seamed = 0;
    const s = await arm({}, { poolSendList: async () => { seamed += 1; throw new Error('the list seam threw'); } });
    assert.equal(seamed, 1, 'premise: the seam was called');
    assert.equal(s.r.ok, false);
    assert.deepEqual(shape(s.log), ['record', null]);
    // CONTROL: a refused manifest PUT never records.
    reset();
    const t = await newTable(), c = relay(b);
    b.script.set(`PUT o1/m1/1/${PERIOD}/manifest-${b.manifestSeq + 1}`, [DENIED]);
    const puts0 = manifestPuts(b).length;
    const log = spyTable(t, c, b);
    const r = await take(k, w, t, c);
    reached(r);
    assert.equal(manifestPuts(b).length, puts0 + 1, 'premise: the manifest PUT was sent (and refused)');
    assert.equal(r.pool.end, 'weekly', `${r.pool.end}: ${r.pool.because}`);
    assert.equal(log.pending.filter((x) => x.rec).length, 0, 'never a record');
  } finally { w.done(); }
}));

test('c3a C6b and C8b\'s forced-pass arms: the stale rule through takeSnapshot over 1,800 PROVED names', { timeout: 600000 }, () => at(async (b) => {
  const files = {};
  for (let i = 0; i < 1800; i++) files[`f/${String(i).padStart(4, '0')}.txt`] = Buffer.from(`file ${i} of the stale run\n`);
  const w = tree(files);
  const k = keys();
  try {
    const t1 = await newTable();
    const r1 = await take(k, w, t1, relay(b, { remaining: { objects: 100000, bytes: 2 ** 45 } }), {}, budget({ objects: 2000, bytes: 2 ** 30 }, WK, { objects: 100000, bytes: 2 ** 50 }));
    assert.equal(r1.pool.end, 'complete', `${r1.pool.end}: ${r1.pool.because}`);
    assert.equal(Object.keys(storedOf(r1)).length, 1800, 'premise: 1,800 names stored');
    const later = (wc) => budget({ objects: wc, bytes: 2 ** 30 }, WK, { objects: 100000, bytes: 2 ** 50 });
    const XR = { objects: 100000, bytes: 2 ** 45 };
    const run = async (opts, wc = 1000, tableSpy) => {
      const t = await primedFrom(r1, t1);
      const c = relayK(b, r1, Object.assign({ extendRemaining: XR }, opts));
      const unknown = [];
      const cw = Object.assign({}, c, { macRequest: async (...a) => { const out = await c.macRequest(...a); if (a[1] === up.EXTEND_ROUTE && out && out.data) unknown.push(...out.data.unknown); return out; } });
      const log = tableSpy ? spyTable(t, c, b) : null;
      const r = await take(k, w, null, cw, poolForm(b, t), later(wc));
      return { r, c, unknown, log };
    };
    // The no-stale run, then the stale one.
    const n0 = await run({});
    reached(n0.r); assert.equal(count(n0.c, up.MANIFEST_POOL_ROUTE), 2); assert.equal(count(n0.c, up.EXTEND_ROUTE), 0);
    assert.equal(n0.r.pool.end, 'complete', `${n0.r.pool.end}: ${n0.r.pool.because}`);
    const batch2 = bodiesOf(n0.c, up.MANIFEST_POOL_ROUTE)[1].names;
    assert.equal(batch2.length, 900);
    const st = await run({ staleOnce: 2 });
    reached(st.r); assert.equal(count(st.c, up.MANIFEST_POOL_ROUTE), 3); assert.equal(count(st.c, up.EXTEND_ROUTE), 2);
    assert.equal(st.r.pool.end, 'complete', `${st.r.pool.end}: ${st.r.pool.because}`);
    assert.equal(st.r.pool.charge.objects - n0.r.pool.charge.objects, 900, 'the forced pass is charged');
    assert.deepEqual(bodiesOf(st.c, up.EXTEND_ROUTE).flatMap((x) => x.names).sort(), [...batch2].sort(), 'the /extend calls carry batch 2');
    // One name unknown in the forced pass: abandon, that name demoted, no stat written.
    const N = batch2[5];
    const ab = await run({ staleOnce: 2, gone: new Set([N]) }, 1000, true);
    assert.equal(count(ab.c, up.MANIFEST_POOL_ROUTE), 2, `premise: (${ab.r.pool.end}: ${ab.r.pool.because})`); assert.equal(count(ab.c, up.EXTEND_ROUTE), 2);
    assert.deepEqual(ab.unknown, [N]);
    assert.equal(ab.r.pool.end, 'abandon', `${ab.r.pool.end}: ${ab.r.pool.because}`);
    assert.equal(ab.r.pool.demoted, 1, 'the caller joined the list\'s demotion');
    assert.equal(ab.log.stats.length, 0, 'no setStat');
    // C8b: the forced pass's moved, access and budget ends.
    const mv = await run({ staleOnce: 2, extendBucket2: true });
    assert.equal(count(mv.c, up.MANIFEST_POOL_ROUTE), 2, `premise: (${mv.r.pool.end}: ${mv.r.pool.because})`); assert.equal(count(mv.c, up.EXTEND_ROUTE), 1);
    assert.equal(mv.r.pool.end, 'moved', `${mv.r.pool.end}: ${mv.r.pool.because}`);
    assert.equal(mv.r.pool.moved, 'bucket');
    const ac = await run({ staleOnce: 2, extendRefuseSeq: [refusalOf(403)] });
    assert.equal(count(ac.c, up.MANIFEST_POOL_ROUTE), 2, `premise: (${ac.r.pool.end}: ${ac.r.pool.because})`); assert.equal(count(ac.c, up.EXTEND_ROUTE), 1);
    assert.equal(ac.r.pool.end, 'access', `${ac.r.pool.end}: ${ac.r.pool.because}`);
    const bu = await run({ staleOnce: 2 }, 899);
    assert.equal(count(bu.c, up.MANIFEST_POOL_ROUTE), 2, `premise: (${bu.r.pool.end}: ${bu.r.pool.because})`); assert.equal(count(bu.c, up.EXTEND_ROUTE), 0);
    assert.equal(bu.r.pool.end, 'budget');
    assert.equal(bu.r.pool.because, pl.STALE_CHARGE_WHY);
    const bc = await run({ staleOnce: 2 }, 900);
    assert.equal(count(bc.c, up.MANIFEST_POOL_ROUTE), 3); assert.equal(count(bc.c, up.EXTEND_ROUTE), 2);
    reached(bc.r); assert.equal(bc.r.pool.end, 'complete', `CONTROL: ${bc.r.pool.because}`);
  } finally { w.done(); }
}));

test('c3a C8b list outcomes through takeSnapshot: each end listEnd gives, pending cleared, nothing written', () => at(async (b) => {
  const k = keys();
  const { w, names } = c2Tree(k);
  try {
    const reset = keepOf(b);
    const arm = async (opts, input = {}) => {
      reset();
      const t = await newTable(), c = relay(b, opts);
      const log = spyTable(t, c, b);
      const r = await take(k, w, t, c, input, { scanFile: storeAll });
      return { r, c, log, t };
    };
    for (const [label, refuse, end, code] of [['abandon', refusalOf(409, 'backup_pool_budget', 'the pool budget is spent'), 'abandon', 'backup_pool_budget'],
      ['poolOff', refusalOf(403, 'backup_pool_off', 'the pool is off'), 'poolOff', 'backup_pool_off'],
      ['member', refusalOf(403, 'backup_not_member', 'not a member'), 'member', 'backup_not_member'],
      ['weekly', refusalOf(503, null, 'the relay is busy'), 'weekly', null]]) {
      const x = await arm({ refuse: { [up.MANIFEST_POOL_ROUTE]: refuse } });
      assert.equal(count(x.c, up.MANIFEST_POOL_ROUTE), 1, `${label}: premise, the list asked once (${x.r.pool.end}: ${x.r.pool.because})`);
      assert.equal(countAfter(x.c, up.EXTEND_ROUTE, up.MANIFEST_POOL_ROUTE), 0, `${label}: no forced pass`);
      assert.equal(x.r.pool.end, end, `${label}: ${x.r.pool.because}`);
      if (code) assert.equal(x.r.pool.code, code, label);
      assert.equal(x.r.pool.fallThrough, true, label);
      assert.equal(x.r.pool.reason, 'failure', label);
      assert.equal(x.r.because, FALL_BACK, label);
      assert.ok(typeof x.r.pool.because === 'string' && x.r.pool.because !== FALL_BACK, `${label}: the callee's sentence under pool`);
      assert.equal(x.log.pending.at(-1).rec, null, `${label}: pending cleared`);
      assert.equal(x.log.stats.length + x.log.names.length, 0, `${label}: setStat and setManifestNames never called`);
      // C12's CONTROL: the table's stats and manifest names are as they were (a fresh table: none).
      assert.equal(x.t.stats.size, 0, label);
      assert.equal(x.t.manifestNames ? x.t.manifestNames.size : 0, 0, label);
    }
    // The forced pass is held to THIS run's manifest lock: an /extend answer locking one second under it is refused
    // (code round 2 N3, round 3 W2). FLOOR() is manifestLockAt of the test's clock, the run's own week.
    assert.equal(FLOOR() % 1000, 0, 'premise: the floor is whole seconds, as the coordinator writes retain_until');
    const fl = await arm({ staleOnce: 1, extendLockMs: FLOOR() - 1000 });
    reached(fl.r);
    assert.equal(countAfter(fl.c, up.EXTEND_ROUTE, up.MANIFEST_POOL_ROUTE), 1, `premise: the forced pass asked /extend (${fl.r.pool.end}: ${fl.r.pool.because})`);
    assert.notEqual(fl.r.pool.end, 'complete', 'a short extension never completes');
    assert.match(fl.r.pool.because, /before this run's manifest lock/);
    assert.ok(fl.r.pool.because.includes(fake.iso(FLOOR() - 1000)), `premise: the refused answer is the one a second under the floor (${fl.r.pool.because})`);
    assert.equal(count(fl.c, up.MANIFEST_POOL_ROUTE), 1, 'the list is not sent again');
    assert.equal(fl.log.stats.length + fl.log.names.length, 0, 'nothing written');
    // CONTROL: the same forced pass locking exactly at the floor completes.
    const fc = await arm({ staleOnce: 1, extendLockMs: FLOOR() });
    reached(fc.r);
    assert.equal(countAfter(fc.c, up.EXTEND_ROUTE, up.MANIFEST_POOL_ROUTE), 1, 'CONTROL premise: the forced pass asked /extend');
    assert.equal(fc.r.pool.end, 'complete', `CONTROL: ${fc.r.pool.because}`);
    assert.equal(count(fc.c, up.MANIFEST_POOL_ROUTE), 2, 'CONTROL: the list sent again after the pass');
    // The forced pass checks keys against the RUN's owner, not the index's (plan section 4: an index under o1/acct1,
    // the context o1/m1; code round 3 W2). The relay answers under o1/m1, so the index's owner would refuse them all.
    const mkid = snap.memberKeyIdOf(k.member.pk);
    const io = await arm({ staleOnce: 1 }, { index: new Map([[names[0], { key: `o1/acct1/1/${PERIOD}/kW`, lockedUntilMs: FLOOR(), memberKeyId: mkid }]]), bucket: 'bucket/' });
    reached(io.r);
    assert.equal(countAfter(io.c, up.EXTEND_ROUTE, up.MANIFEST_POOL_ROUTE), 1, `premise: the forced pass asked /extend (${io.r.pool.end}: ${io.r.pool.because})`);
    assert.ok(bodiesOf(io.c, up.EXTEND_ROUTE).flatMap((x) => x.names).includes(names[0]), 'premise: the indexed name was in the forced pass');
    assert.equal(io.r.pool.end, 'complete', `an index under another owner: ${io.r.pool.because}`);
    assert.equal(count(io.c, up.MANIFEST_POOL_ROUTE), 2, 'the list sent again after the pass');
    const ok = await arm({});
    reached(ok.r); assert.equal(count(ok.c, up.MANIFEST_POOL_ROUTE), 1); assert.equal(countAfter(ok.c, up.EXTEND_ROUTE, up.MANIFEST_POOL_ROUTE), 0);
    assert.equal(ok.r.pool.end, 'complete', `CONTROL: ${ok.r.pool.because}`);
    assert.equal(ok.log.names.length, 1);
    assert.ok(ok.log.stats.length >= 1);
  } finally { w.done(); }
}));

test('c3a C9 grant and PUT outcomes: each row of section 4 through the real uploadManifest', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, 'g1'), 'a/2.txt': text(20, 'g2') });
  const k = keys();
  try {
    const reset = keepOf(b);
    const arm = async (opts, deps) => { reset(); const c = relay(b, opts); const r = await take(k, w, await newTable(), c, {}, deps); return { r, c }; };
    const LISTS = "refused: this period's pool lists are used up (0 left); you can ask for another in 60 seconds (HTTP 429 on /v1/org/backup/manifest, code backup_quota)";
    const MANIFESTS = "refused: this period's manifests are used up (0 left); you can ask for another in 60 seconds (HTTP 429 on /v1/org/backup/manifest, code backup_quota)";
    const rows = [
      ['pool lists 429', { refuse: { [up.MANIFEST_ROUTE]: refusalOf(429, 'backup_quota', LISTS) } }, 'poolLists', (r) => assert.equal(r.pool.code, 'backup_quota', 'pool lists 429: the code')],
      ['manifests 429', { refuse: { [up.MANIFEST_ROUTE]: refusalOf(429, 'backup_quota', MANIFESTS) } }, 'weekly', (r) => assert.equal(r.pool.code, 'backup_quota', 'manifests 429: the code')],
      ['backup_pool_off', { refuse: { [up.MANIFEST_ROUTE]: refusalOf(403, 'backup_pool_off', 'the pool is off') } }, 'poolOff', (r) => assert.equal(r.pool.code, 'backup_pool_off', 'backup_pool_off: the code')],
      ['member', { refuse: { [up.MANIFEST_ROUTE]: refusalOf(403, 'backup_not_member', 'not a member') } }, 'member', (r) => assert.equal(r.pool.code, 'backup_not_member', 'member: the code')],
      ['otherBucket', { manifestBucket: 'bucket2' }, 'moved', (r) => assert.equal(r.pool.moved, 'bucket')],
      ['otherEpoch', { manifestEpoch: 2 }, 'moved', (r) => assert.equal(r.pool.moved, 'epoch')],
    ];
    for (const [label, opts, end, more] of rows) {
      const { r } = await arm(opts);
      reached(r);
      assert.equal(r.pool.end, end, `${label}: ${r.pool.because}`);
      assert.equal(Object.hasOwn(r, 'overAllowance'), false, `${label}: overAllowance never top-level`);
      if (more) more(r);
    }
    // A refused manifest PUT.
    reset();
    b.script.set(`PUT o1/m1/1/${PERIOD}/manifest-${b.manifestSeq + 1}`, [DENIED]);
    const rp = await take(k, w, await newTable(), relay(b));
    reached(rp);
    assert.equal(rp.pool.end, 'weekly', `${rp.pool.end}: ${rp.pool.because}`);
    assert.match(rp.pool.because, /could not be uploaded/);
    assert.equal(Object.hasOwn(rp.pool, 'unsure'), false, 'CONTROL: a refusal with no trouble before it is not unsure');
    // A PUT that met a 503 and then a refusal may have landed: the weekly end carries it as unsure (code round 2 W3).
    reset();
    const unsureKey = `o1/m1/1/${PERIOD}/manifest-${b.manifestSeq + 1}`;
    b.script.set(`PUT ${unsureKey}`, [[503], DENIED]);
    const ru = await take(k, w, await newTable(), relay(b));
    reached(ru);
    assert.equal(manifestPuts(b).filter(([, key]) => key === unsureKey).length, 2, 'premise: the 503 and the refused PUT were both sent');
    assert.equal(ru.pool.end, 'weekly', `${ru.pool.end}: ${ru.pool.because}`);
    assert.match(ru.pool.because, /could not be uploaded/);
    assert.deepEqual(ru.pool.unsure, [{ key: unsureKey }], 'the manifest key is unsure');
    // outlastsChunks after a boundary: the clock moves a week only after the real call answered.
    reset();
    const p = await floorPrimed(b, k, w);
    const boundary = async (move, opts) => {
      let moved = false;
      const c = relayK(b, p.r1, Object.assign({ manifestLockMs: FLOOR() + 1000 }, opts));
      const r = await take(k, w, null, c, poolForm(b, await primedFrom(p.r1, p.t, (n) => (n === p.lowest ? FLOOR() : FLOOR() + DAY))), {
        now: () => (moved ? Date.now() + WEEK : Date.now()),
        uploadManifest: async (d, bytes, opts) => { const out = await up.uploadManifest(d, bytes, opts); moved = move; return out; } });
      return r;
    };
    const rb = await boundary(true);
    assert.equal(rb.manifestAsks, 1, `premise: reached the manifest phase (${rb.pool.end}: ${rb.pool.because})`);
    assert.equal(rb.pool.end, 'newPeriod', `${rb.pool.end}: ${rb.pool.because}`);
    assert.equal(rb.pool.newPeriod, true);
    const rbc = await boundary(false);
    assert.equal(rbc.manifestAsks, 1);
    assert.equal(rbc.pool.end, 'weekly', `CONTROL: no move, C3's end: ${rbc.pool.because}`);
    // newPeriod needs outlastsChunks: a 503 on the grant with the same week's move ends weekly (code round 2 W4).
    const r503 = await boundary(true, { refuse: { [up.MANIFEST_ROUTE]: refusalOf(503, null, 'the relay is busy') } });
    assert.equal(r503.manifestAsks, 1, `premise: reached the manifest phase (${r503.pool.end}: ${r503.pool.because})`);
    assert.match(r503.pool.because, /the relay is busy/, 'premise: the grant was refused, not outlasted');
    assert.equal(r503.pool.end, 'weekly', `${r503.pool.end}: ${r503.pool.because}`);
    assert.equal(Object.hasOwn(r503.pool, 'newPeriod'), false);
  } finally { w.done(); }
}));

test('c3a C12 table writes after complete: the manifest names, every stat entry in order, after the last batch; a reload predicts', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(20, 'w1'), 'a/2.txt': text(20, 'w2') });
  const k = keys();
  try {
    const reset = keepOf(b);   // the bucket before any run: a later fresh-table run stores the same names again
    const blk = bs.forEpoch({}, '1', { memberKeyId: 'ab'.repeat(16) });
    tn += 1;
    const [org, member] = [`qc${tn}`, `qd${tn}`];
    const t1 = await pt.startTable(org, member, blk);
    const c = relay(b);
    const log = spyTable(t1, c, b);
    const r1 = await take(k, w, t1, c);
    reached(r1); assert.equal(r1.pool.end, 'complete', `${r1.pool.end}: ${r1.pool.because}`);
    assert.equal(Object.keys(storedOf(r1)).length, 2, 'premise: two names');
    const lastList = routes(c).lastIndexOf(up.MANIFEST_POOL_ROUTE) + 1;
    assert.equal(log.names.length, 1);
    assert.deepEqual([...log.names[0].names].sort(), Object.keys(storedOf(r1)).sort());
    assert.deepEqual(log.stats.map((x) => x.e), r1.statEntries, 'every entry, in order');
    assert.ok(r1.statEntries.length >= 2);
    for (const x of [log.names[0], ...log.stats]) assert.ok(x.at >= lastList, 'after the last batch\'s answer');
    await t1.compact({ deadlineMs: Date.now() + 60000, now: Date.now });
    const t2 = await pt.loadTable(org, member, blk);
    let rows = null;
    const r2 = await take(k, w, null, relayK(b, r1), poolForm(b, t2), { poolGate: (v) => { rows = v.predictions; return GO(); } });
    reached(r2); assert.equal(r2.pool.end, 'complete', `${r2.pool.end}: ${r2.pool.because}`);
    assert.equal(rows.length, 2);
    assert.ok(rows.every((x) => x.predicted === true), 'a second identical run predicts every file');
    // statEntriesDropped: the names are written, no stats; still ok. Only the second file throws, so the first file's
    // entry is already in state.statEntries when the flag is set: the flag, not an empty array, must keep it out.
    const arm = async (deps, table) => { reset(); const t = table || await newTable(); const cc = relay(b); const lg = spyTable(t, cc, b); const r = await take(k, w, t, cc, {}, deps); return { r, lg, t }; };
    const hooked = [];
    const d = await arm({ entryHook: (f) => { hooked.push(f.path); if (f.path === 'a/2.txt') throw new Error('x'); } });
    reached(d.r); assert.equal(d.r.pool.end, 'complete', `${d.r.pool.end}: ${d.r.pool.because}`);
    assert.deepEqual(hooked, ['a/1.txt', 'a/2.txt'], 'premise: the first file was entered before the second threw');
    assert.equal(d.r.statEntriesDropped, true, 'premise: the entries were dropped');
    assert.equal(d.lg.names.length, 1);
    assert.equal(d.lg.stats.length, 0, 'no stat written from a run whose entries were dropped');
    // A throwing setStat: ok, statsWritten false.
    const tt = await newTable();
    tt.setStat = () => { throw new Error('setStat'); };
    reset();
    const rt = await take(k, w, tt, relay(b));
    reached(rt); assert.equal(rt.ok, true, `${rt.pool.end}: ${rt.pool.because}`);
    assert.equal(rt.pool.statsWritten, false);
    // A listed file with a changed stat and no new entry loses its old entry; an unchanged one keeps it.
    reset();
    const t3 = await newTable();
    const r3 = await take(k, w, t3, relay(b));
    reached(r3); assert.equal(r3.pool.end, 'complete', `${r3.pool.end}: ${r3.pool.because}`);
    const old2 = t3.statOf('a/2.txt');
    assert.ok(t3.statOf('a/1.txt') && old2, 'premise: both entries written');
    const later = new Date(Date.now() - 3600 * 1000);
    fs.utimesSync(path.join(w.root, 'a/1.txt'), later, later);
    const r4 = await take(k, w, null, relayK(b, r3), poolForm(b, t3), { statClock: () => 0 });
    reached(r4); assert.equal(r4.pool.end, 'complete', `${r4.pool.end}: ${r4.pool.because}`);
    assert.equal(r4.statEntries.filter((e) => e.path === 'a/1.txt').length, 0, 'premise: no new entry for a/1.txt');
    assert.equal(t3.statOf('a/1.txt'), null, 'the changed file lost its entry');
    assert.deepEqual(t3.statOf('a/2.txt'), old2, 'the unchanged file kept its entry');
    // An entry differing from the listing in only one of size, mtimeNs, ctimeNs or ino is dropped too (section 7; code
    // round 2 N5, round 4 W3: utimes above moves mtime and ctime together, so each is bumped alone here).
    for (const [label, field] of [['size', 'size'], ['mtimeNs', 'mtimeNs'], ['ctimeNs', 'ctimeNs'], ['ino', 'ino']]) {
      const v = old2[field];
      const bumped = typeof v === 'number' ? v + 1 : String(BigInt(v) + 1n);
      t3.setStat(Object.assign({}, old2, { [field]: bumped }));
      assert.equal(String(t3.statOf('a/2.txt')[field]), String(bumped), `${label}: premise, the table holds the changed entry`);
      for (const other of ['size', 'mtimeNs', 'ctimeNs', 'ino'].filter((x) => x !== field)) assert.equal(String(t3.statOf('a/2.txt')[other]), String(old2[other]), `${label}: premise, ${other} unchanged`);
      const r5 = await take(k, w, null, relayK(b, r3), poolForm(b, t3), { statClock: () => 0 });
      reached(r5); assert.equal(r5.pool.end, 'complete', `${label}: ${r5.pool.end}: ${r5.pool.because}`);
      assert.equal(r5.statEntries.filter((e) => e.path === 'a/2.txt').length, 0, `${label}: premise, no new entry for a/2.txt`);
      assert.equal(t3.statOf('a/2.txt'), null, `${label}: the entry was dropped`);
    }
  } finally { w.done(); }
}));

/* kosmos#10544 c3a3 (section 8): the tests-only deps.memoryAt seams M2 reads. M2a: a complete run with a recording hook
   records exactly the five points, once each, in the phase's order (a removed site, or one moved across another, goes
   red), and the hook checks the state each point's position implies (code round 1 W1): at upload-before-ask no manifest
   grant asked yet and uploadManifest's own copy already taken (the hook zeroes the caller's sealed buffer, and the
   stored manifest must still be the sealed bytes); at after-batches no /manifest-pool call yet; at
   after-manifest-names the table already holds the manifest's names and no stat entry yet (code round 2 W3). Each
   reading must also run synchronously inside its site's own function (code round 4 W2), so a hand-over that defers
   the call (the memoryAt passed to sealOffThread, sendPoolList or uploadManifest wrapped in setImmediate,
   queueMicrotask or a .then) goes red. Those
   states cannot see every move: the two sites inside sealOffThread reach no test observable, and uploadManifest's key
   sets and sendPoolList's batches are locals no test can read. So M2c reads the source (code round 2 W1, W2, N1, N4):
   each of the five sites is, once, a line that is exactly its one canonical synchronous call (code round 3 W1: not a
   comment, not deferred, not the call text in a string), with the exact neighbours section 8 names: after-stringify
   straight after the stringify, after-post straight after `json = null;` which is straight after the postMessage,
   upload-before-ask after the owners Set and on the line straight before the grant loop, after-batches straight
   after poolBatchesOf, after-manifest-names straight after setManifestNames. Each neighbour is pinned as its whole
   code line (code round 6 W2), so a removal, a move that leaves its pinned line behind (even by one line), a deferral, code put beside a pinned line or
   appended to one goes red, and M2a's "once each" reds a second call placed anywhere else; so does a reformat of a
   site or a neighbour (the safe direction), but not a comment edit or a blank line (code round 4 N2, round 6 W1, N5):
   comments are taken out of each line first, and code after a block comment's close is code. Because every site is pinned to the code
   line straight above it, a line put straight above a site, an unbraced `if` among them, goes red (code round 4 N3).
   The hand-overs are pinned too (code round 5 W3): in each of the three files the only code lines naming memoryAt are
   the sites and, in backupsnapshot.js, the two canonical hand-over lines (sealOffThread's opts and sendPoolList's
   deps), so a wrapper there, or a memoryAt key added to dPool (uploadManifest inherits the hook from deps), goes red,
   a harmless plain wrapper included (the safe direction).
   M2c is a tripwire against ACCIDENTAL edits (a move, a reformat that changes meaning, a wrapper added without knowing
   the seams), not a guard against deliberate evasion, which a regex over source cannot be (decision D13 in the c3a3 PR); the real guarantee is section 8's site list and M2a's runtime checks. Known shapes it does not see
   (code round 3 W2), which the list covers as accidental shapes, not every deliberate one: code added further up that
   leaves the pinned neighbours in place (an await, a release, anything that changes what is held at the reading), a
   wrapper that never writes the name memoryAt (a Proxy over deps, a computed key), a string holding `/*` anywhere in the
   three files or ` //` on a pinned line (code round 7 N1); those are review questions.
   M2b: the same tree with no hook, and with a hook that throws at every point, answers the same (a site that changed
   the answer goes red). askedAt is a clock reading and manifestKey comes from the bucket's counter, so both are left
   out. */
const M2_POINTS = ['after-stringify', 'after-post', 'upload-before-ask', 'after-batches', 'after-manifest-names'];
const M2_LEAVE_OUT = new Set(['askedAt', 'manifestKey']);
function withoutClock(v) {
  if (Array.isArray(v)) return v.map(withoutClock);
  if (v && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Set) && !(v instanceof Map)) {
    const out = {};
    for (const [key, x] of Object.entries(v)) if (!M2_LEAVE_OUT.has(key)) out[key] = withoutClock(x);
    return out;
  }
  return v;
}
test('c3a3 M2a M2b memoryAt: five points once each, in order, on a complete run; no hook answers the same', () => at(async (b) => {
  const w = tree({ 'a/1.txt': text(30, 'm1'), 'a/2.txt': text(30, 'm2'), 'a/3.txt': text(30, 'm3') });
  const k = keys();
  try {
    const reset = keepOf(b);   // taken before the first run: the second run's PUTs must not 412 on the first's and rotate
    const names = [...new Set(['a/1.txt', 'a/2.txt', 'a/3.txt'].map((rel) => nameOfFile(k, w, rel)))].sort();
    // The observables the positions are checked by: manifest grants asked, the caller's sealed buffer, the relay's calls.
    const seam = { asks: 0, sealed: null };
    const around = { onManifestAsk: () => { seam.asks += 1; }, uploadManifest: (dd, bytes, opts) => { seam.sealed = bytes; return up.uploadManifest(dd, bytes, opts); } };
    const seen = [], state = [], onStack = [];
    // Code round 4 W2: each reading must run inside its site's own function, synchronously, so a hand-over that defers
    // the call (setImmediate, queueMicrotask, a .then) loses that frame and goes red here. An await inside the function
    // keeps an `at async <name>` frame, so the check holds for the sites that come after one.
    const SITE_FN = { 'after-stringify': 'sealOffThread', 'after-post': 'sealOffThread', 'upload-before-ask': 'uploadManifestInner', 'after-batches': 'sendPoolList', 'after-manifest-names': 'snapshotInner' };
    const stackNow = () => { const lim = Error.stackTraceLimit; Error.stackTraceLimit = Infinity; try { return new Error('where').stack; } finally { Error.stackTraceLimit = lim; } };
    const t1 = await newTable();
    const c1 = relay(b);
    let saved = null;
    const r1 = await take(k, w, t1, c1, {}, Object.assign({}, around, { memoryAt: (point) => {
      seen.push(point);
      const stack = stackNow();
      if (!new RegExp(`\\bat (async )?${SITE_FN[point]} \\(`).test(stack)) onStack.push([point, stack]);
      if (point === 'upload-before-ask') {
        state.push([point, seam.asks, Buffer.isBuffer(seam.sealed)]);
        if (Buffer.isBuffer(seam.sealed)) { saved = Buffer.from(seam.sealed); seam.sealed.fill(0); }   // after the copy, this changes nothing
      }
      if (point === 'after-batches') state.push([point, count(c1, up.MANIFEST_POOL_ROUTE)]);
      if (point === 'after-manifest-names') state.push([point, [...t1.manifestNames].sort(), t1.statOf('a/1.txt')]);
    } }));
    reached(r1); assert.equal(r1.pool.end, 'complete', `${r1.pool.end}: ${r1.pool.because}`);
    assert.deepEqual(seen, M2_POINTS, 'M2a: exactly the five points, in the phase\'s order');
    assert.deepEqual(onStack, [], 'M2a: every reading runs synchronously inside its site\'s own function (a deferred hand-over loses it)');
    assert.equal(names.length, 3, 'premise: three distinct pool names');
    assert.ok(t1.statOf('a/1.txt'), 'premise: the run writes a stat entry for a/1.txt (so its absence at after-manifest-names means something)');
    assert.deepEqual(state, [['upload-before-ask', 0, true], ['after-batches', 0], ['after-manifest-names', names, null]],
      'M2a: no manifest grant asked at upload-before-ask, no /manifest-pool call at after-batches, the names in the table and no stat entry yet at after-manifest-names');
    const mp = manifestPuts(b);
    assert.equal(mp.length, 1, 'premise: one manifest PUT');
    assert.ok(saved && saved.length > 0 && !saved.equals(Buffer.alloc(saved.length)), 'premise: the sealed bytes were saved before they were zeroed');
    assert.ok(Buffer.from(b.stored.get(mp[0][1])).equals(saved), 'M2a: upload-before-ask reads after uploadManifest\'s copy (the stored manifest is the sealed bytes, not the zeroed buffer)');
    reset();
    const r2 = await take(k, w, await newTable(), relay(b), {}, around);
    reached(r2); assert.equal(r2.pool.end, 'complete', `${r2.pool.end}: ${r2.pool.because}`);
    assert.deepEqual(withoutClock(r2), withoutClock(r1), 'M2b: the run with no hook answers as the recording run did');
    // Code round 1 N1: a hook that throws at every point is ignored at each site, so the run answers the same too.
    reset();
    let thrown = 0;
    const r3 = await take(k, w, await newTable(), relay(b), {}, Object.assign({}, around, { memoryAt: () => { thrown += 1; throw new Error('a reading that fails'); } }));
    assert.equal(thrown, M2_POINTS.length, 'premise: the throwing hook was called at every point');
    assert.deepEqual(withoutClock(r3), withoutClock(r1), 'M2b: a hook that throws changes no answer');
  } finally { w.done(); }
}));
test('c3a3 M2c memoryAt: each of the five sites sits on its own line, once, between the neighbours section 8 names', () => {
  const files = new Map(), codes = new Map();
  // Code round 4 N2, round 6 W1 and N5: comments are not code. Each trimmed line's code is what is left once its
  // comments are taken out (a /* */ block, one that spans lines included, and a // to the line's end that starts it or
  // follows a space). A line with no code left (blank, or wholly comment) is skipped when walking to the neighbours, and
  // the scans for a site, an anchor and the name memoryAt read the code only, so a comment edit or a blank line does not
  // red, and code after a `*/` is code. A tripwire against accidental edits (decision D13 in the c3a3 PR):
  // a string holding ` //` or `/*` would fool it, and no such string is in the three files.
  const codeOf = (lines) => {
    let inBlock = false;
    return lines.map((l) => {
      let s = l, out = '';
      while (s.length) {
        if (inBlock) { const e = s.indexOf('*/'); if (e < 0) break; inBlock = false; s = s.slice(e + 2); continue; }
        const b = s.indexOf('/*'), c = s.search(/(^|\s)\/\//);
        if (c >= 0 && (b < 0 || c < b)) { out += s.slice(0, c); break; }
        if (b < 0) { out += s; break; }
        out += s.slice(0, b) + ' '; s = s.slice(b + 2); inBlock = true;
      }
      return out.trim();
    });
  };
  const linesOf = (f) => {
    if (!files.has(f)) {
      const lines = fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').map((l) => l.trim());
      files.set(f, lines); codes.set(lines, codeOf(lines));
    }
    return files.get(f);
  };
  const codeAt = (lines, i) => codes.get(lines)[i];
  const codeAround = (lines, at, step, n) => {
    const out = [];
    for (let i = at + step; i >= 0 && i < lines.length && out.length < n; i += step) if (codeAt(lines, i) !== '') out.push(codeAt(lines, i));
    while (out.length < n) out.push('');
    return out;
  };
  const once = (f, lines, text) => {
    const idx = lines.flatMap((l, i) => (codeAt(lines, i).includes(text) ? [i] : []));
    assert.equal(idx.length, 1, `${f}: exactly one code line with "${text}"`);
    return idx[0];
  };
  // Code round 6 W2: each neighbour pin is the whole code line (trimmed, a trailing // comment left out), so code
  // appended to a pinned line goes red as code put beside it does.
  const pinned = (what, where, got, want) => assert.equal(got, want, `${what}: the code line ${where} is exactly "${want}" (found "${got}")`);
  // above / below: the code lines straight above (nearest first) and straight below; after: a line that must occur
  // once, somewhere above the site.
  const sites = [
    { f: 'backupsnapshot.js', recv: 'opts', point: 'after-stringify', above: ["try { json = JSON.stringify(manifest, sealable); } catch { here('not-sent'); return; }"] },
    { f: 'backupsnapshot.js', recv: 'opts', point: 'after-post', above: ['json = null;', 'w.postMessage({ memberPk: new Uint8Array(memberPk), deviceKey, ctx, json });'] },
    // Code round 4 N3: upload-before-ask is pinned above as well (the snapshot id check, nearest first), so a line put
    // straight above it, an unbraced `if` among them, goes red.
    { f: 'backupupload.js', recv: 'deps', point: 'upload-before-ask', above: ['}', "return { ok: false, grantSpent: false, because: 'the snapshot id is not a manifest context id' };", "if (snapshot !== undefined && (typeof snapshot !== 'string' || !SNAPSHOT_ID_RE.test(snapshot))) {"], below: ['for (let grants = 0; grants <= MAX_REGRANTS; grants++) {'], after: 'const owners = new Set(' },
    { f: 'backuppoollist.js', recv: 'deps', point: 'after-batches', above: ['const batches = up.poolBatchesOf(names);'] },
    { f: 'backupsnapshot.js', recv: 'deps', point: 'after-manifest-names', above: ['table.setManifestNames(poolList);'] },
  ];
  for (const s of sites) {
    s.site = `${s.recv}.memoryAt('${s.point}')`;
    const lines = linesOf(s.f);
    const at = once(s.f, lines, s.site);
    const what = `${s.f} ${s.site}`;
    // Code round 3 W1: the whole trimmed line must be the one canonical synchronous call (an end-of-line comment
    // allowed), so a deferred call (setImmediate, queueMicrotask, a .then) or the call text held in a string fails here,
    // and M2a's "once each" then reds a second call placed anywhere else, however it is spelled.
    const canon = new RegExp(`^if \\(typeof ${s.recv}\\.memoryAt === 'function'\\) \\{ try \\{ ${s.recv}\\.memoryAt\\('${s.point}'\\); \\} catch \\{ /\\* [^*]* \\*/ \\} \\}( +// .*)?$`);
    assert.ok(canon.test(lines[at]), `${what}: the canonical synchronous call line ("${lines[at]}")`);
    const up1 = codeAround(lines, at, -1, (s.above || []).length), down1 = codeAround(lines, at, 1, (s.below || []).length);
    (s.above || []).forEach((a, k) => pinned(what, `${k + 1} above`, up1[k], a));
    (s.below || []).forEach((a, k) => pinned(what, `${k + 1} below`, down1[k], a));
    if (s.after) assert.ok(once(s.f, lines, s.after) < at, `${what}: after "${s.after}"`);
    s.at = at;
  }
  // Code round 5 W3: the hand-overs, pinned as the sites are. M2a's stack check sees a wrapper that defers the hook, not
  // a synchronous one that does work first (a second manifest string, a copy of poolList), so each hand-over line is its
  // whole canonical code, with the code lines above it that make it sealOffThread's opts. uploadManifest's hand-over is
  // dPool, built from deps whole, so the hook is inherited; then in each of the three files the only code lines naming
  // memoryAt are the sites and these two lines, so a memoryAt key added to dPool, or a wrapper anywhere in the three
  // files that names the hook, goes red (a harmless plain wrapper too: the safe direction).
  const snap = linesOf('backupsnapshot.js');
  const handovers = [
    { what: "sealOffThread's opts", line: "typeof deps.memoryAt === 'function' ? { memoryAt: deps.memoryAt } : {}));", above: ['deps.sealWorkerFile ? { workerFile: deps.sealWorkerFile } : {},', "let sealedP = await sealOffThread(memberPk, deviceKey, ctx, pm, Object.assign({ report: (how, why) => { poolSealedHere = how === 'here' ? why : null; } },"] },
    { what: "sendPoolList's deps", line: 'const lr = await sendList({ macRequest: deps.macRequest, fetch: deps.fetch, now, poolExtendPass: deps.poolExtendPass, memoryAt: deps.memoryAt }, table, { manifestKey, names: poolList },' },
  ];
  const handoverAt = handovers.map((h) => {
    const at = once('backupsnapshot.js', snap, h.line);
    pinned(`backupsnapshot.js: the ${h.what} hand-over`, 'itself', codeAt(snap, at), h.line);
    const up1 = codeAround(snap, at, -1, (h.above || []).length);
    (h.above || []).forEach((a, k) => pinned(`backupsnapshot.js: the ${h.what} hand-over`, `${k + 1} above`, up1[k], a));
    return at;
  });
  const dPoolAt = once('backupsnapshot.js', snap, 'const dPool = Object.assign({}, deps, {');
  assert.ok(once('backupsnapshot.js', snap, 'const m = await putManifest(dPool, sealedP, ') > dPoolAt, 'backupsnapshot.js: the pool manifest goes up with dPool, built from deps whole');
  for (const f of ['backupsnapshot.js', 'backupupload.js', 'backuppoollist.js']) {
    const lines = linesOf(f);
    const naming = lines.flatMap((l, i) => (codeAt(lines, i).includes('memoryAt') ? [i] : []));
    const allowed = sites.filter((s) => s.f === f).map((s) => s.at).concat(f === 'backupsnapshot.js' ? handoverAt : []).sort((x, y) => x - y);
    assert.deepEqual(naming, allowed, `${f}: the only code lines naming memoryAt are its sites and hand-overs (found: ${naming.map((i) => lines[i]).join(' | ')})`);
  }
});

/* ---- kosmos#10544 c3b (plan .claude/plans/poolunch-10544.md "Checks to write"): the unchanged answer end to end,
   against the fake relay. Each arm follows "Reaching the check": its end first, then the walk over the whole tree. ---- */
const U_TREE = () => ({ 'a/1.txt': text(30, 'v1'), 'a/2.txt': text(30, 'v2'), 'a/3.txt': text(30, 'v3') });
function unchangedOver(r, n, label = '') {
  assert.equal(r.pool.end, 'unchanged', `${label}${r.pool.end}: ${r.pool.because} / ${r.because}`);
  assert.equal(r.files, n, `${label}premise: the walk covered the whole tree`);
  assert.equal(r.statEntries.length, n, `${label}premise: one entry per file`);
}
const MANIFEST_ROUTES = () => [up.MANIFEST_ROUTE, up.MANIFEST_POOL_ROUTE];
/* Run 1 over the tree on a fresh table and relay: it completes, and its answer and table prime every later run. */
async function firstRun(k, w, b) {
  const t1 = await newTable();
  const r1 = await take(k, w, t1, relay(b));
  reached(r1); assert.equal(r1.pool.end, 'complete', `premise: ${r1.pool.end}: ${r1.pool.because}`);
  assert.match(r1.sealedHash, /^[0-9a-f]{64}$/, 'premise: a pool hash');
  storedOf(r1);
  return { r1, t1 };
}

test('c3b U6 end to end: a second pool run over one tree answers unchanged, sends nothing, writes its stat cache; withRun keeps sealed', () => at(async (b) => {
  const w = tree(U_TREE());
  const k = keys();
  try {
    const { r1, t1 } = await firstRun(k, w, b);
    const run2 = async (lastSealed, lockOf) => {
      const t2 = await primedFrom(r1, t1, lockOf);
      t2.dropStat('a/3.txt');
      assert.equal(t2.statOf('a/3.txt'), null, 'premise: the left-out entry is absent');
      const c2 = relayK(b, r1), seen = [];
      let views = null;
      const bud = budget((v) => { views = v; return { objects: v.extendNames.length, bytes: 2 ** 30 }; });
      const p0 = puts(b).length, m0 = manifestPuts(b).length;
      const r2 = await take(k, w, null, c2, Object.assign(poolForm(b, t2), { lastSealed }), Object.assign(bud, { memoryAt: (point) => seen.push(point) }));
      return { r2, t2, c2, seen, views, newPuts: puts(b).length - p0, newManifests: manifestPuts(b).length - m0 };
    };
    const u = await run2(r1.sealedHash);
    unchangedOver(u.r2, 3);
    assert.equal(u.views.extendNames.length, 0, 'premise: every lock is long, so the pass asks nothing');
    for (const route of [...MANIFEST_ROUTES(), up.GRANT_ROUTE, up.POOL_HEAD_ROUTE, up.EXTEND_ROUTE]) assert.equal(count(u.c2, route), 0, `nothing sent: ${route}`);
    assert.equal(u.newPuts, 0, 'no pool PUT');
    assert.equal(u.newManifests, 0, 'no manifest PUT');
    assert.deepEqual(u.seen, [], 'an unchanged run reads no memory seam');
    const left = u.r2.statEntries.find((e) => e.path === 'a/3.txt');
    assert.ok(left, 'premise: the run entered the left-out file');
    assert.deepEqual(u.t2.statOf('a/3.txt'), left, 'the left-out entry is written');
    for (const e of u.r2.statEntries) assert.deepEqual(u.t2.statOf(e.path), e, `${e.path}: equal to this run's entry`);
    // withRun over the answer: a slot with no sealed gains none; a slot with another sealed keeps it.
    const bare = { label: PERIOD, bucket: 'bucket/', index: new Map() };
    const out = bs.withRun({ periods: [bare] }, bare, u.r2).periods[0];
    assert.equal(Object.hasOwn(out, 'sealed'), false, 'withRun writes no sealed from an unchanged answer');
    assert.equal(out.bucket, 'bucket/');
    assert.equal(out.index.size, 0);
    assert.notEqual('a'.repeat(64), u.r2.sealedHash, 'premise: the slot\'s sealed differs from the answer\'s');
    const other = { label: PERIOD, bucket: 'bucket/', index: new Map(), sealed: 'a'.repeat(64) };
    assert.equal(bs.withRun({ periods: [other] }, other, u.r2).periods[0].sealed, 'a'.repeat(64), 'an unchanged answer keeps the period\'s sealed');
    // Second arm: one name PROVED short, so the pass extends it; still unchanged, still no manifest route.
    const N = nameOfFile(k, w, 'a/1.txt');
    const s = await run2(r1.sealedHash, (n) => (n === N ? FLOOR() - 1 : null));
    unchangedOver(s.r2, 3, 'short: ');
    assert.equal(s.views.extendNames.length, 1, 'short: premise, the figure admits the pass\'s one object');
    assert.equal(count(s.c2, up.EXTEND_ROUTE), 1, 'short: exactly the pass\'s /extend');
    for (const route of MANIFEST_ROUTES()) assert.equal(count(s.c2, route), 0, `short: ${route}`);
    assert.equal(s.newManifests, 0);
    // CONTROL: a lastSealed that matches nothing seals, adds one manifest PUT, and reads every seam.
    const c = await run2('f'.repeat(64));
    reached(c.r2); assert.equal(c.r2.pool.end, 'complete', `CONTROL: ${c.r2.pool.end}: ${c.r2.pool.because}`);
    assert.equal(c.newManifests, 1, 'CONTROL: one manifest PUT');
    assert.deepEqual(c.seen, M2_POINTS, 'CONTROL: the hook is live');
  } finally { w.done(); }
}));

test('c3b U7 end to end: a name the table does not hold as PROVED, its object gone and PUT again, still answers unchanged', () => at(async (b) => {
  const w = tree(U_TREE());
  const k = keys();
  try {
    const { r1, t1 } = await firstRun(k, w, b);
    const N = nameOfFile(k, w, 'a/2.txt');
    const arm = async (label, unprove, heads) => {
      b.stored.delete(keyOf(N));
      assert.equal(b.stored.has(keyOf(N)), false, `${label}: premise, N's object is gone`);
      const t2 = await primedFrom(r1, t1);
      await unprove(t2);
      const c2 = relayK(b, r1);
      const p0 = puts(b).length, m0 = manifestPuts(b).length;
      const r2 = await take(k, w, null, c2, Object.assign(poolForm(b, t2), { lastSealed: r1.sealedHash }),
        budget((v) => ({ objects: v.extendNames.length + 1, bytes: 2 ** 30 })));
      unchangedOver(r2, 3, `${label}: `);
      assert.equal(r2.sealedHash, r1.sealedHash);
      assert.equal(r2.pool.demoted, 0, `${label}: no name demoted in the run`);
      assert.equal(count(c2, up.POOL_HEAD_ROUTE), heads, `${label}: pool HEADs`);
      assert.equal(count(c2, up.GRANT_ROUTE), 1, `${label}: one grant`);
      assert.deepEqual(puts(b).slice(p0).map(([, key]) => key), [keyOf(N)], `${label}: the one PUT is N's`);
      assert.equal(b.stored.has(keyOf(N)), true);
      const lock = Date.parse(b.locks.get(keyOf(N)));
      assert.ok(lock >= FLOOR(), `${label}: N locked at or past the floor`);
      const e = await t2.entry(N);
      assert.ok(e && e.proved && e.proved.lock === lock, `${label}: N PROVED at that lock`);
      for (const route of MANIFEST_ROUTES()) assert.equal(count(c2, route), 0, `${label}: ${route}`);
      assert.equal(manifestPuts(b).length, m0, `${label}: no manifest PUT`);
    };
    // (a) The CANDIDATE path: N demoted back to its seals (what an eviction also leaves), so the walk HEADs it first.
    await arm('(a)', async (t2) => {
      assert.equal(await t2.demote(N), true);
      const e = await t2.entry(N);
      assert.ok(e && e.proved === null && e.seals.length >= 1, '(a) premise: N is a CANDIDATE (seals, not PROVED)');
    }, 1);
    // (b) The no-entry path: N's entry dropped, so the walk PUTs it with no HEAD.
    await arm('(b)', async (t2) => {
      assert.equal(await t2.drop(N), true);
      assert.equal(await t2.entry(N), null, '(b) premise: N has no entry');
    }, 0);
  } finally { w.done(); }
}));

test('c3b U8 end to end: the pool hash covers the period; a lastSealed from last week seals', () => at(async (b) => {
  const w = tree(U_TREE());
  const k = keys();
  try {
    const { r1, t1 } = await firstRun(k, w, b);
    const om = bf.openManifest(k.member.sk, crypto.createPublicKey(k.dev.privateKey), k.ctx, chunksOf.get(r1).bytes);
    assert.ok(om, 'premise: the sealed manifest opens');
    const inOrder = Object.assign({}, om, { files: om.files.map((f) => ({ path: f.path, size: f.size, sha256: f.sha256, chunks: f.chunks })),
      redacted: om.redacted.map((x) => ({ path: x.path, kinds: x.kinds.map((y) => ({ kind: y.kind, count: y.count })) })) });
    assert.equal(snap.poolContentHash(k.ctx, k.member.pk, om.namingKeyId, inOrder), r1.sealedHash, 'premise: the rebuild is exact');
    const prev = snap.poolContentHash(Object.assign({}, k.ctx, { period: snap.periodOf(T0 - WEEK) }), k.member.pk, om.namingKeyId, inOrder);
    assert.notEqual(prev, r1.sealedHash, 'the same tree under the same keys hashes apart in two periods');
    const t2 = await primedFrom(r1, t1);
    t2.dropStat('a/3.txt');
    const m0 = manifestPuts(b).length;
    const r2 = await take(k, w, null, relayK(b, r1), Object.assign(poolForm(b, t2), { lastSealed: prev }),
      budget((v) => ({ objects: v.extendNames.length, bytes: 2 ** 30 })));
    reached(r2); assert.equal(r2.pool.end, 'complete', `${r2.pool.end}: ${r2.pool.because}`);
    assert.equal(r2.sealedHash, r1.sealedHash);
    assert.notEqual(r2.sealedHash, prev);
    assert.equal(manifestPuts(b).length, m0 + 1, 'one manifest PUT');
  } finally { w.done(); }
}));
